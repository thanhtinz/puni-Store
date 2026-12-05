import { NextRequest, NextResponse } from "next/server";
import { getSettings, normalizeSepayAuthType } from "@/lib/settings";
import { processSepayTransaction } from "@/lib/sepay-process";

/**
 * Webhook cộng tiền nạp VNĐ của SePay. Route này chỉ làm BA việc: đọc
 * body (cap 64KiB), XÁC THỰC, rồi giao toàn bộ xử lý cho
 * processSepayTransaction (lib/sepay-process.ts) — cùng một bộ quy tắc
 * khớp lệnh/cộng tiền/chống trùng với đường đối soát tự động qua API
 * giao dịch (lib/sepay-recon.ts).
 *
 * Xác thực — HAI cách, admin chọn ở Cấu hình nạp tiền → SePay và PHẢI
 * trùng cách đã chọn khi tạo webhook bên SePay (setting sepay_auth_type,
 * mặc định "apikey" như từ trước tới nay):
 *  1) "apikey": header `Authorization: Apikey <secret>`, so sánh
 *     timing-safe; secret là sepay_secret (hoặc env SEPAY_WEBHOOK_SECRET).
 *  2) "hmac" (SePay KHUYẾN NGHỊ — nâng cấp 2026-11-19): SePay ký
 *     HMAC-SHA256 trên chuỗi "{timestamp}.{raw_body}" bằng Secret Key
 *     (lưu ở cùng ô sepay_secret), gửi header X-SePay-Signature dạng
 *     "sha256=<hex>" + X-SePay-Timestamp (unix giây). Server tái tạo
 *     chữ ký trên RAW BODY (bytes gốc, chưa parse), so sánh timing-safe,
 *     và từ chối timestamp lệch quá 300 giây (chống replay) — đúng công
 *     thức trong tài liệu developer.sepay.vn/sepay-webhooks/xac-thuc.
 * Chưa cấu hình secret = khoá cứng 401 ở cả hai cách (fail-closed).
 * Nhận diện khách bằng nội dung CK chứa mã nạp (depositCode, vd "SMM AB12CD").
 */
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const settings = await getSettings();
  // Body đọc TRƯỚC xác thực vì chữ ký HMAC ký trên raw body; cap byte
  // cứng 64KiB chạy trước mọi xử lý nên thứ tự này không mở thêm bề mặt.
  const { readBodyCapped } = await import("@/lib/http-body");
  const rawBody = await readBodyCapped(req);
  if (rawBody === null) return NextResponse.json({ error: "Payload too large" }, { status: 413 });

  const secret = settings.sepay_secret || process.env.SEPAY_WEBHOOK_SECRET || "";
  let authorized = false;
  if (secret) {
    const { timingSafeEqual, createHmac } = await import("crypto");
    if (normalizeSepayAuthType(settings.sepay_auth_type) === "hmac") {
      const tsHeader = req.headers.get("x-sepay-timestamp") || "";
      const signature = req.headers.get("x-sepay-signature") || "";
      const ts = Number(tsHeader);
      if (tsHeader && Number.isFinite(ts) && Math.abs(Date.now() / 1000 - ts) <= 300 && signature) {
        const expected = "sha256=" + createHmac("sha256", secret).update(`${tsHeader}.${rawBody}`).digest("hex");
        const a = Buffer.from(signature);
        const b = Buffer.from(expected);
        if (a.length === b.length && timingSafeEqual(a, b)) authorized = true;
      }
    } else {
      const auth = req.headers.get("authorization") || "";
      const presented = auth.startsWith("Apikey ") ? auth.slice(7) : ""; // chỉ nhận qua header (query sẽ lọt vào access log)
      if (presented) {
        const a = Buffer.from(presented);
        const b = Buffer.from(secret);
        if (a.length === b.length && timingSafeEqual(a, b)) authorized = true;
      }
    }
  }
  if (!authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: any = null;
  try { body = JSON.parse(rawBody); } catch { body = null; }
  if (!body) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });

  const r = await processSepayTransaction({
    content: body.content || body.description || body.transferContent || "",
    amountVnd: Math.floor(Number(body.transferAmount || body.amount || 0)),
    txId: String(body.id || body.referenceCode || body.transactionId || ""),
    gateway: String(body.gateway || ""),
    transferType: String(body.transferType || "in"),
  }, settings);
  return NextResponse.json(r.body, { status: r.status });
}

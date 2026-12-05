import { NextRequest, NextResponse } from "next/server";
import { getSettings, normalizeSepayAuthType } from "@/lib/settings";
import { processSepayTransaction } from "@/lib/sepay-process";

/**
 * Webhook cộng tiền của CỔNG SEPAY RIÊNG CHO BOT DISCORD (tách cổng
 * 2026-11-20) — cặp song sinh của /api/webhooks/sepay nhưng xác thực
 * bằng khoá RIÊNG của cổng Discord (setting discord_pay_secret +
 * discord_pay_auth_type trong Admin → Discord Bot) và giao xử lý cho
 * processSepayTransaction với surface="discord": chỉ chốt lệnh nạp /
 * phiên mua mang dấu cổng "discord", tiền của cổng chung (web +
 * Telegram) không bao giờ chốt ở đây và ngược lại.
 *
 * Cách xác thực giống hệt cổng chung (hai cách apikey/hmac theo tài
 * liệu SePay) — xem route /api/webhooks/sepay. Chưa cấu hình secret
 * = khoá cứng 401 (fail-closed).
 */
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const settings = await getSettings();
  const { readBodyCapped } = await import("@/lib/http-body");
  const rawBody = await readBodyCapped(req);
  if (rawBody === null) return NextResponse.json({ error: "Payload too large" }, { status: 413 });

  const secret = settings.discord_pay_secret || "";
  let authorized = false;
  if (secret) {
    const { timingSafeEqual, createHmac } = await import("crypto");
    if (normalizeSepayAuthType(settings.discord_pay_auth_type) === "hmac") {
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
      const presented = auth.startsWith("Apikey ") ? auth.slice(7) : "";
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
    surface: "discord",
  }, settings);
  return NextResponse.json(r.body, { status: r.status });
}

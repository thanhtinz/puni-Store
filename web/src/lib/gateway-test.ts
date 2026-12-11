import { getSettings } from "./settings";
import { getDiscordBoltcoinConfig, BoltcoinPing, BoltcoinError } from "./boltcoin";

/**
 * TEST KẾT NỐI CỔNG THANH TOÁN KÊNH DISCORD (nút Test ở trang
 * /gateway trên dashboard — Tín lệnh 2026-11-28). Kỷ luật:
 *  - Chỉ dùng CẤU HÌNH ĐÃ LƯU (settings trong DB), không dùng giá
 *    trị đang gõ dở trên form.
 *  - Chỉ gọi API ĐỌC: SePay = GET danh sách giao dịch (API v2, cùng
 *    endpoint đối soát sepay-recon dùng); Boltcoin = BoltcoinPing (hỏi
 *    trạng thái một mã đơn dò cố định — tài liệu không có endpoint
 *    ping; 404 = key + chữ ký được chấp nhận). KHÔNG tạo giao dịch,
 *    KHÔNG tạo đơn, KHÔNG trừ tiền.
 *  - Chưa cấu hình -> trả not_configured NGAY, không gọi ra ngoài
 *    (fail-closed).
 *  - Kết quả chỉ chứa tóm tắt an toàn (tên ngân hàng + 4 số cuối
 *    tài khoản / chi tiết ping) + thời gian phản hồi ms. Secret /
 *    token TUYỆT ĐỐI không xuất hiện trong kết quả (kể cả khi nhà
 *    cung cấp trả lỗi chứa chuỗi lạ — mọi thông điệp đều tự dựng).
 */
export type GatewayTestResult =
  | { ok: true; ms: number; summary: string }
  | { ok: false; ms?: number; error: string };

const sepayApiBase = () =>
  (process.env.SEPAY_API_BASE_URL || "https://userapi.sepay.vn/v2").replace(/\/+$/, "");

const last4 = (acct: string) => {
  const d = String(acct || "").replace(/\D/g, "");
  return d.length >= 4 ? d.slice(-4) : "";
};

/** Test cổng SePay kênh Discord bằng API Token ĐÃ LƯU: gọi thử
 *  GET /transactions (per_page=1) — 2xx = token hợp lệ. Tóm tắt
 *  lấy ngân hàng + 4 số cuối từ giao dịch gần nhất phía API trả;
 *  chưa có giao dịch nào thì lùi về ngân hàng/tài khoản ĐÃ CẤU HÌNH
 *  trong settings (vẫn là dữ kiện an toàn, không phải bí mật). */
export async function testDiscordSepayConnection(): Promise<GatewayTestResult> {
  const s = await getSettings();
  const token = (s.discord_pay_api_token || "").trim();
  if (!token) {
    return {
      ok: false,
      error: "Chưa cấu hình: cổng SePay Discord chưa có API Token — dán API Token (SePay → API Access) rồi lưu trước khi test. (Webhook vẫn xác thực bằng Webhook Secret, nhưng test kết nối API cần API Token.)",
    };
  }
  const t0 = Date.now();
  let res: Response;
  try {
    res = await fetch(`${sepayApiBase()}/transactions?transfer_type=in&per_page=1`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
  } catch (e: any) {
    return { ok: false, ms: Date.now() - t0, error: `Không gọi được tới SePay API (lỗi mạng): ${String(e?.message || e).slice(0, 120)}` };
  }
  const ms = Date.now() - t0;
  if (res.status === 401 || res.status === 403) {
    return { ok: false, ms, error: `SePay từ chối API Token (HTTP ${res.status}) — token sai hoặc đã bị thu hồi phía SePay.` };
  }
  if (!res.ok) {
    return { ok: false, ms, error: `SePay API trả HTTP ${res.status} — thử lại sau ít phút.` };
  }
  const json: any = await res.json().catch(() => null);
  const tx = Array.isArray(json?.data) ? json.data[0] : null;
  const bankName = String(tx?.bank_brand_name || s.discord_pay_bank_name || "").trim();
  const tail = last4(String(tx?.account_number || s.discord_pay_bank_account || ""));
  const parts = ["API Token hợp lệ — SePay phản hồi danh sách giao dịch"];
  if (bankName) parts.push(`ngân hàng ${bankName}${tail ? ` •••${tail}` : ""}`);
  return { ok: true, ms, summary: parts.join(", ") };
}

/** Test cổng Boltcoin kênh Discord bằng khoá ĐÃ LƯU qua BoltcoinPing
 *  (đọc trạng thái đơn dò — không tạo đơn). Chưa đủ API key +
 *  webhook secret = chưa cấu hình, không gọi ra ngoài. */
export async function testDiscordBoltcoinConnection(): Promise<GatewayTestResult> {
  const cfg = await getDiscordBoltcoinConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      error: "Chưa cấu hình: cổng Boltcoin Discord chưa đủ API Key + Webhook Secret — nhập đủ hai khoá rồi lưu trước khi test.",
    };
  }
  const t0 = Date.now();
  try {
    const r = await BoltcoinPing(cfg);
    return { ok: true, ms: Date.now() - t0, summary: String(r?.detail || "Boltcoin phản hồi — key + chữ ký hợp lệ") };
  } catch (e: any) {
    const ms = Date.now() - t0;
    if (e instanceof BoltcoinError) {
      if (e.httpStatus === 401 || e.httpStatus === 403) {
        return { ok: false, ms, error: `Boltcoin từ chối thông tin xác thực (HTTP ${e.httpStatus}) — kiểm tra lại API Key / Webhook Secret đã lưu.` };
      }
      // Chỉ dùng thông điệp do chính BoltcoinFetch dựng (HTTP/code) —
      // không chuyển tiếp nguyên văn payload lạ từ phía nhà cung cấp.
      return { ok: false, ms, error: `Boltcoin trả lỗi (HTTP ${e.httpStatus || "mạng"}) — kiểm tra URL API và thử lại sau.` };
    }
    return { ok: false, ms, error: "Không gọi được tới Boltcoin (lỗi mạng) — thử lại sau ít phút." };
  }
}

/** Lấy mã 2FA (TOTP) cho token Boost — tích hợp 2fa.live theo lệnh
 *  Tín 2026-11-28 ("có mấy token có 2fa thì tích hợp thêm cái đó tự
 *  giải tự lấy mã 2fa"). Trích lục kiểm chứng ở
 *  docs/2FA-LIVE-API-EXTRACT.md:
 *
 *   - Đường CHÍNH: GET https://2fa.live/tok/<secret> → {"token":
 *     "123456"} (giao diện máy JSON của 2fa.live — KHÔNG có tài
 *     liệu API chính thức/key/giới hạn tần suất công bố; đã kiểm
 *     chứng mã khớp tuyệt đối với tính độc lập RFC 6238 bằng
 *     secret tự tạo 2026-11-29).
 *   - Đường DỰ PHÒNG: tự tính TOTP theo RFC 6238 (HMAC-SHA1, cửa
 *     sổ 30 giây, 6 chữ số) — CÙNG thuật toán nên CÙNG mã. 2fa.live
 *     lỗi/chậm/không với tới được thì rơi về đường này êm, pipeline
 *     không bao giờ kẹt vì một dịch vụ ngoài miễn phí.
 *
 *  BẪY của 2fa.live (đã đo): secret sai định dạng vẫn trả 200 + mã
 *  (giải mã lỏng) → mã vô nghĩa. Vì vậy định dạng secret LUÔN được
 *  kiểm ở phía mình (normalizeTotpSecret) ngay từ lúc nhập kho;
 *  hàm ở đây chỉ nhận secret đã chuẩn hoá.
 *
 *  BẢO MẬT: secret TOTP là bí mật như token — module này không ghi
 *  log secret hay mã ở bất kỳ đâu; nơi gọi chỉ ghi SỰ KIỆN kèm
 *  nguồn mã (2fa.live/local), không ghi giá trị mã. */

import { createHmac } from "node:crypto";

/** HTTP tối thiểu để tiêm giả khi test (chỉ cần GET → status+json). */
export type TotpHttpFn = (url: string) => Promise<{ status: number; json: any }>;

export const defaultTotpHttp: TotpHttpFn = async (url) => {
  const res = await fetch(url, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(6_000),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
};

export class TwoFaLiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TwoFaLiveError";
  }
}

/** Chuẩn hoá + kiểm định dạng secret TOTP: bỏ khoảng trắng/gạch,
 *  viết hoa; hợp lệ = CHỈ ký tự base32 (A–Z, 2–7) và dài 16–128 ký
 *  tự (secret Discord/Authenticator thường 16 hoặc 32). Trả null
 *  khi không hợp lệ — nơi nhập kho dùng null này để TỪ CHỐI
 *  (fail-closed), không lưu secret rác. */
export function normalizeTotpSecret(raw: unknown): string | null {
  const s = String(raw ?? "").replace(/[\s-]+/g, "").toUpperCase();
  if (s.length < 16 || s.length > 128) return null;
  if (!/^[A-Z2-7]+$/.test(s)) return null;
  // Độ dài base32 không đệm hợp lệ: phần dư mod 8 ∈ {0,2,4,5,7}.
  const rem = s.length % 8;
  if (rem !== 0 && rem !== 2 && rem !== 4 && rem !== 5 && rem !== 7) return null;
  return s;
}

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Giải mã base32 (RFC 4648, không cần padding) → khoá bytes. */
function base32Decode(s: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of s) {
    const idx = B32.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Mã TOTP tại một mốc thời gian (ms epoch) — RFC 6238 thuần:
 *  counter = floor(giây/30), HMAC-SHA1, dynamic truncation,
 *  mod 10^6 đệm 0. Secret phải đã chuẩn hoá (hàm tự chuẩn hoá lại
 *  lần nữa cho an toàn; secret không hợp lệ → ném lỗi rõ ràng). */
export function totpCodeAt(secret: string, atMs: number): string {
  const norm = normalizeTotpSecret(secret);
  if (!norm) throw new Error("Khoá 2FA không đúng định dạng base32.");
  const counter = Math.floor(atMs / 1000 / 30);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", base32Decode(norm)).update(msg).digest();
  const offset = h[h.length - 1] & 0x0f;
  const binary =
    ((h[offset] & 0x7f) << 24) | ((h[offset + 1] & 0xff) << 16) | ((h[offset + 2] & 0xff) << 8) | (h[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

/** Số giây còn lại của cửa sổ mã hiện tại (1–30). */
export function totpSecondsLeft(atMs: number): number {
  return 30 - (Math.floor(atMs / 1000) % 30);
}

export interface TotpCodeResult {
  code: string;
  /** Giây còn hiệu lực của mã này tại thời điểm lấy. */
  secondsLeft: number;
  /** Nguồn đã cấp mã: endpoint 2fa.live hay tính nội bộ dự phòng. */
  source: "2fa.live" | "local";
}

/** Lấy mã hiện tại TÍNH NỘI BỘ (không mạng) — dùng cho dự phòng và
 *  cho nút lấy mã tay khi 2fa.live không với tới được. */
export function totpCodeLocal(secret: string, now: number = Date.now()): TotpCodeResult {
  return { code: totpCodeAt(secret, now), secondsLeft: totpSecondsLeft(now), source: "local" };
}

/** Lấy mã qua endpoint 2fa.live. Chỉ chấp nhận phản hồi 200 + thân
 *  {"token": "<đúng 6 chữ số>"}; mọi dạng khác → TwoFaLiveError để
 *  nơi gọi rơi về tính nội bộ. KHÔNG ghi log secret/mã. */
export async function fetchTwoFaLiveCode(
  secret: string,
  http: TotpHttpFn = defaultTotpHttp,
  now: number = Date.now(),
): Promise<TotpCodeResult> {
  const norm = normalizeTotpSecret(secret);
  if (!norm) throw new TwoFaLiveError("Khoá 2FA không đúng định dạng base32.");
  let r: { status: number; json: any };
  try {
    r = await http(`https://2fa.live/tok/${encodeURIComponent(norm)}`);
  } catch (e) {
    throw new TwoFaLiveError(`Không gọi được 2fa.live: ${e instanceof Error ? e.message : String(e)}`);
  }
  const token = typeof r?.json?.token === "string" ? r.json.token.trim() : "";
  if (r.status !== 200 || !/^\d{6}$/.test(token)) {
    throw new TwoFaLiveError(`2fa.live trả phản hồi không dùng được (HTTP ${r?.status ?? "?"}).`);
  }
  return { code: token, secondsLeft: totpSecondsLeft(now), source: "2fa.live" };
}

/** Lấy mã 2FA hiện tại cho một secret: 2fa.live TRƯỚC (đường tích
 *  hợp theo lệnh), lỗi bất kỳ → tính nội bộ RFC 6238 (cùng mã).
 *  `http`/`now` tiêm được cho test. */
export async function getTotpCode(
  secret: string,
  deps: { http?: TotpHttpFn; now?: number } = {},
): Promise<TotpCodeResult> {
  const now = deps.now ?? Date.now();
  try {
    return await fetchTwoFaLiveCode(secret, deps.http ?? defaultTotpHttp, now);
  } catch {
    return totpCodeLocal(secret, now);
  }
}

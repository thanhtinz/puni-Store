// Cấu hình CỔNG THANH TOÁN TRỰC TIẾP của bot — lưu ở bảng Setting trong DB
// puni_store, quản trị qua WEB VẬN HÀNH BOT (trang "Cổng thanh toán" trên
// store.puni.bot). Bot chỉ ĐỌC. Cổng là MỘT cổng duy nhất gồm HAI nhà cung
// cấp (Tín chốt 2026-11-30: "Chỉ có 1 cổng thanh toán của bot thôi gồm
// sepay và bntpay"), bật/tắt độc lập:
//   - SePay: khách chuyển khoản theo mã đơn -> tiền về được xác nhận qua
//     webhook cổng hoặc admin bấm xác nhận -> bot mới giao hàng.
//   - BNT Pay: khách trả USDT qua trang thanh toán BNT Pay -> webhook ký
//     HMAC xác nhận -> cùng đường chốt PAID như trên.
// KHÔNG có số dư/ví khách trong bot này.
import type { PrismaClient } from "@prisma/client";
import { decryptSecret } from "./secret-box";

export const PAY_KEYS = {
  enabled: "pay_enabled",
  provider: "pay_provider",
  bankCode: "pay_bank_code",
  bankAccount: "pay_bank_account",
  bankHolder: "pay_bank_holder",
  webhookSecret: "pay_webhook_secret", // lưu MÃ HOÁ (secret-box), isSecret=true
  sessionMinutes: "pay_session_minutes",
  bntpayEnabled: "pay_bntpay_enabled",
  bntpayApiUrl: "pay_bntpay_api_url",
  bntpayApiKey: "pay_bntpay_api_key", // lưu MÃ HOÁ (secret-box), isSecret=true
  bntpayWebhookSecret: "pay_bntpay_webhook_secret", // lưu MÃ HOÁ (secret-box), isSecret=true
  bntpayNetworks: "pay_bntpay_networks",
  bntpayRateVnd: "pay_bntpay_rate_vnd",
} as const;

/** Mạng BNT Pay hợp lệ (mã nội bộ; ánh xạ mã API ở lib/bntpay). */
export const BNTPAY_NETWORKS = ["TRON", "BSC", "ETHEREUM", "POLYGON", "SOLANA", "BASE"] as const;
export const BNTPAY_DEFAULT_API_URL = "https://bntpays.com";

export interface BntPaySettings {
  enabled: boolean;
  apiUrl: string;
  /** Mạng đang bật theo thứ tự ưu tiên; defaultNetwork = phần tử đầu
   *  (API BNT Pay mỗi đơn chỉ nhận đúng 1 mạng). */
  networks: string[];
  defaultNetwork: string;
  /** Tỉ giá VNĐ cho 1 USDT tại cổng này (quy đổi tổng đơn khi tạo đơn BNT Pay). */
  rateVndPerUsdt: number;
  hasApiKey: boolean;
  hasWebhookSecret: boolean;
}

export interface PayConfig {
  enabled: boolean;
  provider: string;
  bankCode: string;
  bankAccount: string;
  bankHolder: string;
  sessionMinutes: number;
  bntpay: BntPaySettings;
}

export function parseBntPayNetworks(raw: string | null | undefined): string[] {
  const list = String(raw ?? "")
    .split(",").map((x) => x.trim().toUpperCase())
    .filter((x, i, a) => (BNTPAY_NETWORKS as readonly string[]).includes(x) && a.indexOf(x) === i);
  return list.length ? list : ["TRON"];
}

export async function getPayConfig(db: PrismaClient): Promise<PayConfig> {
  const rows = await db.setting.findMany({
    where: { key: { in: Object.values(PAY_KEYS) } },
    select: { key: true, value: true },
  });
  const m = new Map(rows.map((r) => [r.key, r.value]));
  const session = parseInt(m.get(PAY_KEYS.sessionMinutes) ?? "", 10);
  const networks = parseBntPayNetworks(m.get(PAY_KEYS.bntpayNetworks));
  const rate = parseInt(m.get(PAY_KEYS.bntpayRateVnd) ?? "", 10);
  return {
    enabled: m.get(PAY_KEYS.enabled) === "1",
    provider: m.get(PAY_KEYS.provider) ?? "",
    bankCode: (m.get(PAY_KEYS.bankCode) ?? "").trim(),
    bankAccount: (m.get(PAY_KEYS.bankAccount) ?? "").trim(),
    bankHolder: (m.get(PAY_KEYS.bankHolder) ?? "").trim(),
    sessionMinutes: Number.isFinite(session) && session >= 1 && session <= 1440 ? session : 15,
    bntpay: {
      enabled: m.get(PAY_KEYS.bntpayEnabled) === "1",
      apiUrl: (m.get(PAY_KEYS.bntpayApiUrl) ?? "").trim().replace(/\/+$/, "") || BNTPAY_DEFAULT_API_URL,
      networks,
      defaultNetwork: networks[0],
      rateVndPerUsdt: Number.isFinite(rate) && rate > 0 ? rate : 0,
      hasApiKey: !!(m.get(PAY_KEYS.bntpayApiKey) ?? "").trim(),
      hasWebhookSecret: !!(m.get(PAY_KEYS.bntpayWebhookSecret) ?? "").trim(),
    },
  };
}

/** SePay dùng được = bật + đủ thông tin ngân hàng nhận. Thiếu = fail-closed. */
export function sepayReady(cfg: PayConfig): boolean {
  return cfg.enabled && cfg.bankCode.length > 0 && cfg.bankAccount.length > 0;
}

/** BNT Pay dùng được = bật + đủ API key/webhook secret + có tỉ giá. */
export function bntpayReady(cfg: PayConfig): boolean {
  return cfg.bntpay.enabled && cfg.bntpay.hasApiKey && cfg.bntpay.hasWebhookSecret && cfg.bntpay.rateVndPerUsdt > 0;
}

/** Cổng dùng được = ÍT NHẤT MỘT nhà cung cấp sẵn sàng (đơn tạo được
 *  thì khách luôn có ít nhất một đường trả tiền). */
export function payReady(cfg: PayConfig): boolean {
  return sepayReady(cfg) || bntpayReady(cfg);
}

/** Khoá bí mật BNT Pay đã GIẢI MÃ — chỉ dùng ở tầng gọi API phía
 *  server của bot, KHÔNG bao giờ đưa ra Discord/log. Thiếu hoặc giải
 *  mã lỗi -> null (nơi gọi fail-closed). */
export async function getBntPaySecrets(db: PrismaClient): Promise<{ apiKey: string; webhookSecret: string } | null> {
  const rows = await db.setting.findMany({
    where: { key: { in: [PAY_KEYS.bntpayApiKey, PAY_KEYS.bntpayWebhookSecret] } },
    select: { key: true, value: true },
  });
  const m = new Map(rows.map((r) => [r.key, r.value]));
  const keyEnc = (m.get(PAY_KEYS.bntpayApiKey) ?? "").trim();
  const secEnc = (m.get(PAY_KEYS.bntpayWebhookSecret) ?? "").trim();
  if (!keyEnc || !secEnc) return null;
  try {
    return { apiKey: decryptSecret(keyEnc), webhookSecret: decryptSecret(secEnc) };
  } catch {
    return null;
  }
}

/** Ảnh QR VietQR (img.vietqr.io) dựng từ cấu hình cổng; thiếu dữ liệu -> null. */
export function vietqrUrl(cfg: PayConfig, amountVnd: bigint, orderCode: string): string | null {
  if (!cfg.bankCode || !cfg.bankAccount) return null;
  const base = `https://img.vietqr.io/image/${encodeURIComponent(cfg.bankCode)}-${encodeURIComponent(cfg.bankAccount)}-compact2.png`;
  const qs = new URLSearchParams({
    amount: amountVnd.toString(),
    addInfo: orderCode,
  });
  if (cfg.bankHolder) qs.set("accountName", cfg.bankHolder);
  return `${base}?${qs.toString()}`;
}

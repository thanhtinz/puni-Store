// Client BNT Pay của bot — cổng stablecoin TỰ HOST của shop, là nhà
// cung cấp thứ hai trong cổng thanh toán duy nhất của bot (cùng cổng
// với SePay). Hợp đồng API theo tài liệu chính thức của BNT Pay
// (OpenAPI 2.1.0 — cùng hợp đồng lib/bntpay của web đang dùng thật):
//   - Chỉ hai path: POST /api/v1/order/create, POST /api/v1/order/status.
//   - Mọi yêu cầu ký HMAC-SHA256 bằng WEBHOOK SECRET trên chuỗi
//     "<timestamp_ms>.<raw body>", header X-BntPay-Key /
//     X-BntPay-Timestamp / X-BntPay-Signature.
//   - Envelope { code, message, timestamp, data }: thành công phải
//     gồm CẢ HTTP 2xx VÀ code === 200; payload thật ở trường data.
//   - order/create: amount là số USDT (tối thiểu 1, tối đa 6 chữ số
//     thập phân); externalOrderId 6–64 ký tự [A-Za-z0-9_-] (bot dùng
//     mã đơn PUNI*); expiredMinutes nguyên 15–60; notifyUrl HTTPS.
//     Số phải trả CHÍNH XÁC lấy từ payment.amount của phản hồi (cổng
//     có thể cộng một lệch thập phân nhỏ để đối soát bằng số tiền duy
//     nhất) — không tự làm tròn/cắt.
//   - Webhook về notifyUrl ký bằng header X-BntPay-Webhook-* (xử lý ở
//     web vận hành bot, route /api/puni-store/webhooks/bntpay).
import * as crypto from "crypto";

/** Địa chỉ webhook BNT Pay của bot trên web vận hành bot. */
export const BNTPAY_NOTIFY_URL = "https://store.puni.bot/api/puni-store/webhooks/bntpay";
/** Trang khách quay về sau khi trả tiền trên trang thanh toán BNT Pay. */
export const BNTPAY_RETURN_URL = "https://store.puni.bot/miniapp";

/** Ánh xạ mã mạng nội bộ -> mã mạng trong tài liệu BNT Pay (chỉ diễn
 *  ra ở biên API; cấu hình + hiển thị vẫn dùng mã nội bộ). */
const BNTPAY_API_NETWORK: Record<string, string> = {
  TRON: "TRC20", ETHEREUM: "ERC20", BSC: "BEP20",
  POLYGON: "POLYGON", SOLANA: "SOLANA", BASE: "BASE",
};
export function bntPayApiNetwork(internal: string): string {
  return BNTPAY_API_NETWORK[String(internal || "").toUpperCase()] || "TRC20";
}

export function bntPaySign(secret: string, timestamp: string | number, rawBody: string): string {
  return crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

/** Quy đổi tổng VNĐ -> số USDT gửi cho cổng: chia tỉ giá, làm tròn 6
 *  chữ số thập phân (giới hạn của tài liệu). Số khách phải trả CHÍNH
 *  XÁC vẫn lấy từ phản hồi tạo đơn (payment.amount). */
export function usdtAmountFor(totalVnd: bigint, rateVndPerUsdt: number): number {
  if (!(rateVndPerUsdt > 0)) return 0;
  return Math.round((Number(totalVnd) / rateVndPerUsdt) * 1e6) / 1e6;
}

/** Hạn phiên gửi cho BNT Pay: tài liệu chỉ nhận số nguyên 15–60 phút. */
export function bntPayExpiryMinutes(sessionMinutes: number): number {
  return Math.min(60, Math.max(15, Math.floor(sessionMinutes) || 15));
}

export class BntPayError extends Error {
  httpStatus: number;
  constructor(message: string, httpStatus: number) {
    super(message);
    this.httpStatus = httpStatus;
  }
}

export interface BntPayCredentials {
  apiUrl: string;
  apiKey: string;
  webhookSecret: string;
}

export interface BntPayCreated {
  orderToken: string;
  checkoutUrl?: string;
  paymentAddress?: string;
  /** Số USDT khách phải trả CHÍNH XÁC (chuỗi nguyên văn từ cổng). */
  cryptoAmount?: string;
  status?: string;
  expiresAt?: Date;
}

async function bntPayFetch(cfg: BntPayCredentials, path: string, body: Record<string, unknown>): Promise<any> {
  const rawBody = JSON.stringify(body);
  const ts = String(Date.now());
  const res = await fetch(`${cfg.apiUrl}${path}`, {
    method: "POST",
    headers: {
      "X-BntPay-Key": cfg.apiKey,
      "X-BntPay-Timestamp": ts,
      "X-BntPay-Signature": bntPaySign(cfg.webhookSecret, ts, rawBody),
      "Content-Type": "application/json",
    },
    body: rawBody,
    signal: AbortSignal.timeout(20_000),
  }).catch((e: any) => {
    throw new BntPayError(`BNT Pay lỗi mạng: ${String(e?.message || e)}`, 0);
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* giữ null */ }
  if (!res.ok) throw new BntPayError(String(json?.message || json?.error || `BNT Pay HTTP ${res.status}`), res.status);
  if (json && typeof json.code === "number" && json.code !== 200) {
    throw new BntPayError(String(json.message || `BNT Pay code ${json.code}`), json.code);
  }
  return json && typeof json === "object" && "data" in json ? json.data : (json ?? {});
}

/** Tạo đơn BNT Pay cho 1 đơn của bot (externalOrderId = mã đơn PUNI*). */
export async function bntPayCreateOrder(
  cfg: BntPayCredentials,
  input: { externalOrderId: string; amountUsdt: number; network: string; expiredMinutes: number; orderDesc: string },
): Promise<BntPayCreated> {
  const data: any = await bntPayFetch(cfg, "/api/v1/order/create", {
    amount: input.amountUsdt,
    externalOrderId: input.externalOrderId,
    network: bntPayApiNetwork(input.network),
    currency: "USDT",
    notifyUrl: BNTPAY_NOTIFY_URL,
    returnUrl: BNTPAY_RETURN_URL,
    expiredMinutes: input.expiredMinutes,
    orderDesc: input.orderDesc,
  });
  return {
    orderToken: String(data?.orderToken || ""),
    checkoutUrl: data?.checkoutUrl || undefined,
    paymentAddress: data?.payment?.address || undefined,
    cryptoAmount: data?.payment?.amount != null ? String(data.payment.amount) : undefined,
    status: data?.status || "PENDING",
    expiresAt: data?.time?.expireTimestamp ? new Date(Number(data.time.expireTimestamp)) : undefined,
  };
}

/**
 * Nội dung mã hoá vào QR THANH TOÁN gửi cho khách: hợp đồng BNT Pay
 * không có trường QR/payload riêng trong phản hồi tạo đơn, nên ưu
 * tiên checkoutUrl — trang thanh toán của cổng chứa sẵn địa chỉ ví +
 * số USDT chính xác của đơn. Chỉ khi cổng không trả checkoutUrl mới
 * lùi về địa chỉ ví (ví quét QR địa chỉ vẫn nạp được, khách tự điền
 * số tiền theo dòng chữ kèm theo). Cả hai đều trống -> null (không
 * gửi QR).
 */
export function bntPayQrPayload(created: BntPayCreated): string | null {
  return created.checkoutUrl || created.paymentAddress || null;
}

/**
 * PAYMEGATE — driver cổng thẻ/crypto cho WEB (hosted checkout).
 * Contract theo OpenAPI chính thức đã đọc hết 2026-12-01 (báo cáo
 * ~/workspace/veyra-subsavr-research/PAYMEGATE-API-REPORT.md):
 * - Base https://api.paymegate.com, auth header `X-API-Key`.
 * - POST /v1/orders KHÔNG có idempotency: mỗi request = 1 order
 *   mới -> caller phải ghi orderUUID ngay khi tạo (xem
 *   createPuniWebOrder) và không tự gọi lại khi mất phản hồi.
 * - Webhook order.paid ký HMAC-SHA256(secret, "<ts>.<rawBody>"),
 *   digest base64url KHÔNG padding (43 ký tự), header
 *   X-Paymegate-Signature/-Timestamp/-Event-Id/-Event. Cửa sổ
 *   thời gian: dashboard merchant PayMeGate (Tín gửi nguyên văn
 *   2026-12-02 20:07) ghi rõ "reject events older than five
 *   minutes" -> cửa sổ kiểm timestamp = ĐÚNG 5 PHÚT (chốt
 *   contract, không còn là lựa chọn của shop). Đơn vị timestamp
 *   (giây/ms) docs không ghi -> suy theo độ lớn của số nhận được.
 * - Cấu hình ở Setting web: paymegate_enabled/_api_key/
 *   _signing_secret/_methods. Chưa bật hoặc chưa key -> configured
 *   = false -> checkout ẨN hoàn toàn (không nửa vời).
 * - Tiền settle về ví crypto (EVM) của shop do PayMeGate quản —
 *   ví payout là điều kiện phía tài khoản merchant, không thuộc
 *   driver này.
 */
import * as crypto from "crypto";
import { getSettings } from "./settings";
import { currencyDecimals } from "./money";

export const PMG_BASE_URL = "https://api.paymegate.com";
/** Cửa sổ timestamp webhook = 5 PHÚT theo contract merchant
 *  PayMeGate ("reject events older than five minutes"). */
export const PMG_TS_WINDOW_MS = 5 * 60 * 1000;

export interface PmgConfig {
  enabled: boolean;
  apiKey: string;
  signingSecret: string;
  /** paymentMethodsKeys gửi khi tạo đơn; ["*"] = mọi phương thức. */
  methods: string[];
  configured: boolean;
}

export function pmgConfigFromSettings(s: Record<string, string>): PmgConfig {
  const apiKey = (s.paymegate_api_key || "").trim();
  const enabled = s.paymegate_enabled === "1";
  const rawMethods = (s.paymegate_methods || "*").trim();
  const methods = rawMethods === "*"
    ? ["*"]
    : rawMethods.split(",").map((x) => x.trim()).filter(Boolean);
  return {
    enabled,
    apiKey,
    signingSecret: (s.paymegate_signing_secret || "").trim(),
    methods: methods.length ? methods : ["*"],
    configured: enabled && !!apiKey,
  };
}

export async function getPaymegateConfig(): Promise<PmgConfig> {
  return pmgConfigFromSettings(await getSettings());
}

/* ---------------- API calls ---------------- */

export interface PmgOrder {
  orderUUID: string;
  status: string;
  amount: string;
  currency: string;
  externalId?: string | null;
  checkoutUrl?: string | null;
  directPaymentLink?: string | null;
  paidAt?: string | null;
  transactionRef?: string | null;
  receivedAmount?: string | null;
  receivedCurrency?: string | null;
  [k: string]: unknown;
}

async function pmgFetch<T>(
  cfg: PmgConfig,
  path: string,
  init: RequestInit,
  fetchFn: typeof fetch = fetch,
): Promise<T> {
  const res = await fetchFn(`${PMG_BASE_URL}${path}`, {
    ...init,
    signal: AbortSignal.timeout(20000),
    headers: {
      "content-type": "application/json",
      "x-api-key": cfg.apiKey,
      ...(init.headers ?? {}),
    },
  });
  const j = (await res.json().catch(() => null)) as { success?: boolean; data?: T; error?: { code?: string; message?: string } } | null;
  if (!res.ok || !j || j.success !== true) {
    const code = j?.error?.code || `http_${res.status}`;
    throw new Error(`paymegate_${code}`);
  }
  return j.data as T;
}

/** Tạo order + phiên checkout. amount = CHUỖI thập phân theo số
 *  lẻ ISO của currency (dùng amountString của lib/money). */
export async function pmgCreateOrder(
  cfg: PmgConfig,
  input: {
    amount: string;
    currency: string;
    externalId: string;
    customerEmail: string;
    customerName?: string;
    description?: string;
    backUrl?: string;
    expiresAt?: string;
    paymentMethodsKeys?: string[];
    metadata?: Record<string, unknown>;
  },
  fetchFn: typeof fetch = fetch,
): Promise<PmgOrder> {
  return pmgFetch<PmgOrder>(cfg, "/v1/orders", {
    method: "POST",
    body: JSON.stringify({
      amount: input.amount,
      currency: input.currency,
      paymentMethodsKeys: input.paymentMethodsKeys ?? cfg.methods,
      externalId: input.externalId,
      customer: { email: input.customerEmail, ...(input.customerName ? { fullName: input.customerName } : {}) },
      ...(input.description ? { description: input.description } : {}),
      ...(input.backUrl ? { backUrl: input.backUrl } : {}),
      ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
    }),
  }, fetchFn);
}

export interface PmgPaymentMethod {
  key: string;
  displayName?: string;
  minimumAmount?: string;
  minimumCurrency?: string;
  status?: string;
}

export async function pmgListPaymentMethods(
  cfg: PmgConfig,
  forceFetch = false,
  fetchFn: typeof fetch = fetch,
): Promise<PmgPaymentMethod[]> {
  const data = await pmgFetch<{ paymentMethods?: PmgPaymentMethod[] }>(
    cfg, `/v1/payment-methods${forceFetch ? "?forceFetch=true" : ""}`, { method: "GET" }, fetchFn,
  );
  return data.paymentMethods ?? [];
}

export async function pmgGetOrder(cfg: PmgConfig, orderUUID: string, fetchFn: typeof fetch = fetch): Promise<PmgOrder> {
  return pmgFetch<PmgOrder>(cfg, `/v1/orders/${encodeURIComponent(orderUUID)}`, { method: "GET" }, fetchFn);
}

/** Tra theo mã đơn của shop — externalId KHÔNG duy nhất nên kết
 *  quả là mảng; chỉ dùng phụ trợ, đối soát chính theo orderUUID. */
export async function pmgFindByExternalId(cfg: PmgConfig, externalId: string, fetchFn: typeof fetch = fetch): Promise<PmgOrder[]> {
  const data = await pmgFetch<{ items?: PmgOrder[] }>(
    cfg, `/v1/orders/by-external-id/${encodeURIComponent(externalId)}`, { method: "GET" }, fetchFn,
  );
  return data.items ?? [];
}

export async function pmgCancelOrder(cfg: PmgConfig, orderUUID: string, fetchFn: typeof fetch = fetch): Promise<void> {
  await pmgFetch(cfg, `/v1/orders/${encodeURIComponent(orderUUID)}/cancel`, { method: "POST", body: "{}" }, fetchFn);
}

/** CHỈ GHI SỔ hoàn tiền đã thực hiện ngoài (API này không chuyển
 *  tiền — nguyên văn docs). Idempotency-Key bắt buộc. */
export async function pmgRecordRefund(
  cfg: PmgConfig,
  orderUUID: string,
  input: { reason: string; amount?: string; idempotencyKey: string },
  fetchFn: typeof fetch = fetch,
): Promise<unknown> {
  return pmgFetch(cfg, `/v1/orders/${encodeURIComponent(orderUUID)}/refunds`, {
    method: "POST",
    headers: { "idempotency-key": input.idempotencyKey },
    body: JSON.stringify({ reason: input.reason, ...(input.amount ? { amount: input.amount } : {}) }),
  }, fetchFn);
}

/* ---------------- Webhook verify ---------------- */

/** Chữ ký kỳ vọng: base64url-nopad(HMAC-SHA256(secret, ts + "." + rawBody)). */
export function pmgSignature(secret: string, timestamp: string, rawBody: string): string {
  return crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("base64url");
}

export interface PmgWebhookCheck {
  ok: boolean;
  reason?: string;
  eventId?: string;
}

/** Kiểm webhook order.paid: đúng event + chữ ký khớp (so sánh
 *  hằng thời gian) + timestamp trong cửa sổ 5 phút (tự nhận diện
 *  giây/ms theo độ lớn). nowMs cho phép test tiêm thời gian. */
export function pmgVerifyWebhook(
  signingSecret: string,
  rawBody: string,
  headers: { event?: string | null; eventId?: string | null; timestamp?: string | null; signature?: string | null },
  nowMs: number = Date.now(),
): PmgWebhookCheck {
  if (!signingSecret) return { ok: false, reason: "secret_not_configured" };
  if (headers.event !== "order.paid") return { ok: false, reason: "wrong_event" };
  const ts = (headers.timestamp || "").trim();
  if (!/^[0-9]+$/.test(ts)) return { ok: false, reason: "bad_timestamp" };
  const tsNum = Number(ts);
  const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000; // >1e12 = mili-giây, còn lại = giây
  if (Math.abs(nowMs - tsMs) > PMG_TS_WINDOW_MS) return { ok: false, reason: "stale_timestamp" };
  const sig = (headers.signature || "").trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(sig)) return { ok: false, reason: "bad_signature_format" };
  const expected = pmgSignature(signingSecret, ts, rawBody);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(sig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, reason: "signature_mismatch" };
  const eventId = (headers.eventId || "").trim();
  if (!eventId) return { ok: false, reason: "missing_event_id" };
  return { ok: true, eventId };
}

/** So khớp số tiền webhook/order với số tiền kỳ vọng: so theo
 *  dạng chuỗi thập phân đã chuẩn hoá ở số lẻ của currency. */
export function pmgAmountMatches(actual: string, expected: string, currency: string): boolean {
  const a = Number(actual);
  const b = Number(expected);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  const d = currencyDecimals(currency);
  return a.toFixed(d) === b.toFixed(d);
}

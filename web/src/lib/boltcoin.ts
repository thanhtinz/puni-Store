import crypto from "crypto";
import { prisma } from "./db";
import { applyBalance } from "./wallet";
import { getSettings, calcBonus, bonusTiersFor, DEFAULT_SETTINGS } from "./settings";
import { vnd } from "./format";

/** URL API Boltcoin mặc định khi admin để trống boltcoin_api_url (chỉ đổi khi test mock). */
export const BOLTCOIN_DEFAULT_API_URL = "https://api.boltcoin.co";

/**
 * Cổng Boltcoin (boltcoin.co) — thay cơ chế nạp USDT thủ công (2026-11-07).
 * Không giữ tiền: USDT về thẳng ví nhận của shop (cấu hình trong dashboard
 * Boltcoin). Hợp đồng API v1: CHỈ có hai path
 * POST /api/v1/order/create và POST /api/v1/order/status. Mọi yêu cầu ký
 * HMAC-SHA256 bằng WEBHOOK SECRET trên chuỗi "<timestamp_ms>.<raw body>"
 * (thân rỗng -> "<timestamp>."). Envelope { code, message, timestamp,
 * data }: thành công phải gồm CẢ HTTP 2xx VÀ code === 200. Webhook phẳng
 * ký bằng header riêng X-Boltcoin-Webhook-Timestamp / X-Boltcoin-Webhook-Signature
 * (cùng công thức), có eventId để dedupe và Boltcoin có gửi lại khi lỗi.
 */

export type BoltcoinConfig = {
  /** Tick mục đích "Nạp vào ví" + đủ key. */
  enabled: boolean;
  /** Đủ API key + webhook secret (dùng cho thanh toán trực tiếp kể cả khi tick nạp ví tắt). */
  configured: boolean;
  apiKey: string;
  webhookSecret: string;
  apiUrl: string;
  /** Các mạng đang bật (theo thứ tự ưu tiên). API Boltcoin mỗi đơn
   *  chỉ nhận ĐÚNG MỘT mạng — intent luôn dùng defaultNetwork. */
  networks: string[];
  /** = networks[0]: mạng mặc định khi tạo intent. */
  defaultNetwork: string;
  expiresMinutes: number;
  paymentMethod: string;
};

/** Mã mạng nội bộ của web (giữ nguyên cho dữ liệu đã lưu + UI). */
export const BOLTCOIN_NETWORKS = ["TRON", "BSC", "ETHEREUM", "POLYGON", "SOLANA", "BASE"] as const;

/**
 * Ánh xạ sang mã mạng trong tài liệu Boltcoin: TRC20, ERC20, BEP20,
 * POLYGON, SOLANA, BASE (tài liệu KHÔNG hỗ trợ Arbitrum). Ánh xạ chỉ diễn
 * ra ở biên API — dữ liệu lưu trữ + giao diện vẫn dùng mã nội bộ.
 */
const BOLTCOIN_API_NETWORK: Record<string, string> = {
  TRON: "TRC20", ETHEREUM: "ERC20", BSC: "BEP20",
  POLYGON: "POLYGON", SOLANA: "SOLANA", BASE: "BASE",
};
export function BoltcoinApiNetwork(internal: string): string {
  return BOLTCOIN_API_NETWORK[String(internal || "").toUpperCase()] || "TRC20";
}

/** Các mạng Boltcoin đang được phép hiển thị cho khách (setting boltcoin_networks). */
export function BoltcoinEnabledNetworks(s: Record<string, string>): string[] {
  const list = String(s.boltcoin_networks || DEFAULT_SETTINGS.boltcoin_networks).split(",").map((x) => x.trim().toUpperCase()).filter((x) => (BOLTCOIN_NETWORKS as readonly string[]).includes(x));
  return list.length ? list : ["TRON"];
}

/** Các mạng Boltcoin đang bật của KÊNH DISCORD (setting
 *  discord_boltcoin_networks, phẩy ngăn cách, theo thứ tự ưu tiên —
 *  Tín lệnh 2026-11-28 cho chọn NHIỀU mạng). Tương thích ngược:
 *  khoá danh sách trống/chưa đặt -> lùi về khoá đơn cũ
 *  discord_boltcoin_network (1 phần tử); cả hai đều trống -> ["TRON"].
 *  API Boltcoin mỗi order/create chỉ nhận MỘT trường network, nên
 *  intent kênh Discord dùng phần tử ĐẦU danh sách làm mặc định
 *  (xem getDiscordBoltcoinConfig). */
export function discordBoltcoinNetworks(s: Record<string, string>): string[] {
  const list = String(s.discord_boltcoin_networks || "")
    .split(",").map((x) => x.trim().toUpperCase())
    .filter((x, i, a) => (BOLTCOIN_NETWORKS as readonly string[]).includes(x) && a.indexOf(x) === i);
  if (list.length) return list;
  const legacy = String(s.discord_boltcoin_network || "").trim().toUpperCase();
  if ((BOLTCOIN_NETWORKS as readonly string[]).includes(legacy)) return [legacy];
  return ["TRON"];
}

export async function getBoltcoinConfig(): Promise<BoltcoinConfig> {
  const s = await getSettings();
  const exp = parseInt(s.boltcoin_expires_minutes || DEFAULT_SETTINGS.boltcoin_expires_minutes) || parseInt(DEFAULT_SETTINGS.boltcoin_expires_minutes);
  return {
    enabled: s.boltcoin_enabled === "1" && !!s.boltcoin_api_key && !!s.boltcoin_webhook_secret,
    configured: !!s.boltcoin_api_key && !!s.boltcoin_webhook_secret,
    apiKey: s.boltcoin_api_key || "",
    webhookSecret: s.boltcoin_webhook_secret || "",
    apiUrl: (s.boltcoin_api_url || BOLTCOIN_DEFAULT_API_URL).replace(/\/+$/, ""),
    networks: BoltcoinEnabledNetworks(s),
    defaultNetwork: BOLTCOIN_NETWORKS.includes((s.boltcoin_default_network || DEFAULT_SETTINGS.boltcoin_default_network) as any) ? s.boltcoin_default_network : DEFAULT_SETTINGS.boltcoin_default_network,
    // Tài liệu: expiredMinutes là số nguyên 15–60 (mặc định 30; gói free cố định 30).
    expiresMinutes: Math.min(60, Math.max(15, exp)),
    paymentMethod: s.boltcoin_payment_method === "WALLET" ? "WALLET" : "MANUAL_TRANSFER",
  };
}

/**
 * Cấu hình Boltcoin của KÊNH DISCORD (Phase C — bộ khoá RIÊNG
 * discord_boltcoin_* do Mini App admin → Cấu hình → Cổng thanh toán quản
 * lý, thêm ở Phase B1). Cùng hình dạng BoltcoinConfig để dùng chung máy
 * gọi API/ký; KHÔNG đọc khoá web boltcoin_* — hai kênh tách hẳn nhau:
 * webhook kênh Discord về /api/webhooks/boltcoin/discord và chỉ chốt
 * phiên/nạp mang dấu kênh Discord. enabled ở đây = công tắc kênh +
 * đủ khoá (kênh Discord không có tick "mục đích" riêng như web).
 */
export async function getDiscordBoltcoinConfig(): Promise<BoltcoinConfig> {
  const s = await getSettings();
  const configured = !!s.discord_boltcoin_api_key && !!s.discord_boltcoin_webhook_secret;
  const networks = discordBoltcoinNetworks(s);
  return {
    enabled: s.discord_boltcoin_enabled === "1" && configured,
    configured,
    apiKey: s.discord_boltcoin_api_key || "",
    webhookSecret: s.discord_boltcoin_webhook_secret || "",
    apiUrl: (s.discord_boltcoin_api_url || BOLTCOIN_DEFAULT_API_URL).replace(/\/+$/, ""),
    networks,
    // API mỗi đơn chỉ nhận 1 mạng: mặc định = mạng đầu tiên đã bật.
    defaultNetwork: networks[0],
    // Kênh Discord dùng hạn mặc định của tài liệu (30 phút, trong khung 15–60).
    expiresMinutes: 30,
    paymentMethod: "MANUAL_TRANSFER",
  };
}

export function BoltcoinSign(secret: string, timestamp: string | number, rawBody: string): string {
  return crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function boltcoinVerifySignature(secret: string, timestamp: string, rawBody: string, signature: string): boolean {
  if (!secret || !timestamp || !signature) return false;
  const ts = parseInt(timestamp, 10);
  if (!ts || Math.abs(Date.now() - ts) > 5 * 60 * 1000) return false;
  const expected = BoltcoinSign(secret, timestamp, rawBody);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature.toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export class BoltcoinError extends Error {
  httpStatus: number;
  constructor(message: string, httpStatus: number) { super(message); this.httpStatus = httpStatus; }
}

async function BoltcoinFetch<T = any>(cfg: BoltcoinConfig, method: "GET" | "POST", path: string, body?: Record<string, unknown>): Promise<T> {
  const rawBody = body ? JSON.stringify(body) : "";
  const ts = String(Date.now());
  const res = await fetch(`${cfg.apiUrl}${path}`, {
    method,
    headers: {
      "X-Boltcoin-Key": cfg.apiKey,
      "X-Boltcoin-Timestamp": ts,
      "X-Boltcoin-Signature": BoltcoinSign(cfg.webhookSecret, ts, rawBody),
      "X-BntPay-Key": cfg.apiKey,
      "X-BntPay-Timestamp": ts,
      "X-BntPay-Signature": BoltcoinSign(cfg.webhookSecret, ts, rawBody),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? rawBody : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  }).catch((e: any) => { throw new BoltcoinError(`Boltcoin lỗi mạng: ${String(e?.message || e)}`, 0); });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* giữ null */ }
  if (!res.ok) throw new BoltcoinError(String(json?.message || json?.error || `Boltcoin HTTP ${res.status}`), res.status);
  // Tài liệu: HTTP 200 vẫn có thể mang lỗi nghiệp vụ — chỉ thành công khi
  // envelope code === 200; payload thật nằm trong trường "data".
  if (json && typeof json.code === "number" && json.code !== 200) {
    throw new BoltcoinError(String(json.message || `Boltcoin code ${json.code}`), json.code);
  }
  return ((json && typeof json === "object" && "data" in json) ? json.data : (json ?? {})) as T;
}

/**
 * Kiểm tra kết nối (nút Kiểm tra ở trang cấu hình). Tài liệu KHÔNG có
 * endpoint ping — dùng chính POST /api/v1/order/status với một mã dò cố
 * định: 404 (không thấy đơn) nghĩa là key + chữ ký đã được chấp nhận;
 * 401 mới là sai thông tin xác thực.
 */
export async function BoltcoinPing(cfg: BoltcoinConfig): Promise<any> {
  try {
    await BoltcoinFetch(cfg, "POST", "/api/v1/order/status", { externalOrderId: "SMMV2PING000001" });
    return { ok: true, detail: "Boltcoin phản hồi (đơn dò tồn tại)" };
  } catch (e: any) {
    if (e instanceof BoltcoinError && e.httpStatus === 404) return { ok: true, detail: "Kết nối + chữ ký hợp lệ (đơn dò không tồn tại — đúng như kỳ vọng)" };
    throw e;
  }
}

export type BoltcoinOrderCreated = {
  orderId: string;
  checkoutUrl?: string;
  paymentUrl?: string;
  paymentAddress?: string;
  cryptoAmount?: string | number;
  status?: string;
  expiresAt?: string;
};

/**
 * Tạo đơn theo tài liệu: POST /api/v1/order/create. amount là số USDT
 * (tối thiểu 1, tối đa 6 chữ số thập phân); externalOrderId 6–64 ký tự
 * [A-Za-z0-9_-], trùng mã -> HTTP 400 (phải hỏi lại đơn gốc, không tạo
 * mã mới). notifyUrl phải là HTTPS công khai. Số phải trả CHÍNH XÁC lấy
 * từ payment.amount của phản hồi (Boltcoin có thể cộng một lệch thập
 * phân nhỏ để đối soát) — không tự làm tròn/cắt.
 */
export async function BoltcoinCreateOrder(cfg: BoltcoinConfig, input: { externalOrderId: string; amountUsd: number; network: string; returnPath?: string; notifyUrl?: string; returnUrl?: string }): Promise<BoltcoinOrderCreated> {
  const { siteOrigin, gatewaySiteName } = await import("./site");
  // Ngoài request scope (script kiểm thử) headers() không dùng được -> địa chỉ dự phòng.
  const origin = await siteOrigin().catch(() => (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, ""));
  const siteName = await gatewaySiteName().catch(() => "Puni Store");
  const data: any = await BoltcoinFetch(cfg, "POST", "/api/v1/order/create", {
    amount: input.amountUsd,
    externalOrderId: input.externalOrderId,
    network: BoltcoinApiNetwork(input.network),
    currency: "USDT",
    // URL báo về trên miền gốc (toàn bộ subdomain đã bỏ 2026-11-21):
    // route /api/webhooks/boltcoin trả lời ngay trên miền gốc; returnUrl
    // cũng là miền gốc (trang khách quay về). Kênh Discord truyền
    // notifyUrl riêng (/api/webhooks/boltcoin/discord) qua input —
    // mặc định (web) giữ nguyên tuyệt đối.
    notifyUrl: input.notifyUrl || `${origin}/api/webhooks/boltcoin`,
    returnUrl: input.returnUrl || `${origin}${input.returnPath || "/dashboard/nap-tien"}`,
    expiredMinutes: cfg.expiresMinutes,
    orderDesc: `${siteName} ${input.externalOrderId}`,
  });
  return {
    orderId: String(data?.orderToken || ""),
    checkoutUrl: data?.checkoutUrl || undefined,
    paymentAddress: data?.payment?.address || undefined,
    cryptoAmount: data?.payment?.amount != null ? String(data.payment.amount) : undefined,
    status: data?.status || "PENDING",
    expiresAt: data?.time?.expireTimestamp ? new Date(Number(data.time.expireTimestamp)).toISOString() : undefined,
  };
}

/** Hỏi trạng thái: POST /api/v1/order/status { externalOrderId } — trả trạng thái ĐÃ LƯU phía Boltcoin. */
export async function BoltcoinGetStatus(cfg: BoltcoinConfig, externalOrderId: string): Promise<any> {
  return BoltcoinFetch(cfg, "POST", "/api/v1/order/status", { externalOrderId });
}

/* ---------------- Đối soát + cộng tiền ---------------- */

export function parseBoltcoinData(dep: { providerData?: string | null }): Record<string, any> {
  try { return dep.providerData ? JSON.parse(dep.providerData) : {}; } catch { return {}; }
}

async function saveBoltcoinData(depositId: number, patch: Record<string, unknown>) {
  const dep = await prisma.deposit.findUnique({ where: { id: depositId }, select: { providerData: true } });
  const merged = { ...parseBoltcoinData(dep || {}), ...patch };
  await prisma.deposit.update({ where: { id: depositId }, data: { providerData: JSON.stringify(merged) } });
}

/**
 * Cộng tiền cho 1 yêu cầu nạp Boltcoin từ payload trạng thái (webhook hoặc poll
 * dùng CHUNG hàm này). Chỉ hành động ở CONFIRMED/COMPLETED; cộng đúng 1 lần nhờ
 * claim nguyên tử PENDING -> APPROVED. Số VND cộng từ SỐ THỰC NHẬN theo tài
 * liệu (paidAmount trên webhook/trạng thái; merchantNetAmount = số ròng sau
 * phí trên phản hồi trạng thái) × tỉ giá ĐÃ CHỤP trên yêu cầu lúc tạo — không
 * đọc lại setting lúc đối soát. Trường actualReceivedAmount KHÔNG có trong
 * tài liệu hiện hành — chỉ giữ làm dự phòng cuối cho dữ liệu cũ. Thưởng nạp
 * tính trên số VND thực cộng như nạp USDT thủ công trước đây.
 */
export async function settleBoltcoinDeposit(depositId: number, payload: any): Promise<{ ok: boolean; reason: string }> {
  const dep = await prisma.deposit.findUnique({ where: { id: depositId } });
  if (!dep || dep.method !== "USDT") return { ok: false, reason: "not_found" };
  const data = parseBoltcoinData(dep);
  const status = String(payload?.status || "").toUpperCase();

  if (status === "EXPIRED" || status === "FAILED") {
    await prisma.deposit.updateMany({
      where: { id: dep.id, status: "PENDING" },
      data: { status: "REJECTED", adminNote: `Boltcoin: ${status === "EXPIRED" ? "hết hạn thanh toán" : "giao dịch thất bại"}` },
    });
    await saveBoltcoinData(dep.id, { boltcoinStatus: status });
    return { ok: true, reason: status.toLowerCase() };
  }
  if (status !== "CONFIRMED" && status !== "COMPLETED") {
    await saveBoltcoinData(dep.id, { boltcoinStatus: status || data.boltcoinStatus });
    return { ok: false, reason: "not_final" };
  }
  if (dep.status === "APPROVED") return { ok: true, reason: "already" };
  if (dep.status !== "PENDING") return { ok: false, reason: "not_pending" };

  const rate = Number(data.rateVndPerUsd) || 0;
  const actualUsd = [payload?.paidAmount, payload?.merchantNetAmount, payload?.actualReceivedAmount]
    .map((x) => (x === undefined || x === null || x === "" ? NaN : Number(x)))
    .find((x) => Number.isFinite(x) && x > 0);
  const expectedUsd = dep.usdCents != null ? dep.usdCents / 100 : NaN;
  let creditedVnd: number;
  if (actualUsd !== undefined && rate > 0) {
    creditedVnd = Math.abs(actualUsd - expectedUsd) < 0.005 ? dep.amount : Math.round(actualUsd * rate);
  } else {
    creditedVnd = dep.amount;
  }
  if (creditedVnd <= 0) return { ok: false, reason: "bad_amount" };

  const settings = await getSettings();
  const bonus = calcBonus(creditedVnd, bonusTiersFor(null, false, settings.deposit_bonus_tiers));
  const credited = await prisma.$transaction(async (tx) => {
    const claim = await tx.deposit.updateMany({
      where: { id: dep.id, status: "PENDING" },
      data: { status: "APPROVED", amount: creditedVnd, bonus, auto: true },
    });
    if (claim.count !== 1) return false;
    await applyBalance(tx, dep.userId, creditedVnd, "DEPOSIT", dep.code, "Nạp USDT (Crypto)");
    if (bonus > 0) await applyBalance(tx, dep.userId, bonus, "BONUS", dep.code, "Thưởng nạp tiền");
    return true;
  });
  await saveBoltcoinData(dep.id, {
    boltcoinStatus: status,
    // Tài liệu đặt tên trường là txHash (webhook + trạng thái); paidTxHash chỉ là dự phòng dữ liệu cũ.
    paidTxHash: payload?.txHash || payload?.paidTxHash || data.paidTxHash || null,
    settlementType: payload?.settlementType || data.settlementType || null,
    actualReceivedAmount: actualUsd ?? data.actualReceivedAmount ?? null,
    creditedVnd,
  });
  if (credited) {
    const { alertMother } = await import("./alerts");
    await alertMother("deposit_success", "Nạp USDT (Boltcoin) thành công", `+${vnd(creditedVnd)} — mã ${dep.code}`).catch(() => {});
    const { notifyUser } = await import("./notify");
    await notifyUser(dep.userId, "Nạp tiền thành công", `Yêu cầu ${dep.code}: +${vnd(creditedVnd)} vào ví`, "/dashboard/nap-tien").catch(() => {});
    // Đợt 119: mail nạp tiền thành công cho khách (Boltcoin USDT).
    const { sendCustomerMail } = await import("./customer-mail");
    const u = await prisma.user.findUnique({ where: { id: dep.userId }, select: { balance: true } }).catch(() => null);
    void sendCustomerMail(dep.userId, "deposit_success", {
      deposit_code: dep.code, amount: vnd(creditedVnd), bonus: vnd(bonus), balance: vnd(u?.balance ?? 0),
    });
    const { evaluateUserRisk } = await import("./risk");
    void evaluateUserRisk(dep.userId).catch(() => {});
  }
  return { ok: credited, reason: credited ? "credited" : "raced" };
}

/** Hỏi trạng thái 1 yêu cầu nạp phía Boltcoin rồi đối soát (cron + nút admin + trang khách tự làm mới). */
export async function pollBoltcoinDeposit(depositId: number): Promise<{ ok: boolean; reason: string }> {
  const dep = await prisma.deposit.findUnique({ where: { id: depositId } });
  if (!dep || dep.status !== "PENDING") return { ok: false, reason: "not_pending" };
  const data = parseBoltcoinData(dep);
  const externalOrderId = String(data.externalOrderId || "");
  if (!externalOrderId) return { ok: false, reason: "no_external_id" };
  const cfg = await getBoltcoinConfig();
  if (!cfg.apiKey || !cfg.webhookSecret) return { ok: false, reason: "not_configured" };
  const payload = await BoltcoinGetStatus(cfg, externalOrderId);
  return settleBoltcoinDeposit(depositId, payload);
}

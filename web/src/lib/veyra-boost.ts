/**
 * Driver Veyra Boost API — TOOL BOOST BẢN GỌN ở web vận hành bot
 * (dash store.puni.bot → mục "Boost Discord") gồm 2 TAB: "Mua
 * token" (POST /orders — shop mua token bằng số dư về BÁN LẠI cho
 * khách, token lưu MÃ HOÁ trong DB local) và "Boost" (POST /boosts
 * — Veyra tự boost bằng tài khoản của họ, hoặc bằng token của một
 * đơn đã mua). Tool KHÔNG join server bằng token của mình, KHÔNG
 * captcha/proxy/2FA/custom-profile như tool boost cũ (đã gỡ hẳn
 * 2026-11-30) — token mua về chỉ để bán lại/hiển thị cho khách,
 * không có máy boost tự vận hành bằng token.
 *
 * ═══ TRÍCH LỤC HỢP ĐỒNG CHÍNH THỨC (portal Veyra → API docs, Tín
 * gửi toàn văn mục /boosts ngày 2026-11-30 16:21 EST — làm đúng từng
 * chữ, không đoán ngoài tài liệu này) ═══
 * - Base: https://www.veyraboosts.com/api/v1 — JSON vào/ra; auth
 *   header `Authorization: Bearer <key>`; key dạng `vb_live_...` tạo
 *   ở trang API trong portal; rate limit 60 req/phút/key.
 * - GET /balance → {"balance": 42.5, "currency": "EUR"}.
 * - POST /boosts (201) — "Boosts a Discord server. Each token gives
 *   2 boosts, so you order boosts in steps of 2. Take the tokens
 *   fresh from stock (paid with your balance at the normal token
 *   price) or use tokens of an order you already have. Every boost
 *   costs a fee of €0.02 on top. Tokens, fee and the boost are
 *   all-or-nothing: if anything is missing, nothing is charged."
 *   Body: invite (string — link hoặc code, vd "discord.gg/yourserver";
 *   dùng invite KHÔNG hết hạn, KHÔNG giới hạn lượt dùng), boosts
 *   (integer — số CHẴN 2..200), product ("1month"|"3month" — mua
 *   token từ stock; gửi product HOẶC order), order (string|integer —
 *   ID hoặc số đơn có sẵn, vd 48012; dùng token của đơn đó, không
 *   tính tiền token, chỉ tính phí boost), watermark (boolean, tuỳ
 *   chọn, mặc định false — true = mỗi tài khoản trước hết được gắn
 *   watermark profile ĐÃ CẤU HÌNH TRONG PORTAL (mục Watermarks) rồi
 *   mới boost). Response 201 chứa boost mới (status humanizing hoặc
 *   boosting) + số dư mới. Boost chạy vài phút; poll tới khi xong.
 * - GET /boosts/{id} — trả 1 boost kèm kết quả theo từng token.
 *   "Poll it every 5 seconds until status is completed or failed.
 *   Polling also keeps the boost moving, so a boost started through
 *   the API finishes without the portal being open."
 *   Trường: status (humanizing = đang gắn watermark | boosting |
 *   completed | failed), boosts_applied (boost đã vào server — có
 *   thể thấp hơn yêu cầu, vd token đã dùng), accounts[] mỗi token
 *   (token đã masked): watermark result, boost result (joined,
 *   already_in, no_slots = token đã boost, invalid, locked, banned,
 *   invite_expired, ...), boosts; provider_status (trạng thái thô
 *   của bước hiện tại ở nhà cung cấp boost, để debug); error (lý do
 *   failed hoặc sự cố tạm đang retry, null = không lỗi).
 * - GET /boosts?limit=20 — các boost mới nhất trước, dạng
 *   {"boosts": [...]} cùng format; limit 1..50, mặc định 20. Gọi
 *   list CŨNG đẩy các boost đang chạy tiến lên.
 * - Giá token stock theo tài liệu ("currently" — giá có thể đổi;
 *   response đơn thật có unit_price/total riêng): 1month =
 *   €0,32/token, 3month = €0,82/token. CHỈ dùng để ƯỚC TÍNH ở form.
 * - POST /orders — mua token bằng số dư (Tab "Mua token"): body
 *   {"product": "1month"|"3month", "quantity"}; response chứa order
 *   {id, number (số đơn, vd 48012), product, quantity, unit_price,
 *   total} + tokens[] (token thô giao ngay) + số dư mới. All-or-
 *   nothing: lỗi (insufficient_balance, out_of_stock...) thì không
 *   trừ tiền, không có đơn. Số đơn (number) dùng lại được làm nguồn
 *   token cho POST /boosts (field order).
 * - Lỗi: HTTP status + JSON {"error": {"code", "message"}} với code
 *   ổn định để check trong code:
 *   400 invalid_json / invalid_product / invalid_quantity (body
 *   thiếu hoặc sai); 400 invalid_invite / invalid_boosts /
 *   invalid_source / invalid_watermark (field boost sai);
 *   400 watermark_missing (xin watermark mà chưa cấu hình trong
 *   portal); 401 unauthorized (key thiếu/sai/bị thu hồi);
 *   402 insufficient_balance (nạp số dư trước); 404
 *   product_unavailable (gói không tồn tại/không mở bán); 404
 *   order_not_found / not_found; 409 out_of_stock (kho token không
 *   đủ); 409 not_enough_tokens (đơn đã chọn thiếu token); 429
 *   rate_limited (>60 req/phút); 500 internal_error (lỗi phía họ —
 *   KHÔNG bị trừ tiền); 503 boost_unavailable (boost đang tắt, thử
 *   lại sau). Nạp số dư CHỈ làm trong portal (mục Charge), API
 *   không nạp được.
 *
 * API key đọc từ Setting `veyra_api_key` (bảng Setting DB web shop;
 * khoá chứa "api_key" nên setSetting/getSettings tự mã hoá AES-GCM
 * qua secret-box). Key KHÔNG bao giờ vào log/thông báo lỗi.
 */
import { getSettings } from "./settings";
import { prisma } from "./db";
import { encryptSecret, decryptSecret } from "./secret-box";

export const VEYRA_API_BASE = "https://www.veyraboosts.com/api/v1";
export const VEYRA_SETTING_KEY = "veyra_api_key";
/** Phí boost Veyra thu trên mỗi boost (€0,02 — theo tài liệu). */
export const VEYRA_FEE_PER_BOOST_EUR = 0.02;
/** Giá token stock theo tài liệu ("currently") — CHỈ để ước tính. */
export const VEYRA_TOKEN_PRICE_EUR = { "1month": 0.32, "3month": 0.82 } as const;
export type VeyraProduct = keyof typeof VEYRA_TOKEN_PRICE_EUR;
export const VEYRA_PRODUCTS = Object.keys(VEYRA_TOKEN_PRICE_EUR) as VeyraProduct[];

export type VeyraBoostStatus = "humanizing" | "boosting" | "completed" | "failed";

export interface VeyraBoostAccount {
  token: string; // đã masked phía Veyra — hiện nguyên trạng, không giải mã được
  watermark: string | null;
  boost: string | null;
  boosts: number;
  note: string | null;
}

export interface VeyraBoost {
  id: string;
  status: string; // humanizing | boosting | completed | failed (giữ string để không vỡ khi Veyra thêm trạng thái)
  invite: string;
  boostsRequested: number;
  boostsApplied: number;
  tokens: number;
  watermark: boolean;
  source: string | null; // "stock" | "order" theo response mẫu
  orderId: string | null;
  feeEur: number | null;
  currency: string;
  providerStatus: string | null;
  error: string | null;
  accounts: VeyraBoostAccount[];
  createdAt: string | null;
  finishedAt: string | null;
}

export interface VeyraBalance {
  balance: number;
  currency: string;
}

/** Lỗi từ Veyra (hoặc lỗi cấu hình phía mình) — message đã dịch
 *  tiếng Việt rõ ràng theo bảng code của tài liệu; code gốc giữ ở
 *  .code để code gọi check theo điều kiện khi cần. */
export class VeyraBoostError extends Error {
  code: string;
  httpStatus: number;
  constructor(code: string, httpStatus: number, message: string) {
    super(message);
    this.name = "VeyraBoostError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

const ERROR_VI: Record<string, string> = {
  missing_key: "Chưa nhập API key Veyra — nhập key ở mục Cấu hình Veyra trên trang này trước.",
  invalid_json: "Dữ liệu gửi lên Veyra không hợp lệ (invalid_json).",
  invalid_product: "Gói token không hợp lệ — chỉ có gói 1month hoặc 3month.",
  invalid_quantity: "Số lượng gửi lên Veyra không hợp lệ (invalid_quantity).",
  invalid_invite: "Link invite không hợp lệ — hãy dùng invite không hết hạn và không giới hạn lượt dùng.",
  invalid_boosts: "Số boost không hợp lệ — phải là số chẵn từ 2 đến 200.",
  invalid_source: "Nguồn token không hợp lệ — chọn Mua từ Veyra (stock) hoặc Kho token của mình (đơn đã mua).",
  invalid_watermark: "Tuỳ chọn watermark không hợp lệ.",
  watermark_missing: "Chưa cấu hình watermark trong portal Veyra — vào portal Veyra → mục Watermarks để tạo watermark trước, hoặc tắt công tắc watermark.",
  unauthorized: "API key Veyra không đúng hoặc đã bị thu hồi — kiểm tra lại key ở mục Cấu hình Veyra.",
  insufficient_balance: "Số dư Veyra không đủ — nạp thêm trong portal Veyra (mục Charge) rồi thử lại.",
  product_unavailable: "Gói token này hiện không tồn tại hoặc không mở bán — thử gói khác.",
  order_not_found: "Không tìm thấy đơn token đó trong tài khoản Veyra — kiểm tra lại ID/số đơn.",
  not_found: "Không tìm thấy boost với ID này trong tài khoản Veyra.",
  out_of_stock: "Kho token của Veyra không đủ cho số boost này — giảm số lượng hoặc thử lại sau.",
  not_enough_tokens: "Đơn token đã chọn không còn đủ token cho số boost này.",
  rate_limited: "Đang gọi Veyra quá nhanh (giới hạn 60 lần/phút) — chờ một chút rồi thử lại.",
  internal_error: "Veyra gặp lỗi nội bộ — đơn này KHÔNG bị trừ tiền, thử lại sau ít phút.",
  boost_unavailable: "Tính năng boost của Veyra đang tạm tắt — thử lại sau.",
  network: "Không gọi được tới Veyra (lỗi mạng/timeout) — kiểm tra kết nối rồi thử lại.",
  bad_response: "Veyra trả về dữ liệu không đọc được — thử lại sau ít phút.",
};

export function veyraErrorVi(code: string, fallback?: string): string {
  return ERROR_VI[code] || fallback || `Veyra báo lỗi (${code}).`;
}

/* ───────────────── Cấu hình / HTTP ───────────────── */

export interface VeyraConfig {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

async function resolveConfig(cfg?: Partial<VeyraConfig>): Promise<{ apiKey: string; baseUrl: string; fetchImpl: typeof fetch; timeoutMs: number }> {
  // cfg truyền tường minh apiKey (kể cả rỗng — đường test) thì tôn
  // trọng tuyệt đối; không truyền mới đọc Setting đã mã hoá.
  let apiKey: string;
  if (cfg && "apiKey" in cfg) {
    apiKey = String(cfg.apiKey ?? "").trim();
  } else {
    const s = await getSettings();
    apiKey = String(s[VEYRA_SETTING_KEY] || "").trim();
  }
  if (!apiKey) throw new VeyraBoostError("missing_key", 0, veyraErrorVi("missing_key"));
  return {
    apiKey,
    baseUrl: (cfg?.baseUrl || VEYRA_API_BASE).replace(/\/+$/, ""),
    fetchImpl: cfg?.fetchImpl || fetch,
    timeoutMs: cfg?.timeoutMs && cfg.timeoutMs > 0 ? cfg.timeoutMs : 30_000,
  };
}

/** Trang đã cấu hình API key Veyra hay chưa (chỉ trả boolean —
 *  không lộ key ra ngoài lib này). */
export async function veyraKeyConfigured(): Promise<boolean> {
  const s = await getSettings();
  return Boolean(String(s[VEYRA_SETTING_KEY] || "").trim());
}

async function veyraFetch(path: string, init: { method?: string; body?: unknown }, cfg?: Partial<VeyraConfig>): Promise<unknown> {
  const c = await resolveConfig(cfg);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), c.timeoutMs);
  let res: Response;
  try {
    res = await c.fetchImpl(`${c.baseUrl}${path}`, {
      method: init.method || "GET",
      headers: {
        Authorization: `Bearer ${c.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: ctrl.signal,
    });
  } catch {
    // Không đính kèm lỗi gốc: message fetch có thể chứa URL — URL ở
    // đây không chứa key (key nằm ở header) nhưng giữ thông báo sạch.
    throw new VeyraBoostError("network", 0, veyraErrorVi("network"));
  } finally {
    clearTimeout(timer);
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok) {
    const e = (json as { error?: { code?: unknown; message?: unknown } } | null)?.error;
    const code = typeof e?.code === "string" && e.code ? e.code : `http_${res.status}`;
    const rawMsg = typeof e?.message === "string" ? e.message : undefined;
    throw new VeyraBoostError(code, res.status, veyraErrorVi(code, rawMsg));
  }
  if (json === null || typeof json !== "object") {
    throw new VeyraBoostError("bad_response", res.status, veyraErrorVi("bad_response"));
  }
  return json;
}

/* ───────────────── Parse response ───────────────── */

function num(v: unknown, dflt = 0): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : dflt;
}
function str(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}

/** Parse 1 object boost thô (snake_case theo tài liệu) → VeyraBoost. */
export function parseVeyraBoost(raw: unknown): VeyraBoost {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const accountsRaw = Array.isArray(b.accounts) ? b.accounts : [];
  return {
    id: String(b.id ?? ""),
    status: String(b.status ?? ""),
    invite: String(b.invite ?? ""),
    boostsRequested: num(b.boosts_requested),
    boostsApplied: num(b.boosts_applied),
    tokens: num(b.tokens),
    watermark: b.watermark === true,
    source: str(b.source),
    orderId: b.order_id === null || b.order_id === undefined ? null : String(b.order_id),
    feeEur: b.fee === null || b.fee === undefined ? null : num(b.fee),
    currency: String(b.currency ?? "EUR"),
    providerStatus: str(b.provider_status),
    error: str(b.error),
    accounts: accountsRaw.map((a) => {
      const ac = (a && typeof a === "object" ? a : {}) as Record<string, unknown>;
      return {
        token: String(ac.token ?? ""),
        watermark: str(ac.watermark),
        boost: str(ac.boost),
        boosts: num(ac.boosts),
        note: str(ac.note),
      };
    }),
    createdAt: str(b.created_at),
    finishedAt: str(b.finished_at),
  };
}

/* ───────────────── API công khai ───────────────── */

export async function getVeyraBalance(cfg?: Partial<VeyraConfig>): Promise<VeyraBalance> {
  const json = (await veyraFetch("/balance", {}, cfg)) as Record<string, unknown>;
  return { balance: num(json.balance), currency: String(json.currency ?? "EUR") };
}

export interface CreateBoostInput {
  invite: string;
  boosts: number;
  /** Nguồn token: MUA TỪ VEYRA — lấy token mới từ stock của Veyra
   *  theo gói (trừ tiền token + phí). Gửi product HOẶC order. */
  product?: VeyraProduct;
  /** Nguồn token: KHO TOKEN CỦA MÌNH — dùng token của một đơn mình
   *  đã mua và đang giữ (ID hoặc số đơn); KHÔNG phát sinh mua mới,
   *  chỉ tính phí boost. */
  order?: string;
  watermark?: boolean;
}

/** Kiểm tra dữ liệu tạo boost PHÍA MÌNH trước khi gọi Veyra (lớp
 *  chặn thứ nhất; Veyra vẫn kiểm lại và trả code riêng). Trả về
 *  thông báo lỗi tiếng Việt hoặc null khi hợp lệ. */
export function validateCreateBoostInput(input: CreateBoostInput): string | null {
  const invite = String(input.invite ?? "").trim();
  if (!invite) return "Chưa nhập link invite của server cần boost.";
  if (invite.length > 200) return "Link invite quá dài (tối đa 200 ký tự).";
  if (/\s/.test(invite)) return "Link invite không được chứa khoảng trắng.";
  const boosts = input.boosts;
  if (!Number.isInteger(boosts) || boosts < 2 || boosts > 200 || boosts % 2 !== 0) {
    return "Số boost phải là số chẵn từ 2 đến 200 (mỗi token = 2 boost).";
  }
  const hasProduct = Boolean(input.product);
  const hasOrder = Boolean(String(input.order ?? "").trim());
  if (hasProduct === hasOrder) {
    return "Phải chọn đúng MỘT nguồn token: Mua từ Veyra theo gói, hoặc Kho token của mình (dùng token của một đơn đã mua).";
  }
  if (hasProduct && !VEYRA_PRODUCTS.includes(input.product as VeyraProduct)) {
    return "Gói token không hợp lệ — chỉ có gói 1month hoặc 3month.";
  }
  return null;
}

/** Ước tính chi phí theo GIÁ TÀI LIỆU ("currently" — giá có thể
 *  đổi; số trừ thật do Veyra tính khi tạo boost). Nguồn order: chỉ
 *  phí boost; nguồn stock: giá token × số token + phí boost. */
export function estimateBoostCostEur(boosts: number, source: { product: VeyraProduct } | { order: string }): { tokens: number; tokenCostEur: number; feeEur: number; totalEur: number } {
  const tokens = Math.ceil(boosts / 2);
  const feeEur = Math.round(boosts * VEYRA_FEE_PER_BOOST_EUR * 100) / 100;
  const tokenCostEur = "product" in source ? Math.round(tokens * VEYRA_TOKEN_PRICE_EUR[source.product] * 100) / 100 : 0;
  return { tokens, tokenCostEur, feeEur, totalEur: Math.round((tokenCostEur + feeEur) * 100) / 100 };
}

export async function createVeyraBoost(input: CreateBoostInput, cfg?: Partial<VeyraConfig>): Promise<{ boost: VeyraBoost; balanceAfter: number | null }> {
  const invalid = validateCreateBoostInput(input);
  if (invalid) throw new VeyraBoostError("invalid_input", 0, invalid);
  const body: Record<string, unknown> = {
    invite: String(input.invite).trim(),
    boosts: input.boosts,
    watermark: input.watermark === true,
  };
  if (input.product) body.product = input.product;
  else body.order = String(input.order).trim();
  const json = (await veyraFetch("/boosts", { method: "POST", body }, cfg)) as Record<string, unknown>;
  const boostRaw = (json.boost && typeof json.boost === "object" ? json.boost : json) as Record<string, unknown>;
  return { boost: parseVeyraBoost(boostRaw), balanceAfter: balanceAfterFrom(json) };
}

export async function getVeyraBoost(id: string, cfg?: Partial<VeyraConfig>): Promise<VeyraBoost> {
  const json = (await veyraFetch(`/boosts/${encodeURIComponent(id)}`, {}, cfg)) as Record<string, unknown>;
  return parseVeyraBoost(json.boost && typeof json.boost === "object" ? json.boost : json);
}

export async function listVeyraBoosts(limit = 20, cfg?: Partial<VeyraConfig>): Promise<VeyraBoost[]> {
  const lim = Math.min(50, Math.max(1, Math.floor(limit) || 20));
  const json = (await veyraFetch(`/boosts?limit=${lim}`, {}, cfg)) as Record<string, unknown>;
  const arr = Array.isArray(json.boosts) ? json.boosts : [];
  return arr.map(parseVeyraBoost);
}

/* ───────────────── Mua token (POST /orders) ───────────────── */

export interface VeyraTokenOrder {
  id: string;
  number: number; // số đơn phía Veyra (vd 48012) — dùng làm field order khi boost
  product: string;
  quantity: number;
  unitPriceEur: number;
  totalEur: number;
  currency: string;
}

export interface CreateOrderInput {
  product: VeyraProduct;
  quantity: number; // 1..1000 token
}

/** Kiểm tra dữ liệu mua token phía mình trước khi gọi Veyra. */
export function validateCreateOrderInput(input: CreateOrderInput): string | null {
  if (!VEYRA_PRODUCTS.includes(input.product as VeyraProduct)) {
    return "Gói token không hợp lệ — chỉ có gói 1month hoặc 3month.";
  }
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 1000) {
    return "Số token phải là số nguyên từ 1 đến 1000.";
  }
  return null;
}

/** Ước tính tiền mua token theo giá tài liệu (số trừ thật theo
 *  unit_price/total Veyra trả về khi mua). */
export function estimateOrderCostEur(product: VeyraProduct, quantity: number): number {
  return Math.round(quantity * (VEYRA_TOKEN_PRICE_EUR[product] ?? 0) * 100) / 100;
}

/** Parse object order thô của Veyra → VeyraTokenOrder. */
export function parseVeyraOrder(raw: unknown): VeyraTokenOrder {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    id: String(o.id ?? ""),
    number: num(o.number),
    product: String(o.product ?? ""),
    quantity: num(o.quantity),
    unitPriceEur: num(o.unit_price),
    totalEur: num(o.total),
    currency: String(o.currency ?? "EUR"),
  };
}

function balanceAfterFrom(json: Record<string, unknown>): number | null {
  if (typeof json.balance === "number") return json.balance;
  if (json.balance && typeof json.balance === "object") {
    const b = num((json.balance as Record<string, unknown>).balance, NaN);
    return Number.isFinite(b) ? b : null;
  }
  if (typeof json.new_balance === "number") return json.new_balance;
  return null;
}

/**
 * Mua token bằng số dư (Tab "Mua token"). Token thô CHỈ tồn tại
 * trong giá trị trả về của hàm này — nơi gọi (action) phải MÃ HOÁ
 * ngay trước khi lưu DB và không bao giờ ghi log token.
 */
export async function createVeyraOrder(input: CreateOrderInput, cfg?: Partial<VeyraConfig>): Promise<{ order: VeyraTokenOrder; tokens: string[]; balanceAfter: number | null }> {
  const invalid = validateCreateOrderInput(input);
  if (invalid) throw new VeyraBoostError("invalid_input", 0, invalid);
  const json = (await veyraFetch("/orders", { method: "POST", body: { product: input.product, quantity: input.quantity } }, cfg)) as Record<string, unknown>;
  const order = parseVeyraOrder(json.order && typeof json.order === "object" ? json.order : json);
  const tokensRaw = Array.isArray(json.tokens) ? json.tokens : [];
  const tokens = tokensRaw
    .map((t) => (typeof t === "string" ? t : t && typeof t === "object" ? String((t as Record<string, unknown>).token ?? "") : ""))
    .filter((t) => t.length > 0);
  return { order, tokens, balanceAfter: balanceAfterFrom(json) };
}

/* ───────────────── Bản ghi local ─────────────────
 * Lưu mỗi boost tạo QUA TOOL này vào bảng VeyraBoostRecord để đối
 * chiếu về sau (Veyra là nguồn sự thật về trạng thái; bản ghi local
 * chỉ là dấu vết + lớp hiển thị khi Veyra không gọi được). */

export interface BoostRecordInput {
  createdBy: string;
  source: "stock" | "order";
  product?: string | null;
  orderRef?: string | null;
}

export async function saveBoostRecord(boost: VeyraBoost, meta: BoostRecordInput): Promise<void> {
  await prisma.veyraBoostRecord.upsert({
    where: { veyraId: boost.id },
    create: {
      veyraId: boost.id,
      invite: boost.invite,
      boostsRequested: boost.boostsRequested,
      boostsApplied: boost.boostsApplied,
      tokens: boost.tokens,
      source: meta.source,
      product: meta.product ?? null,
      orderRef: meta.orderRef ?? null,
      watermark: boost.watermark,
      status: boost.status || "boosting",
      feeEur: boost.feeEur,
      error: boost.error,
      createdBy: meta.createdBy,
    },
    update: {
      boostsApplied: boost.boostsApplied,
      tokens: boost.tokens,
      status: boost.status || "boosting",
      feeEur: boost.feeEur,
      error: boost.error,
    },
  });
}

export async function syncBoostRecord(boost: VeyraBoost): Promise<void> {
  await prisma.veyraBoostRecord.updateMany({
    where: { veyraId: boost.id },
    data: {
      boostsApplied: boost.boostsApplied,
      tokens: boost.tokens,
      status: boost.status || "boosting",
      feeEur: boost.feeEur,
      error: boost.error,
    },
  });
}

/** Chốt chống tạo trùng khi bấm 2 lần/mạng lag gửi lại form: một
 *  boost GIỐNG HỆT (invite + số boost + nguồn + watermark) tạo bởi
 *  cùng người trong cửa sổ ngắn mà vẫn đang chạy → coi là trùng.
 *  Tạo boost là thao tác TRỪ TIỀN THẬT nên thà chặn nhầm một lần
 *  (người dùng đổi thông số hoặc chờ boost kia xong) còn hơn trừ
 *  tiền hai lần cho một lần bấm. */
/* ── Đơn mua token: lưu MÃ HOÁ, chỉ giải mã khi chủ shop bấm
 * hiện/chép trong lịch sử. Token thô không vào log/audit/thông
 * báo; bản ghi chỉ được tạo SAU khi API mua thành công (lỗi API =
 * không lưu gì — all-or-nothing). ── */

export async function saveTokenOrderRecord(order: VeyraTokenOrder, tokens: string[], createdBy: string): Promise<number> {
  const tokensEnc = encryptSecret(JSON.stringify(tokens));
  const row = await prisma.veyraTokenOrder.create({
    data: {
      veyraId: order.id,
      number: order.number,
      product: order.product,
      quantity: order.quantity,
      unitPriceEur: order.unitPriceEur,
      totalEur: order.totalEur,
      tokensEnc,
      createdBy,
    },
  });
  // KHO TOKEN ĐÃ BỎ (Tín lệnh 2026-12-02 21:31): KHÔNG ghi vào
  // bảng VaultToken nữa — bản ghi đơn ở trên là sổ mua duy nhất,
  // dữ liệu kho cũ giữ nguyên inert trong DB.
  return row.id;
}

/** Giải mã token của 1 đơn đã lưu — CHỈ gọi từ action đã qua
 *  requireDashSession khi chủ shop chủ động bấm hiện/chép. */
export async function revealTokenOrderTokens(recordId: number): Promise<string[]> {
  const row = await prisma.veyraTokenOrder.findUnique({ where: { id: recordId }, select: { tokensEnc: true } });
  if (!row) return [];
  try {
    const arr = JSON.parse(decryptSecret(row.tokensEnc) || "[]");
    return Array.isArray(arr) ? arr.map((t) => String(t)) : [];
  } catch {
    return [];
  }
}

/** Chốt chống mua trùng khi bấm 2 lần: đơn mua GIỐNG HỆT (gói +
 *  số lượng) của cùng người trong cửa sổ ngắn → coi là trùng. */
export async function findRecentDuplicateOrder(input: CreateOrderInput & { createdBy: string }, windowMs = 20_000) {
  const since = new Date(Date.now() - windowMs);
  const rows = await prisma.veyraTokenOrder.findMany({
    where: {
      createdBy: input.createdBy,
      product: input.product,
      quantity: input.quantity,
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
    take: 1,
  });
  return rows[0] ?? null;
}

export interface DuplicateBoostQuery {
  invite: string;
  boosts: number;
  watermark?: boolean;
  createdBy: string;
  source: "stock" | "order";
  product?: string | null;
  orderRef?: string | null;
}

export async function findRecentDuplicateBoost(input: DuplicateBoostQuery, windowMs = 30_000) {
  const since = new Date(Date.now() - windowMs);
  const rows = await prisma.veyraBoostRecord.findMany({
    where: {
      createdBy: input.createdBy,
      invite: String(input.invite).trim(),
      boostsRequested: input.boosts,
      source: input.source,
      product: input.source === "stock" ? (input.product ?? null) : null,
      orderRef: input.source === "order" ? (input.orderRef ?? null) : null,
      watermark: input.watermark === true,
      status: { in: ["humanizing", "boosting"] },
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
    take: 1,
  });
  return rows[0] ?? null;
}

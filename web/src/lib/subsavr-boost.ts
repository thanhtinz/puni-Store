import { createHash } from "node:crypto";
import type { Provider } from "@prisma/client";
import { ssFetch, SubsavrError } from "./subsavr";

/**
 * Driver SubSavr SERVER BOOST API — nguồn boost THỨ HAI của shop
 * (Tín lệnh 2026-12-02 20:56: boost lấy từ 2 nguồn Veyra + SubSavr,
 * tự đổi nguồn khi một bên hết stock).
 *
 * ═══ TRÍCH LỤC HỢP ĐỒNG (docs chính thức HIỆN HÀNH
 * subsavr.store/reseller-api-docs, đọc toàn văn 2026-12-02) ═══
 * - Base: https://subsavr.store/api/reseller/v1/boosts — CÙNG API
 *   key Bearer + Store Balance với API decor (lib subsavr.ts).
 * - GET /boosts/catalogue → { currency: "EUR", products[] } — mỗi
 *   product: duration ("1m"|"3m"), unit_boosts: 2 (giá theo ĐƠN VỊ
 *   2 boost), unit_price_eur_cents, status, available_boosts,
 *   available. Paused -> available: false (vẫn liệt kê); Hidden ->
 *   KHÔNG có trong danh sách. Key chỉ-đọc cũng gọi được.
 * - POST /boosts/quote { amount (CHẴN 2..200), duration, invite }
 *   -> total_eur_cents (server tính đủ) + server_preview.guild.id.
 *   Quote KHÔNG giữ stock, KHÔNG trừ tiền; quote/order live đều
 *   kiểm tra invite trước khi trả tiền.
 * - POST /boosts/orders { amount, duration, invite, request_id
 *   (UUID v4 TỰ TẠO + LƯU TRƯỚC), expected_total_eur_cents } (+
 *   expected_guild_id tuỳ chọn từ quote; humanize tuỳ chọn — shop
 *   KHÔNG dùng). Cùng request_id + cùng payload = cùng đơn, không
 *   trừ 2 lần. "An uncertain request must keep its original ID and
 *   unchanged payload" — khi kết quả POST chưa rõ: ĐỌC LẠI trạng
 *   thái trước, cần gửi lại thì giữ nguyên ID + payload.
 * - GET /boosts/orders/{request_id} -> đơn + applied_boosts /
 *   failed_boosts (null = chưa rõ). Trạng thái: preparing, queued,
 *   processing, delivered, partial, failed, unconfirmed, stopped.
 *   "Acceptance confirms that the request was recorded. Delivery is
 *   confirmed by the saved order's delivery status and counts."
 * - Webhook chung nhận thêm boost.order.updated (data có mode,
 *   test_mode, request_id, status, applied_boosts, failed_boosts):
 *   fulfil THẬT chỉ khi mode: "live" VÀ test_mode: false.
 * - Sandbox /boosts/sandbox/*: mô phỏng, không tiêu số dư, không
 *   chạm Discord (mode: "sandbox", test_mode: true, currency TEST).
 * - Lỗi: { error, message } — 400 invalid_request /
 *   insufficient_balance; 409 selling_price_changed /
 *   checkout_conflict / item_unavailable; 429 rate_limited;
 *   503 orders_paused (đơn: thử lại với CÙNG request_id).
 *
 * ═══ KIỂM CHỨNG SỐNG (VPS production, key thật qua ssFetch,
 * 2026-12-02 — raw lưu ở ~/workspace/veyra-subsavr-research/
 * SUBSAVR-BOOST-LIVE-20261202.json) ═══
 * - GET /boosts/catalogue: 1m active, available_boosts=260,
 *   unit 27 cents; 3m PAUSED, available_boosts=0, giá null. Response
 *   thật có thêm trường ngoài docs (id "own-boosts:1m", on_hold,
 *   stock_checked_at_ms...) -> parse PHÒNG THỦ, chỉ đọc trường docs.
 * - POST /boosts/quote live 1m (amount 2): total_eur_cents=27,
 *   server_preview.guild.id có thật; currency trả "BALANCE".
 * - POST /boosts/quote live 3m: HTTP 409 với error code
 *   **insufficient_boost_stock** — mã HẾT STOCK riêng của boost,
 *   KHÔNG có trong bảng lỗi của docs (docs chỉ liệt kê
 *   item_unavailable cho 409). Driver nhận CẢ HAI mã là hết stock.
 * - Sandbox quote/order/GET: chạy đúng docs (delivered,
 *   applied_boosts đủ, charged 0).
 * - POST /boosts/orders LIVE: chưa gọi (không tiêu tiền để chứng
 *   minh; hình dạng đã chứng minh qua sandbox cùng contract +
 *   quote live). Đánh dấu PENDING-live-order — fulfil thật đầu
 *   tiên sẽ là bằng chứng, lỗi có đường fail-closed/đối soát.
 */

export type SsBoostDuration = "1m" | "3m";

export function monthsToSsDuration(months: number): SsBoostDuration {
  return months === 3 ? "3m" : "1m";
}

export interface SsBoostCatalogueEntry {
  duration: SsBoostDuration;
  /** Trạng thái thô phía SubSavr ("active" | "paused" | ...). */
  status: string;
  /** Giá EUR cents cho 1 đơn vị = unitBoosts boost. null khi paused/chưa có giá. */
  unitPriceEurCents: number | null;
  /** Số boost trong 1 đơn vị giá (docs: 2). */
  unitBoosts: number;
  /** Số boost còn giao được; null = không rõ số lượng. */
  availableBoosts: number | null;
  available: boolean;
}

export interface SsBoostQuote {
  totalEurCents: number;
  unitPriceEurCents: number | null;
  /** guild.id từ server_preview của quote (để gắn expected_guild_id khi tạo đơn). */
  guildId: string | null;
}

export interface SsBoostOrder {
  requestId: string;
  orderNumber: string | null;
  status: string;
  amount: number;
  appliedBoosts: number | null;
  failedBoosts: number | null;
  totalEurCents: number | null;
  /** mode/test_mode phía SubSavr: fulfil thật CHỈ khi mode "live" + test_mode false. */
  mode: string | null;
  testMode: boolean;
}

function numOrNull(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** Parse catalogue (hàm THUẦN để test): chỉ nhận entry có duration
 *  1m/3m; trường lạ bỏ qua; available chỉ true khi === true. */
export function parseSsBoostCatalogue(j: unknown): SsBoostCatalogueEntry[] {
  const arr = Array.isArray((j as { products?: unknown })?.products) ? (j as { products: unknown[] }).products : [];
  const out: SsBoostCatalogueEntry[] = [];
  for (const raw of arr) {
    const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (p.duration !== "1m" && p.duration !== "3m") continue;
    out.push({
      duration: p.duration,
      status: String(p.status ?? ""),
      unitPriceEurCents: numOrNull(p.unit_price_eur_cents),
      unitBoosts: numOrNull(p.unit_boosts) ?? 2,
      availableBoosts: numOrNull(p.available_boosts),
      available: p.available === true,
    });
  }
  return out;
}

export function parseSsBoostQuote(j: unknown): SsBoostQuote {
  const q = (j && typeof j === "object" ? j : {}) as Record<string, unknown>;
  const guild = (q.server_preview as { guild?: { id?: unknown } } | undefined)?.guild;
  return {
    totalEurCents: numOrNull(q.total_eur_cents) ?? NaN,
    unitPriceEurCents: numOrNull(q.unit_price_eur_cents),
    guildId: guild?.id != null ? String(guild.id) : null,
  };
}

export function parseSsBoostOrder(j: unknown): SsBoostOrder {
  const o = (j && typeof j === "object" ? j : {}) as Record<string, unknown>;
  return {
    requestId: String(o.request_id ?? ""),
    orderNumber: o.order_number == null ? null : String(o.order_number),
    status: String(o.status ?? ""),
    amount: numOrNull(o.amount) ?? 0,
    appliedBoosts: numOrNull(o.applied_boosts),
    failedBoosts: numOrNull(o.failed_boosts),
    totalEurCents: numOrNull(o.total_eur_cents),
    mode: typeof o.mode === "string" ? o.mode : null,
    testMode: o.test_mode === true,
  };
}

/** Phân loại trạng thái đơn boost SubSavr (hàm THUẦN):
 *  delivered -> đủ (applied lấy theo applied_boosts nếu có);
 *  partial -> đã giao một phần (applied_boosts là số đã vào);
 *  failed/stopped -> chết dứt điểm, 0 boost được tính;
 *  còn lại (preparing/queued/processing/unconfirmed/lạ) -> pending.
 *  Đơn sandbox (test_mode/mode sandbox) KHÔNG BAO GIỜ được tính là
 *  giao thật — caller phải kiểm isLiveSsBoostOrder trước. */
export function classifySsBoostOrder(o: SsBoostOrder): {
  kind: "delivered" | "partial" | "failed" | "pending";
  applied: number;
} {
  const st = o.status.toLowerCase();
  if (st === "delivered") return { kind: "delivered", applied: o.appliedBoosts ?? o.amount };
  if (st === "partial") return { kind: "partial", applied: o.appliedBoosts ?? 0 };
  if (st === "failed" || st === "stopped") return { kind: "failed", applied: 0 };
  return { kind: "pending", applied: o.appliedBoosts ?? 0 };
}

/** Đơn có phải đơn LIVE thật không (docs: fulfil requires
 *  mode: "live" and test_mode: false). Response live không phải
 *  lúc nào cũng kèm mode -> chỉ loại khi có dấu sandbox rõ ràng. */
export function isLiveSsBoostOrder(o: SsBoostOrder): boolean {
  if (o.testMode) return false;
  if (o.mode && o.mode.toLowerCase() === "sandbox") return false;
  return true;
}

/** Lỗi HẾT STOCK phía SubSavr boost: 409 insufficient_boost_stock
 *  (mã thật đã kiểm chứng sống — ngoài bảng docs) hoặc
 *  item_unavailable (theo docs). */
export function isSsBoostStockError(e: unknown): boolean {
  return e instanceof SubsavrError
    && (e.code === "SUBSAVR_INSUFFICIENT_BOOST_STOCK" || e.code === "SUBSAVR_ITEM_UNAVAILABLE");
}

/** Lỗi phía SubSavr là DỨT ĐIỂM cho payload này (đơn chắc chắn
 *  không được tạo): 400/401/403/404/409 theo SubsavrError.definitive,
 *  trừ các mã có đường xử lý riêng (stock, selling_price_changed). */
export function isSsBoostDefinitiveError(e: unknown): boolean {
  return e instanceof SubsavrError && e.definitive;
}

export async function ssBoostCatalogue(provider: Provider): Promise<SsBoostCatalogueEntry[]> {
  const j = await ssFetch(provider, "/boosts/catalogue");
  return parseSsBoostCatalogue(j);
}

export interface SsBoostSelection {
  amount: number;
  duration: SsBoostDuration;
  invite: string;
}

export async function ssBoostQuote(provider: Provider, sel: SsBoostSelection): Promise<SsBoostQuote> {
  const j = await ssFetch(provider, "/boosts/quote", {
    method: "POST",
    body: JSON.stringify({ amount: sel.amount, duration: sel.duration, invite: sel.invite }),
  });
  const q = parseSsBoostQuote(j);
  if (!Number.isFinite(q.totalEurCents)) {
    throw new SubsavrError(0, "SubSavr trả quote boost không hợp lệ", "SUBSAVR_BAD_QUOTE");
  }
  return q;
}

export async function ssBoostCreateOrder(
  provider: Provider,
  input: SsBoostSelection & { requestId: string; expectedTotalEurCents: number; expectedGuildId?: string | null },
): Promise<SsBoostOrder> {
  const j = await ssFetch(provider, "/boosts/orders", {
    method: "POST",
    body: JSON.stringify({
      amount: input.amount,
      duration: input.duration,
      invite: input.invite,
      request_id: input.requestId,
      expected_total_eur_cents: input.expectedTotalEurCents,
      ...(input.expectedGuildId ? { expected_guild_id: input.expectedGuildId } : {}),
    }),
  });
  return parseSsBoostOrder(j);
}

export async function ssBoostGetOrder(provider: Provider, requestId: string): Promise<SsBoostOrder> {
  const j = await ssFetch(provider, `/boosts/orders/${encodeURIComponent(requestId)}`);
  return parseSsBoostOrder(j);
}

/** request_id xác định (UUID v4 từ sha256) cho 1 chunk boost
 *  SubSavr của 1 đơn web — phát lại/recovery luôn dùng lại đúng ID
 *  này nên SubSavr không trừ tiền hai lần (cùng chuẩn
 *  subsavrRequestId của luồng decor, namespace riêng "subsavr-boost"). */
export function subsavrBoostRequestId(orderCode: string, chunkKey: string): string {
  const h = createHash("sha256").update(`subsavr-boost:${orderCode}:${chunkKey}`).digest("hex");
  const variant = ((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(18, 20)}-${h.slice(20, 32)}`;
}

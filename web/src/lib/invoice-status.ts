import { prisma } from "./db";
import type { InvoiceStatus, SuccessInvoiceInput } from "./invoice-success";

/**
 * ================================================================
 *  ẢNH HOÁ ĐƠN THEO TRẠNG THÁI ĐƠN (Tín chốt 2026-11-29, đính
 *  chính 13:31 EST — mô hình SỬA TIN CŨ):
 *   - Đơn MỚI: đăng ĐÚNG 1 tin ảnh hoá đơn ở kênh ticket của đơn
 *     + 1 tin ở DM khách (ảnh = trạng thái hiện tại của đơn).
 *   - Mỗi lần đơn ĐỔI TRẠNG THÁI thật sau đó: SỬA (edit) chính 2
 *     tin đã lưu để thay ảnh sang trạng thái mới — TUYỆT ĐỐI
 *     không đăng tin mới cho cùng một đơn.
 *   - Chỉ khi tin đã lưu bị xoá khỏi Discord (Unknown Message)
 *     mới đăng tin thay thế và cập nhật messageId.
 *   - Lưu lại trạng thái cũ / webhook bắn lại / poller chạy lại:
 *     không sửa, không gửi gì.
 *
 *  Lib này là tầng DỮ LIỆU + ÁNH XẠ thuần (bot/index.ts là tầng
 *  Discord: syncOrderInvoiceImages):
 *   - invoiceStatusForOrder: trạng thái HIỆN TẠI của đơn -> trạng
 *     thái ảnh phải hiển thị (duy nhất một). AWAITING_PAYMENT mà
 *     tiền đã về nhưng chờ đối soát (cờ payManualReview) ->
 *     "processing"; phiên cổng EXPIRED mà đơn còn sống (khách
 *     được chọn lại cổng) -> "failed".
 *   - buildStatusInvoiceInput: dữ kiện ảnh từ đơn THẬT (mã PRE /
 *     số ST của đơn stock, sản phẩm — gói ×SL, đơn giá, giảm giá,
 *     phương thức theo cổng của đơn).
 *   - Trạng thái hiển thị + messageId của từng bề mặt lưu PHẲNG
 *     trong discordMeta: invoiceImg{Ticket,Dm}{Msg,Status}.
 *     claimInvoiceSurface CAS trên discordMeta (mẫu
 *     claimOrderGateway): chỉ lần chuyển trạng thái THẬT đầu tiên
 *     claim được; gửi/sửa hỏng thì release trả lại trạng thái cũ
 *     để lượt sau thử lại. 2 bề mặt độc lập hoàn toàn.
 *  ================================================================
 */

export type InvoiceSurface = "ticket" | "dm";

export const INVOICE_SURFACE_KEYS: Record<InvoiceSurface, { msg: string; status: string }> = {
  ticket: { msg: "invoiceImgTicketMsg", status: "invoiceImgTicketStatus" },
  dm: { msg: "invoiceImgDmMsg", status: "invoiceImgDmStatus" },
};

function parseMeta(raw: string | null | undefined): Record<string, any> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

/** Trạng thái đơn đã thu tiền — ảnh hiển thị là "success" cho cả
 *  chặng sau thanh toán (PAID -> PENDING/DELIVERED/...). */
const PAID_FAMILY = new Set(["PAID", "PENDING", "DELIVERED", "COMPLETED", "WARRANTY"]);

/**
 * Ánh xạ THUẦN: trạng thái hiện tại của đơn (+ cờ đối soát + trạng
 * thái phiên cổng) -> trạng thái ảnh phải hiển thị, hoặc null khi
 * trạng thái đơn không có ảnh. "failed" CHỈ khi phiên cổng đã
 * EXPIRED (sự kiện Boltcoin EXPIRED/FAILED ở tầng settle đặt phiên
 * EXPIRED trong khi đơn còn AWAITING_PAYMENT để khách chọn lại
 * cổng) và đơn KHÔNG ở nhánh chờ đối soát (tiền thật đã về thì
 * hiện "processing", không báo "thất bại"). Đơn bị huỷ vì hết hạn
 * phiên đi qua CANCELED nên hiện "canceled", không hiện "failed".
 */
export function invoiceStatusForOrder(
  order: { status: string; discordMeta: string | null },
  ppStatus?: string | null,
): InvoiceStatus | null {
  const meta = parseMeta(order.discordMeta);
  if (order.status === "AWAITING_PAYMENT") {
    if (meta.payManualReview) return "processing";
    if (ppStatus === "EXPIRED") return "failed";
    return "awaiting";
  }
  if (PAID_FAMILY.has(order.status)) return "success";
  // Dữ kiện cũ: PARTIAL "Giao một phần" đã bỏ khỏi mọi bề mặt (lệnh
  // Tín 2026-11-29) và không còn đường nào gán nữa — đơn cũ nào còn
  // mang trạng thái này vẫn hiện ảnh như đơn đã thanh toán (success)
  // để không vỡ hoá đơn.
  if (order.status === "PARTIAL") return "success";
  if (order.status === "CANCELED") return "canceled";
  if (order.status === "REFUNDED") return "refunded";
  return null;
}

/**
 * Số tiền cho ảnh, thuần: đơn giá × SL − giảm giá = order.total
 * TUYỆT ĐỐI (renderer tự tính tổng từ dòng + giảm giá nên 2 số
 * này phải khớp nhau từng đồng). Đơn giá ưu tiên giá gói tại lúc
 * dựng ảnh; giảm giá trên ảnh = đơn giá × SL − tổng đơn = TOÀN BỘ
 * phần giảm thật của đơn (mã giảm + reseller). Giá gói đã bị sửa
 * xuống dưới tổng đơn (trường hợp bệnh lý) thì nâng đơn giá tối
 * thiểu để tổng vẫn khớp, phần chênh < SL đồng nằm ở dòng giảm.
 */
export function invoiceMoneyFor(
  order: { total: number; quantity: number; promoDiscount?: number | null; passDiscount?: number | null },
  variantPrice?: number | null,
): { unitVnd: number; discountVnd: number } {
  const qty = Math.max(1, Math.floor(order.quantity) || 1);
  const derived = (order.total + Math.max(0, order.promoDiscount || 0) + Math.max(0, order.passDiscount || 0)) / qty;
  let unit = variantPrice && variantPrice > 0 ? Math.floor(variantPrice) : Math.ceil(derived);
  if (unit * qty < order.total) unit = Math.ceil(order.total / qty);
  return { unitVnd: unit, discountVnd: Math.max(0, unit * qty - order.total) };
}

/** Placeholder claim sửa chữa (tin bị xoá): "PENDING:<ms>:<rand>"
 *  — KHÔNG phải messageId thật; quá 120s coi như lượt claim cũ
 *  đã chết giữa chừng, lượt mới được giành lại. */
const CLAIM_PLACEHOLDER_PREFIX = "PENDING:";
const CLAIM_PLACEHOLDER_TTL_MS = 120_000;

function claimPlaceholderAgeMs(raw: unknown): number | null {
  if (typeof raw !== "string" || !raw.startsWith(CLAIM_PLACEHOLDER_PREFIX)) return null;
  const ts = Number(raw.slice(CLAIM_PLACEHOLDER_PREFIX.length).split(":")[0]);
  return Number.isFinite(ts) ? Date.now() - ts : null;
}

/** Trạng thái hiển thị đã lưu của một bề mặt (từ meta). */
export function invoiceSurfaceState(
  meta: Record<string, any>,
  surface: InvoiceSurface,
): { msgId: string | null; status: string | null } {
  const k = INVOICE_SURFACE_KEYS[surface];
  const rawMsg = meta[k.msg];
  return {
    msgId: typeof rawMsg === "string" && rawMsg && claimPlaceholderAgeMs(rawMsg) === null ? rawMsg : null,
    status: typeof meta[k.status] === "string" && meta[k.status] ? String(meta[k.status]) : null,
  };
}

export type InvoiceSyncPlan = "skip" | "post" | "edit";

/**
 * Lõi THUẦN của mô hình sửa-tin: bề mặt chưa có tin -> "post"
 * (đăng tin đầu tiên của đơn); đã có tin và ảnh đang hiển thị
 * đúng trạng thái -> "skip" (lưu lại/webhook lại: im lặng); đã
 * có tin nhưng trạng thái đã đổi -> "edit" (sửa chính tin đó).
 */
export function planInvoiceSync(
  meta: Record<string, any>,
  surface: InvoiceSurface,
  desired: InvoiceStatus,
): InvoiceSyncPlan {
  const st = invoiceSurfaceState(meta, surface);
  if (!st.msgId) return "post";
  if (st.status === desired) return "skip";
  return "edit";
}

/**
 * Claim quyền áp trạng thái mới cho một bề mặt bằng CAS trên
 * discordMeta trong transaction — đúng mẫu claimOrderGateway.
 * Chỉ thắng khi trạng thái đang lưu còn đúng fromStatus (lượt
 * khác đã áp trạng thái mới trước -> thua, im lặng). Trả true =
 * lượt này ĐƯỢC sửa/đăng; false = đã có lượt khác lo rồi.
 */
export async function claimInvoiceSurface(
  orderId: number,
  surface: InvoiceSurface,
  fromStatus: string | null,
  toStatus: InvoiceStatus,
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const order = await tx.premiumOrder.findUnique({ where: { id: orderId }, select: { discordMeta: true } });
    if (!order) return false;
    const meta = parseMeta(order.discordMeta);
    const keys = INVOICE_SURFACE_KEYS[surface];
    const st = invoiceSurfaceState(meta, surface);
    if (st.status !== fromStatus) return false;
    let next: Record<string, any>;
    if (fromStatus === toStatus) {
      // Ca SỬA CHỮA: trạng thái không đổi nhưng tin đã bị xoá
      // khỏi Discord — claim bằng placeholder DUY NHẤT ghi vào
      // khoá msg (chuỗi meta luôn đổi nên CAS vẫn phân thắng
      // thua); poster ghi messageId thật đè lên sau khi đăng
      // thay thế. Còn tin thật -> không phải ca sửa chữa; còn
      // placeholder tươi của lượt khác -> lượt đó đang làm.
      if (st.msgId) return false;
      const age = claimPlaceholderAgeMs(meta[keys.msg]);
      if (age !== null && age < CLAIM_PLACEHOLDER_TTL_MS) return false;
      next = { ...meta, [keys.msg]: `${CLAIM_PLACEHOLDER_PREFIX}${Date.now()}:${Math.random().toString(36).slice(2, 8)}` };
    } else {
      next = { ...meta, [keys.status]: toStatus };
    }
    const cas = await tx.premiumOrder.updateMany({
      where: { id: orderId, discordMeta: order.discordMeta },
      data: { discordMeta: JSON.stringify(next) },
    });
    return cas.count === 1;
  });
}

/**
 * Nhả claim khi lượt sửa/đăng THẬT SỰ thất bại (Discord từ chối,
 * DM khoá, kênh lỗi...) — trả trạng thái đang lưu về giá trị trước
 * khi claim để lượt poller sau thử lại. Chỉ nhả khi trạng thái
 * đang lưu còn đúng toStatus của claim (không giẫm lượt khác).
 */
export async function releaseInvoiceSurface(
  orderId: number,
  surface: InvoiceSurface,
  toStatus: InvoiceStatus,
  restoreStatus: string | null,
): Promise<void> {
  const order = await prisma.premiumOrder.findUnique({ where: { id: orderId }, select: { discordMeta: true } }).catch(() => null);
  if (!order) return;
  const meta = parseMeta(order.discordMeta);
  if (invoiceSurfaceState(meta, surface).status !== toStatus) return;
  const next = { ...meta };
  const key = INVOICE_SURFACE_KEYS[surface].status;
  if (restoreStatus) next[key] = restoreStatus;
  else delete next[key];
  // Ca sửa chữa (restoreStatus == toStatus): xoá luôn placeholder
  // claim để lượt sau giành lại ngay, khỏi chờ placeholder hết hạn.
  const msgKey = INVOICE_SURFACE_KEYS[surface].msg;
  if (restoreStatus === toStatus && claimPlaceholderAgeMs(next[msgKey]) !== null) delete next[msgKey];
  await prisma.premiumOrder.updateMany({
    where: { id: orderId, discordMeta: order.discordMeta },
    data: { discordMeta: JSON.stringify(next) },
  }).catch(() => {});
}

/**
 * Lưu messageId của tin hoá đơn cho một bề mặt (sau khi đăng mới
 * hoặc đăng thay thế tin bị xoá). Ghi gộp theo meta mới nhất + CAS
 * thử lại 1 lần — messageId là con trỏ để sửa tin về sau, KHÔNG
 * phải chốt chống trùng (chốt là claim trạng thái ở trên).
 */
export async function saveInvoiceSurfaceMsg(orderId: number, surface: InvoiceSurface, msgId: string): Promise<void> {
  const key = INVOICE_SURFACE_KEYS[surface].msg;
  for (let attempt = 0; attempt < 2; attempt++) {
    const order = await prisma.premiumOrder.findUnique({ where: { id: orderId }, select: { discordMeta: true } }).catch(() => null);
    if (!order) return;
    const meta = parseMeta(order.discordMeta);
    if (meta[key] === msgId) return;
    const cas = await prisma.premiumOrder.updateMany({
      where: { id: orderId, discordMeta: order.discordMeta },
      data: { discordMeta: JSON.stringify({ ...meta, [key]: msgId }) },
    }).catch(() => ({ count: 0 }));
    if (cas.count === 1) return;
  }
}

/** Nhãn phương thức trên ảnh theo cổng THẬT của đơn (luật brief:
 *  SePay -> "Chuyển khoản", Boltcoin -> "Crypto (USDT)"; đơn chưa
 *  chọn cổng -> "—", không bịa). */
export function invoiceMethodLabel(ppMethod?: string | null): string {
  if (ppMethod === "SEPAY") return "Chuyển khoản";
  if (ppMethod === "BOLTCOIN") return "Crypto (USDT)";
  return ppMethod ? String(ppMethod) : "—";
}

/**
 * Dựng dữ kiện ảnh cho một đơn + một trạng thái ảnh từ dữ liệu
 * THẬT trong DB. Trả null khi gói/sản phẩm đã bị xoá (không dựng
 * được dòng sản phẩm — bỏ qua ảnh lần này, không bịa).
 * - Mã trên ảnh: LUÔN là PremiumOrder.code đọc thẳng từ bản ghi
 *   đơn (mã khách tra cứu/giao tiếp với shop). Không ép tiền tố
 *   nào trong luồng này — in đúng mã đã lưu (đơn mới PUNI…, đơn
 *   cũ PRE…).
 * - Đơn giá/giảm giá qua invoiceMoneyFor.
 * - Thời điểm: paidAt của phiên cổng (success) — không có thì
 *   ngày tạo đơn (renderer dùng cho mọi trạng thái còn lại).
 */
export async function buildStatusInvoiceInput(order: any, status: InvoiceStatus): Promise<SuccessInvoiceInput | null> {
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: order.variantId },
    include: { product: { select: { name: true } } },
  });
  if (!variant) return null;
  const pp = order.purchasePaymentId
    ? await prisma.purchasePayment.findUnique({ where: { id: order.purchasePaymentId }, select: { method: true, paidAt: true } })
    : null;
  const qty = Math.max(1, Math.floor(order.quantity) || 1);
  const orderCode = order.code as string; // mã đã lưu trên PremiumOrder — nguồn duy nhất in lên ảnh
  const money = invoiceMoneyFor(order, variant.price);
  const unitVnd = money.unitVnd;
  const discountVnd = money.discountVnd;
  return {
    orderCode,
    paidAt: pp?.paidAt ?? order.createdAt,
    methodLabel: invoiceMethodLabel(pp?.method),
    lines: [{ name: `${variant.product.name} — ${variant.name}`, qty, unitVnd }],
    discountVnd,
    status,
  };
}

/**
 * Kênh ticket CỦA ĐƠN nếu đơn từng được gắn kênh qua meta
 * (meta.stockTicketChannelId — dữ kiện lịch sử do luồng tạo ticket
 * cho đơn ghi vào). Đơn không có -> null (bề mặt ticket bỏ qua, DM
 * vẫn gửi bình thường). Bản cũ tra thêm StockOrder.ticketId cho đơn
 * Stock Sale; cơ chế đó đã xoá 2026-12-04 nên nhánh tra bảng Stock
 * cũng bỏ — hàm vẫn còn caller ở bot trong cây web (bot/index.ts,
 * đồng bộ ảnh hoá đơn vào kênh ticket) nên GIỮ hàm này.
 */
export async function ticketChannelIdForOrder(order: any): Promise<string | null> {
  const meta = parseMeta(order.discordMeta);
  return meta.stockTicketChannelId ? String(meta.stockTicketChannelId) : null;
}


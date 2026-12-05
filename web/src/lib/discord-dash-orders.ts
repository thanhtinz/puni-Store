import { prisma } from "./db";
import { getSettings } from "./settings";
import {
  dashAccessFor,
  dashAudit,
  parseDashAdmins,
  type DashSession,
} from "./discord-dash";
import {
  PREMIUM_ORDER_MANUAL_STATUSES,
  updatePremiumOrderManual,
  type PremiumOrderUpdateFail,
} from "./premium-order-ops";

/**
 * Xử lý ĐƠN THỦ CÔNG của kênh Discord ngay trên dashboard (lệnh Tín
 * 2026-11-22): giao hàng + đổi trạng thái cho PremiumOrder source
 * DISCORD có hình thức giao tay (MANUAL/API — AUTO_STOCK giao tự động
 * bằng kho, không xử lý ở đây).
 *
 * Bảo mật nhiều lớp (fail-closed):
 *  1) Action gọi requireDashSession (cookie ký + allowlist đọc lại từ
 *     DB mỗi request); các hàm ở đây KIỂM LẠI allowlist từ DB lần nữa
 *     theo đúng Discord ID của phiên trước khi ghi bất cứ thứ gì.
 *  2) Phạm vi cứng: chỉ đơn source DISCORD + fulfillment khác
 *     AUTO_STOCK. Đơn web/đơn kho tự động = từ chối.
 *  3) Mọi ghi đi qua lõi dùng chung lib/premium-order-ops (cùng hàm
 *     admin web đang dùng): whitelist trạng thái, chặn đơn kết thúc,
 *     CAS chống ghi đè, mail khi giao xong. REFUNDED/CANCELED không
 *     đặt được ở đây — huỷ/hoàn vẫn ở Admin Shop.
 *  4) Mọi lần giao/đổi trạng thái ghi AuditLog qua dashAudit với
 *     actor discord:<id>.
 * Sau khi giao, bot tự DM nội dung + hoá đơn cho khách qua poller
 * deliver-watch (bám status/deliveryData trong DB + cờ discordMeta).
 */

/** Trạng thái được bấm "Giao hàng" nhanh: đã thanh toán, đang chờ giao
 *  (PAID). */
export const DASH_DELIVERABLE_STATUSES = ["PAID"] as const;

const MAX_DELIVERY_CHARS = 8000;
const MAX_NOTE_CHARS = 2000;

export type DashOrderOpResult =
  | { ok: true; code: string; prevStatus: string; status: string }
  | { ok: false; error: string };

function failReasonText(reason: PremiumOrderUpdateFail): string {
  switch (reason) {
    case "NOT_FOUND":
      return "Không tìm thấy đơn.";
    case "TERMINAL":
      return "Đơn đã kết thúc (đã hoàn tiền/huỷ) — không sửa được nữa.";
    case "BAD_STATUS":
      return "Trạng thái đích không hợp lệ.";
    case "CAS_CONFLICT":
      return "Đơn vừa bị thay đổi bởi thao tác khác — tải lại trang để xem trạng thái mới nhất.";
  }
}

async function loadDashManualOrder(
  session: DashSession,
  orderId: number,
): Promise<
  | { ok: true; order: { id: number; code: string; status: string } }
  | { ok: false; error: string }
> {
  // Lớp 1: kiểm lại quyền từ DB (không chỉ tin phiên đã qua ở action).
  const s = await getSettings();
  if (s.discord_dash_enabled !== "1") return { ok: false, error: "Dashboard đang tắt." };
  const access = dashAccessFor(parseDashAdmins(s.discord_dash_admins), session.discordId);
  if (!access.allowed) return { ok: false, error: "Phiên quản lý không còn hiệu lực — đăng nhập lại." };

  if (!Number.isInteger(orderId) || orderId <= 0) return { ok: false, error: "Mã đơn không hợp lệ." };
  const order = await prisma.premiumOrder.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      code: true,
      status: true,
      source: true,
      variant: { select: { product: { select: { fulfillment: true } } } },
    },
  });
  if (!order) return { ok: false, error: "Không tìm thấy đơn." };
  // Lớp 2: phạm vi dashboard — chỉ đơn Discord, chỉ đơn giao tay.
  if (order.source !== "DISCORD") return { ok: false, error: "Đơn này không thuộc kênh Discord." };
  if (order.variant.product.fulfillment === "AUTO_STOCK") {
    return { ok: false, error: "Đơn này giao tự động bằng kho — không giao tay tại dashboard." };
  }
  return { ok: true, order: { id: order.id, code: order.code, status: order.status } };
}

/** Giao hàng thủ công: nhập nội dung giao -> đơn sang DELIVERED.
 *  Chỉ nhận đơn đang PAID (đã thanh toán, đang chờ giao). */
export async function dashDeliverOrder(
  session: DashSession,
  orderId: number,
  rawContent: string,
): Promise<DashOrderOpResult> {
  const loaded = await loadDashManualOrder(session, orderId);
  if (!loaded.ok) return loaded;
  const { order } = loaded;
  if (!(DASH_DELIVERABLE_STATUSES as readonly string[]).includes(order.status)) {
    return {
      ok: false,
      error: "Chỉ giao được đơn đang chờ giao (Đã thanh toán). Đơn chưa thanh toán hoặc đã kết thúc không giao tại đây.",
    };
  }
  const content = (rawContent || "").trim();
  if (!content) return { ok: false, error: "Nội dung giao không được để trống." };
  if (content.length > MAX_DELIVERY_CHARS) {
    return { ok: false, error: `Nội dung giao quá dài (tối đa ${MAX_DELIVERY_CHARS} ký tự).` };
  }
  const upd = await updatePremiumOrderManual({
    orderId: order.id,
    status: "DELIVERED",
    deliveryData: content,
  });
  if (!upd.ok) return { ok: false, error: failReasonText(upd.reason) };
  await dashAudit(
    session,
    "dash.order.deliver",
    "premium_order",
    order.id,
    `Giao tay đơn ${order.code} qua dashboard: ${upd.prevStatus} → DELIVERED, nội dung giao ${content.length} ký tự. Bot sẽ DM nội dung + hoá đơn cho khách.`,
  );
  return { ok: true, code: order.code, prevStatus: upd.prevStatus, status: upd.status };
}

/** Đổi trạng thái đơn thủ công: trạng thái đích phải thuộc whitelist
 *  dùng chung (không gồm REFUNDED/CANCELED — huỷ/hoàn ở Admin Shop). */
export async function dashChangeOrderStatus(
  session: DashSession,
  orderId: number,
  targetStatus: string,
  opts?: { deliveryData?: string; adminNote?: string },
): Promise<DashOrderOpResult> {
  const loaded = await loadDashManualOrder(session, orderId);
  if (!loaded.ok) return loaded;
  const { order } = loaded;
  const target = (targetStatus || "").trim().toUpperCase();
  if (!(PREMIUM_ORDER_MANUAL_STATUSES as readonly string[]).includes(target)) {
    return {
      ok: false,
      error: "Trạng thái đích không hợp lệ. Muốn huỷ/hoàn tiền hãy xử lý ở Admin Shop.",
    };
  }
  if (target === order.status) {
    return { ok: false, error: `Đơn đang ở trạng thái này rồi.` };
  }
  const deliveryData = opts?.deliveryData?.trim() ? opts.deliveryData : undefined;
  const adminNote = opts?.adminNote?.trim() ? opts.adminNote.slice(0, MAX_NOTE_CHARS) : undefined;
  const upd = await updatePremiumOrderManual({
    orderId: order.id,
    status: target,
    ...(deliveryData !== undefined ? { deliveryData } : {}),
    ...(adminNote !== undefined ? { adminNote } : {}),
  });
  if (!upd.ok) return { ok: false, error: failReasonText(upd.reason) };
  await dashAudit(
    session,
    "dash.order.status",
    "premium_order",
    order.id,
    `Đổi trạng thái đơn ${order.code} qua dashboard: ${upd.prevStatus} → ${upd.status}.`,
  );
  return { ok: true, code: order.code, prevStatus: upd.prevStatus, status: upd.status };
}

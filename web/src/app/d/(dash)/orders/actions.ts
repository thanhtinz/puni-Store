"use server";
import { requireDashSession } from "@/lib/discord-dash";
import { dashChangeOrderStatus, dashDeliverOrder } from "@/lib/discord-dash-orders";
import { dashBack, dashStr } from "../ui";

/** Đường quay về sau thao tác: chỉ chấp nhận path nội bộ của khu đơn
 *  dashboard (/orders hoặc /orders/<code>) — giá trị lạ rơi về danh
 *  sách, không redirect ra ngoài. */
function backPath(formData: FormData): string {
  const next = dashStr(formData, "next");
  return /^\/orders(\/[A-Za-z0-9]+)?$/.test(next) ? next : "/orders";
}

/** Giao hàng thủ công ngay trên dashboard: nội dung giao -> DELIVERED.
 *  Toàn bộ kiểm tra + ghi qua lib/discord-dash-orders (dùng chung lõi
 *  lib/premium-order-ops với admin web). */
export async function dashDeliverOrderAction(formData: FormData) {
  const session = await requireDashSession();
  const back = backPath(formData);
  const id = parseInt(dashStr(formData, "id"), 10);
  const r = await dashDeliverOrder(session, id, String(formData.get("deliveryData") ?? ""));
  if (!r.ok) dashBack(back, "err", r.error);
  dashBack(back, "msg", `Đã giao đơn ${r.code} — bot sẽ gửi nội dung và hoá đơn cho khách qua DM.`);
}

/** Đổi trạng thái đơn thủ công trên dashboard (whitelist dùng chung,
 *  không gồm huỷ/hoàn). */
export async function dashChangeOrderStatusAction(formData: FormData) {
  const session = await requireDashSession();
  const back = backPath(formData);
  const id = parseInt(dashStr(formData, "id"), 10);
  const r = await dashChangeOrderStatus(session, id, dashStr(formData, "status"), {
    deliveryData: String(formData.get("deliveryData") ?? ""),
    adminNote: String(formData.get("adminNote") ?? ""),
  });
  if (!r.ok) dashBack(back, "err", r.error);
  dashBack(back, "msg", `Đã đổi trạng thái đơn ${r.code} → ${r.status}.`);
}

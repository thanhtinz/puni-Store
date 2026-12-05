"use server";
import { requireDashSession } from "@/lib/discord-dash";
import { grantStaffRole, revokeStaffRole, staffGroupOf } from "@/lib/discord-staff";
import { dashBack, dashStr, rethrowNextSignal } from "../ui";

/* Path CÔNG KHAI của trang Nhân sự: /nhan-su (middleware rewrite
 * sang route nội bộ /d/staff). Trước 2026-12-01 là /staff — đã
 * dời vì /staff nay là app nhân viên BẢN WEB (route /w/staff). */
const PAGE = "/tinklh/nhansu";

/** Tra cứu 1 Discord ID trước khi cấp role: không ghi gì cả — chỉ
 *  quay lại trang kèm ?lookup=<id> để trang hiện thẻ xác nhận (tên
 *  + avatar + trạng thái) rồi mới bấm nút cấp. Chỉ super-admin. */
export async function lookupStaffAction(formData: FormData) {
  const session = await requireDashSession();
  if (!session.isSuper) dashBack(PAGE, "err", "Chỉ super-admin mới quản lý được nhân sự.");
  const id = dashStr(formData, "discord_id").replace(/\D/g, "");
  if (!/^\d{5,25}$/.test(id)) dashBack(PAGE, "err", "ID Discord chưa đúng định dạng số.");
  dashBack(`${PAGE}?lookup=${id}`, "msg", "");
}

/** Cấp role (Admin = Quản lý / Nhân viên) cho ID đã tra cứu. Lib
 *  kiểm nhiều lớp + ghi AuditLog cả thành công lẫn thất bại. */
export async function grantStaffAction(formData: FormData) {
  const session = await requireDashSession();
  if (!session.isSuper) dashBack(PAGE, "err", "Chỉ super-admin mới quản lý được nhân sự.");
  const group = staffGroupOf(dashStr(formData, "group"));
  if (!group) dashBack(PAGE, "err", "Nhóm nhân sự không hợp lệ.");
  try {
    const r = await grantStaffRole(session, group.key, dashStr(formData, "discord_id"));
    if (!r.ok) dashBack(PAGE, "err", r.error || "Không cấp role được.");
    dashBack(PAGE, "msg", `Đã cấp role ${group.roleName} — người này thuộc nhóm ${group.label} từ bây giờ.`);
  } catch (e) {
    rethrowNextSignal(e);
    dashBack(PAGE, "err", "Có lỗi khi cấp role — thử lại sau ít phút.");
  }
}

/** Thu role của 1 nhóm (xác nhận 2 bước: trang chỉ gửi action này
 *  từ thẻ xác nhận gỡ). Lib chặn fail-closed: super-admin cố định,
 *  tự gỡ mình khỏi nhóm Admin, chủ server. */
export async function revokeStaffAction(formData: FormData) {
  const session = await requireDashSession();
  if (!session.isSuper) dashBack(PAGE, "err", "Chỉ super-admin mới quản lý được nhân sự.");
  const group = staffGroupOf(dashStr(formData, "group"));
  if (!group) dashBack(PAGE, "err", "Nhóm nhân sự không hợp lệ.");
  try {
    const r = await revokeStaffRole(session, group.key, dashStr(formData, "discord_id"));
    if (!r.ok) dashBack(PAGE, "err", r.error || "Không thu role được.");
    dashBack(PAGE, "msg", `Đã thu role ${group.roleName} của người này.`);
  } catch (e) {
    rethrowNextSignal(e);
    dashBack(PAGE, "err", "Có lỗi khi thu role — thử lại sau ít phút.");
  }
}

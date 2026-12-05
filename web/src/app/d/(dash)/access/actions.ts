"use server";
import { requireDashSession, addDashAdmin, removeDashAdmin } from "@/lib/discord-dash";
import { dashBack, dashStr } from "../ui";

const PAGE = "/tinklh/nhansu";

/** Thêm Discord ID vào danh sách quản lý — CHỈ super-admin (kiểm tra ở
 *  server action, không chỉ ẩn UI). Mọi thay đổi đã ghi AuditLog trong
 *  lib (dash.access.add). */
export async function addDashAdminAction(formData: FormData) {
  const session = await requireDashSession();
  if (!session.isSuper) dashBack(PAGE, "err", "Chỉ super-admin mới được cấp quyền truy cập.");
  const r = await addDashAdmin(session, dashStr(formData, "discord_id"));
  if (!r.ok) dashBack(PAGE, "err", r.error || "Không thêm được.");
  dashBack(PAGE, "msg", "Đã thêm admin phụ — người này mở được khu quản trị trong Mini App bằng lệnh /admin.");
}

/** Xoá Discord ID khỏi danh sách quản lý — chỉ super-admin; lib chặn
 *  xoá super-admin cố định và tự xoá chính mình. */
export async function removeDashAdminAction(formData: FormData) {
  const session = await requireDashSession();
  if (!session.isSuper) dashBack(PAGE, "err", "Chỉ super-admin mới được thu hồi quyền truy cập.");
  const r = await removeDashAdmin(session, dashStr(formData, "discord_id"));
  if (!r.ok) dashBack(PAGE, "err", r.error || "Không xoá được.");
  dashBack(PAGE, "msg", "Đã xoá admin phụ khỏi danh sách.");
}

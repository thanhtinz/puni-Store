"use server";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { prisma } from "@/lib/db";
import { getHomeSections, HOME_SECTIONS_KEY } from "@/lib/home-sections";
import { getSettings } from "@/lib/settings";
import { slugifyLoose } from "@/lib/puni-urls";
import { dashBack, dashStr, rethrowNextSignal } from "../ui";

const PAGE = "/tinklh/danhmuc";

/**
 * Actions trang DANH MỤC ở dash chủ shop (/tinklh/danhmuc) — nhà
 * DUY NHẤT quản lý danh mục (Tín lệnh 2026-12-04: "mình đang thiếu
 * chỗ tạo danh mục"; kèm chốt mô hình: Premium KHÔNG phải danh
 * mục — nó là LOẠI (type) sản phẩm; danh mục là nhóm do shop tự
 * tạo như Discord / Giải trí / Làm việc).
 *
 * HỢP NHẤT CATALOG (Tín chốt 2026-12-04 21:15 — "danh mục, sản
 * phẩm đều chung bot và web mà"): hệ danh mục DUY NHẤT của shop
 * là PremiumCategory trong DB web — web công khai, bot Discord
 * và Mini App đều đọc cùng hệ này. Họ danh mục catalog cũ ở DB
 * bot (bảng Category của puni_store) đã DI TRÚ sang đây (danh
 * mục Discord + sản phẩm neo boost-discord) và ngừng quản lý —
 * bảng cũ giữ INERT trong DB bot, không xoá dữ liệu.
 *
 * Các dòng slug cc-/ss- là BỘ SƯU TẬP decor do đồng bộ nhà cung
 * cấp quản — trang này KHÔNG sửa/xoá chúng (bật/tắt bộ ở trang
 * Sản phẩm như cũ).
 *
 * Xoá danh mục: sản phẩm KHÔNG bị xoá, chỉ gỡ gán (categoryId
 * = NULL). Khi danh mục đang có sản phẩm (hoặc đang được mục
 * trang chủ trỏ tới) action chặn lần đầu và bắt xác nhận tường
 * minh (confirm=1) kèm câu cảnh báo — không xoá lặng.
 * Mọi action: chỉ chủ shop (isSuper), có audit.
 *
 * GÁN sản phẩm vào danh mục KHÔNG làm ở trang này (Tín lệnh
 * 2026-12-04 20:31): chọn danh mục ngay trong form tạo/sửa
 * sản phẩm ở trang Sản phẩm (saveWebProductAction).
 */

async function superSession() {
  const session = await requireDashSession();
  if (!session.isSuper) dashBack(PAGE, "err", "Trang này chỉ dành cho chủ shop.");
  return session;
}

function fail(e: unknown): never {
  rethrowNextSignal(e);
  dashBack(PAGE, "err", e instanceof Error ? e.message : "Đã có lỗi xảy ra.");
}

const COLLECTION_SLUG = /^(cc|ss)-/;

/** Số mục trang chủ đang trỏ tới 1 danh mục: đối chiếu cả dạng
 * đã parse lẫn JSON thô để cảnh báo xoá không sót. */
async function countHomeSectionRefs(categoryId: string): Promise<number> {
  let n = 0;
  try {
    const sections = await getHomeSections();
    n = sections.filter((s) => String(s.categoryId) === categoryId).length;
    if (n === 0) {
      const raw = (await getSettings().catch(() => null))?.[HOME_SECTIONS_KEY] ?? "";
      if (raw && raw.includes(`"categoryId":"${categoryId}"`)) n = Math.max(n, 1);
    }
  } catch { /* đọc tham chiếu lỗi thì coi như 0 — xoá vẫn còn lớp đếm sản phẩm */ }
  return n;
}

export async function saveWebCategoryAction(formData: FormData) {
  const session = await superSession();
  try {
    const id = Number(dashStr(formData, "id")) || 0;
    const name = dashStr(formData, "name").slice(0, 100);
    if (!name) throw new Error("Tên danh mục không được trống.");
    const slug = slugifyLoose(dashStr(formData, "slug") || name).slice(0, 100);
    if (!slug) throw new Error("Slug danh mục không hợp lệ.");
    if (COLLECTION_SLUG.test(slug)) throw new Error("Slug bắt đầu bằng cc-/ss- dành cho bộ sưu tập decor do đồng bộ quản — hãy chọn slug khác.");
    if (id) {
      const cur = await prisma.premiumCategory.findUnique({ where: { id }, select: { slug: true } });
      if (!cur) throw new Error("Không tìm thấy danh mục.");
      if (COLLECTION_SLUG.test(cur.slug)) throw new Error("Đây là bộ sưu tập decor do đồng bộ quản — không sửa ở đây (bật/tắt bộ ở trang Sản phẩm).");
    }
    const clash = await prisma.premiumCategory.findFirst({
      where: { slug, ...(id ? { NOT: { id } } : {}) },
      select: { name: true },
    });
    if (clash) throw new Error(`Slug "${slug}" đã thuộc danh mục "${clash.name}" — hãy chọn slug khác.`);
    const data = {
      name,
      slug,
      description: dashStr(formData, "description") || null,
      icon: dashStr(formData, "icon").slice(0, 60) || null,
      sort: Number(dashStr(formData, "sort")) || 0,
      active: formData.get("active") ? true : false,
      metaTitle: dashStr(formData, "metaTitle").slice(0, 255) || null,
      metaDescription: dashStr(formData, "metaDescription").slice(0, 320) || null,
    };
    const saved = id
      ? await prisma.premiumCategory.update({ where: { id }, data })
      : await prisma.premiumCategory.create({ data });
    await dashAudit(session, "dash.category.web_save", "category", String(saved.id), `Lưu danh mục "${name}" (${slug})`);
    dashBack(PAGE, "msg", "Đã lưu danh mục.");
  } catch (e) { fail(e); }
}

export async function toggleWebCategoryAction(formData: FormData) {
  const session = await superSession();
  try {
    const id = Number(dashStr(formData, "id"));
    const active = formData.get("active") === "1";
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Thiếu danh mục.");
    const cat = await prisma.premiumCategory.findUnique({ where: { id }, select: { slug: true, name: true } });
    if (!cat) throw new Error("Không tìm thấy danh mục.");
    if (COLLECTION_SLUG.test(cat.slug)) throw new Error("Bộ sưu tập decor bật/tắt ở trang Sản phẩm.");
    await prisma.premiumCategory.update({ where: { id }, data: { active } });
    await dashAudit(session, "dash.category.web_toggle", "category", String(id), `${active ? "Bật" : "Tắt"} danh mục "${cat.name}"`);
    dashBack(PAGE, "msg", active ? "Đã bật danh mục." : "Đã tắt danh mục (khách không thấy danh mục này nữa).");
  } catch (e) { fail(e); }
}

export async function deleteWebCategoryAction(formData: FormData) {
  const session = await superSession();
  try {
    const id = Number(dashStr(formData, "id"));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Thiếu danh mục cần xoá.");
    const cat = await prisma.premiumCategory.findUnique({ where: { id }, select: { slug: true, name: true } });
    if (!cat) throw new Error("Không tìm thấy danh mục.");
    if (COLLECTION_SLUG.test(cat.slug)) throw new Error("Đây là bộ sưu tập decor do đồng bộ quản — không xoá ở đây.");
    const count = await prisma.premiumProduct.count({ where: { categoryId: id } });
    const refs = await countHomeSectionRefs(String(id));
    const warnings: string[] = [];
    if (count > 0) warnings.push(`đang có ${count} sản phẩm (xoá chỉ BỎ GÁN, sản phẩm không bị xoá)`);
    if (refs > 0) warnings.push(`đang được ${refs} mục trang chủ trỏ tới (xoá xong các mục đó sẽ trống)`);
    if (warnings.length && formData.get("confirm") !== "1") {
      dashBack(PAGE, "err", `Chưa xoá "${cat.name}": danh mục ${warnings.join("; ")}. Đánh dấu ô xác nhận ở dòng danh mục rồi bấm Xoá lại.`);
    }
    // FK PremiumProduct.categoryId là onDelete SetNull: xoá danh
    // mục tự gỡ gán mọi sản phẩm trỏ vào, sản phẩm không bị xoá.
    await prisma.premiumCategory.delete({ where: { id } });
    await dashAudit(session, "dash.category.web_delete", "category", String(id),
      `Xoá danh mục "${cat.name}" (${cat.slug}) — gỡ gán ${count} sản phẩm, ${refs} mục trang chủ trỏ tới`);
    dashBack(PAGE, "msg", `Đã xoá danh mục "${cat.name}"${count ? ` — đã bỏ gán ${count} sản phẩm (sản phẩm vẫn còn nguyên)` : ""}.`);
  } catch (e) { fail(e); }
}

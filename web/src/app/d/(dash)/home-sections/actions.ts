"use server";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { setSetting } from "@/lib/settings";
import { HOME_SECTIONS_KEY, MAX_HOME_SECTIONS, type HomeCatSection } from "@/lib/home-sections";
import { listShopCatalog } from "@/lib/shop-catalog";
import { dashBack, dashStr, rethrowNextSignal } from "../ui";

const PAGE = "/tinklh/home-sections";

/** Lưu TOÀN BỘ danh sách mục show theo danh mục ở trang chủ
 *  (Tín lệnh 2026-12-04 14:18) vào Setting home_cat_sections.
 *  Kiểm lại phía server từng dòng: danh mục phải TỒN TẠI
 *  trong catalog bot, title bắt buộc (≤ 80 ký tự), tối đa
 *  MAX_HOME_SECTIONS mục — 1 dòng hỏng chặn cả lượt kèm lỗi
 *  rõ, không lưu nửa vời. */
export async function saveHomeSectionsAction(formData: FormData) {
  const session = await requireDashSession();
  if (!session.isSuper) dashBack(PAGE, "err", "Trang này chỉ dành cho chủ shop.");
  try {
    const raw = dashStr(formData, "payload");
    let arr: unknown;
    try {
      arr = JSON.parse(raw);
    } catch {
      throw new Error("Dữ liệu gửi lên không hợp lệ — tải lại trang rồi thử lại.");
    }
    if (!Array.isArray(arr)) throw new Error("Dữ liệu gửi lên không hợp lệ.");
    if (arr.length > MAX_HOME_SECTIONS) throw new Error(`Tối đa ${MAX_HOME_SECTIONS} mục.`);
    const catalog = await listShopCatalog().catch(() => null);
    if (!catalog) throw new Error("Không đọc được catalog lúc này — thử lại sau.");
    /* Id danh mục của catalog hợp nhất là id số DB web xuất
     * thành chuỗi — so khớp CHUỖI nguyên vẹn. */
    const catIds = new Set(catalog.categories.map((c) => c.id));
    const clean: HomeCatSection[] = [];
    for (let i = 0; i < arr.length; i++) {
      const r = (arr[i] ?? {}) as Record<string, unknown>;
      const categoryId = typeof r.categoryId === "string" ? r.categoryId.trim().slice(0, 40) : "";
      const title = String(r.title ?? "").trim();
      if (!categoryId || !catIds.has(categoryId)) throw new Error(`Mục ${i + 1}: danh mục không tồn tại trong catalog.`);
      if (!title) throw new Error(`Mục ${i + 1}: chưa nhập tiêu đề.`);
      if (title.length > 80) throw new Error(`Mục ${i + 1}: tiêu đề quá dài (tối đa 80 ký tự).`);
      clean.push({
        id: String(r.id || `sec-${Date.now()}-${i}`).slice(0, 40),
        categoryId,
        title,
        sort: Math.min(999, Math.max(0, Math.floor(Number(r.sort) || 0))),
        active: r.active !== false,
      });
    }
    clean.sort((a, b) => a.sort - b.sort);
    await setSetting(HOME_SECTIONS_KEY, JSON.stringify(clean));
    await dashAudit(session, "dash.home_sections.save", "setting", HOME_SECTIONS_KEY, `Lưu ${clean.length} mục trang chủ theo danh mục`);
    dashBack(PAGE, "msg", `Đã lưu ${clean.length} mục trang chủ.`);
  } catch (e) {
    rethrowNextSignal(e);
    dashBack(PAGE, "err", e instanceof Error ? e.message : "Đã có lỗi xảy ra.");
  }
}

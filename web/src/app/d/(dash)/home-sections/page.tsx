import { requireDashSession } from "@/lib/discord-dash";
import { getHomeSections } from "@/lib/home-sections";
import { listShopCatalog } from "@/lib/shop-catalog";
import { DashFlash, DashHead, cardCls } from "../ui";
import { HomeSectionsForm } from "./sections-form";

export const dynamic = "force-dynamic";

/**
 * MỤC TRANG CHỦ THEO DANH MỤC (/tinklh/home-sections — Tín
 * lệnh 2026-12-04 14:18): quản trị tạo nhiều mục, mỗi mục
 * chọn 1 danh mục catalog + đặt title tuỳ ý; trang chủ hiện
 * các mục đang bật (theo thứ tự) ngay dưới mục Sản phẩm nổi
 * bật, mỗi mục liệt kê sản phẩm thuộc danh mục đã chọn. Đặt
 * cạnh Banner trang chủ cho gọn một nhà cấu hình trang chủ.
 */
export default async function HomeSectionsPage() {
  const session = await requireDashSession();
  if (!session.isSuper) {
    return (
      <div className="stack">
        <DashHead title="Mục trang chủ" desc="Trang này chỉ dành cho chủ shop." />
      </div>
    );
  }
  const [sections, catalog] = await Promise.all([
    getHomeSections().catch(() => []),
    listShopCatalog().catch(() => null),
  ]);
  const categories = (catalog?.categories ?? [])
    .filter((c) => c.active)
    /* id danh mục của catalog hợp nhất là id số của DB web,
     * xuất thành chuỗi — giữ nguyên chuỗi khi gửi lên. */
    .map((c) => ({ id: c.id, name: c.name }));

  return (
    <div className="stack">
      <DashHead
        title="Mục trang chủ theo danh mục"
        desc="Mỗi mục = 1 danh mục + 1 tiêu đề tuỳ ý. Trang chủ hiện các mục đang bật theo thứ tự, dưới mục Sản phẩm nổi bật — mỗi mục liệt kê tối đa 8 sản phẩm thuộc danh mục đã chọn."
      />
      <DashFlash />
      <HomeSectionsForm initial={sections} categories={categories} />
      <section className={`${cardCls} text-sm leading-6 text-slate-600`}>
        <h2 className="text-base font-bold text-slate-900">Cách dùng</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Bấm <b>“+ Thêm mục”</b>, chọn danh mục và đặt tiêu đề (ví dụ chọn danh mục Giải trí → tiêu đề “Sản phẩm giải trí hay dùng”).</li>
          <li>Đặt <b>thứ tự</b> để sắp các mục (số nhỏ hiện trước), tắt mục bằng ô <b>“Đang bật”</b> hoặc xoá hẳn bằng nút “Xoá mục”.</li>
          <li>Bấm <b>“Lưu các mục”</b> — trang chủ cập nhật ngay; danh mục nào chưa có sản phẩm đang bán thì mục đó tự ẩn.</li>
        </ol>
      </section>
    </div>
  );
}

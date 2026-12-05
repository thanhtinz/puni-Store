import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/auth";
import { PageHead, Flash } from "@/components/ui";
import { LiveSearchInput } from "@/components/live-search";
import { PremiumCategoriesClient } from "@/components/admin-premium";
import { PREMIUM_AREA_WHERE } from "@/lib/admin-premium-data";
import { getServerI18n } from "@/lib/lang-server";

export const dynamic = "force-dynamic";

export default async function AdminPremiumCategories( { searchParams: searchParamsPromise }: { searchParams: Promise<{ q?: string; status?: string; msg?: string; err?: string }> }) {
  const searchParams = await searchParamsPromise;
  await requireAdminPage();
  const { L, Ld } = await getServerI18n(null);
  // Bảng danh mục DÙNG CHUNG mọi khu (bộ sưu tập Discord…)
  // nhưng trang này chỉ thuộc khu Premium: chỉ hiện danh mục có sản phẩm
  // Premium, số đếm chỉ tính sản phẩm Premium (lệnh Tín 2026-11-18: danh
  // mục Premium lẫn một đống danh mục của khu khác).
  const catCounts = await prisma.premiumProduct.groupBy({ by: ["categoryId"], where: { ...PREMIUM_AREA_WHERE }, _count: { _all: true } });
  const countByCat = new Map(catCounts.map((c) => [c.categoryId, c._count._all]));
  const where: any = { id: { in: [...countByCat.keys()] } };
  if (searchParams.q) where.OR = [{ name: { contains: searchParams.q, mode: "insensitive" } }, { slug: { contains: searchParams.q.toLowerCase(), mode: "insensitive" } }];
  if (searchParams.status === "on") where.active = true;
  if (searchParams.status === "off") where.active = false;
  const cats = await prisma.premiumCategory.findMany({ where, orderBy: [{ sort: "asc" }, { id: "asc" }] });
  const dtos = cats.map((c) => ({ id: c.id, name: c.name, slug: c.slug, description: c.description, icon: c.icon, sort: c.sort, active: c.active, metaTitle: c.metaTitle, metaDescription: c.metaDescription, productCount: countByCat.get(c.id) || 0 }));
  return (
    <div>
      <PageHead title={L("Quản lý Danh mục Premium")} />
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
      <form method="get" className="card mb-4 flex flex-wrap items-center gap-3 p-4">
        <LiveSearchInput name="q" defaultValue={searchParams.q || ""} className="inp min-w-[220px] flex-1 sm:max-w-[400px]" placeholder={L("Tìm theo tên danh mục hoặc slug...")} />
        <select name="status" defaultValue={searchParams.status || ""} className="inp !w-52">
          <option value="">{L("Tất cả trạng thái")}</option>
          <option value="on">{L("Đang hoạt động")}</option>
          <option value="off">{L("Tạm dừng")}</option>
        </select>
        <button className="btn-primary btn-sm h-[42px] !px-4">{L("Tìm kiếm")}</button>
      </form>
      <PremiumCategoriesClient categories={dtos} />
    </div>
  );
}

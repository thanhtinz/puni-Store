import { requireAdminPage } from "@/lib/auth";
import { PageHead, Flash } from "@/components/ui";
import { LiveSearchInput } from "@/components/live-search";
import { ProductsClient } from "@/components/admin-premium";
import { AdminPager } from "@/components/admin-families";
import { loadAdminPremiumData, PREMIUM_AREA_WHERE } from "@/lib/admin-premium-data";
import { prisma } from "@/lib/db";
import { getServerI18n } from "@/lib/lang-server";
import { adminProductPageSize, getSettings } from "@/lib/settings";
import { vndPerUsd } from "@/lib/rates";

export const dynamic = "force-dynamic";

const RT = "/admin/premium";

export default async function AdminPremiumProducts( { searchParams: searchParamsPromise }: { searchParams: Promise<{ q?: string; cat?: string; status?: string; page?: string; msg?: string; err?: string }> }) {
  const searchParams = await searchParamsPromise;
  const PAGE_SIZE = await adminProductPageSize();
  await requireAdminPage();
  const { L, Ld } = await getServerI18n(null);
  const where: any = { ...PREMIUM_AREA_WHERE };
  if (searchParams.q) where.OR = [{ name: { contains: searchParams.q, mode: "insensitive" } }, { slug: { contains: searchParams.q.toLowerCase(), mode: "insensitive" } }];
  if (searchParams.cat) where.categoryId = parseInt(searchParams.cat);
  if (searchParams.status === "on") where.active = true;
  if (searchParams.status === "off") where.active = false;
  // Phân trang phía máy chủ (10 sản phẩm/trang) — bộ lọc q/cat/status giữ
  // nguyên qua query khi lật trang.
  const total = await prisma.premiumProduct.count({ where: { ...where } });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, parseInt(searchParams.page || "1") || 1));
  const { products: dtos, categories: catDtos, providers } = await loadAdminPremiumData(where, { skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE });
  // Danh mục của trang Premium cũng chỉ gồm danh mục có sản phẩm Premium,
  // số đếm chỉ tính sản phẩm Premium (bảng danh mục dùng chung mọi khu).
  const catCounts = await prisma.premiumProduct.groupBy({ by: ["categoryId"], where: { ...PREMIUM_AREA_WHERE }, _count: { _all: true } });
  const countByCat = new Map(catCounts.map((c) => [c.categoryId, c._count._all]));
  const categories = catDtos.filter((c) => countByCat.has(c.id)).map((c) => ({ ...c, productCount: countByCat.get(c.id) || 0 }));
  return (
    <div>
      <PageHead title={L("Sản phẩm Premium")} />
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
      <ProductsClient
        products={dtos}
        categories={categories}
        providers={providers}
        vndRate={vndPerUsd(await getSettings())}
        pager={(
          <div className="px-4">
            <AdminPager basePath={RT} page={page} pages={pages} total={total} unit={L("sản phẩm")} params={{ q: searchParams.q || "", cat: searchParams.cat || "", status: searchParams.status || "" }} />
          </div>
        )}
        filterForm={(
          <form method="get" className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-3">
            <LiveSearchInput name="q" defaultValue={searchParams.q || ""} className="inp min-w-[220px] flex-1 !py-2 text-[13px] sm:max-w-[400px]" placeholder={L("Tìm theo tên sản phẩm hoặc slug...")} />
            <select name="cat" defaultValue={searchParams.cat || ""} className="inp !w-52 !py-2 text-[13px]">
              <option value="">{L("Tất cả danh mục")}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select name="status" defaultValue={searchParams.status || ""} className="inp !w-44 !py-2 text-[13px]">
              <option value="">{L("Tất cả trạng thái")}</option>
              <option value="on">{L("Đang bán")}</option>
              <option value="off">{L("Tạm dừng")}</option>
            </select>
            <button className="btn-ghost btn-sm h-[38px] !px-3.5">{L("Lọc")}</button>
            {(searchParams.q || searchParams.cat || searchParams.status) && <a href={RT} className="btn-ghost btn-sm h-[38px] !px-3.5">{L("Xoá lọc")}</a>}
          </form>
        )}
      />
    </div>
  );
}

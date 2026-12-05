import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/auth";
import { PageHead, Flash, Stat, I } from "@/components/ui";
import { ProvidersClient, type ProviderDTO } from "@/components/admin-catalog";
import { dt } from "@/lib/format";
import { getServerI18n } from "@/lib/lang-server";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function AdminProviders( { searchParams: searchParamsPromise }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const searchParams = await searchParamsPromise;
  await requireAdminPage();
  const { L, Ld } = await getServerI18n(null);
  const [providers, totalProducts, enabledProducts] = await Promise.all([
    prisma.provider.findMany({ orderBy: { id: "asc" }, include: { _count: { select: { premiumProducts: true } } } }),
    prisma.premiumProduct.count({ where: { providerId: { not: null } } }),
    prisma.premiumProduct.count({ where: { providerId: { not: null }, active: true } }),
  ]);
  const dtos: ProviderDTO[] = providers.map((p) => ({
    id: p.id, kind: p.kind, driver: p.driver, name: p.name, apiUrl: p.apiUrl, currency: p.currency, exchangeRate: p.exchangeRate,
    markupPercent: p.markupPercent, balanceCache: p.balanceCache, active: p.active, note: p.note,
    syncServices: p.syncServices, autoSync: p.autoSync, syncCategories: p.syncCategories, autoUpdatePrice: p.autoUpdatePrice,
    syncContent: p.syncContent, filterHtml: p.filterHtml, syncAdvanced: p.syncAdvanced, coupon: p.coupon, cronSyncLimit: p.cronSyncLimit,
    minBalanceAlert: p.minBalanceAlert, dailyLimit: p.dailyLimit, serviceCount: p._count.premiumProducts,
    lastSyncAt: p.lastSyncAt ? dt(p.lastSyncAt) : null,
  }));
  const activeCount = providers.filter((p) => p.active).length;
  const s = await getSettings();
  return (
    <div>
      <PageHead title={L("Quản lý nhà cung cấp")} />
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label={L("Tổng số nhà cung cấp")} value={String(providers.length)} icon={I.server} />
        <Stat label={L("Nhà cung cấp đang hoạt động")} value={String(activeCount)} icon={I.check} tone="emerald" />
        <Stat label={L("Tổng số sản phẩm từ nhà cung cấp")} value={String(totalProducts)} icon={I.list} tone="violet" />
        <Stat label={L("Tổng số sản phẩm đang bật")} value={String(enabledProducts)} icon={I.check} tone="cyan" />
      </div>
      <div className="mt-2">
        <ProvidersClient providers={dtos} />
      </div>
    </div>
  );
}

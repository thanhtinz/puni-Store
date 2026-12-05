import { prisma } from "./db";
import { providerOverrideKeys } from "./activity-admin";
import { ADMIN_VARIANT_MARK } from "./subsavr";
import {
  SS_GROUP, ssListCatalog, ssSellVnd, ssEurCostVnd, subsavrMarkupFor,
  type SsCatalogItem,
} from "./subsavr";
import { getSettings } from "./settings";
import type { Provider } from "@prisma/client";

/**
 * Đồng bộ catalog SubSavr vào kho sản phẩm chung với providerGroup =
 * "subsavr" — cùng luật với CheapCord (lib/cheapcord-sync):
 * - Sản phẩm khớp theo (providerId, providerProductId = id nguồn);
 *   gói khớp theo (productId, providerGroup, providerItemId = id).
 * - Danh mục theo `category` của SubSavr (bộ sưu tập): tìm theo TÊN
 *   trước (luật đồng bộ danh mục của Tín), chưa có mới tạo (slug ss-).
 *   Không có category -> theo nhãn loại vật phẩm.
 * - Giá vốn/bán = VNĐ nguyên qua ssEurCostVnd/ssSellVnd (EUR -> USD cent x1.08 -> VNĐ x260 tại biên NCC); giá bán = giá vốn làm
 *   tròn LÊN sau markup (riêng theo type nếu có, không thì chung) rồi
 *   làm tròn về NGHÌN ĐỒNG theo luật Tín 2026-11-30 (ssRoundSellVnd:
 *   lẻ >= 600đ lên, < 600đ xuống) — chỉ giá bán, giá vốn giữ nguyên.
 * - Đồng bộ KHÔNG BAO GIỜ ghi PremiumProduct.active (luật tắt sản
 *   phẩm 2026-11-15); vật phẩm biến mất -> tắt GÓI (trừ gói CUSTOM);
 *   sản phẩm admin tắt đồng bộ (syncEnabled=false) bị bỏ qua hẳn;
 *   tên admin đặt tay (providerOverride "name") không bị ghi đè.
 */

const slugify = (s: string): string =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120) || "khac";

export interface SubsavrSyncResult {
  total: number; created: number; updated: number; variants: number; deactivated: number;
}

type CategoryResolver = (name: string) => Promise<number>;

export async function upsertSubsavrItem(
  provider: Provider, item: SsCatalogItem, markup: number, resolveCategoryId: CategoryResolver,
  opts?: { respectSyncFlag?: boolean },
): Promise<{ productId: number; variantId: number; created: boolean; skippedSync?: boolean }> {
  const catName = item.category || item.type || "Trang trí Discord";
  const existing = await prisma.premiumProduct.findFirst({
    where: { providerId: provider.id, providerProductId: item.id },
  });
  if (opts?.respectSyncFlag && existing && !existing.syncEnabled) {
    const ev = await prisma.premiumVariant.findFirst({
      where: { productId: existing.id, providerGroup: SS_GROUP, providerItemId: item.id },
      select: { id: true },
    });
    return { productId: existing.id, variantId: ev?.id ?? 0, created: false, skippedSync: true };
  }
  const catId = await resolveCategoryId(catName);
  let productId: number;
  let created = false;
  const tagline = `${item.type || "Trang trí Discord"}${item.category ? ` · ${item.category}` : ""}`.slice(0, 250);
  if (existing) {
    await prisma.premiumProduct.update({
      where: { id: existing.id },
      data: {
        categoryId: catId,
        fulfillment: "API",
        providerKind: item.type.slice(0, 40),
        ...(provider.syncContent && !providerOverrideKeys(existing.providerOverride).includes("name")
          ? { name: item.name.slice(0, 150), tagline }
          : {}),
        ...(item.image_url ? { imageUrl: item.image_url } : {}),
      },
    });
    productId = existing.id;
  } else {
    const np = await prisma.premiumProduct.create({
      data: {
        categoryId: catId,
        name: item.name.slice(0, 150),
        slug: `ss-${slugify(item.id)}`.slice(0, 150),
        tagline,
        imageUrl: item.image_url || null,
        providerKind: item.type.slice(0, 40),
        fulfillment: "API",
        providerId: provider.id,
        providerProductId: item.id,
      },
    });
    productId = np.id;
    created = true;
  }

  const price = ssSellVnd(item.unit_eur_cents, markup);
  const cost = ssEurCostVnd(item.unit_eur_cents);
  const ev = await prisma.premiumVariant.findFirst({
    where: { productId, providerGroup: SS_GROUP, providerItemId: item.id },
  });
  let variantId: number;
  if (ev) {
    await prisma.premiumVariant.update({
      where: { id: ev.id },
      data: {
        providerId: provider.id,
        active: true,
        ...(provider.syncContent ? { name: item.name.slice(0, 150) } : {}),
        ...(provider.autoUpdatePrice && ev.deliveryType !== ADMIN_VARIANT_MARK ? { price, cost } : {}),
      },
    });
    variantId = ev.id;
  } else {
    const nv = await prisma.premiumVariant.create({
      data: {
        productId, name: item.name.slice(0, 150), price, cost, warrantyDays: 0,
        providerId: provider.id, providerGroup: SS_GROUP, providerItemId: item.id,
      },
    });
    variantId = nv.id;
  }
  return { productId, variantId, created };
}

/** Mốc tiến trình đồng bộ — trang Nhà cung cấp trên web hiển
 *  thị thanh tiến trình từ các mốc này (lib/subsavr-progress).
 *  Gọi thưa theo đợt (~25 sản phẩm), không gọi từng sản phẩm. */
export interface SubsavrSyncProgressEvent {
  stage: "catalog" | "items" | "finalize";
  processed: number;
  total: number;
}

export interface SyncSubsavrOpts {
  onProgress?: (e: SubsavrSyncProgressEvent) => void | Promise<void>;
  /** Chỉ dùng cho test/mô phỏng: bỏ qua ssListCatalog, đồng bộ
   *  thẳng từ danh sách vật phẩm truyền vào. */
  itemsOverride?: SsCatalogItem[];
}

const PROGRESS_BATCH = 25;

export async function syncSubsavrCatalog(provider: Provider, opts?: SyncSubsavrOpts): Promise<SubsavrSyncResult> {
  const settings = (await getSettings()) as Record<string, string>;
  const items = opts?.itemsOverride ?? (await ssListCatalog(provider));
  await opts?.onProgress?.({ stage: "catalog", processed: 0, total: items.length });

  const catCache = new Map<string, number>();
  const categoryId = async (name: string): Promise<number> => {
    const key = name.trim().toLowerCase();
    const hit = catCache.get(key);
    if (hit) return hit;
    let cat = await prisma.premiumCategory.findFirst({ where: { name: { equals: name.trim(), mode: "insensitive" } } });
    if (!cat) {
      cat = await prisma.premiumCategory.create({ data: { name: name.trim().slice(0, 120), slug: `ss-${slugify(name)}`.slice(0, 150) } });
    }
    catCache.set(key, cat.id);
    return cat.id;
  };

  let created = 0, updated = 0, variantCount = 0;
  const seenVariantIds = new Set<number>();
  let idx = 0;
  for (const item of items) {
    idx++;
    const r = await upsertSubsavrItem(provider, item, subsavrMarkupFor(settings, item.type), categoryId, { respectSyncFlag: true });
    if (r.skippedSync) {
      if (r.variantId) seenVariantIds.add(r.variantId);
    } else {
      if (r.created) created++; else updated++;
      if (r.variantId) seenVariantIds.add(r.variantId);
      variantCount++;
    }
    if (opts?.onProgress && (idx % PROGRESS_BATCH === 0 || idx === items.length)) {
      await opts.onProgress({ stage: "items", processed: idx, total: items.length });
    }
  }

  await opts?.onProgress?.({ stage: "finalize", processed: items.length, total: items.length });
  const stale = await prisma.premiumVariant.findMany({
    where: { providerId: provider.id, providerGroup: SS_GROUP, active: true, product: { syncEnabled: true } },
    select: { id: true, deliveryType: true },
  });
  const staleIds = stale.filter((v) => !seenVariantIds.has(v.id) && v.deliveryType !== ADMIN_VARIANT_MARK).map((v) => v.id);
  if (staleIds.length) {
    await prisma.premiumVariant.updateMany({ where: { id: { in: staleIds } }, data: { active: false, outOfStock: true } });
  }

  await prisma.provider.update({ where: { id: provider.id }, data: { lastSyncAt: new Date() } });
  return { total: items.length, created, updated, variants: variantCount, deactivated: staleIds.length };
}

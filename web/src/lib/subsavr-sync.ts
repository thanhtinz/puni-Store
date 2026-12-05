import { prisma } from "./db";
import { providerOverrideKeys } from "./activity-admin";
import { ADMIN_VARIANT_MARK } from "./subsavr";
import {
  SS_GROUP, ssListCatalog, ssSellVnd, ssEurCostVnd, subsavrMarkupFor,
  ssListingAssets, ssCollectionBannerUrl, type SsCatalogItem,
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
 * - Asset động: API chỉ có ảnh tĩnh (image_url -> imageUrl); bản
 *   động NGUYÊN BẢN tra thêm qua published-listings (ssListingAssets)
 *   cho Nameplate + Avatar Decoration (animUrl) + Profile Effect
 *   (fxLayers) khi còn thiếu, tối đa 40 món/lượt. Frame/Bundle
 *   nguồn vốn tĩnh.
 * - Ảnh bìa bộ sưu tập: API không trả bìa — danh mục còn trống
 *   bannerUrl được điền bìa Discord chính chủ (ssCollectionBannerUrl,
 *   khớp đúng tên bộ, tối đa 10 bộ/lượt, lỗi bỏ qua không chặn sync).
 */

const slugify = (s: string): string =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120) || "khac";

export interface SubsavrSyncResult {
  total: number; created: number; updated: number; variants: number; deactivated: number;
}

type CategoryResolver = (name: string) => Promise<number>;

export async function upsertSubsavrItem(
  provider: Provider, item: SsCatalogItem, markup: number, resolveCategoryId: CategoryResolver,
  opts?: { respectSyncFlag?: boolean; assetBudget?: { remaining: number }; batchId?: string },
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
    const priceApplied = provider.autoUpdatePrice && ev.deliveryType !== ADMIN_VARIANT_MARK;
    await prisma.premiumVariant.update({
      where: { id: ev.id },
      data: {
        providerId: provider.id,
        active: true,
        ...(provider.syncContent ? { name: item.name.slice(0, 150) } : {}),
        ...(priceApplied ? { price, cost } : {}),
      },
    });
    variantId = ev.id;
    /* CHUÔNG BÁO GIÁ (Tín lệnh 2026-12-03 18:08): giá bán của
     *  món vừa bị sync GHI ĐÈ mà khác giá cũ -> quạt thông báo +
     *  email cho khách đã bật chuông của đúng món này (batch =
     *  cả lượt sync, lib tự chống trùng). Fail-soft: lỗi quạt
     *  không bao giờ chặn đồng bộ. */
    if (priceApplied && ev.price !== price) {
      void import("./price-alerts").then((m) => m.firePriceChanged({
        entityType: "decor",
        entityId: String(productId),
        label: (existing?.name || item.name).slice(0, 150),
        oldPrice: ev.price,
        newPrice: price,
        productUrl: `/san-pham/decor-${productId}`,
        batchId: opts?.batchId ?? `ss-sync-${Date.now()}`,
      })).catch(() => {});
    }
  } else {
    const nv = await prisma.premiumVariant.create({
      data: {
        productId, name: item.name.slice(0, 150), price, cost, warrantyDays: 0,
        providerId: provider.id, providerGroup: SS_GROUP, providerItemId: item.id,
      },
    });
    variantId = nv.id;
  }

  // Asset ĐỘNG nguyên bản (API reseller chỉ có ảnh tĩnh): Nameplate
  // + Avatar Decoration -> animUrl (APNG), Profile Effect ->
  // fxLayers (lớp APNG) — tra
  // qua published-listings đúng cơ chế storefront SubSavr, CHỈ khi
  // sản phẩm còn thiếu và còn ngân sách lượt này (sync không bị
  // chậm vì tra ngoài; lượt sau tự bổ sung tiếp). Lỗi tra -> bỏ
  // qua, giữ ảnh tĩnh; KHÔNG đụng giá/active/tên.
  const wantAnim = (item.type === "Nameplate" || item.type === "Avatar Decoration") && !existing?.animUrl;
  const wantFx = item.type === "Profile Effect" && !existing?.fxLayers;
  if ((wantAnim || wantFx) && (!opts?.assetBudget || opts.assetBudget.remaining > 0)) {
    if (opts?.assetBudget) opts.assetBudget.remaining--;
    const la = await ssListingAssets(item.id).catch(() => null);
    if (la) {
      const data: { animUrl?: string; fxLayers?: string } = {};
      if (wantAnim && la.animUrl) data.animUrl = la.animUrl;
      if (wantFx && la.fxLayers) data.fxLayers = JSON.stringify(la.fxLayers);
      if (Object.keys(data).length) {
        await prisma.premiumProduct.update({ where: { id: productId }, data });
      }
    }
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
  /* Batch của RIÊNG lượt sync này cho chuông báo giá: cả lượt
   *  dùng chung 1 batchId nên 1 khách × 1 món × 1 lượt chỉ nhận
   *  tối đa 1 thông báo + 1 email dù giá bị ghi nhiều lần. */
  const syncBatchId = `ss-sync-${Date.now()}`;
  const settings = (await getSettings()) as Record<string, string>;
  const items = opts?.itemsOverride ?? (await ssListCatalog(provider));
  await opts?.onProgress?.({ stage: "catalog", processed: 0, total: items.length });

  const catCache = new Map<string, number>();
  // Ảnh bìa bộ sưu tập: API SubSavr không có bìa nên bộ mới tạo (hoặc
  // bộ cũ còn trống) được điền bìa Discord chính chủ ngay trong lượt
  // đồng bộ (ssCollectionBannerUrl — chỉ điền khi bannerUrl đang
  // TRỐNG, khớp đúng tên bộ mới nhận, lỗi thì để trống + log, KHÔNG
  // chặn đồng bộ). Ngân sách tối đa 10 bộ/lượt để sync không chậm;
  // thiếu tiếp thì script scripts/backfill-ss-covers.ts hoặc lượt
  // sau bổ sung. Chế độ itemsOverride (test/mô phỏng) KHÔNG tra bìa.
  const coverBudget = { remaining: opts?.itemsOverride ? 0 : 10 };
  const coverTried = new Set<number>();
  const categoryId = async (name: string): Promise<number> => {
    const key = name.trim().toLowerCase();
    const hit = catCache.get(key);
    if (hit) return hit;
    let cat = await prisma.premiumCategory.findFirst({ where: { name: { equals: name.trim(), mode: "insensitive" } } });
    if (!cat) {
      cat = await prisma.premiumCategory.create({ data: { name: name.trim().slice(0, 120), slug: `ss-${slugify(name)}`.slice(0, 150) } });
    }
    catCache.set(key, cat.id);
    if (!cat.bannerUrl && coverBudget.remaining > 0 && !coverTried.has(cat.id)) {
      coverTried.add(cat.id);
      coverBudget.remaining--;
      try {
        const cover = await ssCollectionBannerUrl(cat.name, cat.slug);
        if (cover) {
          await prisma.premiumCategory.updateMany({ where: { id: cat.id, bannerUrl: null }, data: { bannerUrl: cover } });
        }
      } catch (e) {
        console.warn(`[subsavr-sync] cover fill failed for category ${cat.id} (${cat.name}):`, String((e as Error)?.message || e).slice(0, 160));
      }
    }
    return cat.id;
  };

  let created = 0, updated = 0, variantCount = 0;
  const seenVariantIds = new Set<number>();
  // Ngân sách tra asset động ngoài (published-listings) mỗi lượt
  // đồng bộ — đủ cho món mới, không làm chậm cả lượt vì món cũ
  // còn thiếu (backfill riêng + các lượt sau bổ sung dần).
  const assetBudget = { remaining: 40 };
  let idx = 0;
  for (const item of items) {
    idx++;
    const r = await upsertSubsavrItem(provider, item, subsavrMarkupFor(settings, item.type), categoryId, { respectSyncFlag: true, assetBudget, batchId: syncBatchId });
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

import { createHash } from "crypto";
import { prisma } from "./db";
import { getSettings } from "./settings";

/** Ảnh sản phẩm lưu trong DB có thể là đường dẫn tương đối
 *  (/media/<id> — ảnh admin tải lên web). Bot Discord/Telegram chỉ
 *  dùng được URL tuyệt đối nên phải ghép site_url vào trước. */
export function absolutizeImageUrl(url: string | null | undefined, site: string): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("/")) return `${site.replace(/\/+$/, "")}${url}`;
  return url;
}
import { GROUP_LABELS } from "./stats";

/**
 * Catalog Discord (lệnh Tín 2026-11-16; bảng giá theo kênh ĐÃ GỠ
 * 2026-11-28 theo lệnh Tín — lib này nay chỉ còn phục vụ màn CHI
 * TIẾT sản phẩm + dropdown gói, tìm kiếm và ngữ cảnh Chat AI):
 * chọn sản phẩm -> embed CHI TIẾT như trang web: mô tả NGẮN
 * (tagline), đánh giá, đã bán, danh sách gói + giá; chọn gói ->
 * thêm mục "Thông tin gói" của đúng gói đó (detail của gói, trống
 * thì lùi về note nguồn như trang mua trên web). Mọi dữ
 * liệu lấy thẳng từ Shop, giá là giá gói đang bật.
 */

export const CATALOG_GROUP_ORDER = [
  "premium", "subsavr",
] as const;

/** Nhãn nhóm phía KHÁCH trong bot: tuyệt đối không lộ tên nguồn —
 *  nhóm subsavr hiện là "Trang trí Discord" (GROUP_LABELS giữ tên
 *  nguồn chỉ để dùng trong báo cáo admin). nguồn decor đời đầu đã gỡ hẳn
 *  2026-11-28 — nhóm của nguồn đời đầu không còn vào catalog nữa. */
const catalogLabel = (key: string): string =>
  key === "subsavr" ? "Trang trí Discord" : (GROUP_LABELS[key] || key);

/** Nhóm catalog ĐANG BÁN: premium luôn có; "subsavr" chỉ vào catalog
 *  khi công tắc subsavr_enabled BẬT (đọc từ settings do nơi gọi truyền
 *  vào — hàm thuần để test). */
export function catalogAllowedGroups(s: Record<string, string>): Set<string> {
  const out = new Set(["premium"]);
  if (s.subsavr_enabled === "1") out.add("subsavr");
  return out;
}

export const CATALOG_PER_PAGE = 25;

/* Cache catalog TRONG BỘ NHỚ (Phase E tối ưu 2026-11-28): dựng catalog
 * = quét ~1.700 sản phẩm + gói (vài chục ms + nhiều query) mà bot gọi
 * ở MỌI tương tác (tìm kiếm, phân trang, chọn bộ sưu tập) và mỗi vòng
 * poller 20s. Cache CHỈ bật khi tiến trình tự gọi enableCatalogCache
 * (tiến trình bot) — mặc định TẮT nên web/test giữ nguyên đọc tươi
 * 100% (test ghi thẳng DB rồi đọc lại ngay vẫn đúng). TTL ngắn: bảng
 * giá vốn tự đồng bộ theo vòng poller nên trễ tối đa TTL + 1 vòng.
 * Dữ liệu cache chỉ ĐỌC (mọi nơi gọi đều không sửa mảng trả về — đã
 * rà: chỉ find/map/slice qua catalogPage); giá + kho lúc MUA vẫn đọc
 * lại server-side ở tầng đơn hàng, không qua cache này. */
let catalogCacheTtlMs = 0;
let groupsCache: { at: number; data: CatalogGroup[] } | null = null;
let colsCache: { at: number; data: CatalogGroup[] } | null = null;

export function enableCatalogCache(ttlMs: number): void {
  catalogCacheTtlMs = Math.max(0, ttlMs);
  groupsCache = null;
  colsCache = null;
}

export function invalidateCatalogCache(): void {
  groupsCache = null;
  colsCache = null;
}

function catalogCacheHit<T>(c: { at: number; data: T } | null): T | null {
  return catalogCacheTtlMs > 0 && c && Date.now() - c.at < catalogCacheTtlMs ? c.data : null;
}

export type CatalogProductRef = { id: number; name: string; min: number };
export type CatalogGroup = { key: string; label: string; products: CatalogProductRef[] };

export async function buildCatalogGroups(): Promise<CatalogGroup[]> {
  const hit = catalogCacheHit(groupsCache);
  if (hit) return hit;
  const settings = await getSettings().catch(() => ({} as Record<string, string>));
  const allowed = catalogAllowedGroups(settings);
  // Select GỌN đúng các trường hàm này dùng (Phase E): bỏ description
  // (TEXT dài) + name/providerItemId của gói — kết quả
  // trả về chỉ gồm {id, name, min} mỗi sản phẩm như cũ.
  const products = await prisma.premiumProduct.findMany({
    where: { active: true },
    select: {
      id: true, name: true, providerProductId: true,
      variants: {
        where: { active: true },
        select: { price: true, providerGroup: true },
      },
    },
    orderBy: { name: "asc" },
  });
  const byGroup = new Map<string, CatalogProductRef[]>();
  for (const p of products) {
    if (!p.variants.length) continue;
    const group = p.variants.find((v) => v.providerGroup)?.providerGroup || "premium";
    // Puni Store CHỈ CÒN BÁN Premium + Trang trí Discord (lệnh Tín
    // 2026-11-24; trước đó đã ngừng top-up 2026-11-23): mọi nhóm khác
    // (gamekeys/giftcards/manual/telegram/steam/topups…) không bao giờ
    // vào catalog bot/Mini App nữa — dữ liệu giữ nguyên trong DB cho
    // đối soát, chỉ ẩn khỏi mọi bề mặt bán. Nhóm subsavr chỉ vào khi
    // công tắc subsavr_enabled BẬT (Phase B2).
    if (!allowed.has(group)) continue;
    const priced = p.variants;
    if (!priced.length) continue;
    const ref: CatalogProductRef = {
      id: p.id,
      name: p.name,
      min: Math.min(...priced.map((v) => v.price)),
    };
    const arr = byGroup.get(group) || [];
    arr.push(ref);
    byGroup.set(group, arr);
  }
  const groups: CatalogGroup[] = [];
  for (const key of CATALOG_GROUP_ORDER) {
    const arr = byGroup.get(key);
    if (!arr?.length) continue;
    groups.push({ key, label: catalogLabel(key), products: arr });
  }
  if (catalogCacheTtlMs > 0) groupsCache = { at: Date.now(), data: groups };
  return groups;
}

/** Nhóm BỘ SƯU TẬP của Trang trí Discord (lệnh Tín 2026-11-21):
 *  board Trang trí hiện theo BỘ SƯU TẬP — bộ sưu tập là PremiumCategory
 *  của sản phẩm nguồn (đồng bộ lấy từ collection của nguồn, không có
 *  collection thì theo loại vật phẩm). Bấm vào một bộ sưu tập mới hiện
 *  danh sách sản phẩm của nó. Key nhóm dạng "ss:<categoryId>" để phân
 *  biệt với nhóm danh mục thường. Nguồn hiện tại chỉ còn SubSavr
 *  (nguồn decor đời đầu đã gỡ 2026-11-28) và chỉ hiện khi subsavr_enabled BẬT —
 *  tắt thì danh sách rỗng.
 *  Sắp xếp: bộ sưu tập nhiều sản phẩm lên trước, rồi theo tên. */
export async function buildCollectionGroups(): Promise<CatalogGroup[]> {
  const hit = catalogCacheHit(colsCache);
  if (hit) return hit;
  const settings = await getSettings().catch(() => ({} as Record<string, string>));
  const groupKeys = settings.subsavr_enabled === "1" ? ["subsavr"] : [];
  // Phase E: gộp vòng lặp từng nhóm (mỗi nhóm 1 findMany + quan hệ)
  // thành MỘT findMany cho mọi nhóm rồi tách trong bộ nhớ — ngữ
  // nghĩa giữ nguyên: sản phẩm thuộc nhóm nào khi có ≥1 gói đang bật
  // của nhóm đó; giá "từ" tính trên đúng gói của nhóm đó; thứ tự sản
  // phẩm trong bộ sưu tập vẫn theo tên (query orderBy name + lọc giữ
  // nguyên thứ tự).
  const products = await prisma.premiumProduct.findMany({
    where: { active: true, variants: { some: { active: true, providerGroup: { in: groupKeys } } } },
    select: {
      id: true, name: true, categoryId: true, providerProductId: true,
      category: { select: { name: true } },
      variants: { where: { active: true, providerGroup: { in: groupKeys } }, select: { price: true, providerGroup: true } },
    },
    orderBy: { name: "asc" },
  });
  const out: CatalogGroup[] = [];
  for (const gk of groupKeys) {
    const byCat = new Map<number, CatalogGroup>();
    for (const p of products) {
      const own = p.variants.filter((v) => v.providerGroup === gk);
      if (!own.length) continue;
      // Sản phẩm nguồn không còn bộ sưu tập (categoryId null — chỉ xảy
      // ra khi dữ liệu bị gỡ tay) thì không xếp vào nhóm nào được.
      if (p.categoryId == null) continue;
      let g = byCat.get(p.categoryId);
      if (!g) {
        g = {
          key: `ss:${p.categoryId}`,
          label: p.category?.name || "Khác",
          products: [],
        };
        byCat.set(p.categoryId, g);
      }
      g.products.push({
        id: p.id,
        name: p.name,
        min: Math.min(...own.map((v) => v.price)),
      });
    }
    out.push(...byCat.values());
  }
  const sorted = out.sort((a, b) => b.products.length - a.products.length || a.label.localeCompare(b.label, "vi"));
  if (catalogCacheTtlMs > 0) colsCache = { at: Date.now(), data: sorted };
  return sorted;
}

/** Bỏ dấu tiếng Việt + thường hoá để tìm kiếm không cần gõ dấu. */
export function normalizeSearchText(x: string): string {
  return x
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

export type CatalogSearchHit = CatalogProductRef & { groupKey: string; groupLabel: string };

/**
 * Tìm sản phẩm trong catalog bot theo tên (lệnh Tín 2026-11-20: danh
 * sách quá dài không bấm hết được — khách gõ tên, bot tự tìm; khớp
 * không dấu, mọi từ trong từ khoá đều phải xuất hiện trong tên).
 * Dùng chung cho cả bot Discord và Telegram.
 */
export function searchCatalogProducts(groups: CatalogGroup[], query: string, limit = 10): CatalogSearchHit[] {
  const words = normalizeSearchText(query).split(" ").filter(Boolean);
  if (!words.length) return [];
  const hits: CatalogSearchHit[] = [];
  for (const g of groups) {
    for (const p of g.products) {
      const name = normalizeSearchText(p.name);
      if (words.every((w) => name.includes(w))) {
        hits.push({ ...p, groupKey: g.key, groupLabel: g.label });
        if (hits.length >= limit) return hits;
      }
    }
  }
  return hits;
}

export function catalogHash(groups: CatalogGroup[]): string {
  return createHash("sha256").update(JSON.stringify(groups)).digest("hex").slice(0, 32);
}


/** Phân trang thuần cho dropdown sản phẩm (Discord tối đa 25 lựa chọn). */
export function catalogPage<T>(items: T[], page: number, per: number = CATALOG_PER_PAGE): { items: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / per));
  const p = Math.min(Math.max(0, page), pages - 1);
  return { items: items.slice(p * per, p * per + per), page: p, pages };
}

export type CatalogVariant = { id: number; name: string; price: number; warrantyDays: number; detail: string | null };
export type CatalogProduct = {
  id: number; name: string; tagline: string | null; imageUrl: string | null;
  groupLabel: string; ratingAvg: number; ratingCount: number; sold: number;
  buyNote: string | null; warrantyInfo: string | null; usageGuide: string | null;
  variants: CatalogVariant[];
};

export async function getCatalogProduct(productId: number): Promise<CatalogProduct | null> {
  const p = await prisma.premiumProduct.findFirst({
    where: { id: productId, active: true },
    select: {
      id: true, name: true, tagline: true, imageUrl: true, logoUrl: true, providerProductId: true,
      buyNote: true, warrantyInfo: true, usageGuide: true,
      variants: {
        where: { active: true },
        select: { id: true, name: true, price: true, warrantyDays: true, detail: true, providerNote: true, providerGroup: true, providerItemId: true },
        orderBy: { price: "asc" },
      },
    },
  });
  if (!p || !p.variants.length) return null;
  const group = p.variants.find((v) => v.providerGroup)?.providerGroup || "premium";
  // Chỉ Premium + Trang trí Discord còn bán (lệnh Tín 2026-11-24):
  // chi tiết của mọi nhóm khác trả null như sản phẩm không tồn tại.
  // Nhóm subsavr chỉ mở khi công tắc subsavr_enabled BẬT (Phase B2).
  if (group === "subsavr") {
    const settings = await getSettings().catch(() => ({} as Record<string, string>));
    if (settings.subsavr_enabled !== "1") return null;
  } else if (group !== "premium") return null;
  const displayName = p.name;
  const variants = p.variants
    .map((v) => ({ id: v.id, name: v.name, price: v.price, warrantyDays: v.warrantyDays, detail: v.detail || v.providerNote || null }));
  if (!variants.length) return null;
  const [agg, sold, settings] = await Promise.all([
    prisma.premiumReview.aggregate({ where: { productId: p.id }, _avg: { rating: true }, _count: true }),
    prisma.premiumOrder.count({
      where: { variantId: { in: p.variants.map((v) => v.id) }, status: { in: ["PAID", "PARTIAL", "DELIVERED", "COMPLETED"] } },
    }),
    getSettings().catch(() => null as any),
  ]);
  return {
    id: p.id, name: displayName, tagline: p.tagline,
    // Ảnh bot dùng là LOGO sản phẩm (lệnh Tín 2026-11-20): ưu tiên
    // logoUrl, sản phẩm chưa có logo riêng thì lùi về ảnh bìa imageUrl.
    imageUrl: absolutizeImageUrl(p.logoUrl || p.imageUrl, settings?.site_url || "https://punistore.com"),
    groupLabel: catalogLabel(group),
    ratingAvg: agg._avg.rating || 0, ratingCount: agg._count || 0, sold,
    buyNote: p.buyNote, warrantyInfo: p.warrantyInfo, usageGuide: p.usageGuide,
    variants,
  };
}

/** Tồn kho THẬT cho hàng kho tự động (AUTO_STOCK) — dùng chung cả 3
 *  mặt trận bot (lệnh Tín qua ảnh bot đối thủ 2026-11-20): trả map
 *  variantId -> số lượng AVAILABLE + cờ sản phẩm có phải hàng kho
 *  không. Sản phẩm KHÔNG phải hàng kho (nguồn ngoài/thủ công) thì
 *  isStock = false và TUYỆT ĐỐI không hiện số kho bịa. */
export async function stockInfoForProduct(productId: number): Promise<{ isStock: boolean; counts: Map<number, number> }> {
  const p = await prisma.premiumProduct.findUnique({ where: { id: productId }, select: { fulfillment: true } });
  if (!p || p.fulfillment !== "AUTO_STOCK") return { isStock: false, counts: new Map() };
  const rows = await prisma.premiumStock.groupBy({
    by: ["variantId"],
    where: { variant: { productId }, status: "AVAILABLE" },
    _count: { _all: true },
  });
  return { isStock: true, counts: new Map(rows.map((r) => [r.variantId, r._count._all])) };
}

/** Tổng tồn kho theo SẢN PHẨM cho cả danh sách (nút danh sách hiện
 *  số kho + dấu hết hàng): chỉ tính sản phẩm AUTO_STOCK. */
export async function stockTotalsForProducts(productIds: number[]): Promise<Map<number, number>> {
  if (!productIds.length) return new Map();
  const stockProducts = await prisma.premiumProduct.findMany({
    where: { id: { in: productIds }, fulfillment: "AUTO_STOCK" },
    select: { id: true },
  });
  const stockIds = stockProducts.map((x) => x.id);
  if (!stockIds.length) return new Map();
  const rows = await prisma.premiumStock.groupBy({
    by: ["variantId"],
    where: { variant: { productId: { in: stockIds } }, status: "AVAILABLE" },
    _count: { _all: true },
  });
  const variantToProduct = new Map<number, number>();
  const variants = await prisma.premiumVariant.findMany({
    where: { id: { in: rows.map((r) => r.variantId) } },
    select: { id: true, productId: true },
  });
  for (const v of variants) variantToProduct.set(v.id, v.productId);
  // Mọi sản phẩm kho đều có mục (kể cả 0 = hết hàng); sản phẩm
  // không phải hàng kho thì KHÔNG có mục trong map.
  const totals = new Map<number, number>(stockIds.map((id) => [id, 0]));
  for (const r of rows) {
    const pid = variantToProduct.get(r.variantId);
    if (pid) totals.set(pid, (totals.get(pid) || 0) + r._count._all);
  }
  return totals;
}

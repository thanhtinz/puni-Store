import { prisma } from "./db";
import { isCollectionCategorySlug, listActivityDecorCollections } from "./activity-admin";
import { createDiscordOrder, createDiscordPendingOrder, reissueDiscordSession } from "./discord-shop";
import { availableDiscordMethods, parsePurchaseData, type DirectMethodId } from "./purchase";
import { getSubsavrAffordability } from "./subsavr-gate";

/**
 * TRANG TRÍ DISCORD cho khách trên WEB (Tín lệnh 2026-12-01):
 * bộ sưu tập -> sản phẩm trong bộ -> mua / thử trang trí, chạy
 * bằng ĐÚNG dữ liệu decor thật đã đồng bộ (PremiumCategory slug
 * cc-/ss- + PremiumProduct có provider — cùng nguồn với khu decor
 * trong admin/staff, xem listActivityDecorCollections).
 *
 * Mua decor trên web dùng ĐÚNG luồng đơn Discord trực tiếp đã
 * sống (createDiscordOrder: tạo PremiumOrder + phiên thanh toán
 * trực tiếp SePay/Boltcoin của hệ purchase, webhook hệ purchase
 * chốt tiền, fulfillDiscordOrder giao — có cả đường SubSavr).
 * KHÔNG dựng đường tiền mới, KHÔNG đụng cấu hình cổng.
 */

export type WebDecorCollection = {
  id: number; name: string; slug: string; bannerUrl: string | null; productCount: number;
};

/** URL ảnh decor lưu trong DB có thể là URL PROXY của SubSavr
 *  (https://subsavr.store/img?u=<url gốc đã encode>) — proxy này
 *  trả 403/chập chờn khiến ảnh vỡ icon + khung trắng trên trang
 *  (rà CSS 2026-12-03: món "Snowed In" vỡ ảnh ở trang chi tiết +
 *  trang bộ sưu tập trong khi URL gốc Discord CDN trả 200).
 *  Bóc proxy về URL gốc ngay tại lớp dữ liệu web này — MỌI bề
 *  mặt (trang công khai, API shop, thử đồ) dùng chung một chỗ.
 *  URL không phải proxy thì giữ nguyên. */
export function unwrapDecorImg(url: string | null): string | null {
  if (!url) return url;
  try {
    const u = new URL(url);
    if (u.hostname === "subsavr.store" && u.pathname === "/img") {
      const orig = u.searchParams.get("u");
      if (orig && /^https:\/\/[^\s]+$/.test(orig)) return orig;
    }
  } catch { /* không phải URL hợp lệ — giữ nguyên */ }
  return url;
}

export async function listWebDecorCollections(): Promise<WebDecorCollection[]> {
  const cols = await listActivityDecorCollections();
  return cols.map((c) => ({
    id: c.id, name: c.name, slug: c.slug, bannerUrl: unwrapDecorImg(c.bannerUrl),
    productCount: c.activeProductCount,
  }));
}

/** KHOẢNG GIÁ decor đang bán (món rẻ nhất – đắt nhất) cho dòng
 *  phụ của CARD GHIM Trang trí ở lưới trang chủ (Tín lệnh
 *  2026-12-03 21:49): aggregate MIN/MAX trên giá gói của MỌI
 *  món decor đang bán thật (sản phẩm active + có provider +
 *  thuộc bộ đang bật, gói active giá > 0 — đúng tập món khách
 *  mua được). Không có món nào -> null (card lùi về dòng số
 *  bộ sưu tập). */
export async function getWebDecorPriceRange(): Promise<{ minPrice: number; maxPrice: number } | null> {
  const collections = await listWebDecorCollections();
  const ids = collections.map((c) => c.id);
  if (!ids.length) return null;
  const agg = await prisma.premiumVariant.aggregate({
    where: {
      active: true, price: { gt: 0 },
      product: { active: true, providerId: { not: null }, categoryId: { in: ids } },
    },
    _min: { price: true }, _max: { price: true },
  });
  if (agg._min.price == null || agg._max.price == null) return null;
  return { minPrice: agg._min.price, maxPrice: agg._max.price };
}

/** MỘT dòng của CHỈ MỤC TÌM KIẾM decor (Tín lệnh 2026-12-03
 *  21:46 — thanh tìm kiếm phải tìm được MỌI sản phẩm): toàn bộ
 *  món decor đang bán kèm bộ chứa nó; route tìm kiếm khớp tên
 *  không dấu trên tên món + tên bộ. */
export type WebDecorSearchItem = {
  id: number; name: string; price: number;
  imageUrl: string | null; animUrl: string | null; kind: string | null;
  collectionId: number; collectionName: string; collectionSlug: string;
  /** Cổng số dư SubSavr (lib/subsavr-gate) tại lúc dựng chỉ mục. */
  outOfStock: boolean;
};

let decorSearchCache: { at: number; items: WebDecorSearchItem[]; collections: WebDecorCollection[] } | null = null;

/** Chỉ mục tìm kiếm decor TOÀN HỆ THỐNG (không cắt 600 như
 *  lưới thử đồ): nạp 1 lần rồi cache trong bộ nhớ 60 giây —
 *  thanh tìm kiếm gọi theo nhịp gõ phím nên không để mỗi lần
 *  gõ là một lượt quét DB; dữ liệu giá/tên đổi chậm, trễ tối
 *  đa 60 giây là chấp nhận được cho kết quả tìm. */
export async function getWebDecorSearchIndex(): Promise<{ items: WebDecorSearchItem[]; collections: WebDecorCollection[] }> {
  if (decorSearchCache && Date.now() - decorSearchCache.at < 60_000) return decorSearchCache;
  const collections = await listWebDecorCollections();
  const ids = collections.map((c) => c.id);
  if (!ids.length) {
    decorSearchCache = { at: Date.now(), items: [], collections };
    return decorSearchCache;
  }
  const colById = new Map(collections.map((c) => [c.id, c]));
  const products = await prisma.premiumProduct.findMany({
    where: { active: true, providerId: { not: null }, categoryId: { in: ids } },
    orderBy: [{ id: "desc" }],
    select: {
      id: true, name: true, imageUrl: true, animUrl: true, providerKind: true, categoryId: true,
      variants: {
        where: { active: true, price: { gt: 0 } },
        orderBy: [{ sort: "asc" }, { id: "asc" }],
        select: { price: true, cost: true },
        take: 1,
      },
    },
  });
  const sellable = products
    .filter((p) => p.variants.length > 0 && p.categoryId != null && colById.has(p.categoryId));
  const flags = await decorStockFlags(sellable.map((p) => [p.variants[0].cost]));
  const items: WebDecorSearchItem[] = sellable
    .map((p, pi) => ({
      id: p.id, name: p.name, price: p.variants[0].price,
      imageUrl: unwrapDecorImg(p.imageUrl), animUrl: unwrapDecorImg(p.animUrl), kind: p.providerKind,
      collectionId: p.categoryId as number,
      collectionName: colById.get(p.categoryId as number)?.name || "",
      collectionSlug: colById.get(p.categoryId as number)?.slug || "",
      outOfStock: !flags[pi][0],
    }));
  decorSearchCache = { at: Date.now(), items, collections };
  return decorSearchCache;
}

export type WebDecorFxLayer = { src: string; x: number; y: number; zIndex: number; loop: boolean };
export type WebDecorFx = { layers: WebDecorFxLayer[]; reducedMotionSrc: string | null };

/** Parse fxLayers (JSON lớp hiệu ứng nguyên bản của nguồn) — sai
 *  dạng ở bất kỳ lớp nào thì bỏ cả gói (không render nửa vời). */
export function parseWebDecorFx(raw: string | null): WebDecorFx | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    if (!j || !Array.isArray(j.layers) || !j.layers.length) return null;
    const layers: WebDecorFxLayer[] = [];
    for (const e of j.layers) {
      if (!e || typeof e.src !== "string" || !e.src.startsWith("https://cdn.discordapp.com/")) return null;
      layers.push({
        src: e.src,
        x: Number.isFinite(Number(e.x)) ? Number(e.x) : 0,
        y: Number.isFinite(Number(e.y)) ? Number(e.y) : 0,
        zIndex: Number.isFinite(Number(e.zIndex)) ? Number(e.zIndex) : 0,
        loop: !!e.loop,
      });
    }
    return { layers, reducedMotionSrc: typeof j.reducedMotionSrc === "string" ? j.reducedMotionSrc : null };
  } catch { return null; }
}

export type WebDecorProduct = {
  id: number; name: string; tagline: string | null; imageUrl: string | null;
  animUrl: string | null; fx: WebDecorFx | null; color: string; kind: string | null;
  /** Cổng số dư SubSavr (lib/subsavr-gate): gói/món còn giao
   *  được theo bằng chứng số dư tươi — false = bề mặt hiện
   *  "Tạm hết hàng" và tầng tạo đơn cũng chặn đúng điều kiện
   *  này. Sản phẩm hết hàng khi MỌI gói của nó đều hết. */
  outOfStock: boolean;
  variants: { id: number; name: string; price: number; outOfStock: boolean }[];
};

/** Gắn cờ còn hàng theo cổng SubSavr cho danh sách sản phẩm đã
 *  nạp kèm GIÁ VỐN từng gói (cost chỉ dùng nội bộ để tính cờ —
 *  KHÔNG lọt vào payload trả ra). Mỗi hàng = 1 sản phẩm, mỗi
 *  phần tử = 1 gói theo đúng thứ tự đã nạp. */
async function decorStockFlags(costRows: number[][]): Promise<boolean[][]> {
  const flat: number[] = [];
  const spans: number[] = [];
  for (const row of costRows) { spans.push(row.length); flat.push(...row); }
  const flags = await getSubsavrAffordability(flat).catch(() => flat.map(() => true));
  const out: boolean[][] = [];
  let i = 0;
  for (const n of spans) { out.push(flags.slice(i, i + n)); i += n; }
  return out;
}

/** Sản phẩm ĐANG BÁN trong 1 bộ sưu tập (bộ phải đang bật + đúng
 *  slug bộ sưu tập; sản phẩm phải có provider = hàng decor thật). */
export async function listWebDecorProducts(collectionId: number): Promise<{ collection: WebDecorCollection; products: WebDecorProduct[] } | null> {
  const cat = await prisma.premiumCategory.findUnique({
    where: { id: Math.floor(Number(collectionId)) || 0 },
    select: { id: true, name: true, slug: true, bannerUrl: true, active: true },
  });
  if (!cat || !cat.active || !isCollectionCategorySlug(cat.slug)) return null;
  const products = await prisma.premiumProduct.findMany({
    where: { active: true, providerId: { not: null }, categoryId: cat.id },
    orderBy: [{ id: "desc" }],
    select: {
      id: true, name: true, tagline: true, imageUrl: true, animUrl: true, fxLayers: true,
      color: true, providerKind: true,
      variants: {
        where: { active: true, price: { gt: 0 } },
        orderBy: [{ sort: "asc" }, { id: "asc" }],
        select: { id: true, name: true, price: true, cost: true },
      },
    },
  });
  const sellable = products.filter((p) => p.variants.length > 0);
  const flags = await decorStockFlags(sellable.map((p) => p.variants.map((v) => v.cost)));
  return {
    collection: { id: cat.id, name: cat.name, slug: cat.slug, bannerUrl: unwrapDecorImg(cat.bannerUrl), productCount: products.length },
    products: sellable
      .map((p, pi) => ({
        id: p.id, name: p.name, tagline: p.tagline, imageUrl: unwrapDecorImg(p.imageUrl),
        animUrl: unwrapDecorImg(p.animUrl), fx: parseWebDecorFx(p.fxLayers), color: p.color, kind: p.providerKind,
        outOfStock: p.variants.length > 0 && flags[pi].every((f) => !f),
        variants: p.variants.map((v, vi) => ({ id: v.id, name: v.name, price: v.price, outOfStock: !flags[pi][vi] })),
      })),
  };
}

/** Toàn bộ sản phẩm decor đang bán kèm bộ của chúng — cho trang
 *  THỬ TRANG TRÍ (lưới món áp lên avatar mẫu). Giới hạn cứng để
 *  payload không phình theo catalog (khách lọc theo bộ ở client
 *  hoặc qua tham số collectionId). */
export async function listWebDecorTryOn(collectionId?: number): Promise<{
  collections: WebDecorCollection[];
  products: (WebDecorProduct & { collectionId: number; collectionName: string })[];
}> {
  const collections = await listWebDecorCollections();
  const ids = collections.map((c) => c.id);
  if (!ids.length) return { collections, products: [] };
  const products = await prisma.premiumProduct.findMany({
    where: {
      active: true, providerId: { not: null },
      categoryId: collectionId && ids.includes(collectionId) ? collectionId : { in: ids },
    },
    orderBy: [{ id: "desc" }],
    take: 600,
    select: {
      id: true, name: true, tagline: true, imageUrl: true, animUrl: true, fxLayers: true,
      color: true, providerKind: true, categoryId: true,
      variants: {
        where: { active: true, price: { gt: 0 } },
        orderBy: [{ sort: "asc" }, { id: "asc" }],
        select: { id: true, name: true, price: true, cost: true },
        take: 1,
      },
    },
  });
  const colName = new Map(collections.map((c) => [c.id, c.name]));
  const sellable = products.filter((p) => p.variants.length > 0 && p.categoryId != null);
  const flags = await decorStockFlags(sellable.map((p) => p.variants.map((v) => v.cost)));
  return {
    collections,
    products: sellable
      .map((p, pi) => ({
        id: p.id, name: p.name, tagline: p.tagline, imageUrl: unwrapDecorImg(p.imageUrl),
        animUrl: unwrapDecorImg(p.animUrl), fx: parseWebDecorFx(p.fxLayers), color: p.color, kind: p.providerKind,
        outOfStock: p.variants.length > 0 && flags[pi].every((f) => !f),
        variants: p.variants.map((v, vi) => ({ id: v.id, name: v.name, price: v.price, outOfStock: !flags[pi][vi] })),
        collectionId: p.categoryId as number,
        collectionName: colName.get(p.categoryId as number) || "",
      })),
  };
}

/** MỘT món decor đang bán theo id — cho TRANG CHI TIẾT CÔNG KHAI
 *  (/san-pham/decor-<id>): cùng lớp kiểm như đường mua (sản phẩm
 *  đang bật + có provider + thuộc bộ sưu tập đang bật); không đạt
 *  thì null (trang trả 404, không lộ món đã tắt). */
export async function getWebDecorProduct(productId: number): Promise<{
  product: WebDecorProduct; collection: WebDecorCollection;
} | null> {
  const id = Math.floor(Number(productId)) || 0;
  if (!id) return null;
  const p = await prisma.premiumProduct.findUnique({
    where: { id },
    select: {
      id: true, name: true, tagline: true, imageUrl: true, animUrl: true, fxLayers: true,
      color: true, providerKind: true, active: true, providerId: true, categoryId: true,
      category: { select: { id: true, name: true, slug: true, bannerUrl: true, active: true } },
      variants: {
        where: { active: true, price: { gt: 0 } },
        orderBy: [{ sort: "asc" }, { id: "asc" }],
        select: { id: true, name: true, price: true, cost: true },
      },
    },
  });
  if (!p || !p.active || p.providerId === null || p.categoryId == null) return null;
  const cat = p.category;
  if (!cat || !cat.active || !isCollectionCategorySlug(cat.slug)) return null;
  if (!p.variants.length) return null;
  const flags = (await decorStockFlags([p.variants.map((v) => v.cost)]))[0];
  return {
    collection: { id: cat.id, name: cat.name, slug: cat.slug, bannerUrl: unwrapDecorImg(cat.bannerUrl), productCount: 0 },
    product: {
      id: p.id, name: p.name, tagline: p.tagline, imageUrl: unwrapDecorImg(p.imageUrl),
      animUrl: unwrapDecorImg(p.animUrl), fx: parseWebDecorFx(p.fxLayers), color: p.color, kind: p.providerKind,
      outOfStock: flags.every((f) => !f),
      variants: p.variants.map((v, vi) => ({ id: v.id, name: v.name, price: v.price, outOfStock: !flags[vi] })),
    },
  };
}

/** Cổng decor hỗ trợ ở màn thanh toán: SePay + Boltcoin qua hệ
 *  purchase của kênh Discord + PayMeGate (thẻ quốc tế, nối
 *  2026-12-03: phiên PurchasePayment method PAYMEGATE, webhook
 *  chốt theo orderUUID — xem createPurchasePayment /
 *  settlePaymegatePurchase trong lib/purchase). */
export type WebDecorPayMethods = { sepay: boolean; boltcoin: boolean; paymegate: boolean; networks: string[] };

export async function webDecorPayMethods(): Promise<WebDecorPayMethods> {
  const list = await availableDiscordMethods();
  const boltcoin = list.some((m) => m.id === "BOLTCOIN");
  const { getPaymegateConfig } = await import("./paymegate");
  const pmgCfg = await getPaymegateConfig().catch(() => null);
  // Mạng USDT khách chọn được = danh sách mạng đang bật của
  // cổng Boltcoin kênh Discord (rỗng khi cổng chưa bật) — panel
  // chỉ hiện chip khi có từ 2 mạng trở lên, và phiên tạo ra
  // mang ĐÚNG mạng khách chọn (trước đây luôn mạng mặc định,
  // networks trả [] nên không bề mặt nào chọn mạng được).
  let networks: string[] = [];
  if (boltcoin) {
    const { getDiscordBoltcoinConfig } = await import("./boltcoin");
    networks = [...(await getDiscordBoltcoinConfig()).networks];
  }
  return {
    sepay: list.some((m) => m.id === "SEPAY"),
    boltcoin,
    paymegate: !!pmgCfg?.configured,
    networks,
  };
}

/**
 * Mua 1 món decor trên web cho CHÍNH khách: kiểm fail-closed gói
 * thuộc sản phẩm decor thuộc bộ sưu tập đang bật (mirror các lớp
 * kiểm của createActivityDecorOrder phía admin) rồi tạo đơn.
 * CÓ method (giỏ hàng / luồng cũ) -> createDiscordOrder (đơn +
 * phiên thanh toán ngay). KHÔNG method (luồng mới 2026-12-02:
 * chọn cổng ở màn thanh toán) -> createDiscordPendingOrder: đơn
 * AWAITING_PAYMENT CHƯA có phiên, tổng tiền tính bằng đúng công
 * thức kênh DISCORD; khách chọn cổng sau qua
 * selectWebDecorPayMethod.
 */
export async function buyWebDecorOrder(input: {
  discordId: string; username: string; variantId: number; qty: number; method?: DirectMethodId | null;
  /** Mạng USDT khách chọn (chỉ áp khi method = BOLTCOIN). */
  network?: string | null;
  /** Mã giảm giá khách nhập ở form mua (Tín lệnh 2026-12-04): chỉ
   *  đường KHÔNG method (form mua web sống) nhận — truyền xuống
   *  createDiscordPendingOrder để kiểm scope DECOR/kênh DISCORD +
   *  trừ vào tổng đơn. Đường CÓ method (createDiscordOrder) chốt
   *  phiên ngay không có cơ chế mã — có mã kèm method = chặn rõ
   *  (fail-closed, không nuốt mã im lặng). */
  promoCode?: string | null;
}): Promise<{ code: string; total: number; status: string; payData: unknown; method: string | null; methods: WebDecorPayMethods }> {
  const variantId = Math.floor(Number(input.variantId)) || 0;
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: variantId },
    select: {
      id: true, productId: true, active: true,
      product: { select: { id: true, active: true, providerId: true, categoryId: true } },
    },
  });
  if (!variant || !variant.active) throw new Error("Gói này hiện không còn bán.");
  const product = variant.product;
  if (!product || !product.active) throw new Error("Sản phẩm này đang tắt bán.");
  if (product.providerId === null) throw new Error("Sản phẩm đã chọn không phải sản phẩm Trang trí Discord.");
  if (product.categoryId == null) throw new Error("Sản phẩm không thuộc bộ sưu tập nào.");
  const cat = await prisma.premiumCategory.findUnique({
    where: { id: product.categoryId }, select: { slug: true, active: true },
  });
  if (!cat || !cat.active || !isCollectionCategorySlug(cat.slug)) throw new Error("Bộ sưu tập của sản phẩm đang tắt.");
  const qty = Math.max(1, Math.min(10, Math.floor(Number(input.qty)) || 1));
  const promoCode = (input.promoCode || "").trim().toUpperCase();
  if (promoCode && input.method) {
    throw new Error("Mã giảm giá chỉ áp dụng khi tạo đơn rồi chọn cổng ở bước thanh toán — bỏ chọn cổng sẵn rồi thử lại nhé.");
  }
  const methods = await webDecorPayMethods();
  if (!input.method) {
    if (!methods.sepay && !methods.boltcoin && !methods.paymegate) {
      throw new Error("Cổng thanh toán đang tạm đóng — quay lại sau ít phút nhé.");
    }
    const order = await createDiscordPendingOrder({
      discordId: input.discordId,
      discordName: input.username,
      variantId,
      qty,
      promoCode: promoCode || undefined,
    });
    return {
      code: String(order.code),
      total: Number(order.total),
      status: String(order.status),
      payData: null,
      method: null,
      methods,
    };
  }
  const bundle = await createDiscordOrder({
    discordId: input.discordId,
    discordName: input.username,
    variantId,
    qty,
    method: input.method,
    boltcoinNetwork: input.network,
  });
  return {
    code: String(bundle.order.code),
    total: Number(bundle.share),
    status: String(bundle.order.status),
    payData: bundle.payData,
    method: input.method,
    methods,
  };
}

/**
 * Mua 1 sản phẩm thuộc CATALOG HỢP NHẤT trên web/Mini App:
 * cùng lõi đơn Discord trực tiếp như decor, nhưng sản phẩm
 * phải là hàng shop tự quản (providerId = null, không phải
 * bộ sưu tập decor). Trường tuỳ chỉnh được truyền xuống lõi
 * tạo đơn để validate + lưu vào PremiumOrder.customData.
 */
export async function buyWebCatalogOrder(input: {
  discordId: string; username: string; variantId: number; qty: number; method?: DirectMethodId | null;
  network?: string | null;
  promoCode?: string | null;
  custom?: Record<string, unknown> | null;
}): Promise<{ code: string; total: number; status: string; payData: unknown; method: string | null; methods: WebDecorPayMethods; discount: number; summary: { productName: string; variantName: string; quantity: number } }> {
  const variantId = Math.floor(Number(input.variantId)) || 0;
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: variantId },
    select: {
      id: true, productId: true, active: true,
      product: { select: { id: true, active: true, providerId: true, slug: true } },
    },
  });
  if (!variant || !variant.active) throw new Error("Gói này hiện không còn bán.");
  const product = variant.product;
  if (!product || !product.active) throw new Error("Sản phẩm này đang tắt bán.");
  if (product.providerId !== null) throw new Error("Sản phẩm Trang trí dùng đường mua Trang trí.");
  if (product.slug === "boost-discord") throw new Error("Boost Discord dùng đường mua Boost riêng.");
  const qty = Math.max(1, Math.min(10, Math.floor(Number(input.qty)) || 1));
  const promoCode = (input.promoCode || "").trim().toUpperCase();
  if (promoCode && input.method) {
    throw new Error("Mã giảm giá chỉ áp dụng khi tạo đơn rồi chọn cổng ở bước thanh toán — bỏ chọn cổng sẵn rồi thử lại nhé.");
  }
  const methods = await webDecorPayMethods();
  if (!input.method) {
    if (!methods.sepay && !methods.boltcoin && !methods.paymegate) {
      throw new Error("Cổng thanh toán đang tạm đóng — quay lại sau ít phút nhé.");
    }
    const order = await createDiscordPendingOrder({
      discordId: input.discordId,
      discordName: input.username,
      variantId,
      qty,
      promoCode: promoCode || undefined,
      custom: input.custom ?? null,
    });
    const vinfo = await prisma.premiumVariant.findUnique({
      where: { id: variantId },
      select: { name: true, product: { select: { name: true } } },
    }).catch(() => null);
    return {
      code: String(order.code),
      total: Number(order.total),
      status: String(order.status),
      payData: null,
      method: null,
      methods,
      discount: Number(order.promoDiscount || 0),
      summary: { productName: vinfo?.product?.name || "", variantName: vinfo?.name || "", quantity: qty },
    };
  }
  const bundle = await createDiscordOrder({
    discordId: input.discordId,
    discordName: input.username,
    variantId,
    qty,
    method: input.method,
    boltcoinNetwork: input.network,
    custom: input.custom ?? null,
  });
  const vinfo2 = await prisma.premiumVariant.findUnique({
    where: { id: variantId },
    select: { name: true, product: { select: { name: true } } },
  }).catch(() => null);
  return {
    code: String(bundle.order.code),
    total: Number(bundle.share),
    status: String(bundle.order.status),
    payData: bundle.payData,
    method: input.method,
    methods,
    discount: 0,
    summary: { productName: vinfo2?.product?.name || "", variantName: vinfo2?.name || "", quantity: qty },
  };
}

/** CHỌN CỔNG Ở MÀN THANH TOÁN cho đơn decor: đơn của CHÍNH khách,
 *  còn AWAITING_PAYMENT. Đã có phiên PENDING đúng cổng đó -> trả
 *  lại dữ kiện cũ (không tạo trùng). Chưa có / khác cổng -> phát
 *  hành phiên mới bằng ĐÚNG lõi reissueDiscordSession (huỷ phiên
 *  PENDING cũ, tạo phiên cổng mới, trỏ đơn sang phiên mới — lúc
 *  tiền về, settle nhận lại đơn theo khoá phiên+ dòng như mọi đơn
 *  Discord). Phiên đang PROCESSING/EXECUTED = tiền đang/đã về,
 *  không cho đổi cổng nữa. */
export async function selectWebDecorPayMethod(input: {
  discordId: string; code: string; method: DirectMethodId;
  /** Mạng USDT khách chọn (chỉ áp cho BOLTCOIN): thuộc danh
   *  sách mạng đang bật mới tính; khác mạng của phiên hiện
   *  tại -> phát hành phiên MỚI mang mạng đó (phiên = 1 order
   *  riêng ở cổng theo mã phiên nên không đụng externalOrderId
   *  như đường catalog/boost). */
  network?: string | null;
}): Promise<{ code: string; total: number; status: string; payData: unknown; method: string | null; methods: WebDecorPayMethods } | null> {
  const clean = (input.code || "").trim().toUpperCase();
  if (!clean) return null;
  const order = await prisma.premiumOrder.findFirst({
    where: { code: clean, discordUserId: input.discordId },
  });
  if (!order) return null;
  if (order.status !== "AWAITING_PAYMENT") {
    throw new Error("Đơn không còn chờ thanh toán — không chọn cổng được nữa.");
  }
  const methods = await webDecorPayMethods();
  if (input.method === "SEPAY" && !methods.sepay) throw new Error("Đường chuyển khoản ngân hàng đang tạm đóng — chọn cổng khác nhé.");
  if (input.method === "BOLTCOIN" && !methods.boltcoin) throw new Error("Đường thanh toán USDT đang tạm đóng — chọn cổng khác nhé.");
  if (input.method === "PAYMEGATE" && !methods.paymegate) throw new Error("Đường thanh toán thẻ quốc tế đang tạm đóng — chọn cổng khác nhé.");
  const wantNet = input.method === "BOLTCOIN" && input.network && methods.networks.includes(input.network.toUpperCase())
    ? input.network.toUpperCase()
    : null;
  if (order.purchasePaymentId) {
    const pp = await prisma.purchasePayment.findUnique({ where: { id: order.purchasePaymentId } });
    if (pp && pp.status === "PENDING" && pp.method === input.method) {
      // Dùng lại phiên CHỈ khi đúng cả cổng lẫn MẠNG: phiên
      // BOLTCOIN khác mạng khách vừa chọn thì phải phát hành
      // phiên mới — dùng lại là khách thấy mãi artefacts của
      // mạng cũ (đúng lỗi "chọn mạng nào cũng hiện vậy").
      const curNet = input.method === "BOLTCOIN"
        ? String(parsePurchaseData(pp).network || "").toUpperCase()
        : "";
      if (input.method !== "BOLTCOIN" || !wantNet || curNet === wantNet) {
        return {
          code: order.code, total: order.total, status: order.status,
          payData: parsePurchaseData(pp), method: pp.method, methods,
        };
      }
    }
    if (pp && (pp.status === "PROCESSING" || pp.status === "EXECUTED")) {
      throw new Error("Đơn đang được xử lý thanh toán — không đổi cổng được nữa.");
    }
  }
  const bundle = await reissueDiscordSession(order, {
    method: input.method,
    promoCode: order.promoCode || "",
    boltcoinNetwork: wantNet,
  });
  return {
    code: String(bundle.order.code),
    total: Number(bundle.share),
    status: String(bundle.order.status),
    payData: bundle.payData,
    method: input.method,
    methods,
  };
}

/** Trạng thái + dữ kiện thanh toán của 1 đơn decor CỦA CHÍNH
 *  KHÁCH (khách hỏi lại trong lúc chờ chuyển khoản/USDT). Kèm
 *  `method` (cổng của phiên hiện tại, null = chưa chọn cổng) và
 *  `methods` (cổng decor hỗ trợ) cho màn thanh toán chọn/đổi cổng.
 *  `expiresAt` = hạn của PHIÊN thanh toán đang mở (chỉ khi đơn
 *  còn chờ + phiên còn PENDING) — TRANG CHECKOUT đếm ngược từ
 *  đây; đơn chưa chọn cổng (chưa có phiên) thì null. `summary`
 *  = món của đơn cho thẻ tóm tắt ở checkout. */
export async function getWebDecorPayInfo(discordId: string, code: string): Promise<{
  orderCode: string; status: string; total: number; payData: unknown;
  method: string | null; methods: WebDecorPayMethods;
  expiresAt: string | null;
  promoDiscount: number;
  summary: { productName: string; variantName: string; quantity: number } | null;
} | null> {
  const clean = (code || "").trim().toUpperCase();
  if (!clean) return null;
  const order = await prisma.premiumOrder.findFirst({
    where: { code: clean, discordUserId: discordId },
    select: {
      code: true, status: true, total: true, purchasePaymentId: true, quantity: true, promoDiscount: true,
      variant: { select: { name: true, product: { select: { name: true } } } },
    },
  });
  if (!order) return null;
  let payData: unknown = null;
  let method: string | null = null;
  let expiresAt: string | null = null;
  if (order.purchasePaymentId) {
    const pp = await prisma.purchasePayment.findUnique({ where: { id: order.purchasePaymentId } });
    if (pp) {
      method = pp.method || null;
      if (order.status === "AWAITING_PAYMENT") {
        try { payData = parsePurchaseData(pp); } catch { payData = null; }
        if (pp.status === "PENDING" && pp.expiresAt) expiresAt = pp.expiresAt.toISOString();
      }
    }
  }
  return {
    orderCode: order.code, status: order.status, total: order.total, payData,
    method, methods: await webDecorPayMethods(),
    expiresAt,
    promoDiscount: Number(order.promoDiscount || 0),
    summary: order.variant
      ? { productName: order.variant.product?.name || "", variantName: order.variant.name || "", quantity: order.quantity || 1 }
      : null,
  };
}

/** Đơn DECOR đang CHỜ THANH TOÁN của chính khách — cho dải
 *  "Đơn đang chờ thanh toán" ở mục Đơn hàng cửa WEB (Tín lệnh
 *  2026-12-02 23:27: mất trang checkout thì vào Đơn hàng mở lại
 *  được tới khi hết giờ chờ). Chỉ đơn có provider (hàng decor
 *  thật) + đúng chủ; kèm hạn phiên đang mở nếu đã chọn cổng. */
export async function listWebDecorPendingOrders(discordId: string): Promise<{
  code: string; status: string; total: number; createdAt: string;
  expiresAt: string | null;
  summary: { productName: string; variantName: string; quantity: number } | null;
}[]> {
  const rows = await prisma.premiumOrder.findMany({
    where: { discordUserId: discordId, status: "AWAITING_PAYMENT", providerId: { not: null } },
    orderBy: { id: "desc" },
    take: 20,
    select: {
      code: true, status: true, total: true, createdAt: true, purchasePaymentId: true, quantity: true,
      variant: { select: { name: true, product: { select: { name: true } } } },
    },
  });
  const out: {
    code: string; status: string; total: number; createdAt: string;
    expiresAt: string | null;
    summary: { productName: string; variantName: string; quantity: number } | null;
  }[] = [];
  for (const o of rows) {
    let expiresAt: string | null = null;
    if (o.purchasePaymentId) {
      const pp = await prisma.purchasePayment.findUnique({
        where: { id: o.purchasePaymentId },
        select: { status: true, expiresAt: true },
      });
      if (pp && pp.status === "PENDING" && pp.expiresAt) expiresAt = pp.expiresAt.toISOString();
    }
    out.push({
      code: o.code, status: o.status, total: o.total, createdAt: o.createdAt.toISOString(),
      expiresAt,
      summary: o.variant
        ? { productName: o.variant.product?.name || "", variantName: o.variant.name || "", quantity: o.quantity || 1 }
        : null,
    });
  }
  return out;
}

/** Đổi dữ kiện thanh toán của 1 PremiumOrder (đọc qua
 * getWebDecorPayInfo — hàm này thực ra generic cho mọi đơn
 * Premium) sang ĐÚNG shape PuniWebPayInfo của đường catalog cũ,
 * để các bề mặt đang đọc shape catalog (shop đơn giản, checkout)
 * dùng chung cho đơn thuộc catalog hợp nhất mà không đổi UI. */
export function webPayShapeFromPremiumInfo(info: {
  orderCode: string; status: string; total: number; payData: unknown;
  method: string | null; methods: WebDecorPayMethods;
  expiresAt: string | null; promoDiscount?: number;
  summary: { productName: string; variantName: string; quantity: number } | null;
}): {
  orderCode: string; status: string; payMethod: string | null;
  methods: { sepay: boolean; boltcoin: boolean; paymegate: boolean; networks: string[] } | null;
  totalVnd: string; discountVnd: string; payableVnd: string; expiresAt: string | null;
  sepay: { bankCode: string; bankAccount: string; bankHolder: string; content: string; qrUrl: string | null } | null;
  boltcoin: { checkoutUrl: string | null; paymentAddress: string | null; cryptoAmount: string | null; network: string | null; qrPayload: string | null } | null;
  display: null;
  paymegate: { checkoutUrl: string | null; currency: string; amount: string } | null;
  items: { productName: string; variantName: string; quantity: number }[];
  productName: string; variantName: string; quantity: number;
} {
  const pd = (info.payData && typeof info.payData === "object" ? info.payData : {}) as Record<string, any>;
  const isPmg = pd.provider === "paymegate";
  const isBnt = !isPmg && !!(pd.paymentAddress || pd.checkoutUrl || pd.cryptoAmount);
  const discount = Number(info.promoDiscount || 0);
  const awaiting = info.status === "AWAITING_PAYMENT";
  return {
    orderCode: info.orderCode,
    status: info.status,
    payMethod: info.method,
    methods: awaiting ? info.methods : null,
    totalVnd: String(info.total + discount),
    discountVnd: String(discount),
    payableVnd: String(info.total),
    expiresAt: info.expiresAt,
    sepay: !isBnt && !isPmg && (pd.content || pd.qr)
      ? { bankCode: String(pd.bankName || ""), bankAccount: String(pd.accountNumber || ""), bankHolder: String(pd.holder || ""), content: String(pd.content || ""), qrUrl: pd.qr ? String(pd.qr) : null }
      : null,
    boltcoin: isBnt
      ? { checkoutUrl: pd.checkoutUrl ? String(pd.checkoutUrl) : null, paymentAddress: pd.paymentAddress ? String(pd.paymentAddress) : null, cryptoAmount: pd.cryptoAmount != null ? String(pd.cryptoAmount) : null, network: pd.network ? String(pd.network) : null, qrPayload: pd.checkoutUrl ? String(pd.checkoutUrl) : pd.paymentAddress ? String(pd.paymentAddress) : null }
      : null,
    display: null,
    paymegate: isPmg
      ? { checkoutUrl: pd.checkoutUrl ? String(pd.checkoutUrl) : null, currency: String(pd.currency || "VND"), amount: String(pd.amount || "") }
      : null,
    items: info.summary ? [{ productName: info.summary.productName, variantName: info.summary.variantName, quantity: info.summary.quantity }] : [],
    productName: info.summary?.productName || "",
    variantName: info.summary?.variantName || "",
    quantity: info.summary?.quantity || 1,
  };
}

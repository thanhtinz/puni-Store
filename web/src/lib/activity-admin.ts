import { createHash, randomUUID } from "crypto";
import { prisma } from "./db";
import { getSettings, setSetting } from "./settings";
import { getActivitySession } from "./discord-activity";
import { DASH_SUPER_ADMIN_ID, dashAccessFor, parseDashAdmins } from "./discord-dash";
import { BOLTCOIN_DEFAULT_API_URL, BOLTCOIN_NETWORKS, discordBoltcoinNetworks } from "./boltcoin";
import { sepayPrefixFor } from "./sepay";
import { writeAudit } from "./audit";
import { parseVnd } from "./format";
import {
  PREMIUM_ORDER_MANUAL_STATUSES,
  updatePremiumOrderManual,
  type PremiumOrderUpdateFail,
} from "./premium-order-ops";
import {
  createChannelCode,
  deleteChannelCode,
  listChannelCodes,
  normalizeCode,
  updateChannelCode,
  type ChannelCodeInput,
  type ChannelCodePatch,
} from "./channel-promo";
import {
  SUBSAVR_SYNC_PROGRESS_KEY,
  getSyncProgress,
  isSyncRunningFresh,
  parseSyncProgress,
  writeSyncProgress,
  type SubsavrSyncProgress,
} from "./subsavr-progress";
import {
  createDiscordPendingOrder,
  getOrCreateDiscordUser,
  saveDiscordMeta,
} from "./discord-shop";
import { parseStickies, parseStickyColor, type StickyEntry } from "./discord-sticky";
import { isStorableProductImageUrl } from "./product-image";
import {
  getGiveawayById,
  giveawayWinnersOf,
  listGiveaways,
  parseGiveawayDuration,
  updateGiveaway,
  GIVEAWAY_EMOJI_KEY,
  GIVEAWAY_LEGACY_EMOJI,
} from "./discord-giveaway";
import {
  createModRequest,
  listModRequests,
  planModRequest,
} from "./discord-mod-requests";
import { recordDiscordManualReview } from "./discord-pay-choice";
import { createPuniBoostOrder, listPuniBoostPackages } from "./puni-boost";
import { createPuniPaymentNoticeJob, PUNI_BOOST_PRODUCT_SLUG } from "./puni-store-db";
import { resellerModeOf, type ResellerDiscountMode } from "./reseller-pricing";

/**
 * Khu ADMIN trong Mini App Discord (Phase A — Tín lệnh 2026-11-28):
 * sản phẩm / đơn hàng / thống kê / lịch sử thanh toán, chạy ngay
 * trong Activity thay vì phải mở Admin Shop / dashboard riêng.
 *
 * Bảo mật nhiều lớp (fail-closed):
 *  1) Phiên Activity (HMAC 2h, danh tính lấy từ /users/@me phía
 *     server — xem lib/discord-activity) là điều kiện cần.
 *  2) Discord ID phải nằm trong allowlist DÙNG CHUNG với dashboard
 *     (setting `discord_dash_admins`, hàm thuần parseDashAdmins +
 *     dashAccessFor trong lib/discord-dash) hoặc là super-admin cố
 *     định. Allowlist đọc LẠI TỪ DB ở MỌI request — thu hồi quyền có
 *     hiệu lực ngay, không chờ phiên hết hạn.
 *  3) Mọi endpoint /api/activity/admin/* gọi getActivityAdmin ở
 *     tầng route trước khi làm bất cứ việc gì; ẩn UI phía SPA chỉ
 *     là lớp trình bày, không phải lớp quyền.
 *  4) Mọi thao tác GHI đều validate phía server + ghi AuditLog với
 *     actor `discord:<id>`, role ACTIVITY_SUPER / ACTIVITY_ADMIN.
 *
 * Phạm vi tiền/đơn (cố ý hẹp): KHÔNG có đường huỷ/hoàn tiền ở đây
 * (REFUNDED/CANCELED không đặt được — giữ ở Admin Shop khẩn cấp);
 * giao tay/đổi trạng thái đơn đi qua ĐÚNG lõi dùng chung
 * lib/premium-order-ops (updatePremiumOrderManual) như Admin Shop
 * và dashboard Discord đang dùng.
 */

export type ActivityAdmin = {
  discordId: string;
  username: string;
  isSuper: boolean;
};

/** Phiên Activity + allowlist dashboard → admin của Mini App.
 *  Không phiên / ngoài allowlist = null (route trả 403). */
export async function getActivityAdmin(req: Request): Promise<ActivityAdmin | null> {
  const session = await getActivitySession(req);
  if (!session) return null;
  const s = await getSettings();
  const access = dashAccessFor(parseDashAdmins(s.discord_dash_admins), session.discordId);
  if (!access.allowed) return null;
  return { discordId: session.discordId, username: session.username, isSuper: access.isSuper };
}

/** Ghi AuditLog cho thao tác admin Mini App (cùng khuôn dashAudit:
 *  actorId = user bóng dc_<id> nếu tồn tại). */
export async function activityAudit(
  admin: ActivityAdmin,
  action: string,
  targetType: string | null,
  targetId: string | number | null,
  detail: string,
): Promise<void> {
  let actorId: number | null = null;
  try {
    const u = await prisma.user.findUnique({ where: { username: `dc_${admin.discordId}` }, select: { id: true } });
    actorId = u?.id ?? null;
  } catch { /* audit vẫn ghi được khi thiếu actorId */ }
  await writeAudit({
    actorId,
    actorName: `discord:${admin.discordId}`,
    role: admin.isSuper ? "ACTIVITY_SUPER" : "ACTIVITY_ADMIN",
    action,
    targetType,
    targetId,
    detail,
    ip: "",
  }).catch(() => {});
}

/* ---------------- Validate thuần (test được không cần DB) ---------------- */

export const ACT_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Slug hợp lệ: chữ thường/số/gạch ngang, không gạch đầu/cuối/đôi,
 *  dài 1..max ký tự (danh mục 100, sản phẩm 150 theo schema). */
export function isValidSlug(slug: unknown, max = 100): slug is string {
  return typeof slug === "string" && slug.length >= 1 && slug.length <= max && ACT_SLUG_RE.test(slug);
}

/** Chuẩn hoá slug admin nhập: trim + thường hoá (như admin cũ). */
export function normalizeSlug(raw: unknown): string {
  return String(raw ?? "").trim().toLowerCase();
}

/** Khoá thuộc tính admin đã đặt tay trên sản phẩm nguồn, đọc từ
 *  providerOverride — chịu được cả 2 dạng đang tồn tại: mảng khoá
 *  (chuẩn FZR: ["platform","region"]) và object {khoá: giá trị}. */
export function providerOverrideKeys(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (Array.isArray(v)) return v.filter((x) => typeof x === "string");
    if (v && typeof v === "object") return Object.keys(v);
  } catch { /* JSON hỏng = không có khoá nào */ }
  return [];
}

/** Gộp khoá override MỚI vào providerOverride hiện có, KHÔNG mất
 *  khoá/giá trị cũ ở cả 2 dạng lưu (mảng khoá | object). */
export function mergeProviderOverrideKeys(raw: string | null | undefined, addKeys: string[]): string {
  const add = addKeys.filter((k) => typeof k === "string" && k.length > 0);
  if (raw) {
    try {
      const v = JSON.parse(raw);
      if (Array.isArray(v)) {
        const keys = v.filter((x) => typeof x === "string") as string[];
        for (const k of add) if (!keys.includes(k)) keys.push(k);
        return JSON.stringify(keys);
      }
      if (v && typeof v === "object") {
        const obj: Record<string, unknown> = { ...(v as Record<string, unknown>) };
        for (const k of add) if (!(k in obj)) obj[k] = true;
        return JSON.stringify(obj);
      }
    } catch { /* rơi xuống tạo mới */ }
  }
  return JSON.stringify(add);
}

export const MAX_DELIVERY_CHARS = 8000;
export const MAX_NOTE_CHARS = 2000;

/** Nội dung giao tay: bắt buộc, trim, tối đa 8000 ký tự (đúng guard
 *  của dashboard — lib/discord-dash-orders). */
export function validateDeliveryContent(
  raw: unknown,
): { ok: true; value: string } | { ok: false; error: string } {
  const content = String(raw ?? "").trim();
  if (!content) return { ok: false, error: "Nội dung giao không được để trống." };
  if (content.length > MAX_DELIVERY_CHARS) {
    return { ok: false, error: `Nội dung giao quá dài (tối đa ${MAX_DELIVERY_CHARS} ký tự).` };
  }
  return { ok: true, value: content };
}

/** Phân trang an toàn: page >= 1, size 1..50 (mặc định 20). */
export function parsePageParams(sp: URLSearchParams): { page: number; pageSize: number; skip: number } {
  const page = Math.max(1, parseInt(sp.get("page") || "1") || 1);
  const pageSize = Math.min(50, Math.max(1, parseInt(sp.get("pageSize") || "20") || 20));
  return { page, pageSize, skip: (page - 1) * pageSize };
}

function failReasonText(reason: PremiumOrderUpdateFail): string {
  switch (reason) {
    case "NOT_FOUND": return "Không tìm thấy đơn.";
    case "TERMINAL": return "Đơn đã kết thúc (đã hoàn tiền/huỷ) — không sửa được nữa.";
    case "BAD_STATUS": return "Trạng thái đích không hợp lệ.";
    case "CAS_CONFLICT": return "Đơn vừa bị thay đổi bởi thao tác khác — tải lại để xem trạng thái mới nhất.";
  }
}

export type ActResult<T> = { ok: true; data: T } | { ok: false; error: string };
const err = (error: string): { ok: false; error: string } => ({ ok: false, error });

function intOrNull(v: unknown): number | null {
  const n = typeof v === "number" ? v : parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) ? n : null;
}
function strOrNull(v: unknown, max?: number): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return max ? s.slice(0, max) : s;
}

/* ---------------- Danh mục shop & Bộ sưu tập nguồn ----------------
 * HAI khái niệm KHÁC NHAU cùng nằm trong bảng PremiumCategory (Tín
 * bắt lỗi 2026-11-28: Mini App admin nhầm lẫn 2 khái niệm này):
 *  - DANH MỤC SHOP: taxonomy của shop do admin quản (thêm/sửa/tắt ở
 *    mục này); sản phẩm Premium tay gán vào qua categoryId — đúng
 *    như Admin Shop vẫn làm.
 *  - BỘ SƯU TẬP: nhóm sản phẩm THEO NGUỒN của khu Trang trí — do
 *    đồng bộ nguồn tạo và quản (đồng bộ nguồn đời đầu đặt slug "cc-",
 *    subsavr-sync đặt slug "ss-"; đồng bộ tìm danh mục theo TÊN
 *    collection của nguồn, ghi sort + banner). Nhóm bộ sưu tập
 *    dựng bởi buildCollectionGroups (khoá "cc:<categoryId>"/
 *    "ss:<categoryId>"). Ở Mini App admin bộ sưu tập CHỈ XEM + LỌC:
 *    sửa tên/tắt ở đây sẽ đánh nhau với đồng bộ (đổi tên → lượt đồng
 *    bộ sau không tìm thấy theo tên cũ, tạo bản sao mới và kéo sản
 *    phẩm sang). Admin Shop đã tách đúng từ 2026-11-18 (trang
 *    nguồn decor đời đầu gọi các dòng này là "Bộ sưu tập", chỉ tra cứu; trang
 *    Premium chỉ hiện danh mục của Premium).
 * Nhận diện bộ sưu tập = tiền tố slug do 2 driver đồng bộ đặt.
 * Đo production 2026-11-28: 103 danh mục = 96 bộ sưu tập "cc-…"
 * (đúng 96 danh mục chứa 1.701 sản phẩm Trang trí) + 7 danh mục
 * shop; 2 tập không chồng lấn. */

/** Tiền tố slug do đồng bộ nguồn đặt cho BỘ SƯU TẬP. */
export const COLLECTION_SLUG_PREFIXES = ["cc-", "ss-"] as const;

/** Dòng danh mục này có phải BỘ SƯU TẬP từ nguồn (không phải danh mục shop)? */
export function isCollectionCategorySlug(slug: string | null | undefined): boolean {
  return typeof slug === "string" && COLLECTION_SLUG_PREFIXES.some((p) => slug.startsWith(p));
}

/** Nguồn của bộ sưu tập, suy từ tiền tố slug do đồng bộ đặt.
 *  Mọi bộ sưu tập hiện do đồng bộ SubSavr quản (tra theo TÊN); tiền
 *  tố "cc-" là slug đời đầu và đã đổi toàn bộ sang "ss-" ngày
 *  2026-12-05 — gặp lại "cc-" sót cũng vẫn là nguồn SubSavr. */
export function collectionSourceLabel(slug: string): string {
  if (slug.startsWith("ss-") || slug.startsWith("cc-")) return "SubSavr";
  return "Nguồn";
}

/** Where khớp DANH MỤC SHOP (mọi danh mục trừ bộ sưu tập nguồn). */
const SHOP_CATEGORY_WHERE = {
  NOT: COLLECTION_SLUG_PREFIXES.map((p) => ({ slug: { startsWith: p } })),
};

/** DANH MỤC SHOP (KHÔNG gồm bộ sưu tập nguồn) kèm số sản phẩm
 *  Premium tay thuộc danh mục — cho mục quản lý danh mục khu
 *  Premium + dropdown gán danh mục trong form sản phẩm tay. */
export async function listActivityCategories() {
  const cats = await prisma.premiumCategory.findMany({
    where: SHOP_CATEGORY_WHERE,
    orderBy: [{ sort: "asc" }, { id: "asc" }],
    include: {
      _count: {
        select: {
          // Chỉ đếm sản phẩm Premium tay (= productScopeWhere("premium")).
          products: { where: { providerId: null, fulfillment: { in: ["MANUAL", "AUTO_STOCK"] } } },
        },
      },
    },
  });
  return cats.map((c) => ({
    id: c.id, name: c.name, slug: c.slug, description: c.description, icon: c.icon,
    sort: c.sort, active: c.active, productCount: c._count.products,
  }));
}

/** BỘ SƯU TẬP TỪ NGUỒN (chỉ xem): các dòng danh mục do đồng bộ
 *  SubSavr tạo/quản (slug ss-; các bộ slug "cc-" đời đầu đã đổi hết
 *  sang "ss-" ngày 2026-12-05 nên toàn bộ bộ sưu tập đều nằm trong
 *  danh sách này), kèm số sản phẩm Trang trí (tổng + đang bán).
 *  CỐ Ý không có hàm sửa/tắt cho bộ sưu tập — tên/thứ tự/banner do
 *  đồng bộ quản theo nguồn; muốn đổi phải đổi phía nguồn. */
export async function listActivityCollections() {
  const cats = await prisma.premiumCategory.findMany({
    where: { slug: { startsWith: "ss-" } },
    orderBy: [{ sort: "asc" }, { id: "asc" }],
    select: { id: true, name: true, slug: true, sort: true, active: true },
  });
  if (!cats.length) return [];
  const ids = cats.map((c) => c.id);
  const [grouped, activeGrouped] = await Promise.all([
    prisma.premiumProduct.groupBy({
      by: ["categoryId"],
      where: { categoryId: { in: ids }, providerId: { not: null } },
      _count: { _all: true },
    }),
    prisma.premiumProduct.groupBy({
      by: ["categoryId"],
      where: { categoryId: { in: ids }, providerId: { not: null }, active: true },
      _count: { _all: true },
    }),
  ]);
  const total = new Map(grouped.map((g) => [g.categoryId, g._count._all]));
  const act = new Map(activeGrouped.map((g) => [g.categoryId, g._count._all]));
  return cats.map((c) => ({
    id: c.id, name: c.name, slug: c.slug, sort: c.sort, active: c.active,
    source: collectionSourceLabel(c.slug),
    productCount: total.get(c.id) ?? 0,
    activeProductCount: act.get(c.id) ?? 0,
  }));
}

/* ---------------- KHU TRANG TRÍ DISCORD (làm lại — Tín lệnh
 * 2026-11-30 22:33; mở lại bộ cc- + tắt thủ công bộ "Custom" —
 * Tín lệnh đính chính 2026-12-01 08:19) ----
 * Trình bày như danh mục hàng bình thường: BỘ SƯU TẬP (kèm ảnh
 * bìa) -> sản phẩm (kèm ảnh), bộ sưu tập MỚI NHẤT trước. Bộ sưu
 * tập ở đây = danh mục slug "cc-"/"ss-" ĐANG chứa sản phẩm có
 * provider và ĐANG BẬT (active). Lịch sử: sáng 2026-12-01 từng
 * lọc chỉ còn "ss-" (ẩn 97 bộ "cc-") vì hiểu nhầm lệnh "bỏ bộ
 * sưu tập custom" — Tín đính chính: lệnh đó chỉ đích danh bộ
 * ĐỒNG BỘ TỪ NGUỒN tên "Custom" (slug ss-custom, 1 gói), nên
 * 97 bộ cc- MỞ LẠI toàn bộ, riêng bộ "Custom" bị TẮT THỦ CÔNG.
 * CỜ TẮT THỦ CÔNG của bộ sưu tập = PremiumCategory.active=false:
 * đồng bộ nguồn KHÔNG BAO GIỜ ghi trường active của danh mục
 * (chỉ tìm theo tên/tạo mới) nên bộ đã tắt tay không tự bật lại
 * qua các lần đồng bộ sau — cùng luật tắt thủ công của sản phẩm.
 * Dữ liệu danh mục/sản phẩm bên dưới luôn GIỮ NGUYÊN trong DB. */

export type ActivityDecorCollection = {
  id: number; name: string; slug: string; bannerUrl: string | null;
  productCount: number; activeProductCount: number; newestProductId: number;
};

/** BỘ SƯU TẬP của khu Trang trí kèm ẢNH BÌA (bannerUrl do đồng bộ
 *  ghi) + số sản phẩm. Gồm cả slug "cc-" lẫn "ss-" (mở lại theo
 *  lệnh đính chính 2026-12-01 08:19) nhưng CHỈ bộ đang BẬT —
 *  bộ bị tắt thủ công (active=false, vd bộ "Custom" của nguồn)
 *  không hiện ở đây và kéo theo mất khỏi catalog + form tạo đơn.
 *  Sắp xếp MỚI NHẤT trước: bộ sưu tập có sản phẩm mới nhất (id
 *  sản phẩm lớn nhất) lên đầu; hoà thì id bộ sưu tập lớn hơn
 *  trước. Bộ sưu tập rỗng (không còn sản phẩm Trang trí nào)
 *  không liệt kê. */
export async function listActivityDecorCollections(): Promise<ActivityDecorCollection[]> {
  const cats = await prisma.premiumCategory.findMany({
    where: {
      active: true,
      OR: COLLECTION_SLUG_PREFIXES.map((p) => ({ slug: { startsWith: p } })),
    },
    select: { id: true, name: true, slug: true, bannerUrl: true },
  });
  if (!cats.length) return [];
  const ids = cats.map((c) => c.id);
  const [grouped, activeGrouped, newest] = await Promise.all([
    prisma.premiumProduct.groupBy({
      by: ["categoryId"],
      where: { categoryId: { in: ids }, providerId: { not: null } },
      _count: { _all: true },
    }),
    prisma.premiumProduct.groupBy({
      by: ["categoryId"],
      where: { categoryId: { in: ids }, providerId: { not: null }, active: true },
      _count: { _all: true },
    }),
    prisma.premiumProduct.groupBy({
      by: ["categoryId"],
      where: { categoryId: { in: ids }, providerId: { not: null } },
      _max: { id: true },
    }),
  ]);
  const total = new Map(grouped.map((g) => [g.categoryId, g._count._all]));
  const act = new Map(activeGrouped.map((g) => [g.categoryId, g._count._all]));
  const newestMap = new Map(newest.map((g) => [g.categoryId, g._max.id ?? 0]));
  const out = cats
    .filter((c) => (total.get(c.id) ?? 0) > 0)
    .map((c) => ({
      id: c.id, name: c.name, slug: c.slug, bannerUrl: c.bannerUrl,
      productCount: total.get(c.id) ?? 0,
      activeProductCount: act.get(c.id) ?? 0,
      newestProductId: newestMap.get(c.id) ?? 0,
    }))
    .sort((a, b) => b.newestProductId - a.newestProductId || b.id - a.id);
  /* ẢNH BÌA = CHỈ ẢNH TỪ NGUỒN (Tín chốt lại 2026-12-02 11:35):
     bannerUrl là đúng những gì đồng bộ nguồn ghi vào DB — bộ nào
     nguồn không có bìa (điển hình "12 Days of Discord") thì để
     bannerUrl = null và bề mặt hiển thị tự vẽ khung trống trung
     tính (gradient thương hiệu + chữ cái đầu). TUYỆT ĐỐI không
     mượn ảnh sản phẩm làm bìa thay thế — cơ chế fallback mượn
     ảnh (thêm 2026-12-01 22:59) đã bị Tín bắt lỗi và GỠ HẲN. */
  return out;
}

export type ActivityDecorCatalogProduct = {
  id: number; name: string; active: boolean; imageUrl: string | null;
  variantCount: number; activeVariantCount: number; minPrice: number | null;
};
export type ActivityDecorCatalogCollection = ActivityDecorCollection & { products: ActivityDecorCatalogProduct[] };

/** Catalog Trang trí cho khu admin mới: bộ sưu tập (mới nhất
 *  trước) + SẢN PHẨM trong từng bộ kèm ẢNH sản phẩm (imageUrl).
 *  q: lọc theo tên sản phẩm (không phân biệt hoa thường) — bộ sưu
 *  tập không còn sản phẩm khớp thì loại khỏi kết quả. Sản phẩm
 *  trong bộ xếp mới nhất trước (id giảm dần). */
export async function listActivityDecorCatalog(q?: string): Promise<{ collections: ActivityDecorCatalogCollection[] }> {
  const cols = await listActivityDecorCollections();
  if (!cols.length) return { collections: [] };
  const ids = cols.map((c) => c.id);
  const query = (q || "").trim();
  const products = await prisma.premiumProduct.findMany({
    where: {
      providerId: { not: null }, categoryId: { in: ids },
      ...(query ? { name: { contains: query, mode: "insensitive" as const } } : {}),
    },
    orderBy: [{ id: "desc" }],
    select: {
      id: true, name: true, active: true, imageUrl: true, categoryId: true,
      variants: { select: { price: true, active: true } },
    },
  });
  const byCat = new Map<number, ActivityDecorCatalogProduct[]>();
  for (const p of products) {
    if (p.categoryId == null) continue;
    const activePrices = p.variants.filter((v) => v.active).map((v) => v.price);
    const row: ActivityDecorCatalogProduct = {
      id: p.id, name: p.name, active: p.active, imageUrl: p.imageUrl,
      variantCount: p.variants.length,
      activeVariantCount: p.variants.filter((v) => v.active).length,
      minPrice: activePrices.length ? Math.min(...activePrices) : null,
    };
    const arr = byCat.get(p.categoryId) || [];
    arr.push(row);
    byCat.set(p.categoryId, arr);
  }
  return {
    collections: cols
      .map((c) => ({ ...c, products: byCat.get(c.id) || [] }))
      .filter((c) => !query || c.products.length > 0),
  };
}

export type ActivityDecorSellable = {
  collections: ActivityDecorCollection[];
  products: {
    id: number; name: string; imageUrl: string | null; collectionId: number;
    variants: { id: number; name: string; price: number }[];
  }[];
};

/** Dữ liệu cho FORM TẠO ĐƠN TRANG TRÍ (admin + staff dùng chung):
 *  bộ sưu tập mới nhất trước + sản phẩm ĐANG BÁN thuộc từng bộ
 *  (sản phẩm active + có ≥1 gói active giá > 0 — cùng luật
 *  listActivitySellableProducts; bỏ gói Telegram như luật chung).
 *  Sản phẩm Trang trí nằm ngoài bộ sưu tập (categoryId không phải
 *  slug bộ sưu tập) không vào form này. */
export async function listActivityDecorSellable(): Promise<ActivityDecorSellable> {
  const cols = await listActivityDecorCollections();
  if (!cols.length) return { collections: [], products: [] };
  const ids = cols.map((c) => c.id);
  const products = await prisma.premiumProduct.findMany({
    where: { active: true, providerId: { not: null }, categoryId: { in: ids } },
    orderBy: [{ id: "desc" }],
    select: {
      id: true, name: true, imageUrl: true, categoryId: true,
      variants: {
        where: { active: true, price: { gt: 0 } },
        orderBy: [{ sort: "asc" }, { id: "asc" }],
        select: { id: true, name: true, price: true, providerGroup: true },
      },
    },
  });
  return {
    collections: cols,
    products: products
      .map((p) => ({
        id: p.id, name: p.name, imageUrl: p.imageUrl, collectionId: p.categoryId ?? 0,
        variants: p.variants
          .filter((v) => !(v.providerGroup || "").startsWith("telegram_"))
          .map((v) => ({ id: v.id, name: v.name, price: v.price })),
      }))
      .filter((p) => p.collectionId > 0 && p.variants.length > 0),
  };
}

export async function saveActivityCategory(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ id: number }>> {
  const id = intOrNull(input.id) ?? 0;
  const name = String(input.name ?? "").trim().slice(0, 100);
  const slug = normalizeSlug(input.slug);
  if (!name) return err("Thiếu tên danh mục.");
  if (!isValidSlug(slug, 100)) return err("Slug danh mục chưa hợp lệ (chữ thường, số, gạch ngang; tối đa 100 ký tự).");
  // Bộ sưu tập từ nguồn KHÔNG sửa qua mục Danh mục (xem khối phân
  // biệt ở đầu mục): tiền tố slug cc-/ss- là vùng riêng của đồng bộ.
  if (isCollectionCategorySlug(slug)) {
    return err("Slug bắt đầu bằng \"cc-\"/\"ss-\" được dành cho BỘ SƯU TẬP từ nguồn — hãy chọn slug khác cho danh mục shop.");
  }
  if (id) {
    const cur = await prisma.premiumCategory.findUnique({ where: { id }, select: { slug: true } });
    if (cur && isCollectionCategorySlug(cur.slug)) {
      return err("Đây là BỘ SƯU TẬP từ nguồn (do đồng bộ quản lý) — không sửa ở mục Danh mục; muốn đổi tên/thứ tự phải đổi phía nguồn.");
    }
  }
  const clash = await prisma.premiumCategory.findFirst({
    where: { slug, ...(id ? { NOT: { id } } : {}) },
    select: { name: true },
  });
  if (clash) return err(`Slug "${slug}" đã thuộc danh mục "${clash.name}" — hãy chọn slug khác.`);
  const data = {
    name,
    slug,
    description: strOrNull(input.description),
    icon: strOrNull(input.icon, 60),
    sort: intOrNull(input.sort) ?? 0,
    active: input.active !== false,
  };
  try {
    const row = id
      ? await prisma.premiumCategory.update({ where: { id }, data })
      : await prisma.premiumCategory.create({ data });
    await activityAudit(admin, "activity.category.save", "premium_category", row.id,
      `${id ? "Sửa" : "Tạo"} danh mục "${name}" (slug ${slug}, đang ${data.active ? "bật" : "tắt"}) qua Mini App.`);
    return { ok: true, data: { id: row.id } };
  } catch (e: any) {
    if (e?.code === "P2002") return err(`Slug "${slug}" đã được dùng — hãy chọn slug khác.`);
    if (e?.code === "P2025") return err("Không tìm thấy danh mục.");
    throw e;
  }
}

/** Bật/tắt danh mục shop. */
export async function toggleActivityCategory(
  admin: ActivityAdmin,
  idRaw: unknown,
  activeRaw: unknown,
): Promise<ActResult<{ id: number; active: boolean }>> {
  const id = intOrNull(idRaw);
  if (!id) return err("Thiếu id danh mục.");
  const c = await prisma.premiumCategory.findUnique({ where: { id }, select: { active: true, name: true, slug: true } });
  if (!c) return err("Không tìm thấy danh mục.");
  if (isCollectionCategorySlug(c.slug)) {
    return err("Đây là BỘ SƯU TẬP từ nguồn (do đồng bộ quản lý) — không bật/tắt ở mục Danh mục.");
  }
  const active = typeof activeRaw === "boolean" ? activeRaw : !c.active;
  await prisma.premiumCategory.update({ where: { id }, data: { active } });
  await activityAudit(admin, "activity.category.toggle", "premium_category", id,
    `${active ? "Bật" : "Tắt"} danh mục "${c.name}" qua Mini App.`);
  return { ok: true, data: { id, active } };
}

/** Đổi TÊN danh mục shop (Tín lệnh 2026-11-28: danh mục phải quản lý
 *  được đầy đủ ngay trong Mini App admin). Slug GIỮ NGUYÊN để không
 *  vỡ mọi tham chiếu theo slug (trang /premium?cat=, SEO, link cũ).
 *  Validate: tên trống / quá 100 ký tự (cột VarChar(100)) / trùng tên
 *  một DANH MỤC SHOP khác (không phân biệt hoa thường) → lỗi rõ ràng.
 *  Bộ sưu tập từ nguồn vẫn bị chặn như mọi thao tác ở mục này. */
export async function renameActivityCategory(
  admin: ActivityAdmin,
  idRaw: unknown,
  nameRaw: unknown,
): Promise<ActResult<{ id: number; name: string }>> {
  const id = intOrNull(idRaw);
  if (!id) return err("Thiếu id danh mục.");
  const name = String(nameRaw ?? "").trim();
  if (!name) return err("Thiếu tên danh mục.");
  if (name.length > 100) return err("Tên danh mục quá dài (tối đa 100 ký tự).");
  const cur = await prisma.premiumCategory.findUnique({ where: { id }, select: { name: true, slug: true } });
  if (!cur) return err("Không tìm thấy danh mục.");
  if (isCollectionCategorySlug(cur.slug)) {
    return err("Đây là BỘ SƯU TẬP từ nguồn (do đồng bộ quản lý) — không sửa ở mục Danh mục; muốn đổi tên/thứ tự phải đổi phía nguồn.");
  }
  if (name !== cur.name) {
    const clash = await prisma.premiumCategory.findFirst({
      where: { ...SHOP_CATEGORY_WHERE, NOT: { id }, name: { equals: name, mode: "insensitive" } },
      select: { id: true },
    });
    if (clash) return err(`Đã có danh mục shop tên "${name}" — hãy chọn tên khác.`);
    await prisma.premiumCategory.update({ where: { id }, data: { name } });
    await activityAudit(admin, "activity.category.rename", "premium_category", id,
      `Đổi tên danh mục "${cur.name}" → "${name}" (slug ${cur.slug} giữ nguyên) qua Mini App.`);
  }
  return { ok: true, data: { id, name } };
}

/** XOÁ danh mục shop (Tín lệnh 2026-11-28). Sản phẩm thuộc danh mục
 *  thành CHƯA PHÂN LOẠI (categoryId = null — cột đã nullable, quan hệ
 *  onDelete SetNull) — KHÔNG xoá sản phẩm, KHÔNG đụng gói/đơn. Hai
 *  thao tác (gỡ gắn + xoá dòng) trong MỘT transaction: không có trạng
 *  thái dở dang. Bộ sưu tập từ nguồn bị chặn như luật cũ. Khác Admin
 *  Shop cũ (chặn xoá khi còn sản phẩm): ở đây xoá luôn kèm gỡ gắn,
 *  đúng kỳ vọng Tín nêu — UI xác nhận hiện rõ số sản phẩm bị gỡ gắn
 *  trước khi bấm. */
export async function deleteActivityCategory(
  admin: ActivityAdmin,
  idRaw: unknown,
): Promise<ActResult<{ id: number; detached: number }>> {
  const id = intOrNull(idRaw);
  if (!id) return err("Thiếu id danh mục.");
  const c = await prisma.premiumCategory.findUnique({ where: { id }, select: { name: true, slug: true } });
  if (!c) return err("Không tìm thấy danh mục.");
  if (isCollectionCategorySlug(c.slug)) {
    return err("Đây là BỘ SƯU TẬP từ nguồn (do đồng bộ quản lý) — không xoá ở mục Danh mục.");
  }
  try {
    const detached = await prisma.$transaction(async (tx) => {
      const r = await tx.premiumProduct.updateMany({ where: { categoryId: id }, data: { categoryId: null } });
      await tx.premiumCategory.delete({ where: { id } });
      return r.count;
    });
    await activityAudit(admin, "activity.category.delete", "premium_category", id,
      `Xoá danh mục "${c.name}" (slug ${c.slug}) qua Mini App — ${detached} sản phẩm thành chưa phân loại (không xoá sản phẩm).`);
    return { ok: true, data: { id, detached } };
  } catch (e: any) {
    if (e?.code === "P2025") return err("Không tìm thấy danh mục.");
    throw e;
  }
}

/* ---------------- Sản phẩm ---------------- */

export type ProductScope = "premium" | "decor";

/** Hình thức giao của SẢN PHẨM TAY (admin tự quản, không nguồn). */
export const HAND_FULFILLMENTS = ["MANUAL", "AUTO_STOCK"] as const;

/** Điều kiện lọc theo khu — NGUỒN SỰ THẬT DUY NHẤT cho cả danh sách
 *  lẫn thống kê của Mini App admin:
 *  - premium = sản phẩm TAY: providerId NULL **và** giao MANUAL/
 *    AUTO_STOCK. Sản phẩm API mồ côi (providerId bị SET NULL khi
 *    record nguồn FZR/Eris bị xoá khỏi DB) KHÔNG thuộc khu này —
 *    chúng không còn nguồn đứng sau, không bán được. Định nghĩa cũ
 *    (chỉ providerId NULL) đã quét 995 sản phẩm mồ côi như vậy vào
 *    tab Premium trên production, trông như dữ liệu mẫu/hardcode.
 *  - decor = sản phẩm CÓ nguồn (providerId khác NULL). */
export function productScopeWhere(scope: ProductScope): Record<string, unknown> {
  return scope === "premium"
    ? { providerId: null, fulfillment: { in: [...HAND_FULFILLMENTS] } }
    : { providerId: { not: null } };
}

/** Sản phẩm mồ côi: từng có nguồn, nguồn đã bị xoá (providerId NULL)
 *  nhưng hình thức giao vẫn là API — không thuộc khu Premium tay,
 *  không sửa/gói qua đường Premium được. */
export function isOrphanApiProduct(p: { providerId: number | null; fulfillment: string }): boolean {
  return p.providerId === null && !(HAND_FULFILLMENTS as readonly string[]).includes(p.fulfillment);
}

export async function listActivityProducts(opts: {
  scope: ProductScope;
  q?: string;
  /** Lọc theo DANH MỤC SHOP (khu Premium). */
  categoryId?: number | null;
  /** Lọc theo BỘ SƯU TẬP từ nguồn (khu Trang trí) — về dữ liệu vẫn
   *  là categoryId của sản phẩm, nhưng là dòng danh mục do đồng bộ
   *  nguồn tạo (slug cc-/ss-), KHÔNG phải danh mục shop. */
  collectionId?: number | null;
  page: number;
  pageSize: number;
}) {
  const catFilter = opts.scope === "decor"
    ? (opts.collectionId ?? opts.categoryId ?? null)
    : (opts.categoryId ?? null);
  const where: any = {
    ...productScopeWhere(opts.scope),
    /* Khu Premium: trừ sản phẩm NEO Boost (slug
     * boost-discord) — vỏ neo của họ Boost, không phải sản
     * phẩm Premium thường; Boost có mục riêng của nó, để
     * lọt vào đây là Boost hiện 2 nơi (Tín bắt 2026-12-05). */
    ...(opts.scope === "premium" ? { slug: { not: PUNI_BOOST_PRODUCT_SLUG } } : {}),
    ...(catFilter ? { categoryId: catFilter } : {}),
    ...(opts.q ? { name: { contains: opts.q, mode: "insensitive" } } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.premiumProduct.findMany({
      where,
      orderBy: [{ sort: "asc" }, { id: "desc" }],
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      include: {
        category: { select: { id: true, name: true } },
        provider: { select: { id: true, name: true } },
        variants: { select: { price: true, active: true } },
      },
    }),
    prisma.premiumProduct.count({ where }),
  ]);
  return {
    total,
    page: opts.page,
    pages: Math.max(1, Math.ceil(total / opts.pageSize)),
    rows: rows.map((p) => {
      const prices = p.variants.map((v) => v.price);
      return {
        id: p.id, name: p.name, slug: p.slug, active: p.active, fulfillment: p.fulfillment,
        categoryId: p.categoryId, categoryName: p.category?.name ?? null,
        // Sản phẩm nguồn: category của nó là BỘ SƯU TẬP từ nguồn —
        // trả riêng để UI ghi nhãn "Bộ sưu tập", không lẫn danh mục shop.
        collectionId: p.providerId !== null ? p.categoryId : null,
        collectionName: p.providerId !== null ? (p.category?.name ?? null) : null,
        providerId: p.providerId, providerName: p.provider?.name ?? null,
        imageUrl: p.imageUrl, variantCount: p.variants.length,
        activeVariantCount: p.variants.filter((v) => v.active).length,
        minPrice: prices.length ? Math.min(...prices) : null,
      };
    }),
  };
}

export async function getActivityProduct(id: number) {
  const p = await prisma.premiumProduct.findUnique({
    where: { id },
    include: {
      category: { select: { id: true, name: true, slug: true } },
      provider: { select: { id: true, name: true } },
      variants: { orderBy: [{ sort: "asc" }, { id: "asc" }] },
    },
  });
  if (!p) return null;
  const variantIds = p.variants.map((v) => v.id);
  const stockCounts = variantIds.length
    ? await prisma.premiumStock.groupBy({
        by: ["variantId", "status"],
        where: { variantId: { in: variantIds } },
        _count: true,
      })
    : [];
  const avail = new Map<number, number>();
  for (const row of stockCounts) {
    if (row.status === "AVAILABLE") avail.set(row.variantId, row._count);
  }
  return {
    id: p.id, name: p.name, slug: p.slug, tagline: p.tagline, description: p.description,
    color: p.color, fulfillment: p.fulfillment, active: p.active, sort: p.sort,
    categoryId: p.categoryId, categoryName: p.category?.name ?? null,
    collectionId: p.providerId !== null ? p.categoryId : null,
    collectionName: p.providerId !== null ? (p.category?.name ?? null) : null,
    providerId: p.providerId, providerName: p.provider?.name ?? null,
    providerProductId: p.providerProductId, providerKind: p.providerKind,
    providerOverride: p.providerOverride, overrideKeys: providerOverrideKeys(p.providerOverride),
    buyNote: p.buyNote, imageUrl: p.imageUrl, logoUrl: p.logoUrl,
    images: p.images, usageGuide: p.usageGuide, warrantyInfo: p.warrantyInfo,
    nameEn: p.nameEn, taglineEn: p.taglineEn, descriptionEn: p.descriptionEn,
    metaTitle: p.metaTitle, metaDescription: p.metaDescription,
    variants: p.variants.map((v) => ({
      id: v.id, name: v.name, price: v.price, cost: v.cost, warrantyDays: v.warrantyDays,
      active: v.active, sort: v.sort, detail: v.detail, nameEn: v.nameEn, detailEn: v.detailEn,
      deliveryType: v.deliveryType,
      outOfStock: v.outOfStock, stockQty: v.stockQty, providerStock: v.providerStock,
      compareAtPrice: v.compareAtPrice, providerId: v.providerId,
      stockAvailable: avail.get(v.id) ?? 0,
    })),
  };
}

/** Tạo/sửa sản phẩm PREMIUM TAY (providerId NULL) — mirror ngữ nghĩa
 *  adminSaveProduct của Admin Shop: sản phẩm có nguồn thì bị chặn ở
 *  đây (khu Trang trí chỉ sửa tên/mô tả qua override). Giá KHÔNG nằm
 *  ở sản phẩm — giá ở gói (variant.price, VNĐ nguyên qua parseVnd). */
export async function saveActivityProduct(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ id: number }>> {
  const id = intOrNull(input.id) ?? 0;
  if (id) {
    const cur = await prisma.premiumProduct.findUnique({ where: { id }, select: { providerId: true, fulfillment: true } });
    if (!cur) return err("Không tìm thấy sản phẩm.");
    if (cur.providerId !== null) return err("Sản phẩm có nguồn chỉ sửa tên/mô tả ở mục Trang trí (ghi override), không sửa ở đây.");
    if (isOrphanApiProduct(cur)) return err("Sản phẩm này là dữ liệu mồ côi của nguồn đã gỡ (không còn nhà cung cấp) — không thuộc khu Premium tay.");
  }
  const name = String(input.name ?? "").trim().slice(0, 150);
  const slug = normalizeSlug(input.slug);
  const categoryId = intOrNull(input.categoryId);
  if (!name) return err("Thiếu tên sản phẩm.");
  if (!isValidSlug(slug, 150)) return err("Slug sản phẩm chưa hợp lệ (chữ thường, số, gạch ngang; tối đa 150 ký tự).");
  if (!categoryId) return err("Thiếu danh mục.");
  const cat = await prisma.premiumCategory.findUnique({ where: { id: categoryId }, select: { id: true, slug: true } });
  if (!cat) return err("Danh mục không tồn tại.");
  if (isCollectionCategorySlug(cat.slug)) {
    return err("Danh mục đã chọn là BỘ SƯU TẬP từ nguồn — sản phẩm Premium tay chỉ gán vào danh mục shop.");
  }
  const clash = await prisma.premiumProduct.findFirst({
    where: { slug, ...(id ? { NOT: { id } } : {}) },
    select: { name: true },
  });
  if (clash) return err(`Slug "${slug}" đã thuộc sản phẩm "${clash.name}" — hãy chọn slug khác.`);
  // Luật giao hàng (Tín chốt 2026-11-28): hệ thống CHỈ còn Trang trí
  // Discord là giao tự động (qua API nguồn); Premium = GIAO TAY.
  // Sản phẩm tay tạo/sửa qua Mini App admin luôn là MANUAL — không
  // còn đường đặt AUTO_STOCK (giao bằng kho) cho Premium ở đây.
  const fulfillmentRaw = String(input.fulfillment ?? "MANUAL").toUpperCase();
  if (fulfillmentRaw !== "MANUAL") {
    return err("Sản phẩm Premium chỉ giao tay (MANUAL) — giao tự động chỉ dành cho khu Trang trí Discord.");
  }
  // Ảnh sản phẩm — CHỈ 1 ẢNH (Tín lệnh 2026-11-28 17:53): form
  // Mini App gửi `imageUrl` đơn (URL ảnh vừa tải lên qua
  // /api/activity/admin/product/image, hoặc link ngoài cũ còn giữ).
  // Có khoá imageUrl thì theo ngữ nghĩa ảnh đơn: rỗng/null = xoá
  // ảnh; giá trị lạ (không phải ảnh nội bộ, không phải http(s)) =
  // lỗi, không lưu. `images` dạng mảng là đường CŨ — giữ cho nơi
  // gọi khác, form mới không dùng nữa.
  let singleImage: { imageUrl: string | null; images: string | null } | undefined;
  if (input.imageUrl !== undefined) {
    const raw = input.imageUrl === null ? "" : String(input.imageUrl).trim();
    if (!raw) {
      singleImage = { imageUrl: null, images: null };
    } else if (isStorableProductImageUrl(raw)) {
      const url = raw.slice(0, 500);
      singleImage = { imageUrl: url, images: JSON.stringify([url]) };
    } else {
      return err("Ảnh sản phẩm không hợp lệ — hãy tải ảnh lên bằng nút tải ảnh trong form.");
    }
  }
  const images = Array.isArray(input.images)
    ? (input.images.map((x) => String(x).trim()).filter(Boolean).slice(0, 10) as string[])
    : undefined;
  const data: any = {
    categoryId,
    name,
    slug,
    tagline: strOrNull(input.tagline, 255),
    description: strOrNull(input.description),
    color: strOrNull(input.color, 9) || "#3178fc",
    fulfillment: fulfillmentRaw,
    providerId: null,
    providerProductId: null,
    buyNote: strOrNull(input.buyNote)?.slice(0, 5000) ?? null,
    ...(singleImage !== undefined
      ? singleImage
      : images !== undefined
        ? { images: images.length ? JSON.stringify(images) : null, imageUrl: images[0]?.slice(0, 500) ?? null }
        : {}),
    logoUrl: strOrNull(input.logoUrl, 500),
    usageGuide: strOrNull(input.usageGuide),
    warrantyInfo: strOrNull(input.warrantyInfo),
    nameEn: strOrNull(input.nameEn, 150),
    taglineEn: strOrNull(input.taglineEn, 255),
    descriptionEn: strOrNull(input.descriptionEn),
    metaTitle: strOrNull(input.metaTitle, 255),
    metaDescription: strOrNull(input.metaDescription, 320),
    active: input.active !== false,
    sort: intOrNull(input.sort) ?? 0,
  };
  try {
    const row = id
      ? await prisma.premiumProduct.update({ where: { id }, data })
      : await prisma.premiumProduct.create({ data });
    await activityAudit(admin, "activity.product.save", "premium_product", row.id,
      `${id ? "Sửa" : "Tạo"} sản phẩm Premium tay "${name}" (slug ${slug}) qua Mini App.`);
    return { ok: true, data: { id: row.id } };
  } catch (e: any) {
    if (e?.code === "P2002") return err(`Slug "${slug}" đã được dùng — hãy chọn slug khác.`);
    if (e?.code === "P2025") return err("Không tìm thấy sản phẩm.");
    throw e;
  }
}

/** Bật/tắt bán sản phẩm (cả 2 khu). */
export async function toggleActivityProduct(
  admin: ActivityAdmin,
  idRaw: unknown,
  activeRaw: unknown,
): Promise<ActResult<{ id: number; active: boolean }>> {
  const id = intOrNull(idRaw);
  if (!id) return err("Thiếu id sản phẩm.");
  const p = await prisma.premiumProduct.findUnique({ where: { id }, select: { active: true, name: true } });
  if (!p) return err("Không tìm thấy sản phẩm.");
  const active = typeof activeRaw === "boolean" ? activeRaw : !p.active;
  await prisma.premiumProduct.update({ where: { id }, data: { active } });
  await activityAudit(admin, "activity.product.toggle", "premium_product", id,
    `${active ? "Mở bán" : "Tắt bán"} sản phẩm "${p.name}" qua Mini App.`);
  return { ok: true, data: { id, active } };
}

/** Tạo/sửa gói của sản phẩm PREMIUM TAY — mirror adminSaveVariant:
 *  giá nhập theo VNĐ qua parseVnd (lưu VNĐ nguyên), AUTO_STOCK ép
 *  stockQty=null + outOfStock=false (kho theo dòng PremiumStock). */
export async function saveActivityVariant(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ id: number }>> {
  const id = intOrNull(input.id) ?? 0;
  const productId = intOrNull(input.productId);
  if (!productId) return err("Thiếu id sản phẩm.");
  const product = await prisma.premiumProduct.findUnique({
    where: { id: productId },
    select: { fulfillment: true, providerId: true, name: true },
  });
  if (!product) return err("Không tìm thấy sản phẩm.");
  if (product.providerId !== null) return err("Gói của sản phẩm có nguồn không sửa ở khu Premium — chỉ bật/tắt được.");
  if (isOrphanApiProduct(product)) return err("Sản phẩm này là dữ liệu mồ côi của nguồn đã gỡ (không còn nhà cung cấp) — không thuộc khu Premium tay.");
  if (id) {
    const v = await prisma.premiumVariant.findUnique({ where: { id }, select: { productId: true } });
    if (!v || v.productId !== productId) return err("Không tìm thấy gói thuộc sản phẩm này.");
  }
  const name = String(input.name ?? "").trim().slice(0, 100);
  if (!name) return err("Thiếu tên gói.");
  // Giá: ưu tiên priceVnd (số nguyên VNĐ) nếu gửi; không thì parse
  // chuỗi VNĐ "15.080" bằng parseVnd — tiền lõi là VNĐ nguyên (GĐ3).
  const price = input.priceVnd !== undefined && input.priceVnd !== null && input.priceVnd !== ""
    ? intOrNull(input.priceVnd)
    : parseVnd(input.price);
  if (!price || price <= 0) return err("Giá gói chưa hợp lệ (phải lớn hơn 0).");
  // Giá vốn: KHÔNG còn ô nhập ở mọi bề mặt quản trị (lệnh Tín
  // 2026-11-28 "Bỏ giá vốn đi"). Payload còn gửi cost/costVnd thì vẫn
  // ghi như cũ; THIẾU cost thì: tạo mới -> mặc định 0 của schema, sửa
  // -> GIỮ NGUYÊN giá trị đã lưu (dữ liệu lịch sử nằm inert trong DB,
  // không viết lại, không ép nhập).
  const costProvided =
    (input.costVnd !== undefined && input.costVnd !== null && input.costVnd !== "") ||
    (input.cost !== undefined && input.cost !== null && input.cost !== "");
  const cost = input.costVnd !== undefined && input.costVnd !== null && input.costVnd !== ""
    ? (intOrNull(input.costVnd) ?? 0)
    : parseVnd(input.cost);
  const isAutoStock = product.fulfillment === "AUTO_STOCK";
  const deliveryRaw = String(input.deliveryType ?? "");
  const stockQtyParsed = input.stockQty === undefined || input.stockQty === null || input.stockQty === ""
    ? null
    : intOrNull(input.stockQty);
  const data: any = {
    productId,
    name,
    price,
    ...(costProvided ? { cost } : {}),
    warrantyDays: Math.max(0, intOrNull(input.warrantyDays) ?? 0),
    deliveryType: deliveryRaw === "FAST" || deliveryRaw === "SLOW" ? deliveryRaw : null,
    ...(input.detail !== undefined ? { detail: strOrNull(input.detail)?.slice(0, 20000) ?? null } : {}),
    ...(input.nameEn !== undefined ? { nameEn: strOrNull(input.nameEn, 100) } : {}),
    ...(input.detailEn !== undefined ? { detailEn: strOrNull(input.detailEn)?.slice(0, 20000) ?? null } : {}),
    outOfStock: !isAutoStock && input.outOfStock === true,
    stockQty: isAutoStock ? null : (stockQtyParsed != null && stockQtyParsed >= 0 ? stockQtyParsed : null),
    active: input.active !== false,
    sort: intOrNull(input.sort) ?? 0,
  };
  const row = id
    ? await prisma.premiumVariant.update({ where: { id }, data })
    : await prisma.premiumVariant.create({ data });
  await activityAudit(admin, "activity.variant.save", "premium_variant", row.id,
    `${id ? "Sửa" : "Tạo"} gói "${name}" cho sản phẩm "${product.name}" qua Mini App (giá ${price}đ).`);
  return { ok: true, data: { id: row.id } };
}

/** Bật/tắt gói (cả 2 khu — trang trí chỉ thao tác này + override). */
export async function toggleActivityVariant(
  admin: ActivityAdmin,
  idRaw: unknown,
  activeRaw: unknown,
): Promise<ActResult<{ id: number; active: boolean }>> {
  const id = intOrNull(idRaw);
  if (!id) return err("Thiếu id gói.");
  const v = await prisma.premiumVariant.findUnique({
    where: { id },
    select: { active: true, name: true, product: { select: { name: true } } },
  });
  if (!v) return err("Không tìm thấy gói.");
  const active = typeof activeRaw === "boolean" ? activeRaw : !v.active;
  await prisma.premiumVariant.update({ where: { id }, data: { active } });
  await activityAudit(admin, "activity.variant.toggle", "premium_variant", id,
    `${active ? "Mở bán" : "Tắt bán"} gói "${v.name}" (sản phẩm "${v.product.name}") qua Mini App.`);
  return { ok: true, data: { id, active } };
}

/** XOÁ HẲN một GÓI của sản phẩm TAY (Tín lệnh 2026-11-28: quản lý
 *  sản phẩm phải đầy đủ — trước đây chỉ có tạo/sửa/bật-tắt).
 *  RÀO CHẮN (nhiều lớp, fail-closed):
 *  - Gói của sản phẩm CÓ NGUỒN: chặn — đồng bộ khớp gói theo
 *    (productId, providerGroup, providerItemId) nên xoá cứng sẽ bị
 *    TẠO LẠI, tắt đi cũng bị sync BẬT LẠI (upsertSubsavrItem đặt
 *    active=true); muốn ngừng bán phải xử ở cấp sản phẩm (xoá sản
 *    phẩm đồng bộ = tắt + tắt đồng bộ).
 *  - Gói ĐÃ CÓ ĐƠN (PremiumOrder.variantId): chặn — "Gói đã có đơn,
 *    chỉ tắt được", giữ lịch sử đơn nguyên vẹn (FK Restrict ở DB là
 *    lớp cuối).
 *  Qua rào: xoá dòng kho của gói + xoá gói trong MỘT transaction;
 *  audit kèm tên + giá tại thời điểm xoá. */
export async function deleteActivityVariant(
  admin: ActivityAdmin,
  idRaw: unknown,
): Promise<ActResult<{ id: number }>> {
  const id = intOrNull(idRaw);
  if (!id) return err("Thiếu id gói.");
  const v = await prisma.premiumVariant.findUnique({
    where: { id },
    select: {
      name: true, price: true,
      product: { select: { id: true, name: true, providerId: true, fulfillment: true } },
    },
  });
  if (!v) return err("Không tìm thấy gói.");
  if (v.product.providerId !== null) {
    return err("Gói này do nguồn đồng bộ quản lý — xoá/tắt ở đây sẽ bị đồng bộ tạo/bật lại. Muốn ngừng bán, hãy Xoá sản phẩm (tắt + tắt đồng bộ) ở cuối trang chi tiết sản phẩm.");
  }
  if (isOrphanApiProduct(v.product)) return err("Sản phẩm này là dữ liệu mồ côi của nguồn đã gỡ (không còn nhà cung cấp) — không thuộc khu Premium tay.");
  const orderCount = await prisma.premiumOrder.count({ where: { variantId: id } });
  if (orderCount > 0) return err(`Gói đã có đơn, chỉ tắt được — gói "${v.name}" đang gắn với ${orderCount} đơn hàng, xoá sẽ vỡ lịch sử đơn.`);
  try {
    await prisma.$transaction(async (tx) => {
      await tx.premiumStock.deleteMany({ where: { variantId: id } });
      await tx.premiumVariant.delete({ where: { id } });
    });
  } catch (e: any) {
    if (e?.code === "P2025") return err("Không tìm thấy gói.");
    if (e?.code === "P2003") return err("Gói đang được tham chiếu ở nơi khác — chỉ tắt được, không xoá hẳn.");
    throw e;
  }
  await activityAudit(admin, "activity.variant.delete", "premium_variant", id,
    `Xoá hẳn gói "${v.name}" (giá ${v.price}đ) của sản phẩm "${v.product.name}" qua Mini App.`);
  return { ok: true, data: { id } };
}

/** XOÁ SẢN PHẨM (Tín lệnh 2026-11-28) — hai chế độ theo bản chất:
 *  - Sản phẩm TAY (providerId NULL): XOÁ CỨNG sản phẩm + toàn bộ gói
 *    (+ dòng kho của các gói) trong MỘT transaction. Rào chắn: sản
 *    phẩm đã có BẤT KỲ đơn hàng nào (qua mọi gói của nó) hoặc gói
 *    đã có đơn → CHẶN, hướng sang Tắt bán để
 *    giữ lịch sử.
 *  - Sản phẩm ĐỒNG BỘ (có nguồn): xoá cứng KHÔNG bền — đồng bộ khớp
 *    theo (providerId, providerProductId), không thấy dòng là TẠO
 *    LẠI ngay lần sync sau (upsertSubsavrItem). Chế độ an toàn:
 *    "xoá" = tắt bán sản phẩm + tắt mọi gói + đặt syncEnabled=false
 *    (syncSubsavrCatalog bỏ qua hẳn sản phẩm syncEnabled=false —
 *    cả upsert lẫn quét tắt gói cũ) → sản phẩm không tự quay lại.
 *    Trả mode="sync-detached" để UI giải thích đúng cho admin. */
export async function deleteActivityProduct(
  admin: ActivityAdmin,
  idRaw: unknown,
): Promise<ActResult<{ id: number; mode: "hard" | "sync-detached"; variantCount: number }>> {
  const id = intOrNull(idRaw);
  if (!id) return err("Thiếu id sản phẩm.");
  const p = await prisma.premiumProduct.findUnique({
    where: { id },
    select: { name: true, slug: true, providerId: true, fulfillment: true, variants: { select: { id: true } } },
  });
  if (!p) return err("Không tìm thấy sản phẩm.");
  if (isOrphanApiProduct(p)) return err("Sản phẩm này là dữ liệu mồ côi của nguồn đã gỡ (không còn nhà cung cấp) — không thuộc khu Premium tay.");
  const variantIds = p.variants.map((v) => v.id);

  if (p.providerId !== null) {
    await prisma.$transaction(async (tx) => {
      await tx.premiumVariant.updateMany({ where: { productId: id }, data: { active: false } });
      await tx.premiumProduct.update({ where: { id }, data: { active: false, syncEnabled: false } });
    });
    await activityAudit(admin, "activity.product.delete", "premium_product", id,
      `Xoá sản phẩm ĐỒNG BỘ "${p.name}" (slug ${p.slug}) qua Mini App — chế độ an toàn: tắt bán + tắt ${variantIds.length} gói + tắt đồng bộ (syncEnabled=false) để nguồn không tạo lại.`);
    return { ok: true, data: { id, mode: "sync-detached", variantCount: variantIds.length } };
  }

  const orderCount = await prisma.premiumOrder.count({ where: { variant: { productId: id } } });
  if (orderCount > 0) return err(`Sản phẩm đã có đơn hàng (${orderCount} đơn) — không xoá được. Hãy Tắt bán sản phẩm để giữ lịch sử đơn.`);
  try {
    await prisma.$transaction(async (tx) => {
      if (variantIds.length) await tx.premiumStock.deleteMany({ where: { variantId: { in: variantIds } } });
      await tx.premiumVariant.deleteMany({ where: { productId: id } });
      await tx.premiumProduct.delete({ where: { id } });
    });
  } catch (e: any) {
    if (e?.code === "P2025") return err("Không tìm thấy sản phẩm.");
    if (e?.code === "P2003") return err("Sản phẩm đang được tham chiếu ở nơi khác — chỉ tắt bán được, không xoá hẳn.");
    throw e;
  }
  await activityAudit(admin, "activity.product.delete", "premium_product", id,
    `Xoá hẳn sản phẩm tay "${p.name}" (slug ${p.slug}) + ${variantIds.length} gói qua Mini App.`);
  return { ok: true, data: { id, mode: "hard", variantCount: variantIds.length } };
}

/** NHÂN BẢN SẢN PHẨM TAY (kèm toàn bộ gói) — bản sao ở trạng thái
 *  TẮT BÁN để admin kiểm tra rồi mới mở; slug tự thêm hậu tố "-copy"
 *  (trùng thì "-copy-2", "-copy-3"…); KHÔNG chép dòng kho (nội dung
 *  kho là tài sản giao thật, không nhân đôi). Chỉ sản phẩm tay —
 *  sản phẩm nguồn do đồng bộ quản lý. */
export async function duplicateActivityProduct(
  admin: ActivityAdmin,
  idRaw: unknown,
): Promise<ActResult<{ id: number; slug: string }>> {
  const id = intOrNull(idRaw);
  if (!id) return err("Thiếu id sản phẩm.");
  const p = await prisma.premiumProduct.findUnique({
    where: { id },
    include: { variants: { orderBy: [{ sort: "asc" }, { id: "asc" }] } },
  });
  if (!p) return err("Không tìm thấy sản phẩm.");
  if (p.providerId !== null) return err("Sản phẩm có nguồn do đồng bộ quản lý — không nhân bản ở đây.");
  if (isOrphanApiProduct(p)) return err("Sản phẩm này là dữ liệu mồ côi của nguồn đã gỡ (không còn nhà cung cấp) — không thuộc khu Premium tay.");
  let slug = `${p.slug}-copy`.slice(0, 150);
  for (let n = 2; await prisma.premiumProduct.findFirst({ where: { slug }, select: { id: true } }); n++) {
    slug = `${p.slug}-copy-${n}`.slice(0, 150);
  }
  const name = `${p.name} (bản sao)`.slice(0, 150);
  const row = await prisma.$transaction(async (tx) => {
    const np = await tx.premiumProduct.create({
      data: {
        categoryId: p.categoryId, name, slug,
        tagline: p.tagline, description: p.description, color: p.color,
        fulfillment: p.fulfillment, providerId: null, providerProductId: null,
        buyNote: p.buyNote, imageUrl: p.imageUrl, logoUrl: p.logoUrl, images: p.images,
        usageGuide: p.usageGuide, warrantyInfo: p.warrantyInfo,
        buyNoteEn: p.buyNoteEn, warrantyInfoEn: p.warrantyInfoEn, usageGuideEn: p.usageGuideEn,
        nameEn: p.nameEn, taglineEn: p.taglineEn, descriptionEn: p.descriptionEn,
        metaTitle: p.metaTitle, metaDescription: p.metaDescription,
        active: false, sort: p.sort,
      },
    });
    for (const v of p.variants) {
      await tx.premiumVariant.create({
        data: {
          productId: np.id, name: v.name, price: v.price, cost: v.cost,
          warrantyDays: v.warrantyDays, deliveryType: v.deliveryType,
          outOfStock: v.outOfStock, stockQty: v.stockQty,
          detail: v.detail, nameEn: v.nameEn, detailEn: v.detailEn,
          active: v.active, sort: v.sort,
        },
      });
    }
    return np;
  });
  await activityAudit(admin, "activity.product.duplicate", "premium_product", row.id,
    `Nhân bản sản phẩm "${p.name}" → "${name}" (slug ${slug}, ${p.variants.length} gói, đang TẮT bán) qua Mini App.`);
  return { ok: true, data: { id: row.id, slug } };
}

/** NHÂN BẢN MỘT GÓI của sản phẩm tay — bản sao TẮT BÁN (tránh mở
 *  bán trùng gói khi chưa kiểm), tên thêm "(bản sao)"; không chép
 *  dòng kho. */
export async function duplicateActivityVariant(
  admin: ActivityAdmin,
  idRaw: unknown,
): Promise<ActResult<{ id: number }>> {
  const id = intOrNull(idRaw);
  if (!id) return err("Thiếu id gói.");
  const v = await prisma.premiumVariant.findUnique({
    where: { id },
    include: { product: { select: { name: true, providerId: true, fulfillment: true } } },
  });
  if (!v) return err("Không tìm thấy gói.");
  if (v.product.providerId !== null) return err("Gói của sản phẩm có nguồn do đồng bộ quản lý — không nhân bản ở đây.");
  if (isOrphanApiProduct(v.product)) return err("Sản phẩm này là dữ liệu mồ côi của nguồn đã gỡ (không còn nhà cung cấp) — không thuộc khu Premium tay.");
  const row = await prisma.premiumVariant.create({
    data: {
      productId: v.productId, name: `${v.name} (bản sao)`.slice(0, 100),
      price: v.price, cost: v.cost, warrantyDays: v.warrantyDays,
      deliveryType: v.deliveryType, outOfStock: v.outOfStock, stockQty: v.stockQty,
      detail: v.detail, nameEn: v.nameEn, detailEn: v.detailEn,
      active: false, sort: v.sort,
    },
  });
  await activityAudit(admin, "activity.variant.duplicate", "premium_variant", row.id,
    `Nhân bản gói "${v.name}" (sản phẩm "${v.product.name}") → gói #${row.id} (đang TẮT bán) qua Mini App.`);
  return { ok: true, data: { id: row.id } };
}

/** Nhập kho AUTO_STOCK: dán nhiều dòng, mỗi dòng 1 mục — khử trùng
 *  ĐÚNG như adminImportStock (trùng trong lô + trùng mọi dòng đã có
 *  ở mọi trạng thái theo payload/hash + unique DB skipDuplicates). */
export async function importActivityStock(
  admin: ActivityAdmin,
  variantIdRaw: unknown,
  bulkRaw: unknown,
): Promise<ActResult<{ created: number; skipped: number }>> {
  const variantId = intOrNull(variantIdRaw);
  if (!variantId) return err("Thiếu id gói.");
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: variantId },
    select: { id: true, name: true, product: { select: { fulfillment: true, name: true } } },
  });
  if (!variant) return err("Không tìm thấy gói.");
  if (variant.product.fulfillment !== "AUTO_STOCK") {
    return err("Gói này không thuộc sản phẩm kho AUTO_STOCK nên không nhập dòng kho được.");
  }
  const rawItems = String(bulkRaw ?? "").split(/\n+/).map((x) => x.trim()).filter(Boolean);
  if (!rawItems.length) return err("Chưa nhập dòng kho nào.");
  if (rawItems.length > 1000) return err("Mỗi lần nhập tối đa 1000 dòng kho.");
  const hashOf = (x: string) => createHash("sha256").update(x).digest("hex");
  const items = Array.from(new Set(rawItems));
  const existing = await prisma.premiumStock.findMany({
    where: { variantId, OR: [{ payload: { in: items } }, { payloadHash: { in: items.map(hashOf) } }] },
    select: { payload: true, payloadHash: true },
  });
  const dupPayloads = new Set(existing.map((x) => x.payload));
  const dupHashes = new Set(existing.map((x) => x.payloadHash).filter(Boolean));
  const fresh = items.filter((x) => !dupPayloads.has(x) && !dupHashes.has(hashOf(x)));
  let created = 0;
  if (fresh.length) {
    const r = await prisma.premiumStock.createMany({
      data: fresh.map((payload) => ({ variantId, payload, payloadHash: hashOf(payload) })),
      skipDuplicates: true,
    });
    created = r.count;
  }
  const skipped = rawItems.length - created;
  await activityAudit(admin, "activity.stock.import", "premium_variant", variantId,
    `Nhập kho gói "${variant.name}" (sản phẩm "${variant.product.name}") qua Mini App: thêm ${created}, bỏ qua ${skipped} dòng trùng.`);
  return { ok: true, data: { created, skipped } };
}

/** Sửa tên/mô tả sản phẩm TRANG TRÍ (có nguồn): ghi thẳng vào cột
 *  name/description + GỘP khoá "name"/"description" vào
 *  providerOverride để các đợt đồng bộ tôn trọng (đồng bộ nguồn đời đầu đã
 *  sửa để bỏ qua name khi override chứa "name"; description đồng bộ
 *  nguồn decor đời đầu không ghi đè). Giá KHÔNG sửa ở đây — chưa có cơ chế
 *  override giá cho sản phẩm nguồn. */
export async function saveActivityDecorOverride(
  admin: ActivityAdmin,
  productIdRaw: unknown,
  input: Record<string, unknown>,
): Promise<ActResult<{ id: number; overrideKeys: string[] }>> {
  const id = intOrNull(productIdRaw);
  if (!id) return err("Thiếu id sản phẩm.");
  const p = await prisma.premiumProduct.findUnique({
    where: { id },
    select: { id: true, name: true, providerId: true, providerOverride: true },
  });
  if (!p) return err("Không tìm thấy sản phẩm.");
  if (p.providerId === null) return err("Sản phẩm tay sửa đầy đủ ở mục Premium, không qua override.");
  const data: any = {};
  const keys: string[] = [];
  if (input.name !== undefined) {
    const name = String(input.name ?? "").trim().slice(0, 150);
    if (!name) return err("Tên sản phẩm không được để trống.");
    data.name = name;
    keys.push("name");
  }
  if (input.description !== undefined) {
    data.description = strOrNull(input.description);
    keys.push("description");
  }
  if (!keys.length) return err("Chưa có thay đổi nào (cần tên hoặc mô tả).");
  data.providerOverride = mergeProviderOverrideKeys(p.providerOverride, keys);
  await prisma.premiumProduct.update({ where: { id }, data });
  await activityAudit(admin, "activity.decor.override", "premium_product", id,
    `Sửa ${keys.join(" + ")} sản phẩm nguồn "${p.name}" qua Mini App (override: ${keys.join(", ")}).`);
  return { ok: true, data: { id, overrideKeys: providerOverrideKeys(data.providerOverride) } };
}

/* ---------------- Đơn hàng ---------------- */

const ORDER_STATUSES = [
  "PENDING", "PAID", "DELIVERED", "COMPLETED", "WARRANTY",
  "AWAITING_PAYMENT", "CANCELED", "REFUNDED",
];

export async function listActivityOrders(opts: {
  status?: string;
  source?: string;
  q?: string;
  page: number;
  pageSize: number;
}) {
  const status = opts.status && ORDER_STATUSES.includes(opts.status) ? opts.status : "";
  const source = opts.source && ["WEB", "DISCORD", "TELEGRAM"].includes(opts.source) ? opts.source : "";
  const where: any = {
    ...(status ? { status } : {}),
    ...(source ? { source } : {}),
    ...(opts.q ? { code: { contains: opts.q.trim(), mode: "insensitive" } } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.premiumOrder.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      include: {
        user: { select: { username: true, fullName: true } },
        variant: { select: { name: true, product: { select: { name: true, fulfillment: true } } } },
      },
    }),
    prisma.premiumOrder.count({ where }),
  ]);
  return {
    total,
    page: opts.page,
    pages: Math.max(1, Math.ceil(total / opts.pageSize)),
    rows: rows.map((o) => ({
      id: o.id, code: o.code, status: o.status, source: o.source, total: o.total,
      quantity: o.quantity, createdAt: o.createdAt,
      productName: o.variant.product.name, variantName: o.variant.name,
      fulfillment: o.variant.product.fulfillment,
      customer: o.discordName || o.user.fullName || o.user.username,
      discordUserId: o.discordUserId,
    })),
  };
}

export async function getActivityOrderByCode(code: string) {
  const o = await prisma.premiumOrder.findUnique({
    where: { code: code.trim() },
    include: {
      user: { select: { username: true, fullName: true, email: true } },
      variant: {
        select: {
          name: true, price: true,
          product: { select: { id: true, name: true, fulfillment: true, providerId: true } },
        },
      },
    },
  });
  if (!o) return null;
  return {
    id: o.id, code: o.code, status: o.status, source: o.source, total: o.total, cost: o.cost,
    quantity: o.quantity, createdAt: o.createdAt, updatedAt: o.updatedAt,
    productId: o.variant.product.id, productName: o.variant.product.name,
    variantName: o.variant.name, variantPrice: o.variant.price,
    fulfillment: o.variant.product.fulfillment,
    buyerInfo: o.buyerInfo, deliveryData: o.deliveryData, adminNote: o.adminNote,
    // Phase I: cờ chờ đối soát tiền (tiền về cổng không được chọn /
    // sai số tiền ở cổng đã chọn) — hiện thẻ cảnh báo ở chi tiết đơn.
    payManualReview: (() => {
      try { return String(JSON.parse(o.discordMeta || "{}").payManualReview || "") || null; } catch { return null; }
    })(),
    promoCode: o.promoCode, promoDiscount: o.promoDiscount, passDiscount: o.passDiscount,
    customer: o.discordName || o.user.fullName || o.user.username,
    username: o.user.username, email: o.user.email,
    discordUserId: o.discordUserId, discordName: o.discordName,
    manual: o.variant.product.fulfillment !== "AUTO_STOCK",
  };
}

/** Nạp + kiểm phạm vi đơn giao tay: đơn MANUAL/API giao tay ở đây;
 *  đơn AUTO_STOCK (di sản giao bằng kho) không giao tay tại đây. */
async function loadActivityManualOrder(orderId: number) {
  if (!Number.isInteger(orderId) || orderId <= 0) return { ok: false as const, error: "Mã đơn không hợp lệ." };
  const order = await prisma.premiumOrder.findUnique({
    where: { id: orderId },
    select: {
      id: true, code: true, status: true, deliveryData: true,
      variant: { select: { product: { select: { fulfillment: true } } } },
    },
  });
  if (!order) return { ok: false as const, error: "Không tìm thấy đơn." };
  if (order.variant.product.fulfillment === "AUTO_STOCK") {
    return { ok: false as const, error: "Đơn này giao bằng kho (AUTO_STOCK) — không giao tay tại đây." };
  }
  return { ok: true as const, order };
}

export const ACTIVITY_DELIVERABLE_STATUSES = ["PAID"] as const;

/** Giao hàng thủ công: PAID + nội dung bắt buộc → DELIVERED
 *  qua lõi dùng chung updatePremiumOrderManual. */
export async function deliverActivityOrder(
  admin: ActivityAdmin,
  orderIdRaw: unknown,
  rawContent: unknown,
): Promise<ActResult<{ code: string; prevStatus: string; status: string }>> {
  const orderId = intOrNull(orderIdRaw);
  if (!orderId) return err("Mã đơn không hợp lệ.");
  const loaded = await loadActivityManualOrder(orderId);
  if (!loaded.ok) return err(loaded.error);
  const { order } = loaded;
  if (!(ACTIVITY_DELIVERABLE_STATUSES as readonly string[]).includes(order.status)) {
    return err("Chỉ giao được đơn đang chờ giao (Đã thanh toán).");
  }
  const content = validateDeliveryContent(rawContent);
  if (!content.ok) return err(content.error);
  const upd = await updatePremiumOrderManual({ orderId: order.id, status: "DELIVERED", deliveryData: content.value });
  if (!upd.ok) return err(failReasonText(upd.reason));
  await activityAudit(admin, "activity.order.deliver", "premium_order", order.id,
    `Giao tay đơn ${order.code} qua Mini App: ${upd.prevStatus} → DELIVERED, nội dung giao ${content.value.length} ký tự.`);
  return { ok: true, data: { code: order.code, prevStatus: upd.prevStatus, status: upd.status } };
}

/** Đổi trạng thái đơn thủ công: whitelist dùng chung (KHÔNG gồm
 *  REFUNDED/CANCELED — huỷ/hoàn giữ ở Admin Shop). Sang
 *  DELIVERED/COMPLETED bắt buộc có nội dung giao (gửi kèm hoặc đã
 *  có sẵn trên đơn). */
export async function changeActivityOrderStatus(
  admin: ActivityAdmin,
  orderIdRaw: unknown,
  targetStatusRaw: unknown,
  opts?: { deliveryData?: unknown; adminNote?: unknown },
): Promise<ActResult<{ code: string; prevStatus: string; status: string }>> {
  const orderId = intOrNull(orderIdRaw);
  if (!orderId) return err("Mã đơn không hợp lệ.");
  const loaded = await loadActivityManualOrder(orderId);
  if (!loaded.ok) return err(loaded.error);
  const { order } = loaded;
  const target = String(targetStatusRaw ?? "").trim().toUpperCase();
  if (!(PREMIUM_ORDER_MANUAL_STATUSES as readonly string[]).includes(target)) {
    return err("Trạng thái đích không hợp lệ. Muốn huỷ/hoàn tiền hãy xử lý ở Admin Shop.");
  }
  if (target === order.status) return err("Đơn đang ở trạng thái này rồi.");
  let deliveryData: string | undefined;
  if (opts?.deliveryData !== undefined && String(opts.deliveryData ?? "").trim()) {
    const c = validateDeliveryContent(opts.deliveryData);
    if (!c.ok) return err(c.error);
    deliveryData = c.value;
  }
  if ((target === "DELIVERED" || target === "COMPLETED") && !deliveryData && !order.deliveryData) {
    return err("Muốn chuyển sang Đã giao/Hoàn thành phải có nội dung giao.");
  }
  const adminNote = opts?.adminNote !== undefined && String(opts.adminNote ?? "").trim()
    ? String(opts.adminNote).trim().slice(0, MAX_NOTE_CHARS)
    : undefined;
  const upd = await updatePremiumOrderManual({
    orderId: order.id,
    status: target,
    ...(deliveryData !== undefined ? { deliveryData } : {}),
    ...(adminNote !== undefined ? { adminNote } : {}),
  });
  if (!upd.ok) return err(failReasonText(upd.reason));
  await activityAudit(admin, "activity.order.status", "premium_order", order.id,
    `Đổi trạng thái đơn ${order.code} qua Mini App: ${upd.prevStatus} → ${upd.status}.`);
  return { ok: true, data: { code: order.code, prevStatus: upd.prevStatus, status: upd.status } };
}

/* ---------------- Thống kê ---------------- */

const REVENUE_STATUSES = ["DELIVERED", "COMPLETED"] as const;

export async function getActivityStats() {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start7d = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
  const [ordersToday, revenueToday, orders7d, revenue7d, discordCustomers, premiumActive, decorActive, pendingManual] =
    await Promise.all([
      prisma.premiumOrder.count({ where: { createdAt: { gte: startToday } } }),
      prisma.premiumOrder.aggregate({
        where: { status: { in: [...REVENUE_STATUSES] }, createdAt: { gte: startToday } },
        _sum: { total: true },
      }),
      prisma.premiumOrder.count({ where: { createdAt: { gte: start7d } } }),
      prisma.premiumOrder.aggregate({
        where: { status: { in: [...REVENUE_STATUSES] }, createdAt: { gte: start7d } },
        _sum: { total: true },
      }),
      prisma.user.count({ where: { username: { startsWith: "dc_" } } }),
      prisma.premiumProduct.count({ where: { ...productScopeWhere("premium"), active: true } }),
      prisma.premiumProduct.count({ where: { providerId: { not: null }, active: true } }),
      prisma.premiumOrder.count({
        where: {
          status: { in: ["PAID"] },
          variant: { product: { fulfillment: { in: ["MANUAL", "API"] } } },
        },
      }),
    ]);
  return {
    ordersToday,
    revenueToday: revenueToday._sum.total ?? 0,
    orders7d,
    revenue7d: revenue7d._sum.total ?? 0,
    discordCustomers,
    premiumActive,
    decorActive,
    pendingManual,
  };
}

/* =============== Phase B1 — KHU CẤU HÌNH (CHỈ SUPER-ADMIN) ===============
 * Quyền truy cập + vận hành bot + cổng thanh toán kênh Discord.
 * Tầng quyền cứng: route dùng requireActivitySuper (403 cho admin
 * phụ), và MỌI hàm ghi ở đây kiểm LẠI admin.isSuper trong lib —
 * gọi thẳng lib bằng admin phụ cũng bị từ chối. Audit qua
 * activityAudit → role ACTIVITY_SUPER. Mọi khoá settings đều là
 * khoá HIỆN HÀNH của dashboard (discord_dash_admins, discord_bot_*,
 * discord_ch_*, discord_pay_*) — không chế khoá mới, trừ bộ
 * discord_boltcoin_* đã thêm vào DEFAULT_SETTINGS (chỉ cấu hình,
 * luồng tiền ở Phase C). Secret KHÔNG BAO GIỜ trả về client: GET
 * chỉ trả cờ đã-điền/chưa + giá trị không nhạy cảm. */

const DISCORD_ID_RE = /^\d{5,25}$/;

function requireSuper(admin: ActivityAdmin): { ok: false; error: string } | null {
  return admin.isSuper ? null : { ok: false, error: "Khu cấu hình chỉ dành cho super-admin." };
}

/* ---------------- B1.1 Quyền truy cập (allowlist) ---------------- */

/** Chuẩn hoá + validate một Discord ID cho allowlist — ĐÚNG quy tắc
 *  addDashAdmin trong lib/discord-dash: bỏ ký tự không phải số, còn
 *  lại phải là số 5–25 ký tự. Hàm thuần để test. */
export function normalizeDashAdminId(raw: unknown): { ok: true; id: string } | { ok: false; error: string } {
  const id = String(raw ?? "").replace(/\D/g, "");
  if (!DISCORD_ID_RE.test(id)) return { ok: false, error: "ID Discord chưa đúng định dạng số." };
  return { ok: true, id };
}

/** Danh sách allowlist cho UI cấu hình: dòng super cố định (không
 *  xoá được) + các admin phụ từ setting discord_dash_admins. */
export async function listActivityAccess() {
  const s = await getSettings();
  const entries = parseDashAdmins(s.discord_dash_admins);
  const superEntry = entries.find((a) => a.id === DASH_SUPER_ADMIN_ID);
  return {
    super: {
      discordId: DASH_SUPER_ADMIN_ID,
      addedBy: superEntry?.addedBy ?? "system",
      addedAt: superEntry?.addedAt ?? "",
      lastLoginAt: superEntry?.lastLoginAt ?? null,
    },
    admins: entries
      .filter((a) => a.id !== DASH_SUPER_ADMIN_ID)
      .map((a) => ({ discordId: a.id, addedBy: a.addedBy, addedAt: a.addedAt, lastLoginAt: a.lastLoginAt })),
  };
}

/** Thêm Discord ID vào allowlist — mirror addDashAdmin (cùng setting
 *  discord_dash_admins, cùng quy tắc: ID số 5–25, không thêm super,
 *  không trùng) nhưng actor là phiên Activity + audit ACTIVITY_SUPER
 *  và thêm lớp kiểm isSuper ngay trong lib. */
export async function addActivityAccessAdmin(
  admin: ActivityAdmin,
  rawId: unknown,
): Promise<ActResult<{ id: string }>> {
  const sup = requireSuper(admin);
  if (sup) return sup;
  const norm = normalizeDashAdminId(rawId);
  if (!norm.ok) return err(norm.error);
  const { id } = norm;
  if (id === DASH_SUPER_ADMIN_ID) return err("Đây là super-admin cố định — đã luôn có quyền, không cần thêm.");
  const s = await getSettings();
  const admins = parseDashAdmins(s.discord_dash_admins);
  if (admins.some((a) => a.id === id)) return err("ID này đã có trong danh sách quản lý.");
  admins.push({ id, addedBy: admin.discordId, addedAt: new Date().toISOString(), lastLoginAt: null });
  await setSetting("discord_dash_admins", JSON.stringify(admins));
  await activityAudit(admin, "activity.config.access.add", "discord_user", id,
    `Thêm Discord ID ${id} vào danh sách quản lý qua Mini App (khu Cấu hình).`);
  return { ok: true, data: { id } };
}

/** Xoá Discord ID khỏi allowlist — mirror removeDashAdmin: không
 *  xoá super cố định, không tự xoá chính mình, ID không có trong
 *  danh sách = lỗi. */
export async function removeActivityAccessAdmin(
  admin: ActivityAdmin,
  rawId: unknown,
): Promise<ActResult<{ id: string }>> {
  const sup = requireSuper(admin);
  if (sup) return sup;
  const id = String(rawId ?? "").replace(/\D/g, "");
  if (id === DASH_SUPER_ADMIN_ID) return err("Không thể xoá super-admin cố định.");
  if (id === admin.discordId) return err("Không thể tự xoá chính mình khỏi danh sách.");
  const s = await getSettings();
  const admins = parseDashAdmins(s.discord_dash_admins);
  const next = admins.filter((a) => a.id !== id);
  if (next.length === admins.length) return err("ID này không có trong danh sách.");
  await setSetting("discord_dash_admins", JSON.stringify(next));
  await activityAudit(admin, "activity.config.access.remove", "discord_user", id,
    `Xoá Discord ID ${id} khỏi danh sách quản lý qua Mini App (khu Cấu hình).`);
  return { ok: true, data: { id } };
}

/** Khoá SePay cổng Discord KHÔNG bí mật (dashboard gateway đang
 *  quản): sửa được, GET trả giá trị thật. */
export const DISCORD_SEPAY_PLAIN_KEYS = [
  "discord_pay_bank_name", "discord_pay_bank_account", "discord_pay_bank_holder",
  "discord_pay_bank_qr", "discord_pay_notify_channel",
] as const;
/** Khoá bí mật: chỉ ghi khi có giá trị mới, GET chỉ trả cờ đã-điền. */
export const DISCORD_PAY_SECRET_KEYS = ["discord_pay_secret", "discord_pay_api_token"] as const;
export const DISCORD_BOLTCOIN_SECRET_KEYS = ["discord_boltcoin_api_key", "discord_boltcoin_webhook_secret"] as const;

export type PaymentsPlan =
  | { ok: true; writes: [string, string][]; secretsUpdated: string[] }
  | { ok: false; error: string };

/** Dựng kế hoạch ghi cấu hình cổng thanh toán — hàm THUẦN: whitelist
 *  cứng (khoá lạ = lỗi), secret để trống/thiếu = GIỮ NGUYÊN (không
 *  có khoá nào trong writes), kiểm tất cả trước khi ghi. Mirror
 *  các action lưu cổng trên dashboard: auth_type chỉ apikey|hmac,
 *  kênh thông báo là ID số hoặc trống, số tài khoản bỏ khoảng
 *  trắng tối đa 40 ký tự. */
export function planPaymentsWrites(input: Record<string, unknown>): PaymentsPlan {
  const allowed = new Set<string>([
    "discord_pay_enabled", "discord_pay_auth_type", "discord_pay_prefix",
    ...DISCORD_SEPAY_PLAIN_KEYS, ...DISCORD_PAY_SECRET_KEYS,
    "discord_boltcoin_enabled", "discord_boltcoin_api_url", "discord_boltcoin_network", "discord_boltcoin_networks",
    ...DISCORD_BOLTCOIN_SECRET_KEYS,
  ]);
  for (const k of Object.keys(input)) {
    if (!allowed.has(k)) return { ok: false, error: `Khoá cấu hình không được phép: ${k}` };
  }
  const writes: [string, string][] = [];
  const secretsUpdated: string[] = [];
  const boolKey = (k: string): string | null => {
    const v = input[k];
    if (v === undefined) return null;
    if (v === true || v === "1" || v === 1) return "1";
    if (v === false || v === "0" || v === 0) return "0";
    return "ERR";
  };
  for (const k of ["discord_pay_enabled", "discord_boltcoin_enabled"]) {
    const v = boolKey(k);
    if (v === "ERR") return { ok: false, error: `Công tắc ${k} phải là bật/tắt.` };
    if (v !== null) writes.push([k, v]);
  }
  if (input.discord_pay_auth_type !== undefined) {
    const v = String(input.discord_pay_auth_type);
    if (v !== "apikey" && v !== "hmac") return { ok: false, error: "Kiểu xác thực webhook SePay chỉ là apikey hoặc hmac." };
    writes.push(["discord_pay_auth_type", v]);
  }
  // Tiền tố MÃ NẠP riêng của cổng Discord: để trống = dùng tiền tố
  // chung (deposit_prefix) như hành vi cũ; có giá trị thì chỉ gồm
  // 1–10 ký tự chữ/số (đúng normalizeDepositPrefix ở tầng đọc, chặn
  // fail-closed ngay tại ghi để admin thấy lỗi thay vì âm thầm lùi
  // về "SMM").
  if (input.discord_pay_prefix !== undefined) {
    const v = String(input.discord_pay_prefix ?? "").trim().toUpperCase();
    if (v && !/^[A-Z0-9]{1,10}$/.test(v)) {
      return { ok: false, error: "Tiền tố mã nạp chỉ gồm 1–10 ký tự chữ hoặc số (không dấu, không khoảng trắng) — hoặc để trống để dùng tiền tố chung." };
    }
    writes.push(["discord_pay_prefix", v]);
  }
  for (const k of DISCORD_SEPAY_PLAIN_KEYS) {
    if (input[k] === undefined) continue;
    let v = String(input[k] ?? "").trim();
    if (k === "discord_pay_notify_channel" && v && !DISCORD_ID_RE.test(v)) {
      return { ok: false, error: "Kênh thông báo nạp phải là ID số Discord (hoặc để trống)." };
    }
    if (k === "discord_pay_bank_account") v = v.replace(/\s/g, "").slice(0, 40);
    else if (k === "discord_pay_bank_qr") v = v.slice(0, 500);
    else v = v.slice(0, 80);
    writes.push([k, v]);
  }
  // Mạng Boltcoin: khoá DANH SÁCH discord_boltcoin_networks (chọn nhiều
  // mạng, Tín lệnh 2026-11-28) được ưu tiên; khoá ĐƠN cũ
  // discord_boltcoin_network (Mini App đang gửi) vẫn nhận. Mỗi lần ghi
  // một trong hai khoá đều đồng bộ khoá còn lại (đơn = phần tử đầu
  // của danh sách) để mọi đường đọc cũ/mới luôn khớp nhau. Nhận cả
  // mảng (form web getAll / JSON) lẫn chuỗi phẩy ngăn cách.
  const normNetworks = (raw: unknown): string[] | "ERR" => {
    const parts = Array.isArray(raw) ? raw.map((x) => String(x)) : String(raw ?? "").split(",");
    const out: string[] = [];
    for (const p of parts) {
      const v = p.trim().toUpperCase();
      if (!v) continue;
      if (!(BOLTCOIN_NETWORKS as readonly string[]).includes(v)) return "ERR";
      if (!out.includes(v)) out.push(v);
    }
    return out;
  };
  if (input.discord_boltcoin_networks !== undefined) {
    const list = normNetworks(input.discord_boltcoin_networks);
    if (list === "ERR") {
      return { ok: false, error: `Mạng Boltcoin không hợp lệ (chọn trong: ${BOLTCOIN_NETWORKS.join(", ")}).` };
    }
    if (!list.length) {
      return { ok: false, error: "Boltcoin: chọn ít nhất một mạng — bật cổng mà không có mạng nào thì khách không thanh toán được." };
    }
    writes.push(["discord_boltcoin_networks", list.join(",")]);
    writes.push(["discord_boltcoin_network", list[0]]);
  } else if (input.discord_boltcoin_network !== undefined) {
    const v = String(input.discord_boltcoin_network ?? "").trim().toUpperCase();
    if (!(BOLTCOIN_NETWORKS as readonly string[]).includes(v)) {
      return { ok: false, error: `Mạng Boltcoin không hợp lệ (chọn một trong: ${BOLTCOIN_NETWORKS.join(", ")}).` };
    }
    writes.push(["discord_boltcoin_network", v]);
    writes.push(["discord_boltcoin_networks", v]);
  }
  if (input.discord_boltcoin_api_url !== undefined) {
    const v = String(input.discord_boltcoin_api_url ?? "").trim().replace(/\/+$/, "");
    if (v) {
      let u: URL;
      try { u = new URL(v); } catch { return { ok: false, error: "URL API Boltcoin không hợp lệ (để trống = dùng mặc định)." }; }
      if (u.protocol !== "https:" && u.protocol !== "http:") {
        return { ok: false, error: "URL API Boltcoin phải bắt đầu bằng http:// hoặc https://." };
      }
    }
    writes.push(["discord_boltcoin_api_url", v]);
  }
  for (const k of [...DISCORD_PAY_SECRET_KEYS, ...DISCORD_BOLTCOIN_SECRET_KEYS]) {
    if (input[k] === undefined) continue;
    const v = String(input[k] ?? "").trim();
    if (!v) continue; // để trống = giữ nguyên secret cũ
    writes.push([k, v]);
    secretsUpdated.push(k);
  }
  return { ok: true, writes, secretsUpdated };
}

/** Đọc cấu hình cổng thanh toán kênh Discord cho UI: giá trị
 *  không-nhạy-cảm trả thật; secret CHỈ trả cờ đã-điền/chưa — giá trị
 *  thô không rời server. */
export async function getActivityPaymentsConfig() {
  const s = await getSettings();
  return {
    sepay: {
      enabled: s.discord_pay_enabled === "1",
      authType: s.discord_pay_auth_type === "hmac" ? "hmac" : "apikey",
      // Tiền tố mã nạp: giá trị RIÊNG của cổng + giá trị hiệu lực
      // (riêng trống -> tiền tố chung) để UI hiện đúng khách sẽ thấy.
      prefix: s.discord_pay_prefix || "",
      effectivePrefix: sepayPrefixFor(s, "discord") ?? "",
      bankName: s.discord_pay_bank_name || "",
      bankAccount: s.discord_pay_bank_account || "",
      bankHolder: s.discord_pay_bank_holder || "",
      bankQr: s.discord_pay_bank_qr || "",
      notifyChannel: s.discord_pay_notify_channel || "",
      secretSet: !!s.discord_pay_secret,
      apiTokenSet: !!s.discord_pay_api_token,
    },
    boltcoin: {
      enabled: s.discord_boltcoin_enabled === "1",
      apiUrl: s.discord_boltcoin_api_url || "",
      effectiveApiUrl: (s.discord_boltcoin_api_url || BOLTCOIN_DEFAULT_API_URL).replace(/\/+$/, ""),
      defaultApiUrl: BOLTCOIN_DEFAULT_API_URL,
      // network = mạng mặc định (đầu danh sách đang bật) — giữ cho
      // các bề mặt cũ; enabledNetworks = toàn bộ danh sách đang bật.
      network: discordBoltcoinNetworks(s)[0],
      enabledNetworks: discordBoltcoinNetworks(s),
      networks: [...BOLTCOIN_NETWORKS],
      apiKeySet: !!s.discord_boltcoin_api_key,
      webhookSecretSet: !!s.discord_boltcoin_webhook_secret,
    },
  };
}

/** Lưu cấu hình cổng thanh toán (super): ghi qua planPaymentsWrites
 *  (secret qua setSetting → secret-box tự mã hoá vì khoá chứa
 *  secret/token/api_key). Audit chỉ ghi TÊN khoá secret đã đổi,
 *  không ghi giá trị. */
export async function saveActivityPaymentsConfig(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ written: string[]; secretsUpdated: string[] }>> {
  const sup = requireSuper(admin);
  if (sup) return sup;
  const plan = planPaymentsWrites(input);
  if (!plan.ok) return err(plan.error);
  for (const [k, v] of plan.writes) await setSetting(k, v);
  await activityAudit(admin, "activity.config.payments.save", "settings", null,
    `Lưu cấu hình cổng thanh toán Discord qua Mini App (khu Cấu hình): khoá thường [${plan.writes.filter(([k]) => !plan.secretsUpdated.includes(k)).map(([k]) => k).join(", ") || "—"}]; secret đã cập nhật [${plan.secretsUpdated.join(", ") || "không có"}].`);
  return { ok: true, data: { written: plan.writes.map(([k]) => k), secretsUpdated: plan.secretsUpdated } };
}

/* ---------------- Lịch sử thanh toán (CHỈ XEM) ---------------- */

/** Thanh toán qua cổng Discord (cùng phạm vi trang Thanh toán của
 *  dashboard: Deposit.providerData chứa "gw":"discord") + biến động
 *  ví gần nhất của tài khoản Discord (Transaction của user dc_*) +
 *  danh sách CHỜ ĐỐI SOÁT (Phase I: tiền về cổng không được chọn /
 *  phiếu nạp ví cũ / sai số tiền — không cộng ví, admin xử lý tay).
 *  Không có bất kỳ action ghi nào ở khu này. */
export async function getActivityPayments(page: number, pageSize: number) {
  const where: any = { providerData: { contains: '"gw":"discord"' } };
  const [deposits, depTotal, txns, reviewOrders, reviewSessions, reviewDeposits] = await Promise.all([
    prisma.deposit.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { username: true, fullName: true } } },
    }),
    prisma.deposit.count({ where }),
    prisma.transaction.findMany({
      where: { user: { username: { startsWith: "dc_" } } },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { user: { select: { username: true, fullName: true } } },
    }),
    prisma.premiumOrder.findMany({
      where: { source: "DISCORD", discordMeta: { contains: "payManualReview" } },
      orderBy: { updatedAt: "desc" },
      take: 20,
      include: { user: { select: { username: true, fullName: true } } },
    }),
    prisma.purchasePayment.findMany({
      where: { providerData: { contains: '"manualReview"' }, user: { username: { startsWith: "dc_" } } },
      orderBy: { updatedAt: "desc" },
      take: 20,
      include: { user: { select: { username: true, fullName: true } } },
    }),
    prisma.deposit.findMany({
      where: { status: "PENDING", providerData: { contains: '"gw":"discord"' }, OR: [{ providerData: { contains: '"manualReview"' } }, { providerData: { contains: '"walletRetired"' } }] },
      orderBy: { updatedAt: "desc" },
      take: 20,
      include: { user: { select: { username: true, fullName: true } } },
    }),
  ]);
  const reviewNoteOf = (raw: string | null): string => {
    try {
      const d = JSON.parse(raw || "{}");
      return String(d.manualReview || "");
    } catch { return ""; }
  };
  return {
    deposits: {
      total: depTotal,
      page,
      pages: Math.max(1, Math.ceil(depTotal / pageSize)),
      rows: deposits.map((d) => {
        let needsReview = false;
        try {
          const pd = JSON.parse(d.providerData || "{}");
          needsReview = d.status === "PENDING" && (!!pd.manualReview || !!pd.walletRetired);
        } catch { /* providerData hỏng — bỏ qua cờ */ }
        return {
          id: d.id, code: d.code, amount: d.amount, bonus: d.bonus, status: d.status,
          method: d.method, auto: d.auto, createdAt: d.createdAt,
          adminNote: d.adminNote || null, needsReview,
          customer: d.user.fullName || d.user.username, username: d.user.username,
        };
      }),
    },
    reviews: {
      orders: reviewOrders.map((o) => {
        let note = "";
        try { note = String(JSON.parse(o.discordMeta || "{}").payManualReview || ""); } catch { /* meta hỏng */ }
        return {
          kind: "order" as const, code: o.code, status: o.status, total: o.total,
          note, at: o.updatedAt,
          customer: o.user.fullName || o.user.username, username: o.user.username,
        };
      }),
      sessions: reviewSessions.map((p) => ({
        kind: "session" as const, code: p.code, status: p.status, total: p.amount,
        note: reviewNoteOf(p.providerData), at: p.updatedAt,
        customer: p.user.fullName || p.user.username, username: p.user.username,
      })),
      deposits: reviewDeposits.map((d) => ({
        kind: "deposit" as const, code: d.code, status: d.status, total: d.amount,
        note: d.adminNote || reviewNoteOf(d.providerData), at: d.updatedAt,
        customer: d.user.fullName || d.user.username, username: d.user.username,
      })),
    },
    transactions: txns.map((t) => ({
      id: t.id, type: t.type, amount: t.amount, balanceAfter: t.balanceAfter,
      ref: t.ref, note: t.note, createdAt: t.createdAt,
      customer: t.user.fullName || t.user.username, username: t.user.username,
    })),
  };
}

/* ---------------- B2 — Nhà cung cấp SubSavr (CHỈ SUPER-ADMIN) ----------------
 * Cấu hình nguồn SubSavr cho khu Trang trí Discord: công tắc
 * subsavr_enabled + markup ở settings; API key/URL ở dòng Provider
 * driver SUBSAVR (MỘT nơi duy nhất cho khoá nguồn — như nguồn decor đời đầu);
 * webhook secret ở setting subsavr_webhook_secret (secret-box).
 * GET chỉ trả CỜ đã-điền cho secret/key, không trả giá trị thô.
 * Provider được tạo LƯỜI: chỉ khi super LƯU cấu hình lần đầu mới có
 * dòng Provider SUBSAVR — production sau B2 chưa có dòng nào. */

export type SubsavrPlan =
  | { ok: true; settingsWrites: [string, string][]; providerWrites: { apiUrl?: string; apiKey?: string }; secretsUpdated: string[] }
  | { ok: false; error: string };

/** Dựng kế hoạch ghi cấu hình SubSavr — hàm THUẦN: whitelist cứng
 *  (khoá lạ = lỗi), kiểm tất cả trước khi ghi; apiKey/webhookSecret
 *  để trống/thiếu = GIỮ NGUYÊN; markup là số 0–1000 (cho phép lẻ);
 *  apiUrl phải là http(s) hợp lệ hoặc trống (= mặc định). */
export function planSubsavrWrites(input: Record<string, unknown>): SubsavrPlan {
  const allowed = new Set(["enabled", "apiUrl", "apiKey", "markupPercent", "markupByType", "webhookSecret"]);
  for (const k of Object.keys(input)) {
    if (!allowed.has(k)) return { ok: false, error: `Khoá cấu hình không được phép: ${k}` };
  }
  const settingsWrites: [string, string][] = [];
  const providerWrites: { apiUrl?: string; apiKey?: string } = {};
  const secretsUpdated: string[] = [];
  if (input.enabled !== undefined) {
    const v = input.enabled;
    if (v === true || v === "1" || v === 1) settingsWrites.push(["subsavr_enabled", "1"]);
    else if (v === false || v === "0" || v === 0) settingsWrites.push(["subsavr_enabled", "0"]);
    else return { ok: false, error: "Công tắc enabled phải là bật/tắt." };
  }
  const markupVal = (raw: unknown, label: string): string | null | { error: string } => {
    if (raw === undefined) return null;
    const t = String(raw ?? "").trim();
    if (!t) return "";
    const n = parseFloat(t.replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 1000) return { error: `Markup ${label} phải là số từ 0 đến 1000 (%).` };
    return String(n);
  };
  const mg = markupVal(input.markupPercent, "chung");
  if (mg && typeof mg === "object") return { ok: false, error: mg.error };
  if (mg !== null) settingsWrites.push(["subsavr_markup_percent", mg as string]);
  if (input.markupByType !== undefined) {
    const mt = input.markupByType;
    if (!mt || typeof mt !== "object" || Array.isArray(mt)) {
      return { ok: false, error: "markupByType phải là object {loại: % markup}." };
    }
    for (const [type, raw] of Object.entries(mt as Record<string, unknown>)) {
      const slug = String(type).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
      if (!slug || slug.length > 40) return { ok: false, error: `Loại markup không hợp lệ: ${type}` };
      const v = markupVal(raw, `cho loại ${type}`);
      if (v && typeof v === "object") return { ok: false, error: v.error };
      if (v !== null) settingsWrites.push([`subsavr_markup_${slug}`, v as string]);
    }
  }
  if (input.apiUrl !== undefined) {
    const v = String(input.apiUrl ?? "").trim().replace(/\/+$/, "");
    if (v) {
      let u: URL;
      try { u = new URL(v); } catch { return { ok: false, error: "URL API SubSavr không hợp lệ (để trống = dùng mặc định)." }; }
      if (u.protocol !== "https:" && u.protocol !== "http:") {
        return { ok: false, error: "URL API SubSavr phải bắt đầu bằng http:// hoặc https://." };
      }
    }
    providerWrites.apiUrl = v;
  }
  if (input.apiKey !== undefined) {
    const v = String(input.apiKey ?? "").trim();
    if (v) { providerWrites.apiKey = v; secretsUpdated.push("apiKey"); }
  }
  if (input.webhookSecret !== undefined) {
    const v = String(input.webhookSecret ?? "").trim();
    if (v) { settingsWrites.push(["subsavr_webhook_secret", v]); secretsUpdated.push("webhookSecret"); }
  }
  return { ok: true, settingsWrites, providerWrites, secretsUpdated };
}

/** Trạng thái SubSavr cho UI cấu hình: cấu hình + số đếm + số dư.
 *  Số dư chỉ gọi API khi đã có key; lỗi thì báo gọn, không ném. */
export async function getActivitySubsavrConfig() {
  const { getSubsavrProvider, subsavrConfigured, ssBalanceEurCents, SS_DEFAULT_API_URL } = await import("./subsavr");
  const { decryptSecret } = await import("./secret-box");
  const s = await getSettings();
  const provider = await getSubsavrProvider();
  const configured = subsavrConfigured(provider);
  const markupByType: Record<string, string> = {};
  for (const [k, v] of Object.entries(s)) {
    if (k.startsWith("subsavr_markup_") && k !== "subsavr_markup_percent" && v) {
      markupByType[k.slice("subsavr_markup_".length)] = v;
    }
  }
  let balanceEurCents: number | null = null;
  let balanceError: string | null = null;
  if (configured && provider) {
    try { balanceEurCents = await ssBalanceEurCents(provider); }
    catch (e: any) { balanceError = String(e?.message || e).slice(0, 160); }
  }
  const [productCount, variantCount] = provider
    ? await Promise.all([
        prisma.premiumProduct.count({ where: { providerId: provider.id } }),
        prisma.premiumVariant.count({ where: { providerId: provider.id, providerGroup: "subsavr" } }),
      ])
    : [0, 0];
  return {
    enabled: s.subsavr_enabled === "1",
    configured,
    apiUrl: provider?.apiUrl || "",
    effectiveApiUrl: (provider?.apiUrl || SS_DEFAULT_API_URL).replace(/\/+$/, ""),
    defaultApiUrl: SS_DEFAULT_API_URL,
    apiKeySet: !!provider && !!decryptSecret(provider.apiKey || ""),
    webhookSecretSet: !!s.subsavr_webhook_secret,
    markupPercent: s.subsavr_markup_percent || "",
    markupByType,
    status: {
      providerId: provider?.id ?? null,
      lastSyncAt: provider?.lastSyncAt ?? null,
      productCount,
      variantCount,
      balanceEurCents,
      balanceError,
    },
    /** Tiến trình phiên đồng bộ gần nhất (thanh tiến trình trên
     *  trang Nhà cung cấp web) — đọc từ setting dùng chung. */
    syncProgress: parseSyncProgress(s[SUBSAVR_SYNC_PROGRESS_KEY]),
  };
}

/** Lưu cấu hình SubSavr (super): ghi settings qua plan + tạo/cập
 *  nhật dòng Provider SUBSAVR (chỉ khi có apiUrl/apiKey trong input).
 *  API key ghi vào Provider.apiKey NGUYÊN GIÁ TRỊ như mọi nguồn khác
 *  (đường đọc decryptSecret chịu được cả dạng rõ lẫn enc:). Audit
 *  chỉ ghi tên khoá, không ghi giá trị secret. */
export async function saveActivitySubsavrConfig(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ written: string[]; secretsUpdated: string[] }>> {
  const sup = requireSuper(admin);
  if (sup) return sup;
  const plan = planSubsavrWrites(input);
  if (!plan.ok) return err(plan.error);
  for (const [k, v] of plan.settingsWrites) await setSetting(k, v);
  const written = plan.settingsWrites.map(([k]) => k);
  if (plan.providerWrites.apiUrl !== undefined || plan.providerWrites.apiKey !== undefined) {
    const { getSubsavrProvider, SS_DEFAULT_API_URL } = await import("./subsavr");
    const existing = await getSubsavrProvider();
    if (existing) {
      await prisma.provider.update({
        where: { id: existing.id },
        data: {
          ...(plan.providerWrites.apiUrl !== undefined ? { apiUrl: plan.providerWrites.apiUrl || SS_DEFAULT_API_URL } : {}),
          ...(plan.providerWrites.apiKey !== undefined ? { apiKey: plan.providerWrites.apiKey } : {}),
        },
      });
    } else {
      await prisma.provider.create({
        data: {
          name: "SubSavr", driver: "SUBSAVR", kind: "PREMIUM",
          apiUrl: plan.providerWrites.apiUrl || SS_DEFAULT_API_URL,
          apiKey: plan.providerWrites.apiKey || "",
          currency: "EUR", exchangeRate: 1, markupPercent: 0, active: true,
        },
      });
    }
    written.push("provider");
  }
  await activityAudit(admin, "activity.config.subsavr.save", "settings", null,
    `Lưu cấu hình SubSavr qua Mini App (khu Cấu hình): khoá [${written.join(", ") || "—"}]; secret đã cập nhật [${plan.secretsUpdated.join(", ") || "không có"}].`);
  return { ok: true, data: { written, secretsUpdated: plan.secretsUpdated } };
}

/** Đồng bộ catalog SubSavr từ Mini App (super): chưa cấu hình (chưa
 *  có Provider/API key) -> lỗi gọn "Chưa cấu hình SubSavr", không
 *  gọi ra ngoài, không tạo dữ liệu. */
export async function syncActivitySubsavr(
  admin: ActivityAdmin,
): Promise<ActResult<{ total: number; created: number; updated: number; variants: number; deactivated: number }>> {
  const sup = requireSuper(admin);
  if (sup) return sup;
  const { getSubsavrProvider, subsavrConfigured } = await import("./subsavr");
  const provider = await getSubsavrProvider();
  if (!subsavrConfigured(provider)) return err("Chưa cấu hình SubSavr");
  const { syncSubsavrCatalog } = await import("./subsavr-sync");
  try {
    const r = await syncSubsavrCatalog(provider);
    await activityAudit(admin, "activity.config.subsavr.sync", "provider", provider.id,
      `Đồng bộ catalog SubSavr qua Mini App: tổng ${r.total}, tạo mới ${r.created}, cập nhật ${r.updated}, tắt ${r.deactivated} gói.`);
    return { ok: true, data: r };
  } catch (e: any) {
    return err(`Đồng bộ SubSavr lỗi: ${String(e?.message || e).slice(0, 200)}`);
  }
}

/* ----- Đồng bộ SubSavr CÓ TIẾN TRÌNH (trang Nhà cung cấp web) -----
 * syncActivitySubsavr ở trên chạy ĐỒNG BỘ chờ xong (đường cũ).
 * Đường mới cho nút "Đồng bộ ngay" trên web (Tín lệnh 2026-11-28
 * — phải có thanh tiến trình): begin kiểm tra quyền/cấu hình +
 * chống chạy chồng rồi ghi trạng thái running; run chạy NỀN
 * trong tiến trình web (mẫu kick nền như runner boost), lõi
 * syncSubsavrCatalog báo mốc về setting subsavr_sync_progress
 * để trang web tự thăm dò hiển thị % + giai đoạn. */

/** Mở phiên đồng bộ có tiến trình: chưa cấu hình -> lỗi gọn như
 *  đường cũ; đang có phiên running còn tươi -> TỪ CHỐI bắt đầu
 *  lần hai (chống bấm đúp/chạy chồng ở tầng server). */
export async function beginActivitySubsavrSync(
  admin: ActivityAdmin,
): Promise<ActResult<{ providerId: number }>> {
  const sup = requireSuper(admin);
  if (sup) return sup;
  const { getSubsavrProvider, subsavrConfigured } = await import("./subsavr");
  const provider = await getSubsavrProvider();
  if (!subsavrConfigured(provider)) return err("Chưa cấu hình SubSavr");
  const current = await getSyncProgress();
  if (isSyncRunningFresh(current, Date.now())) {
    return err("Đang có một phiên đồng bộ SubSavr đang chạy — chờ phiên đó xong rồi mới đồng bộ tiếp.");
  }
  const started: SubsavrSyncProgress = {
    state: "running", stage: "start", processed: 0, total: null,
    startedAt: new Date().toISOString(), finishedAt: null, error: null, result: null,
  };
  await writeSyncProgress(started);
  return { ok: true, data: { providerId: provider.id } };
}

/** Thân phiên đồng bộ nền: chạy lõi dùng chung với onProgress ghi
 *  mốc vào setting; xong ghi done + tóm tắt, lỗi ghi error + lý
 *  do. KHÔNG ném ra ngoài (chạy nền sau khi action đã trả lời) —
 *  mọi kết quả nằm trong setting tiến trình + AuditLog. */
export async function runActivitySubsavrSync(admin: ActivityAdmin, providerId: number): Promise<void> {
  const { getSubsavrProvider } = await import("./subsavr");
  const { syncSubsavrCatalog } = await import("./subsavr-sync");
  const prev = await getSyncProgress();
  const startedAt = prev?.startedAt || new Date().toISOString();
  try {
    const provider = await getSubsavrProvider();
    if (!provider || provider.id !== providerId) throw new Error("Nguồn SubSavr đã thay đổi giữa chừng.");
    const r = await syncSubsavrCatalog(provider, {
      onProgress: async (e) => {
        await writeSyncProgress({
          state: "running", stage: e.stage, processed: e.processed, total: e.total,
          startedAt, finishedAt: null, error: null, result: null,
        });
      },
    });
    await writeSyncProgress({
      state: "done", stage: "finalize", processed: r.total, total: r.total,
      startedAt, finishedAt: new Date().toISOString(), error: null, result: r,
    });
    await activityAudit(admin, "activity.config.subsavr.sync", "provider", provider.id,
      `Đồng bộ catalog SubSavr (có tiến trình, từ web): tổng ${r.total}, tạo mới ${r.created}, cập nhật ${r.updated}, tắt ${r.deactivated} gói.`);
  } catch (e: any) {
    const msg = String(e?.message || e).slice(0, 200);
    const cur = await getSyncProgress();
    await writeSyncProgress({
      state: "error", stage: cur?.stage || "", processed: cur?.processed ?? 0, total: cur?.total ?? null,
      startedAt, finishedAt: new Date().toISOString(), error: `Đồng bộ SubSavr lỗi: ${msg}`, result: null,
    });
    await activityAudit(admin, "activity.config.subsavr.sync_error", "provider", providerId,
      `Đồng bộ catalog SubSavr (có tiến trình, từ web) LỖI: ${msg}`);
  }
}

/* =================================================================
 * PHASE G (Tín lệnh 2026-11-28) — Quản lý RESELLER / CẤP BẬC
 * + cấu hình vận hành bổ sung. (Pass Discord + Cashback Shop đã gỡ
 * hoàn toàn theo lệnh Tín 2026-11-28.)
 * Tầng quyền: các mục QUẢN LÝ (reseller, rank) là
 * quyền allowlist như Sản phẩm/Đơn hàng (mọi thao tác ghi đều audit
 * với actor của chính admin đó); các mục CẤU HÌNH ở cuối (nhãn kênh
 * thống kê, chống raid, token/khởi động bot) giữ cổng super-admin
 * như Phase B1. Mọi ghi đều dùng ĐÚNG setting/model hiện hành —
 * không nhân đôi nguồn sự thật.
 * ================================================================= */

/* ---------------- G.1 Reseller ----------------
 * Hồ sơ BotReseller (quản lý nội bộ ở Mini App admin — API bot ngoài
 * /api/bot/v1 đã gỡ hẳn 2026-11-28). KIỂU GIẢM (Tín chốt lại
 * 2026-11-28 23:06, BotReseller.discountMode): "GLOBAL" = chỉ áp
 * discountPercent (% toàn cục); "PER_PRODUCT" = chỉ áp các dòng
 * BotResellerDiscount (% riêng theo phạm vi: PRODUCT từng sản phẩm
 * Premium | DECOR = toàn bộ Trang trí Discord, tính là MỘT sản
 * phẩm), % toàn cục bị bỏ qua và sản phẩm không có dòng riêng =
 * không giảm. Kiểu được chọn bằng dropdown NGAY LÚC CẤP reseller
 * và đổi lại được trên thẻ reseller; track không dùng tới vẫn giữ
 * dữ liệu nhưng không áp. % hợp lệ: số nguyên 0–90
 * (parseResellerPercent dưới đây). Áp giá ở lib/reseller-pricing
 * qua computeCartPayable kênh DISCORD. */

/** % nguyên 0–90 từ input client (số hoặc chuỗi số) — sai = null. */
export function parseResellerPercent(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return null;
  const v = Math.floor(n);
  return v >= 0 && v <= 90 ? v : null;
}

/** Kiểu giảm từ input client — CHỈ nhận đúng "GLOBAL" |
 *  "PER_PRODUCT" (không phân biệt hoa thường); giá trị lạ = null
 *  để tầng gọi báo lỗi (fail-closed, không tự đoán kiểu). */
export function parseResellerModeInput(raw: unknown): ResellerDiscountMode | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toUpperCase();
  return v === "GLOBAL" || v === "PER_PRODUCT" ? (v as ResellerDiscountMode) : null;
}

export type ActivityResellerRow = {
  id: number;
  discordId: string;
  username: string;
  mode: ResellerDiscountMode;
  globalPercent: number;
  locked: boolean;
  overrides: { id: number; scope: "PRODUCT" | "DECOR"; productId: number | null; productName: string; percent: number }[];
  createdAt: Date;
};

/** Danh sách reseller + danh mục "sản phẩm" cấp được: từng sản phẩm
 *  Premium tay (kể cả đang tắt bán — cấp trước vẫn có nghĩa) và đúng
 *  MỘT mục DECOR đại diện toàn bộ Trang trí Discord. */
export async function listActivityResellers() {
  const [rows, premiumProducts, decorCount] = await Promise.all([
    prisma.botReseller.findMany({
      orderBy: { id: "asc" },
      include: { discounts: { orderBy: { id: "asc" } } },
    }),
    prisma.premiumProduct.findMany({
      where: productScopeWhere("premium"),
      select: { id: true, name: true, active: true },
      orderBy: { name: "asc" },
    }),
    prisma.premiumProduct.count({ where: productScopeWhere("decor") }),
  ]);
  const userIds = rows.map((r) => r.userId);
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, username: true, fullName: true } })
    : [];
  const userById = new Map(users.map((u) => [u.id, u]));
  const productName = new Map(premiumProducts.map((p) => [p.id, p.name]));
  const resellers: ActivityResellerRow[] = rows.map((r) => ({
    id: r.id,
    discordId: r.discordId,
    username: userById.get(r.userId)?.fullName || userById.get(r.userId)?.username || `dc_${r.discordId}`,
    mode: resellerModeOf((r as { discountMode?: unknown }).discountMode),
    globalPercent: r.discountPercent,
    locked: r.locked,
    overrides: r.discounts.map((d) => ({
      id: d.id,
      scope: d.scope === "DECOR" ? ("DECOR" as const) : ("PRODUCT" as const),
      productId: d.productId,
      productName: d.scope === "DECOR" ? "Trang trí Discord (toàn bộ)" : productName.get(d.productId ?? -1) || `Sản phẩm #${d.productId}`,
      percent: d.percent,
    })),
    createdAt: r.createdAt,
  }));
  return {
    resellers,
    products: [
      ...premiumProducts.map((p) => ({ scope: "PRODUCT" as const, productId: p.id, name: p.name, active: p.active })),
      { scope: "DECOR" as const, productId: null as number | null, name: `Trang trí Discord (toàn bộ ${decorCount} sản phẩm)`, active: decorCount > 0 },
    ],
  };
}

const RESELLER_MODE_LABEL: Record<ResellerDiscountMode, string> = {
  GLOBAL: "Giảm toàn bộ",
  PER_PRODUCT: "Giảm từng sản phẩm",
};

/** Thêm reseller mới hoặc sửa hồ sơ reseller đã có (theo Discord
 *  ID) — gồm % toàn cục VÀ KIỂU GIẢM (input.mode, Tín chốt
 *  2026-11-28 23:06): mode gửi lên phải là đúng "GLOBAL" |
 *  "PER_PRODUCT", giá trị lạ = lỗi (fail-closed). Tạo mới: thiếu
 *  mode = "GLOBAL" (mặc định schema); kiểu PER_PRODUCT thì % toàn
 *  cục không bắt buộc (mặc định 0 — track đó không áp). Reseller
 *  đã có: thiếu % = giữ % cũ (đổi kiểu thuần tuý); đổi kiểu thì
 *  audit riêng "activity.reseller.mode". Tạo mới thì dựng user
 *  bóng dc_ như mọi luồng Discord (getOrCreateDiscordUser) để hồ
 *  sơ có ví/đơn chạy được ngay. */
export async function upsertActivityReseller(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ id: number; discordId: string; globalPercent: number; mode: ResellerDiscountMode; created: boolean }>> {
  const norm = normalizeDashAdminId(input.discordId);
  if (!norm.ok) return err(norm.error);
  const hasMode = input.mode !== undefined && input.mode !== null && String(input.mode).trim() !== "";
  const modeInput = hasMode ? parseResellerModeInput(input.mode) : null;
  if (hasMode && modeInput === null) return err("Kiểu giảm không hợp lệ — chỉ nhận Giảm toàn bộ hoặc Giảm từng sản phẩm.");
  const hasPercent = input.percent !== undefined && input.percent !== null && String(input.percent).trim() !== "";
  const percent = hasPercent ? parseResellerPercent(input.percent) : null;
  if (hasPercent && percent === null) return err("% giảm toàn cục phải là số nguyên từ 0 đến 90.");
  const existing = await prisma.botReseller.findUnique({ where: { discordId: norm.id } });
  if (existing) {
    const curMode = resellerModeOf((existing as { discountMode?: unknown }).discountMode);
    const nextMode = modeInput ?? curMode;
    const nextPercent = percent ?? existing.discountPercent;
    if (percent === null && !hasPercent && !hasMode) return err("% giảm toàn cục phải là số nguyên từ 0 đến 90.");
    const updated = await prisma.botReseller.update({
      where: { id: existing.id },
      data: { discountPercent: nextPercent, discountMode: nextMode },
    });
    if (nextMode !== curMode) {
      await activityAudit(admin, "activity.reseller.mode", "bot_reseller", updated.id,
        `Đổi kiểu giảm của reseller ${norm.id}: ${RESELLER_MODE_LABEL[curMode]} → ${RESELLER_MODE_LABEL[nextMode]}${nextPercent !== existing.discountPercent ? `, % toàn cục ${existing.discountPercent}% → ${nextPercent}%` : ""} (Mini App admin). Track không dùng tới giữ nguyên dữ liệu nhưng không áp.`);
    } else if (nextPercent !== existing.discountPercent) {
      await activityAudit(admin, "activity.reseller.update", "bot_reseller", updated.id,
        `Sửa % giảm toàn cục của reseller ${norm.id}: ${existing.discountPercent}% → ${nextPercent}% (Mini App admin).`);
    }
    return { ok: true, data: { id: updated.id, discordId: norm.id, globalPercent: nextPercent, mode: nextMode, created: false } };
  }
  const mode = modeInput ?? "GLOBAL";
  if (percent === null && mode === "GLOBAL") return err("% giảm toàn cục phải là số nguyên từ 0 đến 90.");
  const finalPercent = percent ?? 0;
  const { getOrCreateDiscordUser } = await import("./discord-shop");
  const user = await getOrCreateDiscordUser(norm.id, "");
  const created = await prisma.botReseller.create({
    data: { discordId: norm.id, userId: user.id, discountPercent: finalPercent, discountMode: mode },
  });
  await activityAudit(admin, "activity.reseller.create", "bot_reseller", created.id,
    `Cấp reseller cho Discord ${norm.id} — kiểu ${RESELLER_MODE_LABEL[mode]}${mode === "GLOBAL" ? `, % giảm toàn cục ${finalPercent}%` : ""} (Mini App admin).`);
  return { ok: true, data: { id: created.id, discordId: norm.id, globalPercent: finalPercent, mode, created: true } };
}

/** Khoá / mở khoá reseller: bị khoá = không còn discount nào được
 *  áp (lib/reseller-pricing bỏ qua hồ sơ locked) nhưng hồ sơ +
 *  override vẫn giữ để mở lại. */
export async function setActivityResellerLocked(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ id: number; locked: boolean }>> {
  const id = intOrNull(input.resellerId);
  if (!id) return err("Thiếu mã reseller.");
  if (typeof input.locked !== "boolean") return err("Trạng thái khoá phải là bật/tắt.");
  const row = await prisma.botReseller.findUnique({ where: { id } });
  if (!row) return err("Không tìm thấy reseller.");
  await prisma.botReseller.update({ where: { id }, data: { locked: input.locked } });
  await activityAudit(admin, "activity.reseller.lock", "bot_reseller", id,
    `${input.locked ? "Khoá" : "Mở khoá"} reseller ${row.discordId} (Mini App admin).`);
  return { ok: true, data: { id, locked: input.locked } };
}

/** THU HỒI reseller: xoá hồ sơ + toàn bộ override (cascade) — từ
 *  thời điểm này khách trả giá thường. User bóng + ví + đơn cũ giữ
 *  nguyên (chỉ mất quyền discount). */
export async function removeActivityReseller(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ id: number }>> {
  const id = intOrNull(input.resellerId);
  if (!id) return err("Thiếu mã reseller.");
  const row = await prisma.botReseller.findUnique({ where: { id } });
  if (!row) return err("Không tìm thấy reseller.");
  await prisma.botReseller.delete({ where: { id } });
  await activityAudit(admin, "activity.reseller.remove", "bot_reseller", id,
    `Thu hồi reseller ${row.discordId} — xoá hồ sơ + override (Mini App admin).`);
  return { ok: true, data: { id } };
}

/** Đặt/sửa % riêng theo phạm vi: scope PRODUCT phải trỏ đúng một
 *  sản phẩm Premium tay còn tồn tại; scope DECOR không kèm
 *  productId. % phải 1–90 (muốn bỏ override thì dùng thao tác xoá). */
export async function setActivityResellerDiscount(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ id: number }>> {
  const resellerId = intOrNull(input.resellerId);
  if (!resellerId) return err("Thiếu mã reseller.");
  const reseller = await prisma.botReseller.findUnique({ where: { id: resellerId } });
  if (!reseller) return err("Không tìm thấy reseller.");
  const percent = parseResellerPercent(input.percent);
  if (percent === null || percent < 1) return err("% giảm theo sản phẩm phải là số nguyên từ 1 đến 90 (muốn bỏ thì xoá override).");
  const scope = String(input.scope || "").toUpperCase();
  if (scope === "DECOR") {
    const existing = await prisma.botResellerDiscount.findFirst({ where: { resellerId, scope: "DECOR" } });
    const row = existing
      ? await prisma.botResellerDiscount.update({ where: { id: existing.id }, data: { percent } })
      : await prisma.botResellerDiscount.create({ data: { resellerId, scope: "DECOR", productId: null, percent } });
    await activityAudit(admin, "activity.reseller.discount", "bot_reseller", resellerId,
      `Đặt % riêng Trang trí Discord cho reseller ${reseller.discordId}: ${percent}% (Mini App admin).`);
    return { ok: true, data: { id: row.id } };
  }
  if (scope === "PRODUCT") {
    const productId = intOrNull(input.productId);
    if (!productId) return err("Thiếu mã sản phẩm.");
    const product = await prisma.premiumProduct.findUnique({ where: { id: productId }, select: { id: true, name: true, providerId: true, fulfillment: true } });
    if (!product) return err("Không tìm thấy sản phẩm.");
    if (isOrphanApiProduct(product)) return err("Sản phẩm này là sản phẩm nguồn mồ côi — không cấp discount được.");
    if (product.providerId != null) return err("Sản phẩm này thuộc Trang trí Discord — cấp qua mục Trang trí Discord (toàn bộ).");
    const existing = await prisma.botResellerDiscount.findFirst({ where: { resellerId, scope: "PRODUCT", productId } });
    const row = existing
      ? await prisma.botResellerDiscount.update({ where: { id: existing.id }, data: { percent } })
      : await prisma.botResellerDiscount.create({ data: { resellerId, scope: "PRODUCT", productId, percent } });
    await activityAudit(admin, "activity.reseller.discount", "bot_reseller", resellerId,
      `Đặt % riêng sản phẩm "${product.name}" cho reseller ${reseller.discordId}: ${percent}% (Mini App admin).`);
    return { ok: true, data: { id: row.id } };
  }
  return err("Phạm vi discount không hợp lệ (PRODUCT hoặc DECOR).");
}

/** Xoá một dòng % riêng theo phạm vi. Dòng đó từ đây không còn áp:
 *  ở kiểu PER_PRODUCT phạm vi này về 0% (không fallback toàn cục);
 *  ở kiểu GLOBAL các dòng riêng vốn đã không áp. */
export async function removeActivityResellerDiscount(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ id: number }>> {
  const id = intOrNull(input.discountId);
  if (!id) return err("Thiếu mã override.");
  const row = await prisma.botResellerDiscount.findUnique({ where: { id }, include: { reseller: { select: { discordId: true } } } });
  if (!row) return err("Không tìm thấy override.");
  await prisma.botResellerDiscount.delete({ where: { id } });
  await activityAudit(admin, "activity.reseller.discount.remove", "bot_reseller", row.resellerId,
    `Xoá override ${row.scope}${row.productId ? ` (sản phẩm ${row.productId})` : ""} ${row.percent}% của reseller ${row.reseller.discordId} (Mini App admin).`);
  return { ok: true, data: { id } };
}

/* ---------------- G.2 Cấp bậc (rank chi tiêu Discord) ----------------
 * Ghi ĐÚNG setting discord_rank_tiers (JSON [{name, minSpendVnd,
 * roleId}]) mà lib/discord-rank + bot + dashboard cũ đang dùng —
 * một nguồn sự thật. Luật Tín 2026-11-20: rank CHỈ là danh hiệu +
 * role, KHÔNG giảm giá (giảm giá chỉ qua mã giảm giá + reseller).
 * Validate mirror saveRankAction của dashboard: tối đa 50 bậc, dòng
 * trống hẳn thì bỏ qua, mỗi bậc cần tên (≤40) + mốc chi tiêu > 0,
 * role ID trống hoặc số Discord; thêm chặn trùng mốc (hai bậc cùng
 * một mốc chi tiêu là cấu hình vô nghĩa — dashboard parse cũng chỉ
 * giữ một). */

export const MAX_RANK_TIERS = 50;

export type RankTierInput = { name: unknown; minVnd: unknown; roleId: unknown };
export type RankTierRow = { name: string; minSpendVnd: number; minVnd: number; roleId: string };

export function planRankTiers(input: unknown): { ok: true; tiers: RankTierRow[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: "Danh sách bậc rank phải là một mảng." };
  if (input.length > MAX_RANK_TIERS) return { ok: false, error: `Tối đa ${MAX_RANK_TIERS} bậc rank.` };
  const tiers: RankTierRow[] = [];
  const seenMin = new Set<number>();
  for (let i = 0; i < input.length; i++) {
    const row = (input[i] ?? {}) as RankTierInput;
    const name = String(row.name ?? "").trim();
    const minRaw = String(row.minVnd ?? "").trim();
    const roleId = String(row.roleId ?? "").trim();
    if (!name && !minRaw && !roleId) continue; // dòng trống hẳn = bỏ qua như dashboard
    if (!name) return { ok: false, error: `Bậc thứ ${i + 1}: thiếu tên rank.` };
    if (name.length > 40) return { ok: false, error: `Bậc thứ ${i + 1}: tên rank tối đa 40 ký tự.` };
    const minSpendVnd = parseVnd(minRaw);
    // Mốc 0 hợp lệ khi admin nhập tường minh (bậc nền, vd Đồng 0đ);
    // parseVnd trả 0 cho cả ô rác/trống nên phải phân biệt "0 cố ý".
    const zeroTyped = /^0+(?:[.,]0+)?$/.test(minRaw.replace(/[đ₫\s]/gi, ""));
    if (!(minSpendVnd > 0 || zeroTyped)) return { ok: false, error: `Bậc thứ ${i + 1}: mức chi tiêu tối thiểu phải hợp lệ (từ 0 trở lên).` };
    if (roleId && !DISCORD_ID_RE.test(roleId)) return { ok: false, error: `Bậc thứ ${i + 1}: ID role Discord chưa đúng định dạng số.` };
    if (seenMin.has(minSpendVnd)) return { ok: false, error: `Bậc thứ ${i + 1}: trùng mốc chi tiêu với bậc khác.` };
    seenMin.add(minSpendVnd);
    tiers.push({ name, minSpendVnd, minVnd: minSpendVnd, roleId });
  }
  tiers.sort((a, b) => a.minSpendVnd - b.minSpendVnd);
  return { ok: true, tiers };
}

/** Đọc bậc rank hiện hành (đã chuẩn hoá qua parseDiscordRankTiers —
 *  cùng hàm bot/dashboard đọc) + mốc VNĐ cho form sửa. */
export async function getActivityRankTiers() {
  const s = await getSettings();
  const { parseDiscordRankTiers } = await import("./discord-rank");
  const tiers = parseDiscordRankTiers(s.discord_rank_tiers);
  return {
    tiers: tiers.map((t) => ({ name: t.name, minSpendVnd: t.minSpendVnd, minVnd: t.minSpendVnd, roleId: t.roleId })),
    maxTiers: MAX_RANK_TIERS,
  };
}

/** Lưu bậc rank: validate TOÀN BỘ trước, ghi một lần vào đúng
 *  setting discord_rank_tiers (mảng rỗng = tắt hệ thống rank). */
export async function saveActivityRankTiers(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ count: number }>> {
  const plan = planRankTiers(input.tiers);
  if (!plan.ok) return err(plan.error);
  const stored = plan.tiers.map((t) => ({ name: t.name, minSpendVnd: t.minSpendVnd, roleId: t.roleId }));
  await setSetting("discord_rank_tiers", JSON.stringify(stored));
  // Gương sang Setting của bot để bot tính bậc cho BXH đăng kênh
  // Discord khớp app — lỗi gương chỉ log, không chặn việc lưu rank.
  try {
    const { setPuniRankTiersMirror } = await import("./puni-store-db");
    await setPuniRankTiersMirror(JSON.stringify(stored));
  } catch (e) {
    console.error("Ghi gương rank_tiers cho bot thất bại:", e);
  }
  await activityAudit(admin, "activity.rank.save", "settings", null,
    `Lưu ${stored.length} bậc rank chi tiêu Discord qua Mini App admin (rank chỉ là danh hiệu + role, không giảm giá).`);
  return { ok: true, data: { count: stored.length } };
}

/** Parse giờ tường VN "YYYY-MM-DDTHH:mm(:ss)" (+07:00), hoặc ISO
 *  đầy đủ có offset/Z. Sai dạng = null. (Vốn của Cashback Shop —
 *  Flash Sale vẫn dùng chung.) */
export function parseVnWallDate(raw: unknown): Date | null {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  const m = v.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/);
  if (m) {
    const d = new Date(`${m[1]}T${m[2]}:${m[3] || "00"}+07:00`);
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

/* ---------------- Phase H — dữ liệu tab Danh sách / Lịch sử ----------------
 * Tổ chức lại điều hướng Mini App admin (Tín lệnh 2026-11-28 12:33
 * + 12:38 + 12:39): mỗi mục quản lý NGHIỆP VỤ là MỘT trang riêng
 * có 2 tab (Cấu hình | Danh sách hoặc Danh sách | Lịch sử); toàn
 * bộ CẤU HÌNH hệ thống ở web store.puni.bot nên Mini App
 * không còn hàm ghi cấu hình nào ở phần này. Các hàm dưới đây tái
 * dùng đúng nguồn dữ liệu/lõi sẵn có (AuditLog của chính các
 * thao tác đã audit, bảng xếp hạng rank của bot,
 * lõi flash.ts + channel-promo.ts) — không nguồn song song. */

export type ActivityHistoryRow = {
  id: number;
  action: string;
  actorName: string;
  targetId: string | null;
  detail: string;
  createdAt: Date;
};

/** Đọc AuditLog theo tiền tố action (mới nhất trước, tối đa 50). */
async function listAuditHistory(actions: string[], limit = 50): Promise<ActivityHistoryRow[]> {
  const rows = await prisma.auditLog.findMany({
    where: { action: { in: actions } },
    orderBy: { id: "desc" },
    take: Math.max(1, Math.min(50, limit)),
    select: { id: true, action: true, actorName: true, targetId: true, detail: true, createdAt: true },
  });
  return rows.map((r) => ({ ...r, detail: r.detail || "" }));
}

/** Lịch sử cấp / sửa / khoá / thu hồi RESELLER — từ AuditLog các
 *  action activity.reseller.* mà chính các hàm reseller đã ghi. */
export async function listActivityResellerHistory(limit = 50) {
  const rows = await listAuditHistory([
    "activity.reseller.create", "activity.reseller.update", "activity.reseller.mode", "activity.reseller.lock",
    "activity.reseller.remove", "activity.reseller.discount", "activity.reseller.discount.remove",
  ], limit);
  return { rows };
}

/** Danh sách người dùng Discord theo CẤP BẬC hiện tại — tái dùng
 *  ĐÚNG logic bảng xếp hạng chi tiêu của bot (getDiscordLeaderboard:
 *  tổng tiền đã trả kênh Discord + bậc suy từ discord_rank_tiers).
 *  Chỉ xem. */
export async function listActivityRankUsers(limit = 50) {
  const { getDiscordLeaderboard } = await import("./discord-rank");
  const rows = await getDiscordLeaderboard(limit);
  return {
    rows: rows.map((r) => ({
      discordId: r.discordId,
      name: r.name,
      spendVnd: r.spendVnd,
      orders: r.orders,
      tierName: r.tier?.name || null,
    })),
  };
}

/* ---------------- Flash Sale — KHÔI PHỤC 2026-12-04 ----------------
 * Lịch sử: Flash Sale bị gỡ 2026-11-29 khi Stock Sale & Pick thay
 * thế; Tín lệnh 2026-12-04 xoá Stock Sale và khôi phục Flash Sale.
 * Hiện tại: bảng FlashSale + lib/flash.ts là lõi; tầng giá đã nối lại
 * vào computeCartPayable + createPremiumOrder; quản trị ở
 * /tinklh/flash-sale; trang khách riêng /flash-sale. Mini App/bot
 * KHÔNG có bề mặt flash riêng (khôi phục chỉ phía web theo lệnh). */

/* ---------------- Phase H — Mã giảm giá kênh DISCORD (Danh sách | Lịch sử) ----------------
 * Kho mã DISCORD quản qua ĐÚNG lõi lib/channel-promo.ts — cùng
 * lõi lệnh bot /coupon tạo/sửa/xoá/áp ngay trên Discord, và
 * checkPromo (lib/promo.ts) chặn áp chéo kênh ở tầng tính tiền.
 * Phần này chỉ bọc tiền UI (VNĐ nguyên) + audit cho Mini
 * App. Mọi thao tác đều khoá cứng channel "DISCORD": lõi tự ném
 * lỗi khi mã thuộc kho khác — TUYỆT ĐỐI không đụng kho WEB. */

const PROMO_CHANNEL = "DISCORD" as const;

/** Tiền UI nhập bằng VNĐ → số nguyên đồng; rỗng/không hợp lệ → null
 *  để tầng gọi quyết định lỗi hay bỏ qua. Số thì làm tròn; chuỗi thì
 *  qua parseVnd (chấp nhận "15.080"). */
function vndMoney(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : null;
  const n = parseVnd(raw);
  return n > 0 ? n : null;
}

export async function listActivityDiscordCodes() {
  const rows = await listChannelCodes(PROMO_CHANNEL);
  return {
    codes: rows.map((r) => ({
      id: r.id, code: r.code, type: r.type, value: r.value,
      minOrder: r.minOrder, maxDiscount: r.maxDiscount,
      usageLimit: r.usageLimit, usedCount: r.usedCount, scope: r.scope,
      startsAt: r.startsAt, endsAt: r.endsAt, active: r.active, isPublic: r.isPublic,
    })),
  };
}

/** Tạo mã DISCORD mới hoặc sửa mã đã có (theo `originalCode`).
 *  Sửa đi qua updateChannelCode: mã thuộc kho khác = lỗi ngay.
 *  `days` ở bản sửa = đặt LẠI hạn dùng kể từ hôm nay (0 = bỏ hạn,
 *  để trống = giữ nguyên) — đúng ngữ nghĩa lõi channel-promo. */
export async function saveActivityDiscordCode(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ code: string }>> {
  const originalCode = String(input.originalCode ?? "").trim();
  try {
    if (originalCode) {
      const patch: ChannelCodePatch = {};
      if (input.value !== undefined && input.value !== "") {
        const cur = await prisma.discountCode.findUnique({ where: { code: normalizeCode(originalCode) } });
        if (!cur || cur.channel !== PROMO_CHANNEL) return err(`Mã "${normalizeCode(originalCode)}" không thuộc kho Discord.`);
        patch.value = cur.type === "PERCENT" ? Math.floor(Number(input.value)) : (vndMoney(input.value) ?? -1);
      }
      const minOrderIn = input.minOrderVnd !== undefined ? input.minOrderVnd : input.minOrder;
      const maxDiscountIn = input.maxDiscountVnd !== undefined ? input.maxDiscountVnd : input.maxDiscount;
      if (minOrderIn !== undefined) patch.minOrder = vndMoney(minOrderIn) ?? -1;
      if (maxDiscountIn !== undefined) patch.maxDiscount = vndMoney(maxDiscountIn) ?? -1;
      if (input.usageLimit !== undefined && input.usageLimit !== "") patch.usageLimit = Math.floor(Number(input.usageLimit));
      if (input.days !== undefined && input.days !== "") patch.days = Math.floor(Number(input.days));
      if (input.scope !== undefined && input.scope !== "") patch.scope = String(input.scope).toUpperCase();
      if (input.isPublic !== undefined) patch.isPublic = input.isPublic === true || input.isPublic === "1" || input.isPublic === 1;
      const row = await updateChannelCode(PROMO_CHANNEL, originalCode, patch);
      await activityAudit(admin, "activity.promo.update", "discount_code", row.id,
        `Sửa mã giảm giá Discord "${row.code}" qua Mini App admin (${JSON.stringify(patch)}).`);
      return { ok: true, data: { code: row.code } };
    }
    const type = String(input.type ?? "PERCENT").toUpperCase() === "FIXED" ? "FIXED" : "PERCENT";
    const data: ChannelCodeInput = {
      code: String(input.code ?? ""),
      type,
      value: type === "PERCENT" ? Math.floor(Number(input.value)) : (vndMoney(input.value) ?? -1),
      minOrder: vndMoney(input.minOrderVnd !== undefined ? input.minOrderVnd : input.minOrder) ?? 0,
      maxDiscount: vndMoney(input.maxDiscountVnd !== undefined ? input.maxDiscountVnd : input.maxDiscount) ?? 0,
      usageLimit: input.usageLimit === undefined || input.usageLimit === "" ? 0 : Math.floor(Number(input.usageLimit)),
      days: input.days === undefined || input.days === "" ? undefined : Math.floor(Number(input.days)),
      scope: input.scope === undefined || input.scope === "" ? undefined : String(input.scope).toUpperCase(),
      isPublic: input.isPublic === undefined ? undefined : input.isPublic === true || input.isPublic === "1" || input.isPublic === 1,
    };
    const row = await createChannelCode(PROMO_CHANNEL, data);
    await activityAudit(admin, "activity.promo.create", "discount_code", row.id,
      `Tạo mã giảm giá Discord "${row.code}" (${row.type === "PERCENT" ? `giảm ${row.value}%` : `giảm ${row.value}đ`}, giới hạn ${row.usageLimit || "∞"} lượt) qua Mini App admin.`);
    return { ok: true, data: { code: row.code } };
  } catch (e) {
    return err(e instanceof Error ? e.message : "Không lưu được mã giảm giá.");
  }
}

/** Bật/tắt nhanh một mã DISCORD (kind rõ ràng enable|disable). */
export async function toggleActivityDiscordCode(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ code: string; active: boolean }>> {
  const kind = String(input.kind ?? "");
  if (kind !== "enable" && kind !== "disable") return err("Thao tác không hợp lệ.");
  const code = String(input.code ?? "").trim();
  if (!code) return err("Thiếu mã cần đổi trạng thái.");
  try {
    const row = await updateChannelCode(PROMO_CHANNEL, code, { active: kind === "enable" });
    await activityAudit(admin, "activity.promo.toggle", "discount_code", row.id,
      `${kind === "enable" ? "Bật" : "Tắt"} mã giảm giá Discord "${row.code}" qua Mini App admin.`);
    return { ok: true, data: { code: row.code, active: kind === "enable" } };
  } catch (e) {
    return err(e instanceof Error ? e.message : "Không đổi được trạng thái mã.");
  }
}

/** Xoá một mã DISCORD (lõi tự chặn mã thuộc kho khác). Đơn cũ đã
 *  dùng mã giữ nguyên promoCode dạng chữ — không mất đối soát. */
export async function deleteActivityDiscordCode(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ code: string }>> {
  const code = String(input.code ?? "").trim();
  if (!code) return err("Thiếu mã cần xoá.");
  try {
    const row = await deleteChannelCode(PROMO_CHANNEL, code);
    await activityAudit(admin, "activity.promo.delete", "discount_code", row.id,
      `Xoá mã giảm giá Discord "${row.code}" (đã dùng ${row.usedCount} lượt) qua Mini App admin.`);
    return { ok: true, data: { code: row.code } };
  } catch (e) {
    return err(e instanceof Error ? e.message : "Không xoá được mã giảm giá.");
  }
}

/** Lịch sử LƯỢT DÙNG mã DISCORD: các đơn Premium gần nhất có
 *  promoCode thuộc kho DISCORD (đơn lưu promoCode dạng chữ +
 *  promoDiscount lúc chốt đơn — đọc thẳng, không suy diễn). */
export async function listActivityDiscordCodeUsage(limit = 50) {
  const codes = await prisma.discountCode.findMany({ where: { channel: PROMO_CHANNEL }, select: { code: true } });
  if (!codes.length) return { rows: [] as any[] };
  const orders = await prisma.premiumOrder.findMany({
    where: { promoCode: { in: codes.map((c) => c.code) }, source: "DISCORD" },
    orderBy: { id: "desc" },
    take: Math.max(1, Math.min(50, limit)),
    select: {
      id: true, code: true, promoCode: true, promoDiscount: true, total: true,
      status: true, source: true, discordName: true, discordUserId: true, createdAt: true,
    },
  });
  return {
    rows: orders.map((o) => ({
      id: o.id, orderCode: o.code, promoCode: o.promoCode, discount: o.promoDiscount,
      total: o.total, status: o.status, source: o.source,
      customer: o.discordName || "", discordUserId: o.discordUserId, createdAt: o.createdAt,
    })),
  };
}

/* ---------------- J.1 Tạo đơn Discord + chọn khách (Tín lệnh 2026-11-28 16:56) ----------------
 * Admin tạo đơn ngay trong mục Đơn hàng. Khách được chọn bằng HAI
 * đường cùng dẫn về MỘT khách đã chọn hiển thị rõ trước khi tạo:
 *  (1) Ô TÌM KIẾM trong TOÀN BỘ thành viên guild — Discord REST
 *      (GET /guilds/{id}/members/search) bằng token bot trong
 *      settings, đúng pattern web đã dùng (app/actions/discord.ts;
 *      dashboard giveaway đọc reaction cũng qua REST bằng token).
 *      Giới hạn 20 kết quả/lượt, bỏ tài khoản bot.
 *  (2) NHẬP ID trực tiếp — dán Discord ID là chọn được; chưa có
 *      user bóng thì tạo qua getOrCreateDiscordUser như bot.
 * Đơn tạo bằng ĐÚNG lõi của bot (createDiscordPendingOrder,
 * viaBot) → AWAITING_PAYMENT chờ khách chọn cổng, KHÔNG trừ ví
 * (ví đã bỏ). Meta needsPayChoice để poller bot gửi tin chọn cổng
 * + thẻ quản lý cho khách như đơn bot tạo. */

export type GuildMemberHit = {
  discordId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
};

/** URL avatar Discord từ id + hash (hash trống → avatar mặc định
 *  theo công thức Discord cho tài khoản username mới). */
export function discordAvatarUrl(discordId: string, avatar: string | null | undefined): string {
  if (avatar) return `https://cdn.discordapp.com/avatars/${discordId}/${avatar}.png?size=64`;
  // Avatar mặc định: (id >> 22) % 6 — tính mod theo từng chữ số để
  // khỏi cần BigInt (target TS của dự án < ES2020).
  let rem = 0;
  const MOD = 6 * 4194304; // 6 * 2^22
  for (const ch of String(discordId)) {
    const d = ch.charCodeAt(0) - 48;
    if (d < 0 || d > 9) { rem = 0; break; }
    rem = (rem * 10 + d) % MOD;
  }
  const idx = Math.floor(rem / 4194304) % 6;
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

/** Chuẩn hoá 1 dòng member từ Discord REST (members/search và
 *  members/{id} cùng shape { user, nick }) — hàm thuần để test. */
export function mapGuildMember(raw: any): GuildMemberHit | null {
  const u = raw?.user;
  if (!u?.id) return null;
  return {
    discordId: String(u.id),
    username: String(u.username || ""),
    displayName: String(raw?.nick || u.global_name || u.username || u.id),
    avatarUrl: discordAvatarUrl(String(u.id), u.avatar),
  };
}

type RestFetcher = (url: string, init?: any) => Promise<any>;

/** Cấu hình REST tối thiểu để web đọc guild: token bot + guild id
 *  trong settings (một nhà cấu hình ở web). Thiếu → null. */
async function discordRestConfig(): Promise<{ token: string; guildId: string } | null> {
  const s = await getSettings();
  const token = (s.discord_bot_token || "").trim();
  const guildId = (s.discord_guild_id || "").trim();
  if (!token || !/^\d{5,25}$/.test(guildId)) return null;
  return { token, guildId };
}

/** Tìm thành viên guild theo tên hiển thị/username — tối đa 20
 *  kết quả, bỏ tài khoản bot. Chưa cấu hình token/guild → lỗi rõ
 *  ràng (fail-closed, không bịa dữ liệu). */
export async function searchActivityGuildMembers(
  rawQuery: unknown,
  fetcher: RestFetcher = fetch as any,
): Promise<ActResult<{ rows: GuildMemberHit[] }>> {
  const q = String(rawQuery ?? "").trim().slice(0, 50);
  if (q.length < 2) return err("Nhập ít nhất 2 ký tự để tìm thành viên.");
  const cfg = await discordRestConfig();
  if (!cfg) return err("Chưa cấu hình token bot / ID server trên web — không tìm được thành viên server.");
  let rows: any;
  try {
    const res = await fetcher(
      `https://discord.com/api/v10/guilds/${cfg.guildId}/members/search?query=${encodeURIComponent(q)}&limit=20`,
      { headers: { Authorization: `Bot ${cfg.token}` }, signal: AbortSignal.timeout(8000) },
    );
    if (!res.ok) return err(`Discord trả lỗi ${res.status} khi tìm thành viên — thử lại sau.`);
    rows = await res.json().catch(() => null);
  } catch {
    return err("Không gọi được tới Discord để tìm thành viên — thử lại sau.");
  }
  if (!Array.isArray(rows)) return err("Discord trả dữ liệu lạ khi tìm thành viên.");
  const hits = rows
    .filter((r: any) => !r?.user?.bot)
    .map((r: any) => mapGuildMember(r))
    .filter((x: GuildMemberHit | null): x is GuildMemberHit => !!x);
  return { ok: true, data: { rows: hits } };
}

/** Chọn khách theo Discord ID dán trực tiếp: tra thông tin hiển
 *  thị trong guild (best effort qua REST), rồi tạo user bóng nếu
 *  chưa có (getOrCreateDiscordUser — đúng đường của bot). */
export async function resolveActivityCustomer(
  rawDiscordId: unknown,
  fetcher: RestFetcher = fetch as any,
): Promise<ActResult<{ customer: GuildMemberHit & { userId: number; inGuild: boolean } }>> {
  const discordId = String(rawDiscordId ?? "").replace(/\D/g, "");
  if (!/^\d{5,25}$/.test(discordId)) return err("Discord ID chưa đúng định dạng số.");
  let hit: GuildMemberHit | null = null;
  const cfg = await discordRestConfig();
  if (cfg) {
    try {
      const res = await fetcher(
        `https://discord.com/api/v10/guilds/${cfg.guildId}/members/${discordId}`,
        { headers: { Authorization: `Bot ${cfg.token}` }, signal: AbortSignal.timeout(8000) },
      );
      if (res.ok) hit = mapGuildMember(await res.json().catch(() => null));
    } catch { /* không tra được guild vẫn chọn theo ID được */ }
  }
  const existing = await prisma.user.findUnique({ where: { username: `dc_${discordId}` }, select: { fullName: true } });
  const name = hit?.displayName || existing?.fullName || discordId;
  const user = await getOrCreateDiscordUser(discordId, name === discordId ? "" : name);
  return {
    ok: true,
    data: {
      customer: {
        discordId,
        username: hit?.username || "",
        displayName: user.fullName || name,
        avatarUrl: hit?.avatarUrl || discordAvatarUrl(discordId, null),
        userId: user.id,
        inGuild: !!hit,
      },
    },
  };
}

/** Sản phẩm ĐANG BÁN cho form tạo đơn: sản phẩm active + gói
 *  active + giá > 0 (luật: không có giá bán được thì không hiện),
 *  bỏ gói Telegram (khu riêng, không bán qua Discord). */
export async function listActivitySellableProducts() {
  // LỌC NGHIÊM THEO SCOPE PREMIUM (Tín lệnh 2026-12-04: "Đơn
  // thường là đơn premium — chỉ hiện sản phẩm premium"): trước
  // đây hàm này lấy MỌI sản phẩm active của catalog web nên sản
  // phẩm Trang trí (có providerId) lẫn vào danh sách đơn thường
  // của form tạo đơn admin. Nay áp đúng productScopeWhere(
  // "premium") như các khu Premium khác: providerId NULL + giao
  // MANUAL/AUTO_STOCK — decor và sản phẩm mồ côi API bị loại ở
  // TẦNG API, không chỉ ẩn ở giao diện.
  const products = await prisma.premiumProduct.findMany({
    where: { active: true, ...productScopeWhere("premium") },
    orderBy: [{ sort: "asc" }, { id: "asc" }],
    select: {
      id: true, name: true, fulfillment: true,
      variants: {
        where: { active: true, price: { gt: 0 } },
        orderBy: [{ sort: "asc" }, { id: "asc" }],
        select: { id: true, name: true, price: true, providerGroup: true, outOfStock: true, stockQty: true },
      },
    },
  });
  // Số kho còn khả dụng cho gói AUTO_STOCK (dòng PremiumStock
  // AVAILABLE — cùng cách đếm với getActivityProduct) để form
  // hiện tình trạng kho trên từng hàng gói.
  const variantIds = products.flatMap((p) => p.variants.map((v) => v.id));
  const stockCounts = variantIds.length
    ? await prisma.premiumStock.groupBy({
        by: ["variantId", "status"],
        where: { variantId: { in: variantIds } },
        _count: true,
      })
    : [];
  const avail = new Map<number, number>();
  for (const row of stockCounts) {
    if (row.status === "AVAILABLE") avail.set(row.variantId, row._count);
  }
  return {
    rows: products
      .map((p) => ({
        id: p.id, name: p.name, fulfillment: p.fulfillment,
        variants: p.variants
          .filter((v) => !(v.providerGroup || "").startsWith("telegram_"))
          .map((v) => ({
            id: v.id, name: v.name, price: v.price,
            stockAvailable: avail.get(v.id) ?? 0,
            outOfStock: v.outOfStock, stockQty: v.stockQty,
          })),
      }))
      .filter((p) => p.variants.length > 0),
  };
}

/** TẠO ĐƠN TRANG TRÍ DISCORD (Tín lệnh 2026-11-30 22:33): loại
 *  đơn riêng của form tạo đơn — chọn BỘ SƯU TẬP → SẢN PHẨM thuộc
 *  bộ → SỐ LƯỢNG. Validate fail-closed phía server (không tin
 *  client khoá ô): bộ sưu tập phải là bộ Trang trí thật (slug
 *  "cc-"/"ss-" — mở lại cc- theo lệnh đính chính 2026-12-01
 *  08:19) và ĐANG BẬT (bộ tắt thủ công như "Custom" của nguồn
 *  bị từ chối như bộ không hợp lệ); sản phẩm phải là sản phẩm
 *  Trang trí (có provider, đang bán) và thuộc ĐÚNG bộ sưu tập
 *  đã chọn; gói phải thuộc đúng sản phẩm và đang bán. Tiền/trạng thái do ĐÚNG lõi dùng
 *  chung tính như đơn thường (createDiscordPendingOrder — có
 *  assertSubsavrSellable ở lõi). Dùng chung cho form ADMIN (qua
 *  createActivityOrder khi orderKind = "decor") và form STAFF
 *  (route staff gọi thẳng, actor là nhân viên mang phiên). */
export async function createActivityDecorOrder(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ code: string; total: number; status: string }>> {
  const discordId = String(input.discordId ?? "").replace(/\D/g, "");
  if (!/^\d{5,25}$/.test(discordId)) return err("Chưa chọn khách (Discord ID không hợp lệ).");
  const collectionId = intOrNull(input.collectionId);
  if (!collectionId) return err("Chưa chọn bộ sưu tập.");
  const productId = intOrNull(input.productId);
  if (!productId) return err("Chưa chọn sản phẩm.");
  const variantId = intOrNull(input.variantId);
  if (!variantId) return err("Chưa chọn gói.");
  const qtyRaw = intOrNull(input.qty);
  if (!qtyRaw || qtyRaw < 1 || qtyRaw > 999) return err("Số lượng phải từ 1 tới 999.");
  const collection = await prisma.premiumCategory.findUnique({
    where: { id: collectionId }, select: { id: true, name: true, slug: true, active: true },
  });
  if (!collection || !isCollectionCategorySlug(collection.slug) || !collection.active) return err("Bộ sưu tập không hợp lệ.");
  const product = await prisma.premiumProduct.findUnique({
    where: { id: productId },
    select: { id: true, name: true, active: true, providerId: true, categoryId: true },
  });
  if (!product) return err("Sản phẩm không tồn tại.");
  if (product.providerId === null) return err("Sản phẩm đã chọn không phải sản phẩm Trang trí Discord — hãy dùng loại đơn thường cho sản phẩm này.");
  if (product.categoryId !== collectionId) return err("Sản phẩm không thuộc bộ sưu tập đã chọn — chọn lại sản phẩm thuộc đúng bộ sưu tập.");
  if (!product.active) return err("Sản phẩm này đang tắt bán.");
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: variantId }, select: { productId: true, active: true, name: true },
  });
  if (!variant) return err("Gói sản phẩm không tồn tại.");
  if (variant.productId !== productId) return err("Gói không thuộc sản phẩm đã chọn — chọn lại gói thuộc đúng sản phẩm.");
  if (!variant.active) return err("Gói này đang tắt bán.");
  const discordName = String(input.discordName ?? "").trim().slice(0, 100);
  let order: any;
  try {
    order = await createDiscordPendingOrder({
      discordId,
      discordName,
      variantId,
      qty: qtyRaw,
      viaBot: true,
    });
  } catch (e: any) {
    return err(String(e?.message || e).slice(0, 300));
  }
  // Cờ cho poller bot: gửi tin chọn cổng + thẻ quản lý như đơn bot tạo.
  await saveDiscordMeta(order.id, { viaMiniApp: true, needsPayChoice: true }).catch(() => {});
  await activityAudit(admin, "activity.order.create", "premium_order", order.id,
    `Tạo đơn TRANG TRÍ ${order.code} qua Mini App cho khách ${discordId} (${discordName || "—"}): bộ sưu tập "${collection.name}" (#${collection.id}), sản phẩm "${product.name}" (#${productId}), gói #${variantId} × ${qtyRaw}, tổng ${order.total}đ, trạng thái ${order.status}.`);
  // Hướng dẫn thanh toán vào ticket Mua hàng của khách (Tín
  // lệnh 2026-12-04 10:04): xếp hàng PaymentNoticeJob cho bot
  // ticket — fail-soft, không làm hỏng kết quả tạo đơn.
  await queueOrderPaymentNotice({
    kind: "PREMIUM",
    orderCode: order.code,
    customerDiscordId: discordId,
    payload: {
      productName: product.name, variantName: variant.name || "", collectionName: collection.name,
      quantity: qtyRaw, totalVnd: order.total,
      checkoutUrl: `https://punistore.com/checkout/${order.code}`, decor: true,
    },
  });
  return { ok: true, data: { code: order.code, total: order.total, status: order.status } };
}

/** Xếp hàng PaymentNoticeJob (DB bot) để bot ticket gửi hướng
 *  dẫn thanh toán vào ticket Mua hàng đang mở của khách — khách
 *  không có ticket thì bot DM như đường cũ (Tín lệnh 2026-12-04
 *  10:04). Hàm ghi job đã fail-soft sẵn (chỉ trả false khi lỗi);
 *  ở đây nuốt thêm mọi lỗi để tạo đơn không bao giờ chết vì tin
 *  thông báo. */
async function queueOrderPaymentNotice(input: {
  kind: "PREMIUM" | "BOOST";
  orderCode: string;
  customerDiscordId: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  await createPuniPaymentNoticeJob(input).catch(() => false);
}

/** Gói Boost ĐANG BÁN cho form tạo đơn (staff + admin dùng
 *  chung): đúng bảng 200 gói hiện hành (1/3 tháng × số boost
 *  chẵn 2–200) kèm cờ tạm hết hàng theo tổ hợp từ CÙNG hàm
 *  availability của trang bán (boost-stock, fail-soft: lỗi
 *  kiểm tra -> coi như còn hàng, tầng tạo đơn kiểm lại). */
export async function listActivityBoostSellable(): Promise<{
  packages: { id: number; name: string; boosts: number; months: number; priceVnd: number; outOfStock: boolean }[];
}> {
  const pkgs = await listPuniBoostPackages(true);
  const { getBoostAvailabilityForPackages } = await import("./boost-stock");
  const flags = await getBoostAvailabilityForPackages(pkgs).catch(() => null);
  return {
    packages: pkgs.map((p, i) => ({
      id: p.id, name: p.name, boosts: p.boosts, months: p.months, priceVnd: p.priceVnd,
      outOfStock: flags ? !flags[i] : false,
    })),
  };
}

/** TẠO ĐƠN BOOST (BST) cho khách từ form tạo đơn staff/admin
 *  (Tín lệnh 2026-12-03 19:31): trước đây form chỉ có đơn
 *  thường + đơn Trang trí. Đi ĐÚNG máy tạo đơn boost hiện hành
 *  của web (createPuniBoostOrder): gói lấy từ bảng gói thật
 *  (server tự tính tiền từ gói, không tin client), invite được
 *  validate ở lõi (chẵn 2..200 theo gói, đúng định dạng), đơn
 *  BST ở trạng thái chờ thanh toán — khách trả ở trang checkout
 *  như đơn boost tự mua, tiền về thì fulfil Veyra → SubSavr
 *  như thường. KHÔNG dựng đường đơn boost song song. Số lượng
 *  khoá 1 như luật boost hiện hành (mỗi gói đã là 1 tổ hợp
 *  tháng × số boost trọn). */
export async function createActivityBoostOrder(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ code: string; total: number; status: string }>> {
  const discordId = String(input.discordId ?? "").replace(/\D/g, "");
  if (!/^\d{5,25}$/.test(discordId)) return err("Chưa chọn khách (Discord ID không hợp lệ).");
  const packageId = intOrNull(input.packageId);
  if (!packageId) return err("Chưa chọn gói Boost.");
  const invite = String(input.invite ?? "").trim();
  if (!invite) return err("Chưa nhập link invite server của khách.");
  const discordName = String(input.discordName ?? "").trim().slice(0, 100);
  let order: Awaited<ReturnType<typeof createPuniBoostOrder>>;
  try {
    order = await createPuniBoostOrder({
      discordId,
      username: discordName || discordId,
      packageId,
      invite,
      quantity: 1,
    });
  } catch (e: any) {
    return err(String(e?.message || e).slice(0, 300));
  }
  const total = Number(order.payableVnd ?? order.totalVnd ?? 0) || 0;
  await activityAudit(admin, "activity.order.create", "boost_order", order.orderCode,
    `Tạo đơn BOOST ${order.orderCode} qua Mini App cho khách ${discordId} (${discordName || "—"}): gói "${order.packageName}" (#${packageId}, ${order.boosts} boost · ${order.months} tháng), tổng ${total}đ, trạng thái ${order.status}.`);
  // Hướng dẫn thanh toán vào ticket Mua hàng của khách (Tín
  // lệnh 2026-12-04 10:04) — như đơn Premium/Trang trí.
  await queueOrderPaymentNotice({
    kind: "BOOST",
    orderCode: order.orderCode,
    customerDiscordId: discordId,
    payload: {
      packageName: order.packageName, boosts: order.boosts, months: order.months,
      totalVnd: total, checkoutUrl: `https://punistore.com/checkout/${order.orderCode}`,
    },
  });
  return { ok: true, data: { code: order.orderCode, total, status: order.status } };
}

/** Tạo đơn Discord từ Mini App admin: validate fail-closed ở đây,
 *  tiền/trạng thái do ĐÚNG lõi bot tính (createDiscordPendingOrder
 *  — giá gói → flash → reseller → mã, nguồn DISCORD). KHÔNG trừ ví.
 *  Form gửi orderKind = "decor" -> đi đường riêng theo bộ sưu tập
 *  (createActivityDecorOrder); orderKind = "boost" -> đơn Boost
 *  BST (createActivityBoostOrder); không gửi = đơn thường như cũ. */
export async function createActivityOrder(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ code: string; total: number; status: string }>> {
  if (String(input.orderKind ?? "") === "decor") return createActivityDecorOrder(admin, input);
  if (String(input.orderKind ?? "") === "boost") return createActivityBoostOrder(admin, input);
  const discordId = String(input.discordId ?? "").replace(/\D/g, "");
  if (!/^\d{5,25}$/.test(discordId)) return err("Chưa chọn khách (Discord ID không hợp lệ).");
  const variantId = intOrNull(input.variantId);
  if (!variantId) return err("Chưa chọn gói.");
  // Kiểm gói ↔ sản phẩm (Tín lệnh 2026-11-30 20:36 EST — đồng
  // nhất form tạo đơn phía staff): form gửi kèm productId đã chọn
  // thì gói PHẢI thuộc đúng sản phẩm đó, không tin client. Đường
  // gọi cũ không gửi productId -> bỏ qua như trước.
  const productId = intOrNull(input.productId);
  if (productId) {
    const vRow = await prisma.premiumVariant.findUnique({ where: { id: variantId }, select: { productId: true } });
    if (!vRow) return err("Gói sản phẩm không tồn tại.");
    if (vRow.productId !== productId) return err("Gói không thuộc sản phẩm đã chọn — chọn lại gói thuộc đúng sản phẩm.");
  }
  const qtyRaw = intOrNull(input.qty);
  if (!qtyRaw || qtyRaw < 1 || qtyRaw > 999) return err("Số lượng phải từ 1 tới 999.");
  const discordName = String(input.discordName ?? "").trim().slice(0, 100);
  let order: any;
  try {
    order = await createDiscordPendingOrder({
      discordId,
      discordName,
      variantId,
      qty: qtyRaw,
      viaBot: true,
    });
  } catch (e: any) {
    return err(String(e?.message || e).slice(0, 300));
  }
  // Cờ cho poller bot: gửi tin chọn cổng + thẻ quản lý như đơn bot tạo.
  await saveDiscordMeta(order.id, { viaMiniApp: true, needsPayChoice: true }).catch(() => {});
  await activityAudit(admin, "activity.order.create", "premium_order", order.id,
    `Tạo đơn ${order.code} qua Mini App cho khách ${discordId} (${discordName || "—"}): gói #${variantId} × ${qtyRaw}, tổng ${order.total}đ, trạng thái ${order.status}.`);
  // Hướng dẫn thanh toán vào ticket Mua hàng của khách (Tín
  // lệnh 2026-12-04 10:04) — như đơn Trang trí/Boost.
  const noticeVariant = await prisma.premiumVariant.findUnique({
    where: { id: variantId }, select: { name: true, product: { select: { name: true } } },
  }).catch(() => null);
  await queueOrderPaymentNotice({
    kind: "PREMIUM",
    orderCode: order.code,
    customerDiscordId: discordId,
    payload: {
      productName: noticeVariant?.product?.name || "Sản phẩm", variantName: noticeVariant?.name || "",
      collectionName: "", quantity: qtyRaw, totalVnd: order.total,
      checkoutUrl: `https://punistore.com/checkout/${order.code}`, decor: false,
    },
  });
  return { ok: true, data: { code: order.code, total: order.total, status: order.status } };
}

/* ---------------- J.2 Sticky (Tín lệnh 2026-11-28 16:56) ----------------
 * Quản lý sticky ngay trong Mini App: ghi vào ĐÚNG setting
 * `discord_stickies` mà bot đang đọc — khoá này nằm trong bảng
 * Setting của DB BOT (puni_store) qua get/setPuniRawSetting, dùng
 * chung với trang Sticky ở dashboard (lib discord-sticky mô tả định
 * dạng). SỬA 2026-12-01: trước đây các hàm này ghi nhầm vào Setting
 * của DB WEB nên bot (chỉ đọc DB riêng) không bao giờ thấy cấu hình
 * — đó là gốc lỗi "tạo sticky nhưng bot không gửi"; nay MỘT nhà duy
 * nhất ở DB bot, bot áp dụng ở lần ghim kế tiếp. Validate theo đúng
 * luật của dashboard (sticky/actions.ts): ID kênh số Discord;
 * message cần nội dung ≤1000; embed cần tiêu đề + nội dung, màu hex
 * #rrggbb, ảnh https. Chỉ ghi phần của THỂ LOẠI ĐANG CHỌN, giữ phần
 * thể loại còn lại + msgId + cờ off của entry cũ như dashboard.
 * Sticky KHÔNG có lịch sử/nhật ký trong lõi → trang gồm 2 tab Danh
 * sách | Tạo mới. */

const STICKIES_SETTING_KEY = "discord_stickies";

async function loadStickiesMap() {
  const { getPuniRawSetting } = await import("./puni-store-db");
  return parseStickies(await getPuniRawSetting(STICKIES_SETTING_KEY));
}

async function storeStickiesMap(map: ReturnType<typeof parseStickies>) {
  const { setPuniRawSetting } = await import("./puni-store-db");
  await setPuniRawSetting(STICKIES_SETTING_KEY, JSON.stringify(map));
}

export type StickySavePlan =
  | { ok: true; channelId: string; kind: "message" | "embed"; content?: string; embed?: StickyEntry["embed"] }
  | { ok: false; error: string };

/** Validate thuần form sticky (cùng luật dashboard) — test được. */
export function planStickySave(input: Record<string, unknown>): StickySavePlan {
  const channelId = String(input.channelId ?? "").replace(/\D/g, "");
  if (!/^\d{5,25}$/.test(channelId)) return { ok: false, error: "ID kênh chưa đúng định dạng số Discord." };
  const kind = input.kind === "embed" ? "embed" : "message";
  if (kind === "message") {
    const content = String(input.content ?? "").trim();
    if (!content) return { ok: false, error: "Nội dung sticky không được để trống." };
    return { ok: true, channelId, kind, content: content.slice(0, 1000) };
  }
  const title = String(input.embedTitle ?? "").trim();
  const description = String(input.embedDescription ?? "").trim();
  if (!title || !description) return { ok: false, error: "Sticky dạng embed cần có tiêu đề và nội dung." };
  const colorRaw = String(input.embedColor ?? "").trim();
  const color = colorRaw ? parseStickyColor(colorRaw) : null;
  if (colorRaw && color === null) return { ok: false, error: "Màu embed phải là mã hex dạng #rrggbb." };
  const image = String(input.embedImage ?? "").trim();
  if (image && !/^https:\/\/\S+$/i.test(image)) return { ok: false, error: "Ảnh embed phải là URL https." };
  const footer = String(input.embedFooter ?? "").trim();
  return {
    ok: true, channelId, kind,
    embed: {
      title: title.slice(0, 256),
      description: description.slice(0, 4000),
      ...(color !== null ? { color } : {}),
      ...(image ? { image: image.slice(0, 600) } : {}),
      ...(footer ? { footer: footer.slice(0, 200) } : {}),
    },
  };
}

export async function listActivityStickies() {
  const map = await loadStickiesMap();
  const rows = Object.entries(map)
    .map(([channelId, st]) => ({
      channelId,
      kind: st.kind === "embed" ? "embed" : "message",
      summary: st.kind === "embed" ? (st.embed?.title || "(embed)") : String(st.content || "").slice(0, 120),
      off: !!st.off,
      hasPosted: !!st.msgId,
      content: st.content || "",
      embed: st.embed || null,
    }))
    .sort((a, b) => a.channelId.localeCompare(b.channelId));
  return { rows };
}

export async function saveActivitySticky(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ channelId: string; created: boolean }>> {
  const plan = planStickySave(input);
  if (!plan.ok) return err(plan.error);
  const map = await loadStickiesMap();
  const prev = map[plan.channelId];
  const entry: StickyEntry = { kind: plan.kind, msgId: prev?.msgId || "", ...(prev?.off ? { off: true } : {}) };
  if (plan.kind === "message") {
    entry.content = plan.content;
    if (prev?.embed) entry.embed = prev.embed;
  } else {
    entry.embed = plan.embed;
    if (prev?.content) entry.content = prev.content;
  }
  map[plan.channelId] = entry;
  await storeStickiesMap(map);
  await activityAudit(admin, "activity.sticky.save", "channel", plan.channelId,
    `${prev ? "Sửa" : "Tạo"} sticky (${plan.kind}) cho kênh ${plan.channelId} qua Mini App.`);
  return { ok: true, data: { channelId: plan.channelId, created: !prev } };
}

/** Bật/tắt tạm sticky: giữ entry + nội dung + msgId, bot tôn trọng
 *  cờ off ở handleStickyMessage (ngừng ghim lại tới khi bật lại). */
export async function toggleActivitySticky(
  admin: ActivityAdmin,
  rawChannelId: unknown,
  rawOff: unknown,
): Promise<ActResult<{ channelId: string; off: boolean }>> {
  const channelId = String(rawChannelId ?? "").replace(/\D/g, "");
  if (!/^\d{5,25}$/.test(channelId)) return err("ID kênh không hợp lệ.");
  const map = await loadStickiesMap();
  const prev = map[channelId];
  if (!prev) return err("Kênh này không có sticky.");
  const off = rawOff === true;
  if (off) prev.off = true; else delete prev.off;
  map[channelId] = prev;
  await storeStickiesMap(map);
  await activityAudit(admin, "activity.sticky.toggle", "channel", channelId,
    `${off ? "Tắt tạm" : "Bật lại"} sticky kênh ${channelId} qua Mini App.`);
  return { ok: true, data: { channelId, off } };
}

/** Xoá sticky: bot ngừng ghim lại từ lần kế tiếp (tin sticky cũ đã
 *  đăng trong kênh không tự biến mất — như dashboard). */
export async function deleteActivitySticky(
  admin: ActivityAdmin,
  rawChannelId: unknown,
): Promise<ActResult<{ channelId: string }>> {
  const channelId = String(rawChannelId ?? "").replace(/\D/g, "");
  if (!/^\d{5,25}$/.test(channelId)) return err("ID kênh không hợp lệ.");
  const map = await loadStickiesMap();
  if (!map[channelId]) return err("Kênh này không có sticky.");
  delete map[channelId];
  await storeStickiesMap(map);
  await activityAudit(admin, "activity.sticky.delete", "channel", channelId,
    `Xoá sticky của kênh ${channelId} qua Mini App.`);
  return { ok: true, data: { channelId } };
}

/* ---------------- J.3 Giveaway (Tín lệnh 2026-11-28 16:56) ----------------
 * Mini App dùng ĐÚNG cơ chế của dashboard web:
 *  - Tạo mới: ghi yêu cầu vào setting `discord_giveaway_requests`,
 *    poller của bot (processGiveawayRequests) đăng tin + tạo bản
 *    ghi DiscordGiveaway — Mini App KHÔNG có client Discord.
 *  - Kết thúc sớm: rút endsAt về hiện tại (updateGiveaway) —
 *    pollDueGiveaways của bot tự rút thăm + công bố.
 *  - Quay lại: ghi vào setting `discord_giveaway_rerolls`, bot
 *    processGiveawayRerolls xử lý.
 *  - Người tham gia: đọc reactions emoji tham gia (mới + 🎉 cũ)
 *    qua Discord REST bằng bot token trong settings (cùng cách
 *    trang dashboard). */

export async function listActivityGiveaways() {
  const s = await getSettings();
  const guildId = (s.discord_guild_id || "").trim();
  const all = guildId ? await listGiveaways(guildId, 50) : [];
  const shape = (g: (typeof all)[number]) => ({
    id: g.id,
    prize: g.prize,
    channelId: g.channelId,
    messageId: g.messageId,
    status: g.status,
    winnerCount: g.winnerCount,
    endsAt: g.endsAt.toISOString(),
    createdAt: g.createdAt.toISOString(),
    hostName: g.hostName || "",
    sponsor: g.sponsor || "",
    requirement: g.requirement || "",
    winners: giveawayWinnersOf(g),
  });
  let pending: { prize: string; channelId: string; winnerCount: number }[] = [];
  try {
    const raw = JSON.parse(s.discord_giveaway_requests || "[]");
    if (Array.isArray(raw)) {
      pending = raw.map((r: any) => ({
        prize: String(r?.prize || ""),
        channelId: String(r?.channelId || ""),
        winnerCount: Number(r?.winnerCount) || 1,
      }));
    }
  } catch { pending = []; }
  return {
    running: all.filter((g) => g.status === "RUNNING").map(shape),
    ended: all.filter((g) => g.status !== "RUNNING").map(shape),
    pending,
  };
}

export async function createActivityGiveaway(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ prize: string }>> {
  const s = await getSettings();
  if (!(s.discord_guild_id || "").trim()) return err("Shop chưa cấu hình server Discord (Guild ID).");
  if (!(s.discord_bot_token || "").trim()) return err("Shop chưa cấu hình bot Discord — bot cần đăng tin giveaway.");
  const prize = String(input.prize ?? "").trim().slice(0, 200);
  if (!prize) return err("Giải thưởng không được để trống.");
  const channelId = String(input.channelId ?? "").replace(/\D/g, "");
  if (!/^\d{5,25}$/.test(channelId)) return err("ID kênh chưa đúng định dạng số Discord.");
  const durationMs = parseGiveawayDuration(String(input.duration ?? ""));
  if (!durationMs) return err("Thời lượng chưa đúng — nhập dạng 30m, 2h, 1d hoặc 1d12h (tối đa 30 ngày).");
  const winnerCount = Math.min(20, Math.max(1, Math.floor(Number(input.winnerCount) || 1)));
  const roleRaw = String(input.roleId ?? "").replace(/\D/g, "");
  const roleId = /^\d{5,25}$/.test(roleRaw) ? roleRaw : null;
  const requirement = String(input.requirement ?? "").trim().slice(0, 300) || null;
  const sponsor = String(input.sponsor ?? "").trim().slice(0, 200) || null;
  let queue: unknown[] = [];
  try {
    const raw = JSON.parse(s.discord_giveaway_requests || "[]");
    if (Array.isArray(raw)) queue = raw;
  } catch { queue = []; }
  queue.push({
    id: randomUUID(),
    prize,
    channelId,
    durationMs,
    winnerCount,
    hostId: admin.discordId,
    hostName: admin.username || admin.discordId,
    roleId,
    requirement,
    sponsor,
    at: Date.now(),
  });
  await setSetting("discord_giveaway_requests", JSON.stringify(queue.slice(-50)));
  await activityAudit(admin, "activity.giveaway.create_request", "giveaway", channelId,
    `Tạo yêu cầu giveaway "${prize}" ở kênh ${channelId} (${winnerCount} người thắng) qua Mini App — chờ bot đăng.`);
  return { ok: true, data: { prize } };
}

/** Kết thúc sớm: rút endsAt về hiện tại — poller bot tự rút thăm. */
export async function endActivityGiveaway(
  admin: ActivityAdmin,
  rawId: unknown,
): Promise<ActResult<{ id: number }>> {
  const id = Math.floor(Number(rawId) || 0);
  if (!id) return err("Thiếu mã giveaway.");
  const g = await getGiveawayById(id);
  if (!g) return err("Không tìm thấy giveaway này.");
  if (g.status !== "RUNNING") return err("Giveaway này đã kết thúc.");
  await updateGiveaway(id, { endsAt: new Date() });
  await activityAudit(admin, "activity.giveaway.end", "giveaway", String(id),
    `Kết thúc sớm giveaway #${id} "${g.prize}" qua Mini App — bot sẽ rút thăm ngay.`);
  return { ok: true, data: { id } };
}

/** Quay lại: ghi yêu cầu vào hàng đợi reroll cho bot xử lý. */
export async function rerollActivityGiveaway(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ id: number; count: number }>> {
  const id = Math.floor(Number(input.id) || 0);
  if (!id) return err("Thiếu mã giveaway.");
  const g = await getGiveawayById(id);
  if (!g) return err("Không tìm thấy giveaway này.");
  if (g.status !== "ENDED") return err("Chỉ quay lại được giveaway đã kết thúc.");
  const count = Math.min(20, Math.max(1, Math.floor(Number(input.count) || 1)));
  const s = await getSettings();
  let queue: unknown[] = [];
  try {
    const raw = JSON.parse(s.discord_giveaway_rerolls || "[]");
    if (Array.isArray(raw)) queue = raw;
  } catch { queue = []; }
  queue.push({ giveawayId: id, count, at: Date.now() });
  await setSetting("discord_giveaway_rerolls", JSON.stringify(queue.slice(-50)));
  await activityAudit(admin, "activity.giveaway.reroll", "giveaway", String(id),
    `Yêu cầu quay lại giveaway #${id} "${g.prize}" (${count} người) qua Mini App — chờ bot xử lý.`);
  return { ok: true, data: { id, count } };
}

/** Người tham gia: reactions emoji tham gia trên tin giveaway qua
 *  Discord REST (cùng cách dashboard) — gộp emoji "button" mới và
 *  🎉 của giveaway trước đợt đổi diện, khử trùng theo user id.
 *  fetcher tách ra để test bằng fetcher giả. */
export async function listActivityGiveawayParticipants(
  rawId: unknown,
  fetcher: typeof fetch = fetch,
): Promise<ActResult<{ rows: { discordId: string; username: string; displayName: string; avatarUrl: string | null }[] }>> {
  const id = Math.floor(Number(rawId) || 0);
  if (!id) return err("Thiếu mã giveaway.");
  const g = await getGiveawayById(id);
  if (!g) return err("Không tìm thấy giveaway này.");
  if (!g.messageId) return err("Giveaway chưa có tin nhắn trên Discord.");
  const s = await getSettings();
  const token = (s.discord_bot_token || "").trim();
  if (!token) return err("Shop chưa cấu hình bot Discord.");
  try {
    const byId = new Map<string, { discordId: string; username: string; displayName: string; avatarUrl: string | null }>();
    for (const key of [GIVEAWAY_EMOJI_KEY, GIVEAWAY_LEGACY_EMOJI]) {
      const res = await fetcher(
        `https://discord.com/api/v10/channels/${g.channelId}/messages/${g.messageId}/reactions/${encodeURIComponent(key)}?limit=100`,
        { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(8000) },
      );
      if (!res.ok) {
        if (key === GIVEAWAY_EMOJI_KEY) return err("Không đọc được danh sách tham gia từ Discord.");
        continue;
      }
      const users = (await res.json()) as any[];
      for (const u of Array.isArray(users) ? users : []) {
        if (!u || !u.id || u.bot) continue;
        const discordId = String(u.id);
        if (byId.has(discordId)) continue;
        byId.set(discordId, {
          discordId,
          username: String(u.username || ""),
          displayName: String(u.global_name || u.username || u.id),
          avatarUrl: discordAvatarUrl(discordId, u.avatar ? String(u.avatar) : null),
        });
      }
    }
    return { ok: true, data: { rows: [...byId.values()] } };
  } catch {
    return err("Không đọc được danh sách tham gia từ Discord.");
  }
}

/* ---------------- J.4 Dọn kênh Clean/Nuke (Tín lệnh 2026-11-28) ----------------
 * Mini App KHÔNG có client Discord → ghi yêu cầu vào bảng
 * DiscordModRequest (lib discord-mod-requests), poller của bot
 * nhặt + thực thi + ghi kết quả. Xác nhận 2 lớp nằm ở SPA (chọn
 * lệnh → khối cảnh báo → gõ/bấm xác nhận) VÀ ở lib: planModRequest
 * từ chối mọi yêu cầu thiếu cờ confirm (fail-closed). Lịch sử =
 * các yêu cầu từ Mini App; lệnh slash /clear /nuke của bot chỉ ghi
 * vào kênh mod-log trên Discord (postModLog), không có bản ghi
 * truy vấn được từ web nên không gộp vào đây. */

export async function createActivityModRequest(
  admin: ActivityAdmin,
  input: Record<string, unknown>,
): Promise<ActResult<{ id: number; kind: string }>> {
  const plan = planModRequest(input);
  if (!plan.ok) return err(plan.error);
  const row = await createModRequest(plan, { discordId: admin.discordId, name: admin.username });
  await activityAudit(admin, "activity.modrequest.create", "channel", plan.channelId,
    `Yêu cầu ${plan.kind}${plan.kind === "CLEAN" ? ` (${plan.amount} tin)` : ""} kênh ${plan.channelId} qua Mini App — chờ bot thực thi (yêu cầu #${row.id}).`);
  return { ok: true, data: { id: row.id, kind: plan.kind } };
}

export async function listActivityModRequests() {
  const rows = await listModRequests(50);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      channelId: r.channelId,
      channelName: r.channelName || "",
      amount: r.amount,
      requestedBy: r.requestedBy,
      requestedByName: r.requestedByName || "",
      status: r.status,
      result: r.result || "",
      newChannelId: r.newChannelId || "",
      createdAt: r.createdAt.toISOString(),
      doneAt: r.doneAt ? r.doneAt.toISOString() : "",
    })),
  };
}

/* ---------------- J.5 Huỷ đơn (Tín lệnh 2026-11-28 16:58) ----------------
 * Semantics theo lõi sẵn có, KHÔNG chế mới:
 *  - Nhánh CHƯA trả tiền bám cancelDiscordOrder (discord-shop):
 *    chỉ đơn chờ thanh toán mới huỷ thẳng; phiên PurchasePayment
 *    đang PENDING đi kèm → CANCELED; cổng đã claim bị vô hiệu vì
 *    claimOrderGateway/activateSettledDiscordOrders đều đòi
 *    AWAITING_PAYMENT — tiền đến SAU khi huỷ rơi vào "Chờ đối
 *    soát" như luật hiện hành, không tự giao hàng.
 *  - Nhánh ĐÃ nhận tiền (PAID chưa giao) dùng hình claim
 *    CAS của refund-ledger (updateMany theo trạng thái cũ) nhưng
 *    TUYỆT ĐỐI không đi qua refundPremiumOrder: không cộng ví,
 *    không hoàn tự động — thay vào đó ghi dấu đối soát thủ công
 *    bằng ĐÚNG cơ chế recordDiscordManualReview (cờ payManualReview
 *    trên meta → hiện ở chi tiết đơn + mục Chờ đối soát).
 *  - updatePremiumOrderManual (premium-order-ops) cố ý KHÔNG có
 *    CANCELED trong whitelist ("hoàn tiền chỉ đi qua luồng huỷ
 *    riêng") nên không dùng cho thao tác này.
 * DELIVERED/COMPLETED/WARRANTY/REFUNDED/CANCELED: không huỷ. */

export async function cancelActivityOrder(
  admin: ActivityAdmin,
  rawCode: unknown,
  rawReason?: unknown,
): Promise<ActResult<{ code: string; wasPaid: boolean; sessionCanceled: boolean }>> {
  const code = String(rawCode ?? "").trim().toUpperCase();
  if (!code) return err("Thiếu mã đơn.");
  const reason = String(rawReason ?? "").trim().slice(0, 500);
  const order = await prisma.premiumOrder.findUnique({ where: { code } });
  if (!order) return err("Không tìm thấy đơn này.");
  const from = order.status;
  const unpaid = from === "PENDING" || from === "AWAITING_PAYMENT";
  const paid = from === "PAID";
  if (!unpaid && !paid) {
    return err(`Đơn đang ở trạng thái ${from} — chỉ huỷ được đơn chưa giao (chờ thanh toán hoặc đã nhận tiền chưa giao).`);
  }
  const stamp = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const noteLine = `[Huỷ qua Mini App ${stamp} bởi ${admin.username}]${reason ? ` ${reason}` : ""}`;
  const adminNote = [order.adminNote || "", noteLine].filter(Boolean).join("\n").slice(0, MAX_NOTE_CHARS);
  // Claim CAS theo đúng trạng thái vừa đọc — trạng thái đã đổi
  // dưới tay thì dừng, không ghi đè.
  const claim = await prisma.premiumOrder.updateMany({
    where: { id: order.id, status: from as never },
    data: { status: "CANCELED", adminNote },
  });
  if (claim.count === 0) return err("Đơn vừa đổi trạng thái — tải lại chi tiết đơn rồi thử lại.");

  let sessionCanceled = false;
  if (unpaid) {
    // Vô hiệu phiên thanh toán đang mở + gỡ khoá chọn cổng: tiền
    // đến sau thời điểm này không khớp được đơn đã huỷ.
    if (order.purchasePaymentId) {
      const pp = await prisma.purchasePayment.updateMany({
        where: { id: order.purchasePaymentId, status: "PENDING" },
        data: { status: "CANCELED" },
      });
      sessionCanceled = pp.count > 0;
    }
    const meta = (() => { try { return JSON.parse(order.discordMeta || "{}"); } catch { return {}; } })();
    if (meta && typeof meta === "object" && "payChoice" in meta) {
      await saveDiscordMeta(order.id, { payChoice: undefined }).catch(() => {});
    }
    if ("needsPayChoice" in (meta || {})) {
      await saveDiscordMeta(order.id, { needsPayChoice: undefined }).catch(() => {});
    }
  } else {
    // ĐÃ NHẬN TIỀN: ghi dấu cần hoàn tiền THỦ CÔNG qua cơ chế đối
    // soát sẵn có — không hoàn tự động, không cộng ví.
    await recordDiscordManualReview({
      userId: order.userId,
      amountVnd: order.total,
      ref: order.code,
      orderId: order.id,
      ...(order.purchasePaymentId ? { purchasePaymentId: order.purchasePaymentId } : {}),
      note: `Huỷ đơn ĐÃ NHẬN TIỀN qua Mini App bởi ${admin.username} — tiền KHÔNG tự hoàn: cần hoàn tiền thủ công cho khách rồi xử lý ở mục Chờ đối soát.${reason ? ` Lý do huỷ: ${reason}` : ""}`,
    });
  }
  await activityAudit(admin, "activity.order.cancel", "premiumOrder", String(order.id),
    `Huỷ đơn ${order.code} từ trạng thái ${from}${paid ? " (ĐÃ NHẬN TIỀN — không tự hoàn, đã ghi dấu đối soát hoàn thủ công)" : ""}${unpaid && sessionCanceled ? " + huỷ phiên thanh toán đang mở" : ""} qua Mini App.${reason ? ` Lý do: ${reason}` : ""}`);
  return { ok: true, data: { code: order.code, wasPaid: paid, sessionCanceled } };
}

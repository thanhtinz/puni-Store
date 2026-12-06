// CATALOG HỢP NHẤT phía BOT (Tín chốt 2026-12-04 21:15):
// danh mục + sản phẩm + gói của shop sống ở MỘT nhà duy nhất
// là DB web (bảng Premium*). Module này ĐỌC (chỉ đọc) catalog
// đó bằng pg Pool riêng (env WEB_CATALOG_DATABASE_URL) và trả
// ĐÚNG shape CatalogProduct của lib/shop để các bề mặt bot
// (/taodon, /feedback, AI chat) dùng chung một nguồn với web.
// id Int của web xuất thành chuỗi; giá Int -> BigInt; số kho
// còn = PremiumStock AVAILABLE của gói thuộc sản phẩm
// AUTO_STOCK (họ còn lại để 0 — giao tay/API không theo kho
// dòng). Giá gói trả về là giá ĐÃ áp Flash Sale khi có đợt đang
// chạy ở DB web (fetchActiveFlashSale bên dưới — cùng định nghĩa
// với web) để hiển thị khớp số tiền đơn. Chưa cấu hình URL hoặc
// lỗi đọc -> null, caller lùi về catalog riêng của DB bot
// (fail-soft, không sập bot).
import { Pool } from "pg";
import { getConfig } from "./env";
import { warn } from "./logger";
import { listCatalog, type CatalogProduct } from "./shop";
import {
  applyFlashAmount,
  clampFlashPercent,
  flashPercentForProduct,
  flashRemainingWithUsage,
  type FlashSaleDeal,
} from "./flash-core";
import type { PrismaClient } from "@prisma/client";

export type { FlashSaleDeal };

let pool: Pool | null = null;

function getWebPool(): Pool | null {
  const url = getConfig().webCatalogDatabaseUrl;
  if (!url) return null;
  if (!pool) {
    pool = new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 30_000 });
    pool.on("error", (e) => warn("web-catalog", `Pool DB web lỗi: ${e.message}`));
  }
  return pool;
}

export function webCatalogConfigured(): boolean {
  return !!getConfig().webCatalogDatabaseUrl;
}

/** DB web có ĐỌC ĐƯỢC ngay lúc này không (pool đã cấu hình + truy
 *  vấn thử thành công) — board Flash Sale dùng để phân biệt
 *  "chắc chắn không có đợt đang chạy" với "đang đọc lỗi" (lỗi thì
 *  giữ nguyên board, không khép oan). */
export async function webCatalogReadable(): Promise<boolean> {
  const p = getWebPool();
  if (!p) return false;
  try {
    await p.query(`SELECT 1`);
    return true;
  } catch {
    return false;
  }
}

/** Đợt FLASH SALE đang chạy — đọc từ DB web theo ĐÚNG định nghĩa
 *  của web (getActiveFlashSale ở src/lib/flash.ts phía web):
 *  module_flashsale tắt -> không có đợt; trong các đợt active còn
 *  trong khung giờ mà phạm vi bao phủ (scope PREMIUM hoặc ALL) chỉ
 *  lấy MỘT đợt % cao nhất; % kẹp trần flash_max_percent. Bot chỉ
 *  đọc để HIỂN THỊ — tiền trong đơn do lõi web tính (áp flash cho
 *  mọi kênh). Chưa cấu hình URL/lỗi đọc -> null (fail-soft: các
 *  bề mặt lùi về giá gốc, không sập). */
export async function fetchActiveFlashSale(): Promise<FlashSaleDeal | null> {
  const r = await fetchActiveFlashSaleWithUsage();
  return r?.deal ?? null;
}

/** Đợt flash đang chạy KÈM map lượt đã dùng theo sản phẩm (bảng
 *  FlashSaleUsage của DB web) — các bề mặt hiển thị giá sale PHẢI
 *  dùng bản này để sản phẩm HẾT LƯỢT quay về giá thường, khớp
 *  engine tính tiền của web. Lỗi đọc usage -> map rỗng (hiển thị
 *  như chưa trừ lượt; tiền thật vẫn do lõi web chốt). */
export async function fetchActiveFlashSaleWithUsage(): Promise<{
  deal: FlashSaleDeal;
  usage: Map<number, number>;
} | null> {
  const p = getWebPool();
  if (!p) return null;
  try {
    const [settings, sales] = await Promise.all([
      p.query(
        `SELECT key, value FROM "Setting" WHERE key IN ('module_flashsale', 'flash_max_percent')`,
      ),
      p.query(
        `SELECT id, name, percent, "endsAt", "productIds", "limitsJson"
         FROM "FlashSale"
         WHERE active = true AND "startsAt" <= NOW() AND "endsAt" >= NOW()
           AND scope IN ('PREMIUM', 'ALL')
         ORDER BY percent DESC
         LIMIT 1`,
      ),
    ]);
    const map = new Map<string, string>();
    for (const r of settings.rows as { key: string; value: string }[]) map.set(r.key, r.value);
    if (map.get("module_flashsale") === "0") return null;
    const row = (
      sales.rows as {
        id: number;
        name: string;
        percent: number;
        endsAt: Date | string;
        productIds: string | null;
        limitsJson: string | null;
      }[]
    )[0];
    if (!row) return null;
    const percent = clampFlashPercent(Number(row.percent) || 0, map.get("flash_max_percent"));
    if (percent <= 0) return null;
    const deal: FlashSaleDeal = {
      id: Number(row.id),
      name: row.name,
      percent,
      endsAt: new Date(row.endsAt),
      productIds: row.productIds,
      limitsJson: row.limitsJson,
    };
    const usage = new Map<number, number>();
    try {
      const u = await p.query(
        `SELECT "productId", used FROM "FlashSaleUsage" WHERE "saleId" = $1`,
        [deal.id],
      );
      for (const r of u.rows as { productId: number; used: number }[]) {
        usage.set(Number(r.productId), Number(r.used) || 0);
      }
    } catch {
      /* bảng usage chưa có/lỗi đọc -> map rỗng */
    }
    return { deal, usage };
  } catch (e) {
    warn("web-catalog", `Đọc Flash Sale từ DB web lỗi: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** Một đợt flash theo id (kể cả đã kết thúc) — board Flash Sale
 *  dùng để dựng trạng thái "đã kết thúc" sau khi đợt qua giờ. */
export async function fetchFlashSaleById(
  saleId: number,
): Promise<{ id: number; name: string; percent: number; startsAt: Date; endsAt: Date } | null> {
  const p = getWebPool();
  if (!p) return null;
  try {
    const r = await p.query(
      `SELECT id, name, percent, "startsAt", "endsAt" FROM "FlashSale" WHERE id = $1`,
      [saleId],
    );
    const row = (
      r.rows as { id: number; name: string; percent: number; startsAt: Date | string; endsAt: Date | string }[]
    )[0];
    if (!row) return null;
    return {
      id: Number(row.id),
      name: row.name,
      percent: Number(row.percent) || 0,
      startsAt: new Date(row.startsAt),
      endsAt: new Date(row.endsAt),
    };
  } catch (e) {
    warn("web-catalog", `Đọc đợt Flash Sale ${saleId} lỗi: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** Tối đa số sản phẩm trên 1 board Flash Sale (5 hàng nút x 5). */
export const FLASH_BOARD_MAX_PRODUCTS = 25;

export interface FlashBoardProductData {
  productId: number;
  name: string;
  /** Giá gói rẻ nhất đang bán (giá gốc). */
  basePrice: number;
  /** Giá sau giảm flash của gói rẻ nhất. */
  salePrice: number;
  percent: number;
  /** Lượt sale còn lại; null = không giới hạn. */
  remaining: number | null;
  /** ICON sản phẩm (logo vuông, lùi về ảnh bìa) dạng URL https
   *  tuyệt đối cho thumbnail của section V2 trên board; null =
   *  sản phẩm chưa có ảnh (section hiện không thumbnail). */
  iconUrl: string | null;
}

/** Origin công khai của web — ảnh sản phẩm admin tải lên được
 *  lưu dạng đường dẫn tương đối, Discord chỉ hiện ảnh từ URL
 *  https tuyệt đối (cùng cách phía web absolutize cho tin đăng
 *  giá). URL lạ/không hợp lệ -> null (bỏ vị trí ảnh đó). */
export const WEB_PUBLIC_ORIGIN = "https://punistore.com";

export function absolutizeWebImageUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  const s = u.trim();
  if (!s) return null;
  if (s.startsWith("/")) return `${WEB_PUBLIC_ORIGIN}${s}`;
  if (/^https:\/\/[^\s"'<>]+$/i.test(s) && s.length <= 1000) return s;
  return null;
}

export interface FlashBoardData {
  saleId: number;
  name: string;
  percent: number;
  startsAt: Date;
  endsAt: Date;
  products: FlashBoardProductData[];
}

/** Dữ kiện cho BOARD FLASH SALE trên Discord: đợt đang chạy +
 *  các sản phẩm trong phạm vi còn áp được giá sale (đã trừ sản
 *  phẩm hết lượt / ngoài phạm vi / không có gói đang bán), kèm
 *  giá gốc + giá sale của gói rẻ nhất và lượt còn lại. Null khi
 *  không có đợt đang chạy hoặc lỗi đọc (board giữ nguyên trạng
 *  thái cũ, không đăng bừa). */
export async function fetchFlashBoardData(): Promise<FlashBoardData | null> {
  const p = getWebPool();
  if (!p) return null;
  const active = await fetchActiveFlashSaleWithUsage();
  if (!active) return null;
  const { deal, usage } = active;
  try {
    const saleRow = await p.query(
      `SELECT "startsAt" FROM "FlashSale" WHERE id = $1`,
      [deal.id],
    );
    const startsAt = new Date(
      (saleRow.rows as { startsAt: Date | string }[])[0]?.startsAt ?? deal.endsAt,
    );
    const prods = await p.query(
      `SELECT pr.id, pr.name, pr."logoUrl", pr."imageUrl", MIN(v.price)::int AS "minPrice"
       FROM "PremiumProduct" pr
       JOIN "PremiumVariant" v ON v."productId" = pr.id AND v.active = true
       WHERE pr.active = true AND pr."providerId" IS NULL
       GROUP BY pr.id, pr.name, pr."logoUrl", pr."imageUrl", pr.sort
       ORDER BY pr.sort ASC, pr.id ASC
       LIMIT 200`,
    );
    const products: FlashBoardProductData[] = [];
    for (const r of prods.rows as {
      id: number;
      name: string;
      logoUrl: string | null;
      imageUrl: string | null;
      minPrice: number;
    }[]) {
      const pid = Number(r.id);
      const pct = flashPercentForProduct(deal, pid, usage);
      if (pct <= 0) continue; // ngoài phạm vi hoặc đã hết lượt
      const base = Number(r.minPrice) || 0;
      if (base <= 0) continue;
      products.push({
        productId: pid,
        name: r.name,
        basePrice: base,
        salePrice: applyFlashAmount(base, pct),
        percent: pct,
        remaining: flashRemainingWithUsage(deal, pid, usage),
        iconUrl: absolutizeWebImageUrl(r.logoUrl || r.imageUrl),
      });
      if (products.length >= FLASH_BOARD_MAX_PRODUCTS) break;
    }
    return { saleId: deal.id, name: deal.name, percent: deal.percent, startsAt, endsAt: deal.endsAt, products };
  } catch (e) {
    warn("web-catalog", `Đọc dữ kiện board Flash Sale lỗi: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

export interface FlashProductCardData {
  productId: number;
  name: string;
  /** Tên đợt flash đang áp (null khi không có đợt/không áp). */
  saleName: string | null;
  percent: number;
  /** Lượt sale còn lại của sản phẩm; null = không giới hạn/không áp flash. */
  remaining: number | null;
  variants: { name: string; basePrice: number; salePrice: number }[];
}

/** Thẻ sản phẩm gửi vào ticket khi khách bấm mua từ board Flash
 *  Sale: các gói đang bán kèm giá flash (đã trừ hết-lượt). Null
 *  khi sản phẩm không tồn tại/đã tắt hoặc lỗi đọc. */
export async function fetchFlashProductCard(productId: number): Promise<FlashProductCardData | null> {
  const p = getWebPool();
  if (!p) return null;
  try {
    const [prod, active] = await Promise.all([
      p.query(
        `SELECT pr.id, pr.name FROM "PremiumProduct" pr WHERE pr.id = $1 AND pr.active = true`,
        [productId],
      ),
      fetchActiveFlashSaleWithUsage().catch(() => null),
    ]);
    const prow = (prod.rows as { id: number; name: string }[])[0];
    if (!prow) return null;
    const vars = await fetchWebProductVariantPrices(productId);
    if (!vars) return null;
    const deal = active?.deal ?? null;
    const usage = active?.usage ?? new Map<number, number>();
    const pct = flashPercentForProduct(deal, productId, usage);
    return {
      productId,
      name: prow.name,
      saleName: pct > 0 ? deal!.name : null,
      percent: pct,
      remaining: pct > 0 ? flashRemainingWithUsage(deal, productId, usage) : null,
      variants: vars.map((v) => ({
        name: v.name,
        basePrice: v.price,
        salePrice: pct > 0 ? applyFlashAmount(v.price, pct) : v.price,
      })),
    };
  } catch (e) {
    warn("web-catalog", `Đọc thẻ SP ${productId} cho ticket flash lỗi: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** Giá GỐC các gói đang bán của 1 sản phẩm ở DB web (cho tin đăng
 *  giá tự tính lại giá flash ở phía bot). Null khi chưa cấu hình
 *  URL hoặc lỗi đọc. */
export async function fetchWebProductVariantPrices(
  productId: number,
): Promise<{ name: string; price: number }[] | null> {
  const p = getWebPool();
  if (!p) return null;
  try {
    const r = await p.query(
      `SELECT v.name, v.price
       FROM "PremiumVariant" v
       JOIN "PremiumProduct" pr ON pr.id = v."productId"
       WHERE v."productId" = $1 AND v.active = true AND pr.active = true
       ORDER BY v.sort ASC, v.id ASC`,
      [productId],
    );
    return (r.rows as { name: string; price: number }[]).map((v) => ({
      name: v.name,
      price: Number(v.price) || 0,
    }));
  } catch (e) {
    warn("web-catalog", `Đọc giá gói SP ${productId} từ DB web lỗi: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

export async function listWebCatalog(): Promise<CatalogProduct[] | null> {
  const p = getWebPool();
  if (!p) return null;
  try {
    const [prods, vars, stock, flashDeal] = await Promise.all([
      p.query(
        `SELECT pr.id, pr.name, pr.description, c.name AS "categoryName"
         FROM "PremiumProduct" pr
         LEFT JOIN "PremiumCategory" c ON c.id = pr."categoryId"
         WHERE pr.active = true AND pr."providerId" IS NULL
         ORDER BY pr.sort ASC, pr.id ASC`,
      ),
      p.query(
        `SELECT v.id, v."productId", v.name, v.price
         FROM "PremiumVariant" v
         JOIN "PremiumProduct" pr ON pr.id = v."productId"
         WHERE v.active = true AND pr.active = true AND pr."providerId" IS NULL
         ORDER BY v.sort ASC, v.id ASC`,
      ),
      p.query(
        `SELECT s."variantId" AS "variantId", COUNT(*)::int AS n
         FROM "PremiumStock" s
         JOIN "PremiumVariant" v ON v.id = s."variantId"
         JOIN "PremiumProduct" pr ON pr.id = v."productId"
         WHERE s.status = 'AVAILABLE' AND pr.fulfillment = 'AUTO_STOCK'
         GROUP BY s."variantId"`,
      ),
      fetchActiveFlashSaleWithUsage().catch(() => null),
    ]);
    const avail = new Map<number, number>();
    for (const r of stock.rows as { variantId: number; n: number }[]) avail.set(r.variantId, r.n);
    const byProduct = new Map<number, CatalogProduct["variants"]>();
    for (const v of vars.rows as { id: number; productId: number; name: string; price: number }[]) {
      const arr = byProduct.get(v.productId) ?? [];
      // FLASH SALE: giá hiển thị = giá ĐÃ giảm theo đúng công thức
      // của web (áp trên giá 1 đơn vị) để khớp số tiền đơn qua cầu
      // nối sẽ tính; kèm flashPercent cho các bề mặt gắn nhãn.
      // Sản phẩm HẾT LƯỢT sale -> % = 0 (giá thường) như web.
      const pct = flashPercentForProduct(flashDeal?.deal ?? null, v.productId, flashDeal?.usage);
      const price = pct > 0 ? applyFlashAmount(Number(v.price) || 0, pct) : Number(v.price) || 0;
      arr.push({
        id: String(v.id),
        name: v.name,
        priceVnd: BigInt(price),
        available: avail.get(v.id) ?? 0,
        ...(pct > 0 ? { flashPercent: pct } : {}),
      });
      byProduct.set(v.productId, arr);
    }
    return (prods.rows as { id: number; name: string; description: string | null; categoryName: string | null }[]).map((pr) => ({
      id: String(pr.id),
      name: pr.name,
      description: pr.description,
      categoryName: pr.categoryName,
      variants: byProduct.get(pr.id) ?? [],
    }));
  } catch (e) {
    warn("web-catalog", `Đọc catalog hợp nhất lỗi: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** Catalog GỘP cho các bề mặt bot: sản phẩm thuộc hệ hợp nhất
 *  (DB web) + sản phẩm legacy còn trong DB bot (id cuid — hai
 *  namespace không bao giờ trùng nhau: id hợp nhất là chuỗi
 *  số). unifiedIds cho caller biết sản phẩm nào phải tạo đơn
 *  qua cầu nối web thay vì lõi đơn của bot. */
export async function listMergedCatalog(db: PrismaClient): Promise<{ products: CatalogProduct[]; unifiedIds: Set<string> }> {
  const [web, legacy] = await Promise.all([
    listWebCatalog().catch(() => null),
    listCatalog(db).catch(() => [] as CatalogProduct[]),
  ]);
  const unified = web ?? [];
  const unifiedIds = new Set(unified.map((p) => p.id));
  return { products: [...unified, ...legacy.filter((p) => !unifiedIds.has(p.id))], unifiedIds };
}

/** Sản phẩm thuộc hệ hợp nhất hay không — id của hệ hợp nhất
 *  là chuỗi số nguyên của DB web; id legacy của bot là cuid. */
export function isUnifiedCatalogId(id: string): boolean {
  return /^\d+$/.test(id);
}

// ---------- CHI TIÊU DISCORD + BXH TỪ DB WEB (PremiumOrder) ----------
// Từ khi hợp nhất catalog (2026-12-04), MỌI đơn thật — kể cả đơn
// khách Discord tạo qua bot (cầu nối createCatalogOrder) — đều
// nằm ở PremiumOrder của DB web; bảng Order của DB bot không còn
// đơn mới. Mọi tổng hợp chi tiêu/BXH/rank phía bot vì vậy PHẢI
// đọc từ đây, theo ĐÚNG định nghĩa của web (src/lib/discord-rank.ts
// phía web: getDiscordSpendVnd + getDiscordLeaderboard):
//   - Chỉ đơn nguồn DISCORD có discordUserId; cộng SUM(total).
//   - Trạng thái được tính = DISCORD_SPEND_STATUSES của web
//     (đơn Discord đã trả tiền: PAID/PENDING/PARTIAL/DELIVERED/
//     COMPLETED/WARRANTY; AWAITING_PAYMENT là chưa trả -> loại).
//   - Tên hiển thị = discordName của đơn MỚI NHẤT của khách đó.
// Chưa cấu hình URL hoặc lỗi đọc -> null (caller tự quyết fail-soft
// hay bỏ vòng, KHÔNG lùi về bảng Order của DB bot nữa).

/** Trạng thái PremiumOrder được tính vào chi tiêu Discord — port
 *  nguyên DISCORD_SPEND_STATUSES của web (src/lib/discord-rank.ts). */
export const WEB_DISCORD_SPEND_STATUSES = [
  "PAID",
  "PENDING",
  "PARTIAL",
  "DELIVERED",
  "COMPLETED",
  "WARRANTY",
] as const;

export interface WebDiscordLeaderboardRow {
  rank: number;
  discordId: string;
  /** discordName của đơn mới nhất; null/rỗng khi đơn không ghi tên. */
  name: string | null;
  spentVnd: string;
}

/** Top 10 BXH chi tiêu Discord từ PremiumOrder (DB web) — SQL
 *  gương của getDiscordLeaderboard phía web: gộp theo
 *  discordUserId, RANK() trên tổng chi tiêu, hạng <= 10. */
export async function fetchWebDiscordLeaderboard(): Promise<WebDiscordLeaderboardRow[] | null> {
  const p = getWebPool();
  if (!p) return null;
  try {
    const res = await p.query(
      `WITH agg AS (
         SELECT o."discordUserId" AS id, SUM(o.total) AS spent
         FROM "PremiumOrder" o
         WHERE o.source = 'DISCORD' AND o."discordUserId" IS NOT NULL
           AND o.status::text = ANY($1::text[])
         GROUP BY o."discordUserId"
       ), ranked AS (
         SELECT a.id, a.spent, RANK() OVER (ORDER BY a.spent DESC)::int AS rnk FROM agg a
       )
       SELECT r.rnk AS rank, r.id AS "discordId", r.spent::text AS "spentVnd",
              (SELECT o2."discordName" FROM "PremiumOrder" o2
               WHERE o2.source = 'DISCORD' AND o2."discordUserId" = r.id
               ORDER BY o2.id DESC LIMIT 1) AS "discordName"
       FROM ranked r
       WHERE r.rnk <= 10
       ORDER BY r.spent DESC, r.id ASC
       LIMIT 10`,
      [[...WEB_DISCORD_SPEND_STATUSES]],
    );
    return (res.rows as Array<{ rank: number; discordId: string; spentVnd: string; discordName: string | null }>).map(
      (r) => ({ rank: r.rank, discordId: r.discordId, name: r.discordName, spentVnd: r.spentVnd }),
    );
  } catch (e) {
    warn("web-catalog", `Đọc BXH Discord từ DB web lỗi: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** Tổng chi tiêu Discord đã trả của từng Discord ID (VNĐ) từ
 *  PremiumOrder — gương của getDiscordSpendVnd phía web. ID không
 *  có đơn được tính thì KHÔNG có trong map (coi như 0). */
export async function fetchWebDiscordSpend(discordIds: string[]): Promise<Map<string, number> | null> {
  const ids = [...new Set(discordIds.map((x) => x.trim()).filter(Boolean))];
  if (!ids.length) return new Map();
  const p = getWebPool();
  if (!p) return null;
  try {
    const res = await p.query(
      `SELECT o."discordUserId" AS id, SUM(o.total)::text AS spent
       FROM "PremiumOrder" o
       WHERE o.source = 'DISCORD' AND o."discordUserId" = ANY($1::text[])
         AND o.status::text = ANY($2::text[])
       GROUP BY o."discordUserId"`,
      [ids, [...WEB_DISCORD_SPEND_STATUSES]],
    );
    const out = new Map<string, number>();
    for (const r of res.rows as Array<{ id: string; spent: string }>) out.set(r.id, Number(r.spent) || 0);
    return out;
  } catch (e) {
    warn("web-catalog", `Đọc chi tiêu Discord từ DB web lỗi: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

import * as crypto from "crypto";
import { Pool, type PoolClient } from "pg";
import { parseArResponses, parseArSnowflakes, parseArTriggers, planAutoresponder, type ArConfig } from "./autoresponder";
import { writeAudit } from "./audit";
import { prisma } from "./db";
import { sanitizeHtml } from "./sanitize";
import {
  buildCustomInfoView,
  missingRequiredFields,
  parseCustomFieldDefs,
  sanitizeCustomData,
  validateCustomFieldDefs,
  type CustomFieldDef,
} from "./custom-fields";

/**
 * PUNI STORE — module quản trị DB của BOT bán hàng Discord Puni Store
 * (Postgres `puni_store`, DB riêng của bot, repo thanhtinz/puni-Store).
 * Mini App ở đây chỉ là MẶT QUẢN TRỊ của bot: mọi hàm trong file này
 * chỉ đọc/ghi DB của bot (sản phẩm/kho/đơn/cổng thanh toán/khách
 * Discord của bot) — không đụng bất kỳ dữ liệu nào khác.
 *
 * Env phía server (TUYỆT ĐỐI không phơi ra client):
 * - PUNI_STORE_DATABASE_URL: chuỗi kết nối DB puni_store.
 * - PUNI_STORE_ENC_KEY: ĐÚNG APP_ENC_KEY của bot — StockItem.dataEnc
 *   và secret webhook cổng thanh toán mã hoá AES-256-GCM bằng khoá
 *   này (định dạng ở secret-box của bot).
 *
 * Mọi hàm ghi đều validate đầu vào + transaction ở các thao tác
 * kho/đơn (fail-closed: lỗi là rollback, không ghi nửa vời). Bot
 * KHÔNG có số dư/ví khách: tiền của từng đơn được xác nhận trực tiếp
 * qua webhook cổng hoặc admin bấm xác nhận (confirmPuniOrderPaid).
 */

let pool: Pool | null = null;

export function puniStoreConfigured(): boolean {
  return !!process.env.PUNI_STORE_DATABASE_URL;
}

export function getPuniPool(): Pool {
  const url = process.env.PUNI_STORE_DATABASE_URL;
  if (!url) throw new Error("PUNI_STORE_DATABASE_URL chưa cấu hình trên server — chưa thể quản trị bot Puni Store.");
  if (!pool) {
    pool = new Pool({ connectionString: url, max: 4 });
  }
  return pool;
}

async function withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPuniPool().connect();
  try {
    await client.query("BEGIN");
    const r = await fn(client);
    await client.query("COMMIT");
    return r;
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* đã rollback */ }
    throw e;
  } finally {
    client.release();
  }
}

/** ID dạng cuid (tương thích cột @default(cuid()) phía bot) cho insert thô. */
function newId(): string {
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(9).toString("hex");
  return `c${ts}${rand}`.slice(0, 25);
}

function slugify(input: string): string {
  return input
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d").replace(/Đ/g, "d")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function cleanText(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function parsePriceVnd(v: unknown): bigint | null {
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return BigInt(v);
  if (typeof v === "string" && /^\d{1,15}$/.test(v.trim())) return BigInt(v.trim());
  return null;
}

// ---------- Mã hoá kho — port NGUYÊN định dạng src/lib/secret-box.ts của bot ----------
// Định dạng: v1.<iv b64>.<tag b64>.<cipher b64>, AES-256-GCM, khoá 32 byte
// (hex 64 ký tự hoặc base64 32 byte — cùng quy tắc getEncKey của bot).

function getEncKey(): Buffer | null {
  const raw = (process.env.PUNI_STORE_ENC_KEY || "").trim();
  if (!raw) return null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  try {
    const b = Buffer.from(raw, "base64");
    return b.length === 32 ? b : null;
  } catch {
    return null;
  }
}

export function puniEncReady(): boolean {
  return getEncKey() !== null;
}

export function encryptStockData(plain: string): string {
  const key = getEncKey();
  if (!key) throw new Error("PUNI_STORE_ENC_KEY chưa cấu hình/không hợp lệ — không thể mã hoá dữ liệu kho.");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return "v1." + [iv.toString("base64"), tag.toString("base64"), enc.toString("base64")].join(".");
}

export function decryptStockData(payload: string): string {
  const key = getEncKey();
  if (!key) throw new Error("PUNI_STORE_ENC_KEY chưa cấu hình/không hợp lệ — không thể giải mã.");
  if (!payload.startsWith("v1.")) throw new Error("Dữ liệu mã hoá không đúng định dạng v1");
  const parts = payload.slice(3).split(".");
  if (parts.length !== 3) throw new Error("Dữ liệu mã hoá hỏng (thiếu iv/tag/cipher)");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(parts[0], "base64"));
  decipher.setAuthTag(Buffer.from(parts[1], "base64"));
  return Buffer.concat([decipher.update(Buffer.from(parts[2], "base64")), decipher.final()]).toString("utf8");
}

// ---------- Catalog ----------

export type PuniCatalog = {
  categories: { id: string; name: string; slug: string; iconUrl: string | null; sortOrder: number; active: boolean; productCount: number }[];
  products: { id: string; categoryId: string | null; categoryName: string | null; name: string; slug: string; description: string | null; active: boolean; /** Ảnh bìa THẬT của sản phẩm (images[0] hoặc imageUrl) — null = chưa có ảnh, bề mặt hiển thị lùi về bìa vẽ. */ imageUrl: string | null; /** Kiểu giao THẬT tính ở server từ fulfillment (lib/shop-catalog) — bề mặt khách đọc cờ này cho pill giao hàng, KHÔNG tự suy theo tên/bìa sản phẩm (Tín bắt lỗi YTB 2026-12-05). Đường mirror bot (listPuniCatalog) không có khái niệm fulfillment: hàng nhà đó giao từ kho StockItem nên luôn "auto". */ delivery: "manual" | "auto" }[];
  variants: { id: string; productId: string; productName: string; name: string; priceVnd: string; active: boolean; stockAvailable: number; stockSold: number; /** Hết hàng ĐÃ TÍNH Ở SERVER theo luật từng kiểu giao (xem lib/shop-catalog) — bề mặt khách đọc cờ này, không tự suy từ stockAvailable. */ soldOut: boolean; /** Trần số lượng theo kho (null = không trần theo kho). */ stockCap: number | null; customFields: CustomFieldDef[]; /** Thông tin gói riêng (PremiumVariant.detail) — nguồn khối "Gói bao gồm" của tin đăng giá (Tín lệnh 2026-12-05); optional: đường bot mirror có thể không mang trường này. */ detail?: string | null }[];
};

export async function listPuniCatalog(): Promise<PuniCatalog> {
  const p = getPuniPool();
  const [cats, prods, vars] = await Promise.all([
    p.query(`SELECT c.id, c.name, c.slug, c."iconUrl", c."sortOrder", c.active, COUNT(pr.id)::int AS "productCount"
             FROM "Category" c LEFT JOIN "Product" pr ON pr."categoryId" = c.id
             GROUP BY c.id ORDER BY c."sortOrder" ASC, c.name ASC`),
    p.query(`SELECT pr.id, pr."categoryId", c.name AS "categoryName", pr.name, pr.slug, pr.description, pr.active
             FROM "Product" pr LEFT JOIN "Category" c ON c.id = pr."categoryId"
             ORDER BY pr."createdAt" ASC`),
    p.query(`SELECT v.id, v."productId", pr.name AS "productName", v.name, v."priceVnd"::text AS "priceVnd", v.active, v."customFields",
               COUNT(s.id) FILTER (WHERE s.status = 'AVAILABLE')::int AS "stockAvailable",
               COUNT(s.id) FILTER (WHERE s.status = 'SOLD')::int AS "stockSold"
             FROM "Variant" v JOIN "Product" pr ON pr.id = v."productId"
             LEFT JOIN "StockItem" s ON s."variantId" = v.id
             GROUP BY v.id, pr.name, pr."createdAt" ORDER BY pr."createdAt" ASC, v."createdAt" ASC`),
  ]);
  return {
    categories: cats.rows,
    /* Catalog bot cũ không có khái niệm ảnh bìa trong shape
     * này -> imageUrl luôn null (bề mặt lùi về bìa vẽ như cũ);
     * catalog hợp nhất ở lib/shop-catalog cấp ảnh thật. Nhà
     * này cũng không có fulfillment: mọi gói giao từ kho
     * StockItem (giao ngay khi đơn PAID) -> delivery "auto". */
    products: (prods.rows as Record<string, unknown>[]).map((r) => ({ ...r, imageUrl: null, delivery: "auto" as const })) as PuniCatalog["products"],
    variants: (vars.rows as Record<string, unknown>[]).map((v) => {
      /* Catalog bot cũ: MỌI gói đều giao từ kho StockItem nên
       * hết hàng = kho AVAILABLE cạn (đúng luật của nhà này);
       * điền soldOut/stockCap cùng shape với catalog hợp nhất
       * để bề mặt dùng chung không phải phân nhánh nguồn. */
      const avail = Number((v as { stockAvailable?: unknown }).stockAvailable ?? 0) || 0;
      return {
        ...(v as unknown as PuniCatalog["variants"][number]),
        soldOut: avail <= 0,
        stockCap: avail > 0 ? avail : null,
        customFields: parseCustomFieldDefs(typeof v.customFields === "string" ? v.customFields : null),
      };
    }),
  };
}

export async function savePuniCategory(body: Record<string, unknown>): Promise<{ id: string }> {
  const name = cleanText(body.name, 120);
  if (!name) throw new Error("Tên danh mục không được trống.");
  const slug = slugify(cleanText(body.slug, 80) || name);
  if (!slug) throw new Error("Slug danh mục không hợp lệ.");
  const sortOrder = Number.isSafeInteger(body.sortOrder) ? Number(body.sortOrder) : 0;
  const active = body.active !== false;
  /* Icon danh mục (Tín lệnh 2026-12-04 15:40 — hiện ở menu
   * công khai): CHỈ ghi khi caller có truyền key iconUrl —
   * caller không truyền (seed/test/API cũ) thì giữ nguyên
   * icon cũ, không xoá mất. Truyền chuỗi rỗng = gỡ icon. */
  const hasIcon = "iconUrl" in body;
  const iconUrl = hasIcon ? (cleanText(body.iconUrl, 500) || null) : undefined;
  const id = cleanText(body.id, 40);
  const p = getPuniPool();
  const dup = await p.query(`SELECT id FROM "Category" WHERE slug = $1 AND id <> $2 LIMIT 1`, [slug, id || ""]);
  if (dup.rowCount) throw new Error(`Slug "${slug}" đã có danh mục khác dùng.`);
  if (id) {
    const r = hasIcon
      ? await p.query(`UPDATE "Category" SET name=$1, slug=$2, "sortOrder"=$3, active=$4, "iconUrl"=$5, "updatedAt"=now() WHERE id=$6`, [name, slug, sortOrder, active, iconUrl, id])
      : await p.query(`UPDATE "Category" SET name=$1, slug=$2, "sortOrder"=$3, active=$4, "updatedAt"=now() WHERE id=$5`, [name, slug, sortOrder, active, id]);
    if (!r.rowCount) throw new Error("Không tìm thấy danh mục.");
    return { id };
  }
  const newCatId = newId();
  await p.query(`INSERT INTO "Category" (id, name, slug, "iconUrl", "sortOrder", active, "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6,now(),now())`, [newCatId, name, slug, iconUrl ?? null, sortOrder, active]);
  return { id: newCatId };
}

export async function togglePuniCategory(id: string, active: boolean): Promise<void> {
  const r = await getPuniPool().query(`UPDATE "Category" SET active=$1, "updatedAt"=now() WHERE id=$2`, [active, id]);
  if (!r.rowCount) throw new Error("Không tìm thấy danh mục.");
}

/** Xoá danh mục catalog (trang /tinklh/danhmuc): sản phẩm KHÔNG bị
 * xoá — chỉ gỡ gán (categoryId = NULL, khớp onDelete SetNull của
 * schema bot) trong CÙNG transaction rồi mới xoá dòng danh mục.
 * Trả số sản phẩm đã gỡ gán để bề mặt quản trị báo lại rõ ràng. */
export async function deletePuniCategory(id: string): Promise<{ unassigned: number }> {
  const catId = cleanText(id, 40);
  if (!catId) throw new Error("Thiếu danh mục cần xoá.");
  return withTx(async (c) => {
    const cat = await c.query(`SELECT id FROM "Category" WHERE id=$1 FOR UPDATE`, [catId]);
    if (!cat.rowCount) throw new Error("Không tìm thấy danh mục.");
    const un = await c.query(`UPDATE "Product" SET "categoryId"=NULL, "updatedAt"=now() WHERE "categoryId"=$1`, [catId]);
    await c.query(`DELETE FROM "Category" WHERE id=$1`, [catId]);
    return { unassigned: un.rowCount ?? 0 };
  });
}

/** Gán / gỡ sản phẩm catalog vào danh mục (categoryId = null = gỡ
 * khỏi mọi danh mục). Kiểm tra cả hai đầu tồn tại trước khi ghi —
 * không để sản phẩm trỏ vào danh mục không có thật. */
export async function assignPuniProductCategory(productId: string, categoryId: string | null): Promise<void> {
  const pid = cleanText(productId, 40);
  if (!pid) throw new Error("Thiếu sản phẩm.");
  const cid = categoryId ? cleanText(categoryId, 40) : null;
  if (categoryId && !cid) throw new Error("Danh mục không hợp lệ.");
  const p = getPuniPool();
  if (cid) {
    const cat = await p.query(`SELECT id FROM "Category" WHERE id=$1 LIMIT 1`, [cid]);
    if (!cat.rowCount) throw new Error("Không tìm thấy danh mục.");
  }
  const r = await p.query(`UPDATE "Product" SET "categoryId"=$1, "updatedAt"=now() WHERE id=$2`, [cid, pid]);
  if (!r.rowCount) throw new Error("Không tìm thấy sản phẩm.");
}

export async function savePuniProduct(body: Record<string, unknown>): Promise<{ id: string }> {
  const name = cleanText(body.name, 200);
  if (!name) throw new Error("Tên sản phẩm không được trống.");
  const slug = slugify(cleanText(body.slug, 80) || name);
  if (!slug) throw new Error("Slug sản phẩm không hợp lệ.");
  const description = cleanText(body.description, 2000) || null;
  const categoryId = cleanText(body.categoryId, 40) || null;
  const active = body.active !== false;
  const id = cleanText(body.id, 40);
  const p = getPuniPool();
  if (categoryId) {
    const c = await p.query(`SELECT id FROM "Category" WHERE id=$1`, [categoryId]);
    if (!c.rowCount) throw new Error("Danh mục không tồn tại.");
  }
  const dup = await p.query(`SELECT id FROM "Product" WHERE slug = $1 AND id <> $2 LIMIT 1`, [slug, id || ""]);
  if (dup.rowCount) throw new Error(`Slug "${slug}" đã có sản phẩm khác dùng.`);
  if (id) {
    const r = await p.query(`UPDATE "Product" SET name=$1, slug=$2, description=$3, "categoryId"=$4, active=$5, "updatedAt"=now() WHERE id=$6`, [name, slug, description, categoryId, active, id]);
    if (!r.rowCount) throw new Error("Không tìm thấy sản phẩm.");
    return { id };
  }
  const newProdId = newId();
  await p.query(`INSERT INTO "Product" (id, "categoryId", name, slug, description, active, "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6,now(),now())`, [newProdId, categoryId, name, slug, description, active]);
  return { id: newProdId };
}

export async function togglePuniProduct(id: string, active: boolean): Promise<void> {
  const r = await getPuniPool().query(`UPDATE "Product" SET active=$1, "updatedAt"=now() WHERE id=$2`, [active, id]);
  if (!r.rowCount) throw new Error("Không tìm thấy sản phẩm.");
}

export async function savePuniVariant(body: Record<string, unknown>): Promise<{ id: string }> {
  const name = cleanText(body.name, 200);
  if (!name) throw new Error("Tên gói không được trống.");
  const price = parsePriceVnd(body.priceVnd);
  if (price === null) throw new Error("Giá phải là số VNĐ nguyên ≥ 0.");
  const productId = cleanText(body.productId, 40);
  const active = body.active !== false;
  const id = cleanText(body.id, 40);
  // Trường tuỳ chỉnh của gói (Tín lệnh 2026-12-03 19:37): admin
  // khai báo [{label, required}] — validate chặt ở tầng ghi;
  // body KHÔNG gửi customFields (form cũ) thì GIỮ NGUYÊN giá trị
  // đã lưu khi sửa, gói mới thì để trống.
  let customFieldsJson: string | null | undefined;
  if (body.customFields !== undefined) {
    const v = validateCustomFieldDefs(body.customFields);
    if (!v.ok) throw new Error(v.error);
    customFieldsJson = v.defs.length ? JSON.stringify(v.defs) : null;
  }
  const p = getPuniPool();
  if (id) {
    /* CHUÔNG BÁO GIÁ (Tín lệnh 2026-12-03 18:08): chụp giá CŨ +
     *  danh tính sản phẩm TRƯỚC khi ghi; ghi xong mà giá thật sự
     *  đổi thì quạt thông báo + email cho khách đã bật chuông
     *  (lib/price-alerts, fail-soft — lỗi quạt không chặn lưu giá). */
    const before = await p.query(
      `SELECT v."priceVnd" AS "oldPrice", v."productId" AS "productId", pr.name AS "productName", pr.slug AS "productSlug", c.slug AS "categorySlug"
       FROM "Variant" v JOIN "Product" pr ON pr.id = v."productId" LEFT JOIN "Category" c ON c.id = pr."categoryId" WHERE v.id=$1`,
      [id],
    ).catch(() => ({ rows: [] as Record<string, unknown>[] }));
    const r = customFieldsJson === undefined
      ? await p.query(`UPDATE "Variant" SET name=$1, "priceVnd"=$2, active=$3, "updatedAt"=now() WHERE id=$4`, [name, price.toString(), active, id])
      : await p.query(`UPDATE "Variant" SET name=$1, "priceVnd"=$2, active=$3, "customFields"=$4, "updatedAt"=now() WHERE id=$5`, [name, price.toString(), active, customFieldsJson, id]);
    if (!r.rowCount) throw new Error("Không tìm thấy gói.");
    const b0 = (before.rows as Record<string, unknown>[])[0];
    if (b0 && Number(b0.oldPrice) !== Number(price)) {
      const url = b0.categorySlug && b0.productSlug ? `/${String(b0.categorySlug)}/${String(b0.productSlug)}` : b0.productSlug ? `/san-pham/${String(b0.productSlug)}` : "/";
      void import("./price-alerts").then((m) => m.firePriceChanged({
        entityType: "product",
        entityId: String(b0.productId),
        label: `${String(b0.productName)} · ${name}`,
        oldPrice: Number(b0.oldPrice) || 0,
        newPrice: Number(price),
        productUrl: url,
        batchId: `variant-edit-${id}-${Date.now()}`,
      })).catch(() => {});
    }
    return { id };
  }
  if (!productId) throw new Error("Thiếu sản phẩm cho gói mới.");
  const pr = await p.query(`SELECT id FROM "Product" WHERE id=$1`, [productId]);
  if (!pr.rowCount) throw new Error("Sản phẩm không tồn tại.");
  const newVarId = newId();
  await p.query(`INSERT INTO "Variant" (id, "productId", name, "priceVnd", active, "customFields", "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6,now(),now())`, [newVarId, productId, name, price.toString(), active, customFieldsJson ?? null]);
  return { id: newVarId };
}

export async function togglePuniVariant(id: string, active: boolean): Promise<void> {
  const r = await getPuniPool().query(`UPDATE "Variant" SET active=$1, "updatedAt"=now() WHERE id=$2`, [active, id]);
  if (!r.rowCount) throw new Error("Không tìm thấy gói.");
}

// ---------- Kho ----------

export async function addPuniStock(variantId: string, rawText: string): Promise<{ added: number; skipped: number }> {
  if (!variantId) throw new Error("Thiếu gói để nạp kho.");
  const lines = rawText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!lines.length) throw new Error("Chưa có dòng kho nào.");
  if (lines.length > 500) throw new Error("Mỗi lần nạp tối đa 500 dòng.");
  const seen = new Set<string>();
  const unique = lines.filter((l) => (seen.has(l) ? false : (seen.add(l), true)));
  const skipped = lines.length - unique.length;
  const p = getPuniPool();
  const v = await p.query(`SELECT id FROM "Variant" WHERE id=$1`, [variantId]);
  if (!v.rowCount) throw new Error("Gói không tồn tại.");
  // Mã hoá TRƯỚC khi mở transaction: lỗi khoá là dừng ngay, không ghi gì.
  const encrypted = unique.map((l) => encryptStockData(l));
  await withTx(async (c) => {
    for (const dataEnc of encrypted) {
      await c.query(`INSERT INTO "StockItem" (id, "variantId", "dataEnc", status, "createdAt", "updatedAt") VALUES ($1,$2,$3,'AVAILABLE',now(),now())`, [newId(), variantId, dataEnc]);
    }
  });
  return { added: unique.length, skipped };
}

// ---------- Khách Discord của bot (chỉ xem — bot không có số dư) ----------

export type PuniUser = { id: string; username: string; globalName: string | null; createdAt: string };

export async function listPuniUsers(q: string): Promise<PuniUser[]> {
  const p = getPuniPool();
  const query = q.trim().slice(0, 80);
  if (query) {
    const r = await p.query(
      `SELECT id, username, "globalName", "createdAt" FROM "DiscordUser"
       WHERE id ILIKE $1 OR username ILIKE $1 OR "globalName" ILIKE $1
       ORDER BY "updatedAt" DESC LIMIT 100`,
      [`%${query}%`],
    );
    return r.rows;
  }
  const r = await p.query(`SELECT id, username, "globalName", "createdAt" FROM "DiscordUser" ORDER BY "updatedAt" DESC LIMIT 100`);
  return r.rows;
}

// ---------- Đơn hàng ----------

export type PuniOrderRow = {
  code: string; status: string; totalVnd: string; discountVnd: string; createdAt: string;
  userId: string; username: string; itemSummary: string;
  /** Đơn đã thanh toán có gói kèm trường tuỳ chỉnh mà khách
   *  CHƯA cung cấp đủ (xấp xỉ ở tầng danh sách — chi tiết đơn
   *  tính chính xác theo từng trường). */
  awaitingInfo?: boolean;
};

export async function listPuniOrders(limit = 50): Promise<PuniOrderRow[]> {
  const p = getPuniPool();
  const r = await p.query(
    `SELECT o.code, o.status, o."totalVnd"::text AS "totalVnd", o."discountVnd"::text AS "discountVnd", o."createdAt", o."userId", u.username,
            COALESCE(string_agg(i."productName" || ' ×' || i.quantity, ', '), '') AS "itemSummary"
     FROM "Order" o JOIN "DiscordUser" u ON u.id = o."userId"
     LEFT JOIN "OrderItem" i ON i."orderId" = o.id
     GROUP BY o.id, u.username ORDER BY o."createdAt" DESC LIMIT $1`,
    [Math.min(Math.max(limit, 1), 100)],
  );
  return r.rows;
}

export async function getPuniOrder(code: string, reveal: boolean) {
  const p = getPuniPool();
  const o = await p.query(
    `SELECT o.id, o.code, o.status, o."totalVnd"::text AS "totalVnd", o."discountVnd"::text AS "discountVnd", o.note, o."createdAt", o."updatedAt",
            o."userId", u.username, o."dmMessageId", o."ticketChannelId", o."ticketMessageId",
            o."expiresAt", o."paidAt", o."paymentRef",
            o."customData", o."infoRequestedAt", o."infoCompletedAt",
            (SELECT cp.code FROM "CouponRedemption" cr JOIN "Coupon" cp ON cp.id = cr."couponId"
              WHERE cr."orderId" = o.id AND cr.status IN ('RESERVED', 'USED')) AS "couponCode"
     FROM "Order" o JOIN "DiscordUser" u ON u.id = o."userId" WHERE o.code = $1`,
    [code],
  );
  if (!o.rowCount) return null;
  const items = await p.query(
    `SELECT i.id, i."productName", i."variantName", i."priceVnd"::text AS "priceVnd", i.quantity, i."deliveryData", v."customFields" AS "variantCustomFields" FROM "OrderItem" i LEFT JOIN "Variant" v ON v.id = i."variantId" WHERE i."orderId" = $1 ORDER BY i.id ASC`,
    [o.rows[0].id],
  );
  const orderRow = o.rows[0] as Record<string, unknown>;
  // Thông tin tuỳ chỉnh của đơn (Tín lệnh 2026-12-03 19:37):
  // định nghĩa gộp từ các gói trong đơn + giá trị khách đã gửi
  // + cờ ĐANG CHỜ khách gửi thông tin — admin/staff xem ở chi
  // tiết đơn để biết đường làm đơn.
  const defsByKey = new Map<string, CustomFieldDef>();
  for (const it of items.rows as Record<string, unknown>[]) {
    for (const d of parseCustomFieldDefs(typeof it.variantCustomFields === "string" ? it.variantCustomFields : null)) {
      defsByKey.set(d.label.toLowerCase(), d);
    }
  }
  const customInfo = buildCustomInfoView({
    defs: [...defsByKey.values()],
    customData: typeof orderRow.customData === "string" ? orderRow.customData : null,
    status: String(orderRow.status || ""),
    infoRequestedAt: orderRow.infoRequestedAt ?? null,
    infoCompletedAt: orderRow.infoCompletedAt ?? null,
  });
  return {
    order: o.rows[0],
    customInfo,
    items: items.rows.map((it: { deliveryData: string | null; [k: string]: unknown }) => {
      const { deliveryData, variantCustomFields: _vcf, ...rest } = it;
      let delivered: string | null = null;
      if (reveal && deliveryData) {
        try { delivered = decryptStockData(deliveryData); } catch { delivered = null; }
      }
      return { ...rest, hasDelivery: !!deliveryData, deliveryData: delivered };
    }),
  };
}

// ---------- Lịch sử thanh toán (CHỈ XEM cho Mini App) ----------

export type PuniPaymentRow = {
  code: string; status: string; totalVnd: string; paidAt: string; paymentRef: string | null;
  createdAt: string; userId: string; username: string;
};

/**
 * Lịch sử thanh toán của bot: các đơn ĐÃ có paidAt (tiền đã được xác
 * nhận qua webhook cổng hoặc admin bấm xác nhận), mới nhất trước.
 * Hàm này CHỈ ĐỌC — cấu hình cổng thanh toán nằm ở Web vận hành
 * bot (store.puni.bot/puni-gateway), Mini App không sửa gì ở đây.
 */
export async function listPuniPaymentHistory(limit = 100): Promise<PuniPaymentRow[]> {
  const p = getPuniPool();
  const r = await p.query(
    `SELECT o.code, o.status, o."totalVnd"::text AS "totalVnd", o."paidAt", o."paymentRef",
            o."createdAt", o."userId", u.username
     FROM "Order" o JOIN "DiscordUser" u ON u.id = o."userId"
     WHERE o."paidAt" IS NOT NULL
     ORDER BY o."paidAt" DESC LIMIT $1`,
    [Math.min(Math.max(limit, 1), 200)],
  );
  return r.rows;
}

// ---------- Xác nhận thanh toán (đường admin) ----------

/**
 * Admin bấm "Xác nhận đã thanh toán -> Giao hàng": chỉ đặt đơn sang
 * PAID (+ paidAt + paymentRef ADMIN:<discordId>) — việc GIAO do
 * poller của bot làm khi thấy PAID (cùng kết quả như đường webhook).
 * Fail-closed: đơn đã huỷ/hoàn thì từ chối; đơn đã PAID/DELIVERED
 * thì trả alreadyPaid, không đổi gì (bấm 2 lần an toàn).
 */
export async function confirmPuniOrderPaid(code: string, actorDiscordId: string): Promise<{ status: string; alreadyPaid: boolean }> {
  const clean = code.trim().toUpperCase();
  if (!/^PUNI\d{6,}$/.test(clean)) throw new Error("Mã đơn không hợp lệ.");
  return withTx(async (c) => {
    const r = await c.query(`SELECT id, status FROM "Order" WHERE code=$1 FOR UPDATE`, [clean]);
    if (!r.rowCount) throw new Error("Không tìm thấy đơn.");
    const st = r.rows[0].status as string;
    if (st === "PAID" || st === "DELIVERED" || st === "COMPLETED") return { status: st, alreadyPaid: true };
    if (st !== "AWAITING_PAYMENT" && st !== "PENDING") throw new Error(`Đơn đang ở trạng thái ${st} — không xác nhận thanh toán được.`);
    await c.query(`UPDATE "Order" SET status='PAID', "paidAt"=now(), "paymentRef"=$1, "updatedAt"=now() WHERE id=$2`, [`ADMIN:${actorDiscordId}`, r.rows[0].id]);
    return { status: "PAID", alreadyPaid: false };
  });
}

/* ---------- Đa tiền tệ trên đơn web + chốt tiền qua cổng ---------- */

let orderFxColsReady: Promise<void> | null = null;

/** Cột snapshot đa tiền tệ trên bảng "Order" (puni_store): cộng
 *  thêm an toàn, idempotent — chạy 1 lần mỗi tiến trình. */
export function ensureOrderFxColumns(): Promise<void> {
  if (!orderFxColsReady) {
    orderFxColsReady = (async () => {
      const p = getPuniPool();
      await p.query(`ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "displayCurrency" text`);
      await p.query(`ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "displayAmount" text`);
      await p.query(`ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "fxRateVndPerUnit" text`);
    })().catch((e) => {
      orderFxColsReady = null; // lỗi thì lần sau thử lại
      throw e;
    });
  }
  return orderFxColsReady;
}

/** Chốt đơn PAID từ webhook cổng (PayMeGate) — cùng luật với
 *  confirmPuniOrderPaid (admin): chỉ từ AWAITING_PAYMENT/PENDING,
 *  đã PAID/DELIVERED/COMPLETED thì alreadyPaid (idempotent). Việc
 *  GIAO do poller của bot làm khi thấy PAID như mọi đường khác. */
export async function settlePuniOrderPaidByGateway(code: string, paymentRef: string): Promise<{ status: string; alreadyPaid: boolean }> {
  const clean = code.trim().toUpperCase();
  if (!/^PUNI\d{6,}$/.test(clean)) throw new Error("Mã đơn không hợp lệ.");
  return withTx(async (c) => {
    const r = await c.query(`SELECT id, status FROM "Order" WHERE code=$1 FOR UPDATE`, [clean]);
    if (!r.rowCount) throw new Error("Không tìm thấy đơn.");
    const st = r.rows[0].status as string;
    if (st === "PAID" || st === "DELIVERED" || st === "COMPLETED") return { status: st, alreadyPaid: true };
    if (st !== "AWAITING_PAYMENT" && st !== "PENDING") throw new Error(`Đơn đang ở trạng thái ${st} — không chốt thanh toán được.`);
    await c.query(`UPDATE "Order" SET status='PAID', "paidAt"=now(), "paymentRef"=$1, "updatedAt"=now() WHERE id=$2`, [paymentRef, r.rows[0].id]);
    return { status: "PAID", alreadyPaid: false };
  });
}

/** Đọc snapshot tiền tệ + số phải trả của 1 đơn cho webhook đối
 *  soát (PayMeGate): null khi đơn không tồn tại. */
export async function getPuniOrderMoneyByCode(code: string): Promise<{
  status: string; payMethod: string | null; payableVnd: string;
  displayCurrency: string | null; displayAmount: string | null; payMeta: string | null;
} | null> {
  await ensureOrderFxColumns();
  const p = getPuniPool();
  const r = await p.query(
    `SELECT status::text AS status, "payMethod", "payMeta", "totalVnd"::text AS "totalVnd",
            "discountVnd"::text AS "discountVnd", "displayCurrency", "displayAmount"
     FROM "Order" WHERE code = $1`,
    [code.trim().toUpperCase()],
  );
  if (!r.rowCount) return null;
  const o = r.rows[0] as {
    status: string; payMethod: string | null; payMeta: string | null;
    totalVnd: string; discountVnd: string; displayCurrency: string | null; displayAmount: string | null;
  };
  return {
    status: o.status,
    payMethod: normPuniPayMethod(o.payMethod),
    payableVnd: (BigInt(o.totalVnd || "0") - BigInt(o.discountVnd || "0")).toString(),
    displayCurrency: o.displayCurrency,
    displayAmount: o.displayAmount,
    payMeta: o.payMeta,
  };
}

// ---------- Cổng thanh toán (bảng Setting của bot) ----------

export const PAY_SETTING_KEYS = {
  enabled: "pay_enabled",
  provider: "pay_provider",
  bankCode: "pay_bank_code",
  bankAccount: "pay_bank_account",
  bankHolder: "pay_bank_holder",
  webhookSecret: "pay_webhook_secret",
  sessionMinutes: "pay_session_minutes",
  // Boltcoin — nhà cung cấp THỨ HAI trong CÙNG một cổng của bot (Tín
  // chốt 2026-11-30: "Chỉ có 1 cổng thanh toán của bot thôi gồm sepay
  // và boltcoin"). Khoá pay_boltcoin_* RIÊNG trong cùng bảng Setting của
  // bot; secret/API key lưu MÃ HOÁ như secret SePay.
  boltcoinEnabled: "pay_boltcoin_enabled",
  boltcoinApiUrl: "pay_boltcoin_api_url",
  boltcoinApiKey: "pay_boltcoin_api_key",
  boltcoinWebhookSecret: "pay_boltcoin_webhook_secret",
  boltcoinNetworks: "pay_boltcoin_networks",
  boltcoinRateVnd: "pay_boltcoin_rate_vnd",
} as const;

/** Mạng Boltcoin hợp lệ (mã nội bộ — ánh xạ mã API TRC20/BEP20... ở
 *  biên gọi Boltcoin phía bot, giống lib/boltcoin của web). */
export const PUNI_BOLTCOIN_NETWORKS = ["TRON", "BSC", "ETHEREUM", "POLYGON", "SOLANA", "BASE"] as const;
export const PUNI_BOLTCOIN_DEFAULT_API_URL = "https://api.boltcoin.co";

export type PuniBoltcoinConfig = {
  enabled: boolean;
  apiUrl: string;
  /** Mạng đang bật theo thứ tự ưu tiên; phần tử đầu = mạng mặc định
   *  (API Boltcoin mỗi đơn chỉ nhận đúng 1 mạng). */
  networks: string[];
  /** Tỉ giá VNĐ cho 1 USDT tại cổng này — bot quy đổi tổng đơn VNĐ
   *  -> USDT khi tạo đơn Boltcoin (tối thiểu 1 USDT theo tài liệu). */
  rateVndPerUsdt: number;
  hasApiKey: boolean;
  hasWebhookSecret: boolean;
};

export type PuniPayConfig = {
  enabled: boolean;
  provider: string;
  bankCode: string;
  bankAccount: string;
  bankHolder: string;
  sessionMinutes: number;
  hasSecret: boolean;
  boltcoin: PuniBoltcoinConfig;
};

export function parsePuniBoltcoinNetworks(raw: string | null | undefined): string[] {
  const list = String(raw ?? "")
    .split(",").map((x) => x.trim().toUpperCase())
    .filter((x, i, a) => (PUNI_BOLTCOIN_NETWORKS as readonly string[]).includes(x) && a.indexOf(x) === i);
  return list.length ? list : ["TRON"];
}

async function getSettingRaw(c: PoolClient | Pool, key: string): Promise<string | null> {
  const r = await c.query(`SELECT value FROM "Setting" WHERE key=$1`, [key]);
  return r.rowCount ? (r.rows[0].value as string) : null;
}

export async function getPuniPayConfig(): Promise<PuniPayConfig> {
  const p = getPuniPool();
  const keys = Object.values(PAY_SETTING_KEYS);
  const r = await p.query(`SELECT key, value FROM "Setting" WHERE key = ANY($1)`, [keys]);
  const m = new Map<string, string>(r.rows.map((x: { key: string; value: string }) => [x.key, x.value]));
  const session = parseInt(m.get(PAY_SETTING_KEYS.sessionMinutes) ?? "", 10);
  const bntRate = parseInt(m.get(PAY_SETTING_KEYS.boltcoinRateVnd) ?? "", 10);
  return {
    enabled: m.get(PAY_SETTING_KEYS.enabled) === "1",
    provider: m.get(PAY_SETTING_KEYS.provider) ?? "",
    bankCode: m.get(PAY_SETTING_KEYS.bankCode) ?? "",
    bankAccount: m.get(PAY_SETTING_KEYS.bankAccount) ?? "",
    bankHolder: m.get(PAY_SETTING_KEYS.bankHolder) ?? "",
    sessionMinutes: Number.isFinite(session) && session >= 1 && session <= 1440 ? session : 15,
    hasSecret: !!(m.get(PAY_SETTING_KEYS.webhookSecret) ?? "").trim(),
    boltcoin: {
      enabled: m.get(PAY_SETTING_KEYS.boltcoinEnabled) === "1",
      apiUrl: (m.get(PAY_SETTING_KEYS.boltcoinApiUrl) ?? "").trim().replace(/\/+$/, "") || PUNI_BOLTCOIN_DEFAULT_API_URL,
      networks: parsePuniBoltcoinNetworks(m.get(PAY_SETTING_KEYS.boltcoinNetworks)),
      rateVndPerUsdt: Number.isFinite(bntRate) && bntRate > 0 ? bntRate : 0,
      hasApiKey: !!(m.get(PAY_SETTING_KEYS.boltcoinApiKey) ?? "").trim(),
      hasWebhookSecret: !!(m.get(PAY_SETTING_KEYS.boltcoinWebhookSecret) ?? "").trim(),
    },
  };
}

export async function savePuniPayConfig(body: Record<string, unknown>): Promise<PuniPayConfig> {
  const provider = cleanText(body.provider, 40);
  const bankCode = cleanText(body.bankCode, 40).toUpperCase();
  const bankAccount = cleanText(body.bankAccount, 40).replace(/\s+/g, "");
  const bankHolder = cleanText(body.bankHolder, 120);
  const enabled = body.enabled === true;
  const sessionRaw = typeof body.sessionMinutes === "number" ? body.sessionMinutes : parseInt(String(body.sessionMinutes ?? ""), 10);
  const sessionMinutes = Number.isFinite(sessionRaw) && sessionRaw >= 1 && sessionRaw <= 1440 ? Math.floor(sessionRaw) : 15;
  if (enabled && (!bankCode || !bankAccount)) throw new Error("Bật cổng thì phải có mã ngân hàng + số tài khoản nhận.");
  if (bankAccount && !/^\d{4,32}$/.test(bankAccount)) throw new Error("Số tài khoản chỉ gồm chữ số (4–32 số).");
  const secretInput = typeof body.webhookSecret === "string" ? body.webhookSecret.trim() : "";
  // Mã hoá secret TRƯỚC khi mở transaction (lỗi khoá = dừng, không ghi nửa vời).
  const secretEnc = secretInput ? encryptStockData(secretInput) : null;

  // ── Boltcoin (nhà cung cấp thứ hai trong cùng cổng) ──
  // body.boltcoin vắng mặt = giữ nguyên toàn bộ cấu hình Boltcoin đã lưu
  // (tương thích ngược với nơi gọi cũ chỉ lưu phần SePay).
  const bntRaw = (body.boltcoin ?? null) as Record<string, unknown> | null;
  let bnt: {
    enabled: boolean; apiUrl: string; networks: string[]; rateVndPerUsdt: number;
    apiKeyEnc: string | null; secretEnc: string | null;
  } | null = null;
  if (bntRaw) {
    const current = await getPuniPayConfig();
    const apiUrl = cleanText(bntRaw.apiUrl, 200).replace(/\/+$/, "");
    if (apiUrl && !/^https:\/\//i.test(apiUrl)) throw new Error("URL API Boltcoin phải bắt đầu bằng https://");
    const networks = parsePuniBoltcoinNetworks(
      Array.isArray(bntRaw.networks) ? bntRaw.networks.map((x) => String(x)).join(",") : String(bntRaw.networks ?? ""),
    );
    const rateRaw = typeof bntRaw.rateVndPerUsdt === "number" ? bntRaw.rateVndPerUsdt : parseInt(String(bntRaw.rateVndPerUsdt ?? ""), 10);
    const rate = Number.isFinite(rateRaw) && rateRaw > 0 ? Math.floor(rateRaw) : 0;
    const apiKeyInput = typeof bntRaw.apiKey === "string" ? bntRaw.apiKey.trim() : "";
    const bntSecretInput = typeof bntRaw.webhookSecret === "string" ? bntRaw.webhookSecret.trim() : "";
    const enabledBnt = bntRaw.enabled === true;
    if (enabledBnt) {
      if (!apiKeyInput && !current.boltcoin.hasApiKey) throw new Error("Bật Boltcoin thì phải có API Key (nhập mới hoặc đã lưu).");
      if (!bntSecretInput && !current.boltcoin.hasWebhookSecret) throw new Error("Bật Boltcoin thì phải có Webhook Secret (nhập mới hoặc đã lưu).");
      if (!(rate > 0)) throw new Error("Bật Boltcoin thì phải có tỉ giá VNĐ/USDT lớn hơn 0.");
    }
    bnt = {
      enabled: enabledBnt,
      apiUrl,
      networks,
      rateVndPerUsdt: rate,
      apiKeyEnc: apiKeyInput ? encryptStockData(apiKeyInput) : null,
      secretEnc: bntSecretInput ? encryptStockData(bntSecretInput) : null,
    };
  }

  await withTx(async (c) => {
    const upsert = async (key: string, value: string, isSecret = false) => {
      await c.query(
        `INSERT INTO "Setting" (key, value, "isSecret", "createdAt", "updatedAt") VALUES ($1,$2,$3,now(),now())
         ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, "isSecret"=EXCLUDED."isSecret", "updatedAt"=now()`,
        [key, value, isSecret],
      );
    };
    await upsert(PAY_SETTING_KEYS.enabled, enabled ? "1" : "0");
    await upsert(PAY_SETTING_KEYS.provider, provider);
    await upsert(PAY_SETTING_KEYS.bankCode, bankCode);
    await upsert(PAY_SETTING_KEYS.bankAccount, bankAccount);
    await upsert(PAY_SETTING_KEYS.bankHolder, bankHolder);
    await upsert(PAY_SETTING_KEYS.sessionMinutes, String(sessionMinutes));
    if (secretEnc !== null) await upsert(PAY_SETTING_KEYS.webhookSecret, secretEnc, true);
    if (bnt) {
      await upsert(PAY_SETTING_KEYS.boltcoinEnabled, bnt.enabled ? "1" : "0");
      await upsert(PAY_SETTING_KEYS.boltcoinApiUrl, bnt.apiUrl);
      await upsert(PAY_SETTING_KEYS.boltcoinNetworks, bnt.networks.join(","));
      await upsert(PAY_SETTING_KEYS.boltcoinRateVnd, bnt.rateVndPerUsdt > 0 ? String(bnt.rateVndPerUsdt) : "");
      if (bnt.apiKeyEnc !== null) await upsert(PAY_SETTING_KEYS.boltcoinApiKey, bnt.apiKeyEnc, true);
      if (bnt.secretEnc !== null) await upsert(PAY_SETTING_KEYS.boltcoinWebhookSecret, bnt.secretEnc, true);
    }
  });
  return getPuniPayConfig();
}

export async function getStoredWebhookSecret(): Promise<string | null> {
  const raw = await getSettingRaw(getPuniPool(), PAY_SETTING_KEYS.webhookSecret);
  if (!raw) return null;
  try {
    return decryptStockData(raw);
  } catch {
    return null;
  }
}

// ---------- Webhook cổng thanh toán (SePay-style) ----------

export function timingSafeEq(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export type WebhookResult = { httpStatus: number; payload: Record<string, unknown> };

/**
 * Lõi webhook SePay cho bot: xác thực secret (header Authorization
 * dạng "Apikey <secret>" hoặc "Bearer <secret>") -> tìm mã đơn PUNI*
 * trong nội dung chuyển khoản -> khớp ĐÚNG số tiền -> đặt PAID.
 * Mọi trường hợp không khớp đều KHÔNG đổi trạng thái đơn (fail-closed)
 * và trả 200 (kèm ok:false) để cổng không retry dồn dập, trừ sai
 * secret = 401 và chưa cấu hình secret = 503.
 */
export async function handlePuniSepayWebhook(authHeader: string | null, body: Record<string, unknown>): Promise<WebhookResult> {
  const secret = await getStoredWebhookSecret();
  if (!secret) return { httpStatus: 503, payload: { ok: false, error: "webhook_secret_not_configured" } };
  const token = (authHeader || "").replace(/^(Apikey|Bearer)\s+/i, "").trim();
  if (!token || !timingSafeEq(token, secret)) return { httpStatus: 401, payload: { ok: false, error: "invalid_secret" } };

  const content = typeof body.content === "string" ? body.content : "";
  const codeField = typeof body.code === "string" ? body.code : "";
  const hay = `${content} ${codeField}`.toUpperCase();
  const match = hay.match(/PUNI\d{6,}/);
  if (!match) return { httpStatus: 200, payload: { ok: true, ignored: true, reason: "no_order_code" } };
  const orderCode = match[0];

  const amountRaw = body.transferAmount;
  const amount = typeof amountRaw === "number" ? BigInt(Math.trunc(amountRaw)) : (/^\d+$/.test(String(amountRaw ?? "")) ? BigInt(String(amountRaw)) : null);
  if (amount === null) return { httpStatus: 200, payload: { ok: false, error: "invalid_amount" } };
  const ref = typeof body.referenceCode === "string" && body.referenceCode ? body.referenceCode : (typeof body.id === "number" || typeof body.id === "string" ? String(body.id) : "sepay");

  return withTx(async (c) => {
    const r = await c.query(`SELECT id, status, "totalVnd"::text AS total, "discountVnd"::text AS discount FROM "Order" WHERE code=$1 FOR UPDATE`, [orderCode]);
    if (!r.rowCount) return { httpStatus: 200, payload: { ok: true, ignored: true, reason: "order_not_found" } } as WebhookResult;
    const st = r.rows[0].status as string;
    if (st === "PAID" || st === "DELIVERED" || st === "COMPLETED") {
      return { httpStatus: 200, payload: { ok: true, alreadyPaid: true } } as WebhookResult;
    }
    if (st !== "AWAITING_PAYMENT" && st !== "PENDING") {
      return { httpStatus: 200, payload: { ok: false, error: "order_not_payable", status: st } } as WebhookResult;
    }
    // Số tiền phải khớp = tổng - giảm giá (mã giảm giá áp vào đơn
    // làm giảm số khách phải chuyển; khớp tổng gốc sẽ không bao
    // giờ qua với đơn có giảm).
    const payable = BigInt(r.rows[0].total) - BigInt(r.rows[0].discount ?? "0");
    if (payable !== amount) {
      return { httpStatus: 200, payload: { ok: false, error: "amount_mismatch" } } as WebhookResult;
    }
    await c.query(`UPDATE "Order" SET status='PAID', "paidAt"=now(), "paymentRef"=$1, "updatedAt"=now() WHERE id=$2`, [`SEPAY:${ref}`, r.rows[0].id]);
    return { httpStatus: 200, payload: { ok: true, paid: true, orderCode } } as WebhookResult;
  });
}

// ---------- Webhook Boltcoin cho bot Puni Store ----------

export async function getStoredBoltcoinWebhookSecret(): Promise<string | null> {
  const raw = await getSettingRaw(getPuniPool(), PAY_SETTING_KEYS.boltcoinWebhookSecret);
  if (!raw) return null;
  try {
    return decryptStockData(raw);
  } catch {
    return null;
  }
}

/** Kiểm chữ ký webhook Boltcoin theo tài liệu: HMAC-SHA256 bằng
 *  webhook secret trên chuỗi "<timestamp_ms>.<raw body>", header
 *  X-Boltcoin-Webhook-Timestamp / X-Boltcoin-Webhook-Signature, cửa sổ
 *  5 phút (giống hệt lib/boltcoin của web). */
export function verifyBoltcoinWebhookSignature(secret: string, timestamp: string, rawBody: string, signature: string): boolean {
  if (!secret || !timestamp || !signature) return false;
  const ts = parseInt(timestamp, 10);
  if (!ts || Math.abs(Date.now() - ts) > 5 * 60 * 1000) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature.toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export type PuniBoltcoinWebhookInput = {
  timestamp: string | null;
  signature: string | null;
  rawBody: string;
  body: Record<string, unknown> | null;
};

/**
 * Lõi webhook Boltcoin cho bot: xác thực chữ ký HMAC -> khớp mã đơn
 * (externalOrderId = mã đơn PUNI*, từ 2026-12-02 mang hậu tố
 * mạng "-<MẠNG>" — tách về mã đơn + mạng bằng
 * parsePuniBoltcoinExternalId, số USDT đối chiếu theo artefacts
 * CỦA MẠNG ĐÓ) -> trạng thái cuối CONFIRMED /
 * COMPLETED mới đặt PAID, kèm khớp số USDT thực nhận với số USDT
 * bot đã chốt lúc tạo đơn Boltcoin (lưu ở Order.payMeta). Mọi trường
 * hợp không khớp đều KHÔNG đổi trạng thái đơn (fail-closed) và trả
 * 200 kèm ok:false/ignored để cổng không retry dồn dập; sai chữ ký
 * = 401, chưa cấu hình secret = 503. Idempotent: đơn đã PAID trở đi
 * trả alreadyPaid — cùng đường chốt PAID như webhook SePay và nút
 * admin xác nhận, poller của bot giao hàng sau đó.
 */
export async function handlePuniBoltcoinWebhook(input: PuniBoltcoinWebhookInput): Promise<WebhookResult> {
  const secret = await getStoredBoltcoinWebhookSecret();
  if (!secret) return { httpStatus: 503, payload: { ok: false, error: "webhook_secret_not_configured" } };
  if (!verifyBoltcoinWebhookSignature(secret, input.timestamp ?? "", input.rawBody, input.signature ?? "")) {
    return { httpStatus: 401, payload: { ok: false, error: "invalid_signature" } };
  }
  const body = input.body;
  if (!body) return { httpStatus: 400, payload: { ok: false, error: "invalid_json" } };

  const status = String(body.status ?? "").toUpperCase();
  if (status === "EXPIRED" || status === "FAILED") {
    // Đơn tự hết hạn theo phiên của bot (poller huỷ + nhả kho) — webhook chỉ ghi nhận.
    return { httpStatus: 200, payload: { ok: true, ignored: true, reason: `status_${status.toLowerCase()}` } };
  }
  if (status !== "CONFIRMED" && status !== "COMPLETED") {
    return { httpStatus: 200, payload: { ok: true, ignored: true, reason: "not_final", status: status || null } };
  }

  // externalOrderId: dạng MỚI "<mã đơn>-<MẠNG>" (mỗi mạng một
  // order riêng ở cổng — xem puniBoltcoinExternalId); dạng CŨ
  // trần vẫn nhận (network = null, đi đường tương thích cũ).
  const parsedExt = parsePuniBoltcoinExternalId(String(body.externalOrderId ?? ""));
  const orderCode = parsedExt.code;
  const extNetwork = parsedExt.network;
  if (!/^PUNI\d{6,}$/.test(orderCode)) {
    return { httpStatus: 200, payload: { ok: true, ignored: true, reason: "no_order_code" } };
  }
  const eventId = String(body.eventId ?? "").trim();
  const txHash = String(body.txHash ?? "").trim();
  const ref = eventId || txHash || "boltcoin";
  const paidRaw = body.paidAmount ?? body.merchantNetAmount;
  const paidAmount = paidRaw === undefined || paidRaw === null || paidRaw === "" ? NaN : Number(paidRaw);

  return withTx(async (c) => {
    const r = await c.query(
      `SELECT id, status, "payMethod" AS method, "payMeta" AS meta FROM "Order" WHERE code=$1 FOR UPDATE`,
      [orderCode],
    );
    if (!r.rowCount) return { httpStatus: 200, payload: { ok: true, ignored: true, reason: "order_not_found" } } as WebhookResult;
    const st = r.rows[0].status as string;
    if (st === "PAID" || st === "DELIVERED" || st === "COMPLETED") {
      return { httpStatus: 200, payload: { ok: true, alreadyPaid: true } } as WebhookResult;
    }
    if (st !== "AWAITING_PAYMENT" && st !== "PENDING") {
      return { httpStatus: 200, payload: { ok: false, error: "order_not_payable", status: st } } as WebhookResult;
    }
    const method = (r.rows[0].method as string | null) ?? "";
    // Luồng chọn cổng ở màn thanh toán: khách có thể đã ĐỔI sang
    // cổng khác sau khi yêu cầu USDT này được tạo — tiền về cổng
    // nào KHỚP thì chốt cổng đó (miễn đơn có artefacts Boltcoin
    // thật trong payMeta). Đơn CHƯA từng khởi tạo Boltcoin mà
    // đang khoá ở cổng khác thì vẫn mismatch như cũ.
    const metaRaw = r.rows[0].meta as string | null;
    let bntArtifact = puniGatewayArtifact(metaRaw, "BOLTCOIN");
    if (extNetwork) {
      // Tiền về theo order của MẠNG có hậu tố: đối chiếu
      // artefacts CỦA MẠNG ĐÓ (số USDT của order mạng đó —
      // cổng có thể lệch thập phân khác nhau theo từng order).
      // Đơn chưa từng khởi tạo order cho mạng này -> KHÔNG
      // chốt (fail-closed), chờ xử lý tay.
      const netArtifact = puniBoltcoinNetworkArtifact(metaRaw, extNetwork);
      if (!netArtifact) {
        return { httpStatus: 200, payload: { ok: false, error: "network_mismatch" } } as WebhookResult;
      }
      bntArtifact = netArtifact;
    }
    if (!bntArtifact && method && method !== "BOLTCOIN") {
      return { httpStatus: 200, payload: { ok: false, error: "method_mismatch" } } as WebhookResult;
    }
    // Khớp số USDT: bot chốt số phải trả CHÍNH XÁC trong payMeta lúc
    // tạo đơn Boltcoin (cổng đối soát bằng số tiền duy nhất). Có số
    // thực nhận mà lệch quá 1e-6 USDT = không chốt, chờ xử lý tay.
    let expected = NaN;
    if (bntArtifact) expected = Number(bntArtifact.cryptoAmount);
    else {
      try {
        const meta = JSON.parse((r.rows[0].meta as string | null) ?? "{}") as Record<string, unknown>;
        expected = Number(meta.cryptoAmount);
      } catch { /* payMeta hỏng -> coi như không có số chốt, dựa vào chữ ký + trạng thái của cổng */ }
    }
    if (Number.isFinite(expected) && expected > 0 && Number.isFinite(paidAmount) && Math.abs(paidAmount - expected) > 0.000001) {
      return { httpStatus: 200, payload: { ok: false, error: "amount_mismatch" } } as WebhookResult;
    }
    await c.query(`UPDATE "Order" SET status='PAID', "paidAt"=now(), "paymentRef"=$1, "updatedAt"=now() WHERE id=$2`, [`BOLTCOIN:${ref}`, r.rows[0].id]);
    return { httpStatus: 200, payload: { ok: true, paid: true, orderCode } } as WebhookResult;
  });
}

// ---------- Mặt NGƯỜI DÙNG (Mini App /user — chỉ dữ liệu của chính chủ) ----------
//
// Nhóm hàm này phục vụ /api/activity/user/*: MỌI truy vấn đều khoá
// theo đúng Discord ID lấy từ PHIÊN Activity đã xác thực phía
// server (không nhận ID từ client) — user A không thể đọc đơn của
// user B kể cả khi biết mã đơn (getPuniUserOrder lọc cả code lẫn
// userId, không khớp = null như đơn không tồn tại). BXH là số liệu
// TỔNG HỢP của cộng đồng (tên + hạng + tổng chi tiêu của các đơn
// đã chốt tiền) — đúng tính chất bảng xếp hạng thông thường, không
// kèm dữ liệu cá nhân nào khác của người khác.

/** Trạng thái đơn được tính là "đã chốt tiền" cho thống kê khách +
 *  BXH: tiền đã xác nhận và đơn không bị huỷ/hoàn. */
const PUNI_PAID_STATUSES = ["PAID", "DELIVERED", "COMPLETED"] as const;

export type PuniSelfProfile = {
  id: string;
  username: string;
  globalName: string | null;
  /** Ngày DiscordUser được tạo trong DB bot (lần đầu bot ghi nhận
   *  khách) — null khi khách chưa từng có dòng trong DB bot. */
  memberSince: string | null;
  /** TỔNG số đơn của khách (mọi trạng thái) — mục thống kê "Đơn
   *  hàng" DUY NHẤT của hồ sơ (Tín lệnh 2026-11-30: bỏ tách số
   *  đơn thành công khỏi bề mặt API người dùng). */
  orderCount: number;
  spentVnd: string;
};

/** Hồ sơ của CHÍNH khách trong DB bot + thống kê đơn của chính họ.
 *  Chưa có dòng DiscordUser (chưa từng mua/tương tác qua bot) ->
 *  null; tầng API tự dựng hồ sơ rỗng từ phiên, không bịa số liệu. */
export async function getPuniSelfProfile(discordId: string): Promise<PuniSelfProfile | null> {
  const p = getPuniPool();
  const r = await p.query(
    `SELECT u.id, u.username, u."globalName", u."createdAt" AS "memberSince",
            (SELECT COUNT(*)::int FROM "Order" o WHERE o."userId" = u.id) AS "orderCount",
            (SELECT COALESCE(SUM(o."totalVnd"), 0)::text FROM "Order" o WHERE o."userId" = u.id AND o.status::text = ANY($2)) AS "spentVnd"
     FROM "DiscordUser" u WHERE u.id = $1`,
    [discordId, [...PUNI_PAID_STATUSES]],
  );
  return r.rowCount ? (r.rows[0] as PuniSelfProfile) : null;
}

export type PuniSelfOrderRow = {
  code: string; status: string; totalVnd: string; discountVnd: string; payableVnd: string; createdAt: string;
  paidAt: string | null; expiresAt: string | null; payMethod: string | null; itemSummary: string;
};

/** Nhóm lọc trạng thái cho danh sách đơn của khách (khớp các chip
 *  lọc Tín chốt): mỗi nhóm ánh xạ về đúng tập trạng thái Order của
 *  bot. PENDING (đơn đang xử lý ở tầng lõi) nằm cùng nhóm chờ
 *  thanh toán; COMPLETED là bước sau giao hàng nên cùng nhóm đã
 *  giao. Ngoài nhóm, API cũng nhận tên trạng thái gốc. */
export const PUNI_ORDER_STATUS_GROUPS: Record<string, string[]> = {
  awaiting: ["AWAITING_PAYMENT", "PENDING"],
  paid: ["PAID"],
  delivered: ["DELIVERED", "COMPLETED"],
  canceled: ["CANCELED"],
  refunded: ["REFUNDED"],
};
const PUNI_ORDER_STATUSES = ["PENDING", "AWAITING_PAYMENT", "PAID", "DELIVERED", "COMPLETED", "CANCELED", "REFUNDED"];

/** Chuẩn hoá tham số lọc trạng thái: trả mảng trạng thái cần lọc,
 *  null = không lọc. Giá trị lạ -> null (không lọc) — lớp khoá dữ
 *  liệu thật là "userId" của phiên, không nằm ở tham số này. */
export function puniOrderStatusFilter(raw: string | null | undefined): string[] | null {
  const v = String(raw || "").trim().toLowerCase();
  if (!v || v === "all") return null;
  if (PUNI_ORDER_STATUS_GROUPS[v]) return PUNI_ORDER_STATUS_GROUPS[v];
  const exact = PUNI_ORDER_STATUSES.find((s) => s.toLowerCase() === v);
  return exact ? [exact] : null;
}

export type PuniSelfOrderQuery = { q?: string; status?: string | null; limit?: number; offset?: number };

/** Đơn hàng của CHÍNH khách (lọc cứng "userId" = chủ phiên), mới
 *  nhất trước, có TÌM KIẾM (mã đơn / tên sản phẩm / tên gói — chỉ
 *  trong đơn của chính chủ) + LỌC TRẠNG THÁI + PHÂN TRANG
 *  (limit/offset, kèm tổng số khớp để UI tải thêm). Không có
 *  đường nào để liệt kê đơn người khác ở đây: điều kiện userId
 *  nằm trong CÙNG mệnh đề WHERE với tìm kiếm/lọc. */
export async function listPuniSelfOrders(
  discordId: string,
  opts: PuniSelfOrderQuery = {},
): Promise<{ orders: PuniSelfOrderRow[]; total: number }> {
  const p = getPuniPool();
  const limit = Math.min(Math.max(Math.floor(opts.limit ?? 20) || 20, 1), 100);
  const offset = Math.min(Math.max(Math.floor(opts.offset ?? 0) || 0, 0), 100_000);
  const where: string[] = [`o."userId" = $1`];
  const params: unknown[] = [discordId];
  const statuses = puniOrderStatusFilter(opts.status);
  if (statuses) {
    params.push(statuses);
    where.push(`o.status::text = ANY($${params.length})`);
  }
  const q = String(opts.q || "").trim().slice(0, 60);
  if (q) {
    // Thoát ký tự đặc biệt của LIKE để khách gõ %/_ không thành
    // toán tử — tìm đúng chuỗi con theo nghĩa đen.
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    params.push(like);
    const n = params.length;
    where.push(`(o.code ILIKE $${n} ESCAPE '\\' OR EXISTS (
      SELECT 1 FROM "OrderItem" i2 WHERE i2."orderId" = o.id
        AND (i2."productName" ILIKE $${n} ESCAPE '\\' OR i2."variantName" ILIKE $${n} ESCAPE '\\')
    ))`);
  }
  const whereSql = where.join(" AND ");
  const [rows, count] = await Promise.all([
    p.query(
      `SELECT o.code, o.status, o."totalVnd"::text AS "totalVnd", o."discountVnd"::text AS "discountVnd", o."createdAt", o."paidAt", o."expiresAt", o."payMethod",
              COALESCE(string_agg(i."productName" || ' ×' || i.quantity, ', ' ORDER BY i.id), '') AS "itemSummary"
       FROM "Order" o LEFT JOIN "OrderItem" i ON i."orderId" = o.id
       WHERE ${whereSql}
       GROUP BY o.id ORDER BY o."createdAt" DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    ),
    p.query(`SELECT COUNT(*)::int AS total FROM "Order" o WHERE ${whereSql}`, params),
  ]);
  const orders = (rows.rows as Record<string, unknown>[]).map((r) => ({
    ...r,
    // Sentinel NONE (chưa chọn cổng) không lộ ra bề mặt khách.
    payMethod: normPuniPayMethod(r.payMethod as string | null),
    payableVnd: (BigInt(String(r.totalVnd ?? "0")) - BigInt(String(r.discountVnd ?? "0"))).toString(),
  })) as unknown as PuniSelfOrderRow[];
  return { orders, total: count.rows[0]?.total ?? 0 };
}

export type PuniSelfOrderDetail = {
  order: {
    code: string; status: string; totalVnd: string; discountVnd: string; payableVnd: string;
    couponCode: string | null;
    note: string | null;
    createdAt: string; updatedAt: string; expiresAt: string | null;
    paidAt: string | null; payMethod: string | null;
  };
  items: {
    productName: string; variantName: string; priceVnd: string; quantity: number;
    hasDelivery: boolean;
    /** Nội dung đã giao ĐÃ GIẢI MÃ — chỉ có khi item đã giao và
     *  giải mã được; lỗi giải mã -> null (fail-closed, không lộ
     *  dữ liệu mã hoá thô). */
    deliveryData: string | null;
  }[];
};

/** Chi tiết 1 đơn của CHÍNH khách: lọc cả mã đơn lẫn chủ đơn —
 *  mã đơn của người khác trả null y như không tồn tại (không lộ
 *  cả việc đơn có tồn tại hay không). Đơn ĐÃ GIAO thì trả kèm nội
 *  dung đã giao đã giải mã cho CHÍNH chủ đơn (Tín chốt 2026-11-30
 *  08:12 EST: bot không gửi ảnh hoá đơn vào DM nữa, khách xem đơn
 *  trong /user nên chi tiết đơn phải đủ thay ảnh hoá đơn) — giải
 *  mã bằng đúng cơ chế reveal của getPuniOrder (decryptStockData),
 *  và việc giải mã chỉ xảy ra SAU khi đã khớp chủ đơn ở truy vấn
 *  trên, nên không có đường nào giải mã hàng của người khác. */
export async function getPuniSelfOrder(discordId: string, code: string): Promise<PuniSelfOrderDetail | null> {
  const p = getPuniPool();
  const o = await p.query(
    `SELECT o.id, o.code, o.status, o."totalVnd"::text AS "totalVnd", o."discountVnd"::text AS "discountVnd", o.note, o."createdAt", o."updatedAt",
            o."expiresAt", o."paidAt", o."payMethod",
            (SELECT cp.code FROM "CouponRedemption" cr JOIN "Coupon" cp ON cp.id = cr."couponId"
              WHERE cr."orderId" = o.id AND cr.status IN ('RESERVED', 'USED')) AS "couponCode"
     FROM "Order" o WHERE o.code = $1 AND o."userId" = $2`,
    [code, discordId],
  );
  if (!o.rowCount) return null;
  const items = await p.query(
    `SELECT "productName", "variantName", "priceVnd"::text AS "priceVnd", quantity, "deliveryData"
     FROM "OrderItem" WHERE "orderId" = $1 ORDER BY id ASC`,
    [o.rows[0].id],
  );
  const { id: _id, ...orderRaw } = o.rows[0] as Record<string, unknown>;
  const order = {
    ...orderRaw,
    payMethod: normPuniPayMethod(orderRaw.payMethod as string | null),
    payableVnd: (BigInt(String(orderRaw.totalVnd ?? "0")) - BigInt(String(orderRaw.discountVnd ?? "0"))).toString(),
  } as PuniSelfOrderDetail["order"];
  return {
    order,
    items: items.rows.map((it: { productName: string; variantName: string; priceVnd: string; quantity: number; deliveryData: string | null }) => {
      let delivered: string | null = null;
      if (it.deliveryData) {
        try { delivered = decryptStockData(it.deliveryData); } catch { delivered = null; }
      }
      return {
        productName: it.productName,
        variantName: it.variantName,
        priceVnd: it.priceVnd,
        quantity: it.quantity,
        hasDelivery: !!it.deliveryData,
        deliveryData: delivered,
      };
    }),
  };
}

export type PuniLeaderboardRow = {
  rank: number; discordId: string; username: string; globalName: string | null;
  spentVnd: string; paidOrderCount: number; isSelf: boolean;
};

export type PuniLeaderboard = {
  top: PuniLeaderboardRow[];
  self: { rank: number; spentVnd: string; paidOrderCount: number } | null;
};

/** BXH chi tiêu của cộng đồng bot: tổng tiền các đơn đã chốt
 *  (PAID/DELIVERED/COMPLETED) theo từng khách, hạng theo RANK()
 *  trên tổng chi tiêu. Trả top N + hạng của chính người xem (kể
 *  cả khi ngoài top). Chỉ gồm khách có ít nhất 1 đơn đã chốt. */
export async function getPuniLeaderboard(limit = 20, selfId: string): Promise<PuniLeaderboard> {
  const p = getPuniPool();
  const lim = Math.min(Math.max(limit, 1), 50);
  const cte = `
    WITH agg AS (
      SELECT o."userId" AS id, SUM(o."totalVnd") AS spent, COUNT(*)::int AS orders
      FROM "Order" o WHERE o.status::text = ANY($1)
      GROUP BY o."userId"
    ), ranked AS (
      SELECT a.id, a.spent, a.orders, RANK() OVER (ORDER BY a.spent DESC)::int AS rnk FROM agg a
    )`;
  const [top, self] = await Promise.all([
    p.query(
      `${cte}
       SELECT r.rnk AS rank, r.id AS "discordId", u.username, u."globalName", r.spent::text AS "spentVnd", r.orders AS "paidOrderCount", (r.id = $2) AS "isSelf"
       FROM ranked r JOIN "DiscordUser" u ON u.id = r.id
       WHERE r.rnk <= $3 ORDER BY r.spent DESC, r.id ASC LIMIT $3`,
      [[...PUNI_PAID_STATUSES], selfId, lim],
    ),
    p.query(
      `${cte}
       SELECT r.rnk AS rank, r.spent::text AS "spentVnd", r.orders AS "paidOrderCount"
       FROM ranked r WHERE r.id = $2`,
      [[...PUNI_PAID_STATUSES], selfId],
    ),
  ]);
  return { top: top.rows, self: self.rowCount ? self.rows[0] : null };
}

// ---------- Đánh giá của khách hàng (bảng Feedback dùng chung) -> web ----------
//
// Hệ Feedback DÙNG CHUNG một bảng: khách đánh giá từ Discord
// (/feedback), Mini App hoặc form trên web SAU khi đơn hoàn tất;
// Feedback gắn đơn ("orderId") hoặc gắn thẳng sản phẩm
// ("productId", luồng /feedback). Web hiển thị các đánh giá này
// ở trang chi tiết sản phẩm + khối chung của Decor (Tín lệnh
// 2026-12-01 20:04) — KHÔNG lọc theo nguồn ghi. SAO + ẢNH (Tín chốt 2026-12-01 23:03): phía
// bot đang bổ sung cột rating/productId/ảnh vào Feedback — web
// đọc các cột đó CHỈ khi chúng thật sự tồn tại (phát hiện qua
// information_schema, xem puniFeedbackExtraCols) và hiện sao/
// ảnh THẬT của từng đánh giá; đánh giá cũ không có rating thì
// rating=null và UI KHÔNG vẽ sao — tuyệt đối không bịa sao/
// trung bình sao. Tên khách theo cách hiển thị công khai hiện
// hành của shop: globalName || username.

export type PuniFeedbackItem = {
  id: string;
  content: string;
  createdAt: string;
  customerName: string;
  productName: string | null;
  variantName: string | null;
  rating: number | null;
  imageUrl: string | null;
};

/** TỔNG QUAN SAO (Tín lệnh 2026-12-03 06:13 — khối kiểu app
 *  store ở đầu mục Đánh giá): tính từ Feedback.rating THẬT của
 *  đúng tập đánh giá đang liệt kê — CHỈ đếm đánh giá CÓ rating
 *  (đánh giá cũ/nguồn không có sao thì không vào thống kê,
 *  không suy diễn). average làm tròn 1 chữ số thập phân;
 *  counts[i] = số đánh giá (i+1) sao. stats = null khi DB bot
 *  chưa có cột rating (chưa migrate) — UI khi đó không vẽ khối
 *  tổng quan; ratedTotal = 0 thì UI giữ trạng thái trống. */
export type PuniFeedbackStats = {
  ratedTotal: number;
  average: number | null;
  counts: [number, number, number, number, number];
};

export type PuniFeedbackList = { total: number; items: PuniFeedbackItem[]; stats: PuniFeedbackStats | null };

function buildFeedbackStats(rows: { rating: number | null; n: number }[]): PuniFeedbackStats {
  const counts: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  let ratedTotal = 0;
  let sum = 0;
  for (const r of rows) {
    const star = Number(r.rating);
    const n = Number(r.n) || 0;
    if (!Number.isInteger(star) || star < 1 || star > 5 || n <= 0) continue;
    counts[star - 1] += n;
    ratedTotal += n;
    sum += star * n;
  }
  return {
    ratedTotal,
    average: ratedTotal > 0 ? Math.round((sum / ratedTotal) * 10) / 10 : null,
    counts,
  };
}

function feedbackExtraSelect(extra: PuniFeedbackExtraCols): string {
  return [
    extra.rating ? `f."rating" AS rating` : `NULL AS rating`,
    extra.image ? `f."${extra.image}" AS "imageUrl"` : `NULL AS "imageUrl"`,
  ].join(", ");
}

function feedbackSelect(extra: PuniFeedbackExtraCols): string {
  return `
  SELECT f.id, f.content, f."createdAt", ${feedbackExtraSelect(extra)},
         COALESCE(NULLIF(u."globalName", ''), u.username) AS "customerName",
         COALESCE(pr.name${extra.productId ? `, prf.name` : ``}) AS "productName", v.name AS "variantName"
  FROM "Feedback" f
  JOIN "DiscordUser" u ON u.id = f."userId"
  LEFT JOIN "OrderItem" oi ON oi."orderId" = f."orderId"
  LEFT JOIN "Variant" v ON v.id = oi."variantId"
  LEFT JOIN "Product" pr ON pr.id = v."productId"${extra.productId ? `
  LEFT JOIN "Product" prf ON prf.id = f."productId"` : ``}`;
}

/** Đánh giá của ĐÚNG một sản phẩm catalog bot — MỌI nguồn ghi vào
 *  bảng Feedback dùng chung đều tính (Discord /feedback, Mini App,
 *  form web): khớp qua đơn (Feedback mà đơn của nó có ít nhất 1
 *  dòng OrderItem thuộc sản phẩm này) HOẶC qua cột productId trực
 *  tiếp trên Feedback (đánh giá /feedback không gắn đơn). Một
 *  feedback có thể hiện kèm tên sản phẩm/gói đầu tiên khớp. */
export async function listPuniProductFeedback(productId: string, limit = 20): Promise<PuniFeedbackList> {
  const p = getPuniPool();
  const lim = Math.min(Math.max(limit, 1), 50);
  const extra = await puniFeedbackExtraCols(p);
  const pidOr = extra.productId ? ` OR f."productId" = $1` : ``;
  const pidName = extra.productId
    ? `, (SELECT pr5.name FROM "Product" pr5 WHERE pr5.id = f."productId")`
    : ``;
  const [count, rows, statRows] = await Promise.all([
    p.query(
      `SELECT COUNT(DISTINCT f.id)::int AS n FROM "Feedback" f
       WHERE (EXISTS (
         SELECT 1 FROM "OrderItem" oi JOIN "Variant" v ON v.id = oi."variantId"
         WHERE oi."orderId" = f."orderId" AND v."productId" = $1
       )${pidOr})`,
      [productId],
    ),
    p.query(
      `SELECT f.id, f.content, f."createdAt", ${feedbackExtraSelect(extra)},
              COALESCE(NULLIF(u."globalName", ''), u.username) AS "customerName",
              COALESCE((SELECT pr2.name FROM "OrderItem" oi3 JOIN "Variant" v3 ON v3.id = oi3."variantId"
                JOIN "Product" pr2 ON pr2.id = v3."productId"
               WHERE oi3."orderId" = f."orderId" AND v3."productId" = $1 LIMIT 1)${pidName}) AS "productName",
              (SELECT v4.name FROM "OrderItem" oi4 JOIN "Variant" v4 ON v4.id = oi4."variantId"
               WHERE oi4."orderId" = f."orderId" AND v4."productId" = $1 LIMIT 1) AS "variantName"
       FROM "Feedback" f
       JOIN "DiscordUser" u ON u.id = f."userId"
       WHERE (EXISTS (
         SELECT 1 FROM "OrderItem" oi2 JOIN "Variant" v2 ON v2.id = oi2."variantId"
         WHERE oi2."orderId" = f."orderId" AND v2."productId" = $1
       )${pidOr})
       ORDER BY f."createdAt" DESC LIMIT $2`,
      [productId, lim],
    ),
    extra.rating
      ? p.query(
          `SELECT f."rating" AS rating, COUNT(*)::int AS n FROM "Feedback" f
           WHERE f."rating" IS NOT NULL AND (EXISTS (
             SELECT 1 FROM "OrderItem" oi JOIN "Variant" v ON v.id = oi."variantId"
             WHERE oi."orderId" = f."orderId" AND v."productId" = $1
           )${pidOr})
           GROUP BY f."rating"`,
          [productId],
        )
      : Promise.resolve(null),
  ]);
  return {
    total: Number(count.rows[0]?.n ?? 0),
    items: rows.rows as PuniFeedbackItem[],
    stats: statRows ? buildFeedbackStats(statRows.rows as { rating: number | null; n: number }[]) : null,
  };
}

/** Đánh giá CHUNG gần nhất (mọi sản phẩm, mọi nguồn) — dùng cho
 *  khối đánh giá chung ở trang danh sách bộ sưu tập Decor: đơn
 *  decor đi qua web (PremiumOrder) không có kênh Feedback riêng,
 *  nên khối decor hiển thị pool đánh giá chung của khách hàng. */
export async function listPuniRecentFeedback(limit = 20): Promise<PuniFeedbackList> {
  const p = getPuniPool();
  const lim = Math.min(Math.max(limit, 1), 50);
  const extra = await puniFeedbackExtraCols(p);
  const [count, rows, statRows] = await Promise.all([
    p.query(`SELECT COUNT(*)::int AS n FROM "Feedback"`),
    p.query(`${feedbackSelect(extra)} ORDER BY f."createdAt" DESC LIMIT $1`, [lim]),
    extra.rating
      ? p.query(
          `SELECT f."rating" AS rating, COUNT(*)::int AS n FROM "Feedback" f
           WHERE f."rating" IS NOT NULL GROUP BY f."rating"`,
        )
      : Promise.resolve(null),
  ]);
  const seen = new Set<string>();
  const items: PuniFeedbackItem[] = [];
  for (const r of rows.rows as PuniFeedbackItem[]) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    items.push(r);
  }
  return {
    total: Number(count.rows[0]?.n ?? 0),
    items,
    stats: statRows ? buildFeedbackStats(statRows.rows as { rating: number | null; n: number }[]) : null,
  };
}

// ---------- Autoresponder (DB puni_store — đợt 6) ----------

/**
 * Autoresponder của BOT Puni Store: cấu hình nằm ở bảng
 * "Autoresponder" trong DB puni_store (trước đợt 6 trang Mini App
 * đọc/ghi DB web của bot cũ — đã nối lại sang đây, giữ NGUYÊN hợp
 * đồng ArConfig + validate của lib/autoresponder.ts để giao diện
 * Mini App không đổi). Engine chạy trong bot (repo puni-Store) đọc
 * cùng các bảng này (cache 30s). id là cuid (string) thay cho số
 * nguyên của bản cũ — trang Mini App dùng id dạng opaque nên tương
 * thích. Audit vẫn ghi vào AuditLog của web như các thao tác
 * activity admin khác.
 */
export type PuniArConfig = Omit<ArConfig, "id"> & { id: string };

type PuniArAdmin = { discordId: string; isSuper: boolean };

async function puniArAudit(admin: PuniArAdmin, action: string, targetId: string | null, detail: string): Promise<void> {
  try {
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
      targetType: "autoresponder",
      targetId,
      detail,
    });
  } catch (e) {
    // Audit là lớp ghi dấu phụ: lỗi audit không được làm hỏng thao
    // tác chính trên DB bot (khác DB) — chỉ log lại.
    console.error("[puni-store-ar] audit lỗi", e instanceof Error ? e.message : e);
  }
}

function puniArRowToConfig(r: Record<string, unknown>): PuniArConfig {
  const mtRaw = String(r.matchType || "CONTAINS");
  const matchType = (["EXACT", "CONTAINS", "STARTS_WITH", "ENDS_WITH", "REGEX", "ANY"].includes(mtRaw) ? mtRaw : "CONTAINS") as PuniArConfig["matchType"];
  const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v ?? ""));
  const isoOrNull = (v: unknown): string | null => (v == null ? null : iso(v));
  return {
    id: String(r.id),
    guildId: String(r.guildId),
    name: String(r.name ?? ""),
    enabled: !!r.enabled,
    priority: Number(r.priority) || 0,
    matchType,
    triggers: parseArTriggers(r.triggers as string),
    caseSensitive: !!r.caseSensitive,
    responses: parseArResponses(r.responses as string),
    randomResponse: !!r.randomResponse,
    channelIds: parseArSnowflakes(r.channelIds as string),
    ticketOnly: !!r.ticketOnly,
    roleIds: parseArSnowflakes(r.roleIds as string),
    ignoreStaff: !!r.ignoreStaff,
    ignoreBots: r.ignoreBots !== false,
    perUserLimit: Number(r.perUserLimit) || 0,
    cooldownSec: Number(r.cooldownSec) || 0,
    activeFrom: (r.activeFrom as string | null) ?? null,
    activeTo: (r.activeTo as string | null) ?? null,
    maxTriggers: Number(r.maxTriggers) || 0,
    delaySec: Number(r.delaySec) || 0,
    deleteTrigger: !!r.deleteTrigger,
    replyMode: !!r.replyMode,
    dmMode: !!r.dmMode,
    triggerCount: Number(r.triggerCount) || 0,
    lastTriggeredAt: isoOrNull(r.lastTriggeredAt),
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  };
}

const PUNI_AR_COLUMNS = `id, "guildId", name, enabled, priority, "matchType", triggers, "caseSensitive",
  responses, "randomResponse", "channelIds", "ticketOnly", "roleIds", "ignoreStaff", "ignoreBots",
  "perUserLimit", "cooldownSec", "activeFrom", "activeTo", "maxTriggers", "delaySec", "deleteTrigger",
  "replyMode", "dmMode", "triggerCount", "lastTriggeredAt", "createdBy", "createdAt", "updatedAt"`;

export async function listPuniAutoresponders(guildId: string): Promise<PuniArConfig[]> {
  if (!guildId) return [];
  const p = getPuniPool();
  const r = await p.query(
    `SELECT ${PUNI_AR_COLUMNS} FROM "Autoresponder" WHERE "guildId" = $1 ORDER BY priority DESC, "createdAt" ASC`,
    [guildId],
  );
  return r.rows.map((row) => puniArRowToConfig(row as Record<string, unknown>));
}

async function getPuniArRow(guildId: string, id: string): Promise<Record<string, unknown> | null> {
  const p = getPuniPool();
  const r = await p.query(`SELECT ${PUNI_AR_COLUMNS} FROM "Autoresponder" WHERE id = $1 AND "guildId" = $2`, [id, guildId]);
  return r.rowCount ? (r.rows[0] as Record<string, unknown>) : null;
}

export async function savePuniAutoresponder(
  admin: PuniArAdmin,
  guildId: string,
  input: Record<string, unknown>,
): Promise<{ id: string }> {
  const plan = planAutoresponder(input);
  if (!plan.ok) throw new Error(plan.error);
  const d = plan.data;
  const p = getPuniPool();
  const values: unknown[] = [
    d.name, d.enabled, d.priority, d.matchType, JSON.stringify(d.triggers), d.caseSensitive,
    JSON.stringify(d.responses), d.randomResponse, JSON.stringify(d.channelIds), d.ticketOnly,
    JSON.stringify(d.roleIds), d.ignoreStaff, d.ignoreBots, d.perUserLimit, d.cooldownSec,
    d.activeFrom, d.activeTo, d.maxTriggers, d.delaySec, d.deleteTrigger, d.replyMode, d.dmMode,
  ];
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (id) {
    const existing = await getPuniArRow(guildId, id);
    if (!existing) throw new Error("Không tìm thấy Autoresponder.");
    await p.query(
      `UPDATE "Autoresponder" SET name=$1, enabled=$2, priority=$3, "matchType"=$4, triggers=$5, "caseSensitive"=$6,
       responses=$7, "randomResponse"=$8, "channelIds"=$9, "ticketOnly"=$10, "roleIds"=$11, "ignoreStaff"=$12,
       "ignoreBots"=$13, "perUserLimit"=$14, "cooldownSec"=$15, "activeFrom"=$16, "activeTo"=$17, "maxTriggers"=$18,
       "delaySec"=$19, "deleteTrigger"=$20, "replyMode"=$21, "dmMode"=$22, "updatedAt"=now()
       WHERE id=$23 AND "guildId"=$24`,
      [...values, id, guildId],
    );
    await puniArAudit(admin, "activity.autoresponder.save", id, `Sửa Autoresponder "${d.name}" (${id}) của bot Puni Store qua Mini App admin.`);
    return { id };
  }
  const newArId = newId();
  await p.query(
    `INSERT INTO "Autoresponder" (id, "guildId", name, enabled, priority, "matchType", triggers, "caseSensitive",
     responses, "randomResponse", "channelIds", "ticketOnly", "roleIds", "ignoreStaff", "ignoreBots",
     "perUserLimit", "cooldownSec", "activeFrom", "activeTo", "maxTriggers", "delaySec", "deleteTrigger",
     "replyMode", "dmMode", "triggerCount", "lastTriggeredAt", "createdBy", "createdAt", "updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,0,NULL,$25,now(),now())`,
    [newArId, guildId, ...values, admin.discordId],
  );
  await puniArAudit(admin, "activity.autoresponder.create", newArId, `Tạo Autoresponder "${d.name}" (${newArId}) của bot Puni Store qua Mini App admin.`);
  return { id: newArId };
}

export async function setPuniAutoresponderEnabled(
  admin: PuniArAdmin,
  guildId: string,
  id: string,
  enabled: boolean,
): Promise<{ id: string; enabled: boolean }> {
  const existing = await getPuniArRow(guildId, id);
  if (!existing) throw new Error("Không tìm thấy Autoresponder.");
  const p = getPuniPool();
  await p.query(`UPDATE "Autoresponder" SET enabled=$1, "updatedAt"=now() WHERE id=$2 AND "guildId"=$3`, [enabled, id, guildId]);
  await puniArAudit(admin, "activity.autoresponder.toggle", id, `${enabled ? "Bật" : "Tắt"} Autoresponder "${String(existing.name)}" (${id}) của bot Puni Store qua Mini App admin.`);
  return { id, enabled };
}

export async function deletePuniAutoresponder(admin: PuniArAdmin, guildId: string, id: string): Promise<{ id: string }> {
  const existing = await getPuniArRow(guildId, id);
  if (!existing) throw new Error("Không tìm thấy Autoresponder.");
  const p = getPuniPool();
  // Pending bị cascade xoá theo ở DB; Log giữ lại với responderId -> NULL (SetNull).
  await p.query(`DELETE FROM "Autoresponder" WHERE id=$1 AND "guildId"=$2`, [id, guildId]);
  await puniArAudit(admin, "activity.autoresponder.delete", id, `Xoá Autoresponder "${String(existing.name)}" (${id}) của bot Puni Store qua Mini App admin.`);
  return { id };
}

export async function duplicatePuniAutoresponder(admin: PuniArAdmin, guildId: string, id: string): Promise<{ id: string }> {
  const existing = await getPuniArRow(guildId, id);
  if (!existing) throw new Error("Không tìm thấy Autoresponder.");
  const p = getPuniPool();
  const copyId = newId();
  const copyName = `${String(existing.name)} (bản sao)`.slice(0, 120);
  await p.query(
    `INSERT INTO "Autoresponder" (id, "guildId", name, enabled, priority, "matchType", triggers, "caseSensitive",
     responses, "randomResponse", "channelIds", "ticketOnly", "roleIds", "ignoreStaff", "ignoreBots",
     "perUserLimit", "cooldownSec", "activeFrom", "activeTo", "maxTriggers", "delaySec", "deleteTrigger",
     "replyMode", "dmMode", "triggerCount", "lastTriggeredAt", "createdBy", "createdAt", "updatedAt")
     SELECT $1, "guildId", $2, false, priority, "matchType", triggers, "caseSensitive",
     responses, "randomResponse", "channelIds", "ticketOnly", "roleIds", "ignoreStaff", "ignoreBots",
     "perUserLimit", "cooldownSec", "activeFrom", "activeTo", "maxTriggers", "delaySec", "deleteTrigger",
     "replyMode", "dmMode", 0, NULL, $3, now(), now()
     FROM "Autoresponder" WHERE id=$4 AND "guildId"=$5`,
    [copyId, copyName, admin.discordId, id, guildId],
  );
  await puniArAudit(admin, "activity.autoresponder.duplicate", copyId, `Nhân bản Autoresponder "${String(existing.name)}" (${id}) -> (${copyId}) (mặc định tắt) của bot Puni Store qua Mini App admin.`);
  return { id: copyId };
}

export type PuniArAnalytics = {
  perResponder: { id: string; name: string; enabled: boolean; sent: number; failed: number; triggerCount: number; lastTriggeredAt: string | null }[];
  topUsers: { userId: string; count: number }[];
  topChannels: { channelId: string; count: number }[];
  recent: { id: string; responderId: string | null; responderName: string; userId: string; channelId: string; triggerText: string; status: string; error: string | null; createdAt: string }[];
  totalSent: number;
  totalFailed: number;
};

/** Thống kê Autoresponder từ DB puni_store — cùng hình dạng với
 *  getArAnalytics của bản cũ để tab Thống kê Mini App không đổi. */
export async function getPuniArAnalytics(guildId: string): Promise<PuniArAnalytics> {
  const empty: PuniArAnalytics = { perResponder: [], topUsers: [], topChannels: [], recent: [], totalSent: 0, totalFailed: 0 };
  if (!guildId) return empty;
  const p = getPuniPool();
  const [responders, byStatus, topUsers, topChannels, recent] = await Promise.all([
    p.query(`SELECT id, name, enabled, "triggerCount", "lastTriggeredAt" FROM "Autoresponder" WHERE "guildId"=$1 ORDER BY priority DESC, "createdAt" ASC`, [guildId]),
    p.query(`SELECT "responderId", status, COUNT(*)::int AS c FROM "AutoresponderLog" WHERE "guildId"=$1 GROUP BY "responderId", status`, [guildId]),
    p.query(`SELECT "userId", COUNT(*)::int AS c FROM "AutoresponderLog" WHERE "guildId"=$1 AND status='SENT' GROUP BY "userId" ORDER BY c DESC LIMIT 10`, [guildId]),
    p.query(`SELECT "channelId", COUNT(*)::int AS c FROM "AutoresponderLog" WHERE "guildId"=$1 AND status='SENT' GROUP BY "channelId" ORDER BY c DESC LIMIT 10`, [guildId]),
    p.query(
      `SELECT l.id, l."responderId", r.name AS "responderName", l."userId", l."channelId", l."triggerText", l.status, l.error, l."createdAt"
       FROM "AutoresponderLog" l LEFT JOIN "Autoresponder" r ON r.id = l."responderId"
       WHERE l."guildId"=$1 ORDER BY l."createdAt" DESC LIMIT 30`,
      [guildId],
    ),
  ]);
  const sentBy = new Map<string, number>();
  const failedBy = new Map<string, number>();
  let totalSent = 0;
  let totalFailed = 0;
  for (const g of byStatus.rows as { responderId: string | null; status: string; c: number }[]) {
    if (g.status === "SENT") {
      totalSent += g.c;
      if (g.responderId) sentBy.set(g.responderId, g.c);
    }
    if (g.status === "FAILED") {
      totalFailed += g.c;
      if (g.responderId) failedBy.set(g.responderId, g.c);
    }
  }
  const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v ?? ""));
  return {
    perResponder: (responders.rows as Record<string, unknown>[]).map((r) => ({
      id: String(r.id),
      name: String(r.name ?? ""),
      enabled: !!r.enabled,
      sent: sentBy.get(String(r.id)) ?? 0,
      failed: failedBy.get(String(r.id)) ?? 0,
      triggerCount: Number(r.triggerCount) || 0,
      lastTriggeredAt: r.lastTriggeredAt ? iso(r.lastTriggeredAt) : null,
    })),
    topUsers: (topUsers.rows as { userId: string; c: number }[]).map((g) => ({ userId: g.userId, count: g.c })),
    topChannels: (topChannels.rows as { channelId: string; c: number }[]).map((g) => ({ channelId: g.channelId, count: g.c })),
    recent: (recent.rows as Record<string, unknown>[]).map((l) => ({
      id: String(l.id),
      responderId: (l.responderId as string | null) ?? null,
      responderName: (l.responderName as string | null) || (l.responderId ? `#${String(l.responderId)}` : "Đã xoá"),
      userId: String(l.userId),
      channelId: String(l.channelId),
      triggerText: String(l.triggerText ?? ""),
      status: String(l.status),
      error: (l.error as string | null) ?? null,
      createdAt: iso(l.createdAt),
    })),
    totalSent,
    totalFailed,
  };
}

/* =====================================================================
 * GIVEAWAY TRONG MINI APP NGƯỜI DÙNG + TIỀN TIẾT KIỆM
 * (giai đoạn 2 — Tín lệnh 2026-11-30 11:36 EST)
 *
 * Hợp đồng dữ liệu PHÍA BOT đang dựng (không tự chế khác):
 *  - Bảng GiveawayJoin: giveawayId + userId + source ('APP' khi
 *    tham gia trong Mini App), UNIQUE(giveawayId, userId); bot
 *    nâng draw để gộp người join qua app với người reaction.
 *  - DiscordUser.savingsVnd: số dư tiết kiệm; bảng SavingsLog ghi
 *    từng lần cộng (từ đơn nào, bao nhiêu, khi nào) — bot cộng
 *    khi đơn có giảm giá hoàn tất.
 * Lúc viết code này, production CHƯA có GiveawayJoin / SavingsLog /
 * cột savingsVnd. Mọi đường đọc ở đây đều kiểm tra tồn tại trước
 * (information_schema) và fail-closed gọn: chưa có bảng thì coi
 * như chưa có dữ liệu (tiết kiệm 0đ, join chưa sẵn sàng) — khi
 * phía bot đẩy bảng lên là tự chạy, không cần sửa lại phía web.
 * ===================================================================== */

/** Guild Puni Store — nhà của giveaway. */
const PUNI_HOME_GUILD_ID = "1505404647924564091";

/** Bảng có tồn tại trong DB bot hay chưa (xem đầu mục). */
async function puniTableExists(p: ReturnType<typeof getPuniPool>, name: string): Promise<boolean> {
  const r = await p.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
    [name],
  );
  return !!r.rowCount;
}

export type PuniRunningGiveaway = {
  id: string; seq: number; prize: string; winnersCount: number;
  sponsor: string | null; requirement: string | null;
  hostName: string | null; endsAt: string;
  /** Số người tham gia GHI NHẬN ĐƯỢC phía server = số lượt join
   *  qua app (GiveawayJoin). Người tham gia bằng reaction trên
   *  Discord không lưu DB trong lúc đợt đang chạy (bot chỉ chụp
   *  entries lúc kết thúc) nên không đếm được ở đây. */
  participants: number;
  /** Chính chủ phiên đã join qua app hay chưa. */
  joined: boolean;
  /** Bảng GiveawayJoin đã sẵn sàng phía bot hay chưa — false thì
   *  nút tham gia trong app chưa dùng được. */
  joinReady: boolean;
};

/** Giveaway ĐANG CHẠY của guild Puni Store + trạng thái tham gia
 *  của CHÍNH khách (join qua app). */
export async function getPuniRunningGiveaways(
  discordId: string,
  guildId = PUNI_HOME_GUILD_ID,
): Promise<PuniRunningGiveaway[]> {
  const p = getPuniPool();
  const rows = await p.query(
    `SELECT id, seq, prize, "winnersCount", sponsor, requirement, "hostName", "endsAt"
     FROM "Giveaway"
     WHERE "guildId" = $1 AND status = 'RUNNING' AND "endsAt" > now()
     ORDER BY "endsAt" ASC LIMIT 20`,
    [guildId],
  );
  const joinReady = await puniTableExists(p, "GiveawayJoin");
  const counts = new Map<string, number>();
  const mine = new Set<string>();
  if (joinReady && rows.rowCount) {
    const ids = (rows.rows as { id: string }[]).map((r) => r.id);
    const c = await p.query(
      `SELECT "giveawayId", COUNT(*)::int AS n FROM "GiveawayJoin" WHERE "giveawayId" = ANY($1) GROUP BY 1`,
      [ids],
    );
    for (const r of c.rows as { giveawayId: string; n: number }[]) counts.set(r.giveawayId, r.n);
    const m = await p.query(
      `SELECT "giveawayId" FROM "GiveawayJoin" WHERE "giveawayId" = ANY($1) AND "userId" = $2`,
      [ids, discordId],
    );
    for (const r of m.rows as { giveawayId: string }[]) mine.add(r.giveawayId);
  }
  return (rows.rows as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    seq: Number(r.seq) || 0,
    prize: String(r.prize ?? ""),
    winnersCount: Number(r.winnersCount) || 1,
    sponsor: (r.sponsor as string | null) ?? null,
    requirement: (r.requirement as string | null) ?? null,
    hostName: (r.hostName as string | null) ?? null,
    endsAt: r.endsAt instanceof Date ? r.endsAt.toISOString() : String(r.endsAt),
    participants: counts.get(String(r.id)) ?? 0,
    joined: mine.has(String(r.id)),
    joinReady,
  }));
}

export type PuniJoinResult =
  | { ok: true; alreadyJoined: boolean }
  | { ok: false; reason: "not_found" | "ended" | "banned" | "role_required" | "not_ready" };

/** Tham gia giveaway CHO CHÍNH khách (userId chỉ từ phiên, route
 *  không nhận userId từ client). Cổng kiểm theo đúng cơ chế bot:
 *  đợt phải đang chạy ở guild Puni Store, bị ban giveaway thì
 *  chặn, đợt yêu cầu role thì phải có role đó. Ghi 1 dòng
 *  GiveawayJoin source 'APP' — trùng (đã join) thì idempotent
 *  theo UNIQUE(giveawayId, userId). Cột ghi được dựng từ đúng
 *  hợp đồng (giveawayId/userId/source + id/createdAt nếu bảng có)
 *  để khớp schema phía bot chốt sau này. */
export async function joinPuniGiveaway(
  discordId: string,
  giveawayId: string,
  memberRoleIds: string[],
  guildId = PUNI_HOME_GUILD_ID,
): Promise<PuniJoinResult> {
  const p = getPuniPool();
  const g = await p.query(
    `SELECT id, "guildId", status, "endsAt", "requiredRoleId" FROM "Giveaway" WHERE id = $1`,
    [giveawayId],
  );
  if (!g.rowCount) return { ok: false, reason: "not_found" };
  const row = g.rows[0] as { guildId: string; status: string; endsAt: Date | string; requiredRoleId: string | null };
  if (row.guildId !== guildId) return { ok: false, reason: "not_found" };
  if (row.status !== "RUNNING" || new Date(row.endsAt).getTime() <= Date.now()) return { ok: false, reason: "ended" };
  const ban = await p.query(
    `SELECT 1 FROM "GiveawayBan" WHERE "guildId" = $1 AND "userId" = $2`,
    [row.guildId, discordId],
  );
  if (ban.rowCount) return { ok: false, reason: "banned" };
  if (row.requiredRoleId && !memberRoleIds.includes(row.requiredRoleId)) return { ok: false, reason: "role_required" };
  if (!(await puniTableExists(p, "GiveawayJoin"))) return { ok: false, reason: "not_ready" };

  const cols = await p.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'GiveawayJoin'`,
  );
  const have = new Set((cols.rows as { column_name: string }[]).map((r) => r.column_name));
  const insertCols: string[] = [];
  const values: unknown[] = [];
  const placeholders: string[] = [];
  const add = (col: string, val: unknown) => {
    insertCols.push(`"${col}"`);
    values.push(val);
    placeholders.push(`$${values.length}`);
  };
  if (have.has("id")) add("id", newId());
  add("giveawayId", giveawayId);
  add("userId", discordId);
  if (have.has("source")) add("source", "APP");
  if (have.has("createdAt")) {
    insertCols.push(`"createdAt"`);
    placeholders.push("now()");
  }
  const ins = await p.query(
    `INSERT INTO "GiveawayJoin" (${insertCols.join(", ")})
     VALUES (${placeholders.join(", ")})
     ON CONFLICT ("giveawayId", "userId") DO NOTHING
     RETURNING "giveawayId"`,
    values,
  );
  return { ok: true, alreadyJoined: !ins.rowCount };
}

export type PuniGiveawayHistoryItem = {
  id: string; seq: number; prize: string; winnersCount: number;
  sponsor: string | null; endsAt: string; endedAt: string | null;
  /** Chính chủ có nằm trong danh sách trúng (cột winners) không. */
  won: boolean;
  /** Đường tham gia ghi nhận được: 'APP' (join trong Mini App)
   *  hay 'REACTION' (chỉ có bản chụp entries lúc kết thúc). */
  joinedVia: "APP" | "REACTION";
};

/** Lịch sử giveaway CỦA CHÍNH khách: các đợt ĐÃ KẾT THÚC mà khách
 *  có tham gia — dấu vết tham gia lấy từ bản chụp GiveawayEntry
 *  (bot chụp lúc kết thúc, gồm cả người reaction) và từ
 *  GiveawayJoin (join qua app) nếu bảng đã có. */
export async function getPuniGiveawayHistory(
  discordId: string,
  guildId = PUNI_HOME_GUILD_ID,
): Promise<PuniGiveawayHistoryItem[]> {
  const p = getPuniPool();
  const byId = new Map<string, PuniGiveawayHistoryItem>();
  const absorb = (rows: Record<string, unknown>[], via: "APP" | "REACTION") => {
    for (const r of rows) {
      const id = String(r.id);
      let winners: string[] = [];
      try {
        const w = JSON.parse(String(r.winners ?? "[]"));
        if (Array.isArray(w)) winners = w.map((x) => String(x));
      } catch { /* winners hỏng -> coi như không trúng */ }
      const prev = byId.get(id);
      byId.set(id, {
        id,
        seq: Number(r.seq) || 0,
        prize: String(r.prize ?? ""),
        winnersCount: Number(r.winnersCount) || 1,
        sponsor: (r.sponsor as string | null) ?? null,
        endsAt: r.endsAt instanceof Date ? r.endsAt.toISOString() : String(r.endsAt),
        endedAt: r.endedAt instanceof Date ? r.endedAt.toISOString() : (r.endedAt as string | null) ?? null,
        won: winners.includes(discordId),
        joinedVia: prev?.joinedVia === "APP" || via === "APP" ? "APP" : "REACTION",
      });
    }
  };
  const e = await p.query(
    `SELECT g.id, g.seq, g.prize, g."winnersCount", g.sponsor, g."endsAt", g."endedAt", g.winners
     FROM "Giveaway" g
     JOIN "GiveawayEntry" en ON en."giveawayId" = g.id AND en."userId" = $1
     WHERE g."guildId" = $2 AND g.status = 'ENDED'
     ORDER BY g."endedAt" DESC NULLS LAST LIMIT 30`,
    [discordId, guildId],
  );
  absorb(e.rows as Record<string, unknown>[], "REACTION");
  if (await puniTableExists(p, "GiveawayJoin")) {
    const j = await p.query(
      `SELECT g.id, g.seq, g.prize, g."winnersCount", g.sponsor, g."endsAt", g."endedAt", g.winners
       FROM "Giveaway" g
       JOIN "GiveawayJoin" jn ON jn."giveawayId" = g.id AND jn."userId" = $1
       WHERE g."guildId" = $2 AND g.status = 'ENDED'
       ORDER BY g."endedAt" DESC NULLS LAST LIMIT 30`,
      [discordId, guildId],
    );
    absorb(j.rows as Record<string, unknown>[], "APP");
  }
  return [...byId.values()].sort((a, b) => String(b.endedAt ?? b.endsAt).localeCompare(String(a.endedAt ?? a.endsAt)));
}

export type PuniSavingsRecent = {
  id: string;
  amountVnd: string;
  /** Mã đơn nguồn cộng tiết kiệm (nếu log ghi được). */
  orderCode: string | null;
  createdAt: string;
};
export type PuniSelfSavings = { balanceVnd: string; recent: PuniSavingsRecent[] };

/** Tiền tiết kiệm của CHÍNH khách: số dư DiscordUser.savingsVnd +
 *  các lần cộng gần nhất từ SavingsLog. Phía bot CHƯA dựng xong
 *  (chưa có cột/bảng trên production lúc viết) -> mọi lỗi thiếu
 *  cột/bảng đều lùi về 0đ + lịch sử rỗng, hiện sạch trong app;
 *  bot đẩy lên là tự có số thật. Ánh xạ cột SavingsLog linh hoạt
 *  trong các tên hợp đồng (amountVnd/amount, orderCode/orderId)
 *  để khớp schema bot chốt. */
export async function getPuniSelfSavings(discordId: string): Promise<PuniSelfSavings> {
  const p = getPuniPool();
  let balanceVnd = "0";
  try {
    const r = await p.query(`SELECT "savingsVnd"::text AS s FROM "DiscordUser" WHERE id = $1`, [discordId]);
    if (r.rowCount) balanceVnd = String((r.rows[0] as { s: string | null }).s ?? "0");
  } catch { /* cột savingsVnd chưa có phía bot */ }
  let recent: PuniSavingsRecent[] = [];
  try {
    if (await puniTableExists(p, "SavingsLog")) {
      const r = await p.query(
        `SELECT * FROM "SavingsLog" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 5`,
        [discordId],
      );
      const rows = r.rows as Record<string, unknown>[];
      const orderIds = rows
        .map((x) => (x.orderCode ? null : (x.orderId as string | null)))
        .filter((x): x is string => !!x);
      const codeById = new Map<string, string>();
      if (orderIds.length) {
        const oc = await p.query(`SELECT id, code FROM "Order" WHERE id = ANY($1)`, [orderIds]);
        for (const o of oc.rows as { id: string; code: string }[]) codeById.set(o.id, o.code);
      }
      recent = rows.map((x) => ({
        id: String(x.id ?? ""),
        amountVnd: String(x.amountVnd ?? x.amount ?? "0"),
        orderCode: (x.orderCode as string | null) ?? (x.orderId ? codeById.get(String(x.orderId)) ?? null : null),
        createdAt: x.createdAt instanceof Date ? x.createdAt.toISOString() : String(x.createdAt ?? ""),
      }));
    }
  } catch { recent = []; }
  return { balanceVnd, recent };
}

// ---------- Tuyển dụng (Tín lệnh 2026-11-30) ----------
// Admin đăng bài trong Mini App admin (nội dung HTML sanitize tại
// đây trước khi lưu), user đọc + nộp đơn trong Mini App /user,
// admin bấm PHỎNG VẤN -> ghi job RecruitmentInterviewJob PENDING ->
// bot quét và tự mở kênh ticket phỏng vấn (src/lib/recruitment.ts
// phía bot), ghi ngược ticketChannelId + trạng thái vào đơn.
// Bảng do phía bot tạo (prisma schema puni-Store) — web chỉ đọc/ghi
// qua pool này như mọi khu Puni Store khác.

export interface PuniRecruitmentQuestion {
  key: string;
  label: string;
  type: "text" | "textarea";
  required: boolean;
}

/** Form mặc định khi bài không định nghĩa câu hỏi riêng. */
export const PUNI_DEFAULT_RECRUITMENT_QUESTIONS: PuniRecruitmentQuestion[] = [
  { key: "fullName", label: "Họ tên", type: "text", required: true },
  { key: "contact", label: "Liên hệ (SĐT / Discord)", type: "text", required: true },
  { key: "experience", label: "Kinh nghiệm", type: "textarea", required: false },
  { key: "about", label: "Giới thiệu bản thân", type: "textarea", required: true },
];

/** Chuẩn hoá danh sách câu hỏi từ body admin / questionsJson đã lưu.
 *  Tối đa 12 câu; nhãn 1..120 ký tự; key tự sinh từ nhãn nếu thiếu.
 *  Dữ liệu rác -> bỏ qua từng dòng; rỗng -> mảng rỗng (dùng mặc định). */
export function parsePuniRecruitmentQuestions(raw: unknown): PuniRecruitmentQuestion[] {
  let arr: unknown = raw;
  if (typeof raw === "string") {
    try { arr = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(arr)) return [];
  const out: PuniRecruitmentQuestion[] = [];
  const usedKeys = new Set<string>();
  for (const item of arr.slice(0, 12)) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const label = cleanText(r.label, 120);
    if (!label) continue;
    let key = slugify(cleanText(r.key, 60) || label).replace(/-/g, "_");
    if (!key) key = `q${out.length + 1}`;
    while (usedKeys.has(key)) key = `${key}x`;
    usedKeys.add(key);
    out.push({
      key,
      label,
      type: r.type === "textarea" ? "textarea" : "text",
      required: r.required === true,
    });
  }
  return out;
}

/** Bộ câu hỏi HIỆU LỰC của 1 bài: có câu hỏi riêng thì dùng, không
 *  thì form mặc định. */
export function puniRecruitmentQuestionsOf(questionsJson: string | null | undefined): PuniRecruitmentQuestion[] {
  const own = parsePuniRecruitmentQuestions(questionsJson ?? "[]");
  return own.length ? own : PUNI_DEFAULT_RECRUITMENT_QUESTIONS;
}

async function requireRecruitmentTables(p: ReturnType<typeof getPuniPool>): Promise<void> {
  if (!(await puniTableExists(p, "RecruitmentPost"))) {
    throw new Error("Hệ tuyển dụng chưa sẵn sàng phía bot (thiếu bảng RecruitmentPost) — thử lại sau ít phút.");
  }
}

export interface PuniRecruitmentPostRow {
  id: string;
  title: string;
  contentHtml: string;
  questions: PuniRecruitmentQuestion[];
  status: "OPEN" | "CLOSED";
  createdById: string;
  createdAt: string;
  updatedAt: string;
  applicationCount: number;
  pendingCount: number;
}

function mapRecruitmentPost(r: Record<string, unknown>): PuniRecruitmentPostRow {
  return {
    id: String(r.id),
    title: String(r.title ?? ""),
    contentHtml: String(r.contentHtml ?? ""),
    questions: parsePuniRecruitmentQuestions(String(r.questionsJson ?? "[]")),
    status: r.status === "CLOSED" ? "CLOSED" : "OPEN",
    createdById: String(r.createdById ?? ""),
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt ?? ""),
    updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : String(r.updatedAt ?? ""),
    applicationCount: Number(r.applicationCount ?? 0) || 0,
    pendingCount: Number(r.pendingCount ?? 0) || 0,
  };
}

/** ADMIN: mọi bài tuyển dụng của guild (kèm số đơn) — mới nhất trước. */
export async function listPuniRecruitmentPosts(guildId = PUNI_HOME_GUILD_ID): Promise<PuniRecruitmentPostRow[]> {
  const p = getPuniPool();
  await requireRecruitmentTables(p);
  const r = await p.query(
    `SELECT post.*,
       COUNT(app.id)::int AS "applicationCount",
       COUNT(app.id) FILTER (WHERE app.status = 'PENDING')::int AS "pendingCount"
     FROM "RecruitmentPost" post
     LEFT JOIN "RecruitmentApplication" app ON app."postId" = post.id
     WHERE post."guildId" = $1
     GROUP BY post.id
     ORDER BY post."createdAt" DESC LIMIT 100`,
    [guildId],
  );
  return (r.rows as Record<string, unknown>[]).map(mapRecruitmentPost);
}

/** ADMIN: tạo mới / sửa bài. Nội dung HTML được sanitize tại đây
 *  (whitelist của lib/sanitize) trước khi lưu — nơi render chỉ việc
 *  hiển thị. Trả id bài. */
export async function savePuniRecruitmentPost(
  body: Record<string, unknown>,
  actorDiscordId: string,
  guildId = PUNI_HOME_GUILD_ID,
): Promise<{ id: string }> {
  const p = getPuniPool();
  await requireRecruitmentTables(p);
  const title = cleanText(body.title, 200);
  if (!title) throw new Error("Thiếu tiêu đề bài tuyển dụng.");
  const contentHtml = sanitizeHtml(cleanText(body.contentHtml, 60_000));
  if (!contentHtml.replace(/<[^>]+>/g, "").trim()) throw new Error("Nội dung bài tuyển dụng đang trống.");
  const questions = parsePuniRecruitmentQuestions(body.questions);
  const status = body.status === "CLOSED" ? "CLOSED" : "OPEN";
  const id = cleanText(body.id, 40);
  if (id) {
    const upd = await p.query(
      `UPDATE "RecruitmentPost" SET title = $2, "contentHtml" = $3, "questionsJson" = $4, status = $5, "updatedAt" = now()
       WHERE id = $1 AND "guildId" = $6 RETURNING id`,
      [id, title, contentHtml, JSON.stringify(questions), status, guildId],
    );
    if (!upd.rowCount) throw new Error("Không tìm thấy bài tuyển dụng để sửa.");
    await writeAudit({ actorName: actorDiscordId, role: "ADMIN", action: "puni_recruitment_post_update", targetType: "RecruitmentPost", targetId: id, detail: title }).catch(() => {});
    return { id };
  }
  const newPostId = newId();
  await p.query(
    `INSERT INTO "RecruitmentPost" (id, "guildId", title, "contentHtml", "questionsJson", status, "createdById", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, $6, $7, now(), now())`,
    [newPostId, guildId, title, contentHtml, JSON.stringify(questions), status, actorDiscordId],
  );
  await writeAudit({ actorName: actorDiscordId, role: "ADMIN", action: "puni_recruitment_post_create", targetType: "RecruitmentPost", targetId: newPostId, detail: title }).catch(() => {});
  return { id: newPostId };
}

export interface PuniRecruitmentApplicationRow {
  id: string;
  postId: string;
  postTitle: string;
  userId: string;
  answers: { key: string; label: string; value: string }[];
  status: "PENDING" | "INTERVIEWING" | "CLOSED";
  ticketChannelId: string | null;
  interviewJobStatus: string | null;
  interviewError: string | null;
  createdAt: string;
}

function mapRecruitmentApplication(r: Record<string, unknown>): PuniRecruitmentApplicationRow {
  let answers: { key: string; label: string; value: string }[] = [];
  try {
    const parsed = JSON.parse(String(r.answersJson ?? "[]")) as unknown;
    if (Array.isArray(parsed)) {
      answers = parsed
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
        .map((x) => ({ key: cleanText(x.key, 60), label: cleanText(x.label, 120), value: cleanText(x.value, 1000) }));
    }
  } catch { /* answersJson hỏng -> rỗng */ }
  const st = String(r.status ?? "PENDING");
  return {
    id: String(r.id),
    postId: String(r.postId),
    postTitle: String(r.postTitle ?? ""),
    userId: String(r.userId ?? ""),
    answers,
    status: st === "INTERVIEWING" || st === "CLOSED" ? st : "PENDING",
    ticketChannelId: (r.ticketChannelId as string | null) ?? null,
    interviewJobStatus: (r.interviewJobStatus as string | null) ?? null,
    interviewError: (r.interviewError as string | null) ?? null,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt ?? ""),
  };
}

/** ADMIN: đơn ứng tuyển của 1 bài (mới nhất trước) + trạng thái job
 *  mở ticket phỏng vấn để UI báo đúng (đang mở / lỗi). */
export async function listPuniRecruitmentApplications(postId: string): Promise<PuniRecruitmentApplicationRow[]> {
  const p = getPuniPool();
  await requireRecruitmentTables(p);
  const r = await p.query(
    `SELECT app.*, post.title AS "postTitle", job.status AS "interviewJobStatus", job."lastError" AS "interviewError"
     FROM "RecruitmentApplication" app
     JOIN "RecruitmentPost" post ON post.id = app."postId"
     LEFT JOIN "RecruitmentInterviewJob" job ON job."applicationId" = app.id
     WHERE app."postId" = $1
     ORDER BY app."createdAt" DESC LIMIT 200`,
    [cleanText(postId, 40)],
  );
  return (r.rows as Record<string, unknown>[]).map(mapRecruitmentApplication);
}

export type PuniInterviewRequestResult =
  | { ok: true; state: "queued" | "already_interviewing" }
  | { ok: false; reason: "not_found" | "closed" | "not_ready" };

/** ADMIN bấm PHỎNG VẤN: ghi/hàng lại job mở ticket cho bot xử lý.
 *  Đơn đã có kênh -> already_interviewing (không tạo job mới). Job
 *  đang PENDING -> giữ nguyên (bot sắp chạy). Job FAILED -> xếp lại
 *  PENDING để bot thử lại. Trạng thái đơn KHÔNG đổi ở đây — bot mở
 *  kênh xong mới ghi INTERVIEWING (fail-closed: bridge/bot lỗi thì
 *  đơn vẫn PENDING và admin thấy lỗi của job). */
export async function requestPuniInterview(applicationId: string, actorDiscordId: string): Promise<PuniInterviewRequestResult> {
  const p = getPuniPool();
  if (!(await puniTableExists(p, "RecruitmentInterviewJob"))) return { ok: false, reason: "not_ready" };
  return withTx(async (c) => {
    const r = await c.query(
      `SELECT app.id, app.status, app."ticketChannelId", app."userId", post."guildId"
       FROM "RecruitmentApplication" app JOIN "RecruitmentPost" post ON post.id = app."postId"
       WHERE app.id = $1 FOR UPDATE OF app`,
      [cleanText(applicationId, 40)],
    );
    if (!r.rowCount) return { ok: false as const, reason: "not_found" as const };
    const app = r.rows[0] as { status: string; ticketChannelId: string | null; userId: string; guildId: string };
    if (app.status === "CLOSED") return { ok: false as const, reason: "closed" as const };
    if (app.ticketChannelId) return { ok: true as const, state: "already_interviewing" as const };
    await c.query(
      `INSERT INTO "RecruitmentInterviewJob" (id, "applicationId", "guildId", "discordId", status, attempts, "nextRetryAt", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, 'PENDING', 0, now(), now(), now())
       ON CONFLICT ("applicationId") DO UPDATE
         SET status = 'PENDING', "nextRetryAt" = now(), "lastError" = NULL, "updatedAt" = now()
         WHERE "RecruitmentInterviewJob".status <> 'PENDING'`,
      [newId(), cleanText(applicationId, 40), app.guildId, app.userId],
    );
    await writeAudit({ actorName: actorDiscordId, role: "ADMIN", action: "puni_recruitment_interview", targetType: "RecruitmentApplication", targetId: applicationId, detail: app.userId }).catch(() => {});
    return { ok: true as const, state: "queued" as const };
  });
}

/** ADMIN đóng/từ chối đơn: trạng thái -> CLOSED. Đơn đang có job chờ
 *  mở ticket thì bot sẽ tự bỏ qua khi thấy đơn CLOSED. */
export async function closePuniRecruitmentApplication(applicationId: string, actorDiscordId: string): Promise<{ id: string }> {
  const p = getPuniPool();
  await requireRecruitmentTables(p);
  const r = await p.query(
    `UPDATE "RecruitmentApplication" SET status = 'CLOSED', "updatedAt" = now() WHERE id = $1 AND status <> 'CLOSED' RETURNING id`,
    [cleanText(applicationId, 40)],
  );
  if (!r.rowCount) throw new Error("Không tìm thấy đơn đang mở để đóng.");
  await writeAudit({ actorName: actorDiscordId, role: "ADMIN", action: "puni_recruitment_application_close", targetType: "RecruitmentApplication", targetId: applicationId }).catch(() => {});
  return { id: applicationId };
}

// ----- Mặt USER (chỉ dữ liệu của chính chủ phiên) -----

export interface PuniOpenRecruitmentPost {
  id: string;
  title: string;
  createdAt: string;
  myStatus: "PENDING" | "INTERVIEWING" | "CLOSED" | null;
}

/** USER: danh sách bài ĐANG TUYỂN + trạng thái đơn của chính khách. */
export async function listPuniOpenRecruitmentPosts(
  discordId: string,
  guildId = PUNI_HOME_GUILD_ID,
): Promise<PuniOpenRecruitmentPost[]> {
  const p = getPuniPool();
  if (!(await puniTableExists(p, "RecruitmentPost"))) return [];
  const r = await p.query(
    `SELECT post.id, post.title, post."createdAt", mine.status AS "myStatus"
     FROM "RecruitmentPost" post
     LEFT JOIN "RecruitmentApplication" mine ON mine."postId" = post.id AND mine."userId" = $2
     WHERE post."guildId" = $1 AND post.status = 'OPEN'
     ORDER BY post."createdAt" DESC LIMIT 50`,
    [guildId, discordId],
  );
  return (r.rows as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    title: String(row.title ?? ""),
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt ?? ""),
    myStatus: (row.myStatus as PuniOpenRecruitmentPost["myStatus"]) ?? null,
  }));
}

export interface PuniRecruitmentPostDetail {
  id: string;
  title: string;
  contentHtml: string;
  questions: PuniRecruitmentQuestion[];
  status: "OPEN" | "CLOSED";
  createdAt: string;
  myApplication: {
    status: "PENDING" | "INTERVIEWING" | "CLOSED";
    ticketChannelId: string | null;
    answers: { key: string; label: string; value: string }[];
    createdAt: string;
  } | null;
}

/** USER: chi tiết 1 bài + đơn của chính khách. Bài OPEN ai cũng đọc
 *  được; bài CLOSED chỉ chủ đơn mới xem lại được (người khác -> null
 *  như không tồn tại). Nội dung HTML sanitize LẠI tại đây (nhiều lớp:
 *  dữ liệu lưu đã sạch, lớp đọc vẫn lọc trước khi ra client). */
export async function getPuniRecruitmentPostForUser(
  discordId: string,
  postId: string,
  guildId = PUNI_HOME_GUILD_ID,
): Promise<PuniRecruitmentPostDetail | null> {
  const p = getPuniPool();
  if (!(await puniTableExists(p, "RecruitmentPost"))) return null;
  const r = await p.query(
    `SELECT * FROM "RecruitmentPost" WHERE id = $1 AND "guildId" = $2`,
    [cleanText(postId, 40), guildId],
  );
  if (!r.rowCount) return null;
  const post = r.rows[0] as Record<string, unknown>;
  let myApplication: PuniRecruitmentPostDetail["myApplication"] = null;
  if (await puniTableExists(p, "RecruitmentApplication")) {
    const a = await p.query(
      `SELECT * FROM "RecruitmentApplication" WHERE "postId" = $1 AND "userId" = $2`,
      [String(post.id), discordId],
    );
    if (a.rowCount) {
      const mapped = mapRecruitmentApplication({ ...(a.rows[0] as Record<string, unknown>), postTitle: post.title });
      myApplication = {
        status: mapped.status,
        ticketChannelId: mapped.ticketChannelId,
        answers: mapped.answers,
        createdAt: mapped.createdAt,
      };
    }
  }
  const status = post.status === "CLOSED" ? "CLOSED" : "OPEN";
  if (status === "CLOSED" && !myApplication) return null;
  return {
    id: String(post.id),
    title: String(post.title ?? ""),
    contentHtml: sanitizeHtml(String(post.contentHtml ?? "")),
    questions: puniRecruitmentQuestionsOf(String(post.questionsJson ?? "[]")),
    status,
    createdAt: post.createdAt instanceof Date ? post.createdAt.toISOString() : String(post.createdAt ?? ""),
    myApplication,
  };
}

export type PuniApplyResult =
  | { ok: true; alreadyApplied: boolean }
  | { ok: false; reason: "not_found" | "closed" | "missing_required" | "not_ready"; missingLabel?: string };

/** USER nộp đơn: chỉ khi bài đang OPEN; câu trả lời được chụp theo
 *  ĐÚNG bộ câu hỏi hiệu lực của bài (khoá lạ bị bỏ, thiếu câu bắt
 *  buộc -> chặn), kèm NHÃN câu hỏi tại lúc nộp. 1 người 1 đơn/bài —
 *  UNIQUE(postId, userId) chốt ở DB, nộp trùng -> alreadyApplied. */
export async function submitPuniRecruitmentApplication(
  discordId: string,
  postId: string,
  answersRaw: unknown,
): Promise<PuniApplyResult> {
  const p = getPuniPool();
  if (!(await puniTableExists(p, "RecruitmentApplication"))) return { ok: false, reason: "not_ready" };
  const r = await p.query(
    `SELECT id, status, "questionsJson" FROM "RecruitmentPost" WHERE id = $1`,
    [cleanText(postId, 40)],
  );
  if (!r.rowCount) return { ok: false, reason: "not_found" };
  const post = r.rows[0] as { status: string; questionsJson: string };
  if (post.status !== "OPEN") return { ok: false, reason: "closed" };
  const questions = puniRecruitmentQuestionsOf(post.questionsJson);
  const given = answersRaw && typeof answersRaw === "object" && !Array.isArray(answersRaw)
    ? (answersRaw as Record<string, unknown>)
    : {};
  const answers: { key: string; label: string; value: string }[] = [];
  for (const q of questions) {
    const value = cleanText(given[q.key], 1000);
    if (q.required && !value) return { ok: false, reason: "missing_required", missingLabel: q.label };
    answers.push({ key: q.key, label: q.label, value });
  }
  const ins = await p.query(
    `INSERT INTO "RecruitmentApplication" (id, "postId", "userId", "answersJson", status, "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, 'PENDING', now(), now())
     ON CONFLICT ("postId", "userId") DO NOTHING RETURNING id`,
    [newId(), cleanText(postId, 40), discordId, JSON.stringify(answers)],
  );
  return { ok: true, alreadyApplied: !ins.rowCount };
}


// ---------- Mã giảm giá (coupon — Tín lệnh 2026-11-30 + phân loại đối tượng 15:34) ----------
// Bảng Coupon/CouponRedemption/CouponUser do phía bot tạo (prisma
// puni-Store) — web là 1 trong 2 bề mặt ghi: admin quản mã ở Mini
// App admin (tab Mã giảm giá), khách áp/bỏ mã trong /user. Lõi áp
// mã ở đây là BẢN SQL của cùng luật với src/lib/coupon.ts phía bot
// (áp = transaction SERIALIZABLE: kiểm điều kiện + eligibility ->
// redemption RESERVED + ghi Order.discountVnd; đếm lượt theo
// RESERVED + USED; chốt USED/RELEASED do bot làm ở điểm chốt đơn).
// Số tiền phải trả ở mọi bề mặt = totalVnd - discountVnd (webhook
// SePay ở trên cũng khớp theo số này).

/** Chuẩn hoá mã giảm — KHỚP normalizeCouponCode phía bot. */
export function normalizePuniCouponCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const stripped = raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toUpperCase()
    .replace(/\s+/g, "");
  if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(stripped)) return null;
  return stripped;
}

/** Tính số tiền giảm — KHỚP computeCouponDiscount phía bot. */
export function computePuniCouponDiscount(
  coupon: { kind: string; value: bigint; maxDiscountVnd: bigint | null },
  totalVnd: bigint,
): bigint {
  if (totalVnd <= BigInt(0)) return BigInt(0);
  let d: bigint;
  if (coupon.kind === "PERCENT") {
    d = (totalVnd * coupon.value) / BigInt(100);
    if (coupon.maxDiscountVnd !== null && d > coupon.maxDiscountVnd) d = coupon.maxDiscountVnd;
  } else {
    d = coupon.value;
  }
  if (d < BigInt(0)) d = BigInt(0);
  if (d > totalVnd) d = totalVnd;
  return d;
}

function fmtVndPlain(v: bigint): string {
  const digits = (v < BigInt(0) ? -v : v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${v < BigInt(0) ? "-" : ""}${digits}đ`;
}

/** Transaction SERIALIZABLE có chạy lại khi xung đột ghi (40001) —
 *  bản pg của withSerializableRetry phía bot. */
async function withSerializableTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 8; attempt++) {
    const client = await getPuniPool().connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
      const r = await fn(client);
      await client.query("COMMIT");
      return r;
    } catch (e) {
      try { await client.query("ROLLBACK"); } catch { /* đã rollback */ }
      lastErr = e;
      if ((e as { code?: string })?.code !== "40001") throw e;
      await new Promise((r) => setTimeout(r, Math.min(500, 25 * 2 ** attempt) + Math.floor(Math.random() * 40)));
    } finally {
      client.release();
    }
  }
  throw lastErr;
}

async function requireCouponTables(): Promise<void> {
  const p = getPuniPool();
  if (!(await puniTableExists(p, "Coupon"))) {
    throw new Error("Hệ mã giảm giá chưa sẵn sàng phía bot (thiếu bảng Coupon) — thử lại sau ít phút.");
  }
}

// ----- Admin: quản lý mã -----

export type PuniCouponAdminRow = {
  id: string; code: string; kind: "PERCENT" | "FIXED"; value: string;
  maxDiscountVnd: string | null; minOrderVnd: string;
  maxUses: number | null; maxUsesPerUser: number | null;
  startsAt: string | null; expiresAt: string | null; active: boolean;
  audience: "PUBLIC" | "PRIVATE" | "ROLE" | "USER"; roleId: string | null;
  userIds: string[];
  reservedCount: number; usedCount: number; totalHeldCount: number;
  createdAt: string;
};

const PUNI_COUPON_SELECT = `cp.id, cp.code, cp.kind, cp."value"::text AS value,
  cp."maxDiscountVnd"::text AS "maxDiscountVnd", cp."minOrderVnd"::text AS "minOrderVnd",
  cp."maxUses", cp."maxUsesPerUser", cp."startsAt", cp."expiresAt", cp.active,
  cp.audience, cp."roleId", cp."createdAt",
  (SELECT COUNT(*)::int FROM "CouponRedemption" r WHERE r."couponId" = cp.id AND r.status = 'RESERVED') AS "reservedCount",
  (SELECT COUNT(*)::int FROM "CouponRedemption" r WHERE r."couponId" = cp.id AND r.status = 'USED') AS "usedCount",
  (SELECT COUNT(*)::int FROM "CouponRedemption" r WHERE r."couponId" = cp.id AND r.status IN ('RESERVED', 'USED')) AS "totalHeldCount",
  COALESCE((SELECT array_agg(cu."userId" ORDER BY cu."userId") FROM "CouponUser" cu WHERE cu."couponId" = cp.id), '{}') AS "userIds"`;

function mapPuniCouponRow(r: Record<string, unknown>): PuniCouponAdminRow {
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
  return {
    id: String(r.id), code: String(r.code),
    kind: r.kind === "FIXED" ? "FIXED" : "PERCENT",
    value: String(r.value ?? "0"),
    maxDiscountVnd: r.maxDiscountVnd == null ? null : String(r.maxDiscountVnd),
    minOrderVnd: String(r.minOrderVnd ?? "0"),
    maxUses: r.maxUses == null ? null : Number(r.maxUses),
    maxUsesPerUser: r.maxUsesPerUser == null ? null : Number(r.maxUsesPerUser),
    startsAt: iso(r.startsAt), expiresAt: iso(r.expiresAt),
    active: r.active !== false,
    audience: (["PUBLIC", "PRIVATE", "ROLE", "USER"].includes(String(r.audience)) ? String(r.audience) : "PUBLIC") as PuniCouponAdminRow["audience"],
    roleId: r.roleId == null ? null : String(r.roleId),
    userIds: Array.isArray(r.userIds) ? r.userIds.map(String) : [],
    reservedCount: Number(r.reservedCount ?? 0),
    usedCount: Number(r.usedCount ?? 0),
    totalHeldCount: Number(r.totalHeldCount ?? 0),
    createdAt: iso(r.createdAt) ?? "",
  };
}

export async function listPuniCoupons(): Promise<PuniCouponAdminRow[]> {
  await requireCouponTables();
  const p = getPuniPool();
  const r = await p.query(`SELECT ${PUNI_COUPON_SELECT} FROM "Coupon" cp ORDER BY cp."createdAt" DESC LIMIT 200`);
  return (r.rows as Record<string, unknown>[]).map(mapPuniCouponRow);
}

function parseOptionalCount(v: unknown, label: string): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : /^\d+$/.test(String(v).trim()) ? parseInt(String(v).trim(), 10) : NaN;
  if (!Number.isSafeInteger(n) || n < 1 || n > 1_000_000) throw new Error(`${label} phải là số nguyên từ 1 trở lên (hoặc để trống = không giới hạn).`);
  return n;
}

function parseOptionalDate(v: unknown, label: string): Date | null {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new Error(`${label} không đúng định dạng ngày giờ.`);
  return d;
}

/** Tạo/sửa 1 mã giảm (admin Mini App). Validate chặt ở server:
 *  mã chuẩn hoá duy nhất; PERCENT 1..100; FIXED >= 1đ; ROLE bắt
 *  buộc roleId; USER bắt buộc >= 1 user được chỉ định (thay toàn bộ
 *  danh sách mỗi lần lưu). */
export async function savePuniCoupon(body: Record<string, unknown>, actorDiscordId: string): Promise<{ id: string }> {
  await requireCouponTables();
  const id = cleanText(body.id, 40);
  const code = normalizePuniCouponCode(body.code);
  if (!code) throw new Error("Mã giảm giá không đúng định dạng (3–32 ký tự chữ/số, viết hoa không dấu).");
  const kind = body.kind === "FIXED" ? "FIXED" : body.kind === "PERCENT" ? "PERCENT" : null;
  if (!kind) throw new Error("Loại giảm không hợp lệ.");
  const value = parsePriceVnd(body.value);
  if (value === null) throw new Error("Giá trị giảm không hợp lệ.");
  if (kind === "PERCENT" && (value < BigInt(1) || value > BigInt(100))) throw new Error("Giảm theo % phải từ 1 đến 100.");
  if (kind === "FIXED" && value < BigInt(1)) throw new Error("Số tiền giảm phải từ 1đ trở lên.");
  const maxDiscountVnd = body.maxDiscountVnd === null || body.maxDiscountVnd === undefined || body.maxDiscountVnd === ""
    ? null
    : parsePriceVnd(body.maxDiscountVnd);
  if (maxDiscountVnd !== null && maxDiscountVnd < BigInt(1)) throw new Error("Trần giảm phải từ 1đ trở lên (hoặc để trống).");
  const minOrderVnd = body.minOrderVnd === null || body.minOrderVnd === undefined || body.minOrderVnd === ""
    ? BigInt(0)
    : parsePriceVnd(body.minOrderVnd);
  if (minOrderVnd === null || minOrderVnd < BigInt(0)) throw new Error("Đơn tối thiểu không hợp lệ.");
  const maxUses = parseOptionalCount(body.maxUses, "Giới hạn tổng lượt dùng");
  const maxUsesPerUser = parseOptionalCount(body.maxUsesPerUser, "Giới hạn lượt dùng mỗi khách");
  const startsAt = parseOptionalDate(body.startsAt, "Ngày bắt đầu");
  const expiresAt = parseOptionalDate(body.expiresAt, "Hạn dùng");
  if (startsAt && expiresAt && expiresAt.getTime() <= startsAt.getTime()) {
    throw new Error("Hạn dùng phải sau ngày bắt đầu.");
  }
  const audience = (["PUBLIC", "PRIVATE", "ROLE", "USER"].includes(String(body.audience)) ? String(body.audience) : "PUBLIC") as PuniCouponAdminRow["audience"];
  let roleId: string | null = null;
  if (audience === "ROLE") {
    roleId = cleanText(body.roleId, 25);
    if (!/^\d{5,25}$/.test(roleId)) throw new Error("Mã loại ROLE cần ID role Discord hợp lệ.");
  }
  let userIds: string[] = [];
  if (audience === "USER") {
    const raw = Array.isArray(body.userIds) ? body.userIds : [];
    userIds = [...new Set(raw.map((x) => cleanText(x, 25)).filter((x) => /^\d{5,25}$/.test(x)))].slice(0, 200);
    if (!userIds.length) throw new Error("Mã loại USER cần ít nhất 1 khách được chỉ định (Discord ID).");
  }
  const active = body.active !== false;

  return withTx(async (c) => {
    const dup = await c.query(`SELECT id FROM "Coupon" WHERE code = $1 AND id <> $2`, [code, id || ""]);
    if (dup.rowCount) throw new Error(`Mã ${code} đã tồn tại.`);
    let couponId = id;
    if (id) {
      const upd = await c.query(
        `UPDATE "Coupon" SET code=$1, kind=$2, "value"=$3, "maxDiscountVnd"=$4, "minOrderVnd"=$5,
                "maxUses"=$6, "maxUsesPerUser"=$7, "startsAt"=$8, "expiresAt"=$9, active=$10,
                audience=$11, "roleId"=$12, "updatedAt"=now()
         WHERE id=$13 RETURNING id`,
        [code, kind, value.toString(), maxDiscountVnd?.toString() ?? null, minOrderVnd.toString(),
         maxUses, maxUsesPerUser, startsAt, expiresAt, active, audience, roleId, id],
      );
      if (!upd.rowCount) throw new Error("Không tìm thấy mã giảm giá để sửa.");
    } else {
      couponId = newId();
      await c.query(
        `INSERT INTO "Coupon" (id, code, kind, "value", "maxDiscountVnd", "minOrderVnd", "maxUses",
              "maxUsesPerUser", "startsAt", "expiresAt", active, audience, "roleId", "createdBy", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now(),now())`,
        [couponId, code, kind, value.toString(), maxDiscountVnd?.toString() ?? null, minOrderVnd.toString(),
         maxUses, maxUsesPerUser, startsAt, expiresAt, active, audience, roleId, actorDiscordId],
      );
    }
    if (audience === "USER") {
      await c.query(`DELETE FROM "CouponUser" WHERE "couponId" = $1`, [couponId]);
      for (const uid of userIds) {
        await c.query(`INSERT INTO "CouponUser" (id, "couponId", "userId") VALUES ($1, $2, $3)`, [newId(), couponId, uid]);
      }
    } else {
      await c.query(`DELETE FROM "CouponUser" WHERE "couponId" = $1`, [couponId]);
    }
    return { id: couponId };
  });
}

export async function setPuniCouponActive(id: string, active: boolean): Promise<void> {
  await requireCouponTables();
  const p = getPuniPool();
  const r = await p.query(`UPDATE "Coupon" SET active = $1, "updatedAt" = now() WHERE id = $2`, [active, cleanText(id, 40)]);
  if (!r.rowCount) throw new Error("Không tìm thấy mã giảm giá.");
}

// ----- Khách: danh sách mã được dùng + áp/bỏ mã -----

export type PuniMyCoupon = {
  id: string; code: string; kind: "PERCENT" | "FIXED"; value: string;
  maxDiscountVnd: string | null; minOrderVnd: string;
  expiresAt: string | null;
  audience: "PUBLIC" | "ROLE" | "USER";
  /** Còn áp được không (theo lượt tổng + lượt của chính khách) —
   *  CHỈ hiện còn/hết, không lộ số lượt nội bộ. */
  available: boolean;
};

/** Mã giảm giá MÀ KHÁCH ĐƯỢC DÙNG (cho mục "Mã giảm giá của tôi"
 *  trong /user): PUBLIC + ROLE khớp role hiện tại trong guild +
 *  USER được chỉ định đích danh — đang bật và trong thời hạn áp
 *  dụng. PRIVATE tuyệt đối KHÔNG xuất hiện ở đây (chỉ nhập tay).
 *  roleIds lấy từ dữ liệu member Discord (cùng nguồn hồ sơ). */
export async function listPuniMyCoupons(discordId: string, memberRoleIds: string[]): Promise<PuniMyCoupon[]> {
  await requireCouponTables();
  const p = getPuniPool();
  const r = await p.query(
    `SELECT cp.id, cp.code, cp.kind, cp."value"::text AS value,
            cp."maxDiscountVnd"::text AS "maxDiscountVnd", cp."minOrderVnd"::text AS "minOrderVnd",
            cp."expiresAt", cp.audience, cp."maxUses", cp."maxUsesPerUser",
            (SELECT COUNT(*)::int FROM "CouponRedemption" x WHERE x."couponId" = cp.id AND x.status IN ('RESERVED', 'USED')) AS "heldTotal",
            (SELECT COUNT(*)::int FROM "CouponRedemption" x WHERE x."couponId" = cp.id AND x."userId" = $1 AND x.status IN ('RESERVED', 'USED')) AS "heldMine"
     FROM "Coupon" cp
     WHERE cp.active = true
       AND (cp."startsAt" IS NULL OR cp."startsAt" <= now())
       AND (cp."expiresAt" IS NULL OR cp."expiresAt" > now())
       AND (
         cp.audience = 'PUBLIC'
         OR (cp.audience = 'ROLE' AND cp."roleId" = ANY($2))
         OR (cp.audience = 'USER' AND EXISTS (
               SELECT 1 FROM "CouponUser" cu WHERE cu."couponId" = cp.id AND cu."userId" = $1))
       )
     ORDER BY cp."createdAt" DESC LIMIT 100`,
    [discordId, memberRoleIds],
  );
  return (r.rows as Record<string, unknown>[]).map((x) => {
    const maxUses = x.maxUses == null ? null : Number(x.maxUses);
    const maxPer = x.maxUsesPerUser == null ? null : Number(x.maxUsesPerUser);
    const available =
      (maxUses === null || Number(x.heldTotal ?? 0) < maxUses) &&
      (maxPer === null || Number(x.heldMine ?? 0) < maxPer);
    return {
      id: String(x.id), code: String(x.code),
      kind: x.kind === "FIXED" ? "FIXED" : "PERCENT",
      value: String(x.value ?? "0"),
      maxDiscountVnd: x.maxDiscountVnd == null ? null : String(x.maxDiscountVnd),
      minOrderVnd: String(x.minOrderVnd ?? "0"),
      expiresAt: x.expiresAt instanceof Date ? x.expiresAt.toISOString() : x.expiresAt == null ? null : String(x.expiresAt),
      audience: (String(x.audience) === "ROLE" || String(x.audience) === "USER" ? String(x.audience) : "PUBLIC") as PuniMyCoupon["audience"],
      available,
    };
  });
}

/** Mã các đơn của chính khách đang chờ thanh toán (cho nút "Dùng"
 *  ở mục mã giảm giá: áp thẳng vào 1 đơn đang chờ). */
export async function listPuniAwaitingOrderCodes(discordId: string): Promise<string[]> {
  const p = getPuniPool();
  const r = await p.query(
    `SELECT code FROM "Order" WHERE "userId" = $1 AND status = 'AWAITING_PAYMENT' ORDER BY "createdAt" DESC LIMIT 10`,
    [discordId],
  );
  return (r.rows as { code: string }[]).map((x) => x.code);
}

type CouponOrderRow = {
  id: string; status: string; total: string; payMethod: string | null; payMeta: string | null;
};

/** Điều kiện đơn còn đổi mã được — KHỚP assertOrderCouponMutable
 *  phía bot. Ném Error tiếng Việt. */
function assertPuniOrderCouponMutable(order: CouponOrderRow): void {
  if (order.status !== "AWAITING_PAYMENT" && order.status !== "PENDING") {
    throw new Error("Đơn không còn chờ thanh toán — không đổi mã giảm giá được nữa.");
  }
  if (order.payMethod === "BOLTCOIN" && order.payMeta) {
    throw new Error("Đơn đã tạo yêu cầu thanh toán USDT với số tiền cũ — huỷ đơn này và tạo đơn mới để dùng mã giảm giá nhé.");
  }
  // Luồng chọn cổng ở màn thanh toán: đơn đã KHỞI TẠO artefacts
  // của bất kỳ cổng thu-tiền-trước nào (kể cả khi hiện đang chọn
  // cổng khác) thì số tiền ở cổng đã khoá theo tổng cũ — áp mã
  // sẽ làm lệch số phải trả nên chặn như nhánh USDT ở trên.
  if (order.payMeta && (puniGatewayArtifact(order.payMeta, "BOLTCOIN") || puniGatewayArtifact(order.payMeta, "PAYMEGATE"))) {
    throw new Error("Đơn đã tạo yêu cầu thanh toán với số tiền cũ — huỷ đơn này và tạo đơn mới để dùng mã giảm giá nhé.");
  }
}

async function loadCouponOrderForUpdate(c: PoolClient, discordId: string, orderCode: string): Promise<CouponOrderRow> {
  const r = await c.query(
    `SELECT o.id, o.status, o."totalVnd"::text AS total, o."payMethod" AS "payMethod", o."payMeta" AS "payMeta"
     FROM "Order" o WHERE o.code = $1 AND o."userId" = $2 FOR UPDATE`,
    [orderCode, discordId],
  );
  if (!r.rowCount) throw new Error("Không tìm thấy đơn.");
  return r.rows[0] as CouponOrderRow;
}

export type PuniCouponApplyResult = {
  orderCode: string; couponCode: string;
  discountVnd: string; totalVnd: string; payableVnd: string;
};

/** Cổng truy vấn tối thiểu cho bước kiểm mã giảm — dùng
 *  chung được cho PoolClient (trong transaction áp mã thật)
 *  lẫn Pool thường (bản xem trước ở form mua). */
type CouponQueryGate = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
};

/** Nạp mã giảm + kiểm MỌI điều kiện (đối tượng / đang bật /
 *  thời hạn / mức đơn tối thiểu / lượt dùng) + tính số tiền
 *  giảm cho một tổng đơn. DÙNG CHUNG cho áp mã thật
 *  (applyPuniCouponToOrder) và xem trước ở form mua
 *  (previewPuniCoupon) để hai đường không bao giờ lệch luật.
 *  Lỗi nghiệp vụ ném Error với đúng câu chữ hiện hành. */
async function loadCouponDiscount(
  q: CouponQueryGate,
  discordId: string,
  norm: string,
  total: bigint,
  memberRoleIds: string[],
): Promise<{ couponId: string; discount: bigint }> {
  const cp = await q.query(
    `SELECT id, kind, "value"::text AS value, "maxDiscountVnd"::text AS "maxDiscountVnd",
            "minOrderVnd"::text AS "minOrderVnd", "maxUses", "maxUsesPerUser",
            "startsAt", "expiresAt", active, audience, "roleId"
     FROM "Coupon" WHERE code = $1`,
    [norm],
  );
  if (!cp.rowCount) throw new Error("Mã giảm giá không tồn tại.");
  const coupon = cp.rows[0];
  // ELIGIBILITY theo đối tượng — trước mọi kiểm tra khác, lỗi
  // GIỐNG HỆT mã không tồn tại (không lộ loại mã).
  if (coupon.audience === "ROLE") {
    if (!coupon.roleId || !memberRoleIds.includes(String(coupon.roleId))) {
      throw new Error("Mã giảm giá không tồn tại.");
    }
  } else if (coupon.audience === "USER") {
    const g = await q.query(`SELECT 1 FROM "CouponUser" WHERE "couponId" = $1 AND "userId" = $2`, [coupon.id, discordId]);
    if (!g.rowCount) throw new Error("Mã giảm giá không tồn tại.");
  }
  if (coupon.active === false) throw new Error("Mã giảm giá đang tắt — chưa dùng được.");
  const now = new Date();
  if (coupon.startsAt && new Date(String(coupon.startsAt)).getTime() > now.getTime()) {
    throw new Error("Mã giảm giá chưa tới ngày bắt đầu.");
  }
  if (coupon.expiresAt && new Date(String(coupon.expiresAt)).getTime() <= now.getTime()) {
    throw new Error("Mã giảm giá đã hết hạn.");
  }
  if (total < BigInt(String(coupon.minOrderVnd ?? "0"))) {
    throw new Error(`Mã này chỉ áp cho đơn từ ${fmtVndPlain(BigInt(String(coupon.minOrderVnd ?? "0")))} trở lên.`);
  }
  if (coupon.maxUses !== null && coupon.maxUses !== undefined) {
    const cnt = await q.query(
      `SELECT COUNT(*)::int AS n FROM "CouponRedemption" WHERE "couponId" = $1 AND status IN ('RESERVED', 'USED')`,
      [coupon.id],
    );
    if (Number(cnt.rows[0].n) >= Number(coupon.maxUses)) throw new Error("Mã giảm giá đã hết lượt dùng.");
  }
  if (coupon.maxUsesPerUser !== null && coupon.maxUsesPerUser !== undefined) {
    const cnt = await q.query(
      `SELECT COUNT(*)::int AS n FROM "CouponRedemption" WHERE "couponId" = $1 AND "userId" = $2 AND status IN ('RESERVED', 'USED')`,
      [coupon.id, discordId],
    );
    if (Number(cnt.rows[0].n) >= Number(coupon.maxUsesPerUser)) throw new Error("Bạn đã dùng hết lượt của mã giảm giá này.");
  }
  const discount = computePuniCouponDiscount(
    {
      kind: String(coupon.kind),
      value: BigInt(String(coupon.value ?? "0")),
      maxDiscountVnd: coupon.maxDiscountVnd == null ? null : BigInt(String(coupon.maxDiscountVnd)),
    },
    total,
  );
  if (discount <= BigInt(0)) throw new Error("Mã này không giảm được cho đơn này.");
  return { couponId: String(coupon.id), discount };
}

export type PuniCouponPreviewResult = {
  couponCode: string; discountVnd: string; totalVnd: string; payableVnd: string;
};

/** XEM TRƯỚC mã giảm ở FORM MUA (Tín lệnh 2026-12-03 20:30 —
 *  hàng "Bạn có mã giảm giá?" trong panel mua): kiểm đúng luật
 *  của applyPuniCouponToOrder qua loadCouponDiscount dùng
 *  chung + tính số giảm cho tổng khách đang chọn, nhưng KHÔNG
 *  giữ lượt, KHÔNG chạm vào đơn nào. Số giảm THẬT vẫn chốt ở
 *  tầng tạo đơn (createPuniWebOrder áp lại bằng chính lõi áp
 *  mã, fail-closed nếu lệch) — xem trước chỉ để hiển thị. */
export async function previewPuniCoupon(
  discordId: string,
  rawCode: unknown,
  totalVnd: unknown,
  memberRoleIds: string[],
): Promise<PuniCouponPreviewResult> {
  await requireCouponTables();
  const norm = normalizePuniCouponCode(rawCode);
  if (!norm) throw new Error("Mã giảm giá không đúng định dạng.");
  const total = BigInt(Math.max(0, Math.floor(Number(totalVnd) || 0)));
  if (total <= BigInt(0)) throw new Error("Chưa có tổng tiền để áp mã giảm giá.");
  const { discount } = await loadCouponDiscount(
    getPuniPool() as unknown as CouponQueryGate,
    discordId,
    norm,
    total,
    memberRoleIds,
  );
  return {
    couponCode: norm,
    discountVnd: discount.toString(),
    totalVnd: total.toString(),
    payableVnd: (total - discount).toString(),
  };
}

/** Khách áp mã vào đơn CỦA CHÍNH MÌNH — bản SQL của
 *  applyCouponToOrder phía bot, cùng luật từng điều kiện (gồm
 *  eligibility ROLE/USER: từ chối NHƯ mã không tồn tại). */
export async function applyPuniCouponToOrder(
  discordId: string,
  orderCode: string,
  rawCode: unknown,
  memberRoleIds: string[],
): Promise<PuniCouponApplyResult> {
  await requireCouponTables();
  const norm = normalizePuniCouponCode(rawCode);
  if (!norm) throw new Error("Mã giảm giá không đúng định dạng.");
  const cleanOrderCode = (orderCode || "").trim().toUpperCase();
  return withSerializableTx(async (c) => {
    const order = await loadCouponOrderForUpdate(c, discordId, cleanOrderCode);
    assertPuniOrderCouponMutable(order);
    const ex = await c.query(`SELECT id, status FROM "CouponRedemption" WHERE "orderId" = $1`, [order.id]);
    if (ex.rowCount && ex.rows[0].status !== "RELEASED") {
      throw new Error("Đơn đã có mã giảm giá — bỏ mã cũ trước khi áp mã mới.");
    }
    const total = BigInt(order.total);
    const { couponId, discount } = await loadCouponDiscount(
      c as unknown as CouponQueryGate,
      discordId,
      norm,
      total,
      memberRoleIds,
    );
    if (ex.rowCount) {
      await c.query(
        `UPDATE "CouponRedemption" SET "couponId" = $1, "userId" = $2, status = 'RESERVED', "discountVnd" = $3, "updatedAt" = now() WHERE id = $4`,
        [couponId, discordId, discount.toString(), ex.rows[0].id],
      );
    } else {
      await c.query(
        `INSERT INTO "CouponRedemption" (id, "couponId", "orderId", "userId", status, "discountVnd", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, 'RESERVED', $5, now(), now())`,
        [newId(), couponId, order.id, discordId, discount.toString()],
      );
    }
    await c.query(`UPDATE "Order" SET "discountVnd" = $1, "updatedAt" = now() WHERE id = $2`, [discount.toString(), order.id]);
    return {
      orderCode: cleanOrderCode,
      couponCode: norm,
      discountVnd: discount.toString(),
      totalVnd: total.toString(),
      payableVnd: (total - discount).toString(),
    };
  });
}

/** Khách bỏ mã khỏi đơn của chính mình: RESERVED -> RELEASED +
 *  discountVnd về 0 (bản SQL của removeCouponFromOrder phía bot). */
export async function removePuniCouponFromOrder(discordId: string, orderCode: string): Promise<{ orderCode: string }> {
  await requireCouponTables();
  const cleanOrderCode = (orderCode || "").trim().toUpperCase();
  return withSerializableTx(async (c) => {
    const order = await loadCouponOrderForUpdate(c, discordId, cleanOrderCode);
    assertPuniOrderCouponMutable(order);
    const ex = await c.query(`SELECT id, status FROM "CouponRedemption" WHERE "orderId" = $1`, [order.id]);
    if (!ex.rowCount || ex.rows[0].status !== "RESERVED") {
      throw new Error("Đơn chưa áp mã giảm giá.");
    }
    await c.query(`UPDATE "CouponRedemption" SET status = 'RELEASED', "updatedAt" = now() WHERE id = $1`, [ex.rows[0].id]);
    await c.query(`UPDATE "Order" SET "discountVnd" = 0, "updatedAt" = now() WHERE id = $1`, [order.id]);
    return { orderCode: cleanOrderCode };
  });
}

// ---------- Feedback theo đơn + cấu hình Góp ý & Chat AI (Tín lệnh 2026-11-30) ----------
// Feedback: khách gửi cho TỪNG đơn đã giao ngay trong /user (1 đơn 1
// feedback — UNIQUE "orderId" ở tầng DB). Web ghi Feedback +
// FeedbackPostJob trong 1 transaction; poller bot nhặt job đăng
// embed lên kênh feedback. Cấu hình (kênh feedback + Chat AI Gemini)
// nằm ở bảng Setting của bot; API key Chat AI lưu MÃ HOÁ
// encryptStockData (đúng chuẩn secret của DB này), isSecret=true.

export const PUNI_FEEDBACK_STATUSES = ["DELIVERED", "COMPLETED"] as const;
export const PUNI_FEEDBACK_MAX_LEN = 1000;
export const PUNI_FEEDBACK_MIN_LEN = 3;

const SUPPORT_SETTING_KEYS = {
  feedbackChannelId: "feedback_channel_id",
  leaderboardChannelId: "leaderboard_channel_id",
  aiEnabled: "ai_chat_enabled",
  aiApiKey: "ai_chat_api_key",
  aiModel: "ai_chat_model",
  aiSystemPrompt: "ai_chat_system_prompt",
} as const;

async function requireFeedbackTables(p: ReturnType<typeof getPuniPool>): Promise<void> {
  if (!(await puniTableExists(p, "Feedback"))) {
    throw new Error("Hệ feedback chưa sẵn sàng phía bot (thiếu bảng Feedback) — thử lại sau ít phút.");
  }
}

/* Cột MỞ RỘNG của Feedback (Tín chốt 2026-12-01 23:03): phía bot
 * đang bổ sung rating (1–5) + productId + ảnh đính kèm vào bảng
 * Feedback để đồng bộ lệnh /feedback. Web KHÔNG tự chế tên cột:
 * tên rating/productId lấy đúng theo lệnh; cột ảnh được PHÁT HIỆN
 * lúc chạy trong các tên ứng viên theo quy ước của hệ (imageUrl
 * trước) — chỉ cột nào THẬT SỰ tồn tại trong DB hiện hành mới
 * được ghi/đọc, thiếu thì phần mở rộng nằm chờ (extrasSaved=false)
 * chứ không làm hỏng đường ghi feedback gốc. Cache theo tiến
 * trình; bot migrate xong thì bản build kế tiếp (hoặc restart)
 * tự bắt được cột mới. */
export interface PuniFeedbackExtraCols { rating: boolean; productId: boolean; image: string | null }
let feedbackExtraCache: PuniFeedbackExtraCols | null = null;
async function puniFeedbackExtraCols(p: ReturnType<typeof getPuniPool>): Promise<PuniFeedbackExtraCols> {
  if (feedbackExtraCache) return feedbackExtraCache;
  try {
    const r = await p.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'Feedback'`,
    );
    const cols = new Set((r.rows as { column_name: string }[]).map((x) => x.column_name));
    const image = ["imageUrl", "image", "attachmentUrl"].find((c) => cols.has(c)) ?? null;
    feedbackExtraCache = { rating: cols.has("rating"), productId: cols.has("productId"), image };
  } catch {
    feedbackExtraCache = { rating: false, productId: false, image: null };
  }
  return feedbackExtraCache;
}

export interface PuniOrderFeedback {
  content: string;
  createdAt: string;
  posted: boolean;
  /* Phần mở rộng (sao/sản phẩm/ảnh) — null khi bản ghi cũ không
   * có hoặc phía bot chưa migrate cột; KHÔNG bịa giá trị. */
  rating: number | null;
  productId: string | null;
  imageUrl: string | null;
}

/** Feedback của 1 đơn (đọc cho chính chủ đơn ở /user). */
export async function getPuniOrderFeedback(discordId: string, code: string): Promise<PuniOrderFeedback | null> {
  const p = getPuniPool();
  await requireFeedbackTables(p);
  const extra = await puniFeedbackExtraCols(p);
  const extraSel = [
    extra.rating ? `f."rating" AS rating` : `NULL AS rating`,
    extra.productId ? `f."productId" AS "productId"` : `NULL AS "productId"`,
    extra.image ? `f."${extra.image}" AS "imageUrl"` : `NULL AS "imageUrl"`,
  ].join(", ");
  const r = await p.query(
    `SELECT f.content, f."createdAt", f."messageId", ${extraSel} FROM "Feedback" f
     JOIN "Order" o ON o.id = f."orderId"
     WHERE o.code = $1 AND o."userId" = $2`,
    [code, discordId],
  );
  if (!r.rowCount) return null;
  const row = r.rows[0] as { content: string; createdAt: string; messageId: string | null; rating: number | null; productId: string | null; imageUrl: string | null };
  return {
    content: row.content,
    createdAt: row.createdAt,
    posted: !!row.messageId,
    rating: row.rating != null ? Number(row.rating) : null,
    productId: row.productId ?? null,
    imageUrl: row.imageUrl ?? null,
  };
}

export interface PuniFeedbackChoice {
  productId: string;
  productName: string;
  orderCode: string;
  reviewed: boolean;
}

/** Dữ liệu cho FORM feedback (Tín chốt 2026-12-01 23:03 — đủ 4
 *  phần: chọn sản phẩm · sao 1–5 · nội dung · ảnh tuỳ chọn):
 *  danh sách sản phẩm khách có thể đánh giá = sản phẩm thuộc các
 *  đơn ĐÃ GIAO của chính khách (mỗi sản phẩm neo vào đơn mới nhất
 *  chứa nó — feedback vẫn ghi theo orderId neo đó, giữ luật 1
 *  đơn 1 feedback); sản phẩm của ĐƠN ĐANG MỞ luôn có mặt và được
 *  chọn sẵn. reviewed=true khi đơn neo đã có feedback. */
export async function getPuniFeedbackFormData(
  discordId: string,
  code: string,
): Promise<{ choices: PuniFeedbackChoice[]; currentProductId: string | null }> {
  const p = getPuniPool();
  await requireFeedbackTables(p);
  const r = await p.query(
    `SELECT o.code AS "orderCode", pr.id AS "productId", pr.name AS "productName",
            (f.id IS NOT NULL) AS reviewed, o."createdAt" AS "orderCreatedAt"
     FROM "Order" o
     JOIN "OrderItem" oi ON oi."orderId" = o.id
     JOIN "Variant" v ON v.id = oi."variantId"
     JOIN "Product" pr ON pr.id = v."productId"
     LEFT JOIN "Feedback" f ON f."orderId" = o.id
     WHERE o."userId" = $1 AND o.status IN ('DELIVERED', 'COMPLETED')
     ORDER BY o."createdAt" DESC`,
    [discordId],
  );
  const byProduct = new Map<string, PuniFeedbackChoice & { orderCreatedAt: string }>();
  let currentProductId: string | null = null;
  for (const row of r.rows as (PuniFeedbackChoice & { orderCreatedAt: string })[]) {
    if (row.orderCode === code && !currentProductId) currentProductId = row.productId;
    if (!byProduct.has(row.productId)) byProduct.set(row.productId, row);
  }
  const choices = [...byProduct.values()]
    .sort((a, b) => String(b.orderCreatedAt).localeCompare(String(a.orderCreatedAt)))
    .slice(0, 30)
    .map(({ orderCreatedAt: _drop, ...c }) => c);
  return { choices, currentProductId };
}

export interface PuniOwnReview {
  rating: number | null;
  content: string;
  imageUrl: string | null;
  createdAt: string;
}

export type PuniProductReviewFormState =
  | "can_review"
  | "already_reviewed"
  | "order_used"
  | "no_order";

export interface PuniProductReviewForm {
  state: PuniProductReviewFormState;
  /** Đơn neo để gửi đánh giá (chỉ khi state = can_review):
   *  đơn ĐÃ GIAO/HOÀN TẤT mới nhất của chính khách có chứa sản
   *  phẩm này và chưa bị dùng gửi feedback. */
  orderCode: string | null;
  /** Đánh giá của chính khách cho đúng sản phẩm này (khi
   *  state = already_reviewed). */
  ownReview: PuniOwnReview | null;
}

/** TRẠNG THÁI FORM ĐÁNH GIÁ ở trang chi tiết sản phẩm (Tín lệnh
 *  2026-12-03 06:31: form phải LUÔN hiện đầy đủ ngay cả khi sản
 *  phẩm chưa có đánh giá nào — hàm này chỉ quyết định bấm Gửi
 *  thì chuyện gì xảy ra, theo LUẬT GỬI cũ giữ nguyên: đánh giá
 *  phải neo vào 1 đơn ĐÃ GIAO/HOÀN TẤT của chính khách chứa
 *  đúng sản phẩm, 1 đơn 1 feedback):
 *  Thứ tự ưu tiên theo đúng luật 1 đơn 1 feedback:
 *  - can_review: còn đơn neo chưa dùng -> gửi thẳng qua
 *    submitPuniOrderFeedback như form theo đơn hiện hành (kể cả
 *    khách đã từng đánh giá sản phẩm này ở đơn khác).
 *  - already_reviewed: hết đơn neo và khách đã có feedback cho
 *    sản phẩm này (cột productId khớp, hoặc feedback không gắn
 *    productId nằm trên đơn chỉ chứa duy nhất sản phẩm này).
 *  - order_used: có đơn đã giao chứa sản phẩm nhưng mọi đơn đều
 *    đã dùng gửi feedback (cho sản phẩm khác trong đơn).
 *  - no_order: khách chưa có đơn đã giao nào chứa sản phẩm. */
export async function getPuniProductReviewForm(
  discordId: string,
  productId: string,
): Promise<PuniProductReviewForm> {
  const p = getPuniPool();
  await requireFeedbackTables(p);
  const extra = await puniFeedbackExtraCols(p);
  const r = await p.query(
    `SELECT o.code AS code, o."createdAt" AS "orderCreatedAt",
            f.id AS "fbId",
            ${extra.productId ? `f."productId"` : `NULL`} AS "fbProductId",
            ${extra.rating ? `f."rating"` : `NULL`} AS "fbRating",
            f.content AS "fbContent",
            ${extra.image ? `f."${extra.image}"` : `NULL`} AS "fbImageUrl",
            f."createdAt" AS "fbCreatedAt"
     FROM "Order" o
     JOIN "OrderItem" oi ON oi."orderId" = o.id
     JOIN "Variant" v ON v.id = oi."variantId"
     LEFT JOIN "Feedback" f ON f."orderId" = o.id
     WHERE o."userId" = $1 AND o.status IN ('DELIVERED', 'COMPLETED') AND v."productId" = $2
     ORDER BY o."createdAt" DESC`,
    [discordId, productId],
  );
  type Row = {
    code: string; orderCreatedAt: string;
    fbId: string | null; fbProductId: string | null;
    fbRating: number | null; fbContent: string | null;
    fbImageUrl: string | null; fbCreatedAt: string | null;
  };
  // 1 đơn có thể có nhiều dòng item cùng sản phẩm -> gộp theo mã đơn.
  const orders: Row[] = [];
  const seen = new Set<string>();
  for (const row of r.rows as Row[]) {
    if (seen.has(row.code)) continue;
    seen.add(row.code);
    orders.push(row);
  }
  const toOwn = (row: Row): PuniOwnReview => ({
    rating: row.fbRating != null ? Number(row.fbRating) : null,
    content: row.fbContent ?? "",
    imageUrl: row.fbImageUrl ?? null,
    createdAt: row.fbCreatedAt ?? row.orderCreatedAt,
  });
  // (0) Luật gốc là 1 ĐƠN 1 feedback: còn đơn neo chưa dùng thì
  //     khách gửi tiếp được (kể cả đã từng đánh giá sản phẩm này
  //     ở một đơn khác) — khớp đúng choices của form theo đơn.
  const anchor = orders.find((row) => !row.fbId);
  if (anchor) return { state: "can_review", orderCode: anchor.code, ownReview: null };
  // (a) Feedback gắn thẳng productId này (kiểu /feedback, orderId
  //     có thể trống hoặc neo đơn khác) — bằng chứng mạnh nhất.
  if (extra.productId) {
    const d = await p.query(
      `SELECT ${extra.rating ? `"rating"` : `NULL`} AS rating, content,
              ${extra.image ? `"${extra.image}"` : `NULL`} AS "imageUrl", "createdAt"
       FROM "Feedback" WHERE "userId" = $1 AND "productId" = $2
       ORDER BY "createdAt" DESC LIMIT 1`,
      [discordId, productId],
    );
    if (d.rowCount) {
      const row = d.rows[0] as { rating: number | null; content: string; imageUrl: string | null; createdAt: string };
      return {
        state: "already_reviewed",
        orderCode: null,
        ownReview: {
          rating: row.rating != null ? Number(row.rating) : null,
          content: row.content,
          imageUrl: row.imageUrl ?? null,
          createdAt: row.createdAt,
        },
      };
    }
  }
  // (b) Feedback trên đơn chứa sản phẩm, gắn đúng productId này.
  for (const row of orders) {
    if (row.fbId && row.fbProductId && String(row.fbProductId) === String(productId)) {
      return { state: "already_reviewed", orderCode: null, ownReview: toOwn(row) };
    }
  }
  // (c) Feedback cũ không gắn productId trên đơn CHỈ chứa duy
  //     nhất sản phẩm này -> chính là đánh giá cho sản phẩm này.
  const legacy = orders.filter((row) => row.fbId && !row.fbProductId);
  if (legacy.length) {
    const codes = legacy.map((row) => row.code);
    const distinct = await p.query(
      `SELECT o.code AS code, COUNT(DISTINCT v."productId")::int AS n
       FROM "Order" o
       JOIN "OrderItem" oi ON oi."orderId" = o.id
       JOIN "Variant" v ON v.id = oi."variantId"
       WHERE o.code = ANY($1)
       GROUP BY o.code`,
      [codes],
    );
    const sole = new Set(
      (distinct.rows as { code: string; n: number }[]).filter((x) => Number(x.n) === 1).map((x) => x.code),
    );
    for (const row of legacy) {
      if (sole.has(row.code)) {
        return { state: "already_reviewed", orderCode: null, ownReview: toOwn(row) };
      }
    }
  }
  // (d) Có đơn đã giao chứa sản phẩm nhưng tất cả đã dùng gửi
  //     feedback (cho sản phẩm khác) -> order_used; không có đơn
  //     nào -> no_order.
  if (orders.length) return { state: "order_used", orderCode: null, ownReview: null };
  return { state: "no_order", orderCode: null, ownReview: null };
}

export interface PuniFeedbackInput {
  content: unknown;
  rating?: unknown;
  productId?: unknown;
  imageUrl?: unknown;
}

/** Gửi feedback cho 1 đơn của chính khách: đơn phải thuộc khách +
 *  đã giao/hoàn tất; đã có feedback -> trả already (không ghi trùng,
 *  UNIQUE orderId là lớp chốt ở DB). Phần mở rộng (sao/sản phẩm/
 *  ảnh — Tín chốt 2026-12-01 23:03, đồng bộ lệnh /feedback phía
 *  bot): rating bắt buộc nguyên 1–5; productId phải thuộc CHÍNH
 *  đơn này (fail-closed, chống ghi đánh giá sang sản phẩm lạ);
 *  ảnh chỉ nhận URL do hệ thống cấp (/media/… hoặc https). Các
 *  cột mở rộng chỉ ghi khi DB bot ĐÃ có cột thật (phát hiện qua
 *  information_schema) — chưa có thì extrasSaved=false để bề mặt
 *  ghi nhận chờ, nội dung feedback gốc vẫn lưu bình thường. */
export async function submitPuniOrderFeedback(
  discordId: string,
  code: string,
  input: PuniFeedbackInput,
): Promise<{ already: boolean; extrasSaved: boolean; feedback: PuniOrderFeedback }> {
  const p = getPuniPool();
  await requireFeedbackTables(p);
  const rawContent = input?.content;
  const content = typeof rawContent === "string" ? rawContent.trim().replace(/\s{3,}/g, "  ") : "";
  if (content.length < PUNI_FEEDBACK_MIN_LEN) throw new Error("Feedback ngắn quá — bạn viết thêm vài chữ giúp shop nhé.");
  if (content.length > PUNI_FEEDBACK_MAX_LEN) throw new Error(`Feedback tối đa ${PUNI_FEEDBACK_MAX_LEN} ký tự.`);
  const ratingRaw = input?.rating;
  const rating = typeof ratingRaw === "number" ? ratingRaw : typeof ratingRaw === "string" && ratingRaw.trim() !== "" ? Number(ratingRaw) : NaN;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error("Bạn chọn số sao từ 1 đến 5 giúp shop nhé.");
  }
  const imageRaw = typeof input?.imageUrl === "string" ? input.imageUrl.trim() : "";
  const imageUrl = imageRaw === "" ? null : imageRaw;
  if (imageUrl && (imageUrl.length > 600 || !(imageUrl.startsWith("/media/") || imageUrl.startsWith("https://")))) {
    throw new Error("Ảnh đính kèm không hợp lệ — hãy tải ảnh lên bằng nút đính kèm.");
  }
  const o = await p.query(
    `SELECT id, status FROM "Order" WHERE code = $1 AND "userId" = $2`,
    [code, discordId],
  );
  if (!o.rowCount) throw new Error("Không tìm thấy đơn hàng.");
  const order = o.rows[0] as { id: string; status: string };
  if (!(PUNI_FEEDBACK_STATUSES as readonly string[]).includes(order.status)) {
    throw new Error("Chỉ đơn đã giao mới gửi được feedback.");
  }
  // Sản phẩm của CHÍNH đơn này — productId khách gửi lên phải nằm
  // trong đơn (chọn sẵn = sản phẩm đầu tiên của đơn).
  const items = await p.query(
    `SELECT DISTINCT v."productId" AS "productId" FROM "OrderItem" oi
     JOIN "Variant" v ON v.id = oi."variantId" WHERE oi."orderId" = $1`,
    [order.id],
  );
  const orderProductIds = (items.rows as { productId: string }[]).map((x) => x.productId);
  const wantedProduct = typeof input?.productId === "string" && input.productId ? input.productId : orderProductIds[0] ?? null;
  if (wantedProduct && orderProductIds.length && !orderProductIds.includes(wantedProduct)) {
    throw new Error("Sản phẩm đã chọn không thuộc đơn này.");
  }
  const existing = await getPuniOrderFeedback(discordId, code);
  if (existing) return { already: true, extrasSaved: true, feedback: existing };
  const extra = await puniFeedbackExtraCols(p);
  const cols: string[] = ["id", "\"orderId\"", "\"userId\"", "content"];
  const vals: unknown[] = [newId(), order.id, discordId, content];
  let extrasSaved = true;
  if (extra.rating) { cols.push("\"rating\""); vals.push(rating); } else extrasSaved = false;
  if (extra.productId) { cols.push("\"productId\""); vals.push(wantedProduct); } else extrasSaved = false;
  if (extra.image) { cols.push(`"${extra.image}"`); vals.push(imageUrl); } else if (imageUrl) extrasSaved = false;
  const feedbackId = String(vals[0]);
  const jobId = newId();
  const placeholders = vals.map((_, i) => `$${i + 1}`).join(",");
  try {
    await withTx(async (c) => {
      await c.query(
        `INSERT INTO "Feedback" (${cols.join(",")}, "createdAt", "updatedAt") VALUES (${placeholders},now(),now())`,
        vals,
      );
      await c.query(
        `INSERT INTO "FeedbackPostJob" (id, "feedbackId", status, attempts, "nextRetryAt", "createdAt", "updatedAt") VALUES ($1,$2,'PENDING',0,now(),now(),now())`,
        [jobId, feedbackId],
      );
    });
  } catch (e) {
    // Đua ghi đồng thời: UNIQUE orderId chặn ở DB — đọc lại bản đã thắng.
    const again = await getPuniOrderFeedback(discordId, code);
    if (again) return { already: true, extrasSaved: true, feedback: again };
    throw e;
  }
  const saved = await getPuniOrderFeedback(discordId, code);
  if (!saved) throw new Error("Chưa lưu được feedback — thử lại sau ít phút.");
  return { already: false, extrasSaved, feedback: saved };
}

/* ---------- Kênh đánh giá của SẢN PHẨM BOOST (Tín lệnh 2026-12-03 14:42) ----------
 * Boost là MỘT sản phẩm duy nhất nên có kênh đánh giá riêng như
 * mọi sản phẩm khác (trước đây scope boost bị trả rỗng + form=null
 * với lý do "đơn boost là đơn web, không có nguồn Feedback").
 * Cách nối VẪN dùng đúng cơ chế Feedback hiện hành:
 *  - Nội dung đánh giá nằm ở bảng Feedback DÙNG CHUNG phía bot,
 *    gắn productId = sản phẩm Boost (hàng neo ở catalog bot, xem
 *    getPuniBoostFeedbackProductId) + orderId NULL + FeedbackPostJob
 *    — bot đăng embed "Đánh giá — Boost Discord" lên kênh feedback
 *    như mọi đánh giá sản phẩm khác; danh sách + tổng quan sao đọc
 *    qua ĐÚNG listPuniProductFeedback.
 *  - Luật gửi giữ nguyên: neo vào 1 đơn boost ĐÃ GIAO (PuniBoostOrder
 *    phía web, status FULFILLED) của chính khách, 1 đơn 1 đánh giá.
 *    Feedback.orderId không trỏ sang đơn web được nên liên kết
 *    đơn <-> feedback giữ ở bảng PuniBoostReview phía web
 *    (orderCode UNIQUE = chốt nguyên tử chống gửi trùng). */

export const PUNI_BOOST_PRODUCT_SLUG = "boost-discord";
export const PUNI_BOOST_PRODUCT_NAME = "Boost Discord";

let boostFeedbackProductIdCache: string | null = null;

/** Id của SẢN PHẨM BOOST trong catalog phía bot — điểm neo DUY
 *  NHẤT của mọi đánh giá boost. Hàng neo được tạo lười, idempotent
 *  theo slug: active=false + không biến thể nên KHÔNG lộ ra lưới
 *  shop / lệnh tạo đơn / menu /feedback của bot (các bề mặt đó
 *  chỉ lấy sản phẩm active và/hoặc có biến thể); nó tồn tại chỉ
 *  để kênh đánh giá có chủ và embed đăng kênh mang đúng tên.
 *  Lỗi DB -> null (bề mặt gọi tự rơi về trạng thái trống). */
export async function getPuniBoostFeedbackProductId(): Promise<string | null> {
  if (boostFeedbackProductIdCache) return boostFeedbackProductIdCache;
  try {
    const p = getPuniPool();
    await requireFeedbackTables(p);
    const found = await p.query(`SELECT id FROM "Product" WHERE slug = $1 LIMIT 1`, [PUNI_BOOST_PRODUCT_SLUG]);
    if (found.rowCount) {
      boostFeedbackProductIdCache = String((found.rows[0] as { id: string }).id);
      return boostFeedbackProductIdCache;
    }
    await p.query(
      `INSERT INTO "Product" (id, "categoryId", name, slug, description, active, "createdAt", "updatedAt")
       VALUES ($1, NULL, $2, $3, NULL, false, now(), now())
       ON CONFLICT (slug) DO NOTHING`,
      [newId(), PUNI_BOOST_PRODUCT_NAME, PUNI_BOOST_PRODUCT_SLUG],
    );
    const again = await p.query(`SELECT id FROM "Product" WHERE slug = $1 LIMIT 1`, [PUNI_BOOST_PRODUCT_SLUG]);
    if (again.rowCount) {
      boostFeedbackProductIdCache = String((again.rows[0] as { id: string }).id);
      return boostFeedbackProductIdCache;
    }
    return null;
  } catch {
    return null;
  }
}

/** SỐ LIỆU THẺ SẢN PHẨM cho lưới công khai (redesign
 *  khotaikhoan 2026-12-04): sao trung bình + số đánh giá + số
 *  ĐÃ BÁN THẬT cho từng sản phẩm catalog bot, cho kênh Boost
 *  (gộp mọi gói) và cho họ Trang trí (pool đánh giá chung như
 *  trang decor vẫn dùng + đơn PremiumOrder đã trả/giao của
 *  các sản phẩm decor phía web). Mọi nguồn đều fail-soft:
 *  lỗi nguồn nào thì họ đó trả 0/null — TUYỆT ĐỐI không bịa
 *  số. "Đã bán" catalog = tổng số lượng OrderItem thuộc đơn
 *  ở trạng thái ĐÃ GIAO (DELIVERED/COMPLETED — cùng tập trạng
 *  thái luật đánh giá dùng); Boost = số đơn PuniBoostOrder
 *  FULFILLED; Decor = số PremiumOrder đã trả/giao của sản
 *  phẩm có providerId (hàng đồng bộ từ nhà cung cấp). */
export type PuniCardStat = { avg: number | null; rated: number; sold: number };
const EMPTY_CARD_STAT: PuniCardStat = { avg: null, rated: 0, sold: 0 };

export async function getPuniCardStats(): Promise<{ products: Record<string, PuniCardStat>; boost: PuniCardStat; decor: PuniCardStat }> {
  const products: Record<string, PuniCardStat> = {};
  let boost: PuniCardStat = { ...EMPTY_CARD_STAT };
  let decor: PuniCardStat = { ...EMPTY_CARD_STAT };
  const ensure = (id: string): PuniCardStat => (products[id] ??= { ...EMPTY_CARD_STAT });
  try {
    const p = getPuniPool();
    const extra = await puniFeedbackExtraCols(p);
    if (extra.rating) {
      const pidOr = extra.productId ? ` OR f."productId" = v."productId"` : ``;
      const rateRows = await p.query(
        `SELECT pid, AVG(rating)::float AS avg, COUNT(*)::int AS n FROM (
           SELECT DISTINCT f.id, f.rating, v."productId" AS pid
           FROM "Feedback" f
           JOIN "OrderItem" oi ON oi."orderId" = f."orderId"
           JOIN "Variant" v ON v.id = oi."variantId"
           WHERE f.rating IS NOT NULL
         ) s GROUP BY pid`,
      ).catch(() => null);
      for (const r of (rateRows?.rows ?? []) as { pid: string; avg: number; n: number }[]) {
        const st = ensure(String(r.pid));
        st.avg = Math.round(Number(r.avg) * 10) / 10;
        st.rated = Number(r.n) || 0;
      }
      if (extra.productId) {
        /* Đánh giá gắn thẳng productId (kênh /feedback + Boost):
         * cộng dồn vào đúng sản phẩm, tránh trùng với phần đã
         * khớp qua đơn bằng DISTINCT trên id feedback. */
        const direct = await p.query(
          `SELECT f."productId" AS pid, AVG(f.rating)::float AS avg, COUNT(*)::int AS n
           FROM "Feedback" f
           WHERE f.rating IS NOT NULL AND f."productId" IS NOT NULL
             AND NOT EXISTS (
               SELECT 1 FROM "OrderItem" oi JOIN "Variant" v ON v.id = oi."variantId"
               WHERE oi."orderId" = f."orderId" AND v."productId" = f."productId"
             )
           GROUP BY f."productId"`,
        ).catch(() => null);
        for (const r of (direct?.rows ?? []) as { pid: string; avg: number; n: number }[]) {
          const st = ensure(String(r.pid));
          const n = Number(r.n) || 0;
          if (n > 0) {
            st.avg = st.rated > 0 && st.avg != null ? Math.round(((st.avg * st.rated + Number(r.avg) * n) / (st.rated + n)) * 10) / 10 : Math.round(Number(r.avg) * 10) / 10;
            st.rated += n;
          }
        }
        /* Pool đánh giá CHUNG cho họ Trang trí = toàn bộ
         * Feedback có sao (đúng nguồn trang decor đang hiển
         * thị ở khối đánh giá của nó). */
        const all = await p.query(
          `SELECT AVG(rating)::float AS avg, COUNT(*)::int AS n FROM "Feedback" WHERE rating IS NOT NULL`,
        ).catch(() => null);
        const row = (all?.rows ?? [])[0] as { avg: number | null; n: number } | undefined;
        if (row && Number(row.n) > 0) {
          decor.avg = Math.round(Number(row.avg) * 10) / 10;
          decor.rated = Number(row.n) || 0;
        }
      }
      void pidOr;
    }
    const soldRows = await p.query(
      `SELECT v."productId" AS pid, COALESCE(SUM(oi.quantity), 0)::int AS sold
       FROM "OrderItem" oi
       JOIN "Variant" v ON v.id = oi."variantId"
       JOIN "Order" o ON o.id = oi."orderId"
       WHERE o.status IN ('DELIVERED', 'COMPLETED')
       GROUP BY v."productId"`,
    ).catch(() => null);
    for (const r of (soldRows?.rows ?? []) as { pid: string; sold: number }[]) {
      ensure(String(r.pid)).sold = Number(r.sold) || 0;
    }
  } catch { /* DB bot lỗi -> giữ số 0 trung thực */ }
  try {
    const pid = await getPuniBoostFeedbackProductId();
    if (pid && products[pid]) boost = { ...products[pid] };
    boost.sold = await prisma.puniBoostOrder.count({ where: { status: "FULFILLED" } }).catch(() => 0);
  } catch { /* fail-soft */ }
  try {
    decor.sold = await prisma.premiumOrder.count({
      where: {
        status: { in: ["PAID", "DELIVERED", "COMPLETED"] },
        variant: { product: { providerId: { not: null } } },
      },
    }).catch(() => 0);
  } catch { /* fail-soft */ }
  return { products, boost, decor };
}

/** Danh sách + tổng quan sao của kênh đánh giá BOOST: mọi
 *  Feedback gắn productId của sản phẩm Boost (mọi gói boost đều
 *  đổ về đây). Chưa dựng được điểm neo -> rỗng, không bịa. */
export async function listPuniBoostFeedback(limit = 20): Promise<PuniFeedbackList> {
  const pid = await getPuniBoostFeedbackProductId();
  if (!pid) return { total: 0, items: [], stats: null };
  return listPuniProductFeedback(pid, limit);
}

/** Trạng thái FORM ĐÁNH GIÁ BOOST của 1 khách — cùng luật neo
 *  đơn như getPuniProductReviewForm nhưng neo vào đơn BOOST ĐÃ
 *  GIAO THẬT (PuniBoostOrder status FULFILLED) của chính khách:
 *  còn đơn neo chưa dùng -> can_review; hết neo và đã có đánh
 *  giá boost -> already_reviewed (kèm đánh giá mới nhất); có đơn
 *  đã giao nhưng mọi đơn đã dùng -> order_used; chưa có đơn nào
 *  đã giao -> no_order. "Đã dùng" đọc từ bảng neo PuniBoostReview. */
export async function getPuniBoostReviewForm(discordId: string): Promise<PuniProductReviewForm> {
  const orders = await prisma.puniBoostOrder.findMany({
    where: { discordId, status: "FULFILLED" },
    orderBy: { createdAt: "desc" },
    select: { code: true },
  });
  if (!orders.length) return { state: "no_order", orderCode: null, ownReview: null };
  const links = await prisma.puniBoostReview.findMany({
    where: { discordId },
    select: { orderCode: true },
  });
  const used = new Set(links.map((l) => l.orderCode));
  const anchor = orders.find((o) => !used.has(o.code));
  if (anchor) return { state: "can_review", orderCode: anchor.code, ownReview: null };
  const pid = await getPuniBoostFeedbackProductId();
  if (pid) {
    try {
      const p = getPuniPool();
      const extra = await puniFeedbackExtraCols(p);
      const d = await p.query(
        `SELECT ${extra.rating ? `"rating"` : `NULL`} AS rating, content,
                ${extra.image ? `"${extra.image}"` : `NULL`} AS "imageUrl", "createdAt"
         FROM "Feedback" WHERE "userId" = $1 AND "productId" = $2
         ORDER BY "createdAt" DESC LIMIT 1`,
        [discordId, pid],
      );
      if (d.rowCount) {
        const row = d.rows[0] as { rating: number | null; content: string; imageUrl: string | null; createdAt: string };
        return {
          state: "already_reviewed",
          orderCode: null,
          ownReview: {
            rating: row.rating != null ? Number(row.rating) : null,
            content: row.content,
            imageUrl: row.imageUrl ?? null,
            createdAt: row.createdAt,
          },
        };
      }
    } catch { /* lỗi đọc đánh giá cũ -> rơi xuống order_used */ }
  }
  return { state: "order_used", orderCode: null, ownReview: null };
}

/** Feedback boost đã gắn với 1 đơn BST (đọc cho chính chủ đơn). */
export async function getPuniBoostOrderFeedback(discordId: string, code: string): Promise<PuniOrderFeedback | null> {
  const link = await prisma.puniBoostReview.findUnique({ where: { orderCode: code } }).catch(() => null);
  if (!link || link.discordId !== discordId) return null;
  const p = getPuniPool();
  await requireFeedbackTables(p);
  const extra = await puniFeedbackExtraCols(p);
  const extraSel = [
    extra.rating ? `f."rating" AS rating` : `NULL AS rating`,
    extra.productId ? `f."productId" AS "productId"` : `NULL AS "productId"`,
    extra.image ? `f."${extra.image}" AS "imageUrl"` : `NULL AS "imageUrl"`,
  ].join(", ");
  const r = await p.query(
    `SELECT f.content, f."createdAt", f."messageId", ${extraSel} FROM "Feedback" f WHERE f.id = $1`,
    [link.feedbackId],
  );
  if (!r.rowCount) return null;
  const row = r.rows[0] as { content: string; createdAt: string; messageId: string | null; rating: number | null; productId: string | null; imageUrl: string | null };
  return {
    content: row.content,
    createdAt: row.createdAt,
    posted: !!row.messageId,
    rating: row.rating != null ? Number(row.rating) : null,
    productId: row.productId ?? null,
    imageUrl: row.imageUrl ?? null,
  };
}

/** Dữ liệu form feedback THEO ĐƠN cho 1 đơn BST (route
 *  order/[code]/feedback GET — FeedbackBlock ở trang thanh toán
 *  sau giao): đúng 1 lựa chọn = sản phẩm Boost, reviewed = đơn
 *  đã có neo đánh giá. Đơn không thuộc khách / chưa giao xong
 *  -> choices rỗng (server vẫn chặn khi gửi kèm lý do rõ). */
export async function getPuniBoostOrderFormData(
  discordId: string,
  code: string,
): Promise<{ choices: PuniFeedbackChoice[]; currentProductId: string | null }> {
  const order = await prisma.puniBoostOrder.findUnique({ where: { code } }).catch(() => null);
  if (!order || order.discordId !== discordId || order.status !== "FULFILLED") {
    return { choices: [], currentProductId: null };
  }
  const pid = await getPuniBoostFeedbackProductId();
  if (!pid) return { choices: [], currentProductId: null };
  const link = await prisma.puniBoostReview.findUnique({ where: { orderCode: code } }).catch(() => null);
  return {
    choices: [{ productId: pid, productName: PUNI_BOOST_PRODUCT_NAME, orderCode: code, reviewed: !!link }],
    currentProductId: pid,
  };
}

/** Chuẩn hoá + kiểm input feedback — CÙNG luật với
 *  submitPuniOrderFeedback (nội dung 3–1000 ký tự, sao nguyên
 *  1–5 bắt buộc, ảnh chỉ nhận URL hệ thống cấp). */
function parsePuniFeedbackInput(input: PuniFeedbackInput): { content: string; rating: number; imageUrl: string | null } {
  const rawContent = input?.content;
  const content = typeof rawContent === "string" ? rawContent.trim().replace(/\s{3,}/g, "  ") : "";
  if (content.length < PUNI_FEEDBACK_MIN_LEN) throw new Error("Feedback ngắn quá — bạn viết thêm vài chữ giúp shop nhé.");
  if (content.length > PUNI_FEEDBACK_MAX_LEN) throw new Error(`Feedback tối đa ${PUNI_FEEDBACK_MAX_LEN} ký tự.`);
  const ratingRaw = input?.rating;
  const rating = typeof ratingRaw === "number" ? ratingRaw : typeof ratingRaw === "string" && ratingRaw.trim() !== "" ? Number(ratingRaw) : NaN;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error("Bạn chọn số sao từ 1 đến 5 giúp shop nhé.");
  }
  const imageRaw = typeof input?.imageUrl === "string" ? input.imageUrl.trim() : "";
  const imageUrl = imageRaw === "" ? null : imageRaw;
  if (imageUrl && (imageUrl.length > 600 || !(imageUrl.startsWith("/media/") || imageUrl.startsWith("https://")))) {
    throw new Error("Ảnh đính kèm không hợp lệ — hãy tải ảnh lên bằng nút đính kèm.");
  }
  return { content, rating, imageUrl };
}

/** Gửi đánh giá BOOST neo vào 1 đơn BST ĐÃ GIAO của chính khách
 *  (1 đơn 1 đánh giá): claim bảng neo PuniBoostReview TRƯỚC
 *  (UNIQUE orderCode chốt nguyên tử), rồi ghi Feedback +
 *  FeedbackPostJob trong 1 transaction phía bot như luồng
 *  /feedback; ghi lỗi -> nhả claim để khách gửi lại được. Đã
 *  gửi -> already:true kèm feedback cũ, không ghi trùng. */
export async function submitPuniBoostFeedback(
  discordId: string,
  code: string,
  input: PuniFeedbackInput,
): Promise<{ already: boolean; extrasSaved: boolean; feedback: PuniOrderFeedback }> {
  const clean = parsePuniFeedbackInput(input);
  const order = await prisma.puniBoostOrder.findUnique({ where: { code } });
  if (!order || order.discordId !== discordId) throw new Error("Không tìm thấy đơn hàng.");
  if (order.status !== "FULFILLED") throw new Error("Chỉ đơn đã giao mới gửi được feedback.");
  const existing = await prisma.puniBoostReview.findUnique({ where: { orderCode: code } }).catch(() => null);
  if (existing) {
    const fb = await getPuniBoostOrderFeedback(discordId, code);
    if (fb) return { already: true, extrasSaved: true, feedback: fb };
    throw new Error("Đơn này đã được dùng để gửi đánh giá rồi.");
  }
  const pid = await getPuniBoostFeedbackProductId();
  if (!pid) throw new Error("Hệ đánh giá chưa sẵn sàng — thử lại sau ít phút.");
  const p = getPuniPool();
  await requireFeedbackTables(p);
  const extra = await puniFeedbackExtraCols(p);
  const feedbackId = newId();
  try {
    await prisma.puniBoostReview.create({ data: { orderCode: code, discordId, feedbackId } });
  } catch {
    const fb = await getPuniBoostOrderFeedback(discordId, code);
    if (fb) return { already: true, extrasSaved: true, feedback: fb };
    throw new Error("Đơn này đã được dùng để gửi đánh giá rồi.");
  }
  const cols: string[] = ["id", "\"orderId\"", "\"userId\"", "content"];
  const vals: unknown[] = [feedbackId, null, discordId, clean.content];
  let extrasSaved = true;
  if (extra.rating) { cols.push("\"rating\""); vals.push(clean.rating); } else extrasSaved = false;
  if (extra.productId) { cols.push("\"productId\""); vals.push(pid); } else extrasSaved = false;
  if (extra.image) { cols.push(`"${extra.image}"`); vals.push(clean.imageUrl); } else if (clean.imageUrl) extrasSaved = false;
  const placeholders = vals.map((_, i) => `$${i + 1}`).join(",");
  try {
    await withTx(async (c) => {
      await c.query(
        `INSERT INTO "Feedback" (${cols.join(",")}, "createdAt", "updatedAt") VALUES (${placeholders},now(),now())`,
        vals,
      );
      await c.query(
        `INSERT INTO "FeedbackPostJob" (id, "feedbackId", status, attempts, "nextRetryAt", "createdAt", "updatedAt") VALUES ($1,$2,'PENDING',0,now(),now(),now())`,
        [newId(), feedbackId],
      );
    });
  } catch (e) {
    await prisma.puniBoostReview.delete({ where: { orderCode: code } }).catch(() => {});
    throw e;
  }
  const saved = await getPuniBoostOrderFeedback(discordId, code);
  if (!saved) throw new Error("Chưa lưu được feedback — thử lại sau ít phút.");
  return { already: false, extrasSaved, feedback: saved };
}

export interface PuniFeedbackRow {
  id: string;
  orderCode: string;
  userId: string;
  username: string;
  content: string;
  createdAt: string;
  posted: boolean;
  jobStatus: string | null;
  jobError: string | null;
}

/** Danh sách feedback cho ADMIN (mới nhất trước, phân trang đơn giản). */
export async function listPuniFeedback(page = 1, pageSize = 20): Promise<{ rows: PuniFeedbackRow[]; total: number }> {
  const p = getPuniPool();
  await requireFeedbackTables(p);
  const safePage = Math.max(1, Math.floor(page) || 1);
  const safeSize = Math.min(50, Math.max(1, Math.floor(pageSize) || 20));
  const count = await p.query(`SELECT COUNT(*)::int AS total FROM "Feedback"`);
  const r = await p.query(
    `SELECT f.id, f."userId", f.content, f."createdAt", f."messageId",
            o.code AS "orderCode", u.username AS username,
            j.status AS "jobStatus", j."lastError" AS "jobError"
     FROM "Feedback" f
     JOIN "Order" o ON o.id = f."orderId"
     LEFT JOIN "DiscordUser" u ON u.id = f."userId"
     LEFT JOIN "FeedbackPostJob" j ON j."feedbackId" = f.id
     ORDER BY f."createdAt" DESC
     LIMIT $1 OFFSET $2`,
    [safeSize, (safePage - 1) * safeSize],
  );
  return {
    total: (count.rows[0]?.total as number) ?? 0,
    rows: (r.rows as Record<string, unknown>[]).map((x) => ({
      id: String(x.id),
      orderCode: String(x.orderCode ?? ""),
      userId: String(x.userId ?? ""),
      username: String(x.username ?? ""),
      content: String(x.content ?? ""),
      createdAt: String(x.createdAt ?? ""),
      posted: !!x.messageId,
      jobStatus: x.jobStatus ? String(x.jobStatus) : null,
      jobError: x.jobError ? String(x.jobError) : null,
    })),
  };
}

export interface PuniSupportConfig {
  feedbackChannelId: string;
  leaderboardChannelId: string;
  aiChat: {
    enabled: boolean;
    model: string;
    systemPrompt: string;
    hasApiKey: boolean;
  };
}

export async function getPuniSupportConfig(): Promise<PuniSupportConfig> {
  const p = getPuniPool();
  const keys = Object.values(SUPPORT_SETTING_KEYS);
  const r = await p.query(`SELECT key, value FROM "Setting" WHERE key = ANY($1)`, [keys]);
  const m = new Map<string, string>((r.rows as { key: string; value: string }[]).map((x) => [x.key, x.value]));
  return {
    feedbackChannelId: (m.get(SUPPORT_SETTING_KEYS.feedbackChannelId) ?? "").trim(),
    leaderboardChannelId: (m.get(SUPPORT_SETTING_KEYS.leaderboardChannelId) ?? "").trim(),
    aiChat: {
      enabled: m.get(SUPPORT_SETTING_KEYS.aiEnabled) === "1",
      model: (m.get(SUPPORT_SETTING_KEYS.aiModel) ?? "").trim(),
      systemPrompt: m.get(SUPPORT_SETTING_KEYS.aiSystemPrompt) ?? "",
      hasApiKey: !!((m.get(SUPPORT_SETTING_KEYS.aiApiKey) ?? "").trim()),
    },
  };
}

/** Lưu cấu hình Góp ý & Chat AI. apiKey trống = giữ key đã lưu; nhập
 *  mới = mã hoá trước khi ghi. Bật Chat AI mà chưa có key (mới lẫn
 *  đã lưu) -> chặn. */
export async function savePuniSupportConfig(body: Record<string, unknown>): Promise<PuniSupportConfig> {
  const current = await getPuniSupportConfig();
  const feedbackChannelId = cleanText(body.feedbackChannelId, 32);
  if (feedbackChannelId && !/^\d{5,25}$/.test(feedbackChannelId)) {
    throw new Error("ID kênh feedback phải là chuỗi số Discord (5–25 chữ số).");
  }
  // Kênh BXH: client cũ không gửi field này -> giữ nguyên giá trị đã lưu.
  const leaderboardChannelId = body.leaderboardChannelId === undefined
    ? current.leaderboardChannelId
    : cleanText(body.leaderboardChannelId, 32);
  if (leaderboardChannelId && !/^\d{5,25}$/.test(leaderboardChannelId)) {
    throw new Error("ID kênh bảng xếp hạng phải là chuỗi số Discord (5–25 chữ số).");
  }
  const aiRaw = (body.aiChat ?? {}) as Record<string, unknown>;
  const aiEnabled = aiRaw.enabled === true;
  const aiModel = cleanText(aiRaw.model, 80);
  const aiPrompt = typeof aiRaw.systemPrompt === "string" ? aiRaw.systemPrompt.trim().slice(0, 4000) : "";
  const apiKeyInput = typeof aiRaw.apiKey === "string" ? aiRaw.apiKey.trim() : "";
  if (aiEnabled && !apiKeyInput && !current.aiChat.hasApiKey) {
    throw new Error("Bật Chat AI thì phải có API Key Gemini (nhập mới hoặc đã lưu).");
  }
  const apiKeyEnc = apiKeyInput ? encryptStockData(apiKeyInput) : null;
  await withTx(async (c) => {
    const upsert = async (key: string, value: string, isSecret = false) => {
      await c.query(
        `INSERT INTO "Setting" (key, value, "isSecret", "createdAt", "updatedAt") VALUES ($1,$2,$3,now(),now())
         ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, "isSecret"=EXCLUDED."isSecret", "updatedAt"=now()`,
        [key, value, isSecret],
      );
    };
    await upsert(SUPPORT_SETTING_KEYS.feedbackChannelId, feedbackChannelId);
    await upsert(SUPPORT_SETTING_KEYS.leaderboardChannelId, leaderboardChannelId);
    await upsert(SUPPORT_SETTING_KEYS.aiEnabled, aiEnabled ? "1" : "0");
    await upsert(SUPPORT_SETTING_KEYS.aiModel, aiModel);
    await upsert(SUPPORT_SETTING_KEYS.aiSystemPrompt, aiPrompt);
    if (apiKeyEnc !== null) await upsert(SUPPORT_SETTING_KEYS.aiApiKey, apiKeyEnc, true);
  });
  return getPuniSupportConfig();
}

/** Đọc 1 Setting thô trong DB của bot theo khoá (null nếu chưa có)
 *  — dùng cho các cấu hình mà BOT là bên thực thi duy nhất (vd
 *  `discord_stickies`: trang Sticky ở dash + Mini App admin ghi vào
 *  đây, bot đọc đúng khoá này; KHÔNG ghi vào Setting của web nữa). */
export async function getPuniRawSetting(key: string): Promise<string | null> {
  const p = getPuniPool();
  const r = await p.query(`SELECT value FROM "Setting" WHERE key = $1`, [key]);
  if (!r.rowCount) return null;
  return (r.rows[0] as { value: string }).value;
}

/** Ghi 1 Setting thô vào DB của bot (upsert theo khoá). */
export async function setPuniRawSetting(key: string, value: string): Promise<void> {
  const p = getPuniPool();
  await p.query(
    `INSERT INTO "Setting" (key, value, "isSecret", "createdAt", "updatedAt") VALUES ($1,$2,false,now(),now())
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, "updatedAt"=now()`,
    [key, value],
  );
}

/** Ghi BẢN GƯƠNG bậc rank vào Setting của bot (khoá rank_tiers):
 *  bot đăng BXH lên kênh Discord cần tên bậc theo chi tiêu mà
 *  không đọc được Setting web — mỗi lần admin lưu rank
 *  (discord_rank_tiers phía web) thì ghi gương JSON y hệt sang
 *  đây để bot tính bậc khớp app. */
export async function setPuniRankTiersMirror(tiersJson: string): Promise<void> {
  const p = getPuniPool();
  await p.query(
    `INSERT INTO "Setting" (key, value, "isSecret", "createdAt", "updatedAt") VALUES ('rank_tiers',$1,false,now(),now())
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, "updatedAt"=now()`,
    [tiersJson],
  );
}

// ---------- Ticket CỦA KHÁCH (màn "Ticket của tôi" — cửa web) ----------
// Tín bắt lỗi 2026-12-01 21:10: mục "Ticket của tôi" ở burger web
// từng mở nhầm màn "Bài viết và hướng dẫn". Màn đúng đọc thẳng
// record DiscordTicket THẬT của chính khách (bảng của bot — cùng
// nguồn trạng thái bảo hành dùng): số ticket, loại, trạng thái,
// thời gian mở/đóng + link kênh Discord khi kênh còn tồn tại.
// Chỉ ĐỌC — mở ticket mới vẫn qua panel Discord của shop.

export interface PuniUserTicket {
  id: string;
  number: number;
  category: string; // muahang | baohanh | hotro
  status: string; // OPEN | CLOSED
  topic: string | null;
  createdAt: string;
  closedAt: string | null;
  channelUrl: string | null;
}

export async function listPuniUserTickets(discordId: string): Promise<PuniUserTicket[]> {
  const p = getPuniPool();
  if (!(await puniTableExists(p, "DiscordTicket"))) return [];
  const r = await p.query(
    `SELECT id, number, category, status::text AS status, topic, "channelId", "createdAt", "closedAt"
     FROM "DiscordTicket"
     WHERE "guildId" = $1 AND "openerId" = $2
     ORDER BY "createdAt" DESC
     LIMIT 50`,
    [PUNI_HOME_GUILD_ID, discordId],
  );
  return (r.rows as Record<string, unknown>[]).map((t) => ({
    id: String(t.id),
    number: Number(t.number) || 0,
    category: String(t.category || "hotro"),
    status: String(t.status || "OPEN"),
    topic: t.topic ? String(t.topic) : null,
    createdAt: t.createdAt instanceof Date ? t.createdAt.toISOString() : String(t.createdAt),
    closedAt: t.closedAt ? (t.closedAt instanceof Date ? t.closedAt.toISOString() : String(t.closedAt)) : null,
    channelUrl: warrantyChannelUrl(t.channelId ? String(t.channelId) : null),
  }));
}

// ---------- Ticket BẢO HÀNH theo đơn (Tín lệnh 2026-11-30 18:43 EST) ----------
// Đơn ĐÃ GIAO trong /user có nút "Bảo hành": khách bấm -> web ghi
// 1 job WarrantyTicketJob PENDING (cùng khuôn FeedbackPostJob /
// RecruitmentInterviewJob) -> poller bot mở ticket loại Bảo hành
// qua lõi ticket đợt 4. Trạng thái hiển thị trong app SUY RA từ
// job + record DiscordTicket thật (lưu bền trong DB — mở lại app
// vẫn thấy đúng), KHÔNG lưu thêm cột trạng thái riêng:
//   open    — đơn có ticket bảo hành ĐANG MỞ (kèm link kênh);
//   opening — job đang chờ bot mở (hoặc record đã tạo, kênh chưa
//             gắn xong);
//   blocked — khách đang có ticket mở KHÁC (trần 1 ticket/người)
//             — kèm link kênh đó, không tạo thêm;
//   error   — job FAILED (bot đang tự thử lại theo backoff; khách
//             bấm lại = đặt job về PENDING chạy ngay);
//   none    — chưa có gì, hiện nút mở;
//   unavailable — đơn chưa giao (nút không hiện ở UI).
// Chống trùng phía web: request chạy trong transaction khoá dòng
// đơn (FOR UPDATE) — 2 lần bấm đồng thời chỉ sinh tối đa 1 job
// PENDING; phía bot còn 2 lớp nữa (job anh em + trần theo đơn).

export type PuniWarrantyStateName = "unavailable" | "none" | "opening" | "open" | "blocked" | "error";

export interface PuniWarrantyState {
  state: PuniWarrantyStateName;
  channelId: string | null;
  channelUrl: string | null;
}

async function requireWarrantyTables(p: ReturnType<typeof getPuniPool>): Promise<void> {
  if (!(await puniTableExists(p, "WarrantyTicketJob"))) {
    throw new Error("Hệ bảo hành chưa sẵn sàng phía bot (thiếu bảng WarrantyTicketJob) — thử lại sau ít phút.");
  }
}

function warrantyChannelUrl(channelId: string | null): string | null {
  return channelId ? `https://discord.com/channels/${PUNI_HOME_GUILD_ID}/${channelId}` : null;
}

type WarrantyQuerier = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
};

/** Suy trạng thái bảo hành của 1 đơn từ job + ticket thật. Dùng
 *  chung cho cả đường đọc (pool) lẫn đường ghi (transaction). */
async function derivePuniWarrantyState(
  q: WarrantyQuerier,
  orderId: string,
  discordId: string,
  orderStatus: string,
): Promise<PuniWarrantyState> {
  if (!(PUNI_FEEDBACK_STATUSES as readonly string[]).includes(orderStatus)) {
    return { state: "unavailable", channelId: null, channelUrl: null };
  }
  const jobs = await q.query(
    `SELECT j.status AS "jobStatus", t.status::text AS "ticketStatus", t."channelId" AS "ticketChannelId"
     FROM "WarrantyTicketJob" j
     LEFT JOIN "DiscordTicket" t ON t.id = j."ticketId"
     WHERE j."orderId" = $1 ORDER BY j."createdAt" DESC`,
    [orderId],
  );
  const rows = jobs.rows as { jobStatus: string; ticketStatus: string | null; ticketChannelId: string | null }[];
  for (const r of rows) {
    if (r.ticketStatus === "OPEN" && r.ticketChannelId) {
      return { state: "open", channelId: r.ticketChannelId, channelUrl: warrantyChannelUrl(r.ticketChannelId) };
    }
  }
  for (const r of rows) {
    if (r.ticketStatus === "OPEN") {
      return { state: "opening", channelId: null, channelUrl: null };
    }
  }
  const latest = rows[0];
  if (latest?.jobStatus === "PENDING") return { state: "opening", channelId: null, channelUrl: null };
  if (latest?.jobStatus === "FAILED") return { state: "error", channelId: null, channelUrl: null };
  const open = await q.query(
    `SELECT "channelId" FROM "DiscordTicket"
     WHERE "guildId" = $1 AND "openerId" = $2 AND status::text = 'OPEN'
     ORDER BY "createdAt" ASC LIMIT 1`,
    [PUNI_HOME_GUILD_ID, discordId],
  );
  if (open.rowCount) {
    const cid = (open.rows[0].channelId as string | null) ?? null;
    return { state: "blocked", channelId: cid, channelUrl: warrantyChannelUrl(cid) };
  }
  return { state: "none", channelId: null, channelUrl: null };
}

/** Trạng thái bảo hành của 1 đơn của CHÍNH khách (đọc cho /user).
 *  Đơn không thuộc khách / không tồn tại -> null (route trả 404
 *  như nhau, không lộ việc đơn có tồn tại hay không). */
export async function getPuniWarrantyState(discordId: string, code: string): Promise<PuniWarrantyState | null> {
  const p = getPuniPool();
  await requireWarrantyTables(p);
  const o = await p.query(
    `SELECT id, status::text AS status FROM "Order" WHERE code = $1 AND "userId" = $2`,
    [code, discordId],
  );
  if (!o.rowCount) return null;
  const order = o.rows[0] as { id: string; status: string };
  return derivePuniWarrantyState(p as unknown as WarrantyQuerier, order.id, discordId, order.status);
}

/** Khách bấm nút Bảo hành: ghi job cho bot mở ticket (hoặc trả
 *  đúng trạng thái hiện có — bấm lại khi đang mở/đang mở dở/bị
 *  chặn KHÔNG sinh job mới). Đơn của người khác -> lỗi "Không
 *  tìm thấy đơn." (route dịch thành 404 như mặt chi tiết đơn). */
export async function requestPuniWarranty(discordId: string, code: string): Promise<PuniWarrantyState> {
  const p = getPuniPool();
  await requireWarrantyTables(p);
  return withTx(async (c) => {
    const o = await c.query(
      `SELECT id, status::text AS status FROM "Order" WHERE code = $1 AND "userId" = $2 FOR UPDATE`,
      [code, discordId],
    );
    if (!o.rowCount) throw new Error("Không tìm thấy đơn.");
    const order = o.rows[0] as { id: string; status: string };
    if (!(PUNI_FEEDBACK_STATUSES as readonly string[]).includes(order.status)) {
      throw new Error("Chỉ đơn đã giao mới mở được ticket bảo hành.");
    }
    const state = await derivePuniWarrantyState(c as unknown as WarrantyQuerier, order.id, discordId, order.status);
    if (state.state === "open" || state.state === "opening" || state.state === "blocked") return state;
    if (state.state === "error") {
      // Job FAILED đang nằm chờ backoff — khách bấm lại thì cho
      // chạy lại ngay thay vì chờ hết backoff.
      await c.query(
        `UPDATE "WarrantyTicketJob"
         SET status = 'PENDING', "nextRetryAt" = now(), "lastError" = NULL, "updatedAt" = now()
         WHERE id = (SELECT id FROM "WarrantyTicketJob" WHERE "orderId" = $1 ORDER BY "createdAt" DESC LIMIT 1)`,
        [order.id],
      );
      return { state: "opening", channelId: null, channelUrl: null };
    }
    await c.query(
      `INSERT INTO "WarrantyTicketJob" (id, "orderId", "guildId", "discordId", status, attempts, "nextRetryAt", "createdAt", "updatedAt")
       VALUES ($1,$2,$3,$4,'PENDING',0,now(),now(),now())`,
      [newId(), order.id, PUNI_HOME_GUILD_ID, discordId],
    );
    return { state: "opening", channelId: null, channelUrl: null };
  });
}

// ---------- APP NHÂN VIÊN (staff — Tín lệnh 2026-11-30 18:52 EST) ----------
// 3 bảng StaffShift / StaffRating / StaffOrderJob do PHÍA BOT định
// nghĩa trong Prisma schema của repo puni-Store và tạo bằng db push
// phía bot — web KHÔNG tự tạo bảng. Mọi hàm đọc ở đây chịu được
// bảng CHƯA tồn tại (trả rỗng/null sạch) để web deploy trước bot
// vẫn chạy; hàm GHI (ca, job tạo đơn) thiếu bảng thì báo lỗi rõ.
// StaffOrderJob là cầu nối tạo đơn: web chỉ INSERT job PENDING,
// poller bot nhặt job, tạo đơn bằng lõi /taodon rồi ghi orderId /
// orderCode / dmSent hoặc FAILED + lastError về job.

/** Giới hạn số lượng 1 đơn staff tạo — KHỚP MAX_QTY của /taodon
 *  phía bot (shop-commands MAX_QTY = shop.ts MAX_QTY_PER_ORDER = 10). */
export const PUNI_STAFF_ORDER_MAX_QTY = 10;

async function staffTableExists(name: string): Promise<boolean> {
  return puniTableExists(getPuniPool(), name);
}

// ----- Danh sách đơn cho staff (lọc + tìm + phân trang) -----

export type PuniStaffOrderQuery = { q?: string; status?: string | null; page?: number; pageSize?: number };

/** Danh sách đơn cho MẶT STAFF: bám listPuniOrders nhưng có lọc
 *  trạng thái (qua puniOrderStatusFilter — nhận cả nhóm lẫn tên
 *  trạng thái gốc), tìm theo mã đơn / username / userId, và phân
 *  trang kèm tổng số. */
export async function listPuniOrdersForStaff(opts: PuniStaffOrderQuery = {}): Promise<{ orders: PuniOrderRow[]; total: number; page: number; pageSize: number }> {
  const p = getPuniPool();
  const pageSize = Math.min(Math.max(Math.floor(opts.pageSize ?? 20) || 20, 1), 100);
  const page = Math.min(Math.max(Math.floor(opts.page ?? 1) || 1, 1), 100_000);
  const where: string[] = [];
  const params: unknown[] = [];
  const statuses = puniOrderStatusFilter(opts.status);
  if (statuses) {
    params.push(statuses);
    where.push(`o.status::text = ANY($${params.length})`);
  }
  const q = String(opts.q || "").trim().slice(0, 60);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    params.push(like);
    const n = params.length;
    where.push(`(o.code ILIKE $${n} ESCAPE '\\' OR u.username ILIKE $${n} ESCAPE '\\' OR o."userId" ILIKE $${n} ESCAPE '\\')`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [rows, count] = await Promise.all([
    p.query(
      `SELECT o.code, o.status, o."totalVnd"::text AS "totalVnd", o."discountVnd"::text AS "discountVnd", o."createdAt", o."userId", u.username,
              COALESCE(string_agg(i."productName" || ' ×' || i.quantity, ', '), '') AS "itemSummary",
              (o."infoCompletedAt" IS NULL AND o.status IN ('PAID', 'DELIVERED', 'COMPLETED')
               AND EXISTS (SELECT 1 FROM "OrderItem" i2 JOIN "Variant" v2 ON v2.id = i2."variantId" WHERE i2."orderId" = o.id AND v2."customFields" IS NOT NULL)) AS "awaitingInfo"
       FROM "Order" o JOIN "DiscordUser" u ON u.id = o."userId"
       LEFT JOIN "OrderItem" i ON i."orderId" = o.id
       ${whereSql}
       GROUP BY o.id, u.username ORDER BY o."createdAt" DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    ),
    p.query(`SELECT COUNT(*)::int AS total FROM "Order" o JOIN "DiscordUser" u ON u.id = o."userId" ${whereSql}`, params),
  ]);
  return { orders: rows.rows as PuniOrderRow[], total: count.rows[0]?.total ?? 0, page, pageSize };
}

// ----- Lịch sử thanh toán có lọc thời gian (chỉ đọc) -----

/** Bản có lọc khoảng ngày của listPuniPaymentHistory: from/to là
 *  ISO date/datetime; lọc trên paidAt. Giá trị ngày không hợp lệ
 *  -> bỏ qua phía đó (route đã validate trước khi gọi). */
export async function listPuniPaymentHistoryRange(opts: { from?: string | null; to?: string | null; limit?: number } = {}): Promise<PuniPaymentRow[]> {
  const p = getPuniPool();
  const where: string[] = [`o."paidAt" IS NOT NULL`];
  const params: unknown[] = [];
  const from = opts.from ? new Date(opts.from) : null;
  if (from && !Number.isNaN(from.getTime())) {
    params.push(from.toISOString());
    where.push(`o."paidAt" >= $${params.length}`);
  }
  const to = opts.to ? new Date(opts.to) : null;
  if (to && !Number.isNaN(to.getTime())) {
    params.push(to.toISOString());
    where.push(`o."paidAt" <= $${params.length}`);
  }
  const limit = Math.min(Math.max(Math.floor(opts.limit ?? 100) || 100, 1), 200);
  params.push(limit);
  const r = await p.query(
    `SELECT o.code, o.status, o."totalVnd"::text AS "totalVnd", o."paidAt", o."paymentRef",
            o."createdAt", o."userId", u.username
     FROM "Order" o JOIN "DiscordUser" u ON u.id = o."userId"
     WHERE ${where.join(" AND ")}
     ORDER BY o."paidAt" DESC LIMIT $${params.length}`,
    params,
  );
  return r.rows as PuniPaymentRow[];
}

// ----- Huỷ đơn bởi staff (bản SQL của cancelPendingOrder) -----

/**
 * Staff huỷ 1 đơn CHƯA thanh toán — 1 transaction bám ĐÚNG
 * semantics phía bot:
 *  - shop.ts cancelPendingOrder: CAS chỉ AWAITING_PAYMENT ->
 *    CANCELED; StockItem RESERVED của đơn -> AVAILABLE +
 *    orderId=null; coupon.ts releaseCouponForOrder: redemption
 *    RESERVED -> RELEASED và (khi có redemption được thả)
 *    Order.discountVnd = 0.
 * Trạng thái khác AWAITING_PAYMENT -> lỗi rõ (không đổi gì).
 */
async function cancelPuniOrderInternal(code: string, actorDiscordId: string, ownerDiscordId: string | null): Promise<{ code: string; status: string }> {
  const clean = (code || "").trim().toUpperCase();
  if (!/^PUNI\d{6,}$/.test(clean)) throw new Error("Mã đơn không hợp lệ.");
  return withTx(async (c) => {
    const r = ownerDiscordId
      ? await c.query(`SELECT id, status::text AS status FROM "Order" WHERE code = $1 AND "userId" = $2 FOR UPDATE`, [clean, ownerDiscordId])
      : await c.query(`SELECT id, status::text AS status FROM "Order" WHERE code = $1 FOR UPDATE`, [clean]);
    if (!r.rowCount) throw new Error("Không tìm thấy đơn.");
    const order = r.rows[0] as { id: string; status: string };
    // CAS: chỉ huỷ được đơn đang chờ thanh toán.
    const cas = await c.query(
      `UPDATE "Order" SET status = 'CANCELED', "updatedAt" = now() WHERE id = $1 AND status = 'AWAITING_PAYMENT'`,
      [order.id],
    );
    if (!cas.rowCount) {
      throw new Error(`Đơn đang ở trạng thái ${order.status} — chỉ huỷ được đơn đang chờ thanh toán (AWAITING_PAYMENT).`);
    }
    await c.query(
      `UPDATE "StockItem" SET status = 'AVAILABLE', "orderId" = NULL, "updatedAt" = now() WHERE "orderId" = $1 AND status = 'RESERVED'`,
      [order.id],
    );
    // Coupon: thả redemption RESERVED; có thả mới đưa discountVnd về 0
    // (khớp releaseCouponForOrder phía bot).
    const rel = await c.query(
      `UPDATE "CouponRedemption" SET status = 'RELEASED', "updatedAt" = now() WHERE "orderId" = $1 AND status = 'RESERVED'`,
      [order.id],
    ).catch(() => ({ rowCount: 0 }));
    if (rel.rowCount) {
      await c.query(`UPDATE "Order" SET "discountVnd" = 0, "updatedAt" = now() WHERE id = $1`, [order.id]);
    }
    return { code: clean, status: "CANCELED" };
  });
}

/** Staff huỷ đơn (mặt admin) — wrapper của lõi huỷ chung, tra
 *  đơn theo mã đơn một mình (staff đã qua cổng admin ở route). */
export async function cancelPuniOrderByStaff(code: string, staffDiscordId: string): Promise<{ code: string; status: string }> {
  return cancelPuniOrderInternal(code, staffDiscordId, null);
}

/**
 * Khách TỰ huỷ đơn của CHÍNH MÌNH (Đợt A mục 4 — self-service
 * trong /user): CÙNG lõi transaction với đường staff ở trên (CAS
 * AWAITING_PAYMENT -> CANCELED + nhả StockItem RESERVED + thả
 * coupon + hoàn slot/lượt Stock Sale), chỉ khác ĐIỀU KIỆN KHOÁ
 * CHỦ ĐƠN nằm ngay trong truy vấn khoá dòng: đơn của người khác
 * (hoặc không tồn tại) -> "Không tìm thấy đơn." y hệt nhau
 * (route dịch thành 404, không lộ việc đơn có tồn tại). Fail-
 * closed: trạng thái khác AWAITING_PAYMENT -> lỗi, không đổi gì.
 */
export async function cancelPuniOrderBySelf(discordId: string, code: string): Promise<{ code: string; status: string }> {
  return cancelPuniOrderInternal(code, discordId, discordId);
}

// ----- Ca làm (StaffShift) -----

export type PuniStaffShift = {
  id: string; staffDiscordId: string; staffName: string;
  onAt: string; offAt: string | null; createdAt: string; updatedAt: string;
};

function mapShiftRow(r: Record<string, unknown>): PuniStaffShift {
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
  return {
    id: String(r.id), staffDiscordId: String(r.staffDiscordId), staffName: String(r.staffName ?? ""),
    onAt: iso(r.onAt) ?? "", offAt: iso(r.offAt), createdAt: iso(r.createdAt) ?? "", updatedAt: iso(r.updatedAt) ?? "",
  };
}

/** Ca đang mở + các ca gần nhất của CHÍNH 1 staff. Bảng chưa có
 *  (phía bot chưa db push) -> ca mở null + lịch sử rỗng. */
export async function getPuniStaffShifts(staffDiscordId: string, recentLimit = 10): Promise<{ open: PuniStaffShift | null; recent: PuniStaffShift[] }> {
  if (!(await staffTableExists("StaffShift"))) return { open: null, recent: [] };
  const p = getPuniPool();
  const r = await p.query(
    `SELECT id, "staffDiscordId", "staffName", "onAt", "offAt", "createdAt", "updatedAt"
     FROM "StaffShift" WHERE "staffDiscordId" = $1 ORDER BY "onAt" DESC LIMIT $2`,
    [staffDiscordId, Math.min(Math.max(recentLimit + 1, 1), 50)],
  );
  const rows = (r.rows as Record<string, unknown>[]).map(mapShiftRow);
  const open = rows.find((x) => x.offAt === null) ?? null;
  return { open, recent: rows.slice(0, recentLimit) };
}

/** Bật ca: đang có ca mở thì trả ca đó (idempotent — không bao giờ
 *  tạo 2 ca mở cho cùng 1 staff); chưa có thì INSERT 1 dòng. */
export async function startPuniStaffShift(staffDiscordId: string, staffName: string): Promise<PuniStaffShift> {
  if (!(await staffTableExists("StaffShift"))) {
    throw new Error("Hệ ca làm chưa sẵn sàng phía bot (thiếu bảng StaffShift) — thử lại sau ít phút.");
  }
  return withTx(async (c) => {
    // Khoá theo staff bằng advisory lock của transaction để 2 lần
    // bấm đồng thời không sinh 2 ca mở.
    await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`staff-shift:${staffDiscordId}`]);
    const open = await c.query(
      `SELECT id, "staffDiscordId", "staffName", "onAt", "offAt", "createdAt", "updatedAt"
       FROM "StaffShift" WHERE "staffDiscordId" = $1 AND "offAt" IS NULL ORDER BY "onAt" DESC LIMIT 1`,
      [staffDiscordId],
    );
    if (open.rowCount) return mapShiftRow(open.rows[0] as Record<string, unknown>);
    const id = newId();
    const ins = await c.query(
      `INSERT INTO "StaffShift" (id, "staffDiscordId", "staffName", "onAt", "offAt", "createdAt", "updatedAt")
       VALUES ($1,$2,$3,now(),NULL,now(),now()) RETURNING id, "staffDiscordId", "staffName", "onAt", "offAt", "createdAt", "updatedAt"`,
      [id, staffDiscordId, staffName],
    );
    return mapShiftRow(ins.rows[0] as Record<string, unknown>);
  });
}

/** Tắt ca: đóng ca đang mở của chính staff; không có ca mở -> lỗi rõ. */
export async function endPuniStaffShift(staffDiscordId: string): Promise<PuniStaffShift> {
  if (!(await staffTableExists("StaffShift"))) {
    throw new Error("Hệ ca làm chưa sẵn sàng phía bot (thiếu bảng StaffShift) — thử lại sau ít phút.");
  }
  return withTx(async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`staff-shift:${staffDiscordId}`]);
    const upd = await c.query(
      `UPDATE "StaffShift" SET "offAt" = now(), "updatedAt" = now()
       WHERE id = (SELECT id FROM "StaffShift" WHERE "staffDiscordId" = $1 AND "offAt" IS NULL ORDER BY "onAt" DESC LIMIT 1)
       RETURNING id, "staffDiscordId", "staffName", "onAt", "offAt", "createdAt", "updatedAt"`,
      [staffDiscordId],
    );
    if (!upd.rowCount) throw new Error("Bạn chưa bật ca — không có ca đang mở để tắt.");
    return mapShiftRow(upd.rows[0] as Record<string, unknown>);
  });
}

/** Cho khối admin "Đang trong ca": staff đang có ca mở + ca gần
 *  nhất toàn hệ. Bảng chưa có -> 2 danh sách rỗng. */
export async function listPuniStaffShiftsOverview(recentLimit = 20): Promise<{ onShift: PuniStaffShift[]; recent: PuniStaffShift[] }> {
  if (!(await staffTableExists("StaffShift"))) return { onShift: [], recent: [] };
  const p = getPuniPool();
  const [on, recent] = await Promise.all([
    p.query(`SELECT id, "staffDiscordId", "staffName", "onAt", "offAt", "createdAt", "updatedAt" FROM "StaffShift" WHERE "offAt" IS NULL ORDER BY "onAt" ASC`),
    p.query(
      `SELECT id, "staffDiscordId", "staffName", "onAt", "offAt", "createdAt", "updatedAt" FROM "StaffShift" ORDER BY "onAt" DESC LIMIT $1`,
      [Math.min(Math.max(recentLimit, 1), 50)],
    ),
  ]);
  return {
    onShift: (on.rows as Record<string, unknown>[]).map(mapShiftRow),
    recent: (recent.rows as Record<string, unknown>[]).map(mapShiftRow),
  };
}

// ----- Đánh giá của staff (StaffRating — TUYỆT ĐỐI ẩn người đánh giá) -----

export type PuniStaffRatings = {
  average: number | null; count: number;
  rows: { stars: number; comment: string | null; createdAt: string }[];
};

/** Đánh giá của CHÍNH staff: câu SQL CHỈ select stars / comment /
 *  createdAt của các dòng thuộc staff đó — không select raterHash
 *  hay bất kỳ cột nào về người gửi ở bất kỳ tầng nào. Bảng chưa có
 *  -> 0 đánh giá. */
export async function getPuniStaffRatings(staffDiscordId: string, limit = 50): Promise<PuniStaffRatings> {
  if (!(await staffTableExists("StaffRating"))) return { average: null, count: 0, rows: [] };
  const p = getPuniPool();
  const r = await p.query(
    `SELECT stars, comment, "createdAt" FROM "StaffRating"
     WHERE "staffDiscordId" = $1 ORDER BY "createdAt" DESC LIMIT $2`,
    [staffDiscordId, Math.min(Math.max(limit, 1), 100)],
  );
  const rows = (r.rows as Record<string, unknown>[]).map((x) => ({
    stars: Number(x.stars ?? 0),
    comment: x.comment == null ? null : String(x.comment),
    createdAt: x.createdAt instanceof Date ? x.createdAt.toISOString() : String(x.createdAt ?? ""),
  }));
  const count = rows.length;
  const average = count ? Math.round((rows.reduce((a, b) => a + b.stars, 0) / count) * 10) / 10 : null;
  return { average, count, rows };
}

// ----- Job tạo đơn cho staff (StaffOrderJob) -----

export type PuniStaffOrderJob = {
  id: string; status: string; orderId: string | null; orderCode: string | null;
  dmSent: boolean; noticeVia: string | null; lastError: string | null; createdAt: string; updatedAt: string;
};

function mapJobRow(r: Record<string, unknown>): PuniStaffOrderJob {
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? "" : String(v));
  return {
    id: String(r.id), status: String(r.status ?? "PENDING"),
    orderId: r.orderId == null ? null : String(r.orderId),
    orderCode: r.orderCode == null ? null : String(r.orderCode),
    dmSent: r.dmSent === true,
    noticeVia: r.noticeVia == null ? null : String(r.noticeVia),
    lastError: r.lastError == null ? null : String(r.lastError),
    createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
  };
}

/** Validate + INSERT 1 job tạo đơn PENDING cho poller bot. Validate
 *  ở đây là lớp web: ID khách đúng định dạng Discord, quantity
 *  1..PUNI_STAFF_ORDER_MAX_QTY (khớp /taodon), coupon (nếu có) phải
 *  qua normalizePuniCouponCode — sai định dạng từ chối NGAY, không
 *  ghi job. Tính hợp lệ nghiệp vụ của gói/mã do lõi bot chốt khi
 *  chạy job (kết quả về qua status/lastError của job). */
export async function createPuniStaffOrderJob(input: {
  staffDiscordId: string; staffName: string;
  customerDiscordId: unknown; variantId: unknown; quantity: unknown; couponCode?: unknown;
  /** Sản phẩm staff đã chọn ở form (Tín lệnh 2026-11-30 19:53):
   *  khi có gửi kèm, server kiểm gói phải thuộc ĐÚNG sản phẩm đó —
   *  không tin client (client khoá ô gói theo sản phẩm chỉ là UX). */
  productId?: unknown;
}): Promise<{ jobId: string }> {
  if (!(await staffTableExists("StaffOrderJob"))) {
    throw new Error("Hệ tạo đơn cho nhân viên chưa sẵn sàng phía bot (thiếu bảng StaffOrderJob) — thử lại sau ít phút.");
  }
  const customerDiscordId = typeof input.customerDiscordId === "string" ? input.customerDiscordId.trim() : "";
  if (!/^\d{5,25}$/.test(customerDiscordId)) throw new Error("Discord ID của khách không đúng định dạng (5–25 chữ số).");
  const variantId = typeof input.variantId === "string" ? input.variantId.trim().slice(0, 40) : "";
  if (!variantId) throw new Error("Chưa chọn gói sản phẩm.");
  const qtyRaw = typeof input.quantity === "number" ? input.quantity : parseInt(String(input.quantity ?? ""), 10);
  if (!Number.isSafeInteger(qtyRaw) || qtyRaw < 1 || qtyRaw > PUNI_STAFF_ORDER_MAX_QTY) {
    throw new Error(`Số lượng phải từ 1 đến ${PUNI_STAFF_ORDER_MAX_QTY}.`);
  }
  let couponCode: string | null = null;
  if (input.couponCode !== undefined && input.couponCode !== null && String(input.couponCode).trim() !== "") {
    couponCode = normalizePuniCouponCode(input.couponCode);
    if (!couponCode) throw new Error("Mã giảm giá không đúng định dạng (3–32 ký tự chữ/số, viết hoa không dấu).");
  }
  const p = getPuniPool();
  const v = await p.query(`SELECT id, "productId" FROM "Variant" WHERE id = $1`, [variantId]);
  if (!v.rowCount) throw new Error("Gói sản phẩm không tồn tại.");
  const productId = typeof input.productId === "string" ? input.productId.trim().slice(0, 40) : "";
  if (productId && String(v.rows[0].productId) !== productId) {
    throw new Error("Gói không thuộc sản phẩm đã chọn — chọn lại gói thuộc đúng sản phẩm.");
  }
  const id = newId();
  await p.query(
    `INSERT INTO "StaffOrderJob" (id, "staffDiscordId", "staffName", "customerDiscordId", "variantId", quantity, "couponCode",
        status, "orderId", "orderCode", "dmSent", "lastError", attempts, "nextRetryAt", "createdAt", "updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING',NULL,NULL,false,NULL,0,now(),now(),now())`,
    [id, input.staffDiscordId, input.staffName, customerDiscordId, variantId, qtyRaw, couponCode],
  );
  return { jobId: id };
}

/** Trạng thái 1 job — CHỈ job của chính staff mang phiên (job của
 *  người khác -> null, route trả 404 như không tồn tại). */
let staffJobNoticeViaCol: boolean | null = null;
/** Cột noticeVia của StaffOrderJob (đợt hướng dẫn thanh toán vào
 *  ticket 2026-12-04): DB phía bot chưa db push cột này thì đọc
 *  job theo bộ cột cũ, không để trang staff chết vì lệch thứ tự
 *  deploy (kiểm 1 lần rồi cache trong tiến trình). */
async function staffJobHasNoticeVia(p: ReturnType<typeof getPuniPool>): Promise<boolean> {
  if (staffJobNoticeViaCol !== null) return staffJobNoticeViaCol;
  const r = await p.query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'StaffOrderJob' AND column_name = 'noticeVia'`,
  );
  staffJobNoticeViaCol = (r.rowCount ?? 0) > 0;
  return staffJobNoticeViaCol;
}

export async function getPuniStaffOrderJob(staffDiscordId: string, jobId: string): Promise<PuniStaffOrderJob | null> {
  if (!(await staffTableExists("StaffOrderJob"))) return null;
  const p = getPuniPool();
  const cols = (await staffJobHasNoticeVia(p).catch(() => false))
    ? `id, status, "orderId", "orderCode", "dmSent", "noticeVia", "lastError", "createdAt", "updatedAt"`
    : `id, status, "orderId", "orderCode", "dmSent", "lastError", "createdAt", "updatedAt"`;
  const r = await p.query(
    `SELECT ${cols}
     FROM "StaffOrderJob" WHERE id = $1 AND "staffDiscordId" = $2`,
    [String(jobId || "").slice(0, 40), staffDiscordId],
  );
  return r.rowCount ? mapJobRow(r.rows[0] as Record<string, unknown>) : null;
}

// ----- Hàng đợi hướng dẫn thanh toán vào ticket (PaymentNoticeJob) -----
// Tín lệnh 2026-12-04 10:04: đơn staff/admin tạo xong (Premium/
// Trang trí ở createActivityOrder/createActivityDecorOrder, Boost
// ở createActivityBoostOrder) -> ghi 1 job vào DB bot; poller của
// BOT TICKET đăng hướng dẫn thanh toán (mã đơn + tổng tiền + nút
// mở trang checkout của đơn) vào ticket MUA HÀNG đang mở của
// khách, không có ticket thì DM. Bảng do schema Prisma repo
// puni-Store khai (nguồn sự thật); phía web TỰ TẠO nếu thiếu bằng
// DDL IF NOT EXISTS đúng cùng định nghĩa như các bảng Support.
// (kind, orderCode) UNIQUE = mỗi đơn đúng 1 job — ghi trùng bị
// ON CONFLICT bỏ qua. Hàm này FAIL-SOFT: lỗi ghi job chỉ trả
// false, KHÔNG bao giờ làm hỏng đường tạo đơn chính.

const PAYMENT_NOTICE_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "PaymentNoticeJob" (
     id TEXT PRIMARY KEY, kind TEXT NOT NULL, "orderCode" TEXT NOT NULL,
     "customerDiscordId" TEXT NOT NULL, payload TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'PENDING', attempts INTEGER NOT NULL DEFAULT 0,
     "deliveredVia" TEXT, "channelId" TEXT, "messageId" TEXT, "lastError" TEXT,
     "nextRetryAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PaymentNoticeJob_kind_orderCode_key" ON "PaymentNoticeJob"(kind, "orderCode")`,
  `CREATE INDEX IF NOT EXISTS "PaymentNoticeJob_status_nextRetryAt_idx" ON "PaymentNoticeJob"(status, "nextRetryAt")`,
];

let paymentNoticeTableReady = false;
export async function ensurePuniPaymentNoticeTable(): Promise<void> {
  if (paymentNoticeTableReady) return;
  const p = getPuniPool();
  for (const sql of PAYMENT_NOTICE_DDL) await p.query(sql);
  paymentNoticeTableReady = true;
}

export async function createPuniPaymentNoticeJob(input: {
  kind: "PREMIUM" | "BOOST";
  orderCode: string;
  customerDiscordId: string;
  payload: Record<string, unknown>;
}): Promise<boolean> {
  try {
    if (!input.orderCode || !/^\d{5,25}$/.test(input.customerDiscordId)) return false;
    await ensurePuniPaymentNoticeTable();
    const p = getPuniPool();
    await p.query(
      `INSERT INTO "PaymentNoticeJob" (id, kind, "orderCode", "customerDiscordId", payload, status, attempts, "createdAt", "updatedAt")
       VALUES ($1,$2,$3,$4,$5,'PENDING',0,now(),now())
       ON CONFLICT (kind, "orderCode") DO NOTHING`,
      [newId(), input.kind, input.orderCode, input.customerDiscordId, JSON.stringify(input.payload)],
    );
    return true;
  } catch (e) {
    console.error("[payment-notice] ghi job hướng dẫn thanh toán lỗi", input.orderCode, String((e as Error)?.message || e));
    return false;
  }
}

// ----- Hàng đợi ĐĂNG GIÁ LÊN KÊNH DISCORD (PricePostJob) -----
// Tín lệnh 2026-12-04 11:04 (+ chỉnh 11:08 — tin Components V2):
// chủ shop ở /tinklh bấm "Đăng Discord" cho 1 sản phẩm (Premium
// catalog bot / Premium web / Boost / bộ Decor) -> chọn kênh ->
// trang dash kiểm quyền bot ở kênh đó (REST) rồi ghi 1 job vào DB
// bot; poller của BOT BÁN HÀNG đăng tin COMPONENTS V2 (container
// + nút link "Mua hàng" về kênh panel ticket) vào kênh đã chọn.
// Bảng do schema Prisma repo puni-Store khai (nguồn sự thật); phía
// web TỰ TẠO nếu thiếu bằng DDL IF NOT EXISTS đúng cùng định
// nghĩa như PaymentNoticeJob. Khác PaymentNoticeJob: hàm ghi ở
// đây NÉM LỖI (không fail-soft) vì admin đang đứng chờ kết quả
// tại chỗ trên giao diện — nuốt lỗi là admin tưởng đã đăng.

const PRICE_POST_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "PricePostJob" (
     id TEXT PRIMARY KEY, kind TEXT NOT NULL, "productRef" TEXT NOT NULL,
     "channelId" TEXT NOT NULL, payload TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'PENDING', attempts INTEGER NOT NULL DEFAULT 0,
     "lastError" TEXT, "messageId" TEXT,
     "nextRetryAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE INDEX IF NOT EXISTS "PricePostJob_status_nextRetryAt_idx" ON "PricePostJob"(status, "nextRetryAt")`,
  `CREATE INDEX IF NOT EXISTS "PricePostJob_kind_productRef_channelId_createdAt_idx" ON "PricePostJob"(kind, "productRef", "channelId", "createdAt")`,
];

let pricePostTableReady = false;
export async function ensurePuniPricePostTable(): Promise<void> {
  if (pricePostTableReady) return;
  const p = getPuniPool();
  for (const sql of PRICE_POST_DDL) await p.query(sql);
  pricePostTableReady = true;
}

export type PuniPricePostJob = {
  id: string;
  kind: string;
  productRef: string;
  channelId: string;
  status: string;
  attempts: number;
  lastError: string | null;
  messageId: string | null;
  createdAt: string;
};

function mapPricePostRow(r: Record<string, unknown>): PuniPricePostJob {
  return {
    id: String(r.id),
    kind: String(r.kind),
    productRef: String(r.productRef),
    channelId: String(r.channelId),
    status: String(r.status),
    attempts: Number(r.attempts) || 0,
    lastError: typeof r.lastError === "string" ? r.lastError : null,
    messageId: typeof r.messageId === "string" ? r.messageId : null,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
  };
}

/** Job CHẶN đăng trùng: 1 job PENDING cùng (kind, productRef,
 *  channelId) đang chờ bot đăng, hoặc 1 job DONE trong vòng
 *  `doneWindowMs` gần nhất — admin bấm 2 lần liên tiếp không tạo
 *  2 tin giống nhau trong kênh. */
export async function findBlockingPuniPricePostJob(input: {
  kind: string;
  productRef: string;
  channelId: string;
  doneWindowMs?: number;
}): Promise<PuniPricePostJob | null> {
  await ensurePuniPricePostTable();
  const p = getPuniPool();
  const doneSince = new Date(Date.now() - (input.doneWindowMs ?? 3 * 60_000));
  const r = await p.query(
    `SELECT id, kind, "productRef", "channelId", status, attempts, "lastError", "messageId", "createdAt"
     FROM "PricePostJob"
     WHERE kind = $1 AND "productRef" = $2 AND "channelId" = $3
       AND (status = 'PENDING' OR (status = 'DONE' AND "createdAt" >= $4))
     ORDER BY "createdAt" DESC LIMIT 1`,
    [input.kind, input.productRef, input.channelId, doneSince],
  );
  return r.rows[0] ? mapPricePostRow(r.rows[0] as Record<string, unknown>) : null;
}

export async function createPuniPricePostJob(input: {
  kind: string;
  productRef: string;
  channelId: string;
  payload: Record<string, unknown>;
}): Promise<{ id: string }> {
  if (!/^\d{5,25}$/.test(input.channelId)) throw new Error("Kênh đích không hợp lệ.");
  await ensurePuniPricePostTable();
  const p = getPuniPool();
  const id = newId();
  await p.query(
    `INSERT INTO "PricePostJob" (id, kind, "productRef", "channelId", payload, status, attempts, "createdAt", "updatedAt")
     VALUES ($1,$2,$3,$4,$5,'PENDING',0,now(),now())`,
    [id, input.kind, input.productRef, input.channelId, JSON.stringify(input.payload)],
  );
  return { id };
}

export async function getPuniPricePostJob(id: string): Promise<PuniPricePostJob | null> {
  await ensurePuniPricePostTable();
  const p = getPuniPool();
  const r = await p.query(
    `SELECT id, kind, "productRef", "channelId", status, attempts, "lastError", "messageId", "createdAt"
     FROM "PricePostJob" WHERE id = $1`,
    [id],
  );
  return r.rows[0] ? mapPricePostRow(r.rows[0] as Record<string, unknown>) : null;
}

// =====================================================================
/* ĐỢT B — NỘI DUNG HỖ TRỢ (Tín lệnh 2026-11-30 19:04 EST): 6 mục
 * khách xem trong app /user (Menu mở rộng), admin soạn trong Mini
 * App admin (tab "Hỗ trợ"):
 *  5. FAQ Center — nhóm + câu hỏi, khách TÌM KIẾM PHÍA CLIENT trên
 *     danh sách đã tải (nêu rõ: lọc client-side trong support-user).
 *  6. Knowledge Base — bài hướng dẫn rich text theo chuyên mục.
 *  7. Product Guide — hướng dẫn gắn TỪNG SẢN PHẨM: 1 guide / sản
 *     phẩm (productId @unique), admin soạn ở MỤC RIÊNG trong tab
 *     Hỗ trợ (chọn sản phẩm từ catalog) — không nhét vào form sản
 *     phẩm hiện có để giữ form gọn; khách xem trong khu Hỗ trợ và
 *     từ đơn đã mua sản phẩm đó (bundle trả guides của sản phẩm
 *     khách đã mua kèm theo).
 *  8. Troubleshooting Wizard — cây bước lưu JSON (treeJson), validate
 *     fail-closed ở validatePuniWizardTree: cây hỏng = TỪ CHỐI LƯU
 *     (admin) và KHÔNG trả cho khách (user chỉ nhận cây hợp lệ).
 *     Bước kết quả có cờ openTicket: app hiện tóm tắt các bước khách
 *     đã đi + hướng dẫn mở ticket HỖ TRỢ qua PANEL DISCORD hiện
 *     hành của bot — KHÔNG có đường ticket mới nào được dựng ở đây
 *     (hệ ticket chỉ mở kênh từ panel Discord / các job chuyên biệt
 *     sẵn có như bảo hành/phỏng vấn, không có job ticket chung).
 * 10. Announcements — tiêu đề + nội dung rich text + hiệu lực
 *     [startsAt, endsAt]; khách chỉ thấy thông báo ĐANG hiệu lực;
 *     đã đọc lưu bền theo (announcementId, discordId) ở
 *     SupportAnnouncementRead — mở lại app không hiện lại banner.
 *
 * SỬA ĐỢT B (Tín lệnh 2026-11-30 19:57 EST):
 *  - BỎ HẲN Service Status (mục 9 cũ): gỡ bề mặt khách + mục admin
 *    + action status + autoSignals; bảng SupportServiceStatus (chỉ
 *    chứa 5 dòng seed của Đợt B, chưa có dữ liệu thật) bị DROP
 *    trong ensurePuniSupportTables cho sạch.
 *  - FAQ rời Trung tâm hỗ trợ -> card riêng "Câu hỏi thường gặp"
 *    trên trang Hồ sơ; seed sẵn bộ FAQ chuẩn Puni Store bằng
 *    seedPuniFaqDefaults (idempotent theo câu hỏi chuẩn hoá —
 *    chạy lại không nhân đôi, admin sửa/xoá như FAQ thường).
 *  - Knowledge Base thành nền BLOG "Bài viết và hướng dẫn": bài
 *    viết có thêm summary (tóm tắt) + coverUrl (ảnh bìa URL) —
 *    2 cột cộng thêm bằng ALTER ... IF NOT EXISTS, không đổi cấu
 *    trúc cũ (đường FAQ Generator của Đợt C không bị ảnh hưởng).
 *  - Thông báo hiện qua CHUÔNG ở header app khách + trang Thông
 *    báo đầy đủ; banner cũ ở tab Hồ sơ đã gỡ. Mở bảng chuông /
 *    trang thông báo = đánh dấu đã đọc các tin đang hiển thị
 *    (markPuniAnnouncementsRead — gộp, idempotent).
 *
 * Bảng do schema Prisma repo puni-Store khai (Support*); phía web
 * TỰ TẠO nếu thiếu bằng DDL IF NOT EXISTS đúng cùng định nghĩa
 * (migration an toàn, không đụng dữ liệu cũ) để trang không chết
 * khi thứ tự deploy lệch nhau. Mọi nội dung HTML đều sanitizeHtml
 * lúc LƯU và sanitize LẠI lúc TRẢ (2 lớp như Tuyển dụng).
 * ===================================================================== */

const SUPPORT_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "SupportFaqGroup" (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, "sortOrder" INTEGER NOT NULL DEFAULT 0,
     active BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS "SupportFaq" (
     id TEXT PRIMARY KEY, "groupId" TEXT NOT NULL REFERENCES "SupportFaqGroup"(id) ON DELETE CASCADE,
     question TEXT NOT NULL, "answerHtml" TEXT NOT NULL, "sortOrder" INTEGER NOT NULL DEFAULT 0,
     active BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE INDEX IF NOT EXISTS "SupportFaq_groupId_idx" ON "SupportFaq"("groupId")`,
  `CREATE TABLE IF NOT EXISTS "SupportKbCategory" (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, "sortOrder" INTEGER NOT NULL DEFAULT 0,
     active BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS "SupportKbArticle" (
     id TEXT PRIMARY KEY, "categoryId" TEXT REFERENCES "SupportKbCategory"(id) ON DELETE SET NULL,
     title TEXT NOT NULL, "contentHtml" TEXT NOT NULL, "sortOrder" INTEGER NOT NULL DEFAULT 0,
     active BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE INDEX IF NOT EXISTS "SupportKbArticle_categoryId_idx" ON "SupportKbArticle"("categoryId")`,
  `CREATE TABLE IF NOT EXISTS "ProductGuide" (
     id TEXT PRIMARY KEY, "productId" TEXT NOT NULL UNIQUE REFERENCES "Product"(id) ON DELETE CASCADE,
     title TEXT NOT NULL, "contentHtml" TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT true,
     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS "SupportWizard" (
     id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT, "treeJson" TEXT NOT NULL,
     active BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  // BLOG (sửa Đợt B): tóm tắt + ảnh bìa cho bài viết KB — cộng thêm an toàn.
  `ALTER TABLE "SupportKbArticle" ADD COLUMN IF NOT EXISTS summary TEXT`,
  `ALTER TABLE "SupportKbArticle" ADD COLUMN IF NOT EXISTS "coverUrl" TEXT`,
  `CREATE TABLE IF NOT EXISTS "SupportAnnouncement" (
     id TEXT PRIMARY KEY, title TEXT NOT NULL, "contentHtml" TEXT NOT NULL,
     "startsAt" TIMESTAMP(3) NOT NULL, "endsAt" TIMESTAMP(3) NOT NULL, active BOOLEAN NOT NULL DEFAULT true,
     "createdBy" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE INDEX IF NOT EXISTS "SupportAnnouncement_startsAt_endsAt_idx" ON "SupportAnnouncement"("startsAt", "endsAt")`,
  `CREATE TABLE IF NOT EXISTS "SupportAnnouncementRead" (
     id TEXT PRIMARY KEY, "announcementId" TEXT NOT NULL REFERENCES "SupportAnnouncement"(id) ON DELETE CASCADE,
     "userId" TEXT NOT NULL, "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "SupportAnnouncementRead_announcementId_userId_key" ON "SupportAnnouncementRead"("announcementId", "userId")`,
];

let supportTablesReady = false;
export async function ensurePuniSupportTables(): Promise<void> {
  if (supportTablesReady) return;
  const p = getPuniPool();
  for (const sql of SUPPORT_DDL) await p.query(sql);
  // BỎ HẲN Service Status (sửa Đợt B): bảng chỉ chứa 5 dòng seed
  // của Đợt B, chưa có dữ liệu thật -> DROP cho sạch.
  await p.query(`DROP TABLE IF EXISTS "SupportServiceStatus"`);
  supportTablesReady = true;
  await seedPuniFaqDefaults();
}

/** Bộ FAQ CHUẨN của Puni Store (sửa Đợt B) — nội dung đối chiếu
 *  cơ chế THẬT đang chạy: mua qua ticket + nhân viên tạo đơn (khách
 *  không tự tạo đơn), thanh toán SePay/Boltcoin với hạn thanh toán
 *  mặc định 15 phút (pay_session_minutes, mặc định 15), tiền tiết
 *  kiệm = số tiền ĐƯỢC GIẢM bằng mã giảm được cộng vào số dư tiết
 *  kiệm khi đơn giao xong (bot savings.ts), bảo hành qua ticket /
 *  nút trong chi tiết đơn đã giao, đánh giá nhân viên ẩn danh ở
 *  Menu mở rộng. Seed IDEMPOTENT theo câu hỏi chuẩn hoá (trim +
 *  thường hoá khoảng trắng): đã có câu đó (kể cả admin đã sửa nội
 *  dung) thì KHÔNG chèn lại, KHÔNG ghi đè. Nhóm seed cũng theo tên.
 *  Sửa nội dung 2026-11-30 22:21 (Tín lệnh "Mua hàng là thủ công
 *  mà"): mua/giao là THỦ CÔNG — nhân viên xác nhận thanh toán rồi
 *  giao hàng qua ticket/DM; FAQ KHÔNG mô tả giao hàng là tự động
 *  (bản seed cũ + dữ liệu production đã sửa cùng ngày). */
export const PUNI_FAQ_SEED: { group: string; groupOrder: number; items: { q: string; a: string; order: number }[] }[] = [
  { group: "Mua hàng & đơn hàng", groupOrder: 1, items: [
    { q: "Cách mua hàng ở Puni Store như thế nào?", order: 1, a: "<p>Bạn mua hàng qua <b>ticket</b> trong server Discord của shop:</p><ol><li>Vào kênh ticket của shop (kênh 🎫┊ticket) và bấm nút <b>Mua hàng</b> trên panel Ticket để mở kênh riêng của bạn.</li><li>Nói cho nhân viên biết sản phẩm và gói bạn muốn mua.</li><li><b>Nhân viên sẽ tạo đơn cho bạn</b> — khách không tự tạo đơn bằng lệnh. Đơn tạo xong, shop gửi tin hướng dẫn thanh toán vào chính kênh ticket đó.</li></ol><p>Sau khi thanh toán xong, bạn theo dõi đơn ngay trong app này ở mục <b>Đơn hàng</b>.</p>" },
    { q: "Đơn hàng bao lâu thì được giao?", order: 2, a: "<p>Sau khi bạn thanh toán xong, <b>nhân viên sẽ xác nhận thanh toán và giao hàng cho bạn</b> ngay trong kênh ticket của đơn (hoặc qua tin nhắn riêng), thường chỉ trong ít phút khi có nhân viên trực. Bạn cũng xem được kết quả ở mục <b>Đơn hàng</b> trong app — đơn giao xong sẽ hiện trạng thái đã giao kèm nội dung sản phẩm.</p><p>Lưu ý hạn thanh toán: đơn chờ thanh toán chỉ giữ trong <b>15 phút</b> (theo hạn ghi trên tin thanh toán của đơn). Quá hạn mà chưa thanh toán, đơn <b>bị huỷ</b> và phần hàng giữ cho đơn được trả lại — bạn chỉ cần mở ticket để nhân viên tạo đơn mới.</p>" },
    { q: "Tôi xem đơn hàng của mình ở đâu?", order: 3, a: "<p>Mở app bằng lệnh <b>/user</b> trên bot của shop rồi vào mục <b>Đơn hàng</b>: ở đó có toàn bộ đơn của bạn, trạng thái từng đơn và chi tiết (sản phẩm, số tiền, nội dung đã giao đối với đơn đã giao).</p>" },
  ]},
  { group: "Thanh toán", groupOrder: 2, items: [
    { q: "Cách thanh toán bằng chuyển khoản (SePay) như thế nào?", order: 1, a: "<p>Sau khi nhân viên tạo đơn, shop gửi <b>tin hướng dẫn thanh toán</b> vào kênh ticket của bạn, gồm số tài khoản, nội dung chuyển khoản và <b>mã QR</b>.</p><ol><li>Quét mã QR bằng app ngân hàng (QR đã chứa sẵn số tiền và nội dung đúng của đơn), hoặc chuyển khoản thủ công đúng <b>số tiền</b> và <b>nội dung</b> như hướng dẫn.</li><li>Giữ nguyên nội dung chuyển khoản — shop đối chiếu giao dịch theo đúng nội dung đó.</li><li>Thanh toán được xác nhận thì nhân viên sẽ giao hàng cho bạn ngay trong ticket.</li></ol><p>Đơn chờ thanh toán có hạn <b>15 phút</b> — hãy thanh toán sớm để đơn không bị huỷ.</p>" },
    { q: "Cách thanh toán bằng USDT (Crypto) như thế nào?", order: 2, a: "<p>Nếu đơn của bạn thanh toán bằng USDT, tin thanh toán sẽ có <b>mã QR checkout Crypto</b>. Bạn chỉ cần:</p><ol><li>Quét mã QR checkout bằng ví/ứng dụng hỗ trợ USDT của bạn.</li><li>Kiểm tra đúng số USDT và mạng (network) hiển thị trên trang checkout rồi xác nhận gửi.</li><li>Chờ shop xác nhận giao dịch — nhân viên sẽ giao hàng cho bạn ngay sau khi thanh toán được ghi nhận.</li></ol><p>Đừng gửi USDT thẳng tới một địa chỉ khác ngoài trang checkout của đơn, và lưu ý hạn thanh toán của đơn (mặc định 15 phút).</p>" },
    { q: "Tôi đã chuyển khoản nhưng đơn chưa được giao thì sao?", order: 3, a: "<p>Trước hết hãy kiểm tra lại: số tiền và <b>nội dung chuyển khoản</b> có đúng như tin hướng dẫn thanh toán không, và đơn còn trong hạn thanh toán không.</p><p>Nếu đã chuyển đúng mà đơn chưa cập nhật sau ít phút, hãy mở <b>ticket Hỗ trợ</b> (xem câu Cách mở ticket hỗ trợ) và gửi kèm mã đơn cùng ảnh/biên lai chuyển khoản để nhân viên kiểm tra thủ công cho bạn.</p>" },
  ]},
  { group: "Mã giảm giá & tiền tiết kiệm", groupOrder: 3, items: [
    { q: "Cách dùng mã giảm giá như thế nào?", order: 1, a: "<p>Mã giảm giá được áp cho <b>đơn đang chờ thanh toán</b>:</p><ol><li>Mở app bằng lệnh /user, vào mục <b>Đơn hàng</b> và mở chi tiết đơn đang chờ thanh toán.</li><li>Nhập mã vào ô <b>mã giảm giá</b> rồi bấm <b>Áp dụng</b> — số tiền cần thanh toán sẽ giảm ngay trên đơn.</li></ol><p>Các mã bạn đang có (shop tặng, sự kiện…) nằm ở tab <b>Mã giảm</b> trong app. Mỗi đơn chỉ áp được mã khi còn đang chờ thanh toán; đơn đã thanh toán hoặc đã huỷ thì không áp thêm được.</p>" },
    { q: "Tiền tiết kiệm là gì?", order: 2, a: "<p>Khi bạn dùng <b>mã giảm giá</b> cho một đơn, số tiền được giảm <b>không mất đi</b>: khi đơn được giao xong, đúng số tiền đã giảm đó được cộng vào <b>Tiền tiết kiệm</b> của bạn.</p><p>Bạn xem số dư và các lần cộng gần nhất ngay ở mục <b>Hồ sơ</b> trong app. Đơn chưa giao xong thì chưa cộng; đơn bị huỷ thì không có tiền tiết kiệm từ đơn đó.</p>" },
  ]},
  { group: "Bảo hành & hỗ trợ", groupOrder: 4, items: [
    { q: "Chính sách bảo hành như thế nào?", order: 1, a: "<p>Sản phẩm đã giao mà gặp lỗi trong quá trình sử dụng, bạn được shop hỗ trợ bảo hành theo đúng sản phẩm/gói đã mua. Cách yêu cầu bảo hành:</p><ol><li>Cách nhanh nhất: mở chi tiết <b>đơn đã giao</b> ở mục Đơn hàng trong app và bấm nút <b>Bảo hành</b>.</li><li>Hoặc vào kênh ticket của shop, bấm nút <b>Bảo hành</b> trên panel Ticket để mở kênh riêng và mô tả lỗi bạn gặp.</li></ol><p>Nhân viên sẽ kiểm tra và xử lý trong kênh ticket của bạn — hãy giữ lại mã đơn để việc kiểm tra được nhanh.</p>" },
    { q: "Cách mở ticket hỗ trợ như thế nào?", order: 2, a: "<p>Vào kênh ticket của server Discord (kênh 🎫┊ticket) — panel Ticket ở đó có 3 loại:</p><ul><li><b>Mua hàng</b> — khi bạn muốn mua sản phẩm.</li><li><b>Bảo hành</b> — khi sản phẩm đã mua gặp lỗi.</li><li><b>Hỗ trợ</b> — các vấn đề khác.</li></ul><p>Bấm đúng loại bạn cần, bot sẽ mở một kênh riêng chỉ bạn và nhân viên của shop nhìn thấy. Mỗi người chỉ mở được <b>1 ticket tại một thời điểm</b> — hãy đóng ticket cũ trước khi mở ticket mới.</p>" },
    { q: "Cách đánh giá nhân viên như thế nào?", order: 3, a: "<p>Sau khi được hỗ trợ, bạn có thể chấm sao cho nhân viên đã giúp mình: mở app bằng lệnh /user, ở mục <b>Hồ sơ</b> kéo xuống <b>Menu mở rộng</b> và chọn <b>Đánh giá nhân viên</b>, chọn nhân viên, số sao và nhận xét (tuỳ chọn).</p><p>Đánh giá của bạn <b>hoàn toàn ẩn danh</b> — nhân viên và shop chỉ xem được nội dung đánh giá, không biết ai đã gửi.</p>" },
    { q: "Cần hỗ trợ gấp thì liên hệ thế nào?", order: 4, a: "<p>Khi cần gấp, hãy mở ngay <b>ticket Hỗ trợ</b> ở kênh ticket của server (kênh 🎫┊ticket) và ghi rõ vấn đề kèm mã đơn (nếu có) ngay trong tin nhắn đầu tiên — nhân viên trực sẽ thấy và xử lý theo thứ tự ticket.</p><p>Ticket là kênh liên hệ chính thức và nhanh nhất của shop; shop không hỗ trợ qua tin nhắn riêng tới tài khoản cá nhân của nhân viên.</p>" },
  ]},
];

const faqQuestionKey = (q: string) => q.trim().replace(/\s+/g, " ").toLowerCase();

export async function seedPuniFaqDefaults(): Promise<{ inserted: number }> {
  const p = getPuniPool();
  let inserted = 0;
  const groups = await p.query(`SELECT id, name FROM "SupportFaqGroup"`);
  const groupByName = new Map<string, string>();
  for (const r of groups.rows as { id: string; name: string }[]) groupByName.set(String(r.name).trim().toLowerCase(), String(r.id));
  const existing = await p.query(`SELECT question FROM "SupportFaq"`);
  const have = new Set((existing.rows as { question: string }[]).map((r) => faqQuestionKey(String(r.question))));
  for (const g of PUNI_FAQ_SEED) {
    let gid = groupByName.get(g.group.trim().toLowerCase());
    if (!gid) {
      gid = newId();
      await p.query(`INSERT INTO "SupportFaqGroup" (id, name, "sortOrder", active, "createdAt", "updatedAt") VALUES ($1,$2,$3,true,now(),now())`, [gid, g.group, g.groupOrder]);
      groupByName.set(g.group.trim().toLowerCase(), gid);
    }
    for (const it of g.items) {
      if (have.has(faqQuestionKey(it.q))) continue;
      await p.query(
        `INSERT INTO "SupportFaq" (id, "groupId", question, "answerHtml", "sortOrder", active, "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,true,now(),now())`,
        [newId(), gid, it.q, sanitizeHtml(it.a), it.order],
      );
      have.add(faqQuestionKey(it.q));
      inserted++;
    }
  }
  return { inserted };
}

const isoOf = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v ?? ""));
const cleanHtml = (v: unknown, max = 60_000): string => sanitizeHtml(cleanText(v, max));

// ---------- 8. Wizard: validate cây (thuần, fail-closed) ----------

export interface PuniWizardOption { label: string; nextId: string }
export interface PuniWizardNode {
  id: string; type: "question" | "result"; text: string;
  options: PuniWizardOption[]; resultHtml: string; openTicket: boolean;
}
export interface PuniWizardTree { startNodeId: string; nodes: PuniWizardNode[] }

export type PuniWizardValidation =
  | { ok: true; tree: PuniWizardTree }
  | { ok: false; error: string };

/** Chuẩn hoá + kiểm cây wizard. MỌI lỗi cấu trúc đều bị từ chối:
 *  thiếu start, node rỗng/trùng id, id không hợp lệ, câu hỏi không
 *  có lựa chọn, lựa chọn trỏ tới node không tồn tại, node kết quả
 *  thiếu nội dung, node không tới được từ start. Nội dung kết quả
 *  được sanitize tại đây để cây đã qua hàm này là cây an toàn. */
export function validatePuniWizardTree(raw: unknown): PuniWizardValidation {
  const fail = (error: string): PuniWizardValidation => ({ ok: false, error });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("Cây wizard phải là một đối tượng JSON.");
  const r = raw as Record<string, unknown>;
  const startNodeId = cleanText(r.startNodeId, 40);
  if (!startNodeId) return fail("Thiếu nút bắt đầu (startNodeId).");
  if (!Array.isArray(r.nodes) || r.nodes.length === 0) return fail("Cây wizard chưa có nút nào.");
  if (r.nodes.length > 50) return fail("Cây wizard tối đa 50 nút.");
  const nodes: PuniWizardNode[] = [];
  const ids = new Set<string>();
  for (const item of r.nodes) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return fail("Có nút wizard không hợp lệ.");
    const n = item as Record<string, unknown>;
    const id = cleanText(n.id, 40);
    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(id)) return fail(`ID nút "${id || "?"}" không hợp lệ (chỉ chữ/số/-/_).`);
    if (ids.has(id)) return fail(`Trùng ID nút "${id}".`);
    ids.add(id);
    const type = n.type === "result" ? "result" : n.type === "question" ? "question" : null;
    if (!type) return fail(`Nút "${id}" thiếu loại (question/result).`);
    const text = cleanText(n.text, 1000);
    if (type === "question") {
      if (!text) return fail(`Nút câu hỏi "${id}" đang trống nội dung.`);
      if (!Array.isArray(n.options) || n.options.length === 0) return fail(`Nút câu hỏi "${id}" chưa có lựa chọn nào.`);
      if (n.options.length > 6) return fail(`Nút câu hỏi "${id}" có quá 6 lựa chọn.`);
      const options: PuniWizardOption[] = [];
      for (const op of n.options) {
        if (!op || typeof op !== "object" || Array.isArray(op)) return fail(`Lựa chọn của nút "${id}" không hợp lệ.`);
        const o = op as Record<string, unknown>;
        const label = cleanText(o.label, 200);
        const nextId = cleanText(o.nextId, 40);
        if (!label || !nextId) return fail(`Lựa chọn của nút "${id}" thiếu nhãn hoặc nút đích.`);
        options.push({ label, nextId });
      }
      nodes.push({ id, type, text, options, resultHtml: "", openTicket: false });
    } else {
      const resultHtml = cleanHtml(n.resultHtml ?? n.text, 20_000);
      if (!resultHtml.replace(/<[^>]+>/g, "").trim() && !text) return fail(`Nút kết quả "${id}" đang trống nội dung.`);
      nodes.push({ id, type, text, options: [], resultHtml: resultHtml || cleanHtml(text, 20_000), openTicket: n.openTicket === true });
    }
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  if (!byId.has(startNodeId)) return fail(`Nút bắt đầu "${startNodeId}" không tồn tại trong cây.`);
  for (const n of nodes) {
    for (const o of n.options) {
      if (!byId.has(o.nextId)) return fail(`Nút "${n.id}" trỏ tới nút không tồn tại "${o.nextId}".`);
    }
  }
  // Mọi nút phải tới được từ start (nút mồ côi = dữ liệu hỏng).
  const seen = new Set<string>([startNodeId]);
  const queue = [startNodeId];
  while (queue.length) {
    const cur = byId.get(queue.shift()!)!;
    for (const o of cur.options) if (!seen.has(o.nextId)) { seen.add(o.nextId); queue.push(o.nextId); }
  }
  if (seen.size !== nodes.length) {
    const orphan = nodes.find((n) => !seen.has(n.id));
    return fail(`Nút "${orphan?.id}" không tới được từ nút bắt đầu.`);
  }
  return { ok: true, tree: { startNodeId, nodes } };
}

/** Đọc cây đã lưu: JSON hỏng / cây không còn hợp lệ -> null
 *  (fail-closed: khách không bao giờ nhận cây hỏng). */
export function parsePuniWizardTree(treeJson: string | null | undefined): PuniWizardTree | null {
  if (!treeJson) return null;
  let raw: unknown;
  try { raw = JSON.parse(treeJson); } catch { return null; }
  const v = validatePuniWizardTree(raw);
  return v.ok ? v.tree : null;
}

// ---------- 5–7, 9, 10. CRUD admin + mặt khách ----------

export interface PuniFaqGroupRow { id: string; name: string; sortOrder: number; active: boolean }
export interface PuniFaqRow { id: string; groupId: string; question: string; answerHtml: string; sortOrder: number; active: boolean }
export interface PuniKbCategoryRow { id: string; name: string; sortOrder: number; active: boolean }
export interface PuniKbArticleRow { id: string; categoryId: string | null; categoryName: string | null; title: string; summary: string | null; coverUrl: string | null; contentHtml: string; sortOrder: number; active: boolean }
export interface PuniProductGuideRow { id: string; productId: string; productName: string; title: string; contentHtml: string; active: boolean }
export interface PuniWizardRow { id: string; title: string; description: string | null; tree: PuniWizardTree | null; treeValid: boolean; active: boolean }
export interface PuniAnnouncementRow { id: string; title: string; contentHtml: string; startsAt: string; endsAt: string; active: boolean; createdAt: string }

export interface PuniSupportAdminData {
  faqGroups: PuniFaqGroupRow[]; faqs: PuniFaqRow[];
  kbCategories: PuniKbCategoryRow[]; kbArticles: PuniKbArticleRow[];
  guides: PuniProductGuideRow[]; wizards: PuniWizardRow[];
  announcements: PuniAnnouncementRow[];
  products: { id: string; name: string }[];
}

export async function listPuniSupportAdmin(): Promise<PuniSupportAdminData> {
  await ensurePuniSupportTables();
  const p = getPuniPool();
  const [fg, fq, kc, ka, gd, wz, an, pr] = await Promise.all([
    p.query(`SELECT * FROM "SupportFaqGroup" ORDER BY "sortOrder" ASC, name ASC`),
    p.query(`SELECT * FROM "SupportFaq" ORDER BY "sortOrder" ASC, "createdAt" ASC`),
    p.query(`SELECT * FROM "SupportKbCategory" ORDER BY "sortOrder" ASC, name ASC`),
    p.query(`SELECT a.*, c.name AS "categoryName" FROM "SupportKbArticle" a LEFT JOIN "SupportKbCategory" c ON c.id = a."categoryId" ORDER BY a."sortOrder" ASC, a."createdAt" ASC`),
    p.query(`SELECT g.*, pr.name AS "productName" FROM "ProductGuide" g JOIN "Product" pr ON pr.id = g."productId" ORDER BY pr.name ASC`),
    p.query(`SELECT * FROM "SupportWizard" ORDER BY "createdAt" DESC`),
    p.query(`SELECT * FROM "SupportAnnouncement" ORDER BY "startsAt" DESC LIMIT 100`),
    p.query(`SELECT id, name FROM "Product" ORDER BY name ASC`),
  ]);
  const rows = <T,>(r: { rows: unknown[] }) => r.rows as Record<string, unknown>[];
  return {
    faqGroups: rows<PuniFaqGroupRow>(fg).map((r) => ({ id: String(r.id), name: String(r.name), sortOrder: Number(r.sortOrder) || 0, active: !!r.active })),
    faqs: rows<PuniFaqRow>(fq).map((r) => ({ id: String(r.id), groupId: String(r.groupId), question: String(r.question), answerHtml: sanitizeHtml(String(r.answerHtml ?? "")), sortOrder: Number(r.sortOrder) || 0, active: !!r.active })),
    kbCategories: rows<PuniKbCategoryRow>(kc).map((r) => ({ id: String(r.id), name: String(r.name), sortOrder: Number(r.sortOrder) || 0, active: !!r.active })),
    kbArticles: rows<PuniKbArticleRow>(ka).map((r) => ({ id: String(r.id), categoryId: (r.categoryId as string | null) ?? null, categoryName: (r.categoryName as string | null) ?? null, title: String(r.title), summary: (r.summary as string | null) ?? null, coverUrl: (r.coverUrl as string | null) ?? null, contentHtml: sanitizeHtml(String(r.contentHtml ?? "")), sortOrder: Number(r.sortOrder) || 0, active: !!r.active })),
    guides: rows<PuniProductGuideRow>(gd).map((r) => ({ id: String(r.id), productId: String(r.productId), productName: String(r.productName ?? ""), title: String(r.title), contentHtml: sanitizeHtml(String(r.contentHtml ?? "")), active: !!r.active })),
    wizards: rows<PuniWizardRow>(wz).map((r) => {
      const tree = parsePuniWizardTree(String(r.treeJson ?? ""));
      return { id: String(r.id), title: String(r.title), description: (r.description as string | null) ?? null, tree, treeValid: !!tree, active: !!r.active };
    }),
    announcements: rows<PuniAnnouncementRow>(an).map((r) => ({ id: String(r.id), title: String(r.title), contentHtml: sanitizeHtml(String(r.contentHtml ?? "")), startsAt: isoOf(r.startsAt), endsAt: isoOf(r.endsAt), active: !!r.active, createdAt: isoOf(r.createdAt) })),
    products: rows<{ id: string; name: string }>(pr).map((r) => ({ id: String(r.id), name: String(r.name) })),
  };
}

type SupportActionResult = { id: string };
/** ADMIN ghi 1 mục hỗ trợ. action: faqGroup|faq|kbCategory|kbArticle|
 *  guide|wizard|announcement|delete. Xoá qua action=delete +
 *  kind + id. Mọi HTML sanitize trước khi lưu; wizard validate
 *  fail-closed trước khi lưu. */
export async function savePuniSupportItem(body: Record<string, unknown>, actorDiscordId: string): Promise<SupportActionResult> {
  await ensurePuniSupportTables();
  const p = getPuniPool();
  const action = cleanText(body.action, 30);
  const id = cleanText(body.id, 40);
  const sortOrder = Number.isFinite(Number(body.sortOrder)) ? Math.trunc(Number(body.sortOrder)) : 0;
  const active = body.active !== false;
  const del = async (table: string): Promise<SupportActionResult> => {
    if (!id) throw new Error("Thiếu id để xoá.");
    const r = await p.query(`DELETE FROM "${table}" WHERE id = $1`, [id]);
    if (!r.rowCount) throw new Error("Không tìm thấy mục để xoá.");
    await writeAudit({ actorName: actorDiscordId, role: "ADMIN", action: "puni_support_delete", targetType: table, targetId: id }).catch(() => {});
    return { id };
  };
  if (action === "delete") {
    const kind = cleanText(body.kind, 30);
    const table = { faqGroup: "SupportFaqGroup", faq: "SupportFaq", kbCategory: "SupportKbCategory", kbArticle: "SupportKbArticle", guide: "ProductGuide", wizard: "SupportWizard", announcement: "SupportAnnouncement" }[kind];
    if (!table) throw new Error("Loại mục cần xoá không hợp lệ.");
    return del(table);
  }
  if (action === "faqGroup" || action === "kbCategory") {
    const table = action === "faqGroup" ? "SupportFaqGroup" : "SupportKbCategory";
    const name = cleanText(body.name, 120);
    if (!name) throw new Error("Thiếu tên nhóm/chuyên mục.");
    if (id) {
      const r = await p.query(`UPDATE "${table}" SET name=$2, "sortOrder"=$3, active=$4, "updatedAt"=now() WHERE id=$1 RETURNING id`, [id, name, sortOrder, active]);
      if (!r.rowCount) throw new Error("Không tìm thấy mục để sửa.");
      return { id };
    }
    const nid = newId();
    await p.query(`INSERT INTO "${table}" (id, name, "sortOrder", active, "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,now(),now())`, [nid, name, sortOrder, active]);
    return { id: nid };
  }
  if (action === "faq") {
    const groupId = cleanText(body.groupId, 40);
    const question = cleanText(body.question, 500);
    const answerHtml = cleanHtml(body.answerHtml);
    if (!groupId || !question) throw new Error("FAQ cần nhóm và câu hỏi.");
    if (!answerHtml.replace(/<[^>]+>/g, "").trim()) throw new Error("Câu trả lời FAQ đang trống.");
    if (id) {
      const r = await p.query(`UPDATE "SupportFaq" SET "groupId"=$2, question=$3, "answerHtml"=$4, "sortOrder"=$5, active=$6, "updatedAt"=now() WHERE id=$1 RETURNING id`, [id, groupId, question, answerHtml, sortOrder, active]);
      if (!r.rowCount) throw new Error("Không tìm thấy FAQ để sửa.");
      return { id };
    }
    const nid = newId();
    await p.query(`INSERT INTO "SupportFaq" (id, "groupId", question, "answerHtml", "sortOrder", active, "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6,now(),now())`, [nid, groupId, question, answerHtml, sortOrder, active]);
    return { id: nid };
  }
  if (action === "kbArticle") {
    const categoryId = cleanText(body.categoryId, 40) || null;
    const title = cleanText(body.title, 300);
    const summary = cleanText(body.summary, 600) || null;
    const coverRaw = cleanText(body.coverUrl, 1000);
    const coverUrl = coverRaw ? coverRaw : null;
    if (coverUrl && !/^https:\/\/\S+$/i.test(coverUrl)) throw new Error("Ảnh bìa phải là một địa chỉ https:// hợp lệ (hoặc để trống).");
    const contentHtml = cleanHtml(body.contentHtml);
    if (!title) throw new Error("Thiếu tiêu đề bài viết.");
    if (!contentHtml.replace(/<[^>]+>/g, "").trim()) throw new Error("Nội dung bài viết đang trống.");
    if (id) {
      const r = await p.query(`UPDATE "SupportKbArticle" SET "categoryId"=$2, title=$3, summary=$4, "coverUrl"=$5, "contentHtml"=$6, "sortOrder"=$7, active=$8, "updatedAt"=now() WHERE id=$1 RETURNING id`, [id, categoryId, title, summary, coverUrl, contentHtml, sortOrder, active]);
      if (!r.rowCount) throw new Error("Không tìm thấy bài để sửa.");
      return { id };
    }
    const nid = newId();
    await p.query(`INSERT INTO "SupportKbArticle" (id, "categoryId", title, summary, "coverUrl", "contentHtml", "sortOrder", active, "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now(),now())`, [nid, categoryId, title, summary, coverUrl, contentHtml, sortOrder, active]);
    return { id: nid };
  }
  if (action === "guide") {
    const productId = cleanText(body.productId, 40);
    const title = cleanText(body.title, 300);
    const contentHtml = cleanHtml(body.contentHtml);
    if (!productId || !title) throw new Error("Hướng dẫn sản phẩm cần sản phẩm và tiêu đề.");
    if (!contentHtml.replace(/<[^>]+>/g, "").trim()) throw new Error("Nội dung hướng dẫn đang trống.");
    const prod = await p.query(`SELECT id FROM "Product" WHERE id=$1`, [productId]);
    if (!prod.rowCount) throw new Error("Sản phẩm không tồn tại.");
    if (id) {
      const r = await p.query(`UPDATE "ProductGuide" SET "productId"=$2, title=$3, "contentHtml"=$4, active=$5, "updatedAt"=now() WHERE id=$1 RETURNING id`, [id, productId, title, contentHtml, active]);
      if (!r.rowCount) throw new Error("Không tìm thấy hướng dẫn để sửa.");
      return { id };
    }
    const ins = await p.query(
      `INSERT INTO "ProductGuide" (id, "productId", title, "contentHtml", active, "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,now(),now())
       ON CONFLICT ("productId") DO UPDATE SET title=EXCLUDED.title, "contentHtml"=EXCLUDED."contentHtml", active=EXCLUDED.active, "updatedAt"=now() RETURNING id`,
      [newId(), productId, title, contentHtml, active],
    );
    return { id: String((ins.rows[0] as { id: string }).id) };
  }
  if (action === "wizard") {
    const title = cleanText(body.title, 300);
    if (!title) throw new Error("Thiếu tên wizard.");
    const v = validatePuniWizardTree(body.tree);
    if (!v.ok) throw new Error(`Cây wizard không hợp lệ: ${v.error}`);
    const treeJson = JSON.stringify(v.tree);
    const description = cleanText(body.description, 500) || null;
    if (id) {
      const r = await p.query(`UPDATE "SupportWizard" SET title=$2, description=$3, "treeJson"=$4, active=$5, "updatedAt"=now() WHERE id=$1 RETURNING id`, [id, title, description, treeJson, active]);
      if (!r.rowCount) throw new Error("Không tìm thấy wizard để sửa.");
      return { id };
    }
    const nid = newId();
    await p.query(`INSERT INTO "SupportWizard" (id, title, description, "treeJson", active, "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,now(),now())`, [nid, title, description, treeJson, active]);
    return { id: nid };
  }
  if (action === "announcement") {
    const title = cleanText(body.title, 300);
    const contentHtml = cleanHtml(body.contentHtml);
    const startsAt = new Date(cleanText(body.startsAt, 40));
    const endsAt = new Date(cleanText(body.endsAt, 40));
    if (!title) throw new Error("Thiếu tiêu đề thông báo.");
    if (!contentHtml.replace(/<[^>]+>/g, "").trim()) throw new Error("Nội dung thông báo đang trống.");
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) throw new Error("Khoảng hiệu lực thông báo không hợp lệ.");
    if (endsAt <= startsAt) throw new Error("Thời gian kết thúc phải sau thời gian bắt đầu.");
    if (id) {
      const r = await p.query(`UPDATE "SupportAnnouncement" SET title=$2, "contentHtml"=$3, "startsAt"=$4, "endsAt"=$5, active=$6, "updatedAt"=now() WHERE id=$1 RETURNING id`, [id, title, contentHtml, startsAt, endsAt, active]);
      if (!r.rowCount) throw new Error("Không tìm thấy thông báo để sửa.");
      return { id };
    }
    const nid = newId();
    await p.query(`INSERT INTO "SupportAnnouncement" (id, title, "contentHtml", "startsAt", "endsAt", active, "createdBy", "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,now(),now())`, [nid, title, contentHtml, startsAt, endsAt, active, actorDiscordId]);
    return { id: nid };
  }
  throw new Error("Hành động không hợp lệ.");
}

export interface PuniSupportUserBundle {
  faqGroups: (PuniFaqGroupRow & { faqs: PuniFaqRow[] })[];
  kbCategories: PuniKbCategoryRow[];
  kbArticles: PuniKbArticleRow[];
  guides: PuniProductGuideRow[];
  myGuides: PuniProductGuideRow[];
  wizards: { id: string; title: string; description: string | null; tree: PuniWizardTree }[];
  announcements: (PuniAnnouncementRow & { read: boolean })[];
  /** Cảnh báo ĐỔI GIÁ của riêng khách (chuông báo giá ở trang
   *  chi tiết — Tín lệnh 2026-12-03 18:08): hiện cùng danh sách
   *  thông báo ở chuông + trang Thông báo. */
  priceAlerts: PuniPriceAlertRow[];
  /** Số thông báo đang hiệu lực CHƯA đọc của chính khách — chuông
   *  ở header app khách dùng số này làm chấm/số đếm (gồm cả cảnh
   *  báo giá chưa đọc). */
  unreadCount: number;
}

/** USER: toàn bộ nội dung hỗ trợ ĐANG HIỆU LỰC cho khách — FAQ/KB/
 *  guide/wizard chỉ active, wizard cây hỏng bị loại, thông báo chỉ
 *  trong khoảng [startsAt, endsAt] + cờ đã đọc của CHÍNH khách.
 *  HTML sanitize lại tại đây trước khi ra client (lớp 2). */
export async function getPuniSupportForUser(discordId: string): Promise<PuniSupportUserBundle> {
  await ensurePuniSupportTables();
  const p = getPuniPool();
  const admin = await listPuniSupportAdmin();
  const faqGroups = admin.faqGroups.filter((g) => g.active).map((g) => ({
    ...g,
    faqs: admin.faqs.filter((f) => f.groupId === g.id && f.active),
  })).filter((g) => g.faqs.length > 0);
  const kbCategories = admin.kbCategories.filter((c) => c.active);
  const kbArticles = admin.kbArticles.filter((a) => a.active);
  const guides = admin.guides.filter((g) => g.active);
  // Guide của sản phẩm khách ĐÃ MUA (đơn đã giao/hoàn tất) — để app
  // khách nối từ chi tiết đơn sang hướng dẫn đúng sản phẩm.
  let myGuides: PuniProductGuideRow[] = [];
  try {
    const r = await p.query(
      `SELECT DISTINCT g.id FROM "ProductGuide" g
       JOIN "Variant" v ON v."productId" = g."productId"
       JOIN "OrderItem" oi ON oi."variantId" = v.id
       JOIN "Order" o ON o.id = oi."orderId"
       WHERE o."userId" = $1 AND o.status IN ('DELIVERED','COMPLETED') AND g.active = true`,
      [discordId],
    );
    const ids = new Set((r.rows as { id: string }[]).map((x) => x.id));
    myGuides = guides.filter((g) => ids.has(g.id));
  } catch { myGuides = []; }
  const wizards = admin.wizards.filter((w) => w.active && w.tree).map((w) => ({
    id: w.id, title: w.title, description: w.description, tree: w.tree as PuniWizardTree,
  }));
  const now = Date.now();
  let readIds = new Set<string>();
  const annRows = await p.query(
    `SELECT a.id FROM "SupportAnnouncement" a JOIN "SupportAnnouncementRead" rd ON rd."announcementId" = a.id AND rd."userId" = $1`,
    [discordId],
  ).catch(() => ({ rows: [] as { id: string }[] }));
  readIds = new Set((annRows.rows as { id: string }[]).map((x) => x.id));
  const announcements = admin.announcements
    .filter((a) => a.active && new Date(a.startsAt).getTime() <= now && new Date(a.endsAt).getTime() >= now)
    .map((a) => ({ ...a, read: readIds.has(a.id) }));
  /* Cảnh báo đổi giá của chính khách (fail-soft: bảng chưa có /
   *  lỗi đọc thì chuông vẫn hiện thông báo thường như cũ). */
  const priceAlerts = await listPuniPriceAlerts(discordId, 20).catch(() => [] as PuniPriceAlertRow[]);
  return {
    faqGroups, kbCategories, kbArticles, guides, myGuides, wizards,
    announcements,
    priceAlerts,
    unreadCount: announcements.filter((a) => !a.read).length + priceAlerts.filter((a) => !a.read).length,
  };
}

/** USER đánh dấu ĐÃ ĐỌC 1 thông báo đang hiệu lực — lưu bền theo
 *  discordId của phiên (không nhận userId từ client). Thông báo
 *  không tồn tại/hết hiệu lực -> lỗi rõ. Ghi trùng = idempotent. */
export async function markPuniAnnouncementRead(discordId: string, announcementId: string): Promise<{ id: string }> {
  await ensurePuniSupportTables();
  const p = getPuniPool();
  const id = cleanText(announcementId, 40);
  const a = await p.query(
    `SELECT id FROM "SupportAnnouncement" WHERE id=$1 AND active=true AND "startsAt" <= now() AND "endsAt" >= now()`,
    [id],
  );
  if (!a.rowCount) throw new Error("Thông báo không tồn tại hoặc đã hết hiệu lực.");
  await p.query(
    `INSERT INTO "SupportAnnouncementRead" (id, "announcementId", "userId", "readAt") VALUES ($1,$2,$3,now())
     ON CONFLICT ("announcementId", "userId") DO NOTHING`,
    [newId(), id, discordId],
  );
  return { id };
}

/** USER đánh dấu ĐÃ ĐỌC NHIỀU thông báo cùng lúc (sửa Đợt B —
 *  hành vi chuông: mở bảng thông báo xổ xuống / mở trang Thông báo
 *  = đã xem các tin đang hiển thị, app gửi danh sách id đang hiển
 *  thị lên đây). Chỉ đánh dấu tin ĐANG HIỆU LỰC và thuộc đúng
 *  phiên khách (discordId lấy từ phiên, không nhận userId từ
 *  client). Id lạ/hết hiệu lực bị bỏ qua lặng lẽ; ghi trùng
 *  idempotent. Trả số tin vừa được đánh dấu mới. */
export async function markPuniAnnouncementsRead(discordId: string, announcementIds: unknown): Promise<{ marked: number }> {
  await ensurePuniSupportTables();
  const p = getPuniPool();
  const ids = Array.isArray(announcementIds)
    ? [...new Set(announcementIds.map((x) => cleanText(x, 40)).filter(Boolean))].slice(0, 50)
    : [];
  if (!ids.length) return { marked: 0 };
  const valid = await p.query(
    `SELECT id FROM "SupportAnnouncement" WHERE id = ANY($1) AND active=true AND "startsAt" <= now() AND "endsAt" >= now()`,
    [ids],
  );
  let marked = 0;
  for (const r of valid.rows as { id: string }[]) {
    const ins = await p.query(
      `INSERT INTO "SupportAnnouncementRead" (id, "announcementId", "userId", "readAt") VALUES ($1,$2,$3,now())
       ON CONFLICT ("announcementId", "userId") DO NOTHING`,
      [newId(), String(r.id), discordId],
    );
    marked += ins.rowCount ?? 0;
  }
  return { marked };
}

// =====================================================================
// MUA TRỰC TIẾP TRÊN WEB (Tín lệnh 2026-12-01: "Trên web, bot chung
// dữ liệu" + "trên web thanh toán trực tiếp, không số dư"):
// khách mua ngay tại /user BẢN WEB — đơn được tạo THẲNG vào DB
// puni_store bằng BẢN SQL của ĐÚNG lõi createPendingOrder phía bot
// (cùng mẫu với bản SQL coupon ở trên): cùng bảng Order/OrderItem/
// StockItem, cùng luật giữ kho RESERVED + hạn phiên, cùng mã đơn
// PUNI<100000+seq>, cùng cổng thanh toán duy nhất (SePay chuyển
// khoản nội dung = mã đơn / Boltcoin USDT qua payMeta) — nên đơn
// web hiện nguyên vẹn ở MỌI bề mặt bot/staff/admin và ngược lại,
// bot giao hàng + hết hạn như đơn bot tạo. KHÔNG ví, KHÔNG số dư:
// khách trả trực tiếp từng đơn qua cổng. Đường này CHỈ được gọi
// từ API shop của cửa web (route kiểm via="web" fail-closed) —
// Mini App/bot mua hàng chỉ qua mở ticket như chốt cũ.
// =====================================================================

/** Cổng đang SẴN SÀNG cho khách chọn ở MÀN THANH TOÁN (luồng
 *  mới 2026-12-02: form mua không chọn cổng nữa — tạo đơn xong
 *  mới chọn; chọn cổng nào khởi tạo artefacts của cổng đó). */
export type PuniPayMethods = {
  sepay: boolean;
  boltcoin: boolean;
  paymegate: boolean;
  /** Mạng USDT khả dụng (cho chọn mạng trước khi khởi tạo). */
  networks: string[];
};

export type PuniWebPayInfo = {
  orderCode: string;
  status: string;
  payMethod: string | null;
  /** Cổng khách có thể chọn/đổi lúc này; chỉ tính khi đơn còn
   *  AWAITING_PAYMENT, trạng thái khác -> null. */
  methods: PuniPayMethods | null;
  totalVnd: string;
  discountVnd: string;
  payableVnd: string;
  expiresAt: string | null;
  sepay: { bankCode: string; bankAccount: string; bankHolder: string; content: string; qrUrl: string | null } | null;
  boltcoin: { checkoutUrl: string | null; paymentAddress: string | null; cryptoAmount: string | null; network: string | null; qrPayload: string | null } | null;
  /** Snapshot hiển thị đa tiền tệ lúc tạo đơn (Pha 3): số tiền
   *  quy đổi theo tiền tệ khách đã chọn + tỉ giá VNĐ/1 đơn vị tại
   *  thời điểm đó. null khi khách để VNĐ. */
  display: { currency: string; amount: string; vndPerUnit: string } | null;
  paymegate: { checkoutUrl: string | null; currency: string; amount: string } | null;
  /** Dòng món của đơn (tên đã snapshot lúc tạo) — TRANG
   *  CHECKOUT hiện tóm tắt đơn từ đây. */
  items: { productName: string; variantName: string; quantity: number }[];
};

export type PuniWebOrderResult = PuniWebPayInfo & {
  productName: string;
  variantName: string;
  quantity: number;
};

/** Lỗi nghiệp vụ của luồng mua web — mang `code` kiểu ShopError
 *  phía bot để route dịch sang HTTP status nhất quán. */
function webShopError(code: string, message: string): Error {
  const e = new Error(message) as Error & { code?: string };
  e.code = code;
  return e;
}

/** Bản mirror của vietqrUrl phía bot (pay-config.ts): ảnh QR
 *  VietQR chứa sẵn số tiền + nội dung = mã đơn. */
export function puniVietqrUrl(cfg: PuniPayConfig, amountVnd: bigint, orderCode: string): string | null {
  if (!cfg.bankCode || !cfg.bankAccount) return null;
  const base = `https://img.vietqr.io/image/${encodeURIComponent(cfg.bankCode)}-${encodeURIComponent(cfg.bankAccount)}-compact2.png`;
  const qs = new URLSearchParams({ amount: amountVnd.toString(), addInfo: orderCode });
  if (cfg.bankHolder) qs.set("accountName", cfg.bankHolder);
  return `${base}?${qs.toString()}`;
}

export function puniSepayReady(cfg: PuniPayConfig): boolean {
  return cfg.enabled && cfg.bankCode.length > 0 && cfg.bankAccount.length > 0;
}
export function puniBoltcoinReady(cfg: PuniPayConfig): boolean {
  return cfg.boltcoin.enabled && cfg.boltcoin.hasApiKey && cfg.boltcoin.hasWebhookSecret && cfg.boltcoin.rateVndPerUsdt > 0;
}

/** Sentinel lưu ở cột payMethod cho đơn tạo ở luồng MỚI (chưa
 *  chọn cổng — khách chọn ở màn thanh toán). Cột là NOT NULL
 *  phía bot nên không để NULL được; mọi bề mặt đọc chuẩn hoá
 *  sentinel này về null. */
export const PUNI_PAY_METHOD_NONE = "NONE";

/** Chuẩn hoá payMethod đã lưu -> method thật hoặc null (chưa
 *  chọn cổng / giá trị lạ đều về null, fail-closed ở lớp hiển thị). */
export function normPuniPayMethod(m: string | null | undefined): "SEPAY" | "BOLTCOIN" | "PAYMEGATE" | null {
  return m === "SEPAY" || m === "BOLTCOIN" || m === "PAYMEGATE" ? m : null;
}

/** payMeta của đơn: tầng PHẲNG = artefacts của cổng ĐANG chọn
 *  (tương thích mọi reader cũ); kho `gateways` = artefacts của
 *  TỪNG cổng đã từng khởi tạo cho đơn này — đổi cổng không mất
 *  artefacts cũ, chọn lại cùng cổng thì dùng lại, KHÔNG tạo
 *  trùng yêu cầu ở cổng ngoài. */
export function parsePuniGateways(metaRaw: string | null | undefined): {
  flat: Record<string, unknown>;
  gateways: {
    BOLTCOIN?: Record<string, unknown>;
    PAYMEGATE?: Record<string, unknown>;
    /** Artefacts Boltcoin THEO TỪNG MẠNG (khoá = mã mạng nội
     *  bộ): mỗi mạng khách từng chọn có order riêng ở cổng —
     *  `BOLTCOIN` ở trên chỉ là artefacts của mạng ĐANG chọn
     *  (bản sao phẳng cho reader hiển thị). */
    BOLTCOIN_NETWORKS?: Record<string, Record<string, unknown>>;
  };
} {
  let flat: Record<string, unknown> = {};
  try { flat = metaRaw ? (JSON.parse(metaRaw) as Record<string, unknown>) : {}; } catch { flat = {}; }
  const gw = flat.gateways && typeof flat.gateways === "object"
    ? (flat.gateways as {
        BOLTCOIN?: Record<string, unknown>;
        PAYMEGATE?: Record<string, unknown>;
        BOLTCOIN_NETWORKS?: Record<string, Record<string, unknown>>;
      })
    : {};
  return { flat, gateways: gw };
}

/** Artefacts của 1 cổng thu-tiền-trước: ưu tiên kho `gateways`,
 *  fallback tầng phẳng (đơn tạo ở luồng cũ / qua giỏ hàng). */
export function puniGatewayArtifact(metaRaw: string | null | undefined, method: "BOLTCOIN" | "PAYMEGATE"): Record<string, unknown> | null {
  const { flat, gateways } = parsePuniGateways(metaRaw);
  const fromGw = gateways[method];
  if (fromGw && typeof fromGw === "object") return fromGw;
  if (method === "BOLTCOIN" && (typeof flat.paymentAddress === "string" || typeof flat.checkoutUrl === "string" || flat.cryptoAmount != null)) return flat;
  if (method === "PAYMEGATE" && flat.provider === "paymegate") return flat;
  return null;
}

/** Ảnh chụp cổng sẵn sàng cho màn thanh toán (dùng chung cho
 *  đơn catalog — boost có bản mirror trong puni-boost.ts). */
export async function puniMethodsSnapshot(cfg: PuniPayConfig): Promise<PuniPayMethods> {
  const { getPaymegateConfig } = await import("./paymegate");
  const pmg = await getPaymegateConfig().catch(() => null);
  return {
    sepay: puniSepayReady(cfg),
    boltcoin: puniBoltcoinReady(cfg),
    paymegate: !!pmg?.configured,
    networks: [...cfg.boltcoin.networks],
  };
}

/** API key Boltcoin đã giải mã (lưu mã hoá như webhook secret). */
async function getPuniBoltcoinApiKey(): Promise<string | null> {
  const raw = await getSettingRaw(getPuniPool(), PAY_SETTING_KEYS.boltcoinApiKey);
  if (!raw) return null;
  try {
    return decryptStockData(raw);
  } catch {
    return null;
  }
}

const PUNI_BOLTCOIN_API_NETWORK: Record<string, string> = {
  TRON: "TRC20", ETHEREUM: "ERC20", BSC: "BEP20",
  POLYGON: "POLYGON", SOLANA: "SOLANA", BASE: "BASE",
};

/** externalOrderId gửi sang Boltcoin cho 1 đơn shop: MÃ ĐƠN +
 *  hậu tố MẠNG ("PUNI100123-TRON", "BST100456-BSC"). Vì sao phải
 *  có hậu tố: API Boltcoin mỗi externalOrderId chỉ tạo được ĐÚNG
 *  1 order (trùng mã -> HTTP 400 "externalOrderId already
 *  exists" — xem hợp đồng ở lib/boltcoin.ts) và order đó khoá cứng
 *  theo mạng lúc tạo. Trước đây externalOrderId = mã đơn trần
 *  nên mạng ĐẦU TIÊN khách chọn là mạng duy nhất đơn có thể có —
 *  đổi mạng là create bị cổng từ chối, panel cứ hiện artefacts
 *  của mạng cũ (lỗi Tín báo 2026-12-02 23:24: "chọn mạng nào nó
 *  cũng hiện vậy"). Mỗi mạng một externalOrderId riêng -> mỗi
 *  mạng có order + địa chỉ + số USDT riêng thật ở cổng. */
export function puniBoltcoinExternalId(orderCode: string, network: string): string {
  return `${String(orderCode).trim().toUpperCase()}-${String(network).trim().toUpperCase()}`;
}

/** Tách externalOrderId của Boltcoin về { mã đơn, mạng }: nhận
 *  cả dạng MỚI có hậu tố mạng lẫn dạng CŨ trần (đơn tạo trước
 *  bản sửa này — network = null, webhook đi đường tương thích
 *  cũ). Hậu tố chỉ tính khi phần trước nó là mã đơn hợp lệ
 *  (PUNI/BST + số) và hậu tố thuộc danh sách mạng nội bộ. */
export function parsePuniBoltcoinExternalId(raw: string | null | undefined): { code: string; network: string | null } {
  const s = String(raw ?? "").trim().toUpperCase();
  const m = s.match(/^((?:PUNI|BST)\d{6,})-([A-Z]+)$/);
  if (m && (PUNI_BOLTCOIN_NETWORKS as readonly string[]).includes(m[2])) {
    return { code: m[1], network: m[2] };
  }
  return { code: s, network: null };
}

/** Artefacts Boltcoin của ĐÚNG 1 mạng trong payMeta: ưu tiên kho
 *  theo mạng `gateways.BOLTCOIN_NETWORKS`, lùi về artefacts cổng
 *  (gateways.BOLTCOIN / tầng phẳng) khi mạng của chúng khớp —
 *  tương thích đơn tạo trước khi có kho theo mạng. */
export function puniBoltcoinNetworkArtifact(
  metaRaw: string | null | undefined,
  network: string,
): Record<string, unknown> | null {
  const want = String(network || "").trim().toUpperCase();
  if (!want) return null;
  const { gateways } = parsePuniGateways(metaRaw);
  const byNet = gateways.BOLTCOIN_NETWORKS;
  if (byNet && typeof byNet === "object") {
    const hit = byNet[want];
    if (hit && typeof hit === "object") return hit;
  }
  const cur = puniGatewayArtifact(metaRaw, "BOLTCOIN");
  if (cur && String(cur.network || "").toUpperCase() === want) return cur;
  return null;
}

/** Tạo yêu cầu thanh toán Boltcoin cho 1 đơn web — mirror của
 *  boltcoinCreateOrder phía bot (cùng hợp đồng API + ký HMAC bằng
 *  webhook secret; notifyUrl trỏ về ĐÚNG webhook bot trên web vận
 *  hành này). Ném Error khi cổng lỗi — nơi gọi huỷ đơn vừa tạo
 *  (fail-closed như cancelPendingOrder phía bot: không để đơn
 *  treo chờ một đường tiền không tồn tại). */
export async function createPuniBoltcoinOrder(
  cfg: PuniPayConfig,
  input: { orderCode: string; payableVnd: bigint; network: string; orderDesc: string },
): Promise<{ orderToken: string; checkoutUrl: string | null; paymentAddress: string | null; cryptoAmount: string | null; externalOrderId: string }> {
  const apiKey = await getPuniBoltcoinApiKey();
  const webhookSecret = await getStoredBoltcoinWebhookSecret();
  if (!apiKey || !webhookSecret) throw webShopError("PAY_NOT_CONFIGURED", "Cổng USDT chưa được cấu hình đầy đủ.");
  const amountUsdt = Math.round((Number(input.payableVnd) / cfg.boltcoin.rateVndPerUsdt) * 1e6) / 1e6;
  if (!(amountUsdt >= 1)) throw webShopError("INVALID_INPUT", "Số tiền đơn dưới mức tối thiểu 1 USDT của cổng Boltcoin — chọn chuyển khoản ngân hàng giúp mình nhé.");
  // Mỗi mạng = 1 order riêng ở cổng (xem puniBoltcoinExternalId):
  // externalOrderId mang hậu tố mạng để đổi mạng tạo được order
  // của ĐÚNG mạng đó thay vì đụng mã của order mạng cũ.
  const externalOrderId = puniBoltcoinExternalId(input.orderCode, input.network);
  const body = {
    amount: amountUsdt,
    externalOrderId,
    network: PUNI_BOLTCOIN_API_NETWORK[input.network.toUpperCase()] || "TRC20",
    currency: "USDT",
    notifyUrl: "https://punistore.com/api/puni-store/webhooks/boltcoin",
    returnUrl: "https://punistore.com/orders",
    expiredMinutes: Math.min(60, Math.max(15, Math.floor(cfg.sessionMinutes) || 15)),
    orderDesc: input.orderDesc.slice(0, 200),
  };
  const rawBody = JSON.stringify(body);
  const ts = String(Date.now());
  const signature = crypto.createHmac("sha256", webhookSecret).update(`${ts}.${rawBody}`).digest("hex");
  let res: Response;
  try {
    res = await fetch(`${cfg.boltcoin.apiUrl}/api/v1/order/create`, {
      method: "POST",
      headers: {
        "X-Boltcoin-Key": apiKey,
        "X-Boltcoin-Timestamp": ts,
        "X-Boltcoin-Signature": signature,
        "X-BntPay-Key": apiKey,
        "X-BntPay-Timestamp": ts,
        "X-BntPay-Signature": signature,
        "Content-Type": "application/json",
      },
      body: rawBody,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw webShopError("GATEWAY_ERROR", `Cổng USDT lỗi mạng: ${String((e as Error)?.message || e).slice(0, 160)}`);
  }
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try { json = JSON.parse(text) as Record<string, unknown>; } catch { json = null; }
  if (!res.ok || (json && typeof json.code === "number" && json.code !== 200)) {
    throw webShopError("GATEWAY_ERROR", String((json as { message?: string } | null)?.message || `Cổng USDT trả lỗi (HTTP ${res.status}).`));
  }
  const data = (json && typeof json === "object" && "data" in json ? (json as { data: Record<string, unknown> }).data : json) as Record<string, unknown> | null;
  const payment = (data?.payment ?? {}) as { address?: string; amount?: unknown };
  return {
    orderToken: String(data?.orderToken || ""),
    checkoutUrl: typeof data?.checkoutUrl === "string" ? data.checkoutUrl : null,
    paymentAddress: typeof payment.address === "string" ? payment.address : null,
    cryptoAmount: payment.amount != null ? String(payment.amount) : null,
    externalOrderId,
  };
}

/** Tạo ĐƠN MUA TRỰC TIẾP trên web cho chính khách mang phiên —
 *  bản SQL của createPendingOrder + áp mã (applyPuniCouponToOrder
 *  có sẵn) + tạo yêu cầu Boltcoin khi chọn USDT. Mọi lỗi nghiệp vụ
 *  đều fail-closed: chưa trả tiền thì đơn không tồn tại (huỷ +
 *  nhả kho qua cancelPuniOrderBySelf — cùng lõi huỷ bot dùng). */
export async function createPuniWebOrder(input: {
  discordId: string;
  username: string;
  globalName?: string | null;
  variantId: string;
  quantity: number;
  couponCode?: string | null;
  memberRoleIds: string[];
  payMethod?: string | null;
  boltcoinNetwork?: string | null;
  /** Tiền tệ hiển thị khách đã chọn (cookie) — đơn lưu snapshot
   *  quy đổi; PayMeGate tạo đơn bằng đúng tiền tệ này. */
  displayCurrency?: string | null;
  /** Thông tin khách điền theo TRƯỜNG TUỲ CHỈNH của gói ngay
   *  trên form mua web (Tín lệnh 2026-12-03 19:38: đặt trên web
   *  thì có sẵn trường trước khi tạo đơn) — server lọc về đúng
   *  các trường gói đã định nghĩa + chặn thiếu trường bắt buộc
   *  ở đây, không tin client tự khai. */
  custom?: Record<string, unknown> | null;
}): Promise<PuniWebOrderResult> {
  const qty = Math.floor(Number(input.quantity));
  if (!Number.isInteger(qty) || qty < 1 || qty > 10) {
    throw webShopError("INVALID_INPUT", "Số lượng phải từ 1 đến 10.");
  }
  if (!input.variantId) throw webShopError("INVALID_INPUT", "Thiếu gói sản phẩm.");
  const cfg = await getPuniPayConfig();
  /* Luồng MỚI (2026-12-02): form mua KHÔNG chọn cổng nữa —
   * payMethod vắng = tạo đơn CHƯA chọn cổng (lưu sentinel NONE),
   * khách chọn ở màn thanh toán qua selectPuniWebPayMethod.
   * Luồng CŨ (giỏ hàng / Mini App truyền method) giữ nguyên:
   * khởi tạo artefacts của cổng ngay lúc tạo đơn. */
  const method: "SEPAY" | "BOLTCOIN" | "PAYMEGATE" | null = input.payMethod === "BOLTCOIN"
    ? "BOLTCOIN"
    : input.payMethod === "PAYMEGATE" ? "PAYMEGATE"
    : input.payMethod === "SEPAY" ? "SEPAY" : null;
  // PayMeGate là cổng của WEB (Setting web), tách hẳn 2 đường của
  // cổng bot ở trên: chưa cấu hình key -> coi như chưa mở.
  const { getPaymegateConfig } = await import("./paymegate");
  const pmgCfg = await getPaymegateConfig();
  if (method === "PAYMEGATE" && !pmgCfg?.configured) {
    throw webShopError("PAY_NOT_CONFIGURED", "Đường thanh toán thẻ/crypto đang tạm đóng — chọn chuyển khoản ngân hàng hoặc USDT nhé.");
  }
  if (method === null && !puniSepayReady(cfg) && !puniBoltcoinReady(cfg) && !pmgCfg?.configured) {
    throw webShopError("PAY_NOT_CONFIGURED", "Cổng thanh toán đang tạm đóng — quay lại sau ít phút nhé.");
  }
  if (method !== null && method !== "PAYMEGATE" && !puniSepayReady(cfg) && !puniBoltcoinReady(cfg)) {
    throw webShopError("PAY_NOT_CONFIGURED", "Cổng thanh toán đang tạm đóng — quay lại sau ít phút nhé.");
  }
  if (method === "SEPAY" && !puniSepayReady(cfg)) {
    throw webShopError("PAY_NOT_CONFIGURED", "Đường chuyển khoản ngân hàng đang tạm đóng — chọn USDT hoặc quay lại sau ít phút nhé.");
  }
  if (method === "BOLTCOIN" && !puniBoltcoinReady(cfg)) {
    throw webShopError("PAY_NOT_CONFIGURED", "Đường thanh toán USDT đang tạm đóng — chọn chuyển khoản ngân hàng hoặc quay lại sau ít phút nhé.");
  }
  const expiresAt = new Date(Date.now() + cfg.sessionMinutes * 60_000);

  const created = await withSerializableTx(async (c) => {
    // ensureUser (mirror upsert phía bot): tạo/cập nhật khách
    // Discord trong ĐÚNG bảng khách của bot.
    await c.query(
      `INSERT INTO "DiscordUser" (id, username, "globalName", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, now(), now())
       ON CONFLICT (id) DO UPDATE SET username = EXCLUDED.username,
         "globalName" = COALESCE(EXCLUDED."globalName", "DiscordUser"."globalName"),
         "updatedAt" = now()`,
      [input.discordId, input.username || input.discordId, input.globalName ?? null],
    );
    const v = await c.query(
      `SELECT v.id, v.name, v."priceVnd"::text AS "priceVnd", v.active, v."customFields", p.name AS "productName", p.active AS "productActive"
       FROM "Variant" v JOIN "Product" p ON p.id = v."productId" WHERE v.id = $1`,
      [input.variantId],
    );
    if (!v.rowCount) throw webShopError("VARIANT_NOT_FOUND", "Sản phẩm không tồn tại.");
    const variant = v.rows[0] as { id: string; name: string; priceVnd: string; active: boolean; customFields: string | null; productName: string; productActive: boolean };
    if (!variant.active || !variant.productActive) {
      throw webShopError("VARIANT_INACTIVE", "Sản phẩm đang tạm ngừng bán.");
    }
    // Trường tuỳ chỉnh: lọc dữ liệu khách gửi về đúng định nghĩa
    // của gói + chặn tạo đơn khi thiếu trường BẮT BUỘC (lớp
    // server — form web đã chặn trước ở client). Đủ thì đơn mang
    // sẵn customData + mốc hoàn tất, bot KHÔNG ping hỏi lại.
    const fieldDefs = parseCustomFieldDefs(variant.customFields);
    const customData = sanitizeCustomData(fieldDefs, input.custom ?? null);
    if (fieldDefs.length > 0) {
      const missing = missingRequiredFields(fieldDefs, customData);
      if (missing.length > 0) {
        throw webShopError("MISSING_INFO", `Thiếu thông tin bắt buộc: ${missing.map((m) => m.label).join(", ")} — điền vào form mua rồi tạo đơn lại nhé.`);
      }
    }
    const total = BigInt(variant.priceVnd) * BigInt(qty);
    const orderId = newId();
    const tmpCode = `PENDING-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    const ins = await c.query(
      `INSERT INTO "Order" (id, code, "userId", status, "totalVnd", "discountVnd", "expiresAt", "payMethod", "customData", "infoCompletedAt", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, 'AWAITING_PAYMENT', $4, 0, $5, $6, $7, CASE WHEN $8::boolean THEN now() ELSE NULL END, now(), now()) RETURNING seq`,
      [orderId, tmpCode, input.discordId, total.toString(), expiresAt, method ?? PUNI_PAY_METHOD_NONE, fieldDefs.length ? JSON.stringify(customData) : null, fieldDefs.length > 0],
    );
    const seq = Number((ins.rows[0] as { seq: number }).seq);
    const orderCode = `PUNI${100000 + seq}`;
    await c.query(`UPDATE "Order" SET code = $1, "updatedAt" = now() WHERE id = $2`, [orderCode, orderId]);
    // Giữ kho RESERVED — đúng luật bot: chọn AVAILABLE cũ nhất,
    // khoá dòng rồi claim; thiếu là huỷ cả transaction.
    const cand = await c.query(
      `SELECT id FROM "StockItem" WHERE "variantId" = $1 AND status = 'AVAILABLE' ORDER BY "createdAt" ASC LIMIT $2 FOR UPDATE`,
      [variant.id, qty],
    );
    const candCount = cand.rowCount ?? 0;
    if (candCount < qty) {
      throw webShopError("OUT_OF_STOCK", `Kho chỉ còn ${candCount} — không đủ ${qty} bạn cần.`);
    }
    const claim = await c.query(
      `UPDATE "StockItem" SET status = 'RESERVED', "orderId" = $1, "updatedAt" = now()
       WHERE id = ANY($2) AND status = 'AVAILABLE'`,
      [orderId, (cand.rows as { id: string }[]).map((r) => r.id)],
    );
    if (claim.rowCount !== qty) {
      throw webShopError("OUT_OF_STOCK", "Kho vừa có người giữ trước — thử lại giúp mình nhé.");
    }
    await c.query(
      `INSERT INTO "OrderItem" (id, "orderId", "variantId", "productName", "variantName", "priceVnd", quantity)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [newId(), orderId, variant.id, variant.productName, variant.name, variant.priceVnd, qty],
    );
    return { orderId, orderCode, total, productName: variant.productName, variantName: variant.name };
  });

  // Mã giảm giá: áp bằng ĐÚNG lõi coupon của hệ bot (đã có bản
  // SQL ở module này); áp lỗi -> HUỶ đơn vừa tạo (fail-closed như
  // /taodon: không để khách trả đủ tiền cho đơn định giảm giá).
  let discount = BigInt(0);
  if (input.couponCode && String(input.couponCode).trim()) {
    try {
      const applied = await applyPuniCouponToOrder(input.discordId, created.orderCode, input.couponCode, input.memberRoleIds);
      discount = BigInt(applied.discountVnd || "0");
    } catch (e) {
      await cancelPuniOrderBySelf(input.discordId, created.orderCode).catch(() => {});
      throw e;
    }
  }
  const payable = created.total - discount;

  /* Snapshot ĐA TIỀN TỆ (Pha 3): quy đổi số phải trả theo tiền tệ
   * khách đã chọn bằng snapshot tỉ giá hiện hành, lưu kèm tỉ giá
   * VNĐ/1 đơn vị để đối soát về sau. SePay vẫn thu đúng VNĐ,
   * Boltcoin vẫn USDT — snapshot chỉ là lớp hiển thị + là số tiền
   * tạo đơn PayMeGate. Thiếu tỉ giá: đơn thường vẫn đi tiếp
   * (display=null); đơn PayMeGate ngoại tệ thì fail-closed. */
  let display: PuniWebPayInfo["display"] = null;
  {
    const { isCurrencyCode, vndPerUnit, amountString } = await import("./money");
    const { getFxSnapshot } = await import("./fx");
    const want = (input.displayCurrency || "VND").toUpperCase();
    if (isCurrencyCode(want) && want !== "VND") {
      const fx = await getFxSnapshot().catch(() => null);
      const per = fx ? vndPerUnit(want, fx.rates) : null;
      if (per) {
        display = { currency: want, amount: amountString(Number(payable) / per, want), vndPerUnit: String(per) };
      }
    }
    if (method === "PAYMEGATE" && !display && isCurrencyCode(want) && want !== "VND") {
      await cancelPuniOrderBySelf(input.discordId, created.orderCode).catch(() => {});
      throw webShopError("GATEWAY_ERROR", "Chưa lấy được tỉ giá để tạo đơn ngoại tệ — thử lại sau ít phút hoặc thanh toán bằng VNĐ nhé.");
    }
    if (display) {
      await ensureOrderFxColumns().catch(() => {});
      const p = getPuniPool();
      await p.query(
        `UPDATE "Order" SET "displayCurrency" = $1, "displayAmount" = $2, "fxRateVndPerUnit" = $3, "updatedAt" = now() WHERE id = $4`,
        [display.currency, display.amount, display.vndPerUnit, created.orderId],
      ).catch(() => {});
    }
  }

  // USDT: tạo yêu cầu ở cổng + gắn payMeta (webhook đối chiếu
  // cryptoAmount trong này); cổng lỗi -> huỷ đơn (không treo đơn
  // chờ một đường tiền không tồn tại).
  let boltcoin: PuniWebPayInfo["boltcoin"] = null;
  if (method === "BOLTCOIN") {
    const network = input.boltcoinNetwork && cfg.boltcoin.networks.includes(input.boltcoinNetwork.toUpperCase())
      ? input.boltcoinNetwork.toUpperCase()
      : cfg.boltcoin.networks[0];
    try {
      const made = await createPuniBoltcoinOrder(cfg, {
        orderCode: created.orderCode,
        payableVnd: payable,
        network,
        orderDesc: `${created.productName} (${created.variantName}) x${qty}`,
      });
      if (!made.checkoutUrl && !made.paymentAddress) {
        throw webShopError("GATEWAY_ERROR", "Cổng USDT không trả về địa chỉ thanh toán — thử lại sau ít phút hoặc chọn chuyển khoản ngân hàng.");
      }
      const artifact = {
        orderToken: made.orderToken || null,
        cryptoAmount: made.cryptoAmount ?? null,
        paymentAddress: made.paymentAddress,
        network,
        checkoutUrl: made.checkoutUrl,
        externalOrderId: made.externalOrderId,
      };
      // Phẳng (reader cũ) + kho gateways (đổi cổng/chọn lại) +
      // kho THEO MẠNG (đổi mạng chọn lại đúng order của mạng đó).
      const meta = { ...artifact, gateways: { BOLTCOIN: artifact, BOLTCOIN_NETWORKS: { [network]: artifact } } };
      const p = getPuniPool();
      await p.query(`UPDATE "Order" SET "payMeta" = $1, "updatedAt" = now() WHERE id = $2`, [JSON.stringify(meta), created.orderId]);
      boltcoin = {
        checkoutUrl: made.checkoutUrl,
        paymentAddress: made.paymentAddress,
        cryptoAmount: made.cryptoAmount,
        network,
        qrPayload: made.checkoutUrl || made.paymentAddress,
      };
    } catch (e) {
      await cancelPuniOrderBySelf(input.discordId, created.orderCode).catch(() => {});
      throw e;
    }
  }

  /* PayMeGate: tạo order ở cổng bằng ĐÚNG tiền tệ khách đã chọn
   * (hoặc VNĐ khi khách để VNĐ) + gắn payMeta (orderUUID để
   * webhook đối soát). Cổng lỗi -> huỷ đơn như đường USDT. LƯU Ý
   * API tạo order KHÔNG có idempotency: chỉ gọi đúng 1 lần ở đây,
   * lỗi mạng sau khi cổng đã tạo order là rủi ro đã biết — đơn
   * phía shop bị huỷ, order phía cổng tự hết hạn. */
  let paymegate: PuniWebPayInfo["paymegate"] = null;
  if (method === "PAYMEGATE" && pmgCfg) {
    const { pmgCreateOrder } = await import("./paymegate");
    const chargeCurrency = display?.currency ?? "VND";
    const chargeAmount = display?.amount ?? payable.toString();
    try {
      const made = await pmgCreateOrder(pmgCfg, {
        amount: chargeAmount,
        currency: chargeCurrency,
        externalId: created.orderCode,
        // PayMeGate bắt buộc email khách; phiên web Discord không
        // có email -> dùng địa chỉ theo mã đơn trên domain của shop
        // (khách nhận link checkout trực tiếp trên web, không qua mail).
        customerEmail: `order.${created.orderCode.toLowerCase()}@punistore.com`,
        customerName: input.username || undefined,
        description: `${created.productName} (${created.variantName}) x${qty}`,
        backUrl: "https://punistore.com/orders",
        expiresAt: expiresAt.toISOString(),
        metadata: { orderCode: created.orderCode },
      });
      if (!made.checkoutUrl) {
        throw webShopError("GATEWAY_ERROR", "Cổng thẻ/crypto không trả về trang thanh toán — thử lại sau ít phút hoặc chọn đường khác nhé.");
      }
      const artifact = {
        provider: "paymegate",
        orderUUID: made.orderUUID,
        checkoutUrl: made.checkoutUrl,
        currency: chargeCurrency,
        amount: chargeAmount,
      };
      const meta = { ...artifact, gateways: { PAYMEGATE: artifact } };
      const p = getPuniPool();
      await p.query(`UPDATE "Order" SET "payMeta" = $1, "updatedAt" = now() WHERE id = $2`, [JSON.stringify(meta), created.orderId]);
      paymegate = { checkoutUrl: made.checkoutUrl, currency: chargeCurrency, amount: chargeAmount };
    } catch (e) {
      await cancelPuniOrderBySelf(input.discordId, created.orderCode).catch(() => {});
      throw e;
    }
  }

  return {
    orderCode: created.orderCode,
    productName: created.productName,
    variantName: created.variantName,
    quantity: qty,
    status: "AWAITING_PAYMENT",
    payMethod: method,
    methods: {
      sepay: puniSepayReady(cfg),
      boltcoin: puniBoltcoinReady(cfg),
      paymegate: !!pmgCfg?.configured,
      networks: [...cfg.boltcoin.networks],
    },
    display,
    paymegate,
    totalVnd: created.total.toString(),
    discountVnd: discount.toString(),
    payableVnd: payable.toString(),
    expiresAt: expiresAt.toISOString(),
    sepay: method === "SEPAY"
      ? {
          bankCode: cfg.bankCode,
          bankAccount: cfg.bankAccount,
          bankHolder: cfg.bankHolder,
          content: created.orderCode,
          qrUrl: puniVietqrUrl(cfg, payable, created.orderCode),
        }
      : null,
    boltcoin,
    items: [{ productName: created.productName, variantName: created.variantName, quantity: qty }],
  };
}

/** Thông tin thanh toán của 1 đơn CỦA CHÍNH KHÁCH (để trang web
 *  hiện lại hướng dẫn trả tiền khi khách quay lại đơn đang chờ) —
 *  không phải đơn của mình / không tồn tại -> null. Chỉ dựng khi
 *  đơn còn AWAITING_PAYMENT; trạng thái khác chỉ trả trạng thái. */
export async function getPuniWebPayInfo(discordId: string, code: string): Promise<PuniWebPayInfo | null> {
  const clean = (code || "").trim().toUpperCase();
  if (!/^PUNI\d{6,}$/.test(clean)) return null;
  await ensureOrderFxColumns().catch(() => {});
  const p = getPuniPool();
  const r = await p.query(
    `SELECT id, status::text AS status, "payMethod", "payMeta", "totalVnd"::text AS "totalVnd",
            "discountVnd"::text AS "discountVnd", "expiresAt",
            "displayCurrency", "displayAmount", "fxRateVndPerUnit"
     FROM "Order" WHERE code = $1 AND "userId" = $2`,
    [clean, discordId],
  );
  if (!r.rowCount) return null;
  const o = r.rows[0] as {
    id: number;
    status: string; payMethod: string | null; payMeta: string | null;
    totalVnd: string; discountVnd: string; expiresAt: Date | null;
    displayCurrency: string | null; displayAmount: string | null; fxRateVndPerUnit: string | null;
  };
  const itemRows = await p.query(
    `SELECT "productName", "variantName", quantity FROM "OrderItem" WHERE "orderId" = $1 ORDER BY id ASC`,
    [o.id],
  ).catch(() => ({ rows: [] as any[] }));
  const items = (itemRows.rows as any[]).map((it) => ({
    productName: String(it.productName || ""),
    variantName: String(it.variantName || ""),
    quantity: Number(it.quantity || 1),
  }));
  const total = BigInt(o.totalVnd || "0");
  const discount = BigInt(o.discountVnd || "0");
  const payable = total - discount;
  const method = normPuniPayMethod(o.payMethod);
  const base: PuniWebPayInfo = {
    orderCode: clean,
    status: o.status,
    payMethod: method,
    methods: null,
    totalVnd: total.toString(),
    discountVnd: discount.toString(),
    payableVnd: payable.toString(),
    expiresAt: o.expiresAt ? new Date(o.expiresAt).toISOString() : null,
    sepay: null,
    boltcoin: null,
    display: o.displayCurrency && o.displayAmount
      ? { currency: o.displayCurrency, amount: o.displayAmount, vndPerUnit: o.fxRateVndPerUnit || "" }
      : null,
    paymegate: null,
    items,
  };
  if (o.status !== "AWAITING_PAYMENT") return base;
  const cfg = await getPuniPayConfig();
  base.methods = await puniMethodsSnapshot(cfg);
  if (method === "PAYMEGATE") {
    const meta = puniGatewayArtifact(o.payMeta, "PAYMEGATE") ?? {};
    base.paymegate = {
      checkoutUrl: typeof meta.checkoutUrl === "string" ? meta.checkoutUrl : null,
      currency: typeof meta.currency === "string" ? meta.currency : (o.displayCurrency || "VND"),
      amount: typeof meta.amount === "string" ? meta.amount : (o.displayAmount || payable.toString()),
    };
    return base;
  }
  if (method === "BOLTCOIN") {
    const meta = puniGatewayArtifact(o.payMeta, "BOLTCOIN") ?? {};
    base.boltcoin = {
      checkoutUrl: typeof meta.checkoutUrl === "string" ? meta.checkoutUrl : null,
      paymentAddress: typeof meta.paymentAddress === "string" ? meta.paymentAddress : null,
      cryptoAmount: meta.cryptoAmount != null ? String(meta.cryptoAmount) : null,
      network: typeof meta.network === "string" ? meta.network : null,
      qrPayload: (typeof meta.checkoutUrl === "string" ? meta.checkoutUrl : null) || (typeof meta.paymentAddress === "string" ? meta.paymentAddress : null),
    };
    return base;
  }
  if (method === "SEPAY") {
    base.sepay = {
      bankCode: cfg.bankCode,
      bankAccount: cfg.bankAccount,
      bankHolder: cfg.bankHolder,
      content: clean,
      qrUrl: puniVietqrUrl(cfg, payable, clean),
    };
  }
  return base;
}

/** CHỌN CỔNG Ở MÀN THANH TOÁN (luồng mới): đơn của CHÍNH khách,
 *  còn AWAITING_PAYMENT + chưa hết hạn mới chọn được. Chọn cổng
 *  nào thì KHỞI TẠO artefacts của cổng đó NGAY (Boltcoin: tạo yêu
 *  cầu USDT; PayMeGate: tạo order hosted) — trừ khi cổng đó đã
 *  có artefacts trong kho `gateways` của payMeta thì DÙNG LẠI
 *  (chọn lại cùng cổng / đổi qua đổi lại không tạo trùng ở cổng
 *  ngoài). SePay không có artefacts ngoài (nội dung CK = mã đơn)
 *  nên chỉ đổi payMethod. Cổng lỗi -> ném lỗi, payMethod GIỮ
 *  NGUYÊN (fail-closed: không để đơn trỏ vào đường tiền không
 *  tồn tại). Đơn không phải của khách / không tồn tại -> null. */
export async function selectPuniWebPayMethod(input: {
  discordId: string;
  code: string;
  method: string;
  network?: string | null;
}): Promise<PuniWebPayInfo | null> {
  const clean = (input.code || "").trim().toUpperCase();
  if (!/^PUNI\d{6,}$/.test(clean)) return null;
  const method = normPuniPayMethod(input.method);
  if (!method) throw webShopError("INVALID_INPUT", "Cổng thanh toán không hợp lệ.");
  await ensureOrderFxColumns().catch(() => {});
  const p = getPuniPool();
  const r = await p.query(
    `SELECT id, status::text AS status, "payMethod", "payMeta", "totalVnd"::text AS "totalVnd",
            "discountVnd"::text AS "discountVnd", "expiresAt", "displayCurrency", "displayAmount"
     FROM "Order" WHERE code = $1 AND "userId" = $2`,
    [clean, input.discordId],
  );
  if (!r.rowCount) return null;
  const o = r.rows[0] as {
    id: string; status: string; payMethod: string | null; payMeta: string | null;
    totalVnd: string; discountVnd: string; expiresAt: Date | null;
    displayCurrency: string | null; displayAmount: string | null;
  };
  if (o.status !== "AWAITING_PAYMENT") {
    throw webShopError("ORDER_NOT_PAYABLE", "Đơn không còn chờ thanh toán — không chọn cổng được nữa.");
  }
  if (o.expiresAt && new Date(o.expiresAt).getTime() <= Date.now()) {
    throw webShopError("ORDER_EXPIRED", "Đơn đã hết hạn thanh toán — tạo đơn mới giúp mình nhé.");
  }
  const cfg = await getPuniPayConfig();
  const payable = BigInt(o.totalVnd || "0") - BigInt(o.discountVnd || "0");
  const { flat, gateways } = parsePuniGateways(o.payMeta);
  let newFlat: Record<string, unknown> = {};

  const firstItemDesc = async (): Promise<string> => {
    const it = await p.query(
      `SELECT "productName", "variantName", quantity FROM "OrderItem" WHERE "orderId" = $1 ORDER BY id ASC LIMIT 1`,
      [o.id],
    );
    const item = it.rows[0] as { productName: string; variantName: string; quantity: number } | undefined;
    return item ? `${item.productName} (${item.variantName}) x${item.quantity}` : clean;
  };

  if (method === "SEPAY") {
    if (!puniSepayReady(cfg)) {
      throw webShopError("PAY_NOT_CONFIGURED", "Đường chuyển khoản ngân hàng đang tạm đóng — chọn cổng khác nhé.");
    }
    // SePay không có artefacts: tầng phẳng để trống (giữ gateways).
  } else if (method === "BOLTCOIN") {
    if (!puniBoltcoinReady(cfg)) {
      throw webShopError("PAY_NOT_CONFIGURED", "Đường thanh toán USDT đang tạm đóng — chọn cổng khác nhé.");
    }
    const wantNet = input.network && cfg.boltcoin.networks.includes(input.network.toUpperCase())
      ? input.network.toUpperCase()
      : null;
    const current = puniGatewayArtifact(o.payMeta, "BOLTCOIN");
    // Mạng đích: khách vừa chọn > mạng của artefacts đang hiện
    // > mạng đầu trong cấu hình. Artefacts tra THEO MẠNG trong
    // kho BOLTCOIN_NETWORKS: mạng nào đã tạo order ở cổng thì
    // dùng lại đúng order của mạng đó (không tạo trùng), mạng
    // chưa có thì tạo mới bằng externalOrderId mang hậu tố
    // mạng — TRƯỚC BẢN SỬA NÀY, create lại luôn đụng external
    // OrderId của mạng đầu tiên nên cổng từ chối (400) và panel
    // kẹt ở artefacts mạng cũ.
    const network = wantNet
      || (typeof current?.network === "string" && cfg.boltcoin.networks.includes(current.network) ? current.network : cfg.boltcoin.networks[0]);
    const byNet: Record<string, Record<string, unknown>> = { ...(gateways.BOLTCOIN_NETWORKS ?? {}) };
    if (!Object.keys(byNet).length && current && typeof current.network === "string" && current.network) {
      byNet[current.network.toUpperCase()] = current;
    }
    const forNet = byNet[network];
    if (forNet && (forNet.paymentAddress || forNet.checkoutUrl)) {
      newFlat = forNet;
    } else {
      const made = await createPuniBoltcoinOrder(cfg, {
        orderCode: clean,
        payableVnd: payable,
        network,
        orderDesc: await firstItemDesc(),
      });
      if (!made.checkoutUrl && !made.paymentAddress) {
        throw webShopError("GATEWAY_ERROR", "Cổng USDT không trả về địa chỉ thanh toán — thử lại sau ít phút hoặc chọn cổng khác nhé.");
      }
      newFlat = {
        orderToken: made.orderToken || null,
        cryptoAmount: made.cryptoAmount ?? null,
        paymentAddress: made.paymentAddress,
        network,
        checkoutUrl: made.checkoutUrl,
        externalOrderId: made.externalOrderId,
      };
      byNet[network] = newFlat;
    }
    gateways.BOLTCOIN = newFlat;
    gateways.BOLTCOIN_NETWORKS = byNet;
  } else {
    const { getPaymegateConfig, pmgCreateOrder } = await import("./paymegate");
    const pmgCfg = await getPaymegateConfig();
    if (!pmgCfg.configured) {
      throw webShopError("PAY_NOT_CONFIGURED", "Đường thanh toán thẻ/crypto đang tạm đóng — chọn cổng khác nhé.");
    }
    const existing = puniGatewayArtifact(o.payMeta, "PAYMEGATE");
    if (existing && typeof existing.checkoutUrl === "string" && existing.checkoutUrl) {
      newFlat = existing;
      gateways.PAYMEGATE = existing;
    } else {
      // Số tiền tạo order = SNAPSHOT hiển thị đã lưu lúc tạo đơn
      // (đúng tỉ giá thời điểm mua) — không tính lại theo tỉ giá sống.
      const chargeCurrency = o.displayCurrency || "VND";
      const chargeAmount = o.displayAmount || payable.toString();
      const made = await pmgCreateOrder(pmgCfg, {
        amount: chargeAmount,
        currency: chargeCurrency,
        externalId: clean,
        customerEmail: `order.${clean.toLowerCase()}@punistore.com`,
        description: await firstItemDesc(),
        backUrl: "https://punistore.com/orders",
        expiresAt: o.expiresAt ? new Date(o.expiresAt).toISOString() : undefined,
        metadata: { orderCode: clean },
      });
      if (!made.checkoutUrl) {
        throw webShopError("GATEWAY_ERROR", "Cổng thẻ/crypto không trả về trang thanh toán — thử lại sau ít phút hoặc chọn cổng khác nhé.");
      }
      newFlat = {
        provider: "paymegate",
        orderUUID: made.orderUUID,
        checkoutUrl: made.checkoutUrl,
        currency: chargeCurrency,
        amount: chargeAmount,
      };
      gateways.PAYMEGATE = newFlat;
    }
  }

  const meta = { ...newFlat, gateways };
  await p.query(
    `UPDATE "Order" SET "payMethod" = $1, "payMeta" = $2, "updatedAt" = now() WHERE id = $3`,
    [method, JSON.stringify(meta), o.id],
  );
  return getPuniWebPayInfo(input.discordId, clean);
}

// =====================================================================
// YÊU THÍCH + CHUÔNG BÁO GIÁ ở trang chi tiết CÔNG KHAI (Tín lệnh
// 2026-12-03 18:08 + hệ quả mail tự động 18:09): trên card hero
// của mọi trang chi tiết có 2 nút icon — TIM (yêu thích) và CHUÔNG
// (đăng ký nhận thông báo khi giá của đúng sản phẩm đó thay đổi).
// Trạng thái lưu bền theo (discordId, entityType, entityId) ngay
// trong DB puni_store này. Khi giá THẬT SỰ đổi ở một đường ghi
// giá (đồng bộ decor từ nguồn, admin sửa giá catalog/gói boost/
// gói trang trí), lib/price-alerts quạt ra: mỗi khách đã bật
// chuông nhận ĐÚNG 1 dòng UserPriceAlert (hiện trong chuông thông
// báo của khu tài khoản qua bundle hỗ trợ + đếm vào badge) và 1
// email tự động (gửi qua lib/customer-mail, kết quả ghi lại ở
// mailStatus của chính dòng alert để đối soát).
// entityType: "product" = sản phẩm catalog (bảng Product/Variant
// ở DB này) · "decor" = món trang trí (PremiumProduct phía web) ·
// "boost" = trang Boost duy nhất, entityId cố định "hub" (chuông
// theo dõi MỌI gói) · "collection" = bộ sưu tập decor (chỉ có
// yêu thích — bộ không có giá riêng nên không có chuông giá).
// Chống trùng: UNIQUE(userId, entityType, entityId, batchId) —
// một lượt đổi giá (1 batch: 1 lượt sync hoặc 1 lần sửa tay) chỉ
// sinh 1 alert cho mỗi khách × sản phẩm.
// =====================================================================

export type PuniSocialEntityType = "product" | "decor" | "boost" | "collection";

const SOCIAL_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "ProductFavorite" (
     id TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "entityType" TEXT NOT NULL, "entityId" TEXT NOT NULL,
     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ProductFavorite_user_entity_key" ON "ProductFavorite"("userId", "entityType", "entityId")`,
  `CREATE TABLE IF NOT EXISTS "PriceWatch" (
     id TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "entityType" TEXT NOT NULL, "entityId" TEXT NOT NULL,
     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PriceWatch_user_entity_key" ON "PriceWatch"("userId", "entityType", "entityId")`,
  `CREATE INDEX IF NOT EXISTS "PriceWatch_entity_idx" ON "PriceWatch"("entityType", "entityId")`,
  `CREATE TABLE IF NOT EXISTS "UserPriceAlert" (
     id TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "entityType" TEXT NOT NULL, "entityId" TEXT NOT NULL,
     "productName" TEXT NOT NULL, "oldPrice" BIGINT NOT NULL, "newPrice" BIGINT NOT NULL,
     "productUrl" TEXT NOT NULL, "batchId" TEXT NOT NULL,
     read BOOLEAN NOT NULL DEFAULT false, "mailStatus" TEXT, "mailReason" TEXT,
     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "UserPriceAlert_dedupe_key" ON "UserPriceAlert"("userId", "entityType", "entityId", "batchId")`,
  `CREATE INDEX IF NOT EXISTS "UserPriceAlert_user_created_idx" ON "UserPriceAlert"("userId", "createdAt" DESC)`,
];

let socialTablesReady = false;
export async function ensurePuniSocialTables(): Promise<void> {
  if (socialTablesReady) return;
  const p = getPuniPool();
  for (const sql of SOCIAL_DDL) await p.query(sql);
  socialTablesReady = true;
}

const SOCIAL_ENTITY_TYPES = new Set<string>(["product", "decor", "boost", "collection"]);

/** Chuẩn hoá cặp (entityType, entityId) từ client: loại lạ ->
 *  null (route trả 400); entityId cắt 80 ký tự như các khoá khác. */
export function cleanSocialEntity(entityTypeRaw: unknown, entityIdRaw: unknown): { entityType: PuniSocialEntityType; entityId: string } | null {
  const entityType = cleanText(entityTypeRaw, 20);
  const entityId = cleanText(entityIdRaw, 80);
  if (!SOCIAL_ENTITY_TYPES.has(entityType) || !entityId) return null;
  return { entityType: entityType as PuniSocialEntityType, entityId };
}

export async function getPuniSocialState(
  discordId: string,
  entityType: PuniSocialEntityType,
  entityId: string,
): Promise<{ favorite: boolean; watching: boolean }> {
  await ensurePuniSocialTables();
  const p = getPuniPool();
  const [f, w] = await Promise.all([
    p.query(`SELECT id FROM "ProductFavorite" WHERE "userId"=$1 AND "entityType"=$2 AND "entityId"=$3`, [discordId, entityType, entityId]),
    p.query(`SELECT id FROM "PriceWatch" WHERE "userId"=$1 AND "entityType"=$2 AND "entityId"=$3`, [discordId, entityType, entityId]),
  ]);
  return { favorite: (f.rowCount ?? 0) > 0, watching: (w.rowCount ?? 0) > 0 };
}

/** Danh sách entity khách đã THẢ TIM (mới nhất trước, tối đa
 *  24) — cho mục "Sản phẩm yêu thích" ở trang chủ (Tín lệnh
 *  2026-12-04 14:18). Lỗi đọc -> mảng rỗng (mục tự ẩn). */
export async function listPuniFavoriteEntities(discordId: string): Promise<{ entityType: PuniSocialEntityType; entityId: string }[]> {
  try {
    await ensurePuniSocialTables();
    const p = getPuniPool();
    const r = await p.query(
      `SELECT "entityType", "entityId" FROM "ProductFavorite" WHERE "userId"=$1 ORDER BY "createdAt" DESC LIMIT 24`,
      [discordId],
    );
    return r.rows.map((x: { entityType: string; entityId: string }) => ({ entityType: x.entityType as PuniSocialEntityType, entityId: String(x.entityId) }));
  } catch {
    return [];
  }
}

export async function setPuniFavorite(
  discordId: string,
  entityType: PuniSocialEntityType,
  entityId: string,
  on: boolean,
): Promise<{ favorite: boolean }> {
  await ensurePuniSocialTables();
  const p = getPuniPool();
  if (on) {
    await p.query(
      `INSERT INTO "ProductFavorite" (id, "userId", "entityType", "entityId", "createdAt") VALUES ($1,$2,$3,$4,now())
       ON CONFLICT ("userId", "entityType", "entityId") DO NOTHING`,
      [newId(), discordId, entityType, entityId],
    );
  } else {
    await p.query(`DELETE FROM "ProductFavorite" WHERE "userId"=$1 AND "entityType"=$2 AND "entityId"=$3`, [discordId, entityType, entityId]);
  }
  return { favorite: on };
}

export async function setPuniPriceWatch(
  discordId: string,
  entityType: PuniSocialEntityType,
  entityId: string,
  on: boolean,
): Promise<{ watching: boolean }> {
  await ensurePuniSocialTables();
  const p = getPuniPool();
  if (on) {
    await p.query(
      `INSERT INTO "PriceWatch" (id, "userId", "entityType", "entityId", "createdAt") VALUES ($1,$2,$3,$4,now())
       ON CONFLICT ("userId", "entityType", "entityId") DO NOTHING`,
      [newId(), discordId, entityType, entityId],
    );
  } else {
    await p.query(`DELETE FROM "PriceWatch" WHERE "userId"=$1 AND "entityType"=$2 AND "entityId"=$3`, [discordId, entityType, entityId]);
  }
  return { watching: on };
}

/** Mọi discordId đã bật chuông cho ĐÚNG thực thể này (đường quạt
 *  thông báo khi giá đổi gọi — lib/price-alerts). */
export async function listPuniPriceWatchers(entityType: PuniSocialEntityType, entityId: string): Promise<string[]> {
  await ensurePuniSocialTables();
  const p = getPuniPool();
  const r = await p.query(`SELECT "userId" FROM "PriceWatch" WHERE "entityType"=$1 AND "entityId"=$2`, [entityType, entityId]);
  return (r.rows as { userId: string }[]).map((x) => String(x.userId));
}

export interface PuniPriceAlertRow {
  id: string; entityType: string; entityId: string; productName: string;
  oldPrice: number; newPrice: number; productUrl: string; read: boolean; createdAt: string;
  /** Kết quả gửi email tự động của alert này (SENT/FAILED/
   *  SKIPPED/OFF + lý do) — cho đối soát, chuông web không
   *  bắt buộc dùng. */
  mailStatus?: string | null;
  mailReason?: string | null;
}

/** Ghi 1 cảnh báo đổi giá cho 1 khách — TRÙNG (khách × sản phẩm ×
 *  batch) thì KHÔNG ghi thêm và trả null: đây là khoá chống gửi
 *  trùng của cả thông báo chuông lẫn email (chỉ khi hàm này trả
 *  về dòng mới thì lib/price-alerts mới gửi mail). */
export async function recordPuniPriceAlert(input: {
  discordId: string; entityType: PuniSocialEntityType; entityId: string;
  productName: string; oldPrice: number; newPrice: number; productUrl: string; batchId: string;
}): Promise<PuniPriceAlertRow | null> {
  await ensurePuniSocialTables();
  const p = getPuniPool();
  const id = newId();
  const r = await p.query(
    `INSERT INTO "UserPriceAlert" (id, "userId", "entityType", "entityId", "productName", "oldPrice", "newPrice", "productUrl", "batchId", "createdAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
     ON CONFLICT ("userId", "entityType", "entityId", "batchId") DO NOTHING
     RETURNING id, "createdAt"`,
    [id, input.discordId, input.entityType, input.entityId, input.productName.slice(0, 200), Math.round(input.oldPrice), Math.round(input.newPrice), input.productUrl.slice(0, 300), input.batchId.slice(0, 80)],
  );
  if (!r.rowCount) return null;
  const row = (r.rows as { id: string; createdAt: unknown }[])[0];
  return {
    id: String(row.id), entityType: input.entityType, entityId: input.entityId, productName: input.productName,
    oldPrice: Math.round(input.oldPrice), newPrice: Math.round(input.newPrice), productUrl: input.productUrl,
    read: false, createdAt: isoOf(row.createdAt),
  };
}

/** Ghi kết quả gửi email của 1 alert (SENT/FAILED/SKIPPED + lý do
 *  rút gọn) để admin/khách đối soát — lib/price-alerts gọi sau
 *  khi sendCustomerMail trả kết quả. */
export async function updatePuniPriceAlertMail(alertId: string, status: string, reason?: string | null): Promise<void> {
  await ensurePuniSocialTables();
  const p = getPuniPool();
  await p.query(`UPDATE "UserPriceAlert" SET "mailStatus"=$2, "mailReason"=$3 WHERE id=$1`, [alertId, status.slice(0, 10), reason ? reason.slice(0, 255) : null]);
}

export async function listPuniPriceAlerts(discordId: string, limit = 20): Promise<PuniPriceAlertRow[]> {
  await ensurePuniSocialTables();
  const p = getPuniPool();
  const r = await p.query(
    `SELECT * FROM "UserPriceAlert" WHERE "userId"=$1 ORDER BY "createdAt" DESC LIMIT $2`,
    [discordId, Math.max(1, Math.min(50, limit))],
  );
  return (r.rows as Record<string, unknown>[]).map((x) => ({
    id: String(x.id), entityType: String(x.entityType), entityId: String(x.entityId), productName: String(x.productName),
    oldPrice: Number(x.oldPrice) || 0, newPrice: Number(x.newPrice) || 0, productUrl: String(x.productUrl),
    read: !!x.read, createdAt: isoOf(x.createdAt),
    mailStatus: x.mailStatus != null ? String(x.mailStatus) : null,
    mailReason: x.mailReason != null ? String(x.mailReason) : null,
  }));
}

/** Đánh dấu đã đọc các cảnh báo giá của chính khách (mở chuông /
 *  trang thông báo) — id lạ bỏ qua lặng lẽ, ghi trùng idempotent. */
export async function markPuniPriceAlertsRead(discordId: string, idsRaw: unknown): Promise<{ marked: number }> {
  await ensurePuniSocialTables();
  const p = getPuniPool();
  const ids = Array.isArray(idsRaw)
    ? [...new Set(idsRaw.map((x) => cleanText(x, 40)).filter(Boolean))].slice(0, 50)
    : [];
  if (!ids.length) return { marked: 0 };
  const r = await p.query(
    `UPDATE "UserPriceAlert" SET read=true WHERE "userId"=$1 AND id = ANY($2) AND read=false`,
    [discordId, ids],
  );
  return { marked: r.rowCount ?? 0 };
}

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "./db";
import { decryptSecret } from "./secret-box";
import { getSettings } from "./settings";
import type { Provider } from "@prisma/client";

/**
 * Client SubSavr (nguồn Trang trí Discord — Phase B2, lệnh Tín: thêm
 * nguồn SubSavr thay dần CheapCord). Đối chiếu tài liệu chính thức
 * subsavr.store/reseller-api-docs (đã đọc ở dự án top-up, kiểm chứng
 * lại với driver ở đó):
 * - Base: https://subsavr.store/api/reseller/v1 — auth
 *   `Authorization: Bearer <apiKey>`, JSON, timeout 30s.
 * - Tiền: EUR cents (unit_eur_cents / balance_eur_cents /
 *   total_eur_cents). Quy đổi giá vốn EUR -> USD cents theo tỉ giá CỐ
 *   ĐỊNH EUR_USD_RATE = 1.08 (tiền lệ driver top-up): lib/rates.ts của
 *   Puni Store CHỈ quản USD/USDT (FX_BASE_CODES) — EUR đã bị loại khỏi
 *   danh sách quản trị từ 2026-11-22, key rate_eur chỉ còn là legacy
 *   không ai đồng bộ nữa, nên KHÔNG có tỉ giá EUR đang sống để dùng.
 * - Lỗi: body { error: "<code>", message }; HTTP dứt điểm
 *   400/401/403/404/409; 429/503/mạng = tạm thời. Mã lỗi chuẩn hoá
 *   "SUBSAVR_<CODE>" (vd SUBSAVR_NOT_FOUND, SUBSAVR_INSUFFICIENT_BALANCE).
 * - Idempotency: request_id = UUID v4 xác định từ
 *   sha256("subsavr:<orderCode>-<itemIndex>"); trước khi tạo đơn phải
 *   GET /orders/{request_id}, chỉ khi SUBSAVR_NOT_FOUND mới quote+tạo.
 *
 * NƠI LƯU KHOÁ (quyết định B2): API key + apiUrl lưu ở dòng Provider
 * driver "SUBSAVR" (Provider.apiKey) — ĐÚNG chuẩn mọi nguồn trong
 * Puni Store (CheapCord cũng vậy; sync/orders/poll đều đọc qua Provider).
 * Settings CHỈ giữ: subsavr_enabled, markup, và subsavr_webhook_secret
 * (Provider không có cột cho khoá ký webhook; khoá chứa "secret" nên
 * setSetting tự mã hoá bằng secret-box).
 */

/** Dấu gói do ADMIN tự thêm/tự đặt giá (deliveryType = "CUSTOM") — đồng bộ
 *  không bao giờ ghi đè gói có dấu này. (Hằng số dùng chung; chuyển về
 *  SubSavr khi gỡ CheapCord 2026-11-28 — nơi duy nhất còn dùng.) */
export const ADMIN_VARIANT_MARK = "CUSTOM";

export const SS_GROUP = "subsavr";
export const SS_DEFAULT_API_URL = "https://subsavr.store/api/reseller/v1";
export const EUR_USD_RATE = 1.08;

export const SS_TYPE_LABELS: Record<string, string> = {
  avatar_decoration: "Trang trí avatar",
  profile_effect: "Hiệu ứng hồ sơ",
  nameplate: "Nameplate",
  profile_frame: "Khung hồ sơ",
  bundle: "Bundle",
};

/** Lỗi SubSavr: definitive = NCC từ chối dứt điểm (đơn chắc chắn không
 *  được tạo) -> hoàn tiền khách; tạm thời (429/503/mạng) -> giữ đơn
 *  chờ đối soát, không hoàn vội. */
export class SubsavrError extends Error {
  status: number;
  definitive: boolean;
  code: string;
  constructor(status: number, message: string, code = "") {
    super(message);
    this.status = status;
    this.definitive = [400, 401, 403, 404, 409].includes(status);
    this.code = code || `SUBSAVR_HTTP_${status}`;
  }
}

function ssBase(provider: Provider): string {
  return (provider.apiUrl || SS_DEFAULT_API_URL).replace(/\/+$/, "");
}

export async function ssFetch<T = any>(provider: Provider, path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${ssBase(provider)}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${decryptSecret(provider.apiKey)}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
  } catch (e: any) {
    throw new SubsavrError(0, `Không gọi được SubSavr: ${String(e?.message || e).slice(0, 160)}`, "SUBSAVR_UNREACHABLE");
  }
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* giữ null */ }
  const errCode = typeof json?.error === "string" && json.error ? `SUBSAVR_${String(json.error).toUpperCase()}` : "";
  if (!res.ok || errCode) {
    const msg = String(json?.message || text || `HTTP ${res.status}`).slice(0, 300);
    throw new SubsavrError(res.status, `SubSavr ${res.status}: ${msg}`, errCode || undefined);
  }
  if (json === null) throw new SubsavrError(res.status, "SubSavr trả về dữ liệu không hợp lệ", "SUBSAVR_BAD_JSON");
  return json as T;
}

export interface SsCatalogItem {
  id: string; name: string; category: string; type: string;
  unit_eur_cents: number; image_url: string | null; available: boolean;
}
export interface SsOrder {
  status: string; request_id: string;
  gift_links?: string[]; partial_delivery?: { links?: string[] };
}

export async function ssBalanceEurCents(provider: Provider): Promise<number> {
  const j = await ssFetch<{ balance_eur_cents?: number }>(provider, "/balance");
  const n = Number(j?.balance_eur_cents);
  if (!Number.isFinite(n)) throw new SubsavrError(0, "SubSavr trả số dư không hợp lệ", "SUBSAVR_BAD_BALANCE");
  return n;
}

/** Kéo TOÀN BỘ catalog (cursor, tối đa 60 trang × 100) — bỏ qua vật
 *  phẩm available === false và vật phẩm thiếu id/giá. */
export async function ssListCatalog(provider: Provider): Promise<SsCatalogItem[]> {
  const items: SsCatalogItem[] = [];
  let cursor = "";
  for (let page = 0; page < 60; page++) {
    const j = await ssFetch<{ items?: any[]; next_cursor?: string | null }>(
      provider, `/catalog?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    const arr = Array.isArray(j?.items) ? j.items : [];
    for (const it of arr) {
      if (!it || it.available === false) continue;
      const id = String(it.id ?? "");
      const eur = Number(it.unit_eur_cents);
      if (!id || !Number.isFinite(eur) || eur <= 0) continue;
      items.push({
        id,
        name: String(it.name ?? id).slice(0, 150),
        category: String(it.category ?? "").trim(),
        type: String(it.type ?? "").trim(),
        unit_eur_cents: eur,
        image_url: typeof it.image_url === "string" && it.image_url ? it.image_url : null,
        available: true,
      });
    }
    cursor = typeof j?.next_cursor === "string" ? j.next_cursor : "";
    if (!cursor) break;
  }
  return items;
}

export async function ssQuote(provider: Provider, cart: { id: string; qty: number }[]): Promise<number> {
  const j = await ssFetch<{ total_eur_cents?: number }>(provider, "/quote", {
    method: "POST", body: JSON.stringify({ cart }),
  });
  const n = Number(j?.total_eur_cents);
  if (!Number.isFinite(n)) throw new SubsavrError(0, "SubSavr trả quote không hợp lệ", "SUBSAVR_BAD_QUOTE");
  return n;
}

export async function ssCreateOrder(
  provider: Provider,
  cart: { id: string; qty: number }[],
  expectedTotalEurCents: number,
  requestId: string,
): Promise<SsOrder> {
  return ssFetch<SsOrder>(provider, "/orders", {
    method: "POST",
    body: JSON.stringify({ cart, expected_total_eur_cents: expectedTotalEurCents, request_id: requestId }),
  });
}

export async function ssGetOrder(provider: Provider, requestId: string): Promise<SsOrder> {
  return ssFetch<SsOrder>(provider, `/orders/${encodeURIComponent(requestId)}`);
}

/* ---------------- Asset động nguyên bản của món decor ----------------
 * API reseller của SubSavr CHỈ trả 1 ảnh preview TĨNH `image_url`
 * cho mỗi món (đã kiểm chứng sống 2026-12-01: raw item đúng 8
 * trường, DB khớp catalog 1689/1689). Bản ĐỘNG của món nằm ở lớp
 * storefront của CHÍNH SubSavr: profile-customizer.js của họ tra
 * Discord published-listings theo đúng SKU id mà API cấp, lấy:
 * - Nameplate (collectibles type 2): assets.animated_image_path —
 *   file APNG nguyên bản trên cdn.discordapp.com (đã tải kiểm:
 *   có chunk acTL, đúng kích thước bản tĩnh).
 * - Profile Effect (type 1): item.effects[] — các lớp APNG nguyên
 *   bản (src + position + z_index + loop) + reduced_motion_src.
 * - Avatar Decoration (type 0): image_url của API VỐN LÀ APNG
 *   động (hash a_..., đã kiểm acTL) — không cần tra thêm.
 * - Frame (type 3) + Bundle (type 1000): listing KHÔNG có trường
 *   động nào (frame chỉ có lớp tĩnh; customizer của SubSavr cũng
 *   render frame dạng tĩnh) — nguồn vốn tĩnh, giữ nguyên preview.
 * Mọi URL nhận vào đều phải nằm trên cdn.discordapp.com đúng các
 * họ đường dẫn collectibles đã biết; sai dạng -> bỏ (fail-soft,
 * giữ ảnh tĩnh của API, KHÔNG thay bằng ảnh khác). */

export interface SsFxLayer {
  src: string; x: number; y: number; zIndex: number; loop: boolean;
}
export interface SsListingAssets {
  /** Nameplate + Avatar Decoration: URL file APNG động nguyên
   *  bản (assets.animated_image_path của ĐÚNG SKU đó); loại
   *  khác: null. */
  animUrl: string | null;
  /** Profile Effect: các lớp APNG nguyên bản + bản giảm động. */
  fxLayers: { layers: SsFxLayer[]; reducedMotionSrc: string | null } | null;
}

const SS_LISTING_EMPTY: SsListingAssets = { animUrl: null, fxLayers: null };

function ssCdnUrl(pathOrUrl: unknown): string | null {
  if (typeof pathOrUrl !== "string" || !pathOrUrl) return null;
  const full = pathOrUrl.startsWith("http") ? pathOrUrl : `https://cdn.discordapp.com/${pathOrUrl.replace(/^\/+/, "")}`;
  // Các họ đường dẫn collectibles đã kiểm chứng sống (khớp regex
  // safeAssetUrl của profile-customizer phía SubSavr): content
  // hash, collectibles path, và media/v1 dạng <sku>/(static|
  // animated) hoặc <sku>/<layer>/(static|animated) hoặc <hash>.
  if (!/^https:\/\/cdn\.discordapp\.com\/(assets\/content\/[a-f0-9]{64}|assets\/collectibles\/[a-z0-9_\-./]+|media\/v1\/collectibles-shop\/(?:\d{16,20}\/(?:\d{16,20}\/)?(?:static|animated)|[a-f0-9]{64}))$/i.test(full)) return null;
  return full;
}

function ssNum(v: unknown, dflt: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}

/** Trích asset động từ JSON published-listings (hàm THUẦN để
 *  test). Mọi hình dạng lạ -> rỗng, không đoán. */
export function parseSsListingAssets(j: any): SsListingAssets {
  const col = j?.sku?.tenant_metadata?.collectibles;
  if (!col || typeof col !== "object") return SS_LISTING_EMPTY;
  const item = (col.item && typeof col.item === "object") ? col.item : col;
  if (col.type === 0) {
    // Avatar Decoration: asset động = animated_image_path của
    // chính SKU (kiểm chứng sống 2026-12-03: file APNG thật
    // trên cdn.discordapp.com — cả dạng assets/content/<hash>
    // lẫn media/v1/collectibles-shop/<sku>/animated).
    return { animUrl: ssCdnUrl(item?.assets?.animated_image_path), fxLayers: null };
  }
  if (col.type === 2) {
    return { animUrl: ssCdnUrl(item?.assets?.animated_image_path), fxLayers: null };
  }
  if (col.type === 1) {
    const rawLayers = Array.isArray(item?.effects) ? item.effects : [];
    const layers: SsFxLayer[] = [];
    for (const e of rawLayers.slice(0, 10)) {
      const src = ssCdnUrl(e?.src);
      if (!src) continue;
      layers.push({
        src,
        x: ssNum(e?.position?.x, 0),
        y: ssNum(e?.position?.y, 0),
        zIndex: ssNum(e?.z_index, 0),
        loop: !!e?.loop,
      });
    }
    if (!layers.length) return SS_LISTING_EMPTY;
    return { animUrl: null, fxLayers: { layers, reducedMotionSrc: ssCdnUrl(item?.reduced_motion_src) } };
  }
  return SS_LISTING_EMPTY;
}

/** Tra asset động nguyên bản của 1 SKU qua published-listings
 *  (đúng cơ chế storefront SubSavr dùng). Lỗi mạng/Discord từ
 *  chối/hình dạng lạ -> null (fail-soft: giữ nguyên ảnh tĩnh). */
export async function ssListingAssets(skuId: string): Promise<SsListingAssets | null> {
  if (!/^\d{16,20}$/.test(skuId)) return null;
  try {
    const res = await fetch(`https://discord.com/api/v9/store/published-listings/skus/${skuId}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    return parseSsListingAssets(await res.json());
  } catch {
    return null;
  }
}

/* ---------------- Ảnh bìa BỘ SƯU TẬP (banner Discord chính chủ) ----------------
 * API reseller của SubSavr chỉ trả TÊN bộ sưu tập (trường category),
 * KHÔNG có ảnh bìa — nên PremiumCategory.bannerUrl của các bộ do sync
 * SubSavr tạo mới luôn trống (điển hình "12 Days of Discord").
 * Bìa CHÍNH THỨC của bộ là catalog_banner_asset phía Discord: URL
 * cdn.discordapp.com/media/v1/collectibles-shop/<hash 64 hex> (đúng
 * dạng 97 bìa đã có trong DB). Endpoint collectibles-categories của
 * Discord chứa dữ liệu đó nhưng BẮT token user (đã kiểm chứng sống
 * 2026-12-02: không token -> 401, bot token -> 403) — kênh công
 * khai duy nhất lấy được đúng asset Discord đó là TRANG BỘ SƯU TẬP
 * CÔNG KHAI: thẻ hero <img fetchPriority="high"> của trang nhúng
 * nguyên URL bìa Discord của bộ, kèm alt "<Tên bộ> Discord Shop
 * collection". Đây là đúng cơ chế đã điền 97/100 bìa hiện có thời
 * CheapCord (lib decor-banners/cheapcord-sync ở bản shop cũ); đối
 * chiếu 2026-12-02: hash hero của bộ "Zenless Zone Zero" khớp
 * TUYỆT ĐỐI bannerUrl đang lưu trong DB production.
 * CHỐT KHỚP BỘ (luật cứng — không gắn nhầm, không mượn ảnh): chỉ
 * nhận bìa khi alt của hero khớp ĐÚNG tên bộ đang cần (chuẩn hoá
 * hoa/thường/dấu) VÀ URL thuộc đúng họ CDN Discord đã biết VÀ tải
 * về thật sự là ảnh. Ngoài ra -> null, để trống. */

export interface SsCoverAttempt { slug: string; outcome: string }
export interface SsCoverProbe {
  url: string | null;
  pageSlug: string | null;
  attempts: SsCoverAttempt[];
}

/** Chuẩn hoá tên để so khớp alt: hạ thường, bỏ dấu, gộp khoảng trắng. */
function ssNormName(s: string): string {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function ssDecodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/** Trích URL bìa từ HTML trang bộ sưu tập (hàm THUẦN để test).
 *  Hero = thẻ <img> có fetchPriority="high"; alt phải là đúng
 *  "<Tên bộ> Discord Shop collection" — sai tên/không có hero/URL
 *  ngoài họ CDN Discord -> null, không đoán. */
export function parseSsCollectionBanner(html: string, expectedName: string): string | null {
  if (!html || !expectedName) return null;
  const imgTags = html.match(/<img[^>]+>/gi) ?? [];
  const hero = imgTags.find((t) => /fetchpriority\s*=\s*"high"/i.test(t));
  if (!hero) return null;
  const altM = hero.match(/alt\s*=\s*"([^"]*)"/i);
  if (!altM) return null;
  const alt = ssDecodeEntities(altM[1]).trim();
  if (ssNormName(alt) !== ssNormName(`${expectedName.trim()} Discord Shop collection`)) return null;
  const srcM = hero.match(/src\s*=\s*"(https:\/\/(?:cdn|media)\.discordapp\.(?:com|net)\/(?:media\/v1\/collectibles-shop|assets\/content)\/[a-f0-9]{64})[^"]*"/i);
  if (!srcM) return null;
  return srcM[1].replace(/^(https:\/\/)media\.discordapp\.net/i, "$1cdn.discordapp.com");
}

/** Các slug trang bộ sưu tập ứng viên cho 1 bộ: slug DB (bỏ tiền tố
 *  cc-/ss-) là ứng viên đầu — nó được tạo từ chính tên bộ lúc đồng
 *  bộ; sau đó slug hoá từ tên (kèm biến thể bỏ "-and-"). Mọi ứng
 *  viên đều phải qua chốt khớp alt nên thử thừa là an toàn. */
export function ssCollectionPageSlugs(name: string, dbSlug?: string | null): string[] {
  const out: string[] = [];
  const push = (s: string) => {
    const v = s.trim().toLowerCase();
    if (v && !out.includes(v)) out.push(v);
  };
  if (dbSlug) push(dbSlug.replace(/^(cc|ss)-/, ""));
  const base = String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  push(base);
  push(base.replace(/-and-/g, "-").replace(/^and-/, "").replace(/-and$/, ""));
  return out;
}

const SS_COVER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

/** URL bìa phải tải về được và thật sự là ẢNH (kiểm content-type
 *  bằng HEAD; CDN từ chối HEAD thì GET rồi huỷ body ngay). */
async function ssCoverUrlServesImage(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(12000) });
    if (res.ok && (res.headers.get("content-type") || "").startsWith("image/")) return true;
    if (res.status !== 405 && res.status !== 403) return false;
    const g = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12000) });
    const ok = g.ok && (g.headers.get("content-type") || "").startsWith("image/");
    await g.body?.cancel().catch(() => {});
    return ok;
  } catch {
    return false;
  }
}

/** Tra bìa Discord chính thức của 1 bộ sưu tập: thử lần lượt các
 *  slug trang ứng viên; trang nào có hero khớp ĐÚNG tên bộ + URL
 *  tải được ảnh thật mới nhận. Trả kèm nhật ký từng lần thử để
 *  tool/script phân loại kết quả (không thấy trang / lệch tên /
 *  lỗi mạng). Mọi lỗi -> url null (fail-soft, để trống). */
export async function probeSsCollectionBanner(name: string, dbSlug?: string | null): Promise<SsCoverProbe> {
  const attempts: SsCoverAttempt[] = [];
  for (const slug of ssCollectionPageSlugs(name, dbSlug)) {
    let html = "";
    try {
      const res = await fetch(`https://cheapcord.com/shop/collection/${encodeURIComponent(slug)}`, {
        headers: { "User-Agent": SS_COVER_UA, Accept: "text/html" },
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        attempts.push({ slug, outcome: `http-${res.status}` });
        continue;
      }
      html = await res.text();
    } catch {
      attempts.push({ slug, outcome: "fetch-error" });
      continue;
    }
    const url = parseSsCollectionBanner(html, name);
    if (!url) {
      attempts.push({ slug, outcome: "name-mismatch-or-no-hero" });
      continue;
    }
    if (!(await ssCoverUrlServesImage(url))) {
      attempts.push({ slug, outcome: "cdn-not-image" });
      continue;
    }
    attempts.push({ slug, outcome: "filled" });
    return { url, pageSlug: slug, attempts };
  }
  return { url: null, pageSlug: null, attempts };
}

/** Bản gọn cho luồng đồng bộ: chỉ cần URL bìa hoặc null. */
export async function ssCollectionBannerUrl(name: string, dbSlug?: string | null): Promise<string | null> {
  const probe = await probeSsCollectionBanner(name, dbSlug).catch(() => null);
  return probe?.url ?? null;
}

/** request_id xác định (UUID v4 từ sha256) — phát lại/recovery luôn
 *  dùng lại đúng request_id cũ nên SubSavr không trừ tiền hai lần. */
export function subsavrRequestId(orderCode: string, itemIndex = 0): string {
  const h = createHash("sha256").update(`subsavr:${orderCode}-${itemIndex}`).digest("hex");
  const variant = ((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(18, 20)}-${h.slice(20, 32)}`;
}

/** Giá VỐN (cent USD) từ EUR cents: ceil(eurCents × 1.08) — đúng tiền
 *  lệ driver top-up. */
export function ssEurCostCents(eurCents: number): number {
  if (!(eurCents > 0)) return 0;
  return Math.ceil(eurCents * EUR_USD_RATE);
}

/** Giá BÁN (cent USD) = giá vốn làm tròn LÊN sau markup % (ceil sau
 *  markup, tính bằng số nguyên basis-point, không float cho phần markup). */
export function ssSellCents(eurCents: number, markupPercent: number): number {
  const cost = ssEurCostCents(eurCents);
  if (cost <= 0) return 0;
  const bp = BigInt(Math.round(Math.max(0, markupPercent) * 100));
  const num = BigInt(cost) * (BigInt(10000) + bp);
  return Number((num + BigInt(9999)) / BigInt(10000)); // ceil
}

/** GĐ3: giá VỐN bằng VNĐ nguyên của một EUR cents — chuỗi quy đổi tại
 *  biên nhà cung cấp: EUR -> USD cent (x1.08 như trên) -> VNĐ (x260,
 *  ĐÚNG hệ số đợt chuyển đổi tiền lõi 26.000đ/$) để giá đồng bộ khớp
 *  tuyệt đối với dữ liệu đã chuyển đổi; tiền lõi không còn USD. */
export function ssEurCostVnd(eurCents: number): number {
  return ssEurCostCents(eurCents) * 260;
}

/** Làm tròn giá BÁN VNĐ về NGHÌN ĐỒNG (luật Tín 2026-11-30, CHỈ áp
 *  cho giá bán của nguồn decor/SubSavr): phần lẻ theo nghìn >= 0,6
 *  (tức từ 600đ) -> tròn LÊN nghìn kế tiếp; dưới 0,6 -> tròn XUỐNG;
 *  giá đã chẵn nghìn giữ nguyên. Giá VỐN không làm tròn (sổ sách nội
 *  bộ giữ đúng số quy đổi). */
export function ssRoundSellVnd(vnd: number): number {
  if (!(vnd > 0)) return 0;
  const rem = vnd % 1000;
  if (rem === 0) return vnd;
  return rem >= 600 ? vnd + (1000 - rem) : vnd - rem;
}

/** Giá BÁN bằng VNĐ = giá bán USD cent (đã gồm markup) x260, rồi làm
 *  tròn về nghìn đồng theo ssRoundSellVnd. */
export function ssSellVnd(eurCents: number, markupPercent: number): number {
  return ssRoundSellVnd(ssSellCents(eurCents, markupPercent) * 260);
}

/** Slug hoá `type` của SubSavr cho khoá markup riêng: type là CHUỖI TỰ
 *  DO phía NCC (không phải enum cố định như CheapCord) nên markup
 *  riêng theo loại dùng khoá subsavr_markup_<slug-type>; chưa đặt
 *  riêng thì lùi về markup chung subsavr_markup_percent, rồi 0. */
export function subsavrTypeSlug(type: string): string {
  return String(type || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

function parseMarkupPct(raw: unknown): number | null {
  const n = parseFloat(String(raw ?? ""));
  return Number.isFinite(n) ? Math.max(0, Math.min(1000, n)) : null;
}

export function subsavrMarkupFor(s: Record<string, string>, type?: string): number {
  if (type) {
    const per = parseMarkupPct(s[`subsavr_markup_${subsavrTypeSlug(type)}`]);
    if (per !== null) return per;
  }
  return parseMarkupPct(s.subsavr_markup_percent) ?? 0;
}

export async function subsavrMarkupPct(type?: string): Promise<number> {
  return subsavrMarkupFor((await getSettings()) as Record<string, string>, type);
}

export async function subsavrEnabled(): Promise<boolean> {
  const s = await getSettings();
  return s.subsavr_enabled === "1";
}

/** Provider SubSavr đã cấu hình đủ để gọi API chưa (có dòng Provider
 *  + API key đã giải mã khác rỗng). */
export function subsavrConfigured(provider: Provider | null): provider is Provider {
  return !!provider && !!decryptSecret(provider.apiKey || "").trim();
}

export async function getSubsavrProvider(): Promise<Provider | null> {
  return prisma.provider.findFirst({ where: { driver: "SUBSAVR" }, orderBy: { id: "asc" } });
}

/* ---------------- Webhook ---------------- */

/** Khoá ký webhook SubSavr — lưu mã hoá (secret-box) trong settings
 *  dưới khoá subsavr_webhook_secret; getSettings đã giải mã sẵn. */
export async function getSubsavrWebhookSecret(): Promise<string> {
  const s = await getSettings().catch(() => null);
  return s?.subsavr_webhook_secret || "";
}

/** Chữ ký webhook theo tài liệu: "sha256=" + hex HMAC-SHA256(
 *  "{timestamp}.{raw_body}", secret); timestamp lệch > 5 phút từ
 *  chối; so sánh hằng-thời-gian trên RAW body trước khi parse. */
export function verifySubsavrSignature(rawBody: string, timestamp: string, signature: string, secret: string): boolean {
  if (!secret || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const expected = "sha256=" + createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Ánh xạ trạng thái đơn SubSavr -> trạng thái nội bộ (hàm THUẦN để
 *  test): completed + link http(s) -> DELIVERED; completed chưa link
 *  -> PROCESSING (chưa giao thật, không chốt); cancelled -> FAILED;
 *  còn lại -> PROCESSING. Chỉ nhận link ^https?:// (chống scheme lạ
 *  lọt xuống trang đơn). */
export function mapSubsavrOrder(j: SsOrder | null | undefined): {
  status: "DELIVERED" | "PARTIAL" | "PROCESSING" | "FAILED";
  links: string[];
  requestId: string;
} {
  const st = String(j?.status ?? "").toLowerCase();
  const rawLinks = Array.isArray(j?.gift_links) && j!.gift_links!.length
    ? j!.gift_links!
    : (Array.isArray(j?.partial_delivery?.links) ? j!.partial_delivery!.links! : []);
  const links = rawLinks.map(String).filter((l) => /^https?:\/\//i.test(l));
  const requestId = typeof j?.request_id === "string" ? j.request_id : "";
  if (st === "cancelled") return { status: "FAILED", links: [], requestId };
  if (st === "completed") {
    if (!links.length) return { status: "PROCESSING", links: [], requestId };
    // Có partial_delivery mà gift_links rỗng = giao một phần.
    if (!Array.isArray(j?.gift_links) || !j!.gift_links!.length) return { status: "PARTIAL", links, requestId };
    return { status: "DELIVERED", links, requestId };
  }
  return { status: "PROCESSING", links, requestId };
}

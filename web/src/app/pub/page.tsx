/** TRANG CHỦ CÔNG KHAI v10 (route nội bộ /pub — middleware của
 *  agent chính sẽ nối ra store.puni.bot sau).
 *
 *  Server component: đọc DỮ LIỆU THẬT trực tiếp từ lib của repo —
 *  tên shop từ bot, catalog bot (sản phẩm/gói), gói Boost, bộ sưu
 *  tập Trang trí Discord, FAQ hỗ trợ đang bật và BXH chi tiêu.
 *  Mọi nguồn đều bọc try/catch: nguồn nào lỗi/trống thì section
 *  tương ứng tự ẩn, trang không bao giờ sập vì thiếu dữ liệu.
 *  TUYỆT ĐỐI không bịa review/số liệu: khối "Đánh giá" của mockup
 *  được thay bằng BXH khách hàng thật (getPuniLeaderboard). */
import type { Metadata } from "next";
import localFont from "next/font/local";
import { getBotDisplayName } from "@/lib/discord-activity";
import { getSettings } from "@/lib/settings";
import { getPuniLeaderboard, listPuniSupportAdmin } from "@/lib/puni-store-db";
import { getShopCardStats, listShopCatalog } from "@/lib/shop-catalog";
import { listPuniBoostPackages } from "@/lib/puni-boost";
import { listWebDecorCollections, listWebDecorTryOn } from "@/lib/puni-decor-web";
import { BOOST_PATH, DECOR_LIST_PATH } from "@/lib/puni-urls";
import PubHome from "./client";
import { PUB_DICT } from "./i18n";
import type { TranslateItem } from "@/lib/translate";
import type { PubCard, PubCoverKind, PubFaq, PubHomeData, PubLeaderRow } from "./types";

export const dynamic = "force-dynamic";

/** SEO TRANG CHỦ THEO NGÔN NGỮ KHÁCH ĐÃ CHỌN (Tín lệnh
 *  2026-12-02: "cả SEO, mô tả web luôn"): title/description/OG/
 *  Twitter lấy từ cấu hình SEO ở /tinklh/cauhinhweb (cùng thứ tự
 *  field như layout) rồi dịch qua hệ dịch 1 lần (entityType
 *  "seo"); VI giữ nguyên như cũ. Có generateMetadata riêng ở
 *  trang này để ghi đè metadata của root layout (vốn theo hệ
 *  i18n cũ của site, không đọc cookie puni_lang). */
export async function generateMetadata(): Promise<Metadata> {
  const site = await safe(() => getSettings(), null);
  const { getPubLocale } = await import("@/lib/locale");
  const sel = await safe(() => getPubLocale(), { lang: "vi" as const, currency: "VND" as const });
  const { seoHomeSources, seoHomeItems } = await import("@/lib/seo-i18n");
  const src = seoHomeSources(site as unknown as Record<string, string | undefined> | null, "Puni Store");
  let { title, description, ogTitle, ogDescription } = src;
  if (sel.lang !== "vi") {
    const { localizeItems, trKey } = await import("@/lib/translate");
    const m = await safe(() => localizeItems(seoHomeItems(src), sel.lang), new Map<string, string>());
    const g = (f: string, v: string) => m.get(trKey("seo", "home", f, sel.lang)) ?? v;
    title = g("title", title);
    description = g("description", description);
    ogTitle = g("ogTitle", ogTitle);
    ogDescription = g("ogDescription", ogDescription);
  }
  return {
    title: { absolute: title },
    description,
    openGraph: { title: ogTitle, description: ogDescription, type: "website" },
    twitter: { title: ogTitle, description: ogDescription },
  };
}

/* Be Vietnam Pro đóng gói sẵn của repo (cùng bộ với Mini App /
 * src/app/w/fonts.ts) — nạp riêng cho route /pub qua biến
 * --font-bvp mà .pub10 dùng. */
const beVietnamPro = localFont({
  src: [
    { path: "../miniapp/fonts/BeVietnamPro-Regular.ttf", weight: "400", style: "normal" },
    { path: "../miniapp/fonts/BeVietnamPro-SemiBold.ttf", weight: "600", style: "normal" },
    { path: "../miniapp/fonts/BeVietnamPro-Bold.ttf", weight: "700", style: "normal" },
  ],
  variable: "--font-bvp",
  display: "swap",
});

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

function priceOf(v: string): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function coverFor(name: string, slug: string): PubCoverKind {
  const s = `${name} ${slug}`.toLowerCase();
  if (s.includes("capcut")) return "capcut";
  return "premium";
}

/** Bỏ thẻ HTML của answerHtml (đã sanitize ở lib) → text thuần
 *  cho accordion; giữ xuống dòng theo thẻ khối. */
function htmlToText(html: string): string {
  return html
    .replace(/<\/(p|li|h\d|div)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export default async function PubPage() {
  const [shopName, catalog, boostPkgs, decorCols, decorTryOn, support, leaderboard] = await Promise.all([
    safe(() => getBotDisplayName(), "Puni"),
    safe(() => listShopCatalog(), null),
    safe(() => listPuniBoostPackages(true), []),
    safe(() => listWebDecorCollections(), []),
    safe(() => listWebDecorTryOn(), null),
    safe(() => listPuniSupportAdmin(), null),
    safe(() => getPuniLeaderboard(8, ""), null),
  ]);

  /* Trạng thái PHIÊN WEB cho header (Tín bắt 2026-12-01 20:34:
   * đã đăng nhập thì header hiện avatar + tên, KHÔNG hiện nút
   * Đăng nhập). */
  const { cookies } = await import("next/headers");
  const { ACTIVITY_COOKIE, getActivitySessionFromToken } = await import("@/lib/discord-activity");
  const webSession = await safe(async () => {
    const jar = await cookies();
    return getActivitySessionFromToken(jar.get(ACTIVITY_COOKIE)?.value);
  }, null);
  const viewer = webSession && webSession.via === "web"
    ? {
        name: webSession.username,
        // Avatar Discord THẬT từ identity cache (cùng nguồn màn
        // Hồ sơ /user) cho chip header; id không phải snowflake
        // hoặc lấy lỗi -> null, chip lùi về chữ cái.
        avatarUrl: /^\d{5,25}$/.test(webSession.discordId)
          ? await safe(async () => (await import("@/lib/puni-discord-user")).getPuniDiscordIdentity(webSession.discordId).then((i) => i.avatarUrl), null)
          : null,
        // RANK chi tiêu cho dropdown user ở header (Tín lệnh
        // 2026-12-04) — cùng helper với trang chi tiết, fail-soft.
        rankName: /^\d{5,25}$/.test(webSession.discordId)
          ? await safe(async () => (await import("@/app/pub/detail-shared")).getPubRankName(webSession.discordId), null)
          : null,
      }
    : null;

  /* Ngôn ngữ + tiền tệ hiển thị theo cookie của khách (mặc định
   * vi + VND) + snapshot tỉ giá để client quy đổi giá tại chỗ. */
  const { getPubLocale } = await import("@/lib/locale");
  const { getFxSnapshot } = await import("@/lib/fx");
  const pubLocaleSel = await safe(() => getPubLocale(), { lang: "vi" as const, currency: "VND" as const });
  const fxSnap = await safe(() => getFxSnapshot(), null);
  /* Mục nội dung động cần dịch theo ngôn ngữ đã chọn (Pha 2):
   * thu thập trong lúc dựng cards/FAQ rồi áp 1 lượt ở dưới. */
  const { localizeItems, trKey } = await import("@/lib/translate");
  const trItems: TranslateItem[] = [];

  const cards: PubCard[] = [];

  /* --- Sản phẩm thật của bot (chỉ active; chưa có gói vẫn
   * hiện thẻ "Liên hệ") --- */
  let heroProduct: PubHomeData["heroProduct"] = null;
  if (catalog) {
    const activeCats = new Map(catalog.categories.filter((c) => c.active).map((c) => [c.id, c]));
    const products = catalog.products
      .filter((p) => p.active && (p.categoryId == null || activeCats.has(p.categoryId)))
      .map((p) => {
        const vars = catalog.variants
          .filter((v) => v.productId === p.id && v.active)
          .map((v) => ({ id: v.id, name: v.name, price: priceOf(v.priceVnd) }))
          .filter((v) => v.price != null)
          .sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
        return { p, vars };
      })
      /* CHƯA CÓ GÓI vẫn lên thẻ (giá "Liên hệ" — Tín
       * chốt 2026-12-05); trước đây lọc bỏ hẳn ở đây nên sản
       * phẩm active 0 gói biến mất khỏi trang chủ. */
      .sort((a, b) => {
        const ac = a.p.name.toLowerCase().includes("capcut") ? 0 : 1;
        const bc = b.p.name.toLowerCase().includes("capcut") ? 0 : 1;
        return ac - bc;
      });
    for (const { p, vars } of products.slice(0, 6)) {
      trItems.push({ entityType: "product", entityId: String(p.id), field: "name", source: p.name });
      if (p.categoryName) trItems.push({ entityType: "category", entityId: String(p.categoryId ?? ""), field: "name", source: p.categoryName });
      if (vars[0]) trItems.push({ entityType: "variant", entityId: String(vars[0].id), field: "name", source: vars[0].name });
      cards.push({
        key: `prod-${p.id}`,
        kind: "product",
        cat: "premium",
        cover: coverFor(p.name, p.slug),
        image: p.imageUrl ?? null,
        title: p.name,
        categoryName: p.categoryName,
        variantName: vars[0]?.name ?? null,
        variantCount: vars.length,
        boosts: null,
        months: null,
        decorCollections: null,
        decorItems: null,
        priceFrom: vars[0]?.price ?? null,
        // Card landing dẫn tới TRANG CHI TIẾT CÔNG KHAI của đúng
        // sản phẩm theo URL DANH MỤC (Tín lệnh 2026-12-03
        // 17:01: /<danh-mục>/<slug>; chưa có danh mục thì
        // productPath tự rơi về /san-pham/<slug>).
        href: `/premium/${p.slug}`,
      });
    }
    /* Hero cần giá thật -> chỉ lấy sản phẩm CÓ gói làm hero;
     * sản phẩm 0 gói vẫn nằm trong cards/marquee như thường. */
    const first = products.find((x) => x.vars.length > 0);
    if (first) {
      heroProduct = { title: first.p.name, variantName: first.vars[0].name, price: first.vars[0].price };
    }
  }

  /* --- Card Trang trí Discord GHIM (số bộ + tổng món thật) --- */
  const decorItems = decorCols.reduce((s, c) => s + (c.productCount || 0), 0);
  if (decorCols.length > 0) {
    trItems.push({ entityType: "ui", entityId: "decorCard", field: "title", source: "Trang trí Discord" });
    for (const c of decorCols.slice(0, 8)) {
      trItems.push({ entityType: "decorCollection", entityId: String(c.id), field: "name", source: c.name });
    }
    let decorMin: number | null = null;
    if (decorTryOn) {
      for (const p of decorTryOn.products) {
        for (const v of p.variants) {
          if (v.price > 0 && (decorMin == null || v.price < decorMin)) decorMin = v.price;
        }
      }
    }
    cards.push({
      key: "decor-pinned",
      kind: "decor",
      cat: "decor",
      cover: "decor",
      image: null,
      title: "Trang trí Discord",
      categoryName: null,
      variantName: null,
      variantCount: 0,
      boosts: null,
      months: null,
      decorCollections: decorCols.length,
      decorItems,
      priceFrom: decorMin,
      /* Cổng số dư SubSavr đóng cho MỌI món (lib/subsavr-gate
       * qua listWebDecorTryOn) -> thẻ ghim hiện nhãn hết hàng
       * như thật; còn bất kỳ món nào giao được thì thẻ vẫn
       * "còn hàng". */
      outOfStock: !!decorTryOn && decorTryOn.products.length > 0 && decorTryOn.products.every((p) => p.outOfStock),
      href: DECOR_LIST_PATH,
    });
  }

  /* --- Gói Boost thật (tối đa 4 thẻ) --- */
  /* TẠM HẾT HÀNG theo TỪNG GÓI (đúng số boost của gói — khớp
   * trang chi tiết + shop + tầng tạo đơn; lib boost-stock: kho
   * của mình + Veyra + SubSavr); fail-soft: lỗi kiểm tra coi
   * như còn hàng. */
  const { getBoostAvailability } = await import("@/lib/boost-stock");
  const boostAvailById = new Map<number, boolean>();
  for (const b of boostPkgs.slice(0, 4)) {
    const a = await safe(() => getBoostAvailability(b.months, b.boosts), null);
    boostAvailById.set(b.id, a ? a.available : true);
  }
  for (const b of boostPkgs.slice(0, 4)) {
    trItems.push({ entityType: "boostPackage", entityId: String(b.id), field: "name", source: b.name });
    cards.push({
      key: `boost-${b.id}`,
      kind: "boost",
      cat: "boost",
      cover: "boost",
      image: null,
      title: b.name,
      categoryName: null,
      variantName: null,
      variantCount: 1,
      boosts: b.boosts,
      months: b.months,
      decorCollections: null,
      decorItems: null,
      priceFrom: b.priceVnd > 0 ? b.priceVnd : null,
      outOfStock: boostAvailById.get(b.id) === false,
      href: `${BOOST_PATH}?pkg=${b.id}`,
    });
  }

  /* --- FAQ: chỉ câu đang bật (nhóm cũng đang bật), sortOrder ---
   *  SupportFaq KHÔNG nằm trong prisma/schema.prisma của web —
   *  nó là bảng của DB bot, đọc qua listPuniSupportAdmin()
   *  (src/lib/puni-store-db.ts, trường active/sortOrder). */
  const faqs: PubFaq[] = [];
  if (support) {
    const activeGroups = new Set(support.faqGroups.filter((g) => g.active).map((g) => g.id));
    for (const f of support.faqs) {
      if (!f.active || !activeGroups.has(f.groupId)) continue;
      const a = htmlToText(f.answerHtml);
      if (f.question && a) {
        faqs.push({ q: f.question, a });
        trItems.push({ entityType: "faq", entityId: String(f.id), field: "question", source: f.question });
        trItems.push({ entityType: "faq", entityId: String(f.id), field: "answerText", source: a });
      }
      if (faqs.length >= 8) break;
    }
  }

  /* Bộ sưu tập cho band tối trang chủ (redesign 2026-12-04) —
   * tên dịch cùng đợt với thẻ ở khối dịch bên dưới. */
  let decorColsT = decorCols.slice(0, 8).map((c) => ({ name: c.name, slug: c.slug, bannerUrl: c.bannerUrl, productCount: c.productCount || 0 }));

  /* --- Áp BẢN DỊCH ĐỘNG theo ngôn ngữ đã chọn (Pha 2): tra theo
   * đúng nội dung nguồn (cùng nguồn -> cùng bản dịch); chưa có
   * bản dịch thì localizeItems đã xếp hàng dịch nền và trả VI. */
  if (pubLocaleSel.lang !== "vi" && trItems.length) {
    const trMap = await safe(() => localizeItems(trItems, pubLocaleSel.lang), new Map<string, string>());
    const bySource = new Map<string, string>();
    for (const i of trItems) {
      const v = trMap.get(trKey(i.entityType, i.entityId, i.field, pubLocaleSel.lang));
      if (v) bySource.set(i.source, v);
    }
    const tr = (s: string | null | undefined): string | null => (s ? bySource.get(s) ?? s : (s ?? null));
    for (const c of cards) {
      c.title = tr(c.title) ?? c.title;
      c.categoryName = tr(c.categoryName);
      c.variantName = tr(c.variantName);
    }
    if (heroProduct) {
      heroProduct = { ...heroProduct, title: tr(heroProduct.title) ?? heroProduct.title, variantName: tr(heroProduct.variantName) };
    }
    for (const f of faqs) {
      f.q = tr(f.q) ?? f.q;
      f.a = tr(f.a) ?? f.a;
    }
    decorColsT = decorColsT.map((c) => ({ ...c, name: tr(c.name) ?? c.name }));
  }

  /* --- BXH chi tiêu thật (thay khối review của mockup) --- */
  const leaderRows: PubLeaderRow[] = (leaderboard?.top ?? []).map((r) => ({
    rank: r.rank,
    name: r.globalName || r.username || "—",
    spentVnd: r.spentVnd,
    orders: r.paidOrderCount,
  }));

  const marqueeItems = [
    ...cards.filter((c) => c.kind === "product").map((c) => c.title),
    // Nhãn marquee cũng theo ngôn ngữ đã chọn: decor lấy đúng
    // tiêu đề thẻ decor (đã qua lớp dịch ở trên), Boost lấy
    // nhãn chip theo dict.
    ...(decorCols.length ? [cards.find((c) => c.kind === "decor")?.title ?? "Trang trí Discord"] : []),
    ...(boostPkgs.length ? [PUB_DICT[pubLocaleSel.lang].chipBoost] : []),
  ];

  // Cấu hình website do chủ shop đặt ở /tinklh/cauhinhweb (Tín
  // lệnh 2026-12-01 20:04): tên web thắng tên bot, link Discord
  // lấy từ cấu hình (trống → rơi về /user như trước), slogan +
  // chữ footer hiển thị theo cấu hình.
  const siteCfg = await safe(() => getSettings(), null);
  /* BANNER hero tải lên (/tinklh/banner — Setting home_banners):
   * chỉ banner đang bật, đã sắp thứ tự; lỗi đọc -> rỗng, hero
   * rơi về hình Boost vẽ sẵn. */
  const banners = await safe(async () => {
    const { getActiveHomeBanners } = await import("@/lib/home-banners");
    const list = await getActiveHomeBanners();
    return list.map((b) => ({ imageUrl: b.imageUrl, href: b.href }));
  }, [] as { imageUrl: string; href: string }[]);
  /* BAND FLASH SALE (Tín bắt lỗi 2026-12-04 14:09: band kem ở
   * trang chủ phải là Flash Sale, không phải Boost): số THẬT
   * từ đúng cơ chế lib/flash — đợt đang chạy (getActiveFlashSale
   * đã kẹp trần % + cổng module) hoặc đợt sắp tới gần nhất như
   * trang /flash-sale; giá từ = variant rẻ nhất của sản phẩm
   * trong phạm vi đợt (đang chạy -> giá SAU giảm như thẻ deal ở
   * /flash-sale; sắp tới -> giá gốc như thẻ "sắp mở" ở đó).
   * Không có đợt nào -> null -> client ẨN band. */
  const flashBand = await safe(async () => {
    const { getActiveFlashSale, applyFlashAmount, getFlashUsageMap, flashPercentWithUsage } = await import("@/lib/flash");
    const { prisma } = await import("@/lib/db");
    const { regularCatalogWhere } = await import("@/lib/order-scope");
    const now = new Date();
    let sale = await getActiveFlashSale("PREMIUM");
    let mode: "active" | "upcoming" = "active";
    if (!sale) {
      if (siteCfg?.module_flashsale === "0") return null;
      const up = await prisma.flashSale.findFirst({
        where: { active: true, startsAt: { gt: now }, OR: [{ scope: "ALL" }, { scope: "PREMIUM" }] },
        orderBy: { startsAt: "asc" },
      }).catch(() => null);
      if (!up) return null;
      const cap = Math.max(0, Math.floor(Number(siteCfg?.flash_max_percent) || 0));
      sale = { ...up, percent: cap > 0 ? Math.min(up.percent, cap) : up.percent };
      mode = "upcoming";
    }
    let ids: number[] | null = null;
    if (sale.productIds) {
      try {
        const a = JSON.parse(sale.productIds);
        if (Array.isArray(a) && a.length) ids = a.map(Number).filter((n) => n > 0);
      } catch { /* productIds hỏng -> áp toàn bộ như lib/flash */ }
    }
    // Giá "từ" của band: gói rẻ nhất trong phạm vi mà sản phẩm
    // CHƯA hết lượt sale (hết lượt -> giá thường, không lấy làm
    // giá sale của band — lib/flash).
    const usage = mode === "active" ? await getFlashUsageMap(sale.id).catch(() => new Map<number, number>()) : new Map<number, number>();
    const cheapRows = await prisma.premiumVariant.findMany({
      where: {
        active: true,
        product: { active: true, ...regularCatalogWhere(), ...(ids && ids.length ? { id: { in: ids } } : {}) },
      },
      orderBy: { price: "asc" },
      take: 25,
      select: { price: true, productId: true },
    }).catch(() => [] as { price: number; productId: number }[]);
    const cheapest = mode === "active"
      ? cheapRows.find((r) => flashPercentWithUsage(sale as any, r.productId, usage) > 0) ?? cheapRows[0]
      : cheapRows[0];
    const minPrice = cheapest?.price ?? null;
    return {
      mode,
      name: sale.name,
      percent: sale.percent,
      fromPrice: minPrice == null ? null : mode === "active" ? applyFlashAmount(minPrice, sale.percent) : minPrice,
      targetIso: (mode === "active" ? sale.endsAt : sale.startsAt).toISOString(),
    };
  }, null as PubHomeData["flashBand"]);
  /* ===== TÁI CẤU TRÚC TRANG CHỦ (Tín lệnh 2026-12-04 14:18) =====
   * GHIM cho mục Nổi bật + MỤC THEO DANH MỤC + YÊU THÍCH —
   * mọi dữ kiện đều THẬT từ catalog/DB, lỗi đọc từng mảnh rơi
   * về rỗng (mục tự ẩn), không bịa số. */
  const pins = await safe(async () => {
    const { getHomePins } = await import("@/lib/home-pins");
    const { getFeaturedFillIds } = await import("@/lib/home-featured");
    const p = await getHomePins();
    /* Suất TỰ ĐIỀN sau ghim (Tín lệnh 2026-12-04 22:25: ghim
     * trước, còn lại tự điền sản phẩm mới ra / mới đổi giá,
     * tổng mục Nổi bật tối đa 10) — gồm cả sản phẩm CHƯA CÓ
     * GÓI (thẻ "Liên hệ", chốt 2026-12-05). */
    const fill = await getFeaturedFillIds(p.products, Math.max(0, 10 - p.products.length)).catch(() => [] as number[]);
    return { productIds: [...p.products, ...fill], boost: p.boost, decor: p.decor };
  }, { productIds: [] as number[], boost: true, decor: true });
  const cardStats = await safe(async () => (await import("@/lib/puni-store-db")).getPuniCardStats(), null);
  const shopStats = await safe(() => getShopCardStats(), {} as Record<string, { avg: number | null; rated: number; sold: number }>);
  const statFor = (id: string | number) => {
    const st = shopStats[String(id)] ?? cardStats?.products[String(id)];
    return st ? { rating: st.avg, reviewCount: st.rated, sold: st.sold } : { rating: null, reviewCount: 0, sold: 0 };
  };
  const mkProductCard = (p: NonNullable<typeof catalog>["products"][number], vars: { name: string; price: number | null; soldOut?: boolean }[]): PubCard => ({
    key: `prod-${p.id}`,
    kind: "product",
    cat: "premium",
    cover: coverFor(p.name, p.slug),
    image: p.imageUrl ?? null,
    title: p.name,
    categoryName: p.categoryName,
    variantName: vars[0]?.name ?? null,
    variantCount: vars.length,
    boosts: null,
    months: null,
    decorCollections: null,
    decorItems: null,
    priceFrom: vars[0]?.price ?? null,
    /* Tag bìa như thẻ chuẩn (Tín lệnh 2026-12-05 15:28):
     * hết hàng = MỌI gói đều soldOut (gói thủ công không bao
     * giờ soldOut theo luật kho); kiểu giao = cờ delivery
     * THẬT từ fulfillment trong catalog, chỉ gắn khi đã có
     * gói có giá (chưa gói -> không pill, đúng luật 11:02). */
    outOfStock: vars.length > 0 && vars.every((v) => v.soldOut),
    delivery: (vars[0]?.price ?? null) != null ? p.delivery : undefined,
    href: `/premium/${p.slug}`,
    ...statFor(p.id),
  });
  const homeSections = await safe(async () => {
    if (!catalog) return [];
    const { getActiveHomeSections } = await import("@/lib/home-sections");
    const secs = await getActiveHomeSections();
    const out: PubHomeData["homeSections"] = [];
    for (const sec of secs) {
      const items: PubCard[] = [];
      for (const p of catalog.products) {
        if (!p.active || String(p.categoryId ?? "") !== String(sec.categoryId)) continue;
        const vars = catalog.variants
          .filter((v) => v.productId === p.id && v.active)
          .map((v) => ({ name: v.name, price: priceOf(v.priceVnd), soldOut: v.soldOut }))
          .filter((v) => v.price != null)
          .sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
        /* 0 gói vẫn vào mục danh mục với thẻ "Liên hệ"
         * (mkProductCard chịu vars rỗng: priceFrom null). */
        items.push(mkProductCard(p, vars as { name: string; price: number | null; soldOut?: boolean }[]));
        if (items.length >= 8) break;
      }
      if (items.length) out.push({ id: sec.id, title: sec.title, cards: items });
    }
    return out;
  }, [] as PubHomeData["homeSections"]);
  const favoriteCards = await safe(async () => {
    const { getPubViewerId } = await import("@/app/pub/detail-shared");
    const uid = await getPubViewerId();
    if (!uid) return [];
    const { listPuniFavoriteEntities } = await import("@/lib/puni-store-db");
    const favs = await listPuniFavoriteEntities(uid);
    const out: PubCard[] = [];
    const colSlugById = new Map(decorCols.map((c) => [c.id, c.slug]));
    const colBySlug = new Map(decorCols.map((c) => [c.slug, c]));
    for (const f of favs) {
      if (out.length >= 12) break;
      if (f.entityType === "product" && catalog) {
        const p = catalog.products.find((x) => String(x.id) === f.entityId && x.active);
        if (!p) continue;
        const vars = catalog.variants
          .filter((v) => v.productId === p.id && v.active)
          .map((v) => ({ name: v.name, price: priceOf(v.priceVnd), soldOut: v.soldOut }))
          .filter((v) => v.price != null)
          .sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
        /* Yêu thích 0 gói vẫn hiện (thẻ "Liên hệ")
         * như mọi bề mặt khác — khách đã thả tim thì không
         * được âm thầm mất thẻ chỉ vì shop chưa mở gói. */
        out.push(mkProductCard(p, vars as { name: string; price: number | null; soldOut?: boolean }[]));
      } else if (f.entityType === "boost") {
        const minPkg = boostPkgs.length ? boostPkgs.reduce((a, b) => (a.priceVnd <= b.priceVnd ? a : b), boostPkgs[0]) : null;
        /* Hết hàng của thẻ Boost yêu thích = MỌI gói đều
         * không "in" (cùng nguồn cờ getBoostStatusForPackages
         * của trang chi tiết Boost); lỗi kiểm tra -> không gắn
         * nhãn (fail-soft như các bề mặt khác). */
        const { getBoostStatusForPackages } = await import("@/lib/boost-stock");
        const boostFlags = await safe(() => getBoostStatusForPackages(boostPkgs), null);
        out.push({
          key: "fav-boost", kind: "boost", cat: "boost", cover: "boost", image: null, title: "Boost Discord",
          categoryName: null, variantName: null, variantCount: 1, boosts: minPkg?.boosts ?? null, months: minPkg?.months ?? null,
          decorCollections: null, decorItems: null, priceFrom: minPkg?.priceVnd ?? null, href: BOOST_PATH,
          delivery: "auto",
          outOfStock: boostFlags && boostFlags.length > 0 ? boostFlags.every((f) => f !== "in") : undefined,
          rating: cardStats?.boost.avg ?? null, reviewCount: cardStats?.boost.rated ?? 0, sold: cardStats?.boost.sold ?? 0,
        });
      } else if (f.entityType === "decor" && decorTryOn) {
        const item = decorTryOn.products.find((x) => String(x.id) === f.entityId);
        const slug = item ? colSlugById.get(item.collectionId) : undefined;
        if (!item || !slug) continue;
        const { decorItemPath } = await import("@/lib/puni-urls");
        out.push({
          key: `fav-decor-${item.id}`, kind: "decor", cat: "decor", cover: "decor", image: item.animUrl || item.imageUrl || null, title: item.name,
          categoryName: item.collectionName, variantName: null, variantCount: 1, boosts: null, months: null,
          decorCollections: null, decorItems: null, priceFrom: item.variants[0]?.price ?? null,
          delivery: "auto",
          outOfStock: item.outOfStock,
          href: decorItemPath(slug, { id: item.id, name: item.name }),
          rating: cardStats?.decor.avg ?? null, reviewCount: cardStats?.decor.rated ?? 0, sold: cardStats?.decor.sold ?? 0,
        });
      } else if (f.entityType === "collection") {
        const col = colBySlug.get(f.entityId);
        if (!col) continue;
        out.push({
          key: `fav-col-${col.slug}`, kind: "decor", cat: "decor", cover: "decor", image: col.bannerUrl ?? null, title: col.name,
          categoryName: null, variantName: null, variantCount: 0, boosts: null, months: null,
          decorCollections: null, decorItems: col.productCount ?? null, priceFrom: null,
          href: `/discord/bosuutap/${col.slug}`,
          rating: cardStats?.decor.avg ?? null, reviewCount: cardStats?.decor.rated ?? 0, sold: cardStats?.decor.sold ?? 0,
        });
      }
    }
    return out;
  }, [] as PubCard[]);
  const data: PubHomeData = {
    shopName: siteCfg?.site_name?.trim() || shopName || "Puni Store",
    tagline: siteCfg?.site_tagline?.trim() || "",
    footerText: siteCfg?.footer_text?.trim() || "",
    devFacebookUrl: siteCfg?.dev_facebook_url?.trim() || "",
    devDiscordUrl: siteCfg?.dev_discord_url?.trim() || "",
    inviteHref: siteCfg?.discord_invite_url?.trim() || "/",
    loginHref: "/api/web-auth/login?surface=user",
    viewer,
    supportEmail: siteCfg?.support_email || "",
    banners,
    flashBand,
    pins,
    homeSections,
    favoriteCards,
    cards,
    decorCols: decorColsT,
    faqs,
    leaderboard: leaderRows,
    heroProduct,
    marqueeItems,
    seasonalTheme: siteCfg?.web_seasonal_theme === "christmas" ? "christmas" : "off",
    initialLang: pubLocaleSel.lang,
    initialCurrency: pubLocaleSel.currency,
    fxRates: fxSnap ? fxSnap.rates : null,
  };

  /* Slogan + chữ footer lấy từ cấu hình web — cũng dịch theo
   * ngôn ngữ khách đã chọn (entityType "seo"/"home"), không để
   * nguyên tiếng Việt ở footer khi khách xem ngôn ngữ khác. */
  if (pubLocaleSel.lang !== "vi" && (data.tagline || data.footerText)) {
    const items: TranslateItem[] = [];
    if (data.tagline) items.push({ entityType: "seo", entityId: "home", field: "tagline", source: data.tagline });
    if (data.footerText) items.push({ entityType: "seo", entityId: "home", field: "footerText", source: data.footerText });
    const m = await safe(() => localizeItems(items, pubLocaleSel.lang), new Map<string, string>());
    if (data.tagline) data.tagline = m.get(trKey("seo", "home", "tagline", pubLocaleSel.lang)) ?? data.tagline;
    if (data.footerText) data.footerText = m.get(trKey("seo", "home", "footerText", pubLocaleSel.lang)) ?? data.footerText;
  }

  return (
    <div className={beVietnamPro.variable}>
      <PubHome data={data} />
    </div>
  );
}

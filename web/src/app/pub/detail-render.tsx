/** BẢN RENDER DÙNG CHUNG của trang chi tiết công khai —
 *  tách ra khỏi page.tsx vì Next chỉ cho page export các
 *  trường chuẩn (build chặn export phụ). Hai scheme URL cùng
 *  gọi vào đây: route cũ /san-pham/<slug> (page.tsx, sau khi
 *  redirect canonical) và route mới /<danh-mục>/... (route
 *  /pub/[cat]/...). */
import { notFound } from "next/navigation";
import { BOOST_PATH, DECOR_LIST_PATH, categorySlugOf, decorCollectionPath, decorItemPath, productPath } from "@/lib/puni-urls";
import { getSettings } from "@/lib/settings";
import { getBotDisplayName } from "@/lib/discord-activity";
import {
  getPuniBoostFeedbackProductId, getPuniBoostReviewForm, getPuniCardStats, getPuniFeedbackFormData, getPuniProductReviewForm,
  listPuniBoostFeedback, listPuniProductFeedback, listPuniRecentFeedback,
} from "@/lib/puni-store-db";
import { getShopCardStats, listShopCatalog } from "@/lib/shop-catalog";
import { listPuniBoostPackages } from "@/lib/puni-boost";
import { getWebDecorProduct, listWebDecorCollections, listWebDecorProducts } from "@/lib/puni-decor-web";
import { getSocialConfig } from "@/lib/social-login";
import { PubCover, ISparkles } from "./icons";
import type { PubCoverKind } from "./types";
import { type DetailVariant, type PubReviewFormData } from "./detail-client";
import { PubBuySection, PubRelatedRow, type PubRelatedItem } from "./buy-section";
import { type BoostHubPkg } from "./boost-hub-form";
import { BoostHubInteractive } from "./boost-hub-interactive";
import { CollectionsPager } from "./collections-pager";
import { DetailInteractive } from "./detail-hero";
import { RecordView } from "./viewed";
import { DecorCoverPreview, NameplateBar } from "./decor-preview";
import { decorItemSlug } from "@/lib/puni-urls";
import type { BuyTarget, PayCfg } from "../miniapp/web-shop-v10";
import { DetailShell, ReviewsSection, getPubViewer, getPubViewerId } from "./detail-shared";
import { PUB_DICT, type Lang } from "./i18n";
import type { TranslateItem } from "@/lib/translate";


/** Ngôn ngữ khách đã chọn (cookie) cho metadata + thân trang;
 *  lỗi đọc -> VI mặc định. */
export async function pubLang(): Promise<Lang> {
  try {
    const { getPubLocale } = await import("@/lib/locale");
    return (await getPubLocale()).lang;
  } catch {
    return "vi";
  }
}

/** Áp bản dịch catalog (tên/mô tả) cho 1 kết quả resolve — dùng
 *  chung cho thân trang và metadata để hai nơi khớp nhau. */
export async function localizeResolved(r0: Resolved, lang: Lang): Promise<Resolved> {
  if (r0.kind === "decorHub" || r0.kind === "boostHub") return r0;
  /* VI: chỉ decor có nguồn tiếng Anh nên chỉ decor cần tra bản
   * tiếng Việt; product/boost nguồn đã là tiếng Việt. */
  if (lang === "vi" && r0.kind !== "decor") return r0;
  try {
    const { localizeItems, trKey } = await import("@/lib/translate");
    const items: TranslateItem[] = [];
    if (r0.kind === "product") {
      items.push({ entityType: "product", entityId: String(r0.id), field: "name", source: r0.title });
      if (r0.description) items.push({ entityType: "product", entityId: String(r0.id), field: "description", source: r0.description });
      for (const v of r0.variants) items.push({ entityType: "variant", entityId: String(v.id), field: "name", source: v.name });
    } else if (r0.kind === "boost") {
      items.push({ entityType: "boostPackage", entityId: String(r0.id), field: "name", source: r0.title });
    } else if (r0.kind === "decor") {
      items.push({ entityType: "decorProduct", entityId: String(r0.id), field: "name", source: r0.title });
      if (r0.tagline) items.push({ entityType: "decorProduct", entityId: String(r0.id), field: "tagline", source: r0.tagline });
      items.push({ entityType: "decorCollection", entityId: String(r0.collectionId), field: "name", source: r0.collectionName });
      for (const v of r0.variants) items.push({ entityType: "decorVariant", entityId: String(v.id), field: "name", source: v.name });
    }
    if (!items.length) return r0;
    const m = await localizeItems(items, lang);
    const g = (et: string, id: string | number, f: string, src: string) => m.get(trKey(et, String(id), f, lang)) ?? src;
    if (r0.kind === "product") {
      return { ...r0, title: g("product", r0.id, "name", r0.title), description: r0.description ? g("product", r0.id, "description", r0.description) : r0.description, variants: r0.variants.map((v) => ({ ...v, name: g("variant", v.id, "name", v.name) })) };
    }
    if (r0.kind === "boost") return { ...r0, title: g("boostPackage", r0.id, "name", r0.title) };
    if (r0.kind === "decor") {
      return { ...r0, title: g("decorProduct", r0.id, "name", r0.title), tagline: r0.tagline ? g("decorProduct", r0.id, "tagline", r0.tagline) : r0.tagline, collectionName: g("decorCollection", r0.collectionId, "name", r0.collectionName), variants: r0.variants.map((v) => ({ ...v, name: g("decorVariant", v.id, "name", v.name) })) };
    }
    return r0;
  } catch {
    return r0;
  }
}


/** Format giá phía server cho dòng giá ở HERO (theo tiền tệ +
 * tỉ giá khách đã chọn — cùng mẫu fmtPriceOf của trang bộ
 * sưu tập). */
async function fmtPriceOf(): Promise<(n: number) => string> {
  const { getPubLocale } = await import("@/lib/locale");
  const { getFxSnapshot } = await import("@/lib/fx");
  const { formatMoney } = await import("@/lib/money");
  const { pubLocale } = await import("./i18n");
  const sel = await getPubLocale().catch(() => ({ lang: "vi" as const, currency: "VND" as const }));
  const fx = await getFxSnapshot().catch(() => null);
  return (n: number) => formatMoney(n, sel.currency, fx ? fx.rates : null, pubLocale(sel.lang));
}

export async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

/** Trạng thái FORM ĐÁNH GIÁ cho trang chi tiết công khai:
 *  tính phía server từ phiên web của khách; khách chưa mua /
 *  chưa đăng nhập -> component hiện PANEL KHOÁ (Tín lệnh
 *  2026-12-03 15:42 — "ai mua rồi mới được đánh giá"). */
async function pubProductReviewForm(viewerId: string | null, productId: string): Promise<PubReviewFormData> {
  if (!viewerId) {
    return { mode: "product", productId, loggedIn: false, state: "no_order", orderCode: null, ownReview: null };
  }
  const f = await safe(() => getPuniProductReviewForm(viewerId, productId), null);
  if (!f) {
    return { mode: "product", productId, loggedIn: true, state: "no_order", orderCode: null, ownReview: null };
  }
  return { mode: "product", productId, loggedIn: true, state: f.state, orderCode: f.orderCode, ownReview: f.ownReview };
}

/** FORM ĐÁNH GIÁ cho TRANG BOOST DUY NHẤT (Tín lệnh 2026-12-03
 *  14:42): mode "product" với productId = sản phẩm Boost phía
 *  bot; trạng thái neo đơn boost FULFILLED do lib tính. Chưa
 *  dựng được điểm neo phía bot (DB lỗi) -> null (trang giữ
 *  trạng thái chỉ-hiển-thị như cũ, không bịa form). */
async function pubBoostReviewForm(viewerId: string | null): Promise<PubReviewFormData | null> {
  const pid = await safe(() => getPuniBoostFeedbackProductId(), null);
  if (!pid) return null;
  if (!viewerId) {
    return { mode: "product", productId: pid, loggedIn: false, state: "no_order", orderCode: null, ownReview: null };
  }
  const f = await safe(() => getPuniBoostReviewForm(viewerId), null);
  if (!f) {
    return { mode: "product", productId: pid, loggedIn: true, state: "no_order", orderCode: null, ownReview: null };
  }
  return { mode: "product", productId: pid, loggedIn: true, state: f.state, orderCode: f.orderCode, ownReview: f.ownReview };
}

async function pubGeneralReviewForm(viewerId: string | null): Promise<PubReviewFormData> {
  if (!viewerId) return { mode: "general", loggedIn: false, choices: [] };
  const choices = await safe(async () => (await getPuniFeedbackFormData(viewerId, "")).choices, []);
  return { mode: "general", loggedIn: true, choices };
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

export function fmtVnd(n: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(n)}đ`;
}

export type Resolved =
  | { kind: "product"; id: string; slug: string; title: string; categoryName: string | null; categorySlug: string | null; description: string | null; cover: PubCoverKind; imageUrl: string | null; /** Kiểu giao THẬT từ fulfillment qua catalog (lib/shop-catalog) — không suy theo tên/bìa. */ delivery: "manual" | "auto"; variants: DetailVariant[] }
  | { kind: "boost"; id: number; title: string; boosts: number; months: number; priceVnd: number; outOfStock: boolean; stockState?: "in" | "out" | "paused" }
  | { kind: "decor"; id: number; title: string; tagline: string | null; imageUrl: string | null; animUrl: string | null; decorKind: string | null; fx: { layers: { src: string; zIndex: number }[] } | null; collectionId: number; collectionName: string; collectionSlug: string; outOfStock: boolean; variants: DetailVariant[] }
  | { kind: "decorHub" }
  | { kind: "boostHub"; pkgs: BoostHubPkg[] };

export async function resolveSlug(slug: string): Promise<Resolved | null> {
  if (slug === "trang-tri-discord") return { kind: "decorHub" };

  /* TRANG BOOST DUY NHẤT (Tín lệnh 2026-12-03 13:36): slug
   * "boost" = trang chi tiết Boost duy nhất — MỌI gói kèm
   * trạng thái còn/hết theo từng tổ hợp (tháng × số boost)
   * từ getBoostAvailability như trang gói lẻ trước đây; form
   * cấu hình (tháng + thanh kéo + số lượng + invite) ở client
   * (BoostHubForm) ánh xạ tổ hợp -> đúng package id. */
  if (slug === "boost") {
    const pkgs = await safe(() => listPuniBoostPackages(true), []);
    if (!pkgs.length) return null;
    /* Trạng thái 3 mức theo tổ hợp (lib boost-stock): còn /
     * hết / tạm ngưng (duration bị provider paused) — hero +
     * panel dùng stockState, outOfStock giữ cho logic cũ. */
    const { getBoostStatusForPackages } = await import("@/lib/boost-stock");
    const statusFlags = await safe(() => getBoostStatusForPackages(pkgs), null);
    const withAvail: BoostHubPkg[] = pkgs.map((pkg, i) => {
      const st = statusFlags?.[i];
      return {
        id: pkg.id, name: pkg.name, boosts: pkg.boosts, months: pkg.months, priceVnd: pkg.priceVnd,
        outOfStock: st ? st !== "in" : false,
        stockState: st ?? undefined,
      };
    });
    withAvail.sort((a, b) => a.months - b.months || a.boosts - b.boosts);
    return { kind: "boostHub", pkgs: withAvail };
  }

  const boostM = /^boost-(\d+)$/.exec(slug);
  if (boostM) {
    const pkgs = await safe(() => listPuniBoostPackages(true), []);
    const pkg = pkgs.find((p) => p.id === Number(boostM[1]));
    if (!pkg) return null;
    /* TẠM HẾT HÀNG theo duration (lib boost-stock — fail-soft:
     * lỗi kiểm tra coi như còn hàng) + phân loại tạm ngưng khi
     * provider paused duration. */
    const { getBoostAvailability, classifyBoostStatus } = await import("@/lib/boost-stock");
    const avail = await safe(() => getBoostAvailability(pkg.months, pkg.boosts), null);
    return { kind: "boost", id: pkg.id, title: pkg.name, boosts: pkg.boosts, months: pkg.months, priceVnd: pkg.priceVnd, outOfStock: avail ? !avail.available : false, stockState: avail ? classifyBoostStatus(avail, pkg.boosts) : undefined };
  }

  const decorM = /^decor-(\d+)$/.exec(slug);
  if (decorM) {
    const got = await safe(() => getWebDecorProduct(Number(decorM[1])), null);
    if (!got) return null;
    return {
      kind: "decor",
      id: got.product.id,
      title: got.product.name,
      tagline: got.product.tagline,
      imageUrl: got.product.imageUrl,
      animUrl: got.product.animUrl,
      decorKind: got.product.kind,
      fx: got.product.fx,
      collectionId: got.collection.id,
      collectionName: got.collection.name,
      collectionSlug: got.collection.slug,
      /* Cổng số dư SubSavr (lib/subsavr-gate qua
       * getWebDecorProduct): món bị cổng đóng -> hero hiện
       * "Tạm hết hàng" + panel mua chặn như Boost hết hàng. */
      outOfStock: got.product.outOfStock,
      variants: got.product.variants.map((v) => ({ id: String(v.id), name: v.name, price: v.price, outOfStock: v.outOfStock })),
    };
  }

  const catalog = await safe(() => listShopCatalog(), null);
  if (!catalog) return null;
  const activeCats = new Set(catalog.categories.filter((c) => c.active).map((c) => c.id));
  const p = catalog.products.find(
    (x) => x.slug === slug && x.active && (x.categoryId == null || activeCats.has(x.categoryId)),
  );
  if (!p) return null;
  const variants: DetailVariant[] = catalog.variants
    .filter((v) => v.productId === p.id && v.active)
    .map((v) => ({ id: String(v.id), name: v.name, price: priceOf(v.priceVnd) ?? 0, stockAvailable: v.stockAvailable, soldOut: v.soldOut, stockCap: v.stockCap, customFields: v.customFields }))
    .filter((v) => v.price > 0);
  /* CHƯA CÓ GÓI vẫn render trang chi tiết ở trạng thái LIÊN
   * HỆ (Tín chốt 2026-12-05) — trước đây return null làm
   * trang 404 dù sản phẩm đang bật bán. */
  return {
    kind: "product",
    id: String(p.id),
    slug: p.slug,
    title: p.name,
    categoryName: p.categoryName,
    categorySlug: categorySlugOf(p.categoryId, catalog.categories),
    description: p.description,
    cover: coverFor(p.name, p.slug),
    imageUrl: p.imageUrl ?? null,
    delivery: p.delivery,
    variants,
  };
}

/** Cấu hình cổng cho FORM MUA THẬT trên trang chi tiết — lắp
 *  ĐÚNG như route catalog của shop (cùng nguồn lib) để form
 *  khoá/mở cổng khớp hệt trong shop. Lỗi -> mọi cổng đóng. */
async function pubPayCfg(): Promise<PayCfg> {
  try {
    const { getPuniPayConfig, puniSepayReady, puniBntpayReady } = await import("@/lib/puni-store-db");
    const cfg = await getPuniPayConfig();
    const pmgCfg = await (await import("@/lib/paymegate")).getPaymegateConfig().catch(() => null);
    return {
      sepayReady: puniSepayReady(cfg),
      bntpayReady: puniBntpayReady(cfg),
      paymegateReady: !!pmgCfg?.configured,
      bntpayNetworks: cfg.bntpay.networks,
      sessionMinutes: cfg.sessionMinutes,
    };
  } catch {
    return { sepayReady: false, bntpayReady: false, paymegateReady: false, bntpayNetworks: [], sessionMinutes: 15 };
  }
}

/** LIÊN QUAN KHÔNG-BOOST (Tín lệnh 2026-12-03 14:42): Boost là
 *  1 sản phẩm duy nhất — trang boost KHÔNG liệt kê các gói boost
 *  lẻ làm sản phẩm liên quan; liên quan chỉ gồm sản phẩm KHÁC
 *  thật: sản phẩm catalog đang bán + bộ sưu tập decor. Trống cả
 *  hai -> [] (rail tự ẩn). Fail-soft từng nguồn. */
async function relatedNonBoost(): Promise<PubRelatedItem[]> {
  const out: PubRelatedItem[] = [];
  const cardStats = await safe(() => getPuniCardStats(), null);
  const shopStats = await safe(() => getShopCardStats(), {} as Record<string, { avg: number | null; rated: number; sold: number }>);
  try {
    const catalog = await listShopCatalog();
    const activeCats = new Set(catalog.categories.filter((c) => c.active).map((c) => c.id));
    const minPrice = (pid: string): number | null => {
      const vs = catalog.variants.filter((v) => String(v.productId) === pid && v.active).map((v) => priceOf(v.priceVnd)).filter((n): n is number => n != null);
      return vs.length ? Math.min(...vs) : null;
    };
    for (const x of catalog.products.filter((x) => x.active && (x.categoryId == null || activeCats.has(x.categoryId))).slice(0, 4)) {
      out.push({
        href: `/premium/${x.slug}`,
        title: x.name,
        sub: x.categoryName || "Premium",
        priceVnd: minPrice(String(x.id)),
        cat: "premium",
        cover: { kind: coverFor(x.name, x.slug), uid: `prod-${x.id}` },
        /* Chưa có gói (minPrice null) -> chưa có kiểu giao:
         * không gán delivery (Tín lệnh 2026-12-05 11:02).
         * Có gói: đọc cờ delivery THẬT từ fulfillment (bản
         * cũ khớp tên "capcut" -> còn lại tự động là sai bản
         * chất, Tín bắt lỗi YTB 2026-12-05 15:27). */
        delivery: minPrice(String(x.id)) != null ? x.delivery : undefined,
        stat: shopStats[String(x.id)] ?? null,
      });
    }
  } catch { /* fail-soft: bỏ qua nguồn catalog */ }
  try {
    const cols = await listWebDecorCollections();
    for (const c of cols.slice(0, Math.max(0, 8 - out.length))) {
      out.push({
        href: decorCollectionPath(c.slug),
        title: c.name,
        sub: "Discord",
        priceVnd: null,
        imageUrl: c.bannerUrl,
        cat: "decor",
        delivery: "auto",
        stat: cardStats?.decor ?? null,
      });
    }
  } catch { /* fail-soft: bỏ qua nguồn decor */ }
  return out.slice(0, 8);
}

/** SẢN PHẨM LIÊN QUAN cho trang chi tiết (kéo ngang): Premium
 *  = cùng danh mục (thiếu thì sản phẩm khác); Boost = sản phẩm
 *  KHÁC (relatedNonBoost — không liệt kê gói boost lẻ); Decor
 *  = món khác trong cùng bộ. Fail-soft: lỗi -> []. */
async function relatedFor(r: Resolved): Promise<PubRelatedItem[]> {
  try {
    if (r.kind === "product") {
      const catalog = await listShopCatalog();
      const shopStats = await safe(() => getShopCardStats(), {} as Record<string, { avg: number | null; rated: number; sold: number }>);
      const activeCats = new Set(catalog.categories.filter((c) => c.active).map((c) => c.id));
      const minPrice = (pid: string): number | null => {
        const vs = catalog.variants.filter((v) => String(v.productId) === pid && v.active).map((v) => priceOf(v.priceVnd)).filter((n): n is number => n != null);
        return vs.length ? Math.min(...vs) : null;
      };
      const others = catalog.products.filter((x) => x.active && String(x.id) !== r.id && (x.categoryId == null || activeCats.has(x.categoryId)));
      const sameCat = others.filter((x) => (x.categoryName || null) === (r.categoryName || null));
      return (sameCat.length ? sameCat : others).slice(0, 8).map((x) => ({
        href: `/premium/${x.slug}`,
        title: x.name,
        sub: x.categoryName || "Premium",
        priceVnd: minPrice(String(x.id)),
        /* Ảnh thật của sản phẩm liên quan (PubRelatedRow ưu
         * tiên imageUrl, thiếu mới vẽ bìa) — đồng bộ với lưới. */
        imageUrl: x.imageUrl ?? null,
        cat: "premium",
        cover: { kind: coverFor(x.name, x.slug), uid: `prod-${x.id}` },
        /* Chưa có gói (minPrice null) -> chưa có kiểu giao:
         * không gán delivery (Tín lệnh 2026-12-05 11:02).
         * Có gói: cờ delivery THẬT từ fulfillment, không
         * khớp tên sản phẩm (Tín bắt lỗi YTB 2026-12-05). */
        delivery: minPrice(String(x.id)) != null ? x.delivery : undefined,
        stat: shopStats[String(x.id)] ?? null,
      }));
    }
    if (r.kind === "boost") {
      return relatedNonBoost();
    }
    if (r.kind === "decor") {
      const data = await listWebDecorProducts(r.collectionId);
      if (!data) return [];
      const cardStats = await safe(() => getPuniCardStats(), null);
      return data.products.filter((x) => x.id !== r.id).slice(0, 8).map((x) => ({
        href: decorItemPath(r.collectionSlug, x),
        title: x.name,
        sub: r.collectionName,
        priceVnd: x.variants[0]?.price ?? null,
        imageUrl: x.animUrl || x.imageUrl,
        outOfStock: x.outOfStock,
        cat: "decor",
        delivery: "auto" as const,
        stat: cardStats?.decor ?? null,
      }));
    }
  } catch { /* fail-soft: không có mục liên quan */ }
  return [];
}

/** BẢN RENDER DUY NHẤT của trang chi tiết — route cũ
 *  /san-pham/<slug> (qua default export ở cuối file, sau khi
 *  redirect về canonical) và route mới /<danh-mục>/... (qua
 *  renderDetailCategorized) đều gọi vào đây. */
async function DetailView({ slug, sp }: { slug: string; sp: { pkg?: string } }) {
  const r0 = await resolveSlug(slug);
  if (!r0) notFound();
  /* Dịch động tên/mô tả theo ngôn ngữ khách đã chọn (Pha 2) —
   * dùng chung localizeResolved với generateMetadata. */
  const lang = await pubLang();
  const t = PUB_DICT[lang];
  const r = await localizeResolved(r0, lang);

  const [site, viewer, googleCfg] = await Promise.all([
    safe(() => getSettings(), null),
    getPubViewer(),
    safe(() => getSocialConfig("google"), null),
  ]);
  const shopName = site?.site_name?.trim() || (await safe(() => getBotDisplayName(), "Puni Store"));
  const googleConfigured = !!googleCfg?.configured;
  const viewerId = await safe(() => getPubViewerId(), null);

  if (r.kind === "decorHub") {
    const [colsRaw, reviews, hubCardStats] = await Promise.all([
      safe(() => listWebDecorCollections(), []),
      safe(() => listPuniRecentFeedback(20), null),
      safe(() => getPuniCardStats(), null),
    ]);
    /* Dịch tên bộ sưu tập theo ngôn ngữ đã chọn (trước đây in thô). */
    const cols = await (async () => {
      try {
        const { getPubLocale } = await import("@/lib/locale");
        const sel = await getPubLocale();
        if (!colsRaw.length) return colsRaw;
        const { localizeItems, trKey } = await import("@/lib/translate");
        const items: TranslateItem[] = colsRaw.map((c) => ({ entityType: "decorCollection", entityId: String(c.id), field: "name", source: c.name }));
        const m = await localizeItems(items, sel.lang);
        return colsRaw.map((c) => ({ ...c, name: m.get(trKey("decorCollection", String(c.id), "name", sel.lang)) ?? c.name }));
      } catch {
        return colsRaw;
      }
    })();
    return (
      <DetailShell shopName={shopName} viewer={viewer} googleConfigured={googleConfigured}>
        {/* Breadcrumb của TRANG DANH SÁCH BỘ SƯU TẬP — nhà
            canonical /discord/bosuutap (Tín chốt 2026-12-03
            17:09): Trang chủ › Discord › Bộ sưu tập. */}
        <nav className="dt-crumbs" aria-label="breadcrumb">
          <a href="/">{t.backHome}</a>
          <span className="sep">›</span>
          <a href="/">Discord</a>
          <span className="sep">›</span>
          <b>{t.collectionLabel}</b>
        </nav>
        {/* Hàng TIÊU ĐỀ + ĐÚNG 1 nút THỬ ở góc phải (Tín đính
            chính 2026-12-03 21:45): nút Thử KHÔNG nằm trên
            từng card nữa — cả trang chỉ một nút này, đi tới
            trang Thử trang trí chung (/#/tryon). */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <h1 className="dt-title" style={{ minWidth: 0 }}>{t.chipDecor}</h1>
          <a
            href="/#/tryon"
            className="inline-flex items-center justify-center gap-2 bg-white transition-colors"
            style={{ flex: "none", marginTop: 4, borderRadius: 999, padding: "9px 16px", fontWeight: 700, fontSize: 13.5, color: "#078A77", boxShadow: "inset 0 0 0 1.5px #CFE3DE", textDecoration: "none", whiteSpace: "nowrap" }}
          >
            <ISparkles size={15} />
            {t.tryOn}
          </a>
        </div>
        <p className="dt-meta">
          {t.hubMetaLine.replace("{cols}", String(cols.length)).replace("{items}", String(cols.reduce((s, c) => s + (c.productCount || 0), 0)))}
        </p>
        {/* PHÂN TRANG 36 bộ/trang (Tín lệnh 2026-12-03 18:24)
            — trước đây liệt kê hết một lượt. */}
        <CollectionsPager
          cols={cols.map((c) => ({ id: c.id, name: c.name, bannerUrl: c.bannerUrl, productCount: c.productCount, href: decorCollectionPath(c.slug) }))}
          collectionLabel={t.collectionLabel}
          itemsSellingTpl={t.itemsSelling}
          exploreShort={t.exploreShort}
          stat={hubCardStats?.decor ?? null}
        />
        <ReviewsSection list={reviews} sub={t.reviewsSharedDecor} dict={t} lang={lang} form={await pubGeneralReviewForm(viewerId)} googleConfigured={googleConfigured} />
      </DetailShell>
    );
  }

  /* TRANG BOOST DUY NHẤT: bìa + nhãn + tên + mô tả chuẩn ở
   * cột trái/phần đầu như mọi trang chi tiết; FORM CẤU HÌNH
   * (BoostHubForm) ở cột form. Tổ hợp mở sẵn lấy từ ?pkg=<id>
   * (link cũ /san-pham/boost-<id> 301 về đây kèm pkg). Đánh
   * giá (Tín lệnh 2026-12-03 14:42): Boost là 1 sản phẩm nên
   * có KÊNH ĐÁNH GIÁ RIÊNG đầy đủ như mọi sản phẩm — tổng
   * quan sao + danh sách + form luôn hiện, nguồn là Feedback
   * gắn productId của sản phẩm Boost (mọi gói đều đổ về đây);
   * liên quan chỉ gồm sản phẩm KHÁC (relatedNonBoost). */
  if (r.kind === "boostHub") {
    const wantId = Number(sp?.pkg || 0) || null;
    const initialPkg = r.pkgs.find((x) => x.id === wantId) ?? r.pkgs[0];
    const pay = await pubPayCfg();
    const sizes = [...new Set(r.pkgs.map((x) => x.boosts))].sort((a, b) => a - b);
    const monthsList = [...new Set(r.pkgs.map((x) => x.months))].sort((a, b) => a - b);
    /* Rail liên quan ở trang Boost ĐÃ GỠ HẲN (Tín lệnh
     * 2026-12-03 18:03) — không còn truy vấn relatedNonBoost. */
    const boostReviews = await safe(() => listPuniBoostFeedback(20), null);
    const hubCardStats = await safe(() => getPuniCardStats(), null);
    return (
      <DetailShell shopName={shopName} viewer={viewer} googleConfigured={googleConfigured}>
        <RecordView
          vkey="boost-hub"
          title="Boost Discord"
          href={BOOST_PATH}
          priceFrom={r.pkgs.length ? Math.min(...r.pkgs.map((x) => x.priceVnd)) : null}
          cover="boost"
          rating={boostReviews?.stats?.average ?? null}
          reviewCount={boostReviews?.stats?.ratedTotal ?? 0}
          sold={hubCardStats?.boost.sold ?? 0}
          delivery="auto"
          outOfStock={r.pkgs.length > 0 && r.pkgs.every((x) => x.outOfStock)}
        />
        <BoostHubInteractive
          pkgs={r.pkgs}
          pay={pay}
          initialPkgId={initialPkg.id}
          desc={t.boostDesc}
          catLabel="Discord"
          title="Boost Discord"
          metaLine={`${sizes.length > 6 ? `${sizes[0]}–${sizes[sizes.length - 1]}` : sizes.join(" · ")} boost · ${monthsList.join(" / ")} ${t.monthsWord}`}
          feats={[t.perkFast, t.perkDirect, t.perkSupport]}
          lang={lang}
          crumbs={[{ label: t.backHome, href: "/" }, { label: "Discord", href: "/" }, { label: "Boost Discord" }]}
          rating={boostReviews?.stats?.average != null ? { average: boostReviews.stats.average, ratedTotal: boostReviews.stats.ratedTotal } : null}
          reviewsWord={t.reviewsWord}
          sold={hubCardStats?.boost.sold ?? 0}
        />
        <ReviewsSection
          list={boostReviews}
          dict={t}
          lang={lang}
          sub={t.reviewsForBoost}
          form={await pubBoostReviewForm(viewerId)}
          googleConfigured={googleConfigured}
        />
      </DetailShell>
    );
  }

  const reviews = r.kind === "product"
    ? await safe(() => listPuniProductFeedback(r.id, 20), null)
    : r.kind === "decor"
      ? await safe(() => listPuniRecentFeedback(20), null)
      : r.kind === "boost"
        ? await safe(() => listPuniBoostFeedback(20), null)
        : null;
  /* Thống kê THẬT cho hàng sao của hero mới (redesign
   * 2026-12-04): sao TB + số lượt từ đúng nguồn đánh giá của
   * từng họ; đã bán: catalog/boost từ getPuniCardStats, decor
   * đếm đơn PremiumOrder đã trả/giao của đúng món. */
  const cardStats = await safe(() => getPuniCardStats(), null);
  const decorSold = r.kind === "decor"
    ? await safe(async () => {
        const { prisma } = await import("@/lib/db");
        return prisma.premiumOrder.count({ where: { status: { in: ["PAID", "DELIVERED", "COMPLETED"] }, variant: { productId: r.id } } });
      }, 0)
    : 0;
  const detailStats = {
    average: reviews?.stats?.average ?? 0,
    ratedTotal: reviews?.stats?.ratedTotal ?? 0,
    sold: r.kind === "product" ? (cardStats?.products[r.id]?.sold ?? 0) : r.kind === "boost" ? (cardStats?.boost.sold ?? 0) : decorSold,
  };

  /* FORM MUA THẬT (tái cấu trúc 2026-12-03): target cho
   * BuyNowPanel dùng chung với shop — Premium dùng variants
   * của catalog (priceVnd dạng chuỗi như API catalog), Boost
   * dùng gói, Decor dùng variants của món. */
  const pay = await pubPayCfg();
  /* Rail LIÊN QUAN chỉ còn ở Premium (Tín lệnh 2026-12-03
   * 18:03: Boost + Trang trí gỡ hẳn) — kind khác không tốn
   * truy vấn liên quan nữa. */
  const related = r.kind === "product" ? await relatedFor(r) : [];
  const buyTarget: BuyTarget | null =
    r.kind === "product"
      ? { type: "catalog", product: { id: r.id, name: r.title, description: r.description, categoryName: r.categoryName, cover: r.cover, variants: r.variants.map((v) => ({ id: v.id, productId: r.id, name: v.name, priceVnd: String(v.price), stockAvailable: typeof v.stockAvailable === "number" ? v.stockAvailable : 10, soldOut: v.soldOut, stockCap: v.stockCap, customFields: v.customFields })) } }
      : r.kind === "boost"
        ? { type: "boost", pkg: { id: r.id, name: r.title, boosts: r.boosts, months: r.months, priceVnd: r.priceVnd, outOfStock: r.outOfStock, stockState: r.stockState } }
        : r.kind === "decor"
          ? { type: "decor", name: r.title, productId: r.id, variants: r.variants.map((v) => ({ id: Number(v.id), name: v.name, price: v.price, outOfStock: v.outOfStock })) }
          : null;

  /* BỐ CỤC THEO MẪU SHOP CŨ (Tín lệnh 2026-12-03 15:19;
   * mẫu thật PremiumDetailView): hero panel (breadcrumb +
   * bìa 31% / thông tin 69%) → khu chính 73/27 (trái: khối
   * mua rồi khối thông tin; phải: thẻ quyền lợi sticky) →
   * liên quan → đánh giá cuối trang. Chức năng giữ nguyên. */
  /* Giá hero nay do DetailInteractive (client) tính theo biến
   * thể đang chọn trong form mua dùng chung — không còn khối
   * giá server riêng ở đây. */
  /* DANH MỤC DISCORD (Tín lệnh 2026-12-03 15:42): Boost +
   * Trang trí đều thuộc danh mục "Discord" (seed ở catalog
   * phía bot) — nhãn danh mục + mắt xích giữa của breadcrumb
   * ở cả hai loại đều hiện "Discord" (tên riêng, không dịch). */
  const heroCat = r.kind === "product" ? (r.categoryName || "Premium") : "Discord";
  const heroMid = r.kind === "product"
    ? { label: r.categoryName || t.chipPremium, href: "/" }
    : r.kind === "boost"
      ? { label: "Discord", href: "/" }
      : { label: "Discord", href: DECOR_LIST_PATH };
  /* heroStats cũ đã gộp vào detailStats phía trên (hàng sao
   * nằm trong .kk-drate của DetailInteractive). */

  return (
    <DetailShell shopName={shopName} viewer={viewer} googleConfigured={googleConfigured}>
      {/* Ghi nhận ĐÃ XEM phía khách (mục "Sản phẩm đã xem" ở
          trang chủ — Tín lệnh 2026-12-04 14:18). */}
      <RecordView
        vkey={r.kind === "boost" ? "boost-hub" : `${r.kind}-${r.id}`}
        title={r.title}
        href={r.kind === "product"
          ? (r.categorySlug ? `/${r.categorySlug}/${r.slug}` : `/san-pham/${r.slug}`)
          : r.kind === "boost"
            ? `${BOOST_PATH}?pkg=${r.id}`
            : decorItemPath(r.collectionSlug, { id: r.id, name: r.title })}
        priceFrom={r.kind === "boost" ? r.priceVnd : (r.variants.length ? Math.min(...r.variants.map((v) => v.price)) : null)}
        cover={r.kind === "product" ? r.cover : r.kind}
        image={r.kind === "decor" ? (r.animUrl || r.imageUrl) : r.kind === "product" ? r.imageUrl : null}
        rating={detailStats.average || null}
        reviewCount={detailStats.ratedTotal}
        sold={detailStats.sold}
        delivery={r.kind === "product"
          ? (r.variants.length ? r.delivery : undefined)
          : "auto"}
        outOfStock={r.kind === "product"
          ? (r.variants.length > 0 && r.variants.every((v) => v.soldOut))
          : r.outOfStock}
      />
      {/* Breadcrumb NGOÀI card hero (Tín lệnh 2026-12-03 15:42):
          thanh đường dẫn nằm trên nền trang, phía trên panel.
          Món decor hiện ĐỦ chuỗi theo dữ liệu (Tín chốt
          2026-12-03 17:09): Trang chủ › Discord › Bộ sưu tập
          › <tên bộ> › <tên món> — không phụ thuộc số đoạn URL. */}
      {r.kind === "decor" ? (
        <nav className="dt-crumbs" aria-label="breadcrumb">
          <a href="/">{t.backHome}</a>
          <span className="sep">›</span>
          <a href="/">Discord</a>
          <span className="sep">›</span>
          <a href={DECOR_LIST_PATH}>{t.collectionLabel}</a>
          <span className="sep">›</span>
          <a href={decorCollectionPath(r.collectionSlug)}>{r.collectionName}</a>
          <span className="sep">›</span>
          <b>{r.title}</b>
        </nav>
      ) : (
        <nav className="dt-crumbs" aria-label="breadcrumb">
          <a href="/">{t.backHome}</a>
          <span className="sep">›</span>
          <a href={heroMid.href}>{heroMid.label}</a>
          <span className="sep">›</span>
          <b>{r.title}</b>
        </nav>
      )}
      {/* HERO CHUẨN HOÁ + CARD MÔ TẢ THU/MỞ + PANEL MUA dùng
          chung state (Tín lệnh 2026-12-03 18:05 + 18:08, sửa
          19:17): bìa + 2 nút tim/chuông, tên, các dòng thông
          tin có icon, giá theo biến thể đang chọn. Card tên
          KHÔNG còn 2 nút mua — [Thêm giỏ hàng] [Thanh toán]
          nằm NGANG ở panel mua; card tên của decor mang nút
          Thử trang trí. Mô tả cũ trong cột trái (dt-info) đã
          gỡ — nội dung chuyển vào DescCard ngay dưới hero. */}
      {buyTarget ? (
        <DetailInteractive
          entity={
            r.kind === "product" ? { entityType: "product", entityId: r.id }
            : r.kind === "decor" ? { entityType: "decor", entityId: String(r.id) }
            : { entityType: "boost", entityId: "hub" }
          }
          coverBare={r.kind === "decor" && !!r.decorKind && r.decorKind.toLowerCase().includes("nameplate") && !!(r.animUrl || r.imageUrl)}
          cover={
            r.kind === "decor" && !!r.decorKind && r.decorKind.toLowerCase().includes("nameplate") && (r.animUrl || r.imageUrl) ? (
              /* NAMEPLATE: hero là ĐÚNG thanh artwork tỉ lệ
                 gốc 1240x220, không bọc khung bìa chung (Tín
                 lệnh 2026-12-04 14:01 — khung kk ép thanh
                 thành dải mỏng giữa khối đen khổng lồ). Tên
                 trên thanh = tên mẫu "Puni Store" như cách
                 trình bày DecorCoverPreview hiện hành. */
              <NameplateBar src={(r.animUrl || r.imageUrl) as string} name="Puni Store" namePx={17} />
            ) : r.kind === "decor" ? (
              (r.animUrl || r.imageUrl || r.fx) ? (
                <DecorCoverPreview kind={r.decorKind} imageUrl={r.imageUrl} animUrl={r.animUrl} fx={r.fx} name={r.title} namePx={17} />
              ) : (
                <PubCover kind="decor" title={r.title} uid={`decor-${r.id}`} lang={lang} />
              )
            ) : r.kind === "boost" ? (
              <PubCover kind="boost" title={r.title} uid={`boost-${r.id}`} boosts={r.boosts} months={r.months} lang={lang} />
            ) : r.imageUrl ? (
              /* Sản phẩm có ảnh bìa THẬT -> hero dùng đúng ảnh
                 đó như trang chi tiết Premium (cùng khung
                 kk-dcover + class dtimg), không vẽ bìa khác. */
              // eslint-disable-next-line @next/next/no-img-element
              <img className="dtimg" src={r.imageUrl} alt="" />
            ) : (
              <PubCover kind={r.cover} title={r.title} uid={`prod-${r.id}`} lang={lang} />
            )
          }
          title={r.title}
          slug={r.kind === "product" ? r.slug : r.kind === "decor" ? decorItemSlug(r.title, r.id) : `boost-${r.id}`}
          categoryLabel={heroCat}
          categoryHref={r.kind === "product" ? (r.categorySlug ? `/?cat=${r.categorySlug}#dich-vu` : "/#dich-vu") : "/?cat=discord#dich-vu"}
          metaNode={
            <span>
              {r.kind === "product"
                ? (r.variants.length
                    ? t.variantsSelling.replace("{n}", String(r.variants.length))
                    /* 0 gói: bỏ dòng "0 gói đang bán" — trạng
                       thái liên hệ nằm ở pill + hàng giá. */
                    : (t.kkContact || PUB_DICT.vi.kkContact))
                : r.kind === "boost"
                  ? t.boostTermLine.replace("{boosts}", String(r.boosts)).replace("{months}", String(r.months))
                  : <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><ISparkles size={14} />{t.inCollection} <a href={decorCollectionPath(r.collectionSlug)} style={{ fontWeight: 700, color: "#078A77" }}>{r.collectionName}</a></span>}
            </span>
          }
          desc={r.kind === "product" ? r.description : r.kind === "boost" ? t.boostDesc : r.tagline}
          target={buyTarget}
          pay={pay}
          supportEmail={site?.support_email || ""}
          inviteUrl={site?.discord_invite_url || "https://discord.gg/punistore"}
          stats={detailStats}
          manual={r.kind === "product" && r.delivery === "manual"}
          tryOnHref={r.kind === "decor" ? `/#/tryon/i/${r.id}` : undefined}
        />
      ) : null}
      {/* Rail liên quan CHỈ còn ở Premium (Tín lệnh 18:03). */}
      {r.kind === "product" ? <PubRelatedRow title={t.relatedTitle} items={related} /> : null}
      <ReviewsSection
        list={reviews}
        dict={t}
        lang={lang}
        sub={r.kind === "product"
          ? t.reviewsForProduct
          : r.kind === "decor"
            ? t.reviewsSharedDecor
            : t.reviewsForBoost}
        form={r.kind === "product"
          ? await pubProductReviewForm(viewerId, r.id)
          : r.kind === "decor"
            ? await pubGeneralReviewForm(viewerId)
            : null}
        googleConfigured={googleConfigured}
      />
    </DetailShell>
  );
}

/** Điểm vào cho ROUTE MỚI /<danh-mục>/... (route nội bộ
 *  /pub/[cat]/[slug] + /pub/[cat]/[slug]/[sub]/[item]): route
 *  đó đã tự kiểm segment danh mục khớp dữ liệu rồi mới gọi —
 *  hàm này chỉ render, không redirect. */
export async function renderDetailCategorized(slug: string, sp: { pkg?: string }) {
  return DetailView({ slug, sp });
}


/** TRANG CHI TIẾT PREMIUM WEB BẢN MỚI (server) — di trú
 *  2026-12-04 theo lệnh Tín 14:49: /premium/<slug> dùng cùng
 *  DetailView kk với các họ khác (PremiumWebBuyClient) thay
 *  cho PremiumDetailView cũ tiền-redesign (còn câu chữ "mua
 *  bằng số dư" ngược mô hình). CHỈ THAY VIEW: dữ liệu +
 *  guards + luồng tiền (buyPremiumAction -> createPremiumOrder,
 *  flash áp ở tầng tạo đơn) GIỮ NGUYÊN như bản cũ.
 *  PremiumDetailView cũ VẪN được trang dashboard dùng —
 *  không đụng vào. */
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { getSettings, siteUrlFromSettings } from "@/lib/settings";
import { productImages } from "@/lib/format";
import { siteBaseUrl } from "@/lib/email-verify";
import { getServerI18n, pickLocalized } from "@/lib/lang-server";
import { moduleOn } from "@/lib/modules";
import { regularCatalogWhere } from "@/lib/order-scope";
import { premiumCardsFor } from "@/components/premium-views";
import { ReviewsSection, getPubViewer } from "./detail-shared";
import { PUB_DICT, type Lang, type PubDict } from "./i18n";
import type { PuniFeedbackList } from "@/lib/puni-store-db";
import { RecordRecentView } from "@/components/recent";
import { resolvePremiumReviewIdentity } from "@/lib/premium-review";
import { RichText } from "@/components/rich-text";
import { getActiveFlashSale, flashAppliesToProduct, applyFlashAmount, getFlashUsageMap, flashPercentWithUsage } from "@/lib/flash";
import { resolveDeliveryType, variantSoldOut, isQtyTracked } from "@/lib/variant-stock";
import { parseCustomFieldDefs } from "@/lib/custom-fields";
import { buyPremiumAction } from "@/app/actions/user";
import { PremiumWebBuyClient } from "./premium-buy-client";
import { PubRelatedRow, type PubRelatedItem } from "./buy-section";
import type { PubCoverKind } from "./types";

function plain(s: string): string {
  return s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

/** Che tên người đánh giá kiểu shopkey: "admin" -> "ad***n"
 *  (giữ đúng mức hiển thị của khối đánh giá Premium cũ — dữ
 *  liệu đưa vào component dùng chung đã che sẵn ở đây). */
function maskName(u: string): string {
  if (!u) return "***";
  if (u.length <= 3) return u.charAt(0) + "***";
  return u.slice(0, 2) + "***" + u.slice(-1);
}

export async function PremiumWebDetailView({ slug, searchParams }: {
  slug: string;
  searchParams?: { msg?: string; err?: string };
}) {
  const { L, lang: srvLang } = await getServerI18n();
  const product = await prisma.premiumProduct.findUnique({
    where: { slug },
    include: { category: true, variants: { where: { active: true }, orderBy: [{ sort: "asc" }, { price: "asc" }] } },
  });
  /* Guards GIỮ NGUYÊN bản cũ: ẩn sản phẩm bị khoá, sản phẩm
     thuộc nhà cung cấp ngoài và sản phẩm dùng nhóm Telegram. */
  if (!product || !product.active || product.providerId != null || product.variants.some((v) => v.providerGroup)) notFound();
  const session = await getSession();
  /* PHIÊN CỬA WEB (activity_session via="web") — CÙNG nguồn
   * sự thật với header công khai (getPubViewer ở DetailShell):
   * khách đăng nhập tại cửa web (popup Discord) CHỈ có
   * phiên này, không có phiên dashboard smmv2_session. Trước
   * đây panel mua chỉ nhìn phiên dashboard -> khách ĐÃ đăng
   * nhập vẫn bị coi là vãng lai: hiện card "Đăng nhập để đặt
   * hàng" dưới panel + nút Đặt hàng hoá thành link đăng nhập
   * (Tín báo 2026-12-05 00:07). Nay: có phiên dashboard ->
   * đường mua dashboard như cũ; chỉ có phiên web -> đường mua
   * trực tiếp trên web như các họ khác (API shop theo phiên
   * web -> /checkout/<mã>); không phiên nào -> khách vãng lai. */
  const webViewer = await getPubViewer().catch(() => null);
  const buyMode: "dash" | "web" | "guest" = session ? "dash" : webViewer ? "web" : "guest";

  /* DANH TÍNH cho FORM ĐÁNH GIÁ ở cuối trang: CÙNG nguồn sự
   * thật với header + panel mua (resolvePremiumReviewIdentity
   * ở lib/premium-review — phiên dashboard HOẶC phiên cửa
   * web). Trước đây form chỉ nhìn `session` (dashboard) ->
   * khách chỉ đăng nhập cửa web bị form coi là chưa đăng
   * nhập (cảnh báo/nút Đăng nhập sai, đơn đã mua cũng không
   * nhận) — phát hiện phụ của lượt sửa card login, cùng gốc
   * rễ, sửa 2026-12-05. */
  const reviewIdentity = await resolvePremiumReviewIdentity();
  const reviewUserId = reviewIdentity.userId;

  /* Các truy vấn dưới đây CHÉP NGUYÊN từ PremiumDetailView cũ
     (kho, đã bán, trần số lượng, mã giảm xem trước, flash) —
     chỉ phần hiển thị thay đổi. */
  const settings = await getSettings();
  const stocks = await prisma.premiumStock.groupBy({ by: ["variantId"], where: { status: "AVAILABLE", variantId: { in: product.variants.map((v) => v.id) } }, _count: true });
  const stockMap = new Map(stocks.map((x) => [x.variantId, x._count]));
  const sold = await prisma.premiumOrder.count({ where: { variantId: { in: product.variants.map((v) => v.id) }, status: { not: "CANCELED" } } });
  const maxQty = parseInt(settings.premium_max_qty) || 50;

  /* Danh sách mã giảm để xem trước — CHỈ khi đăng nhập (một
     trong hai phiên) + module promo mở; việc áp thật vẫn do
     tầng tạo đơn của đúng đường mua chốt ở server. */
  const promoPreview: { code: string; type: string; value: number; maxDiscount: number; minOrder: number }[] = buyMode !== "guest" && (await moduleOn("promo"))
    ? (await prisma.discountCode.findMany({
        where: {
          active: true,
          scope: { in: ["ALL", "PREMIUM"] },
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: new Date() } }] },
            { OR: [{ endsAt: null }, { endsAt: { gte: new Date() } }] },
          ],
        },
        select: { code: true, type: true, value: true, maxDiscount: true, minOrder: true, usageLimit: true, usedCount: true },
      }))
        .filter((c) => c.usageLimit === 0 || c.usedCount < c.usageLimit)
        .map((c) => ({ code: c.code, type: c.type, value: c.value, maxDiscount: c.maxDiscount, minOrder: c.minOrder }))
    : [];

  const flashSale = await getActiveFlashSale("PREMIUM");
  // Hết lượt sale -> % = 0 như tầng tính tiền (lib/flash).
  const flashUsageD = flashSale ? await getFlashUsageMap(flashSale.id).catch(() => new Map<number, number>()) : new Map<number, number>();
  const flashPct = flashPercentWithUsage(flashSale, product.id, flashUsageD);

  const dName = pickLocalized(srvLang, product.nameEn, product.name) || product.name;
  const dTagline = pickLocalized(srvLang, product.taglineEn, product.tagline);
  const dDescription = pickLocalized(srvLang, product.descriptionEn, product.description);
  const dBuyNote = pickLocalized(srvLang, product.buyNoteEn, product.buyNote);
  const dWarranty = pickLocalized(srvLang, product.warrantyInfoEn, product.warrantyInfo);
  const dGuide = pickLocalized(srvLang, product.usageGuideEn, product.usageGuide);
  const images = productImages(product.images, product.imageUrl);
  const coverImage = images[0] || null;

  const reviewAgg = await prisma.premiumReview.aggregate({ where: { productId: product.id }, _avg: { rating: true }, _count: true });
  const avgRating = reviewAgg._avg.rating || 0;
  const reviewCount = reviewAgg._count || 0;

  /* ĐÁNH GIÁ — ĐỒNG BỘ GIAO DIỆN (Tín bắt lỗi 2026-12-04
   * 23:31 "form đánh giá sao mỗi trang khác nhau"): trang này
   * TRƯỚC ĐÂY dùng component riêng ProductReviews (khuôn
   * Tailwind của dashboard: thẻ card, tên che, nút Hữu ích,
   * form khác hẳn) trong khi mọi họ khác dùng ReviewsSection
   * + ReviewFormPub. Nay Premium cũng đổ dữ liệu vào ĐÚNG
   * component dùng chung đó: kênh dữ liệu giữ nguyên
   * (PremiumReview + phiên tài khoản web, trạng thái form
   * tính đúng luật của submitPremiumReviewAction: có đơn
   * chứa đúng sản phẩm, trạng thái không CANCELED/REFUNDED;
   * 1 khách 1 đánh giá) — chỉ GIAO DIỆN + hành vi form là
   * về một khuôn. ProductReviews từ đây chỉ còn phục vụ các
   * trang dashboard (khuôn riêng của khu đó).
   * DANH TÍNH tính trạng thái form: resolvePremiumReviewIdentity
   * (phiên dashboard hoặc phiên cửa web — xem ghi chú ở
   * reviewIdentity phía trên); trước 2026-12-05 chỉ tính
   * theo phiên dashboard nên khách cửa web bị tính sai. */
  /* Mọi gói (kể cả đã tắt bán) — khớp đúng tập gói mà luật
   * nộp ở lib/premium-review xét khi kiểm đơn đã mua. */
  const variantIdsAll = (await prisma.premiumVariant.findMany({ where: { productId: product.id }, select: { id: true } })).map((v) => v.id);
  const [reviewDist, reviewList, myPurchase, myReview] = await Promise.all([
    prisma.premiumReview.groupBy({ by: ["rating"], where: { productId: product.id }, _count: true }),
    prisma.premiumReview.findMany({ where: { productId: product.id }, orderBy: { createdAt: "desc" }, take: 10, include: { user: { select: { username: true } } } }),
    reviewUserId != null
      ? prisma.premiumOrder.findFirst({ where: { userId: reviewUserId, variantId: { in: variantIdsAll }, status: { notIn: ["CANCELED", "REFUNDED"] } }, select: { id: true } })
      : null,
    reviewUserId != null
      ? prisma.premiumReview.findUnique({ where: { productId_userId: { productId: product.id, userId: reviewUserId } }, select: { rating: true, content: true, imageUrl: true } })
      : null,
  ]);
  const reviewerIds = Array.from(new Set(reviewList.map((r) => r.userId)));
  const reviewerOrders = reviewerIds.length
    ? await prisma.premiumOrder.findMany({ where: { userId: { in: reviewerIds }, variantId: { in: variantIdsAll }, status: { notIn: ["CANCELED", "REFUNDED"] } }, orderBy: { createdAt: "desc" }, select: { userId: true, variant: { select: { name: true } } } })
    : [];
  const variantByUser = new Map<number, string>();
  for (const o of reviewerOrders) if (!variantByUser.has(o.userId)) variantByUser.set(o.userId, o.variant.name);
  const distCounts: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  for (const d of reviewDist) {
    const star = Number(d.rating);
    if (Number.isInteger(star) && star >= 1 && star <= 5) distCounts[star - 1] += typeof d._count === "number" ? d._count : 0;
  }
  const reviewListData: PuniFeedbackList = {
    total: reviewCount,
    items: reviewList.map((r) => ({
      id: String(r.id),
      content: r.content,
      createdAt: r.createdAt.toISOString(),
      customerName: maskName(r.user.username),
      productName: dName,
      variantName: variantByUser.get(r.userId) ?? null,
      rating: r.rating,
      imageUrl: r.imageUrl ?? null,
    })),
    stats: reviewCount > 0 ? { average: Math.round(avgRating * 10) / 10, ratedTotal: reviewCount, counts: distCounts } : null,
  };
  const pubLangKey = (srvLang in PUB_DICT ? srvLang : "vi") as Lang;
  const pubT: PubDict = PUB_DICT[pubLangKey];
  const premiumReviewForm = {
    mode: "premium" as const,
    slug: product.slug,
    loggedIn: reviewIdentity.loggedIn,
    state: myReview ? ("already_reviewed" as const) : myPurchase ? ("can_review" as const) : ("no_order" as const),
    ownReview: myReview ? { rating: myReview.rating, content: myReview.content, imageUrl: myReview.imageUrl ?? null } : null,
  };

  /* SEO JSON-LD — CHÉP NGUYÊN bản cũ (Product + BreadcrumbList,
     giá = gói rẻ nhất sau giảm flash, còn hàng theo logic gói,
     điểm đánh giá chỉ khi thật có). */
  const seoLd = (() => {
    const sb = siteUrlFromSettings(settings) || (() => { try { return siteBaseUrl(); } catch { return ""; } })();
    const abs = (u: string) => (u.startsWith("http") ? u : sb + u);
    const cheapest = product.variants.length ? Math.min(...product.variants.map((v) => v.price)) : 0;
    const price = flashPct > 0 ? applyFlashAmount(cheapest, flashPct) : cheapest;
    const anyInStock = product.variants.some((v) => !variantSoldOut(v, product.fulfillment));
    const prod: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: dName,
      ...(plain(dTagline || dDescription || "") ? { description: plain(dTagline || dDescription || "").slice(0, 300) } : {}),
      ...(images[0] ? { image: abs(images[0]) } : {}),
      offers: {
        "@type": "Offer",
        ...(sb ? { url: `${sb}/premium/${product.slug}` } : {}),
        priceCurrency: "USD",
        /* Chưa có gói -> KHÔNG khai giá (trước đây khai 0 —
         * sai dữ kiện; trang thật hiện "Liên hệ"). */
        ...(product.variants.length ? { price } : {}),
        availability: anyInStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      },
      ...(reviewAgg._count > 0 ? { aggregateRating: { "@type": "AggregateRating", ratingValue: Math.round(avgRating * 10) / 10, reviewCount: reviewAgg._count } } : {}),
    };
    const crumbs = {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: L("Trang chủ"), item: sb + "/" },
        { "@type": "ListItem", position: 2, name: L("Sản phẩm"), item: sb + "/premium" },
        { "@type": "ListItem", position: 3, name: dName, item: `${sb}/premium/${product.slug}` },
      ],
    };
    return [prod, crumbs];
  })();

  const relatedRaw = await prisma.premiumProduct.findMany({
    where: { active: true, categoryId: product.categoryId, id: { not: product.id }, ...regularCatalogWhere() },
    orderBy: { sort: "asc" }, take: 4,
    include: { variants: { where: { active: true }, orderBy: { price: "asc" }, select: { id: true, name: true, price: true, providerGroup: true, deliveryType: true } } },
  });
  const relatedCards = await premiumCardsFor(relatedRaw);
  const related: PubRelatedItem[] = relatedCards.map((c) => ({
    href: `/premium/${c.slug}`,
    title: c.name,
    priceVnd: c.minPrice > 0 ? c.minPrice : null,
    imageUrl: c.image,
    cat: product.category?.name || "Premium",
    cover: {
      kind: (c.slug.includes("capcut") || c.name.toLowerCase().includes("capcut") ? "capcut" : "premium") as PubCoverKind,
      uid: `rel-${c.slug}`,
    },
    delivery: c.manual ? "manual" : "auto",
    stat: { avg: c.rating || null, rated: c.reviewCount, sold: c.sold },
    outOfStock: c.instant && !c.hasStock,
  }));

  const variants = product.variants.map((v) => ({
    id: v.id,
    name: pickLocalized(srvLang, v.nameEn, v.name) || v.name,
    price: v.price,
    warrantyDays: v.warrantyDays,
    delivery: resolveDeliveryType(v.deliveryType, product.fulfillment),
    soldOut: variantSoldOut(v, product.fulfillment),
    stock: stockMap.get(v.id) ?? 0,
    stockQty: isQtyTracked(product.fulfillment, v.stockQty) ? v.stockQty : null,
    detail: v.providerGroup ? null : pickLocalized(srvLang, v.detailEn, v.detail) || null,
    note: v.providerGroup ? null : v.providerNote || null,
    /* Trường tuỳ chỉnh của gói (admin khai ở /tinklh/goi): panel
       mua render khối "Thông tin Order" cho gói đang chọn;
       createPremiumOrder validate lại ở server. */
    customFields: parseCustomFieldDefs(v.customFields),
  }));
  const stockState: "in" | "out" = variants.some((v) => !v.soldOut) ? "in" : "out";
  // Nút vuông thêm-giỏ phải hiện cho CẢ khách vãng lai: giỏ mặt
  // công khai là GIỎ CHUNG phía khách (app/w/cart-store — khách
  // vãng lai cũng dùng được), chỉ thanh toán mới cần đăng nhập.
  // Gate theo session như trước làm khách chưa đăng nhập mất hẳn
  // nút giỏ trong form mua (Tín báo 2026-12-04 20:07) — bỏ gate,
  // luôn truyền cartProduct. (Trước 2026-12-05 nút ghi vào giỏ
  // localStorage của mặt dashboard nên bấm mà giỏ công khai vẫn
  // 0 — đã sửa ở premium-buy-client, xem addCurrentToCart.)
  const cartProduct = {
    id: product.id,
    name: dName,
    groups: Object.fromEntries(product.variants.map((v) => [v.id, v.providerGroup as string | null])),
  };

  const relatedTitle = L("Sản phẩm liên quan");

  const prices = product.variants.map((v) => v.price).filter((x) => x > 0);
  return (
    <>
      {seoLd.map((ld, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      ))}
      <RecordRecentView item={{ productId: product.id, slug: product.slug, name: dName, price: prices.length ? Math.min(...prices) : 0, image: images[0] || null }} />
      <nav className="dt-crumbs" aria-label="breadcrumb">
        <a href="/">{L("Trang chủ")}</a>
        <span className="sep" aria-hidden="true">›</span>
        <a href="/">{product.category?.name || "Premium"}</a>
        <span className="sep" aria-hidden="true">›</span>
        <b aria-current="page">{dName}</b>
      </nav>

      {searchParams?.err ? (
        <div style={{ background: "#FDECEA", color: "#B3261E", borderRadius: 14, padding: "12px 14px", fontSize: 14, fontWeight: 600, marginBottom: 14 }}>{searchParams.err}</div>
      ) : searchParams?.msg ? (
        <div style={{ background: "#E6F7F4", color: "#0B6B4F", borderRadius: 14, padding: "12px 14px", fontSize: 14, fontWeight: 600, marginBottom: 14 }}>{searchParams.msg}</div>
      ) : null}

      <PremiumWebBuyClient
        title={dName}
        tagline={dTagline || null}
        slug={product.slug}
        categoryLabel={product.category?.name || "Premium"}
        image={coverImage}
        coverKind={(product.slug.includes("capcut") || dName.toLowerCase().includes("capcut") ? "capcut" : "premium") as PubCoverKind}
        stats={{ average: avgRating, ratedTotal: reviewCount, sold }}
        stockState={stockState}
        flashPct={flashPct}
        variants={variants}
        loggedIn={buyMode !== "guest"}
        buyMode={buyMode}
        action={buyPremiumAction}
        buyNote={dBuyNote || null}
        maxQty={maxQty}
        promos={promoPreview}
        fulfillment={product.fulfillment}
        manual={product.fulfillment === "MANUAL"}
        desc={dDescription ? plain(dDescription) : null}
        cartProduct={cartProduct}
        productImage={coverImage}
        noPlans={product.variants.length === 0}
        supportEmail={settings.support_email || ""}
        inviteUrl={settings.discord_invite_url || "https://discord.gg/punistore"}
      />

      {dWarranty ? (
        <section className="kk-desc">
          <h3 className="kk-dhead">{L("Thông tin bảo hành")}</h3>
          <RichText value={dWarranty} className="text-sm leading-relaxed" />
        </section>
      ) : null}
      {dGuide ? (
        <section className="kk-desc">
          <h3 className="kk-dhead">{L("Hướng dẫn sử dụng")}</h3>
          <RichText value={dGuide} className="text-sm leading-relaxed" />
        </section>
      ) : null}

      <PubRelatedRow title={relatedTitle} items={related} />
      {/* Đánh giá LUÔN ở cuối trang (luật Tín 2026-11-15) —
          component DÙNG CHUNG ReviewsSection như mọi họ khác
          (đồng bộ giao diện 2026-12-04); kênh dữ liệu Premium
          giữ nguyên qua form mode "premium". */}
      <ReviewsSection
        list={reviewListData}
        sub={pubT.reviewsForProduct}
        dict={pubT}
        lang={pubLangKey}
        form={premiumReviewForm}
      />
    </>
  );
}

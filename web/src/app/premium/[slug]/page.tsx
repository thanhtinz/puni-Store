import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { listShopCatalog } from "@/lib/shop-catalog";
import { categorySlugOf } from "@/lib/puni-urls";
import { productImages } from "@/lib/format";
import { siteBaseUrl } from "@/lib/email-verify";
import { getSettings, getSiteUrl } from "@/lib/settings";
import { getServerI18n, pickLocalized } from "@/lib/lang-server";
import { getSocialConfig } from "@/lib/social-login";
import { getBotDisplayName } from "@/lib/discord-activity";
import { DetailShell, getPubViewer } from "@/app/pub/detail-shared";
import { PremiumWebDetailView } from "@/app/pub/premium-detail";
import { RecordView } from "@/app/pub/viewed";

export const dynamic = "force-dynamic";

/** Metadata SEO của trang chi tiết (đợt SEO 2026-11-08): admin đặt
 *  metaTitle/metaDescription riêng thì dùng đúng bản đó; để trống thì TỰ
 *  ĐỘNG = tên sản phẩm / mô tả ngắn (hoặc trích nội dung mô tả) — trước
 *  đợt này trang chi tiết không có metadata riêng, kế thừa toàn bộ tiêu
 *  đề/mô tả chung của site từ layout gốc. Ảnh OG giữ ảnh sản phẩm. */
export async function generateMetadata( { params: paramsPromise }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await paramsPromise;
  const product = await prisma.premiumProduct.findUnique({
    where: { slug: params.slug },
    select: { name: true, tagline: true, description: true, nameEn: true, taglineEn: true, descriptionEn: true, imageUrl: true, images: true, active: true, metaTitle: true, metaDescription: true },
  }).catch(() => null);
  if (!product || !product.active) return {};
  const plain = (html: string | null) => (html || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  const { lang } = await getServerI18n().catch(() => ({ lang: "vi" }));
  const title = product.metaTitle || pickLocalized(lang, product.nameEn, product.name) || product.name;
  const description = product.metaDescription || pickLocalized(lang, product.taglineEn, product.tagline) || plain(pickLocalized(lang, product.descriptionEn, product.description)).slice(0, 160) || undefined;
  const img = productImages(product.images, product.imageUrl)[0];
  const base = (await getSiteUrl().catch(() => "")) || siteBaseUrl();
  const abs = img ? (img.startsWith("http") ? img : base + img) : undefined;
  // Loại thẻ Twitter theo CẤU HÌNH SEO toàn web (đợt 121) — không cứng riêng.
  const s = await getSettings().catch(() => null);
  const twitterCard = s?.twitter_card === "summary" ? "summary" : "summary_large_image";
  return {
    title,
    description,
    openGraph: { title, description, type: "website", ...(abs ? { images: [abs] } : {}) },
    twitter: { card: twitterCard, title, description, ...(abs ? { images: [abs] } : {}) },
  };
}

/** Chi tiết Premium công khai — DI TRÚ sang giao diện chi tiết kk
 *  mới 2026-12-04 (lệnh Tín 14:49): DetailShell (chrome công khai
 *  duy nhất) + PremiumWebDetailView thay cho PublicFrame +
 *  PremiumDetailView cũ tiền-redesign (còn câu chữ số dư). URL
 *  /premium/<slug> + luồng tiền giữ nguyên; xem chi tiết không
 *  cần đăng nhập, form mua tự hiện theo phiên.
 *
 *  URL CANONICAL (Tín chốt scheme danh mục 2026-12-03, sửa
 *  dứt điểm 2026-12-04): sản phẩm thuộc catalog hợp nhất CÓ
 *  danh mục đang bật có nhà canonical là /<slug-danh-mục>/
 *  <slug> — route này CHUYỂN VĨNH VIỄN về đó; sản phẩm chưa
 *  có danh mục giữ /premium/<slug> làm nhà. Thân render tách
 *  thành renderPremiumDetail dùng chung để route danh mục
 *  (/pub/[cat]/[slug]) render ĐÚNG cùng một trang tại URL
 *  canonical, không qua redirect vòng. */
export async function renderPremiumDetail(slug: string, searchParams: { msg?: string; err?: string }) {
  const [site, viewer, googleCfg] = await Promise.all([
    getSettings().catch(() => null),
    getPubViewer(),
    getSocialConfig("google").catch(() => null),
  ]);
  let shopName = site?.site_name?.trim() || "";
  if (!shopName) {
    try { shopName = await getBotDisplayName(); } catch { shopName = "Puni Store"; }
  }
  /* Ghi nhận ĐÃ XEM phía khách (mục "Sản phẩm đã xem" ở trang
   * chủ — Tín lệnh 2026-12-04 14:18): chỉ nạp tên + giá từ +
   * ảnh bìa cho thẻ, lỗi thì bỏ qua. */
  const viewed = await prisma.premiumProduct.findUnique({
    where: { slug },
    select: { id: true, name: true, imageUrl: true, images: true, active: true, variants: { where: { active: true }, orderBy: { price: "asc" }, select: { price: true }, take: 1 } },
  }).catch(() => null);
  /* Tag bìa cho thẻ ĐÃ XEM (Tín lệnh 2026-12-05 15:28 — thẻ
   * đã xem phải gắn đủ tag như thẻ chuẩn): kiểu giao + hết
   * hàng tính từ ĐÚNG catalog hợp nhất — kiểu giao là cờ
   * delivery THẬT từ fulfillment, chỉ gắn khi có gói có giá
   * (chưa gói -> không pill); hết hàng = mọi gói soldOut
   * (gói thủ công không bao giờ soldOut oan). Catalog lỗi
   * thì thẻ ghi như cũ, không gắn tag đoán. */
  const viewedCatalog = await listShopCatalog().catch(() => null);
  const viewedProduct = viewedCatalog?.products.find((x) => x.slug === slug && x.active) ?? null;
  const viewedVars = viewedProduct
    ? viewedCatalog!.variants.filter((v) => v.productId === viewedProduct.id && v.active && Number(v.priceVnd) > 0)
    : [];
  const viewedDelivery = viewedVars.length ? viewedProduct!.delivery : undefined;
  const viewedOutOfStock = viewedVars.length > 0 && viewedVars.every((v) => v.soldOut);
  return (
    <DetailShell shopName={shopName} viewer={viewer} googleConfigured={!!googleCfg?.configured}>
      {viewed && viewed.active ? (
        <RecordView
          vkey={`premium-${viewed.id}`}
          title={viewed.name}
          href={`/premium/${slug}`}
          priceFrom={viewed.variants[0]?.price ?? null}
          cover="premium"
          image={productImages(viewed.images, viewed.imageUrl)[0] ?? null}
          delivery={viewedDelivery}
          outOfStock={viewedOutOfStock}
        />
      ) : null}
      <PremiumWebDetailView slug={slug} searchParams={searchParams} />
    </DetailShell>
  );
}

export default async function PremiumDetail( { params: paramsPromise, searchParams: searchParamsPromise }: { params: Promise<{ slug: string }>; searchParams: Promise<{ msg?: string; err?: string }> }) {
  const params = await paramsPromise;
  const searchParams = await searchParamsPromise;
  /* Canonical: SP catalog hợp nhất có danh mục đang bật ->
   * 308 về /<danh-mục>/<slug>; chưa có danh mục -> render
   * tại đây như cũ. Tra catalog lỗi thì KHÔNG chặn trang
   * (bỏ qua redirect, render bình thường). */
  const catalog = await listShopCatalog().catch(() => null);
  const p = catalog?.products.find((x) => x.slug === params.slug && x.active);
  const cs = p ? categorySlugOf(p.categoryId, catalog?.categories ?? []) : null;
  if (p && cs) {
    const qs = new URLSearchParams();
    if (searchParams?.msg) qs.set("msg", searchParams.msg);
    if (searchParams?.err) qs.set("err", searchParams.err);
    const q = qs.toString();
    permanentRedirect(`/${cs}/${params.slug}${q ? `?${q}` : ""}`);
  }
  return renderPremiumDetail(params.slug, searchParams);
}

import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { getCurrentUser } from "@/lib/auth";
import { PublicFrame } from "@/components/public-frame";
import { HomeModal } from "@/components/gates";
import { getServerI18n } from "@/lib/lang-server";
import { premiumCardsFor } from "@/components/premium-views";
import { HeroSlider, HomeShop, type HomeCard, type HomeCat, type HomeSlide } from "@/components/home-shop";
import { HomeFlashSale } from "@/components/home-flash";
import { getActiveFlashSale } from "@/lib/flash";
import { regularCatalogWhere } from "@/lib/order-scope";
import { productImages } from "@/lib/format";

export const dynamic = "force-dynamic";

/** Ghi đè SEO RIÊNG cho trang chủ (đợt 121 — Cấu hình → tab SEO): admin đặt
 *  seo_home_title/seo_home_description thì trang chủ dùng đúng bản đó (tiêu
 *  đề dùng nguyên văn qua `absolute`, không qua mẫu tiêu đề trang con);
 *  để trống cả hai -> {} để layout dùng mặc định toàn web như cũ. */
export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings().catch(() => null);
  const title = s?.seo_home_title?.trim() || "";
  const description = s?.seo_home_description?.trim() || "";
  if (!title && !description) return {};
  const { L } = await getServerI18n().catch(() => ({ L: (t: string) => t }));
  // Có mặt object twitter ở trang con thì Next không kế thừa `card` của layout
  // mà tự điền "summary" — phải đọc cùng setting twitter_card như layout (đợt 121).
  const cardType = s?.twitter_card === "summary" ? "summary" : "summary_large_image";
  return {
    ...(title ? { title: { absolute: L(title) } } : {}),
    ...(description ? { description: L(description) } : {}),
    openGraph: {
      ...(title ? { title: L(title) } : {}),
      ...(description ? { description: L(description) } : {}),
    },
    twitter: {
      card: cardType,
      ...(title ? { title: L(title) } : {}),
      ...(description ? { description: L(description) } : {}),
    },
  };
}

/** Trang chủ = CỬA HÀNG Premium theo cấu trúc shopkey (lệnh Tín 2026-11-07):
 *  slider hero → khối danh mục → Sản phẩm nổi bật → Sản phẩm bán chạy → Đã xem
 *  gần đây. Trang tổng quan khách đã bỏ hẳn — trang chủ là nhà của site, /dashboard
 *  chỉ còn chuyển hướng về đây. Màu theo hệ theme chung (sáng mặc định / tối khi
 *  khách bật), không còn da đen riêng của storefront hay tàn dư landing nào. */
export default async function HomePage() {
  const s = await getSettings();
  const { L, Ld, lang } = await getServerI18n();
  const user = await getCurrentUser().catch(() => null);
  const premiumOff = s.module_premium === "0";
  // Dải icon lối tắt dưới hero ĐÃ GỠ cùng ô Discord cuối cùng của nó
  // khi web shop Trang trí Discord đóng (gỡ nguồn decor đời đầu 2026-11-28);
  // các khu Steam / Telegram / Game Key / Gift Card đã gỡ hẳn từ
  // 2026-11-24, ô "Tất cả sản phẩm" bỏ từ 2026-11-08, ô "Mạng xã hội"
  // (SMM) gỡ 2026-11-12 — trang chủ nay chỉ còn catalog Premium.
  const homeModal = s.home_modal_enabled === "1" && s.home_modal_content?.trim() ? s.home_modal_content : null;

  let cats: HomeCat[] = [];
  let all: HomeCard[] = [];
  let best: HomeCard[] = [];
  let slides: HomeSlide[] = [];
  // Cờ slides hiện tại CÓ PHẢI banner admin thật không (đợt 125): nhánh
  // catalog trống ở dưới dùng cờ này để vẫn dựng hero khi admin đã tải
  // banner — trước đây nhánh trống nuốt luôn hero nên banner không hiện
  // dù đang bật (Tín báo 2026-11-13).
  let hasAdminBanners = false;
  let flash: { name: string; percent: number; endsAt: string; items: HomeCard[] } | null = null;

  if (!premiumOff) {
    const [catRows, products] = await Promise.all([
      prisma.premiumCategory.findMany({ where: { active: true }, orderBy: { sort: "asc" } }),
      prisma.premiumProduct.findMany({
        // Sản phẩm của các khu riêng (nhóm dedicated) — không lẫn
        // vào các mục Premium của trang chủ (nổi bật / bán chạy / đã xem /
        // danh mục); regularCatalogWhere lo phần lọc đó.
        where: { active: true, ...regularCatalogWhere() },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: { variants: { where: { active: true }, orderBy: { price: "asc" }, select: { id: true, name: true, price: true, providerGroup: true, deliveryType: true } } },
      }),
    ]);
    const cards = await premiumCardsFor(products as any);
    all = (products as any[]).map((p, i) => ({ ...cards[i], categoryId: p.categoryId }));
    // Khung Flash Sale trang chủ (lệnh Tín 2026-11-12): chỉ dựng khi có đợt
    // phạm vi PREMIUM/ALL đang chạy (getActiveFlashSale đã kẹp trần %) VÀ có
    // sản phẩm catalog thường THẬT SỰ được giảm — flashPct trên thẻ do chính
    // buildCardData tính từ cùng đợt đó (flashAppliesToProduct), minPrice > 0
    // mới có giá để giảm. Xếp đã bán giảm dần, tối đa 10 thẻ.
    const flashSale = await getActiveFlashSale("PREMIUM");
    if (flashSale) {
      const flashItems = [...all].filter((c) => c.flashPct > 0 && c.minPrice > 0).sort((a, b) => b.sold - a.sold).slice(0, 10);
      if (flashItems.length > 0) flash = { name: flashSale.name, percent: flashSale.percent, endsAt: flashSale.endsAt.toISOString(), items: flashItems };
    }
    // Bán chạy: xếp theo tổng đã bán thật (PremiumOrder); chưa có đơn nào thì
    // lấy các sản phẩm mới nhất để mục không trống.
    const soldRanked = [...all].filter((c) => c.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, 8);
    best = soldRanked.length > 0 ? soldRanked : all.slice(0, 8);
    // Khối danh mục: chỉ danh mục có sản phẩm thật; ảnh/màu lấy từ sản phẩm đầu.
    cats = (catRows as any[])
      .map((c) => {
        const first = all.find((x) => x.categoryId === c.id);
        return first ? { id: c.id, name: c.name, color: first.color, image: first.image, count: all.filter((x) => x.categoryId === c.id).length } : null;
      })
      .filter((x): x is HomeCat => !!x);
    // Slide hero từ dữ liệu thật: slide mở đầu của cửa hàng + tối đa 3 danh mục.
    const firstImage = all.find((c) => c.image)?.image || null;
    slides = [
      { title: L(s.site_name || ""), subtitle: L(s.site_tagline || ""), href: "/premium", cta: L("Xem tất cả"), image: firstImage, color: "#1d4ed8" },
      ...cats
        .filter((c) => c.image)
        .concat(cats.filter((c) => !c.image))
        .slice(0, 3)
        .map((c) => ({
          title: c.name,
          subtitle: `${all.filter((x) => x.categoryId === c.id).length} ${Ld("sản phẩm")}`,
          href: `/premium?cat=${c.id}`,
          cta: L("Mua ngay"),
          image: c.image,
          color: c.color,
        })),
    ];
    // Banner admin (lệnh Tín 2026-11-08 21:46): khi admin đã tải banner lên
    // thì hero chạy BANNER THẬT thay slide tự tạo — chỉ banner đúng ngôn ngữ
    // khách đang chọn (lang đã resolve vi/en); ngôn ngữ đó chưa có banner
    // thì tạm dùng bộ banner của ngôn ngữ còn lại để hero không bao giờ trống.
    // Công tắc module Banner trang chủ (đợt 126): tắt ở Admin → Mô-đun thì
    // banner admin KHÔNG thay slide (hasAdminBanners giữ false nên nhánh
    // shop trống cũng không dựng hero — tương tác với đợt 125 ở điểm này).
    const bannerRows = await prisma.homeBanner.findMany({ where: { active: true }, orderBy: [{ sort: "asc" }, { id: "asc" }] });
    if (bannerRows.length && s.hero_banner_enabled !== "0") {
      hasAdminBanners = true;
      const mine = bannerRows.filter((b) => b.lang === lang);
      const chosen = mine.length ? mine : bannerRows;
      slides = chosen.map((b) => ({ title: "", subtitle: "", href: b.href || "", cta: "", image: b.image, color: "#1d4ed8", bare: true }));
    }
  }

  return (
    <PublicFrame>
      {homeModal && user ? <HomeModal content={homeModal} /> : null}
      {premiumOff ? (
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-4 pt-5 sm:pt-6">
          <div className="card mt-10 p-8 text-center">
            <div className="text-lg font-bold text-slate-900">{L("Mảng Premium đang tạm ngưng")}</div>
            <p className="mt-2 text-sm text-slate-500">{L("Khu vực tài khoản Premium hiện không mở bán. Vui lòng quay lại sau.")}</p>
          </div>
        </main>
      ) : all.length === 0 ? (
        <>
          {/* Catalog trống NHƯNG admin đã tải banner: vẫn dựng hero y hệt
              nhánh đầy đủ phía trên thẻ trống (đợt 125 — trước đây nhánh
              này không render HeroSlider nên banner bị nuốt dù đang bật).
              Chưa có banner admin thì không thêm dòng DOM nào, nhánh trống
              giữ nguyên 100% như cũ. */}
          {hasAdminBanners && (
            <div className="mt-10 sm:mt-12">
              <HeroSlider slides={slides} />
            </div>
          )}
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-4 pt-5 sm:pt-6">
              <div className="card mt-10 p-8 text-center">
              <p className="text-sm text-slate-500">{L("Chưa có sản phẩm nào phù hợp.")}</p>
            </div>
          </main>
        </>
      ) : (
        <>
          {/* Hero FULL-BLEED: render ngoài <main> để tràn hết bề ngang
              viewport (lệnh Tín 2026-11-08 "banner bự ra hết cỡ"). Cách
              header một khoảng trống bằng khoảng nội dung chuẩn của trang
              (20px mobile / 24px desktop — Tín 2026-11-08 14:09 "vẫn sát
              header, thấp xuống nữa cái banner"): hero hạ xuống, khoảng
              trống hiện nền trang chứ không dính sát topbar. Chỉ gói ở
              trang chủ — các trang khác dùng chung PublicFrame không đổi. */}
          <div className="mt-10 sm:mt-12">
            <HeroSlider slides={slides} />
          </div>
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-4 pt-5 sm:pt-6">
            {/* Dải icon lối tắt NGAY DƯỚI hero, trên nền thường của trang
                (đính chính Tín 2026-11-08 21:10: không dải nền màu). */}
              {/* Khung Flash Sale: NGAY DƯỚI dải icon, TRÊN khối Danh mục
                (trong HomeShop) — không có đợt chạy thì flash = null, trang
                không thêm một dòng DOM nào (lệnh Tín 2026-11-12). */}
            {flash && <HomeFlashSale name={flash.name} percent={flash.percent} endsAt={flash.endsAt} items={flash.items} />}
            <HomeShop slides={slides} cats={cats} all={all} best={best} hero={false} />
          </main>
        </>
      )}
    </PublicFrame>
  );
}

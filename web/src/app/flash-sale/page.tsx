import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { getBotDisplayName } from "@/lib/discord-activity";
import { DetailShell, getPubViewer } from "@/app/pub/detail-shared";
import { PubCover } from "@/app/pub/icons";
import { premiumCardsFor } from "@/components/premium-views";
import type { PremiumCardData } from "@/components/premium-card";
import { regularCatalogWhere } from "@/lib/order-scope";
import { getActiveFlashSale, flashAppliesToProduct, applyFlashAmount } from "@/lib/flash";
import { FlashCountdownBoxes } from "./countdown";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Flash Sale — Puni Store" };

/** Trang FLASH SALE riêng (khôi phục 2026-12-04 theo lệnh Tín): liệt
 *  kê sản phẩm catalog đang được giảm theo đợt chạy + đếm ngược tới
 *  giờ kết thúc. Trạng thái luôn TRUNG THỰC theo đúng lib/flash phía
 *  server: có đợt đang chạy -> giá sale (áp qua đường mua hiện hành);
 *  chưa tới giờ -> hiện đợt sắp bắt đầu + đếm ngược tới giờ mở, giá
 *  vẫn là giá gốc; không có đợt nào -> trạng thái trống rõ ràng.
 *  Ngoài khung giờ giá sale KHÔNG áp ở tầng tính tiền (fail-closed)
 *  nên trang không bao giờ hứa giảm mà checkout không giảm.
 *
 *  GIAO DIỆN theo mockup khotaikhoan (redesign 2026-12-04):
 *  salehead nền kem viền đen bóng cứng + đồng hồ ô đen + lưới
 *  thẻ deal kk. Điểm không dựng theo mockup: tim yêu thích trên
 *  thẻ deal — API social chỉ hỗ trợ entity catalog bot/decor/
 *  boost, không có PremiumProduct web, gắn tim sẽ là nút chết.
 *  LƯỢT SALE: từ 2026-12-05 đợt flash có GIỚI HẠN LƯỢT theo sản
 *  phẩm (lib/flash) — thẻ của sản phẩm có đặt giới hạn hiện thêm
 *  dòng "Còn X lượt" bằng số THẬT từ FlashSaleUsage (qua
 *  premiumCardsFor.flashRemaining); sản phẩm không đặt giới hạn
 *  không hiện dòng này, không bịa số. */
export default async function FlashSalePage() {
  const s = await getSettings().catch(() => null);
  const shopName = s?.site_name || (await getBotDisplayName().catch(() => "Puni Store"));
  const viewer = await getPubViewer();

  const now = new Date();
  const active = await getActiveFlashSale("PREMIUM").catch(() => null);
  const moduleOff = s?.module_flashsale === "0";
  const upcoming = !active && !moduleOff
    ? await prisma.flashSale.findFirst({
        where: { active: true, startsAt: { gt: now }, OR: [{ scope: "ALL" }, { scope: "PREMIUM" }] },
        orderBy: { startsAt: "asc" },
      }).catch(() => null)
    : null;
  const cap = Math.max(0, Math.floor(Number(s?.flash_max_percent) || 0));
  const upcomingPct = upcoming ? (cap > 0 ? Math.min(upcoming.percent, cap) : upcoming.percent) : 0;

  const products = await prisma.premiumProduct.findMany({
    where: { active: true, ...regularCatalogWhere() },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: { variants: { where: { active: true }, orderBy: { price: "asc" }, select: { id: true, name: true, price: true, providerGroup: true, deliveryType: true } } },
  }).catch(() => []);
  const cards = products.length ? await premiumCardsFor(products as any) : [];

  const saleItems = active
    ? cards.filter((c) => c.flashPct > 0 && c.minPrice > 0).sort((a, b) => b.sold - a.sold)
    : [];
  const upcomingItems = upcoming
    ? cards.filter((c) => c.minPrice > 0 && flashAppliesToProduct(upcoming as any, c.productId)).sort((a, b) => b.sold - a.sold)
    : [];

  const fmt = (n: number) => `${new Intl.NumberFormat("vi-VN").format(Math.round(n))}đ`;
  const mode: "active" | "upcoming" | "empty" = active ? "active" : upcoming ? "upcoming" : "empty";
  const items = mode === "active" ? saleItems : mode === "upcoming" ? upcomingItems : [];

  const dealCard = (c: PremiumCardData) => {
    const salePrice = mode === "active" ? applyFlashAmount(c.minPrice, c.flashPct) : c.minPrice;
    /* Hết hàng trên thẻ flash CHỈ suy từ kho item cho hàng
     * TỰ ĐỘNG (instant = AUTO_STOCK) — hàng giao tay/API
     * không bao giờ "hết hàng" vì kho item trống (cùng luật
     * thẻ liên quan ở premium-detail; Tín bắt lỗi
     * 2026-12-05 12:27). */
    const oos = c.instant && !c.hasStock;
    return (
      <a key={c.productId} href={`/premium/${c.slug}`} className="kk-card kk-deal">
        <div className="kk-cover">
          {c.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="kk-img" src={c.image} alt="" loading="lazy" />
          ) : (
            <PubCover kind={/capcut/i.test(c.name) ? "capcut" : "premium"} title={c.name} uid={`fs-${c.productId}`} />
          )}
          {oos ? (
            <span className="badge" style={{ background: "#141414" }}>HẾT HÀNG</span>
          ) : mode === "active" ? (
            <span className="badge">SALE −{c.flashPct}%</span>
          ) : (
            <span className="badge" style={{ background: "#B54708" }}>SẮP MỞ</span>
          )}
          <span className="kk-dlv">
            {c.manual ? (
              <><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5zM4 7.5 12 12l8-4.5M12 12v9" /></svg>Thủ công · Tối đa 24h</>
            ) : (
              <><svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z" /></svg>Tự động · 2-5p</>
            )}
          </span>
        </div>
        <div className="kk-cbody">
          <div className="kk-name">{c.name}</div>
          <div className="kk-rate">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="#F5A301" aria-hidden="true"><path d="M12 2.5l2.95 5.98 6.6.96-4.78 4.66 1.13 6.58L12 17.57l-5.9 3.1 1.13-6.57L2.45 9.44l6.6-.96z" /></svg>
            {c.reviewCount > 0 ? <b style={{ color: "#1C2B4A" }}>{c.rating.toFixed(1)}</b> : <span>Chưa có đánh giá</span>}
            <span aria-hidden="true">|</span>
            <span>Đã bán {c.sold}</span>
          </div>
          <div className="kk-dealprice">
            {fmt(salePrice)}
            {mode === "active" ? <s>{fmt(c.minPrice)}</s> : null}
          </div>
          {mode === "active" && c.flashRemaining != null && (
            <div className="kk-flashleft" style={{ fontSize: 12, fontWeight: 700, color: c.flashRemaining > 0 ? "#B54708" : "#B42318" }}>
              {c.flashRemaining > 0 ? `Còn ${c.flashRemaining} lượt sale` : "Đã hết lượt sale"}
            </div>
          )}
          <span className={`kk-detailbtn${oos ? " gray" : ""}`}>{oos ? "Tạm hết hàng" : "Chi tiết"}</span>
        </div>
      </a>
    );
  };

  return (
    <DetailShell shopName={shopName} viewer={viewer}>
      <nav className="dt-crumbs" aria-label="breadcrumb">
        <a href="/">Trang chủ</a>
        <span className="sep">›</span>
        <b>Flash Sale</b>
      </nav>

      {mode === "empty" ? (
        <section className="kk-empty">
          <h1>Hiện chưa có đợt Flash Sale nào</h1>
          <p>Khi có đợt giảm giá chớp nhoáng, các sản phẩm đang sale sẽ hiện ở đây kèm đồng hồ đếm ngược.</p>
          <a href="/" className="homebtn">Về trang chủ mua sắm</a>
        </section>
      ) : (
        <>
          <section className="kk-salehead">
            <div className="lft">
              <span className="bolt">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="#141414" aria-hidden="true"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z" /></svg>
              </span>
              <div>
                <h1>FLASH <span className="r">SALE</span></h1>
                <span className="tag">GIÁ CHỈ TRONG KHUNG GIỜ</span>
                <p>
                  {mode === "active" ? (
                    <>Đợt <b>{active!.name}</b> đang chạy — giá các sản phẩm dưới đây <span className="hl">đã giảm thêm {active!.percent}%</span>, áp tự động khi thanh toán trong khung giờ.</>
                  ) : (
                    <>Đợt <b>{upcoming!.name}</b> sắp mở — <span className="hl">giảm {upcomingPct}%</span> khi đợt bắt đầu. Giá dưới đây vẫn là giá gốc cho tới giờ mở.</>
                  )}
                </p>
              </div>
            </div>
            <div className="rgt">
              <FlashCountdownBoxes
                targetIso={(mode === "active" ? active!.endsAt : upcoming!.startsAt).toISOString()}
                label={mode === "active" ? "KẾT THÚC SAU" : "BẮT ĐẦU SAU"}
              />
              <span className="note">{mode === "active" ? "Hết giờ, giá về như cũ" : "Đặt lịch — đừng bỏ lỡ"}</span>
            </div>
          </section>

          {items.length > 0 ? (
            <div className="kk-grid" style={{ marginTop: 20 }}>{items.map(dealCard)}</div>
          ) : (
            <section className="kk-empty" style={{ marginTop: 20 }}>
              <h1>{mode === "active" ? "Đợt đang chạy nhưng chưa có sản phẩm nào trong phạm vi được giảm" : "Đợt sắp mở chưa có sản phẩm nào trong phạm vi"}</h1>
              <p>Quay lại sau ít phút hoặc xem toàn bộ sản phẩm ở trang chủ.</p>
              <a href="/" className="homebtn">Về trang chủ mua sắm</a>
            </section>
          )}
        </>
      )}
    </DetailShell>
  );
}

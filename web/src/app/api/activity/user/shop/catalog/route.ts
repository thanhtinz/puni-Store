import { NextRequest, NextResponse } from "next/server";
import { getPuniCardStats, getPuniPayConfig, puniBntpayReady, puniSepayReady } from "@/lib/puni-store-db";
import { getShopCardStats, listShopCatalog } from "@/lib/shop-catalog";
import { listPuniBoostPackages } from "@/lib/puni-boost";
import { listWebDecorCollections, getWebDecorPriceRange } from "@/lib/puni-decor-web";
import { getSettings } from "@/lib/settings";
import { getPubLocale } from "@/lib/locale";
import { getFxSnapshot } from "@/lib/fx";
import type { TranslateItem } from "@/lib/translate";
import { puniUserError, puniUserNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/shop/catalog — catalog cho mục MUA HÀNG
 * ở /user BẢN WEB: catalog HỢP NHẤT của shop (listShopCatalog —
 * cùng nguồn /tinklh, web công khai và bot đọc) lọc còn
 * đang bán, kèm trạng thái 2 đường thanh toán trực tiếp của CỔNG
 * DUY NHẤT (SePay / BNT Pay) để UI khoá lựa chọn chưa sẵn sàng.
 * Chỉ cửa web (xem _guard).
 */
export async function GET(req: NextRequest) {
  /* ĐỌC CÔNG KHAI (tái cấu trúc 2026-12-03): trang chủ là cửa
   * hàng chính — khách CHƯA đăng nhập xem được lưới sản phẩm.
   * Payload không chứa gì riêng của user; các route MUA vẫn
   * gated fail-closed như cũ. */
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  try {
    const [catalog, cfg, boostPackages, decorCollections, decorRange, settings, localeSel, fxSnap, pmgCfg, legacyCardStats, shopCardStats] = await Promise.all([
      listShopCatalog(),
      getPuniPayConfig(),
      listPuniBoostPackages(true).catch(() => []),
      listWebDecorCollections().catch(() => []),
      getWebDecorPriceRange().catch(() => null),
      getSettings().catch(() => null),
      getPubLocale().catch(() => ({ lang: "vi" as const, currency: "VND" as const })),
      getFxSnapshot().catch(() => null),
      (await import("@/lib/paymegate")).getPaymegateConfig().catch(() => null),
      /* Số sao/đã bán THẬT cho dòng ★ của thẻ lưới (redesign
       * 2026-12-04) — fail-soft trong lib, lỗi thì null và
       * client hiện 0 trung thực. */
      getPuniCardStats().catch(() => null),
      getShopCardStats().catch(() => ({})),
    ]);
    const cardStats = legacyCardStats
      ? { ...legacyCardStats, products: { ...legacyCardStats.products, ...shopCardStats } }
      : { products: shopCardStats, boost: { avg: null, rated: 0, sold: 0 }, decor: { avg: null, rated: 0, sold: 0 } };
    let products = catalog.products
      .filter((p) => p.active)
      .map((p) => ({
        ...p,
        variants: catalog.variants.filter((v) => v.productId === p.id && v.active),
      }))
      .filter((p) => p.variants.length > 0);
    let categories = catalog.categories.filter((c) => c.active);
    /* TẠM HẾT HÀNG theo duration (2 nguồn Veyra + SubSavr — lib
     * boost-stock): tính cho TỪNG gói theo đúng số boost của gói;
     * lỗi tầng kiểm tra -> coi như còn hàng (fail-soft trong lib). */
    const { getBoostAvailabilityForPackages } = await import("@/lib/boost-stock");
    const boostAvailFlags = await getBoostAvailabilityForPackages(boostPackages);
    let boostOut = boostPackages.map((b, i) => ({
      id: b.id, name: b.name, boosts: b.boosts, months: b.months, priceVnd: b.priceVnd,
      outOfStock: !boostAvailFlags[i],
    }));
    /* Dịch động theo ngôn ngữ khách đã chọn (Pha 2 — bản dịch AI
     * lưu DB, thiếu thì trả VI + xếp hàng dịch nền). */
    if (localeSel.lang !== "vi") {
      try {
        const { localizeItems, trKey } = await import("@/lib/translate");
        const items: TranslateItem[] = [];
        for (const c of categories) items.push({ entityType: "category", entityId: String(c.id), field: "name", source: c.name });
        for (const p of products) {
          items.push({ entityType: "product", entityId: String(p.id), field: "name", source: p.name });
          if (p.description) items.push({ entityType: "product", entityId: String(p.id), field: "description", source: p.description });
          for (const v of p.variants) items.push({ entityType: "variant", entityId: String(v.id), field: "name", source: v.name });
        }
        for (const b of boostOut) items.push({ entityType: "boostPackage", entityId: String(b.id), field: "name", source: b.name });
        const m = await localizeItems(items, localeSel.lang);
        const g = (et: string, id: string | number, f: string, src: string) => m.get(trKey(et, String(id), f, localeSel.lang)) ?? src;
        categories = categories.map((c) => ({ ...c, name: g("category", c.id, "name", c.name) }));
        products = products.map((p) => ({
          ...p,
          name: g("product", p.id, "name", p.name),
          description: p.description ? g("product", p.id, "description", p.description) : p.description,
          variants: p.variants.map((v) => ({ ...v, name: g("variant", v.id, "name", v.name) })),
        }));
        boostOut = boostOut.map((b) => ({ ...b, name: g("boostPackage", b.id, "name", b.name) }));
      } catch { /* lỗi tầng dịch -> giữ nguyên tiếng Việt */ }
    }
    return NextResponse.json({
      ok: true,
      // Email hỗ trợ chính thức (Setting support_email — chủ shop sửa ở
      // /tinklh/cauhinhweb) cho dòng liên hệ ở cuối trang shop; trống thì ẩn.
      supportEmail: settings?.support_email || "",
      // Link mời server Discord chính thức (Setting
      // discord_invite_url — cùng nguồn với footer) cho dòng hỗ
      // trợ "hoặc tham gia server Discord" ở cuối trang shop
      // (Tín lệnh 2026-12-03 17:59); setting trống -> link mời
      // chính thức của shop.
      inviteUrl: settings?.discord_invite_url || "https://discord.gg/punistore",
      categories,
      products,
      // Thống kê thẻ (sao TB / số đánh giá / đã bán) theo đúng
      // nguồn thật — xem getPuniCardStats trong lib.
      stats: cardStats,
      // BOOST (mục cấu giá riêng — giá tự đặt ở /tinklh, fulfil
      // qua Veyra): gói đang bán cho khối Boost ở shop web.
      boostPackages: boostOut,
      // DECOR: chỉ số tổng quan cho CARD GHIM ở mục Tất cả (danh
      // sách bộ + sản phẩm nạp riêng qua /shop/decor).
      decor: {
        collectionCount: decorCollections.length,
        productCount: decorCollections.reduce((s, c) => s + c.productCount, 0),
        // Khoảng giá món rẻ nhất – đắt nhất đang bán cho dòng
        // phụ của card ghim Trang trí (Tín lệnh 2026-12-03
        // 21:49); null khi chưa có món nào đang bán.
        minPrice: decorRange?.minPrice ?? null,
        maxPrice: decorRange?.maxPrice ?? null,
      },
      pay: {
        sepayReady: puniSepayReady(cfg),
        bntpayReady: puniBntpayReady(cfg),
        // PayMeGate (thẻ/crypto, cổng của WEB): chỉ hiện lựa chọn
        // khi đã bật + có API key — chưa cấu hình là ẨN hẳn.
        paymegateReady: !!pmgCfg?.configured,
        bntpayNetworks: cfg.bntpay.networks,
        sessionMinutes: cfg.sessionMinutes,
      },
      // Đa tiền tệ: tiền tệ hiển thị khách đã chọn (cookie) + snapshot
      // tỉ giá để client quy đổi mọi giá tại chỗ; giá gốc vẫn VNĐ.
      fx: {
        currency: localeSel.currency,
        lang: localeSel.lang,
        rates: fxSnap ? fxSnap.rates : null,
        fetchedAt: fxSnap ? fxSnap.fetchedAt : null,
        stale: fxSnap ? fxSnap.stale : true,
      },
    });
  } catch (e) {
    return puniUserError(e);
  }
}

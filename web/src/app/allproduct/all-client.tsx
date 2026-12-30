"use client";
import { useEffect, useMemo, useState } from "react";
import WebShopV10 from "../miniapp/web-shop-v10";
import { CartProvider, makeCookieApi } from "../w/cart-store";
import LoginPopup from "../w/login-popup";
import { LANG_COOKIE, CURRENCY_COOKIE, type Lang } from "../pub/i18n";
import type { CurrencyCode } from "@/lib/money";

/** Client của /allproduct: KHUNG KIỂU SHOPKEY (Tín lệnh
 * 2026-12-04 15:14 — mẫu shopkey.cmsnt.net/products): đầu
 * trang = tiêu đề lớn "Tất cả sản phẩm" + dòng phụ, dưới là
 * THANH LỌC duy nhất (tìm kiếm + Danh mục / Thể loại / Mức
 * giá / Sắp xếp + đếm "N sản phẩm") rồi lưới thẻ chuẩn Puni.
 * Thanh lọc + lưới nằm trong WebShopV10 (prop allMode); ô
 * tìm ở đây KHÔNG còn render riêng — trạng thái query vẫn
 * giữ ở client này (nạp sẵn ?q=) và truyền xuống làm
 * searchText để thanh lọc dùng chung. Giỏ + popup đăng nhập
 * dùng đúng cơ chế của trang chủ. */
export function AllProductsClient({ initialLang, initialCurrency }: {
  initialLang: Lang;
  initialCurrency: CurrencyCode;
}) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [currency, setCurrencyState] = useState<CurrencyCode>(initialCurrency);
  const [loginOpen, setLoginOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) setQuery(q);
  }, []);

  const setLang = (l: Lang) => {
    setLangState(l);
    try { document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`; } catch { /* bỏ qua */ }
  };
  const setCurrency = (c: CurrencyCode) => {
    setCurrencyState(c);
    try { document.cookie = `${CURRENCY_COOKIE}=${c}; path=/; max-age=31536000; samesite=lax`; } catch { /* bỏ qua */ }
  };

  const api = useMemo(
    () => makeCookieApi({
      onUnauthorized: () => setLoginOpen(true),
      unauthMessage: lang === "ru" ? "Войдите, чтобы продолжить." : lang === "en" ? "Please log in to continue." : "Bạn cần đăng nhập để tiếp tục.",
      silentPaths: ["/api/activity/user/shop/invite-preview", "/api/activity/user/shop/reviews"],
    }),
    [lang],
  );

  return (
    <CartProvider api={api} lang={lang} currency={currency}>
      {/* Đầu trang kiểu ShopKey: H1 + dòng phụ giới thiệu
          ngắn (chữ của Puni, không chép câu mẫu). */}
      <div style={{ marginTop: 10 }}>
        <h1 style={{ fontSize: 27, fontWeight: 800, color: "var(--shop-color, #211d36)", letterSpacing: "-.01em", lineHeight: 1.2 }}>{lang === "ru" ? "Все товары" : lang === "en" ? "All products" : "Tất cả sản phẩm"}</h1>
        <p style={{ fontSize: 14, color: "var(--shop-dim, #625d72)", lineHeight: 1.55, marginTop: 5 }}>
          {lang === "ru" ? "Выберите категорию, тип товара и диапазон цен." : lang === "en"
            ? "Every product on sale at Puni Store — filter by category, type and price to find what you need fast."
            : "Toàn bộ sản phẩm đang bán tại Puni Store — lọc theo danh mục, thể loại và mức giá để tìm nhanh món bạn cần."}
        </p>
      </div>
      <WebShopV10
        key={`${lang}:${currency}`}
        api={api}
        searchText={query}
        onSearchTextChange={setQuery}
        headerSearch
        allMode
      />
      {loginOpen && (
        <LoginPopup
          surface="user"
          onClose={() => setLoginOpen(false)}
          lang={lang}
        />
      )}
    </CartProvider>
  );
}

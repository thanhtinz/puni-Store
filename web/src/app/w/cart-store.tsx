"use client";

/** GIỎ HÀNG DÙNG CHUNG cho TOÀN BỘ web khách (Tín lệnh tái cấu
 *  trúc 2026-12-03: một chrome duy nhất). Trước đây giỏ sống
 *  trong web-user-chrome (chrome riêng của khu /user); nay tách
 *  ra đây để MỌI bề mặt khách dùng chung một giỏ: trang chủ
 *  (landing thành cửa hàng chính), trang chi tiết công khai
 *  /san-pham và các trang tài khoản ở đường dẫn gốc (/orders,
 *  /profile...).
 *
 *  Hành vi giữ NGUYÊN như giỏ cũ: state ở client, thêm trùng
 *  khoá = cộng dồn (trần 10), thanh toán giỏ = tạo lần lượt
 *  từng đơn CHƯA chọn cổng rồi đi thẳng trang checkout của đơn
 *  ở đường dẫn gốc /checkout/<mã> (1 đơn) hoặc /orders (nhiều
 *  đơn) — luồng tiền không đổi một ly. */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { usePanelFocus } from "./use-panel-focus";
import { ToastHost, toast as puniToast } from "@/components/toast";
import { CustomFieldInput, CustomFieldLabel } from "@/components/custom-field-input";
import type { CustomFieldDef } from "@/lib/custom-fields";
import { pubLocale, type Lang } from "@/app/pub/i18n";
import { cartPrices, type CartRates } from "./cart-money";
import type { CurrencyCode } from "@/lib/money";

export type Api = (path: string, opts?: RequestInit) => Promise<any>;

export type CartItem = {
  /** Khoá duy nhất trong giỏ: kind + variantId/packageId. */
  key: string;
  kind: "catalog" | "boost" | "decor";
  name: string;
  variantId?: string | number;
  packageId?: number;
  /** ĐƠN GIÁ 1 món (VNĐ) — tổng dòng = priceVnd × qty. */
  priceVnd: number;
  /** Số lượng của dòng (mặc định 1 khi thiếu). Thêm trùng khoá
   *  = CỘNG dồn số lượng (trần 10 như trần tạo đơn phía server)
   *  — TRỪ boost: khoá cứng 1, không cộng dồn (Tín 2026-12-03). */
  qty?: number;
  /** Limit from the selected variant at add time. Never sent to checkout. */
  maxQty?: number;
  /** TRƯỜNG TUỲ CHỈNH của gói catalog (Tín lệnh 2026-12-03
   *  19:38): định nghĩa gói mang theo để drawer render ô điền +
   *  chặn thanh toán khi thiếu trường bắt buộc; custom = giá
   *  trị khách đã điền, gửi kèm lúc tạo đơn (server kiểm lại). */
  customFields?: CustomFieldDef[];
  custom?: Record<string, string>;
};

function cartLimit(it: Pick<CartItem, "kind" | "maxQty">) {
  if (it.kind === "boost") return 1;
  if (it.maxQty == null) return 10;
  return Number.isFinite(it.maxQty) ? Math.max(0, Math.min(10, Math.floor(it.maxQty))) : 0;
}

type CartCtx = {
  items: CartItem[];
  count: number;
  total: number;
  addItem: (it: Omit<CartItem, "key"> & { key?: string }) => void;
  removeItem: (key: string) => void;
  stepQuantity: (key: string, delta: -1 | 1) => void;
  setItemCustom: (key: string, label: string, value: string) => void;
  clearCart: () => void;
  openCart: () => void;
  lang: Lang;
  currency: CurrencyCode;
  setCatalogRates: (rates: CartRates) => void;
  t: (vi: string, en: string, ru?: string) => string;
};

const Ctx = createContext<CartCtx | null>(null);

export function useCart(): CartCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart phải dùng bên trong CartProvider");
  return c;
}

const CORAL = "#6237df";
const MUTED = "var(--bag-muted)";
const LINE = "var(--bag-line)";

function Svg({ d, size = 20, fill = false }: { d: string; size?: number; fill?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const IC = {
  x: "M6 6l12 12M18 6L6 18",
  box: "M4 7.5L12 3l8 4.5v9L12 21l-8-4.5zM4 7.5L12 12l8-4.5M12 12v9",
  check: "M4.5 12.5l5 5 10-11",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  shield: "M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6zM9 12l2 2 4-4.5",
};

/** API cookie-only cho các trang khách có thể CHƯA đăng nhập
 *  (trang chủ + trang chi tiết công khai): không gắn Bearer —
 *  server đọc cookie activity_session. Gặp 401 thì gọi
 *  onUnauthorized (mở popup đăng nhập) và ném lỗi thân thiện;
 *  các lỗi khác giữ message từ server như api thường. */
export function makeCookieApi(opts: { onUnauthorized: () => void; unauthMessage: string; silentPaths?: string[] }): Api {
  return async (path: string, init: RequestInit = {}) => {
    const isForm = typeof FormData !== "undefined" && init.body instanceof FormData;
    const res = await fetch(path, {
      ...init,
      cache: "no-store",
      headers: { Accept: "application/json", ...(isForm ? {} : { "Content-Type": "application/json" }), ...(init.headers || {}) },
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      if (res.status === 401) {
        // API PHỤ (xem trước invite, đọc đánh giá...) không
        // được bật popup đăng nhập khi khách chưa login — chỉ
        // các API MUA mới mở popup.
        const silent = (opts.silentPaths || []).some((p) => path.startsWith(p));
        if (!silent) opts.onUnauthorized();
        const e: any = new Error(silent ? (data?.message || opts.unauthMessage) : opts.unauthMessage);
        e.status = 401;
        e.error = data?.error || "no_session";
        e.data = data;
        throw e;
      }
      const e: any = new Error(data?.message || data?.error || `HTTP ${res.status}`);
      e.status = res.status;
      e.error = data?.error || "http_error";
      e.data = data;
      throw e;
    }
    return data;
  };
}

export function CartProvider({ api, lang, currency, rates, onGoOrders, children }: {
  rates?: CartRates;
  api: Api;
  lang: Lang;
  currency: CurrencyCode;
  /** Sau khi tạo nhiều đơn từ giỏ: đi tới trang Đơn hàng. Mặc
   *  định router.push("/orders"); chrome tài khoản truyền
   *  onTab("orders") của nó vào. */
  onGoOrders?: () => void;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const t = useCallback((vi: string, en: string, ru?: string) => (lang === "ru" ? (ru ?? en) : lang === "en" ? en : vi), [lang]);
  const [items, setItems] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [catalogRates, setCatalogRates] = useState<CartRates>(null);

  const addItem = useCallback((it: Omit<CartItem, "key"> & { key?: string }) => {
    const key = it.key || `${it.kind}:${it.variantId ?? it.packageId ?? it.name}`;
    /* BOOST KHÔNG CÓ SỐ LƯỢNG (Tín lệnh 2026-12-03 14:42):
     * dòng boost trong giỏ khoá cứng qty = 1 — thêm trùng gói
     * KHÔNG cộng dồn (muốn nhiều boost hơn thì chọn cỡ gói lớn
     * hơn ở trang Boost); drawer cũng không có stepper cho
     * boost. Loại khác giữ luật cộng dồn trần 10 như cũ. */
    const limit = cartLimit(it);
    if (!limit) return;
    const addQty = Math.max(1, Math.min(limit, Math.floor(Number(it.qty) || 1)));
    setItems((cur) => {
      const ex = cur.find((c) => c.key === key);
      if (ex) {
        const maxQty = Math.min(limit, cartLimit(ex));
        return cur.map(c => c.key === key ? {
          ...c, maxQty, qty: Math.min(maxQty, (c.qty ?? 1) + addQty),
          custom: it.custom ?? c.custom, customFields: it.customFields ?? c.customFields,
        } : c);
      }
      return [...cur, { ...it, qty: addQty, key }];
    });
    puniToast.success(t("Đã thêm vào giỏ hàng", "Added to cart", "Добавлено в корзину"));
  }, [t]);
  const removeItem = useCallback((key: string) => setItems((cur) => cur.filter((c) => c.key !== key)), []);
  // The cart keeps its existing 1–10 limit. Boost quantities belong to the package.
  const stepQuantity = useCallback((key: string, delta: -1 | 1) => {
    setItems(cur => cur.map(it => {
      if (it.key !== key || it.kind === "boost") return it;
      return { ...it, qty: Math.min(cartLimit(it), Math.max(1, (it.qty ?? 1) + delta)) };
    }));
  }, []);
  const setItemCustom = useCallback((key: string, label: string, value: string) => {
    setItems((cur) => cur.map((c) => (c.key === key ? { ...c, custom: { ...(c.custom || {}), [label]: value } } : c)));
  }, []);
  const clearCart = useCallback(() => setItems([]), []);
  const total = useMemo(() => items.reduce((s, i) => s + (Number(i.priceVnd) || 0) * (i.qty ?? 1), 0), [items]);

  const cartCtx: CartCtx = useMemo(
    () => ({ items, count: items.length, total, addItem, removeItem, stepQuantity, setItemCustom, clearCart, openCart: () => setCartOpen(true), lang, currency, setCatalogRates, t }),
    [items, total, addItem, removeItem, stepQuantity, setItemCustom, clearCart, lang, currency, t],
  );

  const goOrders = useCallback(() => {
    setCartOpen(false);
    if (onGoOrders) onGoOrders();
    else router.push("/orders");
  }, [onGoOrders, router]);

  return (
    <Ctx.Provider value={cartCtx}>
      {children}
      {cartOpen && (
        <button type="button" aria-label={t("Đóng", "Close", "Закрыть")} className="fixed inset-0 z-[80] h-full w-full cursor-default" style={{ background: "rgba(12,12,14,.44)", backdropFilter: "blur(3px)" }} onClick={() => setCartOpen(false)} />
      )}
      <CartDrawer api={api} rates={rates === undefined ? catalogRates : rates} open={cartOpen} onClose={() => setCartOpen(false)} onGoOrders={goOrders} />
      {/* Toast dùng chung toàn web khách (hệ thống ở
          components/toast) — thay pill tạm trước đây. */}
      <ToastHost />
    </Ctx.Provider>
  );
}

/* ---------------- Drawer giỏ hàng + tạo đơn -> CHECKOUT ----------------
 * Giỏ KHÔNG chọn cổng — bấm Thanh toán = tạo lần lượt từng đơn
 * ở trạng thái CHƯA chọn phương thức (đúng như form mua lẻ),
 * rồi đưa khách tới TRANG CHECKOUT của đơn: đúng 1 đơn ->
 * thẳng /checkout/<mã>; nhiều đơn -> /orders (mỗi đơn chờ
 * thanh toán hiện nổi bật ở đó). */

function CartDrawer({ api, rates, open, onClose, onGoOrders }: { api: Api; rates: CartRates; open: boolean; onClose: () => void; onGoOrders: () => void }) {
  const cart = useCart();
  const { t } = cart;
  const prices = cartPrices(cart.currency, rates, pubLocale(cart.lang));
  const panel = usePanelFocus<HTMLElement>(open, onClose);
  const router = useRouter();
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: { name: string; code: string }[]; failed: { name: string; error: string } | null } | null>(null);

  // Undo applies to the latest user removal only, never to a completed order.
  const [removed, setRemoved] = useState<CartItem | null>(null);
  const undo = useRef<HTMLButtonElement>(null);
  const undoable = useRef<CartItem | null>(null);
  useEffect(() => {
    if (!open || busy) { undoable.current = null; setRemoved(null); }
    else if (removed) undo.current?.focus();
  }, [open, busy, removed]);
  function restore() {
    if (busy || !removed || undoable.current !== removed || cart.items.some(it => it.key === removed.key)) return;
    undoable.current = null;
    cart.addItem(removed);
    setRemoved(null);
    requestAnimationFrame(() => {
      const buttons = panel.current?.querySelectorAll<HTMLButtonElement>(".bag-remove");
      if (buttons?.length && panel.current?.getAttribute("aria-hidden") === "false") buttons[buttons.length - 1].focus();
    });
  }

  const hasBoost = cart.items.some((i) => i.kind === "boost");
  const inviteOk = !hasBoost || /discord\.(gg|com\/invite)\/\S+|^\S{2,}$/i.test(invite.trim()) && invite.trim().length >= 2;

  /** Đi tiếp sau khi tạo đơn xong: 1 đơn -> thẳng trang
   *  checkout của đơn; nhiều đơn -> mục Đơn hàng (dải đơn chờ
   *  thanh toán ở đầu mục đưa vào checkout từng đơn). */
  const goAfterCreate = useCallback((created: { name: string; code: string }[]) => {
    onClose();
    // Toast xác nhận sống qua điều hướng (trang checkout/đơn
    // hàng có host riêng đọc bản flash).
    if (created.length > 0) puniToast.flash("success", t("Đặt hàng thành công", "Order placed successfully", "Заказ оформлен"));
    if (created.length === 1 && created[0].code) router.push(`/checkout/${created[0].code}`);
    else onGoOrders();
  }, [onClose, onGoOrders, router, t]);

  async function checkout() {
    if (busy || cart.items.length === 0) return;
    if (hasBoost && !invite.trim()) { setResult({ created: [], failed: { name: t("Gói Boost", "Boost package", "Набор бустов"), error: t("Giỏ có gói Boost — hãy nhập link invite server trước khi thanh toán.", "Cart contains a Boost package — enter the server invite link first.", "Для покупки бустов укажите ссылку-приглашение на сервер Discord.") } }); return; }
    // Trường tuỳ chỉnh BẮT BUỘC còn thiếu ở bất kỳ dòng catalog
    // nào -> chặn TRƯỚC khi tạo bất kỳ đơn nào (ô điền nằm ngay
    // dưới món trong drawer; server cũng kiểm lại khi tạo đơn).
    for (const it of cart.items) {
      if (it.kind !== "catalog" || !it.customFields?.length) continue;
      const missing = it.customFields.filter((f) => f.required && !(it.custom?.[f.label] || "").trim());
      if (missing.length > 0) {
        setResult({ created: [], failed: { name: it.name, error: t(`Thiếu thông tin bắt buộc: ${missing.map((f) => f.label).join(", ")} — điền vào ô dưới món này rồi thanh toán lại nhé.`, `Missing required info: ${missing.map((f) => f.label).join(", ")} — fill in the fields under this item and check out again.`, `Заполните обязательные поля под товаром (${missing.map((f) => f.label).join(", ")}) и повторите оформление.`) } });
        return;
      }
    }
    undoable.current = null;
    setRemoved(null);
    setBusy(true);
    setResult(null);
    const created: { name: string; code: string }[] = [];
    let failed: { name: string; error: string } | null = null;
    for (const it of [...cart.items]) {
      try {
        let d: any;
        // KHÔNG gửi payMethod/method: đơn tạo CHƯA chọn cổng —
        // khách chọn ở trang checkout như đơn lẻ (luồng mới).
        if (it.kind === "catalog") {
          d = await api("/api/activity/user/shop/buy", { method: "POST", body: JSON.stringify({ variantId: it.variantId, quantity: it.qty ?? 1, custom: it.custom || undefined }) });
          created.push({ name: it.name, code: String(d?.order?.orderCode || d?.order?.code || "") });
        } else if (it.kind === "boost") {
          d = await api("/api/activity/user/shop/boost-buy", { method: "POST", body: JSON.stringify({ packageId: it.packageId, invite: invite.trim(), quantity: it.qty ?? 1 }) });
          created.push({ name: it.name, code: String(d?.order?.orderCode || d?.order?.code || "") });
        } else {
          d = await api("/api/activity/user/shop/decor/buy", { method: "POST", body: JSON.stringify({ variantId: it.variantId, qty: it.qty ?? 1 }) });
          created.push({ name: it.name, code: String(d?.order?.code || d?.order?.orderCode || "") });
        }
        cart.removeItem(it.key);
      } catch (e: any) {
        failed = { name: it.name, error: String(e?.message || t("Không tạo được đơn.", "Could not create the order.", "Не удалось создать заказ.")) };
        break; // dừng ở món lỗi — các món sau chưa tạo đơn
      }
    }
    setBusy(false);
    // Tạo xong HẾT (không lỗi): đi thẳng — 1 đơn vào checkout
    // của đơn, nhiều đơn về Đơn hàng. Có lỗi giữa chừng: ở lại
    // drawer hiện kết quả + nút đi tiếp tới các đơn đã tạo.
    if (!failed && created.length > 0) { goAfterCreate(created); return; }
    setResult({ created, failed });
  }

  const kindLabel = (k: CartItem["kind"]) => (k === "boost" ? "Boost" : k === "decor" ? t("Trang trí Discord", "Discord decor", "Украшения Discord") : t("Gói sản phẩm", "Product package", "Набор товаров"));

  return (
    <aside ref={panel} role="dialog" tabIndex={-1} aria-label={t("Giỏ hàng", "Cart", "Корзина")} aria-modal="true"
      className="puni-bag fixed top-0 right-0 z-[90] flex flex-col bg-white shadow-2xl transition-transform duration-300"
      style={{ height: "100dvh", visibility: open ? "visible" : "hidden", width: "min(448px,100vw)", transform: open ? "none" : "translateX(102%)" }}
      aria-hidden={!open}
    >
      <div className="flex items-center justify-between gap-2.5 px-5 py-[18px]" style={{ borderBottom: `1px solid ${LINE}` }}>
        <b style={{ fontSize: 21, fontWeight: 800, letterSpacing: "-.035em" }}>
          {t("Giỏ hàng", "Cart", "Корзина")} <span style={{ color: MUTED }}>({cart.count})</span>
        </b>
        <button type="button" onClick={onClose} aria-label={t("Đóng", "Close", "Закрыть")} className="grid place-items-center bg-white" style={{ width: 42, height: 42, borderRadius: 13, boxShadow: `inset 0 0 0 1px ${LINE}` }}>
          <Svg d={IC.x} />
        </button>
      </div>
      <div className="bag-lines flex-1 overflow-y-auto px-5" style={{ paddingTop: 6 }}>
        {removed && !busy && !cart.items.some(it => it.key === removed.key) && (
          <div className="bag-undo">
            <span role="status">{t("Đã xóa", "Removed", "Удалено")} · {removed.name}</span>
            <button type="button" ref={undo} onClick={restore}>{t("Hoàn tác", "Undo", "Вернуть")}</button>
          </div>
        )}
        {cart.items.length === 0 && !result && (
          <p className="text-center" style={{ padding: "44px 16px", color: MUTED, fontWeight: 600, fontSize: 14.5, lineHeight: 1.6 }}>
            {t("Giỏ đang trống — xem mục Sản phẩm để chọn món nhé.", "Your cart is empty — browse the Shop to pick something.", "Корзина пуста. Выберите товары в каталоге.")}
          </p>
        )}
        {cart.items.map((it) => (
          <div key={it.key} style={{ padding: "17px 0", borderBottom: `1px solid ${LINE}` }}>
          <div className="flex items-center gap-3">
            <span className="grid shrink-0 place-items-center text-white" style={{ width: 52, height: 52, borderRadius: 14, background: it.kind === "boost" ? "#344174" : it.kind === "decor" ? "#a63c61" : CORAL }}>
              <Svg d={it.kind === "boost" ? "M13.5 3.5L6 13.6h4.6l-1.2 6.9L17 10.4h-4.6z" : IC.box} size={22} />
            </span>
            <span className="min-w-0 flex-1">
              <b style={{ fontSize: 14, fontWeight: 700, display: "block", lineHeight: 1.4 }}>{it.name}</b>
              <small style={{ fontSize: 12.5, color: MUTED, fontWeight: 600 }}>{kindLabel(it.kind)}</small>
            </span>
            <span className="bag-amount text-right">
              <b style={{ fontSize: 14.5, fontWeight: 800, display: "block" }}>{prices.display(it.priceVnd * (it.qty ?? 1))}</b>
            </span>
          </div>
          <div className="bag-edit">
            {cartLimit(it) > 1 && (
              <div className="bag-stepper" role="group" aria-label={`${t("Số lượng", "Quantity", "Количество")} · ${it.name}`}>
                <button type="button" disabled={busy || (it.qty ?? 1) <= 1}
                  aria-label={t("Bớt một", "Decrease quantity", "Уменьшить количество")}
                  onClick={() => cart.stepQuantity(it.key, -1)}>−</button>
                <output><span key={it.qty ?? 1}>{it.qty ?? 1}</span></output>
                <button type="button" disabled={busy || (it.qty ?? 1) >= cartLimit(it)}
                  aria-label={t("Thêm một", "Increase quantity", "Увеличить количество")}
                  onClick={() => cart.stepQuantity(it.key, 1)}>+</button>
              </div>
            )}
            <button type="button" className="bag-remove" disabled={busy}
              aria-label={`${t("Xóa", "Remove", "Удалить")} · ${it.name}`}
              onClick={() => { undoable.current = it; setRemoved(it); cart.removeItem(it.key); }}>
              <Svg d={IC.trash} size={15} />{t("Xóa", "Remove", "Удалить")}
            </button>
          </div>
          {it.kind === "catalog" && !!it.customFields?.length && (
            <div className="mt-3 grid gap-2">
              {it.customFields.map((f) => (
                <div key={f.label} className="block">
                  <CustomFieldLabel def={f} muted={MUTED} en={cart.lang === "en"} ru={cart.lang === "ru"} fontSize={12} />
                  <CustomFieldInput
                    def={f}
                    value={it.custom?.[f.label] || ""}
                    onChange={(val) => cart.setItemCustom(it.key, f.label, val)}
                    line={LINE}
                    en={cart.lang === "en"} ru={cart.lang === "ru"}
                  />
                </div>
              ))}
            </div>
          )}
          </div>
        ))}

        {result && (
          <div role="status" className="my-4 rounded-2xl p-4" style={{ background: "var(--bag-panel)", border: `1px solid ${LINE}` }}>
            {result.created.length > 0 && (
              <>
                <p className="flex items-center gap-2" style={{ fontSize: 14, fontWeight: 800, color: "#178A4C" }}>
                  <Svg d={IC.check} size={16} />{t("Đã tạo đơn thành công:", "Orders created:", "Заказы созданы")}
                </p>
                <ul className="mt-2 space-y-1">
                  {result.created.map((c, i) => (
                    <li key={i} style={{ fontSize: 13.5, fontWeight: 600 }}>{c.name}{c.code ? <> — <b>{c.code}</b></> : null}</li>
                  ))}
                </ul>
                <p style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.55, marginTop: 8 }}>
                  {t("Mỗi đơn có trang thanh toán riêng — chọn phương thức và trả ở trang thanh toán của từng đơn.", "Each order has its own checkout page — pick a method and pay on each order's checkout page.", "Откройте страницу каждого заказа, выберите способ оплаты и оплатите его отдельно.")}
                </p>
                <button type="button" onClick={() => goAfterCreate(result.created)} className="mt-3 w-full text-white" style={{ background: "linear-gradient(135deg,#3B82F6,#2563EB)", color: "#fff", borderRadius: 999, padding: "12px 0", fontWeight: 700, fontSize: 14 }}>
                  {result.created.length === 1 ? t("Đi tới thanh toán", "Go to checkout", "Перейти к оплате") : t("Đi tới Đơn hàng", "Go to Orders", "К заказам")}
                </button>
              </>
            )}
            {result.failed && (
              <p style={{ fontSize: 13.5, fontWeight: 600, color: "#B3261E", lineHeight: 1.55, marginTop: result.created.length ? 12 : 0 }}>
                {t("Món", "Item", "Товар")} “{result.failed.name}” {t("chưa tạo được đơn:", "could not be ordered:", "не удалось заказать.")} {result.failed.error}
                {result.created.length > 0 ? t(" Các món sau đó chưa được tạo — xử lý món này rồi thanh toán tiếp phần còn lại trong giỏ.", " Later items were not ordered — resolve this one, then check out the rest of the cart.", " Остальные товары остались в корзине. Исправьте ошибку и оформите их ещё раз.") : ""}
              </p>
            )}
          </div>
        )}
      </div>

      {cart.items.length > 0 && (
        <div className="bag-summary">
          <div className="flex items-baseline justify-between" style={{ marginBottom: 6 }}>
            <small style={{ fontSize: 13, color: MUTED, fontWeight: 600 }}>{t("Tổng cộng", "Total", "Итого")}</small>
            <b style={{ fontSize: 21, fontWeight: 780, letterSpacing: "-.02em" }}>{prices.display(cart.total)}</b>
          </div>
          {prices.converted && <small className="bag-base">{t("Tổng gốc", "Base total", "Исходная сумма")} · {prices.base(cart.total)}</small>}
          {hasBoost && (
            <div className="mt-3">
              <label htmlFor="bag-invite" style={{ fontSize: 13, fontWeight: 700, color: MUTED, display: "block", marginBottom: 6 }}>{t("Link invite server Discord (bắt buộc cho Boost)", "Discord server invite link (required for Boost)", "Ссылка-приглашение на сервер Discord (обязательна для бустов)")}</label>
              <input
                id="bag-invite" aria-invalid={!inviteOk && !!invite}
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
                placeholder="https://discord.gg/..."
                className="w-full"
                style={{ border: `1px solid ${LINE}`, borderRadius: 10, padding: "11px 13px", fontSize: 16 }}
              />
              {!inviteOk && invite.length > 0 && <p style={{ fontSize: 12, color: "#B3261E", fontWeight: 600, marginTop: 5 }}>{t("Link invite chưa hợp lệ.", "Invite link looks invalid.", "Проверьте ссылку-приглашение.")}</p>}
            </div>
          )}
          <div className="flex gap-2.5" style={{ fontSize: 13, color: MUTED, lineHeight: 1.5, margin: "12px 0 16px" }}>
            <span style={{ color: "#1D6FF2", flex: "none", marginTop: 1 }}><Svg d={IC.shield} size={16} /></span>
            <span>{t("Thanh toán trực tiếp cho từng đơn — không qua ví, không số dư. Hệ thống tạo lần lượt từng đơn trong giỏ, tạo xong bạn chọn phương thức và thanh toán ở trang thanh toán của đơn.", "Pay directly per order — no wallet, no balance. Orders are created one by one from your cart; afterwards you pick a method and pay on each order's checkout page.", "Каждый заказ оплачивается отдельно. После оформления выберите способ оплаты на странице заказа. Пополнять баланс не нужно.")}</span>
          </div>
          <button
            type="button"
            onClick={checkout}
            aria-busy={busy}
            disabled={busy || (hasBoost && !invite.trim())}
            className="w-full text-white disabled:opacity-50"
            style={{ background: CORAL, color: "#fff", borderRadius: 12, padding: "15px 0", fontWeight: 700, fontSize: 16 }}
          >
            {busy ? t("Đang tạo đơn…", "Creating orders…", "Оформляем заказы…") : t("Thanh toán", "Check out", "Оформить заказ")}
          </button>
          <button type="button" onClick={onClose} className="w-full" style={{ marginTop: 8, padding: "9px 0", fontSize: 14, fontWeight: 700, color: "inherit" }}>
            {t("Tiếp tục xem sản phẩm", "Continue shopping", "Продолжить покупки")}
          </button>
        </div>
      )}
    </aside>
  );
}

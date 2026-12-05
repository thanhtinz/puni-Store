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
import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Lang } from "@/app/pub/i18n";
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
  /** TRƯỜNG TUỲ CHỈNH của gói catalog (Tín lệnh 2026-12-03
   *  19:38): định nghĩa gói mang theo để drawer render ô điền +
   *  chặn thanh toán khi thiếu trường bắt buộc; custom = giá
   *  trị khách đã điền, gửi kèm lúc tạo đơn (server kiểm lại). */
  customFields?: { label: string; required: boolean }[];
  custom?: Record<string, string>;
};

type CartCtx = {
  items: CartItem[];
  count: number;
  total: number;
  addItem: (it: Omit<CartItem, "key"> & { key?: string }) => void;
  removeItem: (key: string) => void;
  setItemCustom: (key: string, label: string, value: string) => void;
  clearCart: () => void;
  openCart: () => void;
  lang: Lang;
  currency: CurrencyCode;
  t: (vi: string, en: string) => string;
};

const Ctx = createContext<CartCtx | null>(null);

export function useCart(): CartCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart phải dùng bên trong CartProvider");
  return c;
}

const CORAL = "linear-gradient(135deg,#0CA691,#0B8BD4)";
const INK = "#0B0B0C";
const MUTED = "#8A8A91";
const LINE = "#E8E8EA";
const vnd = (n: number) => `${new Intl.NumberFormat("vi-VN").format(Math.round(Number(n) || 0))}đ`;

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

export function CartProvider({ api, lang, currency, onGoOrders, children }: {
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
  const t = useCallback((vi: string, en: string) => (lang === "en" ? en : vi), [lang]);
  const [items, setItems] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [toast, setToast] = useState("");
  const toastRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastRef.current) clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast(""), 2600);
  }, []);

  const addItem = useCallback((it: Omit<CartItem, "key"> & { key?: string }) => {
    const key = it.key || `${it.kind}:${it.variantId ?? it.packageId ?? it.name}`;
    /* BOOST KHÔNG CÓ SỐ LƯỢNG (Tín lệnh 2026-12-03 14:42):
     * dòng boost trong giỏ khoá cứng qty = 1 — thêm trùng gói
     * KHÔNG cộng dồn (muốn nhiều boost hơn thì chọn cỡ gói lớn
     * hơn ở trang Boost); drawer cũng không có stepper cho
     * boost. Loại khác giữ luật cộng dồn trần 10 như cũ. */
    const addQty = it.kind === "boost" ? 1 : Math.max(1, Math.min(10, Math.floor(Number(it.qty) || 1)));
    setItems((cur) => {
      const ex = cur.find((c) => c.key === key);
      if (ex) return cur.map((c) => (c.key === key ? { ...c, qty: c.kind === "boost" ? 1 : Math.min(10, (c.qty ?? 1) + addQty), custom: it.custom ?? c.custom, customFields: it.customFields ?? c.customFields } : c));
      return [...cur, { ...it, qty: addQty, key }];
    });
    showToast(t("Đã thêm vào giỏ hàng", "Added to cart"));
  }, [showToast, t]);
  const removeItem = useCallback((key: string) => setItems((cur) => cur.filter((c) => c.key !== key)), []);
  const setItemCustom = useCallback((key: string, label: string, value: string) => {
    setItems((cur) => cur.map((c) => (c.key === key ? { ...c, custom: { ...(c.custom || {}), [label]: value } } : c)));
  }, []);
  const clearCart = useCallback(() => setItems([]), []);
  const total = useMemo(() => items.reduce((s, i) => s + (Number(i.priceVnd) || 0) * (i.qty ?? 1), 0), [items]);

  const cartCtx: CartCtx = useMemo(
    () => ({ items, count: items.length, total, addItem, removeItem, setItemCustom, clearCart, openCart: () => setCartOpen(true), lang, currency, t }),
    [items, total, addItem, removeItem, setItemCustom, clearCart, lang, currency, t],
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
        <button type="button" aria-label={t("Đóng", "Close")} className="fixed inset-0 z-[80] h-full w-full cursor-default" style={{ background: "rgba(12,12,14,.44)", backdropFilter: "blur(3px)" }} onClick={() => setCartOpen(false)} />
      )}
      <CartDrawer api={api} open={cartOpen} onClose={() => setCartOpen(false)} onGoOrders={goOrders} />
      {/* Toast */}
      <div
        className="fixed left-1/2 z-[120] flex items-center gap-2 text-white transition-transform duration-300"
        style={{ bottom: 26, transform: toast ? "translate(-50%,0)" : "translate(-50%,80px)", background: INK, fontSize: 14, fontWeight: 700, padding: "13px 22px", borderRadius: 999, boxShadow: "0 32px 72px -20px rgba(16,16,20,.25)", maxWidth: "92vw", pointerEvents: "none" }}
        role="status"
      >
        <span style={{ color: "#7BD8A4" }}><Svg d={IC.check} size={16} /></span>
        {toast}
      </div>
    </Ctx.Provider>
  );
}

/* ---------------- Drawer giỏ hàng + tạo đơn -> CHECKOUT ----------------
 * Giỏ KHÔNG chọn cổng — bấm Thanh toán = tạo lần lượt từng đơn
 * ở trạng thái CHƯA chọn phương thức (đúng như form mua lẻ),
 * rồi đưa khách tới TRANG CHECKOUT của đơn: đúng 1 đơn ->
 * thẳng /checkout/<mã>; nhiều đơn -> /orders (mỗi đơn chờ
 * thanh toán hiện nổi bật ở đó). */

function CartDrawer({ api, open, onClose, onGoOrders }: { api: Api; open: boolean; onClose: () => void; onGoOrders: () => void }) {
  const cart = useCart();
  const { t } = cart;
  const router = useRouter();
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: { name: string; code: string }[]; failed: { name: string; error: string } | null } | null>(null);

  const hasBoost = cart.items.some((i) => i.kind === "boost");
  const inviteOk = !hasBoost || /discord\.(gg|com\/invite)\/\S+|^\S{2,}$/i.test(invite.trim()) && invite.trim().length >= 2;

  /** Đi tiếp sau khi tạo đơn xong: 1 đơn -> thẳng trang
   *  checkout của đơn; nhiều đơn -> mục Đơn hàng (dải đơn chờ
   *  thanh toán ở đầu mục đưa vào checkout từng đơn). */
  const goAfterCreate = useCallback((created: { name: string; code: string }[]) => {
    onClose();
    if (created.length === 1 && created[0].code) router.push(`/checkout/${created[0].code}`);
    else onGoOrders();
  }, [onClose, onGoOrders, router]);

  async function checkout() {
    if (busy || cart.items.length === 0) return;
    if (hasBoost && !invite.trim()) { setResult({ created: [], failed: { name: t("Gói Boost", "Boost package"), error: t("Giỏ có gói Boost — hãy nhập link invite server trước khi thanh toán.", "Cart contains a Boost package — enter the server invite link first.") } }); return; }
    // Trường tuỳ chỉnh BẮT BUỘC còn thiếu ở bất kỳ dòng catalog
    // nào -> chặn TRƯỚC khi tạo bất kỳ đơn nào (ô điền nằm ngay
    // dưới món trong drawer; server cũng kiểm lại khi tạo đơn).
    for (const it of cart.items) {
      if (it.kind !== "catalog" || !it.customFields?.length) continue;
      const missing = it.customFields.filter((f) => f.required && !(it.custom?.[f.label] || "").trim());
      if (missing.length > 0) {
        setResult({ created: [], failed: { name: it.name, error: t(`Thiếu thông tin bắt buộc: ${missing.map((f) => f.label).join(", ")} — điền vào ô dưới món này rồi thanh toán lại nhé.`, `Missing required info: ${missing.map((f) => f.label).join(", ")} — fill in the fields under this item and check out again.`) } });
        return;
      }
    }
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
        failed = { name: it.name, error: String(e?.message || t("Không tạo được đơn.", "Could not create the order.")) };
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

  const kindLabel = (k: CartItem["kind"]) => (k === "boost" ? "Boost" : k === "decor" ? t("Trang trí Discord", "Discord decor") : t("Gói sản phẩm", "Product package"));

  return (
    <aside
      className="fixed top-0 right-0 z-[90] flex flex-col bg-white shadow-2xl transition-transform duration-300"
      style={{ height: "100dvh", width: "min(380px,94vw)", transform: open ? "none" : "translateX(102%)" }}
      aria-hidden={!open}
    >
      <div className="flex items-center justify-between gap-2.5 px-5 py-[18px]" style={{ borderBottom: "1px solid #F0F0F1" }}>
        <b style={{ fontSize: 16.5, fontWeight: 800 }}>
          {t("Giỏ hàng", "Cart")} <span style={{ color: MUTED }}>({cart.count})</span>
        </b>
        <button type="button" onClick={onClose} aria-label={t("Đóng", "Close")} className="grid place-items-center bg-white" style={{ width: 42, height: 42, borderRadius: 13, boxShadow: `inset 0 0 0 1px ${LINE}` }}>
          <Svg d={IC.x} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-5" style={{ paddingTop: 6 }}>
        {cart.items.length === 0 && !result && (
          <p className="text-center" style={{ padding: "44px 16px", color: MUTED, fontWeight: 600, fontSize: 14.5, lineHeight: 1.6 }}>
            {t("Giỏ đang trống — xem mục Sản phẩm để chọn món nhé.", "Your cart is empty — browse the Shop to pick something.")}
          </p>
        )}
        {cart.items.map((it) => (
          <div key={it.key} style={{ padding: "15px 2px", borderBottom: "1px solid #F0F0F1" }}>
          <div className="flex items-center gap-3">
            <span className="grid shrink-0 place-items-center text-white" style={{ width: 52, height: 52, borderRadius: 14, background: it.kind === "boost" ? "linear-gradient(135deg,#1D6FF2,#00B7EB)" : it.kind === "decor" ? "linear-gradient(135deg,#F04E8C,#FF8A00)" : CORAL }}>
              <Svg d={it.kind === "boost" ? "M13.5 3.5L6 13.6h4.6l-1.2 6.9L17 10.4h-4.6z" : IC.box} size={22} />
            </span>
            <span className="min-w-0 flex-1">
              <b style={{ fontSize: 14, fontWeight: 700, display: "block", lineHeight: 1.4 }}>{it.name}</b>
              <small style={{ fontSize: 12.5, color: MUTED, fontWeight: 600 }}>{kindLabel(it.kind)}{(it.qty ?? 1) > 1 ? ` · ×${it.qty}` : ""}</small>
            </span>
            <span className="shrink-0 text-right">
              <b style={{ fontSize: 14.5, fontWeight: 800, display: "block" }}>{vnd(it.priceVnd * (it.qty ?? 1))}</b>
              <button type="button" onClick={() => cart.removeItem(it.key)} className="inline-flex items-center gap-1" style={{ fontSize: 12, color: MUTED, fontWeight: 600, marginTop: 6 }}>
                <Svg d={IC.trash} size={13} />{t("Xoá", "Remove")}
              </button>
            </span>
          </div>
          {it.kind === "catalog" && !!it.customFields?.length && (
            <div className="mt-3 grid gap-2">
              {it.customFields.map((f) => (
                <label key={f.label} className="block">
                  <span style={{ fontSize: 12, fontWeight: 700, color: MUTED, display: "block", marginBottom: 5 }}>
                    {f.label}{f.required ? <span style={{ color: "#B3261E" }}> *</span> : <span style={{ fontWeight: 600 }}> ({t("không bắt buộc", "optional")})</span>}
                  </span>
                  <input
                    value={it.custom?.[f.label] || ""}
                    onChange={(e) => cart.setItemCustom(it.key, f.label, e.target.value)}
                    className="w-full outline-none"
                    style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: "10px 12px", fontSize: 14 }}
                  />
                </label>
              ))}
            </div>
          )}
          </div>
        ))}

        {result && (
          <div className="my-4 rounded-2xl p-4" style={{ background: "#FAFAF8", border: `1px solid ${LINE}` }}>
            {result.created.length > 0 && (
              <>
                <p className="flex items-center gap-2" style={{ fontSize: 14, fontWeight: 800, color: "#178A4C" }}>
                  <Svg d={IC.check} size={16} />{t("Đã tạo đơn thành công:", "Orders created:")}
                </p>
                <ul className="mt-2 space-y-1">
                  {result.created.map((c, i) => (
                    <li key={i} style={{ fontSize: 13.5, fontWeight: 600 }}>{c.name}{c.code ? <> — <b>{c.code}</b></> : null}</li>
                  ))}
                </ul>
                <p style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.55, marginTop: 8 }}>
                  {t("Mỗi đơn có trang thanh toán riêng — chọn phương thức và trả ở trang thanh toán của từng đơn.", "Each order has its own checkout page — pick a method and pay on each order's checkout page.")}
                </p>
                <button type="button" onClick={() => goAfterCreate(result.created)} className="mt-3 w-full text-white" style={{ background: "linear-gradient(135deg,#3B82F6,#2563EB)", color: "#fff", borderRadius: 999, padding: "12px 0", fontWeight: 700, fontSize: 14 }}>
                  {result.created.length === 1 ? t("Đi tới thanh toán", "Go to checkout") : t("Đi tới Đơn hàng", "Go to Orders")}
                </button>
              </>
            )}
            {result.failed && (
              <p style={{ fontSize: 13.5, fontWeight: 600, color: "#B3261E", lineHeight: 1.55, marginTop: result.created.length ? 12 : 0 }}>
                {t("Món", "Item")} “{result.failed.name}” {t("chưa tạo được đơn:", "could not be ordered:")} {result.failed.error}
                {result.created.length > 0 ? t(" Các món sau đó chưa được tạo — xử lý món này rồi thanh toán tiếp phần còn lại trong giỏ.", " Later items were not ordered — resolve this one, then check out the rest of the cart.") : ""}
              </p>
            )}
          </div>
        )}
      </div>

      {cart.items.length > 0 && (
        <div style={{ borderTop: "1px solid #F0F0F1", padding: "18px 20px 22px" }}>
          <div className="flex items-baseline justify-between" style={{ marginBottom: 6 }}>
            <small style={{ fontSize: 13, color: MUTED, fontWeight: 600 }}>{t("Tổng cộng", "Total")}</small>
            <b style={{ fontSize: 21, fontWeight: 900, letterSpacing: "-.02em" }}>{vnd(cart.total)}</b>
          </div>
          {hasBoost && (
            <div className="mt-3">
              <label style={{ fontSize: 12, fontWeight: 700, color: MUTED, display: "block", marginBottom: 6 }}>{t("Link invite server Discord (bắt buộc cho Boost)", "Discord server invite link (required for Boost)")}</label>
              <input
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
                placeholder="https://discord.gg/..."
                className="w-full outline-none"
                style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: "11px 13px", fontSize: 14 }}
              />
              {!inviteOk && invite.length > 0 && <p style={{ fontSize: 12, color: "#B3261E", fontWeight: 600, marginTop: 5 }}>{t("Link invite chưa hợp lệ.", "Invite link looks invalid.")}</p>}
            </div>
          )}
          <div className="flex gap-2.5" style={{ fontSize: 12.5, color: "#3D3D42", lineHeight: 1.55, background: "#FAFAF8", border: "1px solid #F0F0F1", borderRadius: 13, padding: "11px 13px", margin: "12px 0 16px" }}>
            <span style={{ color: "#1D6FF2", flex: "none", marginTop: 1 }}><Svg d={IC.shield} size={16} /></span>
            <span>{t("Thanh toán trực tiếp cho từng đơn — không qua ví, không số dư. Hệ thống tạo lần lượt từng đơn trong giỏ, tạo xong bạn chọn phương thức và thanh toán ở trang thanh toán của đơn.", "Pay directly per order — no wallet, no balance. Orders are created one by one from your cart; afterwards you pick a method and pay on each order's checkout page.")}</span>
          </div>
          <button
            type="button"
            onClick={checkout}
            disabled={busy || (hasBoost && !invite.trim())}
            className="w-full text-white disabled:opacity-50"
            style={{ background: "linear-gradient(135deg,#3B82F6,#2563EB)", color: "#fff", borderRadius: 999, padding: "15px 0", fontWeight: 700, fontSize: 15.5, boxShadow: "0 10px 24px -10px rgba(59,130,246,.55)" }}
          >
            {busy ? t("Đang tạo đơn…", "Creating orders…") : t("Thanh toán", "Check out")}
          </button>
          <button type="button" onClick={onClose} className="w-full" style={{ marginTop: 8, padding: "9px 0", fontSize: 13.5, fontWeight: 700, color: "#3D3D42" }}>
            {t("Tiếp tục xem sản phẩm", "Continue shopping")}
          </button>
        </div>
      )}
    </aside>
  );
}

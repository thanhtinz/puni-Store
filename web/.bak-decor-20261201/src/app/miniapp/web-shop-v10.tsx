"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { useCart } from "../w/web-user-chrome";

/**
 * SHOP v10 cho /user BẢN WEB (mockup puni-design-v10): nền trắng,
 * coral #F36050→#EB5949, sao vàng #F5A301. CHỈ render qua
 * webChrome.shopNode ở cửa web — Mini App Discord không dùng.
 *
 * Dữ liệu THẬT từ /api/activity/user/shop/catalog + decor +
 * tryon. Catalog KHÔNG có rating/sold/giá-cũ cho từng gói nên thẻ
 * KHÔNG hiện hàng sao/lượt mua và KHÔNG hiện giá cũ (không bịa số).
 */

type Api = (path: string, opts?: RequestInit) => Promise<any>;

const CORAL = "linear-gradient(135deg,#F36050,#EB5949)";
const INK = "#0B0B0C";
const MUTED = "#8A8A91";
const LINE = "#E8E8EA";
const GOLD = "#F5A301";
const vnd = (s: string | number) => `${new Intl.NumberFormat("vi-VN").format(Math.round(Number(s) || 0))}đ`;

function Svg({ d, size = 18, fill = false }: { d: string; size?: number; fill?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const IC = {
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.3-4.3",
  plus: "M12 5v14M5 12h14",
  check: "M4.5 12.5l5 5 10-11",
  bolt: "M13.5 3.5L6 13.6h4.6l-1.2 6.9L17 10.4h-4.6z",
  crown: "M5 9.5L9.5 14 12 6.5 14.5 14 19 9.5 17.8 17H6.2z",
  play: "M8.5 5.8v12.4c0 .9 1 1.5 1.8 1L19 13a1.15 1.15 0 0 0 0-2L10.3 4.8c-.8-.5-1.8.1-1.8 1z",
  box: "M4 7.5L12 3l8 4.5v9L12 21l-8-4.5zM4 7.5L12 12l8-4.5M12 12v9",
  back: "M15 18l-6-6 6-6",
  copy: "M9 9h11v11H9zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  x: "M6 6l12 12M18 6L6 18",
  pin: "M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  spark: "M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z",
};

/* ---------- Kiểu dữ liệu ---------- */

type Variant = { id: string; productId: string; name: string; priceVnd: string; stockAvailable: number };
type Product = { id: string; name: string; description: string | null; categoryId?: string | null; categoryName: string | null; variants: Variant[] };
type Category = { id: string; name: string; slug?: string };
type BoostPkg = { id: number; name: string; boosts: number; months: number; priceVnd: number };
type PayCfg = { sepayReady: boolean; bntpayReady: boolean; bntpayNetworks: string[]; sessionMinutes: number };
type Catalog = { products: Product[]; categories: Category[]; boostPackages: BoostPkg[]; decor: { collectionCount: number; productCount: number }; pay: PayCfg };

type SepayView = { bankCode?: string; bankName?: string; bankAccount?: string; accountNumber?: string; bankHolder?: string; holder?: string; content: string; qrUrl?: string | null; qr?: string | null; vndAmount?: number | string };
type BntView = { checkoutUrl: string | null; paymentAddress: string | null; cryptoAmount: string | null; network: string | null; qrPayload?: string | null };
/** Panel thanh toán đã chuẩn hoá cho cả 3 loại đơn. */
type PayView = {
  code: string;
  status: string;
  payableText?: string;
  sepay: SepayView | null;
  bntpay: BntView | null;
  kind: "catalog" | "boost" | "decor";
};

function payViewFromOrder(order: any, kind: PayView["kind"]): PayView {
  if (kind === "decor") {
    const pd = order?.payData || {};
    const isBnt = !!(pd.paymentAddress || pd.checkoutUrl || pd.cryptoAmount);
    return {
      code: String(order?.code || order?.orderCode || ""),
      status: String(order?.status || "AWAITING_PAYMENT"),
      payableText: order?.total != null ? vnd(order.total) : undefined,
      sepay: !isBnt && (pd.content || pd.qr) ? { bankName: pd.bankName, accountNumber: pd.accountNumber, holder: pd.holder, content: pd.content, qr: pd.qr, vndAmount: pd.vndAmount } : null,
      bntpay: isBnt ? { checkoutUrl: pd.checkoutUrl || null, paymentAddress: pd.paymentAddress || null, cryptoAmount: pd.cryptoAmount != null ? String(pd.cryptoAmount) : null, network: pd.network || null, qrPayload: pd.checkoutUrl || pd.paymentAddress || null } : null,
      kind,
    };
  }
  return {
    code: String(order?.orderCode || order?.code || ""),
    status: String(order?.status || "AWAITING_PAYMENT"),
    payableText: order?.payableVnd != null ? vnd(order.payableVnd) : undefined,
    sepay: order?.sepay || null,
    bntpay: order?.bntpay || null,
    kind,
  };
}

function pollPath(p: PayView): string {
  if (p.kind === "boost") return `/api/activity/user/shop/boost-pay-info?code=${encodeURIComponent(p.code)}`;
  if (p.kind === "decor") return `/api/activity/user/shop/decor/pay-info?code=${encodeURIComponent(p.code)}`;
  return `/api/activity/user/shop/pay-info?code=${encodeURIComponent(p.code)}`;
}

function statusText(p: PayView, t: (vi: string, en: string) => string): { text: string; done: boolean } {
  const s = p.status;
  if (p.kind === "boost") {
    if (s === "FULFILLED") return { text: t("Hoàn tất — server của bạn đã được boost.", "Done — your server has been boosted."), done: true };
    if (s === "PAID" || s === "FULFILLING") return { text: t("Đã thanh toán — đang boost cho server của bạn…", "Paid — boosting your server…"), done: false };
    if (s === "FAILED_PENDING") return { text: t("Đã thanh toán — đang chờ xử lý, nhân viên sẽ hỗ trợ bạn.", "Paid — pending handling, staff will help you."), done: false };
  }
  if (s === "PAID" || s === "DELIVERED" || s === "COMPLETED") return { text: t("Đã nhận thanh toán — đơn đang được xử lý/giao. Xem thêm ở mục Đơn hàng.", "Payment received — your order is being processed/delivered. See Orders for details."), done: true };
  if (s === "AWAITING_PAYMENT") return { text: t("Đang chờ thanh toán — trang này tự cập nhật khi tiền về.", "Waiting for payment — this page updates automatically once funds arrive."), done: false };
  return { text: `${t("Trạng thái đơn:", "Order status:")} ${s}`, done: false };
}

/* ---------- Panel thanh toán dùng chung ---------- */

function PaymentPanel({ api, pay, onClose }: { api: Api; pay: PayView; onClose: () => void }) {
  const cart = useCart();
  const { t } = cart;
  const [cur, setCur] = useState<PayView>(pay);
  const [qrImg, setQrImg] = useState<string>("");
  const [copied, setCopied] = useState("");
  const curRef = useRef(cur);
  curRef.current = cur;

  useEffect(() => { setCur(pay); }, [pay]);

  // Poll trạng thái mỗi 5s khi còn chờ thanh toán (hoặc boost
  // đang fulfil) — dừng khi đã tới trạng thái kết thúc.
  useEffect(() => {
    const iv = setInterval(() => {
      const c = curRef.current;
      const st = statusText(c, (a) => a);
      if (st.done && c.kind !== "boost") return;
      if (c.kind === "boost" && (c.status === "FULFILLED" || c.status === "FAILED_PENDING")) return;
      api(pollPath(c))
        .then((d: any) => {
          if (!d) return;
          const next = c.kind === "decor" ? payViewFromOrder({ code: d.orderCode, status: d.status, total: d.total, payData: d.payData }, "decor") : payViewFromOrder(d, c.kind);
          if (next.code) setCur((prev) => ({ ...prev, status: next.status, sepay: next.sepay || prev.sepay, bntpay: next.bntpay || prev.bntpay }));
        })
        .catch(() => { /* vòng sau hỏi tiếp */ });
    }, 5000);
    return () => clearInterval(iv);
  }, [api]);

  // QR cho BNT Pay bằng thư viện qrcode (repo đã có dependency).
  const payload = cur.bntpay?.qrPayload || cur.bntpay?.paymentAddress || cur.bntpay?.checkoutUrl || "";
  useEffect(() => {
    if (!payload) { setQrImg(""); return; }
    let alive = true;
    QRCode.toDataURL(payload, { margin: 1, width: 220 }).then((u) => { if (alive) setQrImg(u); }).catch(() => { if (alive) setQrImg(""); });
    return () => { alive = false; };
  }, [payload]);

  const st = statusText(cur, t);
  const copy = async (label: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(label); setTimeout(() => setCopied(""), 1600); } catch { /* chép tay */ }
  };
  const Field = ({ label, value, copyable }: { label: string; value: string; copyable?: boolean }) => (
    <div>
      <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".09em", textTransform: "uppercase", color: MUTED }}>{label}</p>
      <div className="flex items-center gap-2">
        <span style={{ fontSize: 14, fontWeight: 600, color: INK, wordBreak: "break-all" }}>{value}</span>
        {copyable && (
          <button type="button" onClick={() => copy(label, value)} className="flex shrink-0 items-center gap-1 rounded-full bg-white px-2 py-[3px] text-[10.5px] font-bold ring-1 ring-[#E7ECF3]" style={{ color: copied === label ? "#12703C" : "#E2483A" }}>
            <Svg d={copied === label ? IC.check : IC.copy} size={12} />{copied === label ? t("Đã chép", "Copied") : t("Chép", "Copy")}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <section className="rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}`, boxShadow: "0 1px 2px rgba(16,16,20,.04),0 6px 20px -6px rgba(16,16,20,.07)" }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p style={{ fontSize: 16.5, fontWeight: 800 }}>{t("Đơn", "Order")} {cur.code}</p>
          {cur.payableText && <p style={{ fontSize: 13.5, color: MUTED, fontWeight: 600, marginTop: 2 }}>{t("Số phải trả:", "Amount due:")} <b style={{ color: INK }}>{cur.payableText}</b></p>}
        </div>
        <button type="button" onClick={onClose} aria-label={t("Đóng", "Close")} className="grid place-items-center bg-white" style={{ width: 38, height: 38, borderRadius: 12, boxShadow: `inset 0 0 0 1px ${LINE}` }}>
          <Svg d={IC.x} size={17} />
        </button>
      </div>
      <p className="mt-3 rounded-xl px-3.5 py-2.5" style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.55, background: st.done ? "#EAF6EF" : "#FBF3DF", color: st.done ? "#12703C" : "#7A6414" }}>{st.text}</p>

      {cur.status === "AWAITING_PAYMENT" && cur.sepay && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            {(cur.sepay.bankCode || cur.sepay.bankName) && <Field label={t("Ngân hàng", "Bank")} value={String(cur.sepay.bankCode || cur.sepay.bankName)} />}
            {(cur.sepay.bankAccount || cur.sepay.accountNumber) && <Field label={t("Số tài khoản", "Account number")} value={String(cur.sepay.bankAccount || cur.sepay.accountNumber)} copyable />}
            {(cur.sepay.bankHolder || cur.sepay.holder) && <Field label={t("Chủ tài khoản", "Account holder")} value={String(cur.sepay.bankHolder || cur.sepay.holder)} />}
            <Field label={t("Nội dung chuyển khoản", "Transfer content")} value={cur.sepay.content} copyable />
            {cur.sepay.vndAmount != null && <Field label={t("Số tiền", "Amount")} value={vnd(cur.sepay.vndAmount as any)} />}
          </div>
          {(cur.sepay.qrUrl || cur.sepay.qr) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={String(cur.sepay.qrUrl || cur.sepay.qr)} alt="QR" className="mx-auto w-52 rounded-xl ring-1 ring-[#E7ECF3]" />
          )}
          <p style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.55 }}>{t("Chuyển ĐÚNG số tiền và nội dung ở trên — hệ thống xác nhận tự động.", "Transfer the EXACT amount with the content above — confirmation is automatic.")}</p>
        </div>
      )}

      {cur.status === "AWAITING_PAYMENT" && cur.bntpay && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="USDT" value={cur.bntpay.cryptoAmount ? `${cur.bntpay.cryptoAmount} USDT` : "—"} copyable={!!cur.bntpay.cryptoAmount} />
            <Field label={t("Mạng", "Network")} value={cur.bntpay.network || "—"} />
          </div>
          {cur.bntpay.paymentAddress && <Field label={t("Địa chỉ ví", "Wallet address")} value={cur.bntpay.paymentAddress} copyable />}
          {qrImg && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qrImg} alt="QR USDT" className="mx-auto w-52 rounded-xl ring-1 ring-[#E7ECF3]" />
          )}
          {cur.bntpay.checkoutUrl && (
            <a href={cur.bntpay.checkoutUrl} target="_blank" rel="noreferrer" className="inline-block text-white" style={{ background: CORAL, borderRadius: 999, padding: "11px 20px", fontSize: 14, fontWeight: 700 }}>
              {t("Mở trang thanh toán USDT", "Open USDT checkout")}
            </a>
          )}
          <p style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.55 }}>{t("Chuyển ĐÚNG số USDT trên đúng mạng — hệ thống xác nhận tự động khi cổng báo tiền về.", "Send the EXACT USDT amount on the right network — confirmation is automatic.")}</p>
        </div>
      )}
    </section>
  );
}

/* ---------- Bìa CSS/SVG theo nhóm ---------- */

function coverOf(name: string, catName: string | null): { bg: string; icon: string; color: string } {
  const s = `${name} ${catName || ""}`.toLowerCase();
  if (s.includes("boost")) return { bg: "linear-gradient(120deg,#1D6FF2,#00B7EB)", icon: IC.bolt, color: "#FFD83D" };
  if (s.includes("capcut")) return { bg: "linear-gradient(120deg,#111114,#26262B)", icon: IC.play, color: "#FF4040" };
  if (s.includes("premium") || s.includes("nitro")) return { bg: "linear-gradient(120deg,#FF8A00,#F04E8C)", icon: IC.crown, color: "#fff" };
  return { bg: "linear-gradient(120deg,#F36050,#EB5949)", icon: IC.box, color: "#fff" };
}

function Cover({ name, catName, h = 110 }: { name: string; catName: string | null; h?: number }) {
  const c = coverOf(name, catName);
  return (
    <div className="relative w-full overflow-hidden" style={{ height: h, background: c.bg }} aria-hidden="true">
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 400 160" preserveAspectRatio="none" aria-hidden="true">
        <circle cx="340" cy="18" r="90" fill="rgba(255,255,255,.14)" />
        <circle cx="30" cy="150" r="70" fill="rgba(255,255,255,.10)" />
      </svg>
      <span className="absolute grid place-items-center" style={{ right: 16, top: "50%", transform: "translateY(-50%)", width: 54, height: 54, borderRadius: 16, background: "rgba(255,255,255,.18)", color: c.color }}>
        <Svg d={c.icon} size={28} fill={c.icon === IC.bolt} />
      </span>
    </div>
  );
}

/* ---------- Panel Mua ngay (chọn gói/phương thức) ---------- */

type BuyTarget =
  | { type: "catalog"; product: Product }
  | { type: "boost"; pkg: BoostPkg }
  | { type: "decor"; name: string; variants: { id: number; name: string; price: number }[] };

function BuyNowPanel({ api, target, pay, onPay, onClose }: { api: Api; target: BuyTarget; pay: PayCfg; onPay: (p: PayView) => void; onClose: () => void }) {
  const cart = useCart();
  const { t } = cart;
  const variants = target.type === "catalog" ? target.product.variants : target.type === "decor" ? target.variants : [];
  const [variantId, setVariantId] = useState<string | number>(variants[0]?.id ?? "");
  const [method, setMethod] = useState<"SEPAY" | "BNTPAY">(pay.sepayReady || !pay.bntpayReady ? "SEPAY" : "BNTPAY");
  const [network, setNetwork] = useState(pay.bntpayNetworks[0] || "");
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const title = target.type === "catalog" ? target.product.name : target.type === "boost" ? target.pkg.name : target.name;
  const price = target.type === "boost" ? target.pkg.priceVnd : Number((variants.find((v: any) => String(v.id) === String(variantId)) as any)?.priceVnd ?? (variants.find((v: any) => String(v.id) === String(variantId)) as any)?.price ?? 0);

  async function submit() {
    if (busy) return;
    if (target.type === "boost" && !invite.trim()) { setErr(t("Hãy nhập link invite server Discord.", "Enter your Discord server invite link.")); return; }
    setBusy(true); setErr("");
    try {
      let d: any;
      if (target.type === "catalog") {
        d = await api("/api/activity/user/shop/buy", { method: "POST", body: JSON.stringify({ variantId, quantity: 1, payMethod: method, network: method === "BNTPAY" ? network || undefined : undefined }) });
        onPay(payViewFromOrder(d.order, "catalog"));
      } else if (target.type === "boost") {
        d = await api("/api/activity/user/shop/boost-buy", { method: "POST", body: JSON.stringify({ packageId: target.pkg.id, invite: invite.trim(), payMethod: method, network: method === "BNTPAY" ? network || undefined : undefined }) });
        onPay(payViewFromOrder(d.order, "boost"));
      } else {
        d = await api("/api/activity/user/shop/decor/buy", { method: "POST", body: JSON.stringify({ variantId: Number(variantId), qty: 1, method }) });
        onPay(payViewFromOrder(d.order, "decor"));
      }
    } catch (e: any) {
      setErr(String(e?.message || t("Chưa tạo được đơn — thử lại sau ít phút nhé.", "Could not create the order — try again shortly.")));
    } finally { setBusy(false); }
  }

  return (
    <section className="rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}`, boxShadow: "0 2px 4px rgba(16,16,20,.04),0 20px 44px -16px rgba(16,16,20,.16)" }}>
      <div className="flex items-start justify-between gap-3">
        <p style={{ fontSize: 16.5, fontWeight: 800 }}>{t("Mua ngay:", "Buy now:")} {title}</p>
        <button type="button" onClick={onClose} aria-label={t("Đóng", "Close")} className="grid shrink-0 place-items-center bg-white" style={{ width: 38, height: 38, borderRadius: 12, boxShadow: `inset 0 0 0 1px ${LINE}` }}>
          <Svg d={IC.x} size={17} />
        </button>
      </div>
      {variants.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {variants.map((v: any) => {
            const on = String(v.id) === String(variantId);
            const out = typeof v.stockAvailable === "number" && v.stockAvailable <= 0;
            return (
              <button key={String(v.id)} type="button" disabled={out} onClick={() => setVariantId(v.id)} className="disabled:opacity-40" style={{ padding: "9px 14px", borderRadius: 999, fontSize: 13, fontWeight: 700, background: on ? INK : "#fff", color: on ? "#fff" : INK, boxShadow: `inset 0 0 0 1px ${on ? INK : LINE}` }}>
                {v.name} · {vnd(v.priceVnd ?? v.price)}{out ? ` · ${t("Hết hàng", "Sold out")}` : ""}
              </button>
            );
          })}
        </div>
      )}
      {target.type === "boost" && (
        <div className="mt-3">
          <label style={{ fontSize: 12, fontWeight: 700, color: MUTED, display: "block", marginBottom: 6 }}>{t("Link invite server Discord (bắt buộc)", "Discord server invite link (required)")}</label>
          <input value={invite} onChange={(e) => setInvite(e.target.value)} placeholder="https://discord.gg/..." className="w-full outline-none" style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: "11px 13px", fontSize: 14 }} />
          <p style={{ fontSize: 12.5, color: MUTED, marginTop: 6, lineHeight: 1.5 }}>{target.pkg.boosts} boost · {target.pkg.months} {t("tháng", "month(s)")}</p>
        </div>
      )}
      <div className="mt-3 flex gap-2">
        {(["SEPAY", "BNTPAY"] as const).map((m) => {
          const ready = m === "SEPAY" ? pay.sepayReady : pay.bntpayReady;
          const on = method === m;
          return (
            <button key={m} type="button" disabled={!ready} onClick={() => setMethod(m)} className="flex-1 disabled:opacity-40" style={{ padding: "10px 8px", borderRadius: 12, fontSize: 13, fontWeight: 700, background: on ? INK : "#fff", color: on ? "#fff" : INK, boxShadow: `inset 0 0 0 1px ${on ? INK : LINE}` }}>
              {m === "SEPAY" ? t("SePay · CK ngân hàng", "SePay · Bank transfer") : t("BNT Pay · USDT", "BNT Pay · USDT")}
            </button>
          );
        })}
      </div>
      {method === "BNTPAY" && pay.bntpayNetworks.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {pay.bntpayNetworks.map((n) => (
            <button key={n} type="button" onClick={() => setNetwork(n)} style={{ padding: "6px 12px", borderRadius: 999, fontSize: 12, fontWeight: 700, background: n === network ? "#FDECEA" : "#fff", color: n === network ? "#E2483A" : INK, boxShadow: `inset 0 0 0 1px ${n === network ? "#EB5949" : LINE}` }}>{n}</button>
          ))}
        </div>
      )}
      {err && <p className="mt-3 rounded-xl px-3 py-2" style={{ background: "#FDECEA", color: "#B3261E", fontSize: 13, fontWeight: 600 }}>{err}</p>}
      <button type="button" onClick={submit} disabled={busy || (!pay.sepayReady && !pay.bntpayReady)} className="mt-4 w-full text-white disabled:opacity-50" style={{ background: CORAL, borderRadius: 999, padding: "14px 0", fontWeight: 700, fontSize: 15 }}>
        {busy ? t("Đang tạo đơn…", "Creating order…") : `${t("Tạo đơn", "Create order")} · ${vnd(price)}`}
      </button>
    </section>
  );
}

/* ---------- Decor: bộ sưu tập / sản phẩm / chi tiết ---------- */

type DecorCollection = { id: number; name: string; slug: string; bannerUrl: string | null; productCount: number };
type DecorProduct = { id: number; name: string; tagline: string | null; imageUrl: string | null; animUrl: string | null; color: string; kind: string | null; variants: { id: number; name: string; price: number }[]; collectionId?: number; collectionName?: string };

function DecorViews({ api, pay, onBuyNow, goTryOn, backSignal }: { api: Api; pay: PayCfg; onBuyNow: (tg: BuyTarget) => void; goTryOn: () => void; backSignal: number }) {
  const cart = useCart();
  const { t } = cart;
  const [cols, setCols] = useState<DecorCollection[] | null>(null);
  const [err, setErr] = useState("");
  const [colSearch, setColSearch] = useState("");
  const [col, setCol] = useState<DecorCollection | null>(null);
  const [products, setProducts] = useState<DecorProduct[] | null>(null);
  const [detail, setDetail] = useState<DecorProduct | null>(null);

  useEffect(() => {
    api("/api/activity/user/shop/decor").then((d: any) => setCols(d.collections || [])).catch((e: any) => setErr(String(e?.message || e)));
  }, [api]);

  // Tín hiệu quay về lưới bộ (từ nút quay lại của chi tiết cha).
  useEffect(() => { if (backSignal > 0) { setDetail(null); } }, [backSignal]);

  useEffect(() => {
    if (!col) { setProducts(null); return; }
    setProducts(null);
    api(`/api/activity/user/shop/decor?collectionId=${col.id}`).then((d: any) => setProducts(d.products || [])).catch((e: any) => setErr(String(e?.message || e)));
  }, [api, col]);

  if (err) return <p className="rounded-2xl px-4 py-3" style={{ background: "#FDECEA", color: "#B3261E", fontSize: 14, fontWeight: 600 }}>{err}</p>;
  if (!cols) return <p style={{ color: MUTED, fontWeight: 600 }}>{t("Đang tải trang trí…", "Loading decor…")}</p>;

  if (detail) {
    return (
      <div>
        <button type="button" onClick={() => setDetail(null)} className="inline-flex items-center gap-1.5 bg-white" style={{ fontSize: 13.5, fontWeight: 700, color: "#3D3D42", padding: "9px 14px", border: `1px solid ${LINE}`, borderRadius: 999 }}>
          <Svg d={IC.back} size={15} />{t("Quay lại bộ sưu tập", "Back to collection")}
        </button>
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <div className="relative overflow-hidden" style={{ borderRadius: 22, border: `1px solid ${LINE}`, aspectRatio: "16/10", background: detail.color || "#F4F4F2" }}>
            {detail.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={detail.imageUrl} alt={detail.name} className="absolute inset-0 h-full w-full object-cover" />
            ) : <Cover name={detail.name} catName="Trang trí Discord" h={260} />}
          </div>
          <div>
            <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".13em", textTransform: "uppercase", color: "#F04E8C" }}>{t("Trang trí Discord", "Discord decor")}{col ? ` · ${col.name}` : ""}</p>
            <h3 style={{ fontSize: 24, fontWeight: 900, letterSpacing: "-.025em", lineHeight: 1.25, margin: "7px 0 10px" }}>{detail.name}</h3>
            {detail.tagline && <p style={{ fontSize: 14.5, color: "#3D3D42", lineHeight: 1.65 }}>{detail.tagline}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              {detail.variants.map((v) => (
                <span key={v.id} style={{ padding: "8px 13px", borderRadius: 999, border: `1px solid ${LINE}`, fontSize: 13, fontWeight: 700 }}>{v.name} · {vnd(v.price)}</span>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <button type="button" onClick={() => onBuyNow({ type: "decor", name: detail.name, variants: detail.variants })} className="flex-1 text-white" style={{ background: CORAL, borderRadius: 999, padding: "14px 18px", fontWeight: 700, fontSize: 15, minWidth: 150 }}>
                {t("Mua ngay", "Buy now")}
              </button>
              <button
                type="button"
                onClick={() => { const v = detail.variants[0]; if (v) cart.addItem({ kind: "decor", name: `${detail.name} · ${v.name}`, variantId: v.id, priceVnd: v.price }); }}
                aria-label={t("Thêm vào giỏ", "Add to cart")}
                className="grid place-items-center bg-white"
                style={{ width: 50, height: 50, borderRadius: 999, border: `1px solid ${LINE}`, color: "#EB5949" }}
              >
                <Svg d={IC.plus} size={19} />
              </button>
              <button type="button" onClick={goTryOn} className="flex-1 bg-white" style={{ borderRadius: 999, padding: "14px 18px", fontWeight: 700, fontSize: 15, border: `1px solid ${LINE}`, minWidth: 150 }}>
                {t("Thử trước", "Try it on")}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (col) {
    return (
      <div>
        <button type="button" onClick={() => setCol(null)} className="inline-flex items-center gap-1.5 bg-white" style={{ fontSize: 13.5, fontWeight: 700, color: "#3D3D42", padding: "9px 14px", border: `1px solid ${LINE}`, borderRadius: 999 }}>
          <Svg d={IC.back} size={15} />{t("Tất cả bộ sưu tập", "All collections")}
        </button>
        <div className="mt-4 flex items-center gap-4 rounded-[20px] px-5 py-5 text-white" style={{ background: "linear-gradient(120deg,#F04E8C,#FF8A00)" }}>
          <div>
            <h3 style={{ fontSize: 21, fontWeight: 900 }}>{col.name}</h3>
            <p style={{ fontSize: 13.5, fontWeight: 600, opacity: 0.94, marginTop: 3 }}>{col.productCount} {t("món trang trí", "decor items")}</p>
          </div>
        </div>
        {!products ? <p className="mt-4" style={{ color: MUTED, fontWeight: 600 }}>{t("Đang tải sản phẩm…", "Loading products…")}</p> : (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-[18px] lg:grid-cols-3">
            {products.map((p) => {
              const v0 = p.variants[0];
              return (
                <article key={p.id} className="flex flex-col overflow-hidden rounded-[20px] bg-white" style={{ border: `1px solid ${LINE}`, boxShadow: "0 1px 2px rgba(16,16,20,.04),0 6px 20px -6px rgba(16,16,20,.07)" }}>
                  <button type="button" onClick={() => setDetail(p)} className="relative block w-full" style={{ aspectRatio: "16/8.6", background: p.color || "#F4F4F2" }}>
                    {p.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.imageUrl} alt={p.name} className="absolute inset-0 h-full w-full object-cover" />
                    ) : <Cover name={p.name} catName="Trang trí Discord" h={120} />}
                  </button>
                  <div className="flex flex-1 flex-col p-3.5 sm:p-[18px]">
                    <p style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: ".13em", textTransform: "uppercase", color: "#F04E8C" }}>{col.name}</p>
                    <h4 style={{ fontSize: 15, fontWeight: 800, lineHeight: 1.35, margin: "6px 0 8px" }}>{p.name}</h4>
                    <div className="mt-auto pt-3">
                      <b style={{ fontSize: 18, fontWeight: 900 }}>{v0 ? vnd(v0.price) : "—"}</b>
                      <div className="mt-3 flex gap-2">
                        <button type="button" onClick={() => onBuyNow({ type: "decor", name: p.name, variants: p.variants })} className="flex-1 text-white" style={{ background: CORAL, borderRadius: 999, padding: "11px 8px", fontSize: 13.5, fontWeight: 700 }}>
                          {t("Mua ngay", "Buy now")}
                        </button>
                        <button type="button" aria-label={t("Thêm vào giỏ", "Add to cart")} onClick={() => { if (v0) cart.addItem({ kind: "decor", name: `${p.name} · ${v0.name}`, variantId: v0.id, priceVnd: v0.price }); }} className="grid place-items-center bg-white" style={{ width: 44, height: 44, borderRadius: 999, border: `1px solid ${LINE}`, color: "#EB5949" }}>
                          <Svg d={IC.plus} />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
            {products.length === 0 && <p style={{ color: MUTED, fontWeight: 600 }}>{t("Bộ này chưa có món nào đang bán.", "This collection has nothing on sale yet.")}</p>}
          </div>
        )}
      </div>
    );
  }

  const shown = cols.filter((c) => !colSearch.trim() || c.name.toLowerCase().includes(colSearch.trim().toLowerCase()));
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <h3 style={{ fontSize: 20, fontWeight: 900 }}>{t("Bộ sưu tập trang trí Discord", "Discord decor collections")}</h3>
        <span className="flex-1" />
        <button type="button" onClick={goTryOn} className="text-white" style={{ background: "linear-gradient(135deg,#D9930D,#F5A301)", borderRadius: 999, padding: "10px 18px", fontSize: 13.5, fontWeight: 800 }}>
          {t("Thử trang trí", "Try decor on")}
        </button>
      </div>
      <label className="mt-4 flex items-center gap-2.5 bg-white" style={{ border: `1px solid ${LINE}`, borderRadius: 15, padding: "0 16px", height: 50, maxWidth: 420 }}>
        <span style={{ color: MUTED }}><Svg d={IC.search} /></span>
        <input value={colSearch} onChange={(e) => setColSearch(e.target.value)} placeholder={t("Tìm bộ sưu tập…", "Search collections…")} className="w-full bg-transparent outline-none" style={{ fontSize: 14.5, fontWeight: 500 }} />
      </label>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-[18px] lg:grid-cols-3">
        {shown.map((c) => (
          <button key={c.id} type="button" onClick={() => setCol(c)} className="overflow-hidden rounded-[20px] bg-white text-left" style={{ border: `1px solid ${LINE}`, boxShadow: "0 1px 2px rgba(16,16,20,.04),0 6px 20px -6px rgba(16,16,20,.07)" }}>
            <span className="relative block w-full" style={{ aspectRatio: "16/8.6", background: "linear-gradient(120deg,#F04E8C,#FF8A00)" }}>
              {c.bannerUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.bannerUrl} alt={c.name} className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                <span className="absolute grid place-items-center text-white" style={{ right: 14, top: "50%", transform: "translateY(-50%)", width: 46, height: 46, borderRadius: 14, background: "rgba(255,255,255,.18)" }}>
                  <Svg d={IC.spark} size={24} />
                </span>
              )}
            </span>
            <span className="block p-3.5 sm:p-[17px]">
              <b style={{ fontSize: 15, fontWeight: 800, display: "block" }}>{c.name}</b>
              <span className="mt-1 flex items-center gap-1.5" style={{ fontSize: 12.5, color: MUTED, fontWeight: 600 }}>
                <b style={{ color: "#F04E8C" }}>{c.productCount}</b> {t("món", "items")}
                <span style={{ marginLeft: "auto", fontSize: 12.5, fontWeight: 800, color: "#E2483A" }}>{t("Xem bộ", "View")} →</span>
              </span>
            </span>
          </button>
        ))}
        {shown.length === 0 && <p style={{ color: MUTED, fontWeight: 600 }}>{t("Không tìm thấy bộ sưu tập nào khớp.", "No matching collection found.")}</p>}
      </div>
    </div>
  );
}

/* ---------- Thử trang trí (try-on) ---------- */

const SLOT_DEFS: { key: string; vi: string; en: string; match: string }[] = [
  { key: "avatar", vi: "Trang trí avatar", en: "Avatar decoration", match: "avatar" },
  { key: "effect", vi: "Hiệu ứng hồ sơ", en: "Profile effect", match: "effect" },
  { key: "nameplate", vi: "Nameplate", en: "Nameplate", match: "nameplate" },
  { key: "frame", vi: "Khung hồ sơ", en: "Profile frame", match: "frame" },
];
function slotOf(kind: string | null): string | null {
  const k = (kind || "").toLowerCase();
  for (const s of SLOT_DEFS) if (k.includes(s.match)) return s.key;
  return null;
}

function GenericAvatar({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden="true">
      <rect width="96" height="96" fill="#EDF1F7" />
      <circle cx="48" cy="36" r="17" fill="#B9C6D8" />
      <path d="M14 96c4-20 17-30 34-30s30 10 34 30z" fill="#B9C6D8" />
    </svg>
  );
}

function TryOnView({ api, onBack }: { api: Api; onBack: () => void }) {
  const cart = useCart();
  const { t } = cart;
  const [data, setData] = useState<{ collections: DecorCollection[]; products: (DecorProduct & { collectionId: number; collectionName: string })[] } | null>(null);
  const [err, setErr] = useState("");
  const [search, setSearch] = useState("");
  const [colFilter, setColFilter] = useState("");
  const [activeSlot, setActiveSlot] = useState<string>("avatar");
  const [picked, setPicked] = useState<Record<string, DecorProduct & { collectionId: number; collectionName: string }>>({});
  const [extra, setExtra] = useState<Record<number, DecorProduct & { collectionId: number; collectionName: string }>>({});

  useEffect(() => {
    api("/api/activity/user/shop/decor?tryon=1").then((d: any) => setData({ collections: d.collections || [], products: d.products || [] })).catch((e: any) => setErr(String(e?.message || e)));
  }, [api]);

  const products = data?.products || [];
  const slotsPresent = useMemo(() => SLOT_DEFS.filter((s) => products.some((p) => slotOf(p.kind) === s.key)), [products]);
  useEffect(() => {
    if (slotsPresent.length && !slotsPresent.some((s) => s.key === activeSlot)) setActiveSlot(slotsPresent[0].key);
  }, [slotsPresent, activeSlot]);

  const grid = products.filter((p) => {
    if (colFilter && String(p.collectionId) !== colFilter) return false;
    if (search.trim() && !p.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  const selectedList = [...Object.values(picked), ...Object.values(extra)];
  const totalSel = selectedList.reduce((s, p) => s + (p.variants[0]?.price || 0), 0);

  function toggle(p: DecorProduct & { collectionId: number; collectionName: string }) {
    const slot = slotOf(p.kind);
    if (slot) {
      setPicked((cur) => {
        const next = { ...cur };
        if (next[slot]?.id === p.id) delete next[slot]; else next[slot] = p;
        return next;
      });
      setActiveSlot(slot);
    } else {
      setExtra((cur) => {
        const next = { ...cur };
        if (next[p.id]) delete next[p.id]; else next[p.id] = p;
        return next;
      });
    }
  }
  const isOn = (p: DecorProduct) => {
    const slot = slotOf(p.kind);
    return slot ? picked[slot]?.id === p.id : !!extra[p.id];
  };

  const av = picked["avatar"];
  const fx = picked["effect"];
  const plate = picked["nameplate"];
  const frame = picked["frame"];

  if (err) return <p className="rounded-2xl px-4 py-3" style={{ background: "#FDECEA", color: "#B3261E", fontSize: 14, fontWeight: 600 }}>{err}</p>;
  if (!data) return <p style={{ color: MUTED, fontWeight: 600 }}>{t("Đang tải món trang trí…", "Loading decor items…")}</p>;

  return (
    <div className="rounded-[26px] bg-white p-4 sm:p-[26px]" style={{ border: `1px solid ${LINE}`, boxShadow: "0 1px 2px rgba(16,16,20,.04),0 6px 20px -6px rgba(16,16,20,.07)" }}>
      <div className="flex flex-wrap items-start gap-4">
        <div>
          <p className="flex items-center gap-2" style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: ".3em", color: MUTED }}>
            <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#1D6FF2", boxShadow: "0 0 0 4px #E8F1FE" }} />
            {t("THỬ TRANG TRÍ", "DECOR TRY-ON")}
          </p>
          <h3 style={{ fontSize: "clamp(26px,5vw,40px)", fontWeight: 900, letterSpacing: "-.01em", lineHeight: 1.05, marginTop: 9, textTransform: "uppercase" }}>
            {t("Trang trí hồ sơ", "Profile customizer")}
          </h3>
        </div>
        <div className="flex items-center gap-2.5" style={{ marginLeft: "auto", paddingTop: 4 }}>
          <button type="button" onClick={() => { setPicked({}); setExtra({}); }} style={{ fontSize: 14, fontWeight: 700, color: "#B97A08", padding: "10px 6px" }}>
            {t("Đặt lại", "Reset")}
          </button>
          <button type="button" onClick={onBack} aria-label={t("Đóng", "Close")} className="grid place-items-center bg-white" style={{ width: 46, height: 46, borderRadius: 14, border: `1px solid ${LINE}` }}>
            <Svg d={IC.x} size={19} />
          </button>
        </div>
      </div>

      {/* Sân khấu xem trước */}
      <div className="mt-5 grid gap-6 rounded-[22px] p-4 sm:p-[22px] lg:grid-cols-[minmax(280px,340px)_1fr]" style={{ background: "#FAFAF8", border: "1px solid #F0F0F1" }}>
        <div className="relative overflow-hidden bg-white" style={{ borderRadius: 20, boxShadow: "0 2px 4px rgba(16,16,20,.04),0 20px 44px -16px rgba(16,16,20,.16)", border: "1px solid #F0F0F1" }}>
          <div style={{ height: 84, background: "linear-gradient(120deg,#F36050,#F04E8C)" }} />
          {fx && (fx.animUrl || fx.imageUrl) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={fx.animUrl || fx.imageUrl || ""} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-cover" style={{ opacity: 0.85, zIndex: 4 }} />
          )}
          {frame?.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={frame.imageUrl} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" style={{ zIndex: 6, objectFit: "fill" }} />
          )}
          <div className="relative px-[18px] pb-[18px]" style={{ zIndex: 5 }}>
            <div className="relative" style={{ width: 96, height: 96, marginTop: -48 }}>
              <span className="block overflow-hidden rounded-full bg-white" style={{ width: 96, height: 96, border: "6px solid #fff", boxShadow: "0 4px 14px rgba(16,16,20,.12)", position: "relative", zIndex: 1 }}>
                <GenericAvatar size={84} />
              </span>
              {av?.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={av.imageUrl} alt="" aria-hidden="true" className="pointer-events-none absolute max-w-none object-contain" style={{ left: "-10%", top: "-10%", width: "120%", height: "120%", zIndex: 2 }} />
              )}
              <span className="absolute rounded-full" style={{ right: 3, bottom: 5, width: 21, height: 21, background: "#23A55A", border: "5px solid #fff", zIndex: 3 }} />
            </div>
            <p className="flex flex-wrap items-center gap-2" style={{ fontSize: 20, fontWeight: 800, marginTop: 11 }}>
              {t("Người dùng mẫu", "Sample user")}
              {plate?.imageUrl && (
                <span className="relative inline-flex items-center overflow-hidden" style={{ borderRadius: 999 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={plate.imageUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
                  <span className="relative" style={{ fontSize: 11, fontWeight: 800, color: "#fff", padding: "4px 10px", textShadow: "0 1px 2px rgba(0,0,0,.25)" }}>{plate.name}</span>
                </span>
              )}
            </p>
            <p style={{ fontSize: 13.5, color: MUTED, fontWeight: 600, marginTop: 2 }}>@nguoidungmau</p>
            <div style={{ height: 1, background: "#F0F0F1", marginTop: 13 }} />
            <div className="mt-3">
              <b style={{ display: "block", fontSize: 10.5, fontWeight: 800, letterSpacing: ".09em", color: "#3D3D42", marginBottom: 4 }}>{t("GIỚI THIỆU", "ABOUT")}</b>
              <p style={{ fontSize: 13.5, color: "#3D3D42", lineHeight: 1.55 }}>{t("Hồ sơ mẫu để xem trước trang trí — chọn món bên dưới để áp lên đây.", "A sample profile to preview decor — pick items below to apply them here.")}</p>
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-col">
          <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".22em", color: MUTED }}>{t("DANH SÁCH THÀNH VIÊN", "MEMBER LIST")}</p>
          <div className="relative mt-3 flex items-center gap-3 overflow-hidden rounded-[14px] bg-white px-3.5 py-2.5" style={{ border: "1px solid #F0F0F1" }}>
            {plate?.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={plate.imageUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" style={{ opacity: 0.55 }} />
            )}
            <span className="relative block shrink-0 overflow-hidden rounded-full" style={{ zIndex: 1 }}>
              <GenericAvatar size={44} />
            </span>
            <span className="relative" style={{ fontSize: 16.5, fontWeight: 800, zIndex: 1 }}>{t("Người dùng mẫu", "Sample user")}</span>
          </div>
          <p className="mt-auto pt-5" style={{ fontSize: 13.5, color: MUTED, fontWeight: 600 }}>
            {t("Đang thử với vai trò", "Trying as")} <b style={{ color: INK }}>{t("Người dùng mẫu", "Sample user")}</b> — {t("không phải tài khoản thật của ai.", "not anyone's real account.")}
          </p>
        </div>
      </div>

      {/* Hàng slot — slot nào không có món thật thì ẩn */}
      {slotsPresent.length > 0 && (
        <div className="flex gap-[11px] overflow-x-auto" style={{ padding: "20px 2px 4px", scrollbarWidth: "none" }}>
          {slotsPresent.map((s) => {
            const sel = picked[s.key];
            const on = activeSlot === s.key;
            return (
              <button key={s.key} type="button" onClick={() => setActiveSlot(s.key)} className="text-left bg-white" style={{ flex: "1 0 150px", minWidth: 150, border: `1.5px solid ${on ? GOLD : LINE}`, borderRadius: 17, padding: "13px 15px", background: on ? "#FFF9EC" : "#fff", boxShadow: on ? "0 0 0 3px rgba(245,163,1,.16)" : "none" }}>
                <small style={{ display: "block", fontSize: 12, color: MUTED, fontWeight: 600 }}>{t(s.vi, s.en)}</small>
                <b style={{ display: "block", fontSize: 14.5, fontWeight: 800, marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{sel ? sel.name : t("Chưa chọn", "Not selected")}</b>
                {sel?.variants[0] && <span style={{ display: "block", fontSize: 12.5, color: "#B97A08", fontWeight: 800, marginTop: 3 }}>{vnd(sel.variants[0].price)}</span>}
              </button>
            );
          })}
        </div>
      )}

      {/* Công cụ lọc lưới */}
      <div className="mt-4 flex flex-wrap gap-[11px]">
        <label className="flex items-center gap-2.5 bg-white" style={{ flex: "1 1 240px", border: `1px solid ${LINE}`, borderRadius: 14, padding: "0 15px" }}>
          <span style={{ color: "#B9B9BE" }}><Svg d={IC.search} /></span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Tìm món trang trí…", "Search decor items…")} className="w-full bg-transparent outline-none" style={{ fontSize: 15, padding: "13px 0" }} />
        </label>
        <select value={colFilter} onChange={(e) => setColFilter(e.target.value)} className="bg-white outline-none" style={{ flex: "0 1 230px", border: `1px solid ${LINE}`, borderRadius: 14, padding: "13px 14px", fontSize: 15, fontWeight: 600 }}>
          <option value="">{t("Tất cả bộ sưu tập", "All collections")}</option>
          {(data.collections || []).map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
        </select>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <p style={{ fontSize: 13.5, color: MUTED, fontWeight: 600 }}>
          <b style={{ color: INK }}>{grid.length}</b> {t("món · chọn một hoặc không chọn", "items · pick one or none")}
        </p>
        <button type="button" onClick={() => { const s = slotOf(products.find((p) => slotOf(p.kind) === activeSlot)?.kind || null); if (activeSlot) setPicked((cur) => { const n = { ...cur }; delete n[activeSlot]; return n; }); void s; }} className="inline-flex items-center gap-1.5" style={{ marginLeft: "auto", fontSize: 13.5, fontWeight: 800, color: "#B97A08", background: "#FFF9EC", border: `1.5px solid ${GOLD}`, borderRadius: 999, padding: "8px 15px" }}>
          <Svg d={IC.check} size={13} />{t("Không chọn", "None")}
        </button>
      </div>

      {/* Lưới món 3 cột mobile */}
      <div className="mt-3.5 grid grid-cols-3 gap-2.5 pb-5 sm:gap-[13px] lg:grid-cols-4">
        {grid.map((p) => {
          const on = isOn(p);
          return (
            <button key={p.id} type="button" onClick={() => toggle(p)} className="overflow-hidden bg-white text-left" style={{ border: `1.5px solid ${on ? GOLD : LINE}`, borderRadius: 17, boxShadow: on ? "0 0 0 3px rgba(245,163,1,.16)" : "none", padding: 0 }}>
              <span className="relative block" style={{ aspectRatio: "1/1", background: "#F6F4EF" }}>
                <span className="absolute grid place-items-center" style={{ inset: 0 }}>
                  <span className="relative block" style={{ width: "62%", aspectRatio: "1/1" }}>
                    <span className="block overflow-hidden rounded-full"><GenericAvatar size={120} /></span>
                    {p.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.imageUrl} alt="" aria-hidden="true" className="pointer-events-none absolute max-w-none object-contain" style={{ left: "-10%", top: "-10%", width: "120%", height: "120%" }} />
                    )}
                  </span>
                </span>
                <span className="absolute grid place-items-center" style={{ top: 8, right: 8, width: 27, height: 27, borderRadius: "50%", background: on ? GOLD : "rgba(255,255,255,.94)", border: `1px solid ${on ? GOLD : LINE}`, color: on ? "#fff" : "#3D3D42", zIndex: 2 }}>
                  <Svg d={on ? IC.check : IC.plus} size={13} />
                </span>
              </span>
              <span className="block" style={{ padding: "10px 12px 12px" }}>
                <b style={{ display: "block", fontSize: 13.5, fontWeight: 700, lineHeight: 1.35, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</b>
                <small style={{ display: "block", fontSize: 12, color: MUTED, fontWeight: 600, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.collectionName}</small>
                <span style={{ display: "block", fontSize: 14, fontWeight: 800, color: "#E8930C", marginTop: 6 }}>{p.variants[0] ? vnd(p.variants[0].price) : "—"}</span>
              </span>
            </button>
          );
        })}
        {grid.length === 0 && <p className="col-span-full" style={{ color: MUTED, fontWeight: 600 }}>{t("Không có món nào khớp bộ lọc.", "No items match the filters.")}</p>}
      </div>

      {/* Thanh dính dưới */}
      <div className="sticky flex flex-wrap items-center gap-4 bg-white" style={{ bottom: 14, zIndex: 30, border: `1px solid ${LINE}`, borderRadius: 19, boxShadow: "0 4px 8px rgba(16,16,20,.04),0 32px 72px -20px rgba(16,16,20,.25)", padding: "14px 19px" }}>
        <span>
          <span style={{ display: "block", fontSize: 12.5, color: MUTED, fontWeight: 600 }}>{selectedList.length} {t("món đã chọn", "items selected")}</span>
          <span style={{ display: "block", fontSize: 25, fontWeight: 900, letterSpacing: "-.02em", lineHeight: 1.15 }}>{vnd(totalSel)}</span>
        </span>
        <span className="flex items-center gap-4" style={{ marginLeft: "auto" }}>
          <button
            type="button"
            disabled={selectedList.length === 0}
            onClick={() => {
              for (const p of selectedList) {
                const v = p.variants[0];
                if (v) cart.addItem({ kind: "decor", name: `${p.name} · ${v.name}`, variantId: v.id, priceVnd: v.price });
              }
              cart.openCart();
            }}
            className="text-white disabled:opacity-45"
            style={{ background: CORAL, borderRadius: 999, padding: "14px 22px", fontWeight: 700, fontSize: 15 }}
          >
            {t("Thêm cả bộ vào giỏ", "Add all to cart")}
          </button>
        </span>
      </div>
    </div>
  );
}

/* ---------- Shop chính ---------- */

type Pill = { key: string; label: string };

export default function WebShopV10({ api }: { api: Api }) {
  const cart = useCart();
  const { t } = cart;
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"pop" | "asc" | "desc">("pop");
  const [pill, setPill] = useState<string>("all");
  const [view, setView] = useState<"shop" | "decor" | "tryon">("shop");
  const [buyTarget, setBuyTarget] = useState<BuyTarget | null>(null);
  const [payView, setPayView] = useState<PayView | null>(null);
  const [decorBack, setDecorBack] = useState(0);

  useEffect(() => {
    let alive = true;
    api("/api/activity/user/shop/catalog")
      .then((d: any) => { if (alive) setCatalog(d); })
      .catch((e: any) => { if (alive) setLoadErr(String(e?.message || "Không tải được danh sách sản phẩm.")); });
    return () => { alive = false; };
  }, [api]);

  const pills: Pill[] = useMemo(() => {
    if (!catalog) return [{ key: "all", label: t("Tất cả", "All") }];
    return [
      { key: "all", label: t("Tất cả", "All") },
      ...catalog.categories.map((c) => ({ key: `cat:${c.id}`, label: c.name })),
      { key: "boost", label: "Boost" },
      { key: "decor", label: t("Trang trí Discord", "Discord decor") },
    ];
  }, [catalog, t]);

  const minPrice = (p: Product) => Math.min(...p.variants.map((v) => Number(v.priceVnd) || 0));
  const shownProducts = useMemo(() => {
    if (!catalog) return [];
    let list = catalog.products;
    if (pill.startsWith("cat:")) {
      const cid = pill.slice(4);
      list = list.filter((p) => String(p.categoryId || "") === cid);
    }
    if (pill === "boost" || pill === "decor") list = [];
    if (search.trim()) list = list.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()));
    if (sort === "asc") list = [...list].sort((a, b) => minPrice(a) - minPrice(b));
    if (sort === "desc") list = [...list].sort((a, b) => minPrice(b) - minPrice(a));
    return list;
  }, [catalog, pill, search, sort]);

  const shownBoost = useMemo(() => {
    if (!catalog) return [];
    if (pill !== "all" && pill !== "boost") return [];
    let list = catalog.boostPackages;
    if (search.trim()) list = list.filter((b) => b.name.toLowerCase().includes(search.trim().toLowerCase()));
    if (sort === "asc") list = [...list].sort((a, b) => a.priceVnd - b.priceVnd);
    if (sort === "desc") list = [...list].sort((a, b) => b.priceVnd - a.priceVnd);
    return list;
  }, [catalog, pill, search, sort]);

  if (loadErr) {
    return (
      <section className="my-6 rounded-[22px] bg-white p-5" style={{ border: "1px solid #F3C4BC" }}>
        <p style={{ fontSize: 14, fontWeight: 700, color: "#B3261E" }}>{t("Chưa tải được mục mua hàng", "Could not load the shop")}</p>
        <p className="mt-1" style={{ fontSize: 13, color: MUTED, lineHeight: 1.6 }}>{loadErr}</p>
      </section>
    );
  }
  if (!catalog) {
    return (
      <section className="my-6 flex items-center gap-3 rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}` }}>
        <span className="inline-block h-5 w-5 animate-spin rounded-full border-[3px] border-slate-200" style={{ borderTopColor: "#EB5949" }} />
        <p style={{ fontSize: 14, fontWeight: 600, color: MUTED }}>{t("Đang tải sản phẩm…", "Loading products…")}</p>
      </section>
    );
  }

  const noGateway = !catalog.pay.sepayReady && !catalog.pay.bntpayReady;
  const showDecorPin = pill === "all" && !search.trim() && catalog.decor.collectionCount > 0;

  return (
    <div className="py-6">
      <h2 style={{ fontSize: "clamp(26px,4vw,36px)", fontWeight: 900, letterSpacing: "-.03em", lineHeight: 1.12 }}>{t("Sản phẩm", "Shop")}</h2>
      <p className="mt-2" style={{ fontSize: 15, color: "#3D3D42", lineHeight: 1.6, maxWidth: "62ch" }}>
        {t("Mua trực tiếp trên web — thanh toán từng đơn qua SePay hoặc USDT (BNT Pay), không qua ví hay số dư.", "Buy directly on the web — pay per order via SePay or USDT (BNT Pay), no wallet or balance.")}
      </p>

      {payView && (
        <div className="mt-5">
          <PaymentPanel api={api} pay={payView} onClose={() => setPayView(null)} />
        </div>
      )}
      {buyTarget && !payView && (
        <div className="mt-5">
          <BuyNowPanel api={api} target={buyTarget} pay={catalog.pay} onPay={(p) => { setPayView(p); setBuyTarget(null); }} onClose={() => setBuyTarget(null)} />
        </div>
      )}
      {noGateway && (
        <p className="mt-4 rounded-xl px-3.5 py-2.5" style={{ background: "#FBF3DF", color: "#7A6414", fontSize: 13, fontWeight: 600 }}>
          {t("Cổng thanh toán đang tạm đóng — quay lại sau ít phút nhé.", "Payment gateways are temporarily closed — check back shortly.")}
        </p>
      )}

      {view === "tryon" ? (
        <div className="mt-5">
          <TryOnView api={api} onBack={() => setView("decor")} />
        </div>
      ) : view === "decor" ? (
        <div className="mt-5">
          <button type="button" onClick={() => { setView("shop"); setPill("all"); }} className="mb-4 inline-flex items-center gap-1.5 bg-white" style={{ fontSize: 13.5, fontWeight: 700, color: "#3D3D42", padding: "9px 14px", border: `1px solid ${LINE}`, borderRadius: 999 }}>
            <Svg d={IC.back} size={15} />{t("Quay lại cửa hàng", "Back to shop")}
          </button>
          <DecorViews api={api} pay={catalog.pay} onBuyNow={(tg) => { setBuyTarget(tg); setPayView(null); }} goTryOn={() => setView("tryon")} backSignal={decorBack} />
        </div>
      ) : (
        <>
          {/* Khối lọc: tìm kiếm + sắp xếp + pill kéo ngang */}
          <div className="mt-5 flex flex-wrap gap-2.5">
            <label className="flex items-center gap-[11px] bg-white" style={{ flex: "1 1 230px", border: `1px solid ${LINE}`, borderRadius: 15, padding: "0 16px", height: 50 }}>
              <span style={{ color: MUTED }}><Svg d={IC.search} /></span>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Tìm sản phẩm…", "Search products…")} className="w-full bg-transparent outline-none" style={{ fontSize: 14.5, fontWeight: 500 }} />
            </label>
            <select value={sort} onChange={(e) => setSort(e.target.value as any)} className="bg-white outline-none" style={{ height: 50, border: `1px solid ${LINE}`, borderRadius: 15, fontSize: 14, fontWeight: 600, color: "#3D3D42", padding: "0 14px" }}>
              <option value="pop">{t("Sắp xếp: Mặc định", "Sort: Default")}</option>
              <option value="asc">{t("Giá: thấp đến cao", "Price: low to high")}</option>
              <option value="desc">{t("Giá: cao đến thấp", "Price: high to low")}</option>
            </select>
          </div>
          <div className="mt-3.5 flex gap-2 overflow-x-auto" style={{ flexWrap: "nowrap", scrollbarWidth: "none", padding: "4px 2px 8px", margin: "0 -2px" }}>
            {pills.map((pl) => {
              const on = pill === pl.key;
              return (
                <button
                  key={pl.key}
                  type="button"
                  onClick={() => { if (pl.key === "decor") { setView("decor"); } else { setPill(pl.key); } }}
                  className="shrink-0 whitespace-nowrap"
                  style={{ padding: "10px 17px", borderRadius: 999, border: `1px solid ${on && view === "shop" ? "transparent" : LINE}`, background: on && view === "shop" ? CORAL : "#fff", color: on && view === "shop" ? "#fff" : "#3D3D42", fontSize: 14, fontWeight: 600, boxShadow: on && view === "shop" ? "0 8px 18px -8px rgba(235,89,73,.55)" : "none" }}
                >
                  {pl.label}
                </button>
              );
            })}
          </div>

          {/* Lưới thẻ */}
          <div className="grid grid-cols-2 gap-3 pb-4 sm:gap-[18px] lg:grid-cols-3">
            {showDecorPin && (
              <div className="relative col-span-full flex flex-col overflow-hidden rounded-[20px] text-left sm:flex-row" style={{ background: "linear-gradient(120deg,#FFF5F7,#FFF9F1)", border: "1.5px solid #F6C9D4", boxShadow: "0 1px 2px rgba(16,16,20,.04),0 6px 20px -6px rgba(16,16,20,.07)" }}>
                <span className="absolute text-white" style={{ top: 12, right: 12, background: INK, fontSize: 10.5, fontWeight: 800, letterSpacing: ".08em", padding: "5px 10px", borderRadius: 999, zIndex: 3 }}>
                  {t("GHIM", "PINNED")}
                </span>
                <div className="relative w-full shrink-0 sm:w-[300px]" style={{ minHeight: 150, background: "linear-gradient(120deg,#F04E8C,#FF8A00)" }}>
                  <span className="absolute grid place-items-center text-white" style={{ right: 18, top: "50%", transform: "translateY(-50%)", width: 60, height: 60, borderRadius: 18, background: "rgba(255,255,255,.18)" }}>
                    <Svg d={IC.spark} size={30} />
                  </span>
                </div>
                <div className="flex flex-1 flex-col items-start gap-[7px] p-5 sm:p-6">
                  <p style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: ".13em", color: "#F04E8C" }}>{t("TRANG TRÍ DISCORD", "DISCORD DECOR")}</p>
                  <h3 style={{ fontSize: 21, fontWeight: 900, letterSpacing: "-.02em" }}>{t("Trang trí Discord", "Discord decor")}</h3>
                  <p style={{ fontSize: 13.5, color: "#3D3D42", lineHeight: 1.55, fontWeight: 500 }}>
                    {t("Trang trí avatar, hiệu ứng hồ sơ, nameplate và khung — xem trước trên hồ sơ mẫu trước khi mua.", "Avatar decorations, profile effects, nameplates and frames — preview them on a sample profile before buying.")}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    <span style={{ background: "#fff", border: "1px solid #F3D9DE", fontSize: 12.5, fontWeight: 700, padding: "6px 11px", borderRadius: 999 }}><b style={{ color: "#F04E8C" }}>{catalog.decor.collectionCount}</b> {t("bộ sưu tập", "collections")}</span>
                    <span style={{ background: "#fff", border: "1px solid #F3D9DE", fontSize: 12.5, fontWeight: 700, padding: "6px 11px", borderRadius: 999 }}><b style={{ color: "#F04E8C" }}>{catalog.decor.productCount}</b> {t("món", "items")}</span>
                  </div>
                  <div className="mt-auto flex flex-wrap gap-2.5 pt-2.5">
                    <button type="button" onClick={() => setView("decor")} className="text-white" style={{ background: CORAL, borderRadius: 999, padding: "12px 20px", fontSize: 14, fontWeight: 700 }}>
                      {t("Khám phá", "Explore")}
                    </button>
                    <button type="button" onClick={() => setView("tryon")} className="bg-white" style={{ borderRadius: 999, padding: "12px 20px", fontSize: 14, fontWeight: 700, border: `1px solid ${LINE}` }}>
                      {t("Thử trang trí", "Try decor on")}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {shownBoost.map((b) => (
              <article key={`boost-${b.id}`} className="flex flex-col overflow-hidden rounded-[20px] bg-white" style={{ border: `1px solid ${LINE}`, boxShadow: "0 1px 2px rgba(16,16,20,.04),0 6px 20px -6px rgba(16,16,20,.07)" }}>
                <Cover name={b.name} catName="Boost" />
                <div className="flex flex-1 flex-col p-3.5 sm:p-[18px]">
                  <p style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: ".13em", textTransform: "uppercase", color: "#1D6FF2" }}>Boost</p>
                  <h4 style={{ fontSize: 15, fontWeight: 800, lineHeight: 1.35, margin: "6px 0 8px", minHeight: 40 }}>{b.name}</h4>
                  <p style={{ fontSize: 12.5, color: MUTED, fontWeight: 500 }}>{b.boosts} boost · {b.months} {t("tháng", "month(s)")}</p>
                  <div className="mt-auto pt-3.5">
                    <b style={{ fontSize: 18, fontWeight: 900 }}>{vnd(b.priceVnd)}</b>
                    <div className="mt-3 flex gap-2">
                      <button type="button" onClick={() => { setBuyTarget({ type: "boost", pkg: b }); setPayView(null); }} className="flex-1 text-white" style={{ background: CORAL, borderRadius: 999, padding: "11px 8px", fontSize: 13.5, fontWeight: 700 }}>
                        {t("Mua ngay", "Buy now")}
                      </button>
                      <button type="button" aria-label={t("Thêm vào giỏ", "Add to cart")} onClick={() => cart.addItem({ kind: "boost", name: b.name, packageId: b.id, priceVnd: b.priceVnd })} className="grid place-items-center bg-white" style={{ width: 44, height: 44, borderRadius: 999, border: `1px solid ${LINE}`, color: "#EB5949" }}>
                        <Svg d={IC.plus} />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}

            {shownProducts.map((p) => {
              const v0 = p.variants.reduce((a, b) => (Number(a.priceVnd) <= Number(b.priceVnd) ? a : b), p.variants[0]);
              return (
                <article key={p.id} className="flex flex-col overflow-hidden rounded-[20px] bg-white" style={{ border: `1px solid ${LINE}`, boxShadow: "0 1px 2px rgba(16,16,20,.04),0 6px 20px -6px rgba(16,16,20,.07)" }}>
                  <Cover name={p.name} catName={p.categoryName} />
                  <div className="flex flex-1 flex-col p-3.5 sm:p-[18px]">
                    {p.categoryName && <p style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: ".13em", textTransform: "uppercase", color: MUTED }}>{p.categoryName}</p>}
                    <h4 style={{ fontSize: 15, fontWeight: 800, lineHeight: 1.35, margin: "6px 0 8px", minHeight: 40 }}>{p.name}</h4>
                    {p.variants.length > 1 && <p style={{ fontSize: 12.5, color: MUTED, fontWeight: 500 }}>{p.variants.length} {t("gói", "packages")}</p>}
                    <div className="mt-auto pt-3.5">
                      <b style={{ fontSize: 18, fontWeight: 900 }}>{p.variants.length > 1 ? `${t("từ", "from")} ` : ""}{vnd(v0.priceVnd)}</b>
                      <div className="mt-3 flex gap-2">
                        <button type="button" onClick={() => { setBuyTarget({ type: "catalog", product: p }); setPayView(null); }} className="flex-1 text-white" style={{ background: CORAL, borderRadius: 999, padding: "11px 8px", fontSize: 13.5, fontWeight: 700 }}>
                          {t("Mua ngay", "Buy now")}
                        </button>
                        <button type="button" aria-label={t("Thêm vào giỏ", "Add to cart")} onClick={() => cart.addItem({ kind: "catalog", name: `${p.name} · ${v0.name}`, variantId: v0.id, priceVnd: Number(v0.priceVnd) || 0 })} className="grid place-items-center bg-white" style={{ width: 44, height: 44, borderRadius: 999, border: `1px solid ${LINE}`, color: "#EB5949" }}>
                          <Svg d={IC.plus} />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}

            {shownProducts.length === 0 && shownBoost.length === 0 && !(pill === "all" && showDecorPin) && (
              <p className="col-span-full py-10 text-center" style={{ color: MUTED, fontWeight: 600, fontSize: 15 }}>
                {t("Không tìm thấy sản phẩm nào khớp — thử từ khoá khác nhé.", "No products match — try another keyword.")}
              </p>
            )}
          </div>
          <span className="hidden">{decorBack}</span>
        </>
      )}
    </div>
  );
}

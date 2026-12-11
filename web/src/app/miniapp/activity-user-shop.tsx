"use client";

import { useEffect, useRef, useState } from "react";
import { MINIAPP_CARD } from "./activity-app";

/**
 * Mục MUA HÀNG — CHỈ tồn tại ở /user BẢN WEB (panel khách chỉ
 * render mục này khi door="web"; API shop còn chặn fail-closed
 * theo via="web" phía server). Tín lệnh 2026-12-01: trên web,
 * khách MUA TRỰC TIẾP + THANH TOÁN TRỰC TIẾP TỪNG ĐƠN qua cổng
 * duy nhất của bot (SePay chuyển khoản / Boltcoin USDT) — KHÔNG
 * ví, KHÔNG số dư. Đơn tạo ra là đơn THẬT trong hệ đơn của bot
 * (DB puni_store) nên hiện ở tab Đơn hàng + mọi bề mặt bot/
 * staff/admin; bot giao hàng khi cổng xác nhận tiền như đơn bot
 * tạo. Trong Mini App/bot, mua hàng chỉ qua mở ticket — mục này
 * không xuất hiện ở đó.
 */

type Api = (path: string, opts?: RequestInit) => Promise<any>;

const BRAND = "rgb(56,102,204)";
const INK = "#16233B";
const MUTED = "#8A97AC";

const vnd = (s: string | number) => `${new Intl.NumberFormat("vi-VN").format(Math.round(Number(s) || 0))}đ`;

type Variant = { id: string; productId: string; name: string; priceVnd: string; stockAvailable: number; /** Hết hàng do SERVER tính theo luật từng kiểu giao (lib/shop-catalog): hàng GIAO THỦ CÔNG không hết chỉ vì kho item trống. */ soldOut?: boolean; /** Trần số lượng theo kho từ server (null = không trần theo kho). */ stockCap?: number | null };

/** Gói còn đặt được không: ưu tiên cờ soldOut server; dữ kiện
 *  thiếu cờ mới lùi về stockAvailable như luật cũ. */
const vOut = (v: Variant | null | undefined): boolean =>
  !v ? true : (typeof v.soldOut === "boolean" ? v.soldOut : v.stockAvailable <= 0);
/** Trần số lượng thật của gói: stockCap server cấp; gói
 *  không trần theo kho (vd giao tay không theo dõi số lượng)
 *  -> vô hạn ở client, server vẫn chốt trần chung 10. */
const vCap = (v: Variant): number =>
  typeof v.stockCap === "number" ? v.stockCap : (typeof v.soldOut === "boolean" ? Number.POSITIVE_INFINITY : v.stockAvailable);
type Product = { id: string; name: string; description: string | null; categoryName: string | null; variants: Variant[] };
type Catalog = {
  products: Product[];
  pay: { sepayReady: boolean; boltcoinReady: boolean; paymegateReady?: boolean; boltcoinNetworks: string[]; sessionMinutes: number };
};
type PayInfo = {
  orderCode: string; status: string; payMethod: string | null;
  totalVnd: string; discountVnd: string; payableVnd: string; expiresAt: string | null;
  sepay: { bankCode: string; bankAccount: string; bankHolder: string; content: string; qrUrl: string | null } | null;
  boltcoin: { checkoutUrl: string | null; paymentAddress: string | null; cryptoAmount: string | null; network: string | null; qrPayload: string | null } | null;
  paymegate: { checkoutUrl: string | null; currency: string; amount: string } | null;
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-[0.4px]" style={{ color: MUTED }}>{label}</p>
      <div className="mt-0.5 text-sm font-semibold" style={{ color: INK }}>{children}</div>
    </div>
  );
}

export default function WebShopView({ api }: { api: Api }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [productId, setProductId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [qty, setQty] = useState(1);
  const [coupon, setCoupon] = useState("");
  const [method, setMethod] = useState<"SEPAY" | "BOLTCOIN" | "PAYMEGATE">("SEPAY");
  const [network, setNetwork] = useState("");
  const [buying, setBuying] = useState(false);
  const [buyErr, setBuyErr] = useState("");
  const [pay, setPay] = useState<PayInfo | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let alive = true;
    api("/api/activity/user/shop/catalog")
      .then((d: any) => {
        if (!alive) return;
        setCatalog(d);
        const first = (d.products || [])[0];
        if (first) {
          setProductId(first.id);
          setVariantId(first.variants[0]?.id || "");
        }
        if (!d.pay.sepayReady && d.pay.boltcoinReady) setMethod("BOLTCOIN");
        else if (!d.pay.sepayReady && !d.pay.boltcoinReady && d.pay.paymegateReady) setMethod("PAYMEGATE");
        if (d.pay.boltcoinNetworks?.length) setNetwork(d.pay.boltcoinNetworks[0]);
      })
      .catch((e: any) => { if (alive) setLoadErr(String(e?.message || "Không tải được danh sách sản phẩm.")); });
    return () => { alive = false; };
  }, [api]);

  // Hỏi lại trạng thái đơn đang chờ thanh toán mỗi 5 giây.
  useEffect(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    if (!pay || pay.status !== "AWAITING_PAYMENT") return;
    pollRef.current = setInterval(() => {
      api(`/api/activity/user/shop/pay-info?code=${encodeURIComponent(pay.orderCode)}`)
        .then((d: any) => { if (d?.orderCode) setPay((cur) => (cur && cur.orderCode === d.orderCode ? { ...cur, ...d } : cur)); })
        .catch(() => { /* mạng chập chờn — vòng sau hỏi tiếp */ });
    }, 5000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [api, pay?.orderCode, pay?.status]);

  const product = catalog?.products.find((p) => p.id === productId) || null;
  const variant = product?.variants.find((v) => v.id === variantId) || null;
  const total = variant ? Number(variant.priceVnd) * qty : 0;
  // Shop chỉ "tạm đóng" khi MỌI cổng đều chưa sẵn sàng — gồm cả
  // PayMeGate (cổng thẻ/crypto của web) trong phép tính này.
  const noGateway = catalog && !catalog.pay.sepayReady && !catalog.pay.boltcoinReady && !catalog.pay.paymegateReady;

  async function buy() {
    if (!variant || buying) return;
    setBuying(true);
    setBuyErr("");
    try {
      const d: any = await api("/api/activity/user/shop/buy", {
        method: "POST",
        body: JSON.stringify({
          variantId: variant.id,
          quantity: qty,
          couponCode: coupon.trim() || undefined,
          payMethod: method,
          network: method === "BOLTCOIN" ? network || undefined : undefined,
        }),
      });
      setPay(d.order as PayInfo);
    } catch (e: any) {
      setBuyErr(String(e?.message || "Chưa tạo được đơn — thử lại sau ít phút nhé."));
    } finally {
      setBuying(false);
    }
  }

  if (loadErr) {
    return (
      <section className={`${MINIAPP_CARD} p-5`}>
        <p className="text-sm font-bold text-rose-600">Chưa tải được mục mua hàng</p>
        <p className="mt-1 text-[13px] leading-5 text-slate-500">{loadErr}</p>
      </section>
    );
  }
  if (!catalog) {
    return (
      <section className={`${MINIAPP_CARD} p-5`}>
        <div className="flex items-center gap-3">
          <span className="inline-block h-5 w-5 animate-spin rounded-full border-[3px] border-slate-200" style={{ borderTopColor: BRAND }} />
          <p className="text-sm font-semibold text-slate-600">Đang tải sản phẩm…</p>
        </div>
      </section>
    );
  }

  // Màn hình thanh toán của đơn vừa tạo / đang chờ.
  if (pay) {
    const paid = pay.status === "PAID" || pay.status === "DELIVERED" || pay.status === "COMPLETED";
    return (
      <section className="space-y-4">
        <section className={`${MINIAPP_CARD} p-5`}>
          <p className="text-sm font-bold" style={{ color: INK }}>Đơn {pay.orderCode}</p>
          {paid ? (
            <p className="mt-2 text-[13px] leading-5 text-emerald-600 font-semibold">
              Đã nhận thanh toán — {pay.status === "PAID" ? "nhân viên sẽ giao hàng cho bạn ngay. Theo dõi ở tab Đơn hàng nhé." : "đơn đã hoàn tất. Xem chi tiết ở tab Đơn hàng nhé."}
            </p>
          ) : pay.status !== "AWAITING_PAYMENT" ? (
            <p className="mt-2 text-[13px] leading-5 text-rose-600 font-semibold">Đơn đang ở trạng thái {pay.status} — xem chi tiết ở tab Đơn hàng.</p>
          ) : (
            <>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Field label="Tổng tiền">{vnd(pay.totalVnd)}</Field>
                {Number(pay.discountVnd) > 0 && <Field label="Giảm giá">−{vnd(pay.discountVnd)}</Field>}
                <Field label="Số phải trả">{vnd(pay.payableVnd)}</Field>
                {pay.expiresAt && <Field label="Hạn thanh toán">{new Date(pay.expiresAt).toLocaleString("vi-VN", { hour12: false, timeZone: "Asia/Ho_Chi_Minh" })}</Field>}
              </div>
              {pay.sepay && (
                <div className="mt-4 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Ngân hàng">{pay.sepay.bankCode}</Field>
                    <Field label="Số tài khoản">{pay.sepay.bankAccount}</Field>
                    {pay.sepay.bankHolder && <Field label="Chủ tài khoản">{pay.sepay.bankHolder}</Field>}
                    <Field label="Nội dung chuyển khoản">{pay.sepay.content}</Field>
                  </div>
                  {pay.sepay.qrUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={pay.sepay.qrUrl} alt="QR thanh toán" className="mx-auto w-52 rounded-xl ring-1 ring-[#E7ECF3]" />
                  )}
                  <p className="text-[12px] leading-5 text-slate-500">Chuyển ĐÚNG số tiền và nội dung ở trên — hệ thống xác nhận tiền tự động, trang này tự cập nhật khi tiền về.</p>
                </div>
              )}
              {pay.boltcoin && (
                <div className="mt-4 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Số USDT phải chuyển">{pay.boltcoin.cryptoAmount ? `${pay.boltcoin.cryptoAmount} USDT` : "—"}</Field>
                    <Field label="Mạng">{pay.boltcoin.network || "—"}</Field>
                  </div>
                  {pay.boltcoin.paymentAddress && <Field label="Địa chỉ ví">{pay.boltcoin.paymentAddress}</Field>}
                  {pay.boltcoin.checkoutUrl && (
                    <a href={pay.boltcoin.checkoutUrl} target="_blank" rel="noreferrer" className="inline-block rounded-xl px-4 py-2.5 text-sm font-bold text-white" style={{ background: BRAND, color: "#fff" }}>
                      Mở trang thanh toán USDT
                    </a>
                  )}
                  <p className="text-[12px] leading-5 text-slate-500">Chuyển ĐÚNG số USDT trên đúng mạng — hệ thống xác nhận tự động khi cổng báo tiền về.</p>
                </div>
              )}
              {pay.paymegate && (
                <div className="mt-4 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Số tiền">{pay.paymegate.amount} {pay.paymegate.currency}</Field>
                    <Field label="Tiền tệ">{pay.paymegate.currency}</Field>
                  </div>
                  {pay.paymegate.checkoutUrl && (
                    <a href={pay.paymegate.checkoutUrl} target="_blank" rel="noreferrer" className="inline-block rounded-xl px-4 py-2.5 text-sm font-bold text-white" style={{ background: BRAND, color: "#fff" }}>
                      Thanh toán bằng thẻ / crypto
                    </a>
                  )}
                  <p className="text-[12px] leading-5 text-slate-500">Trả trên trang thanh toán bảo mật bằng đúng số tiền ở trên — hệ thống xác nhận tự động khi tiền về.</p>
                </div>
              )}
            </>
          )}
          <button
            onClick={() => setPay(null)}
            className="mt-5 rounded-xl px-4 py-2.5 text-sm font-bold ring-1 ring-[#E7ECF3]"
            style={{ color: BRAND }}
          >
            Mua thêm đơn khác
          </button>
        </section>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <section className={`${MINIAPP_CARD} p-5`}>
        <p className="text-sm font-bold" style={{ color: INK }}>Mua hàng trực tiếp</p>
        <p className="mt-1 text-[13px] leading-5 text-slate-500">
          Chọn sản phẩm, thanh toán trực tiếp cho đơn này qua cổng của shop — nhân viên giao hàng ngay khi tiền được xác nhận. Đơn hiện ở tab Đơn hàng sau khi tạo.
        </p>

        {noGateway && (
          <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-700">Cổng thanh toán đang tạm đóng — quay lại sau ít phút nhé.</p>
        )}

        <div className="mt-4 space-y-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.4px]" style={{ color: MUTED }}>Sản phẩm</p>
            <div className="mt-2 space-y-2">
              {catalog.products.map((p) => (
                <button
                  key={p.id}
                  onClick={() => { setProductId(p.id); setVariantId(p.variants[0]?.id || ""); }}
                  className="block w-full rounded-xl px-3 py-2.5 text-left ring-1"
                  style={{ background: p.id === productId ? "#E4ECFC" : "#fff", ["--tw-ring-color" as string]: p.id === productId ? BRAND : "#E7ECF3" }}
                >
                  <span className="text-sm font-bold" style={{ color: INK }}>{p.name}</span>
                  {p.categoryName && <span className="ml-2 text-[11px] font-semibold" style={{ color: MUTED }}>{p.categoryName}</span>}
                </button>
              ))}
              {catalog.products.length === 0 && <p className="text-[13px] text-slate-500">Chưa có sản phẩm nào đang bán.</p>}
            </div>
          </div>

          {product && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.4px]" style={{ color: MUTED }}>Gói</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {product.variants.map((v) => (
                  <button
                    key={v.id}
                    disabled={vOut(v)}
                    onClick={() => setVariantId(v.id)}
                    className="rounded-full px-3 py-2 text-[13px] font-bold ring-1 disabled:opacity-40"
                    style={{ background: v.id === variantId ? BRAND : "#fff", color: v.id === variantId ? "#fff" : INK, ["--tw-ring-color" as string]: v.id === variantId ? BRAND : "#E7ECF3" }}
                  >
                    {v.name} · {vnd(v.priceVnd)}{vOut(v) ? " · Hết hàng" : ""}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-end gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.4px]" style={{ color: MUTED }}>Số lượng</p>
              <div className="mt-2 flex items-center gap-2">
                <button onClick={() => setQty((q) => Math.max(1, q - 1))} className="h-9 w-9 rounded-lg ring-1 ring-[#E7ECF3] text-base font-bold" style={{ color: BRAND }}>−</button>
                <span className="w-8 text-center text-sm font-bold" style={{ color: INK }}>{qty}</span>
                <button onClick={() => setQty((q) => Math.min(10, q + 1))} className="h-9 w-9 rounded-lg ring-1 ring-[#E7ECF3] text-base font-bold" style={{ color: BRAND }}>+</button>
              </div>
            </div>
            <div className="flex-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.4px]" style={{ color: MUTED }}>Mã giảm giá (nếu có)</p>
              <input
                value={coupon}
                onChange={(e) => setCoupon(e.target.value)}
                placeholder="Nhập mã"
                className="mt-2 w-full rounded-lg px-3 py-2 text-sm ring-1 ring-[#E7ECF3] outline-none"
              />
            </div>
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.4px]" style={{ color: MUTED }}>Thanh toán qua</p>
            <div className="mt-2 flex gap-2">
              <button
                disabled={!catalog.pay.sepayReady}
                onClick={() => setMethod("SEPAY")}
                className="flex-1 rounded-xl px-3 py-2.5 text-sm font-bold ring-1 disabled:opacity-40"
                style={{ background: method === "SEPAY" ? BRAND : "#fff", color: method === "SEPAY" ? "#fff" : INK, ["--tw-ring-color" as string]: method === "SEPAY" ? BRAND : "#E7ECF3" }}
              >
                QR thanh toán
              </button>
              <button
                disabled={!catalog.pay.boltcoinReady}
                onClick={() => setMethod("BOLTCOIN")}
                className="flex-1 rounded-xl px-3 py-2.5 text-sm font-bold ring-1 disabled:opacity-40"
                style={{ background: method === "BOLTCOIN" ? BRAND : "#fff", color: method === "BOLTCOIN" ? "#fff" : INK, ["--tw-ring-color" as string]: method === "BOLTCOIN" ? BRAND : "#E7ECF3" }}
              >
                Crypto (USDT)
              </button>
              {catalog.pay.paymegateReady && (
                <button
                  onClick={() => setMethod("PAYMEGATE")}
                  className="flex-1 rounded-xl px-3 py-2.5 text-sm font-bold ring-1"
                  style={{ background: method === "PAYMEGATE" ? BRAND : "#fff", color: method === "PAYMEGATE" ? "#fff" : INK, ["--tw-ring-color" as string]: method === "PAYMEGATE" ? BRAND : "#E7ECF3" }}
                >
                  Thẻ quốc tế (Visa / Mastercard)
                </button>
              )}
            </div>
            {method === "BOLTCOIN" && catalog.pay.boltcoinNetworks.length > 1 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {catalog.pay.boltcoinNetworks.map((n) => (
                  <button
                    key={n}
                    onClick={() => setNetwork(n)}
                    className="rounded-full px-3 py-1.5 text-[12px] font-bold ring-1"
                    style={{ background: n === network ? "#E4ECFC" : "#fff", color: n === network ? BRAND : INK, ["--tw-ring-color" as string]: n === network ? BRAND : "#E7ECF3" }}
                  >
                    {n}
                  </button>
                ))}
              </div>
            )}
          </div>

          {buyErr && <p className="rounded-xl bg-rose-50 px-3 py-2 text-[13px] font-semibold text-rose-600">{buyErr}</p>}

          <button
            onClick={buy}
            disabled={!variant || buying || !!noGateway || vOut(variant) || vCap(variant) < qty}
            className="w-full rounded-xl px-4 py-3 text-sm font-bold text-white disabled:opacity-40"
            style={{ background: BRAND }}
          >
            {buying ? "Đang tạo đơn…" : `Tạo đơn · ${vnd(total)}`}
          </button>
          {variant && Number.isFinite(vCap(variant)) && vCap(variant) < qty && vCap(variant) > 0 && (
            <p className="text-[12px] font-semibold text-amber-600">Kho chỉ còn {vCap(variant)} — giảm số lượng để mua.</p>
          )}
        </div>
      </section>
    </section>
  );
}

"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { PayMark } from "@/components/payment-marks";
import { FilterPanel, useCatalogMotion } from "../pub/filter-panel";
import { cartFeedback } from "../pub/cart-feedback";
import { useCart } from "../w/cart-store";
import { PubCover, IGrid, ICrown, IDiscord } from "../pub/icons";
import type { PubCoverKind } from "../pub/types";
import { DecorCoverPreview } from "../pub/decor-preview";
import { PUB_DICT, pubLocale, type Lang } from "../pub/i18n";
import { formatConverted, formatMoney, type CurrencyCode } from "@/lib/money";
import { CustomFieldInput, CustomFieldLabel } from "@/components/custom-field-input";
import type { CustomFieldDef } from "@/lib/custom-fields";
import { toast } from "@/components/toast";
import { BOOST_PATH, DECOR_LIST_PATH, productPath, decorItemPath, decorCollectionPath } from "@/lib/puni-urls";
import { FeedbackBlock } from "./activity-user";
/* Mảnh panel mua DÙNG CHUNG với trang Premium web (đồng bộ
 * 2026-12-04): dòng đã chọn, lưới chọn gói, thanh số lượng,
 * đầu hàng mã giảm, hàng đã-áp-mã, hộp tạm tính, hàng tin
 * cậy sống ở pub/panel-bits — sửa một chỗ, mọi trang chi
 * tiết công khai đổi theo, không trôi lệch giữa các họ. */
import { KkCouponAppliedRow, KkCouponHeader, KkPlanCell, KkPlanGrid, KkQtyBar, KkSelectedRow, KkSummaryBox, KkTrustRow, KK_BTN_BG, KK_BLUE_BRIGHT } from "../pub/panel-bits";

/**
 * SHOP v10 cho /user BẢN WEB (mockup puni-design-v10): nền trắng,
 * xanh ngọc #0CA691→#0B8BD4, sao vàng #F5A301. CHỈ render qua
 * webChrome.shopNode ở cửa web — Mini App Discord không dùng.
 *
 * Dữ liệu THẬT từ /api/activity/user/shop/catalog + decor +
 * tryon. Catalog KHÔNG có rating/sold/giá-cũ cho từng gói nên thẻ
 * KHÔNG hiện hàng sao/lượt mua và KHÔNG hiện giá cũ (không bịa số).
 */

type Api = (path: string, opts?: RequestInit) => Promise<any>;

const CORAL = "linear-gradient(135deg,#0CA691,#0B8BD4)";
/* Nút chính web khách: gradient xanh tươi KK_BTN_BG từ
 * pub/panel-bits (Tín chê xanh phẳng âm u 2026-12-04 19:32);
 * Mini App giữ CORAL. */
/* Token redesign A (2026-12-03): ink #131A22, chữ phụ #5B6B7A,
 * viền #E7EDF2 — áp cho toàn bộ bề mặt shop/chi tiết/checkout
 * trong file này qua 3 hằng dùng chung. */
const INK = "#131A22";
const MUTED = "#5B6B7A";
const LINE = "#E7EDF2";
const GOLD = "#F5A301";
/* Đa tiền tệ: giá gốc luôn VNĐ; vnd() QUY ĐỔI theo tiền tệ khách
 * đã chọn (cookie, catalog API trả kèm snapshot tỉ giá vào
 * FXSTATE). vndExact() giữ VNĐ nguyên — CHỈ dùng cho số tiền
 * khách phải chuyển khoản ĐÚNG (SePay), không được quy đổi. */
let FXSTATE: { currency: CurrencyCode; rates: Record<string, number> | null; lang: Lang } = { currency: "VND", rates: null, lang: "vi" };
const vnd = (s: string | number) => formatMoney(Math.round(Number(s) || 0), FXSTATE.currency, FXSTATE.rates, pubLocale(FXSTATE.lang));
const vndExact = (s: string | number) => `${new Intl.NumberFormat("vi-VN").format(Math.round(Number(s) || 0))}đ`;
const fmtNum = (n: number) => new Intl.NumberFormat("vi-VN").format(n);

/** Chữ tắt kiểu Discord cho server không có icon (mirror
 *  guildInitials ở lib/discord-invite — bản rút gọn phía client
 *  cho thẻ review server trong form mua Boost). */
function guildInitials(name: string): string {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  return words.slice(0, 4).map((w) => w[0]).join("").toUpperCase();
}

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
  minus: "M5 12h14",
  check: "M4.5 12.5l5 5 10-11",
  bolt: "M13.5 3.5L6 13.6h4.6l-1.2 6.9L17 10.4h-4.6z",
  /* Tia sét Lucide "zap" — icon RIÊNG của nút Đặt hàng ngay
   * (Tín lệnh 2026-12-04 21:17), khác hẳn icon giỏ ở nút
   * vuông thêm giỏ bên cạnh. */
  zap: "M13 2 3 14h7l-1 8 10-12h-7l1-8z",
  layers: "M12 3l9 5-9 5-9-5 9-5ZM4.6 12.4L12 16.5l7.4-4.1M4.6 16.4L12 20.5l7.4-4.1",
  crown: "M5 9.5L9.5 14 12 6.5 14.5 14 19 9.5 17.8 17H6.2z",
  play: "M8.5 5.8v12.4c0 .9 1 1.5 1.8 1L19 13a1.15 1.15 0 0 0 0-2L10.3 4.8c-.8-.5-1.8.1-1.8 1z",
  box: "M4 7.5L12 3l8 4.5v9L12 21l-8-4.5zM4 7.5L12 12l8-4.5M12 12v9",
  back: "M15 18l-6-6 6-6",
  arrowR: "M5 12h14M13 6l6 6-6 6",
  sort: "M4 6h16M7 12h10M10 18h4",
  chevD: "M6 9l6 6 6-6",
  copy: "M9 9h11v11H9zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  x: "M6 6l12 12M18 6L6 18",
  pin: "M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  cart: "M6 8h15l-1.7 8.5a2 2 0 0 1-2 1.5H9.4a2 2 0 0 1-2-1.6L5 4H3M10 21h.01M17.5 21h.01",
  cartPlus: "M6 8h15l-1.7 8.5a2 2 0 0 1-2 1.5H9.4a2 2 0 0 1-2-1.6L5 4H3M10 21h.01M17.5 21h.01M12.5 9.5v5M10 12h5",
  ticket: "M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2.5 2.5 0 0 0 0 5v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2.5 2.5 0 0 0 0-5ZM13 5v2M13 11v2M13 17v2",
  card: "M3 6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11ZM3 10h18",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2",
  pushpin: "M16 9V4h1c.55 0 1-.45 1-1V2H6v1c0 .55.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1.03 1 1.03-1v-7H19v-2c-1.66 0-3-1.34-3-3z",
  spark: "M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z",
};

/* ---------- Kiểu dữ liệu ---------- */

type Variant = { id: string; productId: string; name: string; priceVnd: string; stockAvailable: number; /** Hết hàng ĐÃ TÍNH Ở SERVER theo luật từng kiểu giao (lib/shop-catalog) — đọc cờ này, KHÔNG tự suy từ stockAvailable. */ soldOut?: boolean; /** Trần số lượng theo kho (null = không trần theo kho). */ stockCap?: number | null; customFields?: CustomFieldDef[] };

/** Gói catalog còn đặt được không — đọc ĐÚNG MỘT chỗ: ưu tiên
 *  cờ soldOut server đã tính theo kiểu giao (giao tay/API
 *  không hết chỉ vì kho item trống); payload cũ thiếu cờ thì
 *  lùi về stockAvailable <= 0 như luật cũ. */
export function variantOut(v: { soldOut?: boolean; stockAvailable?: number } | null | undefined): boolean {
  if (!v) return false;
  if (typeof v.soldOut === "boolean") return v.soldOut;
  return typeof v.stockAvailable === "number" && v.stockAvailable <= 0;
}
export type Product = { id: string; name: string; slug?: string; description: string | null; categoryId?: string | null; categoryName: string | null; /** Kiểu giao THẬT server tính từ fulfillment (API catalog trả) — pill giao hàng đọc cờ này; mirror bot không mang thì undefined = tự động như cũ. */ delivery?: "manual" | "auto"; variants: Variant[]; /** Loại bìa vẽ PubCover của sản phẩm (trang chi tiết truyền vào để hàng chọn gói có thumb; thiếu thì panel dùng "premium"). */ cover?: PubCoverKind; /** Ảnh bìa THẬT của sản phẩm từ catalog hợp nhất (images[0]/imageUrl) — có thì MỌI thẻ lưới + hero + liên quan dùng ảnh này như trang chi tiết, null mới vẽ bìa (đồng bộ ảnh mọi trang, Tín lệnh 2026-12-05). */ imageUrl?: string | null };
type Category = { id: string; name: string; slug?: string };
export type BoostPkg = { id: number; name: string; boosts: number; months: number; priceVnd: number; outOfStock?: boolean; stockState?: StockState };
/** BA TRẠNG THÁI BÁN hiển thị phía khách (Tín lệnh 2026-12-03
 *  20:30): còn hàng / hết hàng / tạm ngưng — nguồn phân loại ở
 *  lib boost-stock (Boost) và tồn kho StockItem (catalog). */
export type StockState = "in" | "out" | "paused";
export type PayCfg = { sepayReady: boolean; boltcoinReady: boolean; paymegateReady?: boolean; boltcoinNetworks: string[]; sessionMinutes: number };
type Catalog = { products: Product[]; categories: Category[]; boostPackages: BoostPkg[]; decor: { collectionCount: number; productCount: number; minPrice?: number | null; maxPrice?: number | null; allOutOfStock?: boolean }; pay: PayCfg; supportEmail?: string; inviteUrl?: string; fx?: { currency: CurrencyCode; lang: Lang; rates: Record<string, number> | null }; /** Thống kê THẬT cho thân thẻ công khai (sao TB + đã bán) — chỉ API catalog web trả; Mini App không có thì thẻ giữ thân cũ. */ stats?: { products: Record<string, { avg: number | null; rated: number; sold: number }>; boost: { avg: number | null; rated: number; sold: number }; decor: { avg: number | null; rated: number; sold: number } } | null };

type SepayView = { bankCode?: string; bankName?: string; bankAccount?: string; accountNumber?: string; bankHolder?: string; holder?: string; content: string; qrUrl?: string | null; qr?: string | null; vndAmount?: number | string };
type BntView = { checkoutUrl: string | null; paymentAddress: string | null; cryptoAmount: string | null; network: string | null; qrPayload?: string | null };
/** Cổng đang sẵn sàng để khách CHỌN Ở MÀN THANH TOÁN (luồng
 *  mới: form mua không chọn cổng — server trả kèm trong pay
 *  info; decor có đủ 3 cổng từ 2026-12-03). */
type PayMethods = { sepay: boolean; boltcoin: boolean; paymegate: boolean; networks: string[] };

/** Panel thanh toán đã chuẩn hoá cho cả 3 loại đơn. */
type PayView = {
  code: string;
  status: string;
  payableText?: string;
  /** Cổng đơn đang chọn; null = chưa chọn cổng nào (đơn tạo ở
   *  luồng mới) — panel hiện danh sách cổng để khách chọn. */
  payMethod: string | null;
  methods: PayMethods | null;
  sepay: SepayView | null;
  boltcoin: BntView | null;
  paymegate: { checkoutUrl: string | null; currency: string; amount: string } | null;
  kind: "catalog" | "boost" | "decor";
  /** Hạn chờ thanh toán (ISO) từ pay-info — TRANG CHECKOUT
   *  đếm ngược theo mốc này; hết mốc mà đơn vẫn AWAITING thì
   *  checkout khoá (server cũng chặn chọn cổng: ORDER_EXPIRED). */
  expiresAt?: string | null;
};

function payViewFromOrder(order: any, kind: PayView["kind"]): PayView {
  if (kind === "decor") {
    const pd = order?.payData || {};
    // Phiên PayMeGate cũng có checkoutUrl — phải nhận diện
    // bằng dấu provider TRƯỚC khi suy Boltcoin theo checkoutUrl.
    const isPmg = pd.provider === "paymegate";
    const isBnt = !isPmg && !!(pd.paymentAddress || pd.checkoutUrl || pd.cryptoAmount);
    return {
      code: String(order?.code || order?.orderCode || ""),
      status: String(order?.status || "AWAITING_PAYMENT"),
      payableText: order?.total != null ? vnd(order.total) : undefined,
      // method server báo là nguồn sự thật; thiếu thì suy từ
      // payData (phiên SePay có content/qr, Boltcoin có địa chỉ).
      payMethod: order?.method ?? (isPmg ? "PAYMEGATE" : isBnt ? "BOLTCOIN" : (pd.content || pd.qr) ? "SEPAY" : null),
      methods: order?.methods ?? null,
      sepay: !isBnt && !isPmg && (pd.content || pd.qr) ? { bankName: pd.bankName, accountNumber: pd.accountNumber, holder: pd.holder, content: pd.content, qr: pd.qr, vndAmount: pd.vndAmount } : null,
      boltcoin: isBnt ? { checkoutUrl: pd.checkoutUrl || null, paymentAddress: pd.paymentAddress || null, cryptoAmount: pd.cryptoAmount != null ? String(pd.cryptoAmount) : null, network: pd.network || null, qrPayload: pd.checkoutUrl || pd.paymentAddress || null } : null,
      paymegate: isPmg ? { checkoutUrl: pd.checkoutUrl || null, currency: String(pd.currency || "VND"), amount: String(pd.amount || "") } : null,
      kind,
      expiresAt: order?.expiresAt ?? null,
    };
  }
  return {
    code: String(order?.orderCode || order?.code || ""),
    status: String(order?.status || "AWAITING_PAYMENT"),
    // Ưu tiên SNAPSHOT quy đổi đã lưu lúc tạo đơn (đúng tỉ giá
    // thời điểm mua) hơn tỉ giá sống trong FXSTATE.
    payableText: order?.display?.amount != null
      ? formatConverted(Number(order.display.amount), String(order.display.currency || "VND"), pubLocale(FXSTATE.lang))
      : order?.payableVnd != null ? vnd(order.payableVnd) : undefined,
    payMethod: order?.payMethod ?? null,
    methods: order?.methods ?? null,
    sepay: order?.sepay || null,
    boltcoin: order?.boltcoin || null,
    paymegate: order?.paymegate || null,
    kind,
    expiresAt: order?.expiresAt ?? null,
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

/** Minh hoạ mã QR cho hàng chọn "QR ngân hàng" — hình VẼ
 *  minh hoạ của nút chọn (3 ô finder + lưới module theo khuôn
 *  QR thật), KHÔNG phải mã thanh toán: mã QR thật chỉ hiện ở
 *  block SePay sau khi khách đã chọn phương thức này. */
const QR_MODULES = [
  "111111101011001111111",
  "100000100101101000001",
  "101110101101001011101",
  "101110100010101011101",
  "101110100111001011101",
  "100000101001001000001",
  "111111101010101111111",
  "000000000110100000000",
  "010110101101011010011",
  "110101010110101101010",
  "001011101011010110101",
  "101100011010110101100",
  "011010100101101011010",
  "000000001011010110101",
  "111111101011010110101",
  "100000110101101011010",
  "101110101101011010110",
  "101110110011010110101",
  "101110101010110101101",
  "100000110101101011010",
  "111111101011010110101",
];

function QrGlyph({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 25 25" aria-hidden="true" style={{ display: "block" }}>
      <rect x="0.5" y="0.5" width="24" height="24" rx="4.5" fill="#FFFFFF" stroke="#E3E7EE" />
      <g fill="#101418" transform="translate(2 2)">
        {QR_MODULES.map((row, r) => row.split("").map((c, i) => (c === "1" ? <rect key={`${r}-${i}`} x={i} y={r} width="1.04" height="1.04" /> : null)))}
      </g>
    </svg>
  );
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

  /* CHỌN CỔNG Ở MÀN THANH TOÁN (luồng mới): đơn chưa có cổng
   * (payMethod null) -> hiện danh sách cổng ngay; đã có cổng ->
   * nút "Đổi cổng thanh toán" mở lại danh sách (chỉ khi đơn còn
   * AWAITING_PAYMENT). Chọn cổng nào gọi route pay-method khởi
   * tạo artefacts của cổng đó rồi thay toàn bộ panel theo
   * response (server là nguồn sự thật của block thanh toán). */
  const [chooseOpen, setChooseOpen] = useState(false);
  const [selBusy, setSelBusy] = useState("");
  const [selErr, setSelErr] = useState("");
  const [bntNet, setBntNet] = useState("");
  useEffect(() => { setCur(pay); }, [pay]);
  // Chip mạng bám theo MẠNG THẬT của artefacts đang hiện (server
  // là nguồn sự thật) — không để chip mặc định ở mạng đầu danh
  // sách trong khi địa chỉ/QR là của mạng khác.
  useEffect(() => { if (cur.boltcoin?.network) setBntNet(cur.boltcoin.network); }, [cur.boltcoin?.network]);
  useEffect(() => { if (cur.payMethod) setChooseOpen(false); }, [cur.payMethod]);
  const showChooser = cur.status === "AWAITING_PAYMENT" && (!cur.payMethod || chooseOpen);

  async function chooseMethod(m: string, netOverride?: string) {
    if (selBusy) return;
    setSelBusy(m); setSelErr("");
    try {
      const d = await api("/api/activity/user/shop/pay-method", {
        method: "POST",
        body: JSON.stringify({
          code: cur.code, kind: cur.kind, method: m,
          // Mạng: ưu tiên mạng khách VỪA bấm (netOverride) ->
          // chip đang chọn -> mạng của artefacts đang hiện.
          // Chỉ đổi state hiển thị mà không gửi mạng là gốc lỗi
          // "chọn mạng nào cũng hiện vậy" ở phía UI.
          network: m === "BOLTCOIN" ? (netOverride || bntNet || cur.boltcoin?.network || cur.methods?.networks?.[0] || undefined) : undefined,
        }),
      });
      const next = cur.kind === "decor"
        ? payViewFromOrder({ code: d.orderCode, status: d.status, total: d.total, payData: d.payData, method: d.method, methods: d.methods }, "decor")
        : payViewFromOrder(d, cur.kind);
      if (next.code) setCur((prev) => ({ ...next, payableText: next.payableText ?? prev.payableText }));
      setChooseOpen(false);
    } catch (e: any) {
      setSelErr(String(e?.data?.message || e?.message || t("Chưa chọn được phương thức — thử lại sau ít phút nhé.", "Could not select a payment method — try again shortly.")));
    } finally { setSelBusy(""); }
  }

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
          const next = c.kind === "decor" ? payViewFromOrder({ code: d.orderCode, status: d.status, total: d.total, payData: d.payData, method: d.method, methods: d.methods }, "decor") : payViewFromOrder(d, c.kind);
          if (!next.code) return;
          setCur((prev) => {
            // Cổng vừa đổi (chọn ở panel này hoặc bề mặt khác):
            // thay TOÀN BỘ block theo cổng mới — không để block
            // của cổng cũ sống lại qua phép || ở dưới.
            if (next.payMethod !== prev.payMethod) {
              return { ...prev, ...next, payableText: next.payableText ?? prev.payableText };
            }
            return { ...prev, status: next.status, methods: next.methods ?? prev.methods, sepay: next.sepay || prev.sepay, boltcoin: next.boltcoin || prev.boltcoin, paymegate: next.paymegate || prev.paymegate };
          });
        })
        .catch(() => { /* vòng sau hỏi tiếp */ });
    }, 5000);
    return () => clearInterval(iv);
  }, [api]);

  // QR cho Boltcoin bằng thư viện qrcode (repo đã có dependency).
  const payload = cur.boltcoin?.qrPayload || cur.boltcoin?.paymentAddress || cur.boltcoin?.checkoutUrl || "";
  useEffect(() => {
    if (!payload) { setQrImg(""); return; }
    let alive = true;
    QRCode.toDataURL(payload, { margin: 1, width: 220 }).then((u) => { if (alive) setQrImg(u); }).catch(() => { if (alive) setQrImg(""); });
    return () => { alive = false; };
  }, [payload]);

  const st = statusText(cur, t);
  const copy = async (label: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(label); toast.success(t("Đã sao chép", "Copied")); setTimeout(() => setCopied(""), 1600); } catch { /* chép tay */ }
  };
  const Field = ({ label, value, copyable }: { label: string; value: string; copyable?: boolean }) => (
    <div>
      <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".09em", textTransform: "uppercase", color: MUTED }}>{label}</p>
      <div className="flex items-center gap-2">
        <span style={{ fontSize: 14, fontWeight: 600, color: INK, wordBreak: "break-all" }}>{value}</span>
        {copyable && (
          <button type="button" onClick={() => copy(label, value)} className="flex shrink-0 items-center gap-1 rounded-full bg-white px-2 py-[3px] text-[10.5px] font-bold ring-1 ring-[#E7ECF3]" style={{ color: copied === label ? "#12703C" : "#078A77" }}>
            <Svg d={copied === label ? IC.check : IC.copy} size={12} />{copied === label ? t("Đã chép", "Copied") : t("Chép", "Copy")}
          </button>
        )}
      </div>
    </div>
  );

  /* Hàng chọn PHƯƠNG THỨC THANH TOÁN (trình bày mới theo lệnh
   * Tín 2026-12-02 23:06): tên khách hàng (không lộ tên cổng
   * nội bộ) + khối ảnh/logo thật bên trái; hàng đang là cổng
   * của đơn nổi viền + nền nhấn xanh dương ngọc + dấu tích.
   * Logic chọn/khởi tạo giữ nguyên chooseMethod. */
  const MethodRow = ({ m, name, sub, visual }: { m: string; name: string; sub: string; visual: ReactNode }) => {
    const selected = cur.payMethod === m;
    const busy = selBusy === m;
    return (
      <button type="button" aria-pressed={selected} aria-busy={busy} disabled={!!selBusy} onClick={() => chooseMethod(m)} className="puni-method w-full text-left disabled:opacity-50"
        style={{
          display: "flex", alignItems: "center", gap: 12, minHeight: 68, padding: "10px 14px 10px 10px", borderRadius: 16,
          background: selected ? "var(--puni-choice, rgba(37,99,235,.07))" : "#fff",
          boxShadow: selected ? "inset 0 0 0 2px var(--puni-action, #0B8BD4)" : `inset 0 0 0 1px ${LINE}`,
        }}>
        <span style={{ width: 68, height: 48, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, background: "#fff", border: `1px solid ${LINE}`, borderRadius: 12, padding: "0 6px", boxSizing: "border-box" }}>
          {visual}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontSize: 15, fontWeight: 800, color: INK, lineHeight: 1.3 }}>{name}</span>
          <span style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: MUTED, lineHeight: 1.4, marginTop: 1 }}>{sub}</span>
        </span>
        {busy ? (
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-slate-200" style={{ borderTopColor: "#0B8BD4", flexShrink: 0 }} />
        ) : selected ? (
          <span className="puni-method-check" style={{ width: 22, height: 22, flexShrink: 0, borderRadius: 999, background: "var(--puni-action, #2563EB)", color: "#fff", display: "grid", placeItems: "center" }}>
            <Svg d={IC.check} size={13} />
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <section data-santa-platform="self" className="puni-checkout rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}`, boxShadow: "0 1px 2px rgba(16,16,20,.04),0 6px 20px -6px rgba(16,16,20,.07)" }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p style={{ fontSize: 16.5, fontWeight: 800 }}>{t("Đơn", "Order")} {cur.code}</p>
          {cur.payableText && <p style={{ fontSize: 13.5, color: MUTED, fontWeight: 600, marginTop: 2 }}>{t("Số phải trả:", "Amount due:")} <b style={{ color: INK }}>{cur.payableText}</b></p>}
        </div>
        <button type="button" onClick={onClose} aria-label={t("Đóng", "Close")} className="grid place-items-center bg-white" style={{ width: 38, height: 38, borderRadius: 12, boxShadow: `inset 0 0 0 1px ${LINE}` }}>
          <Svg d={IC.x} size={17} />
        </button>
      </div>
      <p role="status" className="mt-3 rounded-xl px-3.5 py-2.5" style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.55, background: st.done ? "#EAF6EF" : "#FBF3DF", color: st.done ? "#12703C" : "#7A6414" }}>{st.text}</p>

      {showChooser && (
        <div className="mt-4">
          <p style={{ fontSize: 15, fontWeight: 800 }}>{t("Chọn phương thức thanh toán", "Choose a payment method")}</p>
          {selErr && <p role="alert" className="mt-2 rounded-xl px-3 py-2" style={{ background: "#FDECEA", color: "#B3261E", fontSize: 13, fontWeight: 600, lineHeight: 1.5 }}>{selErr}</p>}
          {!cur.methods ? (
            <p className="mt-2.5 flex items-center gap-2" style={{ fontSize: 13, color: MUTED, fontWeight: 600 }}>
              <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-200" style={{ borderTopColor: "#0B8BD4" }} />
              {t("Đang tải phương thức thanh toán…", "Loading payment methods…")}
            </p>
          ) : (!cur.methods.sepay && !cur.methods.boltcoin && !cur.methods.paymegate) ? (
            <p className="mt-2.5 rounded-xl px-3.5 py-2.5" style={{ background: "#FBF3DF", color: "#7A6414", fontSize: 13, fontWeight: 600 }}>
              {t("Cổng thanh toán đang tạm đóng — quay lại sau ít phút nhé.", "Payment gateways are temporarily closed — check back shortly.")}
            </p>
          ) : (
            <div className="mt-2.5 space-y-2">
              {cur.methods.sepay && (
                <MethodRow m="SEPAY"
                  name={t("QR thanh toán", "QR payment")}
                  sub={t("Chuyển khoản bằng mã QR", "Bank transfer by QR code")}
                  visual={<QrGlyph size={32} />} />
              )}
              {cur.methods.paymegate && (
                <MethodRow m="PAYMEGATE"
                  name="Visa / Mastercard"
                  sub={t("Trả bằng thẻ quốc tế", "Pay with an international card")}
                  visual={<><PayMark kind="visa" height={10} /><PayMark kind="mastercard" height={22} /></>} />
              )}
              {cur.methods.boltcoin && (
                <>
                  <MethodRow m="BOLTCOIN"
                    name="USDT (Crypto)"
                    sub={t("Trả bằng tiền mã hoá", "Pay with cryptocurrency")}
                    visual={<PayMark kind="usdt" height={30} />} />
                  {cur.methods.networks.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2 px-0.5">
                      <span style={{ fontSize: 12, fontWeight: 700, color: MUTED }}>{t("Mạng:", "Network:")}</span>
                      {cur.methods.networks.map((n) => {
                        const on = (bntNet || cur.boltcoin?.network || cur.methods!.networks[0]) === n;
                        return (
                          <button key={n} type="button" aria-pressed={on} disabled={!!selBusy} className="disabled:opacity-50"
                            onClick={() => {
                              setBntNet(n);
                              // Đơn ĐÃ ở cổng USDT: bấm chip là ĐỔI
                              // MẠNG NGAY (gọi lại pay-method với
                              // mạng mới) — trước đây chip chỉ đổi
                              // state hiển thị, khách phải bấm lại
                              // hàng USDT mới áp, không bấm thì panel
                              // cứ hiện artefacts của mạng cũ.
                              if (cur.payMethod === "BOLTCOIN" && n !== cur.boltcoin?.network) chooseMethod("BOLTCOIN", n);
                            }}
                            style={{ padding: "6px 12px", borderRadius: 999, fontSize: 12, fontWeight: 700, background: on ? "#EEF4FF" : "#fff", color: on ? "#1D4ED8" : INK, boxShadow: `inset 0 0 0 1px ${on ? "#2563EB" : LINE}` }}>{n}</button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          {cur.payMethod && (
            <button type="button" onClick={() => { setSelErr(""); setChooseOpen(false); }} className="mt-3 w-full" style={{ fontSize: 13, fontWeight: 700, color: MUTED, padding: "6px 0" }}>
              {t("Giữ phương thức hiện tại", "Keep current method")}
            </button>
          )}
        </div>
      )}

      {cur.status === "AWAITING_PAYMENT" && !showChooser && cur.sepay && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            {(cur.sepay.bankCode || cur.sepay.bankName) && <Field label={t("Ngân hàng", "Bank")} value={String(cur.sepay.bankCode || cur.sepay.bankName)} />}
            {(cur.sepay.bankAccount || cur.sepay.accountNumber) && <Field label={t("Số tài khoản", "Account number")} value={String(cur.sepay.bankAccount || cur.sepay.accountNumber)} copyable />}
            {(cur.sepay.bankHolder || cur.sepay.holder) && <Field label={t("Chủ tài khoản", "Account holder")} value={String(cur.sepay.bankHolder || cur.sepay.holder)} />}
            <Field label={t("Nội dung chuyển khoản", "Transfer content")} value={cur.sepay.content} copyable />
            {cur.sepay.vndAmount != null && <Field label={t("Số tiền", "Amount")} value={vndExact(cur.sepay.vndAmount as any)} />}
          </div>
          {(cur.sepay.qrUrl || cur.sepay.qr) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={String(cur.sepay.qrUrl || cur.sepay.qr)} alt="QR" className="mx-auto w-52 rounded-xl ring-1 ring-[#E7ECF3]" />
          )}
          <p style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.55 }}>{t("Chuyển ĐÚNG số tiền và nội dung ở trên — hệ thống xác nhận tự động.", "Transfer the EXACT amount with the content above — confirmation is automatic.")}</p>
        </div>
      )}

      {cur.status === "AWAITING_PAYMENT" && !showChooser && cur.boltcoin && (
        <div className="mt-4 space-y-3">
          {selErr && <p role="alert" className="rounded-xl px-3 py-2" style={{ background: "#FDECEA", color: "#B3261E", fontSize: 13, fontWeight: 600, lineHeight: 1.5 }}>{selErr}</p>}
          {/* ĐỔI MẠNG NGAY TRONG BLOCK: bấm mạng khác là gọi lại
              pay-method với mạng đó — địa chỉ/QR/số USDT dưới đây
              thay theo artefacts server trả về của ĐÚNG mạng đó
              (trước bản sửa này block chỉ có dòng chữ "Mạng" tĩnh,
              không có đường nào để đổi mạng từ block). */}
          {cur.methods && cur.methods.networks.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span style={{ fontSize: 12, fontWeight: 700, color: MUTED }}>{t("Mạng:", "Network:")}</span>
              {cur.methods.networks.map((n) => {
                const on = (cur.boltcoin?.network || "") === n;
                return (
                  <button key={n} type="button" aria-pressed={on} disabled={!!selBusy || on} onClick={() => chooseMethod("BOLTCOIN", n)}
                    className="disabled:opacity-60"
                    style={{ padding: "6px 12px", borderRadius: 999, fontSize: 12, fontWeight: 700, background: on ? "#EEF4FF" : "#fff", color: on ? "#1D4ED8" : INK, boxShadow: `inset 0 0 0 1px ${on ? "#2563EB" : LINE}` }}>{n}</button>
                );
              })}
              {selBusy === "BOLTCOIN" && <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-200" style={{ borderTopColor: "#0B8BD4" }} />}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="USDT" value={cur.boltcoin.cryptoAmount ? `${cur.boltcoin.cryptoAmount} USDT` : "—"} copyable={!!cur.boltcoin.cryptoAmount} />
            <Field label={t("Mạng", "Network")} value={cur.boltcoin.network || "—"} />
          </div>
          {cur.boltcoin.paymentAddress && <Field label={t("Địa chỉ ví", "Wallet address")} value={cur.boltcoin.paymentAddress} copyable />}
          {qrImg && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qrImg} alt="QR USDT" className="mx-auto w-52 rounded-xl ring-1 ring-[#E7ECF3]" />
          )}
          {cur.boltcoin.checkoutUrl && (
            <a href={cur.boltcoin.checkoutUrl} target="_blank" rel="noreferrer" className="inline-block text-white" style={{ background: KK_BTN_BG, color: "#fff", borderRadius: 999, padding: "11px 20px", fontSize: 14, fontWeight: 700 }}>
              {t("Mở trang thanh toán USDT", "Open USDT checkout")}
            </a>
          )}
          <p style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.55 }}>{t("Chuyển ĐÚNG số USDT trên đúng mạng — hệ thống xác nhận tự động khi cổng báo tiền về.", "Send the EXACT USDT amount on the right network — confirmation is automatic.")}</p>
        </div>
      )}

      {cur.status === "AWAITING_PAYMENT" && !showChooser && cur.paymegate && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Số tiền", "Amount")} value={formatConverted(Number(cur.paymegate.amount), cur.paymegate.currency, pubLocale(FXSTATE.lang))} />
            <Field label={t("Tiền tệ", "Currency")} value={cur.paymegate.currency} />
          </div>
          {cur.paymegate.checkoutUrl && (
            <a href={cur.paymegate.checkoutUrl} target="_blank" rel="noreferrer" className="inline-block text-white" style={{ background: KK_BTN_BG, color: "#fff", borderRadius: 999, padding: "11px 20px", fontSize: 14, fontWeight: 700 }}>
              {t("Thanh toán bằng thẻ quốc tế", "Pay by international card")}
            </a>
          )}
          <p style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.55 }}>{t("Trả bằng thẻ quốc tế trên trang thanh toán bảo mật với đúng số tiền ở trên — hệ thống xác nhận tự động khi tiền về.", "Pay by international card on the secure checkout page with the exact amount above — confirmation is automatic once payment arrives.")}</p>
        </div>
      )}

      {/* ĐỔI CỔNG: đơn còn chờ thanh toán + chưa có tiền về thì
          đổi được; artefacts của cổng cũ vẫn giữ trong đơn nên
          tiền về cổng nào khớp vẫn chốt cổng đó. */}
      {cur.status === "AWAITING_PAYMENT" && !showChooser && cur.payMethod && cur.methods && (cur.methods.sepay || cur.methods.boltcoin || cur.methods.paymegate) && (
        <button type="button" onClick={() => { setSelErr(""); setChooseOpen(true); }} className="mt-4 w-full bg-white" style={{ padding: "10px 0", borderRadius: 999, fontSize: 13, fontWeight: 700, boxShadow: `inset 0 0 0 1px ${LINE}` }}>
          {t("Đổi phương thức thanh toán", "Change payment method")}
        </button>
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
  return { bg: "linear-gradient(120deg,#0CA691,#0B8BD4)", icon: IC.box, color: "#fff" };
}

/** Cấp độ server Discord theo số boost (Tín chốt 2026-12-02):
 *  2 boost = Lv1 · 7 boost = Lv2 · 14 boost = Lv3 — đã qua mốc
 *  nào thì lấy cấp đó (8 boost → Lv2, 20/24 boost → Lv3). */
function boostLevel(boosts: number): number {
  return boosts >= 14 ? 3 : boosts >= 7 ? 2 : 1;
}

function Cover({ name, catName, h = 110, boosts, badge = true }: { name: string; catName: string | null; h?: number | string; boosts?: number; badge?: boolean }) {
  const c = coverOf(name, catName);
  return (
    <div className="relative w-full overflow-hidden" style={{ height: h, background: c.bg }} aria-hidden="true">
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 400 160" preserveAspectRatio="none" aria-hidden="true">
        <circle cx="340" cy="18" r="90" fill="rgba(255,255,255,.14)" />
        <circle cx="30" cy="150" r="70" fill="rgba(255,255,255,.10)" />
      </svg>
      {boosts != null && (
        /* Số boost + cấp độ của ĐÚNG gói này trên bìa (Tín bắt
           lỗi bìa boost hiện sai cấp 2026-12-02) — góc trái dưới,
           không đè huy hiệu ghim (trên trái) hay ô icon (phải). */
        <span className="absolute flex flex-col" style={{ left: 14, bottom: 10, zIndex: 2 }}>
          <span style={{ fontSize: 25, fontWeight: 900, color: "#fff", lineHeight: 1, letterSpacing: -0.5 }}>×{boosts}</span>
          <span style={{ fontSize: 10, fontWeight: 800, color: "#D6F3FF", letterSpacing: 2.2, marginTop: 4 }}>LEVEL {boostLevel(boosts)}</span>
        </span>
      )}
      <span className="absolute grid place-items-center" style={{ right: 16, top: "50%", transform: "translateY(-50%)", width: 54, height: 54, borderRadius: 16, background: "rgba(255,255,255,.18)", color: c.color }}>
        <Svg d={c.icon} size={28} fill={c.icon === IC.bolt} />
      </span>
      {/* Huy hiệu GHIM nhỏ ở góc trái bìa (Tín lệnh 2026-12-01
          21:13): vòng trắng + ghim xanh ngọc, đều trên mọi card,
          không che tên/giá/nút (nội dung card nằm dưới bìa).
          Lưới GIẤY (mockup v3 đã duyệt) để bìa sạch như mẫu nên
          truyền badge={false} — chỉ tắt ở lưới giấy. */}
      {badge && (
        <span className="absolute grid place-items-center bg-white" style={{ left: 10, top: 10, width: 26, height: 26, borderRadius: "50%", color: "#078A77", boxShadow: "0 4px 10px -2px rgba(16,16,20,.25)", zIndex: 2 }}>
          <Svg d={IC.pin} size={14} fill />
        </span>
      )}
    </div>
  );
}

/* ---------- Đánh giá của khách hàng (bảng Feedback dùng chung) ---------- */

type ReviewItem = { id: string; content: string; createdAt: string; customerName: string; productName: string | null; variantName: string | null; rating?: number | null; imageUrl?: string | null };
type ReviewStats = { ratedTotal: number; average: number | null; counts: number[] };

/** Hàng sao của ĐIỂM TRUNG BÌNH: nền sao xám + lớp sao vàng bị
 *  cắt đúng theo tỉ lệ avg/5 (sáng theo điểm thật, không làm
 *  tròn sao). */
function AvgStars({ avg, size = 17 }: { avg: number; size?: number }) {
  const starRow = (color: string) => (
    <span className="flex shrink-0" style={{ gap: 2 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <svg key={n} width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true"><path d="M12 3.5l2.7 5.9 6.4.6-4.8 4.3 1.4 6.3L12 17.4l-5.7 3.2 1.4-6.3L2.9 10l6.4-.6z" /></svg>
      ))}
    </span>
  );
  const pct = Math.max(0, Math.min(100, (avg / 5) * 100));
  return (
    <span className="relative inline-flex" role="img" aria-label={`${avg} / 5`}>
      {starRow("#E4E2D8")}
      <span className="absolute left-0 top-0 overflow-hidden" style={{ width: `${pct}%` }}>{starRow(GOLD)}</span>
    </span>
  );
}

/** KHỐI TỔNG QUAN ĐÁNH GIÁ kiểu app store (Tín lệnh 2026-12-03
 *  06:13 kèm ảnh mẫu): trái = điểm trung bình thật to + hàng sao
 *  sáng theo điểm + "N đánh giá"; phải = 5 thanh phân bố 5★→1★
 *  (số sao + sao vàng + bar #F5A301 theo % + số %). Số liệu từ
 *  stats của API (Feedback.rating THẬT, chỉ đếm đánh giá có
 *  sao); ratedTotal = 0 -> không vẽ khối này (giữ trạng thái
 *  trống hiện tại, không bịa số). Mobile xếp dọc, sm+ 2 cột. */
function RatingSummary({ stats, t }: { stats: ReviewStats | null; t: (vi: string, en: string) => string }) {
  if (!stats || stats.ratedTotal <= 0 || stats.average == null) return null;
  const avg = stats.average;
  return (
    <div className="mt-4 flex flex-col gap-5 border-t pt-5 sm:flex-row sm:items-center" style={{ borderColor: LINE }}>
      <div className="flex shrink-0 flex-col items-center gap-1.5 text-center sm:w-44">
        <span style={{ fontSize: 46, fontWeight: 900, lineHeight: 1, letterSpacing: "-0.02em" }}>{avg.toFixed(1)}</span>
        <AvgStars avg={avg} />
        <span style={{ fontSize: 13, fontWeight: 700, color: MUTED }}>{stats.ratedTotal} {t("đánh giá", "reviews")}</span>
      </div>
      <div className="flex-1 space-y-1.5">
        {[5, 4, 3, 2, 1].map((n) => {
          const c = stats.counts[n - 1] || 0;
          const pct = Math.round((c / stats.ratedTotal) * 100);
          return (
            <div key={n} className="flex items-center gap-2">
              <span style={{ fontSize: 12.5, fontWeight: 800, width: 10, textAlign: "right" }}>{n}</span>
              <svg width={12} height={12} viewBox="0 0 24 24" fill={GOLD} aria-hidden="true"><path d="M12 3.5l2.7 5.9 6.4.6-4.8 4.3 1.4 6.3L12 17.4l-5.7 3.2 1.4-6.3L2.9 10l6.4-.6z" /></svg>
              <span className="relative h-2 flex-1 overflow-hidden rounded-full" style={{ background: "#EDEAE0" }}>
                <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${pct}%`, background: GOLD }} />
              </span>
              <span style={{ fontSize: 12, fontWeight: 600, color: MUTED, width: 36, textAlign: "right" }}>{pct}%</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Form VIẾT ĐÁNH GIÁ ở trang chi tiết ---------- */

type ReviewFormChoice = { productId: string; productName: string; orderCode: string; reviewed: boolean };
type ReviewOwn = { rating: number | null; content: string; imageUrl: string | null; createdAt: string };
type ReviewFormData =
  | { mode: "product"; productId?: string; state: "can_review" | "already_reviewed" | "order_used" | "no_order"; orderCode: string | null; ownReview: ReviewOwn | null }
  | { mode: "general"; choices: ReviewFormChoice[] }
  | null;

function StarSvg({ filled, size = 30 }: { filled: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? GOLD : "#D8D8D2"} aria-hidden="true"><path d="M12 3.5l2.7 5.9 6.4.6-4.8 4.3 1.4 6.3L12 17.4l-5.7 3.2 1.4-6.3L2.9 10l6.4-.6z" /></svg>
  );
}

/** FORM ĐÁNH GIÁ ở trang chi tiết sản phẩm (Tín lệnh 2026-12-03
 *  06:31: form phải LUÔN hiện đầy đủ — chọn sao + nội dung +
 *  đính kèm ảnh + nút Gửi — ngay cả khi sản phẩm CHƯA có đánh
 *  giá nào; trước đây mục này chỉ có dòng trạng thái trống).
 *  LUẬT GỬI giữ nguyên tính thật như FeedbackBlock theo đơn:
 *  gửi = POST vào đơn neo ĐÃ GIAO của chính khách cho đúng sản
 *  phẩm (route order/[code]/feedback tự kiểm phía server).
 *  Chưa có đơn neo (chưa mua/đã dùng lượt của đơn) thì form vẫn
 *  hiện nguyên, bấm Gửi mới báo rõ lý do — không ẩn form, không
 *  nhận đánh giá không gắn đơn. Scope general (trang Decor):
 *  chọn sản phẩm từ các đơn đã giao của khách như form theo
 *  đơn. Scope boost (Tín lệnh 2026-12-03 14:42): form mode
 *  product như sản phẩm thường — neo đơn boost FULFILLED,
 *  productId = sản phẩm Boost do route trả kèm trong form. */
function ReviewForm({ api, form, productId, t, onSubmitted }: {
  api: Api;
  form: Exclude<ReviewFormData, null>;
  productId?: string;
  t: (vi: string, en: string) => string;
  onSubmitted: () => void;
}) {
  const choices = form.mode === "general" ? form.choices : [];
  const [selPid, setSelPid] = useState<string>(() => choices.find((c) => !c.reviewed)?.productId || choices[0]?.productId || "");
  const selected = choices.find((c) => c.productId === selPid) || null;
  const [rating, setRating] = useState(0);
  const [draft, setDraft] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [saved, setSaved] = useState<ReviewOwn | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const starLabels = ["", t("Rất tệ", "Very bad"), t("Chưa tốt", "Not great"), t("Bình thường", "Okay"), t("Tốt", "Good"), t("Rất tốt", "Excellent")];
  const own = saved ?? (form.mode === "product" && form.state === "already_reviewed" ? form.ownReview : null);

  const pickImage = async (file: File | null) => {
    if (!file || uploading) return;
    setUploading(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await api("/api/activity/user/feedback/image", { method: "POST", body: fd });
      setImageUrl(String(r.url));
    } catch (e: any) {
      setMsg({ text: String(e?.data?.message || e?.message || t("Tải ảnh thất bại — thử lại nhé.", "Image upload failed — please retry.")), err: true });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = async () => {
    if (busy || uploading) return;
    // Chưa có đơn neo: báo rõ lý do NGAY tại form (không ẩn form).
    if (form.mode === "product" && form.state === "no_order") {
      setMsg({ text: t("Bạn cần mua và nhận hàng trước khi đánh giá sản phẩm này.", "You need to buy and receive this product before reviewing it."), err: true });
      return;
    }
    if (form.mode === "product" && form.state === "order_used") {
      setMsg({ text: t("Đơn chứa sản phẩm này đã được dùng để gửi 1 đánh giá khác — mỗi đơn chỉ gửi được 1 đánh giá.", "The order containing this product was already used for another review — each order can only be reviewed once."), err: true });
      return;
    }
    if (form.mode === "general" && !selected) {
      setMsg({ text: t("Bạn cần mua và nhận hàng trước khi đánh giá.", "You need to buy and receive a product before reviewing."), err: true });
      return;
    }
    if (form.mode === "general" && selected?.reviewed) {
      setMsg({ text: t("Sản phẩm này đã được bạn đánh giá ở đơn " + selected.orderCode + " — mỗi đơn chỉ gửi 1 lần.", "You already reviewed this product on order " + selected.orderCode + " — one review per order."), err: true });
      return;
    }
    if (rating < 1) {
      setMsg({ text: t("Hãy chọn số sao cho sản phẩm nhé.", "Please choose a star rating."), err: true });
      return;
    }
    const content = draft.trim();
    if (content.length < 3) {
      setMsg({ text: t("Hãy viết vài chữ nhận xét nhé.", "Please write a few words."), err: true });
      return;
    }
    const anchorCode = form.mode === "product" ? form.orderCode : selected?.orderCode;
    const sendPid = form.mode === "product" ? productId : selPid;
    if (!anchorCode) {
      setMsg({ text: t("Bạn cần mua và nhận hàng trước khi đánh giá sản phẩm này.", "You need to buy and receive this product before reviewing it."), err: true });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const r = await api(`/api/activity/user/order/${encodeURIComponent(anchorCode)}/feedback`, {
        method: "POST",
        body: JSON.stringify({ content, rating, productId: sendPid || undefined, imageUrl: imageUrl || undefined }),
      });
      if (r?.feedback) {
        setSaved({ rating: r.feedback.rating ?? rating, content: r.feedback.content ?? content, imageUrl: r.feedback.imageUrl ?? imageUrl, createdAt: r.feedback.createdAt ?? new Date().toISOString() });
      } else {
        setSaved({ rating, content, imageUrl, createdAt: new Date().toISOString() });
      }
      setMsg({ text: r?.already ? t("Bạn đã gửi đánh giá cho đơn này rồi.", "You already reviewed this order.") : t("Đã gửi đánh giá — cảm ơn bạn!", "Review submitted — thank you!"), err: false });
      onSubmitted();
    } catch (e: any) {
      setMsg({ text: String(e?.data?.message || e?.message || t("Chưa gửi được đánh giá — thử lại sau nhé.", "Couldn't submit your review — please try again later.")), err: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-5 border-t pt-4" style={{ borderColor: LINE }}>
      <p style={{ fontSize: 14.5, fontWeight: 800 }}>{t("Viết đánh giá của bạn", "Write your review")}</p>
      {own ? (
        <div className="mt-2">
          {own.rating ? (
            <span className="flex items-center gap-0.5" aria-label={`${own.rating} ${t("sao", "stars")}`}>
              {[1, 2, 3, 4, 5].map((n) => <StarSvg key={n} filled={n <= (own.rating ?? 0)} size={19} />)}
            </span>
          ) : null}
          <p className="mt-1.5 whitespace-pre-wrap rounded-2xl px-4 py-3" style={{ background: "#FAFAF8", border: `1px solid ${LINE}`, fontSize: 13.5, lineHeight: 1.6, color: "#3D3D42" }}>{own.content}</p>
          {own.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={own.imageUrl} alt="" loading="lazy" className="mt-2 max-h-40 rounded-xl object-cover" style={{ border: `1px solid ${LINE}` }} />
          ) : null}
          <p className="mt-1.5" style={{ fontSize: 12, color: MUTED }}>
            {saved
              ? t("Đánh giá của bạn đã được ghi nhận.", "Your review has been recorded.")
              : t("Bạn đã đánh giá sản phẩm này.", "You have already reviewed this product.")}
          </p>
        </div>
      ) : (
        <div className="mt-2">
          {form.mode === "general" && choices.length > 0 && (
            <label className="mb-2 block">
              <span className="mb-1 block" style={{ fontSize: 12, fontWeight: 700, color: MUTED }}>{t("Sản phẩm", "Product")}</span>
              <select
                value={selPid}
                onChange={(e) => setSelPid(e.target.value)}
                className="w-full rounded-xl px-3 py-2.5 text-sm"
                style={{ border: `1px solid ${LINE}`, background: "#fff" }}
              >
                {choices.map((c) => (
                  <option key={c.productId} value={c.productId}>{c.productName}{c.reviewed ? t(" (đã đánh giá)", " (reviewed)") : ""}</option>
                ))}
              </select>
            </label>
          )}
          <div className="flex items-center gap-1" role="radiogroup" aria-label={t("Số sao", "Star rating")}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} ${t("sao", "stars")}`} onClick={() => setRating(n)} className="p-0.5">
                <StarSvg filled={n <= rating} size={30} />
              </button>
            ))}
            <span className="ml-1.5" style={{ fontSize: 13, fontWeight: 600, color: MUTED }}>{rating ? starLabels[rating] : t("Chạm để chọn số sao", "Tap to rate")}</span>
          </div>
          <textarea
            aria-label={t("Nhận xét về sản phẩm", "Product review")}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={3}
            maxLength={1000}
            placeholder={t("Nhận xét của bạn về sản phẩm / trải nghiệm mua hàng…", "Your thoughts on the product / buying experience…")}
            className="mt-2 w-full rounded-xl px-3 py-2.5 text-sm"
            style={{ border: `1px solid ${LINE}`, lineHeight: 1.55 }}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => void pickImage(e.target.files?.[0] ?? null)} />
            {imageUrl ? (
              <span className="flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageUrl} alt="" className="h-10 w-10 rounded-lg object-cover" style={{ border: `1px solid ${LINE}` }} />
                <button type="button" onClick={() => setImageUrl(null)} className="text-xs font-bold" style={{ color: "#D92D20" }}>{t("Xoá ảnh", "Remove")}</button>
              </span>
            ) : (
              <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className="rounded-xl px-3 py-2 text-[13px] font-bold disabled:opacity-50" style={{ border: `1px dashed #C9C9CE`, color: MUTED }}>
                {uploading ? t("Đang tải ảnh…", "Uploading…") : t("Đính kèm ảnh (tuỳ chọn)", "Attach a photo (optional)")}
              </button>
            )}
            <span className="flex-1" />
            <button
              type="button"
              onClick={() => void submit()}
              disabled={busy || uploading}
              className="rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              style={{ background: CORAL, color: "#fff" }}
            >
              {busy ? t("Đang gửi…", "Sending…") : t("Gửi đánh giá", "Submit review")}
            </button>
          </div>
        </div>
      )}
      {msg && (
        <p className="mt-2" style={{ fontSize: 13, lineHeight: 1.55, fontWeight: 600, color: msg.err ? "#D92D20" : "#078A77" }}>{msg.text}</p>
      )}
    </div>
  );
}

/** Khối ĐÁNH GIÁ của khách hàng (Tín lệnh 2026-12-01 20:04,
 *  nhãn trung tính sửa 2026-12-02): MỘT bảng Feedback dùng chung
 *  — khách đánh giá từ Discord (/feedback), Mini App hoặc ngay
 *  trên web sau khi đơn hoàn tất — web đọc qua
 *  /api/activity/user/shop/reviews, KHÔNG lọc theo nguồn.
 *  scope "product" = đúng sản phẩm catalog; "boost" = kênh
 *  đánh giá của SẢN PHẨM BOOST duy nhất (Feedback gắn productId
 *  của sản phẩm Boost — Tín lệnh 2026-12-03 14:42); "general" =
 *  pool chung cho trang danh sách Decor. SAO + ẢNH (Tín chốt
 *  2026-12-01 23:03): khi dữ liệu có rating/ảnh thật (cột mới
 *  phía bot) thì hiện sao vàng + ảnh đính kèm của ĐÚNG đánh giá
 *  đó; đánh giá cũ không có rating thì không vẽ sao — không bịa.
 *  FORM (Tín lệnh 2026-12-03 06:31): dưới tổng quan luôn có
 *  ReviewForm đầy đủ (kể cả khi chưa có đánh giá nào — dòng
 *  trống đổi thành lời mời đánh giá đầu tiên); API trả kèm
 *  trạng thái form của chính khách, luật gửi neo đơn như cũ. */
function ReviewsBlock({ api, scope, productId }: { api: Api; scope: "product" | "boost" | "general"; productId?: string }) {
  const cart = useCart();
  const { t } = cart;
  const [data, setData] = useState<{ total: number; items: ReviewItem[]; stats: ReviewStats | null; form: ReviewFormData } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let alive = true;
    const q = scope === "product" ? `scope=product&productId=${encodeURIComponent(productId || "")}` : `scope=${scope}`;
    api(`/api/activity/user/shop/reviews?${q}`)
      .then((d: any) => { if (alive) setData({ total: d.total || 0, items: d.items || [], stats: d.stats || null, form: d.form ?? null }); })
      .catch(() => { if (alive) setData({ total: 0, items: [], stats: null, form: null }); });
    return () => { alive = false; };
  }, [api, scope, productId, reloadKey]);
  if (!data) return null;
  const fmtDay = (iso: string) => { try { return new Date(iso).toLocaleDateString("vi-VN"); } catch { return ""; } };
  return (
    <section data-santa-platform="self" className="mt-5 rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}`, boxShadow: "0 2px 4px rgba(16,16,20,.04),0 20px 44px -16px rgba(16,16,20,.16)" }}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p style={{ fontSize: 16.5, fontWeight: 800 }}>{t("Đánh giá của khách hàng", "Customer reviews")}</p>
        <span style={{ fontSize: 13, fontWeight: 700, color: MUTED }}>
          {data.total > 0 ? `${data.total} ${t("đánh giá", "reviews")}` : t("Chưa có đánh giá", "No reviews yet")}
        </span>
      </div>
      <RatingSummary stats={data.stats} t={t} />
      {scope === "general" && (
        <p className="mt-1" style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.55 }}>
          {t("Đánh giá chung của khách hàng — decor chưa tách đánh giá theo từng món.", "General customer reviews — decor isn't reviewed per item.")}
        </p>
      )}
      {/* FORM ĐÁNH GIÁ LUÔN HIỆN (kể cả 0 đánh giá) — cả scope
          boost từ 2026-12-03: route trả form mode product kèm
          productId của sản phẩm Boost. */}
      {data.form && (
        <ReviewForm api={api} form={data.form} productId={productId ?? (data.form.mode === "product" ? data.form.productId : undefined)} t={t} onSubmitted={() => setReloadKey((k) => k + 1)} />
      )}
      {data.items.length === 0 ? (
        <p className="mt-3" style={{ fontSize: 13.5, color: MUTED, lineHeight: 1.6 }}>
          {scope === "product"
            ? t("Chưa có đánh giá nào — hãy là người đầu tiên đánh giá sản phẩm này!", "No reviews yet — be the first to review this product!")
            : t("Chưa có đánh giá nào — hãy là người đầu tiên chia sẻ trải nghiệm của bạn!", "No reviews yet — be the first to share your experience!")}
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {data.items.map((r) => (
            <li key={r.id} className="rounded-2xl px-4 py-3" style={{ background: "#FAFAF8", border: `1px solid ${LINE}` }}>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <b style={{ fontSize: 13.5 }}>{r.customerName}</b>
                <span style={{ fontSize: 12, color: MUTED }}>{fmtDay(r.createdAt)}</span>
                {(r.productName || r.variantName) && (
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: "#078A77", background: "#E6F7F4", borderRadius: 999, padding: "2px 9px" }}>
                    {[r.productName, r.variantName].filter(Boolean).join(" · ")}
                  </span>
                )}
              </div>
              {r.rating ? (
                <span className="mt-1 flex items-center gap-0.5" aria-label={`${r.rating} sao`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <svg key={n} width={13} height={13} viewBox="0 0 24 24" fill={n <= (r.rating ?? 0) ? GOLD : "#D8D8D2"} aria-hidden="true"><path d="M12 3.5l2.7 5.9 6.4.6-4.8 4.3 1.4 6.3L12 17.4l-5.7 3.2 1.4-6.3L2.9 10l6.4-.6z" /></svg>
                  ))}
                </span>
              ) : null}
              <p className="mt-1 whitespace-pre-wrap" style={{ fontSize: 13.5, lineHeight: 1.6, color: "#3D3D42" }}>{r.content}</p>
              {r.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.imageUrl} alt="" loading="lazy" className="mt-2 max-h-40 rounded-xl object-cover" style={{ border: `1px solid ${LINE}` }} />
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------- Panel Mua ngay (chọn gói/phương thức) ---------- */

export type BuyTarget =
  | { type: "catalog"; product: Product }
  | { type: "boost"; pkg: BoostPkg }
  | { type: "decor"; name: string; variants: { id: number; name: string; price: number; outOfStock?: boolean }[]; productId?: number };

export type BuyActions = ReturnType<typeof useBuyActions>;

/** Toàn bộ STATE + HÀNH VI mua của BuyNowPanel (chọn biến thể,
 *  số lượng, invite Boost + review server, Thêm giỏ, Tạo đơn)
 *  tách thành hook để CARD HERO chuẩn hoá ở trang chi tiết
 *  (Tín lệnh 2026-12-03 18:08) dùng CHUNG đúng một luồng mua
 *  với panel bên dưới: hero và panel cùng một state — đổi gói/
 *  biến thể/invite ở panel thì nút ở hero áp đúng lựa chọn đó,
 *  không tồn tại hai luồng mua lệch nhau. */
export function useBuyActions(api: Api, target: BuyTarget, pay: PayCfg, onPay: (p: PayView) => void) {
  const cart = useCart();
  const { t } = cart;
  const variants = target.type === "catalog" ? target.product.variants : target.type === "decor" ? target.variants : [];
  const [variantId, setVariantId] = useState<string | number>(variants[0]?.id ?? "");
  /* Luồng MỚI (Tín lệnh 2026-12-02 22:27): form mua KHÔNG chọn
   * cổng nữa — khách điền phần sản phẩm rồi Tạo đơn, cổng chọn
   * ở MÀN THANH TOÁN sau đó. anyReady chỉ còn để chặn tạo đơn
   * khi MỌI cổng đều đóng (server chặn cùng điều kiện). Decor
   * tính cả PayMeGate từ 2026-12-03 (đã nối qua phiên
   * PurchasePayment — trước đó decor chỉ có 2 cổng kênh Discord
   * chưa cấu hình nên panel báo tạm đóng oan). */
  const anyReady = pay.sepayReady || pay.boltcoinReady || !!pay.paymegateReady;
  const [invite, setInvite] = useState("");
  /* REVIEW SERVER từ invite (Tín lệnh 2026-12-02 22:26): dán
   * link -> tự tra (debounce 700ms + khi rời ô) qua route
   * invite-preview -> thẻ server hiện ngay dưới ô nhập để khách
   * tự xác nhận đúng server; link không tra được -> lỗi ngay tại
   * ô + CHẶN tạo đơn. Route boost-buy vẫn tự tra lại phía
   * server — lớp này là hiển thị + chặn sớm. invSeq chống race
   * khi khách sửa link liên tục (kết quả cũ về sau bị bỏ). */
  type InvState = { st: "idle" | "checking" | "ok" | "err"; forVal: string; data?: any; msg?: string };
  const [inv, setInv] = useState<InvState>({ st: "idle", forVal: "" });
  const invSeq = useRef(0);
  const invRef = useRef(inv);
  invRef.current = inv;
  const checkInvite = useCallback((val: string) => {
    const v = val.trim();
    if (!v) { setInv({ st: "idle", forVal: "" }); return; }
    const seq = ++invSeq.current;
    setInv({ st: "checking", forVal: v });
    api("/api/activity/user/shop/invite-preview", { method: "POST", body: JSON.stringify({ invite: v }) })
      .then((d: any) => { if (invSeq.current === seq) setInv({ st: "ok", forVal: v, data: d.preview }); })
      .catch((e: any) => { if (invSeq.current === seq) setInv({ st: "err", forVal: v, msg: String(e?.data?.message || e?.message || "Không tra được server từ link này.") }); });
  }, [api]);
  useEffect(() => {
    if (target.type !== "boost") return;
    const v = invite.trim();
    if (!v) { setInv({ st: "idle", forVal: "" }); return; }
    const curInv = invRef.current;
    if (curInv.forVal === v && curInv.st !== "idle") return;
    const tm = setTimeout(() => checkInvite(v), 700);
    return () => clearTimeout(tm);
  }, [invite, target.type, checkInvite]);
  const [qtyRaw, setQtyRaw] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const title = target.type === "catalog" ? target.product.name : target.type === "boost" ? target.pkg.name : target.name;
  const selVariant: any = variants.find((v: any) => String(v.id) === String(variantId));
  /* TRƯỜNG TUỲ CHỈNH của gói catalog (Tín lệnh 2026-12-03
   * 19:38): khách điền NGAY trên form mua TRƯỚC khi tạo đơn —
   * đổi gói là làm sạch ô điền (trường thuộc về từng gói). */
  const customFields: CustomFieldDef[] = target.type === "catalog" ? (selVariant?.customFields || []) : [];
  const [custom, setCustom] = useState<Record<string, string>>({});
  useEffect(() => { setCustom({}); }, [variantId]);
  const missingCustom = customFields.filter((f) => f.required && !(custom[f.label] || "").trim());
  const price = target.type === "boost" ? target.pkg.priceVnd : Number(selVariant?.priceVnd ?? selVariant?.price ?? 0);
  /* Số lượng mua (Tín lệnh 2026-12-02: nút −/+ áp cho MỌI loại
   * sản phẩm): trần 10/lượt như server; riêng gói catalog có kho
   * hữu hạn thì trần = số còn trong kho. Server vẫn tự tính tiền
   * theo số lượng ở tầng tạo đơn — số ở đây chỉ để khách chọn.
   * NGOẠI LỆ BOOST (Tín lệnh 2026-12-03 14:42: "boost thì bỏ +-
   * số lượng đi"): số lượng khoá cứng 1 — số boost khách muốn
   * đã chọn bằng cỡ gói/thanh kéo, không nhân thêm bằng số
   * lượng; stepper không render cho boost (qtyBlock = null). */
  const stockCap = target.type === "catalog" && typeof selVariant?.stockCap === "number"
    ? selVariant.stockCap
    : target.type === "catalog" && typeof selVariant?.stockAvailable === "number" && selVariant.stockAvailable > 0
      ? selVariant.stockAvailable
      : 10;
  const maxQty = Math.max(1, Math.min(10, stockCap));
  const qty = target.type === "boost" ? 1 : Math.min(Math.max(1, qtyRaw), maxQty);

  /* MÃ GIẢM GIÁ trong PANEL MUA (Tín lệnh 2026-12-03 20:30 —
   * hàng "Bạn có mã giảm giá?" theo ảnh mẫu; MỞ RỘNG 2026-12-04
   * theo lệnh Tín hỏi lại: áp cho CẢ BA họ, mỗi họ qua ĐÚNG
   * engine mã của nó):
   * - catalog: coupon của bot (createPuniWebOrder /
   *   applyPuniCouponToOrder), xem trước qua coupon-preview.
   * - boost: mã web DiscountCode scope BOOST/kênh WEB, chốt ở
   *   createPuniBoostOrder; xem trước qua promo-preview.
   * - decor: mã DiscountCode scope DECOR/kênh DISCORD (đơn
   *   decor chạy lõi Discord), chốt ở createDiscordPendingOrder
   *   qua buyWebDecorOrder; xem trước qua promo-preview.
   * Luồng: khách nhập mã -> XEM TRƯỚC phía server (kiểm đúng
   * luật của lõi áp mã + tính số giảm cho tổng đang chọn,
   * KHÔNG giữ lượt) -> hộp tóm tắt trừ ngay để khách thấy;
   * tạo đơn gửi kèm couponCode để server áp THẬT bằng chính
   * lõi đó (fail-closed: áp lỗi thì không sinh đơn/trừ tiền
   * sai theo số xem trước). Đổi gói/số lượng làm tổng thay
   * đổi -> tự xem trước lại; mã không còn hợp lệ cho lựa chọn
   * mới thì tự gỡ + báo rõ. */
  const [coupon, setCoupon] = useState<{ code: string; discountVnd: number } | null>(null);
  const [couponErr, setCouponErr] = useState("");
  const couponBusyRef = useRef(false);
  const subtotalNow = price * qty;
  const previewCoupon = useCallback(async (code: string, total: number): Promise<{ code: string; discountVnd: number }> => {
    if (target.type === "catalog") {
      const d = await api("/api/activity/user/shop/coupon-preview", { method: "POST", body: JSON.stringify({ code, totalVnd: total }) });
      return { code: String(d.couponCode || code), discountVnd: Number(d.discountVnd || 0) };
    }
    const d = await api("/api/activity/user/shop/promo-preview", {
      method: "POST",
      body: JSON.stringify({ code, totalVnd: total, scope: target.type === "boost" ? "BOOST" : "DECOR" }),
    });
    return { code: String(d.couponCode || code), discountVnd: Number(d.discountVnd || 0) };
  }, [api, target.type]);
  async function applyCoupon(codeRaw: string) {
    const code = codeRaw.trim();
    if (!code || couponBusyRef.current) return;
    couponBusyRef.current = true;
    setCouponErr("");
    try {
      const p = await previewCoupon(code, subtotalNow);
      setCoupon(p);
      toast.success(t(`Đã áp mã ${p.code} — giảm ${vndExact(p.discountVnd)}`, `Code ${p.code} applied — you save ${vndExact(p.discountVnd)}`));
    } catch (e: any) {
      setCoupon(null);
      const msg = String(e?.data?.message || e?.message || t("Mã giảm giá không dùng được.", "This discount code can't be used."));
      setCouponErr(msg);
      toast.error(msg);
    } finally { couponBusyRef.current = false; }
  }
  function removeCoupon() { setCoupon(null); setCouponErr(""); }
  const couponRef = useRef(coupon);
  couponRef.current = coupon;
  useEffect(() => {
    if (!couponRef.current) return;
    const cur = couponRef.current;
    const tm = setTimeout(() => {
      previewCoupon(cur.code, subtotalNow)
        .then((p) => { if (couponRef.current?.code === cur.code) setCoupon(p); })
        .catch(() => {
          if (couponRef.current?.code === cur.code) {
            setCoupon(null);
            const msg = t("Mã giảm giá không còn áp dụng được cho lựa chọn hiện tại — đã gỡ mã.", "The discount code no longer applies to the current selection — it has been removed.");
            setCouponErr(msg);
            toast.warning(msg);
          }
        });
    }, 450);
    return () => clearTimeout(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtotalNow, variantId, target.type]);

  /* THÊM VÀO GIỎ HÀNG (Tín lệnh 2026-12-02 23:28): nút phụ
   * dưới nút Tạo đơn ở MỌI form mua (Premium/Boost/Decor) —
   * thêm ĐÚNG biến thể/gói + số lượng đang chọn vào giỏ, khách
   * Ở LẠI trang (không chuyển trang; phản hồi = nút đổi trạng
   * thái "Đã thêm" + toast/badge giỏ của chrome). Gói Boost
   * vào giỏ KHÔNG kèm invite: giỏ hỏi 1 link invite chung lúc
   * thanh toán giỏ (đúng cơ chế giỏ sẵn có cho món Boost). */
  const [added, setAdded] = useState(false);
  const addedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (addedTimer.current) clearTimeout(addedTimer.current); }, []);
  function addToCart(button: HTMLButtonElement) {
    if (target.type === "boost") {
      if (target.pkg.outOfStock) { setErr(t("Gói boost này đang tạm hết hàng — quay lại sau ít phút nhé.", "This boost package is temporarily out of stock — check back shortly.")); return; }
      cart.addItem({ kind: "boost", name: target.pkg.name, packageId: target.pkg.id, priceVnd: target.pkg.priceVnd, qty });
    } else {
      if (!selVariant) return;
      if (target.type === "decor" && selVariant.outOfStock) { setErr(t("Món trang trí này đang tạm hết hàng — quay lại sau ít phút nhé.", "This decor item is temporarily out of stock — check back shortly.")); return; }
      if (target.type === "catalog") {
        if (variantOut(selVariant) || stockCap <= 0) return;
        cart.addItem({ kind: "catalog", maxQty, name: `${target.product.name} · ${selVariant.name}`, variantId: selVariant.id, priceVnd: price, qty, customFields: customFields.length ? customFields : undefined, custom: customFields.length ? custom : undefined });
      } else {
        cart.addItem({ kind: "decor", name: `${target.name} · ${selVariant.name}`, variantId: Number(selVariant.id), priceVnd: price, qty });
      }
    }
    setAdded(true);
    cartFeedback(button);
    if (addedTimer.current) clearTimeout(addedTimer.current);
    addedTimer.current = setTimeout(() => setAdded(false), 1800);
  }

  async function submit() {
    if (busy) return;
    if (target.type === "catalog" && missingCustom.length > 0) {
      setErr(t(`Thiếu thông tin bắt buộc: ${missingCustom.map((f) => f.label).join(", ")} — điền vào ô thông tin bên trên rồi tạo đơn nhé.`, `Missing required info: ${missingCustom.map((f) => f.label).join(", ")} — fill in the fields above first.`));
      return;
    }
    if (target.type === "boost" && target.pkg.outOfStock) { setErr(t("Gói boost này đang tạm hết hàng — quay lại sau ít phút nhé.", "This boost package is temporarily out of stock — check back shortly.")); return; }
    if (target.type === "decor" && selVariant?.outOfStock) { setErr(t("Món trang trí này đang tạm hết hàng — quay lại sau ít phút nhé.", "This decor item is temporarily out of stock — check back shortly.")); return; }
    if (target.type === "boost") {
      const v = invite.trim();
      if (!v) { setErr(t("Hãy nhập link invite server Discord.", "Enter your Discord server invite link.")); return; }
      // Chưa review được server của ĐÚNG link hiện tại thì chưa
      // cho tạo đơn: lỗi đã tra -> hiện lại lỗi đó; đang tra/chưa
      // tra -> kích tra ngay + nhắc khách chờ thẻ xác nhận.
      if (inv.st === "err" && inv.forVal === v) { setErr(inv.msg || t("Link invite chưa dùng được — kiểm tra lại link nhé.", "This invite link can't be used — please check it.")); return; }
      if (inv.st !== "ok" || inv.forVal !== v) {
        setErr(t("Đang kiểm tra server từ link invite — chờ thẻ xác nhận server hiện ra rồi bấm Tạo đơn lại nhé.", "Checking the server from your invite link — wait for the server card to appear, then create the order."));
        checkInvite(v);
        return;
      }
    }
    setBusy(true); setErr("");
    try {
      let d: any;
      // KHÔNG gửi payMethod/method nữa: đơn tạo ở trạng thái chờ
      // thanh toán CHƯA chọn cổng; màn thanh toán chọn sau.
      if (target.type === "catalog") {
        d = await api("/api/activity/user/shop/buy", { method: "POST", body: JSON.stringify({ variantId, quantity: qty, custom: customFields.length ? custom : undefined, couponCode: coupon ? coupon.code : undefined }) });
        toast.flash("success", t("Đặt hàng thành công", "Order placed successfully"));
        onPay(payViewFromOrder(d.order, "catalog"));
      } else if (target.type === "boost") {
        d = await api("/api/activity/user/shop/boost-buy", { method: "POST", body: JSON.stringify({ packageId: target.pkg.id, invite: invite.trim(), quantity: qty, couponCode: coupon ? coupon.code : undefined }) });
        toast.flash("success", t("Đặt hàng thành công", "Order placed successfully"));
        onPay(payViewFromOrder(d.order, "boost"));
      } else {
        d = await api("/api/activity/user/shop/decor/buy", { method: "POST", body: JSON.stringify({ variantId: Number(variantId), qty, couponCode: coupon ? coupon.code : undefined }) });
        toast.flash("success", t("Đặt hàng thành công", "Order placed successfully"));
        onPay(payViewFromOrder(d.order, "decor"));
      }
    } catch (e: any) {
      setErr(String(e?.data?.message || e?.message || t("Chưa tạo được đơn — thử lại sau ít phút nhé.", "Could not create the order — try again shortly.")));
    } finally { setBusy(false); }
  }

  return {
    t, lang: cart.lang, variants, variantId, setVariantId, anyReady,
    invite, setInvite, inv, invRef, checkInvite,
    qtyRaw, setQtyRaw, qty, busy, err, title, selVariant, price, maxQty,
    added, addToCart, submit,
    customFields, custom, setCustom, missingCustom,
    coupon, couponErr, applyCoupon, removeCoupon,
  };
}

type BuyNowPanelProps = { api: Api; target: BuyTarget; pay: PayCfg; onPay: (p: PayView) => void; onClose: () => void; pageMode?: boolean; noReviews?: boolean; hubMode?: boolean; actions?: BuyActions; /** Bố cục trang chi tiết CÔNG KHAI theo mockup khotaikhoan (redesign 2026-12-04): dòng tóm tắt gói đã chọn + lưới ô chọn gói/thời hạn kiểu vòng 5 + nút navy + hàng tin cậy. Mini App KHÔNG truyền -> giữ nguyên panel cũ. */ pubMode?: boolean };

export function BuyNowPanel(props: BuyNowPanelProps) {
  if (props.actions) return <BuyNowPanelInner {...props} a={props.actions} />;
  return <BuyNowPanelOwn {...props} />;
}

function BuyNowPanelOwn(props: BuyNowPanelProps) {
  const a = useBuyActions(props.api, props.target, props.pay, props.onPay);
  return <BuyNowPanelInner {...props} a={a} />;
}

function BuyNowPanelInner({ api, target, pay, onPay, onClose, pageMode, noReviews, hubMode, pubMode, a }: BuyNowPanelProps & { a: BuyActions }) {
  const { t, lang, variants, variantId, setVariantId, anyReady, invite, setInvite, inv, invRef, checkInvite, qty, setQtyRaw, busy, err, title, selVariant, price, maxQty, added, addToCart, submit, customFields, custom, setCustom, coupon, couponErr, applyCoupon, removeCoupon } = a;
  /* UI cục bộ của hàng MÃ GIẢM GIÁ (thu/mở + ô nhập) — trạng
   *  thái mã đã áp nằm ở hook dùng chung (a.coupon). */
  const inviteId = useId();
  const [couponOpen, setCouponOpen] = useState(false);
  const [couponInput, setCouponInput] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const onApplyCoupon = async () => {
    if (couponBusy || !couponInput.trim()) return;
    setCouponBusy(true);
    await applyCoupon(couponInput);
    setCouponBusy(false);
  };

  const inviteBlock = target.type === "boost" ? (
    <div className="mt-3">
      <label htmlFor={inviteId} style={{ fontSize: 13, fontWeight: 700, color: MUTED, display: "block", marginBottom: 6 }}>{t("Link invite server Discord (bắt buộc)", "Discord server invite link (required)")}</label>
      <input
        id={inviteId} aria-label={t("Link invite server Discord (bắt buộc)", "Discord server invite link (required)")}
        aria-invalid={inv.st === "err" && inv.forVal === invite.trim()}
        value={invite}
        onChange={(e) => setInvite(e.target.value)}
        onBlur={() => { const v = invite.trim(); if (v && !(invRef.current.forVal === v && invRef.current.st === "ok")) checkInvite(v); }}
        placeholder="https://discord.gg/..."
        className="w-full"
        style={{ border: `1px solid ${inv.st === "err" && inv.forVal === invite.trim() ? "#E3A49D" : LINE}`, borderRadius: 12, padding: "11px 13px", fontSize: 14 }}
      />
      {/* THẺ REVIEW SERVER: hiện ngay khi tra xong để khách
          tự xác nhận đúng server trước khi tạo đơn. */}
      {inv.st === "checking" && inv.forVal === invite.trim() && (
        <p className="mt-2 flex items-center gap-2" style={{ fontSize: 12.5, color: MUTED, fontWeight: 600 }}>
          <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-200" style={{ borderTopColor: "#0B8BD4" }} />
          {t("Đang kiểm tra server…", "Checking server…")}
        </p>
      )}
      {inv.st === "ok" && inv.data && inv.forVal === invite.trim() && (
        <div className="mt-2.5 flex items-center gap-3 rounded-2xl px-3.5 py-3" style={{ background: "#F4FBF9", border: "1px solid #CFEAE2" }}>
          {inv.data.iconUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={inv.data.iconUrl} alt="" className="shrink-0" style={{ width: 46, height: 46, borderRadius: 14, objectFit: "cover" }} />
          ) : (
            <span className="grid shrink-0 place-items-center text-white" style={{ width: 46, height: 46, borderRadius: 14, background: CORAL, fontSize: 15, fontWeight: 900 }}>{guildInitials(inv.data.guildName)}</span>
          )}
          <div className="min-w-0">
            <p className="truncate" style={{ fontSize: 14.5, fontWeight: 800, lineHeight: 1.3 }}>{inv.data.guildName}</p>
            {(inv.data.memberCount != null || inv.data.presenceCount != null) && (
              <p style={{ fontSize: 12.5, color: MUTED, fontWeight: 600, marginTop: 2 }}>
                {[inv.data.memberCount != null ? `${fmtNum(inv.data.memberCount)} ${t("thành viên", "members")}` : null,
                  inv.data.presenceCount != null ? `${fmtNum(inv.data.presenceCount)} ${t("đang online", "online")}` : null].filter(Boolean).join(" · ")}
              </p>
            )}
            {inv.data.boostCount != null && (
              <p style={{ fontSize: 12.5, fontWeight: 700, color: "#078A77", marginTop: 1 }}>
                {inv.data.boostCount} boost {t("hiện tại", "so far")}{inv.data.boostLevel > 0 ? ` · Level ${inv.data.boostLevel}` : ""}
              </p>
            )}
          </div>
        </div>
      )}
      {inv.st === "err" && inv.forVal === invite.trim() && (
        <p className="mt-2 rounded-xl px-3 py-2" style={{ background: "#FDECEA", color: "#B3261E", fontSize: 12.5, fontWeight: 600, lineHeight: 1.5 }}>{inv.msg}</p>
      )}
      <p style={{ fontSize: 12.5, color: MUTED, marginTop: 6, lineHeight: 1.5 }}>{target.pkg.boosts} boost · {target.pkg.months} {t("tháng", "month(s)")}</p>
    </div>
  ) : null;
  /* KHỐI TRƯỜNG TUỲ CHỈNH của gói catalog (Tín lệnh 2026-12-03
   * 19:38): khách điền TRƯỚC khi tạo đơn — dữ liệu đi kèm đơn
   * ngay lúc tạo (server kiểm lại trường bắt buộc), đơn đủ
   * thông tin thì bot không phải ping hỏi sau thanh toán. */
  /* KHỐI "THÔNG TIN ORDER" (Tín lệnh 2026-12-03 20:30 theo
   * ảnh mẫu): tiêu đề khối + các ô nhập theo đúng định nghĩa
   * trường tuỳ chỉnh của gói; gói KHÔNG có trường tuỳ chỉnh
   * thì customBlock = null — ẩn hẳn cả khối, không để khung
   * trống. */
  const customBlock = target.type === "catalog" && customFields.length > 0 ? (
    <div className="mt-4">
      <p style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>{t("Thông tin Order", "Order information")}</p>
      <div className="grid gap-2.5">
      {customFields.map((f) => (
        <div key={f.label}>
          <CustomFieldLabel def={f} muted={MUTED} en={lang === "en"} fontSize={12} />
          <CustomFieldInput
            def={f}
            value={custom[f.label] || ""}
            onChange={(val) => setCustom({ ...custom, [f.label]: val })}
            line={LINE}
            en={lang === "en"}
          />
        </div>
      ))}
      </div>
    </div>
  ) : null;
  /* Bộ chọn SỐ LƯỢNG dạng THANH NGANG RỘNG (Tín lệnh
   * 2026-12-03 20:30 theo ảnh mẫu — thay stepper nút tròn nhỏ
   * cũ): nhãn trái, thanh [− | số giữa | +] chiếm hết phần
   * ngang còn lại. BOOST vẫn KHÔNG có số lượng (qtyBlock =
   * null, qty khoá 1 như luật hiện hành). */
  const qtyBlock = target.type === "boost" ? null : (
  <KkQtyBar
    label={t("Số lượng", "Quantity")}
    minusLabel={t("Giảm số lượng", "Decrease quantity")}
    plusLabel={t("Tăng số lượng", "Increase quantity")}
    minusDisabled={qty <= 1}
    plusDisabled={qty >= maxQty}
    onMinus={() => setQtyRaw(qty - 1)}
    onPlus={() => setQtyRaw(qty + 1)}
    center={<b className="num grid place-items-center" style={{ flex: "1 1 0", minWidth: 0, fontSize: 16, borderLeft: `1px solid ${LINE}`, borderRight: `1px solid ${LINE}` }}>{qty}</b>}
  />
  );
  /* ---- CỤM THEO ẢNH MẪU (Tín lệnh 2026-12-03 20:30): hàng
   * mã giảm thu/mở -> hộp Tạm tính/Tổng cộng -> thanh kho ->
   * hàng nút [Đặt hàng ngay | nút vuông thêm giỏ]. ---- */
  /* Trạng thái bán của lựa chọn hiện tại (3 trạng thái Phần
   * 1): catalog theo cờ soldOut server đã tính theo kiểu
   * giao ở lib/shop-catalog (catalog); boost theo phân loại
   * nguồn cung server đã tính (stockState, thiếu thì suy từ
   * outOfStock); decor theo cổng số dư SubSavr của gói đang
   * chọn (lib/subsavr-gate — server gắn outOfStock vào từng
   * gói, tầng tạo đơn chặn cùng điều kiện; trước đây decor
   * không có tín hiệu này nên nguồn hết tiền mà panel vẫn
   * báo còn hàng). */
  const panelState: StockState = target.type === "boost"
    ? (target.pkg.stockState ?? (target.pkg.outOfStock ? "out" : "in"))
    : target.type === "catalog"
      ? (variantOut(selVariant) ? "out" : "in")
      : target.type === "decor"
        ? (selVariant?.outOfStock ? "out" : "in")
        : "in";
  const subtotal = price * qty;
  const couponDiscount = coupon ? Math.min(coupon.discountVnd, subtotal) : 0;
  const grandTotal = subtotal - couponDiscount;
  /* Hàng MÃ GIẢM GIÁ thu/mở như mẫu (icon vé + chevron): CẢ
   * BA họ (catalog = coupon bot; boost/decor = mã web theo
   * scope — xem khối comment ở hook). Đã áp: hiện mã + số
   * giảm + nút bỏ mã ngay trong hàng. */
  const couponBlock = (
    <div className="mt-4">
      <KkCouponHeader
        open={couponOpen}
        onToggle={() => setCouponOpen((v) => !v)}
        label={coupon ? `${t("Mã giảm giá", "Discount code")}: ${coupon.code}` : t("Bạn có mã giảm giá?", "Have a discount code?")}
        discountNode={coupon ? <b style={{ color: "#12703C", fontSize: 13.5 }}>−{vnd(coupon.discountVnd)}</b> : null}
      />
      {couponOpen && (
        <div className="mt-2.5">
          {coupon ? (
            <KkCouponAppliedRow
              text={<>{t("Đã áp mã", "Applied code")} {coupon.code} — {t("giảm", "save")} {vnd(coupon.discountVnd)}</>}
              removeLabel={t("Bỏ mã", "Remove")}
              onRemove={removeCoupon}
            />
          ) : (
            <div className="flex gap-2">
              <input
                aria-label={t("Mã giảm giá", "Discount code")}
                aria-invalid={!!couponErr}
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void onApplyCoupon(); } }}
                placeholder={t("Nhập mã giảm giá", "Enter discount code")}
                className="w-full"
                style={{ flex: "1 1 0", minWidth: 0, border: `1px solid ${LINE}`, borderRadius: 12, padding: "11px 13px", fontSize: 14, textTransform: "uppercase" }}
              />
              <button type="button" onClick={() => void onApplyCoupon()} aria-busy={couponBusy} disabled={couponBusy || !couponInput.trim()} className="shrink-0 text-white disabled:opacity-50" style={{ border: "none", borderRadius: 12, padding: "0 18px", fontSize: 14, fontWeight: 700, background: pubMode ? KK_BTN_BG : CORAL, color: "#fff", cursor: "pointer", fontFamily: "inherit" }}>
                {couponBusy ? t("Đang kiểm…", "Checking…") : t("Áp dụng", "Apply")}
              </button>
            </div>
          )}
          {couponErr ? <p role="alert" className="mt-2 rounded-xl px-3 py-2" style={{ background: "#FDECEA", color: "#B3261E", fontSize: 12.5, fontWeight: 600, lineHeight: 1.5 }}>{couponErr}</p> : null}
        </div>
      )}
    </div>
  );
  /* Hộp TÓM TẮT GIÁ như mẫu: Tạm tính -> (Giảm giá) -> kẻ đứt
   * nét -> Tổng cộng (số đỏ đậm). */
  const summaryBox = (
    <KkSummaryBox
      rows={[
        { label: t("Tạm tính", "Subtotal"), value: vnd(subtotal) },
        ...(couponDiscount > 0 && coupon ? [{ label: <>{t("Giảm giá", "Discount")} ({coupon.code})</>, value: `−${vnd(couponDiscount)}`, green: true }] : []),
      ]}
      totalLabel={t("Tổng cộng", "Total")}
      totalNode={vnd(grandTotal)}
    />
  );
  /* Thanh KHO/TÌNH TRẠNG (nền nhạt theo trạng thái + icon
   * hộp): Tín lệnh 2026-12-03 21:34 — khách KHÔNG được thấy
   * con số tồn kho còn lại nữa. Catalog trước đây thanh này
   * chỉ chứa đúng con số "Kho hàng: N sản phẩm" -> gỡ cả
   * thanh cho catalog. Boost/decor thanh này chỉ hiện dòng
   * TÌNH TRẠNG chữ (3 trạng thái Phần 1, không kèm con số)
   * -> giữ nguyên. Logic chặn vượt tồn kho (stockCap/maxQty)
   * phía sau KHÔNG đổi. */
  const stockTint = panelState === "in"
    ? { bg: "#E5F5EC", fg: "#12703C" }
    : panelState === "paused"
      ? { bg: "#FEF3E2", fg: "#B54708" }
      : { bg: "#FDECEA", fg: "#B3261E" };
  const stockBar = target.type === "catalog" ? null : (
    <div className="mt-3.5 flex items-center gap-2.5" style={{ background: stockTint.bg, color: stockTint.fg, borderRadius: 14, padding: "12px 14px", fontSize: 14, fontWeight: 700 }}>
      <span aria-hidden="true" style={{ display: "inline-flex" }}><Svg d={IC.box} size={19} /></span>
      <span>{t("Tình trạng:", "Status:")} {panelState === "in" ? t("Còn hàng", "In stock") : panelState === "paused" ? t("Tạm ngưng", "Paused") : t("Hết hàng", "Out of stock")}</span>
    </div>
  );
  return (
    <>
    <section data-santa-platform="self" className="rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}`, boxShadow: "0 2px 4px rgba(16,16,20,.04),0 20px 44px -16px rgba(16,16,20,.16)" }}>
      {/* Chế độ TRANG CHI TIẾT (pageMode): trang đã có tên sản
          phẩm + nút quay lại riêng nên panel KHÔNG lặp lại hàng
          tiêu đề "Mua ngay:" + nút đóng — chỉ còn FORM mua. */}
      {!pageMode && (
      <div className="flex items-start justify-between gap-3">
        <p style={{ fontSize: 16.5, fontWeight: 800 }}>{t("Mua ngay:", "Buy now:")} {title}</p>
        <button type="button" onClick={onClose} aria-label={t("Đóng", "Close")} className="grid shrink-0 place-items-center bg-white" style={{ width: 38, height: 38, borderRadius: 12, boxShadow: `inset 0 0 0 1px ${LINE}` }}>
          <Svg d={IC.x} size={17} />
        </button>
      </div>
      )}
      {/* CHỌN GÓI (Tín lệnh 2026-12-03 21:37 + 21:39 kèm ảnh mẫu
          Figma Edu): TAG ĐEN pill "<tên gói> · <giá>" ở đầu panel
          ĐÃ GỠ hẳn. CATALOG: mỗi gói là 1 HÀNG ngang như mẫu —
          thumb bìa gói + tên gói + dòng giao hàng (icon sét CSS +
          "Giao ngay" khi gói còn hàng vì catalog giao tự động từ
          kho ngay sau thanh toán; hết hàng hiện "Hết hàng" đỏ và
          khoá chọn) + GIÁ của chính gói đó bên phải; hàng đang
          chọn viền xanh nổi bật. Giá KHÔNG còn ở card tên — giá
          theo gói nằm tại đây và Tạm tính/Tổng cộng cập nhật theo
          gói đang chọn qua setVariantId như cũ. DECOR: món thường
          chỉ 1 gói -> ẩn hẳn selector; nhiều gói thì chip nhẹ
          (bỏ nền đen khi chọn -> tint xanh ngọc + viền xanh).
          BOOST không qua khối này (gói chọn ở thanh kéo riêng). */}
      {/* pubMode: DÒNG TÓM TẮT gói đang chọn ở ĐẦU khung mua
        * (thumb bìa + tên gói + giá đỏ) — đúng mockup. CHỈ
        * Premium catalog: Boost + Trang trí ĐÃ GỠ dòng này
        * (Tín lệnh 2026-12-04 13:54 — hai họ đó không có
        * "gói" kiểu catalog, thẻ tóm tắt là thừa). */}
      {pubMode && target.type === "catalog" ? (
        /* Thumbnail bìa trước tên ĐÃ GỠ (Tín lệnh 2026-12-04
           14:03): dòng tóm tắt chỉ còn TÊN + GIÁ. */
        <KkSelectedRow
          line={selVariant?.name ? `${title} · ${selVariant.name}` : title}
          selectedLabel={t("Đã chọn", "Selected")}
          priceNode={vnd(price)}
        />
      ) : null}
      {target.type === "catalog" && variants.length > 0 && pubMode && (
        <div>
          <KkPlanGrid label={t("Loại gói:", "Plan type:")}>
            {variants.map((v: any) => {
              const on = String(v.id) === String(variantId);
              const out = variantOut(v);
              return (
                <KkPlanCell
                  key={String(v.id)}
                  name={v.name}
                  outLabel={out ? ` · ${t("Hết hàng", "Out of stock")}` : null}
                  priceNode={vnd(v.priceVnd ?? v.price)}
                  selected={on}
                  disabled={out}
                  onClick={() => setVariantId(v.id)}
                />
              );
            })}
          </KkPlanGrid>
          {target.product.description ? (
            <div style={{ marginTop: 12, border: "1.5px dashed #F2B544", background: "#FFFBEB", borderRadius: 12, padding: "11px 13px", fontSize: 13, lineHeight: 1.55, color: "#5B4A1F" }}>{target.product.description}</div>
          ) : null}
        </div>
      )}
      {target.type === "catalog" && variants.length > 0 && !pubMode && (
        <div className="mt-3 flex flex-col gap-2">
          {variants.map((v: any) => {
            const on = String(v.id) === String(variantId);
            const out = variantOut(v);
            return (
              <button key={String(v.id)} type="button" disabled={out} onClick={() => setVariantId(v.id)} className="flex w-full items-center gap-3 text-left disabled:opacity-50" style={{ padding: "10px 12px", borderRadius: 14, border: "none", background: on ? "#F2F9FD" : "#fff", boxShadow: `inset 0 0 0 ${on ? "1.5px #0B8BD4" : `1px ${LINE}`}`, cursor: out ? "not-allowed" : "pointer", fontFamily: "inherit" }}>
                <span className="pap-cover relative block shrink-0 overflow-hidden" style={{ width: 52, height: 52, borderRadius: 12 }}>
                  <PubCover kind={(target as any).product?.cover ?? "premium"} title={v.name} uid={`buy-${(target as any).product?.id ?? "p"}-${v.id}`} />
                </span>
                <span className="min-w-0" style={{ flex: "1 1 0" }}>
                  <span className="block truncate" style={{ fontSize: 14, fontWeight: 700, color: INK }}>{v.name}</span>
                  {out ? (
                    <span className="block" style={{ fontSize: 12, fontWeight: 600, color: "#B3261E", marginTop: 2 }}>{t("Hết hàng", "Out of stock")}</span>
                  ) : (
                    <span className="flex items-center gap-1" style={{ fontSize: 12, fontWeight: 600, color: "#12703C", marginTop: 2 }}>
                      <Svg d={IC.bolt} size={12} fill />
                      {t("Giao ngay", "Instant delivery")}
                    </span>
                  )}
                </span>
                <b className="shrink-0" style={{ fontSize: 14.5, fontWeight: 800, color: INK }}>{vnd(v.priceVnd ?? v.price)}</b>
              </button>
            );
          })}
        </div>
      )}
      {/* DECOR ở trang CÔNG KHAI (pubMode): KHÔNG còn lưới ô
        * chọn gói "Loại gói" (Tín lệnh 2026-12-04 14:01 —
        * Trang trí không có phần chọn gói; panel chỉ còn số
        * lượng + Thông tin Order nếu có). Gói đích = biến thể
        * mặc định duy nhất của món như dữ liệu hiện hành.
        * Chip chọn gói bên dưới CHỈ còn cho Mini App
        * (!pubMode) như cũ. */}
      {target.type === "decor" && variants.length > 1 && !pubMode && (
        <div className="mt-3 flex flex-wrap gap-2">
          {variants.map((v: any) => {
            const on = String(v.id) === String(variantId);
            const out = !!v.outOfStock;
            return (
              <button key={String(v.id)} type="button" disabled={out} onClick={() => setVariantId(v.id)} style={{ padding: "9px 14px", borderRadius: 999, fontSize: 13, fontWeight: 700, border: "none", background: on ? "#E6F7F4" : "#fff", color: out ? "#B3261E" : on ? "#078A77" : INK, boxShadow: `inset 0 0 0 ${on ? "1.5px #0B8BD4" : `1px ${LINE}`}`, cursor: out ? "not-allowed" : "pointer", fontFamily: "inherit", opacity: out ? 0.55 : 1 }}>
                {v.name} · {out ? t("Tạm hết hàng", "Temporarily out of stock") : vnd(v.priceVnd ?? v.price)}
              </button>
            );
          })}
        </div>
      )}
      {/* THỨ TỰ THEO ẢNH MẪU (Tín lệnh 2026-12-03 20:30):
          số lượng -> Thông tin Order -> mã giảm -> tóm tắt
          -> kho -> nút. Boost: khối invite thay vị trí đầu
          (boost không có số lượng/trường tuỳ chỉnh; mã giảm
          có từ 2026-12-04 cho cả 3 họ). */}
      {inviteBlock}
      {qtyBlock}
      {customBlock}
      {couponBlock}
      {summaryBox}
      {stockBar}
      {err && <p className="mt-3 rounded-xl px-3 py-2" style={{ background: "#E6F7F4", color: "#B3261E", fontSize: 13, fontWeight: 600 }}>{err}</p>}
      {!anyReady && (
        <p className="mt-4 rounded-xl px-3.5 py-2.5" style={{ background: "#FBF3DF", color: "#7A6414", fontSize: 13, fontWeight: 600 }}>
          {t("Đường thanh toán cho mục này đang tạm đóng — quay lại sau ít phút nhé.", "Payment for this item is temporarily closed — check back shortly.")}
        </p>
      )}
      {/* Câu thông báo "Tạo đơn xong bạn sẽ chọn phương thức
          thanh toán (...) ở bước tiếp theo" ĐÃ GỠ hẳn (Tín lệnh
          2026-12-03 18:22) — luồng tạo đơn -> checkout giữ
          nguyên, chỉ bỏ dòng chữ. */}
      {(target.type === "boost" && target.pkg.outOfStock) || (target.type === "decor" && panelState === "out") ? (
        <div className="mt-4 w-full" style={{ textAlign: "center", padding: "12px 0", borderRadius: 14, fontSize: 14.5, fontWeight: 800, color: panelState === "paused" ? "#B54708" : "#B3261E", background: panelState === "paused" ? "#FEF3E2" : "#FDECEA" }}>{panelState === "paused" ? t("Tạm ngưng", "Paused") : t("Tạm hết hàng", "Temporarily out of stock")}</div>
      ) : (
      <>
      {/* HÀNG NÚT THEO ẢNH MẪU (Tín lệnh 2026-12-03 20:30 —
       * THAY hàng 2 nút ngang đều nhau của lệnh 19:17): nút
       * chính RỘNG "Đặt hàng ngay" có icon TIA SÉT (zap)
       * RIÊNG của hành động đặt hàng (Tín lệnh 2026-12-04
       * 21:17 — thay lệnh 20:28 bỏ icon vì icon giỏ trùng
       * nút thêm giỏ; icon giỏ CHỈ còn ở nút vuông thêm
       * giỏ) (ĐÚNG hành
       * động mua ngay hiện hành: submit tạo đơn ->
       * /checkout/<mã>; KHÔNG in số tiền trên nút vì tổng đã
       * nằm ở hộp Tổng cộng phía trên) + nút VUÔNG chỉ-icon
       * thêm-vào-giỏ (icon giỏ có dấu +) ngay bên phải; thêm
       * xong nút vuông chuyển dấu tích xanh 1,8s như trước. */}
      <div className="mt-4 flex gap-2.5">
        <button type="button" onClick={submit} aria-busy={busy} disabled={busy || !anyReady} className="flex items-center justify-center gap-2 text-white disabled:opacity-50" style={{ flex: "1 1 0", minWidth: 0, background: pubMode ? KK_BTN_BG : CORAL, color: "#fff", border: "none", borderRadius: 14, padding: "13px 0", fontWeight: 800, fontSize: 15.5, cursor: "pointer", fontFamily: "inherit" }}>
          {busy ? t("Đang tạo đơn…", "Creating order…") : (<><Svg d={IC.zap} size={18} fill />{t("Đặt hàng ngay", "Order now")}</>)}
        </button>
        <button type="button" onClick={(e) => addToCart(e.currentTarget)} disabled={target.type === "catalog" && (!selVariant || variantOut(selVariant) || selVariant.stockCap === 0)} data-cart-added={added} aria-label={added ? t("Đã thêm vào giỏ hàng", "Added to cart") : t("Thêm vào giỏ hàng", "Add to cart")} title={added ? t("Đã thêm vào giỏ hàng", "Added to cart") : t("Thêm vào giỏ hàng", "Add to cart")} className="grid shrink-0 place-items-center transition-colors" style={{ width: 52, borderRadius: 14, background: added ? "#E5F5EC" : "#fff", border: "none", boxShadow: `inset 0 0 0 1.5px ${added ? "#9FD4B4" : pubMode ? KK_BLUE_BRIGHT : LINE}`, color: added ? "#12703C" : pubMode ? KK_BLUE_BRIGHT : INK, cursor: "pointer" }}>
          <Svg d={added ? IC.check : IC.cartPlus} size={21} />
        </button>
      </div>
      {/* pubMode: HÀNG TIN CẬY 3 ô cuối panel (đúng mockup) —
       * câu chữ trung thực theo đường fulfil của từng họ. */}
      {pubMode ? (
        <KkTrustRow
          cells={[
            { icon: <Svg d={IC.clock} size={14} />, text: target.type === "catalog" ? t("Xử lý tối đa 24 giờ", "Processed within 24 hours") : t("Giao tự động 2–5 phút", "Auto delivery in 2–5 min") },
            { icon: <Svg d={IC.ticket} size={14} />, text: t("Bảo hành qua ticket", "Warranty via ticket") },
            { icon: <Svg d={IC.spark} size={14} />, text: t("Hỗ trợ trong Discord", "Support on Discord") },
          ]}
        />
      ) : null}
      </>
      )}
    </section>
    {/* Đánh giá của khách hàng cho đúng sản phẩm/gói này (decor mua từ
        chi tiết món thì đánh giá chung nằm ở trang danh sách bộ). */}
    {!noReviews && target.type === "catalog" && <ReviewsBlock api={api} scope="product" productId={String(target.product.id)} />}
    {!noReviews && target.type === "boost" && <ReviewsBlock api={api} scope="boost" />}
    </>
  );
}

/* ---------- Mảnh UI dùng chung (v10) ---------- */

/** Nút QUAY LẠI dạng link nhẹ: KHÔNG khung/không viền/không hộp —
 *  chỉ mũi tên + chữ, hover ngả xanh ngọc và mũi tên nhích trái
 *  (Tín lệnh 2026-12-01: bỏ khung quanh nút quay lại). */
function BackLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="group inline-flex items-center gap-1.5 transition-colors hover:text-[#0B8BD4]" style={{ fontSize: 14, fontWeight: 700, color: "#3D3D42", padding: "6px 2px", height: 40, background: "transparent", border: "none" }}>
      <span className="inline-flex transition-transform group-hover:-translate-x-0.5"><Svg d={IC.back} size={16} /></span>
      {children}
    </button>
  );
}

/** NÚT CHÂN THẺ kiểu A (redesign 2026-12-03 — thay hàng link
 *  "Xem chi tiết →" toàn bề ngang của bản cũ theo ĐÚNG mẫu A đã
 *  duyệt): nút nhỏ cao 29px bo 8px nằm cùng hàng với GIÁ —
 *  gradient cho CTA mua (Premium/Boost còn hàng), ghost viền
 *  ink cho "Chi tiết" (Trang trí), xám tĩnh cho "Hết hàng".
 *  Mọi nút vẫn chỉ MỞ TRANG CHI TIẾT của đúng sản phẩm đó (mua/
 *  giỏ/thử đồ làm bên trong chi tiết như luật cũ); riêng thẻ hết
 *  hàng: nút xám là NHÃN tĩnh, đường vào chi tiết nằm ở bìa —
 *  khách vẫn xem được chi tiết, tầng tạo đơn tự chặn mua. */
function CardAction({ label, variant, onClick }: { label: string; variant: "primary" | "ghost" | "off"; onClick?: () => void }) {
  const base: React.CSSProperties = { height: 29, padding: "0 11px", borderRadius: 8, fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none", whiteSpace: "nowrap" };
  if (variant === "off") {
    return <span style={{ ...base, background: "#EDF1F4", color: "#93A5B5" }}>{label}</span>;
  }
  if (variant === "ghost") {
    return <button type="button" onClick={onClick} style={{ ...base, background: "#fff", color: INK, border: "none", boxShadow: "inset 0 0 0 1.5px #131A22", cursor: "pointer" }}>{label}</button>;
  }
  return <button type="button" onClick={onClick} style={{ ...base, background: CORAL, color: "#fff", border: "none", cursor: "pointer" }}>{label}</button>;
}

/** Hàng chân thẻ A: GIÁ trái + nút phải, thay cho giá lớn +
 *  hàng link chi tiết xếp dọc của bản cũ. Hàng này luôn GHIM
 *  SÁT ĐÁY card (margin-top:auto trong thân flex column) để
 *  nút mọi card cùng hàng thẳng hàng. price = null -> hàng
 *  chỉ còn NÚT nằm sát phải (2 card GHIM trang chủ từ lệnh 21:49:
 *  khoảng giá đã chuyển lên dòng phụ dưới tên, đáy card
 *  không lặp lại giá nữa). */
function CardFoot({ price, label, variant, onClick }: { price: ReactNode; label: string; variant: "primary" | "ghost" | "off"; onClick?: () => void }) {
  if (price === null) {
    return (
      <div className="mt-auto flex items-center justify-end gap-2" style={{ paddingTop: 10 }}>
        <CardAction label={label} variant={variant} onClick={onClick} />
      </div>
    );
  }
  return (
    <div className="mt-auto flex items-center justify-between gap-2" style={{ paddingTop: 10 }}>
      <b style={{ fontSize: 15, fontWeight: 800, color: INK, letterSpacing: "-.01em", minWidth: 0 }}>{price}</b>
      <CardAction label={label} variant={variant} onClick={onClick} />
    </div>
  );
}

/** THÂN THẺ CÔNG KHAI theo mockup khotaikhoan vòng 6+7
 * (redesign 2026-12-04 — CHỈ dùng khi headerSearch, tức bề mặt
 * web công khai; Mini App giữ thân cũ): ĐÚNG 3 dòng — Tên (giữ
 * slot 2 dòng min-height 36px để mọi thẻ ngay hàng) -> "Giá
 * từ" + giá thấp nhất thật (chưa có gói -> chỉ "Liên hệ")
 * -> dòng sao: "★ <sao TB> | Đã bán <N>" hoặc "★ Chưa có đánh
 * giá | Đã bán <N>" với số THẬT từ API catalog (thiếu dữ kiện
 * thì hiện 0 trung thực). Bấm cả thân = vào chi tiết như bìa. */
function PubCardBody({ name, priceNode, subNode, stat, onClick }: {
  name: string;
  priceNode?: ReactNode;
  subNode?: string;
  stat?: { avg: number | null; rated: number; sold: number } | null;
  onClick: () => void;
}) {
  const { t, lang } = useCart();
  return (
    <div className="pap-body">
      <h4><button type="button" onClick={onClick}>{name}</button></h4>
      {subNode ? (
        <div className="pap-amount"><span className="pap-label">{subNode}</span></div>
      ) : priceNode != null ? (
        <div className="pap-amount">
          <span className="pap-label">{lang === "ru" ? "От" : t("Giá từ", "From")}</span>
          <b>{priceNode}</b>
        </div>
      ) : (
        <div className="pap-amount"><b>{PUB_DICT[lang].kkContact || t("Liên hệ", "Contact")}</b></div>
      )}
      <div className="pap-meta">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="#F5A301" aria-hidden="true"><path d="M12 2.5l2.95 5.98 6.6.96-4.78 4.66 1.13 6.58L12 17.57l-5.9 3.1 1.13-6.57L2.45 9.44l6.6-.96z" /></svg>
        {stat?.avg != null
          ? <span className="pap-rating">{stat.avg.toFixed(1)}</span>
          : <span>{PUB_DICT[lang].kkNoRating || t("Chưa có đánh giá", "No reviews yet")}</span>}
        {stat && <><span aria-hidden="true">·</span><span>{PUB_DICT[lang].kkSold || t("Đã bán", "Sold")} {fmtNum(stat.sold)}</span></>}
      </div>
    </div>
  );
}

/** TAG "TẠM HẾT HÀNG" trên bìa card (Tín lệnh 2026-12-02 22:02
 * kèm ảnh: card hết hàng mà không có dấu hiệu gì trên card):
 * pill nền ĐEN MỜ chữ trắng ở góc TRÊN–TRÁI của bìa (góc phải
 * của card Trang trí đã có pill GHIM nên tag luôn nằm trái),
 * nổi trên mọi nền bìa. Chỉ gắn khi có TÍN HIỆU HẾT HÀNG THẬT:
 * gói Boost -> outOfStock từ boost-stock (2 nguồn API, cùng hàm
 * trang chi tiết dùng); sản phẩm catalog -> MỌI variant đều
 * soldOut theo luật server ở lib/shop-catalog (hàng TỰ ĐỘNG
 * theo kho item; hàng GIAO TAY/API chỉ khi admin chặn hoặc
 * stockQty theo dõi cạn — KHÔNG gắn tag chỉ vì kho item
 * trống). Món decor KHÔNG có tín hiệu tồn kho trong dữ liệu
 * (giao qua API SubSavr lúc có đơn) nên không gắn — không bịa. */
function OutOfStockTag() {
  const { t } = useCart();
  return (
    <span className="oos-tag absolute inline-flex items-center text-white" style={{ top: 8, left: 8, background: "rgba(18,18,22,.88)", color: "#FFFFFF", fontSize: 10, fontWeight: 800, letterSpacing: ".05em", textTransform: "uppercase", padding: "4px 8px", borderRadius: 999, boxShadow: "0 4px 10px -3px rgba(16,16,20,.5)", zIndex: 4 }}>
      {t("Tạm hết hàng", "Out of stock")}
    </span>
  );
}

/** TAG GIAO HÀNG trên bìa card lưới trang chủ (Tín lệnh
 *  2026-12-03 21:51, chốt ánh xạ 21:52; GỘP 1 PILL 2026-12-05):
 *  1 pill duy nhất "KIỂU GIAO · THỜI GIAN", icon là SVG của hệ
 *  thống (không emoji). Quy tắc
 *  phân loại theo ĐƯỜNG FULFIL THẬT, không theo cảm tính:
 *  - Đấu API (fulfil qua API sau thanh toán) -> "Giao tự
 *    động" (icon sét) + "2-5p" (icon đồng hồ).
 *  - Admin giao tay -> "Giao thủ công" (icon hộp) + "Tối đa
 *    24h".
 *  Ánh xạ: Boost = API (Veyra/SubSavr), Trang trí = API
 *  nguồn (SubSavr) -> tự động. Catalog Premium đọc cờ
 *  delivery THẬT server tính từ fulfillment của TỪNG sản
 *  phẩm (lib/shop-catalog): MANUAL (và API chưa gắn
 *  provider) = thủ công, AUTO_STOCK = tự động. TUYỆT ĐỐI
 *  không suy kiểu giao theo tên/bìa sản phẩm (bản cũ chỉ
 *  khớp tên "capcut" là thủ công, còn lại mặc định tự
 *  động -> Youtube Premium giao tay bị gắn "Giao tự động",
 *  Tín bắt lỗi 2026-12-05 15:27). Vị trí: góc DƯỚI–TRÁI
 *  của bìa (góc trên đã có TẠM HẾT HÀNG trái + GHIM phải,
 *  không đè nhau). */
function DeliveryTags({ manual = false }: { manual?: boolean }) {
  const { lang } = useCart();
  const key = manual ? "kkDlvManual" : "kkDlvAuto";
  return (
    <span className="absolute flex items-center" style={{ bottom: 8, left: 8, zIndex: 4, maxWidth: "calc(100% - 16px)" }} aria-hidden="true">
      <span className="dlv-pill">
        <Svg d={manual ? IC.box : IC.bolt} size={11} fill={!manual} />
        {PUB_DICT[lang][key] || PUB_DICT.en[key]}
      </span>
    </span>
  );
}

/** Các lớp APNG NGUYÊN BẢN của 1 hiệu ứng hồ sơ (nguồn cấp từng
 *  lớp riêng) — xếp chồng đúng zIndex trong khung cha (cha phải
 *  position:relative + overflow hidden). */
function FxLayers({ fx, z = 1, fit = "cover" }: { fx: { layers: { src: string; zIndex: number }[] }; z?: number; fit?: "cover" | "contain" }) {
  const layers = [...fx.layers].sort((a, b) => a.zIndex - b.zIndex);
  return (
    <span className="pointer-events-none absolute inset-0 block overflow-hidden" style={{ zIndex: z }} aria-hidden="true">
      {layers.map((l, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={i} src={l.src} alt="" className={`absolute inset-0 h-full w-full ${fit === "contain" ? "object-contain" : "object-cover"}`} style={{ zIndex: i }} />
      ))}
    </span>
  );
}

/** Vỏ ô tìm kiếm v10: trắng, bo 16, bóng mềm, focus viền xanh ngọc +
 *  vòng sáng xanh ngọc nhẹ. Dùng cho mọi thanh tìm của shop/decor. */
const SEARCH_SHADOW = "0 1px 2px rgba(16,16,20,.05),0 10px 24px -12px rgba(16,16,20,.14)";
const SEARCH_FOCUS_CLASS = "transition-[border-color,box-shadow] focus-within:border-[#0CA691] focus-within:shadow-[0_0_0_4px_rgba(12,166,145,0.13),0_10px_24px_-12px_rgba(16,16,20,0.16)]";

/* ---------- Phong cách card TỜ GIẤY (mockup v3 đã duyệt) ----------
 * Port nguyên bộ số của mockup-paper-cards.html bản v3 (bản đã
 * sửa ĐỀU KHỔ sau khi Tín bắt lỗi "cái to cái nhỏ"): 2 lớp giấy
 * lót lệch MỘT kiểu duy nhất cho mọi card (-1deg / +0.7deg),
 * kẹp giấy, bìa như ảnh dán lên giấy (lọt trong padding, bo 9,
 * viền inset). Lưới khoá grid-auto-rows:1fr + card height:100%
 * để MỌI card bằng nhau. Tiền tố pap- để không đụng .pcard của
 * bề mặt pub. Chỉ áp cho lưới sản phẩm /user (lưới chính + lưới
 * decor) — landing giữ nguyên.
 * 2026-12-02 21:33 (Tín lệnh): nền card về TRẮNG SẠCH #FFFFFF —
 * bỏ hẳn tông giấy kem/vàng ngà cũ (gradient ngà + vân chấm ấm,
 * lớp lót kem, viền kem, bóng ấm nâu); giữ nguyên cấu trúc lớp
 * lót lệch + kẹp giấy nhưng chuyển tông trung tính (lớp lót xám
 * rất nhạt, viền xám nhạt, bóng mềm trung tính) để card trắng
 * vẫn tách rõ khỏi nền trang. */
const PAPER_CSS = `
.pap-grid{grid-auto-rows:1fr}
.catpillrow{display:flex;gap:9px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;-ms-overflow-style:none;padding:2px 2px 4px}
.catpillrow::-webkit-scrollbar{display:none}
.catpillrow>*{flex:0 0 auto}
.pap-hscroll{display:flex;column-gap:12px;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x proximity;scrollbar-width:none;-ms-overflow-style:none;padding:10px 2px 18px}
.pap-hscroll::-webkit-scrollbar{display:none}
.pap-hscroll>*{flex:0 0 auto;scroll-snap-align:start;width:calc((100% - 12px)/2 - 6px)}
@media (min-width:640px){.pap-hscroll{column-gap:18px}.pap-hscroll>*{width:calc((100% - 18px)/2 - 13px)}}
@media (min-width:1024px){.pap-hscroll{column-gap:20px}.pap-hscroll>*{width:calc((100% - 40px)/3 - 14px)}}
/* THẺ KIỂU A (redesign 2026-12-03 thay phong cách TỜ GIẤY v3):
   thẻ trắng viền mảnh #E7EDF2 bo 14, bìa FLUSH sát mép (không
   đệm, không bo riêng), thân gọn đệm 10-11px, bóng rất nhẹ.
   Bỏ hẳn 2 lớp giấy lót xoay + kẹp giấy của v3. */
/* BẰNG CHIỀU CAO MỌI CARD CÙNG HÀNG (Tín lệnh 2026-12-03
   21:48 kèm ảnh thật: nút "Chi tiết" của 2 card ghim bên cao
   bên thấp): BỎ height:100% khỏi .pap-card — phần trăm chiều
   cao trên grid item tạo vòng phụ thuộc với hàng grid (hàng
   cao theo nội dung item, item lại cao theo hàng) khiến một
   số engine (Safari iOS trên máy Tín) giữ chiều cao nội dung
   của từng card thay vì kéo đều. Nay dựa vào cơ chế chuẩn:
   grid align-items:stretch kéo mọi item bằng hàng + card là
   flex column + thân flex:1 + CardFoot margin-top:auto ghim
   hàng hành động SÁT ĐÁY -> nút mọi card cùng hàng thẳng
   hàng tuyệt đối bất kể nội dung dài ngắn. */
.pap-grid{align-items:stretch}
.dlv-pill{display:inline-flex;align-items:center;gap:4px;background:rgba(18,18,22,.88);color:#fff;font-size:10px;font-weight:700;letter-spacing:.01em;padding:4px 8px;border-radius:999px;white-space:nowrap;box-shadow:0 4px 10px -3px rgba(16,16,20,.5)}
/* Pill đơn gộp (2026-12-05): pill dài nhất "Giao thủ công · Tối
   đa 24h" phải vừa ĐÚNG 1 HÀNG ở thẻ lưới mobile hẹp nhất —
   thu cỡ chữ/padding theo bề ngang màn hình (đo thật bằng
   Chromium: @390 thẻ 172px, @360 thẻ 159px). */
@media (max-width:400px){.dlv-pill{font-size:8.5px;padding:3px 6px;gap:3px;letter-spacing:0}}
@media (max-width:370px){.dlv-pill{font-size:8px;padding:3px 5px;gap:2px}.dlv-pill svg{width:10px;height:10px}}
.pap-card{position:relative;display:flex;flex-direction:column;min-width:0;background:#FFFFFF;border:1px solid #E7EDF2;border-radius:14px;box-shadow:0 1px 2px rgba(19,26,34,.04);padding:0;text-align:left;overflow:hidden}
.pap-cover{position:relative;border-radius:0;overflow:hidden;flex:none;background:#EDF1F5}
.pap-cover svg.scene{position:absolute;inset:0;width:100%;height:100%;display:block}
/* Tag trên bìa card: pill TẠM HẾT HÀNG (trái) + pill GHIM
   (phải) cùng hàng trên bìa hẹp — ở 390px hai pill đã CHẠM/
   ĐÈ nhau trên card Boost ghim (rà CSS 2026-12-03, ảnh probe:
   "TẠM HẾT HÀN" bị pill GHIM che mất chữ G). Thu cả hai pill;
   màn ≤400px: GHIM chỉ còn icon ghim, TẠM HẾT HÀNG thu thêm
   1 cỡ chữ — tổng bề ngang hai pill luôn chừa khoảng hở. */
.oos-tag{white-space:nowrap}
@media (max-width:400px){
  .oos-tag{font-size:9px !important;letter-spacing:.03em !important;padding:4px 7px !important}
  .pin-tag{padding:4px 6px !important;gap:0 !important}
  .pin-tag .pin-tag-txt{display:none}
}
/* Hàng Ô DANH MỤC — LÀM LẠI GỌN (Tín lệnh 2026-12-03 13:18
   kèm ảnh chụp thật: bản cũ ô to nhạt trống rỗng, ô đang chọn
   đóng khung đen dày, lưới cứng repeat(4,1fr) làm 3 ô chỉ
   chiếm 3/4 bề ngang trông lệch/cắt mép). Nay: FLEX chia ĐỀU
   toàn bề ngang theo đúng SỐ Ô THẬT; mỗi ô 1 HÀNG NGANG gọn
   (chip icon 28px + nhãn bên cạnh), cao 46px mọi ô bằng nhau;
   ô đang chọn = nền tint gradient + CHIP gradient xanh dương
   ngọc icon trắng (BỎ vòng đen dày); ô thường trắng viền mảnh.
   Selector button.pap-cat có chủ đích để thắng rule
   .pub10 button{border/background:none} của chrome công khai
   (cùng bài học nút back-to-top). Khi >4 ô: thêm class .scroll
   — cuộn ngang CÓ CHỦ ĐÍCH, ô giữ khổ cố định, ẩn scrollbar. */
.pap-cats{display:flex;gap:8px;margin-top:10px}
.pap-cats.scroll{overflow-x:auto;scrollbar-width:none;-ms-overflow-style:none;padding-bottom:2px}
.pap-cats.scroll::-webkit-scrollbar{display:none}
.pap-cats button.pap-cat{flex:1 1 0;min-width:0;height:46px;display:flex;flex-direction:row;align-items:center;justify-content:center;gap:7px;padding:0 8px;border-radius:12px;background:#fff;border:1px solid #E7EDF2;box-shadow:0 1px 2px rgba(19,26,34,.03);cursor:pointer;font:inherit}
.pap-cats.scroll button.pap-cat{flex:0 0 auto;min-width:98px}
.pap-cats button.pap-cat.on{background:linear-gradient(120deg,rgba(12,166,145,.10),rgba(11,139,212,.13));border-color:rgba(11,139,212,.45);box-shadow:none}
.pap-cat-ic{width:28px;height:28px;flex:none;border-radius:9px;display:grid;place-items:center;background:#EEF3F7;color:#5B6B7A}
.pap-cat[data-k="premium"] .pap-cat-ic{background:#FFF4E0;color:#B97E0B}
.pap-cat[data-k="discord"] .pap-cat-ic{background:#E9EBFE;color:#4753C7}
.pap-cats button.pap-cat.on .pap-cat-ic{background:linear-gradient(120deg,#0CA691,#0B8BD4);color:#fff}
.pap-cat-tx{font-size:12.5px;font-weight:700;color:#131A22;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* Màn hẹp ≤400px (rà CSS 2026-12-03, ảnh 360px): nhãn
   "Trang trí" 12.5px không vừa ô (chip 28 + đệm) nên bị
   ellipsis thành "Trang…" — thu chữ + đệm/gap của ô cho
   nhãn hiện đủ, ô vẫn cao 46px và chia đều như cũ. */
@media (max-width:400px){
  .pap-cats{gap:6px}
  .pap-cats button.pap-cat{gap:5px;padding:0 6px}
  .pap-cat-tx{font-size:11.5px}
}
/* Segment chọn THỜI HẠN trong card Boost GỘP (2026-12-03 —
   mỗi cỡ gói còn 1 card, chuyển 1/3 tháng ngay trong card):
   pill nền xám mềm, nút đang chọn trắng + bóng nhẹ. */
.pap-seg{display:inline-flex;align-self:flex-start;gap:2px;background:#F0F4F8;border-radius:999px;padding:2px;margin-top:7px}
.pap-seg .pap-seg-b{border:none;background:transparent;padding:4px 10px;border-radius:999px;font-family:inherit;font-size:11.5px;font-weight:700;color:#5B6B7A;cursor:pointer;line-height:1.25;white-space:nowrap}
.pap-seg .pap-seg-b.on{background:#fff;color:#131A22;box-shadow:0 1px 3px rgba(19,26,34,.16)}
`;

/* ---------- Decor: bộ sưu tập / sản phẩm / chi tiết ---------- */

type DecorCollection = { id: number; name: string; slug: string; bannerUrl: string | null; productCount: number };
type DecorFx = { layers: { src: string; x: number; y: number; zIndex: number; loop: boolean }[]; reducedMotionSrc: string | null };
type DecorProduct = { id: number; name: string; tagline: string | null; imageUrl: string | null; animUrl: string | null; fx: DecorFx | null; color: string; kind: string | null; outOfStock?: boolean; variants: { id: number; name: string; price: number; outOfStock?: boolean }[]; collectionId?: number; collectionName?: string };

function DecorViews({ api, pay, colId, itemId, onOpenCol, onOpenItem, onBackToList, onBackToCol, goTryOn }: { api: Api; pay: PayCfg; colId: number | null; itemId: number | null; onOpenCol: (id: number) => void; onOpenItem: (id: number) => void; onBackToList: () => void; onBackToCol: () => void; goTryOn: (itemId?: number) => void }) {
  const cart = useCart();
  const { t } = cart;
  const router = useRouter();
  const [cols, setCols] = useState<DecorCollection[] | null>(null);
  const [err, setErr] = useState("");
  const [colSearch, setColSearch] = useState("");
  const [colPage, setColPage] = useState(1);
  const listTopRef = useRef<HTMLDivElement>(null);
  const [products, setProducts] = useState<DecorProduct[] | null>(null);

  useEffect(() => {
    api("/api/activity/user/shop/decor").then((d: any) => setCols(d.collections || [])).catch((e: any) => setErr(String(e?.message || e)));
  }, [api]);

  // Đổi từ khoá tìm bộ -> về trang 1 (phân trang danh sách bộ).
  useEffect(() => { setColPage(1); }, [colSearch]);

  useEffect(() => {
    if (colId == null) { setProducts(null); return; }
    setProducts(null);
    api(`/api/activity/user/shop/decor?collectionId=${colId}`).then((d: any) => setProducts(d.products || [])).catch((e: any) => setErr(String(e?.message || e)));
  }, [api, colId]);

  /* Bộ/món đang mở KHÔNG còn là state riêng ở đây: cha giữ
   * colId/itemId trong loc điều hướng (gắn history), component
   * này chỉ SUY RA object từ dữ liệu đã tải — nhờ vậy back/
   * forward của trình duyệt và cả deep-link dựng lại đúng màn
   * (kể cả sau khi DecorViews bị unmount lúc qua màn Thử đồ). */
  const col = colId != null ? (cols?.find((c) => c.id === colId) ?? null) : null;
  const detail = itemId != null ? (products?.find((p) => p.id === itemId) ?? null) : null;

  /* Chi tiết món decor: form mua = BuyNowPanel pageMode NHÚNG
   * THẲNG trong trang (như Premium/Boost) — tạo đơn xong ĐI
   * THẲNG trang checkout của đơn (luồng chuẩn hoá 2026-12-02
   * 23:27), không còn hiện panel thanh toán tại chỗ nữa. */

  if (err) return <p className="rounded-2xl px-4 py-3" style={{ background: "#E6F7F4", color: "#B3261E", fontSize: 14, fontWeight: 600 }}>{err}</p>;
  if (!cols) return <p style={{ color: MUTED, fontWeight: 600 }}>{t("Đang tải trang trí…", "Loading decor…")}</p>;

  if (detail) {
    return (
      <div>
        <BackLink onClick={onBackToCol}>{t("Quay lại bộ sưu tập", "Back to collection")}</BackLink>
        <div className="mt-3 grid gap-6 md:grid-cols-2">
          <div className="relative overflow-hidden" style={{ borderRadius: 22, border: `1px solid ${LINE}`, aspectRatio: "16/10", background: "#FFFFFF" }}>
            {/* Bìa theo LOẠI decor (nameplate/khung/hiệu ứng có
                cách trình bày riêng kiểu Discord — Tín lệnh
                2026-12-03 18:26/18:27); loại khác giữ ảnh phủ
                đầy như cũ qua nhánh fallback của component. */}
            {(detail.animUrl || detail.imageUrl || detail.fx) ? (
              <DecorCoverPreview kind={detail.kind} imageUrl={detail.imageUrl} animUrl={detail.animUrl} fx={detail.fx} name={detail.name} namePx={16} />
            ) : <Cover name={detail.name} catName="Trang trí Discord" h={260} />}
          </div>
          <div>
            <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".13em", textTransform: "uppercase", color: "#F04E8C" }}>{t("Trang trí Discord", "Discord decor")}{col ? ` · ${col.name}` : ""}</p>
            <h3 style={{ fontSize: 24, fontWeight: 900, letterSpacing: "-.025em", lineHeight: 1.25, margin: "7px 0 10px" }}>{detail.name}</h3>
            {detail.tagline && <p style={{ fontSize: 14.5, color: "#3D3D42", lineHeight: 1.65 }}>{detail.tagline}</p>}
            {/* Nút Thử trang trí nằm TRÊN KHỐI TÊN món (Tín lệnh
                2026-12-03 19:17 — chuyển từ trong panel mua lên
                card tên; panel chỉ còn [Thêm giỏ | Thanh toán]). */}
            <button type="button" onClick={() => goTryOn(detail.id)} className="mt-3.5 inline-flex items-center justify-center gap-2 bg-white transition-colors" style={{ borderRadius: 999, padding: "11px 22px", fontWeight: 700, fontSize: 14, color: "#078A77", boxShadow: `inset 0 0 0 1px ${LINE}` }}>
              <Svg d={IC.spark} size={16} />
              {t("Thử trang trí", "Try decor on")}
            </button>
          </div>
        </div>
        {/* FORM MUA CHUNG (pageMode) — cùng bố cục + cùng luồng
            như Premium/Boost: tạo đơn xong đi thẳng trang
            checkout của đơn. */}
        <div className="mt-6">
          <BuyNowPanel
            api={api}
            target={{ type: "decor", name: detail.name, variants: detail.variants, productId: detail.id }}
            pay={pay}
            pageMode
            onPay={(p) => router.push(`/checkout/${p.code}`)}
            onClose={onBackToCol}
          />
        </div>
        {/* ĐÁNH GIÁ + MÓN LIÊN QUAN cho chi tiết món decor (rà
            theo chuẩn trang chi tiết 2026-12-02 22:03: chi tiết
            món trước đây THIẾU 2 mục này — bìa/tên/bộ/mô tả/form
            mua + Thử trước đã có sẵn ở trên). Đánh giá của decor
            là pool CHUNG (chưa tách theo từng món — ReviewsBlock
            tự ghi rõ điều đó). Món liên quan = các món KHÁC
            trong cùng bộ, card như lưới của bộ. */}
        <ReviewsBlock api={api} scope="general" />
        {(() => {
          const related = (products || []).filter((p) => p.id !== detail.id).slice(0, 6);
          if (!related.length) return null;
          return (
            <section className="mt-8">
              <p style={{ fontSize: 16.5, fontWeight: 800 }}>{t("Món khác trong bộ", "More in this collection")}</p>
              {/* Hàng KÉO NGANG như mục liên quan ở trang chi
                  tiết Premium/Boost (.pap-hscroll). */}
              <div data-santa-platform="cards" className="pap-hscroll mt-2">
                {related.map((p) => {
                  const v0 = p.variants[0];
                  return (
                    <article key={p.id} className="pap-card flex flex-col">
                      <button type="button" onClick={() => onOpenItem(p.id)} className="pap-cover block w-full" style={{ aspectRatio: "16/8.6", background: "#FFFFFF" }}>
                        {(p.animUrl || p.imageUrl || p.fx) ? (
                          <DecorCoverPreview kind={p.kind} imageUrl={p.imageUrl} animUrl={p.animUrl} fx={p.fx} name={p.name} />
                        ) : <Cover name={p.name} catName="Trang trí Discord" h="100%" badge={false} />}
                      </button>
                      <div className="flex flex-1 flex-col" style={{ padding: "10px 11px 12px" }}>
                        <h4 style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.32, color: INK, minHeight: 36 }}>{p.name}</h4>
                        <p style={{ fontSize: 11.5, color: MUTED, fontWeight: 500, marginTop: 3 }}>{col?.name || p.collectionName || ""}</p>
                        <CardFoot price={v0 ? vnd(v0.price) : "—"} label={t("Chi tiết", "Details")} variant="ghost" onClick={() => onOpenItem(p.id)} />
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })()}
      </div>
    );
  }

  if (col) {
    return (
      <div>
        <BackLink onClick={onBackToList}>{t("Tất cả bộ sưu tập", "All collections")}</BackLink>
        <div className="relative mt-3 flex items-center gap-4 overflow-hidden rounded-[20px] px-5 py-5 text-white" style={{ background: col.bannerUrl ? "linear-gradient(120deg,#F04E8C,#FF8A00)" : "linear-gradient(120deg,#0CA691,#0B8BD4)", minHeight: 104 }}>
          {col.bannerUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={col.bannerUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
          )}
          {col.bannerUrl && <span className="absolute inset-0" style={{ background: "linear-gradient(90deg,rgba(10,10,14,.58),rgba(10,10,14,.10))" }} />}
          {/* Không bìa nguồn: chữ cái đầu tên bộ làm điểm nhấn trên
              nền gradient thương hiệu — không mượn ảnh sản phẩm. */}
          {!col.bannerUrl && (
            <span aria-hidden="true" className="absolute select-none" style={{ right: 20, top: "50%", transform: "translateY(-50%)", fontSize: 66, fontWeight: 900, lineHeight: 1, color: "rgba(255,255,255,.30)" }}>
              {(col.name || "?").trim().charAt(0).toUpperCase()}
            </span>
          )}
          <div className="relative">
            <h3 style={{ fontSize: 21, fontWeight: 900 }}>{col.name}</h3>
            <p style={{ fontSize: 13.5, fontWeight: 600, opacity: 0.94, marginTop: 3 }}>{col.productCount} {t("món trang trí", "decor items")}</p>
          </div>
        </div>
        {!products ? <p className="mt-4" style={{ color: MUTED, fontWeight: 600 }}>{t("Đang tải sản phẩm…", "Loading products…")}</p> : (
          <div data-santa-platform="cards" className="pap-grid mt-4 grid grid-cols-2 gap-[12px_10px] sm:gap-[18px] lg:grid-cols-3 lg:gap-[24px_20px]">
            {products.map((p) => {
              const v0 = p.variants[0];
              return (
                <article key={p.id} className="pap-card flex flex-col">
                  <button type="button" onClick={() => onOpenItem(p.id)} className="pap-cover block w-full" style={{ aspectRatio: "16/8.6", background: "#FFFFFF" }}>
                    {(p.animUrl || p.imageUrl || p.fx) ? (
                      <DecorCoverPreview kind={p.kind} imageUrl={p.imageUrl} animUrl={p.animUrl} fx={p.fx} name={p.name} />
                    ) : <Cover name={p.name} catName="Trang trí Discord" h="100%" badge={false} />}
                    {/* Cổng số dư SubSavr đóng cho món này ->
                        nhãn TẠM HẾT HÀNG trên bìa (API decor đã
                        gắn outOfStock theo lib/subsavr-gate). */}
                    {p.outOfStock ? <OutOfStockTag /> : null}
                  </button>
                  <div className="flex flex-1 flex-col" style={{ padding: "10px 11px 12px" }}>
                    <h4 style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.32, color: INK, minHeight: 36 }}>{p.name}</h4>
                    <p style={{ fontSize: 11.5, color: MUTED, fontWeight: 500, marginTop: 3 }}>{col.name}</p>
                    <CardFoot price={v0 ? vnd(v0.price) : "—"} label={t("Chi tiết", "Details")} variant="ghost" onClick={() => onOpenItem(p.id)} />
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
  // PHÂN TRANG danh sách bộ (Tín lệnh 2026-12-01): 12 bộ/trang
  // (4 hàng desktop, 6 hàng mobile), đổi trang cuộn lên đầu danh
  // sách, tìm kiếm giữ nguyên và tự về trang 1.
  const COLS_PER_PAGE = 12;
  const pageCount = Math.max(1, Math.ceil(shown.length / COLS_PER_PAGE));
  const safePage = Math.min(colPage, pageCount);
  const pageItems = shown.slice((safePage - 1) * COLS_PER_PAGE, safePage * COLS_PER_PAGE);
  const goColPage = (p: number) => {
    setColPage(Math.min(Math.max(1, p), pageCount));
    listTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const pageNums: (number | "…")[] = [];
  if (pageCount <= 7) { for (let i = 1; i <= pageCount; i++) pageNums.push(i); }
  else {
    pageNums.push(1);
    if (safePage > 3) pageNums.push("…");
    for (let i = Math.max(2, safePage - 1); i <= Math.min(pageCount - 1, safePage + 1); i++) pageNums.push(i);
    if (safePage < pageCount - 2) pageNums.push("…");
    pageNums.push(pageCount);
  }
  const pageBtnStyle = (on: boolean): React.CSSProperties => ({
    minWidth: 40, height: 40, padding: "0 10px", borderRadius: 12,
    border: `1px solid ${on ? "transparent" : LINE}`, background: on ? CORAL : "#fff",
    color: on ? "#fff" : "#3D3D42", fontSize: 13.5, fontWeight: 700,
    boxShadow: on ? "0 8px 18px -8px rgba(11,139,212,.55)" : "none",
  });
  return (
    <div ref={listTopRef} style={{ scrollMarginTop: 84 }}>
      {/* Nút "Thử trang trí" ĐÃ CHUYỂN lên hàng "Quay lại cửa
          hàng" ở cha + đổi dáng/màu (Tín lệnh 2026-12-02 21:05:
          bỏ pill vàng cam) — ở đây chỉ còn tiêu đề. */}
      <h3 style={{ fontSize: 20, fontWeight: 900 }}>{t("Bộ sưu tập trang trí Discord", "Discord decor collections")}</h3>
      <label className={`group mt-4 flex items-center gap-2.5 bg-white ${SEARCH_FOCUS_CLASS}`} style={{ border: `1px solid ${LINE}`, borderRadius: 16, padding: "0 16px", height: 50, maxWidth: 420, boxShadow: SEARCH_SHADOW }}>
        <span className="text-[#8A8A91] transition-colors group-focus-within:text-[#0CA691]"><Svg d={IC.search} /></span>
        <input value={colSearch} onChange={(e) => setColSearch(e.target.value)} aria-label={t("Tìm bộ sưu tập…", "Search collections…")} placeholder={t("Tìm bộ sưu tập…", "Search collections…")} className="w-full bg-transparent" style={{ fontSize: 14.5, fontWeight: 500 }} />
      </label>
      <div data-santa-platform="cards" className="pap-grid mt-4 grid grid-cols-2 gap-[12px_10px] sm:gap-[18px] lg:grid-cols-3 lg:gap-[24px_20px]">
        {pageItems.map((c) => (
          <button key={c.id} type="button" onClick={() => onOpenCol(c.id)} className="pap-card flex w-full flex-col">
            <span className="pap-cover block w-full" style={{ aspectRatio: "16/8.6", background: c.bannerUrl ? "linear-gradient(120deg,#F04E8C,#FF8A00)" : "linear-gradient(120deg,#0CA691,#0B8BD4)" }}>
              {c.bannerUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.bannerUrl} alt={c.name} loading="lazy" decoding="async" className="pap-banner absolute inset-0 h-full w-full object-cover" />
              ) : (
                /* Bộ nguồn KHÔNG có bìa: khung trống trung tính —
                   gradient thương hiệu + chữ cái đầu tên bộ, TUYỆT
                   ĐỐI không mượn ảnh sản phẩm (Tín chốt 2026-12-02). */
                <span aria-hidden="true" className="absolute inset-0 grid place-items-center text-white" style={{ fontSize: 54, fontWeight: 900, letterSpacing: "-.02em", textShadow: "0 4px 18px rgba(3,60,80,.25)" }}>
                  {(c.name || "?").trim().charAt(0).toUpperCase()}
                </span>
              )}
            </span>
            <span className="flex flex-1 flex-col" style={{ padding: "10px 11px 12px" }}>
              <b style={{ fontSize: 13.5, fontWeight: 700, display: "block", color: INK, lineHeight: 1.32 }}>{c.name}</b>
              <span className="flex items-center gap-1.5" style={{ fontSize: 11.5, color: MUTED, fontWeight: 500, marginTop: "auto", paddingTop: 4 }}>
                <b style={{ color: "#D6336C" }}>{c.productCount}</b> {t("món", "items")}
                <span style={{ marginLeft: "auto", fontSize: 12, fontWeight: 700, color: "#0B8BD4" }}>{t("Xem bộ", "View")} →</span>
              </span>
            </span>
          </button>
        ))}
        {shown.length === 0 && <p style={{ color: MUTED, fontWeight: 600 }}>{t("Không tìm thấy bộ sưu tập nào khớp.", "No matching collection found.")}</p>}
      </div>
      {pageCount > 1 && (
        <>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-1.5">
            <button type="button" disabled={safePage <= 1} onClick={() => goColPage(safePage - 1)} className="disabled:opacity-45" style={{ ...pageBtnStyle(false), padding: "0 14px" }}>
              ← {t("Trước", "Prev")}
            </button>
            {pageNums.map((n, i) => n === "…" ? (
              <span key={`e${i}`} className="grid place-items-center" style={{ minWidth: 28, height: 40, color: MUTED, fontWeight: 700 }}>…</span>
            ) : (
              <button key={n} type="button" onClick={() => goColPage(n)} style={pageBtnStyle(n === safePage)}>{n}</button>
            ))}
            <button type="button" disabled={safePage >= pageCount} onClick={() => goColPage(safePage + 1)} className="disabled:opacity-45" style={{ ...pageBtnStyle(false), padding: "0 14px" }}>
              {t("Sau", "Next")} →
            </button>
          </div>
          <p className="mt-2.5 text-center" style={{ fontSize: 12.5, color: MUTED, fontWeight: 600 }}>
            {shown.length} {t("bộ sưu tập", "collections")} · {t("Trang", "Page")} {safePage}/{pageCount}
          </p>
        </>
      )}
      {/* Đánh giá CHUNG của khách hàng ở trang danh sách bộ sưu tập
          (Tín lệnh 2026-12-01 20:04: decor đánh giá chung, không
          theo từng món). */}
      <ReviewsBlock api={api} scope="general" />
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

/** Ảnh xem trước của 1 món trong lưới Thử trang trí — render
 *  THEO LOẠI món (Tín bắt 2026-12-01 22:57: ảnh hiệu ứng bị nhỏ,
 *  lọt giữa khung trống lớn vì mọi món đều dùng khuôn avatar):
 *  - Hiệu ứng hồ sơ: ảnh phủ ĐẦY khung vuông (object-cover).
 *  - Nameplate: dải ngang đầy bề ngang, giữ đúng tỉ lệ.
 *  - Khung hồ sơ: khung phủ toàn khung, avatar mẫu ở giữa.
 *  - Trang trí avatar: avatar + vòng trang trí phủ lên (như cũ).
 *  - Loại khác (bundle…): ảnh bìa đầy khung. */
function TryOnThumb({ p, userName, avatarUrl }: { p: DecorProduct; userName?: string | null; avatarUrl?: string | null }) {
  const slot = slotOf(p.kind);
  const src = p.animUrl || p.imageUrl;
  /* Nameplate / Khung hồ sơ / Hiệu ứng hồ sơ: trình bày kiểu
   * Discord qua DecorCoverPreview (Tín lệnh 2026-12-03
   * 18:26/18:27) — thanh nameplate trọn artwork, khung ghép
   * lên hồ sơ mẫu, hiệu ứng chạy asset động phủ hồ sơ mẫu.
   * Ở trang Thử đồ: avatar + tên của CHÍNH KHÁCH khi đã đăng
   * nhập, chưa đăng nhập thì mẫu như các bề mặt khác. */
  if (slot === "nameplate" || slot === "frame" || slot === "effect") {
    return (src || p.fx) ? (
      <DecorCoverPreview kind={p.kind} imageUrl={p.imageUrl} animUrl={p.animUrl} fx={p.fx} name={p.name} avatarUrl={avatarUrl} userName={userName} namePx={10} />
    ) : null;
  }
  if (slot === "avatar") {
    // Chỉ vòng trang trí, căn giữa trên nền trắng sạch.
    return p.imageUrl ? (
      <span className="absolute grid place-items-center" style={{ inset: 0 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.imageUrl} alt="" aria-hidden="true" className="pointer-events-none" style={{ width: "86%", height: "86%", objectFit: "contain" }} />
      </span>
    ) : null;
  }
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
  ) : null;
}

function TryOnView({ api, onBack, initialItemId, initialColId }: { api: Api; onBack: () => void; initialItemId?: number | null; initialColId?: number | null }) {
  const cart = useCart();
  const { t } = cart;
  const [data, setData] = useState<{ collections: DecorCollection[]; products: (DecorProduct & { collectionId: number; collectionName: string })[] } | null>(null);
  const [err, setErr] = useState("");
  const [search, setSearch] = useState("");
  /* Bộ chọn sẵn từ nút "Thử" trên card bộ sưu tập (hash
   * #/tryon/c/<id>) — khởi tạo thẳng vào bộ lọc của lưới thử. */
  const [colFilter, setColFilter] = useState(initialColId ? String(initialColId) : "");
  /* Phân trang lưới món: trang hiện tại + mốc cuộn về đầu lưới. */
  const [page, setPage] = useState(1);
  const gridTopRef = useRef<HTMLDivElement>(null);
  const [activeSlot, setActiveSlot] = useState<string>("avatar");
  const [picked, setPicked] = useState<Record<string, DecorProduct & { collectionId: number; collectionName: string }>>({});
  /* Thông báo khi khách chạm món KHÔNG gắn thử lên avatar được
   * (Frame/Bundle — xem toggle): trước đây 2 loại này hoặc bị
   * nuốt im lặng (Bundle vào extra, sân khấu không đổi) hoặc
   * phủ mờ cả sân khấu (Frame) — Tín báo 2026-12-02 22:28
   * "gắn lên mà ko hiện gì lên trên hết". */
  const [notice, setNotice] = useState("");
  /* Hồ sơ THẬT của người đang xem (API trả kèm — identity cache
     Discord; Tín chốt 2026-12-01 22:57 bỏ hồ sơ mẫu giả). */
  const [viewer, setViewer] = useState<{ displayName: string; username: string | null; avatarUrl: string; bannerUrl: string | null } | null>(null);
  const [myAvBroken, setMyAvBroken] = useState(false);

  useEffect(() => {
    api("/api/activity/user/shop/decor?tryon=1").then((d: any) => { setData({ collections: d.collections || [], products: d.products || [] }); if (d.viewer) setViewer(d.viewer); }).catch((e: any) => setErr(String(e?.message || e)));
  }, [api]);

  /* Đổi từ khoá tìm kiếm / bộ lọc bộ sưu tập -> về trang 1
   * (giống hệt mẫu danh sách bộ ở DecorViews). */
  useEffect(() => { setPage(1); }, [search, colFilter]);

  const myName = viewer?.displayName || "";
  const hasViewer = !!(viewer && (viewer.displayName || viewer.username));

  const products = data?.products || [];
  /* Slot "frame" KHÔNG có hàng chọn trên sân khấu: Khung hồ sơ
   * không có asset lớp trong suốt để gắn lên avatar (nguồn chỉ
   * có ảnh mẫu composite — xem toggle) nên không cho chọn. */
  const slotsPresent = useMemo(() => SLOT_DEFS.filter((s) => s.key !== "frame" && products.some((p) => slotOf(p.kind) === s.key)), [products]);
  useEffect(() => {
    if (slotsPresent.length && !slotsPresent.some((s) => s.key === activeSlot)) setActiveSlot(slotsPresent[0].key);
  }, [slotsPresent, activeSlot]);

  /* Tìm kiếm KHÔNG dấu: bỏ dấu tiếng Việt ở cả 2 phía (gõ
   * "vong" cũng ra món "Vòng…"), khớp cả TÊN MÓN lẫn TÊN BỘ
   * sưu tập của món. */
  const foldSearch = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
  const query = foldSearch(search.trim());
  const grid = products.filter((p) => {
    if (colFilter && String(p.collectionId) !== colFilter) return false;
    if (query && !foldSearch(p.name).includes(query) && !foldSearch(p.collectionName || "").includes(query)) return false;
    return true;
  });

  /* PHÂN TRANG lưới món (Tín lệnh 2026-12-02 23:29: trang
   * thử dài lê thê ~1.689 món): 36 món/trang (12 hàng ở lưới
   * mobile 3 cột, 9 hàng ở desktop 4 cột). Lọc (bộ sưu tập +
   * tìm kiếm) áp TRƯỚC rồi mới cắt trang; chỉ RENDER món của
   * trang hiện tại. Món đang gắn thử nằm ở state `picked`
   * riêng nên đổi trang/tìm kiếm KHÔNG làm rơi món đã gắn.
   * Thanh phân trang dùng đúng mẫu của danh sách bộ sưu tập
   * (DecorViews): nút số có "…", đổi trang cuộn mượt về đầu
   * lưới món. */
  const ITEMS_PER_PAGE = 36;
  const pageCount = Math.max(1, Math.ceil(grid.length / ITEMS_PER_PAGE));
  const safePage = Math.min(page, pageCount);
  const pageItems = grid.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);
  const goPage = (p: number) => {
    setPage(Math.min(Math.max(1, p), pageCount));
    gridTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const pageNums: (number | "…")[] = [];
  if (pageCount <= 7) { for (let i = 1; i <= pageCount; i++) pageNums.push(i); }
  else {
    pageNums.push(1);
    if (safePage > 3) pageNums.push("…");
    for (let i = Math.max(2, safePage - 1); i <= Math.min(pageCount - 1, safePage + 1); i++) pageNums.push(i);
    if (safePage < pageCount - 2) pageNums.push("…");
    pageNums.push(pageCount);
  }
  const pageBtnStyle = (on: boolean): React.CSSProperties => ({
    minWidth: 40, height: 40, padding: "0 10px", borderRadius: 12,
    border: `1px solid ${on ? "transparent" : LINE}`, background: on ? CORAL : "#fff",
    color: on ? "#fff" : "#3D3D42", fontSize: 13.5, fontWeight: 700,
    boxShadow: on ? "0 8px 18px -8px rgba(11,139,212,.55)" : "none",
  });

  const selectedList = Object.values(picked);
  const totalSel = selectedList.reduce((s, p) => s + (p.variants[0]?.price || 0), 0);

  function toggle(p: DecorProduct & { collectionId: number; collectionName: string }) {
    const slot = slotOf(p.kind);
    /* FRAME: imageUrl của Frame 100% là ảnh MẪU COMPOSITE phía
     * SubSavr (mockup hồ sơ tối màu 720×1387 đã nướng sẵn avatar
     * giả + dòng chữ mẫu, alpha gần như đục hẳn) — KHÔNG phải
     * lớp khung trong suốt. Bản cũ vẽ nó phủ kín sân khấu ở
     * zIndex 6 (trên cả nội dung z5) nên mỗi lần gắn Frame là
     * avatar thật + mọi lớp đã gắn bị chôn dưới ảnh mẫu giả —
     * đúng lỗi Tín báo "gắn lên mà ko hiện gì lên trên hết".
     * Asset lớp khung THẬT không lấy được từ nguồn nào đã kiểm
     * chứng (listing Discord chỉ cho id lớp, không cho URL;
     * API SubSavr chỉ trả ảnh composite) -> KHÔNG bịa asset:
     * Frame không gắn thử, báo rõ cho khách.
     * BUNDLE: không phải lớp đeo được — bản cũ cho vào "extra"
     * im lặng, sân khấu không thay đổi gì, khách tưởng lỗi. */
    if (slot === "frame") {
      setNotice(t("Khung hồ sơ chưa hỗ trợ gắn thử lên avatar — hình trên thẻ là hình mẫu của món. Bạn vẫn xem và mua được ở trang chi tiết món.", "Profile frames can't be tried on your avatar yet — the card image is a sample mockup. You can still view and buy it on the item page."));
      return;
    }
    if (!slot) {
      setNotice(t("Bundle là gói gồm nhiều món — mở bộ sưu tập để thử từng món riêng nhé.", "A bundle packs several items — open the collection to try each item on its own."));
      return;
    }
    setNotice("");
    setPicked((cur) => {
      const next = { ...cur };
      if (next[slot]?.id === p.id) delete next[slot]; else next[slot] = p;
      return next;
    });
    setActiveSlot(slot);
  }
  const isOn = (p: DecorProduct) => {
    const slot = slotOf(p.kind);
    return slot ? picked[slot]?.id === p.id : false;
  };

  /* Món GẮN SẴN từ nút "Thử trước" ở trang chi tiết món
   * (Tín báo 2026-12-03 09:28: bấm Thử trước chỉ đẩy sang
   * trang thử, món không hiện). Áp đúng 1 lần cho mỗi id
   * (đi tiếp/back-forward sang id khác thì áp id mới); tra
   * món trong TOÀN BỘ danh sách theo id — không phụ thuộc
   * trang phân trang hay bộ lọc hiện tại của lưới. toggle()
   * tự lo đúng slot, và với Frame/Bundle thì hiện đúng
   * thông báo sẵn có thay vì im lặng. Đồng thời nhảy lưới
   * tới trang chứa thẻ món đó (lưới lúc mở chưa lọc nên thứ
   * tự = danh sách đầy đủ) để khách thấy thẻ đã được đánh
   * dấu vàng + sân khấu đã gắn. */
  const appliedInitialRef = useRef<number | null>(null);
  useEffect(() => {
    if (!data || initialItemId == null) return;
    if (appliedInitialRef.current === initialItemId) return;
    appliedInitialRef.current = initialItemId;
    const p = data.products.find((x) => x.id === initialItemId);
    if (!p) return;
    toggle(p);
    const idx = products.findIndex((x) => x.id === initialItemId);
    if (idx >= 0) setPage(Math.floor(idx / ITEMS_PER_PAGE) + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, initialItemId]);

  const av = picked["avatar"];
  const fx = picked["effect"];
  const plate = picked["nameplate"];

  if (err) return <p className="rounded-2xl px-4 py-3" style={{ background: "#E6F7F4", color: "#B3261E", fontSize: 14, fontWeight: 600 }}>{err}</p>;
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
          <button type="button" onClick={() => { setPicked({}); setNotice(""); }} style={{ fontSize: 14, fontWeight: 700, color: "#B97A08", padding: "10px 6px" }}>
            {t("Đặt lại", "Reset")}
          </button>
          <button type="button" onClick={onBack} aria-label={t("Đóng", "Close")} className="grid place-items-center bg-white" style={{ width: 42, height: 42, borderRadius: 14, border: `1px solid ${LINE}` }}>
            <Svg d={IC.x} size={18} />
          </button>
        </div>
      </div>

      {/* Sân khấu xem trước */}
      <div className="mt-5 grid gap-6 rounded-[22px] p-4 sm:p-[22px] lg:grid-cols-[minmax(280px,340px)_1fr]" style={{ background: "#FAFAF8", border: "1px solid #F0F0F1" }}>
        <div className="relative overflow-hidden bg-white" style={{ borderRadius: 20, boxShadow: "0 2px 4px rgba(16,16,20,.04),0 20px 44px -16px rgba(16,16,20,.16)", border: "1px solid #F0F0F1" }}>
          <div className="relative overflow-hidden" style={{ height: 84, background: "linear-gradient(120deg,#0CA691,#0B8BD4)" }}>
            {viewer?.bannerUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={viewer.bannerUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
            )}
          </div>
          {fx && fx.fx ? (
            <FxLayers fx={fx.fx} z={4} />
          ) : fx && (fx.animUrl || fx.imageUrl) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={fx.animUrl || fx.imageUrl || ""} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-cover" style={{ opacity: 0.85, zIndex: 4 }} />
          ) : null}
          <div className="relative px-[18px] pb-[18px]" style={{ zIndex: 5 }}>
            <div className="relative" style={{ width: 96, height: 96, marginTop: -48 }}>
              <span className="block overflow-hidden rounded-full bg-white" style={{ width: 96, height: 96, border: "6px solid #fff", boxShadow: "0 4px 14px rgba(16,16,20,.12)", position: "relative", zIndex: 1 }}>
                <GenericAvatar size={84} />
                {viewer?.avatarUrl && !myAvBroken && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={viewer.avatarUrl} alt="" aria-hidden="true" onError={() => setMyAvBroken(true)} className="absolute inset-0 h-full w-full object-cover" />
                )}
              </span>
              {av && (av.animUrl || av.imageUrl) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={av.animUrl || av.imageUrl || ""} alt="" aria-hidden="true" className="pointer-events-none absolute max-w-none object-contain" style={{ left: "-10%", top: "-10%", width: "120%", height: "120%", zIndex: 2 }} />
              )}
              <span className="absolute rounded-full" style={{ right: 3, bottom: 5, width: 21, height: 21, background: "#23A55A", border: "5px solid #fff", zIndex: 3 }} />
            </div>
            <p className="flex flex-wrap items-center gap-2" style={{ fontSize: 20, fontWeight: 800, marginTop: 11 }}>
              {hasViewer ? myName : t("Tài khoản của bạn", "Your account")}
              {(plate?.animUrl || plate?.imageUrl) && (
                <span className="relative inline-flex items-center overflow-hidden" style={{ borderRadius: 999 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={plate.animUrl || plate.imageUrl || ""} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
                  <span className="relative" style={{ fontSize: 11, fontWeight: 800, color: "#fff", padding: "4px 10px", textShadow: "0 1px 2px rgba(0,0,0,.25)" }}>{plate.name}</span>
                </span>
              )}
            </p>
            {viewer?.username ? (
              <p style={{ fontSize: 13.5, color: MUTED, fontWeight: 600, marginTop: 2 }}>@{viewer.username}</p>
            ) : null}
            <div style={{ height: 1, background: "#F0F0F1", marginTop: 13 }} />
            <div className="mt-3">
              <b style={{ display: "block", fontSize: 10.5, fontWeight: 800, letterSpacing: ".09em", color: "#3D3D42", marginBottom: 4 }}>{t("GIỚI THIỆU", "ABOUT")}</b>
              <p style={{ fontSize: 13.5, color: "#3D3D42", lineHeight: 1.55 }}>{hasViewer
                ? t("Đây là hồ sơ Discord của bạn — chọn món bên dưới để xem trước trang trí áp lên hồ sơ thật của mình.", "This is your Discord profile — pick items below to preview decor on your real profile.")
                : t("Khung xem trước trung tính — đăng nhập bằng Discord để thử trang trí trên đúng hồ sơ của bạn.", "A neutral preview frame — sign in with Discord to try decor on your own profile.")}</p>
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-col">
          <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".22em", color: MUTED }}>{t("DANH SÁCH THÀNH VIÊN", "MEMBER LIST")}</p>
          {/* Hàng member: có nameplate thì thanh member thành
              THANH NAMEPLATE nền tối đúng dạng Discord (Tín
              lệnh 2026-12-03 18:26) — artwork phủ nền trọn
              chiều ngang, avatar + tên khách ở trên; trước đây
              ảnh asset bị phủ mờ 55% trên nền trắng nên không
              ra hình nameplate. */}
          <div className="relative mt-3 flex items-center gap-3 overflow-hidden rounded-[14px] px-3.5 py-2.5" style={{ border: "1px solid #F0F0F1", background: (plate?.animUrl || plate?.imageUrl) ? "#202126" : "#fff" }}>
            {(plate?.animUrl || plate?.imageUrl) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={plate.animUrl || plate.imageUrl || ""} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
            )}
            <span className="relative block shrink-0 overflow-hidden rounded-full" style={{ width: 44, height: 44, zIndex: 1 }}>
              <GenericAvatar size={44} />
              {viewer?.avatarUrl && !myAvBroken && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={viewer.avatarUrl} alt="" aria-hidden="true" onError={() => setMyAvBroken(true)} className="absolute inset-0 h-full w-full object-cover" />
              )}
            </span>
            <span className="relative" style={{ fontSize: 16.5, fontWeight: 800, zIndex: 1, color: (plate?.animUrl || plate?.imageUrl) ? "#fff" : undefined, textShadow: (plate?.animUrl || plate?.imageUrl) ? "0 1px 3px rgba(0,0,0,.5)" : undefined }}>{hasViewer ? myName : t("Tài khoản của bạn", "Your account")}</span>
          </div>
          <p className="mt-auto pt-5" style={{ fontSize: 13.5, color: MUTED, fontWeight: 600 }}>
            {hasViewer
              ? <>{t("Đang thử trên hồ sơ của", "Trying on the profile of")} <b style={{ color: INK }}>{myName}</b> — {t("avatar và tên lấy từ tài khoản Discord của bạn.", "avatar and name come from your Discord account.")}</>
              : t("Khung xem trước trung tính — chưa có hồ sơ Discord nào được nạp.", "Neutral preview frame — no Discord profile loaded.")}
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

      {/* Công cụ lọc lưới — đồng bộ kiểu GỌN 1 HÀNG cao 44px
          như khối lọc trang sản phẩm (lệnh Tín 2026-12-02
          06:17): ô tìm co giãn + ô lọc bộ sưu tập gọn bên
          phải cùng hàng, không xếp chồng 2 khối to nữa. */}
      <div className="mt-4 flex items-center gap-2">
        <label className={`group flex min-w-0 flex-1 items-center gap-2.5 bg-white ${SEARCH_FOCUS_CLASS}`} style={{ border: `1px solid ${LINE}`, borderRadius: 14, padding: "0 14px", height: 44, boxShadow: SEARCH_SHADOW }}>
          <span className="shrink-0 text-[#B9B9BE] transition-colors group-focus-within:text-[#0CA691]"><Svg d={IC.search} size={18} /></span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t("Tìm món trang trí…", "Search decor items…")} placeholder={t("Tìm món trang trí…", "Search decor items…")} className="w-full min-w-0 bg-transparent" style={{ fontSize: 14, fontWeight: 500 }} />
          {search && (
            <button type="button" onClick={() => setSearch("")} aria-label={t("Xoá tìm kiếm", "Clear search")} className="shrink-0" style={{ color: MUTED, padding: 2 }}>
              <Svg d={IC.x} size={15} />
            </button>
          )}
        </label>
        <span className="relative block shrink-0" style={{ flex: "0 1 168px", minWidth: 0, height: 44 }}>
          <select aria-label={t("Lọc theo bộ sưu tập", "Filter by collection")} value={colFilter} onChange={(e) => setColFilter(e.target.value)} className="h-full w-full appearance-none bg-white transition-[border-color,box-shadow] focus:border-[#0CA691] focus:shadow-[0_0_0_4px_rgba(12,166,145,0.13),0_10px_24px_-12px_rgba(16,16,20,0.16)]" style={{ border: `1px solid ${LINE}`, borderRadius: 14, padding: "0 32px 0 12px", fontSize: 13.5, fontWeight: 600, boxShadow: SEARCH_SHADOW }}>
            <option value="">{t("Tất cả bộ sưu tập", "All collections")}</option>
            {(data.collections || []).map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
          </select>
          <span className="pointer-events-none absolute" style={{ right: 10, top: "50%", transform: "translateY(-50%)", color: MUTED }}><Svg d={IC.chevD} size={15} /></span>
        </span>
      </div>
      {/* Thông báo món không gắn thử được (Frame/Bundle) — hiện
          ngay trên lưới, gần điểm chạm, thay cho im lặng. */}
      {notice && (
        <p className="mt-4 flex items-start gap-2" style={{ background: "#FFF7E8", border: `1px solid ${GOLD}`, borderRadius: 14, color: "#7A5200", fontSize: 13.5, fontWeight: 600, padding: "10px 13px", lineHeight: 1.5 }}>
          <span className="min-w-0 flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label={t("Đóng", "Close")} className="shrink-0" style={{ padding: 2 }}>
            <Svg d={IC.x} size={13} />
          </button>
        </p>
      )}
      <div ref={gridTopRef} className="mt-4 flex items-center gap-3" style={{ scrollMarginTop: 84 }}>
        <p style={{ fontSize: 13.5, color: MUTED, fontWeight: 600 }}>
          <b style={{ color: INK }}>{grid.length}</b> {t("món · chọn một hoặc không chọn", "items · pick one or none")}
        </p>
        <button type="button" onClick={() => { setPicked({}); setNotice(""); }} className="inline-flex items-center gap-1" style={{ marginLeft: "auto", fontSize: 12, fontWeight: 700, color: "#B97A08", background: "#FFF9EC", border: `1px solid ${GOLD}`, borderRadius: 999, padding: "5px 11px", opacity: selectedList.length ? 1 : 0.55 }}>
          <Svg d={IC.x} size={11} />{t("Gỡ tất cả", "Remove all")}
        </button>
      </div>

      {/* Lưới món 3 cột mobile */}
      <div className="mt-3.5 grid grid-cols-3 gap-2.5 pb-5 sm:gap-[13px] lg:grid-cols-4">
        {pageItems.map((p) => {
          const on = isOn(p);
          return (
            <button key={p.id} type="button" onClick={() => toggle(p)} className="overflow-hidden bg-white text-left" style={{ border: `1.5px solid ${on ? GOLD : LINE}`, borderRadius: 17, boxShadow: on ? "0 0 0 3px rgba(245,163,1,.16)" : "none", padding: 0 }}>
              <span className="relative block" style={{ aspectRatio: "1/1", background: "#FFFFFF" }}>
                <TryOnThumb p={p} userName={hasViewer ? myName : null} avatarUrl={viewer?.avatarUrl} />
                <span className="absolute grid place-items-center" style={{ top: 8, right: 8, width: 27, height: 27, borderRadius: "50%", background: on ? GOLD : "rgba(255,255,255,.94)", border: `1px solid ${on ? GOLD : LINE}`, color: on ? "#fff" : "#3D3D42", zIndex: 2 }}>
                  <Svg d={on ? IC.check : IC.plus} size={13} />
                </span>
                {slotOf(p.kind) === "frame" && (
                  <span className="absolute" style={{ top: 8, left: 8, fontSize: 10.5, fontWeight: 800, letterSpacing: ".04em", background: "rgba(18,18,22,.85)", color: "#fff", borderRadius: 999, padding: "4px 8px", zIndex: 2 }}>{t("Hình mẫu", "Sample")}</span>
                )}
              </span>
              <span className="block" style={{ padding: "10px 12px 12px" }}>
                <b style={{ display: "block", fontSize: 13.5, fontWeight: 700, lineHeight: 1.35, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</b>
                <small style={{ display: "block", fontSize: 12, color: MUTED, fontWeight: 600, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.collectionName}</small>
                <span style={{ display: "block", fontSize: 14, fontWeight: 800, color: "#E8930C", marginTop: 6 }}>{p.variants[0] ? vnd(p.variants[0].price) : "—"}</span>
              </span>
            </button>
          );
        })}
        {grid.length === 0 && <p className="col-span-full" style={{ color: MUTED, fontWeight: 600 }}>{t("Không tìm thấy món nào khớp — thử từ khoá khác hoặc xoá tìm kiếm nhé.", "No items match — try another keyword or clear the search.")}</p>}
      </div>

      {/* Thanh phân trang lưới món — cùng mẫu danh sách bộ
          sưu tập (DecorViews): Trước/Sau + số trang bấm được. */}
      {pageCount > 1 && (
        <>
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <button type="button" disabled={safePage <= 1} onClick={() => goPage(safePage - 1)} className="disabled:opacity-45" style={{ ...pageBtnStyle(false), padding: "0 14px" }}>
              ← {t("Trước", "Prev")}
            </button>
            {pageNums.map((n, i) => n === "…" ? (
              <span key={`e${i}`} className="grid place-items-center" style={{ minWidth: 28, height: 40, color: MUTED, fontWeight: 700 }}>…</span>
            ) : (
              <button key={n} type="button" onClick={() => goPage(n)} style={pageBtnStyle(n === safePage)}>{n}</button>
            ))}
            <button type="button" disabled={safePage >= pageCount} onClick={() => goPage(safePage + 1)} className="disabled:opacity-45" style={{ ...pageBtnStyle(false), padding: "0 14px" }}>
              {t("Sau", "Next")} →
            </button>
          </div>
          <p className="mt-2.5 text-center" style={{ fontSize: 12.5, color: MUTED, fontWeight: 600, paddingBottom: 20 }}>
            {fmtNum(grid.length)} {t("món", "items")} · {t("Trang", "Page")} {safePage}/{pageCount}
          </p>
        </>
      )}

      {/* Thanh dính dưới */}
      <div className="sticky flex flex-wrap items-center gap-4 bg-white" style={{ bottom: 14, zIndex: 30, border: `1px solid ${LINE}`, borderRadius: 19, boxShadow: "0 4px 8px rgba(16,16,20,.04),0 32px 72px -20px rgba(16,16,20,.25)", padding: "14px 19px" }}>
        <span>
          <span style={{ display: "block", fontSize: 12.5, color: MUTED, fontWeight: 600 }}>{selectedList.length} {t("món đã chọn", "items selected")}</span>
          <span style={{ display: "block", fontSize: 25, fontWeight: 900, letterSpacing: "-.02em", lineHeight: 1.15 }}>{vnd(totalSel)}</span>
        </span>
        <span className="flex items-center gap-4" style={{ marginLeft: "auto" }}>
          <button
            type="button"
            disabled={selectedList.length === 0 || selectedList.some(p => p.outOfStock || !p.variants[0] || p.variants[0].outOfStock)}
            onClick={() => {
              for (const p of selectedList) {
                const v = p.variants[0];
                if (v) cart.addItem({ kind: "decor", name: `${p.name} · ${v.name}`, variantId: v.id, priceVnd: v.price });
              }
              cart.openCart();
            }}
            className="text-white disabled:opacity-45"
            style={{ background: CORAL, color: "#fff", borderRadius: 999, padding: "12px 20px", fontWeight: 700, fontSize: 14.5 }}
          >
            {t("Thêm cả bộ vào giỏ", "Add all to cart")}
          </button>
        </span>
      </div>
    </div>
  );
}

/* ---------- Điều hướng trong shop gắn với history ----------
 * Tín báo 2026-12-02 21:58: vào shop, mở sâu vài màn rồi vuốt/
 * bấm quay lại là NHẢY THẲNG VỀ HỒ SƠ. Gốc lỗi: route
 * /user/shop chỉ có ĐÚNG 1 mục history (vào shop bằng
 * router.push ở web-user-chrome), còn mọi màn con trong shop
 * (lưới → danh sách bộ → 1 bộ → chi tiết món → thử trang trí →
 * panel chi tiết/mua) trước đây là state React thuần, không
 * đẩy mục history nào — 1 lần back của trình duyệt (kể cả cử
 * chỉ vuốt mép iOS) là lấy mất mục /user/shop duy nhất và rơi
 * về trang trước đó (/user = Hồ sơ).
 * Cách sửa: mỗi màn con = 1 mục history qua HASH
 * (#/decor/c/<id>/i/<id>, #/tryon, #/buy/...) + listener
 * popstate khôi phục đúng màn trước TRONG shop; back ở lưới
 * gốc mới rời shop về trang thật trước đó. Hash thay vì path/
 * query để KHÔNG kích hoạt soft-navigation của Next (không
 * render lại trang server, không mất giỏ hàng/state khác).
 * THANH TOÁN không còn là màn trong shop nữa (chuẩn hoá
 * 2026-12-02 23:27): tạo đơn xong, nấc panel mua được REPLACE
 * về màn nền rồi router.push sang TRANG CHECKOUT riêng của
 * đơn (/user/checkout/<mã>) — back từ checkout về đúng chỗ
 * đang xem trước khi mở panel, không quay lại panel của đơn
 * đã tạo (tránh tạo trùng đơn). */
type ShopBaseLoc =
  | { v: "shop" }
  | { v: "decor"; colId: number | null; itemId: number | null }
  /* itemId: món decor cần GẮN SẴN khi mở màn Thử đồ từ nút
   * "Thử trước" ở trang chi tiết món (Tín báo 2026-12-03
   * 09:28: bấm Thử trước chỉ đẩy sang trang thử, món không
   * được gắn — bản cũ không truyền id món qua bất kỳ lớp nào
   * nên TryOnView luôn mở với picked rỗng). */
  /* colId: bộ sưu tập CHỌN SẴN khi mở màn Thử đồ từ nút "Thử"
   * trên card bộ ở trang /discord/bosuutap (Tín lệnh
   * 2026-12-03 18:29) — cùng cơ chế hash với itemId. */
  | { v: "tryon"; itemId?: number | null; colId?: number | null };
type ShopLoc = { base: ShopBaseLoc; buy: BuyTarget | null };

const SHOP_GRID_LOC: ShopLoc = { base: { v: "shop" }, buy: null };
const DECOR_LIST_LOC: ShopLoc = { base: { v: "decor", colId: null, itemId: null }, buy: null };

function baseKeyOf(b: ShopBaseLoc): string {
  if (b.v === "decor") return b.colId == null ? "decor" : b.itemId == null ? `decor:c${b.colId}` : `decor:c${b.colId}i${b.itemId}`;
  if (b.v === "tryon") return b.colId ? `tryon:c${b.colId}` : b.itemId ? `tryon:i${b.itemId}` : "tryon";
  return b.v;
}
function buyKeyOf(tg: BuyTarget): string {
  return tg.type === "catalog" ? `catalog:${tg.product.id}` : tg.type === "boost" ? `boost:${tg.pkg.id}` : `decor:${tg.productId ?? tg.name}`;
}
/** Khoá định danh 1 loc để đối chiếu các mục trong stack khi
 *  popstate: panel mua phủ lên màn nền nên khoá của loc có buy
 *  chỉ gồm buy (màn nền khôi phục từ chính object đã lưu trong
 *  stack, không cần mã hoá vào hash). */
function locKeyOf(loc: ShopLoc): string {
  return loc.buy ? `buy:${buyKeyOf(loc.buy)}` : baseKeyOf(loc.base);
}
function hashForLoc(loc: ShopLoc): string {
  if (loc.buy) return `#/buy/${buyKeyOf(loc.buy).replace(":", "/")}`;
  const b = loc.base;
  if (b.v === "decor") return b.colId == null ? "#/decor" : b.itemId == null ? `#/decor/c/${b.colId}` : `#/decor/c/${b.colId}/i/${b.itemId}`;
  if (b.v === "tryon") return b.colId ? `#/tryon/c/${b.colId}` : b.itemId ? `#/tryon/i/${b.itemId}` : "#/tryon";
  return "#/";
}
/** Đọc hash: trả khoá loc (để đối chiếu stack) + base loc (cho
 *  deep-link lúc mount). Hash lạ/không thuộc shop -> lưới gốc. */
function parseShopHash(hash: string): { key: string; base: ShopBaseLoc } {
  const seg = (hash || "").replace(/^#\/?/, "").split("/").filter(Boolean);
  if (seg[0] === "buy" && seg[1] && seg[2]) return { key: `buy:${seg[1]}:${seg[2]}`, base: { v: "shop" } };
  if (seg[0] === "decor") {
    const colId = seg[1] === "c" && seg[2] && Number.isFinite(Number(seg[2])) ? Number(seg[2]) : null;
    const itemId = colId != null && seg[3] === "i" && seg[4] && Number.isFinite(Number(seg[4])) ? Number(seg[4]) : null;
    const base: ShopBaseLoc = { v: "decor", colId, itemId };
    return { key: baseKeyOf(base), base };
  }
  if (seg[0] === "tryon") {
    const itemId = seg[1] === "i" && seg[2] && Number.isFinite(Number(seg[2])) ? Number(seg[2]) : null;
    const colId = seg[1] === "c" && seg[2] && Number.isFinite(Number(seg[2])) ? Number(seg[2]) : null;
    const base: ShopBaseLoc = { v: "tryon", itemId, colId };
    return { key: baseKeyOf(base), base };
  }
  return { key: "shop", base: { v: "shop" } };
}
function initialShopLoc(): ShopLoc {
  if (typeof window === "undefined") return SHOP_GRID_LOC;
  const p = parseShopHash(window.location.hash);
  // Deep-link thẳng vào panel mua không dựng lại được panel
  // (thiếu object sản phẩm) -> bỏ qua phần buy, về màn nền.
  if (p.key.startsWith("buy:")) return SHOP_GRID_LOC;
  return { base: p.base, buy: null };
}

/* Dấu "trang shop ngay trước" cho nút Quay lại của TRANG CHI
 * TIẾT route thật (agent điều hướng góp ý 2026-12-02 22:19):
 * mỗi bề mặt shop (lưới + chi tiết) khi mount ghi
 * history.length của CHÍNH nó vào sessionStorage; trang chi
 * tiết đọc dấu TRƯỚC khi tự ghi đè — dấu bằng đúng
 * history.length - 1 nghĩa là mục history liền trước là một
 * trang shop (vào từ lưới hoặc từ trang chi tiết khác) ->
 * nút Quay lại dùng router.back() để lùi đúng 1 nấc, KHÔNG
 * push thêm /user/shop (push sẽ làm back của trình duyệt từ
 * lưới vòng lại trang chi tiết). Vào thẳng bằng deep-link
 * (tab mới / không có dấu khớp) -> router.replace về lưới,
 * thay thế luôn mục chi tiết để back không quay lại nó. */
const SHOP_HIST_KEY = "puni:shop-hlen";
function readShopHistMark(): number {
  try { return Number(window.sessionStorage.getItem(SHOP_HIST_KEY) || 0) || 0; } catch { return 0; }
}
function writeShopHistMark(): void {
  try { window.sessionStorage.setItem(SHOP_HIST_KEY, String(window.history.length)); } catch { /* chế độ riêng tư: bỏ qua */ }
}

/* ---------- Shop chính ---------- */

type Pill = { key: string; label: string };

function WebShopGrid({ api, initialPill, initialCatSlug, searchText, onSearchTextChange, headerSearch, featuredPins, allMode }: { api: Api; initialPill?: string; initialCatSlug?: string; searchText?: string; onSearchTextChange?: (q: string) => void; headerSearch?: boolean; featuredPins?: { productIds: number[]; boost: boolean; decor: boolean } | null; allMode?: boolean }) {
  const cart = useCart();
  const { t, setCatalogRates } = cart;
  const router = useRouter();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadErr, setLoadErr] = useState("");
  /* Tìm kiếm: ở trang chủ (redesign A) ô tìm nằm ở HEADER và
   * trạng thái do trang chủ giữ (searchText kiểm soát); các bề
   * mặt khác giữ ô tìm nội bộ như cũ. */
  const [searchLocal, setSearchLocal] = useState("");
  const search = searchText !== undefined ? searchText : searchLocal;
  const setSearch = onSearchTextChange ?? setSearchLocal;
  const [sort, setSort] = useState<"pop" | "asc" | "desc">("pop");
  /* BỘ LỌC KIỂU SHOPKEY cho trang /allproduct (Tín lệnh
   * 2026-12-04 15:14 — xem mẫu shopkey.cmsnt.net/products):
   * THỂ LOẠI (họ sản phẩm: catalog / Boost / Trang trí) +
   * MỨC GIÁ (từ – đến, VNĐ). CHỈ áp khi allMode (trang
   * /allproduct truyền vào); trang chủ + Mini App không
   * truyền allMode nên 2 state này nằm im, lưới giữ nguyên
   * hành vi cũ. */
  const [typeFilter, setTypeFilter] = useState<"all" | "catalog" | "boost" | "decor">("all");
  const [priceMin, setPriceMin] = useState("");
  const [priceMax, setPriceMax] = useState("");
  const parseVndInput = (v: string): number | null => {
    const digits = v.replace(/[^\d]/g, "");
    if (!digits) return null;
    const n = Number(digits);
    return Number.isFinite(n) ? n : null;
  };
  const priceFrom = parseVndInput(priceMin);
  const priceTo = parseVndInput(priceMax);
  /* TÌM KIẾM TOÀN HỆ THỐNG (Tín lệnh 2026-12-03 21:46):
   * catalog + Boost đã có sẵn trong lưới nên lọc tại client
   * như cũ; món TRANG TRÍ + BỘ SƯU TẬP không nằm trong lưới
   * chính nên gọi route /shop/search (server khớp không dấu
   * trên tên món + tên bộ) — CHỈ gọi khi khách bắt đầu gõ
   * (từ 2 ký tự, debounce 300ms) để trang chủ không tải thêm
   * gì lúc mở. */
  const [decorHits, setDecorHits] = useState<{ items: { id: number; name: string; price: number; imageUrl: string | null; animUrl: string | null; kind: string | null; collectionId: number; collectionName: string; collectionSlug: string; outOfStock?: boolean }[]; collections: { id: number; name: string; slug: string; bannerUrl: string | null; productCount: number }[] } | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);
  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) { setDecorHits(null); setSearchBusy(false); return; }
    setSearchBusy(true);
    const h = setTimeout(() => {
      api(`/api/activity/user/shop/search?q=${encodeURIComponent(q)}`)
        .then((d: any) => { if (d?.ok) setDecorHits({ items: d.items || [], collections: d.collections || [] }); })
        .catch(() => setDecorHits({ items: [], collections: [] }))
        .finally(() => setSearchBusy(false));
    }, 300);
    return () => clearTimeout(h);
  }, [search, api]);
  const hasDecorHits = !!decorHits && (decorHits.items.length > 0 || decorHits.collections.length > 0);
  /* initialPill "boost" (lối tắt Boost ở drawer/footer trang
   * chủ) quy về danh mục Discord từ 2026-12-03 16:54 — Boost
   * không còn pill riêng. */
  const [pill, setPill] = useState<string>(initialPill === "boost" ? "discord" : initialPill || "all");
  /* Điều hướng shop = state machine gắn history (khối ShopLoc
   * ở trên): baseLoc = màn nền hiện tại, buyTarget = panel chi
   * tiết phủ lên màn nền. Panel THANH TOÁN tại chỗ ĐÃ GỠ
   * (2026-12-02 23:27): tạo đơn xong đi thẳng TRANG CHECKOUT
   * riêng của đơn (/user/checkout/<mã>) — một nhà duy nhất
   * cho thanh toán ở cửa web. */
  const [baseLoc, setBaseLoc] = useState<ShopBaseLoc>(() => initialShopLoc().base);
  const [buyTarget, setBuyTarget] = useState<BuyTarget | null>(null);
  const view: "shop" | "decor" | "tryon" = baseLoc.v === "decor" ? "decor" : baseLoc.v === "tryon" ? "tryon" : "shop";
  const decorColId = baseLoc.v === "decor" ? baseLoc.colId : null;
  const decorItemId = baseLoc.v === "decor" ? baseLoc.itemId : null;
  const tryOnItemId = baseLoc.v === "tryon" ? baseLoc.itemId ?? null : null;
  const tryOnColId = baseLoc.v === "tryon" ? baseLoc.colId ?? null : null;
  // Đang ở màn DANH SÁCH BỘ hay không — nút "Thử trang trí" trên
  // hàng Quay lại chỉ hiện ở màn danh sách (Tín lệnh 2026-12-02
  // 21:05); nay suy thẳng từ loc, không cần DecorViews báo lên.
  const decorListMode = view === "decor" && decorColId == null && decorItemId == null;

  /* Stack history của RIÊNG shop, chạy song song history thật
   * của trình duyệt: entries[idx] luôn là loc của mục history
   * hiện tại; mỗi lần đi tiếp 1 màn là pushState 1 mục, back/
   * forward của trình duyệt được popstate đối chiếu vào stack
   * này để khôi phục đúng loc (kèm object panel mua đã lưu). */
  const histRef = useRef<{ entries: ShopLoc[]; idx: number } | null>(null);
  if (histRef.current === null) histRef.current = { entries: [{ base: baseLoc, buy: null }], idx: 0 };

  const applyLoc = useCallback((loc: ShopLoc) => {
    setBaseLoc(loc.base);
    setBuyTarget(loc.buy);
  }, []);

  const goLoc = useCallback((loc: ShopLoc) => {
    const h = histRef.current!;
    h.entries = h.entries.slice(0, h.idx + 1);
    h.entries.push(loc);
    h.idx += 1;
    try { window.history.pushState(null, "", hashForLoc(loc)); } catch { /* môi trường lạ: vẫn đổi màn tại chỗ */ }
    writeShopHistMark();
    applyLoc(loc);
  }, [applyLoc]);

  const replaceLoc = useCallback((loc: ShopLoc) => {
    const h = histRef.current!;
    h.entries[h.idx] = loc;
    try { window.history.replaceState(null, "", hashForLoc(loc)); } catch { /* như trên */ }
    applyLoc(loc);
  }, [applyLoc]);

  /** Lùi 1 nấc: còn mục history của shop thì để trình duyệt lùi
   * (popstate sẽ khôi phục); đang ở mục đầu tiên của stack
   * (deep-link vào thẳng màn con) thì thay thế tại chỗ bằng
   * màn cha truyền vào. */
  const navBack = useCallback((fallback: ShopLoc) => {
    if (histRef.current!.idx > 0) window.history.back();
    else replaceLoc(fallback);
  }, [replaceLoc]);

  /** Nút "‹ Quay lại cửa hàng": về THẲNG lưới gốc như hành vi
   * cũ — nhảy lùi 1 lần qua mọi nấc trung gian trong stack
   * (history.go), không phải lùi từng nấc. */
  const goHome = useCallback(() => {
    const h = histRef.current!;
    let j = h.idx;
    while (j > 0 && locKeyOf(h.entries[j]) !== "shop") j -= 1;
    if (locKeyOf(h.entries[j]) === "shop" && j < h.idx) window.history.go(j - h.idx);
    else if (h.idx === 0) replaceLoc(SHOP_GRID_LOC);
    else applyLoc(SHOP_GRID_LOC);
  }, [applyLoc, replaceLoc]);

  useEffect(() => {
    const onPop = () => {
      const h = histRef.current!;
      const { key, base } = parseShopHash(window.location.hash);
      // Tìm mục khớp khoá GẦN vị trí hiện tại nhất; popstate chỉ
      // bắn khi trình duyệt ĐÃ di chuyển nên ưu tiên mục KHÁC
      // vị trí hiện tại (tránh đứng yên khi 2 mục kề nhau trùng
      // khoá, vd nấc panel mua đã bị replace thành lưới gốc).
      let best = -1;
      for (let j = 0; j < h.entries.length; j++) {
        if (locKeyOf(h.entries[j]) !== key) continue;
        if (best < 0) { best = j; continue; }
        const dNew = Math.abs(j - h.idx) + (j === h.idx ? 0.5 : 0);
        const dBest = Math.abs(best - h.idx) + (best === h.idx ? 0.5 : 0);
        if (dNew < dBest) best = j;
      }
      if (best >= 0) { h.idx = best; applyLoc(h.entries[best]); writeShopHistMark(); return; }
      // Mục lạ (vừa forward tới trạng thái không còn trong
      // stack, hoặc sự kiện của lần rời shop): reset stack về
      // base đọc từ hash — rời shop thì component sắp unmount,
      // áp lưới gốc là vô hại.
      const loc: ShopLoc = { base: key.startsWith("buy:") ? { v: "shop" } : base, buy: null };
      h.entries = [loc];
      h.idx = 0;
      applyLoc(loc);
      writeShopHistMark();
    };
    window.addEventListener("popstate", onPop);
    /* Bấm link hash TỪ NGOÀI lưới (mục Trang trí trong drawer
     * header, link #/tryon... từ trang chi tiết) chỉ đổi hash —
     * không có popstate. hashchange chạy cùng logic đồng bộ khi
     * khoá hash KHÁC màn hiện tại; back/forward đã được popstate
     * xử lý trước (khoá trùng màn hiện tại) nên tự bỏ qua. */
    const onHash = () => {
      const h = histRef.current!;
      const { key } = parseShopHash(window.location.hash);
      if (locKeyOf(h.entries[h.idx]) === key) return;
      onPop();
    };
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("popstate", onPop); window.removeEventListener("hashchange", onHash); };
  }, [applyLoc]);

  const goBase = useCallback((b: ShopBaseLoc) => goLoc({ base: b, buy: null }), [goLoc]);
  const openBuy = useCallback((tg: BuyTarget) => { goLoc({ base: baseLoc, buy: tg }); }, [goLoc, baseLoc]);

  useEffect(() => {
    let alive = true;
    api("/api/activity/user/shop/catalog")
      .then((d: any) => {
        if (!alive) return;
        FXSTATE = { currency: d?.fx?.currency || "VND", rates: d?.fx?.rates || null, lang: d?.fx?.lang || "vi" };
        setCatalogRates(FXSTATE.rates);
        setCatalog(d);
      })
      .catch((e: any) => { if (alive) setLoadErr(String(e?.message || "Không tải được danh sách sản phẩm.")); });
    return () => { alive = false; };
  }, [api, setCatalogRates]);

  // Ghi dấu history của lưới cho nút Quay lại ở trang chi tiết
  // (xem readShopHistMark): mount ở lưới = ghi length hiện tại.
  useEffect(() => { writeShopHistMark(); }, []);

  /* Danh mục DISCORD (Tín lệnh 2026-12-03 15:42): seed ở
   * catalog phía bot (slug "discord"); Boost + Trang trí đều
   * thuộc danh mục này nên ô lọc của nó là ô ĐẶC BIỆT (key
   * "discord" thay vì cat:<id>): lọc ra sản phẩm catalog thuộc
   * danh mục Discord + card Boost + card ghim Trang trí.
   * GỠ Ô BOOST + TRANG TRÍ (Tín lệnh 2026-12-03 16:54 "Có
   * Discord rồi sao còn danh mục Boost, Trang trí nữa"): hàng
   * lọc từ nay CHỈ gồm "Tất cả" + các DANH MỤC THẬT của
   * catalog — Boost/Trang trí là SẢN PHẨM thuộc danh mục
   * Discord, không còn là danh mục riêng. View Trang trí vẫn
   * vào bằng card ghim trong lưới + link #/decor như cũ. */
  const discordCat = catalog?.categories.find((c) => c.slug === "discord") ?? null;

  /* Deep-link danh mục từ trang chi tiết (link Danh mục ở card
   *  hero: /?cat=<slug>) — catalog nạp xong thì áp slug -> pill
   *  ĐÚNG 1 lần (khách đổi dropdown sau đó không bị ghi đè). */
  const catSlugAppliedRef = useRef(false);
  useEffect(() => {
    if (!catalog || !initialCatSlug || catSlugAppliedRef.current) return;
    catSlugAppliedRef.current = true;
    const c = catalog.categories.find((x) => x.slug === initialCatSlug);
    if (c) setPill(c.slug === "discord" ? "discord" : `cat:${c.id}`);
  }, [catalog, initialCatSlug]);

  const pills: Pill[] = useMemo(() => {
    if (!catalog) return [{ key: "all", label: t("Tất cả", "All") }];
    return [
      { key: "all", label: t("Tất cả", "All") },
      ...catalog.categories.map((c) => (c.slug === "discord" ? { key: "discord", label: c.name } : { key: `cat:${c.id}`, label: c.name })),
    ];
  }, [catalog, t]);

  /* Giá rẻ nhất của sản phẩm; CHƯA CÓ GÓI -> null (thẻ hiện
   * "Liên hệ" — Tín chốt 2026-12-05; trước đây
   * Math.min(...[]) = Infinity làm giá ảo). Lọc theo khoảng
   * giá: sản phẩm chưa có giá KHÔNG khớp khoảng nào (loại ra
   * khi khách đặt Mức giá); sắp xếp theo giá: chưa có giá
   * luôn xếp cuối cả 2 chiều. */
  const minPrice = (p: Product): number | null => (p.variants.length ? Math.min(...p.variants.map((v) => Number(v.priceVnd) || 0)) : null);
  const byPrice = (dir: 1 | -1) => (a: Product, b: Product) => {
    const pa = minPrice(a);
    const pb = minPrice(b);
    if (pa == null && pb == null) return 0;
    if (pa == null) return 1;
    if (pb == null) return -1;
    return (pa - pb) * dir;
  };
  /* CHẾ ĐỘ NỔI BẬT (trang chủ — Tín lệnh 2026-12-04 14:18):
   * khi featuredPins được truyền và khách KHÔNG đang tìm kiếm,
   * lưới CHỈ hiện sản phẩm đã ghim ở /tinklh/sanpham (đúng thứ
   * tự ghim); đang tìm kiếm thì rơi về lọc thường để ô tìm ở
   * header vẫn có tác dụng. /allproduct + Mini App không
   * truyền featuredPins nên giữ nguyên hành vi. */
  const featuredActive = !!featuredPins && !search.trim();
  const shownProducts = useMemo(() => {
    if (!catalog) return [];
    if (featuredActive && featuredPins) {
      const byId = new Map(catalog.products.map((p) => [String(p.id), p]));
      return featuredPins.productIds.map((id) => byId.get(String(id))).filter((p): p is Product => !!p);
    }
    let list = catalog.products;
    if (pill.startsWith("cat:")) {
      const cid = pill.slice(4);
      list = list.filter((p) => String(p.categoryId || "") === cid);
    }
    if (pill === "discord") {
      list = discordCat ? list.filter((p) => String(p.categoryId || "") === String(discordCat.id)) : [];
    }
    if (search.trim()) list = list.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()));
    if (allMode) {
      /* Thể loại = Boost/Trang trí -> lưới catalog trống (2 họ
       * kia hiện bằng card riêng, lọc ở shownBoost/showDecorPin);
       * Mức giá áp trên giá gói rẻ nhất của sản phẩm. */
      if (typeFilter === "boost" || typeFilter === "decor") list = [];
      if (priceFrom != null) list = list.filter((p) => { const mp = minPrice(p); return mp != null && mp >= priceFrom; });
      if (priceTo != null) list = list.filter((p) => { const mp = minPrice(p); return mp != null && mp <= priceTo; });
    }
    if (sort === "asc") list = [...list].sort(byPrice(1));
    if (sort === "desc") list = [...list].sort(byPrice(-1));
    return list;
  }, [catalog, pill, search, sort, discordCat, featuredActive, featuredPins, allMode, typeFilter, priceFrom, priceTo]);

  const shownBoost = useMemo(() => {
    if (!catalog) return [];
    if (featuredActive && featuredPins) return featuredPins.boost ? catalog.boostPackages : [];
    if (pill !== "all" && pill !== "discord") return [];
    if (allMode && (typeFilter === "catalog" || typeFilter === "decor")) return [];
    let list = catalog.boostPackages;
    if (allMode && (priceFrom != null || priceTo != null)) {
      list = list.filter((b) => (priceFrom == null || b.priceVnd >= priceFrom) && (priceTo == null || b.priceVnd <= priceTo));
    }
    if (search.trim()) list = list.filter((b) => b.name.toLowerCase().includes(search.trim().toLowerCase()));
    if (sort === "asc") list = [...list].sort((a, b) => a.priceVnd - b.priceVnd);
    if (sort === "desc") list = [...list].sort((a, b) => b.priceVnd - a.priceVnd);
    return list;
  }, [catalog, pill, search, sort, featuredActive, featuredPins, allMode, typeFilter, priceFrom, priceTo]);
  const gridRef = useCatalogMotion(shownProducts, shownBoost);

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
      <section role="status" className="puni-loading my-6 flex items-center gap-3 rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}` }}>
        <span className="inline-block h-5 w-5 animate-spin rounded-full border-[3px] border-slate-200" style={{ borderTopColor: "#0B8BD4" }} />
        <p style={{ fontSize: 14, fontWeight: 600, color: MUTED }}>{t("Đang tải sản phẩm…", "Loading products…")}</p>
        {headerSearch && <div aria-hidden="true" className="puni-bones"><i /><i /><i /><i /></div>}
      </section>
    );
  }

  // Shop chỉ "tạm đóng" khi MỌI cổng đều chưa sẵn sàng — gồm cả
  // PayMeGate (cổng thẻ/crypto của web) trong phép tính này.
  const noGateway = !catalog.pay.sepayReady && !catalog.pay.boltcoinReady && !catalog.pay.paymegateReady;
  const showDecorPin = (featuredActive && featuredPins
    ? featuredPins.decor && catalog.decor.collectionCount > 0
    : (pill === "all" || pill === "discord") && !search.trim() && catalog.decor.collectionCount > 0)
    /* /allproduct: card Trang trí chỉ hiện khi Thể loại cho
     * phép + khoảng giá decor giao với Mức giá khách đặt. */
    && (!allMode || ((typeFilter === "all" || typeFilter === "decor")
      && ((priceFrom == null && priceTo == null)
        || (catalog.decor.minPrice != null && catalog.decor.maxPrice != null
          && (priceTo == null || catalog.decor.minPrice <= priceTo)
          && (priceFrom == null || catalog.decor.maxPrice >= priceFrom)))));
  const resultCount = shownProducts.length + Number(shownBoost.length > 0) + Number(showDecorPin)
    + (decorHits?.items.length ?? 0) + (decorHits?.collections.length ?? 0);
  const hasPrice = !!(priceMin || priceMax);
  const hasFilters = pill !== "all" || typeFilter !== "all" || hasPrice || sort !== "pop" || !!search.trim();
  const clearPrice = () => { setPriceMin(""); setPriceMax(""); };
  const resetFilters = () => { setSearch(""); setPill("all"); setTypeFilter("all"); clearPrice(); setSort("pop"); };

  return (
    <div className="py-4">
      <style>{PAPER_CSS}</style>
      {/* Tiêu đề mục chuyển vào hàng secttl GỌN kiểu A trong
          nhánh lưới bên dưới (redesign 2026-12-03); tiêu đề lớn
          kiểu landing cũ đã bỏ. */}

      {buyTarget && (
        <div className="mt-5">
          <BuyNowPanel api={api} target={buyTarget} pay={catalog.pay} onPay={(p) => { replaceLoc({ base: baseLoc, buy: null }); router.push(`/checkout/${p.code}`); }} onClose={() => navBack({ base: baseLoc, buy: null })} />
        </div>
      )}
      {noGateway && (
        <p className="mt-4 rounded-xl px-3.5 py-2.5" style={{ background: "#FBF3DF", color: "#7A6414", fontSize: 13, fontWeight: 600 }}>
          {t("Cổng thanh toán đang tạm đóng — quay lại sau ít phút nhé.", "Payment gateways are temporarily closed — check back shortly.")}
        </p>
      )}

      {view === "tryon" ? (
        <div className="mt-5">
          <TryOnView api={api} onBack={() => navBack(DECOR_LIST_LOC)} initialItemId={tryOnItemId} initialColId={tryOnColId} />
        </div>
      ) : view === "decor" ? (
        <div className="mt-5">
          {/* Hàng điều hướng decor (Tín lệnh 2026-12-02 21:05
              kèm ảnh): TRÁI "‹ Quay lại cửa hàng", PHẢI nút
              "Thử trang trí" — nút VUÔNG VỨC bo 12, icon tia
              sáng SVG, gradient xanh dương ngọc chuẩn web +
              chữ trắng (BỎ pill vàng cam cũ nằm lẻ dưới tiêu
              đề trong DecorViews). Chỉ hiện ở màn danh sách bộ. */}
          <div className="mb-3 flex items-center gap-3">
            <BackLink onClick={() => { setPill("all"); goHome(); }}>{t("Quay lại cửa hàng", "Back to shop")}</BackLink>
            {decorListMode && (
              <button type="button" onClick={() => goBase({ v: "tryon" })} className="ml-auto inline-flex shrink-0 items-center justify-center gap-2 text-white" style={{ background: CORAL, borderRadius: 12, padding: "10px 16px", fontSize: 13.5, fontWeight: 700, border: "none", boxShadow: "0 8px 18px -8px rgba(11,139,212,.55)" }}>
                <Svg d={IC.spark} size={16} />
                {t("Thử trang trí", "Try decor on")}
              </button>
            )}
          </div>
          <DecorViews
            api={api}
            pay={catalog.pay}
            colId={decorColId}
            itemId={decorItemId}
            onOpenCol={(id) => goBase({ v: "decor", colId: id, itemId: null })}
            onOpenItem={(id) => goBase({ v: "decor", colId: decorColId, itemId: id })}
            onBackToList={() => navBack(DECOR_LIST_LOC)}
            onBackToCol={() => navBack({ base: { v: "decor", colId: decorColId, itemId: null }, buy: null })}
            goTryOn={(itemId) => goBase({ v: "tryon", itemId: itemId ?? null })}
          />
        </div>
      ) : (
        <>
          {/* Khối lọc: tìm kiếm + sắp xếp — LÀM LẠI GỌN 1 HÀNG
              (Tín lệnh 2026-12-02 06:17 kèm ảnh chụp: bản cũ ô
              tìm 50px riêng 1 hàng + pill "Sắp xếp: Mặc định"
              50px riêng 1 hàng lệch trái — thô, tốn diện tích).
              Nay: 1 hàng ngang duy nhất ở mọi cỡ — ô tìm co giãn
              chiếm phần chính + chip sắp xếp GỌN bên phải, cùng
              cao 44px, bo góc 14 đồng nhất. Chip chỉ hiện NHÃN
              NGẮN của lựa chọn hiện tại; <select> trong suốt phủ
              kín chip giữ nguyên chức năng, danh sách xổ xuống
              vẫn đủ 3 tuỳ chọn nguyên văn. */}
          {/* Ô tìm NỘI BỘ chỉ còn ở bề mặt không có header —
              trang chủ redesign A: ô tìm ở HEADER (controlled
              từ ngoài), sắp xếp chuyển vào hàng secttl dưới đây. */}
          {!headerSearch && (
            <div className="mt-4 flex items-center gap-2">
              <label className={`group flex min-w-0 flex-1 items-center gap-2.5 bg-white ${SEARCH_FOCUS_CLASS}`} style={{ border: `1px solid ${LINE}`, borderRadius: 14, padding: "0 14px", height: 44, boxShadow: SEARCH_SHADOW }}>
                <span className="shrink-0 text-[#8A8A91] transition-colors group-focus-within:text-[#0CA691]"><Svg d={IC.search} size={18} /></span>
                <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t("Tìm sản phẩm…", "Search products…")} placeholder={t("Tìm sản phẩm…", "Search products…")} className="w-full min-w-0 bg-transparent" style={{ fontSize: 14, fontWeight: 500 }} />
              </label>
            </div>
          )}

          {/* Hàng tiêu đề mục kiểu A (Tín lệnh 2026-12-03
              17:32: BỎ hẳn con số đếm món "1.890 món" ở hàng
              này): trái là TIÊU ĐỀ của view/danh mục đang xem
              (Tất cả -> "Sản phẩm"; lọc Discord/danh mục ->
              tên danh mục đó; đang tìm -> "Kết quả tìm kiếm");
              phải CHỈ còn dropdown SẮP XẾP — dropdown Danh
              mục ở hàng này ĐÃ GỠ (Tín đính chính 2026-12-03
              21:43: danh mục ở trang chủ là HÀNG PILL VUỐT
              NGANG ngay phía trên hàng này, xem catpillrow). */}
          {/* HÀNG PILL DANH MỤC VUỐT NGANG (Tín chốt
              2026-12-03 21:43 theo ảnh mẫu): pill bo tròn nằm
              ngang, kéo/vuốt ngang xem thêm trong phạm vi hàng
              (không tràn trang); mỗi pill có ICON CSS + tên;
              pill đang chọn nền GRADIENT xanh ngọc -> xanh
              dương chữ trắng, pill chưa chọn nền trắng viền
              nhạt. Nguồn = mảng pills dùng chung cơ chế lọc
              ?cat= (Tất cả + danh mục thật của catalog, danh
              mục mới tự xuất hiện); chọn pill nào lưới lọc
              đúng danh mục đó ngay. */}
          {/* THANH LỌC KIỂU SHOPKEY (chỉ /allproduct — Tín lệnh
              2026-12-04 15:14): 1 card trắng duy nhất trên đầu
              lưới gồm ô TÌM KIẾM + 4 ô lọc có nhãn DANH MỤC /
              THỂ LOẠI / MỨC GIÁ (từ – đến) / SẮP XẾP + dòng đếm
              "N sản phẩm" và nút đặt lại — đúng khung trang
              /products của shopkey.cmsnt.net. Mọi ô lọc chạy
              thật trên dữ liệu catalog thật (danh mục = Category
              thật; thể loại = họ sản phẩm; giá = giá gói rẻ
              nhất). */}
          {allMode && (
            <div className="puni-filters" style={{ marginTop: 14, background: "#fff", border: `1px solid ${LINE}`, borderRadius: 16, padding: 14, boxShadow: "0 1px 2px rgba(16,16,20,.04),0 6px 20px -6px rgba(16,16,20,.05)" }}>
              <label className="flex items-center gap-2.5 bg-white" style={{ border: "1px solid #E2E8F0", borderRadius: 12, padding: "0 14px", height: 44 }}>
                <span className="shrink-0" style={{ color: "#8A8A91", display: "inline-flex" }}><Svg d={IC.search} size={18} /></span>
                <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t("Tìm sản phẩm…", "Search products…", "Поиск товаров…")} placeholder={t("Tìm sản phẩm…", "Search products…", "Поиск товаров…")} className="w-full min-w-0 bg-transparent" style={{ fontSize: 14, fontWeight: 500, fontFamily: "inherit" }} />
                {search && (
                  <button type="button" onClick={() => setSearch("")} aria-label={t("Xoá tìm kiếm", "Clear search", "Очистить поиск")} className="shrink-0" style={{ color: MUTED, background: "none", border: "none", cursor: "pointer", padding: 2, fontFamily: "inherit", fontSize: 13, fontWeight: 700 }}>✕</button>
                )}
              </label>
              <FilterPanel lang={cart.lang} count={resultCount}>
              <div className="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <label className="block min-w-0">
                  <span style={{ display: "block", fontSize: 13, fontWeight: 650, color: MUTED, marginBottom: 6 }}>{t("Danh mục", "Category", "Категория")}</span>
                  <select value={pill} onChange={(e) => setPill(e.target.value)} aria-label={t("Lọc theo danh mục", "Filter by category", "Фильтр по категории")} style={{ width: "100%", height: 42, border: `1px solid ${LINE}`, borderRadius: 12, padding: "0 10px", fontSize: 13.5, fontWeight: 600, color: INK, background: "#fff", fontFamily: "inherit", cursor: "pointer" }}>
                    {pills.map((pl) => (<option key={pl.key} value={pl.key}>{pl.label}</option>))}
                  </select>
                </label>
                <label className="block min-w-0">
                  <span style={{ display: "block", fontSize: 13, fontWeight: 650, color: MUTED, marginBottom: 6 }}>{t("Thể loại", "Type", "Тип")}</span>
                  <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as "all" | "catalog" | "boost" | "decor")} aria-label={t("Lọc theo thể loại", "Filter by type", "Фильтр по типу")} style={{ width: "100%", height: 42, border: `1px solid ${LINE}`, borderRadius: 12, padding: "0 10px", fontSize: 13.5, fontWeight: 600, color: INK, background: "#fff", fontFamily: "inherit", cursor: "pointer" }}>
                    <option value="all">{t("Tất cả thể loại", "All types", "Все типы")}</option>
                    <option value="catalog">{t("Sản phẩm", "Products", "Товары")}</option>
                    <option value="boost">Boost Discord</option>
                    <option value="decor">{t("Trang trí Discord", "Discord decor", "Украшения Discord")}</option>
                  </select>
                </label>
                <div className="col-span-2 min-w-0 lg:col-span-1">
                  <span style={{ display: "block", fontSize: 13, fontWeight: 650, color: MUTED, marginBottom: 6 }}>{t("Mức giá (VNĐ)", "Price range (VND)", "Цена (VND)")}</span>
                  <div className="flex items-center gap-1.5">
                    <input value={priceMin} onChange={(e) => setPriceMin(e.target.value)} inputMode="numeric" placeholder={t("Từ", "From", "От")} aria-label={t("Giá từ", "Price from", "Цена от")} className="min-w-0 flex-1" style={{ height: 42, border: `1px solid ${LINE}`, borderRadius: 12, padding: "0 10px", fontSize: 13.5, fontWeight: 600, color: INK, background: "#fff", fontFamily: "inherit", width: "100%" }} />
                    <span style={{ color: MUTED, fontWeight: 700 }}>–</span>
                    <input value={priceMax} onChange={(e) => setPriceMax(e.target.value)} inputMode="numeric" placeholder={t("Đến", "To", "До")} aria-label={t("Giá đến", "Price to", "Цена до")} className="min-w-0 flex-1" style={{ height: 42, border: `1px solid ${LINE}`, borderRadius: 12, padding: "0 10px", fontSize: 13.5, fontWeight: 600, color: INK, background: "#fff", fontFamily: "inherit", width: "100%" }} />
                  </div>
                </div>
                <label className="block min-w-0">
                  <span style={{ display: "block", fontSize: 13, fontWeight: 650, color: MUTED, marginBottom: 6 }}>{t("Sắp xếp", "Sort", "Сортировка")}</span>
                  <select value={sort} onChange={(e) => setSort(e.target.value as "pop" | "asc" | "desc")} aria-label={t("Sắp xếp sản phẩm", "Sort products", "Сортировка товаров")} style={{ width: "100%", height: 42, border: `1px solid ${LINE}`, borderRadius: 12, padding: "0 10px", fontSize: 13.5, fontWeight: 600, color: INK, background: "#fff", fontFamily: "inherit", cursor: "pointer" }}>
                    <option value="pop">{t("Mặc định", "Default", "По умолчанию")}</option>
                    <option value="asc">{t("Giá: thấp đến cao", "Price: low to high", "Сначала дешевле")}</option>
                    <option value="desc">{t("Giá: cao đến thấp", "Price: high to low", "Сначала дороже")}</option>
                  </select>
                </label>
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <span role="status" aria-atomic="true" style={{ fontSize: 13, fontWeight: 700, color: INK }}>
                  {t("Kết quả", "Results", "Результаты")} · {resultCount}
                </span>
                {hasFilters && <button type="button" className="filter-reset" onClick={resetFilters}>
                  {t("Đặt lại bộ lọc", "Reset filters", "Сбросить фильтры")}
                </button>}
              </div>
              </FilterPanel>
            </div>
          )}
          {/* Chế độ NỔI BẬT (trang chủ): ẨN hàng pill danh mục
              + hàng tiêu đề/sắp xếp (Tín lệnh 2026-12-04 14:18 —
              mục Nổi bật là chỗ ghim, không phải chỗ lọc). */}
          {!featuredActive && !allMode && (<>
          <div className="catpillrow" style={{ marginTop: 14 }} role="tablist" aria-label={t("Danh mục", "Category")}>
            {pills.map((pl) => {
              const on = pl.key === pill;
              return (
                <button
                  key={pl.key}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setPill(pl.key)}
                  className="inline-flex items-center justify-center gap-2"
                  style={{
                    height: 42, padding: "0 17px", borderRadius: 999, border: "none", cursor: "pointer", fontFamily: "inherit",
                    fontSize: 14, fontWeight: 700, whiteSpace: "nowrap",
                    background: on ? "var(--puni-action, #0B8BD4)" : "var(--shop-paper, #fff)",
                    color: on ? "#fff" : "var(--shop-color, #131A22)",
                    boxShadow: on ? "0 8px 18px -8px rgba(11,139,212,.55)" : `inset 0 0 0 1px ${LINE}`,
                  }}
                >
                  {pl.key === "all"
                    ? <Svg d={IC.layers} size={16} />
                    : pl.key === "discord"
                      ? <IDiscord size={16} />
                      : <IGrid size={15} />}
                  {pl.label}
                </button>
              );
            })}
          </div>
          <div className="pap-tools flex items-center justify-between gap-3" style={{ marginTop: 10 }}>
            <h3 className="min-w-0" style={{ fontSize: 16, fontWeight: 750, color: "var(--shop-color, #131A22)", letterSpacing: "-.015em" }}>{search.trim() ? t("Kết quả tìm kiếm", "Search results") : pill === "all" ? t("Sản phẩm", "Products") : (pills.find((pl) => pl.key === pill)?.label ?? t("Sản phẩm", "Products"))}</h3>
            <div className="flex flex-none items-end gap-3">
              <span className="pap-sort relative inline-flex items-center gap-1.5" style={{ fontSize: 13, color: "var(--shop-dim, #5B6B7A)", fontWeight: 600 }}>
                {sort === "asc" ? t("Giá thấp nhất trước", "Lowest price first") : sort === "desc" ? t("Giá cao nhất trước", "Highest price first") : t("Mặc định", "Default")}
                <span style={{ color: "#93A5B5", display: "inline-flex" }}><Svg d={IC.chevD} size={13} /></span>
                <select value={sort} onChange={(e) => setSort(e.target.value as any)} aria-label={t("Sắp xếp sản phẩm", "Sort products")} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                  <option value="pop">{t("Sắp xếp: Mặc định", "Sort: Default")}</option>
                  <option value="asc">{t("Giá: thấp đến cao", "Price: low to high")}</option>
                  <option value="desc">{t("Giá: cao đến thấp", "Price: high to low")}</option>
                </select>
              </span>
            </div>
          </div>
          </>)}

          {/* Lưới thẻ — PHONG CÁCH TỜ GIẤY (mockup v3 đã duyệt,
              Tín lệnh 2026-12-02 12:00): giấy ngà + 2 lớp lót
              lệch đều, bìa dán trong khung giấy, grid-auto-rows
              1fr cho mọi card bằng nhau tuyệt đối. */}
          <div ref={gridRef} data-santa-platform="cards" className={`pap-grid relative grid grid-cols-2 gap-[12px_10px] pb-4 pt-[12px] sm:gap-[18px] ${headerSearch ? "lg:grid-cols-4" : "lg:grid-cols-3"} lg:gap-[24px_20px]`}>
            {showDecorPin && (
              <article className="pap-card flex flex-col">
                {/* Card ghim Trang trí Discord — kiểu A: bìa
                    flush + tag GHIM trắng góc trên-phải bìa (bỏ
                    kẹp giấy của bản giấy v3); chân thẻ là số món
                    + nút ghost "Chi tiết" vào trang bộ sưu tập
                    (mua + thử trang trí làm bên trong). */}
                <button type="button" aria-label={t("Trang trí Discord", "Discord decor")} onClick={() => router.push(DECOR_LIST_PATH)} className="pap-cover block w-full" style={{ aspectRatio: "16/8.6", background: "linear-gradient(120deg,#F04E8C,#FF8A00)" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/decor-pin.jpg" alt="" className="absolute inset-0 h-full w-full object-cover" />
                  <span className="pin-tag absolute inline-flex items-center" style={{ top: 8, right: 8, background: "#fff", color: "#8A6D1F", fontSize: 10, fontWeight: 800, letterSpacing: ".07em", padding: "4px 8px 4px 6px", borderRadius: 999, boxShadow: "0 3px 8px rgba(19,26,34,.18)", gap: 4, zIndex: 4 }}>
                    <span style={{ color: "#E3A008", display: "inline-flex" }}><Svg d={IC.pushpin} size={10} fill /></span>
                    <span className="pin-tag-txt">{t("GHIM", "PINNED")}</span>
                  </span>
                  {/* Mọi món decor bị cổng số dư SubSavr đóng ->
                      nhãn TẠM HẾT HÀNG trên bìa như các thẻ khác
                      (API catalog tính allOutOfStock). */}
                  {catalog.decor.allOutOfStock ? <OutOfStockTag /> : null}
                  <DeliveryTags />
                </button>
                {headerSearch ? (
                  <PubCardBody name={t("Trang trí Discord", "Discord decor")} priceNode={catalog.decor.minPrice != null ? vnd(catalog.decor.minPrice) : null} stat={catalog.stats?.decor ?? null} onClick={() => router.push(DECOR_LIST_PATH)} />
                ) : (
                <div className="flex flex-1 flex-col" style={{ padding: "10px 11px 12px" }}>
                  <h4 style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.32, color: INK, minHeight: 36 }}>{t("Trang trí Discord", "Discord decor")}</h4>
                  {/* Dòng phụ = KHOẢNG GIÁ món decor rẻ nhất – đắt
                      nhất đang bán (Tín lệnh 2026-12-03 21:49 —
                      thay dòng "N bộ sưu tập" dư thừa; số liệu từ
                      API catalog, tính từ giá thật của toàn bộ
                      món). Đáy card bỏ dòng số món — chỉ còn nút
                      Chi tiết ghim sát đáy. */}
                  {catalog.decor.minPrice != null && catalog.decor.maxPrice != null ? (
                    <p style={{ fontSize: 12.5, color: INK, fontWeight: 700, marginTop: 3 }}>{vnd(catalog.decor.minPrice)} – {vnd(catalog.decor.maxPrice)}</p>
                  ) : (
                    <p style={{ fontSize: 11.5, color: MUTED, fontWeight: 500, marginTop: 3 }}>{catalog.decor.collectionCount} {t("bộ sưu tập", "collections")}</p>
                  )}
                  <CardFoot
                    price={null}
                    label={t("Chi tiết", "Details")}
                    variant="ghost"
                    onClick={() => router.push(DECOR_LIST_PATH)}
                  />
                </div>
                )}
              </article>
            )}

            {/* Boost: ĐÚNG 1 CARD GHIM "Boost Discord" (Tín
                lệnh 2026-12-03 13:36 — thay 5 BoostGroupCard có
                segment trong card của lượt gộp trước): bấm vào
                mở TRANG CHI TIẾT BOOST DUY NHẤT /san-pham/boost
                (chọn tháng + thanh kéo số boost + link server ở
                đó; KHÔNG có số lượng — Tín bỏ 2026-12-03 14:42).
                Giá "Giá từ" = gói rẻ nhất; tag TẠM HẾT HÀNG chỉ
                khi MỌI gói đều hết. Hiện khi còn gói khớp lọc/tìm
                (shownBoost rỗng thì ẩn như các card boost trước
                đây). Dòng mốc: 12 mốc chẵn (step 2, 2026-12-03)
                thì rút gọn "2 · 4 · 6 · … · 24" cho khỏi tràn. */}
            {shownBoost.length > 0 && (() => {
              const allPkgs = catalog.boostPackages;
              const minPkg = allPkgs.reduce((a, b) => (a.priceVnd <= b.priceVnd ? a : b), allPkgs[0]);
              const allOut = allPkgs.length > 0 && allPkgs.every((b) => b.outOfStock);
              const openBoost = () => router.push(BOOST_PATH);
              return (
                <article className="pap-card flex flex-col">
                  <button type="button" aria-label="Discord Boost" onClick={openBoost} className="pap-cover block w-full" style={{ aspectRatio: "16/8.6" }}>
                    <PubCover kind="boost" title="Boost Discord" uid="shop-boost-pin" boosts={minPkg.boosts} months={minPkg.months} />
                    {allOut && <OutOfStockTag />}
                    <span className="pin-tag absolute inline-flex items-center" style={{ top: 8, right: 8, background: "#fff", color: "#8A6D1F", fontSize: 10, fontWeight: 800, letterSpacing: ".07em", padding: "4px 8px 4px 6px", borderRadius: 999, boxShadow: "0 3px 8px rgba(19,26,34,.18)", gap: 4, zIndex: 4 }}>
                      <span style={{ color: "#E3A008", display: "inline-flex" }}><Svg d={IC.pushpin} size={10} fill /></span>
                      <span className="pin-tag-txt">{t("GHIM", "PINNED")}</span>
                    </span>
                    <DeliveryTags />
                  </button>
                  {headerSearch ? (
                    <PubCardBody name={t("Boost Discord", "Discord Boost")} priceNode={vnd(minPkg.priceVnd)} stat={catalog.stats?.boost ?? null} onClick={openBoost} />
                  ) : (
                  <div className="flex flex-1 flex-col" style={{ padding: "10px 11px 12px" }}>
                    <h4 style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.32, color: INK, minHeight: 36 }}>{t("Boost Discord", "Discord Boost")}</h4>
                    {/* Dòng phụ = KHOẢNG GIÁ gói rẻ nhất – đắt nhất
                        trong BẢNG GÓI HIỆN HÀNH (Tín lệnh
                        2026-12-03 21:49 — thay dòng "2–200 boost"
                        dư thừa; tính từ dữ liệu gói thật, không
                        hard-code). Đáy card bỏ khối "Giá từ" riêng
                        — chỉ còn nút Chi tiết ghim sát đáy. */}
                    <p style={{ fontSize: 12.5, color: INK, fontWeight: 700, marginTop: 3 }}>{vnd(Math.min(...allPkgs.map((b) => b.priceVnd)))} – {vnd(Math.max(...allPkgs.map((b) => b.priceVnd)))}</p>
                    <CardFoot
                      price={null}
                      label={t("Chi tiết", "Details")}
                      variant="ghost"
                      onClick={openBoost}
                    />
                  </div>
                  )}
                </article>
              );
            })()}

            {shownProducts.map((p) => {
              /* CHƯA CÓ GÓI (variants rỗng): v0 = null -> thẻ
               * hiện "Liên hệ" thay giá (Tín chốt 2026-12-05,
               * bỏ "Giá từ ·" 11:01 cùng ngày); reduce trên
               * mảng rỗng từng trả undefined làm sập render
               * ở v0.priceVnd. */
              const v0 = p.variants.length ? p.variants.reduce((a, b) => (Number(a.priceVnd) <= Number(b.priceVnd) ? a : b), p.variants[0]) : null;
              const noPlans = !v0;
              /* Hết hàng THẬT của sản phẩm catalog: MỌI variant
               * đều cạn StockItem AVAILABLE (stockAvailable là số
               * đếm thật từ DB; server tạo đơn cũng claim đúng kho
               * này và trả OUT_OF_STOCK khi thiếu). Chỉ 1 variant
               * còn hàng là sản phẩm còn mua được -> không gắn. */
              const allOut = p.variants.length > 0 && p.variants.every((v) => variantOut(v));
              return (
                <article key={p.id} className="pap-card flex flex-col">
                  {/* Bìa là NÚT vào TRANG CHI TIẾT RIÊNG
                      /san-pham/<slug> (route thật) — kể cả khi
                      hết hàng khách vẫn vào xem được. */}
                  <button type="button" aria-label={p.name} onClick={() => router.push(p.slug ? productPath({ slug: p.slug, categoryId: p.categoryId }, catalog.categories) : `/user/shop/sp-${p.id}`)} className="pap-cover block w-full" style={{ aspectRatio: "16/8.6" }}>
                    {p.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                    ) : (
                      <Cover name={p.name} catName={p.categoryName} h="100%" badge={false} />
                    )}
                    {allOut && <OutOfStockTag />}
                    {/* Kiểu giao đọc cờ delivery THẬT của sản
                        phẩm (server tính từ fulfillment) — bản
                        cũ khớp tên "capcut" mới cho thủ công,
                        còn lại mặc định tự động là SAI bản chất
                        (YTB giao tay bị gắn tự động, Tín bắt lỗi
                        2026-12-05 15:27).
                        CHƯA CÓ GÓI (noPlans): chưa có kiểu giao ->
                        KHÔNG gắn pill giao hàng (Tín lệnh
                        2026-12-05 11:02). */}
                    {!noPlans && <DeliveryTags manual={p.delivery === "manual"} />}
                  </button>
                  {headerSearch ? (
                    <PubCardBody name={p.name} priceNode={v0 ? vnd(v0.priceVnd) : null} stat={catalog.stats?.products[p.id] ?? null} onClick={() => router.push(p.slug ? productPath({ slug: p.slug, categoryId: p.categoryId }, catalog.categories) : `/user/shop/sp-${p.id}`)} />
                  ) : (
                  <div className="flex flex-1 flex-col" style={{ padding: "10px 11px 12px" }}>
                    <h4 style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.32, color: INK, minHeight: 36 }}>{p.name}</h4>
                    {p.variants.length > 1 ? (
                      <p style={{ fontSize: 11.5, color: MUTED, fontWeight: 500, marginTop: 3 }}>{p.variants.length} {t("gói", "packages")}</p>
                    ) : v0 && v0.name && v0.name !== p.name ? (
                      <p style={{ fontSize: 11.5, color: MUTED, fontWeight: 500, marginTop: 3 }}>{v0.name}</p>
                    ) : null}
                    <CardFoot
                      price={noPlans
                        ? <span style={{ fontSize: 12.5, fontWeight: 700, color: MUTED }}>{t("Liên hệ", "Contact")}</span>
                        : <>{p.variants.length > 1 ? <span style={{ fontSize: 11.5, fontWeight: 600, color: MUTED }}>{t("Từ", "From")} </span> : ""}{vnd(v0!.priceVnd)}</>}
                      label={allOut ? t("Hết hàng", "Sold out") : noPlans ? t("Chi tiết", "Details") : t("Mua ngay", "Buy now")}
                      variant={allOut ? "off" : noPlans ? "ghost" : "primary"}
                      onClick={() => router.push(p.slug ? productPath({ slug: p.slug, categoryId: p.categoryId }, catalog.categories) : `/user/shop/sp-${p.id}`)}
                    />
                  </div>
                  )}
                </article>
              );
            })}

            {shownProducts.length === 0 && shownBoost.length === 0 && !showDecorPin && !hasDecorHits && !searchBusy && (
              <div className="puni-no-match col-span-full py-10 text-center">
                <p role="status">{featuredActive
                  ? t("Chưa có sản phẩm nào được ghim.", "No pinned products yet.", "Закреплённых товаров пока нет.")
                  : t("Không có sản phẩm phù hợp.", "No products match your filters.", "Нет подходящих товаров.")}</p>
                {!featuredActive && hasFilters && (
                  <div className="filter-recovery">
                    {search.trim() && <button type="button" onClick={() => setSearch("")}>
                      {t("Xóa từ khóa", "Clear search", "Очистить поиск")}
                    </button>}
                    {hasPrice && <button type="button" onClick={clearPrice}>
                      {t("Bỏ giới hạn giá", "Clear price range", "Сбросить цену")}
                    </button>}
                    {(pill !== "all" || typeFilter !== "all" || (search.trim() && hasPrice)) &&
                      <button type="button" onClick={resetFilters}>{t("Đặt lại bộ lọc", "Reset filters", "Сбросить фильтры")}</button>}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* KẾT QUẢ TÌM Ở HỌ TRANG TRÍ (route /shop/search —
              xem state decorHits ở đầu component): bộ sưu tập
              khớp + món decor khớp, card cùng kiểu lưới chính,
              bấm vào đi đúng trang chi tiết theo scheme URL
              hiện hành. Chỉ hiện khi đang tìm. */}
          {search.trim().length >= 2 && (searchBusy || decorHits) && (
            <div>
              {searchBusy && !decorHits && (
                <p className="py-4 text-center" style={{ color: MUTED, fontWeight: 600, fontSize: 13.5 }}>{t("Đang tìm trong Trang trí…", "Searching decor…")}</p>
              )}
              {decorHits && decorHits.collections.length > 0 && (
                <>
                  <h3 style={{ fontSize: 15.5, fontWeight: 800, color: INK, letterSpacing: "-.01em", marginTop: 6 }}>{t("Bộ sưu tập", "Collections")}</h3>
                  <div data-santa-platform="cards" className={`pap-grid grid grid-cols-2 gap-[12px_10px] pb-4 pt-[12px] sm:gap-[18px] ${headerSearch ? "lg:grid-cols-4" : "lg:grid-cols-3"} lg:gap-[24px_20px]`}>
                    {decorHits.collections.map((c) => (
                      <article key={c.id} className="pap-card flex flex-col">
                        <button type="button" aria-label={c.name} onClick={() => router.push(decorCollectionPath(c.slug))} className="pap-cover block w-full" style={{ aspectRatio: "16/8.6", background: "linear-gradient(120deg,#F04E8C,#FF8A00)" }}>
                          {c.bannerUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={c.bannerUrl} alt={c.name} loading="lazy" decoding="async" className="pap-banner absolute inset-0 h-full w-full object-cover" />
                          )}
                        </button>
                        {headerSearch ? (
                          <PubCardBody name={c.name} subNode={`${fmtNum(c.productCount)} ${t("món", "items")}`} stat={catalog.stats?.decor ?? null} onClick={() => router.push(decorCollectionPath(c.slug))} />
                        ) : (
                        <div className="flex flex-1 flex-col" style={{ padding: "10px 11px 12px" }}>
                          <h4 style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.32, color: INK, minHeight: 36 }}>{c.name}</h4>
                          <p style={{ fontSize: 11.5, color: MUTED, fontWeight: 500, marginTop: 3 }}>{c.productCount} {t("món", "items")}</p>
                          <CardFoot price={null} label={t("Khám phá", "Explore")} variant="ghost" onClick={() => router.push(decorCollectionPath(c.slug))} />
                        </div>
                        )}
                      </article>
                    ))}
                  </div>
                </>
              )}
              {decorHits && decorHits.items.length > 0 && (
                <>
                  <h3 style={{ fontSize: 15.5, fontWeight: 800, color: INK, letterSpacing: "-.01em", marginTop: 6 }}>{t("Trang trí", "Decor")}</h3>
                  <div data-santa-platform="cards" className={`pap-grid grid grid-cols-2 gap-[12px_10px] pb-4 pt-[12px] sm:gap-[18px] ${headerSearch ? "lg:grid-cols-4" : "lg:grid-cols-3"} lg:gap-[24px_20px]`}>
                    {decorHits.items.map((p) => (
                      <article key={p.id} className="pap-card flex flex-col">
                        <button type="button" aria-label={p.name} onClick={() => router.push(decorItemPath(p.collectionSlug, p))} className="pap-cover block w-full" style={{ aspectRatio: "16/8.6", background: "#FFFFFF" }}>
                          {(p.animUrl || p.imageUrl) ? (
                            <DecorCoverPreview kind={p.kind} imageUrl={p.imageUrl} animUrl={p.animUrl} name={p.name} />
                          ) : <Cover name={p.name} catName="Trang trí Discord" h="100%" badge={false} />}
                          {p.outOfStock ? <OutOfStockTag /> : null}
                        </button>
                        {headerSearch ? (
                          <PubCardBody name={p.name} priceNode={vnd(p.price)} stat={catalog.stats?.decor ?? null} onClick={() => router.push(decorItemPath(p.collectionSlug, p))} />
                        ) : (
                        <div className="flex flex-1 flex-col" style={{ padding: "10px 11px 12px" }}>
                          <h4 style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.32, color: INK, minHeight: 36 }}>{p.name}</h4>
                          <p style={{ fontSize: 11.5, color: MUTED, fontWeight: 500, marginTop: 3 }}>{p.collectionName}</p>
                          <CardFoot price={vnd(p.price)} label={t("Chi tiết", "Details")} variant="ghost" onClick={() => router.push(decorItemPath(p.collectionSlug, p))} />
                        </div>
                        )}
                      </article>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}

      {/* Dòng hỗ trợ: bề mặt CÔNG KHAI (headerSearch) ĐÃ đưa
          dòng này lên FOOTER chung (Tín lệnh 2026-12-04 14:18)
          nên ở đây chỉ còn hiện trong Mini App. */}
      {!headerSearch && (catalog.supportEmail || catalog.inviteUrl) ? (
        <p className="mt-8 text-center" style={{ fontSize: 13.5, color: MUTED, lineHeight: 1.6 }}>
          {t("Cần hỗ trợ về đơn hàng? ", "Need help with your order? ")}
          {catalog.supportEmail ? (
            <>
              {t("Gửi email cho shop: ", "Email the shop: ")}
              <a href={`mailto:${catalog.supportEmail}`} style={{ fontWeight: 800, color: "#078A77", overflowWrap: "anywhere" }}>{catalog.supportEmail}</a>
            </>
          ) : null}
          {/* Lựa chọn song song với email (Tín lệnh 2026-12-03
              17:59): tham gia server Discord chính thức của
              shop — link thật, mở tab mới. */}
          {catalog.inviteUrl ? (
            <>
              {catalog.supportEmail ? t(" hoặc ", " or ") : ""}
              <a href={catalog.inviteUrl} target="_blank" rel="noreferrer noopener" style={{ fontWeight: 800, color: "#078A77" }}>{catalog.supportEmail ? t("tham gia server Discord", "join the Discord server") : t("Tham gia server Discord", "Join the Discord server")}</a>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

/* ---------- TRANG CHI TIẾT SẢN PHẨM (route thật /user/shop/<key>) ----------
 * Tín lệnh 2026-12-02 22:03 kèm ảnh: bấm vào sản phẩm trong shop
 * /user CHỈ xổ panel mua ngay trong lưới là SAI — phải là 1
 * TRANG CHI TIẾT RIÊNG có URL riêng, đủ các mục theo thứ tự:
 * hàng quay lại -> ẢNH BÌA -> DANH MỤC -> TÊN -> giá -> MÔ TẢ ->
 * FORM MUA HÀNG -> ĐÁNH GIÁ -> SẢN PHẨM LIÊN QUAN. Route:
 * /user/shop/boost-<id gói> và /user/shop/sp-<id sản phẩm>
 * (middleware rewrite sang /w/user/shop/<key>, shell trao key
 * xuống đây qua prop detailKey). Form mua là BuyNowPanel ở chế
 * độ pageMode — TOÀN BỘ logic cũ (chọn gói/số lượng/phương thức
 * SePay/Boltcoin/PayMeGate theo cổng sẵn sàng, link invite Boost,
 * khoá khi hết hàng) chuyển nguyên vẹn, chỉ đổi nơi đặt; khối
 * Đánh giá do BuyNowPanel nối tiếp ngay sau form như ở panel.
 * Back của trình duyệt từ route này về đúng lưới shop (điều
 * hướng từ lưới là router.push sang route thật). */
function ShopDetailPage({ api, detailKey }: { api: Api; detailKey: string }) {
  const cart = useCart();
  const { t, setCatalogRates } = cart;
  const router = useRouter();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadErr, setLoadErr] = useState("");
  /* Nút "‹ Quay lại cửa hàng": lùi ĐÚNG 1 nấc bằng
   * router.back() khi mục history liền trước là trang shop
   * (dấu history — xem readShopHistMark); deep-link không có
   * nấc trước thì replace về lưới. Bắt buộc đọc dấu TRƯỚC khi
   * effect mount bên dưới ghi dấu của chính trang này. */
  const fromShopRef = useRef<boolean | null>(null);
  if (fromShopRef.current === null && typeof window !== "undefined") {
    const mark = readShopHistMark();
    fromShopRef.current = mark >= 1 && mark === window.history.length - 1;
  }
  useEffect(() => { writeShopHistMark(); }, []);
  // Sang sản phẩm liên quan (cùng route, đổi detailKey): về
  // đầu trang. Từ lần đổi key THỨ HAI trở đi, mục history
  // liền trước chắc chắn là trang chi tiết vừa xem (đi tiếp
  // bằng link liên quan của chính trang này) -> nút Quay lại
  // được dùng router.back().
  const firstKeyRef = useRef(true);
  useEffect(() => {
    try { window.scrollTo(0, 0); } catch { /* noop */ }
    writeShopHistMark();
    if (firstKeyRef.current) { firstKeyRef.current = false; return; }
    fromShopRef.current = true;
  }, [detailKey]);
  const goBackToShop = useCallback(() => {
    if (fromShopRef.current) router.back();
    else router.replace("/");
  }, [router]);

  useEffect(() => {
    let alive = true;
    api("/api/activity/user/shop/catalog")
      .then((d: any) => {
        if (!alive) return;
        FXSTATE = { currency: d?.fx?.currency || "VND", rates: d?.fx?.rates || null, lang: d?.fx?.lang || "vi" };
        setCatalogRates(FXSTATE.rates);
        setCatalog(d);
      })
      .catch((e: any) => { if (alive) setLoadErr(String(e?.message || "Không tải được sản phẩm.")); });
    return () => { alive = false; };
  }, [api, setCatalogRates]);

  const boostId = detailKey.startsWith("boost-") ? Number(detailKey.slice("boost-".length)) : null;
  const productId = detailKey.startsWith("sp-") ? detailKey.slice("sp-".length) : null;
  const pkg = boostId != null && catalog ? catalog.boostPackages.find((b) => b.id === boostId) : undefined;
  const product = productId && catalog ? catalog.products.find((p) => p.id === productId) : undefined;
  const target: BuyTarget | null = pkg ? { type: "boost", pkg } : product ? { type: "catalog", product } : null;

  const backRow = (
    <BackLink onClick={goBackToShop}>{t("Quay lại cửa hàng", "Back to shop")}</BackLink>
  );

  if (loadErr) {
    return (
      <div className="py-6">
        {backRow}
        <section className="mt-4 rounded-[22px] bg-white p-5" style={{ border: "1px solid #F3C4BC" }}>
          <p style={{ fontSize: 14, fontWeight: 700, color: "#B3261E" }}>{t("Chưa tải được sản phẩm", "Could not load this product")}</p>
          <p className="mt-1" style={{ fontSize: 13, color: MUTED, lineHeight: 1.6 }}>{loadErr}</p>
        </section>
      </div>
    );
  }
  if (!catalog) {
    return (
      <div className="py-6">
        {backRow}
        <section className="mt-4 flex items-center gap-3 rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}` }}>
          <span className="inline-block h-5 w-5 animate-spin rounded-full border-[3px] border-slate-200" style={{ borderTopColor: "#0B8BD4" }} />
          <p style={{ fontSize: 14, fontWeight: 600, color: MUTED }}>{t("Đang tải sản phẩm…", "Loading product…")}</p>
        </section>
      </div>
    );
  }
  if (!target) {
    return (
      <div className="py-6">
        {backRow}
        <section className="mt-4 rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}` }}>
          <p style={{ fontSize: 15, fontWeight: 800 }}>{t("Không tìm thấy sản phẩm này", "Product not found")}</p>
          <p className="mt-1" style={{ fontSize: 13.5, color: MUTED, lineHeight: 1.6 }}>{t("Sản phẩm có thể đã ngừng bán — quay lại cửa hàng để xem các sản phẩm đang bán.", "This item may no longer be on sale — head back to the shop to browse what's available.")}</p>
        </section>
      </div>
    );
  }

  const isBoost = target.type === "boost";
  const catLabel = isBoost ? "Boost" : (product?.categoryName || "");
  const catColor = isBoost ? "#1D6FF2" : MUTED;
  const name = isBoost ? pkg!.name : product!.name;
  /* CHƯA CÓ GÓI: giá hiện "Liên hệ" + khối liên hệ thay
   * panel mua (Tín chốt 2026-12-05) — minVariant từng là
   * undefined trên mảng rỗng làm sập trang ở priceVnd. */
  const noPlans = !!product && product.variants.length === 0;
  const minVariant = product && product.variants.length ? product.variants.reduce((a, b) => (Number(a.priceVnd) <= Number(b.priceVnd) ? a : b), product.variants[0]) : null;
  const priceText = isBoost ? vnd(pkg!.priceVnd) : noPlans ? t("Liên hệ", "Contact") : `${product!.variants.length > 1 ? `${t("Giá từ", "From")} ` : ""}${vnd(minVariant!.priceVnd)}`;
  const allOut = product ? product.variants.length > 0 && product.variants.every((v) => variantOut(v)) : false;
  /* Mô tả: sản phẩm catalog lấy NGUYÊN VĂN trường description
   * sẵn có (trống thì không hiện mục này — không bịa); gói Boost
   * dùng câu mô tả CHUẨN của trang chi tiết boost công khai
   * (PUB_DICT.boostBoxDesc, đủ ngôn ngữ như trang công khai). */
  const boostDesc = isBoost ? PUB_DICT[FXSTATE.lang].boostBoxDesc.replace("{boosts}", String(pkg!.boosts)).replace("{months}", String(pkg!.months)) : null;
  const description = isBoost ? boostDesc : (product?.description || null);

  /* Sản phẩm liên quan: catalog = cùng danh mục (thiếu bạn cùng
   * danh mục thì lấy sản phẩm khác đang bán). BOOST LÀ 1 SẢN
   * PHẨM DUY NHẤT (Tín lệnh 2026-12-03 14:42): chi tiết boost
   * KHÔNG liệt kê các gói boost lẻ làm "liên quan" nữa — liên
   * quan của boost = sản phẩm KHÁC (catalog); không có thì ẩn
   * rail. Card TRẮNG + chân "Xem chi tiết" như lưới, bấm sang
   * trang chi tiết của chúng. */
  const relatedProducts: Product[] = product
    ? (() => {
        const others = catalog.products.filter((p) => p.id !== product.id);
        const sameCat = product.categoryId ? others.filter((p) => String(p.categoryId || "") === String(product.categoryId)) : [];
        return (sameCat.length ? sameCat : others).slice(0, 6);
      })()
    : pkg
      ? catalog.products.slice(0, 6)
      : [];

  return (
    <div className="py-6">
      <style>{PAPER_CSS}</style>
      {backRow}

      {/* ẢNH BÌA lớn */}
      <div className="pap-cover mt-3" style={{ aspectRatio: "16/8.6", borderRadius: 22 }}>
        {isBoost ? (
          <PubCover kind="boost" title={pkg!.name} uid={`detail-${pkg!.id}`} boosts={pkg!.boosts} months={pkg!.months} />
        ) : product!.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={product!.imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <Cover name={product!.name} catName={product!.categoryName} h="100%" badge={false} />
        )}
        {(isBoost ? pkg!.outOfStock : allOut) && <OutOfStockTag />}
      </div>

      {/* DANH MỤC -> TÊN -> GIÁ -> MÔ TẢ */}
      <div className="mt-5">
        {catLabel && (
          <p style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: ".13em", textTransform: "uppercase", color: catColor }}>{catLabel}</p>
        )}
        <h2 style={{ fontSize: "clamp(24px,4.5vw,32px)", fontWeight: 900, letterSpacing: "-.025em", lineHeight: 1.2, marginTop: 6 }}>{name}</h2>
        <p className="mt-2.5" style={{ fontSize: 22, fontWeight: 900, letterSpacing: "-.01em" }}>{priceText}</p>
        {isBoost && (
          <p style={{ fontSize: 13.5, color: MUTED, fontWeight: 600, marginTop: 4 }}>{pkg!.boosts} boost · {pkg!.months} {t("tháng", "month(s)")}</p>
        )}
        {description && (
          <p className="mt-3.5 whitespace-pre-wrap" style={{ fontSize: 14.5, color: "#3D3D42", lineHeight: 1.65 }}>{description}</p>
        )}
      </div>

      {/* FORM MUA HÀNG (+ ĐÁNH GIÁ nối tiếp trong BuyNowPanel);
          tạo đơn xong ĐI THẲNG trang checkout của đơn — panel
          thanh toán tại chỗ đã gỡ (chuẩn hoá 2026-12-02 23:27).
          Sản phẩm CHƯA CÓ GÓI: thay panel mua bằng khối LIÊN
          HỆ dùng ĐÚNG kênh shop đang công khai ở chân trang —
          server Discord (khách mở ticket Mua hàng trong đó) +
          email hỗ trợ; không bịa kênh mới. */}
      <div className="mt-5">
        {noPlans ? (
          <section className="rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}` }}>
            <p style={{ fontSize: 15, fontWeight: 800 }}>{t("Sản phẩm chưa có gói bán", "No plans on sale yet")}</p>
            <p className="mt-1.5" style={{ fontSize: 13.5, color: MUTED, lineHeight: 1.6 }}>{t("Liên hệ shop để được tư vấn và đặt mua ngay:", "Contact the shop for advice and to order right away:")}</p>
            <div className="mt-3.5 flex flex-wrap gap-2.5">
              {catalog.inviteUrl ? (
                <a href={catalog.inviteUrl} target="_blank" rel="noreferrer noopener" style={{ background: "#2563EB", color: "#fff", borderRadius: 12, padding: "11px 18px", fontWeight: 800, fontSize: 14, textDecoration: "none" }}>{t("Mở ticket mua hàng trên Discord", "Open a purchase ticket on Discord")}</a>
              ) : null}
              {catalog.supportEmail ? (
                <a href={`mailto:${catalog.supportEmail}`} style={{ background: "#fff", color: INK, borderRadius: 12, padding: "11px 18px", fontWeight: 800, fontSize: 14, textDecoration: "none", boxShadow: `inset 0 0 0 1.5px ${LINE}` }}>{catalog.supportEmail}</a>
              ) : null}
            </div>
          </section>
        ) : (
          <BuyNowPanel api={api} target={target} pay={catalog.pay} pageMode onPay={(p) => router.push(`/checkout/${p.code}`)} onClose={goBackToShop} />
        )}
      </div>

      {/* SẢN PHẨM LIÊN QUAN — 1 HÀNG KÉO NGANG (Tín lệnh
          2026-12-02 22:25): card giữ khổ như card lưới shop,
          chừa mép card kế tiếp ló ra để khách thấy còn kéo
          tiếp; ẩn thanh cuộn (.pap-hscroll trong PAPER_CSS). */}
      {relatedProducts.length > 0 && (
        <section className="mt-8">
          <p style={{ fontSize: 16.5, fontWeight: 800 }}>{t("Sản phẩm liên quan", "Related products")}</p>
          <div data-santa-platform="cards" className="pap-hscroll mt-2">
            {relatedProducts.map((p) => {
              const v0 = p.variants.length ? p.variants.reduce((a, b) => (Number(a.priceVnd) <= Number(b.priceVnd) ? a : b), p.variants[0]) : null;
              const pNoPlans = !v0;
              const pOut = p.variants.length > 0 && p.variants.every((v) => variantOut(v));
              return (
                <article key={`rel-sp-${p.id}`} className="pap-card flex flex-col">
                  <button type="button" aria-label={p.name} onClick={() => router.push(p.slug ? productPath({ slug: p.slug, categoryId: p.categoryId }, catalog.categories) : `/user/shop/sp-${p.id}`)} className="pap-cover block w-full" style={{ aspectRatio: "16/8.6" }}>
                    {p.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                    ) : (
                      <Cover name={p.name} catName={p.categoryName} h="100%" badge={false} />
                    )}
                    {pOut && <OutOfStockTag />}
                  </button>
                  <div className="flex flex-1 flex-col" style={{ padding: "10px 11px 12px" }}>
                    <h4 style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.32, color: INK, minHeight: 36 }}>{p.name}</h4>
                    {p.variants.length > 1 && <p style={{ fontSize: 11.5, color: MUTED, fontWeight: 500, marginTop: 3 }}>{p.variants.length} {t("gói", "packages")}</p>}
                    <CardFoot
                      price={pNoPlans
                        ? <span style={{ fontSize: 12.5, fontWeight: 700, color: MUTED }}>{t("Liên hệ", "Contact")}</span>
                        : <>{p.variants.length > 1 ? <span style={{ fontSize: 11.5, fontWeight: 600, color: MUTED }}>{t("Từ", "From")} </span> : ""}{vnd(v0!.priceVnd)}</>}
                      label={pOut ? t("Hết hàng", "Sold out") : pNoPlans ? t("Chi tiết", "Details") : t("Mua ngay", "Buy now")}
                      variant={pOut ? "off" : pNoPlans ? "ghost" : "primary"}
                      onClick={() => router.push(p.slug ? productPath({ slug: p.slug, categoryId: p.categoryId }, catalog.categories) : `/user/shop/sp-${p.id}`)}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

/* ---------- TRANG CHECKOUT CỦA 1 ĐƠN (/user/checkout/<mã>) ----------
 * Tín lệnh 2026-12-02 23:27: "Mua hàng -> trang checkout (nếu
 * lỡ mất trang checkout thì vào Đơn hàng vẫn hiện đến khi hết
 * thời gian chờ) -> thanh toán -> giao hàng". Đây là NHÀ DUY
 * NHẤT của thanh toán ở cửa web: tạo đơn từ mọi form mua
 * (Premium/Boost/Decor) + giỏ hàng đều điều hướng về đây; mục
 * Đơn hàng mở lại đúng trang này cho đơn đang chờ.
 * Trang gồm: tóm tắt đơn (từ pay-info), ĐỒNG HỒ ĐẾM NGƯỢC hạn
 * chờ (expiresAt của đơn), PaymentPanel dùng chung (chọn/đổi
 * cổng + chi tiết thanh toán + tự poll trạng thái -> giao
 * hàng hiện ngay tại đây khi tiền về). Hết hạn chờ: khoá toàn
 * bộ khối thanh toán, hiện thẻ hết hạn rõ ràng (server cũng
 * chặn chọn cổng khi quá hạn — fail-closed 2 lớp). */
function CheckoutPage({ api, code }: { api: Api; code: string }) {
  const cart = useCart();
  const { t, setCatalogRates } = cart;
  const router = useRouter();
  const clean = code.trim().toUpperCase();
  const [kind, setKind] = useState<PayView["kind"] | null>(clean.startsWith("BST") ? "boost" : null);
  const [info, setInfo] = useState<any | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const sigRef = useRef("");
  const kindRef = useRef<PayView["kind"] | null>(kind);
  kindRef.current = kind;

  const fetchInfo = useCallback(async (k: PayView["kind"]) => {
    const path = k === "boost"
      ? `/api/activity/user/shop/boost-pay-info?code=${encodeURIComponent(clean)}`
      : k === "decor"
        ? `/api/activity/user/shop/decor/pay-info?code=${encodeURIComponent(clean)}`
        : `/api/activity/user/shop/pay-info?code=${encodeURIComponent(clean)}`;
    return api(path);
  }, [api, clean]);

  // FX cho định dạng tiền (như các trang shop khác: nạp catalog
  // 1 lần để FXSTATE đúng ngôn ngữ/tiền tệ khách đã chọn; lỗi
  // thì giữ mặc định VNĐ — không chặn checkout).
  useEffect(() => {
    let alive = true;
    const update = (fx: Catalog["fx"] | null) => {
      if (!alive) return;
      FXSTATE = { currency: fx?.currency || "VND", rates: fx?.rates || null, lang: fx?.lang || "vi" };
      setCatalogRates(FXSTATE.rates);
    };
    api("/api/activity/user/shop/catalog")
      .then((d: Catalog) => update(d?.fx ?? null))
      .catch(() => update(null));
    return () => { alive = false; };
  }, [api, setCatalogRates]);

  // Tải lần đầu + PHÂN GIẢI LOẠI ĐƠN theo mã: BST = boost;
  // PUNI = thử catalog trước, 404 (không phải đơn của khách ở
  // DB catalog) thì thử decor. Cả hai đều 404 -> không tìm thấy.
  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        if (kindRef.current) {
          const d = await fetchInfo(kindRef.current);
          if (dead) return;
          sigRef.current = JSON.stringify(d);
          setInfo(d);
          return;
        }
        try {
          const d = await fetchInfo("catalog");
          if (dead) return;
          setKind("catalog");
          sigRef.current = JSON.stringify(d);
          setInfo(d);
        } catch (e: any) {
          if (e?.status !== 404) throw e;
          const d2 = await fetchInfo("decor");
          if (dead) return;
          setKind("decor");
          sigRef.current = JSON.stringify(d2);
          setInfo(d2);
        }
      } catch (e: any) {
        if (dead) return;
        if (e?.status === 404) setNotFound(true);
        else setLoadErr(String(e?.message || t("Không tải được đơn.", "Could not load the order.")));
      }
    })();
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchInfo]);

  const status = String(info?.status || "");
  const live = status === "AWAITING_PAYMENT" || status === "PAID" || status === "FULFILLING";

  // Poll pay-info 10s khi đơn còn "sống": cập nhật tóm tắt +
  // trạng thái + hạn chờ (PaymentPanel tự poll 5s cho khối
  // thanh toán của nó; ở đây chỉ đổi state khi dữ kiện THẬT
  // khác — tránh panel bị reset vô ích).
  useEffect(() => {
    if (!kind || !live) return;
    const iv = setInterval(() => {
      fetchInfo(kind)
        .then((d: any) => {
          const s = JSON.stringify(d);
          if (s !== sigRef.current) { sigRef.current = s; setInfo(d); }
        })
        .catch(() => { /* vòng sau hỏi tiếp */ });
    }, 10000);
    return () => clearInterval(iv);
  }, [fetchInfo, kind, live]);

  const pay: PayView | null = info && kind
    ? kind === "decor"
      ? payViewFromOrder({ code: info.orderCode, status: info.status, total: info.total, payData: info.payData, method: info.method, methods: info.methods, expiresAt: info.expiresAt }, "decor")
      : payViewFromOrder(info, kind)
    : null;

  const expiresMs = pay?.expiresAt ? new Date(pay.expiresAt).getTime() : null;
  const awaiting = pay?.status === "AWAITING_PAYMENT";
  // Tick 1s cho đồng hồ đếm ngược khi còn chờ + còn hạn.
  useEffect(() => {
    if (!awaiting || !expiresMs) return;
    const iv = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [awaiting, expiresMs]);
  const remainMs = expiresMs != null ? expiresMs - nowMs : null;
  const clockExpired = !!awaiting && remainMs != null && remainMs <= 0;
  const isExpired = pay?.status === "EXPIRED" || clockExpired;
  const isCanceled = pay?.status === "CANCELED";
  const remainText = remainMs != null && remainMs > 0
    ? (() => { const s = Math.floor(remainMs / 1000); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const ss = s % 60; const mm = h > 0 ? String(m).padStart(2, "0") : String(m); return `${h > 0 ? `${h}:` : ""}${mm}:${String(ss).padStart(2, "0")}`; })()
    : null;

  const goOrders = useCallback(() => router.push("/orders"), [router]);

  /* Dòng tóm tắt món theo từng loại đơn (dữ kiện từ pay-info). */
  const summaryLines: string[] = (() => {
    if (!info || !kind) return [];
    if (kind === "catalog") {
      const items = Array.isArray(info.items) ? info.items : [];
      return items.map((it: any) => `${it.productName}${it.variantName ? ` · ${it.variantName}` : ""} ×${it.quantity}`);
    }
    if (kind === "boost") {
      return [info.packageName ? `${info.packageName} · ${info.boosts} boost · ${info.months} ${t("tháng", "month(s)")}` : ""].filter(Boolean);
    }
    const s = info.summary;
    return s ? [`${s.productName}${s.variantName ? ` · ${s.variantName}` : ""} ×${s.quantity}`] : [];
  })();
  const totalVndNum = kind === "catalog" ? Number(info?.payableVnd ?? 0) : kind === "boost" ? Number(info?.payableVnd ?? 0) : Number(info?.total ?? 0);

  return (
    <div className="py-6">
      <BackLink onClick={goOrders}>{t("Đơn hàng của tôi", "My orders")}</BackLink>
      <h2 className="mt-2" style={{ fontSize: "clamp(24px,4vw,32px)", fontWeight: 900, letterSpacing: "-.03em", lineHeight: 1.15 }}>{t("Thanh toán", "Checkout")}</h2>

      {notFound ? (
        <section className="mt-5 rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}` }}>
          <p style={{ fontSize: 15, fontWeight: 800 }}>{t("Không tìm thấy đơn", "Order not found")} {clean}</p>
          <p className="mt-1" style={{ fontSize: 13.5, color: MUTED, lineHeight: 1.6 }}>{t("Đơn không tồn tại hoặc không thuộc về tài khoản của bạn. Kiểm tra lại ở mục Đơn hàng nhé.", "This order doesn't exist or isn't yours. Check the Orders section.")}</p>
          <button type="button" onClick={goOrders} className="mt-4 text-white" style={{ background: KK_BTN_BG, color: "#fff", borderRadius: 999, padding: "11px 20px", fontWeight: 700, fontSize: 14 }}>{t("Đi tới Đơn hàng", "Go to Orders")}</button>
        </section>
      ) : loadErr ? (
        <section className="mt-5 rounded-[22px] bg-white p-5" style={{ border: "1px solid #F3C4BC" }}>
          <p style={{ fontSize: 14, fontWeight: 700, color: "#B3261E" }}>{t("Chưa tải được đơn", "Could not load the order")}</p>
          <p className="mt-1" style={{ fontSize: 13, color: MUTED, lineHeight: 1.6 }}>{loadErr}</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-3 bg-white" style={{ borderRadius: 999, padding: "9px 18px", fontWeight: 700, fontSize: 13.5, boxShadow: `inset 0 0 0 1px ${LINE}` }}>{t("Thử lại", "Retry")}</button>
        </section>
      ) : !pay ? (
        <section className="mt-5 flex items-center gap-3 rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}` }}>
          <span className="inline-block h-5 w-5 animate-spin rounded-full border-[3px] border-slate-200" style={{ borderTopColor: "#0B8BD4" }} />
          <p style={{ fontSize: 14, fontWeight: 600, color: MUTED }}>{t("Đang tải đơn…", "Loading order…")}</p>
        </section>
      ) : (
        <>
          {/* TÓM TẮT ĐƠN */}
          <section data-santa-platform="self" className="mt-5 rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}`, boxShadow: "0 1px 2px rgba(16,16,20,.04),0 6px 20px -6px rgba(16,16,20,.07)" }}>
            <p style={{ fontSize: 12, fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: MUTED }}>{t("Tóm tắt đơn", "Order summary")} · {pay.code}</p>
            {summaryLines.length > 0 && (
              <ul className="mt-2.5 space-y-1">
                {summaryLines.map((ln, i) => (
                  <li key={i} style={{ fontSize: 14.5, fontWeight: 700, lineHeight: 1.45 }}>{ln}</li>
                ))}
              </ul>
            )}
            {kind === "catalog" && Number(info?.discountVnd || 0) > 0 && (
              <p className="mt-2" style={{ fontSize: 13, fontWeight: 600, color: "#12703C" }}>{t("Đã giảm:", "Discount:")} −{vnd(info.discountVnd)}</p>
            )}
            <div className="mt-3 flex items-baseline justify-between gap-3" style={{ borderTop: `1px solid ${LINE}`, paddingTop: 12 }}>
              <span style={{ fontSize: 13.5, fontWeight: 700, color: MUTED }}>{t("Tổng phải trả", "Total due")}</span>
              <b style={{ fontSize: 19, fontWeight: 900 }}>{pay.payableText ?? vnd(totalVndNum)}</b>
            </div>
          </section>

          {/* ĐỒNG HỒ ĐẾM NGƯỢC hạn chờ — chỉ khi đơn còn chờ
              thanh toán và server có hạn giữ chỗ. */}
          {awaiting && expiresMs != null && !isExpired && (
            <div className="mt-4 flex items-center gap-3 rounded-[18px] px-4 py-3.5" style={{ background: "#FBF3DF", border: "1px solid #F0E2B6" }} role="timer">
              <span style={{ color: "#9A6B0F" }}><Svg d={IC.clock} size={20} /></span>
              <p style={{ fontSize: 13.5, fontWeight: 600, color: "#7A6414", lineHeight: 1.5 }}>
                {t("Thời gian giữ đơn còn lại:", "Time left to pay:")} <b className="num" style={{ fontSize: 15, color: "#9A6B0F" }}>{remainText ?? "—"}</b>
                <span className="block" style={{ fontSize: 12.5 }}>{t("Hoàn tất thanh toán trước khi hết giờ — quá hạn đơn tự huỷ. Lỡ rời trang này, vào mục Đơn hàng để mở lại.", "Pay before the timer runs out — the order cancels itself after that. If you leave this page, reopen it from Orders.")}</span>
              </p>
            </div>
          )}

          {/* HẾT HẠN / ĐÃ HUỶ: khoá thanh toán, không panel. */}
          {(isExpired || isCanceled) ? (
            <section className="mt-4 rounded-[22px] bg-white p-5" style={{ border: "1px solid #F3C4BC" }}>
              <p style={{ fontSize: 15.5, fontWeight: 800, color: "#B3261E" }}>{isExpired ? t("Đơn đã hết thời gian chờ thanh toán", "This order's payment window has expired") : t("Đơn đã bị huỷ", "This order was canceled")}</p>
              <p className="mt-1" style={{ fontSize: 13.5, color: MUTED, lineHeight: 1.6 }}>{t("Đơn này không còn thanh toán được nữa. Nếu vẫn muốn mua, quay lại cửa hàng tạo đơn mới nhé.", "This order can no longer be paid. Head back to the shop to create a new order.")}</p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <button type="button" onClick={() => router.push("/")} className="text-white" style={{ background: KK_BTN_BG, color: "#fff", borderRadius: 999, padding: "11px 20px", fontWeight: 700, fontSize: 14 }}>{t("Về cửa hàng", "Back to shop")}</button>
                <button type="button" onClick={goOrders} className="bg-white" style={{ borderRadius: 999, padding: "11px 20px", fontWeight: 700, fontSize: 14, boxShadow: `inset 0 0 0 1px ${LINE}` }}>{t("Đi tới Đơn hàng", "Go to Orders")}</button>
              </div>
            </section>
          ) : (
            <>
              <div className="mt-4">
                <PaymentPanel api={api} pay={pay} onClose={goOrders} />
              </div>
              {/* ĐÁNH GIÁ SAU KHI GIAO (Tín lệnh 2026-12-03 06:12):
                  đơn catalog đã giao/hoàn tất -> form feedback
                  DÙNG CHUNG FeedbackBlock của mục Đơn hàng (chọn
                  sản phẩm + sao 1–5 bắt buộc + nội dung + ảnh) —
                  MỘT form duy nhất cho cả 2 bề mặt, ghi cùng bảng
                  Feedback. Từ 2026-12-03 14:42 đơn BOOST đã giao
                  (FULFILLED) cũng gắn: route feedback rẽ mã BST
                  sang kênh đánh giá của sản phẩm Boost. Decor vẫn
                  không có kênh Feedback theo đơn nên không gắn. */}
              {((kind === "catalog" && (status === "DELIVERED" || status === "COMPLETED")) || (kind === "boost" && status === "FULFILLED")) && (
                <section data-santa-platform="self" className="mt-4 rounded-[22px] bg-white px-5 pb-5 pt-1" style={{ border: `1px solid ${LINE}`, boxShadow: "0 1px 2px rgba(16,16,20,.04),0 6px 20px -6px rgba(16,16,20,.07)" }}>
                  <FeedbackBlock api={api} code={clean} />
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Cửa vào của shop web: checkoutCode (route
 *  /user/checkout/<mã>) -> TRANG CHECKOUT của đơn; detailKey
 *  (route /user/shop/<key>) -> TRANG CHI TIẾT SẢN PHẨM; không
 *  thì lưới shop như cũ. Mini App không dùng component này
 *  (shop riêng). */
export default function WebShopV10({ api, detailKey, checkoutCode, initialPill, initialCatSlug, searchText, onSearchTextChange, headerSearch, featuredPins, allMode }: { api: Api; detailKey?: string; checkoutCode?: string; initialPill?: string; initialCatSlug?: string; searchText?: string; onSearchTextChange?: (q: string) => void; headerSearch?: boolean; featuredPins?: { productIds: number[]; boost: boolean; decor: boolean } | null; allMode?: boolean }) {
  if (checkoutCode) return <CheckoutPage api={api} code={checkoutCode} />;
  if (detailKey) return <ShopDetailPage api={api} detailKey={detailKey} />;
  return <WebShopGrid api={api} initialPill={initialPill} initialCatSlug={initialCatSlug} searchText={searchText} onSearchTextChange={onSearchTextChange} headerSearch={headerSearch} featuredPins={featuredPins} allMode={allMode} />;
}

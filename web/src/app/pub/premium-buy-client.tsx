"use client";

/** TRANG CHI TIẾT PREMIUM WEB (/premium/<slug>) — render qua
 *  KHUNG DÙNG CHUNG KkDetailFrame + các mảnh panel dùng chung
 *  panel-bits (đồng bộ 2026-12-04 theo lệnh Tín 15:15: trang
 *  Premium và trang chi tiết chuẩn dùng CHUNG một khung/một
 *  bộ component; điểm khác DUY NHẤT là khối CHỌN GÓI của
 *  Premium cùng các trường riêng thật của họ này — flash,
 *  bảo hành/kiểu giao từng gói, buyNote). Trước đây file này
 *  tự chép tay toàn bộ hero + panel nên trôi lệch khỏi bản
 *  chuẩn (nút Áp dụng mã navy thay vì gradient chuẩn, trạng
 *  thái đã-áp-mã khác cấu trúc, icon giỏ khác path).
 *  LUỒNG TIỀN THEO PHIÊN (buyMode do server chốt — CÙNG
 *  nguồn sự thật với header công khai):
 *  - "dash": khách có phiên dashboard -> form submit về
 *    server action buyPremiumAction (createPremiumOrder chốt
 *    lại flash -> mã giảm ở server) như cũ.
 *  - "web": khách đăng nhập tại CỬA WEB (phiên activity
 *    via="web" — popup Discord) -> tạo đơn qua ĐÚNG
 *    đường mua trực tiếp của cửa hàng (POST
 *    /api/activity/user/shop/buy -> createDiscordPendingOrder,
 *    cùng engine các họ catalog/Boost/Decor) rồi sang
 *    /checkout/<mã đơn>. Trước 2026-12-05 panel chỉ nhận
 *    phiên dashboard nên khách web đã đăng nhập vẫn thấy
 *    card đăng nhập (Tín báo 00:07 2026-12-05).
 *  - "guest": chưa phiên nào -> panel đầy đủ + card mời
 *    đăng nhập như chốt hiện hành.
 *  Ở đây chỉ là VIEW + xem trước số tiền đúng công thức
 *  server; tiền chốt ở tầng tạo đơn của từng đường.
 *  KHÁCH CHƯA ĐĂNG NHẬP (Tín hỏi lại 2026-12-04 17:28 "Mã giảm
 *  giá form mua đâu"): panel mua HIỆN ĐẦY ĐỦ như khách đã đăng
 *  nhập — gồm hàng mã giảm giá — thay vì hộp mời đăng nhập trơ
 *  như trước (khách vãng lai tưởng shop không có mã). Khác biệt
 *  duy nhất: nút Áp dụng mã + nút Đặt hàng của khách vãng lai
 *  dẫn tới đăng nhập (/?auth=login) vì áp mã/đặt hàng đều cần
 *  phiên; danh sách mã xem trước KHÔNG gửi cho khách vãng lai
 *  (giữ bí mật mã như cũ — server chỉ nạp promos khi có phiên). */
import { useContext, useState } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/lib/money";
import { ProductImage } from "./product-image";
import { cartFeedback } from "./cart-feedback";
import { addToCart } from "@/components/cart";
import { DetailLocaleCtx } from "./detail-client";
import { KkDetailFrame, PlanInfoCard } from "./detail-hero";
import {
  KkCouponAppliedRow, KkCouponHeader, KkPlanCell, KkPlanGrid, KkQtyBar,
  KkSelectedRow, KkSummaryBox, KkSvg, KkTrustRow,
  KK_BTN_BG, KK_BLUE_BRIGHT, KK_IC, KK_INK, KK_LINE, KK_MUTED,
} from "./panel-bits";
import { PubCover } from "./icons";
import type { PubCoverKind } from "./types";
import { PUB_DICT, pubLocale } from "./i18n";
import { toast } from "@/components/toast";
import { CustomFieldInput, CustomFieldLabel } from "@/components/custom-field-input";
import type { CustomFieldDef } from "@/lib/custom-fields";
import { useCart as useShopCart } from "../w/cart-store";

/** Công thức flash phía client — khớp applyFlashAmount server. */
const applyFlashClient = (amount: number, percent: number) =>
  !percent || percent <= 0 ? amount : Math.max(1, Math.round(amount * (1 - Math.min(90, percent) / 100)));

export type PremiumWebVariant = {
  id: number;
  name: string;
  price: number;
  warrantyDays: number;
  delivery: "FAST" | "SLOW";
  soldOut: boolean;
  stock: number;
  stockQty: number | null;
  detail: string | null;
  note: string | null;
  /** Trường tuỳ chỉnh của gói (admin khai bằng trình dựng ở
   *  /tinklh/goi): có trường thì panel mua hiện khối "Thông
   *  tin Order" để khách điền TRƯỚC khi đặt — ô render đúng
   *  LOẠI trường (chữ/đoạn văn/số/chọn một/chọn nhiều);
   *  server validate lại khi tạo đơn. */
  customFields: CustomFieldDef[];
};

export type PremiumWebPromo = { code: string; type: string; value: number; maxDiscount: number; minOrder: number };

export function PremiumWebBuyClient(props: {
  title: string;
  tagline: string | null;
  slug: string;
  categoryLabel: string;
  image: string | null;
  coverKind: PubCoverKind;
  stats: { average: number; ratedTotal: number; sold: number } | null;
  stockState: "in" | "out";
  flashPct: number;
  variants: PremiumWebVariant[];
  loggedIn: boolean;
  /** Đường mua theo PHIÊN (server chốt): "dash" = phiên
   *  dashboard (form server action), "web" = phiên cửa web
   *  (API shop -> checkout), "guest" = chưa đăng nhập. */
  buyMode: "dash" | "web" | "guest";
  action: (formData: FormData) => void;
  buyNote: string | null;
  maxQty: number;
  promos: PremiumWebPromo[];
  fulfillment: string;
  manual: boolean;
  desc: string | null;
  cartProduct: { id: number; name: string; groups: Record<number, string | null> } | null;
  productImage: string | null;
  /** CHƯA CÓ GÓI nào đang bán (Tín chốt 2026-12-05 "Chưa có
   * gói thì hiện liên hệ"): trang chuyển sang trạng thái
   * LIÊN HỆ — giá "Liên hệ", pill trạng thái "Liên hệ", panel
   * mua thay bằng khối liên hệ (Discord + email hỗ trợ, đúng
   * kênh shop công khai ở footer). */
  noPlans?: boolean;
  supportEmail?: string;
  inviteUrl?: string;
}) {
  const { lang, currency, rates } = useContext(DetailLocaleCtx);
  const router = useRouter();
  /* GIỎ CHUNG của mặt công khai (app/w/cart-store — cùng giỏ với
   * catalog/Boost/Decor; badge + drawer + thanh toán của chrome
   * công khai đều đọc giỏ này). Panel luôn nằm trong DetailChrome
   * (có CartProvider); try/catch để bề mặt lạ không có provider
   * thì addCurrentToCart lùi về giỏ localStorage, không sập trang. */
  let shopCart: ReturnType<typeof useShopCart> | null = null;
  try { shopCart = useShopCart(); } catch { shopCart = null; }
  const t = PUB_DICT[lang];
  const kk = (k: keyof typeof t): string => (t[k] as string) || (PUB_DICT.en[k] as string) || (PUB_DICT.vi[k] as string) || "";
  const fmt = (n: number) => formatMoney(n, currency, rates, pubLocale(lang));
  const en = lang === "en";

  const [variantId, setVariantId] = useState<number | undefined>(() => (props.variants.find((x) => !x.soldOut) || props.variants[0])?.id);
  const [qty, setQty] = useState(1);
  const [couponOpen, setCouponOpen] = useState(false);
  const [couponInput, setCouponInput] = useState("");
  const [couponChecked, setCouponChecked] = useState(false);
  const [added, setAdded] = useState(false);
  /* Giá trị khách điền ở khối "Thông tin Order" (theo nhãn
   * trường; giữ qua các lần đổi gói vì nhãn thường trùng nhau
   * giữa các gói của cùng sản phẩm). */
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [customWarn, setCustomWarn] = useState(false);

  const v = props.variants.find((x) => x.id === variantId) || props.variants[0];
  /* Trường tuỳ chỉnh của ĐÚNG gói đang chọn + dữ liệu gửi đi
   * (chỉ các nhãn thuộc gói đó — nhãn của gói khác không lọt
   * vào đơn). Thiếu trường bắt buộc: chặn ở client để khách
   * thấy ngay, server chốt lại ở createPremiumOrder. */
  const fieldDefs = v?.customFields ?? [];
  const customForVariant = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const f of fieldDefs) {
      const val = (customValues[f.label] || "").trim();
      if (val) out[f.label] = val;
    }
    return out;
  };
  const missingRequired = fieldDefs.filter((f) => f.required && !(customValues[f.label] || "").trim());
  const unitFlash = v ? applyFlashClient(v.price, props.flashPct) : 0;
  const subtotal = (v?.price || 0) * qty;
  const afterFlash = unitFlash * qty;
  /* Xem trước mã giảm — đúng công thức form cũ + server chốt:
   * mã tính trên tổng ĐÃ trừ flash. */
  const promoRow = (props.promos || []).find((p) => p.code === couponInput.trim().toUpperCase()) || null;
  let promoDiscount = 0;
  if (promoRow && afterFlash > 0 && afterFlash >= promoRow.minOrder) {
    promoDiscount = promoRow.type === "PERCENT" ? Math.floor((afterFlash * promoRow.value) / 100) : promoRow.value;
    if (promoRow.type === "PERCENT" && promoRow.maxDiscount > 0) promoDiscount = Math.min(promoDiscount, promoRow.maxDiscount);
    promoDiscount = Math.max(0, Math.min(promoDiscount, afterFlash - 1));
  }
  const discount = (subtotal - afterFlash) + promoDiscount;
  const grandTotal = afterFlash - promoDiscount;
  const couponApplied = !!promoRow && promoDiscount > 0;
  const removeCoupon = () => { setCouponInput(""); setCouponChecked(false); };
  /* Áp mã: khách đã đăng nhập -> xem trước tại chỗ như cũ;
   * khách vãng lai -> mời đăng nhập (áp mã cần phiên; không
   * báo "mã không hợp lệ" gây hiểu nhầm). */
  const onApplyCoupon = () => {
    if (!props.loggedIn) { window.location.href = "/?auth=login"; return; }
    setCouponChecked(true);
    // Toast xác nhận nổi bổ sung cho trạng thái tại chỗ (hàng
    // đã-áp / dòng lỗi đỏ dưới ô nhập vẫn là cơ chế chính).
    if (promoRow && promoDiscount > 0) {
      toast.success(en ? `Applied code ${promoRow.code} — save ${fmt(promoDiscount)}` : `Đã áp mã ${promoRow.code} — giảm ${fmt(promoDiscount)}`);
    } else {
      toast.error(en ? "This code is invalid or the order does not meet its conditions." : "Mã không hợp lệ hoặc đơn chưa đủ điều kiện áp mã.");
    }
  };

  /* ĐẶT HÀNG CỦA KHÁCH CỬA WEB (buyMode="web"): tạo đơn qua
   * ĐÚNG route mua trực tiếp của cửa hàng (phiên activity
   * via="web" trong cookie — cùng đường các họ catalog/Boost/
   * Decor đang dùng) rồi sang trang thanh toán /checkout/<mã>.
   * Lỗi từ server (mã giảm sai kênh/hết lượt, hết hàng, thiếu
   * trường bắt buộc...) hiện ngay trên panel, không sinh đơn. */
  const [webBusy, setWebBusy] = useState(false);
  const [webErr, setWebErr] = useState("");
  const submitWebOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (webBusy || !v) return;
    if (missingRequired.length > 0) { setCustomWarn(true); return; }
    setCustomWarn(false);
    setWebBusy(true);
    setWebErr("");
    try {
      const res = await fetch("/api/activity/user/shop/buy", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          variantId: v.id,
          quantity: qty,
          ...(couponInput.trim() ? { couponCode: couponInput.trim().toUpperCase() } : {}),
          ...(fieldDefs.length ? { custom: customForVariant() } : {}),
        }),
      });
      const data: any = await res.json().catch(() => null);
      const code = String(data?.order?.orderCode || data?.order?.code || "");
      if (!res.ok || !data?.ok || !code) {
        throw new Error(String(data?.error || data?.message || (en ? "Could not create the order — please try again shortly." : "Chưa tạo được đơn — thử lại sau ít phút nhé.")));
      }
      toast.flash("success", en ? "Order placed successfully" : "Đặt hàng thành công");
      router.push(`/checkout/${code}`);
    } catch (err: any) {
      setWebErr(String(err?.message || (en ? "Could not create the order — please try again shortly." : "Chưa tạo được đơn — thử lại sau ít phút nhé.")));
      setWebBusy(false);
    }
  };

  const cartGroup = props.cartProduct && v ? props.cartProduct.groups[v.id] : null;
  const cartable = !!props.cartProduct && !!v && !(cartGroup || "").startsWith("telegram_");
  const cartStock = props.fulfillment === "AUTO_STOCK" ? (v?.stock ?? 0) : v?.stockQty;
  const cartLimit = !v || v.soldOut ? 0 : Math.min(10, props.maxQty, cartStock ?? 10);
  const addCurrentToCart = (button: HTMLButtonElement) => {
    if (!props.cartProduct || !v || cartLimit < 1) return;
    /* Gói có trường bắt buộc chưa điền -> không cho vào giỏ,
       hiện cảnh báo ngay tại khối Thông tin Order (dữ liệu
       trường đi kèm dòng giỏ để trang giỏ/giỏ thanh toán hiện
       lại + server validate khi chốt đơn). */
    if (missingRequired.length > 0) { setCustomWarn(true); return; }
    setCustomWarn(false);
    if (shopCart) {
      /* GIỎ CHUNG MẶT CÔNG KHAI (Tín báo 03:27 2026-12-05 "nút
         thêm giỏ không hoạt động"): trước đây panel ghi vào giỏ
         localStorage của mặt dashboard (components/cart — trang
         /gio-hang vốn 404 trên host công khai) trong khi badge,
         drawer và thanh toán của chrome công khai đọc GIỎ CHUNG
         -> khách bấm thêm, giỏ vẫn hiện 0, tưởng nút chết. Nay
         Premium (đã là catalog hợp nhất) thêm như một dòng
         catalog: variantId = PremiumVariant id, trường tuỳ chỉnh
         đi kèm dòng giỏ, drawer thanh toán tạo PremiumOrder qua
         buyWebCatalogOrder như đường catalog. Giá dòng giỏ =
         giá sau flash khách đang thấy (server chốt lại khi tạo
         đơn). */
      shopCart.addItem({
        kind: "catalog",
        name: `${props.title} · ${v.name}`,
        variantId: String(v.id),
        priceVnd: unitFlash,
        maxQty: cartLimit,
        qty,
        customFields: fieldDefs.length ? fieldDefs : undefined,
        custom: fieldDefs.length ? customForVariant() : undefined,
      });
    } else {
      addToCart({
        variantId: v.id, productId: props.cartProduct.id, productName: props.cartProduct.name, variantName: v.name,
        image: props.productImage || null, price: v.price, qty,
        custom: customForVariant(), buyerInfo: null,
        stockCap: props.fulfillment === "AUTO_STOCK" ? (v.stock || 0) : (v.stockQty ?? null),
        delivery: v.delivery ?? null,
        group: cartGroup,
      });
    }
    setAdded(true);
    cartFeedback(button);
    toast.success(en ? "Added to cart" : "Đã thêm vào giỏ hàng");
    setTimeout(() => setAdded(false), 1500);
  };

  const stateLabel = props.noPlans ? kk("kkContact") : props.stockState === "in" ? t.inStockLabel : t.tempOutOfStock;

  /* THÂN PANEL MUA — DÙNG CHUNG cho cả khách đã đăng nhập (bọc
   * trong <form> submit server action) và khách vãng lai (bọc
   * <div>; nút Đặt hàng thành link đăng nhập). Mọi khối giữ
   * nguyên: chọn gói -> số lượng -> buyNote -> MÃ GIẢM GIÁ ->
   * tóm tắt -> nút -> tin cậy. */
  const panelBody = (
    <section className="rounded-[22px] bg-white p-5" style={{ border: `1px solid ${KK_LINE}`, boxShadow: "0 2px 4px rgba(16,16,20,.04),0 20px 44px -16px rgba(16,16,20,.16)" }}>
      {/* Dòng đã chọn: TÊN + GIÁ (không thumbnail). */}
      {v ? (
        <KkSelectedRow
          line={`${props.title} · ${v.name}`}
          selectedLabel={en ? "Selected" : "Đã chọn"}
          priceNode={fmt(unitFlash)}
        />
      ) : null}

      {/* CHỌN GÓI — khối riêng của Premium web (các họ
          khác chọn gói ngay trong panel của shop): danh
          sách HÀNG MỎNG dùng chung KkPlanCell; dòng phụ
          nhỏ dưới tên là dữ kiện riêng của gói Premium
          (bảo hành + kiểu giao). */}
      {props.variants.length > 0 ? (
        <KkPlanGrid label={en ? "Plan type:" : "Loại gói:"}>
          {props.variants.map((x) => {
            const xFlash = applyFlashClient(x.price, props.flashPct);
            return (
              <KkPlanCell
                key={x.id}
                name={x.name}
                outLabel={x.soldOut ? ` · ${en ? "Out of stock" : "Hết hàng"}` : null}
                priceNode={
                  <>
                    {fmt(xFlash)}
                    {props.flashPct > 0 && !x.soldOut ? <s style={{ fontSize: 12, color: KK_MUTED, fontWeight: 600, marginLeft: 6 }}>{fmt(x.price)}</s> : null}
                  </>
                }
                subNode={
                  <>
                    {x.warrantyDays ? (en ? `Warranty ${x.warrantyDays} days` : `Bảo hành ${x.warrantyDays} ngày`) : (en ? "No warranty" : "Không bảo hành")}
                    {" · "}{x.delivery === "FAST" ? (en ? "Fast delivery" : "Giao nhanh") : (en ? "Standard delivery" : "Giao chậm")}
                  </>
                }
                selected={x.id === v?.id}
                disabled={x.soldOut}
                onClick={() => setVariantId(x.id)}
              />
            );
          })}
        </KkPlanGrid>
      ) : null}

      {/* Ghi chú NGUỒN của gói đang chọn (providerNote).
          THÔNG TIN GÓI (detail) KHÔNG còn hiện ở panel này:
          từ 2026-12-05 nó có card dropdown riêng ở cột trái
          (PlanInfoCard dưới card Giới thiệu) — giữ đúng luật
          cũ "detail thắng note": gói có detail thì panel
          không lặp lại note ở đây nữa. */}
      {!v?.detail && v?.note ? (
        <div style={{ marginTop: 12, border: "1.5px dashed #F2B544", background: "#FFFBEB", borderRadius: 12, padding: "11px 13px", fontSize: 13, lineHeight: 1.55, color: "#5B4A1F" }}>
          <div style={{ whiteSpace: "pre-line" }}>{v.note}</div>
        </div>
      ) : null}

      {/* Số lượng — khung dùng chung, ô giữa là input
          của form (name="quantity"). */}
      <KkQtyBar
        label={en ? "Quantity" : "Số lượng"}
        minusLabel={en ? "Decrease quantity" : "Giảm số lượng"}
        plusLabel={en ? "Increase quantity" : "Tăng số lượng"}
        minusDisabled={qty <= 1}
        plusDisabled={qty >= props.maxQty}
        onMinus={() => setQty(Math.max(1, qty - 1))}
        onPlus={() => setQty(Math.min(props.maxQty, qty + 1))}
        center={
          <input
            name="quantity" type="number" min={1} max={props.maxQty} value={qty}
            onChange={(e) => setQty(Math.min(props.maxQty, Math.max(1, parseInt(e.target.value) || 1)))}
            aria-label={lang === "ru" ? "Количество" : en ? "Quantity" : "Số lượng"}
            style={{ flex: "1 1 0", minWidth: 0, fontSize: 16, fontWeight: 700, textAlign: "center", border: "none", borderLeft: `1px solid ${KK_LINE}`, borderRight: `1px solid ${KK_LINE}`, fontFamily: "inherit", color: KK_INK }}
          />
        }
      />

      {/* THÔNG TIN ORDER — CHỈ hiện khi gói đang chọn có
          trường tuỳ chỉnh (admin khai ở /tinklh/goi); không
          có trường thì ẩn hẳn (đúng luật panel mua chuẩn).
          Giá trị gửi kèm form qua hidden field customDataJson
          (buyPremiumAction đọc -> createPremiumOrder validate
          + lưu vào đơn). Ô bắt buộc gắn required để trình
          duyệt chặn submit khi bỏ trống, server chốt lại. */}
      {fieldDefs.length > 0 ? (
        <div className="mt-4">
          <p style={{ fontSize: 13, fontWeight: 800, color: KK_INK, marginBottom: 8 }}>{en ? "Order information" : "Thông tin Order"}</p>
          <div className="grid gap-2.5">
            {fieldDefs.map((f) => (
              <div key={f.label} className="block">
                <CustomFieldLabel def={f} muted={KK_MUTED} en={en} ru={lang === "ru"} />
                <CustomFieldInput
                  def={f}
                  value={customValues[f.label] || ""}
                  onChange={(val) => { setCustomValues((cur) => ({ ...cur, [f.label]: val })); setCustomWarn(false); }}
                  line={KK_LINE}
                  en={en}
                  ru={lang === "ru"}
                />
              </div>
            ))}
          </div>
          {customWarn && missingRequired.length > 0 ? (
            <p className="mt-2 rounded-xl px-3 py-2" style={{ background: "#FDECEA", color: "#B3261E", fontSize: 12.5, fontWeight: 600, lineHeight: 1.5 }}>
              {en
                ? `Please fill in the required information: ${missingRequired.map((f) => f.label).join(", ")}`
                : `Vui lòng điền đủ thông tin bắt buộc: ${missingRequired.map((f) => f.label).join(", ")}`}
            </p>
          ) : null}
          <input type="hidden" name="customDataJson" value={JSON.stringify(customForVariant())} />
        </div>
      ) : null}

      {props.buyNote ? (
        <div className="mt-4" style={{ border: "1px solid #CFEAE2", background: "#F4FBF9", borderRadius: 12, padding: "11px 13px", fontSize: 13.5, lineHeight: 1.55, color: "#134E3E" }}>{props.buyNote}</div>
      ) : null}

      {/* Hàng MÃ GIẢM GIÁ thu/mở — LUÔN hiện ở form mua (kể cả
          khách vãng lai, Tín lệnh 2026-12-04). Mã áp thật ở
          server action (checkPromo trong createPremiumOrder);
          ở đây xem trước theo danh sách mã đang hiệu lực
          server truyền xuống như form cũ (khách vãng lai
          không có danh sách này — bấm Áp dụng là mời đăng
          nhập). Cấu trúc hàng + trạng thái đã áp dùng chung
          panel-bits với panel chuẩn. */}
      <div className="mt-4">
        <KkCouponHeader
          open={couponOpen}
          onToggle={() => setCouponOpen((o) => !o)}
          label={promoRow ? `${en ? "Discount code" : "Mã giảm giá"}: ${promoRow.code}` : (en ? "Have a discount code?" : "Bạn có mã giảm giá?")}
          discountNode={promoDiscount > 0 ? <b style={{ color: "#12703C", fontSize: 13.5 }}>−{fmt(promoDiscount)}</b> : null}
        />
        {couponOpen ? (
          <div className="mt-2.5">
            {couponApplied ? (
              <>
                <KkCouponAppliedRow
                  text={<>{en ? `Applied code ${promoRow!.code} — save ${fmt(promoDiscount)}` : `Đã áp mã ${promoRow!.code} — giảm ${fmt(promoDiscount)}`}</>}
                  removeLabel={en ? "Remove" : "Bỏ mã"}
                  onRemove={removeCoupon}
                />
                {/* Ô nhập thật đã thay bằng hàng đã-áp —
                    giữ field ẩn cùng tên để form vẫn gửi
                    promoCode khi submit. */}
                <input type="hidden" name="promoCode" value={couponInput} />
              </>
            ) : (
              <>
                <div className="flex gap-2">
                  <input
                    name="promoCode"
                    value={couponInput}
                    onChange={(e) => { setCouponInput(e.target.value.toUpperCase()); setCouponChecked(false); }}
                    onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                    aria-label={lang === "ru" ? "Промокод" : en ? "Discount code" : "Mã giảm giá"}
                    aria-invalid={couponChecked && !!couponInput.trim()}
                    placeholder={lang === "ru" ? "Введите промокод" : en ? "Enter discount code" : "Nhập mã giảm giá"}
                    autoComplete="off"
                    className="w-full"
                    style={{ flex: "1 1 0", minWidth: 0, border: `1px solid ${KK_LINE}`, borderRadius: 12, padding: "11px 13px", fontSize: 14, textTransform: "uppercase", fontFamily: "inherit" }}
                  />
                  <button type="button" onClick={onApplyCoupon} disabled={!couponInput.trim()} className="shrink-0 text-white disabled:opacity-50" style={{ border: "none", borderRadius: 12, padding: "0 18px", fontSize: 14, fontWeight: 700, background: KK_BTN_BG, cursor: "pointer", fontFamily: "inherit" }}>
                    {en ? "Apply" : "Áp dụng"}
                  </button>
                </div>
                {couponChecked && couponInput.trim() ? (
                  <p role="alert" className="mt-2 rounded-xl px-3 py-2" style={{ background: "#FDECEA", color: "#B3261E", fontSize: 12.5, fontWeight: 600, lineHeight: 1.5 }}>
                    {en ? "This code is invalid or the order does not meet its conditions." : "Mã không hợp lệ hoặc đơn chưa đủ điều kiện áp mã."}
                  </p>
                ) : null}
              </>
            )}
          </div>
        ) : (
          /* Hàng thu gọn vẫn phải gửi promoCode khi
             submit — giữ input ẩn cùng tên khi panel
             đóng (mở thì dùng input thật phía trên). */
          <input type="hidden" name="promoCode" value={couponInput} />
        )}
      </div>

      {/* Hộp Tạm tính / Tổng cộng dùng chung. */}
      <KkSummaryBox
        rows={[
          { label: en ? "Subtotal" : "Tạm tính", value: fmt(subtotal) },
          ...(discount > 0 ? [{
            label: <>{en ? "Discount" : "Giảm giá"}{promoRow && promoDiscount > 0 ? ` (${promoRow.code})` : ""}</>,
            value: `−${fmt(discount)}`,
            green: true,
          }] : []),
        ]}
        totalLabel={en ? "Total" : "Tổng cộng"}
        totalNode={fmt(grandTotal)}
      />

      {/* Hàng nút: Đặt hàng ngay + nút vuông giỏ. Nút Đặt
          hàng có icon TIA SÉT (zap) RIÊNG của hành động đặt
          hàng (Tín lệnh 2026-12-04 21:17 — thay lệnh 20:28
          bỏ icon vì icon giỏ trùng nút thêm giỏ bên cạnh);
          icon giỏ CHỈ ở nút vuông thêm giỏ -> 2 nút phân
          biệt ngay. Khách vãng lai: nút Đặt hàng là LINK
          đăng nhập (đặt hàng cần phiên) — giữ nguyên hình
          thức nút + cùng icon zap. */}
      <div className="mt-4 flex gap-2.5">
        {props.loggedIn ? (
          <button type="submit" aria-busy={webBusy} disabled={webBusy} className="flex items-center justify-center gap-2 text-white disabled:opacity-60" style={{ flex: "1 1 0", minWidth: 0, background: KK_BTN_BG, color: "#fff", border: "none", borderRadius: 14, padding: "13px 0", fontWeight: 800, fontSize: 15.5, cursor: "pointer", fontFamily: "inherit" }}>
            <KkSvg d={KK_IC.zap} size={18} fill />
            {webBusy ? (en ? "Creating order…" : "Đang tạo đơn…") : (en ? "Order now" : "Đặt hàng ngay")}
          </button>
        ) : (
          <a href="/?auth=login" className="flex items-center justify-center gap-2 text-white" style={{ flex: "1 1 0", minWidth: 0, background: KK_BTN_BG, color: "#fff", border: "none", borderRadius: 14, padding: "13px 0", fontWeight: 800, fontSize: 15.5, cursor: "pointer", fontFamily: "inherit", textDecoration: "none" }}>
            <KkSvg d={KK_IC.zap} size={18} fill />
            {en ? "Order now" : "Đặt hàng ngay"}
          </a>
        )}
        {cartable ? (
          <button type="button" onClick={(e) => addCurrentToCart(e.currentTarget)} disabled={cartLimit < 1} data-cart-added={added}
            aria-label={added ? (lang === "ru" ? "В корзине" : en ? "Added to cart" : "Đã thêm vào giỏ") : (lang === "ru" ? "В корзину" : en ? "Add to cart" : "Thêm vào giỏ hàng")}
            title={lang === "ru" ? "В корзину" : en ? "Add to cart" : "Thêm vào giỏ hàng"} className="grid shrink-0 place-items-center transition-colors" style={{ width: 52, borderRadius: 14, background: added ? "#E5F5EC" : "#fff", border: "none", boxShadow: `inset 0 0 0 1.5px ${added ? "#9FD4B4" : KK_BLUE_BRIGHT}`, color: added ? "#12703C" : KK_BLUE_BRIGHT, cursor: "pointer" }}>
            {added ? <KkSvg d={KK_IC.check} size={21} /> : <KkSvg d={KK_IC.cartPlus} size={21} />}
          </button>
        ) : null}
      </div>

      {/* Hàng tin cậy 3 ô dùng chung (đã thu nhỏ). */}
      <KkTrustRow
        cells={[
          { icon: <KkSvg d={KK_IC.clock} size={14} />, text: props.manual ? (en ? "Processed within 24 hours" : "Xử lý tối đa 24 giờ") : (en ? "Auto delivery in 2–5 min" : "Giao tự động 2–5 phút") },
          { icon: <KkSvg d={KK_IC.ticket} size={14} />, text: en ? "Warranty via ticket" : "Bảo hành qua ticket" },
          { icon: <KkSvg d={KK_IC.spark} size={14} />, text: en ? "Support on Discord" : "Hỗ trợ trong Discord" },
        ]}
      />
    </section>
  );

  return (
    <KkDetailFrame
      cover={props.image ? (
        <ProductImage src={props.image} title={props.title} lang={lang} />
      ) : (
        <PubCover kind={props.coverKind} title={props.title} uid={`pw-${props.slug}`} lang={lang} />
      )}
      coverAspect="400 / 215"
      categoryLabel={props.categoryLabel}
      title={props.title}
      stats={props.stats}
      stateLabel={stateLabel}
      stateClass={props.noPlans ? "contact" : props.stockState}
      rateExtra={props.flashPct > 0 && !props.noPlans ? (
        <span style={{ background: "#E8262E", color: "#fff", fontWeight: 800, fontSize: 12, padding: "4px 10px", borderRadius: 999 }}>-{props.flashPct}%</span>
      ) : null}
      metaNode={
        <>
          {props.tagline ? <span>{props.tagline}</span> : null}
          {/* 0 gói: bỏ dòng "0 gói đang bán" gây hiểu nhầm —
              trạng thái liên hệ đã có ở pill + hàng giá. */}
          {props.noPlans ? null : <span>{t.variantsSelling.replace("{n}", String(props.variants.length))}</span>}
        </>
      }
      priceRow={props.noPlans ? (
        /* Giá hero khi chưa có gói = chữ "Liên hệ" (bỏ "0 ₫"
           của hộp tóm tắt cũ — Tín chốt 2026-12-05). */
        <div className="kk-pricerow">
          <span className="p">{kk("kkContact")}</span>
        </div>
      ) : v ? (
        /* Giá hero = CHỮ ĐỎ trong khối tên như các họ khác
           (Tín lệnh 2026-12-04 18:54): CARD GIÁ RỜI (ô trắng
           bo góc + pill tên gói) ĐÃ GỠ — pill tên gói trùng
           hàng "Đã chọn" trong panel mua; tên gói chỉ còn ở
           panel, giá ở hero chỉ còn dạng chữ + giá gạch khi
           có flash. */
        <div className="kk-pricerow">
          <span className="p">{fmt(unitFlash)}</span>
          {props.flashPct > 0 ? (
            <span style={{ fontSize: 14, color: KK_MUTED, textDecoration: "line-through", fontWeight: 600 }}>{fmt(v.price)}</span>
          ) : null}
        </div>
      ) : null}
      desc={props.desc}
      planInfo={v?.detail ? <PlanInfoCard detail={v.detail} variantName={v.name} /> : null}
      manual={props.manual}
      noPlans={props.noPlans}
    >
      {props.noPlans ? (
        /* KHỐI LIÊN HỆ thay panel mua khi sản phẩm chưa có gói
           (Tín chốt 2026-12-05): kênh liên hệ ĐÚNG như footer
           công khai đang dùng — server Discord (khách mở
           ticket Mua hàng trong đó) + email hỗ trợ. */
        <section className="rounded-[22px] bg-white p-5" style={{ border: `1px solid ${KK_LINE}`, boxShadow: "0 2px 4px rgba(16,16,20,.04),0 20px 44px -16px rgba(16,16,20,.16)" }}>
          <p style={{ fontSize: 15.5, fontWeight: 800, color: KK_INK }}>{en ? "No plans on sale yet" : "Sản phẩm chưa có gói bán"}</p>
          <p style={{ fontSize: 13.5, color: KK_MUTED, lineHeight: 1.6, marginTop: 6 }}>
            {en ? "Contact the shop for advice and to order right away:" : "Liên hệ shop để được tư vấn và đặt mua ngay:"}
          </p>
          <div className="mt-4 flex gap-2.5" style={{ flexWrap: "wrap" }}>
            {props.inviteUrl ? (
              <a href={props.inviteUrl} target="_blank" rel="noreferrer noopener" className="text-white" style={{ background: KK_BTN_BG, color: "#fff", borderRadius: 12, padding: "12px 20px", fontWeight: 800, fontSize: 14.5, textDecoration: "none" }}>
                {en ? "Open a purchase ticket on Discord" : "Mở ticket mua hàng trên Discord"}
              </a>
            ) : null}
            {props.supportEmail ? (
              <a href={`mailto:${props.supportEmail}`} style={{ background: "#fff", color: KK_INK, borderRadius: 12, padding: "12px 20px", fontWeight: 800, fontSize: 14.5, textDecoration: "none", boxShadow: `inset 0 0 0 1.5px ${KK_LINE}` }}>
                {props.supportEmail}
              </a>
            ) : null}
          </div>
        </section>
      ) : props.buyMode === "dash" ? (
        <form action={props.action}>
          <input type="hidden" name="slug" value={props.slug} />
          <input type="hidden" name="returnTo" value={`/premium/${props.slug}`} />
          <input type="hidden" name="variantId" value={v?.id || ""} />
          {panelBody}
        </form>
      ) : props.buyMode === "web" ? (
        /* Khách CỬA WEB đã đăng nhập: form mua THẬT (submit
           qua API shop theo phiên web) — KHÔNG card đăng nhập. */
        <form onSubmit={submitWebOrder}>
          {webErr ? (
            <div style={{ background: "#FDECEA", color: "#B3261E", borderRadius: 14, padding: "12px 14px", fontSize: 14, fontWeight: 600, marginBottom: 14 }}>{webErr}</div>
          ) : null}
          {panelBody}
        </form>
      ) : (
        /* Chưa đăng nhập: panel mua HIỆN ĐẦY ĐỦ (gồm hàng mã
           giảm giá) + dòng mời đăng nhập bên dưới — KHÔNG còn
           hộp trơ thay cả panel như bản cũ. */
        <>
          {panelBody}
          <section className="rounded-[22px] bg-white p-5" style={{ border: `1px solid ${KK_LINE}`, boxShadow: "0 2px 4px rgba(16,16,20,.04),0 20px 44px -16px rgba(16,16,20,.16)", textAlign: "center", marginTop: 14 }}>
            <p style={{ fontSize: 14, color: KK_MUTED, lineHeight: 1.6, margin: "4px 0 16px" }}>
              {en ? "Log in to place your order — track it and receive your item right in your account." : "Đăng nhập để đặt hàng — theo dõi đơn và nhận hàng ngay trong tài khoản của bạn."}
            </p>
            <div className="flex gap-2.5" style={{ justifyContent: "center" }}>
              <a href="/?auth=login" className="text-white" style={{ background: KK_BTN_BG, color: "#fff", borderRadius: 12, padding: "11px 22px", fontWeight: 800, fontSize: 14.5, textDecoration: "none" }}>{en ? "Log in" : "Đăng nhập"}</a>
              <a href="/?auth=register" style={{ background: "#fff", color: KK_INK, borderRadius: 12, padding: "11px 22px", fontWeight: 800, fontSize: 14.5, textDecoration: "none", boxShadow: `inset 0 0 0 1.5px ${KK_LINE}` }}>{en ? "Register" : "Đăng ký"}</a>
            </div>
          </section>
        </>
      )}
    </KkDetailFrame>
  );
}

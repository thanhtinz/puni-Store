import { prisma } from "@/lib/db";
import { renderInvoice, type InvoiceLine } from "@/lib/invoice";

/**
 * Dựng DỮ LIỆU HOÁ ĐƠN cho một đơn Premium đã giao từ dữ liệu thật
 * của đơn — một bộ số liệu duy nhất cho 2 cách trình bày: route ảnh
 * trên web render thành ẢNH (buildInvoiceForOrder -> lib/invoice.ts),
 * còn bot Discord gửi EMBED CHỮ (invoiceEmbedData — lệnh Tín
 * 2026-11-28: bề mặt bot nào đang trả lời ảnh thì đổi sang embed/chữ,
 * bỏ ảnh hoá đơn khỏi DM). Mỗi đơn Premium là một dòng hoá đơn (giỏ
 * nhiều sản phẩm = nhiều đơn, mỗi đơn giao độc lập nên hoá đơn đi
 * theo từng đơn).
 *
 * Số tiền (VNĐ nguyên): tổng khách trả = order.total; giảm giá ghi
 * trên hoá đơn = promoDiscount + passDiscount (giảm flash đã nằm
 * trong đơn giá — tạm tính − giảm giá = tổng, khớp tuyệt đối).
 * Nhãn phương thức NGẮN theo luật Tín chốt 2026-11-20: chuyển khoản
 * SePay ghi "Ngân hàng"; đơn trả bằng số dư ví ghi "Số dư ví".
 * Ngày thanh toán: paidAt của phiên cổng, không có thì ngày tạo đơn
 * — CHỈ NGÀY (dd/MM/yyyy, giờ Việt Nam), không giờ.
 */
const METHOD_LABEL: Record<string, string> = {
  SEPAY: "Ngân hàng",
  // Nhãn khách Phase C: cổng Boltcoin hiển thị với khách là "Crypto"
  // (khoá kỹ thuật BOLTCOIN giữ nguyên trong code/settings/log).
  BOLTCOIN: "Crypto",
  STRIPE: "Thẻ quốc tế",
  PAYPAL: "PayPal",
  STARS: "Telegram Stars",
};

function parseMeta(raw: string | null | undefined): Record<string, any> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

const dateOnlyFmt = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** Hình dạng đơn tối thiểu mà bộ dựng hoá đơn cần. */
export interface InvoiceOrderInput {
  id: number;
  code: string;
  variantId: number;
  quantity: number;
  total: number;
  promoDiscount: number;
  passDiscount: number;
  purchasePaymentId: number | null;
  telegramMeta: string | null;
  createdAt: Date;
}

/** Toàn bộ số liệu trên hoá đơn, đã định dạng chữ sẵn — khớp 1-1 với
 *  các ô mà renderer ảnh (lib/invoice) vẽ lên khuôn. */
export interface InvoiceData {
  orderCode: string;
  paidAtText: string;
  methodText: string;
  lines: InvoiceLine[];
  subtotalText: string;
  discountText: string | null;
  totalText: string;
}

export async function buildInvoiceDataForOrder(
  order: InvoiceOrderInput,
  money: (vndAmount: number) => string,
): Promise<InvoiceData | null> {
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: order.variantId },
    include: { product: { select: { name: true } } },
  });
  if (!variant) return null;

  let methodText = "Số dư ví";
  let paidAt: Date = order.createdAt;
  if (order.purchasePaymentId) {
    const pp = await prisma.purchasePayment.findUnique({
      where: { id: order.purchasePaymentId },
      select: { method: true, paidAt: true },
    });
    if (pp) {
      methodText = METHOD_LABEL[pp.method] || pp.method;
      if (pp.paidAt) paidAt = pp.paidAt;
    }
  } else {
    const tgMethod = parseMeta(order.telegramMeta).method;
    if (typeof tgMethod === "string" && METHOD_LABEL[tgMethod]) {
      methodText = METHOD_LABEL[tgMethod];
    }
  }

  const qty = Math.max(1, order.quantity || 1);
  const discount = Math.max(0, (order.promoDiscount || 0) + (order.passDiscount || 0));
  const subtotal = order.total + discount;
  const unit = Math.round(subtotal / qty);
  const lines: InvoiceLine[] = [
    {
      name: `${variant.product.name} — ${variant.name}`,
      qty,
      unitText: money(unit),
      totalText: money(subtotal),
    },
  ];

  return {
    orderCode: order.code,
    paidAtText: dateOnlyFmt.format(paidAt),
    methodText,
    lines,
    subtotalText: money(subtotal),
    discountText: discount > 0 ? `-${money(discount)}` : null,
    totalText: money(order.total),
  };
}

/** Render ẢNH hoá đơn từ cùng bộ dữ liệu — chỉ còn route ảnh trên web
 *  dùng (khách tải ảnh về); bot Discord KHÔNG gửi ảnh này nữa. */
export async function buildInvoiceForOrder(
  order: InvoiceOrderInput,
  money: (vndAmount: number) => string,
): Promise<Buffer | null> {
  const data = await buildInvoiceDataForOrder(order, money);
  if (!data) return null;
  return renderInvoice({ ...data, note: null });
}

/**
 * Trình bày hoá đơn dạng EMBED CHỮ cho DM Discord — CÙNG bộ số liệu
 * với ảnh hoá đơn, đủ mọi trường ảnh từng mang: mã đơn, ngày thanh
 * toán, phương thức (SePay = "Ngân hàng"), dòng sản phẩm (tên × số
 * lượng, đơn giá, thành tiền), tạm tính, giảm giá (khi có), tổng
 * thanh toán. Footer = đúng câu ghi chú mặc định in trên ảnh hoá đơn
 * (DEFAULT_NOTE trong lib/invoice).
 */
export function invoiceEmbedData(data: InvoiceData): {
  title: string;
  fields: { name: string; value: string; inline: boolean }[];
  footer: string;
} {
  const fields: { name: string; value: string; inline: boolean }[] = [
    { name: "Mã đơn", value: data.orderCode, inline: true },
    { name: "Ngày thanh toán", value: data.paidAtText, inline: true },
    { name: "Phương thức", value: data.methodText, inline: true },
    {
      name: "Sản phẩm",
      value: data.lines
        .map((l) => `${l.name} × ${l.qty} — **${l.totalText}** (đơn giá ${l.unitText})`)
        .join("\n")
        .slice(0, 1024),
      inline: false,
    },
    { name: "Tạm tính", value: data.subtotalText, inline: true },
  ];
  if (data.discountText) fields.push({ name: "Giảm giá", value: data.discountText, inline: true });
  fields.push({ name: "Tổng thanh toán", value: `**${data.totalText}**`, inline: true });
  return {
    title: `Hoá đơn thanh toán — đơn ${data.orderCode}`,
    fields,
    footer: "Vui lòng giữ hoá đơn này để được hỗ trợ bảo hành nhanh chóng.",
  };
}

// Lõi THUẦN của Feedback theo đơn (Tín chốt 2026-11-30 15:35 EST) —
// không chạm DB/Discord để test độc lập: chuẩn hoá/kiểm tra nội dung
// góp ý (phía web dùng cùng luật khi nhận form) + dựng dữ liệu embed
// bot đăng lên kênh feedback.

/** Setting (bảng Setting của bot): id kênh Discord nhận feedback —
 *  admin đặt trong Mini App admin. */
export const FEEDBACK_CHANNEL_SETTING_KEY = "feedback_channel_id";

/** Độ dài tối đa của 1 feedback (phía web chặn cùng mức khi nhận). */
export const FEEDBACK_MAX_LEN = 1000;
/** Độ dài tối thiểu sau khi cắt khoảng trắng. */
export const FEEDBACK_MIN_LEN = 3;

/** Màu embed feedback — tím thương hiệu Puni Store. */
export const FEEDBACK_EMBED_COLOR = 0x7c5cff;

export type FeedbackValidation =
  | { ok: true; content: string }
  | { ok: false; error: string };

/** Chuẩn hoá + kiểm tra nội dung feedback thô từ khách. */
export function validateFeedbackContent(raw: unknown): FeedbackValidation {
  if (typeof raw !== "string") return { ok: false, error: "Nội dung feedback không hợp lệ." };
  const content = raw.trim().replace(/\s{3,}/g, "  ");
  if (content.length < FEEDBACK_MIN_LEN) {
    return { ok: false, error: "Feedback ngắn quá — bạn viết thêm vài chữ giúp shop nhé." };
  }
  if (content.length > FEEDBACK_MAX_LEN) {
    return { ok: false, error: `Feedback tối đa ${FEEDBACK_MAX_LEN} ký tự nhé.` };
  }
  return { ok: true, content };
}

export interface FeedbackEmbedData {
  title: string;
  description: string;
  color: number;
  customerText: string;
  productText: string;
}

/** Dữ liệu embed ĐĂNG LÊN KÊNH feedback: mã đơn ở tiêu đề, nội dung
 *  góp ý ở thân, kèm tên khách + sản phẩm của đơn (theo chốt của
 *  Tín). Mọi trường đều cắt trần theo giới hạn Discord. */
export function buildFeedbackPostEmbedData(input: {
  orderCode: string;
  customerName: string;
  productSummary: string;
  content: string;
}): FeedbackEmbedData {
  return {
    title: `Feedback đơn ${input.orderCode}`.slice(0, 256),
    description: input.content.slice(0, FEEDBACK_MAX_LEN),
    color: FEEDBACK_EMBED_COLOR,
    customerText: (input.customerName || "Khách hàng").slice(0, 300),
    productText: (input.productSummary || "—").slice(0, 900),
  };
}

/** Tóm tắt sản phẩm của đơn từ snapshot OrderItem: "CapCut Pro (1
 *  tháng) ×1 · Discord Nitro (1 tháng) ×2". */
export function summarizeOrderItems(
  items: { productName: string; variantName: string; quantity: number }[],
): string {
  return items
    .map((it) => {
      const base = it.variantName ? `${it.productName} (${it.variantName})` : it.productName;
      return it.quantity > 1 ? `${base} ×${it.quantity}` : base;
    })
    .join(" · ");
}

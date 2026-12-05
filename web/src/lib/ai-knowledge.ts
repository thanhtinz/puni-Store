// KIT cho Puni Store — chép vào src/lib/ai-knowledge.ts của repo punistore (smmv2).
// Kiến thức đọc thẳng từ DB thật: PremiumProduct + PremiumVariant (giá theo
// thời hạn) — admin sửa giá là AI trả lời theo giá mới.
import { createHash, timingSafeEqual } from "crypto";
import { prisma } from "./db";
import { vnd } from "./format";

export interface AiDoc {
  id: string;
  kind: string;
  title: string;
  body: string;
  updatedAt: string;
}

export async function buildAiDocs(): Promise<AiDoc[]> {
  const today = new Date().toISOString().slice(0, 10);
  // P3-01 (audit đợt 2): kho tri thức AI chỉ được chứa sản phẩm/gói ĐANG
  // BÁN — trước bản vá, sản phẩm đã tắt và gói đã tắt vẫn lọt vào, AI tư
  // vấn khách mua thứ không còn bán.
  const products = await prisma.premiumProduct.findMany({
    where: { active: true },
    include: { category: true, variants: { where: { active: true }, orderBy: { price: "asc" } } },
    orderBy: { id: "asc" },
    take: 500,
  });
  const docs: AiDoc[] = products.map((p) => {
    const prices = p.variants
      .filter((v) => !v.outOfStock)
      .map((v) => `${v.name}: ${vnd(v.price)}`)
      .join("; ");
    return {
      id: `shop-product-${p.slug}`,
      kind: "product",
      title: `${p.name} (${p.category?.name ?? ""})`.trim(),
      body:
        (p.tagline ? `${p.tagline}. ` : "") +
        (p.description ? `${p.description} ` : "") +
        (prices ? `Giá theo thời hạn — ${prices}.` : "Hiện chưa có gói đang bán."),
      updatedAt: today,
    };
  });
  docs.push({
    id: "shop-policy",
    kind: "policy",
    title: "Chính sách giao hàng và bảo hành",
    body:
      "Sản phẩm số được giao tự động qua email ngay sau thanh toán (key/tài khoản). Thời hạn bảo hành theo từng gói. " +
      "AI không tự hoàn tiền hay đổi giá — mọi yêu cầu hoàn tiền phải qua ticket để người thật xét theo chính sách của shop.",
    updatedAt: today,
  });
  return docs;
}

export function normalizeVi(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d");
}

export function aiAuthorized(req: Request): boolean {
  // FAIL-CLOSED (audit đợt 2 P1-01): thiếu AI_SERVICE_TOKEN là TỪ CHỐI —
  // bản cũ fail-open khiến /api/ai/* (đọc ticket + trả lời as admin) mở
  // công khai trên production khi môi trường chưa khai báo token.
  const expected = process.env.AI_SERVICE_TOKEN?.trim();
  if (!expected) return false;
  const got = req.headers.get("x-bnt-ai-token") || "";
  // Hash hai phía về cùng độ dài rồi so sánh hằng-thời-gian.
  const a = createHash("sha256").update(got).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

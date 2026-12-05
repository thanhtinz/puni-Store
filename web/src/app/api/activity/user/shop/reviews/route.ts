import { NextRequest, NextResponse } from "next/server";
import {
  getPuniBoostFeedbackProductId, getPuniBoostReviewForm, getPuniFeedbackFormData,
  getPuniProductReviewForm, listPuniBoostFeedback, listPuniProductFeedback, listPuniRecentFeedback,
} from "@/lib/puni-store-db";
import { requireWebShopUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/shop/reviews — ĐÁNH GIÁ CỦA KHÁCH HÀNG
 * cho web shop (Tín lệnh 2026-12-01 20:04; nhãn trung tính sửa
 * 2026-12-02). Nguồn: bảng Feedback DÙNG CHUNG trong DB bot
 * puni_store — khách đánh giá từ Discord (/feedback), Mini App
 * hoặc form web sau khi đơn hoàn tất; route này KHÔNG lọc theo
 * nguồn. Ba scope:
 *  - scope=product&productId=<id catalog bot>: đánh giá của
 *    ĐÚNG sản phẩm đó (qua OrderItem -> Variant.productId hoặc
 *    cột Feedback.productId trực tiếp).
 *  - scope=general: pool đánh giá chung gần nhất — khối decor
 *    (đơn decor đi qua web không có kênh Feedback riêng nên
 *    hiển thị đánh giá chung của khách hàng).
 *  - scope=boost: kênh đánh giá của SẢN PHẨM BOOST duy nhất
 *    (Tín lệnh 2026-12-03 14:42) — Feedback gắn productId của
 *    sản phẩm Boost phía bot; MỌI đơn boost đã giao (bất kể gói)
 *    đều neo vào kênh này. Trước 2026-12-03 scope này trả rỗng.
 * SAO + ẢNH (2026-12-01 23:03): items kèm rating/imageUrl THẬT
 * khi DB bot đã có các cột đó (phát hiện ở tầng lib); đánh giá
 * cũ không có rating -> rating=null, UI không vẽ sao.
 * FORM (2026-12-03 06:31): response kèm `form` — trạng thái gửi
 * đánh giá của chính khách đang xem cho scope product (neo đơn
 * đã giao chứa đúng sản phẩm), scope boost (neo đơn boost
 * FULFILLED, form mode product với productId = sản phẩm Boost)
 * hoặc danh sách sản phẩm được đánh giá cho scope general.
 * Form LUÔN hiện ở UI; `form` chỉ quyết định bấm Gửi ra sao,
 * luật gửi vẫn neo đơn như cũ.
 * Chỉ cửa web (requireWebShopUser như các route shop khác).
 */
export async function GET(req: NextRequest) {
  const gate = await requireWebShopUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  const scope = req.nextUrl.searchParams.get("scope") || "general";
  try {
    if (scope === "boost") {
      const r = await listPuniBoostFeedback(20);
      /* Form như scope product: mode product + productId của
       * sản phẩm Boost (client gửi kèm khi POST) + trạng thái
       * neo đơn boost FULFILLED của chính khách. Chưa dựng được
       * điểm neo phía bot -> form=null (danh sách vẫn hiện). */
      const pid = await getPuniBoostFeedbackProductId().catch(() => null);
      const form = pid
        ? await getPuniBoostReviewForm(gate.user.discordId)
            .then((f) => ({ mode: "product" as const, productId: pid, ...f }))
            .catch(() => null)
        : null;
      return NextResponse.json({ ok: true, scope, total: r.total, items: r.items, stats: r.stats, form });
    }
    if (scope === "product") {
      const productId = (req.nextUrl.searchParams.get("productId") || "").trim();
      if (!productId) return puniUserError(new Error("Thiếu sản phẩm cần xem đánh giá."));
      const r = await listPuniProductFeedback(productId, 20);
      /* FORM ĐÁNH GIÁ luôn hiện ở trang chi tiết (Tín lệnh
       * 2026-12-03 06:31) — form chỉ quyết định trạng thái gửi
       * của CHÍNH khách đang xem (neo đơn đã giao của họ cho
       * đúng sản phẩm này); lỗi đọc form -> form=null, danh sách
       * đánh giá vẫn hiện bình thường. */
      const form = await getPuniProductReviewForm(gate.user.discordId, productId)
        .then((f) => ({ mode: "product" as const, ...f }))
        .catch(() => null);
      return NextResponse.json({ ok: true, scope, total: r.total, items: r.items, stats: r.stats, form });
    }
    const r = await listPuniRecentFeedback(20);
    /* Pool chung (trang Decor): form ở chế độ chọn sản phẩm từ
     * các đơn đã giao của chính khách (cùng dữ liệu form theo
     * đơn hiện hành); lỗi -> choices rỗng (form vẫn hiện, bấm
     * Gửi báo cần mua trước). */
    const form = await getPuniFeedbackFormData(gate.user.discordId, "")
      .then((f) => ({ mode: "general" as const, choices: f.choices }))
      .catch(() => ({ mode: "general" as const, choices: [] }));
    return NextResponse.json({ ok: true, scope: "general", total: r.total, items: r.items, stats: r.stats, form });
  } catch (e) {
    return puniUserError(e instanceof Error ? e : new Error("Không tải được đánh giá."));
  }
}

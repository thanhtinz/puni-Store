/**
 * CHUÔNG BÁO GIÁ — ĐƯỜNG QUẠT KHI GIÁ THẬT SỰ THAY ĐỔI
 * (Tín lệnh 2026-12-03 18:08 + hệ quả 18:09 "phải làm thêm hệ
 * thống mail auto").
 *
 * Mọi đường GHI GIÁ thật (đồng bộ giá decor từ nguồn, admin sửa
 * giá gói catalog / gói trang trí / gói Boost) sau khi ghi xong
 * gọi firePriceChanged MỘT lần cho mỗi (sản phẩm × lần đổi giá).
 * Hàm này lo phần còn lại, fail-soft tuyệt đối (KHÔNG bao giờ
 * ném lỗi ra đường ghi giá):
 *  1. Lấy danh sách khách đã bật chuông cho đúng thực thể
 *     (bảng PriceWatch ở DB puni_store — lib/puni-store-db).
 *  2. Mỗi khách: ghi ĐÚNG 1 dòng UserPriceAlert (khoá chống
 *     trùng (khách × sản phẩm × batchId) nằm ở tầng DB — gọi
 *     trùng/gọi lại cùng batch thì dòng thứ hai bị bỏ qua và
 *     email KHÔNG gửi lại). Dòng alert này chính là thông báo
 *     hiện trong chuông thông báo của khu tài khoản (bundle hỗ
 *     trợ) — badge đếm cả alert chưa đọc.
 *  3. Email tự động: khách có tài khoản web liên kết kèm email
 *     (bảng User phía web khớp discordId) -> sendCustomerMail
 *     sự kiện "price_changed" (đi qua ĐÚNG hạ tầng mail sẵn
 *     có: công tắc tổng + công tắc sự kiện + SMTP + mẫu thư ở
 *     Setting + ghi MailLog đối soát). Kết quả gửi ghi lại vào
 *     mailStatus của chính dòng alert.
 *     Khách đăng nhập Discord thuần CHƯA có email (OAuth
 *     Discord của shop chỉ xin scope identify) -> alert vẫn
 *     ghi, mailStatus = SKIPPED kèm lý do rõ; muốn phủ email
 *     cho nhóm này cần bổ sung scope email vào OAuth Discord.
 *
 * batchId: 1 lượt đổi giá = 1 batch (1 lượt sync dùng chung 1
 * batchId cho cả lượt chạy; 1 lần sửa tay = 1 batchId riêng) —
 * sync đổi giá hàng loạt của CÙNG 1 sản phẩm trong 1 lượt cũng
 * chỉ sinh 1 alert + 1 email cho mỗi khách.
 */
import { listPuniPriceWatchers, recordPuniPriceAlert, updatePuniPriceAlertMail, type PuniSocialEntityType } from "./puni-store-db";
import { prisma } from "./db";
import { sendCustomerMail } from "./customer-mail";
import { getSettings } from "./settings";

export interface PriceChangeInput {
  entityType: PuniSocialEntityType;
  entityId: string;
  /** Nhãn hiển thị trong thông báo + email: "Tên sản phẩm" hoặc
   *  "Tên sản phẩm · Tên gói" khi giá đổi ở tầng gói. */
  label: string;
  oldPrice: number;
  newPrice: number;
  /** Đường dẫn sản phẩm theo scheme URL hiện hành (tương đối,
   *  vd /discord/boost) — email tự ghép origin của shop. */
  productUrl: string;
  batchId: string;
}

export interface PriceChangeResult {
  watchers: number;
  alerted: number;
  mailed: number;
  skippedMail: number;
}

const vnd = (n: number) => `${new Intl.NumberFormat("vi-VN").format(Math.round(Number(n) || 0))}đ`;

/**
 * Điểm nối DÙNG CHUNG cho mọi đường ghi giá PremiumVariant (gói
 * của PremiumProduct phía web): sync nhà cung cấp (provider.ts),
 * admin sửa gói (activity-admin / actions admin / dashboard).
 * CHỈ quạt khi sản phẩm là món TRANG TRÍ thật (có provider +
 * thuộc danh mục bộ sưu tập — đúng định nghĩa của
 * lib/puni-decor-web, nơi duy nhất khách bật được chuông cho
 * họ PremiumProduct); sản phẩm Premium thường không có bề mặt
 * chuông nên bỏ qua lặng lẽ. Fail-soft tuyệt đối.
 */
export async function firePremiumVariantPriceChanged(input: {
  productId: number; variantName: string; oldPrice: number; newPrice: number; batchId: string;
}): Promise<void> {
  try {
    if (Math.round(Number(input.oldPrice) || 0) === Math.round(Number(input.newPrice) || 0)) return;
    const p = await prisma.premiumProduct.findUnique({
      where: { id: input.productId },
      select: { name: true, providerId: true, category: { select: { slug: true } } },
    });
    if (!p || p.providerId == null) return;
    const { isCollectionCategorySlug } = await import("./activity-admin");
    if (!isCollectionCategorySlug(p.category?.slug)) return;
    await firePriceChanged({
      entityType: "decor",
      entityId: String(input.productId),
      label: `${p.name} · ${input.variantName}`,
      oldPrice: input.oldPrice,
      newPrice: input.newPrice,
      productUrl: `/san-pham/decor-${input.productId}`,
      batchId: input.batchId,
    });
  } catch { /* fail-soft */ }
}

export async function firePriceChanged(input: PriceChangeInput): Promise<PriceChangeResult> {
  const out: PriceChangeResult = { watchers: 0, alerted: 0, mailed: 0, skippedMail: 0 };
  try {
    const oldPrice = Math.round(Number(input.oldPrice) || 0);
    const newPrice = Math.round(Number(input.newPrice) || 0);
    if (oldPrice === newPrice) return out; // giá không đổi thật -> im lặng
    const watchers = await listPuniPriceWatchers(input.entityType, input.entityId).catch(() => [] as string[]);
    out.watchers = watchers.length;
    if (!watchers.length) return out;

    let origin = "https://punistore.com";
    try {
      const s = await getSettings();
      const u = (s.site_url || "").trim().replace(/\/+$/, "");
      if (/^https?:\/\//i.test(u)) origin = u;
    } catch { /* giữ origin mặc định */ }
    const absUrl = `${origin}${input.productUrl.startsWith("/") ? "" : "/"}${input.productUrl}`;

    for (const discordId of watchers) {
      try {
        const alert = await recordPuniPriceAlert({
          discordId,
          entityType: input.entityType,
          entityId: input.entityId,
          productName: input.label,
          oldPrice,
          newPrice,
          productUrl: input.productUrl,
          batchId: input.batchId,
        });
        if (!alert) continue; // đã có alert cho batch này -> chống trùng cả chuông lẫn mail
        out.alerted += 1;
        // EMAIL: chỉ gửi được khi khách có tài khoản web liên
        // kết có email (User.discordId khớp). Không có -> ghi
        // rõ SKIPPED vào chính dòng alert để đối soát.
        const user = await prisma.user.findUnique({
          where: { discordId },
          select: { id: true, email: true },
        }).catch(() => null);
        if (!user || !user.email) {
          await updatePuniPriceAlertMail(alert.id, "SKIPPED", "Khách chưa có email liên kết (đăng nhập Discord thuần — OAuth chưa có scope email)").catch(() => {});
          out.skippedMail += 1;
          continue;
        }
        const res = await sendCustomerMail(user.id, "price_changed", {
          product_name: input.label,
          old_price: vnd(oldPrice),
          new_price: vnd(newPrice),
          product_url: absUrl,
        });
        await updatePuniPriceAlertMail(alert.id, res, res === "OFF" ? "Hệ thống email khách đang tắt (customer_mail_enabled)" : null).catch(() => {});
        if (res === "SENT") out.mailed += 1;
        else out.skippedMail += 1;
      } catch { /* 1 khách lỗi không chặn các khách còn lại */ }
    }
  } catch { /* fail-soft: đường ghi giá không bao giờ chết vì quạt thông báo */ }
  return out;
}

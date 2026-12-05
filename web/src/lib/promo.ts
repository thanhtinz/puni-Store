import { prisma } from "./db";
import { moduleOn } from "./modules";
import { vnd } from "./format";
import { discordMoneyText } from "./discord-money";

/** Kênh bán của một lần áp mã — mã kênh nào chỉ áp cho kênh đó
 *  (luật tách kênh Tín 2026-11-20). */
export type PromoChannel = "WEB" | "DISCORD" | "TELEGRAM";

/** HỌ sản phẩm của một lần áp mã (phạm vi mã — DiscountCode.scope):
 *  PREMIUM = đơn Premium thường; BOOST = đơn Boost Discord (BST);
 *  DECOR = đơn Trang trí Discord (sản phẩm Premium CÓ nhà cung cấp
 *  SubSavr). Mã scope ALL áp cho mọi họ. Mở rộng 2026-12-04 theo
 *  lệnh Tín: form mua Boost + Decor phải áp mã THẬT như Premium. */
export type PromoScope = "PREMIUM" | "BOOST" | "DECOR";

/** Suy HỌ của một sản phẩm Premium từ dữ kiện của chính nó: có
 *  providerId = hàng Trang trí (nguồn SubSavr) — ĐÚNG dấu hiệu
 *  mà buyWebDecorOrder dùng để nhận diện decor; không có =
 *  Premium thường. Đơn Boost không qua hàm này (họ BOOST cố định
 *  ở tầng tạo đơn boost). */
export function promoScopeForProduct(product: { providerId?: number | null }): PromoScope {
  return product?.providerId != null ? "DECOR" : "PREMIUM";
}

/** Kiểm tra mã giảm giá cho một đơn có tổng tiền `amount`. Trả số tiền được giảm hoặc ném lỗi hiển thị cho khách. */
export async function checkPromo(rawCode: string, scope: PromoScope, amount: number, channel: PromoChannel = "WEB") {
  const code = rawCode.trim().toUpperCase();
  if (!code) return null;
  if (!(await moduleOn("promo"))) throw new Error("Tính năng mã giảm giá đang tạm tắt");
  const row = await prisma.discountCode.findUnique({ where: { code } });
  if (!row || !row.active) throw new Error(`Mã giảm giá "${code}" không hợp lệ`);
  // Kho mã theo kênh: mã của kênh khác báo "không hợp lệ" như mã sai
  // (không lộ tồn tại của mã kênh khác).
  if (row.channel !== channel) throw new Error(`Mã giảm giá "${code}" không hợp lệ`);
  if (row.scope !== "ALL" && row.scope !== scope) throw new Error(`Mã "${code}" không áp dụng cho loại đơn này`);
  const now = new Date();
  if (row.startsAt && row.startsAt > now) throw new Error(`Mã "${code}" chưa đến thời gian áp dụng`);
  if (row.endsAt && row.endsAt < now) throw new Error(`Mã "${code}" đã hết hạn`);
  if (row.usageLimit > 0 && row.usedCount >= row.usageLimit) throw new Error(`Mã "${code}" đã hết lượt sử dụng`);
  if (amount < row.minOrder) {
    // GĐ3: tiền lõi là VNĐ — cả hai nhánh đều định dạng VNĐ gốc
    // (kênh DISCORD qua lib/discord-money như luật "bot không hiện $").
    const minText = channel === "DISCORD" ? discordMoneyText(row.minOrder) : vnd(row.minOrder);
    throw new Error(`Mã "${code}" chỉ áp dụng cho đơn từ ${minText}`);
  }
  let discount = row.type === "PERCENT" ? Math.floor((amount * row.value) / 100) : row.value;
  if (row.type === "PERCENT" && row.maxDiscount > 0) discount = Math.min(discount, row.maxDiscount);
  discount = Math.max(0, Math.min(discount, amount - 1));
  return { row, discount };
}

/** Ghi nhận 1 lượt dùng mã bên trong transaction của đơn: tăng lượt bằng
 *  update có điều kiện (usedCount < usageLimit) — hai đơn đồng thời ở lượt
 *  cuối cùng thì chỉ một đơn tăng được, đơn còn lại bị từ chối ngay. */
export async function consumePromo(tx: any, id: number) {
  const row = await tx.discountCode.findUnique({ where: { id } });
  if (!row) throw new Error("Mã giảm giá không còn tồn tại");
  if (row.usageLimit > 0) {
    const res = await tx.discountCode.updateMany({
      where: { id, usedCount: { lt: row.usageLimit } },
      data: { usedCount: { increment: 1 } },
    });
    if (res.count === 0) throw new Error("Mã giảm giá vừa hết lượt sử dụng — vui lòng thử lại");
  } else {
    await tx.discountCode.update({ where: { id }, data: { usedCount: { increment: 1 } } });
  }
}

/** HOÀN 1 lượt dùng mã theo MÃ CHỮ — dùng khi đơn đã ghi nhận
 *  lượt lúc tạo (đơn Boost) bị HUỶ/HẾT HẠN trước khi thanh toán:
 *  trừ có điều kiện (usedCount > 0) nên gọi trùng/đua nhau cũng
 *  không bao giờ trừ xuống âm. Phía gọi phải tự chốt "chỉ hoàn
 *  đúng 1 lần cho 1 đơn" bằng cờ trên chính đơn (promoReleased). */
export async function releasePromoByCode(rawCode: string) {
  const code = (rawCode || "").trim().toUpperCase();
  if (!code) return;
  await prisma.discountCode.updateMany({
    where: { code, usedCount: { gt: 0 } },
    data: { usedCount: { decrement: 1 } },
  });
}

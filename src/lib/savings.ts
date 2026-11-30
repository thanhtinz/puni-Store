// TIỀN TIẾT KIỆM (Tín chốt 2026-11-30 — thay cơ chế cashback đã bỏ):
// khách dùng mã giảm khi mua -> số tiền ĐƯỢC GIẢM không mất đi mà
// cộng vào "tiền tiết kiệm" (DiscordUser.savingsVnd) để sau này
// tiêu ở shop tiết kiệm trên Mini App /user.
//
// Luật tiền (fail-closed, nguyên tử, idempotent):
//  - Cộng đúng 1 lần cho 1 đơn, tại ĐÚNG thời điểm đơn được chốt:
//    bên trong transaction giao hàng PAID -> DELIVERED của
//    deliverPaidOrder (điểm chốt đơn duy nhất của bot). Đơn chưa
//    chốt (AWAITING_PAYMENT/PAID/CANCELED) thì CHƯA cộng gì.
//  - Chốt chặn 3 lớp: (1) CAS PAID -> DELIVERED chỉ 1 transaction
//    thắng nên hook chỉ chạy 1 lần; (2) kiểm tra SavingsLog CREDIT
//    đã tồn tại thì bỏ qua; (3) @@unique([orderId, kind]) ở DB —
//    cộng/trừ lần 2 cho cùng đơn là bất khả thi kể cả poller lặp.
//  - Đơn bị REFUNDED sau khi đã cộng: trừ lại đúng số đã cộng đúng
//    1 lần, ghi 1 dòng REFUND số ÂM vào SavingsLog (xem
//    reverseSavingsForRefund bên dưới).
//  - Đối soát: DiscordUser.savingsVnd LUÔN bằng SUM(SavingsLog.amountVnd)
//    của user đó.
import type { Prisma, PrismaClient } from "@prisma/client";

export const SAVINGS_CREDIT = "CREDIT";
export const SAVINGS_REFUND = "REFUND";

/**
 * Cộng tiền tiết kiệm cho 1 đơn VỪA chốt — BẮT BUỘC chạy trong
 * transaction chốt đơn của caller (deliverPaidOrder) để trạng thái
 * đơn và tiền tiết kiệm commit/rollback cùng nhau. Trả số đã cộng
 * (0n = không cộng: đơn không giảm giá, hoặc đã cộng trước đó).
 */
export async function creditSavingsForOrder(
  tx: Prisma.TransactionClient,
  order: { id: string; userId: string; discountVnd: bigint },
): Promise<bigint> {
  const amount = order.discountVnd ?? 0n;
  if (amount <= 0n) return 0n;
  const existing = await tx.savingsLog.findUnique({
    where: { orderId_kind: { orderId: order.id, kind: SAVINGS_CREDIT } },
  });
  if (existing) return 0n;
  await tx.savingsLog.create({
    data: { userId: order.userId, orderId: order.id, kind: SAVINGS_CREDIT, amountVnd: amount },
  });
  await tx.discordUser.update({
    where: { id: order.userId },
    data: { savingsVnd: { increment: amount } },
  });
  return amount;
}

/**
 * Trừ lại tiền tiết kiệm khi 1 đơn ĐÃ ĐƯỢC CỘNG bị REFUNDED: ghi 1
 * dòng REFUND số âm + trừ đúng số đã cộng, nguyên tử, đúng 1 lần
 * (chạy lại -> false, không trừ thêm). Trừ đúng số gốc kể cả số dư
 * hiện tại thấp hơn (khách đã tiêu tiết kiệm ở shop tiết kiệm sau
 * này thì phần chênh là nợ phải thu hồi — không âm thầm bỏ qua).
 *
 * ⚠️ TRẠNG THÁI HIỆN TẠI (2026-11-30): bot CHƯA có đường nào chuyển
 * đơn sang REFUNDED (rà toàn bộ src: REFUNDED chỉ có ở nhãn hiển
 * thị + ánh xạ hoá đơn; hoàn tiền đang xử lý ngoài bot). Hàm này là
 * điểm nối sẵn: khi dựng đường refund trong bot (hoặc webhook hoàn
 * tiền) thì gọi hàm này trong CÙNG transaction chuyển REFUNDED.
 */
export async function reverseSavingsForRefund(db: PrismaClient, orderId: string): Promise<boolean> {
  return db.$transaction(
    async (tx) => {
      const credit = await tx.savingsLog.findUnique({
        where: { orderId_kind: { orderId, kind: SAVINGS_CREDIT } },
      });
      if (!credit) return false; // chưa từng cộng (đơn không giảm / chưa chốt) -> không có gì để trừ
      const already = await tx.savingsLog.findUnique({
        where: { orderId_kind: { orderId, kind: SAVINGS_REFUND } },
      });
      if (already) return false; // đã trừ rồi — idempotent
      await tx.savingsLog.create({
        data: { userId: credit.userId, orderId, kind: SAVINGS_REFUND, amountVnd: -credit.amountVnd },
      });
      await tx.discordUser.update({
        where: { id: credit.userId },
        data: { savingsVnd: { decrement: credit.amountVnd } },
      });
      return true;
    },
    { isolationLevel: "Serializable", maxWait: 10_000, timeout: 20_000 },
  );
}

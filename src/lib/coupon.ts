// MÃ GIẢM GIÁ (coupon) — Tín lệnh 2026-11-30. Bề mặt ghi
// Order.discountVnd (hạ tầng tiền tiết kiệm đã chờ sẵn ở savings.ts:
// đơn chốt giao có discountVnd > 0 thì đúng số đó cộng vào tiền
// tiết kiệm của khách).
//
// Hai đường áp mã, CÙNG một lõi ở file này:
//  (a) khách áp trong Mini App /user cho đơn đang AWAITING_PAYMENT
//      (web gọi bản SQL của cùng luật này trong puni-store-db.ts —
//      hai bản phải giữ khớp nhau từng điều kiện);
//  (b) staff áp ngay lúc tạo đơn bằng option coupon của /taodon
//      (shop-commands.ts gọi applyCouponToOrder sau createPendingOrder).
//
// Luật tiền (fail-closed, nguyên tử, idempotent):
//  - Áp mã = transaction Serializable: kiểm MỌI điều kiện (mã tồn
//    tại/đang bật/trong hạn/đủ đơn tối thiểu/còn lượt tổng/còn lượt
//    theo user/đơn chưa có mã/đơn không phải Stock Sale/chưa khoá
//    tiền bởi checkout BNT Pay) -> tạo CouponRedemption RESERVED +
//    ghi discountVnd vào Order. Đếm lượt theo RESERVED + USED nên
//    2 lần áp đồng thời không vượt giới hạn (Serializable + đếm
//    trong transaction; xung đột thì withSerializableRetry chạy lại
//    và lần chạy lại thấy lượt đã đủ -> chặn).
//  - Mã sai/hết hạn/hết lượt -> CouponError tiếng Việt rõ ràng,
//    KHÔNG giảm giá, KHÔNG tạo redemption (rollback toàn bộ).
//  - Giảm không bao giờ vượt tổng đơn: số phải trả >= 0 (FIXED lớn
//    hơn đơn -> giảm bằng đúng giá đơn).
//  - Chốt lượt: deliverPaidOrder (điểm chốt đơn duy nhất) gọi
//    finalizeCouponForOrder TRONG transaction giao -> USED. Huỷ/hết
//    hạn (cancelPendingOrder/expireOrder) gọi releaseCouponForOrder
//    TRONG transaction huỷ -> RELEASED + discountVnd về 0.
//  - Số tiền phải trả ở mọi bề mặt = totalVnd - discountVnd.

import type { Prisma, PrismaClient } from "@prisma/client";
import { formatVnd } from "./format";
import { withSerializableRetry } from "./shop";

export type CouponErrorCode =
  | "INVALID_CODE"
  | "NOT_FOUND"
  | "INACTIVE"
  | "NOT_STARTED"
  | "EXPIRED"
  | "MIN_ORDER"
  | "EXHAUSTED"
  | "USER_LIMIT"
  | "ORDER_NOT_FOUND"
  | "ORDER_NOT_PAYABLE"
  | "ORDER_HAS_COUPON"
  | "STOCK_ORDER"
  | "PAYMENT_LOCKED"
  | "NO_COUPON"
  | "NO_DISCOUNT";

export class CouponError extends Error {
  code: CouponErrorCode;
  constructor(code: CouponErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** Chuẩn hoá mã giảm: bỏ dấu tiếng Việt, viết hoa, bỏ khoảng trắng.
 *  Mã hợp lệ: 3–32 ký tự A-Z 0-9 _ -, bắt đầu bằng chữ/số. */
export function normalizeCouponCode(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const stripped = raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toUpperCase()
    .replace(/\s+/g, "");
  if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(stripped)) return null;
  return stripped;
}

export type CouponLike = {
  kind: "PERCENT" | "FIXED";
  value: bigint;
  maxDiscountVnd: bigint | null;
};

/** Tính số tiền giảm cho 1 tổng đơn — THUẦN, không chạm DB.
 *  PERCENT: floor(tổng * % / 100), áp trần maxDiscountVnd nếu có.
 *  FIXED: đúng value. Cả hai đều kẹp trong [0, tổng đơn]. */
export function computeCouponDiscount(coupon: CouponLike, totalVnd: bigint): bigint {
  if (totalVnd <= 0n) return 0n;
  let d: bigint;
  if (coupon.kind === "PERCENT") {
    d = (totalVnd * coupon.value) / 100n;
    if (coupon.maxDiscountVnd !== null && d > coupon.maxDiscountVnd) d = coupon.maxDiscountVnd;
  } else {
    d = coupon.value;
  }
  if (d < 0n) d = 0n;
  if (d > totalVnd) d = totalVnd;
  return d;
}

type Tx = Prisma.TransactionClient;

type CouponRow = NonNullable<Awaited<ReturnType<PrismaClient["coupon"]["findUnique"]>>>;

/** Kiểm các điều kiện TĨNH của mã (bật/hạn/đơn tối thiểu) — dùng
 *  chung cho áp thật và xem trước. Ném CouponError tiếng Việt. */
export function assertCouponUsable(coupon: CouponRow, totalVnd: bigint, now = new Date()): void {
  if (!coupon.active) throw new CouponError("INACTIVE", "Mã giảm giá đang tắt — chưa dùng được.");
  if (coupon.startsAt && coupon.startsAt.getTime() > now.getTime()) {
    throw new CouponError("NOT_STARTED", "Mã giảm giá chưa tới ngày bắt đầu.");
  }
  if (coupon.expiresAt && coupon.expiresAt.getTime() <= now.getTime()) {
    throw new CouponError("EXPIRED", "Mã giảm giá đã hết hạn.");
  }
  if (totalVnd < coupon.minOrderVnd) {
    throw new CouponError("MIN_ORDER", `Mã này chỉ áp cho đơn từ ${formatVnd(coupon.minOrderVnd)} trở lên.`);
  }
}

/** Đếm lượt đã giữ/đã dùng (RESERVED + USED) — RELEASED không đếm
 *  (huỷ/bỏ mã là trả lượt). Chạy TRONG transaction của caller. */
async function countUses(tx: Tx, couponId: string, userId?: string): Promise<number> {
  return tx.couponRedemption.count({
    where: {
      couponId,
      status: { in: ["RESERVED", "USED"] },
      ...(userId ? { userId } : {}),
    },
  });
}

async function assertCouponLimits(tx: Tx, coupon: CouponRow, userId: string): Promise<void> {
  if (coupon.maxUses !== null) {
    const used = await countUses(tx, coupon.id);
    if (used >= coupon.maxUses) throw new CouponError("EXHAUSTED", "Mã giảm giá đã hết lượt dùng.");
  }
  if (coupon.maxUsesPerUser !== null) {
    const mine = await countUses(tx, coupon.id, userId);
    if (mine >= coupon.maxUsesPerUser) {
      throw new CouponError("USER_LIMIT", "Bạn đã dùng hết lượt của mã giảm giá này.");
    }
  }
}

/** Đơn còn áp/bỏ mã được không — điều kiện DÙNG CHUNG của áp + bỏ:
 *  còn chờ thanh toán, không phải đơn Stock Sale (giá campaign đã
 *  khoá cứng là giá ưu đãi), chưa bị checkout BNT Pay khoá số tiền
 *  (payMeta chứa số USDT CHÍNH XÁC của số tiền cũ — đổi giảm giá
 *  lúc này sẽ làm webhook không khớp tiền; huỷ đơn tạo lại mới áp
 *  được). Ném CouponError tiếng Việt. */
function assertOrderCouponMutable(order: {
  status: string;
  payMethod: string | null;
  payMeta: string | null;
  stockOrder: { id: string } | null;
}): void {
  if (order.status !== "AWAITING_PAYMENT" && order.status !== "PENDING") {
    throw new CouponError("ORDER_NOT_PAYABLE", "Đơn không còn chờ thanh toán — không đổi mã giảm giá được nữa.");
  }
  if (order.stockOrder) {
    throw new CouponError("STOCK_ORDER", "Đơn Stock Sale đã là giá ưu đãi — không áp thêm mã giảm giá.");
  }
  if (order.payMethod === "BNTPAY" && order.payMeta) {
    throw new CouponError(
      "PAYMENT_LOCKED",
      "Đơn đã tạo yêu cầu thanh toán USDT với số tiền cũ — huỷ đơn này và tạo đơn mới để dùng mã giảm giá nhé.",
    );
  }
}

export interface ApplyCouponResult {
  orderId: string;
  orderCode: string;
  couponCode: string;
  discountVnd: bigint;
  totalVnd: bigint;
  payableVnd: bigint;
}

/**
 * Áp 1 mã giảm vào 1 đơn (theo orderId) — transaction Serializable
 * trọn gói: kiểm điều kiện -> tạo/cập nhật redemption RESERVED ->
 * ghi discountVnd vào Order. Mọi lỗi đều CouponError + rollback.
 *
 * Eligibility theo đối tượng của mã (audience) kiểm TẠI ĐÂY (server):
 *  - PUBLIC / PRIVATE: ai biết mã cũng dùng được (PRIVATE chỉ khác
 *    ở chỗ không hiển thị trong danh sách /user);
 *  - ROLE: coupon.roleId phải nằm trong memberRoleIds (role hiện
 *    tại của khách trong guild — nơi gọi truyền vào; bot lấy từ
 *    guild member, web lấy từ dữ liệu member Discord). Không truyền
 *    / không khớp -> từ chối NHƯ mã không tồn tại (không lộ loại mã);
 *  - USER: chủ đơn phải có dòng CouponUser của mã này.
 */
export async function applyCouponToOrder(
  db: PrismaClient,
  input: { orderId: string; code: string; memberRoleIds?: readonly string[] | null },
): Promise<ApplyCouponResult> {
  const norm = normalizeCouponCode(input.code);
  if (!norm) throw new CouponError("INVALID_CODE", "Mã giảm giá không đúng định dạng.");
  return withSerializableRetry(() =>
    db.$transaction(
      async (tx) => {
        const order = await tx.order.findUnique({
          where: { id: input.orderId },
          include: {
            stockOrder: { select: { id: true } },
            couponRedemption: true,
          },
        });
        if (!order) throw new CouponError("ORDER_NOT_FOUND", "Không tìm thấy đơn.");
        assertOrderCouponMutable(order);
        const existing = order.couponRedemption;
        if (existing && existing.status !== "RELEASED") {
          throw new CouponError("ORDER_HAS_COUPON", "Đơn đã có mã giảm giá — bỏ mã cũ trước khi áp mã mới.");
        }
        const coupon = await tx.coupon.findUnique({ where: { code: norm } });
        if (!coupon) throw new CouponError("NOT_FOUND", "Mã giảm giá không tồn tại.");
        // ELIGIBILITY theo đối tượng — chạy TRƯỚC mọi kiểm tra khác
        // và lỗi trả về GIỐNG HỆT mã không tồn tại, để người ngoài
        // đối tượng không phân biệt được mã ROLE/USER với mã sai.
        if (coupon.audience === "ROLE") {
          const roles = input.memberRoleIds ?? null;
          if (!coupon.roleId || !roles || !roles.includes(coupon.roleId)) {
            throw new CouponError("NOT_FOUND", "Mã giảm giá không tồn tại.");
          }
        } else if (coupon.audience === "USER") {
          const granted = await tx.couponUser.findUnique({
            where: { couponId_userId: { couponId: coupon.id, userId: order.userId } },
          });
          if (!granted) throw new CouponError("NOT_FOUND", "Mã giảm giá không tồn tại.");
        }
        assertCouponUsable(coupon, order.totalVnd);
        await assertCouponLimits(tx, coupon, order.userId);
        const discount = computeCouponDiscount(coupon, order.totalVnd);
        if (discount <= 0n) throw new CouponError("NO_DISCOUNT", "Mã này không giảm được cho đơn này.");
        if (existing) {
          // Đơn từng áp rồi bỏ mã: dùng lại đúng dòng redemption
          // (orderId @unique) cho mã mới.
          await tx.couponRedemption.update({
            where: { id: existing.id },
            data: { couponId: coupon.id, userId: order.userId, status: "RESERVED", discountVnd: discount },
          });
        } else {
          await tx.couponRedemption.create({
            data: {
              couponId: coupon.id,
              orderId: order.id,
              userId: order.userId,
              status: "RESERVED",
              discountVnd: discount,
            },
          });
        }
        await tx.order.update({ where: { id: order.id }, data: { discountVnd: discount } });
        return {
          orderId: order.id,
          orderCode: order.code,
          couponCode: coupon.code,
          discountVnd: discount,
          totalVnd: order.totalVnd,
          payableVnd: order.totalVnd - discount,
        };
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 20_000 },
    ),
  );
}

export interface RemoveCouponResult {
  orderId: string;
  couponCode: string;
  discountVnd: bigint; // số giảm vừa được gỡ
}

/** Bỏ mã khỏi đơn: redemption RESERVED -> RELEASED + discountVnd
 *  về 0, trong cùng transaction. Đơn chưa có mã đang giữ -> lỗi rõ. */
export async function removeCouponFromOrder(db: PrismaClient, orderId: string): Promise<RemoveCouponResult> {
  return withSerializableRetry(() =>
    db.$transaction(
      async (tx) => {
        const order = await tx.order.findUnique({
          where: { id: orderId },
          include: {
            stockOrder: { select: { id: true } },
            couponRedemption: { include: { coupon: { select: { code: true } } } },
          },
        });
        if (!order) throw new CouponError("ORDER_NOT_FOUND", "Không tìm thấy đơn.");
        assertOrderCouponMutable(order);
        const existing = order.couponRedemption;
        if (!existing || existing.status !== "RESERVED") {
          throw new CouponError("NO_COUPON", "Đơn chưa áp mã giảm giá.");
        }
        await tx.couponRedemption.update({ where: { id: existing.id }, data: { status: "RELEASED" } });
        await tx.order.update({ where: { id: order.id }, data: { discountVnd: 0n } });
        return { orderId: order.id, couponCode: existing.coupon.code, discountVnd: existing.discountVnd };
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 20_000 },
    ),
  );
}

/**
 * Chốt lượt dùng khi đơn GIAO THÀNH CÔNG — BẮT BUỘC chạy trong
 * transaction chốt đơn của caller (deliverPaidOrder): redemption
 * RESERVED -> USED đúng 1 lần (updateMany có điều kiện trạng thái;
 * chạy lại = 0 dòng, không lỗi). Trả số dòng đã chốt.
 */
export async function finalizeCouponForOrder(tx: Tx, orderId: string): Promise<number> {
  const r = await tx.couponRedemption.updateMany({
    where: { orderId, status: "RESERVED" },
    data: { status: "USED" },
  });
  return r.count;
}

/**
 * Trả lượt khi đơn HUỶ/HẾT HẠN — BẮT BUỘC chạy trong transaction
 * huỷ của caller (cancelPendingOrder/expireOrder): redemption
 * RESERVED -> RELEASED + discountVnd của đơn về 0. Idempotent.
 */
export async function releaseCouponForOrder(tx: Tx, orderId: string): Promise<number> {
  const r = await tx.couponRedemption.updateMany({
    where: { orderId, status: "RESERVED" },
    data: { status: "RELEASED" },
  });
  if (r.count > 0) {
    await tx.order.updateMany({ where: { id: orderId }, data: { discountVnd: 0n } });
  }
  return r.count;
}

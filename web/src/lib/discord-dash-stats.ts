import { prisma } from "./db";
import { productScopeWhere } from "./activity-admin";

/**
 * Thống kê TRANG CHỦ của trang chủ shop (store.puni.bot) — mọi số
 * liệu lấy thật từ DB, phạm vi cứng kênh Discord (PremiumOrder.source
 * = "DISCORD"). Định nghĩa dùng thống nhất trên trang:
 *
 *  - DOANH THU = tổng `total` (VNĐ nguyên) của đơn Discord ở trạng thái
 *    ĐÃ THU TIỀN trở đi: PAID / PARTIAL / DELIVERED / COMPLETED /
 *    WARRANTY. Không tính AWAITING_PAYMENT (chưa trả), PENDING (chưa
 *    thu), CANCELED / REFUNDED (đã huỷ/hoàn).
 *  - ĐƠN CHỜ GIAO = đơn Discord PAID mà sản phẩm giao tay
 *    (fulfillment MANUAL/API — cùng định nghĩa pendingManual của
 *    Mini App admin trong getActivityStats, thêm scope DISCORD):
 *    tiền đã thu, hàng chưa đi, chủ shop phải xử lý.
 *  - Ngày/tháng tính theo giờ Việt Nam (Asia/Ho_Chi_Minh) — "hôm nay"
 *    là ngày VN, không phải ngày UTC của server.
 */

export const DASH_REVENUE_STATUSES = ["PAID", "PARTIAL", "DELIVERED", "COMPLETED", "WARRANTY"] as const;

const VN_TZ = "Asia/Ho_Chi_Minh";
const DAY_MS = 86_400_000;

const vnFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: VN_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Khoá ngày "YYYY-MM-DD" theo giờ VN của một thời điểm. */
export function vnDayKey(d: Date): string {
  return vnFmt.format(d);
}

/** Mốc 00:00 giờ VN của ngày VN chứa `base`, lùi `offsetDays` ngày. */
export function vnStartOfDay(offsetDays = 0, base: Date = new Date()): Date {
  const ref = new Date(base.getTime() - offsetDays * DAY_MS);
  const [y, m, d] = vnDayKey(ref).split("-").map(Number);
  // VN = UTC+7 quanh năm (không DST): 00:00 VN = 17:00 UTC hôm trước.
  return new Date(Date.UTC(y, m - 1, d) - 7 * 3600 * 1000);
}

export type DashDayBucket = { key: string; label: string; orders: number; revenue: number };

/** Gộp đơn vào 14 ô ngày VN gần nhất (cũ → mới). Hàm thuần để test:
 *  đơn ngoài cửa sổ bị bỏ; doanh thu chỉ cộng đơn ở trạng thái thu
 *  tiền (DASH_REVENUE_STATUSES), số đơn đếm mọi trạng thái trừ
 *  AWAITING_PAYMENT. */
export function bucketLast14Days(
  orders: { createdAt: Date; total: number; status: string }[],
  now: Date = new Date(),
): DashDayBucket[] {
  const days: DashDayBucket[] = [];
  const byKey = new Map<string, DashDayBucket>();
  for (let i = 13; i >= 0; i--) {
    const start = vnStartOfDay(i, now);
    const key = vnDayKey(start);
    const b: DashDayBucket = {
      key,
      label: `${key.slice(8, 10)}/${key.slice(5, 7)}`,
      orders: 0,
      revenue: 0,
    };
    days.push(b);
    byKey.set(key, b);
  }
  const rev = new Set<string>(DASH_REVENUE_STATUSES as readonly string[]);
  for (const o of orders) {
    const b = byKey.get(vnDayKey(o.createdAt));
    if (!b) continue;
    if (o.status !== "AWAITING_PAYMENT") b.orders += 1;
    if (rev.has(o.status)) b.revenue += o.total || 0;
  }
  return days;
}

export type DashHomeStats = {
  revenueToday: number;
  revenue30d: number;
  ordersToday: number;
  pendingDelivery: number;
  pendingList: {
    id: number;
    code: string;
    productName: string;
    discordName: string | null;
    total: number;
    status: string;
    createdAt: Date;
  }[];
  discordCustomers: number;
  productsSelling: { premium: number; decor: number; total: number };
  days: DashDayBucket[];
  recentOrders: {
    id: number;
    code: string;
    productName: string;
    variantName: string;
    discordName: string | null;
    total: number;
    status: string;
    createdAt: Date;
  }[];
};

export async function getDashHomeStats(now: Date = new Date()): Promise<DashHomeStats> {
  const startToday = vnStartOfDay(0, now);
  const start30 = vnStartOfDay(29, now);
  const start14 = vnStartOfDay(13, now);
  const revStatusIn = { in: [...DASH_REVENUE_STATUSES] };

  const [
    revToday,
    rev30,
    ordersToday,
    pendingDelivery,
    pendingRows,
    discordCustomers,
    premiumActive,
    decorActive,
    chartOrders,
    recent,
  ] = await Promise.all([
    prisma.premiumOrder.aggregate({ where: { source: "DISCORD", status: revStatusIn, createdAt: { gte: startToday } }, _sum: { total: true } }),
    prisma.premiumOrder.aggregate({ where: { source: "DISCORD", status: revStatusIn, createdAt: { gte: start30 } }, _sum: { total: true } }),
    prisma.premiumOrder.count({
      where: { source: "DISCORD", createdAt: { gte: startToday }, status: { not: "AWAITING_PAYMENT" } },
    }),
    prisma.premiumOrder.count({
      where: {
        source: "DISCORD",
        status: { in: ["PAID"] },
        variant: { product: { fulfillment: { in: ["MANUAL", "API"] } } },
      },
    }),
    prisma.premiumOrder.findMany({
      where: {
        source: "DISCORD",
        status: { in: ["PAID"] },
        variant: { product: { fulfillment: { in: ["MANUAL", "API"] } } },
      },
      orderBy: { createdAt: "asc" },
      take: 5,
      select: {
        id: true, code: true, discordName: true, total: true, status: true, createdAt: true,
        variant: { select: { product: { select: { name: true } } } },
      },
    }),
    prisma.user.count({ where: { username: { startsWith: "dc_" } } }),
    prisma.premiumProduct.count({ where: { ...productScopeWhere("premium"), active: true } }),
    prisma.premiumProduct.count({ where: { providerId: { not: null }, active: true } }),
    prisma.premiumOrder.findMany({
      where: { source: "DISCORD", createdAt: { gte: start14 } },
      select: { createdAt: true, total: true, status: true },
    }),
    prisma.premiumOrder.findMany({
      where: { source: "DISCORD" },
      orderBy: { id: "desc" },
      take: 10,
      select: {
        id: true, code: true, discordName: true, total: true, status: true, createdAt: true,
        variant: { select: { name: true, product: { select: { name: true } } } },
      },
    }),
  ]);

  return {
    revenueToday: revToday._sum?.total ?? 0,
    revenue30d: rev30._sum?.total ?? 0,
    ordersToday,
    pendingDelivery,
    pendingList: pendingRows.map((o) => ({
      id: o.id,
      code: o.code,
      productName: o.variant.product.name,
      discordName: o.discordName,
      total: o.total,
      status: o.status,
      createdAt: o.createdAt,
    })),
    discordCustomers,
    productsSelling: { premium: premiumActive, decor: decorActive, total: premiumActive + decorActive },
    days: bucketLast14Days(chartOrders, now),
    recentOrders: recent.map((o) => ({
      id: o.id,
      code: o.code,
      productName: o.variant.product.name,
      variantName: o.variant.name,
      discordName: o.discordName,
      total: o.total,
      status: o.status,
      createdAt: o.createdAt,
    })),
  };
}

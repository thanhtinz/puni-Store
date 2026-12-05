import { prisma } from "./db";
import { DISCORD_SPEND_STATUSES } from "./discord-rank";

/**
 * BẢNG XẾP HẠNG CHI TIÊU THEO KÊNH cho bot (mẫu Tín gửi 2026-11-20):
 * mỗi kênh một BXH riêng — Discord chỉ tính đơn DISCORD của khách
 * Discord, Telegram chỉ tính đơn TELEGRAM của khách Telegram. "Chi
 * tiêu" = tổng tiền các đơn ĐÃ THANH TOÁN (cùng định nghĩa
 * DISCORD_SPEND_STATUSES của rank Discord: PAID/PENDING/PARTIAL/
 * DELIVERED/COMPLETED/WARRANTY). Kỳ tính theo GIỜ VIỆT NAM: tháng
 * này / tháng trước / từ trước tới nay.
 */

export type BoardSource = "DISCORD" | "TELEGRAM";
export type BoardPeriod = "month" | "prev" | "all";

const VN_OFFSET_MS = 7 * 3600_000;

/** Khoảng [gte, lt) của kỳ theo giờ Việt Nam (UTC+7, không DST). */
export function boardPeriodRange(period: BoardPeriod, now = new Date()): { gte?: Date; lt?: Date } {
  if (period === "all") return {};
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = vn.getUTCMonth();
  const monthStartUtc = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 1) - VN_OFFSET_MS);
  if (period === "month") return { gte: monthStartUtc(y, m), lt: monthStartUtc(y, m + 1) };
  return { gte: monthStartUtc(y, m - 1), lt: monthStartUtc(y, m) };
}

/** Nhãn tháng M/YYYY của kỳ (theo giờ Việt Nam) để dựng tiêu đề. */
export function boardPeriodMonthLabel(period: BoardPeriod, now = new Date()): string {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  let y = vn.getUTCFullYear();
  let m = vn.getUTCMonth();
  if (period === "prev") { m -= 1; if (m < 0) { m = 11; y -= 1; } }
  return `${m + 1}/${y}`;
}

export function boardTitle(period: BoardPeriod, now = new Date()): string {
  if (period === "all") return "Bảng xếp hạng chi tiêu từ trước tới nay";
  return `Bảng xếp hạng chi tiêu tháng ${boardPeriodMonthLabel(period, now)}`;
}

export type SpendBoardRow = {
  /** ID khách trên nền tảng (Discord user id / Telegram user id). */
  key: string;
  /** Tên hiển thị gần nhất trên đơn; "" nếu không có. */
  name: string;
  spendVnd: number;
  orders: number;
};

const keyField = (source: BoardSource) => (source === "DISCORD" ? "discordUserId" : "telegramUserId") as "discordUserId" | "telegramUserId";
const nameField = (source: BoardSource) => (source === "DISCORD" ? "discordName" : "telegramName") as "discordName" | "telegramName";

function periodWhere(source: BoardSource, period: BoardPeriod, now = new Date()) {
  const range = boardPeriodRange(period, now);
  return {
    source,
    [keyField(source)]: { not: null },
    status: { in: [...DISCORD_SPEND_STATUSES] },
    ...(range.gte || range.lt ? { createdAt: { ...(range.gte ? { gte: range.gte } : {}), ...(range.lt ? { lt: range.lt } : {}) } } : {}),
  } as any;
}

/** Top khách chi tiêu của một kênh trong một kỳ + tổng số khách có
 *  chi tiêu trong kỳ (để in footer "N khách"). */
export async function getSpendBoard(source: BoardSource, period: BoardPeriod, limit = 20, now = new Date()): Promise<{ rows: SpendBoardRow[]; totalCustomers: number }> {
  const where = periodWhere(source, period, now);
  const field = keyField(source);
  const grouped = await prisma.premiumOrder.groupBy({
    by: [field],
    where,
    _sum: { total: true },
    _count: { _all: true },
    orderBy: { _sum: { total: "desc" } },
    take: Math.max(1, Math.min(50, limit)),
  } as any);
  const allGroups = await prisma.premiumOrder.groupBy({ by: [field], where } as any);
  const nf = nameField(source);
  const rows: SpendBoardRow[] = [];
  for (const g of grouped as any[]) {
    const key = g[field];
    if (!key) continue;
    const latest = await prisma.premiumOrder.findFirst({
      where: { source, [field]: key },
      orderBy: { id: "desc" },
      select: { [nf]: true },
    } as any);
    rows.push({ key, name: (latest as any)?.[nf] || "", spendVnd: g._sum.total ?? 0, orders: g._count._all });
  }
  return { rows, totalCustomers: allGroups.length };
}

/** Hạng + chi tiêu của một khách trong kỳ; null nếu chưa chi tiêu. */
export async function getSpendPosition(source: BoardSource, key: string, period: BoardPeriod, now = new Date()): Promise<{ position: number; spendVnd: number; totalCustomers: number } | null> {
  if (!key) return null;
  const where = periodWhere(source, period, now);
  const field = keyField(source);
  const mine = await prisma.premiumOrder.aggregate({
    where: { ...where, [field]: key },
    _sum: { total: true },
  });
  const spendVnd = mine._sum.total ?? 0;
  if (spendVnd <= 0) return null;
  const grouped = await prisma.premiumOrder.groupBy({ by: [field], where, _sum: { total: true } } as any);
  const position = (grouped as any[]).filter((g) => (g._sum.total ?? 0) > spendVnd).length + 1;
  return { position, spendVnd, totalCustomers: grouped.length };
}

/** Nhãn "cập nhật …" tương đối cho footer board. */
export function updatedAgoLabel(at: Date, now = new Date()): string {
  const sec = Math.max(0, Math.floor((now.getTime() - at.getTime()) / 1000));
  if (sec < 60) return "vừa xong";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} phút trước`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} giờ trước`;
  return `${Math.floor(h / 24)} ngày trước`;
}

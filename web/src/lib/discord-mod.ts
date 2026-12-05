import { prisma } from "./db";

/**
 * GĐ3 — Moderation + chống raid cho bot Discord (mô hình Tín chốt 2026-11-16).
 * Warn lưu DB để xem lại lịch sử và unwarn nhắm ĐÚNG bản ghi; mute/kick/ban
 * thực thi bằng quyền Discord (timeout/kick/ban) ở tiến trình bot, mọi hành
 * động đều ghi kênh log moderation. RaidGuard là bộ máy trạng thái thuần
 * (không phụ thuộc Discord) để kiểm chứng bằng test.
 */

export async function addDiscordWarn(input: {
  guildId: string; discordUserId: string; discordName?: string;
  modId: string; modName?: string; reason: string;
}) {
  return prisma.discordWarn.create({
    data: {
      guildId: input.guildId, discordUserId: input.discordUserId,
      discordName: input.discordName || null, modId: input.modId,
      modName: input.modName || null, reason: String(input.reason || "").slice(0, 1000),
    },
  });
}

export async function listDiscordWarns(discordUserId: string, activeOnly = false) {
  return prisma.discordWarn.findMany({
    where: { discordUserId, ...(activeOnly ? { active: true } : {}) },
    orderBy: { id: "desc" }, take: 25,
  });
}

export async function countActiveWarns(discordUserId: string): Promise<number> {
  return prisma.discordWarn.count({ where: { discordUserId, active: true } });
}

/** Gỡ warn: theo id nếu có, không thì bản ghi đang hiệu lực gần nhất của user. */
export async function removeDiscordWarn(input: {
  discordUserId: string; warnId?: number; removedBy: string;
}): Promise<{ ok: boolean; warnId?: number; error?: string }> {
  const target = input.warnId
    ? await prisma.discordWarn.findUnique({ where: { id: input.warnId } })
    : await prisma.discordWarn.findFirst({
        where: { discordUserId: input.discordUserId, active: true },
        orderBy: { id: "desc" },
      });
  if (!target || target.discordUserId !== input.discordUserId) return { ok: false, error: "Không tìm thấy warn." };
  if (!target.active) return { ok: false, error: "Warn này đã được gỡ rồi." };
  const claim = await prisma.discordWarn.updateMany({
    where: { id: target.id, active: true },
    data: { active: false, removedBy: input.removedBy, removedAt: new Date() },
  });
  if (claim.count !== 1) return { ok: false, error: "Warn này đã được gỡ rồi." };
  return { ok: true, warnId: target.id };
}

/**
 * Chống raid: đếm lượt vào server trong cửa sổ trượt. Vượt ngưỡng -> bật chế
 * độ raid (mọi lượt vào mới bị kick). Hết lượt vào trong 2 cửa sổ liên tiếp
 * -> tự tắt raid. Thuần trạng thái, mốc thời gian do caller truyền vào.
 */
export class RaidGuard {
  private joins: number[] = [];
  raidSince: number | null = null;
  raidKicks = 0;
  private lastJoinAt = 0;

  constructor(private limit: number, private windowMs: number) {}

  /** Ghi nhận một lượt vào. Trả về "kick" nếu đang raid (kể cả lượt kích hoạt). */
  recordJoin(now: number): { raid: boolean; kick: boolean; count: number } {
    this.lastJoinAt = now;
    const cutoff = now - this.windowMs;
    this.joins = this.joins.filter((t) => t > cutoff);
    this.joins.push(now);
    if (!this.raidSince && this.joins.length > this.limit) {
      this.raidSince = now;
    }
    if (this.raidSince) {
      this.raidKicks++;
      return { raid: true, kick: true, count: this.joins.length };
    }
    return { raid: false, kick: false, count: this.joins.length };
  }

  /** Poller gọi định kỳ: raid tự tắt khi yên ắng đủ 2 cửa sổ. Trả số kick khi vừa tắt. */
  poll(now: number): { ended: boolean; kicks: number } {
    if (this.raidSince && now - this.lastJoinAt > this.windowMs * 2) {
      const kicks = this.raidKicks;
      this.raidSince = null; this.raidKicks = 0; this.joins = [];
      return { ended: true, kicks };
    }
    return { ended: false, kicks: 0 };
  }

  get inRaid(): boolean { return this.raidSince !== null; }
}

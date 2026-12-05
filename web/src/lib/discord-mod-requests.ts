import { prisma } from "./db";
import { getSettings, setSetting } from "./settings";
import { parseStickies } from "./discord-sticky";

/**
 * Dọn kênh (Clean/Nuke) từ Mini App admin — cầu nối web → bot
 * (Tín lệnh 2026-11-28 16:56 EST).
 *
 * Mini App chạy ở tiến trình web, KHÔNG có client Discord. Theo
 * đúng phong cách hàng đợi sẵn có của hệ (giveaway tạo qua setting
 * `discord_giveaway_requests` cho bot đăng): web ghi yêu cầu vào
 * bảng DiscordModRequest, poller của bot nhặt và thực thi bằng
 * client của bot, ghi kết quả lại cho tab Lịch sử của Mini App.
 *
 * Hành vi thực thi bám đúng lệnh slash đang sống trong bot:
 *  - CLEAN = channel.bulkDelete(n, true) với n trong 1..100 (đúng
 *    min/max của tuỳ chọn /clear).
 *  - NUKE = clone kênh (name/topic/parent/overwrites/position/
 *    rateLimit/nsfw — phần này nằm ở adapter phía bot vì cần object
 *    discord.js), trỏ lại cấu hình kênh bot đang dùng
 *    sang kênh mới, bỏ sticky của kênh cũ, đăng thông báo vào kênh
 *    mới rồi xoá kênh cũ (đúng thứ tự của /nuke).
 *
 * Thao tác PHÁ HUỶ: planModRequest bắt buộc cờ confirm === true —
 * thiếu xác nhận thì không có yêu cầu nào được tạo (fail-closed).
 */

export type ModRequestPlan =
  | { ok: true; kind: "CLEAN" | "NUKE"; channelId: string; amount: number | null }
  | { ok: false; error: string };

/** Validate thuần một yêu cầu dọn kênh từ Mini App. */
export function planModRequest(input: Record<string, unknown>): ModRequestPlan {
  if (input.confirm !== true) {
    return { ok: false, error: "Thao tác phá huỷ — cần xác nhận rõ ràng trước khi chạy." };
  }
  const kindRaw = String(input.kind || "").toLowerCase();
  if (kindRaw !== "clean" && kindRaw !== "nuke") {
    return { ok: false, error: "Lệnh không hợp lệ — chỉ có Clean hoặc Nuke." };
  }
  const channelId = String(input.channelId ?? "").replace(/\D/g, "");
  if (!/^\d{5,25}$/.test(channelId)) {
    return { ok: false, error: "ID kênh chưa đúng định dạng số Discord." };
  }
  if (kindRaw === "clean") {
    const amount = Math.floor(Number(input.amount) || 0);
    if (!Number.isFinite(amount) || amount < 1 || amount > 100) {
      return { ok: false, error: "Số tin nhắn cần xoá phải từ 1 đến 100 (như lệnh /clear)." };
    }
    return { ok: true, kind: "CLEAN", channelId, amount };
  }
  return { ok: true, kind: "NUKE", channelId, amount: null };
}

/** Ghi một yêu cầu đã qua plan vào hàng đợi cho bot. */
export async function createModRequest(
  plan: Extract<ModRequestPlan, { ok: true }>,
  by: { discordId: string; name?: string },
  channelName?: string,
) {
  return prisma.discordModRequest.create({
    data: {
      kind: plan.kind,
      channelId: plan.channelId,
      channelName: channelName ? channelName.slice(0, 120) : null,
      amount: plan.amount,
      requestedBy: by.discordId,
      requestedByName: by.name ? by.name.slice(0, 120) : null,
      source: "MINIAPP",
      status: "PENDING",
    },
  });
}

export async function listModRequests(limit = 50) {
  return prisma.discordModRequest.findMany({
    orderBy: { id: "desc" },
    take: Math.max(1, Math.min(100, Math.floor(limit) || 50)),
  });
}

/* ---------------- Phía bot: adapter + thực thi ---------------- */

/** Kênh chữ tối thiểu mà executor cần — bot bọc channel discord.js
 *  vào interface này; test dùng bản giả. */
export interface ModChannelHandle {
  id: string;
  name: string;
  /** Xoá hàng loạt n tin gần nhất; trả số tin đã xoá thật. */
  bulkDelete(count: number): Promise<number>;
  /** Nhân bản kênh sạch (đúng tuỳ chọn clone của /nuke ở phía bot). */
  cloneForNuke(reason: string): Promise<ModChannelHandle>;
  /** Đăng một tin nhắn chữ vào kênh này. */
  sendNotice(text: string): Promise<void>;
  /** Xoá chính kênh này. */
  deleteChannel(reason: string): Promise<void>;
}

export interface ModClientAdapter {
  fetchTextChannel(channelId: string): Promise<ModChannelHandle | null>;
}

/**
 * Sau nuke: trỏ cấu hình bot đang dùng sang kênh mới + bỏ sticky
 * kênh cũ — trích nguyên từ lõi /nuke (bot/index.ts): các khoá kênh
 * đơn (flash/orders/modlog/vouch/delivery/rank), sticky của kênh
 * cũ bị bỏ (kênh mới bắt đầu sạch).
 */
export async function repointNukeSettings(oldId: string, newId: string): Promise<void> {
  const s = await getSettings();
  const chKeys = [
    "discord_ch_flash", "discord_ch_orders", "discord_ch_modlog",
    "discord_ch_vouch", "discord_ch_delivery", "discord_ch_rank",
  ] as const;
  for (const k of chKeys) {
    if (s[k] === oldId) await setSetting(k, newId);
  }
  const stickies = parseStickies(s.discord_stickies);
  if (stickies[oldId]) {
    delete stickies[oldId];
    await setSetting("discord_stickies", JSON.stringify(stickies));
  }
}

/** Thực thi MỘT yêu cầu bằng adapter — tách khỏi vòng claim để
 *  test bằng client giả. Ném Error với thông điệp tiếng Việt khi
 *  không làm được (runDueModRequests ghi FAILED + thông điệp). */
export async function executeModRequest(
  req: { kind: string; channelId: string; amount: number | null; requestedByName: string | null; requestedBy: string },
  adapter: ModClientAdapter,
): Promise<{ result: string; newChannelId: string | null }> {
  const ch = await adapter.fetchTextChannel(req.channelId);
  if (!ch) throw new Error("Không tìm thấy kênh chữ này (kênh đã bị xoá hoặc bot không có quyền xem).");
  const who = req.requestedByName || req.requestedBy;
  if (req.kind === "CLEAN") {
    const n = Math.max(1, Math.min(100, Math.floor(req.amount || 0)));
    if (!n) throw new Error("Số tin nhắn cần xoá không hợp lệ.");
    const deleted = await ch.bulkDelete(n);
    return {
      result: `Đã xoá ${deleted} tin nhắn gần nhất trong kênh #${ch.name} (yêu cầu bởi ${who} qua Mini App).`,
      newChannelId: null,
    };
  }
  if (req.kind === "NUKE") {
    const reason = `Nuke bởi ${who} qua Mini App`;
    const clone = await ch.cloneForNuke(reason);
    await repointNukeSettings(ch.id, clone.id);
    await clone
      .sendNotice(`Kênh đã được làm mới — toàn bộ tin nhắn cũ đã bị xoá (nuke bởi ${who} qua Mini App).`)
      .catch(() => {});
    await ch.deleteChannel(reason);
    return {
      result: `Đã nuke kênh #${ch.name} — kênh mới #${clone.name} (${clone.id}), cấu hình bot đã trỏ sang kênh mới (yêu cầu bởi ${who} qua Mini App).`,
      newChannelId: clone.id,
    };
  }
  throw new Error(`Loại yêu cầu không hợp lệ: ${req.kind}`);
}

const STALE_RUNNING_MS = 10 * 60_000;

/** Nhận việc: PENDING lâu nhất → RUNNING bằng CAS updateMany
 *  (hai poller chạy trùng cũng chỉ một bên nhận được). RUNNING quá
 *  10 phút (bot chết giữa chừng) → FAILED để không kẹt mãi. */
export async function runDueModRequests(
  adapter: ModClientAdapter,
  deps?: { log?: (msg: string) => void; maxPerRun?: number },
): Promise<number> {
  const log = deps?.log ?? (() => {});
  const max = deps?.maxPerRun ?? 5;
  await prisma.discordModRequest.updateMany({
    where: { status: "RUNNING", createdAt: { lt: new Date(Date.now() - STALE_RUNNING_MS) } },
    data: { status: "FAILED", result: "Bot khởi động lại giữa chừng — yêu cầu không hoàn tất.", doneAt: new Date() },
  });
  let done = 0;
  for (let i = 0; i < max; i++) {
    const next = await prisma.discordModRequest.findFirst({
      where: { status: "PENDING" },
      orderBy: { id: "asc" },
    });
    if (!next) break;
    const claim = await prisma.discordModRequest.updateMany({
      where: { id: next.id, status: "PENDING" },
      data: { status: "RUNNING" },
    });
    if (claim.count === 0) continue;
    try {
      const out = await executeModRequest(next, adapter);
      await prisma.discordModRequest.update({
        where: { id: next.id },
        data: { status: "DONE", result: out.result, newChannelId: out.newChannelId, doneAt: new Date() },
      });
      log(`[mod-request] #${next.id} ${next.kind} kênh ${next.channelId} XONG: ${out.result}`);
    } catch (e: any) {
      const msg = String(e?.message || e || "Lỗi không rõ").slice(0, 500);
      await prisma.discordModRequest.update({
        where: { id: next.id },
        data: { status: "FAILED", result: msg, doneAt: new Date() },
      });
      log(`[mod-request] #${next.id} ${next.kind} kênh ${next.channelId} LỖI: ${msg}`);
    }
    done++;
  }
  return done;
}

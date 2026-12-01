// Bảng xếp hạng ĐĂNG KÊNH Discord — PHÍA BOT (Tín lệnh 2026-11-30
// 19:06 EST): ngoài BXH trong app /user, bot đăng BXH lên kênh
// 🥇┊bảng﹒xếp﹒hạng và CẬP NHẬT TẠI CHỖ.
// Luật tin duy nhất (như luật hoá đơn của Tín): đúng 1 tin BXH
// trong kênh — ID tin lưu bền ở Setting leaderboard_message_id;
// các lần sau SỬA đúng tin đó, chỉ khi tin bị xoá khỏi Discord
// (Unknown Message 10008) mới đăng 1 tin thay thế.
// Nhịp: poller 30 PHÚT — và chỉ sửa tin khi vân tay dữ liệu hiển
// thị THAY ĐỔI so với bản đã đăng (không sửa vô ích).
// Dữ liệu: CÙNG định nghĩa với getPuniLeaderboard phía web — tổng
// totalVnd các đơn PAID/DELIVERED/COMPLETED theo khách, RANK()
// theo tổng chi tiêu, top 10; bậc rank từ bản gương rank_tiers
// (web ghi gương của discord_rank_tiers vào Setting của bot).
import { EmbedBuilder, type Client, type TextChannel } from "discord.js";
import { requirePrisma, type DbClient } from "./db";
import {
  LEADERBOARD_CHANNEL_SETTING_KEY,
  LEADERBOARD_FINGERPRINT_SETTING_KEY,
  LEADERBOARD_MESSAGE_ID_SETTING_KEY,
  RANK_TIERS_SETTING_KEY,
  buildLeaderboardEmbedData,
  leaderboardFingerprint,
  parseRankTiers,
  rankTierForSpend,
  type LeaderboardEmbedData,
  type LeaderboardEntry,
} from "./leaderboard-core";
import { error as logError, log, warn } from "./logger";
import { getSetting, setSetting } from "./settings";

const SCOPE = "leaderboard";

/** Nhịp poller BXH: 30 phút. */
export const LEADERBOARD_POLL_MS = 30 * 60_000;

interface RawLeaderboardRow {
  rank: number;
  discordId: string;
  username: string;
  globalName: string | null;
  spentVnd: string;
}

/** Top 10 chi tiêu đã chốt từ DB — SQL gương của getPuniLeaderboard
 *  (web): gộp theo khách, RANK() trên tổng, hạng <= 10. */
export async function fetchLeaderboardEntries(db: DbClient): Promise<LeaderboardEntry[]> {
  const rows = await db.$queryRaw<RawLeaderboardRow[]>`
    WITH agg AS (
      SELECT o."userId" AS id, SUM(o."totalVnd") AS spent
      FROM "Order" o
      WHERE o.status::text IN ('PAID', 'DELIVERED', 'COMPLETED')
      GROUP BY o."userId"
    ), ranked AS (
      SELECT a.id, a.spent, RANK() OVER (ORDER BY a.spent DESC)::int AS rnk FROM agg a
    )
    SELECT r.rnk AS rank, r.id AS "discordId", u.username, u."globalName", r.spent::text AS "spentVnd"
    FROM ranked r JOIN "DiscordUser" u ON u.id = r.id
    WHERE r.rnk <= 10
    ORDER BY r.spent DESC, r.id ASC
    LIMIT 10
  `;
  const tiers = parseRankTiers(await getSetting(RANK_TIERS_SETTING_KEY).catch(() => null));
  return rows.map((r) => ({
    rank: r.rank,
    discordId: r.discordId,
    name: r.globalName || r.username,
    spentVnd: r.spentVnd,
    tierName: rankTierForSpend(tiers, Number(r.spentVnd) || 0)?.name ?? null,
  }));
}

export interface LeaderboardDeps {
  /** ID kênh BXH đã cấu hình; null/rỗng = chưa cấu hình. */
  getChannelId: () => Promise<string | null>;
  /** Top 10 hiện tại (đã kèm bậc rank). */
  fetchEntries: () => Promise<LeaderboardEntry[]>;
  getStored: (key: string) => Promise<string | null>;
  setStored: (key: string, value: string) => Promise<void>;
  /** Tin đã lưu còn tồn tại -> {id}; đã bị xoá -> null. */
  fetchMessage: (channelId: string, messageId: string) => Promise<{ id: string } | null>;
  editMessage: (channelId: string, messageId: string, data: LeaderboardEmbedData) => Promise<void>;
  sendMessage: (channelId: string, data: LeaderboardEmbedData) => Promise<{ id: string }>;
}

export type LeaderboardSyncResult = "unconfigured" | "posted" | "edited" | "unchanged";

/** Một vòng đồng bộ BXH: quyết định đăng mới / sửa / bỏ qua theo
 *  ID tin đã lưu + vân tay dữ liệu. Thuần quyết định — Discord/DB
 *  nằm sau deps để test được. */
export async function syncLeaderboardMessage(
  deps: LeaderboardDeps,
  now: Date = new Date(),
): Promise<LeaderboardSyncResult> {
  const channelId = (await deps.getChannelId())?.trim();
  if (!channelId) return "unconfigured";

  const entries = await deps.fetchEntries();
  const fingerprint = leaderboardFingerprint(entries);
  const storedMessageId = (await deps.getStored(LEADERBOARD_MESSAGE_ID_SETTING_KEY))?.trim() || null;
  const storedFingerprint = await deps.getStored(LEADERBOARD_FINGERPRINT_SETTING_KEY);

  if (storedMessageId) {
    const existing = await deps.fetchMessage(channelId, storedMessageId);
    if (existing) {
      if (storedFingerprint === fingerprint) return "unchanged";
      await deps.editMessage(channelId, storedMessageId, buildLeaderboardEmbedData(entries, now));
      await deps.setStored(LEADERBOARD_FINGERPRINT_SETTING_KEY, fingerprint);
      return "edited";
    }
    // Tin đã bị xoá khỏi Discord -> rơi xuống đăng 1 tin thay thế.
  }

  const sent = await deps.sendMessage(channelId, buildLeaderboardEmbedData(entries, now));
  await deps.setStored(LEADERBOARD_MESSAGE_ID_SETTING_KEY, sent.id);
  await deps.setStored(LEADERBOARD_FINGERPRINT_SETTING_KEY, fingerprint);
  return "posted";
}

/** Adapter discord.js thật cho deps ở trên. */
function discordDeps(client: Client): LeaderboardDeps {
  const fetchChannel = async (channelId: string): Promise<TextChannel> => {
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || channel.isDMBased()) {
      throw new Error(`Kênh BXH ${channelId} không hợp lệ hoặc bot không xem được`);
    }
    return channel as TextChannel;
  };
  const toEmbed = (data: LeaderboardEmbedData) =>
    new EmbedBuilder()
      .setTitle(data.title)
      .setDescription(data.description)
      .setColor(data.color)
      .setFooter({ text: data.footerText });
  return {
    getChannelId: async () => {
      try {
        return await getSetting(LEADERBOARD_CHANNEL_SETTING_KEY);
      } catch {
        return null;
      }
    },
    fetchEntries: async () => fetchLeaderboardEntries(requirePrisma()),
    getStored: async (key) => {
      try {
        return await getSetting(key);
      } catch {
        return null;
      }
    },
    setStored: async (key, value) => {
      await setSetting(key, value);
    },
    fetchMessage: async (channelId, messageId) => {
      const channel = await fetchChannel(channelId);
      try {
        const msg = await channel.messages.fetch(messageId);
        return { id: msg.id };
      } catch (e) {
        // 10008 Unknown Message = tin đã bị xoá -> đăng thay thế.
        if ((e as { code?: number })?.code === 10008) return null;
        throw e;
      }
    },
    editMessage: async (channelId, messageId, data) => {
      const channel = await fetchChannel(channelId);
      await channel.messages.edit(messageId, { embeds: [toEmbed(data)], allowedMentions: { parse: [] } });
    },
    sendMessage: async (channelId, data) => {
      const channel = await fetchChannel(channelId);
      const sent = await channel.send({ embeds: [toEmbed(data)], allowedMentions: { parse: [] } });
      return { id: sent.id };
    },
  };
}

let leaderboardBusy = false;

export async function runLeaderboardSync(client: Client): Promise<void> {
  if (leaderboardBusy) return;
  leaderboardBusy = true;
  try {
    const result = await syncLeaderboardMessage(discordDeps(client));
    if (result === "unconfigured") {
      warn(SCOPE, `Chưa cấu hình kênh BXH (Setting ${LEADERBOARD_CHANNEL_SETTING_KEY}) — bỏ qua vòng này`);
    } else if (result === "posted") {
      log(SCOPE, "Đã đăng tin BXH mới vào kênh BXH");
    } else if (result === "edited") {
      log(SCOPE, "Đã sửa tin BXH (dữ liệu top 10 thay đổi)");
    }
  } catch (e) {
    logError(SCOPE, "Đồng bộ BXH lỗi", e);
  } finally {
    leaderboardBusy = false;
  }
}

let leaderboardPollerStarted = false;

export function startLeaderboardPoller(client: Client): void {
  if (leaderboardPollerStarted) return;
  leaderboardPollerStarted = true;
  const tick = async () => {
    await runLeaderboardSync(client).catch((e) => logError(SCOPE, "Vòng đồng bộ BXH lỗi", e));
  };
  // Vòng đầu sau 20s để lần đăng/cập nhật đầu tiên diễn ra ngay sau deploy.
  setTimeout(() => void tick(), 20000);
  setInterval(() => void tick(), LEADERBOARD_POLL_MS);
  log(SCOPE, "Poller BXH đã chạy (đồng bộ kênh BXH mỗi 30 phút, chỉ sửa khi dữ liệu đổi)");
}

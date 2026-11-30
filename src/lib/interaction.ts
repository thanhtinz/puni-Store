// Tiện ích dùng chung cho tầng dispatch interaction của cả 2 bot:
//  - Trả lời an toàn (không bao giờ throw ra ngoài): lệnh chưa có
//    handler PHẢI nhận được một câu trả lời thân thiện thay vì im
//    lặng — im lặng quá 3 giây khiến Discord hiện "Ứng dụng không
//    phản hồi" và người dùng tưởng bot chết (bài học 2026-11-30:
//    bộ lệnh guild cũ còn sót khiến hàng loạt lệnh rơi vào im lặng).
//  - Gắn log chẩn đoán gateway/client: mất kết nối, nối lại, lỗi
//    shard phải hiện trong journal, không được câm như trước.
import { Client, Events, type RepliableInteraction } from "discord.js";
import { error, log, warn } from "./logger";

/** Trả lời ephemeral an toàn: đã reply/defer thì followUp/editReply,
 *  chưa thì reply. Mọi lỗi (interaction hết hạn...) đều nuốt + log. */
export async function replyEphemeralSafe(
  interaction: RepliableInteraction,
  content: string,
  scope: string,
): Promise<void> {
  try {
    if (interaction.deferred) {
      await interaction.editReply({ content });
    } else if (interaction.replied) {
      await interaction.followUp({ content, ephemeral: true });
    } else {
      await interaction.reply({ content, ephemeral: true });
    }
  } catch (err) {
    warn(scope, `Không trả lời được interaction (${err instanceof Error ? err.message : String(err)})`);
  }
}

/** Lệnh đã đăng ký nhưng CHƯA có handler (cơ chế đang dựng lại):
 *  nói rõ với người dùng thay vì để Discord báo không phản hồi. */
export async function replyCommandNotReady(
  interaction: RepliableInteraction,
  scope: string,
  availableText: string,
): Promise<void> {
  await replyEphemeralSafe(
    interaction,
    `⏳ Lệnh này đang được dựng lại trong hệ thống bot mới nên tạm thời chưa dùng được. ${availableText}`,
    scope,
  );
}

/** Gắn log cho các sự kiện sống/chết của kết nối Discord để journal
 *  luôn có dấu vết khi gateway rớt hoặc nối lại. */
export function attachClientDiagnostics(client: Client, scope: string): void {
  client.on(Events.Error, (err) => error(scope, "Discord client error", err));
  client.on(Events.Warn, (msg) => warn(scope, `Discord client: ${msg}`));
  client.on(Events.ShardError, (err, shardId) => error(scope, `Gateway shard ${shardId} lỗi`, err));
  client.on(Events.ShardDisconnect, (event, shardId) =>
    warn(scope, `Gateway shard ${shardId} mất kết nối (code ${event.code})`),
  );
  client.on(Events.ShardReconnecting, (shardId) => log(scope, `Gateway shard ${shardId} đang kết nối lại...`));
  client.on(Events.ShardResume, (shardId, replayed) =>
    log(scope, `Gateway shard ${shardId} đã nối lại (phát lại ${replayed} sự kiện)`),
  );
}

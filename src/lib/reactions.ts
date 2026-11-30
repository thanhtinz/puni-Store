// Mặt Discord của HỆ LỆNH TƯƠNG TÁC GIF (port từ bot cũ
// bot/index.ts + src/lib/discord-reactions.ts, đợt đưa qua
// 2026-11-30): 69 reaction GIF qua API OtakuGIFs, HAI cửa vào dùng
// CHUNG một lõi ở reactions-core.ts:
//  - PREFIX trong tin nhắn thường: "p<reaction> [@user]" (mặc định
//    prefix "p"; không khớp mẫu / đang cooldown -> IM LẶNG tuyệt
//    đối, không spam lỗi vào kênh — đúng hành vi bản cũ).
//  - Slash gộp /reaction (reaction lạ -> báo ephemeral; đang
//    cooldown -> báo ephemeral số giây còn lại).
// Cooldown 4 giây/người dùng dùng chung cả hai cửa (lib giữ dấu).
// Prefix đọc từ Setting "discord_reaction_prefix" (đúng khoá bản
// cũ); trống/hỏng -> lùi về Setting "giveaway_prefix" (bản cũ dùng
// CHUNG một prefix cho giveaway + reaction), vẫn trống -> "p".
import {
  EmbedBuilder,
  SlashCommandBuilder,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type Message,
  type SlashCommandOptionsOnlyBuilder,
} from "discord.js";
import { error as logError } from "./logger";
import { getSetting } from "./settings";
import {
  BOT_SHORT_NAME,
  REACTIONS,
  REACTION_NAMES,
  fetchReactionGif,
  markReactionUsed,
  normalizeReactionPrefix,
  parseReactionCommand,
  reactionCooldownRemaining,
  reactionKind,
  reactionText,
} from "./reactions-core";

const SCOPE = "reaction";

/** Màu embed GIF — đúng BRAND 0x3866cc của bot cũ. */
const REACTION_COLOR = 0x3866cc;

export function buildReactionCommand(): SlashCommandOptionsOnlyBuilder {
  return new SlashCommandBuilder()
    .setName("reaction")
    .setDescription("Gửi GIF tương tác (kiss, hug, slap…) tới một thành viên")
    .addStringOption((o) =>
      o
        .setName("reaction")
        .setDescription("Loại tương tác (gõ để tìm: kiss, hug, pat, slap…)")
        .setRequired(true)
        .setAutocomplete(true),
    )
    .addUserOption((o) =>
      o.setName("user").setDescription("Người nhận (bỏ trống = làm một mình)").setRequired(false),
    );
}

/** Prefix hiện hành của hệ reaction (xem đầu file). */
export async function getReactionPrefix(): Promise<string> {
  const raw = await getSetting("discord_reaction_prefix").catch(() => null);
  if (raw && raw.trim()) return normalizeReactionPrefix(raw);
  const shared = await getSetting("giveaway_prefix").catch(() => null);
  return normalizeReactionPrefix(shared);
}

/** Dựng payload (câu chữ + embed GIF) cho một lần tương tác. API
 *  GIF lỗi -> vẫn gửi câu chữ kèm ghi chú ngắn, không crash. */
async function buildReactionPayload(
  client: Client,
  reaction: string,
  senderId: string,
  targetId: string | null,
): Promise<{ content: string; embeds?: EmbedBuilder[] }> {
  const kind = reactionKind(senderId, targetId, client.user?.id ?? null);
  const text = reactionText(reaction, kind, {
    sender: `<@${senderId}>`,
    target: targetId ? `<@${targetId}>` : undefined,
    // Tên bot TỰ XƯNG trong câu trả lời chỉ là "Puni" (lệnh Tín
    // 2026-11-28 18:48) — KHÔNG dùng username đầy đủ "Puni bán hàng".
    botName: BOT_SHORT_NAME,
  });
  const gif = await fetchReactionGif(reaction);
  if (!gif) return { content: `${text}\n(API GIF đang bận, chưa tải được ảnh — thử lại sau nhé 😅)` };
  // KHÔNG footer ghi nguồn GIF (lệnh Tín 2026-11-30: bỏ hẳn
  // footer "GIF · OtakuGIFs" khỏi embed reaction).
  const embed = new EmbedBuilder().setColor(REACTION_COLOR).setImage(gif);
  return { content: text, embeds: [embed] };
}

/** Cửa PREFIX: tin nhắn "p<reaction> [@user]". Trả true khi đã gửi
 *  (tiêu thụ tin, pipeline dừng); không khớp mẫu / đang cooldown ->
 *  false + im lặng tuyệt đối (đúng bản cũ). */
export async function handleReactionPrefixMessage(message: Message): Promise<boolean> {
  try {
    if (!message.inGuild() || message.author.bot) return false;
    const content = String(message.content || "");
    if (!content.trim()) return false;
    const prefix = await getReactionPrefix();
    const parsed = parseReactionCommand(content, prefix);
    if (!parsed) return false;
    if (reactionCooldownRemaining(message.author.id) > 0) return false;
    markReactionUsed(message.author.id);
    const payload = await buildReactionPayload(message.client, parsed.reaction, message.author.id, parsed.targetId);
    await message.channel.send(payload).catch(() => {});
    return true;
  } catch (err) {
    logError(SCOPE, "Prefix reaction lỗi", err);
    return false;
  }
}

/** Autocomplete của /reaction: lọc tên reaction theo chữ đã gõ
 *  (tối đa 25 gợi ý — đúng bản cũ). */
export async function handleReactionAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
  const q = (interaction.options.getString("reaction") || "").toLowerCase();
  const list = REACTION_NAMES.filter((n) => n.includes(q)).slice(0, 25);
  await interaction.respond(list.map((n) => ({ name: n, value: n }))).catch(() => {});
}

/** Cửa SLASH /reaction: cùng lõi với prefix; reaction lạ -> báo
 *  ephemeral; đang cooldown -> báo ephemeral số giây còn lại. */
export async function handleReactionSlash(interaction: ChatInputCommandInteraction): Promise<void> {
  const reaction = String(interaction.options.getString("reaction", true)).toLowerCase().trim();
  if (!REACTIONS[reaction]) {
    await interaction.reply({
      content: `Không có tương tác "${reaction}". Gõ vài chữ trong ô reaction để chọn từ danh sách gợi ý nhé.`,
      ephemeral: true,
    });
    return;
  }
  const remain = reactionCooldownRemaining(interaction.user.id);
  if (remain > 0) {
    await interaction.reply({
      content: `Chậm lại chút — chờ ${Math.ceil(remain / 1000)} giây nữa mới dùng tiếp được nhé 😅`,
      ephemeral: true,
    });
    return;
  }
  markReactionUsed(interaction.user.id);
  const target = interaction.options.getUser("user");
  await interaction.deferReply();
  const payload = await buildReactionPayload(interaction.client, reaction, interaction.user.id, target?.id ?? null);
  await interaction.editReply(payload);
}

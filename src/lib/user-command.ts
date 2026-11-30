// Lệnh /user — mở Mini App NGƯỜI DÙNG (Discord Activity) trên chính
// app bot bán hàng (Tín lệnh 2026-11-30: hồ sơ, đơn hàng của mình,
// bảng xếp hạng...; khung tab mở rộng được về sau).
//  - Lệnh HIỆN cho mọi thành viên (không default_member_permissions
//    như /admin) — khách nào cũng bấm được.
//  - Handler nhờ cầu nối web ghi launch intent đích "user" (hạn 120
//    giây): web KHÔNG kiểm allowlist admin, chỉ giữ công tắc Mini App
//    (tắt = không mở, fail-closed như /admin). Dữ liệu mặt khách
//    được bảo vệ ở tầng API web (phiên Activity + khoá theo Discord
//    ID của phiên), không dựa vào intent này.
//  - Đạt mới trả LAUNCH_ACTIVITY qua interaction.launchActivity().
// Mọi lỗi đều trả lời ẩn thân thiện, không làm sập handler của bot.
import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import { error } from "./logger";
import { requestUserLaunch } from "./web-bridge";

export function buildUserCommand(): SlashCommandBuilder {
  return new SlashCommandBuilder()
    .setName("user")
    .setDescription("Mở Mini App Puni Store: hồ sơ, đơn hàng của bạn, bảng xếp hạng");
}

export async function handleUserCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const verdict = await requestUserLaunch(interaction.user.id);
  if (verdict === "disabled") {
    await interaction
      .reply({ content: "Mini App đang tắt — quay lại sau nhé.", ephemeral: true })
      .catch(() => {});
    return;
  }
  if (verdict === "unavailable") {
    await interaction
      .reply({ content: "Chưa kết nối được máy chủ lúc này — thử lại sau ít phút nhé.", ephemeral: true })
      .catch(() => {});
    return;
  }
  try {
    await interaction.launchActivity();
  } catch (e) {
    error("bot", "launchActivity (/user) thất bại", e);
    await interaction
      .reply({ content: "Chưa mở được Mini App lúc này — thử lại sau ít phút nhé.", ephemeral: true })
      .catch(() => {});
  }
}

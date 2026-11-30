// Lệnh /admin — mở Mini App quản trị (Discord Activity) trên chính app
// bot bán hàng, dựng lại đúng cơ chế bản cũ:
//  - Đăng ký ẩn bằng default_member_permissions "0" (chỉ người có quyền
//    quản trị server mới thấy lệnh — tầng 1).
//  - Handler kiểm lại qua cầu nối web (tầng 2): allowlist admin dùng
//    chung dashboard + công tắc Mini App + ghi launch intent đích
//    "admin" (hạn 120 giây) — web làm bằng lib discord-activity gốc.
//  - Đạt mới trả LAUNCH_ACTIVITY qua interaction.launchActivity().
// Mọi lỗi đều trả lời ẩn thân thiện, không làm sập handler của bot.
import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import { error } from "./logger";
import { requestAdminLaunch } from "./web-bridge";

export function buildAdminCommand(): SlashCommandBuilder {
  return new SlashCommandBuilder()
    .setName("admin")
    .setDescription("Mở Mini App quản trị Puni Store (chỉ admin)")
    // "0" = ẩn khỏi mọi thành viên thường, đúng cách bản cũ đăng ký
    // (statsetup/statconfig cũng dùng "0"); handler kiểm allowlist lại.
    .setDefaultMemberPermissions(0);
}

export async function handleAdminCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  const verdict = await requestAdminLaunch(interaction.user.id);
  if (verdict === "not_admin") {
    await interaction
      .reply({ content: "Bạn không có quyền quản trị — lệnh này chỉ dành cho admin của shop.", ephemeral: true })
      .catch(() => {});
    return;
  }
  if (verdict === "disabled") {
    await interaction
      .reply({ content: "Mini App quản trị đang tắt — bật lại ở Dashboard → Vận hành bot (mục Mini App) nhé.", ephemeral: true })
      .catch(() => {});
    return;
  }
  if (verdict === "unavailable") {
    await interaction
      .reply({ content: "Chưa kết nối được máy chủ quản trị lúc này — thử lại sau ít phút nhé.", ephemeral: true })
      .catch(() => {});
    return;
  }
  try {
    await interaction.launchActivity();
  } catch (e) {
    error("bot", "launchActivity thất bại", e);
    await interaction
      .reply({ content: "Chưa mở được Mini App quản trị lúc này — thử lại sau ít phút nhé.", ephemeral: true })
      .catch(() => {});
  }
}

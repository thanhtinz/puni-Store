import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";

export function buildPingCommand(name = "ping", description = "Kiểm tra bot còn sống"): SlashCommandBuilder {
  return new SlashCommandBuilder().setName(name).setDescription(description);
}

export function buildPingReply(startedAtMs: number, wsPingMs: number, nowMs = Date.now()): string {
  const roundtrip = Math.max(0, nowMs - startedAtMs);
  const ws = Number.isFinite(wsPingMs) && wsPingMs >= 0 ? Math.round(wsPingMs) : -1;
  return ws >= 0
    ? `🏓 Pong! Độ trễ: ${roundtrip}ms (WebSocket: ${ws}ms)`
    : `🏓 Pong! Độ trễ: ${roundtrip}ms`;
}

export async function handlePing(interaction: ChatInputCommandInteraction): Promise<void> {
  const started = Date.now();
  await interaction.reply({ content: "🏓 Đang đo...", ephemeral: true });
  const text = buildPingReply(started, interaction.client.ws.ping);
  await interaction.editReply({ content: text });
}

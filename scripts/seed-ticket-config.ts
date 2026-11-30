// Nạp cấu hình ticket bản đơn giản vào bảng Setting của DB puni_store.
// Giá trị do Tín gửi trực tiếp (2026-11-29) — KHÔNG có trang cấu hình:
//   guild Puni Store 1505404647924564091 · kênh panel 🎫┊ticket
//   1505410533938172054 · danh mục "Khu hỗ trợ" 1576508013295042621 ·
//   role Nhân viên 1505406310311657624 (ping + staff) · role Quản lý
//   1505406211636592780 (staff) · panel đang sống message 1576626024681054299.
// Chạy: npx tsx scripts/seed-ticket-config.ts
import { disconnectPrisma } from "../src/lib/db";
import { setSetting } from "../src/lib/settings";
import { serializeTicketConfig, ticketConfigKey, type TicketGuildConfig } from "../src/lib/ticket-core";

const CONFIG: TicketGuildConfig = {
  guildId: "1505404647924564091",
  panelChannelId: "1505410533938172054",
  parentCategoryId: "1576508013295042621",
  staffRoleIds: ["1505406310311657624", "1505406211636592780"],
  pingRoleId: "1505406310311657624",
  panelMessageId: "1576626024681054299",
};

async function main(): Promise<void> {
  await setSetting(ticketConfigKey(CONFIG.guildId), serializeTicketConfig(CONFIG));
  console.log(`Đã nạp cấu hình ticket cho guild ${CONFIG.guildId}`);
  await disconnectPrisma();
}

void main();

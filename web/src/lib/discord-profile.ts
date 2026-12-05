/**
 * Embed HỒ SƠ THÀNH VIÊN cho lệnh /profile của bot Discord.
 *
 * Trước đây /profile trả về ẢNH THẺ render (lib/member-card ghép dữ
 * liệu lên khuôn ảnh) — lệnh Tín 2026-11-28: bỏ ảnh thẻ, bề mặt bot
 * nào đang trả lời ảnh thì đổi sang embed/chữ. Mọi thông tin ảnh thẻ
 * từng mang đều có mặt trong các field của embed này: tên hiển thị
 * (title) + avatar (thumbnail), số thành viên, tháng/năm tham gia,
 * tổng chi tiêu, số đơn, thanh tiến độ + dòng mốc
 * rank tiếp theo / rank cao nhất. Renderer thẻ (lib/member-card) vẫn
 * giữ nguyên trong repo — chỉ không còn bề mặt bot nào gọi nữa.
 *
 * Hàm thuần (không I/O) để test trực tiếp; bot/index.ts chỉ việc bọc
 * dữ liệu này vào EmbedBuilder. (Dòng trạng thái Pass đã bỏ cùng hệ
 * thống Pass — Tín lệnh gỡ 2026-11-28.)
 */
export interface DiscordProfileEmbedInput {
  displayName: string;
  /** Số thành viên đã đệm 0, vd "0237" — trên thẻ in dạng "No.0237". */
  memberNo: string;
  /** Tháng/năm tham gia, vd "03/2025" — trên thẻ in "Khách từ 03/2025". */
  memberSince: string;
  /** Tổng chi tiêu đã định dạng sẵn (lib/discord-money). */
  spendText: string;
  /** Số đơn đã định dạng, vd "41". */
  ordersText: string;
  /** Tiến độ tới rank tiếp theo 0..1 (1 = rank cao nhất / đầy thanh). */
  progressPct: number;
  /** Số tiền còn thiếu tới rank tiếp theo đã định dạng; null khi không có rank tiếp theo. */
  remainText: string | null;
  /** Tên rank tiếp theo; null khi không còn rank nào phía trên. */
  nextRankName: string | null;
  /** Đang ở rank cao nhất (có rank, không còn rank trên). */
  maxRank: boolean;
  /** URL avatar của khách làm thumbnail embed; null = không thumbnail. */
  avatarUrl: string | null;
}

export interface DiscordProfileField {
  name: string;
  value: string;
  inline: boolean;
}

export interface DiscordProfileEmbedData {
  title: string;
  thumbnail: string | null;
  fields: DiscordProfileField[];
}

/** Thanh tiến độ dạng chữ (10 ô) thay cho thanh vẽ trên ảnh thẻ. */
export function profileProgressBar(pct: number, cells = 10): string {
  const p = Number.isFinite(pct) ? Math.max(0, Math.min(1, pct)) : 0;
  const filled = Math.round(p * cells);
  return "▰".repeat(filled) + "▱".repeat(cells - filled);
}

export function buildDiscordProfileEmbed(input: DiscordProfileEmbedInput): DiscordProfileEmbedData {
  const fields: DiscordProfileField[] = [
    { name: "Số thành viên", value: `No.${input.memberNo}`, inline: true },
    { name: "Khách từ", value: input.memberSince, inline: true },
    { name: "Tổng chi tiêu", value: input.spendText, inline: true },
    { name: "Số đơn", value: input.ordersText, inline: true },
  ];
  const pct = Number.isFinite(input.progressPct) ? Math.max(0, Math.min(1, input.progressPct)) : 0;
  if (input.nextRankName && input.remainText) {
    fields.push({
      name: "Mốc tiếp theo",
      value: `${profileProgressBar(pct)} ${Math.round(pct * 100)}%\nCòn **${input.remainText}** nữa lên **${input.nextRankName}**`,
      inline: false,
    });
  } else if (input.maxRank) {
    fields.push({
      name: "Mốc tiếp theo",
      value: `${profileProgressBar(1)} 100%\nĐã đạt rank cao nhất`,
      inline: false,
    });
  }
  return { title: input.displayName, thumbnail: input.avatarUrl, fields };
}

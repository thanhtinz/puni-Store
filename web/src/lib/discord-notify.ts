import { prisma } from "@/lib/db";
import { formatVnd } from "@/lib/discord-money";

/**
 * THÔNG BÁO THANH TOÁN CỔNG DISCORD LÊN KÊNH DISCORD (lệnh Tín
 * 2026-11-20 khi tách cổng): mỗi lần cổng Discord chốt một khoản tiền
 * thật (nạp ví khớp lệnh / phiên mua được thanh toán), web đăng một
 * tin vào kênh Discord cấu hình ở Admin → Discord Bot → Cổng thanh
 * toán Discord (discord_pay_notify_channel; trống thì dùng kênh đơn
 * hàng discord_ch_orders).
 *
 * Đăng bằng REST API của Discord với token bot (web không chạy
 * discord.js). Đây là kênh VẬN HÀNH nội bộ nên nội dung trung tính,
 * không nêu tên nhà cung cấp/thương hiệu nguồn (đúng luật bề mặt).
 * Mọi lỗi (chưa cấu hình, Discord sập...) đều nuốt lặng: thông báo
 * không bao giờ được làm hỏng đường chốt tiền.
 */

export function discordNotifyChannelOf(settings: Record<string, string>): string {
  return (settings.discord_pay_notify_channel || "").trim() || (settings.discord_ch_orders || "").trim();
}

export function discordPaymentNoticeText(args: {
  kind: "deposit" | "purchase";
  mention: string; // "<@discordId>" hoặc "Khách #<userId>" khi không có Discord ID
  amountVnd: number;
  code: string;
}): string {
  const amount = formatVnd(args.amountVnd);
  return args.kind === "deposit"
    ? `**Nạp tiền thành công** — ${args.mention} vừa nạp ${amount} vào ví (mã ${args.code}). Số dư đã được cộng tự động.`
    : `**Đơn hàng đã thanh toán** — ${args.mention} vừa thanh toán ${amount} cho đơn ${args.code}. Hệ thống đang giao hàng tự động.`;
}

export async function notifyDiscordPayment(args: {
  kind: "deposit" | "purchase";
  userId: number;
  amountVnd: number;
  code: string;
  settings: Record<string, string>;
}): Promise<void> {
  try {
    const token = (args.settings.discord_bot_token || "").trim();
    const channel = discordNotifyChannelOf(args.settings);
    if (!token || !channel) return;
    const user = await prisma.user.findUnique({ where: { id: args.userId }, select: { username: true } }).catch(() => null);
    const dcId = user?.username?.startsWith("dc_") ? user.username.slice(3) : "";
    const mention = dcId ? `<@${dcId}>` : `Khách #${args.userId}`;
    const content = discordPaymentNoticeText({ kind: args.kind, mention, amountVnd: args.amountVnd, code: args.code });
    const res = await fetch(`https://discord.com/api/v10/channels/${channel}/messages`, {
      method: "POST",
      headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ content, allowed_mentions: { parse: dcId ? ["users"] : [] } }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error("[discord-notify] HTTP", res.status, args.code);
  } catch (e: any) {
    console.error("[discord-notify]", args.code, String(e?.message || e));
  }
}

import { prisma } from "./db";
import { hashPassword } from "./password";
import { randomKey } from "./format";

/**
 * Ánh xạ khách Discord -> tài khoản web (dùng cho bot: đánh giá, đơn
 * hàng). Đăng nhập web bằng Discord KHÔNG còn đi qua bot nữa (lệnh
 * Tín 2026-11-20: bỏ hình thức gõ mã /login trong bot, chuyển sang
 * OAuth bằng ứng dụng Discord riêng — xem lib/social-login.ts). File
 * này chỉ còn giữ phần ánh xạ tài khoản:
 * liên kết tường minh User.discordId (OAuth ghi vào) trước, sau đó
 * tới tài khoản bóng dc_<id> của chính khách Discord đó.
 */

/** Tài khoản web gắn với một Discord ID: liên kết tường minh trước, sau đó tới tài khoản bóng dc_<id>. */
export async function resolveDiscordWebUser(discordId: string) {
  const linked = await prisma.user.findUnique({ where: { discordId } });
  if (linked) return linked;
  return prisma.user.findUnique({ where: { username: `dc_${discordId}` } });
}

/** Tài khoản bóng dc_<id> của chính Discord đó — tạo mới nếu chưa có. */
export async function getOrCreateShadowUser(discordId: string, discordName?: string) {
  const username = `dc_${discordId}`.slice(0, 50);
  const found = await prisma.user.findUnique({ where: { username } });
  if (found) return { user: found, created: false };
  const user = await prisma.user.create({
    data: {
      username,
      email: `dc${discordId}@discord.bntshop.local`,
      fullName: discordName || username,
      passwordHash: await hashPassword(randomKey(24)),
      apiKey: randomKey(32),
      depositCode: randomKey(6).toUpperCase(),
      refCode: randomKey(8).toUpperCase(),
      emailVerified: true,
    },
  });
  return { user, created: true };
}

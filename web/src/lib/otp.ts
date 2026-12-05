import crypto from "crypto";
import { prisma } from "./db";

/** Hạ tầng MÃ XÁC NHẬN 6 SỐ dùng chung (đợt auth 2026-11-15): mã chỉ lưu
 *  HASH sha256 trong DB (cột token sẵn có của từng luồng), hạn ngắn, và
 *  số lần nhập sai được đếm bằng bảng LoginThrottle sẵn có — sai quá
 *  ngưỡng thì khoá tạm + mã bị huỷ, buộc phải xin mã mới. Hai phạm vi:
 *  "emailotp" (xác thực email khi đăng ký) và "pwotp" (quên mật khẩu). */

export function newSixDigitCode(): string {
  return String(crypto.randomInt(0, 1000000)).padStart(6, "0");
}

export function sha256Hex(v: string): string {
  return crypto.createHash("sha256").update(v).digest("hex");
}

/** So sánh hai hash hex theo thời gian hằng số (độ dài lệch -> false ngay). */
export function hashEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

const key = (scope: string, id: number) => `${scope}|${id}`;

/** Số giây còn bị khoá nhập mã (0 = không khoá). */
export async function otpLockedSeconds(scope: string, id: number): Promise<number> {
  const row = await prisma.loginThrottle.findUnique({ where: { key: key(scope, id) } }).catch(() => null);
  if (row?.lockedUntil && row.lockedUntil.getTime() > Date.now()) {
    return Math.ceil((row.lockedUntil.getTime() - Date.now()) / 1000);
  }
  return 0;
}

/** Ghi một lần nhập sai. Trả true khi lần sai này chạm ngưỡng và khoá
 *  vừa được áp (nơi gọi phải huỷ mã hiện tại khi true). */
export async function otpRecordFail(scope: string, id: number, maxFails: number, lockMinutes: number): Promise<boolean> {
  const k = key(scope, id);
  const row = await prisma.loginThrottle.upsert({
    where: { key: k },
    create: { key: k, fails: 1 },
    update: { fails: { increment: 1 } },
  });
  if (row.fails >= maxFails) {
    await prisma.loginThrottle.update({
      where: { key: k },
      data: { fails: 0, lockedUntil: new Date(Date.now() + lockMinutes * 60 * 1000) },
    });
    return true;
  }
  return false;
}

/** Xoá bộ đếm (mã mới được phát hành hoặc mã đã dùng thành công). */
export async function otpClear(scope: string, id: number): Promise<void> {
  await prisma.loginThrottle.deleteMany({ where: { key: key(scope, id) } }).catch(() => {});
}

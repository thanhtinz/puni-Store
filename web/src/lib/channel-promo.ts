import { prisma } from "./db";
import type { PromoChannel } from "./promo";

/**
 * QUẢN LÝ MÃ GIẢM GIÁ THEO KÊNH ngay trên bot (luật tách kênh Tín
 * 2026-11-20): mã DISCORD do mod Discord tạo/sửa/xoá bằng lệnh bot,
 * mã TELEGRAM do admin Telegram tạo/sửa/xoá bằng lệnh bot; mã WEB do
 * admin web quản (trang admin hiện tại, không qua file này). Mã ở
 * bảng DiscountCode chung nhưng gắn channel; `code` là duy nhất toàn
 * hệ thống nên một mã không thể tồn tại ở hai kho.
 */

export interface ChannelCodeInput {
  code: string;
  type: "PERCENT" | "FIXED";
  /** PERCENT: 1..100 (%); FIXED: số cent > 0. */
  value: number;
  minOrder?: number;
  maxDiscount?: number;
  usageLimit?: number;
  /** Hạn dùng: số ngày kể từ bây giờ; 0/không đặt = không hết hạn. */
  days?: number;
  isPublic?: boolean;
  /** Phạm vi họ sản phẩm (ALL | PREMIUM | BOOST | DECOR) — mặc
   *  định PREMIUM như trước; DECOR cho mã áp đơn Trang trí
   *  (mở rộng 2026-12-04). */
  scope?: string;
}

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

function validate(input: ChannelCodeInput): void {
  if (!input.code || input.code.length > 40) throw new Error("Mã phải có từ 1 đến 40 ký tự.");
  if (!/^[A-Z0-9][A-Z0-9_-]*$/.test(input.code)) throw new Error("Mã chỉ gồm chữ, số, dấu - và _.");
  if (input.type === "PERCENT") {
    if (!Number.isFinite(input.value) || input.value < 1 || input.value > 100) throw new Error("Giảm theo % phải từ 1 đến 100.");
  } else if (!Number.isFinite(input.value) || input.value < 1) {
    throw new Error("Số tiền giảm phải lớn hơn 0.");
  }
  for (const [label, v] of [["Đơn tối thiểu", input.minOrder], ["Trần giảm", input.maxDiscount], ["Giới hạn lượt dùng", input.usageLimit]] as const) {
    if (v != null && (!Number.isFinite(v) || v < 0)) throw new Error(`${label} không hợp lệ.`);
  }
  if (input.days != null && (!Number.isFinite(input.days) || input.days < 0 || input.days > 3650)) throw new Error("Số ngày hiệu lực không hợp lệ.");
}

export async function createChannelCode(channel: PromoChannel, input: ChannelCodeInput) {
  const code = normalizeCode(input.code);
  validate({ ...input, code });
  const exists = await prisma.discountCode.findUnique({ where: { code } });
  if (exists) throw new Error(`Mã "${code}" đã tồn tại (ở kho ${exists.channel}) — chọn mã khác.`);
  return prisma.discountCode.create({
    data: {
      code,
      channel,
      type: input.type,
      value: Math.floor(input.value),
      minOrder: Math.max(0, Math.floor(input.minOrder || 0)),
      maxDiscount: Math.max(0, Math.floor(input.maxDiscount || 0)),
      usageLimit: Math.max(0, Math.floor(input.usageLimit || 0)),
      scope: ["ALL", "PREMIUM", "BOOST", "DECOR"].includes(String(input.scope || "").toUpperCase()) ? String(input.scope).toUpperCase() : "PREMIUM",
      startsAt: null,
      endsAt: input.days ? new Date(Date.now() + input.days * 86400000) : null,
      active: true,
      isPublic: input.isPublic !== false,
    },
  });
}

export interface ChannelCodePatch {
  value?: number;
  minOrder?: number;
  maxDiscount?: number;
  usageLimit?: number;
  days?: number;
  active?: boolean;
  isPublic?: boolean;
  scope?: string;
}

export async function updateChannelCode(channel: PromoChannel, rawCode: string, patch: ChannelCodePatch) {
  const code = normalizeCode(rawCode);
  const row = await prisma.discountCode.findUnique({ where: { code } });
  if (!row || row.channel !== channel) throw new Error(`Mã "${code}" không thuộc kho ${channel}.`);
  validate({
    code,
    type: row.type as "PERCENT" | "FIXED",
    value: patch.value ?? row.value,
    minOrder: patch.minOrder ?? row.minOrder,
    maxDiscount: patch.maxDiscount ?? row.maxDiscount,
    usageLimit: patch.usageLimit ?? row.usageLimit,
    days: patch.days,
  });
  const data: Record<string, unknown> = {};
  if (patch.value != null) data.value = Math.floor(patch.value);
  if (patch.minOrder != null) data.minOrder = Math.max(0, Math.floor(patch.minOrder));
  if (patch.maxDiscount != null) data.maxDiscount = Math.max(0, Math.floor(patch.maxDiscount));
  if (patch.usageLimit != null) data.usageLimit = Math.max(0, Math.floor(patch.usageLimit));
  if (patch.days != null) data.endsAt = patch.days > 0 ? new Date(Date.now() + patch.days * 86400000) : null;
  if (patch.active != null) data.active = patch.active;
  if (patch.isPublic != null) data.isPublic = patch.isPublic;
  if (patch.scope != null && ["ALL", "PREMIUM", "BOOST", "DECOR"].includes(String(patch.scope).toUpperCase())) data.scope = String(patch.scope).toUpperCase();
  return prisma.discountCode.update({ where: { id: row.id }, data });
}

export async function deleteChannelCode(channel: PromoChannel, rawCode: string) {
  const code = normalizeCode(rawCode);
  const row = await prisma.discountCode.findUnique({ where: { code } });
  if (!row || row.channel !== channel) throw new Error(`Mã "${code}" không thuộc kho ${channel}.`);
  await prisma.discountCode.delete({ where: { id: row.id } });
  return row;
}

export async function listChannelCodes(channel: PromoChannel) {
  return prisma.discountCode.findMany({
    where: { channel },
    orderBy: [{ active: "desc" }, { id: "desc" }],
    take: 50,
  });
}

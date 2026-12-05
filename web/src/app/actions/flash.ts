"use server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdmin, getCurrentUser } from "@/lib/auth";

function back(path: string, key: "msg" | "err", text: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(text)}`);
}
function str(fd: FormData, k: string) { return String(fd.get(k) || "").trim(); }
function int(fd: FormData, k: string) { return parseInt(str(fd, k)) || 0; }

function parseSale(fd: FormData) {
  const name = str(fd, "name");
  // Lưu đúng % admin đặt (1–100); trần hiệu lực khi tính tiền là setting flash_max_percent (áp ở getActiveFlashSale).
  const percent = Math.min(100, Math.max(1, int(fd, "percent")));
  const startsAt = new Date(str(fd, "startsAt"));
  const endsAt = new Date(str(fd, "endsAt"));
  // Phạm vi: ALL (mọi sản phẩm) | PREMIUM — phạm vi SMM đã gỡ (đợt 2026-11-12),
  // giá trị lạ rơi về ALL. Cột serviceIds giữ null (bảng FlashSale để inert).
  const rawScope = str(fd, "applyScope").toUpperCase();
  const scope = rawScope === "PREMIUM" ? "PREMIUM" : "ALL";
  const serviceIds: string | null = null;
  let productIds: string | null = null;
  if (str(fd, "prodScope") === "some") {
    const ids = fd.getAll("productIds").map((x) => parseInt(String(x))).filter((n) => n > 0);
    productIds = JSON.stringify(ids);
  }
  return { name, percent, startsAt, endsAt, scope, serviceIds, productIds };
}

function validate(path: string, d: ReturnType<typeof parseSale>) {
  if (!d.name) back(path, "err", "Nhập tên chương trình flash sale");
  if (isNaN(d.startsAt.getTime()) || isNaN(d.endsAt.getTime()) || d.endsAt <= d.startsAt) back(path, "err", "Khung giờ không hợp lệ: giờ kết thúc phải sau giờ bắt đầu");
}

/* ----- Web mẹ ----- */
export async function createFlashSaleAction(formData: FormData) {
  await requireAdmin();
  const path = "/admin/khuyen-mai?tab=flash-sale";
  const d = parseSale(formData);
  validate(path, d);
  await prisma.flashSale.create({ data: { ...d, active: true } });
  back(path, "msg", `Đã tạo flash sale "${d.name}" — giảm ${d.percent}%`);
}

export async function toggleFlashSaleAction(formData: FormData) {
  await requireAdmin();
  const id = int(formData, "id");
  const cur = await prisma.flashSale.findFirst({ where: { id } });
  if (cur) await prisma.flashSale.update({ where: { id }, data: { active: !cur.active } });
  back("/admin/khuyen-mai?tab=flash-sale", "msg", "Đã cập nhật flash sale");
}

export async function deleteFlashSaleAction(formData: FormData) {
  await requireAdmin();
  await prisma.flashSale.deleteMany({ where: { id: int(formData, "id") } });
  back("/admin/khuyen-mai?tab=flash-sale", "msg", "Đã xoá flash sale");
}

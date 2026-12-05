"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

/** Actions bật/tắt dùng chung cho các trang quản trị sản phẩm (Premium +
 *  Trang trí Discord): bật/tắt gói, bật/tắt sản phẩm, bật/tắt đồng bộ
 *  từng sản phẩm. Mọi thao tác ghi thẳng vào PremiumVariant /
 *  PremiumProduct của catalog chung — đúng những dòng trang khách đọc và
 *  đơn hàng tính tiền.
 *  (Toàn bộ action thêm/sửa/đồng bộ riêng của các khu nguồn ngoài đã gỡ cùng các
 *  khu đó — lệnh Tín 2026-11-24: web chỉ còn bán Premium + Trang trí
 *  Discord.) */

function back(returnTo: string, ok: boolean, text: string): never {
  const rt = returnTo.startsWith("/admin/") ? returnTo : "/admin";
  // returnTo có thể đã mang query — nối msg/err bằng "&" khi đã có "?",
  // tránh nuốt mất tham số cũ.
  redirect(`${rt}${rt.includes("?") ? "&" : "?"}${ok ? "msg" : "err"}=${encodeURIComponent(text)}`);
}
const rt = (fd: FormData) => String(fd.get("returnTo") || "");

/** Bật/tắt bán một gói: tắt = active=false + outOfStock=true (chặn mua ngay
 *  cả khi đồng bộ bật lại active); bật = mở cả hai. */
export async function famToggleVariant(fd: FormData) {
  await requireAdmin();
  const id = parseInt(String(fd.get("id") || "0"));
  const on = String(fd.get("on") || "") === "1";
  if (!id) back(rt(fd), false, "Gói không hợp lệ");
  await prisma.premiumVariant.update({ where: { id }, data: { active: on, outOfStock: !on } });
  back(rt(fd), true, on ? "Đã bật bán gói" : "Đã tắt bán gói");
}

/** Bật/tắt SẢN PHẨM (trước đây các khu nguồn ngoài không có chỗ nào tắt
 *  được sản phẩm — chỉ tắt được từng gói). Đồng bộ KHÔNG ghi trường
 *  active của sản phẩm (chỉ bật lại gói) nên tắt ở đây bền qua các đợt
 *  đồng bộ; phía khách mọi trang đều lọc product.active nên tắt là ẩn
 *  hẳn sản phẩm. */
export async function famToggleProduct(fd: FormData) {
  await requireAdmin();
  const id = parseInt(String(fd.get("id") || "0"));
  const on = String(fd.get("on") || "") === "1";
  if (!id) back(rt(fd), false, "Sản phẩm không hợp lệ");
  const prod = await prisma.premiumProduct.findUnique({ where: { id }, select: { name: true } });
  if (!prod) back(rt(fd), false, "Không tìm thấy sản phẩm");
  await prisma.premiumProduct.update({ where: { id }, data: { active: on } });
  back(rt(fd), true, on ? `Đã bật sản phẩm "${prod!.name}"` : `Đã tắt sản phẩm "${prod!.name}" — khách sẽ không thấy sản phẩm này nữa`);
}

/** Bật/tắt ĐỒNG BỘ cho từng sản phẩm (lệnh Tín 2026-11-18): tắt thì mọi
 *  đợt đồng bộ (nguồn decor đời đầu / nguồn chuẩn) bỏ qua sản phẩm này — không cập
 *  nhật giá/tên/gói, vòng quét cũng không tắt gói của nó. Sản phẩm vẫn
 *  bán bình thường; bật lại thì đồng bộ tiếp như cũ. */
export async function famToggleSyncProduct(fd: FormData) {
  await requireAdmin();
  const id = parseInt(String(fd.get("id") || "0"));
  const on = String(fd.get("on") || "") === "1";
  if (!id) back(rt(fd), false, "Sản phẩm không hợp lệ");
  const prod = await prisma.premiumProduct.findUnique({ where: { id }, select: { name: true } });
  if (!prod) back(rt(fd), false, "Không tìm thấy sản phẩm");
  await prisma.premiumProduct.update({ where: { id }, data: { syncEnabled: on } });
  back(rt(fd), true, on ? `Đã bật đồng bộ cho "${prod!.name}"` : `Đã tắt đồng bộ cho "${prod!.name}" — các đợt đồng bộ sau sẽ bỏ qua sản phẩm này`);
}

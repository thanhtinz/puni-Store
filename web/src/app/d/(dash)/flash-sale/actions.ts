"use server";
import { prisma } from "@/lib/db";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { dashBack, dashStr } from "../ui";

const PAGE = "/tinklh/flash-sale";

/** Quản trị Flash Sale ở /tinklh (KHÔI PHỤC 2026-12-04 theo lệnh Tín
 *  xoá Stock Sale — trước đây đợt flash chỉ sửa được ở admin cũ
 *  /admin/khuyen-mai; nay MỘT NHÀ ở dashboard chủ shop). Ghi vào đúng
 *  bảng FlashSale mà lib/flash đọc: % giảm áp trên giá gói trong cửa sổ
 *  giờ [startsAt, endsAt], trần hiệu lực = setting flash_max_percent.
 *  Phạm vi: ALL (mọi sản phẩm) | PREMIUM; chọn sản phẩm cụ thể qua
 *  productIds (JSON) — để trống = toàn bộ sản phẩm trong phạm vi. */

function parseSale(fd: FormData, path: string) {
  const name = dashStr(fd, "name");
  if (!name) dashBack(path, "err", "Nhập tên đợt Flash Sale.");
  const percent = Math.floor(Number(dashStr(fd, "percent")) || 0);
  if (!(percent >= 1 && percent <= 100)) dashBack(path, "err", "Phần trăm giảm phải từ 1 đến 100.");
  // Form gửi kèm mốc ISO đầy đủ đã đổi sang UTC bằng timezone của
  // trình duyệt người quản trị (startsAtIso) — tránh lệch múi giờ khi
  // server chạy UTC; thiếu thì rơi về chuỗi datetime-local thô.
  const startsAt = new Date(dashStr(fd, "startsAtIso") || dashStr(fd, "startsAt"));
  const endsAt = new Date(dashStr(fd, "endsAtIso") || dashStr(fd, "endsAt"));
  if (isNaN(startsAt.getTime()) || isNaN(endsAt.getTime()) || endsAt <= startsAt) {
    dashBack(path, "err", "Khung giờ không hợp lệ: giờ kết thúc phải sau giờ bắt đầu.");
  }
  const scope = dashStr(fd, "applyScope").toUpperCase() === "PREMIUM" ? "PREMIUM" : "ALL";
  let productIds: string | null = null;
  if (dashStr(fd, "prodScope") === "some") {
    const ids = fd.getAll("productIds").map((x) => parseInt(String(x))).filter((n) => n > 0);
    if (ids.length === 0) dashBack(path, "err", "Đã chọn phạm vi 'sản phẩm cụ thể' thì phải tick ít nhất 1 sản phẩm.");
    productIds = JSON.stringify(ids);
  }
  // GIỚI HẠN LƯỢT SALE theo sản phẩm (Tín lệnh 2026-12-05): form
  // gửi 1 ô "flimit-<productId>" cho mỗi sản phẩm; ô trống / 0 /
  // không hợp lệ = KHÔNG giới hạn cho sản phẩm đó. Chỉ lưu các
  // giới hạn nguyên dương vào limitsJson (map productId -> limit).
  const limits: Record<string, number> = {};
  for (const [key, value] of fd.entries()) {
    const m = /^flimit-(\d+)$/.exec(key);
    if (!m) continue;
    const lim = Math.floor(Number(String(value)));
    if (Number.isFinite(lim) && lim > 0) limits[m[1]] = lim;
  }
  const limitsJson = Object.keys(limits).length > 0 ? JSON.stringify(limits) : null;
  return { name: name.slice(0, 120), percent, startsAt, endsAt, scope, serviceIds: null as string | null, productIds, limitsJson };
}

export async function saveFlashSaleAction(formData: FormData) {
  const session = await requireDashSession();
  const id = Math.floor(Number(dashStr(formData, "id")) || 0);
  const path = id > 0 ? `${PAGE}?edit=${id}` : PAGE;
  const d = parseSale(formData, path);
  if (id > 0) {
    const cur = await prisma.flashSale.findUnique({ where: { id } });
    if (!cur) dashBack(PAGE, "err", "Đợt Flash Sale không còn tồn tại.");
    await prisma.flashSale.update({ where: { id }, data: d });
    await dashAudit(session, "dash.flashsale.update", "flash_sale", String(id), `Sửa đợt Flash Sale "${d.name}" — giảm ${d.percent}%`);
    dashBack(PAGE, "msg", `Đã lưu đợt Flash Sale "${d.name}" — giảm ${d.percent}%.`);
  }
  const created = await prisma.flashSale.create({ data: { ...d, active: true } });
  await dashAudit(session, "dash.flashsale.create", "flash_sale", String(created.id), `Tạo đợt Flash Sale "${d.name}" — giảm ${d.percent}%`);
  dashBack(PAGE, "msg", `Đã tạo đợt Flash Sale "${d.name}" — giảm ${d.percent}%, đang bật.`);
}

export async function toggleFlashSaleAction(formData: FormData) {
  const session = await requireDashSession();
  const id = Math.floor(Number(dashStr(formData, "id")) || 0);
  const cur = await prisma.flashSale.findUnique({ where: { id } });
  if (!cur) dashBack(PAGE, "err", "Đợt Flash Sale không còn tồn tại.");
  await prisma.flashSale.update({ where: { id }, data: { active: !cur.active } });
  await dashAudit(session, "dash.flashsale.toggle", "flash_sale", String(id), `${cur.active ? "Tắt" : "Bật"} đợt Flash Sale "${cur.name}"`);
  dashBack(PAGE, "msg", `Đã ${cur.active ? "tắt" : "bật"} đợt "${cur.name}".`);
}

export async function deleteFlashSaleAction(formData: FormData) {
  const session = await requireDashSession();
  const id = Math.floor(Number(dashStr(formData, "id")) || 0);
  const cur = await prisma.flashSale.findUnique({ where: { id } });
  if (!cur) dashBack(PAGE, "err", "Đợt Flash Sale không còn tồn tại.");
  await prisma.flashSale.delete({ where: { id } });
  await dashAudit(session, "dash.flashsale.delete", "flash_sale", String(id), `Xoá đợt Flash Sale "${cur.name}"`);
  dashBack(PAGE, "msg", `Đã xoá đợt "${cur.name}".`);
}

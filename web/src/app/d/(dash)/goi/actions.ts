"use server";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { prisma } from "@/lib/db";
import { savePuniBoostBasePrices } from "@/lib/puni-boost";
import { validateCustomFieldDefs } from "@/lib/custom-fields";
import { dashBack, dashStr, rethrowNextSignal } from "../ui";

/** Nhà của luồng quản lý gói = trang SẢN PHẨM (Tín lệnh
 * 2026-12-05: gói mở từ danh sách sản phẩm, không còn trang
 * gói riêng). Sau khi lưu, quay về đúng phần quản lý gói của
 * sản phẩm đang mở (/tinklh/goi?sp=...) theo trường ẩn "sp"
 * mà form gửi kèm; thiếu/sai "sp" thì về danh sách sản phẩm. */
const HOME = "/tinklh/sanpham";

function backTarget(sp: string): string {
  return sp === "boost" || /^web-\d+$/.test(sp) ? `/tinklh/goi?sp=${sp}` : HOME;
}

/**
 * Actions QUẢN LÝ GÓI ở dash chủ shop (bề mặt /tinklh/goi?sp=
 * — phần nối dài của trang Sản phẩm, không còn trang riêng):
 *  - Gói sản phẩm dùng chung (PremiumVariant của sản phẩm
 *    KHÔNG phải decor — decor tính giá theo % markup ở trang
 *    Nguồn cung cấp, không sửa tay ở đây): tên gói, giá VNĐ,
 *    trường tuỳ chỉnh (bổ sung 2026-12-04 — trước chỉ sửa giá).
 *  - Gói Boost: ĐÚNG 2 giá mốc (2 boost · 1/3 tháng), mọi
 *    gói 2–200 boost tự suy tuyến tính qua
 *    savePuniBoostBasePrices (đường ghi giá Boost duy nhất).
 * Lõi dữ liệu KHÔNG đổi: cùng lib, cùng audit key như trước
 * — chỉ đổi nhà bề mặt (redirect sau lưu quay về phần quản
 * lý gói của đúng sản phẩm).
 * Mọi action: chỉ chủ shop (isSuper), có audit.
 */

async function superSession() {
  const session = await requireDashSession();
  if (!session.isSuper) dashBack(HOME, "err", "Phần quản lý gói chỉ dành cho chủ shop.");
  return session;
}

function fail(e: unknown, page: string): never {
  // Tín hiệu redirect của Next (dashBack thành công bị try bao
  // quanh) phải ném lại nguyên vẹn — luật trong ui.tsx.
  rethrowNextSignal(e);
  dashBack(page, "err", e instanceof Error ? e.message : "Đã có lỗi xảy ra.");
}

// ---------- Gói sản phẩm (không phải decor) ----------

/** Spec trường tuỳ chỉnh DẠNG CŨ trên form gói (trước trình
 *  dựng 2026-12-05): các trường ngăn bằng ";" hoặc xuống dòng;
 *  trường có dấu "*" ở cuối (hoặc "(bắt buộc)") là BẮT BUỘC.
 *  Chỉ còn là đường lui khi form không gửi customFieldsJson —
 *  trình dựng hiện tại luôn gửi JSON. validateCustomFieldDefs
 *  kiểm lại chặt trước khi lưu. */
function parseFieldsSpec(spec: string): { label: string; required: boolean }[] {
  return spec
    .split(/[;\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      const required = /\*\s*$/.test(part) || /\(bắt buộc\)\s*$/i.test(part);
      const label = part.replace(/\*\s*$/, "").replace(/\(bắt buộc\)\s*$/i, "").trim();
      return { label, required };
    })
    .filter((f) => f.label);
}

/** Lưu gói web Premium: tên + giá + TRƯỜNG TUỲ CHỈNH (Tín lệnh
 *  2026-12-04 20:32 — mục gói web trước đây chỉ sửa được giá,
 *  thiếu hẳn ô khai trường như gói catalog). Có id = sửa gói,
 *  không id = tạo gói mới cho productId. Trường tuỳ chỉnh khai
 *  bằng TRÌNH DỰNG (2026-12-05: nút thêm trường + chọn loại +
 *  nội dung/lựa chọn) gửi customFieldsJson, validate chặt
 *  bằng validateCustomFieldDefs trước khi lưu JSON vào
 *  PremiumVariant.customFields. */
export async function saveWebVariantAction(formData: FormData) {
  const session = await superSession();
  const back = backTarget(dashStr(formData, "sp"));
  try {
    const id = Number(dashStr(formData, "id") || 0);
    const productId = Number(dashStr(formData, "productId") || 0);
    const name = dashStr(formData, "name").trim();
    const price = Number(dashStr(formData, "price"));
    if (!name) throw new Error("Tên gói không được trống.");
    if (name.length > 100) throw new Error("Tên gói tối đa 100 ký tự.");
    if (!Number.isSafeInteger(price) || price < 0) throw new Error("Giá phải là số VNĐ nguyên ≥ 0.");
    /* TRÌNH DỰNG TRƯỜNG (Tín lệnh 2026-12-05 12:15): form
     * gửi "customFieldsJson" = JSON [{label, required, type,
     * options, placeholder}] từ CustomFieldsBuilder — đọc
     * đường này trước; chỉ khi form KHÔNG gửi mới lùi về spec
     * chữ ngăn ";" cũ (parseFieldsSpec). Cả hai đường đều qua
     * validateCustomFieldDefs chặt trước khi lưu. */
    const fieldsJson = formData.get("customFieldsJson");
    const checked = typeof fieldsJson === "string"
      ? validateCustomFieldDefs(fieldsJson)
      : validateCustomFieldDefs(parseFieldsSpec(dashStr(formData, "customFieldsSpec")));
    if (!checked.ok) throw new Error(checked.error);
    const customFields = checked.defs.length ? JSON.stringify(checked.defs) : null;
    /* THÔNG TIN GÓI RIÊNG của gói (Tín lệnh 2026-12-05
     * 13:56): HTML từ RichTextEditor ở form gói — hiện ở
     * card dropdown "Thông tin gói" trên trang sản phẩm khi
     * khách chọn đúng gói này. Xoá trắng = null = KHÔNG hiện
     * card. Trần 30.000 ký tự chống lạm dụng. */
    const detailRaw = dashStr(formData, "detail");
    if (detailRaw.length > 30000) throw new Error("Thông tin gói quá dài (tối đa 30.000 ký tự).");
    const detail = detailRaw.trim() ? detailRaw : null;
    if (id > 0) {
      const v = await prisma.premiumVariant.findUnique({ where: { id }, include: { product: { select: { providerId: true } } } });
      if (!v) throw new Error("Không tìm thấy gói.");
      if (v.product.providerId != null) throw new Error("Gói decor tính giá theo % markup ở Nguồn cung cấp, không sửa tay ở đây.");
      await prisma.premiumVariant.update({ where: { id }, data: { name, price, customFields, detail } });
      await dashAudit(session, "dash.product.web_variant_save", "product", String(id),
        `Lưu gói web "${name}" giá ${price}đ, ${checked.defs.length} trường tuỳ chỉnh`);
      dashBack(back, "msg", "Đã lưu gói.");
    }
    if (!Number.isSafeInteger(productId) || productId <= 0) throw new Error("Thiếu sản phẩm.");
    const p = await prisma.premiumProduct.findUnique({ where: { id: productId }, select: { providerId: true } });
    if (!p) throw new Error("Không tìm thấy sản phẩm.");
    if (p.providerId != null) throw new Error("Gói decor tính giá theo % markup ở Nguồn cung cấp, không thêm tay ở đây.");
    const created = await prisma.premiumVariant.create({ data: { productId, name, price, customFields, detail } });
    await dashAudit(session, "dash.product.web_variant_save", "product", String(created.id),
      `Thêm gói web "${name}" giá ${price}đ cho sản phẩm #${productId}, ${checked.defs.length} trường tuỳ chỉnh`);
    dashBack(back, "msg", "Đã thêm gói.");
  } catch (e) { fail(e, back); }
}

// ---------- Gói Boost: 2 giá mốc (mọi gói tự suy tuyến tính) ----------

/** Lưu 2 giá mốc Boost — đường ghi giá Boost DUY NHẤT của admin
 *  (Tín lệnh 2026-12-04 14:56). Lõi savePuniBoostBasePrices tự
 *  validate + ghi Setting + đồng bộ toàn bộ bảng 200 gói trong
 *  1 transaction; ở đây chỉ kiểm phiên chủ shop + audit. */
export async function saveBoostBasePricesAction(formData: FormData) {
  const session = await superSession();
  const back = backTarget(dashStr(formData, "sp") || "boost");
  try {
    const r = await savePuniBoostBasePrices({
      base1m: Number(dashStr(formData, "base1m")),
      base3m: Number(dashStr(formData, "base3m")),
    });
    await dashAudit(session, "dash.product.boost_base_prices", "product", "boost",
      `Lưu giá mốc Boost: 2 boost · 1 tháng = ${r.base1m}đ, 2 boost · 3 tháng = ${r.base3m}đ — đã đồng bộ ${r.packages} gói theo công thức mốc × số boost / 2`);
    dashBack(back, "msg", "Đã lưu giá mốc Boost — toàn bộ gói 2–200 boost đã tính lại theo mốc mới.");
  } catch (e) { fail(e, back); }
}

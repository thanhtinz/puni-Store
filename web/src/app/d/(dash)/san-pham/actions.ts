"use server";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { prisma } from "@/lib/db";
import { slugifyLoose } from "@/lib/puni-urls";
import { getSettings, setSetting } from "@/lib/settings";
import { beginDashJob, type JobStartResult } from "@/lib/dash-jobs";
import { runAiCoverJob } from "@/lib/dash-job-tasks";
import { aiCoverDraftKey, imagesWithCoverFirst } from "@/lib/ai-cover";
import { PUNI_BOOST_PRODUCT_SLUG } from "@/lib/puni-store-db";
import { dashBack, dashStr, rethrowNextSignal } from "../ui";

const PAGE = "/tinklh/sanpham";

/**
 * Actions trang SẢN PHẨM ở dash chủ shop (/tinklh/sanpham)
 * — kể từ lệnh Tín 2026-12-01 18:26 là nhà quản lý sản phẩm
 * (đã gỡ khỏi admin thường trong Mini App). TÁCH TRANG theo
 * lệnh Tín 2026-12-04 15:17 (mỗi chức năng một nhà):
 *  - Trang này CHỈ còn action của SẢN PHẨM: lưu sản phẩm,
 *    ghim trang chủ, bật/tắt bộ sưu tập Decor, đăng giá lên
 *    Discord.
 *  - Action GÓI (giá gói, giá mốc Boost) ở trang GÓI SẢN
 *    PHẨM (goi/actions.ts).
 *  - Action DANH MỤC (tạo/sửa/xoá danh mục) ở trang DANH
 *    MỤC (danhmuc/actions.ts). GÁN danh mục làm NGAY trong
 *    form tạo/sửa sản phẩm ở trang này qua
 *    saveWebProductAction(categoryId) (Tín lệnh 2026-12-04
 *    20:31 — trang Danh mục không còn khối gán).
 * HỢP NHẤT CATALOG (Tín chốt 2026-12-04 21:15): sản phẩm là
 * MỘT hệ duy nhất (PremiumProduct, DB web) dùng chung web +
 * bot + Mini App — action sản phẩm catalog bot đã gỡ, bảng
 * catalog ở DB bot giữ INERT.
 * Mọi action: chỉ chủ shop (isSuper), có audit.
 */

async function superSession() {
  const session = await requireDashSession();
  if (!session.isSuper) dashBack(PAGE, "err", "Trang này chỉ dành cho chủ shop.");
  return session;
}

function fail(e: unknown): never {
  // Tín hiệu redirect của Next (dashBack thành công bị try bao
  // quanh) phải ném lại nguyên vẹn — luật trong ui.tsx.
  rethrowNextSignal(e);
  dashBack(PAGE, "err", e instanceof Error ? e.message : "Đã có lỗi xảy ra.");
}

// ---------- SẢN PHẨM (PremiumProduct, providerId = null) ----------

/** Slug cc-/ss- là BỘ SƯU TẬP decor do đồng bộ nhà cung cấp
 * quản — sản phẩm Premium web KHÔNG gán vào đó (đồng bộ với
 * luật ở danhmuc/actions.ts). */
const COLLECTION_SLUG = /^(cc|ss)-/;

/** Lưu (tạo/sửa) sản phẩm Premium web — DANH MỤC chọn ngay
 * trong form này (Tín lệnh 2026-12-04 20:31: bỏ khối gán tập
 * trung ở trang Danh mục; chọn danh mục lúc tạo/sửa sản phẩm,
 * hệ thống tự xếp sản phẩm vào danh mục đã chọn; bỏ chọn =
 * không thuộc danh mục nào). Tạo mới: slug tự sinh từ tên
 * (trùng thì thêm hậu tố -2, -3...). Sửa: GIỮ NGUYÊN slug
 * (đường /premium/<slug> đang chạy không đổi theo tên). Sản
 * phẩm decor (providerId != null) không sửa ở đây. */
export async function saveWebProductAction(formData: FormData) {
  const session = await superSession();
  try {
    const id = Number(dashStr(formData, "id")) || 0;
    const name = dashStr(formData, "name").slice(0, 150);
    if (!name) throw new Error("Tên sản phẩm không được trống.");
    const rawCat = dashStr(formData, "categoryId");
    const categoryId = rawCat ? Number(rawCat) : null;
    if (categoryId !== null && (!Number.isSafeInteger(categoryId) || categoryId <= 0)) {
      throw new Error("Danh mục không hợp lệ.");
    }
    if (categoryId !== null) {
      const cat = await prisma.premiumCategory.findUnique({ where: { id: categoryId }, select: { slug: true } });
      if (!cat) throw new Error("Không tìm thấy danh mục.");
      if (COLLECTION_SLUG.test(cat.slug)) throw new Error("Không gán sản phẩm Premium vào bộ sưu tập decor.");
    }
    const active = formData.get("active") ? true : false;
    /* Ảnh bìa: form sửa + form tạo đều có ô bìa (tải lên qua
     * DashImageField hoặc dán URL /media có sẵn). Chỉ nhận
     * /media/<id> nội bộ hoặc URL http(s) — chặn scheme lạ. */
    let imageUrl: string | null | undefined = undefined;
    if (formData.has("imageUrl")) {
      const raw = dashStr(formData, "imageUrl").slice(0, 500);
      if (!raw) imageUrl = null;
      else if (raw.startsWith("/media/") || raw.startsWith("https://") || raw.startsWith("http://")) imageUrl = raw;
      else throw new Error("Đường dẫn ảnh bìa không hợp lệ — hãy tải ảnh lên hoặc dùng URL /media/…");
    }
    if (id) {
      const cur = await prisma.premiumProduct.findUnique({ where: { id }, select: { providerId: true, name: true, images: true, imageUrl: true } });
      if (!cur) throw new Error("Không tìm thấy sản phẩm.");
      if (cur.providerId != null) throw new Error("Sản phẩm decor do đồng bộ nhà cung cấp quản — không sửa ở đây.");
      /* Trang chi tiết ưu tiên images[0] trước imageUrl nên
       * đổi bìa qua form phải đồng bộ cả mảng images: có bìa
       * mới -> đưa lên đầu; xoá bìa -> gỡ ảnh bìa cũ khỏi mảng. */
      let imagesPatch: { images: string } | Record<string, never> = {};
      if (imageUrl) {
        imagesPatch = { images: imagesWithCoverFirst(cur.images, imageUrl) };
      } else if (imageUrl === null && cur.imageUrl) {
        try {
          const arr = JSON.parse(cur.images || "[]");
          if (Array.isArray(arr)) {
            imagesPatch = { images: JSON.stringify(arr.filter((x) => x !== cur.imageUrl)) };
          }
        } catch { /* images hỏng sẵn — giữ nguyên */ }
      }
      await prisma.premiumProduct.update({
        where: { id },
        data: { name, categoryId, active, ...(imageUrl !== undefined ? { imageUrl } : {}), ...imagesPatch },
      });
      await dashAudit(session, "dash.product.web_product_save", "product", String(id), `Lưu sản phẩm web "${name}" (danh mục: ${categoryId ?? "không"})`);
      dashBack(PAGE, "msg", "Đã lưu sản phẩm.");
    }
    const base = slugifyLoose(name).slice(0, 140);
    if (!base) throw new Error("Tên sản phẩm không sinh được slug hợp lệ — hãy đổi tên khác.");
    let slug = base;
    for (let n = 2; await prisma.premiumProduct.findUnique({ where: { slug }, select: { id: true } }); n++) {
      slug = `${base}-${n}`;
    }
    const created = await prisma.premiumProduct.create({
      data: { name, slug, categoryId, active, ...(imageUrl ? { imageUrl, images: JSON.stringify([imageUrl]) } : {}) },
    });
    await dashAudit(session, "dash.product.web_product_create", "product", String(created.id), `Tạo sản phẩm web "${name}" (${slug}, danh mục: ${categoryId ?? "không"})`);
    /* Tạo xong mà CHƯA có bìa -> AI tự thiết kế bìa trong
     * nền (Tín lệnh 2026-12-04 23:31): xếp DashJob riêng cho
     * sản phẩm này, sinh xong tự gắn. Thất bại khi xếp job
     * KHÔNG làm hỏng việc tạo sản phẩm — chỉ ghi vào thông
     * báo để admin bấm "Tạo bìa bằng AI" thử lại. */
    if (!imageUrl) {
      try {
        const { job, attached } = await beginDashJob(`ai_cover_${created.id}`, session.discordId);
        if (!attached) void runAiCoverJob(job.id, created.id);
        await dashAudit(session, "dash.product.ai_cover_enqueue", "product", String(created.id), `Tự xếp sinh bìa AI cho sản phẩm mới "${name}" (job ${job.id})`);
        dashBack(PAGE, "msg", "Đã thêm sản phẩm — hệ thống đang tự sinh bìa AI trong nền, mở Sửa của sản phẩm để xem tiến trình.");
      } catch {
        dashBack(PAGE, "msg", "Đã thêm sản phẩm (chưa xếp được sinh bìa AI — mở Sửa của sản phẩm và bấm Tạo bìa bằng AI).");
      }
    }
    dashBack(PAGE, "msg", "Đã thêm sản phẩm.");
  } catch (e) { fail(e); }
}

/** Đường quay lại TRANG SỬA RIÊNG của 1 sản phẩm. */
const editPath = (id: number) => `/tinklh/sanpham/${id}`;

/** Lưu TOÀN BỘ trường ở TRANG SỬA RIÊNG /tinklh/sanpham/<id>
 * (Tín lệnh 2026-12-05 13:22: sửa sản phẩm phải mở trang
 * riêng, không sửa tại chỗ trong bảng nữa). Khác
 * saveWebProductAction (chỉ còn phục vụ form TẠO ở cuối
 * trang danh sách): bản này sửa được cả slug (kiểm trùng
 * thân thiện như danh mục), tagline, mô tả, hình thức giao
 * (fulfillment), màu thẻ, thứ tự, logo, ghi chú mua, hướng
 * dẫn dùng, bảo hành, nội dung tiếng Anh và SEO. Lưu xong
 * Ở LẠI trang sửa kèm thông báo. Sản phẩm decor
 * (providerId != null) không sửa ở đây. */
export async function updateWebProductAction(formData: FormData) {
  const session = await superSession();
  const id = Number(dashStr(formData, "id")) || 0;
  const back = id > 0 ? editPath(id) : PAGE;
  const failEdit = (e: unknown): never => {
    rethrowNextSignal(e);
    dashBack(back, "err", e instanceof Error ? e.message : "Đã có lỗi xảy ra.");
  };
  try {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Thiếu sản phẩm cần sửa.");
    const cur = await prisma.premiumProduct.findUnique({ where: { id } });
    if (!cur) throw new Error("Không tìm thấy sản phẩm.");
    if (cur.providerId != null) throw new Error("Sản phẩm decor do đồng bộ nhà cung cấp quản — không sửa ở đây.");

    const name = dashStr(formData, "name").slice(0, 150);
    if (!name) throw new Error("Tên sản phẩm không được trống.");

    /* Slug: sửa được ở trang riêng (đường công khai
     * /<danh-mục>/<slug> đổi theo) — chuẩn hoá + kiểm trùng
     * với sản phẩm KHÁC, trùng thì báo rõ thuộc sản phẩm nào.
     * Sản phẩm NEO Boost giữ nguyên slug (hệ Boost tra cứu
     * theo đúng slug này) — form đã khoá ô, máy chủ ép lại. */
    let slug = cur.slug;
    if (cur.slug !== PUNI_BOOST_PRODUCT_SLUG) {
      slug = slugifyLoose(dashStr(formData, "slug")).slice(0, 150);
      if (!slug) throw new Error("Slug không hợp lệ — hãy dùng chữ thường, số và dấu gạch ngang.");
      if (slug !== cur.slug) {
        if (COLLECTION_SLUG.test(slug)) throw new Error("Slug bắt đầu bằng cc-/ss- dành cho bộ sưu tập decor.");
        const clash = await prisma.premiumProduct.findFirst({ where: { slug, NOT: { id } }, select: { name: true } });
        if (clash) throw new Error(`Slug "${slug}" đã thuộc sản phẩm "${clash.name}" — hãy chọn slug khác.`);
      }
    }

    const rawCat = dashStr(formData, "categoryId");
    const categoryId = rawCat ? Number(rawCat) : null;
    if (categoryId !== null && (!Number.isSafeInteger(categoryId) || categoryId <= 0)) {
      throw new Error("Danh mục không hợp lệ.");
    }
    if (categoryId !== null) {
      const cat = await prisma.premiumCategory.findUnique({ where: { id: categoryId }, select: { slug: true } });
      if (!cat) throw new Error("Không tìm thấy danh mục.");
      if (COLLECTION_SLUG.test(cat.slug)) throw new Error("Không gán sản phẩm Premium vào bộ sưu tập decor.");
    }

    const fulfillmentRaw = dashStr(formData, "fulfillment");
    const fulfillment = (["MANUAL", "AUTO_STOCK", "API"] as const).includes(fulfillmentRaw as never)
      ? (fulfillmentRaw as typeof cur.fulfillment)
      : cur.fulfillment;

    const colorRaw = dashStr(formData, "color");
    const color = /^#[0-9a-fA-F]{6}$/.test(colorRaw) ? colorRaw : cur.color;

    const sortRaw = parseInt(dashStr(formData, "sort"), 10);
    const sort = Number.isFinite(sortRaw) ? sortRaw : cur.sort;

    const text = (k: string, cap?: number) => {
      const v = dashStr(formData, k);
      const t = cap ? v.slice(0, cap) : v;
      return t ? t : null;
    };
    const urlField = (k: string, label: string) => {
      const raw = dashStr(formData, k).slice(0, 500);
      if (!raw) return null;
      if (raw.startsWith("/media/") || raw.startsWith("https://") || raw.startsWith("http://")) return raw;
      throw new Error(`Đường dẫn ${label} không hợp lệ — hãy tải ảnh lên hoặc dùng URL /media/…`);
    };

    /* Bìa: cùng luật đồng bộ images[0] như saveWebProductAction. */
    let imageUrl: string | null | undefined = undefined;
    if (formData.has("imageUrl")) imageUrl = urlField("imageUrl", "ảnh bìa");
    let imagesPatch: { images: string } | Record<string, never> = {};
    if (imageUrl) {
      imagesPatch = { images: imagesWithCoverFirst(cur.images, imageUrl) };
    } else if (imageUrl === null && cur.imageUrl) {
      try {
        const arr = JSON.parse(cur.images || "[]");
        if (Array.isArray(arr)) imagesPatch = { images: JSON.stringify(arr.filter((x) => x !== cur.imageUrl)) };
      } catch { /* images hỏng sẵn — giữ nguyên */ }
    }
    const logoUrl = formData.has("logoUrl") ? urlField("logoUrl", "logo") : cur.logoUrl;

    await prisma.premiumProduct.update({
      where: { id },
      data: {
        name,
        slug,
        categoryId,
        active: formData.get("active") ? true : false,
        fulfillment,
        color,
        sort,
        tagline: text("tagline", 255),
        description: text("description"),
        buyNote: text("buyNote", 5000),
        usageGuide: text("usageGuide"),
        warrantyInfo: text("warrantyInfo"),
        nameEn: text("nameEn", 150),
        taglineEn: text("taglineEn", 255),
        descriptionEn: text("descriptionEn"),
        buyNoteEn: text("buyNoteEn", 5000),
        warrantyInfoEn: text("warrantyInfoEn"),
        usageGuideEn: text("usageGuideEn"),
        metaTitle: text("metaTitle", 255),
        metaDescription: text("metaDescription", 320),
        ...(imageUrl !== undefined ? { imageUrl } : {}),
        ...imagesPatch,
        logoUrl,
      },
    });
    await dashAudit(session, "dash.product.web_product_update", "product", String(id),
      `Lưu trang sửa riêng sản phẩm "${name}" (${slug}, danh mục: ${categoryId ?? "không"}, hình thức: ${fulfillment})`);
    dashBack(back, "msg", "Đã lưu sản phẩm.");
  } catch (e) { failEdit(e); }
}

/** XOÁ sản phẩm Premium web (Tín lệnh 2026-12-05 13:22:
 * trang sửa + dòng danh sách đều phải có nút Xoá, bấm phải
 * qua hộp xác nhận nêu tên sản phẩm + hệ quả). CƠ CHẾ theo
 * đúng luật hiện hành của hệ (adminDeleteProduct ở khu
 * /admin): sản phẩm ĐÃ CÓ ĐƠN thì KHÔNG xoá cứng — chỉ tắt
 * bán (gỡ khỏi trang chủ + bỏ ghim) để lịch sử đơn không
 * gãy; sản phẩm TRẮNG (chưa đơn nào) thì xoá hẳn kèm gói +
 * dòng kho của gói (đánh giá tự cascade theo FK). Bắt buộc
 * form gửi confirm=1 (hộp xác nhận phía khách) — thiếu là
 * từ chối, không xoá. */
export async function deleteWebProductAction(formData: FormData) {
  const session = await superSession();
  const retRaw = dashStr(formData, "ret");
  const ret = retRaw.startsWith("/tinklh/sanpham") ? retRaw : PAGE;
  try {
    const id = Number(dashStr(formData, "id"));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Thiếu sản phẩm cần xoá.");
    const p = await prisma.premiumProduct.findUnique({
      where: { id },
      select: { name: true, slug: true, providerId: true },
    });
    if (!p) throw new Error("Không tìm thấy sản phẩm.");
    if (p.providerId != null) throw new Error("Sản phẩm decor do đồng bộ nhà cung cấp quản — không xoá ở đây.");
    if (formData.get("confirm") !== "1") {
      throw new Error(`Chưa xoá "${p.name}" — hãy bấm Xoá trong hộp xác nhận.`);
    }
    const orderCount = await prisma.premiumOrder.count({ where: { variant: { productId: id } } });

    /* Bỏ ghim Nổi bật ở cả 2 nhánh: sản phẩm bị xoá/tắt bán
     * không được ở lại mục ghim trang chủ. */
    try {
      const { getHomePins, HOME_PINS_KEY } = await import("@/lib/home-pins");
      const pins = await getHomePins();
      if (pins.products.includes(id)) {
        pins.products = pins.products.filter((x) => x !== id);
        await setSetting(HOME_PINS_KEY, JSON.stringify(pins));
      }
    } catch { /* ghim lỗi không chặn việc xoá */ }

    if (orderCount > 0) {
      await prisma.premiumProduct.update({ where: { id }, data: { active: false } });
      await dashAudit(session, "dash.product.web_product_delete_soft", "product", String(id),
        `Xoá "${p.name}" (${p.slug}) — đã có ${orderCount} đơn nên chỉ TẮT BÁN, giữ lịch sử đơn`);
      dashBack(PAGE, "msg",
        `Sản phẩm "${p.name}" đã có ${orderCount} đơn hàng nên không xoá cứng — đã tắt bán và bỏ ghim để giữ nguyên lịch sử đơn.`);
    }
    await prisma.$transaction(async (tx) => {
      const vars = await tx.premiumVariant.findMany({ where: { productId: id }, select: { id: true } });
      const vids = vars.map((v) => v.id);
      if (vids.length) {
        await tx.premiumStock.deleteMany({ where: { variantId: { in: vids } } });
        await tx.premiumVariant.deleteMany({ where: { productId: id } });
      }
      await tx.premiumProduct.delete({ where: { id } });
    });
    await setSetting(aiCoverDraftKey(id), "").catch(() => {});
    await dashAudit(session, "dash.product.web_product_delete", "product", String(id),
      `Xoá hẳn sản phẩm "${p.name}" (${p.slug}) — chưa có đơn nào`);
    dashBack(PAGE, "msg", `Đã xoá hẳn sản phẩm "${p.name}".`);
  } catch (e) {
    rethrowNextSignal(e);
    dashBack(ret, "err", e instanceof Error ? e.message : "Đã có lỗi xảy ra.");
  }
}

// ---------- BÌA AI (Tín lệnh 2026-12-04 23:31) ----------

/** Bắt đầu sinh bìa AI cho 1 sản phẩm Premium web (nút trong
 *  form sửa — component client gọi trực tiếp, trả JobStartResult
 *  cho JobButton poll). Sản phẩm chưa có bìa: job gắn luôn khi
 *  sinh xong; đã có bìa: ảnh mới để NHÁP chờ duyệt (xem
 *  runAiCoverJob). */
export async function startAiCoverAction(productId: number): Promise<JobStartResult> {
  const session = await requireDashSession().catch(() => null);
  if (!session?.isSuper) return { ok: false, error: "Trang này chỉ dành cho chủ shop." };
  const id = Math.floor(Number(productId));
  if (!Number.isFinite(id) || id <= 0) return { ok: false, error: "ID sản phẩm không hợp lệ." };
  try {
    const p = await prisma.premiumProduct.findUnique({ where: { id }, select: { providerId: true, name: true } });
    if (!p) return { ok: false, error: "Không tìm thấy sản phẩm." };
    if (p.providerId != null) return { ok: false, error: "Sản phẩm decor dùng ảnh nguồn — không sinh bìa AI ở đây." };
    const { job, attached } = await beginDashJob(`ai_cover_${id}`, session.discordId);
    if (!attached) void runAiCoverJob(job.id, id);
    await dashAudit(session, "dash.product.ai_cover_start", "product", String(id), `Bắt đầu sinh bìa AI cho "${p.name}" (job ${job.id}${attached ? ", bám phiên đang chạy" : ""})`);
    return { ok: true, jobId: job.id, attached };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Không bắt đầu được sinh bìa AI." };
  }
}

/** Áp dụng bìa AI nháp làm bìa chính thức (admin đã xem
 *  trước trong form sửa). Bìa cũ bị thay — muốn quay lại thì
 *  tải lại ảnh cũ hoặc sinh bìa mới. */
export async function applyAiCoverAction(formData: FormData) {
  const session = await superSession();
  /* ret = trang sửa riêng thì quay lại đúng trang đó; form ở
   * danh sách (không gửi ret) giữ nguyên về trang danh sách. */
  const retRaw = dashStr(formData, "ret");
  const back = retRaw.startsWith("/tinklh/sanpham/") ? retRaw : PAGE;
  try {
    const id = Number(dashStr(formData, "id"));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Thiếu sản phẩm.");
    const s = await getSettings();
    const draft = (s[aiCoverDraftKey(id)] || "").trim();
    if (!draft) throw new Error("Chưa có bìa AI nháp cho sản phẩm này — bấm Tạo bìa bằng AI trước.");
    const p = await prisma.premiumProduct.findUnique({ where: { id }, select: { name: true, providerId: true, images: true } });
    if (!p || p.providerId != null) throw new Error("Không tìm thấy sản phẩm Premium web.");
    await prisma.premiumProduct.update({
      where: { id },
      data: { imageUrl: draft, images: imagesWithCoverFirst(p.images, draft) },
    });
    await setSetting(aiCoverDraftKey(id), "");
    await dashAudit(session, "dash.product.ai_cover_apply", "product", String(id), `Áp dụng bìa AI ${draft} cho "${p.name}"`);
    dashBack(back, "msg", "Đã đổi bìa sang bản AI mới.");
  } catch (e) {
    rethrowNextSignal(e);
    dashBack(back, "err", e instanceof Error ? e.message : "Đã có lỗi xảy ra.");
  }
}

/** Bỏ bìa AI nháp — bìa hiện tại giữ nguyên. */
export async function discardAiCoverAction(formData: FormData) {
  const session = await superSession();
  const retRaw = dashStr(formData, "ret");
  const back = retRaw.startsWith("/tinklh/sanpham/") ? retRaw : PAGE;
  try {
    const id = Number(dashStr(formData, "id"));
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Thiếu sản phẩm.");
    await setSetting(aiCoverDraftKey(id), "");
    await dashAudit(session, "dash.product.ai_cover_discard", "product", String(id), "Bỏ bìa AI nháp");
    dashBack(back, "msg", "Đã bỏ bìa AI nháp — bìa hiện tại giữ nguyên.");
  } catch (e) {
    rethrowNextSignal(e);
    dashBack(back, "err", e instanceof Error ? e.message : "Đã có lỗi xảy ra.");
  }
}

// ---------- DECOR: bật/tắt bộ sưu tập (markup ở Nguồn cung cấp) ----------

export async function toggleDecorCollectionAction(formData: FormData) {
  const session = await superSession();
  try {
    const id = Number(dashStr(formData, "id"));
    const active = formData.get("active") === "1";
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Thiếu bộ sưu tập.");
    const cat = await prisma.premiumCategory.findUnique({ where: { id }, select: { slug: true, name: true } });
    if (!cat || !(cat.slug.startsWith("cc-") || cat.slug.startsWith("ss-"))) throw new Error("Không phải bộ sưu tập decor.");
    await prisma.premiumCategory.update({ where: { id }, data: { active } });
    await dashAudit(session, "dash.product.decor_collection_toggle", "product", String(id), `${active ? "Bật" : "Tắt"} bộ sưu tập decor "${cat.name}"`);
    dashBack(PAGE, "msg", active ? "Đã bật bộ sưu tập." : "Đã tắt bộ sưu tập (khách không thấy bộ này nữa).");
  } catch (e) { fail(e); }
}

// ---------- ĐĂNG GIÁ LÊN DISCORD (Tín lệnh 2026-12-04) ----------

import { enqueuePricePost, type PricePostFamily } from "@/lib/price-post";

const PRICE_POST_FAMILIES: PricePostFamily[] = ["PREMIUM_BOT", "PREMIUM_WEB", "BOOST", "DECOR"];

export interface PostPriceResult {
  ok: boolean;
  jobId?: string;
  channelName?: string;
  title?: string;
  error?: string;
}

/** Action cho nút "Đăng Discord" (component client price-post.tsx
 *  gọi trực tiếp, KHÔNG redirect): kiểm phiên chủ shop -> xếp job
 *  qua lib price-post (đối chiếu kênh + kiểm quyền bot + chống
 *  trùng nằm trong lib) -> trả jobId để UI poll trạng thái. Lỗi
 *  (kể cả thiếu quyền ở kênh đích) trả về dạng { ok:false, error }
 *  để hiện ngay tại chỗ, không bấm xong im lặng. */
export async function postPriceToDiscordAction(
  family: string,
  refId: string,
  channelId: string,
): Promise<PostPriceResult> {
  const session = await requireDashSession().catch(() => null);
  if (!session?.isSuper) return { ok: false, error: "Trang này chỉ dành cho chủ shop." };
  if (!PRICE_POST_FAMILIES.includes(family as PricePostFamily)) {
    return { ok: false, error: "Họ sản phẩm không hợp lệ." };
  }
  try {
    const r = await enqueuePricePost({
      family: family as PricePostFamily,
      refId: String(refId || ""),
      channelId: String(channelId || ""),
    });
    await dashAudit(
      session,
      "dash.price_post.enqueue",
      "product",
      r.jobId,
      `Xếp đăng giá "${r.title}" (${family}/${refId}) vào kênh #${r.channelName}`,
    );
    return { ok: true, jobId: r.jobId, channelName: r.channelName, title: r.title };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Đã có lỗi xảy ra khi xếp lệnh đăng." };
  }
}

/* ---------- GHIM TRANG CHỦ (mục "Sản phẩm nổi bật") ----------
 * Tín lệnh 2026-12-04 14:18: bật/tắt ghim từng sản phẩm
 * catalog bot + 2 thẻ ghim Boost/Decor của lưới. Lưu ở Setting
 * home_pins (lib/home-pins) — trang chủ đọc cùng khoá. */
export async function toggleHomePinAction(formData: FormData) {
  const session = await superSession();
  try {
    const { getHomePins, HOME_PINS_KEY } = await import("@/lib/home-pins");
    const { setSetting } = await import("@/lib/settings");
    const pins = await getHomePins();
    const kind = dashStr(formData, "kind");
    const on = formData.get("on") === "1";
    let label = "";
    if (kind === "product") {
      const id = Math.floor(Number(dashStr(formData, "id")));
      if (!Number.isFinite(id) || id <= 0) throw new Error("ID sản phẩm không hợp lệ.");
      pins.products = on ? [...new Set([...pins.products, id])] : pins.products.filter((x) => x !== id);
      label = `sản phẩm #${id}`;
    } else if (kind === "boost") {
      pins.boost = on;
      label = "thẻ Boost Discord";
    } else if (kind === "decor") {
      pins.decor = on;
      label = "thẻ Trang trí Discord";
    } else {
      throw new Error("Loại ghim không hợp lệ.");
    }
    await setSetting(HOME_PINS_KEY, JSON.stringify(pins));
    await dashAudit(session, "dash.home_pin.toggle", "product", kind, `${on ? "Ghim" : "Bỏ ghim"} ${label} ở mục Nổi bật trang chủ`);
    dashBack(PAGE, "msg", on ? `Đã ghim ${label} vào mục Nổi bật.` : `Đã bỏ ghim ${label}.`);
  } catch (e) { fail(e); }
}

import Link from "next/link";
import { requireDashSession } from "@/lib/discord-dash";
import { prisma } from "@/lib/db";
import { PUNI_BOOST_PRODUCT_SLUG } from "@/lib/puni-store-db";
import { DashFlash, DashHead, btnGhost, btnPrimary, inputCls, labelCls } from "../../ui";
import DashImageField from "../../image-field";
import { AiCoverButton } from "../ai-cover";
import { DeleteProductButton } from "../delete-product";
import {
  updateWebProductAction,
  applyAiCoverAction, discardAiCoverAction,
} from "../actions";
import { getSettings } from "@/lib/settings";
import { toDashJobView, type DashJobView } from "@/lib/dash-jobs";
import { aiCoverDraftKey } from "@/lib/ai-cover";

export const dynamic = "force-dynamic";

/**
 * TRANG SỬA SẢN PHẨM RIÊNG /tinklh/sanpham/<id> (Tín lệnh
 * 2026-12-05 13:22: "Sửa sản phẩm phải mở trang riêng, có
 * thêm nút xoá nữa") — thay hẳn form sửa tại chỗ trong hàng
 * chi tiết của bảng danh sách. Trang này chứa TOÀN BỘ
 * trường của sản phẩm Premium web:
 *  - Thông tin chung: tên, slug (sửa được, kiểm trùng),
 *    danh mục, hình thức giao, màu thẻ, thứ tự, đang bán.
 *  - Ảnh: bìa (tải lên qua DashImageField) + logo vuông;
 *    khối Bìa AI (sinh bìa + duyệt nháp) như ở form cũ.
 *  - Nội dung: tagline, mô tả, ghi chú mua, hướng dẫn dùng,
 *    bảo hành + bản tiếng Anh tương ứng + SEO.
 *  - Lối vào Quản lý gói của CHÍNH sản phẩm này.
 *  - Vùng nguy hiểm: nút XOÁ (hộp xác nhận riêng — cơ chế
 *    xoá hiện hành: có đơn thì chỉ tắt bán, trắng thì xoá
 *    hẳn; xem deleteWebProductAction).
 * Menu Sản phẩm vẫn sáng (shell khớp startsWith
 * /tinklh/sanpham/). Sản phẩm decor (providerId != null)
 * do đồng bộ nhà cung cấp quản — trang này chỉ hiện thông
 * báo, không cho sửa.
 */

const FULFILLMENTS = [
  { v: "MANUAL", label: "Giao thủ công (admin giao tay)" },
  { v: "AUTO_STOCK", label: "Giao tự động từ kho" },
  { v: "API", label: "Qua API nhà cung cấp" },
] as const;

export default async function SuaSanPhamPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireDashSession();
  if (!session.isSuper) {
    return (
      <div>
        <DashHead title="Sửa sản phẩm" desc="Trang này chỉ dành cho chủ shop." />
      </div>
    );
  }
  const { id: idRaw } = await params;
  const id = Number(idRaw);
  const backLink = (
    <Link className={btnGhost} href="/tinklh/sanpham">← Danh sách sản phẩm</Link>
  );
  if (!Number.isSafeInteger(id) || id <= 0) {
    return (
      <div className="stack">
        <div>{backLink}</div>
        <section className="card"><div className="card-b">Đường dẫn sản phẩm không hợp lệ.</div></section>
      </div>
    );
  }
  const p = await prisma.premiumProduct.findUnique({
    where: { id },
    include: {
      variants: { select: { id: true } },
      category: { select: { name: true } },
    },
  }).catch(() => null);
  if (!p) {
    return (
      <div className="stack">
        <div>{backLink}</div>
        <section className="card"><div className="card-b">Không tìm thấy sản phẩm này — có thể sản phẩm đã bị xoá.</div></section>
      </div>
    );
  }
  if (p.providerId != null) {
    return (
      <div className="stack">
        <div>{backLink}</div>
        <section className="card">
          <div className="card-b">
            <b>{p.name}</b> là sản phẩm Trang trí do nhà cung cấp đồng bộ tự động —
            không sửa ở đây. Bật/tắt cả bộ ở trang Sản phẩm → Trang trí Discord → Bộ sưu tập.
          </div>
        </section>
      </div>
    );
  }

  const isAnchor = p.slug === PUNI_BOOST_PRODUCT_SLUG;
  const selfPath = `/tinklh/sanpham/${p.id}`;

  const [shopWebCats, orderCount, settingsAll, jobRows] = await Promise.all([
    prisma.premiumCategory.findMany({
      select: { id: true, name: true, slug: true },
      orderBy: [{ sort: "asc" }, { id: "asc" }],
    }).catch(() => [] as { id: number; name: string; slug: string }[]),
    prisma.premiumOrder.count({ where: { variant: { productId: p.id } } }).catch(() => 0),
    getSettings().catch(() => ({}) as Record<string, string>),
    prisma.dashJob.findMany({
      where: { kind: `ai_cover_${p.id}` },
      orderBy: { startedAt: "desc" },
      take: 1,
    }).catch(() => [] as Parameters<typeof toDashJobView>[0][]),
  ]);
  const cats = shopWebCats.filter((c) => !/^(cc|ss)-/.test(c.slug));
  const coverDraft = (settingsAll[aiCoverDraftKey(p.id)] || "").trim();
  const coverJob: DashJobView | null = jobRows[0] ? toDashJobView(jobRows[0]) : null;
  const img = p.logoUrl || p.imageUrl;

  const field = (label: string, children: React.ReactNode, grow = true) => (
    <div style={grow ? { flex: "1 1 220px" } : undefined}>
      <label className={labelCls}>{label}</label>
      {children}
    </div>
  );

  return (
    <div className="stack">
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        {backLink}
        <div className="p-cell">
          <div className="thumb" style={img ? undefined : { background: p.color || "#3178fc" }}>
            {img ? <img src={img} alt="" /> : (p.name || "?").trim().charAt(0).toUpperCase()}
          </div>
          <div>
            <b>{p.name}</b>
            <span>{p.slug} · {p.variants.length} gói · {orderCount} đơn hàng</span>
          </div>
        </div>
        <div className="sp" style={{ flex: 1 }} />
        <a className="btn violet" href={`/tinklh/goi?sp=web-${p.id}`}>
          Quản lý gói ({p.variants.length})
        </a>
      </div>
      <DashHead title="Sửa sản phẩm" desc="Mọi thay đổi chỉ áp dụng khi bấm Lưu sản phẩm." />
      <DashFlash />

      <form action={updateWebProductAction} className="stack" style={{ gap: 16 }}>
        <input type="hidden" name="id" value={p.id} />

        <section className="card">
          <div className="card-h"><h3>Thông tin chung</h3></div>
          <div className="card-b stack" style={{ gap: 12 }}>
            <div className="flex flex-wrap gap-3">
              {field("Tên sản phẩm", <input name="name" defaultValue={p.name} className={inputCls} required />)}
              {field("Slug (đường dẫn)", (
                <>
                  <input name="slug" defaultValue={p.slug} className={inputCls} disabled={isAnchor} />
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>
                    {isAnchor
                      ? "Sản phẩm neo của họ Boost — slug bị khoá vì hệ Boost tra cứu theo slug này."
                      : "Đổi slug là đổi luôn đường dẫn trang chi tiết của sản phẩm trên web."}
                  </span>
                </>
              ))}
            </div>
            <div className="flex flex-wrap gap-3">
              {field("Danh mục", (
                <select name="categoryId" defaultValue={p.categoryId ?? ""} className={inputCls}>
                  <option value="">— Không thuộc danh mục —</option>
                  {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              ))}
              {field("Hình thức giao", (
                <select name="fulfillment" defaultValue={p.fulfillment} className={inputCls}>
                  {FULFILLMENTS.map((f) => <option key={f.v} value={f.v}>{f.label}</option>)}
                </select>
              ))}
              {field("Màu nhận diện thẻ", (
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <input name="color" defaultValue={p.color} className={inputCls} style={{ width: 110 }} />
                  <span style={{ width: 22, height: 22, borderRadius: 6, background: p.color, border: "1px solid var(--line-soft)", display: "inline-block" }} />
                </span>
              ), false)}
              {field("Thứ tự hiện", <input name="sort" type="number" defaultValue={p.sort} className={inputCls} style={{ width: 110 }} />, false)}
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, paddingBottom: 10, fontSize: 13.5 }}>
                <label className="tk-sw"><input type="checkbox" name="active" defaultChecked={p.active} /><i /></label>
                Đang bán
              </span>
            </div>
            {field("Dòng mô tả ngắn (tagline)", <input name="tagline" defaultValue={p.tagline ?? ""} className={inputCls} />)}
          </div>
        </section>

        <section className="card">
          <div className="card-h"><h3>Ảnh sản phẩm</h3></div>
          <div className="card-b stack" style={{ gap: 12 }}>
            <DashImageField id="edit-cover" name="imageUrl" label="Ảnh bìa (tải lên, hoặc để AI tạo ở khối dưới)" defaultValue={p.imageUrl || ""} />
            <DashImageField id="edit-logo" name="logoUrl" label="Logo vuông (hiện ở thẻ trang chủ + danh sách đơn)" defaultValue={p.logoUrl || ""} />
          </div>
        </section>

        <section className="card">
          <div className="card-h"><h3>Nội dung</h3></div>
          <div className="card-b stack" style={{ gap: 12 }}>
            {field("Mô tả sản phẩm (hiện ở card Giới thiệu trang chi tiết)", (
              <textarea name="description" rows={8} defaultValue={p.description ?? ""} className={inputCls} />
            ))}
            {field("Ghi chú khi mua (hiện phía trên form mua)", (
              <textarea name="buyNote" rows={3} defaultValue={p.buyNote ?? ""} className={inputCls} />
            ))}
            <div className="flex flex-wrap gap-3">
              {field("Hướng dẫn sử dụng", <textarea name="usageGuide" rows={4} defaultValue={p.usageGuide ?? ""} className={inputCls} />)}
              {field("Thông tin bảo hành", <textarea name="warrantyInfo" rows={4} defaultValue={p.warrantyInfo ?? ""} className={inputCls} />)}
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-h"><h3>Nội dung tiếng Anh</h3><p>Trống = khách English thấy bản tiếng Việt tương ứng.</p></div>
          <div className="card-b stack" style={{ gap: 12 }}>
            <div className="flex flex-wrap gap-3">
              {field("Tên (EN)", <input name="nameEn" defaultValue={p.nameEn ?? ""} className={inputCls} />)}
              {field("Tagline (EN)", <input name="taglineEn" defaultValue={p.taglineEn ?? ""} className={inputCls} />)}
            </div>
            {field("Mô tả (EN)", <textarea name="descriptionEn" rows={6} defaultValue={p.descriptionEn ?? ""} className={inputCls} />)}
            {field("Ghi chú mua (EN)", <textarea name="buyNoteEn" rows={3} defaultValue={p.buyNoteEn ?? ""} className={inputCls} />)}
            <div className="flex flex-wrap gap-3">
              {field("Hướng dẫn dùng (EN)", <textarea name="usageGuideEn" rows={4} defaultValue={p.usageGuideEn ?? ""} className={inputCls} />)}
              {field("Bảo hành (EN)", <textarea name="warrantyInfoEn" rows={4} defaultValue={p.warrantyInfoEn ?? ""} className={inputCls} />)}
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-h"><h3>SEO</h3><p>Trống = tự động theo tên/mô tả sản phẩm.</p></div>
          <div className="card-b stack" style={{ gap: 12 }}>
            {field("Tiêu đề SEO", <input name="metaTitle" defaultValue={p.metaTitle ?? ""} className={inputCls} />)}
            {field("Mô tả SEO", <input name="metaDescription" defaultValue={p.metaDescription ?? ""} className={inputCls} />)}
          </div>
        </section>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button className={btnPrimary}>Lưu sản phẩm</button>
          <Link className={btnGhost} href="/tinklh/sanpham">Huỷ — về danh sách</Link>
        </div>
      </form>

      <section className="card">
        <div className="card-h"><h3>Bìa AI tự thiết kế</h3></div>
        <div className="card-b">
          <AiCoverButton productId={p.id} hasCover={!!p.imageUrl} initialJob={coverJob} />
          {coverDraft && (
            <div className="flex flex-wrap items-start gap-3" style={{ marginTop: 12 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={coverDraft} alt="Bìa AI nháp" style={{ width: 320, maxWidth: "100%", borderRadius: 10, border: "1px solid var(--line-soft)" }} />
              <div className="stack" style={{ gap: 8 }}>
                <span className="tag amber">Bìa AI mới — chưa áp dụng</span>
                <div className="flex flex-wrap gap-2">
                  <form action={applyAiCoverAction} className="inline">
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="ret" value={selfPath} />
                    <button className={btnPrimary}>Dùng bìa này</button>
                  </form>
                  <form action={discardAiCoverAction} className="inline">
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="ret" value={selfPath} />
                    <button className={btnGhost}>Bỏ bìa nháp</button>
                  </form>
                </div>
                <span className="text-xs text-slate-400">Bìa hiện tại vẫn đang dùng — chỉ thay khi bấm &quot;Dùng bìa này&quot;.</span>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="card" style={{ borderColor: "#f3c6c0" }}>
        <div className="card-h"><h3 style={{ color: "var(--red)" }}>Vùng nguy hiểm</h3></div>
        <div className="card-b" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <p style={{ margin: 0, fontSize: 13.5, color: "var(--muted)", flex: "1 1 320px", lineHeight: 1.55 }}>
            Xoá sản phẩm này khỏi shop. {orderCount > 0
              ? <>Sản phẩm đã có <b>{orderCount} đơn hàng</b> nên xoá sẽ chỉ <b>tắt bán</b> để giữ lịch sử đơn — không xoá cứng.</>
              : <>Sản phẩm chưa có đơn hàng nào nên sẽ <b>xoá hẳn</b> kèm {p.variants.length} gói — không khôi phục được.</>}
          </p>
          <DeleteProductButton
            productId={p.id}
            productName={p.name}
            orderCount={orderCount}
            variantCount={p.variants.length}
            ret={selfPath}
            big
          />
        </div>
      </section>
    </div>
  );
}

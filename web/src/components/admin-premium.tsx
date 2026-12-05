"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Modal, Switch } from "@/components/admin-catalog";
import { RichTextEditor, ImagesField } from "@/components/rich-editor";
import { ImageUpload } from "@/components/image-upload";
import { TranslateButton } from "@/components/translate-button";
import { adminSavePremiumCategory, adminDeletePremiumCategory, adminTogglePremiumCategory, adminSaveProduct, adminDeleteProduct, adminToggleProduct, adminSaveVariant, adminDeleteVariant, adminRoundVariantPrice, adminProviderCatalogSearch, adminProviderProductCycles, adminSetProductSource } from "@/app/actions/admin";
import { famToggleSyncProduct } from "@/app/actions/admin-families";
import { num, vnd, vndInput } from "@/lib/format";
import { useLang } from "@/components/lang";

const inp = "inp";
const lbl = "lbl";
const iconBtn = "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800";
const Pencil = () => (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /></svg>);
const Trash = () => (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6" /></svg>);

function slugify(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/* ================= DANH MỤC PREMIUM ================= */
export type PremiumCategoryDTO = { id: number; name: string; slug: string; description: string | null; icon: string | null; sort: number; active: boolean; metaTitle: string | null; metaDescription: string | null; productCount: number };

export function PremiumCategoryModal({ category, onClose }: { category?: PremiumCategoryDTO; onClose: () => void }) {
  const { t } = useLang();
  const c = category;
  const [name, setName] = useState(c?.name || "");
  const [slug, setSlug] = useState(c?.slug || "");
  const [slugTouched, setSlugTouched] = useState(!!c);
  return (
    <Modal title={c ? t("Chỉnh sửa Danh mục Premium") : t("Thêm Danh mục Premium Mới")} onClose={onClose}>
      <form action={adminSavePremiumCategory}>
        {c && <input type="hidden" name="id" value={c.id} />}
        <div className="space-y-4 px-6 py-5">
          <div>
            <label className={lbl}>{t("Tên danh mục *")}</label>
            <input name="name" required value={name} onChange={(e) => { setName(e.target.value); if (!slugTouched) setSlug(slugify(e.target.value)); }} className={inp} placeholder={t("Ví dụ: Xem phim & Giải trí")} />
          </div>
          <div>
            <label className={lbl}>Slug *</label>
            <input name="slug" required value={slug} onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} className={inp} placeholder="vi-du-xem-phim-giai-tri" />
          </div>
          <div><label className={lbl}>{t("Mô tả")}</label><textarea name="description" rows={2} defaultValue={c?.description || ""} className={inp} placeholder={t("Mô tả ngắn về danh mục...")} /></div>
          <div className="grid grid-cols-2 gap-4">
            <div><label className={lbl}>{t("Thứ tự hiển thị")}</label><input name="sort" type="number" defaultValue={c?.sort ?? 0} className={inp} /></div>
            <div>
              <label className={lbl}>{t("Trạng thái *")}</label>
              <select name="active" defaultValue={c ? (c.active ? "on" : "off") : "on"} className={inp}>
                <option value="on">{t("Đang hoạt động")}</option>
                <option value="off">{t("Tạm dừng")}</option>
              </select>
              {/* adminSavePremiumCategory đọc active === "on" từ checkbox — dùng hidden checkbox đồng bộ qua select ở dưới */}
            </div>
          </div>
          <div><label className={lbl}>{t("Icon danh mục")}</label><input name="icon" defaultValue={c?.icon || ""} className={inp} placeholder={t("Nhập ký tự icon hoặc URL ảnh...")} /></div>
          <details className="rounded-xl border border-slate-200 px-4 py-3" open={!!c && (!!c.metaTitle || !!c.metaDescription)}>
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">SEO</summary>
            <div className="mt-3 space-y-4">
              <div>
                <label className={lbl}>{t("Tiêu đề SEO")} <span className="font-normal text-slate-400">({t("tối đa 255 ký tự")})</span></label>
                <input name="metaTitle" defaultValue={c?.metaTitle || ""} maxLength={255} className={inp} placeholder={c?.name || ""} />
                <p className="mt-1 text-xs text-slate-400">{t("Hiện ở trang danh sách khi khách lọc theo danh mục này. Để trống = theo mặc định toàn web.")}</p>
              </div>
              <div>
                <label className={lbl}>{t("Mô tả SEO")} <span className="font-normal text-slate-400">({t("tối đa 320 ký tự")})</span></label>
                <textarea name="metaDescription" defaultValue={c?.metaDescription || ""} maxLength={320} rows={3} className={inp} placeholder={c?.description || ""} />
              </div>
            </div>
          </details>
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 px-6 py-4">
          <button type="button" onClick={onClose} className="btn-ghost btn-sm !px-5 !py-2.5">{t("Hủy")}</button>
          <button className="btn-primary px-5">{t("Lưu danh mục")}</button>
        </div>
      </form>
    </Modal>
  );
}

export function PremiumCategoriesClient({ categories }: { categories: PremiumCategoryDTO[] }) {
  const { t, td } = useLang();
  const [editing, setEditing] = useState<PremiumCategoryDTO | undefined>(undefined);
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="mb-4 flex justify-end">
        <button onClick={() => { setEditing(undefined); setOpen(true); }} className="btn-primary !px-4">{t("+ Thêm danh mục mới")}</button>
      </div>
      {open && <PremiumCategoryModal category={editing} onClose={() => setOpen(false)} />}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead><tr className="border-b border-slate-100"><th className="th">{t("Danh mục")}</th><th className="th">Slug</th><th className="th">{t("Số sản phẩm")}</th><th className="th">{t("Thứ tự")}</th><th className="th">{t("Trạng thái")}</th><th className="th text-right">{t("Thao tác")}</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {categories.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50/60">
                <td className="td"><span className="mr-2 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-sm font-bold text-slate-600">{c.icon || c.name.charAt(0)}</span><span className="font-bold text-slate-800">{c.name}</span></td>
                <td className="td text-slate-500">{c.slug}</td>
                <td className="td text-slate-600">{num(c.productCount)}</td>
                <td className="td text-slate-600">{c.sort}</td>
                <td className="td">
                  <form action={adminTogglePremiumCategory}>
                    <input type="hidden" name="id" value={c.id} />
                    <button className={`rounded-full px-2.5 py-1 text-xs font-bold ${c.active ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-500"}`}>{c.active ? t("Đang hoạt động") : t("Tạm dừng")}</button>
                  </form>
                </td>
                <td className="td">
                  <div className="flex items-center justify-end gap-1.5">
                    <button className={iconBtn} title={t("Sửa")} onClick={() => { setEditing(c); setOpen(true); }}><Pencil /></button>
                    <form action={adminDeletePremiumCategory} onSubmit={(e) => { if (!confirm(`${t("Xoá danh mục")} "${c.name}"?`)) e.preventDefault(); }}>
                      <input type="hidden" name="id" value={c.id} />
                      <button className={`${iconBtn} hover:!bg-rose-50 hover:!text-rose-600`} title={t("Xoá")}><Trash /></button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
            {categories.length === 0 && <tr><td colSpan={6} className="td py-10 text-center text-slate-400">{t("Chưa có danh mục nào.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ================= SẢN PHẨM & GÓI ================= */
export type PremiumVariantDTO = { id: number; name: string; price: number; cost: number; warrantyDays: number; providerCycle: number | null; providerId: number | null; providerGroup: string | null; providerItemId: string | null; deliveryType: string | null; outOfStock: boolean; stockQty: number | null; active: boolean; sort: number; stockAvailable: number; stockTotal: number; providerNote: string | null; detail: string | null; nameEn: string | null; detailEn: string | null };
export type PremiumProductDTO = {
  id: number; categoryId: number | null; categoryName: string; name: string; slug: string; tagline: string | null; description: string | null;
  color: string; fulfillment: string; providerId: number | null; providerProductId: string | null;
  buyNote: string | null; imageUrl: string | null; logoUrl: string | null; images: string[]; usageGuide: string | null; warrantyInfo: string | null;
  nameEn: string | null; taglineEn: string | null; descriptionEn: string | null; buyNoteEn: string | null; warrantyInfoEn: string | null; usageGuideEn: string | null;
  metaTitle: string | null; metaDescription: string | null;
  active: boolean; syncEnabled: boolean; sort: number; orderCount: number; variants: PremiumVariantDTO[];
};
export type PremiumProviderOpt = { id: number; name: string; driver: string; currency: string; exchangeRate: number };

export function ProductForm({ product, categories, providers, returnTo = "/admin/premium" }: { product?: PremiumProductDTO; categories: PremiumCategoryDTO[]; providers: PremiumProviderOpt[]; returnTo?: string }) {
  const { t } = useLang();
  const p = product;
  const [name, setName] = useState(p?.name || "");
  const [slug, setSlug] = useState(p?.slug || "");
  const [slugTouched, setSlugTouched] = useState(!!p);
  const [fulfillment, setFulfillment] = useState(p?.fulfillment || "MANUAL");
  const [metaTitle, setMetaTitle] = useState(p?.metaTitle || "");
  const [metaDescription, setMetaDescription] = useState(p?.metaDescription || "");
  // Chọn sản phẩm từ nguồn khi hình thức giao = API: mã phía NCC là state
  // để khung tìm kiếm bên dưới điền vào (vẫn gõ tay được). Đổi nhà cung cấp
  // thì mã cũ vô nghĩa — xoá kèm kết quả tìm và lựa chọn cũ.
  const [providerId, setProviderId] = useState(p?.providerId ? String(p.providerId) : "");
  const [providerProductId, setProviderProductId] = useState(p?.providerProductId || "");
  const selectedProvider = providers.find((pr) => String(pr.id) === providerId);
  // Có gắn nhà cung cấp thì sản phẩm tự đấu API, KHÔNG chọn hình thức giao
  // ở đây — riêng ThaTim: chọn sản phẩm/chu kỳ nguồn ở form Gói bán (lệnh
  // Tín 2026-11-13). Ô hình thức giao chỉ còn cho sản phẩm không gắn nguồn
  // (kho tự động / thủ công).
  const isStandardProvider = selectedProvider?.driver === "STANDARD";
  const hasProvider = !!selectedProvider;
  const effUi = hasProvider ? "API" : fulfillment;
  const changeProvider = (v: string) => {
    setProviderId(v);
    setProviderProductId("");
  };
  return (
    <form action={adminSaveProduct} className="space-y-4">
      {p && <input type="hidden" name="id" value={p.id} />}
      <input type="hidden" name="returnTo" value={returnTo} />
      <div className="card space-y-4 p-6">
          <div>
            <label className={lbl}>{t("Tên sản phẩm *")}</label>
            <input name="name" required value={name} onChange={(e) => { setName(e.target.value); if (!slugTouched) setSlug(slugify(e.target.value)); }} className={inp} placeholder={t("Ví dụ: Netflix Premium")} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={lbl}>Slug *</label>
              <input name="slug" required value={slug} onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} className={inp} placeholder="vi-du-netflix-premium" />
            </div>
            <div>
              <label className={lbl}>{t("Danh mục *")}</label>
              <select name="categoryId" required defaultValue={p?.categoryId || ""} className={inp}>
                <option value="" disabled>{t("Chọn danh mục")}</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div><label className={lbl}>{t("Thứ tự hiển thị")}</label><input name="sort" type="number" defaultValue={p?.sort ?? 0} className={inp} /></div>
            <div className="flex items-end pb-1"><Switch name="active" defaultChecked={p ? p.active : true} label={t("Trạng thái: Đang bán")} /></div>
          </div>
          <div><label className={lbl}>{t("Ảnh sản phẩm")}</label><ImagesField defaults={p?.images || []} /></div>
          <div><label className={lbl}>{t("Ảnh logo")}</label><ImageUpload name="logoUrl" defaultValue={p?.logoUrl || ""} stamp={false} previewClass="h-16 w-16" /><p className="mt-1 text-xs text-slate-400">{t("Ảnh vuông hiện ở thẻ sản phẩm ngoài trang chủ và trong danh sách đơn; để trống thì dùng ảnh sản phẩm đầu tiên.")}</p></div>
          <div><label className={lbl}>{t("Mô tả ngắn")}</label><textarea name="tagline" rows={2} defaultValue={p?.tagline || ""} className={inp} placeholder={t("Mô tả ngắn gọn về sản phẩm...")} /></div>
          <div><label className={lbl}>{t("Mô tả chi tiết")}</label><RichTextEditor name="description" defaultValue={p?.description} minHeight={160} /></div>
          <div><label className={lbl}>{t("Lưu ý khi mua")}</label><textarea name="buyNote" rows={2} defaultValue={p?.buyNote || ""} className={inp} placeholder={t("Các lưu ý quan trọng cho khách hàng...")} /></div>
      </div>
      <details className="card px-5 py-4" open={!!p && (p.fulfillment !== "MANUAL" || !!p.providerId || !!p.warrantyInfo || !!p.usageGuide)}>
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">{t("Cài đặt nâng cao: nguồn hàng, bảo hành")}</summary>
            <div className="mt-3 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={lbl}>{t("Nhà cung cấp")}</label>
                  <select name="providerId" value={providerId} onChange={(e) => changeProvider(e.target.value)} className={inp}>
                    <option value="">{t("Không gắn nguồn")}</option>
                    {providers.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
                  </select>
                </div>
                <div><label className={lbl}>{t("Màu nhận diện")}</label><input name="color" type="color" defaultValue={p?.color || "#3178fc"} className="h-10 w-full cursor-pointer rounded-lg border border-slate-300 bg-white px-1.5 py-1" /></div>
              </div>
              {hasProvider ? (
                <>
                  <input type="hidden" name="fulfillment" value="API" />
                  {isStandardProvider ? (
                    <>
                      <input type="hidden" name="providerProductId" value={providerProductId} />
                      <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700">
                        {t("Đấu API qua")} {selectedProvider?.name} — {t("mở Gói bán của sản phẩm để tìm và chọn các gói từ nguồn.")}
                      </p>
                    </>
                  ) : (
                    <div><label className={lbl}>{t("ID sản phẩm tại NCC")}</label><input name="providerProductId" value={providerProductId} onChange={(e) => { setProviderProductId(e.target.value); }} className={inp} placeholder={t("Chọn từ nguồn bên dưới hoặc gõ mã")} /></div>
                  )}
                </>
              ) : (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className={lbl}>{t("Hình thức giao")}</label>
                    <select name="fulfillment" value={fulfillment} onChange={(e) => setFulfillment(e.target.value)} className={inp}>
                      <option value="AUTO_STOCK">{t("Kho tự động (giao ngay)")}</option>
                      <option value="MANUAL">{t("Thủ công (nâng cấp chính chủ)")}</option>
                      <option value="API">{t("Đấu API nhà cung cấp")}</option>
                    </select>
                  </div>
                  {fulfillment === "API" && (
                    <div><label className={lbl}>{t("ID sản phẩm tại NCC")}</label><input name="providerProductId" value={providerProductId} onChange={(e) => { setProviderProductId(e.target.value); }} className={inp} placeholder={t("Chọn từ nguồn bên dưới hoặc gõ mã")} /></div>
                  )}
                </div>
              )}
              <div><label className={lbl}>{t("Thông tin bảo hành")}</label><RichTextEditor name="warrantyInfo" defaultValue={p?.warrantyInfo} minHeight={100} /></div>
              <div><label className={lbl}>{t("Hướng dẫn sử dụng")}</label><RichTextEditor name="usageGuide" defaultValue={p?.usageGuide} minHeight={100} /></div>
              {/* Trường tuỳ chỉnh KHÔNG còn ở form sản phẩm — định nghĩa theo
                  từng GÓI trong form Gói bán (lệnh Tín 2026-11-13). */}
            </div>
          </details>
      <details className="card px-5 py-4" open={!!p && (!!p.metaTitle || !!p.metaDescription)}>
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">SEO</summary>
            <div className="mt-3 space-y-4">
              <div>
                <label className={lbl}>{t("Tiêu đề SEO")} <span className="font-normal text-slate-400">({metaTitle.length}/255)</span></label>
                <input name="metaTitle" value={metaTitle} onChange={(e) => setMetaTitle(e.target.value)} maxLength={255} className={inp} placeholder={p?.name || ""} />
                <p className="mt-1 text-xs text-slate-400">{t("Để trống = tự động dùng tên sản phẩm.")}</p>
              </div>
              <div>
                <label className={lbl}>{t("Mô tả SEO")} <span className="font-normal text-slate-400">({metaDescription.length}/320)</span></label>
                <textarea name="metaDescription" value={metaDescription} onChange={(e) => setMetaDescription(e.target.value)} maxLength={320} rows={3} className={inp} placeholder={p?.tagline || ""} />
                <p className="mt-1 text-xs text-slate-400">{t("Để trống = tự động dùng mô tả ngắn của sản phẩm.")}</p>
              </div>
            </div>
          </details>
      <details className="card px-5 py-4" open={!!p && (!!p.nameEn || !!p.taglineEn || !!p.descriptionEn || !!p.buyNoteEn || !!p.warrantyInfoEn || !!p.usageGuideEn)}>
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">{t("Nội dung tiếng Anh (English)")}</summary>
            <div className="mt-3 space-y-4">
              <TranslateButton pairs={[{ from: "name", to: "nameEn" }, { from: "tagline", to: "taglineEn" }, { from: "description", to: "descriptionEn" }, { from: "buyNote", to: "buyNoteEn" }, { from: "warrantyInfo", to: "warrantyInfoEn" }, { from: "usageGuide", to: "usageGuideEn" }]} />
              <div><label className={lbl}>{t("Tên sản phẩm (English)")}</label><input name="nameEn" defaultValue={p?.nameEn || ""} className={inp} placeholder={p?.name || ""} /></div>
              <div><label className={lbl}>{t("Mô tả ngắn (English)")}</label><textarea name="taglineEn" rows={2} defaultValue={p?.taglineEn || ""} className={inp} /></div>
              <div><label className={lbl}>{t("Mô tả chi tiết (English)")}</label><RichTextEditor name="descriptionEn" defaultValue={p?.descriptionEn} minHeight={140} /></div>
              <div><label className={lbl}>{t("Lưu ý khi mua (English)")}</label><textarea name="buyNoteEn" rows={2} defaultValue={p?.buyNoteEn || ""} className={inp} /></div>
              <div><label className={lbl}>{t("Thông tin bảo hành (English)")}</label><RichTextEditor name="warrantyInfoEn" defaultValue={p?.warrantyInfoEn} minHeight={100} /></div>
              <div><label className={lbl}>{t("Hướng dẫn sử dụng (English)")}</label><RichTextEditor name="usageGuideEn" defaultValue={p?.usageGuideEn} minHeight={100} /></div>
            </div>
          </details>
      <div className="flex items-center justify-between px-1">
        <Link href={returnTo} className="btn-ghost btn-sm !px-5 !py-2.5">{t("Hủy")}</Link>
        <button className="btn-primary px-5">{t("Lưu sản phẩm")}</button>
      </div>
    </form>
  );
}

const PROVIDER_GROUPS = ["gamekeys", "giftcards", "manual", "telegram_stars", "telegram_premium", "steam_topup", "steam_gift"];

type SourceCycle = { cycle: number; label: string | null; priceRaw: number; note: string | null };
type SourceProduct = { id: string; name: string; category: string; cycles: SourceCycle[] };

export function VariantsModal({ product, onClose, providers = [], returnTo = "/admin/premium", vndRate = 0 }: { product: PremiumProductDTO; onClose: () => void; providers?: PremiumProviderOpt[]; returnTo?: string; vndRate?: number }) {
  const { t, td } = useLang();
  const small = "inp";
  // Tìm gói từ nguồn (lệnh Tín 2026-11-13 tối): sản phẩm gắn NCC chuẩn kiểu
  // ThaTim thì gói bán chọn từ catalog nguồn — bước 1 gắn sản phẩm nguồn
  // (lưu vào sản phẩm), bước 2 bấm chu kỳ để điền sẵn form thêm gói.
  const srcProvider = providers.find((pr) => pr.id === product.providerId) || null;
  const isStandardSrc = srcProvider?.driver === "STANDARD";
  const [srcPid, setSrcPid] = useState(product.providerProductId || "");
  const [srcName, setSrcName] = useState("");
  const [fQ, setFQ] = useState("");
  const [fBusy, setFBusy] = useState(false);
  const [fError, setFError] = useState("");
  const [fNote, setFNote] = useState("");
  const [fProducts, setFProducts] = useState<SourceProduct[] | null>(null);
  const [fCycles, setFCycles] = useState<SourceCycle[] | null>(null);
  const [fPicked, setFPicked] = useState("");
  const [addName, setAddName] = useState("");
  const [addPrice, setAddPrice] = useState("");
  const [addCycle, setAddCycle] = useState("");
  // Ghi chú của option nguồn đang chọn (nhiều option trùng thời hạn chỉ khác
  // nhau ở ghi chú này) — lưu vào providerNote của gói khi thêm.
  const [addNote, setAddNote] = useState("");
  const [addDetail, setAddDetail] = useState("");
  const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const [pickedKey, setPickedKey] = useState("");
  // Giá nguồn -> chuỗi VNĐ điền vào ô giá (GĐ3: tiền lõi là VNĐ):
  // nguồn VNĐ giữ nguyên số; nguồn USD quy theo tỉ giá TRUNG TÂM ở
  // Quản lý tiền tệ; chưa có tỉ giá thì không tự điền, admin nhập tay.
  const toVndStr = (raw: number) => {
    if (!srcProvider || srcProvider.currency === "VND") return String(Math.round(raw));
    if (!(vndRate > 0)) return "";
    return vndInput(Math.round(raw * vndRate));
  };
  const fmtSrc = (raw: number) => `${raw.toLocaleString("vi-VN")} ${srcProvider?.currency || ""}`;
  const loadCycles = async (pid: string) => {
    if (!srcProvider) return;
    setFBusy(true); setFError("");
    try {
      const r = await adminProviderProductCycles(srcProvider.id, pid);
      if (!r.ok) { setFError(r.error); setFCycles(null); return; }
      setSrcName(r.name);
      setFCycles(r.cycles);
    } catch { setFError(t("Không gọi được nhà cung cấp")); }
    finally { setFBusy(false); }
  };
  const autoLoaded = useRef(false);
  useEffect(() => {
    if (isStandardSrc && srcPid && !autoLoaded.current) { autoLoaded.current = true; void loadCycles(srcPid); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const searchSourceProducts = async () => {
    if (!srcProvider || fBusy) return;
    setFBusy(true); setFError(""); setFNote("");
    try {
      const r = await adminProviderCatalogSearch(srcProvider.id, fQ);
      if (!r.ok) { setFError(r.error); setFProducts(null); return; }
      setFProducts(r.items.map((it) => ({ id: it.id, name: it.name, category: it.category, cycles: it.cycles })));
      if (r.total > r.items.length) setFNote(t("Hiện 50 kết quả đầu trong tổng số khớp — gõ thêm từ khoá để thu hẹp."));
    } catch { setFError(t("Không gọi được nhà cung cấp")); setFProducts(null); }
    finally { setFBusy(false); }
  };
  const pickSourceProduct = async (it: SourceProduct) => {
    if (!srcProvider || fBusy) return;
    setFBusy(true); setFError("");
    try {
      const r = await adminSetProductSource(product.id, srcProvider.id, it.id);
      if (!r.ok) { setFError(r.error); return; }
      setSrcPid(it.id); setSrcName(it.name); setFCycles(it.cycles); setFProducts(null);
      setFNote(t("Đã gắn sản phẩm nguồn — chọn chu kỳ bên dưới để điền vào form thêm gói."));
    } catch { setFError(t("Không gắn được sản phẩm nguồn")); }
    finally { setFBusy(false); }
  };
  const pickSourceCycle = (c: SourceCycle) => {
    const usdStr = toVndStr(c.priceRaw);
    setAddCycle(String(c.cycle));
    setAddName(c.label || `${c.cycle} tháng`);
    if (!addPrice) setAddPrice(usdStr);
    setAddNote(c.note || "");
    setAddDetail(c.note ? `<p>${escHtml(c.note)}</p>` : "");
    setPickedKey(`${c.cycle}|${c.priceRaw}|${c.note || ""}`);
    setFPicked(`${c.label || `${c.cycle} tháng`} · ${fmtSrc(c.priceRaw)}${c.note ? ` — ${c.note}` : ""}`);
  };
  const changeSourceProduct = () => { setSrcPid(""); setSrcName(""); setFCycles(null); setFProducts(null); setFPicked(""); setFNote(""); setFError(""); setAddNote(""); setAddDetail(""); setPickedKey(""); };
  // Ô nhập có nhãn nhỏ phía trên — form gói trước đây chỉ có placeholder nên
  // nhìn tùm lum (lệnh Tín 2026-11-13: dọn lại chỗ thêm gói cho gọn).
  const fld = (label: string, children: ReactNode) => (
    <label className="block min-w-0">
      <span className="mb-1 block text-[11px] font-semibold text-slate-500">{label}</span>
      {children}
    </label>
  );
  const monthLabel = (m: number) => (m > 0 && m % 12 === 0 ? `${m / 12} ${t("năm")}` : `${m} ${t("tháng")}`);
  // Dòng đấu nguồn của một gói đã lưu (lệnh Tín 2026-11-13: thêm gói rồi
  // phải hiện rõ nó đấu với gói nào bên nguồn).
  const mapTextFor = (v: PremiumVariantDTO): { text: string; warn: boolean } | null => {
    if (v.providerGroup || v.providerItemId) return { warn: false, text: `${t("Đấu với gói nguồn")}: ${[v.providerGroup, v.providerItemId].filter(Boolean).join(" · ")}` };
    if (isStandardSrc || product.providerProductId) {
      if (v.providerCycle) return { warn: false, text: `${t("Đấu với gói nguồn")}: ${srcName || `#${product.providerProductId}`} · ${monthLabel(v.providerCycle)}${v.providerNote ? ` · ${v.providerNote}` : ""}` };
      return { warn: true, text: t("Chưa đấu chu kỳ nguồn") };
    }
    return null;
  };
  // Ánh xạ NCC theo gói (FIX7 E2) — đồng bộ nguồn ghi sẵn các trường này; nay
  // admin sửa tay được để tự dựng sản phẩm API hoặc gỡ ánh xạ. Nhóm có
  // datalist gợi ý các nhóm chuẩn, vẫn gõ tự do được. Nằm trong khối gập
  // "Đấu nguồn & tuỳ chọn thêm" của mỗi form gói.
  const mapRow = (v?: PremiumVariantDTO) => (
    <div className="flex flex-wrap items-end gap-2">
      <label className="block">
        <span className="mb-1 block text-[11px] font-semibold text-slate-500">{t("NCC của gói")}</span>
        <select name="providerId" defaultValue={v?.providerId ?? ""} className={`${small} !w-auto`}>
          <option value="">{t("Không thuộc NCC")}</option>
          {providers.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
        </select>
      </label>
      {fld(t("Nhóm NCC của gói"), <input name="providerGroup" defaultValue={v?.providerGroup ?? ""} list={`pgroups-${product.id}`} className={`${small} !w-44`} placeholder="providerGroup" />)}
      {fld(t("ID gói tại NCC"), <input name="providerItemId" defaultValue={v?.providerItemId ?? ""} className={`${small} !w-40`} placeholder="providerItemId" />)}
      <datalist id={`pgroups-${product.id}`}>{PROVIDER_GROUPS.map((g) => <option key={g} value={g} />)}</datalist>
    </div>
  );
  // Khối gập chung: chu kỳ nguồn + thứ tự + giao hàng + kho + ánh xạ NCC.
  const extraOptions = (v?: PremiumVariantDTO) => (
    <details className="mt-2.5">
      <summary className="cursor-pointer text-xs font-semibold text-slate-500">{t("Đấu nguồn & tuỳ chọn thêm")}</summary>
      <div className="mt-2 space-y-2.5 rounded-lg bg-slate-50 p-2.5">
        <div className="flex flex-wrap items-end gap-2">
          {fld(t("Chu kỳ NCC (tháng)"), v
            ? <input name="providerCycle" type="number" min={0} defaultValue={v.providerCycle ?? ""} className={`${small} !w-36`} />
            : <input name="providerCycle" type="number" min={0} value={addCycle} onChange={(e) => setAddCycle(e.target.value)} className={`${small} !w-36`} />)}
          {fld(t("Thứ tự"), <input name="sort" type="number" defaultValue={v ? v.sort : 0} className={`${small} !w-24`} />)}
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-slate-500">{t("Loại giao hàng")}</span>
            <select name="deliveryType" defaultValue={v?.deliveryType ?? ""} className={`${small} !w-auto`}>
              <option value="">{t("Mặc định theo hình thức giao")}</option>
              <option value="FAST">{t("Giao nhanh")}</option>
              <option value="SLOW">{t("Giao chậm")}</option>
            </select>
          </label>
          {product.fulfillment !== "AUTO_STOCK" && (
            <>
              {fld(t("Số lượng kho"), <input name="stockQty" type="number" min={0} defaultValue={v?.stockQty ?? ""} className={`${small} !w-36`} placeholder={t("Trống = không giới hạn")} />)}
              <label className="flex items-center gap-2 pb-1.5 text-sm text-slate-600"><input type="checkbox" name="outOfStock" defaultChecked={v?.outOfStock ?? false} className="h-4 w-4" /> {t("Hết hàng (chặn đặt)")}</label>
            </>
          )}
        </div>
        {mapRow(v)}
      </div>
    </details>
  );
  return (
    <Modal title={`${t("Gói bán")} — ${product.name}`} onClose={onClose} wide>
      <div className="max-h-[66vh] overflow-y-auto px-6 py-5">
        <div className="space-y-3">
          {product.variants.map((v) => {
            const mapInfo = mapTextFor(v);
            return (
            <form key={v.id} action={adminSaveVariant} className="rounded-xl border border-slate-200 p-3">
              <input type="hidden" name="id" value={v.id} />
              <input type="hidden" name="productId" value={product.id} />
              <input type="hidden" name="returnTo" value={returnTo} />
              {mapInfo && (
                <div className={`mb-2.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${mapInfo.warn ? "bg-amber-50 text-amber-700" : "bg-brand-50 text-brand-700"}`}>{mapInfo.text}</div>
              )}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {fld(t("Tên gói"), <input name="name" defaultValue={v.name} className={small} placeholder={t("Tên gói")} />)}
                {fld(t("Giá bán (VNĐ)"), <input name="price" type="number" min={0} step={1} defaultValue={vndInput(v.price)} className={small} placeholder={t("Giá bán")} />)}
                {fld(t("BH (ngày)"), <input name="warrantyDays" type="number" min={0} defaultValue={v.warrantyDays} className={small} placeholder={t("BH (ngày)")} />)}
              </div>
              <div className="mt-2.5">
                {fld(t("Tên gói (English)"), <input name="nameEn" defaultValue={v.nameEn ?? ""} className={`${small} w-full`} placeholder={v.name} />)}
              </div>
              <div className="mt-2.5">
                {fld(t("Thông tin gói"), <RichTextEditor name="detail" defaultValue={v.detail ?? (v.providerNote ? `<p>${escHtml(v.providerNote)}</p>` : "")} minHeight={110} />)}
                <p className="mt-1 text-[11px] leading-snug text-slate-400">{t("Thông tin riêng của gói này, hiện ở card dropdown \"Thông tin gói\" trên trang sản phẩm khi khách chọn gói. Để trống = không hiện card cho gói này.")}</p>
              </div>
              <div className="mt-2.5">
                {fld(t("Thông tin gói (English)"), <RichTextEditor name="detailEn" defaultValue={v.detailEn ?? ""} minHeight={110} />)}
              </div>
              <div className="mt-2.5">
                <TranslateButton pairs={[{ from: "name", to: "nameEn" }, { from: "detail", to: "detailEn" }]} />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" name="active" defaultChecked={v.active} className="h-4 w-4" /> {t("Đang bán")}</label>
                <button className="btn-primary btn-sm">{t("Lưu")}</button>
                <button formAction={adminRoundVariantPrice} title={t("Làm tròn giá bán về số nguyên đô gần nhất")} className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-200">{t("Làm tròn giá")}</button>
                <button formAction={adminDeleteVariant} onClick={(e) => { if (!confirm(`${t("Xoá gói")} "${v.name}"?`)) e.preventDefault(); }} className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-100">{t("Xoá gói")}</button>
                {product.fulfillment === "AUTO_STOCK"
                  ? <span className="text-xs text-slate-400">{`${t("Kho:")} ${v.stockAvailable}/${v.stockTotal}`}</span>
                  : <span className="text-xs text-slate-400">{v.stockQty == null ? t("Kho: không giới hạn") : `${t("Kho:")} ${v.stockQty}`}</span>}
              </div>
              {extraOptions(v)}
            </form>
            );
          })}
          {product.variants.length === 0 && <div className="py-4 text-center text-sm text-slate-400">{t("Chưa có gói nào — thêm gói đầu tiên ở dưới.")}</div>}
        </div>
        <div className="mt-4 border-t border-slate-100 pt-4">
          <div className="mb-2 text-sm font-bold text-slate-700">{t("Thêm gói mới")}</div>
          {isStandardSrc && (
            <div className="mb-3 rounded-xl border border-dashed border-brand-200 bg-brand-50/40 p-3">
              <div className="text-[11px] font-bold uppercase tracking-wide text-brand-700">{t("Tìm gói từ nguồn")} — {srcProvider?.name}</div>
              {!srcPid ? (
                <>
                  <p className="mt-1.5 text-xs text-slate-400">{t("Tìm và chọn sản phẩm nguồn trước — các chu kỳ của nó sẽ thành các gói bán.")}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input value={fQ} onChange={(e) => setFQ(e.target.value)} placeholder={t("Tìm theo tên trong catalog của nhà cung cấp...")} className={`${inp} min-w-[200px] flex-1 !py-2 text-[13px]`}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void searchSourceProducts(); } }} />
                    <button type="button" onClick={() => void searchSourceProducts()} disabled={fBusy} className="btn-primary btn-row !px-3.5 disabled:opacity-50">{fBusy ? t("Đang gọi...") : t("Tìm")}</button>
                  </div>
                  {fProducts && (
                    fProducts.length === 0
                      ? <p className="mt-2 text-xs text-slate-400">{t("Không có sản phẩm nào khớp trong catalog của nhà cung cấp.")}</p>
                      : (
                        <div className="mt-2 max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                          {fProducts.map((it) => (
                            <button key={it.id} type="button" onClick={() => void pickSourceProduct(it)} disabled={fBusy}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left transition hover:bg-brand-50 disabled:opacity-50">
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-bold text-slate-800">{it.name}</span>
                                <span className="block text-[11px] text-slate-400">{t("Mã")}: {it.id} · {it.category} · {it.cycles.length} {t("chu kỳ")}</span>
                              </span>
                              {it.cycles[0] && <span className="shrink-0 text-[12px] font-bold text-slate-500">{fmtSrc(it.cycles[0].priceRaw)}</span>}
                            </button>
                          ))}
                        </div>
                      )
                  )}
                </>
              ) : (
                <>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="font-semibold text-slate-600">{t("Sản phẩm nguồn")}: {srcName || srcPid} ({t("mã")} {srcPid})</span>
                    <button type="button" onClick={changeSourceProduct} className="font-semibold text-brand-600 hover:text-brand-700">{t("Đổi sản phẩm nguồn")}</button>
                    {!fCycles && !fBusy && <button type="button" onClick={() => void loadCycles(srcPid)} className="font-semibold text-brand-600 hover:text-brand-700">{t("Tải các chu kỳ")}</button>}
                  </div>
                  {fBusy && <p className="mt-1.5 text-xs text-slate-400">{t("Đang gọi nhà cung cấp...")}</p>}
                  {fCycles && (
                    fCycles.length === 0
                      ? <p className="mt-2 text-xs text-slate-400">{t("Sản phẩm nguồn không có chu kỳ nào.")}</p>
                      : (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {fCycles.map((c, i) => (
                            <button key={`${c.cycle}-${c.priceRaw}-${i}`} type="button" onClick={() => pickSourceCycle(c)} title={c.note || undefined}
                              className={`max-w-[280px] rounded-lg border px-3 py-1.5 text-left transition ${pickedKey === `${c.cycle}|${c.priceRaw}|${c.note || ""}` ? "border-brand-500 bg-brand-50 text-brand-700" : "border-brand-200 bg-white text-slate-700 hover:bg-brand-50"}`}>
                              <span className="block text-xs font-semibold">{c.label || `${c.cycle} tháng`} · {fmtSrc(c.priceRaw)}</span>
                              {c.note && <span className="mt-0.5 block truncate text-[11px] font-normal text-slate-400">{c.note}</span>}
                            </button>
                          ))}
                        </div>
                      )
                  )}
                  {fPicked && (
                    <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                      {t("Đã chọn gói nguồn")}: {fPicked} — {t("đã điền vào form thêm gói bên dưới, kiểm tra giá rồi bấm Thêm gói.")}
                    </p>
                  )}
                </>
              )}
              {fError && <p className="mt-1.5 text-xs font-semibold text-rose-600">{fError}</p>}
              {fNote && <p className="mt-1.5 text-xs text-slate-400">{fNote}</p>}
            </div>
          )}
          <form action={adminSaveVariant} className="rounded-xl border border-dashed border-slate-300 p-3">
            <input type="hidden" name="productId" value={product.id} />
            <input type="hidden" name="returnTo" value={returnTo} />
            {isStandardSrc && srcPid && addCycle && (
              <div className="mb-2.5 rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs font-semibold text-brand-700">
                {t("Đấu với gói nguồn")}: {srcName || `#${srcPid}`} · {addName}{addNote ? ` · ${addNote}` : ""}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {fld(t("Tên gói"), <input name="name" required value={addName} onChange={(e) => setAddName(e.target.value)} className={small} placeholder={t("Tên gói (VD: 1 Tháng)")} />)}
              {fld(t("Giá bán"), <input name="price" type="number" min={0} step="0.01" required value={addPrice} onChange={(e) => setAddPrice(e.target.value)} className={small} placeholder={t("Giá bán")} />)}
              {fld(t("BH (ngày)"), <input name="warrantyDays" type="number" min={0} className={small} placeholder={t("BH (ngày)")} />)}
            </div>
            <div className="mt-2.5">
              {fld(t("Tên gói (English)"), <input name="nameEn" className={`${small} w-full`} placeholder={t("Tên gói (VD: 1 Tháng)")} />)}
            </div>
            <div className="mt-2.5">
              {fld(t("Thông tin gói"), <RichTextEditor key={addDetail} name="detail" defaultValue={addDetail} minHeight={110} />)}
              <p className="mt-1 text-[11px] leading-snug text-slate-400">{t("Thông tin riêng của gói này, hiện ở card dropdown \"Thông tin gói\" trên trang sản phẩm khi khách chọn gói. Để trống = không hiện card cho gói này.")}</p>
            </div>
            <input type="hidden" name="providerNote" value={addNote} />
            <div className="mt-2.5">
              {fld(t("Thông tin gói (English)"), <RichTextEditor name="detailEn" defaultValue="" minHeight={110} />)}
            </div>
            <div className="mt-2.5">
              <TranslateButton pairs={[{ from: "name", to: "nameEn" }, { from: "detail", to: "detailEn" }]} />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" name="active" defaultChecked className="h-4 w-4" /> {t("Đang bán")}</label>
              <button className="btn-primary btn-sm ml-auto">{t("+ Thêm gói")}</button>
            </div>
            {extraOptions()}
          </form>
          <div className="mt-4 flex items-center justify-between">
            <Link href="/admin/kho-premium" className="text-sm font-semibold text-brand-600 hover:text-brand-700">{t("Mở Kho tài khoản để nhập kho →")}</Link>
            <button type="button" onClick={onClose} className="btn-ghost btn-sm !px-5 !py-2.5">{t("Đóng")}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function ProductsClient({ products, categories, providers, returnTo = "/admin/premium", filterForm, pager, vndRate = 0 }: { products: PremiumProductDTO[]; categories: PremiumCategoryDTO[]; providers: PremiumProviderOpt[]; returnTo?: string; filterForm?: React.ReactNode; pager?: React.ReactNode; vndRate?: number }) {
  const { t, td } = useLang();
  const [variantFor, setVariantFor] = useState<PremiumProductDTO | null>(null);
  const range = (values: number[]) => {
    if (!values.length) return "—";
    const min = Math.min(...values);
    const max = Math.max(...values);
    return min === max ? vnd(min) : `${vnd(min)} – ${vnd(max)}`;
  };
  return (
    <>
      {/* Hàng thao tác + MỘT thẻ duy nhất chứa form lọc và bảng — đồng bộ
          đúng khuôn trang Sản phẩm Discord (lệnh Tín 2026-11-17 tối). */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Link href="/admin/premium/san-pham/new" className="btn-primary !px-4">{t("+ Thêm sản phẩm")}</Link>
        <Link href="/admin/kho-premium" className="btn-ghost !px-4">{t("Kho tài khoản")}</Link>
      </div>
      {variantFor && <VariantsModal product={variantFor} providers={providers} returnTo={returnTo} vndRate={vndRate} onClose={() => setVariantFor(null)} />}
      <div className="card overflow-hidden">
        {filterForm}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px]">
            <thead><tr className="border-b border-slate-100 text-left"><th className="th">{t("Sản phẩm")}</th><th className="th">{t("Danh mục")}</th><th className="th">{t("Giá bán")}</th><th className="th">{t("Trạng thái")}</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((p) => {
                const anyVariantActive = p.variants.some((v) => v.active);
                return (
                  <tr key={p.id} className="hover:bg-slate-50/60">
                    <td className="td">
                      <div className="flex items-center gap-3">
                        {(p.logoUrl || p.imageUrl)
                          ? <img src={p.logoUrl || p.imageUrl || ""} alt="" className="h-11 w-11 flex-none rounded-[10px] object-cover" />
                          : <span className="flex h-11 w-11 flex-none items-center justify-center rounded-[10px] text-sm font-extrabold text-white" style={{ background: p.color }}>{p.name.charAt(0)}</span>}
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-slate-800">{p.name}</div>
                          <div className="truncate text-xs text-slate-400">{p.slug} · {p.variants.length} {t("gói")} · {num(p.orderCount)} {t("đơn")}</div>
                        </div>
                      </div>
                    </td>
                    <td className="td text-slate-600">{p.categoryName}</td>
                    <td className="td"><span className="font-semibold text-slate-800">{range(p.variants.map((v) => v.price))}</span></td>
                    <td className="td">
                      {!p.active
                        ? <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-500">{t("Đã tắt")}</span>
                        : anyVariantActive
                          ? <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-600">{t("Đang bật")}</span>
                          : <span className="inline-flex rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-600">{t("Ngừng bán")}</span>}
                    </td>
                    <td className="td">
                      <div className="flex items-center justify-end gap-2">
                        <span className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-400">{t("Đồng bộ")}</span>
                          <form action={famToggleSyncProduct}>
                            <input type="hidden" name="id" value={p.id} />
                            <input type="hidden" name="on" value={p.syncEnabled ? "0" : "1"} />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <button title={p.syncEnabled ? t("Đang cho đồng bộ — bấm để tắt, đồng bộ sẽ bỏ qua sản phẩm này") : t("Đã tắt đồng bộ — bấm để bật lại")} className={`relative block h-5 w-9 rounded-full transition ${p.syncEnabled ? "bg-brand-600" : "bg-slate-300"}`}>
                              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white ${p.syncEnabled ? "right-0.5" : "left-0.5"}`} />
                            </button>
                          </form>
                        </span>
                        <form action={adminToggleProduct}>
                          <input type="hidden" name="id" value={p.id} />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <button title={p.active ? t("Tắt sản phẩm") : t("Bật sản phẩm")} className={`relative block h-5 w-9 rounded-full transition ${p.active ? "bg-brand-600" : "bg-slate-300"}`}>
                            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white ${p.active ? "right-0.5" : "left-0.5"}`} />
                          </button>
                        </form>
                        <button className="btn-ghost btn-sm" onClick={() => setVariantFor(p)}>{t("Gói bán")}</button>
                        <Link href={`/admin/premium/san-pham/${p.id}`} className="btn-ghost btn-sm">{t("Sửa")}</Link>
                        <form action={adminDeleteProduct} onSubmit={(e) => { if (!confirm(`${t("Xoá sản phẩm")} "${p.name}"?`)) e.preventDefault(); }}>
                          <input type="hidden" name="id" value={p.id} />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <button className={`${iconBtn} hover:!bg-rose-50 hover:!text-rose-600`} title={t("Xoá")}><Trash /></button>
                        </form>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {products.length === 0 && <tr><td colSpan={6} className="td py-10 text-center text-slate-400">{t("Chưa có sản phẩm nào khớp bộ lọc.")}</td></tr>}
            </tbody>
          </table>
        </div>
        {pager}
      </div>
    </>
  );
}

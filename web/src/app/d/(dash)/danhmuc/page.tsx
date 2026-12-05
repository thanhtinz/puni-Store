import Link from "next/link";
import { requireDashSession } from "@/lib/discord-dash";
import { prisma } from "@/lib/db";
import { getHomeSections, HOME_SECTIONS_KEY, type HomeCatSection } from "@/lib/home-sections";
import { getSettings } from "@/lib/settings";
import { DashFlash, DashHead, btnPrimary, inputCls, labelCls } from "../ui";
import { DashPager } from "../pager";
import { CollapseTools } from "../collapse-tools";
import {
  deleteWebCategoryAction, saveWebCategoryAction, toggleWebCategoryAction,
} from "./actions";

export const dynamic = "force-dynamic";

const COLLECTION_SLUG = /^(cc|ss)-/;
const PAGE_SIZE = 25;

/**
 * DANH MỤC SẢN PHẨM (/tinklh/danhmuc) — nhà DUY NHẤT tạo/sửa/
 * xoá danh mục. Premium / Boost / Trang trí là LOẠI (type)
 * sản phẩm — KHÔNG phải danh mục; danh mục là nhóm do shop tự
 * tạo và sản phẩm thuộc loại nào cũng gán vào được.
 *
 * HỢP NHẤT CATALOG (Tín chốt 2026-12-04 21:15): danh mục là
 * MỘT hệ duy nhất (PremiumCategory, DB web) dùng chung cho cả
 * web + bot Discord + Mini App. Họ danh mục catalog cũ ở DB
 * bot đã di trú sang đây và ngừng quản lý (bảng cũ giữ INERT).
 *
 * GÁN sản phẩm vào danh mục KHÔNG làm ở trang này (Tín lệnh
 * 2026-12-04 20:31 — đã gỡ khối gán): danh mục được CHỌN
 * ngay trong form tạo/sửa sản phẩm ở trang Sản phẩm, hệ
 * thống tự xếp sản phẩm vào danh mục đã chọn.
 *
 * TRÌNH BÀY (đối chiếu ShopKey/CMSNT 2026-12-04): mỗi danh
 * mục = 1 THẺ GỌN — hàng header (icon · tên · slug · số sản
 * phẩm · switch · nút Sửa/Xoá có màu + có chữ), bấm Sửa mới
 * mở form trong thẻ; form thêm thu sau nút "+ Thêm" cùng
 * hàng tiêu đề. Không đoạn văn giải thích trên trang.
 *
 * PHÂN TRANG Ở SERVER (Tín lệnh 2026-12-04 22:22): danh
 * sách thẻ cắt 25 mục/trang theo query param ?page= —
 * tải lại trang không mất vị trí; tổng số mục + trang
 * hiện tại hiện ở cuối danh sách.
 */
export default async function DanhMucPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const session = await requireDashSession();
  if (!session.isSuper) {
    return (
      <div>
        <DashHead title="Danh mục sản phẩm" desc="Trang này chỉ dành cho chủ shop." />
      </div>
    );
  }
  const sp = await searchParams;
  const pageReq = Math.max(1, parseInt(sp.page || "1") || 1);

  let homeSections: HomeCatSection[] = [];
  let homeRaw = "";
  try { homeSections = await getHomeSections(); } catch { /* mục trang chủ lỗi đọc thì cảnh báo xoá chỉ dựa vào số sản phẩm */ }
  try { homeRaw = (await getSettings())?.[HOME_SECTIONS_KEY] ?? ""; } catch { /* như trên */ }
  const refsFor = (id: string) => {
    const n = homeSections.filter((s) => String(s.categoryId) === id).length;
    return n === 0 && homeRaw.includes(`"categoryId":"${id}"`) ? 1 : n;
  };

  // ---- Danh mục shop (PremiumCategory): tách danh mục shop
  // thật khỏi bộ sưu tập decor (slug cc-/ss-, đồng bộ quản). ----
  type WebCat = {
    id: number; name: string; slug: string; description: string | null; icon: string | null;
    sort: number; active: boolean; metaTitle: string | null; metaDescription: string | null;
    total: number; plain: number; decor: number;
  };
  let webCats: WebCat[] = [];
  let webErr = false;
  try {
    const [cats, totals, plains, decors] = await Promise.all([
      prisma.premiumCategory.findMany({ orderBy: [{ sort: "asc" }, { id: "asc" }] }),
      prisma.premiumProduct.groupBy({ by: ["categoryId"], where: { categoryId: { not: null } }, _count: { _all: true } }),
      prisma.premiumProduct.groupBy({ by: ["categoryId"], where: { categoryId: { not: null }, providerId: null }, _count: { _all: true } }),
      prisma.premiumProduct.groupBy({ by: ["categoryId"], where: { categoryId: { not: null }, providerId: { not: null } }, _count: { _all: true } }),
    ]);
    const byId = (rows: { categoryId: number | null; _count: { _all: number } }[]) =>
      new Map(rows.map((r) => [r.categoryId, r._count._all]));
    const tMap = byId(totals), pMap = byId(plains), dMap = byId(decors);
    webCats = cats.map((c) => ({
      id: c.id, name: c.name, slug: c.slug, description: c.description, icon: c.icon,
      sort: c.sort, active: c.active, metaTitle: c.metaTitle, metaDescription: c.metaDescription,
      total: tMap.get(c.id) ?? 0, plain: pMap.get(c.id) ?? 0, decor: dMap.get(c.id) ?? 0,
    }));
  } catch { webErr = true; }

  const shopCats = webCats.filter((c) => !COLLECTION_SLUG.test(c.slug));
  const collections = webCats.filter((c) => COLLECTION_SLUG.test(c.slug));
  const collectionItems = collections.reduce((s, c) => s + c.total, 0);

  /* Phân trang trên TOÀN BỘ danh sách danh mục shop (đã
   * sắp theo sort/id ở query trên) rồi mới cắt trang. */
  const totalCats = shopCats.length;
  const totalPages = Math.max(1, Math.ceil(totalCats / PAGE_SIZE));
  const page = Math.min(pageReq, totalPages);
  const pageCats = shopCats.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const fromCat = totalCats === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const toCat = Math.min(page * PAGE_SIZE, totalCats);

  const headRow: React.CSSProperties = {
    display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
  };
  const catBox: React.CSSProperties = {
    border: "1px solid var(--line-soft)", borderRadius: 12, padding: "10px 14px",
  };
  const panelBox: React.CSSProperties = {
    display: "none", borderTop: "1px dashed var(--line)", marginTop: 10, paddingTop: 12,
  };

  return (
    <div className="stack">
      <DashHead title="Danh mục sản phẩm" />
      <DashFlash />
      <CollapseTools>

      <section className="card">
        <div className="card-h">
          <h3>Danh mục (chung web + bot Discord)</h3>
          <span className="tag blue">{shopCats.length} danh mục</span>
          <div className="sp" />
          <button type="button" className="btn pri sm" data-panel-btn="webcat-new">+ Thêm danh mục</button>
        </div>
        <div className="card-b stack" style={{ gap: 14 }}>
        {webErr ? (
          <div className="alert amber" style={{ marginBottom: 0 }}>
            <p>Không đọc được DB web lúc này — tải lại trang sau ít phút.</p>
          </div>
        ) : (
          <>
            <div data-panel="webcat-new" style={panelBox}>
              <form action={saveWebCategoryAction} className="flex flex-wrap items-end gap-2">
                <div className="min-w-40 flex-1"><label className={labelCls}>Tên danh mục mới</label><input name="name" required className={inputCls} placeholder="Ví dụ: Học tập" /></div>
                <div className="w-36"><label className={labelCls}>Slug (trống = tự sinh)</label><input name="slug" className={inputCls} placeholder="hoc-tap" /></div>
                <div className="w-20"><label className={labelCls}>Thứ tự</label><input name="sort" type="number" defaultValue={0} className={inputCls} /></div>
                <input type="hidden" name="active" value="1" />
                <button className={btnPrimary}>Thêm danh mục</button>
              </form>
            </div>

            <div className="stack" style={{ gap: 10 }}>
              {pageCats.map((c) => {
                const editKey = `webcat-edit-${c.id}`;
                const iconIsUrl = !!c.icon && (c.icon.startsWith("/") || c.icon.startsWith("http"));
                const refs = refsFor(String(c.id));
                const hasWarn = c.total > 0 || refs > 0;
                return (
                  <div key={c.id} style={catBox}>
                    <div style={headRow}>
                      <div className="thumb blue" style={{ width: 34, height: 34, flexBasis: 34, borderRadius: 9 }}>
                        {iconIsUrl ? <img src={c.icon as string} alt="" /> : (c.name || "?").trim().charAt(0).toUpperCase()}
                      </div>
                      <b style={{ color: "var(--ink)", fontSize: 14.5 }}>{c.name}</b>
                      <span style={{ color: "var(--muted)", fontSize: 12.5 }}>/{c.slug}/</span>
                      <span className="tag">{c.plain} sản phẩm</span>
                      {c.decor > 0 && <span className="tag">{c.decor} món trang trí</span>}
                      {refs > 0 && <span className="tag amber">{refs} mục trang chủ</span>}
                      <div className="sp" style={{ flex: 1 }} />
                      <span className={`badge ${c.active ? "green" : "gray"}`}><i />{c.active ? "Đang hiện" : "Đang tắt"}</span>
                      <form action={toggleWebCategoryAction} className="inline">
                        <input type="hidden" name="id" value={c.id} />
                        <input type="hidden" name="active" value={c.active ? "0" : "1"} />
                        <label className="tk-sw" title={c.active ? "Tắt danh mục" : "Bật danh mục"}>
                          <input type="checkbox" data-autosubmit defaultChecked={c.active} />
                          <i />
                        </label>
                      </form>
                      <button type="button" className="btn pri sm" data-panel-btn={editKey}>Sửa</button>
                      {hasWarn ? (
                        <button type="button" className="btn red sm" data-panel-btn={editKey}>Xoá</button>
                      ) : (
                        <form action={deleteWebCategoryAction} className="inline">
                          <input type="hidden" name="id" value={c.id} />
                          <button className="btn red sm">Xoá</button>
                        </form>
                      )}
                    </div>
                    <div data-panel={editKey} style={panelBox}>
                      <form action={saveWebCategoryAction} className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="id" value={c.id} />
                        <div className="min-w-40 flex-1"><label className={labelCls}>Tên</label><input name="name" defaultValue={c.name} className={inputCls} /></div>
                        <div className="w-36"><label className={labelCls}>Slug</label><input name="slug" defaultValue={c.slug} className={inputCls} /></div>
                        <div className="w-28"><label className={labelCls}>Icon (tuỳ chọn)</label><input name="icon" defaultValue={c.icon ?? ""} className={inputCls} /></div>
                        <div className="w-20"><label className={labelCls}>Thứ tự</label><input name="sort" type="number" defaultValue={c.sort} className={inputCls} /></div>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, paddingBottom: 10, fontSize: 13.5 }}>
                          <label className="tk-sw"><input type="checkbox" name="active" defaultChecked={c.active} /><i /></label>
                          Đang hiện
                        </span>
                        <button className={btnPrimary}>Lưu</button>
                        <div className="w-full"><label className={labelCls}>Mô tả</label><input name="description" defaultValue={c.description ?? ""} className={inputCls} /></div>
                        <div className="min-w-40 flex-1"><label className={labelCls}>SEO — tiêu đề</label><input name="metaTitle" defaultValue={c.metaTitle ?? ""} className={inputCls} /></div>
                        <div className="min-w-40 flex-1"><label className={labelCls}>SEO — mô tả</label><input name="metaDescription" defaultValue={c.metaDescription ?? ""} className={inputCls} /></div>
                      </form>
                      {hasWarn && (
                        <p style={{ fontSize: 12.5, color: "var(--amber)", margin: "10px 0 0" }}>
                          {c.total > 0 && <>Đang có {c.total} sản phẩm — xoá chỉ bỏ gán, sản phẩm không bị xoá. </>}
                          {refs > 0 && <>Đang được {refs} mục trang chủ trỏ tới — xoá xong các mục đó sẽ trống.</>}
                        </p>
                      )}
                      <form action={deleteWebCategoryAction} className="flex flex-wrap items-center gap-2" style={{ marginTop: 10 }}>
                        <input type="hidden" name="id" value={c.id} />
                        {hasWarn && (
                          <label className="flex items-center gap-1.5 text-sm text-red-700">
                            <input type="checkbox" name="confirm" value="1" /> Tôi đã đọc cảnh báo, vẫn xoá
                          </label>
                        )}
                        <button className="btn red sm">Xoá danh mục</button>
                      </form>
                    </div>
                  </div>
                );
              })}
              {shopCats.length === 0 && <p className="empty-note">Chưa có danh mục nào.</p>}
            </div>

            {totalCats > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
                  Hiển thị <b style={{ color: "var(--ink)" }}>{fromCat}–{toCat}</b> trong{" "}
                  <b style={{ color: "var(--ink)" }}>{totalCats}</b> danh mục.
                </span>
                <div className="sp" style={{ flex: 1 }} />
                <DashPager basePath="/tinklh/danhmuc" params={{}} page={page} total={totalCats} pageSize={PAGE_SIZE} />
              </div>
            )}

            <div className="alert blue" style={{ marginBottom: 0 }}>
              <p>
                Bộ sưu tập Trang trí: <b>{collections.length} bộ · {collectionItems} món</b> — do nhà cung cấp
                đồng bộ tự động, bật/tắt từng bộ ở{" "}
                <Link href="/tinklh/sanpham" className="font-semibold text-indigo-600 underline">trang Sản phẩm</Link>.
              </p>
            </div>
          </>
        )}
        </div>
      </section>
      </CollapseTools>
    </div>
  );
}

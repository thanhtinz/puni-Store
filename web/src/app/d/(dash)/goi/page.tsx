import { redirect } from "next/navigation";
import { requireDashSession } from "@/lib/discord-dash";
import { prisma } from "@/lib/db";
import { DashFlash, DashHead, btnGhost, btnPrimary, inputCls, labelCls } from "../ui";
import { CollapseTools } from "../collapse-tools";
import {
  saveBoostBasePricesAction, saveWebVariantAction,
} from "./actions";
import { boostPriceFromBase, getPuniBoostBasePrices } from "@/lib/puni-boost";
import { PUNI_BOOST_PRODUCT_SLUG } from "@/lib/puni-store-db";
import { parseCustomFieldDefs, CUSTOM_FIELD_TYPES } from "@/lib/custom-fields";
import { CustomFieldsBuilder } from "./custom-fields-builder";
import { RichTextEditor } from "@/components/rich-editor";

export const dynamic = "force-dynamic";

/**
 * QUẢN LÝ GÓI — phần nối dài của trang SẢN PHẨM ở dash chủ
 * shop (KHÔNG còn là trang/menu riêng — Tín lệnh 2026-12-05
 * 00:36: "đã kêu cái gói mở từ trang danh sách sản phẩm mà
 * sao tinklh vẫn còn trang gói"). Sau hợp nhất catalog, gói
 * của sản phẩm dùng một hệ duy nhất: tên gói, giá, trường
 * tuỳ chỉnh.
 *  - Gói Boost Discord: chỉ 2 GIÁ MỐC (2 boost · 1/3 tháng),
 *    mọi gói 2–200 boost tự suy tuyến tính — form giá mốc
 *    sống ngay trong phần quản lý gói của sản phẩm Boost
 *    (?sp=boost, mở từ dòng Boost ở trang Sản phẩm).
 * Gói/món Decor KHÔNG đặt giá tay (giá theo % markup ở
 * Nguồn cung cấp).
 *
 * ĐƯỜNG VÀO DUY NHẤT LÀ TỪ SẢN PHẨM: nút "Quản lý gói" ở
 * trang Sản phẩm mở thẳng gói của sản phẩm đó qua
 * ?sp=web-<id> / ?sp=boost — chỉ hiện đúng sản phẩm được
 * chọn (giữ được khi tải lại). Vào /tinklh/goi TRẦN (không
 * ?sp= hợp lệ) → chuyển hướng về /tinklh/sanpham.
 *
 * TRÌNH BÀY (đối chiếu ShopKey/CMSNT): mỗi sản phẩm = 1
 * BẢNG gói dày zebra — Tên gói · Giá (đậm, giá gốc gạch
 * ngang khi có) · Trạng thái (switch) · Kho/Đã bán · Trường
 * (chip) · Thao tác có màu + có chữ (Quản lý kho xanh lá,
 * Sửa xanh dương). Form sửa/nạp kho/thêm gói thu trong
 * panel, bấm nút mới mở. Không đoạn văn giải thích.
 */

const vnd = (n: number | string) => `${Number(n).toLocaleString("vi-VN")}₫`;

export default async function GoiPage({
  searchParams,
}: {
  searchParams: Promise<{ sp?: string; msg?: string; err?: string }>;
}) {
  const session = await requireDashSession();
  if (!session.isSuper) {
    return (
      <div>
        <DashHead title="Quản lý gói" desc="Phần này chỉ dành cho chủ shop." />
      </div>
    );
  }
  const { sp, msg, err } = await searchParams;

  const [webProducts, boostBase] = await Promise.all([
    prisma.premiumProduct.findMany({
      /* Trừ sản phẩm NEO Boost (slug boost-discord): nó là vỏ
       * neo của họ Boost (đánh giá + mô tả), KHÔNG phải sản
       * phẩm Premium thường — Boost đã có mục riêng "Gói
       * Boost Discord" ngay dưới; để lọt vào đây là Boost
       * hiện 2 lần (Tín bắt 2026-12-05). */
      where: { providerId: null, slug: { not: PUNI_BOOST_PRODUCT_SLUG } },
      include: { variants: { orderBy: { id: "asc" } }, category: { select: { name: true } } },
      orderBy: { id: "asc" },
    }).catch(() => []),
    getPuniBoostBasePrices().catch(() => ({ base1m: 15000, base3m: 35000 })),
  ]);

  // ?sp= hợp lệ: web-<id> / boost. Không khớp gì thì lùi về
  // hiện tất cả (không 404 vì link cũ còn dùng).
  const focusWeb = sp?.startsWith("web-") ? Number(sp.slice(4)) : null;
  const focusBoost = sp === "boost";
  const focusWebProduct = focusWeb != null && Number.isSafeInteger(focusWeb)
    ? webProducts.find((p) => p.id === focusWeb)
    : undefined;
  const focused = focusWebProduct ?? (focusBoost ? ("boost" as const) : null);

  /* Vào /tinklh/goi TRẦN (không ?sp= hợp lệ) → về trang Sản
   * phẩm: quản lý gói chỉ mở từ danh sách sản phẩm, không
   * còn là trang riêng (Tín lệnh 2026-12-05). Giữ nguyên
   * thông báo ?msg=/?err= nếu có — DashFlash ở trang Sản
   * phẩm sẽ đọc và hiện. */
  if (!focused) {
    const qs = new URLSearchParams();
    if (msg) qs.set("msg", msg);
    if (err) qs.set("err", err);
    const q = qs.toString();
    redirect(`/tinklh/sanpham${q ? `?${q}` : ""}`);
  }

  const panelTd: React.CSSProperties = { background: "#fbfcfe", padding: "14px 16px" };
  const prodHead: React.CSSProperties = {
    display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
    padding: "12px 16px", borderBottom: "1px solid var(--line-soft)",
  };

  return (
    <div className="stack">
      <DashHead title="Quản lý gói" />
      <DashFlash />
      <CollapseTools>

      <div className="toolbar">
        <a href="/tinklh/sanpham" className={btnGhost}>← Danh sách sản phẩm</a>
        <span style={{ fontSize: 13.5, color: "var(--muted)" }}>
          Đang quản lý gói của{" "}
          <b style={{ color: "var(--ink)" }}>
            {focused === "boost" ? "Boost Discord" : focused.name}
          </b>
        </span>
      </div>

      {/* ============ GÓI SẢN PHẨM ============ */}
      {(!focused || focusWebProduct) && (
      <section id="goi-web" className="card">
        <div className="card-h">
          <h3>Gói sản phẩm</h3>
          <div className="sp" />
          <a href="/tinklh/sanpham" className={btnGhost}>Trang Sản phẩm</a>
        </div>
        <div className="card-b stack" style={{ gap: 16 }}>
        {webProducts.length === 0 ? (
          <p className="empty-note">Chưa có sản phẩm nào ngoài decor.</p>
        ) : (
          (focusWebProduct ? [focusWebProduct] : webProducts).map((p) => (
            <div key={p.id} id={`goi-web-${p.id}`} style={{ border: "1px solid var(--line-soft)", borderRadius: 12, overflow: "hidden" }}>
              <div style={prodHead}>
                <div className="thumb" style={{ width: 34, height: 34, flexBasis: 34, borderRadius: 9, background: p.color || "#3178fc" }}>
                  {(p.name || "?").trim().charAt(0).toUpperCase()}
                </div>
                <b style={{ color: "var(--ink)", fontSize: 14.5 }}>{p.name}</b>
                <span style={{ color: "var(--muted)", fontSize: 12.5 }}>{p.category?.name || "Chưa thuộc danh mục"}</span>
                <div style={{ flex: 1 }} />
                <button type="button" className="btn pri sm" data-panel-btn={`wv-add-${p.id}`}>+ Thêm gói</button>
              </div>
              <div className="tbl-wrap">
                <table className="tbl dense zebra" style={{ minWidth: 820 }}>
                  <thead>
                    <tr>
                      <th>Tên gói</th>
                      <th className="r" style={{ width: 170 }}>Giá</th>
                      <th style={{ width: 130 }}>Trạng thái</th>
                      <th>Trường</th>
                      <th className="r" style={{ width: 110 }}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.variants.length === 0 && (
                      <tr><td colSpan={5}><span style={{ color: "var(--muted)", fontSize: 13 }}>Sản phẩm này chưa có gói nào — bấm “+ Thêm gói”.</span></td></tr>
                    )}
                    {p.variants.map((v, i) => {
                      const defs = parseCustomFieldDefs(v.customFields);
                      const editKey = `wv-edit-${v.id}`;
                      return [
                        <tr key={v.id} className={i % 2 ? "zrow" : undefined}>
                          <td><b style={{ color: "var(--ink)", fontWeight: 600 }}>{v.name}</b></td>
                          <td className="r">
                            <span className="money" style={{ color: "var(--violet)", fontSize: 14.5 }}>{vnd(v.price)}</span>
                            {v.compareAtPrice
                              ? <span style={{ color: "var(--muted)", textDecoration: "line-through", marginLeft: 6, fontSize: 12.5 }}>{vnd(v.compareAtPrice)}</span>
                              : null}
                          </td>
                          <td><span className={`badge ${v.active ? "green" : "gray"}`}><i />{v.active ? "Đang bán" : "Đang tắt"}</span></td>
                          <td>
                            {defs.length === 0
                              ? <span style={{ color: "var(--muted)" }}>—</span>
                              : defs.map((f) => (
                                <span key={f.label} className={`tag ${f.required ? "amber" : ""}`} style={{ marginRight: 4 }} title={CUSTOM_FIELD_TYPES.find((t) => t.value === f.type)?.label || f.type}>{f.label}{f.required ? " *" : ""}</span>
                              ))}
                          </td>
                          <td>
                            <div className="row-acts">
                              <button type="button" className="btn pri xs" data-panel-btn={editKey} data-panel-as="table-row">Sửa</button>
                            </div>
                          </td>
                        </tr>,
                        <tr key={`${v.id}-edit`} data-panel={editKey} style={{ display: "none" }}>
                          <td colSpan={5} style={panelTd}>
                            <form action={saveWebVariantAction} className="flex flex-wrap items-end gap-2">
                              <input type="hidden" name="id" value={v.id} />
                              <input type="hidden" name="sp" value={`web-${p.id}`} />
                              <div className="min-w-36 flex-1"><label className={labelCls}>Tên gói (gồm thời hạn, vd: 1 tháng)</label><input name="name" defaultValue={v.name} className={inputCls} /></div>
                              <div className="w-36"><label className={labelCls}>Giá (VNĐ)</label><input name="price" type="number" min={0} step={1} defaultValue={v.price} className={inputCls} /></div>
                              <button className={btnPrimary}>Lưu gói</button>
                              <CustomFieldsBuilder initial={defs} />
                              <div style={{ flexBasis: "100%" }}>
                                <label className={labelCls}>Thông tin gói</label>
                                <RichTextEditor name="detail" defaultValue={v.detail ?? ""} minHeight={110} />
                                <p style={{ margin: "4px 0 0", fontSize: 11, lineHeight: 1.45, color: "var(--muted, #8a94a6)" }}>Thông tin riêng của gói này, hiện ở card dropdown &quot;Thông tin gói&quot; trên trang sản phẩm khi khách chọn gói. Để trống = không hiện card cho gói này.</p>
                              </div>
                            </form>
                          </td>
                        </tr>,
                      ];
                    })}
                  </tbody>
                </table>
              </div>
              <div data-panel={`wv-add-${p.id}`} style={{ display: "none", borderTop: "1px dashed var(--line)", padding: "14px 16px", background: "#fbfcfe" }}>
                <form action={saveWebVariantAction} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="productId" value={p.id} />
                  <input type="hidden" name="sp" value={`web-${p.id}`} />
                  <div className="min-w-36 flex-1"><label className={labelCls}>Tên gói mới</label><input name="name" required className={inputCls} placeholder="Ví dụ: 1 tháng" /></div>
                  <div className="w-36"><label className={labelCls}>Giá (VNĐ)</label><input name="price" type="number" min={0} step={1} required className={inputCls} /></div>
                  <button className={btnPrimary}>Thêm gói</button>
                  <CustomFieldsBuilder initial={[]} />
                  <div style={{ flexBasis: "100%" }}>
                    <label className={labelCls}>Thông tin gói</label>
                    <RichTextEditor name="detail" defaultValue="" minHeight={110} />
                    <p style={{ margin: "4px 0 0", fontSize: 11, lineHeight: 1.45, color: "var(--muted, #8a94a6)" }}>Thông tin riêng của gói này, hiện ở card dropdown &quot;Thông tin gói&quot; trên trang sản phẩm khi khách chọn gói. Để trống = không hiện card cho gói này.</p>
                  </div>
                </form>
              </div>
            </div>
          ))
        )}
        </div>
      </section>
      )}

      {/* ============ GÓI BOOST — giá theo 2 mốc ============ */}
      {(!focused || focusBoost) && (
      <section id="goi-boost" className="card">
        <div className="card-h">
          <h3>Gói Boost Discord — giá theo mốc 2 boost</h3>
        </div>
        <div className="card-b stack">
          <form action={saveBoostBasePricesAction} className="flex flex-wrap items-start gap-3">
            <input type="hidden" name="sp" value="boost" />
            <div className="field" style={{ width: 260, marginBottom: 0 }}>
              <label className={labelCls}>Giá mốc — 2 Boost · 1 tháng (VNĐ)</label>
              <div className="input-wrap">
                <input name="base1m" type="number" min={1} step={1} required defaultValue={boostBase.base1m} className={`${inputCls} mono`} />
                <span className="suffix">₫</span>
              </div>
            </div>
            <div className="field" style={{ width: 260, marginBottom: 0 }}>
              <label className={labelCls}>Giá mốc — 2 Boost · 3 tháng (VNĐ)</label>
              <div className="input-wrap">
                <input name="base3m" type="number" min={1} step={1} required defaultValue={boostBase.base3m} className={`${inputCls} mono`} />
                <span className="suffix">₫</span>
              </div>
            </div>
            <button className={btnPrimary} style={{ marginTop: 27 }}>Lưu giá mốc Boost</button>
          </form>
          <div className="tbl-wrap">
            <table className="tbl dense zebra">
              <thead>
                <tr><th>Số boost</th><th className="r">Giá · 1 tháng</th><th className="r">Giá · 3 tháng</th></tr>
              </thead>
              <tbody>
                {[2, 14, 24, 100, 200].map((n, i) => (
                  <tr key={n} className={i % 2 ? "zrow" : undefined}>
                    <td style={{ fontWeight: 600, color: "var(--ink)" }}>{n} boost</td>
                    <td className="r money">{boostPriceFromBase(boostBase.base1m, n).toLocaleString("vi-VN")}₫</td>
                    <td className="r money">{boostPriceFromBase(boostBase.base3m, n).toLocaleString("vi-VN")}₫</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ fontSize: 12.5, color: "var(--muted)", margin: 0 }}>
            Mọi gói 2–200 boost tự tính: giá = giá mốc × số boost / 2. Gói Trang trí tính giá theo % markup ở{" "}
            <a href="/tinklh/nguoncungcap" className="font-semibold text-brand-700 underline">Nguồn cung cấp</a>.
          </p>
        </div>
      </section>
      )}
      </CollapseTools>
    </div>
  );
}

import type { CSSProperties } from "react";
import Link from "next/link";
import { requireDashSession } from "@/lib/discord-dash";
import { prisma } from "@/lib/db";
import { listWebDecorCollections, unwrapDecorImg } from "@/lib/puni-decor-web";
import { PUNI_BOOST_PRODUCT_SLUG } from "@/lib/puni-store-db";
import { decorItemPath } from "@/lib/puni-urls";
import { shopGuildDirectory } from "@/lib/discord-directory";
import { DashFlash, DashHead, btnGhost, btnPrimary, inputCls, labelCls } from "../ui";
import { DashPager } from "../pager";
import DashImageField from "../image-field";
import { PricePostButton } from "./price-post";
import { ProductTableTools } from "./table-tools";
import { AiCoverButton } from "./ai-cover";
import { foldVi } from "./fold";
import {
  saveWebProductAction,
  toggleDecorCollectionAction, toggleHomePinAction,
  applyAiCoverAction, discardAiCoverAction,
} from "./actions";
import { getSettings } from "@/lib/settings";
import { toDashJobView, type DashJobView } from "@/lib/dash-jobs";
import { aiCoverDraftKey } from "@/lib/ai-cover";
import { getPuniBoostBasePrices } from "@/lib/puni-boost";
import { getBoostAvailability } from "@/lib/boost-stock";
import { getHomePins } from "@/lib/home-pins";

export const dynamic = "force-dynamic";

/**
 * SẢN PHẨM — nhà quản lý SẢN PHẨM ở dash chủ shop /tinklh
 * (tách từ trang "Sản phẩm & Giá" theo lệnh Tín 2026-12-04
 * 15:17 — mỗi chức năng một nhà kiểu ShopKey):
 *  - Trang này CHỈ lo sản phẩm: tên, danh mục, ghim trang
 *    chủ, ảnh (web), trạng thái bán, đăng giá Discord.
 *  - GÓI (giá, thời hạn, kho, trường tuỳ chỉnh, bật/tắt
 *    bán từng gói) KHÔNG còn trang riêng: mở từ nút "Quản
 *    lý gói" của TỪNG sản phẩm ngay tại trang này (bề mặt
 *    /tinklh/goi?sp=... — Tín lệnh 2026-12-05 gỡ trang gói
 *    độc lập khỏi menu).
 *  - DANH MỤC (tạo/sửa/xoá) ở trang DANH MỤC
 *    /tinklh/danhmuc. GÁN danh mục làm NGAY ở đây: form
 *    tạo + sửa của TỪNG sản phẩm đều có ô chọn danh mục
 *    (hệ danh mục chung) — lưu là hệ thống tự xếp sản phẩm
 *    vào danh mục đã chọn (Tín lệnh 2026-12-04 20:31, trang
 *    Danh mục không còn khối gán).
 *  - HỢP NHẤT CATALOG (Tín chốt 2026-12-04 21:15): sản
 *    phẩm là MỘT hệ duy nhất dùng chung web + bot + Mini
 *    App — bảng này chỉ còn sản phẩm của hệ chung
 *    (PremiumProduct) + thẻ Boost + bộ sưu tập Decor; họ
 *    sản phẩm catalog ở DB bot đã di trú sang và ngừng
 *    quản lý (bảng cũ giữ INERT).
 *  - Boost là 1 sản phẩm như mọi sản phẩm (giá gói của nó
 *    = 2 giá mốc ở trang Gói); Decor: bật/tắt bộ sưu tập
 *    đang bán (% markup ở trang Nguồn cung cấp).
 * Mô hình: sản phẩm có TYPE (Premium/Boost/Trang trí) và
 * thuộc về DANH MỤC do chủ shop tạo — Premium là TYPE,
 * không phải danh mục.
 *
 * TRÌNH BÀY DẠNG BẢNG (Tín lệnh 2026-12-04 17:26): toàn bộ
 * danh sách gộp vào MỘT bảng .tbl theo hệ thiết kế mới —
 * cột Ảnh + Tên · Type (tag) · Danh mục · Giá từ · Trạng
 * thái bán (badge chấm + switch bật/tắt ngay trên hàng) ·
 * Ghim trang chủ (nút ghim ngay trên hàng) · Thao tác
 * (Đăng Discord / Sửa mở hàng chi tiết chứa form sửa +
 * nút đăng giá thật, Gói → sang trang Gói).
 *
 * LỌC + PHÂN TRANG Ở SERVER (Tín lệnh 2026-12-04 22:22):
 * bộ lọc (theo TYPE, tìm kiếm, danh mục, trạng thái) và
 * phân trang 25 dòng/trang chạy ở SERVER theo query param
 * (?q=&type=&cat=&status=&page=): lọc áp trên TOÀN BỘ dữ
 * liệu trước, rồi mới cắt trang — tìm kiếm khớp cả hàng
 * nằm ở trang khác; tải lại trang không mất vị trí. Hàng
 * vẫn do server render, mọi form/action giữ nguyên hành
 * vi cũ; client (table-tools.tsx) chỉ còn mở/đóng hàng
 * chi tiết + switch tự nộp.
 *
 * TRANG TRÍ ĐI SÂU 3 TẦNG (Tín lệnh 2026-12-05 00:11):
 * bảng chính KHÔNG còn show tràn ~100 bộ sưu tập — Trang
 * trí Discord chỉ là MỘT dòng kèm nút "Bộ sưu tập" →
 * ?view=collections (danh sách bộ, có tìm + phân trang,
 * giữ switch bật/tắt + Đăng giá từng bộ) → mỗi bộ có nút
 * "Xem sản phẩm" → ?view=collection&col=<id> (các món
 * trong bộ, có tìm + phân trang). Chỉ đổi trình bày quản
 * trị; dữ liệu + bề mặt phía khách không đổi.
 *
 * BOOST CHỈ 1 MỤC (Tín bắt 2026-12-05): sản phẩm NEO
 * Boost (PremiumProduct slug "boost-discord", danh mục
 * Discord) bị loại khỏi danh sách sản phẩm thường ở đây
 * (và ở trang Gói + tổng quan admin) — nó là vỏ neo cho
 * đánh giá/mô tả của họ Boost, Boost thật đã có dòng
 * riêng trong bảng này. Bản ghi neo GIỮ NGUYÊN trong DB
 * (đánh giá Boost + mô tả đăng giá vẫn đọc từ nó).
 */

const vnd = (n: number) => `${n.toLocaleString("vi-VN")}₫`;
const PAGE_SIZE = 25;
const TYPES = ["premium", "boost", "decor"] as const;
type RowType = (typeof TYPES)[number];

function PinIcon() {
  return (
    <svg className="ic sm" viewBox="0 0 24 24">
      <path d="M9 4h6l-1 7 3 3H7l3-3-1-7Z" />
      <path d="M12 14v7" />
    </svg>
  );
}
function SendIcon() {
  return (
    <svg className="ic sm" viewBox="0 0 24 24">
      <path d="m4 12 16-7-5 16-3.5-6.5L4 12Z" />
      <path d="M11.5 14.5 20 5" />
    </svg>
  );
}
function EditIcon() {
  return (
    <svg className="ic sm" viewBox="0 0 24 24">
      <path d="M17 4.5 19.5 7 9 17.5H6.5V15L17 4.5Z" />
      <path d="m14.5 7 2.5 2.5" />
    </svg>
  );
}
function LayersIcon() {
  return (
    <svg className="ic sm" viewBox="0 0 24 24">
      <path d="M12 3 3 8l9 5 9-5-9-5Z" />
      <path d="m3 13 9 5 9-5" />
    </svg>
  );
}

export default async function SanPhamPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string; type?: string; cat?: string; status?: string; page?: string;
    view?: string; col?: string; sq?: string;
  }>;
}) {
  const session = await requireDashSession();
  if (!session.isSuper) {
    return (
      <div>
        <DashHead title="Sản phẩm" desc="Trang này chỉ dành cho chủ shop." />
      </div>
    );
  }
  const sp = await searchParams;
  const q = (sp.q || "").trim();
  const type: RowType | "all" = (TYPES as readonly string[]).includes(sp.type || "") ? (sp.type as RowType) : "all";
  const cat = (sp.cat || "all").trim() || "all";
  const status = sp.status === "on" || sp.status === "off" ? sp.status : "all";
  const pageReq = Math.max(1, parseInt(sp.page || "1") || 1);
  /* Tầng đi sâu Trang trí: view=collections (danh sách bộ)
   * / view=collection&col=<id> (món trong 1 bộ); sq = ô tìm
   * riêng của các tầng dưới, page dùng chung cho phân trang
   * của tầng đang xem. */
  const view = sp.view === "collections" || sp.view === "collection" ? sp.view : null;
  const sq = (sp.sq || "").trim();

  const [decorCollections, webProducts, guildDirectory, homePins, boostBase, boostAv1, boostAv3] = await Promise.all([
    listWebDecorCollections().catch(() => []),
    prisma.premiumProduct.findMany({
      /* Trừ sản phẩm NEO Boost — xem ghi chú đầu file. */
      where: { providerId: null, slug: { not: PUNI_BOOST_PRODUCT_SLUG } },
      include: {
        variants: { select: { id: true, price: true, active: true } },
        category: { select: { name: true } },
      },
      orderBy: { id: "asc" },
    }).catch(() => []),
    shopGuildDirectory().catch(() => null),
    getHomePins().catch(() => ({ products: [] as number[], boost: true, decor: true })),
    getPuniBoostBasePrices().catch(() => ({ base1m: 15000, base3m: 35000 })),
    getBoostAvailability(1, 2).catch(() => null),
    getBoostAvailability(3, 2).catch(() => null),
  ]);
  // Nhóm kênh cho nút "Đăng Discord" (danh sách kênh thật của
  // server, nạp 1 lần ở server — component client chỉ việc chọn).
  const pricePostGroups = (guildDirectory?.groups || []).map((g) => ({
    categoryName: g.categoryName,
    channels: g.channels.map((c) => ({ id: c.id, name: c.name })),
  }));
  const pricePostDirError = guildDirectory?.ok
    ? null
    : guildDirectory?.error || "Không tải được danh sách kênh của server — thử tải lại trang sau ít phút.";

  const allCollections = await prisma.premiumCategory.findMany({
    where: { OR: [{ slug: { startsWith: "cc-" } }, { slug: { startsWith: "ss-" } }] },
    include: { _count: { select: { products: true } } },
    orderBy: { id: "asc" },
  }).catch(() => [] as { id: number; name: string; slug: string; active: boolean; _count: { products: number } }[]);

  /* Danh mục web THẬT của shop (trừ bộ sưu tập decor cc-/ss-)
   * cho ô chọn danh mục trong form tạo/sửa sản phẩm Premium
   * web — cùng luật lọc với trang Danh mục. */
  const shopWebCats = (await prisma.premiumCategory.findMany({
    select: { id: true, name: true, slug: true },
    orderBy: [{ sort: "asc" }, { id: "asc" }],
  }).catch(() => [] as { id: number; name: string; slug: string }[]))
    .filter((c) => !/^(cc|ss)-/.test(c.slug));

  /* Giá từ của từng bộ decor = giá gói active rẻ nhất trong
   * bộ (aggregate 2 query, không nạp từng món). Lỗi thì để
   * trống — cột giá hiện "—", không chặn cả trang. */
  const decorMinPrice = new Map<number, number>();
  if (allCollections.length) {
    const colIds = allCollections.map((c) => c.id);
    const groups = await prisma.premiumVariant.groupBy({
      by: ["productId"],
      where: { active: true, price: { gt: 0 }, product: { categoryId: { in: colIds }, providerId: { not: null } } },
      _min: { price: true },
    }).catch(() => [] as { productId: number; _min: { price: number | null } }[]);
    if (groups.length) {
      const prods = await prisma.premiumProduct.findMany({
        where: { id: { in: groups.map((g) => g.productId) } },
        select: { id: true, categoryId: true },
      }).catch(() => [] as { id: number; categoryId: number | null }[]);
      const catOf = new Map(prods.map((p) => [p.id, p.categoryId]));
      for (const g of groups) {
        const cid = catOf.get(g.productId);
        const pr = g._min.price;
        if (cid != null && pr != null) {
          const cur = decorMinPrice.get(cid);
          if (cur == null || pr < cur) decorMinPrice.set(cid, pr);
        }
      }
    }
  }
  const decorBanner = new Map(decorCollections.map((c) => [c.id, c.bannerUrl]));

  /* Trạng thái bán của Boost suy từ availability THẬT của 2
   * nguồn (cùng helper đường tạo đơn dùng): còn ít nhất 1 kỳ
   * hạn bán được = Đang bán; nguồn paused = Tạm ngưng; còn
   * lại = Tạm hết hàng. */
  const boostBadge = (() => {
    if (boostAv1?.available || boostAv3?.available) return { cls: "green", label: "Đang bán" };
    const paused = [boostAv1, boostAv3].some(
      (a) => a && ((a.veyra as { reason?: string }).reason === "paused" || (a.subsavr as { reason?: string }).reason === "paused"),
    );
    return paused ? { cls: "amber", label: "Tạm ngưng" } : { cls: "red", label: "Tạm hết hàng" };
  })();
  const boostOn = boostBadge.cls === "green";

  /* Nhãn danh mục cho ô lọc (duy nhất, theo đúng chữ hiện ở
   * cột Danh mục của từng hàng). */
  const catLabels = new Set<string>();
  catLabels.add("Discord");
  for (const p of webProducts) catLabels.add(p.category?.name || "Chưa phân loại");

  /* ===== Gộp MỘT danh sách hàng + LỌC trên toàn bộ dữ
   * liệu + PHÂN TRANG (server, theo query param). ===== */
  type WebProduct = (typeof webProducts)[number];
  type Collection = (typeof allCollections)[number];
  /* Số liệu gộp cho DÒNG TRANG TRÍ duy nhất ở bảng chính:
   * trạng thái = còn ít nhất 1 bộ đang bán; giá từ = giá rẻ
   * nhất trong mọi bộ; tìm kiếm ở bảng chính khớp cả TÊN BỘ
   * (khớp thì hiện dòng Trang trí, bấm vào đi sâu tiếp). */
  const anyDecorActive = allCollections.some((c) => c.active);
  const decorItemTotal = allCollections.reduce((s, c) => s + c._count.products, 0);
  const decorHubMin = decorMinPrice.size ? Math.min(...decorMinPrice.values()) : null;
  const decorHubSearch = foldVi(
    `Trang trí Discord trang-tri-discord decor ${allCollections.map((c) => `${c.name} ${c.slug}`).join(" ")}`,
  );
  type ProdRow =
    | { kind: "premium"; key: string; p: WebProduct }
    | { kind: "boost"; key: "boost" }
    | { kind: "decorhub"; key: "decorhub" };
  const metaOf = (r: ProdRow): { type: RowType; cat: string; status: "on" | "off"; search: string } => {
    if (r.kind === "premium") {
      return {
        type: "premium",
        cat: r.p.category?.name || "Chưa phân loại",
        status: r.p.active ? "on" : "off",
        search: foldVi(`${r.p.name} ${r.p.slug}`),
      };
    }
    if (r.kind === "boost") {
      return { type: "boost", cat: "Discord", status: boostOn ? "on" : "off", search: foldVi("Boost Discord boost-discord") };
    }
    return {
      type: "decor",
      cat: "Discord",
      status: anyDecorActive ? "on" : "off",
      search: decorHubSearch,
    };
  };
  const allRows: ProdRow[] = [
    ...webProducts.map((p): ProdRow => ({ kind: "premium", key: `web-${p.id}`, p })),
    { kind: "boost", key: "boost" },
    ...(allCollections.length ? [{ kind: "decorhub", key: "decorhub" } as ProdRow] : []),
  ];
  const qFold = foldVi(q);
  const filteredRows = allRows.filter((r) => {
    const m = metaOf(r);
    return (
      (type === "all" || m.type === type) &&
      (cat === "all" || m.cat === cat) &&
      (status === "all" || m.status === status) &&
      (!qFold || m.search.includes(qFold))
    );
  });
  const totalRows = allRows.length;
  const totalFiltered = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
  const page = Math.min(pageReq, totalPages);
  const pageRows = filteredRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const fromRow = totalFiltered === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const toRow = Math.min(page * PAGE_SIZE, totalFiltered);
  const hasFilter = type !== "all" || cat !== "all" || status !== "all" || q !== "";
  const filterParams: Record<string, string> = {
    ...(q ? { q } : {}),
    ...(type !== "all" ? { type } : {}),
    ...(cat !== "all" ? { cat } : {}),
    ...(status !== "all" ? { status } : {}),
  };
  const segHref = (v: RowType | "all") => {
    const p = new URLSearchParams({ ...filterParams, ...(v !== "all" ? { type: v } : {}), page: "1" });
    if (v === "all") p.delete("type");
    const s = p.toString();
    return s ? `/tinklh/sanpham?${s}` : "/tinklh/sanpham";
  };

  /* BÌA AI: bìa nháp đang chờ duyệt (Setting ai_cover_draft_<id>)
   * + job sinh bìa gần nhất của từng sản phẩm Premium ở trang
   * hiện tại — nạp gộp 1 lượt cho khối Ảnh bìa trong form sửa. */
  const pagePremiumIds = pageRows.filter((r) => r.kind === "premium").map((r) => (r as { p: WebProduct }).p.id);
  const settingsAll = await getSettings().catch(() => ({}) as Record<string, string>);
  const coverDrafts = new Map<number, string>();
  for (const pid of pagePremiumIds) {
    const d = (settingsAll[aiCoverDraftKey(pid)] || "").trim();
    if (d) coverDrafts.set(pid, d);
  }
  const coverJobs = new Map<number, DashJobView>();
  if (pagePremiumIds.length) {
    const jobRows = await prisma.dashJob.findMany({
      where: { kind: { in: pagePremiumIds.map((i) => `ai_cover_${i}`) } },
      orderBy: { startedAt: "desc" },
    }).catch(() => [] as Parameters<typeof toDashJobView>[0][]);
    for (const r of jobRows) {
      const pid = Number(String(r.kind).replace("ai_cover_", ""));
      if (Number.isFinite(pid) && !coverJobs.has(pid)) coverJobs.set(pid, toDashJobView(r));
    }
  }

  const detailTd: CSSProperties = { background: "#fbfcfe", padding: "16px 20px" };

  /* ===== TẦNG 2 (view=collections): danh sách bộ — lọc
   * theo ô tìm sq + phân trang trên mảng đã nạp. ===== */
  const sqFold = foldVi(sq);
  const colsFiltered = view === "collections"
    ? allCollections.filter((c) => !sqFold || foldVi(`${c.name} ${c.slug}`).includes(sqFold))
    : [];
  const colsTotalPages = Math.max(1, Math.ceil(colsFiltered.length / PAGE_SIZE));
  const colsPage = Math.min(pageReq, colsTotalPages);
  const colsPageRows = colsFiltered.slice((colsPage - 1) * PAGE_SIZE, colsPage * PAGE_SIZE);
  const colsFrom = colsFiltered.length === 0 ? 0 : (colsPage - 1) * PAGE_SIZE + 1;
  const colsTo = Math.min(colsPage * PAGE_SIZE, colsFiltered.length);

  /* ===== TẦNG 3 (view=collection&col=<id>): món trong 1
   * bộ — nạp cả bộ, lọc foldVi + cắt trang ở bộ nhớ. ===== */
  const colId = view === "collection" ? Number(sp.col || "") : NaN;
  const collection = view === "collection"
    ? allCollections.find((c) => c.id === colId) ?? null
    : null;
  type DecorItem = {
    id: number; name: string; slug: string; active: boolean;
    imageUrl: string | null; variants: { price: number; active: boolean }[];
  };
  let itemTotal = 0;
  let itemPage = 1;
  let itemRows: DecorItem[] = [];
  if (collection) {
    /* Nạp hết món của bộ (mỗi bộ tối đa ~trăm món) rồi lọc
     * bằng foldVi + cắt trang ở bộ nhớ — ô tìm ở đây phải
     * bỏ dấu được như ô tìm ở bảng chính, contains của DB
     * chỉ không phân biệt hoa thường nên gõ không dấu là
     * trượt. */
    const allItems = await prisma.premiumProduct.findMany({
      where: { categoryId: collection.id, providerId: { not: null } },
      include: { variants: { select: { price: true, active: true } } },
      orderBy: { id: "asc" },
    }).catch(() => [] as DecorItem[]);
    const matched = sqFold
      ? allItems.filter((p) => foldVi(`${p.name} ${p.slug}`).includes(sqFold))
      : allItems;
    itemTotal = matched.length;
    itemPage = Math.min(pageReq, Math.max(1, Math.ceil(itemTotal / PAGE_SIZE)));
    itemRows = matched.slice((itemPage - 1) * PAGE_SIZE, itemPage * PAGE_SIZE);
  }
  const itemFrom = itemTotal === 0 ? 0 : (itemPage - 1) * PAGE_SIZE + 1;
  const itemTo = Math.min(itemPage * PAGE_SIZE, itemTotal);
  const pagerBar: CSSProperties = {
    display: "flex", alignItems: "center", gap: 12,
    padding: "14px 20px", borderTop: "1px solid var(--line-soft)", flexWrap: "wrap",
  };
  const searchSvg = (
    <svg className="ic sm" viewBox="0 0 24 24">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </svg>
  );

  /* ===== Render từng loại hàng (JSX giữ nguyên như trước
   * phân trang — chỉ hàng của TRANG HIỆN TẠI được render). */
  const renderPremium = (p: WebProduct) => {
    const key = `web-${p.id}`;
    const actPrices = p.variants.filter((v) => v.active && v.price > 0).map((v) => v.price);
    const minPrice = actPrices.length ? Math.min(...actPrices) : null;
    const pinned = homePins.products.includes(p.id);
    const img = p.logoUrl || p.imageUrl;
    return [
      <tr key={key}>
        <td>
          <div className="p-cell">
            <div className="thumb" style={img ? undefined : { background: p.color || "#3178fc" }}>
              {img ? <img src={img} alt="" /> : (p.name || "?").trim().charAt(0).toUpperCase()}
            </div>
            <div>
              <b>{p.name}</b>
              <span>{p.slug} · {p.variants.length} gói</span>
            </div>
          </div>
        </td>
        <td><span className="tag blue">Premium</span></td>
        <td>{p.category?.name || <span style={{ color: "var(--muted)" }}>Chưa phân loại</span>}</td>
        <td className="r">{minPrice != null ? <span className="money">{vnd(minPrice)}</span> : <span style={{ color: "var(--muted)" }}>Giá từ · Liên hệ</span>}</td>
        <td><span className={`badge ${p.active ? "green" : "gray"}`}><i />{p.active ? "Đang bán" : "Đang tắt"}</span></td>
        <td className="c">
          <form action={toggleHomePinAction} className="inline">
            <input type="hidden" name="kind" value="product" />
            <input type="hidden" name="id" value={p.id} />
            <input type="hidden" name="on" value={pinned ? "0" : "1"} />
            <button className={`btn sm ${pinned ? "orange" : "ghost"}`}>
              <PinIcon /> {pinned ? "Đã ghim" : "Ghim"}
            </button>
          </form>
        </td>
        <td>
          <div className="row-acts">
            <button type="button" className="btn soft sm" data-detail-btn={key}>
              <SendIcon /> Đăng giá
            </button>
            <button type="button" className="btn pri sm" data-detail-btn={key}>
              <EditIcon /> Sửa
            </button>
            <a className="btn violet sm" href={`/tinklh/goi?sp=web-${p.id}`}>
              <LayersIcon /> Quản lý gói
            </a>
          </div>
        </td>
      </tr>,
      <tr key={`${key}-detail`} data-detail={key} style={{ display: "none" }}>
        <td colSpan={7} style={detailTd}>
          <div className="stack" style={{ gap: 14 }}>
            <form action={saveWebProductAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="id" value={p.id} />
              <div className="min-w-44 flex-1"><label className={labelCls}>Tên sản phẩm</label><input name="name" defaultValue={p.name} className={inputCls} /></div>
              <div className="w-44"><label className={labelCls}>Danh mục</label>
                <select name="categoryId" defaultValue={p.categoryId ?? ""} className={inputCls}>
                  <option value="">— Không thuộc danh mục —</option>
                  {shopWebCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, paddingBottom: 10, fontSize: 13.5 }}>
                <label className="tk-sw"><input type="checkbox" name="active" defaultChecked={p.active} /><i /></label>
                Đang bán
              </span>
              <button className={btnPrimary}>Lưu</button>
              <div style={{ flexBasis: "100%" }}>
                <DashImageField id={`cover-${p.id}`} name="imageUrl" label="Ảnh bìa (tải lên hoặc để AI tạo bên dưới)" defaultValue={p.imageUrl || ""} />
              </div>
            </form>
            <div style={{ borderTop: "1px dashed var(--line-soft)", paddingTop: 12 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--muted)", letterSpacing: ".04em", textTransform: "uppercase", marginBottom: 8 }}>
                Bìa AI tự thiết kế
              </div>
              <AiCoverButton productId={p.id} hasCover={!!p.imageUrl} initialJob={coverJobs.get(p.id) ?? null} />
              {coverDrafts.get(p.id) && (
                <div className="flex flex-wrap items-start gap-3" style={{ marginTop: 12 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={coverDrafts.get(p.id)} alt="Bìa AI nháp" style={{ width: 320, maxWidth: "100%", borderRadius: 10, border: "1px solid var(--line-soft)" }} />
                  <div className="stack" style={{ gap: 8 }}>
                    <span className="tag amber">Bìa AI mới — chưa áp dụng</span>
                    <div className="flex flex-wrap gap-2">
                      <form action={applyAiCoverAction} className="inline">
                        <input type="hidden" name="id" value={p.id} />
                        <button className={btnPrimary}>Dùng bìa này</button>
                      </form>
                      <form action={discardAiCoverAction} className="inline">
                        <input type="hidden" name="id" value={p.id} />
                        <button className={btnGhost}>Bỏ bìa nháp</button>
                      </form>
                    </div>
                    <span className="text-xs text-slate-400">Bìa hiện tại vẫn đang dùng — chỉ thay khi bấm &quot;Dùng bìa này&quot;.</span>
                  </div>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PricePostButton family="PREMIUM_WEB" refId={String(p.id)} groups={pricePostGroups} directoryError={pricePostDirError} />
              <a href={`/tinklh/goi?sp=web-${p.id}`} className="btn violet sm"><LayersIcon /> Quản lý gói ({p.variants.length})</a>
              {!img && <span className="tag amber">Chưa có ảnh — tin đăng giá sẽ thiếu ảnh</span>}
            </div>
          </div>
        </td>
      </tr>,
    ];
  };

  const renderBoost = () => [
    <tr key="boost">
      <td>
        <div className="p-cell">
          <div className="thumb violet">B</div>
          <div>
            <b>Boost Discord</b>
            <span>boost-discord · /discord/boost · giá theo 2 giá mốc — sửa ở Quản lý gói</span>
          </div>
        </div>
      </td>
      <td><span className="tag violet">Boost</span></td>
      <td><span className="tag">Discord</span></td>
      <td className="r"><span className="money">{vnd(Math.min(boostBase.base1m, boostBase.base3m))}</span></td>
      <td><span className={`badge ${boostBadge.cls}`}><i />{boostBadge.label}</span></td>
      <td className="c">
        <form action={toggleHomePinAction} className="inline">
          <input type="hidden" name="kind" value="boost" />
          <input type="hidden" name="on" value={homePins.boost ? "0" : "1"} />
          <button className={`btn sm ${homePins.boost ? "orange" : "ghost"}`}>
            <PinIcon /> {homePins.boost ? "Đã ghim" : "Ghim"}
          </button>
        </form>
      </td>
      <td>
        <div className="row-acts">
          <button type="button" className="btn soft sm" data-detail-btn="boost">
            <SendIcon /> Đăng giá
          </button>
          <a className="btn violet sm" href="/tinklh/goi?sp=boost">
            <LayersIcon /> Quản lý gói
          </a>
        </div>
      </td>
    </tr>,
    <tr key="boost-detail" data-detail="boost" style={{ display: "none" }}>
      <td colSpan={7} style={detailTd}>
        <div className="flex flex-wrap items-center gap-2">
          <PricePostButton family="BOOST" refId="boost" groups={pricePostGroups} directoryError={pricePostDirError} />
          <span className="text-xs text-slate-400">
            Giá mốc: 2 boost · 1 tháng = {vnd(boostBase.base1m)} · 3 tháng = {vnd(boostBase.base3m)}.
          </span>
        </div>
      </td>
    </tr>,
  ];

  /* Hàng BỘ SƯU TẬP ở tầng 2 (view=collections): giữ switch
   * bật/tắt + Đăng giá như khi còn nằm ở bảng chính, thêm
   * nút "Xem sản phẩm" đi xuống tầng 3. */
  const renderCollectionRow = (c: Collection) => {
    const key = `decor-${c.id}`;
    const minPrice = decorMinPrice.get(c.id);
    const banner = decorBanner.get(c.id);
    return [
      <tr key={key}>
        <td>
          <div className="p-cell">
            <div className="thumb pink">
              {banner ? <img src={banner} alt="" /> : (c.name || "?").trim().charAt(0).toUpperCase()}
            </div>
            <div>
              <b>{c.name}</b>
              <span>{c.slug} · {c._count.products} sản phẩm</span>
            </div>
          </div>
        </td>
        <td className="r">{minPrice != null ? <span className="money">{vnd(minPrice)}</span> : <span style={{ color: "var(--muted)" }}>—</span>}</td>
        <td>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <form action={toggleDecorCollectionAction} className="inline">
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="active" value={c.active ? "0" : "1"} />
              <label className="tk-sw" title={c.active ? "Tắt bộ sưu tập" : "Bật bộ sưu tập"}>
                <input type="checkbox" data-autosubmit defaultChecked={c.active} />
                <i />
              </label>
            </form>
            <span className={`badge ${c.active ? "green" : "gray"}`}><i />{c.active ? "Đang bán" : "Đang tắt"}</span>
          </span>
        </td>
        <td>
          <div className="row-acts">
            <Link className="btn pri sm" href={`/tinklh/sanpham?view=collection&col=${c.id}`}>
              <LayersIcon /> Xem sản phẩm
            </Link>
            <button type="button" className="btn soft sm" data-detail-btn={key}>
              <SendIcon /> Đăng giá
            </button>
          </div>
        </td>
      </tr>,
      <tr key={`${key}-detail`} data-detail={key} style={{ display: "none" }}>
        <td colSpan={4} style={detailTd}>
          <div className="flex flex-wrap items-center gap-2">
            <PricePostButton family="DECOR" refId={String(c.id)} groups={pricePostGroups} directoryError={pricePostDirError} />
            <span className="text-xs text-slate-400">
              Giá theo % markup ở <a href="/tinklh/nguoncungcap" className="font-semibold text-brand-700 underline">Nguồn cung cấp</a>.
            </span>
          </div>
        </td>
      </tr>,
    ];
  };

  /* DÒNG TRANG TRÍ DUY NHẤT ở bảng chính (tầng 1 của cấu
   * trúc đi sâu): bấm "Bộ sưu tập" mới mở danh sách bộ. */
  const renderDecorHub = () => {
    const firstBanner = allCollections.map((c) => decorBanner.get(c.id)).find(Boolean);
    return (
      <tr key="decorhub">
        <td>
          <div className="p-cell">
            <div className="thumb pink">
              {firstBanner ? <img src={firstBanner} alt="" /> : "T"}
            </div>
            <div>
              <b>Trang trí Discord</b>
              <span>{allCollections.length} bộ sưu tập · {decorItemTotal} sản phẩm · bấm Bộ sưu tập để xem từng bộ</span>
            </div>
          </div>
        </td>
        <td><span className="tag pink">Trang trí</span></td>
        <td><span className="tag">Discord</span></td>
        <td className="r">{decorHubMin != null ? <span className="money">{vnd(decorHubMin)}</span> : <span style={{ color: "var(--muted)" }}>—</span>}</td>
        <td><span className={`badge ${anyDecorActive ? "green" : "gray"}`}><i />{anyDecorActive ? "Đang bán" : "Đang tắt"}</span></td>
        <td className="c">
          <form action={toggleHomePinAction} className="inline">
            <input type="hidden" name="kind" value="decor" />
            <input type="hidden" name="on" value={homePins.decor ? "0" : "1"} />
            <button className={`btn sm ${homePins.decor ? "orange" : "ghost"}`}>
              <PinIcon /> {homePins.decor ? "Đã ghim" : "Ghim"}
            </button>
          </form>
        </td>
        <td>
          <div className="row-acts">
            <Link className="btn violet sm" href="/tinklh/sanpham?view=collections">
              <LayersIcon /> Bộ sưu tập
            </Link>
          </div>
        </td>
      </tr>
    );
  };

  /* ===== VIEW TẦNG 2: danh sách bộ sưu tập ===== */
  const renderCollectionsView = () => (
    <section className="card">
      <div className="card-h" style={{ flexWrap: "wrap", gap: 10 }}>
        <Link className={btnGhost} href="/tinklh/sanpham">← Tất cả sản phẩm</Link>
        <div>
          <h3 style={{ margin: 0 }}>Trang trí Discord — Bộ sưu tập</h3>
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
            {colsFiltered.length} bộ sưu tập{sq ? <> khớp “{sq}”</> : ""} · {decorItemTotal} sản phẩm — bấm “Xem sản phẩm” để vào từng bộ.
          </span>
        </div>
        <div className="sp" />
        <form method="get" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="hidden" name="view" value="collections" />
          <div className="tb-search" style={{ flex: "0 1 220px", margin: 0 }}>
            {searchSvg}
            <input name="sq" placeholder="Tìm bộ sưu tập…" defaultValue={sq} />
          </div>
          <button className="btn pri sm">Tìm</button>
          {sq && <Link className="btn ghost sm" href="/tinklh/sanpham?view=collections">Xoá lọc</Link>}
        </form>
      </div>
      <ProductTableTools>
        <div className="tbl-wrap">
          <table className="tbl" style={{ minWidth: 860 }}>
            <thead>
              <tr>
                <th>Bộ sưu tập</th>
                <th className="r">Giá từ</th>
                <th>Trạng thái bán</th>
                <th className="r">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {colsPageRows.map((c) => renderCollectionRow(c))}
              {colsPageRows.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ textAlign: "center", color: "var(--muted)", padding: "26px 12px" }}>
                    Không có bộ sưu tập nào khớp ô tìm hiện tại.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div style={pagerBar}>
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
            Hiển thị <b style={{ color: "var(--ink)" }}>{colsFrom}–{colsTo}</b> trong{" "}
            <b style={{ color: "var(--ink)" }}>{colsFiltered.length}</b> bộ sưu tập.
          </span>
          <div className="sp" style={{ flex: 1 }} />
          <DashPager basePath="/tinklh/sanpham" params={{ view: "collections", ...(sq ? { sq } : {}) }} page={colsPage} total={colsFiltered.length} pageSize={PAGE_SIZE} />
        </div>
      </ProductTableTools>
    </section>
  );

  /* ===== VIEW TẦNG 3: các món trong 1 bộ ===== */
  const renderCollectionItemsView = () => {
    if (!collection) {
      return (
        <section className="card">
          <div className="card-b" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <Link className={btnGhost} href="/tinklh/sanpham?view=collections">← Danh sách bộ sưu tập</Link>
            <span style={{ color: "var(--muted)" }}>Không tìm thấy bộ sưu tập này — có thể bộ đã bị đồng bộ nguồn gỡ.</span>
          </div>
        </section>
      );
    }
    const banner = decorBanner.get(collection.id);
    return (
      <section className="card">
        <div className="card-h" style={{ flexWrap: "wrap", gap: 10 }}>
          <Link className={btnGhost} href="/tinklh/sanpham?view=collections">← Bộ sưu tập</Link>
          <div className="p-cell">
            <div className="thumb pink">
              {banner ? <img src={banner} alt="" /> : (collection.name || "?").trim().charAt(0).toUpperCase()}
            </div>
            <div>
              <b>{collection.name}</b>
              <span>{collection.slug} · {itemTotal} sản phẩm{sq ? <> khớp “{sq}”</> : ""}</span>
            </div>
          </div>
          <span className={`badge ${collection.active ? "green" : "gray"}`}><i />{collection.active ? "Đang bán" : "Đang tắt"}</span>
          <div className="sp" />
          <form method="get" style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="hidden" name="view" value="collection" />
            <input type="hidden" name="col" value={collection.id} />
            <div className="tb-search" style={{ flex: "0 1 220px", margin: 0 }}>
              {searchSvg}
              <input name="sq" placeholder="Tìm sản phẩm trong bộ…" defaultValue={sq} />
            </div>
            <button className="btn pri sm">Tìm</button>
            {sq && <Link className="btn ghost sm" href={`/tinklh/sanpham?view=collection&col=${collection.id}`}>Xoá lọc</Link>}
          </form>
        </div>
        <div className="tbl-wrap">
          <table className="tbl" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th>Sản phẩm</th>
                <th className="r">Giá</th>
                <th>Trạng thái</th>
                <th className="r">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {itemRows.map((p) => {
                const prices = p.variants.filter((v) => v.active && v.price > 0).map((v) => v.price);
                const min = prices.length ? Math.min(...prices) : null;
                const img = unwrapDecorImg(p.imageUrl);
                return (
                  <tr key={p.id}>
                    <td>
                      <div className="p-cell">
                        <div className="thumb pink">
                          {img ? <img src={img} alt="" /> : (p.name || "?").trim().charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <b>{p.name}</b>
                          <span>{p.slug}</span>
                        </div>
                      </div>
                    </td>
                    <td className="r">{min != null ? <span className="money">{vnd(min)}</span> : <span style={{ color: "var(--muted)" }}>—</span>}</td>
                    <td><span className={`badge ${p.active ? "green" : "gray"}`}><i />{p.active ? "Đang bán" : "Đang tắt"}</span></td>
                    <td>
                      <div className="row-acts">
                        <a className="btn soft sm" href={decorItemPath(collection.slug, p)} target="_blank" rel="noreferrer">
                          Xem trên web
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {itemRows.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ textAlign: "center", color: "var(--muted)", padding: "26px 12px" }}>
                    Bộ này chưa có sản phẩm nào{sq ? " khớp ô tìm" : ""}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div style={pagerBar}>
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
            Hiển thị <b style={{ color: "var(--ink)" }}>{itemFrom}–{itemTo}</b> trong{" "}
            <b style={{ color: "var(--ink)" }}>{itemTotal}</b> sản phẩm của bộ.
          </span>
          <div className="sp" style={{ flex: 1 }} />
          <DashPager basePath="/tinklh/sanpham" params={{ view: "collection", col: String(collection.id), ...(sq ? { sq } : {}) }} page={itemPage} total={itemTotal} pageSize={PAGE_SIZE} />
        </div>
      </section>
    );
  };

  return (
    <div className="stack">
      <DashHead title="Sản phẩm" />
      <DashFlash />

      {view === "collections" ? (
        renderCollectionsView()
      ) : view === "collection" ? (
        renderCollectionItemsView()
      ) : (
      <section className="card">
        <span id="premium" />
        <span id="premium-web" />
        {/* GHIM TRANG CHỦ: mục "Sản phẩm nổi bật" chỉ hiện
            sản phẩm đã ghim — ghim từng sản phẩm ở cột Ghim
            trong bảng; 2 thẻ lưới Boost/Trang trí ghim tại
            dải gọn này. */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 20px", borderBottom: "1px solid var(--line-soft)", background: "#fbfcfe" }}>
          <span style={{ fontWeight: 700, fontSize: 12.5, color: "var(--muted)", letterSpacing: ".04em", textTransform: "uppercase" }}>Ghim nổi bật:</span>
          <form action={toggleHomePinAction} className="inline">
            <input type="hidden" name="kind" value="boost" />
            <input type="hidden" name="on" value={homePins.boost ? "0" : "1"} />
            <button className={btnGhost}>{homePins.boost ? "Bỏ ghim thẻ Boost" : "Ghim thẻ Boost"}</button>
          </form>
          <form action={toggleHomePinAction} className="inline">
            <input type="hidden" name="kind" value="decor" />
            <input type="hidden" name="on" value={homePins.decor ? "0" : "1"} />
            <button className={btnGhost}>{homePins.decor ? "Bỏ ghim thẻ Trang trí" : "Ghim thẻ Trang trí"}</button>
          </form>
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>Đang ghim {homePins.products.length} sản phẩm.</span>
        </div>
        <ProductTableTools>
          <div className="card-h" style={{ borderBottom: 0, paddingBottom: 4 }}>
            <div className="toolbar" style={{ width: "100%" }}>
              <div className="seg">
                <Link className={type === "all" ? "on" : ""} href={segHref("all")}>Tất cả</Link>
                <Link className={type === "premium" ? "on" : ""} href={segHref("premium")}>Premium</Link>
                <Link className={type === "boost" ? "on" : ""} href={segHref("boost")}>Boost</Link>
                <Link className={type === "decor" ? "on" : ""} href={segHref("decor")}>Trang trí</Link>
              </div>
              <div className="grow" />
              <form method="get" style={{ display: "contents" }}>
                {type !== "all" && <input type="hidden" name="type" value={type} />}
                <div className="tb-search" style={{ flex: "0 1 195px", margin: 0 }}>
                  <svg className="ic sm" viewBox="0 0 24 24">
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-3.8-3.8" />
                  </svg>
                  <input name="q" placeholder="Tìm tên hoặc slug…" defaultValue={q} />
                </div>
                <select
                  className="input"
                  style={{ width: 168 }}
                  name="cat"
                  defaultValue={cat}
                  aria-label="Lọc theo danh mục"
                >
                  <option value="all">Danh mục: Tất cả</option>
                  {[...catLabels].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  className="input"
                  style={{ width: 168 }}
                  name="status"
                  defaultValue={status}
                  aria-label="Lọc theo trạng thái bán"
                >
                  <option value="all">Trạng thái: Tất cả</option>
                  <option value="on">Đang bán</option>
                  <option value="off">Đang tắt / hết hàng</option>
                </select>
                <button className="btn pri sm">Lọc</button>
                {hasFilter && <Link className="btn ghost sm" href="/tinklh/sanpham">Xoá lọc</Link>}
              </form>
            </div>
          </div>
          <div className="tbl-wrap">
            <table className="tbl" style={{ minWidth: 1060 }}>
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th>Loại</th>
                  <th>Danh mục</th>
                  <th className="r">Giá từ</th>
                  <th>Trạng thái bán</th>
                  <th className="c">Ghim</th>
                  <th className="r">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r) =>
                  r.kind === "premium" ? renderPremium(r.p) : r.kind === "boost" ? renderBoost() : renderDecorHub(),
                )}
                {pageRows.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: "center", color: "var(--muted)", padding: "26px 12px" }}>
                      Không có sản phẩm nào khớp bộ lọc hiện tại.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 20px", borderTop: "1px solid var(--line-soft)", flexWrap: "wrap" }}>
            <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
              Hiển thị <b style={{ color: "var(--ink)" }}>{fromRow}–{toRow}</b> trong{" "}
              <b style={{ color: "var(--ink)" }}>{totalFiltered}</b> dòng khớp lọc
              {hasFilter && <> (tổng {totalRows} dòng)</>} — mỗi sản phẩm một hàng, thao tác ngay trên bảng.
            </span>
            <div className="sp" style={{ flex: 1 }} />
            <DashPager basePath="/tinklh/sanpham" params={filterParams} page={page} total={totalFiltered} pageSize={PAGE_SIZE} />
          </div>
        </ProductTableTools>

        <div className="card-b" style={{ borderTop: "1px solid var(--line-soft)" }}>
          <details>
            <summary className="btn pri" style={{ display: "inline-flex", cursor: "pointer", listStyle: "none" }}>+ Thêm sản phẩm</summary>
            <form action={saveWebProductAction} className="flex flex-wrap items-end gap-2" style={{ marginTop: 14 }}>
              <div className="min-w-44 flex-1"><label className={labelCls}>Tên sản phẩm mới</label><input name="name" required className={inputCls} placeholder="Ví dụ: Netflix Premium" /></div>
              <div className="w-44"><label className={labelCls}>Danh mục</label>
                <select name="categoryId" className={inputCls}>
                  <option value="">— Không thuộc danh mục —</option>
                  {shopWebCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <input type="hidden" name="active" value="1" />
              <button className={btnPrimary}>Thêm sản phẩm</button>
              <div style={{ flexBasis: "100%" }}>
                <DashImageField id="new-cover" name="imageUrl" label="Ảnh bìa (để trống = AI tự thiết kế sau khi tạo)" defaultValue="" />
              </div>
            </form>
          </details>
        </div>
      </section>
      )}
    </div>
  );
}

import { NextRequest, NextResponse } from "next/server";
import { getWebDecorSearchIndex, type WebDecorSearchItem } from "@/lib/puni-decor-web";
import { getPubLocale } from "@/lib/locale";
import type { TranslateItem } from "@/lib/translate";
import { puniUserError, puniUserNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/shop/search?q= — TÌM KIẾM TOÀN HỆ
 * THỐNG cho thanh tìm kiếm của shop (Tín lệnh 2026-12-03
 * 21:46: "thanh tìm kiếm cho tìm được mọi sản phẩm có trên
 * hệ thống").
 *
 * Phạm vi TRƯỚC đây: lưới trang chủ chỉ lọc tại client trên
 * sản phẩm catalog + gói Boost đã nạp sẵn — món Trang trí
 * (1.690 món) và các bộ sưu tập KHÔNG nằm trong lưới chính
 * nên gõ tên món decor cụ thể không bao giờ ra.
 *
 * Route này phủ PHẦN CÒN THIẾU: toàn bộ món decor đang bán
 * + các bộ sưu tập. Khớp tên KHÔNG DẤU (gõ không dấu vẫn ra)
 * trên cả tên món lẫn tên bộ chứa món, khớp trên cả tên gốc
 * và tên đã bản địa hoá theo ngôn ngữ khách (decor có tên
 * VI/JA/KO trong bảng Translation). Catalog + Boost vẫn do
 * lưới lọc tại client như cũ (đã nạp sẵn, không cần gọi
 * thêm). Chỉ mục decor cache 60 giây ở tầng lib + cache bản
 * đã gấp dấu theo ngôn ngữ 60 giây ở đây — trang chủ không
 * tải gì thêm cho tới khi khách bắt đầu gõ (client debounce
 * 300ms mới gọi route này).
 *
 * Đọc công khai như catalog (payload không chứa gì riêng
 * của user); các route MUA vẫn gated như cũ.
 */

const fold = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");


type FoldedItem = { item: WebDecorSearchItem; fName: string; fCol: string; displayName: string; displayCol: string };
type FoldedCol = { id: number; name: string; slug: string; bannerUrl: string | null; productCount: number; fName: string; displayName: string };

const cache = new Map<string, { at: number; items: FoldedItem[]; cols: FoldedCol[] }>();

async function foldedIndex(lang: string): Promise<{ items: FoldedItem[]; cols: FoldedCol[] }> {
  const hit = cache.get(lang);
  if (hit && Date.now() - hit.at < 60_000) return hit;
  const { items, collections } = await getWebDecorSearchIndex();
  let nameOf = new Map<string, string>();
  let colNameOf = new Map<string, string>();
  try {
    const { localizeItems, trKey } = await import("@/lib/translate");
    const req: TranslateItem[] = [];
    for (const it of items) req.push({ entityType: "decorProduct", entityId: String(it.id), field: "name", source: it.name });
    for (const c of collections) req.push({ entityType: "decorCollection", entityId: String(c.id), field: "name", source: c.name });
    const m = await localizeItems(req, lang as never);
    for (const it of items) {
      const v = m.get(trKey("decorProduct", String(it.id), "name", lang as never));
      if (v) nameOf.set(String(it.id), v);
    }
    for (const c of collections) {
      const v = m.get(trKey("decorCollection", String(c.id), "name", lang as never));
      if (v) colNameOf.set(String(c.id), v);
    }
  } catch { /* lỗi tầng dịch -> tìm trên tên gốc */ }
  const foldedItems: FoldedItem[] = items.map((it) => {
    const displayName = nameOf.get(String(it.id)) ?? it.name;
    const displayCol = colNameOf.get(String(it.collectionId)) ?? it.collectionName;
    return {
      item: it,
      displayName,
      displayCol,
      fName: `${fold(it.name)} ${fold(displayName)}`,
      fCol: `${fold(it.collectionName)} ${fold(displayCol)}`,
    };
  });
  const foldedCols: FoldedCol[] = collections.map((c) => {
    const displayName = colNameOf.get(String(c.id)) ?? c.name;
    return { id: c.id, name: c.name, slug: c.slug, bannerUrl: c.bannerUrl, productCount: c.productCount, displayName, fName: `${fold(c.name)} ${fold(displayName)}` };
  });
  const entry = { at: Date.now(), items: foldedItems, cols: foldedCols };
  cache.set(lang, entry);
  return entry;
}

export async function GET(req: NextRequest) {
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  try {
    const q = (req.nextUrl.searchParams.get("q") || "").trim();
    const fq = fold(q);
    if (fq.length < 2) return NextResponse.json({ ok: true, items: [], collections: [] });
    const sel = await getPubLocale().catch(() => ({ lang: "vi" as const, currency: "VND" as const }));
    const { items, cols } = await foldedIndex(sel.lang);
    const matchedItems = items
      .filter((f) => f.fName.includes(fq) || f.fCol.includes(fq))
      .slice(0, 60)
      .map((f) => ({
        id: f.item.id, name: f.displayName, price: f.item.price,
        imageUrl: f.item.imageUrl, animUrl: f.item.animUrl, kind: f.item.kind,
        collectionId: f.item.collectionId, collectionName: f.displayCol, collectionSlug: f.item.collectionSlug,
      }));
    const matchedCols = cols
      .filter((c) => c.fName.includes(fq))
      .slice(0, 12)
      .map((c) => ({ id: c.id, name: c.displayName, slug: c.slug, bannerUrl: c.bannerUrl, productCount: c.productCount }));
    return NextResponse.json({ ok: true, items: matchedItems, collections: matchedCols });
  } catch (e) {
    return puniUserError(e);
  }
}

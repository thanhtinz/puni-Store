import { NextRequest, NextResponse } from "next/server";
import type { TranslateItem } from "@/lib/translate";
import { listWebDecorCollections, listWebDecorProducts, listWebDecorTryOn } from "@/lib/puni-decor-web";
import { requireWebShopUser } from "../_guard";
import { puniUserError } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/shop/decor — dữ liệu Trang trí Discord
 * cho khách web (chỉ cửa web như mọi route shop):
 *  - không tham số: danh sách BỘ SƯU TẬP đang bán (banner + số
 *    sản phẩm) cho trang decor;
 *  - ?collectionId=: sản phẩm trong 1 bộ (giá + gói + asset);
 *  - ?tryon=1[&collectionId=]: lưới món cho trang THỬ TRANG TRÍ
 *    (asset thật: imageUrl/animUrl + loại providerKind).
 */
/** Dịch tên bộ sưu tập / món decor / gói theo ngôn ngữ khách đã
 *  chọn (Pha 2): duyệt cây dữ liệu, thu thập (entity, field,
 *  source) rồi áp lại theo đúng nội dung nguồn. Lỗi -> giữ nguyên
 *  nguồn. Áp cho MỌI ngôn ngữ kể cả vi: nguồn decor là tiếng Anh
 *  nên khách VI cũng cần tra hàng lang=vi (localizeItems tự xử lý
 *  — chỉ tra cho entity decor). */
async function localizeDecorTree<T>(data: T): Promise<T> {
  try {
    const { getPubLocale } = await import("@/lib/locale");
    const sel = await getPubLocale();
    if (!data || typeof data !== "object") return data;
    const { localizeItems, trKey } = await import("@/lib/translate");
    const items: TranslateItem[] = [];
    const seen = new Set<string>();
    const walk = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { node.forEach(walk); return; }
      const o = node as Record<string, unknown>;
      const hasName = typeof o.name === "string" && typeof o.id !== "undefined";
      if (hasName) {
        const isVariant = "price" in o && !("slug" in o) && !("variants" in o);
        const isCollection = "slug" in o;
        const et = isCollection ? "decorCollection" : isVariant ? "decorVariant" : "decorProduct";
        const pushIt = (field: string, source: unknown) => {
          if (typeof source !== "string" || !source.trim()) return;
          const it: TranslateItem = { entityType: et, entityId: String(o.id), field, source };
          const k = trKey(it.entityType, it.entityId, it.field, sel.lang);
          if (!seen.has(k)) { seen.add(k); items.push(it); }
        };
        pushIt("name", o.name);
        pushIt("tagline", o.tagline);
      }
      Object.values(o).forEach(walk);
    };
    walk(data);
    if (!items.length) return data;
    const m = await localizeItems(items, sel.lang);
    const bySource = new Map<string, string>();
    for (const i of items) {
      const v = m.get(trKey(i.entityType, i.entityId, i.field, sel.lang));
      if (v) bySource.set(i.source, v);
    }
    const apply = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { node.forEach(apply); return; }
      const o = node as Record<string, unknown>;
      if (typeof o.name === "string" && bySource.has(o.name)) o.name = bySource.get(o.name);
      if (typeof o.tagline === "string" && bySource.has(o.tagline)) o.tagline = bySource.get(o.tagline);
      Object.values(o).forEach(apply);
    };
    const clone = JSON.parse(JSON.stringify(data)) as T;
    apply(clone);
    return clone;
  } catch {
    return data;
  }
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    if (sp.get("tryon")) {
      /* THỬ TRANG TRÍ vẫn cần phiên web (hồ sơ Discord THẬT của
       * người xem) — giữ cổng fail-closed như cũ. Danh sách bộ
       * + món ở dưới là ĐỌC CÔNG KHAI (trang chủ là cửa hàng
       * chính, khách chưa đăng nhập xem được). */
      const gate = await requireWebShopUser(req);
      if (!gate.ok) return gate.res;
      const cid = Number(sp.get("collectionId") || 0) || undefined;
      const data = await listWebDecorTryOn(cid);
      // Hồ sơ THẬT của người đang xem cho khung Thử trang trí (Tín
      // chốt 2026-12-01 22:57: bỏ hồ sơ mẫu giả): avatar + tên lấy
      // từ ĐÚNG identity cache Discord mà màn Hồ sơ /user và
      // avatar header dùng (getPuniDiscordIdentity — CDN theo
      // id+hash, hỗ trợ avatar động). Lỗi/không có danh tính thì
      // viewer = null, khung xem trước rơi về trung tính.
      let viewer: { displayName: string; username: string | null; avatarUrl: string; bannerUrl: string | null } | null = null;
      try {
        const { getPuniDiscordIdentity } = await import("@/lib/puni-discord-user");
        const idn = await getPuniDiscordIdentity(gate.user.discordId);
        viewer = {
          displayName: idn.globalName || idn.username || "",
          username: idn.username || null,
          avatarUrl: idn.avatarUrl,
          bannerUrl: idn.bannerUrl,
        };
      } catch { viewer = null; }
      return NextResponse.json({ ok: true, ...(await localizeDecorTree(data)), viewer });
    }
    const cid = Number(sp.get("collectionId") || 0);
    if (cid) {
      const data = await listWebDecorProducts(cid);
      if (!data) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
      return NextResponse.json({ ok: true, ...(await localizeDecorTree(data)) });
    }
    const collections = await listWebDecorCollections();
    return NextResponse.json({ ok: true, collections: await localizeDecorTree(collections) });
  } catch (e) {
    return puniUserError(e);
  }
}

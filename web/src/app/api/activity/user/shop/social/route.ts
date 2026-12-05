import { NextRequest, NextResponse } from "next/server";
import {
  cleanSocialEntity, getPuniSocialState, setPuniFavorite, setPuniPriceWatch,
} from "@/lib/puni-store-db";
import { optionalWebShopUser, requireWebShopUser } from "../_guard";
import { puniUserError } from "../../_shared";

export const dynamic = "force-dynamic";

/**
 * YÊU THÍCH + CHUÔNG BÁO GIÁ ở trang chi tiết công khai (Tín
 * lệnh 2026-12-03 18:08): 2 nút icon trên ảnh bìa của card hero.
 *  - GET ?type=<entityType>&id=<entityId>: trạng thái của chính
 *    khách (khách vãng lai -> loggedIn:false, cả hai đều false —
 *    KHÔNG lỗi, trang chi tiết vẫn xem bình thường).
 *  - POST {entityType, entityId, kind: "favorite"|"watch", on}:
 *    bật/tắt; BẮT BUỘC phiên web (requireWebShopUser) — khách
 *    chưa đăng nhập nhận 401, client mở popup đăng nhập tại chỗ
 *    (đúng cơ chế mua hàng). discordId chỉ lấy từ phiên.
 * Lưu bền ở DB puni_store (ProductFavorite / PriceWatch); giá
 * đổi thật -> lib/price-alerts quạt thông báo chuông + email.
 */
export async function GET(req: NextRequest) {
  const ent = cleanSocialEntity(req.nextUrl.searchParams.get("type"), req.nextUrl.searchParams.get("id"));
  if (!ent) return NextResponse.json({ ok: false, error: "bad_entity" }, { status: 400 });
  const user = await optionalWebShopUser(req);
  if (!user) return NextResponse.json({ ok: true, loggedIn: false, favorite: false, watching: false });
  try {
    const st = await getPuniSocialState(user.discordId, ent.entityType, ent.entityId);
    return NextResponse.json({ ok: true, loggedIn: true, ...st });
  } catch (e) {
    return puniUserError(e);
  }
}

export async function POST(req: NextRequest) {
  const gate = await requireWebShopUser(req);
  if (!gate.ok) return gate.res;
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 });
  }
  const ent = cleanSocialEntity(body.entityType, body.entityId);
  if (!ent) return NextResponse.json({ ok: false, error: "bad_entity" }, { status: 400 });
  const kind = String(body.kind || "");
  const on = body.on === true;
  try {
    if (kind === "favorite") {
      const r = await setPuniFavorite(gate.user.discordId, ent.entityType, ent.entityId, on);
      return NextResponse.json({ ok: true, ...r });
    }
    if (kind === "watch") {
      const r = await setPuniPriceWatch(gate.user.discordId, ent.entityType, ent.entityId, on);
      return NextResponse.json({ ok: true, ...r });
    }
    return NextResponse.json({ ok: false, error: "bad_kind" }, { status: 400 });
  } catch (e) {
    return puniUserError(e);
  }
}

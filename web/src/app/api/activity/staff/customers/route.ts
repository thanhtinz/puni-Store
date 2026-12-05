import { NextRequest, NextResponse } from "next/server";
import { listPuniUsers } from "@/lib/puni-store-db";
import {
  discordDefaultAvatarUrl,
  getPuniGuildMember,
  searchPuniGuildMembers,
} from "@/lib/puni-discord-user";
import { requireActivityStaff } from "../_guard";
import { puniStaffError, puniStaffNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

export type StaffCustomerHit = {
  id: string;
  username: string;
  globalName: string | null;
  displayName: string;
  avatarUrl: string;
  /** true = tìm thấy trong server nhưng CHƯA có dòng DiscordUser
   *  trong DB bot (khách mới) — vẫn chọn tạo đơn được. */
  isNew: boolean;
};

/** GET ?q=: ô chọn khách của form tạo đơn (Tín lệnh 2026-11-30
 *  19:53 — tìm theo username/tên hiển thị/Discord ID, cả khách
 *  MỚI): gộp 2 nguồn —
 *   (1) khách đã có trong DB bot (listPuniUsers);
 *   (2) TOÀN BỘ thành viên guild qua Discord REST: q là Discord ID
 *       đầy đủ -> tra đúng 1 member; q là chữ (>= 2 ký tự) ->
 *       members/search theo username/tên hiển thị.
 *  Thành viên guild chưa có trong DB được đánh dấu isNew và vẫn
 *  chọn được (lõi /taodon xử lý khách mới). Lỗi REST phía guild
 *  fail-soft: vẫn trả phần DB. Không có q -> danh sách khách DB
 *  gần nhất như trước. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  try {
    const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 80);
    const dbUsers = await listPuniUsers(q);
    const byId = new Map<string, StaffCustomerHit>();
    for (const u of dbUsers) {
      byId.set(u.id, {
        id: u.id,
        username: u.username,
        globalName: u.globalName,
        displayName: u.globalName || u.username,
        avatarUrl: discordDefaultAvatarUrl(u.id),
        isNew: false,
      });
    }
    if (q) {
      const guildHits = /^\d{5,25}$/.test(q)
        ? [await getPuniGuildMember(q).catch(() => null)].filter((x) => !!x)
        : await searchPuniGuildMembers(q).catch(() => []);
      const guildFirst: StaffCustomerHit[] = [];
      for (const h of guildHits) {
        const known = byId.get(h.id);
        const hit: StaffCustomerHit = {
          id: h.id,
          username: h.username || known?.username || "",
          globalName: h.globalName ?? known?.globalName ?? null,
          displayName: h.displayName,
          avatarUrl: h.avatarUrl,
          isNew: !known,
        };
        byId.delete(h.id);
        guildFirst.push(hit);
      }
      // Thành viên guild lên trước (dữ liệu Discord tươi nhất), sau
      // đó mới tới khách chỉ có trong DB.
      return NextResponse.json({ ok: true, customers: [...guildFirst, ...byId.values()].slice(0, 30) });
    }
    return NextResponse.json({ ok: true, customers: [...byId.values()] });
  } catch (e) {
    return puniStaffError(e);
  }
}

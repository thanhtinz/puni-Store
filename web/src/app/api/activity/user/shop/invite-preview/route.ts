import { NextRequest, NextResponse } from "next/server";
import { boostLevelFromCount, fetchDiscordInvitePreviewCached } from "@/lib/discord-invite";
import { requireWebShopUser } from "../_guard";

export const dynamic = "force-dynamic";

/**
 * POST /api/activity/user/shop/invite-preview — REVIEW SERVER cho
 * form mua Boost (Tín lệnh 2026-12-02): khách dán link invite ->
 * server tra invite CÔNG KHAI của Discord (không cần đăng nhập
 * Discord, không auth) và trả preview để khách tự xác nhận đúng
 * server trước khi tạo đơn: tên + icon + số thành viên/online +
 * số boost hiện tại + Level suy ra.
 *
 * Chống lạm dụng cơ bản: chỉ phiên web hợp lệ (guard), body chỉ
 * nhận 1 chuỗi invite ngắn, trích code bằng đúng parser của lib
 * (dạng lạ -> lỗi rõ, không gọi Discord), timeout 6s, cache 60s
 * theo code ở lib (form tra liên tục + route tạo đơn tra lại
 * cùng link không spam Discord API). Chỉ trả thông tin CÔNG KHAI
 * của invite — không lộ dữ liệu nào khác.
 *
 * Body: { invite } -> { ok: true, preview } | 400 { ok: false,
 * error, message } với message tiếng Việt sẵn cho form hiện.
 */
export async function POST(req: NextRequest) {
  const gate = await requireWebShopUser(req);
  if (!gate.ok) return gate.res;
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_body", message: "Yêu cầu không hợp lệ." }, { status: 400 });
  }
  const invite = typeof body.invite === "string" ? body.invite.slice(0, 300) : "";
  const res = await fetchDiscordInvitePreviewCached(invite, { timeoutMs: 6000 });
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error, message: res.message }, { status: 400 });
  }
  const p = res.preview;
  return NextResponse.json({
    ok: true,
    preview: {
      code: p.code,
      guildId: p.guildId,
      guildName: p.guildName,
      iconUrl: p.iconUrl,
      memberCount: p.memberCount,
      presenceCount: p.presenceCount,
      boostCount: p.boostCount,
      boostLevel: boostLevelFromCount(p.boostCount),
      expiresAt: p.expiresAt,
    },
  });
}

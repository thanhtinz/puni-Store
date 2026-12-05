import { NextRequest, NextResponse } from "next/server";
import {
  botBridgeSecretOk,
  prepareAdminLaunch,
  prepareStaffLaunch,
  prepareUserLaunch,
  recordShopBotHeartbeat,
  recordTicketBotHeartbeat,
} from "@/lib/bot-bridge";

export const dynamic = "force-dynamic";

/**
 * POST /api/bot/bridge — cầu nối NỘI BỘ cho bot puni-Store (repo/DB
 * riêng) gọi sang web quản lý. Xác thực bằng header
 * `x-bot-bridge-secret` (khoá dùng chung, so sánh hằng-thời-gian ở
 * lib/bot-bridge). Chỉ 3 action:
 *  - "heartbeat" {bot:"shop"|"ticket", ...}: ghi nhịp tim trạng thái
 *    bot vào Setting để dashboard Vận hành bot báo online đúng.
 *  - "adminLaunch" {discordId}: kiểm allowlist + công tắc Mini App
 *    và ghi launch intent cho lệnh /admin (bot tự launchActivity).
 *  - "userLaunch" {discordId}: ghi launch intent đích "user" cho
 *    lệnh /user — MỌI user đều mở được (không allowlist), chỉ giữ
 *    công tắc Mini App (bot tự launchActivity).
 * Mọi lỗi đều fail-closed (401/400), không lộ chi tiết nội bộ.
 */
export async function POST(req: NextRequest) {
  const provided = req.headers.get("x-bot-bridge-secret") || req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!(await botBridgeSecretOk(provided))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 });
  }

  try {
    if (body.action === "heartbeat") {
      if (body.bot === "shop") await recordShopBotHeartbeat(body);
      else if (body.bot === "ticket") await recordTicketBotHeartbeat(body);
      else return NextResponse.json({ ok: false, error: "bad_bot" }, { status: 400 });
      return NextResponse.json({ ok: true });
    }
    if (body.action === "adminLaunch") {
      const r = await prepareAdminLaunch(body.discordId);
      return NextResponse.json(r, { status: r.ok ? 200 : r.reason === "bad_request" ? 400 : 403 });
    }
    if (body.action === "userLaunch") {
      const r = await prepareUserLaunch(body.discordId);
      return NextResponse.json(r, { status: r.ok ? 200 : r.reason === "bad_request" ? 400 : 403 });
    }
    if (body.action === "staffLaunch") {
      const r = await prepareStaffLaunch(body.discordId);
      return NextResponse.json(r, { status: r.ok ? 200 : r.reason === "bad_request" ? 400 : 403 });
    }
    return NextResponse.json({ ok: false, error: "bad_action" }, { status: 400 });
  } catch (e) {
    console.error("[bot-bridge]", e);
    return NextResponse.json({ ok: false, error: "server_error" }, { status: 500 });
  }
}

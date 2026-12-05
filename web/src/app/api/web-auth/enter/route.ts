import { NextRequest, NextResponse } from "next/server";
import {
  ACTIVITY_COOKIE, WEB_SESSION_TTL_MS, createWebActivitySession, getActivitySessionFromToken,
} from "@/lib/discord-activity";
import { isWebSurface, webSurfaceGate } from "@/lib/web-auth";
import { DASH_ORIGIN } from "@/lib/discord-dash";
import { writeAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * MỘT PHIÊN CHO CẢ 4 KHU (Tín lệnh 2026-12-01 20:28): người đã
 * đăng nhập web MỘT lần (phiên Activity via="web") đi sang bề
 * mặt khác (/user <-> /staff <-> /admin) KHÔNG phải đăng nhập
 * lại — route này đổi đích của phiên (tgt) sau khi kiểm VAI
 * TƯƠI fail-closed đúng cổng của bề mặt đích (webSurfaceGate:
 * staff = role guild đọc tươi, admin = allowlist). Không đủ vai
 * -> về bề mặt đích với ?denied=1 (vỏ web hiện thẻ từ chối như
 * luồng đăng nhập thẳng). Chưa có phiên -> về luồng đăng nhập.
 * Phiên GOOGLE chỉ dùng được ở /user (mức khách): xin sang
 * staff/admin -> denied (các khu đó gắn chặt danh tính Discord).
 */
export async function GET(req: NextRequest) {
  const surfaceRaw = req.nextUrl.searchParams.get("surface");
  const surface = isWebSurface(surfaceRaw) ? surfaceRaw : "user";
  const back = (path: string) => NextResponse.redirect(new URL(path, DASH_ORIGIN));

  const token = req.cookies.get(ACTIVITY_COOKIE)?.value;
  const session = await getActivitySessionFromToken(token);
  if (!session || session.via !== "web") {
    return back(`/api/web-auth/login?surface=${surface}`);
  }
  if (session.provider === "google") {
    if (surface !== "user") return back(`/${surface}?denied=1`);
    if (session.target === "user") return back("/profile");
  }
  const gate = await webSurfaceGate(surface, session.discordId);
  if (!gate.allowed) {
    await writeAudit({
      actorId: null,
      actorName: `discord:${session.discordId}`,
      role: "WEB_DENIED",
      action: "web.enter.denied",
      targetType: "web_surface",
      targetId: surface,
      detail: `Phiên web sẵn có xin sang /${surface} nhưng không đủ vai (${gate.reason || "denied"})`,
      ip: "",
    }).catch(() => {});
    return back(`/${surface}?denied=1`);
  }
  const { token: fresh } = await createWebActivitySession(
    session.discordId,
    session.username,
    surface,
    session.provider === "google" ? "google" : undefined,
  );
  const res = back(`/${surface}`);
  res.cookies.set(ACTIVITY_COOKIE, fresh, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(WEB_SESSION_TTL_MS / 1000),
  });
  return res;
}

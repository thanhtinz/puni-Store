import { NextRequest, NextResponse } from "next/server";
import { activityCookieHeader, createActivitySessionFromCode } from "@/lib/discord-activity";
import { rateLimitExceeded, rateLimitExceededShared, clientIp } from "@/lib/rate-limit";
import { readBodyCapped } from "@/lib/http-body";

/**
 * POST /api/activity/token — đổi authorization code (SDK authorize
 * của Discord Activities) lấy PHIÊN Mini App (GĐ0,
 * docs/DAC-TA-DISCORD-MINIAPP-v1.md mục 4.4).
 *
 * Body: { code }. Server đổi code bằng client_secret (chỉ ở server),
 * tự lấy danh tính từ /users/@me — KHÔNG nhận bất kỳ discordId nào
 * từ client. Thành công: trả hồ sơ (tên + số dư ví + launch intent)
 * + token phiên trong body (SPA giữ ở bộ nhớ, gửi Bearer) + cookie
 * phiên theo chỉ dẫn iframe của Discord (Domain discordsays.com,
 * SameSite=None; Partitioned). Mọi lỗi đều fail-closed:
 * 400 missing_code / 401 exchange_failed|identity_failed /
 * 503 not_configured (chưa có Client Secret) / 429 quá tần suất.
 */
export async function POST(req: NextRequest) {
  const ip = clientIp(req.headers);
  if (
    rateLimitExceeded(`activity-token|${ip}`, 30, 10 * 60 * 1000) ||
    (await rateLimitExceededShared(`activity-token|${ip}`, 30, 10 * 60 * 1000, { failClosed: true }))
  ) {
    return NextResponse.json({ ok: false, error: "too_many_requests" }, { status: 429 });
  }
  const raw = await readBodyCapped(req, 16 * 1024);
  if (raw === null) return NextResponse.json({ ok: false, error: "body_too_large" }, { status: 413 });
  let code = "";
  try {
    code = String(JSON.parse(raw || "{}").code || "").trim();
  } catch {
    code = "";
  }
  if (!code || code.length > 512) {
    return NextResponse.json({ ok: false, error: "missing_code" }, { status: 400 });
  }
  const r = await createActivitySessionFromCode(code);
  if (!r.ok) {
    const status = r.error === "not_configured" ? 503 : 401;
    return NextResponse.json({ ok: false, error: r.error }, { status });
  }
  const res = NextResponse.json({ ok: true, sessionToken: r.token, profile: r.profile });
  res.headers.append("Set-Cookie", activityCookieHeader(r.token));
  return res;
}

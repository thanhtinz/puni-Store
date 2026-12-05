import { NextRequest, NextResponse } from "next/server";
import { getStudioSession } from "@/lib/studio-dash";
import { sendToWebhook } from "@/lib/studio-store";
import { rateLimitExceeded, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Gửi payload tới 1 webhook đã lưu: phiên OWNER + rate limit +
 *  validate đầy đủ phía server trước khi chạm Discord (trong store). */
export async function POST(req: NextRequest) {
  const session = await getStudioSession();
  if (!session) return NextResponse.json({ ok: false, error: "Chưa đăng nhập." }, { status: 401 });
  if (rateLimitExceeded(`studio:send:${session.discordId}:${clientIp(req.headers)}`, 20, 60_000)) {
    return NextResponse.json({ ok: false, error: "Gửi quá nhanh — thử lại sau ít phút." }, { status: 429 });
  }
  const body: any = await req.json().catch(() => null);
  if (!body || !Number.isInteger(body.webhookId) || typeof body.payload !== "object" || body.payload === null) {
    return NextResponse.json({ ok: false, error: "Thiếu webhookId hoặc payload." }, { status: 400 });
  }
  const r = await sendToWebhook(session.discordId, body.webhookId, body.payload, Number.isInteger(body.designId) ? body.designId : null);
  return NextResponse.json({ ok: r.ok, status: r.status, responseCode: r.responseCode, error: r.error || null, logId: r.logId }, { status: r.ok ? 200 : 400 });
}

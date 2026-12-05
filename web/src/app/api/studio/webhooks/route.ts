import { NextRequest, NextResponse } from "next/server";
import { getStudioSession } from "@/lib/studio-dash";
import { addWebhook } from "@/lib/studio-store";
import { rateLimitExceeded, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Thêm webhook: phiên OWNER + rate limit; server xác thực URL với
 *  Discord rồi mới lưu (URL lưu mã hoá, response chỉ trả DTO an toàn). */
export async function POST(req: NextRequest) {
  const session = await getStudioSession();
  if (!session) return NextResponse.json({ ok: false, error: "Chưa đăng nhập." }, { status: 401 });
  if (rateLimitExceeded(`studio:addwh:${session.discordId}:${clientIp(req.headers)}`, 10, 60_000)) {
    return NextResponse.json({ ok: false, error: "Thao tác quá nhanh — thử lại sau ít phút." }, { status: 429 });
  }
  const body: any = await req.json().catch(() => null);
  if (!body || typeof body.url !== "string") {
    return NextResponse.json({ ok: false, error: "Thiếu URL webhook." }, { status: 400 });
  }
  const r = await addWebhook(session.discordId, body.url, {
    name: typeof body.name === "string" ? body.name : undefined,
    note: typeof body.note === "string" ? body.note : undefined,
    folderId: Number.isInteger(body.folderId) ? body.folderId : null,
  });
  if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
  return NextResponse.json({ ok: true, webhook: r.webhook });
}

import { NextRequest, NextResponse } from "next/server";
import { getStudioSession } from "@/lib/studio-dash";
import { createDesign } from "@/lib/studio-store";
import { validateStudioPayload } from "@/lib/studio";
import { rateLimitExceeded, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Tạo thiết kế mới từ editor (validate phía server trước khi lưu). */
export async function POST(req: NextRequest) {
  const session = await getStudioSession();
  if (!session) return NextResponse.json({ ok: false, error: "Chưa đăng nhập." }, { status: 401 });
  if (rateLimitExceeded(`studio:design:${session.discordId}:${clientIp(req.headers)}`, 60, 60_000)) {
    return NextResponse.json({ ok: false, error: "Lưu quá nhanh — thử lại sau." }, { status: 429 });
  }
  const body: any = await req.json().catch(() => null);
  if (!body || typeof body.payload !== "object" || body.payload === null) {
    return NextResponse.json({ ok: false, error: "Thiếu payload." }, { status: 400 });
  }
  const v = validateStudioPayload(body.payload);
  if (!v.ok) return NextResponse.json({ ok: false, errors: v.errors }, { status: 400 });
  const d = await createDesign(session.discordId, typeof body.title === "string" ? body.title : "", body.payload);
  return NextResponse.json({ ok: true, design: d });
}

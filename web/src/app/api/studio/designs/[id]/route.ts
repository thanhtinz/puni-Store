import { NextRequest, NextResponse } from "next/server";
import { getStudioSession } from "@/lib/studio-dash";
import { updateDesign, deleteDesign } from "@/lib/studio-store";
import { validateStudioPayload } from "@/lib/studio";
import { rateLimitExceeded, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Cập nhật thiết kế (lưu + autosave từ editor). Khoá owner trong store. */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getStudioSession();
  if (!session) return NextResponse.json({ ok: false, error: "Chưa đăng nhập." }, { status: 401 });
  if (rateLimitExceeded(`studio:design:${session.discordId}:${clientIp(req.headers)}`, 120, 60_000)) {
    return NextResponse.json({ ok: false, error: "Lưu quá nhanh — thử lại sau." }, { status: 429 });
  }
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return NextResponse.json({ ok: false, error: "ID không hợp lệ." }, { status: 400 });
  const body: any = await req.json().catch(() => null);
  if (!body || (body.payload === undefined && body.title === undefined)) {
    return NextResponse.json({ ok: false, error: "Không có gì để cập nhật." }, { status: 400 });
  }
  if (body.payload !== undefined) {
    const v = validateStudioPayload(body.payload);
    if (!v.ok) return NextResponse.json({ ok: false, errors: v.errors }, { status: 400 });
  }
  const d = await updateDesign(session.discordId, id, {
    title: typeof body.title === "string" ? body.title : undefined,
    payload: body.payload,
  });
  if (!d) return NextResponse.json({ ok: false, error: "Không tìm thấy thiết kế." }, { status: 404 });
  return NextResponse.json({ ok: true, design: d });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getStudioSession();
  if (!session) return NextResponse.json({ ok: false, error: "Chưa đăng nhập." }, { status: 401 });
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return NextResponse.json({ ok: false, error: "ID không hợp lệ." }, { status: 400 });
  const ok = await deleteDesign(session.discordId, id);
  return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
}

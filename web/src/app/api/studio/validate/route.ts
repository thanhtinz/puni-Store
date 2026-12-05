import { NextRequest, NextResponse } from "next/server";
import { getStudioSession } from "@/lib/studio-dash";
import { validateStudioPayload } from "@/lib/studio";
import { rateLimitExceeded, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Validate payload theo giới hạn Discord (dùng cho JSON editor). */
export async function POST(req: NextRequest) {
  const session = await getStudioSession();
  if (!session) return NextResponse.json({ ok: false, error: "Chưa đăng nhập." }, { status: 401 });
  if (rateLimitExceeded(`studio:validate:${session.discordId}:${clientIp(req.headers)}`, 60, 60_000)) {
    return NextResponse.json({ ok: false, error: "Kiểm tra quá nhanh — thử lại sau." }, { status: 429 });
  }
  const body: any = await req.json().catch(() => null);
  if (!body || typeof body.payload !== "object" || body.payload === null) {
    return NextResponse.json({ ok: false, error: "Thiếu payload." }, { status: 400 });
  }
  const v = validateStudioPayload(body.payload);
  return NextResponse.json({ ok: v.ok, errors: v.errors });
}

import { NextRequest, NextResponse } from "next/server";
import { applyPuniCouponToOrder, removePuniCouponFromOrder } from "@/lib/puni-store-db";
import { getPuniDiscordIdentity } from "@/lib/puni-discord-user";
import { requireActivityUser } from "../../../_guard";
import { puniUserError, puniUserNotConfigured } from "../../../_shared";

export const dynamic = "force-dynamic";

function cleanCode(code: string): string | null {
  const clean = (code || "").trim().toUpperCase();
  return /^PUNI\d{6,}$/.test(clean) ? clean : null;
}

/**
 * POST /api/activity/user/order/[code]/coupon { code } — khách áp
 * mã giảm giá vào đơn CỦA CHÍNH MÌNH đang chờ thanh toán. Mọi kiểm
 * tra (điều kiện + eligibility theo đối tượng) ở lib phía server;
 * userId chỉ lấy từ phiên, role lấy từ dữ liệu member Discord.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  const { code } = await params;
  const orderCode = cleanCode(code);
  if (!orderCode) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Body không hợp lệ." }, { status: 400 });
  }
  try {
    const identity = await getPuniDiscordIdentity(gate.user.discordId);
    const result = await applyPuniCouponToOrder(gate.user.discordId, orderCode, body.code, identity.roles);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    // Đơn của người khác = 404 như không tồn tại (khớp mặt chi
    // tiết đơn — không lộ việc đơn có tồn tại hay không).
    if (e instanceof Error && e.message === "Không tìm thấy đơn.") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    return puniUserError(e);
  }
}

/** DELETE — khách bỏ mã giảm giá khỏi đơn của chính mình. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  const { code } = await params;
  const orderCode = cleanCode(code);
  if (!orderCode) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  try {
    const result = await removePuniCouponFromOrder(gate.user.discordId, orderCode);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    if (e instanceof Error && e.message === "Không tìm thấy đơn.") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    return puniUserError(e);
  }
}

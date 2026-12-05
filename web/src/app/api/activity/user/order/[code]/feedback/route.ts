import { NextRequest, NextResponse } from "next/server";
import {
  getPuniBoostOrderFeedback, getPuniBoostOrderFormData,
  getPuniFeedbackFormData, getPuniOrderFeedback,
  submitPuniBoostFeedback, submitPuniOrderFeedback,
} from "@/lib/puni-store-db";
import { requireActivityUser } from "../../../_guard";
import { puniUserError, puniUserNotConfigured } from "../../../_shared";

export const dynamic = "force-dynamic";

/**
 * Feedback theo ĐƠN trong Mini App /user (Tín chốt 2026-11-30):
 *  GET  /api/activity/user/order/[code]/feedback — feedback đã gửi
 *       của chính chủ đơn (null = chưa gửi).
 *  POST /api/activity/user/order/[code]/feedback {content} — gửi
 *       feedback cho đơn ĐÃ GIAO của chính mình; 1 đơn 1 feedback
 *       (đã gửi -> already:true, không ghi trùng). Chủ đơn chỉ lấy
 *       từ phiên — body không mang userId.
 * Đơn BOOST (mã BST — Tín lệnh 2026-12-03 14:42): cùng route,
 * rẽ sang đường boost của lib (neo đơn PuniBoostOrder FULFILLED,
 * ghi vào kênh đánh giá của sản phẩm Boost) — trước đây mã BST
 * bị 404 ở đây nên đơn boost không gửi feedback theo đơn được.
 */
function cleanCode(code: string): string | null {
  const clean = (code || "").trim().toUpperCase();
  return /^(?:PUNI|BST)\d{6,}$/.test(clean) ? clean : null;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  const { code } = await params;
  const clean = cleanCode(code);
  if (!clean) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  try {
    if (clean.startsWith("BST")) {
      const [feedback, form] = await Promise.all([
        getPuniBoostOrderFeedback(gate.user.discordId, clean),
        getPuniBoostOrderFormData(gate.user.discordId, clean).catch(() => null),
      ]);
      return NextResponse.json({ ok: true, feedback, form });
    }
    const [feedback, form] = await Promise.all([
      getPuniOrderFeedback(gate.user.discordId, clean),
      getPuniFeedbackFormData(gate.user.discordId, clean).catch(() => null),
    ]);
    return NextResponse.json({ ok: true, feedback, form });
  } catch (e) {
    return puniUserError(e);
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  const { code } = await params;
  const clean = cleanCode(code);
  if (!clean) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  let body: Record<string, unknown> | null = null;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  if (!body) return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 });
  try {
    if (clean.startsWith("BST")) {
      // Đơn Boost: productId do SERVER chốt (sản phẩm Boost) —
      // không nhận productId từ body để khỏi ghi chệch kênh.
      const r = await submitPuniBoostFeedback(gate.user.discordId, clean, {
        content: body.content,
        rating: body.rating,
        imageUrl: body.imageUrl,
      });
      return NextResponse.json({ ok: true, ...r });
    }
    const r = await submitPuniOrderFeedback(gate.user.discordId, clean, {
      content: body.content,
      rating: body.rating,
      productId: body.productId,
      imageUrl: body.imageUrl,
    });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return puniUserError(e);
  }
}

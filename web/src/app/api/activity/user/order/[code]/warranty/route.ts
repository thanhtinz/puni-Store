import { NextRequest, NextResponse } from "next/server";
import { getPuniWarrantyState, requestPuniWarranty } from "@/lib/puni-store-db";
import { requireActivityUser } from "../../../_guard";
import { puniUserError, puniUserNotConfigured } from "../../../_shared";

export const dynamic = "force-dynamic";

/**
 * Ticket BẢO HÀNH theo đơn trong Mini App /user (Tín lệnh
 * 2026-11-30 18:43 EST):
 *  GET  /api/activity/user/order/[code]/warranty — trạng thái
 *       bảo hành của đơn của CHÍNH khách (none/opening/open/
 *       blocked/error/unavailable + link kênh khi đã mở). Đơn
 *       của người khác / không tồn tại -> 404 như nhau.
 *  POST /api/activity/user/order/[code]/warranty — khách bấm
 *       nút Bảo hành: ghi job WarrantyTicketJob cho bot mở
 *       ticket; bấm lại trả đúng trạng thái hiện có, không tạo
 *       trùng. Chủ đơn chỉ lấy từ phiên — body không mang gì.
 */
function cleanCode(code: string): string | null {
  const clean = (code || "").trim().toUpperCase();
  return /^PUNI\d{6,}$/.test(clean) ? clean : null;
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
    const warranty = await getPuniWarrantyState(gate.user.discordId, clean);
    if (!warranty) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true, warranty });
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
  try {
    const warranty = await requestPuniWarranty(gate.user.discordId, clean);
    return NextResponse.json({ ok: true, warranty });
  } catch (e) {
    // Đơn của người khác = 404 như không tồn tại (khớp mặt chi
    // tiết đơn — không lộ việc đơn có tồn tại hay không).
    if (e instanceof Error && e.message === "Không tìm thấy đơn.") {
      return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    }
    return puniUserError(e);
  }
}

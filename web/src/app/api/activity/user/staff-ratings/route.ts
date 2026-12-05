import { NextRequest, NextResponse } from "next/server";
import { getPuniStaffList, submitPuniStaffRating } from "@/lib/puni-staff-rating";
import { getActivitySession } from "@/lib/discord-activity";
import { requireActivityUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../_shared";

/**
 * Đánh giá nhân viên CHỈ có trong Mini App (Tín lệnh 2026-12-01
 * 20:06: cửa web ẩn hẳn tính năng này) — phiên via="web" gọi vào
 * bị chặn fail-closed ở cả GET lẫn POST, không chỉ ẩn ở giao diện.
 * Phiên Mini App (không có via) đi qua bình thường.
 */
async function blockWebDoor(req: NextRequest): Promise<NextResponse | null> {
  const session = await getActivitySession(req).catch(() => null);
  if (session?.via === "web") {
    return NextResponse.json({ ok: false, error: "miniapp_only" }, { status: 403 });
  }
  return null;
}

export const dynamic = "force-dynamic";

/**
 * Đánh giá nhân viên ẨN DANH trong Mini App /user (Tín lệnh
 * 2026-11-30 18:50 EST):
 *  GET  — danh sách nhân viên THẬT của server (role Nhân viên /
 *         Quản lý) để khách chọn người đánh giá. CHỈ trả thông
 *         tin nhân viên — không có bất kỳ dữ liệu đánh giá nào.
 *  POST { staffId, stars, comment } — gửi 1 đánh giá. Người gửi
 *         CHỈ lấy từ phiên; server kiểm lại staffId thuộc danh
 *         sách nhân viên thật (không đánh giá được người ngoài),
 *         chặn tự đánh giá chính mình, sao 1..5, và chống spam
 *         1 lần/ngày/nhân viên bằng raterHash một chiều (bảng
 *         KHÔNG lưu định danh người gửi — xem lib
 *         puni-staff-rating).
 * Không có method nào cho khách ĐỌC đánh giá — ẩn danh tuyệt đối.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const blocked = await blockWebDoor(req);
  if (blocked) return blocked;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  try {
    const staff = await getPuniStaffList();
    return NextResponse.json(
      { ok: true, staff },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return puniUserError(e);
  }
}

export async function POST(req: NextRequest) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const blocked = await blockWebDoor(req);
  if (blocked) return blocked;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  let body: Record<string, unknown> | null = null;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  if (!body) return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 });
  try {
    const staffId = typeof body.staffId === "string" ? body.staffId.trim() : "";
    // Kiểm lại phía server: chỉ đánh giá được nhân viên THẬT
    // đang giữ role trong server (danh sách có cache 10 phút).
    const staff = await getPuniStaffList();
    const target = staff.find((m) => m.discordId === staffId);
    if (!target) {
      return NextResponse.json({ ok: false, error: "Nhân viên không hợp lệ hoặc đã rời đội ngũ hỗ trợ." }, { status: 400 });
    }
    if (target.discordId === gate.user.discordId) {
      return NextResponse.json({ ok: false, error: "Bạn không thể tự đánh giá chính mình." }, { status: 400 });
    }
    const r = await submitPuniStaffRating({
      raterDiscordId: gate.user.discordId,
      staffId: target.discordId,
      staffName: target.name,
      stars: body.stars,
      comment: body.comment,
    });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return puniUserError(e);
  }
}

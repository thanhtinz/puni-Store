import { NextRequest, NextResponse } from "next/server";
import { listPuniStaffRatings } from "@/lib/puni-staff-rating";
import { discordDefaultAvatarUrl, getPuniDiscordIdentity } from "@/lib/puni-discord-user";
import { requireActivityAdmin } from "../../_guard";
import { puniError, puniNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/admin/puni-store/staff-ratings?staffId=&page=N
 * — Đánh giá nhân viên ẨN DANH cho ADMIN (Tín lệnh 2026-11-30):
 * tổng quan điểm trung bình + số lượt theo từng nhân viên (kèm
 * avatar/tên Discord hiện tại của NHÂN VIÊN được đánh giá) và
 * danh sách nhận xét mới nhất (lọc theo nhân viên, phân trang).
 * Đánh giá ẩn danh ở tầng dữ liệu: bảng không lưu định danh
 * người gửi và lib đọc không select raterHash — payload này
 * KHÔNG chứa bất kỳ thông tin nào về người đã đánh giá.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const page = parseInt(req.nextUrl.searchParams.get("page") ?? "1", 10);
  const staffId = (req.nextUrl.searchParams.get("staffId") ?? "").trim();
  try {
    const r = await listPuniStaffRatings({
      staffId: staffId || undefined,
      page: Number.isFinite(page) ? page : 1,
      pageSize: 20,
    });
    // Avatar + tên hiện tại của nhân viên (người ĐƯỢC đánh giá)
    // — tra danh tính Discord có cache; lỗi thì lùi về tên đã
    // chụp lúc gửi + avatar mặc định theo ID.
    const summary = await Promise.all(
      r.summary.map(async (s) => {
        const identity = await getPuniDiscordIdentity(s.staffId).catch(() => null);
        return {
          ...s,
          name: identity?.globalName || identity?.username || s.staffName,
          avatarUrl: identity?.avatarUrl || discordDefaultAvatarUrl(s.staffId),
        };
      }),
    );
    return NextResponse.json({ ok: true, summary, rows: r.rows, total: r.total });
  } catch (e) {
    return puniError(e);
  }
}

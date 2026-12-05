import { NextRequest, NextResponse } from "next/server";
import { getDashSession } from "@/lib/discord-dash";
import { getDashJobById, getLatestDashJob } from "@/lib/dash-jobs";

/**
 * POLL TIẾN TRÌNH JOB nền của dashboard /tinklh (cơ chế ở
 * lib/dash-jobs, client ở (dash)/job-button.tsx): GET ?id=<jobId>
 * lấy đúng một job, GET ?kind=<kind> lấy job mới nhất của loại
 * đó. Chỉ chủ shop (phiên dash + isSuper như mọi trang vận hành)
 * — job chứa tóm tắt/lỗi vận hành, không lộ ra ngoài.
 */
export async function GET(req: NextRequest) {
  const session = await getDashSession();
  if (!session?.isSuper) {
    return NextResponse.json({ ok: false, error: "Chỉ chủ shop mới xem được tiến trình job." }, { status: 403 });
  }
  const id = Number(req.nextUrl.searchParams.get("id") || "");
  const kind = (req.nextUrl.searchParams.get("kind") || "").trim();
  const job = Number.isFinite(id) && id > 0 ? await getDashJobById(id) : kind ? await getLatestDashJob(kind) : null;
  if (!job) {
    return NextResponse.json({ ok: false, error: "Không tìm thấy job." }, { status: 404 });
  }
  return NextResponse.json({ ok: true, job });
}

import { NextRequest, NextResponse } from "next/server";
import { getPuniStaffOrderJob } from "@/lib/puni-store-db";
import { requireActivityStaff } from "../../_guard";
import { puniStaffError, puniStaffNotConfigured } from "../../_shared";

export const dynamic = "force-dynamic";

/** GET ?jobId=: trạng thái job tạo đơn CỦA CHÍNH staff mang phiên
 *  (job của staff khác -> 404 như không tồn tại). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  try {
    const jobId = req.nextUrl.searchParams.get("jobId") || "";
    if (!jobId) return NextResponse.json({ ok: false, error: "Thiếu jobId." }, { status: 400 });
    const job = await getPuniStaffOrderJob(gate.staff.discordId, jobId);
    if (!job) return NextResponse.json({ ok: false, error: "Không tìm thấy job." }, { status: 404 });
    return NextResponse.json({ ok: true, job });
  } catch (e) {
    return puniStaffError(e);
  }
}

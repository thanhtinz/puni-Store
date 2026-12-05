import { NextRequest, NextResponse } from "next/server";
import { getPuniStaffRatings } from "@/lib/puni-store-db";
import { requireActivityStaff } from "../_guard";
import { puniStaffError, puniStaffNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/** GET: đánh giá của CHÍNH staff mang phiên — điểm trung bình +
 *  danh sách sao/nhận xét. Payload TUYỆT ĐỐI không chứa danh tính
 *  người đánh giá (lib chỉ select stars/comment/createdAt). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  try {
    const ratings = await getPuniStaffRatings(gate.staff.discordId);
    return NextResponse.json({ ok: true, ...ratings });
  } catch (e) {
    return puniStaffError(e);
  }
}

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Trạng thái của một LỆNH NẠP SePay (trang nạp tiền tự hỏi mỗi 3 GIÂY —
 *  đúng nhịp polling trong mẫu chính thức của SePay, trang tài liệu "Tạo
 *  trang QR thanh toán", developer.sepay.vn). Panel truyền mã lệnh đã tạo
 *  (deposit_code); paid=true khi webhook đã khớp lệnh và chốt APPROVED.
 *  Route này CHỈ ĐỌC để hiển thị trạng thái — cộng tiền thật do webhook
 *  SePay xử lý theo mô hình lệnh chốt khoá (lib/sepay.ts). */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const code = req.nextUrl.searchParams.get("code") || "";
  if (!code) return NextResponse.json({ ok: true, paid: false, status: null });
  const dep = await prisma.deposit.findFirst({
    where: { code, userId: session.id },
    select: { status: true },
  });
  if (!dep) return NextResponse.json({ ok: true, paid: false, status: null });
  return NextResponse.json({ ok: true, paid: dep.status === "APPROVED", status: dep.status });
}

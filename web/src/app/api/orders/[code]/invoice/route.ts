import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { buildInvoiceForOrder } from "@/lib/invoice-send";
import { vnd } from "@/lib/format";

/**
 * Ảnh HOÁ ĐƠN THANH TOÁN của một đơn Premium — chỉ CHỦ ĐƠN xem được,
 * chỉ khi đơn đã giao xong (DELIVERED/COMPLETED). Khách mở từ trang
 * Sản phẩm đã mua để giữ làm bằng chứng bảo hành (tính năng Tín lệnh
 * 2026-11-20; bản DM tự động qua bot Discord/Telegram dùng chung
 * lib/invoice-send).
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });
  const { code } = await params;
  const order = await prisma.premiumOrder.findUnique({ where: { code } });
  if (!order || order.userId !== user.id) {
    return new NextResponse("Not found", { status: 404 });
  }
  if (order.status !== "DELIVERED" && order.status !== "COMPLETED") {
    return new NextResponse("Invoice not ready", { status: 409 });
  }
  const buf = await buildInvoiceForOrder(order, vnd);
  if (!buf) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "image/png",
      "Content-Disposition": `inline; filename="hoa-don-${order.code}.png"`,
      "Cache-Control": "private, max-age=300",
    },
  });
}

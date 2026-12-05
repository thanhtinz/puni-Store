import { NextRequest, NextResponse } from "next/server";
import { readProductImage } from "@/lib/product-image";

/**
 * GET /api/activity/pimg/<tên file> — phục vụ ẢNH SẢN PHẨM đã tải
 * lên từ Mini App admin. CÔNG KHAI (không phiên): Discord phải tải
 * được ảnh này để hiện trong embed của bot, khách cũng xem được.
 * Path nằm trong allowlist Caddy Phase D (/api/activity/*) nên mở
 * được từ internet mà không cần đổi Caddy.
 *
 * Tên file do server sinh (hex ngẫu nhiên + đuôi theo chữ ký file),
 * route kiểm lại bằng regex chặt trong lib trước khi đọc đĩa —
 * không đọc được bất kỳ file nào khác ngoài thư mục ảnh.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  const img = await readProductImage(name);
  if (!img) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(img.bytes), {
    status: 200,
    headers: {
      "Content-Type": img.contentType,
      "Content-Length": String(img.bytes.length),
      // Tên file là duy nhất cho mỗi lần tải lên — cache vĩnh viễn an toàn.
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

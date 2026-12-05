import { NextRequest, NextResponse } from "next/server";
import { listPuniSelfOrders } from "@/lib/puni-store-db";
import { requireActivityUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity/user/orders — danh sách đơn của CHÍNH khách
 * mang phiên (lib lọc cứng theo Discord ID của phiên; client
 * không truyền ID nào). Hỗ trợ tìm kiếm + lọc + phân trang phía
 * server qua query:
 *  - q: chuỗi con của mã đơn / tên sản phẩm / tên gói.
 *  - status: nhóm lọc (awaiting|paid|delivered|canceled|refunded)
 *    hoặc tên trạng thái gốc; all/không gửi = tất cả.
 *  - limit (1..100, mặc định 20) + offset — kèm `total` để UI
 *    tải thêm. Mọi điều kiện đều AND với userId của phiên trong
 *    cùng mệnh đề WHERE (lib) nên tìm/lọc không lộ đơn người khác.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  try {
    const sp = req.nextUrl.searchParams;
    const { orders, total } = await listPuniSelfOrders(gate.user.discordId, {
      q: sp.get("q") || "",
      status: sp.get("status"),
      limit: Number(sp.get("limit")) || 20,
      offset: Number(sp.get("offset")) || 0,
    });
    return NextResponse.json({ ok: true, orders, total });
  } catch (e) {
    return puniUserError(e);
  }
}

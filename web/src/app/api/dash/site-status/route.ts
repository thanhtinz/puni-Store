import { NextResponse } from "next/server";
import { getSiteStatusData } from "@/lib/site-status";
import { getDashSession } from "@/lib/discord-dash";
import { getActivitySession } from "@/lib/discord-activity";
import { webSurfaceGate } from "@/lib/web-auth";

export const dynamic = "force-dynamic";

/**
 * TRẠNG THÁI CỬA HÀNG cho middleware (Tín lệnh 2026-12-04 22:29):
 * middleware chạy ở edge, không đọc được DB nên hỏi API này (nằm
 * dưới /api/dash/* để lọt allowlist Caddy sẵn có — KHÔNG cần sửa
 * Caddy). Trả về:
 *   - mode + nội dung trang trạng thái (đều là dữ kiện CÔNG KHAI —
 *     chính là thứ sẽ hiện cho khách khi shop đóng cửa tạm thời).
 *   - bypass: PHIÊN CỦA CHÍNH NGƯỜI GỌI có được miễn chặn không —
 *     super-admin của dashboard (cookie ddash_session) hoặc phiên
 *     web có quyền admin (allowlist quản trị dùng chung). Chỉ tính
 *     khi mode != "open" để lúc shop mở bình thường API này không
 *     tốn thêm truy vấn quyền cho mỗi request.
 * Lỗi đọc trạng thái -> trả mode "open" (fail-open): một lỗi ở
 * endpoint phụ trợ KHÔNG BAO GIỜ được phép đóng sập cả shop.
 */
export async function GET(req: Request) {
  try {
    const data = await getSiteStatusData();
    let bypass = false;
    if (data.mode !== "open") {
      try {
        const dash = await getDashSession();
        if (dash?.isSuper) bypass = true;
      } catch { /* phiên dash không hợp lệ -> không miễn */ }
      if (!bypass) {
        try {
          const act = await getActivitySession(req);
          if (act?.discordId) {
            const gate = await webSurfaceGate("admin", act.discordId);
            bypass = gate.allowed;
          }
        } catch { /* phiên web không hợp lệ -> không miễn */ }
      }
    }
    return NextResponse.json(
      { ...data, bypass },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { mode: "open", bypass: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
}

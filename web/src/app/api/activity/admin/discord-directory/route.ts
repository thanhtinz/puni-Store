import { NextRequest, NextResponse } from "next/server";
import { shopGuildDirectory } from "@/lib/discord-directory";
import { requireActivityAdmin } from "../_guard";

/** GET /api/activity/admin/discord-directory — danh sách kênh + role
 *  của guild (đọc bằng token bot SHOP, cache server 60s) cho các
 *  dropdown chọn kênh/role trong Mini App admin. Lỗi đọc Discord
 *  không làm sập form: trả ok:false + error để UI giữ giá trị đã lưu. */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const dir = await shopGuildDirectory();
  return NextResponse.json(dir);
}

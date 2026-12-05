import { requireDashSession } from "@/lib/discord-dash";
import { DashFlash, DashHead } from "../ui";
import { listBoards } from "./boards-data";
import { BoardTable } from "./board-table";

export const dynamic = "force-dynamic";

/** Embed / Board: toàn bộ board bot đang duy trì — bảng xếp
 *  hạng, vé mã giảm giá. Gửi lại = bot sửa thẳng
 *  vào tin đang có, không đăng tin mới. */
export default async function DashBoards({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const boards = await listBoards("main");

  return (
    <div>
      <DashHead title="Embed / Board" desc="Bảng xếp hạng và vé mã giảm giá bot đang duy trì trong server." />
      <DashFlash msg={sp.msg} err={sp.err} />
      <BoardTable rows={boards} emptyText="Chưa có board nào được cấu hình." />
    </div>
  );
}

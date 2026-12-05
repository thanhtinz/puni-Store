import { getSettings } from "@/lib/settings";
import { requireDashSession } from "@/lib/discord-dash";
import { parseDiscordRankTiers } from "@/lib/discord-rank";
import { shopGuildDirectory } from "@/lib/discord-directory";
import { DashFlash, DashHead, btnPrimary, cardCls } from "../ui";
import { saveRankAction } from "../infra/actions";
import { DashRankTiersEditor, type DashRankTierRow } from "./rank-editor";

export const dynamic = "force-dynamic";

/** Rank chi tiêu Discord: bậc rank theo tổng chi tiêu + role cấp kèm.
 *  Rank CHỈ là danh hiệu + role, không giảm giá (luật Tín 2026-11-20).
 *  Bậc sửa bằng trình sửa ĐỘNG (thêm/xoá từng bậc, tối đa 50) — khôi
 *  phục đúng hành vi editor gốc của Admin Shop; lưu qua saveRankAction
 *  vào setting discord_rank_tiers như cũ. */
export default async function DashRank({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const s = await getSettings();
  const dir = await shopGuildDirectory();
  const tiers = parseDiscordRankTiers(s.discord_rank_tiers);
  const initial: DashRankTierRow[] = tiers.map((t) => ({
    name: t.name,
    minVnd: String(t.minSpendVnd),
    roleId: t.roleId,
  }));

  return (
    <div>
      <DashHead title="Rank chi tiêu" desc="Bậc rank theo tổng chi tiêu Discord — chỉ là danh hiệu + role, không giảm giá đơn." />
      <DashFlash msg={sp.msg} err={sp.err} />
      <div className={cardCls}>
        <p className="mb-3 text-xs text-slate-400">Mỗi bậc gồm tên rank + tổng chi tiêu tối thiểu (VNĐ) + role cấp kèm (chọn từ danh sách role của server); thêm bậc bằng nút Thêm rank, xoá bậc bằng nút thùng rác.</p>
        <form action={saveRankAction}>
          <DashRankTiersEditor initial={initial} dir={dir} />
          <div className="mt-4">
            <button type="submit" className={btnPrimary}>Lưu bậc rank</button>
          </div>
        </form>
      </div>
    </div>
  );
}

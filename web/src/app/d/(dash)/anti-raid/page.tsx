import { getSettings } from "@/lib/settings";
import { requireDashSession } from "@/lib/discord-dash";
import { DashFlash, DashHead, btnPrimary, cardCls, inputCls, labelCls } from "../ui";
import { saveRaidAction } from "../infra/actions";

export const dynamic = "force-dynamic";

/** Chống raid: giới hạn tài khoản mới vào server dồn dập (số lượt vào
 *  tối đa trong cửa sổ thời gian). Trang riêng — dời từ form gộp ở
 *  trang Kênh & Board cũ. */
export default async function DashAntiRaid({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const s = await getSettings();

  return (
    <div>
      <DashHead title="Chống raid" desc="Chặn đợt tài khoản mới vào server dồn dập bất thường." />
      <DashFlash msg={sp.msg} err={sp.err} />
      <div className={cardCls}>
        <form action={saveRaidAction} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="discord_raid_join_limit">Số lượt vào tối đa trong cửa sổ</label>
              <input id="discord_raid_join_limit" name="discord_raid_join_limit" defaultValue={s.discord_raid_join_limit || "10"} className={inputCls} inputMode="numeric" />
            </div>
            <div>
              <label className={labelCls} htmlFor="discord_raid_join_window_sec">Cửa sổ (giây)</label>
              <input id="discord_raid_join_window_sec" name="discord_raid_join_window_sec" defaultValue={s.discord_raid_join_window_sec || "60"} className={inputCls} inputMode="numeric" />
            </div>
          </div>
          <div>
            <button type="submit" className={btnPrimary}>Lưu cấu hình chống raid</button>
          </div>
        </form>
      </div>
    </div>
  );
}

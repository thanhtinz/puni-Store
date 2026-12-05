import { getSettings } from "@/lib/settings";
import { requireDashSession } from "@/lib/discord-dash";
import { shopGuildDirectory } from "@/lib/discord-directory";
import { FormRoleSelect } from "@/components/discord-selects";
import { STAT_CHANNEL_KEYS, STAT_CHANNEL_META, statConfigOf } from "@/lib/discord-stats";
import { DashFlash, DashHead, btnPrimary, cardCls, inputCls, labelCls } from "../ui";
import { saveStatConfigAction, saveStatLabelsAction } from "../infra/actions";

export const dynamic = "force-dynamic";

/** Kênh thống kê: giờ mở/đóng cửa + role nhân viên trực ca của cụm
 *  kênh thống kê do bot tạo bằng /statsetup, và TÊN (nhãn) của từng
 *  kênh — nhãn lưu ở setting discord_stat_labels, bot đọc lại mỗi
 *  vòng làm mới tên kênh nên nhãn mới tự áp ở vòng kế tiếp. */
export default async function DashStatChannels({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const s = await getSettings();
  const dir = await shopGuildDirectory();
  const labels = statConfigOf(s).labels;

  return (
    <div>
      <DashHead title="Kênh thống kê" desc="Giờ giấc, role nhân viên và tên của cụm kênh thống kê trong server." />
      <DashFlash msg={sp.msg} err={sp.err} />
      <div className={cardCls}>
        <form action={saveStatConfigAction} className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className={labelCls} htmlFor="discord_stat_open">Giờ mở cửa (HH:mm, giờ VN)</label>
            <input id="discord_stat_open" name="discord_stat_open" defaultValue={s.discord_stat_open || "08:00"} className={inputCls} placeholder="08:00" />
          </div>
          <div>
            <label className={labelCls} htmlFor="discord_stat_close">Giờ đóng cửa (HH:mm, giờ VN)</label>
            <input id="discord_stat_close" name="discord_stat_close" defaultValue={s.discord_stat_close || "00:00"} className={inputCls} placeholder="00:00" />
          </div>
          <div>
            <label className={labelCls} htmlFor="discord_stat_role">Role nhân viên trực ca</label>
            <FormRoleSelect id="discord_stat_role" name="discord_stat_role" dir={dir} defaultValue={s.discord_stat_role || ""} className={inputCls} />
          </div>
          <div className="sm:col-span-3">
            <button type="submit" className={btnPrimary}>Lưu cấu hình kênh thống kê</button>
          </div>
        </form>
        <p className="mt-3 text-xs leading-5 text-slate-400">
          Kênh thống kê do bot tạo bằng lệnh /statsetup trong Discord.
        </p>
      </div>

      <div className={`${cardCls} mt-4`}>
        <h2 className="mb-1 text-sm font-bold text-slate-800">Tên kênh thống kê</h2>
        <p className="mb-3 text-xs leading-5 text-slate-400">
          Tên mới được bot áp dụng ở lần làm mới kế tiếp: kênh nhân viên, đã bán, đánh giá và trạng thái mỗi phút; kênh khách hàng và giờ mở cửa mỗi 5 phút.
        </p>
        <form action={saveStatLabelsAction} className="grid gap-3">
          {STAT_CHANNEL_KEYS.map((key) => (
            <div key={key}>
              <label className={labelCls} htmlFor={`stat_label_${key}`}>
                {STAT_CHANNEL_META[key].name}{" "}
                <span className="font-normal text-slate-400">— theo sau là {STAT_CHANNEL_META[key].valueDesc}</span>
              </label>
              <input
                id={`stat_label_${key}`}
                name={`stat_label_${key}`}
                defaultValue={labels[key]}
                className={inputCls}
                maxLength={100}
                placeholder={labels[key]}
              />
            </div>
          ))}
          <div>
            <button type="submit" className={btnPrimary}>Lưu tên kênh</button>
          </div>
        </form>
      </div>
    </div>
  );
}

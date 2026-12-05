import { getSettings } from "@/lib/settings";
import { requireDashSession } from "@/lib/discord-dash";
import { shopGuildDirectory } from "@/lib/discord-directory";
import { FormChannelSelect, FormRoleSelect } from "@/components/discord-selects";
import { DashFlash, DashHead, btnPrimary, cardCls, inputCls, labelCls } from "../ui";
import { saveChannelsAction } from "../infra/actions";

export const dynamic = "force-dynamic";

const CHANNEL_FIELDS: [string, string][] = [
  ["discord_ch_flash", "Kênh Flash Sale / vé mã giảm giá"],
  ["discord_ch_orders", "Kênh thông báo đơn mới"],
  ["discord_ch_modlog", "Kênh nhật ký quản trị (modlog)"],
  ["discord_ch_vouch", "Kênh đánh giá (vouch)"],
  ["discord_ch_delivery", "Kênh giao hàng"],
  ["discord_ch_rank", "Kênh board bảng xếp hạng"],
  ["discord_ch_ticket", "Kênh ticket hỗ trợ"],
];
const ROLE_FIELDS: [string, string][] = [
  ["discord_role_admin", "Role Admin (dùng lệnh quản trị)"],
  ["discord_role_mod", "Role Mod"],
];

/** Kênh Discord: cấu hình server, các kênh bot đăng tin/board và
 *  role quản trị — chọn từ DROPDOWN kênh/role thật của guild (đọc
 *  bằng token bot shop), không còn nhập ID tay. Cấu hình nghiệp vụ
 *  của từng tính năng nằm ở trang riêng của tính năng đó. */
export default async function DashChannels({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const s = await getSettings();
  const dir = await shopGuildDirectory();

  return (
    <div>
      <DashHead title="Kênh Discord" desc="Server, kênh và role quản trị của bot — chọn từ danh sách thật của server, không chứa cấu hình nghiệp vụ." />
      <DashFlash msg={sp.msg} err={sp.err} />

      <div className={`${cardCls} mb-4`}>
        <h2 className="mb-3 text-sm font-bold text-slate-900">Server + kênh + role quản trị</h2>
        <form action={saveChannelsAction} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="discord_guild_id">ID server (guild)</label>
              <input id="discord_guild_id" name="discord_guild_id" defaultValue={s.discord_guild_id || ""} className={inputCls} inputMode="numeric" />
            </div>
            {CHANNEL_FIELDS.map(([k, label]) => (
              <div key={k}>
                <label className={labelCls} htmlFor={k}>{label}</label>
                <FormChannelSelect id={k} name={k} dir={dir} defaultValue={s[k] || ""} className={inputCls} />
              </div>
            ))}
            {ROLE_FIELDS.map(([k, label]) => (
              <div key={k}>
                <label className={labelCls} htmlFor={k}>{label}</label>
                <FormRoleSelect id={k} name={k} dir={dir} defaultValue={s[k] || ""} className={inputCls} />
              </div>
            ))}
          </div>
          <div>
            <button type="submit" className={btnPrimary}>Lưu cấu hình kênh</button>
          </div>
        </form>
      </div>

    </div>
  );
}

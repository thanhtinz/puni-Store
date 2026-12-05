import { requireAdminPage } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { moduleOn } from "@/lib/modules";
import { PageHead, Flash, Badge, I } from "@/components/ui";
import { saveDiscordDashBootstrapAction } from "@/app/actions/discord";
import { getServerI18n } from "@/lib/lang-server";

export const dynamic = "force-dynamic";

type BotStatus = { online?: boolean; botTag?: string; guildName?: string; memberCount?: number; since?: string; at?: string };

/** Công tắc gạt dùng trong panel (cùng mẫu Switch của trang nhà cung cấp). */
function PanelSwitch({ name, defaultChecked }: { name: string; defaultChecked?: boolean }) {
  return (
    <span className="relative inline-flex shrink-0">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="peer sr-only" />
      <span className="h-6 w-11 rounded-full bg-slate-200 transition peer-checked:bg-brand-600" />
      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
    </span>
  );
}

function timeAgo(d: Date): string {
  const sec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (sec < 60) return `${sec} giây trước`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} phút trước`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} giờ trước`;
  return d.toLocaleDateString("vi-VN");
}

/** Bot Discord — trang này CHỈ còn: thẻ trạng thái bot, ô bootstrap
 *  Dashboard và đường link sang Dashboard. Toàn bộ quản lý bot
 *  (token, bật/tắt, cổng thanh toán, kênh & board,
 *  giveaway, sticky...) đã chuyển về MỘT NHÀ là Dashboard
 *  store.puni.bot (lệnh Tín 2026-11-22, đặc tả
 *  docs/DAC-TA-DASHBOARD-PUNI-v1.md — luật một chức năng một nhà). */
export default async function AdminDiscord({ searchParams: searchParamsPromise }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const searchParams = await searchParamsPromise;
  await requireAdminPage();
  const { L, Ld } = await getServerI18n(null);
  const s = await getSettings();
  const on = await moduleOn("discord");
  let st: BotStatus = {};
  try { st = s.discord_bot_status_json ? JSON.parse(s.discord_bot_status_json) : {}; } catch { st = {}; }
  const fresh = st.at ? Date.now() - new Date(st.at).getTime() < 90_000 : false;
  const online = !!(st.online && fresh);
  const uptimeMin = st.since ? Math.max(0, Math.floor((Date.now() - new Date(st.since).getTime()) / 60000)) : null;
  const uptimeText = uptimeMin == null ? null : uptimeMin >= 60 ? `${Math.floor(uptimeMin / 60)} giờ ${uptimeMin % 60} phút` : `${uptimeMin} phút`;

  return (
    <div>
      <PageHead title="Discord Bot" desc={L("Trạng thái bot và lối vào Dashboard quản lý bot tại store.puni.bot.")} />
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />

      {!on && (
        <div className="card mb-5 border-amber-300 bg-amber-50 p-4 text-sm font-medium text-amber-800">
          {L("Mô-đun Bot Discord đang TẮT — bật tại trang Mô-đun thì bot mới chạy. Cấu hình dưới đây vẫn lưu sẵn.")}
        </div>
      )}

      {/* Thẻ trạng thái */}
      <div className="card mb-5 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className={`flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-lg [&>svg]:h-6 [&>svg]:w-6 ${online ? "bg-gradient-to-br from-brand-500 to-brand-700 shadow-brand-500/30" : "bg-gradient-to-br from-slate-400 to-slate-600 shadow-slate-400/30"}`}>{I.send}</span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg font-extrabold text-slate-900">{st.botTag || "Puni Store Bot"}</span>
              {online ? <Badge cls="bg-emerald-100 text-emerald-700">{L("Đang trực tuyến")}</Badge> : <Badge cls="bg-slate-200 text-slate-600">{s.discord_bot_token ? L("Ngoại tuyến") : L("Chưa kết nối")}</Badge>}
            </div>
            <div className="mt-0.5 text-sm text-slate-500">
              {online ? (
                <>{st.guildName || ""}{st.memberCount != null ? ` · ${st.memberCount} ${L("thành viên")}` : ""}{uptimeText ? ` · ${L("Hoạt động")} ${uptimeText}` : ""}{st.at ? ` · ${L("Báo cáo gần nhất")}: ${timeAgo(new Date(st.at))}` : ""}</>
              ) : (
                <>{s.discord_bot_token ? L("Bot chưa báo trạng thái — kiểm tra ở Dashboard → Bot & Token.") : L("Bot chưa có token — dán token ở Dashboard → Bot & Token.")}</>
              )}
            </div>
          </div>
          <a className="btn-primary" href="https://store.puni.bot" target="_blank" rel="noreferrer">{L("Mở Dashboard quản lý bot")}</a>
        </div>
      </div>

      {/* Bootstrap Dashboard store.puni.bot — cấu hình lần đầu
          (Client Secret OAuth + công tắc). Sau khi vào được dashboard,
          quản lý hạ tầng nằm ở dashboard; mục này là chỗ bootstrap duy
          nhất còn giữ ở Admin Shop (đặc tả DAC-TA-DASHBOARD-PUNI-v1). */}
      <div className="card mb-5 p-5">
        <div className="mb-1 text-sm font-bold text-slate-800">{L("Dashboard store.puni.bot")}</div>
        <p className="mb-3 text-[13px] text-slate-500">
          {L("Dashboard quản lý bot đăng nhập bằng Discord. Dán Client Secret của app Puni (Discord Developer Portal → OAuth2) và bật công tắc để vào được lần đầu. Redirect URI cần thêm ở Developer Portal:")}{" "}
          <code className="break-all font-mono text-[12px]">https://store.puni.bot/auth/discord/callback</code>
        </p>
        <form action={saveDiscordDashBootstrapAction} className="flex flex-wrap items-end gap-3">
          <label className="block min-w-[260px] flex-1">
            <span className="mb-1 block text-[13px] font-semibold text-slate-600">{L("Client Secret OAuth (chỉ ghi — để trống nếu giữ nguyên)")}</span>
            <input name="discord_dash_oauth_secret" type="password" autoComplete="new-password" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder={s.discord_dash_oauth_secret ? "•••••••• (đã cấu hình)" : L("Chưa cấu hình")} />
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm font-medium text-slate-700">
            <PanelSwitch name="discord_dash_enabled" defaultChecked={s.discord_dash_enabled === "1"} />
            {L("Bật Dashboard")}
          </label>
          <button className="btn-primary" type="submit">{L("Lưu")}</button>
          <a className="btn-ghost" href="https://store.puni.bot" target="_blank" rel="noreferrer">{L("Mở Dashboard")}</a>
        </form>
      </div>

      {/* Đường link sang Dashboard — mọi quản lý bot nằm ở đó */}
      <div className="card p-5">
        <div className="mb-1 text-sm font-bold text-slate-800">{L("Quản lý bot ở Dashboard")}</div>
        <p className="text-[13px] leading-6 text-slate-500">
          {L("Thống kê kênh Discord, khách dc_, đơn hàng, giveaway, sticky, các board/embed, thanh toán qua cổng Discord và toàn bộ hạ tầng (token bot, bật/tắt bot, cổng thanh toán, kênh & board) đều quản lý tại")}{" "}
          <a className="font-semibold text-brand-700 hover:underline" href="https://store.puni.bot" target="_blank" rel="noreferrer">store.puni.bot</a>
          {" — "}{L("đăng nhập bằng tài khoản Discord có trong danh sách quản lý.")}
        </p>
      </div>
    </div>
  );
}

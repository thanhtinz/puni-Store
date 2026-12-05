import { getSettings } from "@/lib/settings";
import { requireDashSession } from "@/lib/discord-dash";
import { DASH_APP_ID, DASH_REDIRECT_URI, dashBotName } from "@/lib/discord-dash";
import { DashFlash, DashHead, btnGhost, btnPrimary, cardCls, inputCls, labelCls } from "../ui";
import { getLatestDashJob } from "@/lib/dash-jobs";
import { restartBotAction, saveActivityConfigAction, saveBotTokenAction, saveChatAiConfigAction, saveDashConfigAction, setBotPowerAction, startBotTestJobAction, startChatAiTestJobAction } from "../infra/actions";
import { JobButton } from "../job-button";
import { BotTabs } from "./tabs";
import TicketOpsPanel from "./ticket-panel";

export const dynamic = "force-dynamic";

/** Bot & Token: trạng thái bot theo nhịp tim bot tự ghi,
 *  công tắc bật/tắt THẬT (cờ bot đọc theo chu kỳ), token chỉ ghi,
 *  khởi động lại tiến trình, và cấu hình của chính dashboard. */
export default async function DashInfraBot({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; tab?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const s = await getSettings();
  let st: any = {};
  try { st = s.discord_bot_status_json ? JSON.parse(s.discord_bot_status_json) : {}; } catch { st = {}; }
  const fresh = st.at ? Date.now() - new Date(st.at).getTime() < 90_000 : false;
  const online = !!(st.online && fresh);
  const uptimeMin = st.since ? Math.max(0, Math.floor((Date.now() - new Date(st.since).getTime()) / 60000)) : null;
  const uptimeText = uptimeMin == null ? null : uptimeMin >= 60 ? `${Math.floor(uptimeMin / 60)} giờ ${uptimeMin % 60} phút` : `${uptimeMin} phút`;
  const powerOn = s.discord_bot_enabled !== "0";
  const hasToken = !!s.discord_bot_token;
  const botTestJob = await getLatestDashJob("bot_test").catch(() => null);
  const chatAiTestJob = await getLatestDashJob("chat_ai_test").catch(() => null);
  const botName = dashBotName(s);

  return (
    <div>
      <DashHead title="Vận hành bot" desc={`Hai tab: Bot bán hàng (${botName}) — nguồn, khởi động lại, token, Mini App; Bot ticket — trạng thái, công tắc, panel và hàng đợi Stock Sale.`} />
      <DashFlash msg={sp.msg} err={sp.err} />

      <BotTabs
        initialTab={sp.tab === "ticket" ? "ticket" : "shop"}
        shopPanel={<>
      <div className={`${cardCls} mb-4`}>
        <h2 className="mb-3 text-sm font-bold text-slate-900">Thông tin bot</h2>
        <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
          <div className="flex gap-2"><dt className="min-w-[110px] text-slate-400">Tên bot</dt><dd className="font-medium text-slate-700">{st.username || "—"}</dd></div>
          <div className="flex gap-2"><dt className="min-w-[110px] text-slate-400">App ID</dt><dd className="font-mono text-[13px] text-slate-700">{DASH_APP_ID}</dd></div>
          <div className="flex gap-2"><dt className="min-w-[110px] text-slate-400">Server (guild)</dt><dd className="font-mono text-[13px] text-slate-700">{s.discord_guild_id || "—"}</dd></div>
          <div className="flex gap-2"><dt className="min-w-[110px] text-slate-400">Token</dt><dd className="font-medium text-slate-700">{hasToken ? "Đã cấu hình" : "Chưa cấu hình"}</dd></div>
        </dl>
      </div>

      <div className={`${cardCls} mb-4`}>
        <div className="flex flex-wrap items-center gap-3">
          <span className={`badge ${online ? "green" : "red"}`} style={{ fontSize: 12.5, padding: "5px 12px" }}>
            <i />
            {online ? "Bot đang online" : "Bot đang offline / chưa có nhịp tim"}
          </span>
          {st.username && <span className="text-sm text-slate-500">{st.username}</span>}
          {uptimeText && <span className="text-sm text-slate-400">Đã chạy {uptimeText}</span>}
          <span className="text-sm text-slate-400">Công tắc nguồn: <b className={powerOn ? "text-emerald-600" : "text-rose-600"}>{powerOn ? "ĐANG BẬT" : "ĐANG TẮT"}</b></span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <form action={setBotPowerAction}>
            <input type="hidden" name="on" value={powerOn ? "0" : "1"} />
            <button type="submit" className={btnPrimary}>{powerOn ? "Tắt bot" : "Bật bot"}</button>
          </form>
          <form action={restartBotAction}>
            <button type="submit" className={btnGhost}>Khởi động lại tiến trình bot</button>
          </form>
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-400">
          Tắt bot = bot ngắt kết nối Discord (destroy gateway) nhưng tiến trình vẫn sống để bật lại ngay;
          bot đọc công tắc này mỗi chu kỳ khoảng 20 giây. Khởi động lại = thoát hẳn tiến trình, hệ thống tự chạy lại.
        </p>
      </div>

      <div className={`${cardCls} mb-4`}>
        <h2 className="mb-3 text-sm font-bold text-slate-900">Token bot Discord</h2>
        <form action={saveBotTokenAction} className="grid gap-3">
          <div>
            <label className={labelCls} htmlFor="discord_bot_token">Token mới {hasToken ? "(đã có token — để trống = giữ nguyên)" : "(chưa có token)"}</label>
            <input id="discord_bot_token" name="discord_bot_token" type="password" autoComplete="off" className={inputCls} placeholder={hasToken ? "•••••••• (đã cấu hình)" : "Dán token bot vào đây"} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={btnPrimary}>Lưu token</button>
          </div>
        </form>
        <div className="mt-3">
          <JobButton label="Kiểm tra kết nối bằng token đã lưu" start={startBotTestJobAction} initialJob={botTestJob} />
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-400">
          Token là bí mật: chỉ ghi, không bao giờ hiển thị lại ở bất kỳ đâu.
        </p>
      </div>

      <div className={cardCls}>
        <h2 className="mb-3 text-sm font-bold text-slate-900">Dashboard store.puni.bot</h2>
        <form action={saveDashConfigAction} className="grid gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <span className="tk-sw"><input type="checkbox" name="discord_dash_enabled" defaultChecked={s.discord_dash_enabled === "1"} /><i /></span>
            Bật dashboard (tắt = trang đăng nhập báo đang tắt, không ai vào được trừ khi bật lại từ Admin Shop)
          </label>
          <div>
            <label className={labelCls} htmlFor="discord_dash_oauth_secret">Client Secret OAuth của app {botName} {s.discord_dash_oauth_secret ? "(đã cấu hình — để trống = giữ nguyên)" : "(chưa cấu hình)"}</label>
            <input id="discord_dash_oauth_secret" name="discord_dash_oauth_secret" type="password" autoComplete="off" className={inputCls} placeholder={s.discord_dash_oauth_secret ? "•••••••• (đã cấu hình)" : "Dán Client Secret vào đây"} />
          </div>
          <div>
            <button type="submit" className={btnPrimary}>Lưu cấu hình dashboard</button>
          </div>
        </form>
        <p className="mt-3 break-all text-xs leading-5 text-slate-400">
          Redirect URI cần có trong Discord Developer Portal của app {botName}: {DASH_REDIRECT_URI}
        </p>
      </div>

      <div className={`${cardCls} mt-4`}>
        <h2 className="mb-3 text-sm font-bold text-slate-900">Chat AI khi @Puni</h2>
        <form action={saveChatAiConfigAction} className="grid gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <span className="tk-sw"><input type="checkbox" name="discord_chat_ai_enabled" defaultChecked={s.discord_chat_ai_enabled === "1"} /><i /></span>
            Bật chat AI (khách @Puni kèm câu hỏi thì bot trả lời bằng AI theo dữ kiện shop thật: sản phẩm đang bán + giá, kênh ticket)
          </label>
          <div>
            <label className={labelCls} htmlFor="discord_chat_ai_base_url">Base URL API (tương thích OpenAI — chat completions)</label>
            <input id="discord_chat_ai_base_url" name="discord_chat_ai_base_url" type="text" autoComplete="off" className={inputCls} defaultValue={s.discord_chat_ai_base_url || ""} placeholder="https://api.openai.com/v1 (để trống = mặc định OpenAI)" />
          </div>
          <div>
            <label className={labelCls} htmlFor="discord_chat_ai_model">Model</label>
            <input id="discord_chat_ai_model" name="discord_chat_ai_model" type="text" autoComplete="off" className={inputCls} defaultValue={s.discord_chat_ai_model || ""} placeholder="gpt-4o-mini (để trống = mặc định)" />
          </div>
          <div>
            <label className={labelCls} htmlFor="discord_chat_ai_api_key">API key {s.discord_chat_ai_api_key ? "(đã cấu hình — để trống = giữ nguyên)" : "(chưa cấu hình)"}</label>
            <input id="discord_chat_ai_api_key" name="discord_chat_ai_api_key" type="password" autoComplete="off" className={inputCls} placeholder={s.discord_chat_ai_api_key ? "•••••••• (đã cấu hình)" : "Dán API key của nhà AI vào đây"} />
          </div>
          <div>
            <button type="submit" className={btnPrimary}>Lưu cấu hình Chat AI</button>
          </div>
        </form>
        <div className="mt-3">
          <JobButton label="Kiểm tra kết nối AI (dùng cấu hình đã lưu)" start={startChatAiTestJobAction} initialJob={chatAiTestJob} />
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-400">
          Dùng được mọi nhà AI có API tương thích OpenAI (OpenAI, OpenRouter, Groq, Together…): điền Base URL + Model + API key của nhà đó.
          Key giải captcha NoneCap (bắt đầu bằng nc_) KHÔNG dùng được cho chat AI.
          Đang tắt hoặc chưa có key: @Puni kèm câu hỏi thì bot im lặng; @Puni trống (chỉ mention) vẫn trả lời câu chào dựng sẵn.
          Có cooldown 10 giây mỗi người dùng chống spam. API key là bí mật: chỉ ghi, không bao giờ hiển thị lại.
        </p>
      </div>

      <div className={`${cardCls} mt-4`}>
        <h2 className="mb-3 text-sm font-bold text-slate-900">Mini App Discord (Activities) — khu quản trị</h2>
        <form action={saveActivityConfigAction} className="grid gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <span className="tk-sw"><input type="checkbox" name="discord_activity_enabled" defaultChecked={s.discord_activity_enabled === "1"} /><i /></span>
            Bật Mini App (bật = lệnh /admin trên bot mở được Mini App quản trị trong Discord; Mini App chỉ dành cho admin từ 2026-11-28)
          </label>
          <div>
            <button type="submit" className={btnPrimary}>Lưu công tắc Mini App</button>
          </div>
        </form>
        <p className="mt-3 text-xs leading-5 text-slate-400">
          Điều kiện phía Discord: app {botName} đã bật Enable Activities và URL Mapping “/” → store.puni.bot trong Developer Portal.
          Mini App dùng chung Client Secret OAuth ở thẻ Dashboard phía trên để xác thực khách (chưa có secret thì app báo lỗi not_configured).
        </p>
      </div>
        </>}
        ticketPanel={<TicketOpsPanel />}
      />
    </div>
  );
}

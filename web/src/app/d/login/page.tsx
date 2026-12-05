import { cookies } from "next/headers";
import { getSettings } from "@/lib/settings";
import { getDashSession, dashBotName, dashOwnerGate, parseDashAdmins } from "@/lib/discord-dash";
import { ACTIVITY_COOKIE, getActivitySessionFromToken } from "@/lib/discord-activity";
import { redirect } from "next/navigation";
import { sanitizeFlashText } from "../(dash)/flash-guard";

export const dynamic = "force-dynamic";

/** Trang đăng nhập dashboard: chỉ hiện nút Discord khi OAuth đã cấu
 *  hình (có client secret) và dashboard đang bật — chưa cấu hình thì
 *  báo rõ đường cấu hình lần đầu, không lỗi 500.
 *  MỘT PHIÊN CHO CẢ 4 KHU (Tín lệnh 2026-12-01 20:28): đã có
 *  phiên WEB (đăng nhập Discord ở /user /staff /admin) mà tài
 *  khoản qua được cổng chủ shop (dashOwnerGate) thì đi thẳng
 *  qua cầu /api/web-auth/dash-bridge để cấp phiên dash — không
 *  hỏi đăng nhập lại. Cầu kiểm lại toàn bộ ở phía server; ở đây
 *  chỉ rẽ hướng khi chắc chắn hợp lệ (phiên Google bị loại từ
 *  đây vì khu này gắn chặt danh tính Discord). */
export default async function DashLogin({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  const s = await getSettings();
  const botName = dashBotName(s);
  const enabled = s.discord_dash_enabled === "1";
  const configured = !!s.discord_dash_oauth_secret;
  if (enabled && configured && (await getDashSession())) redirect("/");
  if (enabled && !sp.err) {
    const jar = await cookies();
    const webSession = await getActivitySessionFromToken(jar.get(ACTIVITY_COOKIE)?.value);
    if (
      webSession && webSession.via === "web" && webSession.provider !== "google" &&
      dashOwnerGate(parseDashAdmins(s.discord_dash_admins), webSession.discordId).allowed
    ) {
      redirect("/api/web-auth/dash-bridge");
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center px-4">
          <span className="text-[15px] font-extrabold text-slate-900">{botName}</span>
          <span className="ml-2 text-[11px] text-slate-400">Quản lý bot Discord</span>
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-soft">
          <h1 className="text-lg font-extrabold text-slate-900">Đăng nhập quản lý bot</h1>
          <p className="mt-1 text-sm text-slate-500">
            Chỉ tài khoản Discord nằm trong danh sách quản lý mới vào được khu này.
          </p>
          {sanitizeFlashText(sp.err) && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{sanitizeFlashText(sp.err)}</div>
          )}
          {!enabled ? (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Dashboard đang <b>tắt</b>. Bật tại trang Admin → Discord Bot → mục
              “Dashboard store.puni.bot”.
            </div>
          ) : !configured ? (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Dashboard <b>chưa được cấu hình OAuth</b>: cần dán Client Secret của app
              Discord tại trang Admin → Discord Bot → mục “Dashboard
              store.puni.bot”, và thêm Redirect URI{" "}
              <code className="break-all font-mono text-[12px]">https://store.puni.bot/auth/discord/callback</code>{" "}
              vào Discord Developer Portal của app {botName}.
            </div>
          ) : (
            <a
              href="/auth/discord"
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-[#5865F2] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#4752c4]"
            >
              Đăng nhập bằng Discord
            </a>
          )}
        </div>
      </main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto w-full max-w-6xl px-4 py-3 text-xs text-slate-400">{botName} • store.puni.bot</div>
      </footer>
    </div>
  );
}

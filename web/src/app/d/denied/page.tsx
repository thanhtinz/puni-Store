import { getSettings } from "@/lib/settings";
import { dashBotName, DASH_BOT_NAME_FALLBACK } from "@/lib/discord-dash";

export const dynamic = "force-dynamic";

/** Trang báo không có quyền: hiện khi Discord ID đăng nhập thành công
 *  ở Discord nhưng không phải chủ shop. Phase F: trang này chỉ dành
 *  cho chủ shop — admin phụ cũng bị dừng ở đây và được chỉ đường sang
 *  khu quản trị trong Mini App. Tên hiển thị lấy từ tên bot như mọi
 *  bề mặt admin (lệnh Tín 2026-11-28). */
export default async function DashDenied() {
  const s = await getSettings().catch(() => null);
  const botName = s ? dashBotName(s) : DASH_BOT_NAME_FALLBACK;
  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center px-4">
          <span className="text-[15px] font-extrabold text-slate-900">{botName}</span>
          <span className="ml-2 text-[11px] text-slate-400">Trang chủ shop</span>
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-soft">
          <h1 className="text-lg font-extrabold text-slate-900">Trang này chỉ dành cho chủ shop</h1>
          <p className="mt-2 text-sm text-slate-500">
            Chỉ tài khoản Discord của chủ shop mới đăng nhập được trang này.
            Nếu bạn là admin phụ, hãy dùng lệnh <b>/admin</b> trong Discord để mở khu
            quản trị trong Mini App. Lần truy cập này đã được ghi lại.
          </p>
          <a href="/logout" className="mt-5 inline-flex rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-50">
            Đăng xuất và thử tài khoản khác
          </a>
        </div>
      </main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto w-full max-w-6xl px-4 py-3 text-xs text-slate-400">{botName} • store.puni.bot</div>
      </footer>
    </div>
  );
}

export const dynamic = "force-dynamic";

export default async function StudioLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const err = Array.isArray(sp.err) ? sp.err[0] : sp.err;
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow">
        <h1 className="text-lg font-extrabold text-slate-900">Discord Message Studio</h1>
        <p className="mt-1 text-sm text-slate-500">Công cụ soạn và gửi message Discord qua webhook. Chỉ chủ shop mới đăng nhập được.</p>
        {err && <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{err}</div>}
        <a href="/auth/discord" className="mt-5 flex items-center justify-center rounded-xl bg-[rgb(56,102,204)] px-4 py-2.5 text-sm font-bold text-white hover:opacity-90">
          Đăng nhập bằng Discord
        </a>
      </div>
    </div>
  );
}

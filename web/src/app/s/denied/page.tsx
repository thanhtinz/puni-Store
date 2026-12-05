export const dynamic = "force-dynamic";

export default function StudioDeniedPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow">
        <h1 className="text-lg font-extrabold text-slate-900">Không có quyền truy cập</h1>
        <p className="mt-1 text-sm text-slate-500">Discord Message Studio là công cụ nội bộ — chỉ tài khoản Discord của chủ shop mới vào được.</p>
        <a href="/login" className="mt-5 inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">
          Về trang đăng nhập
        </a>
      </div>
    </div>
  );
}

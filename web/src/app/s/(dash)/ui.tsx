import { redirect } from "next/navigation";
import type { ReactNode } from "react";

/** Tiện ích UI dùng chung Discord Message Studio. Mọi link/redirect
 *  dùng PATH CÔNG KHAI (không tiền tố /s) — middleware rewrite theo
 *  host. Sau khi lưu, action đi qua trang cầu nối /s/saved như các
 *  dashboard khác (tránh payload 404 của Next khi redirect thẳng). */

export function SHead({ title, desc }: { title: string; desc?: string }) {
  return (
    <div className="mb-4">
      <h1 className="text-xl font-extrabold text-slate-900">{title}</h1>
      {desc && <p className="mt-0.5 text-sm text-slate-500">{desc}</p>}
    </div>
  );
}

export function sBack(path: string, key: "msg" | "err", text: string): never {
  redirect(`/s/saved?to=${encodeURIComponent(path)}&${key}=${encodeURIComponent(text)}`);
}

export function isNextSignalError(e: unknown): boolean {
  return !!e && typeof e === "object" && "digest" in (e as any) && String((e as any).digest || "").startsWith("NEXT_");
}
export function rethrowNextSignal(e: unknown): void {
  if (isNextSignalError(e)) throw e;
}

export const sStr = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
export const inputCls =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";
export const labelCls = "mb-1 block text-[13px] font-semibold text-slate-600";
export const btnPrimary =
  "inline-flex items-center justify-center rounded-xl bg-[rgb(56,102,204)] px-4 py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50";
export const btnGhost =
  "inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
export const btnDanger =
  "inline-flex items-center justify-center rounded-xl bg-red-600 px-3 py-2 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50";
export const cardCls = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5";

export function SFlash({ msg, err }: { msg?: string | null; err?: string | null }) {
  if (!msg && !err) return null;
  return (
    <div className={`mb-4 rounded-xl border px-4 py-3 text-sm font-semibold ${err ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
      {err || msg}
    </div>
  );
}

export function StatCard({ label, value, sub, icon }: { label: string; value: string; sub?: string; icon?: ReactNode }) {
  return (
    <div className={cardCls}>
      <div className="flex items-center gap-2.5">
        {icon && (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 [&>svg]:h-5 [&>svg]:w-5">{icon}</span>
        )}
        <div className="text-[13px] font-semibold text-slate-500">{label}</div>
      </div>
      <div className="mt-2 text-2xl font-extrabold tabular-nums text-slate-900">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-400">{sub}</div>}
    </div>
  );
}

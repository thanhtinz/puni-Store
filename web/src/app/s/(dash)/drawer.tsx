"use client";
import { useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { I } from "@/components/ui";

/** Ngăn kéo điều hướng kiểu burger cho Message Studio — gương chuẩn
 *  dashboard Ticket/chủ shop: menu trong ngăn kéo trượt, mở ở mọi cỡ
 *  màn hình; mỗi mục là một trang tính năng riêng. Overlay render qua
 *  portal để tránh containing-block của header. */
export interface StudioNavItem {
  href: string;
  label: string;
  icon: string;
  group?: string;
}

export function StudioDrawer({ items, username }: { items: StudioNavItem[]; username: string }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  let lastGroup = "";
  return (
    <>
      <button
        type="button"
        aria-label="Mở menu"
        onClick={() => setOpen(true)}
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:bg-slate-50"
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true">
          <style>{`
            @keyframes stDrawerIn { from { transform: translateX(-100%);} to { transform: translateX(0);} }
            @keyframes stFadeIn { from { opacity: 0;} to { opacity: 1;} }
          `}</style>
          <div className="absolute inset-0 bg-slate-900/50" style={{ animation: "stFadeIn .18s ease-out" }} onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl" style={{ animation: "stDrawerIn .22s ease-out" }}>
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-slate-900">{username}</div>
                <div className="text-xs text-slate-400">Chủ shop · OWNER</div>
              </div>
              <button
                type="button"
                aria-label="Đóng menu"
                onClick={() => setOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-2 py-3">
              {items.map((it) => {
                const active = it.href === "/" ? pathname === "/" : pathname === it.href || pathname.startsWith(`${it.href}/`);
                const head = it.group && it.group !== lastGroup ? it.group : null;
                lastGroup = it.group || lastGroup;
                const Icon = (I as Record<string, React.ReactNode>)[it.icon] || I.home;
                return (
                  <div key={it.href}>
                    {head && <div className="px-3 pb-1 pt-4 text-[11px] font-bold uppercase tracking-wider text-slate-400">{head}</div>}
                    <Link
                      href={it.href}
                      onClick={() => setOpen(false)}
                      className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${active ? "bg-brand-50 text-brand-700" : "text-slate-700 hover:bg-slate-50"}`}
                    >
                      <span className={`flex shrink-0 items-center [&>svg]:h-[18px] [&>svg]:w-[18px] ${active ? "text-brand-600" : "text-slate-400"}`}>{Icon}</span>
                      <span className="min-w-0 flex-1 truncate">{it.label}</span>
                    </Link>
                  </div>
                );
              })}
            </nav>
            <div className="border-t border-slate-100 p-2">
              <a href="/logout" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-red-600 transition hover:bg-red-50">
                <span className="flex shrink-0 items-center text-red-400 [&>svg]:h-[18px] [&>svg]:w-[18px]">{I.logout}</span>
                <span>Đăng xuất</span>
              </a>
            </div>
          </aside>
        </div>,
        document.body,
      )}
    </>
  );
}

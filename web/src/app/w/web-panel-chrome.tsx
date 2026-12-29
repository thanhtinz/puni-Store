"use client";

import React, { useEffect, useState } from "react";
import { usePanelFocus } from "./use-panel-focus";
import { useRouter } from "next/navigation";
import { isWebTabKey, type WebSurfaceKey } from "@/lib/web-tabs";

/**
 * CHROME BURGER dùng chung cho /staff + /admin BẢN WEB (Tín lệnh
 * 2026-12-01 20:14: cửa web MỌI khu điều hướng bằng burger menu
 * như /user — bỏ kiểu footer/tab riêng của từng khu ở cửa web).
 * Cùng ngôn ngữ thị giác với WebUserChrome: header dính trắng mờ
 * (logo + tên shop + chip người dùng + nút burger ở mép phải
 * nhất), drawer trượt từ cạnh TRÁI chứa toàn bộ mục của khu, mỗi
 * mục là một "trang" riêng do panel bên trong hiển thị theo
 * webChrome.tab. Mini App KHÔNG dùng chrome này (giữ footer/tab
 * riêng trong Activity như cũ).
 */

const CORAL = "#6237df";
const INK = "#211d36";
const LINE = "#e3dfe9";

function Svg({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export const PANEL_IC = {
  burger: "M4 7h16M4 12h16M4 17h10",
  x: "M6 6l12 12M18 6L6 18",
  check: "M4.5 12.5l5 5 10-11",
  chart: "M4 20V10M10 20V4M16 20v-8M22 20H2",
  receipt: "M6 3h12v18l-2-1.4L14 21l-2-1.4L10 21l-2-1.4L6 21zM9.5 8h5M9.5 12h5",
  wallet: "M21 12V7H5a2 2 0 0 1 0-4h14v4M3 5v14a2 2 0 0 0 2 2h16v-5M18 12a2 2 0 0 0 0 4h4v-4z",
  plusCircle: "M12 22a10 10 0 1 0 0-20 10 10 0 1 0 0 20ZM12 8v8M8 12h8",
  star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20ZM12 6v6l4 2",
  box: "M4 7.5L12 3l8 4.5v9L12 21l-8-4.5zM4 7.5L12 12l8-4.5M12 12v9",
  medal: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8.6 13.9 7 22l5-3 5 3-1.6-8.1",
  share: "M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13",
  tag: "M12 2H2v10l9.3 9.3a1 1 0 0 0 1.4 0l8.6-8.6a1 1 0 0 0 0-1.4Z M7 7h.01",
  pin: "M12 17v5M9 3h6l1 7 3 3H5l3-3z",
  gift: "M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z",
  broom: "M13 11l8-8M15 5l4 4M11 13l-7.5 7.5a2.1 2.1 0 0 1-3-3L8 10",
  zap: "M13 2 3 14h7l-1 8 10-12h-7z",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  bot: "M4 8h16a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 8V4M12 3h.01M9 13.5h.01M15 13.5h.01M9.5 16.5h5",
  ticket: "M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v2a2.5 2.5 0 0 0 0 5v2a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 15.5v-2a2.5 2.5 0 0 0 0-5zM13.5 7v2M13.5 11v2M13.5 15v2",
};

export type PanelNavItem = { key: string; label: string; icon: string };
export type PanelChromeProps = { tab: string; onTab: (t: string) => void };

export default function WebPanelChrome({
  botName,
  username,
  roleLabel,
  navItems,
  surface,
  initialTab,
  children,
}: {
  botName: string;
  username: string;
  roleLabel: string;
  navItems: PanelNavItem[];
  /** Bề mặt web ("staff" | "admin") — tiền tố đường dẫn Pha 4. */
  surface: Extract<WebSurfaceKey, "staff" | "admin">;
  initialTab: string;
  children: (wc: PanelChromeProps) => React.ReactNode;
}) {
  const router = useRouter();
  const [tab, setTab] = useState(initialTab);
  const [menuOpen, setMenuOpen] = useState(false);
  const dialog = usePanelFocus<HTMLElement>(menuOpen, () => setMenuOpen(false));
  const initial = (username.trim()[0] || "P").toUpperCase();

  /* PHA 4 (Tín lệnh 2026-12-02 20:05): mỗi mục là TRANG RIÊNG
   * /<bề mặt>/<key> — mục đang mở lấy từ ĐƯỜNG DẪN (route [tab]
   * truyền initialTab), điều hướng bằng router.push; KHÔNG còn
   * ?tab= (link cũ được middleware 301 sang path). Đồng bộ khi
   * initialTab đổi (điều hướng mềm giữa các trang con). */
  useEffect(() => { setTab(initialTab); }, [initialTab]);

  const wc: PanelChromeProps = {
    tab,
    onTab: (k: string) => {
      setTab(k);
      setMenuOpen(false);
      if (isWebTabKey(surface, k)) router.push(`/${surface}/${k}`);
    },
  };

  return (
    <div className="puni-ops" style={{ minHeight: "100dvh" }}>
      <header
        className="sticky top-0 z-50"
        style={{ borderBottom: "1px solid var(--ops-line)" }}
      >
        <div className="mx-auto flex w-full max-w-[1200px] items-center gap-3 px-4 sm:px-6" style={{ height: 68 }}>
          <span className="flex min-w-0 items-center gap-3">
            <span className="grid shrink-0 place-items-center text-white" style={{ width: 38, height: 38, borderRadius: 11, background: CORAL, fontWeight: 800, fontSize: 19 }}>
              {(botName.trim()[0] || "P").toUpperCase()}
            </span>
            <span className="min-w-0" style={{ lineHeight: 1.25 }}>
              <b className="block truncate" style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-.02em" }}>{botName}</b>
              <small className="hidden sm:block" style={{ fontSize: 11, color: "var(--ops-muted)", fontWeight: 500, letterSpacing: ".04em" }}>
                {roleLabel.toUpperCase()}
              </small>
            </span>
          </span>
          <div className="flex items-center gap-2.5" style={{ marginLeft: "auto" }}>
            <span className="flex items-center gap-2.5" style={{ padding: 4 }}>
              <span className="grid place-items-center text-white" style={{ width: 32, height: 32, borderRadius: "50%", background: CORAL, fontWeight: 800, fontSize: 13 }}>{initial}</span>
              <span className="hidden text-left sm:block" style={{ lineHeight: 1.15 }}>
                <b style={{ fontSize: 13.5, fontWeight: 700, display: "block", maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{username}</b>
                <small style={{ fontSize: 12, color: "var(--ops-muted)", fontWeight: 700 }}>{roleLabel}</small>
              </span>
            </span>
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Menu"
              aria-expanded={menuOpen}
              aria-controls="ops-menu"
              className="ops-open grid place-items-center bg-white transition hover:bg-[#FAFAF8]"
              style={{ width: 42, height: 42, borderRadius: 13, boxShadow: `inset 0 0 0 1px ${LINE}`, color: INK, marginLeft: "auto" }}
            >
              <Svg d={PANEL_IC.burger} />
            </button>
          </div>
        </div>
      </header>

      <div className="ops-layout mx-auto w-full max-w-[1200px] px-4 py-5 sm:px-6">
        <nav className="ops-nav" aria-label={roleLabel}>
          {navItems.map((n) => (
            <button key={n.key} type="button" aria-current={tab === n.key ? "page" : undefined} onClick={() => wc.onTab(n.key)}>
              <Svg d={n.icon} size={19} /><span>{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="ops-content min-w-0">{children(wc)}</div>
      </div>

      {menuOpen && (
        <button type="button" aria-label="Đóng" className="fixed inset-0 z-[80] h-full w-full cursor-default" style={{ background: "rgba(12,12,14,.44)", backdropFilter: "blur(3px)" }} onClick={() => setMenuOpen(false)} />
      )}
      {/* Drawer mở từ cạnh TRÁI — cùng luật với drawer /user. */}
      <aside ref={dialog} id="ops-menu" role="dialog" tabIndex={-1} aria-label={roleLabel} aria-modal="true"
        className="fixed top-0 left-0 z-[90] flex flex-col bg-white shadow-2xl transition-transform duration-300"
        style={{ height: "100dvh", visibility: menuOpen ? "visible" : "hidden", width: "min(360px,94vw)", transform: menuOpen ? "none" : "translateX(-102%)" }}
        aria-hidden={!menuOpen}
      >
        <div className="flex items-center justify-between gap-2.5 px-5 py-[18px]" style={{ borderBottom: "1px solid #F0F0F1" }}>
          <b style={{ fontSize: 16.5, fontWeight: 800 }}>{botName}</b>
          <button type="button" onClick={() => setMenuOpen(false)} aria-label="Đóng" className="grid place-items-center bg-white" style={{ width: 42, height: 42, borderRadius: 13, boxShadow: `inset 0 0 0 1px ${LINE}` }}>
            <Svg d={PANEL_IC.x} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3.5">
          <div className="flex items-center gap-3 rounded-[18px] p-3" style={{ border: `1px solid ${LINE}`, background: "#faf9f6", color: INK, marginBottom: 12 }}>
            <span className="grid shrink-0 place-items-center text-white" style={{ width: 46, height: 46, borderRadius: "50%", background: CORAL, fontWeight: 800, fontSize: 17 }}>{initial}</span>
            <span className="min-w-0">
              <b style={{ fontSize: 15.5, fontWeight: 800, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{username}</b>
              <span className="inline-flex" style={{ background: "#FBF3DF", color: "#9A6A06", fontSize: 11, fontWeight: 800, padding: "4px 9px", borderRadius: 999, marginTop: 4 }}>{roleLabel}</span>
            </span>
          </div>
          <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".025em", color: "var(--ops-muted)", padding: "8px 12px 6px" }}>Menu {roleLabel.toLowerCase()}</p>
          {navItems.map((n) => {
            const on = tab === n.key;
            return (
              <button
                key={n.key}
                type="button"
                aria-current={on ? "page" : undefined}
                onClick={() => wc.onTab(n.key)}
                className="flex w-full items-center gap-3 text-left transition"
                style={{ padding: "13px 12px", borderRadius: 14, fontSize: 15, fontWeight: 600, background: on ? "#eee9ff" : "transparent", color: on ? "#5328c4" : "inherit" }}
              >
                <span style={{ color: on ? CORAL : "var(--ops-muted)" }}><Svg d={n.icon} size={19} /></span>
                {n.label}
                {on && <span style={{ marginLeft: "auto", color: CORAL }}><Svg d={PANEL_IC.check} size={18} /></span>}
              </button>
            );
          })}
        </div>
      </aside>
    </div>
  );
}

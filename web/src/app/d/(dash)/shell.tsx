"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Khung quản trị MỚI /tinklh (hệ thiết kế đã duyệt 2026-12-04):
 *  sidebar navy 252px cố định (desktop) / trượt đè (mobile) +
 *  topbar trắng 64px. Chỉ trình bày + điều hướng — mọi dữ kiện
 *  (tên bot, trạng thái bot) do layout server tính sẵn truyền vào.
 *  Ô tìm kiếm topbar nộp thật về /tinklh/orders?q= (trang Đơn hàng
 *  đã hỗ trợ lọc theo q). */
export interface TkNavItem {
  href: string;
  label: string;
  icon: string;
  group?: string;
}
export interface TkStatusRow {
  label: string;
  text: string;
  online: boolean;
}

const P: Record<string, React.ReactNode> = {
  grid: (<><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>),
  bag: (<><path d="M6 3h12l1 5H5L6 3Z" /><path d="M5 8h14v13H5z" /><path d="M9 12h6" /></>),
  cart: (<><circle cx="9" cy="20" r="1.4" /><circle cx="17" cy="20" r="1.4" /><path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h7.9a1 1 0 0 0 1-.78L19.5 8H6" /></>),
  layers: (<><path d="M12 3 3 8l9 5 9-5-9-5Z" /><path d="m3 13 9 5 9-5" /></>),
  layers3: (<><path d="M12 3 3 8l9 5 9-5-9-5Z" /><path d="m3 13 9 5 9-5" /><path d="m3 18 9 5 9-5" opacity=".45" /></>),
  zap: (<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2Z" />),
  bank: (<><path d="M3 21h18" /><path d="M5 21v-9l7-5 7 5v9" /><path d="M10 21v-5h4v5" /></>),
  wallet: (<><path d="M4 7a2 2 0 0 1 2-2h13v3" /><path d="M3 7v11a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2Z" /><circle cx="16.5" cy="14.5" r="1" fill="currentColor" /></>),
  bot: (<><rect x="4" y="8" width="16" height="11" rx="2" /><path d="M12 8V4" /><circle cx="12" cy="3" r="1" /><circle cx="9" cy="13" r=".6" fill="currentColor" /><circle cx="15" cy="13" r=".6" fill="currentColor" /><path d="M9.5 16.5h5" /></>),
  hash: (<><path d="M9 4 7 20" /><path d="M17 4l-2 16" /><path d="M4 9h17" /><path d="M3 15h17" /></>),
  chart: (<><path d="M4 20V10" /><path d="M10 20V4" /><path d="M16 20v-7" /><path d="M2 20h20" /></>),
  shield: (<><path d="M12 3 5 6v5c0 4.6 3 7.7 7 9 4-1.3 7-4.4 7-9V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></>),
  image: (<><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m5 19 5.5-5.5 3 3L17 13l2 2" /></>),
  list: (<><path d="M4 6h16" /><path d="M4 12h10" /><path d="M4 18h13" /></>),
  sliders: (<><path d="M4 8h9" /><path d="M17 8h3" /><circle cx="15" cy="8" r="2.2" /><path d="M4 16h3" /><path d="M11 16h9" /><circle cx="9" cy="16" r="2.2" /></>),
  globe: (<><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3c2.7 2.6 4 5.6 4 9s-1.3 6.4-4 9c-2.7-2.6-4-5.6-4-9s1.3-6.4 4-9Z" /></>),
  users: (<><circle cx="9" cy="8" r="3.4" /><path d="M3.5 20c.6-3.2 2.7-5 5.5-5s4.9 1.8 5.5 5" /><circle cx="17" cy="9" r="2.6" /><path d="M16 15.2c2.3.3 3.9 1.9 4.4 4.8" /></>),
  search: (<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></>),
  ext: (<><path d="M14 4h6v6" /><path d="M20 4 11 13" /><path d="M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5" /></>),
  bell: (<><path d="M6 9.5a6 6 0 0 1 12 0c0 4 1.5 5.5 1.5 5.5h-15S6 13.5 6 9.5Z" /><path d="M10 19a2.2 2.2 0 0 0 4 0" /></>),
  menu: (<><path d="M4 7h16" /><path d="M4 12h16" /><path d="M4 17h16" /></>),
  out: (<><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></>),
};

function Ic({ name, cls = "ic" }: { name: string; cls?: string }) {
  return (
    <svg className={cls} viewBox="0 0 24 24" aria-hidden="true">
      {P[name] || P.grid}
    </svg>
  );
}

export function TkShell({
  items,
  username,
  isSuper,
  botName,
  statusRows,
  pendingOrders,
  children,
}: {
  items: TkNavItem[];
  username: string;
  isSuper: boolean;
  botName: string;
  statusRows: TkStatusRow[];
  pendingOrders?: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rawPath = usePathname() || "/tinklh";
  /* Trên host store.puni.bot, path trình duyệt có thể không mang
   * tiền tố /tinklh (rewrite nội bộ) — chuẩn hoá để khớp menu. */
  const pathname = rawPath === "/" ? "/tinklh" : rawPath.startsWith("/tinklh") ? rawPath : `/tinklh${rawPath}`;
  const isActive = (href: string) => {
    if (href === "/tinklh") return pathname === "/tinklh";
    /* Quản lý gói (/tinklh/goi?sp=...) KHÔNG còn là mục menu
     * riêng (Tín lệnh 2026-12-05): nó là phần nối dài của
     * trang Sản phẩm — đang ở đó thì menu Sản phẩm sáng và
     * crumb trên topbar cũng ghi "Sản phẩm". */
    if (href === "/tinklh/sanpham" && pathname.startsWith("/tinklh/goi")) return true;
    return pathname === href || pathname.startsWith(`${href}/`);
  };
  const current = [...items].filter((i) => isActive(i.href)).sort((a, b) => b.href.length - a.href.length)[0];
  let lastGroup = "";

  return (
    <div className={`app${open ? " nav-open" : ""}`}>
      <div className="scrim" onClick={() => setOpen(false)} aria-hidden="true" />
      <aside className="sidebar">
        <div className="sb-brand">
          <div className="mark">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo-punistore.png" alt="Puni" />
          </div>
          <div>
            <b>{botName}</b>
            <span>Trang quản trị chủ shop</span>
          </div>
        </div>
        <nav className="sb-nav">
          {items.map((it) => {
            const head = it.group && it.group !== lastGroup ? it.group : null;
            lastGroup = it.group || lastGroup;
            return (
              <div key={it.href}>
                {head && <div className="sb-group">{head}</div>}
                <Link href={it.href} onClick={() => setOpen(false)} className={`sb-item${isActive(it.href) ? " on" : ""}`}>
                  <Ic name={it.icon} />
                  <span>{it.label}</span>
                  {it.href === "/tinklh/orders" && pendingOrders ? <span className="cnt">{pendingOrders}</span> : null}
                </Link>
              </div>
            );
          })}
        </nav>
        <div className="sb-status">
          <h5>Trạng thái dịch vụ</h5>
          {statusRows.map((r) => (
            <div className="row" key={r.label}>
              <span className={`dot${r.online ? "" : " off"}`} />
              {r.label}
              <span>{r.text}</span>
            </div>
          ))}
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button type="button" className="icon-btn sb-burger" aria-label="Mở menu" onClick={() => setOpen(true)}>
            <Ic name="menu" />
          </button>
          <div className="crumbs">
            <span>Quản trị</span>
            <span className="sep">/</span>
            <b>{current?.label || "Tổng quan"}</b>
          </div>
          <form className="tb-search" action="/tinklh/orders" method="get" role="search">
            <Ic name="search" cls="ic sm" />
            <input name="q" placeholder="Tìm đơn hàng, sản phẩm, khách hàng…" aria-label="Tìm đơn hàng" />
            <kbd>Ctrl K</kbd>
          </form>
          <div className="tb-right">
            <a className="btn ghost sm" href="https://punistore.com" target="_blank" rel="noreferrer">
              <Ic name="ext" cls="ic sm" />
              <span className="lbl">Xem website</span>
            </a>
            <Link className="icon-btn" href="/tinklh/orders" aria-label="Đơn hàng" title="Đơn hàng">
              <Ic name="bell" />
              {pendingOrders ? <span className="ping" /> : null}
            </Link>
            <div className="tb-user">
              <div className="avatar">{(username || "P").slice(0, 1).toUpperCase()}</div>
              <div className="who">
                <b>{username}</b>
                <span>{isSuper ? "Chủ shop · SUPER" : "Quản lý bot"}</span>
              </div>
              <a href="/logout" className="icon-btn" aria-label="Đăng xuất" title="Đăng xuất" style={{ border: 0 }}>
                <Ic name="out" />
              </a>
            </div>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}

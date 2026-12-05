import Link from "next/link";
import { ReactNode } from "react";

export function Badge({ children, cls }: { children: ReactNode; cls: string }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}`}>{children}</span>;
}
export function PageHead({ title, desc, children }: { title: string; desc?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head flex flex-wrap items-start justify-between gap-3 mb-6">
      <div className="flex items-start gap-3">
        <span className="ph-bar mt-1 hidden h-10 w-1.5 shrink-0 rounded-full bg-gradient-to-b from-brand-500 to-brand-700 sm:block" />
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
          {desc && <p className="text-sm text-slate-500 mt-1">{desc}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}
const STAT_TONES: Record<string, { tile: string; bar: string }> = {
  brand: { tile: "bg-gradient-to-br from-brand-500 to-brand-700 shadow-brand-500/30", bar: "from-brand-500 to-brand-300" },
  blue: { tile: "bg-gradient-to-br from-brand-400 to-brand-600 shadow-brand-500/30", bar: "from-brand-400 to-brand-200" },
  emerald: { tile: "bg-gradient-to-br from-brand-600 to-brand-800 shadow-brand-600/30", bar: "from-brand-600 to-brand-400" },
  rose: { tile: "bg-gradient-to-br from-slate-600 to-slate-800 shadow-slate-500/30", bar: "from-slate-500 to-slate-300" },
  orange: { tile: "bg-gradient-to-br from-brand-300 to-brand-500 shadow-brand-400/30", bar: "from-brand-300 to-brand-100" },
  violet: { tile: "bg-gradient-to-br from-slate-500 to-slate-700 shadow-slate-500/30", bar: "from-slate-400 to-slate-200" },
  cyan: { tile: "bg-gradient-to-br from-brand-700 to-brand-900 shadow-brand-700/30", bar: "from-brand-700 to-brand-500" },
  amber: { tile: "bg-gradient-to-br from-slate-400 to-slate-600 shadow-slate-400/30", bar: "from-slate-400 to-slate-200" },
  slate: { tile: "bg-gradient-to-br from-slate-500 to-slate-700 shadow-slate-500/30", bar: "from-slate-500 to-slate-300" },
};
export function Stat({ label, value, sub, icon, tone = "brand" }: { label: string; value: string; sub?: ReactNode; icon: ReactNode; tone?: string }) {
  const t = STAT_TONES[tone] || STAT_TONES.brand;
  return (
    <div className="card stat-card relative overflow-hidden p-4 sm:p-5">
      <span className={`stat-bar absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${t.bar}`} />
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:gap-4">
        <div className={`stat-tile flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-lg sm:h-11 sm:w-11 ${t.tile}`}>{icon}</div>
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase leading-snug tracking-wide text-slate-500 sm:text-xs">{label}</div>
          <div className="whitespace-nowrap text-[clamp(15px,4.2vw,20px)] font-extrabold leading-snug text-slate-900">{value}</div>
          {sub && <div className="mt-0.5 text-xs text-slate-400">{sub}</div>}
        </div>
      </div>
    </div>
  );
}

/** Huy hiệu hạng 1/2/3 cho các bảng xếp hạng (vàng / bạc / đồng). */
export function RankBadge({ rank }: { rank: number }) {
  const cls = rank === 1
    ? "bg-gradient-to-br from-amber-400 to-yellow-600 text-white shadow-amber-500/40"
    : rank === 2
      ? "bg-gradient-to-br from-slate-300 to-slate-500 text-white shadow-slate-400/40"
      : rank === 3
        ? "bg-gradient-to-br from-orange-400 to-amber-700 text-white shadow-orange-500/40"
        : "bg-slate-100 text-slate-500 shadow-none";
  return <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold shadow-md ${cls}`}>{rank}</span>;
}
export function Empty({ text }: { text: string }) {
  return <div className="card p-10 text-center text-sm text-slate-400">{text}</div>;
}
/* Flash giờ là toast nổi (client component ở components/flash.tsx) —
   re-export để 63 trang đang import { Flash } từ ui không phải đổi. */
export { Flash } from "@/components/flash";
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700 mb-4">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
      {children}
    </Link>
  );
}

/* ------- Đầu mục đánh số kiểu landing (dùng chung web mẹ + landing panel con) ------- */
export function SectionHead({ no, label, title, desc, center }: { no: string; label: string; title: string; desc?: string; center?: boolean }) {
  return (
    <div className={`mb-10 ${center ? "text-center" : ""}`}>
      <div className="text-xs font-black tracking-[0.18em] text-brand-600">{no} — {label.toUpperCase()}</div>
      <h2 className="text-2xl lg:text-4xl font-extrabold text-slate-900 mt-2.5 leading-tight">{title}</h2>
      {desc && <p className={`text-slate-500 mt-3 leading-relaxed ${center ? "mx-auto" : ""} max-w-2xl`}>{desc}</p>}
    </div>
  );
}

export function HeroStat({ v, l }: { v: string; l: string }) {
  return (
    <div className="bg-white border border-slate-200/70 shadow-soft rounded-2xl py-3">
      <div className="font-extrabold text-lg text-slate-900">{v}</div>
      <div className="text-[11px] text-slate-400">{l}</div>
    </div>
  );
}

/* ------- SVG icons (không dùng emoji theo chuẩn UI) ------- */
const P = ({ d, size = 20 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
/** Sao YÊU THÍCH dùng chung toàn site — đúng path của I.star: đã lưu =
 *  tô đầy (fill currentColor), chưa lưu = chỉ viền. Mọi nút yêu thích
 *  (Game Key / Gift Card / Top-Up / khám phá dịch vụ SMM) đều dùng
 *  component này, không tự vẽ sao riêng ở từng trang nữa. */
export function StarIcon({ filled = false, size = 20 }: { filled?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3.5l2.55 5.37 5.9.72-4.34 4.06 1.1 5.83L12 16.9l-5.21 2.58 1.1-5.83L3.55 9.59l5.9-.72L12 3.5z" /></svg>
  );
}
/** Tim YÊU THÍCH cho sản phẩm Premium (nút ở hero trang chi tiết): đã lưu =
 *  tô đầy, chưa lưu = chỉ viền — cùng quy ước với StarIcon. */
export function HeartIcon({ filled = false, size = 20 }: { filled?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.29 1.51 4.04 3 5.5l7 7Z" /></svg>
  );
}
export const I = {
  globe: <P d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3c2.5 2.6 3.9 5.7 3.9 9S14.5 18.4 12 21c-2.5-2.6-3.9-5.7-3.9-9S9.5 5.6 12 3Z" />,
  home: <P d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  cart: <P d="M2 3h3l2.6 12.5a1 1 0 0 0 1 .5h8.9a1 1 0 0 0 1-.8L20.5 7H6M9 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm9 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" />,
  box: <P d="M21 8 12 3 3 8v8l9 5 9-5V8ZM3 8l9 5 9-5M12 13v8" />,
  gem: <P d="M6 3h12l4 6-10 12L2 9l4-6ZM2 9h20M12 21 8 9l2.5-6M12 21l4-12-2.5-6" />,
  wallet: <P d="M21 12V7H5a2 2 0 0 1 0-4h14v4M3 5v14a2 2 0 0 0 2 2h16v-5M21 12h-5a2 2 0 0 0 0 4h5v-4Z" />,
  bank: <P d="M3 21h18M4 18h16M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 3 3 8h18l-9-5Z" />,
  book: <P d="M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />,
  logout: <P d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />,
  list: <P d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  chart: <P d="M3 3v18h18M8 17v-6M13 17V7M18 17v-9" />,
  users: <P d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 10v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />,
  user: <P d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" />,
  server: <P d="M2 3h20v7H2zM2 14h20v7H2zM6 6.5h.01M6 17.5h.01" />,
  key: <P d="m21 2-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.78 7.78 5.5 5.5 0 0 1 7.78-7.78Zm0 0L19 3.5m-3.5 3.5L18 9.5" />,
  ticket: <P d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />,
  gear: <P d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.5 7.5 0 0 0-.14-1.28l2-1.55-2-3.46-2.36.95a7.6 7.6 0 0 0-2.22-1.28L14.34 2h-4.68l-.34 2.58a7.6 7.6 0 0 0-2.22 1.28l-2.36-.95-2 3.46 2 1.55a7.5 7.5 0 0 0 0 2.56l-2 1.55 2 3.46 2.36-.95a7.6 7.6 0 0 0 2.22 1.28l.34 2.58h4.68l.34-2.58a7.6 7.6 0 0 0 2.22-1.28l2.36.95 2-3.46-2-1.55c.1-.42.14-.85.14-1.28Z" />,
  out: <P d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />,
  plus: <P d="M12 5v14M5 12h14" />,
  refresh: <P d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />,

  expand: <P d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />,
  shield: <P d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z" />,
  clock: <P d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-14v6l4 2" />,
  check: <P d="M20 6 9 17l-5-5" />,
  db: <P d="M12 8c4.97 0 9-1.34 9-3s-4.03-3-9-3-9 1.34-9 3 4.03 3 9 3Zm9 2c0 1.66-4.03 3-9 3s-9-1.34-9-3M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5" />,
  megaphone: <P d="m3 11 18-5v12L3 14v-3Zm0 0v3M11.6 16.8a3 3 0 1 1-5.8-1.6" />,
  bell: <P d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />,
  layers: <P d="m12 2 10 5-10 5L2 7l10-5ZM2 17l10 5 10-5M2 12l10 5 10-5" />,
  money: <P d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-17.5V19M15.3 7.4c-.6-.9-1.9-1.4-3.3-1.4-1.9 0-3.4 1-3.4 2.4 0 3.4 6.8 2.7 6.8 4.9 0 1.4-1.5 2.4-3.4 2.4-1.4 0-2.7-.5-3.3-1.4" />,
  // Bàn tay ngửa hứng đồng xu — nút "Kiếm tiền" (chia sẻ nhận hoa hồng)
  handCoin: <P d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 18V6" />,
  gift: <P d="M4 11h16v10H4zM4 7h16v4H4zM12 7v14M12 7C8 7 7.5 3 9.5 2.5C11 2 12 4 12 7Zm0 0c4 0 4.5-4 2.5-4.5C13 2 12 4 12 7Z" />,
  star: <P d="M12 3.5l2.55 5.37 5.9.72-4.34 4.06 1.1 5.83L12 16.9l-5.21 2.58 1.1-5.83L3.55 9.59l5.9-.72L12 3.5z" />,
  send: <P d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z" />,
  discord: (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.32 4.37a19.8 19.8 0 0 0-4.93-1.51 13.8 13.8 0 0 0-.64 1.28 18.3 18.3 0 0 0-5.5 0 13.8 13.8 0 0 0-.64-1.28h-.05A19.7 19.7 0 0 0 3.64 4.37C.53 9.05-.32 13.58.1 18.06a19.9 19.9 0 0 0 6.04 3.03c.24-.33.47-.67.66-1.03a12.9 12.9 0 0 1-1.04-.5c.09-.07.17-.14.25-.21a14.2 14.2 0 0 0 12.12 0c.08.07.17.14.25.21-.33.2-.68.36-1.04.5.19.36.42.7.66 1.03a19.8 19.8 0 0 0 6.04-3.03c.5-5.18-.84-9.68-3.72-13.69ZM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42Zm7.97 0c-1.18 0-2.15-1.08-2.15-2.42s.95-2.42 2.15-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.34-.95 2.42-2.16 2.42Z" /></svg>
  ),
  gamepad: <P d="M6 12h4M8 10v4M15 13h.01M18 11h.01M17.32 5.5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152L2.05 18.6A3 3 0 0 0 7.7 19.4l1.66-1.66A2 2 0 0 1 10.77 17.3h2.46a2 2 0 0 1 1.41.59l1.66 1.66a3 3 0 0 0 5.65-.8L21.3 9.4a4 4 0 0 0-3.98-3.9Z" />,
  truck: <P d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 15.52 8H14M17 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />,
  file: <P d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9zM13 3v6h6M9 13h6M9 17h6" />,
  mail: <P d="M22 7l-10 6L2 7M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />,
  landmark: <P d="M3 21h18M6 18v-8M10 18v-8M14 18v-8M18 18v-8M2 10l10-5 10 5zM4 21v-3h16v3" />,
  cpu: <P d="M5 5h14v14H5zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3M10 10h4v4h-4z" />,
  percent: <P d="M19 5L5 19M6.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm11 11a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />,
  panels: <P d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />,
  fingerprint: <P d="M12 10a2 2 0 0 0-2 2c0 1 .1 2.5-.26 4M14 13.1c0 2.4 0 6.4-1 8.9M17.3 21c.1-.6.4-2.3.5-3M2 12a10 10 0 0 1 18.4-6.3M2.3 5.2A14.5 14.5 0 0 1 6.4 3M5 8a10 10 0 0 1 8.1-5.6M8.5 15.5c.87 1 1.4 2.4 1.6 4M12 6a4 4 0 0 0-4 4v2.2M19 8.5c.3 1.1.5 2.3.5 3.5" />,
  monitor: <P d="M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 21h8M12 17v4" />,
  image: <P d="M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 16l5-5 4 4 3-3 6 6M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z" />,
  phone: <P d="M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM12 18h.01" />,
  lock: <P d="M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM7 11V7a5 5 0 0 1 10 0v4" />,
  alert: <P d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h16.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01" />,
  info: <P d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM12 16v-4M12 8h.01" />,
  trash: <P d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m3 0-1 13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1L6 7m4 4v6m4-6v6" />,
  ban: <P d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM4.9 4.9l14.2 14.2" />,
  copy: <P d="M9 9h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />,
  history: <P d="M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 7v5l4 2" />,
  // Bộ icon bổ sung cho đợt làm mới icon menu (2026-11-08): mỗi mục menu
  // một icon riêng đúng nghĩa — share (mạng xã hội/SMM), zap (nạp nhanh
  // Top-Up), wrench (dịch vụ thủ công), receipt (đơn hàng — glyph vai trò
  // dùng chung cho mục Đơn hàng ở mọi khu), code (tài liệu API / mã),
  // link (nhà cung cấp = kết nối), inbox (nạp tiền vào), tag (khuyến mãi).
  share: <P d="M18 5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm12 4a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.6 10.6l6.8-4.2M8.6 13.4l6.8 4.2" />,
  zap: <P d="M13 2 3 14h7l-1 8 10-12h-7l1-8z" />,
  wrench: <P d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />,
  receipt: <P d="M4 2v20l2-1.5L8 22l2-1.5L12 22l2-1.5L16 22l2-1.5L20 22V2l-2 1.5L16 2l-2 1.5L12 2l-2 1.5L8 2 6 3.5 4 2zM8.5 8h7M8.5 12h7" />,
  code: <P d="m8 8-5 4 5 4M16 8l5 4-5 4M13.5 5l-3 14" />,
  link: <P d="M10 14a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11.5 5.4M14 10a5 5 0 0 0-7.07 0L4.1 12.83a5 5 0 0 0 7.07 7.07l1.33-1.3" />,
  inbox: <P d="M22 12h-5.6l-2.1 3h-4.6L7.6 12H2M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.8 1.1z" />,
  tag: <P d="M3 3h7.2L21 13.8a2 2 0 0 1 0 2.8l-4.4 4.4a2 2 0 0 1-2.8 0L3 10.2V3zM7.5 7.5h.01" />,
  pin: <P d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1z" />,
  hash: <P d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18" />,
  chevron: <P d="m6 9 6 6 6-6" />,
  arrowRight: <P d="M5 12h14M13 6l6 6-6 6" />,
  x: <P d="M18 6 6 18M6 6l12 12" />,
  sliders: <P d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4" />,
};

/** Đầu thẻ chuẩn toàn hệ: ô icon gradient + tiêu đề đậm + cụm phải (badge/nút). */
export function CardHead({ icon, tone = "brand", title, children }: { icon: ReactNode; tone?: string; title: ReactNode; children?: ReactNode }) {
  const t = STAT_TONES[tone] || STAT_TONES.brand;
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-lg ${t.tile}`}>{icon}</span>
      <span className="font-bold text-slate-900">{title}</span>
      {children ? <span className="ml-auto flex flex-wrap items-center gap-2">{children}</span> : null}
    </div>
  );
}

/** Thanh đo điểm rủi ro: nền thang màu mờ toàn dải + phần điền cùng thang màu
 *  theo đúng ngưỡng settings (theo dõi → hạn chế → nghiêm trọng) + vạch ngưỡng. */
export function RiskBar({ score, watch = 40, restrict = 70, critical = 90, className = "" }: { score: number; watch?: number; restrict?: number; critical?: number; className?: string }) {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  const grad = `linear-gradient(90deg,#10b981 0%,#f59e0b ${watch}%,#f97316 ${restrict}%,#f43f5e ${critical}%,#e11d48 100%)`;
  return (
    <div className={`relative h-2.5 rounded-full bg-slate-100 ${className}`} role="img" aria-label={`${s}/100`}>
      <div className="absolute inset-0 rounded-full opacity-25" style={{ backgroundImage: grad }} />
      {s > 0 && (
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${s}%`, backgroundImage: grad, backgroundSize: `${10000 / s}% 100%`, backgroundRepeat: "no-repeat" }} />
      )}
      {[watch, restrict, critical].map((t) => (
        <span key={t} title={`${t}`} className="absolute -inset-y-0.5 w-0.5 rounded bg-white shadow ring-1 ring-slate-300/70" style={{ left: `calc(${t}% - 1px)` }} />
      ))}
    </div>
  );
}

/** Suy loại thiết bị từ userAgent: điện thoại/máy tính bảng → phone, còn lại máy tính. */
export function deviceKind(ua?: string | null): "phone" | "monitor" {
  if (!ua) return "monitor";
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|Mobile/i.test(ua) ? "phone" : "monitor";
}

/** Ô icon thiết bị cho danh sách phiên / lịch sử đăng nhập. */
export function DeviceTile({ ua, className = "" }: { ua?: string | null; className?: string }) {
  return (
    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 ${className}`}>
      {deviceKind(ua) === "phone" ? I.phone : I.monitor}
    </span>
  );
}

/** Vòng tròn icon lớn ở đầu các thẻ xác thực (step-up / khoá / chặn IP). */
export function AuthBadge({ icon, cls }: { icon: ReactNode; cls: string }) {
  return <div className={`mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full ring-1 ${cls}`}>{icon}</div>;
}

export const PLATFORM_COLORS: Record<string, string> = {
  facebook: "#1877F2",
  tiktok: "#111111",
  instagram: "#E1306C",
  youtube: "#FF0000",
  telegram: "#229ED9",
  shopee: "#EE4D2D",
  x: "#000000",
  spotify: "#1DB954",
  other: "#64748b",
};

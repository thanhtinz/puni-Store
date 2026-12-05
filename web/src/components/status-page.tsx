import type { ReactNode } from "react";

/**
 * KHUNG TRANG TRẠNG THÁI phía khách (Tín lệnh 2026-12-04 22:29):
 * 404 / 403 / 500 dùng CHUNG một ngôn ngữ thiết kế với web công
 * khai — nền #F5F7FA điểm sáng xanh, thẻ trắng bo 24px viền
 * #E4E9F2, mã lỗi lớn nhuộm gradient xanh tươi #3B82F6 -> #2563EB,
 * icon SVG vẽ tay trong vòng tròn #EEF4FF (không emoji), nút Về
 * trang chủ gradient + nút Trung tâm hỗ trợ viền. Component thuần
 * trình bày (không import server-only) để not-found/forbidden
 * (server) và error/global-error (client) dùng chung được.
 */
const STROKE = {
  fill: "none",
  stroke: "#2563EB",
  strokeWidth: 1.9,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export function IconSearchX({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...STROKE} aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M21 21l-5.2-5.2" />
      <path d="M8.3 8.3l4.4 4.4M12.7 8.3l-4.4 4.4" />
    </svg>
  );
}

export function IconLock({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...STROKE} aria-hidden="true">
      <rect x="4.5" y="10.5" width="15" height="9.5" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
      <circle cx="12" cy="15.2" r="1.4" fill="#2563EB" stroke="none" />
    </svg>
  );
}

export function IconAlert({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...STROKE} aria-hidden="true">
      <path d="M10.3 3.8L2.1 17.6A2 2 0 0 0 3.8 20.6h16.4a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0z" />
      <path d="M12 9v4.2" />
      <circle cx="12" cy="16.8" r="0.6" fill="#2563EB" stroke="none" />
    </svg>
  );
}

export default function StatusPage({
  code,
  title,
  message,
  icon,
  actions,
  footnote,
}: {
  code: string;
  title: string;
  message: string;
  icon: ReactNode;
  actions?: ReactNode;
  footnote?: ReactNode;
}) {
  return (
    <div
      className="flex min-h-dvh items-center justify-center px-4 py-10"
      style={{
        background:
          "radial-gradient(600px 300px at 15% -5%, rgba(59,130,246,.13), transparent 60%), radial-gradient(700px 340px at 90% 0%, rgba(37,99,235,.09), transparent 60%), #F5F7FA",
      }}
    >
      <main
        className="w-full max-w-md bg-white px-7 py-9 text-center"
        style={{
          border: "1px solid #E4E9F2",
          borderRadius: 24,
          boxShadow: "0 18px 44px -18px rgba(15,42,107,.22)",
        }}
      >
        <div
          className="mx-auto mb-5 flex items-center justify-center rounded-full"
          style={{ width: 76, height: 76, background: "#EEF4FF" }}
        >
          {icon}
        </div>
        <div
          className="text-6xl font-black leading-none tracking-tight"
          style={{
            backgroundImage: "linear-gradient(120deg, #3B82F6, #2563EB)",
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            color: "transparent",
          }}
        >
          {code}
        </div>
        <h1 className="mt-3 text-[22px] font-extrabold leading-snug" style={{ color: "#0F2A6B" }}>
          {title}
        </h1>
        <p className="mx-auto mt-2.5 max-w-sm text-sm leading-relaxed text-slate-500">{message}</p>
        {actions ? <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">{actions}</div> : null}
        {footnote ? <div className="mt-6 border-t border-[#EEF2F7] pt-4 text-xs text-slate-400">{footnote}</div> : null}
      </main>
    </div>
  );
}

/** Nút phụ viền (Trung tâm hỗ trợ / Thử lại dạng phụ) khớp thẻ trắng. */
export const statusBtnGhost =
  "btn bg-white font-semibold text-slate-700 hover:bg-slate-50";
export const statusBtnGhostStyle = { borderColor: "#E4E9F2" } as const;

import type { SocialProvider } from "@/lib/social-login";

// Nhãn hãng để ngay trong component (không import lib máy chủ vào
// bundle khách — lib đó kéo theo mã hoá mật khẩu/native module).
const SOCIAL_LABEL: Record<SocialProvider, string> = {
  facebook: "Facebook",
};

/** Logo hãng dạng SVG cho nút đăng nhập Facebook. */


export function FacebookLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="#1877F2" aria-hidden="true">
      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
    </svg>
  );
}



export const SOCIAL_LOGOS: Record<SocialProvider, (p: { className?: string }) => React.ReactNode> = {
  facebook: FacebookLogo,
};

/** Các nút "Sign in with …" cho những nhà cung cấp OAuth đang bật —
 *  bấm là chuyển thẳng sang trang ủy quyền của hãng (không qua mã).
 *  `next` (đích sau đăng nhập) được chuyển cho route bắt đầu OAuth để
 *  giữ qua cookie và dùng ở callback (cơ chế popup 2026-11-23). */
export function SocialLoginButtons({ providers, next }: { providers: SocialProvider[]; next?: string }) {
  return (
    <>
      {providers.map((p) => {
        const Logo = SOCIAL_LOGOS[p];
        return (
          <a
            key={p}
            href={`/api/auth/social/${p}${next ? `?next=${encodeURIComponent(next)}` : ""}`}
            className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Logo />
            Sign in with {SOCIAL_LABEL[p]}
          </a>
        );
      })}
    </>
  );
}

import type { SocialProvider } from "@/lib/social-login";

// Nhãn hãng để ngay trong component (không import lib máy chủ vào
// bundle khách — lib đó kéo theo mã hoá mật khẩu/native module).
const SOCIAL_LABEL: Record<SocialProvider, string> = {
  google: "Google",
  facebook: "Facebook",
};

/** Logo hãng dạng SVG cho các nút đăng nhập — logo thương hiệu
 *  chính thức của Google/Facebook (chỉ còn 2 hãng này từ 2026-11-20). */

export function GoogleLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
      <path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
      <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
      <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
    </svg>
  );
}

export function FacebookLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="#1877F2" aria-hidden="true">
      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
    </svg>
  );
}



export const SOCIAL_LOGOS: Record<SocialProvider, (p: { className?: string }) => React.ReactNode> = {
  google: GoogleLogo,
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

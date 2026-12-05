import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Discord Message Studio — BNT",
  openGraph: { siteName: "Discord Message Studio" },
};

/** Layout gốc của bề mặt discorhook.bntshop.com (chỉ metadata; khung +
 *  cổng đăng nhập nằm ở (dash)/layout.tsx và các trang auth). */
export default function StudioRootLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

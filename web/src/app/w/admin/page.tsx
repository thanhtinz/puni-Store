import type { Metadata } from "next";
import { getBotDisplayName } from "@/lib/discord-activity";
import WebSurfaceShell from "../_shell";

/**
 * Route WEB thật /admin (middleware rewrite /admin -> /w/admin
 * trên host web): khu QUẢN TRỊ THƯỜNG của bot Puni Store (sản
 * phẩm/kho/đơn/mã giảm... — đúng phạm vi tab admin trong Mini
 * App) mở bằng trình duyệt thường. KHÔNG phải dashboard chủ shop
 * (super-admin) — bề mặt đó vẫn ở trang chủ host này + /tinklh.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const botName = await getBotDisplayName().catch(() => "Puni");
  return { title: `${botName} — Quản trị`, robots: { index: false, follow: false } };
}

export default function WebAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string; err?: string }>;
}) {
  return <WebSurfaceShell surface="admin" searchParams={searchParams} />;
}

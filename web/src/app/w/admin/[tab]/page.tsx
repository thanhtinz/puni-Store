import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getBotDisplayName } from "@/lib/discord-activity";
import { isWebTabKey } from "@/lib/web-tabs";
import WebSurfaceShell from "../../_shell";

/**
 * Route WEB /admin/<key> (Pha 4 — Tín lệnh 2026-12-02 20:05: cửa
 * web trang riêng hết, chỉ Mini App dùng tab). Middleware
 * rewrite /admin/<key> -> /w/admin/<key> CHỈ khi key thuộc
 * WEB_ADMIN_TAB_KEYS (lib/web-tabs); path /admin/* khác (web
 * shop cũ) giữ xử lý legacy như trước.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const botName = await getBotDisplayName().catch(() => "Puni");
  return { title: `${botName} — Quản trị`, robots: { index: false, follow: false } };
}

export default async function WebAdminTabPage({
  params,
  searchParams,
}: {
  params: Promise<{ tab: string }>;
  searchParams: Promise<{ denied?: string; err?: string }>;
}) {
  const { tab } = await params;
  if (!isWebTabKey("admin", tab)) redirect("/admin");
  return <WebSurfaceShell surface="admin" initialTab={tab} searchParams={searchParams} />;
}

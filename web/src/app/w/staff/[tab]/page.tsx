import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getBotDisplayName } from "@/lib/discord-activity";
import { isWebTabKey } from "@/lib/web-tabs";
import WebSurfaceShell from "../../_shell";

/**
 * Route WEB /staff/<key> (Pha 4 — Tín lệnh 2026-12-02 20:05: cửa
 * web trang riêng hết, chỉ Mini App dùng tab). Middleware
 * rewrite /staff/<key> -> /w/staff/<key>; key theo
 * WEB_STAFF_TAB_KEYS (lib/web-tabs).
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const botName = await getBotDisplayName().catch(() => "Puni");
  return { title: `${botName} — App nhân viên`, robots: { index: false, follow: false } };
}

export default async function WebStaffTabPage({
  params,
  searchParams,
}: {
  params: Promise<{ tab: string }>;
  searchParams: Promise<{ denied?: string; err?: string }>;
}) {
  const { tab } = await params;
  if (!isWebTabKey("staff", tab)) redirect("/staff");
  return <WebSurfaceShell surface="staff" initialTab={tab} searchParams={searchParams} />;
}

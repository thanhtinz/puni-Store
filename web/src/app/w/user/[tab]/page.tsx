import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getBotDisplayName } from "@/lib/discord-activity";
import { isWebTabKey } from "@/lib/web-tabs";
import WebSurfaceShell from "../../_shell";

/**
 * Route WEB /user/<key> (Pha 4 — Tín lệnh 2026-12-02 20:04: mỗi
 * mục của khu khách là TRANG RIÊNG theo đường dẫn thật, không
 * còn ?tab=). Middleware rewrite /user/<key> -> /w/user/<key>;
 * key hợp lệ theo WEB_USER_TAB_KEYS (lib/web-tabs), key lạ được
 * middleware đưa về /user trước khi tới đây — nhánh redirect ở
 * dưới chỉ là lớp chặn phụ khi vào thẳng route nội bộ.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const botName = await getBotDisplayName().catch(() => "Puni");
  let suffix = "Tài khoản của bạn";
  try {
    const { getPubLocale } = await import("@/lib/locale");
    const sel = await getPubLocale();
    if (sel.lang !== "vi") {
      const { localizeOne } = await import("@/lib/translate");
      suffix = (await localizeOne({ entityType: "gate", entityId: "web", field: "areaUser", source: suffix }, sel.lang)) ?? suffix;
    }
  } catch { /* giữ VI */ }
  return { title: `${botName} — ${suffix}`, robots: { index: false, follow: false } };
}

export default async function WebUserTabPage({
  params,
  searchParams,
}: {
  params: Promise<{ tab: string }>;
  searchParams: Promise<{ denied?: string; err?: string }>;
}) {
  const { tab } = await params;
  if (!isWebTabKey("user", tab)) redirect("/profile");
  return <WebSurfaceShell surface="user" initialTab={tab} searchParams={searchParams} />;
}

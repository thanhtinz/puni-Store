import type { Metadata } from "next";
import { getBotDisplayName } from "@/lib/discord-activity";
import WebSurfaceShell from "../_shell";

/**
 * Route WEB thật /user (middleware rewrite /user -> /w/user trên
 * host web): bề mặt KHÁCH của bot Puni Store mở bằng trình duyệt
 * thường — cùng shell + cùng dữ liệu (DB puni_store) với mặt
 * /user trong Mini App Discord; khác cửa cấp phiên (OAuth web,
 * xem lib/web-auth). Trên web có thêm mục MUA TRỰC TIẾP (thanh
 * toán trực tiếp từng đơn qua cổng) — Mini App không có mục này.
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

export default function WebUserPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string; err?: string }>;
}) {
  return <WebSurfaceShell surface="user" searchParams={searchParams} />;
}

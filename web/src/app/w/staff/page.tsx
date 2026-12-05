import type { Metadata } from "next";
import { getBotDisplayName } from "@/lib/discord-activity";
import WebSurfaceShell from "../_shell";

/**
 * Route WEB thật /staff (middleware rewrite /staff -> /w/staff
 * trên host web): APP NHÂN VIÊN của bot Puni Store mở bằng trình
 * duyệt thường — cùng shell + cùng API staff (kiểm role tươi mỗi
 * request) với app nhân viên trong Mini App Discord; khác cửa
 * cấp phiên (OAuth web, xem lib/web-auth). LƯU Ý: trang "Nhân sự"
 * của dashboard chủ shop KHÔNG nằm ở đây nữa — nó dời sang
 * /nhan-su (rewrite nội bộ /d/staff) từ lượt này.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const botName = await getBotDisplayName().catch(() => "Puni");
  return { title: `${botName} — App nhân viên`, robots: { index: false, follow: false } };
}

export default function WebStaffPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string; err?: string }>;
}) {
  return <WebSurfaceShell surface="staff" searchParams={searchParams} />;
}

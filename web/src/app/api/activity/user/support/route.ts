import { NextRequest, NextResponse } from "next/server";
import { getPuniSupportForUser, markPuniAnnouncementRead, markPuniAnnouncementsRead, markPuniPriceAlertsRead } from "@/lib/puni-store-db";
import { requireActivityUser } from "../_guard";
import { puniUserError, puniUserNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/**
 * Nội dung HỖ TRỢ phía KHÁCH (Đợt B): GET trả bundle chỉ gồm nội
 * dung ĐANG HIỆU LỰC (FAQ/KB/guide/wizard active, thông báo trong
 * khoảng hiệu lực + cờ đã đọc của chính khách). Tìm kiếm FAQ lọc
 * PHÍA CLIENT trên bundle này (support-user.tsx). POST
 * {announcementId} = đánh dấu đã đọc — discordId chỉ lấy từ phiên.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  try {
    const data = await getPuniSupportForUser(gate.user.discordId);
    // Email hỗ trợ chính thức (Setting support_email — chủ shop
    // sửa ở /tinklh/cauhinhweb): bề mặt Hỗ trợ/FAQ phía khách
    // hiện dòng liên hệ này (Tín lệnh 2026-12-01 20:49).
    const { getSettings } = await import("@/lib/settings");
    const settings = await getSettings().catch(() => null);
    const supportEmail = settings?.support_email || "";
    // Link mời server Discord chính thức cho lựa chọn "hoặc
    // tham gia server Discord" cạnh các đường hỗ trợ ở cửa web
    // (Tín lệnh 2026-12-03 17:59; cùng nguồn Setting với footer).
    const inviteUrl = settings?.discord_invite_url || "https://discord.gg/punistore";
    return NextResponse.json({ ok: true, ...data, supportEmail, inviteUrl });
  } catch (e) {
    return puniUserError(e);
  }
}

export async function POST(req: NextRequest) {
  const gate = await requireActivityUser(req);
  if (!gate.ok) return gate.res;
  const nc = puniUserNotConfigured();
  if (nc) return nc;
  let body: Record<string, unknown> | null = null;
  try {
    const v = await req.json();
    if (v && typeof v === "object" && !Array.isArray(v)) body = v as Record<string, unknown>;
  } catch { /* body hỏng */ }
  if (!body) {
    return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 });
  }
  try {
    /* Đánh dấu đã đọc GỘP (hành vi chuông: mở bảng/trang thông
     *  báo = đã xem các tin đang hiển thị): client gửi
     *  announcementIds[] và/hoặc priceAlertIds[] (cảnh báo đổi
     *  giá — Tín lệnh 2026-12-03 18:08). */
    if (Array.isArray(body.announcementIds) || Array.isArray(body.priceAlertIds)) {
      const a = Array.isArray(body.announcementIds)
        ? await markPuniAnnouncementsRead(gate.user.discordId, body.announcementIds)
        : { marked: 0 };
      const pa = Array.isArray(body.priceAlertIds)
        ? await markPuniPriceAlertsRead(gate.user.discordId, body.priceAlertIds)
        : { marked: 0 };
      return NextResponse.json({ ok: true, marked: a.marked + pa.marked });
    }
    if (typeof body.announcementId === "string") {
      const r = await markPuniAnnouncementRead(gate.user.discordId, body.announcementId);
      return NextResponse.json({ ok: true, ...r });
    }
    return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 });
  } catch (e) {
    return puniUserError(e);
  }
}

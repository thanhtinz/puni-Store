import { timingSafeEqual } from "crypto";
import { getSettings, setSetting } from "./settings";
import {
  ADMIN_INTENT_TARGET,
  STAFF_INTENT_TARGET,
  USER_INTENT_TARGET,
  activityAdminAccess,
  activityEnabled,
  recordLaunchIntent,
} from "./discord-activity";
import { getPuniDiscordIdentity, isPuniStaffRoles } from "./puni-discord-user";
import { prisma } from "./db";
import { createDiscordPendingOrder } from "./discord-shop";
import { createPuniPaymentNoticeJob } from "./puni-store-db";

/**
 * Cầu nối bot puni-Store (repo riêng, DB riêng) -> web quản lý.
 *
 * Sau đợt tách bot (2026-11-29), bot không còn dùng chung DB web nên
 * hai tín hiệu xưa bot ghi thẳng vào DB web bị đứt:
 *  1) Nhịp tim trạng thái (Setting discord_bot_status_json cho bot
 *     bán hàng, ticket_bot_status_json cho bot ticket) — dashboard
 *     Vận hành bot đọc 2 khoá này (tươi < 90 giây / < 3 phút) để báo
 *     online/offline. Bot mới không ghi -> web báo off giả.
 *  2) Lệnh /admin mở Mini App: bản cũ bot gọi thẳng lib
 *     discord-activity (allowlist dùng chung dashboard + công tắc
 *     Mini App + ghi launch intent vào DB web) rồi trả
 *     LAUNCH_ACTIVITY. Bot mới không có DB web nên phải nhờ web làm
 *     đúng các bước đó qua cầu nối này; bot chỉ launchActivity().
 *  3) Lệnh /user mở Mini App NGƯỜI DÙNG (2026-11-30): cùng cơ chế
 *     intent nhưng đích "user" và KHÔNG allowlist — xem
 *     prepareUserLaunch.
 *
 * Bảo mật: mọi request phải kèm khoá bí mật dùng chung
 * (Setting puni_bot_bridge_secret, lưu mã hoá enc: qua setSetting;
 * phía bot giữ ở BOT_BRIDGE_SECRET trong .env của bot). So sánh
 * hằng-thời-gian, fail-closed: chưa đặt khoá = khoá toàn bộ cầu nối.
 * Route chỉ làm các việc trên, không lộ dữ liệu nào khác.
 */

export async function botBridgeSecretOk(provided: string | null | undefined): Promise<boolean> {
  if (!provided) return false;
  const s = await getSettings();
  const expected = (s.puni_bot_bridge_secret || "").trim();
  if (!expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function cleanStr(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/** Ghi nhịp tim cho bot bán hàng — đúng định dạng dashboard đang đọc:
 *  {online, at (ISO), since (ISO), username, botTag, guildName, memberCount}. */
export async function recordShopBotHeartbeat(body: Record<string, unknown>): Promise<void> {
  const now = new Date();
  const sinceRaw = cleanStr(body.since, 40);
  const since = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? sinceRaw : now.toISOString();
  const memberCountRaw = Number(body.memberCount);
  await setSetting(
    "discord_bot_status_json",
    JSON.stringify({
      online: true,
      at: now.toISOString(),
      since,
      username: cleanStr(body.username, 80),
      botTag: cleanStr(body.botTag, 80),
      guildName: cleanStr(body.guildName, 120),
      memberCount: Number.isFinite(memberCountRaw) && memberCountRaw >= 0 ? Math.floor(memberCountRaw) : null,
    }),
  );
}

/** Ghi nhịp tim cho bot ticket — định dạng {botTag, username, at}
 *  (ticket-ops.parseTicketBotHeartbeat đọc at qua Date.parse). */
export async function recordTicketBotHeartbeat(body: Record<string, unknown>): Promise<void> {
  await setSetting(
    "ticket_bot_status_json",
    JSON.stringify({
      botTag: cleanStr(body.botTag, 80),
      username: cleanStr(body.username, 80),
      at: new Date().toISOString(),
    }),
  );
}

export type AdminLaunchResult =
  | { ok: true }
  | { ok: false; reason: "not_admin" | "disabled" | "bad_request" };

/** Kiểm quyền + ghi launch intent cho lệnh /admin — dùng lại NGUYÊN
 *  logic của handler cũ (discord-activity.handleAdminCommandInteraction):
 *  allowlist dùng chung dashboard -> công tắc Mini App -> ghi intent
 *  đích "admin" (hạn 10 phút). Bot nhận ok mới gọi launchActivity(). */
export async function prepareAdminLaunch(discordId: unknown): Promise<AdminLaunchResult> {
  if (typeof discordId !== "string" || !/^\d{5,25}$/.test(discordId)) {
    return { ok: false, reason: "bad_request" };
  }
  const s = await getSettings();
  const access = activityAdminAccess(s, discordId);
  if (!access.allowed) return { ok: false, reason: "not_admin" };
  if (!activityEnabled(s)) return { ok: false, reason: "disabled" };
  await recordLaunchIntent(discordId, ADMIN_INTENT_TARGET);
  return { ok: true };
}

export type UserLaunchResult =
  | { ok: true }
  | { ok: false; reason: "disabled" | "bad_request" };

/** Ghi launch intent cho lệnh /user — giao diện NGƯỜI DÙNG của Mini
 *  App (Tín lệnh 2026-11-30). Khác /admin ở điểm cốt lõi: MỌI user
 *  Discord đều mở được nên KHÔNG kiểm allowlist admin; chỉ giữ
 *  công tắc Mini App (tắt = không mở, fail-closed như /admin) rồi
 *  ghi intent đích "user" (hạn 10 phút). Dữ liệu mặt khách được
 *  bảo vệ ở tầng API (phiên Activity + khoá theo Discord ID của
 *  phiên), không dựa vào intent này. */
export async function prepareUserLaunch(discordId: unknown): Promise<UserLaunchResult> {
  if (typeof discordId !== "string" || !/^\d{5,25}$/.test(discordId)) {
    return { ok: false, reason: "bad_request" };
  }
  const s = await getSettings();
  if (!activityEnabled(s)) return { ok: false, reason: "disabled" };
  await recordLaunchIntent(discordId, USER_INTENT_TARGET);
  return { ok: true };
}

export type StaffLaunchResult =
  | { ok: true }
  | { ok: false; reason: "not_staff" | "disabled" | "bad_request" };

/** Ghi launch intent cho lệnh mở APP NHÂN VIÊN — dùng CHUNG công
 *  tắc Mini App với /admin + /user (tắt = disabled, fail-closed),
 *  và kiểm role staff trong guild Puni Store qua
 *  getPuniDiscordIdentity (roles giao {Nhân viên, Quản lý} khác
 *  rỗng mới là staff). Không phải staff -> not_staff, KHÔNG ghi
 *  intent. Quyền thật ở mặt staff vẫn do guard API kiểm role tươi
 *  mỗi request — intent này chỉ định tuyến bề mặt. */
export async function prepareStaffLaunch(discordId: unknown): Promise<StaffLaunchResult> {
  if (typeof discordId !== "string" || !/^\d{5,25}$/.test(discordId)) {
    return { ok: false, reason: "bad_request" };
  }
  const s = await getSettings();
  if (!activityEnabled(s)) return { ok: false, reason: "disabled" };
  const identity = await getPuniDiscordIdentity(discordId);
  if (!isPuniStaffRoles(identity.roles)) return { ok: false, reason: "not_staff" };
  await recordLaunchIntent(discordId, STAFF_INTENT_TARGET);
  return { ok: true };
}

export type CreateCatalogOrderResult =
  | { ok: true; code: string; total: number }
  | { ok: false; reason: "bad_request" | "rejected"; message?: string };

/** Tạo đơn cho sản phẩm thuộc CATALOG HỢP NHẤT theo yêu cầu
 *  của BOT (lệnh /taodon + job tạo đơn của staff trong Mini
 *  App): sản phẩm/gói sống ở DB web nên đơn cũng sinh ở DB web
 *  bằng ĐÚNG lõi đơn Discord (createDiscordPendingOrder,
 *  viaBot) — tính tiền, mã giảm (scope theo họ, kênh DISCORD),
 *  kho và fail-closed đều ở lõi đó. Xong thì xếp
 *  PaymentNoticeJob để bot gửi hướng dẫn thanh toán vào
 *  ticket Mua hàng đang mở của khách (không có thì DM) kèm
 *  nút mở trang checkout — đúng mẫu đơn staff/admin tạo trên
 *  web. Khoá cầu nối là lớp xác thực; bot đã kiểm quyền staff
 *  ở phía Discord trước khi gọi. */
export async function prepareCreateCatalogOrder(body: Record<string, unknown>): Promise<CreateCatalogOrderResult> {
  const customerDiscordId = cleanStr(body.customerDiscordId, 25);
  const customerName = cleanStr(body.customerName, 100);
  const variantId = Math.floor(Number(body.variantId)) || 0;
  const quantity = Math.min(10, Math.max(1, Math.floor(Number(body.quantity)) || 1));
  const promoCode = cleanStr(body.promoCode, 40).toUpperCase();
  const idemKey = cleanStr(body.idemKey, 60);
  if (!/^\d{5,25}$/.test(customerDiscordId) || !customerName || variantId <= 0) {
    return { ok: false, reason: "bad_request" };
  }
  if (idemKey) {
    const existing = await prisma.premiumOrder.findFirst({
      where: { discordUserId: customerDiscordId, discordMeta: { contains: `"idem":"activity:${idemKey}"` } },
      select: { code: true, total: true },
    }).catch(() => null);
    if (existing) return { ok: true, code: String(existing.code), total: Number(existing.total) };
  }
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: variantId },
    select: { name: true, product: { select: { name: true, providerId: true, slug: true } } },
  }).catch(() => null);
  if (!variant || variant.product.providerId !== null || variant.product.slug === "boost-discord") {
    return { ok: false, reason: "rejected", message: "Gói không thuộc catalog hợp nhất." };
  }
  let order: { code: string; total: number };
  try {
    order = await createDiscordPendingOrder({
      discordId: customerDiscordId,
      discordName: customerName,
      variantId,
      qty: quantity,
      promoCode: promoCode || undefined,
      idemKey: idemKey || undefined,
      allowMissingCustom: true,
      viaBot: true,
    });
  } catch (e) {
    return { ok: false, reason: "rejected", message: e instanceof Error ? e.message : "Không tạo được đơn." };
  }
  await createPuniPaymentNoticeJob({
    kind: "PREMIUM",
    orderCode: String(order.code),
    customerDiscordId,
    payload: {
      productName: variant.product.name, variantName: variant.name || "",
      quantity, totalVnd: Number(order.total),
      checkoutUrl: `https://punistore.com/checkout/${order.code}`,
    },
  }).catch(() => false);
  return { ok: true, code: String(order.code), total: Number(order.total) };
}

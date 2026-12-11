"use server";
import { hashPassword, verifyPassword } from "@/lib/password";
import { parseVnd, vnd as vndFmt } from "@/lib/format";
import { writeAudit } from "@/lib/audit";
import { lockdownState, userCanBypassLockdown, lockdownMessage } from "@/lib/lockdown";
import { prisma } from "@/lib/db";
import { cleanAttachments } from "@/lib/attachments";
import { requireUser, currentIp } from "@/lib/auth";
import { createPremiumOrder } from "@/lib/orders";
import { notifyUser } from "@/lib/notify";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { applyBalance } from "@/lib/wallet";
import { getSettings } from "@/lib/settings";
import { moduleOn } from "@/lib/modules";
import { rateLimitExceeded } from "@/lib/rate-limit";
import { submitPremiumReview, PremiumReviewError } from "@/lib/premium-review";
import { passwordError } from "@/lib/security";
import { randomKey, genCode } from "@/lib/format";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";


function back(path: string, key: "msg" | "err", text: string): never {
  // path có thể đã chứa sẵn query (vd "/dashboard/ho-so?tab=api") — nối bằng &
  // để không thành "?tab=api?msg=…" khiến trang đích đọc sai tab và mất flash.
  redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(text)}`);
}

/** GĐ2: khoá khẩn cấp — chặn khách thường đặt đơn/nạp/mua, quản trị được miễn */
async function lockdownBlock(user: { id: number; role: string }, path: string) {
  const ld = await lockdownState();
  if (ld.on && !(await userCanBypassLockdown(user))) back(path, "err", lockdownMessage(ld.reason));
}

/** GĐ3: tài khoản rủi ro cao (>= ngưỡng hạn chế, chưa được duyệt lại) không tạo
 *  đơn/nạp mới được — lớp chặn ở action cho thông báo thân thiện, lớp chính ở lib/orders. */
async function riskBlock(user: { id: number }, path: string) {
  const { isRiskRestricted, RISK_RESTRICT_MESSAGE } = await import("@/lib/risk");
  if (await isRiskRestricted(user.id)) back(path, "err", RISK_RESTRICT_MESSAGE);
}

export async function buyPremiumAction(formData: FormData) {
  const user = await requireUser();
  if (rateLimitExceeded(`ordpre|${user.id}`, 60, 60000)) back("/dashboard/premium", "err", "Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  if ((await getSettings()).module_premium === "0") back("/premium", "err", "Mảng Premium đang tạm ngưng");
  await lockdownBlock(user, "/dashboard/premium");
  await riskBlock(user, "/dashboard/premium");
  const variantId = parseInt(String(formData.get("variantId") || "0"));
  const quantity = parseInt(String(formData.get("quantity") || "1"));
  const buyerInfo = String(formData.get("buyerInfo") || "") || undefined;
  /* TRƯỜNG TUỲ CHỈNH của gói: form mua trang chi tiết Premium
   * web gửi kèm hidden field customDataJson ({label: value}).
   * Field CÓ MẶT (kể cả rỗng/hỏng) = đường web có thu trường ->
   * truyền xuống createPremiumOrder để validate trường bắt
   * buộc ở engine; field VẮNG MẶT (bề mặt cũ không render ô
   * trường) = không truyền, engine bỏ qua như kênh không thu. */
  const customRaw = formData.get("customDataJson");
  let customData: Record<string, string> | undefined;
  if (customRaw !== null) {
    customData = {};
    try {
      const parsed = JSON.parse(String(customRaw || "{}"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof v === "string") customData[k] = v;
        }
      }
    } catch { /* JSON hỏng -> giữ {} để lớp validate ở engine báo thiếu trường rõ ràng */ }
  }
  const slug = String(formData.get("slug") || "");
  try {
    const fresh = (await prisma.user.findUnique({ where: { id: user.id } }))!;
    const order = await createPremiumOrder({ user: fresh, variantId, quantity, buyerInfo, customData, promoCode: String(formData.get("promoCode") || "") || undefined });
    back(
      "/dashboard/don-premium",
      "msg",
      order.status === "DELIVERED"
        ? `Mua ${order.code} thành công — tài khoản đã giao ngay trong chi tiết đơn.`
        : `Đặt ${order.code} thành công — admin sẽ giao trong thời gian sớm nhất.`
    );
  } catch (e: any) {
    if (String((e as any)?.digest || "").startsWith("NEXT_REDIRECT")) throw e; // back()/done() ném redirect — không được nuốt thành thông báo lỗi
    const rt = String(formData.get("returnTo") || "");
    const errTarget = rt.startsWith("/dashboard/premium/") || rt.startsWith("/premium/") ? rt : slug ? `/premium/${slug}` : "/premium";
    back(errTarget, "err", String(e?.message || "Mua thất bại"));
  }
}

export async function createTicketAction(formData: FormData) {
  const user = await requireUser();
  if (rateLimitExceeded(`ticket|${user.id}`, 30, 3600000)) back("/dashboard/ticket", "err", "Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  if (!(await moduleOn("tickets"))) back("/dashboard/ticket", "err", "Tính năng hỗ trợ / ticket đang tắt");
  const subject = String(formData.get("subject") || "").trim();
  const category = String(formData.get("category") || "other");
  const body = String(formData.get("body") || "").trim();
  if (!subject || !body) back("/dashboard/ticket", "err", "Nhập đủ tiêu đề và nội dung");
  const attachments = cleanAttachments(formData.get("attachments"));
  const t = await prisma.ticket.create({
    data: { userId: user.id, subject, category, messages: { create: { body, attachments } } },
  });
  void (async () => {
    const { alertMother } = await import("@/lib/alerts");
    await alertMother("ticket", `Ticket mới #${t.id}`, `${user.username}: ${subject}`);
  })();
  redirect(`/dashboard/ticket/${t.id}`);
}

export async function replyTicketAction(formData: FormData) {
  const user = await requireUser();
  if (!(await moduleOn("tickets"))) back("/dashboard/ticket", "err", "Tính năng hỗ trợ / ticket đang tắt");
  const ticketId = parseInt(String(formData.get("ticketId") || "0"));
  const body = String(formData.get("body") || "").trim();
  const t = await prisma.ticket.findFirst({ where: { id: ticketId, userId: user.id } });
  if (!t || !body) redirect("/dashboard/ticket");
  await prisma.ticketMessage.create({ data: { ticketId, body, attachments: cleanAttachments(formData.get("attachments")) } });
  await prisma.ticket.update({ where: { id: ticketId }, data: { status: "OPEN" } });
  revalidatePath(`/dashboard/ticket/${ticketId}`);
  back(`/dashboard/ticket/${ticketId}`, "msg", "Đã gửi trả lời");
}

export async function regenApiKeyAction() {
  const user = await requireUser();
  if (!(await moduleOn("api"))) back("/dashboard/ho-so", "err", "Tính năng API đang tắt");
  if (rateLimitExceeded(`regenkey|${user.id}`, 5, 3600000)) back("/dashboard/ho-so", "err", "Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  await prisma.user.update({ where: { id: user.id }, data: { apiKey: randomKey(32) } });
  await writeAudit({ actorId: user.id, actorName: user.username, role: user.role, action: "apikey.regen", targetType: "user", targetId: user.id, detail: "Tạo mới API key (key cũ vô hiệu)", ip: await currentIp() });
  back("/dashboard/api", "msg", "Đã tạo API key mới. Key cũ đã bị vô hiệu ngay lập tức.");
}

/** Link "Kết nối với AI" (MCP) — token RIÊNG mcp_…, không dùng chung API
 *  key: khách tạo/tạo lại/thu hồi ở thẻ Kết nối với AI (Hồ sơ → tab Kết nối
 *  API). Token nằm trong đường dẫn /api/mcp/<token>; route MCP tra user
 *  theo token này và ghi mcpLastUsedAt. */
function newMcpToken() {
  return `mcp_${randomKey(60)}`;
}

export async function createMcpLinkAction() {
  const user = await requireUser();
  if (!(await moduleOn("api"))) back("/dashboard/ho-so", "err", "Tính năng API đang tắt");
  if (rateLimitExceeded(`mcplink|${user.id}`, 10, 3600000)) back("/dashboard/ho-so", "err", "Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  if (user.mcpToken) back("/dashboard/ho-so", "err", "Bạn đã có link kết nối AI — hãy tạo lại hoặc thu hồi link cũ trước");
  await prisma.user.update({ where: { id: user.id }, data: { mcpToken: newMcpToken(), mcpLastUsedAt: null } });
  await writeAudit({ actorId: user.id, actorName: user.username, role: user.role, action: "mcp.link_create", targetType: "user", targetId: user.id, detail: "Tạo link kết nối AI (MCP)", ip: await currentIp() });
  back("/dashboard/ho-so", "msg", "Đã tạo link kết nối AI — dán link vào ứng dụng AI của bạn để kết nối");
}

export async function regenMcpLinkAction() {
  const user = await requireUser();
  if (!(await moduleOn("api"))) back("/dashboard/ho-so", "err", "Tính năng API đang tắt");
  if (rateLimitExceeded(`mcplink|${user.id}`, 10, 3600000)) back("/dashboard/ho-so", "err", "Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  await prisma.user.update({ where: { id: user.id }, data: { mcpToken: newMcpToken(), mcpLastUsedAt: null } });
  await writeAudit({ actorId: user.id, actorName: user.username, role: user.role, action: "mcp.link_regen", targetType: "user", targetId: user.id, detail: "Tạo lại link kết nối AI (link cũ vô hiệu ngay)", ip: await currentIp() });
  back("/dashboard/ho-so", "msg", "Đã tạo link kết nối AI mới — link cũ ngừng hoạt động ngay lập tức");
}

export async function revokeMcpLinkAction() {
  const user = await requireUser();
  if (!(await moduleOn("api"))) back("/dashboard/ho-so", "err", "Tính năng API đang tắt");
  if (rateLimitExceeded(`mcplink|${user.id}`, 10, 3600000)) back("/dashboard/ho-so", "err", "Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  await prisma.user.update({ where: { id: user.id }, data: { mcpToken: null, mcpLastUsedAt: null } });
  await writeAudit({ actorId: user.id, actorName: user.username, role: user.role, action: "mcp.link_revoke", targetType: "user", targetId: user.id, detail: "Thu hồi link kết nối AI", ip: await currentIp() });
  back("/dashboard/ho-so", "msg", "Đã thu hồi link kết nối AI — các ứng dụng AI không còn truy cập được tài khoản");
}

/** GĐ3: whitelist IP cho API key — chỉ các IP/CIDR trong danh sách mới gọi được
 *  /api/v2 bằng key của tài khoản này; để trống = không giới hạn. */
export async function saveApiKeyIpsAction(formData: FormData) {
  const user = await requireUser();
  if (!(await moduleOn("api"))) back("/dashboard/ho-so?tab=api", "err", "Tính năng API đang tắt");
  const { parseIpList, ipMatchesRule } = await import("@/lib/ip-match");
  const enabled = formData.get("apiKeyIpsEnabled") === "1";
  const raw = String(formData.get("apiKeyIps") || "").slice(0, 2000);
  const rules = parseIpList(raw);
  if (rules.length > 50) back("/dashboard/ho-so?tab=api", "err", "Tối đa 50 dòng IP/CIDR");
  for (const r of rules) {
    // Kiểm tra cú pháp bằng chính matcher: địa chỉ nền phải tự khớp luật của nó
    if (!ipMatchesRule(r.split("/")[0], r)) {
      back("/dashboard/ho-so?tab=api", "err", `Dòng IP/CIDR không hợp lệ: ${r}`);
    }
  }
  if (enabled && rules.length === 0) back("/dashboard/ho-so?tab=api", "err", "Đã bật giới hạn theo IP thì phải nhập ít nhất một IP");
  const value = rules.join("\n");
  await prisma.user.update({ where: { id: user.id }, data: { apiKeyIps: value || null, apiKeyIpsEnabled: enabled } });
  await writeAudit({
    actorId: user.id, actorName: user.username, role: user.role,
    scope: "mother", panelId: null,
    action: "apikey.ip_whitelist", targetType: "user", targetId: user.id,
    detail: enabled ? `Bật whitelist IP cho API key: ${rules.length} dòng` : "Tắt whitelist IP cho API key (gọi được từ mọi IP)",
    ip: await currentIp(),
  });
  back("/dashboard/ho-so?tab=api", "msg", enabled ? "Đã bật giới hạn theo IP cho API key" : "Đã tắt giới hạn theo IP — API key gọi được từ mọi IP");
}

export async function updateProfileAction(formData: FormData) {
  const user = await requireUser();
  const webhookUrl = String(formData.get("webhookUrl") || "").trim();
  if (webhookUrl && !/^https?:\/\/.+/i.test(webhookUrl)) back("/dashboard/ho-so", "err", "Webhook URL phải bắt đầu bằng http:// hoặc https://");
  const newEmail = String(formData.get("email") || "").trim().toLowerCase();
  const data: Record<string, unknown> = {
    fullName: String(formData.get("fullName") || "").trim() || null,
    phone: String(formData.get("phone") || "").trim() || null,
    webhookUrl: webhookUrl || null,
  };
  let emailChanged = false;
  if (newEmail && newEmail !== user.email) {
    if (!/^\S+@\S+\.\S+$/.test(newEmail)) back("/dashboard/ho-so", "err", "Email không hợp lệ");
    const dup = await prisma.user.findFirst({ where: { email: newEmail, id: { not: user.id } } });
    if (dup) back("/dashboard/ho-so", "err", "Email này đã được tài khoản khác sử dụng");
    data.email = newEmail;
    data.emailVerified = false; // đổi email = phải xác thực lại
    emailChanged = true;
  }
  await prisma.user.update({ where: { id: user.id }, data });
  if (emailChanged) {
    const { issueEmailVerification } = await import("@/lib/email-verify");
    await issueEmailVerification({ id: user.id, email: newEmail, username: user.username });
    back("/dashboard/ho-so", "msg", "Đã đổi email — hãy mở hộp thư để xác thực email mới");
  }
  back("/dashboard/ho-so", "msg", "Đã cập nhật hồ sơ");
}

/** Gửi lại email xác thực cho chính khách. */
export async function resendEmailVerificationAction() {
  const user = await requireUser();
  if (user.emailVerified) back("/dashboard/ho-so", "msg", "Email của bạn đã được xác thực");
  if (rateLimitExceeded(`verify-mail|${user.id}`, 5, 3600000)) back("/dashboard/ho-so", "err", "Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  const { issueEmailVerification } = await import("@/lib/email-verify");
  await issueEmailVerification({ id: user.id, email: user.email, username: user.username });
  back("/dashboard/ho-so", "msg", "Đã tạo liên kết xác thực — nếu đã cấu hình SMTP, email sẽ được gửi tới hộp thư của bạn");
}

/** Lưu tuỳ chỉnh loại thông báo (chuông trên web) + công tắc nhận EMAIL
 *  thông báo hệ thống (đợt 119 — User.emailNotify; chỉ chặn mail announcement,
 *  mail giao dịch + cảnh báo đăng nhập vẫn luôn gửi). */
export async function saveNotifyPrefsAction(formData: FormData) {
  const user = await requireUser();
  const keys = ["order", "deposit", "refund", "promo", "system", "ticket"];
  const prefs: Record<string, boolean> = {};
  for (const k of keys) prefs[k] = formData.get(`np_${k}`) === "1";
  await prisma.user.update({
    where: { id: user.id },
    data: { notifyPrefs: JSON.stringify(prefs), emailNotify: formData.get("np_email") === "1" },
  });
  back("/dashboard/thong-bao", "msg", "Đã lưu tuỳ chỉnh thông báo");
}

/** Khách chấm sao hỗ trợ cho ticket ĐÃ ĐÓNG. */
export async function rateTicketAction(formData: FormData) {
  const user = await requireUser();
  if (!(await moduleOn("tickets"))) back("/dashboard/ticket", "err", "Tính năng hỗ trợ / ticket đang tắt");
  const ticketId = parseInt(String(formData.get("ticketId") || "0"));
  const rating = Math.min(5, Math.max(1, parseInt(String(formData.get("rating") || "0")) || 0));
  const note = String(formData.get("ratingNote") || "").trim().slice(0, 255);
  const t = await prisma.ticket.findFirst({ where: { id: ticketId, userId: user.id } });
  if (!t) redirect("/dashboard/ticket");
  if (t.status !== "CLOSED") back(`/dashboard/ticket/${ticketId}`, "err", "Chỉ chấm điểm được khi ticket đã đóng");
  if (!rating) back(`/dashboard/ticket/${ticketId}`, "err", "Hãy chọn số sao");
  await prisma.ticket.update({ where: { id: ticketId }, data: { rating, ratingNote: note || null } });
  back(`/dashboard/ticket/${ticketId}`, "msg", "Cảm ơn bạn đã đánh giá hỗ trợ");
}

/** Khách xác nhận điều khoản sử dụng (Cài đặt → Thông báo) — ghi phiên bản đã xác nhận. */
export async function acceptTermsAction() {
  const user = await requireUser();
  const s = await getSettings();
  await prisma.user.update({ where: { id: user.id }, data: { termsAcceptedVersion: parseInt(s.terms_version || "1") || 1 } });
  redirect("/");
}

export async function changePasswordAction(formData: FormData) {
  const user = await requireUser();
  if (rateLimitExceeded(`pwchange|${user.id}`, 5, 3600000)) back("/dashboard/ho-so", "err", "Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  const old = String(formData.get("oldPassword") || "");
  const next = String(formData.get("newPassword") || "");
  const confirmPw = String(formData.get("newPassword2") || "");
  if (confirmPw && confirmPw !== next) back("/dashboard/ho-so", "err", "Mật khẩu mới nhập lại không khớp");
  const pwErr = passwordError(next, await getSettings());
  if (pwErr) back("/dashboard/ho-so", "err", pwErr);
  const fresh = (await prisma.user.findUnique({ where: { id: user.id } }))!;
  if (!(await verifyPassword(fresh.passwordHash, old))) back("/dashboard/ho-so", "err", "Mật khẩu hiện tại không đúng");
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(next), sessionVersion: { increment: 1 } } });
    // GĐ2: đổi mật khẩu -> thu hồi mọi dòng phiên đã ghi (JWT cũ cũng chết theo sessionVersion)
    await tx.userSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
  });
  back("/dashboard/ho-so", "msg", "Đã đổi mật khẩu");
}

export async function warrantyAction(formData: FormData) {
  const user = await requireUser();
  const orderId = parseInt(String(formData.get("orderId") || "0"));
  const note = String(formData.get("note") || "").trim();
  const o = await prisma.premiumOrder.findFirst({ where: { id: orderId, userId: user.id } });
  if (!o) redirect("/dashboard/don-premium");
  // Chỉ đơn đã giao/hoàn thành mới vào bảo hành được — đơn đã hoàn tiền hoặc đã
  // huỷ mà "hồi sinh" qua bảo hành sẽ được giao lại hàng trong khi tiền đã về ví.
  if (o.status !== "DELIVERED" && o.status !== "COMPLETED") back("/dashboard/don-premium", "err", "Chỉ đơn đã giao mới yêu cầu bảo hành được");
  await prisma.premiumOrder.update({
    where: { id: orderId },
    data: { status: "WARRANTY", adminNote: `${o.adminNote ? o.adminNote + "\n" : ""}[Bảo hành] ${note || "Khách yêu cầu bảo hành"} (${new Date().toLocaleString("vi-VN")})` },
  });
  back("/dashboard/don-premium", "msg", `Đã gửi yêu cầu bảo hành cho đơn ${o.code}`);
}

/** Nạp USDT qua Boltcoin: khách nhập số tiền VNĐ + chọn mạng — hệ thống tạo
 *  đơn phía Boltcoin (externalOrderId = DEP<id>), khách trả USDT trên trang
 *  thanh toán của cổng hoặc chuyển tay đúng địa chỉ/số lượng; tiền cộng tự động
 *  khi Boltcoin báo CONFIRMED (webhook hoặc cron đối soát). */
export async function createBoltcoinDepositAction(formData: FormData) {
  const user = await requireUser();
  if (rateLimitExceeded(`dep|${user.id}`, 10, 3600000)) back("/dashboard/nap-tien", "err", "Thao tác quá nhanh, vui lòng thử lại sau ít phút");
  await lockdownBlock(user, "/dashboard/nap-tien");
  await riskBlock(user, "/dashboard/nap-tien");
  const settings = await getSettings();
  const { getBoltcoinConfig, BoltcoinCreateOrder, BoltcoinEnabledNetworks } = await import("@/lib/boltcoin");
  const cfg = await getBoltcoinConfig();
  if (!cfg.enabled) back("/dashboard/nap-tien", "err", "Phương thức nạp USDT hiện không khả dụng");
  const amountVnd = parseVnd(formData.get("vnd"));
  const enabledNetworks = BoltcoinEnabledNetworks(settings);
  const networkRaw = String(formData.get("network") || cfg.defaultNetwork).toUpperCase();
  const network = enabledNetworks.includes(networkRaw) ? networkRaw : (enabledNetworks.includes(cfg.defaultNetwork) ? cfg.defaultNetwork : enabledNetworks[0]);
  // GĐ3: khách nhập VNĐ (tiền lõi); cổng Boltcoin tính bằng USDT nên quy
  // đổi TẠI CỔNG bằng tỉ giá USDT trung tâm, khoá tỉ giá THẬT vào
  // rateVndPerUsd để lúc đối soát cộng đúng số VNĐ (lib/boltcoin.ts).
  // usdCents ở đây = số USDT phải trả x100 (dấu vết cổng quốc tế).
  const { usdtDepositRate } = await import("@/lib/rates");
  const usdtRate = usdtDepositRate(settings).rate;
  if (!(usdtRate > 0)) back("/dashboard/nap-tien", "err", "Chưa cấu hình tỉ giá USDT, vui lòng thử lại sau");
  const usd = amountVnd / usdtRate;
  const minUsdt = parseFloat(settings.usdt_min || "") || 5;
  const minVnd = parseInt(settings.deposit_min || "") || 0;
  if (amountVnd < minVnd) back("/dashboard/nap-tien", "err", `Số tiền nạp tối thiểu là ${vndFmt(minVnd)}`);
  if (!usd || usd < Math.max(minUsdt, 0.01)) back("/dashboard/nap-tien", "err", `Số USDT tối thiểu mỗi lần nạp là ${Math.max(minUsdt, 0.01)} USDT`);
  const dep = await prisma.deposit.create({
    data: {
      code: "TMP", userId: user.id, method: "USDT", amount: amountVnd, bonus: 0, status: "PENDING", auto: true,
      content: network, usdCents: Math.round(usd * 100),
      providerData: JSON.stringify({ rateVndPerUsd: usdtRate, network, currency: "USDT", boltcoinStatus: "CREATING" }),
    },
  });
  const code = genCode("NAP", dep.id);
  const externalOrderId = code; // externalOrderId phía Boltcoin = mã nạp của mình
  await prisma.deposit.update({ where: { id: dep.id }, data: { code, externalId: `Boltcoin:${externalOrderId}` } });
  try {
    const order = await BoltcoinCreateOrder(cfg, { externalOrderId, amountUsd: usd, network });
    await prisma.deposit.update({
      where: { id: dep.id },
      data: {
        providerRef: order.orderId || null,
        providerData: JSON.stringify({
          rateVndPerUsd: usdtRate, network, currency: "USDT", externalOrderId,
          checkoutUrl: order.checkoutUrl || order.paymentUrl || null,
          paymentAddress: order.paymentAddress || null,
          cryptoAmount: order.cryptoAmount != null ? String(order.cryptoAmount) : null,
          expiresAt: order.expiresAt || null,
          boltcoinStatus: order.status || "PENDING",
        }),
      },
    });
  } catch (e: any) {
    const { failDeposit } = await import("@/lib/wallet");
    await failDeposit(dep.id, `Boltcoin tạo đơn thất bại: ${String(e?.message || e).slice(0, 160)}`);
    back("/dashboard/nap-tien", "err", "Hệ thống nạp USDT đang bận, vui lòng thử lại sau ít phút");
  }
  back("/dashboard/nap-tien", "msg", `Đã tạo phiên nạp ${code} — chuyển USDT theo hướng dẫn bên dưới, tiền cộng tự động khi xác nhận xong`);
}

/** Trần link mỗi lần đặt theo cấu hình chung. */

/** Đánh giá sản phẩm Premium — CHỈ khách đã mua (đơn không huỷ/hoàn tiền) mới
 *  được gửi; mỗi khách 1 đánh giá cho mỗi sản phẩm, gửi lại là sửa. */
export async function submitPremiumReviewAction(formData: FormData) {
  const user = await requireUser();
  const slug = String(formData.get("slug") || "");
  const returnToRaw = String(formData.get("returnTo") || "");
  // Các trang bán hàng dùng chung hệ đánh giá này: chi tiết Premium + các
  // trang đặt của khu Telegram/Steam (khối đánh giá gắn ở đó quay về đúng
  // trang). Ngoài danh sách này thì rơi về trang chi tiết Premium như cũ.
  const returnTo = returnToRaw.startsWith("/dashboard/premium/") || returnToRaw.startsWith("/premium/")
    || returnToRaw === "/dashboard/telegram" || returnToRaw === "/dashboard/steam/top-up" || returnToRaw === "/dashboard/steam/gift-games"
    || returnToRaw.startsWith("/dashboard/manual-services/") || returnToRaw.startsWith("/dashboard/game-key/")
    || returnToRaw.startsWith("/dashboard/gift-card/") || returnToRaw.startsWith("/dashboard/top-up/")
    ? returnToRaw : `/dashboard/premium/${slug}`;
  const go = (key: "msg" | "err", text: string): never => {
    back(returnTo, key, text);
  };
  /* Luật kiểm + ghi đánh giá nằm ở lib/premium-review (MỘT
   * bản duy nhất — form đánh giá CÔNG KHAI ở trang chi tiết
   * nộp qua API /api/pub/premium-review cũng gọi đúng lib
   * này, không còn 2 bản luật lệch nhau). */
  try {
    await submitPremiumReview(user.id, {
      slug,
      rating: formData.get("rating"),
      content: formData.get("content"),
      imageUrl: formData.get("imageUrl"),
    });
  } catch (e) {
    go("err", e instanceof PremiumReviewError ? e.message : "Không gửi được đánh giá, vui lòng thử lại");
  }
  revalidatePath(returnTo);
  go("msg", "Cảm ơn bạn đã đánh giá sản phẩm");
}

/** Đánh dấu "Hữu ích" cho một đánh giá Premium — mỗi tài khoản 1 lần, bấm lại là bỏ. */
export async function toggleReviewHelpfulAction(reviewId: number) {
  const user = await requireUser();
  if (rateLimitExceeded(`helpful|${user.id}`, 120, 3600000)) return;
  const existing = await prisma.premiumReviewHelpful.findUnique({
    where: { reviewId_userId: { reviewId, userId: user.id } },
    select: { id: true },
  });
  if (existing) await prisma.premiumReviewHelpful.delete({ where: { id: existing.id } });
  else await prisma.premiumReviewHelpful.create({ data: { reviewId, userId: user.id } });
}

import "./test-bootstrap";
/**
 * Test đăng nhập MẠNG XÃ HỘI qua OAuth (lệnh Tín 2026-11-20 — thay
 * test-discord-login cũ của hình thức gõ mã trong bot Discord):
 * cấu hình/gating, URL ủy quyền, resolveSocialUser (tạo mới / khớp
 * ID / khớp tài khoản bóng Discord / khớp email đã xác thực / chặn
 * email chưa xác thực trùng / chặn tài khoản khoá / thiếu email) +
 * giữ các test VOUCH của bot Discord (ánh xạ tài khoản vẫn dùng).
 * Chạy: npx tsx scripts/test-social-login.ts
 */
import { prisma } from "../src/lib/db";
import { getSettings, setSetting } from "../src/lib/settings";
import { createDiscordOrder, createDiscordVouch } from "../src/lib/discord-shop";
import { getOrCreateShadowUser } from "../src/lib/discord-login";
import { socialConfig, socialAuthorizeUrl, socialRedirectUri, resolveSocialUser } from "../src/lib/social-login";

let pass = 0, fail = 0;
function ok(cond: boolean, label: string) { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } }

const DC_NEW = "777000111222333444"; // Discord chưa từng có tài khoản
const DC_SHOP = "777000555666777888"; // đã mua qua Discord (có tài khoản bóng + đơn)
const GG_ID = "gg-777000999888777";
const FB_ID = "777000444555666";

async function main() {
  const s0 = await getSettings();
  const snap: Record<string, string> = {};
  for (const k of ["direct_sepay_enabled", "sepay_enabled", "sepay_secret", "sepay_usd_vnd_rate",
    "discord_pay_enabled", "discord_pay_secret", "discord_pay_usd_vnd_rate", "discord_pay_bank_name", "discord_pay_bank_account", "discord_pay_bank_holder"]) snap[k] = String((s0 as any)[k] ?? "");
  await setSetting("direct_sepay_enabled", "1"); await setSetting("sepay_enabled", "1");
  await setSetting("sepay_secret", "test-secret"); await setSetting("sepay_usd_vnd_rate", "25000");
  await setSetting("discord_pay_enabled", "1"); await setSetting("discord_pay_secret", "test-secret");
  await setSetting("discord_pay_usd_vnd_rate", "25000");
  await setSetting("discord_pay_bank_name", "TestBank"); await setSetting("discord_pay_bank_account", "0123456789"); await setSetting("discord_pay_bank_holder", "TEST HOLDER");
  await prisma.bankAccount.findFirst({ where: { active: true } })
    ?? await prisma.bankAccount.create({ data: { bankName: "TestBank", accountNumber: "0123456789", holder: "TEST", active: true } as any });

  const createdOrderIds: number[] = [];
  const extraUserIds: number[] = [];
  try {
    /* ---------- CẤU HÌNH + URL ---------- */
    const off = socialConfig({ social_google_enabled: "1", social_google_client_id: "abc", social_google_client_secret: "" }, "google");
    ok(!off.configured, "S1 thiếu Client Secret -> chưa cấu hình (nút không hiện)");
    const on = socialConfig({ social_google_enabled: "1", social_google_client_id: "abc", social_google_client_secret: "xyz" }, "google");
    ok(on.configured, "S1b đủ bật + ID + Secret -> configured");
    const url = socialAuthorizeUrl("google", on, socialRedirectUri("https://bntshop.com/", "google"), "STATE123");
    ok(url.startsWith("https://accounts.google.com/o/oauth2/v2/auth?") && url.includes("client_id=abc") && url.includes("state=STATE123") && url.includes(encodeURIComponent("https://bntshop.com/api/auth/social/google/callback")), "S2 URL ủy quyền Google đúng (redirect không thừa dấu /)");
    const fUrl = socialAuthorizeUrl("facebook", on, "https://bntshop.com/api/auth/social/facebook/callback", "S");
    ok(fUrl.startsWith("https://www.facebook.com/v19.0/dialog/oauth?"), "S2b URL ủy quyền Facebook đúng host");

    /* ---------- ĐƠN DISCORD (cho mục vouch bên dưới) ---------- */
    const variant = await prisma.premiumVariant.findFirst({ where: { active: true, product: { fulfillment: "MANUAL", active: true } } });
    const ob = await createDiscordOrder({ discordId: DC_SHOP, discordName: "khachmua", variantId: variant!.id, qty: 1, method: "SEPAY" });
    createdOrderIds.push(ob.order.id);

    /* ---------- RESOLVE: GOOGLE / FACEBOOK ---------- */
    const webUser = await prisma.user.findUnique({ where: { email: "gg777@example.com" } })
      ?? await prisma.user.create({ data: { username: "ggweb777", email: "gg777@example.com", passwordHash: "x", apiKey: "kgg777", depositCode: "GG777A", refCode: "GG777REF" } as any });
    extraUserIds.push(webUser.id);
    const g1 = await resolveSocialUser("google", { providerUserId: GG_ID, email: "gg777@example.com", emailVerified: true, name: "GG User" });
    ok(!g1.created && g1.user.id === webUser.id && g1.user.googleId === GG_ID, "S6 Google email đã xác thực trùng -> vào tài khoản web + gắn googleId");
    let conflict = false;
    try {
      await resolveSocialUser("facebook", { providerUserId: FB_ID, email: "gg777@example.com", emailVerified: false, name: "FB User" });
    } catch (e: any) { conflict = e?.message === "email_conflict"; }
    ok(conflict, "S7 email trùng nhưng chưa xác thực -> chặn email_conflict (không chiếm tài khoản)");
    const f1 = await resolveSocialUser("facebook", { providerUserId: FB_ID, email: "fb777@example.com", emailVerified: true, name: "FB User" });
    ok(f1.created && f1.user.facebookId === FB_ID && f1.user.username.startsWith("fb_"), "S8 Facebook mới -> tạo tài khoản fb_ + gắn facebookId");
    extraUserIds.push(f1.user.id);

    let noEmail = false;
    try {
      await resolveSocialUser("google", { providerUserId: "gg-noemail", email: null, emailVerified: false, name: "No Mail" });
    } catch (e: any) { noEmail = e?.message === "no_email"; }
    ok(noEmail, "S9 hồ sơ không có email -> chặn no_email");

    /* ---------- BANNED ---------- */
    await prisma.user.update({ where: { id: webUser.id }, data: { status: "BANNED" } });
    let banned = false;
    try {
      await resolveSocialUser("google", { providerUserId: GG_ID, email: "gg777@example.com", emailVerified: true, name: "GG User" });
    } catch (e: any) { banned = e?.message === "banned"; }
    ok(banned, "S10 tài khoản bị khoá -> chặn banned");
    await prisma.user.update({ where: { id: webUser.id }, data: { status: "ACTIVE" } });

    /* ---------- VOUCH (ánh xạ tài khoản của bot vẫn nguyên) ---------- */
    const vWrong = await createDiscordVouch({ discordId: DC_NEW, orderCode: ob.order.code, rating: 5 });
    ok(!vWrong.ok, "V1 vouch đơn của người khác -> chặn");
    const vEarly = await createDiscordVouch({ discordId: DC_SHOP, orderCode: ob.order.code, rating: 5 });
    ok(!vEarly.ok, "V2 đơn chưa giao -> không được vouch");
    await prisma.premiumOrder.update({ where: { id: ob.order.id }, data: { status: "DELIVERED", deliveryData: "ND giao test" } });
    const vOk = await createDiscordVouch({ discordId: DC_SHOP, orderCode: ob.order.code, rating: 5, comment: "Giao nhanh, uy tín" });
    ok(vOk.ok, "V3 đơn đã giao -> vouch thành công");
    const review = await prisma.premiumReview.findFirst({ where: { userId: ob.order.userId } });
    ok(!!review && review.rating === 5 && review.content.includes("uy tín"), "V3b review nằm trong PremiumReview của web");
    const vDup = await createDiscordVouch({ discordId: DC_SHOP, orderCode: ob.order.code, rating: 4 });
    ok(!vDup.ok, "V4 vouch trùng sản phẩm -> chặn như luật web");
    void getOrCreateShadowUser;
  } finally {
    const shadows = await prisma.user.findMany({ where: { username: { in: [`dc_${DC_NEW}`, `dc_${DC_SHOP}`] } }, select: { id: true } });
    const ids = [...new Set([...shadows.map((u) => u.id), ...extraUserIds])];
    await prisma.premiumReview.deleteMany({ where: { userId: { in: ids } } }).catch(() => {});
    if (createdOrderIds.length) {
      const orders = await prisma.premiumOrder.findMany({ where: { id: { in: createdOrderIds } }, select: { purchasePaymentId: true } });
      await prisma.premiumOrder.deleteMany({ where: { id: { in: createdOrderIds } } });
      const ppIds = orders.map((o) => o.purchasePaymentId).filter((x): x is number => !!x);
      if (ppIds.length) await prisma.purchasePayment.deleteMany({ where: { id: { in: ppIds } } });
    }
    for (const id of ids) {
      await prisma.transaction.deleteMany({ where: { userId: id } }).catch(() => {});
      await prisma.userSession.deleteMany({ where: { userId: id } }).catch(() => {});
      await prisma.user.delete({ where: { id } }).catch(() => {});
    }
    for (const [k, v] of Object.entries(snap)) await setSetting(k, v);
  }
  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  if (fail > 0) process.exit(1);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });

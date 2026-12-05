/**
 * Webhook SubSavr — KHÁC Arcadezy: tài liệu SubSavr (subsavr.store/
 * reseller-api-docs) KHÔNG có endpoint API để đăng ký webhook; endpoint
 * + khoá ký được tạo ở trang Manage Reseller của SubSavr khi admin lưu
 * URL webhook. Script này chỉ làm phần máy làm được:
 *   1) kiểm Provider SUBSAVR đã có API key chưa (chưa có -> dừng, báo rõ);
 *   2) in URL webhook cần dán vào Manage Reseller;
 *   3) nếu biến môi trường SUBSAVR_WEBHOOK_SECRET được truyền vào (khoá
 *      ký SubSavr hiện MỘT LẦN ở Manage Reseller sau khi lưu endpoint)
 *      thì lưu vào settings subsavr_webhook_secret qua setSetting —
 *      secret-box tự mã hoá, KHÔNG in khoá ra màn hình.
 * Chạy TRÊN production SAU khi Tín đã dán API key (Phase B2 chưa chạy):
 *   cd /opt/smmv2 && sudo -u smmv2 npx tsx scripts/register-subsavr-webhook.ts
 *   SUBSAVR_WEBHOOK_SECRET=<khoá ký> npx tsx scripts/register-subsavr-webhook.ts
 */
import { prisma } from "../src/lib/db";
import { getSettings, setSetting } from "../src/lib/settings";
import { getSubsavrProvider, subsavrConfigured } from "../src/lib/subsavr";

async function main() {
  const s = await getSettings();
  const site = (s.site_url || "https://bntshop.com").replace(/\/+$/, "");
  const webhookUrl = `${site}/api/webhooks/subsavr`;
  const provider = await getSubsavrProvider();
  if (!subsavrConfigured(provider)) {
    console.error("Chưa cấu hình SubSavr: chưa có Provider SUBSAVR hoặc chưa có API key — dán key ở Mini App → Cấu hình → SubSavr trước.");
    process.exit(1);
  }
  console.log(`Webhook URL cần lưu ở SubSavr → Manage Reseller: ${webhookUrl}`);
  const secret = String(process.env.SUBSAVR_WEBHOOK_SECRET || "").trim();
  if (secret) {
    await setSetting("subsavr_webhook_secret", secret);
    console.log("Đã lưu khoá ký webhook vào settings (mã hoá secret-box).");
  } else {
    console.log("Chưa truyền SUBSAVR_WEBHOOK_SECRET — sau khi lưu endpoint ở Manage Reseller, chạy lại script với biến này để lưu khoá ký.");
  }
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });

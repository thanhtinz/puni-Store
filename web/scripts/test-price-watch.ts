import "./test-bootstrap";
/**
 * Kiểm chứng CHUÔNG BÁO GIÁ + MAIL TỰ ĐỘNG khi giá thay đổi
 * (Tín lệnh 2026-12-03 18:08 + 18:09):
 *  - Khách bật chuông/tim cho 1 sản phẩm (bảng PriceWatch /
 *    ProductFavorite ở DB puni_store — ở môi trường test trỏ
 *    vào chính DB test như các suite puni khác).
 *  - Giá THẬT SỰ đổi (firePriceChanged) -> đúng 1 thông báo
 *    (UserPriceAlert) + đúng 1 email qua hạ tầng sendCustomerMail
 *    (transport SMTP được stub tại chỗ để bắt thư thật; MailLog
 *    ghi SENT; thư chứa tên sản phẩm + giá cũ -> giá mới + link).
 *  - Gọi lại CÙNG batchId (sync chạy lại / gọi trùng) -> KHÔNG
 *    thêm thông báo, KHÔNG gửi thêm email (chống trùng ở DB).
 *  - Batch mới -> thêm đúng 1 thông báo + 1 email nữa.
 *  - Giá không đổi -> im lặng hoàn toàn.
 *  - Khách Discord thuần (không có User web + email liên kết)
 *    -> vẫn có thông báo, mailStatus = SKIPPED kèm lý do.
 *
 * Chạy qua runner chính thức: bash scripts/run-ci-tests.sh
 */
process.env.PUNI_STORE_DATABASE_URL = process.env.DATABASE_URL;

let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => {
  if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); }
  else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); }
};

const sentMails: { to: string; bcc: string[]; subject: string; html: string; text?: string }[] = [];

async function main() {
  /* Stub transport SMTP như test-customer-mail: bắt thư thật
   * mà sendCustomerMail gửi qua nodemailer. */
  const stubTransport = () => ({
    sendMail: async (opts: any) => {
      sentMails.push({ to: String(opts.to || ""), bcc: ([] as string[]).concat(opts.bcc || []), subject: String(opts.subject || ""), html: String(opts.html || ""), text: opts.text ? String(opts.text) : undefined });
      return { messageId: "stub-price-watch" };
    },
  });
  const { createRequire } = await import("node:module");
  (createRequire(import.meta.url)("nodemailer") as any).createTransport = stubTransport;
  ((await import("nodemailer")).default as any).createTransport = stubTransport;

  const { prisma } = await import("../src/lib/db");
  const { randomKey } = await import("../src/lib/format");
  const social = await import("../src/lib/puni-store-db");
  const { firePriceChanged } = await import("../src/lib/price-alerts");

  /* ---- Settings fixture: SMTP stub + bật mail khách ---- */
  const KEYS = ["smtp_enabled", "smtp_host", "smtp_user", "smtp_from", "smtp_pass", "smtp_port", "smtp_secure", "customer_mail_enabled", "customer_mail_ev_price_changed"];
  const old: Record<string, string | null> = {};
  for (const k of KEYS) old[k] = (await prisma.setting.findUnique({ where: { key: k } }))?.value ?? null;
  const set = async (kv: Record<string, string>) => { for (const [k, v] of Object.entries(kv)) await prisma.setting.upsert({ where: { key: k }, create: { key: k, value: v }, update: { value: v } }); };
  await set({
    smtp_enabled: "1", smtp_host: "stub.local", smtp_user: "stub@test.local", smtp_from: "noreply@test.local", smtp_pass: "x", smtp_port: "587", smtp_secure: "0",
    customer_mail_enabled: "1", customer_mail_ev_price_changed: "1",
  });

  const suffix = randomKey(6).toLowerCase();
  const discordId = `pw${suffix}`;
  const ghostDiscordId = `pwghost${suffix}`;
  const entityId = `pw-prod-${suffix}`;
  const user = await prisma.user.create({
    data: {
      username: `pw${suffix}`, email: `pw${suffix}@test.local`, passwordHash: "x",
      balance: 0, apiKey: randomKey(32), depositCode: randomKey(6).toUpperCase(), discordId,
    },
  });

  try {
    /* ---- Tim + chuông lưu thật ---- */
    await social.setPuniFavorite(discordId, "product", entityId, true);
    await social.setPuniPriceWatch(discordId, "product", entityId, true);
    await social.setPuniPriceWatch(ghostDiscordId, "product", entityId, true);
    const st = await social.getPuniSocialState(discordId, "product", entityId);
    check("trạng thái tim + chuông đã lưu", st.favorite === true && st.watching === true, JSON.stringify(st));

    const input = (batchId: string, oldPrice: number, newPrice: number) => ({
      entityType: "product" as const, entityId, label: "Sản phẩm Test Chuông Giá · Gói 1 tháng",
      oldPrice, newPrice, productUrl: `/discord/${entityId}`, batchId,
    });

    /* ---- Giá không đổi -> im lặng ---- */
    const r0 = await firePriceChanged(input("pw-batch-0", 99000, 99000));
    check("giá không đổi: không quạt", r0.watchers === 0 && r0.alerted === 0, JSON.stringify(r0));

    /* ---- Đổi giá lần 1 ---- */
    sentMails.length = 0;
    const r1 = await firePriceChanged(input("pw-batch-1", 99000, 79000));
    check("đổi giá: 2 người theo dõi", r1.watchers === 2, JSON.stringify(r1));
    check("đổi giá: 2 thông báo ghi", r1.alerted === 2, JSON.stringify(r1));
    check("đổi giá: 1 email gửi (khách có email), 1 bỏ qua (Discord thuần)", r1.mailed === 1 && r1.skippedMail === 1, JSON.stringify(r1));
    check("đúng 1 thư tới đúng khách", sentMails.length === 1 && sentMails[0].bcc.includes(user.email!), JSON.stringify(sentMails.map((m) => m.bcc)));
    check("thư chứa tên SP + giá cũ -> giá mới", (sentMails[0]?.html || "").includes("Sản phẩm Test Chuông Giá") && (sentMails[0]?.html || "").includes("99.000") && (sentMails[0]?.html || "").includes("79.000"), (sentMails[0]?.subject || ""));
    check("thư chứa link sản phẩm theo scheme", (sentMails[0]?.html || "").includes(`/discord/${entityId}`));
    const logs1 = await prisma.mailLog.findMany({ where: { userId: user.id, event: "price_changed" } });
    check("MailLog ghi đúng 1 dòng SENT", logs1.length === 1 && logs1[0].status === "SENT", JSON.stringify(logs1.map((l) => l.status)));
    const alerts1 = await social.listPuniPriceAlerts(discordId, 10);
    check("alert của khách có mailStatus SENT", alerts1.length === 1 && alerts1[0].mailStatus === "SENT", JSON.stringify(alerts1.map((a) => a.mailStatus)));
    const ghostAlerts = await social.listPuniPriceAlerts(ghostDiscordId, 10);
    check("khách Discord thuần: có thông báo, mail SKIPPED kèm lý do", ghostAlerts.length === 1 && ghostAlerts[0].mailStatus === "SKIPPED" && !!ghostAlerts[0].mailReason, JSON.stringify(ghostAlerts.map((a) => a.mailStatus)));

    /* ---- Gọi lại CÙNG batch -> chống trùng ---- */
    const r2 = await firePriceChanged(input("pw-batch-1", 99000, 79000));
    check("cùng batch gọi lại: không thêm thông báo/email", r2.alerted === 0 && sentMails.length === 1, JSON.stringify(r2));
    const logs2 = await prisma.mailLog.findMany({ where: { userId: user.id, event: "price_changed" } });
    check("MailLog vẫn đúng 1 dòng sau gọi trùng", logs2.length === 1);

    /* ---- Batch mới -> thêm đúng 1 nữa ---- */
    const r3 = await firePriceChanged(input("pw-batch-2", 79000, 69000));
    check("batch mới: thêm 1 thông báo + 1 email", r3.alerted === 2 && sentMails.length === 2, JSON.stringify(r3));
    const alerts2 = await social.listPuniPriceAlerts(discordId, 10);
    check("tổng 2 thông báo sau 2 lần đổi giá", alerts2.length === 2, String(alerts2.length));

    /* ---- Tắt chuông -> không còn quạt ---- */
    await social.setPuniPriceWatch(discordId, "product", entityId, false);
    await social.setPuniPriceWatch(ghostDiscordId, "product", entityId, false);
    const r4 = await firePriceChanged(input("pw-batch-3", 69000, 59000));
    check("đã tắt chuông: không quạt nữa", r4.watchers === 0 && r4.alerted === 0, JSON.stringify(r4));
  } finally {
    /* Dọn dữ liệu test + khôi phục Setting. */
    try {
      const { getPuniPool } = await import("../src/lib/puni-store-db") as any;
      const p = getPuniPool();
      await p.query(`DELETE FROM "UserPriceAlert" WHERE "entityId"=$1`, [entityId]);
      await p.query(`DELETE FROM "PriceWatch" WHERE "entityId"=$1`, [entityId]);
      await p.query(`DELETE FROM "ProductFavorite" WHERE "entityId"=$1`, [entityId]);
    } catch { /* dọn phụ — DB test reset ở lượt chạy sau */ }
    await prisma.mailLog.deleteMany({ where: { userId: user.id, event: "price_changed" } }).catch(() => {});
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    for (const k of KEYS) {
      if (old[k] == null) await prisma.setting.deleteMany({ where: { key: k } });
      else await prisma.setting.upsert({ where: { key: k }, create: { key: k, value: old[k]! }, update: { value: old[k]! } });
    }
    await prisma.$disconnect();
  }

  console.log(`\n== test-price-watch: ${pass} PASS / ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error("SUITE ERROR", e); process.exit(1); });

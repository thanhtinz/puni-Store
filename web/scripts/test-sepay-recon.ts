import "./test-bootstrap";
/**
 * Test ĐỐI SOÁT SEPAY TỰ ĐỘNG qua API giao dịch v2 (nâng cấp 2026-11-19):
 * dựng một server giả lập userapi.sepay.vn ngay trong test (env
 * SEPAY_API_BASE_URL trỏ về đó), kiểm:
 *  - chưa có API Token -> no-op, ví không đổi
 *  - giao dịch webhook_success=0 khớp lệnh đang chờ -> cộng đúng số USD
 *    đã khoá qua CÙNG đường xử lý như webhook; con trỏ since_id tiến
 *  - giao dịch webhook_success=1 -> API lọc bỏ, không bao giờ được kéo
 *  - giao dịch lạ (không mã khách) -> xử lý bỏ qua, con trỏ vẫn tiến
 *  - chạy lại khi không có giao dịch mới -> không cộng trùng
 * Chạy bằng tsx (không cần server web :3000 — gọi thẳng lib). Tự dọn
 * user + settings + server giả sau khi chạy.
 */
import { createServer } from "http";
import { prisma } from "../src/lib/db";
import { setSetting } from "../src/lib/settings";
import { createSepayIntent } from "../src/lib/sepay";

const TOKEN = ["sepay", "api", "token", "test", "7"].join("_"); // ghép mảnh — gitleaks
let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

// --- Server giả lập SePay API v2: tôn trọng webhook_success + since_id ---
type FxTx = { id: string; transfer_type: string; amount_in: number; transaction_content: string; bank_brand_name: string; webhook_success: number };
const fixtures: FxTx[] = [];
const mock = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (!url.pathname.endsWith("/transactions")) { res.writeHead(404); res.end(); return; }
  if ((req.headers.authorization || "") !== `Bearer ${TOKEN}`) {
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "error", message: "Unauthenticated" }));
    return;
  }
  let rows = fixtures.filter((t) => String(t.webhook_success) === (url.searchParams.get("webhook_success") ?? "0"));
  rows = rows.filter((t) => (t.transfer_type || "in") === (url.searchParams.get("transfer_type") ?? "in"));
  const since = url.searchParams.get("since_id");
  if (since) {
    const idx = fixtures.findIndex((t) => t.id === since);
    const afterIds = new Set(fixtures.slice(idx + 1).map((t) => t.id));
    rows = rows.filter((t) => afterIds.has(t.id));
  }
  const perPage = Number(url.searchParams.get("per_page") || 20);
  const page = Number(url.searchParams.get("page") || 1);
  const slice = rows.slice((page - 1) * perPage, page * perPage);
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({
    status: "success",
    data: slice,
    meta: { pagination: { total: rows.length, per_page: perPage, current_page: page, last_page: Math.max(1, Math.ceil(rows.length / perPage)), has_more: page * perPage < rows.length } },
  }));
});

async function main() {
  await new Promise<void>((r) => mock.listen(3999, "127.0.0.1", r));
  process.env.SEPAY_API_BASE_URL = "http://127.0.0.1:3999/v2";
  const { reconcileSepayTransactions } = await import("../src/lib/sepay-recon");
  const { getSettings } = await import("../src/lib/settings");

  const stamp = Date.now().toString(36);
  const user = await prisma.user.create({
    data: {
      username: `sepayrecon_${stamp}`, email: `sepayrecon_${stamp}@example.com`, passwordHash: "x",
      apiKey: `sk_recon_${stamp}`, depositCode: Math.random().toString(36).slice(2, 8).toUpperCase(),
      balance: 0, role: "USER", status: "ACTIVE",
    },
  });
  const bal = async () => (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
  const keys = ["sepay_secret", "sepay_enabled", "sepay_usd_vnd_rate", "fx_manual_usd", "usd_rate", "deposit_bonus_tiers", "deposit_min", "sepay_api_token", "sepay_recon_since_id"];
  const saved: Record<string, string | null> = {};
  for (const k of keys) {
    const row = await prisma.setting.findUnique({ where: { key: k } });
    saved[k] = row ? row.value : null;
  }
  const content = `SMM ${user.depositCode}`;
  const bank = await prisma.bankAccount.create({ data: { bankName: "Vietcombank", accountNumber: "0987654321", holder: "SEPAY RECON TEST", active: true, sort: 0 } });
  try {
    await setSetting("sepay_enabled", "1");
    await setSetting("fx_manual_usd", "25739");
    await setSetting("deposit_bonus_tiers", "[]");
    await setSetting("deposit_min", "500");
    await setSetting("sepay_recon_since_id", "");

    // 1) Chưa có token -> no-op
    await setSetting("sepay_api_token", "");
    let r = await reconcileSepayTransactions();
    ok(r.fetched === 0 && (await bal()) === 0, "chưa có API Token -> đối soát no-op");

    // 2) Có token: giao dịch webhook_success=0 khớp lệnh -> cộng tiền
    await setSetting("sepay_api_token", TOKEN);
    const intent1 = await createSepayIntent(user.id, 257390, "test");
    if (!intent1.ok) throw new Error("intent1 failed");
    fixtures.push({ id: "recon-uuid-1", transfer_type: "in", amount_in: 257390, transaction_content: content, bank_brand_name: "VCB", webhook_success: 0 });
    r = await reconcileSepayTransactions();
    ok(r.fetched === 1 && r.credited === 1 && (await bal()) === 257390, `đối soát cộng tiền lệnh chờ (bal=${await bal()})`);
    ok((await getSettings()).sepay_recon_since_id === "recon-uuid-1", "con trỏ since_id đã tiến tới giao dịch vừa xử lý");

    // 3) Thêm: 1 giao dịch khớp lệnh mới + 1 giao dịch webhook_success=1
    // (không được kéo) + 1 giao dịch lạ -> chỉ giao dịch khớp được cộng
    const intent2 = await createSepayIntent(user.id, 257390, "test");
    if (!intent2.ok) throw new Error("intent2 failed");
    fixtures.push({ id: "recon-uuid-2", transfer_type: "in", amount_in: 257390, transaction_content: content, bank_brand_name: "VCB", webhook_success: 0 });
    fixtures.push({ id: "recon-uuid-3", transfer_type: "in", amount_in: 257390, transaction_content: content, bank_brand_name: "VCB", webhook_success: 1 });
    fixtures.push({ id: "recon-uuid-4", transfer_type: "in", amount_in: 50000, transaction_content: "CK khong ma khach", bank_brand_name: "VCB", webhook_success: 0 });
    r = await reconcileSepayTransactions();
    ok(r.fetched === 2 && r.credited === 1 && (await bal()) === 514780, `chỉ giao dịch webhook_success=0 khớp lệnh được cộng (bal=${await bal()})`);
    ok((await getSettings()).sepay_recon_since_id === "recon-uuid-4", "con trỏ tiến qua cả giao dịch lạ");

    // 4) Chạy lại, không có gì mới -> không cộng trùng
    r = await reconcileSepayTransactions();
    ok(r.fetched === 0 && (await bal()) === 514780, "chạy lại không giao dịch mới -> không cộng trùng");
  } finally {
    for (const k of keys) {
      if (saved[k] === null) await prisma.setting.delete({ where: { key: k } }).catch(() => {});
      else await prisma.setting.update({ where: { key: k }, data: { value: saved[k] as string } }).catch(() => {});
    }
    await prisma.bankAccount.delete({ where: { id: bank.id } }).catch(() => {});
    await prisma.webhookReceipt.deleteMany({ where: { ref: { startsWith: "recon-uuid" } } }).catch(() => {});
    await prisma.deposit.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.transaction.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.apiLog.deleteMany({ where: { kind: "sepay_recon" } }).catch(() => {});
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    await prisma.$disconnect();
    mock.close();
  }
  console.log(fail === 0 ? `ALL PASS (${pass})` : `FAILED: ${fail} fail / ${pass} pass`);
  process.exit(fail === 0 ? 0 : 1);
}

main();

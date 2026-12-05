import "./test-bootstrap";
/**
 * Test THANH TOÁN TRỰC TIẾP SePay ở giỏ hàng (khôi phục 2026-11-15 theo
 * mô hình LỆNH CHỐT KHOÁ như nạp ví — lệnh Tín "Thiếu thanh toán trực
 * tiếp cho sepay rồi"):
 *   npx tsx scripts/test-sepay-purchase.ts   (cần server chạy ở :3000)
 *  1) availableDirectMethods: đủ cấu hình + tick -> có SEPAY; tắt tick -> mất.
 *  2) Tạo phiên SEPAY: vndAmount = tổng VNĐ của giỏ khoá vào phiên (GĐ3: không quy đổi),
 *     nội dung = "SMM <mã MUA>".
 *  3) Webhook đúng số + đúng mã -> phiên EXECUTED, đúng 1 đơn, ví KHÔNG
 *     bị trừ, KHÔNG sinh lệnh nạp (nhánh mua chạy trước nhánh nạp).
 *  4) Webhook trùng txId -> claim PUR: chặn, vẫn 1 đơn.
 *  5) ĐỔI setting tỉ giá sau khi tạo phiên -> không tác dụng: vẫn chốt theo số VNĐ đã khoá.
 *  6) Trả thiếu một nửa -> phiên PENDING chưa đơn; trả nốt nửa còn lại
 *     -> EXECUTED (tích lũy theo từng giao dịch).
 *  7) Trả dư đúng 25.739đ -> EXECUTED + phần dư 25.739đ hoàn thẳng vào ví (VNĐ danh tính).
 *  8) Nội dung chỉ có mã nạp (không mã MUA) -> rơi xuống nhánh nạp như
 *     cũ: chưa khớp lệnh, không cộng tiền.
 * Tự dọn fixture + khôi phục settings sau khi chạy.
 */
import { prisma } from "../src/lib/db";
import { setSetting } from "../src/lib/settings";
import { availableDirectMethods, createPurchasePayment } from "../src/lib/purchase";

const BASE = process.env.SEPAY_BASE || "http://127.0.0.1:3000";
let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

const SECRET = "sepay_purchase_secret";
async function post(body: any) {
  const res = await fetch(`${BASE}/api/webhooks/sepay`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Apikey ${SECRET}` },
    body: JSON.stringify(body),
  });
  const json: any = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function main() {
  const stamp = Date.now().toString(36);
  const user = await prisma.user.create({
    data: {
      username: `sepaypur_${stamp}`, email: `sepaypur_${stamp}@example.com`, passwordHash: "x",
      apiKey: `sepaypur_${stamp}`, depositCode: "SP" + stamp.toUpperCase().slice(-4), refCode: `SP${stamp}`.toUpperCase(),
      balance: 0, role: "USER", status: "ACTIVE",
    },
  });
  const bal = async () => (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
  const keys = ["sepay_secret", "sepay_enabled", "sepay_usd_vnd_rate", "fx_manual_usd", "usd_rate", "direct_sepay_enabled"];
  const saved: Record<string, string | null> = {};
  for (const k of keys) {
    const row = await prisma.setting.findUnique({ where: { key: k } });
    saved[k] = row ? row.value : null;
  }
  const tx = (n: string) => `txp${stamp}-${n}`;
  const bank = await prisma.bankAccount.create({ data: { bankName: "Vietcombank", accountNumber: "0123456789", holder: "SEPAY PURCHASE TEST", active: true, sort: -100 } });
  const cat = await prisma.premiumCategory.findFirst();
  if (!cat) throw new Error("no premium category");
  const prod = await prisma.premiumProduct.create({ data: { categoryId: cat.id, slug: `sepay-purchase-${stamp}`, name: "SePay Purchase Check", fulfillment: "MANUAL", active: true } });
  const variant = await prisma.premiumVariant.create({ data: { productId: prod.id, name: "Gói 2.573.900đ", price: 2573900, cost: 2316510, active: true } }); // GĐ3: giá VNĐ nguyên
  const createdPP: number[] = [];
  const createdOrders: string[] = [];
  const VND = 2573900; // = giá gói VNĐ nguyên (GĐ3: phiên khoá đúng tổng VNĐ)
  const newPP = async () => {
    const pp: any = await createPurchasePayment({ userId: user.id, method: "SEPAY", lines: [{ variantId: variant.id, qty: 1, custom: {}, buyerInfo: "" }], promoCode: "" });
    createdPP.push(pp.id);
    return pp;
  };
  const ppRow = (id: number) => prisma.purchasePayment.findUnique({ where: { id } });
  const trackOrders = async (id: number) => { const r = await ppRow(id); createdOrders.push(...JSON.parse(r?.orderCodes || "[]")); };
  try {
    await setSetting("sepay_secret", SECRET);
    await setSetting("sepay_enabled", "1");
    await setSetting("fx_manual_usd", "25739");

    // 1) Cổng hiện theo tick
    await setSetting("direct_sepay_enabled", "1");
    ok((await availableDirectMethods()).some((m) => m.id === "SEPAY"), "đủ cấu hình + tick -> SEPAY hiện ở giỏ");
    await setSetting("direct_sepay_enabled", "0");
    ok(!(await availableDirectMethods()).some((m) => m.id === "SEPAY"), "tắt tick -> SEPAY ẩn");
    await setSetting("direct_sepay_enabled", "1");

    // 2) Tạo phiên: khoá VNĐ + nội dung mã MUA
    const pp1 = await newPP();
    const pd1 = JSON.parse(pp1.providerData || "{}");
    ok(pp1.status === "PENDING" && pp1.amount === VND && pd1.vndAmount === VND && pd1.rateVndPerUsd === 1 && pd1.content === `SMM ${pp1.code}` && String(pd1.qr || "").includes("amount=2573900"), `phiên khoá VNĐ ${VND} + nội dung mã MUA: ${pp1.code}`);

    // 3) Webhook đúng lệnh -> EXECUTED, 1 đơn, ví nguyên, không sinh lệnh nạp
    let r = await post({ id: tx("a"), transferAmount: VND, content: `SMM ${pp1.code}`, transferType: "in", gateway: "VCB" });
    await trackOrders(pp1.id);
    const row1 = await ppRow(pp1.id);
    ok(r.status === 200 && r.json?.purchase === pp1.code && row1?.status === "EXECUTED" && createdOrders.length === 1, `đúng lệnh -> EXECUTED + 1 đơn (${JSON.stringify(r.json).slice(0, 110)})`);
    ok((await bal()) === 0, "ví không bị trừ (trả ngoài qua ngân hàng)");
    ok(await prisma.deposit.count({ where: { userId: user.id } }) === 0, "không sinh lệnh nạp từ giao dịch mua");

    // 4) Trùng txId -> chặn
    r = await post({ id: tx("a"), transferAmount: VND, content: `SMM ${pp1.code}`, transferType: "in", gateway: "VCB" });
    ok(r.json?.skipped === "duplicate purchase tx" && await prisma.premiumOrder.count({ where: { code: { in: createdOrders } } }) === 1, "trùng txId -> vẫn đúng 1 đơn");

    // 5) Đổi tỉ giá sau tạo phiên -> chốt theo khoá
    const pp2 = await newPP();
    await setSetting("fx_manual_usd", "30000");
    r = await post({ id: tx("b"), transferAmount: VND, content: `SMM ${pp2.code}`, transferType: "in", gateway: "VCB" });
    await trackOrders(pp2.id);
    ok((await ppRow(pp2.id))?.status === "EXECUTED", "đổi tỉ giá 30000 sau tạo -> vẫn chốt theo VNĐ đã khoá (GĐ3: tỉ giá không còn trong đường mua)");
    await setSetting("fx_manual_usd", "25739");

    // 6) Trả thiếu 2 lần -> tích lũy rồi chốt
    const pp3 = await newPP();
    const half = VND / 2; // 1.286.950đ
    r = await post({ id: tx("c1"), transferAmount: half, content: `SMM ${pp3.code}`, transferType: "in", gateway: "VCB" });
    const row3a = await ppRow(pp3.id);
    ok(row3a?.status === "PENDING" && !row3a?.orderCodes, "trả nửa đầu -> PENDING, chưa đơn");
    r = await post({ id: tx("c2"), transferAmount: half, content: `SMM ${pp3.code}`, transferType: "in", gateway: "VCB" });
    await trackOrders(pp3.id);
    ok((await ppRow(pp3.id))?.status === "EXECUTED", "trả nốt nửa sau -> EXECUTED");

    // 7) Trả dư 25.739đ -> EXECUTED + hoàn dư 25.739đ vào ví
    const pp4 = await newPP();
    const balBefore = await bal();
    r = await post({ id: tx("d"), transferAmount: VND + 25739, content: `SMM ${pp4.code}`, transferType: "in", gateway: "VCB" });
    await trackOrders(pp4.id);
    ok((await ppRow(pp4.id))?.status === "EXECUTED" && (await bal()) === balBefore + 25739, `trả dư -> EXECUTED + hoàn 25.739đ vào ví (bal=${await bal()})`);

    // 8) Nội dung chỉ có mã nạp -> nhánh nạp cũ: chưa khớp, không cộng
    const balB8 = await bal();
    r = await post({ id: tx("e"), transferAmount: 50000, content: `SMM ${user.depositCode}`, transferType: "in", gateway: "VCB" });
    const unmatchedDep = await prisma.deposit.findFirst({ where: { userId: user.id, status: "PENDING" }, orderBy: { id: "desc" } });
    ok(r.json?.matched === false && !!unmatchedDep && (await bal()) === balB8, "không mã MUA -> rơi nhánh nạp: chưa khớp, ví không đổi");
  } finally {
    for (const code of createdOrders) {
      const o = await prisma.premiumOrder.findUnique({ where: { code }, select: { id: true } });
      if (o) await prisma.premiumOrder.delete({ where: { id: o.id } }).catch(() => {});
    }
    await prisma.purchasePayment.deleteMany({ where: { id: { in: createdPP } } }).catch(() => {});
    await prisma.webhookReceipt.deleteMany({ where: { OR: [{ ref: { startsWith: `txp${stamp}` } }, { ref: { startsWith: "PUR:txp" } }] } }).catch(() => {});
    await prisma.deposit.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.transaction.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.apiLog.deleteMany({ where: { ref: { startsWith: `txp${stamp}` } } }).catch(() => {});
    await prisma.premiumVariant.delete({ where: { id: variant.id } }).catch(() => {});
    await prisma.premiumProduct.delete({ where: { id: prod.id } }).catch(() => {});
    await prisma.bankAccount.delete({ where: { id: bank.id } }).catch(() => {});
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    for (const k of keys) {
      if (saved[k] === null) await prisma.setting.delete({ where: { key: k } }).catch(() => {});
      else await prisma.setting.update({ where: { key: k }, data: { value: saved[k] as string } }).catch(() => {});
    }
    await prisma.$disconnect();
  }
  console.log(fail === 0 ? `ALL PASS (${pass})` : `FAILED: ${fail} fail / ${pass} pass`);
  process.exit(fail === 0 ? 0 : 1);
}

main();

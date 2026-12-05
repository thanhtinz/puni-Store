import "./test-bootstrap";
/**
 * Test nạp SePay theo mô hình LỆNH NẠP CHỐT KHOÁ (lệnh Tín 2026-11-15):
 *  - chưa cấu hình secret -> 401 (fail-closed); sai secret -> 401
 *  - tạo lệnh qua createSepayIntent: số VNĐ khách nhập khoá cứng vào lệnh (GĐ3: không còn tỉ giá trong đường nạp SePay)
 *  - webhook chuyển SAI số VNĐ -> KHÔNG cộng, ghi phiên PENDING chưa khớp
 *  - webhook chuyển ĐÚNG số VNĐ của lệnh -> cộng đúng số VNĐ đã khoá, lệnh APPROVED
 *  - bắn trùng txId -> không cộng lần hai
 *  - ĐỔI setting tỉ giá sau khi tạo lệnh -> không ảnh hưởng: số VNĐ đã khoá vào lệnh là duy nhất
 *  - chuyển không có lệnh -> chưa khớp, ví không đổi; nội dung lạ -> user not matched
 *  - sepay_enabled=0 -> skipped, không cộng
 * Cần server chạy ở :3000. Tự dọn user + settings sau khi chạy.
 */
import { prisma } from "../src/lib/db";
import { setSetting } from "../src/lib/settings";
import { createSepayIntent, sepayDataOf } from "../src/lib/sepay";

const BASE = process.env.SEPAY_BASE || "http://127.0.0.1:3000";
let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

const SECRET = "sepay_test_secret_123";
async function post(body: any, secret?: string) {
  const res = await fetch(`${BASE}/api/webhooks/sepay`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(secret ? { authorization: `Apikey ${secret}` } : {}) },
    body: JSON.stringify(body),
  });
  const json: any = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function main() {
  const stamp = Date.now().toString(36);
  const user = await prisma.user.create({
    data: {
      username: `sepaytest_${stamp}`, email: `sepaytest_${stamp}@example.com`, passwordHash: "x",
      apiKey: `sepay_test_${stamp}`, depositCode: "SP" + stamp.toUpperCase().slice(-4), refCode: `SP${stamp}`.toUpperCase(),
      balance: 0, role: "USER", status: "ACTIVE",
    },
  });
  const bal = async () => (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
  const keys = ["sepay_secret", "sepay_enabled", "sepay_usd_vnd_rate", "fx_manual_usd", "usd_rate", "deposit_bonus_tiers", "deposit_min"];
  const saved: Record<string, string | null> = {};
  for (const k of keys) {
    const row = await prisma.setting.findUnique({ where: { key: k } });
    saved[k] = row ? row.value : null;
  }
  const tx = (n: string) => `tx${stamp}-${n}`;
  const content = `SMM ${user.depositCode}`;
  // Ngân hàng fixture của riêng suite (DB CI seed trắng không có BankAccount
  // nào — createSepayIntent cần ít nhất một ngân hàng đang bật).
  const bank = await prisma.bankAccount.create({ data: { bankName: "Vietcombank", accountNumber: "0987654321", holder: "SEPAY TEST", active: true, sort: 0 } });
  try {
    // 1) Chưa có secret -> 401 dù gửi đúng header
    await setSetting("sepay_secret", "");
    let r = await post({ id: tx("a"), transferAmount: 257390, content, transferType: "in", gateway: "VCB" }, SECRET);
    ok(r.status === 401, "chưa cấu hình secret -> 401");

    // 2) Đủ cấu hình: sai secret -> 401
    await setSetting("sepay_secret", SECRET);
    await setSetting("sepay_enabled", "1");
    await setSetting("fx_manual_usd", "25739");
    await setSetting("deposit_bonus_tiers", "[]");
    await setSetting("deposit_min", "500");
    r = await post({ id: tx("b"), transferAmount: 257390, content, transferType: "in", gateway: "VCB" }, "wrong-secret");
    ok(r.status === 401, "sai secret -> 401");

    // 3) Tạo lệnh 257.390đ: VNĐ khoá cứng vào lệnh PENDING
    const intent1 = await createSepayIntent(user.id, 257390, "test");
    ok(intent1.ok === true && intent1.vndAmount === 257390, "tạo lệnh: VNĐ khoá cứng 257.390 vào lệnh");
    if (!intent1.ok) throw new Error("intent1 failed");
    const dep1 = await prisma.deposit.findUnique({ where: { code: intent1.code } });
    ok(dep1?.status === "PENDING" && dep1?.amount === 257390 && sepayDataOf(dep1!).sepayIntent === true, "lệnh PENDING + khoá 257.390đ");

    // 3b) Tiền tố mã nạp cấu hình được (2026-11-19, giống BNT SMM):
    // đặt "BNT" -> lệnh mới mang nội dung "BNT <mã>"; webhook chuyển
    // đúng nội dung mới vẫn khớp lệnh (khớp theo mã 6 ký tự); tiền tố
    // lưu sai định dạng -> tầng đọc lùi về "SMM".
    await setSetting("deposit_prefix", "BNT");
    const intentB = await createSepayIntent(user.id, 257390, "test");
    ok(intentB.ok === true && intentB.content === `BNT ${user.depositCode}`, `tiền tố BNT: nội dung lệnh = "${intentB.ok ? intentB.content : intentB.error}"`);
    if (!intentB.ok) throw new Error("intentB failed");
    r = await post({ id: tx("cb"), transferAmount: 257390, content: intentB.content, transferType: "in", gateway: "VCB" }, SECRET);
    const depB = await prisma.deposit.findUnique({ where: { code: intentB.code } });
    ok(r.json?.matched === true && depB?.status === "APPROVED" && (await bal()) === 257390, "webhook nội dung BNT -> vẫn khớp + cộng tiền");
    const { depositContent, normalizeDepositPrefix } = await import("../src/lib/settings");
    ok(normalizeDepositPrefix("b nt!") === "SMM" && depositContent("ABC123", "b nt!") === "SMM ABC123" && depositContent("ABC123", "bnt") === "BNT ABC123", "tiền tố sai định dạng -> lùi về SMM; chữ thường -> viết hoa");
    await setSetting("deposit_prefix", "SMM");
    // Trả số dư về 0 để chuỗi kiểm số dư phía sau (mục 4/5) không lệch.
    await prisma.user.update({ where: { id: user.id }, data: { balance: 0 } });

    // 4) Chuyển SAI số (257.391) -> không cộng, ghi phiên chưa khớp
    r = await post({ id: tx("c"), transferAmount: 257391, content, transferType: "in", gateway: "VCB" }, SECRET);
    const unmatched = await prisma.deposit.findFirst({ where: { userId: user.id, status: "PENDING", id: { not: dep1!.id } }, orderBy: { id: "desc" } });
    ok(r.json?.matched === false && (await bal()) === 0 && !!unmatched && sepayDataOf(unmatched).unmatched === true, "sai số VNĐ -> không cộng + phiên chưa khớp");

    // 5) Chuyển ĐÚNG số của lệnh -> cộng đúng 1000 cent, lệnh APPROVED
    r = await post({ id: tx("d"), transferAmount: 257390, content, transferType: "in", gateway: "VCB" }, SECRET);
    const dep1b = await prisma.deposit.findUnique({ where: { code: intent1.code } });
    ok(r.json?.matched === true && dep1b?.status === "APPROVED" && (await bal()) === 257390, `đúng lệnh -> cộng 257.390đ (bal=${await bal()})`);

    // 6) Trùng txId -> duplicate, không cộng thêm
    r = await post({ id: tx("d"), transferAmount: 257390, content, transferType: "in", gateway: "VCB" }, SECRET);
    ok(r.json?.skipped === "duplicate" && (await bal()) === 257390, "trùng txId -> không cộng lần hai");

    // 7) Lệnh mới, ĐỔI setting tỉ giá admin sang 30000 -> GĐ3 không còn tác dụng: vẫn cộng đúng VNĐ đã khoá
    const intent2 = await createSepayIntent(user.id, 257390, "test");
    if (!intent2.ok) throw new Error("intent2 failed");
    await setSetting("fx_manual_usd", "30000");
    r = await post({ id: tx("e"), transferAmount: 257390, content, transferType: "in", gateway: "VCB" }, SECRET);
    ok(r.json?.matched === true && (await bal()) === 514780, `đổi tỉ giá sau tạo lệnh -> vẫn cộng đúng 257.390đ đã khoá (bal=${await bal()})`);
    await setSetting("fx_manual_usd", "25739");

    // 8) Chuyển không có lệnh (50.000đ) -> chưa khớp, ví không đổi
    r = await post({ id: tx("f"), transferAmount: 50000, content, transferType: "in", gateway: "VCB" }, SECRET);
    ok(r.json?.matched === false && (await bal()) === 514780, "không có lệnh -> không tự cộng");

    // 9) Nội dung lạ -> user not matched; giao dịch out -> bỏ qua
    r = await post({ id: tx("g"), transferAmount: 100000, content: "CK khong co ma", transferType: "in", gateway: "VCB" }, SECRET);
    ok(r.json?.skipped === "user not matched" && (await bal()) === 514780, "nội dung lạ -> không cộng");
    r = await post({ id: tx("h"), transferAmount: 257390, content, transferType: "out", gateway: "VCB" }, SECRET);
    ok(r.json?.skipped === "not a credit" && (await bal()) === 514780, "giao dịch out -> bỏ qua");

    // 10) Gateway MoMo khớp lệnh -> vẫn cộng (lệnh BANK được chốt)
    const intent3 = await createSepayIntent(user.id, 257390, "test");
    if (!intent3.ok) throw new Error("intent3 failed");
    r = await post({ id: tx("i"), transferAmount: 257390, content, transferType: "in", gateway: "MoMo" }, SECRET);
    ok(r.json?.matched === true && (await bal()) === 772170, `MoMo khớp lệnh -> cộng (bal=${await bal()})`);

    // 11) Tắt sepay_enabled -> skipped, lệnh còn chờ không được cộng
    const intent4 = await createSepayIntent(user.id, 257390, "test");
    if (!intent4.ok) throw new Error("intent4 failed");
    await setSetting("sepay_enabled", "0");
    r = await post({ id: tx("j"), transferAmount: 257390, content, transferType: "in", gateway: "VCB" }, SECRET);
    const dep4 = await prisma.deposit.findUnique({ where: { code: intent4.code } });
    ok(r.json?.skipped === "sepay disabled" && dep4?.status === "PENDING" && (await bal()) === 772170, "sepay_enabled=0 -> không cộng");
  } finally {
    for (const k of keys) {
      if (saved[k] === null) await prisma.setting.delete({ where: { key: k } }).catch(() => {});
      else await prisma.setting.update({ where: { key: k }, data: { value: saved[k] as string } }).catch(() => {});
    }
    await prisma.bankAccount.delete({ where: { id: bank.id } }).catch(() => {});
    await prisma.webhookReceipt.deleteMany({ where: { ref: { startsWith: `tx${stamp}` } } }).catch(() => {});
    await prisma.deposit.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.transaction.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.apiLog.deleteMany({ where: { ref: { startsWith: `tx${stamp}` } } }).catch(() => {});
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    await prisma.$disconnect();
  }
  console.log(fail === 0 ? `ALL PASS (${pass})` : `FAILED: ${fail} fail / ${pass} pass`);
  process.exit(fail === 0 ? 0 : 1);
}

main();

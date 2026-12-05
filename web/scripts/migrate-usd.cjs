/**
 * MIGRATION MỘT LẦN (lệnh Tín 2026-11-15): chuyển toàn bộ dữ liệu tiền từ VNĐ
 * sang USD cent theo tỉ giá hệ thống 25.739đ = $1 (cents = round(vnd*100/25739)).
 * CHỈ chạy trên DB thời VNĐ (trước khi deploy bản USD). Có guard theo từng
 * bảng (setting usd_mig_<bảng>) + guard tổng (usd_migration_v1) — chạy lại
 * an toàn, không quy đổi hai lần. Phiên PurchasePayment đang PENDING (thời
 * VNĐ) được EXPIRE thay vì quy đổi (snapshot/tỉ giá cũ không còn ý nghĩa).
 * Provider STANDARD (ThaTim, giá VNĐ): exchangeRate đặt = 25739 để đồng bộ
 * sau này quy đổi đúng. Cách chạy: node scripts/migrate-usd.cjs
 */
const fs = require("fs");
try {
  const env = fs.readFileSync(__dirname + "/../.env", "utf8");
  for (const line of env.split("\n")) {
    const m = line.match(/^DATABASE_URL\s*=\s*"?([^"\n]+)"?/);
    if (m && !process.env.DATABASE_URL) process.env.DATABASE_URL = m[1].trim();
  }
} catch { /* env đã có sẵn */ }
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const RATE = 25739;
const conv = (v) => Math.round(((v || 0) * 100) / RATE);

async function done(key) {
  const r = await prisma.setting.findUnique({ where: { key } });
  return r?.value === "done";
}
async function mark(key) {
  await prisma.setting.upsert({ where: { key }, create: { key, value: "done" }, update: { value: "done" } });
}

async function convTable(label, delegate, fields) {
  const key = `usd_mig_${label}`;
  if (await done(key)) { console.log(`SKIP ${label} (đã xong)`); return; }
  const rows = await delegate.findMany();
  let n = 0;
  for (const r of rows) {
    const data = {};
    let changed = false;
    for (const f of fields) {
      const nv = conv(r[f]);
      if (nv !== r[f]) { data[f] = nv; changed = true; }
    }
    if (changed) { await delegate.update({ where: { id: r.id }, data }); n++; }
  }
  await mark(key);
  console.log(`OK ${label}: ${n}/${rows.length} dòng đã quy đổi`);
}

async function main() {
  if (await done("usd_migration_v1")) { console.log("ALREADY DONE — toàn bộ migration đã chạy trước đó."); return; }

  await convTable("user", prisma.user, ["balance", "affiliateBalance", "totalDeposited", "totalSpent"]);
  await convTable("premiumVariant", prisma.premiumVariant, ["price", "cost"]);
  await convTable("premiumOrder", prisma.premiumOrder, ["total", "cost", "refundedAmount"]);
  await convTable("smmOrder", prisma.smmOrder, ["charge", "cost", "refundedAmount"]);
  await convTable("deposit", prisma.deposit, ["amount", "bonus"]);
  await convTable("transaction", prisma.transaction, ["amount", "balanceAfter"]);
  await convTable("affiliateTxn", prisma.affiliateTxn, ["amount", "balanceAfter"]);
  await convTable("purchasePayment", prisma.purchasePayment, ["amount", "receivedVnd", "excessCreditedVnd"]);
  await convTable("purchasePaymentReceipt", prisma.purchasePaymentReceipt, ["amount"]);
  await convTable("purchaseRefundClaim", prisma.purchaseRefundClaim, ["amount"]);
  await convTable("provider", prisma.provider, ["balanceCache", "minBalanceAlert"]);

  // DiscountCode: value chỉ là tiền khi type=FIXED; minOrder/maxDiscount luôn là tiền.
  if (!(await done("usd_mig_discountCode"))) {
    const rows = await prisma.discountCode.findMany();
    let n = 0;
    for (const r of rows) {
      const data = { minOrder: conv(r.minOrder), maxDiscount: conv(r.maxDiscount) };
      if (r.type === "FIXED") data.value = conv(r.value);
      await prisma.discountCode.update({ where: { id: r.id }, data });
      n++;
    }
    await mark("usd_mig_discountCode");
    console.log(`OK discountCode: ${n}/${rows.length} dòng`);
  } else console.log("SKIP discountCode (đã xong)");

  // Settings tiền + mốc thưởng nạp (JSON) + phiên chờ.
  if (!(await done("usd_mig_settings"))) {
    const keys = ["deposit_min", "affiliate_withdraw_min", "pass_price_1m", "pass_price_3m", "pass_price_12m", "stepup_amount_threshold", "provider_low_balance_default"];
    for (const k of keys) {
      const row = await prisma.setting.findUnique({ where: { key: k } });
      if (row && row.value !== "" && !Number.isNaN(parseInt(row.value))) {
        await prisma.setting.update({ where: { key: k }, data: { value: String(conv(parseInt(row.value))) } });
        console.log(`OK setting ${k}: ${row.value} -> ${conv(parseInt(row.value))}`);
      }
    }
    const tiers = await prisma.setting.findUnique({ where: { key: "deposit_bonus_tiers" } });
    if (tiers?.value) {
      try {
        const arr = JSON.parse(tiers.value);
        if (Array.isArray(arr)) {
          const out = arr.map((t) => ({ ...t, from: conv(parseInt(String(t.from)) || 0) }));
          await prisma.setting.update({ where: { key: "deposit_bonus_tiers" }, data: { value: JSON.stringify(out) } });
          console.log("OK setting deposit_bonus_tiers (mốc from đã quy đổi)");
        }
      } catch { console.log("WARN deposit_bonus_tiers không parse được — bỏ qua"); }
    }
    await mark("usd_mig_settings");
  } else console.log("SKIP settings (đã xong)");

  // Phiên mua trực tiếp đang PENDING thời VNĐ -> EXPIRE (không quy đổi snapshot).
  const expired = await prisma.purchasePayment.updateMany({ where: { status: "PENDING" }, data: { status: "EXPIRED" } });
  console.log(`OK purchasePayment PENDING -> EXPIRED: ${expired.count} phiên`);
  // Nạp BNT Pay đang PENDING: canh usdCents = amount mới + tỉ giá snapshot 100.
  const pends = await prisma.deposit.findMany({ where: { status: "PENDING", method: "USDT" } });
  for (const d of pends) {
    let pd = {};
    try { pd = JSON.parse(d.providerData || "{}"); } catch { /* giữ rỗng */ }
    pd.rateVndPerUsd = 100;
    await prisma.deposit.update({ where: { id: d.id }, data: { usdCents: d.amount, providerData: JSON.stringify(pd) } });
  }
  console.log(`OK deposit USDT PENDING canh 1:1: ${pends.length} phiên`);

  // Provider STANDARD giá VNĐ: exchangeRate = tỉ giá hệ thống để đồng bộ về sau.
  const provs = await prisma.provider.findMany({ where: { driver: "STANDARD" } });
  for (const p of provs) {
    if (p.exchangeRate !== RATE) {
      await prisma.provider.update({ where: { id: p.id }, data: { exchangeRate: RATE } });
      console.log(`OK provider ${p.id} (${p.name}): exchangeRate ${p.exchangeRate} -> ${RATE}`);
    }
  }

  await mark("usd_migration_v1");
  console.log("MIGRATION HOÀN TẤT.");
}

main()
  .catch((e) => { console.error("MIGRATION LỖI:", e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });

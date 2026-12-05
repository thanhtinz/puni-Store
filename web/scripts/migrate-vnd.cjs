/**
 * MIGRATION MỘT LẦN — GĐ3 (lệnh Tín 2026-11-28 22:11 EST "quét lại toàn bộ
 * chuyển qua vnđ hết"): chuyển toàn bộ dữ liệu tiền lõi của BNT Shop từ
 * USD cent sang VNĐ NGUYÊN theo tỉ giá khoá của hệ fx_manual_usd =
 * 26.000đ/$ → vnd = round(cents × 260). Kiểm chứng neo: gói CapCut
 * 58 cent → 15.080đ (đúng giá bot đang báo khách), vốn 47 cent → 12.220đ.
 *
 * AN TOÀN:
 *  - Guard TỔNG `vnd_migration_v1` + guard theo từng bảng
 *    `vnd_mig_<bảng>` + setting `vnd_migration_rate` = "26000": chạy lại
 *    an toàn, không quy đổi hai lần.
 *  - In đối chiếu TRƯỚC/SAU cho từng bảng/cột (số dòng + tổng): tổng sau
 *    phải = tổng trước × 260 (lệch → script DỪNG, exit 1, KHÔNG đánh dấu
 *    hoàn tất — tầng gọi khôi phục từ bản sao lưu).
 *  - KHÔNG quy đổi: Deposit.usdCents (dấu vết cổng quốc tế),
 *    PurchasePayment.* (đã là ngữ nghĩa VNĐ ở tầng cổng; phiên PENDING
 *    thì EXPIRE như tiền lệ migrate-usd), Provider.exchangeRate (đơn vị
 *    của nó là "VNĐ trên 1 đơn vị ngoại tệ"), Provider.balanceCache /
 *    minBalanceAlert (vốn đã denominated bằng VNĐ), bảng Boost (EUR).
 *
 * Cách chạy: DATABASE_URL=... node scripts/migrate-vnd.cjs [--dry-run]
 */
const fs = require("fs");
try {
  const env = fs.readFileSync(__dirname + "/../.env", "utf8");
  for (const line of env.split("\n")) {
    const m = line.match(/^DATABASE_URL\s*=\s*"?([^"\n]+)"?/);
    if (m && !process.env.DATABASE_URL) process.env.DATABASE_URL = m[1];
  }
} catch { /* env đã có sẵn */ }
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const DRY = process.argv.includes("--dry-run");
const FACTOR = 260; // 26.000đ/$ → 1 cent = 260đ
const conv = (v) => Math.round((v || 0) * FACTOR);

async function done(key) {
  const r = await prisma.setting.findUnique({ where: { key } });
  return r?.value === "done";
}
async function mark(key) {
  if (DRY) return;
  await prisma.setting.upsert({ where: { key }, create: { key, value: "done" }, update: { value: "done" } });
}

const sum = (rows, f) => rows.reduce((a, r) => a + (r[f] || 0), 0);

/** Quy đổi một bảng theo danh sách cột; đối chiếu tổng trước/sau ×260. */
async function convTable(label, delegate, fields) {
  const key = `vnd_mig_${label}`;
  if (await done(key)) { console.log(`SKIP ${label} (đã xong)`); return; }
  const rows = await delegate.findMany();
  const before = {}; for (const f of fields) before[f] = sum(rows, f);
  let n = 0;
  if (!DRY) {
    for (const r of rows) {
      const data = {};
      let changed = false;
      for (const f of fields) {
        if (r[f] === null || r[f] === undefined) continue;
        const nv = conv(r[f]);
        if (nv !== r[f]) { data[f] = nv; changed = true; }
      }
      if (changed) { await delegate.update({ where: { id: r.id }, data }); n++; }
    }
  }
  // Đối chiếu: đọc lại (hoặc mô phỏng khi dry-run).
  const afterRows = DRY ? rows.map((r) => { const c = { ...r }; for (const f of fields) if (c[f] != null) c[f] = conv(c[f]); return c; }) : await delegate.findMany();
  for (const f of fields) {
    const expect = before[f] * FACTOR;
    const got = sum(afterRows, f);
    if (got !== expect) {
      console.error(`ĐỐI CHIẾU LỆCH ${label}.${f}: trước=${before[f]} ×260=${expect} nhưng sau=${got} — DỪNG.`);
      process.exit(1);
    }
  }
  await mark(key);
  console.log(`OK ${label}: ${rows.length} dòng${DRY ? " (dry-run)" : `, ${n} dòng đổi`}; ` + fields.map((f) => `${f}: ${before[f]} -> ${before[f] * FACTOR}`).join("; "));
}

async function main() {
  if (await done("vnd_migration_v1")) { console.log("ALREADY DONE — migration VNĐ đã chạy trước đó."); return; }
  const rateRow = await prisma.setting.findUnique({ where: { key: "vnd_migration_rate" } });
  if (rateRow && rateRow.value !== "26000") {
    console.error(`vnd_migration_rate đã là ${rateRow.value} ≠ 26000 — DỪNG (nguy cơ chạy với tỉ giá khác).`);
    process.exit(1);
  }
  if (!DRY) {
    await prisma.setting.upsert({ where: { key: "vnd_migration_rate" }, create: { key: "vnd_migration_rate", value: "26000" }, update: { value: "26000" } });
  }

  await convTable("user", prisma.user, ["balance", "affiliateBalance", "totalDeposited", "totalSpent"]);
  await convTable("premiumVariant", prisma.premiumVariant, ["price", "cost", "compareAtPrice"]);
  await convTable("premiumOrder", prisma.premiumOrder, ["total", "cost", "commission", "promoDiscount", "passDiscount", "refundedAmount"]);
  await convTable("smmOrder", prisma.smmOrder, ["charge", "cost", "commission", "promoDiscount", "passDiscount", "refundedAmount"]);
  await convTable("smmService", prisma.smmService, ["rate", "costRate", "backupCostRate"]);
  await convTable("deposit", prisma.deposit, ["amount", "bonus"]); // usdCents GIỮ NGUYÊN (dấu vết cổng quốc tế)
  await convTable("transaction", prisma.transaction, ["amount", "balanceAfter"]);
  await convTable("affiliateTxn", prisma.affiliateTxn, ["amount", "balanceAfter"]);
  await convTable("subscription", prisma.subscription, ["dailyBudget"]);
  await convTable("campaign", prisma.campaign, ["budget"]);
  await convTable("purchaseRefundClaim", prisma.purchaseRefundClaim, ["amount"]);

  // DiscountCode: value chỉ là tiền khi type=FIXED; minOrder/maxDiscount luôn là tiền.
  if (!(await done("vnd_mig_discountCode"))) {
    const rows = await prisma.discountCode.findMany();
    const before = {
      fixedValue: rows.filter((r) => r.type === "FIXED").reduce((a, r) => a + (r.value || 0), 0),
      minOrder: sum(rows, "minOrder"), maxDiscount: sum(rows, "maxDiscount"),
    };
    if (!DRY) {
      for (const r of rows) {
        const data = { minOrder: conv(r.minOrder), maxDiscount: conv(r.maxDiscount) };
        if (r.type === "FIXED") data.value = conv(r.value);
        await prisma.discountCode.update({ where: { id: r.id }, data });
      }
    }
    const afterRows = DRY ? rows.map((r) => ({ ...r, minOrder: conv(r.minOrder), maxDiscount: conv(r.maxDiscount), value: r.type === "FIXED" ? conv(r.value) : r.value })) : await prisma.discountCode.findMany();
    const after = {
      fixedValue: afterRows.filter((r) => r.type === "FIXED").reduce((a, r) => a + (r.value || 0), 0),
      minOrder: sum(afterRows, "minOrder"), maxDiscount: sum(afterRows, "maxDiscount"),
    };
    for (const f of ["fixedValue", "minOrder", "maxDiscount"]) {
      if (after[f] !== before[f] * FACTOR) { console.error(`ĐỐI CHIẾU LỆCH discountCode.${f}: ${before[f]} -> ${after[f]} — DỪNG.`); process.exit(1); }
    }
    await mark("vnd_mig_discountCode");
    console.log(`OK discountCode: ${rows.length} dòng; FIXED value: ${before.fixedValue} -> ${after.fixedValue}; minOrder: ${before.minOrder} -> ${after.minOrder}; maxDiscount: ${before.maxDiscount} -> ${after.maxDiscount}`);
  } else console.log("SKIP discountCode (đã xong)");

  // Settings dạng tiền (số nguyên) + mốc thưởng nạp (JSON) + bậc rank (JSON).
  if (!(await done("vnd_mig_settings"))) {
    const keys = ["deposit_min", "affiliate_withdraw_min", "pass_price_1m", "pass_price_3m", "pass_price_12m", "stepup_amount_threshold", "provider_low_balance_default", "risk_big_deposit_vnd"];
    for (const k of keys) {
      const row = await prisma.setting.findUnique({ where: { key: k } });
      if (row && row.value !== "" && !Number.isNaN(parseInt(row.value))) {
        const nv = String(conv(parseInt(row.value)));
        if (!DRY) await prisma.setting.update({ where: { key: k }, data: { value: nv } });
        console.log(`OK setting ${k}: ${row.value} -> ${nv}`);
      }
    }
    const tiers = await prisma.setting.findUnique({ where: { key: "deposit_bonus_tiers" } });
    if (tiers?.value) {
      try {
        const arr = JSON.parse(tiers.value);
        if (Array.isArray(arr) && arr.length) {
          const out = arr.map((t) => ({ ...t, from: conv(parseInt(String(t.from)) || 0) }));
          if (!DRY) await prisma.setting.update({ where: { key: "deposit_bonus_tiers" }, data: { value: JSON.stringify(out) } });
          console.log("OK setting deposit_bonus_tiers (mốc from đã quy đổi ×260)");
        } else console.log("OK setting deposit_bonus_tiers (rỗng — không đổi)");
      } catch { console.log("WARN deposit_bonus_tiers không parse được — bỏ qua"); }
    }
    const rank = await prisma.setting.findUnique({ where: { key: "discord_rank_tiers" } });
    if (rank?.value) {
      try {
        const arr = JSON.parse(rank.value);
        if (Array.isArray(arr) && arr.length) {
          const out = arr.map((t) => {
            const { minSpendCents, ...rest } = t || {};
            return { ...rest, minSpendVnd: conv(Number(minSpendCents) || 0) };
          });
          if (!DRY) await prisma.setting.update({ where: { key: "discord_rank_tiers" }, data: { value: JSON.stringify(out) } });
          console.log(`OK setting discord_rank_tiers: ${arr.length} bậc, minSpendCents -> minSpendVnd ×260`);
        } else console.log("OK setting discord_rank_tiers (rỗng — không đổi)");
      } catch { console.log("WARN discord_rank_tiers không parse được — bỏ qua"); }
    }
    await mark("vnd_mig_settings");
  } else console.log("SKIP settings (đã xong)");

  // Phiên mua trực tiếp đang PENDING (số cent cũ trong snapshot) -> EXPIRE, không quy đổi.
  if (!DRY) {
    const expired = await prisma.purchasePayment.updateMany({ where: { status: "PENDING" }, data: { status: "EXPIRED" } });
    console.log(`OK purchasePayment PENDING -> EXPIRED: ${expired.count} phiên`);
  }

  await mark("vnd_migration_v1");
  console.log("MIGRATION VNĐ HOÀN TẤT.");
}

main()
  .catch((e) => { console.error("MIGRATION LỖI:", e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });

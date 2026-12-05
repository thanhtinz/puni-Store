import "./test-bootstrap";
/**
 * Test kênh thống kê shop Discord (lệnh Tín 2026-11-21): parse/format
 * giờ, ma trận mở/đóng cửa (kể cả qua nửa đêm + 24/7 + mốc biên), dựng
 * tên 6 kênh, và số liệu thật từ DB (đã bán đúng định nghĩa catalog,
 * đơn huỷ không tính).
 * Chạy: DATABASE_URL=... npx tsx scripts/test-discord-stats.ts
 */
import { prisma } from "../src/lib/db";
import { parseHm, formatHm12, isOpenNow, statChannelNames, getShopStats, statConfigOf, parseStatLabels, statLabelError, STAT_DEFAULT_LABELS, type StatConfig } from "../src/lib/discord-stats";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
};

async function main() {
  /* ---------- GIỜ: parse + format ---------- */
  ok("parse 08:00 = 480", parseHm("08:00") === 480);
  ok("parse 00:00 = 0", parseHm("00:00") === 0);
  ok("parse 23:59 = 1439", parseHm("23:59") === 1439);
  ok("parse sai định dạng -> null", parseHm("8h") === null && parseHm("24:00") === null && parseHm("") === null);
  ok("format 480 = 8:00 AM", formatHm12(480) === "8:00 AM", formatHm12(480));
  ok("format 0 = 12:00 AM", formatHm12(0) === "12:00 AM", formatHm12(0));
  ok("format 720 = 12:00 PM", formatHm12(720) === "12:00 PM", formatHm12(720));
  ok("format 1305 = 9:45 PM", formatHm12(1305) === "9:45 PM", formatHm12(1305));

  /* ---------- MỞ/ĐÓNG CỬA ---------- */
  // Khung thường 08:00–22:00
  ok("08-22: 07:59 đóng", !isOpenNow(480, 1320, 479));
  ok("08-22: 08:00 mở (mốc mở)", isOpenNow(480, 1320, 480));
  ok("08-22: 21:59 mở", isOpenNow(480, 1320, 1319));
  ok("08-22: 22:00 đóng (mốc đóng độc quyền)", !isOpenNow(480, 1320, 1320));
  // Mẫu của Tín: 08:00–00:00 (đóng lúc nửa đêm)
  ok("08-00: 23:59 mở", isOpenNow(480, 0, 1439));
  ok("08-00: 00:00 đóng", !isOpenNow(480, 0, 0));
  ok("08-00: 07:59 đóng", !isOpenNow(480, 0, 479));
  // Ca đêm 22:00–02:00
  ok("22-02: 23:00 mở", isOpenNow(1320, 120, 1380));
  ok("22-02: 01:59 mở", isOpenNow(1320, 120, 119));
  ok("22-02: 02:00 đóng", !isOpenNow(1320, 120, 120));
  ok("22-02: 12:00 đóng", !isOpenNow(1320, 120, 720));
  // 24/7
  ok("open==close = mở 24/7", isOpenNow(0, 0, 0) && isOpenNow(480, 480, 300));

  /* ---------- TÊN KÊNH ---------- */
  const cfg: StatConfig = { open: "08:00", close: "00:00", roleId: "r1", categoryId: "c1", channels: {}, labels: parseStatLabels("") };
  const stats = { customers: 1985, sold: 342, reviews: 57 };
  const day = statChannelNames(cfg, stats, true, 600); // 10:00 VN
  ok("tên khách hàng", day.customers === "Khách hàng: 1985", day.customers);
  ok("tên giờ mở (đúng mẫu ảnh)", day.open === "Open: 8:00 AM - 12:00 AM", day.open);
  ok("tên trạng thái mở", day.status === "Trạng thái: Đang mở cửa", day.status);
  ok("tên đã bán", day.sold === "Đã bán: 342", day.sold);
  ok("tên đánh giá", day.reviews === "Đánh giá: 57", day.reviews);
  ok("tên nhân viên trực", day.staff === "Nhân viên: Đang trực ca", day.staff);
  const night = statChannelNames(cfg, stats, false, 180); // 03:00 VN
  ok("đêm: đóng cửa", night.status === "Trạng thái: Đang đóng cửa", night.status);
  ok("đêm: nhân viên nghỉ", night.staff === "Nhân viên: Đang nghỉ ngơi", night.staff);

  /* ---------- NHÃN KÊNH (sửa ở dashboard, setting discord_stat_labels) ---------- */
  ok("nhãn mặc định đúng mẫu cũ", JSON.stringify(parseStatLabels("")) === JSON.stringify(STAT_DEFAULT_LABELS));
  ok("nhãn rác -> mặc định", parseStatLabels("not-json").sold === "Đã bán" && parseStatLabels("{}").staff === "Nhân viên");
  const customLabels = { customers: "Tổng khách", open: "Giờ mở", status: "Tình trạng", sold: "Doanh số", reviews: "Nhận xét", staff: "Trực ca" };
  const cfgCustom: StatConfig = { ...cfg, labels: customLabels };
  const dayCustom = statChannelNames(cfgCustom, stats, true, 600);
  ok("nhãn mới: khách", dayCustom.customers === "Tổng khách: 1985", dayCustom.customers);
  ok("nhãn mới: giờ mở", dayCustom.open === "Giờ mở: 8:00 AM - 12:00 AM", dayCustom.open);
  ok("nhãn mới: trạng thái", dayCustom.status === "Tình trạng: Đang mở cửa", dayCustom.status);
  ok("nhãn mới: đã bán", dayCustom.sold === "Doanh số: 342", dayCustom.sold);
  ok("nhãn mới: đánh giá", dayCustom.reviews === "Nhận xét: 57", dayCustom.reviews);
  ok("nhãn mới: nhân viên", dayCustom.staff === "Trực ca: Đang trực ca", dayCustom.staff);
  const nightCustom = statChannelNames(cfgCustom, stats, false, 180);
  ok("nhãn mới: đêm đóng cửa + nghỉ", nightCustom.status === "Tình trạng: Đang đóng cửa" && nightCustom.staff === "Trực ca: Đang nghỉ ngơi");
  ok("kiểm nhãn: rỗng bị lỗi", statLabelError("sold", "  ") !== null);
  ok("kiểm nhãn: ghép vừa đủ 100 ký tự thì qua", statLabelError("customers", "x".repeat(83)) === null);
  ok("kiểm nhãn: ghép vượt 100 ký tự thì lỗi", statLabelError("customers", "x".repeat(84)) !== null);
  ok("kiểm nhãn: kênh giờ mở chừa chỗ cho khung giờ", statLabelError("open", "x".repeat(79)) === null && statLabelError("open", "x".repeat(80)) !== null);

  /* ---------- CẤU HÌNH ---------- */
  const c2 = statConfigOf({ discord_stat_open: "09:30", discord_stat_close: "21:00", discord_stat_role: "r9", discord_stat_category: "cat", discord_stat_channels: "{\"sold\":\"123\"}" });
  ok("statConfigOf đọc đủ", c2.open === "09:30" && c2.close === "21:00" && c2.roleId === "r9" && c2.channels.sold === "123");
  const c3 = statConfigOf({});
  ok("statConfigOf mặc định 08:00–00:00", c3.open === "08:00" && c3.close === "00:00" && c3.roleId === "");
  const c4 = statConfigOf({ discord_stat_labels: JSON.stringify({ sold: "Doanh số", customers: "" }) });
  ok("statConfigOf đọc nhãn, ô rỗng lùi về mặc định", c4.labels.sold === "Doanh số" && c4.labels.customers === "Khách hàng" && c4.labels.staff === "Nhân viên");

  /* ---------- SỐ LIỆU TỪ DB ---------- */
  const cat = await prisma.premiumCategory.findFirst();
  const variant = await prisma.premiumVariant.findFirst({ where: { active: true } });
  if (!cat || !variant) throw new Error("seed thiếu category/variant");
  const before = await getShopStats();
  const suffix = Date.now().toString(36);
  const user = await prisma.user.create({
    data: { username: `stat_${suffix}`, email: `stat_${suffix}@example.com`, passwordHash: "x", apiKey: `kstat${suffix}`, depositCode: `S${suffix}`.slice(0, 6).toUpperCase(), refCode: `R${suffix}`.toUpperCase() } as any,
  });
  const mk = async (status: string) => {
    const o = await prisma.premiumOrder.create({ data: { code: "TMP", userId: user.id, variantId: variant.id, quantity: 1, total: 100, status: status as any, source: "WEB" } });
    return prisma.premiumOrder.update({ where: { id: o.id }, data: { code: `PRE${o.id}` } });
  };
  const o1 = await mk("DELIVERED");
  const o2 = await mk("CANCELED");
  const o3 = await mk("PAID");
  const rv = await prisma.premiumReview.create({ data: { userId: user.id, productId: variant.productId, rating: 5, content: "test stat" } });
  const after = await getShopStats();
  ok("khách hàng +1", after.customers === before.customers + 1, `${before.customers}->${after.customers}`);
  ok("đã bán +2 (DELIVERED+PAID, CANCELED không tính)", after.sold === before.sold + 2, `${before.sold}->${after.sold}`);
  ok("đánh giá +1", after.reviews === before.reviews + 1, `${before.reviews}->${after.reviews}`);

  await prisma.premiumReview.delete({ where: { id: rv.id } }).catch(() => {});
  await prisma.premiumOrder.deleteMany({ where: { id: { in: [o1.id, o2.id, o3.id] } } });
  await prisma.user.delete({ where: { id: user.id } }).catch(() => {});

  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  if (fail > 0) process.exit(1);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });

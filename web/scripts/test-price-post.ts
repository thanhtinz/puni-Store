// Test "Đăng giá lên Discord" phía WEB (Tín lệnh 2026-12-04 11:04
// + chỉnh 11:08/11:11/11:12) — chạy: npx tsx scripts/test-price-post.ts
// Chứng minh phần THUẦN của src/lib/price-post.ts:
//  (1) chiết quyền lợi từ text dạng danh sách -> benefits; văn
//      xuôi -> [] (không bịa quyền lợi). Từ 2026-12-05 nguồn
//      benefits của 2 builder Premium = THÔNG TIN GÓI RIÊNG của
//      từng gói (variant.detail) — KHÔNG còn suy từ mô tả sản
//      phẩm; gói không điền -> tin không có khối "Gói bao gồm".
//  (2) builders 4 họ: dòng giá đúng dữ kiện; ảnh map đúng cơ chế
//      (logo vuông -> icon, bìa -> banner; 1 ảnh dùng cả 2 vị
//      trí; catalog bot/Boost chưa có trường ảnh -> để trống);
//  (3) computeChannelPerms: thuật toán quyền Discord — @everyone
//      deny bị role allow cứu, member overwrite thắng role, kênh
//      khoá riêng thì mất quyền.
// KHÔNG chạm DB/Discord.
import assert from "node:assert/strict";
import {
  absolutizePricePostImages,
  buildBoostPayload,
  buildDecorPayload,
  buildPremiumBotPayload,
  buildPremiumWebPayload,
  computeChannelPerms,
  extractBenefitLines,
  parseHexColor,
  stripHtmlText,
} from "../src/lib/price-post";

async function main(): Promise<void> {
  // (1) extractBenefitLines + stripHtmlText
  assert.deepEqual(
    extractBenefitLines("- Nâng chính chủ\n- Bảo hành toàn thời gian\n- Giao ngay 2-5 phút"),
    ["Nâng chính chủ", "Bảo hành toàn thời gian", "Giao ngay 2-5 phút"],
    "mô tả dạng danh sách -> benefits",
  );
  assert.deepEqual(
    extractBenefitLines("Đây là một đoạn mô tả xuôi rất dài về sản phẩm, không phải danh sách quyền lợi."),
    [],
    "văn xuôi 1 dòng -> không có benefits (không bịa)",
  );
  assert.deepEqual(extractBenefitLines(null), []);
  assert.equal(stripHtmlText("<p>Xin <b>chào</b></p><p>Dòng 2</p>", 100), "Xin chào\nDòng 2");
  assert.equal(parseHexColor("#7c3aed"), 0x7c3aed);
  assert.equal(parseHexColor("không phải màu"), null);
  console.log("PASS price-post-web: chiết quyền lợi + bóc HTML + màu");


  // (2a) Premium catalog bot: giá theo gói, không ảnh (chưa có trường ảnh).
  // Benefits lấy từ THÔNG TIN GÓI RIÊNG của từng gói đang bán
  // (luật 2026-12-05) — dòng gạch đầu dòng trong MÔ TẢ SẢN PHẨM
  // không còn lọt vào khối "Gói bao gồm" nữa.
  const bot = buildPremiumBotPayload(
    {
      name: "Spotify Premium",
      description: "- Dòng mô tả sản phẩm một\n- Dòng mô tả sản phẩm hai",
      categoryName: "Âm nhạc",
    },
    [
      { name: "1 tháng", priceVnd: 35000, active: true, detail: "<p>Nghe nhạc không quảng cáo</p><p>Tải nhạc offline</p>" },
      { name: "12 tháng", priceVnd: 299000, active: true, detail: null },
      { name: "Gói ẩn", priceVnd: 1, active: false, detail: "<p>Dòng của gói ẩn không được lên</p><p>Dòng hai của gói ẩn</p>" },
    ],
  );
  assert.equal(bot.title, "Spotify Premium");
  assert.equal(bot.priceLines.length, 2, "gói ẩn không lên tin");
  assert.equal(bot.priceLines[0].priceText, "35.000đ");
  assert.deepEqual(bot.benefits, ["Nghe nhạc không quảng cáo", "Tải nhạc offline"], "benefits = thông tin gói riêng, không phải mô tả sản phẩm");
  assert.equal(bot.description, null, "có benefits -> mô tả thường để trống");
  assert.equal(bot.iconUrl, null);
  assert.equal(bot.imageUrl, null);

  // (2a2) Không gói nào điền thông tin gói -> KHÔNG có khối
  // "Gói bao gồm" dù mô tả sản phẩm có dạng danh sách; mô tả
  // chuyển thành đoạn giới thiệu thường.
  const botNoInfo = buildPremiumBotPayload(
    {
      name: "Spotify Premium",
      description: "- Nghe nhạc không quảng cáo\n- Tải nhạc offline",
      categoryName: "Âm nhạc",
    },
    [{ name: "1 tháng", priceVnd: 35000, active: true }],
  );
  assert.deepEqual(botNoInfo.benefits, [], "gói không điền thông tin -> không có khối Gói bao gồm");
  assert.equal(botNoInfo.description, "- Nghe nhạc không quảng cáo\n- Tải nhạc offline");

  // (2b) Premium web: logo -> icon, bìa -> banner; chỉ 1 ảnh -> dùng cả 2.
  // Benefits cũng từ thông tin gói riêng (detail của gói), mô tả
  // sản phẩm dạng danh sách KHÔNG còn là nguồn (luật 2026-12-05).
  const web = buildPremiumWebPayload(
    {
      name: "CapCut Pro",
      tagline: "Dựng video chuyên nghiệp",
      description: "<ul><li>Dòng mô tả sản phẩm A</li><li>Dòng mô tả sản phẩm B</li></ul>",
      color: "#3178fc",
      imageUrl: "https://cdn.example.com/capcut-banner.png",
      logoUrl: "https://cdn.example.com/capcut-logo.png",
    },
    [{ name: "1 tháng", price: 79000, active: true, detail: "<ul><li>Xuất 4K không watermark</li><li>Kho hiệu ứng Pro</li></ul>" }],
  );
  assert.equal(web.iconUrl, "https://cdn.example.com/capcut-logo.png");
  assert.equal(web.imageUrl, "https://cdn.example.com/capcut-banner.png");
  assert.deepEqual(web.benefits, ["Xuất 4K không watermark", "Kho hiệu ứng Pro"]);
  assert.equal(web.color, 0x3178fc);
  const webOneImg = buildPremiumWebPayload(
    {
      name: "SP một ảnh",
      tagline: null,
      description: null,
      color: null,
      imageUrl: null,
      logoUrl: "https://cdn.example.com/only.png",
    },
    [{ name: "Gói", price: 1000, active: true }],
  );
  assert.equal(webOneImg.iconUrl, "https://cdn.example.com/only.png");
  assert.equal(webOneImg.imageUrl, "https://cdn.example.com/only.png", "1 ảnh dùng cho cả 2 vị trí");

  // (2c) Boost: mốc nhỏ nhất/24/lớn nhất mỗi thời hạn + đơn giá/boost từ gói 2
  const boost = buildBoostPayload(
    [
      { id: 1, name: "2 boost · 1 tháng", boosts: 2, months: 1, priceVnd: 15000, sort: 1, active: true },
      { id: 2, name: "24 boost · 1 tháng", boosts: 24, months: 1, priceVnd: 180000, sort: 2, active: true },
      { id: 3, name: "200 boost · 1 tháng", boosts: 200, months: 1, priceVnd: 1500000, sort: 3, active: true },
      { id: 4, name: "2 boost · 3 tháng", boosts: 2, months: 3, priceVnd: 35000, sort: 4, active: true },
      { id: 5, name: "24 boost · 3 tháng", boosts: 24, months: 3, priceVnd: 420000, sort: 5, active: true },
    ],
    null,
  );
  assert.equal(boost.title, "Boost Discord");
  assert.equal(boost.priceLines.length, 5, "1 tháng 3 mốc + 3 tháng 2 mốc");
  assert.ok(boost.note?.includes("7.500đ/boost (1 tháng)"), "đơn giá 1 tháng từ gói 2 boost");
  assert.ok(boost.note?.includes("17.500đ/boost (3 tháng)"), "đơn giá 3 tháng từ gói 2 boost");
  assert.equal(boost.iconUrl, null);

  // (2d) Decor: bìa bộ dùng cho cả icon + banner
  const decor = buildDecorPayload(
    { name: "Bộ Anime", bannerUrl: "https://cdn.example.com/anime.png" },
    { productCount: 42, minPrice: 29000, maxPrice: 99000 },
  );
  assert.equal(decor.iconUrl, "https://cdn.example.com/anime.png");
  assert.equal(decor.imageUrl, "https://cdn.example.com/anime.png");
  assert.equal(decor.priceLines[0].priceText, "29.000đ – 99.000đ");
  console.log("PASS price-post-web: builders 4 họ (giá + ảnh + quyền lợi đúng cơ chế)");
  // (1b) absolutize ảnh: đường dẫn tương đối của ảnh upload -> https tuyệt đối
  const abs = absolutizePricePostImages(
    { ...web, iconUrl: "/api/activity/pimg/abc.png", imageUrl: "https://cdn.example.com/x.png" },
    "https://punistore.com/",
  );
  assert.equal(abs.iconUrl, "https://punistore.com/api/activity/pimg/abc.png");
  assert.equal(abs.imageUrl, "https://cdn.example.com/x.png");
  const absBad = absolutizePricePostImages({ ...web, iconUrl: "javascript:alert(1)", imageUrl: "http://insecure.example.com/a.png" }, "");
  assert.equal(absBad.iconUrl, null);
  assert.equal(absBad.imageUrl, null, "http thường bị bỏ (Discord cần https)");
  console.log("PASS price-post-web: absolutize URL ảnh cho Discord");


  // (3) computeChannelPerms — chữ ký thật của lib
  const VIEW = BigInt(1) << BigInt(10);
  const SEND = BigInt(1) << BigInt(11);
  const base = {
    guildId: "g1",
    botUserId: "bot1",
    botRoleIds: ["r-staff"],
    roles: [
      { id: "g1", permissions: (VIEW | SEND).toString() },
      { id: "r-staff", permissions: "0" },
    ],
    overwrites: [] as { id: string; type: number; allow: string; deny: string }[],
  };
  const open = computeChannelPerms(base);
  assert.equal(open.view && open.send, true, "kênh mở -> xem + đăng được");
  const roleDenied = computeChannelPerms({
    ...base,
    overwrites: [{ id: "r-staff", type: 0, allow: "0", deny: SEND.toString() }],
  });
  assert.equal(roleDenied.view, true);
  assert.equal(roleDenied.send, false, "role của bot bị deny gửi -> mất quyền gửi");
  const everyoneDeniedRoleAllowed = computeChannelPerms({
    ...base,
    overwrites: [
      { id: "g1", type: 0, allow: "0", deny: SEND.toString() },
      { id: "r-staff", type: 0, allow: SEND.toString(), deny: "0" },
    ],
  });
  assert.equal(everyoneDeniedRoleAllowed.send, true, "everyone deny nhưng role allow -> vẫn gửi được");
  const memberDenied = computeChannelPerms({
    ...base,
    overwrites: [{ id: "bot1", type: 1, allow: "0", deny: (VIEW | SEND).toString() }],
  });
  assert.equal(memberDenied.view, false, "overwrite riêng của bot thắng tất cả");
  const viewOnlyEveryone = computeChannelPerms({
    ...base,
    roles: [
      { id: "g1", permissions: VIEW.toString() },
      { id: "r-staff", permissions: "0" },
    ],
  });
  assert.equal(viewOnlyEveryone.send, false, "nền everyone không có SEND -> không gửi được");
  console.log("PASS price-post-web: thuật toán quyền kênh Discord");

  console.log("ALL PASS test-price-post");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

// Test FLASH SALE phía BOT (khôi phục nhận biết flash cho các bề
// mặt Discord — cơ chế của web, bot chỉ đọc DB web để hiển thị):
// chạy: npx tsx tests/flash.test.ts
// Chứng minh: (1) lõi thuần flash-core khớp công thức web — áp %
// trên giá 1 đơn vị, làm tròn, tối thiểu 1đ; phạm vi sản phẩm
// theo JSON productIds (hỏng/rỗng = áp toàn bộ); trần % theo
// Setting (không parse được -> 90); (2) tin đăng giá: payload giá
// gốc được viết lại thành giá đã giảm + ghi chú đợt (tên + % +
// giờ kết thúc) khi job có dep tra flash; không khớp tên gói ->
// giữ nguyên; không có dep -> đăng giá gốc như cũ; (3) catalog
// hợp nhất: hàm tính % theo sản phẩm từ deal (phần DB của
// listWebCatalog được phủ bằng lõi thuần ở đây; đường đọc DB web
// thật kiểm ở bước deploy bằng log/giá trị đối chiếu).
import * as assert from "assert";

async function main(): Promise<void> {
  const flash = await import("../src/lib/flash-core");

  // --- (1) công thức áp giá của web ---
  assert.strictEqual(flash.applyFlashAmount(100_000, 30), 70_000);
  assert.strictEqual(flash.applyFlashAmount(79_000, 30), 55_300);
  assert.strictEqual(flash.applyFlashAmount(99_999, 33), 66_999, "làm tròn như web: round(99999*0.67)");
  assert.strictEqual(flash.applyFlashAmount(100_000, 0), 100_000, "0% giữ nguyên");
  assert.strictEqual(flash.applyFlashAmount(1_000, 100), 1, "giảm 100% vẫn tối thiểu 1đ như web");
  console.log("PASS flash-core: applyFlashAmount khớp công thức web");

  // --- phạm vi sản phẩm (idsInclude của web) ---
  assert.strictEqual(flash.flashAppliesToProduct(null, 5), true, "null = áp toàn bộ");
  assert.strictEqual(flash.flashAppliesToProduct("", 5), true);
  assert.strictEqual(flash.flashAppliesToProduct("[]", 5), true, "mảng rỗng = áp toàn bộ");
  assert.strictEqual(flash.flashAppliesToProduct("[5, 9]", 5), true);
  assert.strictEqual(flash.flashAppliesToProduct("[9]", 5), false);
  assert.strictEqual(flash.flashAppliesToProduct("{hỏng", 5), true, "JSON hỏng = áp toàn bộ như web");
  assert.strictEqual(flash.flashAppliesToProduct("\"x\"", 5), true, "không phải mảng = áp toàn bộ như web");
  console.log("PASS flash-core: flashAppliesToProduct đúng ngữ nghĩa idsInclude của web");

  // --- trần % ---
  assert.strictEqual(flash.clampFlashPercent(50, "90"), 50);
  assert.strictEqual(flash.clampFlashPercent(95, "90"), 90, "vượt trần bị kẹp");
  assert.strictEqual(flash.clampFlashPercent(95, null), 90, "thiếu Setting -> mặc định 90 như web");
  assert.strictEqual(flash.clampFlashPercent(95, "abc"), 90, "Setting hỏng -> mặc định 90 như web");
  assert.strictEqual(flash.clampFlashPercent(95, "120"), 95, "trần trên 100 bị kẹp về 100 trước");
  assert.strictEqual(flash.clampFlashPercent(10, "0"), 0, "trần 0 = tắt giảm");
  console.log("PASS flash-core: clampFlashPercent khớp getActiveFlashSale của web");

  // --- % theo sản phẩm từ 1 deal ---
  const deal = { name: "Cuối tuần", percent: 20, endsAt: new Date("2026-12-06T16:00:00Z"), productIds: "[12]" };
  assert.strictEqual(flash.flashPercentForProduct(deal, 12), 20);
  assert.strictEqual(flash.flashPercentForProduct(deal, 13), 0);
  assert.strictEqual(flash.flashPercentForProduct(null, 12), 0);
  console.log("PASS flash-core: flashPercentForProduct");

  // --- (2) tin đăng giá gắn flash ---
  const core = await import("../src/lib/price-post-core");
  const payload = core.parsePricePostPayload(
    JSON.stringify({
      title: "CapCut Pro",
      priceLines: [
        { label: "1 tháng", priceText: "79.000đ" },
        { label: "1 năm", priceText: "499.000đ" },
      ],
      note: "Giá áp dụng tại Puni Store",
    }),
  );
  assert.ok(payload);
  const enriched = core.applyFlashToPricePostPayload(payload!, {
    percent: 30,
    saleName: "Flash cuối tuần",
    endsAt: new Date("2026-12-06T16:00:00Z"), // 23:00 giờ VN
    variantPrices: [
      { name: "1 tháng", price: 79_000 },
      { name: "1 năm", price: 499_000 },
    ],
  });
  assert.ok(enriched.priceLines[0].priceText.includes("55.300đ"), "dòng giá phải là giá đã giảm 30%");
  assert.ok(enriched.priceLines[0].priceText.includes("Flash −30%"), "dòng giá phải ghi % flash");
  assert.ok(enriched.priceLines[0].priceText.includes("gốc 79.000đ"), "dòng giá phải giữ giá gốc");
  assert.ok(enriched.priceLines[1].priceText.includes("349.300đ"), "gói 1 năm giảm đúng 30%");
  assert.ok(enriched.note!.startsWith("⚡ FLASH SALE"), "note mở đầu bằng dòng flash");
  assert.ok(enriched.note!.includes("Flash cuối tuần") && enriched.note!.includes("30%"), "note có tên đợt + %");
  assert.ok(enriched.note!.includes("23:00"), "note có giờ kết thúc theo giờ VN");
  assert.ok(enriched.note!.includes("Giá áp dụng tại Puni Store"), "note cũ vẫn giữ sau dòng flash");
  const view = core.buildPricePostView(enriched);
  assert.ok(view.priceText.includes("55.300đ"), "view đăng lên Discord có giá flash");
  assert.ok(view.bodyText.includes("FLASH SALE"), "view có ghi chú đợt flash");
  console.log("PASS price-post flash: payload -> view có giá đã giảm + ghi chú đợt");

  // Không khớp tên gói nào -> giữ nguyên payload (không gắn nhãn sai)
  const untouched = core.applyFlashToPricePostPayload(payload!, {
    percent: 30,
    saleName: "X",
    endsAt: new Date(),
    variantPrices: [{ name: "Gói khác hẳn", price: 1_000 }],
  });
  assert.strictEqual(untouched, payload, "không khớp gói nào -> trả nguyên payload");
  const zeroPct = core.applyFlashToPricePostPayload(payload!, {
    percent: 0,
    saleName: "X",
    endsAt: new Date(),
    variantPrices: [{ name: "1 tháng", price: 79_000 }],
  });
  assert.strictEqual(zeroPct, payload, "0% -> trả nguyên payload");
  console.log("PASS price-post flash: fail-soft khi không khớp gói / 0%");

  // --- (2b) luồng job: có dep tra flash thì tin gửi đi mang giá flash ---
  const lib = await import("../src/lib/price-post");
  const store = new Map<string, any>();
  const jobRow = {
    id: "jobF1",
    kind: "PREMIUM_WEB",
    productRef: "12",
    channelId: "999",
    payload: JSON.stringify({
      title: "CapCut Pro",
      priceLines: [{ label: "1 tháng", priceText: "79.000đ" }],
    }),
    status: "PENDING",
    attempts: 0,
  };
  store.set("jobF1", { ...jobRow });
  const fakeDb: any = {
    pricePostJob: {
      update: async ({ where, data }: any) => {
        const row = store.get(where.id);
        Object.assign(row, data);
        return row;
      },
    },
  };
  const sentViews: any[] = [];
  const sendPost = async (_channelId: string, v: unknown) => {
    sentViews.push(v);
    return { messageId: "msg-f1" };
  };
  await lib.processOnePricePostJob(fakeDb, jobRow as any, {
    assertCanPost: async () => {},
    sendPost,
    fetchFlashDeal: async () => ({
      percent: 30,
      saleName: "Flash cuối tuần",
      endsAt: new Date("2026-12-06T16:00:00Z"),
      variantPrices: [{ name: "1 tháng", price: 79_000 }],
    }),
  });
  assert.strictEqual(sentViews.length, 1);
  assert.ok(sentViews[0].priceText.includes("55.300đ"), "tin gửi đi phải mang giá flash");
  assert.ok(sentViews[0].bodyText.includes("FLASH SALE"), "tin gửi đi phải có ghi chú flash");
  assert.strictEqual(store.get("jobF1").status, "DONE");

  // Không có dep tra flash (hành vi cũ) -> giá gốc
  store.set("jobF2", { ...jobRow, id: "jobF2", status: "PENDING" });
  const sentViews2: any[] = [];
  await lib.processOnePricePostJob(fakeDb, { ...jobRow, id: "jobF2", status: "PENDING" } as any, {
    assertCanPost: async () => {},
    sendPost: async (_c: string, v: unknown) => {
      sentViews2.push(v);
      return { messageId: "msg-f2" };
    },
  });
  assert.ok(sentViews2[0].priceText.includes("79.000đ"), "không có dep -> giá gốc");
  assert.ok(!sentViews2[0].priceText.includes("Flash"), "không có dep -> không nhãn flash");

  // Dep tra flash văng lỗi -> vẫn đăng giá gốc (fail-soft trong processOne đã bắt ở tầng gọi;
  // ở đây dep trả null mô phỏng lỗi đã được nuốt ở poller)
  store.set("jobF3", { ...jobRow, id: "jobF3", status: "PENDING" });
  const sentViews3: any[] = [];
  await lib.processOnePricePostJob(fakeDb, { ...jobRow, id: "jobF3", status: "PENDING" } as any, {
    assertCanPost: async () => {},
    sendPost: async (_c: string, v: unknown) => {
      sentViews3.push(v);
      return { messageId: "msg-f3" };
    },
    fetchFlashDeal: async () => null,
  });
  assert.ok(sentViews3[0].priceText.includes("79.000đ"), "deal null -> giá gốc");
  console.log("PASS price-post flash: luồng job gắn flash qua dep, vắng dep/deal -> giá gốc");

  console.log("ALL PASS flash");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

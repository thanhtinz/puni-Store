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
  const deal = { id: 7, name: "Cuối tuần", percent: 20, endsAt: new Date("2026-12-06T16:00:00Z"), productIds: "[12]", limitsJson: null };
  assert.strictEqual(flash.flashPercentForProduct(deal, 12), 20);
  assert.strictEqual(flash.flashPercentForProduct(deal, 13), 0);
  assert.strictEqual(flash.flashPercentForProduct(null, 12), 0);
  console.log("PASS flash-core: flashPercentForProduct");

  // --- GIỚI HẠN LƯỢT SALE (Tín lệnh 2026-12-05): parse + remaining + % kèm lượt ---
  const limits = flash.parseFlashLimits('{"12": 3, "9": 1}');
  assert.strictEqual(limits.get(12), 3);
  assert.strictEqual(limits.get(9), 1);
  assert.strictEqual(limits.size, 2);
  assert.strictEqual(flash.parseFlashLimits(null).size, 0, "null = không giới hạn");
  assert.strictEqual(flash.parseFlashLimits("").size, 0);
  assert.strictEqual(flash.parseFlashLimits("{hỏng").size, 0, "JSON hỏng = không giới hạn như web");
  assert.strictEqual(flash.parseFlashLimits('{"12": 0, "13": -2, "x": 5}').size, 0, "giới hạn <= 0 / khoá bẩn bị bỏ");
  assert.strictEqual(flash.parseFlashLimits('{"12": 2.9}').get(12), 2, "giới hạn thập phân bị làm tròn xuống như web");
  console.log("PASS flash-core: parseFlashLimits khớp parse của web");

  const dealLimited = { ...deal, limitsJson: '{"12": 2}' };
  assert.strictEqual(flash.flashLimitForProduct(dealLimited, 12), 2);
  assert.strictEqual(flash.flashLimitForProduct(dealLimited, 99), null, "không đặt = không giới hạn");
  assert.strictEqual(flash.flashLimitForProduct(deal, 12), null, "limitsJson null = không giới hạn");
  const usage0 = new Map<number, number>();
  const usage1 = new Map<number, number>([[12, 1]]);
  const usage2 = new Map<number, number>([[12, 2]]);
  const usageOver = new Map<number, number>([[12, 5]]);
  assert.strictEqual(flash.flashRemainingWithUsage(dealLimited, 12, usage0), 2);
  assert.strictEqual(flash.flashRemainingWithUsage(dealLimited, 12, usage1), 1);
  assert.strictEqual(flash.flashRemainingWithUsage(dealLimited, 12, usage2), 0);
  assert.strictEqual(flash.flashRemainingWithUsage(dealLimited, 12, usageOver), 0, "dùng quá vẫn kẹp 0, không âm");
  assert.strictEqual(flash.flashRemainingWithUsage(dealLimited, 99, usage0), 0, "ngoài phạm vi đợt = 0");
  assert.strictEqual(flash.flashRemainingWithUsage(deal, 12, usage2), null, "không giới hạn -> null");
  assert.strictEqual(flash.flashPercentWithUsage(dealLimited, 12, usage1), 20, "còn lượt -> vẫn 20%");
  assert.strictEqual(flash.flashPercentWithUsage(dealLimited, 12, usage2), 0, "hết lượt -> 0% (về giá thường)");
  assert.strictEqual(flash.flashPercentForProduct(dealLimited, 12, usage2), 0, "flashPercentForProduct có usage cũng về 0");
  assert.strictEqual(flash.flashPercentForProduct(dealLimited, 12), 20, "không truyền usage -> giữ hành vi cũ (chưa trừ)");
  console.log("PASS flash-core: giới hạn lượt — remaining + % hết lượt về 0");

  // --- (4) BOARD FLASH SALE: tin COMPONENTS V2 đúng khuôn mẫu đăng giá, sạch chữ "stock" ---
  const boardCore = await import("../src/lib/flash-board-core");
  const boardData = {
    saleId: 7,
    name: "Cuối tuần",
    percent: 20,
    startsAt: new Date("2026-12-05T00:00:00Z"),
    endsAt: new Date("2026-12-06T16:00:00Z"),
    products: [
      { productId: 12, name: "CapCut Pro", basePrice: 100_000, salePrice: 80_000, percent: 20, remaining: 3 },
      { productId: 34, name: "YouTube Premium", basePrice: 30_000, salePrice: 24_000, percent: 20, remaining: null },
    ],
  };
  const boardView = boardCore.buildFlashBoardView(boardData);
  const viewText = JSON.stringify(boardView).toLowerCase();
  assert.ok(!viewText.includes("stock"), "board KHÔNG được còn chữ 'stock' ở bất kỳ đâu");
  assert.ok(!viewText.includes("pick"), "board KHÔNG được còn chữ 'pick'");
  // Khuôn V2 của mẫu đăng giá: accent tím thương hiệu dùng chung hằng số
  const pricePostCore = await import("../src/lib/price-post-core");
  assert.strictEqual(boardView.accentColor, pricePostCore.PRICE_POST_ACCENT_COLOR, "accent container = tím thương hiệu của mẫu đăng giá");
  assert.strictEqual(boardView.headerText, "## ⚡ FLASH SALE — Cuối tuần");
  assert.strictEqual(boardView.products.length, 2);
  const capcut = boardView.products[0];
  assert.ok(capcut.nameText.includes("CapCut Pro"));
  assert.ok(capcut.priceText.startsWith("• Giá : "), "dòng giá mở đầu bullet + nhãn như dòng giá của mẫu đăng giá");
  assert.ok(capcut.priceText.includes("`80.000đ`"), "giá sale nằm trong backtick như mẫu");
  assert.ok(capcut.priceText.includes("Flash −20%"), "dòng giá có nhãn Flash −N% như template flash của mẫu");
  assert.ok(capcut.priceText.includes("~~100.000đ~~"), "dòng giá giữ giá gốc gạch ngang");
  assert.ok(capcut.priceText.includes("Còn **3** lượt sale"), "sản phẩm có giới hạn hiện 'Còn X lượt'");
  assert.ok(!("iconUrl" in capcut), "board KHÔNG còn dữ kiện ảnh/thumbnail (Tín bỏ ảnh)");
  const yt = boardView.products[1];
  assert.ok(!yt.priceText.includes("lượt"), "sản phẩm KHÔNG giới hạn không hiện dòng lượt");
  assert.ok(boardView.statusText.includes("**Trạng thái:** Đang diễn ra"), "khối trạng thái hiện Đang diễn ra");
  assert.ok(boardView.statusText.includes("⚡ **Giảm:** 20%"), "dòng Giảm mang icon ⚡ như dòng flash của mẫu đăng giá");
  assert.ok(boardView.statusText.includes("**Thời gian:**"), "có dòng Thời gian");
  assert.deepStrictEqual(
    boardView.buttonRows.flat().map((b) => b.customId),
    ["flash:buy:12", "flash:buy:34"],
    "mỗi sản phẩm 1 nút flash:buy:<id>",
  );
  assert.strictEqual(boardView.buttonRows.flat().find((b) => b.customId === "flash:buy:12")?.label, "CapCut Pro");
  assert.deepStrictEqual(
    boardView.buttonRows.flat()[0].emoji,
    boardCore.FLASH_BOARD_BUTTON_EMOJI,
    "nút mua mang đúng custom emoji của board",
  );
  assert.strictEqual(
    boardView.buttonRows.flat()[0].emoji.id,
    "1573586806744555582",
    "icon nút mua = custom emoji 'muahang' của guild — bộ icon cũ của shop (nút Mua hàng panel ticket), KHÔNG phải emoji unicode 🛒 như tin đăng giá",
  );
  assert.strictEqual(boardView.buttonRows.flat()[0].emoji.name, "muahang");
  assert.ok(boardCore.flashBoardComponentCount(boardView) <= boardCore.FLASH_BOARD_V2_MAX_COMPONENTS, "tổng component trong trần V2");
  assert.strictEqual(boardCore.parseFlashBuyCustomId("flash:buy:12"), 12);
  assert.strictEqual(boardCore.parseFlashBuyCustomId("flash:buy:0"), null);
  assert.strictEqual(boardCore.parseFlashBuyCustomId("tkp:open:2:2"), null, "nút panel không bị nhận nhầm");
  assert.strictEqual(boardCore.parseFlashBuyCustomId("stock:pick:1"), null);
  const fp1 = boardCore.flashBoardFingerprint(boardView);
  const fp2 = boardCore.flashBoardFingerprint(boardCore.buildFlashBoardView(boardData));
  assert.strictEqual(fp1, fp2, "vân tay ổn định với cùng dữ kiện");
  const fp3 = boardCore.flashBoardFingerprint(
    boardCore.buildFlashBoardView({ ...boardData, products: [{ ...boardData.products[0], remaining: 2 }, boardData.products[1]] }),
  );
  assert.notStrictEqual(fp1, fp3, "lượt còn lại đổi -> vân tay đổi (board phải sửa)");
  const ended = boardCore.buildFlashBoardEndedView({ id: 7, name: "Cuối tuần", percent: 20, startsAt: boardData.startsAt, endsAt: boardData.endsAt });
  assert.ok(ended.statusText.includes("**Trạng thái:** Đã kết thúc"));
  assert.strictEqual(ended.buttonRows.length, 0, "board kết thúc không còn nút");
  assert.strictEqual(ended.products.length, 0, "board kết thúc không còn section sản phẩm");
  assert.ok(!JSON.stringify(ended).toLowerCase().includes("stock"), "board kết thúc cũng sạch chữ 'stock'");
  // Trần component: 25 sản phẩm -> board cắt bớt + ghi chú, tổng vẫn <= 40
  const manyData = {
    ...boardData,
    products: Array.from({ length: 25 }, (_, i) => ({
      productId: 100 + i,
      name: `Sản phẩm ${i + 1}`,
      basePrice: 100_000,
      salePrice: 80_000,
      percent: 20,
      remaining: null,
    })),
  };
  const manyView = boardCore.buildFlashBoardView(manyData);
  assert.ok(manyView.products.length < 25, "quá ngân sách component -> cắt bớt sản phẩm");
  assert.ok(boardCore.flashBoardComponentCount(manyView) <= boardCore.FLASH_BOARD_V2_MAX_COMPONENTS, "board cắt vẫn trong trần 40 component");
  assert.ok(manyView.noteText.includes("sản phẩm nữa"), "board cắt có ghi chú số sản phẩm còn lại");
  assert.strictEqual(
    manyView.buttonRows.flat().length,
    manyView.products.length,
    "nút chỉ dựng cho sản phẩm còn hiển thị",
  );
  console.log("PASS flash-board-core: khuôn Components V2 như mẫu đăng giá (dòng giá bullet + backtick, ⚡ dòng giảm, nút trong container), sạch chữ stock/pick, nút flash:buy + icon giỏ, 'Còn X lượt' đúng luật, vân tay nhạy lượt, trần component V2");

  // --- (4b) payload discord.js của board: ĐÚNG 1 container V2, nút TRONG container, KHÔNG section/thumbnail/embed ---
  const boardLib = await import("../src/lib/flash-board");
  const boardComponents = boardLib.buildFlashBoardComponents(boardView);
  assert.strictEqual(boardComponents.length, 1, "tin board chỉ gồm đúng 1 container (nút đã vào trong)");
  const containerJson = boardComponents[0].toJSON() as any;
  assert.strictEqual(containerJson.type, 17, "component đầu là Container (type 17)");
  const payloadJson = JSON.stringify(containerJson);
  assert.ok(!payloadJson.includes('"type":9'), "payload KHÔNG còn Section (type 9)");
  assert.ok(!payloadJson.includes('"type":11'), "payload KHÔNG còn Thumbnail/ảnh (type 11)");
  const innerRows = (containerJson.components as any[]).filter((x) => x.type === 1);
  assert.ok(innerRows.length >= 1, "container chứa ActionRow nút bên trong");
  const innerCustomIds = innerRows.flatMap((r: any) => (r.components as any[]).map((b: any) => b.custom_id));
  assert.ok(innerCustomIds.includes("flash:buy:12"), "nút flash:buy:12 nằm TRONG container");
  assert.ok(innerCustomIds.includes("flash:buy:34"), "nút flash:buy:34 nằm TRONG container");
  assert.ok(!payloadJson.toLowerCase().includes("stock"), "payload sạch chữ 'stock'");
  console.log("PASS flash-board: payload Components V2 — 1 container, nút trong container, không section/thumbnail/embed");

  // --- (5) đồng bộ board qua deps giả: đăng -> giữ nguyên -> sửa khi lượt đổi -> khép khi hết đợt ---
  const board = await import("../src/lib/flash-board");
  const storedB = new Map<string, string>();
  const sentB: Array<{ channelId: string; view: any }> = [];
  const editedB: Array<{ messageId: string; view: any }> = [];
  let currentData: any = boardData;
  let readable = true;
  const depsB: any = {
    getChannelId: async () => "chan-board",
    fetchData: async () => currentData,
    fetchSaleById: async (id: number) => ({ id, name: "Cuối tuần", percent: 20, startsAt: boardData.startsAt, endsAt: boardData.endsAt }),
    dataReadable: async () => readable,
    getStored: async (k: string) => storedB.get(k) ?? null,
    setStored: async (k: string, v: string) => { storedB.set(k, v); },
    fetchMessage: async (_c: string, mid: string) => (storedB.get("flash_board_message_id:7") === mid ? { id: mid } : null),
    editMessage: async (_c: string, mid: string, v: any) => { editedB.push({ messageId: mid, view: v }); },
    sendMessage: async (channelId: string, v: any) => { sentB.push({ channelId, view: v }); return { id: "msg-board-1" }; },
  };
  assert.strictEqual(await board.syncFlashBoard(depsB), "posted");
  assert.strictEqual(sentB.length, 1);
  assert.strictEqual(await board.syncFlashBoard(depsB), "unchanged", "dữ kiện không đổi -> không sửa tin");
  currentData = { ...boardData, products: [{ ...boardData.products[0], remaining: 2 }, boardData.products[1]] };
  assert.strictEqual(await board.syncFlashBoard(depsB), "edited", "lượt đổi -> sửa đúng tin cũ");
  assert.strictEqual(editedB.length, 1);
  currentData = null;
  assert.strictEqual(await board.syncFlashBoard(depsB), "ended", "hết đợt -> khép board");
  assert.strictEqual(editedB.length, 2);
  assert.strictEqual(editedB[1].view.ended, true, "tin khép là trạng thái kết thúc, không nút");
  assert.strictEqual(await board.syncFlashBoard(depsB), "idle", "đã khép + không đợt mới -> idle");
  currentData = boardData;
  assert.strictEqual(await board.syncFlashBoard(depsB), "edited", "đợt chạy lại: tin board cũ còn đó -> sửa lại thành board đang chạy (vẫn đúng 1 tin/đợt)");
  currentData = null;
  readable = false;
  const editsBefore = editedB.length;
  assert.strictEqual(await board.syncFlashBoard(depsB), "unreadable", "đọc lỗi DB web -> giữ nguyên board, không khép oan");
  assert.strictEqual(editedB.length, editsBefore);
  const depsNoChannel: any = { ...depsB, getChannelId: async () => null };
  assert.strictEqual(await board.syncFlashBoard(depsNoChannel), "unconfigured", "chưa cấu hình kênh -> unconfigured");
  console.log("PASS flash-board: đồng bộ đăng/giữ/sửa/khép đúng luật, đọc lỗi không khép oan, chưa cấu hình thì bỏ qua");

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

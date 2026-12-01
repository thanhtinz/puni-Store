// Test ticket BẢO HÀNH theo đơn (Tín lệnh 2026-11-30 18:43;
// bổ sung 19:15: tin mở kèm MÃ SẢN PHẨM + TÊN SẢN PHẨM + THỜI
// GIAN MUA) — chạy: npm run test:warranty
// Chứng minh: (1) lõi thuần: tin mở ticket chỉ gồm mã đơn + sản
// phẩm/gói + mã sản phẩm (slug catalog) + thời gian mua (paidAt,
// lùi createdAt) + khách, KHÔNG có đường cho nội dung đã giao
// lọt vào;
// (2) DB giả + kênh giả: job tạo ĐÚNG 1 kênh loại "baohanh" —
// chạy lại / job anh em (bấm trùng) không tạo kênh thứ hai; khách
// đang có ticket mở khác -> job DONE kèm BLOCKED_OTHER_TICKET,
// không tạo kênh; đơn chưa giao -> bỏ qua; thiếu cấu hình ticket
// -> FAILED kèm lỗi rõ; đơn không tồn tại -> FAILED.
import * as assert from "assert";

async function main(): Promise<void> {
  const core = await import("../src/lib/warranty-core");

  // --- lõi thuần ---
  const SECRET = "FIXTURE-DELIVERY-SECRET-999";
  // 2026-11-30T02:41:00Z = 09:41 giờ Việt Nam cùng ngày.
  const PAID_AT = new Date("2026-11-30T02:41:00.000Z");
  const CREATED_AT = new Date("2026-11-30T02:35:00.000Z");
  const welcome = core.buildWarrantyWelcomeData({
    channelName: "ticket-0042",
    orderCode: "PUNI100123",
    customerName: "Fixture A",
    productSummary: "CapCut Pro (1 tháng) ×1",
    productCodeSummary: "capcut-pro",
    purchasedAt: PAID_AT,
  });
  assert.ok(welcome.title.includes("ticket-0042") && welcome.title.includes("Bảo hành"));
  assert.ok(welcome.description.includes("PUNI100123"), "tin mở phải ghi mã đơn");
  assert.ok(welcome.description.includes("CapCut Pro (1 tháng) ×1"), "tin mở phải ghi tên sản phẩm/gói");
  assert.ok(welcome.description.includes("**Mã sản phẩm:** capcut-pro"), "tin mở phải ghi MÃ SẢN PHẨM (slug catalog)");
  assert.ok(welcome.description.includes("**Thời gian mua:** 30/11/2026 09:41"), "thời gian mua phải hiện giờ Việt Nam");
  assert.ok(
    welcome.description.includes(`<t:${Math.floor(PAID_AT.getTime() / 1000)}:R>`),
    "thời gian mua phải kèm mốc tương đối Discord <t:...:R>",
  );
  assert.ok(welcome.description.includes("Fixture A"), "tin mở phải ghi khách hàng");
  assert.ok(!welcome.description.includes(SECRET) && !welcome.title.includes(SECRET), "tin mở KHÔNG được chứa nội dung đã giao");
  assert.strictEqual(core.buildWarrantyTicketTopic("PUNI100123"), "Bảo hành đơn PUNI100123");
  assert.strictEqual(core.WARRANTY_BLOCKED_MARKER, "BLOCKED_OTHER_TICKET");
  assert.deepStrictEqual([...core.WARRANTY_ORDER_STATUSES], ["DELIVERED", "COMPLETED"]);
  console.log("PASS warranty-core: tin mở ticket có mã đơn + tên sản phẩm + mã sản phẩm + thời gian mua + khách, không lộ nội dung đã giao");

  // Mã sản phẩm: khử trùng + bỏ dòng không còn slug; rỗng -> "—".
  assert.strictEqual(
    core.summarizeProductCodes([{ productSlug: "capcut-pro" }, { productSlug: "capcut-pro" }, { productSlug: null }, { productSlug: " " }, { productSlug: "duolingo-plus" }]),
    "capcut-pro · duolingo-plus",
  );
  assert.strictEqual(core.summarizeProductCodes([{ productSlug: null }, {}]), "—");
  assert.strictEqual(core.summarizeProductCodes([]), "—");
  // Thời gian mua: ưu tiên paidAt; thiếu paidAt -> createdAt.
  assert.strictEqual(core.resolvePurchaseTime({ paidAt: PAID_AT, createdAt: CREATED_AT }), PAID_AT);
  assert.strictEqual(core.resolvePurchaseTime({ paidAt: null, createdAt: CREATED_AT }), CREATED_AT);
  assert.strictEqual(core.formatPurchaseTime(PAID_AT), `30/11/2026 09:41 (<t:${Math.floor(PAID_AT.getTime() / 1000)}:R>)`);
  console.log("PASS warranty-core: gộp mã sản phẩm khử trùng/bỏ rỗng + mốc thời gian mua ưu tiên paidAt, lùi createdAt");

  // --- DB giả + kênh giả: luồng mở ticket bảo hành ---
  const warranty = await import("../src/lib/warranty");

  interface OrderRow {
    id: string; code: string; userId: string; status: string;
    paidAt: Date | null; createdAt: Date;
    user: { username: string; globalName: string | null };
    items: { productName: string; variantName: string; quantity: number; deliveryData?: string | null; variant: { product: { slug: string } } | null }[];
  }
  interface JobRow {
    id: string; orderId: string; guildId: string; discordId: string;
    status: string; attempts: number; lastError: string | null;
    ticketId: string | null; channelId: string | null; nextRetryAt?: Date;
  }
  interface TicketRow {
    id: string; guildId: string; channelId: string | null; openerId: string;
    category: string; number: number; topic: string; status: string;
    closedAt?: Date | null; closedById?: string | null;
  }

  function makeWorld() {
    const orders: OrderRow[] = [];
    const jobs: JobRow[] = [];
    const tickets: TicketRow[] = [];
    const counters = new Map<string, number>();
    let seq = 0;
    const fakeDb = {
      order: {
        findUnique: async ({ where }: { where: { id: string } }) => orders.find((o) => o.id === where.id) ?? null,
      },
      warrantyTicketJob: {
        update: async ({ where, data }: { where: { id: string }; data: Partial<JobRow> }) => {
          const j = jobs.find((x) => x.id === where.id)!;
          Object.assign(j, data);
          return j;
        },
        findMany: async ({ where }: { where: { orderId: string } }) =>
          jobs.filter((j) => j.orderId === where.orderId && j.ticketId !== null).map((j) => ({ ticketId: j.ticketId })),
      },
      discordTicket: {
        findUnique: async ({ where }: { where: { id: string } }) => tickets.find((t) => t.id === where.id) ?? null,
        findFirst: async ({ where }: { where: { guildId: string; openerId: string; status: string } }) =>
          tickets.find((t) => t.guildId === where.guildId && t.openerId === where.openerId && t.status === where.status) ?? null,
        create: async ({ data }: { data: Omit<TicketRow, "id" | "status"> }) => {
          const row: TicketRow = { id: `t${++seq}`, status: "OPEN", ...data };
          tickets.push(row);
          return row;
        },
        update: async ({ where, data }: { where: { id: string }; data: Partial<TicketRow> }) => {
          const t = tickets.find((x) => x.id === where.id)!;
          Object.assign(t, data);
          return t;
        },
      },
      ticketCounter: {
        upsert: async ({ where }: { where: { guildId: string } }) => {
          const v = (counters.get(where.guildId) ?? 0) + 1;
          counters.set(where.guildId, v);
          return { guildId: where.guildId, value: v };
        },
      },
    };
    let openCalls = 0;
    const openedFor: string[] = [];
    const openArgs: { orderCode: string; productCodeSummary?: string; purchasedAt?: Date }[] = [];
    const fakeCfg = {
      guildId: "g1",
      panelChannelId: "c-panel",
      parentCategoryId: "cat1",
      staffRoleIds: ["r-staff"],
      pingRoleId: "r-staff",
      panelMessageId: null,
    };
    const deps = {
      loadConfig: async () => fakeCfg as never,
      openChannel: async (args: { orderCode: string; productCodeSummary?: string; purchasedAt?: Date }) => {
        openCalls++;
        openedFor.push(args.orderCode);
        openArgs.push(args);
        return { channelId: `chan-${openCalls}` };
      },
    };
    return { orders, jobs, tickets, fakeDb, deps, fakeCfg, stats: () => ({ openCalls, openedFor, openArgs }) };
  }

  const db = (w: ReturnType<typeof makeWorld>) => w.fakeDb as never;
  const mkOrder = (id: string, code: string, userId: string, status: string): OrderRow => ({
    id, code, userId, status,
    paidAt: new Date("2026-11-30T02:41:00.000Z"),
    createdAt: new Date("2026-11-30T02:35:00.000Z"),
    user: { username: "fixture_user", globalName: "Fixture User" },
    items: [{ productName: "CapCut Pro", variantName: "1 tháng", quantity: 1, deliveryData: "ENC-SECRETDATA", variant: { product: { slug: "capcut-pro" } } }],
  });
  const mkJob = (id: string, orderId: string, discordId: string): JobRow => ({
    id, orderId, guildId: "g1", discordId, status: "PENDING", attempts: 0, lastError: null, ticketId: null, channelId: null,
  });

  // Ca 1: đơn DELIVERED -> mở đúng 1 kênh, record loại baohanh, job DONE.
  {
    const w = makeWorld();
    w.orders.push(mkOrder("o1", "PUNI100123", "111", "DELIVERED"));
    const job = mkJob("j1", "o1", "111");
    w.jobs.push(job);
    await warranty.processOneWarrantyTicketJob(db(w), job, w.deps);
    assert.strictEqual(w.stats().openCalls, 1, "phải mở đúng 1 kênh");
    assert.strictEqual(job.status, "DONE");
    assert.strictEqual(job.channelId, "chan-1");
    assert.strictEqual(w.tickets.length, 1);
    assert.strictEqual(w.tickets[0].category, "baohanh", "ticket phải đúng loại Bảo hành");
    assert.ok(w.tickets[0].topic.includes("PUNI100123"), "topic phải gắn mã đơn");
    assert.strictEqual(w.tickets[0].openerId, "111");
    // Tin mở kênh phải nhận đủ: mã sản phẩm (slug) + thời gian mua
    // = paidAt của đơn; nội dung đã giao không được chảy qua args.
    const oa = w.stats().openArgs[0];
    assert.strictEqual(oa.productCodeSummary, "capcut-pro", "openChannel phải nhận mã sản phẩm slug của đơn");
    assert.strictEqual(oa.purchasedAt?.toISOString(), "2026-11-30T02:41:00.000Z", "thời gian mua phải là paidAt của đơn");
    assert.ok(!JSON.stringify(oa).includes("ENC-SECRETDATA"), "args mở kênh KHÔNG được chứa nội dung đã giao");
    console.log("PASS warranty-job: đơn đã giao -> mở đúng 1 ticket loại Bảo hành gắn mã đơn, job DONE");

    // Ca 2: chạy lại job đã DONE + job anh em (bấm trùng) -> vẫn 1 kênh.
    await warranty.processOneWarrantyTicketJob(db(w), job, w.deps);
    const sibling = mkJob("j1b", "o1", "111");
    w.jobs.push(sibling);
    await warranty.processOneWarrantyTicketJob(db(w), sibling, w.deps);
    assert.strictEqual(w.stats().openCalls, 1, "chạy lại/bấm trùng không được mở kênh thứ hai");
    assert.strictEqual(w.tickets.length, 1);
    assert.strictEqual(sibling.status, "DONE");
    assert.strictEqual(sibling.ticketId, w.tickets[0].id, "job anh em phải trỏ về ticket đã mở");
    assert.strictEqual(sibling.channelId, "chan-1");
    console.log("PASS warranty-job: bấm trùng không tạo ticket 2 — job anh em trỏ về ticket đang mở của đơn");
  }

  // Ca 3: khách đang có ticket mở KHÁC -> không tạo, job DONE + BLOCKED.
  {
    const w = makeWorld();
    w.orders.push(mkOrder("o2", "PUNI100124", "222", "COMPLETED"));
    w.tickets.push({ id: "tx", guildId: "g1", channelId: "chan-other", openerId: "222", category: "hotro", number: 7, topic: "Hỗ trợ khác", status: "OPEN" });
    const job = mkJob("j2", "o2", "222");
    w.jobs.push(job);
    await warranty.processOneWarrantyTicketJob(db(w), job, w.deps);
    assert.strictEqual(w.stats().openCalls, 0, "đang có ticket mở khác thì không tạo thêm");
    assert.strictEqual(job.status, "DONE");
    assert.ok((job.lastError ?? "").startsWith(core.WARRANTY_BLOCKED_MARKER), "lastError phải mang dấu BLOCKED_OTHER_TICKET");
    assert.strictEqual(job.channelId, "chan-other", "job phải ghi kênh của ticket đang mở để web báo khách");
    assert.strictEqual(w.tickets.length, 1, "không thêm record ticket nào");
    console.log("PASS warranty-job: đang có ticket mở khác -> báo BLOCKED kèm kênh đó, không tạo thêm");
  }

  // Ca 4: đơn CHƯA giao -> bỏ qua, không mở kênh.
  {
    const w = makeWorld();
    w.orders.push(mkOrder("o3", "PUNI100125", "333", "AWAITING_PAYMENT"));
    const job = mkJob("j3", "o3", "333");
    w.jobs.push(job);
    await warranty.processOneWarrantyTicketJob(db(w), job, w.deps);
    assert.strictEqual(w.stats().openCalls, 0);
    assert.strictEqual(job.status, "DONE");
    assert.ok((job.lastError ?? "").includes("AWAITING_PAYMENT"));
    console.log("PASS warranty-job: đơn chưa giao -> bỏ qua, không mở ticket");
  }

  // Ca 5: thiếu cấu hình ticket -> FAILED kèm lỗi rõ, không mở kênh.
  {
    const w = makeWorld();
    w.orders.push(mkOrder("o4", "PUNI100126", "444", "DELIVERED"));
    const job = mkJob("j4", "o4", "444");
    w.jobs.push(job);
    await warranty.processOneWarrantyTicketJob(db(w), job, { loadConfig: async () => null, openChannel: w.deps.openChannel });
    assert.strictEqual(job.status, "FAILED");
    assert.ok((job.lastError ?? "").includes("cấu hình ticket"));
    assert.strictEqual(w.stats().openCalls, 0);
    console.log("PASS warranty-job: thiếu cấu hình ticket -> FAILED kèm lỗi rõ, không mở kênh");
  }

  // Ca 6: đơn không tồn tại / job lệch chủ đơn -> FAILED, không mở kênh.
  {
    const w = makeWorld();
    const jobMissing = mkJob("j5", "khong-co", "555");
    w.jobs.push(jobMissing);
    await warranty.processOneWarrantyTicketJob(db(w), jobMissing, w.deps);
    assert.strictEqual(jobMissing.status, "FAILED");
    w.orders.push(mkOrder("o6", "PUNI100127", "666", "DELIVERED"));
    const jobWrongOwner = mkJob("j6", "o6", "999");
    w.jobs.push(jobWrongOwner);
    await warranty.processOneWarrantyTicketJob(db(w), jobWrongOwner, w.deps);
    assert.strictEqual(jobWrongOwner.status, "FAILED");
    assert.strictEqual(w.stats().openCalls, 0);
    console.log("PASS warranty-job: đơn mất / lệch chủ đơn -> FAILED fail-closed, không mở kênh");
  }

  console.log("ALL PASS warranty");
}

main().catch((e) => {
  console.error("FAIL warranty", e);
  process.exit(1);
});

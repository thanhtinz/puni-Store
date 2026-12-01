// Test APP NHÂN VIÊN phía bot (Tín lệnh 2026-11-30 18:52 EST) —
// chạy: npm run test:staff
// Chứng minh:
//  (a) Hàm THUẦN quyết định /huydon (decideHuydonAction): khách
//      huỷ đơn của mình OK; người thường + mã đơn người khác ->
//      deny kiểu "không tìm thấy" (không lộ đơn tồn tại); staff +
//      đơn khách đang AWAITING_PAYMENT -> nhánh staff; staff +
//      đơn đã giao -> deny; đơn mình trạng thái khác -> deny.
//  (b) Payload quyền guild (buildStaffGuildCommandPermissions):
//      chỉ /taodon + /staff, mỗi lệnh đúng 2 role Nhân viên +
//      Quản lý, permission=true, type=1 (ROLE).
//  (c) Xử lý StaffOrderJob bằng DB giả + Discord giả: tạo đúng 1
//      đơn + job DONE (orderId/orderCode/dmSent); chạy lại job
//      DONE không tạo trùng; coupon lỗi -> đơn vừa tạo bị huỷ +
//      job FAILED; khách là bot -> FAILED không tạo đơn; lỗi
//      nghiệp vụ hết hàng -> FAILED ngay.
//  (d) Định nghĩa lệnh /staff: tên staff + ẩn với người thường
//      (default_member_permissions "0").
import * as assert from "assert";

async function main(): Promise<void> {
  const { decideHuydonAction } = await import("../src/lib/shop-commands");
  const staffCmd = await import("../src/lib/staff-command");
  const staffOrder = await import("../src/lib/staff-order");
  const { ShopError } = await import("../src/lib/shop");
  const { CouponError } = await import("../src/lib/coupon");

  // ---------- (a) quyết định /huydon ----------
  // Khách huỷ đơn của chính mình đang chờ thanh toán -> own_cancel.
  assert.deepStrictEqual(
    decideHuydonAction({ ownOrder: { status: "AWAITING_PAYMENT" }, codeOrder: null, isStaff: false }),
    { kind: "own_cancel" },
  );
  // Đơn của mình nhưng đã PAID -> từ chối theo trạng thái.
  assert.deepStrictEqual(
    decideHuydonAction({ ownOrder: { status: "PAID" }, codeOrder: null, isStaff: false }),
    { kind: "own_wrong_status", status: "PAID" },
  );
  // Người thường tra mã đơn của NGƯỜI KHÁC: codeOrder phía handler
  // không được tra (isStaff=false) và quyết định phải là not_found
  // kể cả khi đơn tồn tại — không lộ đơn tồn tại.
  assert.deepStrictEqual(
    decideHuydonAction({ ownOrder: null, codeOrder: { userId: "khach1", status: "AWAITING_PAYMENT" }, isStaff: false }),
    { kind: "not_found" },
  );
  assert.deepStrictEqual(
    decideHuydonAction({ ownOrder: null, codeOrder: null, isStaff: false }),
    { kind: "not_found" },
  );
  // Staff + đơn khách đang chờ thanh toán -> nhánh staff_cancel.
  assert.deepStrictEqual(
    decideHuydonAction({ ownOrder: null, codeOrder: { userId: "khach1", status: "AWAITING_PAYMENT" }, isStaff: true }),
    { kind: "staff_cancel", ownerId: "khach1" },
  );
  // Staff + đơn đã giao -> từ chối (fail-closed).
  assert.deepStrictEqual(
    decideHuydonAction({ ownOrder: null, codeOrder: { userId: "khach1", status: "DELIVERED" }, isStaff: true }),
    { kind: "staff_wrong_status", status: "DELIVERED" },
  );
  // Staff tra mã không tồn tại -> not_found như thường.
  assert.deepStrictEqual(
    decideHuydonAction({ ownOrder: null, codeOrder: null, isStaff: true }),
    { kind: "not_found" },
  );
  // Staff huỷ đơn của CHÍNH MÌNH -> vẫn nhánh khách (own thắng).
  assert.deepStrictEqual(
    decideHuydonAction({ ownOrder: { status: "AWAITING_PAYMENT" }, codeOrder: null, isStaff: true }),
    { kind: "own_cancel" },
  );
  console.log("PASS staff-huydon: khách huỷ đơn mình OK; người thường + đơn người khác -> not_found (không lộ); staff + AWAITING_PAYMENT -> staff_cancel; staff + đã giao -> deny");

  // ---------- (b) payload quyền guild ----------
  const payload = staffCmd.buildStaffGuildCommandPermissions([
    { id: "c1", name: "taodon" },
    { id: "c2", name: "staff" },
    { id: "c3", name: "huydon" },
    { id: "c4", name: "user" },
  ]);
  assert.strictEqual(payload.length, 2, "chỉ cấp quyền cho taodon + staff");
  assert.deepStrictEqual(payload.map((p) => p.id).sort(), ["c1", "c2"]);
  for (const entry of payload) {
    assert.strictEqual(entry.permissions.length, 2, "mỗi lệnh đúng 2 role");
    assert.deepStrictEqual(
      entry.permissions.map((p) => p.id).sort(),
      ["1505406211636592780", "1505406310311657624"],
      "đúng role Nhân viên + Quản lý",
    );
    for (const p of entry.permissions) {
      assert.strictEqual(p.type, 1, "type 1 = ROLE");
      assert.strictEqual(p.permission, true);
    }
  }
  // Guild chưa có lệnh staff (chưa lan) -> payload rỗng, không bịa id.
  assert.deepStrictEqual(staffCmd.buildStaffGuildCommandPermissions([{ id: "c9", name: "ping" }]), []);
  console.log("PASS staff-perms: payload guild chỉ gồm /taodon + /staff, mỗi lệnh đúng 2 role staff (type ROLE, permission true)");

  // ---------- (d) định nghĩa lệnh /staff ----------
  const staffJson = staffCmd.buildStaffCommand().toJSON() as { name?: string; default_member_permissions?: string };
  assert.strictEqual(staffJson.name, "staff");
  assert.strictEqual(staffJson.default_member_permissions, "0", "/staff phải ẩn với người thường");
  console.log("PASS staff-command: lệnh staff ẩn với người thường (default_member_permissions 0)");

  // ---------- (c) StaffOrderJob với DB giả + deps giả ----------
  interface JobRow {
    id: string; staffDiscordId: string; customerDiscordId: string; variantId: string;
    quantity: number; couponCode: string | null; status: string; attempts: number;
    orderId: string | null; orderCode?: string | null; dmSent?: boolean | null; lastError?: string | null;
  }
  const jobs: JobRow[] = [];
  const orders = new Map<string, { code: string }>();
  const fakeDb = {
    staffOrderJob: {
      update: async ({ where, data }: { where: { id: string }; data: Partial<JobRow> }) => {
        const j = jobs.find((x) => x.id === where.id)!;
        Object.assign(j, data);
        return j;
      },
    },
    order: {
      findUnique: async ({ where }: { where: { id: string } }) => orders.get(where.id) ?? null,
    },
  };

  let createCalls = 0;
  const canceledOrderIds: string[] = [];
  let couponMode: "ok" | "fail" = "ok";
  let createMode: "ok" | "oos" = "ok";
  const deps = {
    getCustomer: async (id: string) => {
      if (id === "bot-user") {
        return { id, username: "somebot", globalName: null, bot: true, user: { id } as never };
      }
      return { id, username: "khach", globalName: "Khách A", bot: false, user: { id } as never };
    },
    getMemberRoleIds: async () => ["r1"],
    createOrder: async (_db: unknown, input: { variantId: string; quantity: number }) => {
      if (createMode === "oos") throw new ShopError("OUT_OF_STOCK", "Kho chỉ còn 0 — không đủ");
      createCalls++;
      const orderId = `ord-${createCalls}`;
      const orderCode = `PUNI${100000 + createCalls}`;
      orders.set(orderId, { code: orderCode });
      return {
        orderId, orderCode, productName: "CapCut Pro", variantName: "1 tháng",
        quantity: input.quantity, unitVnd: 50000n, totalVnd: 50000n * BigInt(input.quantity),
        expiresAt: new Date(Date.now() + 900000),
      };
    },
    applyCoupon: async (_db: unknown, input: { code: string }) => {
      if (couponMode === "fail") throw new CouponError("EXPIRED", "Mã giảm giá đã hết hạn.");
      return { orderId: "x", orderCode: "x", couponCode: input.code, discountVnd: 5000n, totalVnd: 50000n, payableVnd: 45000n };
    },
    cancelOrder: async (_db: unknown, orderId: string) => {
      canceledOrderIds.push(orderId);
      return true;
    },
    sendPayment: async () => ({ dmSent: true }),
  };
  const db = fakeDb as never;
  const d = deps as never;

  // Job 1: tạo đúng 1 đơn, DONE kèm orderId/orderCode/dmSent.
  const job1: JobRow = { id: "job1", staffDiscordId: "staff1", customerDiscordId: "khach1", variantId: "v1", quantity: 2, couponCode: null, status: "PENDING", attempts: 0, orderId: null };
  jobs.push(job1);
  await staffOrder.processOneStaffOrderJob(db, job1, d);
  assert.strictEqual(createCalls, 1, "phải tạo đúng 1 đơn");
  assert.strictEqual(job1.status, "DONE");
  assert.strictEqual(job1.orderCode, "PUNI100001");
  assert.strictEqual(job1.dmSent, true);
  console.log("PASS staff-order-job: job PENDING -> tạo đúng 1 đơn, DONE + orderCode + dmSent");

  // Chạy lại job DONE: không tạo đơn trùng.
  await staffOrder.processOneStaffOrderJob(db, job1, d);
  assert.strictEqual(createCalls, 1, "job DONE chạy lại không được tạo đơn thứ hai");
  console.log("PASS staff-order-job: chạy lại job DONE -> không trùng đơn (idempotent)");

  // Job 2: coupon lỗi -> đơn vừa tạo bị huỷ + job FAILED kèm lý do.
  couponMode = "fail";
  const job2: JobRow = { id: "job2", staffDiscordId: "staff1", customerDiscordId: "khach1", variantId: "v1", quantity: 1, couponCode: "HET-HAN", status: "PENDING", attempts: 0, orderId: null };
  jobs.push(job2);
  await staffOrder.processOneStaffOrderJob(db, job2, d);
  assert.strictEqual(createCalls, 2, "đơn vẫn được tạo trước khi áp coupon");
  assert.deepStrictEqual(canceledOrderIds, ["ord-2"], "coupon lỗi -> huỷ đúng đơn vừa tạo");
  assert.strictEqual(job2.status, "FAILED");
  assert.ok((job2.lastError ?? "").includes("mã giảm giá"), "FAILED phải kèm lý do coupon");
  couponMode = "ok";
  console.log("PASS staff-order-job: coupon lỗi -> huỷ đơn vừa tạo + job FAILED kèm lý do (fail-closed)");

  // Job 3: khách là bot -> FAILED ngay, không tạo đơn.
  const job3: JobRow = { id: "job3", staffDiscordId: "staff1", customerDiscordId: "bot-user", variantId: "v1", quantity: 1, couponCode: null, status: "PENDING", attempts: 0, orderId: null };
  jobs.push(job3);
  await staffOrder.processOneStaffOrderJob(db, job3, d);
  assert.strictEqual(job3.status, "FAILED");
  assert.strictEqual(createCalls, 2, "khách bot -> không tạo đơn");
  console.log("PASS staff-order-job: khách là bot -> FAILED, không tạo đơn");

  // Job 4: hết hàng (lỗi nghiệp vụ) -> FAILED ngay, không giữ PENDING.
  createMode = "oos";
  const job4: JobRow = { id: "job4", staffDiscordId: "staff1", customerDiscordId: "khach1", variantId: "v1", quantity: 1, couponCode: null, status: "PENDING", attempts: 0, orderId: null };
  jobs.push(job4);
  await staffOrder.processOneStaffOrderJob(db, job4, d);
  assert.strictEqual(job4.status, "FAILED");
  assert.ok((job4.lastError ?? "").includes("Kho"));
  createMode = "ok";
  console.log("PASS staff-order-job: hết hàng -> FAILED ngay kèm lý do");

  console.log("ALL PASS staff");
}

main().catch((e) => {
  console.error("FAIL staff", e);
  process.exit(1);
});

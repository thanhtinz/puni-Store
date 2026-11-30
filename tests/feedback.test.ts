// Test Feedback theo đơn (Tín chốt 2026-11-30 15:35 EST) — chạy:
// npm run test:feedback. Chứng minh: (1) lõi thuần: validate nội
// dung, tóm tắt sản phẩm, dựng embed (tiêu đề có mã đơn, đủ tên
// khách + sản phẩm + nội dung); (2) DB giả + kênh giả: job đăng ĐÚNG
// 1 embed rồi DONE và ghi messageId vào Feedback; chạy lại job
// không đăng trùng; Feedback đã có messageId -> job tự DONE không
// gửi; chưa cấu hình kênh -> job văng lỗi RÕ RÀNG (tầng quét ghi
// FAILED), không gửi gì, dữ liệu feedback còn nguyên.
import * as assert from "assert";

async function main(): Promise<void> {
  const core = await import("../src/lib/feedback-core");

  // --- lõi thuần ---
  assert.strictEqual(core.validateFeedbackContent("").ok, false);
  assert.strictEqual(core.validateFeedbackContent("ab").ok, false);
  assert.strictEqual(core.validateFeedbackContent("x".repeat(core.FEEDBACK_MAX_LEN + 1)).ok, false);
  const good = core.validateFeedbackContent("  Hàng ngon, giao nhanh!  ");
  assert.strictEqual(good.ok, true);
  if (good.ok) assert.strictEqual(good.content, "Hàng ngon, giao nhanh!");
  assert.strictEqual(
    core.summarizeOrderItems([
      { productName: "CapCut Pro", variantName: "1 tháng", quantity: 1 },
      { productName: "Discord Nitro", variantName: "", quantity: 2 },
    ]),
    "CapCut Pro (1 tháng) · Discord Nitro ×2",
  );
  const embed = core.buildFeedbackPostEmbedData({
    orderCode: "PUNI100123",
    customerName: "Thanh Tín",
    productSummary: "CapCut Pro (1 tháng)",
    content: "Hàng ngon, giao nhanh!",
  });
  assert.strictEqual(embed.title, "Feedback đơn PUNI100123");
  assert.strictEqual(embed.description, "Hàng ngon, giao nhanh!");
  assert.strictEqual(embed.customerText, "Thanh Tín");
  assert.strictEqual(embed.productText, "CapCut Pro (1 tháng)");
  console.log("PASS feedback-core: validate + tóm tắt sản phẩm + embed đúng mẫu");

  // --- DB giả + kênh giả: luồng job ---
  const fb = await import("../src/lib/feedback");

  interface FbRow {
    id: string; orderId: string; userId: string; content: string;
    channelId: string | null; messageId: string | null;
    order: {
      code: string;
      user: { username: string; globalName: string | null };
      items: { productName: string; variantName: string; quantity: number }[];
    };
  }
  interface JobRow { id: string; feedbackId: string; status: string; attempts: number; lastError?: string | null; channelId?: string | null; messageId?: string | null }

  const feedbacks: FbRow[] = [
    {
      id: "fb1", orderId: "o1", userId: "111", content: "Hàng ngon!", channelId: null, messageId: null,
      order: { code: "PUNI100123", user: { username: "tin", globalName: "Thanh Tín" }, items: [{ productName: "CapCut Pro", variantName: "1 tháng", quantity: 1 }] },
    },
    {
      id: "fb2", orderId: "o2", userId: "222", content: "Ổn", channelId: "chan1", messageId: "msg-old",
      order: { code: "PUNI100124", user: { username: "a", globalName: null }, items: [] },
    },
  ];
  const jobs: JobRow[] = [
    { id: "job1", feedbackId: "fb1", status: "PENDING", attempts: 0 },
    { id: "job2", feedbackId: "fb2", status: "PENDING", attempts: 0 },
  ];
  const fakeDb = {
    feedback: {
      findUnique: async ({ where }: { where: { id: string } }) => feedbacks.find((f) => f.id === where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<FbRow> }) => {
        const f = feedbacks.find((x) => x.id === where.id);
        if (f) Object.assign(f, data);
        return f;
      },
    },
    feedbackPostJob: {
      update: async ({ where, data }: { where: { id: string }; data: Partial<JobRow> }) => {
        const j = jobs.find((x) => x.id === where.id);
        if (j) Object.assign(j, data);
        return j;
      },
    },
  };

  let sentCount = 0;
  const depsOk = {
    getChannelId: async () => "chan1",
    sendEmbed: async (channelId: string, data: ReturnType<typeof core.buildFeedbackPostEmbedData>) => {
      sentCount++;
      assert.strictEqual(channelId, "chan1");
      assert.strictEqual(data.title, "Feedback đơn PUNI100123");
      return { messageId: "msg-new" };
    },
  };

  // Job 1: đăng 1 lần -> DONE + Feedback có messageId.
  await fb.processOneFeedbackPostJob(fakeDb as never, jobs[0], depsOk);
  assert.strictEqual(sentCount, 1);
  assert.strictEqual(jobs[0].status, "DONE");
  assert.strictEqual(feedbacks[0].messageId, "msg-new");
  // Chạy lại job 1: không đăng trùng.
  await fb.processOneFeedbackPostJob(fakeDb as never, jobs[0], depsOk);
  assert.strictEqual(sentCount, 1, "job DONE chạy lại không được gửi nữa");
  // Job 2: Feedback đã có messageId từ trước -> đồng bộ DONE, không gửi.
  await fb.processOneFeedbackPostJob(fakeDb as never, jobs[1], depsOk);
  assert.strictEqual(sentCount, 1);
  assert.strictEqual(jobs[1].status, "DONE");
  assert.strictEqual(jobs[1].messageId, "msg-old");
  console.log("PASS feedback-job: đăng đúng 1 lần, chạy lại không trùng, đồng bộ messageId cũ");

  // Chưa cấu hình kênh -> throw lỗi rõ, không gửi, feedback còn nguyên.
  const jobs2: JobRow[] = [{ id: "job3", feedbackId: "fb1", status: "PENDING", attempts: 0 }];
  feedbacks[0].messageId = null;
  feedbacks[0].channelId = null;
  await assert.rejects(
    fb.processOneFeedbackPostJob(fakeDb as never, jobs2[0], {
      getChannelId: async () => null,
      sendEmbed: async () => { throw new Error("không được gọi"); },
    }),
    /Chưa cấu hình kênh feedback/,
  );
  assert.strictEqual(feedbacks[0].messageId, null);
  console.log("PASS feedback-job: chưa cấu hình kênh -> lỗi rõ ràng, không mất dữ liệu");

  console.log("ALL PASS feedback");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

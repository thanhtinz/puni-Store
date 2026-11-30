// Test tuyển dụng (Tín lệnh 2026-11-30) — chạy: npm run test:recruitment
// Chứng minh: (1) lõi thuần: parse câu trả lời (dữ liệu hỏng -> rỗng),
// dựng tóm tắt đơn có chặn độ dài; (2) DB giả + kênh giả: luồng
// phỏng vấn tạo ĐÚNG 1 kênh — chạy job 2 lần vẫn 1 kênh (idempotent),
// đơn ghi INTERVIEWING + ticketChannelId; đơn CLOSED trước -> không
// mở kênh; thiếu cấu hình ticket -> job FAILED, không mở kênh.
import * as assert from "assert";

async function main(): Promise<void> {
  const core = await import("../src/lib/recruitment-core");

  // --- lõi thuần ---
  const answers = core.parseRecruitmentAnswers(
    JSON.stringify([
      { key: "fullName", label: "Họ tên", value: "  Nguyễn Văn A  " },
      { key: "exp", label: "Kinh nghiệm", value: "2 năm" },
      { key: "x", label: "", value: "" },
      "rác",
      null,
    ]),
  );
  assert.strictEqual(answers.length, 2);
  assert.strictEqual(answers[0].value, "Nguyễn Văn A");
  assert.deepStrictEqual(core.parseRecruitmentAnswers("{hỏng"), []);
  assert.deepStrictEqual(core.parseRecruitmentAnswers(""), []);
  assert.deepStrictEqual(core.parseRecruitmentAnswers('{"a":1}'), []);
  const lines = core.buildInterviewSummaryLines("Tuyển nhân viên hỗ trợ", answers);
  assert.ok(lines[0].includes("Tuyển nhân viên hỗ trợ"));
  assert.ok(lines.some((l) => l.includes("Họ tên") && l.includes("Nguyễn Văn A")));
  const longLines = core.buildInterviewSummaryLines(
    "Bài dài",
    Array.from({ length: 30 }, (_, i) => ({ key: `q${i}`, label: `Câu ${i}`, value: "x".repeat(400) })),
  );
  assert.ok(longLines.join("\n").length <= 3600, "tóm tắt phải bị chặn độ dài");
  console.log("PASS recruitment-core: parse answers + tóm tắt đơn đúng, dữ liệu hỏng -> rỗng an toàn");

  // --- DB giả + kênh giả: luồng mở ticket phỏng vấn ---
  const rec = await import("../src/lib/recruitment");

  interface AppRow {
    id: string; postId: string; userId: string; answersJson: string;
    status: string; ticketId: string | null; ticketChannelId: string | null;
    post: { id: string; title: string };
  }
  interface JobRow {
    id: string; applicationId: string; guildId: string; discordId: string;
    status: string; attempts: number; lastError: string | null; ticketId: string | null; channelId: string | null;
  }
  interface TicketRow { id: string; guildId: string; channelId: string | null; openerId: string; category: string; number: number; topic: string; status: string }

  const post = { id: "post1", title: "Tuyển nhân viên hỗ trợ" };
  const apps: AppRow[] = [
    { id: "app1", postId: "post1", userId: "111", answersJson: JSON.stringify([{ key: "fullName", label: "Họ tên", value: "Nguyễn Văn A" }]), status: "PENDING", ticketId: null, ticketChannelId: null, post },
    { id: "app2", postId: "post1", userId: "222", answersJson: "[]", status: "CLOSED", ticketId: null, ticketChannelId: null, post },
  ];
  const jobs: JobRow[] = [
    { id: "job1", applicationId: "app1", guildId: "g1", discordId: "111", status: "PENDING", attempts: 0, lastError: null, ticketId: null, channelId: null },
    { id: "job2", applicationId: "app2", guildId: "g1", discordId: "222", status: "PENDING", attempts: 0, lastError: null, ticketId: null, channelId: null },
  ];
  const tickets: TicketRow[] = [];
  const counters = new Map<string, number>();
  let seq = 0;

  const fakeDb = {
    recruitmentApplication: {
      findUnique: async ({ where }: { where: { id: string } }) => apps.find((a) => a.id === where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<AppRow> }) => {
        const a = apps.find((x) => x.id === where.id)!;
        Object.assign(a, data);
        return a;
      },
    },
    recruitmentInterviewJob: {
      update: async ({ where, data }: { where: { id: string }; data: Partial<JobRow> }) => {
        const j = jobs.find((x) => x.id === where.id)!;
        Object.assign(j, data);
        return j;
      },
    },
    discordTicket: {
      findUnique: async ({ where }: { where: { id: string } }) => tickets.find((t) => t.id === where.id) ?? null,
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
    openChannel: async () => {
      openCalls++;
      return { channelId: `chan-${openCalls}` };
    },
  };

  const db = fakeDb as never;

  // Lần 1: mở đúng 1 kênh, đơn -> INTERVIEWING, job DONE.
  await rec.processOneRecruitmentInterviewJob(db, jobs[0], deps);
  assert.strictEqual(openCalls, 1, "lần 1 phải mở đúng 1 kênh");
  assert.strictEqual(apps[0].status, "INTERVIEWING");
  assert.strictEqual(apps[0].ticketChannelId, "chan-1");
  assert.strictEqual(jobs[0].status, "DONE");
  assert.strictEqual(tickets.length, 1);
  assert.strictEqual(tickets[0].category, "phongvan");
  console.log("PASS recruitment-job: bấm phỏng vấn -> mở đúng 1 kênh + đơn INTERVIEWING + job DONE");

  // Lần 2 (bấm lại / poller chạy lại): KHÔNG mở kênh thứ hai.
  await rec.processOneRecruitmentInterviewJob(db, jobs[0], deps);
  assert.strictEqual(openCalls, 1, "chạy lại không được mở kênh trùng");
  assert.strictEqual(tickets.length, 1);
  console.log("PASS recruitment-job: chạy lại idempotent — vẫn 1 kênh, 1 record ticket");

  // Đơn đã CLOSED: job DONE bỏ qua, không mở kênh.
  await rec.processOneRecruitmentInterviewJob(db, jobs[1], deps);
  assert.strictEqual(openCalls, 1, "đơn đã đóng không mở kênh");
  assert.strictEqual(jobs[1].status, "DONE");
  console.log("PASS recruitment-job: đơn CLOSED -> bỏ qua, không mở kênh");

  // Thiếu cấu hình ticket: job FAILED + ghi lỗi rõ, không mở kênh.
  const app3: AppRow = { id: "app3", postId: "post1", userId: "333", answersJson: "[]", status: "PENDING", ticketId: null, ticketChannelId: null, post };
  apps.push(app3);
  const job3: JobRow = { id: "job3", applicationId: "app3", guildId: "g1", discordId: "333", status: "PENDING", attempts: 0, lastError: null, ticketId: null, channelId: null };
  jobs.push(job3);
  await rec.processOneRecruitmentInterviewJob(db, job3, { loadConfig: async () => null, openChannel: deps.openChannel });
  assert.strictEqual(job3.status, "FAILED");
  assert.ok((job3.lastError ?? "").includes("cấu hình ticket"));
  assert.strictEqual(openCalls, 1);
  console.log("PASS recruitment-job: thiếu cấu hình ticket -> FAILED kèm lỗi rõ, không mở kênh");

  console.log("ALL PASS recruitment");
}

main().catch((e) => {
  console.error("FAIL recruitment", e);
  process.exit(1);
});

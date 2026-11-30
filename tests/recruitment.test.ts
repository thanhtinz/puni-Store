// Test tuyển dụng (Tín lệnh 2026-11-30) — chạy: npm run test:recruitment
// Chứng minh: (1) lõi thuần: parse câu trả lời (dữ liệu hỏng -> rỗng),
// dựng tóm tắt đơn có chặn độ dài; (2) DB giả + kênh giả: luồng
// phỏng vấn tạo ĐÚNG 1 kênh — chạy job 2 lần vẫn 1 kênh (idempotent),
// đơn ghi INTERVIEWING + ticketChannelId; đơn CLOSED trước -> không
// mở kênh; thiếu cấu hình ticket -> job FAILED, không mở kênh;
// (3) ticket phỏng vấn LÀ ticket HỖ TRỢ (category "hotro" của panel,
// Tín chốt 2026-11-30 18:43): tra được bằng findTicketByChannel +
// đóng được bằng closeTicketRecord như ticket thường; trần 1 ticket
// mở/người: đang có ticket khác đang mở -> job FAILED lỗi rõ, không
// tạo lén; đóng ticket kia xong chạy lại -> mở được.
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
  interface TicketRow { id: string; guildId: string; channelId: string | null; openerId: string; category: string; number: number; topic: string; status: string; closedAt?: Date | null; closedById?: string | null; deletedAt?: Date | null; deletedById?: string | null }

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
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        tickets.find((t) => Object.entries(where).every(([k, v]) => (t as unknown as Record<string, unknown>)[k] === v)) ?? null,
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
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<TicketRow> }) => {
        let count = 0;
        for (const t of tickets) {
          const match = Object.entries(where).every(([k, v]) => {
            const cur = (t as unknown as Record<string, unknown>)[k];
            return v === null ? cur === null || cur === undefined : cur === v;
          });
          if (match) {
            Object.assign(t, data);
            count++;
          }
        }
        return { count };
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
  // Ticket phỏng vấn LÀ ticket HỖ TRỢ: category = khoá "hotro" của panel.
  const ticketCore = await import("../src/lib/ticket-core");
  assert.strictEqual(tickets[0].category, "hotro");
  assert.strictEqual(tickets[0].category, ticketCore.categoryByKey("hotro")?.key);
  assert.strictEqual(tickets[0].openerId, "111");
  console.log("PASS recruitment-job: bấm phỏng vấn -> mở đúng 1 kênh + đơn INTERVIEWING + job DONE (ticket loại HỖ TRỢ)");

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

  // Trần 1 ticket mở/người: ứng viên 444 đang có ticket MUA HÀNG đang mở
  // -> job FAILED lỗi rõ (kèm số ticket đang mở), KHÔNG tạo record/kênh
  // mới, đơn giữ nguyên PENDING.
  const app4: AppRow = { id: "app4", postId: "post1", userId: "444", answersJson: "[]", status: "PENDING", ticketId: null, ticketChannelId: null, post };
  apps.push(app4);
  const job4: JobRow = { id: "job4", applicationId: "app4", guildId: "g1", discordId: "444", status: "PENDING", attempts: 0, lastError: null, ticketId: null, channelId: null };
  jobs.push(job4);
  const otherTicket: TicketRow = { id: "t-other", guildId: "g1", channelId: "chan-other", openerId: "444", category: "muahang", number: 99, topic: "Mua hàng", status: "OPEN" };
  tickets.push(otherTicket);
  const ticketCountBefore = tickets.length;
  await rec.processOneRecruitmentInterviewJob(db, job4, deps);
  assert.strictEqual(job4.status, "FAILED");
  assert.ok((job4.lastError ?? "").includes("ticket-0099"), "lỗi phải nêu rõ ticket đang mở của ứng viên");
  assert.strictEqual(openCalls, 1, "đang có ticket mở -> không mở kênh phỏng vấn");
  assert.strictEqual(tickets.length, ticketCountBefore, "không tạo lén record ticket thứ hai");
  assert.strictEqual(app4.status, "PENDING", "đơn giữ nguyên PENDING khi chưa mở được ticket");
  console.log("PASS recruitment-job: ứng viên đang có ticket khác đang mở -> FAILED lỗi rõ, không tạo lén ticket thứ hai");

  // Đóng ticket kia xong, chạy lại job -> mở được ticket hỗ trợ phỏng vấn.
  otherTicket.status = "CLOSED";
  await rec.processOneRecruitmentInterviewJob(db, job4, deps);
  assert.strictEqual(job4.status, "DONE");
  assert.strictEqual(openCalls, 2);
  assert.strictEqual(app4.status, "INTERVIEWING");
  const interviewTicket2 = tickets[tickets.length - 1];
  assert.strictEqual(interviewTicket2.category, "hotro");
  assert.strictEqual(interviewTicket2.openerId, "444");
  console.log("PASS recruitment-job: đóng ticket cũ -> chạy lại mở được ticket hỗ trợ phỏng vấn");

  // Đóng như ticket thường: handler đóng của bot ticket tra record theo
  // KÊNH (findTicketByChannel) + chốt nguyên tử (closeTicketRecord) —
  // chạy đúng trên record của ticket phỏng vấn (đơn app1, kênh chan-1).
  const ticketLib = await import("../src/lib/ticket");
  const byChannel = await ticketLib.findTicketByChannel(db, "chan-1");
  assert.strictEqual(byChannel?.id, tickets[0].id);
  assert.strictEqual(byChannel?.category, "hotro");
  assert.strictEqual(await ticketLib.closeTicketRecord(db, tickets[0].id, "staff1"), true);
  assert.strictEqual(await ticketLib.closeTicketRecord(db, tickets[0].id, "staff2"), false, "đóng lần 2 phải thua (đã CLOSED)");
  assert.strictEqual(await ticketLib.findOpenTicket(db, "g1", "111"), null, "đóng xong -> người đó mở ticket mới được");
  console.log("PASS recruitment-job: ticket phỏng vấn tra theo kênh + đóng nguyên tử như ticket thường");

  console.log("ALL PASS recruitment");
}

main().catch((e) => {
  console.error("FAIL recruitment", e);
  process.exit(1);
});

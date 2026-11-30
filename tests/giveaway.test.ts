// Test đợt 6 — GIVEAWAY. Chạy: npm run test:giveaway
// Chứng minh: (1) lõi thuần: parse thời lượng, quay công bằng (loại
// ban/exclude, không trùng), đọc entries GỘP 2 emoji qua .values()
// (bẫy Collection [key,value] của bản cũ), khung embed đúng mẫu
// Discohook (ẩn dòng Yêu cầu khi trống, gạch chân khi có, thời gian
// tương đối, giữ prize + sponsor ở bản kết thúc, KHÔNG ảnh);
// (2) DB giả: CAS kết thúc chỉ 1 bên thắng, snapshot entries,
// reroll loại người đã trúng + người bị ban; (3) prefix họ "p"
// parse đúng mọi verb.
import * as assert from "assert";

/* ---------------- DB giả (đúng bề mặt prisma mà lib dùng) ---------------- */
function makeFakeDb() {
  let seqCounter = 0;
  const giveaways: any[] = [];
  const entries: any[] = [];
  const bans: any[] = [];
  const matchWhere = (row: any, where: any): boolean =>
    Object.entries(where || {}).every(([k, v]) => {
      if (v && typeof v === "object" && "lte" in (v as any)) return row[k] <= (v as any).lte;
      return row[k] === v;
    });
  const db: any = {
    giveaway: {
      create: async ({ data }: any) => {
        const row = { id: `g${giveaways.length + 1}`, seq: ++seqCounter, status: "RUNNING", winners: "[]", endedAt: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        giveaways.push(row);
        return row;
      },
      findFirst: async ({ where }: any) => giveaways.find((r) => matchWhere(r, where)) ?? null,
      findMany: async ({ where, take }: any = {}) => {
        const rows = giveaways.filter((r) => matchWhere(r, where));
        return take ? rows.slice(0, take) : rows;
      },
      findUnique: async ({ where }: any) => giveaways.find((r) => r.id === where.id) ?? null,
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const r of giveaways) if (matchWhere(r, where)) { Object.assign(r, data); count++; }
        return { count };
      },
      update: async ({ where, data }: any) => {
        const r = giveaways.find((x) => x.id === where.id);
        Object.assign(r, data);
        return r;
      },
      delete: async ({ where }: any) => {
        const i = giveaways.findIndex((x) => x.id === where.id);
        if (i >= 0) giveaways.splice(i, 1);
        return {};
      },
    },
    giveawayEntry: {
      createMany: async ({ data, skipDuplicates }: any) => {
        let count = 0;
        for (const d of data) {
          if (skipDuplicates && entries.some((e) => e.giveawayId === d.giveawayId && e.userId === d.userId)) continue;
          entries.push(d);
          count++;
        }
        return { count };
      },
      findMany: async ({ where }: any) => entries.filter((e) => e.giveawayId === where.giveawayId),
    },
    giveawayBan: {
      upsert: async ({ where, create, update }: any) => {
        const found = bans.find((b) => b.guildId === where.guildId_userId.guildId && b.userId === where.guildId_userId.userId);
        if (found) { Object.assign(found, update); return found; }
        const row = { id: `b${bans.length + 1}`, createdAt: new Date(), ...create };
        bans.push(row);
        return row;
      },
      deleteMany: async ({ where }: any) => {
        let count = 0;
        for (let i = bans.length - 1; i >= 0; i--) if (bans[i].guildId === where.guildId && bans[i].userId === where.userId) { bans.splice(i, 1); count++; }
        return { count };
      },
      findMany: async ({ where }: any) => bans.filter((b) => b.guildId === where.guildId),
      findUnique: async ({ where }: any) => bans.find((b) => b.guildId === where.guildId_userId.guildId && b.userId === where.guildId_userId.userId) ?? null,
    },
    _state: { giveaways, entries, bans },
  };
  return db;
}

/* ---------------- Discord giả ---------------- */
function fakeReaction(emoji: any, userIds: string[]) {
  return {
    emoji,
    users: {
      fetch: async ({ limit, after }: any) => {
        const start = after ? userIds.indexOf(after) + 1 : 0;
        const page = userIds.slice(start, start + limit);
        return { size: page.length, values: () => page.map((id) => ({ id, bot: id === "bot1" })) };
      },
    },
  };
}

async function main(): Promise<void> {
  const core = await import("../src/lib/giveaway-core");
  const lib = await import("../src/lib/giveaway");

  // --- parse thời lượng ---
  assert.strictEqual(core.parseGiveawayDuration("30m"), 30 * 60_000);
  assert.strictEqual(core.parseGiveawayDuration("1d12h"), 36 * 3600_000);
  assert.strictEqual(core.parseGiveawayDuration("1h30m"), 90 * 60_000);
  assert.strictEqual(core.parseGiveawayDuration("0m"), null);
  assert.strictEqual(core.parseGiveawayDuration("abc"), null);
  assert.strictEqual(core.parseGiveawayDuration("31d"), null);
  assert.strictEqual(core.parseGiveawayDuration("10"), null);
  console.log("PASS giveaway-core: parse thời lượng chặt (tiêu thụ hết chuỗi, trần 30 ngày)");

  // --- quay công bằng ---
  const pool = ["a", "b", "c", "d", "e"];
  const w = core.pickWinners(pool, { count: 2, bannedIds: new Set(["a"]), excludeIds: new Set(["b"]) });
  assert.strictEqual(w.length, 2);
  assert.ok(!w.includes("a") && !w.includes("b"));
  assert.strictEqual(new Set(w).size, 2);
  assert.deepStrictEqual(core.pickWinners(["x"], { count: 5 }), ["x"]);
  assert.deepStrictEqual(core.pickWinners([], { count: 3 }), []);
  for (let i = 0; i < 50; i++) {
    const many = core.pickWinners(pool, { count: 3 });
    assert.strictEqual(new Set(many).size, 3);
  }
  console.log("PASS giveaway-core: pickWinners loại ban/exclude, không trùng, đủ số");

  // --- đọc entries gộp 2 emoji qua .values() (bẫy Collection) ---
  const btnReaction = fakeReaction({ id: core.GIVEAWAY_EMOJI_ID, name: "button" }, ["u1", "u2", "bot1"]);
  const partyReaction = fakeReaction({ id: null, name: "🎉" }, ["u2", "u3"]);
  const otherReaction = fakeReaction({ id: null, name: "🔥" }, ["u9"]);
  const cache = new Map<string, any>([["k1", btnReaction], ["k2", partyReaction], ["k3", otherReaction]]);
  const fakeMsg: any = { reactions: { cache } };
  assert.strictEqual(core.giveawayEntryReactions(fakeMsg).length, 2);
  const entries = await core.collectGiveawayEntries(fakeMsg);
  assert.deepStrictEqual([...entries].sort(), ["u1", "u2", "u3"]);
  console.log("PASS giveaway-core: entries gộp emoji button + 🎉, trừ bot, khử trùng, bỏ emoji lạ");

  // --- khung embed ---
  const base = {
    prize: "Nitro Basic", winnersCount: 2, hostId: "host1", status: "RUNNING",
    endsAt: new Date("2030-01-01T00:00:00Z"), endedAt: null, winners: "[]",
    sponsor: null, requirement: null, requiredRoleId: null,
  };
  const run = core.buildGiveawayEmbedData(base);
  assert.strictEqual(run.color, 14905041);
  assert.ok(run.title.includes("Giveaway bắt đầu"));
  assert.ok(run.title.startsWith("⠀"), "title phải đệm U+2800");
  assert.ok(run.description.includes("## Nitro Basic"));
  assert.ok(!run.description.includes("Yêu cầu:"), "không yêu cầu -> ẩn hẳn dòng Yêu cầu");
  assert.ok(run.description.includes("<t:1893456000:R>"), "thời gian chỉ tương đối");
  assert.ok(run.description.includes("Người tài trợ: <@host1>"), "sponsor trống -> mention host");
  assert.strictEqual(run.footer, "Số người chiến thắng: 2 | Vui lòng tham gia một cách công bằng!");
  const withReq = core.buildGiveawayEmbedData({ ...base, requirement: "Có role VIP", sponsor: "Puni Store" });
  assert.ok(withReq.description.includes("Yêu cầu: __Có role VIP__"), "yêu cầu phải gạch chân");
  assert.ok(withReq.description.includes("Người tài trợ: Puni Store"));
  const withRole = core.buildGiveawayEmbedData({ ...base, requiredRoleId: "12345" });
  assert.ok(withRole.description.includes("Yêu cầu: __Có role <@&12345>__"));
  const ended = core.buildGiveawayEmbedData({ ...base, status: "ENDED", endedAt: new Date("2030-01-02T00:00:00Z") });
  assert.ok(ended.title.includes("Giveaway kết thúc"));
  assert.ok(ended.description.includes("## Nitro Basic"), "bản kết thúc giữ tên giải");
  assert.ok(ended.description.includes("Đã kết thúc <t:1893542400:R>"));
  assert.ok(ended.description.includes("Người tài trợ:"), "bản kết thúc giữ sponsor");
  assert.strictEqual(core.buildGiveawayCongratsContent(["u1", "u2"], "Nitro"), "Chúc mừng <@u1>, <@u2> đã chiến thắng giveaway: Nitro");
  console.log("PASS giveaway-core: khung embed đúng mẫu (màu/title đệm/prize/sponsor/footer, ẩn-hiện Yêu cầu)");

  // --- prefix họ "p" ---
  const pc = core.parseGiveawayPrefixCommand("pga 1d 2 Nitro Basic | yc: Có role VIP | tt: Puni Store | role: <@&12345>", "p");
  assert.deepStrictEqual(pc, { kind: "create", durationMs: 86400_000, winnerCount: 2, prize: "Nitro Basic", requiredRoleId: "12345", requirement: "Có role VIP", sponsor: "Puni Store" });
  assert.deepStrictEqual(core.parseGiveawayPrefixCommand("plistga", "p"), { kind: "list" });
  assert.deepStrictEqual(core.parseGiveawayPrefixCommand("prerollga 3 1", "p"), { kind: "reroll", id: 3, count: 1 });
  assert.deepStrictEqual(core.parseGiveawayPrefixCommand("pendga 3", "p"), { kind: "end", id: 3 });
  assert.deepStrictEqual(core.parseGiveawayPrefixCommand("pdelga 3", "p"), { kind: "delete", id: 3 });
  assert.deepStrictEqual(core.parseGiveawayPrefixCommand("pbanga <@99999> gian lận", "p"), { kind: "ban", userId: "99999", reason: "gian lận" });
  assert.deepStrictEqual(core.parseGiveawayPrefixCommand("punbanga 99999", "p"), { kind: "unban", userId: "99999" });
  assert.deepStrictEqual(core.parseGiveawayPrefixCommand("peditga 3 w3 2d Giải mới", "p"), { kind: "edit", id: 3, prize: "Giải mới", winnerCount: 3, durationMs: 172800_000 });
  assert.strictEqual(core.parseGiveawayPrefixCommand("pga", "p")?.kind, "help");
  assert.strictEqual(core.parseGiveawayPrefixCommand("punihunt", "p"), null);
  assert.strictEqual(core.parseGiveawayPrefixCommand("hello", "p"), null);
  console.log("PASS giveaway-core: prefix pga/prerollga/plistga/pendga/pdelga/pbanga/punbanga/peditga parse đúng");

  // --- DB giả: CAS kết thúc + snapshot + reroll ---
  const db = makeFakeDb();
  const g = await lib.createGiveawayRecord(
    { guildId: "G1", channelId: "C1", messageId: "M1", prize: "Nitro", winnersCount: 1, hostId: "host1", endsAt: new Date(Date.now() - 1000) },
    db as any,
  );
  assert.strictEqual(g.seq, 1);
  const due = await lib.dueGiveaways(new Date(), db as any);
  assert.strictEqual(due.length, 1);

  const sentEdits: any[] = [];
  const sentReplies: any[] = [];
  const msgObj: any = {
    id: "M1",
    reactions: { cache },
    edit: async (opts: any) => { sentEdits.push(opts); return msgObj; },
    reply: async (opts: any) => { sentReplies.push(opts); return {}; },
  };
  const fakeClient: any = {
    channels: { fetch: async () => ({ isTextBased: () => true, messages: { fetch: async () => msgObj } }) },
    guilds: { fetch: async () => { throw new Error("không cần guild khi không có role bắt buộc"); } },
  };
  await lib.banFromGiveaways({ guildId: "G1", userId: "u3", modId: "mod1" }, db as any);
  const endedOk = await lib.endGiveawayFlow(fakeClient, g, db as any);
  assert.strictEqual(endedOk, true);
  const after = await lib.getGiveawayBySeq("G1", 1, db as any);
  assert.strictEqual(after!.status, "ENDED");
  const winners = core.giveawayWinnersOf(after!);
  assert.strictEqual(winners.length, 1);
  assert.ok(winners[0] === "u1" || winners[0] === "u2", "người bị ban u3 không bao giờ trúng");
  assert.strictEqual(sentEdits.length, 1, "embed được sửa tại chỗ đúng 1 lần");
  assert.strictEqual(sentReplies.length, 1, "reply chúc mừng đúng 1 lần");
  assert.ok(String(sentReplies[0].content).includes("đã chiến thắng giveaway: Nitro"));
  const snap = await lib.getSnapshottedEntries(g.id, db as any);
  assert.deepStrictEqual([...snap].sort(), ["u1", "u2", "u3"], "snapshot giữ toàn bộ entries lúc kết thúc");
  // CAS: kết thúc lần 2 phải thua
  const again = await lib.endGiveawayFlow(fakeClient, { ...after!, status: "RUNNING" }, db as any);
  assert.strictEqual(again, false, "CAS: giveaway đã ENDED thì bên sau thua, không sửa/reply lần 2");
  assert.strictEqual(sentEdits.length, 1);
  // Reroll: loại người đã trúng + bị ban -> chỉ còn 1 ứng viên còn lại
  const fresh = await lib.rerollGiveawayFlow(fakeClient, after!, 1, db as any);
  assert.ok(fresh && fresh.length === 1 && !winners.includes(fresh[0]) && fresh[0] !== "u3");
  const afterReroll = await lib.getGiveawayBySeq("G1", 1, db as any);
  assert.strictEqual(core.giveawayWinnersOf(afterReroll!).length, 2, "reroll cộng thêm vào winners");
  // Unban
  assert.strictEqual(await lib.unbanFromGiveaways("G1", "u3", db as any), true);
  assert.strictEqual((await lib.bannedIdSet("G1", db as any)).size, 0);
  console.log("PASS giveaway: CAS kết thúc 1 bên thắng, snapshot + reroll loại trúng/ban, ban/unban đúng");

  console.log("\nALL GIVEAWAY TESTS PASS");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

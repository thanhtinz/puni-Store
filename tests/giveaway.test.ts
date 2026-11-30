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
  const joins: any[] = [];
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
    giveawayJoin: {
      findMany: async ({ where }: any) => joins.filter((j) => j.giveawayId === where.giveawayId),
      deleteMany: async ({ where }: any) => {
        let count = 0;
        for (let i = joins.length - 1; i >= 0; i--) if (joins[i].giveawayId === where.giveawayId && joins[i].userId === where.userId) { joins.splice(i, 1); count++; }
        return { count };
      },
    },
    _state: { giveaways, entries, bans, joins },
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
      remove: async (_id: string) => ({}),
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

  // --- Pool GỘP 2 nguồn: reaction + join từ Mini App ---
  assert.deepStrictEqual(core.mergeGiveawayEntries(["a", "b"], ["b", "c"]), ["a", "b", "c"], "gộp 2 nguồn khử trùng theo userId");
  assert.deepStrictEqual(core.mergeGiveawayEntries([], ["x"]), ["x"]);
  assert.deepStrictEqual(core.mergeGiveawayEntries(["x"], []), ["x"]);

  // Giveaway #2: role bắt buộc R1. Reaction: r1 (có role), r2 (thiếu
  // role). App join: r2 (trùng với reaction), a1 (có role), a2 (có
  // role nhưng BỊ BAN), a3 (thiếu role). Pool gộp sau lọc role =
  // {r1, a1, a2}; winners (trần 10) loại ban -> đúng {r1, a1}.
  const g2 = await lib.createGiveawayRecord(
    { guildId: "G1", channelId: "C2", messageId: "M2", prize: "VIP", winnersCount: 10, requiredRoleId: "R1", hostId: "host1", endsAt: new Date(Date.now() - 1000) },
    db as any,
  );
  (db as any)._state.joins.push(
    { giveawayId: g2.id, userId: "r2", source: "APP" },
    { giveawayId: g2.id, userId: "a1", source: "APP" },
    { giveawayId: g2.id, userId: "a2", source: "APP" },
    { giveawayId: g2.id, userId: "a3", source: "APP" },
  );
  await lib.banFromGiveaways({ guildId: "G1", userId: "a2", modId: "mod1" }, db as any);
  const roleOf: Record<string, boolean> = { r1: true, r2: false, a1: true, a2: true, a3: false };
  const btnReaction2 = fakeReaction({ id: core.GIVEAWAY_EMOJI_ID, name: "button" }, ["r1", "r2", "bot1"]);
  const cache2 = new Map<string, any>([["k1", btnReaction2]]);
  const msgObj2: any = {
    id: "M2",
    reactions: { cache: cache2 },
    edit: async (opts: any) => { sentEdits.push(opts); return msgObj2; },
    reply: async (opts: any) => { sentReplies.push(opts); return {}; },
  };
  const fakeGuild2: any = {
    members: {
      fetch: async (id: string) => ({ id, roles: { cache: { has: (rid: string) => rid === "R1" && !!roleOf[id] } } }),
    },
  };
  const fakeClient2: any = {
    channels: { fetch: async () => ({ isTextBased: () => true, messages: { fetch: async () => msgObj2 } }) },
    guilds: { fetch: async () => fakeGuild2 },
  };
  // collectAll: tin còn -> gộp đủ 2 nguồn; tin mất (null) -> chỉ nguồn app
  const poolAll = await lib.collectAllGiveawayEntries(g2 as any, msgObj2, db as any);
  assert.deepStrictEqual([...poolAll].sort(), ["a1", "a2", "a3", "r1", "r2"], "pool gộp = reaction ∪ app, khử trùng (r2 tính 1 lần, trừ bot)");
  const poolAppOnly = await lib.collectAllGiveawayEntries(g2 as any, null, db as any);
  assert.deepStrictEqual([...poolAppOnly].sort(), ["a1", "a2", "a3", "r2"], "tin mất -> pool chỉ còn nguồn app");
  const ended2 = await lib.endGiveawayFlow(fakeClient2, g2, db as any);
  assert.strictEqual(ended2, true);
  const after2 = await lib.getGiveawayBySeq("G1", 2, db as any);
  const winners2 = core.giveawayWinnersOf(after2!);
  assert.deepStrictEqual([...winners2].sort(), ["a1", "r1"], "winners = có role + không ban, gộp cả 2 nguồn (a2 ban, r2/a3 thiếu role đều loại)");
  const snap2 = await lib.getSnapshottedEntries(g2.id, db as any);
  assert.deepStrictEqual([...snap2].sort(), ["a1", "a2", "r1"], "snapshot gồm cả người vào từ app (sau lọc role, gồm a2 bị ban như hành vi cũ)");
  // Ban 1 người đang có join ở giveaway ĐANG CHẠY -> dòng join bị gỡ
  const g3 = await lib.createGiveawayRecord(
    { guildId: "G1", channelId: "C3", messageId: "M3", prize: "X", winnersCount: 1, hostId: "host1", endsAt: new Date(Date.now() + 60_000) },
    db as any,
  );
  (db as any)._state.joins.push({ giveawayId: g3.id, userId: "a9", source: "APP" });
  await lib.banFromGiveaways({ guildId: "G1", userId: "a9", modId: "mod1" }, db as any);
  await lib.removeUserFromRunningGiveaways(fakeClient2, "G1", "a9", db as any);
  assert.deepStrictEqual(await lib.getAppJoinUserIds(g3.id, db as any), [], "ban -> join app ở giveaway đang chạy bị gỡ ngay");
  console.log("PASS giveaway: pool gộp reaction + app (trùng 1 suất, ban/role áp cả 2 nguồn), snapshot gồm nguồn app");

  console.log("\nALL GIVEAWAY TESTS PASS");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

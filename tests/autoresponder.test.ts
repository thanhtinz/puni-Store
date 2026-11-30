// Test đợt 6 — AUTORESPONDER. Chạy: npm run test:autoresponder
// Chứng minh: (1) khớp đủ 6 loại EXACT/CONTAINS/STARTS_WITH/
// ENDS_WITH/REGEX/ANY + caseSensitive + chặn regex nguy hiểm;
// (2) điều kiện tĩnh (kênh/role/ticket/staff/bot/cửa sổ giờ VN qua
// nửa đêm) + điều kiện động (perUserLimit/cooldown/maxTriggers);
// (3) render token + payload TEXT/EMBED/nút/select; (4) hàng đợi
// bền bằng DB giả: enqueue -> "restart" (sweep mới) -> SENT đúng 1
// lần, chạy sweep lại không gửi trùng, SENDING quá hạn 120s được
// nhận lại, responder tắt -> SKIPPED, thống kê cổng gộp pending.
import * as assert from "assert";

function makeFakeDb() {
  const responders: any[] = [];
  const logs: any[] = [];
  const pending: any[] = [];
  const matchWhere = (row: any, where: any): boolean =>
    Object.entries(where || {}).every(([k, v]) => {
      if (v && typeof v === "object") {
        if ("in" in (v as any)) return (v as any).in.includes(row[k]);
        if ("lt" in (v as any)) return row[k] < (v as any).lt;
        if ("lte" in (v as any)) return row[k] <= (v as any).lte;
        if ("not" in (v as any)) return row[k] !== (v as any).not;
      }
      return row[k] === v;
    });
  const db: any = {
    autoresponder: {
      findUnique: async ({ where }: any) => responders.find((r) => r.id === where.id) ?? null,
      findMany: async () => responders,
      update: async ({ where, data }: any) => {
        const r = responders.find((x) => x.id === where.id);
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === "object" && "increment" in (v as any)) r[k] += (v as any).increment;
          else r[k] = v;
        }
        return r;
      },
    },
    autoresponderLog: {
      create: async ({ data }: any) => { const row = { id: `l${logs.length + 1}`, createdAt: new Date(), ...data }; logs.push(row); return row; },
      count: async ({ where }: any) => logs.filter((l) => matchWhere(l, where)).length,
      findFirst: async ({ where }: any) => {
        const rows = logs.filter((l) => matchWhere(l, where)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return rows[0] ?? null;
      },
    },
    autoresponderPending: {
      create: async ({ data }: any) => { const row = { id: `p${pending.length + 1}`, status: "PENDING", claimId: null, claimedAt: null, error: null, createdAt: new Date(), updatedAt: new Date(), ...data }; pending.push(row); return row; },
      findMany: async ({ where, take }: any = {}) => {
        let rows = pending.slice();
        if (where?.OR) rows = rows.filter((r) => where.OR.some((cond: any) => matchWhere(r, cond)));
        else if (where) rows = rows.filter((r) => matchWhere(r, where));
        rows.sort((a, b) => a.deliverAt.getTime() - b.deliverAt.getTime());
        return take ? rows.slice(0, take) : rows;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const r of pending) if (matchWhere(r, where)) { Object.assign(r, data); count++; }
        return { count };
      },
      count: async ({ where }: any) => pending.filter((r) => matchWhere(r, where)).length,
      findFirst: async ({ where }: any) => {
        const rows = pending.filter((r) => matchWhere(r, where)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return rows[0] ?? null;
      },
    },
    _state: { responders, logs, pending },
  };
  return db;
}

function baseConfig(over: Partial<any> = {}): any {
  return {
    id: "r1", guildId: "G1", name: "Test", enabled: true, priority: 0,
    matchType: "CONTAINS", triggers: ["giá"], caseSensitive: false,
    responses: [{ kind: "TEXT", content: "ok" }], randomResponse: false,
    channelIds: [], ticketOnly: false, roleIds: [], ignoreStaff: false, ignoreBots: true,
    perUserLimit: 0, cooldownSec: 0, activeFrom: null, activeTo: null,
    maxTriggers: 0, delaySec: 0, deleteTrigger: false, replyMode: false, dmMode: false,
    triggerCount: 0, lastTriggeredAt: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    ...over,
  };
}

async function main(): Promise<void> {
  const core = await import("../src/lib/autoresponder-core");
  const engine = await import("../src/lib/autoresponder");

  // --- khớp 6 loại ---
  assert.strictEqual(core.matchArTrigger("EXACT", ["xin chào"], "  Xin Chào ", false), "xin chào");
  assert.strictEqual(core.matchArTrigger("EXACT", ["xin chào"], "xin chào bạn", false), null);
  assert.strictEqual(core.matchArTrigger("CONTAINS", ["giá"], "cho hỏi giá bao nhiêu", false), "giá");
  assert.strictEqual(core.matchArTrigger("STARTS_WITH", ["!help"], "!help tôi với", false), "!help");
  assert.strictEqual(core.matchArTrigger("ENDS_WITH", ["không?"], "được không?", false), "không?");
  assert.strictEqual(core.matchArTrigger("REGEX", ["đơn\\s+\\d+"], "đơn 123 của tôi", false), "đơn\\s+\\d+");
  assert.strictEqual(core.matchArTrigger("ANY", [], "bất cứ gì", false), "(mọi tin nhắn)");
  assert.strictEqual(core.matchArTrigger("CONTAINS", ["Giá"], "GIÁ bao nhiêu", true), null, "caseSensitive phải phân biệt hoa thường");
  assert.strictEqual(core.matchArTrigger("CONTAINS", ["Giá"], "Giá bao nhiêu", true), "Giá");
  assert.strictEqual(core.matchArTrigger("REGEX", ["(a+)+$"], "aaaaaaaaaaaaaaaaaaaaaaaaaaaaab", false), null, "regex thảm hoạ phải bị chặn");
  assert.strictEqual(core.matchArTrigger("REGEX", ["[hỏng"], "gì đó", false), null, "regex không biên dịch được -> không khớp, không crash");
  console.log("PASS autoresponder-core: khớp đủ 6 loại + caseSensitive + chặn regex nguy hiểm/hỏng");

  // --- cửa sổ giờ VN ---
  const at = (iso: string) => new Date(iso);
  // 23:30 VN = 16:30 UTC; cửa sổ 22:00 -> 02:00 (qua nửa đêm)
  assert.strictEqual(core.arInActiveWindow("22:00", "02:00", at("2026-11-30T16:30:00Z")), true);
  assert.strictEqual(core.arInActiveWindow("22:00", "02:00", at("2026-11-30T10:00:00Z")), false, "17:00 VN ngoài cửa sổ đêm");
  assert.strictEqual(core.arInActiveWindow("08:00", "17:00", at("2026-11-30T03:00:00Z")), true, "10:00 VN trong giờ hành chính");
  assert.strictEqual(core.arInActiveWindow(null, null, at("2026-11-30T03:00:00Z")), true);
  console.log("PASS autoresponder-core: cửa sổ giờ Asia/Ho_Chi_Minh, qua nửa đêm đúng");

  // --- điều kiện tĩnh/động ---
  const ctx = { channelId: "C1", userId: "U1", memberRoleIds: ["R1"], isStaff: false, isBot: false, isTicketChannel: false };
  const now = new Date();
  assert.strictEqual(core.arPassesStaticConditions(baseConfig(), ctx, now), true);
  assert.strictEqual(core.arPassesStaticConditions(baseConfig({ channelIds: ["C2"] }), ctx, now), false);
  assert.strictEqual(core.arPassesStaticConditions(baseConfig({ roleIds: ["R9"] }), ctx, now), false);
  assert.strictEqual(core.arPassesStaticConditions(baseConfig({ ticketOnly: true }), ctx, now), false);
  assert.strictEqual(core.arPassesStaticConditions(baseConfig({ ticketOnly: true }), { ...ctx, isTicketChannel: true }, now), true);
  assert.strictEqual(core.arPassesStaticConditions(baseConfig(), { ...ctx, isBot: true }, now), false, "ignoreBots=true chặn bot");
  assert.strictEqual(core.arPassesStaticConditions(baseConfig({ ignoreBots: false }), { ...ctx, isBot: true }, now), true);
  assert.strictEqual(core.arPassesStaticConditions(baseConfig({ ignoreStaff: true }), { ...ctx, isStaff: true }, now), false);
  assert.strictEqual(core.arPassesDynamicConditions(baseConfig({ perUserLimit: 2 }), { sentCount: 2, lastSentAt: null }, 0, now), false);
  assert.strictEqual(core.arPassesDynamicConditions(baseConfig({ cooldownSec: 60 }), { sentCount: 1, lastSentAt: now.getTime() - 30_000 }, 0, now), false);
  assert.strictEqual(core.arPassesDynamicConditions(baseConfig({ cooldownSec: 60 }), { sentCount: 1, lastSentAt: now.getTime() - 61_000 }, 0, now), true);
  assert.strictEqual(core.arPassesDynamicConditions(baseConfig({ maxTriggers: 5 }), { sentCount: 0, lastSentAt: null }, 5, now), false);
  console.log("PASS autoresponder-core: điều kiện kênh/role/ticket/staff/bot + perUserLimit/cooldown/maxTriggers");

  // --- render + payload ---
  const rctx = { userId: "U1", username: "tin", channelId: "C1", guildName: "Puni Store" };
  assert.strictEqual(core.renderArText("Chào {user} đến {server}", rctx), "Chào <@U1> đến Puni Store");
  const p1 = core.buildArPayload({ kind: "TEXT", content: "Giá ở {server} nhé {username}", mentionUser: true }, rctx);
  assert.strictEqual(p1.content, "Giá ở Puni Store nhé tin");
  assert.deepStrictEqual(p1.allowedMentions.users, ["U1"]);
  const p2 = core.buildArPayload(
    { kind: "EMBED", embed: { title: "Hỗ trợ", description: "Mô tả", color: "#3666CC", footer: "{server}" }, buttons: [{ label: "Mở web", url: "https://example.com" }], select: { options: [{ label: "Xem giá", responseIndex: 1 }] } },
    rctx,
  );
  assert.strictEqual(p2.embed?.color, 0x3666cc);
  assert.strictEqual(p2.embed?.footer, "Puni Store");
  assert.strictEqual(p2.buttons?.length, 1);
  assert.strictEqual(p2.select?.options[0].responseIndex, 1);
  const parsed = core.parseArResponses(JSON.stringify([{ kind: "EMBED", embed: { title: "T" }, buttons: [{ label: "x", url: "https://a.b" }, { label: "", url: "" }] }]));
  assert.strictEqual(parsed.length, 1);
  assert.strictEqual(parsed[0].buttons?.length, 1, "nút thiếu label/url bị loại khi parse");
  console.log("PASS autoresponder-core: render token {user}/{server} + payload TEXT/EMBED/nút/select + parse sạch");

  // --- hàng đợi bền: enqueue -> restart -> SENT đúng 1 lần ---
  const db = makeFakeDb();
  const responderRow = {
    id: "r1", guildId: "G1", name: "Delay", enabled: true, priority: 0, matchType: "CONTAINS",
    triggers: "[]", caseSensitive: false, responses: "[]", randomResponse: false, channelIds: "[]",
    ticketOnly: false, roleIds: "[]", ignoreStaff: false, ignoreBots: true, perUserLimit: 0, cooldownSec: 0,
    activeFrom: null, activeTo: null, maxTriggers: 0, delaySec: 30, deleteTrigger: false, replyMode: false,
    dmMode: false, triggerCount: 0, lastTriggeredAt: null, createdBy: "", createdAt: new Date(), updatedAt: new Date(),
  };
  db._state.responders.push(responderRow);
  const payload = core.buildArPayload({ kind: "TEXT", content: "Phản hồi trễ" }, rctx);
  await db.autoresponderPending.create({
    data: {
      responderId: "r1", guildId: "G1", channelId: "C1", userId: "U1", messageId: "M1",
      responseIndex: 0, payload: JSON.stringify(payload), triggerText: "giá",
      replyMode: false, dmMode: false, deleteTrigger: false, deliverAt: new Date(Date.now() - 1000),
    },
  });
  // Thống kê cổng phải đếm cả pending (chưa gửi)
  const statsBefore = await engine.getArUserStats("r1", "U1", db as any);
  assert.strictEqual(statsBefore.sentCount, 1, "pending được đếm vào thống kê cổng");
  assert.strictEqual(await engine.getArTotalSent(baseConfig({ id: "r1" }), db as any), 1);

  const sentTexts: string[] = [];
  const fakeChannel = {
    isTextBased: () => true,
    send: async (opts: any) => { sentTexts.push(opts.content || ""); return {}; },
    messages: { fetch: async () => null },
  };
  const fakeClient: any = { channels: { fetch: async () => fakeChannel }, users: { fetch: async () => ({ send: async () => {} }) } };

  // "Restart": sweep mới hoàn toàn nhặt việc cũ
  const done1 = await engine.runArPendingSweep(fakeClient, new Date(), db as any);
  assert.strictEqual(done1, 1);
  assert.deepStrictEqual(sentTexts, ["Phản hồi trễ"]);
  assert.strictEqual(db._state.pending[0].status, "SENT");
  assert.strictEqual(db._state.logs.length, 1);
  assert.strictEqual(db._state.logs[0].status, "SENT");
  assert.strictEqual(responderRow.triggerCount, 1, "triggerCount tăng đúng 1");
  // Sweep lại: không gửi trùng
  const done2 = await engine.runArPendingSweep(fakeClient, new Date(), db as any);
  assert.strictEqual(done2, 0);
  assert.strictEqual(sentTexts.length, 1, "không gửi trùng sau restart/sweep lại");
  console.log("PASS autoresponder: hàng đợi bền enqueue -> restart -> SENT đúng 1 lần, không trùng");

  // SENDING quá hạn 120s -> nhận lại; responder tắt -> SKIPPED
  await db.autoresponderPending.create({
    data: {
      responderId: "r1", guildId: "G1", channelId: "C1", userId: "U2", messageId: "M2",
      responseIndex: 0, payload: JSON.stringify(payload), triggerText: "giá",
      replyMode: false, dmMode: false, deleteTrigger: false, deliverAt: new Date(Date.now() - 200_000),
    },
  });
  const stale = db._state.pending[1];
  stale.status = "SENDING";
  stale.claimId = "claim-cu";
  stale.claimedAt = new Date(Date.now() - 121_000);
  const done3 = await engine.runArPendingSweep(fakeClient, new Date(), db as any);
  assert.strictEqual(done3, 1, "SENDING quá hạn phải được nhận lại");
  assert.strictEqual(stale.status, "SENT");
  assert.strictEqual(sentTexts.length, 2);

  responderRow.enabled = false;
  await db.autoresponderPending.create({
    data: {
      responderId: "r1", guildId: "G1", channelId: "C1", userId: "U3", messageId: "M3",
      responseIndex: 0, payload: JSON.stringify(payload), triggerText: "giá",
      replyMode: false, dmMode: false, deleteTrigger: false, deliverAt: new Date(Date.now() - 1000),
    },
  });
  await engine.runArPendingSweep(fakeClient, new Date(), db as any);
  assert.strictEqual(db._state.pending[2].status, "SKIPPED", "responder tắt lúc tới hạn -> SKIPPED, không gửi");
  assert.strictEqual(sentTexts.length, 2);
  console.log("PASS autoresponder: SENDING stale nhận lại + responder tắt -> SKIPPED");

  console.log("\nALL AUTORESPONDER TESTS PASS");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

// Test đợt 4 — ticket bản đơn giản. Chạy: npm run test:ticket
// Chứng minh: (1) lõi thuần: parse custom_id, cấu hình, ping nguyên văn,
// tên kênh, quyền kênh, payload panel V2 đúng mẫu; (2) DB giả: trần
// 1 ticket mở/người, bộ đếm số tăng đúng, đóng nguyên tử (đóng trùng
// chỉ 1 bên thắng), xoá nguyên tử (record giữ, channelId -> null).
import * as assert from "assert";

async function main(): Promise<void> {
  const core = await import("../src/lib/ticket-core");

  // --- custom_id ---
  const mua = core.categoryByKey("muahang")!;
  assert.strictEqual(core.buildOpenCustomId(mua), "tkp:open:2:2");
  const parsed = core.parseOpenCustomId("tkp:open:2:3");
  assert.ok(parsed && parsed.category.key === "baohanh" && parsed.panelId === 2);
  assert.strictEqual(core.parseOpenCustomId("tkp:open:2:99"), null);
  assert.strictEqual(core.parseOpenCustomId("tkp:open:x:2"), null);
  assert.strictEqual(core.parseOpenCustomId("shop:buy:1"), null);
  const del = core.parseDeleteCustomId("tk:delete:abc123");
  assert.deepStrictEqual(del, { ticketId: "abc123", confirm: false });
  assert.deepStrictEqual(core.parseDeleteCustomId("tk:deleteok:abc123"), {
    ticketId: "abc123",
    confirm: true,
  });
  assert.strictEqual(core.parseDeleteCustomId("tk:close"), null);
  console.log("PASS ticket-core: custom_id mở/xoá parse đúng, id lạ bị loại");

  // --- cấu hình ---
  const cfgRaw = JSON.stringify({
    panelChannelId: "1505410533938172054",
    parentCategoryId: "1576508013295042621",
    staffRoleIds: ["1505406310311657624", "1505406211636592780"],
    pingRoleId: "1505406310311657624",
    panelMessageId: "1576626024681054299",
  });
  const cfg = core.parseTicketConfig(cfgRaw, "1505404647924564091");
  assert.ok(cfg && cfg.panelMessageId === "1576626024681054299");
  assert.strictEqual(core.parseTicketConfig(null, "g"), null);
  assert.strictEqual(core.parseTicketConfig("{hỏng", "g"), null);
  assert.strictEqual(core.parseTicketConfig(JSON.stringify({ panelChannelId: "x" }), "g"), null);
  const roundtrip = core.parseTicketConfig(core.serializeTicketConfig(cfg!), cfg!.guildId);
  assert.deepStrictEqual(roundtrip, cfg);
  console.log("PASS ticket-core: cấu hình parse/serialize khớp, cấu hình hỏng -> null (fail-closed)");

  // --- nội dung ---
  assert.strictEqual(core.buildChannelName(1), "ticket-0001");
  assert.strictEqual(core.buildChannelName(123), "ticket-0123");
  assert.strictEqual(
    core.buildOpenPing(mua, "1505406310311657624"),
    "<@&1505406310311657624> ra bán hàng cho khách nè!",
  );
  assert.strictEqual(
    core.buildOpenPing(core.categoryByKey("baohanh")!, "1505406310311657624"),
    "<@&1505406310311657624> ra bảo hành đi kìa khách đang chờ!",
  );
  assert.strictEqual(
    core.buildOpenPing(core.categoryByKey("hotro")!, "1505406310311657624"),
    "<@&1505406310311657624> khách đang muốn hỗ trợ vấn đề gì kìa mau ra giải quyết đi!",
  );
  assert.ok(core.isStaffMember(["1505406211636592780"], cfg!.staffRoleIds));
  assert.ok(!core.isStaffMember(["999999999999999999"], cfg!.staffRoleIds));
  console.log("PASS ticket-core: tên kênh + câu ping nguyên văn Tín + cổng staff đúng");

  // --- quyền kênh ---
  const { PermissionFlagsBits } = await import("discord.js");
  const ow = core.buildChannelOverwrites({
    everyoneRoleId: "1505404647924564091",
    openerId: "111",
    staffRoleIds: cfg!.staffRoleIds,
    botUserId: "222",
  });
  const everyone = ow.find((o) => o.id === "1505404647924564091")!;
  assert.ok(everyone.deny?.includes(PermissionFlagsBits.ViewChannel), "@everyone phải bị chặn xem");
  const opener = ow.find((o) => o.id === "111")!;
  assert.ok(
    opener.allow?.includes(PermissionFlagsBits.ViewChannel) &&
      opener.allow?.includes(PermissionFlagsBits.SendMessages),
    "người mở phải xem + nhắn được",
  );
  for (const roleId of cfg!.staffRoleIds) {
    const spec = ow.find((o) => o.id === roleId)!;
    assert.ok(spec.allow?.includes(PermissionFlagsBits.ViewChannel), `role staff ${roleId} phải xem được`);
  }
  const bot = ow.find((o) => o.id === "222")!;
  assert.ok(bot.allow?.includes(PermissionFlagsBits.ManageChannels), "bot phải có ManageChannels");
  assert.strictEqual(ow.length, 5, "đúng 5 overwrite: everyone + người mở + 2 role staff + bot");
  console.log("PASS ticket-core: quyền kênh — @everyone bị chặn, người mở/staff/bot vào đúng");

  // --- payload panel V2 ---
  const panelJson = core.buildPanelContainer().toJSON() as unknown as Record<string, unknown>;
  assert.strictEqual(panelJson.type, 17, "phải là Container (type 17)");
  assert.strictEqual(panelJson.accent_color, 5814783);
  const children = panelJson.components as Array<Record<string, unknown>>;
  assert.deepStrictEqual(
    children.map((c) => c.type),
    [12, 10, 14, 10, 14, 1, 10],
    "thứ tự: banner -> tiêu đề -> kẻ -> thân -> kẻ -> hàng nút -> footer",
  );
  const title = children[1].content as string;
  assert.strictEqual(title, "# Ticket hỗ trợ");
  const body = children[3].content as string;
  assert.ok(body.includes("<:muahang:1573586806744555582>") && body.includes("can thiệp"), "thân panel đủ 3 mục + dòng Quản lý");
  const rowChildren = (children[5].components as Array<Record<string, unknown>>).map((b) => ({
    id: b.custom_id,
    label: b.label,
    style: b.style,
  }));
  assert.deepStrictEqual(rowChildren, [
    { id: "tkp:open:2:2", label: "Mua hàng", style: 2 },
    { id: "tkp:open:2:3", label: "Bảo hành", style: 2 },
    { id: "tkp:open:2:4", label: "Hỗ trợ", style: 2 },
  ]);
  assert.strictEqual(children[6].content, "-# Puni Ticket được phát triển và vận hành bởi Puni Store");
  console.log("PASS ticket-core: payload panel V2 đúng mẫu đang sống (khung, kẻ thật, 3 nút Secondary)");

  // --- DB giả: trần + đếm số + đóng/xoá nguyên tử ---
  const ticket = await import("../src/lib/ticket");
  interface Row {
    id: string;
    guildId: string;
    channelId: string | null;
    openerId: string;
    category: string;
    number: number;
    status: string;
    closedAt: Date | null;
    closedById: string | null;
    deletedAt: Date | null;
    deletedById: string | null;
  }
  const rows: Row[] = [];
  const counters = new Map<string, number>();
  let seq = 0;
  const fakeDb = {
    discordTicket: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        rows.find((r) => Object.entries(where).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v)) ?? null,
      findUnique: async ({ where }: { where: { id: string } }) => rows.find((r) => r.id === where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: `t${++seq}`,
          closedAt: null,
          closedById: null,
          deletedAt: null,
          deletedById: null,
          ...data,
        } as Row;
        rows.push(row);
        return row;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const r of rows) {
          const match = Object.entries(where).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v);
          if (match) {
            Object.assign(r, data);
            count++;
          }
        }
        return { count };
      },
    },
    ticketCounter: {
      upsert: async ({ where, create, update }: { where: { guildId: string }; create: { value: number }; update: { value: { increment: number } } }) => {
        const cur = counters.get(where.guildId);
        const value = cur === undefined ? create.value : cur + update.value.increment;
        counters.set(where.guildId, value);
        return { guildId: where.guildId, value };
      },
    },
  };
  const db = fakeDb as unknown as Parameters<typeof ticket.findOpenTicket>[0];
  const G = "1505404647924564091";

  const n1 = await ticket.claimTicketNumber(db, G);
  const n2 = await ticket.claimTicketNumber(db, G);
  assert.deepStrictEqual([n1, n2], [1, 2], "bộ đếm phải tăng 1, 2");
  const t1 = await ticket.createTicketRecord(db, {
    guildId: G,
    channelId: "c1",
    openerId: "user1",
    category: "muahang",
    number: n1,
    topic: "Mua hàng",
  });
  const open = await ticket.findOpenTicket(db, G, "user1");
  assert.ok(open && open.id === t1.id, "trần 1/người: phải thấy ticket đang mở của user1");
  assert.strictEqual(await ticket.findOpenTicket(db, G, "user2"), null);

  const won1 = await ticket.closeTicketRecord(db, t1.id, "staff1");
  const won2 = await ticket.closeTicketRecord(db, t1.id, "staff2");
  assert.ok(won1 && !won2, "đóng trùng: chỉ 1 bên thắng");
  assert.strictEqual(await ticket.findOpenTicket(db, G, "user1"), null, "đã đóng -> mở ticket mới được");

  const del1 = await ticket.markTicketDeleted(db, t1.id, "staff1");
  const del2 = await ticket.markTicketDeleted(db, t1.id, "staff1");
  assert.ok(del1 && !del2, "xoá trùng: chỉ 1 lần thắng");
  const after = await ticket.findTicketById(db, t1.id);
  assert.ok(after && after.channelId === null && after.deletedAt !== null, "record giữ nguyên, channelId -> null");
  console.log("PASS ticket DB (giả): trần 1/người, đếm số, đóng/xoá nguyên tử đúng luật");

  // --- Ưu tiên theo rank (Tín lệnh 2026-11-30): parser + tính rank ---
  const prio = await import("../src/lib/ticket-priority");
  const TIERS_JSON = JSON.stringify([
    { name: "Đồng", minSpendVnd: 0, roleId: "1573311097740722397" },
    { name: "Bạc", minSpendVnd: 500000, roleId: "1573311185078722580" },
    { name: "Vàng", minSpendVnd: 2000000, roleId: "1573311270055321710" },
    { name: "Kim Cương", minSpendVnd: 10000000, roleId: "1573311548141600858" },
  ]);
  const tiers = prio.parseRankTiers(TIERS_JSON);
  assert.strictEqual(tiers.length, 4);
  assert.deepStrictEqual(tiers.map((t) => t.name), ["Đồng", "Bạc", "Vàng", "Kim Cương"]);
  assert.deepStrictEqual(prio.parseRankTiers("{hỏng"), []);
  assert.deepStrictEqual(prio.parseRankTiers(null), []);
  assert.deepStrictEqual(
    prio.parseRankTiers(JSON.stringify([{ name: "X", minSpendVnd: -5 }, { name: "", minSpendVnd: 0 }, { name: "Y" }])),
    [],
    "dòng bẩn (mốc âm / thiếu tên / thiếu mốc) phải bị loại",
  );
  assert.strictEqual(prio.computeOpenerRank(tiers, 0).tierName, "Đồng", "mốc 0 = bậc nền");
  assert.strictEqual(prio.computeOpenerRank(tiers, 600_000).tierIndex, 1);
  const vang = prio.computeOpenerRank(tiers, 2_500_000);
  assert.ok(vang.tierName === "Vàng" && vang.priority, "Vàng thuộc nhóm Ưu tiên");
  const kc = prio.computeOpenerRank(tiers, 12_000_000);
  assert.ok(kc.tierName === "Kim Cương" && kc.priority && kc.tierIndex === 3);
  assert.ok(!prio.computeOpenerRank(tiers, 100_000).priority, "Đồng không phải Ưu tiên");
  assert.strictEqual(prio.computeOpenerRank([], 999_999_999).enabled, false, "không cấu hình bậc = rank tắt");
  assert.strictEqual(prio.buildRankFieldValue(prio.computeOpenerRank([], 0)), null, "rank tắt -> không hiện field");
  assert.strictEqual(prio.buildRankFieldValue(kc), "**Kim Cương** ⭐ Ưu tiên");
  assert.strictEqual(prio.buildRankFieldValue(prio.computeOpenerRank(tiers, 0)), "**Đồng**");
  console.log("PASS ticket-priority: parser bộ bậc khớp web + tính rank/nhãn Ưu tiên đúng");

  // --- Sắp xếp thuần: rank cao trước, cùng rank mở trước trước ---
  const sorted = prio.sortTicketsByPriority([
    { channelId: "dong-sau", rankIndex: 0, createdAt: new Date(3000), number: 3 },
    { channelId: "kc", rankIndex: 3, createdAt: new Date(9000), number: 9 },
    { channelId: "bac-tre", rankIndex: 1, createdAt: new Date(5000), number: 5 },
    { channelId: "bac-som", rankIndex: 1, createdAt: new Date(1000), number: 2 },
    { channelId: "vang", rankIndex: 2, createdAt: new Date(8000), number: 8 },
  ]);
  assert.deepStrictEqual(
    sorted.map((r) => r.channelId),
    ["kc", "vang", "bac-som", "bac-tre", "dong-sau"],
  );
  console.log("PASS ticket-priority: sắp xếp rank cao trước, cùng rank theo giờ mở");

  // --- Tích hợp (DB giả + guild giả): mở 4 ticket rank khác nhau ->
  // thứ tự kênh đúng; chạy lại không gọi API; đóng ticket đầu ->
  // hàng đợi sắp lại đúng ---
  interface TRow2 {
    id: string; guildId: string; channelId: string | null; openerId: string;
    category: string; number: number; status: string; createdAt: Date;
  }
  const tRows: TRow2[] = [
    { id: "p1", guildId: G, channelId: "c-dong", openerId: "u-dong", category: "hotro", number: 1, status: "OPEN", createdAt: new Date(10_000) },
    { id: "p2", guildId: G, channelId: "c-kc", openerId: "u-kc", category: "hotro", number: 2, status: "OPEN", createdAt: new Date(10_500) },
    { id: "p3", guildId: G, channelId: "c-vang", openerId: "u-vang", category: "hotro", number: 3, status: "OPEN", createdAt: new Date(9_000) },
    { id: "p4", guildId: G, channelId: "c-bac", openerId: "u-bac", category: "hotro", number: 4, status: "OPEN", createdAt: new Date(8_000) },
  ];
  const fakeOrders = [
    { userId: "u-dong", status: "PAID", totalVnd: 100_000n },
    { userId: "u-bac", status: "DELIVERED", totalVnd: 700_000n },
    { userId: "u-vang", status: "COMPLETED", totalVnd: 3_000_000n },
    { userId: "u-kc", status: "PAID", totalVnd: 15_000_000n },
    { userId: "u-kc", status: "AWAITING_PAYMENT", totalVnd: 99_000_000n }, // chưa chốt -> KHÔNG tính
    { userId: "u-kc", status: "CANCELED", totalVnd: 99_000_000n }, // đã huỷ -> KHÔNG tính
  ];
  const prioDb = {
    discordTicket: {
      findMany: async ({ where, select }: { where: Record<string, unknown>; select?: Record<string, boolean> }) =>
        tRows
          .filter(
            (r) =>
              r.guildId === where.guildId &&
              r.status === where.status &&
              (where.channelId === undefined || r.channelId !== null),
          )
          .map((r) => (select ? { channelId: r.channelId } : r)),
    },
    order: {
      groupBy: async ({ where }: { where: { userId: { in: string[] }; status: { in: string[] } } }) => {
        const sums = new Map<string, bigint>();
        for (const o of fakeOrders) {
          if (!where.userId.in.includes(o.userId) || !where.status.in.includes(o.status)) continue;
          sums.set(o.userId, (sums.get(o.userId) ?? 0n) + o.totalVnd);
        }
        return [...sums.entries()].map(([userId, total]) => ({ userId, _sum: { totalVnd: total } }));
      },
      aggregate: async ({ where }: { where: { userId: string; status: { in: string[] } } }) => {
        let total = 0n;
        for (const o of fakeOrders) {
          if (o.userId === where.userId && where.status.in.includes(o.status)) total += o.totalVnd;
        }
        return { _sum: { totalVnd: total } };
      },
    },
  };
  const prioDbCast = prioDb as unknown as Parameters<typeof ticket.listOpenTicketsByPriority>[0];
  const loadTiers = async () => TIERS_JSON;
  // Nguồn chi tiêu GIẢ theo đúng hợp đồng mới: tổng từ PremiumOrder
  // của DB web (ở đây giả lập bằng fakeOrders), chỉ tính trạng thái
  // thuộc RANK_SPEND_STATUSES (khớp DISCORD_SPEND_STATUSES của web).
  const fakeSpend: Map<string, number> = (() => {
    const sums = new Map<string, number>();
    for (const o of fakeOrders) {
      if (!(prio.RANK_SPEND_STATUSES as readonly string[]).includes(o.status)) continue;
      sums.set(o.userId, (sums.get(o.userId) ?? 0) + Number(o.totalVnd));
    }
    return sums;
  })();
  const loadSpend = async (ids: string[]) =>
    new Map(ids.filter((id) => fakeSpend.has(id)).map((id) => [id, fakeSpend.get(id)!]));

  const rankOfKc = await ticket.getOpenerRankInfo("u-kc", loadTiers, loadSpend);
  assert.ok(rankOfKc.tierName === "Kim Cương" && rankOfKc.spendVnd === 15_000_000, "chỉ tính đơn đã chốt");
  const rankFailOpen = await ticket.getOpenerRankInfo(
    "u-kc",
    loadTiers,
    async () => { throw new Error("DB web sập"); },
  );
  assert.strictEqual(rankFailOpen.tierIndex, -1, "lỗi tra rank -> bậc thường, không ném lỗi (fail-open)");
  console.log("PASS ticket-priority: tra rank từ nguồn chi tiêu web (giả) đúng + fail-open khi lỗi đọc");

  const CAT = cfg!.parentCategoryId;
  const positions = new Map<string, number>([
    ["c-dong", 10],
    ["c-kc", 11],
    ["c-vang", 12],
    ["c-bac", 13],
  ]);
  const setPositionsCalls: Array<Array<{ channel: string; position: number }>> = [];
  const fakeGuild = {
    channels: {
      fetch: async (id: string) =>
        id === CAT
          ? {
              children: {
                cache: new Map(
                  [...positions.entries()].map(([cid, pos]) => [cid, { id: cid, position: pos }]),
                ),
              },
            }
          : null,
      setPositions: async (arr: Array<{ channel: string; position: number }>) => {
        setPositionsCalls.push(arr);
        for (const p of arr) positions.set(p.channel, p.position);
      },
    },
  };
  const fakeGuildCast = fakeGuild as unknown as Parameters<typeof ticket.reorderTicketChannelsOnce>[1];

  const changed1 = await ticket.reorderTicketChannelsOnce(prioDbCast, fakeGuildCast, cfg!, loadTiers, loadSpend);
  assert.strictEqual(changed1, true, "thứ tự sai -> phải sắp lại");
  assert.strictEqual(setPositionsCalls.length, 1, "đúng 1 lượt gọi API gộp");
  assert.deepStrictEqual(
    setPositionsCalls[0].map((p) => p.channel),
    ["c-kc", "c-vang", "c-bac", "c-dong"],
    "Kim Cương -> Vàng -> Bạc -> Đồng",
  );
  assert.deepStrictEqual(setPositionsCalls[0].map((p) => p.position), [10, 11, 12, 13], "giữ dải vị trí của category");

  const changed2 = await ticket.reorderTicketChannelsOnce(prioDbCast, fakeGuildCast, cfg!, loadTiers, loadSpend);
  assert.strictEqual(changed2, false, "thứ tự đã đúng -> không gọi API nữa");
  assert.strictEqual(setPositionsCalls.length, 1);

  // Đóng ticket đầu hàng (Kim Cương) -> kênh đã đóng xuống sau hàng mở.
  tRows.find((r) => r.id === "p2")!.status = "CLOSED";
  const changed3 = await ticket.reorderTicketChannelsOnce(prioDbCast, fakeGuildCast, cfg!, loadTiers, loadSpend);
  assert.strictEqual(changed3, true);
  assert.deepStrictEqual(
    setPositionsCalls[1].map((p) => p.channel),
    ["c-vang", "c-bac", "c-dong", "c-kc"],
    "đóng ticket đầu -> hàng mở sắp lại, kênh đã đóng nằm cuối",
  );
  console.log("PASS ticket-priority (tích hợp giả): thứ tự kênh đúng theo rank, đóng ticket sắp lại đúng, không gọi API thừa");

  console.log("ALL TICKET TESTS PASS");
}

void main();

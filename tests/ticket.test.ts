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

  console.log("ALL TICKET TESTS PASS");
}

void main();

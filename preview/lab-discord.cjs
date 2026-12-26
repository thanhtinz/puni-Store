// Isolated adapter. It constructs commands and responses without a gateway or network client.
const { SlashCommandBuilder, MessageFlags } = require("discord.js");
const definitions = [
  ["lienket", "link", "Xác nhận mã liên kết thử trên Puni", "ma"],
  ["doncuatoi", "orders", "Xem các đơn thử gần nhất của bạn"],
  ["kiemtradon", "order", "Tra cứu đơn thử của bạn", "don"],
  ["tonkhopuni", "stock", "Kiểm tra khả năng đặt một biến thể thử", "sku"],
  ["sanphampuni", "product", "Tra thông tin một biến thể thử", "sku"],
  ["chogiao", "staff", "Số đơn thử đang chờ giao"],
  ["giaodon", "deliver", "Giao đơn thử đã xác nhận thanh toán", "don"],
];
const commands = definitions.map(([name, action, description, arg]) => {
  const cmd = new SlashCommandBuilder()
    .setName(name)
    .setDescription(description);
  if (arg)
    cmd.addStringOption((o) =>
      o
        .setName(arg)
        .setDescription("Mã trên Puni Store")
        .setMaxLength(80)
        .setRequired(true),
    );
  if (["staff", "deliver"].includes(action))
    cmd.setDefaultMemberPermissions(0n);
  return cmd.toJSON();
});
function dispatch(store, interaction, scope) {
  const row = definitions.find(([name]) => name === interaction.commandName);
  if (!row) return null;
  const [, command, , arg] = row;
  const role = scope?.role;
  const trusted =
    typeof role === "string" &&
    /^\d{15,20}$/.test(role) &&
    role !== scope.guild &&
    interaction.guildId === scope.guild &&
    /^\d{15,20}$/.test(scope.guild) &&
    interaction.member?.roles?.cache?.has(role) === true;
  const reply = store.discord({
    user: interaction.user?.id,
    command,
    arg: arg ? interaction.options.getString(arg, true) : "",
    guild: trusted ? "fixture-guild" : "",
    roles: trusted ? ["fixture-fulfillment"] : [],
  });
  return {
    ...reply,
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  };
}
module.exports = { commands, dispatch };
if (require.main === module) {
  const assert = require("node:assert/strict"),
    store = require("./lab-core.cjs").createLab();
  try {
    const owner = { id: "sample", role: "customer" };
    const scope = { guild: "100000000000000000", role: "200000000000000000" };
    const user = { id: "300000000000000000" };
    const call = (commandName, arg = "", patch = {}) => {
      const res = dispatch(
        store,
        {
          user,
          commandName,
          guildId: scope.guild,
          member: { roles: { cache: new Set([scope.role]) } },
          options: { getString: () => arg },
          ...patch,
        },
        scope,
      );
      assert.equal(res.flags, MessageFlags.Ephemeral);
      assert.deepEqual(res.allowedMentions.parse, []);
      return res.content;
    };
    const { code } = store.handle(owner, "issueLink");
    assert.match(call("lienket", code), /xác nhận/);
    store.handle(owner, "confirmLink", { discord: user.id });
    assert.match(call("tonkhopuni", "svc-1"), /Server Boost/);
    assert.match(call("chogiao"), /Chờ giao/);
    assert.match(call("chogiao", "", { guildId: "other" }), /Không/);
    assert.match(call("chogiao", "", { member: null }), /Không/);
    assert.equal(commands.length, 7);
    assert.equal(commands[6].default_member_permissions, "0");
    console.log(
      "PASS 7 Discord command definitions, linked account, private response, guild and role checks",
    );
  } finally {
    store.close();
  }
}

// Server only. The caller supplies a trusted fulfillment reader and a Discord.js
// bot. Never accept links, channel IDs or a bot client from a shopper.
const { createHash } = require("node:crypto");
function discordId(value) {
  return (
    typeof value === "string" &&
    /^[1-9]\d{16,19}$/.test(value) &&
    BigInt(value) < 1n << 64n
  );
}
function privateText(value) {
  // Plain, non-clickable user content in the card. No Markdown, mentions or links.
  return value
    .replace(/[\\*_~\x60|<>[\]()#]/g, "")
    .replace(/@/g, "＠")
    .replace(/\./g, "．")
    .replace(/:/g, "：")
    .replace(/[\p{C}]/gu, " ")
    .trim();
}
function discordGiftSender(client, loadGifts) {
  return async function send(job, permitted) {
    const { ref, discord, recipient, note, lines } = job;
    let sending = false;
    try {
      if (!discordId(discord) || (await permitted()) !== true) return "blocked";
      const gifts = await loadGifts(ref);
      if (
        !Array.isArray(gifts) ||
        !gifts.length ||
        gifts.length !== lines.length ||
        gifts.some(
          (g, i) =>
            g.sku !== lines[i] ||
            typeof g.url !== "string" ||
            !/^https:\/\/(?:discord\.gift\/|discord\.com\/gifts\/)[a-zA-Z0-9_-]{1,128}$/.test(
              g.url,
            ),
        ) ||
        new Set(gifts.map((g) => g.url.split("/").pop())).size !== gifts.length
      )
        return "review";
      const content = gifts.map((g) => g.url).join("\n");
      if (content.length > 2000) return "review";
      const user = await client.users.fetch(discord);
      if (
        user?.id !== discord ||
        user.bot !== false ||
        user.system ||
        (await permitted()) !== true
      )
        return "blocked";
      const channel = await user.createDM();
      if (
        !channel?.id ||
        channel.isDMBased() !== true ||
        channel.recipientId !== discord ||
        (await permitted()) !== true
      )
        return "blocked";
      const payload = {
        allowedMentions: { parse: [], repliedUser: false },
        nonce: createHash("sha256")
          .update("puni-gift:" + ref)
          .digest("hex")
          .slice(0, 24),
        enforceNonce: true,
        content,
        embeds: [
          {
            color: { rose: 0xe25582, ocean: 0x168299 }[job.style] || 0x7041f6,
            title: "🎁 Puni Store · " + (privateText(recipient) || "Quà tặng"),
            description: privateText(note) || "Một chút bất ngờ dành cho bạn!",
          },
        ],
      };
      sending = true;
      const message = await channel.send(payload);
      return message?.id && message.channelId === channel.id
        ? "sent"
        : "unknown";
    } catch (error) {
      if (error?.code === 50007 || error?.code === 10013) return "blocked";
      // If Discord might already have accepted the message, never resend blindly.
      return sending ? "unknown" : "review";
    }
  };
}
// Test transport for the disposable SQLite lab. No network or credentials.
function simulateGiftDM(job, permitted) {
  return discordGiftSender(
    {
      users: {
        fetch: async (id) => ({
          id,
          bot: false,
          createDM: async () => ({
            id: "mock-private",
            recipientId: id,
            isDMBased: () => true,
            send: async () => ({ id: "mock", channelId: "mock-private" }),
          }),
        }),
      },
    },
    () =>
      job.lines.map((sku, i) => ({
        sku,
        url: "https://discord.gift/MOCK_ONLY_" + i,
      })),
  )(job, permitted);
}
module.exports = { discordId, discordGiftSender, simulateGiftDM };

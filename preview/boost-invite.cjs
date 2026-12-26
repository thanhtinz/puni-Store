// Shared by the local server and the static browser preview. Never follow a pasted URL.
function parseInvite(value) {
  if (typeof value !== "string" || value.length > 512) return null;
  const match =
    /^(?:https:\/\/)?(?:discord\.gg\/|(?:www\.)?discord\.com\/invite\/)([a-z0-9_-]{1,64})\/?(?:[?#][^\s\\]*)?$/i.exec(
      value.trim(),
    );
  return match?.[1] || null;
}
function validBoostQuantity(n) {
  return Number.isSafeInteger(n) && n >= 2 && n <= 200 && n % 2 === 0;
}
async function readInvite(link, get = fetch) {
  const code = parseInvite(link);
  if (!code) throw Error("format");
  let response;
  try {
    response = await get(
      "https://discord.com/api/v10/invites/" +
        encodeURIComponent(code) +
        "?with_counts=true",
      {
        method: "GET",
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        signal: AbortSignal.timeout(7500),
      },
    );
  } catch {
    throw Error("offline");
  }
  if (!response.ok)
    throw Error(
      response.status === 404
        ? "expired"
        : response.status === 429
          ? "limited"
          : "offline",
    );
  let info;
  try {
    info = await response.json();
  } catch {
    throw Error("offline");
  }
  const g = info?.guild;
  if (
    info?.type !== 0 ||
    info.code !== code ||
    typeof g?.id !== "string" ||
    !/^\d{15,20}$/.test(g.id) ||
    typeof g.name !== "string" ||
    !g.name.trim()
  )
    throw Error("invalid");
  const expires =
    info.expires_at === null ? Infinity : Date.parse(info.expires_at);
  if (!(expires > Date.now())) throw Error("expired");
  return {
    guildId: g.id,
    name: g.name.slice(0, 100),
    members:
      Number.isSafeInteger(info.approximate_member_count) &&
      info.approximate_member_count >= 0
        ? info.approximate_member_count
        : null,
    icon:
      typeof g.icon === "string" && /^(?:a_)?[0-9a-f]{32}$/i.test(g.icon)
        ? "https://cdn.discordapp.com/icons/" +
          g.id +
          "/" +
          g.icon +
          ".png?size=96"
        : null,
    until: Math.min(Date.now() + 300000, expires),
  };
}
/*NODE_ONLY*/
module.exports = { readInvite, parseInvite, validBoostQuantity };

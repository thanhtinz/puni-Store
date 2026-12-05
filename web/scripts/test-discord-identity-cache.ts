import "./test-bootstrap";
/* Test TTL cache danh tính Discord (lib/puni-discord-user) —
 * Tín báo 2026-11-30: đổi khung avatar (deco) trên Discord rồi
 * mà Mini App /user vẫn hiện khung cũ. Gốc: cache danh tính
 * trong bộ nhớ tiến trình từng để TTL 10 phút.
 *
 * Kỳ vọng sau sửa:
 *  - Cache DANH TÍNH (avatar/banner/deco/role của khách): 60
 *    GIÂY — trong 60s dùng cache (không gọi lại Discord), quá
 *    60s gọi lại Discord và thấy deco MỚI.
 *  - Cache MAP ROLE guild (/guilds/{id}/roles): giữ 10 PHÚT —
 *    sau 61s vẫn chưa gọi lại endpoint roles; quá 10 phút mới
 *    gọi lại.
 *
 * Cách kiểm: stub global fetch (chặn mọi URL Discord API, trả
 * user/member/roles giả, deco asset đổi được giữa chừng) + thay
 * Date.now bằng đồng hồ giả tăng tay. Token bot chỉ đọc từ
 * Setting web (getSettings) để lib chịu chạy; thiếu token ->
 * SKIP (exit 2).
 *
 * Chạy: npx tsx scripts/test-discord-identity-cache.ts
 * Cần env: DATABASE_URL (DB web — settings).
 */
import { getSettings } from "../src/lib/settings";
import { clearPuniDiscordIdentityCache, getPuniDiscordIdentity } from "../src/lib/puni-discord-user";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const UID = "990000000000000777";
const ROLE_ID = "990000000000000888";
const ASSET_V1 = "a_11111111111111111111111111111111";
const ASSET_V2 = "a_22222222222222222222222222222222";

async function main() {
  const s = await getSettings().catch(() => null);
  if (!(s?.discord_bot_token || "").trim()) {
    console.log("SKIP: Setting web chưa có discord_bot_token — lib không gọi Discord được.");
    process.exit(2);
  }

  let decoAsset: string | null = ASSET_V1;
  let userCalls = 0, rolesCalls = 0;
  const realFetch = globalThis.fetch;
  const realNow = Date.now;
  let fakeNow = 1_700_000_000_000;
  Date.now = () => fakeNow;
  globalThis.fetch = (async (input: any) => {
    const url = String(typeof input === "string" ? input : input?.url || "");
    const json = (payload: unknown, ok = true, status = 200) => ({ ok, status, json: async () => payload });
    if (url.includes(`/users/${UID}`)) {
      userCalls++;
      return json({
        id: UID, username: "cachetester", global_name: "Cache Tester",
        avatar: null, banner: null,
        avatar_decoration_data: decoAsset ? { asset: decoAsset, sku_id: "1" } : null,
      });
    }
    if (url.includes(`/members/${UID}`)) {
      return json({ roles: [ROLE_ID] });
    }
    if (url.includes("/roles")) {
      rolesCalls++;
      return json([{ id: ROLE_ID, name: "Role Kiểm Tra", color: 0, position: 1, icon: null, unicode_emoji: null }]);
    }
    return json({ message: "not found" }, false, 404);
  }) as typeof fetch;

  try {
    clearPuniDiscordIdentityCache();

    // Lần 1: gọi Discord thật (qua stub), thấy deco V1.
    const r1 = await getPuniDiscordIdentity(UID);
    check("lần 1: deco = V1 từ Discord", r1.avatarDecorationUrl === `https://cdn.discordapp.com/avatar-decoration-presets/${ASSET_V1}.png`, r1.avatarDecorationUrl);
    check("lần 1: /users gọi đúng 1 lần", userCalls === 1, userCalls);
    check("lần 1: /roles gọi đúng 1 lần", rolesCalls === 1, rolesCalls);

    // Đổi deco phía Discord; trong 60s vẫn phải phục vụ cache V1.
    decoAsset = ASSET_V2;
    const r2 = await getPuniDiscordIdentity(UID);
    check("trong 60s: vẫn deco V1 (cache)", r2.avatarDecorationUrl === r1.avatarDecorationUrl, r2.avatarDecorationUrl);
    check("trong 60s: không gọi lại /users", userCalls === 1, userCalls);

    fakeNow += 59_000;
    const r3 = await getPuniDiscordIdentity(UID);
    check("ở giây 59: vẫn cache V1", r3.avatarDecorationUrl === r1.avatarDecorationUrl && userCalls === 1, { url: r3.avatarDecorationUrl, userCalls });

    // Quá 60s: gọi lại Discord -> thấy deco MỚI V2; map role
    // guild (TTL 10 phút) vẫn cache, chưa gọi lại /roles.
    fakeNow += 2_000;
    const r4 = await getPuniDiscordIdentity(UID);
    check("sau 61s: deco = V2 (đã nạp lại)", r4.avatarDecorationUrl === `https://cdn.discordapp.com/avatar-decoration-presets/${ASSET_V2}.png`, r4.avatarDecorationUrl);
    check("sau 61s: /users gọi lần 2", userCalls === 2, userCalls);
    check("sau 61s: /roles vẫn cache (TTL 10 phút)", rolesCalls === 1, rolesCalls);
    check("sau 61s: role của khách vẫn đủ từ cache guild", r4.guildRoles.length === 1 && r4.guildRoles[0].id === ROLE_ID, r4.guildRoles);

    // Quá 10 phút: /roles được nạp lại.
    fakeNow += 10 * 60_000;
    await getPuniDiscordIdentity(UID);
    check("sau 10 phút: /roles gọi lần 2", rolesCalls === 2, rolesCalls);
  } finally {
    globalThis.fetch = realFetch;
    Date.now = realNow;
    clearPuniDiscordIdentityCache();
  }

  console.log(`\n${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });

/**
 * GẮN ROLE ID CHO BẬC RANK (Tín lệnh 2026-11-30: "Rank phải lấy
 * đúng icon của role"): bộ bậc seed (Đồng/Bạc/Vàng/Kim Cương) đang
 * để roleId trống nên hồ sơ /user không có icon role thật để hiện.
 * Script này tra roles của guild Puni Store qua Discord API, bậc
 * nào có role TRÙNG TÊN thì gắn roleId của role đó vào tier.
 *
 * Khớp tên: không phân biệt hoa thường, gọn khoảng trắng; kèm
 * bảng dịch tên bậc kim loại VN <-> EN thông dụng (Đồng=Bronze,
 * Bạc=Silver, Vàng=Gold, Kim Cương=Diamond, Bạch Kim=Platinum) vì
 * bậc đặt tên tiếng Việt còn role trong guild đặt tiếng Anh.
 *
 * AN TOÀN:
 *  - Chỉ ĐIỀN roleId đang TRỐNG; bậc đã có roleId thì giữ nguyên,
 *    không bao giờ ghi đè lựa chọn của admin.
 *  - Giữ nguyên tên + mốc của mọi bậc; ghi qua đúng setSetting
 *    như trang Rank dùng.
 *  - Bậc không tìm thấy role trùng tên -> giữ trống + in ra để
 *    Tín biết mà tạo/gắn tay ở trang Rank.
 *
 * Chạy trên VPS: cd /opt/smmv2 && npx tsx scripts/link-rank-role-ids.ts
 */
import { getSettings, setSetting } from "../src/lib/settings";
import { parseDiscordRankTiers } from "../src/lib/discord-rank";
import { PUNI_GUILD_ID } from "../src/lib/puni-discord-user";

const NAME_ALIASES: Record<string, string[]> = {
  "đồng": ["bronze"],
  "bạc": ["silver"],
  "vàng": ["gold"],
  "kim cương": ["diamond"],
  "bạch kim": ["platinum"],
  "bronze": ["đồng"],
  "silver": ["bạc"],
  "gold": ["vàng"],
  "diamond": ["kim cương"],
  "platinum": ["bạch kim"],
};

function norm(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

async function main() {
  const s = await getSettings();
  const tiers = parseDiscordRankTiers(s.discord_rank_tiers);
  if (!tiers.length) {
    console.log("SKIP: discord_rank_tiers đang trống — không có bậc nào để gắn.");
    return;
  }
  const token = (s.discord_bot_token || "").trim();
  if (!token) {
    console.error("FAIL: thiếu discord_bot_token trong Setting — không tra được roles của guild.");
    process.exit(1);
  }
  const guildId = (s.discord_guild_id || "").trim() || PUNI_GUILD_ID;
  const res = await fetch(`https://discord.com/api/v10/guilds/${guildId}/roles`, {
    headers: { Authorization: `Bot ${token}` },
  });
  if (!res.ok) {
    console.error("FAIL: Discord API trả", res.status, "khi lấy roles của guild", guildId);
    process.exit(1);
  }
  const roles: any[] = await res.json();
  const roleByName = new Map<string, { id: string; name: string }>();
  for (const r of roles) {
    const n = norm(String(r?.name || ""));
    if (n && !roleByName.has(n)) roleByName.set(n, { id: String(r.id), name: String(r.name) });
  }

  let changed = 0;
  const linked: string[] = [];
  const missing: string[] = [];
  const updated = tiers.map((t) => {
    if (t.roleId) {
      linked.push(`${t.name} -> role ${t.roleId} (đã có sẵn, giữ nguyên)`);
      return t;
    }
    const candidates = [norm(t.name), ...(NAME_ALIASES[norm(t.name)] || [])];
    const hit = candidates.map((c) => roleByName.get(c)).find(Boolean);
    if (hit) {
      changed++;
      linked.push(`${t.name} -> role "${hit.name}" (${hit.id})`);
      return { ...t, roleId: hit.id };
    }
    missing.push(t.name);
    return t;
  });

  console.log("GẮN KẾT:");
  for (const line of linked) console.log("  ", line);
  if (missing.length) console.log("CHƯA CÓ ROLE TRÙNG TÊN (giữ trống):", missing.join(", "));

  if (!changed) {
    console.log("OK: không có gì thay đổi — không ghi Setting.");
    return;
  }
  await setSetting("discord_rank_tiers", JSON.stringify(updated));
  const after = parseDiscordRankTiers((await getSettings()).discord_rank_tiers);
  console.log("ĐÃ GHI discord_rank_tiers:", JSON.stringify(after));
  const ok = after.length === updated.length && updated.every((t, i) => after[i].roleId === t.roleId && after[i].name === t.name && after[i].minSpendVnd === t.minSpendVnd);
  if (!ok) {
    console.error("FAIL: đọc lại sau ghi không khớp.");
    process.exit(1);
  }
  console.log(`OK: đã gắn roleId cho ${changed} bậc rank.`);
}

main().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});

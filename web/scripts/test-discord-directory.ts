import "./test-bootstrap";
/* Test thư mục kênh/role Discord (dropdown thay ô nhập ID — lệnh
 * Tín 2026-11-29):
 *  1. shapeGuildChannels: chỉ giữ text + announcement + category,
 *     loại voice/forum; sắp xếp theo position; nhóm đúng category
 *     cha; kênh có parent lạ (không tồn tại) rơi về nhóm không cha.
 *  2. shapeGuildRoles: bỏ @everyone + role managed (bot/integration),
 *     sắp xếp position giảm dần, màu 0 → null, màu có → #rrggbb.
 *  3. fetchGuildDirectory với fetch stub: thành công → ok:true và
 *     dữ liệu đã shape; cache 60s (2 lần gọi = 1 vòng REST); token
 *     sai (401) → ok:false kèm error, KHÔNG ném; thiếu token →
 *     ok:false ngay, không gọi REST.
 * Chạy: npx tsx scripts/test-discord-directory.ts (không cần DB). */
import {
  shapeGuildChannels, shapeGuildRoles, fetchGuildDirectory, clearDirectoryCache,
} from "../src/lib/discord-directory";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra !== undefined ? JSON.stringify(extra) : ""); }
}

const GUILD = "1505404647924564091";

/* ── 1. Channels ─────────────────────────────────────────────── */
const rawChannels = [
  { id: "c2", name: "ticket", type: 0, position: 5, parent_id: "cat1" },
  { id: "cat2", name: "THÔNG BÁO", type: 4, position: 2 },
  { id: "v1", name: "Voice họp", type: 2, position: 0 },
  { id: "c1", name: "general", type: 0, position: 1, parent_id: null },
  { id: "cat1", name: "HỖ TRỢ", type: 4, position: 1 },
  { id: "c3", name: "thong-bao", type: 5, position: 0, parent_id: "cat2" },
  { id: "f1", name: "Forum hỏi đáp", type: 15, position: 3, parent_id: "cat1" },
  { id: "c4", name: "mua-ban", type: 0, position: 2, parent_id: "cat1" },
  { id: "c5", name: "kenh-la", type: 0, position: 9, parent_id: "cat-khong-ton-tai" },
];
const shaped = shapeGuildChannels(rawChannels);
check("categories: chỉ 2 category, sort theo position", shaped.categories.map((c) => c.id).join(",") === "cat1,cat2", shaped.categories);
check("nhóm đầu = không cha (general + kênh parent lạ)", shaped.groups[0].categoryId === null && shaped.groups[0].channels.map((c) => c.id).join(",") === "c1,c5", shaped.groups[0]);
check("nhóm HỖ TRỢ: ticket + mua-ban theo position, không có forum", shaped.groups[1].categoryId === "cat1" && shaped.groups[1].channels.map((c) => c.id).join(",") === "c4,c2", shaped.groups[1]);
check("nhóm THÔNG BÁO: kênh announcement được giữ", shaped.groups[2].categoryId === "cat2" && shaped.groups[2].channels[0].id === "c3", shaped.groups[2]);
check("voice bị loại hoàn toàn", !JSON.stringify(shaped).includes("v1"));

/* ── 2. Roles ────────────────────────────────────────────────── */
const rawRoles = [
  { id: GUILD, name: "@everyone", position: 0, color: 0, managed: false },
  { id: "r-bot", name: "Puni Ticket", position: 9, color: 0, managed: true },
  { id: "r-mod", name: "Quản lý", position: 5, color: 0x3866cc, managed: false },
  { id: "r-admin", name: "Admin", position: 8, color: 0, managed: false },
  { id: "r-member", name: "Thành viên", position: 1, color: 0x1d9d5f, managed: false },
];
const roles = shapeGuildRoles(rawRoles, GUILD);
check("roles: bỏ @everyone + managed, còn 3", roles.length === 3, roles);
check("roles: sort position giảm dần", roles.map((r) => r.id).join(",") === "r-admin,r-mod,r-member", roles);
check("roles: màu 0x3866cc → #3866cc", roles.find((r) => r.id === "r-mod")?.color === "#3866cc");
check("roles: màu 0 → null", roles.find((r) => r.id === "r-admin")?.color === null);

/* ── 3. Fetch + cache + lỗi ──────────────────────────────────── */
const realFetch = globalThis.fetch;
let fetchCalls = 0;
let failMode = false;
(globalThis as any).fetch = async (url: string) => {
  fetchCalls++;
  if (failMode) {
    return { ok: false, status: 401, json: async () => ({ message: "401: Unauthorized", code: 0 }) };
  }
  const data = String(url).includes("/roles") ? rawRoles : rawChannels;
  return { ok: true, status: 200, json: async () => data };
};

async function main() {
  clearDirectoryCache();
  fetchCalls = 0;
  const d1 = await fetchGuildDirectory("token-ok", GUILD, "test-a");
  check("fetch OK: ok:true", d1.ok === true, d1);
  check("fetch OK: 2 REST calls (channels + roles)", fetchCalls === 2, fetchCalls);
  check("fetch OK: dữ liệu đã shape (3 roles, 3 groups)", d1.roles.length === 3 && d1.groups.length === 3);
  const d2 = await fetchGuildDirectory("token-ok", GUILD, "test-a");
  check("cache: gọi lần 2 không bắn REST thêm", fetchCalls === 2 && d2.ok, fetchCalls);

  failMode = true;
  const d3 = await fetchGuildDirectory("token-sai", GUILD, "test-b");
  check("token sai: ok:false, không ném", d3.ok === false && !!d3.error, d3);
  check("token sai: groups/roles rỗng (UI giữ giá trị đã lưu)", d3.groups.length === 0 && d3.roles.length === 0);
  failMode = false;

  const before = fetchCalls;
  const d4 = await fetchGuildDirectory("", GUILD, "test-c");
  check("thiếu token: ok:false ngay, 0 REST call", d4.ok === false && fetchCalls === before, d4);

  (globalThis as any).fetch = realFetch;
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}
void main();

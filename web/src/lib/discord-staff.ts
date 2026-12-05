import { getSettings } from "./settings";
import { dashAudit, DASH_SUPER_ADMIN_ID, type DashSession } from "./discord-dash";
import { PUNI_GUILD_ID, discordAvatarUrl } from "./puni-discord-user";

/**
 * QUẢN LÝ NHÂN SỰ trên web quản lý (store.puni.bot/staff — Tín lệnh
 * 2026-11-30 18:52): thêm ADMIN / thêm NHÂN VIÊN = CẤP ROLE thật
 * trong server Discord, gỡ = THU ROLE. Hai nhóm bám đúng 2 role mà
 * app nhân viên dùng để mở quyền:
 *   - Nhóm Admin    -> role Quản lý  1505406211636592780
 *   - Nhóm Nhân viên -> role Nhân viên 1505406310311657624
 *
 * Đường ghi: Discord REST bằng token bot trong Setting web
 * (discord_bot_token — getSettings đã giải mã), cùng token web vẫn
 * dùng để đọc danh tính/role (lib/puni-discord-user). Cấp/thu role
 * là thao tác PUT/DELETE một phát lên API của chính chủ shop với
 * bot của shop — không cần hàng đợi qua bot:
 *   PUT    /guilds/{g}/members/{u}/roles/{r}   (cấp)
 *   DELETE /guilds/{g}/members/{u}/roles/{r}   (thu)
 *   GET    /guilds/{g}/members?limit=1000      (danh sách, phân trang)
 * Token KHÔNG bao giờ ra log / response / audit.
 *
 * Bảo mật nhiều lớp:
 *  1) Trang + action đều requireDashSession (chỉ super-admin) và
 *     kiểm lại isSuper ở server action.
 *  2) Mọi lỗi Discord đều dịch thành thông báo rõ ràng (ID không
 *     tồn tại / chưa vào server / bot thấp role hơn role cần cấp…)
 *     thay vì nuốt lỗi.
 *  3) Thu role fail-closed: không gỡ super-admin cố định khỏi nhóm
 *     Admin, không tự gỡ chính mình khỏi nhóm Admin, không gỡ chủ
 *     server — chặn ở lib trước khi gọi Discord.
 *  4) Mọi thao tác (thành công VÀ thất bại) ghi AuditLog qua
 *     dashAudit: ai thêm/gỡ ai, nhóm nào, kết quả.
 */

export const STAFF_ROLE_ADMIN_ID = "1505406211636592780"; // role Quản lý
export const STAFF_ROLE_STAFF_ID = "1505406310311657624"; // role Nhân viên

export type StaffGroupKey = "admin" | "staff";

export interface StaffGroupDef {
  key: StaffGroupKey;
  /** Nhãn nhóm trên trang nhân sự. */
  label: string;
  /** Tên role Discord tương ứng. */
  roleName: string;
  roleId: string;
}

export const STAFF_GROUPS: Record<StaffGroupKey, StaffGroupDef> = {
  admin: { key: "admin", label: "Admin", roleName: "Quản lý", roleId: STAFF_ROLE_ADMIN_ID },
  staff: { key: "staff", label: "Nhân viên", roleName: "Nhân viên", roleId: STAFF_ROLE_STAFF_ID },
};

export function staffGroupOf(key: string | null | undefined): StaffGroupDef | null {
  if (key === "admin" || key === "staff") return STAFF_GROUPS[key];
  return null;
}

/** Một người trong danh sách nhân sự (đã chuẩn hoá từ member object
 *  của Discord): tên hiển thị ưu tiên biệt danh trong server ->
 *  global_name -> username; avatar ưu tiên avatar trong server. */
export interface StaffPerson {
  id: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  /** Mọi role ID người này đang giữ trong guild. */
  roleIds: string[];
}

/* ---------- Hàm thuần (test trực tiếp, không chạm mạng/DB) ---------- */

/** Chuẩn hoá ID Discord nhập tay: bỏ mọi ký tự không phải số (dán
 *  cả mention <@...> vẫn ra ID). Rỗng/không phải số -> "". */
export function normalizeDiscordId(raw: string | null | undefined): string {
  return String(raw || "").replace(/\D/g, "");
}

export function isDiscordId(v: string): boolean {
  return /^\d{5,25}$/.test(v);
}

/** Avatar của member trong guild: có avatar riêng của server thì
 *  dùng (CDN guilds/{g}/users/{u}/avatars), không thì avatar tài
 *  khoản, không nữa thì avatar mặc định theo ID. */
export function memberAvatarUrl(
  guildId: string,
  userId: string,
  guildAvatarHash: string | null | undefined,
  userAvatarHash: string | null | undefined,
): string {
  if (guildAvatarHash) {
    const ext = guildAvatarHash.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/guilds/${guildId}/users/${userId}/avatars/${guildAvatarHash}.${ext}?size=128`;
  }
  return discordAvatarUrl(userId, userAvatarHash);
}

/** Chuẩn hoá 1 member object thô của Discord -> StaffPerson.
 *  Dữ liệu rác / thiếu user.id -> null (nơi gọi bỏ qua dòng đó). */
export function shapeStaffPerson(raw: unknown, guildId: string): StaffPerson | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  const user = (m.user && typeof m.user === "object" ? m.user : null) as Record<string, unknown> | null;
  const id = String(user?.id || "");
  if (!isDiscordId(id)) return null;
  const username = String(user?.username || "");
  const displayName =
    (typeof m.nick === "string" && m.nick) ||
    (typeof user?.global_name === "string" && user?.global_name) ||
    username ||
    id;
  const roleIds = Array.isArray(m.roles) ? m.roles.map((r) => String(r)).filter((r) => isDiscordId(r)) : [];
  return {
    id,
    displayName: String(displayName),
    username,
    avatarUrl: memberAvatarUrl(
      guildId,
      id,
      typeof m.avatar === "string" && m.avatar ? m.avatar : null,
      typeof user?.avatar === "string" && user?.avatar ? user.avatar : null,
    ),
    roleIds,
  };
}

/** Lọc danh sách người theo 1 role (giữ nguyên thứ tự đã sắp). */
export function filterMembersByRole(people: StaffPerson[], roleId: string): StaffPerson[] {
  return people.filter((p) => p.roleIds.includes(roleId));
}

/** Dịch lỗi Discord API thành thông báo tiếng Việt rõ ràng cho
 *  trang nhân sự. code = mã lỗi Discord (10013 Unknown User,
 *  10007 Unknown Member, 50013 Missing Permissions, 50001
 *  Missing Access). Không kèm token/dữ liệu nhạy cảm. */
export function staffApiErrorMessage(status: number, code: number | null, ctx: "lookup" | "member" | "grant" | "revoke" | "list"): string {
  if (status === 0) return "Không kết nối được tới Discord — kiểm tra mạng của máy chủ rồi thử lại.";
  if (status === 401) return "Token bot không hợp lệ hoặc đã bị thu hồi — vào cấu hình bot để lưu lại token bot.";
  if (status === 429) return "Discord đang giới hạn tốc độ — chờ vài giây rồi thử lại.";
  if (code === 10013) return "ID Discord không tồn tại — kiểm tra lại ID đã nhập.";
  if (code === 10007 || (ctx === "member" && status === 404)) {
    return "Người này chưa vào server Puni Store — họ phải tham gia server trước, sau đó mới cấp role được.";
  }
  if (code === 50013 || status === 403) {
    return "Bot không đủ quyền làm việc này: role của bot đang thấp hơn role cần cấp/thu, hoặc bot thiếu quyền Manage Roles. Vào Cài đặt server → Vai trò, kéo role của bot lên trên role Quản lý và Nhân viên rồi thử lại.";
  }
  if (code === 50001) return "Bot không truy cập được server này (Missing Access) — kiểm tra bot còn ở trong server không.";
  if (status === 404) return "Không tìm thấy dữ liệu trên Discord (có thể ID server/role đã đổi) — kiểm tra lại cấu hình.";
  return `Discord trả lỗi ${status}${code ? ` (mã ${code})` : ""} — thử lại sau ít phút.`;
}

/** Chặn thu role (fail-closed) — hàm thuần, kiểm TRƯỚC khi gọi
 *  Discord. Trả chuỗi lỗi nếu bị chặn, null nếu được phép.
 *  - Không gỡ super-admin cố định khỏi nhóm Admin.
 *  - Không tự gỡ chính mình khỏi nhóm Admin.
 *  - Không gỡ chủ server (khỏi cả hai nhóm). */
export function revokeGuardError(input: {
  group: StaffGroupKey;
  targetId: string;
  sessionDiscordId: string;
  guildOwnerId: string | null;
}): string | null {
  if (input.group === "admin" && input.targetId === DASH_SUPER_ADMIN_ID) {
    return "Không thể gỡ super-admin cố định khỏi nhóm Admin.";
  }
  if (input.group === "admin" && input.targetId === input.sessionDiscordId) {
    return "Không thể tự gỡ chính mình khỏi nhóm Admin.";
  }
  if (input.guildOwnerId && input.targetId === input.guildOwnerId) {
    return "Không thể gỡ chủ server khỏi nhóm nhân sự.";
  }
  return null;
}

/* ---------- Tầng gọi Discord REST (không ném lỗi ra ngoài) ---------- */

const API_BASE = process.env.DISCORD_API_BASE || "https://discord.com/api/v10";

interface DiscordReply {
  status: number;
  data: any;
}

/** Gọi Discord REST bằng token bot. Mọi kết quả (kể cả lỗi mạng)
 *  đều trả về dạng { status, data } — status 0 = lỗi mạng/timeout.
 *  Token chỉ nằm trong header, không vào log. */
async function discordReq(token: string, method: string, path: string): Promise<DiscordReply> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: { Authorization: `Bot ${token}` },
    });
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    return { status: res.status, data };
  } catch {
    return { status: 0, data: null };
  }
}

function errCode(data: any): number | null {
  const c = Number(data?.code);
  return Number.isFinite(c) && c ? c : null;
}

async function staffConfig(): Promise<{ token: string; guildId: string }> {
  const s = await getSettings().catch(() => null);
  return {
    token: (s?.discord_bot_token || "").trim(),
    guildId: (s?.discord_guild_id || "").trim() || PUNI_GUILD_ID,
  };
}

/* Cache ngắn cho danh sách role của guild (vị trí role — dùng để
 * chặn sớm trường hợp bot thấp hơn role cần cấp/thu với thông báo
 * đúng nguyên nhân thay vì chờ Discord trả 50013). */
const rolesCache = new Map<string, { at: number; roles: { id: string; position: number }[] }>();
const ROLES_CACHE_TTL_MS = 60_000;

async function getGuildRoles(token: string, guildId: string): Promise<{ id: string; position: number }[] | null> {
  const hit = rolesCache.get(guildId);
  if (hit && Date.now() - hit.at < ROLES_CACHE_TTL_MS) return hit.roles;
  const r = await discordReq(token, "GET", `/guilds/${guildId}/roles`);
  if (r.status !== 200 || !Array.isArray(r.data)) return null;
  const roles = r.data
    .map((x: any) => ({ id: String(x?.id || ""), position: Number(x?.position) || 0 }))
    .filter((x: { id: string }) => x.id);
  rolesCache.set(guildId, { at: Date.now(), roles });
  return roles;
}

/** Chặn sớm theo thứ bậc role: role cao nhất của bot phải CAO HƠN
 *  role sắp cấp/thu, nếu không Discord chắc chắn từ chối. Trả
 *  chuỗi lỗi khi bị chặn; null khi qua (hoặc khi không đủ dữ liệu
 *  để kết luận — lúc đó để Discord chốt, lỗi 50013 vẫn được dịch
 *  rõ ở tầng trên). */
async function hierarchyBlock(token: string, guildId: string, roleId: string): Promise<string | null> {
  const roles = await getGuildRoles(token, guildId);
  if (!roles) return null;
  const target = roles.find((r) => r.id === roleId);
  if (!target) return "Role này không còn tồn tại trong server — kiểm tra lại Cài đặt server → Vai trò.";
  const me = await discordReq(token, "GET", "/users/@me");
  const botId = String(me.data?.id || "");
  if (!botId) return null;
  const myMember = await discordReq(token, "GET", `/guilds/${guildId}/members/${botId}`);
  if (myMember.status !== 200) return null;
  const myRoleIds: string[] = Array.isArray(myMember.data?.roles) ? myMember.data.roles.map((x: unknown) => String(x)) : [];
  const myTop = Math.max(0, ...roles.filter((r) => myRoleIds.includes(r.id)).map((r) => r.position));
  if (myTop <= target.position) return staffApiErrorMessage(403, 50013, "grant");
  return null;
}

/* ---------- Các thao tác chính ---------- */

export interface LookupResult {
  ok: boolean;
  error?: string;
  /** Người dùng Discord (có thể chưa vào server). */
  person?: StaffPerson;
  /** Đã là thành viên của server hay chưa. */
  inGuild?: boolean;
}

export interface StaffLists {
  ok: boolean;
  error?: string;
  admins: StaffPerson[];
  staff: StaffPerson[];
  /** ID chủ server (để UI đánh dấu + lib chặn gỡ). */
  ownerId: string | null;
}

/** Tra cứu 1 Discord ID trước khi thêm: trả thông tin người dùng +
 *  trạng thái thành viên + role hiện có. Lỗi hiện rõ theo mã
 *  Discord. Không ghi audit (chỉ tra cứu). */
export async function lookupStaffPerson(rawId: string): Promise<LookupResult> {
  const id = normalizeDiscordId(rawId);
  if (!isDiscordId(id)) return { ok: false, error: "ID Discord chưa đúng định dạng số." };
  const { token, guildId } = await staffConfig();
  if (!token) return { ok: false, error: "Chưa cấu hình token bot — không tra cứu được." };
  const userRes = await discordReq(token, "GET", `/users/${id}`);
  if (userRes.status !== 200) {
    return { ok: false, error: staffApiErrorMessage(userRes.status, errCode(userRes.data), "lookup") };
  }
  const base = shapeStaffPerson({ user: userRes.data, roles: [] }, guildId);
  if (!base) return { ok: false, error: "ID Discord không tồn tại — kiểm tra lại ID đã nhập." };
  const memberRes = await discordReq(token, "GET", `/guilds/${guildId}/members/${id}`);
  if (memberRes.status === 404) return { ok: true, person: base, inGuild: false };
  if (memberRes.status !== 200) {
    return { ok: false, error: staffApiErrorMessage(memberRes.status, errCode(memberRes.data), "member") };
  }
  const member = shapeStaffPerson(memberRes.data, guildId);
  return { ok: true, person: member ?? base, inGuild: true };
}

/** Hai danh sách nhân sự: quét toàn bộ thành viên guild (phân
 *  trang limit=1000 theo after) rồi lọc theo 2 role. Lỗi tải ->
 *  ok:false + thông báo rõ (UI hiện banner lỗi, không hiện danh
 *  sách rỗng gây hiểu nhầm). */
export async function listStaffGroups(): Promise<StaffLists> {
  const empty: StaffLists = { ok: false, admins: [], staff: [], ownerId: null };
  const { token, guildId } = await staffConfig();
  if (!token) return { ...empty, error: "Chưa cấu hình token bot — không tải được danh sách nhân sự." };
  const guildRes = await discordReq(token, "GET", `/guilds/${guildId}`);
  if (guildRes.status !== 200) {
    return { ...empty, error: staffApiErrorMessage(guildRes.status, errCode(guildRes.data), "list") };
  }
  const ownerId = String(guildRes.data?.owner_id || "") || null;
  const people: StaffPerson[] = [];
  let after = "0";
  // Trần an toàn 20 trang = 20.000 thành viên — server shop nhỏ hơn
  // nhiều; chạm trần thì dừng với dữ liệu đã có thay vì lặp vô hạn.
  for (let page = 0; page < 20; page++) {
    const r = await discordReq(token, "GET", `/guilds/${guildId}/members?limit=1000&after=${after}`);
    if (r.status !== 200 || !Array.isArray(r.data)) {
      return { ...empty, error: staffApiErrorMessage(r.status, errCode(r.data), "list") };
    }
    if (!r.data.length) break;
    for (const raw of r.data) {
      const p = shapeStaffPerson(raw, guildId);
      if (p) people.push(p);
    }
    after = String(r.data[r.data.length - 1]?.user?.id || "");
    if (!after || r.data.length < 1000) break;
  }
  const byName = (a: StaffPerson, b: StaffPerson) => a.displayName.localeCompare(b.displayName, "vi");
  return {
    ok: true,
    admins: filterMembersByRole(people, STAFF_ROLE_ADMIN_ID).sort(byName),
    staff: filterMembersByRole(people, STAFF_ROLE_STAFF_ID).sort(byName),
    ownerId,
  };
}

/** Cấp role của 1 nhóm cho 1 người. Kiểm nhiều lớp trước khi ghi:
 *  ID hợp lệ -> người dùng tồn tại -> đã vào server -> chưa có role
 *  -> bot đủ cao -> PUT. Mọi kết quả đều ghi AuditLog. */
export async function grantStaffRole(
  session: DashSession,
  groupKey: string,
  rawId: string,
): Promise<{ ok: boolean; error?: string }> {
  const group = staffGroupOf(groupKey);
  if (!group) return { ok: false, error: "Nhóm nhân sự không hợp lệ." };
  const id = normalizeDiscordId(rawId);
  if (!isDiscordId(id)) return { ok: false, error: "ID Discord chưa đúng định dạng số." };
  const fail = async (error: string) => {
    await dashAudit(session, "staff.role.grant", "discord_user", id, `Cấp role ${group.roleName} (${group.label}) cho ${id}: THẤT BẠI — ${error}`).catch(() => {});
    return { ok: false, error };
  };
  const { token, guildId } = await staffConfig();
  if (!token) return fail("Chưa cấu hình token bot — không cấp role được.");

  const look = await lookupStaffPerson(id);
  if (!look.ok || !look.person) return fail(look.error || "Không tra cứu được người dùng này.");
  if (!look.inGuild) return fail(staffApiErrorMessage(404, 10007, "member"));
  if (look.person.roleIds.includes(group.roleId)) {
    return fail(`Người này đã có role ${group.roleName} rồi — không cần cấp lại.`);
  }
  const blocked = await hierarchyBlock(token, guildId, group.roleId);
  if (blocked) return fail(blocked);

  const r = await discordReq(token, "PUT", `/guilds/${guildId}/members/${id}/roles/${group.roleId}`);
  if (r.status !== 204 && r.status !== 200) {
    return fail(staffApiErrorMessage(r.status, errCode(r.data), "grant"));
  }
  await dashAudit(
    session,
    "staff.role.grant",
    "discord_user",
    id,
    `Cấp role ${group.roleName} (${group.label}) cho ${look.person.displayName} (@${look.person.username}, ${id})`,
  ).catch(() => {});
  return { ok: true };
}

/** Thu role của 1 nhóm khỏi 1 người. Fail-closed theo
 *  revokeGuardError trước, sau đó mới gọi Discord. Mọi kết quả
 *  đều ghi AuditLog. Thu khỏi nhóm nào chỉ đụng role của nhóm đó —
 *  role nhóm còn lại giữ nguyên. */
export async function revokeStaffRole(
  session: DashSession,
  groupKey: string,
  rawId: string,
): Promise<{ ok: boolean; error?: string }> {
  const group = staffGroupOf(groupKey);
  if (!group) return { ok: false, error: "Nhóm nhân sự không hợp lệ." };
  const id = normalizeDiscordId(rawId);
  if (!isDiscordId(id)) return { ok: false, error: "ID Discord chưa đúng định dạng số." };
  const fail = async (error: string) => {
    await dashAudit(session, "staff.role.revoke", "discord_user", id, `Thu role ${group.roleName} (${group.label}) của ${id}: THẤT BẠI — ${error}`).catch(() => {});
    return { ok: false, error };
  };
  const { token, guildId } = await staffConfig();
  if (!token) return fail("Chưa cấu hình token bot — không thu role được.");

  const guildRes = await discordReq(token, "GET", `/guilds/${guildId}`);
  const ownerId = guildRes.status === 200 ? String(guildRes.data?.owner_id || "") || null : null;
  const guard = revokeGuardError({ group: group.key, targetId: id, sessionDiscordId: session.discordId, guildOwnerId: ownerId });
  if (guard) return fail(guard);

  const look = await lookupStaffPerson(id);
  if (!look.ok || !look.person) return fail(look.error || "Không tra cứu được người dùng này.");
  if (!look.inGuild) return fail("Người này không còn ở trong server — không có role để thu.");
  if (!look.person.roleIds.includes(group.roleId)) {
    return fail(`Người này không giữ role ${group.roleName} — không có gì để thu.`);
  }
  const blocked = await hierarchyBlock(token, guildId, group.roleId);
  if (blocked) return fail(blocked);

  const r = await discordReq(token, "DELETE", `/guilds/${guildId}/members/${id}/roles/${group.roleId}`);
  if (r.status !== 204 && r.status !== 200) {
    return fail(staffApiErrorMessage(r.status, errCode(r.data), "revoke"));
  }
  await dashAudit(
    session,
    "staff.role.revoke",
    "discord_user",
    id,
    `Thu role ${group.roleName} (${group.label}) của ${look.person.displayName} (@${look.person.username}, ${id})`,
  ).catch(() => {});
  return { ok: true };
}

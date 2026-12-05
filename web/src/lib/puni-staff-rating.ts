import * as crypto from "crypto";
import { getSettings } from "./settings";
import { getPuniPool } from "./puni-store-db";
import { discordAvatarUrl, PUNI_GUILD_ID } from "./puni-discord-user";

/**
 * ĐÁNH GIÁ NHÂN VIÊN ẨN DANH trong Mini App /user (Tín lệnh
 * 2026-11-30 18:50 EST) — file RIÊNG cho tính năng này (không
 * nhét vào puni-store-db.ts để tránh giẫm việc song song):
 *
 * - Khách chọn nhân viên từ danh sách STAFF THẬT của guild Puni
 *   Store (thành viên giữ role Nhân viên / Quản lý — đọc thẳng
 *   Discord REST bằng token bot shop trong Setting web, cache
 *   10 phút; cùng cơ chế puni-discord-user / discord-directory).
 * - ẨN DANH Ở TẦNG DỮ LIỆU: bảng "StaffRating" (DB puni_store —
 *   hợp đồng cột do Prisma schema của repo puni-Store chốt ở mục
 *   APP NHÂN VIÊN: id / staffDiscordId / staffName / stars /
 *   comment / raterHash / createdAt; phía bot tạo bảng bằng db
 *   push, web không tự tạo) KHÔNG có cột nào lưu Discord ID /
 *   tên người gửi. Chống spam bằng `raterHash` = HMAC-SHA256
 *   (khoá = PUNI_STORE_ENC_KEY phía server, tách miền bằng tiền
 *   tố) của (người gửi | nhân viên | ngày giờ VN): 1 khách đánh
 *   giá 1 nhân viên tối đa 1 lần/ngày — chốt ở đường ghi bằng
 *   INSERT ... WHERE NOT EXISTS trên chính raterHash (schema
 *   không đặt UNIQUE cho cột này). Hash KHÔNG được select trong
 *   bất kỳ truy vấn đọc nào (kể cả admin) — admin chỉ thấy nhân
 *   viên được đánh giá, số sao, nhận xét và thời gian.
 * - Route phía khách CHỈ có GET danh sách nhân viên + POST gửi
 *   đánh giá — không tồn tại đường nào cho khách đọc đánh giá.
 */

/** Role Nhân viên + Quản lý trong guild Puni Store (Tín chốt). */
export const PUNI_STAFF_ROLE_ID = "1505406310311657624";
export const PUNI_MANAGER_ROLE_ID = "1505406211636592780";

/** Độ dài tối đa của nhận xét chữ. */
export const STAFF_RATING_COMMENT_MAX = 500;

export type PuniStaffMember = {
  discordId: string;
  /** Tên hiển thị trong guild: nick > global_name > username. */
  name: string;
  username: string;
  avatarUrl: string;
  /** "manager" khi giữ role Quản lý (kể cả giữ cả 2 role). */
  role: "manager" | "staff";
};

/** Chuẩn hoá danh sách member THÔ của Discord REST (GET
 *  /guilds/{id}/members) -> danh sách nhân viên: chỉ thành viên
 *  NGƯỜI THẬT giữ role Nhân viên hoặc Quản lý; Quản lý đứng
 *  trước, trong cùng nhóm xếp theo tên. Hàm thuần — test trực
 *  tiếp bằng payload giả. */
export function shapeStaffMembers(raw: unknown): PuniStaffMember[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: PuniStaffMember[] = [];
  for (const m of list as Record<string, any>[]) {
    const u = m?.user;
    if (!u?.id || u.bot) continue;
    const roles: string[] = Array.isArray(m.roles) ? m.roles.map((r: unknown) => String(r)) : [];
    const isManager = roles.includes(PUNI_MANAGER_ROLE_ID);
    const isStaff = roles.includes(PUNI_STAFF_ROLE_ID);
    if (!isManager && !isStaff) continue;
    const discordId = String(u.id);
    out.push({
      discordId,
      name: String(m.nick || u.global_name || u.username || discordId),
      username: String(u.username || ""),
      avatarUrl: discordAvatarUrl(discordId, typeof u.avatar === "string" ? u.avatar : null),
      role: isManager ? "manager" : "staff",
    });
  }
  out.sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name, "vi") : a.role === "manager" ? -1 : 1));
  return out;
}

type RestFetcher = (url: string, init?: any) => Promise<any>;

const STAFF_CACHE_TTL_MS = 10 * 60_000;
let staffCache: { at: number; value: PuniStaffMember[] } | null = null;

export function clearPuniStaffListCache() {
  staffCache = null;
}

/** Danh sách nhân viên THẬT của guild (cache 10 phút trong tiến
 *  trình). Thiếu token bot -> ném lỗi rõ ràng (fail-closed,
 *  không bịa danh sách). Discord trả lỗi -> ném lỗi; còn cache
 *  cũ thì lùi về cache cũ để form không chết vì Discord chập
 *  chờn. */
export async function getPuniStaffList(fetcher: RestFetcher = fetch as any): Promise<PuniStaffMember[]> {
  if (staffCache && Date.now() - staffCache.at < STAFF_CACHE_TTL_MS) return staffCache.value;
  const s = await getSettings().catch(() => null);
  const token = (s?.discord_bot_token || "").trim();
  if (!token) throw new Error("Chưa cấu hình token bot trên web — chưa lấy được danh sách nhân viên.");
  const guildId = (s?.discord_guild_id || "").trim() || PUNI_GUILD_ID;
  const raw: unknown[] = [];
  let after = "0";
  try {
    // Guild nhỏ (vài chục thành viên) — vẫn phân trang đúng
    // chuẩn Discord (limit 1000, after = id member cuối), tối
    // đa 5 trang để không treo route khi dữ liệu lạ.
    for (let page = 0; page < 5; page++) {
      const res = await fetcher(
        `https://discord.com/api/v10/guilds/${guildId}/members?limit=1000&after=${after}`,
        { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(10_000) },
      );
      if (!res.ok) throw new Error(`Discord trả lỗi ${res.status} khi đọc danh sách thành viên server.`);
      const rows = await res.json().catch(() => null);
      if (!Array.isArray(rows)) throw new Error("Discord trả dữ liệu lạ khi đọc danh sách thành viên server.");
      raw.push(...rows);
      if (rows.length < 1000) break;
      after = String(rows[rows.length - 1]?.user?.id || "0");
      if (after === "0") break;
    }
  } catch (e) {
    if (staffCache) return staffCache.value;
    throw e instanceof Error ? e : new Error("Không gọi được tới Discord để lấy danh sách nhân viên.");
  }
  const value = shapeStaffMembers(raw);
  staffCache = { at: Date.now(), value };
  return value;
}

/* ---------------- Ẩn danh + chống spam ---------------- */

/** Ngày theo giờ Việt Nam dạng "YYYY-MM-DD" — mốc "1 lần/ngày"
 *  của luật chống spam. Hàm thuần theo mốc thời gian truyền vào. */
export function staffRatingDayVN(at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => parts.find((x) => x.type === t)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Khoá HMAC = đúng khoá mã hoá của DB bot (PUNI_STORE_ENC_KEY,
 *  cùng quy tắc parse hex 64 / base64 32 byte như secret-box).
 *  Thiếu/không hợp lệ -> null (nơi gọi fail-closed). */
function staffRatingHmacKey(): Buffer | null {
  const raw = (process.env.PUNI_STORE_ENC_KEY || "").trim();
  if (!raw) return null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  try {
    const b = Buffer.from(raw, "base64");
    return b.length === 32 ? b : null;
  } catch {
    return null;
  }
}

/** Mã băm một chiều của lượt gửi: HMAC-SHA256(khoá server,
 *  "staff-rating-v1|<người gửi>|<nhân viên>|<ngày VN>"). Gắn cả
 *  nhân viên + ngày vào thông điệp nên hash KHÔNG liên kết được
 *  cùng 1 người gửi qua nhân viên khác / ngày khác, và không
 *  tra ngược được Discord ID khi không có khoá server. Hàm này
 *  chỉ dùng ở đường GHI + dọn fixture test — mọi đường ĐỌC đều
 *  không select cột raterHash. */
export function staffRaterHash(raterDiscordId: string, staffId: string, dayVN: string): string {
  const key = staffRatingHmacKey();
  if (!key) throw new Error("PUNI_STORE_ENC_KEY chưa cấu hình/không hợp lệ — chưa thể gửi đánh giá ẩn danh.");
  return crypto.createHmac("sha256", key).update(`staff-rating-v1|${raterDiscordId}|${staffId}|${dayVN}`).digest("hex");
}

/* ---------------- DB (bảng StaffRating trong puni_store) ---------------- */

async function staffRatingTableExists(): Promise<boolean> {
  const p = getPuniPool();
  const r = await p.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'StaffRating'`,
  );
  return !!r.rowCount;
}

async function requireStaffRatingTable(): Promise<void> {
  if (!(await staffRatingTableExists())) {
    throw new Error("Hệ đánh giá nhân viên chưa sẵn sàng (thiếu bảng StaffRating) — thử lại sau ít phút.");
  }
}

/** ID dạng cuid (tương thích cột @default(cuid()) phía bot). */
function newId(): string {
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(9).toString("hex");
  return `c${ts}${rand}`.slice(0, 25);
}

export type SubmitStaffRatingResult = { already: boolean };

/** Gửi 1 đánh giá nhân viên. Validate fail-closed ở đây (lớp
 *  route kiểm thêm nhân viên có thật + không tự đánh giá mình):
 *  - stars phải là số nguyên 1..5;
 *  - comment tuỳ chọn, cắt <= 500 ký tự, rỗng -> null.
 *  Trùng lượt trong ngày -> already:true thay vì lỗi (khách
 *  nhận thông điệp thân thiện): kiểm trước bằng SELECT theo
 *  raterHash, rồi INSERT ... WHERE NOT EXISTS trên cùng hash
 *  để 2 lần gửi đồng thời cũng chỉ lọt 1 dòng. */
export async function submitPuniStaffRating(input: {
  raterDiscordId: string;
  staffId: string;
  staffName: string;
  stars: unknown;
  comment: unknown;
}): Promise<SubmitStaffRatingResult> {
  const stars = typeof input.stars === "number" ? input.stars : Number(input.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    throw new Error("Số sao phải từ 1 đến 5.");
  }
  const commentRaw = typeof input.comment === "string" ? input.comment.trim() : "";
  if (commentRaw.length > STAFF_RATING_COMMENT_MAX) {
    throw new Error(`Nhận xét tối đa ${STAFF_RATING_COMMENT_MAX} ký tự.`);
  }
  if (!/^\d{5,25}$/.test(input.staffId)) throw new Error("Nhân viên không hợp lệ.");
  await requireStaffRatingTable();
  const p = getPuniPool();
  const raterHash = staffRaterHash(input.raterDiscordId, input.staffId, staffRatingDayVN());
  const dup = await p.query(`SELECT 1 FROM "StaffRating" WHERE "raterHash" = $1 LIMIT 1`, [raterHash]);
  if (dup.rowCount) return { already: true };
  try {
    const ins = await p.query(
      `INSERT INTO "StaffRating" (id, "staffDiscordId", "staffName", stars, comment, "raterHash", "createdAt")
       SELECT $1,$2,$3,$4,$5,$6,now()
       WHERE NOT EXISTS (SELECT 1 FROM "StaffRating" WHERE "raterHash" = $6)`,
      [newId(), input.staffId, String(input.staffName || input.staffId).slice(0, 100), stars, commentRaw || null, raterHash],
    );
    if (!ins.rowCount) return { already: true };
  } catch (e: any) {
    if (e && e.code === "23505") return { already: true };
    throw e;
  }
  return { already: false };
}

export interface PuniStaffRatingSummary {
  staffId: string;
  staffName: string;
  count: number;
  avgStars: number;
}

export interface PuniStaffRatingRow {
  id: string;
  staffId: string;
  staffName: string;
  stars: number;
  comment: string | null;
  createdAt: string;
}

/** Đọc cho ADMIN: tổng quan theo từng nhân viên (điểm trung
 *  bình + số lượt) + danh sách nhận xét mới nhất (lọc theo nhân
 *  viên, phân trang). TUYỆT ĐỐI không select raterHash — payload
 *  admin không chứa bất kỳ dấu vết nào của người gửi. */
export async function listPuniStaffRatings(opts: {
  staffId?: string;
  page?: number;
  pageSize?: number;
} = {}): Promise<{ summary: PuniStaffRatingSummary[]; rows: PuniStaffRatingRow[]; total: number }> {
  await requireStaffRatingTable();
  const p = getPuniPool();
  const safePage = Math.max(1, Math.floor(opts.page ?? 1) || 1);
  const safeSize = Math.min(50, Math.max(1, Math.floor(opts.pageSize ?? 20) || 20));
  const staffId = (opts.staffId || "").trim();
  const filter = /^\d{5,25}$/.test(staffId) ? staffId : "";

  const sum = await p.query(
    `SELECT "staffDiscordId" AS "staffId",
            (array_agg("staffName" ORDER BY "createdAt" DESC))[1] AS "staffName",
            COUNT(*)::int AS count,
            ROUND(AVG(stars)::numeric, 2)::float AS "avgStars"
     FROM "StaffRating"
     GROUP BY "staffDiscordId"
     ORDER BY count DESC, "avgStars" DESC`,
  );
  const countRes = await p.query(
    filter ? `SELECT COUNT(*)::int AS total FROM "StaffRating" WHERE "staffDiscordId" = $1` : `SELECT COUNT(*)::int AS total FROM "StaffRating"`,
    filter ? [filter] : [],
  );
  const rowsRes = await p.query(
    `SELECT id, "staffDiscordId" AS "staffId", "staffName", stars, comment, "createdAt"
     FROM "StaffRating"
     ${filter ? `WHERE "staffDiscordId" = $1` : ""}
     ORDER BY "createdAt" DESC
     LIMIT ${safeSize} OFFSET ${(safePage - 1) * safeSize}`,
    filter ? [filter] : [],
  );
  return {
    summary: (sum.rows as Record<string, unknown>[]).map((x) => ({
      staffId: String(x.staffId),
      staffName: String(x.staffName ?? x.staffId),
      count: Number(x.count) || 0,
      avgStars: Number(x.avgStars) || 0,
    })),
    total: (countRes.rows[0]?.total as number) ?? 0,
    rows: (rowsRes.rows as Record<string, unknown>[]).map((x) => ({
      id: String(x.id),
      staffId: String(x.staffId),
      staffName: String(x.staffName ?? x.staffId),
      stars: Number(x.stars) || 0,
      comment: x.comment ? String(x.comment) : null,
      createdAt: x.createdAt instanceof Date ? x.createdAt.toISOString() : String(x.createdAt ?? ""),
    })),
  };
}

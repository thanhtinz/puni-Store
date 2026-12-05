/** Giới hạn tần suất theo khoá (IP / tài khoản / API key) bằng bộ nhớ trong
 *  tiến trình — đủ cho mô hình chạy 1 tiến trình trên VPS. Trả về true khi
 *  yêu cầu này VƯỢT giới hạn và phải bị chặn.
 *  LƯU Ý (P3-02 audit 2026-11-13): bộ đếm này KHÔNG chia sẻ giữa các
 *  tiến trình — các giới hạn BẢO MẬT (reset mật khẩu, 2FA, API v2,
 *  step-up) đã có thêm lớp DB dùng chung rateLimitExceededShared bên
 *  dưới (full-audit a75d260 P3-02); các giới hạn thao tác theo người
 *  dùng ở actions/user.ts giữ lớp bộ nhớ này là đủ. */

type Store = Map<string, number[]>;
const g = globalThis as unknown as { __smmRateLimit?: Store };
if (!g.__smmRateLimit) g.__smmRateLimit = new Map();
const store: Store = g.__smmRateLimit;

export function rateLimitExceeded(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const arr = (store.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  store.set(key, arr);
  if (store.size > 5000) {
    store.forEach((v, k) => {
      if (!v.length || now - v[v.length - 1] > windowMs) store.delete(k);
    });
  }
  return arr.length > limit;
}

/** ĐỌC số hit đã tích luỹ trong cửa sổ trượt (bản bộ nhớ) — KHÔNG ghi thêm
 *  hit. Dùng cho các luồng chỉ đếm lần THẤT BẠI (vd 2FA): kiểm trước bằng
 *  hàm này, chỉ khi thất bại thật mới gọi rateLimitExceeded để ghi hit;
 *  lần thành công không tốn quota. */
export function rateLimitCount(key: string, windowMs: number): number {
  const now = Date.now();
  const arr = store.get(key) || [];
  let n = 0;
  for (const t of arr) if (now - t < windowMs) n++;
  return n;
}

let lastPruneAt = 0;

/**
 * Lớp rate-limit DÙNG CHUNG ở DB (full-audit a75d260 P3-02): cửa sổ cố
 * định theo (key, mốc cửa sổ), cộng nguyên tử bằng một câu
 * INSERT ... ON CONFLICT DO UPDATE ... RETURNING — hai instance khác
 * nhau cùng trừ vào MỘT quota. Dùng cho các giới hạn bảo mật (reset
 * mật khẩu, 2FA, API v2, step-up, quản lý 2FA); lớp in-memory ở trên
 * vẫn chạy trước làm lớp phụ bắt burst trong tiến trình. Lỗi DB ->
 * trả false (không khoá nhầm người dùng; lớp bộ nhớ vẫn bảo vệ).
 */
export async function rateLimitExceededShared(
  key: string,
  limit: number,
  windowMs: number,
  opts: { failClosed?: boolean } = {},
): Promise<boolean> {
  try {
    const { prisma } = await import("./db");
    const now = Date.now();
    const bucketStart = new Date(Math.floor(now / windowMs) * windowMs);
    const rows = await prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimitBucket" ("key", "bucketStart", "count")
      VALUES (${key.slice(0, 160)}, ${bucketStart}, 1)
      ON CONFLICT ("key", "bucketStart")
      DO UPDATE SET "count" = "RateLimitBucket"."count" + 1
      RETURNING "count"`;
    if (now - lastPruneAt > 60 * 1000) {
      lastPruneAt = now;
      // Dọn bucket cũ bằng RAW SQL cùng đường tham số Date như INSERT:
      // trộn deleteMany của Prisma (serialize UTC) với INSERT raw
      // (serialize theo giờ địa phương của driver) trên cột timestamp
      // không múi giờ sẽ lệch nhau vài giờ và xoá nhầm bucket hiện tại.
      void prisma
        .$executeRaw`DELETE FROM "RateLimitBucket" WHERE "bucketStart" < ${new Date(now - windowMs * 2)}`
        .catch(() => {});
    }
    return (rows[0]?.count ?? 0) > limit;
  } catch (e) {
    // AUDIT 4b4d556 P3-01: lỗi DB không được âm thầm mất lớp bảo vệ.
    // Các điểm BẢO MẬT (failClosed) chặn luôn request — khi DB chết
    // thì chính các luồng đó (reset/2FA/API) cũng không chạy được,
    // nên chặn không làm mất thêm gì; đồng thời ghi dấu vết (apiLog
    // nếu DB còn ghi được, console.error luôn) để vận hành biết.
    console.error("[rate-limit-shared] lỗi DB:", e);
    try {
      const { prisma } = await import("./db");
      await prisma.apiLog.create({
        data: { kind: "rate_limit_shared_error", ref: key.slice(0, 80), ok: false, detail: String((e as any)?.message || e).slice(0, 200) },
      });
    } catch { /* DB chết hẳn — console.error ở trên là dấu vết còn lại */ }
    return opts.failClosed === true;
  }
}

/** ĐỌC số hit đã tích luỹ trong bucket cửa sổ hiện tại (bản DB dùng chung)
 *  — KHÔNG ghi thêm hit. Đọc bằng RAW SQL cùng đường tham số Date như câu
 *  INSERT của rateLimitExceededShared (trộn đường serialize của Prisma sẽ
 *  lệch múi giờ và không khớp bucket). Trả null khi LỖI HẠ TẦNG (DB không
 *  đọc được) để nơi gọi lùi về bộ đếm bộ nhớ thay vì chặn cứng người dùng;
 *  lỗi vẫn ghi console.error làm dấu vết vận hành. */
export async function rateLimitCountShared(key: string, windowMs: number): Promise<number | null> {
  try {
    const { prisma } = await import("./db");
    const now = Date.now();
    const bucketStart = new Date(Math.floor(now / windowMs) * windowMs);
    const rows = await prisma.$queryRaw<{ count: number }[]>`
      SELECT "count" FROM "RateLimitBucket"
      WHERE "key" = ${key.slice(0, 160)} AND "bucketStart" = ${bucketStart}`;
    return rows[0]?.count ?? 0;
  } catch (e) {
    console.error("[rate-limit-shared] lỗi DB khi đọc bộ đếm:", e);
    return null;
  }
}

/** IP thật của khách sau reverse proxy của hệ thống: ưu tiên x-real-ip (Caddy
 *  ghi đè bằng IP kết nối thật, khách không giả mạo được); x-forwarded-for chỉ
 *  tin PHẦN TỬ CUỐI do proxy cuối thêm vào — phần tử đầu là khách tự chèn được. */
export function clientIp(h: Headers): string {
  const real = (h.get("x-real-ip") || "").trim();
  if (real) return real;
  const parts = (h.get("x-forwarded-for") || "").split(",").map((x) => x.trim()).filter(Boolean);
  return parts[parts.length - 1] || "?";
}

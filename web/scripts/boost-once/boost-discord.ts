/** Client gọi API Discord bằng USER TOKEN cho tool Boost (Tín lệnh
 *  2026-11-28 — tool độc lập trên web chủ shop, chủ shop tự vận hành
 *  bằng token tài khoản của chính mình).
 *
 *  Các endpoint phía client Discord dùng (không có đường bot API cho
 *  boost — boost là quyền lợi Nitro của tài khoản người dùng):
 *   - GET  /users/@me                                       → thông tin tài khoản + premium_type
 *   - GET  /users/@me/guilds/premium/subscription-slots     → danh sách slot boost
 *   - GET  /users/@me/guilds                                → guild account đang ở (gắn tên server cho slot đang boost khi kiểm tra)
 *   - GET  /invites/{code}?with_counts=true                 → xem trước invite (guild id/tên)
 *   - POST /invites/{code}                                  → join server
 *   - PUT  /users/@me/guilds/{guildId}/premium/subscription-slots/{slotId} → áp slot vào guild
 *   - DELETE /guilds/{guildId}/premium/subscriptions/{subscriptionId} → gỡ boost khỏi guild
 *     (route client theo bảng route Discord/Userdoccers; subscriptionId là id của
 *     premium_guild_subscription lồng trong slot — tầng trên luôn đối chiếu lại
 *     bằng GET slots sau khi gỡ, không tin tưởng mù quáng vào lời gọi DELETE)
 *
 *  Transport tiêm được (BoostHttpFn) để test bằng fixture — không test
 *  nào gọi Discord thật. Token chỉ đi trong header Authorization của
 *  đúng request này; module này KHÔNG log token ở bất kỳ đâu. */

import { createHash } from "node:crypto";
import { createBoostProxyDispatcher } from "./boost-proxy";

export const BOOST_API_BASE = "https://discord.com/api/v9";

export interface BoostMe {
  id: string;
  username: string;
  /** 0 = không Nitro, 1 = Nitro Classic, 2 = Nitro đầy đủ (có 2 slot boost). */
  premiumType: number;
}

export type BoostProfileField = "globalName" | "avatar" | "banner" | "bio" | "username";

/** Hồ sơ account mẫu sẽ áp qua user token. Avatar/banner PHẢI là
 *  data URI base64 (Discord nhận "image data"); bio tối đa 190 ký
 *  tự và globalName tối đa 32 ký tự theo tài liệu client Discord.
 *  Banner là tính năng Nitro: account không Nitro sẽ bị Discord
 *  từ chối riêng trường này. */
export interface BoostProfilePatch {
  globalName?: string;
  avatarDataUri?: string;
  bannerDataUri?: string;
  bio?: string;
  username?: string;
}

export interface BoostProfileFieldResult {
  field: BoostProfileField;
  ok: boolean;
  error?: string;
}

const PROFILE_API_FIELD: Record<BoostProfileField, string> = {
  globalName: "global_name",
  avatar: "avatar",
  banner: "banner",
  bio: "bio",
  username: "username",
};

function profilePatchValue(patch: BoostProfilePatch, field: BoostProfileField): string | undefined {
  if (field === "globalName") return patch.globalName;
  if (field === "avatar") return patch.avatarDataUri;
  if (field === "banner") return patch.bannerDataUri;
  if (field === "bio") return patch.bio;
  return patch.username;
}

export function buildBoostProfileBody(
  patch: BoostProfilePatch,
  fields: BoostProfileField[],
): Record<string, string> {
  const body: Record<string, string> = {};
  for (const field of fields) {
    const value = profilePatchValue(patch, field);
    if (value !== undefined) body[PROFILE_API_FIELD[field]] = value;
  }
  return body;
}

/** Discord trả lỗi validation dạng errors.<api_field>._errors[].
 *  Trích map field → lý do rút gọn để caller ghi nhận từng trường;
 *  KHÔNG đưa giá trị hồ sơ/token vào thông điệp. */
export function boostProfileFieldErrors(json: any): Partial<Record<BoostProfileField, string>> {
  const out: Partial<Record<BoostProfileField, string>> = {};
  const errors = json?.errors;
  if (!errors || typeof errors !== "object") return out;
  for (const field of Object.keys(PROFILE_API_FIELD) as BoostProfileField[]) {
    const node = errors[PROFILE_API_FIELD[field]];
    const first = node?._errors?.[0];
    const msg = first?.message || node?.message;
    if (typeof msg === "string" && msg.trim()) out[field] = msg.trim().slice(0, 240);
  }
  return out;
}

export interface BoostSlot {
  id: string;
  /** Guild đang giữ slot này (null = slot trống). */
  usedGuildId: string | null;
  /** Tên guild đang giữ slot — chỉ có trong snapshot kiểm tra
   *  (checkBoostToken đối chiếu /users/@me/guilds để gắn tên); các
   *  đường chạy job không cần và để trống. */
  usedGuildName?: string | null;
  /** Hết cooldown chuyển server (ISO) nếu Discord trả về. */
  cooldownEndsAt: string | null;
  /** ID của bản ghi premium_guild_subscription đang áp (khi slot
   *  đang giữ guild) — cần cho thao tác GỠ boost qua route
   *  DELETE /guilds/{guild}/premium/subscriptions/{id}. */
  subscriptionId?: string | null;
}

export interface BoostHttpRequest {
  url: string;
  method: string;
  token: string;
  proxy?: string | null;
  body?: unknown;
  /** Header bổ sung (hồ sơ client theo token, captcha key...) —
   *  transport mặc định gộp vào request thật. */
  headers?: Record<string, string>;
  /** Bỏ header Authorization — dùng cho các lượt tải TRANG WEB khi
   *  khởi tạo phiên web (trình duyệt tải trang công khai không mang
   *  token; token chỉ đi ở các request API). */
  noAuth?: boolean;
  /** Đánh dấu lượt tải trang web (khác request API): transport TLS
   *  dùng phiên có cookie-jar để thu set-cookie của trang; transport
   *  thường bỏ qua cờ này. */
  pageLoad?: boolean;
}

export interface BoostHttpResponse {
  status: number;
  json: any;
  /** Các cặp cookie phía server đặt (dạng "tên=giá trị" đã rút gọn)
   *  — transport mặc định/TLS điền khi có; phiên web đọc để thu
   *  __dcfduid/__sdcfduid lúc khởi tạo. */
  setCookie?: string[];
  /** Thân response dạng chữ thô (khi có) — lượt tải TRANG (HTML của
   *  discord.com/app) cần để dò build number hiện hành của client
   *  Discord ngay trên cùng response đó. */
  text?: string;
}

export type BoostHttpFn = (req: BoostHttpRequest) => Promise<BoostHttpResponse>;

export type BoostApiErrorKind =
  | "rate_limited"
  | "captcha"
  | "unauthorized"
  | "mfa_required"
  | "not_found"
  | "bad_request"
  | "network"
  | "max_guilds"
  | "slot_invalid"
  | "other";

/** Payload captcha Discord trả kèm lỗi 400 — đủ để đưa cho nhà cung
 *  cấp giải captcha (sitekey động + rqdata enterprise) và thử lại.
 *  sessionId (captcha_session_id) PHẢI được nộp lại ở header
 *  X-Captcha-Session-Id khi thử lại nếu Discord có phát (Userdoccers
 *  CAPTCHA Handling: "if the field is present, it *must* be inserted
 *  into the header") — bản cũ KHÔNG bắt trường này nên lượt join lại
 *  thiếu mất liên kết phiên captcha (một nghi phạm của vụ job #8:
 *  join lại bị Discord trả 403 mã 10008 rồi vô hiệu cả 15 token). */
export interface BoostCaptchaChallenge {
  sitekey?: string;
  rqdata?: string;
  rqtoken?: string;
  sessionId?: string;
  service?: string;
}

export class BoostApiError extends Error {
  status: number;
  kind: BoostApiErrorKind;
  /** Mã lỗi JSON của Discord (trường `code`, vd 10008) — giữ lại để
   *  lý do lỗi ghi vào item/job luôn đối chiếu được với tài liệu mã
   *  lỗi của Discord thay vì chỉ còn chuỗi message mơ hồ. */
  code?: number;
  /** Thời gian Discord yêu cầu chờ trước khi gọi lại (429), trích từ
   *  trường retry_after (giây) trong body — worker dùng để tạm dừng
   *  job đúng khoảng này thay vì dừng hẳn. */
  retryAfterMs?: number;
  /** Thử thách captcha (chỉ có khi kind = "captcha"). */
  captcha?: BoostCaptchaChallenge;
  /** Vé MFA Discord phát kèm lỗi 401 yêu cầu 2FA (chỉ có khi kind
   *  = "mfa_required" và body có vé) — nộp cùng mã TOTP vào
   *  POST /auth/mfa/totp để lấy MFA token rồi thử lại (xem
   *  completeMfa + rememberBoostMfaToken). Vé là dữ kiện phiên,
   *  KHÔNG phải bí mật của mình — vẫn không ghi vào log. */
  mfaTicket?: string;
  constructor(status: number, kind: BoostApiErrorKind, message: string, retryAfterMs?: number, captcha?: BoostCaptchaChallenge, code?: number, mfaTicket?: string) {
    super(message);
    this.status = status;
    this.kind = kind;
    if (retryAfterMs !== undefined) this.retryAfterMs = retryAfterMs;
    if (captcha !== undefined) this.captcha = captcha;
    if (code !== undefined) this.code = code;
    if (mfaTicket !== undefined) this.mfaTicket = mfaTicket;
  }
}

/** Phân loại lỗi từ status + body Discord. Captcha: Discord trả 400
 *  kèm captcha_sitekey/captcha_service trong body. */
export function classifyBoostError(status: number, json: any): BoostApiError {
  const msg =
    (json && typeof json.message === "string" && json.message) ||
    `Discord trả HTTP ${status}`;
  const code = typeof json?.code === "number" && Number.isFinite(json.code) ? json.code : undefined;
  if (status === 429) {
    const ra = Number(json?.retry_after);
    const retryAfterMs = Number.isFinite(ra) && ra > 0 ? Math.ceil(ra * 1000) : undefined;
    return new BoostApiError(status, "rate_limited", `Bị giới hạn tốc độ (429): ${msg}`, retryAfterMs, undefined, code);
  }
  if (status === 401) {
    // Yêu cầu MFA (account BẬT 2FA làm thao tác nhạy cảm): Discord
    // trả 401 kèm "mfa" — dạng object có ticket (luồng thao tác)
    // hoặc mfa=true + ticket ở cấp cao nhất (dạng luồng đăng nhập),
    // mã lỗi 60003 là mã "two factor required" đi kèm. PHẢI bắt
    // TRƯỚC nhánh unauthorized thường: đây KHÔNG phải token chết —
    // nộp mã TOTP + vé vào /auth/mfa/totp là đi tiếp được (tầng
    // boost.ts tự giải khi token có khoá 2FA trong kho).
    const mfaObj = json?.mfa && typeof json.mfa === "object" ? json.mfa : null;
    const ticket =
      (typeof mfaObj?.ticket === "string" && mfaObj.ticket) ||
      (json?.mfa === true && typeof json?.ticket === "string" && json.ticket) ||
      undefined;
    if (ticket || code === 60003) {
      return new BoostApiError(status, "mfa_required", `Discord yêu cầu xác thực 2FA (MFA) cho thao tác này: ${msg}`, undefined, undefined, code, ticket);
    }
    return new BoostApiError(status, "unauthorized", `Token không hợp lệ / đã hết hạn (401): ${msg}`, undefined, undefined, code);
  }
  if (status === 400 && json && (json.captcha_sitekey || json.captcha_service || json.captcha_rqdata)) {
    return new BoostApiError(status, "captcha", `Discord yêu cầu captcha khi join: ${msg}`, undefined, {
      sitekey: typeof json.captcha_sitekey === "string" ? json.captcha_sitekey : undefined,
      rqdata: typeof json.captcha_rqdata === "string" ? json.captcha_rqdata : undefined,
      rqtoken: typeof json.captcha_rqtoken === "string" ? json.captcha_rqtoken : undefined,
      sessionId: typeof json.captcha_session_id === "string" ? json.captcha_session_id : undefined,
      service: typeof json.captcha_service === "string" ? json.captcha_service : undefined,
    }, code);
  }
  // Mã 30013 (Maximum number of guilds): tài khoản đã join đủ 100
  //  server — KHÔNG phải token chết (port từ ERROR_MAP của bộ code
  //  mẫu boost-backend, đối chiếu worker.py: tài khoản "full" +
  //  cooldown dài, giữ token). Executor xử lý riêng theo kind này.
  if (code === 30013) {
    return new BoostApiError(status, "max_guilds", `Tài khoản đã tham gia tối đa số server cho phép (mã 30013): ${msg}`, undefined, undefined, code);
  }
  // Mã 20001/20002 (port ERROR_MAP bộ code mẫu): lỗi ở SLOT boost,
  //  không phải ở token — 20001 slot không hợp lệ, 20002 boost đã
  //  được dùng. Executor ghi sự kiện riêng, không đánh chết token.
  if (code === 20001 || code === 20002) {
    const meaning = code === 20001 ? "slot boost không hợp lệ" : "boost của slot này đã được dùng";
    return new BoostApiError(status, "slot_invalid", `Lỗi slot boost (mã ${code} — ${meaning}): ${msg}`, undefined, undefined, code);
  }
  if (status === 404) return new BoostApiError(status, "not_found", `Không tìm thấy (404): ${msg}`, undefined, undefined, code);
  if (status === 400) return new BoostApiError(status, "bad_request", `Yêu cầu bị từ chối (400): ${msg}`, undefined, undefined, code);
  // Nhóm còn lại (403/5xx/...): GIỮ status + mã Discord trong message
  // — bản cũ chỉ giữ message trần ("Unknown Message") làm mất bằng
  // chứng chẩn đoán (vụ job #8 phải mò lại từ journal mới biết là
  // HTTP 403 mã 10008).
  return new BoostApiError(status, "other", `Discord trả HTTP ${status}${code !== undefined ? ` (mã ${code})` : ""}: ${msg}`, undefined, undefined, code);
}

/* ── Hồ sơ client theo token (chống gắn cờ — phần làm được) ───────
 *  Mỗi token luôn xuất hiện với MỘT danh tính client Discord nhất
 *  quán: User-Agent + X-Super-Properties (base64 JSON đúng định dạng
 *  client desktop thật) + locale/timezone. Danh tính được suy xác
 *  định (deterministic) từ chính token — cùng một token luôn ra cùng
 *  một hồ sơ ở mọi lần gọi, các token khác nhau rải vào vài biến thể
 *  Chrome/OS phổ biến. Đây là phần kỹ thuật làm được và kiểm chứng
 *  được bằng test; nó KHÔNG đảm bảo Discord không gắn cờ (không ai
 *  ngoài Discord kiểm chứng được điều đó). */

export interface BoostClientProfile {
  userAgent: string;
  /** Giá trị header X-Super-Properties (base64 của JSON hồ sơ client). */
  superProperties: string;
  locale: string;
  timezone: string;
  buildNumber: number;
}

/** Biến thể client theo token. RÀ LẠI 2026-11-29 (Tín chốt "nâng
 *  UA lên Chrome hiện hành cho khớp hẳn"): Chrome stable hiện hành
 *  tra từ API versionhistory CHÍNH THỨC của Google = 159.0.8154.34
 *  (rollout từ 2026-11-24; hai bản liền trước 158.0.8127.90 và
 *  157.0.8103.81). NHƯNG UA không được chạy trước vân tay TLS:
 *  node-tls-client 2.2.1 (bản npm mới nhất của chính thư viện) chỉ
 *  có profile THẬT tới chrome_154 — nên dải biến thể bám đúng ba
 *  profile TLS mới nhất CÓ THẬT (154/152/150), mỗi UA khớp 1-1 với
 *  profile TLS của chính nó (xem tlsProfileForUserAgent). Độ lệch
 *  còn lại so với Chrome stable: biến thể cao nhất 154 lệch 5 bản
 *  major so với 159 — đó là trần của thư viện, không bịa profile
 *  159 không tồn tại. Khi tls-client có profile mới hơn, dời dải
 *  này lên theo (và cập nhật test mục 16). */
const CLIENT_VARIANTS: { ua: string; browserVersion: string; os: string; osVersion: string }[] = [
  {
    ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36",
    browserVersion: "154.0.0.0",
    os: "Windows",
    osVersion: "10",
  },
  {
    ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36",
    browserVersion: "152.0.0.0",
    os: "Windows",
    osVersion: "10",
  },
  {
    ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36",
    browserVersion: "150.0.0.0",
    os: "Windows",
    osVersion: "10",
  },
  {
    ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36",
    browserVersion: "154.0.0.0",
    os: "Mac OS X",
    osVersion: "10.15.7",
  },
];

/** Băm FNV-1a đơn giản — chỉ để chọn biến thể client ổn định theo token. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Build number của client web Discord HIỆN HÀNH — tra từ chính
 *  trang https://discord.com/app (window.GLOBAL_ENV.BUILD_NUMBER)
 *  ngày 2026-11-29: "681709" (bản dựng BUILT_AT 1795767533311).
 *  Mọi token dùng CHUNG một số build hiện hành này: bản cũ bịa số
 *  quanh 340000 theo từng token (build của ~2023) — tài liệu chẩn
 *  đoán join-403 nhấn mạnh build cũ trong X-Super-Properties là
 *  bị gắn cờ ngay. Discord đổi build theo đợt phát hành web nên
 *  số này cần được tra lại định kỳ từ cùng nguồn trên. */
export const CURRENT_CLIENT_BUILD_NUMBER = 681709;

/* ── TỰ DÒ BUILD NUMBER (port từ bộ code mẫu boost-backend,
 *  discord_api.py fetch_build_number — Tín duyệt 2026-11-28) ────
 *  Số ghim tay ở trên chỉ là MỐC ĐÃ KIỂM CHỨNG để khởi động. Khi
 *  hệ chạy, build number được tự làm mới: GET discord.com/app qua
 *  đúng transport/proxy như request thường, regex "buildNumber"
 *  trong HTML; HTML không có thì quét tiếp các file JS assets đầu
 *  tiên (tối đa 8 file như code mẫu). Dò được số MỚI KHÁC số đang
 *  dùng → dùng số mới + log cảnh báo rõ. Dò hỏng/không ra → GIỮ
 *  NGUYÊN số đang dùng (khởi đầu là 681709 đã kiểm chứng) — tuyệt
 *  đối không rơi về số bịa kiểu fallback 350000 của code mẫu.
 *  Cache: mỗi tiến trình chỉ dò lại tối đa 1 lần/giờ (kể cả lần dò
 *  hỏng, tránh dội discord.com). Ngoài đường dò chủ động, mọi lượt
 *  tải trang khởi tạo phiên web cũng tranh thủ đọc build number
 *  ngay trên HTML vừa tải (noteDiscordBuildNumber). */
const BUILD_NUMBER_TTL_MS = 3_600_000;
const buildNumberState = {
  value: CURRENT_CLIENT_BUILD_NUMBER,
  attemptedAt: 0,
  inflight: null as Promise<number> | null,
};

/** Build number ĐANG dùng cho hồ sơ client (số tự dò mới nhất,
 *  hoặc số ghim đã kiểm chứng khi chưa dò được). */
export function currentBuildNumber(): number {
  return buildNumberState.value;
}

/** Trạng thái dò build number — cho test + chẩn đoán. */
export function getDiscordBuildNumberState(): { pinned: number; current: number; attemptedAt: number } {
  return { pinned: CURRENT_CLIENT_BUILD_NUMBER, current: buildNumberState.value, attemptedAt: buildNumberState.attemptedAt };
}

/** Đặt lại trạng thái dò (test dùng; production không gọi). */
export function clearDiscordBuildNumberCache(): void {
  buildNumberState.value = CURRENT_CLIENT_BUILD_NUMBER;
  buildNumberState.attemptedAt = 0;
  buildNumberState.inflight = null;
}

const BUILD_NUMBER_PATTERNS: RegExp[] = [
  /"buildNumber"\s*:\s*"?(\d{5,7})"?/,
  /"BUILD_NUMBER"\s*:\s*"(\d{5,7})"/,
  /BUILD_NUMBER\s*=\s*"(\d{5,7})"/,
  /buildNumber\s*=\s*"?(\d{5,7})"?/,
];

/** Trích build number từ HTML/JS của client Discord. Không thấy → null. */
export function parseDiscordBuildNumber(text: string | null | undefined): number | null {
  if (!text) return null;
  for (const pat of BUILD_NUMBER_PATTERNS) {
    const m = pat.exec(text);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

/** Nhận một build number vừa dò được: khác số đang dùng và hợp lệ
 *  → thay + log cảnh báo rõ. Trả true nếu đã thay. */
export function noteDiscordBuildNumber(candidate: number | null, source: string): boolean {
  if (!candidate || !Number.isFinite(candidate) || candidate <= 0) return false;
  if (candidate === buildNumberState.value) return false;
  const prev = buildNumberState.value;
  buildNumberState.value = candidate;
  console.warn(`[boost] Discord client build number MỚI: ${candidate} (đang dùng ${prev}) — nguồn dò: ${source}. Mọi request từ giờ dùng số mới.`);
  return true;
}

/** Dò build number chủ động qua transport cho trước (đúng cách
 *  code mẫu): GET /app → regex; trượt thì quét tối đa 8 file JS
 *  assets đầu tiên trong HTML. Cache 1 giờ theo tiến trình; lỗi
 *  mạng/không ra số → giữ nguyên số đang dùng, KHÔNG ném lỗi. */
export async function refreshDiscordBuildNumber(
  http: BoostHttpFn,
  opts: { proxy?: string | null; force?: boolean } = {},
): Promise<number> {
  const now = Date.now();
  if (!opts.force && buildNumberState.attemptedAt > 0 && now - buildNumberState.attemptedAt < BUILD_NUMBER_TTL_MS) {
    return buildNumberState.value;
  }
  if (buildNumberState.inflight) return buildNumberState.inflight;
  const p = (async (): Promise<number> => {
    buildNumberState.attemptedAt = Date.now();
    try {
      const page = await http({
        url: "https://discord.com/app",
        method: "GET",
        token: "",
        proxy: opts.proxy ?? null,
        noAuth: true,
        pageLoad: true,
        headers: { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" },
      });
      const html = page.text ?? "";
      const fromHtml = parseDiscordBuildNumber(html);
      if (fromHtml) {
        noteDiscordBuildNumber(fromHtml, "refresh /app");
        return buildNumberState.value;
      }
      const assets = [...html.matchAll(/src="(\/assets\/[A-Za-z0-9_\-]+\.js)"/g)].map((m) => m[1]).slice(0, 8);
      for (const a of assets) {
        try {
          const js = await http({
            url: `https://discord.com${a}`,
            method: "GET",
            token: "",
            proxy: opts.proxy ?? null,
            noAuth: true,
            pageLoad: true,
          });
          const found = parseDiscordBuildNumber(js.text);
          if (found) {
            noteDiscordBuildNumber(found, `refresh asset ${a}`);
            return buildNumberState.value;
          }
        } catch {
          /* file assets lỗi riêng lẻ — thử file kế tiếp như code mẫu */
        }
      }
      console.warn("[boost] Không dò được build number Discord từ /app + assets — giữ nguyên số đang dùng đã kiểm chứng.");
    } catch (e) {
      console.warn(`[boost] Dò build number Discord lỗi (${e instanceof Error ? e.message : String(e)}) — giữ nguyên số đang dùng đã kiểm chứng.`);
    }
    return buildNumberState.value;
  })();
  buildNumberState.inflight = p;
  try {
    return await p;
  } finally {
    if (buildNumberState.inflight === p) buildNumberState.inflight = null;
  }
}

export function clientProfileFor(token: string): BoostClientProfile {
  const v = CLIENT_VARIANTS[fnv1a(String(token || "")) % CLIENT_VARIANTS.length];
  const buildNumber = currentBuildNumber();
  const props = {
    os: v.os,
    browser: "Chrome",
    device: "",
    system_locale: "en-US",
    has_client_mods: false,
    browser_user_agent: v.ua,
    browser_version: v.browserVersion,
    os_version: v.osVersion,
    referrer: "",
    referring_domain: "",
    referrer_current: "",
    referring_domain_current: "",
    release_channel: "stable",
    client_build_number: buildNumber,
    client_event_source: null,
  };
  return {
    userAgent: v.ua,
    superProperties: Buffer.from(JSON.stringify(props), "utf8").toString("base64"),
    locale: "en-US",
    timezone: "America/New_York",
    buildNumber,
  };
}

/** Dựng X-Super-Properties cho một UA BẤT KỲ (không phải UA hồ sơ
 *  theo token): suy os/version từ chính chuỗi UA để UA header và
 *  browser_user_agent trong super-properties KHÔNG BAO GIỜ lệch
 *  nhau. Dùng cho lượt nộp lời giải captcha: nhà cung cấp giải có
 *  thể đã kiếm token bằng UA của riêng phiên giải (solve trả về UA
 *  đó và tài liệu bắt nộp lại đúng UA ấy) — bản cũ chỉ thay header
 *  User-Agent còn super-properties vẫn mang UA hồ sơ cũ → vân tay
 *  tự mâu thuẫn ngay trong cùng một request. */
export function superPropertiesForUa(ua: string, buildNumber: number): string {
  const chromeVer = ua.match(/Chrome\/([\d.]+)/)?.[1] || "154.0.0.0";
  let os = "Windows";
  let osVersion = "10";
  if (/Macintosh|Mac OS X/.test(ua)) {
    os = "Mac OS X";
    osVersion = ua.match(/Mac OS X ([\d_]+)/)?.[1]?.replace(/_/g, ".") || "10.15.7";
  } else if (/Linux/.test(ua) && !/Windows/.test(ua)) {
    os = "Linux";
    osVersion = "";
  }
  const props = {
    os,
    browser: "Chrome",
    device: "",
    system_locale: "en-US",
    has_client_mods: false,
    browser_user_agent: ua,
    browser_version: chromeVer,
    os_version: osVersion,
    referrer: "",
    referring_domain: "",
    referrer_current: "",
    referring_domain_current: "",
    release_channel: "stable",
    client_build_number: buildNumber,
    client_event_source: null,
  };
  return Buffer.from(JSON.stringify(props), "utf8").toString("base64");
}

/** Bộ header danh tính client cho một token — client Discord nào
 *  cũng gửi kèm các header này ở mọi request API. `uaOverride` (UA
 *  phiên giải captcha trả về) thì super-properties được dựng LẠI
 *  theo đúng UA đó (build number giữ theo token) để danh tính
 *  trong request luôn tự nhất quán. */
export function clientHeadersFor(token: string, uaOverride?: string): Record<string, string> {
  const p = clientProfileFor(token);
  const ua = uaOverride && uaOverride.trim() ? uaOverride.trim() : p.userAgent;
  return {
    "User-Agent": ua,
    "X-Super-Properties": ua === p.userAgent ? p.superProperties : superPropertiesForUa(ua, p.buildNumber),
    "X-Discord-Locale": p.locale,
    "X-Discord-Timezone": p.timezone,
    "Accept-Language": "en-US,en;q=0.9",
    // Request XHR của client web luôn mang Origin + Referer của
    // trang discord.com (chẩn đoán join-403 2026-11-28: thiếu hai
    // header này là một dấu hiệu "không phải trình duyệt" nữa).
    Origin: "https://discord.com",
    Referer: "https://discord.com/channels/@me",
  };
}

/** Transport mặc định: fetch toàn cục; proxy riêng của token đi qua
 *  undici dispatcher theo scheme (http/https → ProxyAgent; socks5 →
 *  Agent connector SOCKS trên gói `socks` — xem boost-proxy.ts).
 *  Nạp động, lỗi nạp → đi thẳng, không chết tiến trình. Node 24:
 *  fetch là undici nên init.dispatcher hợp lệ. */
let proxyAgentCache: Map<string, unknown> | null = null;
export async function proxyDispatcherFor(proxy?: string | null): Promise<unknown | undefined> {
  if (!proxy) return undefined;
  try {
    if (!proxyAgentCache) proxyAgentCache = new Map();
    if (!proxyAgentCache.has(proxy)) {
      proxyAgentCache.set(proxy, await createBoostProxyDispatcher(proxy));
    }
    return proxyAgentCache.get(proxy);
  } catch {
    return undefined;
  }
}

async function dispatcherFor(proxy?: string | null): Promise<unknown | undefined> {
  return proxyDispatcherFor(proxy);
}

export const defaultBoostHttp: BoostHttpFn = async (req) => {
  const dispatcher = await dispatcherFor(req.proxy);
  let res: Response;
  try {
    res = await fetch(req.url, {
      method: req.method,
      headers: {
        ...(req.noAuth ? {} : { Authorization: req.token }),
        "Content-Type": "application/json",
        ...clientHeadersFor(req.token),
        ...(req.headers ?? {}),
      },
      body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
      ...(dispatcher ? ({ dispatcher } as any) : {}),
    } as RequestInit);
  } catch (e) {
    throw new BoostApiError(0, "network", `Lỗi mạng khi gọi Discord: ${e instanceof Error ? e.message : String(e)}`);
  }
  let text = "";
  try {
    text = await res.text();
  } catch {
    text = "";
  }
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  let setCookie: string[] | undefined;
  try {
    const sc = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    if (sc.length) setCookie = sc.map((c) => String(c).split(";")[0].trim()).filter(Boolean);
  } catch {
    setCookie = undefined;
  }
  return { status: res.status, json, ...(setCookie ? { setCookie } : {}), ...(text ? { text } : {}) };
};

function unwrap<T>(r: BoostHttpResponse, pick: (json: any) => T): T {
  if (r.status < 200 || r.status >= 300) throw classifyBoostError(r.status, r.json);
  return pick(r.json);
}

/** Chuẩn hoá mảng slot thô của Discord về dạng gọn. Slot đang áp ở
 *  guild có trường premium_guild_subscription.guild_id; chấp nhận thêm
 *  vài biến thể tên trường để bền với thay đổi phía Discord. */
export function normalizeSlots(raw: any): BoostSlot[] {
  if (!Array.isArray(raw)) return [];
  const out: BoostSlot[] = [];
  for (const s of raw) {
    if (!s || s.id == null) continue;
    const sub = s.premium_guild_subscription ?? s.premiumGuildSubscription ?? null;
    const usedGuildId =
      (sub && (sub.guild_id ?? sub.guildId) ? String(sub.guild_id ?? sub.guildId) : null) ||
      (s.used_guild_id ? String(s.used_guild_id) : null);
    out.push({
      id: String(s.id),
      usedGuildId,
      cooldownEndsAt: s.cooldown_ends_at ?? s.cooldownEndsAt ?? null,
      subscriptionId: sub && sub.id != null ? String(sub.id) : null,
    });
  }
  return out;
}

/** Một guild mà account token đang là thành viên (GET
 *  /users/@me/guilds) — dùng để gắn TÊN server cho các slot đang
 *  boost khi kiểm tra token (slot API chỉ trả guild_id). */
export interface BoostGuild {
  id: string;
  name: string;
  /** Còn chờ qua cổng xác minh thành viên (membership screening)
   *  của server — guild object của /users/@me/guilds mang cờ này;
   *  còn pending thì CHƯA boost được, phải nộp form xác minh. */
  pending?: boolean;
}

/** Chuẩn hoá mảng guild thô của Discord về {id, name, pending} gọn. */
export function normalizeGuilds(raw: any): BoostGuild[] {
  if (!Array.isArray(raw)) return [];
  const out: BoostGuild[] = [];
  for (const g of raw) {
    if (!g || g.id == null) continue;
    out.push({ id: String(g.id), name: g.name ? String(g.name) : "", pending: g.pending === true });
  }
  return out;
}

/** Một trường trong form xác minh thành viên (membership
 *  screening) của server — GET /guilds/{id}/member-verification. */
export interface BoostVerificationField {
  fieldType: string;
  label: string;
  required: boolean;
  /** Lựa chọn sẵn (field MULTIPLE_CHOICE) — chỉ để đọc/đánh giá,
   *  hệ KHÔNG tự chọn đáp án thay người dùng. */
  values: string[];
}

export interface BoostMemberVerificationForm {
  /** Chuỗi version của form — BẮT BUỘC nộp lại nguyên vẹn khi POST. */
  version: string;
  fields: BoostVerificationField[];
}

/** Chuẩn hoá form xác minh thô của Discord. */
export function normalizeMemberVerification(raw: any): BoostMemberVerificationForm {
  const fields: BoostVerificationField[] = [];
  const arr = Array.isArray(raw?.form_fields) ? raw.form_fields : [];
  for (const f of arr) {
    if (!f || typeof f !== "object") continue;
    fields.push({
      fieldType: String((f as any).field_type || ""),
      label: String((f as any).label || ""),
      required: (f as any).required === true,
      values: Array.isArray((f as any).values) ? (f as any).values.map((v: unknown) => String(v)) : [],
    });
  }
  return { version: String(raw?.version ?? ""), fields };
}

/** Dựng thân POST /guilds/{id}/requests/@me TỪ form đã lấy — chỉ
 *  khi MỌI trường đều tự suy được: trường TERMS (đồng ý luật
 *  server) → response true; trường KHÔNG bắt buộc loại khác → bỏ
 *  qua không đáp. Gặp trường BẮT BUỘC cần nội dung người thật
 *  (TEXT_INPUT/PARAGRAPH/MULTIPLE_CHOICE/CHECKBOX...) → trả null:
 *  hệ KHÔNG bịa nội dung xác minh thay account. */
export function buildAutoVerificationBody(
  form: BoostMemberVerificationForm,
): { version: string; form_fields: Record<string, unknown>[] } | null {
  const out: Record<string, unknown>[] = [];
  for (const f of form.fields) {
    if (f.fieldType === "TERMS") {
      out.push({ field_type: f.fieldType, label: f.label, required: f.required, response: true });
      continue;
    }
    if (f.required) return null;
    // Trường không bắt buộc: nộp lại định danh trường, không đáp án.
    out.push({ field_type: f.fieldType, label: f.label, required: f.required });
  }
  return { version: form.version, form_fields: out };
}

/** Tách mã invite từ link đầy đủ hoặc mã trần. Trả null nếu rác. */
export function parseInvite(input: string): { code: string; url: string } | null {
  const raw = String(input || "").trim();
  if (!raw) return null;
  const m =
    raw.match(/(?:discord\.gg\/|discord\.com\/invite\/|discordapp\.com\/invite\/)([A-Za-z0-9-]+)/i) ||
    raw.match(/^([A-Za-z0-9-]{2,64})$/);
  if (!m) return null;
  const code = m[1];
  if (!code || code.length < 2) return null;
  return { code, url: `https://discord.gg/${code}` };
}

/** Lời giải captcha để thử lại join: key do nhà cung cấp giải trả về
 *  + NGUYÊN dữ kiện của thử thách gốc (rqtoken + rqdata +
 *  sessionId) + User-Agent mà nhà cung cấp đã dùng khi giải
 *  (NoneCap yêu cầu dùng lại UA này khi nộp lời giải). */
export interface BoostCaptchaSolution {
  key: string;
  rqtoken?: string;
  rqdata?: string;
  sessionId?: string;
  userAgent?: string;
}

export interface BoostDiscordClient {
  me(token: string, proxy?: string | null): Promise<BoostMe>;
  slots(token: string, proxy?: string | null): Promise<BoostSlot[]>;
  /** Guild account đang là thành viên — để đối chiếu tên server
   *  cho slot đang boost khi kiểm tra (không dùng trong đường chạy). */
  guilds(token: string, proxy?: string | null): Promise<BoostGuild[]>;
  /** Form xác minh thành viên của server (membership screening):
   *  GET /guilds/{id}/member-verification. */
  memberVerification(token: string, guildId: string, proxy?: string | null): Promise<BoostMemberVerificationForm>;
  /** Nộp form xác minh: POST /guilds/{id}/requests/@me với đúng
   *  version + form_fields của form vừa lấy. */
  submitMemberVerification(
    token: string,
    guildId: string,
    body: { version: string; form_fields: Record<string, unknown>[] },
    proxy?: string | null,
  ): Promise<void>;
  /** Hoàn thành thử thách MFA: POST /auth/mfa/totp với vé Discord
   *  đã phát (trong lỗi mfa_required) + mã TOTP hiện tại của
   *  account → trả MFA token ngắn hạn. Nơi gọi NHỚ MFA token bằng
   *  rememberBoostMfaToken để client tự gắn header ở các request
   *  sau. Mã sai/hết hạn → Discord từ chối → BoostApiError như
   *  thường (không tự thử lại ở tầng này). */
  completeMfa(token: string, ticket: string, code: string, proxy?: string | null): Promise<string>;
  invitePreview(token: string, code: string, proxy?: string | null): Promise<{ guildId: string | null; guildName: string | null }>;
  /** sessionId: id phiên GATEWAY đang mở của chính token (client
   *  Discord thật luôn accept invite trong một phiên gateway và
   *  gửi kèm session_id trong thân POST — REST trần không có).
   *  Có thì thân join là { session_id }, không thì {} như cũ. */
  join(token: string, code: string, proxy?: string | null, captcha?: BoostCaptchaSolution, sessionId?: string): Promise<{ guildId: string | null; guildName: string | null }>;
  applyBoost(token: string, guildId: string, slotId: string, proxy?: string | null): Promise<void>;
  /** Gỡ một boost khỏi guild: DELETE route client
   *  /guilds/{guild}/premium/subscriptions/{subscriptionId} — trong
   *  đó subscriptionId là id của premium_guild_subscription (không
   *  phải slot id). Sau khi gỡ, slot về trạng thái trống + dính
   *  cooldown 7 ngày (cooldown_ends_at ở lần đọc slots kế tiếp). */
  removeBoost(token: string, guildId: string, subscriptionId: string, proxy?: string | null): Promise<void>;
  updateProfile(token: string, patch: BoostProfilePatch, proxy?: string | null): Promise<BoostProfileFieldResult[]>;
}

/* ── Phiên web theo token (gói ngữ cảnh nhất quán 2026-11-29) ────
 *  Client Discord web thật KHÔNG bao giờ gọi API "trần": trình
 *  duyệt tải trang trước (Discord đặt cookie __dcfduid/__sdcfduid),
 *  lấy fingerprint từ GET /api/v9/experiments rồi mang X-Fingerprint
 *  + Cookie theo MỌI request API sau đó. Bản cũ của hệ không có cả
 *  hai — một khác biệt ngữ cảnh cụ thể mà nghiên cứu sau vụ job #8
 *  chỉ ra. Khối này khởi tạo phiên web cho TỪNG token (qua đúng
 *  proxy đã gán cho token), lưu đệm theo token+proxy với TTL, và
 *  client gắn header phiên vào mọi request API của token đó.
 *  Khởi tạo THẤT BẠI (mạng/proxy/Discord đổi dạng) → bỏ qua êm:
 *  request vẫn đi như cũ không có header phiên — phiên web là lớp
 *  ngữ cảnh cộng thêm, không bao giờ được làm kẹt thao tác chính. */

export interface BoostWebSession {
  /** Giá trị header Cookie (chỉ gồm __dcfduid/__sdcfduid thu được). */
  cookieHeader: string | null;
  /** Giá trị header X-Fingerprint từ /api/v9/experiments. */
  fingerprint: string | null;
}

export interface BoostWebSessionOptions {
  /** Công tắc phiên web (đọc từ cấu hình — mặc định BẬT ở tầng lib/boost). */
  isEnabled: () => Promise<boolean> | boolean;
  /** TTL của phiên đã lưu đệm (ms) trước khi khởi tạo lại. */
  ttlMs: () => Promise<number> | number;
}

/** Sau khởi tạo lỗi/không thu được gì: nghỉ 60s mới thử lại cho
 *  token đó — tránh mọi request API đều dội thêm 2 lượt tải trang. */
const WEB_SESSION_RETRY_MS = 60_000;

const webSessionCache = new Map<string, { session: BoostWebSession | null; expiresAt: number }>();
const webSessionInflight = new Map<string, Promise<BoostWebSession | null>>();

function webSessionKey(token: string, proxy?: string | null): string {
  return `${createHash("sha256").update(String(token || "")).digest("hex")}|${proxy || ""}`;
}

/** Xoá đệm phiên web (test + khi cần ép khởi tạo lại). */
export function clearBoostWebSessionCache(): void {
  webSessionCache.clear();
  webSessionInflight.clear();
}

/** Trích đúng 2 cookie phiên của Discord từ danh sách set-cookie
 *  (bỏ mọi cookie khác — chỉ hai cookie này là danh tính phiên web
 *  mà client thật mang theo). */
export function pickDiscordSessionCookies(setCookie: string[] | undefined): string | null {
  if (!setCookie?.length) return null;
  const wanted = new Map<string, string>();
  for (const raw of setCookie) {
    const pair = String(raw).split(";")[0].trim();
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    if (name === "__dcfduid" || name === "__sdcfduid") wanted.set(name, pair.slice(eq + 1).trim());
  }
  if (!wanted.size) return null;
  return [...wanted.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

/** Header phiên web gắn vào request API (rỗng khi phiên không có
 *  dữ kiện nào). */
export function webSessionHeaders(session: BoostWebSession | null): Record<string, string> {
  if (!session) return {};
  const out: Record<string, string> = {};
  if (session.cookieHeader) out["Cookie"] = session.cookieHeader;
  if (session.fingerprint) out["X-Fingerprint"] = session.fingerprint;
  return out;
}

/** Khởi tạo phiên web cho một token: tải trang (thu cookie) rồi lấy
 *  fingerprint — cả hai lượt đều qua proxy của token và mang hồ sơ
 *  client theo token, KHÔNG mang Authorization (đúng trình tự
 *  bootstrap của trình duyệt). Mọi lỗi → null (bỏ qua êm). */
async function fetchBoostWebSession(http: BoostHttpFn, token: string, proxy?: string | null): Promise<BoostWebSession | null> {
  try {
    const identity = clientHeadersFor(token);
    let cookieHeader: string | null = null;
    try {
      const page = await http({
        url: "https://discord.com/app",
        method: "GET",
        token,
        proxy,
        noAuth: true,
        pageLoad: true,
        headers: { ...identity, Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" },
      });
      cookieHeader = pickDiscordSessionCookies(page.setCookie);
      // Tranh thủ chính HTML vừa tải: build number hiện hành của
      // client Discord nằm ngay trong trang này — cập nhật số đang
      // dùng cho các hồ sơ dựng sau đó (không tốn thêm request).
      if (page.text) noteDiscordBuildNumber(parseDiscordBuildNumber(page.text), "phiên web /app");
    } catch {
      cookieHeader = null;
    }
    let fingerprint: string | null = null;
    try {
      const exp = await http({
        url: `${BOOST_API_BASE}/experiments`,
        method: "GET",
        token,
        proxy,
        noAuth: true,
        headers: { ...identity, ...(cookieHeader ? { Cookie: cookieHeader } : {}) },
      });
      if (exp.status >= 200 && exp.status < 300 && typeof exp.json?.fingerprint === "string" && exp.json.fingerprint) {
        fingerprint = exp.json.fingerprint;
      }
    } catch {
      fingerprint = null;
    }
    if (!cookieHeader && !fingerprint) return null;
    return { cookieHeader, fingerprint };
  } catch {
    return null;
  }
}

/** Đảm bảo phiên web của token còn hạn: còn đệm thì dùng lại (không
 *  đọc cấu hình, không gọi mạng); hết đệm mới hỏi công tắc + khởi
 *  tạo lại. Tắt trong cấu hình → trả null và đệm ngắn 60s để không
 *  hỏi lại liên tục. */
export async function ensureBoostWebSession(
  http: BoostHttpFn,
  token: string,
  proxy: string | null | undefined,
  opts: BoostWebSessionOptions,
): Promise<BoostWebSession | null> {
  const key = webSessionKey(token, proxy);
  const now = Date.now();
  const cached = webSessionCache.get(key);
  if (cached && cached.expiresAt > now) return cached.session;
  const inflight = webSessionInflight.get(key);
  if (inflight) return inflight;
  const p = (async (): Promise<BoostWebSession | null> => {
    try {
      let enabled = false;
      try {
        enabled = !!(await opts.isEnabled());
      } catch {
        enabled = false;
      }
      if (!enabled) {
        webSessionCache.set(key, { session: null, expiresAt: Date.now() + WEB_SESSION_RETRY_MS });
        return null;
      }
      const session = await fetchBoostWebSession(http, token, proxy);
      let ttl = WEB_SESSION_RETRY_MS;
      if (session) {
        try {
          const t = Number(await opts.ttlMs());
          ttl = Number.isFinite(t) && t > 0 ? t : WEB_SESSION_RETRY_MS;
        } catch {
          ttl = WEB_SESSION_RETRY_MS;
        }
      }
      webSessionCache.set(key, { session, expiresAt: Date.now() + ttl });
      return session;
    } finally {
      webSessionInflight.delete(key);
    }
  })();
  webSessionInflight.set(key, p);
  return p;
}

/* ── MFA token theo token (tự giải 2FA) ──────────────────────────
 *  Khi Discord đòi MFA (401 + vé), tầng boost.ts lấy mã TOTP từ
 *  khoá 2FA của CHÍNH token đó (lib/boost-2fa) rồi gọi
 *  client.completeMfa(vé, mã) → Discord trả một MFA token ngắn
 *  hạn. MFA token được NHỚ tại đây (khoá bằng hash của user token,
 *  TTL 5 phút) và client tự gắn header X-Discord-MFA-Token vào
 *  MỌI request sau đó của token — đúng cách client Discord thật
 *  mang MFA token trong phiên sau khi qua cửa 2FA. Hết TTL thì
 *  lượt gọi kế tiếp lại nhận 401 MFA và quy trình lặp lại từ đầu.
 *  MFA token KHÔNG ghi log, không rời khỏi tiến trình. */
const MFA_TOKEN_TTL_MS = 5 * 60_000;
const mfaTokenCache = new Map<string, { token: string; expiresAt: number }>();

function mfaCacheKey(rawToken: string): string {
  return createHash("sha256").update(String(rawToken || "")).digest("hex");
}

/** Nhớ MFA token vừa hoàn thành cho một user token (TTL 5 phút). */
export function rememberBoostMfaToken(rawToken: string, mfaToken: string): void {
  if (!rawToken || !mfaToken) return;
  mfaTokenCache.set(mfaCacheKey(rawToken), { token: mfaToken, expiresAt: Date.now() + MFA_TOKEN_TTL_MS });
}

/** MFA token còn hạn của một user token (null = chưa có/hết hạn). */
export function boostMfaTokenFor(rawToken: string): string | null {
  const hit = mfaTokenCache.get(mfaCacheKey(rawToken));
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    mfaTokenCache.delete(mfaCacheKey(rawToken));
    return null;
  }
  return hit.token;
}

/** Xoá đệm MFA token (test + khi cần ép giải lại từ đầu). */
export function clearBoostMfaTokenCache(): void {
  mfaTokenCache.clear();
}

export function createBoostDiscordClient(
  http: BoostHttpFn = defaultBoostHttp,
  opts: { webSession?: BoostWebSessionOptions } = {},
): BoostDiscordClient {
  const call = async (method: string, path: string, token: string, proxy?: string | null, body?: unknown, extraHeaders?: Record<string, string>) => {
    // Phiên web theo token (khi client được cấu hình): khởi tạo lười
    // ở request API đầu tiên của token, gắn Cookie + X-Fingerprint
    // vào MỌI request sau đó. Header riêng của từng thao tác (captcha)
    // luôn thắng khi trùng khoá.
    const session = opts.webSession ? await ensureBoostWebSession(http, token, proxy, opts.webSession) : null;
    // MFA token đã hoàn thành của token này (nếu còn hạn) đi kèm
    // mọi request — xem khối MFA token ở trên.
    const mfaToken = boostMfaTokenFor(token);
    return http({
      url: `${BOOST_API_BASE}${path}`,
      method,
      token,
      proxy,
      body,
      headers: {
        ...clientHeadersFor(token),
        ...webSessionHeaders(session),
        ...(mfaToken ? { "X-Discord-MFA-Token": mfaToken } : {}),
        ...(extraHeaders ?? {}),
      },
    });
  };
  return {
    async me(token, proxy) {
      const r = await call("GET", "/users/@me", token, proxy);
      return unwrap(r, (j) => ({
        id: String(j?.id ?? ""),
        username: String(j?.username ?? ""),
        premiumType: Number(j?.premium_type ?? 0) || 0,
      }));
    },
    async slots(token, proxy) {
      const r = await call("GET", "/users/@me/guilds/premium/subscription-slots", token, proxy);
      return unwrap(r, (j) => normalizeSlots(j));
    },
    async guilds(token, proxy) {
      const r = await call("GET", "/users/@me/guilds", token, proxy);
      return unwrap(r, (j) => normalizeGuilds(j));
    },
    async memberVerification(token, guildId, proxy) {
      const r = await call("GET", `/guilds/${encodeURIComponent(guildId)}/member-verification`, token, proxy);
      return unwrap(r, (j) => normalizeMemberVerification(j));
    },
    async submitMemberVerification(token, guildId, body, proxy) {
      const r = await call("POST", `/guilds/${encodeURIComponent(guildId)}/requests/@me`, token, proxy, body);
      return unwrap(r, () => undefined);
    },
    async completeMfa(token, ticket, code, proxy) {
      const r = await call("POST", "/auth/mfa/totp", token, proxy, { code, ticket });
      if (r.status < 200 || r.status >= 300 || typeof r.json?.token !== "string" || !r.json.token) {
        throw classifyBoostError(r.status, r.json);
      }
      return r.json.token as string;
    },
    async invitePreview(token, code, proxy) {
      const r = await call("GET", `/invites/${encodeURIComponent(code)}?with_counts=true`, token, proxy);
      return unwrap(r, (j) => ({
        guildId: j?.guild?.id ? String(j.guild.id) : null,
        guildName: j?.guild?.name ? String(j.guild.name) : null,
      }));
    },
    async join(token, code, proxy, captcha, sessionId) {
      // Thử lại sau captcha: theo Discord Userdoccers (CAPTCHA
      // Handling), lời giải đi vào header X-Captcha-Key và MỌI
      // trường thử thách Discord đã phát đều PHẢI nộp lại bằng
      // header tương ứng khi có mặt: X-Captcha-Rqtoken,
      // X-Captcha-Rqdata, X-Captcha-Session-Id. Bản cũ chỉ nộp
      // Key + Rqtoken → lượt thử lại mất liên kết với phiên/rqdata
      // của thử thách (nghi phạm chính của lỗi 403/10008 ở job #8).
      // UA của lần thử lại = UA nhà cung cấp giải đã dùng (lời
      // giải gắn với UA đó) và super-properties dựng lại theo đúng
      // UA ấy qua clientHeadersFor(token, ua) — không để UA header
      // và vân tay client lệch nhau trong cùng request.
      const headers: Record<string, string> = {};
      if (captcha?.key) {
        headers["X-Captcha-Key"] = captcha.key;
        if (captcha.rqtoken) headers["X-Captcha-Rqtoken"] = captcha.rqtoken;
        if (captcha.rqdata) headers["X-Captcha-Rqdata"] = captcha.rqdata;
        if (captcha.sessionId) headers["X-Captcha-Session-Id"] = captcha.sessionId;
        Object.assign(headers, clientHeadersFor(token, captcha.userAgent));
      }
      const r = await call("POST", `/invites/${encodeURIComponent(code)}`, token, proxy, sessionId ? { session_id: sessionId } : {}, headers);
      return unwrap(r, (j) => ({
        guildId: j?.guild?.id ? String(j.guild.id) : null,
        guildName: j?.guild?.name ? String(j.guild.name) : null,
      }));
    },
    async applyBoost(token, guildId, slotId, proxy) {
      const r = await call(
        "PUT",
        `/users/@me/guilds/${encodeURIComponent(guildId)}/premium/subscription-slots/${encodeURIComponent(slotId)}`,
        token,
        proxy,
        {},
      );
      unwrap(r, () => undefined);
    },
    async removeBoost(token, guildId, subscriptionId, proxy) {
      const r = await call(
        "DELETE",
        `/guilds/${encodeURIComponent(guildId)}/premium/subscriptions/${encodeURIComponent(subscriptionId)}`,
        token,
        proxy,
      );
      unwrap(r, () => undefined);
    },
    async updateProfile(token, patch, proxy) {
      const requested = (Object.keys(PROFILE_API_FIELD) as BoostProfileField[]).filter(
        (field) => profilePatchValue(patch, field) !== undefined,
      );
      const results: BoostProfileFieldResult[] = [];
      const patchFields = async (fields: BoostProfileField[]): Promise<void> => {
        const r = await call("PATCH", "/users/@me", token, proxy, buildBoostProfileBody(patch, fields));
        if (r.status < 200 || r.status >= 300) {
          const err = classifyBoostError(r.status, r.json) as BoostApiError & {
            fieldErrors?: Partial<Record<BoostProfileField, string>>;
          };
          // Giữ lý do THEO TRƯỜNG Discord trả (vd username: "Password
          // is required…") để caller ghi đúng trường bị từ chối.
          err.fieldErrors = boostProfileFieldErrors(r.json);
          throw err;
        }
      };
      const applyOne = async (field: BoostProfileField): Promise<BoostProfileFieldResult> => {
        try {
          await patchFields([field]);
          return { field, ok: true };
        } catch (e) {
          const fieldMsg = (e as { fieldErrors?: Partial<Record<BoostProfileField, string>> })?.fieldErrors?.[field];
          const msg = fieldMsg || (e instanceof Error ? e.message : String(e));
          return { field, ok: false, error: msg.slice(0, 500) };
        }
      };

      // Username đi RIÊNG một PATCH: Discord có thể đòi mật khẩu/xác
      // minh cho riêng thay đổi này; thất bại của nó không được phép
      // làm hỏng global_name/avatar/bio ở PATCH còn lại.
      if (requested.includes("username")) results.push(await applyOne("username"));

      const rest = requested.filter((field) => field !== "username");
      if (rest.length) {
        try {
          await patchFields(rest);
          for (const field of rest) results.push({ field, ok: true });
        } catch (e) {
          // Lỗi validation 400 có thể chỉ thuộc 1 trường nhưng Discord
          // từ chối cả PATCH. Thử lại TỪNG trường để trường hợp lệ vẫn
          // áp được và lý do được ghi đúng trường. Lỗi 401/429/captcha/
          // mạng là lỗi chung — không gọi dồn thêm.
          if (e instanceof BoostApiError && e.kind === "bad_request") {
            for (const field of rest) results.push(await applyOne(field));
          } else {
            const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
            for (const field of rest) results.push({ field, ok: false, error: msg });
          }
        }
      }
      // Trả kết quả theo thứ tự hồ sơ chuẩn để UI/test đọc ổn định.
      const order: BoostProfileField[] = ["globalName", "avatar", "banner", "bio", "username"];
      return results.sort((a, b) => order.indexOf(a.field) - order.indexOf(b.field));
    },
  };
}

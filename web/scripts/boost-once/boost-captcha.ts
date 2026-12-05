/** HOOK GIẢI CAPTCHA cho tool Boost (mặc định TẮT — chỉ chạy khi chủ
 *  shop bật + dán API key trong trang Chạy boost → Cấu hình nâng cao).
 *
 *  Nhà cung cấp DUY NHẤT: NoneCap (nonecap.com/api-reference) —
 *  nhà chuyên hCaptcha mà API reference hiện hành còn liệt kê
 *  hcaptcha + hcaptcha_enterprise là LIVE. Hai nhà createTask từng
 *  đấu trước đó đã bị GỠ HẲN ngày 2026-11-28 theo lệnh Tín sau khi
 *  kiểm chứng cả hai đều đã ngừng hỗ trợ hCaptcha trong tài liệu
 *  hiện hành (một nhà chặn createTask hCaptcha theo chính sách, nhà
 *  còn lại không còn hCaptcha trong docs/spec sống) — không giữ
 *  driver, không giữ key, không giữ đường fallback nào tới chúng.
 *
 *  API native RIÊNG của NoneCap (không phải giao thức createTask):
 *   - POST https://api.nonecap.com/v1/solves với header
 *     "Authorization: Bearer nc_live_…" → solve object; thêm
 *     ?wait=N (1–90s) để call chặn tới trạng thái cuối; chưa cuối
 *     thì trả 202 → poll GET /v1/solves/{id}. Token P1_ chỉ bị tính
 *     credit khi solved; failed/cancelled/expired không bị trừ.
 *   - Body: type "hcaptcha_enterprise" khi có rqdata (trường
 *     "rqdata" native), "hcaptcha" khi không; sitekey, url,
 *     user_agent (UA trình duyệt đã tải trang), proxy (URL string —
 *     tài liệu khuyên nộp token từ CÙNG địa chỉ mạng đã solve trên
 *     sitekey enterprise → truyền proxy sticky của token khi có).
 *   - Solution: dùng ĐÚNG user_agent solve trả về khi nộp token
 *     (solve.user_agent — UA solve đã trình diện lúc kiếm token).
 *   - Lỗi: envelope { error: { code, message, param, request_id } };
 *     solve hỏng nằm trong Solve.error { code, reason, retryable }
 *     — reason "rqdata_rejected" (trong code challenge_not_loaded)
 *     nghĩa là rqdata bị hCaptcha bác: gửi lại NGUYÊN rqdata đó
 *     cũng hỏng y hệt → phải lấy thử thách MỚI (cờ freshChallenge
 *     trên CaptchaProviderError để executor xử lý).
 *   - GET /v1/me (Bearer) → credits_balance: nút kiểm tra key.
 *
 *  HTTP tiêm được (CaptchaHttpFn) để test bằng fixture — không test
 *  nào gọi nhà cung cấp thật. API key chỉ đi trong header
 *  Authorization tới api.nonecap.com; module KHÔNG log key/lời giải
 *  ở bất kỳ đâu. */

export interface CaptchaHttpRequest {
  url: string;
  method: string;
  body: unknown;
  /** Header phụ (NoneCap xác thực bằng "Authorization: Bearer …"). */
  headers?: Record<string, string>;
}
export interface CaptchaHttpResponse {
  status: number;
  json: any;
}
export type CaptchaHttpFn = (req: CaptchaHttpRequest) => Promise<CaptchaHttpResponse>;

export const defaultCaptchaHttp: CaptchaHttpFn = async (req) => {
  let res: Response;
  try {
    res = await fetch(req.url, {
      method: req.method,
      headers: { "Content-Type": "application/json", ...(req.headers ?? {}) },
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
    });
  } catch (e) {
    throw new Error(`Lỗi mạng khi gọi nhà cung cấp captcha: ${e instanceof Error ? e.message : String(e)}`);
  }
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
};

export interface CaptchaSolveInput {
  /** Sitekey động Discord trả trong thử thách (captcha_sitekey). */
  sitekey: string;
  /** rqdata enterprise của thử thách (captcha_rqdata) — có thì bắt buộc gửi kèm. */
  rqdata?: string;
  /** URL trang đích của thử thách — Discord dùng https://discord.com. */
  websiteUrl?: string;
  /** User-Agent mà Discord ĐÃ THẤY ở request bị chặn captcha (UA
   *  theo token). Gửi kèm rqdata thì BẮT BUỘC có userAgent và phải
   *  khớp UA đã dùng với trang đích. */
  userAgent?: string;
  /** hCaptcha ẩn (Discord luôn ẩn). Mặc định true. */
  isInvisible?: boolean;
  /** Proxy hiệu lực của token (URL string http://user:pass@host:port).
   *  Tài liệu NoneCap khuyên trên sitekey enterprise phải nộp token
   *  từ cùng địa chỉ mạng đã solve, nên solve chạy qua đúng proxy
   *  sticky của token. */
  proxy?: string | null;
}

export interface CaptchaSolveResult {
  /** Lời giải hCaptcha (đưa vào header X-Captcha-Key khi thử lại). */
  key: string;
  /** User-Agent nhà cung cấp đã dùng khi giải — nộp kèm lời giải. */
  userAgent?: string;
}

export interface CaptchaSolver {
  solve(input: CaptchaSolveInput): Promise<CaptchaSolveResult>;
}

export type CaptchaProviderId = "nonecap";

export const CAPTCHA_PROVIDER_LABELS: Record<CaptchaProviderId, string> = {
  nonecap: "NoneCap",
};

/** Lỗi DO NHÀ CUNG CẤP trả: mang mã gốc + mô tả gốc của NoneCap.
 *  `message` giữ mã gốc + mô tả gốc + hướng dẫn tiếng Việt nên lý
 *  do dừng job luôn đối chiếu được với tài liệu. Lỗi mạng/quá hạn
 *  poll KHÔNG dùng class này (Error thường). */
export class CaptchaProviderError extends Error {
  provider: CaptchaProviderId;
  code?: string;
  providerDescription?: string;
  /** Nhà cung cấp bác DỮ KIỆN THỬ THÁCH (NoneCap: reason
   *  rqdata_rejected) — dữ kiện này hết hạn/bị từ chối vĩnh viễn,
   *  gửi lại nguyên xi cũng hỏng; cách duy nhất là bỏ thử thách
   *  này, để Discord phát thử thách MỚI rồi giải lại. Executor
   *  (joinWithCaptcha) đọc cờ này để quay lại vòng lặp lấy thử
   *  thách mới thay vì dừng job ngay. */
  freshChallenge: boolean;
  constructor(
    provider: CaptchaProviderId,
    message: string,
    opts: { code?: string; description?: string; freshChallenge?: boolean } = {},
  ) {
    super(message);
    this.name = "CaptchaProviderError";
    this.provider = provider;
    this.code = opts.code;
    this.providerDescription = opts.description;
    this.freshChallenge = opts.freshChallenge === true;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Dịch mã lỗi NoneCap sang câu tiếng Việt có hướng xử lý, GIỮ mã
 *  gốc + mô tả gốc của nhà cung cấp. NoneCap có HAI tầng lỗi (tài
 *  liệu nonecap.com/api-reference): lỗi HTTP với envelope
 *  { error: { code, message } } (unauthorized, insufficient_credits,
 *  validation_error...) và lỗi SOLVE nằm trong Solve.error
 *  { code, reason, message } khi solve về trạng thái failed/expired
 *  (challenge_not_loaded, token_not_granted... kèm reason chi tiết
 *  như rqdata_rejected). */
export function noneCapErrorText(errorCode?: string, errorDescription?: string, reason?: string): string {
  const code = (errorCode || "").trim();
  const desc = (errorDescription || "").trim();
  const rsn = (reason || "").trim();
  const head = code || desc || "lỗi không rõ";
  const withDesc = code && desc ? `${code} — ${desc}` : head;
  const withReason = rsn ? `${withDesc} [reason: ${rsn}]` : withDesc;
  if (rsn === "rqdata_rejected") {
    return (
      `${withReason} (hCaptcha BÁC rqdata của thử thách này — dữ kiện đã cũ/không còn khớp. Hệ thống tự bỏ thử thách này, ` +
      `để Discord phát thử thách MỚI rồi giải lại bằng rqdata tươi; gửi lại nguyên rqdata cũ sẽ hỏng y hệt.)`
    );
  }
  if (rsn === "sitekey_not_served") {
    return `${withReason} (hCaptcha không nhận diện sitekey này — sitekey phải lấy nguyên vẹn từ thử thách Discord vừa trả.)`;
  }
  switch (code) {
    case "unauthorized":
      return `${withDesc} (Key NoneCap bị từ chối — key sai, đã bị thu hồi hoặc không tồn tại. Lấy đúng API key dạng nc_live_… trong dashboard NoneCap rồi dán lại ở Cấu hình nâng cao.)`;
    case "insufficient_credits":
      return `${withDesc} (Tài khoản NoneCap hết credit — tài khoản mới được tặng 1.300 credit miễn phí trong dashboard; hết thì nạp thêm rồi chạy tiếp job.)`;
    case "key_credit_limit_exceeded":
      return `${withDesc} (API key này đã chạm trần credit riêng của nó — nâng hoặc đặt lại giới hạn ở trang Keys trong dashboard NoneCap.)`;
    case "account_locked":
      return `${withDesc} (Tài khoản NoneCap bị KHOÁ — liên hệ support NoneCap để mở.)`;
    case "forbidden":
      return `${withDesc} (NoneCap từ chối quyền gọi (key thiếu scope hoặc địa chỉ mạng bị từ chối) — kiểm tra lại key/scope trong dashboard NoneCap.)`;
    case "validation_error":
    case "invalid_request":
      return `${withDesc} (Dữ kiện gửi NoneCap không hợp lệ — kiểm tra sitekey phải là sitekey Discord vừa trả, url và rqdata tươi của chính thử thách đó.)`;
    case "maintenance":
    case "sitekey_unavailable":
      return `${withDesc} (NoneCap đang bảo trì hoặc tạm dừng giải cho sitekey này — thử lại sau ít phút.)`;
    case "concurrency_limit_exceeded":
    case "rate_limited":
    case "rate_capped":
    case "sitekey_rate_limited":
    case "proxy_unavailable":
      return `${withDesc} (NoneCap đang giới hạn tốc độ/đồng thời cho tài khoản hoặc sitekey này — chờ ít phút rồi chạy tiếp job.)`;
    case "challenge_not_loaded":
      return `${withDesc} (hCaptcha không phát thử thách qua phiên giải này (thường do IP/proxy bị hCaptcha chê) — lần join sau Discord phát thử thách mới; nếu lặp lại nhiều lần, kiểm tra proxy của token.)`;
    case "token_not_granted":
      return `${withDesc} (Đã trả lời thử thách nhưng hCaptcha không cấp token — chạy lại job sau; lặp lại nhiều lần thì kiểm tra proxy của token.)`;
    case "challenge_expired":
    case "challenge_errored":
    case "expired":
      return `${withDesc} (Thử thách hết hạn hoặc bị hCaptcha huỷ giữa chừng — lần join sau sẽ có thử thách mới.)`;
    case "proxy_error":
      return `${withDesc} (Proxy của token không dùng được với NoneCap (không kết nối được hoặc bị hCaptcha từ chối IP) — kiểm tra/đổi proxy của token.)`;
    case "target_unreachable":
      return `${withDesc} (NoneCap không tải được trang đích — kiểm tra lại url thử thách.)`;
    case "vision_error":
      return `${withDesc} (NoneCap không giải được hình thử thách lần này — chạy lại job sau.)`;
    case "unsolvable_variant":
      return `${withDesc} (Định dạng thử thách này NoneCap CHƯA giải được — NoneCap là nhà giải duy nhất của hệ thống; chạy lại job sau, lần join sau Discord có thể phát định dạng khác.)`;
    case "capacity_exhausted":
      return `${withDesc} (NoneCap đang quá tải cho loại thử thách này — thử lại sau ít giây/phút.)`;
    case "internal_error":
      return `${withDesc} (Lỗi phía NoneCap — thử lại sau; nếu lặp lại, gửi kèm mã solve cho support NoneCap.)`;
    default:
      return withReason;
  }
}

const NONECAP_BASE = "https://api.nonecap.com";

/** Kiểm tra key NoneCap bằng GET /v1/me — CHỈ ĐỌC, không tạo solve,
 *  không tốn credit (nút "Kiểm tra key NoneCap" ở Cấu hình nâng
 *  cao). Thành công trả credits_balance (số credit còn lại). Key
 *  chỉ đi trong header Authorization tới api.nonecap.com; kết quả
 *  trả về KHÔNG chứa key. */
export async function checkNoneCapBalance(
  apiKey: string,
  http: CaptchaHttpFn = defaultCaptchaHttp,
): Promise<{ ok: true; balance: number } | { ok: false; message: string }> {
  if (!apiKey) return { ok: false, message: "Chưa có API key NoneCap để kiểm tra." };
  try {
    const r = await http({
      url: `${NONECAP_BASE}/v1/me`,
      method: "GET",
      body: undefined,
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const j = r.json;
    if (!j || j.error || typeof j.credits_balance !== "number") {
      return {
        ok: false,
        message: `NoneCap từ chối kiểm tra key: ${noneCapErrorText(j?.error?.code, j?.error?.message) || `HTTP ${r.status}`}`,
      };
    }
    return { ok: true, balance: j.credits_balance };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Client NoneCap (API native /v1 — đối chiếu nonecap.com/
 *  api-reference đọc hết 2026-11-28):
 *   - POST /v1/solves?wait=N (N kẹp 1–90 theo ngân sách thời gian
 *     còn lại): 200 = solve đã về trạng thái cuối trong cửa sổ chờ,
 *     202 = còn đang giải → poll GET /v1/solves/{id}?wait=N tới khi
 *     cuối (solved/failed/cancelled/expired) hoặc hết timeoutMs.
 *   - type: có rqdata → "hcaptcha_enterprise" (rqdata là trường
 *     native của loại này, gửi TƯƠI của chính thử thách); không có
 *     → "hcaptcha". user_agent = UA theo token (UA Discord đã thấy
 *     ở request join). proxy = proxy sticky của token khi có (tài
 *     liệu: sitekey enterprise nên nộp token từ cùng địa chỉ mạng
 *     đã solve).
 *   - Solution: token P1_ + user_agent CỦA SOLVE (UA solve đã dùng
 *     khi kiếm token — tầng nộp cho Discord dùng đúng UA này; solve
 *     hiếm khi trả null thì lùi về UA đã gửi).
 *   - Solve hỏng: ném CaptchaProviderError mang code + reason +
 *     message gốc; reason rqdata_rejected gắn cờ freshChallenge. */
export function createNoneCapClient(
  apiKey: string,
  http: CaptchaHttpFn = defaultCaptchaHttp,
  opts: { timeoutMs?: number } = {},
): CaptchaSolver {
  const timeoutMs = opts.timeoutMs ?? 120_000;
  return {
    async solve(input) {
      if (!apiKey) throw new Error("Chưa cấu hình API key NoneCap — dán key ở Cấu hình nâng cao (trang Chạy boost) trước.");
      if (!input.sitekey) throw new Error("Thử thách captcha thiếu sitekey — không giải được.");
      const enterprise = !!input.rqdata;
      const body: Record<string, unknown> = {
        type: enterprise ? "hcaptcha_enterprise" : "hcaptcha",
        sitekey: input.sitekey,
        url: input.websiteUrl || "https://discord.com",
      };
      if (input.rqdata) body.rqdata = input.rqdata;
      if (input.userAgent) body.user_agent = input.userAgent;
      // Proxy KHÔNG bọc ở phía mình: chuỗi proxy được gửi NGUYÊN
      // VĂN trong thân solve, hạ tầng NoneCap tự kết nối qua đó.
      // Tài liệu chính thức của NoneCap (đọc 2026-11-29, trang
      // api-reference + bảng tham số MCP) ghi `proxy` nhận URL
      // string scheme://user:pass@host:port với scheme http,
      // https, socks5, socks5h, socks4 → dòng SOCKS5 của token đi
      // thẳng qua được, không cần chuyển đổi ở đây. (Chuỗi tới tay
      // hàm này đã qua rawTokenOf nên scheme đã chuẩn hoá.)
      if (input.proxy) body.proxy = input.proxy;
      const shape =
        `task{type=${String(body.type)}, url=${String(body.url)}, sitekeyLen=${input.sitekey.length}, ` +
        `enterprise=${enterprise}, rqdata=${input.rqdata ? `có(${input.rqdata.length} ký tự)` : "không"}, ` +
        `userAgent=${input.userAgent ? "có" : "KHÔNG"}, proxy=${input.proxy ? "có" : "không"}}`;
      const headers = { Authorization: `Bearer ${apiKey}` };
      const deadline = Date.now() + timeoutMs;
      const waitSec = () => Math.max(1, Math.min(90, Math.ceil((deadline - Date.now()) / 1000)));
      const throwEnvelope = (j: any, status: number, what: string): never => {
        throw new CaptchaProviderError(
          "nonecap",
          `NoneCap ${what}: ${noneCapErrorText(j?.error?.code, j?.error?.message) || `HTTP ${status}`} [${shape}]`,
          { code: j?.error?.code, description: j?.error?.message },
        );
      };
      const created = await http({
        url: `${NONECAP_BASE}/v1/solves?wait=${waitSec()}`,
        method: "POST",
        body,
        headers,
      });
      let sv: any = created.json;
      // Khung lỗi {error:{...}} KHÔNG có trường status; đối tượng
      // Solve khi failed cũng có trường error NHƯNG luôn kèm
      // status — chỉ coi là lỗi khung khi thiếu status.
      if (!sv || (sv.error && !sv.status)) throwEnvelope(sv, created.status, "từ chối tạo solve");
      for (;;) {
        const status = String(sv?.status || "");
        if (status === "solved") {
          if (!sv.token) throw new Error("NoneCap trả solve solved nhưng thiếu token.");
          return {
            key: String(sv.token),
            userAgent: sv.user_agent ? String(sv.user_agent) : input.userAgent,
          };
        }
        if (status === "failed" || status === "cancelled" || status === "expired") {
          const code = sv.error?.code ? String(sv.error.code) : undefined;
          const reason = sv.error?.reason ? String(sv.error.reason) : undefined;
          const message = sv.error?.message ? String(sv.error.message) : undefined;
          throw new CaptchaProviderError(
            "nonecap",
            `NoneCap báo solve thất bại: ${noneCapErrorText(code, message, reason)} [${shape}]`,
            { code, description: message, freshChallenge: reason === "rqdata_rejected" },
          );
        }
        // Chưa cuối (pending/solving): poll tiếp nếu còn ngân sách.
        if (!sv?.id) throw new Error("NoneCap trả solve không có id để poll tiếp.");
        if (Date.now() >= deadline) {
          throw new Error(`NoneCap giải captcha quá ${Math.round(timeoutMs / 1000)}s chưa xong — bỏ qua lần này. [${shape}]`);
        }
        const pollStarted = Date.now();
        const r = await http({
          url: `${NONECAP_BASE}/v1/solves/${encodeURIComponent(String(sv.id))}?wait=${waitSec()}`,
          method: "GET",
          body: undefined,
          headers,
        });
        sv = r.json;
        if (!sv || (sv.error && !sv.status)) throwEnvelope(sv, r.status, "báo lỗi khi lấy kết quả solve");
        // Server đúng tài liệu sẽ GIỮ request tới ?wait giây khi
        // solve chưa cuối; nếu một đầu mối nào đó trả 202 tức thì
        // thì nghỉ 1s để vòng poll không quay nóng tới deadline.
        const st = String(sv?.status || "");
        if (st !== "solved" && st !== "failed" && st !== "cancelled" && st !== "expired" && Date.now() - pollStarted < 200) {
          await sleep(1000);
        }
      }
    },
  };
}

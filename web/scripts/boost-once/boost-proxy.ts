/** Helper PROXY cho tool Boost — parse / chuẩn hoá / kiểm định
 *  dạng + dựng undici dispatcher theo scheme (SOCKS5: Tín chốt
 *  2026-11-29 "Gắn thêm SOCKS5 vào hệ boost hiện tại", lấy đúng
 *  một điểm từ bản đặc tả Nitro Boost Engine).
 *
 *  Scheme được nhận: http, https, socks5, socks5h. Hai biến thể
 *  SOCKS đều quy về MỘT dạng nội bộ "socks5": cả hai đường truyền
 *  của mình (tls-client native + connector `socks` cho fetch) đều
 *  gửi TÊN MIỀN ĐÍCH cho proxy phân giải (hành vi socks5h), nên
 *  giữ chữ "h" trong chuỗi chỉ làm các thư viện khó hiểu lẫn
 *  nhau — chuẩn hoá ở đây, một chỗ duy nhất.
 *
 *  ĐƯỜNG TRUYỀN:
 *   - HTTP/HTTPS: undici ProxyAgent (như cũ, không đổi hành vi).
 *   - SOCKS5 qua fetch (đường dự phòng + probe bể): undici KHÔNG
 *     có SOCKS agent ở bản đang cài (6.29 — Socks5ProxyAgent chỉ
 *     có từ undici 7.23 thử nghiệm) nên dùng gói `socks`
 *     (SocksClient — thư viện lõi đang được bảo trì, nền của
 *     socks-proxy-agent) bọc trong một Agent connector tự viết
 *     theo đúng contract của undici (buildConnector lo nâng TLS
 *     trên socket đã xuyên SOCKS). Gói fetch-socks từng cân nhắc
 *     đã bị npm gắn nhãn deprecated/ngừng hỗ trợ → KHÔNG dùng.
 *   - SOCKS5 qua TLS mạo danh: node-tls-client truyền chuỗi
 *     proxy nguyên văn xuống tls-client (Go) — typings của gói
 *     có `proxy?: string` và chính tài liệu trong typings nhắc
 *     SOCKS5 như trường hợp hạng nhất; Go tự nói SOCKS5 nên
 *     đường này không cần code trung gian, chỉ cần chuỗi đã
 *     chuẩn hoá (boost-transport lo).
 *
 *  KỶ LUẬT: hàm dựng dispatcher KHÔNG bao giờ ném — lỗi nạp gói /
 *  dòng proxy không đọc được → trả undefined (= đi thẳng), đúng
 *  kỷ luật cũ của dispatcherFor ("lỗi nạp → đi thẳng, không chết
 *  tiến trình"). Kiểm định dạng CHẶT chỉ áp ở cửa NHẬP LIỆU
 *  (validateBoostProxy ở form/lưu cấu hình) để báo lỗi rõ cho
 *  chủ shop; dữ liệu đã lưu từ trước luôn được đối xử khoan dung
 *  ở đường chạy. */

export interface ParsedBoostProxy {
  scheme: "http" | "https" | "socks5";
  host: string;
  port: number;
  username: string | null;
  password: string | null;
  /** Dòng gốc khai socks5h (chỉ để ghi nhận; nội bộ đã quy về
   *  socks5 với DNS phân giải tại proxy ở cả hai đường truyền). */
  remoteDns: boolean;
}

const DEFAULT_PORT: Record<string, number> = { http: 80, https: 443, socks5: 1080, socks5h: 1080 };

/** Parse một dòng proxy về dạng cấu trúc; null khi không đọc
 *  được / scheme lạ / host trống / port ngoài 1–65535. */
export function parseBoostProxy(raw: string | null | undefined): ParsedBoostProxy | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  const schemeRaw = u.protocol.replace(/:$/, "").toLowerCase();
  if (!(schemeRaw in DEFAULT_PORT)) return null;
  const host = u.hostname;
  if (!host) return null;
  let port = DEFAULT_PORT[schemeRaw];
  if (u.port) {
    const p = Number(u.port);
    if (!Number.isInteger(p) || p < 1 || p > 65535) return null;
    port = p;
  }
  const dec = (v: string): string => {
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  };
  return {
    scheme: schemeRaw === "socks5h" ? "socks5" : (schemeRaw as ParsedBoostProxy["scheme"]),
    host,
    port,
    username: u.username ? dec(u.username) : null,
    password: u.password ? dec(u.password) : null,
    remoteDns: schemeRaw === "socks5h",
  };
}

/** Dòng proxy có phải SOCKS (5/5h) hay không. */
export function isSocksProxy(raw: string | null | undefined): boolean {
  const p = parseBoostProxy(raw);
  return !!p && p.scheme === "socks5";
}

/** Chuẩn hoá NHẸ một dòng proxy: chỉ viết lại phần scheme
 *  (socks5h → socks5, hạ chữ thường scheme) — phần còn lại giữ
 *  NGUYÊN VĂN từng ký tự để không phá định dạng nhà cung cấp
 *  (đoạn _session- của IPRoyal, mật khẩu ký tự đặc biệt...). */
export function normalizeBoostProxy(raw: string | null | undefined): string {
  const s = String(raw || "").trim();
  const m = s.match(/^([A-Za-z][A-Za-z0-9+.-]*):\/\//);
  if (!m) return s;
  const scheme = m[1].toLowerCase();
  const canon = scheme === "socks5h" ? "socks5" : scheme;
  return canon + s.slice(m[1].length);
}

/** Che thông tin đăng nhập khi phải nhắc tới dòng proxy trong
 *  thông báo lỗi (không bao giờ để mật khẩu lọt ra UI/log). */
export function maskProxyForError(raw: string): string {
  return String(raw || "").replace(/\/\/[^@]*@/, "//•••@");
}

/** Kiểm định dạng ở CỬA NHẬP: trả về câu lỗi tiếng Việt khi dòng
 *  proxy không hợp lệ; null khi hợp lệ (kể cả rỗng = không dùng
 *  proxy). Dòng hợp lệ = parse được + scheme thuộc
 *  http/https/socks5/socks5h + có host + port (nếu ghi) 1–65535. */
export function validateBoostProxy(raw: string | null | undefined): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (parseBoostProxy(s)) return null;
  return `Proxy không đúng định dạng: ${maskProxyForError(s)} — phải theo dạng scheme://user:pass@host:port với scheme là http, https, socks5 hoặc socks5h.`;
}

/** Dựng undici dispatcher cho một dòng proxy:
 *   - http/https → ProxyAgent (hành vi cũ).
 *   - socks5 → Agent với connector SOCKS tự viết trên gói
 *     `socks`: SocksClient mở tunnel TCP tới đích (gửi tên miền
 *     cho proxy phân giải), đích là https thì buildConnector của
 *     undici nâng TLS ngay trên socket đó — TLS vẫn end-to-end.
 *  Không bao giờ ném: lỗi nạp gói / dòng không đọc được →
 *  undefined (đi thẳng), đúng kỷ luật cũ. */
export async function createBoostProxyDispatcher(proxy: string | null | undefined): Promise<unknown | undefined> {
  const parsed = parseBoostProxy(proxy);
  if (!parsed) return undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const undici = require("undici") as any;
    if (parsed.scheme !== "socks5") {
      return new undici.ProxyAgent(String(proxy));
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { SocksClient } = require("socks") as any;
    const undiciConnect = undici.buildConnector({});
    const connect = (options: any, callback: (err: Error | null, socket?: unknown) => void) => {
      (async () => {
        const { protocol, hostname, port, httpSocket } = options || {};
        const destPort = port ? Number.parseInt(String(port), 10) : protocol === "http:" ? 80 : 443;
        const r = await SocksClient.createConnection({
          command: "connect",
          proxy: {
            host: parsed.host,
            port: parsed.port,
            type: 5,
            ...(parsed.username ? { userId: parsed.username } : {}),
            ...(parsed.password ? { password: parsed.password } : {}),
          },
          destination: { host: hostname, port: destPort },
          ...(httpSocket ? { existing_socket: httpSocket } : {}),
          timeout: 10_000,
        });
        const socket = r.socket;
        if (protocol !== "https:") {
          callback(null, typeof socket?.setNoDelay === "function" ? socket.setNoDelay() : socket);
          return;
        }
        undiciConnect({ ...options, httpSocket: socket }, callback);
      })().catch((e) => callback(e instanceof Error ? e : new Error(String(e)), null as never));
    };
    return new undici.Agent({ connect });
  } catch {
    return undefined;
  }
}

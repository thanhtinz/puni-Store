import { NextRequest, NextResponse } from "next/server";
import { isWebTabKey } from "@/lib/web-tabs";
import { renderSiteStatusHtml } from "@/lib/site-status-page";

/**
 * Middleware toàn site: gắn CSP bằng nonce cho trang HTML; API đi
 * thẳng không gắn CSP (chỉ dành cho trang HTML).
 *
 * Trước đây file này còn định tuyến theo subdomain (chuẩn tên miền con
 * đợt 127, 2026-11-13: api./webhook./admin.<gốc> + 301 /admin trên
 * miền gốc sang admin.<gốc>) — Tín đã BỎ TOÀN BỘ subdomain
 * 2026-11-21, mọi bề mặt chạy trên miền gốc duy nhất nên phần định
 * tuyến theo subdomain đã gỡ hẳn.
 */

/** CSP bằng nonce (audit P3-02 đợt 2 = P3-03 đợt 1): script nội tuyến của
 *  hệ thống chỉ chạy khi mang nonce của đúng request đó — bỏ hẳn
 *  'unsafe-inline' khỏi script-src. Chế độ qua biến môi trường CSP_MODE:
 *  mặc định "report" (chỉ báo cáo, không chặn — dùng để rà soát false
 *  positive trên luồng thật), đặt "enforce" để khoá thật. style-src giữ
 *  'unsafe-inline' đợt này (Tailwind/inline style khắp nơi).
 *  TÁI-AUDIT P3-01 (2026-11-14): script-src BỎ `https:` mở — chỉ còn
 *  ALLOWLIST host script bên thứ ba mà web THẬT SỰ nạp: Google Analytics
 *  (googletagmanager + google-analytics) và reCAPTCHA (google.com +
 *  gstatic). Thanh toán qua cổng chạy bằng redirect sang trang của cổng
 *  (không nhúng SDK) nên không cần host script. Thêm host mới =
 *  sửa danh sách này một cách có chủ đích. style-src cũng bỏ `https:`
 *  (web không nạp CSS ngoài; font/ảnh giữ https: vì ảnh sản phẩm và font
 *  dữ liệu đến từ nhiều nguồn hợp lệ). */
function cspHeader(nonce: string, frameAncestors = "'self'"): { key: string; value: string } {
  const value = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' https://www.googletagmanager.com https://www.google-analytics.com https://www.google.com https://www.gstatic.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https:",
    "connect-src 'self' https:",
    "frame-src 'self' https:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
  ].join("; ");
  return {
    key: process.env.CSP_MODE === "enforce" ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only",
    value,
  };
}

function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/** NextResponse.next/rewrite mang nonce xuống layout qua header x-nonce
 *  (Next tự gắn nonce này cho script của framework) + gắn CSP lên response. */
function withCsp(req: NextRequest, res: NextResponse, nonce: string, frameAncestors?: string): NextResponse {
  const { key, value } = cspHeader(nonce, frameAncestors);
  res.headers.set(key, value);
  return res;
}

function nextWithNonce(req: NextRequest, nonce: string, rewriteTo?: URL, frameAncestors?: string): NextResponse {
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  // Đường dẫn gốc của request cho các guard phía server (dashboard
  // layout) dựng tham số next khi đá khách chưa đăng nhập về popup
  // đăng nhập — giữ đúng trang đích vừa bấm (cơ chế popup 2026-11-23).
  requestHeaders.set("x-pathname", req.nextUrl.pathname);
  const res = rewriteTo
    ? NextResponse.rewrite(rewriteTo, { request: { headers: requestHeaders } })
    : NextResponse.next({ request: { headers: requestHeaders } });
  return withCsp(req, res, nonce, frameAncestors);
}

/** Mini App Discord (Activities) — GĐ0 (docs/DAC-TA-DISCORD-MINIAPP-v1.md):
 *  Activity chạy trong iframe của client Discord, trang được nạp qua
 *  proxy <client_id>.discordsays.com với URL Mapping "/" → store.puni.bot
 *  (trước 2026-11-29 là bntshop.com; đổi mapping trong Developer Portal
 *  là việc của Tín, code xử lý Activity ở cả nhánh host chính lẫn
 *  nhánh DASH_HOST vì store.puni.bot chính là DASH_HOST).
 *  Hai hệ quả xử lý TẠI ĐÂY, chỉ cho đúng bề mặt Activity:
 *  1) frame-ancestors phải cho phép discord.com/discordsays.com nhúng
 *     trang (mặc định toàn site là 'self' — sẽ chặn iframe Discord).
 *  2) Request mở app đầu tiên tới "/" kèm tham số instance_id/frame_id
 *     của Activity → rewrite sang trang vỏ /miniapp (giữ nguyên query).
 *     Trang chủ shop cho khách thường (không có hai tham số này)
 *     KHÔNG bị đụng. */
const ACTIVITY_FRAME_ANCESTORS = "'self' https://discord.com https://*.discord.com https://*.discordsays.com";

function activityFrameAncestorsFor(req: NextRequest): string | null {
  const { pathname, searchParams } = req.nextUrl;
  if (pathname === "/miniapp" || pathname.startsWith("/miniapp/")) return ACTIVITY_FRAME_ANCESTORS;
  if (pathname === "/" && (searchParams.has("instance_id") || searchParams.has("frame_id"))) return ACTIVITY_FRAME_ANCESTORS;
  return null;
}

/** Host của dashboard quản lý bot Puni Shop (đặc tả
 *  docs/DAC-TA-DASHBOARD-PUNI-v1.md): host này phục vụ route group
 *  nội bộ /d/** — rewrite trong suốt, URL trình duyệt giữ nguyên dạng
 *  punistore.com/<path>. Host chính không bao giờ hiện /d.
 *  Lịch sử host: discord.bntshop.com → store.puni.bot (2026-11-29)
 *  → punistore.com (2026-12-01, lệnh Tín: đưa web + bot bán hàng
 *  qua domain mới punistore.com). Host cũ store.puni.bot thành
 *  LEGACY_WEB_HOST (xem dưới): Mini App + API giữ nguyên phục vụ,
 *  cửa web trình duyệt redirect 301 sang host mới.
 *  Host này đồng thời là host của Mini App (/miniapp) nên
 *  nhánh dash phải chừa đúng bề mặt đó (xem dưới) — phần còn lại
 *  mới rewrite sang /d. Khu admin của WEB SHOP (/admin) đã DẸP
 *  trên host này (Tín chốt 2026-11-30: domain này đăng nhập vào
 *  là mục VẬN HÀNH BOT, không phải web shop) — /admin tại đây
 *  chuyển về gốc để vào bề mặt vận hành bot. */
const DASH_HOST = "punistore.com";
/** Host web cũ (trước 2026-12-01): GIỮ TƯƠNG THÍCH NGƯỢC — Mini
 *  App Discord (Activity, URL Mapping ở Discord Portal vẫn trỏ về
 *  đây cho tới khi Tín tự đổi), toàn bộ /api/* (webhook cổng thanh
 *  toán, bridge bot↔web, web-auth, cron, tls-ask) và tài nguyên
 *  tĩnh tiếp tục phục vụ NGUYÊN TRẠNG; chỉ các cửa WEB TRÌNH DUYỆT
 *  (trang chủ /, /user, /staff, /admin, /tinklh, các trang dash)
 *  redirect 301 sang punistore.com tương ứng. */
const LEGACY_WEB_HOST = "store.puni.bot";
/** Host Discord Message Studio (PRD 2026-11-29): chỉ phục vụ route
 *  group nội bộ /s/** — cùng cơ chế rewrite trong suốt như DASH_HOST. */
const STUDIO_HOST = "discorhook.bntshop.com";

/* ===== CỔNG TRẠNG THÁI CỬA HÀNG: BẢO TRÌ / NGHỈ LỄ (Tín lệnh
 * 2026-12-04 22:29) =====
 * Chủ shop bật ở /tinklh/cauhinhweb (settings site_maintenance_* /
 * site_holiday_*; ƯU TIÊN: bảo trì > nghỉ lễ — xem lib/site-status).
 * Middleware edge không đọc được DB nên hỏi API nội bộ
 * /api/dash/site-status theo ORIGIN CỦA CHÍNH REQUEST (bản test
 * cổng riêng cũng tự hỏi đúng instance của nó; prefix /api/dash/*
 * đã có sẵn trong allowlist Caddy nên không cần sửa Caddy).
 * Trạng thái công khai cache 20s trong bộ nhớ isolate — chủ shop
 * vừa bật chế độ thì tối đa ~20s sau khách mới thấy trang trạng
 * thái. Hỏi trạng thái LỖI -> FAIL-OPEN (cho qua): endpoint phụ
 * trợ hỏng không bao giờ được đóng sập cả shop.
 * KHÔNG chặn: /api/* (đã trả sớm phía trên), tài nguyên tĩnh (đã
 * trả sớm), khu quản trị /tinklh + /d, các bề mặt /staff /admin /w
 * (vận hành bình thường), hạ tầng đăng nhập dash (/login /logout
 * /auth), Mini App Discord (/miniapp + request mở Activity kèm
 * instance_id/frame_id). Chỉ trang khách web bị chặn. Phiên chủ
 * shop (API trả bypass=true) xem web bình thường. */
interface SiteGateStatus {
  mode: string;
  bypass?: boolean;
  siteName?: string;
  supportEmail?: string;
  discordUrl?: string;
  maintenance?: { message: string; eta: string };
  holiday?: { name: string; message: string; reopen: string };
}
let siteGateCache: { at: number; data: SiteGateStatus } | null = null;
const SITE_GATE_TTL_MS = 20_000;
const SITE_GATE_OPEN_PREFIXES = ["/tinklh", "/d", "/staff", "/admin", "/w", "/miniapp", "/login", "/logout", "/auth", "/s", "/t"];

function siteGateApplies(req: NextRequest): boolean {
  const { pathname, searchParams } = req.nextUrl;
  // Request mở Discord Activity ("/" kèm instance_id/frame_id)
  // thuộc bề mặt Mini App — không chặn, như /miniapp.
  if (searchParams.has("instance_id") || searchParams.has("frame_id")) return false;
  return !SITE_GATE_OPEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

async function fetchSiteGateStatus(req: NextRequest, withCookies: boolean): Promise<SiteGateStatus | null> {
  try {
    const url = new URL("/api/dash/site-status", req.nextUrl.origin);
    const res = await fetch(url, {
      headers: withCookies ? { cookie: req.headers.get("cookie") || "" } : {},
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as SiteGateStatus;
  } catch {
    return null;
  }
}

async function siteGateResponse(req: NextRequest): Promise<NextResponse | null> {
  if (!siteGateApplies(req)) return null;
  let status: SiteGateStatus | null = null;
  if (siteGateCache && Date.now() - siteGateCache.at < SITE_GATE_TTL_MS) {
    status = siteGateCache.data;
  } else {
    status = await fetchSiteGateStatus(req, false);
    if (status) siteGateCache = { at: Date.now(), data: status };
  }
  if (!status || (status.mode !== "maintenance" && status.mode !== "holiday")) return null;
  // Request mang cookie phiên -> hỏi lại kèm phiên để xét miễn
  // chặn cho chủ shop/quản trị (khách thường không có quyền này
  // thì API trả bypass=false, vẫn chặn như thường).
  if (req.headers.get("cookie")) {
    const personal = await fetchSiteGateStatus(req, true);
    if (personal?.bypass) return null;
    if (personal && (personal.mode === "maintenance" || personal.mode === "holiday")) status = personal;
  }
  const html = renderSiteStatusHtml({
    mode: status.mode === "maintenance" ? "maintenance" : "holiday",
    siteName: status.siteName || "Puni Store",
    supportEmail: status.supportEmail || "",
    discordUrl: status.discordUrl || "",
    maintenance: status.maintenance ?? { message: "", eta: "" },
    holiday: status.holiday ?? { name: "", message: "", reopen: "" },
  });
  return new NextResponse(html, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Retry-After": "1800",
      "Cache-Control": "no-store",
    },
  });
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const nonce = newNonce();
  const host = (req.headers.get("host") || "").split(":")[0].toLowerCase();

  if (host === STUDIO_HOST) {
    if (pathname.startsWith("/api/")) return NextResponse.next();
    if (pathname === "/s" || pathname.startsWith("/s/")) return nextWithNonce(req, nonce);
    const rewriteTo = req.nextUrl.clone();
    rewriteTo.pathname = pathname === "/" ? "/s" : `/s${pathname}`;
    return nextWithNonce(req, nonce, rewriteTo);
  }

  if (host === LEGACY_WEB_HOST) {
    // API giữ nguyên TUYỆT ĐỐI (webhook cổng thanh toán, bridge
    // bot↔web, web-auth, cron, tls-ask): không redirect bất kỳ API
    // nào — bot và các cổng vẫn gọi host này như cũ.
    if (pathname.startsWith("/api/")) return NextResponse.next();
    // Bề mặt Activity (Mini App) giữ nguyên phục vụ trên host này:
    // "/" kèm instance_id/frame_id rewrite sang trang vỏ /miniapp,
    // nới frame-ancestors như nhánh host chính.
    const legacyActivityAncestors = activityFrameAncestorsFor(req);
    if (legacyActivityAncestors) {
      const rewriteTo = pathname === "/" ? (() => { const u = req.nextUrl.clone(); u.pathname = "/miniapp"; return u; })() : undefined;
      return nextWithNonce(req, nonce, rewriteTo, legacyActivityAncestors);
    }
    if (pathname === "/miniapp" || pathname.startsWith("/miniapp/")) return nextWithNonce(req, nonce, undefined, ACTIVITY_FRAME_ANCESTORS);
    // Tài nguyên tĩnh + transcript: không phải cửa web — giữ nguyên
    // để Mini App trên host này nạp đủ asset của chính nó.
    if (pathname.startsWith("/_next/") || pathname.startsWith("/brand/") || pathname.startsWith("/media/") || pathname.startsWith("/mascot/") || pathname.startsWith("/seasonal/") || pathname === "/favicon.ico" || pathname === "/manifest.webmanifest" || pathname === "/icon.svg" || pathname === "/transcript" || pathname.startsWith("/transcript/")) {
      return nextWithNonce(req, nonce);
    }
    // Mọi cửa web trình duyệt còn lại (trang chủ /, /user, /staff,
    // /admin, /tinklh, /nhan-su, các trang dash...) → 301 sang host
    // mới, giữ nguyên path + query.
    const moved = new URL(`https://${DASH_HOST}${pathname}`);
    moved.search = req.nextUrl.search;
    return NextResponse.redirect(moved, 301);
  }

  if (host === DASH_HOST) {
    // API giữ nguyên (webhook/cron/tls-ask không thuộc dashboard).
    if (pathname.startsWith("/api/")) return NextResponse.next();
    // File TĨNH ở public/ giữ nguyên, KHÔNG rewrite sang /d/*
    // (cùng danh sách miễn trừ như nhánh host cũ ở dưới): thiếu
    // dòng này, /brand/* (logo, favicon, ảnh bìa) bị rewrite
    // thành /d/brand/* -> 404 trên chính host punistore.com
    // (bắt được 2026-12-01 khi gắn logo + favicon mới).
    if (pathname.startsWith("/_next/") || pathname.startsWith("/brand/") || pathname.startsWith("/media/") || pathname.startsWith("/mascot/") || pathname.startsWith("/seasonal/") || pathname === "/favicon.ico" || pathname === "/manifest.webmanifest" || pathname === "/icon.svg" || pathname === "/sitemap.xml" || pathname === "/robots.txt") return nextWithNonce(req, nonce);
    // Path đã mang tiền tố /d: chỉ tới được đây khi client fetch lại
    // URL nội bộ sau redirect của server action (xem dashBack trong
    // src/app/d/(dash)/ui.tsx) — cho đi thẳng, không rewrite chồng
    // thêm một lớp /d nữa (rewrite phải idempotent).
    if (pathname === "/d" || pathname.startsWith("/d/")) return nextWithNonce(req, nonce);
    // Cổng BẢO TRÌ / NGHỈ LỄ cho trang khách (khối helper phía
    // trên): shop đóng cửa tạm thời -> trả trang trạng thái 503
    // dựng sẵn; null = cho qua xử lý bình thường.
    const gateRes = await siteGateResponse(req);
    if (gateRes) return gateRes;
    // Route WEB của các bề mặt bot (Tín lệnh 2026-12-01: vào được
    // cả bằng web lẫn Mini App): /user (khách) /staff (app nhân
    // viên) /admin (quản trị thường của bot) là TRANG WEB THẬT —
    // route nội bộ /w/*, đăng nhập Discord OAuth ở cửa web (xem
    // lib/web-auth) rồi dùng ĐÚNG shell + API của Mini App.
    // PHA 4 (Tín lệnh 2026-12-02 20:04): mỗi mục của ba bề mặt là
    // TRANG RIÊNG /<bề mặt>/<key> (route nội bộ /w/<bề mặt>/<key>),
    // không còn ?tab= ở cửa web. Link cũ /<bề mặt>?tab=<key> ->
    // 301 sang /<bề mặt>/<key> (giữ các query khác như denied/err);
    // segment lạ -> 301 về trang gốc của bề mặt.
    // TRANG CHI TIẾT SẢN PHẨM của shop /user (Tín lệnh 2026-12-02
    // 22:03: bấm vào sản phẩm phải ra TRANG RIÊNG có URL riêng,
    // không xổ panel trong lưới): /user/shop/<key> với key =
    // "boost-<id gói>" hoặc "sp-<id sản phẩm catalog>" -> route
    // nội bộ /w/user/shop/<key>. Key lạ dưới /user/shop/ -> 301
    // về lưới shop, không rơi xuống nhánh dash ở dưới.
    // TRANG CHECKOUT của 1 đơn ở shop /user (Tín lệnh 2026-12-02
    // 23:27: mua hàng -> TRANG CHECKOUT RIÊNG của đơn -> thanh
    // toán -> giao hàng; mất trang thì vào mục Đơn hàng mở lại
    // đúng trang này tới khi hết thời gian chờ): /user/checkout/
    // <mã đơn> với mã = PUNI<số> (catalog + decor) hoặc BST<số>
    // (boost) -> route nội bộ /w/user/checkout/<mã>. Mã lạ ->
    // 301 về mục Đơn hàng (nơi khách tìm lại đơn của mình),
    // không rơi xuống nhánh dash ở dưới. Nhánh này phải đứng
    // TRƯỚC surfaceMatch vì path có 2 segment sau /user.
    /* ===== TÁI CẤU TRÚC WEB (Tín lệnh 2026-12-03): BỎ TIỀN TỐ
     * /user TRÊN WEB — trang khách sống ở ĐƯỜNG DẪN GỐC của
     * domain (punistore.com/orders, /checkout/<mã>, /profile...),
     * trang chủ "/" là cửa hàng chính. Route nội bộ vẫn là
     * /w/user/<key> như cũ (rewrite trong suốt); URL /user/* cũ
     * -> 301 sang URL gốc tương ứng. ===== */
    const USER_ROOT_PATH: Record<string, string> = {
      profile: "/profile", shop: "/", orders: "/orders", tickets: "/tickets",
      recruit: "/recruit", board: "/board", coupons: "/coupons", support: "/support", faq: "/faq",
    };
    const ROOT_USER_PAGES = new Set(["orders", "profile", "tickets", "recruit", "board", "coupons", "support", "faq"]);
    // Trang tài khoản ở gốc: /orders -> /w/user/orders (v.v.)
    if (ROOT_USER_PAGES.has(pathname.slice(1))) {
      const rewriteTo = req.nextUrl.clone();
      rewriteTo.pathname = `/w/user${pathname}`;
      rewriteTo.searchParams.delete("tab");
      return nextWithNonce(req, nonce, rewriteTo);
    }
    // /shop cũ (đường tắt vào lưới) -> trang chủ, neo mục Dịch vụ.
    if (pathname === "/shop") {
      return NextResponse.redirect(new URL("/#dich-vu", `https://${DASH_HOST}`), 301);
    }
    // TRANG CHECKOUT ở gốc: /checkout/<mã đơn> -> route nội bộ
    // /w/user/checkout/<mã>; mã lạ -> 301 /orders.
    const rootCheckoutMatch = pathname.match(/^\/checkout\/([^/]+)$/);
    if (rootCheckoutMatch) {
      if (/^(PUNI|BST|PRE)\d{4,}$/.test(rootCheckoutMatch[1])) {
        const rewriteTo = req.nextUrl.clone();
        rewriteTo.pathname = `/w/user/checkout/${rootCheckoutMatch[1]}`;
        rewriteTo.searchParams.delete("tab");
        return nextWithNonce(req, nonce, rewriteTo);
      }
      const moved = req.nextUrl.clone();
      moved.pathname = "/orders";
      moved.searchParams.delete("tab");
      return NextResponse.redirect(moved, 301);
    }
    // URL CŨ /user/checkout/<mã> -> 301 /checkout/<mã> (mã lạ -> /orders).
    const checkoutMatch = pathname.match(/^\/user\/checkout\/([^/]+)$/);
    if (checkoutMatch) {
      const moved = req.nextUrl.clone();
      moved.pathname = /^(PUNI|BST|PRE)\d{4,}$/.test(checkoutMatch[1]) ? `/checkout/${checkoutMatch[1]}` : "/orders";
      moved.searchParams.delete("tab");
      return NextResponse.redirect(moved, 301);
    }
    // URL CŨ /user/shop/<key>: boost-<id> -> trang chi tiết
    // Boost duy nhất /discord/boost?pkg=<id>; sp-<id> -> rewrite sang route
    // /w/user/shop/<key> đã biến thành TRANG CHUYỂN HƯỚNG tra
    // slug thật rồi 308 sang /san-pham/<slug>; key lạ -> trang chủ.
    const shopDetailMatch = pathname.match(/^\/user\/shop\/([^/]+)$/);
    if (shopDetailMatch) {
      const key = shopDetailMatch[1];
      const boostM = /^boost-(\d+)$/.exec(key);
      if (boostM) {
        const moved = req.nextUrl.clone();
        moved.pathname = "/discord/boost";
        moved.searchParams.set("pkg", boostM[1]);
        moved.searchParams.delete("tab");
        return NextResponse.redirect(moved, 301);
      }
      if (/^sp-[^/]+$/.test(key)) {
        const rewriteTo = req.nextUrl.clone();
        rewriteTo.pathname = `/w/user/shop/${key}`;
        rewriteTo.searchParams.delete("tab");
        return nextWithNonce(req, nonce, rewriteTo);
      }
      const moved = req.nextUrl.clone();
      moved.pathname = "/";
      moved.searchParams.delete("tab");
      return NextResponse.redirect(moved, 301);
    }
    // URL CŨ /user và /user/<key> -> 301 sang đường dẫn gốc
    // tương ứng (/user/shop -> trang chủ; ?tab=<key> cũng theo
    // ánh xạ này). Key lạ -> /profile (gốc của bề mặt user).
    const userOldMatch = pathname.match(/^\/user(?:\/([^/]+))?$/);
    if (userOldMatch) {
      const seg = userOldMatch[1];
      const tabParam = req.nextUrl.searchParams.get("tab");
      const key = seg ?? (tabParam && isWebTabKey("user", tabParam) ? tabParam : null);
      if (key === "shop") {
        // /user/shop (và /user?tab=shop) -> trang chủ, neo thẳng
        // mục Dịch vụ nơi lưới shop sống.
        const dest = new URL("/#dich-vu", `https://${DASH_HOST}`);
        dest.search = req.nextUrl.search;
        dest.searchParams.delete("tab");
        return NextResponse.redirect(dest, 301);
      }
      const moved = req.nextUrl.clone();
      moved.pathname = (key && USER_ROOT_PATH[key]) || "/profile";
      moved.searchParams.delete("tab");
      return NextResponse.redirect(moved, 301);
    }
    const surfaceMatch = pathname.match(/^\/(staff|admin)(?:\/([^/]+))?$/);
    // Segment lạ của /admin (vd /admin/khuyen-mai của web shop cũ)
    // KHÔNG thuộc bảng mục panel -> để rơi xuống nhánh legacy ở
    // dưới như trước Pha 4, không nuốt ở đây.
    if (surfaceMatch && !(surfaceMatch[2] && surfaceMatch[1] === "admin" && !isWebTabKey("admin", surfaceMatch[2]))) {
      const surface = surfaceMatch[1];
      const seg = surfaceMatch[2];
      const tabParam = req.nextUrl.searchParams.get("tab");
      if (!seg && tabParam && isWebTabKey(surface, tabParam)) {
        const moved = req.nextUrl.clone();
        moved.pathname = `/${surface}/${tabParam}`;
        moved.searchParams.delete("tab");
        return NextResponse.redirect(moved, 301);
      }
      if (seg && !isWebTabKey(surface, seg)) {
        const moved = req.nextUrl.clone();
        moved.pathname = `/${surface}`;
        moved.searchParams.delete("tab");
        return NextResponse.redirect(moved, 301);
      }
      const rewriteTo = req.nextUrl.clone();
      rewriteTo.pathname = `/w${pathname}`;
      rewriteTo.searchParams.delete("tab");
      return nextWithNonce(req, nonce, rewriteTo);
    }
    // /tinklh: trang CHỦ SỞ HỮU của Tín dưới tên riêng — chính là
    // bề mặt trang chủ dashboard "/" hiện tại (route nội bộ /d,
    // cổng super-admin của layout dash giữ nguyên).
    if (pathname === "/tinklh") {
      const rewriteTo = req.nextUrl.clone();
      rewriteTo.pathname = "/d";
      return nextWithNonce(req, nonce, rewriteTo);
    }
    // KHU CHỦ SHOP LỒNG DƯỚI /tinklh (Tín bắt 2026-12-01 20:11:
    // "sao nó lại /nhansu mà ko phải /tinklh/nhansu"): các trang
    // con của khu chủ shop nằm dưới /tinklh/<slug-khong-dau> thống
    // nhất. Ánh xạ slug công khai -> route nội bộ /d tương ứng;
    // slug nào không có trong bảng thì rơi theo khuôn chung
    // /tinklh/<rest> -> /d/<rest> (mọi trang dash đều vào được
    // bằng đường lồng này).
    if (pathname.startsWith("/tinklh/")) {
      const rest = pathname.slice("/tinklh/".length);
      const SLUG_MAP: Record<string, string> = {
        nhansu: "staff",
        sanpham: "san-pham",
        nguoncungcap: "providers",
        cauhinhweb: "cauhinhweb",
        congthanhtoan: "puni-gateway",
      };
      const rewriteTo = req.nextUrl.clone();
      /* Ánh xạ theo ĐOẠN ĐẦU của rest, giữ nguyên phần con phía
       * sau — trang con lồng sâu (vd /tinklh/sanpham/<id> trang
       * sửa sản phẩm riêng) mới rewrite đúng về /d/san-pham/<id>
       * thay vì rơi vào /d/sanpham/<id> không tồn tại. */
      const [headSeg, ...tailSegs] = rest.split("/");
      rewriteTo.pathname = `/d/${[SLUG_MAP[headSeg] ?? headSeg, ...tailSegs].join("/")}`;
      return nextWithNonce(req, nonce, rewriteTo);
    }
    // URL CŨ của các trang khu chủ shop -> REDIRECT sang URL lồng
    // /tinklh mới (giữ nguyên query): không gãy liên kết cũ, không
    // Not Found. /boost (tool boost riêng) đã BỎ hẳn — đơn/gói
    // boost nay ở Nguồn cung cấp nên redirect về đó luôn.
    const OLD_TO_NESTED: Record<string, string> = {
      "/nhan-su": "/tinklh/nhansu",
      "/access": "/tinklh/nhansu",
      "/san-pham": "/tinklh/sanpham",
      "/providers": "/tinklh/nguoncungcap",
      "/puni-gateway": "/tinklh/congthanhtoan",
      "/boost": "/tinklh/nguoncungcap",
      "/cau-hinh-web": "/tinklh/cauhinhweb",
    };
    if (OLD_TO_NESTED[pathname]) {
      const dest = new URL(`https://${DASH_HOST}${OLD_TO_NESTED[pathname]}`);
      dest.search = req.nextUrl.search;
      return NextResponse.redirect(dest, 307);
    }
    // LUẬT 4 GỐC (Tín lệnh 2026-12-01 20:14): web chỉ có /user
    // /staff /admin /tinklh — MỌI trang con của khu chủ shop phải
    // nằm dưới /tinklh. Các trang dash còn lại (vận hành bot, đơn,
    // bảng, hạ tầng...) trước đây phơi ở gốc host -> redirect hết
    // về dạng lồng /tinklh/<...> (giữ nguyên phần con + query).
    // Hạ tầng xác thực dash (/login /logout /denied /auth) KHÔNG
    // phải "mục" của khu nào — giữ ở gốc như cũ.
    // "/orders" ĐÃ GỠ khỏi danh sách này (2026-12-03): nay là
    // trang Đơn hàng của KHÁCH ở đường dẫn gốc; đơn của khu chủ
    // shop xem qua /tinklh như các mục dash khác.
    const DASH_ROOTS = ["/bot", "/channels", "/stat-channels", "/anti-raid", "/boards", "/gateway", "/giveaway", "/infra", "/payments", "/rank", "/saved", "/sticky", "/users"];
    if (DASH_ROOTS.some((r) => pathname === r || pathname.startsWith(`${r}/`))) {
      const dest = new URL(`https://${DASH_HOST}/tinklh${pathname}`);
      dest.search = req.nextUrl.search;
      return NextResponse.redirect(dest, 307);
    }
    // Trang FLASH SALE công khai (khôi phục 2026-12-04): route thật
    // ở src/app/flash-sale — chừa cho đi thẳng, không rơi xuống
    // nhánh fallthrough /d (dash) ở cuối như các path lạ khác.
    if (pathname === "/flash-sale") {
      return nextWithNonce(req, nonce);
    }
    // Trang TẤT CẢ SẢN PHẨM (2026-12-04): route thật ở
    // src/app/allproduct — chừa cho đi thẳng như /flash-sale,
    // thiếu nhánh này sẽ rơi xuống fallthrough /d -> 404.
    if (pathname === "/allproduct") {
      return nextWithNonce(req, nonce);
    }
    // Trang CHI TIẾT PREMIUM có route riêng src/app/premium/[slug]
    // (trang đích của lưới shop + sitemap cho SP Premium web):
    // chừa cho đi thẳng như /flash-sale — thiếu nhánh này,
    // /premium/<slug> rơi xuống fallthrough /d -> 404 trên chính
    // host punistore.com (bắt được 2026-12-04 khi kiểm hàng mã
    // giảm giá của form mua Premium).
    if (pathname === "/premium" || pathname.startsWith("/premium/")) {
      return nextWithNonce(req, nonce);
    }
    // Trang chính sách công khai (link từ popup đăng nhập +
    // footer trang chủ): nội dung ở /pub/<slug>.
    if (pathname === "/dieu-khoan" || pathname === "/chinh-sach-bao-mat") {
      const rewriteTo = req.nextUrl.clone();
      rewriteTo.pathname = `/pub${pathname}`;
      return nextWithNonce(req, nonce, rewriteTo);
    }
    // Trang CHI TIẾT SẢN PHẨM + BỘ SƯU TẬP công khai (Tín lệnh
    // 2026-12-02: khách chưa đăng nhập xem được chi tiết ngoài
    // landing): nội dung ở /pub/san-pham/<slug> +
    // /pub/bo-suu-tap/<slug> — rewrite trong suốt.
    // CẤU TRÚC URL THEO DANH MỤC (Tín lệnh 2026-12-03 17:01):
    // URL canonical nay là /<slug-danh-mục>/<slug-sản-phẩm>,
    // bộ sưu tập /discord/<slug-bộ>, món decor
    // /discord/<slug-bộ>/<slug-món> — route nội bộ
    // /pub/[cat]/[slug] + /pub/[cat]/[col]/[item] (xem khối
    // rewrite ngay dưới). URL cũ giữ sống bằng redirect vĩnh
    // viễn: tĩnh ở middleware đây (301), động theo dữ liệu
    // (sản phẩm -> danh mục của nó, món decor -> bộ chứa nó)
    // do chính trang cũ redirect sau khi tra ra đích.
    // Link cũ /san-pham/boost-<id gói> -> 301 sang TRANG BOOST
    // DUY NHẤT /discord/boost với tổ hợp của gói đó CHỌN SẴN
    // qua ?pkg=<id> (Tín lệnh 2026-12-03 13:36: Boost chỉ còn
    // 1 trang chi tiết — chọn tháng + số boost ở đó).
    const pubBoostM = /^\/san-pham\/boost-(\d+)$/.exec(pathname);
    if (pubBoostM) {
      const moved = req.nextUrl.clone();
      moved.pathname = "/discord/boost";
      moved.searchParams.set("pkg", pubBoostM[1]);
      moved.searchParams.delete("tab");
      return NextResponse.redirect(moved, 301);
    }
    // Các trang có đích tĩnh: /san-pham/boost (kèm ?pkg= giữ
    // nguyên) -> /discord/boost; /san-pham/trang-tri-discord
    // (trang giới thiệu decor cũ) + /bo-suu-tap (danh sách cũ)
    // -> /discord/bosuutap (danh sách bộ sưu tập theo scheme
    // mới — Tín đính chính 2026-12-03 17:09/17:10).
    if (pathname === "/san-pham/boost" || pathname === "/san-pham/trang-tri-discord" || pathname === "/bo-suu-tap") {
      const moved = req.nextUrl.clone();
      moved.pathname = pathname === "/san-pham/boost" ? "/discord/boost" : "/discord/bosuutap";
      moved.searchParams.delete("tab");
      return NextResponse.redirect(moved, 301);
    }
    if (pathname.startsWith("/san-pham/") || pathname.startsWith("/bo-suu-tap/")) {
      const rewriteTo = req.nextUrl.clone();
      rewriteTo.pathname = `/pub${pathname}`;
      return nextWithNonce(req, nonce, rewriteTo);
    }
    // URL CHI TIẾT THEO DANH MỤC: /<danh-mục>/<sản-phẩm>,
    // /<danh-mục>/bosuutap[/<bộ>[/<món>]] — rewrite trong suốt
    // sang route nội bộ /pub/[cat]/... Lớp bảo vệ: segment đầu
    // thuộc danh sách ĐÃ CÓ nhà riêng (kể cả các path 2 đoạn
    // đi thẳng xuống dash ở cuối nhánh như /bai-viet/<slug>,
    // /premium/<slug>) thì TUYỆT ĐỐI không nuốt; tra danh mục
    // thật + 404 do trang đích chịu trách nhiệm. Dạng 4 đoạn
    // CHỈ mở cho riêng mẫu bosuutap (món decor).
    const CAT_ROUTE_EXCLUDE = new Set([
      "san-pham", "bo-suu-tap", "admin", "staff", "user", "tinklh", "checkout",
      "miniapp", "pub", "d", "s", "t", "w", "api", "premium", "bai-viet",
      "dich-vu", "gio-hang", "uu-dai", "dieu-khoan", "chinh-sach-bao-mat",
      "login", "logout", "register", "forgot-password", "reset-password",
      "verify-email", "setup", "locked", "pass", "media", "transcript",
      "step-up", "dashboard", "faq", "orders", "profile", "tickets",
      "recruit", "board", "coupons", "support", "shop",
    ]);
    const catSegs = pathname.split("/").filter(Boolean);
    const catShapeOk = catSegs.length === 2 || catSegs.length === 3 || (catSegs.length === 4 && catSegs[1] === "bosuutap");
    if (catShapeOk && !CAT_ROUTE_EXCLUDE.has(catSegs[0])) {
      const rewriteTo = req.nextUrl.clone();
      rewriteTo.pathname = `/pub${pathname}`;
      return nextWithNonce(req, nonce, rewriteTo);
    }
    // Khu admin của WEB SHOP ĐÃ DẸP trên host này (Tín chốt
    // 2026-11-30: store.puni.bot chỉ là web VẬN HÀNH BOT — "Đã
    // nói là dẹp cái shop rồi mà"): các path con /admin/* chuyển
    // thẳng về gốc "/" của host, nơi nhánh dưới đưa vào bề mặt
    // vận hành bot (dash). Riêng /admin (chính xác) từ 2026-12-01
    // là khu quản trị thường của BOT bản web — đã rẽ ở nhánh
    // route /w/* ngay trên, không tới được đây. Code /admin của
    // web shop vẫn còn trong repo cho các host khác.
    if (pathname === "/admin" || pathname.startsWith("/admin/")) {
      return NextResponse.redirect(new URL("/", `https://${DASH_HOST}`), 307);
    }
    // Mini App Discord (Activity) cũng sống trên host này (URL
    // Mapping của Activity trỏ về store.puni.bot): trang vỏ /miniapp
    // và request mở app "/" kèm instance_id/frame_id phải xử lý như
    // nhánh host chính (nới frame-ancestors + rewrite sang /miniapp),
    // tuyệt đối không rewrite sang /d.
    const dashActivityAncestors = activityFrameAncestorsFor(req);
    if (dashActivityAncestors) {
      const rewriteTo = pathname === "/" ? (() => { const u = req.nextUrl.clone(); u.pathname = "/miniapp"; return u; })() : undefined;
      return nextWithNonce(req, nonce, rewriteTo, dashActivityAncestors);
    }
    if (pathname === "/miniapp" || pathname.startsWith("/miniapp/")) return nextWithNonce(req, nonce, undefined, ACTIVITY_FRAME_ANCESTORS);
    // Popup đăng nhập của khu admin chính cũng sống ở gốc "/"
    // (dạng /?auth=login&next=... do guard của /admin chuyển tới):
    // chừa đúng dạng này cho đi thẳng để popup hiện được trên chính
    // host này — nếu redirect sang /admin tiếp sẽ thành vòng lặp
    // /admin → /?auth=login → /admin vô hạn.
    if (pathname === "/" && req.nextUrl.searchParams.has("auth")) {
      return nextWithNonce(req, nonce);
    }
    // TRANG CHỦ CÔNG KHAI của shop (web mới v10 — Tín lệnh
    // 2026-12-01 18:34: "Code thật đi đưa lên store.puni.bot trc
    // đổi domain sau"): gốc "/" với traffic THƯỜNG (không phải
    // Activity — Activity đã bị bắt ở nhánh trên; không ?auth —
    // đã chừa ở nhánh trên) nay là trang chủ bán hàng công khai,
    // rewrite sang route nội bộ /pub. Cửa vào dash của chủ shop
    // giữ nguyên ở /tinklh (nhánh trên, cổng super-admin của
    // layout dash không đổi). Route /pub mở trực tiếp trên host
    // này cũng cho qua (nó là trang công khai); ở host chính
    // /pub bị chặn 404 như các route nội bộ khác.
    if (pathname === "/pub" || pathname.startsWith("/pub/")) {
      return nextWithNonce(req, nonce);
    }
    if (pathname === "/") {
      const pubTo = req.nextUrl.clone();
      pubTo.pathname = "/pub";
      return nextWithNonce(req, nonce, pubTo);
    }
    const rewriteTo = req.nextUrl.clone();
    rewriteTo.pathname = `/d${pathname}`;
    return nextWithNonce(req, nonce, rewriteTo);
  }

  // Host chính: chặn hẳn bề mặt dashboard nội bộ + route nội bộ
  // /w của các bề mặt bot bản web (chỉ phục vụ qua rewrite trên
  // DASH_HOST — xem nhánh trên).
  if (pathname === "/d" || pathname.startsWith("/d/") || pathname === "/t" || pathname.startsWith("/t/") || pathname === "/s" || pathname.startsWith("/s/") || pathname === "/w" || pathname.startsWith("/w/") || pathname === "/pub" || pathname.startsWith("/pub/")) {
    return new NextResponse("Not Found", { status: 404 });
  }

  // API trên miền gốc: không gắn CSP (chỉ dành cho trang HTML).
  if (pathname.startsWith("/api/")) return NextResponse.next();

  // Mini App Discord (host chính): nới frame-ancestors đúng bề mặt
  // Activity + rewrite "/" (kèm instance_id/frame_id) sang trang vỏ.
  // X-Frame-Options xử lý ở next.config.mjs (rule riêng cho
  // /miniapp và cho "/" kèm instance_id/frame_id — header tĩnh khớp
  // theo path gốc nên middleware không xoá thay được).
  const activityAncestors = activityFrameAncestorsFor(req);
  if (activityAncestors) {
    const rewriteTo = pathname === "/" ? (() => { const u = req.nextUrl.clone(); u.pathname = "/miniapp"; return u; })() : undefined;
    return nextWithNonce(req, nonce, rewriteTo, activityAncestors);
  }
  return nextWithNonce(req, nonce);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

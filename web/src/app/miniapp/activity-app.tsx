"use client";

import { useCallback } from "react";
import ActivityAdminPanel from "./activity-admin";
import ActivityStaffApp from "./activity-staff";
import ActivityUserPanel from "./activity-user";
import StoreChrome, { type StoreChromeExtras } from "../w/store-chrome";
import WebPanelChrome, { PANEL_IC } from "../w/web-panel-chrome";

/** Mục burger cho /staff bản web — đúng 5 màn của app nhân viên
 *  (footer menu trong Mini App giữ nguyên). */
const STAFF_WEB_NAV = [
  { key: "create", label: "Tạo đơn", icon: PANEL_IC.plusCircle },
  { key: "orders", label: "Đơn hàng", icon: PANEL_IC.receipt },
  { key: "payments", label: "Thanh toán", icon: PANEL_IC.wallet },
  { key: "ratings", label: "Đánh giá", icon: PANEL_IC.star },
  { key: "shift", label: "Ca làm việc", icon: PANEL_IC.clock },
];

/** Mục burger cho /admin bản web — tab chính + TOÀN BỘ mục Menu
 *  của panel admin (đã gồm 4 mục dàn phẳng từ "Bot Puni Store":
 *  Tuyển dụng · Góp ý & AI · Đánh giá NV · Hỗ trợ). */
const ADMIN_WEB_NAV = [
  { key: "stats", label: "Thống kê", icon: PANEL_IC.chart },
  { key: "orders", label: "Đơn hàng", icon: PANEL_IC.receipt },
  { key: "payments", label: "Thanh toán", icon: PANEL_IC.wallet },
  { key: "products", label: "Sản phẩm", icon: PANEL_IC.box },
  { key: "rank", label: "Cấp bậc", icon: PANEL_IC.medal },
  { key: "reseller", label: "Reseller", icon: PANEL_IC.share },
  { key: "promo", label: "Mã giảm giá", icon: PANEL_IC.tag },
  { key: "sticky", label: "Sticky", icon: PANEL_IC.pin },
  { key: "giveaway", label: "Giveaway", icon: PANEL_IC.gift },
  { key: "modclean", label: "Dọn kênh", icon: PANEL_IC.broom },
  { key: "autoresponder", label: "Autoresponder", icon: PANEL_IC.zap },
  { key: "recruit", label: "Tuyển dụng", icon: PANEL_IC.users },
  { key: "aisupport", label: "Góp ý & AI", icon: PANEL_IC.bot },
  { key: "staffratings", label: "Đánh giá NV", icon: PANEL_IC.medal },
  { key: "supportcontent", label: "Hỗ trợ", icon: PANEL_IC.ticket },
];

/**
 * Mini App Discord — SPA sau khi trang vỏ (activity-shell) đổi
 * code OAuth lấy phiên: nó dựng hàm api() kèm Bearer của phiên
 * Activity rồi rẽ theo LAUNCH INTENT (server ghi từ lệnh trên bot,
 * /api/activity/me trả về trong profile.intent):
 *  - intent "user" (lệnh /user — Tín lệnh 2026-11-30) → giao diện
 *    NGƯỜI DÙNG (activity-user.tsx): hồ sơ · đơn của chính mình ·
 *    BXH. Áp cho MỌI user kể cả admin (ai chạy /user là vào mặt
 *    khách). Dữ liệu do /api/activity/user/* cấp, khoá theo
 *    Discord ID của phiên phía server.
 *  - profile.isAdmin (allowlist ở /api/activity/me) → khu quản trị
 *    (activity-admin.tsx, menu đáy). Quyền thật vẫn do server kiểm
 *    ở TỪNG endpoint /api/activity/admin/* — ẩn/hiện ở đây chỉ là
 *    trình bày.
 *  - Không intent "user" và không phải admin → màn "không có quyền
 *    truy cập" (hành vi cũ giữ nguyên cho đường mở thẳng không
 *    intent): không gọi thêm API nào, không lộ dữ liệu nào.
 */

export type ActivityProfile = {
  discordId: string;
  username: string;
  balanceVnd: number;
  balanceText: string;
  intent: string | null;
  /** Đích mở app MỚI (user vừa chạy lệnh khác trong lúc Activity
   *  còn sống) do /api/activity/me báo — vỏ thấy trường này khác
   *  đích của phiên hiện tại thì tự nạp lại trang. */
  pendingTarget?: string | null;
  /** Server trả kèm ở /api/activity/me theo allowlist dashboard
   *  dùng chung — chỉ để rẽ giao diện; quyền thật ở server. */
  isAdmin?: boolean;
  isSuper?: boolean;
  /** Tên shop = TÊN BOT lấy động phía server (getBotDisplayName,
   *  fallback "Puni") — hiển thị ở header/footer khu admin, KHÔNG
   *  hardcode tên shop cũ (Tín lệnh 2026-11-28 12:43). */
  botName?: string;
  /** Avatar Discord thật (CDN) + link mời server — server gắn từ
   *  identity cache / Setting discord_invite_url cho chrome web. */
  avatarUrl?: string | null;
  inviteUrl?: string;
  /** Link liên hệ nhà phát triển (footer cửa web). */
  devFacebookUrl?: string;
  devDiscordUrl?: string;
};

const BRAND = "rgb(56,102,204)";

/* Trình bày theo mẫu BẢN SÁNG đã duyệt (Tín duyệt 13:37 EST
 * 2026-11-28): nền #F3F5F9, thẻ trắng bo 16 ring #E7ECF3 bóng
 * rất nhẹ, font Be Vietnam Pro (biến --font-bvp do page.tsx
 * nạp qua next/font/local). */
export const MINIAPP_FONT = "var(--font-bvp), 'Be Vietnam Pro', ui-sans-serif, system-ui, sans-serif";
export const MINIAPP_BG = "#F3F5F9";
export const MINIAPP_CARD = "rounded-2xl bg-white shadow-[0_1px_2px_rgba(16,24,40,0.05),0_10px_28px_rgba(16,24,40,0.05)] ring-1 ring-[#E7ECF3]";

function BotIc({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8h16a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 8V4M12 3h.01M9 13.5h.01M15 13.5h.01M9.5 16.5h5" />
    </svg>
  );
}

/** Header kiểu mẫu đã duyệt: avatar bot gradient + tên bot +
 *  dòng phụ, huy hiệu CHỈ khi nơi gọi truyền `badge`.
 *  LUẬT HUY HIỆU (Tín báo 2026-11-30, ảnh chụp mở bằng /user mà
 *  header vẫn "ADMIN"): huy hiệu đi theo ĐÍCH của lần mở — mặt
 *  admin mới hiện; mặt user và các màn CHƯA RÕ ĐÍCH (vỏ tiền
 *  xác thực lúc đang authorize, chưa có phiên nên chưa biết
 *  đích) TUYỆT ĐỐI không hiện nhãn admin mặc định. Trước đây
 *  component này hardcode huy hiệu "Admin" nên vỏ tiền xác
 *  thực luôn gắn nhãn admin bất kể lệnh mở là /user hay /admin
 *  — đó là gốc của ảnh chụp sự cố. Mặc định badge = không hiện;
 *  chỉ màn cổng khu quản trị (dưới đây) mới truyền badge. */
export function MiniAppHeader({ name, sub, badge }: { name: string; sub: string; badge?: string }) {
  return (
    <header className="flex items-center gap-3">
      <span
        className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[14px] text-white shadow-[0_6px_14px_rgba(56,102,204,0.35)]"
        style={{ background: "linear-gradient(135deg,#4A7DE0,#2F5BC0)" }}
      >
        <BotIc />
      </span>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h1 className="truncate text-[17px] font-bold tracking-[-0.2px] text-[#16233B]">{name}</h1>
          {badge ? (
            <span className="shrink-0 rounded-full bg-[#E4ECFC] px-2 py-[3px] text-[10px] font-bold uppercase tracking-[0.6px]" style={{ color: BRAND }}>{badge}</span>
          ) : null}
        </div>
        <p className="mt-0.5 truncate text-xs text-[#8A97AC]">{sub}</p>
      </div>
    </header>
  );
}

/**
 * Khoảng an toàn phía TRÊN cho mọi root của Mini App (Tín lệnh
 * 2026-11-28): trong Discord trên điện thoại, các nút nổi của
 * chính Discord (đóng / thu nhỏ Activity, góc trên) đè lên dải
 * trên cùng của iframe — nội dung đầu tiên bị che/dính. Chừa
 * env(safe-area-inset-top) (layout gốc đã bật viewportFit cover
 * nên inset này sống trên máy có tai thỏ) CỘNG 48px cố định:
 * tổng vùng tránh từ mép trên luôn ≥ 48px, đủ qua dải nút nổi
 * của Discord (~40px) mà desktop (inset = 0) cũng không hở quá
 * mức. Footer menu đáy có safe-area riêng — không đụng.
 */
export const MINIAPP_TOP_SAFE = "calc(env(safe-area-inset-top, 0px) + 48px)";

function ShieldIc({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z" />
    </svg>
  );
}

/**
 * `door`: CỬA vào bề mặt — "web" khi mở bằng trình duyệt qua các
 * route /user /staff /admin (phiên OAuth web, via = "web"), không
 * truyền = Mini App trong Discord như cũ. Chỉ mặt khách dùng dấu
 * này: bản web có thêm mục MUA TRỰC TIẾP (Tín lệnh 2026-12-01) —
 * Mini App/bot mua hàng chỉ qua mở ticket nên KHÔNG hiện mục đó.
 */
export default function ActivityApp({ token, profile, door, seasonalTheme, initialTab, shopDetailKey, checkoutCode, storeChrome }: { token: string; profile: ActivityProfile; door?: "web"; seasonalTheme?: "off" | "christmas"; initialTab?: string; shopDetailKey?: string; checkoutCode?: string; storeChrome?: StoreChromeExtras }) {
  const api = useCallback(
    async (path: string, opts: RequestInit = {}) => {
      // Body FormData (tải ảnh lên): KHÔNG ép Content-Type JSON —
      // trình duyệt tự đặt multipart/form-data kèm boundary.
      const isForm = typeof FormData !== "undefined" && opts.body instanceof FormData;
      const res = await fetch(path, {
        ...opts,
        // no-store: dữ liệu Mini App (hồ sơ/đơn/deco...) không
        // bao giờ lấy bản cache của trình duyệt — mở lại tab là
        // dữ liệu mới nhất (Tín báo 2026-11-30: đổi deco vẫn
        // hiện deco cũ).
        cache: "no-store",
        headers: { Accept: "application/json", ...(isForm ? {} : { "Content-Type": "application/json" }), Authorization: `Bearer ${token}`, ...(opts.headers || {}) },
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        const e: any = new Error(data?.message || data?.error || `HTTP ${res.status}`);
        e.status = res.status;
        e.error = data?.error || "http_error";
        e.data = data;
        throw e;
      }
      return data;
    },
    [token],
  );

  if (profile.intent === "user") {
    // Cửa WEB: khoác chrome v10 (header/drawer/giỏ) quanh panel —
    // panel nhận webChrome nên ẩn header nội bộ + tab đáy và lấy
    // tab từ chrome. Mini App Discord (không door) giữ nguyên.
    if (door === "web") {
      // CHROME KHÁCH THỐNG NHẤT (tái cấu trúc 2026-12-03):
      // StoreChrome = pub chrome của trang chủ + giỏ dùng chung;
      // web-user-chrome riêng của khu /user ĐÃ GỠ khỏi bề mặt
      // khách. extras do _shell chuẩn bị; thiếu thì rơi về mặc
      // định an toàn từ profile.
      const extras: StoreChromeExtras = storeChrome ?? {
        siteName: profile.botName || "Puni Store",
        googleConfigured: false,
        inviteHref: "/",
        tagline: "",
        footerText: "",
        supportEmail: "",
        devFacebookUrl: "",
        devDiscordUrl: "",
        showReviews: false,
        showFaq: false,
        seasonalTheme: seasonalTheme ?? "off",
        initialLang: "vi",
        initialCurrency: "VND",
      };
      // Nền main ở nhánh này để TRONG SUỐT (kế thừa nền trang
      // của chrome công khai): trước đây main sơn trắng phủ toàn
      // vùng nội dung trong khi các view tự có card trắng, thành
      // khung trắng lồng ngoài card (Tín báo ở /coupons + /board).
      return (
        <StoreChrome token={token} profile={profile} extras={extras} initialTab={initialTab} shopDetailKey={shopDetailKey} checkoutCode={checkoutCode}>
          {(webChrome) => (
            <>
              <main className="mx-auto min-h-screen w-full" style={{ background: "transparent", fontFamily: MINIAPP_FONT }}>
                <ActivityUserPanel api={api} botName={profile.botName || "Puni"} username={profile.username} door={door} webChrome={webChrome} />
              </main>
            </>
          )}
        </StoreChrome>
      );
    }
    return (
      <main className="mx-auto min-h-screen w-full max-w-md px-4 py-6" style={{ background: MINIAPP_BG, fontFamily: MINIAPP_FONT, paddingTop: MINIAPP_TOP_SAFE }}>
        <ActivityUserPanel api={api} botName={profile.botName || "Puni"} username={profile.username} door={door} />
      </main>
    );
  }

  // Intent "staff" (lệnh mở APP NHÂN VIÊN — Tín lệnh 2026-11-30):
  // mặt nhân viên cho user có role Nhân viên/Quản lý. Quyền thật
  // do /api/activity/staff/* kiểm role tươi mỗi request — người
  // mở nhầm đích staff mà không còn role sẽ thấy màn không-có-quyền
  // trong chính ActivityStaffApp (API trả 403) và ở đây nếu /me
  // không xác nhận được qua API thì app tự báo.
  if (profile.intent === "staff") {
    // Cửa WEB: burger menu qua WebPanelChrome (thống nhất với
    // /user) — panel ẩn footer cố định, tab do chrome giữ. Mini
    // App giữ nguyên footer menu trong Activity.
    if (door === "web") {
      return (
        <div style={{ fontFamily: MINIAPP_FONT }}>
          <WebPanelChrome botName={profile.botName || "Puni"} username={profile.username} roleLabel="Nhân viên" navItems={STAFF_WEB_NAV} surface="staff" initialTab={initialTab && STAFF_WEB_NAV.some((n) => n.key === initialTab) ? initialTab : "orders"}>
            {(webChrome) => <ActivityStaffApp api={api} webChrome={webChrome} />}
          </WebPanelChrome>
        </div>
      );
    }
    return (
      <main className="mx-auto min-h-screen w-full max-w-md px-4 py-6" style={{ background: MINIAPP_BG, fontFamily: MINIAPP_FONT, paddingTop: MINIAPP_TOP_SAFE }}>
        <div className="mb-4">
          <MiniAppHeader name={profile.botName || "Puni"} sub="App nhân viên" badge="Staff" />
        </div>
        <ActivityStaffApp api={api} />
        <footer className="mt-6 text-center text-[12px] text-slate-400">
          {profile.botName || "Puni"} — App nhân viên
        </footer>
      </main>
    );
  }

  if (!profile.isAdmin) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-md flex-col px-4 py-6" style={{ background: MINIAPP_BG, fontFamily: MINIAPP_FONT, paddingTop: MINIAPP_TOP_SAFE }}>
        <div className="mb-4">
          <MiniAppHeader name={profile.botName || "Puni"} sub="Mini App quản trị" badge="Admin" />
        </div>
        <section className={`${MINIAPP_CARD} p-5`}>
          <p className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <span style={{ color: BRAND }}><ShieldIc size={18} /></span>
            Khu vực quản trị — bạn không có quyền truy cập
          </p>
          <p className="mt-2 text-[13px] leading-5 text-slate-500">
            Mini App này chỉ dành cho admin của {profile.botName || "Puni"}. Tài khoản Discord
            {profile.username ? <> <strong className="text-slate-700">{profile.username}</strong></> : ""} chưa
            nằm trong danh sách quản trị nên không xem được dữ liệu nào tại đây.
          </p>
          <p className="mt-2 text-[13px] leading-5 text-slate-500">
            Khách hàng mở ticket trong server để được hỗ trợ mua hàng.
          </p>
        </section>
        <footer className="mt-auto pt-6 text-center text-[12px] text-slate-400">
          {profile.botName || "Puni"} — Mini App Discord
        </footer>
      </main>
    );
  }

  // Cửa WEB: burger menu qua WebPanelChrome — panel admin ẩn
  // footer + MenuSheet + header nội bộ, mọi mục (gồm các mục đã
  // dàn phẳng) là mục burger trực tiếp. Mini App giữ nguyên.
  if (door === "web") {
    return (
      <div style={{ fontFamily: MINIAPP_FONT }}>
        <WebPanelChrome botName={profile.botName || "Puni"} username={profile.username} roleLabel="Admin" navItems={ADMIN_WEB_NAV} surface="admin" initialTab={initialTab && ADMIN_WEB_NAV.some((n) => n.key === initialTab) ? initialTab : "stats"}>
          {(webChrome) => <ActivityAdminPanel api={api} isSuper={!!profile.isSuper} botName={profile.botName || "Puni"} webChrome={webChrome} />}
        </WebPanelChrome>
      </div>
    );
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-md px-4 py-6" style={{ background: MINIAPP_BG, fontFamily: MINIAPP_FONT, paddingTop: MINIAPP_TOP_SAFE }}>
      <ActivityAdminPanel api={api} isSuper={!!profile.isSuper} botName={profile.botName || "Puni"} />
    </main>
  );
}

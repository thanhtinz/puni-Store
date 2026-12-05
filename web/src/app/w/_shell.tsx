import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSettings } from "@/lib/settings";
import {
  ACTIVITY_COOKIE, activityAdminAccess, getActivityProfile, getActivitySessionFromToken, getBotDisplayName,
} from "@/lib/discord-activity";
import type { WebSurface } from "@/lib/web-auth";
import { getSocialConfig } from "@/lib/social-login";
import {
  GATE_AREA_ADMIN, GATE_AREA_STAFF, GATE_AREA_USER,
  GATE_DENIED_ADMIN_DETAIL, GATE_DENIED_ADMIN_TITLE,
  GATE_DENIED_GOOGLE_DETAIL, GATE_DENIED_STAFF_DETAIL, GATE_DENIED_STAFF_TITLE,
  GATE_ERR_INCOMPLETE_DETAIL, GATE_ERR_INCOMPLETE_TITLE,
  GATE_ERR_NOT_CFG_DETAIL, GATE_ERR_NOT_CFG_TITLE,
  GATE_HEADER_ADMIN, GATE_LOGIN_AGAIN, gateItems, gateNeedLogin,
} from "@/lib/gate-i18n";
import { PUB_DICT, type Lang } from "@/app/pub/i18n";

/** Chuỗi cổng/thẻ quyền theo ngôn ngữ khách đã chọn (cookie
 *  puni_lang) qua hệ dịch; VI trả nguyên nguồn. */
async function gateStrings(botName: string): Promise<{ lang: Lang; g: (field: string, source: string) => string }> {
  let lang: Lang = "vi";
  try {
    const { getPubLocale } = await import("@/lib/locale");
    lang = (await getPubLocale()).lang;
  } catch { /* VI mặc định */ }
  if (lang === "vi") return { lang, g: (_f, s) => s };
  try {
    const { localizeItems, trKey } = await import("@/lib/translate");
    const m = await localizeItems(gateItems(botName), lang);
    return { lang, g: (f, s) => m.get(trKey("gate", "web", f, lang)) ?? s };
  } catch {
    return { lang, g: (_f, s) => s };
  }
}
import ActivityApp, { MINIAPP_BG, MINIAPP_CARD, MINIAPP_FONT, MiniAppHeader } from "../miniapp/activity-app";
import { WEB_FONT_CLASSNAME } from "./fonts";
import WebLoginGate from "./web-login-gate";
import { DetailShell, getPubChromeExtras } from "@/app/pub/detail-shared";
import type { StoreChromeExtras } from "./store-chrome";
import type { CurrencyCode } from "@/lib/money";

/**
 * Vỏ server cho ba route WEB thật /user /staff /admin (middleware
 * rewrite sang /w/<bề mặt> trên host web — xem middleware.ts).
 * Nhiệm vụ: đọc cookie phiên activity_session (host-only do luồng
 * /api/web-auth cấp), kiểm chữ ký + ĐÚNG CỬA (via = "web") + ĐÚNG
 * BỀ MẶT (tgt) phía server rồi trao token + hồ sơ cho ĐÚNG shell
 * ActivityApp của Mini App — một lõi giao diện/dữ liệu cho hai
 * cửa.
 * Từ lượt MỘT PHIÊN + POPUP (Tín lệnh 2026-12-01 20:28):
 *  - Chưa có phiên -> KHÔNG chuyển trang đăng nhập nữa: hiện
 *    POPUP đăng nhập ngay tại trang (WebLoginGate: Discord +
 *    Google + dòng chính sách).
 *  - Phiên web hợp lệ nhưng SAI bề mặt (đã đăng nhập ở khu khác)
 *    -> qua /api/web-auth/enter để kiểm vai TƯƠI rồi đổi đích
 *    phiên, không hỏi đăng nhập lại.
 *  - Bị từ chối vai (?denied=1) hoặc OAuth chưa cấu hình
 *    (?err=not_configured) -> hiện thẻ thông báo tại đây thay vì
 *    vòng lặp chuyển hướng (nhánh này đứng TRƯỚC nhánh enter để
 *    không lặp redirect).
 */
export default async function WebSurfaceShell({
  surface,
  initialTab,
  shopDetailKey,
  checkoutCode,
  searchParams,
}: {
  surface: WebSurface;
  /** Mục mở ban đầu lấy từ ĐƯỜNG DẪN /<bề mặt>/<key> (Pha 4);
   *  trang gốc không truyền -> chrome dùng mục mặc định cũ. */
  initialTab?: string;
  /** Key trang CHI TIẾT SẢN PHẨM của shop /user (route
   *  /user/shop/<key>) — chỉ route chi tiết truyền; shell trao
   *  xuống WebShopV10 để render trang chi tiết thay vì lưới. */
  shopDetailKey?: string;
  /** Mã đơn của TRANG CHECKOUT /user/checkout/<mã> (Tín lệnh
   *  2026-12-02 23:27) — chỉ route checkout truyền; shell trao
   *  xuống WebShopV10 để render trang thanh toán của đúng đơn. */
  checkoutCode?: string;
  searchParams: Promise<{ denied?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const store = await cookies();
  const token = store.get(ACTIVITY_COOKIE)?.value;
  const session = await getActivitySessionFromToken(token);

  if (session && session.via === "web" && session.target === surface && token) {
    const settings = await getSettings();
    const access = activityAdminAccess(settings, session.discordId);
    const profile = await getActivityProfile(session.discordId, session.username, surface);
    const botName = await getBotDisplayName();
    /* Chrome khách THỐNG NHẤT (tái cấu trúc 2026-12-03): bề
     * mặt user dùng pub chrome của trang chủ — _shell chuẩn bị
     * extras (tên shop, footer, cờ FAQ/đánh giá, locale) từ
     * ĐÚNG nguồn của các trang công khai. Staff/admin giữ
     * panel chrome riêng như cũ. */
    let storeChrome: StoreChromeExtras | undefined;
    if (surface === "user") {
      const chrome = await getPubChromeExtras().catch(() => null);
      const googleCfg = await getSocialConfig("google").catch(() => null);
      let sel: { lang: Lang; currency: CurrencyCode } = { lang: "vi", currency: "VND" };
      try {
        const { getPubLocale } = await import("@/lib/locale");
        sel = await getPubLocale();
      } catch { /* VI/VND mặc định */ }
      storeChrome = {
        siteName: settings.site_name?.trim() || botName,
        googleConfigured: !!googleCfg?.configured,
        inviteHref: chrome?.inviteHref || "/",
        tagline: chrome?.tagline || "",
        footerText: chrome?.footerText || "",
        supportEmail: chrome?.supportEmail || "",
        devFacebookUrl: chrome?.devFacebookUrl || "",
        devDiscordUrl: chrome?.devDiscordUrl || "",
        showReviews: chrome?.showReviews ?? false,
        showFaq: chrome?.showFaq ?? false,
        seasonalTheme: chrome?.seasonalTheme ?? (settings.web_seasonal_theme === "christmas" ? "christmas" : "off"),
        initialLang: sel.lang,
        initialCurrency: sel.currency,
      };
    }
    return (
      <div className={WEB_FONT_CLASSNAME}>
        <ActivityApp
          token={token}
          profile={{ ...profile, botName, isAdmin: access.allowed, isSuper: access.isSuper }}
          door="web"
          initialTab={initialTab}
          shopDetailKey={shopDetailKey}
          checkoutCode={checkoutCode}
          seasonalTheme={settings.web_seasonal_theme === "christmas" ? "christmas" : "off"}
          storeChrome={storeChrome}
        />
      </div>
    );
  }

  if (sp.denied || sp.err) {
    const botName = await getBotDisplayName().catch(() => "Puni");
    const { g } = await gateStrings(botName);
    const googleSession = session?.provider === "google";
    const title = sp.denied
      ? surface === "staff"
        ? g("deniedStaffTitle", GATE_DENIED_STAFF_TITLE)
        : g("deniedAdminTitle", GATE_DENIED_ADMIN_TITLE)
      : sp.err === "not_configured"
        ? g("errNotCfgTitle", GATE_ERR_NOT_CFG_TITLE)
        : g("errIncompleteTitle", GATE_ERR_INCOMPLETE_TITLE);
    const detail = sp.denied
      ? googleSession
        ? g("deniedGoogleDetail", GATE_DENIED_GOOGLE_DETAIL)
        : surface === "staff"
          ? g("deniedStaffDetail", GATE_DENIED_STAFF_DETAIL)
          : g("deniedAdminDetail", GATE_DENIED_ADMIN_DETAIL)
      : sp.err === "not_configured"
        ? g("errNotCfgDetail", GATE_ERR_NOT_CFG_DETAIL)
        : g("errIncompleteDetail", GATE_ERR_INCOMPLETE_DETAIL);
    if (surface === "user") {
      /* Bề mặt khách: thẻ từ chối nằm trong CHROME CÔNG KHAI
       * dùng chung (cùng header/footer với mọi trang khách). */
      const googleCfg = await getSocialConfig("google").catch(() => null);
      return (
        <div className={WEB_FONT_CLASSNAME}>
          <DetailShell shopName={botName} viewer={null} googleConfigured={!!googleCfg?.configured}>
            <section className="mx-auto w-full max-w-md rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05),0_10px_28px_rgba(16,24,40,0.05)] ring-1 ring-[#E7ECF3]" style={{ marginTop: 24 }}>
              <p className="text-sm font-bold text-slate-800">{title}</p>
              <p className="mt-2 text-[13px] leading-5 text-slate-500">{detail}</p>
              {sp.err !== "not_configured" && (
                <a
                  href={`/api/web-auth/login?surface=${surface}`}
                  className="mt-4 inline-block rounded-xl px-4 py-2.5 text-sm font-bold text-white"
                  style={{ background: "linear-gradient(135deg,#3B82F6,#2563EB)", color: "#fff" }}
                >
                  {g("loginAgain", GATE_LOGIN_AGAIN)}
                </a>
              )}
            </section>
          </DetailShell>
        </div>
      );
    }
    return (
      <div className={WEB_FONT_CLASSNAME}>
        <main className="mx-auto flex min-h-screen w-full max-w-md flex-col px-4 py-6" style={{ background: MINIAPP_BG, fontFamily: MINIAPP_FONT }}>
          <div className="mb-4">
            <MiniAppHeader name={botName} sub={surface === "staff" ? g("areaStaff", GATE_AREA_STAFF) : g("headerAdmin", GATE_HEADER_ADMIN)} />
          </div>
          <section className={`${MINIAPP_CARD} p-5`}>
            <p className="text-sm font-bold text-slate-800">{title}</p>
            <p className="mt-2 text-[13px] leading-5 text-slate-500">{detail}</p>
            {sp.err !== "not_configured" && (
              <a
                href={`/api/web-auth/login?surface=${surface}`}
                className="mt-4 inline-block rounded-xl px-4 py-2.5 text-sm font-bold text-white"
                style={{ background: "linear-gradient(135deg,#3B82F6,#2563EB)", color: "#fff" }}
              >
                {g("loginAgain", GATE_LOGIN_AGAIN)}
              </a>
            )}
          </section>
          <footer className="mt-auto pt-6 text-center text-[12px] text-slate-400">{botName} — Web</footer>
        </main>
      </div>
    );
  }

  // Phiên web hợp lệ nhưng đích khác (đã đăng nhập ở khu khác):
  // qua route enter kiểm vai tươi + đổi đích phiên — KHÔNG bắt
  // đăng nhập lại (một phiên cho cả 4 khu).
  if (session && session.via === "web" && token) {
    redirect(`/api/web-auth/enter?surface=${surface}`);
  }

  // Chưa có phiên: POPUP đăng nhập ngay tại trang (không chuyển
  // trang đăng nhập riêng nữa). Bề mặt khách (user): cổng nằm
  // trong CHROME CÔNG KHAI dùng chung như mọi trang khách.
  const botName = await getBotDisplayName().catch(() => "Puni");
  const googleCfg = await getSocialConfig("google").catch(() => null);
  const { lang, g } = await gateStrings(botName);
  const gateEl = (
    <WebLoginGate
      surface={surface}
      googleConfigured={!!googleCfg?.configured}
      botName={botName}
      areaLabel={surface === "user" ? g("areaUser", GATE_AREA_USER) : surface === "staff" ? g("areaStaff", GATE_AREA_STAFF) : g("areaAdmin", GATE_AREA_ADMIN)}
      lang={lang}
      embedded={surface === "user"}
      strings={{
        needLogin: g("needLogin", gateNeedLogin(botName)),
        login: PUB_DICT[lang].login,
        backHomePage: PUB_DICT[lang].backHomePage,
      }}
    />
  );
  if (surface === "user") {
    const settings = await getSettings().catch(() => null);
    return (
      <div className={WEB_FONT_CLASSNAME}>
        <DetailShell shopName={settings?.site_name?.trim() || botName} viewer={null} googleConfigured={!!googleCfg?.configured}>
          {gateEl}
        </DetailShell>
      </div>
    );
  }
  return (
    <div className={WEB_FONT_CLASSNAME} style={{ fontFamily: MINIAPP_FONT }}>
      {gateEl}
    </div>
  );
}

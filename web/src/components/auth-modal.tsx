"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { loginAction } from "@/app/actions/auth";
import { RegisterForm } from "@/components/register-form";
import { RecaptchaWidget } from "@/components/recaptcha";
import { TurnstileWidget } from "@/components/turnstile";
import { PasskeyLoginButton } from "@/components/passkey";
import { SocialLoginButtons } from "@/components/social-login";
import { TwofaVerifyForm } from "@/components/twofa-verify";
import { authCardCls, authSwitchCardCls, authInpCls, authBtnCls } from "@/lib/auth-ui";
import { authPopupUrl, isAuthPopupMode, safeNextPath, type AuthPopupMode } from "@/lib/auth-popup";
import { useLang } from "@/components/lang";
import type { SocialProvider } from "@/lib/social-login";

/** Cấu hình phía server (PublicFrame đọc settings + cookie) cho popup. */
export type AuthModalConfig = {
  socialProviders: SocialProvider[];
  passkeyOn: boolean;
  moduleRegister: boolean;
  loginRecaptchaKey: string | null;
  loginTurnstileKey: string | null;
  registerRecaptchaKey: string | null;
  registerTurnstileKey: string | null;
  /** Mã giới thiệu từ cookie aff_ref (first-touch) — nguồn lùi khi URL không mang ?ref=. */
  refCode: string;
  /** Tên người giới thiệu ứng với refCode (chỉ để hiện dòng giới thiệu). */
  referrerName: string | null;
};

type OpenDetail = { mode?: AuthPopupMode; next?: string };

/**
 * POPUP ĐĂNG NHẬP / ĐĂNG KÝ / 2FA phía khách (lệnh Tín 2026-11-23, thay
 * hẳn trang /login + /register riêng, giống site top-up bntgame.com).
 * Ba đường mở:
 *  1) URL mang ?auth=login|register|2fa (guard trang bắt đăng nhập, lỗi
 *     từ server action, lỗi OAuth, link cũ qua cầu nối /login) — lỗi/tin
 *     ?err=/?msg= hiện NGAY trong popup, ?next= là đích sau đăng nhập,
 *     ?ref= là mã giới thiệu cho tab Đăng ký.
 *  2) Sự kiện "bnt-auth-open" từ AuthOpenLink khi popup đã có trên
 *     trang (mở tại chỗ, không chuyển trang).
 *  3) Đóng popup: dọn các tham số auth khỏi URL (replaceState) + ghi
 *     nhớ chữ ký đã đóng để không tự mở lại.
 * Gắn trong PublicFrame cho khách CHƯA đăng nhập. Bước 2FA dùng lại
 * TwofaVerifyForm (gọi /api/auth/2fa/verify như cũ, luật giới hạn chỉ
 * đếm lần sai giữ nguyên ở phía server).
 */
export function AuthModal({ config }: { config: AuthModalConfig }) {
  const { t, td } = useLang();
  const sp = useSearchParams();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<AuthPopupMode>("login");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [next, setNext] = useState("");
  const [urlRef, setUrlRef] = useState("");
  const [dismissedSig, setDismissedSig] = useState<string | null>(null);

  const sig = sp ? [sp.get("auth") || "", sp.get("err") || "", sp.get("msg") || "", sp.get("next") || "", sp.get("ref") || ""].join("|") : "";

  const applyOpen = useCallback((m: AuthPopupMode, d: { err?: string; msg?: string; next?: string; ref?: string }) => {
    // Module Đăng ký tắt -> mọi yêu cầu mở Đăng ký rơi về Đăng nhập.
    setMode(m === "register" && !config.moduleRegister ? "login" : m);
    setErr(d.err || "");
    setMsg(d.msg || "");
    setNext(safeNextPath(d.next) || "");
    setUrlRef((d.ref || "").trim().toUpperCase());
    setOpen(true);
  }, [config.moduleRegister]);

  // Đường 1: tham số URL.
  useEffect(() => {
    if (!sp) return;
    const a = sp.get("auth");
    if (!isAuthPopupMode(a)) return;
    if (dismissedSig === sig) return;
    applyOpen(a, {
      err: sp.get("err") || undefined,
      msg: sp.get("msg") || undefined,
      next: sp.get("next") || undefined,
      ref: sp.get("ref") || undefined,
    });
  }, [sp, sig, dismissedSig, applyOpen]);

  // Đường 2: sự kiện mở tại chỗ + cờ cho AuthOpenLink biết popup có mặt.
  useEffect(() => {
    (window as unknown as { __bntAuthModal?: boolean }).__bntAuthModal = true;
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<OpenDetail>).detail || {};
      applyOpen(d.mode || "login", { next: d.next });
    };
    window.addEventListener("bnt-auth-open", onOpen);
    return () => {
      (window as unknown as { __bntAuthModal?: boolean }).__bntAuthModal = false;
      window.removeEventListener("bnt-auth-open", onOpen);
    };
  }, [applyOpen]);

  const close = useCallback(() => {
    setOpen(false);
    setDismissedSig(sig);
    try {
      const u = new URL(window.location.href);
      let changed = false;
      for (const k of ["auth", "err", "msg", "next"]) {
        if (u.searchParams.has(k)) { u.searchParams.delete(k); changed = true; }
      }
      if (changed) window.history.replaceState(null, "", u.pathname + (u.search ? u.search : "") + u.hash);
    } catch { /* URL bất thường — bỏ qua, popup đã đóng */ }
  }, [sig]);

  // Esc + khoá cuộn nền khi popup mở.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open, close]);

  // Tên người giới thiệu: ref từ cookie đã có sẵn phía server; ref đến
  // thẳng từ URL (?ref=) thì tra qua /api/aff/who khi popup mở ở tab
  // Đăng ký (trang đăng ký cũ tra phía server từ chính tham số này).
  const [dynReferrerName, setDynReferrerName] = useState<string | null>(null);
  useEffect(() => {
    if (!open || mode !== "register" || !urlRef || urlRef === config.refCode) return;
    let alive = true;
    fetch(`/api/aff/who?code=${encodeURIComponent(urlRef)}`)
      .then((r) => r.json())
      .then((d) => { if (alive && d?.ok && d.username) setDynReferrerName(String(d.username)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [open, mode, urlRef, config.refCode]);

  if (!open) return null;

  const effectiveRef = urlRef || config.refCode;
  const referrerName = effectiveRef && effectiveRef === config.refCode ? config.referrerName : dynReferrerName;
  const showReferrer = mode === "register" && effectiveRef && referrerName;

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-slate-900/55 p-4 backdrop-blur-[2px] sm:items-center" role="dialog" aria-modal="true" onClick={close}>
      <div className="w-full max-w-[600px]" onClick={(e) => e.stopPropagation()}>
        <div className={`${authCardCls} relative`}>
          <button type="button" onClick={close} aria-label={t("Đóng")} className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
          {mode === "login" && (
            <>
              <h2 className="text-center text-2xl font-extrabold capitalize text-slate-900">{t("Đăng nhập")}</h2>
              <p className="mb-7 mt-2 text-center text-sm text-slate-500">{t("Vui lòng nhập thông tin đăng nhập")}</p>
              {err ? <div className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{td(err)}</div> : null}
              {msg ? <div className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{td(msg)}</div> : null}
              <form action={loginAction} className="space-y-4">
                <input type="hidden" name="next" value={next} />
                <input className={authInpCls} name="login" required autoComplete="username" placeholder={t("Vui lòng nhập username")} aria-label={t("Vui lòng nhập username")} />
                <input className={authInpCls} name="password" type="password" required autoComplete="current-password" placeholder={t("Vui lòng nhập mật khẩu")} aria-label={t("Vui lòng nhập mật khẩu")} />
                {config.loginRecaptchaKey ? <RecaptchaWidget siteKey={config.loginRecaptchaKey} /> : null}
                {config.loginTurnstileKey ? <TurnstileWidget siteKey={config.loginTurnstileKey} /> : null}
                <button className={authBtnCls}>{t("Đăng nhập")}</button>
              </form>
              <div className="mt-4 text-center text-sm">
                <Link href="/forgot-password" className="font-semibold text-brand-600 hover:underline">
                  {t("Quên mật khẩu?")}
                </Link>
              </div>
              {(config.passkeyOn || config.socialProviders.length > 0) && (
                <>
                  <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
                    <span className="h-px flex-1 bg-slate-200" />
                    {t("hoặc")}
                    <span className="h-px flex-1 bg-slate-200" />
                  </div>
                  <div className="space-y-3">
                    {config.passkeyOn && <PasskeyLoginButton next={next || undefined} />}
                    <SocialLoginButtons providers={config.socialProviders} next={next || undefined} />
                  </div>
                </>
              )}
            </>
          )}
          {mode === "register" && (
            <>
              <h2 className="text-center text-2xl font-extrabold text-slate-900">{t("Đăng ký tài khoản")}</h2>
              <p className="mb-7 mt-2 text-center text-sm text-slate-500">{t("Vui lòng nhập thông tin đăng ký")}</p>
              {showReferrer && <div className="mb-4 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{t("Bạn được")} <b>{referrerName}</b> {t("giới thiệu")}</div>}
              {err ? <div className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{td(err)}</div> : null}
              {msg ? <div className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">{td(msg)}</div> : null}
              <RegisterForm refValue={effectiveRef} recaptchaSiteKey={config.registerRecaptchaKey} turnstileSiteKey={config.registerTurnstileKey} nextValue={next || undefined} />
            </>
          )}
          {mode === "2fa" && (
            <>
              <h2 className="text-center text-2xl font-extrabold text-slate-900">{t("Xác thực hai lớp")}</h2>
              <p className="mb-7 mt-2 text-center text-sm text-slate-500">{t("Nhập mã 6 số trong ứng dụng Authenticator, hoặc một mã dự phòng đã lưu.")}</p>
              {err ? <div className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{td(err)}</div> : null}
              <TwofaVerifyForm next={next || undefined} />
            </>
          )}
        </div>
        <div className={authSwitchCardCls}>
          {mode === "login" && config.moduleRegister && (
            <>
              {t("Bạn chưa có tài khoản?")}{" "}
              <button type="button" onClick={() => { setMode("register"); setErr(""); setMsg(""); }} className="font-bold text-brand-600">
                {t("Đăng Ký Ngay")}
              </button>
            </>
          )}
          {mode === "register" && (
            <>
              {t("Bạn đã có tài khoản?")}{" "}
              <button type="button" onClick={() => { setMode("login"); setErr(""); setMsg(""); }} className="font-bold text-brand-600">
                {t("Đăng nhập")}
              </button>
            </>
          )}
          {mode === "2fa" && (
            <>
              {t("Không phải bạn?")}{" "}
              <button type="button" onClick={() => { setMode("login"); setErr(""); setMsg(""); }} className="font-bold text-brand-600">
                {t("Quay lại đăng nhập")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Link/nút mở popup auth: khi AuthModal đang có trên trang (khung công
 * khai) thì mở TẠI CHỖ qua sự kiện; nếu không (trang không gắn popup)
 * thì rơi về điều hướng /?auth=... như thường. href vẫn là URL popup
 * đầy đủ nên không-JS vẫn chạy.
 */
export function AuthOpenLink({ mode, next, className, children }: { mode: AuthPopupMode; next?: string; className?: string; children: React.ReactNode }) {
  return (
    <a
      href={authPopupUrl(mode, { next })}
      className={className}
      onClick={(e) => {
        if ((window as unknown as { __bntAuthModal?: boolean }).__bntAuthModal) {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent("bnt-auth-open", { detail: { mode, next } }));
        }
      }}
    >
      {children}
    </a>
  );
}

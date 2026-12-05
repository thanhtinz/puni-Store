import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { Flash } from "@/components/ui";
import { forgotPasswordAction } from "@/app/actions/password-reset";
import { authCardCls, authSwitchCardCls, authInpCls, authBtnCls } from "@/lib/auth-ui";
import { getServerI18n } from "@/lib/lang-server";
import { getSettings } from "@/lib/settings";
import { RecaptchaWidget } from "@/components/recaptcha";
import { TurnstileWidget } from "@/components/turnstile";

export default async function ForgotPasswordPage( { searchParams: searchParamsPromise }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const searchParams = await searchParamsPromise;
  const settings = await getSettings().catch(() => null);
  const { L, Ld } = await getServerI18n();
  return (
    <AuthShell
      switchCard={
        <div className={authSwitchCardCls}>
          {L("Bạn đã có tài khoản?")}{" "}
          <Link href="/?auth=login" className="font-bold text-brand-600">
            {L("Đăng nhập")}
          </Link>
        </div>
      }
    >
      <div className={authCardCls}>
        <h1 className="text-center text-2xl font-extrabold text-slate-900">{L("Quên mật khẩu")}</h1>
        <p className="mb-7 mt-2 text-center text-sm text-slate-500">{L("Nhập email để nhận mã đặt lại mật khẩu")}</p>
        <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
        <form action={forgotPasswordAction} className="space-y-4">
          <input className={authInpCls} name="email" type="email" required autoComplete="email" placeholder={L("Địa chỉ Email")} aria-label={L("Địa chỉ Email")} />
          {settings?.recaptcha_enabled === "1" && settings?.recaptcha_forgot === "1" && settings?.recaptcha_site_key ? <RecaptchaWidget siteKey={settings.recaptcha_site_key} /> : null}
          {settings?.turnstile_enabled === "1" && settings?.turnstile_forgot === "1" && settings?.turnstile_site_key ? <TurnstileWidget siteKey={settings.turnstile_site_key} /> : null}
          <button className={authBtnCls}>{L("Gửi mã đặt lại")}</button>
        </form>
        <div className="mt-4 text-center text-sm">
          <Link href="/reset-password" className="font-semibold text-brand-600 hover:underline">
            {L("Đã có mã? Nhập mã đặt lại mật khẩu")}
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}

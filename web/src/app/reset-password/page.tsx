import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { Flash } from "@/components/ui";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { authCardCls, authSwitchCardCls, authInpCls, authBtnCls } from "@/lib/auth-ui";
import { checkPasswordResetToken } from "@/lib/password-reset";
import { resetPasswordCodeAction } from "@/app/actions/password-reset";
import { getServerI18n } from "@/lib/lang-server";

export const dynamic = "force-dynamic";

/** Hai chế độ: ?token= là đường LINK đã phát hành trước đó; mặc định là
 *  đường MÃ 6 số (đợt auth 2026-11-15) — nhập email + mã + mật khẩu mới. */
export default async function ResetPasswordPage( { searchParams: searchParamsPromise }: { searchParams: Promise<{ token?: string; email?: string; msg?: string; err?: string }> }) {
  const searchParams = await searchParamsPromise;
  const { L, Ld } = await getServerI18n();
  const token = searchParams.token || "";
  if (!token) {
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
          <h1 className="text-center text-2xl font-extrabold text-slate-900">{L("Đặt lại mật khẩu")}</h1>
          <p className="mb-7 mt-2 text-center text-sm text-slate-500">{L("Nhập mã xác thực đã gửi tới email cùng mật khẩu mới của bạn.")}</p>
          <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
          <form action={resetPasswordCodeAction} className="space-y-4">
            <input className={authInpCls} name="email" type="email" required autoComplete="email" defaultValue={searchParams.email || ""} placeholder={L("Địa chỉ Email")} aria-label={L("Địa chỉ Email")} />
            <input className={authInpCls} name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder={L("Mã xác thực 6 số")} aria-label={L("Mã xác thực 6 số")} />
            <input className={authInpCls} name="password" type="password" required autoComplete="new-password" placeholder={L("Mật khẩu mới")} aria-label={L("Mật khẩu mới")} />
            <input className={authInpCls} name="confirmPassword" type="password" required autoComplete="new-password" placeholder={L("Nhập lại mật khẩu mới")} aria-label={L("Nhập lại mật khẩu mới")} />
            <button className={authBtnCls}>{L("Đặt lại mật khẩu")}</button>
          </form>
          <div className="mt-4 text-center text-sm">
            <Link href="/forgot-password" className="font-semibold text-brand-600 hover:underline">
              {L("Chưa có mã? Yêu cầu mã mới")}
            </Link>
          </div>
        </div>
      </AuthShell>
    );
  }
  // Chỉ KIỂM TRA (không tiêu thụ) khi render — token chỉ bị dùng khi gửi form.
  const chk = await checkPasswordResetToken(token);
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
      {chk.state === "ok" ? (
        <div className={authCardCls}>
          <h1 className="text-center text-2xl font-extrabold text-slate-900">{L("Đặt lại mật khẩu")}</h1>
          <p className="mb-7 mt-2 text-center text-sm text-slate-500">{L("Nhập mật khẩu mới cho tài khoản của bạn")}</p>
          <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
          <ResetPasswordForm token={token} />
        </div>
      ) : (
        <div className={`${authCardCls} text-center`}>
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-rose-100 text-2xl text-rose-600">!</div>
          <h1 className="text-2xl font-extrabold text-slate-900">{chk.state === "expired" ? L("Liên kết đã hết hạn") : L("Liên kết không hợp lệ")}</h1>
          <p className="mt-2 text-sm text-slate-500">
            {chk.state === "expired" ? L("Liên kết đặt lại mật khẩu đã hết hạn. Hãy yêu cầu liên kết mới.") : L("Liên kết đặt lại mật khẩu không hợp lệ hoặc đã được sử dụng.")}
          </p>
          <Link href="/forgot-password" className="btn-primary mt-6 inline-flex">{L("Yêu cầu liên kết mới")}</Link>
        </div>
      )}
    </AuthShell>
  );
}

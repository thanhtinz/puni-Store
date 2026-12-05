import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { Flash } from "@/components/ui";
import { authCardCls, authInpCls, authBtnCls } from "@/lib/auth-ui";
import { verifyEmailByToken } from "@/lib/email-verify";
import { verifyEmailCodeAction, resendEmailCodeAction } from "@/app/actions/email-code";
import { getServerI18n } from "@/lib/lang-server";
import { I } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Hai chế độ: ?token= là đường LINK cũ (đổi email/gửi lại trong Hồ sơ);
 *  mặc định là đường MÃ 6 số của đăng ký mới (đợt auth 2026-11-15) —
 *  nhập đúng mã là tài khoản được kích hoạt + đăng nhập ngay. */
export default async function VerifyEmailPage( { searchParams: searchParamsPromise }: { searchParams: Promise<{ token?: string; email?: string; msg?: string; err?: string }> }) {
  const searchParams = await searchParamsPromise;
  const { L, Ld } = await getServerI18n();
  if (searchParams.token) {
    const result = await verifyEmailByToken(searchParams.token);
    return (
      <AuthShell>
        <div className={`${authCardCls} text-center`}>
          {result === "ok" ? (
            <>
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 [&_svg]:h-7 [&_svg]:w-7">{I.check}</div>
              <h1 className="text-2xl font-extrabold text-slate-900">{L("Đã xác thực email")}</h1>
              <p className="mt-2 text-sm text-slate-500">{L("Địa chỉ email của bạn đã được xác thực thành công.")}</p>
            </>
          ) : (
            <>
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-rose-100 text-rose-600 [&_svg]:h-7 [&_svg]:w-7">{I.alert}</div>
              <h1 className="text-2xl font-extrabold text-slate-900">{result === "expired" ? L("Liên kết đã hết hạn") : L("Liên kết không hợp lệ")}</h1>
              <p className="mt-2 text-sm text-slate-500">{L("Hãy đăng nhập rồi bấm \"Gửi lại email xác thực\" trong mục Hồ sơ để nhận liên kết mới.")}</p>
            </>
          )}
          <Link href="/dashboard/ho-so" className="btn-primary mt-6 inline-flex">{L("Về trang Hồ sơ")}</Link>
        </div>
      </AuthShell>
    );
  }
  const email = searchParams.email || "";
  return (
    <AuthShell>
      <div className={authCardCls}>
        <h1 className="text-center text-2xl font-extrabold text-slate-900">{L("Kích hoạt tài khoản")}</h1>
        <p className="mb-7 mt-2 text-center text-sm text-slate-500">{L("Nhập mã xác thực 6 số vừa được gửi tới email của bạn để kích hoạt tài khoản.")}</p>
        <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
        <form action={verifyEmailCodeAction} className="space-y-4">
          <input className={authInpCls} name="email" type="email" required autoComplete="email" defaultValue={email} placeholder={L("Địa chỉ Email")} aria-label={L("Địa chỉ Email")} />
          <input className={authInpCls} name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder={L("Mã xác thực 6 số")} aria-label={L("Mã xác thực 6 số")} />
          <button className={authBtnCls}>{L("Kích hoạt tài khoản")}</button>
          <button formAction={resendEmailCodeAction} className="w-full text-center text-sm font-semibold text-brand-600 hover:underline">
            {L("Chưa nhận được mã? Gửi lại mã")}
          </button>
        </form>
      </div>
    </AuthShell>
  );
}

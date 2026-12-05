import Link from "next/link";
import { authPopupUrl } from "@/lib/auth-popup";
import { prisma } from "@/lib/db";
import { redirect } from "next/navigation";
import { getCurrentUser, getSession, currentIp } from "@/lib/auth";
import { revokeSessionAction, revokeOtherSessionsAction } from "@/app/actions/sessions";
import { Flash, Stat, I, Badge, DeviceTile, deviceKind } from "@/components/ui";
import { updateProfileAction, changePasswordAction, regenApiKeyAction, resendEmailVerificationAction } from "@/app/actions/user";
import { logoutAction } from "@/app/actions/auth";
import { CopyBtn, ApiKeyReveal } from "@/components/client";
import { TwoFactorCard } from "@/components/two-factor";
import { PasskeySection } from "@/components/passkey";
import { McpConnectCard } from "@/components/mcp-connect";
import { WhitelistForm } from "@/components/whitelist-form";
import { ProfileTabs } from "@/components/profile-tabs";
import { backupCodesLeft } from "@/lib/twofa";
import { getSettings, siteUrlFromSettings } from "@/lib/settings";
import { LEVEL_NAME, num, dt, dshort, relTime } from "@/lib/format";
import { getServerI18n } from "@/lib/lang-server";
import { regularPremiumWhere } from "@/lib/order-scope";

export const dynamic = "force-dynamic";

/** Tên thiết bị thân thiện từ userAgent: "Chrome · Windows"; không suy ra được thì null. */
function parseUaLabel(ua?: string | null): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : null;
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : null;
  if (browser && os) return `${browser} · ${os}`;
  return browser || os;
}

/** Tài khoản — bố cục theo panel mẫu: đầu trang avatar + huy hiệu, 4 thẻ nhỏ,
 *  3 tab Hồ sơ cá nhân | Kết nối API | Bảo mật. */
export default async function ProfilePage( { searchParams: searchParamsPromise }: { searchParams: Promise<{ msg?: string; err?: string; tab?: string; bat2fa?: string }> }) {
  const searchParams = await searchParamsPromise;
  const user = await getCurrentUser();
  if (!user) redirect(authPopupUrl("login"));
  const { L, Ld, M } = await getServerI18n();
  const tab = searchParams.tab === "api" ? "api" : searchParams.tab === "security" ? "security" : "profile";
  const s = await getSettings();
  // Công tắc module API (đợt 126): tắt thì tab Kết nối API bị chặn ở máy
  // chủ (key + whitelist IP + tạo key mới đều thuộc module này), các tab
  // hồ sơ/bảo mật còn lại không đổi.
  if (tab === "api" && s.module_api === "0") { const { redirect } = await import("next/navigation"); redirect("/dashboard/ho-so"); }
  const [preCount, commissionAgg, loginHistory, mySessions, curSession, myPasskeys] = await Promise.all([
    prisma.premiumOrder.count({ where: regularPremiumWhere(user.id) }),
    prisma.transaction.aggregate({ where: { userId: user.id, type: { in: ["REFERRAL_COMMISSION", "PANEL_COMMISSION"] }, amount: { gt: 0 } }, _sum: { amount: true } }),
    prisma.loginEvent.findMany({ where: { userId: user.id }, orderBy: { id: "desc" }, take: 20 }),
    prisma.userSession.findMany({ where: { userId: user.id }, orderBy: { id: "desc" }, take: 20 }),
    getSession(),
    prisma.userPasskey.findMany({ where: { userId: user.id }, orderBy: { id: "desc" } }),
  ]);
  const myIp = await currentIp();
  const adminMust2fa = searchParams.bat2fa === "1" || ((user.role === "ADMIN" || user.role === "STAFF") && s.admin_2fa_required !== "0");
  const initials = (user.fullName || user.username).trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const endpoint = `${siteUrlFromSettings(s)}/api/v2`;
  const passwordForm = (
    <form action={changePasswordAction} className="card space-y-4 p-6">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-500/30">{I.lock}</span>
        <div className="font-bold text-slate-900">{L("Đổi mật khẩu")}</div>
      </div>
      <div><label className="lbl">{L("Mật khẩu hiện tại")}</label><input className="inp" name="oldPassword" type="password" required /></div>
      <div><label className="lbl">{L("Mật khẩu mới")}</label><input className="inp" name="newPassword" type="password" required minLength={6} /></div>
      <div><label className="lbl">{L("Xác nhận mật khẩu mới")}</label><input className="inp" name="newPassword2" type="password" required minLength={6} /></div>
      <div className="border-t border-slate-100 pt-4">
        <div className="text-sm font-bold text-slate-800">{L("Yêu cầu mật khẩu mới")}</div>
        <ul className="mt-2 space-y-1.5 text-sm text-slate-500">
          <li className="flex gap-2"><span className="shrink-0 text-emerald-500 [&_svg]:h-4 [&_svg]:w-4">{I.check}</span>{`${L("Ít nhất ")}${s.password_min_length || 8}${L(" ký tự")}`}</li>
          {s.pw_require_upper === "1" && <li className="flex gap-2"><span className="shrink-0 text-emerald-500 [&_svg]:h-4 [&_svg]:w-4">{I.check}</span>{L("Có ít nhất 1 chữ hoa (A–Z)")}</li>}
          {s.pw_require_number === "1" && <li className="flex gap-2"><span className="shrink-0 text-emerald-500 [&_svg]:h-4 [&_svg]:w-4">{I.check}</span>{L("Có ít nhất 1 chữ số (0–9)")}</li>}
          {s.pw_require_special === "1" && <li className="flex gap-2"><span className="shrink-0 text-emerald-500 [&_svg]:h-4 [&_svg]:w-4">{I.check}</span>{L("Có ít nhất 1 ký tự đặc biệt (vd: !@#$%)")}</li>}
          <li className="flex gap-2"><span className="shrink-0 text-emerald-500 [&_svg]:h-4 [&_svg]:w-4">{I.check}</span>{L("Sau khi đổi, mọi phiên đăng nhập khác sẽ tự đăng xuất")}</li>
          <li className="flex gap-2"><span className="shrink-0 text-emerald-500 [&_svg]:h-4 [&_svg]:w-4">{I.check}</span>{L("Mật khẩu được lưu dạng mã hoá một chiều, hệ thống không xem được mật khẩu gốc")}</li>
        </ul>
      </div>
      <button className="btn-dark">{L("Cập nhật mật khẩu")}</button>
    </form>
  );
  return (
    <div>
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-lg font-black text-white">{initials}</span>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{user.fullName || user.username}</h1>
            <Badge cls="bg-brand-100 text-brand-700">{L(LEVEL_NAME[user.level])}</Badge>
            <Badge cls="bg-emerald-100 text-emerald-700">{L("Tài khoản: Hoạt động")}</Badge>
          </div>
        </div>
      </div>
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />

      <div className="mt-5 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label={L("Đơn Premium")} value={num(preCount)} icon={I.gem} />
        <Stat label={L("Hoa hồng")} value={M(commissionAgg._sum.amount || 0)} icon={I.money} />
        <Stat label={L("Số dư")} value={M(user.balance)} icon={I.wallet} />
        <Stat label={L("Cấp bậc")} value={L(LEVEL_NAME[user.level])} icon={I.users} />
      </div>

      <ProfileTabs
        initial={tab}
        labels={{ profile: L("Hồ sơ cá nhân"), api: L("Kết nối API"), security: L("Bảo mật") }}
        profile={(
        <>
        <div className="mt-6 grid grid-cols-1 items-start gap-6 xl:grid-cols-3">
          <form action={updateProfileAction} className={`card space-y-4 p-6 ${s.pass_enabled === "1" ? "xl:col-span-2" : "xl:col-span-3"}`}>
            <div className="font-bold text-slate-900">{L("Hồ sơ cá nhân")}</div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div><label className="lbl">{L("Tên của bạn")}</label><input className="inp" name="fullName" defaultValue={user.fullName || ""} /></div>
              <div><label className="lbl">{L("Số điện thoại")}</label><input className="inp" name="phone" defaultValue={user.phone || ""} /></div>
            </div>
            <div>
              <label className="lbl">Email</label>
              <input className="inp" name="email" type="email" defaultValue={user.email} />
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                {user.emailVerified
                  ? <Badge cls="bg-emerald-100 text-emerald-700">{L("Email đã xác thực")}</Badge>
                  : <><Badge cls="bg-amber-100 text-amber-800">{L("Email chưa xác thực")}</Badge>
                      <form action={resendEmailVerificationAction}><button className="btn-ghost btn-sm">{L("Gửi lại email xác thực")}</button></form></>}
                <span className="text-xs text-slate-400">{L("Đổi email sẽ cần xác thực lại email mới.")}</span>
              </div>
            </div>
            <div>
              <label className="lbl">{L("Webhook URL — nhận thông báo khi đơn đổi trạng thái (không bắt buộc)")}</label>
              <input className="inp font-mono" name="webhookUrl" defaultValue={user.webhookUrl || ""} placeholder="https://he-thong-cua-ban.vn/webhook" />
              <p className="mt-1.5 text-xs text-slate-400">{L("Hệ thống POST JSON { event, code, status, note, at } tới URL này mỗi khi đơn hàng của bạn chuyển trạng thái.")}</p>
            </div>
            <div className="border-t border-slate-100 pt-4">
              <div className="font-bold text-slate-900">{L("Thông tin đăng nhập")}</div>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div><label className="lbl">{L("Tên đăng nhập")}</label><input className="inp font-mono" value={user.username} disabled /></div>
                <div><label className="lbl">{L("Ngày tham gia")}</label><input className="inp" value={dshort(user.createdAt)} disabled /></div>
              </div>
              <p className="mt-2 text-xs text-slate-400">{L("Đăng nhập gần nhất:")} {loginHistory[0] ? `${dt(loginHistory[0].createdAt)} · IP ${loginHistory[0].ip}` : L("chưa ghi nhận")} — {L("chi tiết ở tab Bảo mật.")}</p>
            </div>
            <button className="btn-primary">{L("Lưu thay đổi")}</button>
          </form>
          {s.pass_enabled === "1" && (
          <div className="space-y-6">
            
            
            
            {s.pass_enabled === "1" && (
              <div className="card p-6">
                <div className="font-bold text-slate-900">{(s.pass_name || "").trim() || "Pass"}</div>
                <div className="mt-3 space-y-1.5 text-sm text-slate-500">
                  <div className="flex justify-between"><span>{L("Trạng thái")}</span>{user.passExpiresAt && user.passExpiresAt > new Date()
                    ? user.passCancelledAt
                      ? <Badge cls="bg-amber-100 text-amber-700">{L("Đã huỷ")}</Badge>
                      : <Badge cls="bg-emerald-100 text-emerald-700">{L("Đang còn hạn")}</Badge>
                    : <Badge cls="bg-slate-100 text-slate-500">{L("Chưa kích hoạt")}</Badge>}</div>
                  {user.passExpiresAt && user.passExpiresAt > new Date() && (
                    <div className="flex justify-between"><span>{L("Hạn dùng tới")}</span><b className="text-slate-800">{dt(user.passExpiresAt)}</b></div>
                  )}
                  {user.passExpiresAt && user.passExpiresAt > new Date() && user.passTermMonths && (
                    <div className="flex justify-between"><span>{L("Kỳ đang dùng")}</span><b className="text-slate-800">{`${num(user.passTermMonths)} ${L("tháng")}`}</b></div>
                  )}
                  {user.passExpiresAt && user.passExpiresAt > new Date() && (
                    <div className="flex justify-between"><span>{L("Tự gia hạn")}</span><b className="text-slate-800">{user.passCancelledAt ? L("Tắt") : user.passAutoRenew ? L("Bật") : L("Tắt")}</b></div>
                  )}
                  {user.passExpiresAt && user.passExpiresAt > new Date() && user.passCancelledAt && (
                    <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[13px] text-amber-800">{L("Đã huỷ — dùng tới")} {dt(user.passExpiresAt)}</p>
                  )}
                  {parseFloat(s.pass_cashback_percent || "0") > 0 && <div className="flex justify-between"><span>{L("Hoàn tiền mỗi đơn")}</span><b className="text-brand-700">{s.pass_cashback_percent}%</b></div>}
                  {parseFloat(s.pass_discount_percent || "0") > 0 && <div className="flex justify-between"><span>{L("Giảm thêm khi thanh toán")}</span><b className="text-brand-700">{s.pass_discount_percent}%</b></div>}
                </div>
                <Link href="/pass" className="btn-ghost btn-sm mt-3">{user.passExpiresAt && user.passExpiresAt > new Date() ? L("Gia hạn") : L("Mua ngay")}</Link>
              </div>
            )}
          </div>
          )}
        </div>
        {s.module_api !== "0" && (
          <div className="mt-6">
            <McpConnectCard
            link={user.mcpToken ? `${siteUrlFromSettings(s)}/api/mcp/${user.mcpToken}` : null}
            lastUsedLabel={user.mcpLastUsedAt ? relTime(user.mcpLastUsedAt) : null}
          />
          </div>
        )}
        </>
        )}

        api={s.module_api === "0" ? null : (
        <div className="card mt-6 space-y-5 p-6">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-500/30">{I.key}</span>
            <div className="font-bold text-slate-900">{L("API kết nối tài khoản")}</div>
          </div>
          <div>
            <label className="lbl">API Endpoint</label>
            <div className="relative"><input className="inp font-mono pr-11" readOnly value={endpoint} /><span className="absolute right-1.5 top-1/2 -translate-y-1/2"><CopyBtn embedded text={endpoint} /></span></div>
          </div>
          <div>
            <label className="lbl">{L("API Key của tôi")}</label>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <ApiKeyReveal value={user.apiKey} />
              <form action={regenApiKeyAction}><button className="btn-danger btn-sm whitespace-nowrap !py-2.5">{L("Tạo mới khóa API")}</button></form>
            </div>
            <p className="mt-2 text-xs text-slate-400">{L("Trạng thái: Đang hoạt động. Giữ key bí mật như mật khẩu — tạo key mới sẽ làm key cũ hết hiệu lực ngay.")}</p>
          </div>
          <WhitelistForm enabled={user.apiKeyIpsEnabled ?? !!(user.apiKeyIps && user.apiKeyIps.trim())} ips={user.apiKeyIps || ""} myIp={myIp} />
          <div className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
            <b className="text-slate-800">{L("Hướng dẫn sử dụng API:")}</b> {L("xem tài liệu đầy đủ kèm ví dụ cURL/PHP/Python tại")}{" "}
            <Link href="/dashboard/api-docs" className="font-semibold text-brand-600">{L("Tài liệu API")}</Link>. {L("Dùng key này để đặt đơn, tra trạng thái và số dư tự động qua endpoint phía trên.")}
          </div>
        </div>
        )}

        security={(
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
            {passwordForm}
            <div className="space-y-6">
              <TwoFactorCard enabled={user.totpEnabled} backupLeft={backupCodesLeft(user.backupCodes)} required={adminMust2fa && !user.totpEnabled} />
              {s.passkeys_enabled !== "0" && (
                <PasskeySection passkeys={myPasskeys.map((p) => ({ id: p.id, deviceName: p.deviceName, createdAt: dt(p.createdAt), lastUsedAt: p.lastUsedAt ? dt(p.lastUsedAt) : null }))} />
              )}
            </div>
          </div>
          <div className="card p-5">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-500/30">{I.shield}</span>
              <div className="font-bold text-slate-900">{L("Tổng quan bảo mật")}</div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
              <div>
                <div className="text-xs font-semibold text-slate-400">{L("Xác thực hai lớp (2FA)")}</div>
                <div className="mt-1.5">{user.totpEnabled ? <Badge cls="bg-emerald-100 text-emerald-700">{L("Đang bật")}</Badge> : <Badge cls="bg-slate-100 text-slate-500">{L("Chưa bật")}</Badge>}</div>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-400">Passkey</div>
                <div className="mt-1.5 text-sm font-semibold text-slate-800">{myPasskeys.length > 0 ? `${myPasskeys.length} ${L("thiết bị")}` : L("Chưa có")}</div>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-400">{L("Phiên đang hoạt động")}</div>
                <div className="mt-1.5 text-sm font-semibold text-slate-800">{`${mySessions.filter((x) => !x.revokedAt).length} ${L("phiên")}`}</div>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-400">Email</div>
                <div className="mt-1.5">{user.emailVerified ? <Badge cls="bg-emerald-100 text-emerald-700">{L("Đã xác thực")}</Badge> : <Badge cls="bg-amber-100 text-amber-700">{L("Chưa xác thực")}</Badge>}</div>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-400">{L("Đăng nhập gần nhất")}</div>
                <div className="mt-1.5 text-sm font-semibold text-slate-800">{loginHistory[0] ? <>{Ld(relTime(loginHistory[0].createdAt))} · IP {loginHistory[0].ip}</> : L("Chưa ghi nhận")}</div>
              </div>
            </div>
          </div>
            <div className="card space-y-4 p-6">
              <div className="font-bold text-slate-900">{L("Phiên đăng nhập")}</div>
              <p className="text-sm text-slate-500">{L("Các thiết bị đang đăng nhập tài khoản của bạn. Thấy thiết bị lạ? Đăng xuất thiết bị đó ngay và đổi mật khẩu.")}</p>
              <div className="grid gap-2 xl:grid-cols-2">
                {mySessions.length === 0 ? (
                  <p className="text-sm text-slate-400">{L("Chưa có phiên nào được ghi nhận (phiên tạo trước bản cập nhật bảo mật sẽ xuất hiện ở lần đăng nhập tới).")}</p>
                ) : mySessions.slice(0, 8).map((sess) => {
                  const isCurrent = !!curSession?.sid && sess.sid === curSession.sid;
                  return (
                    <div key={sess.id} className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 px-4 py-3">
                      <DeviceTile ua={sess.userAgent} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-slate-800" title={sess.userAgent || undefined}>{parseUaLabel(sess.userAgent) || sess.userAgent || L("Thiết bị không rõ")}</div>
                        <div className="text-xs text-slate-400">{`IP ${sess.ip}${L(" · Đăng nhập ")}${dt(sess.createdAt)}${L(" · Hoạt động gần nhất ")}${relTime(sess.lastSeenAt)}`}</div>
                      </div>
                      {sess.revokedAt ? <Badge cls="bg-slate-200 text-slate-500">{L("Đã đăng xuất")}</Badge> : isCurrent ? <Badge cls="bg-emerald-100 text-emerald-700">{L("Thiết bị này")}</Badge> : (
                        <form action={revokeSessionAction}><input type="hidden" name="id" value={sess.id} /><button className="btn-ghost btn-sm !text-rose-600">{L("Đăng xuất")}</button></form>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-2">
                <form action={logoutAction}><button className="btn-ghost">{L("Đăng xuất khỏi thiết bị này")}</button></form>
                <form action={revokeOtherSessionsAction}><button className="btn-ghost !text-rose-600">{L("Đăng xuất tất cả thiết bị khác")}</button></form>
              </div>
            </div>
          <div className="card overflow-x-auto">
            <div className="border-b border-slate-100 px-5 py-4 font-bold text-slate-900">{L("Lịch sử đăng nhập của bạn")}</div>
            {loginHistory.length === 0 ? (
              <p className="px-5 py-4 text-sm text-slate-400">{L("Chưa có lần đăng nhập nào được ghi nhận.")}</p>
            ) : (
              <table className="w-full min-w-[640px]">
                <thead><tr><th className="th">{L("Kết quả")}</th><th className="th">IP</th><th className="th">{L("Thiết bị / trình duyệt")}</th><th className="th">{L("Chi tiết")}</th><th className="th">{L("Thời gian")}</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {loginHistory.map((ev, i) => (
                    <tr key={ev.id} className={i % 2 === 1 ? "bg-slate-50" : undefined}>
                      <td className="td">{ev.success ? <Badge cls="bg-emerald-100 text-emerald-700">{L("Thành công")}</Badge> : <Badge cls="bg-rose-100 text-rose-700">{L("Thất bại")}</Badge>}</td>
                      <td className="td font-mono text-[13px]">{ev.ip}{ev.isNewDevice ? <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700">{L("Thiết bị mới")}</span> : null}</td>
                      <td className="td max-w-[280px] truncate text-slate-500" title={ev.userAgent || undefined}><span className="mr-1.5 inline-flex align-middle text-slate-400 [&_svg]:h-4 [&_svg]:w-4">{deviceKind(ev.userAgent) === "phone" ? I.phone : I.monitor}</span>{ev.userAgent || "—"}</td>
                      <td className="td text-slate-500">{ev.reason ? Ld(ev.reason) : "—"}</td>
                      <td className="td whitespace-nowrap text-slate-500">{dt(ev.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
      />
    </div>
  );
}

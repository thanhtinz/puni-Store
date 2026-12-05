import Link from "next/link";
import { cookies } from "next/headers";
import { requireAdminPage, currentIp } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getSettings, adminListPageSize } from "@/lib/settings";
import { PageHead, Flash, Empty, Badge, Stat, CardHead, I, RiskBar, deviceKind } from "@/components/ui";
import { AdminFamilyTabs } from "@/components/admin-tabs";
import { CopyBtn } from "@/components/client";
import { saveIpBanAction, deleteIpBanAction, saveSecurityPolicyAction, saveStepupPolicyAction } from "@/app/actions/admin-features";
import { toggleLockdownAction, riskRecalcAction, riskReviewAction, riskSaveSettingsAction, rotateSessionSecretAction, rotateCronSecretAction, clearCronSecretOnceAction } from "@/app/actions/security-center";
import { adminSaveSettings } from "@/app/actions/admin";
import { verifyAuditChain, ACTION_LABEL } from "@/lib/audit";
import { isRiskRestricted, RISK_LEVEL_LABEL, riskFactorText, type RiskFactor } from "@/lib/risk";
import { num, dt } from "@/lib/format";
import { getServerI18n } from "@/lib/lang-server";

export const dynamic = "force-dynamic";

/** TRANG BẢO MẬT DUY NHẤT của admin (luật gộp trang của Tín 2026-11-15:
 *  trước đây bảo mật rải ở 4 nơi — Trung tâm bảo mật, Bảo mật nâng cao,
 *  Phát hiện rủi ro và tab Bảo mật trong Cấu hình). Nay tất cả nằm ở đây,
 *  chia tab: bấm tab nào mở panel đó. Hai URL cũ /admin/trung-tam-bao-mat
 *  và /admin/rui-ro chỉ còn là chuyển hướng về tab tương ứng. */

const LEVEL_BADGE: Record<string, string> = {
  LOW: "bg-slate-100 text-slate-600",
  MEDIUM: "bg-amber-100 text-amber-700",
  HIGH: "bg-orange-100 text-orange-700",
  CRITICAL: "bg-rose-100 text-rose-700",
};

function actionBadgeCls(action: string): string {
  if (action === "balance.adjust" || action.startsWith("deposit.")) return "bg-brand-100 text-brand-700";
  if (action.startsWith("security.") || action.startsWith("lockdown.") || action.startsWith("secret.") || action.startsWith("apikey.")) return "bg-slate-200 text-slate-700";
  if (action.startsWith("risk.")) return "bg-amber-100 text-amber-700";
  if (action.startsWith("user.")) return "bg-brand-50 text-brand-600";
  return "bg-slate-100 text-slate-600";
}

const TAB_IDS = ["tong-quan", "rui-ro", "chinh-sach", "captcha-phien", "khoa-bi-mat", "nhat-ky"];

export default async function AdminSecurity({ searchParams: searchParamsPromise }: { searchParams: Promise<{ msg?: string; err?: string; tab?: string; fail?: string; action?: string; actor?: string; page?: string }> }) {
  const searchParams = await searchParamsPromise;
  const PAGE_SIZE = await adminListPageSize();
  await requireAdminPage();
  const { L, Ld, M } = await getServerI18n(null);
  const onlyFail = searchParams.fail === "1";
  const now = Date.now();
  const d1 = new Date(now - 24 * 3600 * 1000);
  const d7 = new Date(now - 7 * 24 * 3600 * 1000);
  const page = Math.max(1, parseInt(searchParams.page || "1") || 1);
  const actionFilter = (searchParams.action || "").trim();
  const actorFilter = (searchParams.actor || "").trim();
  const auditWhere: any = { scope: "mother" };
  if (actionFilter) auditWhere.action = { contains: actionFilter };
  if (actorFilter) auditWhere.actorName = { contains: actorFilter };

  const [s, fail24, fail7, newDevices7, ipBanCount, totalUsers, users2fa, adminsNo2fa, auditTotal, audits, chain, bans, activity, logins, myIp] = await Promise.all([
    getSettings(),
    prisma.loginEvent.count({ where: { success: false, createdAt: { gte: d1 } } }),
    prisma.loginEvent.count({ where: { success: false, createdAt: { gte: d7 } } }),
    prisma.loginEvent.count({ where: { isNewDevice: true, createdAt: { gte: d7 } } }),
    prisma.ipBan.count(),
    prisma.user.count(),
    prisma.user.count({ where: { totpEnabled: true } }),
    prisma.user.findMany({ where: { role: { in: ["ADMIN", "STAFF"] }, totpEnabled: false }, select: { username: true, role: true }, take: 20 }),
    prisma.auditLog.count({ where: auditWhere }),
    prisma.auditLog.findMany({ where: auditWhere, orderBy: { id: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    verifyAuditChain(),
    prisma.ipBan.findMany({ orderBy: { id: "desc" }, take: 200 }),
    prisma.apiLog.findMany({ where: { kind: { in: ["bulk_price", "email_marketing", "cleanup", "price_change"] } }, orderBy: { id: "desc" }, take: 15 }),
    prisma.loginEvent.findMany({ where: onlyFail ? { success: false } : {}, orderBy: { id: "desc" }, take: 50 }),
    currentIp(),
  ]);
  const riskTh = { watch: parseInt(s.risk_watch) || 40, restrict: parseInt(s.risk_restrict) || 70, critical: parseInt(s.risk_critical) || 90 };
  const [topRiskRaw, riskWatchCount, riskRestrictedCount] = await Promise.all([
    prisma.user.findMany({ where: { riskScore: { gt: 0 } }, orderBy: { riskScore: "desc" }, take: 15, select: { id: true, username: true, role: true, riskScore: true, riskLevel: true, riskFactors: true, riskUpdatedAt: true, riskReviewedAt: true } }),
    prisma.user.count({ where: { riskScore: { gte: riskTh.watch } } }),
    prisma.user.count({ where: { riskScore: { gte: riskTh.restrict } } }),
  ]);
  const topRisk = await Promise.all(topRiskRaw.map(async (u) => ({ ...u, restrictedNow: await isRiskRestricted(u.id) })));

  // Phát hiện rủi ro theo hành vi (trước là trang riêng /admin/rui-ro)
  const hourAgo = new Date(now - 3600_000);
  const dayAgo = new Date(now - 86400_000);
  const [rapidUsers, sharedBuyers, bigDeposits, refundHeavy] = await Promise.all([
    prisma.premiumOrder.groupBy({ by: ["userId"], where: { createdAt: { gte: hourAgo } }, _count: true, orderBy: { _count: { id: "desc" } }, take: 10 }).then(async (rows) => {
      const ids = rows.filter((r) => r._count >= 5).map((r) => r.userId);
      const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true } });
      const name = new Map(users.map((u) => [u.id, u.username]));
      return rows.filter((r) => r._count >= 5).map((r) => ({ userId: r.userId, username: name.get(r.userId) || `#${r.userId}`, count: r._count }));
    }),
    prisma.premiumOrder.groupBy({ by: ["buyerInfo"], where: { createdAt: { gte: dayAgo }, buyerInfo: { not: null } }, _count: true, orderBy: { _count: { id: "desc" } }, take: 30 }).then(async (rows) => {
      const out: { buyer: string; users: number; orders: number }[] = [];
      for (const r of rows.slice(0, 10)) {
        if (!r.buyerInfo || !r.buyerInfo.trim()) continue;
        const distinct = await prisma.premiumOrder.groupBy({ by: ["userId"], where: { buyerInfo: r.buyerInfo, createdAt: { gte: dayAgo } } });
        if (distinct.length >= 3) out.push({ buyer: r.buyerInfo, users: distinct.length, orders: r._count });
      }
      return out;
    }),
    prisma.deposit.findMany({ where: { status: "PENDING", amount: { gte: 50000 } }, orderBy: { id: "desc" }, take: 10, include: { user: true } }),
    prisma.premiumOrder.groupBy({ by: ["userId"], where: { status: "REFUNDED", createdAt: { gte: dayAgo } }, _count: true, orderBy: { _count: { id: "desc" } }, take: 10 }).then(async (rows) => {
      const ids = rows.filter((r) => r._count >= 3).map((r) => r.userId);
      const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true } });
      const name = new Map(users.map((u) => [u.id, u.username]));
      return rows.filter((r) => r._count >= 3).map((r) => ({ userId: r.userId, username: name.get(r.userId) || `#${r.userId}`, count: r._count }));
    }),
  ]);

  const cronOnce = (await cookies()).get("smmv2_cron_once")?.value || "";
  const sessionRotatedAt = parseInt(s.session_secret_rotated_at || "") || 0;
  const pct2fa = totalUsers > 0 ? Math.round((users2fa / totalUsers) * 100) : 0;
  const lockdownOn = s.emergency_lockdown === "1";
  const totalPages = Math.max(1, Math.ceil(auditTotal / PAGE_SIZE));
  const warnings: string[] = [];
  if (lockdownOn) warnings.push(L("Khoá khẩn cấp đang BẬT — khách không đăng nhập/giao dịch được. Lý do: ") + (s.lockdown_reason || L("(không ghi)")));
  if (adminsNo2fa.length) warnings.push(adminsNo2fa.length + L(" tài khoản quản trị chưa bật 2FA: ") + adminsNo2fa.map((u) => u.username).join(", "));
  if (!chain.ok) warnings.push(L("CẢNH BÁO: chuỗi hash của AuditLog bị gãy tại bản ghi #") + chain.brokenAt + L(" — nhật ký có thể đã bị can thiệp!"));
  const KIND_LABEL: Record<string, string> = { bulk_price: "Chỉnh giá hàng loạt", email_marketing: "Gửi email marketing", cleanup: "Dọn dẹp hệ thống", price_change: "Nguồn đổi giá vốn" };
  const warnBox = "rounded-xl bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-amber-700";

  const initialTab = TAB_IDS.includes(searchParams.tab || "")
    ? (searchParams.tab as string)
    : searchParams.action || searchParams.actor || searchParams.page || searchParams.fail ? "nhat-ky" : "tong-quan";

  return (
    <div>
      <PageHead title={L("Bảo mật")} />
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Stat label={L("Đăng nhập thất bại 24 giờ")} value={String(fail24)} icon={I.shield} tone="rose" />
        <Stat label={L("Đăng nhập thất bại 7 ngày")} value={String(fail7)} icon={I.shield} tone="amber" />
        <Stat label={L("Thiết bị mới 7 ngày")} value={String(newDevices7)} icon={I.server} tone="brand" />
        <Stat label={L("IP đang bị chặn")} value={String(ipBanCount)} icon={I.list} tone="slate" />
        <Stat label={L("Tài khoản đã bật 2FA")} value={`${pct2fa}%`} sub={users2fa + "/" + totalUsers + L(" tài khoản")} icon={I.check} tone="emerald" />
        <Stat label={L("Quản trị chưa bật 2FA")} value={String(adminsNo2fa.length)} sub={adminsNo2fa.length ? adminsNo2fa.map((u) => u.username).join(", ") : L("Tất cả quản trị đã bật 2FA")} icon={I.users} tone={adminsNo2fa.length ? "rose" : "emerald"} />
      </div>

      {warnings.length > 0 && (
        <div className="card mt-6 border-rose-200 bg-rose-50 p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-slate-600 to-slate-800 text-white shadow-lg shadow-slate-500/30">{I.alert}</span>
            <div className="font-bold text-rose-800">{Ld("Cảnh báo đang hoạt động")}</div>
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-rose-700">
            {warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </div>
      )}

      <AdminFamilyTabs
        key={initialTab}
        initial={initialTab}
        tabs={[
          { id: "tong-quan", label: "Tổng quan & khoá khẩn cấp", content: (
      <div className="card overflow-hidden">
          <CardHead icon={I.lock} tone={lockdownOn ? "rose" : "slate"} title={Ld("Khoá khẩn cấp (Emergency Lockdown)")}>
            {lockdownOn ? <Badge cls="bg-rose-100 text-rose-700">{L("ĐANG BẬT")}</Badge> : <Badge cls="bg-emerald-100 text-emerald-700">{L("Đang tắt")}</Badge>}
          </CardHead>
          <div className="grid gap-6 p-5 pt-4 lg:grid-cols-2">
          <div>
          <p className="text-sm text-slate-500">{L("Khi bật: khách không đăng nhập mới và không đặt đơn/nạp tiền/mua gói được; tài khoản quản trị vẫn vào quản trị bình thường để xử lý sự cố.")}</p>
          {lockdownOn && s.lockdown_reason ? <div className="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">{L("Trạng thái hiện tại: Đang bật — ")}{s.lockdown_reason}</div> : null}
          </div>
          <div>
          {lockdownOn ? (
            <form action={toggleLockdownAction}>
              <input type="hidden" name="enable" value="0" />
              <button className="btn-primary w-full">{L("Tắt khoá khẩn cấp — mở lại hệ thống")}</button>
              <p className="mt-2 text-xs text-slate-400">{L("Thao tác yêu cầu xác thực lại (step-up) và được ghi vào nhật ký bất biến.")}</p>
            </form>
          ) : (
            <form action={toggleLockdownAction} className="space-y-3">
              <input type="hidden" name="enable" value="1" />
              <div>
                <label className="lbl">{L("Lý do khoá (hiện cho khách)")}</label>
                <input className="inp" name="reason" maxLength={300} placeholder={L("VD: Bảo trì hệ thống thanh toán")} />
              </div>
              <button className="btn-danger w-full">{L("Bật khoá khẩn cấp")}</button>
              <p className="text-xs text-slate-400">{L("Thao tác yêu cầu xác thực lại (step-up), ghi nhật ký bất biến và gửi cảnh báo cho admin qua các kênh đã cấu hình.")}</p>
            </form>
          )}
          </div>
          </div>
        </div>
          ) },
          { id: "rui-ro", label: "Rủi ro & gian lận", content: (
            <>
      <div className="card overflow-x-auto">
        <CardHead icon={I.chart} tone="amber" title={Ld("Rủi ro & gian lận")}>
          <Badge cls="bg-amber-100 text-amber-700">{riskWatchCount}{L(" tài khoản cần theo dõi")}</Badge>
          <Badge cls="bg-rose-100 text-rose-700">{riskRestrictedCount}{L(" tài khoản điểm cao")}</Badge>
        </CardHead>
        <p className="border-b border-slate-100 px-5 py-3 text-sm text-slate-500">{L("Điểm rủi ro 0–100 tự tính từ hành vi đăng nhập, nạp tiền, đơn hàng và API. Từ ")}{riskTh.restrict}{L(" điểm hệ thống tự chặn tạo đơn/nạp mới cho tới khi được duyệt; từ ")}{riskTh.critical}{L(" điểm là cấp nghiêm trọng chờ duyệt — hệ thống không tự khoá tiền hay khoá tài khoản.")}</p>
        {topRisk.length === 0 ? <Empty text={L("Chưa có tài khoản nào có điểm rủi ro")} /> : (
          <table className="w-full min-w-[820px]">
            <thead><tr><th className="th">{L("Tài khoản")}</th><th className="th">{L("Điểm rủi ro")}</th><th className="th">{L("Yếu tố chính")}</th><th className="th">{L("Trạng thái")}</th><th className="th"></th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {topRisk.map((u, i) => {
                const fs = ((u.riskFactors as RiskFactor[] | null) || []).slice(0, 3);
                return (
                  <tr key={u.id} className={i % 2 ? "bg-slate-50/60" : undefined}>
                    <td className="td"><Link className="font-semibold text-brand-600" href={`/admin/nguoi-dung/${u.id}`}>{u.username}</Link><span className="block text-xs text-slate-400">{L("Khách web mẹ")}{u.riskUpdatedAt ? L(" · tính lúc ") + dt(u.riskUpdatedAt) : ""}</span></td>
                    <td className="td">
                      <div className="flex items-center gap-2">
                        <RiskBar score={u.riskScore} watch={riskTh.watch} restrict={riskTh.restrict} critical={riskTh.critical} className="w-28" />
                        <b>{u.riskScore}</b>
                        <Badge cls={LEVEL_BADGE[u.riskLevel] || LEVEL_BADGE.LOW}>{Ld(RISK_LEVEL_LABEL[u.riskLevel] || u.riskLevel)}</Badge>
                      </div>
                    </td>
                    <td className="td max-w-[300px] text-xs text-slate-500">{fs.length ? fs.map((f) => `${riskFactorText(f, Ld)} (+${f.points})`).join("; ") : "—"}</td>
                    <td className="td">{u.restrictedNow ? <Badge cls="bg-rose-100 text-rose-700">{L("Đang bị hạn chế")}</Badge> : u.riskReviewedAt ? <Badge cls="bg-emerald-100 text-emerald-700">{L("Đã duyệt")}</Badge> : <Badge cls="bg-slate-100 text-slate-500">{L("Bình thường")}</Badge>}</td>
                    <td className="td whitespace-nowrap text-right">
                      <span className="inline-flex gap-2">
                        <form action={riskRecalcAction}><input type="hidden" name="userId" value={u.id} /><input type="hidden" name="next" value="/admin/bao-mat?tab=rui-ro" /><button className="btn-ghost btn-sm">{L("Tính lại")}</button></form>
                        <form action={riskReviewAction}><input type="hidden" name="userId" value={u.id} /><input type="hidden" name="next" value="/admin/bao-mat?tab=rui-ro" /><button className="btn-ghost btn-sm">{L("Đánh dấu đã duyệt")}</button></form>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="border-t border-slate-100 px-5 pt-4 text-sm font-bold text-slate-800">{L("Cấu hình trọng số & ngưỡng")}</div>
        <form action={riskSaveSettingsAction} className="grid grid-cols-2 gap-3 px-5 pb-4 pt-3 md:grid-cols-4">
          <div><label className="lbl">{L("Ngưỡng theo dõi")}</label><input className="inp" name="risk_watch" type="number" min={0} max={100} defaultValue={s.risk_watch} /></div>
          <div><label className="lbl">{L("Ngưỡng hạn chế")}</label><input className="inp" name="risk_restrict" type="number" min={0} max={100} defaultValue={s.risk_restrict} /></div>
          <div><label className="lbl">{L("Ngưỡng nghiêm trọng")}</label><input className="inp" name="risk_critical" type="number" min={0} max={100} defaultValue={s.risk_critical} /></div>
          <div><label className="lbl">{L("Điểm / tài khoản dùng chung IP")}</label><input className="inp" name="risk_w_shared" type="number" min={0} max={100} defaultValue={s.risk_w_shared} /></div>
          <div><label className="lbl">{L("Điểm / lần đăng nhập sai (7 ngày)")}</label><input className="inp" name="risk_w_faillogin" type="number" min={0} max={100} defaultValue={s.risk_w_faillogin} /></div>
          <div><label className="lbl">{L("Điểm khi IP bị cấm")}</label><input className="inp" name="risk_w_ipban" type="number" min={0} max={100} defaultValue={s.risk_w_ipban} /></div>
          <div><label className="lbl">{L("Điểm tỉ lệ nạp bị từ chối")}</label><input className="inp" name="risk_w_deposit_reject" type="number" min={0} max={100} defaultValue={s.risk_w_deposit_reject} /></div>
          <div><label className="lbl">{L("Điểm spam lệnh nạp 24 giờ")}</label><input className="inp" name="risk_w_deposit_velocity" type="number" min={0} max={100} defaultValue={s.risk_w_deposit_velocity} /></div>
          <div><label className="lbl">{L("Ngưỡng lệnh nạp / 24 giờ")}</label><input className="inp" name="risk_deposit_velocity_count" type="number" min={1} defaultValue={s.risk_deposit_velocity_count} /></div>
          <div><label className="lbl">{L("Điểm spam đơn 1 giờ")}</label><input className="inp" name="risk_w_order_burst" type="number" min={0} max={100} defaultValue={s.risk_w_order_burst} /></div>
          <div><label className="lbl">{L("Ngưỡng đơn / 1 giờ")}</label><input className="inp" name="risk_order_burst_count" type="number" min={1} defaultValue={s.risk_order_burst_count} /></div>
          <div><label className="lbl">{L("Điểm tỉ lệ đơn huỷ/hoàn")}</label><input className="inp" name="risk_w_cancel_ratio" type="number" min={0} max={100} defaultValue={s.risk_w_cancel_ratio} /></div>
          <div><label className="lbl">{L("Điểm lạm dụng hoàn tiền")}</label><input className="inp" name="risk_w_refunds" type="number" min={0} max={100} defaultValue={s.risk_w_refunds} /></div>
          <div><label className="lbl">{L("Điểm lạm dụng API")}</label><input className="inp" name="risk_w_api_errors" type="number" min={0} max={100} defaultValue={s.risk_w_api_errors} /></div>
          <div><label className="lbl">{L("Ngưỡng lỗi API / 24 giờ")}</label><input className="inp" name="risk_api_error_count" type="number" min={1} defaultValue={s.risk_api_error_count} /></div>
          <div className="flex items-end"><button className="btn-primary w-full">{L("Lưu cấu hình rủi ro")}</button></div>
          <input type="hidden" name="risk_w_login_locked" value={s.risk_w_login_locked} />
          <input type="hidden" name="risk_w_young_big" value={s.risk_w_young_big} />
          <input type="hidden" name="risk_young_days" value={s.risk_young_days} />
          <input type="hidden" name="risk_big_deposit_vnd" value={s.risk_big_deposit_vnd} />
        </form>
      </div>

      <div className="mb-6 mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={L("Khách đặt ≥5 đơn / giờ")} value={num(rapidUsers.length)} icon={I.clock} tone="orange" />
        <Stat label={L("Thông tin nhận dùng chung ≥3 tài khoản")} value={num(sharedBuyers.length)} icon={I.list} tone="amber" />
        <Stat label={L("Khách bị hoàn ≥3 đơn / ngày")} value={num(refundHeavy.length)} icon={I.money} tone="violet" />
        <Stat label={L("Nạp lớn đang chờ duyệt")} value={num(bigDeposits.length)} icon={I.shield} tone="rose" />
      </div>
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <div className="card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 font-bold text-slate-900">{L("Đặt đơn dày bất thường (1 giờ gần nhất)")}</div>
            {rapidUsers.length === 0 ? <Empty text={L("Không có khách nào đặt dày bất thường")} /> : (
              <table className="w-full"><tbody className="divide-y divide-slate-100">
                {rapidUsers.map((r) => (
                  <tr key={r.userId}><td className="td"><Link href={`/admin/nguoi-dung/${r.userId}`} className="font-medium text-brand-700">{r.username}</Link></td><td className="td text-right font-bold text-orange-600">{num(r.count)}{L(" đơn/giờ")}</td></tr>
                ))}
              </tbody></table>
            )}
          </div>
          <div className="card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 font-bold text-slate-900">{L("Bị hoàn tiền nhiều (24 giờ gần nhất)")}</div>
            {refundHeavy.length === 0 ? <Empty text={L("Không có khách nào bị hoàn nhiều bất thường")} /> : (
              <table className="w-full"><tbody className="divide-y divide-slate-100">
                {refundHeavy.map((r) => (
                  <tr key={r.userId}><td className="td"><Link href={`/admin/nguoi-dung/${r.userId}`} className="font-medium text-brand-700">{r.username}</Link></td><td className="td text-right font-bold text-rose-600">{num(r.count)}{L(" đơn bị hoàn")}</td></tr>
                ))}
              </tbody></table>
            )}
          </div>
        </div>
        <div className="space-y-6">
          <div className="card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 font-bold text-slate-900">{L("Thông tin nhận hàng được nhiều tài khoản cùng dùng (24 giờ)")}</div>
            {sharedBuyers.length === 0 ? <Empty text={L("Không có thông tin nhận nào dùng chung bất thường")} /> : (
              <table className="w-full"><tbody className="divide-y divide-slate-100">
                {sharedBuyers.map((r) => (
                  <tr key={r.buyer}><td className="td"><div className="max-w-[300px] truncate font-mono text-xs">{r.buyer}</div></td><td className="td text-right"><b>{num(r.users)}</b> {L("tài khoản · ")}{num(r.orders)}{L(" đơn")}</td></tr>
                ))}
              </tbody></table>
            )}
          </div>
          <div className="card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4 font-bold text-slate-900">{L("Nạp lớn đang chờ duyệt (từ $500)")}</div>
            {bigDeposits.length === 0 ? <Empty text={L("Không có lượt nạp lớn nào đang chờ")} /> : (
              <table className="w-full"><tbody className="divide-y divide-slate-100">
                {bigDeposits.map((d) => (
                  <tr key={d.id}><td className="td"><span className="font-medium">{d.user.username}</span><div className="text-xs text-slate-400">{d.code} · {dt(d.createdAt)}</div></td><td className="td text-right font-bold text-amber-600">{M(d.amount)}</td></tr>
                ))}
              </tbody></table>
            )}
          </div>
        </div>
      </div>
            </>
          ) },
          { id: "chinh-sach", label: "Chính sách & chặn IP", content: (
            <>
      <form action={saveStepupPolicyAction} className="card mb-6 overflow-hidden">
        <CardHead icon={I.key} tone="amber" title={L("Xác thực lại thao tác nhạy cảm (step-up)")} />
        <div className="space-y-4 p-5 pt-4">
          <div>
            <label className="lbl">{L("Yêu cầu nhập lại mật khẩu khi thao tác nhạy cảm")}</label>
            <select className="inp" name="stepup_required" defaultValue={s.stepup_required === "0" ? "0" : "1"}>
              <option value="1">{Ld("Bật — mỗi lần làm thao tác nhạy cảm phải nhập lại mật khẩu, hiệu lực 30 phút")}</option>
              <option value="0">{Ld("Tắt — không nhập lại mật khẩu nữa")}</option>
            </select>
            <p className="mt-1.5 text-xs text-slate-400">{L("Áp cho các thao tác như đặt API key nhà cung cấp/bot, duyệt tiền, đổi cấu hình thanh toán và bảo mật. Khác với mục 2FA ở thẻ dưới — đây là lớp hỏi lại mật khẩu ngay trong phiên đăng nhập.")}</p>
          </div>
          <button className="btn-primary">{L("Lưu công tắc xác thực lại")}</button>
        </div>
      </form>
      <form action={saveSecurityPolicyAction} className="card mb-6 overflow-hidden">
        <CardHead icon={I.shield} tone="brand" title={L("Bảo mật khu quản trị (2FA + IP được phép)")} />
        <div className="space-y-4 p-5 pt-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <label className="lbl">{L("Bắt buộc tài khoản quản trị bật xác thực hai lớp (2FA)")}</label>
            <select className="inp" name="admin_2fa_required" defaultValue={s.admin_2fa_required === "0" ? "0" : "1"}>
              <option value="1">{Ld("Bật — Admin/Staff chưa bật 2FA chưa vào được khu quản trị")}</option>
              <option value="0">{Ld("Tắt — không bắt buộc")}</option>
            </select>
            <p className="mt-1.5 text-xs text-slate-400">{L("Áp cho Admin/Staff web mẹ và chủ/Admin của panel con. Người chưa bật 2FA được dẫn tới Hồ sơ → Bảo mật để thiết lập, không bị khoá tài khoản.")}</p>
          </div>
          <div>
            <label className="lbl">{L("IP được phép vào khu quản trị (mỗi dòng 1 IP, để trống = không giới hạn)")}</label>
            <textarea className="inp font-mono" name="admin_ip_whitelist" rows={3} defaultValue={s.admin_ip_whitelist} placeholder={"VD:\n203.0.113.10"} />
            <p className="mt-1.5 text-xs text-slate-400">{Ld("IP hiện tại của bạn:")} <b className="font-mono text-slate-700">{myIp}</b> {Ld("— hãy thêm IP này trước khi lưu danh sách, tránh tự khoá mình khỏi khu quản trị.")}</p>
          </div>
        </div>
        <button className="btn-primary">{L("Lưu bảo mật khu quản trị")}</button>
        </div>
      </form>
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
        <form action={saveSecurityPolicyAction} className="card overflow-hidden">
          <CardHead icon={I.lock} tone="violet" title={L("Chính sách mật khẩu")} />
          <div className="space-y-4 p-5 pt-4">
          <div><label className="lbl">{L("Độ dài tối thiểu (ký tự)")}</label><input className="inp" name="password_min_length" type="number" min={4} max={32} defaultValue={s.password_min_length} /></div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="lbl">{L("Chữ hoa")}</label>
              <select className="inp" name="pw_require_upper" defaultValue={s.pw_require_upper === "1" ? "1" : "0"}><option value="0">{Ld("Không bắt")}</option><option value="1">{Ld("Bắt buộc")}</option></select></div>
            <div><label className="lbl">{L("Chữ số")}</label>
              <select className="inp" name="pw_require_number" defaultValue={s.pw_require_number === "1" ? "1" : "0"}><option value="0">{Ld("Không bắt")}</option><option value="1">{Ld("Bắt buộc")}</option></select></div>
            <div><label className="lbl">{L("Ký tự đặc biệt")}</label>
              <select className="inp" name="pw_require_special" defaultValue={s.pw_require_special === "1" ? "1" : "0"}><option value="0">{Ld("Không bắt")}</option><option value="1">{Ld("Bắt buộc")}</option></select></div>
          </div>
          <div className="border-t border-slate-100 pt-4 font-bold text-slate-900">{L("Phòng chống Brute Force")}</div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="lbl">{L("Trạng thái")}</label>
              <select className="inp" name="bf_enabled" defaultValue={s.bf_enabled === "0" ? "0" : "1"}><option value="1">{L("Bật")}</option><option value="0">{L("Tắt")}</option></select></div>
            <div><label className="lbl">{L("Sai tối đa (lần)")}</label><input className="inp" name="bf_max_attempts" type="number" min={3} max={100} defaultValue={s.bf_max_attempts} /></div>
            <div><label className="lbl">{L("Khoá (giây)")}</label><input className="inp" name="bf_lock_seconds" type="number" min={30} max={86400} defaultValue={s.bf_lock_seconds} /></div>
          </div>
          <button className="btn-primary">{L("Lưu cấu hình bảo mật")}</button>
          </div>
        </form>
        <form action={saveSecurityPolicyAction} className="card overflow-hidden">
          <CardHead icon={I.users} tone="brand" title={L("Bảo mật đăng ký")} />
          <div className="space-y-4 p-5 pt-4">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="lbl">{L("Honeypot chống bot")}</label>
              <select className="inp" name="reg_honeypot" defaultValue={s.reg_honeypot === "0" ? "0" : "1"}><option value="1">{L("Bật")}</option><option value="0">{L("Tắt")}</option></select></div>
            <div><label className="lbl">{L("Chặn email dùng 1 lần")}</label>
              <select className="inp" name="reg_block_disposable" defaultValue={s.reg_block_disposable === "1" ? "1" : "0"}><option value="0">{L("Tắt")}</option><option value="1">{L("Bật")}</option></select></div>
          </div>
          <div><label className="lbl">{L("Số lần đăng ký tối đa / IP / giờ (0 = không giới hạn)")}</label><input className="inp" name="reg_max_per_ip_hour" type="number" min={0} max={1000} defaultValue={s.reg_max_per_ip_hour} /></div>
          <div><label className="lbl">{L("Danh sách tên miền email bị cấm (mỗi dòng 1 tên miền)")}</label><textarea className="inp font-mono" name="reg_banned_domains" rows={4} defaultValue={s.reg_banned_domains} /></div>
          <button className="btn-primary">{L("Lưu bảo mật đăng ký")}</button>
          </div>
        </form>
      </div>
      <form action={saveIpBanAction} className="card mt-6 overflow-hidden">
        <CardHead icon={I.ban} tone="rose" title={L("Chặn một IP")} />
        <div className="p-5 pt-4">
        <div className="grid grid-cols-1 items-end gap-4 lg:grid-cols-[1fr_1.5fr_auto]">
          <div><label className="lbl">{L("Địa chỉ IP")}</label><input className="inp" name="ip" required placeholder="VD: 203.0.113.10" /></div>
          <div><label className="lbl">{L("Lý do")}</label><input className="inp" name="reason" placeholder={L("Spam đăng ký, dò mật khẩu...")} /></div>
          <button className="btn-primary whitespace-nowrap">{L("Thêm vào danh sách chặn")}</button>
        </div>
        </div>
      </form>
      <div className="card mt-6 overflow-x-auto">
          <CardHead icon={I.ban} tone="slate" title={L("Danh sách IP bị chặn")}>
            <Badge cls="bg-slate-100 text-slate-600">{Ld(`${bans.length} IP`)}</Badge>
          </CardHead>
          {bans.length === 0 ? <Empty text={L("Chưa chặn IP nào")} /> : (
            <table className="w-full min-w-[480px]">
              <thead><tr><th className="th">IP</th><th className="th">{L("Lý do")}</th><th className="th">{L("Thời gian chặn")}</th><th className="th"></th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {bans.map((b, i) => (
                  <tr key={b.id} className={i % 2 ? "bg-slate-50/60" : undefined}>
                    <td className="td font-mono text-sm font-semibold">{b.ip}</td>
                    <td className="td text-slate-500">{b.reason || "—"}</td>
                    <td className="td whitespace-nowrap text-slate-500">{dt(b.createdAt)}</td>
                    <td className="td"><form action={deleteIpBanAction}><input type="hidden" name="id" value={b.id} /><button className="btn-ghost btn-sm !text-rose-600">{L("Bỏ chặn")}</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </div>
            </>
          ) },
          { id: "captcha-phien", label: "Captcha & phiên", content: (
      <form action={adminSaveSettings} className="space-y-6">
        <input type="hidden" name="back" value="/admin/bao-mat?tab=captcha-phien" />
      <section className="card p-6 space-y-4">
        <div className="font-bold text-slate-900">{L("Phiên đăng nhập & giới hạn")}</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div><label className="lbl">{L("Phiên đăng nhập (ngày)")}</label><input className="inp" name="session_days" type="number" min="1" max="90" defaultValue={s.session_days} /></div>
          <div><label className="lbl">{L("Số lượng mua Premium tối đa / đơn")}</label><input className="inp" name="premium_max_qty" type="number" min="1" defaultValue={s.premium_max_qty} /></div>
          <div><label className="lbl">{L("Số link tối đa / lần đặt (nhiều link & hàng loạt)")}</label><input className="inp" name="order_max_links" type="number" min="1" defaultValue={s.order_max_links} /></div>
          <div><label className="lbl">{L("Mã/Liên kết đặt lại mật khẩu hết hạn sau (phút)")}</label><input className="inp" name="password_reset_ttl_minutes" type="number" min="1" max="10080" defaultValue={s.password_reset_ttl_minutes} /></div>
          <div><label className="lbl">{L("Link xác thực email hết hạn sau (giờ)")}</label><input className="inp" name="email_verify_ttl_hours" type="number" min="1" max="720" defaultValue={s.email_verify_ttl_hours} /></div>
          <div><label className="lbl">{L("Mã xác thực email khi đăng ký hết hạn sau (phút)")}</label><input className="inp" name="email_code_ttl_minutes" type="number" min="1" max="120" defaultValue={s.email_code_ttl_minutes} /></div>
        </div>
        <button className="btn-primary">{L("Lưu phiên & giới hạn")}</button>
      </section>
      <section className="card p-6 space-y-4">
        <div className="font-bold text-slate-900">Google reCAPTCHA v2</div>
        <div>
          <label className="lbl">{L("Bật reCAPTCHA")}</label>
          <select className="inp" name="recaptcha_enabled" defaultValue={s.recaptcha_enabled === "1" ? "1" : "0"}><option value="0">{L("Tắt")}</option><option value="1">{L("Bật")}</option></select>
        </div>
        {s.recaptcha_enabled !== "1" && <div className={warnBox}>{L("reCAPTCHA đang tắt — Form đăng nhập, đăng ký và quên mật khẩu sẽ hiển thị không có CAPTCHA.")}</div>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div><label className="lbl">Site Key</label><input className="inp" name="recaptcha_site_key" defaultValue={s.recaptcha_site_key} placeholder="6Lc..." /></div>
          <div><label className="lbl">Secret Key</label><input className="inp" name="recaptcha_secret" defaultValue={s.recaptcha_secret} placeholder="6Lc..." autoComplete="off" /></div>
          <div><label className="lbl">{L("Áp dụng cho Đăng nhập")}</label>
            <select className="inp" name="recaptcha_login" defaultValue={s.recaptcha_login === "1" ? "1" : "0"}><option value="0">{L("Không")}</option><option value="1">{L("Có")}</option></select></div>
          <div><label className="lbl">{L("Áp dụng cho Đăng ký")}</label>
            <select className="inp" name="recaptcha_register" defaultValue={s.recaptcha_register === "1" ? "1" : "0"}><option value="0">{L("Không")}</option><option value="1">{L("Có")}</option></select></div>
          <div><label className="lbl">{L("Áp dụng cho Quên mật khẩu")}</label>
            <select className="inp" name="recaptcha_forgot" defaultValue={s.recaptcha_forgot === "1" ? "1" : "0"}><option value="0">{L("Không")}</option><option value="1">{L("Có")}</option></select></div>
        </div>
        <p className="text-xs text-slate-400">{L("Lấy key miễn phí tại google.com/recaptcha (loại reCAPTCHA v2 \"Tôi không phải người máy\") cho đúng tên miền của site.")}</p>
        <button className="btn-primary">{L("Lưu reCAPTCHA")}</button>
      </section>
      <section className="card p-6 space-y-4">
        <div className="font-bold text-slate-900">Cloudflare Turnstile</div>
        <div>
          <label className="lbl">{L("Bật Turnstile")}</label>
          <select className="inp" name="turnstile_enabled" defaultValue={s.turnstile_enabled === "1" ? "1" : "0"}><option value="0">{L("Tắt")}</option><option value="1">{L("Bật")}</option></select>
        </div>
        {s.turnstile_enabled !== "1" && <div className={warnBox}>{L("Turnstile đang tắt — Form đăng nhập, đăng ký và quên mật khẩu sẽ hiển thị không có Turnstile.")}</div>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div><label className="lbl">Site Key</label><input className="inp" name="turnstile_site_key" defaultValue={s.turnstile_site_key} placeholder="0x4AAAA..." /></div>
          <div><label className="lbl">Secret Key</label><input className="inp" name="turnstile_secret" defaultValue={s.turnstile_secret} placeholder="0x4AAAA..." autoComplete="off" /></div>
          <div><label className="lbl">{L("Áp dụng cho Đăng nhập")}</label>
            <select className="inp" name="turnstile_login" defaultValue={s.turnstile_login === "1" ? "1" : "0"}><option value="0">{L("Không")}</option><option value="1">{L("Có")}</option></select></div>
          <div><label className="lbl">{L("Áp dụng cho Đăng ký")}</label>
            <select className="inp" name="turnstile_register" defaultValue={s.turnstile_register === "1" ? "1" : "0"}><option value="0">{L("Không")}</option><option value="1">{L("Có")}</option></select></div>
          <div><label className="lbl">{L("Áp dụng cho Quên mật khẩu")}</label>
            <select className="inp" name="turnstile_forgot" defaultValue={s.turnstile_forgot === "1" ? "1" : "0"}><option value="0">{L("Không")}</option><option value="1">{L("Có")}</option></select></div>
        </div>
        <p className="text-xs text-slate-400">{L("Lấy key miễn phí tại Cloudflare Dashboard → Turnstile cho đúng tên miền của site. Turnstile chạy song song với reCAPTCHA: form nào bật cả hai thì khách phải qua cả hai.")}</p>
        <button className="btn-primary">{L("Lưu Turnstile")}</button>
      </section>
      <section className="card p-6 space-y-4">
        <div className="font-bold text-slate-900">{L("Đăng nhập mạng xã hội")}</div>
        <p className="text-xs text-slate-400">{L("Chỉ còn Google và Facebook (đăng nhập Discord/Telegram đã gỡ). Mỗi hãng dùng ứng dụng OAuth riêng của hãng đó. Bật và điền đủ Client ID + Client Secret thì nút đăng nhập tương ứng mới hiện trên trang đăng nhập. Khi tạo ứng dụng ở hãng, khai đúng Redirect URI của từng hãng ở dưới.")}</p>
        {([
          { key: "google", name: "Google", console: "Google Cloud Console → APIs & Services → Credentials (OAuth client ID, loại Web application)" },
          { key: "facebook", name: "Facebook", console: "Meta for Developers → ứng dụng của bạn → Facebook Login → Settings" },
        ] as const).map((p) => (
          <div key={p.key} className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="font-semibold text-slate-900">{p.name}</div>
              <select className="inp ml-auto w-auto" name={`social_${p.key}_enabled`} defaultValue={s[`social_${p.key}_enabled`] === "1" ? "1" : "0"}><option value="0">{L("Tắt")}</option><option value="1">{L("Bật")}</option></select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div><label className="lbl">Client ID</label><input className="inp" name={`social_${p.key}_client_id`} defaultValue={s[`social_${p.key}_client_id`]} autoComplete="off" /></div>
              <div><label className="lbl">Client Secret</label><input className="inp" name={`social_${p.key}_client_secret`} defaultValue={s[`social_${p.key}_client_secret`]} autoComplete="off" /></div>
            </div>
            <div>
              <label className="lbl">Redirect URI</label>
              <input className="inp bg-slate-50 font-mono text-xs" readOnly value={`${(s.site_url || "https://punistore.com").replace(/\/+$/, "")}/api/auth/social/${p.key}/callback`} />
            </div>
            <p className="text-xs text-slate-400">{p.console}</p>
          </div>
        ))}
        <button className="btn-primary">{L("Lưu đăng nhập mạng xã hội")}</button>
      </section>
      </form>
          ) },
          { id: "khoa-bi-mat", label: "Khoá bí mật", content: (
      <div className="card overflow-hidden">
        <CardHead icon={I.refresh} tone="brand" title={Ld("Xoay vòng khoá bí mật")} />
        <div className="p-5 pt-4">
        <p className="text-sm text-slate-500">{L("Xoay vòng định kỳ khoá ký phiên và khoá cron để giảm thiểu rủi ro khi khoá cũ bị lộ.")}</p>
        {cronOnce && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
            <div className="text-sm font-bold text-amber-800">{L("Khoá cron mới của bạn (chỉ hiện một lần — sao chép ngay)")}</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-lg bg-white px-3 py-2 font-mono text-xs text-slate-800">{cronOnce}</code>
              <form action={clearCronSecretOnceAction}><button className="btn-ghost btn-sm">{L("Đã sao chép — ẩn đi")}</button></form>
            </div>
            <p className="mt-2 text-xs text-amber-700">{L("Cập nhật khoá mới này vào nơi gọi cron của bạn; hệ thống vẫn nhận cả khoá cũ trong biến môi trường nên cron hiện tại không bị gián đoạn.")}</p>
          </div>
        )}
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex flex-col rounded-2xl bg-slate-50 p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-800"><span className="text-slate-400">{I.key}</span>{L("Khoá ký phiên đăng nhập")}</div>
            <div className="mt-1.5 space-y-1 text-sm text-slate-500">
              <div>{L("Đang dùng:")} <b className="text-slate-800">{s.session_secret ? L("Khoá trong cơ sở dữ liệu") : L("Khoá từ biến môi trường AUTH_SECRET")}</b></div>
              <div>{L("Lần xoay gần nhất:")} <b className="text-slate-800">{sessionRotatedAt ? dt(new Date(sessionRotatedAt)) : L("Chưa từng xoay")}</b></div>
            </div>
            <form action={rotateSessionSecretAction} className="mt-auto pt-3">
              <button className="btn-primary w-full">{L("Xoay vòng khoá phiên")}</button>
              <p className="mt-2 text-xs text-slate-400">{L("Yêu cầu xác thực lại (step-up). Khoá cũ còn hiệu lực 7 ngày nên không ai đang đăng nhập bị văng.")}</p>
            </form>
          </div>
          <div className="flex flex-col rounded-2xl bg-slate-50 p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-800"><span className="text-slate-400">{I.key}</span>{L("Khoá gọi cron đồng bộ")}</div>
            <div className="mt-1.5 space-y-1 text-sm text-slate-500">
              <div>{L("Khoá biến môi trường:")} <b className="text-slate-800">{process.env.CRON_SECRET ? L("Đã đặt") : L("Chưa đặt")}</b></div>
              <div>{L("Khoá cơ sở dữ liệu:")} <b className="text-slate-800">{s.cron_secret ? `••••••••${String(s.cron_secret).slice(-4)}` : L("Chưa đặt")}</b></div>
            </div>
            <form action={rotateCronSecretAction} className="mt-auto pt-3">
              <button className="btn-primary w-full">{L("Xoay vòng khoá cron")}</button>
              <p className="mt-2 text-xs text-slate-400">{L("Yêu cầu xác thực lại (step-up). Hệ thống nhận cả khoá môi trường lẫn khoá cơ sở dữ liệu.")}</p>
            </form>
          </div>
        </div>
        </div>
      </div>
          ) },
          { id: "nhat-ky", label: "Nhật ký", content: (
            <>
      <div className="card overflow-x-auto">
        <CardHead icon={I.history} tone="blue" title={L("Lịch sử đăng nhập gần đây")}>
          <span className="flex gap-2 text-sm font-semibold">
            <Link href="/admin/bao-mat?tab=nhat-ky" className={!onlyFail ? "text-brand-700" : "text-slate-400 hover:text-slate-700"}>{L("Tất cả")}</Link>
            <span className="text-slate-300">|</span>
            <Link href="/admin/bao-mat?tab=nhat-ky&fail=1" className={onlyFail ? "text-rose-600" : "text-slate-400 hover:text-slate-700"}>{L("Chỉ lần thất bại")}</Link>
          </span>
        </CardHead>
        {logins.length === 0 ? <Empty text={L("Chưa có lần đăng nhập nào được ghi nhận")} /> : (
          <table className="w-full min-w-[720px]">
            <thead><tr><th className="th">{L("Tài khoản")}</th><th className="th">{L("Kết quả")}</th><th className="th">IP</th><th className="th">{L("Chi tiết")}</th><th className="th">{L("Thời gian")}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {logins.map((ev, i) => (
                <tr key={ev.id} className={i % 2 ? "bg-slate-50/60" : undefined}>
                  <td className="td font-medium">@{ev.username}</td>
                  <td className="td">{ev.success ? <Badge cls="bg-emerald-100 text-emerald-700">{L("Thành công")}</Badge> : <Badge cls="bg-rose-100 text-rose-700">{L("Thất bại")}</Badge>}{ev.isNewDevice ? <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700">{L("Thiết bị mới")}</span> : null}</td>
                  <td className="td font-mono text-[13px]">{ev.ip}</td>
                  <td className="td max-w-[260px] truncate text-slate-500" title={ev.userAgent || ""}>{ev.reason ? Ld(ev.reason) : "—"}</td>
                  <td className="td whitespace-nowrap text-slate-500">{dt(ev.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="card mt-6 overflow-x-auto">
        <CardHead icon={I.file} tone="violet" title={<>{Ld("Nhật ký thao tác bất biến (Audit Log)")} — {auditTotal} {Ld("dòng")}</>}>
          {chain.ok ? <Badge cls="bg-emerald-100 text-emerald-700">{L("Chuỗi hash nguyên vẹn (") + chain.count + L(" dòng)")}</Badge> : <Badge cls="bg-rose-100 text-rose-700">{L("CHUỖI HASH GÃY tại #") + chain.brokenAt}</Badge>}
        </CardHead>
        <form className="flex flex-wrap items-end gap-3 border-b border-slate-100 px-5 py-4" method="get" action="/admin/bao-mat">
          <input type="hidden" name="tab" value="nhat-ky" />
          <div><label className="lbl">{L("Lọc theo thao tác")}</label><input className="inp" name="action" defaultValue={actionFilter} placeholder="VD: deposit" /></div>
          <div><label className="lbl">{L("Người thực hiện")}</label><input className="inp" name="actor" defaultValue={actorFilter} placeholder="VD: admin" /></div>
          <button className="btn-ghost">{L("Lọc")}</button>
          {(actionFilter || actorFilter) && <Link className="btn-ghost" href="/admin/bao-mat?tab=nhat-ky">{L("Xoá lọc")}</Link>}
        </form>
        {audits.length === 0 ? <Empty text={L("Chưa có thao tác nhạy cảm nào được ghi")} /> : (
          <table className="w-full min-w-[760px]">
            <thead><tr><th className="th">{L("Thời gian")}</th><th className="th">{L("Người thực hiện")}</th><th className="th">{L("Thao tác")}</th><th className="th">{L("Đối tượng")}</th><th className="th">{L("Chi tiết")}</th><th className="th">IP</th><th className="th">Hash</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {audits.map((a, i) => (
                <tr key={a.id} className={i % 2 ? "bg-slate-50/60" : undefined}>
                  <td className="td whitespace-nowrap">{dt(a.createdAt)}</td>
                  <td className="td"><b>{a.actorName}</b> <span className="text-xs text-slate-400">({a.role})</span></td>
                  <td className="td"><Badge cls={actionBadgeCls(a.action)}>{ACTION_LABEL[a.action] || a.action}</Badge></td>
                  <td className="td text-xs">{a.targetType ? `${a.targetType} #${a.targetId ?? ""}` : "—"}</td>
                  <td className="td max-w-[260px] truncate text-xs" title={a.detail || ""}>{a.detail || "—"}</td>
                  <td className="td font-mono text-xs">{a.ip || "—"}</td>
                  <td className="td"><span className="flex items-center gap-1.5"><span className="font-mono text-[10px] text-slate-400" title={a.hash}>{a.hash.slice(0, 10)}…</span><CopyBtn text={a.hash} label={L("Sao chép mã băm")} /></span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-5 py-3 text-sm">
            <span className="text-slate-400">{L("Trang ") + page + "/" + totalPages}</span>
            <span className="space-x-2">
              {page > 1 && <Link className="btn-ghost" href={`/admin/bao-mat?tab=nhat-ky&page=${page - 1}${actionFilter ? `&action=${encodeURIComponent(actionFilter)}` : ""}${actorFilter ? `&actor=${encodeURIComponent(actorFilter)}` : ""}`}>{L("Trước")}</Link>}
              {page < totalPages && <Link className="btn-ghost" href={`/admin/bao-mat?tab=nhat-ky&page=${page + 1}${actionFilter ? `&action=${encodeURIComponent(actionFilter)}` : ""}${actorFilter ? `&actor=${encodeURIComponent(actorFilter)}` : ""}`}>{L("Sau")}</Link>}
            </span>
          </div>
        )}
        <div className="px-5 py-3 text-xs text-slate-400">{L("Nhật ký chỉ ghi thêm, không có chức năng sửa/xoá. Mỗi dòng chứa hash của dòng trước — sửa hoặc xoá bất kỳ dòng nào sẽ làm gãy chuỗi và bị phát hiện tại đây.")}</div>
      </div>
      <div className="card mt-6 overflow-x-auto">
        <CardHead icon={I.list} tone="slate" title={L("Nhật ký hoạt động hệ thống")} />
        {activity.length === 0 ? <Empty text={L("Chưa có hoạt động nào được ghi")} /> : (
          <table className="w-full min-w-[560px]">
            <thead><tr><th className="th">{L("Loại")}</th><th className="th">{L("Chi tiết")}</th><th className="th">{L("Thời gian")}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {activity.map((a, i) => (
                <tr key={a.id} className={i % 2 ? "bg-slate-50/60" : undefined}>
                  <td className="td"><Badge cls="bg-slate-100 text-slate-600">{L(KIND_LABEL[a.kind] || a.kind)}</Badge></td>
                  <td className="td"><span className="text-slate-500">{a.detail || a.ref || "—"}</span></td>
                  <td className="td whitespace-nowrap text-slate-500">{dt(a.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
            </>
          ) },
        ]}
      />
    </div>
  );
}

import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { PageHead, Flash, Badge, Empty, I } from "@/components/ui";
import { AdminFamilyTabs } from "@/components/admin-tabs";
import { adminSaveMethodsAction } from "@/app/actions/admin";
import { saveDiscountCodeAction, deleteDiscountCodeAction } from "@/app/actions/admin-features";
import { FlashSaleAdmin } from "@/components/flash-admin";
import { num, dt, vndInput } from "@/lib/format";
import { getServerI18n } from "@/lib/lang-server";

export const dynamic = "force-dynamic";

/** TRANG KHUYẾN MÃI DUY NHẤT (luật gộp trang của Tín 2026-11-15): Mã giảm
 *  giá và Flash Sale trước đây là 2 trang riêng — nay gộp về đây, chia tab:
 *  Mã giảm giá / Flash Sale / Giới thiệu. Thưởng nạp theo mốc đã chuyển sang
 *  Cấu hình nạp tiền (chung nhà với nạp tối thiểu). URL cũ /admin/ma-giam-gia
 *  chỉ còn chuyển hướng về tab Mã giảm giá. */

const SCOPE_LABEL: Record<string, string> = { ALL: "Mọi đơn", PREMIUM: "Đơn Premium", BOOST: "Đơn Boost", DECOR: "Đơn Trang trí" };
const fmtDtLocal = (d: Date | null) => (d ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
const TAB_IDS = ["ma-giam-gia", "flash-sale", "gioi-thieu"];

export default async function AdminPromotions({ searchParams: searchParamsPromise }: { searchParams: Promise<{ msg?: string; err?: string; tab?: string; edit?: string }> }) {
  const searchParams = await searchParamsPromise;
  await requireAdminPage();
  const { L, Ld, M } = await getServerI18n(null);
  const s = await getSettings();
  const codes = await prisma.discountCode.findMany({ where: { channel: "WEB" }, orderBy: { id: "desc" }, take: 200 });
  const edit = searchParams.edit ? codes.find((c) => c.id === parseInt(searchParams.edit || "0")) : undefined;
  const initialTab = TAB_IDS.includes(searchParams.tab || "")
    ? (searchParams.tab as string)
    : searchParams.edit !== undefined ? "ma-giam-gia" : "ma-giam-gia";
  return (
    <div>
      <PageHead title={L("Khuyến mãi")}>
        {edit && <Link href="/admin/khuyen-mai?tab=ma-giam-gia" className="btn-ghost">{L("+ Tạo mã mới")}</Link>}
      </PageHead>
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
      <AdminFamilyTabs
        key={initialTab}
        initial={initialTab}
        tabs={[
          { id: "ma-giam-gia", label: "Mã giảm giá", content: (
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px] [&>*]:min-w-0">
        <div className="card overflow-x-auto">
          {codes.length === 0 ? <Empty text={L("Chưa có mã giảm giá nào")} /> : (
            <table className="w-full min-w-[680px] [&_th]:whitespace-nowrap">
              <thead><tr>
                <th className="th">{L("Mã giảm giá")}</th><th className="th">{L("Giảm giá")}</th><th className="th">{L("Đã dùng")}</th><th className="th">{L("Điều kiện")}</th><th className="th">{L("Thời gian")}</th><th className="th">{L("Trạng thái")}</th><th className="th"></th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {codes.map((c) => {
                  const pct = c.usageLimit > 0 ? Math.min(100, Math.round((c.usedCount / c.usageLimit) * 100)) : 0;
                  return (
                    <tr key={c.id}>
                      <td className="td">
                        <span className="rounded-md border border-dashed border-brand-300 bg-brand-50 px-2 py-1 font-mono text-xs font-bold text-brand-700">{c.code}</span>
                        <div className="mt-1.5 text-xs text-slate-400">{L(SCOPE_LABEL[c.scope] || "Mọi đơn")}</div>
                      </td>
                      <td className="td font-semibold">{c.type === "PERCENT" ? `${c.value}%` : M(c.value)}{c.type === "PERCENT" && c.maxDiscount > 0 && <div className="text-xs font-normal text-slate-400">{L("tối đa")} {M(c.maxDiscount)}</div>}</td>
                      <td className="td">
                        <span className="font-medium">{num(c.usedCount)}{c.usageLimit > 0 ? ` / ${num(c.usageLimit)}` : " / ∞"}</span>
                        {c.usageLimit > 0 && <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} /></div>}
                      </td>
                      <td className="td text-slate-500">{c.minOrder > 0 ? L("Đơn từ") + " " + M(c.minOrder) : L("Không")}</td>
                      <td className="td text-xs text-slate-500">{c.startsAt ? dt(c.startsAt) : "—"} <span className="inline-flex align-middle [&_svg]:h-3.5 [&_svg]:w-3.5">{I.arrowRight}</span> {c.endsAt ? dt(c.endsAt) : "—"}</td>
                      <td className="td">{c.active ? <Badge cls="bg-emerald-100 text-emerald-700">{L("Hoạt động")}</Badge> : <Badge cls="bg-slate-200 text-slate-500">{L("Đã tắt")}</Badge>}{c.isPublic && <> <Badge cls="bg-brand-100 text-brand-700">{L("Công khai")}</Badge></>}</td>
                      <td className="td whitespace-nowrap">
                        <Link href={`/admin/khuyen-mai?tab=ma-giam-gia&edit=${c.id}`} className="btn-ghost btn-sm">{L("Sửa")}</Link>{" "}
                        <form action={deleteDiscountCodeAction} className="inline"><input type="hidden" name="id" value={c.id} /><button className="btn-ghost btn-sm !text-rose-600">{L("Xoá")}</button></form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <form action={saveDiscountCodeAction} className="card space-y-4 p-5">
          <div className="font-bold text-slate-900">{edit ? <>{L("Sửa mã")} {edit.code}</> : L("Tạo mã giảm giá")}</div>
          {edit && <input type="hidden" name="id" value={edit.id} />}
          <div><label className="lbl">{L("Mã giảm giá")}</label><input className="inp uppercase" name="code" required defaultValue={edit?.code || ""} placeholder={L("VD: SALE10")} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="lbl">{L("Loại giảm")}</label>
              <select className="inp" name="type" defaultValue={edit?.type || "PERCENT"}><option value="PERCENT">{L("Phần trăm %")}</option><option value="FIXED">{L("Số tiền cố định")}</option></select></div>
            <div><label className="lbl">{L("Giá trị (VNĐ / %)")}</label><input className="inp" name="value" type="number" step="1" min={0} required defaultValue={edit ? (edit.type === "FIXED" ? vndInput(edit.value) : edit.value) : 10} /></div>
            <div><label className="lbl">{L("Áp dụng cho")}</label>
              <select className="inp" name="scope" defaultValue={edit?.scope || "ALL"}><option value="ALL">{L("Mọi đơn")}</option><option value="PREMIUM">{L("Đơn Premium")}</option><option value="BOOST">{L("Đơn Boost")}</option><option value="DECOR">{L("Đơn Trang trí")}</option></select></div>
            <div><label className="lbl">{L("Đơn tối thiểu (VNĐ)")}</label><input className="inp" name="minOrder" type="number" step="1" min={0} defaultValue={vndInput(edit?.minOrder ?? 0)} /></div>
            <div><label className="lbl">{L("Trần giảm cho mã % (VNĐ)")}</label><input className="inp" name="maxDiscount" type="number" step="1" min={0} defaultValue={vndInput(edit?.maxDiscount ?? 0)} /></div>
            <div><label className="lbl">{L("Giới hạn lượt dùng")}</label><input className="inp" name="usageLimit" type="number" min={0} defaultValue={edit?.usageLimit ?? 0} /></div>
            <div><label className="lbl">{L("Bắt đầu")}</label><input className="inp" name="startsAt" type="datetime-local" defaultValue={fmtDtLocal(edit?.startsAt ?? null)} /></div>
            <div><label className="lbl">{L("Kết thúc")}</label><input className="inp" name="endsAt" type="datetime-local" defaultValue={fmtDtLocal(edit?.endsAt ?? null)} /></div>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" name="active" defaultChecked={edit ? edit.active : true} className="h-4 w-4 accent-brand-600" /> {L("Đang bật")}</label>
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" name="isPublic" defaultChecked={edit ? edit.isPublic : false} className="h-4 w-4 accent-brand-600" /> {L("Hiện trên trang Ưu đãi")}</label>
          <button className="btn-primary w-full">{edit ? L("Lưu thay đổi") : L("Tạo mã")}</button>
        </form>
      </div>
          ) },
          { id: "flash-sale", label: "Flash Sale", content: (
            <>
      <form action={adminSaveMethodsAction} className="card space-y-4 p-6">
        <input type="hidden" name="back" value="/admin/khuyen-mai?tab=flash-sale" />
        <div className="font-bold text-slate-900">{L("Trần giảm giá Flash Sale")}</div>
        <div><label className="lbl">{L("Giảm giá flash sale tối đa (%)")}</label><input className="inp" name="flash_max_percent" type="number" min="0" max="100" defaultValue={s.flash_max_percent} /></div>
        <p className="text-xs text-slate-400">{L("Đợt flash sale đặt % cao hơn mức này vẫn chỉ giảm tối đa mức này khi tính tiền.")}</p>
        <button className="btn-primary !py-2.5">{L("Lưu trần Flash Sale")}</button>
      </form>
      <FlashSaleAdmin />
            </>
          ) },
          { id: "gioi-thieu", label: "Giới thiệu", content: (
        <form action={adminSaveMethodsAction} className="card space-y-4 p-6">
          <input type="hidden" name="back" value="/admin/khuyen-mai?tab=gioi-thieu" />
          <div className="font-bold text-slate-900">{L("Hoa hồng giới thiệu")}</div>
          <p className="text-sm text-slate-500">{L("Người giới thiệu nhận % trên tiền mua của người được giới thiệu.")}</p>
          <div><label className="lbl">{L("% hoa hồng")}</label><input className="inp" name="affiliate_percent" type="number" min={0} max={50} step="0.5" defaultValue={s.affiliate_percent} /></div>
          <div><label className="lbl">{L("Mức rút hoa hồng tối thiểu (VNĐ)")}</label><input className="inp" name="affiliate_withdraw_min" type="number" step="1" min="0" defaultValue={vndInput(parseInt(s.affiliate_withdraw_min) || 0)} /></div>
          <p className="text-xs leading-relaxed text-slate-400">{L("Hoa hồng cộng thẳng vào số dư của người giới thiệu ngay khi đơn của người được giới thiệu hoàn thành, và hiện ở mục Kiếm tiền của họ. Khách lấy link giới thiệu và xem thống kê hoa hồng tại mục Kiếm tiền trong trang khách.")}</p>
          <button className="btn-primary !py-2.5">{L("Lưu hoa hồng")}</button>
        </form>
          ) },
        ]}
      />
    </div>
  );
}

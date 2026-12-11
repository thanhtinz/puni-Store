import { requireAdminPage } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { PageHead, Flash, Badge } from "@/components/ui";
import { fxCodesFromSettings, manualRateFor, autoRateFor, isFxLocked, fxMode, effectiveFxRate } from "@/lib/rates";
import { saveRatesAction, adminFetchRatesNowAction } from "@/app/actions/admin-features";
import { getServerI18n } from "@/lib/lang-server";

export const dynamic = "force-dynamic";

const fmtRate = (v: number) => (v > 0 ? v.toLocaleString("vi-VN") : "—");

/** QUẢN LÝ TIỀN TỆ — nhà DUY NHẤT sửa tỉ giá của toàn hệ thống (lệnh Tín
 *  2026-11-22 gom mọi tỉ giá về một chỗ): nạp SePay web + Discord và
 *  hiển thị giá phía khách đều đọc tỉ giá trung tâm
 *  từ src/lib/rates.ts. Mọi ô tỉ giá ở các trang khác đã xoá. */
export default async function AdminRatesPage({ searchParams: searchParamsPromise }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const searchParams = await searchParamsPromise;
  await requireAdminPage();
  const { L, Ld } = await getServerI18n(null);
  const s = await getSettings();
  const fxCodes = fxCodesFromSettings(s);
  const usdEff = effectiveFxRate(s, "USD");
  return (
    <div>
      <PageHead title={L("Quản lý tiền tệ")} desc={L("Tỉ giá VNĐ trên 1 USD/USDT cho mọi đường quy đổi của hệ thống — đây là nơi duy nhất sửa tỉ giá.")} />
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
      {usdEff <= 0 ? (
        <p className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm leading-relaxed text-rose-700">
          {L("Chưa có tỉ giá USD đang dùng: các đường quy đổi VNĐ (nạp SePay…) đang tạm khoá. Nhập tỉ giá tay bên dưới hoặc bật tự động cập nhật rồi bấm Cập nhật ngay.")}
        </p>
      ) : null}
      <form action={saveRatesAction} className="card space-y-4 p-6">
        <input type="hidden" name="back" value="/admin/tien-te" />
        <input type="hidden" name="rates_form_full" value="1" />
        <input type="hidden" name="fx_codes" value={fxCodes.join(",")} />
        <div className="font-bold text-slate-900">{L("Tỉ giá & tiền tệ")}</div>
        <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-amber-800">{L("Giới hạn nguồn: cả hai nguồn tỉ giá tự động đều là tỉ giá tham chiếu theo NGÀY (tổng hợp từ ngân hàng trung ương), không phải giá thị trường theo phút.")}</p>
        <div>
          <div className="hidden gap-3 border-b border-slate-100 pb-2 text-xs font-bold uppercase tracking-wide text-slate-400 md:grid md:grid-cols-[110px_1fr_1fr_90px_1fr]">
            <span>{L("Tiền tệ")}</span><span>{L("Tỉ giá tay (VNĐ)")}</span><span>{L("Tỉ giá tự động gần nhất")}</span><span>{L("Khoá tay")}</span><span>{L("Đang dùng")}</span>
          </div>
          {fxCodes.map((code) => {
            const manual = manualRateFor(s, code);
            const auto = autoRateFor(s, code);
            const mode = fxMode(s, code);
            const eff = effectiveFxRate(s, code);
            const autoAt = s[`fx_auto_at_${code.toLowerCase()}`];
            const stored = s[`fx_manual_${code.toLowerCase()}`];
            const note = code === "USD" ? L("Nạp SePay · hiển thị") : L("Nạp Boltcoin");
            return (
              <div key={code} className="grid gap-3 border-b border-slate-100 py-3 md:grid-cols-[110px_1fr_1fr_90px_1fr] md:items-center">
                <div>
                  <span className="font-extrabold tracking-wide text-slate-900">{code}</span>
                  <span className="block text-xs text-slate-400">{note}</span>
                </div>
                <div>
                  <label className="lbl md:hidden">{L("Tỉ giá tay (VNĐ)")}</label>
                  {/* Ô nhập type=text + parseVndRateInput phía server: chấp nhận
                      "25974", "25.974" và "25,974" (dấu chấm/phẩy = phân cách
                      nghìn kiểu VN). TUYỆT ĐỐI không quay lại type=number —
                      chính nó chặn submit/tự xoá giá trị (sự cố 2026-11-22). */}
                  <input className="inp" name={`fx_manual_${code}`} type="text" inputMode="decimal" autoComplete="off" defaultValue={code === "USDT" && !stored ? "" : stored || (manual || "")} placeholder={code === "USDT" ? L("Trống = theo USD") : "25.974"} />
                </div>
                <div className="text-sm text-slate-600">
                  <span className="font-semibold text-slate-800">{fmtRate(auto)}</span>
                  <span className="block text-xs text-slate-400">{autoAt ? `${L("Cập nhật lần cuối")}: ${new Date(autoAt).toLocaleString("vi-VN")}` : L("Chưa cập nhật lần nào")}</span>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
                  <input type="checkbox" name={`fx_lock_${code}`} value="1" defaultChecked={isFxLocked(s, code)} className="h-5 w-5 accent-brand-600" />
                  {L("Khoá tay")}
                </label>
                <div className="flex items-center gap-2 text-sm">
                  <b className="text-slate-900">{fmtRate(eff)}đ</b>
                  {mode === "auto" ? <Badge cls="bg-emerald-100 text-emerald-800">{L("Tự động")}</Badge> : <Badge cls="bg-slate-100 text-slate-500">{L("Tay")}</Badge>}
                </div>
              </div>
            );
          })}
        </div>
        <div>
          <label className="lbl">{L("Biên an toàn khi cộng tiền nạp (%)")}</label>
          <input className="inp" name="fx_safety_margin_percent" type="number" step="0.1" min={0} max={50} defaultValue={s.fx_safety_margin_percent || "1"} />
          <p className="mt-1 text-xs leading-relaxed text-slate-400">{L("Chỉ áp khi tỉ giá đang dùng là tỉ giá TỰ ĐỘNG và tiền tệ không khoá tay: VNĐ được cộng = số tiền ngoại tệ × tỉ giá × (1 − biên/100) — khách được cộng ít hơn một chút để bù độ trôi của tỉ giá tham chiếu theo ngày. Tỉ giá tay/khoá tay dùng đúng số đã nhập, không trừ biên. Trang nạp của khách luôn hiển thị tỉ giá sau biên — đúng tỉ giá sẽ được cộng.")}</p>
        </div>
        <div className="rounded-xl bg-slate-50 px-4 py-3.5">
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" name="rates_auto_enabled" defaultChecked={s.rates_auto_enabled === "1"} className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" />
            <span>
              <span className="block text-sm font-bold text-slate-800">{L("Tự động cập nhật tỉ giá thị trường")}</span>
              <span className="mt-0.5 block text-[13px] leading-relaxed text-slate-500">{L("Khi bật, vòng đồng bộ (cron) tự kéo tỉ giá về; tiền tệ nào khoá tay thì không bị ghi đè, đồng nào nguồn không có dữ liệu thì giữ nguyên. Khi tắt, tỉ giá tay là tỉ giá hiệu lực.")}</span>
            </span>
          </label>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-slate-500">
            <span>{L("Nguồn chính")}: <b className="text-slate-700">Frankfurter v2 (api.frankfurter.dev, gốc USD)</b></span>
            <span>{L("Nguồn dự phòng")}: <b className="text-slate-700">open.er-api.com (ExchangeRate-API, gốc USD)</b></span>
            <span>{L("Nguồn đã dùng lần gần nhất")}: <b className="text-slate-700">{s.rates_auto_source ? Ld(s.rates_auto_source) : "—"}</b></span>
            <span>{L("Cập nhật lần cuối")}: <b className="text-slate-700">{s.rates_auto_updated_at ? new Date(s.rates_auto_updated_at).toLocaleString("vi-VN") : L("Chưa cập nhật lần nào")}</b></span>
          </div>
          {s.rates_auto_error ? (
            <p className="mt-2 text-[13px] text-rose-600">{L("Lỗi cập nhật gần nhất")}: {Ld(s.rates_auto_error)}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary !py-2.5">{L("Lưu tỉ giá")}</button>
          <button formAction={adminFetchRatesNowAction} className="btn-ghost !py-2.5" title={L("Kéo tỉ giá thị trường về ngay, không chờ cron")}>{L("Cập nhật ngay")}</button>
        </div>
      </form>
    </div>
  );
}

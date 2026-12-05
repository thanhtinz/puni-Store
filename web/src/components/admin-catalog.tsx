"use client";
import { useState, useRef, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { adminSaveProvider, adminDeleteProvider, adminProviderAction, adminProviderMarkup, adminSyncAllProviders } from "@/app/actions/admin";
import { num, vndInput } from "@/lib/format";
import { PendingSyncButton, PendingSyncNote } from "@/components/sync-button";
import { useLang } from "@/components/lang";

/** Tự đóng modal khi một lần lưu THÀNH CÔNG: mọi action lưu trong admin
 *  kết thúc bằng done() = redirect mang ?msg= (lỗi validate thì ?err=).
 *  Form trong modal giữ binding trực tiếp với action nên Next bảo toàn
 *  state — modal đang mở không tự đóng được. Watcher này theo dõi URL:
 *  một điều hướng MỚI (khác object searchParams so với lúc modal mở) mang
 *  ?msg= và không có ?err= thì gọi onClose; gặp ?err= thì giữ modal mở để
 *  admin sửa tiếp, thông báo lỗi đã có toast nổi trên cùng lo phần báo. */
function ModalSuccessWatcher({ onClose }: { onClose: () => void }) {
  const sp = useSearchParams();
  const mountSp = useRef(sp);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (sp === mountSp.current) return;
    mountSp.current = sp;
    if (sp.get("msg") && !sp.get("err")) closeRef.current();
  }, [sp]);
  return null;
}

/* ---------- Khung modal dùng chung cho khu vực danh mục (NCC / Dịch vụ / Danh mục) ---------- */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const { t } = useLang();
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-[2px]" onClick={onClose}>
      <Suspense fallback={null}>
        <ModalSuccessWatcher onClose={onClose} />
      </Suspense>
      <div className={`my-8 w-full ${wide ? "max-w-2xl" : "max-w-lg"} rounded-2xl bg-white shadow-2xl`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="text-[15px] font-bold text-slate-900">{title}</div>
          <button type="button" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700" aria-label={t("Đóng")}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Switch({ name, defaultChecked, label }: { name: string; defaultChecked?: boolean; label: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-1">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <span className="relative inline-flex">
        <input type="checkbox" name={name} defaultChecked={defaultChecked} className="peer sr-only" />
        <span className="h-6 w-11 rounded-full bg-slate-200 transition peer-checked:bg-brand-600" />
        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
      </span>
    </label>
  );
}

const inp = "inp";
const lbl = "lbl";

/* ================= NHÀ CUNG CẤP ================= */
export type ProviderDTO = {
  id: number; kind: string; driver: string; name: string; apiUrl: string; currency: string; exchangeRate: number;
  markupPercent: number; balanceCache: number; active: boolean; note: string | null;
  syncServices: boolean; autoSync: boolean; syncCategories: boolean; autoUpdatePrice: boolean;
  syncContent: boolean; filterHtml: boolean; syncAdvanced: boolean; coupon: string | null; cronSyncLimit: number;
  minBalanceAlert: number; dailyLimit: number; serviceCount: number; lastSyncAt: string | null;
};

export type ProviderMode = "PREMIUM";

/** Chế độ form nhà cung cấp: nay chỉ còn MỘT loại — Premium (driver
 *  STANDARD). Driver Nguồn decor đời đầu đã gỡ hẳn 2026-11-28 (trước đó FZR gỡ
 *  2026-11-24); SubSavr cấu hình riêng ở Mini App admin, không qua
 *  form này. NCC cũ mang kind lạ (BOTH/SMM) khi lưu lại sẽ thành
 *  kind=PREMIUM — phía máy chủ trong adminSaveProvider cũng ép cùng
 *  quy tắc này. */
export function providerModeOf(p?: ProviderDTO): ProviderMode {
  return "PREMIUM";
}

export function ProviderModal({ provider, onClose, mode }: { provider?: ProviderDTO; onClose: () => void; mode?: ProviderMode }) {
  const { t } = useLang();
  const [tab, setTab] = useState(0);
  const p = provider;
  const m: ProviderMode = p ? providerModeOf(p) : mode || "PREMIUM";
  // apiUrl là CONTROLLED: trình duyệt có thói quen khôi phục giá trị đã gõ cho
  // field cùng tên giữa các lần mở modal (đã gặp: URL của một form bị áp sang
  // form khác khi sửa) — controlled value theo đúng NCC đang sửa mới chống được.
  const [apiUrl, setApiUrl] = useState(p?.apiUrl || "");
  const tabs = ["Thông tin cơ bản", "Cài đặt đồng bộ", "Tiền tệ & Giới hạn"];
  const title = p ? t("Chỉnh sửa nhà cung cấp") : t("Thêm nhà cung cấp Premium");
  return (
    <Modal title={title} onClose={onClose} wide>
      <form action={adminSaveProvider}>
        {p && <input type="hidden" name="id" value={p.id} />}
        <div className="flex gap-1 border-b border-slate-100 px-6 pt-3">
          {tabs.map((tb, i) => (
            <button key={tb} type="button" onClick={() => setTab(i)} className={`rounded-t-lg px-3.5 py-2 text-sm font-semibold transition ${tab === i ? "bg-blue-50 text-blue-700" : "text-slate-500 hover:text-slate-800"}`}>{t(tb)}</button>
          ))}
        </div>
        <div className="max-h-[62vh] overflow-y-auto px-6 py-5">
          <div className={tab === 0 ? "space-y-4" : "hidden"}>
            <div><label className={lbl}>{t("Tên nhà cung cấp *")}</label><input name="name" required defaultValue={p?.name || ""} className={inp} placeholder={t("Nhập tên nhà cung cấp")} /></div>
            <div>
              <label className={lbl}>URL API *</label>
              <input name="apiUrl" required value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} autoComplete="off" className={inp} placeholder="https://api.example.com" />
              <p className="mt-1 text-xs text-slate-400">{t("Dán link API dạng .../api/v2 — hệ thống tự suy ra link sản phẩm .../api/product.")}</p>
            </div>
            <div>
              <label className={lbl}>API Key {p ? "" : "*"}</label>
              <input name="apiKey" type="password" defaultValue={p ? "••••••••••••••••" : ""} className={inp} placeholder={t("Nhập API key")} autoComplete="new-password" />
              <p className="mt-1 text-xs text-slate-400">{p ? t("Để nguyên dấu • nếu không đổi key.") : t("API Key được mã hoá an toàn.")}</p>
            </div>
            <input type="hidden" name="kind" value="PREMIUM" />
            <input type="hidden" name="driver" value="STANDARD" />
            <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-500">
              {t("Nhà cung cấp Premium chuẩn đối tác: đồng bộ catalog sản phẩm số (tài khoản, key, gói) vào cửa hàng Premium.")}
            </p>
            <Switch name="active" defaultChecked={p ? p.active : true} label={t("Trạng thái (đang hoạt động)")} />
            <div><label className={lbl}>{t("Mô tả")}</label><textarea name="note" rows={2} defaultValue={p?.note || ""} className={inp} placeholder={t("Nhập mô tả về nhà cung cấp...")} /></div>
          </div>
          <div className={tab === 1 ? "space-y-4" : "hidden"}>
            <div>
              <label className={lbl}>{t("Tỷ lệ giá (%)")}</label>
              <input name="markupPercent" type="number" min={0} max={500} step="0.01" defaultValue={p?.markupPercent ?? 30} className={inp} />
              <p className="mt-1 text-xs text-slate-400">{t("Tỷ lệ tăng giá khi đồng bộ sản phẩm từ nhà cung cấp.")}</p>
            </div>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-4 py-2">
              <Switch name="syncServices" defaultChecked={p ? p.syncServices : true} label={t("Đồng bộ sản phẩm")} />
              <Switch name="autoSync" defaultChecked={p ? p.autoSync : true} label={t("Tự động đồng bộ mỗi ngày")} />
              <Switch name="syncCategories" defaultChecked={p ? p.syncCategories : true} label={t("Đồng bộ danh mục")} />
              <Switch name="autoUpdatePrice" defaultChecked={p ? p.autoUpdatePrice : true} label={t("Tự động cập nhật giá")} />
              <Switch name="syncContent" defaultChecked={p ? p.syncContent : false} label={t("Cập nhật tên sản phẩm khi đồng bộ")} />
            </div>
          </div>
          <div className={tab === 2 ? "space-y-4" : "hidden"}>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={lbl}>{t("Đơn vị tiền tệ")}</label>
                <select name="currency" defaultValue={p?.currency || "VND"} className={inp}><option value="VND">VND</option><option value="USD">USD</option></select>
              </div>
              <div><label className={lbl}>{t("Ngưỡng số dư tối thiểu (VNĐ)")}</label><input name="minBalanceAlert" type="number" step="0.01" min={0} defaultValue={vndInput(p?.minBalanceAlert ?? 0)} className={inp} /></div>
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 px-6 py-4">
          <button type="button" onClick={onClose} className="btn-ghost btn-sm !px-5 !py-2.5">{t("Hủy")}</button>
          <button className="btn-primary px-5">{p ? t("Cập nhật nhà cung cấp") : t("Lưu nhà cung cấp")}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Danh sách nhà cung cấp + nút thêm (nay chỉ còn loại Premium) và
 *  các hành động từng dòng: sửa, đồng bộ, kiểm tra số dư, xoá. */
export function ProvidersClient({ providers }: { providers: ProviderDTO[] }) {
  const { t, td, m } = useLang();
  const [editing, setEditing] = useState<ProviderDTO | undefined>(undefined);
  const [addMode, setAddMode] = useState<ProviderMode>("PREMIUM");
  const [open, setOpen] = useState(false);
  const iconBtn = "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800";
  const openAdd = (mode: ProviderMode) => { setEditing(undefined); setAddMode(mode); setOpen(true); };
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <form action={adminSyncAllProviders}><PendingSyncButton className="btn-ghost !px-4" pendingText={t("Đang đồng bộ…")}>{t("Đồng bộ tất cả")}</PendingSyncButton><PendingSyncNote text={t("Đang đồng bộ tất cả nhà cung cấp — kéo catalog về và cập nhật sản phẩm, gói…")} /></form>
        <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
        {/* Một nút Thêm duy nhất — nay chỉ còn một loại nguồn Premium
            (nguồn decor đời đầu đã gỡ 2026-11-28; SubSavr cấu hình ở Mini App admin). */}
        <button onClick={() => openAdd("PREMIUM")} className="btn-primary !px-4 !py-2.5">
          {t("+ Thêm nhà cung cấp")}
        </button>
      </div>
      {/* key theo đích mở: điều hướng mềm sau server action GIỮ instance modal
          (state không tự reset) — không có key, form thêm mở sau form sửa
          sẽ còn nguyên URL đã gõ ở form trước (đã gặp thật khi kiểm chứng). */}
      {open && <ProviderModal key={editing ? `edit-${editing.id}` : `add-${addMode}`} provider={editing} mode={addMode} onClose={() => setOpen(false)} />}
      <div className="card mt-5 overflow-x-auto">
        <table className="w-full min-w-[880px]">
          <thead><tr className="border-b border-slate-100">
            <th className="th">{t("Nhà cung cấp")}</th><th className="th">{t("Sản phẩm")}</th><th className="th">API</th><th className="th">{t("Tỷ lệ")}</th><th className="th">{t("Tiền tệ")}</th><th className="th">{t("Số dư")}</th><th className="th">{t("Trạng thái")}</th><th className="th text-right">{t("Hành động")}</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {providers.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50/60">
                <td className="td"><div className="font-bold text-slate-800">{p.name}</div><div className="max-w-[220px] truncate text-xs text-slate-400">{p.apiUrl}</div></td>
                <td className="td text-slate-600">{`${num(p.serviceCount)} ${t("sản phẩm")}`}</td>
                <td className="td">
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">Premium</span>
                  <div className="mt-1 text-xs text-slate-400">{p.lastSyncAt ? `${t("Đồng bộ")}: ${p.lastSyncAt}` : t("Chưa đồng bộ")}</div></td>
                <td className="td">
                  <form action={adminProviderMarkup} className="flex items-center gap-1.5">
                    <input type="hidden" name="id" value={p.id} />
                    <input name="markupPercent" type="number" min={0} max={500} step="0.01" defaultValue={p.markupPercent} className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-sm" />
                    <span className="text-sm text-slate-500">%</span>
                    <button className="text-brand-600 hover:text-brand-700" title={t("Lưu tỷ lệ")}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /></svg></button>
                  </form>
                </td>
                <td className="td text-slate-600">{p.currency}</td>
                <td className="td font-semibold text-slate-700">{p.balanceCache ? m(p.balanceCache) : "—"}</td>
                <td className="td">{p.active ? <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-600">{t("Đang hoạt động")}</span> : <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-500">{t("Đã tắt")}</span>}</td>
                <td className="td">
                  <div className="flex items-center justify-end gap-1.5">
                    <button className={iconBtn} title={t("Sửa")} onClick={() => { setEditing(p); setOpen(true); }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /></svg></button>
                    <form action={adminProviderAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="kind" value="sync" /><PendingSyncButton className={iconBtn} pendingText=""><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6" /></svg></PendingSyncButton></form>
                    <form action={adminProviderAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="kind" value="balance" /><PendingSyncButton className={iconBtn} pendingText=""><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4.5v15l13-7.5-13-7.5Z" /></svg></PendingSyncButton></form>
                    <form action={adminDeleteProvider} onSubmit={(e) => { if (!confirm(`${t("Xoá nhà cung cấp")} ${p.name}?`)) e.preventDefault(); }}><input type="hidden" name="id" value={p.id} /><button className={`${iconBtn} hover:!bg-rose-50 hover:!text-rose-600`} title={t("Xoá")}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6" /></svg></button></form>
                  </div>
                </td>
              </tr>
            ))}
            {providers.length === 0 && <tr><td colSpan={8} className="td py-10 text-center text-slate-400">{t("Chưa có nhà cung cấp nào — bấm nút thêm ở trên để tạo.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

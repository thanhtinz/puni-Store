"use client";
import { useRef, useState } from "react";
import { useLang } from "@/components/lang";
import { CopyBtn } from "@/components/client";
import { I } from "@/components/ui";
import { saveApiKeyIpsAction } from "@/app/actions/user";

/** Form whitelist IP cho API key (Hồ sơ → tab Kết nối API) với CÔNG TẮC
 *  bật/tắt (lệnh Tín 2026-11-14): TẮT thì ẩn luôn toàn bộ phần thân — chỉ
 *  còn đúng một hàng icon + tiêu đề + công tắc cho gọn, và gạt tắt là LƯU
 *  NGAY (form tự gửi, danh sách IP vẫn giữ nguyên trong DB qua input ẩn);
 *  BẬT mới xổ phần thân: mô tả + ô nhập IP + IP hiện tại + nút Lưu.
 *  Trạng thái lưu vào User.apiKeyIpsEnabled; máy chủ chỉ chặn IP khi đang
 *  bật (ipWhitelistActive). */
export function WhitelistForm({ enabled, ips, myIp }: { enabled: boolean; ips: string; myIp: string }) {
  const { t } = useLang();
  const [on, setOn] = useState(enabled);
  const formRef = useRef<HTMLFormElement>(null);
  const toggle = (checked: boolean) => {
    setOn(checked);
    // Gạt TẮT = lưu ngay trạng thái tắt (không cần nút Lưu riêng nữa)
    if (!checked) requestAnimationFrame(() => formRef.current?.requestSubmit());
  };
  return (
    <form ref={formRef} action={saveApiKeyIpsAction} className="rounded-2xl border border-slate-200/70 bg-slate-50/60 p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-500/30">{I.shield}</span>
        <div className="min-w-0 flex-1 font-bold text-slate-900">{t("Whitelist IP cho API key")}</div>
        <label className="relative inline-flex shrink-0 cursor-pointer items-center" title={t("Bật giới hạn theo IP")}>
          <input type="checkbox" name="apiKeyIpsEnabled" value="1" className="peer sr-only" checked={on} onChange={(e) => toggle(e.target.checked)} />
          <span className="relative block h-6 w-11 rounded-full bg-slate-300 transition peer-checked:bg-brand-600 after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5" />
        </label>
      </div>
      {on ? (
        <>
          <p className="mt-1.5 text-sm text-slate-500">{t("Chỉ các địa chỉ IP trong danh sách này mới gọi được API bằng key của bạn.")}</p>
          <div className="mt-3">
            <label className="lbl">{t("Mỗi IP hoặc dải CIDR một dòng")}</label>
            <textarea className="inp font-mono" name="apiKeyIps" rows={4} defaultValue={ips} placeholder={"203.0.113.25\n203.0.113.0/24"} />
          </div>
          <p className="mt-1.5 text-xs text-slate-400">{t("IP hiện tại của bạn:")} <span className="inline-flex items-center gap-2 rounded-lg bg-white px-2.5 py-1 font-mono text-xs text-slate-700 ring-1 ring-slate-200">{myIp}<CopyBtn embedded text={myIp} /></span> {t("— thêm IP này vào danh sách nếu bạn gọi API từ chính kết nối hiện tại.")}</p>
          <button className="btn-primary mt-3">{t("Lưu whitelist IP")}</button>
        </>
      ) : (
        <input type="hidden" name="apiKeyIps" value={ips} />
      )}
    </form>
  );
}

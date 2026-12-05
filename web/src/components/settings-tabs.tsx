"use client";
import { useState, type ReactNode } from "react";

/** Thanh tab kiểu panel mẫu: hàng ngang cuộn được, tab đang chọn chữ xanh +
 *  gạch chân xanh. Tab đang mở được GIỮ QUA LẦN LƯU (lệnh Tín 2026-11-14:
 *  đang cấu hình tab nào, lưu xong phải ở lại tab đó): initial lấy từ
 *  ?tab= trên URL, bấm tab thì đồng bộ ?tab= bằng replaceState, và một
 *  input ẩn settings_tab nằm trong form để server action biết đường quay
 *  về đúng tab sau khi lưu. */
export default function SettingsTabs({ tabs, initial }: { tabs: { id: string; label: string; icon?: ReactNode; content: ReactNode }[]; initial?: string }) {
  const [active, setActive] = useState(initial && tabs.some((t) => t.id === initial) ? initial : tabs[0]?.id);
  const pick = (id: string) => {
    setActive(id);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", id);
      window.history.replaceState(null, "", url.toString());
    } catch {}
  };
  return (
    <div>
      <input type="hidden" name="settings_tab" value={active || ""} />
      <div className="mb-6 flex gap-1 overflow-x-auto border-b border-slate-200 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => pick(t.id)}
            className={`relative -mb-px flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold transition ${active === t.id ? "border-brand-600 text-brand-600" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"}`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.id} className={active === t.id ? "space-y-6" : "hidden"}>
          {t.content}
        </div>
      ))}
    </div>
  );
}

"use client";

import { useState } from "react";
import LoginPopup from "./login-popup";
import type { Lang } from "@/app/pub/i18n";

/**
 * Cổng đăng nhập ở cửa web khi CHƯA có phiên (Tín lệnh
 * 2026-12-01 20:28: bỏ kiểu chuyển trang đăng nhập): khách chạm
 * vào khu cần đăng nhập (/user /staff /admin) thì POPUP đăng
 * nhập hiện ngay tại trang — nền là thẻ giới thiệu khu vực, đóng
 * popup thì về trang chủ. Sau khi đăng nhập xong (OAuth quay
 * lại) phiên đã có, vỏ web render thẳng bề mặt.
 */
export default function WebLoginGate({
  surface,
  googleConfigured,
  botName,
  areaLabel,
  lang = "vi",
  strings,
  embedded = false,
}: {
  surface: "user" | "staff" | "admin";
  googleConfigured: boolean;
  botName: string;
  areaLabel: string;
  /** Ngôn ngữ khách đã chọn — truyền xuống popup đăng nhập. */
  lang?: Lang;
  /** Chuỗi cổng đã bản địa hoá từ _shell (hệ dịch "gate" +
   *  dict pub); thiếu -> nguồn VI. */
  strings?: { needLogin: string; login: string; backHomePage: string };
  /** Nhúng trong chrome công khai (trang khách ở đường dẫn
   *  gốc): bỏ khung trang riêng + footer riêng vì header/
   *  footer dùng chung đã bọc ngoài. */
  embedded?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const needLogin = strings?.needLogin ?? `Bạn cần đăng nhập để vào khu vực này của ${botName}.`;
  const loginLabel = strings?.login ?? "Đăng nhập";
  const backLabel = strings?.backHomePage ?? "Về trang chủ";
  if (embedded) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10">
        <section className="rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05),0_10px_28px_rgba(16,24,40,0.05)] ring-1 ring-[#E7ECF3]">
          <p className="text-sm font-bold text-slate-800">{areaLabel}</p>
          <p className="mt-2 text-[13px] leading-5 text-slate-500">{needLogin}</p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-4 inline-block rounded-xl px-4 py-2.5 text-sm font-bold text-white"
            style={{ background: "linear-gradient(135deg,#0CA691,#0B8BD4)" }}
          >
            {loginLabel}
          </button>
          <a href="/" className="ml-2 inline-block rounded-xl px-4 py-2.5 text-sm font-bold text-slate-600 ring-1 ring-[#E7ECF3]">
            {backLabel}
          </a>
        </section>
        {open && (
          <LoginPopup
            surface={surface}
            googleConfigured={googleConfigured}
            lang={lang}
            onClose={() => { setOpen(false); window.location.href = "/"; }}
          />
        )}
      </div>
    );
  }
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col px-4 py-6" style={{ background: "#F3F5F9" }}>
      <section className="rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.05),0_10px_28px_rgba(16,24,40,0.05)] ring-1 ring-[#E7ECF3]">
        <p className="text-sm font-bold text-slate-800">{areaLabel}</p>
        <p className="mt-2 text-[13px] leading-5 text-slate-500">
          {needLogin}
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-4 inline-block rounded-xl px-4 py-2.5 text-sm font-bold text-white"
          style={{ background: "linear-gradient(135deg,#0CA691,#0B8BD4)" }}
        >
          {loginLabel}
        </button>
        <a href="/" className="ml-2 inline-block rounded-xl px-4 py-2.5 text-sm font-bold text-slate-600 ring-1 ring-[#E7ECF3]">
          {backLabel}
        </a>
      </section>
      <footer className="mt-auto pt-6 text-center text-[12px] text-slate-400">{botName} — Web</footer>
      {open && (
        <LoginPopup
          surface={surface}
          googleConfigured={googleConfigured}
          lang={lang}
          onClose={() => { setOpen(false); window.location.href = "/"; }}
        />
      )}
    </main>
  );
}

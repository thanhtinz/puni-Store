"use client";
import { useState } from "react";
import { useLang } from "@/components/lang";
import { CopyBtn } from "@/components/client";
import { I } from "@/components/ui";
import { createMcpLinkAction, regenMcpLinkAction, revokeMcpLinkAction } from "@/app/actions/user";

/** Thẻ "Kết nối với AI" ở Hồ sơ → tab Kết nối API: khách tạo
 *  một LINK CÁ NHÂN chứa token riêng, dán vào Claude/ChatGPT/Grok/Muse/
 *  Cursor là AI tự kết nối và mua hàng trừ ví. Chưa có link → nút Tạo link;
 *  đã có → hàng 3 nút (hiện/ẩn · tạo lại · thu hồi, hai thao tác sau hỏi
 *  xác nhận trước) + ô link đứt nét (mặc định che) + dòng "Lần dùng gần
 *  nhất". Token do máy chủ cấp/thu hồi qua server action; thẻ này chỉ trình
 *  bày và chuyển trạng thái hiện/ẩn ở phía khách. */
export function McpConnectCard({ link, lastUsedLabel }: { link: string | null; lastUsedLabel: string | null }) {
  const { t } = useLang();
  const [show, setShow] = useState(false);
  const iconBtn = "flex h-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-brand-300 hover:text-brand-600";
  return (
    <div className="card p-6">
      <div className="text-xl font-bold text-slate-900">{t("Kết nối với AI")}</div>
      <p className="mt-1 text-sm leading-relaxed text-slate-500">
        {t("Link cá nhân cho Claude, ChatGPT, Grok, Muse hoặc Cursor. Ai giữ link này đều có thể tiêu số dư của bạn.")}
      </p>
      {!link ? (
        <>
          <p className="mt-3 text-sm text-slate-600">{t("Tạo một link kết nối cá nhân, rồi dán vào ứng dụng AI của bạn.")}</p>
          <form action={createMcpLinkAction} className="mt-4">
            <button className="rounded-2xl border border-brand-200 bg-brand-50 px-7 py-3.5 text-[15px] font-semibold text-brand-700 transition hover:bg-brand-100">{t("Tạo link")}</button>
          </form>
        </>
      ) : (
        <>
          <div className="mt-4 flex gap-2">
            <button type="button" className={`${iconBtn} flex-1`} title={show ? t("Ẩn link") : t("Hiện link")} aria-label={show ? t("Ẩn link") : t("Hiện link")} onClick={() => setShow((v) => !v)}>
              {show ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.9 4.24A9.5 9.5 0 0 1 12 4c7 0 10 8 10 8a13.2 13.2 0 0 1-3.79 4.68M6.61 6.61A13.5 13.5 0 0 0 2 12s3 8 10 8a9.7 9.7 0 0 0 5.39-1.61M2 2l20 20M9.88 9.88a3 3 0 1 0 4.24 4.24" /></svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-8 10-8 10 8 10 8-3 8-10 8-10-8-10-8Z" /><circle cx="12" cy="12" r="3" /></svg>
              )}
            </button>
            <form action={regenMcpLinkAction} className="flex-1" onSubmit={(e) => { if (!window.confirm(t("Tạo link mới? Link hiện tại ngừng hoạt động ngay lập tức."))) e.preventDefault(); }}>
              <button className={`${iconBtn} w-full`} title={t("Tạo lại link")} aria-label={t("Tạo lại link")}>{I.refresh}</button>
            </form>
            <form action={revokeMcpLinkAction} className="flex-1" onSubmit={(e) => { if (!window.confirm(t("Thu hồi link? Các ứng dụng AI sẽ mất quyền truy cập vào tài khoản của bạn."))) e.preventDefault(); }}>
              <button className={`${iconBtn} w-full hover:border-red-300 hover:text-red-500`} title={t("Thu hồi link")} aria-label={t("Thu hồi link")}>{I.trash}</button>
            </form>
          </div>
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-dashed border-slate-300 bg-white px-3 py-2.5">
            <div className="min-w-0 flex-1 break-all pt-0.5 font-mono text-[13px] leading-relaxed text-slate-700">{show ? link : "••••••••••••"}</div>
            <CopyBtn embedded text={link} />
          </div>
          <p className="mt-3 text-sm text-slate-500">{t("Lần dùng gần nhất:")} {lastUsedLabel || t("chưa từng dùng")}</p>
        </>
      )}
    </div>
  );
}

"use client";

import React from "react";
import { PUB_DICT, shopHelpAddress, type Lang } from "@/app/pub/i18n";

/**
 * POPUP ĐĂNG NHẬP WEB (Tín lệnh 2026-12-01 20:28: bỏ kiểu chuyển
 * trang đăng nhập — bấm "Đăng nhập" ở cửa web là HIỆN POPUP ngay
 * tại trang). CHỈ còn nút Discord (luồng OAuth web hiện có) —
 * đăng nhập Google ĐÃ BỎ HẲN (Tín lệnh 2026-12-05).
 * Dưới cùng là dòng đồng ý Điều khoản + Chính sách quyền riêng tư (link
 * tới trang tương ứng). Dùng ở trang chủ công khai + cổng các
 * khu /user /staff /admin khi chưa có phiên.
 */

const INK = "#0B0B0C";
const MUTED = "#585863";
const LINE = "#E8E8EA";

function DiscordGlyph({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.32 4.37a19.8 19.8 0 0 0-4.93-1.51 13.8 13.8 0 0 0-.64 1.28 18.3 18.3 0 0 0-5.5 0 13.8 13.8 0 0 0-.64-1.28c-1.71.29-3.37.8-4.93 1.51A20.3 20.3 0 0 0 .1 18.06a19.9 19.9 0 0 0 6.04 3.03c.49-.66.93-1.37 1.3-2.1a12.9 12.9 0 0 1-2.05-.98c.17-.12.34-.25.5-.38a14.2 14.2 0 0 0 12.22 0c.16.13.33.26.5.38-.65.38-1.34.71-2.05.98.37.73.81 1.44 1.3 2.1a19.8 19.8 0 0 0 6.04-3.03 20.2 20.2 0 0 0-2.58-13.69ZM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42s.96-2.42 2.16-2.42 2.18 1.09 2.16 2.42c0 1.34-.96 2.42-2.16 2.42Zm7.96 0c-1.18 0-2.16-1.08-2.16-2.42s.96-2.42 2.16-2.42 2.18 1.09 2.16 2.42c0 1.34-.95 2.42-2.16 2.42Z" />
    </svg>
  );
}

export default function LoginPopup({
  surface = "user",
  onClose,
  lang = "vi",
  supportEmail,
}: {
  supportEmail?: string;
  surface?: "user" | "staff" | "admin";
  onClose: () => void;
  /** Ngôn ngữ hiển thị theo lựa chọn của khách (cookie puni_lang,
   *  bề mặt gọi truyền xuống); mặc định VI như trước. */
  lang?: Lang;
}) {
  const t = PUB_DICT[lang];
  const helpAddress = shopHelpAddress(supportEmail);
  /* Câu đồng ý có 2 link nằm giữa câu — tách theo {terms}/{privacy}
   *  để thứ tự từ của từng ngôn ngữ vẫn tự nhiên. */
  const agreeNodes: React.ReactNode[] = [];
  t.loginAgreeFull.split(/(\{terms\}|\{privacy\})/).forEach((part, i) => {
    if (part === "{terms}") agreeNodes.push(<a key={i} href="/dieu-khoan" className="font-semibold underline" style={{ color: "#078A77" }}>{t.termsUse}</a>);
    else if (part === "{privacy}") agreeNodes.push(<a key={i} href="/chinh-sach-bao-mat" className="font-semibold underline" style={{ color: "#078A77" }}>{t.privacyPolicy}</a>);
    else if (part) agreeNodes.push(<React.Fragment key={i}>{part}</React.Fragment>);
  });
  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={t.login}>
      <button type="button" aria-label={t.closeLabel} onClick={onClose} className="absolute inset-0 h-full w-full cursor-default" style={{ background: "rgba(12,12,14,.5)", backdropFilter: "blur(3px)" }} />
      <div className="relative w-full bg-white shadow-2xl" style={{ maxWidth: 420, borderRadius: "22px 22px 0 0", padding: "26px 24px 22px", maxHeight: "92dvh", overflowY: "auto" }}>
        <button type="button" onClick={onClose} aria-label={t.closeLabel} className="absolute grid place-items-center bg-white" style={{ top: 12, right: 12, width: 36, height: 36, borderRadius: 12, boxShadow: `inset 0 0 0 1px ${LINE}`, color: INK }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
        <h2 style={{ fontSize: 21, fontWeight: 900, letterSpacing: "-.02em", color: INK, textAlign: "center" }}>{t.login}</h2>
        <p className="mt-1" style={{ fontSize: 13.5, color: MUTED, lineHeight: 1.55, textAlign: "center" }}>
          {t.loginChoose}
        </p>

        <div className="mt-5 flex flex-col gap-2.5">
          <a
            href={`/api/web-auth/login?surface=${surface}`}
            onClick={() => { try { sessionStorage.setItem("puni:login-pending", String(Date.now())); } catch { /* bỏ qua */ } }}
            className="flex items-center justify-center gap-2.5 text-white transition hover:brightness-110"
            style={{ background: "#5865F2", color: "#FFFFFF", borderRadius: 999, padding: "13px 18px", fontSize: 15, fontWeight: 700 }}
          >
            <DiscordGlyph /> {t.loginFull}
          </a>
        </div>

        {surface==="user" && (
          <p className="mt-4 text-center" style={{fontSize:14,color:MUTED,lineHeight:1.5,overflowWrap:"anywhere"}}>
            {lang==="vi" ? "Không vào được Discord?" : lang==="ru" ? "Нет доступа к Discord?" : "Can't access Discord?"}{" "}
            <a href={`mailto:${helpAddress}`} style={{color:"#5133b5",textDecoration:"underline",fontWeight:650}}>{helpAddress}</a>
          </p>
        )}

        <p className="mt-5 text-center" style={{ fontSize: 12, color: MUTED, lineHeight: 1.6 }}>
          {agreeNodes}
        </p>
      </div>
    </div>
  );
}

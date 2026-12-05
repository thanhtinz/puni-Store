"use client";
import { useEffect, useRef } from "react";

/** Widget Cloudflare Turnstile — chỉ render khi admin đã bật + cấu hình
 *  Site Key (trang auth truyền xuống). Cùng khuôn RecaptchaWidget: nạp
 *  script api.js dạng explicit rồi render vào div; Turnstile tự chèn ô
 *  ẩn tên "cf-turnstile-response" vào form chứa widget, máy chủ đọc
 *  đúng tên đó (lib/security verifyTurnstile). */
export function TurnstileWidget({ siteKey }: { siteKey: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const render = () => {
      const ts = (window as any).turnstile;
      if (ts && ref.current && !ref.current.hasChildNodes()) {
        try { ts.render(ref.current, { sitekey: siteKey }); } catch {}
      }
    };
    if ((window as any).turnstile) { render(); return; }
    const id = "turnstile-js";
    if (!document.getElementById(id)) {
      const sc = document.createElement("script");
      sc.id = id;
      sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      sc.async = true;
      sc.onload = () => setTimeout(render, 300);
      document.head.appendChild(sc);
    } else {
      const t = setInterval(() => { if ((window as any).turnstile) { clearInterval(t); render(); } }, 300);
      return () => clearInterval(t);
    }
  }, [siteKey]);
  return <div ref={ref} className="flex justify-center" />;
}

"use client";

import { useEffect, useRef, useState } from "react";

/**
 * NÚT VỀ ĐẦU TRANG kiểu VÒNG TIẾN TRÌNH TRÒN (Tín chốt 2026-12-03
 * ở chat chính — huỷ 3 mẫu Noel quả châu/hộp quà/vòng nguyệt quế
 * đã mockup, làm nút BÌNH THƯỜNG): nút tròn cố định góc dưới-phải,
 * vòng SVG quanh nút ĐẦY DẦN theo tiến độ cuộn trang
 * (scrollY / (chiều cao trang − chiều cao màn hình)), giữa nút là
 * mũi tên lên SVG. Phong cách sạch: nền trắng ĐẶC + bóng nhẹ,
 * vòng gradient xanh dương ngọc #0CA691→#0B8BD4 của web.
 * (2026-12-03: GỠ backdrop-filter/blur — vệt KHUNG VUÔNG quanh
 * nút mà Tín bắt được trong ảnh chụp truy tới gốc thật KHÔNG
 * phải blur: class "ring" của SVG trùng đúng utility `.ring`
 * của Tailwind (box-shadow vòng 3px xanh blue-500 50%) → SVG
 * bị đóng một box-shadow VUÔNG (SVG không bo góc) lan 3px ra
 * ngoài hộp. Đã đổi mọi class con thành tiền tố puni-btt-*
 * (ring/track/prog/arrow) để không bao giờ va utility nữa, và
 * nâng specificity rule nền (.puni-btt.puni-btt) để thắng rule
 * `.pub10 button{background:none}` — trước đó nền trắng + viền
 * của nút bị rule đó nuốt trên trang công khai.)
 *
 * Hành vi: ẩn ở đầu trang, chỉ hiện sau khi cuộn qua 1 màn hình;
 * bấm = cuộn mượt về đầu trang; prefers-reduced-motion -> về đầu
 * tức thì + tắt hiệu ứng hiện/ẩn.
 *
 * Hiệu năng (bài học Santa giật trên mobile): nghe scroll THỤ
 * ĐỘNG + rAF, tiến độ ghi THẲNG vào stroke-dashoffset của vòng
 * qua ref (không re-render mỗi frame); maxScroll được CACHE —
 * chỉ đo lại khi resize hoặc ResizeObserver trên body báo chiều
 * cao đổi, cộng dải bảo vệ "scrollY vượt cache thì nới cache" —
 * không đo layout nặng mỗi frame.
 *
 * variant "user" (khu /user): ở khổ hẹp nút NÂNG lên trên dải
 * dính đáy của trang Thử đồ (sticky bottom:14, cao ~76px) để
 * không đè lên nó; khổ rộng ≥1280px cột nội dung (max 1200px)
 * kết thúc trước vùng nút nên hạ về khoảng chuẩn.
 *
 * variant "pub" (chrome công khai): ở khổ <1024px có TAB BAR
 * mobile cố định ở đáy (cao ~66px + safe-area — cùng số chừa
 * padding-bottom của .pub10) nên nút NÂNG lên trên tab bar
 * (bottom = safe-area + 80px, hở ~14px); ≥1024px tab bar ẩn
 * hẳn (display:none) nên giữ khoảng chuẩn 16px (Tín báo lỗi
 * nút dính vào tab bar 2026-12-04 14:04).
 */

const RING_C = 2 * Math.PI * 21; // chu vi vòng r=21 ≈ 131.95

const BTT_CSS = `
.puni-btt.puni-btt{position:fixed;right:16px;bottom:calc(env(safe-area-inset-bottom,0px) + 16px);z-index:70;width:48px;height:48px;border-radius:50%;border:1px solid rgba(16,16,20,.07);background:#FFFFFF;box-shadow:0 10px 26px -10px rgba(16,16,20,.30),0 2px 6px rgba(16,16,20,.08);display:grid;place-items:center;cursor:pointer;padding:0;color:#0B8BD4;opacity:0;visibility:hidden;transform:translateY(10px) scale(.94);pointer-events:none;transition:opacity .25s ease,transform .25s ease,visibility 0s linear .25s}
.puni-btt.on{opacity:1;visibility:visible;transform:none;pointer-events:auto;transition:opacity .25s ease,transform .25s ease}
.puni-btt:active{transform:scale(.96)}
.puni-btt .puni-btt-ring{position:absolute;inset:0;transform:rotate(-90deg);pointer-events:none}
.puni-btt .puni-btt-track{fill:none;stroke:#E9EEF4;stroke-width:3}
.puni-btt .puni-btt-prog{fill:none;stroke:url(#puniBttGrad);stroke-width:3;stroke-linecap:round}
.puni-btt .puni-btt-arrow{width:20px;height:20px;pointer-events:none}
@media (max-width:1279px){.puni-btt.user{bottom:calc(env(safe-area-inset-bottom,0px) + 96px)}}
@media (max-width:1023px){.puni-btt.pub{bottom:calc(env(safe-area-inset-bottom,0px) + 80px)}}
@media (prefers-reduced-motion:reduce){.puni-btt{transition:none}}
`;

export default function BackToTop({
  label = "Về đầu trang",
  variant = "pub",
}: {
  label?: string;
  variant?: "pub" | "user";
}) {
  const [show, setShow] = useState(false);
  const ringRef = useRef<SVGCircleElement>(null);
  const showRef = useRef(false);
  const maxRef = useRef(0);
  const rafRef = useRef(0);

  useEffect(() => {
    const doc = document.documentElement;
    const measure = () => {
      maxRef.current = Math.max(0, doc.scrollHeight - window.innerHeight);
    };
    const update = () => {
      rafRef.current = 0;
      const y = window.scrollY || doc.scrollTop || 0;
      // Nội dung cao thêm mà chưa kịp đo lại (ảnh mới tải, danh
      // sách dài thêm): scrollY vượt cache thì nới cache tại chỗ
      // thay vì đo layout — vòng chạm đáy vẫn đầy đúng 100%.
      if (y > maxRef.current) maxRef.current = y;
      const max = maxRef.current;
      const prog = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
      const ring = ringRef.current;
      if (ring) ring.style.strokeDashoffset = String(RING_C * (1 - prog));
      const shouldShow = y > window.innerHeight;
      if (shouldShow !== showRef.current) {
        showRef.current = shouldShow;
        setShow(shouldShow);
      }
    };
    const onScroll = () => {
      if (!rafRef.current) rafRef.current = requestAnimationFrame(update);
    };
    measure();
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", measure);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && document.body) {
      ro = new ResizeObserver(measure);
      ro.observe(document.body);
    }
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", measure);
      if (ro) ro.disconnect();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    };
  }, []);

  const toTop = () => {
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  };

  return (
    <>
      <style>{BTT_CSS}</style>
      <button
        type="button"
        className={`puni-btt ${variant}${show ? " on" : ""}`}
        aria-label={label}
        title={label}
        aria-hidden={!show}
        tabIndex={show ? 0 : -1}
        onClick={toTop}
      >
        <svg className="puni-btt-ring" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="puniBttGrad" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#0CA691" />
              <stop offset="1" stopColor="#0B8BD4" />
            </linearGradient>
          </defs>
          <circle className="puni-btt-track" cx="24" cy="24" r="21" />
          <circle
            ref={ringRef}
            className="puni-btt-prog"
            cx="24"
            cy="24"
            r="21"
            strokeDasharray={RING_C}
            strokeDashoffset={RING_C}
          />
        </svg>
        <svg className="puni-btt-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <path d="M12 19V5M5 12l7-7 7 7" />
        </svg>
      </button>
    </>
  );
}

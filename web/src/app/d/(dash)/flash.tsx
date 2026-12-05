"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sanitizeFlashText } from "./flash-guard";

/* Icon của toast: dùng đúng path của bộ I dùng chung toàn web
 * (I.check / I.alert / I.x trong src/components/ui.tsx, chép nguyên
 * văn path + thuộc tính svg của P). Không import trực tiếp bộ I vì
 * module components/ui.tsx tạo JSX ở tầng module — chỉ nạp được trong
 * Next, còn flash.tsx nằm trong chuỗi import mà bộ test nạp bằng tsx
 * (qua ui.tsx của dashboard) nên kéo module đó vào là crash test. */
function ToastIcon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICON_CHECK = "M20 6 9 17l-5-5";
const ICON_ALERT = "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h16.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01";
const ICON_X = "M18 6 6 18M6 6l12 12";

/** Thời gian hiện toast (ms) — HẰNG SỐ DUY NHẤT của cả vòng đời toast:
 *  thanh đếm ngược và lúc tự đóng đều chạy từ vòng rAF bên dưới đọc
 *  cùng hằng số này (thanh chính là bộ hẹn giờ, không có đồng hồ thứ
 *  hai để mà lệch). */
const TOAST_MS = 4000;

/** Thông báo sau lưu (flash) của dashboard — TOAST POPUP nổi cố định ở
 *  top màn hình (chốt trình bày của Tín 2026-11-22): overlay đè lên nội
 *  dung, không đẩy trang xuống; TỰ ĐÓNG là hành vi chính — thanh đếm
 *  ngược mỏng ở mép dưới chạy từ đầy về 0 đúng TOAST_MS, hết thanh là
 *  toast đóng; nút X chỉ là phụ trợ để đóng ngay. Đóng (tự động hay
 *  bấm X) đều dọn tham số msg/err khỏi URL bằng router.replace để tải
 *  lại trang không hiện lại toast cũ.
 *
 *  Cơ chế lấy thông báo giữ nguyên đợt sửa 404 sau lưu: đọc ?msg=/?err=
 *  từ URL sống qua useSearchParams (trang đích render đúng nhờ cầu nối
 *  /d/saved — xem ui.tsx); props phía server chỉ là nguồn lùi cho lần
 *  tải đầy đủ đầu tiên (hai nguồn luôn trùng nhau khi URL có tham số).
 *  Mỗi nội dung thông báo hiện đúng MỘT lần: chữ ký (loại + nội dung)
 *  đã đóng thì không hiện lại dù nguồn props còn giữ giá trị cũ trong
 *  lúc URL đang được dọn. */
function DashFlashInner({ msg, err }: { msg?: string; err?: string }) {
  const sp = useSearchParams();
  const router = useRouter();
  const urlMsg = sp.get("msg") ?? undefined;
  const urlErr = sp.get("err") ?? undefined;
  // URL mang tham số flash thì URL là nguồn sự thật (vừa được redirect
  // tới); không có thì lùi về props phía server (lần tải đầy đủ đầu tiên
  // hai nguồn trùng nhau).
  const hasUrlFlash = urlMsg !== undefined || urlErr !== undefined;
  // Lọc chuỗi tín hiệu kỹ thuật của Next ("NEXT_REDIRECT"...) — không
  // bao giờ in ra cho người dùng (phòng thủ lớp 2, xem flash-guard.ts).
  const e = sanitizeFlashText(hasUrlFlash ? urlErr : err) ?? undefined;
  const m = sanitizeFlashText(hasUrlFlash ? urlMsg : msg) ?? undefined;
  const text = e || m;
  const sig = text ? `${e ? "err" : "msg"}:${text}` : null;

  const [dismissedSig, setDismissedSig] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const sigRef = useRef<string | null>(null);
  sigRef.current = sig;

  const dismiss = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setDismissedSig(sigRef.current);
    // Dọn msg/err khỏi URL (giữ nguyên các tham số khác như tab= và
    // phần #hash) — replace nên history không giữ bản có tham số.
    const params = new URLSearchParams(window.location.search);
    if (params.has("msg") || params.has("err")) {
      params.delete("msg");
      params.delete("err");
      const qs = params.toString();
      router.replace(window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash, { scroll: false });
    }
  }, [router]);

  const visible = sig !== null && sig !== dismissedSig;

  /* Vòng đời toast = MỘT vòng rAF duy nhất: mỗi frame vừa vẽ lại thanh
   * đếm ngược (scaleX từ 1 về 0) vừa kiểm tra hết giờ — elapsed chạm
   * TOAST_MS thì gọi dismiss() ngay trong frame đó, nên thời điểm
   * thanh về 0 và thời điểm toast đóng là cùng một khoảnh khắc. Tab bị
   * ẩn thì rAF tạm dừng: thanh đứng yên và toast cũng chờ, không lệch. */
  useEffect(() => {
    if (!visible) return;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const remain = Math.max(0, 1 - elapsed / TOAST_MS);
      if (barRef.current) barRef.current.style.transform = `scaleX(${remain})`;
      if (elapsed >= TOAST_MS) {
        dismiss();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [visible, sig, dismiss]);

  if (!visible || !text) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex justify-center px-3">
      <div
        role="status"
        className={`animate-dash-toast-in pointer-events-auto relative w-full max-w-md overflow-hidden rounded-xl text-white shadow-2xl ${
          e ? "bg-red-600" : "bg-emerald-600"
        }`}
      >
        <div className="flex items-start gap-2.5 px-4 py-3 pb-4">
          <span className="mt-px shrink-0" aria-hidden="true">
            <ToastIcon d={e ? ICON_ALERT : ICON_CHECK} />
          </span>
          <p className="min-w-0 flex-1 text-sm font-medium leading-5">{text}</p>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Đóng thông báo"
            className="shrink-0 rounded-md p-0.5 text-white/80 transition hover:bg-white/15 hover:text-white"
          >
            <ToastIcon d={ICON_X} size={18} />
          </button>
        </div>
        {/* Thanh đếm ngược ở mép dưới: nền mờ + phần chạy trắng tương
            phản; độ dài do vòng rAF ở trên điều khiển trực tiếp. */}
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25">
          <div ref={barRef} className="h-full w-full origin-left bg-white" style={{ transform: "scaleX(1)" }} />
        </div>
      </div>
    </div>
  );
}

export function DashFlash(props: { msg?: string; err?: string }) {
  return (
    <Suspense fallback={null}>
      <DashFlashInner {...props} />
    </Suspense>
  );
}

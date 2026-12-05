"use client";

import { useFormStatus } from "react-dom";

/** Nút submit cho các form ĐỒNG BỘ (server action gọi API nhà cung cấp —
 *  có thể mất nhiều giây): ngay khi bấm, nút khoá lại + hiện vòng xoay và
 *  chữ "Đang đồng bộ…" để admin biết thao tác đã nhận, thay vì bấm mà
 *  trang đứng yên không phản hồi (lệnh Tín 2026-11-15: "bấm mà nó ko nhảy").
 *  Phải nằm TRONG thẻ <form> của action tương ứng (useFormStatus đọc form
 *  cha gần nhất). */
export function PendingSyncButton({ className, pendingText, children }: {
  className?: string;
  pendingText: string;
  children: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <button disabled={pending} aria-disabled={pending} className={className}>
      {pending ? (
        <>
          <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
          {pendingText ? <> {pendingText}</> : null}
        </>
      ) : (
        children
      )}
    </button>
  );
}

/** Thanh trạng thái nổi trong LÚC đồng bộ đang chạy (lệnh Tín 2026-11-17:
 *  "ít nhất cũng phải hiện chi tiết đồng bộ lúc đồng bộ"): đặt BÊN TRONG
 *  form đồng bộ — khi form pending thì hiện pill cố định dưới màn hình
 *  nói rõ đang đồng bộ cái gì; xong thì tự biến mất và toast kết quả
 *  (kèm số lượng) của action lo phần chi tiết cuối. */
export function PendingSyncNote({ text }: { text: string }) {
  const { pending } = useFormStatus();
  if (!pending) return null;
  return (
    <div className="fixed bottom-5 left-1/2 z-[90] flex max-w-[92vw] -translate-x-1/2 items-center gap-2.5 rounded-full bg-slate-900/95 py-2.5 pl-4 pr-5 text-[13px] font-medium text-white shadow-2xl">
      <span className="inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-white/40 border-t-white" />
      <span className="truncate">{text}</span>
    </div>
  );
}

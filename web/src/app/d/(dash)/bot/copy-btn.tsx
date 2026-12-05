"use client";
import { useEffect, useRef, useState } from "react";
import { I } from "@/components/ui";

/** Nút sao chép nhỏ cho tab Bot ticket (thuần trình bày): bấm là chép
 *  `text` vào clipboard, icon đổi thành dấu tick ~1,5 giây. Bản icon
 *  (mặc định) dùng cạnh các ID rút gọn; bản có chữ dùng cho link mời.
 *  Clipboard API lỗi thì rơi về textarea + execCommand — chép không
 *  được thì bỏ qua lặng lẽ (giá trị vẫn còn trên thẻ qua title). */
export function DashCopyBtn({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = async () => {
    let done = false;
    try {
      await navigator.clipboard.writeText(text);
      done = true;
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        done = document.execCommand("copy");
        ta.remove();
      } catch { /* không chép được — ID đầy đủ vẫn xem được qua title */ }
    }
    if (done) {
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    }
  };
  if (label) {
    return (
      <button type="button" onClick={copy}
        className="btn ghost sm [&>svg]:h-4 [&>svg]:w-4">
        {copied ? I.check : I.copy}
        {copied ? "Đã sao chép" : label}
      </button>
    );
  }
  return (
    <button type="button" onClick={copy} title="Sao chép" aria-label="Sao chép"
      className="act-btn [&>svg]:h-3.5 [&>svg]:w-3.5" style={{ width: 26, height: 26, ...(copied ? { color: "#12805c", borderColor: "#bfe6d4" } : {}) }}>
      {copied ? I.check : I.copy}
    </button>
  );
}

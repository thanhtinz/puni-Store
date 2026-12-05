"use client";
import { Fragment, useEffect, useState } from "react";

type Parts = { d: number; h: number; m: number; s: number };

function partsLeft(targetIso: string): Parts | null {
  const ms = new Date(targetIso).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const total = Math.floor(ms / 1000);
  return { d: Math.floor(total / 86400), h: Math.floor((total % 86400) / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 };
}

/** Ô số đếm ngược tới 1 mốc ISO (kết thúc đợt đang chạy / bắt đầu đợt
 *  sắp tới) — kiểu Ô ĐEN + nhãn vàng GIỜ/PHÚT/GIÂY của mockup
 *  khotaikhoan (redesign 2026-12-04). Hết giờ thì tự tải lại trang
 *  1 lần để trạng thái (giá + nội dung) khớp phía server, không để
 *  khách nhìn giá sale đã hết hiệu lực. */
export function FlashCountdownBoxes({ targetIso, label }: { targetIso: string; label: string }) {
  const [parts, setParts] = useState<Parts | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    setParts(partsLeft(targetIso));
    const timer = setInterval(() => {
      const p = partsLeft(targetIso);
      setParts(p);
      if (!p) {
        clearInterval(timer);
        window.location.reload();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [targetIso]);
  const pad = (n: number) => String(n).padStart(2, "0");
  const boxes = parts ? (parts.d > 0 ? [parts.d, parts.h, parts.m, parts.s] : [parts.h, parts.m, parts.s]) : [0, 0, 0];
  const labels = parts && parts.d > 0 ? ["NGÀY", "GIỜ", "PHÚT", "GIÂY"] : ["GIỜ", "PHÚT", "GIÂY"];
  return (
    <div className="kk-count">
      <span className="lbl">{label}</span>
      <div className="row" role="timer" aria-label={label}>
        {boxes.map((v, i) => (
          <Fragment key={i}>
            {i > 0 && <span className="sep">:</span>}
            <span className="box"><b>{mounted && parts ? pad(v) : "--"}</b><small>{labels[i]}</small></span>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

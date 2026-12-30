"use client";

import { useRef, useState } from "react";
import type { Lang } from "./i18n";

// Lucian #061, adapted for a single real image. Native dialog handles Escape,
// tab containment and returning focus. The scroll region supports arrow keys.
export function ProductImage({ src, title, lang, collection = false }: {
  src: string; title: string; lang: Lang; collection?: boolean;
}) {
  const viewer = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(false);
  const label = lang === "ru" ? "Увеличить изображение" : lang === "en" ? "Enlarge image" : "Phóng to ảnh";
  const close = lang === "ru" ? "Закрыть" : lang === "en" ? "Close" : "Đóng";
  function toggleZoom() {
    setZoom(value => !value);
    viewport.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      const box = viewport.current;
      if (box) box.scrollTo((box.scrollWidth - box.clientWidth) / 2, (box.scrollHeight - box.clientHeight) / 2);
    });
  }
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={collection ? "dtimg collection-banner" : "dtimg"} src={src} alt={title} fetchPriority="high" />
      <button className="photo-open" type="button" aria-haspopup="dialog" aria-label={label}
        onClick={() => { setOpen(true); viewer.current?.showModal(); }}>
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M7 10h6M10 7v6"/>
        </svg>
      </button>
      <dialog className="photo-viewer" ref={viewer} aria-label={title} aria-modal={open || undefined}
        onClose={() => { setZoom(false); setOpen(false); }}>
        <div className="photo-toolbar">
          <b>{title}</b>
          <button type="button" aria-pressed={zoom} onClick={toggleZoom}>2×</button>
          <button type="button" aria-label={close} onClick={() => viewer.current?.close()}>×</button>
        </div>
        <div ref={viewport} className="photo-space" tabIndex={0} role="region" aria-label={title} data-zoom={zoom}>
          {open && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt={title} onDoubleClick={toggleZoom} />
          )}
        </div>
      </dialog>
    </>
  );
}

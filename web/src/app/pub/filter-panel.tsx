"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Lang } from "./i18n";

// Lucian #305. Keep one set of controlled fields, whether inline or modal.
export function FilterPanel({ lang, count, children }: {
  lang: Lang; count: number; children: ReactNode;
}) {
  const [compact, setCompact] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 680px)");
    const update = () => {
      if (!media.matches) dialog.current?.close();
      setCompact(media.matches);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  if (!compact) return <>{children}</>;
  const title = lang === "ru" ? "Фильтры и сортировка" : lang === "en" ? "Filter & sort" : "Lọc và sắp xếp";
  const close = lang === "ru" ? "Закрыть" : lang === "en" ? "Close" : "Đóng";
  const show = lang === "ru" ? "Показать" : lang === "en" ? "View results" : "Xem kết quả";
  return (
    <>
      <button type="button" className="filter-open" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round">
          <path d="M3 7h7m4 0h7M3 17h11m4 0h3"/><circle cx="12" cy="7" r="2"/><circle cx="16" cy="17" r="2"/>
        </svg>
        {title}<b key={count}>{count}</b>
      </button>
      <dialog className="filter-panel" ref={dialog} aria-label={title}>
        <div className="filter-title"><b>{title}</b>
          <button type="button" aria-label={close} onClick={() => dialog.current?.close()}>×</button>
        </div>
        {children}
        <button className="filter-results" type="button" disabled={!count} onClick={() => dialog.current?.close()}>
          {show} <b key={count}>{count}</b>
        </button>
      </dialog>
    </>
  );
}

// #292, #317. Animate the positions of existing keyed tiles, never re-order
// the DOM for presentation or delay a filter. No off-screen animation loop.
export function useCatalogMotion(products: readonly unknown[], boosts: readonly unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(new Map<HTMLElement, [number, number]>());
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel || !panel.closest(".pub10") || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      previous.current.clear();
      return;
    }
    const old = previous.current;
    const next = new Map<HTMLElement, [number, number]>();
    const cards = panel.querySelectorAll<HTMLElement>(":scope > .pap-card");
    for (const card of Array.from(cards).slice(0, 36)) {
      next.set(card, [card.offsetLeft, card.offsetTop]);
    }
    const offset = panel.getBoundingClientRect().top;
    next.forEach(([x, y], card) => {
      if (offset + y < -420 || offset + y > window.innerHeight || !old.size || !card.animate) return;
      const last = old.get(card);
      if (last && last[0] === x && last[1] === y) return;
      const first = last ? { transform: `translate(${last[0]-x}px,${last[1]-y}px) scale(${last[1] > y ? 1.015 : .985})` }
        : { opacity: .55, transform: "scale(.965)" };
      card.animate([first, { opacity: 1, transform: "none" }], {duration: 220, easing:"cubic-bezier(.24,.79,.32,1)"});
    });
    previous.current = next;
  }, [products, boosts]);
  return ref;
}

"use client";

import { useEffect, useRef } from "react";

/** For the mounted slide-overs shared by the three web surfaces. */
export function usePanelFocus<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  const dismiss = useRef(close);
  useEffect(() => { dismiss.current = close; }, [close]);
  useEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;
    const trigger = document.activeElement;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const controls = () => Array.from(panel.querySelectorAll<HTMLElement>(
      "a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex='0']",
    )).filter((el) => el.getClientRects().length && !el.closest("[hidden],[aria-hidden='true']"));
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss.current();
      } else if (event.key === "Tab") {
        const targets = controls();
        const start = targets[0] ?? panel;
        const end = targets[targets.length - 1] ?? panel;
        const active = document.activeElement;
        if (active === panel || !panel.contains(active) || active === (event.shiftKey ? start : end)) {
          event.preventDefault();
          (event.shiftKey ? end : start).focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    panel.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open]);
  return ref;
}

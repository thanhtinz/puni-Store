"use client";
import { useState } from "react";
import { useLang } from "@/components/lang";

/* Nút dịch tự động VI → EN (lệnh Tín 2026-11-14): bấm là đọc nội dung
   tiếng Việt HIỆN TẠI trong cùng form, gọi /api/admin/translate rồi điền
   bản dịch vào các ô tiếng Anh tương ứng. Ô soạn thảo giàu (RichTextEditor)
   được điền cả khung soạn lẫn ô ẩn đi kèm của nó. Chỉ điền, KHÔNG tự lưu —
   admin kiểm tra lại rồi bấm Lưu như thường. */
export function TranslateButton({ pairs }: { pairs: { from: string; to: string }[] }) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");

  const setField = (form: HTMLFormElement, name: string, value: string) => {
    const el = form.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLTextAreaElement | null;
    if (!el) return;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc?.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    // RichTextEditor: ô ẩn và khung contentEditable nằm chung một hộp cha.
    const box = el.parentElement?.querySelector('[contenteditable="true"]') as HTMLElement | null;
    if (box) box.innerHTML = value;
  };

  const run = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const form = e.currentTarget.closest("form");
    if (!form || busy) return;
    const jobs: { to: string; text: string }[] = [];
    for (const pr of pairs) {
      const src = form.querySelector(`[name="${pr.from}"]`) as HTMLInputElement | HTMLTextAreaElement | null;
      const text = src?.value ? src.value : "";
      if (text.trim()) jobs.push({ to: pr.to, text });
    }
    if (!jobs.length) {
      setErr(t("Chưa có nội dung tiếng Việt để dịch."));
      setNote("");
      return;
    }
    setBusy(true);
    setErr("");
    setNote("");
    try {
      const r = await fetch("/api/admin/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texts: jobs.map((j) => j.text) }),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok || !data?.ok || !Array.isArray(data.translations)) throw new Error("translate failed");
      jobs.forEach((j, i) => setField(form, j.to, String(data.translations[i] ?? "")));
      setNote(t("Đã điền bản dịch — kiểm tra lại rồi bấm Lưu."));
    } catch {
      setErr(t("Không dịch được, thử lại sau."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={run} disabled={busy} className="btn-ghost btn-sm !px-4 disabled:opacity-50">
        {busy ? t("Đang dịch…") : t("Dịch tự động sang tiếng Anh")}
      </button>
      {note && <span className="text-xs font-semibold text-emerald-600">{note}</span>}
      {err && <span className="text-xs font-semibold text-rose-600">{err}</span>}
    </div>
  );
}

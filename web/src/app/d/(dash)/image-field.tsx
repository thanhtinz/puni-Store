"use client";

import { useRef, useState } from "react";
import { btnGhost, inputCls, labelCls } from "./ui";

/**
 * Ô nhập ẢNH cho các form dash (server-action form): tải ảnh lên
 * qua /api/dash/upload rồi URL tự điền vào ô (name giữ nguyên để
 * form lưu như cũ) — Tín lệnh 2026-12-01 23:03: mọi trường ảnh
 * chuyển sang TẢI LÊN thay vì bắt dán link. Ô chữ vẫn còn để
 * dùng URL /media có sẵn khi cần, nhưng đường chính là tải lên.
 */
export default function DashImageField({
  id,
  name,
  label,
  defaultValue,
  placeholder,
}: {
  id: string;
  name: string;
  label: string;
  defaultValue: string;
  placeholder?: string;
}) {
  const [url, setUrl] = useState(defaultValue);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    setBusy(true);
    setNote(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch("/api/dash/upload", { method: "POST", body: fd });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      setUrl(String(data.url));
      setNote("Đã tải ảnh lên — bấm Lưu để áp dụng.");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Tải ảnh thất bại.");
    }
    setBusy(false);
  };

  return (
    <div>
      <label className={labelCls} htmlFor={id}>{label}</label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={id}
          name={name}
          className={`${inputCls} min-w-52 flex-1`}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={placeholder || "/media/<id> sau khi tải lên"}
          autoComplete="off"
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
            e.target.value = "";
          }}
        />
        <button type="button" className={btnGhost} disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? "Đang tải…" : "Tải ảnh lên"}
        </button>
      </div>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="mt-2 max-h-28 rounded-lg border border-slate-200 object-contain" />
      ) : null}
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

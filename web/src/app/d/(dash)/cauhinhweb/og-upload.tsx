"use client";

import { useRef, useState } from "react";
import { btnGhost, inputCls, labelCls } from "../ui";

/**
 * Ô nhập ẢNH OG của trang Cấu hình website & SEO: nhập URL trực
 * tiếp HOẶC tải ảnh lên (POST /api/dash/upload — cổng dash) rồi
 * URL trả về tự điền vào ô. Giá trị cuối cùng đi theo form lưu
 * cấu hình như mọi trường khác (name="og_image_url").
 */
export default function OgImageField({ defaultValue }: { defaultValue: string }) {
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
      setNote("Đã tải ảnh lên — bấm Lưu cấu hình để áp dụng.");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Tải ảnh thất bại.");
    }
    setBusy(false);
  };

  return (
    <div>
      <label className={labelCls} htmlFor="og_image_url">Ảnh OG (hiện khi chia sẻ link) — tải ảnh lên</label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id="og_image_url"
          name="og_image_url"
          className={`${inputCls} min-w-52 flex-1`}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://… hoặc /media/<id> sau khi tải lên"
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
        <img src={url} alt="" className="mt-2 max-h-32 rounded-lg border border-slate-200 object-contain" />
      ) : null}
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

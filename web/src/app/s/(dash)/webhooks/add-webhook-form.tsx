"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { inputCls, labelCls, btnPrimary } from "../ui";

/** Form thêm webhook: POST /api/studio/webhooks (server xác thực với
 *  Discord + lưu mã hoá). URL chỉ đi một chiều lên server — sau khi
 *  lưu, frontend không bao giờ nhận lại URL đầy đủ. */
export default function AddWebhookForm({ folders }: { folders: { id: number; name: string }[] }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [folderId, setFolderId] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(""); setOk("");
    try {
      const res = await fetch("/api/studio/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, name, note, folderId: folderId ? Number(folderId) : null }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setErr(data?.error || "Không thêm được webhook.");
      } else {
        setOk(`Đã thêm webhook "${data.webhook.name}" — URL đã được mã hoá khi lưu.`);
        setUrl(""); setName(""); setNote(""); setFolderId("");
        router.refresh();
      }
    } catch {
      setErr("Lỗi mạng khi thêm webhook.");
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label className={labelCls}>URL webhook Discord</label>
        <input className={inputCls} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://discord.com/api/webhooks/…" autoComplete="off" spellCheck={false} required />
        <p className="mt-1 text-xs text-slate-400">Server sẽ kiểm tra webhook với Discord trước khi lưu. URL được mã hoá và không hiển thị lại sau khi lưu — hãy coi URL này như mật khẩu.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Tên hiển thị (tuỳ chọn)</label>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Để trống = tên webhook phía Discord" maxLength={120} />
        </div>
        <div>
          <label className={labelCls}>Thư mục</label>
          <select className={inputCls} value={folderId} onChange={(e) => setFolderId(e.target.value)}>
            <option value="">— Không phân nhóm —</option>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label className={labelCls}>Ghi chú</label>
        <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: kênh thông báo chung" maxLength={500} />
      </div>
      {err && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{err}</div>}
      {ok && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">{ok}</div>}
      <button type="submit" className={btnPrimary} disabled={busy}>{busy ? "Đang kiểm tra với Discord…" : "Thêm webhook"}</button>
    </form>
  );
}

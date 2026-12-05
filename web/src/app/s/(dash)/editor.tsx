"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { validateStudioPayload, messageCharCounts, STUDIO_MAX_MESSAGES } from "@/lib/studio";
import { StudioPreview } from "./preview";
import { inputCls, labelCls, btnPrimary, btnGhost } from "./ui";

/**
 * Studio Editor: soạn nhiều message trong 1 thiết kế. State GIỮ NGUYÊN
 * object payload thô của Discord — editor chỉ sửa các trường nó biết,
 * trường lạ (poll, flags, thread_name...) sống sót qua mọi round-trip.
 * Có Undo/Redo, autosave (server khi đã có thiết kế + localStorage cho
 * bản nháp), chuyển Visual ↔ JSON hai chiều, gửi qua backend.
 */

export interface WebhookOption {
  id: number; name: string; channelName: string | null; channelId: string; avatar: string | null; status: string;
}

interface Doc { title: string; messages: any[] }

const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
const newMessage = (): any => ({ content: "", embeds: [], components: [], allowed_mentions: { parse: [] } });
const newEmbed = (): any => ({ title: "", description: "", color: 0x3866cc, fields: [] });
const newButton = (): any => ({ type: 2, style: 5, label: "Mở liên kết", url: "https://" });
const newSelect = (): any => ({ type: 3, custom_id: "chon-mot-muc", placeholder: "", options: [{ label: "Lựa chọn 1", value: "lua-chon-1" }] });

function parseEmojiInput(raw: string): any | undefined {
  const v = raw.trim();
  if (!v) return undefined;
  const m = /^<a?:([A-Za-z0-9_]+):(\d{17,20})>$/.exec(v);
  if (m) return { name: m[1], id: m[2] };
  if (/^\d{17,20}$/.test(v)) return { id: v, name: "emoji" };
  return { name: v };
}
function emojiToInput(e: any): string {
  if (!e) return "";
  if (e.id) return `<:${e.name || "emoji"}:${e.id}>`;
  return e.name || "";
}
function colorToHex(c: any): string {
  return typeof c === "number" ? `#${c.toString(16).padStart(6, "0")}` : "#3866cc";
}

const smallBtn = "inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40";
const sectionTitle = "text-[13px] font-extrabold uppercase tracking-wide text-slate-400";

export default function StudioEditor({ initialDesignId, initialTitle, initialPayload, webhooks }: {
  initialDesignId: number | null;
  initialTitle: string;
  initialPayload: any;
  webhooks: WebhookOption[];
}) {
  const router = useRouter();
  const [designId, setDesignId] = useState<number | null>(initialDesignId);
  const [doc, setDoc] = useState<Doc>(() => ({
    title: initialTitle || "",
    messages: Array.isArray(initialPayload?.messages) && initialPayload.messages.length ? clone(initialPayload.messages) : [newMessage()],
  }));
  const [sel, setSel] = useState(0);
  const [mode, setMode] = useState<"visual" | "json">("visual");
  const [jsonText, setJsonText] = useState("");
  const [jsonErr, setJsonErr] = useState("");
  const [previewMobile, setPreviewMobile] = useState(false);
  const [mobileTab, setMobileTab] = useState<"edit" | "preview">("edit");
  const [saveState, setSaveState] = useState<"idle" | "dirty" | "saving" | "saved">("idle");
  const [saveErr, setSaveErr] = useState("");
  const [sendWebhookId, setSendWebhookId] = useState<number | "">(webhooks.find((w) => w.status === "ACTIVE")?.id ?? webhooks[0]?.id ?? "");
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [restored, setRestored] = useState(false);

  const undoRef = useRef<string[]>([]);
  const redoRef = useRef<string[]>([]);
  const lastHistRef = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const [histTick, setHistTick] = useState(0);

  const commit = (next: Doc, coalesceKey?: string) => {
    const now = Date.now();
    const last = lastHistRef.current;
    if (!(coalesceKey && last.key === coalesceKey && now - last.at < 1500)) {
      undoRef.current.push(JSON.stringify(doc));
      if (undoRef.current.length > 100) undoRef.current.shift();
      redoRef.current = [];
    }
    lastHistRef.current = { key: coalesceKey || "", at: now };
    setDoc(next);
    setSaveState("dirty");
    setHistTick((t) => t + 1);
  };
  const undo = () => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    redoRef.current.push(JSON.stringify(doc));
    setDoc(JSON.parse(prev));
    setSaveState("dirty");
    setHistTick((t) => t + 1);
  };
  const redo = () => {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push(JSON.stringify(doc));
    setDoc(JSON.parse(next));
    setSaveState("dirty");
    setHistTick((t) => t + 1);
  };
  void histTick;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Khôi phục bản nháp localStorage cho thiết kế mới (chưa lưu server).
  useEffect(() => {
    if (initialDesignId) return;
    try {
      const raw = localStorage.getItem("studio-draft-v1");
      if (raw) {
        const d = JSON.parse(raw);
        if (d && Array.isArray(d.messages) && d.messages.length) {
          setDoc({ title: String(d.title || ""), messages: d.messages });
          setRestored(true);
        }
      }
    } catch { /* nháp hỏng → bỏ qua */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave: localStorage luôn luôn; server khi đã có designId.
  useEffect(() => {
    if (saveState !== "dirty") return;
    const t1 = setTimeout(() => {
      try { localStorage.setItem("studio-draft-v1", JSON.stringify({ title: doc.title, messages: doc.messages })); } catch { /* đầy storage → bỏ qua */ }
    }, 400);
    if (!designId) return () => clearTimeout(t1);
    const t2 = setTimeout(() => { void save(true); }, 2600);
    return () => { clearTimeout(t1); clearTimeout(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, saveState, designId]);

  const payload = useMemo(() => ({ messages: doc.messages }), [doc.messages]);
  const validation = useMemo(() => validateStudioPayload(payload), [payload]);
  const selectedHook = webhooks.find((w) => w.id === sendWebhookId);

  async function save(autosave = false): Promise<number | null> {
    if (!validation.ok) { setSaveErr("Payload chưa hợp lệ — sửa các lỗi bên dưới trước khi lưu."); return null; }
    setSaveState("saving"); setSaveErr("");
    try {
      const res = designId
        ? await fetch(`/api/studio/designs/${designId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: doc.title, payload }) })
        : await fetch("/api/studio/designs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: doc.title, payload }) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setSaveState("dirty");
        setSaveErr(data?.errors ? data.errors.map((e: any) => `${e.path}: ${e.message}`).join(" · ") : data?.error || "Không lưu được.");
        return null;
      }
      const id = data.design.id as number;
      if (!designId) {
        setDesignId(id);
        router.replace(`/?design=${id}`);
      }
      setSaveState("saved");
      if (!autosave) setTimeout(() => setSaveState((s) => (s === "saved" ? "idle" : s)), 2000);
      return id;
    } catch {
      setSaveState("dirty"); setSaveErr("Lỗi mạng khi lưu.");
      return null;
    }
  }

  async function doSend() {
    if (!sendWebhookId || !validation.ok) return;
    setSending(true); setSendResult(null);
    try {
      const res = await fetch("/api/studio/send", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webhookId: sendWebhookId, payload, designId }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) setSendResult({ ok: true, text: `Đã gửi ${doc.messages.length} message tới webhook "${selectedHook?.name}".` });
      else setSendResult({ ok: false, text: data?.error || "Gửi thất bại." });
    } catch {
      setSendResult({ ok: false, text: "Lỗi mạng khi gửi." });
    } finally { setSending(false); setConfirming(false); }
  }

  function enterJson() {
    setJsonText(JSON.stringify(payload, null, 2));
    setJsonErr("");
    setMode("json");
  }
  function applyJson(): boolean {
    try {
      const parsed = JSON.parse(jsonText);
      if (!parsed || !Array.isArray(parsed.messages)) { setJsonErr('JSON phải là object có mảng "messages".'); return false; }
      commit({ title: doc.title, messages: parsed.messages });
      setJsonErr("");
      return true;
    } catch (e: any) {
      const m = String(e?.message || e);
      const pos = /position (\d+)/.exec(m);
      let extra = "";
      if (pos) {
        const upto = jsonText.slice(0, Number(pos[1]));
        const line = upto.split("\n").length;
        const col = Number(pos[1]) - upto.lastIndexOf("\n");
        extra = ` (khoảng dòng ${line}, cột ${col})`;
      }
      setJsonErr(`JSON không hợp lệ: ${m}${extra}`);
      return false;
    }
  }
  function importFile(file: File) {
    file.text().then((text) => {
      setJsonText(text);
      setMode("json");
      setJsonErr("");
    }).catch(() => setJsonErr("Không đọc được file."));
  }
  function exportPayload() {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(doc.title || "message-studio").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "message-studio"}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const editMessage = (idx: number, fn: (m: any) => void, key?: string) => {
    const messages = clone(doc.messages);
    fn(messages[idx]);
    commit({ title: doc.title, messages }, key);
  };

  const msg = doc.messages[Math.min(sel, doc.messages.length - 1)] || newMessage();
  const counts = messageCharCounts(msg);

  return (
    <div>
      {/* Thanh công cụ */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          value={doc.title}
          onChange={(e) => commit({ title: e.target.value, messages: doc.messages }, "title")}
          placeholder="Tên thiết kế…"
          className="min-w-[200px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-[15px] font-bold text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          maxLength={200}
        />
        <button type="button" className={btnGhost} onClick={undo} disabled={!undoRef.current.length} title="Hoàn tác (Ctrl+Z ngoài ô nhập)">↩ Undo</button>
        <button type="button" className={btnGhost} onClick={redo} disabled={!redoRef.current.length} title="Làm lại (Ctrl+Shift+Z)">↪ Redo</button>
        <button type="button" className={btnGhost} onClick={() => (mode === "json" ? setMode("visual") : enterJson())}>
          {mode === "json" ? "Về giao diện trực quan" : "Chế độ JSON"}
        </button>
        <label className={`${btnGhost} cursor-pointer`}>
          Nhập JSON
          <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ""; }} />
        </label>
        <button type="button" className={btnGhost} onClick={exportPayload}>Xuất payload</button>
        <button type="button" className={btnPrimary} onClick={() => void save()} disabled={saveState === "saving"}>
          {saveState === "saving" ? "Đang lưu…" : designId ? "Lưu thiết kế" : "Lưu thành thiết kế"}
        </button>
        <span className="text-xs font-semibold text-slate-400" role="status">
          {saveState === "saved" ? "Đã lưu ✓" : saveState === "dirty" ? (designId ? "Chưa lưu — sẽ tự lưu…" : "Chưa lưu") : restored ? "Đã khôi phục bản nháp tự lưu" : ""}
        </span>
      </div>
      {saveErr && <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{saveErr}</div>}

      {/* Hàng gửi */}
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <span className="text-sm font-bold text-slate-700">Gửi tới webhook:</span>
        <select value={sendWebhookId} onChange={(e) => setSendWebhookId(Number(e.target.value))} className="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 sm:flex-none sm:min-w-[280px]">
          {webhooks.length === 0 && <option value="">— Chưa có webhook nào —</option>}
          {webhooks.map((w) => (
            <option key={w.id} value={w.id}>{w.name} · {w.channelName || `#${w.channelId}`}{w.status !== "ACTIVE" ? " (không hợp lệ)" : ""}</option>
          ))}
        </select>
        {!confirming ? (
          <button type="button" className={btnPrimary} disabled={!sendWebhookId || !validation.ok || sending} onClick={() => setConfirming(true)} title={!validation.ok ? "Sửa lỗi payload trước khi gửi" : ""}>
            Gửi message
          </button>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-slate-600">Gửi {doc.messages.length} message tới “{selectedHook?.name}” ({selectedHook?.channelName || `#${selectedHook?.channelId}`})?</span>
            <button type="button" className={btnPrimary} onClick={() => void doSend()} disabled={sending}>{sending ? "Đang gửi…" : "Gửi ngay"}</button>
            <button type="button" className={btnGhost} onClick={() => setConfirming(false)} disabled={sending}>Huỷ</button>
          </span>
        )}
        {webhooks.length === 0 && <a href="/webhooks" className="text-sm font-bold text-brand-600 hover:underline">Thêm webhook trước →</a>}
        {sendResult && (
          <span className={`w-full rounded-xl border px-3 py-2 text-sm font-semibold ${sendResult.ok ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>{sendResult.text}</span>
        )}
      </div>

      {/* Tab mobile */}
      <div className="mb-3 flex gap-2 lg:hidden">
        <button type="button" className={mobileTab === "edit" ? btnPrimary : btnGhost} onClick={() => setMobileTab("edit")}>Soạn</button>
        <button type="button" className={mobileTab === "preview" ? btnPrimary : btnGhost} onClick={() => setMobileTab("preview")}>Xem trước</button>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_430px]">
        <div className={mobileTab === "preview" ? "hidden lg:block" : ""}>
          {mode === "json" ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-extrabold text-slate-900">JSON payload</h2>
                <span className="text-xs text-slate-400">Trường UI không hỗ trợ được giữ nguyên khi bạn không sửa chúng.</span>
                <span className="ml-auto flex gap-2">
                  <button type="button" className={smallBtn} onClick={() => { try { setJsonText(JSON.stringify(JSON.parse(jsonText), null, 2)); setJsonErr(""); } catch { setJsonErr("JSON chưa hợp lệ để format."); } }}>Format</button>
                  <button type="button" className={smallBtn} onClick={() => { if (applyJson()) setMode("visual"); }}>Áp dụng &amp; về trực quan</button>
                  <button type="button" className={smallBtn} onClick={() => void applyJson()}>Áp dụng</button>
                </span>
              </div>
              <textarea
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                className="min-h-[480px] w-full rounded-xl border border-slate-300 bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100 outline-none focus:border-blue-500"
                spellCheck={false}
              />
              {jsonErr && <div className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{jsonErr}</div>}
            </div>
          ) : (
            <VisualEditor
              doc={doc} sel={Math.min(sel, doc.messages.length - 1)} setSel={setSel}
              commit={commit} editMessage={editMessage} msg={msg} counts={counts}
            />
          )}

          {/* Lỗi validate trực tiếp */}
          <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h3 className={sectionTitle}>Kiểm tra payload</h3>
            {validation.ok ? (
              <p className="mt-1 text-sm font-semibold text-emerald-600">Hợp lệ — sẵn sàng gửi (tổng {doc.messages.length} message).</p>
            ) : (
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-sm font-medium text-red-600">
                {validation.errors.slice(0, 12).map((e, i) => <li key={i}><span className="font-mono text-xs">{e.path}</span> — {e.message}</li>)}
                {validation.errors.length > 12 && <li>… và {validation.errors.length - 12} lỗi nữa.</li>}
              </ul>
            )}
          </div>
        </div>

        <div className={`${mobileTab === "edit" ? "hidden lg:block" : ""} lg:sticky lg:top-[72px]`}>
          <div className="mb-2 flex items-center gap-2">
            <h3 className={sectionTitle}>Xem trước</h3>
            <span className="ml-auto flex gap-1">
              <button type="button" className={smallBtn} onClick={() => setPreviewMobile(false)} disabled={!previewMobile}>Desktop</button>
              <button type="button" className={smallBtn} onClick={() => setPreviewMobile(true)} disabled={previewMobile}>Mobile</button>
            </span>
          </div>
          <StudioPreview messages={doc.messages} hookName={selectedHook?.name || "Webhook"} hookAvatar={selectedHook?.avatar} mobile={previewMobile} />
          <p className="mt-2 text-xs text-slate-400">Xem trước là mô phỏng theo phong cách Discord — tên/avatar lấy theo webhook đang chọn gửi (hoặc giá trị ghi đè trong từng message).</p>
        </div>
      </div>
    </div>
  );
}

const tinyLabel = "mb-0.5 block text-xs font-semibold text-slate-500";
const tinyInput = "w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[13px] text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

function VisualEditor({ doc, sel, setSel, commit, editMessage, msg, counts }: {
  doc: Doc;
  sel: number;
  setSel: (n: number) => void;
  commit: (next: Doc, key?: string) => void;
  editMessage: (idx: number, fn: (m: any) => void, key?: string) => void;
  msg: any;
  counts: { content: number; embeds: number; embedsTotal: number };
}) {
  const messages = doc.messages;
  const moveMsg = (dir: number) => {
    const j = sel + dir;
    if (j < 0 || j >= messages.length) return;
    const ms = clone(messages);
    const [it] = ms.splice(sel, 1);
    ms.splice(j, 0, it);
    commit({ title: doc.title, messages: ms });
    setSel(j);
  };
  const am = (msg.allowed_mentions && typeof msg.allowed_mentions === "object") ? msg.allowed_mentions : { parse: [] };
  const parse: string[] = Array.isArray(am.parse) ? am.parse : [];
  const toggleParse = (v: string) => {
    editMessage(sel, (m) => {
      const cur = (m.allowed_mentions && typeof m.allowed_mentions === "object") ? m.allowed_mentions : { parse: [] };
      const p: string[] = Array.isArray(cur.parse) ? [...cur.parse] : [];
      const i = p.indexOf(v);
      if (i >= 0) p.splice(i, 1); else p.push(v);
      m.allowed_mentions = { ...cur, parse: p };
    });
  };
  const setAmList = (kind: "users" | "roles", raw: string) => {
    editMessage(sel, (m) => {
      const cur = (m.allowed_mentions && typeof m.allowed_mentions === "object") ? m.allowed_mentions : { parse: [] };
      const ids = raw.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
      const next = { ...cur };
      if (ids.length) next[kind] = ids; else delete next[kind];
      m.allowed_mentions = next;
    }, `am-${kind}`);
  };

  return (
    <div className="space-y-4">
      {/* Chọn message */}
      <div className="flex flex-wrap items-center gap-1.5">
        {messages.map((_, i) => (
          <button key={i} type="button" onClick={() => setSel(i)}
            className={`rounded-full px-3 py-1.5 text-[13px] font-bold ${i === sel ? "bg-[rgb(56,102,204)] text-white" : "border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"}`}>
            Message {i + 1}
          </button>
        ))}
        <button type="button" className={smallBtn} disabled={messages.length >= STUDIO_MAX_MESSAGES}
          onClick={() => { commit({ title: doc.title, messages: [...messages, newMessage()] }); setSel(messages.length); }}>
          + Thêm message
        </button>
        <span className="ml-auto flex gap-1">
          <button type="button" className={smallBtn} onClick={() => moveMsg(-1)} disabled={sel === 0}>↑</button>
          <button type="button" className={smallBtn} onClick={() => moveMsg(1)} disabled={sel === messages.length - 1}>↓</button>
          <button type="button" className={smallBtn} onClick={() => { const ms = clone(messages); ms.splice(sel + 1, 0, clone(messages[sel])); commit({ title: doc.title, messages: ms }); setSel(sel + 1); }}>Nhân bản</button>
          <button type="button" className={smallBtn} disabled={messages.length <= 1} onClick={() => { const ms = clone(messages); ms.splice(sel, 1); commit({ title: doc.title, messages: ms }); setSel(Math.max(0, sel - 1)); }}>Xoá</button>
        </span>
      </div>

      {/* Nội dung */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-1 flex items-baseline justify-between">
          <label className={labelCls}>Nội dung message</label>
          <span className={`text-xs font-bold tabular-nums ${counts.content > 2000 ? "text-red-600" : "text-slate-400"}`}>{counts.content}/2000</span>
        </div>
        <textarea
          value={typeof msg.content === "string" ? msg.content : ""}
          onChange={(e) => editMessage(sel, (m) => { m.content = e.target.value; }, "content")}
          className={`${inputCls} min-h-[110px]`}
          placeholder="Nội dung văn bản — hỗ trợ markdown Discord (**đậm**, *nghiêng*, `code`, > trích dẫn, [liên kết](https://…))"
        />
        <details className="mt-3">
          <summary className="cursor-pointer text-[13px] font-bold text-slate-500">Ghi đè tên &amp; avatar webhook cho message này</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div>
              <label className={tinyLabel}>Tên hiển thị (username)</label>
              <input className={tinyInput} value={msg.username || ""} maxLength={90}
                onChange={(e) => editMessage(sel, (m) => { if (e.target.value) m.username = e.target.value; else delete m.username; }, "username")} placeholder="Để trống = tên của webhook" />
            </div>
            <div>
              <label className={tinyLabel}>Avatar URL</label>
              <input className={tinyInput} value={msg.avatar_url || ""}
                onChange={(e) => editMessage(sel, (m) => { if (e.target.value) m.avatar_url = e.target.value; else delete m.avatar_url; }, "avatar")} placeholder="https://…" />
            </div>
          </div>
        </details>
        <div className="mt-3 border-t border-slate-100 pt-3">
          <div className={sectionTitle}>Allowed mentions — được ping ai</div>
          <div className="mt-1.5 flex flex-wrap gap-3 text-sm text-slate-600">
            {([["everyone", "@everyone / @here"], ["users", "Mọi user được nhắc tên"], ["roles", "Mọi role được nhắc tên"]] as const).map(([v, label]) => (
              <label key={v} className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={parse.includes(v)} onChange={() => toggleParse(v)} className="h-4 w-4 rounded border-slate-300" />
                {label}
              </label>
            ))}
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div>
              <label className={tinyLabel}>Chỉ ping các user ID này (cách nhau dấu phẩy)</label>
              <input className={tinyInput} defaultValue={Array.isArray(am.users) ? am.users.join(", ") : ""} onBlur={(e) => setAmList("users", e.target.value)} placeholder="VD: 847746890808164383" />
            </div>
            <div>
              <label className={tinyLabel}>Chỉ ping các role ID này (cách nhau dấu phẩy)</label>
              <input className={tinyInput} defaultValue={Array.isArray(am.roles) ? am.roles.join(", ") : ""} onBlur={(e) => setAmList("roles", e.target.value)} placeholder="VD: 1505406211636592780" />
            </div>
          </div>
          <p className="mt-1 text-xs text-slate-400">Mặc định an toàn: không chọn gì = không ping ai (kể cả khi nội dung có @everyone).</p>
        </div>
      </div>

      {/* Embeds */}
      <EmbedsEditor sel={sel} msg={msg} editMessage={editMessage} embedsTotal={counts.embedsTotal} />

      {/* Components */}
      <ComponentsEditor sel={sel} msg={msg} editMessage={editMessage} />
    </div>
  );
}

function EmbedsEditor({ sel, msg, editMessage, embedsTotal }: {
  sel: number;
  msg: any;
  editMessage: (idx: number, fn: (m: any) => void, key?: string) => void;
  embedsTotal: number;
}) {
  const embeds: any[] = Array.isArray(msg.embeds) ? msg.embeds : [];
  const editEmbed = (ei: number, fn: (e: any) => void, key?: string) =>
    editMessage(sel, (m) => { if (!Array.isArray(m.embeds)) m.embeds = []; fn(m.embeds[ei]); }, key);
  const moveEmbed = (ei: number, dir: number) => {
    editMessage(sel, (m) => {
      const arr = [...m.embeds];
      const j = ei + dir;
      if (j < 0 || j >= arr.length) return;
      const [it] = arr.splice(ei, 1);
      arr.splice(j, 0, it);
      m.embeds = arr;
    });
  };
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center gap-2">
        <h3 className={sectionTitle}>Embeds</h3>
        <span className={`text-xs font-bold tabular-nums ${embedsTotal > 6000 ? "text-red-600" : "text-slate-400"}`}>tổng {embedsTotal}/6000 ký tự</span>
        <button type="button" className={`${smallBtn} ml-auto`} disabled={embeds.length >= 10}
          onClick={() => editMessage(sel, (m) => { if (!Array.isArray(m.embeds)) m.embeds = []; m.embeds.push(newEmbed()); })}>
          + Thêm embed
        </button>
      </div>
      <div className="space-y-3">
        {embeds.length === 0 && <p className="text-sm text-slate-400">Message này chưa có embed nào.</p>}
        {embeds.map((e, ei) => (
          <div key={ei} className="rounded-xl border border-slate-200 p-3" style={{ boxShadow: `inset 4px 0 0 ${colorToHex(e.color)}` }}>
            <div className="mb-2 flex items-center gap-1.5">
              <span className="text-[13px] font-extrabold text-slate-700">Embed {ei + 1}</span>
              <span className="ml-auto flex gap-1">
                <button type="button" className={smallBtn} onClick={() => moveEmbed(ei, -1)} disabled={ei === 0}>↑</button>
                <button type="button" className={smallBtn} onClick={() => moveEmbed(ei, 1)} disabled={ei === embeds.length - 1}>↓</button>
                <button type="button" className={smallBtn} onClick={() => editMessage(sel, (m) => { m.embeds.splice(ei, 1); })}>Xoá embed</button>
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className={tinyLabel}>Tiêu đề (title)</label>
                <input className={tinyInput} value={e.title || ""} maxLength={300} onChange={(ev) => editEmbed(ei, (x) => { x.title = ev.target.value; }, `e${ei}-title`)} />
              </div>
              <div>
                <label className={tinyLabel}>URL của tiêu đề</label>
                <input className={tinyInput} value={e.url || ""} onChange={(ev) => editEmbed(ei, (x) => { if (ev.target.value) x.url = ev.target.value; else delete x.url; }, `e${ei}-url`)} placeholder="https://…" />
              </div>
            </div>
            <div className="mt-2">
              <label className={tinyLabel}>Mô tả (description) — hỗ trợ markdown</label>
              <textarea className={`${tinyInput} min-h-[70px]`} value={e.description || ""} onChange={(ev) => editEmbed(ei, (x) => { x.description = ev.target.value; }, `e${ei}-desc`)} />
            </div>
            <div className="mt-2 flex flex-wrap items-end gap-3">
              <div>
                <label className={tinyLabel}>Màu (color)</label>
                <span className="flex items-center gap-2">
                  <input type="color" value={colorToHex(e.color)} className="h-9 w-12 cursor-pointer rounded-lg border border-slate-300 bg-white p-0.5"
                    onChange={(ev) => editEmbed(ei, (x) => { x.color = parseInt(ev.target.value.slice(1), 16); })} />
                  <input className={`${tinyInput} w-24 font-mono`} value={colorToHex(e.color)} onChange={(ev) => {
                    const v = ev.target.value.trim();
                    if (/^#[0-9a-fA-F]{6}$/.test(v)) editEmbed(ei, (x) => { x.color = parseInt(v.slice(1), 16); });
                  }} />
                </span>
              </div>
              <label className="inline-flex items-center gap-1.5 pb-1 text-sm text-slate-600">
                <input type="checkbox" checked={!!e.timestamp} className="h-4 w-4 rounded border-slate-300"
                  onChange={(ev) => editEmbed(ei, (x) => { if (ev.target.checked) x.timestamp = new Date().toISOString(); else delete x.timestamp; })} />
                Hiện timestamp
              </label>
              {e.timestamp && (
                <input type="datetime-local" className={`${tinyInput} w-auto`} value={String(e.timestamp).slice(0, 16)}
                  onChange={(ev) => editEmbed(ei, (x) => { x.timestamp = ev.target.value ? new Date(ev.target.value).toISOString() : x.timestamp; })} />
              )}
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <div>
                <label className={tinyLabel}>Author — tên</label>
                <input className={tinyInput} value={e.author?.name || ""} onChange={(ev) => editEmbed(ei, (x) => { x.author = { ...(x.author || {}), name: ev.target.value }; if (!ev.target.value && !x.author.url && !x.author.icon_url) delete x.author; }, `e${ei}-an`)} />
              </div>
              <div>
                <label className={tinyLabel}>Author — URL</label>
                <input className={tinyInput} value={e.author?.url || ""} onChange={(ev) => editEmbed(ei, (x) => { x.author = { ...(x.author || {}), url: ev.target.value }; }, `e${ei}-au`)} placeholder="https://…" />
              </div>
              <div>
                <label className={tinyLabel}>Author — icon URL</label>
                <input className={tinyInput} value={e.author?.icon_url || ""} onChange={(ev) => editEmbed(ei, (x) => { x.author = { ...(x.author || {}), icon_url: ev.target.value }; }, `e${ei}-ai`)} placeholder="https://…" />
              </div>
              <div>
                <label className={tinyLabel}>Ảnh lớn (image URL)</label>
                <input className={tinyInput} value={e.image?.url || ""} onChange={(ev) => editEmbed(ei, (x) => { if (ev.target.value) x.image = { url: ev.target.value }; else delete x.image; }, `e${ei}-img`)} placeholder="https://…" />
              </div>
              <div>
                <label className={tinyLabel}>Thumbnail URL</label>
                <input className={tinyInput} value={e.thumbnail?.url || ""} onChange={(ev) => editEmbed(ei, (x) => { if (ev.target.value) x.thumbnail = { url: ev.target.value }; else delete x.thumbnail; }, `e${ei}-th`)} placeholder="https://…" />
              </div>
              <div>
                <label className={tinyLabel}>Footer — nội dung</label>
                <input className={tinyInput} value={e.footer?.text || ""} onChange={(ev) => editEmbed(ei, (x) => { x.footer = { ...(x.footer || {}), text: ev.target.value }; if (!ev.target.value && !x.footer.icon_url) delete x.footer; }, `e${ei}-ft`)} />
              </div>
              <div>
                <label className={tinyLabel}>Footer — icon URL</label>
                <input className={tinyInput} value={e.footer?.icon_url || ""} onChange={(ev) => editEmbed(ei, (x) => { x.footer = { ...(x.footer || {}), icon_url: ev.target.value }; }, `e${ei}-fi`)} placeholder="https://…" />
              </div>
            </div>
            {/* Fields */}
            <div className="mt-3 border-t border-slate-100 pt-2">
              <div className="mb-1.5 flex items-center gap-2">
                <span className={sectionTitle}>Fields ({Array.isArray(e.fields) ? e.fields.length : 0}/25)</span>
                <button type="button" className={`${smallBtn} ml-auto`} disabled={(e.fields?.length || 0) >= 25}
                  onClick={() => editEmbed(ei, (x) => { if (!Array.isArray(x.fields)) x.fields = []; x.fields.push({ name: "", value: "", inline: false }); })}>
                  + Thêm field
                </button>
              </div>
              <div className="space-y-1.5">
                {(Array.isArray(e.fields) ? e.fields : []).map((f: any, fi: number) => (
                  <div key={fi} className="flex flex-wrap items-start gap-1.5 rounded-lg bg-slate-50 p-2">
                    <input className={`${tinyInput} min-w-[130px] flex-1`} value={f.name || ""} placeholder="Tên field" maxLength={300}
                      onChange={(ev) => editEmbed(ei, (x) => { x.fields[fi].name = ev.target.value; }, `e${ei}f${fi}-n`)} />
                    <input className={`${tinyInput} min-w-[160px] flex-[2]`} value={f.value || ""} placeholder="Giá trị" maxLength={1100}
                      onChange={(ev) => editEmbed(ei, (x) => { x.fields[fi].value = ev.target.value; }, `e${ei}f${fi}-v`)} />
                    <label className="inline-flex items-center gap-1 pt-1.5 text-xs font-semibold text-slate-500">
                      <input type="checkbox" checked={!!f.inline} onChange={(ev) => editEmbed(ei, (x) => { x.fields[fi].inline = ev.target.checked; })} className="h-4 w-4 rounded border-slate-300" />
                      inline
                    </label>
                    <span className="flex gap-1 pt-0.5">
                      <button type="button" className={smallBtn} disabled={fi === 0} onClick={() => editEmbed(ei, (x) => { const a = x.fields; const [it] = a.splice(fi, 1); a.splice(fi - 1, 0, it); })}>↑</button>
                      <button type="button" className={smallBtn} disabled={fi === (e.fields.length - 1)} onClick={() => editEmbed(ei, (x) => { const a = x.fields; const [it] = a.splice(fi, 1); a.splice(fi + 1, 0, it); })}>↓</button>
                      <button type="button" className={smallBtn} onClick={() => editEmbed(ei, (x) => { x.fields.splice(fi, 1); })}>Xoá</button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ComponentsEditor({ sel, msg, editMessage }: {
  sel: number;
  msg: any;
  editMessage: (idx: number, fn: (m: any) => void, key?: string) => void;
}) {
  const rows: any[] = Array.isArray(msg.components) ? msg.components : [];
  const editRow = (ri: number, fn: (r: any) => void, key?: string) =>
    editMessage(sel, (m) => { if (!Array.isArray(m.components)) m.components = []; fn(m.components[ri]); }, key);
  const isSelectRow = (r: any) => Array.isArray(r?.components) && r.components.some((c: any) => c?.type === 3);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className={sectionTitle}>Components (nút &amp; menu)</h3>
        <span className="ml-auto flex gap-1">
          <button type="button" className={smallBtn} disabled={rows.length >= 5}
            onClick={() => editMessage(sel, (m) => { if (!Array.isArray(m.components)) m.components = []; m.components.push({ type: 1, components: [newButton()] }); })}>
            + Hàng nút
          </button>
          <button type="button" className={smallBtn} disabled={rows.length >= 5}
            onClick={() => editMessage(sel, (m) => { if (!Array.isArray(m.components)) m.components = []; m.components.push({ type: 1, components: [newSelect()] }); })}>
            + Hàng select menu
          </button>
        </span>
      </div>
      <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-800">
        Nút <b>LINK</b> (có URL) gửi được ngay qua webhook. Nút tương tác (custom_id) và select menu chỉ được <b>soạn + xem trước + gửi kèm payload</b> — khi người dùng bấm, cần một bot/application riêng xử lý interaction; webhook không tự xử lý được.
      </div>
      <div className="space-y-3">
        {rows.length === 0 && <p className="text-sm text-slate-400">Message này chưa có components.</p>}
        {rows.map((row, ri) => (
          <div key={ri} className="rounded-xl border border-slate-200 p-3">
            <div className="mb-2 flex items-center gap-2">
              <span className="text-[13px] font-extrabold text-slate-700">Hàng {ri + 1} — {isSelectRow(row) ? "Select menu" : "Nút bấm"}</span>
              <span className="ml-auto flex gap-1">
                {!isSelectRow(row) && (
                  <button type="button" className={smallBtn} disabled={(row.components?.length || 0) >= 5}
                    onClick={() => editRow(ri, (r) => { r.components.push(newButton()); })}>+ Nút</button>
                )}
                <button type="button" className={smallBtn} onClick={() => editMessage(sel, (m) => { m.components.splice(ri, 1); })}>Xoá hàng</button>
              </span>
            </div>
            {isSelectRow(row) ? (
              <SelectEditor ri={ri} comp={row.components[0]} editRow={editRow} />
            ) : (
              <div className="space-y-2">
                {(Array.isArray(row.components) ? row.components : []).map((c: any, ci: number) => (
                  <div key={ci} className="flex flex-wrap items-start gap-1.5 rounded-lg bg-slate-50 p-2">
                    <input className={`${tinyInput} min-w-[120px] flex-1`} value={c.label || ""} placeholder="Nhãn nút" maxLength={90}
                      onChange={(ev) => editRow(ri, (r) => { r.components[ci].label = ev.target.value; }, `r${ri}b${ci}-l`)} />
                    <select className={`${tinyInput} w-[130px]`} value={String(c.style ?? 5)}
                      onChange={(ev) => editRow(ri, (r) => { const b = r.components[ci]; b.style = Number(ev.target.value); if (b.style === 5) { delete b.custom_id; if (!b.url) b.url = "https://"; } else { delete b.url; if (!b.custom_id) b.custom_id = "nut-" + (ci + 1); } })}>
                      <option value={5}>Link (URL)</option>
                      <option value={1}>Tương tác · Xanh dương</option>
                      <option value={2}>Tương tác · Xám</option>
                      <option value={3}>Tương tác · Xanh lá</option>
                      <option value={4}>Tương tác · Đỏ</option>
                    </select>
                    {c.style === 5 ? (
                      <input className={`${tinyInput} min-w-[160px] flex-[2]`} value={c.url || ""} placeholder="https://…" onChange={(ev) => editRow(ri, (r) => { r.components[ci].url = ev.target.value; }, `r${ri}b${ci}-u`)} />
                    ) : (
                      <input className={`${tinyInput} min-w-[160px] flex-[2] font-mono`} value={c.custom_id || ""} placeholder="custom_id" maxLength={100} onChange={(ev) => editRow(ri, (r) => { r.components[ci].custom_id = ev.target.value; }, `r${ri}b${ci}-c`)} />
                    )}
                    <input className={`${tinyInput} w-[130px]`} value={emojiToInput(c.emoji)} placeholder="Emoji (tuỳ chọn)"
                      onChange={(ev) => editRow(ri, (r) => { const em = parseEmojiInput(ev.target.value); if (em) r.components[ci].emoji = em; else delete r.components[ci].emoji; }, `r${ri}b${ci}-e`)} />
                    <label className="inline-flex items-center gap-1 pt-1.5 text-xs font-semibold text-slate-500">
                      <input type="checkbox" checked={!!c.disabled} onChange={(ev) => editRow(ri, (r) => { r.components[ci].disabled = ev.target.checked; })} className="h-4 w-4 rounded border-slate-300" />
                      tắt
                    </label>
                    <button type="button" className={`${smallBtn} mt-0.5`} onClick={() => editRow(ri, (r) => { r.components.splice(ci, 1); })}>Xoá</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function SelectEditor({ ri, comp, editRow }: {
  ri: number;
  comp: any;
  editRow: (ri: number, fn: (r: any) => void, key?: string) => void;
}) {
  const editSel = (fn: (c: any) => void, key?: string) => editRow(ri, (r) => { fn(r.components[0]); }, key);
  const options: any[] = Array.isArray(comp?.options) ? comp.options : [];
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <div>
          <label className={tinyLabel}>custom_id</label>
          <input className={`${tinyInput} font-mono`} value={comp.custom_id || ""} maxLength={100} onChange={(ev) => editSel((c) => { c.custom_id = ev.target.value; }, `r${ri}s-id`)} />
        </div>
        <div>
          <label className={tinyLabel}>Placeholder</label>
          <input className={tinyInput} value={comp.placeholder || ""} maxLength={150} onChange={(ev) => editSel((c) => { c.placeholder = ev.target.value; }, `r${ri}s-ph`)} placeholder="Chọn một mục" />
        </div>
        <div className="flex gap-2">
          <div className="flex-1">
            <label className={tinyLabel}>Chọn tối thiểu</label>
            <input type="number" min={0} max={25} className={tinyInput} value={comp.min_values ?? ""} onChange={(ev) => editSel((c) => { const v = ev.target.value; if (v === "") delete c.min_values; else c.min_values = Number(v); })} />
          </div>
          <div className="flex-1">
            <label className={tinyLabel}>Chọn tối đa</label>
            <input type="number" min={1} max={25} className={tinyInput} value={comp.max_values ?? ""} onChange={(ev) => editSel((c) => { const v = ev.target.value; if (v === "") delete c.max_values; else c.max_values = Number(v); })} />
          </div>
        </div>
      </div>
      <div>
        <div className="mb-1 flex items-center gap-2">
          <span className={sectionTitle}>Lựa chọn ({options.length}/25)</span>
          <button type="button" className={`${smallBtn} ml-auto`} disabled={options.length >= 25}
            onClick={() => editSel((c) => { if (!Array.isArray(c.options)) c.options = []; c.options.push({ label: `Lựa chọn ${c.options.length + 1}`, value: `lua-chon-${c.options.length + 1}` }); })}>
            + Lựa chọn
          </button>
        </div>
        <div className="space-y-1.5">
          {options.map((o: any, oi: number) => (
            <div key={oi} className="flex flex-wrap items-start gap-1.5 rounded-lg bg-slate-50 p-2">
              <input className={`${tinyInput} min-w-[120px] flex-1`} value={o.label || ""} placeholder="Nhãn" maxLength={100} onChange={(ev) => editSel((c) => { c.options[oi].label = ev.target.value; }, `r${ri}s${oi}-l`)} />
              <input className={`${tinyInput} min-w-[120px] flex-1 font-mono`} value={o.value || ""} placeholder="value" maxLength={100} onChange={(ev) => editSel((c) => { c.options[oi].value = ev.target.value; }, `r${ri}s${oi}-v`)} />
              <input className={`${tinyInput} min-w-[140px] flex-[2]`} value={o.description || ""} placeholder="Mô tả (tuỳ chọn)" maxLength={100} onChange={(ev) => editSel((c) => { if (ev.target.value) c.options[oi].description = ev.target.value; else delete c.options[oi].description; }, `r${ri}s${oi}-d`)} />
              <button type="button" className={`${smallBtn} mt-0.5`} onClick={() => editSel((c) => { c.options.splice(oi, 1); })}>Xoá</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

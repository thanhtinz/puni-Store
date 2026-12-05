"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Tab HỖ TRỢ (Đợt B, sửa 2026-11-30 19:57) trong Mini App admin:
 * FAQ, Blog (Knowledge Base — bài viết có tóm tắt + ảnh bìa),
 * Product Guide, Wizard khắc phục, Thông báo. Service Status ĐÃ
 * BỎ HẲN. Dữ liệu qua
 * /api/activity/admin/puni-store/support (DB puni_store của bot);
 * HTML được sanitize PHÍA SERVER lúc lưu và lúc trả.
 */

type Api = (path: string, opts?: RequestInit) => Promise<any>;

const card = "rounded-2xl border border-[#E7ECF3] bg-white p-4 shadow-[0_2px_10px_rgba(16,24,40,0.04)]";
const inp = "w-full rounded-lg border border-[#D8E0EC] px-3 py-2 text-sm outline-none focus:border-[#2F5BC0]";
const btnMain = "rounded-lg bg-[#2F5BC0] px-3 py-2 text-sm font-bold text-white disabled:opacity-50";
const btnGhost = "rounded-lg bg-slate-100 px-3 py-2 text-[13px] font-bold text-slate-700 disabled:opacity-50";
const btnDanger = "rounded-lg bg-red-50 px-3 py-2 text-[13px] font-bold text-red-600 disabled:opacity-50";
const lbl = "mb-1 block text-[12.5px] font-bold text-slate-600";

function RichTextEditor({ htmlKey, initialHtml, onChange }: { htmlKey: string; initialHtml: string; onChange: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = initialHtml || "";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [htmlKey]);
  const exec = (cmd: string, val?: string) => {
    ref.current?.focus();
    document.execCommand(cmd, false, val);
    if (ref.current) onChange(ref.current.innerHTML);
  };
  const tool = "rounded-md bg-slate-100 px-2 py-1 text-[12.5px] font-bold text-slate-700 hover:bg-slate-200";
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap gap-1">
        <button type="button" className={tool} onClick={() => exec("bold")}><b>B</b></button>
        <button type="button" className={tool} onClick={() => exec("italic")}><i>I</i></button>
        <button type="button" className={tool} onClick={() => exec("underline")}><u>U</u></button>
        <button type="button" className={tool} onClick={() => exec("formatBlock", "H3")}>Tiêu đề nhỏ</button>
        <button type="button" className={tool} onClick={() => exec("formatBlock", "P")}>Đoạn văn</button>
        <button type="button" className={tool} onClick={() => exec("insertUnorderedList")}>• Danh sách</button>
        <button type="button" className={tool} onClick={() => exec("insertOrderedList")}>1. Danh sách</button>
        <button type="button" className={tool} onClick={() => { const u = window.prompt("Địa chỉ liên kết (https://...):", "https://"); if (u) exec("createLink", u); }}>Chèn link</button>
        <button type="button" className={tool} onClick={() => exec("removeFormat")}>Xoá định dạng</button>
      </div>
      <div ref={ref} contentEditable suppressContentEditableWarning onInput={() => ref.current && onChange(ref.current.innerHTML)}
        className="prose-support min-h-[140px] w-full rounded-lg border border-[#D8E0EC] bg-white px-3 py-2 text-sm leading-6 outline-none focus:border-[#2F5BC0]" />
      <style>{`.prose-support h3{font-size:1.05rem;font-weight:700;margin:.6em 0 .3em}.prose-support ul{list-style:disc;padding-left:1.4em;margin:.4em 0}.prose-support ol{list-style:decimal;padding-left:1.4em;margin:.4em 0}.prose-support a{color:#2F5BC0;text-decoration:underline}.prose-support p{margin:.35em 0}`}</style>
    </div>
  );
}

const WIZARD_TEMPLATE = JSON.stringify({
  startNodeId: "start",
  nodes: [
    { id: "start", type: "question", text: "Bạn gặp vấn đề gì?", options: [
      { label: "Chưa nhận được hàng", nextId: "check_paid" },
      { label: "Sản phẩm lỗi", nextId: "fix_product" },
    ] },
    { id: "check_paid", type: "question", text: "Đơn của bạn đã hiện Đã thanh toán chưa?", options: [
      { label: "Đã thanh toán", nextId: "wait_delivery" },
      { label: "Chưa", nextId: "pay_guide" },
    ] },
    { id: "wait_delivery", type: "result", resultHtml: "<p>Nhân viên sẽ xác nhận thanh toán và giao hàng cho bạn trong ít phút. Hãy kiểm tra lại mục Đơn hàng sau ít phút, hoặc nhắn ngay trong ticket của đơn để được hỗ trợ.</p>", openTicket: true },
    { id: "pay_guide", type: "result", resultHtml: "<p>Hãy hoàn tất thanh toán theo hướng dẫn trong chi tiết đơn, nội dung chuyển khoản phải đúng mã đơn.</p>", openTicket: false },
    { id: "fix_product", type: "result", resultHtml: "<p>Hãy dùng nút Bảo hành trong chi tiết đơn đã giao, hoặc mở ticket Hỗ trợ nếu vẫn chưa xử lý được.</p>", openTicket: true },
  ],
}, null, 2);

const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function SupportContentTab({ api, notify }: { api: Api; notify: (t: string, e?: boolean) => void }) {
  const [data, setData] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState<"faq" | "kb" | "guide" | "wizard" | "announce">("faq");
  // forms
  const [groupForm, setGroupForm] = useState({ id: "", name: "", sortOrder: "0", active: true });
  const [faqForm, setFaqForm] = useState({ id: "", groupId: "", question: "", answerHtml: "", sortOrder: "0", active: true });
  const [kbCatForm, setKbCatForm] = useState({ id: "", name: "", sortOrder: "0", active: true });
  const [kbForm, setKbForm] = useState({ id: "", categoryId: "", title: "", summary: "", coverUrl: "", contentHtml: "", sortOrder: "0", active: true });
  const [guideForm, setGuideForm] = useState({ id: "", productId: "", title: "", contentHtml: "", active: true });
  const [wizForm, setWizForm] = useState({ id: "", title: "", description: "", treeText: WIZARD_TEMPLATE, active: true });
  const [annForm, setAnnForm] = useState({ id: "", title: "", contentHtml: "", startsAt: "", endsAt: "", active: true });

  const reload = useCallback(async () => {
    try {
      const d = await api("/api/activity/admin/puni-store/support");
      if (!d.ok) throw new Error(d.error || "Không tải được dữ liệu hỗ trợ.");
      setData(d);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Không tải được dữ liệu hỗ trợ.", true);
      setData({ faqGroups: [], faqs: [], kbCategories: [], kbArticles: [], guides: [], wizards: [], announcements: [], products: [] });
    }
  }, [api, notify]);
  useEffect(() => { void reload(); }, [reload]);

  const post = async (body: unknown, okMsg: string) => {
    setBusy(true);
    try {
      const d = await api("/api/activity/admin/puni-store/support", { method: "POST", body: JSON.stringify(body) });
      if (!d.ok) throw new Error(d.error || "Thao tác thất bại.");
      notify(okMsg);
      await reload();
      return true;
    } catch (e) {
      notify(e instanceof Error ? e.message : "Thao tác thất bại.", true);
      return false;
    } finally { setBusy(false); }
  };
  const del = (kind: string, id: string, label: string) =>
    void post({ action: "delete", kind, id }, `Đã xoá ${label}.`);

  if (!data) return <p className="text-sm text-slate-500">Đang tải…</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {([["faq", "FAQ"], ["kb", "Blog"], ["guide", "Guide SP"], ["wizard", "Wizard"], ["announce", "Thông báo"]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setSection(k)} className={`rounded-full px-3 py-1.5 text-[12.5px] font-bold ${section === k ? "bg-[#2F5BC0] text-white" : "bg-slate-100 text-slate-600"}`}>{label}</button>
        ))}
      </div>

      {section === "faq" && (
        <>
          <div className={card}>
            <h3 className="mb-2 text-[15px] font-bold">Nhóm FAQ</h3>
            <div className="space-y-2">
              {data.faqGroups.map((g: any) => (
                <div key={g.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                  <p className="min-w-0 flex-1 truncate text-sm font-bold">{g.name} <span className="font-medium text-slate-400">· {g.active ? "đang hiện" : "đã tắt"}</span></p>
                  <button className={btnGhost} disabled={busy} onClick={() => setGroupForm({ id: g.id, name: g.name, sortOrder: String(g.sortOrder), active: g.active })}>Sửa</button>
                  <button className={btnDanger} disabled={busy} onClick={() => del("faqGroup", g.id, "nhóm FAQ")}>Xoá</button>
                </div>
              ))}
              {data.faqGroups.length === 0 && <p className="text-sm text-slate-500">Chưa có nhóm nào.</p>}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <input className={inp} placeholder="Tên nhóm" value={groupForm.name} onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })} />
              <input className={inp} placeholder="Thứ tự" inputMode="numeric" value={groupForm.sortOrder} onChange={(e) => setGroupForm({ ...groupForm, sortOrder: e.target.value })} />
              <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-600"><input type="checkbox" checked={groupForm.active} onChange={(e) => setGroupForm({ ...groupForm, active: e.target.checked })} /> Đang hiện</label>
              <button className={btnMain} disabled={busy} onClick={async () => { if (await post({ action: "faqGroup", id: groupForm.id || undefined, name: groupForm.name, sortOrder: parseInt(groupForm.sortOrder) || 0, active: groupForm.active }, "Đã lưu nhóm FAQ.")) setGroupForm({ id: "", name: "", sortOrder: "0", active: true }); }}>{groupForm.id ? "Lưu nhóm" : "Thêm nhóm"}</button>
            </div>
          </div>
          <div className={card}>
            <h3 className="mb-2 text-[15px] font-bold">Câu hỏi thường gặp</h3>
            <div className="space-y-2">
              {data.faqs.map((f: any) => (
                <div key={f.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                  <p className="min-w-0 flex-1 truncate text-sm font-bold">{f.question} <span className="font-medium text-slate-400">· {f.active ? "đang hiện" : "đã tắt"}</span></p>
                  <button className={btnGhost} disabled={busy} onClick={() => setFaqForm({ id: f.id, groupId: f.groupId, question: f.question, answerHtml: f.answerHtml, sortOrder: String(f.sortOrder), active: f.active })}>Sửa</button>
                  <button className={btnDanger} disabled={busy} onClick={() => del("faq", f.id, "FAQ")}>Xoá</button>
                </div>
              ))}
              {data.faqs.length === 0 && <p className="text-sm text-slate-500">Chưa có câu hỏi nào.</p>}
            </div>
            <div className="mt-3 space-y-2">
              <select className={inp} value={faqForm.groupId} onChange={(e) => setFaqForm({ ...faqForm, groupId: e.target.value })}>
                <option value="">— Chọn nhóm —</option>
                {data.faqGroups.map((g: any) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
              <input className={inp} placeholder="Câu hỏi" value={faqForm.question} onChange={(e) => setFaqForm({ ...faqForm, question: e.target.value })} />
              <RichTextEditor htmlKey={faqForm.id || "faq-new"} initialHtml={faqForm.answerHtml} onChange={(html) => setFaqForm((f) => ({ ...f, answerHtml: html }))} />
              <div className="grid grid-cols-2 gap-2">
                <input className={inp} placeholder="Thứ tự" inputMode="numeric" value={faqForm.sortOrder} onChange={(e) => setFaqForm({ ...faqForm, sortOrder: e.target.value })} />
                <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-600"><input type="checkbox" checked={faqForm.active} onChange={(e) => setFaqForm({ ...faqForm, active: e.target.checked })} /> Đang hiện</label>
              </div>
              <button className={`${btnMain} w-full`} disabled={busy} onClick={async () => { if (await post({ action: "faq", id: faqForm.id || undefined, groupId: faqForm.groupId, question: faqForm.question, answerHtml: faqForm.answerHtml, sortOrder: parseInt(faqForm.sortOrder) || 0, active: faqForm.active }, "Đã lưu FAQ.")) setFaqForm({ id: "", groupId: "", question: "", answerHtml: "", sortOrder: "0", active: true }); }}>{faqForm.id ? "Lưu FAQ" : "Thêm FAQ"}</button>
            </div>
          </div>
        </>
      )}

      {section === "kb" && (
        <>
          <div className={card}>
            <h3 className="mb-2 text-[15px] font-bold">Danh mục bài viết (blog)</h3>
            <div className="space-y-2">
              {data.kbCategories.map((c: any) => (
                <div key={c.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                  <p className="min-w-0 flex-1 truncate text-sm font-bold">{c.name} <span className="font-medium text-slate-400">· {c.active ? "đang hiện" : "đã tắt"}</span></p>
                  <button className={btnGhost} disabled={busy} onClick={() => setKbCatForm({ id: c.id, name: c.name, sortOrder: String(c.sortOrder), active: c.active })}>Sửa</button>
                  <button className={btnDanger} disabled={busy} onClick={() => del("kbCategory", c.id, "chuyên mục")}>Xoá</button>
                </div>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <input className={inp} placeholder="Tên chuyên mục" value={kbCatForm.name} onChange={(e) => setKbCatForm({ ...kbCatForm, name: e.target.value })} />
              <input className={inp} placeholder="Thứ tự" inputMode="numeric" value={kbCatForm.sortOrder} onChange={(e) => setKbCatForm({ ...kbCatForm, sortOrder: e.target.value })} />
              <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-600"><input type="checkbox" checked={kbCatForm.active} onChange={(e) => setKbCatForm({ ...kbCatForm, active: e.target.checked })} /> Đang hiện</label>
              <button className={btnMain} disabled={busy} onClick={async () => { if (await post({ action: "kbCategory", id: kbCatForm.id || undefined, name: kbCatForm.name, sortOrder: parseInt(kbCatForm.sortOrder) || 0, active: kbCatForm.active }, "Đã lưu chuyên mục.")) setKbCatForm({ id: "", name: "", sortOrder: "0", active: true }); }}>{kbCatForm.id ? "Lưu" : "Thêm"}</button>
            </div>
          </div>
          <div className={card}>
            <h3 className="mb-2 text-[15px] font-bold">Bài viết và hướng dẫn</h3>
            <div className="space-y-2">
              {data.kbArticles.map((a: any) => (
                <div key={a.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                  <p className="min-w-0 flex-1 truncate text-sm font-bold">{a.title} <span className="font-medium text-slate-400">· {a.categoryName || "Chưa xếp mục"} · {a.active ? "đang hiện" : "đã tắt"}</span></p>
                  <button className={btnGhost} disabled={busy} onClick={() => setKbForm({ id: a.id, categoryId: a.categoryId || "", title: a.title, summary: a.summary || "", coverUrl: a.coverUrl || "", contentHtml: a.contentHtml, sortOrder: String(a.sortOrder), active: a.active })}>Sửa</button>
                  <button className={btnDanger} disabled={busy} onClick={() => del("kbArticle", a.id, "bài viết")}>Xoá</button>
                </div>
              ))}
              {data.kbArticles.length === 0 && <p className="text-sm text-slate-500">Chưa có bài nào.</p>}
            </div>
            <div className="mt-3 space-y-2">
              <select className={inp} value={kbForm.categoryId} onChange={(e) => setKbForm({ ...kbForm, categoryId: e.target.value })}>
                <option value="">— Không chuyên mục —</option>
                {data.kbCategories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input className={inp} placeholder="Tiêu đề bài" value={kbForm.title} onChange={(e) => setKbForm({ ...kbForm, title: e.target.value })} />
              <input className={inp} placeholder="Tóm tắt ngắn (hiện trên thẻ bài ở trang blog, tuỳ chọn)" value={kbForm.summary} onChange={(e) => setKbForm({ ...kbForm, summary: e.target.value })} />
              <input className={inp} placeholder="Ảnh bìa — địa chỉ https://... (tuỳ chọn)" value={kbForm.coverUrl} onChange={(e) => setKbForm({ ...kbForm, coverUrl: e.target.value })} />
              <RichTextEditor htmlKey={kbForm.id || "kb-new"} initialHtml={kbForm.contentHtml} onChange={(html) => setKbForm((f) => ({ ...f, contentHtml: html }))} />
              <div className="grid grid-cols-2 gap-2">
                <input className={inp} placeholder="Thứ tự" inputMode="numeric" value={kbForm.sortOrder} onChange={(e) => setKbForm({ ...kbForm, sortOrder: e.target.value })} />
                <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-600"><input type="checkbox" checked={kbForm.active} onChange={(e) => setKbForm({ ...kbForm, active: e.target.checked })} /> Đang hiện</label>
              </div>
              <button className={`${btnMain} w-full`} disabled={busy} onClick={async () => { if (await post({ action: "kbArticle", id: kbForm.id || undefined, categoryId: kbForm.categoryId || undefined, title: kbForm.title, summary: kbForm.summary || undefined, coverUrl: kbForm.coverUrl || undefined, contentHtml: kbForm.contentHtml, sortOrder: parseInt(kbForm.sortOrder) || 0, active: kbForm.active }, "Đã lưu bài viết.")) setKbForm({ id: "", categoryId: "", title: "", summary: "", coverUrl: "", contentHtml: "", sortOrder: "0", active: true }); }}>{kbForm.id ? "Lưu bài" : "Thêm bài"}</button>
            </div>
          </div>
        </>
      )}

      {section === "guide" && (
        <div className={card}>
          <h3 className="mb-1 text-[15px] font-bold">Hướng dẫn theo sản phẩm</h3>
          <p className="mb-3 text-xs leading-5 text-slate-500">Mỗi sản phẩm có tối đa 1 bài hướng dẫn (lưu lại cùng sản phẩm = ghi đè bài cũ). Khách xem trong khu Hỗ trợ và từ đơn đã mua sản phẩm đó.</p>
          <div className="space-y-2">
            {data.guides.map((g: any) => (
              <div key={g.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                <p className="min-w-0 flex-1 truncate text-sm font-bold">{g.productName} — {g.title} <span className="font-medium text-slate-400">· {g.active ? "đang hiện" : "đã tắt"}</span></p>
                <button className={btnGhost} disabled={busy} onClick={() => setGuideForm({ id: g.id, productId: g.productId, title: g.title, contentHtml: g.contentHtml, active: g.active })}>Sửa</button>
                <button className={btnDanger} disabled={busy} onClick={() => del("guide", g.id, "hướng dẫn sản phẩm")}>Xoá</button>
              </div>
            ))}
            {data.guides.length === 0 && <p className="text-sm text-slate-500">Chưa có hướng dẫn sản phẩm nào.</p>}
          </div>
          <div className="mt-3 space-y-2">
            <select className={inp} value={guideForm.productId} onChange={(e) => setGuideForm({ ...guideForm, productId: e.target.value })}>
              <option value="">— Chọn sản phẩm —</option>
              {data.products.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input className={inp} placeholder="Tiêu đề hướng dẫn" value={guideForm.title} onChange={(e) => setGuideForm({ ...guideForm, title: e.target.value })} />
            <RichTextEditor htmlKey={guideForm.id || "guide-new"} initialHtml={guideForm.contentHtml} onChange={(html) => setGuideForm((f) => ({ ...f, contentHtml: html }))} />
            <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-600"><input type="checkbox" checked={guideForm.active} onChange={(e) => setGuideForm({ ...guideForm, active: e.target.checked })} /> Đang hiện</label>
            <button className={`${btnMain} w-full`} disabled={busy} onClick={async () => { if (await post({ action: "guide", id: guideForm.id || undefined, productId: guideForm.productId, title: guideForm.title, contentHtml: guideForm.contentHtml, active: guideForm.active }, "Đã lưu hướng dẫn sản phẩm.")) setGuideForm({ id: "", productId: "", title: "", contentHtml: "", active: true }); }}>{guideForm.id ? "Lưu hướng dẫn" : "Thêm hướng dẫn"}</button>
          </div>
        </div>
      )}

      {section === "wizard" && (
        <div className={card}>
          <h3 className="mb-1 text-[15px] font-bold">Wizard khắc phục sự cố</h3>
          <p className="mb-3 text-xs leading-5 text-slate-500">Cây bước dạng JSON: nút <b>question</b> có các lựa chọn trỏ tới nút khác; nút <b>result</b> là kết quả cuối (resultHtml, openTicket = hiện hướng dẫn mở ticket Hỗ trợ qua panel Discord kèm tóm tắt bước đã đi). Server kiểm tra cây rất chặt — cây hỏng sẽ bị từ chối khi lưu.</p>
          <div className="space-y-2">
            {data.wizards.map((w: any) => (
              <div key={w.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                <p className="min-w-0 flex-1 truncate text-sm font-bold">{w.title} <span className="font-medium text-slate-400">· {w.treeValid ? "cây hợp lệ" : "CÂY HỎNG — khách không thấy"} · {w.active ? "đang bật" : "đã tắt"}</span></p>
                <button className={btnGhost} disabled={busy} onClick={() => setWizForm({ id: w.id, title: w.title, description: w.description || "", treeText: w.tree ? JSON.stringify(w.tree, null, 2) : "", active: w.active })}>Sửa</button>
                <button className={btnDanger} disabled={busy} onClick={() => del("wizard", w.id, "wizard")}>Xoá</button>
              </div>
            ))}
            {data.wizards.length === 0 && <p className="text-sm text-slate-500">Chưa có wizard nào.</p>}
          </div>
          <div className="mt-3 space-y-2">
            <input className={inp} placeholder="Tên wizard (VD: Chưa nhận được hàng)" value={wizForm.title} onChange={(e) => setWizForm({ ...wizForm, title: e.target.value })} />
            <input className={inp} placeholder="Mô tả ngắn (tuỳ chọn)" value={wizForm.description} onChange={(e) => setWizForm({ ...wizForm, description: e.target.value })} />
            <textarea className={`${inp} min-h-[260px] font-mono text-xs`} value={wizForm.treeText} onChange={(e) => setWizForm({ ...wizForm, treeText: e.target.value })} />
            <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-600"><input type="checkbox" checked={wizForm.active} onChange={(e) => setWizForm({ ...wizForm, active: e.target.checked })} /> Đang bật cho khách</label>
            <button className={`${btnMain} w-full`} disabled={busy} onClick={async () => {
              let tree: unknown;
              try { tree = JSON.parse(wizForm.treeText); } catch { notify("JSON cây wizard không hợp lệ.", true); return; }
              if (await post({ action: "wizard", id: wizForm.id || undefined, title: wizForm.title, description: wizForm.description || undefined, tree, active: wizForm.active }, "Đã lưu wizard.")) setWizForm({ id: "", title: "", description: "", treeText: WIZARD_TEMPLATE, active: true });
            }}>{wizForm.id ? "Lưu wizard" : "Thêm wizard"}</button>
            {wizForm.id && <button className={`${btnGhost} w-full`} onClick={() => setWizForm({ id: "", title: "", description: "", treeText: WIZARD_TEMPLATE, active: true })}>Huỷ sửa</button>}
          </div>
        </div>
      )}

      {section === "announce" && (
        <div className={card}>
          <h3 className="mb-2 text-[15px] font-bold">Thông báo khách hàng</h3>
          <div className="space-y-2">
            {data.announcements.map((a: any) => (
              <div key={a.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{a.title}</p>
                  <p className="text-xs text-slate-400">{new Date(a.startsAt).toLocaleString("vi-VN", { hour12: false })} → {new Date(a.endsAt).toLocaleString("vi-VN", { hour12: false })} · {a.active ? "đang bật" : "đã tắt"}</p>
                </div>
                <button className={btnGhost} disabled={busy} onClick={() => setAnnForm({ id: a.id, title: a.title, contentHtml: a.contentHtml, startsAt: toLocalInput(a.startsAt), endsAt: toLocalInput(a.endsAt), active: a.active })}>Sửa</button>
                <button className={btnDanger} disabled={busy} onClick={() => del("announcement", a.id, "thông báo")}>Xoá</button>
              </div>
            ))}
            {data.announcements.length === 0 && <p className="text-sm text-slate-500">Chưa có thông báo nào.</p>}
          </div>
          <div className="mt-3 space-y-2">
            <input className={inp} placeholder="Tiêu đề thông báo" value={annForm.title} onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })} />
            <RichTextEditor htmlKey={annForm.id || "ann-new"} initialHtml={annForm.contentHtml} onChange={(html) => setAnnForm((f) => ({ ...f, contentHtml: html }))} />
            <div className="grid grid-cols-2 gap-2">
              <div><label className={lbl}>Hiệu lực từ</label><input type="datetime-local" className={inp} value={annForm.startsAt} onChange={(e) => setAnnForm({ ...annForm, startsAt: e.target.value })} /></div>
              <div><label className={lbl}>Đến</label><input type="datetime-local" className={inp} value={annForm.endsAt} onChange={(e) => setAnnForm({ ...annForm, endsAt: e.target.value })} /></div>
            </div>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-600"><input type="checkbox" checked={annForm.active} onChange={(e) => setAnnForm({ ...annForm, active: e.target.checked })} /> Đang bật</label>
            <button className={`${btnMain} w-full`} disabled={busy} onClick={async () => {
              if (!annForm.startsAt || !annForm.endsAt) { notify("Cần chọn đủ khoảng hiệu lực.", true); return; }
              if (await post({ action: "announcement", id: annForm.id || undefined, title: annForm.title, contentHtml: annForm.contentHtml, startsAt: new Date(annForm.startsAt).toISOString(), endsAt: new Date(annForm.endsAt).toISOString(), active: annForm.active }, "Đã lưu thông báo.")) setAnnForm({ id: "", title: "", contentHtml: "", startsAt: "", endsAt: "", active: true });
            }}>{annForm.id ? "Lưu thông báo" : "Đăng thông báo"}</button>
          </div>
        </div>
      )}
    </div>
  );
}

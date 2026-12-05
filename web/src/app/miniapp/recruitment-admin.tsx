"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Khu TUYỂN DỤNG trong Mini App admin (Tín lệnh 2026-11-30):
 * admin đăng/sửa bài tuyển dụng bằng trình soạn thảo rich text,
 * định nghĩa câu hỏi của form ứng tuyển ngay trong bài, xem đơn
 * theo từng bài và bấm PHỎNG VẤN — hệ thống ghi job để bot tự mở
 * kênh ticket phỏng vấn riêng cho ứng viên. Dữ liệu qua
 * /api/activity/admin/recruitment/* (DB puni_store của bot).
 */

type Api = (path: string, opts?: RequestInit) => Promise<any>;

interface Question { key?: string; label: string; type: "text" | "textarea"; required: boolean }
interface Post {
  id: string; title: string; contentHtml: string; questions: Question[];
  status: "OPEN" | "CLOSED"; createdById: string; createdAt: string; updatedAt: string;
  applicationCount: number; pendingCount: number;
}
interface Application {
  id: string; postId: string; postTitle: string; userId: string;
  answers: { key: string; label: string; value: string }[];
  status: "PENDING" | "INTERVIEWING" | "CLOSED";
  ticketChannelId: string | null; interviewJobStatus: string | null; interviewError: string | null;
  createdAt: string;
}

const card = "rounded-2xl border border-[#E7ECF3] bg-white p-4 shadow-[0_2px_10px_rgba(16,24,40,0.04)]";
const inp = "w-full rounded-lg border border-[#D8E0EC] px-3 py-2 text-sm outline-none focus:border-[#2F5BC0]";
const btnMain = "rounded-lg bg-[#2F5BC0] px-3 py-2 text-sm font-bold text-white disabled:opacity-50";
const btnGhost = "rounded-lg bg-slate-100 px-3 py-2 text-[13px] font-bold text-slate-700 disabled:opacity-50";

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("vi-VN", { hour12: false });
  } catch {
    return iso;
  }
}

const APP_STATUS_VI: Record<string, string> = {
  PENDING: "Chờ duyệt",
  INTERVIEWING: "Đang phỏng vấn",
  CLOSED: "Đã đóng",
};

/** Trình soạn thảo rich text gọn (contentEditable + execCommand):
 *  đậm/nghiêng/gạch chân/gạch ngang, tiêu đề, danh sách, trích dẫn,
 *  link, xoá định dạng. HTML thô được sanitize PHÍA SERVER khi lưu
 *  (lib/sanitize) — editor không tự lọc. */
function RichTextEditor({ htmlKey, initialHtml, onChange }: { htmlKey: string; initialHtml: string; onChange: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.innerHTML = initialHtml || "";
    // Chỉ nạp lại khi đổi bài đang sửa (htmlKey), không nạp theo từng ký tự.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [htmlKey]);

  const exec = (cmd: string, val?: string) => {
    ref.current?.focus();
    document.execCommand(cmd, false, val);
    if (ref.current) onChange(ref.current.innerHTML);
  };
  const addLink = () => {
    const url = window.prompt("Địa chỉ liên kết (https://...):", "https://");
    if (url) exec("createLink", url);
  };
  const tool = "rounded-md bg-slate-100 px-2 py-1 text-[12.5px] font-bold text-slate-700 hover:bg-slate-200";
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap gap-1">
        <button type="button" className={tool} onClick={() => exec("bold")}><b>B</b></button>
        <button type="button" className={tool} onClick={() => exec("italic")}><i>I</i></button>
        <button type="button" className={tool} onClick={() => exec("underline")}><u>U</u></button>
        <button type="button" className={tool} onClick={() => exec("strikeThrough")}><s>S</s></button>
        <button type="button" className={tool} onClick={() => exec("formatBlock", "H2")}>Tiêu đề</button>
        <button type="button" className={tool} onClick={() => exec("formatBlock", "H3")}>Tiêu đề nhỏ</button>
        <button type="button" className={tool} onClick={() => exec("formatBlock", "P")}>Đoạn văn</button>
        <button type="button" className={tool} onClick={() => exec("insertUnorderedList")}>• Danh sách</button>
        <button type="button" className={tool} onClick={() => exec("insertOrderedList")}>1. Danh sách</button>
        <button type="button" className={tool} onClick={() => exec("formatBlock", "BLOCKQUOTE")}>Trích dẫn</button>
        <button type="button" className={tool} onClick={addLink}>Chèn link</button>
        <button type="button" className={tool} onClick={() => exec("removeFormat")}>Xoá định dạng</button>
      </div>
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        onInput={() => ref.current && onChange(ref.current.innerHTML)}
        className="prose-recruit min-h-[180px] w-full rounded-lg border border-[#D8E0EC] bg-white px-3 py-2 text-sm leading-6 outline-none focus:border-[#2F5BC0]"
      />
      <style>{`
        .prose-recruit h2 { font-size: 1.25rem; font-weight: 800; margin: 0.6em 0 0.3em; }
        .prose-recruit h3 { font-size: 1.05rem; font-weight: 700; margin: 0.6em 0 0.3em; }
        .prose-recruit ul { list-style: disc; padding-left: 1.4em; margin: 0.4em 0; }
        .prose-recruit ol { list-style: decimal; padding-left: 1.4em; margin: 0.4em 0; }
        .prose-recruit blockquote { border-left: 3px solid #D8E0EC; padding-left: 0.8em; color: #64748B; margin: 0.4em 0; }
        .prose-recruit a { color: #2F5BC0; text-decoration: underline; }
        .prose-recruit p { margin: 0.35em 0; }
      `}</style>
    </div>
  );
}

interface PostForm { id: string; title: string; contentHtml: string; questions: Question[]; status: "OPEN" | "CLOSED" }
const emptyForm = (): PostForm => ({ id: "", title: "", contentHtml: "", questions: [], status: "OPEN" });

export default function RecruitmentTab({ api, notify }: { api: Api; notify: (t: string, e?: boolean) => void }) {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [form, setForm] = useState<PostForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [selPostId, setSelPostId] = useState<string>("");
  const [apps, setApps] = useState<Application[] | null>(null);
  const [openAppId, setOpenAppId] = useState<string>("");

  const reloadPosts = useCallback(async () => {
    try {
      const d = await api("/api/activity/admin/recruitment/posts");
      setPosts(d.posts as Post[]);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Không tải được bài tuyển dụng.", true);
      setPosts([]);
    }
  }, [api, notify]);

  useEffect(() => { void reloadPosts(); }, [reloadPosts]);

  const reloadApps = useCallback(async (postId: string) => {
    if (!postId) { setApps(null); return; }
    try {
      const d = await api(`/api/activity/admin/recruitment/applications?postId=${encodeURIComponent(postId)}`);
      setApps(d.applications as Application[]);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Không tải được đơn ứng tuyển.", true);
      setApps([]);
    }
  }, [api, notify]);

  useEffect(() => { void reloadApps(selPostId); }, [reloadApps, selPostId]);

  const savePost = async () => {
    if (!form) return;
    setBusy(true);
    try {
      await api("/api/activity/admin/recruitment/posts", {
        method: "POST",
        body: JSON.stringify({
          id: form.id || undefined,
          title: form.title,
          contentHtml: form.contentHtml,
          questions: form.questions.filter((q) => q.label.trim()),
          status: form.status,
        }),
      });
      notify(form.id ? "Đã lưu bài tuyển dụng." : "Đã đăng bài tuyển dụng.");
      setForm(null);
      await reloadPosts();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Lưu bài thất bại.", true);
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async (post: Post) => {
    setBusy(true);
    try {
      await api("/api/activity/admin/recruitment/posts", {
        method: "POST",
        body: JSON.stringify({ id: post.id, title: post.title, contentHtml: post.contentHtml, questions: post.questions, status: post.status === "OPEN" ? "CLOSED" : "OPEN" }),
      });
      notify(post.status === "OPEN" ? "Đã đóng bài tuyển dụng." : "Đã mở lại bài tuyển dụng.");
      await reloadPosts();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Đổi trạng thái thất bại.", true);
    } finally {
      setBusy(false);
    }
  };

  const actOnApp = async (app: Application, action: "interview" | "close") => {
    setBusy(true);
    try {
      const d = await api(`/api/activity/admin/recruitment/applications/${encodeURIComponent(app.id)}/${action}`, { method: "POST", body: "{}" });
      if (action === "interview") {
        notify(d.state === "already_interviewing" ? "Đơn này đã có kênh phỏng vấn rồi." : "Đã xếp hàng — bot sẽ tự mở kênh ticket phỏng vấn cho ứng viên.");
      } else {
        notify("Đã đóng đơn ứng tuyển.");
      }
      await reloadApps(selPostId);
      await reloadPosts();
    } catch (e) {
      notify(e instanceof Error ? e.message : "Thao tác thất bại.", true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Danh sách bài */}
      <div className={card}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[15px] font-extrabold text-slate-800">Bài tuyển dụng</h3>
          {!form && <button className={btnMain} onClick={() => setForm(emptyForm())}>+ Đăng bài mới</button>}
        </div>
        {posts === null ? (
          <p className="text-sm text-slate-400">Đang tải…</p>
        ) : posts.length === 0 ? (
          <p className="text-sm text-slate-400">Chưa có bài tuyển dụng nào.</p>
        ) : (
          <div className="space-y-2">
            {posts.map((p) => (
              <div key={p.id} className="rounded-xl border border-[#E7ECF3] px-3 py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-800">{p.title}</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {fmtTime(p.createdAt)} · {p.applicationCount} đơn{p.pendingCount > 0 ? ` · ${p.pendingCount} chờ duyệt` : ""}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${p.status === "OPEN" ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-500"}`}>
                    {p.status === "OPEN" ? "Đang tuyển" : "Đã đóng"}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button className={btnGhost} disabled={busy} onClick={() => setForm({ id: p.id, title: p.title, contentHtml: p.contentHtml, questions: p.questions, status: p.status })}>Sửa bài</button>
                  <button className={btnGhost} disabled={busy} onClick={() => setSelPostId(selPostId === p.id ? "" : p.id)}>
                    {selPostId === p.id ? "Ẩn đơn" : `Xem đơn (${p.applicationCount})`}
                  </button>
                  <button className={btnGhost} disabled={busy} onClick={() => void toggleStatus(p)}>{p.status === "OPEN" ? "Đóng bài" : "Mở lại"}</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Form tạo/sửa bài */}
      {form && (
        <div className={card}>
          <h3 className="mb-3 text-[15px] font-extrabold text-slate-800">{form.id ? "Sửa bài tuyển dụng" : "Đăng bài tuyển dụng"}</h3>
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[13px] font-bold text-slate-600">Tiêu đề</label>
              <input className={inp} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="VD: Tuyển nhân viên hỗ trợ khách hàng" />
            </div>
            <div>
              <label className="mb-1 block text-[13px] font-bold text-slate-600">Trạng thái</label>
              <select className={inp} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as "OPEN" | "CLOSED" })}>
                <option value="OPEN">Đang tuyển (hiện ở khu Tuyển dụng của user)</option>
                <option value="CLOSED">Đã đóng (ẩn khỏi user)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[13px] font-bold text-slate-600">Nội dung bài viết</label>
              <RichTextEditor
                htmlKey={form.id || "new"}
                initialHtml={form.contentHtml}
                onChange={(html) => setForm((f) => (f ? { ...f, contentHtml: html } : f))}
              />
            </div>
            <div>
              <label className="mb-1 block text-[13px] font-bold text-slate-600">Câu hỏi trong form ứng tuyển</label>
              <p className="mb-2 text-xs text-slate-400">Để trống = dùng form mặc định (Họ tên · Liên hệ · Kinh nghiệm · Giới thiệu bản thân).</p>
              <div className="space-y-2">
                {form.questions.map((q, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-2">
                    <input
                      className="min-w-[140px] flex-1 rounded-md border border-[#D8E0EC] px-2 py-1.5 text-[13px] outline-none focus:border-[#2F5BC0]"
                      value={q.label}
                      onChange={(e) => setForm({ ...form, questions: form.questions.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
                      placeholder="Nội dung câu hỏi"
                    />
                    <select
                      className="rounded-md border border-[#D8E0EC] px-2 py-1.5 text-[13px]"
                      value={q.type}
                      onChange={(e) => setForm({ ...form, questions: form.questions.map((x, j) => (j === i ? { ...x, type: e.target.value as "text" | "textarea" } : x)) })}
                    >
                      <option value="text">Ô ngắn</option>
                      <option value="textarea">Ô dài</option>
                    </select>
                    <label className="flex items-center gap-1 text-[12.5px] font-semibold text-slate-600">
                      <input
                        type="checkbox"
                        checked={q.required}
                        onChange={(e) => setForm({ ...form, questions: form.questions.map((x, j) => (j === i ? { ...x, required: e.target.checked } : x)) })}
                      />
                      Bắt buộc
                    </label>
                    <button type="button" className="rounded-md bg-red-50 px-2 py-1 text-[12.5px] font-bold text-red-600" onClick={() => setForm({ ...form, questions: form.questions.filter((_, j) => j !== i) })}>Xoá</button>
                  </div>
                ))}
              </div>
              <button type="button" className={`${btnGhost} mt-2`} onClick={() => setForm({ ...form, questions: [...form.questions, { label: "", type: "text", required: true }] })}>
                + Thêm câu hỏi
              </button>
            </div>
            <div className="flex gap-2">
              <button className={btnMain} disabled={busy} onClick={() => void savePost()}>{busy ? "Đang lưu…" : form.id ? "Lưu bài" : "Đăng bài"}</button>
              <button className={btnGhost} disabled={busy} onClick={() => setForm(null)}>Huỷ</button>
            </div>
          </div>
        </div>
      )}

      {/* Đơn ứng tuyển của bài đang chọn */}
      {selPostId && (
        <div className={card}>
          <h3 className="mb-3 text-[15px] font-extrabold text-slate-800">Đơn ứng tuyển</h3>
          {apps === null ? (
            <p className="text-sm text-slate-400">Đang tải…</p>
          ) : apps.length === 0 ? (
            <p className="text-sm text-slate-400">Chưa có đơn nào cho bài này.</p>
          ) : (
            <div className="space-y-2">
              {apps.map((a) => (
                <div key={a.id} className="rounded-xl border border-[#E7ECF3] px-3 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-800">Ứng viên <span className="font-mono text-[12.5px]">{a.userId}</span></p>
                      <p className="mt-0.5 text-xs text-slate-400">{fmtTime(a.createdAt)}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${a.status === "INTERVIEWING" ? "bg-sky-100 text-sky-700" : a.status === "CLOSED" ? "bg-slate-200 text-slate-500" : "bg-amber-100 text-amber-700"}`}>
                      {APP_STATUS_VI[a.status]}
                    </span>
                  </div>
                  {openAppId === a.id && (
                    <div className="mt-2 space-y-1.5 rounded-lg bg-slate-50 px-3 py-2">
                      {a.answers.length === 0 ? (
                        <p className="text-[13px] text-slate-400">Không có câu trả lời.</p>
                      ) : (
                        a.answers.map((ans, i) => (
                          <div key={i} className="text-[13px]">
                            <span className="font-bold text-slate-600">{ans.label}: </span>
                            <span className="whitespace-pre-wrap text-slate-800">{ans.value || "—"}</span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                  {a.interviewJobStatus === "FAILED" && a.interviewError && (
                    <p className="mt-2 rounded-lg bg-red-50 px-2 py-1.5 text-xs font-medium text-red-600">Mở ticket lỗi: {a.interviewError}</p>
                  )}
                  {a.status === "INTERVIEWING" && a.ticketChannelId && (
                    <p className="mt-2 text-xs text-slate-400">Kênh phỏng vấn: <span className="font-mono">{a.ticketChannelId}</span></p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button className={btnGhost} onClick={() => setOpenAppId(openAppId === a.id ? "" : a.id)}>{openAppId === a.id ? "Thu gọn" : "Xem chi tiết"}</button>
                    {a.status === "PENDING" && a.interviewJobStatus !== "PENDING" && (
                      <button className={btnMain} disabled={busy} onClick={() => void actOnApp(a, "interview")}>
                        {a.interviewJobStatus === "FAILED" ? "Thử mở ticket lại" : "Phỏng vấn — mở ticket"}
                      </button>
                    )}
                    {a.status === "PENDING" && a.interviewJobStatus === "PENDING" && (
                      <span className="rounded-lg bg-sky-50 px-3 py-2 text-[13px] font-bold text-sky-700">Đang chờ bot mở ticket…</span>
                    )}
                    {a.status !== "CLOSED" && (
                      <button className={btnGhost} disabled={busy} onClick={() => void actOnApp(a, "close")}>Đóng đơn</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

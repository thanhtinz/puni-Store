"use client";

import { useCallback, useEffect, useState } from "react";
import { MINIAPP_CARD } from "./activity-app";
import { toast } from "@/components/toast";

/**
 * Mục TUYỂN DỤNG trong Mini App người dùng (Tín lệnh 2026-11-30):
 * danh sách bài ĐANG TUYỂN -> bấm vào đọc bài viết (HTML đã
 * sanitize phía server) -> điền form theo đúng câu hỏi của bài ở
 * ngay bên dưới -> Gửi. Sau khi gửi, hiện trạng thái đơn của chính
 * khách (chờ duyệt / được mời phỏng vấn kèm hướng dẫn vào kênh
 * ticket / đã đóng). Mọi API /api/activity/user/recruitment* khoá
 * theo phiên — component không gửi định danh nào của mình.
 */

type Api = (path: string, opts?: RequestInit) => Promise<any>;

const BRAND = "rgb(56,102,204)";
const INK = "#16233B";
const MUTED = "#8A97AC";

interface PostListItem { id: string; title: string; createdAt: string; myStatus: "PENDING" | "INTERVIEWING" | "CLOSED" | null }
interface Question { key: string; label: string; type: "text" | "textarea"; required: boolean }
interface PostDetail {
  id: string; title: string; contentHtml: string; questions: Question[];
  status: "OPEN" | "CLOSED"; createdAt: string;
  myApplication: {
    status: "PENDING" | "INTERVIEWING" | "CLOSED";
    ticketChannelId: string | null;
    answers: { key: string; label: string; value: string }[];
    createdAt: string;
  } | null;
}

const dt = (iso: string) => new Date(iso).toLocaleString("vi-VN", { hour12: false, timeZone: "Asia/Ho_Chi_Minh" });

const MY_STATUS_META: Record<string, { label: string; bg: string; color: string }> = {
  PENDING: { label: "Đã gửi — chờ duyệt", bg: "#FEF3D8", color: "#9A6B0F" },
  INTERVIEWING: { label: "Được mời phỏng vấn", bg: "#E4ECFC", color: "rgb(56,102,204)" },
  CLOSED: { label: "Đơn đã đóng", bg: "#EEF1F6", color: "#5B6B82" },
};

const APPLY_ERROR_TEXT: Record<string, string> = {
  closed: "Bài tuyển dụng này đã đóng — không nhận thêm đơn.",
  not_found: "Không tìm thấy bài tuyển dụng.",
  not_ready: "Hệ tuyển dụng chưa sẵn sàng — thử lại sau ít phút nhé.",
};

function LoadingCard() {
  return (
    <section className={`${MINIAPP_CARD} flex items-center gap-3 p-5`}>
      <span className="inline-block h-5 w-5 animate-spin rounded-full border-[3px] border-slate-200" style={{ borderTopColor: BRAND }} />
      <p className="text-sm font-semibold text-slate-700">Đang tải…</p>
    </section>
  );
}

/** CSS cho nội dung bài viết (HTML đã sanitize) — cùng bộ với trình
 *  soạn thảo phía admin để bài đọc lên đúng định dạng đã soạn. */
const ARTICLE_CSS = `
  .recruit-article { font-size: 14.5px; line-height: 1.65; color: #334155; word-break: break-word; }
  .recruit-article h1 { font-size: 1.35rem; font-weight: 800; color: #16233B; margin: 0.7em 0 0.35em; }
  .recruit-article h2 { font-size: 1.2rem; font-weight: 800; color: #16233B; margin: 0.7em 0 0.35em; }
  .recruit-article h3, .recruit-article h4, .recruit-article h5, .recruit-article h6 { font-size: 1.05rem; font-weight: 700; color: #16233B; margin: 0.6em 0 0.3em; }
  .recruit-article p { margin: 0.45em 0; }
  .recruit-article ul { list-style: disc; padding-left: 1.4em; margin: 0.45em 0; }
  .recruit-article ol { list-style: decimal; padding-left: 1.4em; margin: 0.45em 0; }
  .recruit-article li { margin: 0.2em 0; }
  .recruit-article blockquote { border-left: 3px solid #D8E0EC; padding-left: 0.8em; color: #64748B; margin: 0.5em 0; }
  .recruit-article a { color: rgb(56,102,204); text-decoration: underline; }
  .recruit-article img { max-width: 100%; height: auto; border-radius: 10px; }
  .recruit-article table { border-collapse: collapse; width: 100%; margin: 0.5em 0; font-size: 13.5px; }
  .recruit-article td, .recruit-article th { border: 1px solid #E7ECF3; padding: 6px 8px; text-align: left; }
  .recruit-article hr { border: none; border-top: 1px solid #E7ECF3; margin: 0.8em 0; }
`;

export default function RecruitmentView({ api }: { api: Api }) {
  const [posts, setPosts] = useState<PostListItem[] | null>(null);
  const [listErr, setListErr] = useState("");
  const [openId, setOpenId] = useState<string>("");

  const loadList = useCallback(async () => {
    try {
      const d = await api("/api/activity/user/recruitment");
      setPosts(d.posts as PostListItem[]);
      setListErr("");
    } catch {
      setListErr("Không tải được danh sách tuyển dụng — thử lại sau nhé.");
      setPosts([]);
    }
  }, [api]);

  useEffect(() => { void loadList(); }, [loadList]);

  if (openId) {
    return <RecruitmentDetail api={api} postId={openId} onBack={() => { setOpenId(""); void loadList(); }} />;
  }
  if (posts === null) return <LoadingCard />;
  return (
    <div className="space-y-4">
      <section className={`${MINIAPP_CARD} p-5`}>
        <h3 className="text-[17px] font-extrabold leading-6" style={{ color: INK }}>Tuyển dụng</h3>
        <p className="mt-1 text-[13px] leading-5 text-slate-500">Các vị trí shop đang tuyển — bấm vào bài để đọc chi tiết và nộp đơn ngay tại đây.</p>
      </section>
      {listErr && (
        <section className={`${MINIAPP_CARD} p-5`}>
          <p className="text-[13.5px] font-semibold text-[#B3261E]">{listErr}</p>
        </section>
      )}
      {posts.length === 0 && !listErr ? (
        <section className={`${MINIAPP_CARD} p-5`}>
          <p className="text-sm font-bold text-slate-800">Hiện chưa có vị trí nào đang tuyển</p>
          <p className="mt-2 text-[13px] leading-5 text-slate-500">Khi shop mở đợt tuyển mới, bài tuyển sẽ hiện tại đây.</p>
        </section>
      ) : (
        posts.map((p) => {
          const meta = p.myStatus ? MY_STATUS_META[p.myStatus] : null;
          return (
            <button key={p.id} onClick={() => setOpenId(p.id)} className={`${MINIAPP_CARD} block w-full p-5 text-left`}>
              <div className="flex items-start justify-between gap-3">
                <h4 className="min-w-0 text-[15.5px] font-extrabold leading-6" style={{ color: INK }}>{p.title}</h4>
                {meta && (
                  <span className="shrink-0 rounded-full px-2 py-[3px] text-[10.5px] font-bold" style={{ background: meta.bg, color: meta.color }}>{meta.label}</span>
                )}
              </div>
              <p className="mt-1.5 text-xs" style={{ color: MUTED }}>Đăng ngày {dt(p.createdAt)}</p>
              <p className="mt-2.5 text-[13px] font-bold" style={{ color: BRAND }}>{p.myStatus ? "Xem bài & đơn của bạn →" : "Đọc bài & ứng tuyển →"}</p>
            </button>
          );
        })
      )}
    </div>
  );
}

function RecruitmentDetail({ api, postId, onBack }: { api: Api; postId: string; onBack: () => void }) {
  const [post, setPost] = useState<PostDetail | null>(null);
  const [err, setErr] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState("");

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/activity/user/recruitment/${encodeURIComponent(postId)}`);
      setPost(d.post as PostDetail);
      setErr("");
    } catch {
      setErr("Không tải được bài tuyển dụng — thử lại sau nhé.");
    }
  }, [api, postId]);

  useEffect(() => { void load(); }, [load]);

  if (err) {
    return (
      <div>
        <BackButton onBack={onBack} />
        <section className={`${MINIAPP_CARD} mt-3 p-5`}>
          <p className="text-[13.5px] font-semibold text-[#B3261E]">{err}</p>
        </section>
      </div>
    );
  }
  if (!post) return <LoadingCard />;

  const mine = post.myApplication;
  const submit = async () => {
    if (sending) return;
    setSending(true);
    setSendErr("");
    try {
      await api(`/api/activity/user/recruitment/${encodeURIComponent(postId)}/apply`, {
        method: "POST",
        body: JSON.stringify({ answers }),
      });
      toast.success("Đã gửi đơn ứng tuyển");
      await load();
    } catch (e: any) {
      const code = String(e?.error || "");
      if (code === "missing_required") {
        setSendErr(`Bạn chưa điền mục bắt buộc: ${String(e?.data?.missingLabel || "")}`);
      } else {
        setSendErr(APPLY_ERROR_TEXT[code] || "Gửi đơn thất bại — thử lại sau nhé.");
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div>
      <BackButton onBack={onBack} />
      <section className={`${MINIAPP_CARD} mt-3 p-5`}>
        <h3 className="text-[18px] font-extrabold leading-6" style={{ color: INK }}>{post.title}</h3>
        <p className="mt-1 text-xs" style={{ color: MUTED }}>Đăng ngày {dt(post.createdAt)}{post.status === "CLOSED" ? " · Đã đóng tuyển" : ""}</p>
        <style>{ARTICLE_CSS}</style>
        <div className="recruit-article mt-3" dangerouslySetInnerHTML={{ __html: post.contentHtml }} />
      </section>

      {mine ? (
        <section className={`${MINIAPP_CARD} mt-4 p-5`}>
          <h4 className="text-[15px] font-extrabold" style={{ color: INK }}>Đơn ứng tuyển của bạn</h4>
          {mine.status === "PENDING" && (
            <p className="mt-2 rounded-xl bg-[#FEF3D8] px-3.5 py-2.5 text-[13px] font-bold leading-5 text-[#9A6B0F]">
              Đã gửi đơn — đang chờ admin duyệt. Nếu được chọn, shop sẽ mở kênh ticket phỏng vấn riêng cho bạn trong server.
            </p>
          )}
          {mine.status === "INTERVIEWING" && (
            <p className="mt-2 rounded-xl bg-[#E4ECFC] px-3.5 py-2.5 text-[13px] font-bold leading-5" style={{ color: BRAND }}>
              Bạn được mời phỏng vấn! Hãy vào kênh ticket phỏng vấn của bạn trong server Discord để trao đổi với nhân viên nhé.
            </p>
          )}
          {mine.status === "CLOSED" && (
            <p className="mt-2 rounded-xl bg-[#EEF1F6] px-3.5 py-2.5 text-[13px] font-bold leading-5 text-[#5B6B82]">
              Đơn của bạn đã đóng. Cảm ơn bạn đã quan tâm tới shop!
            </p>
          )}
          <div className="mt-3 space-y-2">
            {mine.answers.map((a, i) => (
              <div key={i} className="text-[13.5px] leading-5">
                <span className="font-bold text-slate-600">{a.label}: </span>
                <span className="whitespace-pre-wrap text-slate-800">{a.value || "—"}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs" style={{ color: MUTED }}>Gửi lúc {dt(mine.createdAt)}</p>
        </section>
      ) : post.status === "OPEN" ? (
        <section className={`${MINIAPP_CARD} mt-4 p-5`}>
          <h4 className="text-[15px] font-extrabold" style={{ color: INK }}>Đơn ứng tuyển</h4>
          <div className="mt-3 space-y-3">
            {post.questions.map((q) => (
              <div key={q.key}>
                <label className="mb-1 block text-[13px] font-bold text-slate-600">
                  {q.label}{q.required ? <span className="text-[#B3261E]"> *</span> : null}
                </label>
                {q.type === "textarea" ? (
                  <textarea
                    className="w-full rounded-lg border border-[#D8E0EC] px-3 py-2 text-sm outline-none focus:border-[#2F5BC0]"
                    rows={4}
                    value={answers[q.key] || ""}
                    onChange={(e) => setAnswers((s) => ({ ...s, [q.key]: e.target.value }))}
                  />
                ) : (
                  <input
                    className="w-full rounded-lg border border-[#D8E0EC] px-3 py-2 text-sm outline-none focus:border-[#2F5BC0]"
                    value={answers[q.key] || ""}
                    onChange={(e) => setAnswers((s) => ({ ...s, [q.key]: e.target.value }))}
                  />
                )}
              </div>
            ))}
          </div>
          {sendErr && <p className="mt-3 text-[13px] font-semibold leading-5 text-[#B3261E]">{sendErr}</p>}
          <button
            onClick={() => void submit()}
            disabled={sending}
            className="mt-4 w-full rounded-xl py-2.5 text-sm font-bold text-white disabled:opacity-60"
            style={{ background: BRAND }}
          >
            {sending ? "Đang gửi…" : "Gửi đơn ứng tuyển"}
          </button>
        </section>
      ) : null}
    </div>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button onClick={onBack} className="flex items-center gap-1 text-sm font-bold" style={{ color: BRAND }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
      Tất cả bài tuyển dụng
    </button>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Khu GÓP Ý & CHAT AI trong Mini App admin (Tín lệnh 2026-11-30):
 * - Cấu hình kênh feedback: bot đăng embed feedback theo đơn vào
 *   kênh này (để trống = feedback chỉ lưu DB, admin đọc tại đây).
 * - Chat AI khi khách @mention bot: bật/tắt, API key Gemini (lưu
 *   mã hoá phía server, form không bao giờ hiện lại key), model,
 *   prompt hệ thống.
 * - Danh sách feedback theo đơn (mới nhất trước, phân trang).
 * Dữ liệu qua /api/activity/admin/puni-store/{support-config,feedback}.
 */

type Api = (path: string, opts?: RequestInit) => Promise<any>;

interface SupportConfig {
  feedbackChannelId: string;
  leaderboardChannelId: string;
  aiChat: { enabled: boolean; model: string; systemPrompt: string; hasApiKey: boolean };
}
interface FeedbackRow {
  id: string; orderCode: string; userId: string; username: string;
  content: string; createdAt: string; posted: boolean;
  jobStatus: string | null; jobError: string | null;
}

const card = "rounded-2xl border border-[#E7ECF3] bg-white p-4 shadow-[0_2px_10px_rgba(16,24,40,0.04)]";
const inp = "w-full rounded-lg border border-[#D8E0EC] px-3 py-2 text-sm outline-none focus:border-[#2F5BC0]";
const btnMain = "rounded-lg bg-[#2F5BC0] px-3 py-2 text-sm font-bold text-white disabled:opacity-50";
const btnGhost = "rounded-lg bg-slate-100 px-3 py-2 text-[13px] font-bold text-slate-700 disabled:opacity-50";
const lbl = "mb-1 block text-[12.5px] font-bold text-slate-600";

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("vi-VN", { hour12: false });
  } catch {
    return iso;
  }
}

export default function SupportTab({ api, notify }: { api: Api; notify: (t: string, e?: boolean) => void }) {
  const [cfg, setCfg] = useState<SupportConfig | null>(null);
  const [channelId, setChannelId] = useState("");
  const [bxhChannelId, setBxhChannelId] = useState("");
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiModel, setAiModel] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiKey, setAiKey] = useState("");
  const [saving, setSaving] = useState(false);

  const [rows, setRows] = useState<FeedbackRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loadingList, setLoadingList] = useState(true);

  const loadConfig = useCallback(async () => {
    try {
      const d = await api("/api/activity/admin/puni-store/support-config");
      if (!d.ok) throw new Error(d.error || "Không tải được cấu hình.");
      const c = d.config as SupportConfig;
      setCfg(c);
      setChannelId(c.feedbackChannelId);
      setBxhChannelId(c.leaderboardChannelId);
      setAiEnabled(c.aiChat.enabled);
      setAiModel(c.aiChat.model);
      setAiPrompt(c.aiChat.systemPrompt);
      setAiKey("");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Không tải được cấu hình.", true);
    }
  }, [api, notify]);

  const loadList = useCallback(async (p: number) => {
    setLoadingList(true);
    try {
      const d = await api(`/api/activity/admin/puni-store/feedback?page=${p}`);
      if (!d.ok) throw new Error(d.error || "Không tải được danh sách feedback.");
      setRows(d.rows as FeedbackRow[]);
      setTotal(d.total as number);
      setPage(p);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Không tải được danh sách feedback.", true);
    } finally {
      setLoadingList(false);
    }
  }, [api, notify]);

  useEffect(() => { void loadConfig(); void loadList(1); }, [loadConfig, loadList]);

  const save = async () => {
    setSaving(true);
    try {
      const d = await api("/api/activity/admin/puni-store/support-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          feedbackChannelId: channelId.trim(),
          leaderboardChannelId: bxhChannelId.trim(),
          aiChat: {
            enabled: aiEnabled,
            model: aiModel.trim(),
            systemPrompt: aiPrompt,
            apiKey: aiKey.trim(),
          },
        }),
      });
      if (!d.ok) throw new Error(d.error || "Lưu cấu hình thất bại.");
      setCfg(d.config as SupportConfig);
      setAiKey("");
      notify("Đã lưu cấu hình Góp ý & Chat AI.");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Lưu cấu hình thất bại.", true);
    } finally {
      setSaving(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="mb-3 text-[15px] font-extrabold text-slate-800">Kênh feedback</div>
        <label className={lbl}>ID kênh Discord nhận feedback theo đơn</label>
        <input className={inp} value={channelId} onChange={(e) => setChannelId(e.target.value)} placeholder="Ví dụ: 1505410533938172054 — để trống = không đăng kênh" inputMode="numeric" />
        <p className="mt-2 text-[12.5px] leading-relaxed text-slate-500">
          Khách gửi feedback cho từng đơn đã giao ngay trong Mini App. Bot sẽ đăng embed (mã đơn, khách, sản phẩm, nội dung) vào kênh này.
          Để trống: feedback vẫn lưu và xem được ở danh sách bên dưới, chỉ không đăng lên kênh.
        </p>
      </div>

      <div className={card}>
        <div className="mb-3 text-[15px] font-extrabold text-slate-800">Kênh bảng xếp hạng</div>
        <label className={lbl}>ID kênh Discord đăng bảng xếp hạng chi tiêu</label>
        <input className={inp} value={bxhChannelId} onChange={(e) => setBxhChannelId(e.target.value)} placeholder="Ví dụ: 1573309313387208744 — để trống = không đăng kênh" inputMode="numeric" />
        <p className="mt-2 text-[12.5px] leading-relaxed text-slate-500">
          Bot đăng đúng 1 tin bảng xếp hạng top 10 chi tiêu vào kênh này và tự sửa tin đó khi dữ liệu thay đổi (kiểm tra mỗi 30 phút).
          Để trống: bảng xếp hạng chỉ hiện trong app /user.
        </p>
      </div>

      <div className={card}>
        <div className="mb-3 text-[15px] font-extrabold text-slate-800">Chat AI khi khách @mention bot</div>
        <label className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700">
          <input type="checkbox" checked={aiEnabled} onChange={(e) => setAiEnabled(e.target.checked)} className="h-4 w-4" />
          Bật Chat AI
        </label>
        <label className={lbl}>API Key Gemini {cfg?.aiChat.hasApiKey ? "(đã lưu — nhập mới để thay, để trống = giữ nguyên)" : "(chưa có)"}</label>
        <input className={inp} value={aiKey} onChange={(e) => setAiKey(e.target.value)} placeholder="AIza..." type="password" autoComplete="off" />
        <div className="mt-3">
          <label className={lbl}>Model (để trống = gemini-2.5-flash)</label>
          <input className={inp} value={aiModel} onChange={(e) => setAiModel(e.target.value)} placeholder="gemini-2.5-flash" />
        </div>
        <div className="mt-3">
          <label className={lbl}>Prompt hệ thống (để trống = prompt mặc định của shop)</label>
          <textarea className={inp} rows={4} value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} placeholder="Bạn là trợ lý của shop Puni Store..." />
        </div>
        <p className="mt-2 text-[12.5px] leading-relaxed text-slate-500">
          AI trả lời bằng tiếng Việt, được nạp danh sách sản phẩm + giá thật từ kho để tư vấn — không bịa giá. Mỗi khách 1 câu / 10 giây.
        </p>
      </div>

      <button className={btnMain} onClick={() => void save()} disabled={saving || !cfg}>
        {saving ? "Đang lưu..." : "Lưu cấu hình"}
      </button>

      <div className={card}>
        <div className="mb-3 flex items-center justify-between">
          <div className="text-[15px] font-extrabold text-slate-800">Feedback theo đơn ({total})</div>
          <button className={btnGhost} onClick={() => void loadList(page)} disabled={loadingList}>Tải lại</button>
        </div>
        {loadingList ? (
          <p className="text-sm text-slate-500">Đang tải...</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">Chưa có feedback nào.</p>
        ) : (
          <div className="space-y-3">
            {rows.map((r) => (
              <div key={r.id} className="rounded-xl border border-[#E7ECF3] p-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                  <span className="font-extrabold text-[#2F5BC0]">{r.orderCode}</span>
                  <span className="font-semibold text-slate-700">{r.username || r.userId}</span>
                  <span className="text-slate-400">{fmtTime(r.createdAt)}</span>
                  {r.posted ? (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11.5px] font-bold text-emerald-700">Đã đăng kênh</span>
                  ) : r.jobStatus === "FAILED" ? (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11.5px] font-bold text-red-600">Chưa đăng được</span>
                  ) : (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11.5px] font-bold text-amber-700">Chờ đăng kênh</span>
                  )}
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{r.content}</p>
                {r.jobStatus === "FAILED" && r.jobError && (
                  <p className="mt-1 text-[12px] text-red-500">Lỗi đăng kênh: {r.jobError}</p>
                )}
              </div>
            ))}
          </div>
        )}
        {totalPages > 1 && (
          <div className="mt-3 flex items-center justify-between">
            <button className={btnGhost} disabled={page <= 1 || loadingList} onClick={() => void loadList(page - 1)}>Trang trước</button>
            <span className="text-[13px] font-semibold text-slate-500">Trang {page}/{totalPages}</span>
            <button className={btnGhost} disabled={page >= totalPages || loadingList} onClick={() => void loadList(page + 1)}>Trang sau</button>
          </div>
        )}
      </div>
    </div>
  );
}

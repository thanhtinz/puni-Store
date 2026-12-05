"use client";
import { useEffect, useRef, useState } from "react";
import { postPriceToDiscordAction } from "./actions";

/**
 * Nút "ĐĂNG DISCORD" cho từng sản phẩm/bộ sưu tập/gói Boost (Tín
 * lệnh 2026-12-04): bấm -> mở ô chọn KÊNH (danh sách kênh văn bản
 * thật của server, nhóm theo danh mục — nạp sẵn từ server) ->
 * "Đăng lên kênh này" -> server action xếp job qua cầu web->bot
 * (đã gồm kiểm quyền bot ở kênh đích + chống đăng trùng) -> poll
 * trạng thái mỗi 1,5 giây, hiện tiến trình/kết quả NGAY TẠI CHỖ.
 * Trong lúc đang chạy, nút khoá để không bấm 2 lần liên tiếp.
 */

export interface PricePostGroup {
  categoryName: string | null;
  channels: { id: string; name: string }[];
}

type Phase = "idle" | "submitting" | "polling" | "done" | "failed";

const btnGhost =
  "inline-flex items-center justify-center whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50";
const btnPrimary =
  "inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-50";
const inputCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

export function PricePostButton({
  family,
  refId,
  groups,
  directoryError,
}: {
  family: "PREMIUM_BOT" | "PREMIUM_WEB" | "BOOST" | "DECOR";
  refId: string;
  groups: PricePostGroup[];
  directoryError?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [channelId, setChannelId] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, []);

  const busy = phase === "submitting" || phase === "polling";

  async function submit() {
    if (!channelId) {
      setPhase("failed");
      setMessage("Chưa chọn kênh — chọn 1 kênh trong danh sách rồi đăng lại.");
      return;
    }
    setPhase("submitting");
    setMessage("Đang kiểm tra kênh + quyền của bot và xếp lệnh đăng…");
    const r = await postPriceToDiscordAction(family, refId, channelId);
    if (!r.ok || !r.jobId) {
      setPhase("failed");
      setMessage(r.error || "Không xếp được lệnh đăng — thử lại sau.");
      return;
    }
    setPhase("polling");
    setMessage(`Đã xếp hàng đăng vào kênh #${r.channelName || ""} — bot sẽ đăng trong ít giây…`);
    let tries = 0;
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(async () => {
      tries += 1;
      try {
        const res = await fetch(`/api/dash/price-post?id=${encodeURIComponent(r.jobId!)}`, { cache: "no-store" });
        const data = await res.json().catch(() => null);
        if (data?.ok && data.state === "done") {
          if (timer.current) clearInterval(timer.current);
          setPhase("done");
          setMessage(data.message || "Đã đăng lên Discord.");
        } else if (data?.ok && data.state === "failed") {
          if (timer.current) clearInterval(timer.current);
          setPhase("failed");
          setMessage(data.message || "Bot chưa đăng được — xem lỗi rồi thử lại.");
        } else if (tries >= 80) {
          if (timer.current) clearInterval(timer.current);
          setPhase("failed");
          setMessage("Bot chưa phản hồi sau 2 phút — kiểm tra bot có đang chạy không rồi đăng lại.");
        }
      } catch {
        // Lỗi mạng thoáng qua khi poll: bỏ qua, chờ lượt kế tiếp.
      }
    }, 1500);
  }

  if (!open) {
    return (
      <button type="button" className={btnGhost} onClick={() => setOpen(true)}>
        Đăng Discord
      </button>
    );
  }

  return (
    <div className="w-full rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
      <div className="text-[13px] font-semibold text-slate-700">
        Đăng giá lên Discord — tin Components V2 kèm nút &quot;Mua Hàng&quot; sang kênh ticket
      </div>
      {directoryError ? (
        <p className="mt-2 text-sm font-medium text-amber-700">{directoryError}</p>
      ) : (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <div className="min-w-52 flex-1">
            <label className="mb-1 block text-[13px] font-semibold text-slate-600">Kênh đăng</label>
            <select
              className={inputCls}
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              disabled={busy}
            >
              <option value="">— Chọn kênh —</option>
              {groups.map((g, i) => (
                <optgroup key={i} label={g.categoryName || "Không thuộc danh mục"}>
                  {g.channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      #{c.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <button type="button" className={btnPrimary} onClick={submit} disabled={busy}>
            {phase === "submitting" ? "Đang xếp hàng…" : phase === "polling" ? "Đang chờ bot đăng…" : "Đăng lên kênh này"}
          </button>
          <button
            type="button"
            className={btnGhost}
            onClick={() => setOpen(false)}
            disabled={busy}
          >
            Đóng
          </button>
        </div>
      )}
      {message && (
        <p
          className={`mt-2 text-sm font-medium ${
            phase === "done" ? "text-emerald-700" : phase === "failed" ? "text-red-600" : "text-slate-600"
          }`}
          role="status"
        >
          {message}
        </p>
      )}
    </div>
  );
}

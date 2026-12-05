"use client";
import { useState } from "react";
import { useLang } from "@/components/lang";

/** Form nhập mã bước 2 đăng nhập: gửi mã lên /api/auth/2fa/verify,
 *  đúng mã thì server tạo phiên và trả URL đích để chuyển trang.
 *  `next` (trang đích khách hướng tới trước khi bị chặn đăng nhập)
 *  được gửi kèm để server ưu tiên đưa về đúng trang đó. */
export function TwofaVerifyForm({ next }: { next?: string }) {
  const { t } = useLang();
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/auth/2fa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim(), next: next || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok && data.redirect) {
        window.location.href = data.redirect;
        return;
      }
      // Lỗi từ API là chuỗi tiếng Việt gốc trong từ điển -> dịch qua t() theo ngôn ngữ đang chọn, không hiện nguyên văn.
      setErr(data.error ? t(data.error) : t("Mã xác thực không đúng, thử lại"));
    } catch {
      setErr(t("Không kết nối được máy chủ, thử lại"));
    }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {err ? <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{err}</div> : null}
      <div>
        <label className="lbl">{t("Mã xác thực 6 số hoặc mã dự phòng")}</label>
        <input
          className="inp border-slate-200 bg-slate-100 text-center font-mono text-lg tracking-[0.3em] focus:bg-white"
          name="code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          required
          autoComplete="one-time-code"
          inputMode="text"
          placeholder="123456"
          autoFocus
        />
      </div>
      <button className="btn-primary w-full !py-3" disabled={busy}>{busy ? t("Đang kiểm tra...") : t("Xác nhận đăng nhập")}</button>
    </form>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import ActivityApp, { MINIAPP_BG, MINIAPP_CARD, MINIAPP_FONT, MINIAPP_TOP_SAFE, MiniAppHeader, type ActivityProfile } from "./activity-app";

/**
 * Vỏ Mini App Discord — khởi động + xác thực. Từ 2026-11-28 Mini
 * App CHỈ DÀNH CHO ADMIN (mở bằng lệnh /admin trên bot): vỏ này
 * đổi code OAuth lấy phiên rồi trao token + hồ sơ cho ActivityApp
 * (activity-app.tsx) — admin vào khu quản trị, người thường chỉ
 * thấy màn không-có-quyền.
 *
 * Luồng trong Discord: nạp Embedded App SDK (import động để SSR
 * không đụng window) → patchUrlMappings → ready() → authorize
 * (scope identify, lấy code một lần) → POST /api/activity/token
 * (server đổi code + tự xác thực danh tính) → GET /api/activity/me
 * bằng phiên vừa cấp.
 *
 * Ngoài Discord (mở thẳng bằng trình duyệt): ready() không bao
 * giờ bắt tay được → sau thời gian chờ, trang chuyển sang màn
 * CHẨN ĐOÁN liệt kê các điểm kiểm (host, iframe, instance_id,
 * API sống hay không) thay vì treo/trắng.
 */

const CLIENT_ID = "1505026090534568027";
const READY_TIMEOUT_MS = 6000;

type Profile = ActivityProfile;

type Check = { label: string; value: string; ok: boolean | null };

type State =
  | { kind: "boot"; step: string }
  | { kind: "done"; token: string; profile: Profile }
  | { kind: "outside"; checks: Check[] }
  | { kind: "error"; title: string; detail: string };

/* Icon SVG: chép nguyên văn path của bộ I dùng chung toàn web
 * (src/components/ui.tsx) — cùng cách flash.tsx đã làm, không
 * import trực tiếp bộ I (module đó tạo JSX ở tầng
 * module, chỉ nạp được trong Next). */
function Ic({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d={d} />
    </svg>
  );
}
const IC_ALERT = "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h16.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01";
const IC_INFO = "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM12 16v-4M12 8h.01";

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(label)), ms)),
  ]);
}

export default function ActivityShell() {
  const [state, setState] = useState<State>({ kind: "boot", step: "Đang khởi động…" });
  const ran = useRef(false);
  const doneRef = useRef<{ token: string; profile: Profile } | null>(null);
  const rechecking = useRef(false);
  const lastRecheckAt = useRef(0);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Discord GIỮ SỐNG iframe Activity: mở lại app bằng lệnh khác
   * (/user khi đang ở mặt admin, hoặc ngược lại) thường KHÔNG nạp
   * lại trang — SPA cũ giữ nguyên bề mặt của lần mở trước (sự cố
   * Tín báo 2026-11-30: vào app bằng /user vẫn hiện admin). Khi
   * app hiện trở lại (visibilitychange/focus), vỏ hỏi lại /me
   * bằng phiên hiện tại: server báo pendingTarget khi có launch
   * intent MỚI ghi sau lúc phiên được tạo -> nạp lại trang để
   * bootstrap mới tiêu thụ intent đó và vào đúng mặt. */
  useEffect(() => {
    const recheck = async () => {
      const cur = doneRef.current;
      if (!cur || rechecking.current) return;
      if (Date.now() - lastRecheckAt.current < 10_000) return;
      rechecking.current = true;
      lastRecheckAt.current = Date.now();
      try {
        const res = await fetch("/api/activity/me", {
          headers: { Accept: "application/json", Authorization: `Bearer ${cur.token}` },
        });
        const data: any = await res.json().catch(() => null);
        if (res.ok && data?.ok && data.profile?.pendingTarget) {
          window.location.reload();
        }
      } catch { /* mạng chập chờn — bỏ qua, lần hiện lại sau kiểm tiếp */ }
      rechecking.current = false;
    };
    const onVisible = () => { if (document.visibilityState === "visible") void recheck(); };
    const onFocus = () => { void recheck(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  async function run() {
    const qs = new URLSearchParams(window.location.search);
    const inIframe = window.self !== window.top;
    const host = window.location.hostname;
    const hasInstance = qs.has("instance_id");
    const hasFrame = qs.has("frame_id");

    let apiStatus = "chưa kiểm";
    try {
      const r = await fetch("/api/activity/me", { headers: { Accept: "application/json" } });
      apiStatus = `HTTP ${r.status}${r.status === 401 ? " (chưa có phiên — đúng kỳ vọng)" : ""}`;
    } catch {
      apiStatus = "không gọi được";
    }

    const outsideChecks: Check[] = [
      { label: "Host đang nạp", value: host, ok: null },
      { label: "Nằm trong iframe", value: inIframe ? "Có" : "Không", ok: inIframe },
      { label: "Tham số instance_id", value: hasInstance ? "Có" : "Không", ok: hasInstance },
      { label: "Tham số frame_id", value: hasFrame ? "Có" : "Không", ok: hasFrame },
      { label: "API /api/activity/me", value: apiStatus, ok: null },
    ];

    // SDK của Discord ĐÒI tham số frame_id trên URL ngay lúc khởi
    // tạo (thiếu là constructor ném lỗi "frame_id query param is
    // not defined" — đã đo thật khi mở trang bằng trình duyệt
    // thường). Discord luôn gắn frame_id khi nạp iframe Activity
    // nên: không có frame_id = chắc chắn đang ở ngoài Discord →
    // hiện màn chẩn đoán, không chạm vào SDK.
    if (!hasFrame) {
      setState({ kind: "outside", checks: [...outsideChecks, { label: "Discord SDK", value: "Không khởi tạo — thiếu frame_id (đúng như ngoài Discord)", ok: false }] });
      return;
    }

    let sdk: any;
    try {
      setState({ kind: "boot", step: "Đang nạp Discord SDK…" });
      const { DiscordSDK, patchUrlMappings } = await import("@discord/embedded-app-sdk");
      try {
        patchUrlMappings([{ prefix: "/api", target: "bntshop.com" }]);
      } catch { /* vá URL là lớp dự phòng — lỗi ở đây không chặn luồng chính */ }
      // Constructor của SDK đọc một loạt tham số từ URL (frame_id,
      // platform, instance_id...) và NÉM LỖI nếu thiếu — URL do
      // Discord nạp thật luôn đủ; thiếu param = đang ở ngoài
      // Discord (hoặc URL bị chép dở) → về màn chẩn đoán.
      sdk = new DiscordSDK(CLIENT_ID);
    } catch (e: any) {
      setState({ kind: "outside", checks: [...outsideChecks, { label: "Discord SDK", value: `Không khởi tạo được: ${String(e?.message || e).slice(0, 120)}`, ok: false }] });
      return;
    }

    try {

      setState({ kind: "boot", step: "Đang bắt tay với Discord (ready)…" });
      try {
        await withTimeout(sdk.ready(), READY_TIMEOUT_MS, "ready-timeout");
      } catch {
        // Không bắt tay được = gần như chắc chắn đang mở ngoài
        // Discord (không có client cha trả lời postMessage).
        setState({ kind: "outside", checks: [...outsideChecks, { label: "SDK ready()", value: `Không bắt tay được sau ${READY_TIMEOUT_MS / 1000} giây`, ok: false }] });
        return;
      }

      setState({ kind: "boot", step: "Đang xin quyền nhận diện (authorize)…" });
      let code = "";
      try {
        const auth = await sdk.commands.authorize({
          client_id: CLIENT_ID,
          response_type: "code",
          state: crypto.randomUUID(),
          scope: ["identify"],
          prompt: "none",
        });
        code = auth.code;
      } catch {
        // Lần đầu user chưa cấp quyền, prompt "none" sẽ lỗi — thử
        // lại để Discord hiện hộp xin quyền.
        const auth = await sdk.commands.authorize({
          client_id: CLIENT_ID,
          response_type: "code",
          state: crypto.randomUUID(),
          scope: ["identify"],
        });
        code = auth.code;
      }
      if (!code) throw new Error("authorize-empty-code");

      setState({ kind: "boot", step: "Đang đổi code lấy phiên ở máy chủ…" });
      const tokenRes = await fetch("/api/activity/token", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ code }),
      });
      const tokenData: any = await tokenRes.json().catch(() => null);
      if (!tokenRes.ok || !tokenData?.ok) {
        setState({
          kind: "error",
          title: "Máy chủ không cấp được phiên",
          detail: `POST /api/activity/token → HTTP ${tokenRes.status}, lỗi: ${String(tokenData?.error || "không rõ")}. ` +
            (tokenData?.error === "not_configured"
              ? "Chưa có Client Secret của app trong cấu hình — cần dán secret ở Dashboard → Bot & Token trước."
              : "Code OAuth có thể đã hết hạn hoặc bị Discord từ chối — đóng app và mở lại từ bot trong Discord."),
        });
        return;
      }

      setState({ kind: "boot", step: "Đang đọc hồ sơ…" });
      const meRes = await fetch("/api/activity/me", {
        headers: { Accept: "application/json", Authorization: `Bearer ${tokenData.sessionToken}` },
      });
      const meData: any = await meRes.json().catch(() => null);
      if (!meRes.ok || !meData?.ok) {
        setState({ kind: "error", title: "Phiên vừa cấp không đọc lại được", detail: `GET /api/activity/me → HTTP ${meRes.status}, lỗi: ${String(meData?.error || "không rõ")}.` });
        return;
      }

      doneRef.current = {
        token: tokenData.sessionToken as string,
        profile: meData.profile as Profile,
      };
      setState({
        kind: "done",
        token: tokenData.sessionToken as string,
        profile: meData.profile as Profile,
      });
    } catch (e: any) {
      setState({ kind: "error", title: "Có lỗi khi khởi động mini app", detail: String(e?.message || e).slice(0, 300) });
    }
  }

  // Đã xác thực -> SPA quản trị (admin) hoặc màn không-có-quyền.
  if (state.kind === "done") {
    return <ActivityApp token={state.token} profile={state.profile} />;
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col px-4 py-6" style={{ background: MINIAPP_BG, fontFamily: MINIAPP_FONT, paddingTop: MINIAPP_TOP_SAFE }}>
      <header className="mb-4">
        {/* Màn tiền-xác-thực (chưa có phiên nên chưa đọc được tên
            bot động từ /api/activity/me) — hiện tên fallback
            "Puni" như luật tên bot (Tín lệnh 2026-11-28 12:43);
            vào được SPA thì header dùng botName thật từ server.
            KHÔNG truyền badge ở đây: giai đoạn này CHƯA RÕ ĐÍCH
            của lần mở (đang authorize, chưa có phiên) nên không
            được hiện nhãn admin mặc định — sự cố Tín chụp
            2026-11-30 mở bằng /user mà header đã "ADMIN" từ
            màn này. */}
        <MiniAppHeader name="Puni" sub="Mini App Discord" />
      </header>

      {state.kind === "boot" && (
        <section className={`${MINIAPP_CARD} p-5`}>
          <div className="flex items-center gap-3">
            <span className="inline-block h-5 w-5 animate-spin rounded-full border-[3px] border-slate-200" style={{ borderTopColor: "rgb(56,102,204)" }} />
            <p className="text-sm font-semibold text-slate-700">{state.step}</p>
          </div>
        </section>
      )}

      {state.kind === "outside" && (
        <section className={`${MINIAPP_CARD} p-5`}>
          <p className="flex items-center gap-2 text-sm font-bold text-slate-800"><Ic d={IC_INFO} size={16} />Trang này đang được mở NGOÀI Discord</p>
          <p className="mt-1 text-[13px] leading-5 text-slate-500">
            Đây là vỏ của Mini App — nó chỉ chạy trọn vòng khi mở từ bot trong Discord.
            Mở thẳng bằng trình duyệt thì hiện bảng chẩn đoán dưới đây (trang không lỗi — API và vỏ đều sống).
          </p>
          <ul className="mt-4 space-y-2">
            {state.checks.map((c) => (
              <li key={c.label} className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-slate-500">{c.label}</span>
                <span className={`text-right font-semibold ${c.ok === false ? "text-rose-600" : c.ok === true ? "text-emerald-600" : "text-slate-700"}`}>{c.value}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {state.kind === "error" && (
        <section className={`${MINIAPP_CARD} p-5 !ring-rose-200`}>
          <p className="flex items-center gap-2 text-sm font-bold text-rose-600"><Ic d={IC_ALERT} size={16} />{state.title}</p>
          <p className="mt-2 text-[13px] leading-5 text-slate-600">{state.detail}</p>
        </section>
      )}

      <footer className="mt-auto pt-6 text-center text-[12px] text-slate-400">
        Puni — Mini App Discord
      </footer>
    </main>
  );
}

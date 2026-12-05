import { requireDashSession } from "@/lib/discord-dash";
import { getFxSnapshot } from "@/lib/fx";
import { getLatestDashJob } from "@/lib/dash-jobs";
import { CURRENCIES, vndPerUnit } from "@/lib/money";
import { PUB_LANGS } from "@/app/pub/i18n";
import { TRANSLATE_TARGET_LANGS, translationCoverage } from "@/lib/translate";
import { DashFlash, DashHead, cardCls } from "../ui";
import { JobButton } from "../job-button";
import { startFxRefreshJobAction, startTranslateAllJobAction } from "./actions";

export const dynamic = "force-dynamic";

/**
 * NGÔN NGỮ & TIỀN TỆ (2026-12-02) — trung tâm vận hành của hệ đa
 * ngôn ngữ/đa tiền tệ: trạng thái tỉ giá (nguồn open.er-api.com,
 * tự làm mới lười mỗi giờ) + độ phủ bản dịch AI 1 lần của nội
 * dung động + nút "Dịch tất cả nội dung" và "Cập nhật tỉ giá".
 * Giá gốc luôn là VNĐ; ngôn ngữ gốc luôn là tiếng Việt — chủ shop
 * chỉ nhập 1 lần, AI dịch + hệ quy đổi lo phần còn lại.
 */
export default async function NgonNguPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const session = await requireDashSession();
  const sp = await searchParams;
  if (!session.isSuper) {
    return (
      <div>
        <DashHead title="Ngôn ngữ & Tiền tệ" desc="Trang này chỉ dành cho chủ shop." />
        <DashFlash msg={sp.msg} err={sp.err} />
      </div>
    );
  }
  const [fx, coverage, fxJob, translateJob] = await Promise.all([
    getFxSnapshot().catch(() => null),
    translationCoverage().catch(() => ({ items: 0, perLang: {} as Record<string, number> })),
    getLatestDashJob("fx_refresh").catch(() => null),
    getLatestDashJob("translate_all").catch(() => null),
  ]);
  const fetchedText = fx ? new Date(fx.fetchedAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "—";

  return (
    <div className="stack">
      <DashHead
        title="Ngôn ngữ & Tiền tệ"
        desc="Web hiển thị 15 ngôn ngữ và 15 tiền tệ. Nội dung gốc chỉ nhập bằng tiếng Việt + giá VNĐ — AI dịch 1 lần rồi lưu lại, tiền tệ quy đổi theo tỉ giá tự cập nhật."
      />
      <DashFlash msg={sp.msg} err={sp.err} />

      <div className="space-y-4">
        <div className={cardCls}>
          <h2 className="mb-1 text-sm font-bold text-slate-900">Tỉ giá quy đổi (gốc VNĐ)</h2>
          <p className="mb-3 text-xs text-slate-500">
            Nguồn: open.er-api.com — tự làm mới khi bản lưu cũ hơn 1 giờ.
            {fx ? <> Lần lấy gần nhất: <b>{fetchedText}</b>{fx.stale ? <> — <span className="font-bold text-amber-600">đang dùng bản lưu (nguồn lỗi)</span></> : null}.</> : <> Chưa lấy được tỉ giá lần nào — web tạm hiển thị giá VNĐ gốc.</>}
          </p>
          {fx ? (
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-3">
              {CURRENCIES.filter((c) => c.code !== "VND").map((c) => {
                const per = vndPerUnit(c.code, fx.rates);
                return (
                  <div key={c.code} className="flex justify-between border-b border-[#edf1f7] py-1">
                    <span className="font-semibold text-slate-600">1 {c.code}</span>
                    <span className="font-bold text-slate-900">{per ? `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(per)}đ` : "—"}</span>
                  </div>
                );
              })}
            </div>
          ) : null}
          <div className="mt-4">
            <JobButton label="Cập nhật tỉ giá ngay" start={startFxRefreshJobAction} initialJob={fxJob} primary />
          </div>
        </div>

        <div className={cardCls}>
          <h2 className="mb-1 text-sm font-bold text-slate-900">Bản dịch nội dung (AI dịch 1 lần)</h2>
          <p className="mb-3 text-xs text-slate-500">
            Tổng {coverage.items} mục nội dung động (sản phẩm, gói, bộ sưu tập, FAQ...). Bản dịch lưu theo dấu nội dung:
            nội dung tiếng Việt đổi thì chỉ dịch lại đúng mục đó. Khách xem trang mà thiếu bản dịch thì hệ tự dịch nền —
            nút dưới đây dịch sẵn toàn bộ ngay.
          </p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-3">
            {TRANSLATE_TARGET_LANGS.map((lang) => {
              const done = coverage.perLang[lang] ?? 0;
              const pct = coverage.items ? Math.round((done / coverage.items) * 100) : 0;
              return (
                <div key={lang} className="flex justify-between border-b border-[#edf1f7] py-1">
                  <span className="font-semibold text-slate-600">{PUB_LANGS.find((l) => l.code === lang)?.name ?? lang}</span>
                  <span className="font-bold text-slate-900">{done}/{coverage.items} · {pct}%</span>
                </div>
              );
            })}
          </div>
          <div className="mt-4">
            <JobButton label="Dịch tất cả nội dung" start={startTranslateAllJobAction} initialJob={translateJob} primary />
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-400">
            Dịch chạy nền kèm thanh tiến trình ngay dưới nút — bấm xong thấy ngay hệ thống đang dịch tới đâu, xong có tóm tắt tại chỗ.
          </p>
        </div>

        <div className={cardCls}>
          <h2 className="mb-1 text-sm font-bold text-slate-900">Ngôn ngữ & tiền tệ đang bật</h2>
          <p className="text-[13px] text-slate-600">
            Ngôn ngữ: {PUB_LANGS.map((l) => l.name).join(" · ")}
          </p>
          <p className="mt-1 text-[13px] text-slate-600">
            Tiền tệ: {CURRENCIES.map((c) => c.code).join(" · ")} (mặc định VND, khách tự chọn ở menu trang công khai)
          </p>
        </div>
      </div>
    </div>
  );
}

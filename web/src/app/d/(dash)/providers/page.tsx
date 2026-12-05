import { requireDashSession } from "@/lib/discord-dash";
import { getActivitySubsavrConfig } from "@/lib/activity-admin";
import { isSyncRunningFresh } from "@/lib/subsavr-progress";
import { prisma } from "@/lib/db";
import { getVeyraBalance, veyraKeyConfigured } from "@/lib/veyra-boost";
import { listRecentPuniBoostOrders } from "@/lib/puni-boost";
import { readBoostStockState, getBoostSourceCosts, type BoostStockState } from "@/lib/boost-stock";
import { getSubsavrProvider, subsavrConfigured, ssBalanceEurCents } from "@/lib/subsavr";
import { DashFlash, DashHead, btnGhost, btnPrimary, cardCls, inputCls, labelCls } from "../ui";
import {
  clearVeyraKeyAction, retryBoostOrderAction, saveSubsavrAction,
  saveVeyraKeyAction, startSyncSubsavrAction,
} from "./actions";
import { SyncProgressPanel } from "./sync-progress";

export const dynamic = "force-dynamic";

function fmtDate(d: Date | null): string {
  if (!d) return "Chưa đồng bộ lần nào";
  return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <span className="min-w-[170px] text-slate-400">{label}</span>
      <span className="font-medium text-slate-700">{children}</span>
    </div>
  );
}

/** Chữ trạng thái 1 nguồn Boost cho panel chọn nguồn tự động —
 *  suy từ trạng thái probe đã lưu + cờ usable của tầng
 *  boost-stock (không gọi provider thêm ở đây). */
function boostSourceStatusVi(months: 1 | 3, source: "veyra" | "subsavr", st: BoostStockState | null, usable: boolean): string {
  if (usable) return "Còn giao được";
  if (!st) return "Chưa có dữ liệu probe";
  const s = source === "veyra" ? st.veyra[months === 3 ? "3month" : "1month"] : st.subsavr[months === 3 ? "3m" : "1m"];
  if (!s || s.state === "unknown") return "Chưa rõ — chưa có bằng chứng còn hàng";
  if (s.state === "in") return "Bằng chứng đã cũ — chờ probe lại";
  switch (s.reason) {
    case "balance": return "Hết số dư";
    case "paused": return "Tạm ngưng";
    case "stock_0": case "out_of_stock": return "Hết stock";
    case "product_unavailable": return "Ngừng bán";
    case "hidden": return "Ẩn khỏi catalogue";
    case "not_configured": return "Chưa cấu hình";
    default: return "Hết hàng";
  }
}

const vnd = (n: number | string) => `${Number(n).toLocaleString("vi-VN")}đ`;
const dt = (s: string | null) => (s ? new Date(s).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "—");

const BOOST_STATUS_VI: Record<string, string> = {
  AWAITING_PAYMENT: "Chờ thanh toán",
  EXPIRED: "Hết hạn",
  PAID: "Đã trả — chờ boost",
  FULFILLING: "Đang boost",
  FULFILLED: "Đã boost xong",
  FAILED_PENDING: "Đã trả — CHỜ XỬ LÝ",
  CANCELED: "Đã huỷ",
};

/**
 * NGUỒN CUNG CẤP — MỘT nhà duy nhất cho cấu hình mọi nguồn hàng
 * (Tín lệnh 2026-12-01 20:10):
 *  - VEYRA (nguồn Boost): API key + trạng thái số dư + đơn
 *    boost gần nhất/chạy lại fulfil. GIÁ BOOST KHÔNG còn ở đây
 *    (Tín lệnh 2026-12-04 14:56): Boost là sản phẩm ở trang
 *    Sản phẩm & Giá với ĐÚNG 2 giá mốc (2 boost · 1/3 tháng),
 *    mọi gói tự suy tuyến tính. Tool Boost riêng (/boost) đã
 *    gỡ hẳn; kho token đã bỏ (dữ liệu giữ inert).
 *  - SUBSAVR (nguồn Decor): cấu hình + markup (chung + theo
 *    loại) + trạng thái đồng bộ — cùng lõi dùng chung với Mini
 *    App admin, không cấu hình song song.
 * Cổng thanh toán KHÔNG ở đây (đó là cổng tiền — trang riêng).
 */
export default async function DashProviders({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const session = await requireDashSession();
  const sp = await searchParams;
  if (!session.isSuper) {
    return (
      <div>
        <DashHead title="Nguồn cung cấp" desc="Trang này chỉ dành cho chủ shop." />
        <DashFlash msg={sp.msg} err={sp.err} />
      </div>
    );
  }

  const cfg = await getActivitySubsavrConfig();
  const syncRunning = isSyncRunningFresh(cfg.syncProgress, Date.now());

  const keySet = await veyraKeyConfigured().catch(() => false);
  let balance: { balance: number; currency: string } | null = null;
  let balanceErr: string | null = null;
  if (keySet) {
    try {
      balance = await getVeyraBalance();
    } catch (e) {
      balanceErr = e instanceof Error ? e.message : "Không đọc được số dư Veyra.";
    }
  }
  /* Nguồn Boost — hệ chọn nguồn tự động (2026-12-04): trạng
   * thái probe đã lưu + số dư SubSavr đọc sống, cho panel so
   * sánh giá gốc / ưu tiên nguồn ở mục Veyra bên dưới. */
  const boostState: BoostStockState | null = await readBoostStockState().catch(() => null);
  let ssBoostBalanceCents: number | null = null;
  try {
    const ssProvider = await getSubsavrProvider();
    if (subsavrConfigured(ssProvider)) {
      ssBoostBalanceCents = await ssBalanceEurCents(ssProvider);
    }
  } catch { /* panel hiện "chưa đọc được" */ }
  const [boostOrders, decorKinds] = await Promise.all([
    listRecentPuniBoostOrders(30).catch(() => []),
    prisma.premiumProduct.groupBy({
      by: ["providerKind"],
      where: { providerId: { not: null } },
      _count: { _all: true },
    }).catch(() => [] as { providerKind: string | null; _count: { _all: number } }[]),
  ]);
  // Markup riêng theo loại: gộp loại đã cấu hình + loại có thật
  // trong catalog decor (chưa có markup riêng vẫn hiện ô nhập).
  const markupTypes: { slug: string; value: string }[] = Object.entries(cfg.markupByType).map(([slug, value]) => ({ slug, value: String(value) }));
  for (const g of decorKinds) {
    const kind = (g.providerKind || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (kind && !markupTypes.some((t) => t.slug === kind)) markupTypes.push({ slug: kind, value: "" });
  }
  markupTypes.sort((a, b) => a.slug.localeCompare(b.slug));

  return (
    <div className="stack">
      <DashHead title="Nguồn cung cấp" desc="Mọi cấu hình nguồn hàng nằm ở đây: Veyra (Boost) + SubSavr (Decor) — chỉ khoá, số dư và fulfil. Giá Boost (2 giá mốc) cấu hình ở phần Quản lý gói của Boost (mở từ trang Sản phẩm). Cổng thanh toán là trang riêng (cổng tiền, không phải nguồn hàng)." />
      <DashFlash msg={sp.msg} err={sp.err} />
      <nav className="flex flex-wrap gap-2 text-sm font-semibold">
        <a href="#veyra" className={btnGhost}>1 · Veyra — Boost</a>
        <a href="#subsavr" className={btnGhost}>2 · SubSavr — Decor</a>
      </nav>

      {/* ============ VEYRA ============ */}
      <section id="veyra" className="space-y-4">
        <div className={`${cardCls}`}>
          <h2 className="mb-3 text-sm font-bold text-slate-900">1 · Veyra — trạng thái nguồn Boost</h2>
          <div className="space-y-1.5 text-sm">
            <Row label="API key">{keySet ? "Đã cấu hình" : "Chưa có key — đơn boost không fulfil được"}</Row>
            <Row label="Số dư Veyra">
              {balance ? `${balance.balance.toFixed(2)} ${balance.currency}` : balanceErr ? `Chưa đọc được (${balanceErr})` : "—"}
            </Row>
            <Row label="Watermark">
              Đơn boost tạo qua Veyra luôn bật watermark theo hồ sơ Veyra của shop (cấu hình watermark nằm trong cổng Veyra, không đặt ở đây).
            </Row>
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-400">
            Fulfil đơn boost trên web: hệ thống TỰ CHỌN NGUỒN theo giá gốc (xem panel ngay dưới) —
            nguồn rẻ nhất còn giao được gánh trước, hết stock/thiếu số dư thì phần còn lại tự
            chuyển qua nguồn kế tiếp (lõi puni-boost). KHO TOKEN ĐÃ BỎ
            (2026-12-02): shop không còn dùng kho — dữ liệu token cũ vẫn giữ nguyên trong DB, không
            bề mặt nào đọc/ghi nữa.
          </p>
        </div>

        <div className={cardCls}>
          <h2 className="mb-3 text-sm font-bold text-slate-900">Nguồn Boost — chọn nguồn tự động theo giá gốc</h2>
          <div className="space-y-4 text-sm">
            {([1, 3] as const).map((months) => {
              const costs = getBoostSourceCosts(months, boostState);
              const ranked = [...costs].sort((a, b) => {
                const ca = a.unitCostEurCentsPer2 ?? 0;
                const cb = b.unitCostEurCentsPer2 ?? 0;
                if (ca !== cb) return ca - cb;
                return a.source === "subsavr" ? -1 : 1;
              });
              const priority = ranked.find((c) => c.usable) ?? null;
              return (
                <div key={months}>
                  <div className="mb-1.5 font-semibold text-slate-700">Boost {months} tháng</div>
                  <div className="space-y-1.5">
                    {ranked.map((c) => (
                      <Row key={c.source} label={c.source === "subsavr" ? "SubSavr" : "Veyra"}>
                        Giá gốc: {c.unitCostEurCentsPer2 != null ? `€${(c.unitCostEurCentsPer2 / 100).toFixed(2)}/2 boost` : "chưa rõ"}
                        {" · Số dư: "}
                        {c.source === "veyra"
                          ? (balance ? `€${balance.balance.toFixed(2)}` : "chưa đọc được")
                          : (ssBoostBalanceCents != null ? `€${(ssBoostBalanceCents / 100).toFixed(2)}` : "chưa đọc được")}
                        {" · Trạng thái: "}
                        {boostSourceStatusVi(months, c.source, boostState, c.usable)}
                        {c.capacityBoosts != null ? ` · Giao được ~${c.capacityBoosts} boost` : ""}
                        {priority && priority.source === c.source ? (
                          <> · <span className="font-bold text-emerald-600">ĐANG ƯU TIÊN</span></>
                        ) : ""}
                      </Row>
                    ))}
                  </div>
                  {!priority && (
                    <p className="mt-1 text-xs font-semibold text-red-500">
                      Không nguồn nào giao được — cổng bán đang chặn &quot;Tạm hết hàng&quot; cho gói {months} tháng.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-400">
            Mỗi đơn boost tự chạy qua nguồn RẺ NHẤT còn giao được; nguồn ưu tiên hết
            stock/thiếu số dư giữa chừng thì phần còn lại tự chuyển nguồn kế tiếp, kết quả
            chưa rõ thì dừng ở xử lý tay (không giao trùng). Giá SubSavr đọc SỐNG từ
            catalogue của họ mỗi lần probe (10 phút); Veyra không có endpoint giá —
            €0,32 (1 tháng) / €0,82 (3 tháng) mỗi token (2 boost) là bảng giá cố định theo
            tài liệu Veyra, đối chiếu qua unit_price trong response tạo đơn. Probe gần
            nhất: {boostState ? dt(new Date(boostState.refreshedAt).toISOString()) : "chưa có"}.
          </p>
        </div>

        <div className={cardCls}>
          <h2 className="mb-3 text-sm font-bold text-slate-900">Cấu hình Veyra — API key</h2>
          <form action={saveVeyraKeyAction} className="grid gap-3">
            <div>
              <label className={labelCls} htmlFor="veyra_api_key">API key Veyra {keySet ? "(đã có key — nhập key mới để thay)" : "(chưa có key)"}</label>
              <input id="veyra_api_key" name="veyra_api_key" type="password" autoComplete="off" className={inputCls} placeholder={keySet ? "•••••••• (đã cấu hình)" : "Dán API key Veyra vào đây"} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={btnPrimary}>Lưu API key</button>
            </div>
          </form>
          {keySet && (
            <form action={clearVeyraKeyAction} className="mt-3">
              <button type="submit" className={btnGhost}>Xoá API key</button>
            </form>
          )}
          <p className="mt-3 text-xs leading-5 text-slate-400">API key là bí mật: lưu mã hoá, chỉ ghi khi nhập mới, không bao giờ hiển thị lại.</p>
        </div>

        <div className={`${cardCls} space-y-5`}>
          <div>
            <h2 className="text-base font-bold text-slate-900">Đơn Boost & fulfil (nguồn Veyra)</h2>
            <p className="mt-1 text-sm text-slate-500">
              Giá bán Boost KHÔNG đặt ở đây nữa: giá gói Boost đặt ở phần{" "}
              <a href="/tinklh/goi?sp=boost" className="font-semibold text-brand-700 underline">Quản lý gói của Boost</a>{" "}
              (mở từ trang Sản phẩm → dòng Boost Discord → Quản lý gói)
              với đúng 2 giá mốc (2 boost · 1 tháng / 3 tháng), mọi gói 2–200 boost tự suy tuyến tính.
              Khách trả tiền xong web tự fulfil qua Veyra; đơn lỗi/không rõ kết quả chuyển &quot;Đã trả — CHỜ XỬ LÝ&quot; để xử lý
              tay, tiền của khách không mất.
            </p>
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-slate-700">Đơn Boost gần nhất</h3>
            {boostOrders.length === 0 ? (
              <p className="text-sm text-slate-500">Chưa có đơn Boost nào từ web.</p>
            ) : (
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr>
                    <th>Mã</th><th>Khách</th><th>Gói</th>
                    <th>Giá</th><th>Trạng thái</th><th>Tạo lúc</th><th />
                  </tr></thead>
                  <tbody>
                    {boostOrders.map((o) => (
                      <tr key={o.code}>
                        <td className="pr-3 font-mono font-semibold">{o.code}</td>
                        <td className="pr-3">{o.username}</td>
                        <td className="pr-3">{o.packageName}</td>
                        <td className="pr-3">{vnd(o.priceVnd)}</td>
                        <td className="pr-3">
                          <span className={`badge ${o.status === "FAILED_PENDING" ? "red" : o.status === "FULFILLED" ? "green" : o.status === "FULFILLING" || o.status === "PAID" ? "blue" : o.status === "AWAITING_PAYMENT" ? "amber" : "gray"}`}><i />{BOOST_STATUS_VI[o.status] || o.status}</span>
                          {o.error ? <div className="max-w-64 text-xs text-red-500">{o.error}</div> : null}
                        </td>
                        <td className="pr-3">{dt(o.createdAt)}</td>
                        <td>
                          {o.status === "FAILED_PENDING" && (
                            <form action={retryBoostOrderAction}>
                              <input type="hidden" name="code" value={o.code} />
                              <button className={btnGhost}>Chạy lại</button>
                            </form>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ============ SUBSAVR ============ */}
      <section id="subsavr" className="space-y-4">
        <div className={`${cardCls}`}>
          <h2 className="mb-3 text-sm font-bold text-slate-900">2 · SubSavr — trạng thái nguồn Decor</h2>
          <div className="space-y-1.5 text-sm">
            <Row label="Trạng thái bán / đồng bộ">{cfg.enabled ? "ĐANG BẬT" : "Đang tắt"}</Row>
            <Row label="API key">{cfg.apiKeySet ? "Đã cấu hình" : "Chưa có key — Trang trí đang trống"}</Row>
            <Row label="URL API đang dùng">{cfg.effectiveApiUrl}</Row>
            <Row label="Số dư tài khoản nguồn">
              {cfg.status.balanceEurCents != null
                ? `${(cfg.status.balanceEurCents / 100).toFixed(2)} €`
                : cfg.status.balanceError
                  ? `Chưa đọc được (${cfg.status.balanceError})`
                  : "—"}
            </Row>
            <Row label="Đồng bộ gần nhất">{fmtDate(cfg.status.lastSyncAt)}</Row>
            <Row label="Catalog đã đồng bộ">{cfg.status.productCount} sản phẩm • {cfg.status.variantCount} gói</Row>
            <Row label="Webhook secret">{cfg.webhookSecretSet ? "Đã cấu hình" : "Chưa cấu hình"}</Row>
          </div>
          <form action={startSyncSubsavrAction} className="mt-4">
            <button type="submit" disabled={syncRunning} className={`${btnGhost} disabled:cursor-not-allowed disabled:opacity-50`}>
              {syncRunning ? "Đang đồng bộ…" : "Đồng bộ ngay"}
            </button>
          </form>
          <SyncProgressPanel progress={cfg.syncProgress} polling={syncRunning} />
          <p className="mt-3 text-xs leading-5 text-slate-400">
            Đồng bộ kéo catalog SubSavr về khu Trang trí — chạy nền kèm thanh tiến trình ở trên, xong có thông báo tóm tắt. Đang chạy thì nút bị khoá và server cũng từ chối phiên thứ hai. Chưa có API key thì nút này báo “Chưa cấu hình SubSavr” và không tạo dữ liệu gì.
          </p>
        </div>

        <div className={cardCls}>
          <h2 className="mb-3 text-sm font-bold text-slate-900">Cấu hình SubSavr + markup Decor</h2>
          <form action={saveSubsavrAction} className="grid gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <span className="tk-sw"><input type="checkbox" name="subsavr_enabled" defaultChecked={cfg.enabled} /><i /></span>
              Bật bán + đồng bộ SubSavr
            </label>
            <div>
              <label className={labelCls} htmlFor="subsavr_api_url">URL API SubSavr (để trống = dùng mặc định)</label>
              <input id="subsavr_api_url" name="subsavr_api_url" className={inputCls} defaultValue={cfg.apiUrl} placeholder={cfg.defaultApiUrl} autoComplete="off" />
            </div>
            <div>
              <label className={labelCls} htmlFor="subsavr_api_key">API key {cfg.apiKeySet ? "(đã có key — để trống = giữ nguyên)" : "(chưa có key)"}</label>
              <input id="subsavr_api_key" name="subsavr_api_key" type="password" autoComplete="off" className={inputCls} placeholder={cfg.apiKeySet ? "•••••••• (đã cấu hình)" : "Dán API key SubSavr vào đây"} />
            </div>
            <div>
              <label className={labelCls} htmlFor="subsavr_markup_percent">Markup chung (%) — giá bán Decor = giá nguồn × (1 + markup), làm tròn hàng nghìn (lẻ ≥ 600đ tròn lên)</label>
              <input id="subsavr_markup_percent" name="subsavr_markup_percent" className={inputCls} defaultValue={cfg.markupPercent} placeholder="0" inputMode="decimal" />
            </div>
            {markupTypes.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {markupTypes.map((t) => (
                  <div key={t.slug}>
                    <label className={labelCls}>Markup loại: {t.slug} (%)</label>
                    <input name={`markup_type_${t.slug}`} inputMode="decimal" defaultValue={t.value} className={inputCls} placeholder="Trống = dùng % chung" />
                  </div>
                ))}
              </div>
            )}
            <div>
              <label className={labelCls} htmlFor="subsavr_webhook_secret">Webhook secret {cfg.webhookSecretSet ? "(đã cấu hình — để trống = giữ nguyên)" : "(chưa cấu hình)"}</label>
              <input id="subsavr_webhook_secret" name="subsavr_webhook_secret" type="password" autoComplete="off" className={inputCls} placeholder={cfg.webhookSecretSet ? "•••••••• (đã cấu hình)" : "Dán webhook secret vào đây"} />
            </div>
            <div>
              <button type="submit" className={btnPrimary}>Lưu cấu hình SubSavr</button>
            </div>
          </form>
          <p className="mt-3 text-xs leading-5 text-slate-400">
            API key và webhook secret là bí mật: chỉ ghi, không bao giờ hiển thị lại ở bất kỳ đâu. Đổi markup chỉ đổi giá bán cho đơn mới — đơn đã tạo giữ giá cũ.
          </p>
        </div>
      </section>
    </div>
  );
}

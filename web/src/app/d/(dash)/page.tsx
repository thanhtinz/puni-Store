import Link from "next/link";
import { getSettings } from "@/lib/settings";
import { requireDashSession, parseDashAdmins, DASH_SUPER_ADMIN_ID } from "@/lib/discord-dash";
import { getActivitySubsavrConfig } from "@/lib/activity-admin";
import { getDashHomeStats, type DashDayBucket } from "@/lib/discord-dash-stats";
import { vnd, num, PRE_STATUS } from "@/lib/format";
import { I } from "@/components/ui";
import { DashFlash, DashHead, StatCard, cardCls } from "./ui";

export const dynamic = "force-dynamic";

function fmtDate(d: Date | string | null): string {
  if (!d) return "—";
  const dt = typeof d === "string" ? new Date(d) : d;
  return isNaN(dt.getTime()) ? "—" : dt.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

function fmtTime(d: Date): string {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function StatusPill({ ok, okText, badText }: { ok: boolean; okText: string; badText: string }) {
  return (
    <span className={`badge ${ok ? "green" : "red"}`}>
      <i />
      {ok ? okText : badText}
    </span>
  );
}

function AreaCard({ href, title, children }: { href: string; title: string; children: React.ReactNode }) {
  return (
    <div className="card">
      <div className="card-h">
        <h3>{title}</h3>
        <div className="sp" />
        <Link href={href} className="btn ghost sm">
          Mở trang →
        </Link>
      </div>
      <div className="card-b" style={{ paddingTop: 8, paddingBottom: 14 }}>
        {children}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mini-row">
      <span>{label}</span>
      <div className="sp" />
      <b>{children}</b>
    </div>
  );
}

/** Biểu đồ cột thuần CSS: 14 ngày VN gần nhất. valueText định dạng
 *  sẵn để hiện trên đầu cột cao nhất + trong title. Trên màn hẹp mỗi
 *  cột chỉ ~18px — nhãn đầy đủ "16/11" (~27px) ép cột phình ra làm
 *  cả thẻ tràn ngang (đo thật 390px: trang rộng 501px) — nên dưới
 *  560px nhãn rút còn số ngày (vừa cột, đủ 14 nhãn không chồng nhau),
 *  từ 560px trở lên hiện nhãn đầy đủ như cũ.
 *  Màu cột theo hệ thiết kế mới: cột cao nhất #2563EB, các cột còn
 *  lại #C9DBFC, cột trống xám rất nhạt. */
function BarChart({ days, pick, format }: { days: DashDayBucket[]; pick: (d: DashDayBucket) => number; format: (v: number) => string }) {
  const max = Math.max(1, ...days.map(pick));
  return (
    <div className="flex h-28 items-end gap-1 sm:h-36 sm:gap-1.5" role="img" aria-label="Biểu đồ 14 ngày gần nhất">
      {days.map((d) => {
        const v = pick(d);
        const h = Math.max(v > 0 ? 6 : 2, Math.round((v / max) * 100));
        const bg = v <= 0 ? "#EDF1F7" : v === max ? "#2563EB" : "#C9DBFC";
        return (
          <div key={d.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${d.label}: ${format(v)}`}>
            <div className="w-full rounded-t-md" style={{ height: `${h}%`, background: bg }} />
            <div className="text-[10px] leading-3 text-slate-400">
              <span className="hidden min-[560px]:inline">{d.label}</span>
              <span className="min-[560px]:hidden">{d.key.slice(8, 10)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Badge trạng thái đơn Premium theo hệ thiết kế mới: nhãn lấy từ
 *  PRE_STATUS, màu .badge suy theo nghĩa trạng thái. */
function StatusBadge({ status }: { status: string }) {
  const s = PRE_STATUS[status] || { label: status };
  const color =
    status === "DELIVERED" || status === "COMPLETED"
      ? "green"
      : status === "PENDING"
        ? "amber"
        : status === "AWAITING_PAYMENT" || status === "PAID" || status === "WARRANTY"
          ? "blue"
          : status === "REFUNDED"
            ? "red"
            : "gray";
  return (
    <span className={`badge ${color}`}>
      <i />
      {s.label}
    </span>
  );
}

/** Trang chủ THỐNG KÊ của trang chủ shop: số liệu thật của kênh
 *  Discord (định nghĩa doanh thu/chờ giao ở lib/discord-dash-stats)
 *  + biểu đồ 14 ngày + đơn mới nhất + cảnh báo đơn chờ giao; cuối
 *  trang giữ dải trạng thái hệ thống của Phase F (bot/Mini App/
 *  SubSavr/admin phụ). */
export default async function DashHome({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const s = await getSettings();
  let st: any = {};
  try { st = s.discord_bot_status_json ? JSON.parse(s.discord_bot_status_json) : {}; } catch { st = {}; }
  const fresh = st.at ? Date.now() - new Date(st.at).getTime() < 90_000 : false;
  const botOnline = !!(st.online && fresh);
  const powerOn = s.discord_bot_enabled !== "0";
  const subAdmins = parseDashAdmins(s.discord_dash_admins).filter((a) => a.id !== DASH_SUPER_ADMIN_ID);
  const [ss, stats] = await Promise.all([
    getActivitySubsavrConfig().catch(() => null),
    getDashHomeStats().catch(() => null),
  ]);

  return (
    <div>
      <DashHead
        title="Tổng quan"
        desc="Thống kê kênh Discord theo giờ Việt Nam. Doanh thu = tiền các đơn Discord đã thanh toán trở đi (không tính đơn chờ thanh toán, đã huỷ hoặc đã hoàn)."
      />
      <DashFlash msg={sp.msg} err={sp.err} />

      {stats ? (
        <>
          <div className="stats">
            <StatCard icon={I.money} label="Doanh thu hôm nay" value={vnd(stats.revenueToday)} sub="Đơn Discord đã thu tiền" />
            <StatCard icon={I.chart} label="Doanh thu 30 ngày" value={vnd(stats.revenue30d)} sub="Đơn Discord đã thu tiền" tile="bg-violet-50 text-violet-600" />
            <StatCard icon={I.receipt} label="Đơn hôm nay" value={num(stats.ordersToday)} sub="Đơn Discord tạo hôm nay" tile="bg-sky-50 text-sky-600" />
            <StatCard
              icon={I.truck}
              label="Đơn chờ giao"
              value={num(stats.pendingDelivery)}
              sub={stats.pendingDelivery > 0 ? "Đã thu tiền — cần giao tay ngay" : "Không có đơn nào đang chờ"}
              tile="bg-amber-100 text-amber-700"
              tone={stats.pendingDelivery > 0 ? "alert" : "default"}
            />
            <StatCard icon={I.users} label="Khách Discord" value={num(stats.discordCustomers)} sub="Tài khoản khách của bot" tile="bg-emerald-50 text-emerald-600" />
            <StatCard
              icon={I.box}
              label="Sản phẩm đang bán"
              value={num(stats.productsSelling.total)}
              sub={`Premium ${num(stats.productsSelling.premium)} · Trang trí ${num(stats.productsSelling.decor)}`}
              tile="bg-emerald-50 text-emerald-600"
            />
          </div>

          {stats.pendingDelivery > 0 && (
            <div className="alert amber">
              {I.alert}
              <div style={{ flex: 1, minWidth: 0 }}>
                <p>
                  <b>{num(stats.pendingDelivery)} đơn đã thu tiền đang chờ giao tay</b>
                </p>
                <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0 }}>
                  {stats.pendingList.map((o) => (
                    <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm" style={{ borderTop: "1px solid #f5dfb8" }}>
                      <span className="mono" style={{ fontWeight: 700, color: "var(--ink)" }}>{o.code}</span>
                      <span>{o.productName}</span>
                      {o.discordName && <span>{o.discordName}</span>}
                      <span className="money" style={{ marginLeft: "auto" }}>{vnd(o.total)}</span>
                      <span style={{ fontSize: 12 }}>từ {fmtTime(o.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link href="/orders" className="btn ghost sm">
                Xử lý đơn chờ giao →
              </Link>
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 18, marginBottom: 18 }}>
            <div className="card">
              <div className="card-h">
                <h3>Đơn hàng — 14 ngày</h3>
                <div className="sp" />
                <p>Tổng {num(stats.days.reduce((a, d) => a + d.orders, 0))} đơn</p>
              </div>
              <div className="card-b">
                <BarChart days={stats.days} pick={(d) => d.orders} format={(v) => `${num(v)} đơn`} />
              </div>
            </div>
            <div className="card">
              <div className="card-h">
                <h3>Doanh thu — 14 ngày</h3>
                <div className="sp" />
                <p>Tổng {vnd(stats.days.reduce((a, d) => a + d.revenue, 0))}</p>
              </div>
              <div className="card-b">
                <BarChart days={stats.days} pick={(d) => d.revenue} format={(v) => vnd(v)} />
              </div>
            </div>
          </div>

          <div className="card" style={{ marginBottom: 18 }}>
            <div className="card-h">
              <h3>Đơn Discord mới nhất</h3>
              <div className="sp" />
              <Link href="/orders" className="btn soft sm">
                Tất cả đơn →
              </Link>
            </div>
            {stats.recentOrders.length === 0 ? (
              <p className="empty-note">Chưa có đơn Discord nào.</p>
            ) : (
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Mã đơn</th>
                      <th>Khách</th>
                      <th>Sản phẩm</th>
                      <th className="r">Tổng tiền</th>
                      <th>Trạng thái</th>
                      <th className="r">Giờ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.recentOrders.map((o) => (
                      <tr key={o.id}>
                        <td className="mono" style={{ fontWeight: 600, color: "var(--ink)" }}>{o.code}</td>
                        <td>{o.discordName || "—"}</td>
                        <td>
                          {o.productName} — {o.variantName}
                        </td>
                        <td className="r money">{vnd(o.total)}</td>
                        <td>
                          <StatusBadge status={o.status} />
                        </td>
                        <td className="r mono" style={{ color: "var(--muted)" }}>{fmtTime(o.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className={cardCls} style={{ marginBottom: 18 }}>
          <p style={{ fontSize: 14, color: "var(--muted)", margin: 0 }}>Chưa đọc được số liệu thống kê — thử tải lại trang.</p>
        </div>
      )}

      <h2 style={{ fontSize: 15, fontWeight: 700, color: "var(--ink)", margin: "6px 0 12px" }}>Trạng thái hệ thống</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 18 }}>
        <AreaCard href="/bot" title="Vận hành bot">
          <div className="mini-row">
            <span>Trạng thái bot</span>
            <div className="sp" />
            <StatusPill ok={botOnline} okText="Bot đang online" badText="Bot đang offline" />
          </div>
          <Row label="Công tắc nguồn">{powerOn ? "ĐANG BẬT" : "ĐANG TẮT"}</Row>
          {st.username && <Row label="Bot">{String(st.username)}</Row>}
          <Row label="Mini App admin">{s.discord_activity_enabled === "1" ? "Đang bật" : "Đang tắt"}</Row>
        </AreaCard>

        <AreaCard href="/access" title="Admin phụ">
          <Row label="Số admin phụ">{subAdmins.length} người</Row>
          <p style={{ fontSize: 13, lineHeight: 1.5, color: "var(--muted)", margin: "8px 0 0" }}>
            Admin phụ vào được khu quản trị trong Mini App (quyền phụ) — không đăng nhập được trang này.
          </p>
        </AreaCard>

        <AreaCard href="/providers" title="Nhà cung cấp — SubSavr">
          {ss ? (
            <>
              <Row label="Trạng thái bán">{ss.enabled ? "ĐANG BẬT" : "Đang tắt"}</Row>
              <Row label="API key">{ss.apiKeySet ? "Đã cấu hình" : "Chưa có key"}</Row>
              <Row label="Đồng bộ gần nhất">{fmtDate(ss.status.lastSyncAt)}</Row>
              <Row label="Catalog">{ss.status.productCount} sản phẩm • {ss.status.variantCount} gói</Row>
            </>
          ) : (
            <p style={{ fontSize: 13, color: "var(--muted)", margin: "8px 0 0" }}>Chưa đọc được trạng thái SubSavr.</p>
          )}
        </AreaCard>
      </div>

      <div className="foot-note">Puni Store · Trang quản trị chủ shop — store.puni.bot/tinklh</div>
    </div>
  );
}

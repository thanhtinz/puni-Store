import Link from "next/link";
import { getSettings } from "@/lib/settings";
import { requireDashSession } from "@/lib/discord-dash";
import { listGiveaways, getGiveawayById, giveawayWinnersOf, GIVEAWAY_EMOJI_KEY, GIVEAWAY_LEGACY_EMOJI } from "@/lib/discord-giveaway";
import { shopGuildDirectory } from "@/lib/discord-directory";
import { FormChannelSelect, FormRoleSelect } from "@/components/discord-selects";
import { DashFlash, DashHead, btnDanger, btnGhost, btnPrimary, cardCls, inputCls, labelCls } from "../ui";
import { createGiveawayAction, endGiveawayAction, rerollGiveawayAction } from "./actions";

export const dynamic = "force-dynamic";

function dt(d: Date | string): string {
  return new Date(d).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

/** Đọc người đã react emoji tham gia vào tin giveaway qua Discord
 *  REST (chỉ đọc, bằng token bot ở phía server): gộp cả emoji
 *  "button" mới lẫn 🎉 của giveaway tạo trước đợt đổi diện, khử
 *  trùng theo user id. Lỗi/không có token → null. */
async function fetchParticipants(channelId: string, messageId: string, token: string): Promise<{ id: string; username: string }[] | null> {
  if (!token) return null;
  try {
    const byId = new Map<string, { id: string; username: string }>();
    for (const key of [GIVEAWAY_EMOJI_KEY, GIVEAWAY_LEGACY_EMOJI]) {
      const res = await fetch(
        `https://discord.com/api/v10/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(key)}?limit=100`,
        { headers: { Authorization: `Bot ${token}` } },
      );
      if (!res.ok) {
        if (key === GIVEAWAY_EMOJI_KEY) return null; // emoji chính đọc lỗi -> coi như không đọc được
        continue;
      }
      const rows: any[] = await res.json().catch(() => []);
      for (const u of rows) {
        if (!u?.id || u.bot) continue;
        byId.set(String(u.id), { id: String(u.id), username: String(u.global_name || u.username || u.id) });
      }
    }
    return [...byId.values()];
  } catch {
    return null;
  }
}

/** Quản lý Giveaway của kênh Discord: dùng CHUNG lib với lệnh
 *  /giveaway của bot — tạo qua hàng đợi bot đăng, kết thúc sớm qua
 *  dời hạn (bot tự chốt), reroll qua hàng đợi bot quay. */
export default async function DashGiveaway({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; view?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const s = await getSettings();
  const dir = await shopGuildDirectory();
  const guildId = s.discord_guild_id || "";
  const rows = guildId ? await listGiveaways(guildId, 50) : [];
  const running = rows.filter((g) => g.status === "RUNNING");
  const ended = rows.filter((g) => g.status !== "RUNNING");
  let pending = 0;
  try { pending = (JSON.parse(s.discord_giveaway_requests || "[]") as any[]).length; } catch { pending = 0; }

  const viewId = parseInt(sp.view || "0") || 0;
  const view = viewId ? await getGiveawayById(viewId) : null;
  const participants = view ? await fetchParticipants(view.channelId, view.messageId, s.discord_bot_token || "") : null;
  const winners = view ? giveawayWinnersOf(view) : [];

  const renderRow = (g: (typeof rows)[number]) => (
    <tr key={g.id}>
      <td className="font-mono text-[12px] text-slate-500">#{g.id}</td>
      <td>
        <span className="font-semibold text-slate-800">{g.prize}</span>
        <span className="block text-xs text-slate-400">{g.winnerCount} người trúng • kênh {g.channelId}{g.requiredRoleId ? ` • yêu cầu role ${g.requiredRoleId}` : ""}</span>
      </td>
      <td className="whitespace-nowrap text-slate-500">{g.status === "RUNNING" ? `Kết thúc ${dt(g.endsAt)}` : `Đã kết thúc ${g.endedAt ? dt(g.endedAt) : ""}`}</td>
      <td className="text-slate-500">{giveawayWinnersOf(g).length ? giveawayWinnersOf(g).map((w) => `<@${w}>`).join(", ") : "—"}</td>
      <td>
        <div className="row-acts">
          <Link className={btnGhost} href={`/giveaway?view=${g.id}`}>Chi tiết</Link>
          {g.status === "RUNNING" ? (
            <form action={endGiveawayAction}>
              <input type="hidden" name="id" value={g.id} />
              <button type="submit" className={btnDanger}>Kết thúc sớm</button>
            </form>
          ) : (
            <form action={rerollGiveawayAction} className="flex items-center gap-1">
              <input type="hidden" name="id" value={g.id} />
              <input name="count" type="number" min={1} max={20} defaultValue={1} className={inputCls} style={{ width: 60, height: 34 }} aria-label="Số người quay lại" />
              <button type="submit" className={btnGhost}>Reroll</button>
            </form>
          )}
        </div>
      </td>
    </tr>
  );

  return (
    <div>
      <DashHead title="Giveaway" desc="Giveaway trong server Discord — tạo, kết thúc, quay lại và xem người tham gia." />
      <DashFlash msg={sp.msg} err={sp.err} />
      {!guildId && (
        <div className="alert amber">
          <p>Chưa cấu hình ID server (guild) — điền ở trang Kênh Discord để xem danh sách giveaway.</p>
        </div>
      )}
      {pending > 0 && (
        <div className="alert blue">
          <p>Đang có {pending} yêu cầu tạo giveaway chờ bot đăng.</p>
        </div>
      )}

      {view && (
        <div className={`${cardCls} mb-4`}>
          <h2 className="mb-2 text-sm font-bold text-slate-900">Giveaway #{view.id} — {view.prize}</h2>
          <div className="grid gap-1 text-sm text-slate-600">
            <span>Trạng thái: <b>{view.status === "RUNNING" ? "Đang chạy" : "Đã kết thúc"}</b> • Tạo bởi {view.hostName || view.hostId} • Kênh {view.channelId}</span>
            {(view.sponsor || view.requirement) && (
              <span>{view.sponsor ? `Nhà tài trợ: ${view.sponsor}` : ""}{view.sponsor && view.requirement ? " • " : ""}{view.requirement ? `Yêu cầu: ${view.requirement}` : ""}</span>
            )}
            <span>Người thắng ({winners.length}): {winners.length ? winners.map((w) => `${w}`).join(", ") : "chưa có"}</span>
            <span>
              Người tham gia ({participants ? participants.length : "—"}):{" "}
              {participants === null
                ? "không đọc được qua Discord lúc này (kiểm tra token bot / tin còn tồn tại không)."
                : participants.length
                  ? participants.map((p) => p.username).join(", ")
                  : "chưa có ai tham gia."}
            </span>
          </div>
          <div style={{ marginTop: 12 }}><Link href="/giveaway" className={btnGhost}>Đóng chi tiết</Link></div>
        </div>
      )}

      <div className="card tbl-wrap mb-4">
        <h2 style={{ padding: "16px 20px 2px", fontSize: 14, fontWeight: 700, color: "var(--ink)", margin: 0 }}>Đang chạy ({running.length})</h2>
        <table className="tbl">
          <tbody>
            {running.map(renderRow)}
            {!running.length && <tr><td className="text-slate-400">Không có giveaway nào đang chạy.</td></tr>}
          </tbody>
        </table>
        <h2 style={{ padding: "16px 20px 2px", fontSize: 14, fontWeight: 700, color: "var(--ink)", margin: 0 }}>Đã kết thúc ({ended.length})</h2>
        <table className="tbl">
          <tbody>
            {ended.map(renderRow)}
            {!ended.length && <tr><td className="text-slate-400">Chưa có giveaway nào đã kết thúc.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className={cardCls}>
        <h2 className="mb-3 text-sm font-bold text-slate-900">Tạo giveaway mới</h2>
        <form action={createGiveawayAction} className="grid gap-3">
          <div>
            <label className={labelCls} htmlFor="prize">Giải thưởng</label>
            <input id="prize" name="prize" className={inputCls} placeholder="Ví dụ: Capcut Pro 1 tháng" required />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className={labelCls} htmlFor="duration">Thời lượng (30m, 2h, 1d, 1d12h…)</label>
              <input id="duration" name="duration" className={inputCls} placeholder="1d" required />
            </div>
            <div>
              <label className={labelCls} htmlFor="winners">Số người thắng</label>
              <input id="winners" name="winners" type="number" min={1} max={20} defaultValue={1} className={inputCls} required />
            </div>
            <div>
              <label className={labelCls} htmlFor="role_id">Role yêu cầu (tuỳ chọn)</label>
              <FormRoleSelect id="role_id" name="role_id" dir={dir} className={inputCls} emptyLabel="— Ai cũng tham gia được —" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="requirement">Yêu cầu tham gia (tuỳ chọn)</label>
              <input id="requirement" name="requirement" className={inputCls} placeholder="VD: Có role VIP, theo dõi kênh…" maxLength={300} />
            </div>
            <div>
              <label className={labelCls} htmlFor="sponsor">Nhà tài trợ (tuỳ chọn)</label>
              <input id="sponsor" name="sponsor" className={inputCls} placeholder="Trống = người tạo giveaway" maxLength={200} />
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="channel_id">Kênh đăng giveaway</label>
            <FormChannelSelect id="channel_id" name="channel_id" dir={dir} className={inputCls} required emptyLabel="— Chọn kênh —" />
          </div>
          <div>
            <button type="submit" className={btnPrimary}>Tạo giveaway (bot đăng)</button>
          </div>
        </form>
        <p className="mt-3 text-xs leading-5 text-slate-400">
          Yêu cầu được xếp hàng đợi — bot đang online sẽ đăng tin giveaway kèm emoji tham gia trong ít giây,
          người tham gia bấm emoji bên dưới tin để vào danh sách quay như giveaway tạo bằng lệnh.
        </p>
      </div>
    </div>
  );
}

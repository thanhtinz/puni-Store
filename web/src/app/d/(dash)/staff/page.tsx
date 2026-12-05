import Link from "next/link";
import { requireDashSession, DASH_SUPER_ADMIN_ID, parseDashAdmins } from "@/lib/discord-dash";
import { getSettings } from "@/lib/settings";
import { addDashAdminAction, removeDashAdminAction } from "../access/actions";
import {
  STAFF_GROUPS,
  listStaffGroups,
  lookupStaffPerson,
  staffGroupOf,
  type StaffGroupDef,
  type StaffPerson,
} from "@/lib/discord-staff";
import { DashFlash, DashHead, btnDanger, btnGhost, btnPrimary, cardCls, inputCls, labelCls } from "../ui";
import { grantStaffAction, lookupStaffAction, revokeStaffAction } from "./actions";

export const dynamic = "force-dynamic";

/** NHÂN SỰ & ADMIN PHỤ — MỘT trang gộp (Tín lệnh 2026-12-01
 *  20:11: "Admin phụ và Nhân sự là một"), ở /tinklh/nhansu:
 *  - NHÂN SỰ DISCORD: thêm/gỡ ADMIN (role Quản lý) + NHÂN VIÊN
 *    (role Nhân viên) — cấp/thu ROLE THẬT trong server Discord
 *    ngay khi bấm (lib/discord-staff). Gỡ qua thẻ xác nhận 2
 *    bước (?rm=nhóm:id).
 *  - ADMIN PHỤ (web/Mini App): allowlist `discord_dash_admins`
 *    dùng chung — người trong danh sách vào được khu quản trị
 *    /admin (quyền phụ), KHÔNG vào được khu chủ shop này.
 *  Chỉ super-admin mở được trang này. */
export default async function DashStaff({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; err?: string; lookup?: string; rm?: string }>;
}) {
  const sp = await searchParams;
  const session = await requireDashSession();
  if (!session.isSuper) {
    return (
      <div>
        <DashHead title="Nhân sự & Admin phụ" />
        <div className={cardCls}>
          <p className="text-sm text-slate-600">Trang này chỉ dành cho chủ shop.</p>
        </div>
      </div>
    );
  }

  const lists = await listStaffGroups();
  // Admin phụ (allowlist dùng chung với cổng Mini App admin).
  const settingsAll = await getSettings();
  const subAdmins = parseDashAdmins(settingsAll.discord_dash_admins).filter((a) => a.id !== DASH_SUPER_ADMIN_ID);
  const superEntry = parseDashAdmins(settingsAll.discord_dash_admins).find((a) => a.id === DASH_SUPER_ADMIN_ID);
  const fmtLogin = (iso: string | null): string => {
    if (!iso) return "—";
    const d = new Date(iso);
    return isNaN(d.getTime()) ? "—" : d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  };
  const lookup = sp.lookup ? await lookupStaffPerson(sp.lookup) : null;

  // Thẻ xác nhận gỡ: ?rm=admin:<id> / ?rm=staff:<id> — tra người
  // trong danh sách đã tải để hiện đúng tên; không thấy (dữ liệu đã
  // đổi) thì vẫn cho xác nhận theo ID.
  let rmGroup: StaffGroupDef | null = null;
  let rmPerson: StaffPerson | null = null;
  let rmId = "";
  if (sp.rm) {
    const [g, id] = sp.rm.split(":");
    rmGroup = staffGroupOf(g);
    rmId = String(id || "").replace(/\D/g, "");
    if (rmGroup && rmId) {
      const pool = rmGroup.key === "admin" ? lists.admins : lists.staff;
      rmPerson = pool.find((p) => p.id === rmId) ?? null;
    } else {
      rmGroup = null;
    }
  }

  const otherGroupOf = (g: StaffGroupDef): StaffGroupDef => (g.key === "admin" ? STAFF_GROUPS.staff : STAFF_GROUPS.admin);
  const inGroup = (p: StaffPerson, g: StaffGroupDef) => p.roleIds.includes(g.roleId);

  function PersonRow({ p, g }: { p: StaffPerson; g: StaffGroupDef }) {
    const other = otherGroupOf(g);
    const isOwner = lists.ownerId === p.id;
    const isSuper = p.id === DASH_SUPER_ADMIN_ID;
    const removable = !(g.key === "admin" && isSuper) && !isOwner;
    return (
      <div className="mini-row">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.avatarUrl} alt="" className="h-10 w-10 shrink-0 rounded-full bg-slate-100 object-cover" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-slate-900">{p.displayName}</span>
            {isSuper && (
              <span className="badge blue"><i />SUPER-ADMIN</span>
            )}
            {isOwner && (
              <span className="badge amber"><i />Chủ server</span>
            )}
            {inGroup(p, other) && (
              <span className="tag">
                Cũng là {other.label}
              </span>
            )}
          </div>
          <div className="truncate text-xs text-slate-400">
            {p.username ? `@${p.username} • ` : ""}<span className="font-mono">{p.id}</span>
          </div>
        </div>
        {removable ? (
          <Link href={`/tinklh/nhansu?rm=${g.key}:${p.id}`} className={btnDanger}>
            Gỡ
          </Link>
        ) : (
          <span className="text-xs text-slate-400">Không gỡ được</span>
        )}
      </div>
    );
  }

  function GroupCard({ g, people }: { g: StaffGroupDef; people: StaffPerson[] }) {
    return (
      <div className={cardCls}>
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">{g.label}</h2>
          <span className="text-xs text-slate-400">{people.length} người</span>
        </div>
        <p className="mb-2 text-xs text-slate-400">
          Giữ role <b>{g.roleName}</b> trong server Discord.
        </p>
        {people.length ? (
          people.map((p) => <PersonRow key={p.id} p={p} g={g} />)
        ) : (
          <p className="py-3 text-sm text-slate-400">Chưa có ai giữ role này.</p>
        )}
      </div>
    );
  }

  return (
    <div>
      <DashHead
        title="Nhân sự & Admin phụ"
        desc="Một trang quản cả hai: nhân sự Discord (role Quản lý/Nhân viên — cấp/thu role thật trong server ngay khi thao tác) và admin phụ của khu quản trị web/Mini App. Mọi thay đổi đều được ghi nhật ký kiểm toán."
      />
      <DashFlash msg={sp.msg} err={sp.err} />

      {!lists.ok && (
        <div className="alert red">
          <p><b>Không tải được danh sách nhân sự:</b> {lists.error}</p>
        </div>
      )}

      {rmGroup && rmId && (
        <div className="alert red" style={{ display: "block" }}>
          <h2 className="text-sm font-bold" style={{ color: "inherit", margin: 0 }}>
            Xác nhận gỡ {rmGroup.label}: {rmPerson ? rmPerson.displayName : rmId}
          </h2>
          <p className="mt-1 text-sm leading-6 text-red-700">
            Role <b>{rmGroup.roleName}</b> sẽ bị thu hồi khỏi người này ngay lập tức.
            {rmPerson && inGroup(rmPerson, otherGroupOf(rmGroup)) && (
              <> Role {otherGroupOf(rmGroup).roleName} của họ ở nhóm còn lại vẫn giữ nguyên.</>
            )}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <form action={revokeStaffAction}>
              <input type="hidden" name="group" value={rmGroup.key} />
              <input type="hidden" name="discord_id" value={rmId} />
              <button type="submit" className="btn" style={{ background: "#d92d20", color: "#fff" }}>
                Xác nhận gỡ role {rmGroup.roleName}
              </button>
            </form>
            <Link href="/tinklh/nhansu" className={btnGhost}>Huỷ bỏ</Link>
          </div>
        </div>
      )}

      <div className={`${cardCls} mb-4`}>
        <h2 className="mb-3 text-sm font-bold text-slate-900">Thêm người vào nhân sự</h2>
        <form action={lookupStaffAction} className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <label className={labelCls} htmlFor="discord_id">Discord ID</label>
            <input id="discord_id" name="discord_id" className={inputCls} placeholder="Ví dụ: 123456789012345678" inputMode="numeric" required />
          </div>
          <button type="submit" className={btnPrimary}>Tra cứu</button>
        </form>
        <p className="mt-2 text-xs text-slate-400">
          Tra cứu trước để xác nhận đúng người (tên + avatar), rồi mới cấp role. Người được thêm phải đã ở trong
          server. Lấy ID trong Discord: bật Chế độ nhà phát triển → chuột phải vào người dùng → Sao chép ID người dùng.
        </p>

        {lookup && (
          <div className="mt-4 rounded-[10px] border border-[#e4e9f2] bg-[#f7f9fc] p-4">
            {!lookup.ok || !lookup.person ? (
              <p className="text-sm font-medium text-red-600">{lookup.error || "Không tra cứu được người dùng này."}</p>
            ) : (
              <div>
                <div className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={lookup.person.avatarUrl} alt="" className="h-12 w-12 rounded-full bg-white object-cover" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-slate-900">{lookup.person.displayName}</div>
                    <div className="truncate text-xs text-slate-400">
                      {lookup.person.username ? `@${lookup.person.username} • ` : ""}
                      <span className="font-mono">{lookup.person.id}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {lookup.inGuild ? (
                        <span className="badge green"><i />Đã ở trong server</span>
                      ) : (
                        <span className="badge red"><i />Chưa vào server</span>
                      )}
                      {(["admin", "staff"] as const).map((k) =>
                        inGroup(lookup.person!, STAFF_GROUPS[k]) ? (
                          <span key={k} className="badge blue">
                            <i />Đang là {STAFF_GROUPS[k].label}
                          </span>
                        ) : null,
                      )}
                    </div>
                  </div>
                </div>
                {lookup.inGuild ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(["admin", "staff"] as const).map((k) => {
                      const g = STAFF_GROUPS[k];
                      const has = inGroup(lookup.person!, g);
                      return has ? (
                        <span key={k} className="tag" style={{ padding: "8px 12px", fontSize: 13 }}>
                          Đã có role {g.roleName}
                        </span>
                      ) : (
                        <form key={k} action={grantStaffAction}>
                          <input type="hidden" name="group" value={g.key} />
                          <input type="hidden" name="discord_id" value={lookup.person!.id} />
                          <button type="submit" className={btnPrimary}>
                            Cấp role {g.roleName} ({g.label})
                          </button>
                        </form>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-red-600">
                    Người này chưa tham gia server Puni Store nên chưa cấp role được — mời họ vào server trước rồi tra cứu lại.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-base font-extrabold text-slate-900">Danh sách hiện tại</h2>
        <Link href="/tinklh/nhansu" className={btnGhost}>Làm mới danh sách</Link>
      </div>
      <div className="grid items-start gap-4 md:grid-cols-2">
        <GroupCard g={STAFF_GROUPS.admin} people={lists.admins} />
        <GroupCard g={STAFF_GROUPS.staff} people={lists.staff} />
      </div>

      <p className="mt-4 text-xs leading-5 text-slate-400">
        Hai danh sách trên độc lập nhau: role trong server cho quyền vào app nhân viên; danh sách Admin phụ dưới
        đây cho quyền vào khu quản trị (/admin). Một người có thể cần cả hai.
      </p>

      {/* ============ ADMIN PHỤ (gộp từ trang Admin phụ cũ) ============ */}
      <div className="mb-4 mt-8 flex items-center justify-between gap-2">
        <h2 className="text-base font-extrabold text-slate-900">Admin phụ — khu quản trị web / Mini App</h2>
      </div>
      <div className={`${cardCls} mb-4`}>
        <p className="text-sm leading-6 text-slate-600">
          Những người trong danh sách này vào được <b>khu quản trị trong Mini App</b> (dùng lệnh <b>/admin</b> trong
          Discord) và <b>/admin</b> trên web với quyền phụ: sản phẩm, đơn hàng, thống kê, xem thanh toán. Họ <b>không</b>{" "}
          đăng nhập được khu chủ shop này — khu này chỉ dành cho chủ shop.
        </p>
      </div>

      <div className={`${cardCls} mb-4`}>
        <h2 className="mb-3 text-sm font-bold text-slate-900">Danh sách admin phụ</h2>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Discord ID</th>
                <th>Vai trò</th>
                <th>Đăng nhập gần nhất</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="whitespace-nowrap pr-3 font-mono text-[13px] text-slate-800">{DASH_SUPER_ADMIN_ID}</td>
                <td className="pr-3"><span className="badge blue"><i />SUPER-ADMIN (cố định)</span></td>
                <td className="whitespace-nowrap pr-3 text-slate-500">{fmtLogin(superEntry?.lastLoginAt ?? null)}</td>
                <td className="text-right text-xs text-slate-400">Không xoá được</td>
              </tr>
              {subAdmins.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap pr-3 font-mono text-[13px] text-slate-800">{a.id}</td>
                  <td className="pr-3 text-slate-500">Admin phụ (Mini App)</td>
                  <td className="whitespace-nowrap pr-3 text-slate-500">{fmtLogin(a.lastLoginAt)}</td>
                  <td className="text-right">
                    <form action={removeDashAdminAction}>
                      <input type="hidden" name="discord_id" value={a.id} />
                      <button type="submit" className={btnDanger}>Xoá quyền</button>
                    </form>
                  </td>
                </tr>
              ))}
              {!subAdmins.length && (
                <tr>
                  <td colSpan={4} className="py-3 text-slate-400">Chưa có ai khác được cấp quyền.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className={cardCls}>
        <h2 className="mb-3 text-sm font-bold text-slate-900">Thêm admin phụ</h2>
        <form action={addDashAdminAction} className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <label className={labelCls} htmlFor="subadmin_discord_id">Discord ID</label>
            <input id="subadmin_discord_id" name="discord_id" className={inputCls} placeholder="Ví dụ: 123456789012345678" inputMode="numeric" required />
          </div>
          <button type="submit" className={btnPrimary}>Thêm admin phụ</button>
        </form>
        <p className="mt-2 text-xs text-slate-400">
          Lấy ID trong Discord: bật Chế độ nhà phát triển → chuột phải vào người dùng → Sao chép ID người dùng.
        </p>
      </div>
    </div>
  );
}

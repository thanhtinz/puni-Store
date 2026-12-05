"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Tab MÃ GIẢM GIÁ trong Mini App admin — khu Bot Puni Store
 * (Tín lệnh 2026-11-30): admin tạo/sửa/tắt mã giảm giá của bot,
 * xem lượt đã dùng. Dữ liệu qua /api/activity/admin/puni-store/
 * coupons* (DB puni_store của bot). Phân loại đối tượng:
 * PUBLIC (ai cũng thấy + dùng) · PRIVATE (không hiển thị cho
 * khách, biết mã mới dùng) · ROLE (role Discord chỉ định) ·
 * USER (chỉ định đích danh từng khách).
 */

type Api = (path: string, opts?: RequestInit) => Promise<any>;

type Coupon = {
  id: string; code: string; kind: "PERCENT" | "FIXED"; value: string;
  maxDiscountVnd: string | null; minOrderVnd: string;
  maxUses: number | null; maxUsesPerUser: number | null;
  startsAt: string | null; expiresAt: string | null; active: boolean;
  audience: "PUBLIC" | "PRIVATE" | "ROLE" | "USER"; roleId: string | null;
  userIds: string[];
  reservedCount: number; usedCount: number; totalHeldCount: number;
  createdAt: string;
};

const card = "rounded-2xl border border-[#E7ECF3] bg-white p-4 shadow-[0_2px_10px_rgba(16,24,40,0.04)]";
const inp = "w-full rounded-lg border border-[#D8E0EC] px-3 py-2 text-sm outline-none focus:border-[#2F5BC0]";
const btnMain = "rounded-lg bg-[#2F5BC0] px-3 py-2 text-sm font-bold text-white disabled:opacity-50";
const btnGhost = "rounded-lg bg-slate-100 px-3 py-2 text-[13px] font-bold text-slate-700 disabled:opacity-50";

function fmtVnd(v: string | number): string {
  const s = String(v).replace(/^-/, "");
  const neg = String(v).startsWith("-");
  return (neg ? "-" : "") + s.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "đ";
}

function fmtTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("vi-VN", { hour12: false });
  } catch {
    return iso;
  }
}

/** ISO -> giá trị cho input datetime-local (giờ máy admin). */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const AUDIENCE_LABEL: Record<Coupon["audience"], string> = {
  PUBLIC: "Công khai — ai cũng thấy và dùng được",
  PRIVATE: "Riêng tư — không hiển thị, biết mã mới dùng được",
  ROLE: "Theo role Discord",
  USER: "Chỉ định đích danh khách",
};

type Form = {
  id: string; code: string; kind: "PERCENT" | "FIXED"; value: string;
  maxDiscountVnd: string; minOrderVnd: string;
  maxUses: string; maxUsesPerUser: string;
  startsAt: string; expiresAt: string;
  audience: Coupon["audience"]; roleId: string; userIdsText: string;
};

const EMPTY_FORM: Form = {
  id: "", code: "", kind: "PERCENT", value: "10",
  maxDiscountVnd: "", minOrderVnd: "",
  maxUses: "", maxUsesPerUser: "",
  startsAt: "", expiresAt: "",
  audience: "PUBLIC", roleId: "", userIdsText: "",
};

export default function CouponsTab({ api, notify }: { api: Api; notify: (t: string, e?: boolean) => void }) {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY_FORM);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const d = await api("/api/activity/admin/puni-store/coupons");
      if (!d.ok) throw new Error(d.error || "Không tải được mã giảm giá.");
      setCoupons(d.coupons);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Không tải được mã giảm giá.", true);
    } finally {
      setLoading(false);
    }
  }, [api, notify]);

  useEffect(() => { void reload(); }, [reload]);

  const act = async (path: string, body: unknown, okMsg: string) => {
    setBusy(true);
    try {
      const d = await api(path, { method: "POST", body: JSON.stringify(body) });
      if (!d.ok) throw new Error(d.error || "Thao tác thất bại.");
      notify(okMsg);
      await reload();
      return true;
    } catch (e) {
      notify(e instanceof Error ? e.message : "Thao tác thất bại.", true);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (c: Coupon) => {
    setForm({
      id: c.id, code: c.code, kind: c.kind, value: c.value,
      maxDiscountVnd: c.maxDiscountVnd || "", minOrderVnd: c.minOrderVnd === "0" ? "" : c.minOrderVnd,
      maxUses: c.maxUses == null ? "" : String(c.maxUses),
      maxUsesPerUser: c.maxUsesPerUser == null ? "" : String(c.maxUsesPerUser),
      startsAt: toLocalInput(c.startsAt), expiresAt: toLocalInput(c.expiresAt),
      audience: c.audience, roleId: c.roleId || "", userIdsText: c.userIds.join("\n"),
    });
  };

  const submit = async () => {
    const body: Record<string, unknown> = {
      id: form.id || undefined,
      code: form.code,
      kind: form.kind,
      value: form.value.replace(/[^\d]/g, ""),
      maxDiscountVnd: form.kind === "PERCENT" && form.maxDiscountVnd ? form.maxDiscountVnd.replace(/[^\d]/g, "") : "",
      minOrderVnd: form.minOrderVnd ? form.minOrderVnd.replace(/[^\d]/g, "") : "",
      maxUses: form.maxUses || "",
      maxUsesPerUser: form.maxUsesPerUser || "",
      startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : "",
      expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : "",
      audience: form.audience,
      roleId: form.audience === "ROLE" ? form.roleId.trim() : "",
      userIds: form.audience === "USER" ? form.userIdsText.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean) : [],
    };
    if (await act("/api/activity/admin/puni-store/coupons", body, form.id ? "Đã lưu mã giảm giá." : "Đã tạo mã giảm giá.")) {
      setForm(EMPTY_FORM);
    }
  };

  if (loading) return <p className="text-sm text-slate-500">Đang tải…</p>;

  return (
    <div className="space-y-4">
      <div className={card}>
        <h3 className="mb-2 text-[15px] font-bold">Mã giảm giá của bot ({coupons.length})</h3>
        {coupons.length === 0 ? (
          <p className="text-sm text-slate-500">Chưa có mã giảm giá nào — tạo mã đầu tiên ở form bên dưới.</p>
        ) : (
          <div className="space-y-2">
            {coupons.map((c) => (
              <div key={c.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">
                    {c.code}{" "}
                    <span className="font-semibold text-[#2F5BC0]">
                      {c.kind === "PERCENT" ? `−${c.value}%${c.maxDiscountVnd ? ` (tối đa ${fmtVnd(c.maxDiscountVnd)})` : ""}` : `−${fmtVnd(c.value)}`}
                    </span>{" "}
                    <span className={`font-medium ${c.active ? "text-emerald-600" : "text-slate-400"}`}>{c.active ? "· đang bật" : "· đã tắt"}</span>
                  </p>
                  <p className="text-xs leading-5 text-slate-500">
                    {AUDIENCE_LABEL[c.audience]}
                    {c.audience === "ROLE" && c.roleId ? ` (role ${c.roleId})` : ""}
                    {c.audience === "USER" ? ` (${c.userIds.length} khách)` : ""}
                    {Number(c.minOrderVnd) > 0 ? ` · đơn từ ${fmtVnd(c.minOrderVnd)}` : ""}
                    {c.maxUses != null ? ` · tối đa ${c.maxUses} lượt` : ""}
                    {c.maxUsesPerUser != null ? ` · ${c.maxUsesPerUser} lượt/khách` : ""}
                  </p>
                  <p className="text-xs leading-5 text-slate-500">
                    Đã dùng: <b>{c.usedCount}</b> · đang giữ ở đơn chờ: <b>{c.reservedCount}</b>
                    {c.startsAt ? ` · từ ${fmtTime(c.startsAt)}` : ""}
                    {c.expiresAt ? ` · hết hạn ${fmtTime(c.expiresAt)}` : ""}
                  </p>
                </div>
                <button disabled={busy} className={btnGhost} onClick={() => startEdit(c)}>Sửa</button>
                <button
                  disabled={busy}
                  className={btnGhost}
                  onClick={() => void act("/api/activity/admin/puni-store/coupons/toggle", { id: c.id, active: !c.active }, c.active ? "Đã tắt mã." : "Đã bật mã.")}
                >
                  {c.active ? "Tắt" : "Bật"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={card}>
        <h3 className="mb-2 text-[15px] font-bold">{form.id ? `Sửa mã ${form.code}` : "Tạo mã giảm giá"}</h3>
        <div className="grid grid-cols-2 gap-2">
          <input className={inp} placeholder="Mã (vd GIAM10)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
          <select className={inp} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Form["kind"] })}>
            <option value="PERCENT">Giảm theo %</option>
            <option value="FIXED">Giảm số tiền cố định</option>
          </select>
          <input className={inp} placeholder={form.kind === "PERCENT" ? "Phần trăm giảm (1–100)" : "Số tiền giảm (VNĐ)"} inputMode="numeric" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
          {form.kind === "PERCENT" ? (
            <input className={inp} placeholder="Trần giảm tối đa VNĐ (trống = không trần)" inputMode="numeric" value={form.maxDiscountVnd} onChange={(e) => setForm({ ...form, maxDiscountVnd: e.target.value })} />
          ) : (
            <input className={inp} placeholder="Đơn tối thiểu VNĐ (trống = 0)" inputMode="numeric" value={form.minOrderVnd} onChange={(e) => setForm({ ...form, minOrderVnd: e.target.value })} />
          )}
          {form.kind === "PERCENT" && (
            <input className={inp} placeholder="Đơn tối thiểu VNĐ (trống = 0)" inputMode="numeric" value={form.minOrderVnd} onChange={(e) => setForm({ ...form, minOrderVnd: e.target.value })} />
          )}
          <input className={inp} placeholder="Tổng lượt dùng tối đa (trống = không giới hạn)" inputMode="numeric" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value })} />
          <input className={inp} placeholder="Lượt tối đa mỗi khách (trống = không giới hạn)" inputMode="numeric" value={form.maxUsesPerUser} onChange={(e) => setForm({ ...form, maxUsesPerUser: e.target.value })} />
          <label className="text-xs font-semibold text-slate-500">
            Bắt đầu áp dụng
            <input type="datetime-local" className={inp} value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
          </label>
          <label className="text-xs font-semibold text-slate-500">
            Hết hạn
            <input type="datetime-local" className={inp} value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
          </label>
          <select className={`${inp} col-span-2`} value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value as Form["audience"] })}>
            <option value="PUBLIC">Công khai — ai cũng thấy trong /user và dùng được</option>
            <option value="PRIVATE">Riêng tư — không hiển thị cho khách, biết mã mới dùng được</option>
            <option value="ROLE">Theo role — chỉ khách có role chỉ định mới thấy và dùng được</option>
            <option value="USER">Chỉ định khách — chỉ các khách liệt kê mới thấy và dùng được</option>
          </select>
          {form.audience === "ROLE" && (
            <input className={`${inp} col-span-2`} placeholder="ID role Discord (vd 1505406310311657624)" value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })} />
          )}
          {form.audience === "USER" && (
            <textarea className={`${inp} col-span-2 min-h-[90px] font-mono text-xs`} placeholder={"Discord ID của từng khách được chỉ định, mỗi dòng 1 ID…"} value={form.userIdsText} onChange={(e) => setForm({ ...form, userIdsText: e.target.value })} />
          )}
        </div>
        <button disabled={busy || !form.code.trim()} className={`${btnMain} mt-3 w-full`} onClick={() => void submit()}>
          {form.id ? "Lưu mã giảm giá" : "Tạo mã giảm giá"}
        </button>
        {form.id && (
          <button className="mt-2 text-xs font-bold text-slate-500" onClick={() => setForm(EMPTY_FORM)}>Huỷ sửa</button>
        )}
      </div>
    </div>
  );
}

"use client";
import { useState } from "react";
import type { GuildDirectory } from "@/lib/discord-directory";

/**
 * Bộ chọn kênh/role Discord dùng chung (lệnh Tín 2026-11-29: thay toàn
 * bộ ô nhập ID kênh/role bằng dropdown). Dữ liệu lấy từ GuildDirectory
 * (đọc bằng token bot của từng bề mặt). Nguyên tắc an toàn: giá trị ĐÃ
 * LƯU luôn xuất hiện như một lựa chọn ("ID đã lưu: …") kể cả khi danh
 * sách Discord không tải được — lưu form không bao giờ làm mất cấu
 * hình cũ. Giá trị lưu xuống vẫn là snowflake như trước.
 */

function channelOptionIds(dir: GuildDirectory, categoriesOnly: boolean): Set<string> {
  if (categoriesOnly) return new Set(dir.categories.map((c) => c.id));
  const ids = new Set<string>();
  for (const g of dir.groups) for (const c of g.channels) ids.add(c.id);
  return ids;
}

function DirErrorNote({ dir }: { dir: GuildDirectory }) {
  if (dir.ok) return null;
  return (
    <p className="mt-1 text-xs leading-4 text-amber-600">
      {dir.error || "Không tải được danh sách từ Discord."} Giá trị đã lưu vẫn được giữ nguyên.
    </p>
  );
}

export interface ChannelSelectProps {
  dir: GuildDirectory;
  value: string;
  onChange: (v: string) => void;
  /** Chỉ liệt kê category Discord (cho trường "danh mục cha"). */
  categoriesOnly?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  id?: string;
  ariaLabel?: string;
}

export function ChannelSelect(p: ChannelSelectProps) {
  const ids = channelOptionIds(p.dir, !!p.categoriesOnly);
  const savedMissing = !!p.value && !ids.has(p.value);
  return (
    <div>
      <select
        id={p.id}
        aria-label={p.ariaLabel}
        value={p.value}
        disabled={p.disabled}
        required={p.required}
        onChange={(e) => p.onChange(e.target.value)}
        className={p.className}
      >
        {p.allowEmpty !== false && <option value="">{p.emptyLabel || "— Chưa chọn —"}</option>}
        {savedMissing && <option value={p.value}>ID đã lưu: {p.value}</option>}
        {p.categoriesOnly
          ? p.dir.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))
          : p.dir.groups.map((g) => {
              const opts = g.channels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ));
              return g.categoryId ? (
                <optgroup key={g.categoryId} label={g.categoryName || g.categoryId}>
                  {opts}
                </optgroup>
              ) : (
                opts
              );
            })}
      </select>
      <DirErrorNote dir={p.dir} />
    </div>
  );
}

export interface RoleSelectProps {
  dir: GuildDirectory;
  value: string;
  onChange: (v: string) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  ariaLabel?: string;
}

export function RoleSelect(p: RoleSelectProps) {
  const ids = new Set(p.dir.roles.map((r) => r.id));
  const savedMissing = !!p.value && !ids.has(p.value);
  const current = p.dir.roles.find((r) => r.id === p.value);
  return (
    <div>
      <div className="flex items-center gap-2">
        <select
          id={p.id}
          aria-label={p.ariaLabel}
          value={p.value}
          disabled={p.disabled}
          onChange={(e) => p.onChange(e.target.value)}
          className={p.className}
        >
          {p.allowEmpty !== false && <option value="">{p.emptyLabel || "— Chưa chọn —"}</option>}
          {savedMissing && <option value={p.value}>ID đã lưu: {p.value}</option>}
          {p.dir.roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        {current?.color && (
          <span className="h-3 w-3 shrink-0 rounded-full ring-1 ring-slate-300" style={{ background: current.color }} aria-hidden />
        )}
      </div>
      <DirErrorNote dir={p.dir} />
    </div>
  );
}

/* ── Bản CHỌN NHIỀU có điều khiển (controlled) cho Mini App:
 *    Autoresponder channelIds / roleIds / mentionRoleIds. Giá trị vẫn
 *    là mảng snowflake như payload cũ; ID đã lưu nhưng không còn trong
 *    danh sách hiện chip vàng riêng, xoá tay được, không tự mất. ── */

const chipCls = (on: boolean) =>
  `inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 transition ${
    on ? "bg-[rgb(56,102,204)] text-white ring-[rgb(56,102,204)]" : "bg-white text-slate-600 ring-slate-300 hover:ring-slate-400"
  }`;

export function ChannelMultiPicker(props: {
  dir: GuildDirectory;
  values: string[];
  onChange: (v: string[]) => void;
  className?: string;
  ariaLabel?: string;
}) {
  const known = new Set<string>();
  for (const g of props.dir.groups) for (const c of g.channels) known.add(c.id);
  const toggle = (id: string, on: boolean) =>
    props.onChange(on ? [...new Set([...props.values, id])] : props.values.filter((x) => x !== id));
  const unknown = props.values.filter((id) => !known.has(id));
  return (
    <div>
      <div className={`${props.className || ""} max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2`} aria-label={props.ariaLabel}>
        {props.dir.groups.every((g) => g.channels.length === 0) && (
          <p className="px-1 py-1 text-xs text-slate-400">Không có kênh nào trong danh sách.</p>
        )}
        {props.dir.groups.map((g) => (
          <div key={g.categoryId || "__none"} className="mb-1.5 last:mb-0">
            {g.categoryName && <p className="px-1 pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">{g.categoryName}</p>}
            <div className="flex flex-wrap gap-1.5">
              {g.channels.map((c) => {
                const on = props.values.includes(c.id);
                return (
                  <button key={c.id} type="button" onClick={() => toggle(c.id, !on)} className={chipCls(on)} aria-pressed={on}>
                    #{c.name}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {unknown.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {unknown.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => toggle(id, false)}
                className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-300"
                title="ID đã lưu nhưng không còn trong danh sách kênh — bấm để bỏ"
              >
                ID đã lưu: {id} ✕
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="mt-1 text-xs text-slate-400">Đã chọn {props.values.length} kênh — bấm để bật/tắt. Để trống = mọi kênh.</p>
      <DirErrorNote dir={props.dir} />
    </div>
  );
}

export function RoleMultiPicker(props: {
  dir: GuildDirectory;
  values: string[];
  onChange: (v: string[]) => void;
  className?: string;
  ariaLabel?: string;
  emptyHint?: string;
}) {
  const known = new Map(props.dir.roles.map((r) => [r.id, r]));
  const toggle = (id: string, on: boolean) =>
    props.onChange(on ? [...new Set([...props.values, id])] : props.values.filter((x) => x !== id));
  const unknown = props.values.filter((id) => !known.has(id));
  return (
    <div>
      <div className={`${props.className || ""} max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2`} aria-label={props.ariaLabel}>
        {props.dir.roles.length === 0 && <p className="px-1 py-1 text-xs text-slate-400">Không có role nào trong danh sách.</p>}
        <div className="flex flex-wrap gap-1.5">
          {props.dir.roles.map((r) => {
            const on = props.values.includes(r.id);
            return (
              <button key={r.id} type="button" onClick={() => toggle(r.id, !on)} className={chipCls(on)} aria-pressed={on}>
                {r.color && <span className="h-2 w-2 rounded-full" style={{ background: r.color }} aria-hidden />}
                {r.name}
              </button>
            );
          })}
          {unknown.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => toggle(id, false)}
              className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-300"
              title="ID đã lưu nhưng không còn trong danh sách role — bấm để bỏ"
            >
              ID đã lưu: {id} ✕
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-slate-400">Đã chọn {props.values.length} role — bấm để bật/tắt.{props.emptyHint ? ` ${props.emptyHint}` : ""}</p>
      <DirErrorNote dir={props.dir} />
    </div>
  );
}

/* ── Bản cho form server-action (uncontrolled): giữ state nội bộ và
 *    nhả giá trị qua hidden input đúng `name` cũ — payload không đổi. ── */

export function FormChannelSelect(props: Omit<ChannelSelectProps, "value" | "onChange"> & { name: string; defaultValue?: string }) {
  const [v, setV] = useState(props.defaultValue || "");
  return (
    <>
      <input type="hidden" name={props.name} value={v} />
      <ChannelSelect {...props} value={v} onChange={setV} />
    </>
  );
}

export function FormRoleSelect(props: Omit<RoleSelectProps, "value" | "onChange"> & { name: string; defaultValue?: string }) {
  const [v, setV] = useState(props.defaultValue || "");
  return (
    <>
      <input type="hidden" name={props.name} value={v} />
      <RoleSelect {...props} value={v} onChange={setV} />
    </>
  );
}

/** Chọn NHIỀU role cho các trường lưu dạng chuỗi ID cách nhau bởi dấu
 *  cách (staffRoleIds, adminRoleIds...): checkbox theo danh sách role
 *  + chip cho các ID đã lưu nhưng không còn trong danh sách (vẫn giữ
 *  được, xoá tay được). Hidden input giữ đúng định dạng cũ. */
export function FormRoleMultiPicker(props: {
  name: string;
  defaultValues: string[];
  dir: GuildDirectory;
  className?: string;
}) {
  const [selected, setSelected] = useState<string[]>(props.defaultValues.filter(Boolean));
  const known = new Map(props.dir.roles.map((r) => [r.id, r]));
  const toggle = (id: string, on: boolean) =>
    setSelected((cur) => (on ? [...new Set([...cur, id])] : cur.filter((x) => x !== id)));
  const unknown = selected.filter((id) => !known.has(id));
  return (
    <div>
      <input type="hidden" name={props.name} value={selected.join(" ")} />
      <div className={`${props.className || ""} max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2`}>
        {props.dir.roles.length === 0 && <p className="px-1 py-1 text-xs text-slate-400">Không có role nào trong danh sách.</p>}
        <div className="flex flex-wrap gap-1.5">
          {props.dir.roles.map((r) => {
            const on = selected.includes(r.id);
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => toggle(r.id, !on)}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 transition ${
                  on ? "bg-[rgb(56,102,204)] text-white ring-[rgb(56,102,204)]" : "bg-white text-slate-600 ring-slate-300 hover:ring-slate-400"
                }`}
                aria-pressed={on}
              >
                {r.color && <span className="h-2 w-2 rounded-full" style={{ background: r.color }} aria-hidden />}
                {r.name}
              </button>
            );
          })}
          {unknown.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => toggle(id, false)}
              className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-300"
              title="ID đã lưu nhưng không còn trong danh sách role — bấm để bỏ"
            >
              ID đã lưu: {id} ✕
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-slate-400">Đã chọn {selected.length} role — bấm để bật/tắt.</p>
      <DirErrorNote dir={props.dir} />
    </div>
  );
}

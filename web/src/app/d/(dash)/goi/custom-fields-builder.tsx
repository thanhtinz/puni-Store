"use client";
import { useMemo, useState } from "react";
import {
  CUSTOM_FIELDS_MAX,
  CUSTOM_FIELD_TYPES,
  isChoiceType,
  type CustomFieldDef,
  type CustomFieldType,
} from "@/lib/custom-fields";
import { inputCls, labelCls } from "../ui";

/**
 * TRÌNH DỰNG TRƯỜNG TUỲ CHỈNH CỦA GÓI (Tín lệnh 2026-12-05
 * 12:15 — thay ô gõ tay chuỗi ngăn ";" + dấu * cũ): bấm nút
 * "+ Thêm trường tuỳ chỉnh" mới thêm 1 trường (gói không cần
 * trường nào thì để trống — KHÔNG bắt buộc gói nào cũng có).
 * Mỗi trường: TÊN TRƯỜNG (nhãn khách thấy) · LOẠI TRƯỜNG
 * (chữ một dòng / đoạn văn / số / chọn một / chọn nhiều) ·
 * NỘI DUNG TRƯỜNG (loại chọn: danh sách lựa chọn, mỗi lựa
 * chọn một dòng; loại khác: chữ gợi ý trong ô nhập) · công
 * tắc BẮT BUỘC · nút LÊN/XUỐNG/XOÁ.
 * Giá trị nộp kèm form qua input ẩn "customFieldsJson" (JSON
 * đúng cấu trúc lib/custom-fields) — server action validate
 * lại chặt bằng validateCustomFieldDefs trước khi lưu.
 * Dùng CHUNG cho cả form sửa gói + form thêm gói ở trang
 * Quản lý gói (một khuôn duy nhất).
 */

type Row = {
  label: string;
  type: CustomFieldType;
  required: boolean;
  optionsText: string;
  placeholder: string;
};

const toRow = (d: CustomFieldDef): Row => ({
  label: d.label,
  type: d.type,
  required: d.required,
  optionsText: d.options.join("\n"),
  placeholder: d.placeholder,
});

const toDef = (r: Row): CustomFieldDef => {
  const choice = isChoiceType(r.type);
  return {
    label: r.label.trim(),
    required: r.required,
    type: r.type,
    options: choice
      ? r.optionsText.split(/[\n,]/).map((s) => s.trim()).filter(Boolean)
      : [],
    placeholder: choice ? "" : r.placeholder.trim(),
  };
};

const rowBox: React.CSSProperties = {
  border: "1px solid var(--line-soft)",
  borderRadius: 10,
  padding: "10px 12px",
  background: "#fff",
  display: "grid",
  gap: 8,
};
const miniBtn: React.CSSProperties = {
  border: "1px solid var(--line-soft)",
  background: "#f6f8fb",
  borderRadius: 8,
  padding: "5px 9px",
  fontSize: 12.5,
  fontWeight: 700,
  cursor: "pointer",
  color: "var(--ink)",
  lineHeight: 1.2,
};

export function CustomFieldsBuilder({ initial }: { initial: CustomFieldDef[] }) {
  const [rows, setRows] = useState<Row[]>(() => initial.map(toRow));
  const json = useMemo(() => JSON.stringify(rows.map(toDef)), [rows]);

  const patch = (i: number, p: Partial<Row>) =>
    setRows((cur) => cur.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const remove = (i: number) => setRows((cur) => cur.filter((_, j) => j !== i));
  const move = (i: number, dir: -1 | 1) =>
    setRows((cur) => {
      const j = i + dir;
      if (j < 0 || j >= cur.length) return cur;
      const next = [...cur];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const add = () =>
    setRows((cur) =>
      cur.length >= CUSTOM_FIELDS_MAX
        ? cur
        : [...cur, { label: "", type: "text" as CustomFieldType, required: false, optionsText: "", placeholder: "" }],
    );

  return (
    <div className="w-full">
      <span className={labelCls}>
        Trường tuỳ chỉnh khách phải cung cấp (không cần thì để trống — bấm nút để thêm từng trường)
      </span>
      <input type="hidden" name="customFieldsJson" value={json} />
      {rows.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--muted)", margin: "2px 0 8px" }}>
          Gói này không hỏi thêm thông tin nào.
        </p>
      ) : (
        <div style={{ display: "grid", gap: 8, marginBottom: 8 }}>
          {rows.map((r, i) => {
            const choice = isChoiceType(r.type);
            return (
              <div key={i} style={rowBox}>
                <div className="flex flex-wrap items-end gap-2">
                  <div style={{ flex: "2 1 180px" }}>
                    <label className={labelCls}>Tên trường</label>
                    <input
                      value={r.label}
                      onChange={(e) => patch(i, { label: e.target.value })}
                      className={inputCls}
                      placeholder="Ví dụ: Email nâng cấp"
                      maxLength={60}
                    />
                  </div>
                  <div style={{ flex: "1 1 150px" }}>
                    <label className={labelCls}>Loại trường</label>
                    <select
                      value={r.type}
                      onChange={(e) => patch(i, { type: e.target.value as CustomFieldType })}
                      className={inputCls}
                    >
                      {CUSTOM_FIELD_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>{t.label}</option>
                      ))}
                    </select>
                  </div>
                  <label
                    className="flex items-center gap-1.5"
                    style={{ fontSize: 13, fontWeight: 700, color: "var(--ink)", paddingBottom: 9, cursor: "pointer" }}
                  >
                    <input
                      type="checkbox"
                      checked={r.required}
                      onChange={(e) => patch(i, { required: e.target.checked })}
                      style={{ width: 16, height: 16, accentColor: "#2563EB" }}
                    />
                    Bắt buộc
                  </label>
                  <div className="flex items-center gap-1" style={{ paddingBottom: 5 }}>
                    <button type="button" style={miniBtn} onClick={() => move(i, -1)} disabled={i === 0} title="Lên">↑</button>
                    <button type="button" style={miniBtn} onClick={() => move(i, 1)} disabled={i === rows.length - 1} title="Xuống">↓</button>
                    <button
                      type="button"
                      style={{ ...miniBtn, color: "#B3261E", borderColor: "#F0C8C4" }}
                      onClick={() => remove(i)}
                      title="Xoá trường"
                    >
                      Xoá
                    </button>
                  </div>
                </div>
                {choice ? (
                  <div>
                    <label className={labelCls}>Nội dung trường — danh sách lựa chọn cho khách chọn (mỗi lựa chọn một dòng)</label>
                    <textarea
                      value={r.optionsText}
                      onChange={(e) => patch(i, { optionsText: e.target.value })}
                      className={inputCls}
                      rows={3}
                      placeholder={"Ví dụ:\nGói cá nhân\nGói gia đình"}
                      style={{ resize: "vertical", lineHeight: 1.5 }}
                    />
                  </div>
                ) : (
                  <div>
                    <label className={labelCls}>Nội dung trường — chữ gợi ý hiện trong ô nhập (không bắt buộc)</label>
                    <input
                      value={r.placeholder}
                      onChange={(e) => patch(i, { placeholder: e.target.value })}
                      className={inputCls}
                      placeholder="Ví dụ: Nhập email tài khoản cần nâng cấp"
                      maxLength={120}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <button
        type="button"
        className="btn ghost sm"
        onClick={add}
        disabled={rows.length >= CUSTOM_FIELDS_MAX}
      >
        + Thêm trường tuỳ chỉnh
      </button>
      {rows.length >= CUSTOM_FIELDS_MAX ? (
        <span style={{ fontSize: 12.5, color: "var(--muted)", marginLeft: 8 }}>
          Tối đa {CUSTOM_FIELDS_MAX} trường cho một gói.
        </span>
      ) : null}
    </div>
  );
}

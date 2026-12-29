"use client";
import type { CustomFieldDef } from "@/lib/custom-fields";
import { splitMultiValue } from "@/lib/custom-fields";

/**
 * Ô NHẬP TRƯỜNG TUỲ CHỈNH — DÙNG CHUNG mọi form mua phía
 * khách (panel Premium web, panel catalog trong shop, drawer
 * giỏ): render ĐÚNG KIỂU Ô theo loại trường admin đã khai
 * (Tín lệnh 2026-12-05 12:15): text = ô chữ một dòng ·
 * textarea = ô đoạn văn · number = ô số · select = dropdown
 * chọn một · multiselect = danh sách checkbox chọn nhiều.
 * Giá trị luôn là CHUỖI trong customData (chọn nhiều nối bằng
 * ", " — khớp sanitize ở server lib/custom-fields).
 * token màu truyền từ bề mặt chứa (mỗi panel có bộ LINE/MUTED
 * riêng) để không phá ngôn ngữ giao diện của từng panel.
 */
export function CustomFieldInput({
  def,
  value,
  onChange,
  line = "#E7EDF2",
  en = false,
  ru = false,
}: {
  def: CustomFieldDef;
  value: string;
  onChange: (v: string) => void;
  line?: string;
  en?: boolean;
  ru?: boolean;
}) {
  const baseStyle: React.CSSProperties = {
    border: `1px solid ${line}`,
    borderRadius: 12,
    padding: "11px 13px",
    fontSize: 16,
    fontFamily: "inherit",
    background: "var(--shop-paper, #fff)",
    color: "var(--shop-color, #211d36)",
  };

  if (def.type === "textarea") {
    return (
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={def.placeholder || undefined}
        required={def.required}
        rows={3}
        autoComplete="off"
        aria-label={def.label} className="w-full focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{ ...baseStyle, resize: "vertical", lineHeight: 1.5 }}
      />
    );
  }

  if (def.type === "number") {
    return (
      <input
        type="number"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={def.placeholder || undefined}
        required={def.required}
        autoComplete="off"
        aria-label={def.label} className="w-full focus-visible:outline-2 focus-visible:outline-offset-2"
        style={baseStyle}
      />
    );
  }

  if (def.type === "select") {
    return (
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={def.required}
        aria-label={def.label} className="w-full focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{ ...baseStyle, appearance: "auto" }}
      >
        <option value="">{ru ? "Выберите вариант" : en ? "Select an option" : "Chọn một mục"}</option>
        {def.options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    );
  }

  if (def.type === "multiselect") {
    const picked = splitMultiValue(value);
    const toggle = (opt: string, on: boolean) => {
      const set = new Set(picked);
      if (on) set.add(opt);
      else set.delete(opt);
      // Lưu theo ĐÚNG thứ tự lựa chọn đã khai (khớp server).
      onChange(def.options.filter((o) => set.has(o)).join(", "));
    };
    return (
      <div role="group" aria-label={def.label} className="grid gap-1.5" style={{ border: `1px solid ${line}`, borderRadius: 12, padding: "9px 12px", background: "var(--shop-paper, #fff)", color: "var(--shop-color, #211d36)" }}>
        {def.options.map((o) => {
          const on = picked.includes(o);
          return (
            <label key={o} className="flex items-center gap-2" style={{ fontSize: 14, cursor: "pointer", padding: "3px 0" }}>
              <input
                type="checkbox"
                checked={on}
                onChange={(e) => toggle(o, e.target.checked)}
                style={{ width: 16, height: 16, accentColor: "#2563EB", flexShrink: 0 }}
              />
              <span>{o}</span>
            </label>
          );
        })}
      </div>
    );
  }

  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={def.placeholder || undefined}
      required={def.required}
      autoComplete="off"
      aria-label={def.label} className="w-full focus-visible:outline-2 focus-visible:outline-offset-2"
      style={baseStyle}
    />
  );
}

/** Nhãn trường kèm dấu * bắt buộc / chú thích không bắt buộc —
 *  dùng chung để mọi panel ghi nhãn một kiểu. */
export function CustomFieldLabel({
  def,
  muted,
  en = false,
  ru = false,
  fontSize = 12.5,
}: {
  def: CustomFieldDef;
  muted: string;
  en?: boolean;
  ru?: boolean;
  fontSize?: number;
}) {
  return (
    <span style={{ fontSize, fontWeight: 700, color: muted, display: "block", marginBottom: 5 }}>
      {def.label}
      {def.required
        ? <span style={{ color: "#B3261E" }}> *</span>
        : <span style={{ fontWeight: 600 }}> ({ru ? "необязательно" : en ? "optional" : "không bắt buộc"})</span>}
    </span>
  );
}

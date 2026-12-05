// TRƯỜNG TUỲ CHỈNH CỦA GÓI — phía WEB (Tín lệnh 2026-12-03
// 19:37; TRÌNH DỰNG + LOẠI TRƯỜNG: Tín lệnh 2026-12-05 12:15):
// CÙNG LUẬT với lõi của bot (repo puni-Store,
// src/lib/order-info-core.ts — hai repo tách hẳn nên giữ bản
// mirror tối thiểu này, đổi luật phải đổi cả hai nơi): admin
// khai báo danh sách trường trên gói (Variant.customFields, JSON
// [{label, required, type, options, placeholder}]); khách mua
// trên web điền TRƯỚC khi tạo đơn (form mua render đúng kiểu ô
// theo type, server kiểm lại khi tạo đơn trong
// createPuniWebOrder); dữ liệu lưu vào Order.customData (JSON
// {label: value} — chọn nhiều lưu nối bằng ", "); đơn chưa thu
// được ở bước đặt (Discord/staff) thì bot ping hỏi sau thanh
// toán (loại chọn: bot liệt kê lựa chọn trong tin hỏi).
//
// LOẠI TRƯỜNG (2026-12-05): text = chữ một dòng · textarea =
// đoạn văn nhiều dòng · number = số · select = chọn một từ
// danh sách · multiselect = chọn nhiều từ danh sách. Định
// nghĩa CŨ chỉ có {label, required} -> mặc định type "text",
// options [], placeholder "" (tương thích ngược hoàn toàn).

export type CustomFieldType = "text" | "textarea" | "number" | "select" | "multiselect";

export const CUSTOM_FIELD_TYPES: { value: CustomFieldType; label: string }[] = [
  { value: "text", label: "Chữ một dòng" },
  { value: "textarea", label: "Đoạn văn nhiều dòng" },
  { value: "number", label: "Số" },
  { value: "select", label: "Chọn một từ danh sách" },
  { value: "multiselect", label: "Chọn nhiều từ danh sách" },
];

export interface CustomFieldDef {
  label: string;
  required: boolean;
  type: CustomFieldType;
  /** Danh sách lựa chọn — chỉ dùng cho select/multiselect. */
  options: string[];
  /** Chữ gợi ý trong ô nhập — dùng cho text/textarea/number. */
  placeholder: string;
}

export const CUSTOM_FIELDS_MAX = 10;
export const CUSTOM_FIELD_LABEL_MAX = 60;
export const CUSTOM_FIELD_VALUE_MAX = 1000;
export const CUSTOM_FIELD_OPTIONS_MAX = 30;
export const CUSTOM_FIELD_OPTION_MAX = 80;
export const CUSTOM_FIELD_PLACEHOLDER_MAX = 120;
/** Ngăn cách giá trị chọn nhiều khi lưu vào customData. */
export const CUSTOM_MULTI_SEP = ", ";

export function isChoiceType(t: CustomFieldType): boolean {
  return t === "select" || t === "multiselect";
}

export function foldFieldLabel(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

function normType(raw: unknown): CustomFieldType {
  return raw === "textarea" || raw === "number" || raw === "select" || raw === "multiselect" ? raw : "text";
}

/** Chuẩn hoá danh sách lựa chọn thô (mảng chuỗi hoặc chuỗi ngăn
 *  bằng xuống dòng/phẩy ở form cũ) -> mảng sạch: cắt độ dài,
 *  bỏ rỗng, khử trùng theo nhãn gập dấu, giữ thứ tự khai báo. */
export function normalizeFieldOptions(raw: unknown): string[] {
  let parts: unknown[] = [];
  if (Array.isArray(raw)) parts = raw;
  else if (typeof raw === "string") parts = raw.split(/[\n,]/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    if (typeof p !== "string") continue;
    const v = p.trim().slice(0, CUSTOM_FIELD_OPTION_MAX);
    if (!v) continue;
    const key = foldFieldLabel(v);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
    if (out.length >= CUSTOM_FIELD_OPTIONS_MAX) break;
  }
  return out;
}

function normPlaceholder(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().slice(0, CUSTOM_FIELD_PLACEHOLDER_MAX) : "";
}

/** Đọc định nghĩa trường từ JSON thô — hỏng thì coi như không
 *  có trường (fail-soft ở tầng đọc; tầng ghi validate chặt).
 *  Định nghĩa cũ {label, required} đọc lên thành type "text". */
export function parseCustomFieldDefs(raw: string | null | undefined): CustomFieldDef[] {
  if (!raw) return [];
  let arr: unknown;
  try {
    arr = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  const out: CustomFieldDef[] = [];
  const seen = new Set<string>();
  for (const it of arr) {
    if (!it || typeof it !== "object") continue;
    const o = it as { label?: unknown; required?: unknown; type?: unknown; options?: unknown; placeholder?: unknown };
    const label = typeof o.label === "string" ? o.label.trim() : "";
    if (!label || label.length > CUSTOM_FIELD_LABEL_MAX) continue;
    const key = foldFieldLabel(label);
    if (seen.has(key)) continue;
    seen.add(key);
    const type = normType(o.type);
    out.push({
      label,
      required: o.required === true,
      type,
      options: isChoiceType(type) ? normalizeFieldOptions(o.options) : [],
      placeholder: isChoiceType(type) ? "" : normPlaceholder(o.placeholder),
    });
    if (out.length >= CUSTOM_FIELDS_MAX) break;
  }
  return out;
}

/** Validate lúc ADMIN LƯU định nghĩa (tầng ghi — chặt, lỗi rõ). */
export function validateCustomFieldDefs(input: unknown): { ok: true; defs: CustomFieldDef[] } | { ok: false; error: string } {
  if (input === null || input === undefined || input === "") return { ok: true, defs: [] };
  let arr: unknown = input;
  if (typeof input === "string") {
    try {
      arr = JSON.parse(input);
    } catch {
      return { ok: false, error: "Danh sách trường tuỳ chỉnh không đúng định dạng JSON." };
    }
  }
  if (!Array.isArray(arr)) return { ok: false, error: "Danh sách trường tuỳ chỉnh phải là một danh sách." };
  if (arr.length > CUSTOM_FIELDS_MAX) return { ok: false, error: `Một gói tối đa ${CUSTOM_FIELDS_MAX} trường tuỳ chỉnh.` };
  const defs: CustomFieldDef[] = [];
  const seen = new Set<string>();
  for (const it of arr) {
    if (!it || typeof it !== "object") return { ok: false, error: "Mỗi trường tuỳ chỉnh phải gồm tên trường + cờ bắt buộc." };
    const o = it as { label?: unknown; required?: unknown; type?: unknown; options?: unknown; placeholder?: unknown };
    const label = typeof o.label === "string" ? o.label.trim() : "";
    if (!label) return { ok: false, error: "Tên trường tuỳ chỉnh không được trống." };
    if (label.length > CUSTOM_FIELD_LABEL_MAX) return { ok: false, error: `Tên trường tối đa ${CUSTOM_FIELD_LABEL_MAX} ký tự.` };
    const key = foldFieldLabel(label);
    if (seen.has(key)) return { ok: false, error: `Trùng tên trường "${label}".` };
    seen.add(key);
    if (o.type !== undefined && o.type !== null && o.type !== "" && !CUSTOM_FIELD_TYPES.some((t) => t.value === o.type)) {
      return { ok: false, error: `Loại trường của "${label}" không hợp lệ.` };
    }
    const type = normType(o.type);
    let options: string[] = [];
    if (isChoiceType(type)) {
      if (Array.isArray(o.options) && o.options.some((p) => typeof p !== "string")) {
        return { ok: false, error: `Lựa chọn của trường "${label}" phải là chữ.` };
      }
      options = normalizeFieldOptions(o.options);
      if (options.length === 0) return { ok: false, error: `Trường chọn "${label}" cần ít nhất 1 lựa chọn.` };
    }
    const placeholder = typeof o.placeholder === "string" ? o.placeholder.trim() : "";
    if (placeholder.length > CUSTOM_FIELD_PLACEHOLDER_MAX) {
      return { ok: false, error: `Chữ gợi ý của trường "${label}" tối đa ${CUSTOM_FIELD_PLACEHOLDER_MAX} ký tự.` };
    }
    defs.push({ label, required: o.required === true, type, options, placeholder: isChoiceType(type) ? "" : placeholder });
  }
  return { ok: true, defs };
}

export function parseCustomData(raw: string | null | undefined): Record<string, string> {
  if (!raw) return {};
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (typeof v === "string" && v.trim()) out[k] = v;
  }
  return out;
}

export function customDataValue(data: Record<string, string>, label: string): string {
  const key = foldFieldLabel(label);
  for (const [k, v] of Object.entries(data)) {
    if (foldFieldLabel(k) === key) return v;
  }
  return "";
}

/** Tách giá trị chọn nhiều đã lưu (nối bằng ", ") thành mảng. */
export function splitMultiValue(value: string): string[] {
  return (value || "")
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Chuẩn hoá 1 giá trị khách gửi THEO LOẠI TRƯỜNG (chốt ở
 *  server — client render đúng kiểu chỉ là lớp ngoài):
 *  - select: chỉ nhận giá trị khớp 1 lựa chọn (chịu lỗi
 *    dấu/hoa thường, trả về đúng văn lựa chọn đã khai).
 *  - multiselect: nhận chuỗi hoặc mảng, chỉ giữ các lựa chọn
 *    hợp lệ, khử trùng, nối bằng ", " theo thứ tự khai báo.
 *  - number: chỉ nhận dạng số (nguyên hoặc thập phân).
 *  - text/textarea: cắt độ dài như cũ.
 *  Giá trị không hợp lệ -> "" (trường bắt buộc sẽ bị
 *  missingRequiredFields chặn tiếp). */
export function sanitizeFieldValue(def: CustomFieldDef, raw: unknown): string {
  if (def.type === "multiselect") {
    const parts = Array.isArray(raw) ? raw : splitMultiValue(typeof raw === "string" ? raw : "");
    const picked = new Set<string>();
    for (const p of parts) {
      if (typeof p !== "string") continue;
      const hit = def.options.find((o) => foldFieldLabel(o) === foldFieldLabel(p));
      if (hit) picked.add(hit);
    }
    return def.options.filter((o) => picked.has(o)).join(CUSTOM_MULTI_SEP).slice(0, CUSTOM_FIELD_VALUE_MAX);
  }
  const v = typeof raw === "string" ? raw.trim() : "";
  if (!v) return "";
  if (def.type === "select") {
    const hit = def.options.find((o) => foldFieldLabel(o) === foldFieldLabel(v));
    return hit || "";
  }
  if (def.type === "number") {
    return /^-?\d+([.,]\d+)?$/.test(v) ? v.slice(0, CUSTOM_FIELD_VALUE_MAX) : "";
  }
  return v.slice(0, CUSTOM_FIELD_VALUE_MAX);
}

/** Lọc dữ liệu khách gửi về ĐÚNG các trường đã định nghĩa
 *  (bỏ nhãn lạ, chuẩn hoá theo loại) — dùng khi tạo đơn web. */
export function sanitizeCustomData(defs: CustomFieldDef[], input: Record<string, unknown> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input || typeof input !== "object") return out;
  for (const d of defs) {
    let raw: unknown = customDataValue(input as Record<string, string>, d.label);
    if (raw === "" || raw === undefined) raw = (input as Record<string, unknown>)[d.label];
    const v = sanitizeFieldValue(d, raw);
    if (v) out[d.label] = v;
  }
  return out;
}

export function missingRequiredFields(defs: CustomFieldDef[], data: Record<string, string>): CustomFieldDef[] {
  return defs.filter((d) => d.required && !customDataValue(data, d.label).trim());
}

/** Hình hiển thị dùng chung cho chi tiết đơn (admin + staff):
 *  từng trường kèm giá trị khách đã gửi + cờ đang chờ thông tin. */
export interface CustomInfoView {
  fields: { label: string; required: boolean; value: string }[];
  awaiting: boolean;
  requestedAt: string | null;
  completedAt: string | null;
}

export function buildCustomInfoView(input: {
  defs: CustomFieldDef[];
  customData: string | null;
  status: string;
  infoRequestedAt: unknown;
  infoCompletedAt: unknown;
}): CustomInfoView | null {
  if (input.defs.length === 0) return null;
  const data = parseCustomData(input.customData);
  const fields = input.defs.map((d) => ({ label: d.label, required: d.required, value: customDataValue(data, d.label) }));
  const missing = missingRequiredFields(input.defs, data);
  const awaiting = missing.length > 0 && !["CANCELED", "REFUNDED"].includes(input.status);
  const iso = (v: unknown): string | null => {
    if (!v) return null;
    const d = v instanceof Date ? v : new Date(String(v));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  };
  return { fields, awaiting, requestedAt: iso(input.infoRequestedAt), completedAt: iso(input.infoCompletedAt) };
}

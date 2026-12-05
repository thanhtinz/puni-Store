// TRƯỜNG TUỲ CHỈNH CỦA GÓI — phía WEB (Tín lệnh 2026-12-03
// 19:37): CÙNG LUẬT với lõi của bot (repo puni-Store,
// src/lib/order-info-core.ts — hai repo tách hẳn nên giữ bản
// mirror tối thiểu này, đổi luật phải đổi cả hai nơi): admin
// khai báo danh sách trường trên gói (Variant.customFields, JSON
// [{label, required}]); khách mua trên web điền TRƯỚC khi tạo
// đơn (form mua render các trường này, server kiểm lại khi tạo
// đơn trong createPuniWebOrder); dữ liệu lưu vào
// Order.customData (JSON {label: value}); đơn chưa thu được ở
// bước đặt (Discord/staff) thì bot ping hỏi sau thanh toán.

export interface CustomFieldDef {
  label: string;
  required: boolean;
}

export const CUSTOM_FIELDS_MAX = 10;
export const CUSTOM_FIELD_LABEL_MAX = 60;
export const CUSTOM_FIELD_VALUE_MAX = 1000;

export function foldFieldLabel(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

/** Đọc định nghĩa trường từ JSON thô — hỏng thì coi như không
 *  có trường (fail-soft ở tầng đọc; tầng ghi validate chặt). */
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
    const label = typeof (it as { label?: unknown }).label === "string" ? (it as { label: string }).label.trim() : "";
    if (!label || label.length > CUSTOM_FIELD_LABEL_MAX) continue;
    const key = foldFieldLabel(label);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, required: (it as { required?: unknown }).required === true });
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
    const label = typeof (it as { label?: unknown }).label === "string" ? (it as { label: string }).label.trim() : "";
    if (!label) return { ok: false, error: "Tên trường tuỳ chỉnh không được trống." };
    if (label.length > CUSTOM_FIELD_LABEL_MAX) return { ok: false, error: `Tên trường tối đa ${CUSTOM_FIELD_LABEL_MAX} ký tự.` };
    const key = foldFieldLabel(label);
    if (seen.has(key)) return { ok: false, error: `Trùng tên trường "${label}".` };
    seen.add(key);
    defs.push({ label, required: (it as { required?: unknown }).required === true });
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

/** Lọc dữ liệu khách gửi về ĐÚNG các trường đã định nghĩa
 *  (bỏ nhãn lạ, cắt độ dài) — dùng khi tạo đơn web. */
export function sanitizeCustomData(defs: CustomFieldDef[], input: Record<string, unknown> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input || typeof input !== "object") return out;
  for (const d of defs) {
    const raw = customDataValue(input as Record<string, string>, d.label) || (typeof input[d.label] === "string" ? (input[d.label] as string) : "");
    const v = typeof raw === "string" ? raw.trim().slice(0, CUSTOM_FIELD_VALUE_MAX) : "";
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

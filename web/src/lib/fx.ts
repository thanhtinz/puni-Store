/**
 * TỈ GIÁ — service phía server. Nguồn: open.er-api.com (endpoint
 * mở của ExchangeRate-API, KHÔNG cần key; điều khoản free của họ
 * cho phép dùng cho hiển thị tỉ giá, dữ liệu cập nhật ~mỗi ngày).
 *
 * Luật vận hành (chốt 2026-12-02):
 * - Snapshot lưu trong Setting `fx_snapshot_json` (web DB) kèm
 *   fetchedAt; chỉ giữ 15 tiền tệ shop hỗ trợ + USD/VND.
 * - Làm mới LƯỜI: đọc mà thấy cũ hơn 1 giờ thì tự lấy lại — không
 *   phụ thuộc cron. Lấy lỗi -> trả bản lưu gần nhất + stale=true.
 * - Thiếu hẳn snapshot (chưa từng lấy được) -> trả null; tầng hiển
 *   thị khi đó lùi về giá VNĐ gốc, KHÔNG chặn hiển thị giá.
 */
import { getSettings, setSetting } from "./settings";
import { CURRENCY_CODES, type FxSnapshot } from "./money";

export const FX_SETTING_KEY = "fx_snapshot_json";
const FX_URL = "https://open.er-api.com/v6/latest/USD";
const STALE_MS = 60 * 60 * 1000; // 1 giờ
const MEM_TTL_MS = 60 * 1000;

let mem: { snap: FxSnapshot | null; at: number } | null = null;
let inflight: Promise<FxSnapshot | null> | null = null;

export function parseFxSnapshot(raw: unknown): FxSnapshot | null {
  try {
    const j = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!j || typeof j !== "object") return null;
    const o = j as Record<string, unknown>;
    const ratesIn = (o.rates ?? {}) as Record<string, unknown>;
    const rates: Record<string, number> = {};
    for (const code of CURRENCY_CODES) {
      const v = Number(ratesIn[code]);
      if (!Number.isFinite(v) || v <= 0) return null;
      rates[code] = v;
    }
    const fetchedAt = Number(o.fetchedAt);
    if (!Number.isFinite(fetchedAt) || fetchedAt <= 0) return null;
    return { base: "USD", rates, fetchedAt, stale: o.stale === true };
  } catch {
    return null;
  }
}

/** Lấy snapshot tươi từ nguồn ngoài; lỗi -> throw (caller xử lý). */
export async function fetchFxFresh(fetchFn: typeof fetch = fetch): Promise<FxSnapshot> {
  const res = await fetchFn(FX_URL, {
    signal: AbortSignal.timeout(8000),
    headers: { "user-agent": "punistore-fx/1.0" },
  });
  if (!res.ok) throw new Error(`fx_http_${res.status}`);
  const j = (await res.json()) as { result?: string; rates?: Record<string, unknown> };
  if (j.result !== "success" || !j.rates) throw new Error("fx_bad_payload");
  const rates: Record<string, number> = {};
  for (const code of CURRENCY_CODES) {
    const v = Number(j.rates[code]);
    if (!Number.isFinite(v) || v <= 0) throw new Error(`fx_missing_${code}`);
    rates[code] = v;
  }
  return { base: "USD", rates, fetchedAt: Date.now(), stale: false };
}

async function loadStored(): Promise<FxSnapshot | null> {
  try {
    const s = await getSettings();
    return parseFxSnapshot(s[FX_SETTING_KEY]);
  } catch {
    return null;
  }
}

/** Snapshot tỉ giá hiện hành (làm mới lười theo luật 1 giờ). */
export async function getFxSnapshot(): Promise<FxSnapshot | null> {
  const now = Date.now();
  if (mem && now - mem.at < MEM_TTL_MS) return mem.snap;
  const stored = await loadStored();
  if (stored && now - stored.fetchedAt < STALE_MS) {
    mem = { snap: stored, at: now };
    return stored;
  }
  if (!inflight) {
    inflight = (async () => {
      try {
        const fresh = await fetchFxFresh();
        try {
          await setSetting(FX_SETTING_KEY, JSON.stringify(fresh));
        } catch { /* lưu lỗi vẫn trả bản tươi cho lần đọc này */ }
        mem = { snap: fresh, at: Date.now() };
        return fresh;
      } catch {
        const fallback = stored ? { ...stored, stale: true } : null;
        mem = { snap: fallback, at: Date.now() };
        return fallback;
      } finally {
        inflight = null;
      }
    })();
  }
  return inflight;
}

/** Ép lấy lại ngay (nút làm mới ở trang admin Ngôn ngữ & tiền tệ). */
export async function refreshFxSnapshot(): Promise<FxSnapshot | null> {
  try {
    const fresh = await fetchFxFresh();
    await setSetting(FX_SETTING_KEY, JSON.stringify(fresh)).catch(() => {});
    mem = { snap: fresh, at: Date.now() };
    return fresh;
  } catch {
    const stored = await loadStored();
    return stored ? { ...stored, stale: true } : null;
  }
}

import { getSettings, setSetting } from "./settings";

/**
 * HIỆU ỨNG HỒ SƠ (profile effect) cho Mini App /user — Tín lệnh
 * 2026-11-30. Đường dữ liệu ĐÃ KIỂM CHỨNG bằng probe sống:
 *
 *  - Bot token: GET /users/{id}/profile -> 403 NGUYÊN VĂN
 *    {"message":"Bots cannot use this endpoint","code":20001};
 *    GET /user-profile-effects -> 404. Bot KHÔNG có đường nào
 *    lấy hiệu ứng hồ sơ của user.
 *  - Đường còn lại: access token OAuth CỦA CHÍNH USER tại thời
 *    điểm authorize mở Mini App (createActivitySessionFromCode
 *    trong lib/discord-activity còn giữ token trong tay) — thử
 *    gọi profile endpoint bằng Bearer đó, trích profile_effect
 *    + tra catalog /user-profile-effects (cùng Bearer) lấy cấu
 *    hình lớp hiệu ứng, rồi LƯU CACHE theo Discord ID vào bảng
 *    Setting (key puni_profile_effect_<discordId>, JSON). Token
 *    KHÔNG BAO GIỜ được lưu — chỉ dữ liệu hiệu ứng đã trích.
 *    Mọi bước đều FAIL-SOFT + ghi log kết quả gọi (status) để
 *    lần mở /user tiếp theo là bằng chứng sống đường này có
 *    chạy được hay không.
 *
 * Cache ghi đè mỗi lần authorize thành công có gọi được profile
 * endpoint (kể cả kết quả "không có effect" — user gỡ effect
 * thì cache phải sạch theo). Lần gọi lỗi (mạng/Discord từ chối)
 * thì GIỮ cache cũ, không xoá oan.
 */

const API_BASE = "https://discord.com/api/v10";

/** 1 lớp ảnh của hiệu ứng (APNG) theo cấu hình catalog Discord:
 *  src + vị trí (x, y trong hệ toạ độ canvas của effect) +
 *  zIndex (lớp âm nằm sau nội dung thẻ, dương phủ lên trên) +
 *  loop. UI phủ full thẻ theo thứ tự zIndex — xem activity-user. */
export type PuniProfileEffectLayer = {
  src: string;
  x: number;
  y: number;
  zIndex: number;
  loop: boolean;
};

/** Dữ liệu render hiệu ứng đã chuẩn hoá từ 1 profile effect
 *  config của catalog: các lớp APNG + bản giảm chuyển động
 *  (reducedMotionSrc, APNG ít động) + khung tĩnh (staticFrameSrc,
 *  PNG) cho prefers-reduced-motion. */
export type PuniProfileEffectRender = {
  id: string;
  title: string | null;
  animationType: number;
  layers: PuniProfileEffectLayer[];
  reducedMotionSrc: string | null;
  staticFrameSrc: string | null;
};

/** Bản cache đã lưu cho 1 user: effectId null = user KHÔNG đeo
 *  effect (đã xác nhận qua lần gọi thành công); render null =
 *  có effectId nhưng chưa tra được cấu hình trong catalog. */
export type StoredPuniProfileEffect = {
  effectId: string | null;
  render: PuniProfileEffectRender | null;
  fetchedAt: string;
};

export function profileEffectSettingKey(discordId: string): string {
  return `puni_profile_effect_${discordId}`;
}

function strOrNull(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

function numOr(v: unknown, dflt: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}

/** Trích ID hiệu ứng hồ sơ từ body của GET /users/{id}/profile
 *  (bản user): các hình dạng đã biết — profile_effect: { id } /
 *  { sku_id } ở gốc, hoặc user_profile.profile_effect_id. Không
 *  có effect -> null. Hàm thuần — test trực tiếp. */
export function extractProfileEffectId(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, any>;
  const pe = b.profile_effect;
  if (pe && typeof pe === "object") {
    return strOrNull(pe.id) ?? strOrNull(pe.sku_id);
  }
  if (typeof pe === "string" && pe) return pe;
  const up = b.user_profile;
  if (up && typeof up === "object") return strOrNull(up.profile_effect_id);
  return strOrNull(b.profile_effect_id);
}

/** Tìm config của 1 effect trong body catalog
 *  GET /user-profile-effects ({ profile_effect_configs: [...] })
 *  theo id HOẶC sku_id. Không thấy -> null. Hàm thuần. */
export function findProfileEffectConfig(catalogBody: unknown, effectId: string): Record<string, any> | null {
  if (!catalogBody || typeof catalogBody !== "object") return null;
  const list = (catalogBody as Record<string, any>).profile_effect_configs;
  if (!Array.isArray(list)) return null;
  for (const c of list) {
    if (!c || typeof c !== "object") continue;
    if (String(c.id ?? "") === effectId || String(c.sku_id ?? "") === effectId) return c as Record<string, any>;
  }
  return null;
}

/** Chuẩn hoá 1 profile effect config của catalog -> dữ liệu
 *  render cho UI. Config không có lớp nào VÀ không có bản giảm
 *  chuyển động/khung tĩnh -> null (không có gì để hiện). Hàm
 *  thuần — test trực tiếp bằng fixture đúng hình dạng catalog. */
export function buildProfileEffectRender(config: unknown): PuniProfileEffectRender | null {
  if (!config || typeof config !== "object" || Array.isArray(config)) return null;
  const c = config as Record<string, any>;
  const id = strOrNull(c.id) ?? strOrNull(c.sku_id);
  if (!id) return null;
  const layersRaw = Array.isArray(c.effects) ? c.effects : [];
  const layers: PuniProfileEffectLayer[] = [];
  for (const l of layersRaw) {
    if (!l || typeof l !== "object") continue;
    const src = strOrNull(l.src);
    if (!src) continue;
    const pos = l.position && typeof l.position === "object" ? l.position : {};
    layers.push({
      src,
      x: numOr(pos.x, 0),
      y: numOr(pos.y, 0),
      zIndex: numOr(l.zIndex, 0),
      loop: l.loop !== false,
    });
  }
  layers.sort((a, b) => a.zIndex - b.zIndex);
  const render: PuniProfileEffectRender = {
    id,
    title: strOrNull(c.title),
    animationType: numOr(c.animationType, 0),
    layers,
    reducedMotionSrc: strOrNull(c.reducedMotionSrc),
    staticFrameSrc: strOrNull(c.staticFrameSrc),
  };
  if (!render.layers.length && !render.reducedMotionSrc && !render.staticFrameSrc) return null;
  return render;
}

/** Đọc bản cache đã lưu (chuỗi JSON trong Setting) -> object.
 *  Rỗng/hỏng -> null. Hàm thuần — test trực tiếp. */
export function parseStoredProfileEffect(raw: string | null | undefined): StoredPuniProfileEffect | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    if (!j || typeof j !== "object") return null;
    const render = j.render && typeof j.render === "object" && typeof j.render.id === "string"
      ? (j.render as PuniProfileEffectRender)
      : null;
    return {
      effectId: strOrNull(j.effectId) ?? (render ? render.id : null),
      render,
      fetchedAt: typeof j.fetchedAt === "string" ? j.fetchedAt : "",
    };
  } catch {
    return null;
  }
}

/** Dữ liệu render hiệu ứng của 1 user từ cache (Setting). Chưa
 *  từng bắt được / user không đeo effect / cache hỏng -> null
 *  sạch (UI không phủ lớp hiệu ứng). Không ném lỗi. */
export async function getStoredPuniProfileEffectRender(discordId: string): Promise<PuniProfileEffectRender | null> {
  if (!/^\d{5,25}$/.test(discordId || "")) return null;
  const s = await getSettings().catch(() => null);
  const stored = parseStoredProfileEffect(s?.[profileEffectSettingKey(discordId)]);
  return stored?.render ?? null;
}

async function bearerGet(accessToken: string, path: string): Promise<{ status: number; body: any | null }> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(4000),
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  } catch (e) {
    return { status: 0, body: { error: String((e as Error)?.message || e) } };
  }
}

/**
 * BẮT hiệu ứng hồ sơ của user NGAY TẠI OAuth callback, lúc
 * access token của chính user còn trong tay (token KHÔNG được
 * lưu ở bất cứ đâu). Thử lần lượt /users/@me/profile rồi
 * /users/{id}/profile bằng Bearer; gọi được (200) thì trích
 * effectId, tra tiếp catalog /user-profile-effects (cùng
 * Bearer) lấy cấu hình render, rồi ghi đè cache. Mọi kết quả
 * gọi đều ghi LOG kèm status — đó là bằng chứng sống cho lần
 * mở /user tiếp theo. Hàm này KHÔNG BAO GIỜ ném lỗi và không
 * chặn phiên: lỗi thì giữ cache cũ.
 */
export async function capturePuniProfileEffect(discordId: string, accessToken: string): Promise<void> {
  const tag = `[activity] profile-effect user=${discordId}`;
  try {
    if (!/^\d{5,25}$/.test(discordId || "") || !accessToken) {
      console.log(`${tag} skip (thiếu id/token)`);
      return;
    }
    let profileRes = await bearerGet(accessToken, "/users/@me/profile");
    console.log(`${tag} GET /users/@me/profile -> ${profileRes.status}`);
    if (profileRes.status !== 200) {
      profileRes = await bearerGet(accessToken, `/users/${discordId}/profile`);
      console.log(`${tag} GET /users/{id}/profile -> ${profileRes.status}`);
    }
    if (profileRes.status !== 200 || !profileRes.body) {
      console.log(`${tag} không lấy được profile bằng Bearer — giữ cache cũ`);
      return;
    }
    const effectId = extractProfileEffectId(profileRes.body);
    if (!effectId) {
      // Gọi thành công mà không có effect = user không đeo:
      // ghi cache rỗng để UI sạch và không giữ effect cũ.
      await setSetting(profileEffectSettingKey(discordId), JSON.stringify({
        effectId: null, render: null, fetchedAt: new Date().toISOString(),
      } satisfies StoredPuniProfileEffect));
      console.log(`${tag} user không đeo hiệu ứng hồ sơ — đã ghi cache rỗng`);
      return;
    }
    const catalogRes = await bearerGet(accessToken, "/user-profile-effects");
    console.log(`${tag} GET /user-profile-effects -> ${catalogRes.status}, effectId=${effectId}`);
    const config = catalogRes.status === 200 ? findProfileEffectConfig(catalogRes.body, effectId) : null;
    const render = config ? buildProfileEffectRender(config) : null;
    await setSetting(profileEffectSettingKey(discordId), JSON.stringify({
      effectId, render, fetchedAt: new Date().toISOString(),
    } satisfies StoredPuniProfileEffect));
    console.log(`${tag} đã lưu cache: effectId=${effectId}, render=${render ? `${render.layers.length} lớp` : "chưa có cấu hình"}`);
  } catch (e) {
    console.error(`${tag} capture lỗi (fail-soft):`, e);
  }
}

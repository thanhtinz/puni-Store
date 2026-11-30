import { requirePrisma } from "./db";

// Settings động của bot, lưu ở bảng Setting trong DB RIÊNG của Puni Store.
// LƯU Ý: token bot KHÔNG nằm ở đây — token chỉ đọc từ .env (src/lib/env.ts).
const cache = new Map<string, { value: string | null; at: number }>();
const TTL_MS = 30_000;

export async function getSetting(key: string): Promise<string | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const db = requirePrisma();
  const row = await db.setting.findUnique({ where: { key } });
  const value = row?.value ?? null;
  cache.set(key, { value, at: Date.now() });
  return value;
}

export async function setSetting(key: string, value: string, isSecret = false): Promise<void> {
  const db = requirePrisma();
  await db.setting.upsert({
    where: { key },
    create: { key, value, isSecret },
    update: { value, isSecret },
  });
  cache.set(key, { value, at: Date.now() });
}

export function clearSettingsCache(): void {
  cache.clear();
}

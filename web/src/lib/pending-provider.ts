import { prisma } from "@/lib/db";
import { encryptSecret, decryptSecret } from "@/lib/secret-box";

/** Phiên chờ lưu nhà cung cấp qua step-up (2026-11-17): đặt API key mới
 *  cho nhà cung cấp là thao tác nhạy cảm phải xác thực lại (step-up).
 *  Trước đây action redirect thẳng sang /step-up làm MẤT TOÀN BỘ dữ
 *  liệu admin đã nhập trong modal (Tín báo: bấm "Lưu nhà cung cấp"
 *  nguồn decor đời đầu nhưng không lưu được gì). Nay toàn bộ form được gói vào
 *  một Setting theo từng admin — API key MÃ HOÁ trước khi cất, hạn
 *  10 phút, lấy ra là xoá (dùng đúng một lần) — xác thực xong trang
 *  /admin/nha-cung-cap/resume-provider tự hoàn tất việc lưu. */
const TTL_MS = 10 * 60_000;
const keyOf = (uid: number) => `pending_provider_save_${uid}`;

export async function stashPendingProviderSave(uid: number, fd: FormData): Promise<void> {
  const entries: [string, string][] = [];
  fd.forEach((v, k) => { if (typeof v === "string") entries.push([k, v]); });
  const idx = entries.findIndex(([k]) => k === "apiKey");
  if (idx >= 0 && entries[idx][1]) entries[idx][1] = encryptSecret(entries[idx][1]);
  const value = JSON.stringify({ exp: Date.now() + TTL_MS, entries });
  await prisma.setting.upsert({ where: { key: keyOf(uid) }, create: { key: keyOf(uid), value }, update: { value } });
}

export async function takePendingProviderSave(uid: number): Promise<FormData | null> {
  const row = await prisma.setting.findUnique({ where: { key: keyOf(uid) } });
  if (!row) return null;
  await prisma.setting.delete({ where: { key: keyOf(uid) } }).catch(() => {});
  try {
    const parsed = JSON.parse(row.value) as { exp?: unknown; entries?: unknown };
    if (!parsed || typeof parsed.exp !== "number" || parsed.exp < Date.now() || !Array.isArray(parsed.entries)) return null;
    const fd = new FormData();
    for (const pair of parsed.entries as [string, string][]) {
      const [k, v] = pair;
      if (k === "apiKey" && v) {
        const dec = decryptSecret(String(v));
        if (!dec) return null;
        fd.append(k, dec);
      } else fd.append(k, String(v));
    }
    return fd;
  } catch {
    return null;
  }
}

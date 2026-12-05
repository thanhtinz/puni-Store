/**
 * BACKFILL asset động nguyên bản cho decor SubSavr đã đồng bộ
 * trước khi driver biết tra published-listings (2026-12-01):
 * - Nameplate + Avatar Decoration còn thiếu animUrl -> tra
 *   listing, có animated_image_path thì ghi animUrl (APNG
 *   nguyên bản của ĐÚNG SKU đó).
 * - Profile Effect còn thiếu fxLayers -> tra listing, có
 *   effects[] thì ghi fxLayers (JSON lớp APNG nguyên bản).
 * Chạy LẠI được (chỉ nhắm dòng còn NULL). KHÔNG đụng giá/active/
 * tên/ảnh tĩnh. Phân loại kết quả rõ: đã điền / nguồn không có
 * bản động / tra lỗi (chạy lại sau).
 * Chạy trên VPS: cd /opt/smmv2 && set -a; . ./.env; set +a;
 *   npx tsx scripts/backfill-ss-anim.ts
 */
import { prisma } from "../src/lib/db";
import { parseSsListingAssets } from "../src/lib/subsavr";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const providers = await prisma.provider.findMany({ where: { driver: "SUBSAVR" }, select: { id: true } });
  const pids = providers.map((p) => p.id);
  if (!pids.length) { console.log("NO_SUBSAVR_PROVIDER"); return; }
  const targets = await prisma.premiumProduct.findMany({
    where: {
      providerId: { in: pids }, providerProductId: { not: null },
      OR: [
        { providerKind: "Nameplate", animUrl: null },
        { providerKind: "Avatar Decoration", animUrl: null },
        { providerKind: "Profile Effect", fxLayers: null },
      ],
    },
    select: { id: true, providerKind: true, providerProductId: true },
  });
  console.log(`targets: ${targets.length}`);
  let filledAnim = 0, filledFx = 0, noAnim = 0, failed = 0, done = 0;
  const queue = [...targets];
  async function worker() {
    while (queue.length) {
      const p = queue.shift()!;
      let hadListing = false, filled = false;
      for (let attempt = 0; attempt < 3 && !hadListing; attempt++) {
        try {
          const res = await fetch(`https://discord.com/api/v9/store/published-listings/skus/${p.providerProductId}`, {
            headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000),
          });
          if (res.status === 429) { await sleep(2000 * (attempt + 1)); continue; }
          if (!res.ok) break;
          const la = parseSsListingAssets(await res.json());
          hadListing = true;
          if ((p.providerKind === "Nameplate" || p.providerKind === "Avatar Decoration") && la.animUrl) {
            await prisma.premiumProduct.update({ where: { id: p.id }, data: { animUrl: la.animUrl } });
            filledAnim++; filled = true;
          } else if (p.providerKind === "Profile Effect" && la.fxLayers) {
            await prisma.premiumProduct.update({ where: { id: p.id }, data: { fxLayers: JSON.stringify(la.fxLayers) } });
            filledFx++; filled = true;
          }
        } catch { await sleep(1000); }
      }
      if (!hadListing) failed++; else if (!filled) noAnim++;
      done++;
      if (done % 50 === 0) console.log(`… ${done}/${targets.length} (anim ${filledAnim}, fx ${filledFx}, noAnim ${noAnim}, failed ${failed})`);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  console.log(`DONE filledAnim=${filledAnim} filledFx=${filledFx} sourceNoAnim=${noAnim} fetchFailed=${failed} total=${targets.length}`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("ERR", String(e).slice(0, 400)); process.exit(1); });

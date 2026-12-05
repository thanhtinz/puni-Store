/**
 * BACKFILL ảnh bìa BỘ SƯU TẬP Discord chính chủ cho các danh mục
 * decor còn trống bannerUrl (2026-12-02): API SubSavr chỉ trả tên
 * bộ, không có bìa — bộ nào sync tạo mới mà nguồn không có bìa sẽ
 * trống mãi (điển hình "12 Days of Discord"). Tool này tra bìa
 * Discord chính thức qua probeSsCollectionBanner (trang bộ sưu tập
 * công khai nhúng đúng URL bìa Discord của bộ; CHỈ nhận khi hero
 * khớp ĐÚNG tên bộ + URL tải về là ảnh thật).
 * Chạy LẠI được (chỉ nhắm dòng bannerUrl còn NULL, không bao giờ
 * ghi đè bìa đã có). Phân loại kết quả rõ: đã điền / lệch tên hoặc
 * không có hero / không thấy trang (Discord không có bộ này) /
 * lỗi mạng (chạy lại sau).
 * Chạy trên VPS: cd /opt/smmv2 && set -a; . ./.env; set +a;
 *   npx tsx scripts/backfill-ss-covers.ts
 */
import { prisma } from "../src/lib/db";
import { probeSsCollectionBanner } from "../src/lib/subsavr";

// Tiền tố slug của BỘ SƯU TẬP decor (khớp COLLECTION_SLUG_PREFIXES
// trong src/lib/activity-admin.ts — ghi trực tiếp để script nhẹ,
// không kéo cả module admin vào).
const COVER_SLUG_PREFIXES = ["cc-", "ss-"];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const targets = await prisma.premiumCategory.findMany({
    where: {
      bannerUrl: null,
      OR: COVER_SLUG_PREFIXES.map((p) => ({ slug: { startsWith: p } })),
    },
    select: { id: true, name: true, slug: true, active: true },
    orderBy: { id: "asc" },
  });
  console.log(`targets (bannerUrl null): ${targets.length}`);
  let filled = 0, nameMismatch = 0, noPage = 0, failed = 0, done = 0;
  const queue = [...targets];
  async function worker() {
    while (queue.length) {
      const c = queue.shift()!;
      const probe = await probeSsCollectionBanner(c.name, c.slug).catch(() => null);
      if (probe?.url) {
        const r = await prisma.premiumCategory.updateMany({
          where: { id: c.id, bannerUrl: null },
          data: { bannerUrl: probe.url },
        });
        if (r.count > 0) {
          filled++;
          console.log(`FILLED #${c.id} ${c.slug} (${c.name}) -> ${probe.url} [page: ${probe.pageSlug}]`);
        }
      } else if (!probe || probe.attempts.some((a) => a.outcome === "fetch-error")) {
        failed++;
        console.log(`FAILED #${c.id} ${c.slug} (${c.name}) — lỗi mạng, chạy lại sau`);
      } else if (probe.attempts.some((a) => a.outcome === "name-mismatch-or-no-hero")) {
        nameMismatch++;
        console.log(`MISMATCH #${c.id} ${c.slug} (${c.name}) — trang có nhưng hero không khớp đúng tên bộ, để trống`);
      } else {
        noPage++;
        console.log(`NOPAGE #${c.id} ${c.slug} (${c.name}) — không thấy trang bộ sưu tập (Discord không có bộ này?), để trống`);
      }
      done++;
      await sleep(300);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  console.log(`DONE filled=${filled} nameMismatch=${nameMismatch} noPage=${noPage} fetchFailed=${failed} total=${targets.length}`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("ERR", String(e).slice(0, 400)); process.exit(1); });

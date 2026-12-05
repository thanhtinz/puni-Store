/**
 * RÀ SOÁT bìa BỘ SƯU TẬP decor so với Discord HIỆN TẠI (Tín lệnh
 * 2026-12-03: "một số ảnh bộ sưu tập vẫn chưa giống trên Discord"
 * dù backfill cũ chỉ điền ô NULL, không bao giờ đối chiếu lại bìa
 * đã có). Tool này probe LẠI toàn bộ bộ (trang bộ sưu tập công
 * khai nhúng hero Discord chính chủ, qua probeSsCollectionBanner —
 * chỉ nhận khi alt khớp ĐÚNG tên bộ + URL tải về là ảnh thật) rồi
 * đối chiếu với bannerUrl đang lưu:
 *   - Discord trả URL KHÁC -> lệch (Discord đã đổi bìa / bìa lưu
 *     sai nguồn) -> --apply sẽ cập nhật bằng URL Discord vừa lấy.
 *   - Discord không trả được bìa (không có trang / lệch tên /
 *     lỗi mạng) -> GIỮ NGUYÊN bìa đang lưu, chỉ báo cáo — không
 *     bao giờ xoá bìa vì probe trống.
 * So sánh có chuẩn hoá host (media.discordapp.net <->
 * cdn.discordapp.com) + bỏ query để tránh báo lệch giả.
 * Mặc định DRY-RUN (chỉ báo cáo). Áp thật: thêm --apply.
 * Chạy trên VPS: cd /opt/smmv2 && set -a; . ./.env; set +a;
 *   npx tsx scripts/audit-ss-covers.ts [--apply]
 */
import { prisma } from "../src/lib/db";
import { probeSsCollectionBanner } from "../src/lib/subsavr";

const COVER_SLUG_PREFIXES = ["cc-", "ss-"];
const APPLY = process.argv.includes("--apply");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Chuẩn hoá URL bìa để so sánh: host media -> cdn, bỏ query. */
function normCover(u: string | null | undefined): string {
  if (!u) return "";
  return u.trim().replace(/^(https:\/\/)media\.discordapp\.net/i, "$1cdn.discordapp.com").split("?")[0];
}

async function main() {
  const targets = await prisma.premiumCategory.findMany({
    where: { OR: COVER_SLUG_PREFIXES.map((p) => ({ slug: { startsWith: p } })) },
    select: { id: true, name: true, slug: true, active: true, bannerUrl: true },
    orderBy: { id: "asc" },
  });
  console.log(`targets (moi bo cc-/ss-): ${targets.length} — mode: ${APPLY ? "APPLY" : "DRY-RUN"}`);
  let match = 0, fixed = 0, filledEmpty = 0, noDiscord = 0, netFail = 0, done = 0;
  const fixedNames: string[] = [];
  const queue = [...targets];
  async function worker() {
    while (queue.length) {
      const c = queue.shift()!;
      const probe = await probeSsCollectionBanner(c.name, c.slug).catch(() => null);
      const stored = normCover(c.bannerUrl);
      if (probe?.url) {
        if (probe.url === stored) {
          match++;
        } else if (!stored) {
          filledEmpty++;
          console.log(`EMPTY->DISCORD #${c.id} ${c.slug} (${c.name}) -> ${probe.url}`);
          if (APPLY) {
            await prisma.premiumCategory.update({ where: { id: c.id }, data: { bannerUrl: probe.url } });
          }
          fixedNames.push(`${c.name} (điền mới)`);
        } else {
          fixed++;
          console.log(`MISMATCH #${c.id} ${c.slug} (${c.name})\n  stored : ${c.bannerUrl}\n  discord: ${probe.url}`);
          if (APPLY) {
            await prisma.premiumCategory.update({ where: { id: c.id }, data: { bannerUrl: probe.url } });
          }
          fixedNames.push(c.name);
        }
      } else if (!probe || probe.attempts.some((a) => a.outcome === "fetch-error")) {
        netFail++;
        console.log(`NETFAIL #${c.id} ${c.slug} (${c.name}) — lỗi mạng, giữ nguyên bìa đang lưu`);
      } else {
        noDiscord++;
        console.log(`NODISCORD #${c.id} ${c.slug} (${c.name}) — Discord không có bìa khớp tên${stored ? " (giữ bìa đang lưu)" : " (đang trống, giữ trống)"}`);
      }
      done++;
      if (done % 20 === 0) console.log(`... ${done}/${targets.length}`);
      await sleep(250);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  console.log(`DONE match=${match} mismatchFixed=${fixed} filledEmpty=${filledEmpty} noDiscord=${noDiscord} netFail=${netFail} total=${targets.length}`);
  if (fixedNames.length) console.log(`CHANGED: ${fixedNames.join(" | ")}`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("ERR", String(e).slice(0, 400)); process.exit(1); });

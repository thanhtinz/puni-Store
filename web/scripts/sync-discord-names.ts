/**
 * TOOL LẤY TÊN BỘ SƯU TẬP + SẢN PHẨM DECOR THEO NGÔN NGỮ — TÊN
 * CHÍNH THỨC CỦA DISCORD (Tín lệnh 2026-12-03 06:51 EST).
 *
 * SỰ THẬT NGUỒN (đã kiểm chứng 2026-12-03 từ VPS):
 * - Tên bản địa hoá chính thức của Discord CHỈ tồn tại trong API
 *   catalog của Discord (GET /collectibles-categories,
 *   /collectibles-shop, /collectibles-products/{id}) — response
 *   được Discord dịch sẵn theo header X-Discord-Locale.
 * - API đó KHOÁ user-session: không đăng nhập -> 401; bot token
 *   -> 403 code 20001 ("bots cannot use this endpoint"). Mọi
 *   gương công khai (trang nguồn decor đời đầu, API SubSavr) CHỈ có tên
 *   tiếng Anh. -> Tool này KHÔNG gọi API Discord bằng bất kỳ
 *   token nào, KHÔNG bịa tên, KHÔNG dùng Gemini thay thế cho
 *   ngôn ngữ Discord có bản dịch chính thức.
 * - Dataset tên chính thức (JSON) do chủ shop xuất từ chính
 *   phiên Discord đã đăng nhập của mình (vd lưu response API
 *   catalog theo từng locale) rồi nạp vào tool bằng --names:
 *     { "categories": { "<categorySkuId>": { "<locale>": tên } },
 *       "products":   { "<productSkuId>":  { "<locale>": tên } } }
 * - Tên EN đi cùng dataset do chủ shop xuất (--names); tool KHÔNG
 *   còn tự thu hoạch từ trang gương bên thứ ba (đã gỡ hẳn 2026-12-05).
 *
 * KHỚP NỐI (chính xác, không đoán):
 * - Sản phẩm: PremiumProduct.providerProductId == Discord SKU ID
 *   (đã đối chiếu thật: "Snow Flurries" = 1574550629324431561 ở
 *   cả SubSavr lẫn Discord).
 * - Bộ sưu tập: khớp qua categorySkuByEnName trong dataset
 *   (tên EN của bộ -> SKU bộ).
 *
 * ÁNH XẠ LOCALE Discord -> ngôn ngữ web (15):
 *   vi<-vi (xem dưới)                  en<-en-US   zh<-zh-CN
 *   ko<-ko   ja<-ja   th<-th   id<-id   ru<-ru   es<-es-ES
 *   (dự phòng es-419)   fr<-fr   de<-de   pt<-pt-BR   hi<-hi
 *   fil<- KHÔNG CÓ (Discord không hỗ trợ Filipino)
 *   ar <- KHÔNG CÓ (Discord không hỗ trợ tiếng Ả Rập)
 * (theo danh sách locale chính thức của Discord — 33 locale.)
 *
 * GHI BỀN VỮNG: hàng Translation được ghi với sourceHash = hash
 * của tên nguồn HIỆN TẠI (đúng upsertOne của lib/translate) nên
 * pipeline dịch máy coi là "đã có bản dịch" và KHÔNG BAO GIỜ đè
 * bằng bản Gemini — chừng nào tên nguồn chưa đổi. Nếu đồng bộ
 * SubSavr đổi tên nguồn (hash lệch) mục đó tạm quay về dịch máy;
 * chạy lại tool này (dataset vẫn còn) là khôi phục.
 *
 * AN TOÀN BIẾN THỂ: dataset bên ngoài có thể GỘP các biến thể màu
 * thành 1 thẻ mang tên gốc + sku của biến thể đại diện, trong khi DB lưu
 * TỪNG biến thể với tên đầy đủ ("Twilight Chrysanthemums"). Tên
 * dataset KHÁC tên nguồn của 1 sản phẩm vì thế KHÔNG được áp tự
 * động (sẽ làm trùng tên các biến thể) — tool bỏ qua + liệt kê,
 * trừ khi truyền --force-product-renames. Bộ sưu tập không có
 * vấn đề này (danh tính theo slug + SKU bộ là duy nhất).
 *
 * Mặc định DRY-RUN (in chênh lệch mẫu + độ phủ). Áp thật: --apply.
 * Chạy trên VPS: cd /opt/smmv2 && set -a; . ./.env; set +a;
 *   npx tsx scripts/sync-discord-names.ts --names discord-names.json [--apply]
 */
import { readFileSync } from "node:fs";
import { prisma } from "../src/lib/db";
import { sourceHash } from "../src/lib/translate";

const APPLY = process.argv.includes("--apply");
const FORCE_PRODUCT_RENAMES = process.argv.includes("--force-product-renames");
const namesArg = process.argv.find((a) => a.startsWith("--names="))?.slice("--names=".length)
  ?? (process.argv.includes("--names") ? process.argv[process.argv.indexOf("--names") + 1] : undefined);
const langsArg = process.argv.find((a) => a.startsWith("--langs="))?.slice("--langs=".length);
const LANG_FILTER = langsArg ? langsArg.split(",").map((s) => s.trim()).filter(Boolean) : null;

/** Discord locale -> web lang (null = Discord không hỗ trợ).
 *  vi: nguồn decor là TIẾNG ANH nên "vi" ở đây là tên tiếng Việt
 *  HIỂN THỊ (lấy từ dataset taphoa — trường `n`, được cho là tên
 *  locale vi của catalog Discord); localizeItems tra hàng lang=vi
 *  cho entity decor kể từ 2026-12-03. */
export const DISCORD_LOCALE_FOR_WEB_LANG: Record<string, string[] | null> = {
  vi: ["vi"],
  en: ["en-US", "en-GB"],
  zh: ["zh-CN", "zh-TW"],
  ko: ["ko"],
  ja: ["ja"],
  th: ["th"],
  id: ["id"],
  ru: ["ru"],
  fil: null, // Discord không có locale Filipino
  es: ["es-ES", "es-419"],
  fr: ["fr"],
  de: ["de"],
  pt: ["pt-BR"],
  hi: ["hi"],
  ar: null, // Discord không có locale tiếng Ả Rập
};
const WEB_LANGS = Object.keys(DISCORD_LOCALE_FOR_WEB_LANG);

type NameDataset = {
  categories: Record<string, Record<string, string>>;
  products: Record<string, Record<string, string>>;
  /** Cầu nối: tên EN của bộ -> SKU bộ (dataset taphoa mang theo)
   *  — đường khớp bộ sưu tập duy nhất của tool. */
  categorySkuByEnName?: Record<string, string>;
};

async function main() {
  const collections = await prisma.premiumCategory.findMany({
    where: { OR: [{ slug: { startsWith: "cc-" } }, { slug: { startsWith: "ss-" } }] },
    select: { id: true, name: true, slug: true },
    orderBy: { id: "asc" },
  });
  const products = await prisma.premiumProduct.findMany({
    where: { categoryId: { in: collections.map((c) => c.id) }, providerProductId: { not: null } },
    select: { id: true, name: true, providerProductId: true, categoryId: true },
    orderBy: { id: "asc" },
  });
  const numericSkuProducts = products.filter((p) => /^\d+$/.test(p.providerProductId ?? ""));
  console.log(`DB: ${collections.length} bộ, ${products.length} sản phẩm decor có providerProductId (trong đó ${numericSkuProducts.length} có SKU số của Discord — chỉ nhóm này khớp được dataset theo SKU)`);

  /* Cầu nối bộ sưu tập -> SKU bộ (điền từ categorySkuByEnName của dataset). */
  const catSkuByColId = new Map<number, string>();

  /* ---- Dataset ---- */
  const dataset: NameDataset = { categories: {}, products: {} };
  if (namesArg) {
    const raw = JSON.parse(readFileSync(namesArg, "utf8")) as NameDataset;
    for (const [sku, byLocale] of Object.entries(raw.categories ?? {})) Object.assign((dataset.categories[sku] ??= {}), byLocale);
    for (const [sku, byLocale] of Object.entries(raw.products ?? {})) Object.assign((dataset.products[sku] ??= {}), byLocale);
    console.log(`--names ${namesArg}: nạp thêm dataset (${Object.keys(raw.categories ?? {}).length} bộ, ${Object.keys(raw.products ?? {}).length} sản phẩm)`);
    /* Cầu nối theo tên EN: bộ khớp SKU bộ bằng tên nguồn EN ==
     * tên EN trong dataset (dataset mang categorySkuByEnName). */
    if (raw.categorySkuByEnName) {
      let bridged = 0;
      for (const c of collections) {
        if (catSkuByColId.has(c.id)) continue;
        const sku = raw.categorySkuByEnName[c.name];
        if (sku) { catSkuByColId.set(c.id, sku); bridged++; }
      }
      if (bridged) console.log(`Cầu nối theo tên EN: +${bridged} bộ có SKU bộ`);
    }
  }
  if (!namesArg) {
    console.log("Không có nguồn tên nào được chọn (--names) — chỉ báo cáo độ phủ.");
  }

  /* ---- Áp theo từng ngôn ngữ web ---- */
  const pickName = (byLocale: Record<string, string> | undefined, webLang: string): string | null => {
    if (!byLocale) return null;
    const locales = DISCORD_LOCALE_FOR_WEB_LANG[webLang];
    if (!locales) return null;
    for (const loc of locales) {
      const v = (byLocale[loc] ?? "").trim();
      if (v) return v;
    }
    return null;
  };

  let totalWritten = 0;
  for (const lang of WEB_LANGS) {
    if (LANG_FILTER && !LANG_FILTER.includes(lang)) continue;
    const locales = DISCORD_LOCALE_FOR_WEB_LANG[lang];
    if (!locales) {
      console.log(`[${lang}] Discord KHÔNG hỗ trợ locale này -> giữ nguyên bản dịch hiện tại (0/${collections.length + products.length})`);
      continue;
    }
    let catHave = 0, prodHave = 0, written = 0, same = 0, variantSkipped = 0;
    const samples: string[] = [];
    const variantSamples: string[] = [];
    const applyOne = async (entityType: string, entityId: number, source: string, discordName: string) => {
      if (discordName === source) { same++; return; }
      /* lang=vi được miễn luật chặn biến thể: dataset vi (taphoa)
       * cho tên RIÊNG theo từng SKU biến thể nên không có nguy cơ
       * trùng tên như dataset gộp biến thể. */
      if (entityType === "decorProduct" && lang !== "vi" && !FORCE_PRODUCT_RENAMES) {
        variantSkipped++;
        if (variantSamples.length < 5) variantSamples.push(`  "${source}" -> "${discordName}"`);
        return;
      }
      const existing = await prisma.translation.findUnique({
        where: { entityType_entityId_field_lang: { entityType, entityId: String(entityId), field: "name", lang } },
        select: { text: true, sourceHash: true },
      });
      if (existing && existing.text === discordName && existing.sourceHash === sourceHash(source)) { same++; return; }
      if (samples.length < 3) samples.push(`  "${existing?.text ?? "(chưa có)"}" -> "${discordName}"`);
      written++;
      if (APPLY) {
        await prisma.translation.upsert({
          where: { entityType_entityId_field_lang: { entityType, entityId: String(entityId), field: "name", lang } },
          create: { entityType, entityId: String(entityId), field: "name", lang, sourceHash: sourceHash(source), text: discordName },
          update: { sourceHash: sourceHash(source), text: discordName },
        });
      }
    };
    for (const c of collections) {
      const sku = catSkuByColId.get(c.id);
      const nm = sku ? pickName(dataset.categories[sku], lang) : null;
      if (nm) { catHave++; await applyOne("decorCollection", c.id, c.name, nm); }
    }
    for (const p of products) {
      const nm = pickName(dataset.products[p.providerProductId!], lang);
      if (nm) { prodHave++; await applyOne("decorProduct", p.id, p.name, nm); }
    }
    totalWritten += written;
    console.log(`[${lang}] tên Discord chính thức: bộ ${catHave}/${collections.length}, sản phẩm ${prodHave}/${products.length}; ${APPLY ? "đã ghi" : "sẽ ghi"} ${written}, đã đúng sẵn ${same}, bỏ qua vì lệch tên biến thể ${variantSkipped}`);
    for (const s of samples) console.log(s);
    for (const s of variantSamples) console.log(`  [variant-skip]${s}`);
  }
  console.log(`DONE mode=${APPLY ? "APPLY" : "DRY-RUN"} totalWritten=${totalWritten}`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("ERR", String(e).slice(0, 500)); process.exit(1); });

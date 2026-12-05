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
 *   gương công khai (trang CheapCord, API SubSavr) CHỈ có tên
 *   tiếng Anh. -> Tool này KHÔNG gọi API Discord bằng bất kỳ
 *   token nào, KHÔNG bịa tên, KHÔNG dùng Gemini thay thế cho
 *   ngôn ngữ Discord có bản dịch chính thức.
 * - Dataset tên chính thức (JSON) do chủ shop xuất từ chính
 *   phiên Discord đã đăng nhập của mình (vd lưu response API
 *   catalog theo từng locale) rồi nạp vào tool bằng --names:
 *     { "categories": { "<categorySkuId>": { "<locale>": tên } },
 *       "products":   { "<productSkuId>":  { "<locale>": tên } } }
 * - Riêng tiếng Anh: tên EN trên các trang bộ sưu tập công khai
 *   (cùng kênh đã dùng lấy ảnh bìa) CHÍNH LÀ tên catalog EN của
 *   Discord kèm sku_id — tool tự thu hoạch bằng --harvest-en để
 *   kiểm chứng khớp nối + chuẩn hoá hàng "en" về đúng tên Discord.
 *
 * KHỚP NỐI (chính xác, không đoán):
 * - Sản phẩm: PremiumProduct.providerProductId == Discord SKU ID
 *   (đã đối chiếu thật: "Snow Flurries" = 1574550629324431561 ở
 *   cả SubSavr lẫn Discord).
 * - Bộ sưu tập: slug trang công khai == slug DB bỏ tiền tố cc-/ss-
 *   (cùng cơ chế ssCollectionPageSlugs); trang trả category sku_id.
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
 * AN TOÀN BIẾN THỂ: trang công khai GỘP các biến thể màu thành 1
 * thẻ mang tên gốc + sku của biến thể đại diện, trong khi DB lưu
 * TỪNG biến thể với tên đầy đủ ("Twilight Chrysanthemums"). Tên
 * dataset KHÁC tên nguồn của 1 sản phẩm vì thế KHÔNG được áp tự
 * động (sẽ làm trùng tên các biến thể) — tool bỏ qua + liệt kê,
 * trừ khi truyền --force-product-renames. Bộ sưu tập không có
 * vấn đề này (danh tính theo slug + SKU bộ là duy nhất).
 *
 * Mặc định DRY-RUN (in chênh lệch mẫu + độ phủ). Áp thật: --apply.
 * Chạy trên VPS: cd /opt/smmv2 && set -a; . ./.env; set +a;
 *   npx tsx scripts/sync-discord-names.ts --harvest-en [--apply]
 *   npx tsx scripts/sync-discord-names.ts --names discord-names.json [--apply]
 */
import { readFileSync } from "node:fs";
import { prisma } from "../src/lib/db";
import { sourceHash } from "../src/lib/translate";
import { ssCollectionPageSlugs } from "../src/lib/subsavr";

const APPLY = process.argv.includes("--apply");
const HARVEST_EN = process.argv.includes("--harvest-en");
const FORCE_PRODUCT_RENAMES = process.argv.includes("--force-product-renames");
const namesArg = process.argv.find((a) => a.startsWith("--names="))?.slice("--names=".length)
  ?? (process.argv.includes("--names") ? process.argv[process.argv.indexOf("--names") + 1] : undefined);
const langsArg = process.argv.find((a) => a.startsWith("--langs="))?.slice("--langs=".length);
const LANG_FILTER = langsArg ? langsArg.split(",").map((s) => s.trim()).filter(Boolean) : null;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  /** Cầu nối phụ: tên EN của bộ -> SKU bộ (dataset taphoa mang
   *  theo) — dùng cho bộ mà harvest trang công khai bỏ sót. */
  categorySkuByEnName?: Record<string, string>;
};

function unescapeStream(s: string): string {
  return s
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\")
    .trim();
}

interface HarvestedPage {
  pageSlug: string;
  categorySku: string | null;
  categoryName: string | null;
  products: { sku: string; name: string }[];
}

/** Trích (slug, sku_id, name) từ SSR stream của trang bộ sưu tập
 *  công khai — cùng kênh dữ liệu với ảnh bìa Discord. */
export function parseCcPage(html: string, pageSlug: string): HarvestedPage {
  const triples: { slug: string; sku: string; name: string }[] = [];
  const re = /slug:"((?:[^"\\]|\\.)*)",sku_id:"(\d+)",name:"((?:[^"\\]|\\.)*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    triples.push({ slug: unescapeStream(m[1]), sku: m[2], name: unescapeStream(m[3]) });
  }
  const cat = triples.find((t) => t.slug === pageSlug) ?? null;
  const seen = new Set<string>();
  const products: { sku: string; name: string }[] = [];
  for (const t of triples) {
    if (cat && t.sku === cat.sku) continue;
    if (seen.has(t.sku)) continue;
    seen.add(t.sku);
    products.push({ sku: t.sku, name: t.name });
  }
  return { pageSlug, categorySku: cat?.sku ?? null, categoryName: cat?.name ?? null, products };
}

async function harvestPage(pageSlug: string): Promise<HarvestedPage | null> {
  try {
    const res = await fetch(`https://cheapcord.com/shop/collection/${encodeURIComponent(pageSlug)}`, {
      headers: { "User-Agent": UA, Accept: "text/html" },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    return parseCcPage(await res.text(), pageSlug);
  } catch {
    return null;
  }
}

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

  /* ---- Thu hoạch cầu nối danh tính + tên EN từ trang công khai ---- */
  const catSkuByColId = new Map<number, string>();
  const enCategoryName = new Map<string, string>(); // categorySku -> EN name
  const enProductName = new Map<string, string>(); // productSku -> EN name
  const queue = [...collections];
  let pagesOk = 0;
  async function worker() {
    while (queue.length) {
      const c = queue.shift()!;
      let page: HarvestedPage | null = null;
      for (const slug of ssCollectionPageSlugs(c.name, c.slug)) {
        page = await harvestPage(slug);
        if (page?.categorySku) break;
        page = null;
      }
      if (page?.categorySku) {
        pagesOk++;
        catSkuByColId.set(c.id, page.categorySku);
        if (page.categoryName) enCategoryName.set(page.categorySku, page.categoryName);
        for (const p of page.products) if (!enProductName.has(p.sku)) enProductName.set(p.sku, p.name);
      }
      await sleep(200);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  const matchedProducts = products.filter((p) => enProductName.has(p.providerProductId!));
  console.log(`Harvest: ${pagesOk}/${collections.length} bộ lấy được SKU bộ; ${matchedProducts.length}/${products.length} sản phẩm khớp SKU trên trang công khai`);

  /* ---- Dataset ---- */
  const dataset: NameDataset = { categories: {}, products: {} };
  if (HARVEST_EN) {
    for (const [sku, name] of enCategoryName) (dataset.categories[sku] ??= {})["en-US"] = name;
    for (const [sku, name] of enProductName) (dataset.products[sku] ??= {})["en-US"] = name;
    console.log(`--harvest-en: dataset EN = ${Object.keys(dataset.categories).length} bộ, ${Object.keys(dataset.products).length} sản phẩm`);
  }
  if (namesArg) {
    const raw = JSON.parse(readFileSync(namesArg, "utf8")) as NameDataset;
    for (const [sku, byLocale] of Object.entries(raw.categories ?? {})) Object.assign((dataset.categories[sku] ??= {}), byLocale);
    for (const [sku, byLocale] of Object.entries(raw.products ?? {})) Object.assign((dataset.products[sku] ??= {}), byLocale);
    console.log(`--names ${namesArg}: nạp thêm dataset (${Object.keys(raw.categories ?? {}).length} bộ, ${Object.keys(raw.products ?? {}).length} sản phẩm)`);
    /* Cầu nối phụ theo tên EN: bộ nào harvest trang công khai bỏ
     * sót SKU thì khớp bằng tên nguồn EN == tên EN trong dataset. */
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
  if (!HARVEST_EN && !namesArg) {
    console.log("Không có nguồn tên nào được chọn (--harvest-en / --names) — chỉ báo cáo độ phủ.");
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
       * trùng tên như trang công khai gộp biến thể. */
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

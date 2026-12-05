/**
 * ĐIỀN TÊN/TAGLINE TIẾNG VIỆT CÒN THIẾU CHO DECOR (Tín lệnh
 * 2026-12-03: "Sao sản phẩm decor chưa dịch ra tiếng Việt?").
 *
 * Bối cảnh: tên decor nguồn là TIẾNG ANH (SubSavr/Discord) nhưng
 * hệ dịch coi chuỗi nguồn là "gốc VI" -> khách VI thấy nguyên tên
 * Anh, và bảng Translation có 0 hàng lang=vi cho decor. Tên VI
 * chính (từ Discord qua taphoa) do scripts/sync-discord-names.ts
 * --langs=vi nạp TRƯỚC; script này chỉ điền phần còn thiếu trong
 * ĐÚNG phạm vi hiển thị (collectTranslatableItems):
 *  1. decorVariant.name: tên biến thể == tên sản phẩm (đã kiểm
 *     chứng 1689/1689) -> dùng lại bản VI của chính chuỗi nguồn
 *     đó (tra theo sourceHash trong các hàng vi đã có).
 *  2. decorProduct.tagline: mẫu CỨNG "<nhãn loại EN> · <tên bộ
 *     EN>" (1689/1689 khớp mẫu) -> ghép xác định: nhãn loại VI
 *     (đúng nhãn taphoa/Discord dùng) + " · " + tên VI của bộ.
 *  3. Mọi mục còn lại (SKU không khớp taphoa, 3 SKU bị gộp biến
 *     thể, bộ harvest bỏ sót...) -> Gemini EN->VI qua pipeline
 *     hiện có (translateMany), ghi cùng cơ chế sourceHash.
 * Chạy SAU sync-discord-names --langs=vi --apply. Mặc định
 * DRY-RUN; áp thật: --apply. Chạy trên VPS trong /opt/smmv2.
 */
import { readFileSync } from "node:fs";
import { prisma } from "../src/lib/db";
import {
  collectTranslatableItems, sourceHash, translateMany, geminiCfgFromSettings,
  type TranslateItem,
} from "../src/lib/translate";
import { getSettings } from "../src/lib/settings";

const APPLY = process.argv.includes("--apply");
const LANG = "vi";
const namesArg = process.argv.find((a) => a.startsWith("--names="))?.slice("--names=".length) ?? "taphoa-names-dataset.json";

/** Nhãn loại trong tagline: EN (Discord) -> VI (nhãn taphoa dùng,
 *  khớp chuỗi tìm kiếm của chính site: "trang tri avatar",
 *  "bang ten", "goi", "khung ho so", "hieu ung ho so"). */
const TAG_LABEL_VI: Record<string, string> = {
  "Avatar Decoration": "Trang trí avatar",
  "Nameplate": "Bảng tên",
  "Bundle": "Gói",
  "Profile Effect": "Hiệu ứng hồ sơ",
  "Frame": "Khung hồ sơ",
};

async function main() {
  const all = await collectTranslatableItems();
  const items = all.filter((i) => i.entityType.startsWith("decor"));
  const byKind = new Map<string, TranslateItem[]>();
  for (const i of items) {
    const k = `${i.entityType}.${i.field}`;
    const arr = byKind.get(k) ?? [];
    arr.push(i);
    byKind.set(k, arr);
  }
  console.log("Phạm vi hiển thị:", [...byKind.entries()].map(([k, v]) => `${k}=${v.length}`).join(" "));

  /* Hàng vi hiện có (khớp hash) theo entity|id|field + theo hash
   * chuỗi nguồn (để dùng lại bản dịch của cùng 1 chuỗi). */
  const rows = await prisma.translation.findMany({
    where: { lang: LANG, entityType: { in: ["decorProduct", "decorCollection", "decorVariant"] } },
    select: { entityType: true, entityId: true, field: true, sourceHash: true, text: true },
  });
  const rowKey = (i: TranslateItem) => `${i.entityType}|${i.entityId}|${i.field}`;
  const haveRow = new Map<string, string>();
  const textByHash = new Map<string, string>();
  for (const r of rows) {
    if (r.text.trim()) {
      haveRow.set(`${r.entityType}|${r.entityId}|${r.field}`, r.sourceHash);
      if (!textByHash.has(r.sourceHash)) textByHash.set(r.sourceHash, r.text);
    }
  }
  const covered = (i: TranslateItem) => haveRow.get(rowKey(i)) === sourceHash(i.source);

  /* Tên ĐỒNG NHẤT đã được taphoa xác nhận: dataset vi của SKU/bộ
   * == đúng chuỗi nguồn (tên nhân vật/franchise — VI hiển thị =
   * nguồn). sync-discord-names cố ý KHÔNG ghi hàng cho ca này
   * (đếm "đã đúng sẵn") nên ở đây cũng coi là đã phủ, không ghi
   * hàng, không tốn Gemini. */
  const identityHashes = new Set<string>();
  const identityKeys = new Set<string>();
  try {
    const ds = JSON.parse(readFileSync(namesArg, "utf8")) as {
      products?: Record<string, Record<string, string>>;
      categories?: Record<string, Record<string, string>>;
      categorySkuByEnName?: Record<string, string>;
    };
    const prodItems = items.filter((i) => i.entityType === "decorProduct" && i.field === "name");
    if (prodItems.length) {
      const prods = await prisma.premiumProduct.findMany({
        where: { id: { in: prodItems.map((i) => Number(i.entityId)) } },
        select: { id: true, name: true, providerProductId: true },
      });
      for (const p of prods) {
        const vi = ds.products?.[p.providerProductId ?? ""]?.vi;
        if (vi && vi === p.name) {
          identityHashes.add(sourceHash(p.name));
          identityKeys.add(`decorProduct|${p.id}|name`);
          identityKeys.add(`decorVariantByProduct|${p.id}`);
        }
      }
    }
    for (const i of items.filter((x) => x.entityType === "decorCollection")) {
      const sku = ds.categorySkuByEnName?.[i.source];
      if (sku && ds.categories?.[sku]?.vi === i.source) {
        identityHashes.add(sourceHash(i.source));
        identityKeys.add(rowKey(i));
      }
    }
    /* Biến thể của sản phẩm đồng nhất: tên biến thể == tên sản
     * phẩm nên cũng đồng nhất. */
    const varItems = items.filter((i) => i.entityType === "decorVariant");
    if (varItems.length) {
      const vars = await prisma.premiumVariant.findMany({
        where: { id: { in: varItems.map((i) => Number(i.entityId)) } },
        select: { id: true, productId: true },
      });
      for (const v of vars) {
        if (identityKeys.has(`decorVariantByProduct|${v.productId}`)) {
          identityKeys.add(`decorVariant|${v.id}|name`);
        }
      }
    }
    console.log(`Tên đồng nhất (taphoa xác nhận VI == nguồn): ${identityKeys.size} mục theo khoá, ${identityHashes.size} chuỗi`);
  } catch { console.log("Không đọc được dataset taphoa — bỏ qua lớp đồng nhất."); }

  let written = 0;
  const writeOne = async (i: TranslateItem, text: string) => {
    written++;
    textByHash.set(sourceHash(i.source), text);
    haveRow.set(rowKey(i), sourceHash(i.source));
    if (APPLY) {
      await prisma.translation.upsert({
        where: { entityType_entityId_field_lang: { entityType: i.entityType, entityId: i.entityId, field: i.field, lang: LANG } },
        create: { entityType: i.entityType, entityId: i.entityId, field: i.field, lang: LANG, sourceHash: sourceHash(i.source), text },
        update: { sourceHash: sourceHash(i.source), text },
      });
    }
  };

  const ORDER = ["decorCollection.name", "decorProduct.name", "decorVariant.name", "decorProduct.tagline"];
  const geminiQueue = new Map<string, TranslateItem[]>(); // source -> items
  const stats: Record<string, { reuse: number; composed: number; gemini: number; identity: number }> = {};
  const tagFail = { pattern: 0, suffix: 0, noColVi: 0 };
  const tagFailSamples: string[] = [];

  /* Tên bộ theo sản phẩm (cho bước ghép tagline). */
  const taglineItems = byKind.get("decorProduct.tagline") ?? [];
  const prodCatName = new Map<string, string>(); // productId -> category source name
  if (taglineItems.length) {
    const prods = await prisma.premiumProduct.findMany({
      where: { id: { in: taglineItems.map((i) => Number(i.entityId)) } },
      select: { id: true, category: { select: { name: true } } },
    });
    for (const p of prods) if (p.category?.name) prodCatName.set(String(p.id), p.category.name);
  }

  for (const kind of ORDER) {
    const list = byKind.get(kind) ?? [];
    const st = { reuse: 0, composed: 0, gemini: 0, identity: 0 };
    stats[kind] = st;
    for (const i of list) {
      if (covered(i)) continue;
      if (identityKeys.has(rowKey(i))) { st.identity++; continue; }
      const h = sourceHash(i.source);
      const reuse = textByHash.get(h);
      if (reuse) { st.reuse++; await writeOne(i, reuse); continue; }
      if (kind === "decorProduct.tagline") {
        const m = i.source.match(/^(.+?) · (.+)$/);
        const catName = prodCatName.get(i.entityId);
        if (!m || !TAG_LABEL_VI[m[1]]) tagFail.pattern++;
        else if (!catName || m[2] !== catName) {
          tagFail.suffix++;
          if (tagFailSamples.length < 5) tagFailSamples.push(`  TAG-SUFFIX src=${JSON.stringify(i.source)} cat=${JSON.stringify(catName ?? null)}`);
        } else {
          const colVi = textByHash.get(sourceHash(catName)) ?? (identityHashes.has(sourceHash(catName)) ? catName : undefined);
          if (colVi) { st.composed++; await writeOne(i, `${TAG_LABEL_VI[m[1]]} · ${colVi}`); continue; }
          tagFail.noColVi++;
        }
      }
      const arr = geminiQueue.get(i.source) ?? [];
      arr.push(i);
      geminiQueue.set(i.source, arr);
    }
  }
  if (taglineItems.length) {
    console.log(`Tagline không ghép được: mẫu lạ=${tagFail.pattern}, hậu tố != tên bộ của sản phẩm=${tagFail.suffix}, bộ chưa có tên VI=${tagFail.noColVi}`);
    for (const s of tagFailSamples) console.log(s);
  }

  /* Gemini cho các chuỗi duy nhất còn lại. */
  let geminiIdentity = 0, geminiFailed = 0;
  if (geminiQueue.size) {
    const cfg = geminiCfgFromSettings(await getSettings());
    const sources = [...geminiQueue.keys()];
    console.log(`Gemini: ${sources.length} chuỗi duy nhất cần dịch EN->VI (configured=${cfg.configured})`);
    if (cfg.configured) {
      const done = await translateMany(sources, LANG, cfg);
      for (let u = 0; u < sources.length; u++) {
        const text = (done[u] ?? "").trim();
        const targets = geminiQueue.get(sources[u])!;
        if (!text) { geminiFailed += targets.length; continue; }
        if (text === sources[u]) geminiIdentity += targets.length;
        for (const i of targets) {
          stats[`${i.entityType}.${i.field}`].gemini++;
          await writeOne(i, text);
        }
      }
    } else {
      geminiFailed = [...geminiQueue.values()].reduce((s, a) => s + a.length, 0);
    }
  }

  /* Báo cáo độ phủ cuối. */
  console.log(`mode=${APPLY ? "APPLY" : "DRY-RUN"} written=${written} geminiIdentity=${geminiIdentity} geminiFailed=${geminiFailed}`);
  for (const kind of ORDER) {
    const list = byKind.get(kind) ?? [];
    const miss = list.filter((i) => !covered(i) && !identityKeys.has(rowKey(i)));
    const st = stats[kind];
    console.log(`[${kind}] phủ ${list.length - miss.length}/${list.length} (đồng nhất ${st.identity}, dùng lại ${st.reuse}, ghép tagline ${st.composed}, Gemini ${st.gemini})`);
    for (const i of miss.slice(0, 8)) console.log(`  MISSING ${i.entityType}#${i.entityId}: ${JSON.stringify(i.source)}`);
    if (miss.length > 8) console.log(`  ... và ${miss.length - 8} mục nữa`);
  }
}

main().then(() => process.exit(0)).catch((e) => { console.error("ERR", String(e).slice(0, 500)); process.exit(1); });

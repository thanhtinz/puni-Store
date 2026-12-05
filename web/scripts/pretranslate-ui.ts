/**
 * DỊCH TRƯỚC CÁC CHUỖI UI MỚI BẢN ĐỊA HOÁ (2026-12-02): SEO
 * trang chủ (entityType "seo"), trang chính sách/điều khoản
 * ("policy") và cổng đăng nhập web ("gate") — dịch 1 lần cho đủ
 * 14 ngôn ngữ đích vào bảng Translation để trang render có sẵn
 * bản dịch ngay, không phụ thuộc hàng chờ nền. Mục nào đã có
 * bản dịch khớp sourceHash thì giữ nguyên (idempotent).
 *   npx tsx scripts/pretranslate-ui.ts
 */
import { prisma } from "../src/lib/db";
import { getSettings } from "../src/lib/settings";
import { getBotDisplayName } from "../src/lib/discord-activity";
import {
  TRANSLATE_TARGET_LANGS, geminiCfgFromSettings, sourceHash, translateMany,
  type TranslateItem,
} from "../src/lib/translate";
import { seoHomeItems, seoHomeSources } from "../src/lib/seo-i18n";
import { privacyItems, termsItems } from "../src/lib/policy-content";
import { gateItems } from "../src/lib/gate-i18n";

async function upsert(item: TranslateItem, lang: string, text: string): Promise<void> {
  const hash = sourceHash(item.source);
  await prisma.translation.upsert({
    where: { entityType_entityId_field_lang: { entityType: item.entityType, entityId: item.entityId, field: item.field, lang } },
    create: { entityType: item.entityType, entityId: item.entityId, field: item.field, lang, sourceHash: hash, text },
    update: { sourceHash: hash, text },
  });
}

async function main() {
  const settings = await getSettings();
  const cfg = geminiCfgFromSettings(settings);
  if (!cfg.configured) {
    console.error("⛔ Chưa có key Gemini trong Setting web — không dịch được.");
    process.exit(1);
  }
  // Khớp ĐÚNG cách các trang pub lấy giá trị (không trim, cùng
  // fallback) để source đem dịch trùng source lúc render.
  const shopName = settings.site_name || (await getBotDisplayName().catch(() => "Puni Store"));
  const supportEmail = settings.support_email || "support@punistore.com";
  const termsTitle = settings.terms_title || "Điều khoản sử dụng";
  const botName = (await getBotDisplayName().catch(() => "")) || "Puni";

  const items: TranslateItem[] = [
    ...seoHomeItems(seoHomeSources(settings as unknown as Record<string, string | undefined>, shopName)),
    ...privacyItems(shopName, supportEmail),
    ...termsItems(termsTitle),
    ...gateItems(botName),
  ];
  // Slogan + chữ footer (footer trang chủ in từ cấu hình web):
  // nguồn là bản đã trim như pub/page.tsx dùng lúc render.
  const tagline = (settings.site_tagline ?? "").trim();
  if (tagline) items.push({ entityType: "seo", entityId: "home", field: "tagline", source: tagline });
  const footerText = (settings.footer_text ?? "").trim();
  if (footerText) items.push({ entityType: "seo", entityId: "home", field: "footerText", source: footerText });
  console.log(`Mục nguồn: ${items.length} (seo + policy + gate) × ${TRANSLATE_TARGET_LANGS.length} ngôn ngữ.`);
  let failed = 0;
  for (const lang of TRANSLATE_TARGET_LANGS) {
    const rows = await prisma.translation.findMany({
      where: { lang, entityType: { in: ["seo", "policy", "gate"] } },
      select: { entityType: true, entityId: true, field: true, sourceHash: true, text: true },
    });
    const have = new Set(
      rows
        .filter((r) => r.text.trim())
        .map((r) => `${r.entityType}|${r.entityId}|${r.field}|${r.sourceHash}`),
    );
    const missing = items.filter((i) => !have.has(`${i.entityType}|${i.entityId}|${i.field}|${sourceHash(i.source)}`));
    if (!missing.length) { console.log(`✓ ${lang}: đã đủ`); continue; }
    const done = await translateMany(missing.map((i) => i.source), lang, cfg);
    let ok = 0;
    for (let i = 0; i < missing.length; i++) {
      const v = done[i];
      if (v && v.trim()) { await upsert(missing[i], lang, v); ok++; }
      else failed++;
    }
    console.log(`✓ ${lang}: dịch mới ${ok}/${missing.length}`);
  }
  console.log(`\nXong. Mục lỗi: ${failed}.`);
  process.exit(failed ? 2 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });

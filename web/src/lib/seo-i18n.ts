/**
 * NGUỒN CHUỖI SEO TRANG CHỦ CÔNG KHAI (pub) — thứ tự ưu tiên
 * field cấu hình SEO ở /tinklh/cauhinhweb giống hệ trang cũ
 * (layout + trang chủ cũ): seo_home_* thắng seo_default_*, rồi
 * meta_*, cuối cùng là fallback kỹ thuật. Các chuỗi này được
 * dịch 1 lần qua hệ dịch (entityType "seo", entityId "home")
 * và metadata render theo cookie ngôn ngữ của khách; VI giữ
 * nguyên văn như cũ. Helper này dùng chung cho generateMetadata
 * của pub/page.tsx và script dịch trước (pretranslate-ui).
 */
import type { TranslateItem } from "./translate";

export interface SeoHomeSources {
  title: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
}

type SettingsLike = Record<string, string | undefined> | null | undefined;

export function seoHomeSources(s: SettingsLike, siteNameFallback = "Puni Store"): SeoHomeSources {
  const siteName = s?.site_name?.trim() || siteNameFallback;
  const title = s?.seo_home_title?.trim() || s?.seo_default_title?.trim() || `${siteName} — Tài khoản Premium & Sản phẩm số`;
  const description = s?.seo_home_description?.trim() || s?.meta_description?.trim() || s?.site_tagline?.trim() || "Tài khoản Premium & Sản phẩm số — tự động 24/7";
  const ogTitle = s?.og_title?.trim() || siteName;
  const ogDescription = s?.og_description?.trim() || description;
  return { title, description, ogTitle, ogDescription };
}

export function seoHomeItems(src: SeoHomeSources): TranslateItem[] {
  return [
    { entityType: "seo", entityId: "home", field: "title", source: src.title },
    { entityType: "seo", entityId: "home", field: "description", source: src.description },
    { entityType: "seo", entityId: "home", field: "ogTitle", source: src.ogTitle },
    { entityType: "seo", entityId: "home", field: "ogDescription", source: src.ogDescription },
  ];
}

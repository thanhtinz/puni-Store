import type { Metadata } from "next";
import { getSettings } from "@/lib/settings";
import { getBotDisplayName } from "@/lib/discord-activity";
import { RichText } from "@/components/rich-text";
import { TERMS_EMPTY_NOTE } from "@/lib/policy-content";
import type { Lang } from "@/app/pub/i18n";
import BackToTop from "@/components/back-to-top";

export const dynamic = "force-dynamic";

/**
 * Trang ĐIỀU KHOẢN công khai của web shop (link từ popup đăng
 * nhập + footer trang chủ). Nội dung lấy ĐÚNG từ Setting
 * terms_title/terms_content do chủ shop soạn — cùng nguồn với
 * trang điều khoản trong app. Chưa soạn nội dung thì báo đang
 * cập nhật, không tự chế văn bản. Tiêu đề + dòng "đang cập
 * nhật" được dịch theo ngôn ngữ khách đã chọn qua hệ dịch
 * (entityType "policy"/"terms"); nội dung admin soạn giữ
 * nguyên văn như admin viết.
 */

async function pubLang(): Promise<Lang> {
  try {
    const { getPubLocale } = await import("@/lib/locale");
    return (await getPubLocale()).lang;
  } catch {
    return "vi";
  }
}

async function localized(lang: Lang, field: "title" | "emptyNote", source: string): Promise<string> {
  if (lang === "vi") return source;
  try {
    const { localizeOne } = await import("@/lib/translate");
    return (await localizeOne({ entityType: "policy", entityId: "terms", field, source }, lang)) ?? source;
  } catch {
    return source;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings().catch(() => null);
  const rawTitle = s?.terms_title || "Điều khoản sử dụng";
  const lang = await pubLang();
  const title = await localized(lang, "title", rawTitle);
  return { title, openGraph: { title, type: "website" }, twitter: { title } };
}

export default async function PubTermsPage() {
  const s = await getSettings().catch(() => null);
  const shopName = s?.site_name || (await getBotDisplayName().catch(() => "Puni Store"));
  const rawTitle = s?.terms_title || "Điều khoản sử dụng";
  const content = s?.terms_content || "";
  const lang = await pubLang();
  const title = await localized(lang, "title", rawTitle);
  const emptyNote = await localized(lang, "emptyNote", TERMS_EMPTY_NOTE);
  return (
    <main style={{ minHeight: "100vh", background: "#F7F8FA", fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif", color: "#101828" }}>
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "28px 16px 48px" }}>
        <a href="/" style={{ fontSize: 13, fontWeight: 700, color: "#078A77", textDecoration: "none" }}>← {shopName}</a>
        <h1 style={{ fontSize: 24, fontWeight: 800, margin: "14px 0 6px" }}>{title}</h1>
        <div style={{ background: "#fff", border: "1px solid #E7ECF3", borderRadius: 16, padding: "20px 22px", fontSize: 14, lineHeight: 1.75, color: "#344054" }}>
          {content.trim() ? <RichText value={content} /> : <p>{emptyNote}</p>}
        </div>
      </div>
      <BackToTop label={lang === "vi" ? "Về đầu trang" : "Back to top"} />
    </main>
  );
}

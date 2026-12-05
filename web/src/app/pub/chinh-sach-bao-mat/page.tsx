import type { Metadata } from "next";
import { getSettings } from "@/lib/settings";
import { getBotDisplayName } from "@/lib/discord-activity";
import {
  PRIVACY_TITLE, PRIVACY_UPDATED_LABEL, privacyItems, privacySections, privacySubtitle,
  type PolicySection,
} from "@/lib/policy-content";
import { getSocialConfig } from "@/lib/social-login";
import { DetailShell, getPubViewer } from "../detail-shared";
import type { Lang } from "../i18n";

export const dynamic = "force-dynamic";

/**
 * Trang CHÍNH SÁCH QUYỀN RIÊNG TƯ công khai (link từ popup đăng
 * nhập + footer trang chủ). Nội dung mô tả ĐÚNG cách hệ thống này
 * thu thập và xử lý dữ liệu trên thực tế (đọc từ chính luồng đăng
 * nhập/đơn hàng/thanh toán của web) — không cam kết pháp lý nào
 * ngoài những gì hệ thống thật làm. Tín lệnh 2026-12-02: bỏ mục
 * "Chính sách bảo hành" khỏi footer, chỉ giữ trang quyền riêng tư
 * này với nội dung chi tiết, chuyên nghiệp, có ngày cập nhật.
 * Nội dung nguồn ở lib/policy-content.ts (dùng chung với hệ
 * dịch); trang render theo ngôn ngữ khách đã chọn qua bảng
 * Translation (entityType "policy"), VI là gốc.
 */

async function pubLang(): Promise<Lang> {
  try {
    const { getPubLocale } = await import("@/lib/locale");
    return (await getPubLocale()).lang;
  } catch {
    return "vi";
  }
}

async function shopNameOf(): Promise<string> {
  const s = await getSettings().catch(() => null);
  return s?.site_name || (await getBotDisplayName().catch(() => "Puni Store"));
}

export async function generateMetadata(): Promise<Metadata> {
  const lang = await pubLang();
  const shopName = await shopNameOf();
  let title = PRIVACY_TITLE;
  if (lang !== "vi") {
    try {
      const { localizeOne } = await import("@/lib/translate");
      title = (await localizeOne({ entityType: "policy", entityId: "privacy", field: "title", source: PRIVACY_TITLE }, lang)) ?? title;
    } catch { /* giữ gốc */ }
  }
  const full = `${title} — ${shopName}`;
  return { title: full, openGraph: { title: full, type: "website" }, twitter: { title: full } };
}

export default async function PubPrivacyPage() {
  const s = await getSettings().catch(() => null);
  const shopName = s?.site_name || (await getBotDisplayName().catch(() => "Puni Store"));
  const supportEmail = s?.support_email || "support@punistore.com";

  const lang = await pubLang();
  let title = PRIVACY_TITLE;
  let subtitle = privacySubtitle(shopName);
  let updatedLabel = PRIVACY_UPDATED_LABEL;
  let sections: PolicySection[] = privacySections(supportEmail);
  if (lang !== "vi") {
    try {
      const { localizeItems, trKey } = await import("@/lib/translate");
      const m = await localizeItems(privacyItems(shopName, supportEmail), lang);
      const g = (f: string, src: string) => m.get(trKey("policy", "privacy", f, lang)) ?? src;
      title = g("title", title);
      subtitle = g("subtitle", subtitle);
      updatedLabel = g("updatedLabel", updatedLabel);
      sections = sections.map((sec, i) => ({
        h: g(`s${i}h`, sec.h),
        paras: sec.paras?.map((p, j) => g(`s${i}p${j}`, p)),
        bullets: sec.bullets?.map((b, j) => g(`s${i}b${j}`, b)),
      }));
    } catch { /* giữ bản gốc VI */ }
  }

  /* Chrome công khai DÙNG CHUNG như mọi trang khách (Tín lệnh
   * 2026-12-03 17:24: trang này trước đây render TRẦN, không
   * header/menu/footer): DetailShell = PubHeader (burger/tìm
   * kiếm/giỏ) + drawer + PubFooter + back-to-top + bộ chọn
   * ngôn ngữ/tiền tệ. Nội dung + URL giữ nguyên; bỏ link "←
   * tên shop" cũ vì header đã có logo về trang chủ. */
  const viewer = await getPubViewer();
  const googleCfg = await getSocialConfig("google").catch(() => null);
  return (
    <DetailShell shopName={shopName} viewer={viewer} googleConfigured={!!googleCfg?.configured}>
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "8px 0 24px" }}>
        <h1 style={{ fontSize: 24, fontWeight: 800, margin: "14px 0 6px" }}>{title}</h1>
        <p style={{ fontSize: 13.5, color: "#667085", margin: "0 0 4px" }}>{subtitle}</p>
        <p style={{ fontSize: 13, color: "#667085", margin: "0 0 14px" }}>{updatedLabel} <strong style={{ color: "#344054" }}>02/12/2026</strong></p>
        <div style={{ background: "#fff", border: "1px solid #E7ECF3", borderRadius: 16, padding: "20px 22px" }}>
          {sections.map((sec) => (
            <section key={sec.h} style={{ marginBottom: 18 }}>
              <h2 style={{ fontSize: 15.5, fontWeight: 700, margin: "0 0 6px" }}>{sec.h}</h2>
              {sec.paras?.map((p) => (
                <p key={p.slice(0, 24)} style={{ fontSize: 14, lineHeight: 1.7, color: "#344054", margin: "0 0 6px" }}>{p}</p>
              ))}
              {sec.bullets ? (
                <ul style={{ margin: "2px 0 0", paddingLeft: 20, fontSize: 14, lineHeight: 1.7, color: "#344054" }}>
                  {sec.bullets.map((b) => (
                    <li key={b.slice(0, 24)} style={{ marginBottom: 4 }}>{b}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>
      </div>
    </DetailShell>
  );
}

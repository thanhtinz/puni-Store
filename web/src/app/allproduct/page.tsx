import type { Metadata } from "next";
import { getSettings } from "@/lib/settings";
import { getBotDisplayName } from "@/lib/discord-activity";
import { getSocialConfig } from "@/lib/social-login";
import { getPubLocale } from "@/lib/locale";
import { DetailShell, getPubViewer } from "@/app/pub/detail-shared";
import { AllProductsClient } from "./all-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Tất cả sản phẩm — Puni Store" };

/** Trang TẤT CẢ SẢN PHẨM (Tín lệnh 2026-12-04 14:18): nút
 *  "Xem tất cả" ở mục Nổi bật của trang chủ mở trang này.
 *  Khung trình bày theo mẫu SHOPKEY (Tín lệnh 2026-12-04
 *  15:14): đầu trang + thanh lọc Danh mục/Thể loại/Mức giá/
 *  Sắp xếp + lưới đầy đủ, bọc chrome công khai dùng chung
 *  như mọi trang khách. */
export default async function AllProductsPage() {
  const s = await getSettings().catch(() => null);
  const shopName = s?.site_name || (await getBotDisplayName().catch(() => "Puni Store"));
  const viewer = await getPubViewer();
  const googleCfg = await getSocialConfig("google").catch(() => null);
  const localeSel = await getPubLocale().catch(() => ({ lang: "vi" as const, currency: "VND" as const }));

  return (
    <DetailShell shopName={shopName} viewer={viewer} googleConfigured={!!googleCfg?.configured}>
      <AllProductsClient
        initialLang={localeSel.lang}
        initialCurrency={localeSel.currency}
        googleConfigured={!!googleCfg?.configured}
      />
    </DetailShell>
  );
}

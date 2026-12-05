import { NextResponse } from "next/server";
import { getSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { resolveLangConfig } from "@/lib/lang-config";

/** Cấu hình hiển thị công khai cho phía khách: tỉ giá quy đổi hiển thị (VND vẫn là
 *  tiền thật) + cấu hình ngôn ngữ hiệu lực (Admin → Ngôn ngữ). */
export async function GET() {
  const s = await getSettings().catch(() => null);
  // Dự phòng lấy từ DEFAULT_SETTINGS — nguồn mặc định duy nhất của toàn hệ thống
  // GĐ3: tiền hiển thị chỉ còn VNĐ (tiền lõi là VNĐ nguyên); các tỉ giá
  // EUR/CNY/… không còn được phục vụ nữa.
  const langCfg = resolveLangConfig(s ?? {});
  const hasOverrides = Object.keys(langCfg.overrides).length > 0;
  return NextResponse.json(
    { langsEnabled: langCfg.enabled, defaultLang: langCfg.defaultLang, overrides: langCfg.overrides },
    { headers: { "Cache-Control": hasOverrides ? "private, no-store" : "public, max-age=300" } }
  );
}

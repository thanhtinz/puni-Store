import { getSettings, normalizeSiteUrl, siteUrlFromSettings } from "@/lib/settings";
import { vndInput } from "@/lib/format";
import { requireAdminPage } from "@/lib/auth";
import { PageHead, Flash, I } from "@/components/ui";
import { CopyBtn } from "@/components/client";
import { adminSaveSettings } from "@/app/actions/admin";
import SettingsTabs from "@/components/settings-tabs";
import { ToolKeyField } from "@/components/settings-editors";
import { RichTextEditor } from "@/components/rich-editor";
import { ImageUpload } from "@/components/image-upload";
import { getServerI18n } from "@/lib/lang-server";
import { parseSeasonalTheme, type SeasonalTheme } from "@/lib/seasonal";
import { prisma } from "@/lib/db";
import { PassGiftPicker } from "@/components/pass-gift-picker";

export const dynamic = "force-dynamic";

/* ---- Trang trí mùa lễ hội: 9 chủ đề + bản xem trước mini (mẫu hạt rơi,
 * dùng đúng hình/màu hạt thật trong components/seasonal-decor — trang trí
 * chỉ còn hiệu ứng hạt rơi, không vòng treo/vật phẩm). ---- */
const SEASONAL_OPTIONS: Array<{ theme: SeasonalTheme; name: string; desc: string }> = [
  { theme: "tet", name: "Tết Nguyên Đán", desc: "Cánh hoa đào và hoa mai rơi" },
  { theme: "noel", name: "Giáng sinh", desc: "Tuyết rơi" },
  { theme: "halloween", name: "Halloween", desc: "Lá thu rơi và dơi bay" },
  { theme: "trungthu", name: "Trung thu", desc: "Sao sáng và đốm lồng đèn trôi" },
  { theme: "phucsinh", name: "Lễ Phục sinh", desc: "Trứng pastel và cánh hoa xuân rơi" },
  { theme: "blackfriday", name: "Black Friday", desc: "Thẻ giảm giá và giấy màu rơi" },
  { theme: "valentine", name: "Lễ Tình nhân", desc: "Trái tim hồng đỏ rơi" },
  { theme: "nammoi", name: "Năm mới", desc: "Giấy màu và tia lửa vàng rơi" },
  { theme: "quockhanh", name: "Quốc khánh", desc: "Sao vàng và giấy màu đỏ vàng rơi" },
];

/** Ô xem trước: nền tối nhẹ rải các hạt đúng hình/màu của hiệu ứng thật —
 *  mai vàng + cánh đào (Tết), bông tuyết (Noel), lá cam + dơi (Halloween),
 *  sao + đốm sáng (Trung thu), trứng pastel (Phục sinh), thẻ giá (Black
 *  Friday), trái tim (Valentine), giấy màu + tia lửa (Năm mới), sao vàng
 *  + giấy màu đỏ vàng (Quốc khánh). */
function SeasonalPreview({ theme }: { theme: SeasonalTheme }) {
  const bg = theme === "tet" ? "#FFF7ED" : theme === "noel" ? "#EFF6FF" : theme === "halloween" ? "#1F2937"
    : theme === "phucsinh" ? "#F0FDF4" : theme === "blackfriday" ? "#111827" : theme === "valentine" ? "#FFF1F2"
    : theme === "nammoi" ? "#172554" : theme === "quockhanh" ? "#7F1D1D" : "#1E1B4B";
  return (
    <svg viewBox="0 0 132 46" className="block h-11 w-full" aria-hidden>
      <rect x="0" y="0" width="132" height="46" rx="4" fill={bg} />
      {theme === "tet" && (
        <g>
          {[[18, 12], [52, 30], [88, 10], [116, 26]].map(([x, y], i) => (
            <path key={i} transform={`translate(${x},${y}) rotate(${i * 37})`} d="M0,-5 C3.4,-1.8 2.6,3.2 0,5.6 C-2.6,3.2 -3.4,-1.8 0,-5 Z" fill={["#F8A5C2", "#FFD1DC", "#F8A5C2", "#FCE4EC"][i]} />
          ))}
          {[[34, 22], [70, 14], [102, 34]].map(([x, y], i) => (
            <g key={i} transform={`translate(${x},${y})`}>
              {[0, 72, 144, 216, 288].map((deg) => {
                const rad = (deg * Math.PI) / 180;
                return <circle key={deg} cx={Math.cos(rad) * 2.6} cy={Math.sin(rad) * 2.6} r="2.1" fill="#FFC93C" />;
              })}
              <circle r="1.3" fill="#E8590C" />
            </g>
          ))}
        </g>
      )}
      {theme === "noel" && (
        <g stroke="#FFFFFF" strokeWidth="1.1" strokeLinecap="round">
          {[[16, 12, 4.6], [42, 28, 3.4], [66, 10, 5.2], [90, 24, 3.8], [114, 12, 4.4], [28, 36, 3], [78, 36, 3.2], [104, 38, 2.8]].map(([x, y, s], i) => (
            <g key={i} transform={`translate(${x},${y})`}>
              <path d={`M${-s},0 H${s} M${-s * 0.7},${-s * 0.7} L${s * 0.7},${s * 0.7} M${-s * 0.7},${s * 0.7} L${s * 0.7},${-s * 0.7}`} />
              <circle r="1.2" fill="#FFFFFF" stroke="none" />
            </g>
          ))}
        </g>
      )}
      {theme === "halloween" && (
        <g>
          {[[20, 14], [50, 30], [84, 28], [112, 12]].map(([x, y], i) => (
            <path key={i} transform={`translate(${x},${y}) rotate(${i * 43 - 20})`} d="M0,-5.6 C3.8,-2 3,3.6 0,6.2 C-3,3.6 -3.8,-2 0,-5.6 Z" fill={["#F97316", "#F59E0B", "#EA580C", "#B45309"][i]} />
          ))}
          <path transform="translate(66,14)" d="M0,-1.4 C-2.6,-4.6 -7.4,-5 -10.6,-2.4 C-8.8,-1.2 -8.2,0.2 -8.4,1.8 C-5.6,0 -2.6,0.4 0,2.6 C2.6,0.4 5.6,0 8.4,1.8 C8.2,0.2 8.8,-1.2 10.6,-2.4 C7.4,-5 2.6,-4.6 0,-1.4 Z" fill="#0B0F16" />
        </g>
      )}
      {theme === "trungthu" && (
        <g>
          {[[24, 14, "#FDE68A"], [64, 30, "#FBCFE8"], [104, 12, "#FDE68A"]].map(([x, y, c], i) => (
            <path key={i} transform={`translate(${x},${y})`} d="M0,-6 C0.8,-1.6 1.6,-0.8 6,0 C1.6,0.8 0.8,1.6 0,6 C-0.8,1.6 -1.6,0.8 -6,0 C-1.6,-0.8 -0.8,-1.6 0,-6 Z" fill={c as string} />
          ))}
          {[[44, 34, "#FB923C"], [86, 34, "#38BDF8"], [120, 32, "#F472B6"]].map(([x, y, c], i) => (
            <g key={i}>
              <circle cx={x as number} cy={y as number} r="6.5" fill={c as string} opacity="0.28" />
              <circle cx={x as number} cy={y as number} r="2.6" fill={c as string} opacity="0.9" />
            </g>
          ))}
        </g>
      )}
      {theme === "phucsinh" && (
        <g>
          {[[24, 18, "#FBCFE8", "#F472B6"], [62, 26, "#A7F3D0", "#34D399"], [100, 16, "#DDD6FE", "#8B5CF6"]].map(([x, y, b, d], i) => (
            <g key={i} transform={`translate(${x},${y}) rotate(${i * 14 - 10})`}>
              <path d="M0,-7 C3.2,-7 5.4,-2.8 5.4,0.6 C5.4,4.4 3.2,7 0,7 C-3.2,7 -5.4,4.4 -5.4,0.6 C-5.4,-2.8 -3.2,-7 0,-7 Z" fill={b as string} />
              {i === 0 && <g fill={d as string}><circle cx="-2" cy="-2" r="1.1" /><circle cx="2.2" cy="0.6" r="1.1" /><circle cx="-1.4" cy="3.4" r="1.1" /></g>}
              {i === 1 && <g fill={d as string}><rect x="-5.4" y="-2.6" width="10.8" height="1.8" /><rect x="-5.4" y="1.6" width="10.8" height="1.8" /></g>}
              {i === 2 && <path d="M-5,0.4 L-2.5,-1.4 L0,0.4 L2.5,-1.4 L5,0.4" stroke={d as string} strokeWidth="1.4" fill="none" />}
            </g>
          ))}
          {[[42, 12], [84, 34], [118, 32]].map(([x, y], i) => (
            <path key={i} transform={`translate(${x},${y}) rotate(${i * 41})`} d="M0,-4.6 C3,-1.6 2.4,3 0,5.2 C-2.4,3 -3,-1.6 0,-4.6 Z" fill={["#F8BBD0", "#FFFFFF", "#FCE4EC"][i]} />
          ))}
        </g>
      )}
      {theme === "blackfriday" && (
        <g>
          {[[34, 20, "#DC2626"], [92, 26, "#111827"]].map(([x, y, c], i) => (
            <g key={i} transform={`translate(${x},${y}) rotate(${i === 0 ? -14 : 12})`}>
              <path d="M-13,-6.4 L2,-6.4 L13,0 L2,6.4 L-13,6.4 Z" fill={c as string} stroke="#374151" strokeWidth="0.7" />
              <circle cx="-8" cy="0" r="1.7" fill="#F9FAFB" />
              <text x="2.5" y="0.5" textAnchor="middle" dominantBaseline="middle" fontSize="9" fontWeight="700" fill="#FFFFFF">%</text>
            </g>
          ))}
          {[[12, 34, "#F59E0B", 20], [58, 10, "#DC2626", -30], [70, 36, "#FACC15", 45], [116, 10, "#F59E0B", 10], [120, 38, "#DC2626", 60]].map(([x, y, c, r], i) => (
            <rect key={i} x={-4.4} y={-2.4} width="8.8" height="4.8" transform={`translate(${x},${y}) rotate(${r})`} fill={c as string} />
          ))}
        </g>
      )}
      {theme === "valentine" && (
        <g>
          {[[22, 16, "#F43F5E", 1], [52, 30, "#EC4899", 0.78], [82, 14, "#FB7185", 0.9], [110, 28, "#E11D48", 0.84], [38, 36, "#F9A8D4", 0.6], [98, 38, "#F472B6", 0.62]].map(([x, y, c, k], i) => (
            <path key={i} transform={`translate(${x},${y}) scale(${k})`} d="M0,6.4 C-0.8,5.2 -7.4,1.6 -7.4,-2.4 C-7.4,-5.4 -5.2,-7 -3,-7 C-1.2,-7 0,-5.8 0,-4.4 C0,-5.8 1.2,-7 3,-7 C5.2,-7 7.4,-5.4 7.4,-2.4 C7.4,1.6 0.8,5.2 0,6.4 Z" fill={c as string} />
          ))}
        </g>
      )}
      {theme === "nammoi" && (
        <g>
          {[[16, 12, "#EF4444", 24], [38, 30, "#F59E0B", -32], [60, 14, "#10B981", 52], [84, 32, "#3B82F6", 12], [106, 12, "#A855F7", -18], [122, 30, "#EC4899", 38], [28, 38, "#FACC15", 66]].map(([x, y, c, r], i) => (
            <rect key={i} x={-4.6} y={-2.5} width="9.2" height="5" transform={`translate(${x},${y}) rotate(${r})`} fill={c as string} />
          ))}
          {[[48, 36], [96, 22], [118, 38]].map(([x, y], i) => (
            <path key={i} transform={`translate(${x},${y})`} d="M0,-4.6 C0.6,-1.2 1.2,-0.6 4.6,0 C1.2,0.6 0.6,1.2 0,4.6 C-0.6,1.2 -1.2,0.6 -4.6,0 C-1.2,-0.6 -0.6,-1.2 0,-4.6 Z" fill="#FDE047" />
          ))}
        </g>
      )}
      {theme === "quockhanh" && (
        <g>
          {[[26, 16, 6.4], [66, 28, 5.2], [104, 14, 6], [46, 36, 4.4], [118, 34, 4.6]].map(([x, y, s], i) => (
            <path key={i} transform={`translate(${x},${y}) rotate(${i * 18 - 12})`} d={`M0,${-(s as number)} L${(s as number) * 0.24},${-(s as number) * 0.32} L${(s as number) * 0.95},${-(s as number) * 0.31} L${(s as number) * 0.38},${(s as number) * 0.12} L${(s as number) * 0.59},${(s as number) * 0.81} L0,${(s as number) * 0.42} L${-(s as number) * 0.59},${(s as number) * 0.81} L${-(s as number) * 0.38},${(s as number) * 0.12} L${-(s as number) * 0.95},${-(s as number) * 0.31} L${-(s as number) * 0.24},${-(s as number) * 0.32} Z`} fill={["#FACC15", "#F59E0B", "#FDE047", "#FACC15", "#F59E0B"][i]} />
          ))}
          {[[14, 36, "#DC2626", 30], [84, 10, "#F59E0B", -24], [96, 38, "#DC2626", 48]].map(([x, y, c, r], i) => (
            <rect key={i} x={-4.2} y={-2.3} width="8.4" height="4.6" transform={`translate(${x},${y}) rotate(${r})`} fill={c as string} />
          ))}
        </g>
      )}
    </svg>
  );
}

/** Trang Cài đặt admin — dựng theo bố cục panel mẫu: các tab gạch chân cuộn ngang
 *  (Chung → Thanh toán → Email → Telegram → Thông báo → Google → Khuyến mãi →
 *  Giới thiệu → Pass → Bảo mật → Cron Job → API → AI tư vấn → USDT →
 *  Script/HTML), MỘT nút Lưu cài đặt ở góc phải header cho toàn trang.
 *  (Tab chọn kiểu trang Đăng nhập/Đăng ký đã bỏ — auth chỉ còn MỘT thiết kế.) */
export default async function AdminSettings( { searchParams: searchParamsPromise }: { searchParams: Promise<{ msg?: string; err?: string; tab?: string }> }) {
  const searchParams = await searchParamsPromise;
  await requireAdminPage();
  const { L, Ld } = await getServerI18n(null);
  const s = await getSettings();
  // Danh sách cho bộ chọn QUÀ THÁNG của Pass (tab Pass): sản phẩm Premium
  // đang bán + các gói đang bán của chúng.
  const passGiftProducts = await prisma.premiumProduct.findMany({
    where: { active: true },
    orderBy: [{ sort: "asc" }, { id: "asc" }],
    select: { id: true, name: true, variants: { where: { active: true }, orderBy: [{ sort: "asc" }, { id: "asc" }], select: { id: true, name: true } } },
  });
  const seasonalTheme = parseSeasonalTheme(s.seasonal_theme) || "tet";
  const base = siteUrlFromSettings(s) || "https://your-domain.vn";
  const cronUrl = `${base}/api/cron/sync?secret=${s.cron_secret || "<CRON_SECRET>"}&services=1`;

  const infoBox = "rounded-xl bg-brand-50 px-4 py-3 text-[13px] leading-relaxed text-slate-600";
  const warnBox = "rounded-xl bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-amber-700";

  /* ---------------- Chung ---------------- */
  const chung = (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <div className="space-y-6">
        <section className="card p-6 space-y-4">
          <div className="font-bold text-slate-900">{L("Thương hiệu")}</div>
          <div><label className="lbl">{L("Tên website")}</label><input className="inp" name="site_name" defaultValue={s.site_name} /></div>
          <div><label className="lbl">{L("Liên kết web")}</label><input className="inp" name="site_url" defaultValue={s.site_url} placeholder="https://punistore.com" /><p className="mt-1 text-xs text-slate-400">{L("Dùng cho liên kết trong email gửi khách, thẻ chia sẻ và địa chỉ chính thức của web.")}</p></div>
          <div><label className="lbl">{L("Khẩu hiệu (tagline)")}</label><input className="inp" name="site_tagline" defaultValue={s.site_tagline} /></div>
          <div><label className="lbl">{L("Logo (để trống dùng chữ viết tắt)")}</label><ImageUpload name="logo_url" defaultValue={s.logo_url} stamp={false} /><p className="mt-1 text-xs text-slate-400">{L("PNG, JPG — hiển thị ở header. Logo là dấu hiệu thương hiệu nên KHÔNG bị đóng dấu mờ.")}</p></div>
          <div><label className="lbl">{L("Logo menu (ảnh ngang — để trống dùng logo nhỏ)")}</label><ImageUpload name="logo_menu_url" defaultValue={s.logo_menu_url} stamp={false} /><p className="mt-1 text-xs text-slate-400">{L("PNG, JPG — hiển thị ở đầu ngăn kéo menu trên điện thoại.")}</p></div>
          <div className="rounded-xl border border-slate-200 p-4">
            <div className="text-sm font-bold text-slate-800">{L("Đóng dấu mờ (watermark) lên ảnh tải lên")}</div>
            <p className="mt-1 text-xs text-slate-400">{L("Ảnh sản phẩm, banner, ảnh bìa... tải lên qua các ô ảnh trong admin sẽ có thêm bản đã đóng dấu mờ lặp chéo; mặt công khai chỉ hiển thị bản đó. Logo/favicon không bị đóng dấu.")}</p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div><label className="lbl">{L("Bật đóng dấu")}</label><select className="inp" name="watermark_enabled" defaultValue={s.watermark_enabled || "1"}><option value="1">{L("Bật")}</option><option value="0">{L("Tắt")}</option></select></div>
              <div><label className="lbl">{L("Chữ đóng dấu (để trống = tên website)")}</label><input className="inp" name="watermark_text" defaultValue={s.watermark_text} placeholder={s.site_name} /></div>
              <div><label className="lbl">{L("Độ đậm dấu mờ (%)")}</label><input className="inp" name="watermark_opacity" type="number" min={5} max={80} defaultValue={s.watermark_opacity || "35"} /></div>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="lbl">{L("Màu chủ đạo mặc định (khách mới)")}</label>
              <select className="inp" name="default_accent" defaultValue={s.default_accent || "blue"}>
                <option value="blue">{L("Xanh dương")}</option><option value="violet">{L("Tím")}</option><option value="emerald">{L("Xanh lá")}</option>
                <option value="orange">{L("Cam")}</option><option value="rose">{L("Hồng")}</option><option value="teal">{L("Ngọc")}</option>
              </select>
            </div>
            <div>
              <label className="lbl">{L("Chế độ nền mặc định")}</label>
              <select className="inp" name="default_mode" defaultValue={s.default_mode || "light"}>
                <option value="light">{L("Sáng")}</option><option value="dark">{L("Tối")}</option>
              </select>
            </div>
          </div>
          <div>
            <label className="lbl">{L("Chế độ bảo trì (chặn khách, admin vẫn vào được)")}</label>
            <select className="inp" name="maintenance" defaultValue={s.maintenance === "1" ? "1" : "0"}>
              <option value="0">{L("Tắt — site hoạt động bình thường")}</option>
              <option value="1">{L("Bật — đang bảo trì")}</option>
            </select>
          </div>
        </section>
        <section className="card p-6 space-y-4">
          <div className="font-bold text-slate-900">{L("Thông tin khác")}</div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div><label className="lbl">{L("Email liên hệ")}</label><input className="inp" name="contact_email" defaultValue={s.contact_email} placeholder="support@domain.vn" /></div>
            <div><label className="lbl">Hotline</label><input className="inp" name="support_hotline" defaultValue={s.support_hotline} /></div>
            <div><label className="lbl">{L("Telegram hỗ trợ")}</label><input className="inp" name="support_telegram" defaultValue={s.support_telegram} placeholder="@username" /></div>
            <div><label className="lbl">{L("Zalo hỗ trợ (số điện thoại hoặc link)")}</label><input className="inp" name="support_zalo" defaultValue={s.support_zalo} placeholder={L("09xx xxx xxx hoặc https://zalo.me/...")} /></div>
            <div><label className="lbl">{L("Facebook hỗ trợ")}</label><input className="inp" name="support_facebook" defaultValue={s.support_facebook} /></div>
          </div>
          <div><label className="lbl">{L("Chữ chân trang (footer) — để trống dùng mặc định")}</label><input className="inp" name="footer_text" defaultValue={s.footer_text} /></div>
        </section>
        <section className="card p-6 space-y-4">
          <div className="font-bold text-slate-900">{L("Phân trang danh sách")}</div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div><label className="lbl">{L("Số sản phẩm mỗi trang ở danh mục khách")}</label><input className="inp" name="catalog_page_size" type="number" min="1" max="100" defaultValue={s.catalog_page_size} /></div>
            <div><label className="lbl">{L("Số đơn mỗi trang ở lịch sử khách")}</label><input className="inp" name="history_page_size" type="number" min="1" max="100" defaultValue={s.history_page_size} /></div>
            <div><label className="lbl">{L("Số sản phẩm mỗi trang ở trang quản trị sản phẩm")}</label><input className="inp" name="admin_product_page_size" type="number" min="1" max="100" defaultValue={s.admin_product_page_size} /></div>
            <div><label className="lbl">{L("Số dòng mỗi trang ở danh sách quản trị")}</label><input className="inp" name="admin_list_page_size" type="number" min="1" max="200" defaultValue={s.admin_list_page_size} /></div>
          </div>
          <p className="text-xs text-slate-400">{L("Áp dụng cho danh mục các khu Game Key, Gift Card, Top-Up, Manual Services, các trang lịch sử đơn và toàn bộ trang sản phẩm trong quản trị.")}</p>
        </section>
      </div>
      <div className="space-y-6">
        <section className="card p-6 space-y-4">
          <div className="font-bold text-slate-900">{L("Trang trí mùa lễ hội")}</div>
          <p className="text-xs leading-relaxed text-slate-400">{L("Đến mùa lễ, bật công tắc này là toàn bộ trang khách (trang chủ và khu vực sau khi đăng nhập) có hiệu ứng hạt rơi theo chủ đề đã chọn. Tắt là gỡ sạch hoàn toàn. Khu vực quản trị không hiển thị trang trí.")}</p>
          <div>
            <label className="lbl">{L("Bật trang trí mùa lễ hội")}</label>
            {/* Công tắc chính đã dời về Admin → Mô-đun (đợt 126 — một
                công tắc một chỗ); ở đây chỉ chọn chủ đề. */}
            <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-500">
              {s.seasonal_decor_enabled === "1" ? L("Đang bật") : L("Đang tắt")} — {L("bật/tắt trang trí ở")} <a href="/admin/mo-dun" className="font-semibold text-brand-600">{L("Admin → Mô-đun")}</a>.
            </p>
          </div>
          <div>
            <label className="lbl">{L("Chủ đề trang trí")}</label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
              {SEASONAL_OPTIONS.map((o) => (
                <label key={o.theme} className="cursor-pointer">
                  <input type="radio" name="seasonal_theme" value={o.theme} defaultChecked={seasonalTheme === o.theme} className="peer sr-only" />
                  <div className="rounded-xl border border-slate-200 p-3 transition hover:border-slate-300 peer-checked:border-brand-500 peer-checked:bg-brand-50 peer-checked:ring-1 peer-checked:ring-brand-500">
                    <SeasonalPreview theme={o.theme} />
                    <div className="mt-2 text-sm font-semibold text-slate-800">{L(o.name)}</div>
                    <div className="text-xs text-slate-400">{L(o.desc)}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>
        </section>
      <section className="card p-6 space-y-4">
        <div className="font-bold text-slate-900">{L("Đơn hàng & vận hành")}</div>
        <div><label className="lbl">{L("Ngưỡng cảnh báo số dư nhà cung cấp mặc định (VNĐ) — khi nhà cung cấp chưa đặt riêng")}</label><input className="inp" name="provider_low_balance_default" type="number" step="1" min="0" defaultValue={vndInput(parseInt(s.provider_low_balance_default) || 0)} /></div>
        <div><label className="lbl">{L("Tối đa gói định kỳ đang chạy / khách")}</label><input className="inp" name="subscription_max_active" type="number" min="1" defaultValue={s.subscription_max_active} /></div>
        <div><label className="lbl">{L("Auto-refill: cửa sổ xử lý sau khi đơn hoàn thành (ngày)")}</label><input className="inp" name="auto_refill_window_days" type="number" min="1" defaultValue={s.auto_refill_window_days} /></div>
        <div><label className="lbl">{L("Auto-refill: chờ sau hoàn thành (phút)")}</label><input className="inp" name="auto_refill_settle_minutes" type="number" min="0" defaultValue={s.auto_refill_settle_minutes} /></div>
        <div><label className="lbl">{L("Dọn dẹp hệ thống: xoá dữ liệu cũ hơn (ngày)")}</label><input className="inp" name="cleanup_retention_days" type="number" min="1" defaultValue={s.cleanup_retention_days} /></div>
        <div>
          <label className="lbl">{L("Bảo vệ lợi nhuận (chặn đặt đơn khi giá bán sau chiết khấu thấp hơn giá vốn)")}</label>
          <select className="inp" name="profit_protection" defaultValue={s.profit_protection === "0" ? "0" : "1"}><option value="1">{L("Bật")}</option><option value="0">{L("Tắt")}</option></select>
        </div>
      </section>
              </div>
    </div>
  );

  /* ---------------- SEO (đợt 121 — khu cấu hình SEO chuyên nghiệp) ----------------
   * Toàn bộ thẻ meta của web đọc từ các trường dưới đây (lưu DB) qua layout —
   * không hardcode trong code. meta_description/meta_keywords/og_image_url/
   * favicon_url/ga_id/gsc_verification là các khoá CŨ, chỉ chuyển vị trí quản
   * về tab này; khoá mới của đợt 121: seo_default_title,
   * og_title, og_description, twitter_card, seo_indexing, seo_home_title,
   * seo_home_description. */
  const canonicalBase = siteUrlFromSettings(s);
  const canonicalFromDb = normalizeSiteUrl(s.site_url);
  const seo = (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <div className="space-y-6">
        <section className="card p-6 space-y-4">
          <div className="font-bold text-slate-900">{L("Meta mặc định toàn web")}</div>
          <div><label className="lbl">{L("Tiêu đề mặc định")}</label><input className="inp" name="seo_default_title" defaultValue={s.seo_default_title} placeholder={`${s.site_name || "Puni Store"} — ${s.site_tagline || ""}`} /><p className="mt-1 text-xs text-slate-400">{L("Dùng cho trang không có tiêu đề riêng. Để trống = tự ghép Tên website + Khẩu hiệu.")}</p></div>
          <div><label className="lbl">{L("Mô tả mặc định (Meta Description)")}</label><textarea className="inp" name="meta_description" rows={3} defaultValue={s.meta_description} placeholder={L("Mô tả ngắn hiển thị trên Google...")} /><p className="mt-1 text-xs text-slate-400">{L("Khuyến nghị tối đa ~160 ký tự. Để trống = dùng Khẩu hiệu (tagline).")}</p></div>
          <div><label className="lbl">{L("Từ khoá mặc định (Meta Keywords, cách nhau dấu phẩy)")}</label><input className="inp" name="meta_keywords" defaultValue={s.meta_keywords} /></div>
        </section>
        <section className="card p-6 space-y-4">
          <div className="font-bold text-slate-900">{L("Ghi đè SEO cho trang chủ")}</div>
          <div><label className="lbl">{L("Tiêu đề trang chủ")}</label><input className="inp" name="seo_home_title" defaultValue={s.seo_home_title} /><p className="mt-1 text-xs text-slate-400">{L("Chỉ áp cho trang chủ, dùng nguyên văn. Để trống = theo mặc định toàn web.")}</p></div>
          <div><label className="lbl">{L("Mô tả trang chủ")}</label><textarea className="inp" name="seo_home_description" rows={3} defaultValue={s.seo_home_description} /><p className="mt-1 text-xs text-slate-400">{L("Để trống = theo mô tả mặc định toàn web.")}</p></div>
          <p className="text-xs text-slate-400">{L("SEO riêng của từng sản phẩm nằm trong form sửa sản phẩm (mục SEO); SEO riêng của danh mục nằm trong form sửa danh mục Premium.")}</p>
        </section>
        <section className="card p-6 space-y-3">
          <div className="font-bold text-slate-900">{L("Xem trước SEO (Google)")}</div>
          <div className="rounded-xl border border-slate-200 px-4 py-3">
            <div className="truncate text-lg leading-snug text-[#1a0dab]">{s.seo_home_title || s.seo_default_title || `${s.site_name || L("Tên website")}${s.site_tagline ? ` — ${s.site_tagline}` : ""}`}</div>
            <div className="truncate text-sm text-[#006621]">{base.replace(/^https?:\/\//, "")}</div>
            <p className="mt-0.5 line-clamp-2 text-sm leading-relaxed text-slate-600">{s.seo_home_description || s.meta_description || L("Chưa có mô tả — điền Mô tả mặc định ở thẻ phía trên để kết quả tìm kiếm hiển thị đẹp hơn.")}</p>
          </div>
          <p className="text-xs text-slate-400">{L("Bản xem trước theo giá trị đang lưu hiện tại (trang chủ).")}</p>
        </section>
      </div>
      <div className="space-y-6">
        <section className="card p-6 space-y-4">
          <div className="font-bold text-slate-900">{L("Chia sẻ OG + Twitter")}</div>
          <div><label className="lbl">{L("Tiêu đề chia sẻ (OG Title)")}</label><input className="inp" name="og_title" defaultValue={s.og_title} placeholder={s.site_name || "Puni Store"} /><p className="mt-1 text-xs text-slate-400">{L("Hiện khi chia sẻ link lên Facebook/Zalo/Twitter. Để trống = dùng Tên website.")}</p></div>
          <div><label className="lbl">{L("Mô tả chia sẻ (OG Description)")}</label><textarea className="inp" name="og_description" rows={3} defaultValue={s.og_description} /><p className="mt-1 text-xs text-slate-400">{L("Để trống = dùng Mô tả mặc định toàn web.")}</p></div>
          <div><label className="lbl">{L("Ảnh chia sẻ (OG Image)")}</label><ImageUpload name="og_image_url" defaultValue={s.og_image_url} stamp /><p className="mt-1 text-xs text-slate-400">{L("Ảnh hiển thị khi chia sẻ link website lên mạng xã hội (Zalo, Facebook...). Kích thước khuyến nghị: 1200x630. Để trống = dùng logo ngang của web.")}</p></div>
          <div>
            <label className="lbl">{L("Loại thẻ Twitter (Twitter Card)")}</label>
            <select className="inp" name="twitter_card" defaultValue={s.twitter_card === "summary" ? "summary" : "summary_large_image"}>
              <option value="summary_large_image">{L("Ảnh lớn (summary_large_image)")}</option>
              <option value="summary">{L("Ảnh nhỏ (summary)")}</option>
            </select>
          </div>
        </section>
        <section className="card p-6 space-y-4">
          <div className="font-bold text-slate-900">{L("Favicon & Canonical")}</div>
          <div><label className="lbl">{L("Favicon")}</label><ImageUpload name="favicon_url" defaultValue={s.favicon_url} stamp={false} previewClass="h-16 w-16" /><p className="mt-1 text-xs text-slate-400">{L("Ảnh vuông (tỉ lệ 1x1) hiển thị trên tab trình duyệt, ICO hoặc PNG. Để trống = dùng favicon Puni Store gói sẵn.")}</p></div>
          <div>
            <label className="lbl">{L("Địa chỉ gốc Canonical")}</label>
            {canonicalFromDb ? (
              <>
                <input className="inp font-mono" readOnly value={canonicalFromDb} />
                <p className="mt-1 text-xs text-slate-400">{L("Tự sinh theo Liên kết web đã cấu hình ở tab Chung — canonical, thẻ OG và sitemap của toàn web đều lấy gốc này.")}</p>
              </>
            ) : canonicalBase ? (
              <>
                <input className="inp font-mono" readOnly value={canonicalBase} />
                <p className="mt-1 text-xs text-amber-600">{L("Chưa cấu hình Liên kết web — gốc này đang tạm lấy từ biến môi trường của máy chủ. Hãy điền Liên kết web ở tab Chung để cố định một gốc chính thức.")}</p>
              </>
            ) : (
              <div className={warnBox}>{L("Chưa cấu hình Liên kết web — canonical/OG/sitemap đang tạm rơi về host của request. Hãy điền Liên kết web ở tab Chung để cố định một gốc chính thức.")}</div>
            )}
          </div>
        </section>
        <section className="card p-6 space-y-4">
          <div className="font-bold text-slate-900">{L("Đo lường & xác minh Google")}</div>
          <div><label className="lbl">{L("Google Analytics — GA4 Measurement ID")}</label><input className="inp" name="ga_id" defaultValue={s.ga_id} placeholder="G-XXXXXXXXXX" /><p className="mt-1 text-xs text-slate-400">{L("Điền ID đo lường GA4, hệ thống tự chèn mã theo dõi vào mọi trang.")}</p></div>
          <div><label className="lbl">{L("Google Search Console — mã xác minh")}</label><input className="inp" name="gsc_verification" defaultValue={s.gsc_verification} placeholder={L("Mã trong thẻ meta google-site-verification")} /><p className="mt-1 text-xs text-slate-400">{L("Chỉ dán phần mã (content), hệ thống tự sinh thẻ meta xác minh.")}</p></div>
        </section>
        <section className="card p-6 space-y-4">
          <div className="font-bold text-slate-900">{L("Lập chỉ mục & tệp SEO")}</div>
          <div>
            <label className="lbl">{L("Cho phép Google lập chỉ mục toàn web")}</label>
            <select className="inp" name="seo_indexing" defaultValue={s.seo_indexing === "0" ? "0" : "1"}>
              <option value="1">{L("Bật — lập chỉ mục bình thường")}</option>
              <option value="0">{L("Tắt — chặn toàn bộ (web chưa mở)")}</option>
            </select>
            <p className="mt-1 text-xs text-slate-400">{L("Tắt là robots.txt chặn mọi bot và mọi trang gắn thẻ noindex — dùng khi web chưa chính thức mở, nhớ bật lại khi ra mắt.")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href="/robots.txt" target="_blank" rel="noreferrer" className="btn-ghost btn-sm">{L("Xem robots.txt")}</a>
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="btn-ghost btn-sm">{L("Xem sitemap.xml")}</a>
          </div>
          <p className="text-xs text-slate-400">{L("robots.txt và sitemap.xml được sinh tự động theo Liên kết web + công tắc lập chỉ mục ở trên.")}</p>
        </section>
      </div>
    </div>
  );

  /* ---------------- Thanh toán ---------------- */

  /* ---------------- Email ---------------- */
  const email = (
    <section className="card p-6 space-y-4">
      <div className="font-bold text-slate-900">{L("Cấu hình SMTP Email")}</div>
      <div>
        <label className="lbl">{L("Gửi email qua SMTP")}</label>
        <select className="inp" name="smtp_enabled" defaultValue={s.smtp_enabled === "0" ? "0" : "1"}><option value="1">{L("Bật")}</option><option value="0">{L("Tắt — hệ thống không gửi email")}</option></select>
      </div>
      {s.smtp_enabled === "0" && <div className={warnBox}>{L("SMTP đang tắt — Email xác minh và thông báo sẽ không được gửi.")}</div>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="lg:col-span-2"><label className="lbl">SMTP Host</label><input className="inp" name="smtp_host" defaultValue={s.smtp_host} placeholder="VD: smtp.gmail.com" /></div>
        <div><label className="lbl">Port</label><input className="inp" name="smtp_port" type="number" defaultValue={s.smtp_port} /></div>
        <div><label className="lbl">{L("Mã hóa")}</label>
          <select className="inp" name="smtp_secure" defaultValue={s.smtp_secure === "1" ? "1" : "0"}><option value="0">{L("STARTTLS (cổng 587)")}</option><option value="1">{L("SSL/TLS (cổng 465)")}</option></select></div>
        <div><label className="lbl">Username</label><input className="inp" name="smtp_user" defaultValue={s.smtp_user} /></div>
        <div><label className="lbl">Password</label><input className="inp" name="smtp_pass" defaultValue={s.smtp_pass} autoComplete="off" /></div>
        <div><label className="lbl">{L("Từ Email (From)")}</label><input className="inp" name="smtp_from" defaultValue={s.smtp_from} placeholder="VD: no-reply@domain.vn" /></div>
        <div><label className="lbl">{L("Từ Tên")}</label><input className="inp" name="smtp_from_name" defaultValue={s.smtp_from_name} placeholder={`VD: ${s.site_name || "Puni Store"} Support`} /></div>
      </div>
      <p className="text-xs text-slate-400">{L("Dùng cho Email Marketing và thông báo hệ thống. Gmail cần bật xác minh 2 bước và tạo App Password. Gửi email thử ở mục")} <b>{L("Email Marketing")}</b>{L(".")}</p>
    </section>
  );

  /* ---------------- Thông báo ---------------- */
  /* ---------------- Pass (gói thành viên) ---------------- */
  const pass = (
    <section className="card p-6 space-y-4">
      <div className="font-bold text-slate-900">{L("Gói thành viên Pass")}</div>
      <div className={infoBox}>{L("Khách mua Pass bằng số dư ví tại trang /pass. Khi còn hạn, đơn trong phạm vi áp dụng được giảm thêm % (tính sau flash sale và mã giảm giá) và hoàn % tiền về ví (tính trên số tiền thực trả). Đơn bị hoàn tiền sẽ thu hồi phần hoàn tương ứng. Mọi giá trị dưới đây đều do bạn đặt — giá kỳ nào để 0đ thì kỳ đó không bán.")}</div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="lbl">{L("Bật gói Pass")}</label>
          {/* Công tắc chính đã dời về Admin → Mô-đun (đợt 126 — một công
              tắc một chỗ); ở đây chỉ đặt giá + thông số gói. */}
          <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-500">
            {s.pass_enabled === "1" ? L("Đang bật") : L("Đang tắt")} — {L("bật/tắt Pass ở")} <a href="/admin/mo-dun" className="font-semibold text-brand-600">{L("Admin → Mô-đun")}</a>.
          </p>
        </div>
        <div><label className="lbl">{L("Tên gói (để trống = Pass)")}</label><input className="inp" name="pass_name" defaultValue={s.pass_name} placeholder="Pass" /></div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div><label className="lbl">{L("Giá 1 tháng (VNĐ)")}</label><input className="inp" name="pass_price_1m" type="number" step="1" min="0" defaultValue={vndInput(parseInt(s.pass_price_1m) || 0)} /></div>
        <div><label className="lbl">{L("Giá 3 tháng (VNĐ)")}</label><input className="inp" name="pass_price_3m" type="number" step="1" min="0" defaultValue={vndInput(parseInt(s.pass_price_3m) || 0)} /></div>
        <div><label className="lbl">{L("Giá 12 tháng (VNĐ)")}</label><input className="inp" name="pass_price_12m" type="number" step="1" min="0" defaultValue={vndInput(parseInt(s.pass_price_12m) || 0)} /></div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div><label className="lbl">{L("Hoàn tiền mỗi đơn (%)")}</label><input className="inp" name="pass_cashback_percent" type="number" step="0.5" min="0" max="100" defaultValue={s.pass_cashback_percent} /></div>
        <div><label className="lbl">{L("Giảm thêm khi thanh toán (%)")}</label><input className="inp" name="pass_discount_percent" type="number" step="0.5" min="0" max="100" defaultValue={s.pass_discount_percent} /></div>
        <div>
          <label className="lbl">{L("Phạm vi áp dụng")}</label>
          <select className="inp" name="pass_scope" defaultValue={s.pass_scope === "SMM" ? "ALL" : s.pass_scope || "ALL"}>
            <option value="ALL">{L("Tất cả đơn")}</option>
            <option value="PREMIUM">{L("Chỉ sản phẩm Premium")}</option>
          </select>
        </div>
      </div>
      <div className="border-t border-slate-100 pt-4">
        <div className="text-sm font-bold text-slate-800">{L("Quà tặng mỗi tháng")}</div>
        <p className="mt-1 text-xs text-slate-400">{L("Thành viên còn hạn Pass được nhận miễn phí gói này 1 lần mỗi tháng, giao qua đơn hàng 0đ như đơn mua thường. Để trống = không có quà tháng.")}</p>
        <div className="mt-3">
          <PassGiftPicker
            products={passGiftProducts}
            defaultProductId={s.pass_gift_product_id || ""}
            defaultVariantId={s.pass_gift_variant_id || ""}
            labels={{ product: L("Sản phẩm quà tặng"), variant: L("Gói quà tặng"), none: L("— Không có quà —") }}
          />
        </div>
        <p className="mt-2 text-xs text-slate-400">{L("Câu hỏi thường gặp của trang Pass sửa ở Bài viết, danh mục \"pass-faq\".")}</p>
      </div>
    </section>
  );

  /* ---------------- Cron Job ---------------- */
  const cronRow = (title: string, freq: string, url: string, note?: string) => (
    <div className="rounded-xl border-2 border-dashed border-slate-200 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-slate-800">{L(title)}</span>
        <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">{L(freq)}</span>
        <span className="ml-auto"><CopyBtn embedded text={url} /></span>
      </div>
      <code className="mt-1.5 block break-all text-[13px] text-slate-600">{url}</code>
      {note && <p className="mt-1 text-xs text-slate-400">{L(note)}</p>}
    </div>
  );
  const cron = (
    <>
      <div className={warnBox}>{L("Hệ thống chạy nền qua MỘT đường dẫn cron duy nhất: mỗi lần gọi, hệ thống tự đồng bộ trạng thái đơn Premium, đồng bộ catalog & giá từ nhà cung cấp, kiểm tra số dư nhà cung cấp và gửi báo cáo ngày. Cài cron gọi mỗi 5–10 phút là đủ.")}</div>
      <section className="card p-6 space-y-3.5">
        <div className="font-bold text-slate-900">{L("Khoá bí mật Cron")}</div>
        <div>
          <label className="lbl">{L("Khoá Cron (dùng trong URL cron bên dưới)")}</label>
          <ToolKeyField initial={s.cron_secret} name="cron_secret" />
        </div>
      </section>
      <section className="card p-6 space-y-3.5">
        <div className="font-bold text-slate-900">{L("Danh sách đường dẫn Cron & Webhook")}</div>
        {cronRow("Đồng bộ trạng thái đơn hàng & catalog", "mỗi 5–10 phút", cronUrl, "Trên VPS: crontab */5 * * * * curl -s \"URL trên\". Trên Vercel: vercel.json mục crons với header x-cron-secret.")}
      </section>
    </>
  );

  /* ---------------- AI tư vấn ---------------- */
  const ai = (
    <section className="card p-6 space-y-4">
      <div className="font-bold text-slate-900">{L("AI tư vấn (LiveChat)")}</div>
      <div className={infoBox}>{L("Kết nối AI dùng cho LiveChat tư vấn phía khách: gợi ý sản phẩm Premium trong catalog của shop theo nhu cầu khách mô tả, kèm thông tin FAQ và nạp tiền có sẵn trên trang.")}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div><label className="lbl">{L("Bật AI tư vấn")}</label>
          <select className="inp" name="ai_enabled" defaultValue={s.ai_enabled === "1" ? "1" : "0"}><option value="0">{L("Tắt")}</option><option value="1">{L("Bật")}</option></select></div>
        <div><label className="lbl">{L("Nhà cung cấp")}</label>
          <select className="inp" name="ai_provider" defaultValue={s.ai_provider || "openai"}><option value="openai">{L("OpenAI / endpoint tương thích")}</option><option value="gemini">Google Gemini</option><option value="meta">Meta — Muse (Model API)</option></select></div>
        <div><label className="lbl">{L("API URL (Base URL tuỳ chỉnh — để trống = mặc định)")}</label><input className="inp" name="ai_base_url" defaultValue={s.ai_base_url} placeholder="https://api.openai.com/v1" /></div>
        <div><label className="lbl">{L("Model AI")}</label><input className="inp" name="ai_model" defaultValue={s.ai_model} placeholder="VD: gpt-4o-mini / gemini-2.0-flash" /></div>
        <div className="sm:col-span-2"><label className="lbl">API Key</label><input className="inp" name="ai_api_key" defaultValue={s.ai_api_key} placeholder={L("Dán API key của bạn")} autoComplete="off" /><p className="mt-1 text-xs text-rose-500">{L("Không chia sẻ API key này với bất kỳ ai.")}</p></div>
        <div><label className="lbl">Meta API Key (Muse)</label><input className="inp" name="ai_meta_api_key" defaultValue={s.ai_meta_api_key} placeholder="LLM_..." autoComplete="off" /></div>
        <div><label className="lbl">{L("Model Meta")}</label><input className="inp" name="ai_meta_model" defaultValue={s.ai_meta_model} placeholder="muse-wonder-1.0" /></div>
      </div>
      <a href="/api/admin/ai-test" className="btn-ghost btn-sm inline-block">{L("Kiểm tra kết nối AI")}</a>
    </section>
  );

  /* ---------------- Script / HTML ---------------- */
  const script = (
    <>
      <section className="card p-6 space-y-4">
        <div className="font-bold text-slate-900">{L("Script/HTML Header trang khách")}</div>
        <div className={infoBox}>{L("Chèn đoạn mã HTML/Javascript vào thẻ <head> của trang khách. Đoạn mã sẽ được chèn vào trên mọi trang khách hoặc trang đăng nhập.")}</div>
        <textarea className="inp font-mono !bg-slate-950 !text-slate-100" name="custom_head_html" rows={6} defaultValue={s.custom_head_html} placeholder="<!-- VD: Google Analytics --><script async src='https://www.googletagmanager.com/gtag/js?id=G-XXXXX'></script>" />
      </section>
      <section className="card p-6 space-y-4">
        <div className="font-bold text-slate-900">{L("Script/HTML Footer trang khách")}</div>
        <div className={infoBox}>{L("Chèn đoạn mã HTML/Javascript trước thẻ </body> của trang khách. Đoạn mã sẽ được chèn vào trên mọi trang khách hoặc trang đăng nhập.")}</div>
        <textarea className="inp font-mono !bg-slate-950 !text-slate-100" name="custom_body_html" rows={6} defaultValue={s.custom_body_html} placeholder="<!-- VD: Tawk.to Live Chat --><script type='text/javascript'>...</script>" />
      </section>
      <p className="text-xs text-amber-600">{L("Chỉ dán mã từ nguồn tin cậy — mã ở đây chạy trên mọi trang của website.")}</p>
    </>
  );

  return (
    <div>
      <PageHead title={L("Cài đặt Website")}>
        <button type="submit" form="settings-form" className="btn-primary shrink-0">{L("Lưu cài đặt")}</button>
      </PageHead>
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
      <form id="settings-form" action={adminSaveSettings}>
        <SettingsTabs key={["chung", "seo", "email", "pass", "cron"].includes(searchParams.tab || "") ? (searchParams.tab as string) : "chung"} initial={searchParams.tab} tabs={[
          { id: "chung", label: L("Chung"), icon: I.gear, content: chung },
          { id: "seo", label: "SEO", icon: I.globe, content: seo },
          { id: "email", label: "Email", icon: I.mail, content: email },

          { id: "pass", label: "Pass", icon: I.star, content: pass },
          { id: "cron", label: "Cron Job", icon: I.clock, content: cron },
          { id: "ai", label: L("AI tư vấn"), icon: I.cpu, content: ai },
          { id: "script", label: "Script/HTML", icon: I.file, content: script },
        ]} />
      </form>
    </div>
  );
}

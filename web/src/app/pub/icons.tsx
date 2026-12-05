/** Icon SVG inline (không emoji) + bìa sản phẩm vẽ bằng SVG theo
 *  nhóm — port từ mockup v10 đã duyệt. Catalog bot không có ảnh bìa
 *  nên bìa được vẽ theo nhóm: CapCut đen + nhấn đỏ, Premium
 *  cam→hồng, Decor hồng→cam pastel, Boost xanh dương→cyan + sét
 *  vàng. Không dùng tím làm màu chủ đạo. */
import type { PubCoverKind } from "./types";
import { PUB_DICT, type Lang } from "./i18n";

const S = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.9,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export function IShield({ size = 20 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z" /><path d="M9 12l2 2 4-4.5" /></svg>);
}
export function ICheck({ size = 16 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 12.5l5 5 10-11" /></svg>);
}
export function ICheckSm({ size = 13 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 12.5l5 5 10-11" /></svg>);
}
/** Glyph QR minh hoạ cho chặng THANH TOÁN trong thẻ hero (Tín
 *  chốt hoạt ảnh 3 chặng 2026-12-01 22:15): 3 ô định vị + các
 *  module rải tay theo lưới 21 — CHỈ là hình minh hoạ giao diện,
 *  không mã hoá dữ liệu thật nào. */
export function QrGlyph() {
  const mods: Array<[number, number]> = [
    [9, 1], [11, 1], [13, 2], [16, 1], [18, 2], [10, 3], [14, 3], [19, 4],
    [9, 5], [12, 5], [15, 5], [17, 6], [10, 6], [2, 9], [4, 10], [6, 9],
    [9, 9], [11, 10], [13, 9], [16, 10], [18, 9], [19, 11], [15, 12],
    [10, 12], [12, 13], [17, 13], [19, 14], [9, 15], [13, 15], [16, 16],
    [11, 17], [18, 17], [14, 18], [10, 19], [17, 19], [19, 18],
    [2, 16], [4, 18], [5, 15], [6, 19], [3, 12],
  ];
  const finder = (x: number, y: number) => (
    <g key={`${x}-${y}`}>
      <rect x={x} y={y} width={7} height={7} rx={1.6} fill="#0F172A" />
      <rect x={x + 1.4} y={y + 1.4} width={4.2} height={4.2} rx={1} fill="#fff" />
      <rect x={x + 2.3} y={y + 2.3} width={2.4} height={2.4} rx={0.7} fill="#0F172A" />
    </g>
  );
  return (
    <svg viewBox="0 0 21 21" width="100%" height="100%" aria-hidden="true" style={{ display: "block" }}>
      <rect x={0} y={0} width={21} height={21} fill="#fff" />
      {finder(1, 1)}{finder(13, 1)}{finder(1, 13)}
      {mods.map(([x, y]) => (<rect key={`${x}-${y}`} x={x} y={y} width={1.7} height={1.7} rx={0.4} fill="#0F172A" />))}
    </svg>
  );
}
export function ILock({ size = 20 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 1 1 8 0v3" /></svg>);
}
export function IHeadset({ size = 20 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M4 13a8 8 0 0 1 16 0" /><rect x="3" y="13" width="4" height="6" rx="2" /><rect x="17" y="13" width="4" height="6" rx="2" /><path d="M20 19a3 3 0 0 1-3 3h-3" /></svg>);
}
export function IBolt({ size = 20 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M13 2.5L4.8 13.5h5.7l-1.3 8L17.9 10h-5.7z" /></svg>);
}
/** Icon chip lọc danh mục khu Dịch vụ (Tín lệnh 2026-12-02: thay
 *  chấm màu thành icon) — cùng họ Lucide, cùng props nét S: lưới
 *  (Tất cả), vương miện (Premium), tia sáng (Trang trí Discord);
 *  Boost dùng lại IBolt tia sét ở trên. */
export function IGrid({ size = 17 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><rect width="7" height="7" x="3" y="3" rx="1" /><rect width="7" height="7" x="14" y="3" rx="1" /><rect width="7" height="7" x="14" y="14" rx="1" /><rect width="7" height="7" x="3" y="14" rx="1" /></svg>);
}
export function ICrown({ size = 17 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.735H5.81a1 1 0 0 1-.957-.735L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z" /><path d="M5 21h14" /></svg>);
}
export function ISparkles({ size = 17 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" /><path d="M20 3v4" /><path d="M22 5h-4" /><path d="M4 17v2" /><path d="M5 18H3" /></svg>);
}
export function IStar({ size = 16 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor"><path d="M12 3.5l2.7 5.9 6.4.6-4.8 4.3 1.4 6.3L12 17.4l-5.7 3.2 1.4-6.3L2.9 10l6.4-.6z" /></svg>);
}
export function IDiscord({ size = 19 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.37a19.79 19.79 0 00-4.885-1.515.074.074 0 00-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.617-1.25.077.077 0 00-.079-.037A19.736 19.736 0 003.677 4.37a.07.07 0 00-.032.027C.533 9.046-.32 13.58.099 18.058a.082.082 0 00.031.056 19.9 19.9 0 005.993 3.03.078.078 0 00.084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 00-.041-.106 13.107 13.107 0 01-1.872-.892.077.077 0 01-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 01.077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 01.078.01c.12.098.246.198.373.292a.077.077 0 01-.006.127 12.3 12.3 0 01-1.873.892.077.077 0 00-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 00.084.028 19.84 19.84 0 006.002-3.03.077.077 0 00.032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 00-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" /></svg>);
}
export function IBurger({ size = 20 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h10" /></svg>);
}
export function IClose({ size = 20 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>);
}
export function IChev({ size = 16 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg>);
}
export function IArrow({ size = 17 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M4 12h15M13 6l6 6-6 6" /></svg>);
}
export function IBox({ size = 19 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M4 7.5L12 3l8 4.5v9L12 21l-8-4.5z" /><path d="M4 7.5L12 12l8-4.5M12 12v9" /></svg>);
}
export function ICart({ size = 19 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><circle cx="9" cy="20" r="1.6" /><circle cx="17" cy="20" r="1.6" /><path d="M3 4h2l2.6 11h10.8l2.1-8H7" /></svg>);
}
export function IHelp({ size = 19 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.3A2.6 2.6 0 1 1 12 12.4V14" /><circle cx="12" cy="17.2" r=".4" fill="currentColor" /></svg>);
}
export function IGlobe({ size = 23 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.5 3.8 5.6 3.8 9S14.5 18.5 12 21c-2.5-2.5-3.8-5.6-3.8-9S9.5 5.5 12 3z" /></svg>);
}
export function IPlus({ size = 14 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>);
}
export function IInfo({ size = 18 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5v.01" /></svg>);
}
export function IFacebook({ size = 17 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor"><path d="M14 8.5V7a1.5 1.5 0 0 1 1.5-1.5H17V2.5h-2.8C11.2 2.5 10 4.4 10 7v1.5H7.5V12H10v9.5h4V12h2.6l.4-3.5z" /></svg>);
}
export function IYoutube({ size = 17 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor"><path d="M22 8.2a2.8 2.8 0 0 0-2-2C18.3 5.8 12 5.8 12 5.8s-6.3 0-8 .4a2.8 2.8 0 0 0-2 2A29 29 0 0 0 1.6 12 29 29 0 0 0 2 15.8a2.8 2.8 0 0 0 2 2c1.7.4 8 .4 8 .4s6.3 0 8-.4a2.8 2.8 0 0 0 2-2 29 29 0 0 0 .4-3.8 29 29 0 0 0-.4-3.8zM9.8 15.1V8.9l5.9 3.1z" /></svg>);
}
export function IMail({ size = 17 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M4 7.5l8 6 8-6" /></svg>);
}
export function IPlay({ size = 24 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="#fff"><path d="M8.5 5.8v12.4c0 .9 1 1.5 1.8 1L19 13a1.15 1.15 0 0 0 0-2L10.3 4.8c-.8-.5-1.8.1-1.8 1z" /></svg>);
}

/* Icon cho HEADER A + DRAWER A (redesign 2026-12-03, mẫu A đã
 * duyệt): tìm kiếm, trang chủ, và bộ icon RIÊNG cho từng mục tài
 * khoản trong drawer (trước đây mọi mục dùng chung IBox). Cùng
 * họ nét S như các icon sẵn có. */
export function ISearch({ size = 18 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>);
}
export function IHome({ size = 18 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" /><path d="M3 10a2 2 0 0 1 .7-1.5l7-6a2 2 0 0 1 2.6 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>);
}
export function IUser({ size = 18 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>);
}
export function IReceipt({ size = 18 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z" /><path d="M8 7h8M8 11h8M8 15h5" /></svg>);
}
export function ITicket({ size = 18 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z" /><path d="M13 5v2M13 11v2M13 17v2" /></svg>);
}
export function IBriefcase({ size = 18 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" /></svg>);
}
export function ITrophy({ size = 18 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" /><path d="M4 22h16" /><path d="M10 14.7V17c0 .6-.5 1-1 1.2C7.8 18.8 7 20.2 7 22" /><path d="M14 14.7V17c0 .6.5 1 1 1.2 1.2.6 2 2 2 3.8" /><path d="M18 2H6v7a6 6 0 0 0 12 0V2z" /></svg>);
}
export function ITag({ size = 18 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z" /><circle cx="7.5" cy="7.5" r="1.1" fill="currentColor" stroke="none" /></svg>);
}
export function IBook({ size = 18 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M12 7v14" /><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3-3 3 3 0 0 0-3 3z" /></svg>);
}
/** Chuông báo thay đổi giá (card hero chuẩn hoá 2026-12-03
 *  18:08) — filled = đã bật chuông (tô đặc chuông). */
export function IBell({ size = 19, filled = false }: { size?: number; filled?: boolean }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>);
}
/** Tim yêu thích (card hero 2026-12-03 18:08) — filled = đã
 *  yêu thích (tô đặc tim). */
export function IHeart({ size = 19, filled = false }: { size?: number; filled?: boolean }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" /></svg>);
}
/** Cuộn giấy/tài liệu cho ô icon của CARD MÔ TẢ thu/mở (mẫu
 *  Tín gửi 2026-12-03 18:05 — icon tài liệu trong ô gradient). */
export function IScrollDoc({ size = 20 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M9 13h6" /><path d="M9 17h6" /></svg>);
}
export function ILogout({ size = 17 }: { size?: number }) {
  return (<svg width={size} height={size} viewBox="0 0 24 24" {...S}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5" /><path d="M21 12H9" /></svg>);
}

/** Bìa SVG theo nhóm — gradient id phải duy nhất theo từng thẻ
 *  (nhiều thẻ cùng trang) nên nhận uid từ component cha.
 *  Riêng bìa Boost nhận thêm boosts/months của TỪNG gói để hiện
 *  đúng số boost + cấp độ của gói đó (Tín bắt lỗi 2026-12-02:
 *  bìa cứng "×30 · LEVEL 3" cho mọi gói làm gói 2 boost cũng
 *  hiện Lv3). Cấp độ server Discord theo mốc: 2 boost = Lv1 ·
 *  7 boost = Lv2 · 14 boost = Lv3 (đã qua mốc thì lấy cấp đó). */
export function PubCover({ kind, title, uid, boosts, months, lang = "vi" }: { kind: PubCoverKind; title: string; uid: string; boosts?: number | null; months?: number | null; lang?: Lang }) {
  const g = (n: string) => `${n}-${uid}`;
  if (kind === "capcut") {
    return (
      <svg className="scene" viewBox="0 0 400 215" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs><linearGradient id={g("cv")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1D1D21" /><stop offset="1" stopColor="#0A0A0B" /></linearGradient></defs>
        <rect width="400" height="215" fill={`url(#${g("cv")})`} />
        <g fill="#FFFFFF" opacity=".16">
          {[14, 52, 90, 128, 166, 204, 242, 280, 318, 356].map((x) => (<rect key={`t${x}`} x={x} y="10" width="16" height="10" rx="3" />))}
          {[14, 52, 90, 128, 166, 204, 242, 280, 318, 356].map((x) => (<rect key={`b${x}`} x={x} y="195" width="16" height="10" rx="3" />))}
        </g>
        <rect x="36" y="52" width="104" height="104" rx="26" fill="#FFFFFF" />
        <path d="M76 74v60c0 5 5.6 8 10 5.4L132 113c4.3-2.5 4.3-8.5 0-11L86 68.4C81.6 66 76 69 76 74z" fill="#0B0B0C" />
        <text x="168" y="98" fontSize="31" fontWeight="900" fill="#FFFFFF" letterSpacing="-1">{title.slice(0, 14)}</text>
        <text x="169" y="126" fontSize="14.5" fontWeight="600" fill="#9C9CA3">{PUB_DICT[lang].coverProSub}</text>
        <rect x="168" y="140" width="64" height="24" rx="12" fill="none" stroke="#FF4040" strokeWidth="1.6" />
        <text x="200" y="156.5" fontSize="12" fontWeight="800" fill="#FF4040" textAnchor="middle" letterSpacing="2">PRO</text>
        <g><rect x="36" y="176" width="150" height="7" rx="3.5" fill="#FFFFFF" opacity=".85" /><rect x="192" y="176" width="86" height="7" rx="3.5" fill="#FFFFFF" opacity=".35" /><rect x="284" y="176" width="80" height="7" rx="3.5" fill="#FFFFFF" opacity=".55" /><rect x="238" y="168" width="2.6" height="22" fill="#FF4040" /></g>
      </svg>
    );
  }
  if (kind === "boost") {
    const lv = boosts == null ? null : boosts >= 14 ? 3 : boosts >= 7 ? 2 : 1;
    const barOp = [0.32, 0.58, 1].map((o, i) => (lv == null || i < lv ? o : 0.12));
    return (
      <svg className="scene" viewBox="0 0 400 215" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs><linearGradient id={g("cv")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1D6FF2" /><stop offset="1" stopColor="#00B7EB" /></linearGradient></defs>
        <rect width="400" height="215" fill={`url(#${g("cv")})`} />
        <circle cx="352" cy="26" r="120" fill="#FFFFFF" opacity=".045" />
        <circle cx="352" cy="26" r="74" fill="#FFFFFF" opacity=".05" />
        <path d="M64 34L40 84h21l-9 44 34-56H63l13-38z" fill="#FFD23C" transform="translate(6,4) scale(1.12)" />
        <text x="118" y="86" fontSize="17" fontWeight="800" fill="#FFFFFF" letterSpacing="3.5">SERVER BOOST</text>
        {months != null && (<text x="118" y="112" fontSize="13" fontWeight="600" fill="#D6F3FF">{months} tháng</text>)}
        {boosts != null && (<text x="382" y="158" fontSize="80" fontWeight="900" fill="#FFFFFF" textAnchor="end" letterSpacing="-3">×{boosts}</text>)}
        <g><rect x="38" y="168" width="17" height="16" rx="4" fill="#FFFFFF" opacity={barOp[0]} /><rect x="61" y="156" width="17" height="28" rx="4" fill="#FFFFFF" opacity={barOp[1]} /><rect x="84" y="142" width="17" height="42" rx="4" fill="#FFFFFF" opacity={barOp[2]} /></g>
        {lv != null && (<text x="112" y="180" fontSize="12.5" fontWeight="800" fill="#FFFFFF" letterSpacing="2.6">LEVEL {lv}</text>)}
      </svg>
    );
  }
  if (kind === "decor") {
    return (
      <svg className="scene" viewBox="0 0 400 215" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs><linearGradient id={g("cv")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FFC7DE" /><stop offset="1" stopColor="#FFD9A8" /></linearGradient></defs>
        <rect width="400" height="215" fill={`url(#${g("cv")})`} />
        <g stroke="#FFFFFF" strokeWidth="5" fill="none" strokeLinecap="round"><path d="M118 62v-14a8 8 0 0 1 8-8h14" /><path d="M260 40h14a8 8 0 0 1 8 8v14" /><path d="M282 153v14a8 8 0 0 1-8 8h-14" /><path d="M140 175h-14a8 8 0 0 1-8-8v-14" /></g>
        <circle cx="200" cy="107" r="47" fill="#FFFFFF" />
        <circle cx="200" cy="107" r="47" fill="none" stroke="#F04E8C" strokeWidth="4" />
        <circle cx="200" cy="107" r="54" fill="none" stroke="#0B0B0C" strokeWidth="1.6" strokeDasharray="3 7" opacity=".35" />
        <circle cx="200" cy="98" r="15" fill="#0B0B0C" />
        <path d="M174 138c4.5-13 14-19 26-19s21.5 6 26 19" fill="#0B0B0C" />
        <path d="M296 96l2.2 5.4 5.4 2.2-5.4 2.2-2.2 5.4-2.2-5.4-5.4-2.2 5.4-2.2z" fill="#FF8A00" />
        <rect x="150" y="182" width="100" height="17" rx="8.5" fill="#F0563F" />
        <text x="200" y="194.5" fontSize="10" fontWeight="800" fill="#FFFFFF" textAnchor="middle" letterSpacing="2.4">NAMEPLATE</text>
      </svg>
    );
  }
  // premium + generic: cam → hồng, vương miện trắng (như mockup)
  return (
    <svg className="scene" viewBox="0 0 400 215" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id={g("cv")} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FF9E45" /><stop offset="1" stopColor="#FF5E7E" /></linearGradient></defs>
      <rect width="400" height="215" fill={`url(#${g("cv")})`} />
      <circle cx="200" cy="104" r="58" fill="#FFFFFF" opacity=".65" />
      <circle cx="200" cy="104" r="46" fill="#FFFFFF" />
      <path d="M172 116l-4.5-26L184 102l16-19 16 19 16.5-12L228 116z" fill="#FF7A3D" />
      <rect x="172" y="122" width="56" height="6" rx="3" fill="#FFFFFF" opacity=".55" />
      <text x="200" y="196" fontSize="12.5" fontWeight="800" fill="#FFFFFF" textAnchor="middle" letterSpacing="3">{title.toUpperCase().slice(0, 34)}</text>
    </svg>
  );
}

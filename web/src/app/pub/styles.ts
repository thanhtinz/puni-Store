/** CSS trang chủ v10 — port từ mockup-home-v10.html đã duyệt,
 *  MỌI selector được scope dưới .pub10 để không đụng globals.css
 *  của root layout. Biến màu đúng hệ thiết kế: nền trắng, xanh
 *  ngọc gradient #0CA691→#0B8BD4 (Tín đổi từ coral 2026-12-01
 *  20:32), sao vàng #F5A301, ink #0B0B0C. Tên biến --coral* giữ
 *  nguyên cho khỏi sửa mọi selector — giá trị đã là xanh ngọc. */
/** CSS cua SHEET CHON NGON NGU + TIEN TE (khoi .loc* cua LocaleSheet
 *  o pub/chrome.tsx) - tach rieng de MENU USER khu /user
 *  (web-user-chrome) dung CHUNG dung mot ban voi trang cong khai:
 *  chrome /user boc hang chon + sheet trong <div className="pub10">
 *  va nap <style>{LOCALE_CSS}</style>. Dong bien dau la tap bien toi
 *  thieu khoi .loc* can khi dung ngoai PUB_CSS (dung gia tri goc). */
import { STORE_DESIGN } from "./store-design";

export const LOCALE_CSS = `
.pub10{--bg2:#F5F8FA;--bg3:#EFF3F7;--ink:#131A22;--ink2:#3D4754;--mut:#5B6B7A;--faint:#93A5B5;--line:#E7EDF2;--coral:#078A77;--sh-sm:0 1px 2px rgba(19,26,34,.04),0 6px 20px -6px rgba(19,26,34,.07);--sh-lg:0 4px 8px rgba(19,26,34,.04),0 32px 72px -20px rgba(19,26,34,.25)}
.pub10 .locpill{display:none;align-items:center;gap:7px;height:36px;padding:0 14px;border-radius:999px;background:#fff;box-shadow:inset 0 0 0 1px var(--line);font-size:13px;font-weight:700;color:var(--ink2);transition:.18s;flex:none}
.pub10 .locpill:hover{color:var(--ink);box-shadow:inset 0 0 0 1px var(--line),var(--sh-sm)}
.pub10 .locpill svg{color:var(--coral)}
@media(min-width:861px){.pub10 .locpill{display:inline-flex}}
.pub10 .locrow{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:10px 12px;border-radius:14px;font-size:15px;font-weight:600;color:var(--ink2);transition:.15s;text-align:left}
.pub10 .locrow:hover{background:var(--bg2);color:var(--ink)}
.pub10 .locrow-ic{color:var(--coral);display:grid;place-items:center;flex:none}
.pub10 .locrow-lang{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pub10 .locrow-div{width:1px;height:18px;background:var(--line);flex:none}
.pub10 .locrow-cur{font-weight:800;color:var(--ink)}
.pub10 .locrow .chev{margin-left:auto;color:var(--faint);flex:none}
.pub10 .locscrim{position:fixed;inset:0;background:rgba(12,12,14,.42);z-index:120;animation:locfade .18s ease}
.pub10 .locsheet{position:fixed;left:0;right:0;bottom:0;z-index:121;background:#fff;border-radius:22px 22px 0 0;box-shadow:var(--sh-lg);padding:10px 14px calc(14px + env(safe-area-inset-bottom));max-height:78dvh;display:flex;flex-direction:column;animation:locup .26s cubic-bezier(.32,.72,.24,1)}
@keyframes locfade{from{opacity:0}}
@keyframes locup{from{transform:translateY(26px);opacity:.4}}
@media(min-width:768px){.pub10 .locsheet{left:auto;right:24px;bottom:24px;width:380px;border-radius:22px;padding-top:14px}}
.pub10 .locgrab{width:38px;height:4px;border-radius:99px;background:var(--line);margin:2px auto 8px}
@media(min-width:768px){.pub10 .locgrab{display:none}}
.pub10 .loctabs{display:flex;gap:6px;background:var(--bg3);border-radius:999px;padding:4px;position:relative}
.pub10 .loctabs>button{flex:1;padding:9px 0;border-radius:999px;font-size:13.5px;font-weight:700;color:var(--mut);transition:.15s}
.pub10 .loctabs>button.on{background:#fff;color:var(--coral);box-shadow:var(--sh-sm)}
.pub10 .loctabs .locx{position:absolute;right:-2px;top:-38px;flex:none;width:34px;height:34px;padding:0;display:grid;place-items:center;background:#fff;color:var(--ink2);box-shadow:var(--sh-sm)}
@media(min-width:768px){.pub10 .loctabs .locx{top:-44px}}
.pub10 .locsearch{margin-top:12px}
.pub10 .locsearch input{width:100%;height:42px;border-radius:12px;background:var(--bg2);box-shadow:inset 0 0 0 1px var(--line);padding:0 13px;font-size:14px;color:var(--ink);outline:none}
.pub10 .locsearch input:focus{box-shadow:inset 0 0 0 1.5px var(--coral)}
.pub10 .loclist{margin-top:8px;overflow-y:auto;min-height:0}
.pub10 .locitem{display:flex;align-items:center;gap:11px;width:100%;padding:11px 10px;border-radius:12px;font-size:14.5px;font-weight:600;color:var(--ink2);text-align:left;transition:.13s}
.pub10 .locitem:hover{background:var(--bg2);color:var(--ink)}
.pub10 .locitem.on{color:var(--coral)}
.pub10 .locsym{width:26px;flex:none;text-align:center;font-weight:800;color:var(--mut)}
.pub10 .locitem.on .locsym{color:var(--coral)}
.pub10 .locname{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pub10 .loccheck{color:var(--coral);flex:none;display:grid;place-items:center}
.pub10 .locempty{padding:14px 10px;color:var(--mut);font-size:13.5px}
`;

export const PUB_CSS = `
.pub10{--bg:#FFFFFF;--bg2:#F5F8FA;--bg3:#EFF3F7;--ink:#131A22;--ink2:#3D4754;--mut:#5B6B7A;--faint:#93A5B5;--line:#E7EDF2;--line2:#EEF2F6;--gold:#D9930D;--gold-soft:#FBF3DF;--green:#178A4C;--green-soft:#EAF6EF;--coral1:#0CA691;--coral2:#0B8BD4;--coral:#078A77;--coral-soft:#E6F7F4;--blue:#1D6FF2;--blue-soft:#E8F1FE;--orange-soft:#FFF1E0;--pink:#F04E8C;--pink-soft:#FDE9F2;--disc:#5865F2;--r-lg:24px;--r-md:18px;--sh-sm:0 1px 2px rgba(16,16,20,.04),0 6px 20px -6px rgba(16,16,20,.07);--sh-md:0 2px 4px rgba(16,16,20,.04),0 20px 44px -16px rgba(16,16,20,.16);--sh-lg:0 4px 8px rgba(16,16,20,.04),0 32px 72px -20px rgba(16,16,20,.25);font-family:var(--font-bvp),"Be Vietnam Pro",system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--ink);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;overflow-x:hidden}
/* Reset UA qua :where() BỌC CẢ TỔ TIÊN: :where(.pub10) :where(*)
   có đặc hiệu (0,0,0) — vẫn thắng style UA của trình duyệt (khác
   origin) nhưng THUA MỌI class, gồm utility Tailwind (p-5, px-3.5,
   mt-4...) và class component .pub10. Bản trước dùng
   .pub10 *{margin:0;padding:0} rồi .pub10 :where(*) — cả hai đều
   (0,1,0) NGANG utility, thắng nhờ thứ tự nguồn (style .pub10 nằm
   trong body, sau <link> globals ở head) nên NUỐT MẤT padding/
   margin utility trong toàn vùng .pub10: panel mua mất đệm p-5,
   nhãn dính/cắt ở viền panel, banner cảnh báo tràn mép panel.
   Rà CSS 2026-12-03: bản :where(*) chưa đủ — phải hạ cả .pub10. */
:where(.pub10) :where(*){margin:0;padding:0}
.pub10 *{box-sizing:border-box}
.pub10 ::selection{background:var(--coral2);color:#fff}
.pub10 img,.pub10 svg{display:block}
.pub10 a{color:inherit;text-decoration:none}
/* CTA dạng <a> mang class text-white phải TRẮNG thật: rule
 * .pub10 a ở trên (0,1,1) đè .text-white (0,1,0) làm chữ CTA
 * trên nền xanh thành màu mực tối — Tín bắt lỗi 2026-12-04
 * 19:33 "màu xanh rồi còn đen, có thấy gì đâu". */
.pub10 a.text-white{color:#fff}
.pub10 button{font-family:inherit;cursor:pointer;border:none;background:none;color:inherit}
.pub10 .wrap{max-width:1200px;margin:0 auto;padding:0 24px}
.pub10 .num{font-variant-numeric:tabular-nums lining-nums}
@keyframes pubMq{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.pub10 header{position:sticky;top:0;z-index:50;background:rgba(255,255,255,.97);backdrop-filter:saturate(1.4) blur(14px);-webkit-backdrop-filter:saturate(1.4) blur(14px);border-bottom:1px solid var(--line)}
.pub10 .hbar{display:flex;align-items:center;gap:10px;min-height:54px;padding:7px 0}
.pub10 .logo{display:flex;align-items:center;gap:11px;flex:none}
.pub10 .logo .logocol{display:flex;flex-direction:column;align-items:flex-start;gap:1px;line-height:1}
.pub10 .logo .logoimg{height:26px;width:auto;display:block}
.pub10 .logo .logosub{display:none;font-size:10.5px;color:var(--mut);font-weight:500;letter-spacing:.04em}
@media(max-width:640px){ .pub10 .logo .logoimg{height:24px} }
.pub10 nav.main{display:flex;gap:6px;margin:0 auto}
.pub10 nav.main a{font-size:13.5px;font-weight:600;color:var(--ink2);padding:8px 12px;border-radius:999px;transition:.18s}
.pub10 nav.main a:hover{color:var(--ink);background:var(--bg3)}
.pub10 nav.main a.on{color:var(--coral);box-shadow:inset 0 0 0 1px #A9D8EF}
.pub10 .hacts{display:flex;align-items:center;gap:10px;margin-left:auto}
.pub10 .btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;font-weight:700;border-radius:12px;transition:.18s;white-space:nowrap}
.pub10 .btn:active{transform:scale(.98)}
.pub10 .btn-dark{background:linear-gradient(135deg,var(--coral1),var(--coral2));color:#fff;box-shadow:0 10px 24px -10px rgba(11,139,212,.55)}
.pub10 .btn-dark:hover{background:linear-gradient(135deg,#0DB9A2,#0D97D9);box-shadow:0 14px 30px -10px rgba(11,139,212,.55)}
.pub10 .btn-disc{background:var(--disc);color:#fff;box-shadow:0 10px 24px -10px rgba(88,101,242,.55)}
.pub10 .btn-disc:hover{background:#4752C4;box-shadow:0 14px 30px -10px rgba(88,101,242,.55)}
.pub10 .btn-wline{background:transparent;color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.35)}
.pub10 .btn-wline:hover{box-shadow:inset 0 0 0 1px rgba(255,255,255,.7)}
.pub10 .btn-lg{padding:15px 26px;font-size:15.5px}
.pub10 .dbtn{width:100%;padding:11px 18px;font-size:15px;min-height:46px}
.pub10 .btn-md{padding:11px 20px;font-size:14px}
/* Cỡ nút GỌN cho card lưới Dịch vụ (Tín lệnh 2026-12-02 20:43 —
   nút cũ bị chê "bự"): cao đúng 36px (border-box), chữ 13.5px,
   padding ngang gọn; vẫn nền gradient .btn-dark như cũ. */
.pub10 .btn-sm{height:36px;padding:0 16px;font-size:13.5px}
.pub10 .iconbtn{width:36px;height:36px;border-radius:10px;display:grid;place-items:center;background:#fff;box-shadow:inset 0 0 0 1px var(--line);transition:.18s;position:relative;flex:none;color:var(--ink)}
.pub10 .iconbtn:hover{box-shadow:inset 0 0 0 1px #D3DEE8;background:var(--bg2)}
/* ===== Redesign A (Tín duyệt mockup 2026-12-03): hàng tìm
   kiếm header, avatar tròn, đầu drawer + mục drawer có hộp
   icon/mô tả, nút đăng xuất đỏ nhạt. (Dải .promobar teal ĐÃ
   GỠ hẳn khỏi header theo Phương án A — Tín chốt
   2026-12-04 15:50.) ===== */
.pub10 .hsearch{display:flex;align-items:center;gap:8px;background:var(--bg2);border:1px solid #E1E9F0;border-radius:11px;height:38px;padding:0 5px 0 12px;margin:1px 0 9px}
.pub10 .hsearch .hs-ic{color:#8CA0B3;display:inline-flex;flex:none}
.pub10 .hsearch input{flex:1;min-width:0;background:none;border:none;outline:none;font:inherit;font-size:13.5px;color:var(--ink)}
.pub10 .hsearch input::placeholder{color:var(--faint)}
.pub10 .hsearch .hs-go{flex:none;background:none;border:none;font:inherit;font-size:13px;font-weight:800;color:var(--coral2);padding:6px 9px;cursor:pointer}
.pub10 .avatarbtn{width:36px;height:36px;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:linear-gradient(135deg,var(--coral1),var(--coral2));color:#fff;font-size:14px;font-weight:800;flex:none}
.pub10 .avatarbtn img{width:100%;height:100%;object-fit:cover;display:block}
.pub10 .drawer .dwho{display:flex;align-items:center;gap:11px;min-width:0}
.pub10 .drawer .dwho b{font-size:14.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pub10 .drawer .davatar{width:44px;height:44px;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:linear-gradient(135deg,var(--coral1),var(--coral2));color:#fff;font-size:17px;font-weight:800;flex:none}
.pub10 .drawer .davatar img{width:100%;height:100%;object-fit:cover;display:block}
.pub10 .drawer .dclose{width:32px;height:32px;border-radius:9px}
.pub10 .ditem .dic{width:34px;height:34px;border-radius:10px;background:var(--bg2);display:grid;place-items:center;color:var(--ink);flex:none}
.pub10 .ditem .dtxt{flex:1;min-width:0}
.pub10 .ditem .dtxt b{display:block;font-size:13.5px;font-weight:700;color:var(--ink);line-height:1.3}
.pub10 .ditem .dtxt small{display:block;font-size:11px;font-weight:500;color:var(--mut);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pub10 .ditem .dchev{color:#B7C5D2;display:inline-flex;flex:none}
.pub10 .drawer .locrow{border:1px solid var(--line);border-radius:11px;min-height:46px}
.pub10 .logoutbtn{display:flex;align-items:center;justify-content:center;gap:8px;height:40px;border-radius:11px;border:1px solid #F3D3D3;background:#FFF7F7;color:#C0392B;font-size:13px;font-weight:700;width:100%}
.pub10 .scrim{position:fixed;inset:0;background:rgba(12,12,14,.44);backdrop-filter:blur(3px);opacity:0;pointer-events:none;transition:.25s;z-index:80}
.pub10 .scrim.open{opacity:1;pointer-events:auto}
.pub10 .drawer{position:fixed;top:0;left:0;height:100dvh;width:min(340px,86vw);background:#fff;z-index:90;transform:translateX(-102%);transition:transform .32s cubic-bezier(.32,.72,.24,1);display:flex;flex-direction:column;box-shadow:var(--sh-lg)}
.pub10 .drawer.open{transform:none}
.pub10 .drawer .dhead{display:flex;align-items:center;justify-content:space-between;padding:13px 16px;border-bottom:1px solid var(--line)}
.pub10 .drawer .dbody{padding:6px 12px 18px;overflow-y:auto;flex:1}
.pub10 .ditem{display:flex;align-items:center;gap:11px;padding:9px 8px;border-radius:11px;transition:.15s;width:100%;text-align:left}
.pub10 .ditem:hover{background:var(--bg2)}
.pub10 .ditem.dsub{padding-left:53px}
.pub10 .ditem.dcat{padding-left:8px}
.pub10 .ditem .dic img{width:21px;height:21px;object-fit:contain;border-radius:6px;display:block}
.pub10 .ditem.dsub .dtxt b{font-size:13px}
.pub10 .dsep{height:1px;background:var(--line2);margin:10px 6px}
.pub10 .dlabel{font-size:10.5px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--faint);padding:14px 8px 5px}
.pub10 .langseg{display:flex;background:var(--bg3);border-radius:999px;padding:4px;margin:2px 6px 0}
.pub10 .langseg button{flex:1;padding:9px 0;border-radius:999px;font-size:13.5px;font-weight:700;color:var(--mut);transition:.15s}
.pub10 .langseg button.on{background:#fff;color:var(--coral);box-shadow:var(--sh-sm)}
${LOCALE_CSS}
.pub10 .dfoot{padding:16px 20px;border-top:1px solid var(--line2);font-size:12.5px;color:var(--mut);line-height:1.55}
.pub10 .hero{position:relative;padding:74px 0 30px;overflow:hidden}
.pub10 .hero::before{content:"";position:absolute;inset:0;background:radial-gradient(560px 340px at 88% -6%,rgba(12,166,145,.14),transparent 65%),radial-gradient(700px 420px at -10% 0%,rgba(29,111,242,.09),transparent 60%);pointer-events:none}
.pub10 .hero::after{content:"";position:absolute;inset:0;background-image:radial-gradient(rgba(11,11,12,.055) 1px,transparent 1.4px);background-size:24px 24px;mask-image:radial-gradient(720px 460px at 70% 0%,#000 0%,transparent 78%);-webkit-mask-image:radial-gradient(720px 460px at 70% 0%,#000 0%,transparent 78%);pointer-events:none}
.pub10 .hero .grid{position:relative;z-index:1;display:grid;grid-template-columns:1.04fr .96fr;gap:44px;align-items:center}
/* Chặn grid blowout: nội dung max-content bên trong thẻ (dải
   logo chạy ngang) KHÔNG được phình cột grid quá khổ — đo thật
   bản đầu: cột phình 452px trong wrap 358px ở mobile. */
.pub10 .hero .grid>*{min-width:0}
.pub10 .pill{display:inline-flex;align-items:center;gap:9px;padding:8px 14px 8px 11px;border:1px solid var(--line);border-radius:999px;background:#fff;font-size:13px;font-weight:600;color:var(--ink2);box-shadow:var(--sh-sm)}
.pub10 .pill .pulse{width:8px;height:8px;border-radius:50%;background:var(--green);box-shadow:0 0 0 0 rgba(23,138,76,.45);animation:pubPl 2s infinite}
@keyframes pubPl{0%{box-shadow:0 0 0 0 rgba(23,138,76,.4)}70%{box-shadow:0 0 0 7px rgba(23,138,76,0)}100%{box-shadow:0 0 0 0 rgba(23,138,76,0)}}
.pub10 .hero h1{font-size:clamp(41px,5.6vw,66px);line-height:1.03;letter-spacing:-.035em;font-weight:900;margin:24px 0 20px}
.pub10 .hero h1 .soft{color:var(--coral2)}
.pub10 .hero .sub{font-size:17px;line-height:1.68;color:var(--ink2);max-width:54ch}
.pub10 .hero .sub b{color:var(--ink)}
.pub10 .cta-row{display:flex;gap:12px;margin-top:30px;flex-wrap:nowrap}
.pub10 .cta-row .btn{min-width:0}
.pub10 .cta-row .btn svg{flex:none}
.pub10 .trustrow{display:flex;align-items:center;margin-top:34px;flex-wrap:nowrap}
.pub10 .trustrow .ti{display:flex;align-items:center;gap:9px;font-size:13.5px;font-weight:600;color:var(--ink2);padding:4px 18px 4px 0;white-space:nowrap}
.pub10 .trustrow .ti + .ti{border-left:1px solid var(--line);padding-left:18px}
.pub10 .trustrow .ti:nth-child(1)>svg{color:var(--green)}
.pub10 .trustrow .ti:nth-child(2)>svg{color:var(--blue)}
.pub10 .trustrow .ti:nth-child(3)>svg{color:var(--pink)}
.pub10 .hero .shot{position:relative;justify-self:end;width:100%;max-width:452px;margin-top:12px;margin-bottom:16px}
.pub10 .hero .shot::before{content:"";position:absolute;inset:3% -7% -7% 5%;background:radial-gradient(closest-side,rgba(12,166,145,.22),transparent 72%),radial-gradient(closest-side at 85% 90%,rgba(0,183,235,.18),transparent 72%);filter:blur(16px);z-index:-1}
.pub10 .ocard{background:#fff;border:1px solid var(--line);border-radius:26px;box-shadow:var(--sh-lg);padding:24px;position:relative}
.pub10 .ocard .ohead{display:flex;align-items:center;justify-content:space-between;gap:10px}
.pub10 .ocard .oid{font-size:13px;font-weight:700;color:var(--mut);letter-spacing:.05em}
.pub10 .status{display:inline-flex;align-items:center;gap:7px;font-size:12.5px;font-weight:700;padding:6px 12px;border-radius:999px}
.pub10 .status .sd{width:7px;height:7px;border-radius:50%}
.pub10 .st-done{background:var(--green-soft);color:var(--green)} .pub10 .st-done .sd{background:var(--green)}
.pub10 .oprod{display:flex;gap:14px;align-items:center;margin:20px 0 4px}
.pub10 .oprod .ptile{width:48px;height:48px;border-radius:14px;background:var(--ink);display:grid;place-items:center;flex:none}
.pub10 .oprod b{font-size:16.5px;font-weight:800;letter-spacing:-.01em;display:block}
.pub10 .oprod small{font-size:13px;color:var(--mut);font-weight:500}
.pub10 .oprod .oprice{margin-left:auto;font-size:17px;font-weight:800;white-space:nowrap}
.pub10 .steps{margin:20px 0 4px}
.pub10 .step{display:flex;gap:14px;position:relative;padding-bottom:20px}
.pub10 .step:last-child{padding-bottom:2px}
.pub10 .step::before{content:"";position:absolute;left:12px;top:26px;bottom:2px;width:2px;background:var(--line);border-radius:2px}
.pub10 .step:last-child::before{display:none}
.pub10 .step .sdot{width:26px;height:26px;border-radius:50%;background:var(--green);color:#fff;display:grid;place-items:center;flex:none;z-index:1}
.pub10 .step b{font-size:14.5px;font-weight:700;display:block}
.pub10 .step small{font-size:12.5px;color:var(--mut);font-weight:500}
.pub10 .opay{display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--line2);margin-top:14px;padding-top:16px}
.pub10 .paytag{display:inline-flex;align-items:center;gap:7px;font-size:12.5px;font-weight:700;padding:7px 12px;border:1px solid var(--line);border-radius:999px;color:var(--ink2)}
.pub10 .paytag .pd{width:7px;height:7px;border-radius:50%;background:var(--coral2)}
/* Dải logo thanh toán CHẠY NGANG trong thẻ đơn (Tín lệnh
   2026-12-01 19:58 — thay hàng tĩnh nhiều dòng): viewport cắt
   gọn trong thẻ + mờ 2 mép, track nhân đôi danh sách chạy vòng
   liền mạch bằng keyframes pubMq dùng chung, hover thì dừng. */
.pub10 .opaymq{overflow:hidden;min-width:0;-webkit-mask-image:linear-gradient(90deg,transparent,#000 44px,#000 calc(100% - 44px),transparent);mask-image:linear-gradient(90deg,transparent,#000 44px,#000 calc(100% - 44px),transparent)}
.pub10 .opaytrack{display:flex;width:max-content;animation:pubMq 26s linear infinite}
.pub10 .opayhalf{display:flex;align-items:center;gap:10px;padding-right:10px}
.pub10 .opaymq:hover .opaytrack{animation-play-state:paused}
.pub10 .opay .linkbtn{align-self:flex-end;padding:2px 8px}
/* Hoạt ảnh KỂ CHUYỆN 4 CHẶNG trong thẻ hero (3 chặng đầu Tín
   chốt 2026-12-01 22:15, chặng 4 thêm theo lệnh 2026-12-02
   16:24): một chu kỳ CSS 16s lặp vòng — chặng 1 ĐẶT HÀNG
   0–25%, chặng 2 THANH TOÁN 25–47%, chặng 3 ĐƠN HÀNG 47–72%,
   chặng 4 ĐÃ GIAO THÀNH CÔNG 72–100% (giữ lâu nhất vì là
   điểm chốt); chuyển chặng bằng mờ + trượt nhẹ 8–10px. Pill
   trạng thái ở đầu thẻ đổi theo đúng chặng (pill Đã giao dùng
   oscPillDone phủ cả chặng 3 + 4). prefers-reduced-motion:
   đứng yên ở chặng 4 — đơn đã giao thành công (khối media ở
   dưới lo). */
.pub10 .ost{position:relative;min-width:128px;height:28px;padding:0;background:transparent;border:none}
.pub10 .ost-p{position:absolute;inset:0;display:inline-flex;align-items:center;justify-content:center;gap:7px;border-radius:999px;padding:6px 12px;font-size:12px;font-weight:700;opacity:0;white-space:nowrap}
.pub10 .ost-p .sd{background:currentColor}
.pub10 .ost-pa{background:#FEF3C7;color:#92400E;animation:oscA 16s linear infinite}
.pub10 .ost-pb{background:#E0F2FE;color:#0369A1;animation:oscB 16s linear infinite}
.pub10 .ost-pc{background:var(--green-soft);color:var(--green);animation:oscPillDone 16s linear infinite}
.pub10 .ostage{position:relative;height:174px;margin-top:14px}
.pub10 .oscene{position:absolute;inset:0;opacity:0;pointer-events:none}
.pub10 .osc-a{animation:oscA 16s linear infinite}
.pub10 .osc-b{animation:oscB 16s linear infinite}
.pub10 .osc-c{animation:oscC 16s linear infinite}
.pub10 .osc-d{animation:oscD 16s linear infinite}
@keyframes oscA{0%{opacity:1;transform:translateY(0)}22%{opacity:1;transform:translateY(0)}25%{opacity:0;transform:translateY(-8px)}96%{opacity:0;transform:translateY(10px)}100%{opacity:1;transform:translateY(0)}}
@keyframes oscB{0%,25%{opacity:0;transform:translateY(10px)}28%{opacity:1;transform:translateY(0)}44%{opacity:1;transform:translateY(0)}47%{opacity:0;transform:translateY(-8px)}100%{opacity:0;transform:translateY(10px)}}
@keyframes oscC{0%,47%{opacity:0;transform:translateY(10px)}50%{opacity:1;transform:translateY(0)}69%{opacity:1;transform:translateY(0)}72%{opacity:0;transform:translateY(-8px)}100%{opacity:0;transform:translateY(10px)}}
@keyframes oscD{0%,72%{opacity:0;transform:translateY(10px)}75%{opacity:1;transform:translateY(0)}97%{opacity:1;transform:translateY(0)}100%{opacity:0;transform:translateY(-8px)}}
@keyframes oscPillDone{0%,47%{opacity:0;transform:translateY(6px)}50%{opacity:1;transform:translateY(0)}97%{opacity:1;transform:translateY(0)}100%{opacity:0;transform:translateY(-6px)}}
.pub10 .osc-cap{display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:800;margin:0 0 12px}
.pub10 .osc-n{width:20px;height:20px;border-radius:50%;background:var(--ink);color:#fff;font-size:11.5px;font-weight:800;display:grid;place-items:center;flex:none}
.pub10 .osc-plan{display:flex;align-items:center;justify-content:space-between;gap:10px;border:1.5px solid #0CA691;background:#F2FBF9;border-radius:14px;padding:11px 13px}
.pub10 .osc-plan-info{min-width:0}
.pub10 .osc-plan-info b{font-size:13.5px;font-weight:700;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pub10 .osc-plan-info small{font-size:12.5px;color:var(--mut);font-weight:700}
.pub10 .osc-check{width:24px;height:24px;border-radius:50%;background:#0CA691;color:#fff;display:grid;place-items:center;flex:none}
.pub10 .osc-btn{position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center;margin-top:12px;background:linear-gradient(135deg,var(--coral1),var(--coral2));color:#fff;font-size:14px;font-weight:800;border-radius:13px;padding:11px 0;box-shadow:0 10px 24px -10px rgba(11,139,212,.55);animation:oscBtn 16s linear infinite}
@keyframes oscBtn{0%,14%{transform:scale(1)}17%{transform:scale(.95)}21%,100%{transform:scale(1)}}
.pub10 .osc-ripple{position:absolute;inset:0;background:rgba(255,255,255,.45);opacity:0;animation:oscRipple 16s linear infinite}
@keyframes oscRipple{0%,15%{opacity:0}18%{opacity:.5}24%,100%{opacity:0}}
.pub10 .osc-pay{display:flex;gap:14px;align-items:center}
.pub10 .osc-qr{width:94px;height:94px;flex:none;border:1px solid var(--line);border-radius:12px;padding:6px;background:#fff;box-sizing:border-box}
.pub10 .osc-payinfo{display:flex;flex-direction:column;gap:1px;min-width:0}
.pub10 .osc-payinfo small{font-size:11.5px;color:var(--mut);font-weight:600}
.pub10 .osc-payinfo b{font-size:16px;font-weight:800;letter-spacing:.04em}
.pub10 .osc-pstat{position:relative;height:24px;margin-top:6px}
.pub10 .osc-checking{position:absolute;left:0;top:0;display:inline-flex;align-items:center;gap:7px;font-size:12.5px;font-weight:700;color:#0369A1;opacity:0;animation:oscChecking 16s linear infinite;white-space:nowrap}
@keyframes oscChecking{0%,28%{opacity:0}30%,37%{opacity:1}39%,100%{opacity:0}}
.pub10 .osc-spin{width:14px;height:14px;flex:none;border-radius:50%;border:2px solid #BAE6FD;border-top-color:#0284C7;animation:oscSpin .8s linear infinite}
@keyframes oscSpin{to{transform:rotate(360deg)}}
.pub10 .osc-ok{position:absolute;left:0;top:0;display:inline-flex;align-items:center;gap:7px;font-size:12.5px;font-weight:800;color:var(--green);opacity:0;animation:oscOk 16s linear infinite;white-space:nowrap}
.pub10 .osc-okic{width:18px;height:18px;border-radius:50%;background:var(--green);color:#fff;display:grid;place-items:center;flex:none}
@keyframes oscOk{0%,40%{opacity:0;transform:scale(.7)}43%,100%{opacity:1;transform:scale(1)}}
.pub10 .osc-prog{position:relative;display:flex;justify-content:space-between;margin-top:10px}
.pub10 .osc-track{position:absolute;left:16.66%;right:16.66%;top:13px;height:4px;border-radius:4px;background:var(--line)}
.pub10 .osc-fill{display:block;height:100%;width:0;border-radius:4px;background:var(--green);animation:oscFill 16s linear infinite}
@keyframes oscFill{0%,50%{width:0}54%{width:6%}60%{width:50%}66%,100%{width:100%}}
.pub10 .osc-node{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;gap:6px;font-size:11.5px;font-weight:700;color:var(--mut);width:33.33%}
.pub10 .osc-dot{width:26px;height:26px;border-radius:50%;background:#fff;border:2px solid var(--line);color:#fff;display:grid;place-items:center}
.pub10 .osc-node .osc-dot svg{opacity:0}
.pub10 .n1 .osc-dot{animation:oscNode1 16s linear infinite}
.pub10 .n1 .osc-dot svg{animation:oscChk1 16s linear infinite}
@keyframes oscNode1{0%,53%{background:#fff;border-color:var(--line)}55%,100%{background:var(--green);border-color:var(--green)}}
@keyframes oscChk1{0%,53%{opacity:0}55%,100%{opacity:1}}
.pub10 .n2 .osc-dot{animation:oscNode2 16s linear infinite}
.pub10 .n2 .osc-dot svg{animation:oscChk2 16s linear infinite}
@keyframes oscNode2{0%,59%{background:#fff;border-color:var(--line)}61%,100%{background:var(--green);border-color:var(--green)}}
@keyframes oscChk2{0%,59%{opacity:0}61%,100%{opacity:1}}
.pub10 .n3 .osc-dot{animation:oscNode3 16s linear infinite}
.pub10 .n3 .osc-dot svg{animation:oscChk3 16s linear infinite}
.pub10 .n3{color:var(--ink);font-weight:800}
@keyframes oscNode3{0%,64%{background:#fff;border-color:var(--line);transform:scale(1)}66%{background:var(--green);border-color:var(--green);transform:scale(1)}67.5%{transform:scale(1.22)}69%,100%{background:var(--green);border-color:var(--green);transform:scale(1)}}
@keyframes oscChk3{0%,64%{opacity:0}66%,100%{opacity:1}}
.pub10 .osc-note{margin:14px 0 0;font-size:12.5px;color:var(--mut);font-weight:500;line-height:1.5}
/* Chặng 4 — ĐƠN ĐÃ GIAO THÀNH CÔNG: diện mạo như thẻ đơn thật
   khách thấy trong trang của mình (dòng sản phẩm + nhãn "Đã
   giao" xanh + hộp "Nội dung đã giao" xám nhạt, nhãn xanh —
   cùng ngôn ngữ DeliveryBox ở /user). Số 4 trong vòng tròn
   xanh nảy nhẹ (oscDonePop) ngay khi chặng hiện. */
.pub10 .osc-n-done{background:var(--green);animation:oscDonePop 16s linear infinite}
@keyframes oscDonePop{0%,73%{transform:scale(.4)}77%{transform:scale(1.25)}80%,100%{transform:scale(1)}}
.pub10 .osc-drow{display:flex;align-items:center;gap:8px;min-width:0}
.pub10 .osc-drow b{font-size:13.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pub10 .osc-dchip{flex:none;background:var(--green-soft);color:var(--green);font-size:10.5px;font-weight:800;padding:2px 8px;border-radius:999px}
.pub10 .osc-dbox{margin-top:12px;background:#F6F8FB;border:1px solid var(--line);border-radius:12px;padding:10px 12px}
.pub10 .osc-dbox small{display:block;font-size:10.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--green)}
.pub10 .osc-dcontent{display:block;margin-top:4px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;letter-spacing:.14em;color:var(--ink2)}
.pub10 .osc-dnote{display:block;margin-top:3px;font-size:11.5px;color:var(--mut);font-weight:500}
@media (prefers-reduced-motion: reduce){
  .pub10 .marq .track,.pub10 .opaytrack,.pub10 .fpaytrack,.pub10 .oscene,.pub10 .ost-p,.pub10 .osc-btn,.pub10 .osc-ripple,.pub10 .osc-checking,.pub10 .osc-ok,.pub10 .osc-fill,.pub10 .osc-node .osc-dot,.pub10 .osc-node .osc-dot svg,.pub10 .osc-spin,.pub10 .osc-n-done{animation:none}
  .pub10 .osc-a,.pub10 .osc-b,.pub10 .osc-c,.pub10 .ost-pa,.pub10 .ost-pb,.pub10 .osc-checking,.pub10 .osc-ripple{opacity:0}
  .pub10 .osc-d,.pub10 .ost-pc,.pub10 .osc-ok{opacity:1}
  .pub10 .osc-fill{width:100%}
  .pub10 .osc-node .osc-dot{background:var(--green);border-color:var(--green)}
  .pub10 .osc-node .osc-dot svg{opacity:1}
}
.pub10 .marq{border-top:1px solid var(--line2);border-bottom:1px solid var(--line2);margin-top:64px;overflow:hidden;padding:17px 0;position:relative;z-index:1;background:#fff}
.pub10 .marq .track{display:flex;white-space:nowrap;animation:pubMq 26s linear infinite;width:max-content}
.pub10 .marq .track span{display:inline-flex;align-items:center;gap:34px;padding-right:34px;font-size:15px;font-weight:700;letter-spacing:.01em;color:#C6C6CC}
.pub10 .marq .track span i{font-style:normal;color:var(--coral2);font-size:11px}
.pub10 section.blk{padding:48px 0}
.pub10 section.blk.alt{background:var(--bg2);border-top:1px solid var(--line2);border-bottom:1px solid var(--line2)}
.pub10 .slabel{display:flex;align-items:center;gap:10px;font-size:11.5px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--coral)}
.pub10 .slabel::before{content:"";width:22px;height:2px;background:linear-gradient(90deg,var(--coral1),var(--coral2));border-radius:2px}
.pub10 .stitle{font-size:clamp(22px,3.2vw,30px);font-weight:900;letter-spacing:-.03em;line-height:1.12;margin:10px 0 8px}
.pub10 .ssub{font-size:14.5px;line-height:1.65;color:var(--ink2);max-width:58ch}
.pub10 .shead{margin-bottom:26px}
.pub10 .shead.split{display:flex;align-items:flex-end;gap:28px;flex-wrap:wrap}
.pub10 .shead.split .grow{flex:1;min-width:260px}
.pub10 .trustbar{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.pub10 .tcell{position:relative;display:flex;gap:11px;padding:14px 15px;background:#fff;border:1px solid var(--line);border-radius:14px;align-items:center}
.pub10 .tcell .tic{width:31px;height:31px;border-radius:9px;display:grid;place-items:center;flex:none}
.pub10 .tcell:nth-child(1) .tic{background:var(--green-soft);color:var(--green)}
.pub10 .tcell:nth-child(2) .tic{background:var(--blue-soft);color:var(--blue)}
.pub10 .tcell:nth-child(3) .tic{background:var(--coral-soft);color:var(--coral)}
.pub10 .tcell:nth-child(4) .tic{background:var(--pink-soft);color:var(--pink)}
.pub10 .tcell b{font-size:13px;font-weight:800;display:block;letter-spacing:-.01em}
.pub10 .tcell small{font-size:11.5px;color:var(--mut);font-weight:500;line-height:1.45;display:block;margin-top:2px}
/* Mục tin cậy (cấu trúc kicker + tiêu đề + đoạn mở + hàng card,
   Tín lệnh 2026-12-01 20:38 theo mẫu mục trust của Boostly —
   nội dung là năng lực thật của Puni Store). */
.pub10 .tgrid{display:grid;grid-template-columns:repeat(5,1fr);gap:14px}
.pub10 .tcard{position:relative;padding:22px;background:#fff;border:1px solid var(--line);border-radius:var(--r-md);box-shadow:var(--sh-sm)}
.pub10 .tcard .tic{width:42px;height:42px;border-radius:13px;display:grid;place-items:center;margin-bottom:14px}
.pub10 .tcard:nth-child(1) .tic{background:var(--green-soft);color:var(--green)}
.pub10 .tcard:nth-child(2) .tic{background:var(--blue-soft);color:var(--blue)}
.pub10 .tcard:nth-child(3) .tic{background:var(--coral-soft);color:var(--coral)}
.pub10 .tcard:nth-child(4) .tic{background:var(--pink-soft);color:var(--pink)}
.pub10 .tcard:nth-child(5) .tic{background:var(--gold-soft);color:#F5A301}
.pub10 .tcard b{font-size:15px;font-weight:800;display:block;letter-spacing:-.01em}
.pub10 .tcard small{font-size:13px;color:var(--mut);font-weight:500;line-height:1.55;display:block;margin-top:5px}
.pub10 .devwrap{position:relative;display:inline-block}
.pub10 .devname{font:inherit;font-weight:800;color:var(--coral);background:none;border:0;padding:0;cursor:pointer;text-underline-offset:2px}
.pub10 .devname:hover{text-decoration:underline}
.pub10 .devcard{position:absolute;bottom:calc(100% + 8px);left:50%;transform:translateX(-50%);width:232px;max-width:calc(100vw - 24px);background:#fff;border:1px solid var(--line);border-radius:16px;box-shadow:0 24px 50px -12px rgba(16,16,20,.28);padding:6px;z-index:95;text-align:left}
.pub10 .devhead{display:flex;align-items:center;justify-content:space-between;padding:6px 8px 2px;font-size:11px;font-weight:700;letter-spacing:.04em;color:var(--mut);text-transform:uppercase}
.pub10 .devhead button{background:none;border:0;color:var(--mut);cursor:pointer;font-size:12px;line-height:1;padding:4px}
.pub10 .devrow{display:flex;align-items:center;gap:10px;padding:8px;border-radius:12px;color:var(--ink);text-decoration:none;font-size:13.5px}
.pub10 .devrow:hover{background:#F4FAF9}
.pub10 .devic{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;color:#fff;flex-shrink:0}
.pub10 .chips{display:flex;gap:8px;flex-wrap:wrap}
.pub10 .chip{padding:10px 18px;border-radius:999px;border:1px solid var(--line);background:#fff;font-size:14px;font-weight:600;color:var(--ink2);transition:.16s;display:inline-flex;align-items:center;gap:8px}
.pub10 .chip .chipic{display:grid;place-items:center;flex:none;color:#C9C9CE}
.pub10 .chip[data-f="all"] .chipic{color:var(--coral2)}
.pub10 .chip[data-f="premium"] .chipic{color:#0CA691}
.pub10 .chip[data-f="decor"] .chipic{color:var(--pink)}
.pub10 .chip[data-f="boost"] .chipic{color:var(--blue)}
.pub10 .chip:hover{border-color:#D8D8DC;color:var(--ink)}
.pub10 .chip.on{background:linear-gradient(135deg,var(--coral1),var(--coral2));color:#fff;border-color:transparent;box-shadow:0 8px 18px -8px rgba(11,139,212,.55)}
.pub10 .chip.on .chipic{color:#fff}
.pub10 .pgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:18px}
.pub10 .pcard{position:relative;background:#fff;border:1px solid var(--line);border-radius:16px;overflow:hidden;box-shadow:var(--sh-sm);transition:transform .22s,box-shadow .22s;display:flex;flex-direction:column}
.pub10 .pcard:hover{transform:translateY(-5px);box-shadow:var(--sh-md)}
/* Dây đèn Noel trên mép trên card sản phẩm (Tín lệnh thử
   2026-12-02 11:57 — chỉ lưới landing, chỉ mùa christmas):
   sợi dây mảnh sát mép trên, 11 bóng 5 màu treo dưới dây,
   quầng sáng bằng box-shadow, CHỚP TẮT so le bằng animation
   opacity/filter với nhịp 1.6–2.4s + delay âm lệch pha theo
   nth-child (màu lặp chu kỳ 5, nhịp lặp chu kỳ 3 nên các bóng
   kề nhau không bao giờ chớp cùng lúc). Định vị tuyệt đối
   theo khung card — không đổi kích thước card/lưới, không
   che nội dung (chỉ phủ 17px trên cùng của bìa). */
.pub10 .cardlights{position:absolute;top:0;left:12px;right:12px;height:17px;z-index:6;pointer-events:none;display:flex;justify-content:space-between;align-items:flex-start}
.pub10 .cardlights::before{content:"";position:absolute;top:0;left:-7px;right:-7px;height:2px;border-radius:2px;background:rgba(30,41,59,.38)}
.pub10 .cardlights i{position:relative;flex:none;display:block;width:8px;height:12px;margin-top:2px;border-radius:50% 50% 50% 50%/60% 60% 40% 40%;background:#FF5A5A;box-shadow:0 0 9px 2px rgba(255,90,90,.5);animation:pubCardTwinkle 2s ease-in-out infinite}
.pub10 .cardlights i::before{content:"";position:absolute;top:-2px;left:50%;transform:translateX(-50%);width:4px;height:4px;border-radius:1px;background:#3F4756}
.pub10 .cardlights i:nth-child(5n+2){background:#FFC53D;box-shadow:0 0 9px 2px rgba(255,197,61,.5)}
.pub10 .cardlights i:nth-child(5n+3){background:#3ECF6E;box-shadow:0 0 9px 2px rgba(62,207,110,.45)}
.pub10 .cardlights i:nth-child(5n+4){background:#4DABFF;box-shadow:0 0 9px 2px rgba(77,171,255,.5)}
.pub10 .cardlights i:nth-child(5n){background:#FF7AD9;box-shadow:0 0 9px 2px rgba(255,122,217,.45)}
.pub10 .cardlights i:nth-child(3n){animation-duration:1.7s;animation-delay:-.3s}
.pub10 .cardlights i:nth-child(3n+1){animation-duration:2.2s;animation-delay:-1.5s}
.pub10 .cardlights i:nth-child(3n+2){animation-duration:2.6s;animation-delay:-.9s}
@keyframes pubCardTwinkle{0%,100%{opacity:1;filter:brightness(1.15)}50%{opacity:.38;filter:brightness(.88)}}
@media (prefers-reduced-motion: reduce){.pub10 .cardlights i{animation:none;opacity:.75;filter:none}}
.pub10 .way .wbadge{z-index:3}
.pub10 .cover{position:relative;aspect-ratio:16/8.6;overflow:hidden;flex:none}
.pub10 .cover svg.scene{position:absolute;inset:0;width:100%;height:100%}
.pub10 .pbody{padding:20px;display:flex;flex-direction:column;flex:1}
.pub10 .pcat{font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--mut)}
.pub10 .pcard[data-cat="premium"] .pcat{color:var(--coral)}
.pub10 .pcard[data-cat="decor"] .pcat{color:var(--pink)}
.pub10 .pcard[data-cat="boost"] .pcat{color:var(--blue)}
.pub10 .ptitle{font-size:18px;font-weight:800;letter-spacing:-.015em;margin:7px 0 4px}
.pub10 .pmeta{font-size:13px;color:var(--mut);font-weight:500;line-height:1.5}
.pub10 .pmeta b{color:var(--ink)}
.pub10 .feats{margin:15px 0 4px;display:grid;gap:8px;list-style:none}
.pub10 .feats li{display:flex;gap:9px;font-size:13.5px;font-weight:500;color:var(--ink2);align-items:flex-start;line-height:1.45}
.pub10 .feats li>svg{color:var(--green);flex:none;margin-top:1px}
.pub10 .pricerow{margin-top:auto;padding-top:16px}
.pub10 .price{display:flex;align-items:baseline;gap:9px}
.pub10 .price b{font-size:23px;font-weight:900;letter-spacing:-.02em}
.pub10 .price .from{font-size:12.5px;font-weight:700;color:var(--green)}
.pub10 .pacts{display:flex;align-items:center;gap:8px;margin-top:15px}
.pub10 .pacts .btn{flex:1}
.pub10 .linkbtn{font-size:13.5px;font-weight:700;color:var(--ink2);padding:10px 8px;white-space:nowrap}
.pub10 .linkbtn:hover{color:var(--coral2)}
.pub10 .ways{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.pub10 .way{border:1px solid var(--line);border-radius:18px;padding:24px;background:#fff;box-shadow:var(--sh-sm);position:relative}
.pub10 .way.hot{border-color:#A9D8EF;box-shadow:var(--sh-md)}
.pub10 .way .wbadge{position:absolute;top:-13px;left:26px;background:linear-gradient(135deg,var(--coral1),var(--coral2));color:#fff;font-size:12px;font-weight:800;padding:6px 13px;border-radius:999px;letter-spacing:.02em}
.pub10 .way .wicon{width:48px;height:48px;border-radius:15px;display:grid;place-items:center;margin-bottom:18px}
.pub10 .way.hot .wicon{background:var(--coral-soft);color:var(--coral2)}
.pub10 .way:not(.hot) .wicon{background:#EEF0FE;color:var(--disc)}
.pub10 .way h3{font-size:21px;font-weight:900;letter-spacing:-.02em}
.pub10 .way .wsub{font-size:14.5px;color:var(--ink2);line-height:1.6;margin:8px 0 20px}
.pub10 .wsteps{display:grid;gap:0;margin-bottom:24px}
.pub10 .wstep{display:flex;gap:13px;padding:11px 0;border-top:1px dashed var(--line)}
.pub10 .wstep:first-child{border-top:none;padding-top:2px}
.pub10 .wstep .n{width:25px;height:25px;border-radius:50%;background:linear-gradient(135deg,var(--coral1),var(--coral2));color:#fff;font-size:12.5px;font-weight:800;display:grid;place-items:center;flex:none;margin-top:1px}
.pub10 .wstep.ghost .n{background:#fff;box-shadow:inset 0 0 0 1.5px #C7CCFA;color:var(--disc)}
.pub10 .wstep p{font-size:14.5px;font-weight:600;line-height:1.5}
.pub10 .wstep p small{display:block;font-size:13px;color:var(--mut);font-weight:500}
.pub10 .wnote{display:flex;gap:10px;align-items:flex-start;background:var(--bg2);border:1px solid var(--line2);border-radius:16px;padding:16px 18px;font-size:14px;color:var(--ink2);line-height:1.6;margin-top:18px}
.pub10 .wnote>svg{flex:none;margin-top:2px;color:var(--ink)}
.pub10 .lbgrid{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}
.pub10 .lbrow{position:relative;display:flex;align-items:center;gap:14px;padding:18px 20px;background:#fff;border:1px solid var(--line);border-radius:var(--r-md);box-shadow:var(--sh-sm)}
.pub10 .lbrow .rk{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;font-weight:900;font-size:15px;flex:none;background:var(--bg3);color:var(--ink2)}
.pub10 .lbrow.top1 .rk{background:linear-gradient(135deg,#FFC93C,#F5A301);color:#fff}
.pub10 .lbrow.top2 .rk{background:#EDEDEF;color:var(--ink)}
.pub10 .lbrow.top3 .rk{background:#F6DFC8;color:#9A5B13}
.pub10 .lbrow .who{min-width:0}
.pub10 .lbrow .who b{font-size:15px;font-weight:800;display:block;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pub10 .lbrow .who small{font-size:12.5px;color:var(--mut);font-weight:500}
.pub10 .lbrow .spent{margin-left:auto;text-align:right;flex:none}
.pub10 .lbrow .spent b{font-size:16.5px;font-weight:900;letter-spacing:-.01em;display:block}
.pub10 .lbrow .spent small{font-size:11.5px;color:var(--mut);font-weight:600}
.pub10 .faqgrid{display:grid;grid-template-columns:.8fr 1.2fr;gap:52px;align-items:start}
.pub10 .faqside{position:sticky;top:110px}
.pub10 .helpcard{position:relative;margin-top:26px;border:1px solid var(--line);border-radius:20px;padding:22px;background:#fff;box-shadow:var(--sh-sm)}
.pub10 .helpcard b{font-size:16px;font-weight:800;display:block}
.pub10 .helpcard p{font-size:14px;color:var(--ink2);line-height:1.6;margin:7px 0 16px}
.pub10 .helpcard p.helpmail{margin:14px 0 0;font-size:13.5px}
.pub10 .helpcard p.helpmail a{font-weight:800;color:var(--coral);overflow-wrap:anywhere}
.pub10 .helpcard p.helpmail a:hover{text-decoration:underline}
.pub10 .faqitem{border-bottom:1px solid var(--line)}
.pub10 .faqitem:first-child{border-top:1px solid var(--line)}
.pub10 .faqq{width:100%;display:flex;align-items:center;gap:14px;text-align:left;padding:21px 2px;font-size:16px;font-weight:700;letter-spacing:-.01em;color:var(--ink)}
.pub10 .faqq .fx{margin-left:auto;width:30px;height:30px;border-radius:50%;border:1px solid var(--line);display:grid;place-items:center;flex:none;transition:.25s;color:var(--ink2)}
.pub10 .faqitem.open .fx{transform:rotate(45deg);background:linear-gradient(135deg,var(--coral1),var(--coral2));color:#fff;border-color:transparent}
.pub10 .faqa{max-height:0;overflow:hidden;transition:max-height .3s ease}
.pub10 .faqa p{font-size:14.5px;line-height:1.7;color:var(--ink2);padding:0 40px 22px 2px;white-space:pre-line}
.pub10 .ctaband{background:linear-gradient(135deg,var(--coral1),var(--coral2));border-radius:20px;padding:44px 30px;text-align:center;position:relative;overflow:hidden}
.pub10 .ctaband::before{content:"";position:absolute;inset:0;background:radial-gradient(520px 260px at 50% -30%,rgba(255,255,255,.13),transparent 65%)}
.pub10 .ctaband h2{position:relative;font-size:clamp(27px,3.4vw,38px);font-weight:900;letter-spacing:-.03em;color:#fff;line-height:1.15}
.pub10 .ctaband p{position:relative;font-size:15.5px;color:#E2F2FB;line-height:1.65;margin:14px auto 28px;max-width:52ch}
.pub10 .ctaband .row{position:relative;display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
.pub10 footer{background:#fff;border-top:1px solid var(--line);padding:48px 0 30px;margin-top:64px}
.pub10 .fgrid{display:grid;grid-template-columns:1.4fr 1fr 1fr 1fr;gap:36px}
.pub10 .fdesc{font-size:14px;color:var(--ink2);line-height:1.65;margin:15px 0 20px;max-width:34ch}
.pub10 .socials{display:flex;gap:9px}
.pub10 .socials a{width:38px;height:38px;border-radius:12px;background:#fff;border:1px solid var(--line);display:grid;place-items:center;color:var(--ink2);transition:.15s}
.pub10 .socials a:hover{color:var(--coral2);border-color:#A9D8EF}
.pub10 .fcol h4{font-size:12px;font-weight:800;letter-spacing:.13em;text-transform:uppercase;color:var(--faint);margin-bottom:16px}
.pub10 .fcol a{display:block;font-size:14px;font-weight:500;color:var(--ink2);padding:5px 0;transition:.15s}
.pub10 .fcol a:hover{color:var(--ink)}
.pub10 .fbot{display:flex;align-items:center;gap:16px;flex-wrap:wrap;border-top:1px solid var(--line);margin-top:44px;padding-top:24px}
.pub10 .fbot p{font-size:13px;color:var(--mut);font-weight:500}
.pub10 .fbot .pays{margin-left:auto;flex:1 1 300px;max-width:540px;min-width:0}
/* Footer: hàng logo thanh toán chạy ngang 1 hàng (Tín lệnh
   2026-12-01 20:32 — thay hàng tĩnh nhiều hàng), khuôn marquee
   như dải logo trong thẻ hero. */
.pub10 .fpaymq{overflow:hidden;-webkit-mask-image:linear-gradient(90deg,transparent,#000 44px,#000 calc(100% - 44px),transparent);mask-image:linear-gradient(90deg,transparent,#000 44px,#000 calc(100% - 44px),transparent)}
.pub10 .fpaytrack{display:flex;width:max-content;animation:pubMq 30s linear infinite}
.pub10 .fpayhalf{display:flex;align-items:center;gap:8px;padding-right:8px}
.pub10 .fpaymq:hover .fpaytrack{animation-play-state:paused}
@media(max-width:1080px){
  .pub10 .pgrid{grid-template-columns:repeat(2,1fr)}
  .pub10 .trustbar{grid-template-columns:repeat(2,1fr)}
  .pub10 .tgrid{grid-template-columns:repeat(3,1fr)}
}
@media(max-width:1023px){ .pub10 nav.main{display:none} .pub10 .logo .logosub{display:none} }
@media(max-width:860px){
  .pub10 .hero{padding:44px 0 10px}
  .pub10 .hero .grid{grid-template-columns:1fr;gap:52px}
  /* Chừa chỗ cho 2 chip treo ngoài thẻ: trên = gap 52 + margin
     32 = 84px, dưới = margin 20 + lề marquee 64 = 84px (chip
     cao ~61px + treo 12px + biên độ bay 4px = tối đa 77px). */
  .pub10 .hero .shot{justify-self:center;margin-top:32px;margin-bottom:20px}
  .pub10 .ways{grid-template-columns:1fr}
  .pub10 .lbgrid{grid-template-columns:1fr}
  .pub10 .faqgrid{grid-template-columns:1fr;gap:30px}
  .pub10 .faqside{position:static}
  .pub10 .fgrid{grid-template-columns:1fr 1fr}
  .pub10 .tgrid{grid-template-columns:repeat(2,1fr)}
  .pub10 section.blk{padding:40px 0}
}
@media(max-width:560px){
  .pub10 .wrap{padding:0 16px}
  /* Hero: 2 nút CTA LUÔN chung 1 hàng (Tín bắt lỗi 2026-12-01
     19:16 — bản cũ xếp chồng 2 hàng trên mobile): mỗi nút flex
     đều 1 phần, thu padding + cỡ chữ, chữ không xuống dòng. */
  .pub10 .cta-row{gap:9px}
  .pub10 .cta-row .btn{flex:1 1 0;padding:13px 8px;font-size:14px;white-space:nowrap;gap:7px}
  /* Lưới sản phẩm mobile: 2 CARD/HÀNG cùng khổ như lưới shop
     /user (Tín lệnh 2026-12-02 — bản cũ 1 card/hàng khổ lớn):
     ô ~173px ở 390px, card rút gọn (bỏ danh sách tính năng,
     thân thu padding, nút xếp dọc) để 2 card trong hàng luôn
     bằng nhau, không tràn. */
  .pub10 .pgrid{grid-template-columns:repeat(2,1fr);gap:12px}
  .pub10 .pcard{border-radius:18px}
  .pub10 .cover{aspect-ratio:16/9.5}
  .pub10 .pbody{padding:13px 13px 14px}
  .pub10 .pcat{font-size:9.5px;letter-spacing:.11em}
  .pub10 .ptitle{font-size:14.5px;line-height:1.3;margin:5px 0 3px}
  .pub10 .pmeta{font-size:11.5px;line-height:1.45}
  /* CHỈ ẩn feats TRONG CARD SẢN PHẨM (pcard) — rule cũ
     ".pub10 .feats{display:none}" nuốt luôn list quyền lợi
     trong .dt-aside của trang chi tiết, để lại HỘP TRẮNG RỖNG
     (aside còn border/padding/nền) dưới mô tả ở mobile — Tín
     bắt lỗi khung rỗng ở trang Boost 2026-12-03 18:03. */
  .pub10 .pcard .feats{display:none}
  .pub10 .pricerow{padding-top:11px}
  .pub10 .price b{font-size:17px}
  .pub10 .price .from{font-size:11px}
  /* Card còn đúng 1 nút (lệnh 2026-12-02 20:43): KHÔNG xếp cột
     nữa — flex cột + flex:1 của .pacts .btn sẽ đặt flex-basis 0%
     và nuốt mất height:36px của .btn-sm ở trục dọc. Giữ hàng
     ngang: nút tự đầy bề ngang nhờ flex:1, cao đúng 36px. */
  .pub10 .pacts{margin-top:11px}
  .pub10 .pacts .btn{padding:0 8px;font-size:13px}
  .pub10 .linkbtn{text-align:center;padding:6px 4px 0;font-size:12.5px}
  .pub10 .trustbar{grid-template-columns:repeat(2,1fr)}
  .pub10 .tgrid{grid-template-columns:1fr}
  /* Hàng huy hiệu tin cậy dưới hero: 3 mục LUÔN trên MỘT HÀNG ở
     mobile (Tín bắt lỗi 2026-12-01 21:08 — mục 3 "Hỗ trợ 24/7"
     bị xuống hàng): thu cỡ chữ/icon/khoảng cách + nowrap từng
     mục, giữ vạch ngăn dọc. */
  .pub10 .trustrow{margin-top:26px}
  .pub10 .trustrow .ti{font-size:11px;gap:5px;padding:4px 8px 4px 0}
  .pub10 .trustrow .ti + .ti{padding-left:8px}
  .pub10 .trustrow .ti>svg{width:13px;height:13px}
  .pub10 .ocard{padding:19px}
  .pub10 .ctaband{padding:44px 22px}
  .pub10 .fgrid{grid-template-columns:1fr}
  .pub10 .chips{flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none;margin-left:-16px;margin-right:-16px;padding:4px 16px 8px}
  .pub10 .chips::-webkit-scrollbar{display:none}
  .pub10 .chips .chip{flex:none}
}
/* ===== TRANG CHI TIẾT SẢN PHẨM CÔNG KHAI (/san-pham/<slug> +
   /bo-suu-tap/<slug> — Tín lệnh 2026-12-02: khách chưa đăng nhập
   vẫn XEM được; mua mới cần đăng nhập) ===== */
.pub10 .dt-back{display:inline-flex;align-items:center;gap:7px;font-size:13.5px;font-weight:700;color:var(--ink2);padding:8px 2px}
.pub10 .dt-back:hover{color:var(--coral)}
.pub10 .dt-grid{display:grid;grid-template-columns:1.05fr .95fr;gap:34px;align-items:start;margin-top:10px}
.pub10 .dt-cover{border-radius:16px;overflow:hidden;border:1px solid var(--line);box-shadow:var(--sh-sm);position:relative;aspect-ratio:16/9;background:#EDF1F5}
.pub10 .dt-cover svg.scene{position:absolute;inset:0;width:100%;height:100%}
.pub10 .dt-cover img.dtimg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.pub10 .dt-cover-empty{background:linear-gradient(135deg,var(--coral1),var(--coral2));display:grid;place-items:center;border-color:transparent}
.pub10 .dt-cover-empty span{font-size:clamp(64px,11vw,118px);font-weight:900;line-height:1;color:rgba(255,255,255,.92);text-shadow:0 6px 24px rgba(3,60,80,.25)}
.pub10 .cover .cover-empty{position:absolute;inset:0;background:linear-gradient(135deg,var(--coral1),var(--coral2));display:grid;place-items:center}
.pub10 .cover .cover-empty span{font-size:52px;font-weight:900;line-height:1;color:rgba(255,255,255,.92);text-shadow:0 4px 18px rgba(3,60,80,.25)}
.pub10 .dt-cat{font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--coral)}
.pub10 .dt-title{font-size:clamp(24px,3.4vw,34px);font-weight:900;letter-spacing:-.025em;line-height:1.15;margin:8px 0 6px}
.pub10 .dt-meta{font-size:14px;color:var(--mut);font-weight:500;line-height:1.55}
.pub10 .dt-desc{font-size:14.5px;color:var(--ink2);line-height:1.7;margin-top:14px;white-space:pre-line}
/* ===== BỐ CỤC CHI TIẾT THEO MẪU SHOP CŨ (Tín lệnh
   2026-12-03 15:19 — mẫu thật: PremiumDetailView ở
   components/premium-views.tsx, route /premium/<slug> của
   shop cũ): hero panel chứa breadcrumb + lưới bìa/thông
   tin 31/69 (bìa trái — phải: danh mục, tên, tagline, giá,
   hàng meta sao/đánh giá); khu chính 73/27 (trái: khối mua
   rồi khối thông tin; phải: thẻ phụ STICKY top 96); liên
   quan rồi đánh giá CUỐI trang. Token giữ nguyên phong
   cách A (trắng/viền mảnh/bo góc), chỉ đổi SẮP XẾP. ===== */
.pub10 .dt-hero{border:1px solid var(--line);border-radius:22px;background:#fff;box-shadow:var(--sh-sm);padding:20px 22px 22px;margin-top:8px}
.pub10 .dt-crumbs{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--mut);flex-wrap:wrap;margin:2px 2px 12px}
.pub10 .dt-crumbs a{color:var(--mut)}
.pub10 .dt-crumbs a:hover{color:var(--coral)}
.pub10 .dt-crumbs .sep{opacity:.5}
.pub10 .dt-crumbs b{color:var(--ink);font-weight:700}
.pub10 .dt-hero-grid{display:grid;grid-template-columns:minmax(0,31fr) minmax(0,69fr);gap:26px;align-items:start;margin-top:16px}
.pub10 .dt-tagline{font-size:14.5px;color:var(--ink2);line-height:1.6;margin-top:6px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.pub10 .dt-price{font-size:clamp(21px,2.6vw,27px);font-weight:900;letter-spacing:-.02em;color:var(--ink);margin-top:10px}
.pub10 .dt-herometa{display:flex;flex-wrap:wrap;align-items:center;gap:7px 14px;margin-top:11px;font-size:13.5px;font-weight:600;color:var(--ink2)}
.pub10 .dt-herometa .hstars{position:relative;display:inline-block;color:#E3E8EE;font-size:14px;letter-spacing:1.5px;line-height:1}
.pub10 .dt-herometa .hstars i{position:absolute;top:0;left:0;overflow:hidden;color:#F5A301;font-style:normal;white-space:nowrap;letter-spacing:1.5px}
.pub10 .dt-main{display:grid;grid-template-columns:minmax(0,73fr) minmax(0,27fr);gap:22px;align-items:start;margin-top:22px}
.pub10 .dt-aside{position:sticky;top:96px;border:1px solid var(--line);border-radius:16px;background:#fff;box-shadow:var(--sh-sm);padding:16px 18px}
.pub10 .dt-aside .feats{margin:0}
.pub10 .dt-info{margin-top:22px;border-top:1px solid var(--line);padding-top:18px}
.pub10 .dt-info .dt-desc{margin-top:0}
@media(max-width:860px){
  .pub10 .dt-hero-grid{grid-template-columns:1fr;gap:16px}
  .pub10 .dt-main{grid-template-columns:1fr}
  .pub10 .dt-aside{position:static}
}
.pub10 .dt-buybox{margin-top:22px;border:1px solid var(--line);border-radius:16px;padding:18px;background:#fff;box-shadow:var(--sh-sm)}
.pub10 .dt-vlabel{font-size:12px;font-weight:700;color:var(--mut);display:block;margin-bottom:8px}
.pub10 .dt-vchips{display:flex;flex-wrap:wrap;gap:8px}
.pub10 .dt-vchip{padding:9px 14px;border-radius:999px;font-size:13px;font-weight:700;background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1px var(--line);transition:.15s}
.pub10 .dt-vchip.on{background:var(--ink);color:#fff;box-shadow:inset 0 0 0 1px var(--ink)}
.pub10 .dt-vchip:disabled{opacity:.4;cursor:not-allowed}
.pub10 .dt-qtyrow{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:16px}
.pub10 .dt-qtyrow .lbl{font-size:13px;font-weight:700}
.pub10 .dt-qtyrow .lbl span{color:var(--mut);font-weight:600}
.pub10 .dt-stepper{display:flex;align-items:center;gap:8px}
.pub10 .dt-stepper button{width:36px;height:36px;border-radius:50%;background:#fff;box-shadow:inset 0 0 0 1px var(--line);display:grid;place-items:center;font-size:17px;font-weight:700;color:var(--ink)}
.pub10 .dt-stepper button:disabled{opacity:.4;cursor:not-allowed}
.pub10 .dt-stepper b{min-width:26px;text-align:center;font-size:15px}
.pub10 .dt-total{display:flex;align-items:baseline;justify-content:space-between;margin-top:16px;padding-top:14px;border-top:1px dashed var(--line)}
.pub10 .dt-total span{font-size:13px;font-weight:600;color:var(--mut)}
.pub10 .dt-total b{font-size:23px;font-weight:900;letter-spacing:-.02em}
.pub10 .dt-buybtn{margin-top:14px;width:100%;background:linear-gradient(135deg,var(--coral1),var(--coral2));color:#fff;border-radius:12px;padding:14px 0;font-weight:700;font-size:15px;box-shadow:0 10px 22px -10px rgba(11,139,212,.55)}
.pub10 .dt-buybtn:active{transform:scale(.99)}
.pub10 .dt-note{font-size:12.5px;color:var(--mut);line-height:1.55;margin-top:10px;text-align:center}
.pub10 .dt-reviews{margin-top:44px}
.pub10 .dt-reviews h2{font-size:20px;font-weight:900;letter-spacing:-.02em}
.pub10 .dt-reviews .sub{font-size:13.5px;color:var(--mut);margin-top:4px}
.pub10 .dt-rlist{margin-top:16px;display:grid;gap:12px}
.pub10 .dt-ritem{border:1px solid var(--line);border-radius:16px;padding:15px 17px;background:#FAFAF8}
.pub10 .dt-ritem .rh{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px}
.pub10 .dt-ritem .rh b{font-size:13.5px}
.pub10 .dt-ritem .rh time{font-size:12px;color:var(--mut)}
.pub10 .dt-ritem .tag{font-size:11.5px;font-weight:700;color:#078A77;background:#E6F7F4;border-radius:999px;padding:2px 9px}
.pub10 .dt-ritem p{font-size:13.5px;line-height:1.6;color:#3D3D42;margin-top:5px;white-space:pre-wrap}
.pub10 .dt-ritem img{margin-top:8px;max-height:160px;border-radius:12px;border:1px solid var(--line);object-fit:cover}
.pub10 .dt-stars{color:#F5A301;font-size:12px;letter-spacing:2px}
.pub10 .dt-rstats{display:flex;gap:28px;align-items:center;margin-top:18px;border:1px solid var(--line);border-radius:16px;padding:18px 20px;background:#fff}
.pub10 .dt-rleft{display:flex;flex-direction:column;align-items:center;gap:5px;text-align:center;min-width:130px}
.pub10 .dt-ravg{font-size:44px;font-weight:900;line-height:1;letter-spacing:-.02em}
.pub10 .dt-ravgst{position:relative;display:inline-block;color:#E4E2D8;font-size:19px;letter-spacing:3px;line-height:1}
.pub10 .dt-ravgst-fg{position:absolute;left:0;top:0;overflow:hidden;color:#F5A301;white-space:nowrap}
.pub10 .dt-rcount{font-size:13px;font-weight:700;color:var(--mut)}
.pub10 .dt-rbars{flex:1;display:grid;gap:5px}
.pub10 .dt-rrow{display:flex;align-items:center;gap:8px}
.pub10 .dt-rn{font-size:12.5px;font-weight:800;width:10px;text-align:right}
.pub10 .dt-rst{color:#F5A301;font-size:12px}
.pub10 .dt-rbar{position:relative;flex:1;height:8px;border-radius:999px;background:#EDEAE0;overflow:hidden}
.pub10 .dt-rbar span{position:absolute;left:0;top:0;bottom:0;border-radius:999px;background:#F5A301}
.pub10 .dt-rpct{font-size:12px;font-weight:600;color:var(--mut);width:36px;text-align:right}
@media(max-width:560px){.pub10 .dt-rstats{flex-direction:column;gap:16px}.pub10 .dt-rbars{width:100%}}
.pub10 .dt-empty{border:1px dashed var(--line);border-radius:16px;padding:20px;text-align:center;color:var(--mut);font-size:13.5px;margin-top:16px}
.pub10 .dt-rform{margin-top:18px;border:1px solid var(--line);border-radius:16px;padding:18px 20px;background:#fff}
.pub10 .dt-rform h3{font-size:15px;font-weight:800;letter-spacing:-.01em}
.pub10 .dt-rf-stars{display:flex;align-items:center;gap:2px;margin-top:10px}
.pub10 .dt-rf-stars button{background:none;border:0;padding:2px;cursor:pointer;line-height:0}
.pub10 .dt-rf-stars .lb{font-size:13px;font-weight:600;color:var(--mut);margin-left:6px}
.pub10 .dt-rf-ta{width:100%;margin-top:10px;border:1px solid var(--line);border-radius:12px;padding:10px 12px;font-size:14px;line-height:1.55;font-family:inherit;resize:vertical;box-sizing:border-box}
.pub10 .dt-rf-sel{width:100%;margin-top:10px;border:1px solid var(--line);border-radius:12px;padding:10px 12px;font-size:14px;font-family:inherit;background:#fff;box-sizing:border-box}
.pub10 .dt-rf-plabel{display:block;font-size:12px;font-weight:700;color:var(--mut);margin-top:12px}
.pub10 .dt-rf-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:12px}
.pub10 .dt-rf-attach{border:1px dashed #C9C9CE;border-radius:12px;padding:9px 13px;font-size:13px;font-weight:700;color:var(--mut);background:#fff;cursor:pointer;font-family:inherit}
.pub10 .dt-rf-attach:disabled{opacity:.5}
.pub10 .dt-rf-thumb{width:40px;height:40px;border-radius:8px;object-fit:cover;border:1px solid var(--line)}
.pub10 .dt-rf-rmlink{font-size:12px;font-weight:700;color:#D92D20;background:none;border:0;cursor:pointer;font-family:inherit}
.pub10 .dt-rf-submit{margin-left:auto;background:linear-gradient(135deg,var(--coral1),var(--coral2));color:#fff;border:0;border-radius:12px;padding:11px 18px;font-size:14px;font-weight:700;cursor:pointer;font-family:inherit}
.pub10 .dt-rf-submit:disabled{opacity:.5}
.pub10 .dt-rf-msg{font-size:13px;font-weight:600;line-height:1.55;margin-top:10px}
.pub10 .dt-rf-msg.err{color:#D92D20}
.pub10 .dt-rf-msg.ok{color:#078A77}
.pub10 .dt-rf-locked{margin-top:12px;border:1px dashed #C9C9CE;border-radius:14px;padding:16px;text-align:center;background:#FAFAF8}
.pub10 .dt-rf-locked .lk-ic{display:inline-grid;place-items:center;width:38px;height:38px;border-radius:50%;background:#EEF3F7;color:#5B6B7A}
.pub10 .dt-rf-locked p{font-size:13.5px;font-weight:600;line-height:1.6;color:#3D3D42;margin-top:9px}
.pub10 .dt-rf-locked .lk-btn{margin-top:11px;background:linear-gradient(135deg,var(--coral1),var(--coral2));color:#fff;border:0;border-radius:12px;padding:10px 18px;font-size:13.5px;font-weight:700;cursor:pointer;font-family:inherit}
.pub10 .dt-rf-own{margin-top:10px;border:1px solid var(--line);border-radius:14px;padding:13px 15px;background:#FAFAF8}
.pub10 .dt-rf-own p{font-size:13.5px;line-height:1.6;color:#3D3D42;white-space:pre-wrap}
.pub10 .dt-rf-own img{margin-top:8px;max-height:160px;border-radius:12px;border:1px solid var(--line);object-fit:cover}
.pub10 .dt-rf-ownnote{font-size:12px;color:var(--mut);margin-top:8px}
.pub10 .dt-colgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:20px}
.pub10 .dt-itemimg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
@media(max-width:860px){
  .pub10 .dt-grid{grid-template-columns:1fr;gap:20px}
  .pub10 .dt-colgrid{grid-template-columns:repeat(2,1fr);gap:12px}
}
@media(max-width:560px){
  .pub10 .dt-colgrid .feats{display:none}
  .pub10 .dt-colgrid .pbody{padding:13px 13px 14px}
  .pub10 .dt-colgrid .ptitle{font-size:14.5px}
}
/* ===== REDESIGN KHOTAUKHOAN (Tín duyệt mockup 2026-12-04, vòng
   1–7): khung mẫu 80% + nhận diện Puni 20%. Token đo từ mẫu:
   blue #2563EB, navy #0F2A6B, đỏ #E8262E, vàng #FFD21F, kem
   #FFF6DE, tint #EEF4FF, nền trang #F5F7FA; band khuyến mãi
   viền đen 2px + bóng cứng lệch; gradient Puni #0CA691→#0B8BD4
   giữ vai CTA chính. Mọi selector tiền tố kk- để không đụng
   các bề mặt cũ còn dùng chung PUB_CSS. ===== */
.pub10{--kk-blue:#2563EB;--kk-blue-d:#1D4ED8;--kk-btn:linear-gradient(135deg,#3B82F6,#2563EB);--kk-btn-h:linear-gradient(135deg,#2E7CF6,#1D4ED8);--kk-navy:#0F2A6B;--kk-ink:#1C2B4A;--kk-mut:#64748B;--kk-red:#E8262E;--kk-red2:#FF5A52;--kk-yellow:#FFD21F;--kk-cream:#FFF6DE;--kk-tint:#EEF4FF;--kk-tint2:#E1EBFE;--kk-border:#E2EAF6;--kk-green:#0E9F6E;--kk-grad:linear-gradient(92deg,#0CA691,#0B8BD4);--kk-shadow:0 10px 30px rgba(15,42,107,.08);background:#F5F7FA}
@media(max-width:1023px){.pub10{padding-bottom:calc(66px + env(safe-area-inset-bottom))}}
/* --- Header: mobile giữ cấu trúc cũ; desktop 1 HÀNG theo
 * Phương án A (Tín chốt 2026-12-04 15:50) --- */
.pub10 .kk-hrow{display:flex;align-items:center;gap:10px;padding-top:10px;padding-bottom:10px;position:relative}
.pub10 .kk-hrow .logo{margin:0}
.pub10 .kk-hrow .logoimg{height:36px}
.pub10 .kk-iconbtn{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;color:var(--kk-navy);background:#fff;flex:none;position:relative}
.pub10 .kk-iconbtn:hover{background:var(--kk-tint)}
.pub10 .kk-search{display:none}
.pub10 .kk-catbtn,.pub10 .kk-navlinks,.pub10 .kk-hright{display:none}
.pub10 .kk-macts{display:flex;align-items:center;gap:2px;flex:none;margin-left:auto}
/* Nút locale GỌN ở header mobile (lên header theo lệnh Tín
 * 2026-12-04 15:44): ghi đè display:none mặc định của .locpill
 * chỉ trong cụm macts; desktop ẩn cả cụm macts nên không
 * đụng pill ở kk-hright. Globe thống nhất xanh #2563EB. */
.pub10 .kk-macts .locpill{display:inline-flex;align-items:center;height:38px;padding:0 12px;font-size:13px;gap:6px;margin-right:2px;background:var(--kk-tint);box-shadow:inset 0 0 0 1px #D7E4FD;color:var(--kk-navy)}
.pub10 .kk-macts .locpill svg{color:#2563EB}
/* BADGE số lượng trên nút GIỎ header mobile (Tín lệnh
 * 2026-12-05 03:26 thêm giỏ vào cụm macts): cùng kiểu badge
 * đỏ với desktop/tabbar; kk-iconbtn đã position:relative. */
.pub10 .kk-macts .cbadge{position:absolute;top:-3px;right:-3px;min-width:17px;height:17px;padding:0 4px;border-radius:999px;background:var(--kk-red);color:#fff;font-size:10px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 0 0 2px #fff}
/* Nén cụm header mobile khi thêm nút giỏ (đo thật trên
 * máy 390/360: cụm phải tràn hộp nội dung 14px ở 390 và
 * khỏi màn hình 10px ở 360): ≤480px thu gap + pill + icon
 * 36px + logo 34px; ≤370px thu thêm 1 nấc (gap 4, logo
 * 30px, icon 34px) — cụm phải chốt đúng mép hộp nội dung
 * (viewport − 16px) ở cả 2 khổ. */
@media(max-width:480px){
  .pub10 .kk-hrow{gap:6px}
  .pub10 .kk-burger{width:38px;height:38px}
  .pub10 .kk-macts{gap:0}
  .pub10 .kk-macts .locpill{padding:0 8px;margin-right:0;gap:4px}
  .pub10 .kk-macts .kk-iconbtn{width:36px;height:36px}
  .pub10 .kk-hrow .logoimg{height:34px}
}
@media(max-width:370px){
  .pub10 .kk-hrow{gap:4px}
  .pub10 .kk-hrow .logoimg{height:30px}
  .pub10 .kk-macts .locpill{font-size:12px;padding:0 7px}
  .pub10 .kk-macts .kk-iconbtn{width:34px;height:34px}
}
.pub10 .kk-avatar{width:36px;height:36px;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:var(--kk-grad);color:#fff;font-size:14px;font-weight:800;flex:none}
.pub10 .kk-avatar img{width:100%;height:100%;object-fit:cover}
/* Dropdown USER trên header (2026-12-04): trigger trần (chỉ
 * avatar, hoặc avatar + tên ở desktop) + bảng xổ xuống neo
 * phải dưới trigger: đầu = avatar + tên + dòng rank, gạch
 * ngang, 3 mục điều hướng, gạch ngang, Đăng xuất. */
.pub10 .kk-uwrap{position:relative;display:inline-flex}
.pub10 .kk-utrig{background:none;border:0;padding:0;cursor:pointer;font:inherit;display:inline-flex;align-items:center;gap:7px;color:var(--kk-navy)}
.pub10 .kk-udd{position:absolute;top:calc(100% + 10px);right:0;width:272px;max-width:82vw;background:#fff;border:1px solid var(--kk-border);border-radius:16px;box-shadow:0 18px 44px rgba(15,42,107,.18);padding:10px;z-index:96;display:block;text-align:left}
.pub10 .kk-udd .udd-head{display:flex;align-items:center;gap:11px;padding:7px 8px 9px}
.pub10 .kk-udd .udd-av{width:44px;height:44px;font-size:16px}
.pub10 .kk-udd .udd-who{min-width:0;display:block}
.pub10 .kk-udd .udd-who b{display:block;font-size:14.5px;font-weight:800;color:var(--kk-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pub10 .kk-udd .udd-rank{display:inline-flex;align-items:center;gap:5px;margin-top:3px;font-size:12px;font-weight:700;color:#9A6A06;background:#FEF3D8;border-radius:999px;padding:2.5px 9px}
.pub10 .kk-udd .udd-sep{display:block;height:1px;background:var(--kk-border);margin:5px 4px}
.pub10 .kk-udd .udd-item{display:flex;align-items:center;gap:10px;padding:10px 8px;border-radius:11px;font-size:13.5px;font-weight:600;color:var(--kk-ink)}
.pub10 .kk-udd .udd-item:hover{background:var(--kk-tint)}
.pub10 .kk-udd .udd-item .dic{width:32px;height:32px;border-radius:9px;background:var(--kk-tint);display:grid;place-items:center;color:var(--kk-navy);flex:none}
.pub10 .kk-udd .udd-logout{color:#C0392B}
.pub10 .kk-udd .udd-logout .dic{background:#FFF1F1;color:#C0392B}
@media(min-width:1024px){
  /* DESKTOP 1 HÀNG ~72px (Phương án A): logo 36px · catbtn
   * xanh nhạt · search nền xám nhạt nút xanh đặc · 4 link ·
   * cụm phải langbtn/giỏ/đăng nhập — số đo theo mockup
   * header-pc-mockup/option-a. */
  .pub10 .kk-hrow{height:72px;gap:12px;padding-top:0;padding-bottom:0}
  .pub10 .kk-hrow .logo{margin:0}
  .pub10 .kk-hrow .logoimg{height:36px}
  .pub10 .kk-burger,.pub10 .kk-macts{display:none}
  .pub10 .kk-catbtn{display:inline-flex;align-items:center;gap:8px;font-size:14px;font-weight:600;color:var(--kk-navy);background:var(--kk-tint);border:1px solid #D7E4FD;border-radius:10px;padding:9px 10px;white-space:nowrap;cursor:pointer;flex:none}
  .pub10 .kk-catbtn>svg{color:var(--kk-blue)}
  .pub10 .kk-chevd{display:inline-flex}
  .pub10 .kk-chevd svg{transform:rotate(90deg)}
  .pub10 .kk-search{display:flex;flex:1;align-items:center;gap:10px;background:#F5F7FA;border:1.5px solid #DCE4EF;border-radius:999px;height:44px;padding:0 8px 0 18px;color:var(--kk-mut);min-width:190px}
  .pub10 .kk-search svg{color:#7A8AA0;flex:none}
  .pub10 .kk-search input{flex:1;min-width:0;border:0;outline:0;background:transparent;font:inherit;font-size:14.5px;color:var(--kk-ink)}
  .pub10 .kk-search .kk-go{flex:none;background:var(--kk-btn);color:#fff;font-weight:600;font-size:14px;border-radius:999px;height:34px;padding:0 18px;display:inline-flex;align-items:center;cursor:pointer}
.pub10 .kk-search .kk-go:hover{background:var(--kk-btn-h)}
  .pub10 .kk-navlinks{display:flex;align-items:center;gap:14px;flex:none}
  .pub10 .kk-navlinks a{font-size:13.5px;font-weight:500;color:#33475F;white-space:nowrap}
  .pub10 .kk-navlinks a:hover{color:var(--kk-blue)}
  .pub10 .kk-hright{display:flex;align-items:center;gap:10px;margin-left:auto;flex:none}
  .pub10 .kk-langbtn{display:inline-flex;align-items:center;gap:8px;height:42px;font-size:13.5px;font-weight:700;letter-spacing:.01em;color:var(--kk-navy);background:#fff;border:1.5px solid #DCE4EF;border-radius:999px;padding:0 14px;white-space:nowrap;cursor:pointer;font-family:inherit}
.pub10 .kk-langbtn:hover{background:#F7FAFF;border-color:#B9CFFB}
.pub10 .kk-langbtn .kk-chevd{color:#7A8AA0}
  .pub10 .kk-langbtn>svg{color:#2E7CF6}
  .pub10 .kk-hsep{width:1px;height:26px;background:#E4EAF2;flex:none}
  .pub10 .kk-cartbtn{position:relative;width:42px;height:42px;border-radius:50%;border:1.5px solid #DCE4EF;background:#fff;color:var(--kk-navy);display:grid;place-items:center;cursor:pointer;flex:none}
  .pub10 .kk-cartbtn .cbadge{position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:var(--kk-red);color:#fff;font-size:11px;font-weight:700;display:inline-flex;align-items:center;justify-content:center}
  .pub10 .kk-loginbtn{display:inline-flex;align-items:center;gap:8px;background:var(--kk-btn);color:#fff;font-size:14px;font-weight:600;padding:10px 14px;border:0;border-radius:999px;white-space:nowrap;cursor:pointer}
.pub10 .kk-loginbtn:hover{background:var(--kk-btn-h)}
  .pub10 .kk-hright .kk-utrig{font-weight:600}
}
/* Lớp tìm kiếm ĐÈ KÍN header (mobile) */
.pub10 .kk-soverlay{position:absolute;inset:0;background:#fff;z-index:80;display:none;align-items:center;gap:8px;padding:10px 16px}
.pub10 .kk-soverlay.open{display:flex}
.pub10 .kk-soverlay .sfield{flex:1;display:flex;align-items:center;gap:9px;border:1.5px solid #D8E3F5;border-radius:999px;padding:10px 16px;color:var(--kk-mut);min-width:0}
.pub10 .kk-soverlay .sfield svg{color:var(--kk-blue);flex:none}
.pub10 .kk-soverlay input{border:0;outline:0;background:transparent;flex:1;min-width:0;font:inherit;font-size:14.5px;color:var(--kk-ink)}
@media(min-width:1024px){.pub10 .kk-soverlay{display:none!important}}
/* --- Tab bar mobile + FAB desktop --- */
.pub10 .kk-tabbar{position:fixed;left:0;right:0;bottom:0;background:#fff;border-top:1px solid var(--kk-border);display:grid;grid-template-columns:repeat(5,1fr);z-index:60;padding:6px 4px calc(6px + env(safe-area-inset-bottom))}
.pub10 .kk-tabbar a,.pub10 .kk-tabbar button{display:flex;flex-direction:column;align-items:center;gap:2px;font-size:11px;font-weight:600;color:#7A8DB0;padding-top:4px;font-family:inherit;background:none;border:0;cursor:pointer;position:relative}
.pub10 .kk-tabbar .cbadge{position:absolute;top:0;right:calc(50% - 20px);min-width:17px;height:17px;padding:0 4px;border-radius:999px;background:var(--kk-red);color:#fff;font-size:10px;font-weight:800;display:inline-flex;align-items:center;justify-content:center}
.pub10 .kk-tabbar .mid .fab{position:absolute;top:-26px;left:50%;transform:translateX(-50%);width:52px;height:52px;border-radius:50%;background:linear-gradient(140deg,#F97316,#EF4444);display:grid;place-items:center;color:#fff;box-shadow:0 8px 20px rgba(239,68,68,.45);border:3px solid #fff}
.pub10 .kk-tabbar .mid .flabel{margin-top:28px;color:var(--kk-red);font-weight:800}
@media(min-width:1024px){.pub10 .kk-tabbar{display:none}}
.pub10 .kk-fab{display:none}
@media(min-width:1024px){.pub10 .kk-fab{display:inline-flex;position:fixed;right:22px;bottom:22px;z-index:60;align-items:center;gap:9px;background:var(--kk-grad);color:#fff;font-weight:800;font-size:14px;padding:12px 18px;border-radius:999px;box-shadow:0 12px 26px rgba(11,139,212,.4)}}
/* --- Hero trang chủ --- */
.pub10 .kk-hero{display:grid;gap:12px;margin:14px 0 16px}
.pub10 .kk-hero-main{position:relative;border-radius:22px;overflow:hidden;background:linear-gradient(120deg,#0B8BD4,#0CA691 60%,#0B8BD4);color:#fff;padding:26px 22px;min-height:210px}
.pub10 .kk-hero-main .kick{display:inline-flex;gap:6px;align-items:center;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.35);font-size:11.5px;font-weight:700;padding:5px 11px;border-radius:999px;letter-spacing:.4px}
.pub10 .kk-hero-main h2{font-size:37px;font-weight:900;line-height:1.04;margin:12px 0 4px;text-transform:uppercase;letter-spacing:.2px;color:#fff}
.pub10 .kk-hero-main h2 .y{color:var(--kk-yellow)}
.pub10 .kk-hero-main p{font-size:14px;opacity:.92;max-width:300px;line-height:1.55}
.pub10 .kk-hero-main .cta{display:inline-flex;align-items:center;gap:8px;background:#101828;color:#fff;font-weight:700;font-size:14px;padding:11px 20px;border-radius:999px;margin-top:16px}
.pub10 .kk-hero-main .burst{position:absolute;right:14px;top:16px;background:var(--kk-yellow);color:#111;font-weight:900;font-size:12px;text-align:center;padding:10px 12px;border-radius:14px;transform:rotate(6deg);box-shadow:3px 3px 0 rgba(0,0,0,.85);line-height:1.15;z-index:2}
.pub10 .kk-hero-main .burst b{font-size:19px;display:block}
.pub10 .kk-hero-main .rocket{position:absolute;right:-8px;bottom:-16px;width:150px;height:150px;opacity:.28;color:#fff}
@media(min-width:1024px){
  /* Hero dự phòng = 1 KHUNG NGANG trọn bề ngang (cột banner nhỏ
     kk-hero-side/kk-mini ĐÃ GỠ — Tín lệnh 2026-12-04 20:07). */
  .pub10 .kk-hero{gap:14px;margin-top:20px}
  .pub10 .kk-hero-main{min-height:340px;padding:38px 36px}
  .pub10 .kk-hero-main h2{font-size:56px}
  .pub10 .kk-hero-main p{font-size:16px;max-width:420px}
  .pub10 .kk-hero-main .burst{font-size:14px;padding:14px 16px}
  .pub10 .kk-hero-main .burst b{font-size:26px}
  .pub10 .kk-hero-main .rocket{width:230px;height:230px}
}
/* --- Thẻ intro --- */
.pub10 .kk-intro{background:#fff;border-radius:20px;box-shadow:var(--kk-shadow);padding:15px 16px 15px 20px;position:relative;overflow:hidden;margin-bottom:16px}
.pub10 .kk-intro:before{content:"";position:absolute;left:0;top:0;bottom:0;width:5px;background:var(--kk-grad)}
.pub10 .kk-intro h1{font-size:19px;font-weight:800;color:var(--kk-navy);line-height:1.28}
.pub10 .kk-intro h1 .g{background:var(--kk-grad);-webkit-background-clip:text;background-clip:text;color:transparent}
.pub10 .kk-intro p{color:var(--kk-mut);font-size:13px;margin-top:4px;line-height:1.5}
.pub10 .kk-pills{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:12px}
.pub10 .kk-pill{display:flex;align-items:center;justify-content:center;gap:8px;background:var(--kk-tint);color:var(--kk-blue-d);font-weight:700;font-size:13.5px;padding:10px 12px;border-radius:999px}
@media(min-width:1024px){
  .pub10 .kk-intro{display:grid;grid-template-columns:1.6fr 1fr;gap:26px;align-items:center;padding:18px 24px 18px 28px}
  .pub10 .kk-intro h1{font-size:23px}
  .pub10 .kk-intro p{font-size:14px}
  .pub10 .kk-pills{margin-top:0;grid-template-columns:1fr}
}
/* --- Band kem viền đen (Boost / Flash Sale) --- */
.pub10 .kk-band{background:var(--kk-cream);border:2px solid #141414;border-radius:22px;box-shadow:5px 5px 0 #141414;padding:18px 16px 20px;margin-bottom:26px;position:relative;overflow:hidden}
.pub10 .kk-band .bhead{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.pub10 .kk-band .bolt{width:40px;height:40px;border-radius:11px;background:var(--kk-yellow);border:2px solid #141414;display:grid;place-items:center;color:#141414;flex:none}
.pub10 .kk-band h2{font-size:27px;font-weight:900;letter-spacing:.2px;color:#141414;text-transform:uppercase}
.pub10 .kk-band h2 .g{background:var(--kk-grad);-webkit-background-clip:text;background-clip:text;color:transparent}
.pub10 .kk-band .tag{margin-left:auto;background:var(--kk-yellow);border:2px solid #141414;border-radius:9px;font-weight:900;font-size:12.5px;padding:5px 11px;box-shadow:2.5px 2.5px 0 #141414}
.pub10 .kk-band .price-line{margin-top:12px;font-weight:600;font-size:15px;color:#3F3F46;line-height:1.55}
.pub10 .kk-band .price-line .hl{background:var(--kk-yellow);font-weight:900;padding:2px 9px;border-radius:7px;color:#141414}
.pub10 .kk-band .checks{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.pub10 .kk-band .checks span{display:inline-flex;align-items:center;gap:6px;background:#fff;border:1.5px solid #141414;border-radius:999px;font-size:12.5px;font-weight:700;padding:6px 12px;color:#141414}
.pub10 .kk-band .checks svg{color:var(--kk-green)}
.pub10 .kk-band .bfoot{display:flex;align-items:center;gap:12px;margin-top:18px;flex-wrap:wrap}
.pub10 .kk-band .bbtn{display:inline-flex;align-items:center;gap:6px;background:transparent;color:#141414;font-weight:700;font-size:14px;padding:8px 15px;border-radius:999px;border:1.5px solid rgba(20,20,20,.55)}
/* Nút "Xem tất cả" kiểu TRONG SUỐT (Tín lệnh 2026-12-04
 * 14:52 — bỏ nút đặc bị chê xấu): nền trong suốt, chữ + mũi
 * tên, viền mảnh tinh tế; dùng ở mục Nổi bật + các mục có
 * nút xem tất cả trên trang chủ. */
.pub10 .kk-viewall{display:inline-flex;align-items:center;gap:6px;background:transparent;color:var(--kk-navy);font-weight:700;font-size:14px;padding:8px 15px;border-radius:999px;border:1px solid #C9D6EA;text-decoration:none}
.pub10 .kk-viewall svg{width:15px;height:15px}
.pub10 .kk-band .bnote{font-size:12.5px;font-weight:700;color:#92400E;background:#FEF3C7;border:1.5px dashed #D97706;padding:7px 12px;border-radius:999px}
@media(min-width:1024px){.pub10 .kk-band{padding:24px 28px 26px}.pub10 .kk-band h2{font-size:36px}}
/* --- Hero BANNER tải lên (/tinklh/banner): ảnh TRỌN tỉ lệ
 * gốc (width 100% + height auto), không crop; chấm chuyển
 * banner nổi trên ảnh. --- */
.pub10 .kk-hero-bn{position:relative;margin-bottom:26px;border-radius:20px;overflow:hidden;box-shadow:0 10px 28px rgba(15,42,107,.14);background:#EAF0FA}
.pub10 .kk-hero-bn a{display:block}
.pub10 .kk-bnimg{display:block;width:100%;height:auto}
.pub10 .kk-bndots{position:absolute;left:0;right:0;bottom:10px;display:flex;justify-content:center;gap:6px}
.pub10 .kk-bndots button{width:22px;height:6px;border-radius:99px;border:0;background:rgba(255,255,255,.55);box-shadow:0 1px 4px rgba(0,0,0,.35);cursor:pointer;padding:0}
.pub10 .kk-bndots button.on{background:#fff;width:34px}
.pub10 .kk-bnnav{position:absolute;top:50%;transform:translateY(-50%);width:40px;height:40px;border-radius:50%;border:0;background:rgba(255,255,255,.92);color:#0F2A6B;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 4px 14px rgba(15,42,107,.28);z-index:3;padding:0}
.pub10 .kk-bnnav:hover{background:#fff}
.pub10 .kk-bnnav.prev{left:12px}
.pub10 .kk-bnnav.next{right:12px}
@media(max-width:640px){.pub10 .kk-bnnav{width:34px;height:34px}.pub10 .kk-bnnav.prev{left:8px}.pub10 .kk-bnnav.next{right:8px}}
.pub10 .kk-band h2 .r{color:var(--kk-red)}
.pub10 .kk-band .bcount{font-weight:800;font-size:15px;color:#141414}
.pub10 .kk-band .bcount b{font-variant-numeric:tabular-nums}
/* --- Tiêu đề mục + band tối + stats + explore + steps --- */
.pub10 .kk-sec-head{display:flex;align-items:center;gap:14px;margin:6px 0 4px}
.pub10 .kk-sec-head h2{font-size:22px;font-weight:800;color:var(--kk-blue);white-space:nowrap}
.pub10 .kk-sec-head .line{flex:1;height:1.5px;background:#D8E3F5}
.pub10 .kk-sec-sub{color:var(--kk-mut);font-size:13.5px;margin-bottom:14px;line-height:1.55}
@media(min-width:1024px){.pub10 .kk-sec-head h2{font-size:26px}}
.pub10 .kk-darkband{background:linear-gradient(140deg,#0B1B3A,#12295B);border-radius:22px;padding:20px 16px 22px;margin:26px 0 30px;color:#fff;overflow:hidden}
.pub10 .kk-darkband h2{font-size:21px;font-weight:800;color:#fff}
.pub10 .kk-darkband>p{color:#B9C8EA;font-size:13.5px;margin-top:4px;line-height:1.55}
.pub10 .kk-cols{display:flex;gap:12px;overflow-x:auto;padding:14px 2px 4px;scrollbar-width:none}
.pub10 .kk-cols::-webkit-scrollbar{display:none}
.pub10 .kk-col{flex:0 0 148px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:16px;overflow:hidden;color:#fff}
.pub10 .kk-col .cv{height:92px;position:relative;overflow:hidden;background:rgba(255,255,255,.05)}
.pub10 .kk-col .cv img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.pub10 .kk-col .cn{padding:10px 12px}
.pub10 .kk-col .cn b{font-size:13.5px;display:block;line-height:1.3;color:#fff}
.pub10 .kk-col .cn span{font-size:12px;color:#9FB4E2;font-weight:600}
@media(min-width:1024px){.pub10 .kk-col{flex:1}.pub10 .kk-darkband{padding:26px 28px}}
.pub10 .kk-stats{background:#fff;border-radius:20px;box-shadow:var(--kk-shadow);padding:20px 16px;display:grid;grid-template-columns:1fr 1fr;gap:18px 10px;margin-bottom:30px;text-align:center}
.pub10 .kk-stats .n{font-size:24px;font-weight:900;color:var(--kk-navy)}
.pub10 .kk-stats .n .g{background:var(--kk-grad);-webkit-background-clip:text;background-clip:text;color:transparent}
.pub10 .kk-stats small{color:var(--kk-mut);font-weight:600;font-size:12.5px;display:block;margin-top:2px}
@media(min-width:1024px){.pub10 .kk-stats{grid-template-columns:repeat(4,1fr);padding:26px}.pub10 .kk-stats .n{font-size:30px}}
.pub10 .kk-explore{display:grid;gap:18px;margin-bottom:30px}
.pub10 .kk-explore .txt p{color:var(--kk-mut);font-size:14px;margin-top:6px;line-height:1.6}
.pub10 .kk-checks{list-style:none;margin-top:14px;display:grid;gap:9px}
.pub10 .kk-checks li{display:flex;gap:9px;align-items:flex-start;font-weight:600;font-size:14px;color:var(--kk-ink)}
.pub10 .kk-checks svg{color:var(--kk-green);flex:none;margin-top:1px}
.pub10 .kk-gbtn{display:inline-flex;align-items:center;gap:8px;background:var(--kk-grad);color:#fff;font-weight:800;padding:12px 22px;border-radius:12px;margin-top:18px;font-size:14.5px}
.pub10 .kk-profile{background:#1E1F22;border-radius:20px;padding:18px;color:#DBDEE1;box-shadow:var(--kk-shadow)}
.pub10 .kk-profile .banner{height:64px;border-radius:12px;background:linear-gradient(120deg,#7C3AED,#EC4899,#F59E0B)}
.pub10 .kk-profile .row{display:flex;gap:12px;align-items:center;margin-top:-22px;padding:0 8px}
.pub10 .kk-profile .ava{width:64px;height:64px;border-radius:50%;background:#5865F2;border:4px solid #1E1F22;display:grid;place-items:center;color:#fff}
.pub10 .kk-profile .nm{font-weight:800;color:#fff;font-size:16px;margin-top:24px}
.pub10 .kk-profile .tagline2{font-size:12.5px;color:#B5BAC1}
.pub10 .kk-profile .plate{margin-top:12px;background:#2B2D31;border-radius:10px;padding:9px 12px;font-size:12.5px;display:flex;justify-content:space-between;gap:10px}
.pub10 .kk-profile .plate b{color:#F0B232;white-space:nowrap}
@media(min-width:1024px){.pub10 .kk-explore{grid-template-columns:1.1fr .9fr;align-items:center}}
.pub10 .kk-steps{display:grid;gap:12px;margin-bottom:30px}
.pub10 .kk-step{background:#fff;border:1px solid var(--kk-border);border-radius:18px;padding:18px;box-shadow:0 4px 16px rgba(15,42,107,.05)}
.pub10 .kk-step .num{width:38px;height:38px;border-radius:50%;background:var(--kk-grad);color:#fff;font-weight:900;display:grid;place-items:center;font-size:16px;margin-bottom:10px}
.pub10 .kk-step h3{font-size:16px;font-weight:800;color:var(--kk-navy)}
.pub10 .kk-step p{color:var(--kk-mut);font-size:13.5px;margin-top:4px;line-height:1.55}
@media(min-width:1024px){.pub10 .kk-steps{grid-template-columns:repeat(3,1fr)}}
/* --- THẺ kk dùng chung (liên quan / bộ sưu tập / deal flash):
   đúng khuôn vòng 7 — bìa flush 16/8.6 + tag giao hàng dưới–trái
   + thân 3 dòng (Tên slot 2 dòng · Giá từ · ★|Đã bán), grid
   stretch cho mọi thẻ cùng hàng bằng chiều cao. --- */
.pub10 .kk-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:stretch}
@media(min-width:1024px){.pub10 .kk-grid{grid-template-columns:repeat(4,1fr);gap:18px}}
/* Hàng KÉO NGANG của mục ĐÃ XEM (Tín lệnh 2026-12-05 15:28):
   1 hàng thẻ cuộn ngang — thẻ khoá cứng bề ngang ĐÚNG bằng
   cột lưới .kk-grid ở từng breakpoint (mobile 2 cột gap 12,
   desktop 4 cột gap 18) để thẻ 2 mục khớp kích thước tuyệt
   đối; ẩn thanh cuộn, snap nhẹ theo thẻ, kéo chuột trên
   desktop qua handler ở ViewedSection (mobile vuốt gốc). */
.pub10 .kk-hscroll{display:flex;gap:12px;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x proximity;padding:2px 2px 10px;scrollbar-width:none;-webkit-overflow-scrolling:touch;cursor:grab}
.pub10 .kk-hscroll::-webkit-scrollbar{display:none}
.pub10 .kk-hscroll:active{cursor:grabbing}
.pub10 .kk-hscroll .kk-card{flex:0 0 calc((100% - 12px)/2);scroll-snap-align:start}
@media(min-width:1024px){.pub10 .kk-hscroll{gap:18px}.pub10 .kk-hscroll .kk-card{flex-basis:calc((100% - 54px)/4)}}
.pub10 .kk-grid.c3{grid-template-columns:1fr 1fr}
@media(min-width:1024px){.pub10 .kk-grid.c3{grid-template-columns:repeat(3,1fr)}}
.pub10 .kk-card{position:relative;display:flex;flex-direction:column;height:100%;min-width:0;background:#fff;border:1px solid #E7EDF2;border-radius:14px;box-shadow:0 1px 2px rgba(19,26,34,.04);overflow:hidden;text-align:left;color:inherit;cursor:pointer}
.pub10 .kk-card:hover{box-shadow:0 6px 18px rgba(19,26,34,.10)}
.pub10 .kk-cover{position:relative;aspect-ratio:16/8.6;background:#EDF1F5;overflow:hidden;flex:none}
.pub10 .kk-cover svg.scene{position:absolute;inset:0;width:100%;height:100%}
.pub10 .kk-cover img.kk-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.pub10 .kk-oos{position:absolute;top:8px;left:8px;z-index:4;background:rgba(18,18,22,.88);color:#fff;font-size:10px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;padding:4px 8px;border-radius:999px;white-space:nowrap}
.pub10 .kk-pin{position:absolute;top:8px;right:8px;z-index:4;background:#fff;color:#8A6D1F;font-size:10px;font-weight:800;letter-spacing:.07em;padding:4px 8px;border-radius:999px;box-shadow:0 3px 8px rgba(19,26,34,.18);display:inline-flex;align-items:center;gap:4px}
.pub10 .kk-dlv{position:absolute;bottom:8px;left:8px;z-index:4;display:inline-flex;align-items:center;gap:4px;background:rgba(18,18,22,.88);color:#fff;font-size:10px;font-weight:700;padding:4px 8px;border-radius:999px;white-space:nowrap;max-width:calc(100% - 16px)}
/* Tag giao hàng pill đơn phải vừa ĐÚNG 1 HÀNG ở thẻ kk mobile
   hẹp nhất (sửa cùng đợt gộp pill web-shop-v10 2026-12-05):
   bản chữ dài "Giao thủ công · Tối đa 24 giờ" rộng tự nhiên
   175px > 156px khả dụng trên bìa 172px nên bị bìa overflow
   cắt mất chữ — thu cỡ chữ/padding theo bề ngang màn hình. */
@media(max-width:640px){.pub10 .kk-dlv{font-size:8.5px;padding:3px 6px;gap:3px}}
@media(max-width:370px){.pub10 .kk-dlv{font-size:8px;padding:3px 5px;gap:2px}.pub10 .kk-dlv svg{width:10px;height:10px}}
.pub10 .kk-pill svg{width:19px;height:19px;flex:none}
.pub10 .kk-cbody{padding:10px 10px 12px;display:flex;flex-direction:column;flex:1}
.pub10 .kk-name{font-size:13.5px;font-weight:700;line-height:1.32;color:#131A22;min-height:36px}
.pub10 .kk-price{display:flex;align-items:baseline;gap:5px;margin-top:5px}
.pub10 .kk-price .pf{font-size:11.5px;color:#5B6B7A;font-weight:600}
.pub10 .kk-price b{font-size:15px;font-weight:800;color:#131A22;letter-spacing:-.01em}
.pub10 .kk-rate{display:flex;align-items:center;gap:3px;font-size:9.5px;color:#5B6B7A;font-weight:600;margin-top:4px;white-space:nowrap}
.pub10 .kk-rate .star{color:#F5A301;flex:none;display:inline-flex}
.pub10 .kk-rate .sep{color:#C3CEDA;font-weight:400}
/* --- Footer navy --- */
.pub10 footer.kk-footer{background:#0A1730;color:#C4D2EE;padding:0;margin-top:56px;border-top:0}
.pub10 .kk-fgrid{display:grid;gap:26px;padding:34px 0 26px}
.pub10 .kk-fbrand .logoimg{height:38px}
.pub10 .kk-fbrand p{font-size:13px;color:#8FA5CC;margin-top:8px;max-width:300px;line-height:1.6}
.pub10 .kk-fbrand .socials{margin-top:14px}
.pub10 .kk-fbrand .socials a{background:transparent;border-color:#2A3F6B;color:#C4D2EE}
.pub10 footer.kk-footer .fcol h4{color:#fff;font-size:13px;letter-spacing:1.4px;text-transform:uppercase;margin-bottom:12px;font-weight:800}
.pub10 footer.kk-footer .fcol a{display:block;font-size:14px;color:#C4D2EE;padding:4px 0;font-weight:500}
.pub10 footer.kk-footer .fcol a:hover{color:#fff}
.pub10 .kk-payrow{display:flex;gap:8px;flex-wrap:wrap}
.pub10 .kk-payrow span{border:1px solid #2A3F6B;border-radius:999px;padding:6px 13px;font-size:12.5px;font-weight:700;color:#DCE7FB}
.pub10 .kk-fbot{border-top:1px solid #1D2F52;padding:16px;text-align:center;font-size:12.5px;color:#8FA5CC}
.pub10 .kk-fsupport{font-size:13px;line-height:1.65;color:#C7D5F2;padding:2px 0 16px;margin:0}
.pub10 .kk-fsupport a{color:#fff;font-weight:800;overflow-wrap:anywhere}
.pub10 .kk-fbot a{color:#C4D2EE;font-weight:600}
.pub10 .kk-fbot a:hover{color:#fff}
.pub10 .kk-fbot .devname{color:#7DD3FC}
@media(min-width:1024px){.pub10 .kk-fgrid{grid-template-columns:1.4fr 1fr 1fr 1fr}}
/* --- Trang chi tiết kiểu mẫu --- */
.pub10 .dt-crumbs{font-size:14.5px;margin:4px 2px 14px}
.pub10 .dt-crumbs .sep{margin:0 2px}
.pub10 .kk-detail{display:grid;gap:16px}
.pub10 .kk-detail>.kk-notes{margin-top:0}
.pub10 .kk-framed .kk-dcol-desc>section{margin-top:0!important}
/* Khung kk-framed = 2 CỘT ĐỘC LẬP .kk-dcol-left /
   .kk-dcol-right (Tín lệnh 2026-12-04 21:34): MOBILE 2
   wrapper là display:contents, các khối con thành flex
   item của section và xếp bằng order: bìa -> khối tên ->
   giới thiệu -> thông tin gói (khi có) -> panel mua ->
   lưu ý (giữ chốt 14:50; card thông tin gói thêm
   2026-12-05 nằm giữa giới thiệu và panel mua);
   DESKTOP 2 wrapper thành 2 cột thật chảy dọc độc lập
   (block @media 1024 bên dưới) nên panel mua SÁT ngay
   dưới khối tên, không còn bị đỉnh hàng lưới (đáy bìa)
   ghim xuống như lưới area cũ (trống 126–240px). */
.pub10 .kk-detail.kk-framed{display:flex;flex-direction:column}
.pub10 .kk-framed .kk-dcol-left,.pub10 .kk-framed .kk-dcol-right{display:contents}
.pub10 .kk-framed .kk-dcol-cover{order:1}
.pub10 .kk-framed .kk-dcol-head{order:2}
.pub10 .kk-framed .kk-dcol-desc{order:3}
.pub10 .kk-framed .kk-dcol-plan{order:4}
.pub10 .kk-framed .kk-dcol-buy{order:5}
.pub10 .kk-framed .kk-notes{order:6;margin-top:0}
@media(min-width:1024px){.pub10 .kk-detail{grid-template-columns:460px minmax(0,1fr);gap:28px;align-items:start}
/* CHỈ khung kk-framed (KkDetailFrame + boost hub tự
   render): section là lưới 2 cột (460px + 1fr) chứa ĐÚNG
   2 wrapper; mỗi wrapper là flex cột chảy dọc ĐỘC LẬP:
   CỘT TRÁI (.kk-dcol-left) = bìa -> GIỚI THIỆU (DescCard)
   -> LƯU Ý, khoảng 28px; CỘT PHẢI (.kk-dcol-right) =
   khối tên -> PANEL MUA, khoảng 20px. Tín chốt
   2026-12-04 21:18 (dưới bìa là GIỚI THIỆU) + 21:34
   (panel mua SÁT dưới khối tên): lưới area cũ dùng
   chung hàng ngang 2 cột nên đỉnh panel bị ghim theo
   đáy bìa (bìa 247–318px trong khi khối tên chỉ
   104–149px) — đo live trống 172px (Boost), 240px
   (Decor), 126px (CapCut có gói). Trang bộ sưu tập
   (kk-detail KHÔNG kk-framed) giữ lưới 2 cột cũ. */
.pub10 .kk-detail.kk-framed{display:grid;grid-template-columns:460px minmax(0,1fr);gap:28px;align-items:start}
.pub10 .kk-framed .kk-dcol-left{display:flex;flex-direction:column;gap:28px;min-width:0}
.pub10 .kk-framed .kk-dcol-right{display:flex;flex-direction:column;gap:20px;min-width:0}
.pub10 .kk-framed .kk-dcol-left>*,.pub10 .kk-framed .kk-dcol-right>*{min-width:0}}
.pub10 .kk-dcover{position:relative;border-radius:22px;overflow:hidden;background:#EDF1F5;aspect-ratio:4/3;border:1px solid var(--kk-border)}
@media(min-width:1024px){.pub10 .kk-dcover{aspect-ratio:1/1}}
.pub10 .kk-dcover svg.scene{position:absolute;inset:0;width:100%;height:100%}
.pub10 .kk-dcover img.dtimg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.pub10 .kk-dcover .badge{position:absolute;left:12px;top:12px;background:var(--kk-blue);color:#fff;font-weight:800;font-size:12.5px;padding:6px 13px;border-radius:999px;z-index:3}
.pub10 .kk-dcover .wm{position:absolute;right:12px;top:12px;background:#fff;border-radius:10px;padding:5px 9px;z-index:3;line-height:0}
.pub10 .kk-dcover .wm img{height:18px;width:auto}
.pub10 .kk-dtitle{font-size:24px;font-weight:900;color:var(--kk-ink);line-height:1.3;letter-spacing:-.01em}
@media(min-width:1024px){.pub10 .kk-dtitle{font-size:28px}}
.pub10 .kk-drate{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;font-size:13.5px;color:var(--kk-ink)}
.pub10 .kk-drate .hstars{position:relative;display:inline-block;color:#E3E8EE;font-size:15px;letter-spacing:1.5px;line-height:1}
.pub10 .kk-drate .hstars i{position:absolute;top:0;left:0;overflow:hidden;color:#F5A301;font-style:normal;white-space:nowrap;letter-spacing:1.5px}
.pub10 .kk-drate .sold{color:var(--kk-mut);font-weight:600}
.pub10 .kk-drate .pillst{font-weight:700;font-size:12px;padding:4px 10px;border-radius:999px}
.pub10 .kk-drate .pillst.in{background:#E7F8F1;color:#0B7A55}
.pub10 .kk-drate .pillst.out{background:#FDECEA;color:#B3261E}
.pub10 .kk-drate .pillst.paused{background:#FEF3E2;color:#B54708}
.pub10 .kk-drate .pillst.contact{background:#EAF1FE;color:#2563EB}
.pub10 .kk-pricerow{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:10px}
.pub10 .kk-pricerow .p{font-size:32px;font-weight:900;color:var(--kk-red);line-height:1.1}
.pub10 .kk-pricerow .save{border:1.5px solid var(--kk-green);color:#0B7A55;font-weight:700;font-size:12.5px;padding:5px 11px;border-radius:999px}
.pub10 .kk-planlist{scrollbar-width:thin;scrollbar-color:#C3D2EA transparent}
.pub10 .kk-planlist::-webkit-scrollbar{width:6px}
.pub10 .kk-planlist::-webkit-scrollbar-thumb{background:#C3D2EA;border-radius:99px}
.pub10 .kk-planlist>button:first-child{border-top-left-radius:11px;border-top-right-radius:11px}
.pub10 .kk-planlist>button:last-child{border-bottom-left-radius:11px;border-bottom-right-radius:11px}
.pub10 .kk-flashbar{margin-top:14px;border:2px solid #141414;border-radius:16px;overflow:hidden;box-shadow:4px 4px 0 #141414}
.pub10 .kk-flashbar .fb-top{background:linear-gradient(92deg,#D90429,#E8262E);color:#fff;padding:12px 16px 10px}
.pub10 .kk-flashbar .fb-line{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.pub10 .kk-flashbar .fb-name{font-weight:900;font-style:italic;font-size:19px;letter-spacing:.4px;display:inline-flex;align-items:center;gap:7px}
.pub10 .kk-flashbar .fb-name svg{color:var(--kk-yellow)}
.pub10 .kk-flashbar .fb-pill{background:var(--kk-yellow);color:#141414;font-weight:900;font-size:12.5px;padding:5px 12px;border-radius:999px;border:1.5px solid #141414}
.pub10 .kk-flashbar .fb-count{margin-top:7px;font-size:14.5px;font-weight:600}
.pub10 .kk-flashbar .fb-count b{font-size:17px;font-weight:900}
.pub10 .kk-flashbar .fb-strip{background:#FFF3D6;color:#7C4A03;padding:9px 16px;display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700}
.pub10 .kk-flashbar .fb-strip .r{margin-left:auto;color:#0B7A55;white-space:nowrap}
.pub10 .kk-notes{margin-top:18px;background:#FFFBEB;border:1.5px solid #FDE9C0;border-left:5px solid #F59E0B;border-radius:16px;padding:16px 18px}
.pub10 .kk-notes h3{color:#92400E;font-size:15.5px;font-weight:900;letter-spacing:.3px;display:flex;align-items:center;gap:8px;margin-bottom:12px}
.pub10 .kk-notes h3 svg{color:#F59E0B}
.pub10 .kk-notes ul{list-style:none;display:grid;gap:12px}
.pub10 .kk-notes li{display:flex;gap:10px;font-size:14px;align-items:flex-start;line-height:1.55;color:var(--kk-ink)}
.pub10 .kk-notes li svg{flex:none;margin-top:1px}
.pub10 .kk-desc{margin-top:22px}
.pub10 .kk-toc{display:inline-flex;align-items:center;gap:9px;background:#fff;border:1px solid var(--kk-border);border-radius:999px;padding:9px 16px;font-weight:700;font-size:13.5px;color:var(--kk-navy);box-shadow:var(--kk-shadow)}
.pub10 .kk-toc svg{color:var(--kk-blue)}
.pub10 .kk-toc span{color:var(--kk-mut);font-weight:600}
.pub10 .kk-dhead{border-left:4px solid var(--kk-blue);padding-left:12px;font-size:20px;font-weight:900;color:var(--kk-ink);margin:20px 0 10px;line-height:1.35}
.pub10 .kk-desc p{font-size:14.5px;color:#33456B;margin-bottom:10px;line-height:1.65;white-space:pre-line}
.pub10 .kk-ptable{width:100%;border-collapse:separate;border-spacing:0;background:#fff;border:1px solid var(--kk-border);border-radius:14px;overflow:hidden;margin-top:12px}
.pub10 .kk-ptable th{background:#0F2A6B;color:#fff;text-align:left;font-size:13.5px;padding:11px 14px}
.pub10 .kk-ptable th:last-child,.pub10 .kk-ptable td:last-child{text-align:right}
.pub10 .kk-ptable td{padding:12px 14px;font-size:14px;border-top:1px solid var(--kk-border);font-weight:600;color:var(--kk-ink)}
.pub10 .kk-ptable td.pr{color:var(--kk-red);font-weight:900;white-space:nowrap}
.pub10 .kk-ptable .pick{background:var(--kk-btn);color:#fff;font-weight:700;font-size:12px;padding:4px 12px;border-radius:999px;margin-left:8px;vertical-align:1px}
.pub10 .kk-ptable tr.on td{background:var(--kk-tint)}
.pub10 .kk-scope{margin-top:14px;background:#FFFDF5;border:1.5px solid #F5D90A;border-radius:14px;padding:14px 16px;font-size:13.5px;color:#5B4A08;line-height:1.6}
.pub10 .kk-scope b{color:#7C4A03}
/* --- Trang Flash Sale --- */
.pub10 .kk-salehead{background:var(--kk-cream);border:2px solid #141414;border-radius:22px;box-shadow:5px 5px 0 #141414;padding:18px 16px 20px;margin-bottom:20px;position:relative;overflow:hidden}
.pub10 .kk-salehead .row1{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.pub10 .kk-salehead .bolt{width:42px;height:42px;border-radius:11px;background:var(--kk-yellow);border:2px solid #141414;display:grid;place-items:center;color:#141414;flex:none}
.pub10 .kk-salehead h1{font-size:29px;font-weight:900;letter-spacing:.2px;color:#141414;text-transform:uppercase}
.pub10 .kk-salehead h1 .r{color:var(--kk-red)}
.pub10 .kk-salehead .tag{margin-left:auto;background:var(--kk-yellow);border:2px solid #141414;border-radius:9px;font-weight:900;font-size:12.5px;padding:5px 11px;box-shadow:2.5px 2.5px 0 #141414}
.pub10 .kk-salehead p{margin-top:10px;font-weight:600;font-size:14.5px;color:#3F3F46;line-height:1.55}
.pub10 .kk-salehead p .hl{background:var(--kk-yellow);font-weight:900;padding:2px 9px;border-radius:7px;color:#141414}
.pub10 .kk-count{display:flex;align-items:center;gap:8px;margin-top:16px;flex-wrap:wrap}
.pub10 .kk-count .row{display:flex;align-items:center;gap:6px}
.pub10 .kk-count .row .box{flex:none}
.pub10 .kk-count .lbl{font-weight:800;font-size:13.5px;color:#141414;text-transform:uppercase;letter-spacing:.4px}
.pub10 .kk-count .box{background:#141414;color:#fff;border-radius:10px;min-width:52px;text-align:center;padding:7px 4px 5px}
.pub10 .kk-count .box b{font-size:20px;font-weight:900;display:block;line-height:1}
.pub10 .kk-count .box small{font-size:9.5px;font-weight:700;letter-spacing:1px;color:#FDE68A;display:block;margin-top:2px}
.pub10 .kk-count .sep{font-weight:900;font-size:18px;color:#141414}
.pub10 .kk-count .note{margin-left:auto;font-size:12.5px;font-weight:700;color:#92400E;background:#FEF3C7;border:1.5px dashed #D97706;padding:6px 12px;border-radius:999px}
@media(min-width:1024px){.pub10 .kk-salehead{padding:24px 28px 26px}.pub10 .kk-salehead h1{font-size:38px}}
.pub10 .kk-deal .kk-cover{aspect-ratio:1/.92;background:#F2F7FF}
.pub10 .kk-deal .badge{position:absolute;left:10px;top:10px;background:linear-gradient(180deg,var(--kk-red2),var(--kk-red));color:#fff;font-weight:800;font-size:12px;padding:5px 11px;border-radius:999px;box-shadow:0 6px 14px rgba(232,38,46,.35);z-index:3}
.pub10 .kk-deal .badge.dark{background:#141414;box-shadow:0 6px 14px rgba(0,0,0,.3)}
.pub10 .kk-deal .kk-name{font-size:15.5px;font-weight:800;color:var(--kk-navy);min-height:0}
.pub10 .kk-dealprice{color:var(--kk-red);font-weight:900;font-size:16.5px;margin-top:2px}
.pub10 .kk-dealprice small{color:var(--kk-mut);font-weight:600;font-size:12px}
.pub10 .kk-dealprice s{color:var(--kk-mut);font-weight:600;font-size:13px;margin-left:6px}
.pub10 .kk-detailbtn{margin:10px auto 2px;align-self:center;display:inline-flex;align-items:center;justify-content:center;background:#fff;color:#0B8BD4;border:1.5px solid #0B8BD4;font-weight:700;font-size:13px;padding:8px 20px;border-radius:999px;white-space:nowrap}
.pub10 .kk-detailbtn.gray{background:#E8EDF5;color:#64748B;border-color:transparent}
.pub10 .kk-empty{background:#fff;border:1px solid var(--kk-border);border-radius:22px;padding:34px 22px;text-align:center;box-shadow:var(--kk-shadow)}
.pub10 .kk-empty h1{font-size:19px;font-weight:900;color:var(--kk-navy)}
.pub10 .kk-empty p{color:var(--kk-mut);font-size:14px;margin:8px auto 0;max-width:46ch;line-height:1.6}
.pub10 .kk-empty .homebtn{display:inline-flex;margin-top:16px;background:var(--kk-btn);color:#fff;font-weight:800;font-size:14px;padding:11px 20px;border-radius:999px}
/* Bìa chi tiết: svg.scene của PubCover + ảnh dtimg + khung
   trống phải phủ kín .kk-dcover như trong .dt-cover cũ. */
.pub10 .kk-dcover svg.scene{position:absolute;inset:0;width:100%;height:100%}
.pub10 .kk-dcover .cover-empty{position:absolute;inset:0;display:grid;place-items:center;background:linear-gradient(135deg,#0CA691,#0B8BD4)}
.pub10 .kk-dcover .cover-empty span{font-size:clamp(56px,9vw,104px);font-weight:900;color:rgba(255,255,255,.92)}
.pub10 .kk-cover svg.scene{position:absolute;inset:0;width:100%;height:100%}
.pub10 .kk-cover .cover-empty{position:absolute;inset:0;display:grid;place-items:center;background:#EDF1F5}
.pub10 .kk-cover .cover-empty span{font-size:44px;font-weight:900;color:#9FB2C8}
${STORE_DESIGN}
`;

// Loaded after the legacy public catalog rules on all three StoreChrome surfaces.
// Preserve the uploaded banners, transparent product media and transactional totals.
export const STORE_DESIGN = `
.pub10 {
  --shop-bg:#faf9f6;--shop-paper:#fff;--shop-color:#211d36;--shop-dim:#625d72;
  --shop-border:#e3dfe9;--shop-tint:#f0ebff;--shop-link:#5628c7;--shop-cta:#6237df;
  --kk-ink:var(--shop-color);--kk-blue:var(--shop-link);--kk-blue-d:var(--shop-link);
  --kk-btn:var(--shop-cta);--kk-btn-h:#4c21c0;--kk-tint:var(--shop-tint);
  --kk-mut:var(--shop-dim);--kk-border:var(--shop-border);--kk-grad:var(--shop-cta);
  --kk-yellow:#ffb693;--kk-cream:#fff1e7;--kk-shadow:0 3px 12px #211d3609;
  --coral:var(--shop-link);--line:var(--shop-border);--ink:var(--shop-color);
  --mut:var(--shop-dim);--ink2:var(--shop-color);--bg2:var(--shop-bg);--bg3:var(--shop-tint);
  background:var(--shop-bg);color:var(--shop-color);overflow-x:clip;min-height:100dvh;
}
.dark .pub10 {
  --shop-bg:#181625;--shop-paper:#252136;--shop-color:#f7f4ff;--shop-dim:#c6beda;
  --shop-border:#423b59;--shop-tint:#37304c;--shop-link:#c8b4ff;
}
.pub10 .wrap {max-width:1280px}
.pub10 :is(a,button,input,summary,select,textarea):focus-visible {
  outline:3px solid var(--shop-link);outline-offset:3px
}
.pub10 .kk-hrow .kk-search:focus-within {border-color:var(--shop-link);box-shadow:0 0 0 3px var(--shop-tint)}
.pub10 .kk-search input:focus-visible {outline-color:transparent;box-shadow:none}
.pub10 header {background:var(--shop-paper);backdrop-filter:none;-webkit-backdrop-filter:none}
.pub10 .kk-hrow .logo {min-width:0;flex-shrink:1}
.pub10 .kk-hrow .logocol {min-width:0}
.pub10 .kk-hrow .logoimg {max-width:100%;object-fit:contain;object-position:left center}
.dark .pub10 .kk-hrow .logo {background:#fff;border-radius:9px;padding-inline:4px}
.pub10 .kk-hrow :is(.kk-iconbtn,.kk-langbtn,.kk-cartbtn,.kk-catbtn,.kk-loginbtn) {
  min-height:42px;border-radius:11px;border-color:var(--shop-border);box-shadow:none
}
.pub10 .kk-hrow :is(.kk-iconbtn,.kk-langbtn,.kk-cartbtn,.kk-catbtn,.kk-navlinks a) {color:var(--shop-color)}
.pub10 .kk-hrow :is(.kk-cartbtn,.kk-langbtn) {background:var(--shop-paper)}
.pub10 .kk-hrow .kk-loginbtn {background:var(--shop-cta);color:#fff}
.pub10 .kk-hrow .kk-loginbtn:hover {background:var(--kk-btn-h);color:#fff}
.pub10 .kk-hrow :is(.kk-iconbtn,.kk-langbtn,.kk-cartbtn,.kk-catbtn):hover {background:var(--shop-tint);color:var(--shop-link)}
.pub10 .kk-hrow .kk-navlinks a:hover {color:var(--shop-link);text-decoration:underline;text-underline-offset:4px}
.pub10 .kk-macts .locpill,.pub10 .kk-hrow .kk-langbtn>svg,.pub10 .kk-macts .locpill svg {color:var(--shop-link)}
.pub10 .kk-hrow .locpill {background:var(--shop-tint);border:none;border-radius:10px;box-shadow:none}
.pub10 .kk-hrow .cbadge {background:var(--shop-cta);color:white;box-shadow:0 0 0 2px var(--shop-paper)}
.pub10 .kk-hrow .kk-search {
  display:flex;min-width:0;align-items:center;gap:10px;height:44px;padding:0 5px 0 14px;
  border:1px solid var(--shop-border);border-radius:11px;background:var(--shop-bg);color:var(--shop-dim)
}
.pub10 .kk-search input {flex:1;min-width:0;font:inherit;font-size:16px;color:var(--shop-color);background:transparent;border:0}
.pub10 .kk-search input::placeholder {color:var(--shop-dim);opacity:1}
.pub10 .kk-hrow .kk-search .kk-go {
  border-radius:8px;background:var(--shop-cta);color:#fff;font-size:13px;font-weight:650;
  min-height:34px;padding:0 12px;max-width:48%;overflow-wrap:anywhere
}
.pub10 .kk-hrow .kk-search .kk-go:hover {background:var(--kk-btn-h)}
.pub10 .kk-hrow .kk-avatar {background:#6237df;color:white}
.pub10 .kk-hrow .kk-utrig {box-shadow:none}
.pub10 .kk-hrow .kk-uname {max-width:104px;text-overflow:ellipsis;white-space:nowrap;overflow:hidden;color:var(--shop-color)}
.pub10 .kk-tabbar {grid-template-columns:repeat(4,minmax(0,1fr));background:var(--shop-paper)}
.pub10 .kk-tabbar :is(a,button) {min-height:46px;color:var(--shop-dim);font-size:11px;overflow-wrap:anywhere}
.pub10 .kk-tabbar .mid .fab {position:static;transform:none;width:auto;height:24px;border:none;box-shadow:none;background:none;color:var(--shop-link)}
.pub10 .kk-tabbar .mid .flabel {margin:0;color:var(--shop-link)}
.pub10 :is(.drawer,.locsheet,.kk-udd,.loctabs>button.on,.locsearch) {background:var(--shop-paper);color:var(--shop-color)}
.pub10 .drawer[aria-hidden=true] {visibility:hidden}
.pub10 button:is(.scrim,.locscrim) {width:100%;height:100%;cursor:default;padding:0;border:0}
.pub10 .drawer .dbody,.pub10 .loclist {overscroll-behavior:contain}
.pub10 .loclist .locitem {min-height:46px;color:var(--shop-color)}
.pub10 .loclist .locitem.on,.pub10 .loclist .locitem:hover {background:var(--shop-tint);color:var(--shop-link)}
.pub10 .locsheet .locsearch input {font-size:16px;color:var(--shop-color);background:var(--shop-bg)}
.pub10 .locsheet .loctabs .locx {color:var(--shop-color)}
.pub10 :is(.drawer .ditem,.kk-udd .udd-item) {min-height:44px}
.pub10 .kk-udd {max-height:calc(100dvh - 120px);overflow-y:auto}
.pub10 .kk-udd .udd-item:not(.udd-logout) {color:var(--shop-color)}
.pub10 .kk-udd .udd-logout {color:#aa2d3e}
.dark .pub10 .kk-udd .udd-logout {color:#ffabae}
@media(min-width:1024px) {
  .pub10 .kk-hrow {gap:15px;height:78px}
  .pub10 .kk-hrow .kk-search {min-width:180px}
  .pub10 .kk-hrow .kk-navlinks {min-width:0;flex:0 1 auto;gap:12px;flex-wrap:wrap;row-gap:3px}
  .pub10 .kk-navlinks a {white-space:normal;overflow-wrap:anywhere}
  .pub10 .kk-hrow .kk-hright {gap:6px}
  .pub10 .kk-hrow .kk-hsep {display:none}
}
@media(min-width:1024px) and (max-width:1250px) {
  .pub10 .kk-hrow .kk-navlinks,.pub10 .kk-hrow .kk-uname {display:none}
  .pub10 .kk-hrow .kk-search {flex:1}
}
@media(max-width:1023px) {
  .pub10 .kk-hrow {padding:9px 15px 12px;flex-wrap:wrap;gap:6px}
  .pub10 .kk-hrow .kk-search {order:4;flex:1 0 100%;width:100%;margin-top:2px}
  .pub10 .kk-macts .kk-iconbtn {width:40px;height:42px}
  .pub10 .kk-hrow .kk-burger {margin-left:-6px}
  .pub10 .kk-hrow .logo {flex:1 1 0}
  .pub10 #dich-vu {scroll-margin-top:126px}
  .pub10 .kk-uwrap .kk-utrig {min-width:40px;min-height:42px;justify-content:center}
}
@media(max-width:418px) {
  .pub10 .kk-macts .locpill svg {display:none}
  .pub10 .kk-hrow {padding-inline:12px;gap:3px}
  .pub10 .kk-macts .locpill {padding-inline:7px;font-size:12px}
}
@media(max-width:359px) {
  .pub10 .kk-hrow .kk-iconbtn,.pub10 .kk-uwrap .kk-utrig {min-width:34px;width:34px}
  .pub10 .kk-hrow .kk-avatar {width:32px;height:32px}
}
@media(max-width:1023px) and (max-height:540px) {
  .pub10 header {position:relative}
  .pub10 .kk-tabbar {position:static}
  .pub10 {padding-bottom:0}
}
.pub10 :is(.kk-hero-bn,.kk-hero-main) {border-radius:18px;box-shadow:none;margin-block:0 8px}
.pub10 .kk-hero-main {
  display:grid;grid-template-columns:minmax(0,1fr) auto;justify-items:start;align-items:center;
  gap:8px 18px;background:#282047;color:white;padding:clamp(22px,4vw,48px);isolation:isolate
}
.pub10 .kk-hero-main .kick {grid-column:1;background:none;padding:0;color:#ffb693;font-weight:700;letter-spacing:.03em}
.pub10 .kk-hero-main .burst {
  grid-column:2;grid-row:1/4;align-self:start;position:static;border:none;
  background:#ffb693;color:#211d36;border-radius:12px;transform:none;box-shadow:none;padding:14px 18px
}
.pub10 .kk-hero-main h2 {grid-column:1;margin:5px 0;font-size:clamp(34px,5vw,64px);letter-spacing:-.045em;line-height:1.08;text-shadow:none}
.pub10 .kk-hero-main p {grid-column:1;color:#ece7ff;max-width:48ch}
.pub10 .kk-hero-main .cta {grid-column:1;background:#fff;color:#211d36;min-height:46px;border-radius:10px;margin-top:12px}
.pub10 .kk-hero-main .cta:hover {background:#ffb693;color:#211d36}
.pub10 .kk-hero-main .rocket {bottom:-16%;right:15%;width:32%;height:auto;opacity:.2;z-index:-1}
.pub10 .kk-hero-main .rocket svg {width:100%;height:auto}
.pub10 .kk-intro {padding:16px 0 24px;border-bottom:1px solid var(--shop-border);border-radius:0;box-shadow:none;background:transparent;overflow:visible}
.pub10 .kk-intro:before {display:none}
.pub10 .kk-intro h1 {font-size:clamp(20px,2vw,29px);letter-spacing:-.025em;color:var(--shop-color)}
.pub10 .kk-intro h1 .g {background:none;color:var(--shop-link)}
.pub10 .kk-intro .kk-pill {border-radius:10px;min-height:44px;text-align:center;min-width:0;overflow-wrap:anywhere}
.pub10 .kk-band {background:#ffeadf;border:0;border-radius:14px;box-shadow:none;color:#211d36}
.pub10 .kk-band .tag {border:none;white-space:normal;overflow-wrap:anywhere}
.pub10 .kk-band .bhead {flex-wrap:wrap}
.pub10 .kk-sec-head {margin-block:26px 14px}
.pub10 .kk-sec-head h2 {color:var(--shop-color);white-space:normal;letter-spacing:-.025em;line-height:1.25}
.pub10 .kk-sec-head .line {background:var(--shop-border);height:1px}
.pub10 .kk-darkband {background:#282047;border-radius:16px}
.pub10 .kk-hero-bn .banner-stop {position:absolute;inset-inline-end:10px;bottom:9px;display:grid;place-items:center;color:white;background:#211d36e6;border-radius:8px;width:34px;height:34px;z-index:1}
.pub10 .kk-bndots {bottom:0;inset-inline:48px;overflow-x:auto;justify-content:safe center}
.pub10 .kk-bndots button {flex-shrink:0}
.pub10 .kk-bndots button {position:relative;height:32px;background:none;box-shadow:none}
.pub10 .kk-bndots button:after {content:"";position:absolute;inset:13px 0;background:#ffffffa6;border-radius:8px;box-shadow:0 0 4px #211d3660}
.pub10 .kk-bndots button.on:after {background:white}
@media(max-width:660px) {
  .pub10 .kk-hero-main {display:flex;flex-direction:column;align-items:flex-start;gap:7px}
  .pub10 .kk-hero-main .burst {display:flex;align-items:baseline;gap:5px;order:1;padding:5px 9px;font-size:12px}
  .pub10 .kk-hero-main .burst b {font-size:15px}
  .pub10 .kk-hero-main .cta {order:2;margin-top:5px}
  .pub10 .kk-hero-main .rocket {width:52%;right:-5%;bottom:-10%}
}
.pub10 :is(.kk-card,.pap-card) {
  background:var(--shop-paper);border-radius:14px;border:1px solid var(--shop-border);
  box-shadow:none;transition:border-color .16s;min-width:0;
}
.pub10 :is(.kk-card,.pap-card):is(:hover,:focus-within) {
  border-color:var(--shop-link);box-shadow:none
}
.pub10 button.pap-cover:focus-visible {outline-offset:-4px}
.pub10 :is(.kk-cbody,.pap-body) {padding:clamp(11px,1.2vw,16px);display:flex;flex-direction:column;flex:1;gap:6px;min-width:0}
.pub10 .pap-body {position:relative}
.pub10 .pap-body button {font:inherit;text-align:start;overflow-wrap:anywhere}
.pub10 .pap-body button:after {content:"";position:absolute;inset:0;cursor:pointer}
.pub10 .pap-body button:focus-visible {outline:2px solid var(--shop-link);outline-offset:2px}
.pub10 :is(.kk-name,.pap-body h4) {
  font-size:clamp(14px,1.25vw,17px);font-weight:720;color:var(--shop-color);
  line-height:1.4;min-height:2.8em;overflow-wrap:anywhere
}
.pub10 :is(.kk-price,.pap-amount) {margin-top:auto;gap:5px;display:flex;align-items:baseline;flex-wrap:wrap}
.pub10 :is(.kk-price .pf,.pap-label) {color:var(--shop-dim);font-size:12px;font-weight:500}
.pub10 :is(.kk-price,.pap-amount) b {font-size:clamp(15px,1.4vw,18px);color:var(--shop-link);font-weight:750;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.pub10 :is(.kk-rate,.pap-meta) {margin-top:1px;gap:4px;display:flex;align-items:center;flex-wrap:wrap;font-size:12px;line-height:1.4;color:var(--shop-dim);font-weight:500;white-space:normal}
.pub10 .pap-meta>span,.pub10 .kk-rate>span {white-space:normal;overflow-wrap:anywhere}
.pub10 .pap-meta .pap-rating {color:var(--shop-color);font-weight:700}
.pub10 .pap-cats button.pap-cat {background:var(--shop-paper);border-radius:11px;border:1px solid var(--shop-border);height:48px;box-shadow:none}
.pub10 .pap-cats .pap-cat-tx {font-size:13px;color:var(--shop-color)}
.pub10 .pap-cats button.pap-cat.on {background:var(--shop-tint);border-color:var(--shop-link);box-shadow:none}
.pub10 .pap-cats button.pap-cat.on .pap-cat-ic {background:var(--shop-cta);color:white}
.pub10 .pap-cats button.pap-cat.on .pap-cat-tx {color:var(--shop-link)}
.pub10 :is(.pap-cats,.catpillrow,.pap-hscroll,.kk-hscroll,.kk-cols) {overscroll-behavior-inline:contain;scroll-padding-inline:5px}
.pub10 :is(.pap-cats,.catpillrow,.pap-hscroll,.kk-hscroll,.kk-cols) :focus-visible {outline-offset:-3px}
.pub10 .pap-tools {flex-wrap:wrap;min-height:44px}
.pub10 .pap-tools h3 {max-width:100%;overflow-wrap:anywhere}
.pub10 .pap-sort {min-height:40px;padding-inline:10px;border-radius:9px;background:var(--shop-paper);border:1px solid var(--shop-border);color:var(--shop-color)}
.pub10 .pap-sort:focus-within {outline:3px solid var(--shop-link);outline-offset:2px}
.pub10 .pap-sort select {font-size:16px}
.pub10 .pap-cover:has(>img.pap-banner) {background:var(--shop-tint)!important}
.pub10 .pap-cover>img.pap-banner {object-fit:contain}
.pub10 .kk-grid {grid-template-columns:repeat(2,minmax(0,1fr))}
@media(min-width:1024px) {
  .pub10 .kk-grid:not(.c3) {grid-template-columns:repeat(4,minmax(0,1fr));gap:18px}
}
.pub10 .kk-dlv,.pub10 .pap-card .dlv-pill {font-size:11px;line-height:1.3;white-space:normal;overflow-wrap:anywhere;padding:4px 7px;border-radius:6px}
.pub10 .kk-dtitle {font-weight:790;font-size:clamp(26px,2.6vw,38px);letter-spacing:-.035em;line-height:1.22;overflow-wrap:anywhere}
.pub10 .kk-pricerow .p {color:var(--shop-link);font-size:clamp(25px,2.4vw,34px);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.pub10 .kk-drate {gap:10px;line-height:1.5}
.pub10 .kk-dcover {border-radius:16px;background:var(--shop-tint)}
.pub10 .kk-dcol-cover .kk-dcover img.dtimg,.pub10 .kk-dcover img.collection-banner {object-fit:contain}
.pub10 .kk-dcover:has(>img.collection-banner) {aspect-ratio:16/8.6}
.pub10 .kk-hero-main .kick {border:none}
.pub10 .kk-notes h3 {color:#422d76}
.pub10 .kk-notes h3 svg {color:#6237df}
.pub10 .kk-dcol-head {padding-bottom:12px;border-bottom:1px solid var(--shop-border)}
.pub10 .kk-dcol-buy {min-width:0;overflow-wrap:anywhere}
.pub10 .kk-planlist button {font-variant-numeric:tabular-nums}
.pub10 .kk-planlist button:focus-visible {outline-color:#6237df;outline-offset:-4px}
.pub10 .kk-dcol-buy :is(input,select,textarea) {max-width:100%}
.pub10 .kk-notes {color:#32284d;background:#f4f0ff;border-color:#ddd4f5;border-radius:13px}
.pub10 .kk-desc,.pub10 .kk-desc p,.pub10 .kk-desc .kk-dhead {color:var(--shop-color)}
@media(max-width:1023px) {
  .pub10 .kk-detail.kk-framed {gap:16px}
  .pub10 .kk-framed .kk-dcol-buy {order:3}
  .pub10 .kk-framed .kk-dcol-desc {order:4}
  .pub10 .kk-framed .kk-dcol-plan {order:5}
  .pub10 .kk-dcol-buy :is(input,select,textarea) {font-size:16px!important}
}
.pub10 footer.kk-footer {background:#211d36;color:#e1dcef}
.pub10 .kk-fbrand p {color:#c6beda}
.pub10 .kk-fab {border-radius:12px;background:var(--shop-cta);color:white;box-shadow:none}
@media(prefers-reduced-motion:reduce) {
  .pub10 :is(.pap-card,.kk-card,.drawer,.locsheet,.locscrim,.kk-hero-bn,.kk-bndots button,.kk-tabbar a) {
    animation:none;transition:none;scroll-behavior:auto
  }
}
`;

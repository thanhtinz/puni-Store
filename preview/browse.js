// The storefront and catalog share one selection and one USD-based price limit.
const browseWords = {
  home: ["Trang chủ", "Home", "Главная"],
  catalog: ["Danh mục", "Catalog", "Каталог"],
  title: ["Trang trí Discord", "Discord decor", "Декор Discord"],
  intro: ["Khung avatar", "Give your avatar", "Аватар"],
  emphasis: ["đậm chất bạn.", "a little magic.", "в твоём стиле."],
  try: ["Thử khung", "Try it on", "Примерить"],
  previousGroup: [
    "Bộ sưu tập trước",
    "Previous collection",
    "Предыдущая коллекция",
  ],
  nextGroup: ["Bộ sưu tập tiếp theo", "Next collection", "Следующая коллекция"],
  filter: ["Bộ lọc", "Filters", "Фильтры"],
  apply: ["Áp dụng", "Apply", "Применить"],
  clear: ["Đặt lại", "Reset", "Сбросить"],
  shortSearch: [
    "Tên hoặc link Discord…",
    "Name or Discord link…",
    "Имя или ссылка…",
  ],
  price: ["Mức giá", "Price", "Цена"],
  max: ["Giá tối đa", "Max price", "Цена до"],
  sort: ["Sắp xếp", "Sort by", "Сортировка"],
  picks: ["Gợi ý", "Featured", "Подборка"],
  names: ["Tên A–Z", "Name A–Z", "По имени"],
  search: ["Tìm bộ sưu tập…", "Search collections…", "Поиск коллекций…"],
  show: ["Hiện avatar", "Show avatar", "С аватаром"],
  hide: ["Ẩn avatar", "Hide avatar", "Без аватара"],
  clean: ["Xóa tìm kiếm", "Clear search", "Очистить поиск"],
  frames: ["mẫu", "items", "шт."],
  none: [
    "Không tìm thấy mẫu phù hợp",
    "No matching items",
    "Ничего не найдено",
  ],
  savedEmpty: [
    "Chưa có mẫu yêu thích",
    "No favorites yet",
    "В избранном пока пусто",
  ],
  saveTip: [
    "Nhấn vào trái tim trên mẫu bạn thích để lưu tại đây.",
    "Tap the heart on an item to save it here.",
    "Нажмите на сердце на карточке, чтобы сохранить рамку.",
  ],
  retry: [
    "Thử từ khóa khác hoặc bớt điều kiện lọc.",
    "Try another search or remove a filter.",
    "Измените запрос или уберите фильтр.",
  ],
  page: ["Trang", "Page", "Страница"],
};
const browse = (k) => browseWords[k][lang];
const coverByGroup = COLLECTION_ART;
const kindLabels = {
  AVATAR_DECORATION: ["Khung avatar", "Avatar decorations", "Рамки аватара"],
  NAMEPLATE: ["Bảng tên", "Nameplates", "Таблички"],
  PROFILE_EFFECT: ["Hiệu ứng hồ sơ", "Profile effects", "Эффекты профиля"],
  FRAME: ["Khung hồ sơ", "Profile frames", "Рамки профиля"],
  BUNDLE: ["Gói trang trí", "Bundles", "Наборы"],
};
const kindLabel = (k) => (k ? kindLabels[k][lang] : t(7));
const isAvatar = (x) => x?.decorType === "AVATAR_DECORATION";
// Preserve native art proportions. A profile frame is a set of independently
// anchored Discord layers, not an avatar ring or a single preview image.
function productArt(x, lazy = false) {
  const img = (url, cls = "") =>
    `<img class="sourceArt ${cls}" ${lazy ? 'loading="lazy"' : ""} src="${esc(url)}" alt="" referrerpolicy="no-referrer">`;
  const profile = `<span class="profileBase" aria-hidden="true"><span class="sampleFace"></span><span class="sampleLines"></span></span>`;
  let art;
  if (x.decorType === "FRAME") {
    const f = x.frameSpec;
    const w = f.inner_width + 2 * f.overflow_horizontal,
      h = 1920 + f.overflow_top + f.overflow_bottom;
    const pos = `--ratio:${w / h};--side:${(100 * f.overflow_horizontal) / w}%;--top:${(100 * f.overflow_top) / h}%;--bottom:${(100 * f.overflow_bottom) / h}%`;
    const layers = f.layers
      .map((l) =>
        img(
          `https://cdn.discordapp.com/media/v1/collectibles-shop/${x.decorSku}/${l.id}/static`,
          `layer ${l.order} ${l.type} ${l.anchor}`,
        ),
      )
      .join("");
    art = `<span class="profileArtwork" style="${pos}">${profile}${layers}</span>`;
  } else if (x.decorType === "PROFILE_EFFECT") {
    art = `<span class="profileArtwork effect">${profile}${img(x.imageUrl, "effectCover")}</span>`;
  } else if (x.decorType === "NAMEPLATE") {
    art = `<span class="nameplateArt"><span class="sampleFace"></span><span class="sampleLines"></span>${img(x.imageUrl)}</span>`;
  } else art = img(x.imageUrl, "bundleCover");
  return `<span class="artArea" role="img" aria-label="${esc(x.name)}">${art}</span>`;
}
const compactKinds = {
  "": ["tiles", "Tất cả", "All", "Все"],
  AVATAR_DECORATION: ["ring", "Avatar", "Avatar", "Аватар"],
  NAMEPLATE: ["tag", "Bảng tên", "Names", "Имя"],
  PROFILE_EFFECT: ["sparkle", "Hiệu ứng", "Effects", "Эффект"],
  FRAME: ["frame", "Hồ sơ", "Frames", "Рамки"],
  BUNDLE: ["gift", "Gói", "Bundles", "Наборы"],
};
const kindTabs = () =>
  `<div class="kindTabs" role="group" aria-label="${browse("title")}">${[
    "",
    ...Object.keys(kindLabels).filter(
      (k) => !latestPage() || newDecor.some((x) => x.decorType === k),
    ),
  ]
    .map((k) => {
      const [symbol, ...labels] = compactKinds[k];
      return `<button data-kind="${k}" aria-label="${kindLabel(k)}" title="${kindLabel(k)}" aria-pressed="${k === activeKind}">
<span class="compactKind">${icon(symbol)}${labels[lang]}</span><span class="longKind">${icon(symbol)}${kindLabel(k)}</span></button>`;
    })
    .join("")}</div>`;
let activeKind = "";
const byId = new Map(products.map((x) => [x.decorSku, x]));
const featured = [
  "1574564908169830481",
  "1306330662940311726",
  "1500908088184668302",
  "1572013128617562213",
  "1432550258134487124",
  "1212570343567261736",
  "1232072121950146560",
  "1324454240936263823",
  "1354894010648363029",
  "1409898407849365565",
  "1366494385583165630",
  "1369434230542827541",
]
  .map((id) => byId.get(id))
  .filter(isAvatar);
// Show all five kinds on the first page. The hero always uses avatar presets.
const examples = [
  "1489396533643448380",
  "1508888749524648027",
  "1417311919429128312",
  "1500911204032319671",
]
  .map((id) => byId.get(id))
  .filter(Boolean);
const buckets = Object.keys(kindLabels).map((type) =>
  products.filter((x) => x.decorType === type),
);
const ordered = new Set([
  ...featured.slice(0, 4),
  ...examples,
  ...featured.slice(4),
]);
for (let i = 0; i < Math.max(...buckets.map((a) => a.length)); i++) {
  for (const bucket of buckets) if (bucket[i]) ordered.add(bucket[i]);
}
const catalogOrder = [...ordered];
const groups = new Map();
for (const x of catalogOrder) {
  if (!groups.has(x.collectionName)) groups.set(x.collectionName, []);
  groups.get(x.collectionName).push(x);
}
const groupNames = [...groups.keys()].sort((a, b) => a.localeCompare(b, "en"));
const cols = ["", ...groupNames];
const newDecor = products.filter((x) => x.latest);
const latestPage = () => location.hash === "#new-decor";
const newGroups = cols.filter(
  (name) => !name || newDecor.some((x) => x.collectionName === name),
);
const scopeGroups = () => (latestPage() ? newGroups : cols);
const scopePrices = () =>
  latestPage()
    ? prices.filter((p) => newDecor.some((x) => price(x) === p))
    : prices;
const prices = [
  ...new Set(products.map(price).filter(Number.isSafeInteger)),
].sort((a, b) => a - b);
let maxPrice = 0,
  showFaces = null,
  heroIndex = 0;
const withAvatar = () => showFaces ?? Boolean(discordAvatar || avatar);
const resetBrowse = () => {
  activeKind = q = col = "";
  page = 1;
  sort = maxPrice = 0;
  fav = false;
};
function goBrowse(home = false, favorites = false, group = "") {
  resetBrowse();
  resetStore();
  fav = favorites;
  col = group;
  history.pushState(null, "", home ? "#" : "#catalog");
  render();
  scrollTo(0, 0);
  $("main").focus({ preventScroll: true });
}

function browseNav(id) {
  return `<nav class="wideNav" aria-label="Puni Store">
 <a href="#" data-browse="home" ${!id ? 'aria-current="page"' : ""}>${browse("home")}</a>
 <a href="#products" ${id === "products" || (storeSections.includes(id) && id !== "decor") || serviceBySlug.has(id) ? 'aria-current="page"' : ""}>${shopText("products")}</a>
 <a href="#catalog" data-browse="catalog" ${id === "catalog" || id === "decor" || id === "new-decor" ? 'aria-current="page"' : ""}>${shopText("decor")}</a>
 <a href="#saved" ${id === "saved" ? 'aria-current="page"' : ""}>${t(11)}</a>
 <a href="#compare" ${id === "compare" ? 'aria-current="page"' : ""}>${t(37)}</a></nav>`;
}
function hero() {
  const lead = browse("intro"),
    end = browse("emphasis");
  return `<section class="hero">
 <div class="heroWords">
 <small>${icon("sparkle")} DISCORD AVATAR DECOR</small>
 <h1>${lead}<br><em>${end}</em></h1>
 <div class="heroActions"><a class="btn" data-browse="catalog" href="#catalog">${t(4)} ${icon("arrow")}</a>
 <a class="tryHero" href="#${catalogOrder[heroIndex].slug}">${browse("try")}</a></div>
 </div>
 <div class="heroScene">${orbit}
 <svg class="planetTrail" viewBox="0 0 600 380" aria-hidden="true" fill="none">
 <path d="M-85 346Q195 350 375 194T715 8" stroke="#ffffff" opacity=".22" stroke-width="2"/>
 <path d="M-85 362Q195 360 380 206T715 24" stroke="#ffffff" stroke-dasharray="3 8" opacity=".32"/>
 <g transform="translate(101 98) rotate(-16)"><path d="M0-33Q5-33 14-13Q40-7 29 3L18 14Q22 40 11 32L0 25 -16 31Q-25 35-19 12L-32 0Q-39-10-13-13Q-4-34 0-33" fill="#ffc850"/>
 <path d="M0-33Q5-33 14-13Q40-7 29 2L17 9Q20 33 10 26L0 20 -16 25Q-25 29-19 9L-32 0Q-39-10-13-13Q-4-34 0-33" fill="#ffeb84"/>
 <path d="M-7-2v5m14-5v5" stroke="#533454" stroke-width="4" stroke-linecap="round"/>
 <path d="M-3 6q3 4 6 0" stroke="#533454" stroke-width="2" stroke-linecap="round"/>
 <path d="M-17 5h4m25 0h4" stroke="#ff937e" stroke-width="4" stroke-linecap="round"/></g>
 <g transform="translate(490 262) rotate(-24)">
 <circle r="34" fill="#a892ff"/><path d="M-34 0a34 34 0 0 1 68 0Q0-19-34 0" fill="#e4c5ff"/>
 <path d="M-33-6C-108 7 21 24 55 5Q63 0 33-6" stroke="#ffd4f8" stroke-width="5"/>
 <path d="M-11 29Q11 41 29 16Q7 26-11 29" fill="#8864d9"/></g></svg>
 <div class="heroProduct"></div>
 <div class="heroSteps" role="group" aria-label="${browse("picks")}">${catalogOrder
   .slice(0, 3)
   .map(
     (x, i) =>
       `<button data-hero="${i}" aria-pressed="${i === heroIndex}" aria-label="${esc(x.name)}" title="${esc(x.name)}"></button>`,
   )
   .join("")}</div>
 </div></section>`;
}
function updateHero() {
  const x = catalogOrder[heroIndex];
  $(".heroProduct").innerHTML =
    `<a href="#${x.slug}" aria-label="${esc(x.name)}" title="${esc(x.name)}">
 ${portrait("heroPortrait", '<span class="mascot heroPortrait"></span>')}
 <img class="heroFrame" alt="${esc(x.name)}" src="${esc(x.imageUrl)}" fetchpriority="high">
 </a>`;
  $(".tryHero").href = "#" + x.slug;
  document
    .querySelectorAll("[data-hero]")
    .forEach((b) =>
      b.setAttribute(
        "aria-pressed",
        String(Number(b.getAttribute("data-hero")) === heroIndex),
      ),
    );
}

function groupCard(name) {
  const items = groups.get(name);
  const key = items[0].collectionSlug;
  const banner = coverByGroup[key];
  return `<button class="groupCard" data-group="${cols.indexOf(name)}" data-collection="${esc(key)}">
    <span class="collectionArt">${banner ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(banner)}" alt="">` : icon("layers")}</span>
    <span class="groupName"><b>${esc(name)}</b><small>${items.length} ${browse("frames")}</small></span></button>`;
}
const stripNames = [...groups.keys()].slice(0, 5);
const newGroup = newDecor[0]?.collectionName;
if (newGroup && !stripNames.includes(newGroup))
  stripNames.splice(1, 1, newGroup);
let stripIndex = 0;
function stripCards() {
  return [0, 1]
    .map((i) => groupCard(stripNames[(stripIndex + i) % stripNames.length]))
    .join("");
}
function bindStrip() {
  const strip = $(".groupStrip");
  function step(n) {
    stripIndex = (stripIndex + n + stripNames.length) % stripNames.length;
    strip.innerHTML = stripCards();
    discovery.shift(strip,n);
  }
  strip.onkeydown=e=>{
    if(!["ArrowLeft","ArrowRight"].includes(e.key))return;
    e.preventDefault();
    const n=e.key==="ArrowRight"?1:-1;
    step(n);
    strip.children[n>0?strip.children.length-1:0]?.focus({preventScroll:true});
  };
  $(".stripControls").onclick = (e) => {
    const btn = e.target.closest("[data-step]");
    if (btn) step(+btn.dataset.step);
  };
  let start;
  strip.onpointerdown = (e) => {
    if (!e.isPrimary || !compactBrowse.matches || e.pointerType === "mouse")
      return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  strip.onpointercancel = () => {
    start = null;
  };
  strip.onpointerup = (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y;
    start = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4)
      step(dx < 0 ? 1 : -1);
  };
  strip.onclick = (e) => {
    const button = e.target.closest("[data-group]");
    if (button && strip.contains(button))
      goBrowse(false, false, cols[+button.dataset.group]);
  };
}
function shelfGroups() {
  return `<section class="groupShelf">
 <div class="browseHeading"><h2>${t(5)} <span>${groups.size}</span></h2>
 <button class="seeGroups">${copy("all")} ${icon("arrow")}</button></div>
 <div class="groupStrip" aria-live="polite">${stripCards()}</div>
 <div class="stripControls"><button data-step="-1" aria-label="${browse("previousGroup")}">${icon("next")}</button><button data-step="1" aria-label="${browse("nextGroup")}">${icon("next")}</button></div>
 </section>`;
}
function openGroups() {
  const d = $("#groupPicker");
  d.innerHTML = `<div class="groupTop"><h2>${t(5)} <span id="foundGroups"></span></h2>
 <button class="closeGroups" aria-label="${copy("close")}">${icon("close")}</button></div>
 <label class="searchBox">${icon("search")}<input type="search" autofocus placeholder="${browse("search")}" aria-label="${browse("search")}"></label>
 <div class="groupResults"></div>`;
  const input = d.querySelector("input");
  const find = () => {
    const names = groupNames.filter((n) =>
      fold(n).includes(fold(input.value.trim())),
    );
    $("#foundGroups").textContent = names.length;
    $(".groupResults").innerHTML =
      names.map(groupCard).join("") || `<p role="status">${t(18)}</p>`;
    $(".groupResults").scrollTop = 0;
  };
  find();
  input.oninput = find;
  d.onclick = (e) => {
    const button = e.target.closest("[data-group]");
    if (button) {
      d.close();
      goBrowse(false, false, cols[+button.dataset.group]);
    } else if (e.target.closest(".closeGroups")) d.close();
  };
  d.onclose = () => d.replaceChildren();
  d.setAttribute("aria-label", t(5));
  d.showModal();
}

function browseMedia(x) {
  if (!isAvatar(x))
    return `<div class="media decorMedia originalArt" data-art="${x.decorType}">${productArt(x, true)}</div>`;
  const photo = withAvatar()
    ? portrait(
        "catalogPortrait",
        '<span class="catalogPortrait mascot"></span>',
      )
    : "";
  return `<div class="media decorMedia${x.latest ? " freshArt" : ""}">${photo}<img class="frameImg" src="${esc(x.imageUrl)}" alt="" loading="lazy" width="240" height="240"></div>`;
}
function productCard(x) {
  const name = esc(x.name),
    id = x.slug,
    added = cart.has(id);
  const cartLabel = (added ? copy("added") : t(13)) + " · " + name;
  return `<article data-product-kind="${x.decorType}"${x.latest ? ' data-latest="true"' : ""}>
 <a href="#${id}">${browseMedia(x)}
 <div class="info"><small>${esc(x.collectionName)}</small><strong>${name}</strong>
 <div class="shopFormat">${icon("layers")}${kindLabel(x.decorType)}</div>
 <b>${decorPrice(x)}</b>
 ${x.upcoming ? "" : `<span class="unavailable">${apiStatus(id, t(12))}</span>`}
 </div></a>
 <button class="saveFrame" data-save="${id}" aria-label="${t(11)} · ${name}" aria-pressed="${saved.has(id)}">${icon("heart")}</button>
 <button ${x.upcoming ? "hidden" : ""} class="buyFrame${added ? " inBag" : ""}" data-quick="${id}" aria-label="${cartLabel}" title="${cartLabel}">${icon(added ? "tick" : "cart")}</button>
${peek()} </article>`;
}
function priceLimit(cents) {
  return "≤ " + formatMinor(minor(cents, cur), cur);
}
function list(reset = false) {
  if (reset) page = 1;
  const terms = decorWords(q);
  let a = (latestPage() ? newDecor : catalogOrder).filter(
    (x) =>
      (!activeKind || activeKind === x.decorType) &&
      (!fav || saved.has(x.slug)) &&
      (!col || x.collectionName === col) &&
      (!maxPrice || (price(x) !== null && price(x) <= maxPrice)) &&
      matchesDecor(terms, x, searchIndex.get(x.slug)),
  );
  if (sort === 3)
    a.sort((x, y) =>
      x.name.localeCompare(y.name, langs[lang], { numeric: true }),
    );
  else if (sort)
    a.sort((x, y) => {
      const l = price(x),
        r = price(y);
      return l === null || r === null
        ? Number(l === null) - Number(r === null)
        : (l - r) * (sort === 1 ? 1 : -1);
    });
  $("#count").textContent = a.length;
  $("#clearSearch").hidden = !q;
  document
    .querySelectorAll(".kindTabs button")
    .forEach((b) =>
      b.setAttribute(
        "aria-pressed",
        String(b.getAttribute("data-kind") === activeKind),
      ),
    );
  collectionPage();
  $(".grid").dataset.kind = activeKind;
  $(".viewActions").classList.toggle("noAvatar", !a.some(isAvatar));
  $("#fav").setAttribute("aria-pressed", String(fav));
  $(".priceSelect").classList.toggle("applied", Boolean(maxPrice));
  $(".collectionSelect").classList.toggle("applied", Boolean(col));
  const filterCount = [col, maxPrice, sort].filter(Boolean).length;
  $("#openFilters span").textContent = filterCount || "";
  $("#openFilters").setAttribute(
    "aria-label",
    browse("filter") + (filterCount ? ` (${filterCount})` : ""),
  );
  $("#faces").setAttribute("aria-pressed", String(withAvatar()));
  $("#faces").title = browse(withAvatar() ? "hide" : "show");
  $("#faces").setAttribute("aria-label", $("#faces").title);
  $("#faces span").textContent = $("#faces").title;
  const chips = [
    ["col", col],
    ["max", maxPrice ? priceLimit(maxPrice) : ""],
    ["fav", fav ? t(11) : ""],
    ["sort", sort ? $("#sort").selectedOptions[0].textContent : ""],
  ].filter((x) => x[1]);
  $(".filters").innerHTML =
    chips
      .map(
        ([key, text]) =>
          `<button data-clear="${key}">${esc(text)}${icon("close")}</button>`,
      )
      .join("") +
    ((chips.length || q || sort) && a.length
      ? `<button data-clear="all">${t(28)}</button>`
      : "");
  const pages = Math.ceil(a.length / size);
  page = Math.max(1, Math.min(page, pages));
  const start = Math.max(1, Math.min(page - 1, pages - 2));
  const pager = Array.from({ length: Math.min(3, pages) }, (_, i) => i + start);
  const previousPage = $(".pager [aria-current]")?.getBoundingClientRect();
  $(".pager").innerHTML =
    pages > 1
      ? `<button id="prev" aria-label="${t(26)}" ${page === 1 ? "disabled" : ""}>${icon("back")}</button>
 ${pager.map((n) => `<button data-page="${n}" aria-label="${browse("page")} ${n}" ${page === n ? 'aria-current="page"' : ""}>${n}</button>`).join("")}
 ${pager.at(-1) < pages ? `<span>…</span><button data-page="${pages}">${pages}</button>` : ""}
 <button id="next" aria-label="${t(27)}" ${page === pages ? "disabled" : ""}>${icon("arrow")}</button>`
      : "";
  // Lucian #043. Move the highlight only when the selected number changes position.
  const number=$(".pager [aria-current]");
  if(number && previousPage?.width && !matchMedia("(prefers-reduced-motion: reduce)").matches){
    const shift=previousPage.left-number.getBoundingClientRect().left;
    if(shift)number.animate([{translate:shift+"px 0",scale:"1.15 1"},{translate:"0 0",scale:"1 1"}],{duration:290,easing:"cubic-bezier(.23,1,.32,1)"});
  }
  const emptyFav = fav && saved.size === 0;
  const animateGrid = storeMotion.beforeGrid($(".grid"));
  $(".grid").innerHTML =
    a
      .slice((page - 1) * size, page * size)
      .map(productCard)
      .join("") ||
    `<div class="noMatches">${icon(emptyFav ? "heart" : "search")}<h3>${browse(emptyFav ? "savedEmpty" : "none")}</h3>
 <p>${browse(emptyFav ? "saveTip" : "retry")}</p><button id="reset">${t(28)}</button></div>`;
  bindShelf($(".grid"));
  animateGrid();
}
const compactBrowse = window.matchMedia("(max-width: 640px)");
compactBrowse.addEventListener("change", (e) => {
  const input = document.querySelector(".tools input");
  if (input instanceof HTMLInputElement)
    input.placeholder = e.matches ? browse("shortSearch") : t(36);
  if (
    !e.matches &&
    $("#filterSheet").open &&
    !$("#filterSheet").classList.contains("shopSheet")
  )
    $("#filterSheet").close();
});
function revealResults() {
  if (!compactBrowse.matches || !$(".groupShelf")) return;
  const heading = $(".browse .browseHeading");
  if (heading.getBoundingClientRect().top > 110) {
    heading.scrollIntoView({
      block: "start",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
}
function openFilters() {
  const dlg = $("#filterSheet");
  dlg.classList.remove("shopSheet");
  const rows = [
    ["col", "mobileCol", t(5)],
    ["budget", "mobileBudget", browse("max")],
    ["sort", "mobileSort", browse("sort")],
  ];
  dlg.innerHTML = `<div class="sheetGrip" aria-hidden="true"></div><div class="groupTop"><h2 id="filterTitle">${browse("filter")}</h2><button class="closeFilters" aria-label="${copy("close")}">${icon("close")}</button></div>
  <div class="sheetFields"></div>
  <div class="sheetActions"><button id="resetFilters">${browse("clear")}</button><button id="applyFilters">${browse("apply")}${icon("tick")}</button></div>`;
  for (const [id, alias, title] of rows) {
    const source = $("#" + id),
      label = document.createElement("label"),
      select = source.cloneNode(true);
    select.id = alias;
    select.value = source.value;
    if (id !== "sort") select.options[0].text = t(7);
    label.textContent = title;
    label.append(select);
    $(".sheetFields").append(label);
  }
  $("#resetFilters").onclick = () => {
    for (const [, alias] of rows) $("#" + alias).selectedIndex = 0;
  };
  $("#applyFilters").onclick = () => {
    for (const [id, alias] of rows) $("#" + id).value = $("#" + alias).value;
    col = scopeGroups()[+$("#col").value];
    maxPrice = scopePrices()[+$("#budget").value - 1] || 0;
    sort = +$("#sort").value;
    dlg.close();
    list(true);
    revealResults();
  };
  presentSheet(dlg);
}
function presentSheet(dlg) {
  const grip = dlg.querySelector(".sheetGrip");
  let drag;
  grip.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    grip.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, y: e.clientY };
  };
  grip.onpointermove = (e) => {
    if (drag?.id === e.pointerId)
      dlg.style.translate = "0 " + Math.max(0, e.clientY - drag.y) + "px";
  };
  grip.onlostpointercapture = () => {
    drag = null;
    dlg.style.translate = "";
  };
  grip.onpointerup = (e) => {
    if (drag?.id === e.pointerId && e.clientY - drag.y > 68) dlg.close();
  };
  dlg.querySelector(".closeFilters").onclick = () => dlg.close();
  dlg.onclick = (e) => {
    if (e.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    if (
      e.clientY < r.top ||
      e.clientY > r.bottom ||
      e.clientX < r.left ||
      e.clientX > r.right
    )
      dlg.close();
  };
  dlg.onclose = () => {
    if (!dlg.open) {
      dlg.style.translate = "";
      dlg.classList.remove("shopSheet");
      dlg.replaceChildren();
    }
  };
  dlg.showModal();
}
function showBrowse(main, home) {
  const recentList = recent.map((id) => bySlug.get(id)).filter(Boolean);
  const titleTag = home ? "h2" : "h1";
  main.innerHTML =
    (home ? hero() + surpriseLink() + shelfGroups() : "") +
    `<div id="collectionPage"></div><section class="browse${home ? "" : " catalogPage"}${latestPage() ? " latestPage" : ""}">
 <div class="browseHeading"><${titleTag}>${latestPage() ? releaseTitle() : browse("title")} <span id="count" aria-live="polite"></span></${titleTag}>
 <div class="viewActions">
 ${newDecor.length ? `<a class="newToggle" href="${latestPage() ? "#catalog" : "#new-decor"}" ${latestPage() ? 'data-browse="catalog"' : ""}>${icon(latestPage() ? "back" : "sparkle")}${latestPage() ? t(7) : tr("Mới", "New", "Новое")}</a>` : ""}
 <button id="faces">${icon("person")}<span></span></button>
 <a class="goCompare" href="#compare" aria-label="${t(37)}">${icon("compare")}<span>${copy("shortCompare")}</span></a>
 </div></div>
 ${kindTabs()}<div class="tools">
 <div class="searchBox">${icon("search")}<input type="search" aria-label="${t(36)}" placeholder="${browse("shortSearch")}" value="${esc(q)}">
 <button id="clearSearch" aria-label="${browse("clean")}">${icon("close")}</button></div>
 <label class="selectBox collectionSelect">${icon("layers")}<span aria-hidden="true">${t(5)}</span><select id="col" aria-label="${t(5)}">${options([t(5), ...scopeGroups().slice(1)], scopeGroups().indexOf(col))}</select>${icon("downSmall")}</label>
 <label class="selectBox priceSelect"><span aria-hidden="true">${browse("price")}</span><select id="budget" aria-label="${browse("max")}">${options([browse("price"), ...scopePrices().map(priceLimit)], scopePrices().indexOf(maxPrice) + 1)}</select>${icon("downSmall")}</label>
 <label class="selectBox sortSelect">${icon("sort")}<select id="sort" aria-label="${browse("sort")}">${options([browse("picks"), t(9), t(10), browse("names")], sort)}</select>${icon("downSmall")}</label>
 <button id="fav" aria-label="${t(11)}" title="${t(11)}">${icon("heart")}<span>${t(11)}</span></button>
 <button id="openFilters" aria-haspopup="dialog" aria-controls="filterSheet">${icon("sliders")}<span aria-hidden="true"></span></button>
 </div>
 <div class="filters"></div>
 <div class="grid"></div><nav class="pager" aria-label="${browse("page")}"></nav>
 </section>
 ${recentList.length ? `<section class="historyFrames"><h2>${t(25)}</h2><div class="recent">${recentList.map((y) => `<a href="#${y.slug}">${browseMedia(y)}${esc(y.name)}</a>`).join("")}</div></section>` : ""}`;
  if (home) {
    updateHero();
    $(".heroSteps").onclick = (e) => {
      const button = e.target.closest("[data-hero]");
      if (!button) return;
      heroIndex = Number(button.dataset.hero);
      updateHero();
    };
    $(".seeGroups").onclick = openGroups;
    bindStrip();
  }
  $(".kindTabs").onclick = (e) => {
    const btn = e.target.closest("button[data-kind]");
    if (!btn) return;
    const slide = storeMotion.select($(".kindTabs"));
    activeKind = btn.dataset.kind;
    list(true);
    slide();
    btn.scrollIntoView({ block: "nearest", inline: "nearest" });
    revealResults();
  };
  $(".kindTabs").onkeydown = (event)=>{
    if(!["Home","End","ArrowLeft","ArrowRight"].includes(event.key))return;
    const buttons=Array.from(event.currentTarget.querySelectorAll("button"));
    const index=buttons.indexOf(event.target);
    if(index<0)return;
    event.preventDefault();
    const next=event.key==="Home"?0:event.key==="End"?buttons.length-1:
      (index+(event.key==="ArrowLeft"?-1:1)+buttons.length)%buttons.length;
    buttons[next].focus();
  };
  const search = $(".tools input");
  if (!compactBrowse.matches) search.placeholder = t(36);
  $("#openFilters").onclick = openFilters;
  search.oninput = () => {
    q = search.value;
    list(true);
  };
  $("#clearSearch").onclick = () => {
    q = search.value = "";
    list(true);
    search.focus();
  };
  $("#col").onchange = (e) => {
    col = scopeGroups()[+e.target.value];
    list(true);
  };
  $("#sort").onchange = (e) => {
    sort = +e.target.value;
    list(true);
  };
  $("#budget").onchange = (e) => {
    maxPrice = scopePrices()[+e.target.value - 1] || 0;
    list(true);
  };
  $("#fav").onclick = () => {
    fav = !fav;
    list(true);
  };
  $("#faces").onclick = () => {
    showFaces = !withAvatar();
    render();
    $("#faces").focus({ preventScroll: true });
  };
  $(".filters").onclick = (e) => {
    const button = e.target.closest("[data-clear]");
    if (!button) return;
    const key = button.dataset.clear;
    if (key === "col") col = "";
    else if (key === "fav") fav = false;
    else if (key === "max") maxPrice = 0;
    else if (key === "sort") sort = 0;
    else resetBrowse();
    render();
    const target = ["max", "col", "sort"].includes(key)
      ? compactBrowse.matches
        ? "#openFilters"
        : key === "max"
          ? "#budget"
          : "#" + key
      : key === "fav"
        ? "#fav"
        : ".tools input";
    $(target).focus({ preventScroll: true });
  };
  list();
}

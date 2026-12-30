// Service variants and Decor have separate keys, even when numeric IDs overlap.
const services = SERVICE_DATA;
function syncPublicPrices() {
  for (const s of services) {
    for (const offer of s.variants) {
      const key = "svc-" + offer.id;
      if (discordFeed)
        offer.minTotalCents = discordFeed.offers[key]?.price ?? null;
      else if (fixturePrices.has(key))
        offer.minTotalCents = fixturePrices.get(key);
    }
    if (fixturePrices.size || discordFeed) {
      const priced = s.variants
        .map((o) => o.minTotalCents)
        .filter((n) => n !== null);
      s.from = priced.length ? Math.min(...priced) : null;
    }
  }
}
syncPublicPrices();
const serviceBySlug = new Map(services.map((x) => [x.slug, x]));
const storeSections = ["boost", "nitro", "decor", "members", "engagement"];
const storeText = {
  products: ["Sản phẩm", "Products", "Товары"],
  all: ["Tất cả sản phẩm", "All products", "Все товары"],
  boost: ["Server Boost", "Server Boost", "Бусты"],
  nitro: ["Nitro", "Nitro", "Nitro"],
  decor: ["Decor", "Decor", "Декор"],
  members: ["Thành viên", "Members", "Участники"],
  engagement: ["Tương tác", "Engagement", "Активность"],
  deals: ["Ưu đãi", "Deals", "Акции"],
  coupons: ["Mã giảm giá", "Coupons", "Промокоды"],
  services: ["Dịch vụ Discord", "Discord services", "Услуги Discord"],
  listView: ["Dạng danh sách", "List view", "Список"],
  gridView: ["Dạng lưới", "Grid view", "Сетка"],
  category: ["Loại sản phẩm", "Product type", "Тип товара"],
  service: ["Dịch vụ", "Services", "Услуги"],
  priced: ["Có giá", "Priced", "С ценой"],
  limit: ["Tối đa", "Up to", "До"],
  priceFor: ["Giá cho", "Price for", "Цена за"],
  basePrice: ["Giá niêm yết", "USD price", "Цена в долларах"],
  chooseTerm: ["Chọn thời hạn", "Select a duration", "Выберите срок"],
  clearFilters: ["Xóa bộ lọc", "Clear filters", "Сбросить фильтры"],
  categories: ["Danh mục", "Categories", "Категории"],
  search: [
    "Tìm sản phẩm, dịch vụ, bộ sưu tập…",
    "Find products, services, collections…",
    "Поиск товаров, услуг и коллекций…",
  ],
  short: [
    "Tìm sản phẩm, dán link Discord…",
    "Search or paste a Discord link…",
    "Поиск или ссылка Discord…",
  ],
  from: ["Từ", "From", "От"],
  contact: ["Liên hệ", "Contact us", "Уточнить цену"],
  out: ["Hết hàng", "Out of stock", "Нет в наличии"],
  go: ["Xem sản phẩm", "View products", "К товарам"],
  intro: ["Discord,", "Discord,", "Discord"],
  end: ["đúng gu bạn.", "your way.", "в твоём стиле."],
  summary: [
    "Chọn Nitro, tăng cấp máy chủ hoặc thử diện mạo mới cho hồ sơ của bạn.",
    "Pick up Nitro, boost a server or try a new look for your profile.",
    "Выберите Nitro, усильте сервер или обновите свой профиль.",
  ],
  packages: ["Gói dịch vụ", "Packages", "Пакеты"],
  duration: ["Thời hạn", "Duration", "Срок"],
  forBoost: ["cho", "for", "за"],
  choose: [
    "Xem gói trên Puni Store",
    "View package on Puni Store",
    "Открыть пакет в Puni Store",
  ],
  count: ["sản phẩm", "products", "товаров"],
  matches: ["kết quả", "matches", "результатов"],
  amount: ["Số lượng", "Quantity", "Количество"],
  step: ["theo bội số của", "in steps of", "шаг"],
  more: ["Xem thêm", "Show more", "Показать ещё"],
  related: ["Dịch vụ khác", "More services", "Другие услуги"],
  automatic: [
    "Đơn được xử lý tự động sau khi thanh toán được xác nhận.",
    "Delivery starts automatically once payment is confirmed.",
    "Доставка начнётся автоматически после подтверждения оплаты.",
  ],
  assisted: [
    "Sau khi thanh toán, bạn có thể theo dõi tiến độ xử lý của Puni trong đơn hàng.",
    "After payment, follow our team’s progress on your order page.",
    "После оплаты следите за выполнением заказа на его странице.",
  ],
  result: ["Kết quả tìm kiếm", "Search results", "Результаты поиска"],
  preview: [
    "Thông tin theo lần cập nhật gần nhất. Xem giá và tình trạng mới nhất trên Puni Store.",
    "Prices and availability may change. Check the current listing on Puni Store.",
    "Цена и наличие могут меняться. Проверьте их на странице Puni Store.",
  ],
  back: ["Về cửa hàng", "Back to store", "В магазин"],
  noSaved: [
    "Bạn chưa lưu sản phẩm nào",
    "No saved products yet",
    "В избранном пока пусто",
  ],
  noRecent: [
    "Bạn chưa xem sản phẩm nào",
    "No recently viewed items",
    "Вы ещё не смотрели товары",
  ],
  sale: ["Flash Sale", "Flash sale", "Распродажа"],
};
const shopText = (k) => storeText[k][lang];
const serviceText = {
  "server-boost": [
    "Boost cho máy chủ Discord",
    "Boosts for your Discord server",
    "Бусты для сервера Discord",
  ],
  "discord-nitro": [
    "Quà tặng Nitro cho tài khoản",
    "Nitro gift for your account",
    "Nitro в подарок для аккаунта",
  ],
  "real-members": [
    "Thành viên thực cho máy chủ",
    "Real members for your server",
    "Реальные участники сервера",
  ],
  "online-members": [
    "Thành viên trực tuyến",
    "Online members",
    "Участники онлайн",
  ],
  "offline-members": [
    "Thành viên ngoại tuyến",
    "Offline members",
    "Участники офлайн",
  ],
  "vc-members": [
    "Thành viên trong kênh thoại",
    "Members in voice channels",
    "Участники голосовых каналов",
  ],
  "auto-chat": [
    "Tin nhắn tự động",
    "Automatic chat messages",
    "Автоматические сообщения",
  ],
  reactions: [
    "Cảm xúc trên tin nhắn",
    "Reactions on messages",
    "Реакции на сообщения",
  ],
  "button-clicks": ["Lượt nhấn nút", "Clicks on buttons", "Нажатия на кнопки"],
  "poll-votes": ["Lượt bỏ phiếu", "Votes on polls", "Голоса в опросах"],
  "event-interested": [
    "Lượt quan tâm sự kiện",
    "Interest in events",
    "Интерес к мероприятиям",
  ],
  vouch: [
    "Lượt xác nhận cho máy chủ",
    "Vouches for your server",
    "Отзывы о сервере",
  ],
};
const sectionIcon = {
  boost: "gem",
  nitro: "nitro",
  members: "crowd",
  decor: "ring",
  engagement: "chat",
};
const storeGlyphs = {
  gem: "M3 9l5-6h8l5 6-9 12-9-12Zm0 0h18M8 3l4 18 4-18",
  nitro: "M6 13a7 7 0 1 0 7-7H3m0 4h4m9 3a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  crowd:
    "M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 3a4 4 0 0 1 0 8m2 4a5 5 0 0 1 4 5v1",
  chat: "M3 11a9 8 0 1 1 5 7.2L3 21l1-6a8 8 0 0 1-1-4ZM8 11h.1m4 0h.1m4 0h.1",
  voice: "M3 13v-2m4 6V7m5 14V3m5 13V8m4 5v-2",
  pointer: "m5 3 16 9-6 2 4 6-3 2-4-7-4 4Z",
  poll: "M4 20V9h3v11Zm7 0V4h3v16Zm7 0v-7h3v7Z",
  event:
    "M3 8h18M7 2v5m10-5v5M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm4 9 2 2 4-4",
  medal:
    "M19 9a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-11 6-2 7 6-3 6 3-2-7M9 9l2 2 4-4",
};
const productSymbols = {
  "vc-members": "voice",
  "button-clicks": "pointer",
  reactions: "heart",
  "poll-votes": "poll",
  "event-interested": "event",
  vouch: "medal",
};
function shopSymbol(section, slug = "") {
  const symbol = productSymbols[slug] || sectionIcon[section];
  const vector = storeGlyphs[symbol]
    ? `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${storeGlyphs[symbol]}"/></svg>`
    : icon(symbol);
  const brand =
    section === "boost"
      ? "boost-gem"
      : section === "nitro"
        ? "nitro-badge"
        : "";
  return `<span aria-hidden="true" class="storeSymbol" data-tone="${section}">${vector}${brand ? `<img class="serviceBrand" alt="" referrerpolicy="no-referrer" src="https://punistore.com/brand/discord-${brand}.png">` : ""}</span>`;
}
function storeHero() {
  return `<div class="storePosters"><section class="hero storeHero">
  <div class="heroWords"><h1><span class="headlineSlice"><span>${shopText("intro")}</span></span><span class="headlineSlice"><span><em>${shopText("end")}</em></span></span></h1>
  <p>${shopText("summary")}</p>
  <div class="heroActions"><a class="btn" href="#products">${shopText("go")} ${icon("arrow")}</a></div></div>
  <img class="posterCat" src="PUNI_HEADPHONES" width="490" height="370" alt="" fetchpriority="high">
  </section>${surpriseLink(true)}</div>`;
}
function departmentLinks(active = "") {
  return `<nav class="shopLinks" aria-label="${shopText("categories")}">${storeSections.map((key) => `<a href="#${key}" data-section="${key}" aria-label="${shopText(key)}" ${active === key ? 'aria-current="page"' : ""}>${shopSymbol(key)}<span>${key === "boost" && lang !== 2 ? '<span class="serverPrefix">Server</span> Boost' : shopText(key)}</span></a>`).join("")}</nav>`;
}
function shopMenu() {
  return `<aside class="menuShop"><h3>${shopText("categories")}</h3>${departmentLinks()}${dealLinks()}</aside>`;
}
function dealLinks() {
  return `<div class="dealLinks"><a href="https://punistore.com/flash-sale">${icon("sparkle")}${shopText("sale")}${icon("external")}</a><a href="https://punistore.com/coupons">${icon("tag")}${shopText("coupons")}${icon("external")}</a></div>`;
}
function servicePrice(x) {
  return x.from === null
    ? shopText("contact")
    : shopText("from") + " " + money(x.from);
}
function serviceArt(x) {
  return `<div class="serviceArt" data-item="${x.slug}" data-tone="${x.section}">${shopSymbol(x.section, x.slug)}</div>`;
}
// Remember the duration saved explicitly, independently of later browsing.
const savedTerms = new Map(),
  recentTerms = new Map();
function restoreTerms(data, keys, destination) {
  for (const slug of keys) {
    const product = serviceBySlug.get(slug);
    if (
      product?.variants.length > 1 &&
      product.variants.some((v) => v.id === data?.[slug])
    )
      destination.set(slug, data[slug]);
  }
}
function savedSelection(key, term) {
  return (
    saved.has(key) &&
    (!term ||
      (savedTerms.get(key) ?? serviceBySlug.get(key)?.variants[0].id) === term)
  );
}
function storeSave(x, pack = null) {
  return `<button class="saveFrame storeSave" data-bookmark="${x.slug}" ${pack ? `data-term="${pack.id}"` : ""} aria-pressed="${savedSelection(x.slug, pack?.id)}" aria-label="${t(11)} · ${esc(x.name)}${pack ? " · " + esc(packageLabels(x)[x.variants.indexOf(pack)]) : ""}">${icon("heart")}</button>`;
}
// A result for "Nitro 12 tháng" should open that duration, not the first SKU.
function matchedPackage(x, terms) {
  if (x.variants.length < 2) return null;
  const numbers = terms.filter((term) => /^\d+$/.test(term));
  if (numbers.length !== 1) return null;
  return (
    x.variants.find((v) => v.name.match(/(\d+) months?/)?.[1] === numbers[0]) ||
    null
  );
}
function storeCard(x, terms = [], selections = null) {
  const service = serviceBySlug.has(x.slug);
  const pack = service
    ? (x.variants.find((v) => v.id === selections?.get(x.slug)) ??
      matchedPackage(x, terms))
    : null;
  const caption = pack
    ? (x.section === "boost" && x.quantity
        ? `${x.quantity.min} Boost · `
        : "") + packageLabels(x)[x.variants.indexOf(pack)]
    : service
      ? x.variants.length > 1
        ? packageLabels(x).join("  ·  ")
        : serviceText[x.slug][lang]
      : kindLabel(x.decorType);
  const amount = pack?.minTotalCents
    ? money(pack.minTotalCents)
    : service
      ? servicePrice(x)
      : decorPrice(x);
  return `<article class="storeCard"><a href="#${x.slug}${pack ? "?variant=" + pack.id : ""}">
 ${service ? serviceArt(x) : browseMedia(x)}
 <div class="storeCopy"><strong>${esc(x.name)}</strong><small>${esc(caption)}</small>
 <span class="listOrigin">${icon(service ? "layers" : "tiles")}${esc(service ? shopText(x.section) : x.collectionName)}</span>
 <div class="storeMeta"><b>${amount}</b>
 ${x.upcoming ? "" : `<span class="supply">${service ? apiStatus(stageKey(pack || x.variants[0])) : apiStatus(x.slug, t(12))}</span>`}</div></div></a>${storeSave(x, pack)}${peek()}</article>`;
}
function storeRows(rows, terms = [], selections = null) {
  return `<div class="storeRows">${rows.map((x) => storeCard(x, terms, selections)).join("")}</div>`;
}
const decorTypeTerms = new Map(
  Object.entries(kindLabels).map(([key, labels]) => [
    key,
    " " + fold([...labels, ...storeText.decor].join(" ")),
  ]),
);
const storeIndex = new Map(
  services.map((x) => [
    x.slug,
    fold(
      [
        x.name,
        ...serviceText[x.slug],
        ...storeText[x.section],
        ...[0, 1, 2].flatMap((locale) => packageLabels(x, locale)),
      ].join(" "),
    ),
  ]),
);
let storeQuery = "",
  storeOrder = 0,
  listMode = false,
  storeFilter = blankStoreFilter(),
  visibleResults = size;
function resetStore() {
  storeQuery = "";
  storeOrder = 0;
  listMode = false;
  storeFilter = blankStoreFilter();
  visibleResults = size;
}
// The history entry carries an opaque index. Keep search terms only in this
// tab's memory, with a bounded lifetime and no URL or storage persistence.
const returnViews = new Map();
let returnId = 0,
  pendingDetailId = 0;
function rememberListing(link, detail = true) {
  const id = ++returnId;
  returnViews.set(id, {
    route: location.hash,
    decor: link.closest(".grid")
      ? { activeKind, q, col, page, sort, maxPrice, fav }
      : null,
    query: storeQuery,
    order: storeOrder,
    listMode,
    filter: storeFilter,
    limit: visibleResults,
    href: link.hash,
    offset: link.getBoundingClientRect().top,
  });
  if (returnViews.size > 20)
    returnViews.delete(returnViews.keys().next().value);
  pendingDetailId = detail ? id : 0;
  history.replaceState({ ...history.state, puniListing: id }, "");
  return id;
}
function noteDetailOrigin() {
  const view = returnViews.get(pendingDetailId);
  if (view && (view.target || view.href) === location.hash)
    history.replaceState({ ...history.state, puniOrigin: pendingDetailId }, "");
  pendingDetailId = 0;
}
function bindListingReturn(main) {
  const view = returnViews.get(history.state?.puniOrigin);
  if (!view) return;
  const back = main.querySelector(".trail a");
  if (!back) return;
  back.href = view.route || "#";
  back.innerHTML = icon("back") + t(24);
  back.onclick = (e) => {
    if (e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
    e.preventDefault();
    history.back();
  };
}
function resumeListing() {
  const view = returnViews.get(history.state?.puniListing);
  if (
    !view ||
    (view.route !== location.hash &&
      !(view.decor && location.hash === "#catalog"))
  )
    return null;
  if (view.decor)
    ({ activeKind, q, col, page, sort, maxPrice, fav } = view.decor);
  storeQuery = view.query;
  storeOrder = view.order;
  listMode = view.listMode;
  storeFilter = view.filter;
  visibleResults = view.limit;
  return view;
}
function returnToItem(view) {
  const link = Array.from(
    document.querySelectorAll(
      view.decor ? ".browse .grid article > a" : "main .storeCard a",
    ),
  ).find((el) => el instanceof HTMLAnchorElement && el.hash === view.href);
  if (!(link instanceof HTMLAnchorElement)) return false;
  link.focus({ preventScroll: true });
  const top = Math.max(
    $("header").offsetHeight + 8,
    Math.min(view.offset, innerHeight - 100),
  );
  scrollBy(0, link.getBoundingClientRect().top - top);
  return true;
}
// The cart can be opened directly from a listing or after trying several
// items. Reuse its in-memory snapshot, never the search string in the URL.
function openBag(originLink = null) {
  if (location.hash === "#cart") {
    $("main").focus({ preventScroll: true });
    scrollTo(0, 0);
    return;
  }
  let origin = history.state?.puniOrigin ?? history.state?.puniBag;
  if (
    !originLink &&
    ($(".browse .grid") ||
      ($("#storeSearch") &&
        (location.hash === "#products" || storeQuery.trim())))
  ) {
    const top = $("header").getBoundingClientRect().bottom;
    const links = Array.from(
      document.querySelectorAll(
        ".browse .grid article > a,#storeResults .storeCard > a",
      ),
    );
    originLink =
      links.find((el) => el.getBoundingClientRect().bottom > top + 32) ||
      links.at(-1);
  }
  if (originLink) origin = rememberListing(originLink, false);
  showBagRoute("#cart", origin);
}
function showBagRoute(hash, origin) {
  history.pushState(
    returnViews.has(origin) ? { puniBag: origin } : null,
    "",
    hash,
  );
  ticket++;
  $("details").open = false;
  render();
  $("main").focus({ preventScroll: true });
  scrollTo(0, 0);
}
function bindCartReturn(main) {
  const id = history.state?.puniBag;
  const view = returnViews.get(id);
  if (!view) return;
  const link = main.querySelector(".bagTrail a");
  const route =
    view.route === "#new-decor"
      ? view.route
      : view.decor
        ? "#catalog"
        : view.route || "#";
  link.href = route;
  if (!view.decor) link.innerHTML = icon("back") + shopText("products");
  link.onclick = (e) => {
    if (e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
    e.preventDefault();
    history.pushState({ puniListing: id }, "", route);
    ticket++;
    const previous = resumeListing();
    render();
    if (!previous || !returnToItem(previous)) {
      $("main").focus({ preventScroll: true });
      scrollTo(0, 0);
    }
  };
}
function serviceRoute(hash) {
  const id = hash.slice(1).split("?")[0];
  return serviceBySlug.has(id) ? id : hash.slice(1);
}
function storeHeading(title, link = "", text = copy("all")) {
  return `<div class="browseHeading"><h2 aria-live="polite">${esc(title)}</h2>${link ? `<a class="shopAll" href="#${link}">${text}${icon("arrow")}</a>` : ""}</div>`;
}
function storeEmpty(label) {
  return `<div class="storeEmpty">${icon("layers")}<h2>${label}</h2><a href="#products">${shopText("go")} ${icon("arrow")}</a></div>`;
}

function sortedItems(rows, terms) {
  if (!storeOrder) return rows;
  if (storeOrder === 3) {
    const collator = new Intl.Collator(langs[lang], {
      numeric: true,
      sensitivity: "base",
    });
    return rows.sort((a, b) => collator.compare(a.name, b.name));
  }
  const cents = (x) => storeCents(x, terms);
  return rows.sort((a, b) => {
    const left = cents(a),
      right = cents(b);
    // A contact-only listing has no price, including when descending.
    if (left === null || right === null)
      return Number(left === null) - Number(right === null);
    return storeOrder === 1 ? left - right : right - left;
  });
}
function showResultsPage(box, route, items, terms) {
  const rows = sortedItems(filterStore(items, terms, storeFilter), terms);
  const chips = storeFilterChips(storeFilter);
  const toggle = $("#shopFilter");
  toggle.hidden = false;
  toggle.classList.toggle("refined", chips.length > 0);
  toggle.setAttribute(
    "aria-label",
    browse("filter") + (chips.length ? " (" + chips.length + ")" : ""),
  );
  toggle.onclick = () => openShopFilters(items, terms, route);
  const count = rows.length.toLocaleString(langs[lang]);
  const plural = new Intl.PluralRules(langs[lang]).select(rows.length);
  const label =
    plural === "one"
      ? (terms.length
          ? ["kết quả", "match", "результат"]
          : ["sản phẩm", "product", "товар"])[lang]
      : lang === 2 && plural === "few"
        ? terms.length
          ? "результата"
          : "товара"
        : shopText(terms.length ? "matches" : "count");
  const modeText = shopText(listMode ? "gridView" : "listView");
  const animateResults = storeMotion.beforeGrid(box);
  box.innerHTML = `${chips.length ? `<div class="storeTags">${chips.map(([key, label]) => `<button data-drop-filter="${key}" aria-label="${t(19)} · ${esc(label)}">${esc(label)} ${icon("close")}</button>`).join("")}</div>` : ""}
  <div class="storeBar"><h2 aria-live="polite">${count} ${label}</h2>
 <div class="storeModes">${rows.length > 1 ? `<label class="storeOrder">${icon("sort")}<select id="storeOrder" aria-label="${browse("sort")}">${options([browse("picks"), t(9), t(10), browse("names")], storeOrder)}</select>${icon("downSmall")}</label>` : ""}${rows.length ? `<button id="switchStoreView" title="${modeText}" aria-label="${modeText}">${icon(listMode ? "tiles" : "rows")}</button>` : ""}</div></div>
 ${rows.length ? storeRows(rows.slice(0, visibleResults), terms) : `<div class="storeEmpty">${icon("search")}<p>${browse("none")}</p><button class="${chips.length ? "resetStoreFilter" : "clearStore"}">${chips.length ? shopText("clearFilters") : browse("clean")}</button></div>`}
 ${rows.length > visibleResults ? `<button class="loadStore">${shopText("more")} ${icon("downSmall")}</button>` : ""}`;
  const grid = box.querySelector(".storeRows");
  if (grid) {
    grid.classList.toggle("asList", listMode);
    animateResults();
    $("#switchStoreView").onclick = () => {
      const morph=discovery.layout(grid);
      listMode = !listMode;
      grid.classList.toggle("asList", listMode);
      morph();
      const button = $("#switchStoreView");
      button.title = shopText(listMode ? "gridView" : "listView");
      button.setAttribute("aria-label", button.title);
      button.innerHTML = icon(listMode ? "tiles" : "rows");
    };
  }
  for (const chip of box.querySelectorAll(
    "[data-drop-filter],.resetStoreFilter",
  )) {
    chip.onclick = () => {
      const key = chip.dataset.dropFilter;
      const next = key ? { ...storeFilter } : blankStoreFilter();
      if (key === "scope") {
        next.scope = "";
        next.kind = "";
      }
      if (key === "price") {
        next.pricing = "";
        next.cap = 0;
      }
      applyStoreFilter(route, next);
    };
  }
  const order = $("#storeOrder");
  if (order)
    order.onchange = () => {
      storeOrder = +order.value;
      visibleResults = size;
      storeResults(route);
      $("#storeOrder").focus({ preventScroll: true });
    };
  const load = $(".loadStore");
  if (load)
    load.onclick = () => {
      const start = visibleResults;
      visibleResults += size;
      grid.insertAdjacentHTML(
        "beforeend",
        rows
          .slice(start, visibleResults)
          .map((x) => storeCard(x, terms))
          .join(""),
      );
      if (visibleResults >= rows.length) load.remove();
      grid.children[start].querySelector("a").focus();
    };
}
function storeResults(route) {
  const home = !route,
    box = $("#storeResults");
  const words = decorWords(storeQuery);
  const results = words.length || route === "products";
  if (home) {
    $(".storePosters").hidden = !!results;
    $(".storeHero").hidden = !!results;
    $(".surpriseLink").hidden = !!results;
  }
  if (!results) {
    storeFilter = blankStoreFilter();
    $("#shopFilter").hidden = true;
    $("#shopFilter").onclick = null;
  }
  const matches = (s) => words.every((w) => s.includes(w));
  const serviceList = services.filter((x) => matches(storeIndex.get(x.slug)));
  if (results) {
    const decor = words.length
      ? catalogOrder.filter((x) =>
          matchesDecor(
            words,
            x,
            searchIndex.get(x.slug) + decorTypeTerms.get(x.decorType),
          ),
        )
      : catalogOrder;
    showResultsPage(box, route, [...serviceList, ...decor], words);
  } else if (home) {
    const featured = ["boost", "nitro", "members", "engagement"]
      .map((key) => services.find((x) => x.section === key))
      .filter(Boolean);
    const highlights = [catalogOrder[0], ...examples].slice(0, 4);
    box.innerHTML =
      storeHeading(shopText("services"), "products") +
      storeRows(featured) +
      (newDecor.length
        ? storeHeading(
            releaseTitle(),
            "new-decor",
            copy("all") + " (" + newDecor.length + ")",
          ) +
          storeRows(
            [...new Map(newDecor.map((x) => [x.decorType, x])).values()].slice(
              0,
              4,
            ),
          )
        : "") +
      shelfGroups() +
      storeHeading(browse("title"), "decor") +
      storeRows(highlights);
    bindStrip();
    $(".seeGroups").onclick = openGroups;
  } else {
    const entries = services.filter((x) => x.section === route);
    box.innerHTML = storeRows(entries);
    if (entries.length === 1) {
      const x = entries[0];
      const card = box.querySelector(".storeCard");
      card.classList.add("singleService");
      card.querySelector(".storeCopy small").textContent =
        serviceText[x.slug][lang];
      if (x.variants.length > 1) {
        const labels = packageLabels(x);
        card.insertAdjacentHTML(
          "beforeend",
          `<section class="packageLinks"><h2>${shopText("chooseTerm")}</h2>
          <div>${x.variants.map((v, i) => `<a href="#${x.slug}?variant=${v.id}"><strong>${esc(labels[i])}</strong><span>${v.minTotalCents === null ? shopText("contact") : money(v.minTotalCents)}</span>${icon("arrow")}</a>`).join("")}</div>
          ${x.quantity && x.section === "boost" ? `<small>${shopText("priceFor")} ${x.quantity.min} ${["Boost", "Boosts", "буста"][lang]}</small>` : ""}</section>`,
        );
      }
    }
  }
}
function showShop(main, route) {
  const title =
    route === "products" ? shopText("all") : shopText(route || "products");
  const search = shopText("search");
  main.innerHTML = `<div class="storeFront">${route ? `<div class="storeHead"><h1>${title}</h1><a class="shopAll" href="${route === "products" ? "#" : "#products"}">${route === "products" ? browse("home") : shopText("all")} ${icon("arrow")}</a></div>` : ""}
 <div class="storeDiscovery" role="search"><div class="searchBox">${icon("search")}<input id="storeSearch" type="search" aria-label="${search}" placeholder="${shopText("short")}" value="${esc(storeQuery)}">
 <button type="button" class="searchHint" aria-label="${tr("Tìm nhanh","Quick search","Быстрый поиск")}" aria-keyshortcuts="Control+k Meta+k" aria-haspopup="dialog"><span>${/Mac/i.test(navigator.platform)?"⌘ K":"Ctrl K"}</span>${icon("tiles")}</button><button class="clearStore" aria-label="${browse("clean")}">${icon("close")}</button></div><button id="shopFilter" hidden aria-haspopup="dialog" aria-controls="filterSheet">${icon("sliders")}<span>${browse("filter")}</span></button>${dealLinks()}</div>
 ${route ? "" : storeHero()}
 ${departmentLinks(route)}
 <section id="storeResults" aria-label="${shopText("products")}"></section></div>`;
  const input = $("#storeSearch");
  const searchNow = () => {
    storeQuery = input.value;
    $(".storeDiscovery .clearStore").hidden = !storeQuery;
    visibleResults = size;
    storeResults(route);
    suggestions(input);
  };
  input.oninput = searchNow;
  setupSearch(input);
  input.onfocus = () => {
    suggestions(input);
    if (innerWidth <= 640 && input.getBoundingClientRect().top > 180)
      $(".storeDiscovery").scrollIntoView({ block: "start" });
  };
  $(".storeDiscovery .clearStore").hidden = !storeQuery;
  $(".storeFront").onclick = (e) => {
    if (e.target.closest(".clearStore")) {
      input.value = "";
      searchNow();
      input.focus();
    }
  };
  storeResults(route);
}
const lookupItem = (id) => bySlug.get(id) || serviceBySlug.get(id);
function showStoreList(main, id) {
  const pinned = id === "saved",
    rows = (pinned ? [...saved].reverse() : recent)
      .map(lookupItem)
      .filter(Boolean);
  main.innerHTML = `<section class="storeFront"><div class="storeHead"><h1>${pinned ? t(11) : t(25)}</h1><a class="shopAll" href="#products">${shopText("products")} ${icon("arrow")}</a></div>
 ${rows.length ? storeRows(rows, [], pinned ? savedTerms : recentTerms) : storeEmpty(shopText(pinned ? "noSaved" : "noRecent"))}</section>`;
}
function packageLabels(x, locale = lang) {
  return x.variants.map((v) => {
    const months = /(\d+) months?/.exec(v.name)?.[1];
    return months
      ? [
          months + " tháng",
          v.name,
          months +
            " " +
            (months === "1" ? "месяц" : months === "3" ? "месяца" : "месяцев"),
        ][locale]
      : x.name;
  });
}
function showService(main, x) {
  const q = x.quantity,
    fmt = (n) => n.toLocaleString(langs[lang]);
  const param = new URLSearchParams(location.hash.split("?")[1] || "").get(
    "variant",
  );
  const selected =
    x.variants.find((v) => String(v.id) === param) ?? x.variants[0];
  const multiple = x.variants.length > 1;
  const labels = packageLabels(x);
  const variants = multiple
    ? x.variants
        .map(
          (v, i) =>
            `<li><label><input type="radio" name="servicePackage" value="${v.id}" ${v === selected ? "checked" : ""}><span>${esc(labels[i])}${v.minTotalCents !== null ? `<small>${money(v.minTotalCents)}</small>` : ""}</span></label></li>`,
        )
        .join("")
    : "";
  const previousBoost =
    x.section === "boost" && $("#boostInvite")
      ? { link: $("#boostInvite").value, quantity: $("#boostQuantity").value }
      : null;
  const peers = services.filter((y) => y.section === x.section && x !== y);
  const suggestions = peers.length ? peers : services.filter((y) => y !== x);
  main.innerHTML = `<div class="storeFront">
 <nav class="trail"><a href="#products">${icon("back")}${shopText("products")}</a>${icon("next", "sep")}<a href="#${x.section}">${shopText(x.section)}</a></nav>
 <section class="servicePage">${serviceArt(x)}
 <div class="serviceBody">${storeSave(x)}<h1>${esc(x.name)}</h1><p>${serviceText[x.slug][lang]}</p>
 <div class="servicePriceLine"><h2 aria-live="polite"></h2><span class="supply">${shopText("out")}</span>${discordFeed?.server ? `<button type="button" class="refreshPrice" data-sync-feed>${tr("Cập nhật giá", "Refresh price", "Обновить цену")}</button>` : ""}<small class="usdValue" hidden></small></div>
 ${multiple ? `<h3 id="packageTitle">${shopText("duration")}</h3><ul class="packageChoices" aria-labelledby="packageTitle">${variants}</ul>` : ""}
 ${x.section === "boost" ? boostFields() : q ? `<div class="serviceRange"><span>${shopText("amount")}</span><strong>${fmt(q.min)} – ${fmt(q.max)}</strong><small>${shopText("step")} ${fmt(q.step)}</small></div>` : ""}
 <p class="deliveryNote">${icon("info")}<span>${discordFeed ? tr("Bản xem trước chỉ lưu vào giỏ. Chưa thể đặt hàng.", "Preview cart only. Ordering is disabled.", "Только корзина для просмотра. Заказ недоступен.") : shopText(x.delivery)}</span></p>
 <div class="serviceButtons"><button type="button" class="violet" id="putService"></button><span id="watchSlot"></span></div>
 <a class="serviceLink">${multiple ? shopText("choose") : t(20)} ${icon("external")}</a>
 <small>${shopText("preview")}</small></div></section>
 ${storeHeading(shopText("related"), "products")}${storeRows(suggestions.slice(0, 4))}</div>`;
  const applyPackage = (v) => {
    if (multiple) {
      recentTerms.set(x.slug, v.id);
      const star = $(".servicePage .storeSave");
      star.dataset.term = String(v.id);
      star.setAttribute("aria-pressed", String(savedSelection(x.slug, v.id)));
      star.setAttribute(
        "aria-label",
        `${t(11)} · ${x.name} · ${labels[x.variants.indexOf(v)]}`,
      );
    }
    const label = labels[x.variants.indexOf(v)];
    $(".servicePriceLine h2").innerHTML =
      v.minTotalCents === null
        ? shopText("contact")
        : x.section === "boost" && q
          ? `${money(v.minTotalCents)} <span>${shopText("forBoost")} ${fmt(q.min)} Boost</span>`
          : money(v.minTotalCents);
    const usd = $(".usdValue");
    usd.hidden = cur === "USD" || !valid(fx) || v.minTotalCents === null;
    usd.textContent = usd.hidden
      ? ""
      : `${shopText("basePrice")} · ${money(v.minTotalCents, "USD")}`;
    wirePackage(x, v);
    if (x.section === "boost") setupBoost(x, v);
    const link = $(".serviceLink");
    link.href = `https://punistore.com/product/${x.slug}?variant=${v.id}`;
    link.setAttribute("aria-label", link.textContent.trim() + " · " + label);
  };
  applyPackage(selected);
  if (previousBoost) {
    $("#boostInvite").value = previousBoost.link;
    $("#boostQuantity").value = previousBoost.quantity;
    setupBoost(x, selected);
  }
  if (multiple)
    $(".packageChoices").onchange = (e) => {
      const v = x.variants.find((item) => String(item.id) === e.target.value);
      if (!v) return;
      history.replaceState(history.state, "", `#${x.slug}?variant=${v.id}`);
      applyPackage(v);
      storeMotion.pulse($(".servicePriceLine h2"),"priceChanged");
      persist();
    };
}
function toggleBookmark(button) {
  const key = button.dataset.bookmark;
  if (!lookupItem(key)) return;
  const term = Number(button.dataset.term);
  if (savedSelection(key, term)) {
    saved.delete(key);
    savedTerms.delete(key);
  } else {
    saved.add(key);
    if (serviceBySlug.get(key)?.variants.some((v) => v.id === term))
      savedTerms.set(key, term);
  }
  button.setAttribute("aria-pressed", String(saved.has(key)));
  storeMotion.bookmark(button,saved.has(key));
  if (location.hash === "#saved") {
    const position = [...document.querySelectorAll(".storeSave")].indexOf(
      button,
    );
    showStoreList($("main"), "saved");
    const actions = document.querySelectorAll(".storeSave");
    (
      actions[Math.min(position, actions.length - 1)] || $(".storeEmpty a")
    )?.focus({ preventScroll: true });
  }
  persist();
}

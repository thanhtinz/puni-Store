// Shared storefront for public services and Discord decor. A service SKU is
// never a decor/cart item, even when the two feeds share numeric variant IDs.
const services = SERVICE_DATA;
const serviceBySlug = new Map(services.map((x) => [x.slug, x]));
const storeSections = [
  "boost",
  "nitro",
  "decor",
  "members",
  "engagement",
  "manual-delivery",
];
const storeText = {
  products: ["Sản phẩm", "Products", "Товары"],
  all: ["Tất cả sản phẩm", "All products", "Все товары"],
  boost: ["Server Boost", "Server Boost", "Бусты"],
  nitro: ["Nitro", "Nitro", "Nitro"],
  decor: ["Decor", "Decor", "Декор"],
  members: ["Thành viên", "Members", "Участники"],
  engagement: ["Tương tác", "Engagement", "Активность"],
  "manual-delivery": ["Giao thủ công", "Manual delivery", "Вручную"],
  deals: ["Ưu đãi", "Deals", "Акции"],
  coupons: ["Mã giảm giá", "Coupons", "Промокоды"],
  services: ["Dịch vụ Discord", "Discord services", "Услуги Discord"],
  categories: ["Danh mục", "Categories", "Категории"],
  search: [
    "Tìm sản phẩm, dịch vụ, bộ sưu tập…",
    "Find products, services, collections…",
    "Поиск товаров, услуг и коллекций…",
  ],
  short: ["Tìm sản phẩm, dịch vụ…", "Search the store…", "Поиск по магазину…"],
  from: ["Từ", "From", "От"],
  contact: ["Liên hệ", "Contact us", "Уточнить цену"],
  out: ["Hết hàng", "Out of stock", "Нет в наличии"],
  go: ["Xem sản phẩm", "View products", "К товарам"],
  intro: ["Nâng cấp", "Level up", "Всё для"],
  end: ["Discord của bạn", "your Discord", "Discord"],
  summary: [
    "Nitro cho tài khoản, Boost cho máy chủ và những mẫu trang trí mang dấu ấn riêng.",
    "Nitro for your account, Boosts for your server and decor for your profile.",
    "Nitro для аккаунта, бусты для сервера и декор для вашего профиля.",
  ],
  packages: ["Gói dịch vụ", "Packages", "Пакеты"],
  amount: ["Số lượng", "Quantity", "Количество"],
  step: ["theo bội số của", "in steps of", "шаг"],
  more: ["Xem thêm", "Show more", "Показать ещё"],
  related: ["Dịch vụ khác", "More services", "Другие услуги"],
  manualEmpty: [
    "Chưa có sản phẩm giao thủ công",
    "No manual delivery items yet",
    "Пока нет товаров с ручной выдачей",
  ],
  manualNote: [
    "Mã, tài khoản và sản phẩm tùy chỉnh sẽ xuất hiện ở đây khi có hàng.",
    "Codes, accounts and custom items will appear here when available.",
    "Здесь появятся коды, аккаунты и индивидуальные товары.",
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
  "manual-delivery": "parcel",
};
const storeGlyphs = {
  gem: "M3 9l5-6h8l5 6-9 12-9-12Zm0 0h18M8 3l4 18 4-18",
  nitro: "M6 13a7 7 0 1 0 7-7H3m0 4h4m9 3a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  crowd:
    "M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 3a4 4 0 0 1 0 8m2 4a5 5 0 0 1 4 5v1",
  chat: "M3 11a9 8 0 1 1 5 7.2L3 21l1-6a8 8 0 0 1-1-4ZM8 11h.1m4 0h.1m4 0h.1",
  parcel: "m12 2 9 5v10l-9 5-9-5V7Zm0 20V12l9-5M3 7l9 5m-4.5-7.5 9 5",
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
  return `<section class="hero storeHero">
 <div class="heroWords"><small>${icon("sparkle")} PUNI STORE</small>
 <h1>${shopText("intro")}<br><em>${shopText("end")}</em></h1>
 <p>${shopText("summary")}</p>
 <div class="heroActions"><a class="btn" href="#products">${shopText("go")} ${icon("arrow")}</a></div></div>
 <div class="heroScene" aria-hidden="true">${orbit}<div class="shopOrbit"><i class="mascot heroPortrait"></i>${shopSymbol("nitro")}${shopSymbol("boost")}<i class="shopStar">✦</i><i class="shopStar">✦</i></div></div></section>`;
}
function departmentLinks(active = "") {
  return `<nav class="shopLinks" aria-label="${shopText("categories")}">${storeSections.map((key) => `<a href="#${key}" data-section="${key}" ${active === key ? 'aria-current="page"' : ""}>${shopSymbol(key)}<span>${shopText(key)}</span></a>`).join("")}</nav>`;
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
function storeSave(x) {
  return `<button class="saveFrame storeSave" data-bookmark="${x.slug}" aria-pressed="${saved.has(x.slug)}" aria-label="${t(11)} · ${esc(x.name)}">${icon("heart")}</button>`;
}
function storeCard(x) {
  const service = serviceBySlug.has(x.slug);
  return `<article class="storeCard"><a href="#${x.slug}">
 ${service ? serviceArt(x) : browseMedia(x)}
 <div class="storeCopy"><strong>${esc(x.name)}</strong><small>${service ? serviceText[x.slug][lang] : kindLabel(x.decorType)}</small>
 <b>${service ? servicePrice(x) : money(price(x))}</b>
 <span class="supply">${service ? shopText("out") : t(12)}</span>${icon("next")}</div></a>${storeSave(x)}</article>`;
}
function storeRows(rows) {
  return `<div class="storeRows">${rows.map(storeCard).join("")}</div>`;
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
  visibleResults = 24;
function storeHeading(title, link = "", text = copy("all")) {
  return `<div class="browseHeading"><h2 aria-live="polite">${esc(title)}</h2>${link ? `<a class="shopAll" href="#${link}">${text}${icon("arrow")}</a>` : ""}</div>`;
}
function storeEmpty(label) {
  return `<div class="storeEmpty">${icon("layers")}<h2>${label}</h2><a href="#products">${shopText("go")} ${icon("arrow")}</a></div>`;
}

function storeResults(route) {
  const home = !route,
    box = $("#storeResults");
  const words = fold(storeQuery.trim()).split(/\s+/).filter(Boolean);
  const matches = (s) => words.every((w) => s.includes(w));
  const serviceList = services.filter((x) => matches(storeIndex.get(x.slug)));
  if (words.length) {
    const decor = catalogOrder.filter((x) =>
      matches(searchIndex.get(x.slug) + decorTypeTerms.get(x.decorType)),
    );
    const rows = [...serviceList, ...decor];
    box.innerHTML =
      storeHeading(shopText("result") + " · " + rows.length) +
      (rows.length
        ? storeRows(rows.slice(0, visibleResults)) +
          (rows.length > visibleResults
            ? `<button class="loadStore">${shopText("more")}</button>`
            : "")
        : `<div class="storeEmpty"><p>${t(18)}</p><button class="clearStore">${browse("clean")}</button></div>`);
    if ($(".loadStore"))
      $(".loadStore").onclick = () => {
        const start = visibleResults;
        visibleResults += 24;
        storeResults(route);
        box.querySelectorAll(".storeCard a")[start]?.focus();
      };
    return;
  }
  if (home || route === "products") {
    const featured = ["boost", "nitro", "members", "engagement"]
      .map((key) => services.find((x) => x.section === key))
      .filter(Boolean);
    const highlights = [catalogOrder[0], ...examples].slice(0, 4);
    box.innerHTML =
      storeHeading(shopText("services"), home ? "products" : "") +
      storeRows(home ? featured : serviceList) +
      shelfGroups() +
      storeHeading(browse("title"), "decor") +
      storeRows(highlights);
    bindStrip();
    $(".seeGroups").onclick = openGroups;
  } else if (route === "manual-delivery") {
    box.innerHTML = `<div class="storeEmpty">${shopSymbol(route)}<h2>${shopText("manualEmpty")}</h2><p>${shopText("manualNote")}</p>
   <a href="https://punistore.com/manual-delivery">${t(20)} ${icon("external")}</a></div>`;
  } else {
    const entries = services.filter((x) => x.section === route);
    box.innerHTML = storeRows(entries);
    if (entries.length === 1) {
      const x = entries[0];
      const card = box.querySelector(".storeCard");
      card.classList.add("singleService");
      card.querySelector(".storeCopy small").after(
        Object.assign(document.createElement("span"), {
          className: "packageList",
          textContent: packageLabels(x).join("  /  "),
        }),
      );
    }
  }
}
function showShop(main, route) {
  const title =
    route === "products" ? shopText("all") : shopText(route || "products");
  const search = shopText("search");
  main.innerHTML = `<div class="storeFront">${route ? `<div class="storeHead"><h1>${title}</h1><a class="shopAll" href="${route === "products" ? "#" : "#products"}">${route === "products" ? browse("home") : shopText("all")} ${icon("arrow")}</a></div>` : storeHero()}
 <div class="storeDiscovery"><div class="searchBox">${icon("search")}<input id="storeSearch" type="search" aria-label="${search}" placeholder="${shopText("short")}" value="${esc(storeQuery)}">
 <button class="clearStore" aria-label="${browse("clean")}">${icon("close")}</button></div>${dealLinks()}</div>
 ${departmentLinks(route)}
 <section id="storeResults" aria-label="${shopText("products")}"></section></div>`;
  const input = $("#storeSearch");
  const searchNow = () => {
    storeQuery = input.value;
    $(".storeDiscovery .clearStore").hidden = !storeQuery;
    visibleResults = 24;
    storeResults(route);
  };
  input.oninput = searchNow;
  input.onfocus = () => {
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
 ${rows.length ? storeRows(rows) : storeEmpty(shopText(pinned ? "noSaved" : "noRecent"))}</section>`;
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
  const q = x.quantity;
  const fmt = (n) => n.toLocaleString(langs[lang]);
  const variants = packageLabels(x)
    .map(
      (label) =>
        `<li><span>${esc(label)}</span><span class="supply">${shopText("out")}</span></li>`,
    )
    .join("");
  const peers = services.filter((y) => y.section === x.section && x !== y);
  const suggestions = peers.length ? peers : services.filter((y) => y !== x);
  main.innerHTML = `<div class="storeFront">
 <nav class="trail"><a href="#products">${icon("back")}${shopText("products")}</a>${icon("next", "sep")}<a href="#${x.section}">${shopText(x.section)}</a></nav>
 <section class="servicePage">${serviceArt(x)}
 <div class="serviceBody">${storeSave(x)}<h1>${esc(x.name)}</h1><p>${serviceText[x.slug][lang]}</p>
 <h2>${servicePrice(x)}</h2>
 <h3>${shopText("packages")}</h3><ul>${variants}</ul>
 ${q ? `<p class="serviceRange">${shopText("amount")} · ${fmt(q.min)} – ${fmt(q.max)} · ${shopText("step")} ${fmt(q.step)}</p>` : ""}
 <a class="serviceLink" href="https://punistore.com/product/${x.slug}?variant=${x.variants[0].id}">${t(20)} ${icon("external")}</a>
 <small>${shopText("preview")}</small></div></section>
 ${storeHeading(shopText("related"), "products")}${storeRows(suggestions.slice(0, 4))}</div>`;
}
function toggleBookmark(button) {
  const key = button.dataset.bookmark;
  if (!lookupItem(key)) return;
  if (saved.has(key)) saved.delete(key);
  else saved.add(key);
  button.setAttribute("aria-pressed", String(saved.has(key)));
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

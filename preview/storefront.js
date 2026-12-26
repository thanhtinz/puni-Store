// Shared storefront for public services and Discord decor. A service SKU is
// never a decor/cart item, even when the two feeds share numeric variant IDs.
const services = SERVICE_DATA;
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
  intro: ["Discord theo", "Your Discord,", "Discord"],
  end: ["cách của bạn", "your style", "в твоём стиле"],
  summary: [
    "Khám phá Nitro, Boost và những bộ sưu tập dành cho hồ sơ của bạn.",
    "Explore Nitro, server boosts and collections for your profile.",
    "Откройте для себя Nitro, бусты и коллекции для профиля.",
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
  return `<section class="hero storeHero">
 <div class="heroWords"><h1>${shopText("intro")}<br><em>${shopText("end")}</em></h1>
 <p>${shopText("summary")}</p>
 <div class="heroActions"><a class="btn" href="#products">${shopText("go")} ${icon("arrow")}</a></div></div></section>`;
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
function storeSave(x) {
  return `<button class="saveFrame storeSave" data-bookmark="${x.slug}" aria-pressed="${saved.has(x.slug)}" aria-label="${t(11)} · ${esc(x.name)}">${icon("heart")}</button>`;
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
function storeCard(x, terms = []) {
  const service = serviceBySlug.has(x.slug);
  const pack = service ? matchedPackage(x, terms) : null;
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
      : money(price(x));
  return `<article class="storeCard"><a href="#${x.slug}${pack ? "?variant=" + pack.id : ""}">
 ${service ? serviceArt(x) : browseMedia(x)}
 <div class="storeCopy"><strong>${esc(x.name)}</strong><small>${esc(caption)}</small>
 <div class="storeMeta"><b>${amount}</b>
 <span class="supply">${service ? shopText("out") : t(12)}</span></div></div></a>${storeSave(x)}</article>`;
}
function storeRows(rows, terms = []) {
  return `<div class="storeRows">${rows.map((x) => storeCard(x, terms)).join("")}</div>`;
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
  visibleResults = size;
function resetStore() {
  storeQuery = "";
  storeOrder = 0;
  visibleResults = size;
}
// The history entry carries an opaque index. Keep search terms only in this
// tab's memory, with a bounded lifetime and no URL or storage persistence.
const returnViews = new Map();
let returnId = 0,
  pendingDetailId = 0;
function rememberListing(link) {
  const id = ++returnId;
  returnViews.set(id, {
    route: location.hash,
    query: storeQuery,
    order: storeOrder,
    limit: visibleResults,
    href: link.hash,
    offset: link.getBoundingClientRect().top,
  });
  if (returnViews.size > 20)
    returnViews.delete(returnViews.keys().next().value);
  pendingDetailId = id;
  history.replaceState({ ...history.state, puniListing: id }, "");
}
function noteDetailOrigin() {
  const view = returnViews.get(pendingDetailId);
  if (view && view.href === location.hash)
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
  if (!view || view.route !== location.hash) return null;
  storeQuery = view.query;
  storeOrder = view.order;
  visibleResults = view.limit;
  return view;
}
function returnToItem(view) {
  const link = Array.from(document.querySelectorAll("main .storeCard a")).find(
    (el) => el instanceof HTMLAnchorElement && el.hash === view.href,
  );
  if (!(link instanceof HTMLAnchorElement)) return false;
  link.focus({ preventScroll: true });
  const top = Math.max(
    $("header").offsetHeight + 8,
    Math.min(view.offset, innerHeight - 100),
  );
  scrollBy(0, link.getBoundingClientRect().top - top);
  return true;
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
  const cents = (x) =>
    serviceBySlug.has(x.slug)
      ? (matchedPackage(x, terms)?.minTotalCents ?? x.from)
      : price(x);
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
  const rows = sortedItems(items, terms);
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
  box.innerHTML = `<div class="storeBar"><h2 aria-live="polite">${count} ${label}</h2>
 ${rows.length > 1 ? `<label class="storeOrder">${icon("sort")}<select id="storeOrder" aria-label="${browse("sort")}">${options([browse("picks"), t(9), t(10), browse("names")], storeOrder)}</select>${icon("downSmall")}</label>` : ""}</div>
 ${rows.length ? storeRows(rows.slice(0, visibleResults), terms) : `<div class="storeEmpty"><p>${t(18)}</p><button class="clearStore">${browse("clean")}</button></div>`}
 ${rows.length > visibleResults ? `<button class="loadStore">${shopText("more")} ${icon("downSmall")}</button>` : ""}`;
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
      const grid = box.querySelector(".storeRows");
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
  const words = fold(storeQuery.trim()).split(/\s+/).filter(Boolean);
  if (home) $(".storeHero").hidden = words.length > 0;
  const matches = (s) => words.every((w) => s.includes(w));
  const serviceList = services.filter((x) => matches(storeIndex.get(x.slug)));
  if (words.length || route === "products") {
    const decor = words.length
      ? catalogOrder.filter((x) =>
          matches(searchIndex.get(x.slug) + decorTypeTerms.get(x.decorType)),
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
      const durations = document.createElement("span");
      durations.className = "packageList";
      durations.textContent = packageLabels(x).join("  ·  ");
      card.querySelector(".storeCopy small").after(durations);
    }
  }
}
function showShop(main, route) {
  const title =
    route === "products" ? shopText("all") : shopText(route || "products");
  const search = shopText("search");
  main.innerHTML = `<div class="storeFront">${route ? `<div class="storeHead"><h1>${title}</h1><a class="shopAll" href="${route === "products" ? "#" : "#products"}">${route === "products" ? browse("home") : shopText("all")} ${icon("arrow")}</a></div>` : ""}
 <div class="storeDiscovery"><div class="searchBox">${icon("search")}<input id="storeSearch" type="search" aria-label="${search}" placeholder="${shopText("short")}" value="${esc(storeQuery)}">
 <button class="clearStore" aria-label="${browse("clean")}">${icon("close")}</button></div>${dealLinks()}</div>
 ${route ? "" : storeHero()}
 ${departmentLinks(route)}
 <section id="storeResults" aria-label="${shopText("products")}"></section></div>`;
  const input = $("#storeSearch");
  const searchNow = () => {
    storeQuery = input.value;
    $(".storeDiscovery .clearStore").hidden = !storeQuery;
    visibleResults = size;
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
  const peers = services.filter((y) => y.section === x.section && x !== y);
  const suggestions = peers.length ? peers : services.filter((y) => y !== x);
  main.innerHTML = `<div class="storeFront">
 <nav class="trail"><a href="#products">${icon("back")}${shopText("products")}</a>${icon("next", "sep")}<a href="#${x.section}">${shopText(x.section)}</a></nav>
 <section class="servicePage">${serviceArt(x)}
 <div class="serviceBody">${storeSave(x)}<h1>${esc(x.name)}</h1><p>${serviceText[x.slug][lang]}</p>
 <div class="servicePriceLine"><h2 aria-live="polite"></h2><span class="supply">${shopText("out")}</span></div>
 ${multiple ? `<h3 id="packageTitle">${shopText("duration")}</h3><ul class="packageChoices" aria-labelledby="packageTitle">${variants}</ul>` : ""}
 ${q ? `<div class="serviceRange"><span>${shopText("amount")}</span><strong>${fmt(q.min)} – ${fmt(q.max)}</strong><small>${shopText("step")} ${fmt(q.step)}</small></div>` : ""}
 <p class="deliveryNote">${icon("info")}<span>${shopText(x.delivery)}</span></p>
 <a class="serviceLink">${multiple ? shopText("choose") : t(20)} ${icon("external")}</a>
 <small>${shopText("preview")}</small></div></section>
 ${storeHeading(shopText("related"), "products")}${storeRows(suggestions.slice(0, 4))}</div>`;
  const applyPackage = (v) => {
    const label = labels[x.variants.indexOf(v)];
    $(".servicePriceLine h2").innerHTML =
      v.minTotalCents === null
        ? shopText("contact")
        : x.section === "boost" && q
          ? `${money(v.minTotalCents)} <span>${shopText("forBoost")} ${fmt(q.min)} Boost</span>`
          : money(v.minTotalCents);
    const link = $(".serviceLink");
    link.href = `https://punistore.com/product/${x.slug}?variant=${v.id}`;
    link.setAttribute("aria-label", link.textContent.trim() + " · " + label);
  };
  applyPackage(selected);
  if (multiple)
    $(".packageChoices").onchange = (e) => {
      const v = x.variants.find((item) => String(item.id) === e.target.value);
      if (!v) return;
      history.replaceState(history.state, "", `#${x.slug}?variant=${v.id}`);
      applyPackage(v);
    };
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

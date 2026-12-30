// Storefront state. Only the loopback fixture server can accept test orders.
const localLab =
  location.protocol === "http:" &&
  location.hostname === "127.0.0.1" &&
  document.documentElement.hasAttribute("data-shop-lab");
const labToken = document.documentElement.getAttribute("data-shop-lab");
document.documentElement.removeAttribute("data-shop-lab");
const tr = (vi, en, ru) => [vi, en, ru][lang];
const accountTitle = () => tr("Tài khoản", "Account", "Аккаунт");
const detailsTitle = () => tr("Xem chi tiết", "View details", "Подробнее");
const decorChecks = new Map();
function decorState(id) {
  const row = decorChecks.get(id);
  return row?.until > Date.now() ? row.state : "unknown";
}
function decorLabel(id) {
  switch (decorState(id)) {
    case "available":
      return tr("Còn hàng", "Available", "В наличии");
    case "paused":
      return t(12);
    case "changed":
      return tr("Giá đã thay đổi", "Price changed", "Цена изменилась");
    case "failed":
      return tr("Chưa kiểm tra được", "Check failed", "Ошибка проверки");
    default:
      return tr("Chưa kiểm tra", "Not checked", "Не проверено");
  }
}
function apiStatus(id, fallback = shopText("out")) {
  if (!discordFeed)
    return availableOffers.has(id)
      ? tr("Có hàng thử", "Test stock", "Тестовый запас")
      : fallback;
  if (id.startsWith("decor-"))
    return discordFeed.server ? decorLabel(id) : fallback;
  const item = discordFeed.offers[id];
  if (
    !item ||
    !discordFeed.retailAt ||
    Date.now() - discordFeed.retailAt > 120000
  )
    return tr("Cần cập nhật", "Refresh needed", "Обновите данные");
  return item.open
    ? tr("Còn hàng", "Available", "В наличии")
    : tr("Tạm ngưng", "Paused", "Недоступно");
}
if (discordFeed?.server) {
  let updating = false;
  document.addEventListener("click", async (e) => {
    const button =
      e.target instanceof Element ? e.target.closest("[data-sync-feed]") : null;
    if (updating || !(button instanceof HTMLButtonElement)) return;
    updating = true;
    button.disabled = true;
    button.textContent = tr("Đang tải…", "Loading…", "Загрузка…");
    try {
      const response = await fetch("/api/discord", {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(42000),
      });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!data?.offers) throw Error();
      Object.assign(discordFeed, data);
      syncPublicPrices();
      boostApprovals.clear();
      render();
    } catch {
      button.textContent = tr("Thử lại", "Retry", "Повторить");
    } finally {
      button.disabled = false;
      updating = false;
    }
  });
}
const quoteLabel = () =>
  tr(
    "Chưa gồm món cần báo giá",
    "Excludes items awaiting quotes",
    "Без товаров с ценой по запросу",
  );
const knownOnly = () => tr("Tạm tính", "Subtotal", "Подытог");
const demoBadge = () =>
  tr("Bản thử · Không thu tiền", "Preview · No charges", "Тест · Без оплаты");
const stageKey = (v) => "svc-" + v.id;
const staged = new Map();
for (const item of services)
  for (const offer of item.variants)
    staged.set(stageKey(offer), {
      slug: stageKey(offer),
      name: item.name,
      service: item,
      offer,
    });
const lineItem = (k) => staged.get(k) || bySlug.get(k);
const canAdd = (id) => {
  const row = lineItem(id);
  return Boolean(row && !row.upcoming);
};
const lineHref = (x) =>
  "#" + (x.service ? x.service.slug + "?variant=" + x.offer.id : x.slug);
function lineText(x, quantity = boostCount(x.slug)) {
  if (!x.service) return x.collectionName + " · " + kindLabel(x.decorType);
  const s = x.service;
  return (
    (s.section === "boost" ? quantity + " Boost · " : "") +
    packageLabels(s)[s.variants.indexOf(x.offer)]
  );
}
const linePrice = (x) =>
  isBoost(x.slug) && x.offer.minTotalCents !== null
    ? (x.offer.minTotalCents * boostCount(x.slug)) / 2
    : x.service
      ? x.offer.minTotalCents
      : price(x);
const lineMoney = (x) =>
  x.upcoming
    ? comingSoon()
    : linePrice(x) === null
      ? shopText("contact")
      : money(linePrice(x));
const lineArt = (x, lazy = false) =>
  x.service ? serviceArt(x.service) : frame(x, lazy);
const selectedLines = () =>
  selectedItems([...cart].map(lineItem).filter(Boolean));
const watches = new Set(),
  parked = new Set();
let searches = [],
  drafts = [],
  labAccount = null,
  labEpoch = 0,
  activeCoupon = "",
  checkoutKey = "",
  couponResult = null;
function clearShopping() {
  giftPlan = null;
  Object.assign(pickState, freshPick());
  mysteries.clear();
  acceptedDecorPrices.clear();
  decorChecks.clear();
  searches = [];
  drafts = [];
  if ($("#boostInvite")) {
    $("#boostInvite").value = "";
    $("#boostQuantity").value = "2";
  }
  boostQty.clear();
  boostApprovals.clear();
  watches.clear();
  parked.clear();
  labAccount = null;
  labEpoch++;
  activeCoupon = "";
  couponResult = null;
  checkoutKey = "";
  $("#quickView")?.close();
  $("#quickView")?.replaceChildren();
}
function pinLine(id) {
  const x = lineItem(id);
  if (!x.service) return;
  parked.add(id);
  saved.add(x.service.slug);
  savedTerms.set(x.service.slug, x.offer.id);
}
function lineLink(id, hidden = false) {
  const x = lineItem(id);
  if (hidden)
    return `<div class="orderLine"><span class="orderThumb wrappedGift">${giftArt}</span><span><strong>${surpriseTitle()}</strong><small>${surpriseHint()}</small></span><b>${lineMoney(x)}</b></div>`;
  return `<a class="orderLine" href="${lineHref(x)}"><span class="orderThumb">${lineArt(x, true)}</span><span><strong>${esc(x.name)}</strong><small>${esc(lineText(x))}</small></span><b>${lineMoney(x)}</b></a>`;
}
function addProduct(key) {
  if (!canAdd(key)) return;
  cart.add(key);
  unchecked.delete(key);
  cartEdit = null;
  openBag();
}
function watchButton(id) {
  return `<button type="button" class="watchProduct" data-watch="${id}" aria-pressed="${watches.has(id)}">${icon(watches.has(id) ? "tick" : "bell")}${watches.has(id) ? tr("Đang theo dõi", "Watching", "В списке") : tr("Theo dõi khi có hàng", "Watch availability", "Следить за наличием")}</button>`;
}
function wirePackage(x, offer) {
  const id = stageKey(offer);
  $(".servicePriceLine .supply").textContent = apiStatus(id);

  $("#putService").textContent = cart.has(id) ? copy("added") : t(13);
  $("#putService").onclick = () => addProduct(id);
  $("#watchSlot").innerHTML = watchButton(id);
}
function openItemPreview(link) {
  const x = lookupItem(link.hash.slice(1).split("?")[0]);
  if (!x) return;
  const svc = !!serviceBySlug.get(x.slug);
  const box = $("#quickView");
  const chosen = svc
    ? x.variants.find((v) => link.hash.endsWith("?variant=" + v.id)) ||
      x.variants[0]
    : null;
  const id = svc ? stageKey(chosen) : x.slug;
  const row = lineItem(id);
  const multi = svc && x.variants.length > 1;
  box.innerHTML = `<button class="closePeek" aria-label="${tr("Đóng", "Close", "Закрыть")}" autofocus>${icon("close")}</button><div class="peekArt">${lineArt(row)}</div><small>${esc(lineText(row))}</small><h2 id="peekTitle">${esc(x.name)}</h2><div class="peekCost">${lineMoney(row)} <span class="supply">${row.upcoming ? "" : apiStatus(id, svc ? shopText("out") : t(12))}</span></div><div class="peekActions"><a class="violet" href="${lineHref(row)}">${multi ? shopText("chooseTerm") : detailsTitle()} ${icon("arrow")}</a>${multi || !canAdd(id) ? "" : `<button class="soft" id="quickAdd">${cart.has(id) ? copy("added") : t(13)}</button>`}</div>`;
  box.querySelector(".closePeek").onclick = () => box.close();
  box.querySelector("a").onclick = (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    rememberListing(link);
    const view = returnViews.get(pendingDetailId);
    if (view) view.target = lineHref(row);
    box.close();
  };
  if ($("#quickAdd"))
    $("#quickAdd").onclick = () => {
      box.close();
      cart.add(id);
      unchecked.delete(id);
      openBag(link);
    };
  box.onclose = () => box.replaceChildren();
  box.showModal();
  discovery.expand(link,box);
}
const peek = () =>
  `<button class="peek" title="${tr("Xem nhanh", "Quick view", "Быстрый просмотр")}" aria-label="${tr("Xem nhanh", "Quick view", "Быстрый просмотр")}">${icon("eye")}</button>`;

function serviceCartLine(item) {
  const id = item.slug,
    name = esc(item.name),
    label = esc(lineText(item));
  return `<div class="line cartRow">
<label class="bagCheck"><input type="checkbox" data-bag-check="${id}" aria-label="${cartT("select")} · ${name} ${label}" ${unchecked.has(id) ? "" : "checked"}></label>
<a class="thumbLink" href="${lineHref(item)}" aria-label="${name}">${lineArt(item)}</a>
<div class="itemText"><small>${shopText(item.service.section)}</small><a href="${lineHref(item)}">${name}</a>
<div class="lineInfo">${label}</div>${boostTarget(id)}
<div class="cartActions">${["later", "remove"]
    .map((op, i) => {
      const title = i ? t(19) : cartT("later");
      return `<button class="cartText" data-${op}="${id}" title="${title}" aria-label="${title} · ${name} ${label}">${icon(i ? "bin" : "heart")}<span>${title}</span></button>`;
    })
    .join("")}</div></div>
<div class="rowCost"><strong>${lineMoney(item)}</strong>${cur !== "USD" && linePrice(item) !== null ? "<small>" + money(linePrice(item), "USD") + "</small>" : ""}<span class="availability">${apiStatus(id)}</span></div></div>`;
}
function collectionPage() {
  const root = $("#collectionPage");
  if (!root) return;
  const all =
    latestPage() && col
      ? newDecor.filter((x) => x.collectionName === col)
      : groups.get(col);
  if (!all?.length) {
    root.replaceChildren();
    return;
  }
  const banner = coverByGroup[all[0].collectionSlug];
  root.innerHTML = `<section class="collectionCover">${banner ? `<img alt="" src="${esc(banner)}" referrerpolicy="no-referrer">` : ""}<div><small>${t(5)} · ${all.length}</small><h2>${esc(col)}</h2><button class="soft" id="browseCollections">${icon("layers")} ${copy("all")}</button></div></section>`;
  $("#browseCollections").onclick = openGroups;
}
function setupSearch(input) {
  const panel = document.createElement("div");
  panel.id = "matches";
  panel.setAttribute("role","listbox");
  panel.setAttribute("aria-label",tr("Gợi ý tìm kiếm","Search suggestions","Подсказки поиска"));
  panel.hidden = true;
  input.closest(".searchBox").append(panel);
  panel.onpointerdown = (e) => e.preventDefault();
  input.setAttribute("autocomplete", "off");
  input.setAttribute("role","combobox");
  input.setAttribute("aria-autocomplete","list");
  input.setAttribute("aria-controls", "matches");
  input.setAttribute("aria-expanded","false");
  const hide = () => {
    panel.hidden = true;
    input.removeAttribute("aria-activedescendant");
    input.setAttribute("aria-expanded", "false");
  };
  input.closest(".searchBox").addEventListener("focusout", (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) hide();
  });
  input.addEventListener("search", () => rememberSearch(input.value));
  input.closest(".searchBox").addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      input.focus();
      hide();
      e.preventDefault();
    }
    if (e.target !== input || e.isComposing) return;
    if (panel.hidden && ["ArrowDown","ArrowUp"].includes(e.key)) suggestions(input);
    const options=Array.from(panel.querySelectorAll("[role=option]"));
    const index=options.findIndex(n=>n.getAttribute("aria-selected")==="true");
    if(e.key==="Enter"){
      e.preventDefault();
      if(!panel.hidden && index>=0) options[index].click();
      else {rememberSearch(input.value); hide();}
    }
    if (["ArrowDown","ArrowUp"].includes(e.key)) {
      if(panel.hidden)return;
      if(!options.length)return;
      e.preventDefault();
      const n=e.key==="ArrowDown"?(index+1)%options.length:index<1?options.length-1:index-1;
      for(const [i,option] of options.entries())option.setAttribute("aria-selected",String(i===n));
      input.setAttribute("aria-activedescendant",options[n].id);
      options[n].scrollIntoView({block:"nearest"});
    }
  });
}
function rememberSearch(s) {
  if (/^https?:/i.test(s.trim()) || discordSku(s)) return;
  const term = s.trim().slice(0, 80);
  if (term)
    searches = [term, ...searches.filter((x) => x !== term)].slice(0, 5);
}
function suggestions(input) {
  const panel = $("#matches");
  if (!panel) return;
  const value = input.value.trim();
  const words = decorWords(value);
  input.removeAttribute("aria-activedescendant");
  const labels = value
    ? [
        ...new Set(
          [...services, ...catalogOrder]
            .filter((x) => matchesDecor(words, x, fold(x.name)))
            .map((x) => x.name),
        ),
      ].slice(0, 4)
    : searches;
  panel.hidden = !labels.length || document.activeElement !== input;
  input.setAttribute("aria-expanded", String(!panel.hidden));
  panel.innerHTML =
    labels
      .map(
        (x, i) =>
          `<button role="option" id="suggestion-${i}" aria-selected="false" tabindex="-1" type="button" data-suggest="${i}">${value ? discovery.suggestion(x) : icon("back")+esc(x)}</button>`,
      )
      .join("") +
    (!value && labels.length
      ? `<button role="option" aria-selected="false" id="forgetSearch" tabindex="-1" type="button">${t(19)} · ${tr("Lịch sử tìm kiếm", "Search history", "История поиска")}</button>`
      : "");
  panel.onclick = (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    input.removeAttribute("aria-activedescendant");
    if (btn.id === "forgetSearch") {
      searches = [];
      input.focus();
      panel.hidden = true;
      input.setAttribute("aria-expanded", "false");
      return;
    }
    input.value = labels[+btn.dataset.suggest];
    rememberSearch(input.value);
    input.focus();
    input.dispatchEvent(new Event("input"));
    panel.hidden = true;
    input.setAttribute("aria-expanded", "false");
  };
}
const themeText = () =>
  document.documentElement.dataset.theme === "dark"
    ? tr("Chế độ sáng", "Light mode", "Светлая тема")
    : tr("Chế độ tối", "Dark mode", "Тёмная тема");
function switchTheme() {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  persist();
  $("#themeBtn").setAttribute("aria-checked",String(root.dataset.theme==="dark"));
  $("#themeBtn").title = themeText();

}
function enhanceStore(main, id, x) {
  $("header details").insertAdjacentHTML(
    "beforebegin",
    `<button type="button" id="themeBtn" role="switch" aria-checked="${document.documentElement.dataset.theme==="dark"}" aria-label="${tr("Chế độ tối","Dark mode","Тёмная тема")}" title="${themeText()}"><span aria-hidden="true" class="u447-b">/*THEME_ART*/</span></button>`,
  );
  $("header .headerCart").insertAdjacentHTML(
    "afterend",
    `<a id="headerAccount" href="#account" title="${accountTitle()}" aria-label="${accountTitle()}" ${id === "account" ? 'aria-current="page"' : ""}>${discordAvatar ? `<img data-discord-avatar referrerpolicy="no-referrer" alt="" src="${esc(discordAvatar)}">` : icon("person")}<span>${accountTitle()}</span></a>`,
  );
  $("#themeBtn").onclick = () => discovery.theme(switchTheme);
  const detail = x || serviceBySlug.has(id);
  $("#dock").hidden = !!detail || id === "checkout";
  $("#dock").innerHTML = [
    ["", "home", browse("home")],
    ["products", "tiles", shopText("products")],
    ["saved", "heart", t(11)],
    ["recent", "back", t(25)],
  ]
    .map(
      ([hash, glyph, text]) =>
        `<a href="#${hash}" ${hash === id || (hash === "products" && (storeSections.includes(id) || id === "catalog" || id === "new-decor" || id === "random")) ? 'aria-current="page"' : ""}>${icon(glyph)}${text}</a>`,
    )
    .join("");
  if (detail && !x?.upcoming) {
    if (x)
      $("#add")
        .closest(".detailActions")
        .insertAdjacentHTML("afterend", watchButton(x.slug));
    const target = x ? $("#add") : $("#putService");
    const mobile = document.createElement("div");
    mobile.id = "stickBuy";
    mobile.innerHTML = `<strong></strong><button class="violet"></button>`;
    main.append(mobile);
    const update = () => {
      if (!target.isConnected) return;
      mobile.querySelector("strong").textContent = x
        ? money(price(x))
        : $(".servicePriceLine h2").textContent;
      mobile.querySelector("button").textContent = target.textContent;
      mobile.querySelector("button").disabled = target.disabled;
      mobile.hidden =
        target.getBoundingClientRect().top < innerHeight - 30 &&
        target.getBoundingClientRect().bottom > 65;
    };
    update();
    mobile.querySelector("button").onclick = () => target.click();
    const watch = new IntersectionObserver(
      () => {
        if (!target.isConnected) {
          watch.disconnect();
          return;
        }
        update();
      },
      { rootMargin: "-65px 0px -30px 0px" },
    );
    watch.observe(target);
    target.closest(".serviceBody")?.addEventListener("change", update);
  }
}
document.addEventListener(
  "click",
  async (e) => {
    if (!(e.target instanceof Element)) return;
    const btn = e.target.closest(".peek");
    if (btn) {
      const link = btn.closest("article").querySelector("a");
      openItemPreview(link);
      return;
    }
    const watch = e.target.closest("[data-watch]");
    if (watch instanceof HTMLButtonElement) {
      const id = watch.dataset.watch;
      if (!lineItem(id)) return;
      if (localLab) {
        watch.disabled = true;
        try {
          await lab("watch", { key: id, enabled: !watches.has(id) });
        } catch {
          watch.disabled = false;
          watch.textContent = tr("Thử lại", "Try again", "Повторить");
          return;
        }
        labAccount = null;
      }
      if (watches.has(id)) watches.delete(id);
      else watches.add(id);
      persist();
      if (location.hash === "#account") render();
      else if (watch.isConnected) {
        watch.outerHTML = watchButton(id);
        $("[data-watch]")?.focus();
      }
    }
    if (e.target.closest("#storeResults article a") && $("#storeSearch"))
      rememberSearch($("#storeSearch").value);
  },
  true,
);

/* Keep the source amount in USD cents. Round once at the end, then disclose
   any difference between the total and the sum of the displayed rows. */
const units = (currency) => (currency === "VND" ? 1 : 100);
function minor(cents, currency) {
  if (!Number.isSafeInteger(cents) || cents < 0) throw Error("USD cents");
  if (currency === "USD") return cents;
  const [coefficient, exponent = "0"] = String(fx.rates[currency]).split("e");
  const [whole, fraction = ""] = coefficient.split(".");
  const numerator =
    BigInt(cents) * BigInt(whole + fraction) * BigInt(units(currency));
  const denominator = 100n * 10n ** BigInt(fraction.length - Number(exponent));
  return Number((numerator + denominator / 2n) / denominator);
}
function formatMinor(value, currency) {
  return new Intl.NumberFormat(langs[lang], {
    style: "currency",
    currency,
    currencyDisplay: "code",
  }).format(value / units(currency));
}
function money(cents, currency = cur) {
  if (!valid(fx)) currency = "USD";
  return (
    (currency === "USD" ? "" : "≈ ") +
    formatMinor(minor(cents, currency), currency)
  );
}

const cartWords = {
  empty: ["Giỏ hàng đang trống", "Your cart is empty", "Корзина пока пуста"],
  hint: [
    "Khám phá sản phẩm và dịch vụ cho Discord của bạn.",
    "Explore products and services for your Discord.",
    "Откройте для себя товары и услуги для Discord.",
  ],
  similar: [
    "Gợi ý từ cùng bộ sưu tập",
    "From the same collections",
    "Из тех же коллекций",
  ],
  jump: ["Xem tổng cộng", "View total", "К итогу"],
  more: ["Chọn thêm mẫu", "Explore more", "Выбрать ещё"],
  later: ["Để xem sau", "Save for later", "Отложить"],
  moved: [
    "Đã lưu vào Yêu thích",
    "Saved to favorites",
    "Добавлено в избранное",
  ],
  deleted: ["Đã bỏ khỏi giỏ", "Removed from cart", "Убрано из корзины"],
  undo: ["Hoàn tác", "Undo", "Отменить"],
  saved: ["Mẫu đã lưu", "Saved items", "Сохранённые рамки"],
  summary: ["Tóm tắt đơn hàng", "Order summary", "Состав заказа"],
  original: ["Giá gốc", "Base price", "Базовая цена"],
  display: ["Tiền hiển thị", "Display currency", "Валюта цен"],
  closed: [
    "Chưa thể thanh toán vì có sản phẩm chưa mở bán.",
    "Checkout is unavailable because an item is not on sale yet.",
    "Оплата недоступна, поскольку один из товаров ещё не поступил в продажу.",
  ],
  rounded: ["Chênh lệch làm tròn", "Rounding adjustment", "Округление"],
  shown: [
    "Tổng quy đổi từ USD",
    "Total converted from USD",
    "Сумма в пересчёте из USD",
  ],
  count: ["Số sản phẩm", "Items", "Количество"],
};
const cartT = (key) => cartWords[key][lang];
let cartEdit = null;
function editBag(slug, action) {
  if (!bySlug.has(slug)) return;
  if (action === "restore") {
    if (!cartEdit || cartEdit.slug !== slug) return;
    const { position, addedFavorite } = cartEdit;
    const ids = [...cart].filter((k) => k !== slug);
    ids.splice(position, 0, slug);
    cart = new Set(ids);
    if (addedFavorite) saved.delete(slug);
    cartEdit = null;
  } else if (action === "add") {
    cart.add(slug);
    cartEdit = null;
  } else {
    if (!cart.has(slug)) return;
    cartEdit = {
      slug,
      position: [...cart].indexOf(slug),
      addedFavorite: action === "later" && !saved.has(slug),
      action,
    };
    if (action === "later") saved.add(slug);
    cart.delete(slug);
  }
  render();
  const target =
    document.querySelector("#undoCart") ||
    document.querySelector(".cartRow a") ||
    document.querySelector(".emptyBag a");
  if (target instanceof HTMLElement) target.focus();
}
function cartLine(item, index) {
  const name = esc(item.name),
    id = item.slug;
  return `<div class="line cartRow">
 <a class="thumbLink" href="#${id}" aria-label="${name}">${frame(item, index > 2)}</a>
 <div class="itemText">
 <small>${esc(item.collectionName)} · ${kindLabel(item.decorType)}</small><a href="#${id}">${name}</a>
 <div class="lineInfo">${icon("gift")}${variantLabel(item)} <span>× 1</span></div>
 <div class="cartActions"><button class="cartText" data-later="${id}" aria-label="${cartT("later")} · ${name}">${icon("heart")}${cartT("later")}</button><button class="cartText" data-remove="${id}" aria-label="${t(19)} · ${name}">${icon("bin")}${t(19)}</button></div>
 </div><div class="rowCost"><strong>${money(price(item))}</strong>${cur === "USD" ? "" : "<small>" + money(price(item), "USD") + "</small>"}<span class="availability">${t(12)}</span></div></div>`;
}
function orderSummary(items) {
  const cents = items.reduce((sum, x) => sum + price(x), 0);
  const difference =
    minor(cents, cur) - items.reduce((sum, x) => sum + minor(price(x), cur), 0);
  return `<aside class="receipt" aria-label="${cartT("summary")}" tabindex="-1">
 <div class="totalArt">${orbit}
 <h2><span>${t(16)}</span>${money(cents)}</h2>
 </div>
 <div class="receiptBody">
 <div class="pricePair">${cartT("count")}<b>${items.length}</b></div>
 <div class="pricePair">${cartT("display")}<button class="cartText" id="currencyShortcut" aria-label="${t(2)} · ${cur}">${cur} ${icon("edit")}</button></div>
 ${cur === "USD" ? "" : `<div class="pricePair">${cartT("original")}<b>${money(cents, "USD")}</b></div>`}
 ${difference ? `<div class="pricePair" id="adjustment">${cartT("rounded")}<b>${difference > 0 ? "+" : ""}${formatMinor(difference, cur)}</b></div>` : ""}
 ${cur === "USD" ? "" : `<small>${cartT("shown")} · ${new Date(fx.time_last_update_unix * 1000).toISOString().slice(0, 10)} UTC</small>`}
 <p id="stockMessage">${icon("info")}${cartT("closed")}</p>
 <button type="button" class="cartButton" id="checkout" disabled aria-describedby="stockMessage">${icon("lock")}${t(15)}</button>
 </div></aside>`;
}
function showBag(main) {
  const items = [...cart].map((k) => bySlug.get(k)).filter(Boolean);
  const later = [...saved]
    .reverse()
    .filter((k) => !cart.has(k))
    .map((k) => bySlug.get(k))
    .filter(Boolean)
    .slice(0, 4);
  const notice = cartEdit
    ? `<div class="notice" role="status"><span>${cartT(cartEdit.action === "later" ? "moved" : "deleted")} · ${esc(bySlug.get(cartEdit.slug).name)}</span><button class="cartText" id="undoCart">${cartT("undo")}</button></div>`
    : "";
  const compare =
    items.length >= 2 && items.length <= 4 && items.every(isAvatar)
      ? `<button class="cartText" id="compareCart">${icon("compare")}${t(37)}</button>`
      : "";
  const wishlist = later.length
    ? `<section class="savedCart"><h3>${cartT("saved")}</h3>${later.map((item) => `<div class="savedRow">${frame(item, true)}<div class="savedText"><a class="name" href="#${item.slug}">${esc(item.name)}</a><small>${money(price(item))}</small></div><button data-to-cart="${item.slug}">${t(13)}</button></div>`).join("")}</section>`
    : "";
  const collections = new Set(items.map((x) => x.collectionName));
  const suggested = (
    items.length
      ? products.filter((x) => collections.has(x.collectionName))
      : recent.map((k) => bySlug.get(k))
  )
    .filter(
      (x) =>
        x &&
        !cart.has(x.slug) &&
        !saved.has(x.slug) &&
        x.slug !== cartEdit?.slug,
    )
    .slice(0, 4);
  const jump =
    items.length > 2
      ? `<button class="cartText" id="jumpTotal">${cartT("jump")}${icon("down")}</button>`
      : "";
  main.innerHTML =
    `
  <nav class="trail"><a href="#catalog">${icon("back")}${cartT("more")}</a>${jump}</nav>
  <div class="cartHead"><h1>${t(14)} <span>${items.length}</span></h1>${compare}</div>${notice}` +
    (items.length
      ? `<div class="cartLayout"><div><div class="cartBoard">${items.map(cartLine).join("")}</div>
        ${discordAvatar && items.some(isAvatar) ? `<div class="cartFoot">${activeAvatar()}</div>` : ""}</div>${orderSummary(items)}</div>`
      : `<section class="emptyBag"><div class="symbol">${icon("cart")}</div><h2>${cartT("empty")}</h2><p>${cartT("hint")}</p><div class="emptyActions"><a class="cartButton" href="#products">${t(4)} ${icon("arrow")}</a></div></section>`) +
    wishlist +
    (suggested.length
      ? frameShelf(suggested, items.length ? cartT("similar") : t(25))
      : "");
  bindShelf(main);
  if ($("#jumpTotal"))
    $("#jumpTotal").onclick = () => {
      $(".receipt").focus({ preventScroll: true });
      $(".receipt").scrollIntoView({ block: "center" });
    };
  if ($("#currencyShortcut"))
    $("#currencyShortcut").onclick = (e) => {
      e.stopPropagation();
      $("details").open = true;
      $("summary").scrollIntoView({ block: "center" });
      $("#cur").focus();
    };
  if ($("#compareCart"))
    $("#compareCart").onclick = () => {
      picks = items.map((x) => x.slug);
      filterMatch = "";
      location.hash = "compare";
    };
  if ($("#undoCart"))
    $("#undoCart").onclick = () => editBag(cartEdit.slug, "restore");
  main.querySelectorAll("[data-later],[data-remove],[data-to-cart]").forEach(
    (el) =>
      (el.onclick = () => {
        const { later, remove, toCart } = el.dataset;
        editBag(
          later || remove || toCart,
          later ? "later" : remove ? "remove" : "add",
        );
      }),
  );
}

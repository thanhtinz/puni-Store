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
  addSelection: [
    "Thêm các mẫu vào giỏ thử",
    "Add selection to preview cart",
    "Добавить в пробную корзину",
  ],
  empty: [
    "Giỏ thử đang trống",
    "Your preview cart is empty",
    "Корзина пока пуста",
  ],
  hint: [
    "Chọn một khung avatar để thử và xem giá dự kiến.",
    "Pick an avatar decoration to try and estimate its price.",
    "Выберите украшение, чтобы примерить его и узнать стоимость.",
  ],
  more: ["Chọn thêm khung", "Explore more frames", "Выбрать ещё"],
  later: ["Để xem sau", "Save for later", "Отложить"],
  moved: [
    "Đã lưu vào Yêu thích",
    "Saved to favorites",
    "Добавлено в избранное",
  ],
  deleted: ["Đã bỏ khỏi giỏ", "Removed from cart", "Убрано из корзины"],
  undo: ["Hoàn tác", "Undo", "Отменить"],
  saved: ["Khung đã lưu", "Saved frames", "Сохранённые рамки"],
  estimate: ["Dự toán", "Estimate", "Расчёт"],
  review: ["Kiểm tra dự toán", "Review estimate", "Проверка суммы"],
  original: ["Giá gốc", "Base price", "Базовая цена"],
  display: ["Tiền hiển thị", "Display currency", "Валюта цен"],
  print: ["In / Lưu PDF", "Print / Save PDF", "Печать / PDF"],
  edit: ["Sửa giỏ thử", "Edit preview cart", "Изменить корзину"],
  note: [
    "Giỏ thử không giữ hàng, tạo đơn hay thu tiền.",
    "This preview does not reserve stock, place an order or take payment.",
    "Пробная корзина не резервирует товар, не создаёт заказ и не списывает деньги.",
  ],
  closed: [
    "Các mẫu này hiện chưa mở bán. Giá gốc được tính bằng USD.",
    "These items are unavailable. Base prices are in USD.",
    "Эти товары пока недоступны. Базовые цены указаны в USD.",
  ],
  rounded: ["Chênh lệch làm tròn", "Rounding adjustment", "Округление"],
  shown: [
    "Tổng quy đổi từ USD",
    "Total converted from USD",
    "Сумма в пересчёте из USD",
  ],
  count: ["Số khung", "Frames", "Количество"],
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
  if (target instanceof HTMLElement) target.focus({ preventScroll: true });
}
function cartLine(item, review) {
  const name = esc(item.name),
    id = item.slug;
  return `<div class="line cartRow">
 <a class="thumbLink" href="#${id}" aria-label="${name}">${frame(item)}</a>
 <div class="itemText">
 <small>${esc(item.collectionName)}</small><a href="#${id}">${name}</a>
 <div class="lineInfo">${esc(v(item).name)} × 1 <span class="availability">${t(12)}</span></div>
 ${review ? "" : `<div class="cartActions"><button class="cartText" data-later="${id}" aria-label="${cartT("later")} · ${name}">${icon("heart")}${cartT("later")}</button><button class="cartText" data-remove="${id}" aria-label="${t(19)} · ${name}">${icon("bin")}${t(19)}</button></div>`}
 </div><div class="rowCost"><strong>${money(price(item))}</strong>${cur === "USD" ? "" : "<small>" + money(price(item), "USD") + "</small>"}</div></div>`;
}
function estimatePanel(items, review) {
  const cents = items.reduce((sum, x) => sum + price(x), 0);
  const difference =
    minor(cents, cur) - items.reduce((sum, x) => sum + minor(price(x), cur), 0);
  return `<aside class="receipt">
 <div class="receiptHead">${cartT("estimate")}${icon("bag")}</div>
 <div class="pricePair">${cartT("count")}<b>${items.length}</b></div>
 <div class="pricePair">${cartT("display")}<button class="cartText" id="currencyShortcut">${cur} ${icon("edit")}</button></div>
 ${cur === "USD" ? "" : `<div class="pricePair">${cartT("original")}<b>${money(cents, "USD")}</b></div>`}
 ${difference ? `<div class="pricePair" id="adjustment">${cartT("rounded")}<b>${difference > 0 ? "+" : ""}${formatMinor(difference, cur)}</b></div>` : ""}
 <h2>${t(16)} · ${money(cents)}</h2>
 ${cur === "USD" ? "" : `<small>${cartT("shown")} · ${new Date(fx.time_last_update_unix * 1000).toISOString().slice(0, 10)} UTC</small>`}
 <p>${cartT("closed")} ${cartT("note")}</p>
 ${review ? `<a href="#cart" class="btn dark cartButton">${icon("back")}${cartT("edit")}</a><button class="cartButton print" id="printCart">${icon("print")}${cartT("print")}</button>` : `<a class="cartButton" href="#review">${t(15)} ${icon("arrow")}</a>`}
 </aside>`;
}
function showBag(main, review) {
  const items = [...cart].map((k) => bySlug.get(k)).filter(Boolean);
  const later = [...saved]
    .reverse()
    .filter((k) => !cart.has(k))
    .map((k) => bySlug.get(k))
    .filter(Boolean)
    .slice(0, 4);
  const notice =
    cartEdit && !review
      ? `<div class="notice" role="status"><span>${cartT(cartEdit.action === "later" ? "moved" : "deleted")} · ${esc(bySlug.get(cartEdit.slug).name)}</span><button class="cartText" id="undoCart">${cartT("undo")}</button></div>`
      : "";
  const compare =
    items.length >= 2 && items.length <= 4 && !review
      ? `<button class="cartText" id="compareCart">${icon("compare")}${t(37)}</button>`
      : "";
  const wishlist =
    later.length && !review
      ? `<section class="savedCart"><h3>${cartT("saved")}</h3>${later.map((item) => `<div class="savedRow">${frame(item)}<div class="savedText"><a class="name" href="#${item.slug}">${esc(item.name)}</a><small>${money(price(item))}</small></div><button data-to-cart="${item.slug}">${t(13)}</button></div>`).join("")}</section>`
      : "";
  main.innerHTML =
    `<nav class="trail"><a href="#catalog">${icon("back")}${t(5)}</a></nav>
 <div class="cartHead"><h1>${review ? cartT("review") : t(14)} <span>(${items.length})</span></h1>${compare}</div>${notice}` +
    (items.length
      ? `<div class="cartLayout"><div><div class="cartBoard">${items.map((x) => cartLine(x, review)).join("")}</div>
 <div class="cartFoot"><a class="cartText" href="#catalog">${icon("back")}${cartT("more")}</a>${discordAvatar ? activeAvatar() : ""}</div></div>${estimatePanel(items, review)}</div>`
      : `<section class="emptyBag"><div class="symbol">${icon("bag")}</div><h2>${cartT("empty")}</h2><p>${cartT("hint")}</p><div class="emptyActions"><a class="cartButton" href="#catalog">${t(4)} ${icon("arrow")}</a></div></section>`) +
    wishlist;
  if ($("#currencyShortcut"))
    $("#currencyShortcut").onclick = (e) => {
      e.stopPropagation();
      $("details").open = true;
      $("summary").scrollIntoView({ block: "center" });
      $("#cur").focus();
    };
  if ($("#printCart")) $("#printCart").onclick = () => window.print();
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

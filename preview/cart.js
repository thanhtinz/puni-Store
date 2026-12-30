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
  saved: ["Đã lưu", "Saved items", "Сохранённые товары"],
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
  all: ["Tất cả", "All", "Все"],
  select: ["Chọn", "Select", "Выбрать"],
  selected: ["Đã chọn", "Selected", "Выбрано"],
  selectedTotal: ["Tổng đã chọn", "Selected total", "Итого за выбранное"],
  choose: [
    "Chọn sản phẩm để xem tổng tiền.",
    "Select items to see the total.",
    "Выберите товары, чтобы увидеть итог.",
  ],
  moveSelected: ["Lưu mục đã chọn", "Save selected", "Отложить выбранное"],
  removeSelected: ["Xóa mục đã chọn", "Remove selected", "Убрать выбранное"],
  count: ["Số sản phẩm", "Items", "Количество"],
};
const cartT = (key) => cartWords[key][lang];
// All new items start selected. Unchecking never removes a SKU from the bag.
let cartEdit = null;
const unchecked = new Set();
function editBag(keys, action) {
  const ids = new Set(keys.filter((k) => lineItem(k) && cart.has(k)));
  let focusKey;
  if (action === "restore") {
    if (!cartEdit) return;
    const { order, removed, wasOff, addedFavorite, serviceSaves } = cartEdit;
    for (const [key, old] of serviceSaves) {
      if (!old.parked) parked.delete(key);
      if (old.term === undefined) savedTerms.delete(old.slug);
      else savedTerms.set(old.slug, old.term);
      if (!old.saved) saved.delete(old.slug);
    }
    cart = new Set(order);
    for (const key of cartEdit.hidden) mysteries.add(key);
    for (const key of wasOff) unchecked.add(key);
    for (const key of addedFavorite) saved.delete(key);
    focusKey = removed.values().next().value;
    cartEdit = null;
  } else if (action === "add") {
    const slug = keys[0];
    if (!canAdd(slug)) return;
    cart.add(slug);
    unchecked.delete(slug);
    cartEdit = null;
    focusKey = slug;
  } else {
    if (!ids.size || !["later", "remove"].includes(action)) return;
    const addedFavorite = [],
      wasOff = [];
    cartEdit = {
      serviceSaves: new Map(
        [...ids]
          .filter((k) => staged.has(k) && action === "later")
          .map((k) => {
            const slug = lineItem(k).service.slug;
            return [
              k,
              {
                slug,
                term: savedTerms.get(slug),
                saved: saved.has(slug),
                parked: parked.has(k),
              },
            ];
          }),
      ),
      order: [...cart],
      removed: ids,
      hidden: [...ids].filter((k) => mysteries.has(k)),
      addedFavorite,
      wasOff,
      action,
    };
    for (const key of ids) {
      if (action === "later" && staged.has(key)) pinLine(key);
      else if (action === "later" && !saved.has(key)) {
        saved.add(key);
        addedFavorite.push(key);
      }
      if (unchecked.delete(key)) wasOff.push(key);
      cart.delete(key);
      mysteries.delete(key);
    }
  }
  render();
  const target = focusKey
    ? document.querySelector(
        `.cartRow .thumbLink[href="${lineHref(lineItem(focusKey))}"]`,
      ) || document.querySelector(`.cartRow [data-bag-check="${CSS.escape(focusKey)}"]`)
    : $("#undoCart");
  if (action === "restore") {
    const row = target?.closest(".cartRow");
    if (row) row.classList.add("backInBag");
  }
  target?.focus({ preventScroll: true });
  if (target) {
    const box = target.getBoundingClientRect();
    if (box.top < $("header").offsetHeight + 8 || box.bottom > innerHeight - 8)
      target.scrollIntoView({ block: "center" });
  }
}
function bagNotice() {
  if (!cartEdit) return "";
  const { removed, action } = cartEdit;
  const names =
    removed.size === 1
      ? cartEdit.hidden.length
        ? surpriseTitle()
        : esc(lineItem(removed.values().next().value).name)
      : removed.size.toLocaleString(langs[lang]);
  return `<div class="notice" role="status"><span>${cartT(action === "later" ? "moved" : "deleted")} · ${names}</span><button class="cartText" id="undoCart"><span class="undoRing" aria-hidden="true"><svg viewBox="0 0 28 28"><circle cx="14" cy="14" r="12" pathLength="100"/><path d="M11 8l-4 4 4 4M8 12h7a4 4 0 0 1 0 8h-3"/></svg></span>${cartT("undo")}</button></div>`;
}
function bagTools(jump) {
  return `<div class="bagTools">
    <label class="bagAll"><input type="checkbox" id="bagAll" aria-label="${cartT("select")} · ${cartT("all")}"><span>${cartT("all")}</span><b id="bagPicked"></b></label>${jump}
    <div class="bagBatch">
    <button type="button" data-batch="later" aria-label="${cartT("moveSelected")}" title="${cartT("moveSelected")}">${icon("heart")}<span>${cartT("later")}</span></button>
    <button type="button" data-batch="remove" aria-label="${cartT("removeSelected")}" title="${cartT("removeSelected")}">${icon("bin")}<span>${t(19)}</span></button>
    </div>
  </div>`;
}
function selectedItems(items) {
  return items.filter((x) => !unchecked.has(x.slug));
}
// Lucian UX/UI Prompt #018, rolled values. Use the new value from the
// existing cart or Boost handler, never intermediate totals or fake prices.
function rollPurchaseValue(node, up) {
  if (!node || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  node.dataset.roll = up ? "up" : "down";
  node.onanimationend = node.onanimationcancel = (event) => {
    if (event.target === node && event.animationName === "purchaseRoll") {
      delete node.dataset.roll;
      node.onanimationend = node.onanimationcancel = null;
    }
  };
}
document.addEventListener("click", (event) => {
  const step = event.target.closest?.("#boostPlus, #boostMinus");
  if (!step) return;
  const up = step.id === "boostPlus";
  rollPurchaseValue($("#boostQuantity"), up);
  rollPurchaseValue($(".servicePriceLine h2"), up);
});

function showSelection(items) {
  const chosen = selectedItems(items),
    n = chosen.length;
  const master = $("#bagAll");
  master.checked = n === items.length;
  master.indeterminate = n > 0 && n < items.length;
  const counter = $("#bagPicked");
  const previous = parseInt(counter.textContent, 10);
  counter.textContent = `${n}/${items.length}`;
  $(".bagTools").style.setProperty("--picked-share", String(n / items.length));
  if (Number.isInteger(previous) && previous !== n)
    rollPurchaseValue(counter, n > previous);
  for (const button of document.querySelectorAll(".bagBatch button"))
    if (button instanceof HTMLButtonElement)
      button.disabled =
        !n ||
        (button.dataset.batch === "later" &&
          chosen.some((x) => mysteries.has(x.slug)));
  $(".bagCompare").innerHTML =
    n >= 2 &&
    n <= 4 &&
    chosen.every((x) => isAvatar(x) && !mysteries.has(x.slug))
      ? `<button class="cartText" id="compareCart">${icon("compare")}${t(37)}</button>`
      : "";
  if ($("#compareCart"))
    $("#compareCart").onclick = () => {
      picks = chosen.map((x) => x.slug);
      filterMatch = "";
      showBagRoute("#compare", history.state?.puniBag);
    };
  const subtotal = chosen.reduce((sum, x) => sum + (linePrice(x) ?? 0), 0);
  $(".bagSummary").innerHTML = orderSummary(chosen, subtotal);
  if (Number.isInteger(previous) && previous !== n)
    rollPurchaseValue($(".receipt h2"), n > previous);
  bindDecorBatch(chosen, false);
  if ($("#giveBasket"))
    $("#giveBasket").onclick = () => chooseGift(chosen.map((x) => x.slug));
  const jump = $("#jumpTotal");
  if (jump) {
    const jumpAmount = chosen.some((x) => linePrice(x) === null)
      ? subtotal
        ? money(subtotal) + "*"
        : shopText("contact")
      : money(subtotal);
    jump.innerHTML = `<span>${jumpAmount}</span>${icon("down")}`;
    jump.setAttribute("aria-label", cartT("jump") + " · " + jumpAmount);
    jump.onclick = () => {
      $(".receipt").focus({ preventScroll: true });
      $(".receipt").scrollIntoView({ block: "center" });
    };
  }
  $("#currencyShortcut").onclick = (e) => {
    e.stopPropagation();
    $("details").open = true;
    $("summary").scrollIntoView({ block: "center" });
    $("#cur").focus();
  };
}
function bindBag(items) {
  showSelection(items);
  const list = $(".cartBoard");
  list.onchange = (e) => {
    const box = e.target;
    if (!(box instanceof HTMLInputElement)) return;
    if (box.id === "bagAll") {
      for (const check of list.querySelectorAll("[data-bag-check]")) {
        check.checked = box.checked;
        if (box.checked) unchecked.delete(check.dataset.bagCheck);
        else unchecked.add(check.dataset.bagCheck);
      }
    } else if (box.dataset.bagCheck && cart.has(box.dataset.bagCheck)) {
      if (box.checked) unchecked.delete(box.dataset.bagCheck);
      else unchecked.add(box.dataset.bagCheck);
    } else return;
    if (!valid(fx) && cur !== "USD") {
      render();
      return;
    }
    showSelection(items);
    persist();
  };
  for (const button of list.querySelectorAll("[data-batch]")) {
    button.onclick = () =>
      editBag(
        selectedItems(items).map((x) => x.slug),
        button.dataset.batch,
      );
  }
}
function cartLine(item, index) {
  if (item.service) return serviceCartLine(item);
  if (mysteries.has(item.slug)) {
    const id = item.slug,
      name = surpriseTitle() + " · " + (index + 1);
    return `<div class="line cartRow"><label class="bagCheck"><input type="checkbox" data-bag-check="${id}" aria-label="${cartT("select")} · ${name}" ${unchecked.has(id) ? "" : "checked"}></label>
    <span class="thumbLink wrappedGift">${giftArt}</span>
    <div class="itemText"><small>${surpriseHint()}</small><strong>${name}</strong>
    <div class="cartActions"><button class="cartText" data-remove="${id}" aria-label="${t(19)} · ${name}">${icon("bin")}<span>${t(19)}</span></button></div></div>
    <div class="rowCost"><strong>${money(price(item))}</strong>${cur === "USD" ? "" : "<small>" + money(price(item), "USD") + "</small>"}${decorTag(item)}</div></div>`;
  }
  const name = esc(item.name),
    id = item.slug;
  return `<div class="line cartRow">
 <label class="bagCheck"><input type="checkbox" data-bag-check="${id}" aria-label="${cartT("select")} · ${name}" ${unchecked.has(id) ? "" : "checked"}></label>
 <a class="thumbLink" href="#${id}" aria-label="${name}">${frame(item, index > 2)}</a>
 <div class="itemText">
 <small>${esc(item.collectionName)} · ${kindLabel(item.decorType)}</small><a href="#${id}">${name}</a>
 <div class="lineInfo">${icon("gift")}${variantLabel(item)} <span>× 1</span></div>
 <div class="cartActions"><button class="cartText" data-later="${id}" title="${cartT("later")}" aria-label="${cartT("later")} · ${name}">${icon("heart")}<span>${cartT("later")}</span></button><button class="cartText" data-remove="${id}" title="${t(19)}" aria-label="${t(19)} · ${name}">${icon("bin")}<span>${t(19)}</span></button></div>
 </div><div class="rowCost"><strong>${money(price(item))}</strong>${cur === "USD" ? "" : "<small>" + money(price(item), "USD") + "</small>"}${decorTag(item)}</div></div>`;
}
// Progress is descriptive. Only the existing review route can advance the cart.
function purchaseSteps(review) {
  const advanced = review && !!$(".cartBoard");
  return `<ol class="buySteps" data-advanced="${advanced}" aria-label="${tr("Các bước đặt hàng", "Purchase progress", "Этапы покупки")}">
    <li ${review ? 'class="stepDone"' : 'aria-current="step"'}><span aria-hidden="true">${review ? icon("tick") : "1"}</span>${t(14)}</li>
    <li ${review ? 'aria-current="step"' : ""}><span aria-hidden="true">2</span>${tr("Kiểm tra", "Review", "Проверка")}</li>
    <li><span aria-hidden="true">3</span>${t(15)}</li>
  </ol>`;
}
function conversionNote() {
  return cur === "USD" || !valid(fx)
    ? ""
    : `<small class="fxNote">${cartT("shown")} · ${new Date(fx.time_last_update_unix * 1000).toISOString().slice(0, 10)} UTC</small>`;
}
function orderSummary(items, cents) {
  const quoted = items.filter((x) => linePrice(x) === null).length;
  const difference =
    minor(cents, cur) -
    items.reduce((sum, x) => sum + minor(linePrice(x) ?? 0, cur), 0);
  return `<aside class="receipt" aria-label="${cartT("summary")}" tabindex="-1">
 <div class="totalArt">
 <div class="receiptCaption">${icon("bag")}${cartT("summary")}</div>
 <h2 aria-live="polite" aria-atomic="true"><span>${quoted ? knownOnly() : items.length === cart.size ? t(16) : cartT("selectedTotal")}</span>${quoted && !cents ? shopText("contact") : money(cents)}</h2>
 </div>
 <div class="receiptBody">
 <div class="pricePair">${cartT("selected")}<b>${items.length} / ${cart.size}</b></div>
 <div class="pricePair">${cartT("display")}<button class="cartText" id="currencyShortcut" aria-label="${t(2)} · ${cur}">${cur} ${icon("edit")}</button></div>
 ${cur === "USD" || (quoted && !cents) ? "" : `<div class="pricePair">${cartT("original")}<b>${money(cents, "USD")}</b></div>`}
 ${difference ? `<div class="pricePair" id="adjustment">${cartT("rounded")}<b>${difference > 0 ? "+" : ""}${formatMinor(difference, cur)}</b></div>` : ""}
 ${conversionNote()}
 ${quoted ? `<p class="quoteNote">* ${quoteLabel()} · ${quoted}</p>` : ""}
 ${decorPanel(items)}
 ${items.length ? `<a class="violet reviewLink" href="#checkout">${reviewTitle()} ${icon("arrow")}</a>` : ""}
 ${canGift(items) ? giftButton("giveBasket") : items.some(giftEligible) ? `<small>${tr("Chọn tối đa 10 món Decor có thể tặng.", "Select up to 10 giftable Decor items.", "Выберите до 10 подарочных украшений.")}</small>` : ""}
 <p id="stockMessage">${icon("info")}${items.length && (localLab || discordFeed?.server) ? demoBadge() : cartT(items.length ? "closed" : "choose")}</p>
 <button type="button" class="cartButton" id="checkout" disabled aria-describedby="stockMessage">${icon("lock")}${t(15)}</button>
 </div></aside>`;
}
// Lucian UX/UI Prompt #240, MIT © 2026 Seokwoooo. See LICENSE-Lucian.txt.
// The peek uses selected lines and listed prices, never the names of unrevealed gifts.
// Opening or closing it must not change the cart, page, draft or return location.
function bagPeekContent() {
  const all = [...cart].map(lineItem).filter(Boolean);
  const picked = selectedItems(all);
  const selection = picked.length + "/" + all.length;
  const quoted = picked.filter((x) => linePrice(x) === null).length;
  const cents = picked.reduce((sum, x) => sum + (linePrice(x) ?? 0), 0);
  const labels = [
    tr("Xem giỏ hàng", "View cart", "Открыть корзину"),
    tr("Tiếp tục mua sắm", "Continue shopping", "Продолжить покупки"),
  ];
  const rows = picked.map((item) => {
    const secret = mysteries.has(item.slug);
    return `<li><span class="orderThumb ${secret ? "wrappedGift" : ""}">${secret ? giftArt : lineArt(item, true)}</span>
      <div><strong>${secret ? surpriseTitle() : esc(item.name)}</strong>
      <small>${secret ? surpriseHint() : esc(lineText(item))}</small></div>
      <b>${lineMoney(item)}</b></li>`;
  });
  return `<div class="peekBagTop"><h2 id="peekBagTitle">${icon("bag")}${t(14)}</h2>
    <button type="button" autofocus data-exit-peek aria-label="${tr("Đóng", "Close", "Закрыть")}">${icon("close")}</button>
    </div>
    ${all.length ? `<div class="peekBagMeter"><span>${cartT("selected")}</span><b>${selection}</b>
    <progress value="${picked.length}" max="${all.length}" aria-label="${cartT("selected")}"></progress></div>` : ""}
    ${rows.length ? `<ul class="peekBagList" tabindex="0" aria-label="${cartT("selected")}">${rows.join("")}</ul>` :
      `<div class="peekBagEmpty"><strong>${cartT(all.length ? "choose" : "empty")}</strong>
      ${!all.length ? `<p>${cartT("hint")}</p>` : ""}</div>`}
    <div class="peekBagBase">
    ${picked.length ? `<div><span>${knownOnly()}</span><strong>${quoted && !cents ? shopText("contact") : money(cents)}</strong></div>
      ${cur !== "USD" && cents ? `<small>${cartT("original")} · ${money(cents, "USD")}</small>` : ""}
      ${quoted ? `<small>* ${quoteLabel()} · ${quoted}</small>` : ""}` : ""}
    <a class="violet" href="#cart">${labels[0]}</a>
    <button type="button" data-exit-peek>${labels[1]}</button></div>`;
}
// Lucian #336 • Three mobile stops. Each keeps the live subtotal and full-cart action available.
function bindBagSheet(panel) {
  const grab = document.createElement("button");
  grab.type="button";
  grab.className="bagGrip";
  grab.setAttribute("aria-label",tr("Đổi chiều cao giỏ","Change cart height","Изменить высоту корзины"));
  panel.prepend(grab);
  let drag, level=1;
  const settle=(next)=>{
    level=Math.max(0,Math.min(2,next));
    panel.dataset.size=String(level);
    panel.style.removeProperty("translate");
  };
  settle(level);
  grab.onkeydown=e=>{
    if(!["ArrowUp","ArrowDown","Home","End"].includes(e.key))return;
    e.preventDefault();
    settle(e.key==="Home"?0:e.key==="End"?2:level+(e.key==="ArrowUp"?1:-1));
  };
  grab.onclick=e=>{if(e.detail===0)settle((level+1)%3)};
  grab.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    grab.setPointerCapture(e.pointerId);
    drag={y:e.clientY,t:e.timeStamp,id:e.pointerId};
  };
  grab.onpointermove=e=>{
    if(e.pointerId!==drag?.id)return;
    panel.style.translate="0 "+Math.max(-22,Math.min(90,(e.clientY-drag.y)*.52))+"px";
  };
  grab.onpointerup=e=>{
    if(e.pointerId!==drag?.id)return;
    const distance=e.clientY-drag.y;
    const predicted=distance*(1+Math.min(1,85/Math.max(1,e.timeStamp-drag.t)));
    drag=null;
    if(distance>110||(level===0&&predicted>68)){panel.close();return}
    if(Math.abs(distance)<5)settle((level+1)%3);
    else settle(level+(Math.abs(predicted)>42?Math.sign(-distance):0));
  };
  grab.onlostpointercapture=()=>{if(drag){drag=null;settle(level)}};
}
function installBagPeek() {
  const header = $("header");
  let activeDialog = null;
  let lastAnchor = null;
  const attach = () => {
    const anchor = header.querySelector(".headerCart");
    if (!anchor || anchor === lastAnchor) return;
    lastAnchor = anchor;
    // A viewer or locale change also replaces the header. Drop any stale lines.
    activeDialog?.close();
    const quick = document.createElement("button");
    quick.type = "button";
    quick.id = "showBagPeek";
    quick.hidden = true;
    quick.setAttribute("aria-haspopup", "dialog");
    quick.textContent = tr("Xem nhanh giỏ", "Preview cart", "Быстрый просмотр корзины");
    anchor.setAttribute("aria-keyshortcuts", "ArrowDown");
    anchor.setAttribute("aria-description", tr(
      "Nhấn giữ hoặc dùng phím xuống để xem nhanh giỏ hàng.",
      "Hold or press Down Arrow to preview your cart.",
      "Удерживайте или нажмите стрелку вниз для быстрого просмотра.",
    ));
    anchor.after(quick);
    let hoverTimer, holdTimer, press;
    function hide() {
      clearTimeout(hoverTimer);
      quick.hidden = true;
    }
    function reveal() {
      if (!anchor.isConnected || $("dialog[open],header details[open]")) return;
      clearTimeout(hoverTimer);
      const rect = anchor.getBoundingClientRect();
      quick.style.top = Math.round(rect.bottom - 1) + "px";
      quick.style.right = Math.max(12, innerWidth - rect.right - 5) + "px";
      quick.hidden = false;
    }
    function leave() {
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => {
        if (document.activeElement !== quick) hide();
      }, 220);
    }
    function peek() {
      if (!anchor.isConnected || $("dialog[open]")) return;
      header.querySelector("details").open = false;
      hide();
      anchor.focus({ preventScroll: true });
      const panel = document.createElement("dialog");
      panel.id = "bagPeek";
      panel.setAttribute("aria-labelledby", "peekBagTitle");
      panel.innerHTML = bagPeekContent();
      bindBagSheet(panel);
      panel.onclose = () => {
        panel.remove();
        if (activeDialog === panel) activeDialog = null;
      };
      panel.onkeydown = (event) => {
        // Keep search and slider shortcuts behind the modal.
        event.stopPropagation();
      };
      panel.onclick = (event) => {
        if (event.target.closest("[data-exit-peek]")) panel.close();
        else if (event.target.closest('a[href="#cart"]')) {
          if (event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
          event.preventDefault();
          panel.close();
          openBag();
        } else if (event.target === panel && (event.clientX < panel.getBoundingClientRect().left || event.clientY < panel.getBoundingClientRect().top)) {
          panel.close();
        }
      };
      document.body.append(panel);
      activeDialog = panel;
      panel.showModal();
    }
    anchor.onpointerenter = (event) => {
      if (event.pointerType === "mouse") {
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(reveal, 260);
      }
    };
    anchor.onfocus = () => { if (anchor.matches(":focus-visible")) reveal(); };
    anchor.onblur = anchor.onpointerleave = leave;
    anchor.onkeydown = (event) => {
      if (event.key === "Escape") hide();
      if (event.key !== "ArrowDown" || event.repeat || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      peek();
    };
    const release = () => {
      clearTimeout(holdTimer);
      press = null;
    };
    anchor.onpointerdown = (event) => {
      hide();
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      press = event;
      holdTimer = setTimeout(peek, 500);
    };
    anchor.onpointermove = (event) => {
      if (press && Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 9)
        release();
    };
    anchor.onpointercancel = anchor.onpointerup = release;
    anchor.oncontextmenu = (event) => {
      if (press || activeDialog?.open) event.preventDefault();
    };
    anchor.onclick = (event) => {
      if (activeDialog?.open) event.preventDefault();
    };
    quick.onpointerenter = () => clearTimeout(hoverTimer);
    quick.onpointerleave = quick.onblur = leave;
    quick.onclick = peek;
    quick.onkeydown = (event) => {
      if (event.key === "Escape") {
        anchor.focus({ preventScroll: true });
        hide();
      }
    };
  };
  new MutationObserver(attach).observe(header, { childList: true });
}
installBagPeek();

function showBag(main) {
  const items = [...cart].map(lineItem).filter(Boolean);
  const later = [...saved, ...parked]
    .reverse()
    .filter((k) => !cart.has(k))
    .map(lineItem)
    .filter(Boolean);
  const wishlist = later.length
    ? `<section class="savedCart"><div class="savedHeading"><h3>${cartT("saved")}</h3>${later.length > 4 ? `<a class="shopAll" href="#saved">${copy("all")} ${icon("arrow")}</a>` : ""}</div>${later
        .slice(0, 4)
        .map(
          (item) =>
            `<div class="savedRow">${lineArt(item, true)}<div class="savedText"><a class="name" href="${lineHref(item)}">${esc(item.name)}</a><small>${item.service ? esc(lineText(item)) + " · " : ""}${lineMoney(item)}</small></div>${canAdd(item.slug) ? `<button data-to-cart="${item.slug}">${t(13)}</button>` : `<a class="savedDetail" href="${lineHref(item)}">${detailsTitle()}</a>`}</div>`,
        )
        .join("")}</section>`
    : "";
  const collections = new Set(
    items.filter((x) => !mysteries.has(x.slug)).map((x) => x.collectionName),
  );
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
        !cartEdit?.removed.has(x.slug),
    )
    .slice(0, 4);
  const jump =
    items.length > 2
      ? '<button type="button" class="cartText" id="jumpTotal"></button>'
      : "";
  main.innerHTML =
    `
  <div class="purchaseBar">
    <nav class="trail bagTrail" aria-label="${tr("Tiếp tục mua sắm", "Continue shopping", "Продолжить покупки")}"><a href="#catalog">${icon("back")}${cartT("more")}</a></nav>
    ${items.length ? purchaseSteps(false) : ""}
  </div>
  <div class="cartHead"><h1>${t(14)} <span>${items.length}</span></h1><div class="bagCompare"></div></div>${bagNotice()}` +
    (items.length
      ? `<div class="cartLayout"><div><div class="cartBoard">${bagTools(jump)}<div class="bagRows">${items.map(cartLine).join("")}</div></div>
        ${discordAvatar && items.some((x) => isAvatar(x) && !mysteries.has(x.slug)) ? `<div class="cartFoot">${activeAvatar()}</div>` : ""}</div><div class="bagSummary"></div></div>`
      : `<section class="emptyBag"><div class="symbol">${icon("cart")}</div><h2>${cartT("empty")}</h2><p>${cartT("hint")}</p><div class="emptyActions"><a class="cartButton" href="#products">${t(4)} ${icon("arrow")}</a></div></section>`) +
    wishlist +
    (suggested.length
      ? frameShelf(suggested, items.length ? cartT("similar") : t(25))
      : "");
  bindShelf(main);
  bindCartReturn(main);
  if (items.length) bindBag(items);
  if ($("#undoCart")) $("#undoCart").onclick = () => editBag([], "restore");
  main.querySelectorAll("[data-later],[data-remove],[data-to-cart]").forEach(
    (el) =>
      (el.onclick = () => {
        const { later, remove, toCart } = el.dataset;
        editBag(
          [later || remove || toCart],
          later ? "later" : remove ? "remove" : "add",
        );
      }),
  );
}

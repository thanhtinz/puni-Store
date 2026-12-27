// The gift card lives only in this viewer's in-memory checkout. The code
// never goes into a link, local storage, cart, receipt or order history.
let giftPlan = null;
const giftTitle = () => tr("Tặng bạn bè", "Send a gift", "Подарить другу");
const inboxTitle = () => tr("Hộp quà", "Gift inbox", "Мои подарки");
const giftEligible = (x) =>
  !!x &&
  !x.service &&
  !x.upcoming &&
  /^\d{16,20}$/.test(x.decorSku) &&
  x.variants[0].name === "Gift" &&
  price(x) > 0;
const giftSet = (keys) => JSON.stringify([...keys].sort());
const canGift = (items) =>
  items.length > 0 && items.length <= 100 && items.every(giftEligible);
function giftButton(id) {
  return `<button type="button" id="${id}" class="giftAction">${icon("gift")}${giftTitle()}</button>`;
}
function chooseGift(keys, card = null) {
  if (!canGift(keys.map(lineItem))) return;
  const selected = new Set(keys);
  for (const k of cart) if (!selected.has(k)) unchecked.add(k);
  for (const k of keys) {
    cart.add(k);
    unchecked.delete(k);
  }
  cartEdit = null;
  checkoutKey = "";
  giftPlan = {
    selection: giftSet(keys),
    card: card ? { ...card } : { to: "", note: "", style: "iris" },
  };
  showBagRoute("#checkout", history.state?.puniBag);
}
const cardStyles = () => [
  ["iris", tr("Tím", "Violet", "Фиолетовая")],
  ["rose", tr("Hồng", "Rose", "Розовая")],
  ["ocean", tr("Biển", "Ocean", "Морская")],
];
const toFriend = () => tr("Gửi ", "For ", "Для ");
const exampleTo = () => tr("bạn thân", "a friend", "друга");
const defaultNote = () =>
  tr(
    "Một chút bất ngờ dành cho bạn!",
    "A little surprise for you!",
    "Маленький сюрприз для тебя!",
  );
function giftPreview(card) {
  const style = cardStyles().some(([s]) => s === card.style)
    ? card.style
    : "iris";
  return `<div class="giftPaper" data-artwork="${style}"><div><small>PUNI STORE</small><strong>${toFriend()}${esc(card.to || exampleTo())}</strong><p>${esc(card.note || defaultNote())}</p></div><span aria-hidden="true">${giftArt}</span></div>`;
}
function giftEditor(items) {
  if (!canGift(items)) return "";
  const card = giftPlan?.card;
  return `<section class="paper giftEditor"><h2>${tr("Ai sẽ nhận quà?", "Who is it for?", "Кому подарок?")}</h2>
 <div class="giftModes">
 <button type="button" id="forMyself" aria-pressed="${!card}">${icon("person")}${tr("Cho mình", "For me", "Себе")}</button>
 <button type="button" id="forFriend" aria-pressed="${!!card}">${icon("gift")}${giftTitle()}</button></div>
 ${
   card
     ? `<div class="giftFields">
 <div id="cardPreview">${giftPreview(card)}</div>
 <fieldset><legend>${tr("Màu thiệp", "Card colour", "Цвет открытки")}</legend>
 ${cardStyles()
   .map(
     ([key, title]) =>
       `<label><input type="radio" name="artwork" value="${key}" ${key === card.style ? "checked" : ""}><span data-artwork="${key}">${title}</span></label>`,
   )
   .join("")}</fieldset>
 <label for="giftTo">${tr("Tên trên thiệp", "Name on card", "Имя на открытке")}</label>
 <input id="giftTo" maxlength="40" autocomplete="off" required placeholder="${tr("Tên hoặc biệt danh", "Name or nickname", "Имя или ник")}" value="${esc(card.to)}">
 <label for="giftNote">${tr("Lời chúc (tùy chọn)", "Message (optional)", "Пожелание (необязательно)")}<small id="noteSize">${card.note.length}/180</small></label>
 <textarea id="giftNote" maxlength="180" autocomplete="off" rows="3" placeholder="${defaultNote()}">${esc(card.note)}</textarea>
 <small id="cardIssue" role="status"></small>
 <p class="giftHelp">${localLab ? tr("Sau khi giao thử, lấy mã trong Đơn hàng và gửi riêng cho bạn. Ai có mã đều có thể nhận một lần. Tên chỉ dùng trên thiệp.", "After test delivery, get the code in Orders and share it privately. Anyone with the code can claim once. The name is decorative.", "После тестовой доставки отправьте код из заказов лично другу. Код одноразовый, имя только на открытке.") : tr("Bản xem thử chỉ lưu thiệp trong phiên này. Chưa phát mã hoặc gửi tin.", "Preview only. Cards last for this session. No codes or messages are sent.", "Только предпросмотр до конца сеанса. Коды и сообщения не отправляются.")}</p>
 </div>`
     : ""
 }</section>`;
}
function cardValue() {
  if (!giftPlan) return null;
  const { to, note, style } = giftPlan.card;
  return { to: to.trim(), note: note.trim(), style };
}
function giftValid() {
  const card = cardValue();
  return (
    !card ||
    !!(
      card.to &&
      card.to.length <= 40 &&
      card.note.length <= 180 &&
      !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(
        card.to + card.note.replace(/\n/g, ""),
      )
    )
  );
}
function bindGiftEditor(keys, update) {
  if (!$("#forFriend")) return;
  $("#forFriend").onclick = () => {
    if (!giftPlan) {
      giftPlan = {
        selection: giftSet(keys),
        card: { to: "", note: "", style: "iris" },
      };
      checkoutKey = "";
      render();
    }
    $("#giftTo").focus();
  };
  $("#forMyself").onclick = () => {
    if (!giftPlan) return;
    giftPlan = null;
    checkoutKey = "";
    render();
    $("#forMyself").focus();
  };
  if (!giftPlan) return;
  const redraw = () => {
    giftPlan.card = {
      to: $("#giftTo").value,
      note: $("#giftNote").value,
      style: $('.giftEditor input[name="artwork"]:checked').value,
    };
    checkoutKey = "";
    const card = cardValue();
    $("#noteSize").textContent = giftPlan.card.note.length + "/180";
    $("#cardPreview").innerHTML = giftPreview(card);
    $("#cardIssue").textContent = giftValid()
      ? ""
      : tr(
          "Nhập tên và kiểm tra nội dung thiệp.",
          "Enter a name and check your message.",
          "Укажите имя и проверьте текст.",
        );
    update();
  };
  $(".giftFields").oninput = redraw;
}
function giftOrder(o) {
  if (!o.gift) return "";
  const opened = o.giftState === "opened";
  const label = opened
    ? tr("Người nhận đã mở quà", "Gift claimed", "Подарок получен")
    : o.status === "delivered"
      ? tr("Quà sẵn sàng", "Gift ready", "Подарок готов")
      : giftTitle();
  const action = o.status === "delivered" && !opened;
  return `<div class="giftRecord"><strong>${label}</strong>${giftPreview(o.gift)}
 ${
   action
     ? `<small>${tr("Chỉ chia sẻ riêng. Người có mã sẽ nhận toàn bộ quà trong đơn một lần.", "Share privately. The first person to use the code receives all gifts in this order.", "Отправьте код лично. Первый получатель заберёт все подарки заказа.")}</small>
 <button class="soft" data-issue-gift="${esc(o.id)}" data-replace="${o.giftState === "issued"}">${o.giftState === "issued" ? tr("Thay mã cũ bằng mã mới", "Replace previous code", "Заменить прежний код") : tr("Tạo mã tặng", "Create gift code", "Создать код")}</button><div class="giftPass" role="status"></div>`
     : ""
 }</div>`;
}
function giftInbox() {
  if (!localLab || !labAccount) return "";
  const gifts = labAccount.gifts || [];
  return `<section class="paper giftInbox"><h2>${icon("gift")}${inboxTitle()} · ${gifts.length}</h2>
 <form id="openGift"><label for="giftCode">${tr("Nhận quà bằng mã", "Claim a gift", "Получить подарок по коду")}</label>
 <div><input type="text" maxlength="48" required id="giftCode" spellcheck="false" autocomplete="off" placeholder="PUNI-…"><button class="violet">${tr("Mở quà", "Open gift", "Открыть")}</button></div>
 <small role="status"></small></form>
 ${gifts
   .map(
     ({ gift, keys }) =>
       `<article class="receivedGift" tabindex="-1">${giftPreview(gift)}${keys
         .map(lineItem)
         .filter(Boolean)
         .map(
           (x) =>
             `<a class="orderLine" href="${lineHref(x)}"><span class="orderThumb">${lineArt(x, true)}</span><strong>${esc(x.name)}</strong></a>`,
         )
         .join("")}</article>`,
   )
   .join("")}
 </section>`;
}
function bindGiftInbox() {
  const form = $("#openGift");
  if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const open = form.querySelector("button"),
      status = form.querySelector("small");
    if (open.disabled) return;
    open.disabled = true;
    const code = $("#giftCode").value.trim();
    $("#giftCode").value = "";
    try {
      await lab("openGift", { code });
      if (!form.isConnected) return;
      const fresh = await lab("account").catch(() => null);
      if (!fresh) {
        if (form.isConnected)
          status.textContent = tr(
            "Đã nhận quà. Làm mới tài khoản để xem.",
            "Gift claimed. Refresh your account to see it.",
            "Подарок получен. Обновите страницу.",
          );
        return;
      }
      if (!form.isConnected) return;
      labAccount = fresh;
      render();
      $(".receivedGift")?.focus();
    } catch {
      status.textContent = tr(
        "Mã không hợp lệ, đã dùng hoặc thuộc đơn của bạn.",
        "Invalid, already used or your own gift.",
        "Код неверен, использован или принадлежит вам.",
      );
      open.disabled = false;
    }
  };
  for (const button of document.querySelectorAll("[data-issue-gift]")) {
    const ref = button.dataset.issueGift;
    button.onclick = async () => {
      if (button.disabled) return;
      button.disabled = true;
      const output = button.nextElementSibling;
      output.replaceChildren();
      try {
        const result = await lab("giftCode", {
          id: ref,
          replace: button.dataset.replace === "true",
        });
        if (!button.isConnected) return;
        const record = labAccount?.orders.find((o) => o.id === ref);
        if (record) record.giftState = "issued";
        button.hidden = true;
        const field = document.createElement("input"),
          copyButton = document.createElement("button");
        field.readOnly = true;
        field.value = result.code;
        field.setAttribute(
          "aria-label",
          tr("Mã tặng", "Gift code", "Код подарка"),
        );
        copyButton.className = "soft";
        copyButton.textContent = tr("Sao chép", "Copy", "Копировать");
        copyButton.onclick = async () => {
          try {
            await navigator.clipboard.writeText(field.value);
            copyButton.textContent = tr("Đã chép", "Copied", "Скопировано");
          } catch {
            field.focus();
            field.select();
          }
        };
        output.append(field, copyButton);
      } catch {
        output.textContent = tr(
          "Không tạo được mã. Hãy làm mới đơn.",
          "Could not issue a code. Refresh orders.",
          "Не удалось создать код. Обновите заказы.",
        );
        button.disabled = false;
      }
    };
  }
}

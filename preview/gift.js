// Keep recipient details in memory only, never in URLs or local storage.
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
  items.length > 0 && items.length <= 10 && items.every(giftEligible);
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
    card: card
      ? { ...card }
      : { discordId: "", to: "", note: "", style: "iris" },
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
 <label for="giftDiscordId">Discord ID</label>
 <div class="giftAddress"><input id="giftDiscordId" type="text" inputmode="numeric" maxlength="20" autocomplete="off" required spellcheck="false" aria-describedby="recipientResult" placeholder="${tr("Nhập ID Discord của bạn bè", "Friend’s Discord ID", "Discord ID друга")}" value="${esc(card.discordId)}">
 ${localLab ? `<button type="button" class="soft" id="checkRecipient">${tr("Kiểm tra", "Verify", "Проверить")}</button>` : ""}</div>
 <small role="status" id="recipientResult"></small>
 <p class="giftHelp">${localLab ? tr("Bot sẽ gửi quà qua tin nhắn riêng khi đơn được giao. Người nhận cần bật nhận quà trong Tài khoản. Đây là bản mô phỏng.", "The bot sends a private message on delivery. Your friend must enable gifts in Account. Simulation only.", "Бот отправит подарок в личные сообщения при доставке. Другу нужно разрешить подарки в аккаунте. Это симуляция.") : tr("Quà sẽ đến qua DM Discord. Bản xem thử chỉ kiểm tra định dạng ID và lưu nháp, chưa gửi tin.", "Delivery by Discord DM. Preview only checks the ID format and saves drafts. No messages are sent.", "Доставка в личные сообщения Discord. Доступны только проверка формата ID и черновик, без отправки.")}</p>
 <div id="cardPreview">${giftPreview(card)}</div>
 <fieldset><legend>${tr("Màu thiệp", "Card colour", "Цвет открытки")}</legend>
 ${cardStyles()
   .map(
     ([key, title]) =>
       `<label><input type="radio" name="artwork" value="${key}" ${key === card.style ? "checked" : ""}><span data-artwork="${key}">${title}</span></label>`,
   )
   .join("")}</fieldset>
 <label for="giftTo">${tr("Tên trên thiệp (tùy chọn)", "Name on card (optional)", "Имя на открытке (необязательно)")}</label>
 <input id="giftTo" maxlength="40" autocomplete="off" placeholder="${tr("Tên hoặc biệt danh", "Name or nickname", "Имя или ник")}" value="${esc(card.to)}">
 <label for="giftNote">${tr("Lời chúc (tùy chọn)", "Message (optional)", "Пожелание (необязательно)")}<small id="noteSize">${card.note.length}/180</small></label>
 <textarea id="giftNote" maxlength="180" autocomplete="off" rows="3" placeholder="${defaultNote()}">${esc(card.note)}</textarea>
 <small id="cardIssue" role="status"></small>
 </div>`
     : ""
 }</section>`;
}
function cardValue() {
  if (!giftPlan) return null;
  const { discordId, to, note, style } = giftPlan.card;
  return {
    discordId: discordId.trim(),
    to: to.trim(),
    note: note.trim(),
    style,
  };
}
function recipientSyntax(id) {
  return /^[1-9]\d{16,19}$/.test(id) && BigInt(id) < 1n << 64n;
}
function cardTextValid(card) {
  return (
    card.to.length <= 40 &&
    card.note.length <= 180 &&
    !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(
      card.to + card.note.replace(/\n/g, ""),
    )
  );
}
function giftValid() {
  const card = cardValue();
  return (
    !card ||
    (recipientSyntax(card.discordId) &&
      (!localLab || giftPlan.checked === card.discordId) &&
      cardTextValid(card))
  );
}
function bindGiftEditor(keys, update) {
  if (!$("#forFriend")) return;
  $("#forFriend").onclick = () => {
    if (!giftPlan) {
      giftPlan = {
        selection: giftSet(keys),
        card: { discordId: "", to: "", note: "", style: "iris" },
      };
      checkoutKey = "";
      render();
    }
    $("#giftDiscordId").focus();
  };
  $("#forMyself").onclick = () => {
    if (!giftPlan) return;
    giftPlan = null;
    checkoutKey = "";
    render();
    $("#forMyself").focus();
  };
  if (!giftPlan) return;
  const id = $("#giftDiscordId"),
    check = $("#checkRecipient"),
    result = $("#recipientResult");
  const plan = giftPlan;
  const showStatus = () => {
    const value = id.value.trim(),
      ok = recipientSyntax(value),
      ready = ok && plan.checked === value;
    if (check) check.disabled = !ok || ready;
    id.setAttribute("aria-invalid", String(!!value && !ok));
    result.dataset.ready = String(ready);
    result.textContent = !value
      ? tr(
          "Dùng ID số, không dùng tên Discord.",
          "Use the numeric ID, not the username.",
          "Введите числовой ID, а не имя.",
        )
      : !ok
        ? tr(
            "ID cần có 17–20 chữ số hợp lệ.",
            "Enter a valid 17–20 digit ID.",
            "Укажите действительный ID из 17–20 цифр.",
          )
        : ready
          ? tr(
              "Đã xác nhận người nhận",
              "Recipient verified",
              "Получатель подтверждён",
            ) +
            " · ••••" +
            value.slice(-4)
          : localLab
            ? tr(
                "Kiểm tra ID trước khi đặt hàng.",
                "Verify the ID to continue.",
                "Проверьте ID, чтобы продолжить.",
              )
            : tr("Đúng định dạng ID", "Valid ID format", "Верный формат ID");
  };
  showStatus();
  if (check)
    check.onclick = async () => {
      const value = id.value.trim();
      if (check.disabled || !recipientSyntax(value)) return;
      id.readOnly = true;
      check.disabled = true;
      result.textContent = "…";
      try {
        const data = await lab("checkGiftRecipient", { discordId: value });
        if (
          !check.isConnected ||
          plan !== giftPlan ||
          id.value.trim() !== value
        )
          return;
        if (data.suffix !== value.slice(-4)) throw Error();
        plan.checked = value;
        showStatus();
        update();
      } catch {
        result.textContent = tr(
          "Chưa thể gửi. Kiểm tra ID và quyền nhận quà của bạn bè.",
          "Check your friend’s ID and gift permissions.",
          "Проверьте ID друга и разрешение на подарки.",
        );
        check.disabled = false;
      } finally {
        id.readOnly = false;
      }
    };
  const redraw = (e) => {
    if (e.target === id) {
      plan.checked = null;
      showStatus();
    }
    giftPlan.card = {
      discordId: id.value,
      to: $("#giftTo").value,
      note: $("#giftNote").value,
      style: $('.giftEditor input[name="artwork"]:checked').value,
    };
    checkoutKey = "";
    const card = cardValue();
    $("#noteSize").textContent = giftPlan.card.note.length + "/180";
    $("#cardPreview").innerHTML = giftPreview(card);
    $("#cardIssue").textContent = cardTextValid(card)
      ? ""
      : tr("Kiểm tra nội dung thiệp.", "Check your card.", "Проверьте текст.");
    update();
  };
  $(".giftFields").oninput = redraw;
}
function giftStateText(o) {
  if (!o.gift || o.status !== "delivered") return statusText(o.status);
  if (o.giftState === "sent")
    return tr("Đã gửi DM thử", "Test DM sent", "Тестовое ЛС отправлено");
  if (o.giftState === "blocked")
    return tr("Chưa gửi được DM", "DM blocked", "ЛС недоступны");
  if (["review", "unknown"].includes(o.giftState))
    return tr(
      "Cần kiểm tra giao quà",
      "Delivery needs review",
      "Нужна проверка доставки",
    );
  return tr("Đang gửi quà", "Sending gift", "Отправляем подарок");
}
function giftOrder(o) {
  if (!o.gift) return "";
  const suffix = o.giftSuffix || o.gift.discordId?.slice(-4);
  return `<div class="giftRecord" data-dm="${esc(o.giftState || "draft")}"><strong>Discord DM · ••••${esc(suffix || "")}</strong>${giftPreview(o.gift)}
  ${o.giftState === "blocked" ? `<small>${tr("Nhờ bạn bật nhận quà và mở DM rồi thử lại.", "Ask your friend to enable gifts and DMs before retrying.", "Попросите друга разрешить подарки и личные сообщения.")}</small><button class="soft" data-retry-dm="${esc(o.id)}">${tr("Gửi lại DM", "Retry DM", "Повторить отправку")}</button>` : ""}</div>`;
}
function giftInbox() {
  if (!localLab || !labAccount?.linked) return "";
  const gifts = labAccount.gifts || [];
  return `<section class="paper giftInbox"><h2>${icon("gift")}${inboxTitle()} · ${gifts.length}</h2>
 <small>Discord DM · ${tr("Mô phỏng", "Simulation", "Симуляция")}</small>
 <div class="dmSetting"><span>Discord ID</span><code id="myDiscordId">${esc(labAccount.discordId)}</code></div>
 <label class="dmChoice"><input type="checkbox" id="allowGiftDm" ${labAccount.allowGifts ? "checked" : ""}>${tr("Nhận quà từ bạn bè qua DM Discord", "Receive gifts from friends by Discord DM", "Принимать подарки в личных сообщениях Discord")}</label>
 <small role="status" id="dmFeedback"></small>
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
  const allow = $("#allowGiftDm");
  if (allow)
    allow.onchange = async () => {
      const state = allow.checked;
      const status = $("#dmFeedback");
      allow.disabled = true;
      try {
        await lab("allowGiftDm", { allow: state });
        if (!allow.isConnected) return;
        labAccount.allowGifts = state;
        status.textContent = state
          ? tr("Đã bật nhận quà.", "Gifts enabled.", "Подарки разрешены.")
          : tr("Đã tắt nhận quà.", "Gifts disabled.", "Подарки отключены.");
      } catch {
        allow.checked = !state;
        status.textContent = unavailable();
      } finally {
        allow.disabled = false;
      }
    };
  document.querySelectorAll("[data-retry-dm]").forEach((button) => {
    button.onclick = async () => {
      button.disabled = true;
      try {
        await lab("retryGiftDm", { id: button.dataset.retryDm });
        if (button.isConnected) $("#reloadAccount").click();
      } catch {
        if (button.isConnected) {
          button.disabled = false;
          $("#accountStatus").textContent = unavailable();
        }
      }
    };
  });
}

const reviewTitle = () => tr("Kiểm tra đơn", "Review order", "Проверить заказ");
const historyTitle = () => tr("Đơn hàng", "Orders", "Заказы");
const saveDraft = () => tr("Lưu bản nháp", "Save draft", "Сохранить черновик");
const unavailable = () =>
  tr(
    "Chưa thể xác nhận. Kiểm tra lại giá, mã và tồn kho.",
    "Cannot confirm. Check prices, code and availability.",
    "Не удалось подтвердить. Проверьте цены, код и наличие.",
  );
const statusText = (key) =>
  ({
    reserved: tr("Đã giữ hàng", "Reserved", "В резерве"),
    paid: tr("Đã thanh toán thử", "Test payment received", "Тестовая оплата"),
    delivered: tr("Đã giao thử", "Test delivery complete", "Тестовая доставка"),
    cancelled: tr("Đã hủy", "Cancelled", "Отменён"),
    draft: tr("Bản nháp", "Draft", "Черновик"),
  })[key] || "—";
async function lab(action, data = {}) {
  if (!localLab) throw Error("offline");
  const epoch = labEpoch;
  const result = await fetch("/lab", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Puni-Lab": labToken },
    body: JSON.stringify({ action, ...data }),
    signal: AbortSignal.timeout(action === "reviewBoost" ? 10000 : 5000),
  });
  if (!result.ok) throw Error("rejected");
  const value = await result.json();
  if (epoch !== labEpoch) throw Error("changed");
  return value;
}
function showReview(main) {
  const items = selectedLines();
  const keys = items.map((x) => x.slug),
    cents = items.reduce((n, x) => n + (linePrice(x) ?? 0), 0),
    quotes = items.filter((x) => linePrice(x) === null).length;
  const boosts = boostRequest(keys),
    needsReview = keys.some((k) => isBoost(k) && !approvedBoost(k));
  const surprises = keys.filter((k) => mysteries.has(k));
  if (giftPlan && (!canGift(items) || giftPlan.selection !== giftSet(keys))) {
    giftPlan = null;
    checkoutKey = "";
  }
  const signature = JSON.stringify([keys, boosts, surprises]);
  if (couponResult?.signature !== signature) {
    activeCoupon = "";
    couponResult = null;
  }
  const discount = couponResult?.discount || 0;
  const discountLabel = tr("Mã giảm giá", "Discount code", "Промокод");
  const deliveryLabel = tr("Nhận hàng", "Delivery", "Получение");
  main.innerHTML = `<section class="journey reviewView">
   <div class="purchaseBar">
    <a class="shopAll" href="#cart">${icon("back")}${t(14)}</a>
    ${items.length ? purchaseSteps(true) : ""}
   </div>
   <h1>${reviewTitle()}</h1>
   <div class="journeyGrid">
 <div class="reviewLines">${giftEditor(items)}<section class="paper selectedLines"><h2>${shopText("products")} <span class="lineCount">${items.length}</span></h2>${items.map((x) => lineLink(x.slug, mysteries.has(x.slug)) + boostTarget(x.slug) + (!x.service && discordFeed?.server ? `<div class="reviewDecor">${decorTag(x)}</div>` : "")).join("") || `<p>${cartT("choose")}</p><a class="shopAll" href="#products">${shopText("products")} ${icon("arrow")}</a>`}</section>
 <section class="paper deliverySection" ${giftPlan || !items.length ? "hidden" : ""}><h2>${icon("bag")}${deliveryLabel}</h2><p>${tr("Tài khoản Discord đang dùng", "Current Discord account", "Текущий аккаунт Discord")} · ${discordAvatar ? accountTitle() : tr("Chưa xác minh", "Unverified", "Не подтверждён")}</p>
 ${[...new Set(items.map((x) => (x.service ? shopText(x.service.delivery) : copy("gift"))))].map((x) => `<p>${esc(x)}</p>`).join("")}
 <small>${tr("Chỉ kiểm tra lựa chọn. Không gửi thông tin đăng nhập hoặc mã sản phẩm.", "Review only. Do not enter credentials or product keys.", "Только проверка. Не вводите пароли и ключи.")}</small></section></div>
 <section class="paper finalBill" aria-label="${cartT("summary")}"><div class="billHero"><div class="receiptCaption">${icon("bag")}${cartT("summary")}</div><h2>${quotes ? knownOnly() : t(16)}</h2><strong>${!cents && quotes ? shopText("contact") : money(cents - discount)}</strong><small>${demoBadge()}</small></div>
 <div class="pricePair originalCharge">${cartT("original")}<b>${!cents && quotes ? "—" : money(cents, "USD")}</b></div>
 ${discount ? `<div class="pricePair couponSavings"><span><i class="couponSeal" aria-hidden="true">${icon("tick")}</i>${esc(activeCoupon)}<button type="button" id="clearPromo" aria-label="${tr("Gỡ mã giảm giá", "Remove discount code", "Удалить промокод")}">${icon("close")}</button></span><b>− ${money(discount, "USD")}</b></div>` : ""}
 ${cur !== "USD" && !quotes && discount ? `<div class="pricePair">${tr("Sau giảm giá", "After discount", "Со скидкой")}<b>${money(cents - discount, "USD")}</b></div>` : ""}
 ${conversionNote()}
 ${quotes ? `<p class="quoteNote">${quoteLabel()} · ${quotes}</p>` : ""}
 ${decorPanel(items)}
 <form id="coupon"><label for="promo">${discountLabel}</label><div><input id="promo" autocomplete="off" maxlength="20" value="${esc(activeCoupon)}" aria-describedby="promoFeedback" spellcheck="false"><button class="soft">${tr("Áp dụng", "Apply", "Применить")}</button></div>
 <small id="promoFeedback" role="status">${discount ? tr("Đã áp dụng mã giảm giá.", "Discount applied.", "Промокод применён.") : ""}</small></form>
 <p id="reviewStatus" role="status">${localLab ? demoBadge() : tr("Mã cần được cửa hàng xác nhận. Bản nháp chỉ lưu trong phiên này.", "Codes need store verification. Drafts last for this session.", "Магазин проверит код. Черновики хранятся до конца сеанса.")}</p>
 ${localLab ? `<button class="violet" id="reserveTest" aria-describedby="reviewStatus" ${needsReview || quotes || !items.length ? "disabled" : ""}>${tr("Giữ hàng thử", "Test reservation", "Тестовый резерв")}</button>` : ""}
 <button class="${localLab ? "soft" : "violet"}" id="savePlan" ${keys.length ? "" : "disabled"}>${saveDraft()}</button>
 <div class="paymentBoundary"><small id="payHint">${tr("Thanh toán thật đang tắt trong bản thử.", "Live payments are disabled in this preview.", "Реальная оплата в этой версии отключена.")}</small></div>
 <button id="checkout" disabled aria-describedby="payHint" class="soft">${icon("lock")}${t(15)}</button></section></div></section>`;
  bindDecorBatch(items, true);
  const msg = $("#reviewStatus"),
    promo = $("#promo"),
    promoFeedback = $("#promoFeedback");
  const submit = $("#reserveTest");
  const save = $("#savePlan");
  let verifiedStock = false;
  const updateActions = () => {
    save.disabled = !keys.length || !giftValid();
    if (submit)
      submit.disabled =
        !verifiedStock || !giftValid() || promo.value !== activeCoupon;
  };
  bindGiftEditor(keys, updateActions);
  updateActions();
  if (needsReview) msg.textContent = verifyServer();
  if (submit && !needsReview && !quotes && keys.length) {
    submit.disabled = true;
    msg.textContent = tr(
      "Đang kiểm tra kho thử…",
      "Checking test stock…",
      "Проверка тестового склада…",
    );
    void lab("quote", { keys, boosts, code: activeCoupon })
      .then((q) => {
        if (!msg.isConnected || promo.readOnly) return;
        const ready =
          q.available && q.total === cents - discount && q.subtotal === cents;
        msg.textContent = ready
          ? tr(
              "Có hàng thử · Giữ trong 15 phút",
              "Test stock · Held for 15 minutes",
              "Тестовый запас · Резерв на 15 минут",
            )
          : tr(
              "Chưa đủ hàng thử hoặc giá đã đổi. Kiểm tra lại bằng nút Áp dụng.",
              "Test stock or price changed. Press Apply to recheck.",
              "Изменились цена или запас. Нажмите Применить.",
            );
        verifiedStock = ready;
        updateActions();
      })
      .catch(() => {
        msg.textContent = unavailable();
      });
  }
  if ($("#clearPromo")) {
    $("#clearPromo").onclick = () => {
      promo.value = "";
      $("#coupon").requestSubmit();
    };
  }
  promo.oninput = () => {
    promo.removeAttribute("aria-invalid");
    const pristine = promo.value === activeCoupon;
    promoFeedback.textContent = !pristine
      ? tr("Áp dụng để cập nhật tổng tiền.", "Apply to update the total.", "Примените код для пересчёта.")
      : discount ? tr("Đã áp dụng mã giảm giá.", "Discount applied.", "Промокод применён.") : "";
    updateActions();
  };
  $("#coupon").onsubmit = async (e) => {
    e.preventDefault();
    const code = promo.value.trim().toUpperCase();
    if (!localLab) {
      promoFeedback.textContent = tr(
        "Chưa kết nối máy chủ kiểm tra mã.",
        "Code validation is offline.",
        "Нет связи для проверки кода.",
      );
      return;
    }
    verifiedStock = false;
    if (submit) submit.disabled = true;
    const apply = $("#coupon button");
    if (apply.disabled) return;
    apply.disabled = true;
    promoFeedback.textContent = tr("Đang kiểm tra mã…", "Checking code…", "Проверяем код…");
    promo.readOnly = true;
    $("#coupon").setAttribute("aria-busy", "true");
    promo.removeAttribute("aria-invalid");
    const remove = $("#clearPromo");
    if (remove) remove.disabled = true;
    try {
      const result = await lab("quote", { keys, boosts, code });
      if (
        !msg.isConnected ||
        promo.value.trim().toUpperCase() !== code ||
        result.subtotal !== cents
      )
        throw Error();
      couponResult = { signature, discount: result.discount };
      activeCoupon = code;
      checkoutKey = "";
      render();
      const bill = $(".finalBill");
      if (bill && (result.discount || discount))
        bill.dataset.promo = result.discount ? "applied" : "removed";
      if (discount && !code)
        $("#promoFeedback").textContent = tr("Đã gỡ mã giảm giá.", "Discount removed.", "Промокод удалён.");
      $("#coupon button")?.focus({ preventScroll: true });
    } catch {
      promo.setAttribute("aria-invalid", "true");
      promoFeedback.textContent = unavailable();
    } finally {
      promo.readOnly = false;
      promo.form?.removeAttribute("aria-busy");
      if (remove) remove.disabled = false;
      apply.disabled = false;
    }
  };
  $("#savePlan").onclick = () => {
    if (!giftValid() || !keys.length) return;
    const gift = cardValue();
    if (
      !drafts.some(
        (d) =>
          JSON.stringify([
            d.keys,
            d.boosts,
            d.surprises || [],
            d.gift || null,
          ]) ===
          JSON.stringify([
            keys,
            keys.filter(isBoost).map((sku) => ({ sku, qty: boostCount(sku) })),
            surprises,
            gift,
          ]),
      )
    )
      drafts = [
        {
          status: "draft",
          gift,
          surprises,
          keys,
          boosts: keys
            .filter(isBoost)
            .map((sku) => ({ sku, qty: boostCount(sku) })),
        },
        ...drafts,
      ].slice(0, 12);
    giftPlan = null;
    location.hash = "account";
  };
  if (submit)
    submit.onclick = async () => {
      if (submit.disabled || !giftValid() || !verifiedStock) return;
      const gift = cardValue();
      submit.disabled = true;
      submit.setAttribute("aria-busy", "true");
      msg.textContent = tr("Đang giữ hàng thử…", "Reserving test stock…", "Резервируем тестовый товар…");
      verifiedStock = false;
      for (const el of main.querySelectorAll(
        ".giftEditor input,.giftEditor textarea,.giftEditor button,#savePlan,#promo,#coupon button,#clearPromo",
      ))
        el.disabled = true;
      if (!checkoutKey) checkoutKey = crypto.randomUUID();
      try {
        await lab("reserve", {
          gift,
          surprises,
          keys,
          boosts,
          code: activeCoupon,
          request: checkoutKey,
          total: cents - discount,
        });
        checkoutKey = "";
        giftPlan = null;
        labAccount = null;
        couponResult = null;
        for (const key of keys) {
          boostApprovals.delete(key);
          cart.delete(key);
          mysteries.delete(key);
          unchecked.delete(key);
        }
        persist();
        if (msg.isConnected) location.hash = "account";
      } catch {
        submit.removeAttribute("aria-busy");
        if (!msg.isConnected) return;
        msg.textContent = gift
          ? tr(
              "Chưa giữ được hàng. Kiểm tra lại người nhận và tình trạng sản phẩm.",
              "Check the recipient and stock, then retry.",
              "Проверьте получателя и наличие товара.",
            )
          : unavailable();
        if (giftPlan) {
          giftPlan.checked = null;
          $("#recipientResult").dataset.ready = "false";
          $("#recipientResult").textContent = msg.textContent;
        }
        verifiedStock = true;
        for (const el of main.querySelectorAll(
          ".giftEditor input,.giftEditor textarea,.giftEditor button,#savePlan,#promo,#coupon button,#clearPromo",
        ))
          el.disabled = false;
        updateActions();
      }
    };
}
function pendingDelivery(order) {
  return order.gift && order.status === "delivered" && order.giftState !== "sent";
}
function orderStage(order) {
  if (!order.id) return "draft";
  if (pendingDelivery(order) || ["reserved", "paid"].includes(order.status)) return "active";
  return order.status;
}
function orderMilestones(order) {
  if (!order.id || order.status === "cancelled") return "";
  const state = pendingDelivery(order) ? "paid" : order.status;
  const labels = [
    tr("Giữ hàng", "Reserved", "Резерв"),
    t(15),
    order.gift ? tr("Gửi DM", "Send DM", "Отправка ЛС") : tr("Giao hàng", "Delivery", "Доставка"),
  ];
  return `<div class="progressTrack" data-state="${esc(state)}" aria-hidden="true"><i></i><i></i><i></i></div>
    <ol class="statusLabels">${labels.map((label, i) =>
      `<li ${["reserved", "paid", "delivered"][i] === state ? 'aria-current="step"' : ""}>${label}</li>`
    ).join("")}</ol>`;
}
function orderFilter(orders) {
  const stages = new Set(orders.map(orderStage));
  if (stages.size < 2) return "";
  const labels = [
    ["all", tr("Tất cả", "All", "Все")],
    ["active", tr("Đang xử lý", "In progress", "В работе")],
    ["delivered", tr("Hoàn tất", "Completed", "Готово")],
    ["draft", statusText("draft")],
    ["cancelled", statusText("cancelled")],
  ];
  return `<div class="orderFilter" role="group" aria-label="${historyTitle()}">${labels
    .filter(([stage]) => stage === "all" || stages.has(stage))
    .map(([stage, title]) => `<button type="button" data-order-stage="${stage}" aria-pressed="${stage === "all"}">${title}</button>`)
    .join("")}</div>`;
}
// Lucian #008. Copy only the ID already displayed in this private account view.
// Never touch the clipboard on load or for recipient IDs and redemption data.
function personalId(value, ownDiscord = false) {
  const title = ownDiscord
    ? tr("Sao chép Discord ID", "Copy Discord ID", "Скопировать Discord ID")
    : tr("Sao chép mã đơn", "Copy order ID", "Скопировать номер заказа");
  return `<div class="idTools">
    <code${ownDiscord ? ' id="myDiscordId"' : ""}>${esc(value)}</code>
    <button type="button" class="copyId" aria-label="${title}" title="${title}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
       <rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>
      </svg>${icon("tick")}
    </button>
    <small role="status" class="copyStatus"></small>
   </div>`;
}
function bindPersonalIds(main) {
  for (const button of main.querySelectorAll(".copyId")) {
    let timer;
    const tools = button.closest(".idTools");
    const code = tools.querySelector("code");
    const status = tools.querySelector(".copyStatus");
    button.onclick = async () => {
      if (button.disabled) return;
      button.disabled = true;
      clearTimeout(timer);
      delete tools.dataset.copied;
      try {
        await navigator.clipboard.writeText(code.textContent);
        if (!button.isConnected) return;
        tools.dataset.copied = "true";
        status.textContent = tr("Đã sao chép", "Copied", "Скопировано");
        timer = setTimeout(() => {
          delete tools.dataset.copied;
          status.textContent = "";
        }, 2000);
      } catch {
        if (!button.isConnected) return;
        const selection = window.getSelection();
        selection?.selectAllChildren(code);
        status.textContent = tr(
          "Sao chép thủ công phần đã chọn.",
          "Copy the selected ID manually.",
          "Скопируйте выделенный ID вручную.",
        );
      } finally {
        button.disabled = false;
      }
    };
  }
}
function showAccount(main) {
  const records = labAccount?.orders || [];
  const orders = [...records, ...drafts];
  const watching = tr("Theo dõi tồn kho", "Stock alerts", "Наличие");
  main.innerHTML = `<section class="journey accountView"><div class="profileBand"><div class="identity">${discordAvatar ? `<img data-discord-avatar src="${esc(discordAvatar)}" alt="">` : icon("person")}</div>
<div><h1>${accountTitle()}</h1><span>${localLab ? demoBadge() : discordAvatar ? "Discord" : tr("Chế độ khách", "Guest mode", "Гостевой режим")}</span></div>
 <div class="profileLinks"><a href="#saved">${icon("heart")}${t(11)} · ${saved.size}</a><a href="#recent">${icon("history")}${t(25)}</a></div></div>
 <div class="journeyGrid"><section class="paper orderHistory">
 <div class="orderTitle"><h2>${historyTitle()} <span class="lineCount">${orders.length}</span></h2>
 ${localLab ? `<button id="reloadAccount" class="soft">${tr("Làm mới", "Refresh", "Обновить")}</button>` : ""}</div>
 ${orderFilter(orders)}
 <div class="orderHelp"><strong>${tr("Không vào được Discord?","Can’t access Discord?","Нет доступа к Discord?")}</strong>
 <a href="mailto:support@punistore.com">support@punistore.com</a>
 <small>${tr("Đây là đơn thử trên máy. Không gửi mã thử, mật khẩu hoặc mã xác minh.","These orders are local tests. Never send test IDs, passwords or verification codes.","Заказы здесь тестовые. Не отправляйте тестовые номера, пароли или коды подтверждения.")}</small></div>
 <p id="accountStatus" role="status">${localLab && !labAccount ? tr("Đang tải đơn hàng…", "Loading orders…", "Загрузка заказов…") : ""}</p>
 ${
   orders
     .map(
       (
         o,
         i,
       ) => `<article class="record" data-stage="${esc(orderStage(o))}">
 <div class="recordHead"><div><strong>${giftStateText(o)}</strong>${o.id ? `<small>#${esc(o.id.slice(0, 8).toUpperCase())}</small>` : ""}</div>
 ${o.id ? `<div class="orderAmount"><b>${money(o.total)}</b>${cur === "USD" ? "" : `<small>${money(o.total, "USD")}</small>`}</div>` : ""}</div>
 ${orderMilestones(o)}
 ${o.id ? `<details class="orderId"><summary>${tr("Mã đơn đầy đủ", "Full order ID", "Номер заказа")}</summary>${personalId(o.id)}</details>` : ""}
 ${giftOrder(o)}<div class="recordLines">${o.keys
   .map((k) => lineItem(k))
   .filter(Boolean)
   .map((x) => {
     if (o.surprises?.includes(x.slug) && o.status !== "delivered")
       return surpriseTitle() + " · " + surpriseHint();
     if (o.surprises?.includes(x.slug)) return lineLink(x.slug);
     const entry = o.boosts?.find((b) => b.sku === x.slug);
     return esc(
       x.name +
         " · " +
         lineText(x, entry?.qty) +
         (entry?.label ? " · " + entry.label : ""),
     );
   })
   .join("<br>")}</div>
 <button class="soft" ${o.surprises?.length && o.id && ["reserved", "paid"].includes(o.status) ? "hidden" : ""} data-repeat="${i}">${icon("cart")}${o.id ? (o.gift ? tr("Tặng lần nữa", "Gift again", "Подарить ещё раз") : tr("Mua lại", "Buy again", "Повторить")) : o.gift ? tr("Sửa thiệp", "Edit card", "Изменить открытку") : tr("Mở trong giỏ", "Open in cart", "Открыть в корзине")}</button>
 ${o.id ? "" : `<button class="watchProduct" data-forget="${i - records.length}">${t(19)}</button>`}</article>`,
     )
     .join("") ||
   (localLab && !labAccount ? "" : `<div class="noOrders">${icon("bag")}<p>${tr("Chưa có đơn nào trong phiên này.", "No orders this session.", "В этом сеансе заказов нет.")}</p><a class="shopAll" href="#products">${shopText("products")} ${icon("arrow")}</a></div>`)
 }
 </section><div class="accountTools">${giftInbox()}<section class="paper watchList"><h2>${icon("bell")}${watching} <span class="lineCount">${watches.size}</span></h2><p>${tr("Danh sách theo dõi trên thiết bị. Chưa bật gửi tin.", "Watchlist on this device. Messaging is off.", "Список на устройстве. Уведомления отключены.")}</p>
 ${[...watches].map((k) => `<div class="watched">${lineLink(k)}${watchButton(k)}</div>`).join("")}
 ${localLab && labAccount?.alerts?.length ? `<p>${labAccount.alerts.map((k) => esc(lineItem(k).name) + " · " + tr("Có hàng thử", "Test stock available", "Тестовый запас")).join("<br>")}</p>` : ""}
 </section></div></div></section>`;
  const filters = main.querySelectorAll("[data-order-stage]");
  for (const button of filters) {
    button.onclick = () => {
      const stage = button.dataset.orderStage;
      for (const filter of filters) filter.setAttribute("aria-pressed", String(filter === button));
      let count = 0;
      for (const row of main.querySelectorAll(".orderHistory .record")) {
        row.hidden = stage !== "all" && row.dataset.stage !== stage;
        if (!row.hidden) count++;
      }
      $("#accountStatus").textContent = historyTitle() + " · " + count + "/" + orders.length;
    };
  }
  bindGiftInbox();
  bindPersonalIds(main);
  if (localLab && labAccount) {
    const linked = labAccount.linked;
    const section = document.createElement("section");
    section.className = "paper botDemo";
    section.innerHTML = `<h2>${icon("link")}Discord</h2>
    <strong class="discordConnection" data-linked="${linked}">${linked ? tr("Đã liên kết thử", "Test account linked", "Тестовый аккаунт привязан") : tr("Chưa liên kết", "Not linked", "Не привязан")}</strong>
   <p>${tr("Dùng tài khoản thử trên máy. Không gửi tin đến Discord.", "Local test account. No Discord messages are sent.", "Локальный тест. Сообщения в Discord не отправляются.")}</p>
   <button id="linkDemo" class="soft">${linked ? tr("Ngắt liên kết", "Unlink", "Отвязать") : tr("Thử liên kết", "Test linking", "Проверить привязку")}</button>
   ${linked ? `<button id="botOrders" class="soft">/doncuatoi</button>` : ""}<output role="status"></output>`;
    main.querySelector(".accountTools").prepend(section);
    const output = section.querySelector("output"),
      link = $("#linkDemo");
    let confirm = false;
    link.onclick = async () => {
      link.disabled = true;
      try {
        if (linked || confirm) {
          await lab(linked ? "unlink" : "mockConfirm");
          labAccount = null;
          render();
        } else {
          await lab("mockLink");
          confirm = true;
          link.textContent = tr(
            "Xác nhận tài khoản thử",
            "Confirm test account",
            "Подтвердить тестовый аккаунт",
          );
          output.textContent = tr(
            "Xác nhận trong 5 phút.",
            "Confirm within 5 minutes.",
            "Подтвердите в течение 5 минут.",
          );
        }
      } catch {
        output.textContent = unavailable();
      } finally {
        link.disabled = false;
      }
    };
    if ($("#botOrders"))
      $("#botOrders").onclick = async () => {
        try {
          output.textContent = (await lab("mockOrders")).content;
        } catch {
          output.textContent = unavailable();
        }
      };
  }
  main.querySelectorAll("[data-repeat]").forEach(
    (b) =>
      (b.onclick = () => {
        const order = orders[+b.dataset.repeat];
        const ids = order.keys.filter(canAdd);
        for (const entry of order.boosts || []) {
          boostQty.set(entry.sku, entry.qty);
          boostApprovals.delete(entry.sku);
        }
        if (!ids.length) return;
        for (const k of cart) unchecked.add(k);
        for (const k of ids) {
          cart.add(k);
          if (order.surprises?.includes(k) && order.status !== "delivered")
            mysteries.add(k);
          unchecked.delete(k);
        }
        if (order.gift) chooseGift(ids, order.id ? null : order.gift);
        else {
          giftPlan = null;
          openBag();
        }
      }),
  );
  main.querySelectorAll("[data-forget]").forEach(
    (b) =>
      (b.onclick = () => {
        drafts.splice(+b.dataset.forget, 1);
        render();
      }),
  );
  if (localLab) {
    const msg = $("#accountStatus");
    const refreshAccount = async () => {
      const button = $("#reloadAccount");
      if (button.disabled) return;
      const restoreFocus = document.activeElement === button;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      msg.textContent = tr("Đang tải đơn hàng…", "Loading orders…", "Загрузка заказов…");
      try {
        const next = await lab("account");
        if (msg.isConnected) {
          labAccount = next;
          watches.clear();
          for (const k of next.watches) if (lineItem(k)) watches.add(k);
          render();
          if (restoreFocus) $("#reloadAccount")?.focus({ preventScroll: true });
        }
      } catch {
        msg.textContent = tr("Chưa tải được đơn hàng. Bấm Làm mới để thử lại.", "Couldn’t load orders. Select Refresh to try again.", "Заказы не загрузились. Нажмите «Обновить».");
      } finally {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
    };
    $("#reloadAccount").onclick = refreshAccount;
    if (!labAccount) void refreshAccount();
  }
}

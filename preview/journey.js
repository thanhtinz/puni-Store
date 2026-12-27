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
  main.innerHTML = `<section class="journey"><a class="shopAll" href="#cart">${icon("back")}${t(14)}</a><h1>${reviewTitle()}</h1><div class="journeyGrid">
 <div>${giftEditor(items)}<section class="paper"><h2>${shopText("products")} · ${items.length}</h2>${items.map((x) => lineLink(x.slug, mysteries.has(x.slug)) + boostTarget(x.slug) + (!x.service && discordFeed?.server ? `<div class="reviewDecor">${decorTag(x)}</div>` : "")).join("") || cartT("choose")}</section>
 <section class="paper" ${giftPlan ? "hidden" : ""}><h2>${tr("Nhận hàng", "Delivery", "Получение")}</h2><p>${tr("Tài khoản Discord đang dùng", "Current Discord account", "Текущий аккаунт Discord")} · ${discordAvatar ? accountTitle() : tr("Chưa xác minh", "Unverified", "Не подтверждён")}</p>
 ${[...new Set(items.map((x) => (x.service ? shopText(x.service.delivery) : copy("gift"))))].map((x) => `<p>${esc(x)}</p>`).join("")}
 <small>${tr("Chỉ kiểm tra lựa chọn. Không gửi thông tin đăng nhập hoặc mã sản phẩm.", "Review only. Do not enter credentials or product keys.", "Только проверка. Не вводите пароли и ключи.")}</small></section></div>
 <section class="paper finalBill"><div class="billHero"><small>${demoBadge()}</small><h2>${quotes ? knownOnly() : t(16)}</h2><strong>${!cents && quotes ? shopText("contact") : money(cents - discount)}</strong></div>
 <div class="pricePair">${cartT("original")}<b>${!cents && quotes ? "—" : money(cents, "USD")}</b></div>
 ${discount ? `<div class="pricePair">${esc(activeCoupon)} <b>− ${money(discount, "USD")}</b></div>` : ""}
 ${quotes ? `<p class="quoteNote">${quoteLabel()} · ${quotes}</p>` : ""}
 ${decorPanel(items)}
 <form id="coupon"><label for="promo">${tr("Mã giảm giá", "Discount code", "Промокод")}</label><div><input id="promo" autocomplete="off" maxlength="20" value="${esc(activeCoupon)}"><button class="soft">${tr("Áp dụng", "Apply", "Применить")}</button></div></form>
 <p id="reviewStatus" role="status">${localLab ? demoBadge() : tr("Mã cần được cửa hàng xác nhận. Bản nháp chỉ lưu trong phiên này.", "Codes need store verification. Drafts last for this session.", "Магазин проверит код. Черновики хранятся до конца сеанса.")}</p>
 <button class="violet" id="savePlan" ${keys.length ? "" : "disabled"}>${saveDraft()}</button>
 ${localLab ? `<button class="soft" id="reserveTest" ${needsReview || quotes || !items.length ? "disabled" : ""}>${tr("Giữ hàng thử", "Test reservation", "Тестовый резерв")}</button>` : ""}
 <button id="checkout" disabled class="soft">${icon("lock")}${t(15)}</button></section></div></section>`;
  bindDecorBatch(items, true);
  const msg = $("#reviewStatus"),
    promo = $("#promo");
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
        if (!msg.isConnected || promo.value !== activeCoupon) return;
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
  promo.oninput = () => {
    verifiedStock = false;
    if (submit) submit.disabled = true;
  };
  $("#coupon").onsubmit = async (e) => {
    e.preventDefault();
    const code = promo.value.trim().toUpperCase();
    if (!localLab) {
      msg.textContent = tr(
        "Chưa kết nối máy chủ kiểm tra mã.",
        "Code validation is offline.",
        "Нет связи для проверки кода.",
      );
      return;
    }
    verifiedStock = false;
    if (submit) submit.disabled = true;
    const apply = $("#coupon button");
    apply.disabled = true;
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
    } catch {
      msg.textContent = unavailable();
    } finally {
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
      verifiedStock = false;
      for (const el of main.querySelectorAll(
        ".giftEditor input,.giftEditor textarea,.giftEditor button,#savePlan,#promo,#coupon button",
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
          ".giftEditor input,.giftEditor textarea,.giftEditor button,#savePlan,#promo,#coupon button",
        ))
          el.disabled = false;
        updateActions();
      }
    };
}
function showAccount(main) {
  const records = labAccount?.orders || [];
  const orders = [...records, ...drafts];
  const watching = tr("Theo dõi tồn kho", "Stock alerts", "Наличие");
  main.innerHTML = `<section class="journey accountView"><div class="profileBand"><div class="identity">${discordAvatar ? `<img data-discord-avatar src="${esc(discordAvatar)}" alt="">` : icon("person")}</div>
 <div><small>PUNI STORE</small><h1>${accountTitle()}</h1><span>${localLab ? demoBadge() : discordAvatar ? "Discord" : tr("Chế độ khách", "Guest mode", "Гостевой режим")}</span></div>
 </div>
 <div class="profileLinks"><a href="#saved">${icon("heart")}${t(11)} · ${saved.size}</a><a href="#recent">${icon("back")}${t(25)}</a></div>
 <div class="journeyGrid"><section class="paper"><h2>${historyTitle()} · ${orders.length}</h2>
 <p id="accountStatus" role="status">${localLab && !labAccount ? "…" : ""}</p>
 ${
   orders
     .map(
       (
         o,
         i,
       ) => `<article class="record"><strong>${giftStateText(o)} ${o.id ? " · #" + esc(o.id.slice(0, 8).toUpperCase()) : ""}</strong>
 ${o.id ? `<details class="orderId"><summary>${tr("Mã đơn đầy đủ", "Full order ID", "Номер заказа")}</summary><code>${esc(o.id)}</code></details>` : ""}
${o.id ? `<div class="progressTrack" data-state="${o.gift && o.status === "delivered" && o.giftState !== "sent" ? "paid" : o.status}"><i></i><i></i><i></i></div><b>${money(o.total, "USD")}</b>` : ""}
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
   `<p>${tr("Chưa có đơn nào trong phiên này.", "No orders this session.", "В этом сеансе заказов нет.")}</p><a class="shopAll" href="#products">${shopText("products")} ${icon("arrow")}</a>`
 }
 </section><div>${giftInbox()}<section class="paper"><h2>${watching} · ${watches.size}</h2><p>${tr("Danh sách theo dõi trên thiết bị. Chưa bật gửi tin.", "Watchlist on this device. Messaging is off.", "Список на устройстве. Уведомления отключены.")}</p>
 ${[...watches].map((k) => `<div class="watched">${lineLink(k)}${watchButton(k)}</div>`).join("")}
 ${localLab ? `<button id="reloadAccount" class="soft">${tr("Làm mới", "Refresh", "Обновить")}</button><p>${(labAccount?.alerts || []).map((k) => esc(lineItem(k).name) + " · " + tr("Có hàng thử", "Test stock available", "Тестовый запас")).join("<br>")}</p>` : ""}
 </section></div></div></section>`;
  bindGiftInbox();
  if (localLab && labAccount) {
    const linked = labAccount.linked;
    const section = document.createElement("section");
    section.className = "paper botDemo";
    section.innerHTML = `<h2>Discord · ${tr("Mô phỏng", "Simulation", "Симуляция")}</h2>
   <p>${tr("Dùng tài khoản thử trên máy. Không gửi tin đến Discord.", "Local test account. No Discord messages are sent.", "Локальный тест. Сообщения в Discord не отправляются.")}</p>
   <button id="linkDemo" class="soft">${linked ? tr("Ngắt liên kết", "Unlink", "Отвязать") : tr("Thử liên kết", "Test linking", "Проверить привязку")}</button>
   ${linked ? `<button id="botOrders" class="soft">/doncuatoi</button>` : ""}<output role="status"></output>`;
    main.querySelector(".journey").append(section);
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
      try {
        const next = await lab("account");
        if (msg.isConnected) {
          labAccount = next;
          watches.clear();
          for (const k of next.watches) if (lineItem(k)) watches.add(k);
          render();
        }
      } catch {
        msg.textContent = unavailable();
      }
    };
    $("#reloadAccount").onclick = refreshAccount;
    if (!labAccount) void refreshAccount();
  }
}

// Keep invitations and approvals out of browser storage, URLs and the general cart.
const boostQty = new Map(),
  boostApprovals = new Map();
const isBoost = (id) => staged.get(id)?.service.section === "boost";
const boostCount = (id) => boostQty.get(id) ?? 2;
const approvedBoost = (id) => {
  const record = boostApprovals.get(id);
  return record?.quantity === boostCount(id) && record.until > Date.now()
    ? record
    : null;
};
const verifyServer = () =>
  tr("Kiểm tra máy chủ", "Check server", "Проверить сервер");
const invalidQty = () =>
  tr(
    "Nhập số chẵn từ 2 đến 200.",
    "Enter an even number from 2 to 200.",
    "Введите чётное число от 2 до 200.",
  );
function boostFields() {
  return `<div class="boostFields">
 <div class="qtyRow"><label for="boostQuantity">${shopText("amount")}</label>
 <div class="qtyStepper"><button type="button" id="boostMinus" aria-label="${tr("Giảm 2 Boost", "Remove 2 Boosts", "Уменьшить на 2")}">−</button>
 <input id="boostQuantity" type="number" min="2" step="2" max="200" value="2" required inputmode="numeric" aria-describedby="boostBounds">
 <button type="button" id="boostPlus" aria-label="${tr("Tăng 2 Boost", "Add 2 Boosts", "Добавить 2")}">+</button></div></div>
 <div id="boostBounds" class="serviceRange"><strong>2 – 200</strong><small>Boost · ${shopText("step")} 2</small></div>
 <label for="boostInvite">${tr("Link mời máy chủ Discord", "Discord server invite", "Приглашение на сервер Discord")}</label>
 <div class="inviteBox">${icon("link")}<input id="boostInvite" autocomplete="off" spellcheck="false" autocapitalize="none" inputmode="url" maxlength="512" placeholder="https://discord.gg/…" required aria-describedby="inviteHint boostResult"><span class="boostValidity" aria-hidden="true">${icon("tick")}</span><button type="button" class="clearInvite" hidden aria-label="${tr("Xóa link mời", "Clear invite", "Очистить ссылку")}">${icon("close")}</button></div>
 <small id="inviteHint">${tr("Chỉ tra cứu trên Discord khi bạn bấm kiểm tra. Puni không tham gia máy chủ.", "Only checked with Discord on request. Puni won’t join the server.", "Проверяем в Discord только по запросу. Puni не вступает на сервер.")}</small>
 <div id="checkPriceSlot"></div><div id="boostResult" aria-live="polite" aria-atomic="true"></div></div>`;
}
function boostTarget(key) {
  const row = approvedBoost(key);
  if (!isBoost(key)) return "";
  return `<a class="boostTarget" href="${lineHref(lineItem(key))}">${icon(row ? "tick" : "info")}<span>${row ? esc(row.name) : verifyServer()}</span>${icon("edit")}</a>`;
}
function boostRequest(keys) {
  return Object.fromEntries(
    keys
      .filter(isBoost)
      .map((id) => [
        id,
        { quantity: boostCount(id), review: approvedBoost(id)?.review },
      ]),
  );
}
async function checkDiscord(payload) {
  const r = await fetch("/api/discord/review", {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    headers: { "Content-Type": "application/json", "X-Puni-Review": "1" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw Error("service");
  const row = await r.json();
  if (row.quoted !== payload.quote) throw Error("service");
  return row;
}
function setupBoost(x, offer) {
  const id = stageKey(offer),
    qty = $("#boostQuantity"),
    invite = $("#boostInvite"),
    result = $("#boostResult"),
    button = $("#putService");
  const box = $(".boostFields");
  const inviteBox = box.querySelector(".inviteBox");
  const clearInvite = box.querySelector(".clearInvite");
  const first = !box.dataset.variant;
  if (first) qty.value = String(boostCount(id));
  box.dataset.variant = id;
  const label = packageLabels(x)[x.variants.indexOf(offer)];
  const amount = () => Number(qty.value);
  const priced = offer.minTotalCents !== null;
  const total = () => (priced ? offer.minTotalCents * (amount() / 2) : null);
  const supportsQuote = discordFeed?.server && discordFeed.offers[id]?.open;
  $("#checkPriceSlot").innerHTML = supportsQuote
    ? `<label class="optQuote"><input type="checkbox" id="quoteOpt"> ${tr("Cho phép bên xử lý đơn kiểm tra giá bằng link mời và số lượng đã chọn. Chưa đặt đơn.", "Allow the order processor to check pricing using this invite and quantity. No order will be placed.", "Разрешить проверку цены по ссылке и количеству через партнёра. Заказ не оформляется.")}</label>`
    : "";
  const opt = $("#quoteOpt");
  if (opt) opt.onchange = () => refresh(true);

  let checked = null;
  function note(text) {
    result.textContent = text;
    result.classList.toggle("issue", !!text);
  }
  function sync() {
    const sticky = $("#stickBuy");
    if (sticky) {
      const buy = sticky.querySelector("button");
      buy.textContent = button.textContent;
      buy.disabled = button.disabled;
      sticky.querySelector("strong").textContent =
        priced && validBoostQuantity(amount()) ? money(total()) : "—";
    }
  }
  function refresh(changed = false) {
    box.dataset.generation = String(Number(box.dataset.generation || 0) + 1);
    checked = null;
    button.disabled = !priced;
    button.textContent = priced ? verifyServer() : shopText("contact");
    if (changed) boostApprovals.delete(id);
    invite.removeAttribute("aria-invalid");
    inviteBox.dataset.state = "idle";
    clearInvite.hidden = !invite.value;
    const n = amount(),
      validQty = validBoostQuantity(n);
    qty.setAttribute("aria-invalid", String(!validQty));
    $("#boostMinus").disabled = validQty && n === 2;
    $("#boostPlus").disabled = validQty && n === 200;
    $(".servicePriceLine h2").innerHTML = !priced
      ? shopText("contact")
      : validQty
        ? `${money(total())} <span>${shopText("forBoost")} ${n} Boost</span>`
        : "—";
    $(".usdValue").hidden = !priced || !validQty || cur === "USD" || !valid(fx);
    $(".usdValue").textContent =
      priced && validQty && cur !== "USD"
        ? shopText("basePrice") + " · " + money(total(), "USD")
        : "";
    document.querySelectorAll(".packageChoices input").forEach((input) => {
      if (!(input instanceof HTMLInputElement)) return;
      const v = x.variants.find((row) => String(row.id) === input.value);
      const amountLabel = input.closest("label").querySelector("small");
      if (amountLabel)
        amountLabel.textContent = validQty
          ? money(v.minTotalCents * (n / 2))
          : "—";
    });
    note(validQty ? "" : invalidQty());
    sync();
  }
  const modify = (delta) => {
    const n = amount();
    qty.value = String(
      Math.max(
        2,
        Math.min(
          200,
          validBoostQuantity(n)
            ? n + delta
            : delta > 0
              ? Math.floor(n / 2) * 2 + 2
              : Math.ceil(n / 2) * 2 - 2,
        ),
      ),
    );
    refresh(true);
  };
  $("#boostMinus").onclick = () => modify(-2);
  $("#boostPlus").onclick = () => modify(2);
  qty.oninput = invite.oninput = () => refresh(true);
  clearInvite.onclick = () => {
    invite.value = "";
    refresh(true);
    invite.focus();
  };
  for (const input of [qty, invite])
    input.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (!checked) button.click();
      }
    };
  button.onclick = async () => {
    const n = amount(),
      quote = !!opt?.checked,
      link = invite.value.trim(),
      code = parseInvite(link);
    if (!priced) return;
    if (!validBoostQuantity(n)) {
      refresh(true);
      qty.focus();
      return;
    }
    if (!code) {
      refresh(true);
      invite.setAttribute("aria-invalid", "true");
      inviteBox.dataset.state = "error";
      note(
        tr(
          "Dán link discord.gg/… hoặc discord.com/invite/…",
          "Paste a discord.gg/… or discord.com/invite/… link.",
          "Вставьте ссылку discord.gg/… или discord.com/invite/…",
        ),
      );
      invite.focus();
      return;
    }
    if (
      checked &&
      checked.quantity === n &&
      checked.code === code &&
      checked.until > Date.now()
    ) {
      const record = {
        quantity: checked.quantity,
        until: checked.until,
        review: checked.review,
        name: checked.name,
        guildId: checked.guildId,
      };
      boostQty.set(id, n);
      boostApprovals.set(id, record);
      invite.value = "";
      checked = null;
      couponResult = null;
      checkoutKey = "";
      addProduct(id);
      return;
    }
    refresh(true);
    const request = box.dataset.generation;
    const current = () =>
      request === box.dataset.generation &&
      box.isConnected &&
      box.dataset.variant === id &&
      parseInvite(invite.value) === code &&
      n === amount();
    button.disabled = true;
    inviteBox.dataset.state = "checking";
    button.textContent = tr("Đang kiểm tra…", "Checking…", "Проверяем…");
    sync();
    try {
      const data = localLab
        ? await lab("reviewBoost", {
            sku: id,
            quantity: n,
            link: "https://discord.gg/" + code,
          })
        : discordFeed?.server
          ? await checkDiscord({
              sku: id,
              quantity: n,
              link: "https://discord.gg/" + code,
              price: offer.minTotalCents,
              quote,
            })
          : await readInvite(link);
      if (!current()) return;
      if (
        data.until <= Date.now() ||
        ((localLab || discordFeed?.server) && data.total !== total())
      )
        throw Error("price");
      checked = { ...data, quantity: n, code };
      inviteBox.dataset.state = "verified";
      const member =
        data.members === null
          ? ""
          : Number(data.members).toLocaleString(langs[lang]) +
            " " +
            tr("thành viên", "members", "участников") +
            " · ";
      result.classList.remove("issue");
      result.innerHTML = `<div class="serverProof"><div class="serverFace">${data.icon ? `<img alt="" referrerpolicy="no-referrer" src="${esc(data.icon)}">` : icon("layers")}</div><div><small>${icon("tick")}${data.quoted ? tr("Đã kiểm tra báo giá", "Quote verified", "Цена проверена") : tr("Đã kiểm tra link", "Invite verified", "Ссылка проверена")}</small><strong dir="auto">${esc(data.name)}</strong><small>${member}ID ${esc(data.guildId)}</small></div></div>
     <div class="serverBill"><span>${n} Boost · ${esc(label)}</span><b>${money(total())}</b></div>
     <small>${tr("Đúng máy chủ nhận Boost? Xác nhận để tiếp tục.", "Is this the right server? Confirm to continue.", "Это нужный сервер? Подтвердите выбор.")}</small>`;
      button.textContent = tr(
        "Xác nhận & thêm vào giỏ",
        "Confirm & add",
        "Подтвердить и добавить",
      );
      result.scrollIntoView({ block: "nearest" });
    } catch (e) {
      if (!current()) return;
      checked = null;
      inviteBox.dataset.state = "error";
      note(
        e.message === "service"
          ? tr(
              "Chưa thể xác nhận gói này. Kiểm tra link mời và cập nhật giá.",
              "Unable to confirm this package. Check your invite and refresh the price.",
              "Не удалось подтвердить пакет. Проверьте ссылку и обновите цену.",
            )
          : e.message === "price"
            ? tr(
                "Giá đã thay đổi. Tải lại trang.",
                "Price changed. Reload the page.",
                "Цена изменилась. Обновите страницу.",
              )
            : tr(
                "Không xác minh được máy chủ. Kiểm tra link mời, hạn dùng hoặc thử lại sau.",
                "Couldn’t verify the server. Check the invite, expiry or try again later.",
                "Не удалось проверить сервер. Проверьте ссылку или повторите позже.",
              ),
      );
      button.textContent = verifyServer();
    } finally {
      if (current()) {
        button.disabled = false;
        sync();
      }
    }
  };
  refresh(false);
}

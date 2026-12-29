// The browser can sample only in the standalone preview. Connected picks
// are validated against the retail catalog and current availability on the server.
const surpriseTitle = () =>
  tr("Decor ngẫu nhiên", "Random Decor", "Случайный декор");
function surpriseLink(feature = false) {
  // Use the same catalog artwork as the product viewer. Covers are illustrations, not guaranteed picks.
  const samples=feature ? catalogOrder.filter(x=>!x.upcoming && isAvatar(x)).slice(0,3) : [];
  const fan=samples.length===3 ? `<span class="sampleFan" aria-hidden="true">${samples.map(x=>`<span><img src="${esc(x.imageUrl)}" alt="" width="100" height="100" decoding="async" referrerpolicy="no-referrer"></span>`).join("")}</span>`:"";
  return `<a class="surpriseLink" href="#random"><span class="parcel">${giftArt}</span>${fan}<strong>${surpriseTitle()}</strong><span class="surpriseGo">${tr("Thử ngay", "Try it", "Попробовать")} ${icon("arrow")}</span></a>`;
}
function surpriseIndex(n) {
  const threshold = 2 ** 32 - (2 ** 32 % n);
  let value;
  do {
    value = crypto.getRandomValues(new Uint32Array(1))[0];
  } while (value >= threshold);
  return value % n;
}
const freshPick = () => ({ kinds: [], groups: [], bands: [0], quantity: 1 });
const pickState = freshPick();
const mysteries = new Set();
const surpriseHint = () =>
  tr("Mở khi giao quà", "Revealed on delivery", "Узнаете при доставке");
function showSurprise(main) {
  const sample = standalone && !localLab;
  const config = pickState;
  const prior = new Set(
    (labAccount?.orders || [])
      .filter((x) => x.status !== "cancelled")
      .flatMap((x) => x.keys),
  );
  const eligible = products.filter(
    (x) =>
      !x.upcoming &&
      /^\d{16,20}$/.test(x.decorSku) &&
      (!localLab || (availableOffers.has(x.slug) && !prior.has(x.slug))),
  );
  const groupsForPick = new Map(
    eligible.map((x) => [x.collectionSlug, x.collectionName]),
  );
  const title = surpriseTitle();
  const all = tr("Tất cả", "Any type", "Любой тип");
  const bandName = (n) => {
    const label = (v) => money(v).replace(/^≈\s*/, "");
    const from = pickBands[n][0],
      to = pickBands[n][1] + 1;
    const text =
      n === 0
        ? tr("Dưới ", "Under ", "До ") + label(200)
        : n === 4
          ? tr("Từ ", "From ", "От ") + label(600)
          : label(from).replace(cur, "").trim() + " – " + label(to);
    return (cur === "USD" ? "" : "≈ ") + text;
  };
  const label = tr("Ngân sách mỗi món", "Budget per item", "Бюджет на предмет");
  const empty = tr(
    "Chưa đủ mẫu phù hợp. Thử đổi bộ lọc hoặc giảm số lượng.",
    "Not enough matches. Try broader filters or fewer items.",
    "Недостаточно вариантов. Измените фильтры или количество.",
  );
  const again = tr("Chọn lại", "Try again", "Выбрать снова");
  const chip = (name, value, text, on, type = "checkbox") =>
    `<label><input type="${type}" name="${name}" value="${esc(String(value))}" ${on ? "checked" : ""}><span>${text}</span></label>`;
  const budgets = pickBands.map((_, n) =>
    chip(
      "bands",
      n,
      `<b>${bandName(n)}</b><small></small>`,
      config.bands.includes(n),
    ),
  );
  const quantity = [1, 2, 3, 5, 10].map((n) =>
    chip("quantity", n, "×" + n, config.quantity === n, "radio"),
  );
  const types = Object.keys(kindLabels).map((k) =>
    chip("kinds", k, kindLabel(k), config.kinds.includes(k)),
  );
  const groups = [...groupsForPick].sort(
    ([a], [b]) =>
      Number(config.groups.includes(b)) - Number(config.groups.includes(a)),
  );
  const find = tr("Tìm bộ sưu tập", "Search collections", "Найти коллекцию");
  const allGroups = tr("Xem tất cả", "Show all", "Показать все");
  const how = tr("Cách nhận quà", "How it works", "Как это работает");
  main.innerHTML = `<div class="surprisePage">
 <a href="#catalog" class="pickBack">${icon("back")} ${shopText("decor")}</a>
 <div class="pickLayout"><section class="pickHero">
 <span class="pickGift" aria-hidden="true">${giftArt}</span>
 <div><small>PUNI STORE</small><h1>${title}</h1>
 <p>${tr("Chọn ngân sách và phong cách bạn thích. Xem giá trước, mở quà khi nhận.", "Pick your budget and style. See the price now, discover the item on delivery.", "Выберите бюджет и стиль. Цена известна сразу, подарок откроется при доставке.")}</p></div>
 </section>
 <form id="pickForm">
 <fieldset><legend>${label} <small>${tr("Chọn một hoặc nhiều", "Pick one or more", "Один или несколько")}</small></legend><div class="pickBands">
 ${budgets.join("")}${chip("bands", "all", "<b>" + tr("Mọi mức giá", "Any price", "Любая цена") + "</b><small></small>", config.bands.length === 5)}
 </div></fieldset>
 <fieldset><legend>${shopText("category")}</legend><div class="pickChips" id="pickKind">${chip("kinds", "", all, !config.kinds.length)}${types.join("")}</div></fieldset>
 <fieldset><legend>${shopText("amount")} <small>${tr("Không trùng mẫu", "All different", "Все разные")}</small></legend><div class="pickChips" id="pickUnits">${quantity.join("")}</div></fieldset>
 <details id="pickCollections" ${config.groups.length ? "open" : ""}><summary>${t(5)} <small id="pickCount"></small></summary>
 <input type="search" maxlength="90" id="findGroup" aria-label="${find}" placeholder="${find}">
 <div class="pickChips" id="pickGroup">${groups.map(([k, v]) => chip("groups", k, esc(v), config.groups.includes(k))).join("")}</div>
 <div class="pickGroupBar"><button type="button" id="allGroups"></button><button type="button" id="clearGroups">${tr("Bỏ chọn", "Clear", "Сбросить")}</button></div></details>
 <div class="pickInfo" aria-live="polite"></div>
 <button type="submit" class="pickSubmit">${icon("sparkle")}${tr("Chọn quà ngẫu nhiên", "Pick my surprise", "Подобрать подарок")}</button>
 <p class="pickNote">${sample ? tr("Bản xem thử dùng giá niêm yết. Chưa kiểm tra kho hoặc thu tiền.", "Preview at listed prices. No live stock check or charge.", "Предпросмотр по ценам каталога. Без проверки наличия и оплаты.") : localLab ? demoBadge() : tr("Kiểm tra giá và tình trạng trước khi thêm vào giỏ. Chưa thu tiền.", "Check pricing and availability before adding to your cart. No charge.", "Проверка цены и наличия перед добавлением в корзину. Без оплаты.")}</p>
 </form>
 <section class="pickResult" hidden aria-live="polite"></section>
 <section class="pickHow"><h2>${how}</h2><ol><li>${tr("Chọn mức giá cho từng món. Lọc thêm theo loại hoặc bộ sưu tập nếu muốn.", "Set a budget per item. Optionally narrow by type or collection.", "Укажите бюджет на предмет. При желании уточните тип и коллекцию.")}</li>
 <li>${tr("Puni chọn các mẫu khác nhau, bỏ qua món đã có trong giỏ. Bạn xem tổng giá niêm yết trước khi thêm.", "Puni picks different items, excluding your cart. Review the total at store prices before adding.", "Puni выберет разные предметы, которых нет в корзине. Проверьте сумму перед добавлением.")}</li>
 <li>${tr("Tên và ảnh được ẩn trong giỏ. Bản thử chỉ mở quà khi đơn được giao mô phỏng.", "Names and images stay hidden in the cart. Gifts open on simulated delivery in this preview.", "Названия и фото скрыты. В тестовом режиме подарок откроется после имитации доставки.")}</li></ol></section>
 </div></div>`;
  const form = $("#pickForm"),
    result = $(".pickResult"),
    btn = $(".pickSubmit"),
    note = $(".pickInfo"),
    epoch = labEpoch;
  let generation = 0,
    timer,
    expanded = false;
  const fields = (name) =>
    Array.from(form.querySelectorAll(`input[name="${name}"]`));
  const chosen = (name) =>
    fields(name)
      .filter((x) => x.checked)
      .map((x) => x.value);
  const selection = () => ({
    ...config,
    skip: [...cart]
      .map((k) => lineItem(k)?.decorSku)
      .filter((k) => /^\d{16,20}$/.test(k))
      .slice(0, 100),
  });
  const countLabel = (n) =>
    n.toLocaleString(langs[lang]) +
    " " +
    tr("mẫu", n === 1 ? "item" : "items", "шт.");
  const listGroups = () => {
    const query = fold($("#findGroup").value.trim());
    let shown = 0;
    for (const field of fields("groups")) {
      const label = field.parentElement;
      label.hidden =
        !fold(label.textContent).includes(query) ||
        (!expanded && !query && shown >= 12 && !field.checked);
      if (!label.hidden) shown++;
    }
    $("#allGroups").hidden = !!query || groups.length <= 12;
    $("#allGroups").textContent = expanded
      ? tr("Thu gọn", "Show less", "Свернуть")
      : allGroups + " (" + groups.length + ")";
    $("#pickGroup").classList.toggle("noMatches", !shown);
    $("#pickGroup").dataset.empty = t(18);
  };
  $("#allGroups").onclick = () => {
    expanded = !expanded;
    listGroups();
  };
  $("#findGroup").oninput = listGroups;
  $("#findGroup").onkeydown = (e) => {
    if (e.key === "Enter") e.preventDefault();
  };
  $("#clearGroups").onclick = () => {
    for (const f of fields("groups")) f.checked = false;
    $("#findGroup").value = "";
    listGroups();
    refresh();
  };
  const refresh = () => {
    generation++;
    clearTimeout(timer);
    result.hidden = true;
    result.replaceChildren();
    btn.innerHTML =
      icon("sparkle") +
      tr("Chọn quà ngẫu nhiên", "Pick my surprise", "Подобрать подарок");
    const bands = chosen("bands")
      .filter((x) => x !== "all")
      .map(Number);
    const kinds = chosen("kinds").filter(Boolean);
    fields("bands").at(-1).checked = bands.length === 5;
    fields("kinds")[0].checked = !kinds.length;
    Object.assign(config, {
      bands,
      kinds,
      groups: chosen("groups"),
      quantity: Number(chosen("quantity")[0]),
    });
    $("#pickCount").textContent = config.groups.length
      ? String(config.groups.length)
      : tr("Tùy chọn", "Optional", "Необязательно");
    $("#clearGroups").hidden = !config.groups.length;
    const choice = selection(),
      n = choice.quantity;
    btn.disabled = true;
    const matches = pickPool(
      eligible,
      { ...choice, bands: [0, 1, 2, 3, 4] },
      price,
    );
    const counts = pickBands.map(
      ([a, b]) => matches.filter((x) => price(x) >= a && price(x) <= b).length,
    );
    form.querySelectorAll(".pickBands small").forEach((el, i) => {
      el.textContent = countLabel(counts[i] ?? matches.length);
    });
    if (!bands.length) {
      note.textContent = tr(
        "Chọn ít nhất một mức giá.",
        "Select a budget.",
        "Выберите бюджет.",
      );
      return;
    }
    if (cart.size + n > 100) {
      note.textContent = tr(
        "Giỏ hàng đã đầy.",
        "Cart limit reached.",
        "Корзина заполнена.",
      );
      return;
    }
    const pool = pickPool(eligible, choice, price);
    if (pool.length < n) {
      note.textContent = empty;
      return;
    }
    const amounts = pool.map(price).sort((a, b) => a - b);
    const upper = amounts.slice(-n).reduce((s, c) => s + c, 0);
    note.innerHTML = `<span>${countLabel(pool.length)}</span><b>${shopText("limit")} ${money(upper)}</b>`;
    btn.disabled = false;
  };
  form.onchange = (e) => {
    const input = e.target;
    if (input.name === "bands" && input.value === "all")
      for (const field of fields("bands")) field.checked = input.checked;
    if (input.name === "kinds" && !input.value)
      for (const field of fields("kinds")) field.checked = false;
    if (input.name) refresh();
  };
  listGroups();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (btn.disabled) return;
    const choice = selection(),
      current = ++generation,
      active = () =>
        form.isConnected && generation === current && labEpoch === epoch;
    clearTimeout(timer);
    result.hidden = true;
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    note.textContent = tr(
      "Đang chọn quà…",
      "Choosing items…",
      "Выбираем подарки…",
    );
    try {
      const pool = pickPool(eligible, choice, price);
      let response;
      if (sample) {
        const items = pickSome(pool.slice(), choice.quantity, surpriseIndex);
        response = {
          items: items.map((x) => ({ sku: x.decorSku, cents: price(x) })),
          until: Date.now() + 30000,
        };
      } else if (localLab) response = await lab("pickDecor", choice);
      else if (discordFeed?.server) {
        const r = await fetch("/api/decor/pick", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Puni-Review": "1" },
          body: JSON.stringify(choice),
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(24000),
        });
        if (!r.ok) throw Error();
        response = await r.json();
      } else throw Error();
      if (!active()) return;
      const { items, until } = response;
      if (
        !Array.isArray(items) ||
        items.length !== choice.quantity ||
        new Set(items.map((x) => x.sku)).size !== items.length ||
        !Number.isSafeInteger(until) ||
        until <= Date.now() ||
        until > Date.now() + 31000
      )
        throw Error();
      const lines = items.map((y) =>
        pool.find((x) => x.decorSku === y.sku && price(x) === y.cents),
      );
      if (lines.some((x) => !x || cart.has(x.slug))) throw Error();
      const total = lines.reduce((s, x) => s + price(x), 0);
      note.textContent = tr(
        "Đã chọn xong. Kiểm tra tổng tiền bên dưới.",
        "Ready. Review the total below.",
        "Готово. Проверьте сумму ниже.",
      );
      result.innerHTML = `<div class="pickTotal"><strong>${t(16)} · ${lines.length}</strong><b>${money(total)}</b></div>
      ${cur === "USD" ? "" : `<small>${t(17)} · ${money(total, "USD")}</small>`}
      <p>${tr("Giỏ hàng sẽ ẩn tên và ảnh. Bạn có thể bỏ món trước khi thanh toán.", "Gift details stay hidden in the cart. Remove any before checkout.", "Названия и фото скрыты. Их можно убрать до оплаты.")}</p>
      <button class="pickSubmit" id="pickAccept">${icon("gift")}${tr("Thêm quà vào giỏ", "Add surprises to cart", "Добавить подарки в корзину")}</button>${giftButton("giveRandom")}`;
      result.hidden = false;
      const reject = () => {
        if (!active()) return;
        refresh();
        note.textContent = tr(
          "Giá đã hết hạn. Chọn lại để kiểm tra.",
          "Quote expired. Pick again.",
          "Цена устарела. Выберите снова.",
        );
      };
      timer = setTimeout(reject, until - Date.now());
      const acceptPick = (giving) => {
        if (
          !active() ||
          Date.now() >= until ||
          cart.size + lines.length > 100 ||
          lines.some(
            (x, i) =>
              !canAdd(x.slug) ||
              cart.has(x.slug) ||
              price(x) !== items[i].cents,
          )
        )
          return reject();
        generation++;
        clearTimeout(timer);
        for (const x of lines) {
          cart.add(x.slug);
          unchecked.delete(x.slug);
          mysteries.add(x.slug);
          if (discordFeed?.server)
            decorChecks.set(x.slug, { state: "available", until });
        }
        cartEdit = null;
        if (giving) chooseGift(lines.map((x) => x.slug));
        else openBag();
      };
      $("#pickAccept").onclick = () => acceptPick(false);
      $("#giveRandom").onclick = () => acceptPick(true);
      btn.textContent = again;
      $("#pickAccept").focus({ preventScroll: true });
      result.scrollIntoView({ block: "nearest" });
    } catch {
      if (active())
        note.textContent = tr(
          "Chưa tìm đủ quà còn hàng đúng giá. Thử đổi lựa chọn hoặc kiểm tra lại sau.",
          "Could not verify enough items at these prices. Adjust your selection or try again later.",
          "Не удалось подтвердить наличие по указанным ценам. Измените выбор или попробуйте позже.",
        );
    } finally {
      if (form.isConnected) {
        btn.removeAttribute("aria-busy");
        if (active()) btn.disabled = false;
      }
    }
  };
  refresh();
}

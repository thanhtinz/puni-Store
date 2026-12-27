// Price changes are never accepted implicitly. Only reference Puni's retail price.
const decorPending = new Map();
const decorItems = (items) => items.filter((x) => !x.service);
function decorTag(x) {
  const id = x.slug;
  if (!discordFeed?.server)
    return `<span class="availability">${apiStatus(id, t(12))}</span>`;
  return `<span class="availability" data-check-id="${id}" data-state="${decorState(id)}">${decorLabel(id)}</span><button class="acceptRetail" data-accept-id="${id}" type="button" hidden></button>`;
}
function decorPanel(items) {
  if (!discordFeed?.server || !decorItems(items).length) return "";
  return `<section class="decorBatch"><div><strong>Decor</strong><span role="status" aria-live="polite"></span></div>
 <button type="button" class="checkBasket">${tr("Kiểm tra hàng", "Check availability", "Проверить наличие")}</button>
 <button type="button" class="omitDecor" hidden>${tr("Bỏ chọn mẫu chưa có hàng", "Deselect unavailable items", "Снять выбор недоступных")}</button></section>`;
}
function paintDecor() {
  for (const label of document.querySelectorAll("[data-check-id]")) {
    if (!(label instanceof HTMLElement)) continue;
    const id = label.dataset.checkId,
      x = bySlug.get(id),
      state = decorState(id),
      pending = decorPending.has(id);
    if (!x) continue;
    label.dataset.state = pending ? "pending" : state;
    label.textContent = pending
      ? tr("Đang kiểm tra…", "Checking…", "Проверяем…")
      : decorLabel(id);
    const accept = label.nextElementSibling;
    if (
      !(accept instanceof HTMLButtonElement) ||
      accept.dataset.acceptId !== id
    )
      continue;
    const row = decorChecks.get(id);
    accept.hidden = pending || state !== "changed" || !row?.priceUsdCents;
    if (!accept.hidden) {
      const value = money(row.priceUsdCents);
      accept.textContent = tr(
        "Dùng giá " + value,
        "Use " + value,
        "Принять " + value,
      );
      accept.setAttribute(
        "aria-label",
        (mysteries.has(id) ? surpriseTitle() : x.name) +
          " · " +
          accept.textContent,
      );
      accept.onclick = () => {
        if (
          decorChecks.get(id) !== row ||
          row.until <= Date.now() ||
          decorPending.has(id) ||
          row.previous !== price(x)
        ) {
          paintDecor();
          return;
        }
        acceptedDecorPrices.set(id, row.priceUsdCents);
        decorChecks.delete(id);
        activeCoupon = "";
        couponResult = null;
        checkoutKey = "";
        render();
        void checkDecorItem(x);
      };
    }
  }
  const panel = $(".decorBatch");
  if (!panel) return;
  const selected = decorItems(selectedLines());
  const ready = selected.filter(
    (x) => decorState(x.slug) === "available",
  ).length;
  const pending = selected.some((x) => decorPending.has(x.slug));
  const paused = selected.filter((x) => decorState(x.slug) === "paused").length;
  const unknown = selected.some((x) => decorState(x.slug) === "unknown");
  const attention = selected.filter((x) =>
    ["changed", "failed"].includes(decorState(x.slug)),
  ).length;
  const count = ready + "/" + selected.length;
  panel.querySelector("[role=status]").textContent =
    pending || panel.dataset.busy
      ? tr("Đang kiểm tra…", "Checking…", "Проверяем…")
      : attention
        ? tr(
            attention + " mẫu cần xem lại",
            attention + " to review",
            "Нужна проверка · " + attention,
          )
        : unknown
          ? tr(
              selected.length + " mẫu đã chọn",
              selected.length + " selected",
              "Выбрано: " + selected.length,
            )
          : tr(
              count + " mẫu có hàng",
              count + " available",
              "В наличии " + count,
            );
  const button = panel.querySelector(".checkBasket");
  button.disabled = !!panel.dataset.busy || pending;
  button.textContent = unknown
    ? tr("Kiểm tra hàng", "Check availability", "Проверить наличие")
    : tr("Kiểm tra lại", "Check again", "Проверить снова");
  panel.querySelector(".omitDecor").hidden =
    button.disabled || !paused || location.hash === "#checkout";
}
function checkDecorItem(x) {
  const id = x.slug;
  if (decorPending.has(id)) return decorPending.get(id);
  const previous = price(x),
    epoch = labEpoch;
  const task = Promise.resolve()
    .then(async () => {
      let row;
      try {
        const r = await fetch(
          "/api/decor/products/" +
            x.decorSku +
            "/availability?priceUsdCents=" +
            previous,
          {
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(24000),
          },
        );
        if (!r.ok) throw Error();
        const data = await r.json();
        if (
          data.sku !== x.decorSku ||
          !Number.isSafeInteger(data.until) ||
          data.until <= Date.now() ||
          data.until > Date.now() + 30000 ||
          !["available", "paused", "changed"].includes(data.state)
        )
          throw Error();
        if (
          data.state === "changed" &&
          (!Number.isSafeInteger(data.priceUsdCents) ||
            data.priceUsdCents < 1 ||
            data.priceUsdCents > 100000000 ||
            data.priceUsdCents === previous)
        )
          throw Error();
        row = {
          state: data.state,
          until: data.until,
          previous,
          priceUsdCents: data.state === "changed" ? data.priceUsdCents : null,
        };
      } catch {
        row = { state: "failed", until: Date.now() + 15000, previous };
      }
      if (epoch !== labEpoch || previous !== price(x)) return;
      decorChecks.set(id, row);
      setTimeout(
        () => {
          if (decorChecks.get(id) === row) paintDecor();
        },
        Math.max(0, row.until - Date.now()) + 50,
      );
    })
    .finally(() => {
      decorPending.delete(id);
      paintDecor();
    });
  decorPending.set(id, task);
  paintDecor();
  return task;
}
function bindDecorCheck(x) {
  const button = $("#checkDecor");
  if (!button) return;
  $(".priceLine .availability").setAttribute("aria-live", "polite");
  paintDecor();
  button.onclick = async () => {
    button.disabled = true;
    await checkDecorItem(x);
    if (!button.isConnected) return;
    button.disabled = false;
    button.textContent = tr("Kiểm tra lại", "Check again", "Проверить снова");
  };
}
function bindDecorBatch(items, review) {
  const panel = $(".decorBatch");
  if (!panel) return;
  const selected = decorItems(items);
  const run = async (auto) => {
    if (panel.dataset.busy) return;
    const queue = selected.filter(
      (x) => !auto || ["unknown", "failed"].includes(decorState(x.slug)),
    );
    if (!queue.length) return;
    panel.dataset.busy = "1";
    paintDecor();
    async function worker() {
      while (panel.isConnected && queue.length) {
        const x = queue.shift();
        if (cart.has(x.slug) && !unchecked.has(x.slug)) await checkDecorItem(x);
      }
    }
    try {
      await Promise.all([worker(), worker()]);
    } finally {
      delete panel.dataset.busy;
      paintDecor();
    }
  };
  panel.querySelector(".checkBasket").onclick = () => run(false);
  panel.querySelector(".omitDecor").onclick = () => {
    for (const x of selected)
      if (decorState(x.slug) === "paused") unchecked.add(x.slug);
    render();
    persist();
    $("#bagAll")?.focus({ preventScroll: true });
  };
  paintDecor();
  if (review) void run(true);
}

// A limit always uses the same USD cents as the listing and sort order.
// "Contact us" has no amount and never participates in a numeric budget.
function blankStoreFilter() {
  return { scope: "", kind: "", pricing: "", cap: 0 };
}
function storeCents(x, terms) {
  if (!serviceBySlug.has(x.slug)) return price(x);
  const pack = matchedPackage(x, terms);
  return pack ? pack.minTotalCents : x.from;
}
function filterStore(items, terms, filters) {
  return items.filter((x) => {
    const service = serviceBySlug.has(x.slug);
    if (filters.scope && (service ? "service" : "decor") !== filters.scope)
      return false;
    if (filters.kind && (service ? x.section : x.decorType) !== filters.kind)
      return false;
    if (!filters.pricing) return true;
    const cents = storeCents(x, terms);
    if (filters.pricing === "contact") return service && cents === null;
    return cents !== null && (!filters.cap || cents <= filters.cap);
  });
}
function storeFilterChips(f) {
  const chips = [];
  if (f.scope)
    chips.push([
      "scope",
      !f.kind
        ? shopText(f.scope)
        : f.scope === "service"
          ? shopText(f.kind)
          : kindLabel(f.kind),
    ]);
  if (f.pricing)
    chips.push([
      "price",
      f.cap ? shopText("limit") + " " + money(f.cap) : shopText(f.pricing),
    ]);
  return chips;
}
function applyStoreFilter(route, next) {
  storeFilter = next;
  visibleResults = size;
  storeResults(route);
  $("#shopFilter").focus({ preventScroll: true });
}
function openShopFilters(items, terms, route) {
  const dlg = $("#filterSheet"),
    draft = { ...storeFilter };
  const groups = ["", "service", "decor"],
    costs = ["", "priced", "contact"];
  const ranges = [
    ...new Set(
      items.map((x) => storeCents(x, terms)).filter((n) => n !== null),
    ),
  ].sort((a, b) => a - b);
  if (draft.cap && !ranges.includes(draft.cap)) {
    ranges.push(draft.cap);
    ranges.sort((a, b) => a - b);
  }
  const choices = (name, keys, current, title) =>
    `<fieldset><legend>${title}</legend><div class="shopChoices">${keys.map((key) => `<label><input type="radio" name="${name}" value="${key}" ${key === current ? "checked" : ""}><span>${key ? shopText(key) : t(7)}</span></label>`).join("")}</div></fieldset>`;
  dlg.classList.add("shopSheet");
  dlg.innerHTML = `<div class="sheetGrip" aria-hidden="true"></div>
  <div class="groupTop"><h2 id="filterTitle">${browse("filter")}</h2><button class="closeFilters" aria-label="${copy("close")}">${icon("close")}</button></div>
  <div class="sheetFields">
    ${choices("pickScope", groups, draft.scope, shopText("categories"))}
    <label id="kindField">${shopText("category")}<select id="shopKind"></select></label>
    ${choices("pickCost", costs, draft.pricing, browse("price"))}
    <label id="priceField">${browse("max")}<select id="shopCap">${options([t(7), ...ranges.map((c) => money(c))], ranges.indexOf(draft.cap) + 1)}</select></label>
    <div id="shopBudget"><div id="pricePlot" aria-hidden="true"></div><input id="priceSlide" type="range" min="0" step="1" aria-label="${browse("max")}"><div class="plotLabels"><span id="plotMin"></span><span id="plotMax"></span></div></div>
  </div>
  <div class="sheetActions"><button id="resetFilters">${browse("clear")}</button><button id="applyFilters">${browse("apply")} <span aria-live="polite"></span></button></div>`;
  const kinds = () =>
    draft.scope === "service"
      ? storeSections.filter((k) => k !== "decor")
      : Object.keys(kindLabels);
  const update = () => {
    const optionsForScope = kinds();
    $("#kindField").hidden = !draft.scope;
    $("#shopKind").innerHTML = options(
      [
        t(7),
        ...optionsForScope.map((k) =>
          draft.scope === "service" ? shopText(k) : kindLabel(k),
        ),
      ],
      optionsForScope.indexOf(draft.kind) + 1,
    );
    $("#priceField").hidden = draft.pricing !== "priced" || !ranges.length;
    if(!$("#priceField").hidden) discovery.budgets(items,terms,draft,ranges,update);
    $("#applyFilters span").textContent = filterStore(
      items,
      terms,
      draft,
    ).length.toLocaleString(langs[lang]);
  };
  for (const radio of dlg.querySelectorAll("input[type=radio]")) {
    radio.onchange = () => {
      if (radio.name === "pickScope") {
        draft.scope = radio.value;
        draft.kind = "";
      } else {
        draft.pricing = radio.value;
        draft.cap = 0;
        $("#shopCap").selectedIndex = 0;
      }
      update();
    };
  }
  $("#shopKind").onchange = () => {
    draft.kind = kinds()[$("#shopKind").selectedIndex - 1] || "";
    update();
  };
  $("#shopCap").onchange = () => {
    draft.cap = ranges[$("#shopCap").selectedIndex - 1] || 0;
    update();
  };
  $("#resetFilters").onclick = () => {
    Object.assign(draft, blankStoreFilter());
    for (const radio of dlg.querySelectorAll('input[value=""]'))
      radio.checked = true;
    $("#shopCap").selectedIndex = 0;
    update();
  };
  $("#applyFilters").onclick = () => {
    dlg.close();
    applyStoreFilter(route, { ...draft });
  };
  update();
  presentSheet(dlg);
}

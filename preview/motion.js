/* Puni interaction layer, based on Lucian UX/UI Prompt (MIT, see LICENSE-Lucian.txt).
   No storage or API calls. Routing, price, inventory and cart stay with the shop. */
const storeMotion = (() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const fine = matchMedia("(pointer:fine) and (hover:hover)");
  const feedback = document.getElementById("storeFeedback");
  const top = document.getElementById("toCatalogTop");
  let noticeTimer, topFrame, onHome = false, longListing = false;
  const play = (node, keyframes, options) => {
    if (!node || reduce.matches || !node.animate) return;
    const a = node.animate(keyframes, options);
    const stop = () => a.cancel();
    reduce.addEventListener("change", stop, { once:true });
    const clear = () => reduce.removeEventListener("change", stop);
    a.oncancel = a.onfinish = clear;
  };
  function pulse(node, name) {
    if (!node || reduce.matches) return;
    node.classList.remove(name);
    void node.offsetWidth;
    node.classList.add(name);
    setTimeout(() => node.classList.remove(name), 740);
  }
  // #022, #435. A single polite status never obstructs the next tap.
  function bookmark(node, added) {
    if (added) pulse(node, "heartBurst");
    feedback.textContent = added
      ? tr("Đã lưu vào yêu thích", "Saved to favorites", "Добавлено в избранное")
      : tr("Đã bỏ khỏi yêu thích", "Removed from favorites", "Удалено из избранного");
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { feedback.textContent = ""; }, 1700);
  }
  // #061. Only the artwork moves, so the close button stays accessible.
  function zoom(dialog) {
    if (reduce.matches) return;
    const from = document.querySelector(".frameStage .fit,.frameStage .sourceArt");
    const to = dialog.querySelector(".fit,.sourceArt");
    if (!from || !to) return;
    const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const x = a.left - b.left + (a.width-b.width)/2;
    const y = a.top - b.top + (a.height-b.height)/2;
    play(to,[{transform:`translate(${x}px,${y}px) scale(${a.width/b.width})`},
      {transform:"none"}],{duration:390,easing:"cubic-bezier(.22,1,.36,1)"});
  }
  // #292. Reposition only visible products kept by a filter or sort. No cloned cards.
  function beforeGrid(root) {
    if (!root || reduce.matches || !root.querySelector("article")) return () => {};
    const visible = () => {
      const items = new Map();
      for (const link of root.querySelectorAll("article > a[href]")) {
        const node = link.parentElement, r = node.getBoundingClientRect();
        if (r.top > innerHeight + 70) break;
        if (r.bottom > -70) items.set(link.hash,{node,r});
      }
      return items;
    };
    const previous = visible();
    return () => {
      for (const [key, {node,r}] of visible()) {
        const before = previous.get(key)?.r;
        if (!before) continue;
        const dx = before.left-r.left, dy = before.top-r.top;
        if (Math.abs(dx)+Math.abs(dy) < 2) continue;
        play(node,[{translate:`${dx}px ${dy}px`},{translate:"0 0"}],
          {duration:310,easing:"cubic-bezier(.25,.85,.35,1)"});
      }
    };
  }
  // #039. The selected option moves into place without changing the native focus target.
  function select(group) {
    const item = () => group?.querySelector('[aria-pressed=true]');
    const old = reduce.matches ? null : item()?.getBoundingClientRect();
    return () => {
      if (!old?.width) return;
      const next = item(), r = next?.getBoundingClientRect();
      if (!r?.width || Math.abs(old.left-r.left)<1 || Math.abs(old.top-r.top)>6) return;
      const band = document.createElement("span");
      band.setAttribute("aria-hidden","true");
      band.style.cssText = "position:fixed;pointer-events:none;z-index:4;border-radius:14px;background:var(--accent);opacity:.13";
      Object.assign(band.style,{left:r.left+"px",top:r.top+"px",width:r.width+"px",height:r.height+"px"});
      group.append(band);
      play(band,[{transform:`translateX(${old.left-r.left}px) scaleX(${old.width/r.width})`},
        {transform:"none",opacity:0}],{duration:300,easing:"cubic-bezier(.22,1,.36,1)",fill:"forwards"});
      setTimeout(() => band.remove(),320);
    };
  }
  function scrollState() {
    if (topFrame || !longListing) return;
    topFrame = requestAnimationFrame(() => {
      topFrame = 0;
      const max = document.documentElement.scrollHeight-innerHeight;
      top.hidden = !longListing || scrollY < innerHeight * 1.6 || max<=0;
      if (!top.hidden) top.style.setProperty("--read", Math.min(100,100*scrollY/max).toFixed(1));
    });
  }
  window.addEventListener("scroll",scrollState,{passive:true});
  window.addEventListener("resize",scrollState);
  top.onclick = () => {
    pulse(top, "isFlying");
    document.getElementById("mainContent").focus({preventScroll:true});
    scrollTo({top:0,behavior:reduce.matches?"instant":"smooth"});
  };
  function page(id) {
    feedback.textContent = "";
    const hero = document.querySelector(".storeHero");
    if (hero && !onHome && !reduce.matches) hero.classList.add("heroArrived");
    onHome = !!hero;
    if (hero && !reduce.matches && fine.matches) {
      hero.onpointermove = e => {
        if (reduce.matches || e.pointerType !== "mouse") return;
        const box = hero.getBoundingClientRect();
        hero.style.setProperty("--drift", ((e.clientX-box.left)/box.width*12-6).toFixed(1)+"px");
      };
      hero.onpointerleave = () => hero.style.removeProperty("--drift");
    }
    top.setAttribute("aria-label",tr("Lên đầu trang","Back to top","В начало страницы"));
    longListing = ["","products","catalog","decor","new-decor","saved","recent"].includes(id) || storeSections.includes(id);
    top.hidden = true;
    scrollState();
  }
  return {page, pulse, bookmark, zoom, beforeGrid, select};
})();

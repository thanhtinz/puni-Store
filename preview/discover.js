/* Puni Store • Lucian UX/UI Prompt adaptations. MIT © 2026 Seokwoooo, see LICENSE-Lucian.txt.
   Functions use only the active store's public products and display currency. */
const discovery = (() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  const names = new Map();
  for (const x of [...services,...catalogOrder]) if (!names.has(x.name)) names.set(x.name,x);
  const canMove = () => !reduce.matches && typeof Element.prototype.animate === "function";
  const spring = "cubic-bezier(.23,1,.32,1)";
  const row = (x,pack=null) => {
    if (!x) return "";
    const service = serviceBySlug.has(x.slug);
    const thumb = service ? shopSymbol(x.section,x.slug) : !isAvatar(x)
      ? `<span class="originalArt" data-art="${x.decorType}">${productArt(x)}</span>`
      : `<img src="${esc(x.imageUrl)}" referrerpolicy="no-referrer" alt="" decoding="async">`;
    return `<span class="discoverImage" aria-hidden="true">${thumb}</span><span class="discoverTitle">${esc(x.name)}</span><b class="discoverCost">${pack?.minTotalCents!=null ? money(pack.minTotalCents) : service ? servicePrice(x) : decorPrice(x)}</b>`;
  };
  // #249. Only public names are paired with the real item, never prices from a different variant.
  function suggestion(name) { return row(names.get(name)) || icon("search")+esc(name); }

  // #046 / #471. Native modal handles background inertness, keyboard and focus restoration.
  const palette = document.getElementById("findPuni");
  function find() {
    if (document.querySelector("dialog[open]")) return;
    const title=tr("Tìm nhanh","Quick search","Быстрый поиск");
    const hint=tr("Tên sản phẩm hoặc bộ sưu tập","Product or collection name","Название товара или коллекции");
    palette.innerHTML=`<form method="dialog"><label for="findQuery">${icon("search")}<span class="findLabel">${title}</span></label>
      <input type="search" autocomplete="off" placeholder="${hint}" id="findQuery" autofocus role="combobox" aria-autocomplete="list" aria-controls="findList" aria-expanded="true">
      <button type="button" aria-label="${copy("close")}" id="findClose">${icon("close")}</button></form>
      <p id="findCount" role="status"></p><div role="listbox" aria-label="${title}" id="findList"></div>`;
    palette.setAttribute("aria-label",title);
    const query=$("#findQuery"), list=$("#findList");
    let items=[], cursor=0;
    const navigate=()=>{
      const selected=items[cursor];
      if(!selected)return;
      palette.close();
      if(location.hash===selected.href) $("main").focus();
      else location.hash=selected.href;
    };
    const highlight=()=>{
      for(const item of list.children) item.setAttribute("aria-selected",String(Number(item.dataset.find)===cursor));
      if(items.length) query.setAttribute("aria-activedescendant","findRow"+cursor);
      else query.removeAttribute("aria-activedescendant");
    };
    const draw=()=>{
      const q=query.value.trim(),terms=decorWords(q);
      const major=[
        ["tiles",shopText("products"),"#products"],
        ["layers",shopText("decor"),"#catalog"],
        ["gift",surpriseTitle(),"#random"],
        ["heart",t(11),"#saved"],
        ["person",accountTitle(),"#account"]
      ];
      items=[];
      if(!q) items=major.map(([symbol,label,href])=>({href,html:icon(symbol)+esc(label)}));
      else {
        for(const x of [...services,...catalogOrder]) {
          if(!matchesDecor(terms,x,searchIndex.get(x.slug)||fold(x.name))) continue;
          const pack = serviceBySlug.has(x.slug) ? matchedPackage(x,terms) : null;
          items.push({href:"#"+x.slug+(pack?"?variant="+pack.id:""),html:row(x,pack)});
          if(items.length===8)break;
        }
      }
      const count=$("#findCount");
      count.textContent= !q ? tr("Đi tới","Go to","Перейти") : items.length ? tr("Kết quả phù hợp","Matches","Результаты поиска") : browse("none");
      query.setAttribute("aria-expanded",String(!!items.length));
      list.innerHTML=items.map(({html},i)=>`<button tabindex="-1" role="option" type="button" id="findRow${i}" data-find="${i}">${html}</button>`).join("");
      cursor=0;highlight();list.scrollTop=0;
    };
    list.onpointerdown=e=>e.preventDefault();
    list.onclick=e=>{const btn=e.target.closest("[data-find]");if(btn){cursor=Number(btn.dataset.find);navigate();}};
    query.oninput=draw;
    query.onkeydown=e=>{
      if(e.isComposing)return;
      if(e.key==="Escape"){e.preventDefault();palette.close();return;}
      if(!items.length)return;
      if(e.key==="Enter"){e.preventDefault();navigate();return;}
      if(!["ArrowUp","ArrowDown"].includes(e.key))return;
      e.preventDefault();
      cursor=(cursor+(e.key==="ArrowDown"?1:-1)+items.length)%items.length;
      highlight();list.children[cursor]?.scrollIntoView({block:"nearest"});
    };
    $("#findClose").onclick=()=>palette.close();
    palette.querySelector("form").onsubmit=e=>e.preventDefault();
    palette.onclick=e=>{if(e.target===palette)palette.close()};
    palette.onclose=()=>palette.replaceChildren();
    draw();palette.showModal();query.focus();
  }
  document.addEventListener("keydown",e=>{
    if(e.key?.toLowerCase()!=="k"||(!e.ctrlKey&&!e.metaKey)||e.altKey||e.shiftKey||e.isComposing||e.repeat||e.defaultPrevented)return;
    if (document.querySelector("dialog[open]")) return;
    e.preventDefault();find();
  });

  // #024. One bar for each real price (bucketed for a large catalog).
  function budgets(items,terms,draft,ranges,update){
    const box=$("#pricePlot");
    if(!box) return;
    const range=$("#priceSlide");
    range.max=String(ranges.length);
    range.min="1";
    range.value=String(draft.cap ? ranges.indexOf(draft.cap)+1 : ranges.length);
    const group=filterStore(items,terms,{...draft,pricing:"priced",cap:0});
    const interval=Math.max(1,Math.ceil(ranges.length/26));
    const bars=Array(Math.ceil(ranges.length/interval)).fill(0);
    const indices=new Map(ranges.map((price,i)=>[price,i]));
    for(const product of group){
      const n=indices.get(storeCents(product,terms));
      if(n!==undefined)bars[Math.floor(n/interval)]++;
    }
    const max=Math.max(1,...bars);
    $("#plotMin").textContent=money(ranges[0]);
    $("#plotMax").textContent=money(ranges.at(-1));
    box.innerHTML=bars.map((n,i)=>`<i style="--portion:${Math.sqrt(n/max)}" class="${!draft.cap||ranges[i*interval]<=draft.cap?"included":""}"></i>`).join("");
    range.setAttribute("aria-valuetext", draft.cap?money(draft.cap):t(7));
    range.oninput=()=>{
      $("#shopCap").selectedIndex=Number(range.value);
      draft.cap=ranges[Number(range.value)-1]||0;
      update();
    };
  }

  // #219. Scope the circular wipe to an explicit theme change.
  function theme(change){
    if (!document.startViewTransition || reduce.matches || document.hidden) return change();
    const r=$("#themeBtn").getBoundingClientRect(),root=document.documentElement;
    const x=r.x+r.width/2,y=r.y+r.height/2;
    root.style.setProperty("--reveal-at",`${x}px ${y}px`);
    root.classList.add("puniSwitching");
    const transition=document.startViewTransition(change);
    transition.ready.catch(()=>{});
    transition.finished.finally(()=>{root.classList.remove("puniSwitching");root.style.removeProperty("--reveal-at")});
  }

  // #050 and #228. One delegated pointer listener, no polling or hidden copies.
  let lit=null;
  function clearLight(){
    if(!lit)return;
    lit.classList.remove("mouseOver");
    for(const prop of ["--rx","--ry","--lx","--ly"])lit.style.removeProperty(prop);
    lit=null;
  }
  document.addEventListener("pointermove",e=>{
    const el=e.target.closest?.(".storeCard,.grid article");
    if(!canMove()||!fine.matches||e.pointerType!=="mouse"||!el||el.closest(".asList")||e.target.closest("button"))return clearLight();
    if(lit!==el){clearLight();lit=el;lit.classList.add("mouseOver")}
    const r=el.getBoundingClientRect();
    const x=(e.clientX-r.left)/r.width, y=(e.clientY-r.top)/r.height;
    el.style.setProperty("--lx",x*100+"%");el.style.setProperty("--ly",y*100+"%");
    el.style.setProperty("--rx",(0.5-y)*5+"deg");el.style.setProperty("--ry",(x-.5)*6+"deg");
  },{passive:true});
  document.addEventListener("pointerleave",clearLight);
  window.addEventListener("scroll",clearLight,{passive:true});
  reduce.addEventListener("change",clearLight);

  // #051 and #442. Capture a public thumbnail before a rerender. No DOM clone of private content.
  let source=null;
  document.addEventListener("click",e=>{
    source=null;
    const button=e.target.closest?.("[data-quick],#add,#putService,#stickBuy button,#quickView .peekActions button,#addSelection");
    if(!canMove()||!button||button.disabled)return;
    const rect=button.getBoundingClientRect();
    const thumb=button.closest("article,dialog")?.querySelector("img.frameImg,img.overlay,img.serviceBrand,img.sourceArt")
      ||document.querySelector(".frameStage img.overlay,.frameStage img.sourceArt,.servicePage .serviceBrand");
    if(rect.width && rect.height)source={x:rect.left+rect.width/2,y:rect.top+rect.height/2,thumb,at:performance.now()};
  },true);
  function fly(){
    const src=source;source=null;
    const target=document.querySelector("header .headerCart");
    if(!src||!target||!canMove()||performance.now()-src.at>800)return;
    const dest=target.getBoundingClientRect();
    if(src.y<0||src.y>innerHeight)return;
    const x=dest.left+dest.width/2-src.x,y=Math.max(dest.top+dest.height/2,12)-src.y;
    const token=document.createElement("canvas");
    token.className="cartFlight";token.setAttribute("aria-hidden","true");
    token.width=token.height=88;
    Object.assign(token.style,{left:src.x-22+"px",top:src.y-22+"px"});
    const c=token.getContext("2d");
    if(c&&src.thumb?.complete&&src.thumb.naturalWidth){
      const s=80/Math.max(src.thumb.naturalWidth,src.thumb.naturalHeight);
      const w=src.thumb.naturalWidth*s,h=src.thumb.naturalHeight*s;
      c.drawImage(src.thumb,(88-w)/2,(88-h)/2,w,h);
    }else if(c){c.fillStyle="#6135ce";c.font="bold 54px sans-serif";c.fillText("+",28,62)}
    document.body.append(token);
    const a=token.animate([{transform:"scale(.6)"},{offset:.38,transform:`translate(${x*.33-14}px,${y*.46-43}px) rotate(-18deg)`},{transform:`translate(${x}px,${y}px) scale(.36)`,opacity:.1}],{duration:475,easing:"cubic-bezier(.25,.65,.5,1)"});
    a.oncancel=a.onfinish=()=>token.remove();
  }
  // #308. Resize only images between the same two presentations, never the text.
  function layout(grid){
    if(!canMove())return ()=>{};
    const items=Array.from(grid.querySelectorAll("article > a > :first-child")).slice(0,32).map(el=>[el,el.getBoundingClientRect()]);
    return ()=>{
      for(const [el,a] of items){
        const r=el.getBoundingClientRect();
        if(!a.width||!r.width||r.bottom<0||r.top>innerHeight)continue;
        el.animate([{transform:`translate(${a.left-r.left}px,${a.top-r.top}px) scale(${a.width/r.width},${a.height/r.height})`,transformOrigin:"top left"},{transform:"none",transformOrigin:"top left"}],{duration:340,easing:spring});
        el.nextElementSibling?.animate([{opacity:.35,translate:"-8px 0"},{opacity:1,translate:"0 0"}],{duration:270,easing:spring});
      }
    };
  }
  // #328. Expand from the thumbnail to the quick-view dialog.
  function expand(link,box){
    if(!canMove()||!link.isConnected)return;
    const a=link.getBoundingClientRect(),r=box.getBoundingClientRect();
    if(!a.width||!r.width)return;
    box.animate([{translate:`${a.left+a.width/2-r.left-r.width/2}px ${a.top+a.height/2-r.top-r.height/2}px`,scale:String(Math.min(.8,a.width/r.width)),opacity:.2},{translate:"0 0",scale:"1",opacity:1}],{duration:300,easing:spring});
  }
  // #076, #437. Keep the actual button and its accessible name in charge.
  const tip=document.createElement("span");
  tip.className="storeTip";tip.setAttribute("aria-hidden","true");document.body.append(tip);
  let tipTimer, tipOwner=null;
  function clearTip(){
    clearTimeout(tipTimer);
    tip.classList.remove("visible");
    tipOwner=null;
  }
  function showTip(e) {
    const target=e.target.closest?.("#burger,#headerAccount,#themeBtn,.peek,.saveFrame,.buyFrame,#love,#zoom,#toCatalogTop,#switchStoreView,#editPhoto");
    if(!target||target.disabled||target.innerText?.trim()||!fine.matches)return clearTip();
    if(target===tipOwner)return;
    const text=target.id==="themeBtn"?target.title:target.getAttribute("aria-label");
    if(!text)return clearTip();
    clearTimeout(tipTimer);
    tipOwner=target;
    tipTimer=setTimeout(()=>{
      if(!target.isConnected||document.querySelector("dialog[open]"))return clearTip();
      const r=target.getBoundingClientRect();
      tip.textContent=text;
      const x=Math.min(innerWidth-tip.offsetWidth-8,Math.max(8,r.left+(r.width-tip.offsetWidth)/2));
      const y=r.top>tip.offsetHeight+14 ? r.top-tip.offsetHeight-7 : r.bottom+7;
      tip.style.transform=`translate(${x}px,${y}px)`;
      tip.classList.add("visible");
    },tip.classList.contains("visible")?0:350);
  }
  document.addEventListener("pointerover",showTip);
  document.addEventListener("focusin",showTip);
  for(const event of ["scroll","resize","blur","hashchange","pointerdown"])window.addEventListener(event,clearTip,{passive:true});
  document.addEventListener("pointerleave",clearTip);
  document.addEventListener("keydown",e=>{if(e.key==="Escape")clearTip()});

  // #251. Animate the first visible row once. No script is required to see items.
  let observer;
  function reveal(items) {
    observer?.disconnect();
    if (!canMove()||!window.IntersectionObserver)return;
    observer=new IntersectionObserver(entries=>{
      let i=0;
      for(const entry of entries) {
        if(!entry.isIntersecting)continue;
        observer?.unobserve(entry.target);
        if(reduce.matches)continue;
        entry.target.animate([{opacity:.55,translate:"0 12px"},{opacity:1,translate:"0 0"}],
          {duration:350,delay:(i++%4)*42,fill:"backwards",easing:spring});
      }
    },{threshold:.1});
    for(const item of items)observer.observe(item);
  }
  // #339 / #282. Slide the shelf after a swipe or keyboard action and reveal each cover.
  function shift(strip,n){
    if(!canMove())return;
    for(const [i,el] of Array.from(strip.children).entries()){
      el.animate([{translate:(n*24)+"px 0",opacity:.5},{translate:"0 0",opacity:1}],{duration:340,delay:i*28,easing:spring});
      el.querySelector(".collectionArt")?.animate([{clipPath:"inset(0 15% round 10px)"},{clipPath:"inset(0 round 10px)"}],{duration:390,easing:spring});
    }
  }
  return {find,suggestion,budgets,theme,fly,layout,expand,shift,reveal,clearTip};
})();

// #032 / #069 / #432. The original file never leaves this closure and is released on clear or identity change.
const avatarStudio = (() => {
  const dialog = document.getElementById("cropPuni");
  let file=null,position=null;
  function reset(next=null) {
    if(dialog.open)dialog.close();
    file=next;
    position=null;
  }
  async function edit() {
    if (!file || discordAvatar || dialog.open) return;
    const original=file, version=++ticket;
    let image;
    try { image=await createImageBitmap(original); }
    catch {if($("#msg") && version===ticket)$("#msg").textContent=t(32);return}
    if (version!==ticket || original!==file || discordAvatar) {image.close();return}
    const title=tr("Căn ảnh đại diện","Adjust avatar","Настроить аватар");
    const hint=tr("Kéo ảnh hoặc dùng phím mũi tên","Drag or use the arrow keys","Перетащите фото или используйте стрелки");
    dialog.innerHTML=`<div class="cropTitle"><h2 id="cropTitle">${title}</h2><button type="button" id="cropClose" aria-label="${copy("close")}">${icon("close")}</button></div>
      <p id="cropHint">${hint}</p>
      <div class="cropStage"><canvas width="480" height="480" id="photoCrop" tabindex="0" aria-label="${title}" aria-describedby="cropHint" autofocus></canvas></div>
      <label for="cropZoom">${tr("Thu phóng","Zoom","Масштаб")}<output id="cropNumber" for="cropZoom"></output></label>
      <input type="range" id="cropZoom" min="100" max="300" step="5">
      <div class="cropBtns"><button type="button" id="cropReset">${tr("Đặt lại","Reset","Сбросить")}</button><button type="button" class="violet" id="cropSave">${tr("Dùng ảnh","Use image","Применить")}</button></div>`;
    const canvas=$("#photoCrop"),zoom=$("#cropZoom"),ctx=canvas.getContext("2d");
    const defaults={x:image.width/2,y:image.height/2,z:100};
    const pos={...(position||defaults)};
    const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
    let size=0,drag=null;
    function paint(){
      size=Math.min(image.width,image.height)*100/pos.z;
      const half=size/2;
      pos.x=clamp(pos.x,half,image.width-half);
      pos.y=clamp(pos.y,half,image.height-half);
      ctx.clearRect(0,0,480,480);
      ctx.drawImage(image,pos.x-half,pos.y-half,size,size,0,0,480,480);
      zoom.value=String(pos.z);
      $("#cropNumber").textContent=pos.z+"%";
    }
    zoom.oninput=()=>{pos.z=Number(zoom.value);paint()};
    canvas.onpointerdown=e=>{
      if(e.button || !e.isPrimary)return;
      canvas.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,x:e.clientX,y:e.clientY};
    };
    canvas.onlostpointercapture=()=>{drag=null};
    canvas.onpointermove=e=>{
      if(drag?.id!==e.pointerId)return;
      pos.x-=(e.clientX-drag.x)*size/canvas.clientWidth;
      pos.y-=(e.clientY-drag.y)*size/canvas.clientHeight;
      drag.x=e.clientX;drag.y=e.clientY;
      paint();
    };
    canvas.onkeydown=e=>{
      const delta=({ArrowUp:[0,1],ArrowDown:[0,-1],ArrowLeft:[1,0],ArrowRight:[-1,0]})[e.key];
      if(!delta)return;
      e.preventDefault();
      const step=size*(e.shiftKey ? .12 : .025);
      pos.x+=step*delta[0];pos.y+=step*delta[1];paint();
    };
    $("#cropReset").onclick=()=>{Object.assign(pos,defaults);paint()};
    $("#cropClose").onclick=()=>dialog.close();
    $("#cropSave").onclick=()=>{
      if(file!==original || discordAvatar || version!==ticket){dialog.close();return}
      position={...pos};
      avatar=canvas.toDataURL("image/png");
      dialog.close();
      render();
      $("#editPhoto")?.focus({preventScroll:true});
    };
    dialog.onclose=()=>{image.close();dialog.replaceChildren();dialog.onclose=null};
    paint();dialog.showModal();
  }
  function attach(){
    const picker=$("#pick");
    if(!picker || discordAvatar)return;
    if(file && avatar){
      const label=tr("Căn ảnh","Adjust avatar","Настроить аватар");
      picker.insertAdjacentHTML("afterend",`<button id="editPhoto" type="button" title="${label}" aria-label="${label}" aria-haspopup="dialog"><svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M6 3v13a2 2 0 0 0 2 2h13M3 6h13a2 2 0 0 1 2 2v13M10 14l4-4"/></svg></button>`);
      $("#editPhoto").onclick=edit;
      if(picker.querySelector("svg"))picker.setAttribute("aria-label",t(35));
    }
    const stage=document.querySelector(".studioGallery .showcase")||picker.parentElement;
    stage.ondragover=e=>{if(!e.dataTransfer.types.includes("Files"))return;e.preventDefault();stage.classList.add("dropPhoto")};
    stage.ondragleave=e=>{if(!stage.contains(e.relatedTarget))stage.classList.remove("dropPhoto")};
    stage.ondrop=e=>{
      e.preventDefault();stage.classList.remove("dropPhoto");
      if(!discordAvatar && e.dataTransfer.files.length===1)choose(e.dataTransfer.files[0]);
    };
  }
  return {reset,attach};
})();

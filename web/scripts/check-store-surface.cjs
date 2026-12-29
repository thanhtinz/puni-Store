/* Local CSS contract for the host-rewritten Next storefront. Requires an existing
   Playwright + Edge installation. No fetch, credentials, React app or Next build.
   Production components supply markup, mocked hooks supply initial state only. */
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const root = path.resolve(__dirname,"../src");
const read = name => fs.readFileSync(path.join(root,name), "utf8");
const resolver = path.dirname(require.resolve("playwright/package.json"));
const { babelTransform, babelParse, traverse } = require(path.join(resolver,"lib/transform/babelBundle"));
function compile(name) {
  const file = path.resolve(root,name);
  return babelTransform(read(name),file,false,[],[]).code;
}
// JSX duplicate attributes (e.g. a second ru=) can survive Babel transforms.
const files = fs.readdirSync(root,{recursive:true}).filter(f => /\.tsx?$/.test(f));
for (const file of files) {
  const ast = babelParse(read(file), path.join(root,file), true);
  if (!file.endsWith(".tsx")) continue;
  traverse(ast,{ JSXOpeningElement(p) {
    const names = new Set();
    for (const attr of p.node.attributes) {
      if (attr.type !== "JSXAttribute") continue;
      const name = attr.name.name;
      assert(!names.has(name), `${file}:${attr.loc.start.line} duplicate JSX attribute ${name}`);
      names.add(name);
    }
  }});
}
const hooks = {
  useEffect(){},
  useState(value){ return [value, () => {}]; },
  useRef(value){ return {current:value}; },
};
const element = (type,props) => typeof type === "function" ? type(props) :
  type === Symbol.for("fragment") ? props.children : ({ type, props });
const deps = {
  "react":hooks,
  "react/jsx-runtime":{ jsx:element, jsxs:element, Fragment:Symbol.for("fragment") },
  "../w/use-panel-focus":{usePanelFocus:()=>({current:null})},
  "@/components/seasonal-fx":{},
  "@/components/back-to-top":()=>null,
  "../w/login-popup":()=>null,
  "@/components/toast":{},
};
function load(module, file) {
  const exports = {};
  const localRequire = id => {
    if (!Object.hasOwn(deps,id)) throw Error("UI test missing stub for "+id);
    return deps[id];
  };
  Function("exports","require",compile(file))(exports,localRequire);
  deps[module] = exports;
  return exports;
}
load("./i18n-extra","app/pub/i18n-extra.ts");
const { PUB_DICT, pubLocale } = load("./i18n","app/pub/i18n.ts");
const money = load("@/lib/money","lib/money.ts");
const {cartPrices} = load("./cart-money","app/w/cart-money.ts");
const sampleFx = Object.freeze({VND:26000, USD:1, EUR:.9, RUB:80});
for(const lang of ["vi","en","ru"]) {
  const locale=pubLocale(lang);
  for(const code of ["VND","USD","EUR","RUB"]) {
    const prices=cartPrices(code,sampleFx,locale);
    assert.equal(prices.converted,code!=="VND");
    assert.equal(prices.display(52000),money.formatConverted(sampleFx[code]*2,code,locale));
    assert.equal(prices.base(52000),money.formatConverted(52000,"VND",locale));
    assert.equal(prices.display(1),money.formatMoney(1,code,sampleFx,locale));
    for(const rates of [null,{}, {...sampleFx,VND:0},{...sampleFx,[code]:-1},{...sampleFx,[code]:Infinity}]){
      const fallback=cartPrices(code,rates,locale);
      assert.equal(fallback.converted,false);
      assert.equal(fallback.display(52000),prices.base(52000));
    }
  }
}
assert.match(read("app/pub/client.tsx"),/<CartProvider [^>]*rates=\{data\.fxRates\}/);
assert.match(read("app/pub/detail-client.tsx"),/<CartProvider [^>]*rates=\{fxRates\}/);
assert.match(read("app/w/cart-store.tsx"),/prices\.display\(cart\.total\)/);
console.log("PASS Next cart prices: 3 locales, 4 currencies, missing/invalid rates, original VND totals");
for (const [lang,dict] of Object.entries(PUB_DICT)) {
  assert(!/token|токен|jeton|토큰|トークン|โทเค็น|टोकन|رمز/i.test(dict.boostDesc),lang);
}
load("@/lib/money","lib/money.ts");
load("./icons","app/pub/icons.tsx");
load("./store-design","app/pub/store-design.ts");
const { PUB_CSS } = load("./styles","app/pub/styles.ts");
const { PubHeader, LocaleSheet } = load("./chrome","app/pub/chrome.tsx");
for (const file of ["app/pub/premium-buy-client.tsx","app/pub/detail-hero.tsx","app/pub/collections-pager.tsx","components/custom-field-input.tsx","app/pub/client.tsx","app/pub/buy-section.tsx","app/pub/collection-render.tsx","app/pub/panel-bits.tsx","app/w/cart-store.tsx","app/w/web-panel-chrome.tsx","app/w/use-panel-focus.ts","app/w/store-chrome.tsx","app/miniapp/activity-app.tsx","app/miniapp/activity-user.tsx","app/miniapp/activity-admin.tsx","app/miniapp/activity-staff.tsx","app/miniapp/web-shop-v10.tsx","app/layout.tsx"]) compile(file);
const blank = ()=>{};
const variants = ["vi","en","ru"].flatMap(lang=>[false,true].map(signed=>{
  const options = {lang,currency:lang==="vi"?"VND":lang==="ru"?"RUB":"USD",shopName:"Puni Store",
    viewer:signed?{name:"Puni Store Test Account With A Long Name"}:null,
    cart:{count:12,onOpen:blank},anchorBase:"",seasonalTheme:"off",
    inviteHref:"#",onLangChange:blank,onCurrencyChange:blank};
  return {lang,signed,header:PubHeader(options),sheet:LocaleSheet({...options,open:true,tab:"lang",onClose:blank,onTab:blank})};
}));
// Re-render the real PubHeader handlers with a small state store. The query
// still goes through onSearchChange and default form submission is prevented.
function exerciseSuggestions(){
  let slot, selected = "", scrolled = false;
  const values = [], state = hooks.useState;
  const props = {lang:"ru",currency:"RUB",shopName:"Puni",viewer:null,
    anchorBase:"",seasonalTheme:"off",inviteHref:"#",searchValue:"",
    onLangChange:blank,onCurrencyChange:blank,
    searchSuggestions:["A","A","A","B","C","D","E"].map(n=>({title:"Продукт "+n})),
    onSearchChange: value => {props.searchValue=selected=value;}};
  hooks.useState = initial => {
    const index=slot++;
    if (!(index in values)) values[index]=initial;
    return [values[index],value => { values[index]=value; }];
  };
  function draw(){
    slot=0;
    const header=PubHeader(props);
    const nodes=[];
    function collect(n){
      if (Array.isArray(n)) return n.forEach(collect);
      if(n?.props){nodes.push(n.props); collect(n.props.children);}
    }
    collect(header);
    return {header,input:nodes.find(n=>n.role==="combobox"),options:nodes.filter(n=>n.role==="option"),
      form:nodes.find(n=>n.role==="search")};
  }
  try {
    global.requestAnimationFrame=blank;
    global.window={matchMedia:()=>({matches:true})};
    global.document={getElementById:id=>({scrollIntoView:({behavior})=>{scrolled=id==="dich-vu"&&behavior==="instant";}})};
    const key=k=>draw().input.onKeyDown({key:k,nativeEvent:{isComposing:false},preventDefault:blank});
    draw().input.onChange({target:{value:"прод"}});
    assert.equal(draw().options.length,4);
    key("ArrowUp");assert.equal(draw().input["aria-activedescendant"],"match-3");
    key("ArrowDown");assert.equal(draw().input["aria-activedescendant"],"match-0");
    const open=draw().header;
    key("Escape");assert.equal(draw().input["aria-expanded"],false);
    key("ArrowDown");key("ArrowDown");
    draw().form.onSubmit({preventDefault:blank});
    assert.equal(selected,"Продукт B");
    assert.equal(scrolled,true);
    assert.equal(draw().options.length,0);
    return open;
  } finally {
    hooks.useState=state;
    delete global.requestAnimationFrame;delete global.window;delete global.document;
  }
}
const suggestions=exerciseSuggestions();
async function run(){
  const browser=await chromium.launch({channel:"msedge",args:["--disable-background-networking"]});
  try{
    const page=await browser.newPage({reducedMotion:"reduce"});
    await page.route("**/*",r=>r.abort());
    await page.setContent("<!doctype html><html><body></body></html>");
    await page.addStyleTag({ content: "body,button,input{margin:0;padding:0;font-family:system-ui}body{line-height:1.5} .pub10 .kk-hrow .logoimg{width:118px}" + read("app/workspace.css") + PUB_CSS });
    const all=[];
    for(const width of [320,360,390,768,1024,1251,1366,1440]) {
      await page.setViewportSize({width,height:844});
      const errors = await page.evaluate(({variants,suggestions})=>{
        function mount(node,parent) {
          if (node==null||typeof node==="boolean") return;
          if (Array.isArray(node)) return node.forEach(n=>mount(n,parent));
          if (typeof node!=="object") return parent.append(String(node));
          const {type,props} = node;
          if(type!=="svg" && parent instanceof SVGElement) return;
          const el=type==="svg"?document.createElementNS("http://www.w3.org/2000/svg","svg"):document.createElement(type);
          for(const [key,val] of Object.entries(props||{})){
            if(["ref","key","children","src","style"].includes(key)||key.startsWith("on")||val==null) continue;
            if (["hidden","disabled","required","readOnly","checked"].includes(key) && val===false) continue;
            el.setAttribute(key==="className"?"class":key,val);
          }
          parent.append(el);mount(props.children,el);
        }
        const failures = [];
        for(const {lang,signed,header,sheet} of variants){
          document.documentElement.classList.toggle("dark",signed);
          const wrapper=document.createElement("div");
          wrapper.className="pub10";
          wrapper.lang=lang;
          document.body.replaceChildren(wrapper);
          mount(header,wrapper);
          const $=q=>wrapper.querySelector(q);
          const onScreen=el=>el.clientWidth>0&&el.clientHeight>0;
          const check=(ok,label)=>{if(!ok) failures.push([innerWidth,lang,signed,label]);};
          const row=$(".kk-hrow");
          check(row.scrollWidth<=row.clientWidth+1,"header width");
          check($(".kk-search input").clientWidth>=65,"search");
          check($(".logoimg").clientWidth>=45,"logo");
          check($(".drawer").getAttribute("aria-hidden")==="true"&&getComputedStyle($(".drawer")).visibility==="hidden","drawer tab stop");
          check(!$(".kk-tabbar .cbadge"),"cart duplication");
          check(Array.from(wrapper.querySelectorAll(".store-theme")).filter(onScreen).length===1,"theme");
          for(const el of wrapper.querySelectorAll("header button,header .kk-navlinks a,header .logo,header input")){
            if(!onScreen(el))continue;
            const r=el.getBoundingClientRect();
            check(r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=row.getBoundingClientRect().bottom+2,el.className||el.innerText);
          }
          if(innerWidth<1024) check($(".kk-tabbar").scrollWidth<=innerWidth+1,"mobile tabs");
          mount(sheet,wrapper);
          const loc=$(".locsheet");
          check(loc.scrollWidth<=loc.clientWidth+1 && loc.getBoundingClientRect().right<=innerWidth+1,"locale");
          check(wrapper.querySelectorAll(".locitem[aria-pressed='true']").length===1,"selected language");
        }
        const shop=document.querySelector(".pub10");
        shop.replaceChildren();
        mount(suggestions,shop);
        const list=shop.querySelector(".store-matches");
        const bounds=list.getBoundingClientRect();
        if(bounds.width<100||bounds.left<0||bounds.right>innerWidth+1||list.scrollWidth>list.clientWidth+1)
          failures.push([innerWidth,"suggestion width",bounds.left,bounds.right,list.clientWidth,list.scrollWidth]);
        return failures;
      },JSON.parse(JSON.stringify({variants,suggestions})));
      all.push(...errors);
    }
    assert.deepEqual(all,[]);

    // CSS and fly-to-bag animation with / without reduced motion.
    const inspect = async reduce => {
      await page.emulateMedia({reducedMotion:reduce?"reduce":"no-preference"});
      return page.evaluate(async source=>{
        document.body.innerHTML = '<div class="pub10"><button class="kk-cartbtn"><svg width="12"></svg><span class="cbadge">2</span></button><button data-cart-added="true"><svg width="16"></svg></button><button class="puni-like" aria-pressed="true"><svg></svg></button><b class="puni-method-check"></b><div class="puni-applied"></div><button class="puni-coupon"></button><div><input aria-invalid="true"></div></div>';
        const names=["[data-cart-added] svg",".puni-like svg",".puni-method-check",".puni-applied","input"].map(s=>getComputedStyle(document.querySelector(s)).animationName);
        const exports={};
        Function("exports",source)(exports);
        exports.cartFeedback(document.querySelector("[data-cart-added]"));
        const flying=document.querySelectorAll("canvas").length;
        await Promise.all(Array.from(document.querySelectorAll("canvas")).flatMap(n=>n.getAnimations().map(a=>a.finished)));
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return {names,flying,remaining:document.querySelectorAll("canvas").length};
      },compile("app/pub/cart-feedback.ts"));
    };
    assert.deepEqual(await inspect(true),{names:Array(5).fill("none"),flying:0,remaining:0});
    assert.deepEqual(await inspect(false),{names:["puni-tick","puni-hit","puni-tick","puni-pop","puni-error"],flying:1,remaining:0});
    // Run the real dialog effect on a tiny DOM to exercise keyboard handling.
    // Only the hook lifecycle is proxied. No account data or server is involved.
    await page.evaluate((source) => {
      document.body.innerHTML = '<button id="trigger">Open</button><aside tabindex="-1"><button id="first">First</button><button disabled>Skip</button><button id="last">Last</button></aside>';
      const panel = document.querySelector("aside");
      const cleanups = [];
      const react = {
        useRef: initial => ({ current:initial===null ? panel : initial }),
        useEffect: fn => { const clean=fn(); if(clean) cleanups.push(clean); }
      };
      const exports = {};
      Function("exports","require",source)(exports,id=>{
        if(id==="react") return react;
        throw Error("unexpected dependency");
      });
      document.querySelector("#trigger").focus();
      exports.usePanelFocus(true,()=>cleanups.forEach(fn=>fn()));
    },compile("app/w/use-panel-focus.ts"));
    for(const [key,id] of [["Tab","first"],["Shift+Tab","last"],["Tab","first"],["Escape","trigger"]]){
      await page.keyboard.press(key);
      assert.equal(await page.evaluate(()=>document.activeElement.id),id);
    }

    console.log("PASS", files.length, "TS/TSX syntax & JSX duplicate scan, cart motion/reduced motion, suggestion handlers, Boost descriptions, public header, navigation, search and locale markup in Edge, 48 header states, dark and signed-in fixtures, dialog Tab loop and Escape focus restoration");
  }finally{await browser.close()}
}
run().catch(err=>{console.error(err.message.slice(0,700));process.exitCode=1});

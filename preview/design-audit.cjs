// Browser checks for the user-facing design. No payments, sessions, supplier or Discord calls.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const fs = require("node:fs");
const path = require("node:path");

async function audit(file,baseline=false) {
  const browser=await chromium.launch({channel:"msedge"});
  const bad=new Set(), routes=["","products","decor","catalog","new-decor","random","server-boost","discord-nitro","account","cart","checkout","saved","recent","compare","decor-1574564908169830481"];
  let views=0;
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:"reduce"});
    page.setDefaultTimeout(6500);
    page.on("pageerror",e=>bad.add(e.message.slice(0,100)));
    await page.route("https://**/*",req=>req.request().url()==="https://open.er-api.com/v6/latest/USD"?
      req.fulfill({json:{base_code:"USD",rates:{EUR:.9,VND:26000,RUB:80},time_last_update_unix:Math.floor(Date.now()/1000)}}):req.abort());
    await page.goto(pathToFileURL(file).href,{waitUntil:"domcontentloaded"});
    await page.waitForSelector("#cur option:nth-child(4)",{state:"attached"});
    const home=await page.evaluate(()=>{
      const y=s=>Math.round(document.querySelector(s).getBoundingClientRect().top);
      return {firstProduct:y(".storeCard"),firstPrice:y(".storeMeta"),dom:document.getElementsByTagName("*").length};
    });
    console.log({baseline,bytes:fs.statSync(file).size,home});
    if(baseline)return;
    await page.keyboard.press("/");
    assert(await page.isVisible("#storeSearch:focus"));
    await page.fill("#storeSearch","Frost");
    await page.keyboard.press("ArrowDown");
    const option=await page.getAttribute("#storeSearch","aria-activedescendant");
    assert(option && await page.isVisible("#"+option+"[aria-selected=true]"));
    await page.keyboard.press("Enter");
    assert.equal(await page.getAttribute("#storeSearch","aria-expanded"),"false");
    assert(await page.isVisible("#storeSearch:focus"));
    await page.click(".clearStore");
    await page.click("#burger");
    assert.equal(await page.getAttribute("#burger","aria-expanded"),"true");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#burger[aria-expanded=false]");
    await page.click("#themeBtn");
    assert.equal(await page.getAttribute("#themeBtn","aria-checked"),"true");
    assert.equal(await page.locator("#themeBtn").evaluate(b=>b.getAnimations({subtree:true}).filter(x=>x.playState==="running").length),0);
    await page.click("header summary");
    await page.selectOption("#cur","3");
    await page.click("header summary");
    assert.match((await page.innerText(".panel small")).replace(/[\s.]/g,""),/^1USD≈26000VND/);
    await page.keyboard.press("Escape");
    await page.click('main [data-section="decor"]');
    await page.focus('[data-kind=""]');
    await page.keyboard.press("End");
    assert(await page.isVisible(".kindTabs button:last-child:focus"));
    await page.keyboard.press("Enter");
    await page.waitForSelector(".kindTabs button:last-child[aria-pressed=true]");
    await page.setViewportSize({width:1440,height:960});
    await page.goto(pathToFileURL(path.join(path.dirname(file),"Puni-detail.html")).href,{waitUntil:"domcontentloaded"});
    const neighbor=page.locator(".collectionRail a:not([aria-current])").first();
    const next=await neighbor.getAttribute("href");
    await neighbor.click();
    await page.waitForFunction(hash=>location.hash===hash && document.querySelector(".collectionRail [aria-current]")?.getAttribute("href")===hash,next);
    await page.click("#add");
    await page.waitForSelector(".cartRow");
    assert.equal(await page.locator(".cartRow .noArtwork").count(),1);
    assert(await page.isDisabled("#checkout"));
    const widths=[320,360,375,390,430,640,768,820,960,1024,1190,1440];
    for(const [lang,theme] of [[0,"light"],[1,"dark"],[2,"light"],[2,"dark"]]){
      await page.evaluate(([l,t])=>{lang=l;document.documentElement.dataset.theme=t;render();},[lang,theme]);
      for (const route of routes){
        await page.evaluate(r=>{history.replaceState(null,"","#"+r);render();scrollTo(0,0);},route);
        for(const width of widths){
          await page.setViewportSize({width,height:width<500?844:960});
          const issues=await page.evaluate(()=>{
            const issues=[];
            if(document.documentElement.scrollWidth>innerWidth+1)issues.push("body");
            if(!document.querySelector("main").children.length)issues.push("blank");
            if(document.querySelector("header").offsetHeight>105)issues.push("header");
            for(const el of document.querySelectorAll("header #burger,header .logo,header summary,header #headerAccount,header #themeBtn,header .headerCart,.storeHero .btn,.kindTabs button,.shopLinks a,.detailActions button,.cartRow,.checkoutSteps,.storeFront .storeBar,.storeModes,.serviceBody,#dock a")){
              if(!el.clientWidth)continue;
              const r=el.getBoundingClientRect();
              if(r.left < -1||r.right>innerWidth+1)issues.push("edge "+(el.id||el.className||el.tagName));
              if(el.matches("button,a,summary")&&Math.min(r.width,r.height)<32)issues.push("touch "+(el.id||el.className||el.tagName));
            }
            const frames=[...document.querySelectorAll("header>*,.kindTabs button")].filter(x=>x.clientWidth).map(e=>e.getBoundingClientRect());
            if(frames.some((r,i)=>frames.slice(i+1).some(s=>Math.min(r.right,s.right)-Math.max(r.left,s.left)>2 && Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top)>2)))issues.push("overlap");
            return issues;
          });
          for(const issue of issues)bad.add([route,lang,width,issue].join(" "));
          views++;
        }
      }
    }
    console.log("layouts",views,"issues",bad.size,[...bad].slice(0,15));
    assert.equal(bad.size,0);
  } finally {await browser.close();}
}
audit(process.argv[2],process.argv.includes("--baseline")).catch(e=>{console.error(e.stack.slice(0,710));process.exitCode=1;});

// Run from preview/ after build.cjs. Network is restricted to existing public artwork.
const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const folder = path.resolve(process.argv[2]);
const output = path.resolve(process.argv[3]);
const offline = process.argv.includes("--offline");
async function run(){
  fs.mkdirSync(output, {recursive:true});
  const browser=await chromium.launch({channel:"msedge"});
  const failures=[];
  try {
    for (const width of [390,1440]){
      const mobile=width===390;
      const p=await browser.newPage({viewport:{width,height:mobile?844:960},hasTouch:mobile,isMobile:mobile,reducedMotion:"reduce"});
      p.setDefaultTimeout(10000);
      p.on("pageerror",err=>failures.push(err.name+" "+err.message.slice(0,70)));
      const cache=new Map();
      await p.route("https://**/*",async r=>{
        const u=new URL(r.request().url());
        if(u.hostname==="open.er-api.com")return r.fulfill({json:{base_code:"USD",time_last_update_unix:Math.floor(Date.now()/1000),rates:{VND:25960,EUR:0.9,RUB:85}}});
        if(!offline && r.request().resourceType()==="image" && u.hostname==="punistore.com" && u.pathname.startsWith("/brand/"))return r.continue();
        if(!offline && r.request().resourceType()==="image" && ["punistore.com","cdn.discordapp.com","media.discordapp.net"].includes(u.hostname)) {
          if(cache.has(u.href))return r.fulfill(cache.get(u.href));
          if(cache.size>90)return r.abort();
          try{
            const response=await r.fetch({maxRedirects:0,timeout:5500});
            if(response.ok()){
              const row={body:await response.body(),contentType:response.headers()["content-type"]};
              cache.set(u.href,row);
              return r.fulfill(row);
            }
          }catch{}
        }
        return r.abort();
      });
      const go=async(entry,selector)=>{
        await p.goto(pathToFileURL(path.join(folder,"Puni"+entry+".html")).href,{waitUntil:"domcontentloaded"});
        await p.waitForSelector(selector);
      };
      const capture=async(name,selector)=>{
        await p.waitForSelector(selector);
        await p.evaluate(()=>window.scrollTo(0,0));
        if(!offline&&name==="home")await p.waitForSelector("main .shopLinks .serviceBrand.loaded",{timeout:6000}).catch(()=>{});
        await p.waitForTimeout(140);
        await p.evaluate(async()=>{const images=[...document.images].filter(i=>i.getBoundingClientRect().top<innerHeight && i.clientWidth);
          await Promise.race([Promise.allSettled(images.map(i=>i.decode())),new Promise(r=>setTimeout(r,5200))]);
        });
        await p.waitForTimeout(110);
        if(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))failures.push(name+" overflowing at "+width);
        await p.screenshot({path:path.join(output,name+"-"+width+".jpg"),quality:89,animations:"disabled"});
      };
      await go("",".storeHero");
      await capture("home",".storeHero");
      await p.click("header summary");await capture("currency","details[open]");
      await p.keyboard.press("Escape");
      await p.click("#themeBtn");
      await capture("night","html[data-theme=dark]");
      await p.click("#themeBtn");
      await p.click("#burger");await capture("menu","#drawer[open]");
      await p.keyboard.press("Escape");
      await p.fill("#storeSearch","Frost");
      await capture("search","#matches [data-suggest]");
      await p.keyboard.press("Escape");await p.click(".clearStore");
      await p.locator(".groupStrip .groupCard").first().click();
      await capture("collection",".collectionCover");
      await go("-products",".storeRows");await capture("products",".storeRows");
      await p.click("#shopFilter");await capture("filters","#filterSheet[open]");
      await p.keyboard.press("Escape");
      await go("-Boost",".servicePage");await capture("boost",".servicePage");
      await go("-catalog",".grid");await capture("catalog",".grid");
      await go("-detail","#add");await capture("detail","#add");
      await p.click("#add");await capture("cart",".cartRow");
      await p.evaluate(()=>location.hash="checkout");
      await capture("checkout","#forFriend");
      await p.click("#forFriend");
      await p.fill("#giftDiscordId","800000000000000001");
      await p.fill("#giftTo","Mây");await p.fill("#giftNote","Chúc cậu sinh nhật vui vẻ!");
      await p.evaluate(()=>document.activeElement.blur());
      await capture("gift","#cardPreview");
      await p.click("#savePlan");await capture("account",".record");
      await go("-Random","#pickForm");await capture("random","#pickForm");
      console.log("Tour",width,"images",cache.size);
      await p.close();
    }
    assert.deepEqual(failures,[]);
  } finally {await browser.close();}
}
run().catch(err=>{console.error(err.message.slice(0,580));process.exitCode=1;});

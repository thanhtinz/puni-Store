// Run against a generated Puni.html. No suppliers, orders, user sessions or payments.
const {chromium}=require("playwright");
const {pathToFileURL}=require("node:url");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const out=process.argv[3];
const entry=pathToFileURL(path.resolve(process.argv[2]||"Puni.html")).href;
async function run(){
  const browser=await chromium.launch({channel:"msedge"});
  const errors=[];
  try {
    if(out)fs.mkdirSync(out,{recursive:true});
    for(const [width,mode] of [[390,"no-preference"],[1440,"no-preference"],[320,"reduce"]]){
      const p=await browser.newPage({viewport:{width,height:width>600?960:844},hasTouch:width<600,isMobile:width<600,reducedMotion:mode});
      p.setDefaultTimeout(5500);
      p.on("pageerror",err=>errors.push(err.message.slice(0,130)));
      await p.route("https://**/*",r=>{
        const u=new URL(r.request().url());
        if(u.hostname==="open.er-api.com")return r.fulfill({json:{base_code:"USD",time_last_update_unix:Math.floor(Date.now()/1000),rates:{VND:26000,EUR:.94,RUB:85}}});
        if(out&&["punistore.com","cdn.discordapp.com","media.discordapp.net"].includes(u.hostname)&&r.request().resourceType()==="image")return r.continue();
        return r.abort();
      });
      const shot=async name=>{
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+" overflow");
        if(!out||width===320)return;
        await p.waitForTimeout(540);
        await p.screenshot({path:path.join(out,name+"-"+width+".jpg"),quality:89,animations:"disabled"});
      };
      await p.goto(entry,{waitUntil:"domcontentloaded"});
      await p.waitForSelector(".storeHero");
      await p.waitForSelector("#cur option:nth-child(4)",{state:"attached"});
      await shot("home");
      if(width===1440)await p.keyboard.press("Control+k");
      else await p.tap(".searchHint");
      await p.waitForSelector("#findPuni[open]");
      await p.fill("#findQuery","Frost");
      await p.waitForSelector("#findRow0");
      await p.keyboard.press("ArrowDown");
      assert.equal(await p.getAttribute("#findQuery","aria-activedescendant"),"findRow1");
      await shot("finder");
      await p.fill("#findQuery","Frost Bloom");
      await p.keyboard.press("Enter");
      await p.waitForSelector("#pick");
      assert.match(await p.innerText("main h1"),/Frost Bloom/);
      const graphic=await p.evaluate(()=>{
        const c=document.createElement("canvas");c.width=420;c.height=280;
        const ctx=c.getContext("2d");
        ctx.fillStyle="#ffd6b7";ctx.fillRect(0,0,420,280);
        for(const [color,x] of [["#6040ba",75],["#ffffff",265]]){
          ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,140,95,0,Math.PI*2);ctx.fill();
        }
        return c.toDataURL().split(",")[1];
      });
      await p.setInputFiles("#photo",{name:"local.png",mimeType:"image/png",buffer:Buffer.from(graphic,"base64")});
      await p.waitForSelector("#editPhoto");
      const before=await p.getAttribute("img.portrait","src");
      await p.click("#editPhoto");
      await p.focus("#cropZoom");await p.keyboard.press("ArrowRight");
      assert.equal(await p.innerText("#cropNumber"),"105%");
      await p.focus("#photoCrop");await p.keyboard.press("ArrowLeft");
      await shot("avatar");
      await p.keyboard.press("Escape");
      assert.equal(await p.getAttribute("img.portrait","src"),before);
      await p.click("#editPhoto");await p.focus("#cropZoom");await p.keyboard.press("End");
      await p.click("#cropSave");
      assert.notEqual(await p.getAttribute("img.portrait","src"),before);
      assert(await p.evaluate(()=>!JSON.stringify(localStorage).includes("data:image")));
      await p.click("#clear");assert.equal(await p.locator("#editPhoto").count(),0);
      await p.goto(entry+"#products");
      await p.click("#shopFilter");
      await p.locator('.shopChoices input[value="priced"]+span').click();
      await p.waitForSelector("#priceSlide");
      const total=Number((await p.innerText("#applyFilters span")).replace(/\D/g,""));
      await p.focus("#priceSlide");await p.keyboard.press("Home");
      const reduced=Number((await p.innerText("#applyFilters span")).replace(/\D/g,""));
      assert(reduced>0&&reduced<total);
      assert.equal(await p.evaluate(()=>document.querySelector("#shopCap").selectedIndex),1);
      await p.keyboard.press("ArrowRight");
      await shot("budget");
      await p.click("#applyFilters");
      await p.click("#switchStoreView");
      assert(await p.isVisible(".asList"));
      await p.goto(entry+"#catalog");
      await p.waitForSelector(".grid article");
      await p.evaluate(()=>{window.flightSeen=false;new MutationObserver(()=>{if(document.querySelector(".cartFlight"))window.flightSeen=true}).observe(document.body,{childList:true})});
      await p.locator(".grid [data-quick]:visible").first().click();
      await p.waitForFunction(()=>document.querySelector(".cartCount")?.textContent.trim()==="1");
      assert.equal(await p.evaluate(()=>window.flightSeen),mode==="no-preference");
      await p.waitForSelector(".cartFlight",{state:"detached"});
      await p.press(".headerCart","ArrowDown");
      await p.waitForSelector("#bagPeek[open]");
      await shot("mini-cart");
      if(width<640){
        assert(await p.evaluate(()=>document.querySelector("#bagPeek").clientHeight<innerHeight*.85));
        await p.press(".bagGrip","End");assert.equal(await p.getAttribute("#bagPeek","data-size"),"2");
        await p.press(".bagGrip","Home");assert.equal(await p.getAttribute("#bagPeek","data-size"),"0");
      }
      await p.keyboard.press("Escape");
      await p.click("#themeBtn");await p.waitForSelector("html[data-theme=dark]");
      await p.keyboard.press("Control+k");await p.fill("#findQuery","asdfghjklxyz-empty");
      assert.equal(await p.locator("#findList button").count(),0);
      await p.keyboard.press("Escape");
      assert.equal(await p.locator("#findPuni[open]").count(),0);
      console.log("PASS discovery",width,mode,"budget",total,reduced);
      await p.close();
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
}
run().catch(err=>{console.error(err.stack.slice(0,780));process.exitCode=1});

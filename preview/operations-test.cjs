// Local Lab admin + isolated Decor report. No supplier, payment, bot or live admin access.
// node operations-test.cjs Puni.html [optional output directory] [--images] [--pricing]
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const fs = require("node:fs");
const os = require("node:os");
const { startLab } = require("./lab-server.cjs");
const { renderReview, compare } = require("./decor-review.cjs");
const { catalog } = require("./media-source.cjs");
const items = catalog(require("./decor-feed.json"), require("./catalog.json"));
const fresh = items.filter((x) => x.latest);
const reference = items.filter((x) => !x.latest);
const sample = items.find((x) => x.name === "Frost Bloom");
const price = sample.variants[0].sellPriceUsdCents;
const out = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3] : "";
const images = process.argv.includes("--images");
const theme = "after";
const errors = [];
async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "puni-admin-"));
  const report = path.join(dir,"report.html");
  const entries = items.filter((x) => /^\d{16,20}$/.test(x.decorSku)).map((x) => ({
    sku: x.decorSku, type: x.decorType,
    detail: { name: x.name, image: x.imageUrl, variant: "", group: x.collectionName }
  }));
  const rendered = renderReview(compare(reference, entries), "public");
  fs.writeFileSync(report, rendered, {flag:"wx",mode:0o600});
  let lab, browser;
  try {
    lab = await startLab(process.argv[2] || "Puni.html", {
      admin:true, offerFeed:()=>[{sku:sample.slug, price, packages:5}]
    });
    browser = await chromium.launch({channel:"msedge"});
    const page = await browser.newPage({ reducedMotion:"reduce", viewport:{width:1440,height:950} });
    page.setDefaultTimeout(6000);
    page.on("pageerror",e=>errors.push(e.message.slice(0,100)));
    await page.route("https://**/*",r=>{
      const req = r.request();
      return images && req.resourceType()==="image" && new URL(req.url()).hostname==="cdn.discordapp.com" ? r.continue() : r.abort();
    });
    const size = async width=>{
      await page.setViewportSize({width,height:width>900?950:844});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"overflow "+width);
    };
    const shot = async (name,width)=>{
      await size(width);
      if(!out)return;
      fs.mkdirSync(path.join(out,theme),{recursive:true});
      await page.evaluate(()=>scrollTo(0,0));
      await page.screenshot({ path:path.join(out,theme,name+"-"+width+".jpg"),quality:91 });
    };
    await page.goto(lab.url+"/admin");
    await page.waitForSelector("#products label");
    await page.waitForSelector("#stats b");
    await shot("admin",1440);
    await shot("admin",390);
    // Hold one local request to observe the loading state without relying on timing.
    const motion = enabled => page.emulateMedia({reducedMotion:enabled?"no-preference":"reduce"});
    const animation = (selector,pseudo=null) => page.$eval(selector,(el,p)=>getComputedStyle(el,p).animationName,pseudo);
    let resume;
    const hold = new Promise(resolve=>{resume=resolve});
    await page.route(lab.url+"/manage",async route=>{await hold;await route.continue()},{times:1});
    await page.click("#reload");
    await page.waitForSelector("#reload[aria-busy=true]");
    assert.equal(await animation("#reload","::after"),"none");
    await motion(true);
    assert.equal(await animation("#reload","::after"),"requestBar");
    resume();
    await page.waitForSelector("#reload.confirmed");
    assert.equal(await page.getAttribute("#reload","aria-busy"),null);
    await motion(false);
    const layouts=async()=>{
      for (const lang of ["en","ru","vi"]) {
        await page.selectOption("#locale",lang);
        assert.equal(await page.getAttribute("html","lang"),lang);
        for (const w of [320,390,768,1024,1440]) await size(w);
      }
      await size(390);
      const target = await page.getAttribute("html","data-theme")==="dark" ? "light":"dark";
      await page.click("#theme");
      assert.equal(await page.getAttribute("html","data-theme"),target);
    };
    await layouts();
    await page.reload();
    await page.waitForSelector("#products label");
    assert.equal(await page.getAttribute("html","data-theme"),"dark");
    await page.fill("#query","no-match-for-this-qa-search");
    await page.press("#query","Enter");
    await page.waitForSelector("#products .empty");
    await page.fill("#query",sample.slug);
    await page.click("#search button");
    await page.waitForSelector("#products .ready");
    assert(await page.isDisabled("#apply"));
    await page.focus("#products input");
    await page.keyboard.press("Space");
    await page.selectOption("#active","0");
    await page.click("#apply");
    await page.waitForSelector("#products .paused");
    await page.selectOption("#stockView","ready");
    await page.waitForSelector("#products .empty");
    await page.selectOption("#stockView","");
    await page.check("#products input");
    await page.selectOption("#active","1");
    await page.click("#apply");
    await page.waitForSelector("#products .ready");
    await page.click("#sync");
    await page.waitForSelector("#log .line:has-text('Đồng bộ API')");
    await page.fill("#code","LAB10");
    await page.fill("#pct","10");
    await page.click("#promo button");
    await page.waitForSelector("#log .line:has-text('Giảm giá')");
    const customer={id:"customer-test",role:"customer"};
    const staff={id:"staff-test",role:"staff"};
    const key=sample.slug;
    const order=lab.store.handle(customer,"reserve",{keys:[key],total:price,request:"stock-check-001"});
    assert.throws(()=>lab.store.handle(customer,"dashboard"));
    assert.throws(()=>lab.store.handle(staff,"catalog"));
    assert.equal(lab.store.handle(staff,"dashboard").stats,null);
    assert.deepEqual(lab.store.handle(staff,"dashboard").customers,[]);
    await motion(true);
    await page.click("#reload");
    await page.waitForSelector("#orderList .incoming");
    assert.equal(await animation("#orderList .incoming"),"receivedRow");
    await page.click("[data-op=simulate]");
    await page.waitForSelector("[data-op=deliver]");
    assert.equal(await animation("#message"),"statusArrival");
    await motion(false);
    assert.equal(await animation("#message"),"none");
    await page.selectOption("#orderState","delivered");
    await page.waitForSelector("#orderList .empty");
    await page.selectOption("#orderState","paid");
    await page.waitForSelector("#orderList .paid");
    await shot("admin-dark",390);
    const command = {user:"810000000000000001",guild:"fixture-guild",command:"deliver",arg:order.id};
    const refused=lab.store.discord(command);
    assert.equal(refused.flags,64);
    assert(!refused.content.includes(order.id));
    assert.equal(lab.store.handle(staff,"dashboard").orders[0].status,"paid");
    const roles=["fixture-fulfillment"];
    assert(!lab.store.discord({...command,roles,guild:"wrong"}).content.includes(order.id));
    assert.equal(lab.store.handle(staff,"dashboard").orders[0].status,"paid");
    const result=lab.store.discord({...command,roles});
    assert.deepEqual(result,{content:"delivered",flags:64,allowedMentions:{parse:[]}});
    await page.selectOption("#orderState","delivered");
    await page.click("#reload");
    await page.waitForSelector("#orderList .delivered");
    await page.selectOption("#actor","staff");
    await page.waitForSelector("#log .line:has-text('Nhân viên')");
    assert.equal(await page.locator("#log .line").count(),1);
    assert(!(await page.innerText("body")).includes(command.user));
    assert(!(await page.innerText("body")).includes(customer.id));
    await page.route(lab.url+"/manage",r=>r.fulfill({status:409,body:""}));
    await page.click("#reload");
    await page.waitForSelector("#message.issue");
    await page.unroute(lab.url+"/manage");
    await page.click("#reload");
    await page.waitForSelector("#message.issue",{state:"detached"});
    await page.goto(pathToFileURL(report).href);
    await page.waitForSelector("#grid .item");
    assert(fresh.length);
    if (images) await page.waitForFunction(()=>[...document.querySelectorAll(".art img")].slice(0,5).every(img=>img.complete));
    await shot("review",1440);
    await shot("review",390);
    await page.focus("#tabs button[aria-pressed=true]");
    await motion(true);
    await page.keyboard.press("End");
    assert.equal(await page.getAttribute("#tabs button:focus","value"),"custom");
    assert.equal(await page.getAttribute("#tabs button:focus","aria-pressed"),"true");
    assert.equal(await animation("#grid .reflow"),"reflowItem");
    await page.keyboard.press("Home");
    assert.equal(await page.getAttribute("#tabs button:focus","value"),"new");
    await page.check("#grid label:first-child input");
    assert.equal(await animation("#counter"),"dockReady");
    await motion(false);
    assert.equal(await animation("#counter"),"none");
    assert.equal(await page.$eval("#tabs",el=>getComputedStyle(el,"::after").transitionDuration),"0s");
    await layouts();
    assert.equal(await page.locator("#grid input:checked").count(),1);
    await page.fill("#query","empty-not-found-qa-only");
    await page.waitForSelector("#empty");
    await page.click("#reset");
    await page.click("#all");
    assert.equal(await page.locator("#grid input:checked").count(),fresh.length);
    await shot("review-dark",390);
    const [download] = await Promise.all([
      page.waitForEvent("download"), page.click("#save")
    ]);
    const parsed = JSON.parse(fs.readFileSync(await download.path(),"utf8"));
    assert.equal(parsed.items.length,fresh.length);
    assert(parsed.items.every(row=>Object.keys(row).sort().join(",")==="sku,type"));
    await download.delete();
    await page.click("#clear");
    assert(await page.isDisabled("#save"));
    await page.click('#tabs button[value="custom"]');
    assert.equal(await page.locator("#grid input").count(),0);
    if (process.argv.includes("--pricing")) {
      const pricing = path.resolve(path.dirname(process.argv[2]),"Puni-pricing.html");
      await page.goto(pathToFileURL(pricing).href,{waitUntil:"domcontentloaded"});
      await motion(true);
      await page.fill("#percent","0");
      await page.click("#apply");
      assert.equal(await page.getAttribute("#percent","aria-invalid"),"true");
      assert.equal(await animation("#percent"),"fieldNudge");
      assert.equal(await page.innerText("#changed"),"0");
      await page.fill("#percent","10");
      assert.equal(await page.getAttribute("#percent","aria-invalid"),null);
      await page.click("#apply");
      assert.equal(await animation("#msg"),"priceConfirmed");
      assert.equal(await animation("#export"),"readyToExport");
      await motion(false);
      assert.equal(await animation("#export"),"none");
      await page.click("#undo");
      assert.equal(await page.innerText("#changed"),"0");
      await layouts();
    }
    assert.deepEqual(errors,[]);
    console.log("PASS",theme,"Lab admin, local read-only Decor review",fresh.length,"snapshot items");
  }finally{
    await browser?.close();
    lab?.close();
    fs.unlinkSync(report);
    fs.rmdirSync(dir);
  }
}
run().catch(e=>{ console.error(e);process.exitCode=1; });

// node motion-test.cjs ../outputs/release/Puni.html
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
async function run() {
  const entry = pathToFileURL(path.resolve(process.argv[2] || "Puni.html")).href;
  const browser = await chromium.launch({channel:"msedge"});
  const errors = [];
  try {
    for (const width of [390,1440]) for (const reduced of [false,true]){
      const p=await browser.newPage({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390,
        reducedMotion:reduced?"reduce":"no-preference"});
      p.on("pageerror",e=>errors.push(e.message.slice(0,100)));
      p.setDefaultTimeout(6500);
      await p.route("https://**/*",r=>r.abort());
      await p.addInitScript(()=>{
        window.eventsSeen = [];
        document.addEventListener("animationstart",e=>window.eventsSeen.push(e.animationName),true);
      });
      const check = async (name) => {
        if(reduced) assert.equal(await p.evaluate(n=>window.eventsSeen.includes(n),name),false,name);
        else await p.waitForFunction(n=>window.eventsSeen.includes(n),name);
      };
      await p.goto(entry,{waitUntil:"domcontentloaded"});
      await p.waitForSelector(".storeHero");
      await check("puniRise");
      await p.click("#burger"); await check("puniDrawer");await p.keyboard.press("Escape");
      await p.click("header summary"); await check("puniDrop");await p.keyboard.press("Escape");
      const heart=p.locator(".storeCard .storeSave").first();
      await heart.click();
      assert.equal(await heart.getAttribute("aria-pressed"),"true");
      assert.match(await p.innerText("#storeFeedback"),/Đã lưu|Saved|Добавлено/);
      await check("u022-beat");
      await heart.click();
      assert.equal(await heart.getAttribute("aria-pressed"),"false");
      await p.fill("#storeSearch","Frost");
      await p.waitForSelector("#matches [data-suggest]");
      await p.keyboard.press("ArrowDown");assert(await p.getAttribute("#storeSearch","aria-activedescendant"));
      await p.keyboard.press("Escape");
      await p.goto(entry+"#catalog");await p.waitForSelector(".grid article");
      await p.evaluate(()=>scrollTo(0,document.body.scrollHeight));
      await p.click("#toCatalogTop");
      await p.waitForFunction(()=>scrollY===0);
      await p.locator(".grid article .saveFrame").first().click();
      await p.waitForSelector('.grid .saveFrame[aria-pressed=true]');
      await p.locator(".grid article > a").first().click();
      await p.click("#zoom");await p.waitForSelector("#zoomView[open]");
      await p.keyboard.press("Escape");
      await p.click("#add");
      await p.waitForSelector(".cartRow");
      await check("u442-wig");
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
      assert(await p.isVisible(".headerCart"));
      if(reduced) assert.deepEqual(await p.evaluate(()=>[...new Set(window.eventsSeen)]),[]);
      console.log(width,reduced?"reduced":"normal","OK");
      await p.close();
    }
    assert.deepEqual(errors,[]);
  } finally {await browser.close()}
}
run().catch(e=>{console.error(e.stack.slice(0,600));process.exitCode=1});

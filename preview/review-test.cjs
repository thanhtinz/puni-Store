// Validate local links, viewport layouts, QA clip and reviewer pages.
const {chromium}=require("playwright");
const {pathToFileURL,fileURLToPath}=require("node:url");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(process.argv[2]||"../outputs");
const url=f=>pathToFileURL(path.join(root,f)).href;
async function run(){
  const browser=await chromium.launch({channel:"msedge"});
  try {
    const page=await browser.newPage();
    const issues=[];
    page.on("pageerror",e=>issues.push(e.message.slice(0,90)));
    await page.route("https://**/*",r=>r.abort());
    page.setDefaultTimeout(5500);
    const widthOk=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    for(const width of [390,1440]){
      await page.setViewportSize({width,height:width>800?960:844});
      await page.goto(url("So-sanh-Puni.html"));
      await page.click(width===390?"#phone":"#wide");
      const names=await page.locator("#page option").evaluateAll(opts=>opts.map(o=>o.value));
      assert.equal(names.length,19);
      for(const name of names){
        await page.selectOption("#page",name);
        await page.evaluate(async w=>{
          await Promise.all(Array.from(document.images,async img=>{await img.decode();if(img.naturalWidth!==w)throw Error(img.alt)}));
        },width);
        await widthOk();
      }
      await page.goto(url("Thu-vien-Lucian.html"));
      assert.equal(await page.locator("article").count(),33);
      await widthOk();
      await page.fill("#find","069");
      assert.equal(await page.locator("article").count(),1);
      await page.fill("#find","");
      await page.selectOption("#state","all");
      assert.equal(await page.locator("article").count(),480);
      await widthOk();
      for(const href of new Set(await page.locator("a").evaluateAll(links=>links.map(a=>a.href).filter(s=>s.startsWith("file:")))))
        assert(fs.existsSync(fileURLToPath(href)),href);
    }
    await page.selectOption("#state","0");
    const duration=await page.evaluate(async()=>{
      const video=document.querySelector("video");
      await video.play();video.pause();
      if(video.videoWidth!==390||video.videoHeight!==844)throw Error("Unexpected video size");
      return video.duration;
    });
    assert(duration>8&&duration<75,"Invalid duration "+duration);
    for(const position of [.015,.37,.97]){
      await page.evaluate(f=>new Promise(ok=>{
        const v=document.querySelector("video");
        v.onseeked=ok;v.currentTime=v.duration*f;
      }),position);
      if(process.argv.includes("--frames"))await page.locator("video").screenshot({path:path.join(root,"work","frame"+position+".jpg")});
    }
    assert.deepEqual(issues,[]);
    console.log("PASS 38 pairs of images, both report layouts, 480 references and local links, video seek",duration.toFixed(1)+"s");
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e.stack.slice(0,470));process.exitCode=1});

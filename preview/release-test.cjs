// From preview/, point this test at an extracted copy of Puni-Lab.zip.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {spawn,spawnSync}=require("node:child_process");
async function run(){
  const cwd=path.resolve(process.argv[2]);
  const cmd=fs.readFileSync(path.join(cwd,"Mo-Puni-Thu.cmd"),"utf8").split(/\r?\n/).find(x=>x.startsWith("node "));
  assert.equal(cmd,"node lab-server.cjs Puni.html --admin --simulate-boost --simulate-decor");
  const windows=process.platform==="win32";
  const child=spawn(windows?process.env.ComSpec:process.execPath,
    windows?["/d","/c","Mo-Puni-Thu.cmd"]:cmd.split(" ").slice(1),
    {cwd,windowsHide:true,stdio:["ignore","pipe","inherit"]});
  let browser;
  try {
    const url=await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error("Local Lab startup timed out")),8000);
      child.stdout.on("data",data=>{
        const u=String(data).match(/http:\/\/127\.0\.0\.1:\d+/);
        if(u){clearTimeout(timeout);resolve(u[0]);}
      });
      child.once("exit",()=>{clearTimeout(timeout);reject(Error("Local Lab exited"));});
      child.once("error",reject);
    });
    browser=await chromium.launch({channel:"msedge"});
    const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors=[];
    p.on("pageerror",err=>errors.push(err.message.slice(0,80)));
    await p.route("**/*",r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
    p.setDefaultTimeout(7000);
    await p.goto(url);
    await p.click(".surpriseLink");
    await p.click('input[name="quantity"][value="2"] + span');
    await p.click("#pickForm .pickSubmit");
    await p.click("#pickAccept");
    await p.waitForSelector(".cartRow .wrappedGift");
    await p.click(".reviewLink");
    await p.waitForSelector("#savePlan");
    assert.equal(await p.locator(".orderLine .wrappedGift").count(),2);
    assert(await p.isDisabled("#checkout"));
    await p.click("#reserveTest");
    await p.waitForSelector(".record");
    await p.goto(url+"/admin");
    await p.waitForSelector("#products label");
    await p.waitForSelector("#stats b");
    assert.deepEqual(errors,[]);
    console.log("PASS extracted launcher, 2 random Decor, test reservation, history, Lab admin. External traffic blocked.");
  } finally {
    try { await browser?.close(); } finally {
      if(child.pid && child.exitCode===null) {
        // The Windows launcher owns a second process for the fixture server.
        if(windows) assert.equal(spawnSync("taskkill.exe",["/PID",String(child.pid),"/T","/F"],{windowsHide:true}).status,0);
        else child.kill();
      }
    }
  }
}
run().catch(err=>{console.error(err.stack.slice(0,560));process.exitCode=1;});

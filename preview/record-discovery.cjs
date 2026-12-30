// Record only the isolated public storefront at 390px. No system screen capture, credentials or audio.
const {chromium}=require("playwright");
const {pathToFileURL}=require("node:url");
const fs=require("node:fs"),path=require("node:path");
async function run(){
  const dir=path.resolve(process.argv[2]||"../outputs");
  const browser=await chromium.launch({channel:"msedge"});
  try{
    const recorder=await browser.newPage({viewport:{width:390,height:844}});
    const type=await recorder.evaluate(()=>{
      const mime=["video/mp4;codecs=avc1.42E01F","video/webm;codecs=vp8"].find(t=>MediaRecorder.isTypeSupported(t));
      if(!mime)throw Error("No video codec");
      const c=document.createElement("canvas");c.width=390;c.height=844;
      const ctx=c.getContext("2d",{alpha:false});
      const m=new MediaRecorder(c.captureStream(24),{mimeType:mime,videoBitsPerSecond:1500000});
      const parts=[];
      m.ondataavailable=e=>parts.push(e.data);
      window.frame=async src=>{
        const img=new Image();img.src="data:image/jpeg;base64,"+src;
        await img.decode();ctx.drawImage(img,0,0);
        if(m.state==="inactive")m.start(500);
      };
      window.end=()=>new Promise(resolve=>{
        m.onstop=()=>{const f=new FileReader();f.onload=()=>resolve(f.result.split(",")[1]);f.readAsDataURL(new Blob(parts,{type:mime}))};
        m.stop();
      });
      return mime;
    });
    const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    p.setDefaultTimeout(6500);
    await p.route("https://**/*",r=>{
      const u=new URL(r.request().url());
      if(["punistore.com","cdn.discordapp.com","media.discordapp.net"].includes(u.hostname)&&r.request().resourceType()==="image")return r.continue();
      return r.abort();
    });
    await p.goto(pathToFileURL(path.join(dir,"release/Puni.html")).href,{waitUntil:"domcontentloaded"});
    await p.waitForSelector(".storeHero");
    await p.waitForSelector(".shopLinks img.loaded",{timeout:4500}).catch(()=>{});
    await p.waitForTimeout(500);
    let running=true,n=0;
    const record=(async()=>{
      while(running){
        const data=await p.screenshot({type:"jpeg",quality:90,timeout:3000});
        await recorder.evaluate(j=>window.frame(j),data.toString("base64"));
        n++;
        await p.waitForTimeout(16);
      }
    })();
    const wait=ms=>p.waitForTimeout(ms);
    try{
      await wait(700);
      await p.tap("#themeBtn");await wait(950);await p.tap("#themeBtn");await wait(800);
      await p.tap(".searchHint");await wait(570);
      await p.keyboard.type("Frost",{delay:165});await wait(860);
      await p.tap("#findRow0");await p.waitForSelector("#zoom");await wait(1100);
      await p.tap("#love");await wait(850);
      await p.tap("#zoom");await wait(1040);await p.keyboard.press("Escape");
      await p.tap(".themes button:nth-child(2)");await wait(750);
      await p.tap("#add");await p.waitForSelector(".cartRow");await wait(1250);
      await p.press(".headerCart","ArrowDown");await p.waitForSelector("#bagPeek[open]");await wait(1100);
      await p.keyboard.press("Escape");await wait(480);
    }finally{running=false;await record}
    const output=path.join(dir,"Puni-390."+(type.startsWith("video/mp4")?"mp4":"webm"));
    const bytes=await recorder.evaluate(()=>window.end());
    const metadata=await recorder.evaluate(async base=>{
      const video=document.createElement("video");
      video.muted=true;
      video.src="data:video/"+(base.startsWith("GkX")?"webm":"mp4")+";base64,"+base;
      await video.play();
      return [video.videoWidth,video.videoHeight];
    },bytes);
    if(metadata[0]!==390||metadata[1]!==844||n<35)throw Error("Incomplete capture");
    fs.writeFileSync(output,Buffer.from(bytes,"base64"));
    console.log(path.basename(output),metadata,n,fs.statSync(output).size);
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e.stack.slice(0,620));process.exitCode=1});

// Use the official MIT detector as an external read-only input. Never install or download it here.
// node preview/audit-unslop.cjs <path to detect.js> [base revision]
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const {spawnSync} = require("node:child_process");
const {createHash} = require("node:crypto");
const detector = fs.readFileSync(process.argv[2]);
const hash = createHash("sha256").update(detector).digest("hex");
assert.equal(hash,"c76355a5293df74de565ade177067bc6a2c5f923d68d5413f656e7cb13f02c44","Check the updated detector source before changing the pinned hash");
const base = process.argv[3] || "7b0be12";
assert.match(base,/^[0-9a-f]{7,40}$/);
const output = path.resolve(__dirname,"../outputs");
process.chdir(path.dirname(output));
const work = path.join(output,"work");
fs.mkdirSync(work,{recursive:true});
const root = fs.mkdtempSync(path.join(work,"web-review-"));
const appFiles = ['index.html','storefront.js','shopping.js','journey.js','cart.js','browse.js','gift.js','pricing.html','lab-admin.html','decor-review.html','storefront.css','studio.css','purchase.css','surprise.js','boost.css','day-switch.html','controls.css','motion.js','motion.css','shopping.css','discover.js','discover.css','store-filters.js','boost.js'].map(x=>'preview/'+x).concat(['pub/product-image.tsx','pub/filter-panel.tsx','pub/premium-buy-client.tsx','pub/buy-section.tsx','pub/collection-render.tsx','pub/i18n.ts','pub/chrome.tsx','pub/client.tsx','pub/panel-bits.tsx','pub/store-design.ts','w/cart-store.tsx','w/web-panel-chrome.tsx','w/store-chrome.tsx','workspace.css','d/(dash)/tk.css','miniapp/web-shop-v10.tsx','miniapp/activity-app.tsx'].map(x=>'web/src/app/'+x),['web/src/components/custom-field-input.tsx']);
const report = {base,hash,appFiles};
try {
  fs.mkdirSync(path.join(root,".unslop-anything"));
  fs.writeFileSync(path.join(root,".unslop-anything","config.json"),"{}");
  fs.writeFileSync(path.join(root,"detect.cjs"),detector);
  for(const which of ["original","current"]) {
    const files = [];
    for (const f of appFiles) {
      let data;
      if(which==="original") {
        const git=spawnSync("git",["show",base+":"+f],{maxBuffer:2e6});
        if (git.status !== 0 && /does not exist in|exists on disk, but not in/.test(String(git.stderr))) continue;
        assert.equal(git.status,0,String(git.stderr));
        data=git.stdout;
      } else data=fs.readFileSync(f);
      const dest=path.join(root,which,f);
      fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,data);
      files.push(f);
    }
    const run=spawnSync(process.execPath,["--permission","--allow-fs-read="+root,"detect.cjs",which,"--platform","web","--json"],
      {cwd:root,encoding:"utf8",env:{},timeout:30000,maxBuffer:7e6});
    assert([0,2].includes(run.status),run.stderr?.slice(0,300));
    const {version,findings}=JSON.parse(run.stdout);
    const totals=k=>Object.fromEntries(Object.entries(Object.groupBy(findings,x=>x[k])).map(([key,items])=>[key,items.length]));
    const summary={version,files:files.length,total:findings.length,severity:totals("severity"),rules:totals("rule")};
    report[which]={...summary,findings:findings.map(({file,line,severity,rule})=>({file:file.replaceAll("\\","/").split(which+"/").at(-1),line,severity,rule}))};
    console.log(which,summary);
  }
  fs.writeFileSync(path.join(output,"unslop-summary.json"),JSON.stringify(report,null,2)+"\n");
} finally {
  if(path.dirname(root)===work && path.basename(root).startsWith("web-review-")) fs.rmSync(root,{recursive:true,force:true});
}

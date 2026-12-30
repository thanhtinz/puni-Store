/* Offline route audit for the punistore.com Next application.
 * Uses the same preinstalled Playwright TS transformer as check-store-surface.cjs.
 * No Next server, host cookies, live OAuth, database, files outside source, or network.
 * Session authenticity and persistence are deliberately mocked at their boundaries.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const base = path.resolve(__dirname, "../src");
const {babelTransform} = require(path.resolve(require.resolve("playwright/package.json"), "../lib/transform/babelBundle"));
const read = file => fs.readFileSync(path.join(base,file),"utf8");
const surface = "https://punistore.com";
const never = () => { throw Error("Unexpected external operation"); };
const users = {user:{via:"web",target:"user",username:"Test account",discordId:"10001"}, guest:null};
let session = null;
const raw = (type,props) => ({type,props});
const deps = {
  react:{Fragment:"fragment",useState:value=>[value,never]},
  "react/jsx-runtime":{jsx:raw,jsxs:raw,Fragment:"fragment"},
  "next/navigation":{redirect:never},
  "next/headers":{cookies:async()=>({get:()=>session?{value:"fixture"}:undefined})},
  "next/server":{NextResponse:{
    next:()=>({kind:"next",headers:new Headers()}),
    rewrite:url=>({kind:"rewrite",url,headers:new Headers()}),
    redirect:url=>({kind:"redirect",url,headers:new Headers()}),
    json:(data,opts)=>({status:opts?.status??200,data})
  }},
  "@/lib/site-status-page":{renderSiteStatusHtml:never},
  "@/lib/settings":{getSettings:async()=>({site_name:"Puni Store",support_email:"support@example.invalid"})},
  "@/lib/locale":{getPubLocale:async()=>({lang:"vi",currency:"VND"})},
  "@/lib/gate-i18n":{gateNeedLogin:()=>"Sign in",GATE_AREA_USER:"Store"},
  "../miniapp/activity-app": "app",
  "./fonts":{},
  "@/app/pub/detail-shared":{DetailShell:"public",getPubChromeExtras:async()=>({})},
};
const blocked=[];
function fixtureFetch(url){
  if (String(url)===surface+"/api/dash/site-status") return Promise.resolve({ok:true,json:async()=>({mode:"open"})});
  blocked.push("external fetch");
  return never();
}
function load(file,extras={},source=read(file)) {
  const imports={...deps,...extras};
  const get=id=>{ if(!Object.hasOwn(imports,id)) throw Error("Missing fixture "+id);return imports[id]; };
  // Keep literal dynamic imports inside the same allowlisted module map.
  const local=source.replace(/\bimport\(("[^"]+")\)/g,"Promise.resolve(require($1))");
  const {code}=babelTransform(local,path.join(base,file),false,[],[]);
  const out={};
  Function("exports","require","fetch","process",code)(out,get,fixtureFetch,{env:{}});
  return out;
}
function all(tree) {
  if(Array.isArray(tree)) return tree.flatMap(all);
  if(!tree?.props) return [];
  return [tree,...all(tree.props.children)];
}
function request(route) {
  const nextUrl = new URL(route,surface);
  nextUrl.clone = () => new URL(nextUrl);
  return {nextUrl,method:"GET",headers:new Headers({host:nextUrl.host})};
}
const tabs=load("lib/web-tabs.ts");
deps["@/lib/web-tabs"]=tabs;
const {middleware}=load("middleware.ts");
const dictionary = load("app/pub/i18n.ts",{"./i18n-extra":load("app/pub/i18n-extra.ts")});
deps["@/app/pub/i18n"]=dictionary;
const login=load("app/w/login-popup.tsx");
const gate=load("app/w/web-login-gate.tsx",{"./login-popup":login});
deps["./web-login-gate"]=gate;
const activity = read("lib/discord-activity.ts");
const profileBody = activity.slice(activity.indexOf("async function profileFor("),activity.indexOf("\n}",activity.indexOf("async function profileFor("))+2);
assert.match(profileBody,/getPuniDiscordIdentity/);
let offlineLookups=0;
const profileFixture={
  getPuniDiscordIdentity:async()=>{offlineLookups++;throw Error("Discord unavailable");},
  getOrCreateDiscordUser:async (id,username)=>({fullName:username,balance:0}),
  getSettings:deps["@/lib/settings"].getSettings,computePuniRank:()=>({tierName:null}),discordMoneyText:()=>"",
};
const {profileFor} = load("lib/discord-activity.ts",{
  "./puni-store-db":{getPuniSelfProfile:async()=>null},fixture:profileFixture
},'const {getPuniDiscordIdentity,getOrCreateDiscordUser,getSettings,computePuniRank,discordMoneyText}=require("fixture");\nexport '+profileBody);
deps["@/lib/discord-activity"]={
  ACTIVITY_COOKIE:"test",getActivitySession:async()=>session,getActivitySessionFromToken:async()=>session,
  getActivityProfile:profileFor,getBotDisplayName:async()=>"Puni",activityAdminAccess:()=>({allowed:false,isSuper:false})
};
const shell=load("app/w/_shell.tsx");
const page=load("app/w/user/[tab]/page.tsx",{"../../_shell":shell});
async function screen(tab) {
  const route=await middleware(request("/"+tab+"?tab=other"));
  assert.equal(route.kind,"rewrite");
  assert.equal(route.url.pathname,"/w/user/"+tab);
  assert.equal(route.url.searchParams.has("tab"),false);
  assert(tabs.isWebTabKey("user",tab));
  const entry=await page.default({params:Promise.resolve({tab}),searchParams:Promise.resolve({})});
  assert.equal(entry.type,shell.default);
  return all(await entry.type(entry.props));
}
async function routes() {
  for(const tab of ["support","faq","tickets","orders","profile"]) {
    session=users.guest;
    const before=await screen(tab);
    const gateNode=before.find(n=>n.type===gate.default);
    assert(gateNode,"Guest access changed on /"+tab);
    const popup=all(gateNode.type(gateNode.props)).find(n=>n.type===login.default);
    assert(popup && popup.props.surface==="user");
    assert(!before.some(n=>n.type==="app"));
    session=users.user;
    const app=(await screen(tab)).find(n=>n.type==="app");
    assert.equal(app.props.initialTab,tab);
    assert.equal(app.props.profile.username,users.user.username);
    assert.equal(app.props.profile.avatarUrl,null);
    assert.equal(app.props.profile.isAdmin,false);
  }
  assert.equal(offlineLookups,5);
  for(const lang of ["vi","en","ru"]){
    const popup=all(login.default({surface:"user",lang,onClose:never}));
    const links=popup.filter(n=>n.type==="a").map(n=>n.props.href).sort();
    assert.deepEqual(links,["/api/web-auth/login?surface=user","/chinh-sach-bao-mat","/dieu-khoan","mailto:support@punistore.com"]);
    for (const email of ["help@example.invalid", "bad@host.test?body=private", "bad@example.invalid\r\nbcc:fake", ""]) {
      const nodes=all(login.default({surface:"user",lang,onClose:never,supportEmail:email}));
      const mail=nodes.filter(n=>n.type==="a" && n.props.href.startsWith("mailto:"));
      assert.deepEqual(mail.map(n=>n.props.href),[email==="help@example.invalid" ? "mailto:help@example.invalid" : "mailto:support@punistore.com"]);
    }
    assert.match(dictionary.PUB_DICT[lang].loginFull,/discord/i);
    assert(!popup.some(n=>n.type==="input"||n.type==="form"));
  }
  assert.match(read("app/api/web-auth/login/route.ts"),/NextResponse\.redirect\(discordAuthorizeUrl\(/);
  for(const route of ["/login","/register","/forgot-password"]) {
    const result=await middleware(request(route));
    assert.equal(result.url.pathname,"/d"+route);
  }
  assert.match(read("app/d/login/page.tsx"),/href="\/auth\/discord"/);
  console.log("PASS host rewrites, guest sign-in gate for support/FAQ/tickets/orders/profile, Discord-only popup VI/EN/RU");
  console.log("PASS local web session stays usable in shell with failed Discord identity and available local account");
}
async function api() {
  const calls=[];
  function owned(label,fixture){
    return async (id,opts)=>{calls.push({label,id,opts});return fixture;};
  }
  const shared={puniUserNotConfigured:()=>null,puniUserError:e=>{throw e;}};
  const userBase="app/api/activity/user/";
  const userGuard=load(userBase+"_guard.ts");
  const shopGuard=load(userBase+"shop/_guard.ts");
  const db={
    listPuniSelfOrders:owned("orders",{orders:[{code:"TEST-ORD"}],total:1}),
    getPuniSupportForUser:owned("support",{faqs:[]}),
    listPuniUserTickets:owned("tickets",[]),
  };
  for (const route of ["orders","support","tickets","shop/boost-orders","shop/decor/orders"]) {
    const {GET}=load(userBase+route+"/route.ts",{
      "../_guard":route.startsWith("shop/")?shopGuard:userGuard,
      "../shop/_guard":shopGuard,"../../_guard":shopGuard,
      "../_shared":shared,"../../_shared":shared,"../../../_shared":shared,
      "@/lib/puni-store-db":db,"@/lib/puni-boost":{listPuniBoostOrders:owned(route,[])},
      "@/lib/puni-decor-web":{listWebDecorPendingOrders:owned(route,[])},
    });
    const req=request("/api/activity/user/"+route+"?status=paid&q=TEST&limit=5&offset=0");
    const count=calls.length;
    session=users.guest;
    assert.equal((await GET(req)).status,401);
    assert.equal(calls.length,count);
    session=users.user;
    const response=await GET(req);
    assert.equal(response.status,200);
    assert.equal(calls.length,count+1);
    assert.equal(calls.at(-1).id,users.user.discordId);
    assert.equal(calls.at(-1).label,route);
    if(route==="support")assert.equal(response.data.supportEmail,"support@example.invalid");
    if(route==="orders"){
      assert.equal(response.data.orders[0].code,"TEST-ORD");
      assert.deepEqual(calls.at(-1).opts,{q:"TEST",status:"paid",limit:5,offset:0});
    }
  }
  assert.equal(blocked.length,0);
  console.log("PASS guest GET 401, active fixture session 200 and caller ID for history, support, tickets, Boost and Decor orders");
}
routes().then(api).catch(e=>{console.error(e.message.slice(0,240));process.exitCode=1});

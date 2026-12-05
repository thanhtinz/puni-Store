/** NGHIỆM THU redesign A LIVE (Tín duyệt mockup A 2026-12-03):
 *  chụp https://punistore.com ở 390px — trang chủ (shop-first)
 *  + drawer mở; kiểm tra ô tìm ở header LỌC THẬT lưới (gõ từ
 *  khoá -> số thẻ đổi), ô danh mục Boost lọc thật, mục Trang
 *  trí trong drawer mở view decor qua hash. */
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

const BASE = "https://punistore.com";
const OUT = "/home/hatch/workspace/redesign-a-shots";
mkdirSync(OUT, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Đường mạng sandbox: Chrome nói chuyện trực tiếp với egress
// proxy bị ERR_TUNNEL_CONNECTION_FAILED, kết nối thẳng bị reset
// — nhưng curl qua egress proxy (env https_proxy, basic-auth)
// thì 200. Dựng RELAY local không-auth: Chrome -> 127.0.0.1:8899
// -> egress proxy (relay tự gắn Proxy-Authorization, lấy từ env
// của chính tiến trình, KHÔNG ghi cứng credential vào file).
import { createServer } from "node:http";
import { connect as tcpConnect } from "node:net";
const proxyUrl = new URL(process.env.https_proxy || process.env.HTTPS_PROXY || "");
const PROXY_HOST = proxyUrl.hostname;
const PROXY_PORT = Number(proxyUrl.port || 3128);
const PROXY_AUTH = "Basic " + Buffer.from(`${decodeURIComponent(proxyUrl.username || "")}:${decodeURIComponent(proxyUrl.password || "")}`).toString("base64");
const relay = createServer();
relay.on("connect", (req, clientSocket, head) => {
  const upstream = tcpConnect(PROXY_PORT, PROXY_HOST, () => {
    upstream.write(`CONNECT ${req.url} HTTP/1.1\r\nHost: ${req.url}\r\nProxy-Authorization: ${PROXY_AUTH}\r\nProxy-Connection: keep-alive\r\n\r\n`);
  });
  let buf = Buffer.alloc(0);
  const onData = (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    const idx = buf.indexOf("\r\n\r\n");
    if (idx < 0) return;
    upstream.off("data", onData);
    const statusLine = buf.slice(0, buf.indexOf("\r\n")).toString("latin1");
    if (!/ 200 /.test(statusLine)) { clientSocket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n"); upstream.end(); return; }
    clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    const rest = buf.slice(idx + 4);
    if (rest.length) clientSocket.write(rest);
    if (head?.length) upstream.write(head);
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  };
  upstream.on("data", onData);
  upstream.on("error", () => clientSocket.destroy());
  clientSocket.on("error", () => upstream.destroy());
});
await new Promise((r) => relay.listen(8899, "127.0.0.1", r));

const chrome = spawn("/home/hatch/.cache/puppeteer/chrome/linux-156.0.8078.47/chrome-linux64/chrome", [
  "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
  "--user-data-dir=/home/hatch/workspace/.chrome-cdp-redesign-a",
  "--remote-debugging-port=9431", "--window-size=390,844",
  "--proxy-server=http://127.0.0.1:8899",
  "--ignore-certificate-errors",
  "--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests",
  "about:blank",
], { stdio: "ignore" });
async function wsUrl() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch("http://127.0.0.1:9431/json/version"); const j = await r.json(); if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl; } catch { /* chờ */ }
    await sleep(200);
  }
  throw new Error("chrome CDP không lên");
}
let msgId = 0;
const pending = new Map();
let ws; let sessionId = null;
function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
}
async function evaluate(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || "eval error");
  return r.result?.value;
}
async function shot(name) {
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  writeFileSync(`${OUT}/${name}`, Buffer.from(r.data, "base64"));
  console.log("shot:", name);
}

try {
  ws = new WebSocket(await wsUrl());
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result); }
  };
  const t = await send("Target.createTarget", { url: "about:blank" });
  const att = await send("Target.attachToTarget", { targetId: t.targetId, flatten: true });
  sessionId = att.sessionId;
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

  await send("Page.navigate", { url: `${BASE}/` });
  await sleep(6000);
  // chờ lưới có thẻ
  let cards = 0;
  for (let i = 0; i < 20; i++) { cards = await evaluate(`document.querySelectorAll('.pap-card').length`); if (cards > 0) break; await sleep(700); }
  ok(cards > 0, `trang chủ có lưới thẻ (cards=${cards})`);
  const hdr = await evaluate(`(() => { const h = document.querySelector('header'); const s = document.querySelector('.hsearch input'); const cats = document.querySelectorAll('.pap-cat').length; const promo = document.querySelector('.promobar')?.textContent || ''; return { headerH: h?.offsetHeight, hasSearch: !!s, ph: s?.placeholder || '', cats, promo: promo.slice(0, 30) }; })()`);
  console.log("header:", JSON.stringify(hdr));
  ok(hdr.hasSearch, "header có ô tìm kiếm");
  ok(hdr.cats >= 4, `hàng danh mục có >=4 ô (cats=${hdr.cats})`);
  await shot(`redesign-a-live-home-390-${stamp}.png`);

  // Tìm kiếm header lọc thật: gõ "boost" -> chỉ còn thẻ boost
  await evaluate(`(() => { const inp = document.querySelector('.hsearch input'); inp.focus(); const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(inp, 'boost'); inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(1600);
  const afterSearch = await evaluate(`(() => { const titles = [...document.querySelectorAll('.pap-card h4')].map(e => e.textContent); return { n: titles.length, titles: titles.slice(0, 4) }; })()`);
  console.log("after search 'boost':", JSON.stringify(afterSearch));
  ok(afterSearch.n > 0 && afterSearch.n < cards, `tìm 'boost' lọc lưới (${cards} -> ${afterSearch.n})`);
  ok(afterSearch.titles.every((x) => /boost/i.test(x)), "kết quả tìm chỉ còn thẻ Boost");
  await shot(`redesign-a-live-search-390-${stamp}.png`);
  // xoá tìm
  await evaluate(`(() => { const inp = document.querySelector('.hsearch input'); const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(inp, ''); inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(1200);

  // Drawer mở
  await evaluate(`document.querySelector('header .iconbtn').click()`);
  await sleep(900);
  const dr = await evaluate(`(() => { const d = document.querySelector('.drawer'); const items = [...d.querySelectorAll('.ditem .dtxt b')].map(e => e.textContent); const loc = d.querySelector('.locrow')?.textContent || ''; return { open: d.classList.contains('open'), w: d.offsetWidth, items, loc: loc.replace(/\s+/g, ' ').slice(0, 40) }; })()`);
  console.log("drawer:", JSON.stringify(dr));
  ok(dr.open, "drawer mở được từ nút burger trái");
  ok(dr.items.includes("Premium") && dr.items.some((x) => /Boost/.test(x)), "drawer có nhóm Mua sắm (Premium/Boost)");
  await shot(`redesign-a-live-menu-390-${stamp}.png`);

  // Bấm Trang trí Discord trong drawer -> view decor qua hash
  await evaluate(`(() => { const a = [...document.querySelectorAll('.drawer .ditem')].find(x => (x.getAttribute('href') || '').includes('#/decor')); a?.click(); })()`);
  await sleep(3500);
  const decor = await evaluate(`(() => ({ hash: location.hash, cards: document.querySelectorAll('.pap-card').length }))()`);
  console.log("decor view:", JSON.stringify(decor));
  ok(decor.hash.includes("decor") && decor.cards > 0, `drawer -> view Trang trí chạy (cards=${decor.cards})`);

  console.log(failures === 0 ? "ALL PASS" : `${failures} FAIL`);
} finally {
  try { chrome.kill("SIGKILL"); } catch { /* đã tắt */ }
}
process.exit(failures === 0 ? 0 : 1);

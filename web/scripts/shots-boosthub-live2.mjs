/** NGHIỆM THU BOOST HUB LIVE — VÒNG 2 (sau fix nhãn "Giá từ"
 * + có PHIÊN WEB đăng nhập để thẻ review invite hiện thật):
 *  1) Trang chủ: card Boost ghim hiện "Giá từ 15.000 ₫".
 *  2) /san-pham/boost?pkg=8 đã đăng nhập: dán discord.gg/
 *     punistore -> thẻ review hiện Puni Store · 18 boost ·
 *     Level 3.
 * Cookie phiên đọc từ VPS qua SSH vào bộ nhớ tiến trình —
 * không in ra log, không ghi file ở máy này. */
import { spawn, execSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

const BASE = "https://punistore.com";
const OUT = "/home/hatch/workspace/boosthub-shots";
mkdirSync(OUT, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SESSION = execSync("ssh -i /home/hatch/.ssh/id_ed25519 -o IdentitiesOnly=yes -o UserKnownHostsFile=/home/hatch/.ssh/known_hosts root@180.93.194.31 'cat /tmp/boosthub-cookie.txt'", { encoding: "utf-8" }).trim();
if (!SESSION) throw new Error("không đọc được cookie phiên");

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
  "--user-data-dir=/home/hatch/workspace/.chrome-cdp-boosthub2",
  "--remote-debugging-port=9437", "--window-size=390,844",
  "--proxy-server=http://127.0.0.1:8899",
  "--ignore-certificate-errors",
  "--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests",
  "about:blank",
], { stdio: "ignore" });
async function wsUrl() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch("http://127.0.0.1:9437/json/version"); const j = await r.json(); if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl; } catch { /* chờ */ }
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
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Network.setCookie", { name: "activity_session", value: SESSION, url: BASE + "/", path: "/" });

  /* --- 1) TRANG CHỦ: nhãn "Giá từ" trên card Boost ghim --- */
  await send("Page.navigate", { url: `${BASE}/` });
  await sleep(5000);
  let prev = -1; let cards = 0;
  for (let i = 0; i < 24; i++) {
    cards = await evaluate(`document.querySelectorAll('.pap-card').length`);
    if (cards > 0 && cards === prev) break;
    prev = cards;
    await sleep(800);
  }
  const grid = await evaluate(`(() => {
    const arts = [...document.querySelectorAll('.pap-card')];
    const boostCards = arts.filter(a => /boost/i.test(a.textContent || ''));
    return { total: arts.length, boostCount: boostCards.length, boostText: (boostCards[0]?.textContent || '').replace(/\\s+/g, ' ').slice(0, 140) };
  })()`);
  console.log("grid:", JSON.stringify(grid));
  ok(grid.boostCount === 1, `lưới còn đúng 1 card Boost (tổng ${grid.total} thẻ)`);
  ok(/Giá từ 15\.000/.test(grid.boostText), "card Boost hiện 'Giá từ 15.000'");
  await evaluate(`(() => { const a = [...document.querySelectorAll('.pap-card')].find(x => /boost/i.test(x.textContent || '')); a?.scrollIntoView({ block: 'center' }); })()`);
  await sleep(900);
  await shot(`boosthub-home-giatud-390-${stamp}.png`);

  /* --- 2) INVITE PREVIEW đã đăng nhập --- */
  await send("Page.navigate", { url: `${BASE}/san-pham/boost?pkg=8` });
  await sleep(5000);
  let hasInput = false;
  for (let i = 0; i < 20; i++) { hasInput = await evaluate(`!!document.querySelector('input[placeholder*="discord.gg"]')`); if (hasInput) break; await sleep(700); }
  ok(hasInput, "trang boost có ô invite");
  await evaluate(`(() => { const inp = document.querySelector('input[placeholder*="discord.gg"]'); inp?.scrollIntoView({ block: 'center' }); inp?.focus(); const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(inp, 'discord.gg/punistore'); inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  let card = "";
  for (let i = 0; i < 18; i++) {
    await sleep(800);
    card = await evaluate(`(() => { const inp = document.querySelector('input[placeholder*="discord.gg"]'); const box = inp?.closest('div'); const wrap = box?.parentElement; return (wrap?.textContent || '').replace(/\\s+/g, ' '); })()`);
    if (/Puni Store/.test(card) && /Level 3/.test(card)) break;
  }
  console.log("card:", card.slice(0, 320));
  ok(/Puni Store/.test(card), "thẻ review hiện tên server Puni Store");
  ok(/Level 3/.test(card), "thẻ review hiện Level 3");
  ok(/18 boost/.test(card), "thẻ review hiện 18 boost hiện tại");
  await evaluate(`(() => { const inp = document.querySelector('input[placeholder*="discord.gg"]'); inp?.scrollIntoView({ block: 'center' }); })()`);
  await sleep(700);
  await shot(`boosthub-invite-card-390-${stamp}.png`);

  console.log(failures === 0 ? "ALL PASS" : `${failures} FAIL`);
} finally {
  try { chrome.kill("SIGKILL"); } catch { /* đã tắt */ }
  try { relay.close(); } catch { /* đã tắt */ }
}
process.exit(failures === 0 ? 0 : 1);

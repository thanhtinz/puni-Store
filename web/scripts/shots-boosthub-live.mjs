/** NGHIỆM THU BOOST HUB LIVE (Tín lệnh 2026-12-03 13:36):
 *  1) Trang chủ 390px: lưới còn ĐÚNG 1 card Boost (ghim) trỏ
 *     /san-pham/boost, không còn card boost-<id> lẻ.
 *  2) /san-pham/boost?pkg=8 (= gói 3 tháng × 14 boost chọn sẵn
 *     qua link cũ): readout "14 Boost" + giá 242.000đ, segment
 *     3 tháng đang chọn.
 *  3) Dán link discord.gg/punistore vào ô invite -> thẻ review
 *     server hiện (Puni Store, Level 3). */
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

const BASE = "https://punistore.com";
const OUT = "/home/hatch/workspace/boosthub-shots";
mkdirSync(OUT, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
let failures = 0;
const ok = (cond, label) => { console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  "--user-data-dir=/home/hatch/workspace/.chrome-cdp-boosthub",
  "--remote-debugging-port=9435", "--window-size=390,844",
  "--proxy-server=http://127.0.0.1:8899",
  "--ignore-certificate-errors",
  "--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests",
  "about:blank",
], { stdio: "ignore" });
async function wsUrl() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch("http://127.0.0.1:9435/json/version"); const j = await r.json(); if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl; } catch { /* chờ */ }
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

  /* --- 1) TRANG CHỦ: đúng 1 card Boost ghim --- */
  await send("Page.navigate", { url: `${BASE}/` });
  await sleep(6000);
  let cards = 0;
  for (let i = 0; i < 20; i++) { cards = await evaluate(`document.querySelectorAll('.pap-card').length`); if (cards > 0) break; await sleep(700); }
  ok(cards > 0, `trang chủ có lưới thẻ (cards=${cards})`);
  const grid = await evaluate(`(() => {
    const arts = [...document.querySelectorAll('.pap-card')];
    const boostCards = arts.filter(a => /boost/i.test(a.textContent || ''));
    return {
      total: arts.length,
      boostCount: boostCards.length,
      boostText: boostCards.map(a => (a.textContent || '').replace(/\\s+/g, ' ').slice(0, 120)),
    };
  })()`);
  console.log("grid:", JSON.stringify(grid));
  ok(grid.boostCount === 1, `lưới còn đúng 1 card Boost (boostCount=${grid.boostCount})`);
  ok(/GHIM/.test(grid.boostText[0] || ""), "card Boost có tag GHIM");
  ok(/Giá từ/.test(grid.boostText[0] || ""), "card Boost hiện 'Giá từ'");
  await evaluate(`(() => { const a = [...document.querySelectorAll('.pap-card')].find(x => /boost/i.test(x.textContent || '')); a?.scrollIntoView({ block: 'center' }); })()`);
  await sleep(900);
  await shot(`boosthub-home-grid-390-${stamp}.png`);

  /* --- 2) TRANG BOOST ?pkg=8: 3 tháng × 14 boost, 242.000đ --- */
  await send("Page.navigate", { url: `${BASE}/san-pham/boost?pkg=8` });
  await sleep(5000);
  let hasSlider = false;
  for (let i = 0; i < 20; i++) { hasSlider = await evaluate(`!!document.querySelector('input[type="range"]')`); if (hasSlider) break; await sleep(700); }
  ok(hasSlider, "trang boost có thanh kéo (input range)");
  const hub = await evaluate(`(() => {
    const body = document.body.textContent.replace(/\\s+/g, ' ');
    const slider = document.querySelector('input[type="range"]');
    const segBtns = [...document.querySelectorAll('button')].filter(b => /tháng/.test(b.textContent || '')).map(b => ({ txt: b.textContent.trim(), bg: getComputedStyle(b).backgroundColor }));
    return { has14: body.includes('14 Boost'), hasPrice: body.includes('242.000'), sliderVal: slider?.value, sliderMax: slider?.max, segBtns, oos: body.includes('Tạm hết hàng') };
  })()`);
  console.log("hub:", JSON.stringify(hub));
  ok(hub.has14, "readout hiện 14 Boost (mốc chọn sẵn từ ?pkg=8)");
  ok(hub.hasPrice, "giá hiện 242.000đ (3 tháng × 14 boost)");
  ok(hub.sliderVal === "2" && hub.sliderMax === "4", `slider snap đúng mốc index 2/4 (val=${hub.sliderVal}, max=${hub.sliderMax})`);
  await evaluate(`window.scrollTo(0, 0)`);
  await sleep(600);
  await shot(`boosthub-detail-14-3thang-390-${stamp}.png`);

  /* --- 3) INVITE PREVIEW: discord.gg/punistore --- */
  await evaluate(`(() => { const inp = document.querySelector('input[placeholder*="discord.gg"]'); inp?.scrollIntoView({ block: 'center' }); inp?.focus(); const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; setter.call(inp, 'discord.gg/punistore'); inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  let preview = "";
  for (let i = 0; i < 16; i++) {
    await sleep(800);
    preview = await evaluate(`(() => { const inp = document.querySelector('input[placeholder*="discord.gg"]'); let el = inp; for (let k = 0; k < 6 && el; k++) el = el.parentElement; return (el?.textContent || '').replace(/\\s+/g, ' '); })()`);
    if (/Puni Store/.test(preview) && /Level 3/.test(preview)) break;
  }
  console.log("preview:", preview.slice(0, 300));
  ok(/Puni Store/.test(preview), "thẻ review hiện tên server Puni Store");
  ok(/Level 3/.test(preview), "thẻ review hiện Level 3");
  ok(/18/.test(preview), "thẻ review hiện 18 boost hiện tại");
  await shot(`boosthub-invite-preview-390-${stamp}.png`);

  console.log(failures === 0 ? "ALL PASS" : `${failures} FAIL`);
} finally {
  try { chrome.kill("SIGKILL"); } catch { /* đã tắt */ }
  try { relay.close(); } catch { /* đã tắt */ }
}
process.exit(failures === 0 ? 0 : 1);

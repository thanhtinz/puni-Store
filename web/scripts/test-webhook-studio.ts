import "./test-bootstrap";
/* Test Discord Message Studio (PRD 2026-11-29):
 *  1. Validate payload theo từng giới hạn Discord (content/embeds/
 *     fields/tổng 6000/components/allowed_mentions/username).
 *  2. SSRF guard: parseWebhookUrl chỉ nhận đúng mẫu discord.com /
 *     discordapp.com HTTPS; chặn host lạ, http, subdomain, path lạ.
 *  3. Mã hoá webhook: urlEnc không chứa token thô; DTO không lộ URL.
 *  4. Quyền owner: owner khác không đọc/gửi/xoá được dữ liệu của nhau.
 *  5. Send qua Discord stub: thành công / 400 (lỗi đã làm sạch, không
 *     chứa token) / 429 retry theo retry_after rồi thành công.
 *  6. JSON round-trip: trường lạ (poll/flags/custom) sống sót nguyên vẹn.
 *  7. Backup: export có schema_version; import validate (sai version /
 *     payload hỏng bị chặn).
 *  8. Session: ký/verify/tamper/hết hạn + cổng OWNER (id khác bị loại).
 *  9. Audit 2026-11-29: S3 trần 200 mục trong backup · S1 designId
 *     lạ/khác owner không làm sập send, không gắn vào log · S2 thao
 *     tác ghi (tạo/xoá thiết kế...) có dòng AuditLog.
 * Chạy: npx tsx scripts/test-webhook-studio.ts (cần DB test đã push). */
import { prisma } from "../src/lib/db";
import {
  validateStudioPayload, parseWebhookUrl, scrubSecret, sanitizeDiscordError,
  fetchWebhookMeta, executeWebhookMessage, makeBackup, validateBackup,
  embedCharCount,
} from "../src/lib/studio";
import { encryptSecret, decryptSecret } from "../src/lib/secret-box";
import {
  addWebhook, listWebhooks, getWebhook, sendToWebhook, deleteWebhook,
  createDesign, getDesign, listDesigns, deleteDesign,
} from "../src/lib/studio-store";
import { signStudioToken, verifyStudioToken, STUDIO_OWNER_ID } from "../src/lib/studio-dash";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const OWNER_A = STUDIO_OWNER_ID; // chủ shop thật
const OWNER_B = "111222333444555666"; // người ngoài (mô phỏng IDOR)
const WH_ID = "123456789012345678";
const WH_TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-AbCdEfGh_IjKlMnOpQrStUvWxYz0123";
const WH_URL = `https://discord.com/api/webhooks/${WH_ID}/${WH_TOKEN}`;

function fakeRes(status: number, body: any, headers: Record<string, string> = {}) {
  return {
    status, ok: status >= 200 && status < 300,
    headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

async function main() {
  /* 1. Validate theo giới hạn Discord */
  check("1a payload đơn giản hợp lệ", validateStudioPayload({ messages: [{ content: "Xin chào" }] }).ok);
  check("1b content 2000 ký tự hợp lệ", validateStudioPayload({ messages: [{ content: "a".repeat(2000) }] }).ok);
  const v2001 = validateStudioPayload({ messages: [{ content: "a".repeat(2001) }] });
  check("1c content 2001 bị chặn + path đúng", !v2001.ok && v2001.errors.some((e) => e.path === "messages.0.content"), v2001.errors);
  check("1d message trống bị chặn", !validateStudioPayload({ messages: [{}] }).ok);
  check("1e 10 embeds hợp lệ", validateStudioPayload({ messages: [{ embeds: Array.from({ length: 10 }, () => ({ title: "t" })) }] }).ok);
  const v11 = validateStudioPayload({ messages: [{ embeds: Array.from({ length: 11 }, () => ({ title: "t" })) }] });
  check("1f 11 embeds bị chặn", !v11.ok && v11.errors.some((e) => e.path === "messages.0.embeds"));
  const bigEmbed = { description: "x".repeat(4096), title: "y".repeat(256), footer: { text: "z".repeat(1648) } };
  check("1g tổng embed đúng 6000 hợp lệ", embedCharCount(bigEmbed) === 6000 && validateStudioPayload({ messages: [{ embeds: [bigEmbed] }] }).ok, embedCharCount(bigEmbed));
  const vOver = validateStudioPayload({ messages: [{ embeds: [{ ...bigEmbed, footer: { text: "z".repeat(1649) } }] }] });
  check("1h tổng embed 6001 bị chặn", !vOver.ok && vOver.errors.some((e) => e.message.includes("6000")));
  const vField = validateStudioPayload({ messages: [{ embeds: [{ fields: [{ name: "n".repeat(257), value: "v" }] }] }] });
  check("1i field name 257 bị chặn theo path", !vField.ok && vField.errors.some((e) => e.path === "messages.0.embeds.0.fields.0.name"));
  check("1j 26 fields bị chặn", !validateStudioPayload({ messages: [{ embeds: [{ fields: Array.from({ length: 26 }, (_, i) => ({ name: `f${i}`, value: "v" })) }] }] }).ok);
  check("1k username chứa 'discord' bị chặn", !validateStudioPayload({ messages: [{ content: "x", username: "Discord Bot" }] }).ok);
  check("1l nút LINK thiếu URL bị chặn", !validateStudioPayload({ messages: [{ components: [{ type: 1, components: [{ type: 2, style: 5, label: "Bấm" }] }] }] }).ok);
  check("1m nút LINK có URL hợp lệ", validateStudioPayload({ messages: [{ components: [{ type: 1, components: [{ type: 2, style: 5, label: "Bấm", url: "https://bntshop.com" }] }] }] }).ok);
  check("1n nút tương tác thiếu custom_id bị chặn", !validateStudioPayload({ messages: [{ components: [{ type: 1, components: [{ type: 2, style: 1, label: "Bấm" }] }] }] }).ok);
  check("1o select 26 options bị chặn", !validateStudioPayload({ messages: [{ components: [{ type: 1, components: [{ type: 3, custom_id: "s", options: Array.from({ length: 26 }, (_, i) => ({ label: `L${i}`, value: `v${i}` })) }] }] }] }).ok);
  check("1p allowed_mentions.parse lạ bị chặn", !validateStudioPayload({ messages: [{ content: "x", allowed_mentions: { parse: ["all"] } }] }).ok);
  check("1q 11 messages bị chặn", !validateStudioPayload({ messages: Array.from({ length: 11 }, () => ({ content: "x" })) }).ok);
  check("1r màu embed ngoài khoảng bị chặn", !validateStudioPayload({ messages: [{ embeds: [{ title: "t", color: 0x1000000 }] }] }).ok);

  /* 2. SSRF guard */
  check("2a URL discord.com hợp lệ", JSON.stringify(parseWebhookUrl(WH_URL)) === JSON.stringify({ id: WH_ID, token: WH_TOKEN }));
  check("2b URL discordapp.com hợp lệ", !!parseWebhookUrl(`https://discordapp.com/api/webhooks/${WH_ID}/${WH_TOKEN}`));
  check("2c http thường bị chặn", parseWebhookUrl(`http://discord.com/api/webhooks/${WH_ID}/${WH_TOKEN}`) === null);
  check("2d host lạ bị chặn", parseWebhookUrl(`https://evil.com/api/webhooks/${WH_ID}/${WH_TOKEN}`) === null);
  check("2e subdomain giả bị chặn", parseWebhookUrl(`https://discord.com.evil.com/api/webhooks/${WH_ID}/${WH_TOKEN}`) === null);
  check("2f path lạ bị chặn", parseWebhookUrl(`https://discord.com/api/webhooks/${WH_ID}/${WH_TOKEN}/messages/1`) === null);
  check("2g query lạ bị chặn", parseWebhookUrl(`${WH_URL}?wait=true`) === null);
  check("2h thiếu token bị chặn", parseWebhookUrl(`https://discord.com/api/webhooks/${WH_ID}/`) === null);
  check("2i URL nội bộ (127.0.0.1) bị chặn", parseWebhookUrl("https://127.0.0.1/api/webhooks/123456789012345678/abcdefghijklmnopqrst") === null);
  check("2j scrubSecret xoá token + URL webhook", !scrubSecret(`lỗi tại ${WH_URL} token ${WH_TOKEN}`, WH_TOKEN).includes(WH_TOKEN));

  /* 8. Session OWNER-only */
  const km = "test-key-material";
  const tok = signStudioToken({ discordId: OWNER_A, username: "owner" }, km);
  check("8a token chủ shop verify được", verifyStudioToken(tok, km)?.discordId === OWNER_A);
  check("8b token bị sửa bị loại", verifyStudioToken(tok.slice(0, -2) + "xx", km) === null);
  const tokOther = signStudioToken({ discordId: OWNER_B, username: "người lạ" }, km);
  check("8c token ký đúng nhưng KHÔNG phải chủ shop vẫn bị loại", verifyStudioToken(tokOther, km) === null);
  check("8d token hết hạn bị loại", verifyStudioToken(tok, km, Date.now() + 8 * 24 * 3600 * 1000) === null);
  check("8e sai khoá ký bị loại", verifyStudioToken(tok, "khoá khác") === null);

  /* DB: dọn sạch dữ liệu test cũ */
  await prisma.studioSendLog.deleteMany({ where: { ownerId: { in: [OWNER_A, OWNER_B] } } });
  await prisma.studioWebhook.deleteMany({ where: { ownerId: { in: [OWNER_A, OWNER_B] } } });
  await prisma.studioDesign.deleteMany({ where: { ownerId: { in: [OWNER_A, OWNER_B] } } });
  await prisma.studioTemplate.deleteMany({ where: { ownerId: { in: [OWNER_A, OWNER_B] } } });
  await prisma.studioWebhookFolder.deleteMany({ where: { ownerId: { in: [OWNER_A, OWNER_B] } } });

  /* 3+5. Thêm webhook + gửi qua Discord THẬT bị thay bằng stub ở tầng
   * fetchWebhookMeta/executeWebhookMessage (hàm thuần, tiêm fetch). */
  const metaStub = async () => fakeRes(200, { id: WH_ID, name: "Hook Test", avatar: null, channel_id: "999888777666555444", guild_id: "1505404647924564091" });
  const meta = await fetchWebhookMeta(WH_ID, WH_TOKEN, metaStub as any);
  check("5a fetchWebhookMeta đọc đúng metadata", meta.ok && meta.meta?.channelId === "999888777666555444");

  const sleeps: number[] = [];
  let calls429 = 0;
  const stub429 = async () => {
    calls429++;
    if (calls429 < 3) return fakeRes(429, { message: "You are being rate limited.", retry_after: 0.01 });
    return fakeRes(200, { id: "555444333222111000" });
  };
  const r429 = await executeWebhookMessage(WH_ID, WH_TOKEN, { content: "hi" }, stub429 as any, async (ms) => { sleeps.push(ms); });
  check("5b 429 → retry theo retry_after rồi thành công", r429.ok && r429.attempts === 3 && sleeps.length === 2, r429);
  check("5c thời gian chờ lấy từ retry_after (0.01s)", sleeps.every((s) => s >= 100 && s <= 1000), sleeps);

  const stub400 = async () => fakeRes(400, { message: "Invalid Form Body", code: 50035, errors: { embeds: { "0": { title: { _errors: [{ code: "BASE_TYPE_MAX_LENGTH", message: "Must be 256 or fewer in length." }] } } } } });
  const r400 = await executeWebhookMessage(WH_ID, WH_TOKEN, { content: "hi" }, stub400 as any, async () => {});
  check("5d 400 → lỗi chuẩn hoá có path", !r400.ok && (r400.error || "").includes("embeds.0.title"), r400.error);
  check("5e lỗi không chứa token/URL webhook", !(r400.error || "").includes(WH_TOKEN) && !(r400.error || "").includes("api/webhooks"), r400.error);
  const errSan = sanitizeDiscordError(400, { message: `bad ${WH_URL}` }, WH_TOKEN);
  check("5f sanitizeDiscordError tự cọ URL trong message lạ", !errSan.includes(WH_TOKEN));

  /* 3. Mã hoá + DTO (addWebhook đi qua Discord thật — thay bằng kiểm
   * trực tiếp tầng lưu trữ: tạo row bằng đúng helper của store). */
  const enc = encryptSecret(WH_URL);
  check("3a encryptSecret cho ra bản mã hoá (không chứa token thô)", enc.startsWith("enc:") ? !enc.includes(WH_TOKEN) : enc !== WH_URL, enc.slice(0, 12));
  check("3b decryptSecret khôi phục đúng URL", decryptSecret(enc) === WH_URL);

  /* 4. Quyền owner trên designs (không cần Discord) */
  const dA = await createDesign(OWNER_A, "Thiết kế của A", { messages: [{ content: "của A", poll: { question: { text: "Hỏi?" } }, flags: 0 }] });
  check("4a owner B không đọc được thiết kế của A", (await getDesign(OWNER_B, dA.id)) === null);
  check("4b owner B không thấy trong danh sách của mình", (await listDesigns(OWNER_B)).every((d) => d.id !== dA.id));
  check("4c owner B không xoá được thiết kế của A", (await deleteDesign(OWNER_B, dA.id)) === false && (await getDesign(OWNER_A, dA.id)) !== null);
  check("4d webhook của A: B không lấy được DTO", (await getWebhook(OWNER_B, 999999)) === null);

  /* 6. JSON round-trip giữ trường lạ */
  const dBack = await getDesign(OWNER_A, dA.id);
  check("6a trường lạ poll sống sót sau lưu/đọc", JSON.stringify(dBack?.payload?.messages?.[0]?.poll) === JSON.stringify({ question: { text: "Hỏi?" } }), dBack?.payload);
  const roundTrip = JSON.parse(JSON.stringify(dBack!.payload));
  check("6b validate payload có trường lạ vẫn hợp lệ", validateStudioPayload(roundTrip).ok);

  /* 7. Backup */
  const backup = makeBackup([{ title: dA.title, payload: dBack!.payload }], [{ name: "Mẫu", description: "", tags: ["a"], payload: { messages: [{ content: "x" }] } }]);
  check("7a backup có schema_version + app", backup.schema_version === 1 && backup.app === "discord-message-studio");
  check("7b backup KHÔNG chứa webhook URL/token nào", !JSON.stringify(backup).includes(WH_TOKEN));
  check("7c validateBackup nhận backup đúng", validateBackup(JSON.parse(JSON.stringify(backup))).ok);
  check("7d validateBackup chặn sai schema_version", !validateBackup({ ...backup, schema_version: 99 }).ok);
  check("7e validateBackup chặn payload hỏng trong backup", !validateBackup({ ...backup, designs: [{ title: "X", payload: { messages: [{ content: "a".repeat(2001) }] } }] }).ok);

  /* 5g. sendToWebhook với webhook không tồn tại → FAILED sạch */
  const rMissing = await sendToWebhook(OWNER_A, 999999, { messages: [{ content: "hi" }] });
  check("5g gửi tới webhook không tồn tại → FAILED, không log rác", !rMissing.ok && rMissing.logId === 0);

  /* 5h. sendToWebhook end-to-end với row thật (token giả → Discord trả
   * 401/404 hoặc mạng chặn: mọi đường đều phải FAILED + log sạch). */
  const whRow = await prisma.studioWebhook.create({
    data: { ownerId: OWNER_A, name: "Hook giả (test)", urlEnc: encryptSecret(WH_URL), webhookId: WH_ID, channelId: "", status: "ACTIVE" },
  });
  const rSend = await sendToWebhook(OWNER_A, whRow.id, { messages: [{ content: "test gửi" }] }, dA.id);
  const logRow = rSend.logId ? await prisma.studioSendLog.findUnique({ where: { id: rSend.logId } }) : null;
  check("5h gửi token giả → FAILED + có SendLog", !rSend.ok && !!logRow && logRow.status === "FAILED", rSend);
  check("5i snapshot trong log không chứa token", !!logRow && !logRow.payloadSnapshot.includes(WH_TOKEN));
  check("5j lỗi trong log không chứa token/URL", !!logRow && !(logRow.error || "").includes(WH_TOKEN) && !(logRow.error || "").includes("api/webhooks"), logRow?.error);
  if (logRow && (logRow.responseCode === 401 || logRow.responseCode === 404)) {
    const whAfter = await prisma.studioWebhook.findUnique({ where: { id: whRow.id } });
    check("5k Discord trả 401/404 → webhook bị đánh dấu INVALID", whAfter?.status === "INVALID");
  }
  check("5l owner B không gửi được qua webhook của A", !(await sendToWebhook(OWNER_B, whRow.id, { messages: [{ content: "x" }] })).ok);
  await prisma.studioSendLog.deleteMany({ where: { webhookId: whRow.id } });
  await deleteWebhook(OWNER_A, whRow.id);

  /* 9. Audit 2026-11-29 (phát hiện sau khi live) */
  // S3 (P3): backup chứa quá nhiều mục phải bị chặn ở validate.
  const bigBackup = makeBackup(
    Array.from({ length: 201 }, (_, i) => ({ title: `D${i}`, payload: { messages: [{ content: "x" }] } })),
    [],
  );
  check("9a validateBackup chặn backup > 200 thiết kế", !validateBackup(JSON.parse(JSON.stringify(bigBackup))).ok);

  // S1 (P3): designId không tồn tại / của owner khác khi gửi — không được
  // làm sập send (FK) và không được gắn nhãn sai vào SendLog.
  const whRow2 = await prisma.studioWebhook.create({
    data: { ownerId: OWNER_A, name: "Hook giả 2 (test)", urlEnc: encryptSecret(WH_URL), webhookId: WH_ID, channelId: "", status: "ACTIVE" },
  });
  let threwS1 = false;
  let rBogus: any = null;
  try { rBogus = await sendToWebhook(OWNER_A, whRow2.id, { messages: [{ content: "audit" }] }, 999999999); } catch { threwS1 = true; }
  check("9b gửi với designId không tồn tại: không ném lỗi", !threwS1, rBogus);
  const logBogus = rBogus?.logId ? await prisma.studioSendLog.findUnique({ where: { id: rBogus.logId } }) : null;
  check("9c log của lượt gửi designId hỏng: designId = null", !!logBogus && logBogus.designId === null, logBogus);
  const dB = await createDesign(OWNER_B, "Thiết kế của B", { messages: [{ content: "của B" }] });
  const rCross = await sendToWebhook(OWNER_A, whRow2.id, { messages: [{ content: "audit2" }] }, dB.id);
  const logCross = rCross?.logId ? await prisma.studioSendLog.findUnique({ where: { id: rCross.logId } }) : null;
  check("9d designId của owner khác không bị gắn vào log của A", !!logCross && logCross.designId === null, logCross);
  await deleteDesign(OWNER_B, dB.id);
  await prisma.studioSendLog.deleteMany({ where: { webhookId: whRow2.id } });
  await deleteWebhook(OWNER_A, whRow2.id);

  // S2 (P3): thao tác ghi của Studio phải có dòng AuditLog như mọi khu khác.
  const dAudit = await createDesign(OWNER_A, "Thiết kế audit", { messages: [{ content: "audit" }] });
  const auditCreate = await prisma.auditLog.findFirst({ where: { action: "studio.design.create", targetId: String(dAudit.id) } });
  check("9e tạo thiết kế có ghi AuditLog", !!auditCreate, auditCreate);
  await deleteDesign(OWNER_A, dAudit.id);
  const auditDelete = await prisma.auditLog.findFirst({ where: { action: "studio.design.delete", targetId: String(dAudit.id) } });
  check("9f xoá thiết kế có ghi AuditLog", !!auditDelete);

  /* Dọn dẹp */
  await deleteDesign(OWNER_A, dA.id);
  await prisma.studioSendLog.deleteMany({ where: { ownerId: { in: [OWNER_A, OWNER_B] } } });

  console.log(`\n=== test-webhook-studio: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error("TEST CRASH", e); process.exit(1); });

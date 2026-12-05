import "./test-bootstrap";
/** Test hệ lệnh tương tác GIF (src/lib/discord-reactions.ts):
 *  bảng 69 reaction + cụm từ tiếng Việt, parser lệnh prefix,
 *  chọn loại câu (tag/solo/self/bot), cooldown, gọi API (mock). */
import {
  REACTIONS, REACTION_NAMES, DEFAULT_REACTION_PREFIX, REACTION_COOLDOWN_MS,
  normalizeReactionPrefix, parseReactionCommand, reactionKind, reactionText,
  reactionCooldownRemaining, markReactionUsed, resetReactionCooldowns, fetchReactionGif,
} from "../src/lib/discord-reactions";

let pass = 0, fail = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log(`PASS ${label}`); }
  else { fail++; console.log(`FAIL ${label}\n  expected: ${e}\n  actual:   ${a}`); }
}
function ok(cond: boolean, label: string) {
  if (cond) { pass++; console.log(`PASS ${label}`); } else { fail++; console.log(`FAIL ${label}`); }
}

/* ---- 1. Bảng reaction: đủ đúng 69 tên theo danh sách của Tín ---- */
const TIN_LIST = [
  "airkiss", "angrystare", "bite", "bleh", "blush", "brofist", "celebrate", "cheers", "clap",
  "confused", "cool", "cry", "cuddle", "dance", "drool", "evillaugh", "facepalm", "handhold",
  "happy", "headbang", "hug", "huh", "kiss", "laugh", "lick", "love", "mad", "nervous", "no",
  "nom", "nosebleed", "nuzzle", "nyah", "pat", "peek", "pinch", "poke", "pout", "punch", "roll",
  "run", "sad", "scared", "shout", "shrug", "shy", "sigh", "sip", "slap", "sleep", "slowclap",
  "smack", "smile", "smug", "sneeze", "sorry", "stare", "stop", "surprised", "sweat", "thumbsup",
  "tickle", "tired", "wave", "wink", "woah", "yawn", "yay", "yes",
];
eq(TIN_LIST.length, 69, "danh sách gốc của Tín có 69 reaction");
eq([...REACTION_NAMES].sort(), [...TIN_LIST].sort(), "bảng REACTIONS khớp đúng 69 tên của Tín (không thừa/thiếu)");

/* ---- 2. Mỗi reaction đủ 4 trường, mẫu câu đúng quy ước ---- */
for (const name of TIN_LIST) {
  const d = REACTIONS[name];
  ok(!!d && d.tag.includes("{sender}") && d.tag.includes("{target}"), `${name}: câu tag có {sender}+{target}`);
  ok(!!d && d.solo.includes("{sender}") && d.solo.length > 10, `${name}: câu solo có {sender}`);
  ok(!!d && d.self.includes("{sender}") && d.self.length > 10, `${name}: câu self có {sender}`);
  ok(!!d && d.verb.length >= 2, `${name}: có verb cho câu tag bot`);
}
// Cụm mẫu chốt theo đặc tả gốc.
eq(REACTIONS.kiss.tag, "{sender} đã gửi nụ hôn đến {target} 💋", "kiss: cụm tag đúng mẫu đặc tả");
eq(REACTIONS.kiss.solo, "{sender} vừa hôn vào không khí kìa, mau chóng kiếm một người để hôn đi 💋", "kiss: câu solo đúng mẫu đặc tả");
ok(REACTIONS.hug.tag.startsWith("{sender} đã ôm {target}"), "hug: cụm tag riêng");
ok(REACTIONS.slap.tag.startsWith("{sender} đã tát {target}"), "slap: cụm tag riêng");
ok(REACTIONS.pat.tag.startsWith("{sender} đã xoa đầu {target}"), "pat: cụm tag riêng");

/* ---- 3. Parser lệnh prefix ---- */
eq(parseReactionCommand("pkiss <@111>", "p"), { reaction: "kiss", targetId: "111" }, "parse: pkiss @user");
eq(parseReactionCommand("pkiss", "p"), { reaction: "kiss", targetId: null }, "parse: pkiss không tag");
eq(parseReactionCommand("pkiss <@!222>", "p"), { reaction: "kiss", targetId: "222" }, "parse: mention dạng <@!id>");
eq(parseReactionCommand("pkiss<@333>", "p"), { reaction: "kiss", targetId: "333" }, "parse: mention dính liền tên lệnh");
eq(parseReactionCommand("PKISS <@111>", "p"), { reaction: "kiss", targetId: "111" }, "parse: không phân biệt hoa thường");
eq(parseReactionCommand("  phug   <@444>  ", "p"), { reaction: "hug", targetId: "444" }, "parse: thừa khoảng trắng");
eq(parseReactionCommand("pkiss <@&555>", "p"), { reaction: "kiss", targetId: null }, "parse: mention ROLE không tính là tag người");
eq(parseReactionCommand("pkiss <@111> <@222>", "p")?.targetId, "111", "parse: nhiều mention lấy người đầu tiên");
eq(parseReactionCommand("hello", "p"), null, "parse: tin thường không khớp");
eq(parseReactionCommand("p", "p"), null, "parse: chỉ có prefix");
eq(parseReactionCommand("pkissme", "p"), null, "parse: tên lạ kissme bị bỏ qua");
eq(parseReactionCommand("pfly <@111>", "p"), null, "parse: reaction không tồn tại bị bỏ qua im lặng");
eq(parseReactionCommand("pat on the back", "p"), null, "parse: câu thường bắt đầu bằng 'pat' (thiếu prefix) không khớp");
eq(parseReactionCommand("", "p"), null, "parse: tin rỗng");
eq(parseReactionCommand("!kiss <@111>", "!"), { reaction: "kiss", targetId: "111" }, "parse: prefix tuỳ chỉnh '!'");
eq(parseReactionCommand("pkiss <@111>", "!"), null, "parse: sai prefix thì không khớp");

/* ---- 4. Chuẩn hoá prefix ---- */
eq(normalizeReactionPrefix(""), "p", "prefix: trống → mặc định p");
eq(normalizeReactionPrefix(undefined), "p", "prefix: undefined → mặc định p");
eq(normalizeReactionPrefix("!"), "!", "prefix: '!' giữ nguyên");
eq(normalizeReactionPrefix(" puni "), "p", "prefix: quá 3 ký tự → mặc định p");
eq(normalizeReactionPrefix("a b"), "p", "prefix: chứa khoảng trắng → mặc định p");
eq(DEFAULT_REACTION_PREFIX, "p", "prefix mặc định là 'p'");

/* ---- 5. Chọn loại câu + dựng câu ---- */
eq(reactionKind("1", null, "9"), "solo", "kind: không tag → solo");
eq(reactionKind("1", "1", "9"), "self", "kind: tag chính mình → self");
eq(reactionKind("1", "9", "9"), "bot", "kind: tag bot → bot");
eq(reactionKind("1", "2", "9"), "tag", "kind: tag người khác → tag");
eq(reactionText("kiss", "tag", { sender: "<@1>", target: "<@2>" }), "<@1> đã gửi nụ hôn đến <@2> 💋", "text: kiss tag thay mention đúng");
eq(reactionText("kiss", "solo", { sender: "<@1>" }), "<@1> vừa hôn vào không khí kìa, mau chóng kiếm một người để hôn đi 💋", "text: kiss solo đúng mẫu");
ok(reactionText("kiss", "self", { sender: "<@1>" }).includes("<@1>"), "text: kiss self có người gửi");
const botLine = reactionText("slap", "bot", { sender: "<@1>", target: "<@9>", botName: "Puni" });
ok(botLine.includes("<@1>") && botLine.includes("tát") && botLine.includes("Puni"), "text: câu tag bot có verb + tên bot");
eq(reactionText("khongco", "solo", { sender: "<@1>" }), "", "text: reaction lạ → rỗng");

/* ---- 6. Cooldown ---- */
ok(REACTION_COOLDOWN_MS >= 3000 && REACTION_COOLDOWN_MS <= 5000, "cooldown trong khoảng 3–5 giây");
resetReactionCooldowns();
eq(reactionCooldownRemaining("u1", 1000), 0, "cooldown: chưa dùng → 0");
markReactionUsed("u1", 1000);
const remain = reactionCooldownRemaining("u1", 2000);
ok(remain > 0 && remain <= REACTION_COOLDOWN_MS, "cooldown: vừa dùng → còn chờ > 0");
eq(reactionCooldownRemaining("u1", 1000 + REACTION_COOLDOWN_MS), 0, "cooldown: hết hạn → 0");
eq(reactionCooldownRemaining("u2", 2000), 0, "cooldown: người khác không bị ảnh hưởng");
resetReactionCooldowns();
eq(reactionCooldownRemaining("u1", 2000), 0, "cooldown: reset xoá sạch");

/* ---- 7. Gọi API (mock fetch) ---- */
async function main() {
  const okFetch = async (url: string) => {
    ok(String(url).includes("api.otakugifs.xyz/gif?reaction=hug&format=json"), "api: URL gọi đúng endpoint + format=json");
    return { ok: true, json: async () => ({ url: "https://cdn.otakugifs.xyz/gifs/hug/abc.gif" }) };
  };
  eq(await fetchReactionGif("hug", okFetch as any), "https://cdn.otakugifs.xyz/gifs/hug/abc.gif", "api: trả URL GIF");
  const http500 = async () => ({ ok: false, json: async () => ({}) });
  eq(await fetchReactionGif("hug", http500 as any), null, "api: HTTP lỗi → null");
  const badJson = async () => ({ ok: true, json: async () => ({ nope: 1 }) });
  eq(await fetchReactionGif("hug", badJson as any), null, "api: JSON không có url → null");
  const throwing = async () => { throw new Error("network down"); };
  eq(await fetchReactionGif("hug", throwing as any), null, "api: lỗi mạng → null (không crash)");
  let called = false;
  const spy = async () => { called = true; return { ok: true, json: async () => ({ url: "x" }) }; };
  eq(await fetchReactionGif("khongco", spy as any), null, "api: reaction lạ → null");
  eq(called, false, "api: reaction lạ → không gọi mạng");

  console.log(`\n== test-discord-reactions: ${pass} PASS, ${fail} FAIL ==`);
  process.exit(fail ? 1 : 0);
}
void main();

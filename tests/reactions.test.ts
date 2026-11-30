// Test HỆ LỆNH TƯƠNG TÁC GIF (port từ bot cũ discord-reactions).
// Chạy: npm run test:reactions
// Chứng minh: (1) bảng đủ 69 reaction như bản cũ; (2) parser prefix
// đúng mẫu (tag/solo/hoa thường/mention), KHÔNG nuốt lệnh giveaway
// họ "p" (pga...), prefix hỏng lùi về "p"; (3) chọn loại câu
// tag/solo/self/bot + câu chữ kiss khớp nguyên văn bản cũ; (4)
// cooldown 4s dùng chung; (5) fetch GIF: API ok -> URL, lỗi -> null,
// (5b) chống trùng GIF liên tiếp: trùng URL vừa dùng -> fetch lại;
// (6) khung lệnh /reaction đúng đăng ký bản cũ (option reaction
// autocomplete bắt buộc + option user tuỳ chọn).
import * as assert from "assert";
import {
  BOT_SHORT_NAME,
  REACTIONS,
  REACTION_NAMES,
  fetchReactionGif,
  markReactionUsed,
  normalizeReactionPrefix,
  parseReactionCommand,
  reactionCooldownRemaining,
  reactionKind,
  reactionText,
  REACTION_GIF_MAX_FETCHES,
  resetLastReactionGifs,
  resetReactionCooldowns,
} from "../src/lib/reactions-core";
import { buildReactionCommand } from "../src/lib/reactions";

async function main(): Promise<void> {
  /* (1) Bảng reaction đủ 69 như bản cũ */
  assert.strictEqual(REACTION_NAMES.length, 69, `phải đủ 69 reaction, đang có ${REACTION_NAMES.length}`);
  for (const name of ["kiss", "hug", "slap", "pat", "poke", "airkiss", "cuddle", "tickle", "wink", "yay"]) {
    assert.ok(REACTIONS[name], `thiếu reaction ${name}`);
    const d = REACTIONS[name];
    assert.ok(d.tag.includes("{sender}") && d.tag.includes("{target}"), `${name}.tag phải có sender+target`);
    assert.ok(d.solo.includes("{sender}"), `${name}.solo phải có sender`);
    assert.ok(d.self.includes("{sender}"), `${name}.self phải có sender`);
    assert.ok(d.verb.length > 0, `${name}.verb không được rỗng`);
  }

  /* (2) Parser prefix */
  assert.deepStrictEqual(parseReactionCommand("pkiss <@123>", "p"), { reaction: "kiss", targetId: "123" });
  assert.deepStrictEqual(parseReactionCommand("pkiss", "p"), { reaction: "kiss", targetId: null });
  assert.deepStrictEqual(parseReactionCommand("PKISS <@!456>", "p"), { reaction: "kiss", targetId: "456" });
  assert.deepStrictEqual(parseReactionCommand("phug <@789> ôm cái", "p"), { reaction: "hug", targetId: "789" });
  assert.deepStrictEqual(parseReactionCommand("!slap <@42>", "!"), { reaction: "slap", targetId: "42" });
  // Không khớp -> null (im lặng): tin thường, reaction lạ, lệnh giveaway họ "p".
  assert.strictEqual(parseReactionCommand("hello mọi người", "p"), null);
  assert.strictEqual(parseReactionCommand("pkhongco <@1>", "p"), null);
  assert.strictEqual(parseReactionCommand("pga 10m 1 giải thưởng", "p"), null);
  assert.strictEqual(parseReactionCommand("peditga 3 x", "p"), null);
  assert.strictEqual(parseReactionCommand("kiss <@1>", "p"), null);
  assert.strictEqual(parseReactionCommand("", "p"), null);
  // Prefix hỏng -> lùi về mặc định "p" (fail-safe).
  assert.strictEqual(normalizeReactionPrefix(""), "p");
  assert.strictEqual(normalizeReactionPrefix(null), "p");
  assert.strictEqual(normalizeReactionPrefix("a b"), "p");
  assert.strictEqual(normalizeReactionPrefix("toolong"), "p");
  assert.strictEqual(normalizeReactionPrefix("!"), "!");
  assert.strictEqual(normalizeReactionPrefix("pp"), "pp");

  /* (3) Loại câu + câu chữ */
  assert.strictEqual(reactionKind("1", null, "9"), "solo");
  assert.strictEqual(reactionKind("1", "1", "9"), "self");
  assert.strictEqual(reactionKind("1", "9", "9"), "bot");
  assert.strictEqual(reactionKind("1", "2", "9"), "tag");
  assert.strictEqual(
    reactionText("kiss", "tag", { sender: "<@1>", target: "<@2>" }),
    "<@1> đã gửi nụ hôn đến <@2> 💋",
  );
  assert.strictEqual(
    reactionText("kiss", "self", { sender: "<@1>", target: "<@1>" }),
    "<@1> tự hôn chính mình, yêu bản thân là tốt nhưng hơi cô đơn 💋",
  );
  assert.strictEqual(
    reactionText("kiss", "solo", { sender: "<@1>" }),
    "<@1> vừa hôn vào không khí kìa, mau chóng kiếm một người để hôn đi 💋",
  );
  const botText = reactionText("kiss", "bot", { sender: "<@1>", target: "<@9>", botName: BOT_SHORT_NAME });
  assert.ok(botText.startsWith("<@1> định hôn Puni hả? Puni chỉ là bot bán hàng thôi"), `câu tag bot sai: ${botText}`);
  assert.strictEqual(reactionText("khongco", "solo", { sender: "<@1>" }), "");

  /* (4) Cooldown 4 giây */
  resetReactionCooldowns();
  const t0 = 1_000_000;
  assert.strictEqual(reactionCooldownRemaining("u1", t0), 0);
  markReactionUsed("u1", t0);
  assert.ok(reactionCooldownRemaining("u1", t0 + 1000) > 0, "trong 4s phải còn cooldown");
  assert.strictEqual(reactionCooldownRemaining("u1", t0 + 4000), 0);
  assert.strictEqual(reactionCooldownRemaining("u2", t0 + 1000), 0, "cooldown theo từng người");
  resetReactionCooldowns();

  /* (5) Gọi API GIF (fetch giả) */
  const okFetch = async () => ({ ok: true, json: async () => ({ url: "https://cdn.otakugifs.xyz/gifs/kiss/x.gif" }) });
  assert.strictEqual(await fetchReactionGif("kiss", okFetch as any), "https://cdn.otakugifs.xyz/gifs/kiss/x.gif");
  const errFetch = async () => ({ ok: false, json: async () => ({}) });
  assert.strictEqual(await fetchReactionGif("kiss", errFetch as any), null);
  const badFetch = async () => {
    throw new Error("network");
  };
  assert.strictEqual(await fetchReactionGif("kiss", badFetch as any), null);
  assert.strictEqual(await fetchReactionGif("khongco", okFetch as any), null);

  /* (5b) Chống trùng GIF liên tiếp: API trả trùng URL vừa dùng
   * thì bot fetch lại cho tới khi khác (lỗi Tín báo 2026-11-30:
   * dùng 1 lệnh 2 lần liên tiếp ra cùng một ảnh). */
  resetLastReactionGifs();
  const urlA = "https://cdn.otakugifs.xyz/gifs/kiss/a.gif";
  const urlB = "https://cdn.otakugifs.xyz/gifs/kiss/b.gif";
  const seq = [urlA, urlA, urlA, urlB];
  let seqCalls = 0;
  const seqFetch = async () => {
    const url = seq[Math.min(seqCalls, seq.length - 1)];
    seqCalls++;
    return { ok: true, json: async () => ({ url }) };
  };
  // Lần 1: chưa có trí nhớ -> nhận ngay urlA (1 lần gọi).
  assert.strictEqual(await fetchReactionGif("kiss", seqFetch as any), urlA);
  assert.strictEqual(seqCalls, 1);
  // Lần 2: API trả trùng urlA 2 lần đầu rồi mới khác -> kết quả
  // cuối phải là urlB, tổng 3 lần gọi trong lần dùng này.
  assert.strictEqual(await fetchReactionGif("kiss", seqFetch as any), urlB);
  assert.strictEqual(seqCalls, 4);
  // API cứ trả mãi một URL: fetch đủ số lần tối đa rồi chấp nhận.
  resetLastReactionGifs();
  let sameCalls = 0;
  const sameFetch = async () => {
    sameCalls++;
    return { ok: true, json: async () => ({ url: urlA }) };
  };
  assert.strictEqual(await fetchReactionGif("kiss", sameFetch as any), urlA);
  assert.strictEqual(sameCalls, 1);
  assert.strictEqual(await fetchReactionGif("kiss", sameFetch as any), urlA);
  assert.strictEqual(sameCalls, 1 + REACTION_GIF_MAX_FETCHES);
  // Trí nhớ theo TỪNG reaction: hug trả đúng chuỗi urlA của kiss
  // vẫn được nhận ngay lần đầu (không bị coi là trùng).
  let hugCalls = 0;
  const hugFetch = async () => {
    hugCalls++;
    return { ok: true, json: async () => ({ url: urlA }) };
  };
  assert.strictEqual(await fetchReactionGif("hug", hugFetch as any), urlA);
  assert.strictEqual(hugCalls, 1);
  // Đang fetch lại mà API lỗi: dùng URL trùng đã có, không mất ảnh.
  resetLastReactionGifs();
  assert.strictEqual(await fetchReactionGif("kiss", sameFetch as any), urlA);
  let flakyCalls = 0;
  const flakyFetch = async () => {
    flakyCalls++;
    if (flakyCalls === 1) return { ok: true, json: async () => ({ url: urlA }) };
    throw new Error("network");
  };
  assert.strictEqual(await fetchReactionGif("kiss", flakyFetch as any), urlA);
  resetLastReactionGifs();

  /* (6) Khung lệnh /reaction */
  const json: any = buildReactionCommand().toJSON();
  assert.strictEqual(json.name, "reaction");
  assert.strictEqual(json.options.length, 2);
  assert.strictEqual(json.options[0].name, "reaction");
  assert.strictEqual(json.options[0].required, true);
  assert.strictEqual(json.options[0].autocomplete, true);
  assert.strictEqual(json.options[1].name, "user");
  assert.strictEqual(json.options[1].type, 6);
  assert.strictEqual(json.options[1].required, false);

  console.log("reactions.test: ALL PASS");
}

main().catch((err) => {
  console.error("reactions.test: FAIL", err);
  process.exit(1);
});

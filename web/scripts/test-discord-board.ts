import "./test-bootstrap";
/* Test luật board Discord một-embed-duy-nhất (lib/discord-board.ts)
 * bằng kênh giả — không cần DB/Discord thật:
 *  1. Tin lưu còn đó + nội dung không đổi -> "unchanged", không sửa
 *  2. Nội dung đổi -> sửa tại chỗ, không gửi mới
 *  3. Có bản trùng trong kênh -> sửa bản chính + xoá bản trùng
 *  4. Mất id lưu -> nhận nuôi board mới nhất + xoá bản cũ hơn
 *  5. Không có board nào -> gửi mới + lưu id
 *  6. Sửa tin lưu thất bại -> xoá cũ rồi gửi mới
 *  7. Id lưu trỏ vào tin của người khác -> không đụng vào tin lạ
 *  8. Tin /leaderboard (cùng title, không timestamp) không bị nhận nhầm
 * 11-15. Nhận diện theo marker cho board Components V2 (không
 *     embed): sửa tại chỗ/nhận nuôi qua custom_id bất biến, kể cả
 *     board embed đời cũ; tin người khác/tin thiếu marker an toàn.
 * Chạy: npx tsx scripts/test-discord-board.ts */
import { syncBoardMessage, type BoardChannelLike, type BoardMessageLike } from "../src/lib/discord-board";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra ?? ""); }
}

const BOT = "bot-1";
const TITLE = "BẢNG GIÁ";

class FakeMsg implements BoardMessageLike {
  edits = 0;
  deleted = false;
  constructor(
    public id: string,
    public authorId: string,
    public embedTitle?: string,
    public embedHasTimestamp?: boolean,
    private failEdit = false,
    public text?: string,
  ) {}
  async edit() { if (this.failEdit) throw new Error("edit bị từ chối"); this.edits++; }
  async delete() { this.deleted = true; }
}

class FakeChannel implements BoardChannelLike {
  sent = 0;
  private seq = 1000;
  constructor(public msgs: FakeMsg[]) {} // mới nhất đứng đầu, như Discord trả về
  async fetchMessage(id: string) { return this.msgs.find((m) => m.id === id && !m.deleted) || null; }
  async fetchRecent(limit: number) { return this.msgs.filter((m) => !m.deleted).slice(0, limit); }
  async send() {
    this.sent++;
    const m = new FakeMsg(String(this.seq++), BOT, TITLE, true);
    this.msgs.unshift(m);
    return m;
  }
}

const board = (id: string, failEdit = false) => new FakeMsg(id, BOT, TITLE, true, failEdit);

async function main() {
  /* 1. unchanged: tin lưu còn đó -> không sửa, không gửi */
  {
    const m = board("1");
    const ch = new FakeChannel([m]);
    let saved = "";
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: TITLE, storedMsgId: "1", unchanged: true, payload: {}, saveMsgId: async (id) => { saved = id; } });
    check("1a unchanged khi tin lưu còn đó", r === "unchanged" && m.edits === 0 && ch.sent === 0 && !m.deleted, r);
    check("1b unchanged không cần lưu lại id", saved === "");
  }
  /* 2. nội dung đổi -> sửa tại chỗ */
  {
    const m = board("1");
    const ch = new FakeChannel([m]);
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: TITLE, storedMsgId: "1", payload: {}, saveMsgId: async () => {} });
    check("2 sửa tại chỗ, không gửi mới", r === "edited" && m.edits === 1 && ch.sent === 0, r);
  }
  /* 3. có bản trùng -> xoá bản trùng, giữ bản chính */
  {
    const main = board("2");
    const dupe = board("1");
    const ch = new FakeChannel([main, dupe]);
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: TITLE, storedMsgId: "2", payload: {}, saveMsgId: async () => {} });
    check("3 sửa bản chính + xoá bản trùng", r === "edited" && main.edits === 1 && dupe.deleted && ch.sent === 0, r);
  }
  /* 4. mất id lưu -> nhận nuôi board mới nhất, xoá board cũ hơn */
  {
    const newest = board("9");
    const older = board("8");
    const ch = new FakeChannel([newest, older]);
    let saved = "";
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: TITLE, payload: {}, saveMsgId: async (id) => { saved = id; } });
    check("4a nhận nuôi board mới nhất", r === "adopted" && newest.edits === 1 && saved === "9", r);
    check("4b xoá board cũ hơn", older.deleted && ch.sent === 0);
  }
  /* 5. không có board nào -> gửi mới */
  {
    const ch = new FakeChannel([]);
    let saved = "";
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: TITLE, payload: {}, saveMsgId: async (id) => { saved = id; } });
    check("5 gửi mới + lưu id", r === "posted" && ch.sent === 1 && saved === "1000", r);
  }
  /* 6. sửa tin lưu thất bại -> xoá cũ, gửi mới */
  {
    const m = board("1", true);
    const ch = new FakeChannel([m]);
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: TITLE, storedMsgId: "1", payload: {}, saveMsgId: async () => {} });
    check("6 sửa hỏng -> xoá cũ + gửi mới", r === "posted" && m.deleted && ch.sent === 1, r);
  }
  /* 7. id lưu trỏ vào tin người khác -> không đụng vào */
  {
    const stranger = new FakeMsg("5", "user-9", TITLE, true);
    const ch = new FakeChannel([stranger]);
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: TITLE, storedMsgId: "5", payload: {}, saveMsgId: async () => {} });
    check("7 tin lạ không bị sửa/xoá, bot gửi board riêng", r === "posted" && stranger.edits === 0 && !stranger.deleted, r);
  }
  /* 8. tin /leaderboard (không timestamp) không bị nhận nhầm là board */
  {
    const lbReply = new FakeMsg("7", BOT, TITLE, false);
    const ch = new FakeChannel([lbReply]);
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: TITLE, payload: {}, saveMsgId: async () => {} });
    check("8 tin không timestamp không bị nhận nuôi/xoá", r === "posted" && lbReply.edits === 0 && !lbReply.deleted, r);
  }
  /* 9. unchanged nhưng tin lưu đã bị xoá, còn board cũ -> nhận nuôi không sửa */
  {
    const old = board("3");
    const ch = new FakeChannel([old]);
    let saved = "";
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: TITLE, storedMsgId: "404", unchanged: true, payload: {}, saveMsgId: async (id) => { saved = id; } });
    check("9 unchanged + mất tin lưu -> nhận nuôi, không sửa nội dung", r === "unchanged" && old.edits === 0 && saved === "3" && ch.sent === 0, r);
  }
  /* 10. unchanged nhưng board bị xoá sạch -> gửi lại bản mới */
  {
    const ch = new FakeChannel([]);
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: TITLE, storedMsgId: "404", unchanged: true, payload: {}, saveMsgId: async () => {} });
    check("10 board bị xoá sạch -> gửi lại", r === "posted" && ch.sent === 1, r);
  }
  /* 11-15. Nhận diện theo MARKER (board Components V2 — board stock):
   * tin V2 không có embed/title/timestamp; marker = custom_id nút
   * pick nằm trong text tổng của tin. */
  const MARKER = "stock:pick:42";
  const v2msg = (id: string, author = BOT) => new FakeMsg(id, author, undefined, undefined, false, `# Tên stock\nnội dung\n${MARKER}\nLượt của tôi`);
  {
    const m = v2msg("1");
    const ch = new FakeChannel([m]);
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: "Tên stock", marker: MARKER, storedMsgId: "1", unchanged: true, payload: {}, saveMsgId: async () => {} });
    check("11 marker: tin V2 đã lưu + không đổi -> unchanged, không sửa", r === "unchanged" && m.edits === 0 && ch.sent === 0, r);
  }
  {
    const m = v2msg("1");
    const ch = new FakeChannel([m]);
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: "Tên stock", marker: MARKER, storedMsgId: "1", payload: {}, saveMsgId: async () => {} });
    check("12 marker: nội dung đổi -> sửa tại chỗ tin V2", r === "edited" && m.edits === 1 && ch.sent === 0, r);
  }
  {
    // Board ĐỜI CŨ dạng embed (title cũ, có timestamp) vẫn mang
    // custom_id nút pick trong components -> nhận nuôi + sửa
    // thành V2 tại chỗ, bản trùng bị xoá.
    const legacy = new FakeMsg("9", BOT, "STOCK SALE — Tên stock", true, false, `STOCK SALE — Tên stock\n${MARKER}`);
    const dupe = v2msg("8");
    const ch = new FakeChannel([legacy, dupe]);
    let saved = "";
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: "Tên stock", marker: MARKER, payload: {}, saveMsgId: async (id) => { saved = id; } });
    check("13 marker: mất id lưu -> nhận nuôi board mới nhất (kể cả board embed đời cũ)", r === "adopted" && legacy.edits === 1 && saved === "9", r);
    check("13b marker: bản trùng bị xoá", dupe.deleted && ch.sent === 0);
  }
  {
    const stranger = v2msg("5", "user-9");
    const ch = new FakeChannel([stranger]);
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: "Tên stock", marker: MARKER, storedMsgId: "5", payload: {}, saveMsgId: async () => {} });
    check("14 marker: tin chứa marker nhưng của người khác -> không đụng, gửi mới", r === "posted" && stranger.edits === 0 && !stranger.deleted, r);
  }
  {
    const other = new FakeMsg("6", BOT, undefined, undefined, false, "board khác của bot, không marker");
    const ch = new FakeChannel([other]);
    const r = await syncBoardMessage(ch, { botUserId: BOT, boardTitle: "Tên stock", marker: MARKER, payload: {}, saveMsgId: async () => {} });
    check("15 marker: tin của bot nhưng không chứa marker -> không nhận nuôi", r === "posted" && other.edits === 0 && !other.deleted, r);
  }

  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  if (fail > 0) process.exit(1);
  console.log("ALL PASS");
}

main().catch((e) => { console.error(e); process.exit(1); });

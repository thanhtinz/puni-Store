// Test Bảng xếp hạng đăng kênh Discord (Tín lệnh 2026-11-30 19:06
// EST) — chạy: npm run test:leaderboard. Chứng minh: (1) lõi thuần:
// parse bậc rank khớp parser của web (dòng bẩn loại, trùng mốc dòng
// sau thắng, sắp theo mốc), bậc theo chi tiêu (mốc 0 ăn ngay), dòng
// embed bục 1-2-3 có huy chương + in đậm, 4-10 thường, bảng trống
// có câu mời, vân tay ổn định và đổi khi dữ liệu đổi; (2) tầng đồng
// bộ với Discord giả: chưa cấu hình kênh -> bỏ qua; lần đầu -> đăng
// 1 tin + lưu ID/vân tay; dữ liệu không đổi -> KHÔNG sửa/đăng;
// dữ liệu đổi -> SỬA đúng tin cũ; tin bị xoá -> đăng 1 tin thay thế
// và lưu ID mới.
import * as assert from "assert";

async function main(): Promise<void> {
  const core = await import("../src/lib/leaderboard-core");

  // --- parseRankTiers: port của parser web ---
  const tiers = core.parseRankTiers(
    JSON.stringify([
      { name: "Vàng", minSpendVnd: 2000000, roleId: "1573311270055321710" },
      { name: "Đồng", minSpendVnd: 0, roleId: "1573311097740722397" },
      { name: "Bạc", minSpendVnd: 500000, roleId: "1573311185078722580" },
      { name: "", minSpendVnd: 100, roleId: "" }, // bẩn: không tên
      { name: "Âm", minSpendVnd: -5, roleId: "" }, // bẩn: mốc âm
      { name: "Bạc sửa", minSpendVnd: 500000, roleId: "" }, // trùng mốc: dòng sau thắng
      "rác",
      null,
    ]),
  );
  assert.deepStrictEqual(
    tiers.map((t) => t.name),
    ["Đồng", "Bạc sửa", "Vàng"],
  );
  assert.strictEqual(tiers[0].roleId, "1573311097740722397");
  assert.deepStrictEqual(core.parseRankTiers("{hỏng"), []);
  assert.deepStrictEqual(core.parseRankTiers(null), []);
  assert.deepStrictEqual(core.parseRankTiers("[]"), []);
  console.log("PASS leaderboard-core: parseRankTiers khớp parser web (lọc bẩn, trùng mốc sau thắng, sắp theo mốc)");

  // --- rankTierForSpend ---
  assert.strictEqual(core.rankTierForSpend(tiers, 0)?.name, "Đồng"); // mốc 0 ăn ngay
  assert.strictEqual(core.rankTierForSpend(tiers, 499999)?.name, "Đồng");
  assert.strictEqual(core.rankTierForSpend(tiers, 500000)?.name, "Bạc sửa");
  assert.strictEqual(core.rankTierForSpend(tiers, 99999999)?.name, "Vàng");
  assert.strictEqual(core.rankTierForSpend([], 1000000), null);
  console.log("PASS leaderboard-core: rankTierForSpend lấy bậc cao nhất có mốc <= chi tiêu");

  // --- dựng embed ---
  const mk = (rank: number, name: string, spent: string, tierName: string | null) => ({
    rank, discordId: `u${rank}`, name, spentVnd: spent, tierName,
  });
  const entries = [
    mk(1, "Khách Một", "36500000", "Kim Cương"),
    mk(2, "Khách Hai", "12000000", "Kim Cương"),
    mk(3, "Khách Ba", "8500000", "Vàng"),
    mk(4, "Khách Bốn", "3200000", "Vàng"),
    mk(5, "Khách Năm", "900000", "Bạc"),
  ];
  const embed = core.buildLeaderboardEmbedData(entries, new Date("2026-11-30T12:00:00Z"));
  const lines = embed.description.split("\n");
  assert.strictEqual(lines[0], "🥇 **#1 · Khách Một** · Kim Cương · **36.500.000đ**");
  assert.strictEqual(lines[1], "🥈 **#2 · Khách Hai** · Kim Cương · **12.000.000đ**");
  assert.strictEqual(lines[2], "🥉 **#3 · Khách Ba** · Vàng · **8.500.000đ**");
  assert.strictEqual(lines[3], "");
  assert.strictEqual(lines[4], "**4.** Khách Bốn · Vàng · 3.200.000đ");
  assert.strictEqual(lines[5], "**5.** Khách Năm · Bạc · 900.000đ");
  assert.ok(embed.title.includes("Bảng xếp hạng"));
  assert.ok(embed.footerText.includes("Cập nhật"));
  const empty = core.buildLeaderboardEmbedData([], new Date());
  assert.ok(empty.description.length > 0 && empty.description.includes("đầu tiên"));
  const noTier = core.buildLeaderboardEmbedData([mk(1, "Khách Lạ", "100000", null)], new Date());
  assert.strictEqual(noTier.description, "🥇 **#1 · Khách Lạ** · **100.000đ**");
  console.log("PASS leaderboard-core: embed bục 1-2-3 huy chương + đậm, 4-10 thường, trống có câu mời, không bậc thì bỏ đoạn rank");

  // --- vân tay ---
  const fp1 = core.leaderboardFingerprint(entries);
  assert.strictEqual(fp1, core.leaderboardFingerprint(entries.map((e) => ({ ...e }))));
  const changed = entries.map((e) => ({ ...e }));
  changed[4] = { ...changed[4], spentVnd: "950000" };
  assert.notStrictEqual(fp1, core.leaderboardFingerprint(changed));
  console.log("PASS leaderboard-core: vân tay ổn định khi dữ liệu giữ nguyên, đổi khi chi tiêu đổi");

  // --- tầng đồng bộ với deps giả ---
  const lb = await import("../src/lib/leaderboard");

  function makeDeps(initialEntries: typeof entries) {
    const store = new Map<string, string>();
    const calls = { send: 0, edit: 0, fetch: 0 };
    let current = initialEntries;
    let messageAlive = true;
    let lastSentId = "";
    const deps = {
      getChannelId: async () => "chan-bxh",
      fetchEntries: async () => current,
      getStored: async (k: string) => store.get(k) ?? null,
      setStored: async (k: string, v: string) => { store.set(k, v); },
      fetchMessage: async (_c: string, id: string) => {
        calls.fetch++;
        return messageAlive && id === lastSentId ? { id } : null;
      },
      editMessage: async () => { calls.edit++; },
      sendMessage: async () => { calls.send++; lastSentId = `msg-${calls.send}`; messageAlive = true; return { id: lastSentId }; },
    };
    return {
      deps, calls, store,
      setEntries: (e: typeof entries) => { current = e; },
      killMessage: () => { messageAlive = false; },
    };
  }

  // Chưa cấu hình kênh -> unconfigured, không gửi gì.
  {
    const f = makeDeps(entries);
    const r = await lb.syncLeaderboardMessage({ ...f.deps, getChannelId: async () => null });
    assert.strictEqual(r, "unconfigured");
    assert.strictEqual(f.calls.send, 0);
    console.log("PASS leaderboard-sync: chưa cấu hình kênh -> bỏ qua, không đăng");
  }

  // Lần đầu -> posted, lưu ID + vân tay. Chạy lại y hệt -> unchanged.
  const f = makeDeps(entries);
  {
    const r1 = await lb.syncLeaderboardMessage(f.deps);
    assert.strictEqual(r1, "posted");
    assert.strictEqual(f.calls.send, 1);
    assert.strictEqual(f.store.get(core.LEADERBOARD_MESSAGE_ID_SETTING_KEY), "msg-1");
    assert.strictEqual(f.store.get(core.LEADERBOARD_FINGERPRINT_SETTING_KEY), fp1);
    const r2 = await lb.syncLeaderboardMessage(f.deps);
    assert.strictEqual(r2, "unchanged");
    assert.strictEqual(f.calls.send, 1);
    assert.strictEqual(f.calls.edit, 0);
    console.log("PASS leaderboard-sync: lần đầu đăng 1 tin + lưu bền; dữ liệu không đổi -> không sửa không đăng");
  }

  // Dữ liệu đổi -> sửa ĐÚNG tin cũ, không đăng mới.
  {
    f.setEntries(changed);
    const r = await lb.syncLeaderboardMessage(f.deps);
    assert.strictEqual(r, "edited");
    assert.strictEqual(f.calls.edit, 1);
    assert.strictEqual(f.calls.send, 1);
    assert.strictEqual(f.store.get(core.LEADERBOARD_MESSAGE_ID_SETTING_KEY), "msg-1");
    console.log("PASS leaderboard-sync: dữ liệu đổi -> sửa tin cũ (vẫn msg-1), không đăng tin mới");
  }

  // Tin bị xoá -> đăng 1 tin thay thế, lưu ID mới.
  {
    f.killMessage();
    const r = await lb.syncLeaderboardMessage(f.deps);
    assert.strictEqual(r, "posted");
    assert.strictEqual(f.calls.send, 2);
    assert.strictEqual(f.store.get(core.LEADERBOARD_MESSAGE_ID_SETTING_KEY), "msg-2");
    console.log("PASS leaderboard-sync: tin bị xoá -> đăng đúng 1 tin thay thế và lưu ID mới");
  }

  console.log("ALL PASS leaderboard");
}

main().catch((e) => {
  console.error("FAIL leaderboard", e);
  process.exit(1);
});

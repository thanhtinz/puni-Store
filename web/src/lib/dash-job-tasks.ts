import { executeDashJob } from "./dash-jobs";
import { getSettings } from "./settings";
import { TRANSLATE_TARGET_LANGS, translateAllContent } from "./translate";
import { refreshFxSnapshot } from "./fx";
import { vndPerUnit } from "./money";
import { pmgConfigFromSettings, pmgListPaymentMethods } from "./paymegate";
import { testChatAiConnection } from "./discord-chat";

/**
 * THÂN VIỆC của các job nền dashboard (cơ chế ở lib/dash-jobs).
 * Mỗi hàm nhận jobId đã begin ở action rồi chạy qua
 * executeDashJob: báo mốc -> trả tóm tắt (done) hoặc ném lỗi
 * (failed, hiện nguyên văn). Action của từng trang chỉ làm:
 * kiểm phiên + audit + begin + `void runXJob(job.id)`.
 * File này cũng là đường chạy job THẬT từ script vận hành
 * scripts/run-dash-job-once.ts (cùng một lõi, không bản sao).
 */

/** Dịch tất cả nội dung — tiến trình theo đơn vị mục × ngôn ngữ. */
export async function runTranslateAllJob(jobId: number): Promise<void> {
  await executeDashJob(jobId, async (report) => {
    await report({ message: "Đang quét nội dung cần dịch…" });
    const r = await translateAllContent(TRANSLATE_TARGET_LANGS, {
      onProgress: (p) => report({ processed: p.processed, total: p.total, message: p.message }),
    });
    if (!r.configured) {
      throw new Error(
        "Chưa có key Gemini trong cấu hình Chat AI (Setting discord_chat_ai_api_key) — chưa dịch được.",
      );
    }
    const totalNew = Object.values(r.perLang).reduce((s, x) => s + x.translated, 0);
    const totalFail = Object.values(r.perLang).reduce((s, x) => s + x.failed, 0);
    return `Đã dịch ${totalNew} mục mới trên ${r.items} mục nội dung × ${TRANSLATE_TARGET_LANGS.length} ngôn ngữ${
      totalFail ? ` — ${totalFail} mục lỗi (giữ tiếng Việt, chạy lại để thử tiếp)` : ""
    }.`;
  });
}

/** Cập nhật tỉ giá ngay — tác vụ nhanh nhưng vẫn qua job để có
 *  trạng thái đang chạy + kết quả tại chỗ (không im lặng). */
export async function runFxRefreshJob(jobId: number): Promise<void> {
  await executeDashJob(jobId, async (report) => {
    await report({ message: "Đang lấy tỉ giá mới từ open.er-api.com…" });
    const snap = await refreshFxSnapshot();
    if (!snap) throw new Error("Không lấy được tỉ giá và chưa có bản lưu nào.");
    if (snap.stale) throw new Error("Nguồn tỉ giá đang lỗi — đang dùng bản lưu gần nhất.");
    const usd = vndPerUnit("USD", snap.rates);
    const when = new Date(snap.fetchedAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    return `Đã cập nhật tỉ giá mới lúc ${when}${usd ? ` — 1 USD = ${Math.round(usd).toLocaleString("vi-VN")}đ` : ""}.`;
  });
}

/** Tóm tắt danh sách phương thức PayMeGate — giữ NGẮN như bản
 *  flash cũ (bản đầy đủ 20 phương thức kèm mức tối thiểu dài 761
 *  ký tự từng bị cầu nối /d/saved nuốt mất, sự cố 2026-12-02);
 *  nay kết quả hiện tại chỗ trong panel job nên trần 500 ký tự
 *  không còn là giới hạn cứng, nhưng vẫn giữ gọn cho dễ đọc. */
export function summarizePmgMethods(
  methods: { key: string; displayName?: string; minimumAmount?: string; minimumCurrency?: string }[],
): string {
  const parts = methods.map(
    (m) =>
      `${m.displayName || m.key}${m.minimumAmount ? ` (tối thiểu ${m.minimumAmount} ${m.minimumCurrency || ""})`.replace(/\s+\)/, ")") : ""}`,
  );
  let summary = "";
  let shown = 0;
  for (const p of parts) {
    const next = summary ? `${summary} · ${p}` : p;
    if (next.length > 340) break;
    summary = next;
    shown++;
  }
  if (shown < parts.length) summary += ` · … và ${parts.length - shown} phương thức nữa`;
  return summary;
}

/** Kiểm tra kết nối PayMeGate (chỉ đọc GET /v1/payment-methods
 *  bằng key ĐÃ LƯU — không tạo đơn, không đụng tiền). */
export async function runPaymegateTestJob(jobId: number): Promise<void> {
  await executeDashJob(jobId, async (report) => {
    const cfg = pmgConfigFromSettings(await getSettings());
    if (!cfg.apiKey) {
      throw new Error(
        "Chưa có API key PayMeGate đã lưu — dán key và bấm Lưu cấu hình trước, rồi mới kiểm tra kết nối.",
      );
    }
    await report({ message: "Đang gọi PayMeGate (GET /v1/payment-methods)…" });
    const methods = await pmgListPaymentMethods(cfg, true);
    if (!methods.length) {
      throw new Error(
        "Kết nối OK nhưng PayMeGate không trả phương thức nào — kiểm tra lại cấu hình merchant (ví payout/provider) ở phía PayMeGate.",
      );
    }
    return `Kết nối PayMeGate OK — ${methods.length} phương thức khả dụng: ${summarizePmgMethods(methods)}`;
  });
}

/** Kiểm tra kết nối bot Discord bằng token ĐÃ LƯU (lõi tách khỏi
 *  action flash cũ — cùng luật kiểm: 401 = token sai/thu hồi;
 *  lỗi mạng nói rõ; kèm ghi chú bot có ở trong server đã cấu
 *  hình hay chưa). */
export async function runBotConnectionTestJob(jobId: number): Promise<void> {
  await executeDashJob(jobId, async (report) => {
    const s = await getSettings();
    const token = s.discord_bot_token || "";
    if (!token) {
      throw new Error("Chưa có token để kiểm tra — nhập token bot rồi bấm Kiểm tra kết nối.");
    }
    await report({ message: "Đang gọi Discord API kiểm tra token…" });
    const headers = { Authorization: `Bot ${token}` };
    let me: { username?: string } | null = null;
    try {
      const res = await fetch("https://discord.com/api/v10/users/@me", {
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 401) {
        throw new Error("Token bot Discord không đúng hoặc đã bị thu hồi — kiểm tra lại token ở Discord Developer Portal.");
      }
      if (!res.ok) throw new Error(`Discord trả lỗi ${res.status} khi kiểm tra token.`);
      me = (await res.json().catch(() => null)) as { username?: string } | null;
    } catch (e) {
      if (e instanceof Error && (e.message.includes("Token bot Discord") || e.message.includes("Discord trả lỗi"))) throw e;
      throw new Error("Không gọi được tới máy chủ Discord từ máy chủ web — thử lại sau ít phút.");
    }
    let guildNote = "";
    const guildId = s.discord_guild_id || "";
    if (guildId) {
      await report({ message: "Token OK — đang kiểm tra bot có ở trong server đã cấu hình…" });
      try {
        const res = await fetch(`https://discord.com/api/v10/guilds/${guildId}`, {
          headers,
          signal: AbortSignal.timeout(8000),
        });
        const json = (await res.json().catch(() => null)) as { name?: string } | null;
        guildNote =
          res.ok && json?.name
            ? ` Server: bot đang ở trong "${json.name}".`
            : " Server: bot CHƯA ở trong server này — kiểm tra ID server và lời mời bot.";
      } catch {
        guildNote = " Server: chưa kiểm tra được (lỗi mạng).";
      }
    }
    return `Kết nối OK: bot ${me?.username || ""}.${guildNote}`;
  });
}

/** Kiểm tra kết nối Chat AI bằng cấu hình ĐÃ LƯU (lõi
 *  testChatAiConnection ở lib/discord-chat — gọi thử một lượt AI
 *  tối thiểu, lỗi nhà cung cấp hiện nguyên văn). */
export async function runChatAiTestJob(jobId: number): Promise<void> {
  await executeDashJob(jobId, async (report) => {
    await report({ message: "Đang gọi thử nhà AI theo cấu hình đã lưu…" });
    const r = await testChatAiConnection(await getSettings());
    if (!r.ok) throw new Error(r.message);
    return r.message;
  });
}

/**
 * SINH BÌA AI cho 1 sản phẩm Premium web (Tín lệnh 2026-12-04
 * 23:31) — kind động `ai_cover_<productId>` (mỗi sản phẩm một
 * phiên độc lập, begin ở action trang Sản phẩm). Luồng an
 * toàn: sản phẩm CHƯA có bìa -> sinh xong GẮN LUÔN; ĐÃ có bìa
 * -> ảnh mới chỉ để NHÁP (Setting ai_cover_draft_<id>), admin
 * xem trước rồi bấm "Dùng bìa này" mới thay — sinh lỗi thì
 * ném lỗi nguyên văn, bìa đang dùng không hề bị đụng.
 */
export async function runAiCoverJob(jobId: number, productId: number): Promise<void> {
  const { generateAndStoreProductCover, aiCoverDraftKey, coverTitleFor, coverTitleMatches, imagesWithCoverFirst } = await import("./ai-cover");
  const { prisma } = await import("./db");
  const { setSetting } = await import("./settings");
  await executeDashJob(jobId, async (report) => {
    const p = await prisma.premiumProduct.findUnique({
      where: { id: productId },
      select: { id: true, name: true, tagline: true, imageUrl: true, images: true, providerId: true, category: { select: { name: true } } },
    });
    if (!p) throw new Error("Không tìm thấy sản phẩm để sinh bìa.");
    if (p.providerId != null) throw new Error("Sản phẩm decor dùng ảnh nguồn nhà cung cấp — không sinh bìa AI ở đây.");
    await report({ message: `Đang gọi AI thiết kế bìa cho "${p.name}"…` });
    const gen = await generateAndStoreProductCover({
      name: p.name,
      categoryName: p.category?.name,
      tagline: p.tagline,
    });
    const titleNote =
      gen.readTitle === null
        ? ""
        : coverTitleMatches(coverTitleFor(p.name), gen.readTitle)
          ? ""
          : ` (AI đọc lại tiêu đề là "${gen.readTitle}" — hãy xem kỹ ảnh trước khi dùng)`;
    if (!p.imageUrl) {
      await prisma.premiumProduct.update({
        where: { id: p.id },
        data: { imageUrl: gen.url, images: imagesWithCoverFirst(p.images, gen.url) },
      });
      return `Đã sinh bìa AI (${gen.model}${gen.attempts > 1 ? `, sinh ${gen.attempts} lần` : ""}) và gắn luôn cho "${p.name}": ${gen.url}.${titleNote}`;
    }
    await setSetting(aiCoverDraftKey(p.id), gen.url);
    return `Đã sinh bìa AI MỚI cho "${p.name}" (${gen.model}) — đang để ở mục xem trước trong form sửa, bấm "Dùng bìa này" để thay bìa hiện tại.${titleNote}`;
  });
}

/** Bảng kind -> thân job, cho script vận hành chạy job thật. */
export const DASH_JOB_RUNNERS: Record<string, (jobId: number) => Promise<void>> = {
  translate_all: runTranslateAllJob,
  fx_refresh: runFxRefreshJob,
  paymegate_test: runPaymegateTestJob,
  bot_test: runBotConnectionTestJob,
  chat_ai_test: runChatAiTestJob,
};

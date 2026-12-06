// Chat AI — khách @mention bot bán hàng trong server thì bot trả lời
// bằng Gemini (Tín lệnh 2026-11-30). Chạy ở CUỐI pipeline
// messageCreate (sau autoresponder — engine đó tự bỏ qua tin mention
// bot để nhường Chat AI).
// Phạm vi đã chốt khi dựng: trả lời ở MỌI kênh guild bot đọc được
// (kể cả kênh ticket của khách — khách hỏi trong ticket của mình là
// hợp lệ).
// An toàn nhiều lớp: chỉ chạy khi admin bật + đã nạp API key (thiếu
// -> im lặng hoàn toàn); bỏ qua bot khác/bot tự thân; cooldown 10s
// mỗi user; trần độ dài 2 chiều; timeout API; lỗi -> 1 câu xin lỗi
// ngắn, không văng lỗi; allowedMentions rỗng (câu trả lời không ping
// được ai). API key KHÔNG bao giờ vào log.
import { type Client, type Message } from "discord.js";
import {
  AI_CHAT_COOLDOWN_MS,
  AI_CHAT_KEYS,
  aiChatReady,
  buildAiCatalogLines,
  buildAiChatConfig,
  buildAiSystemPrompt,
  callGeminiChat,
  extractAiQuestion,
  type AiCatalogProduct,
  type AiChatConfig,
} from "./chat-ai-core";
import { CooldownMap } from "./cooldown";
import { aiRecommendProducts, isRecommendationQuestion } from "./ticket-ai-core";
import { requirePrisma } from "./db";
import { formatVnd } from "./format";
import { warn } from "./logger";
import { decryptSecret, isEncrypted } from "./secret-box";
import { getSetting } from "./settings";

const cooldown = new CooldownMap(AI_CHAT_COOLDOWN_MS);

let catalogCache: { lines: string[]; at: number } | null = null;
const CATALOG_TTL_MS = 60_000;

/** Đọc cấu hình Chat AI từ Setting (apiKey giải mã tại đây, chỉ giữ
 *  trong bộ nhớ của lần gọi). Lỗi đọc/giải mã -> cấu hình tắt.
 *  Export cho Đợt C (ticket-ai) DÙNG CHUNG — không dựng loader thứ hai. */
export async function loadAiChatConfig(): Promise<AiChatConfig> {
  const keys = [AI_CHAT_KEYS.enabled, AI_CHAT_KEYS.apiKey, AI_CHAT_KEYS.model, AI_CHAT_KEYS.systemPrompt];
  const settings = new Map<string, string | null>();
  let apiKeyPlain: string | null = null;
  try {
    for (const k of keys) settings.set(k, await getSetting(k));
    const rawKey = (settings.get(AI_CHAT_KEYS.apiKey) ?? "").trim();
    if (rawKey) {
      try {
        apiKeyPlain = isEncrypted(rawKey) ? decryptSecret(rawKey) : rawKey;
      } catch {
        warn("chat-ai", "API key lưu trong Setting không giải mã được — Chat AI tạm tắt");
        apiKeyPlain = null;
      }
    }
  } catch {
    // Chưa có DB/không đọc được Setting -> coi như chưa cấu hình.
  }
  return buildAiChatConfig(settings, apiKeyPlain);
}

/** Ngữ cảnh sản phẩm THẬT từ DB (sản phẩm + gói đang bật), cache 60s.
 *  Lỗi DB -> rỗng (AI vẫn trả lời theo prompt, không bịa giá).
 *  Export cho Đợt C (gợi ý sản phẩm/trả lời trong ticket) dùng chung. */
export async function loadCatalogLines(): Promise<string[]> {
  if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.lines;
  let lines: string[] = [];
  try {
    const db = requirePrisma();
    const products = await db.product.findMany({
      where: { active: true },
      orderBy: { createdAt: "asc" },
      take: 60,
      select: {
        name: true,
        variants: {
          where: { active: true },
          orderBy: { createdAt: "asc" },
          take: 10,
          select: { name: true, priceVnd: true },
        },
      },
    });
    const rows: AiCatalogProduct[] = products.map((p) => ({
      name: p.name,
      variants: p.variants.map((v) => ({ name: v.name, priceText: formatVnd(v.priceVnd) })),
    }));
    /* Catalog HỢP NHẤT (DB web) — cùng nguồn /taodon + web. */
    try {
      const { listWebCatalog } = await import("./web-catalog");
      const webProducts = await listWebCatalog().catch(() => null);
      if (webProducts) {
        for (const p of webProducts) {
          rows.push({
            name: p.name,
            // Giá catalog hợp nhất đã là giá sau Flash Sale
            // (lib/web-catalog) — ghi rõ đang giảm để AI báo
            // đúng cho khách, không tưởng giá gốc.
            variants: p.variants.map((v) => ({
              name: v.name,
              priceText: v.flashPercent
                ? `${formatVnd(v.priceVnd)} (Flash Sale −${v.flashPercent}%)`
                : formatVnd(v.priceVnd),
            })),
          });
        }
      }
    } catch { /* lỗi đọc catalog web -> AI chỉ biết catalog bot */ }
    lines = buildAiCatalogLines(rows);
  } catch {
    lines = [];
  }
  catalogCache = { lines, at: Date.now() };
  return lines;
}

/** Xử lý 1 tin nhắn cho Chat AI. Tự quyết định bỏ qua theo các điều
 *  kiện ở đầu hàm; không throw ra pipeline. */
export async function handleChatAiMessage(client: Client, message: Message): Promise<void> {
  try {
    if (!client.user) return;
    if (message.author.bot) return; // bot khác + chính bot (pipeline đã chặn self, đây là lớp 2)
    if (!message.guild) return;
    if (!message.mentions.users.has(client.user.id)) return;

    const cfg = await loadAiChatConfig();
    if (!aiChatReady(cfg)) return; // chưa bật/chưa có key -> im lặng

    if (cooldown.remainingMs(message.author.id) > 0) return;
    cooldown.hit(message.author.id);

    const question = extractAiQuestion(message.content ?? "", client.user.id);
    if (!question) {
      await message
        .reply({
          content: "Chào bạn, mình là trợ lý của Puni Store. Bạn cứ hỏi mình về sản phẩm, giá bán hoặc cách mua hàng nhé.",
          allowedMentions: { parse: [] },
        })
        .catch(() => {});
      return;
    }

    if ("sendTyping" in message.channel) {
      await message.channel.sendTyping().catch(() => {});
    }
    try {
      const catalogLines = await loadCatalogLines();
      // Đợt C (13): câu hỏi xin gợi ý/tư vấn -> prompt gợi ý chuyên
      // biệt, vẫn qua callGeminiChat + catalog THẬT; không có dữ liệu
      // sản phẩm -> rơi về trả lời thường (không để AI bịa).
      if (isRecommendationQuestion(question) && catalogLines.length) {
        const rec = await aiRecommendProducts(
          (messages) =>
            callGeminiChat({ apiKey: cfg.apiKey, model: cfg.model, messages }),
          question,
          cfg.systemPrompt,
          catalogLines,
        );
        if (rec) {
          await message.reply({ content: rec, allowedMentions: { parse: [] } }).catch(() => {});
          return;
        }
      }
      const answer = await callGeminiChat({
        apiKey: cfg.apiKey,
        model: cfg.model,
        messages: [
          { role: "system", content: buildAiSystemPrompt(cfg.systemPrompt, catalogLines) },
          { role: "user", content: question },
        ],
      });
      await message.reply({ content: answer, allowedMentions: { parse: [] } }).catch(() => {});
    } catch (err) {
      // Chỉ log thông điệp lỗi (không chứa key — callGeminiChat bảo đảm).
      warn("chat-ai", `Gọi Gemini thất bại: ${err instanceof Error ? err.message : String(err)}`);
      await message
        .reply({
          content: "Xin lỗi bạn, mình đang gặp trục trặc — bạn thử lại sau ít phút, hoặc mở ticket để nhân viên hỗ trợ nhé.",
          allowedMentions: { parse: [] },
        })
        .catch(() => {});
    }
  } catch (err) {
    warn("chat-ai", `Xử lý tin mention lỗi: ${err instanceof Error ? err.message : String(err)}`);
  }
}

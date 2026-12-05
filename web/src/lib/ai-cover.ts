import sharp from "sharp";
import { getSettings } from "./settings";
import { storeUploadedImage } from "./media";

/**
 * SINH ẢNH BÌA SẢN PHẨM BẰNG AI (Tín lệnh 2026-12-04 23:31:
 * tạo sản phẩm xong AI tự thiết kế bìa, admin tuỳ ý đổi sau).
 *
 * Đường sinh ảnh ĐÃ CHỨNG MINH SỐNG trên production
 * (2026-12-04): key Gemini đang cấu hình cho Chat AI
 * (Setting `discord_chat_ai_api_key` — cùng key dịch nội dung
 * dùng) gọi được model sinh ảnh `gemini-2.5-flash-image` qua
 * REST native generateContent với responseModalities IMAGE
 * (ảnh PNG 1344x768 về trong ~8 giây). Key AI chung
 * (ai_api_key) hiện TRỐNG nên chỉ dùng làm dự phòng khi admin
 * cấu hình provider gemini ở đó.
 *
 * Chuẩn đầu ra: ảnh được chuẩn hoá về đúng khổ bìa trang chi
 * tiết 1600x860 (tỉ lệ 400:215) JPEG — lưu qua storeUploadedImage
 * như ảnh tải lên bình thường (URL /media/<id> bền trong DB,
 * KHÔNG đóng dấu mờ vì là artwork thương hiệu như logo/OG).
 *
 * Kiểm chữ tự động: sau khi sinh, dùng chính Gemini (model chữ
 * gemini-2.5-flash, đa phương thức) ĐỌC lại dòng tiêu đề lớn
 * trong ảnh và đối chiếu với tên sản phẩm; lệch rõ ràng thì
 * sinh lại 1 lần với prompt nhấn mạnh chính tả. Lớp kiểm này
 * là best-effort: lỗi đọc thì vẫn nhận ảnh (không chặn tính
 * năng vì lớp kiểm phụ).
 */

const IMAGE_MODELS = ["gemini-2.5-flash-image", "gemini-2.0-flash-preview-image-generation"];
const VISION_MODEL = "gemini-2.5-flash";
const COVER_W = 1600;
const COVER_H = 860;

export interface AiCoverKey {
  key: string;
  source: string;
}

/** Key Gemini khả dụng cho sinh ảnh: ưu tiên key Chat AI (đã
 *  chứng minh sống), dự phòng key AI chung khi provider là
 *  gemini. null = chưa cấu hình key nào dùng được. */
export async function resolveAiCoverKey(): Promise<AiCoverKey | null> {
  const s = await getSettings();
  const chatKey = (s.discord_chat_ai_api_key || "").trim();
  if (chatKey) return { key: chatKey, source: "discord_chat_ai_api_key" };
  const aiKey = (s.ai_api_key || "").trim();
  if (aiKey && (s.ai_provider || "").toLowerCase() === "gemini") {
    return { key: aiKey, source: "ai_api_key" };
  }
  return null;
}

/** Tên hiển thị trên bìa: tên sản phẩm, cắt ở dấu phân tách
 *  mô tả đầu tiên nếu tên quá dài (bìa chỉ chứa tên thương
 *  hiệu/gói chính — phần mô tả dài để trang chi tiết lo). */
export function coverTitleFor(name: string): string {
  const n = (name || "").trim();
  if (n.length <= 60) return n;
  const cut = n.split(/\s+[—–|·]\s+|\(/)[0].trim();
  return cut.length >= 3 ? cut.slice(0, 60).trim() : n.slice(0, 60).trim();
}

/** Prompt bìa: full-bleed (bài học từ ảnh probe đầu tiên —
 *  model có xu hướng vẽ cả khung trình bày + bóng đổ nếu
 *  không cấm rõ), xanh thương hiệu Puni, tiêu đề đúng tên. */
export function buildCoverPrompt(title: string, productName: string, categoryName?: string | null, tagline?: string | null): string {
  const ctx = [
    categoryName ? `Category: ${categoryName}.` : "",
    tagline ? `Context about the offer (background knowledge only): ${tagline}.` : "",
  ].filter(Boolean).join(" ");
  return [
    "Full-bleed e-commerce product cover banner artwork that fills the ENTIRE frame edge to edge.",
    "STRICT: no borders, no white frame, no drop shadow, no presentation mockup, no blank margins, no device floating over a background — the artwork itself is the whole image.",
    `Digital product being sold: "${productName}". ${ctx}`,
    "Visual theme: imagine the most fitting premium scene for this exact product (its app/service, what buyers use it for), rendered in a vibrant royal blue gradient world (#2563EB to #38BDF8), modern tech e-commerce style, glossy, high detail.",
    `The ONLY text in the whole image is one large bold white title reading exactly "${title}" — spell it letter by letter exactly as written, big and clearly legible on the left half.`,
    "ABSOLUTELY no other text anywhere: no subtitles, no tagline, no package names, no small print, no captions — the context above is never to be rendered as text. No watermark. No price. No logos of real brands other than what the title says.",
  ].join(" ");
}

async function geminiImageOnce(key: string, model: string, prompt: string, withImageConfig: boolean): Promise<Buffer> {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    signal: AbortSignal.timeout(120_000),
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        ...(withImageConfig ? { imageConfig: { aspectRatio: "16:9" } } : {}),
      },
    }),
  });
  const j: any = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error?.message || `Gemini trả lỗi ${r.status} khi sinh ảnh (${model})`);
  const parts = j?.candidates?.[0]?.content?.parts || [];
  for (const p of parts) {
    if (p?.inlineData?.data) return Buffer.from(p.inlineData.data, "base64");
  }
  throw new Error(`Gemini (${model}) không trả ảnh trong kết quả.`);
}

async function geminiImage(key: string, model: string, prompt: string): Promise<Buffer> {
  try {
    return await geminiImageOnce(key, model, prompt, true);
  } catch (e) {
    // Model cũ không nhận imageConfig — thử lại không kèm tham số này.
    if (e instanceof Error && /imageConfig|aspectRatio|Unknown name|Invalid JSON payload/i.test(e.message)) {
      return geminiImageOnce(key, model, prompt, false);
    }
    throw e;
  }
}

/** Đọc dòng tiêu đề lớn trong ảnh bằng Gemini vision
 *  (best-effort — lỗi/trống thì trả null, nơi gọi tự quyết). */
export async function readCoverTitle(key: string, buf: Buffer): Promise<string | null> {
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${VISION_MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { inlineData: { mimeType: "image/jpeg", data: buf.toString("base64") } },
            { text: "What is the main large title text in this cover image? Reply with ONLY that title text, nothing else." },
          ],
        }],
        generationConfig: { temperature: 0 },
      }),
    });
    const j: any = await r.json().catch(() => null);
    if (!r.ok) return null;
    const text = j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("").trim();
    return text || null;
  } catch {
    return null;
  }
}

function foldText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Tiêu đề đọc được có khớp tên kỳ vọng không (lỏng: một
 *  phía chứa phía kia sau khi gấp dấu/ký tự — bìa có thể kèm
 *  hậu tố ngắn như "Pro"/"Premium" tách dòng). */
export function coverTitleMatches(expected: string, read: string | null): boolean {
  if (!read) return false;
  const e = foldText(expected);
  const r = foldText(read);
  if (!e || !r) return false;
  if (r.includes(e)) return true;
  // Đọc thiếu vài từ cuối vẫn chấp nhận nếu phần đọc được là
  // tiền tố đủ dài (>= 70%) của tên kỳ vọng.
  return e.startsWith(r) && r.length >= Math.floor(e.length * 0.7);
}

/** Chuẩn hoá về đúng khổ bìa chi tiết 1600x860 JPEG. */
export async function normalizeCover(buf: Buffer): Promise<Buffer> {
  return sharp(buf)
    .resize(COVER_W, COVER_H, { fit: "cover", position: "centre" })
    .jpeg({ quality: 88 })
    .toBuffer();
}

export interface GeneratedCover {
  /** Buffer JPEG đã chuẩn hoá khổ bìa. */
  buf: Buffer;
  model: string;
  /** Tiêu đề đọc lại được từ ảnh cuối (null = lớp kiểm không chạy được). */
  readTitle: string | null;
  /** Số lần sinh đã dùng (2 = phải sinh lại vì sai chữ). */
  attempts: number;
}

/**
 * Sinh bìa cho 1 sản phẩm: thử lần lượt các model sinh ảnh;
 * mỗi model sinh xong thì kiểm chữ — sai rõ ràng thì sinh
 * lại 1 lần với prompt nhấn mạnh chính tả; lần 2 vẫn sai thì
 * vẫn trả ảnh tốt nhất (kèm readTitle để báo cáo trung thực)
 * thay vì làm job chết — admin xem trước/đổi lại được.
 */
export async function generateProductCover(input: {
  name: string;
  categoryName?: string | null;
  tagline?: string | null;
}): Promise<GeneratedCover> {
  const resolved = await resolveAiCoverKey();
  if (!resolved) {
    throw new Error(
      "Chưa có key Gemini khả dụng — dán key ở Cấu hình Chat AI (Setting discord_chat_ai_api_key) trước khi sinh bìa.",
    );
  }
  const title = coverTitleFor(input.name);
  const basePrompt = buildCoverPrompt(title, input.name, input.categoryName, input.tagline);
  let lastError: Error | null = null;

  for (const model of IMAGE_MODELS) {
    let attempts = 0;
    let prompt = basePrompt;
    let best: { buf: Buffer; readTitle: string | null } | null = null;
    while (attempts < 2) {
      attempts++;
      try {
        const raw = await geminiImage(resolved.key, model, prompt);
        const buf = await normalizeCover(raw);
        const readTitle = await readCoverTitle(resolved.key, buf);
        best = { buf, readTitle };
        if (readTitle === null || coverTitleMatches(title, readTitle)) {
          return { buf, model, readTitle, attempts };
        }
        // Sai chữ rõ ràng: sinh lại với nhấn mạnh chính tả.
        prompt = `${basePrompt} CRITICAL: the title must be spelled EXACTLY "${title}" — double-check every letter before rendering.`;
      } catch (e) {
        lastError = e instanceof Error ? e : new Error(String(e));
        break; // lỗi gọi model (key/quota/mạng) — sang model kế tiếp
      }
    }
    if (best) {
      return { buf: best.buf, model, readTitle: best.readTitle, attempts };
    }
  }
  throw lastError || new Error("Không sinh được ảnh bìa — thử lại sau.");
}

/** Sinh bìa + lưu vào kho media, trả URL /media/<id>. KHÔNG
 *  tự gắn vào sản phẩm — nơi gọi quyết định gắn luôn hay để
 *  nháp chờ admin duyệt (luật: sinh lỗi/không duyệt thì ảnh
 *  đang dùng không được mất). */
export async function generateAndStoreProductCover(input: {
  name: string;
  categoryName?: string | null;
  tagline?: string | null;
}): Promise<{ url: string; model: string; readTitle: string | null; attempts: number }> {
  const gen = await generateProductCover(input);
  const stored = await storeUploadedImage(gen.buf, false);
  return { url: stored.url, model: gen.model, readTitle: gen.readTitle, attempts: gen.attempts };
}

/** Khoá Setting giữ bìa AI NHÁP (đã sinh, chờ admin duyệt)
 *  của 1 sản phẩm — không đổi schema, dọn bằng cách set rỗng. */
export function aiCoverDraftKey(productId: number): string {
  return `ai_cover_draft_${productId}`;
}

/**
 * Gắn bìa phải đồng bộ CẢ hai trường: trang chi tiết ưu tiên
 * ảnh đầu của mảng `images` (JSON) trước `imageUrl` (bài học
 * Youtube Premium 2026-12-05: chỉ đổi imageUrl thì trang vẫn
 * hiện ảnh cũ trong images). Hàm này trả JSON images mới với
 * bìa url đứng đầu, giữ các ảnh phụ còn lại (bỏ trùng).
 */
export function imagesWithCoverFirst(imagesJson: string | null | undefined, coverUrl: string): string {
  let arr: string[] = [];
  try {
    const parsed = JSON.parse(imagesJson || "[]");
    if (Array.isArray(parsed)) arr = parsed.filter((x) => typeof x === "string" && x && x !== coverUrl);
  } catch {
    arr = [];
  }
  return JSON.stringify([coverUrl, ...arr]);
}

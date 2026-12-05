import { prisma } from "./db";
import { formatVnd } from "./discord-money";
import { shopGuildDirectory } from "./discord-directory";
import { getSettings, getSiteUrl } from "./settings";
import { ticketGuildId } from "./tickets";
import { listPuniBoostPackages, type PuniBoostPackageRow } from "./puni-boost";
import { unwrapDecorImg } from "./puni-decor-web";
import {
  createPuniPricePostJob,
  findBlockingPuniPricePostJob,
  getPuniPricePostJob,
} from "./puni-store-db";

/**
 * ĐĂNG GIÁ SẢN PHẨM LÊN KÊNH DISCORD (Tín lệnh 2026-12-04 11:04 +
 * chỉnh 11:08 — tin Components V2): chủ shop ở /tinklh (Sản phẩm &
 * Giá cho Premium/Decor, Nguồn cung cấp cho Boost) bấm "Đăng
 * Discord" -> chọn kênh trong guild -> module này:
 *  1. Đối chiếu kênh với thư mục guild LIVE (lib/discord-directory
 *     — bot bán hàng quét kênh bằng Discord REST, cache 60s).
 *  2. KIỂM QUYỀN bot ở kênh đích bằng REST (thuật toán quyền
 *     Discord chuẩn: role -> overwrite) — thiếu Xem/Đăng là báo
 *     lỗi rõ NGAY, không xếp job mù. Bot còn kiểm lại lần nữa lúc
 *     đăng (2 lớp).
 *  3. Dựng payload giá theo họ sản phẩm (hàm THUẦN bên dưới, test
 *     ở scripts/test-price-post.ts) rồi ghi PricePostJob vào DB
 *     bot — poller bot bán hàng đăng tin V2 + nút "Mua hàng".
 * Chống trùng: job PENDING cùng (họ, sản phẩm, kênh) hoặc job DONE
 * trong 3 phút gần nhất -> từ chối tạo job mới.
 */

export type PricePostFamily = "PREMIUM_BOT" | "PREMIUM_WEB" | "BOOST" | "DECOR";

export interface PricePostPayload {
  title: string;
  description: string | null;
  /** ICON sản phẩm (trường logo vuông ở admin) -> thumbnail của section đầu. */
  iconUrl: string | null;
  /** BÌA LỚN (trường ảnh bìa ở admin) -> media gallery dưới khối quyền lợi. */
  imageUrl: string | null;
  color: number | null;
  priceLines: { label: string; priceText: string }[];
  /** Quyền lợi chiết từ dữ liệu thật của sản phẩm (xem extractBenefitLines). */
  benefits: string[];
  note: string | null;
}

/** Discord chỉ hiển thị ảnh từ URL https tuyệt đối, trong khi
 *  ảnh admin tải lên được lưu dạng đường dẫn tương đối
 *  (/api/activity/pimg/...) — hàm THUẦN này gắn origin của web
 *  vào các URL tương đối trong payload; URL lạ/không hợp lệ ->
 *  null (bỏ vị trí ảnh đó, tin vẫn đăng). */
export function absolutizePricePostImages(payload: PricePostPayload, origin: string): PricePostPayload {
  const base = (origin || "https://punistore.com").replace(/\/+$/, "");
  const fix = (u: string | null): string | null => {
    if (!u) return null;
    if (u.startsWith("/")) return `${base}${u}`;
    if (/^https:\/\/[^\s"'<>]+$/i.test(u)) return u;
    return null;
  };
  return { ...payload, iconUrl: fix(payload.iconUrl), imageUrl: fix(payload.imageUrl) };
}

/** Chiết danh sách QUYỀN LỢI từ text mô tả thật của sản phẩm:
 *  mô tả dạng danh sách (nhiều dòng ngắn, có/không gạch đầu dòng)
 *  -> các dòng quyền lợi; mô tả dạng đoạn văn xuôi -> [] (khi đó
 *  mô tả được hiện nguyên dạng, KHÔNG gán nhãn "Gói bao gồm" cho
 *  văn xuôi và TUYỆT ĐỐI không bịa quyền lợi). */
export function extractBenefitLines(text: string | null | undefined): string[] {
  if (!text) return [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s•\-*–—+✓✔>]+/, "").trim())
    .filter((l) => l.length >= 4 && l.length <= 160);
  const unique = [...new Set(lines)];
  return unique.length >= 2 ? unique.slice(0, 8) : [];
}

/** Bóc thẻ HTML khỏi mô tả sản phẩm web -> text thuần cho Discord. */
export function stripHtmlText(html: string | null | undefined, max = 600): string | null {
  if (!html) return null;
  const text = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
  return text || null;
}

/** "#3178fc" -> 0x3178fc; sai dạng -> null. */
export function parseHexColor(s: string | null | undefined): number | null {
  if (!s) return null;
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  return m ? parseInt(m[1], 16) : null;
}

/** Nguồn "Gói bao gồm" MỚI (Tín lệnh 2026-12-05 13:56): nội
 *  dung lấy từ trường THÔNG TIN GÓI RIÊNG của từng gói đang
 *  bán (PremiumVariant.detail) — gộp các dòng quyền lợi của
 *  mọi gói đang bật, trùng thì lấy 1 lần. Gói KHÔNG điền thì
 *  không đóng góp dòng nào; KHÔNG gói nào điền -> benefits
 *  rỗng -> tin KHÔNG có khối "Gói bao gồm" (đúng luật card
 *  trên web: không điền thì không hiện). KHÔNG còn suy từ mô
 *  tả sản phẩm như trước 2026-12-05. */
export function extractVariantBenefitLines(
  variants: { active: boolean; detail?: string | null }[],
): string[] {
  const texts = variants
    .filter((v) => v.active && v.detail && v.detail.trim())
    .map((v) => stripHtmlText(v.detail, 900))
    .filter((x): x is string => !!x);
  if (!texts.length) return [];
  return extractBenefitLines(texts.join("\n"));
}

export function buildPremiumBotPayload(
  product: { name: string; description?: string | null; categoryName?: string | null },
  variants: { name: string; priceVnd: number | string; active: boolean; detail?: string | null }[],
): PricePostPayload {
  const priceLines = variants
    .filter((v) => v.active)
    .map((v) => ({ label: v.name, priceText: formatVnd(Number(v.priceVnd) || 0) }));
  if (!priceLines.length) {
    throw new Error(`Sản phẩm "${product.name}" chưa có gói nào đang bán — bật ít nhất 1 gói rồi đăng lại.`);
  }
  const descText = stripHtmlText(product.description, 900);
  const benefits = extractVariantBenefitLines(variants);
  return {
    title: product.name,
    description:
      benefits.length > 0
        ? null
        : descText || (product.categoryName ? `Thuộc danh mục ${product.categoryName} tại Puni Store.` : null),
    // Catalog bot hiện KHÔNG có trường ảnh cho sản phẩm -> 2 vị
    // trí ảnh để trống, tin vẫn đăng (chỉ có chữ + giá).
    iconUrl: null,
    imageUrl: null,
    color: null,
    priceLines,
    benefits,
    note: null,
  };
}

export function buildPremiumWebPayload(
  product: {
    name: string;
    tagline?: string | null;
    description?: string | null;
    imageUrl?: string | null;
    logoUrl?: string | null;
    color?: string | null;
  },
  variants: { name: string; price: number; active: boolean; detail?: string | null }[],
): PricePostPayload {
  const priceLines = variants
    .filter((v) => v.active)
    .map((v) => ({ label: v.name, priceText: formatVnd(v.price) }));
  if (!priceLines.length) {
    throw new Error(`Sản phẩm "${product.name}" chưa có gói nào đang bán — bật ít nhất 1 gói rồi đăng lại.`);
  }
  const descText = stripHtmlText(product.description, 1200);
  const benefits = extractVariantBenefitLines(variants);
  const tagline = stripHtmlText(product.tagline, 300);
  return {
    title: product.name,
    description: benefits.length > 0 ? tagline : tagline || descText,
    // Ảnh lấy TỰ ĐỘNG từ trường ảnh admin đã tải lên: logo vuông
    // -> icon (thumbnail), ảnh bìa -> banner lớn; sản phẩm chỉ có
    // 1 ảnh thì dùng ảnh đó cho cả 2 vị trí.
    iconUrl: product.logoUrl || product.imageUrl || null,
    imageUrl: product.imageUrl || product.logoUrl || null,
    color: parseHexColor(product.color),
    priceLines,
    benefits,
    note: null,
  };
}

/** Payload Boost: dòng giá mẫu theo từng thời hạn (gói nhỏ nhất +
 *  mốc 24 boost + gói lớn nhất) và ghi chú đơn giá/boost tính từ
 *  gói 2 boost thật — không hardcode giá. */
export function buildBoostPayload(
  packages: PuniBoostPackageRow[],
  anchorDescription?: string | null,
): PricePostPayload {
  const active = packages.filter((p) => p.active);
  if (!active.length) throw new Error("Chưa có gói Boost nào đang bán — bật gói ở mục Gói Boost rồi đăng lại.");
  const priceLines: { label: string; priceText: string }[] = [];
  for (const months of [1, 3]) {
    const rows = active.filter((p) => p.months === months).sort((a, b) => a.boosts - b.boosts);
    if (!rows.length) continue;
    const picks: PuniBoostPackageRow[] = [];
    for (const cand of [rows[0], rows.find((r) => r.boosts === 24), rows[rows.length - 1]]) {
      if (cand && !picks.includes(cand)) picks.push(cand);
    }
    for (const p of picks) {
      priceLines.push({ label: `${p.boosts} Boost · ${months} tháng`, priceText: formatVnd(p.priceVnd) });
    }
  }
  const rates = [1, 3]
    .map((m) => {
      const r = active.find((p) => p.months === m && p.boosts === 2);
      return r ? `${formatVnd(r.priceVnd / 2)}/boost (${m} tháng)` : null;
    })
    .filter((x): x is string => !!x);
  const anchorText = stripHtmlText(anchorDescription, 900);
  const benefits = extractBenefitLines(anchorText);
  return {
    title: "Boost Discord",
    description:
      benefits.length > 0
        ? null
        : anchorText ||
          "Nâng cấp server Discord: mở khoá chất lượng stream, âm thanh và đặc quyền theo cấp độ boost của server.",
    // Sản phẩm neo Boost nằm ở catalog bot (không có trường ảnh)
    // -> 2 vị trí ảnh để trống như Premium catalog bot.
    iconUrl: null,
    imageUrl: null,
    color: null,
    priceLines,
    benefits,
    note: rates.length
      ? `Giá nhân thẳng theo số boost — ${rates.join(" · ")}. Chọn từ 2 đến 200 boost khi mua.`
      : "Chọn từ 2 đến 200 boost khi mua.",
  };
}

export function buildDecorPayload(
  collection: { name: string; bannerUrl?: string | null },
  stats: { productCount: number; minPrice: number | null; maxPrice: number | null },
): PricePostPayload {
  if (!stats.productCount || stats.minPrice == null || stats.maxPrice == null) {
    throw new Error(`Bộ sưu tập "${collection.name}" chưa có món nào đang bán — chưa đăng được.`);
  }
  return {
    title: collection.name,
    description: `Bộ sưu tập trang trí Discord — ${stats.productCount} món đang bán tại Puni Store.`,
    // Bộ sưu tập chỉ có 1 ảnh (bìa bộ) -> dùng cho cả icon lẫn
    // banner lớn theo chốt của Tín.
    iconUrl: collection.bannerUrl || null,
    imageUrl: collection.bannerUrl || null,
    color: null,
    priceLines: [
      {
        label: "Giá mỗi món",
        priceText:
          stats.minPrice === stats.maxPrice
            ? formatVnd(stats.minPrice)
            : `${formatVnd(stats.minPrice)} – ${formatVnd(stats.maxPrice)}`,
      },
    ],
    benefits: [],
    note: null,
  };
}

// ---------- Kiểm quyền bot ở kênh đích (Discord REST) ----------

export const PERM_VIEW_CHANNEL = BigInt(1024);
export const PERM_SEND_MESSAGES = BigInt(2048);
const PERM_ADMINISTRATOR = BigInt(8);

export interface PermOverwrite {
  id: string;
  /** 0 = role, 1 = member. */
  type: number;
  allow: string;
  deny: string;
}

/** Thuật toán quyền kênh chuẩn của Discord: quyền nền từ
 *  @everyone + các role của bot -> overwrite @everyone -> overwrite
 *  role (deny gộp rồi allow gộp) -> overwrite member. Hàm THUẦN. */
export function computeChannelPerms(input: {
  guildId: string;
  botUserId: string;
  botRoleIds: string[];
  roles: { id: string; permissions: string }[];
  overwrites: PermOverwrite[];
}): { view: boolean; send: boolean } {
  let perms = BigInt(0);
  for (const r of input.roles) {
    if (r.id === input.guildId || input.botRoleIds.includes(r.id)) {
      perms |= BigInt(r.permissions || "0");
    }
  }
  if (perms & PERM_ADMINISTRATOR) return { view: true, send: true };
  const ow = input.overwrites || [];
  const everyone = ow.find((o) => o.type === 0 && o.id === input.guildId);
  if (everyone) perms = (perms & ~BigInt(everyone.deny || "0")) | BigInt(everyone.allow || "0");
  let allowAll = BigInt(0);
  let denyAll = BigInt(0);
  for (const o of ow) {
    if (o.type === 0 && input.botRoleIds.includes(o.id)) {
      allowAll |= BigInt(o.allow || "0");
      denyAll |= BigInt(o.deny || "0");
    }
  }
  perms = (perms & ~denyAll) | allowAll;
  const member = ow.find((o) => o.type === 1 && o.id === input.botUserId);
  if (member) perms = (perms & ~BigInt(member.deny || "0")) | BigInt(member.allow || "0");
  return {
    view: (perms & PERM_VIEW_CHANNEL) !== BigInt(0),
    send: (perms & PERM_SEND_MESSAGES) !== BigInt(0),
  };
}

const API_BASE = process.env.DISCORD_API_BASE || "https://discord.com/api/v10";
let cachedBotId: string | null = null;

async function discordGet(token: string, path: string): Promise<any> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bot ${token}` },
    signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (data && (data.message || data.code)) || `HTTP ${res.status}`;
    throw new Error(`Discord API GET ${path}: ${msg}`);
  }
  return data;
}

/** Kiểm bot bán hàng có Xem + Đăng được ở kênh đích không — gọi
 *  TRƯỚC khi xếp job để admin nhận lỗi rõ ngay trên giao diện. */
export async function checkShopBotCanPost(
  channelId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const s = await getSettings();
    const token = s.discord_bot_token || "";
    if (!token) return { ok: false, error: "Chưa cấu hình token bot bán hàng — không kiểm tra quyền đăng được." };
    const guildId = ticketGuildId(s);
    const channel = await discordGet(token, `/channels/${channelId}`);
    if (!channel || (channel.type !== 0 && channel.type !== 5)) {
      return { ok: false, error: "Kênh đích không phải kênh văn bản của server — chọn kênh khác." };
    }
    if (String(channel.guild_id || "") !== String(guildId)) {
      return { ok: false, error: "Kênh đích không thuộc server của shop — chọn kênh khác." };
    }
    if (!cachedBotId) {
      const me = await discordGet(token, "/users/@me");
      cachedBotId = String(me?.id || "");
    }
    if (!cachedBotId) return { ok: false, error: "Không đọc được thông tin bot từ Discord — thử lại sau." };
    const [member, roles] = await Promise.all([
      discordGet(token, `/guilds/${guildId}/members/${cachedBotId}`),
      discordGet(token, `/guilds/${guildId}/roles`),
    ]);
    const perms = computeChannelPerms({
      guildId,
      botUserId: cachedBotId,
      botRoleIds: Array.isArray(member?.roles) ? member.roles.map(String) : [],
      roles: Array.isArray(roles) ? roles.map((r: any) => ({ id: String(r.id), permissions: String(r.permissions || "0") })) : [],
      overwrites: Array.isArray(channel.permission_overwrites)
        ? channel.permission_overwrites.map((o: any) => ({
            id: String(o.id),
            type: Number(o.type) || 0,
            allow: String(o.allow || "0"),
            deny: String(o.deny || "0"),
          }))
        : [],
    });
    if (!perms.view) {
      return { ok: false, error: "Bot bán hàng KHÔNG xem được kênh đã chọn — cấp quyền Xem kênh cho bot ở kênh đó rồi đăng lại." };
    }
    if (!perms.send) {
      return { ok: false, error: "Bot bán hàng KHÔNG có quyền Đăng tin ở kênh đã chọn — cấp quyền Gửi tin nhắn cho bot ở kênh đó rồi đăng lại." };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `Không kiểm tra được quyền của bot ở kênh đích: ${e instanceof Error ? e.message : String(e)}` };
  }
}

// ---------- Xếp job + đọc trạng thái ----------

export interface EnqueuePricePostResult {
  jobId: string;
  channelName: string;
  title: string;
}

/** Nạp dữ kiện + dựng payload theo họ sản phẩm. Ném Error với câu
 *  lỗi rõ cho admin khi dữ kiện không đăng được. */
async function buildPayloadForFamily(
  family: PricePostFamily,
  refId: string,
): Promise<{ productRef: string; payload: PricePostPayload }> {
  if (family === "PREMIUM_BOT") {
    const { listShopCatalog } = await import("./shop-catalog");
    const catalog = await listShopCatalog();
    const product = catalog.products.find((p) => p.id === refId);
    if (!product) throw new Error("Không tìm thấy sản phẩm trong catalog bot — tải lại trang rồi thử lại.");
    return {
      productRef: product.id,
      payload: buildPremiumBotPayload(product, catalog.variants.filter((v) => v.productId === product.id)),
    };
  }
  if (family === "PREMIUM_WEB") {
    const id = Math.floor(Number(refId)) || 0;
    const product = await prisma.premiumProduct.findUnique({
      where: { id },
      include: { variants: { orderBy: { id: "asc" } } },
    });
    if (!product) throw new Error("Không tìm thấy sản phẩm web — tải lại trang rồi thử lại.");
    if (product.providerId != null) {
      throw new Error("Đây là món trang trí (decor) — hãy đăng theo BỘ SƯU TẬP ở mục Trang trí bên dưới.");
    }
    return { productRef: String(product.id), payload: buildPremiumWebPayload(product, product.variants) };
  }
  if (family === "BOOST") {
    const packages = await listPuniBoostPackages(false);
    let anchorDescription: string | null = null;
    try {
      const { listShopCatalog } = await import("./shop-catalog");
      const catalog = await listShopCatalog();
      anchorDescription = catalog.products.find((p) => p.slug === "boost-discord")?.description || null;
    } catch {
      anchorDescription = null;
    }
    return { productRef: "boost", payload: buildBoostPayload(packages, anchorDescription) };
  }
  // DECOR
  const id = Math.floor(Number(refId)) || 0;
  const collection = await prisma.premiumCategory.findUnique({ where: { id } });
  if (!collection || !/^(cc-|ss-)/.test(collection.slug)) {
    throw new Error("Không tìm thấy bộ sưu tập decor — tải lại trang rồi thử lại.");
  }
  const [count, agg] = await Promise.all([
    prisma.premiumProduct.count({ where: { categoryId: id, providerId: { not: null }, active: true } }),
    prisma.premiumVariant.aggregate({
      where: {
        active: true,
        price: { gt: 0 },
        product: { active: true, providerId: { not: null }, categoryId: id },
      },
      _min: { price: true },
      _max: { price: true },
    }),
  ]);
  return {
    productRef: String(collection.id),
    payload: buildDecorPayload(
      { name: collection.name, bannerUrl: unwrapDecorImg(collection.bannerUrl) },
      { productCount: count, minPrice: agg._min.price, maxPrice: agg._max.price },
    ),
  };
}

/** Toàn bộ đường xếp job đăng giá: đối chiếu kênh -> kiểm quyền ->
 *  dựng payload -> chống trùng -> ghi job. Ném Error (câu lỗi rõ)
 *  ở mọi điểm chặn; thành công trả jobId để UI poll kết quả. */
export async function enqueuePricePost(input: {
  family: PricePostFamily;
  refId: string;
  channelId: string;
}): Promise<EnqueuePricePostResult> {
  const channelId = String(input.channelId || "").trim();
  if (!/^\d{5,25}$/.test(channelId)) throw new Error("Kênh đích không hợp lệ — chọn lại kênh.");
  const directory = await shopGuildDirectory();
  if (!directory.ok) {
    throw new Error(directory.error || "Không tải được danh sách kênh của server — thử lại sau.");
  }
  let channelName: string | null = null;
  for (const g of directory.groups) {
    const hit = g.channels.find((c) => c.id === channelId);
    if (hit) {
      channelName = hit.name;
      break;
    }
  }
  if (!channelName) throw new Error("Kênh đã chọn không còn trong danh sách kênh của server — tải lại trang rồi chọn lại.");
  const perm = await checkShopBotCanPost(channelId);
  if (!perm.ok) throw new Error(perm.error);
  const built = await buildPayloadForFamily(input.family, String(input.refId || ""));
  const productRef = built.productRef;
  const payload = absolutizePricePostImages(built.payload, (await getSiteUrl().catch(() => "")) || "https://punistore.com");
  const blocking = await findBlockingPuniPricePostJob({ kind: input.family, productRef, channelId });
  if (blocking) {
    throw new Error(
      blocking.status === "PENDING"
        ? `"${payload.title}" đang có 1 lệnh đăng vào kênh #${channelName} chờ bot đăng — chờ ít giây rồi xem kết quả, đừng bấm lại.`
        : `"${payload.title}" vừa được đăng vào kênh #${channelName} cách đây ít phút — chờ thêm rồi hãy đăng lại để khỏi trùng tin trong kênh.`,
    );
  }
  const { id } = await createPuniPricePostJob({
    kind: input.family,
    productRef,
    channelId,
    payload: payload as unknown as Record<string, unknown>,
  });
  return { jobId: id, channelName, title: payload.title };
}

export interface PricePostStatusView {
  state: "pending" | "done" | "failed";
  message: string;
}

/** Trạng thái 1 job cho UI poll: bot quét mỗi 30s nên PENDING là
 *  bình thường; FAILED = lượt thử gần nhất lỗi (bot tự thử lại
 *  theo backoff) — hiện nguyên văn lỗi để admin xử lý (vd quyền). */
export async function getPricePostStatusView(jobId: string): Promise<PricePostStatusView | null> {
  const job = await getPuniPricePostJob(jobId);
  if (!job) return null;
  if (job.status === "DONE") {
    return { state: "done", message: `Đã đăng lên Discord (mã tin ${job.messageId || "—"}).` };
  }
  if (job.status === "FAILED") {
    return {
      state: "failed",
      message: `Bot chưa đăng được (đã thử ${job.attempts} lần): ${job.lastError || "lỗi không rõ"} — bot sẽ tự thử lại; nếu là lỗi quyền, cấp quyền cho bot ở kênh đích rồi chờ lượt thử lại.`,
    };
  }
  return { state: "pending", message: "Đã xếp hàng — bot sẽ đăng trong ít giây…" };
}

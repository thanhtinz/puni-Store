import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { userByApiKey } from "@/lib/auth";
import { createPremiumOrder } from "@/lib/orders";
import { vnd, genCode } from "@/lib/format";
import { getBoltcoinConfig, BoltcoinCreateOrder, BoltcoinEnabledNetworks, pollBoltcoinDeposit, parseBoltcoinData } from "@/lib/boltcoin";
import { usdtDepositRate } from "@/lib/rates";
import { failDeposit } from "@/lib/wallet";
import { variantSoldOut } from "@/lib/variant-stock";
import { moduleOn } from "@/lib/modules";
import { rateLimitExceeded, rateLimitExceededShared, clientIp } from "@/lib/rate-limit";
import { ipAllowed, ipWhitelistActive } from "@/lib/ip-match";
import { readBodyCapped } from "@/lib/http-body";
import { getSettings, siteUrlFromSettings } from "@/lib/settings";
import { sepayDataOf } from "@/lib/sepay";
import { getActiveFlashSale } from "@/lib/flash";
import { GROUP_LABELS } from "@/lib/stats";
import { SS_TYPE_LABELS } from "@/lib/subsavr";
import { vietqrWithAmount } from "@/lib/vietqr";
import QRCode from "qrcode";

/** GĐ3 (lệnh Tín 2026-11-28): tiền lõi của shop là VNĐ NGUYÊN — mọi
 *  số tiền MCP phơi ra đều là VNĐ (price_vnd / balance_vnd / total_vnd /
 *  amount_vnd), định dạng qua vnd() của lib/format. Quy đổi ngoại tệ
 *  chỉ còn tại cổng Boltcoin (USDT) khi tạo lệnh nạp USDT. */

/**
 * MCP SERVER CHO KHÁCH (lệnh Tín 2026-11-14 21:23, học theo mẫu dán-link): khách dán
 * API key cá nhân vào bất kỳ AI nào hỗ trợ MCP (Claude, ChatGPT, Cursor...)
 * rồi nhắn trực tiếp với AI để XEM SẢN PHẨM và MUA HÀNG — tiền trừ thẳng ví
 * trên web. Endpoint: POST /api/mcp (JSON-RPC 2.0, MCP Streamable HTTP,
 * stateless — trả application/json cho từng message).
 *
 * BẢO MẬT NHIỀU LỚP (cùng chuẩn API v2):
 *  1) Chỉ POST, body có cap byte cứng (readBodyCapped) trước mọi xử lý.
 *  2) Xác thực bằng API key cá nhân (header Authorization: Bearer /
 *     X-API-Key) qua userByApiKey — key sai/bị khoá = 401.
 *  3) Whitelist IP theo từng key (Hồ sơ → Kết nối API) — chặn 403 + ghi log.
 *  4) Cổng module "api": tắt module là chặn ở máy chủ.
 *  5) Rate limit theo IP + theo key, bản DB-shared fail-closed.
 *  6) Mua hàng chạy qua ĐÚNG createPremiumOrder như đơn web/API (kiểm kho,
 *     trường bắt buộc, số dư, flash/khuyến mãi trong transaction) — MCP
 *     không có đường trừ tiền riêng. Lỗi nội bộ (Prisma/DB) bị che, chỉ trả
 *     thông điệp nghiệp vụ an toàn như API v2.
 */

const PROTOCOL_VERSIONS = ["2024-11-05", "2025-03-26", "2025-06-18"];
const SERVER_INFO = { name: "puni-store", title: "Puni Store", version: "1.0.0" };

type JsonRpcReq = { jsonrpc?: string; id?: string | number | null; method?: string; params?: any };

const rpcError = (id: string | number | null, code: number, message: string) =>
  NextResponse.json({ jsonrpc: "2.0", id, error: { code, message } }, { status: 200 });
const rpcResult = (id: string | number | null, result: unknown) =>
  NextResponse.json({ jsonrpc: "2.0", id, result });
const toolText = (data: unknown) => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});
const toolError = (message: string) => ({
  content: [{ type: "text", text: JSON.stringify({ error: message }) }],
  isError: true,
});

/** Mã tài sản USDT trong Trust Wallet (deep link link.trustwallet.com/send)
 *  theo mạng nội bộ của cổng Boltcoin — hợp đồng USDT chuẩn trên từng mạng. */
const TRUST_USDT_ASSET: Record<string, string> = {
  TRON: "c195_tTR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
  ETHEREUM: "c60_t0xdAC17F958D2ee523a2206206994597C13D831ec7",
  BSC: "c714_t0x55d398326f99059fF775485246999027B3197955",
  POLYGON: "c966_t0xc2132D05D31c914a87C6611C10748AEb04B58e8F",
  BASE: "c8453_t0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
  SOLANA: "c501_tEs9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
};

/** Link mở thẳng Trust Wallet đã điền sẵn địa chỉ + số USDT của lệnh nạp;
 *  mạng lạ/chưa rõ mã tài sản thì trả null (khách dùng địa chỉ + trang
 *  thanh toán thay thế). */
function trustWalletLink(network: string, address: string, amount: string): string | null {
  const asset = TRUST_USDT_ASSET[String(network || "").toUpperCase()];
  if (!asset || !address || !amount) return null;
  const q = new URLSearchParams({ asset, address, amount });
  return `https://link.trustwallet.com/send?${q}`;
}

/** Kết quả tool kèm ẢNH QR (PNG) của payload thanh toán để AI hiện thẳng
 *  trong câu trả lời; sinh QR lỗi thì lùi về kết quả chữ như cũ. */
async function toolWithQr(data: unknown, qrPayload: string | null) {
  const text = { type: "text", text: JSON.stringify(data, null, 2) };
  if (!qrPayload) return { content: [text] };
  try {
    const png = await QRCode.toBuffer(qrPayload, { margin: 1, width: 280 });
    return { content: [text, { type: "image", data: png.toString("base64"), mimeType: "image/png" }] };
  } catch {
    return { content: [text] };
  }
}

const plain = (html: string | null | undefined) =>
  (html || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

/** Khu vực của một sản phẩm theo nhóm gói đầu tiên — nhãn phía KHÁCH,
 *  tuyệt đối không lộ tên nguồn (subsavr -> "Trang trí Discord",
 *  cùng nhãn với catalog bot). */
function productGroupOf(p: { variants: { providerGroup: string | null }[] }): string | null {
  return p.variants.find((v) => v.providerGroup)?.providerGroup || null;
}
function productAreaLabel(p: { variants: { providerGroup: string | null }[] }): string {
  const g = productGroupOf(p);
  if (!g) return "Tài khoản Premium";
  return g === "subsavr" ? "Trang trí Discord" : (GROUP_LABELS[g] || g);
}
function productUrl(p: { slug: string; variants: { providerGroup: string | null }[] }): string {
  // Trang trí Discord bán qua bot Discord (web shop của khu đã gỡ
  // cùng nguồn decor đời đầu 2026-11-28) — không còn trang bán riêng trên web.
  return `/premium/${p.slug}`;
}
function productTypeLabel(p: { providerKind: string | null; variants: { providerGroup: string | null }[] }): string | undefined {
  if (productGroupOf(p) === "subsavr" && p.providerKind) return SS_TYPE_LABELS[p.providerKind] || p.providerKind;
  return undefined;
}

/** Từ khoá khách thường gõ theo KHU VỰC -> nhóm gói tương ứng. Thiếu
 *  lớp này thì sản phẩm mà tên không chứa từ khoá (vd trang trí Discord:
 *  tên là tên nhân vật) sẽ không bao giờ được tìm thấy — lỗi "MCP không
 *  cập nhật dịch vụ mới" Tín bắt 2026-11-18. */
const AREA_ALIASES: Record<string, string[]> = {
  subsavr: ["discord", "trang trí", "trang tri", "decoration", "decor", "nameplate", "profile effect", "hiệu ứng hồ sơ", "khung hồ sơ", "avatar decoration"],
};

/** Các nhóm nguồn đã GỠ khỏi web (lệnh Tín 2026-11-24; top-up gỡ
 *  2026-11-23): sản phẩm/gói thuộc các nhóm này không bao giờ xuất qua
 *  MCP nữa — chặn cứng ở lớp catalog + create_order, không chỉ dựa vào
 *  cờ active. */
const MCP_REMOVED_GROUPS = ["gamekeys", "giftcards", "manual", "telegram_stars", "telegram_premium", "steam_topup", "steam_gift", "topups", "cheapcord"];
function areaGroupsForQuery(query: string): string[] {
  const q = query.toLowerCase().trim();
  if (q.length < 3) return [];
  return Object.entries(AREA_ALIASES)
    .filter(([, aliases]) => aliases.some((a) => q.includes(a) || a.includes(q)))
    .map(([g]) => g);
}

const TOOLS = [
  {
    name: "search_products",
    description:
      "Search the Puni Store catalog (digital products: premium accounts and Discord decorations — avatar decorations, nameplates, profile effects and profile frames). The query also matches area words (e.g. 'discord') and collection/category names. Returns products with their area, packages (variant_id, price in Vietnamese dong (VND, integer), warranty, sold-out state). Use this first to find what the user wants.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Optional keyword matched against product/package names (e.g. 'youtube', 'netflix', 'steam'). Empty = list the catalog." },
        limit: { type: "number", description: "Max products to return (default 20, max 50)." },
      },
    },
  },
  {
    name: "get_product",
    description: "Get full details of one product by product_id or slug: description, purchase note, and every package.",
    inputSchema: {
      type: "object",
      properties: {
        product_id: { type: "number", description: "Product id from search_products." },
        slug: { type: "string", description: "Product slug from search_products (alternative to product_id)." },
      },
    },
  },
  {
    name: "get_balance",
    description: "Check the wallet balance of the account that owns this API key. Orders are charged to this balance.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "create_deposit",
    description:
      "Create a deposit to top up the account wallet. Two methods: 'usdt' (default, via Boltcoin) returns a deposit code, the exact USDT amount, the payment address as copyable text, a QR code image of the address, a Trust Wallet deep link pre-filled with address + amount, and a payment page link (QR + address + wallet button) for clients that cannot show the QR inline — the wallet is credited once the payment is confirmed on-chain. 'sepay' (Vietnamese bank transfer via SePay) returns the bank account, the exact VND amount to transfer, a VietQR image link with the amount and content pre-filled, and the transfer content the user MUST include — the wallet is credited in VND automatically when the transfer arrives. Show the user the payment details from the result (QR, address/account, amount, network/content) and warn them to transfer the EXACT amount on the exact network/with the exact content, or the deposit goes to manual review. Confirm the amount with the user before calling, unless they already told you to top up.",
    inputSchema: {
      type: "object",
      properties: {
        amount_vnd: { type: "number", description: "Amount in Vietnamese dong (VND, integer) to deposit, e.g. 260000. For method 'usdt' the shop converts VND to USDT at the gateway using its configured USDT rate; the wallet is always credited in VND." },
        method: { type: "string", description: "'usdt' (default) or 'sepay' (Vietnamese bank transfer)." },
        network: { type: "string", description: "Optional USDT network for method 'usdt' (e.g. TRC20, ERC20, BEP20). Omit to use the shop's default network." },
      },
      required: ["amount_vnd"],
    },
  },
  {
    name: "get_deposit",
    description: "Check one deposit by its deposit code: status (PENDING until the payment is confirmed, then APPROVED once the wallet is credited), amount, network, payment address.",
    inputSchema: {
      type: "object",
      properties: { deposit_code: { type: "string", description: "Deposit code returned by create_deposit (e.g. NAP123)." } },
      required: ["deposit_code"],
    },
  },
  {
    name: "create_order",
    description:
      "Buy a package NOW: charges the account wallet immediately and returns the order code and delivery content when the item is delivered instantly. No buyer-info fields are required; `fields` is optional free-form extra info for the seller (stored as the order's handover note). Confirm the package and total with the user before calling, unless they already told you to buy.",
    inputSchema: {
      type: "object",
      properties: {
        variant_id: { type: "number", description: "The package (variant) id to buy." },
        quantity: { type: "number", description: "Quantity (default 1)." },
        fields: { type: "object", description: "Optional free-form extra buyer info for the seller, e.g. {\"Ghi chú\": \"...\"}. Stored as the order's handover note; nothing is required.", additionalProperties: { type: "string" } },
        note: { type: "string", description: "Optional extra note for the shop." },
        promo_code: { type: "string", description: "Optional discount code." },
      },
      required: ["variant_id"],
    },
  },
  {
    name: "list_orders",
    description: "List the account's most recent orders (code, product, package, total, status).",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number", description: "How many orders (default 10, max 20)." } },
    },
  },
  {
    name: "get_order",
    description: "Get one order by its order code: status plus the delivered content (keys/accounts) once delivered.",
    inputSchema: {
      type: "object",
      properties: { order_code: { type: "string", description: "Order code returned by create_order or list_orders." } },
      required: ["order_code"],
    },
  },
  {
    name: "list_promotions",
    description:
      "List the promotions running RIGHT NOW: the active flash sale (percent + end time + what it applies to), the public discount codes (the same codes published on the shop's Deals page — pass one as promo_code to create_order), and the deposit bonus tiers. Only promotions that are actually live are returned; if a section is empty, that promotion is not running.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_blog_posts",
    description: "List published articles from the shop's blog (news, guides, announcements), pinned and newest first, with title, excerpt, category and URL. Optional keyword search. Use get_blog_post with a slug to read the full article.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Optional keyword matched against article titles and excerpts." },
        limit: { type: "number", description: "Max articles to return (default 10, max 20)." },
      },
    },
  },
  {
    name: "get_blog_post",
    description: "Read one blog article in full by its slug (from list_blog_posts): title, category, publish date, URL and the article text.",
    inputSchema: {
      type: "object",
      properties: { slug: { type: "string", description: "Article slug from list_blog_posts." } },
      required: ["slug"],
    },
  },
  {
    name: "get_announcements",
    description: "Get the shop's currently active announcements (top bar, system announcement, home popup) so you can tell the user about ongoing notices, events or maintenance. Returns an empty list when nothing is announced.",
    inputSchema: { type: "object", properties: {} },
  },
] as const;

type ToolName = (typeof TOOLS)[number]["name"];

async function catalogProducts(query: string, limit: number) {
  const areaGroups = query ? areaGroupsForQuery(query) : [];
  const products = await prisma.premiumProduct.findMany({
    where: {
      active: true,
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: "insensitive" as const } },
              { slug: { contains: query.toLowerCase(), mode: "insensitive" as const } },
              { category: { name: { contains: query, mode: "insensitive" as const } } },
              { variants: { some: { active: true, name: { contains: query, mode: "insensitive" as const } } } },
              ...(areaGroups.length
                ? [{ variants: { some: { active: true, providerGroup: { in: areaGroups } } } }]
                : []),
            ],
          }
        : {}),
    },
    orderBy: [{ categoryId: "asc" }, { id: "asc" }],
    take: limit,
    include: { category: true, variants: { where: { active: true }, orderBy: { price: "asc" } } },
  });
  return products
    // Chặn cứng nhóm đã gỡ: chỉ giữ gói premium/subsavr của mỗi sản
    // phẩm; sản phẩm không còn gói nào hợp lệ thì biến mất khỏi catalog.
    .map((p) => ({ ...p, variants: p.variants.filter((v) => !v.providerGroup || !MCP_REMOVED_GROUPS.includes(v.providerGroup)) }))
    .filter((p) => p.variants.length > 0)
    .map((p) => ({
    product_id: p.id,
    name: p.name,
    slug: p.slug,
    area: productAreaLabel(p),
    ...(productTypeLabel(p) ? { type: productTypeLabel(p) } : {}),
    category: p.category?.name ?? "",
    url: productUrl(p),
    packages: p.variants.map((v) => {
      return {
        variant_id: v.id,
        name: v.name,
        price_vnd: v.price,
        price: vnd(v.price),
        currency: "VND",
        warranty_days: v.warrantyDays,
        sold_out: variantSoldOut(v, p.fulfillment),
      };
    }),
  }));
}

async function runTool(name: ToolName, args: any, user: { id: number; username: string }) {
  switch (name) {
    case "search_products": {
      const query = String(args?.query || "").trim().slice(0, 100);
      const limit = Math.min(50, Math.max(1, parseInt(String(args?.limit || 20)) || 20));
      const items = await catalogProducts(query, limit);
      return toolText({ products: items, count: items.length });
    }
    case "get_product": {
      const pid = parseInt(String(args?.product_id || 0)) || 0;
      const slug = String(args?.slug || "").trim();
      if (!pid && !slug) return toolError("Provide product_id or slug.");
      const p = await prisma.premiumProduct.findFirst({
        where: { active: true, ...(pid ? { id: pid } : { slug }) },
        include: { category: true, variants: { where: { active: true }, orderBy: { price: "asc" } } },
      });
      if (!p) return toolError("Product not found.");
      // Chặn cứng nhóm đã gỡ: sản phẩm chỉ còn gói thuộc nhóm đã gỡ thì
      // coi như không tồn tại (gói hợp lệ đã lọc ở dưới khi trình bày).
      const allowedVariants = p.variants.filter((v) => !v.providerGroup || !MCP_REMOVED_GROUPS.includes(v.providerGroup));
      if (!allowedVariants.length) return toolError("Product not found.");
      p.variants = allowedVariants;
      return toolText({
        product_id: p.id,
        name: p.name,
        slug: p.slug,
        area: productAreaLabel(p),
        ...(productTypeLabel(p) ? { type: productTypeLabel(p) } : {}),
        category: p.category?.name ?? "",
        url: productUrl(p),
        tagline: p.tagline || undefined,
        description: plain(p.description) || undefined,
        purchase_note: p.buyNote || undefined,
        packages: p.variants.map((v) => {
          return {
            variant_id: v.id,
            name: v.name,
            price_vnd: v.price,
            price: vnd(v.price),
            currency: "VND",
            warranty_days: v.warrantyDays,
            sold_out: variantSoldOut(v, p.fulfillment),
            info: plain(v.detail) || v.providerNote || undefined,
          };
        }),
      });
    }
    case "get_balance": {
      const fresh = await prisma.user.findUnique({ where: { id: user.id }, select: { username: true, balance: true } });
      if (!fresh) return toolError("Account not found.");
      return toolText({ username: fresh.username, balance_vnd: fresh.balance, balance: vnd(fresh.balance), currency: "VND" });
    }
    case "create_deposit": {
      // ĐÚNG luồng nạp web (createBoltcoinDepositAction): cùng bảng Deposit,
      // cùng mã NAP, cùng cổng Boltcoin, cùng hạn mức tối thiểu và cùng
      // khóa tốc độ dep|<user> — MCP không có đường nạp riêng.
      const amountVnd = Math.floor(Number(args?.amount_vnd));
      if (!Number.isFinite(amountVnd) || amountVnd <= 0) return toolError("Provide amount_vnd (e.g. 260000 for 260.000đ).");
      if (rateLimitExceeded(`dep|${user.id}`, 10, 3600000)) return toolError("Too many deposit requests. Please try again in a little while.");
      const settings = await getSettings();
      const method = String(args?.method || "usdt").toLowerCase() === "sepay" ? "sepay" : "usdt";
      if (method === "sepay") {
        // Nạp VNĐ qua SePay: tạo LỆNH NẠP chờ (cùng createSepayIntent với
        // trang web — tỉ giá khoá vào lệnh) và trả thông tin chuyển khoản.
        // Tool này CHỈ tạo yêu cầu chờ; tiền chỉ cộng khi webhook SePay
        // thật báo giao dịch khớp lệnh (đúng nội dung + đúng số VNĐ).
        const { createSepayIntent } = await import("@/lib/sepay");
        const r = await createSepayIntent(user.id, amountVnd, "mcp");
        if (!r.ok) {
          if (r.error === "min") {
            const minVndS = parseInt(settings.deposit_min || "") || 0;
            return toolError(`Minimum deposit is ${vnd(minVndS)}.`);
          }
          if (r.error === "user") return toolError("Account not found.");
          return toolError("Bank transfer (SePay) deposit is not available right now.");
        }
        return toolText({
          method: "sepay",
          deposit_code: r.code,
          status: "PENDING",
          amount_vnd: r.vndAmount,
          amount: vnd(r.vndAmount),
          currency: "VND",
          bank_name: r.bank.name,
          account_number: r.bank.account,
          account_holder: r.bank.holder,
          transfer_content: r.content,
          ...(r.bank.qr ? { qr_image_url: vietqrWithAmount(r.bank.qr, r.vndAmount) } : {}),
          instructions: `Transfer EXACTLY ${r.vndAmount.toLocaleString("vi-VN")} VND to the bank account above with the EXACT transfer content shown — scan the QR image link (qr_image_url) or copy the account number. The wallet is credited with the locked VND amount automatically once the transfer arrives and matches this deposit order. A wrong amount or wrong transfer content cannot be matched automatically and the deposit goes to manual review instead. Check the status with get_deposit.`,
        });
      }
      const cfg = await getBoltcoinConfig();
      if (!cfg.enabled) return toolError("USDT deposit is not available right now.");
      const enabledNetworks = BoltcoinEnabledNetworks(settings);
      const networkRaw = String(args?.network || cfg.defaultNetwork).toUpperCase();
      const network = enabledNetworks.includes(networkRaw) ? networkRaw : enabledNetworks.includes(cfg.defaultNetwork) ? cfg.defaultNetwork : enabledNetworks[0];
      const minUsdt = parseFloat(settings.usdt_min || "") || 5;
      const minVnd = parseInt(settings.deposit_min || "") || 0;
      if (amountVnd < minVnd) return toolError(`Minimum deposit is ${vnd(minVnd)}.`);
      // Quy đổi VNĐ -> USDT CHỈ TẠI CỔNG (tỉ giá USDT trung tâm, khoá
      // tỉ giá thật vào lệnh để đối soát cộng đúng VNĐ — GĐ3).
      const usdtRate = usdtDepositRate(settings).rate;
      if (!(usdtRate > 0)) return toolError("USDT deposit is not available right now.");
      const amountUsdNum = amountVnd / usdtRate;
      if (amountUsdNum < Math.max(minUsdt, 0.01)) return toolError(`Minimum deposit is ${Math.max(minUsdt, 0.01)} USDT.`);
      const dep = await prisma.deposit.create({
        data: {
          code: "TMP", userId: user.id, method: "USDT", amount: amountVnd, bonus: 0, status: "PENDING", auto: true,
          content: network, usdCents: Math.round(amountUsdNum * 100),
          providerData: JSON.stringify({ rateVndPerUsd: usdtRate, network, currency: "USDT", boltcoinStatus: "CREATING" }),
        },
      });
      const code = genCode("NAP", dep.id);
      await prisma.deposit.update({ where: { id: dep.id }, data: { code, externalId: `Boltcoin:${code}` } });
      try {
        const order = await BoltcoinCreateOrder(cfg, { externalOrderId: code, amountUsd: amountUsdNum, network });
        const checkoutUrl = order.checkoutUrl || order.paymentUrl || null;
        await prisma.deposit.update({
          where: { id: dep.id },
          data: {
            providerRef: order.orderId || null,
            providerData: JSON.stringify({
              rateVndPerUsd: usdtRate, network, currency: "USDT", externalOrderId: code,
              checkoutUrl,
              paymentAddress: order.paymentAddress || null,
              cryptoAmount: order.cryptoAmount != null ? String(order.cryptoAmount) : null,
              expiresAt: order.expiresAt || null,
              boltcoinStatus: order.status || "PENDING",
            }),
          },
        });
        const address = order.paymentAddress || null;
        const cryptoAmount = order.cryptoAmount != null ? String(order.cryptoAmount) : null;
        const twLink = address && cryptoAmount ? trustWalletLink(network, address, cryptoAmount) : null;
        return toolWithQr({
          method: "usdt",
          deposit_code: code,
          status: "PENDING",
          amount_vnd: amountVnd,
          amount: vnd(amountVnd),
          currency: "VND",
          network,
          ...(cryptoAmount ? { crypto_amount: cryptoAmount, crypto_currency: "USDT" } : {}),
          ...(address ? { payment_address: address } : {}),
          ...(checkoutUrl ? { checkout_url: checkoutUrl, payment_page_url: checkoutUrl } : {}),
          ...(twLink ? { trust_wallet_link: twLink } : {}),
          ...(order.expiresAt ? { expires_at: order.expiresAt } : {}),
          instructions: `Pay this deposit in ONE of these ways: scan the attached QR code with your wallet app, copy the payment address and send the EXACT USDT amount on the ${network} network, tap the Trust Wallet link to open the wallet pre-filled, or open the payment page (payment_page_url) which shows the QR, the address and a wallet button. Transfer the EXACT amount shown (including any fractional part) on the ${network} network ONLY — a wrong amount or the wrong network cannot be matched automatically and the deposit goes to manual review. The wallet is credited automatically once the payment is confirmed. Check the status with get_deposit.`,
        }, address);
      } catch (e: any) {
        await failDeposit(dep.id, `Boltcoin tạo đơn thất bại: ${String(e?.message || e).slice(0, 160)}`).catch(() => {});
        return toolError("The deposit gateway is busy. Please try again in a few minutes.");
      }
    }
    case "get_deposit": {
      // Cùng cách trang nạp tiền tự kiểm: chủ sở hữu mới xem được; còn
      // PENDING thì hỏi thẳng cổng (chặn 10 giây/lần) và đối soát ngay.
      const code = String(args?.deposit_code || "").trim();
      if (!code) return toolError("Missing deposit_code.");
      const dep = await prisma.deposit.findFirst({ where: { code, userId: user.id } });
      if (!dep) return toolError("Deposit not found.");
      if (dep.status === "PENDING" && dep.method === "USDT") {
        const data = parseBoltcoinData(dep);
        const last = Number(data.lastCheck || 0);
        if (Date.now() - last > 10000) {
          await prisma.deposit.update({ where: { id: dep.id }, data: { providerData: JSON.stringify({ ...data, lastCheck: Date.now() }) } }).catch(() => {});
          await pollBoltcoinDeposit(dep.id).catch(() => {});
        }
      }
      const fresh = await prisma.deposit.findUnique({ where: { id: dep.id } });
      if (!fresh) return toolError("Deposit not found.");
      const data = parseBoltcoinData(fresh);
      const sData = sepayDataOf(fresh);
      const isSepay = sData.sepayIntent === true;
      const twLink = data.paymentAddress && data.cryptoAmount ? trustWalletLink(String(data.network || ""), String(data.paymentAddress), String(data.cryptoAmount)) : null;
      const payload = {
        deposit_code: fresh.code,
        method: fresh.method,
        status: fresh.status,
        credited: fresh.status === "APPROVED",
        amount_vnd: fresh.amount,
        amount: vnd(fresh.amount),
        currency: "VND",
        ...(fresh.bonus ? { bonus_vnd: fresh.bonus, bonus: vnd(fresh.bonus) } : {}),
        network: data.network || fresh.content || undefined,
        ...(data.paymentAddress ? { payment_address: data.paymentAddress } : {}),
        ...(data.cryptoAmount ? { crypto_amount: data.cryptoAmount, crypto_currency: "USDT" } : {}),
        ...(data.checkoutUrl ? { checkout_url: data.checkoutUrl, payment_page_url: data.checkoutUrl } : {}),
        ...(twLink ? { trust_wallet_link: twLink } : {}),
        ...(data.expiresAt ? { expires_at: data.expiresAt } : {}),
        ...(isSepay
          ? {
              amount_vnd: sData.vndAmount,
              bank_name: sData.bankName,
              account_number: sData.bankAccount,
              account_holder: sData.bankHolder,
              transfer_content: fresh.content,
              ...(sData.bankQr ? { qr_image_url: vietqrWithAmount(String(sData.bankQr), Number(sData.vndAmount) || 0) } : {}),
            }
          : {}),
        created_at: fresh.createdAt.toISOString(),
      };
      // Lệnh USDT còn chờ: kèm lại ảnh QR địa chỉ để AI hiện tiếp cho khách.
      if (fresh.status === "PENDING" && fresh.method === "USDT" && data.paymentAddress) {
        return toolWithQr(payload, String(data.paymentAddress));
      }
      return toolText(payload);
    }
    case "create_order": {
      const variantId = parseInt(String(args?.variant_id || 0)) || 0;
      if (!variantId) return toolError("Missing variant_id.");
      let variant = await prisma.premiumVariant.findFirst({ where: { id: variantId, active: true }, include: { product: true } });
      if (!variant) return toolError("Package not found.");
      let quantity = Math.min(100, Math.max(1, parseInt(String(args?.quantity || 1)) || 1));
      // Chặn cứng gói thuộc nhóm đã gỡ (lớp thứ hai sau cờ active).
      if (variant.providerGroup && MCP_REMOVED_GROUPS.includes(variant.providerGroup)) {
        return toolError("Package not found.");
      }
      const record: Record<string, string> = {};
      if (args?.fields && typeof args.fields === "object") {
        for (const [k, v] of Object.entries(args.fields as Record<string, unknown>)) {
          const val = String(v ?? "").trim();
          if (val) record[String(k).slice(0, 100)] = val.slice(0, 1000);
        }
      }
      const note = String(args?.note || "").trim().slice(0, 500);
      // Trường tuỳ chỉnh ĐÃ GỠ (lệnh Tín 2026-11-28): tham số fields
      // phía gọi vẫn nhận nhưng chỉ còn là thông tin bàn giao — gộp
      // vào buyerInfo như ghi chú, không validate theo khai báo nữa.
      if (note && !record["Thông tin bổ sung"]) record["Thông tin bổ sung"] = note;
      const fresh = await prisma.user.findUnique({ where: { id: user.id } });
      if (!fresh) return toolError("Account not found.");
      try {
        const order = await createPremiumOrder({
          user: fresh,
          variantId: variant.id,
          quantity,
          ...(Object.keys(record).length
            ? { buyerInfo: Object.entries(record).map(([k, v]) => `${k}: ${v}`).join("\n") }
            : { buyerInfo: note || fresh.email }),
          promoCode: String(args?.promo_code || "") || undefined,
        });
        await prisma.apiLog.create({ data: { kind: "reseller_in", ref: order.code, ok: true, detail: `Mua Premium qua MCP (AI): ${variant.product.name} (${variant.name}) x${quantity}` } }).catch(() => {});
        return toolText({
          order_code: order.code,
          status: order.status,
          product: variant.product.name,
          package: variant.name,
          quantity,
          total_vnd: order.total,
          total: vnd(order.total),
          currency: "VND",
          ...(order.deliveryData ? { delivery: order.deliveryData } : {}),
        });
      } catch (e: any) {
        const raw = String(e?.message || "");
        const internal = /prisma|P\d{4}|sql|database|ECONNREFUSED|connection|Invalid `|Argument/i.test(raw);
        if (internal) {
          console.error("[mcp create_order]", e);
          return toolError("Order failed. Please try again or buy on the website.");
        }
        return toolError(raw || "Order failed.");
      }
    }
    case "list_orders": {
      const limit = Math.min(20, Math.max(1, parseInt(String(args?.limit || 10)) || 10));
      const list = await prisma.premiumOrder.findMany({
        where: { userId: user.id },
        orderBy: { id: "desc" },
        take: limit,
        include: { variant: { include: { product: true } } },
      });
      return toolText({
        orders: list.map((o) => ({
          order_code: o.code,
          product: o.variant.product.name,
          package: o.variant.name,
          quantity: o.quantity,
          total_vnd: o.total,
          total: vnd(o.total),
          currency: "VND",
          status: o.status,
          created_at: o.createdAt.toISOString(),
        })),
      });
    }
    case "get_order": {
      const code = String(args?.order_code || "").trim();
      if (!code) return toolError("Missing order_code.");
      const o = await prisma.premiumOrder.findFirst({
        where: { code, userId: user.id },
        include: { variant: { include: { product: true } } },
      });
      if (!o) return toolError("Order not found.");
      const delivered = ["DELIVERED", "COMPLETED", "WARRANTY"].includes(o.status);
      return toolText({
        order_code: o.code,
        status: o.status,
        product: o.variant.product.name,
        package: o.variant.name,
        quantity: o.quantity,
        total_vnd: o.total,
        total: vnd(o.total),
        currency: "VND",
        ...((delivered || o.status === "PARTIAL") && o.deliveryData ? { delivery: o.deliveryData } : {}),
        ...(o.warrantyUntil ? { warranty_until: o.warrantyUntil.toISOString() } : {}),
        created_at: o.createdAt.toISOString(),
      });
    }
    case "list_promotions": {
      const s = await getSettings();
      const now = new Date();
      let codes: any[] = [];
      if (await moduleOn("promo")) {
        const rows = await prisma.discountCode.findMany({
          where: {
            channel: "WEB", isPublic: true, active: true, scope: { not: "SMM" },
            AND: [
              { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
              { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
            ],
          },
          orderBy: [{ endsAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
        });
        codes = rows
          .filter((c) => c.usageLimit === 0 || c.usedCount < c.usageLimit)
          .map((c) => ({
            code: c.code,
            type: c.type,
            ...(c.type === "PERCENT"
              ? { percent: c.value, ...(c.maxDiscount ? { max_discount_vnd: c.maxDiscount, max_discount: vnd(c.maxDiscount) } : {}) }
              : { value_vnd: c.value, value: vnd(c.value) }),
            ...(c.minOrder ? { min_order_vnd: c.minOrder, min_order: vnd(c.minOrder) } : {}),
            applies_to: c.scope === "PREMIUM" ? "Premium products" : "All orders",
            ...(c.endsAt ? { ends_at: c.endsAt.toISOString() } : {}),
            ...(c.usageLimit ? { remaining_uses: Math.max(0, c.usageLimit - c.usedCount) } : {}),
          }));
      }
      const sale = await getActiveFlashSale("PREMIUM");
      let flash: any = null;
      if (sale) {
        let applies = "All Premium products";
        try {
          const ids = JSON.parse(sale.productIds || "[]");
          if (Array.isArray(ids) && ids.length) {
            const ps = await prisma.premiumProduct.findMany({ where: { id: { in: ids.slice(0, 10).map((x: any) => Number(x)) } }, select: { name: true } });
            if (ps.length) applies = ps.map((p) => p.name).join(", ");
          }
        } catch {}
        flash = { name: sale.name, percent: sale.percent, ends_at: sale.endsAt.toISOString(), applies_to: applies };
      }
      let tiers: any[] = [];
      try {
        tiers = (JSON.parse(s.deposit_bonus_tiers || "[]") as { from: number; percent: number }[])
          .filter((t) => t && t.percent > 0)
          .map((t) => ({ deposit_from_vnd: t.from, deposit_from: vnd(t.from), bonus_percent: t.percent }));
      } catch {}
      return toolText({
        flash_sale: flash,
        discount_codes: codes,
        deposit_bonus_tiers: tiers,
        how_to_use: "Pass a discount code as promo_code when calling create_order, or enter it at checkout on the website. Flash-sale prices apply automatically while the sale runs. Deposit bonuses are credited automatically when a deposit reaches a tier.",
      });
    }
    case "list_blog_posts": {
      if (!(await moduleOn("blog"))) return toolText({ posts: [], count: 0, note: "The blog is currently disabled." });
      const query = String(args?.query || "").trim().slice(0, 100);
      const limit = Math.min(20, Math.max(1, parseInt(String(args?.limit || 10)) || 10));
      const posts = await prisma.post.findMany({
        where: {
          published: true,
          ...(query ? { OR: [{ title: { contains: query, mode: "insensitive" as const } }, { excerpt: { contains: query, mode: "insensitive" as const } }] } : {}),
        },
        orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
        take: limit,
        include: { category: true },
      });
      const base = (siteUrlFromSettings(await getSettings()) || "https://punistore.com").replace(/\/+$/, "");
      return toolText({
        posts: posts.map((p) => ({
          title: p.title,
          slug: p.slug,
          ...(p.excerpt ? { excerpt: p.excerpt } : {}),
          ...(p.category ? { category: p.category.name } : {}),
          published_at: p.createdAt.toISOString(),
          url: `${base}/bai-viet/${p.slug}`,
        })),
        count: posts.length,
      });
    }
    case "get_blog_post": {
      if (!(await moduleOn("blog"))) return toolError("The blog is currently disabled.");
      const slug = String(args?.slug || "").trim();
      if (!slug) return toolError("Missing slug.");
      const p = await prisma.post.findFirst({ where: { slug, published: true }, include: { category: true } });
      if (!p) return toolError("Post not found.");
      const base = (siteUrlFromSettings(await getSettings()) || "https://punistore.com").replace(/\/+$/, "");
      return toolText({
        title: p.title,
        slug: p.slug,
        ...(p.category ? { category: p.category.name } : {}),
        published_at: p.createdAt.toISOString(),
        url: `${base}/bai-viet/${p.slug}`,
        content: plain(p.content).slice(0, 8000),
      });
    }
    case "get_announcements": {
      const s = await getSettings();
      const items: { kind: string; text: string }[] = [];
      if ((s.announcement_bar || "").trim()) items.push({ kind: "top_bar", text: plain(s.announcement_bar).slice(0, 1000) });
      if (s.sys_announce_enabled !== "0" && (s.sys_announce_content || "").trim()) items.push({ kind: "system", text: plain(s.sys_announce_content).slice(0, 2000) });
      if (s.home_modal_enabled === "1" && (s.home_modal_content || "").trim()) items.push({ kind: "home_popup", text: plain(s.home_modal_content).slice(0, 2000) });
      return toolText({ announcements: items, count: items.length });
    }
  }
}

export async function handleMcpPost(req: NextRequest, pathToken?: string) {
  const rawBody = await readBodyCapped(req);
  if (rawBody === null) return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  let msg: JsonRpcReq;
  try {
    msg = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request: single JSON-RPC message expected" } }, { status: 400 });
  }
  const id = msg.id ?? null;
  const isNotification = msg.id === undefined || msg.id === null;

  // --- Xác thực + các lớp bảo vệ (cùng chuẩn API v2) ---
  // Key lấy từ header (chuẩn) hoặc ?key= trong URL — dạng "link kết nối"
  // khách dán thẳng vào khung chat AI: AI đọc link, tự đăng ký
  // máy chủ MCP bằng chính URL đó. Key trong URL là key CÁ NHÂN của khách,
  // lộ thì tạo key mới ở trang API đại lý (whitelist IP vẫn áp dụng).
  const key = pathToken || (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "") || req.headers.get("x-api-key") || req.nextUrl.searchParams.get("key") || "";
  const ip = clientIp(req.headers);
  if (
    rateLimitExceeded(`mcpip|${ip}`, 600, 60000) ||
    (await rateLimitExceededShared(`mcpip|${ip}`, 600, 60000, { failClosed: true })) ||
    (key && (rateLimitExceeded(`mcpkey|${key}`, 300, 60000) || (await rateLimitExceededShared(`mcpkey|${key}`, 300, 60000, { failClosed: true }))))
  ) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  // Key có thể là API key cá nhân (header/?key=) hoặc token của link
  // "Kết nối với AI" — token đi theo đường dẫn /api/mcp/<token> (route con
  // truyền vào) hoặc cùng các kênh trên; tra user theo cột mcpToken riêng.
  let user = await userByApiKey(key);
  let viaMcpToken = false;
  if (!user && key.startsWith("mcp_")) {
    const u = await prisma.user.findUnique({ where: { mcpToken: key } });
    if (u && u.status !== "BANNED") { user = u; viaMcpToken = true; }
  }
  if (!user) {
    if (key) await prisma.apiLog.create({ data: { kind: "reseller_in", ref: "unknown", ok: false, detail: `MCP: Invalid API key từ IP ${ip}` } }).catch(() => {});
    return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
  }
  if (ipWhitelistActive(user) && !ipAllowed(ip, user.apiKeyIps)) {
    await prisma.apiLog.create({ data: { kind: "reseller_in", ref: `user:${user.id}`, ok: false, detail: `MCP: API key bị chặn, IP ${ip} không nằm trong whitelist` } }).catch(() => {});
    return NextResponse.json({ error: "IP not whitelisted" }, { status: 403 });
  }
  if (!(await moduleOn("api"))) {
    return NextResponse.json({ error: "API module is disabled" }, { status: 403 });
  }
  // "Lần dùng gần nhất" của link Kết nối với AI (ghi tối đa 5 phút/lần,
  // nền, lỗi bỏ qua) — trang Hồ sơ hiển thị cho chủ tài khoản.
  if (viaMcpToken && (!user.mcpLastUsedAt || Date.now() - new Date(user.mcpLastUsedAt).getTime() > 5 * 60 * 1000)) {
    prisma.user.update({ where: { id: user.id }, data: { mcpLastUsedAt: new Date() } }).catch(() => {});
  }

  // --- JSON-RPC / MCP ---
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion || "");
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : "2025-03-26",
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          "Puni Store: browse the catalog with search_products / get_product, check the wallet with get_balance, top it up with create_deposit (USDT via Boltcoin, or Vietnamese bank transfer with method 'sepay'; check it with get_deposit), buy with create_order (charged to the wallet immediately), and track orders with list_orders / get_order. Prices are in Vietnamese dong (VND, integer amounts). Always confirm the package and total with the user before create_order unless they already asked to buy.",
      });
    }
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: TOOLS });
    case "tools/call": {
      // Thông báo (không id) không bao giờ được thực thi tool — nhất là tool mua.
      if (isNotification) return new NextResponse(null, { status: 202 });
      const name = String(msg.params?.name || "") as ToolName;
      if (!TOOLS.some((t) => t.name === name)) return rpcError(id, -32602, `Unknown tool: ${name}`);
      try {
        const result = await runTool(name, msg.params?.arguments || {}, user);
        return rpcResult(id, result);
      } catch (e) {
        console.error("[mcp tools/call]", e);
        return rpcResult(id, toolError("Internal error. Please try again."));
      }
    }
    default:
      if (isNotification || String(msg.method || "").startsWith("notifications/")) {
        return new NextResponse(null, { status: 202 });
      }
      return rpcError(id, -32601, `Method not found: ${msg.method || ""}`);
  }
}

export async function handleMcpGet(req: NextRequest, pathToken?: string) {
  // Client MCP thăm dò luồng SSE (Accept: text/event-stream) -> 405 đúng
  // chuẩn (server stateless không mở stream). Trình duyệt / AI đọc link
  // khách dán vào chat -> trả TÀI LIỆU KẾT NỐI dạng chữ thuần để AI tự
  // hiểu và tự đăng ký máy chủ MCP này (đúng kiểu "dán link là xong").
  const accept = req.headers.get("accept") || "";
  if (accept.includes("text/event-stream")) {
    return NextResponse.json({ error: "MCP endpoint: POST JSON-RPC messages. GET (SSE stream) is not offered by this stateless server." }, { status: 405, headers: { Allow: "POST" } });
  }
  const key = pathToken || req.nextUrl.searchParams.get("key") || "";
  // Địa chỉ công khai lấy từ CẤU HÌNH web (miền gốc) — req.nextUrl.origin
  // sau reverse proxy là localhost:3000, in vào tài liệu là AI đăng ký sai URL.
  const sDoc = await getSettings().catch(() => null);
  const publicBase = sDoc ? siteUrlFromSettings(sDoc) : "";
  const base = publicBase ? `${publicBase}/api/mcp` : `${req.nextUrl.origin}/api/mcp`;
  const serverUrl = pathToken ? `${base}/${pathToken}` : key ? `${base}?key=${encodeURIComponent(key)}` : base;
  const doc = [
    "# Puni Store — AI connection",
    "",
    "This link is a personal MCP (Model Context Protocol) server for the Puni Store shop.",
    "It lets you browse products and place orders charged to the shop wallet of the account that owns the link.",
    "",
    "## How to connect",
    "",
    "Register this as a remote MCP server (transport: Streamable HTTP), then call its tools:",
    "",
    `- Server URL: ${serverUrl}`,
    key
      ? "- Authentication: the personal API key is already embedded in the URL above (query parameter `key`). Alternatively use the header `Authorization: Bearer <the same key>` with the plain URL " + base + "."
      : "- Authentication: header `Authorization: Bearer <personal API key>` (the account owner gets their personal link, key included, on the shop's API docs page).",
    "",
    "## If you are Muse (Meta AI)",
    "Muse connects services through its custom connector flow: create an API-key connection for this service (hosts: punistore.com; authentication: the API key sent in the Authorization: Bearer header), then call this MCP server. The account owner creates or revokes their personal link on the shop's Profile page, in the 'Connect to AI' card.",
    "",
    "## Tools",
    "",
    "- search_products(query?, limit?) — search the catalog: products, packages, prices in VND, stock status.",
    "- get_product(product_id | slug) — full details of one product and its packages.",
    "- get_balance() — the account's wallet balance.",
    "- create_deposit(amount_vnd, method?, network?) — create a deposit to top up the wallet: method 'usdt' (Boltcoin) returns a deposit code, a QR code image of the payment address, the address as copyable text, a Trust Wallet deep link pre-filled with address + amount, and a payment page link; method 'sepay' returns a VietQR image link, the bank account, the exact VND amount and the transfer content for a Vietnamese bank transfer. Always show the user the QR/address and warn them to transfer the EXACT amount (including any fractional part) on the exact network or with the exact transfer content — a wrong amount/network/content goes to manual review. The wallet is credited automatically once the payment is confirmed/arrives.",
    "- get_deposit(deposit_code) — one deposit's status (PENDING, then APPROVED once credited).",
    "- create_order(variant_id, quantity?, fields?, note?, promo_code?) — buy a package NOW; the wallet is charged immediately. No buyer-info fields are required (fields is optional free-form seller info). Confirm the package and total before buying unless they already told you to buy.",
    "- list_orders(limit?) — recent orders.",
    "- get_order(order_code) — one order's status and delivered content.",
    "- list_promotions() — promotions running right now: the active flash sale, public discount codes (usable as promo_code in create_order), and deposit bonus tiers.",
    "- list_blog_posts(query?, limit?) — published blog articles (news, guides, announcements) with title, excerpt and URL.",
    "- get_blog_post(slug) — one blog article in full.",
    "- get_announcements() — the shop's currently active announcements (top bar, system announcement, home popup).",
    "",
    "## Example prompts",
    "",
    '- "Find YouTube Premium" -> search_products',
    '- "Buy the 1-month package" -> create_order',
    '- "How much is in my wallet?" -> get_balance',
    '- "Top up $20" -> create_deposit',
    '- "Any promotions right now?" -> list_promotions',
    '- "Latest news?" -> list_blog_posts / get_announcements',
    "",
    "Prices are in Vietnamese dong (VND, integer amounts). If you cannot register MCP servers, tell the user to open their Profile page on the shop and use the 'Connect to AI' card to create a fresh personal link.",
  ].join("\n");
  return new NextResponse(doc, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
}

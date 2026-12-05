import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { userByApiKey } from "@/lib/auth";
import { createPremiumOrder } from "@/lib/orders";
import { vnd } from "@/lib/format";
import { applyFlashAmount, flashPercentForProduct } from "@/lib/flash";
import { variantSoldOut, isQtyTracked, resolveDeliveryType } from "@/lib/variant-stock";
import { moduleOn } from "@/lib/modules";
import { rateLimitExceeded, rateLimitExceededShared, clientIp } from "@/lib/rate-limit";
import { ipAllowed, ipWhitelistActive } from "@/lib/ip-match";

/**
 * API cho đại lý (reseller) — API SẢN PHẨM SỐ (Premium).
 * Endpoint: /api/v2  (key, action, ...)
 * action: products | category | buy | premium_status | history
 * Các action dịch vụ SMM (services/add/status/orders/cancel/refill/balance)
 * đã gỡ (lệnh Tín 2026-11-12 — web tách thành Digital Shop thuần, SMM làm
 * web riêng).
 *
 * AN TOÀN METHOD (P1-02 audit 2026-11-13): action GHI (buy) CHỈ nhận POST
 * và CHỈ đọc tham số từ body/header — GET với action=buy bị chặn 405, tránh
 * mua hàng/trừ tiền qua một request GET và tránh key + tham số mua lọt vào
 * access log qua query string. Action ĐỌC (products/category/premium_status/
 * history) nhận cả GET lẫn POST như cũ. Key gửi được qua body (key=...) hoặc
 * header X-API-Key / Authorization: Bearer.
 */
export const dynamic = "force-dynamic";

const WRITE_ACTIONS = new Set(["buy"]);

async function handle(req: NextRequest, method: string) {
  // P3-02 (full-audit 6750109): body đọc TRƯỚC khi kiểm key nên cũng
  // phải có cap byte cứng như các webhook công khai.
  const { readBodyCapped } = await import("@/lib/http-body");
  const rawBody = await readBodyCapped(req);
  if (rawBody === null) {
    return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  }
  const params = new URLSearchParams(rawBody);
  const q = req.nextUrl.searchParams;
  const action = params.get("action") || q.get("action") || "";
  // Action ghi: bỏ qua toàn bộ query string (chỉ body + header có hiệu lực).
  const get = (k: string) => (WRITE_ACTIONS.has(action) ? params.get(k) : params.get(k) || q.get(k)) || "";
  const key = get("key") || req.headers.get("x-api-key") || (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (WRITE_ACTIONS.has(action) && method !== "POST") {
    return NextResponse.json({ error: `Method not allowed: action '${action}' requires POST` }, { status: 405 });
  }
  // Giới hạn tần suất: theo IP và theo API key (chống spam/khuếch đại tải)
  if (rateLimitExceeded(`v2ip|${clientIp(req.headers)}`, 600, 60000) || (await rateLimitExceededShared(`v2ip|${clientIp(req.headers)}`, 600, 60000, { failClosed: true }))) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  if (key && (rateLimitExceeded(`v2key|${key}`, 300, 60000) || (await rateLimitExceededShared(`v2key|${key}`, 300, 60000, { failClosed: true })))) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  const user = await userByApiKey(key);
  if (!user) {
    // GĐ3: ghi log gọi API lỗi (nguồn tín hiệu lạm dụng API cho điểm rủi ro)
    if (key) await prisma.apiLog.create({ data: { kind: "reseller_in", ref: "unknown", ok: false, detail: `Invalid API key từ IP ${clientIp(req.headers)}` } }).catch(() => {});
    return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
  }
  // GĐ3: whitelist IP cho từng API key — chủ key đặt ở Hồ sơ → Kết nối API;
  // danh sách trống = không giới hạn.
  {
    const ip = clientIp(req.headers);
    if (ipWhitelistActive(user) && !ipAllowed(ip, user.apiKeyIps)) {
      await prisma.apiLog.create({ data: { kind: "reseller_in", ref: `user:${user.id}`, ok: false, detail: `API key bị chặn: IP ${ip} không nằm trong whitelist` } }).catch(() => {});
      // RiskEvent nhẹ, tối đa 1 dòng/giờ cho mỗi tài khoản để không spam nhật ký
      const recent = await prisma.riskEvent.count({ where: { userId: user.id, kind: "api_ip_blocked", createdAt: { gte: new Date(Date.now() - 3600 * 1000) } } }).catch(() => 1);
      if (!recent) {
        await prisma.riskEvent.create({ data: { userId: user.id, kind: "api_ip_blocked", points: 0, score: user.riskScore, detail: `API key bị chặn vì IP ${ip} không nằm trong whitelist` } }).catch(() => {});
      }
      return NextResponse.json({ error: "IP not whitelisted" }, { status: 403 });
    }
  }
  if (!(await moduleOn("api"))) {
    return NextResponse.json({ error: "API module is disabled" }, { status: 403 });
  }

  try {
    /* ===== API SẢN PHẨM SỐ THEO NHÓM — Puni Store chỉ còn hai nhóm bán:
       premium (sản phẩm Premium thường) và discord (Trang trí Discord).
       Mọi nhóm nguồn cũ (game key, gift card, dịch vụ thủ công, Telegram,
       Steam, top-up) đã gỡ khỏi web (lệnh Tín 2026-11-24; top-up gỡ
       2026-11-23) — gói thuộc các nhóm đó bị chặn cứng tại đây, không
       chỉ dựa vào cờ active. */
    if (action === "products") {
      const GROUP_NAMES: Record<string, string> = {
        premium: "Premium",
        discord: "Trang trí Discord",
      };
      const REMOVED_GROUPS = ["gamekeys", "giftcards", "manual", "telegram_stars", "telegram_premium", "steam_topup", "steam_gift", "topups", "cheapcord"];
      const groupFilter = get("group");
      if (groupFilter && !GROUP_NAMES[groupFilter]) return NextResponse.json({ error: "Unknown group" });
      const products = await prisma.premiumProduct.findMany({
        where: { active: true },
        orderBy: [{ categoryId: "asc" }, { id: "asc" }],
        include: { category: true, variants: { where: { active: true }, orderBy: { price: "asc" } } },
      });
      // Kho AUTO_STOCK = số dòng kho còn AVAILABLE của từng gói
      const autoIds = products.flatMap((p) => (p.fulfillment === "AUTO_STOCK" ? p.variants.map((v) => v.id) : []));
      const stockCounts = new Map<number, number>();
      if (autoIds.length) {
        const grouped = await prisma.premiumStock.groupBy({ by: ["variantId"], where: { variantId: { in: autoIds }, status: "AVAILABLE" }, _count: { _all: true } });
        for (const g of grouped) stockCounts.set(g.variantId, g._count._all);
      }
      const byGroup = new Map<string, Map<number, any>>();
      for (const p of products) {
        if (!p.variants.length) continue;
        const flashPct = await flashPercentForProduct(p.id);
        for (const v of p.variants) {
          // Lớp chặn cứng các nhóm đã gỡ (kể cả khi dữ liệu còn active sót).
          if (v.providerGroup && REMOVED_GROUPS.includes(v.providerGroup)) continue;
          // Tên nhóm RA NGOÀI không bao giờ lộ tên nguồn: gói nội bộ
          // "subsavr" xuất ra API dưới tên trung tính "discord"; gói
          // không gắn nhóm (hoặc nhóm "premium") là sản phẩm Premium.
          const g = v.providerGroup === "subsavr" ? "discord" : "premium";
          if (groupFilter && g !== groupFilter) continue;
          if (!byGroup.has(g)) byGroup.set(g, new Map());
          const gp = byGroup.get(g)!;
          if (!gp.has(p.id)) {
            gp.set(p.id, {
              id: p.id, name: p.name, category: p.category?.name ?? "", fulfillment: p.fulfillment,
              variants: [],
            });
          }
          let qty: number | null = null;
          if (p.fulfillment === "AUTO_STOCK") qty = stockCounts.get(v.id) ?? 0;
          else if (isQtyTracked(p.fulfillment, v.stockQty)) qty = v.stockQty;
          const soldOut = variantSoldOut(v, p.fulfillment) || qty === 0;
          gp.get(p.id).variants.push({
            variant: v.id,
            name: v.name,
            price: applyFlashAmount(v.price, flashPct),
            currency: "VND",
            delivery: resolveDeliveryType(v.deliveryType, p.fulfillment),
            stock: soldOut ? "out_of_stock" : "in_stock",
            ...(qty !== null ? { stock_qty: qty } : {}),
            ...(v.minOrderQty != null ? { min_order_quantity: v.minOrderQty } : {}),
            ...(v.maxOrderQty != null ? { max_order_quantity: v.maxOrderQty } : {}),
          });
        }
      }
      return NextResponse.json(
        Array.from(byGroup.entries()).map(([g, gp]) => ({ group: g, name: GROUP_NAMES[g] || g, products: Array.from(gp.values()) }))
      );
    }

    /* ===== API MUA SẢN PHẨM (Premium) — cùng chuẩn kiểu ThaTim ===== */
    if (action === "category") {
      const cats = await prisma.premiumCategory.findMany({
        where: { active: true },
        orderBy: { sort: "asc" },
        include: {
          products: {
            // Chỉ sản phẩm của web mẹ
            where: { active: true },
            include: { variants: { where: { active: true }, orderBy: { price: "asc" } } },
          },
        },
      });
      return NextResponse.json(
        cats.map((c) => ({
          id: c.id,
          name: c.name,
          products: c.products.map((p) => ({
            id: p.id,
            name: p.name,
            cycles: p.variants.map((v) => ({ variant: v.id, cycle: v.providerCycle ?? null, name: v.name, price: v.price, currency: "VND" })),
          })),
        }))
      );
    }

    if (action === "buy") {
      // Chấp nhận: product=<variantId> | product=<productId>&cycle=<số tháng> (kiểu ThaTim)
      const productParam = parseInt(get("product"));
      const cycleParam = parseInt(get("cycle") || "0");
      const note = get("note");
      if (!productParam) return NextResponse.json({ error: "Missing product" });
      let variant = await prisma.premiumVariant.findFirst({ where: { id: productParam, active: true }, include: { product: true } });
      if (!variant && cycleParam) {
        variant = await prisma.premiumVariant.findFirst({
          where: { productId: productParam, active: true, OR: [{ providerCycle: cycleParam }, { name: { contains: `${cycleParam} tháng`, mode: "insensitive" } }] },
          include: { product: true },
        });
      }
      if (!variant) return NextResponse.json({ error: "Product/cycle not found" });
      let quantity = Math.max(1, parseInt(get("quantity") || "1") || 1);
      // Chặn cứng mua gói thuộc các nhóm đã gỡ qua API (lớp thứ hai sau
      // cờ active — dữ liệu còn sót cũng không mua được).
      if (variant.providerGroup && ["gamekeys", "giftcards", "manual", "telegram_stars", "telegram_premium", "steam_topup", "steam_gift", "topups", "cheapcord"].includes(variant.providerGroup)) {
        return NextResponse.json({ error: "Product/cycle not found" });
      }
      // Thông tin bàn giao: tham số tiện ích + `fields` JSON theo đúng
      // nhãn trường của sản phẩm — tất cả chạy qua createPremiumOrder
      // như đơn web (trừ kho, thực thi API, hoàn tiền).
      const record: Record<string, string> = {};
      if (get("username")) record["Tên người dùng Telegram"] = get("username");
      if (get("telegram_id")) record["Telegram user ID"] = get("telegram_id");
      if (get("player_id")) record["Tài khoản / ID người chơi"] = get("player_id");
      if (get("steam_login")) record["Steam login"] = get("steam_login");
      if (get("receiver")) record["Tài khoản Steam nhận gift"] = get("receiver");
      if (get("fields")) {
        try {
          const fj = JSON.parse(get("fields"));
          for (const [k, v] of Object.entries(fj)) if (String(v).trim()) record[k] = String(v);
        } catch {
          return NextResponse.json({ error: "Invalid fields JSON" });
        }
      }
      if (note && !record["Thông tin bổ sung"]) record["Thông tin bổ sung"] = note;
      const fresh = await prisma.user.findUnique({ where: { id: user.id } });
      // Trường tuỳ chỉnh ĐÃ GỠ (lệnh Tín 2026-11-28): tham số fields/
      // player_id phía gọi vẫn được nhận nhưng chỉ còn vai trò thông
      // tin bàn giao — gộp hết vào buyerInfo như ghi chú, không còn
      // validate trường bắt buộc theo khai báo sản phẩm.
      try {
        const order = await createPremiumOrder({
          user: fresh!,
          variantId: variant.id,
          quantity,
          ...(Object.keys(record).length
            ? { buyerInfo: Object.entries(record).map(([k, v]) => `${k}: ${v}`).join("\n") }
            : { buyerInfo: note || fresh!.email }),
          promoCode: get("promo_code") || get("promo") || undefined,
        });
        await prisma.apiLog.create({ data: { kind: "reseller_in", ref: order.code, ok: true, detail: `Mua Premium qua API: ${variant.product.name} (${variant.name}) x${quantity}` } }).catch(() => {});
        return NextResponse.json({
          order_code: order.code,
          status: order.status,
          ...(order.deliveryData ? { delivery: order.deliveryData } : {}),
        });
      } catch (e: any) {
        // Lỗi nghiệp vụ (hết hàng, thiếu trường bắt buộc, số dư...) trả về
        // dạng {error} như các lỗi tham số của API này thay vì 500. Chi
        // tiet noi bo (Prisma/DB/kết nối) KHÔNG ra ngoài (audit noi bo
        // security §8.2): ghi log server, tra thong diep chung.
        const raw = String(e?.message || "");
        const internal = /prisma|P\d{4}|sql|database|ECONNREFUSED|connection|Invalid `|Argument/i.test(raw);
        if (internal) {
          console.error("[v2 buy]", e);
          return NextResponse.json({ error: "Order failed" });
        }
        return NextResponse.json({ error: raw || "Order failed" });
      }
    }

    if (action === "premium_status") {
      // Trạng thái 1 đơn sản phẩm số theo mã đơn — kèm nội dung đã giao khi
      // đơn đã giao (use case đại lý: lấy key/tài khoản giao cho khách).
      const code = get("order_code") || get("order");
      if (!code) return NextResponse.json({ error: "Missing order_code" });
      const o = await prisma.premiumOrder.findFirst({
        where: { code, userId: user.id },
        include: { variant: { include: { product: true } } },
      });
      if (!o) return NextResponse.json({ error: "Order not found" });
      const delivered = ["DELIVERED", "COMPLETED", "WARRANTY"].includes(o.status);
      return NextResponse.json({
        order_code: o.code,
        status: o.status,
        product: o.variant.product.name,
        variant: o.variant.name,
        quantity: o.quantity,
        price: o.total,
        currency: "VND",
        // PARTIAL (giao một phần): vẫn trả phần nội dung ĐÃ giao kèm trạng
        // thái PARTIAL để đại lý biết đơn chưa hoàn tất.
        ...((delivered || o.status === "PARTIAL") && o.deliveryData ? { delivery: o.deliveryData } : {}),
        ...(o.warrantyUntil ? { warranty_until: o.warrantyUntil.toISOString() } : {}),
        created_at: o.createdAt.toISOString(),
      });
    }

    if (action === "history") {
      const ids = get("ids")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      const list = await prisma.premiumOrder.findMany({
        where: { userId: user.id, ...(ids.length ? { code: { in: ids } } : {}) },
        orderBy: { id: "desc" },
        take: 100,
        include: { variant: { include: { product: true } } },
      });
      return NextResponse.json(
        list.map((o) => ({
          order_code: o.code,
          product: o.variant.product.name,
          variant: o.variant.name,
          price: o.total,
          price_vnd: vnd(o.total),
          currency: "VND",
          status: o.status,
          delivery: o.deliveryData || null,
          created_at: o.createdAt.toISOString(),
        }))
      );
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (e: any) {
    console.error("[/api/v2]", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return handle(req, "POST");
}
export async function GET(req: NextRequest) {
  return handle(req, "GET");
}

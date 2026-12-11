import "./test-bootstrap";
/**
 * Test MCP server cho khách (/api/mcp) — cần server chạy ở :3000.
 * Phủ: initialize, tools/list, search_products, get_product, get_balance,
 * create_deposit (USDT qua mock Boltcoin + SePay trả thông tin chuyển khoản),
 * get_deposit (hỏi cổng -> APPROVED cộng ví), create_order (trừ ví thật qua
 * createPremiumOrder), get_order, list_orders
 * + các chốt chặn: thiếu key 401, key sai 401, tool lạ -32602, GET 405,
 * notification tools/call KHÔNG thực thi.
 */
import { prisma } from "../src/lib/db";

const BASE = process.env.MCP_BASE || "http://127.0.0.1:3000";
let pass = 0, fail = 0;
const ok = (cond: boolean, label: string) => { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } };

async function rpc(key: string | null, body: any, method = "POST") {
  const res = await fetch(`${BASE}/api/mcp`, {
    method,
    headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
const call = (key: string, name: string, args: any = {}) =>
  rpc(key, { jsonrpc: "2.0", id: Math.floor(Math.random() * 1e6), method: "tools/call", params: { name, arguments: args } });
const toolJson = (r: any) => { try { return JSON.parse(r.json?.result?.content?.[0]?.text || "null"); } catch { return null; } };

async function main() {
  const stamp = Date.now().toString(36);
  const apiKey = `mcp_test_${stamp}`;
  const user = await prisma.user.create({
    data: {
      username: `mcptest_${stamp}`, email: `mcptest_${stamp}@example.com`, passwordHash: "x",
      apiKey, depositCode: `MCP${stamp}`.slice(0, 6).toUpperCase(), refCode: `MCP${stamp}`.toUpperCase(),
      balance: 500000, role: "USER", status: "ACTIVE",
    },
  });
  try {
    // 1) initialize
    let r = await rpc(apiKey, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } } });
    ok(r.json?.result?.serverInfo?.name === "bnt-shop" && r.json?.result?.protocolVersion === "2025-03-26", "initialize: serverInfo + protocolVersion");

    // 2) tools/list đủ 12 tool
    r = await rpc(apiKey, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    const names = (r.json?.result?.tools || []).map((t: any) => t.name);
    ok(["search_products", "get_product", "get_balance", "create_deposit", "get_deposit", "create_order", "list_orders", "get_order", "list_promotions", "list_blog_posts", "get_blog_post", "get_announcements"].every((n) => names.includes(n)), "tools/list: đủ 12 tool");

    // 3) search_products thấy YouTube + có variant_id
    r = await call(apiKey, "search_products", { query: "youtube" });
    const found = toolJson(r);
    const yt = (found?.products || []).find((p: any) => p.slug === "youtube-premium");
    ok(!!yt && yt.packages?.length > 0, "search_products: thấy youtube-premium + gói");

    // 4) get_balance khớp số dư nạp
    r = await call(apiKey, "get_balance");
    ok(toolJson(r)?.balance_vnd === 500000, "get_balance: balance_vnd 500000 (GĐ3: VNĐ nguyên)");

    // 5) get_product → required_fields (nếu có) để điền khi mua
    r = await call(apiKey, "get_product", { slug: "youtube-premium" });
    const detail = toolJson(r);
    const pkg = (detail?.packages || []).slice().sort((a: any, b: any) => a.price_vnd - b.price_vnd)[0];
    ok(!!pkg?.variant_id, "get_product: có gói rẻ nhất");
    const fields: Record<string, string> = {};
    for (const f of pkg?.required_fields || []) if (f.required) fields[f.label] = "test@example.com";

    // 6) create_order trừ ví đúng tổng đơn
    const before = (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
    r = await call(apiKey, "create_order", { variant_id: pkg.variant_id, quantity: 1, fields });
    const order = toolJson(r);
    ok(!!order?.order_code && !r.json?.result?.isError, "create_order: trả mã đơn");
    const after = (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
    ok(before - after === order.total_vnd && order.total_vnd > 0, `create_order: ví trừ đúng ${order?.total_vnd}`);

    // 7) get_order + list_orders thấy đơn vừa tạo
    r = await call(apiKey, "get_order", { order_code: order.order_code });
    ok(toolJson(r)?.order_code === order.order_code, "get_order: khớp mã đơn");
    r = await call(apiKey, "list_orders", { limit: 5 });
    ok((toolJson(r)?.orders || []).some((o: any) => o.order_code === order.order_code), "list_orders: có đơn vừa tạo");

    // 7b) KHU MỚI — Trang trí Discord (subsavr): MCP phải tìm thấy +
    // mua được như bot (luật Tín 2026-11-18: dịch vụ mới thì bot
    // Telegram, bot Discord, MCP đều phải cập nhật). Tên sản phẩm
    // KHÔNG chứa chữ "discord" — tìm theo khu vực là đường duy nhất.
    {
      const cat = await prisma.premiumCategory.create({ data: { name: `MCP Collection ${stamp}`, slug: `mcp-collection-${stamp}`, active: true } });
      const prod = await prisma.premiumProduct.create({
        data: {
          name: `MCP Decor ${stamp}`, slug: `ss-mcp-decor-${stamp}`, categoryId: cat.id,
          fulfillment: "MANUAL", providerKind: "avatar_decoration", active: true,
        },
      });
      const va = await prisma.premiumVariant.create({
        data: { productId: prod.id, name: `MCP Decor ${stamp}`, price: 213, cost: 149, providerGroup: "subsavr", active: true },
      });
      try {
        r = await call(apiKey, "search_products", { query: "discord" });
        const byArea = (toolJson(r)?.products || []).find((p: any) => p.slug === prod.slug);
        ok(!!byArea, "search_products 'discord': thấy trang trí Discord (khớp khu vực)");
        ok(byArea?.area === "Trang trí Discord" && byArea?.type === "Trang trí avatar", "search_products: nhãn khu + loại đúng, không lộ tên nguồn");
        ok(byArea?.url === `/premium/ss-mcp-decor-${stamp}`, "search_products: link sản phẩm khớp productUrl hiện hành");
        r = await call(apiKey, "search_products", { query: `MCP Collection ${stamp}` });
        ok((toolJson(r)?.products || []).some((p: any) => p.slug === prod.slug), "search_products: tìm theo tên bộ sưu tập (danh mục)");
        const balCc0 = (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
        r = await call(apiKey, "create_order", { variant_id: va.id, quantity: 1 });
        const ccOrder = toolJson(r);
        const balCc1 = (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
        ok(!!ccOrder?.order_code && !r.json?.result?.isError && balCc0 - balCc1 === 213, "create_order: mua được trang trí Discord, ví trừ $2.13");
      } finally {
        await prisma.premiumOrder.deleteMany({ where: { variantId: va.id } }).catch(() => {});
        await prisma.premiumVariant.delete({ where: { id: va.id } }).catch(() => {});
        await prisma.premiumProduct.delete({ where: { id: prod.id } }).catch(() => {});
        await prisma.premiumCategory.delete({ where: { id: cat.id } }).catch(() => {});
      }
    }

    // 8) Chốt chặn
    r = await rpc(null, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    ok(r.status === 401, "thiếu key → 401");
    r = await rpc("sai_key_nay", { jsonrpc: "2.0", id: 1, method: "tools/list" });
    ok(r.status === 401, "key sai → 401");
    r = await rpc(apiKey, { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "steal_money", arguments: {} } });
    ok(r.json?.error?.code === -32602, "tool lạ → -32602");
    r = await rpc(apiKey, null, "GET");
    ok(r.status === 200 && /create_order/.test(r.text), "GET (AI đọc link) → tài liệu kết nối có create_order");
    // Client MCP thăm dò SSE phải nhận 405
    {
      const res = await fetch(`${BASE}/api/mcp`, { headers: { accept: "text/event-stream", authorization: `Bearer ${apiKey}` } });
      ok(res.status === 405, "GET Accept SSE → 405");
    }
    // Link "Kết nối với AI": token RIÊNG trong ĐƯỜNG DẪN /api/mcp/<token>
    {
      const tok = "mcp_test0123456789abcdef0123456789abcdef0123456789abcdef01";
      await prisma.user.update({ where: { id: user.id }, data: { mcpToken: tok, mcpLastUsedAt: null } });
      const post = (method: string, params?: any) => fetch(`${BASE}/api/mcp/${tok}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 9, method, params }) });
      let res = await post("tools/list");
      let j: any = await res.json().catch(() => null);
      ok(res.status === 200 && (j?.result?.tools || []).length === 12, "POST /api/mcp/<token> → tools/list chạy");
      res = await post("tools/call", { name: "get_balance", arguments: {} });
      j = await res.json().catch(() => null);
      ok(res.status === 200 && /balance_vnd/.test(j?.result?.content?.[0]?.text || ""), "POST /api/mcp/<token> → get_balance chạy");
      const u2 = await prisma.user.findUnique({ where: { id: user.id }, select: { mcpLastUsedAt: true } });
      ok(!!u2?.mcpLastUsedAt, "gọi bằng token → mcpLastUsedAt được ghi");
      res = await fetch(`${BASE}/api/mcp/${tok}`, { headers: { accept: "text/html" } });
      const doc = await res.text();
      ok(res.status === 200 && doc.includes(`/api/mcp/${tok}`), "GET /api/mcp/<token> → tài liệu ghi đúng link đường dẫn");
      // Thu hồi (mcpToken = null) → token chết ngay
      await prisma.user.update({ where: { id: user.id }, data: { mcpToken: null } });
      res = await post("tools/list");
      ok(res.status === 401, "thu hồi link → POST token cũ 401");
    }
    // Whitelist IP có công tắc: bật + IP lạ -> 403; tắt -> gọi lại được
    {
      await prisma.user.update({ where: { id: user.id }, data: { apiKeyIpsEnabled: true, apiKeyIps: "203.0.113.9" } });
      let r2 = await rpc(apiKey, { jsonrpc: "2.0", id: 5, method: "tools/list" });
      ok(r2.status === 403, "whitelist BẬT + IP lạ → 403");
      await prisma.user.update({ where: { id: user.id }, data: { apiKeyIpsEnabled: false } });
      r2 = await rpc(apiKey, { jsonrpc: "2.0", id: 5, method: "tools/list" });
      ok(r2.status === 200, "whitelist TẮT → gọi lại được dù có danh sách");
      await prisma.user.update({ where: { id: user.id }, data: { apiKeyIpsEnabled: null, apiKeyIps: null } });
    }
    // Dán link: key nằm trong URL (?key=), không header — AI vẫn gọi được tool
    {
      const res = await fetch(`${BASE}/api/mcp?key=${apiKey}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" }) });
      const j: any = await res.json().catch(() => null);
      ok(res.status === 200 && (j?.result?.tools || []).length === 12, "POST ?key= (dán link) → tools/list chạy");
    }
    // NẠP TIỀN qua MCP: USDT (mock Boltcoin) + SePay (thông tin chuyển khoản)
    {
      const { spawn } = await import("node:child_process");
      const { setSetting } = await import("../src/lib/settings");
      const depKeys = ["boltcoin_enabled", "boltcoin_api_key", "boltcoin_webhook_secret", "boltcoin_api_url", "sepay_enabled", "sepay_usd_vnd_rate", "fx_manual_usd", "usd_rate", "sepay_secret", "deposit_bonus_tiers", "deposit_min"];
      const savedS: Record<string, string | null> = {};
      for (const k of depKeys) { const row = await prisma.setting.findUnique({ where: { key: k } }); savedS[k] = row ? row.value : null; }
      const mock = spawn("node", ["scripts/mock-boltcoin.mjs"], { stdio: "ignore" });
      const bank = await prisma.bankAccount.create({ data: { bankName: "Vietcombank", accountNumber: "0123456789", holder: "BNT SHOP", active: true, sort: 0 } });
      try {
        await new Promise((r) => setTimeout(r, 600));
        await setSetting("deposit_min", "500"); // chốt tối thiểu 500đ cho hermetic
        // (a) USDT chưa cấu hình -> lỗi khả dụng; SePay GĐ3 KHÔNG cần tỉ giá nữa -> tạo lệnh được kể cả khi fx trống
        await setSetting("boltcoin_api_key", "");
        r = await call(apiKey, "create_deposit", { amount_vnd: 257390 });
        ok(r.json?.result?.isError === true, "create_deposit USDT chưa cấu hình -> toolError");
        await setSetting("sepay_enabled", "1"); await setSetting("sepay_secret", "sepay_test_secret_mcp"); await setSetting("fx_manual_usd", "");
        r = await call(apiKey, "create_deposit", { amount_vnd: 257390, method: "sepay" });
        ok(r.json?.result?.isError !== true && toolJson(r)?.amount_vnd === 257390, "create_deposit SePay không cần tỉ giá (GĐ3) -> tạo lệnh 257.390đ");
        // (b) SePay đủ cấu hình -> tạo LỆNH chờ: đúng VNĐ khoá + nội dung mã nạp;
        // webhook SePay báo giao dịch khớp -> get_deposit thấy APPROVED đã cộng.
        await setSetting("fx_manual_usd", "25739");
        await setSetting("sepay_secret", "sepay_test_secret_mcp");
        await setSetting("deposit_bonus_tiers", "[]");
        const balSepay0 = (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
        r = await call(apiKey, "create_deposit", { amount_vnd: 257390, method: "sepay" });
        const sd = toolJson(r);
        ok(sd?.method === "sepay" && sd?.status === "PENDING" && String(sd?.deposit_code || "").startsWith("NAP") && sd?.amount_vnd === 257390 && sd?.account_number === "0123456789" && String(sd?.transfer_content || "").includes(user.depositCode), `create_deposit SePay: lệnh ${sd?.deposit_code} chờ + 257.390đ + nội dung mã nạp`);
        ok(String(sd?.qr_image_url || "").includes("img.vietqr.io") && String(sd?.qr_image_url || "").includes("amount=257390") && String(sd?.qr_image_url || "").includes("addInfo=") && String(sd?.instructions || "").includes("manual review"), "create_deposit SePay: link QR VietQR có sẵn số tiền + nội dung, hướng dẫn có cảnh báo duyệt tay");
        const wh = await fetch(`${BASE}/api/webhooks/sepay`, { method: "POST", headers: { "content-type": "application/json", authorization: "Apikey sepay_test_secret_mcp" }, body: JSON.stringify({ id: `mcptx_${stamp}`, transferAmount: sd.amount_vnd, content: sd.transfer_content, transferType: "in", gateway: "VCB" }) });
        const whj: any = await wh.json().catch(() => null);
        r = await call(apiKey, "get_deposit", { deposit_code: sd.deposit_code });
        const gdS = toolJson(r);
        const balSepay1 = (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
        ok(whj?.matched === true && gdS?.status === "APPROVED" && gdS?.credited === true && balSepay1 - balSepay0 === 257390, `webhook khớp lệnh MCP -> APPROVED + ví +257.390đ (delta=${balSepay1 - balSepay0})`);
        ok(gdS?.amount_vnd === 257390 && gdS?.account_number === "0123456789" && String(gdS?.qr_image_url || "").includes("amount=257390"), "get_deposit SePay: trả lại đủ số VNĐ + ngân hàng + QR của lệnh");
        // (c) USDT qua mock: tạo phiên -> PENDING; cổng CONFIRMED -> get_deposit APPROVED + ví +257.390đ
        await setSetting("boltcoin_enabled", "1"); await setSetting("boltcoin_api_key", "Boltcoin_test_key");
        await setSetting("boltcoin_webhook_secret", "Boltcoinwhsec_test"); await setSetting("boltcoin_api_url", "http://127.0.0.1:3997");
        const bal0 = (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
        r = await call(apiKey, "create_deposit", { amount_vnd: 257390 });
        const dd = toolJson(r);
        ok(dd?.method === "usdt" && String(dd?.deposit_code || "").startsWith("NAP") && dd?.status === "PENDING" && !!dd?.payment_address, `create_deposit USDT: phiên ${dd?.deposit_code} PENDING + địa chỉ`);
        const imgItem = (r.json?.result?.content || []).find((c: any) => c?.type === "image");
        ok(!!imgItem && imgItem.mimeType === "image/png" && String(imgItem.data || "").length > 500, "create_deposit USDT: kèm ảnh QR PNG của địa chỉ nạp");
        ok(String(dd?.trust_wallet_link || "").startsWith("https://link.trustwallet.com/send") && String(dd?.trust_wallet_link || "").includes(String(dd?.payment_address)) && String(dd?.trust_wallet_link || "").includes("amount=") && dd?.payment_page_url === dd?.checkout_url && String(dd?.instructions || "").includes("manual review"), "create_deposit USDT: link Trust Wallet điền sẵn + link trang thanh toán + cảnh báo duyệt tay");
        r = await call(apiKey, "get_deposit", { deposit_code: dd.deposit_code });
        let gd = toolJson(r);
        ok(gd?.status === "PENDING" && gd?.credited === false, "get_deposit: đang chờ");
        await fetch("http://127.0.0.1:3997/__control", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ externalOrderId: dd.deposit_code, status: "CONFIRMED" }) });
        const depRow = await prisma.deposit.findFirst({ where: { code: dd.deposit_code } });
        const pd = JSON.parse(depRow?.providerData || "{}"); delete pd.lastCheck;
        await prisma.deposit.update({ where: { id: depRow!.id }, data: { providerData: JSON.stringify(pd) } });
        r = await call(apiKey, "get_deposit", { deposit_code: dd.deposit_code });
        gd = toolJson(r);
        const bal1 = (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
        ok(gd?.status === "APPROVED" && gd?.credited === true && bal1 - bal0 === 257390, `get_deposit: APPROVED + ví +257.390đ (delta=${bal1 - bal0})`);
        // (d) Số dư: balance_vnd = đúng số dư VNĐ gốc (GĐ3: không quy đổi)
        r = await call(apiKey, "get_balance");
        const gb = toolJson(r);
        ok(gb?.balance_vnd === bal1, "get_balance: balance_vnd = số dư VNĐ gốc");
      } finally {
        mock.kill();
        await prisma.bankAccount.delete({ where: { id: bank.id } }).catch(() => {});
        for (const k of depKeys) {
          if (savedS[k] === null) await prisma.setting.delete({ where: { key: k } }).catch(() => {});
          else await prisma.setting.update({ where: { key: k }, data: { value: savedS[k] as string } }).catch(() => {});
        }
      }
    }
    // ===== Tool mới: khuyến mãi / bài viết / thông báo (lệnh Tín 2026-11-16) =====
    {
      const { setSetting } = await import("../src/lib/settings");
      const keys = ["announcement_bar", "sys_announce_enabled", "sys_announce_content", "home_modal_enabled", "home_modal_content", "deposit_bonus_tiers", "module_promo", "module_blog", "module_flashsale", "flash_max_percent"];
      const saved: Record<string, string | null> = {};
      for (const k of keys) { const row = await prisma.setting.findUnique({ where: { key: k } }); saved[k] = row ? row.value : null; }
      const pub = await prisma.discountCode.create({ data: { code: `MCP-PUB-${stamp}`.toUpperCase(), type: "PERCENT", value: 15, scope: "ALL", active: true, isPublic: true } });
      const priv = await prisma.discountCode.create({ data: { code: `MCP-PRV-${stamp}`.toUpperCase(), type: "PERCENT", value: 50, scope: "ALL", active: true, isPublic: false } });
      const sale = await prisma.flashSale.create({ data: { name: `MCP Flash ${stamp}`, percent: 20, startsAt: new Date(Date.now() - 3600e3), endsAt: new Date(Date.now() + 3600e3), scope: "PREMIUM", active: true } });
      const post = await prisma.post.create({ data: { title: `MCP Bài viết ${stamp}`, slug: `mcp-bai-viet-${stamp}`, excerpt: "Tóm tắt MCP", content: "<p>Nội dung <b>MCP</b> đầy đủ</p>", published: true } });
      const draft = await prisma.post.create({ data: { title: `MCP Nháp ${stamp}`, slug: `mcp-nhap-${stamp}`, content: "nháp", published: false } });
      try {
        await setSetting("module_promo", "1"); await setSetting("module_blog", "1"); await setSetting("module_flashsale", "1"); await setSetting("flash_max_percent", "100");
        await setSetting("deposit_bonus_tiers", JSON.stringify([{ from: 2600000, percent: 5 }])); // GĐ3: mốc nạp VNĐ nguyên
        await setSetting("announcement_bar", "MCP thông báo thanh trên");
        await setSetting("sys_announce_enabled", "1"); await setSetting("sys_announce_content", "<p>MCP thông báo hệ thống</p>");
        await setSetting("home_modal_enabled", "0"); await setSetting("home_modal_content", "");

        let rr = await call(apiKey, "list_promotions");
        const promo = toolJson(rr);
        ok(promo?.flash_sale?.percent === 20 && promo?.flash_sale?.name === `MCP Flash ${stamp}`, "list_promotions: flash sale đang chạy");
        ok(Array.isArray(promo?.discount_codes) && promo.discount_codes.some((c: any) => c.code === pub.code && c.percent === 15), "list_promotions: mã công khai đang chạy");
        ok(Array.isArray(promo?.discount_codes) && !promo.discount_codes.some((c: any) => c.code === priv.code), "list_promotions: mã riêng tư KHÔNG lộ");
        ok(Array.isArray(promo?.deposit_bonus_tiers) && promo.deposit_bonus_tiers.some((t: any) => t.bonus_percent === 5 && t.deposit_from === "2.600.000đ"), "list_promotions: mốc thưởng nạp");

        rr = await call(apiKey, "list_blog_posts", { query: "MCP" });
        const blog = toolJson(rr);
        ok(Array.isArray(blog?.posts) && blog.posts.some((p: any) => p.slug === post.slug) && !blog.posts.some((p: any) => p.slug === draft.slug), "list_blog_posts: bài đã đăng hiện, bản nháp ẩn");

        rr = await call(apiKey, "get_blog_post", { slug: post.slug });
        const full = toolJson(rr);
        ok(full?.title === post.title && typeof full?.content === "string" && full.content.includes("Nội dung") && !full.content.includes("<b>"), "get_blog_post: nội dung đầy đủ dạng chữ");
        rr = await call(apiKey, "get_blog_post", { slug: draft.slug });
        ok(!!rr.json?.result?.isError, "get_blog_post: bản nháp bị chặn");

        rr = await call(apiKey, "get_announcements");
        const ann = toolJson(rr);
        ok(Array.isArray(ann?.announcements) && ann.announcements.some((a: any) => a.kind === "top_bar" && a.text.includes("thanh trên")) && ann.announcements.some((a: any) => a.kind === "system" && a.text.includes("hệ thống")) && !ann.announcements.some((a: any) => a.kind === "home_popup"), "get_announcements: bar + hệ thống, popup tắt thì không có");
      } finally {
        await prisma.discountCode.deleteMany({ where: { id: { in: [pub.id, priv.id] } } });
        await prisma.flashSale.delete({ where: { id: sale.id } }).catch(() => {});
        await prisma.post.deleteMany({ where: { id: { in: [post.id, draft.id] } } });
        for (const k of keys) {
          if (saved[k] === null) await prisma.setting.delete({ where: { key: k } }).catch(() => {});
          else await prisma.setting.update({ where: { key: k }, data: { value: saved[k] as string } }).catch(() => {});
        }
      }
    }
    // notification (không id) gọi create_order: không được thực thi
    const balBefore = (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
    r = await rpc(apiKey, { jsonrpc: "2.0", method: "tools/call", params: { name: "create_order", arguments: { variant_id: pkg.variant_id, quantity: 1, fields } } });
    const balAfter = (await prisma.user.findUnique({ where: { id: user.id }, select: { balance: true } }))!.balance;
    ok(r.status === 202 && balBefore === balAfter, "notification tools/call: 202 + không trừ tiền");
  } finally {
    await prisma.notification.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.premiumOrder.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.deposit.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.transaction.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    await prisma.$disconnect();
  }
  console.log(fail === 0 ? `ALL PASS (${pass})` : `FAILED: ${fail} fail / ${pass} pass`);
  process.exit(fail === 0 ? 0 : 1);
}

main();

import "./test-bootstrap";
/**
 * Test end-to-end nguồn SubSavr (Trang trí Discord, Phase B2) với mock
 * server (scripts/mock-subsavr.mjs, cổng 3997) + route thật:
 *  P1 toán thuần: EUR cents -> USD cents (ceil ×1.08), markup làm tròn
 *     LÊN, request_id xác định UUID v4, map trạng thái, markup riêng
 *     theo type thắng markup chung.
 *  C1 config: route config/subsavr admin phụ -> 403; sync chưa cấu
 *     hình -> 400 "Chưa cấu hình SubSavr"; super POST lưu key tạo
 *     Provider SUBSAVR; GET chỉ trả cờ, KHÔNG lộ key.
 *  S1 đồng bộ: 4/5 vật phẩm (available=false bị bỏ) -> SP + gói nhóm
 *     "subsavr", giá vốn/bán đúng markup; chạy lại không trùng.
 *  S2 tôn trọng: syncEnabled=false giữ giá; sản phẩm tắt tay không bị
 *     bật lại; tên override không bị ghi đè.
 *  G1 catalog: subsavr_enabled=0 -> không có nhóm subsavr; =1 -> có
 *     nhóm nhãn "Trang trí Discord".
 *  O1 mua 2 -> DELIVERED, 2 gift link; mock tạo đúng 1 đơn.
 *  O2 idempotent: request_id đã có phía mock -> execute KHÔNG tạo thêm.
 *  O3 completed không link -> giữ PENDING. O4 cancelled -> REFUNDED +
 *     ví hồi đủ.
 *  W1 webhook: chưa secret -> 503; sai ký -> 401; ký đúng test -> 200;
 *     gửi trùng event -> duplicate, receipt đúng 1 dòng.
 *  P7 bìa bộ sưu tập: trích hero từ trang công khai — khớp đúng tên
 *     bộ mới nhận, chuẩn hoá host CDN Discord, sai tên/host lạ -> null.
 *  PR tiến trình đồng bộ (thanh tiến trình web): parse/fresh/% thuần;
 *     sync mô phỏng 320 SP qua itemsOverride -> mốc theo đợt 25 tăng
 *     dần tới 320/320; begin chặn phiên đang chạy tươi, cho qua
 *     phiên treo quá hạn; run ghi done + tóm tắt.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name}`, extra ?? ""); }
}

async function main() {
  const { prisma } = await import("../src/lib/db");
  const { getSettings, setSetting } = await import("../src/lib/settings");
  const { ssEurCostCents, ssSellCents, ssSellVnd, ssRoundSellVnd, subsavrRequestId, mapSubsavrOrder, subsavrMarkupFor, ssQuote, ssCreateOrder, parseSsListingAssets, parseSsCollectionBanner, ssCollectionPageSlugs } = await import("../src/lib/subsavr");
  const { syncSubsavrCatalog } = await import("../src/lib/subsavr-sync");
  const { executeSubsavrPremiumOrder, pollSubsavrPremiumOrder } = await import("../src/lib/subsavr-orders");
  const { createPremiumOrder, ensurePremiumOrderFulfillment } = await import("../src/lib/orders");
  const { buildCatalogGroups } = await import("../src/lib/discord-catalog");
  const { planSubsavrWrites, saveActivitySubsavrConfig, syncActivitySubsavr } = await import("../src/lib/activity-admin");
  const { signActivityToken } = await import("../src/lib/discord-activity");
  const { DASH_SUPER_ADMIN_ID } = await import("../src/lib/discord-dash");
  const cfgRoute = await import("../src/app/api/activity/admin/config/subsavr/route");
  const cfgGET = cfgRoute.GET;
  // Phase H: endpoint GHI cấu hình SubSavr phía Mini App đã bỏ
  // (cấu hình ở web, dùng chung lib) — test gọi thẳng lib
  // saveActivitySubsavrConfig/syncActivitySubsavr như web dùng.
  const superAdmin = { discordId: DASH_SUPER_ADMIN_ID, username: "super", isSuper: true };
  const webhookRoute = await import("../src/app/api/webhooks/subsavr/route");
  const webhookPOST = webhookRoute.POST;
  const { hashPassword } = await import("../src/lib/password");

  /* ---- P: toán thuần ---- */
  check("P1a cost 177 EURc -> 192 USDc (ceil x1.08)", ssEurCostCents(177) === 192, ssEurCostCents(177));
  check("P1b bán markup 10% -> 212 (ceil 211.2)", ssSellCents(177, 10) === 212, ssSellCents(177, 10));
  check("P1c bán markup 0 -> bằng cost", ssSellCents(376, 0) === 407, ssSellCents(376, 0));
  // Làm tròn giá bán về nghìn đồng (luật Tín 2026-11-30): lẻ >= 0,6 nghìn -> LÊN, dưới -> XUỐNG.
  check("P1d tròn: lẻ 0,59 nghìn (12.590đ) -> XUỐNG 12.000đ", ssRoundSellVnd(12590) === 12000, ssRoundSellVnd(12590));
  check("P1e tròn: lẻ đúng 0,6 nghìn (12.600đ) -> LÊN 13.000đ", ssRoundSellVnd(12600) === 13000, ssRoundSellVnd(12600));
  check("P1f tròn: lẻ 0,99 nghìn (12.990đ) -> LÊN 13.000đ", ssRoundSellVnd(12990) === 13000, ssRoundSellVnd(12990));
  check("P1g tròn: chẵn nghìn 12.000đ giữ nguyên", ssRoundSellVnd(12000) === 12000, ssRoundSellVnd(12000));
  check("P1h tròn: 599đ -> xuống, 0đ -> 0đ", ssRoundSellVnd(11599) === 11000 && ssRoundSellVnd(0) === 0, ssRoundSellVnd(11599));
  check("P1i ssSellVnd đã gồm làm tròn nghìn: 177 EURc markup 10% -> 55.120đ -> 55.000đ", ssSellVnd(177, 10) === 55000, ssSellVnd(177, 10));
  const rid1 = subsavrRequestId("PRE123", 0);
  check("P2 request_id xác định + dạng UUID v4", rid1 === subsavrRequestId("PRE123", 0) && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(rid1), rid1);
  check("P3a completed + link -> DELIVERED", mapSubsavrOrder({ status: "completed", request_id: "x", gift_links: ["https://discord.gift/A"] }).status === "DELIVERED");
  check("P3b completed không link -> PROCESSING", mapSubsavrOrder({ status: "completed", request_id: "x", gift_links: [] }).status === "PROCESSING");
  check("P3c cancelled -> FAILED", mapSubsavrOrder({ status: "cancelled", request_id: "x" }).status === "FAILED");
  check("P3d link scheme lạ bị lọc", mapSubsavrOrder({ status: "completed", request_id: "x", gift_links: ["javascript:alert(1)"] }).status === "PROCESSING");
  check("P4 markup riêng theo type thắng chung", subsavrMarkupFor({ subsavr_markup_percent: "10", subsavr_markup_profile_effect: "20" }, "profile_effect") === 20
    && subsavrMarkupFor({ subsavr_markup_percent: "10" }, "profile_effect") === 10
    && subsavrMarkupFor({}, "x") === 0);
  // P6: trích asset động nguyên bản từ published-listings (fixture
  // đúng hình dạng đã kiểm chứng sống 2026-12-01).
  const fxHash = "a".repeat(64), fxHash2 = "b".repeat(64), fxHash3 = "c".repeat(64);
  const plate = parseSsListingAssets({ sku: { tenant_metadata: { collectibles: { type: 2, assets: { static_image_path: `assets/content/${fxHash}`, animated_image_path: `assets/content/${fxHash2}` } } } } });
  check("P6a nameplate: animated_image_path -> animUrl CDN đầy đủ", plate.animUrl === `https://cdn.discordapp.com/assets/content/${fxHash2}` && plate.fxLayers === null, plate);
  const fx = parseSsListingAssets({ sku: { tenant_metadata: { collectibles: { type: 1, item: { reduced_motion_src: `https://cdn.discordapp.com/assets/content/${fxHash3}`, effects: [
    { src: `https://cdn.discordapp.com/assets/content/${fxHash}`, loop: false, z_index: 100, position: { x: 0, y: 0 } },
    { src: "https://evil.example.com/x.png", loop: true, z_index: 101, position: { x: 1, y: 2 } },
  ] } } } } });
  check("P6b effect: giữ lớp CDN Discord, loại lớp host lạ", !!fx.fxLayers && fx.fxLayers.layers.length === 1 && fx.fxLayers.layers[0].src.endsWith(fxHash) && fx.fxLayers.reducedMotionSrc?.endsWith(fxHash3) === true, fx);
  const frame = parseSsListingAssets({ sku: { tenant_metadata: { collectibles: { type: 3, layers: [{ id: "1" }] } } } });
  check("P6c frame: nguồn tĩnh -> không bịa asset động", frame.animUrl === null && frame.fxLayers === null, frame);
  check("P6d listing rác -> rỗng an toàn", parseSsListingAssets(null).animUrl === null && parseSsListingAssets({}).fxLayers === null);
  const plateMedia = parseSsListingAssets({ sku: { tenant_metadata: { collectibles: { type: 2, assets: { static_image_path: "media/v1/collectibles-shop/1471911196448784704/static", animated_image_path: "media/v1/collectibles-shop/1471911196448784704/animated" } } } } });
  check("P6e nameplate dạng media/v1/<sku>/animated -> animUrl", plateMedia.animUrl === "https://cdn.discordapp.com/media/v1/collectibles-shop/1471911196448784704/animated", plateMedia);
  // P6f/P6g: Avatar Decoration (type 0) — asset động nằm ở
  // item.assets.animated_image_path (hình dạng kiểm chứng sống
  // 2026-12-03 trên SKU thật); thiếu animated_image_path (món
  // tĩnh thật) -> animUrl null, không bịa.
  const avDeco = parseSsListingAssets({ sku: { tenant_metadata: { collectibles: { type: 0, item: { asset: "a_x", assets: { static_image_path: `assets/content/${fxHash}`, animated_image_path: `assets/content/${fxHash2}` } } } } } });
  check("P6f avatar decoration: animated_image_path -> animUrl", avDeco.animUrl === `https://cdn.discordapp.com/assets/content/${fxHash2}` && avDeco.fxLayers === null, avDeco);
  const avStatic = parseSsListingAssets({ sku: { tenant_metadata: { collectibles: { type: 0, item: { asset: "x", assets: { static_image_path: `assets/content/${fxHash}` } } } } } });
  check("P6g avatar decoration tĩnh thật -> animUrl null", avStatic.animUrl === null && avStatic.fxLayers === null, avStatic);
  // P7: trích bìa bộ sưu tập từ trang công khai (fixture đúng hình
  // dạng HTML thật): hero fetchPriority="high" + alt "<Tên> Discord
  // Shop collection" mới nhận; chuẩn hoá media.discordapp.net ->
  // cdn.discordapp.com và bỏ query; sai tên/thiếu hero/host lạ -> null.
  const coverHash = "bdf25e3f353922985858d54753595b695271ad2d4bcaa3674633724067182d4e";
  const coverHtml = `<html><body><img src="https://cdn.discordapp.com/media/v1/collectibles-shop/${"a".repeat(64)}" alt="thumb"/><img src="https://media.discordapp.net/media/v1/collectibles-shop/${coverHash}?format=webp" alt="12 Days of Discord Discord Shop collection" fetchPriority="high" class="absolute inset-0"/></body></html>`;
  check("P7a bìa: hero khớp tên -> URL cdn chuẩn, bỏ query", parseSsCollectionBanner(coverHtml, "12 Days of Discord") === `https://cdn.discordapp.com/media/v1/collectibles-shop/${coverHash}`, parseSsCollectionBanner(coverHtml, "12 Days of Discord"));
  check("P7b bìa: sai tên bộ -> null (không gắn nhầm)", parseSsCollectionBanner(coverHtml, "Zenless Zone Zero") === null);
  check("P7c bìa: thiếu fetchPriority high -> null", parseSsCollectionBanner(coverHtml.replace('fetchPriority="high"', ""), "12 Days of Discord") === null);
  check("P7d bìa: host lạ -> null", parseSsCollectionBanner(coverHtml.replace("media.discordapp.net", "evil.example.com"), "12 Days of Discord") === null);
  check("P7e slugs: slug DB bỏ tiền tố đứng đầu", ssCollectionPageSlugs("12 Days of Discord", "ss-12-days-of-discord")[0] === "12-days-of-discord", ssCollectionPageSlugs("12 Days of Discord", "ss-12-days-of-discord"));
  check("P5a plan: khoá lạ -> lỗi", planSubsavrWrites({ hacker: "1" }).ok === false);
  check("P5b plan: secret trống -> không ghi", (() => { const p = planSubsavrWrites({ apiKey: "", webhookSecret: "" }); return p.ok && !p.secretsUpdated.length; })());
  check("P5c plan: markup rác -> lỗi", planSubsavrWrites({ markupPercent: "abc" }).ok === false);

  const proc: ChildProcess = spawn("node", ["scripts/mock-subsavr.mjs"], { stdio: "ignore" });
  const mockState = async () => (await (await fetch("http://127.0.0.1:3997/__state")).json()) as any;
  const SUB_ID = "555666777888999000";
  const origAdmins = (await getSettings()).discord_dash_admins;
  const origOauth = (await getSettings()).discord_dash_oauth_secret;
  const savedSettings = new Map<string, string | null>();
  for (const k of ["subsavr_enabled", "subsavr_markup_percent", "subsavr_markup_profile_effect", "subsavr_webhook_secret", "subsavr_sync_progress"]) {
    const row = await prisma.setting.findUnique({ where: { key: k } }).catch(() => null);
    savedSettings.set(k, row?.value ?? null);
  }
  let providerId = 0;
  let userId = 0;
  const orderIds: number[] = [];

  try {
    await new Promise((r) => setTimeout(r, 900));
    await prisma.webhookReceipt.deleteMany({ where: { ref: { startsWith: "subsavr:" } } });
    await prisma.provider.deleteMany({ where: { driver: "SUBSAVR" } });
    await setSetting("discord_dash_oauth_secret", "test-secret-not-real");
    const km = `${process.env.APP_ENC_KEY || ""}|test-secret-not-real`;
    const subTok = signActivityToken({ id: SUB_ID, name: "sub-admin" }, km);
    const superTok = signActivityToken({ id: DASH_SUPER_ADMIN_ID, name: "super" }, km);
    await setSetting("discord_dash_admins", JSON.stringify([{ id: SUB_ID, addedBy: DASH_SUPER_ADMIN_ID, addedAt: new Date().toISOString(), lastLoginAt: null }]));
    const req = (path: string, token?: string, body?: string) => new NextRequest(`http://localhost${path}`, {
      method: body !== undefined ? "POST" : "GET", body,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });

    /* ---- C: config endpoints ---- */
    let res = await cfgGET(req("/api/activity/admin/config/subsavr", subTok));
    check("C1a config GET admin phụ -> 403", res.status === 403, res.status);
    const syncUnconf = await syncActivitySubsavr(superAdmin);
    check("C1b sync chưa cấu hình -> lỗi gọn", syncUnconf.ok === false && !syncUnconf.ok && syncUnconf.error === "Chưa cấu hình SubSavr", syncUnconf);
    const cfgSave = await saveActivitySubsavrConfig(superAdmin, {
      apiUrl: "http://127.0.0.1:3997/api/reseller/v1", apiKey: "ss_test_mock", markupPercent: "10",
    });
    check("C1c super lưu cấu hình (lib dùng chung web) -> ok", cfgSave.ok === true, cfgSave);
    const provider = await prisma.provider.findFirst({ where: { driver: "SUBSAVR" } });
    check("C1d Provider SUBSAVR được tạo với key", !!provider && provider!.apiKey === "ss_test_mock", provider?.driver);
    providerId = provider!.id;
    res = await cfgGET(req("/api/activity/admin/config/subsavr", superTok));
    const cfgText = await res.text();
    check("C1e GET super -> apiKeySet=true + KHÔNG lộ key + có số dư", cfgText.includes('"apiKeySet":true') && !cfgText.includes("ss_test_mock") && cfgText.includes('"balanceEurCents":100000'), cfgText.slice(0, 300));

    /* ---- S: đồng bộ ---- */
    await setSetting("subsavr_markup_profile_effect", "20");
    const r1 = await syncSubsavrCatalog(provider as any);
    check("S1a sync kéo 4 vật phẩm (bỏ available=false)", r1.total === 4 && r1.created === 4, r1);
    const blood = await prisma.premiumProduct.findFirst({ where: { providerId, providerProductId: "ss-bloodweb" }, include: { variants: true } });
    check("S1b SP + gói nhóm subsavr", !!blood && blood!.variants.length === 1 && blood!.variants[0].providerGroup === "subsavr");
    check("S1c giá vốn 49.920đ / bán 55.000đ (GĐ3: 192/212 cent × 260, markup chung 10%, bán làm tròn nghìn 55.120 -> 55.000)", blood!.variants[0].cost === 49920 && blood!.variants[0].price === 55000, blood!.variants[0]);
    const fx = await prisma.premiumProduct.findFirst({ where: { providerId, providerProductId: "ss-sakura-fx" }, include: { variants: true } });
    check("S1d markup riêng profile_effect 20%: cost 105.820đ / bán 127.000đ (407/489 cent × 260, bán làm tròn nghìn 127.140 -> 127.000)", fx!.variants[0].cost === 105820 && fx!.variants[0].price === 127000, fx!.variants[0]);
    check("S1e danh mục theo category nguồn", (await prisma.premiumCategory.findUnique({ where: { id: blood!.categoryId ?? 0 } }))?.name === "Dead by Daylight");
    check("S1f lastSyncAt đã ghi", !!(await prisma.provider.findUnique({ where: { id: providerId } }))?.lastSyncAt);
    const r2 = await syncSubsavrCatalog(provider as any);
    check("S1g đồng bộ lại không tạo trùng", r2.created === 0 && (await prisma.premiumProduct.count({ where: { providerId } })) === 4, r2);

    /* ---- S2: tôn trọng cờ tay ---- */
    await prisma.premiumProduct.update({ where: { id: fx!.id }, data: { syncEnabled: false } });
    await prisma.premiumVariant.update({ where: { id: fx!.variants[0].id }, data: { price: 99999 } });
    await prisma.premiumProduct.update({ where: { id: blood!.id }, data: { active: false } });
    await syncSubsavrCatalog(provider as any);
    const fxFrozen = await prisma.premiumVariant.findUnique({ where: { id: fx!.variants[0].id } });
    check("S2a syncEnabled=false: giá giữ 99999", fxFrozen!.price === 99999, fxFrozen!.price);
    const bloodAfter = await prisma.premiumProduct.findUnique({ where: { id: blood!.id } });
    check("S2b sản phẩm tắt tay KHÔNG bị bật lại", bloodAfter!.active === false);
    await prisma.premiumProduct.update({ where: { id: fx!.id }, data: { syncEnabled: true } });
    await prisma.premiumProduct.update({ where: { id: blood!.id }, data: { active: true } });

    /* ---- G: catalog gating ---- */
    await setSetting("subsavr_enabled", "0");
    let groups = await buildCatalogGroups();
    check("G1a tắt công tắc -> không nhóm subsavr", !groups.some((g) => g.key === "subsavr"));
    check("G1b catalog vẫn trả mảng hợp lệ khi tắt", Array.isArray(groups));
    await setSetting("subsavr_enabled", "1");
    groups = await buildCatalogGroups();
    const ssGroup = groups.find((g) => g.key === "subsavr");
    check("G1c bật công tắc -> nhóm subsavr nhãn Trang trí Discord", !!ssGroup && ssGroup.label === "Trang trí Discord" && ssGroup.products.length === 4, ssGroup);

    /* ---- O: đơn hàng ---- */
    const user = await prisma.user.create({
      data: {
        username: `ss_test_${Date.now()}`, email: `ss${Date.now()}@test.local`,
        passwordHash: await hashPassword("Test@123"), apiKey: `ssk${Date.now()}`, depositCode: "SSTEST", refCode: `SSR${Date.now()}`.slice(0, 12),
        balance: 26000000, emailVerified: true, // GĐ3: 100.000 cent cũ × 260
      },
    });
    userId = user.id;
    const vBlood = blood!.variants[0];
    const o1 = await createPremiumOrder({ user: user as any, variantId: vBlood.id, quantity: 2, buyerInfo: user.email });
    orderIds.push(o1.id);
    await ensurePremiumOrderFulfillment(o1.id);
    const o1After = await prisma.premiumOrder.findUnique({ where: { id: o1.id } });
    check("O1a đơn DELIVERED", o1After!.status === "DELIVERED", o1After!.status);
    check("O1b deliveryData có 2 gift link", (o1After!.deliveryData || "").split("\n").filter((x) => x.includes("discord.gift")).length === 2, o1After!.deliveryData);
    check("O1c mock chỉ tạo đúng 1 đơn", (await mockState()).createCount === 1, await mockState());

    // O2: request_id đã tồn tại phía mock -> execute không tạo thêm
    const o2 = await createPremiumOrder({ user: user as any, variantId: vBlood.id, quantity: 1, buyerInfo: user.email });
    orderIds.push(o2.id);
    const rid2 = subsavrRequestId(o2.code, 0);
    const total2 = await ssQuote(provider as any, [{ id: "ss-bloodweb", qty: 1 }]);
    await ssCreateOrder(provider as any, [{ id: "ss-bloodweb", qty: 1 }], total2, rid2);
    const ccBefore = (await mockState()).createCount;
    const o2cur = await prisma.premiumOrder.findUnique({ where: { id: o2.id } });
    await executeSubsavrPremiumOrder({ order: o2cur as any, variant: vBlood as any, provider: provider as any });
    const o2After = await prisma.premiumOrder.findUnique({ where: { id: o2.id } });
    check("O2a execute gặp đơn có sẵn -> DELIVERED, không tạo thêm", o2After!.status === "DELIVERED" && (await mockState()).createCount === ccBefore, { status: o2After!.status, ccBefore, now: (await mockState()).createCount });

    // O3: completed không link -> giữ PENDING
    const nolink = await prisma.premiumProduct.findFirst({ where: { providerId, providerProductId: "ss-nolink" }, include: { variants: true } });
    const o3 = await createPremiumOrder({ user: user as any, variantId: nolink!.variants[0].id, quantity: 1, buyerInfo: user.email });
    orderIds.push(o3.id);
    await ensurePremiumOrderFulfillment(o3.id);
    let o3cur = await prisma.premiumOrder.findUnique({ where: { id: o3.id } });
    o3cur = await pollSubsavrPremiumOrder(o3cur as any);
    check("O3 completed không link -> vẫn PENDING", o3cur!.status === "PENDING", o3cur!.status);

    // O4: cancelled -> REFUNDED + ví hồi đủ
    const cancelP = await prisma.premiumProduct.findFirst({ where: { providerId, providerProductId: "ss-cancel" }, include: { variants: true } });
    const balBefore = (await prisma.user.findUnique({ where: { id: userId } }))!.balance;
    const o4 = await createPremiumOrder({ user: user as any, variantId: cancelP!.variants[0].id, quantity: 1, buyerInfo: user.email });
    orderIds.push(o4.id);
    await ensurePremiumOrderFulfillment(o4.id);
    const o4After = await prisma.premiumOrder.findUnique({ where: { id: o4.id } });
    const balAfter = (await prisma.user.findUnique({ where: { id: userId } }))!.balance;
    check("O4a cancelled -> REFUNDED", o4After!.status === "REFUNDED", o4After!.status);
    check("O4b ví khách hồi đủ", balAfter === balBefore, { balBefore, balAfter });

    /* ---- PR: tiến trình đồng bộ (thanh tiến trình web) ---- */
    const prog = await import("../src/lib/subsavr-progress");
    const { beginActivitySubsavrSync, runActivitySubsavrSync } = await import("../src/lib/activity-admin");
    check("PR1a parse tiến trình hợp lệ", (() => { const p = prog.parseSyncProgress(JSON.stringify({ state: "running", stage: "items", processed: 30, total: 120, startedAt: "2026-11-28T00:00:00.000Z", finishedAt: null, error: null, result: null })); return !!p && p.processed === 30 && p.total === 120 && p.stage === "items"; })());
    check("PR1b parse rác -> null", prog.parseSyncProgress("{hỏng") === null && prog.parseSyncProgress("") === null && prog.parseSyncProgress(JSON.stringify({ state: "lạ" })) === null);
    const nowMs = Date.now();
    check("PR2a running tươi -> còn chạy", prog.isSyncRunningFresh({ state: "running", stage: "items", processed: 1, total: 9, startedAt: new Date(nowMs - 60_000).toISOString(), finishedAt: null, error: null, result: null }, nowMs) === true);
    check("PR2b running quá 15 phút -> coi như treo", prog.isSyncRunningFresh({ state: "running", stage: "items", processed: 1, total: 9, startedAt: new Date(nowMs - 20 * 60_000).toISOString(), finishedAt: null, error: null, result: null }, nowMs) === false);
    check("PR2c done -> không chạy", prog.isSyncRunningFresh({ state: "done", stage: "finalize", processed: 9, total: 9, startedAt: new Date(nowMs).toISOString(), finishedAt: new Date(nowMs).toISOString(), error: null, result: null }, nowMs) === false);
    check("PR3 % tiến trình", prog.syncPercent({ state: "running", stage: "catalog", processed: 0, total: null, startedAt: "", finishedAt: null, error: null, result: null }) === null
      && prog.syncPercent({ state: "running", stage: "items", processed: 50, total: 200, startedAt: "", finishedAt: null, error: null, result: null }) === 25
      && prog.syncPercent({ state: "done", stage: "finalize", processed: 200, total: 200, startedAt: "", finishedAt: "", error: null, result: null }) === 100);
    // PR4: đồng bộ mô phỏng 320 sản phẩm qua itemsOverride — mốc
    // tiến trình phải tăng dần theo đợt 25 và chạm 320/320.
    const bulkItems = Array.from({ length: 320 }, (_, i) => ({
      id: `ss-bulk-${i}`, name: `Bulk Decor ${i}`, category: "BulkCat", type: "avatar_decoration",
      unit_eur_cents: 100, image_url: null, available: true,
    }));
    const events: { stage: string; processed: number; total: number }[] = [];
    const rb = await syncSubsavrCatalog(provider as any, {
      itemsOverride: bulkItems as any,
      onProgress: (e) => { events.push({ ...e }); },
    });
    const itemEvents = events.filter((e) => e.stage === "items");
    check("PR4a sync mô phỏng 320 SP: tạo mới đủ 320", rb.total === 320 && rb.created === 320, rb);
    check("PR4b mốc đầu = catalog 0/320, có mốc finalize", events[0]?.stage === "catalog" && events[0]?.total === 320 && events.some((e) => e.stage === "finalize"), events.slice(0, 2));
    check("PR4c mốc items theo đợt 25 (13 mốc) + tăng dần + chạm 320",
      itemEvents.length === 13 && itemEvents.every((e, i) => i === 0 || e.processed > itemEvents[i - 1].processed) && itemEvents[itemEvents.length - 1].processed === 320,
      itemEvents.map((e) => e.processed));
    // PR5: begin chống chạy chồng + run ghi done kèm tóm tắt.
    await prog.writeSyncProgress({ state: "running", stage: "items", processed: 2, total: 4, startedAt: new Date().toISOString(), finishedAt: null, error: null, result: null });
    const blocked = await beginActivitySubsavrSync(superAdmin);
    check("PR5a đang chạy tươi -> begin bị CHẶN", blocked.ok === false && !blocked.ok && /đang chạy/.test(blocked.error), blocked);
    await prog.writeSyncProgress({ state: "running", stage: "items", processed: 2, total: 4, startedAt: new Date(Date.now() - 20 * 60_000).toISOString(), finishedAt: null, error: null, result: null });
    const begun = await beginActivitySubsavrSync(superAdmin);
    check("PR5b phiên treo quá hạn -> begin được", begun.ok === true, begun);
    if (begun.ok) {
      await runActivitySubsavrSync(superAdmin, begun.data.providerId);
      const after = await prog.getSyncProgress();
      check("PR5c run xong -> done + tóm tắt 4 SP của mock", after?.state === "done" && after?.result?.total === 4 && after?.processed === 4, after);
      const again = await beginActivitySubsavrSync(superAdmin);
      check("PR5d done rồi -> begin lại được", again.ok === true, again);
    }

    /* ---- W: webhook ---- */
    await prisma.setting.deleteMany({ where: { key: "subsavr_webhook_secret" } });
    const whReq = (raw: string, secret?: string) => {
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = secret ? "sha256=" + createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex") : "sha256=bad";
      return new NextRequest("http://localhost/api/webhooks/subsavr", {
        method: "POST", body: raw,
        headers: { "Content-Type": "application/json", "x-subsavr-timestamp": ts, "x-subsavr-signature": sig },
      });
    };
    const evt = JSON.stringify({ id: "evt-test-b2-1", type: "webhook.test", data: {} });
    res = await webhookPOST(whReq(evt, "whsec-b2"));
    check("W1a chưa secret -> 503", res.status === 503, res.status);
    await setSetting("subsavr_webhook_secret", "whsec-b2");
    res = await webhookPOST(whReq(evt));
    check("W1b sai ký -> 401", res.status === 401, res.status);
    res = await webhookPOST(whReq(evt, "whsec-b2"));
    let body: any = await res.json();
    check("W1c ký đúng webhook.test -> 200 ack", res.status === 200 && body.ok === true && body.test === true, { status: res.status, body });
    res = await webhookPOST(whReq(evt, "whsec-b2"));
    body = await res.json();
    const receipts = await prisma.webhookReceipt.count({ where: { ref: "subsavr:evt-test-b2-1" } });
    check("W1d gửi trùng -> duplicate + receipt đúng 1", res.status === 200 && body.duplicate === true && receipts === 1, { body, receipts });
  } finally {
    proc.kill();
    if (orderIds.length) await prisma.premiumOrder.deleteMany({ where: { id: { in: orderIds } } }).catch(() => {});
    if (userId) {
      await prisma.notification.deleteMany({ where: { userId } }).catch(() => {});
      await prisma.transaction.deleteMany({ where: { userId } }).catch(() => {});
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
    if (providerId) {
      const prods = await prisma.premiumProduct.findMany({ where: { providerId }, select: { id: true } });
      await prisma.premiumVariant.deleteMany({ where: { productId: { in: prods.map((p) => p.id) } } }).catch(() => {});
      await prisma.premiumProduct.deleteMany({ where: { providerId } }).catch(() => {});
      await prisma.provider.delete({ where: { id: providerId } }).catch(() => {});
    }
    await prisma.webhookReceipt.deleteMany({ where: { ref: { startsWith: "subsavr:" } } }).catch(() => {});
    for (const [k, v] of savedSettings) {
      if (v !== null) await prisma.setting.upsert({ where: { key: k }, create: { key: k, value: v }, update: { value: v } }).catch(() => {});
      else await prisma.setting.deleteMany({ where: { key: k } }).catch(() => {});
    }
    await setSetting("discord_dash_admins", origAdmins || "");
    await setSetting("discord_dash_oauth_secret", origOauth || "");
    await prisma.$disconnect();
  }

  console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });

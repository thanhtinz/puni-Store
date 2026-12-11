import { prisma } from "@/lib/db";
import { getSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { usdtDepositRate } from "@/lib/rates";
import { genCode, vnd } from "@/lib/format";
import { checkPromo, promoScopeForProduct } from "@/lib/promo";
import { createPremiumOrder, ensurePremiumOrderFulfillment } from "@/lib/orders";
import { flashDealForProduct, applyFlashAmount } from "@/lib/flash";
import { applyBalance } from "@/lib/wallet";
import { notifyUser } from "@/lib/notify";
import { alertMother } from "@/lib/alerts";

/** ================================================================
 *  THANH TOÁN TRỰC TIẾP KHI MUA GIỎ HÀNG (lệnh Tín 2026-11-08)
 *  Bên cạnh trả bằng ví: khách trả qua cổng (QR ngân hàng SePay /
 *  USDT qua Boltcoin — chỉ cổng admin đã BẬT + tick "thanh toán trực
 *  tiếp"), trả tiền ở bước Thanh toán, đơn Premium CHỈ được tạo sau
 *  khi cổng xác nhận đã trả — chạy qua createPremiumOrder với cờ
 *  externalPaid (không trừ ví, giữ nguyên kho/flash/promo/API).
 *  Dòng nào không đặt được SAU khi đã trả: tiền của dòng đó được
 *  cộng vào VÍ của khách (bồi hoàn) + thông báo rõ.
 *  Bản ghi bền = PurchasePayment (model riêng, không mượn Deposit).
 *  Nhánh SePay khôi phục 2026-11-15 theo MÔ HÌNH CHỐT KHOÁ như lệnh
 *  nạp: tổng USD của giỏ quy VNĐ theo tỉ giá lúc tạo phiên và khoá
 *  vào providerData (vndAmount); webhook chỉ thực thi khi giao dịch
 *  đến mang đúng mã phiên MUAxxxxxx trong nội dung — xem webhook.
 *  ================================================================ */

export type DirectMethodId = "SEPAY" | "BOLTCOIN" | "PAYMEGATE";
export const DIRECT_METHODS: { id: DirectMethodId; name: string }[] = [
  { id: "SEPAY", name: "QR ngân hàng (SePay)" },
  { id: "BOLTCOIN", name: "Crypto (USDT)" },
];

export type PurchaseLine = { variantId: number; qty: number; custom: Record<string, string>; buyerInfo?: string | null; share: number; /** Đợt Flash Sale đã định giá dòng này (lib/flash) — đơn tạo từ phiên ghi flashSaleId này để giữ/bù lượt sale. */ flashSaleId?: number | null };
export type PurchaseSnapshot = { lines: PurchaseLine[]; promo: string | null; channel?: string };

export const parsePurchaseData = (pp: { providerData: string | null }): any => {
  try { return pp.providerData ? JSON.parse(pp.providerData) : {}; } catch { return {}; }
};
const savePurchaseData = async (id: number, patch: Record<string, any>) => {
  const pp = await prisma.purchasePayment.findUnique({ where: { id }, select: { providerData: true } });
  if (!pp) return;
  await prisma.purchasePayment.update({ where: { id }, data: { providerData: JSON.stringify({ ...parsePurchaseData(pp), ...patch }) } });
};

/** Cổng nào được phép thanh toán trực tiếp lúc này: có tick "Thanh toán trực
 *  tiếp" + đủ cấu hình. Hai tick mục đích ĐỘC LẬP — cổng chỉ mở trực tiếp
 *  (tắt nạp ví) vẫn hiện ở giỏ, và ngược lại. */
export async function availableDirectMethods(): Promise<{ id: DirectMethodId; name: string }[]> {
  const s = await getSettings();
  const out: { id: DirectMethodId; name: string }[] = [];
  // SePay trực tiếp cần đủ: tick trực tiếp + SePay đang bật + có secret
  // webhook + có ngân hàng nhận (cùng điều kiện với lệnh nạp chốt khoá
  // ở lib/sepay.ts). GĐ3: tiền lõi là VNĐ — SePay không cần tỉ giá nữa.
  if (s.direct_sepay_enabled === "1" && s.sepay_enabled !== "0" && s.sepay_secret) {
    const { resolveSepayBank } = await import("@/lib/sepay");
    if (await resolveSepayBank()) out.push(DIRECT_METHODS[0]);
  }
  if (s.direct_boltcoin_enabled === "1" && s.boltcoin_api_key && s.boltcoin_webhook_secret) out.push(DIRECT_METHODS[1]);
  return out;
}

/** Cổng thanh toán trực tiếp của BOT DISCORD (tách riêng 2026-11-20,
 *  mở thêm Crypto ở Phase C): hai cổng RIÊNG của kênh, không dùng
 *  chung cấu hình web — "QR ngân hàng" qua bộ discord_pay_* (bật +
 *  secret webhook + tỉ giá + ngân hàng nhận) và "Crypto" qua bộ
 *  discord_boltcoin_* (bật + đủ API key/webhook secret). Nhãn ở đây là
 *  NHÃN KHÁCH của kênh Discord; mã kỹ thuật giữ nguyên SEPAY/BOLTCOIN. */
export async function availableDiscordMethods(): Promise<{ id: DirectMethodId; name: string }[]> {
  const s = await getSettings();
  const out: { id: DirectMethodId; name: string }[] = [];
  const { resolveSepayGateway } = await import("@/lib/sepay");
  const gw = await resolveSepayGateway("discord", s);
  if (gw.enabled && gw.secret && gw.bank) out.push({ id: "SEPAY", name: "QR ngân hàng" });
  const { getDiscordBoltcoinConfig } = await import("@/lib/boltcoin");
  const dcCfg = await getDiscordBoltcoinConfig();
  if (dcCfg.enabled) out.push({ id: "BOLTCOIN", name: "Crypto" });
  return out;
}

/** Cổng SePay trực tiếp của BOT TELEGRAM (tách kênh 2026-11-20):
 *  Telegram dùng cổng SePay RIÊNG của nó (bộ telegram_pay_*) — không
 *  dùng chung cổng web. Trả [SEPAY] khi cổng Telegram đã cấu hình đủ
 *  (bật + secret webhook + tỉ giá + ngân hàng nhận), ngược lại rỗng.
 *  USDT (Boltcoin) và Stars là đường riêng, không qua hàm này. */
export async function availableTelegramMethods(): Promise<{ id: DirectMethodId; name: string }[]> {
  const s = await getSettings();
  const { resolveSepayGateway } = await import("@/lib/sepay");
  const gw = await resolveSepayGateway("telegram", s);
  if (gw.enabled && gw.secret && gw.bank) return [DIRECT_METHODS[0]];
  return [];
}

/** Tổng phải trả của giỏ — tính BẰNG ĐÚNG công thức createPremiumOrder cho
 *  từng dòng (giá gói → Flash Sale → reseller (chỉ kênh Discord) → mã
 *  giảm giá) để số khách trả khớp số tiền các đơn sẽ ghi. share = phần
 *  tiền của từng dòng trong tổng đó. Flash Sale KHÔI PHỤC (Tín lệnh
 *  2026-12-04, cùng lượt xoá Stock Sale): % của đợt đang chạy áp trên giá
 *  gói TRƯỚC mọi tầng giảm khác, đọc qua lib/flash (module gate + trần %
 *  + cửa sổ giờ chốt ở đó; ngoài khung giờ = 0% — fail-closed). Pass ĐÃ
 *  GỠ HOÀN TOÀN (Tín lệnh 2026-11-28). Rank chi tiêu Discord KHÔNG giảm
 *  giá (luật Tín 2026-11-20: rank chỉ là danh hiệu + role) nên không có
 *  tầng rank ở đây. */
export async function computeCartPayable(lines: { variantId: number; qty: number; custom: Record<string, string>; buyerInfo?: string | null }[], promoCode: string, userId?: number, channel: "WEB" | "DISCORD" | "TELEGRAM" = "WEB") {
  const shares: number[] = [];
  const resellerPercents: number[] = [];
  // Đợt flash đã định giá TỪNG dòng (song song với shares): tầng tạo
  // đơn dùng để trừ lượt sale đúng đợt (lib/flash — hết lượt thì
  // flashDealForProduct trả null và dòng tính giá thường).
  const flashSaleIds: (number | null)[] = [];
  // Discount RESELLER chỉ tồn tại ở kênh DISCORD (Phase G): nạp grant
  // một lần cho cả giỏ; kênh WEB/TELEGRAM không bao giờ chạm tới.
  const resellerGrant = channel === "DISCORD" && userId
    ? await (await import("./reseller-pricing")).getResellerGrantForUser(userId)
    : null;
  for (const line of lines.slice(0, 50)) {
    const variant = await prisma.premiumVariant.findUnique({ where: { id: line.variantId }, select: { price: true, providerGroup: true, product: { select: { id: true, providerId: true } } } });
    if (!variant) throw new Error("Gói không tồn tại hoặc đã ngưng bán");
    if ((variant.providerGroup || "").startsWith("telegram_")) throw new Error("Sản phẩm Telegram đặt riêng ở mục Telegram Premium");
    const qty = Math.max(1, Math.floor(line.qty) || 1);
    let total = variant.price * qty;
    // Thứ tự tầng giảm: FLASH SALE (khôi phục 2026-12-04; % áp trên giá
    // gói theo TỪNG ĐƠN VỊ — khớp cách mọi bề mặt hiển thị tính) ->
    // RESELLER (riêng kênh Discord; dòng đã ăn reseller thì BỎ mã giảm
    // giá — chống cộng dồn) -> mã giảm giá. Không còn tầng Pass
    // (đã gỡ 2026-11-28).
    const flashDeal = await flashDealForProduct(variant.product.id);
    flashSaleIds.push(flashDeal ? flashDeal.sale.id : null);
    if (flashDeal && flashDeal.percent > 0) total = applyFlashAmount(variant.price, flashDeal.percent) * qty;
    const { resellerPercentForProduct, resellerDiscountAmount } = await import("./reseller-pricing");
    const rPct = resellerGrant ? resellerPercentForProduct(resellerGrant, variant.product) : 0;
    resellerPercents.push(rPct);
    if (rPct > 0) {
      total -= resellerDiscountAmount(total, rPct);
    } else {
      // PHẠM VI mã theo HỌ của dòng (mở rộng 2026-12-04): sản phẩm
      // có nhà cung cấp (Trang trí) kiểm mã theo scope DECOR, còn
      // lại PREMIUM — mã scope ALL áp cho cả hai họ.
      const promo = promoCode?.trim() ? await checkPromo(promoCode.trim().toUpperCase(), promoScopeForProduct(variant.product), total, channel) : null;
      if (promo) total -= promo.discount;
    }
    shares.push(total);
  }
  return { total: shares.reduce((a, b) => a + b, 0), shares, resellerPercents, flashSaleIds };
}

/** Tạo bản ghi thanh toán + payable của cổng. Ném Error (message cho khách)
 *  khi cổng chưa sẵn sàng / số tiền không đạt tối thiểu của cổng. */
export async function createPurchasePayment(input: {
  userId: number;
  method: DirectMethodId;
  lines: { variantId: number; qty: number; custom: Record<string, string>; buyerInfo?: string | null }[];
  promoCode: string;
  /** Cổng SePay của phiên: "main" (web, mặc định), "discord" (cổng
   *  riêng của bot Discord) hoặc "telegram" (cổng riêng của bot
   *  Telegram) — tỉ giá + ngân hàng nhận + webhook riêng theo kênh;
   *  chỉ áp cho method SEPAY. */
  gateway?: "main" | "discord" | "telegram";
  /** Kênh bán của phiên — quyết định kho mã giảm được áp (luật tách
   *  kênh 2026-11-20). Mặc định suy từ gateway: discord -> DISCORD,
   *  telegram -> TELEGRAM, còn lại WEB. */
  channel?: "WEB" | "DISCORD" | "TELEGRAM";
  /** Giá KHOÁ CỨNG của phiên: đơn đã có tổng chốt riêng — BỎ QUA
   *  computeCartPayable, amount = đúng số này, share của dòng duy
   *  nhất = số này. Chỉ nhận đúng 1 dòng; số phải là VNĐ nguyên
   *  dương. (Cơ chế Stock Sale từng là caller duy nhất đã bị xoá
   *  2026-12-04; trường giữ lại cho đường chốt giá riêng sau này.) */
  fixedTotalVnd?: number;
  /** Mạng USDT khách chọn ở màn thanh toán (chỉ áp cho phiên
   *  Boltcoin): chỉ nhận mạng thuộc danh sách đang bật của cổng
   *  tương ứng; trống/sai -> mạng mặc định của cổng (phần tử đầu
   *  danh sách). Mỗi phiên là 1 order riêng ở cổng (externalOrderId
   *  = mã phiên) nên mạng của phiên là mạng được truyền ở đây —
   *  đổi mạng = phát hành phiên mới mang mạng mới. */
  boltcoinNetwork?: string | null;
}) {
  const gateway = input.gateway === "discord" ? "discord" : input.gateway === "telegram" ? "telegram" : "main";
  const channel = input.channel ?? (gateway === "discord" ? "DISCORD" : gateway === "telegram" ? "TELEGRAM" : "WEB");
  if (input.method === "PAYMEGATE") {
    // PayMeGate (thẻ quốc tế) là cổng WEB dùng chung cấu hình
    // paymegate_* — nối cho phiên decor từ 2026-12-03 (trước đó
    // decor chỉ có SePay/Boltcoin của kênh Discord, cả hai chưa
    // cấu hình trên production nên panel mua decor báo tạm đóng
    // dù PayMeGate đang chạy thật cho catalog/boost).
    const { getPaymegateConfig } = await import("@/lib/paymegate");
    const pmgCfg = await getPaymegateConfig().catch(() => null);
    if (!pmgCfg?.configured) throw new Error("Cổng thẻ quốc tế chưa được cấu hình — báo admin web.");
  } else if (gateway === "discord") {
    // Discord: mỗi cổng kiểm theo cấu hình RIÊNG của kênh (lớp kiểm
    // thứ hai sau availableDiscordMethods ở tầng gọi) — SEPAY qua bộ
    // discord_pay_*, BOLTCOIN (Crypto) qua bộ discord_boltcoin_*.
    const discordMethods = await availableDiscordMethods();
    if (!discordMethods.some((m) => m.id === input.method)) throw new Error("Cổng thanh toán này của Discord chưa được cấu hình — báo admin web.");
  } else if (gateway === "telegram") {
    // Telegram: SEPAY chỉ qua cổng RIÊNG của Telegram (lớp kiểm thứ
    // hai sau telegramAvailableMethods ở tầng gọi); USDT (Boltcoin) là
    // đường riêng của nền tảng, kiểm theo cấu hình chung như web.
    if (input.method === "SEPAY") {
      const telegramMethods = await availableTelegramMethods();
      if (!telegramMethods.length) throw new Error("Cổng thanh toán Telegram chưa được cấu hình — báo admin web.");
    } else {
      const available = await availableDirectMethods();
      if (!available.some((x) => x.id === input.method)) throw new Error("Phương thức thanh toán này chưa được bật");
    }
  } else {
    const available = await availableDirectMethods();
    if (!available.some((x) => x.id === input.method)) throw new Error("Phương thức thanh toán này chưa được bật");
  }
  let total: number;
  let shares: number[];
  let flashSaleIds: (number | null)[] = [];
  if (input.fixedTotalVnd != null) {
    if (!Number.isInteger(input.fixedTotalVnd) || input.fixedTotalVnd <= 0 || input.lines.length !== 1) {
      throw new Error("Phiên giá khoá không hợp lệ");
    }
    total = input.fixedTotalVnd;
    shares = [input.fixedTotalVnd];
    flashSaleIds = [null];
  } else {
    const payable = await computeCartPayable(input.lines, input.promoCode, input.userId, channel);
    total = payable.total;
    shares = payable.shares;
    flashSaleIds = payable.flashSaleIds;
  }
  if (total <= 0) throw new Error("Giỏ hàng trống hoặc tổng tiền không hợp lệ");
  const s = await getSettings();
  const snapshot: PurchaseSnapshot = {
    lines: input.lines.slice(0, 50).map((l, i) => ({ variantId: l.variantId, qty: Math.max(1, Math.floor(l.qty) || 1), custom: l.custom || {}, buyerInfo: l.buyerInfo || null, share: shares[i], flashSaleId: flashSaleIds[i] ?? null })),
    promo: input.promoCode?.trim() ? input.promoCode.trim().toUpperCase() : null,
    channel,
  };
  const expiryMinutes = Math.min(120, Math.max(5, parseInt(s.purchase_payment_expires_minutes || DEFAULT_SETTINGS.purchase_payment_expires_minutes) || parseInt(DEFAULT_SETTINGS.purchase_payment_expires_minutes)));
  const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000);
  const pp = await prisma.purchasePayment.create({
    data: { code: "TMP", userId: input.userId, method: input.method, amount: total, status: "PENDING", snapshot: JSON.stringify(snapshot), expiresAt },
  });
  const code = genCode("MUA", pp.id);
  await prisma.purchasePayment.update({ where: { id: pp.id }, data: { code } });

  try {
    if (input.method === "PAYMEGATE") {
      // Tạo order ở cổng PayMeGate bằng ĐÚNG tổng VNĐ của phiên
      // (không quy đổi — webhook đối soát amount/currency theo
      // snapshot khoá ở đây). externalId = mã PHIÊN (MUA…) để
      // webhook rẽ nhánh phiên, không đụng mã đơn PUNI của hai
      // DB. providerRef khoá orderUUID để tra phiên khi webhook
      // về. API cổng không idempotent: chỉ gọi 1 lần tại đây.
      const { getPaymegateConfig, pmgCreateOrder } = await import("@/lib/paymegate");
      const pmgCfg = await getPaymegateConfig().catch(() => null);
      if (!pmgCfg?.configured) throw new Error("Cổng thẻ quốc tế chưa được cấu hình — báo admin web.");
      const { siteOrigin } = await import("@/lib/site");
      const origin = await siteOrigin().catch(() => "https://punistore.com");
      const made = await pmgCreateOrder(pmgCfg, {
        amount: String(total),
        currency: "VND",
        externalId: code,
        customerEmail: `order.${code.toLowerCase()}@punistore.com`,
        description: `Thanh toán đơn ${code}`,
        backUrl: `${origin}/orders`,
        expiresAt: expiresAt.toISOString(),
        metadata: { sessionCode: code },
      });
      if (!made.checkoutUrl) throw new Error("Cổng thẻ quốc tế không trả về trang thanh toán — thử lại sau ít phút hoặc chọn đường khác nhé.");
      await prisma.purchasePayment.update({ where: { id: pp.id }, data: { providerRef: `Paymegate:${made.orderUUID}` } });
      await savePurchaseData(pp.id, {
        provider: "paymegate", pmgOrderUUID: made.orderUUID, checkoutUrl: made.checkoutUrl,
        currency: "VND", amount: String(total), gw: gateway,
      });
    } else if (input.method === "SEPAY") {
      const { resolveSepayGateway, sepayQrFor, sepayPrefixFor } = await import("@/lib/sepay");
      const { vietqrWithAmount } = await import("@/lib/vietqr");
      const { depositContent } = await import("@/lib/settings");
      // Ngân hàng nhận lấy theo CỔNG của phiên: cổng Discord dùng ngân
      // hàng RIÊNG của nó, cổng chung như cũ. Chốt khoá vào providerData
      // kèm dấu cổng "gw" — webhook của cổng nào chỉ chốt phiên của
      // cổng đó.
      const gw = await resolveSepayGateway(gateway, s);
      const bank = gw.bank;
      if (!bank) throw new Error(gateway === "discord" ? "Chưa cấu hình ngân hàng nhận tiền cho cổng Discord" : gateway === "telegram" ? "Chưa cấu hình ngân hàng nhận tiền cho cổng Telegram" : "Chưa có tài khoản ngân hàng nhận tiền");
      // GĐ3: tổng giỏ ĐÃ LÀ VNĐ — số VNĐ khách phải chuyển = đúng tổng
      // đó, không quy đổi. rateVndPerUsd = 1 giữ khoá dữ liệu cũ đọc
      // được (webhook coi phiên thiếu tỉ giá là không hợp lệ).
      const vndAmount = total;
      // Nội dung chuyển khoản "<TIỀN TỐ> <mã phiên>": tiền tố theo
      // CỔNG (Discord có discord_pay_prefix riêng, trống = tiền tố
      // chung) — webhook khớp bằng mã phiên MUA… trong nội dung.
      const content = depositContent(code, sepayPrefixFor(s, gateway));
      await savePurchaseData(pp.id, {
        bankName: bank.name, accountNumber: bank.account, holder: bank.holder,
        content, qr: vietqrWithAmount(sepayQrFor(bank, content) || "", vndAmount),
        sepayIntent: true, rateVndPerUsd: 1, vndAmount, currency: "VND", gw: gateway,
      });
    } else if (gateway === "discord") {
      // Crypto của kênh Discord (Phase C): config RIÊNG discord_boltcoin_*,
      // webhook RIÊNG /api/webhooks/boltcoin/discord, providerRef mang
      // tiền tố BoltcoinDiscord: để webhook web không bao giờ nhận nhầm
      // phiên của kênh này và ngược lại. GĐ3: cổng Boltcoin tính bằng
      // USDT — quy đổi VNĐ -> USDT bằng tỉ giá USDT của Quản lý tiền
      // tệ CHỈ TẠI CỔNG này, tỉ giá thật được khoá vào rateVndPerUsd
      // để settleBoltcoinPurchase quy đổi ngược USDT -> VNĐ đúng số.
      const { getDiscordBoltcoinConfig, BoltcoinCreateOrder } = await import("@/lib/boltcoin");
      const cfg = await getDiscordBoltcoinConfig();
      if (!cfg.enabled) throw new Error("Cổng Crypto của Discord chưa được cấu hình — báo admin web.");
      const usdtRate = usdtDepositRate(s).rate;
      if (!(usdtRate > 0)) throw new Error("Chưa cấu hình tỉ giá USDT — báo admin web.");
      const usd = total / usdtRate; // tổng VNĐ -> USDT tại cổng
      if (usd < 1) throw new Error("Tổng đơn chưa đạt tối thiểu 1 USDT của cổng Crypto");
      const { siteOrigin } = await import("@/lib/site");
      const origin = await siteOrigin().catch(() => (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, ""));
      // Mạng khách chọn (hợp lệ = có trong danh sách mạng đang
      // bật của kênh Discord); trống/sai -> mạng mặc định.
      const network = input.boltcoinNetwork && cfg.networks.includes(input.boltcoinNetwork.toUpperCase())
        ? input.boltcoinNetwork.toUpperCase()
        : cfg.defaultNetwork;
      const order = await BoltcoinCreateOrder(cfg, {
        externalOrderId: code, amountUsd: usd, network,
        notifyUrl: `${origin}/api/webhooks/boltcoin/discord`,
        returnUrl: `${origin}/miniapp`,
      });
      const BoltcoinExpiry = order.expiresAt ? new Date(order.expiresAt) : null;
      await prisma.purchasePayment.update({ where: { id: pp.id }, data: { providerRef: `BoltcoinDiscord:${code}`, expiresAt: BoltcoinExpiry && BoltcoinExpiry < expiresAt ? BoltcoinExpiry : expiresAt } });
      await savePurchaseData(pp.id, {
        rateVndPerUsd: usdtRate, network, currency: "USDT", gw: "discord", boltcoinOrderId: order.orderId || null,
        checkoutUrl: order.checkoutUrl || order.paymentUrl || null,
        paymentAddress: order.paymentAddress || null,
        cryptoAmount: order.cryptoAmount != null ? String(order.cryptoAmount) : null,
        boltcoinStatus: order.status || "PENDING",
      });
    } else {
      const { getBoltcoinConfig, BoltcoinCreateOrder } = await import("@/lib/boltcoin");
      const cfg = await getBoltcoinConfig();
      if (!cfg.configured) throw new Error("Cổng USDT chưa cấu hình đủ API key / webhook secret");
      const usdtRate = usdtDepositRate(s).rate;
      if (!(usdtRate > 0)) throw new Error("Chưa cấu hình tỉ giá USDT cho cổng Crypto");
      const usd = total / usdtRate; // tổng VNĐ -> USDT tại cổng (GĐ3)
      const minUsd = parseFloat(s.usdt_min || "") || 5;
      if (usd < minUsd) throw new Error(`Tổng đơn chưa đạt tối thiểu ${minUsd} USDT của cổng Crypto`);
      const network = input.boltcoinNetwork && cfg.networks.includes(input.boltcoinNetwork.toUpperCase())
        ? input.boltcoinNetwork.toUpperCase()
        : cfg.defaultNetwork;
      const order = await BoltcoinCreateOrder(cfg, { externalOrderId: code, amountUsd: usd, network, returnPath: "/gio-hang" });
      // Hạn phiên = hạn cấu hình của web, hoặc hạn cổng trả về nếu sớm hơn.
      const BoltcoinExpiry = order.expiresAt ? new Date(order.expiresAt) : null;
      await prisma.purchasePayment.update({ where: { id: pp.id }, data: { providerRef: `Boltcoin:${code}`, expiresAt: BoltcoinExpiry && BoltcoinExpiry < expiresAt ? BoltcoinExpiry : expiresAt } });
      await savePurchaseData(pp.id, {
        rateVndPerUsd: usdtRate, network, currency: "USDT", boltcoinOrderId: order.orderId || null,
        checkoutUrl: order.checkoutUrl || order.paymentUrl || null,
        paymentAddress: order.paymentAddress || null,
        cryptoAmount: order.cryptoAmount != null ? String(order.cryptoAmount) : null,
        boltcoinStatus: order.status || "PENDING",
      });
    }
  } catch (e) {
    await prisma.purchasePayment.update({ where: { id: pp.id }, data: { status: "FAILED" } });
    throw e;
  }
  return prisma.purchasePayment.findUnique({ where: { id: pp.id } });
}

/** Thời gian coi một phiên PROCESSING là "chết giữa chừng" (luồng thực thi
 *  trước đã dừng) và cho phép luồng khác tiếp quản — P1-01 audit 2026-11-13.
 *  Nâng 3 -> 10 phút ở P1-03 (audit đợt 2): một dòng gọi nhà cung cấp có
 *  thể chạy nhiều lệnh tuần tự (timeout tới 30s/lệnh) nên lease 3 phút có
 *  thể hết khi luồng đầu vẫn đang chạy khoẻ; ý định từng dòng được ghi
 *  TRƯỚC khi tạo đơn (nhịp tim giữ lease) và đối soát khi tiếp quản. */
const PURCHASE_STALE_MS = 10 * 60 * 1000;

/** Thực thi giỏ sau khi cổng xác nhận đã trả. paidVnd = số VNĐ cổng xác nhận
 *  thực nhận (null = tin theo số của cổng quốc tế đã khớp ở tầng gọi).
 *  finalIfUnderpaid: "wait" (giữ phiên chờ khách trả thêm) hoặc
 *  "wallet" (Boltcoin — phiên đã chốt, thiếu thì hoàn phần đã nhận vào ví).
 *
 *  PHỤC HỒI (P1-01 audit 2026-11-13): claim chuyển phiên sang PROCESSING
 *  (chưa phải EXECUTED), tiến độ TỪNG DÒNG được lưu ngay sau khi dòng đó xử
 *  lý xong. Tiến trình chết giữa chừng thì phiên kẹt ở PROCESSING quá hạn —
 *  lần gọi sau (webhook/poll/cron recoverStuckPurchases) tiếp quản và chỉ
 *  chạy các dòng CHƯA có kết quả, không tạo trùng đơn, không bồi hoàn hai
 *  lần. Mọi dòng xong mới chốt EXECUTED. */
/** Ghi nhận một khoản cổng báo cho phiên (full-audit a75d260 P2-03):
 *  có txRef thì insert dòng PurchasePaymentReceipt trong cùng
 *  transaction với phép increment — txRef đã ghi thì KHÔNG cộng lại
 *  (webhook retry sau lỗi tạm, receipt PUR bị nhả, gọi lại settle vẫn
 *  an toàn). Trả tổng đã nhận MỚI nhất. */
async function recordPurchaseReceipt(ppId: number, userId: number, paidVnd: number, txRef?: string | null, legacyJsonReceived = 0): Promise<number> {
  const cur0 = await prisma.purchasePayment.findUnique({ where: { id: ppId }, select: { receivedVnd: true } });
  if ((cur0?.receivedVnd || 0) === 0 && legacyJsonReceived > 0) {
    await prisma.purchasePayment.updateMany({ where: { id: ppId, receivedVnd: 0 }, data: { receivedVnd: legacyJsonReceived } });
  }
  // Postgres: một statement lỗi (trùng unique) làm ABORT cả transaction
  // nên không bắt lỗi insert ngay trong tx — kiểm tra tồn tại trước,
  // và nếu vẫn thua race ở bước create thì bắt ở NGOÀI transaction rồi
  // đọc lại tổng hiện tại (khoản đã được lượt thắng ghi nhận).
  try {
    return await prisma.$transaction(async (tx) => {
      if (txRef) {
        const existing = await tx.purchasePaymentReceipt.findUnique({
          where: { purchasePaymentId_txRef: { purchasePaymentId: ppId, txRef } },
        });
        if (existing) {
          const cur = await tx.purchasePayment.findUnique({ where: { id: ppId }, select: { receivedVnd: true } });
          return cur?.receivedVnd || 0;
        }
        await tx.purchasePaymentReceipt.create({ data: { purchasePaymentId: ppId, txRef, amount: paidVnd } });
      }
      const upd = await tx.purchasePayment.update({ where: { id: ppId }, data: { receivedVnd: { increment: paidVnd } } });
      return upd.receivedVnd;
    });
  } catch {
    const cur = await prisma.purchasePayment.findUnique({ where: { id: ppId }, select: { receivedVnd: true } });
    return cur?.receivedVnd || 0;
  }
}

/** Quét hoàn tiền thừa của phiên (full-audit a75d260 P2-03): phần
 *  receivedVnd vượt amount mà chưa hoàn (theo cột excessCreditedVnd)
 *  được cộng vào ví đúng một lần bằng CAS trên chính marker — lượt
 *  settle thắng/thua claim hay lượt đến giữa lúc thực thi đều có thể
 *  gọi; ai gọi trước thì hoàn, các lượt sau thấy due = 0. */
async function creditPurchaseExcess(ppId: number): Promise<number> {
  let credited = 0;
  await prisma.$transaction(async (tx) => {
    const fresh = await tx.purchasePayment.findUnique({
      where: { id: ppId },
      select: { amount: true, receivedVnd: true, excessCreditedVnd: true, userId: true, code: true },
    });
    if (!fresh) return;
    const due = (fresh.receivedVnd || 0) - fresh.amount - (fresh.excessCreditedVnd || 0);
    if (due <= 0) return;
    const cas = await tx.purchasePayment.updateMany({
      where: { id: ppId, excessCreditedVnd: fresh.excessCreditedVnd },
      data: { excessCreditedVnd: fresh.excessCreditedVnd + due },
    });
    if (cas.count === 0) return;
    await applyBalance(tx, fresh.userId, due, "REFUND", fresh.code, `Thanh toán trực tiếp ${fresh.code} thừa tiền — hoàn phần thừa vào ví`);
    credited = due;
  });
  return credited;
}

export async function settlePurchasePayment(ppId: number, opts: { paidVnd?: number | null; paidTxRef?: string | null; finalIfUnderpaid?: "wait" | "wallet" } = {}): Promise<{ ok: boolean; reason: string }> {
  const pp = await prisma.purchasePayment.findUnique({ where: { id: ppId } });
  if (!pp) return { ok: false, reason: "not_found" };
  if (pp.status === "EXECUTED") return { ok: true, reason: "already" };
  const resuming = pp.status === "PROCESSING";
  if (pp.status !== "PENDING" && pp.status !== "EXPIRED" && !resuming) return { ok: false, reason: `status_${pp.status.toLowerCase()}` };

  const data = parsePurchaseData(pp);
  // FULL-AUDIT 6750109 P2-02: số đã nhận cộng NGUYÊN TỬ ở cột
  // receivedVnd bằng UPDATE ... SET = receivedVnd + paidVnd của DB —
  // hai webhook một phần tới đồng thời cho cùng một phiên không
  // còn cùng đọc giá trị cũ trong JSON rồi ghi đè lên nhau (trước đây
  // hai chuyển khoản 50% + 50% có thể chỉ ghi nhận 50%). Giá trị trả về
  // của UPDATE là tổng MỚI sau cộng, nên lượt thắng claim thực thi thấy
  // đúng tổng của cả hai giao dịch. Phiên cũ (tạo trước khi có cột) lấy
  // số trong JSON làm nền một lần. Tiếp quản phiên PROCESSING: KHÔNG
  // cộng lại paidVnd của cổng (tránh tính trùng số cổng báo lại).
  // FULL-AUDIT a75d260 P2-03: ghi nhận khoản TRƯỚC mọi quyết định
  // claim/thực thi, theo txRef (mỗi giao dịch cộng đúng một lần). Lượt
  // đến khi phiên đang PROCESSING khoẻ cũng ghi nhận được tiền rồi
  // mới trả "processing" — trước đây khoản đó biến mất khỏi sổ. Tiếp
  // quản PROCESSING mà không có txRef thì không cộng lại (an toàn
  // với các caller cũ).
  let received: number;
  if (opts.paidVnd != null && opts.paidVnd > 0 && (!resuming || opts.paidTxRef)) {
    received = await recordPurchaseReceipt(pp.id, pp.userId, opts.paidVnd, opts.paidTxRef, Number(data.receivedVnd || 0));
  } else {
    received = Math.max(pp.receivedVnd || 0, Number(data.receivedVnd || 0));
  }
  if (resuming && Date.now() - pp.updatedAt.getTime() < PURCHASE_STALE_MS) {
    if (opts.paidTxRef) await creditPurchaseExcess(pp.id);
    return { ok: false, reason: "processing" };
  }
  if (!resuming && received > 0 && received < pp.amount) {
    if (opts.finalIfUnderpaid === "wallet") {
      await prisma.$transaction(async (tx) => {
        const claim = await tx.purchasePayment.updateMany({ where: { id: pp.id, status: { in: ["PENDING", "EXPIRED"] } }, data: { status: "FAILED", paidAt: new Date() } });
        if (claim.count !== 1) return;
        await applyBalance(tx, pp.userId, received, "REFUND", pp.code, `Thanh toán trực tiếp ${pp.code} thiếu tiền — hoàn vào ví`);
      });
      await savePurchaseData(pp.id, { receivedVnd: received, underpaid: true });
      await notifyUser(pp.userId, "Thanh toán chưa đủ", `Phiên ${pp.code} nhận ${vnd(received)}, thiếu so với tổng đơn — số tiền đã nhận được cộng vào ví của bạn.`, "/gio-hang");
      return { ok: false, reason: "underpaid_credited" };
    }
    await savePurchaseData(pp.id, { receivedVnd: received });
    return { ok: false, reason: "underpaid" };
  }

  // Claim nguyên tử: chỉ một luồng (webhook / poll / return / cron) được
  // thực thi; luồng tiếp quản phải thắng được điều kiện updatedAt quá hạn.
  const claimed = await prisma.$transaction(async (tx) => {
    const claim = resuming
      ? await tx.purchasePayment.updateMany({ where: { id: pp.id, status: "PROCESSING", updatedAt: { lt: new Date(Date.now() - PURCHASE_STALE_MS) } }, data: { updatedAt: new Date() } })
      : await tx.purchasePayment.updateMany({ where: { id: pp.id, status: { in: ["PENDING", "EXPIRED"] } }, data: { status: "PROCESSING", paidAt: new Date() } });
    if (claim.count !== 1) return false;
    return true;
  });
  if (!claimed) {
    // Lượt thua claim vẫn phải quét hoàn thừa cho khoản mình vừa ghi
    // nhận (P2-03): tiền thừa không thuộc về lượt thắng nữa.
    await creditPurchaseExcess(pp.id);
    return { ok: true, reason: "raced" };
  }
  // Hoàn thừa theo TỔNG MỚI NHẤT (không dùng received chụp lúc vào
  // hàm — khoản của webhook song song có thể ghi sau đó).
  await creditPurchaseExcess(pp.id);
  // Lưu ngay số đã nhận để luồng tiếp quản (nếu có) đọc lại đúng.
  await savePurchaseData(pp.id, { receivedVnd: received });

  const user = await prisma.user.findUnique({ where: { id: pp.userId } });
  const snapshot = JSON.parse(pp.snapshot) as PurchaseSnapshot;
  type LineResult = { variantId: number; ok: boolean; code?: string; error?: string; credited?: number; pending?: boolean; startedAt?: number };
  const results: (LineResult | null)[] = Array.isArray(data.execution) ? data.execution : [];
  const okCodes: string[] = results.filter((r): r is LineResult => !!r && r.ok && !!r.code).map((r) => r.code as string);
  let creditedTotal = Number(data.creditedTotal || 0);
  const persistProgress = async () => {
    await prisma.purchasePayment.update({ where: { id: pp.id }, data: { orderCodes: JSON.stringify(okCodes) } });
    await savePurchaseData(pp.id, { receivedVnd: received, execution: results, creditedTotal });
  };
  // TÁI-AUDIT 0e15517 P2-B: hoàn tiền vào ví phải FAIL-CLOSED + idempotent.
  // Khoá sổ duy nhất cho mỗi (phiên, dòng, loại hoàn) ghi ở Transaction.ref:
  // tra sổ trước khi cộng — đã có giao dịch mang khoá này nghĩa là lượt
  // trước ĐÃ cộng thành công (nhưng có thể chết trước khi lưu tiến độ),
  // tuyệt đối không cộng lần hai. Transaction hoàn lỗi thì trả false để
  // nơi gọi GIỮ dòng ở trạng thái pending và KHÔNG chốt phiên EXECUTED —
  // bản cũ nuốt lỗi bằng .catch(() => {}) rồi vẫn ghi credited + EXECUTED
  // khiến khoản hoàn biến mất khỏi mọi đường tự động.
  const refundOnce = async (idx: number, kind: "DIFF" | "FULL", amount: number, note: string): Promise<boolean> => {
    if (amount <= 0) return true;
    const ref = `PUR${pp.id}L${idx}${kind === "DIFF" ? "D" : "F"}`;
    const claimWhere = { purchasePaymentId: pp.id, lineNo: idx, kind };
    try {
      // Đã claim ở bảng claim (lượt trước thắng) HOẶC đã có giao dịch
      // REFUND mang khoá ref (đơn tạo trước khi có bảng claim) -> coi
      // như đã hoàn, không cộng lần hai.
      const claimedBefore = await prisma.purchaseRefundClaim.findFirst({ where: claimWhere, select: { id: true } });
      if (claimedBefore) return true;
      const done = await prisma.transaction.findFirst({ where: { userId: pp.userId, type: "REFUND", ref }, select: { id: true } });
      if (done) {
        // Ghi bổ sung claim cho khoản hoàn kiểu cũ để các lượt sau
        // kiểm tra một chỗ (lỗi ghi bổ sung thì bỏ qua — giao dịch
        // REFUND ở trên vẫn là bằng chứng đã hoàn).
        await prisma.purchaseRefundClaim.create({ data: { ...claimWhere, amount } }).catch(() => {});
        return true;
      }
      // FULL-AUDIT 3d1309c P2-06: insert claim + cộng ví trong CÙNG
      // một transaction. Bản trước tra sổ rồi mới cộng ở transaction
      // khác — hai lượt settle song song (một lượt chạy quá lease trong
      // lúc cron/webhook tiếp quản) cùng tra "chưa có" rồi cùng cộng.
      // Nay khoá unique ở DB quyết định: một lượt commit được cả claim
      // lẫn tiền; lượt còn lại văng unique-violation -> đã hoàn.
      // Cộng ví LỖI thật (vd tràn int4) thì cả claim lẫn tiền cùng
      // rollback -> trả false giữ dòng pending như P2-B.
      await prisma.$transaction(async (tx) => {
        await tx.purchaseRefundClaim.create({ data: { ...claimWhere, amount } });
        await applyBalance(tx, pp.userId, amount, "REFUND", ref, note);
      });
      return true;
    } catch {
      // Unique-violation vì lượt song song vừa thắng claim+commit:
      // kiểm tra lại claim — có claim nghĩa là tiền đã vào ví ở lượt đó.
      const claimedNow = await prisma.purchaseRefundClaim.findFirst({ where: claimWhere, select: { id: true } }).catch(() => null);
      return !!claimedNow;
    }
  };
  for (let idx = 0; idx < snapshot.lines.length; idx++) {
    const line = snapshot.lines[idx];
    let prev = results[idx];
    if (prev && !prev.pending) continue; // dòng đã có kết quả ở lượt chạy trước
    if (!prev) {
      // Phase C (phát hiện khi dựng luồng chọn cổng Discord): đơn
      // Discord được tạo TRƯỚC và đã giữ khoá (purchasePaymentId,
      // purchaseLineNo) của phiên — lần settle ĐẦU TIÊN không có
      // prev.pending nên trước đây đi thẳng vào createPremiumOrder,
      // va unique của chính khoá đó rồi rơi vào nhánh bồi hoàn ví
      // oan (đơn vẫn được bot kích hoạt giao hàng sau đó). Nay: có
      // đơn theo khoá thì dựng prev.pending giả để đi ĐÚNG đường
      // NHẬN LẠI sẵn có bên dưới, như thiết kế gốc của discord-shop
      // ("settle NHẬN LẠI đúng đơn này theo khoá, không tạo trùng").
      // Phiên web thường không có đơn theo khoá ở lần đầu -> prev
      // giữ nguyên, hành vi không đổi.
      const keyedPre = await prisma.premiumOrder.findFirst({
        where: { purchasePaymentId: pp.id, purchaseLineNo: idx },
        select: { id: true },
      });
      if (keyedPre) prev = { variantId: line.variantId, ok: false, pending: true, startedAt: Date.now() };
    }
    if (prev?.pending) {
      // P1-03 (audit đợt 2): lượt chạy trước đã ghi Ý ĐỊNH nhưng chết trước
      // khi lưu kết quả — đơn CÓ THỂ đã được tạo rồi. Đối soát trước khi
      // chạy lại: createPremiumOrder tạo dòng đơn trong MỘT transaction
      // (cùng trừ kho/hoa hồng) và chỉ gọi nhà cung cấp SAU khi transaction
      // chốt, nên "có dòng đơn khớp khách + gói + số lượng sinh ra trong
      // cửa sổ quanh lúc bắt đầu dòng" = đơn đã chốt -> NHẬN LẠI đơn đó
      // thay vì tạo trùng; không có dòng nào = chưa từng gọi nhà cung cấp
      // -> chạy lại an toàn.
      // TÁI-AUDIT P2-01 (2026-11-14): nhận lại theo KHOÁ LIÊN KẾT trước —
      // đơn do chính phiên này tạo mang purchasePaymentId + purchaseLineNo
      // (duy nhất), không thể nhầm sang đơn của phiên khác dù trùng khách/
      // gói/số lượng/thời gian. Đường cửa sổ thời gian theo thuộc tính
      // chung chỉ còn làm DỰ PHÒNG cho đơn tạo TRƯỚC đợt vá này (chưa có
      // khoá — purchasePaymentId IS NULL; đơn của phiên khác LUÔN có khoá
      // nên không lọt vào dự phòng) và đơn nhận qua dự phòng được GHI NGAY
      // khoá của phiên này để từ đó về sau đi đường khoá.
      const keyed = await prisma.premiumOrder.findFirst({
        where: { purchasePaymentId: pp.id, purchaseLineNo: idx },
      });
      const startedAt = Number(prev.startedAt || 0);
      const candidates = keyed ? [keyed] : startedAt ? await prisma.premiumOrder.findMany({
        where: {
          userId: pp.userId, variantId: line.variantId, quantity: line.qty,
          purchasePaymentId: null,
          createdAt: { gte: new Date(startedAt - 5000), lte: new Date(startedAt + PURCHASE_STALE_MS + 60000) },
          ...(okCodes.length ? { code: { notIn: okCodes } } : {}),
        },
        orderBy: { createdAt: "asc" }, take: 1,
      }) : [];
      if (candidates.length) {
        let adopted: any = candidates[0];
        if (!keyed) {
          await prisma.premiumOrder.update({ where: { id: adopted.id }, data: { purchasePaymentId: pp.id, purchaseLineNo: idx } }).catch(() => {});
        }
        // TÁI-AUDIT 0e15517 P2-A: có dòng đơn mới chứng minh đơn ĐÃ TẠO,
        // chưa chứng minh ĐÃ GỬI nhà cung cấp — tiến trình trước có thể
        // chết đúng giữa commit đơn và lời gọi NCC. Đơn API còn PENDING
        // thì đối soát/tiếp tục bước giao hàng còn thiếu TRƯỚC khi ghi
        // nhận dòng này là xong; lỗi ở bước này cũng không được nuốt im
        // lặng — cảnh báo admin đối soát tay.
        if (adopted.status === "PENDING") {
          try {
            adopted = (await ensurePremiumOrderFulfillment(adopted.id)) || adopted;
          } catch (e: any) {
            await alertMother("purchase_fulfill_resume_failed", "Không tiếp tục được giao hàng cho đơn nhận lại", `Phiên ${pp.code}, đơn ${adopted.code}: ${String(e?.message || e).slice(0, 200)}`).catch(() => {});
          }
        }
        // FULL-AUDIT 3d1309c P2-04: ensure trả đơn VẪN PENDING mà chưa
        // có mã NCC = bước giao hàng đang thuộc về một lượt thực thi
        // khác (claim còn tươi) hoặc lượt đó đã chết ngay sau khi ghi
        // marker. Ghi dòng là xong ở đây sẽ chốt phiên EXECUTED và cắt
        // mất đường recovery — phiên không còn PROCESSING để cron nhặt.
        // Giữ dòng pending: phiên ở lại PROCESSING, recovery vào lại
        // khi lease hết hạn và ensure tự gỡ claim cũ để chạy tiếp.
        // Ngoại lệ duy nhất: đơn STANDARD đã gắn cờ "chưa rõ trạng
        // thái" (không có idempotency phía ThaTim) — không đường tự
        // động nào đi tiếp được; đóng phiên, admin đối soát trên đơn.
        const ambiguous = (adopted.adminNote || "").includes("Giao hàng API chưa rõ trạng thái");
        // Chỉ áp cho đơn API: đơn kho/thủ công PENDING sau khi tạo là
        // trạng thái ĐÚNG (admin giao tay) — giữ pending ở đây sẽ kẹt
        // cả phiên oan (hồi quy đã gặp ở test adoption/refund-failclosed).
        const adoptedVariant = await prisma.premiumVariant.findUnique({
          where: { id: adopted.variantId },
          select: { product: { select: { fulfillment: true } } },
        });
        const isApiOrder = (adoptedVariant as any)?.product?.fulfillment === "API";
        if (isApiOrder && adopted.status === "PENDING" && !adopted.providerOrderId && !ambiguous) {
          results[idx] = { variantId: line.variantId, ok: false, pending: true, startedAt: Date.now() };
          await persistProgress();
          continue;
        }
        okCodes.push(adopted.code);
        const diff = line.share - Number(adopted.total || 0);
        if (diff > 0) {
          const refunded = await refundOnce(idx, "DIFF", diff, `Hoàn chênh lệch giá đơn ${adopted.code} (thanh toán trực tiếp ${pp.code})`);
          if (!refunded) {
            // Hoàn ví lỗi (P2-B): giữ dòng pending — lượt recovery sau
            // nhận lại đúng đơn này theo khoá và thử lại phần hoàn.
            results[idx] = { variantId: line.variantId, ok: false, pending: true, startedAt: Date.now() };
            await persistProgress();
            continue;
          }
          creditedTotal += diff;
        } else if (diff < 0) {
          await alertMother("purchase_price_up", "Đơn thanh toán trực tiếp lệch giá tăng", `Phiên ${pp.code}, đơn ${adopted.code}: tổng thực thi ${vnd(Number(adopted.total || 0))} > phần đã thu ${vnd(line.share)}. Cần đối soát thủ công.`).catch(() => {});
        }
        results[idx] = { variantId: line.variantId, ok: true, code: adopted.code };
        await persistProgress();
        continue;
      }
    }
    // Ghi Ý ĐỊNH trước khi gây tác dụng phụ (P1-03): tiến trình chết sau
    // bước này thì lượt tiếp quản đối soát theo nhánh pending ở trên thay
    // vì tạo đơn trùng. Ghi này cũng là nhịp tim giữ lease (updatedAt).
    results[idx] = { variantId: line.variantId, ok: false, pending: true, startedAt: Date.now() };
    await persistProgress();
    try {
      if (!user) throw new Error("Tài khoản không tồn tại");
      // P1-02 (audit đợt 2): giá có thể đã ĐỔI sau lúc khách trả tiền (giá
      // gói tăng). Tính lại tổng của dòng bằng ĐÚNG
      // công thức lúc chốt phiên — nếu cao hơn phần tiền dòng này đã thu
      // thì KHÔNG tạo đơn giao thiếu tiền; ném lỗi để nhánh catch bồi hoàn
      // toàn bộ phần tiền của dòng vào ví khách. Trước bản vá, chênh lệch
      // âm bị bỏ qua im lặng: shop giao theo giá mới nhưng chỉ thu giá cũ.
      const expected = (await computeCartPayable(
        [{ variantId: line.variantId, qty: line.qty, custom: line.custom, buyerInfo: line.buyerInfo }],
        snapshot.promo || "",
        pp.userId,
        (snapshot.channel as "WEB" | "DISCORD" | "TELEGRAM") || "WEB",
      )).shares[0];
      if (expected > line.share) {
        throw new Error(`Giá gói đã tăng sau khi thanh toán (${vnd(line.share)} → ${vnd(expected)})`);
      }
      const order: any = await createPremiumOrder({
        user, variantId: line.variantId, quantity: line.qty,
        buyerInfo: line.buyerInfo || undefined,
        // Giỏ web CÓ thu trường tuỳ chỉnh (dòng giỏ mang custom
        // do khách điền ở trang chi tiết/giỏ) -> truyền xuống để
        // engine validate trường bắt buộc + lưu vào đơn.
        customData: line.custom || {},
        promoCode: snapshot.promo || undefined,
        promoChannel: (snapshot.channel as "WEB" | "DISCORD" | "TELEGRAM") || "WEB",
        externalPaid: { method: pp.method, ref: pp.code },
        purchaseRef: { paymentId: pp.id, lineNo: idx },
        // TÁI-AUDIT P2-02: trần = phần đã thu của dòng — createPremiumOrder
        // tự chốt bên trong (kiểm tổng cuối + đọc lại giá trong transaction
        // tạo đơn), nên giá đổi ở BẤT KỲ điểm nào trước khi đơn chốt đều
        // bị chặn và dòng rơi vào nhánh bồi hoàn ví ở catch dưới.
        maxTotal: line.share,
      });
      okCodes.push(order.code);
      // Giá chốt lúc thực thi THẤP hơn phần đã trả của dòng -> hoàn chênh lệch vào ví
      const diff = line.share - Number(order.total || 0);
      if (diff < 0) {
        // TÁI-AUDIT P2-02: trần maxTotal trong createPremiumOrder khiến
        // tổng thực thi KHÔNG THỂ vượt phần đã thu ở đường này — nhánh này
        // chỉ còn là lưới an toàn cuối, vẫn báo admin đối soát, không im lặng.
        await alertMother("purchase_price_up", "Đơn thanh toán trực tiếp lệch giá tăng", `Phiên ${pp.code}, đơn ${order.code}: tổng thực thi ${vnd(Number(order.total || 0))} > phần đã thu ${vnd(line.share)}. Cần đối soát thủ công.`).catch(() => {});
      }
      if (diff > 0) {
        const refunded = await refundOnce(idx, "DIFF", diff, `Hoàn chênh lệch giá đơn ${order.code} (thanh toán trực tiếp ${pp.code})`);
        if (!refunded) {
          // Hoàn ví lỗi (P2-B): đơn đã tạo là thật — giữ dòng pending,
          // lượt sau nhận lại theo khoá và chỉ thử lại phần hoàn.
          results[idx] = { variantId: line.variantId, ok: false, pending: true, startedAt: Date.now() };
          await persistProgress();
          continue;
        }
        creditedTotal += diff;
      }
      results[idx] = { variantId: line.variantId, ok: true, code: order.code };
    } catch (e: any) {
      // Đã trả tiền mà không đặt được dòng này -> bồi hoàn phần tiền của dòng vào ví
      const msg = String(e?.message || "Đặt đơn thất bại").slice(0, 200);
      const refunded = await refundOnce(idx, "FULL", line.share, `Bồi hoàn dòng không đặt được — thanh toán trực tiếp ${pp.code}`);
      if (!refunded) {
        // Chưa hoàn được thì KHÔNG ghi nhận đã bồi hoàn (P2-B): giữ dòng
        // pending để recovery thử lại — hoặc tạo đơn lại, hoặc hoàn ví.
        results[idx] = { variantId: line.variantId, ok: false, pending: true, startedAt: Date.now() };
        await persistProgress();
        continue;
      }
      creditedTotal += line.share;
      results[idx] = { variantId: line.variantId, ok: false, error: msg, credited: line.share };
    }
    await persistProgress();
  }
  // Mọi dòng đã có kết quả MỚI chốt EXECUTED (P2-B): còn dòng pending
  // (hoàn ví lỗi đang chờ thử lại) thì phiên giữ PROCESSING — cron
  // recoverStuckPurchases tiếp quản khi quá hạn lease.
  const stillPending = results.some((r) => r?.pending);
  if (!stillPending) {
    await prisma.purchasePayment.updateMany({ where: { id: pp.id, status: "PROCESSING" }, data: { status: "EXECUTED" } });
  }
  if (creditedTotal > 0) {
    await notifyUser(pp.userId, "Một phần đơn được hoàn vào ví", `Thanh toán ${pp.code}: ${vnd(creditedTotal)} đã cộng vào ví của bạn (dòng không đặt được hoặc chênh lệch giá).`, "/dashboard/don-premium");
  }
  if (stillPending) return { ok: true, reason: "refund_pending" };
  // Quét hoàn thừa lần cuối: khoản ghi nhận trong lúc thực thi (webhook
  // song song) được hoàn tại đây nếu các lượt kia chưa quét.
  await creditPurchaseExcess(pp.id);
  return { ok: true, reason: resuming ? "executed_resumed" : "executed" };
}

/** Cron phục hồi: quét các phiên PROCESSING quá hạn (tiến trình thực thi
 *  trước đã chết giữa chừng) và chạy tiếp từ tiến độ đã lưu — P1-01. */
export async function recoverStuckPurchases(): Promise<number> {
  const stale = await prisma.purchasePayment.findMany({
    where: { status: "PROCESSING", updatedAt: { lt: new Date(Date.now() - PURCHASE_STALE_MS) } },
    select: { id: true }, take: 10, orderBy: { updatedAt: "asc" },
  });
  let n = 0;
  for (const row of stale) {
    const r = await settlePurchasePayment(row.id).catch(() => ({ ok: false, reason: "error" }));
    if (r.ok) n++;
  }
  return n;
}

/** Phiên BOLTCOIN chốt trạng thái: đối soát như settleBoltcoinDeposit nhưng
 *  đích là thực thi giỏ thay vì cộng ví nạp. */
/** CHỐT PHIÊN PAYMEGATE (webhook /api/puni-store/webhooks/
 *  paymegate rẽ nhánh mã phiên MUA…): tra phiên theo orderUUID
 *  đã khoá ở providerRef lúc tạo order, đối soát amount +
 *  currency theo snapshot trong providerData (lệch = mismatch,
 *  KHÔNG chốt), khớp thì settlePurchasePayment bằng đúng tổng
 *  VNĐ của phiên (tiền đã khớp ở cổng theo snapshot) — receipt
 *  theo txRef nên webhook gửi lại không cộng trùng. */
export async function settlePaymegatePurchase(input: { orderUUID: string; currency: string; amount: string; ref: string }): Promise<{ kind: "ok" | "alreadyPaid" | "not_found" | "mismatch" | "not_payable"; status?: string; detail?: string }> {
  const pp = await prisma.purchasePayment.findFirst({ where: { providerRef: `Paymegate:${input.orderUUID}` } });
  if (!pp || pp.method !== "PAYMEGATE") return { kind: "not_found" };
  if (pp.status === "EXECUTED") return { kind: "alreadyPaid", status: pp.status };
  const data = parsePurchaseData(pp);
  const { pmgAmountMatches } = await import("@/lib/paymegate");
  const expCurrency = String(data.currency || "VND");
  const expAmount = String(data.amount || pp.amount);
  if (input.currency !== expCurrency || !pmgAmountMatches(input.amount, expAmount, expCurrency)) {
    return { kind: "mismatch", detail: `cổng báo ${input.amount} ${input.currency}, kỳ vọng ${expAmount} ${expCurrency}` };
  }
  const r = await settlePurchasePayment(pp.id, { paidVnd: pp.amount, paidTxRef: input.ref });
  if (!r.ok) return { kind: "not_payable", status: pp.status, detail: r.reason };
  return { kind: "ok", status: "EXECUTED" };
}

export async function settleBoltcoinPurchase(ppId: number, payload: any): Promise<{ ok: boolean; reason: string }> {
  const pp = await prisma.purchasePayment.findUnique({ where: { id: ppId } });
  if (!pp || pp.method !== "BOLTCOIN") return { ok: false, reason: "not_found" };
  const data = parsePurchaseData(pp);
  const status = String(payload?.status || "").toUpperCase();
  if (status === "EXPIRED" || status === "FAILED") {
    await prisma.purchasePayment.updateMany({ where: { id: pp.id, status: "PENDING" }, data: { status: "EXPIRED" } });
    await savePurchaseData(pp.id, { boltcoinStatus: status });
    return { ok: true, reason: status.toLowerCase() };
  }
  if (status !== "CONFIRMED" && status !== "COMPLETED") {
    await savePurchaseData(pp.id, { boltcoinStatus: status || data.boltcoinStatus });
    return { ok: false, reason: "not_final" };
  }
  const rate = Number(data.rateVndPerUsd) || 0;
  const actualUsd = [payload?.paidAmount, payload?.merchantNetAmount, payload?.actualReceivedAmount]
    .map((x: any) => (x === undefined || x === null || x === "" ? NaN : Number(x)))
    .find((x: number) => Number.isFinite(x) && x > 0);
  const paidVnd = actualUsd !== undefined && rate > 0 ? Math.round(actualUsd * rate) : pp.amount;
  return settlePurchasePayment(pp.id, { paidVnd, finalIfUnderpaid: "wallet" });
}

/** Quét phiên quá hạn (cron + gọi lười từ poll trạng thái). */
export async function expireStalePurchases(): Promise<number> {
  const r = await prisma.purchasePayment.updateMany({
    where: { status: "PENDING", expiresAt: { lt: new Date() } },
    data: { status: "EXPIRED" },
  });
  return r.count;
}

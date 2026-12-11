import { prisma } from "./db";
import { genCode, randomKey, PREMIUM_ORDER_PREFIX } from "./format";
import { hashPassword } from "./password";
import { computeCartPayable, createPurchasePayment, parsePurchaseData, type DirectMethodId } from "./purchase";
import { checkPromo, consumePromo, promoScopeForProduct } from "./promo";
import { flashDealForProduct, tryConsumeFlashQuota, releaseFlashQuota, releaseOrderFlashUnits, type FlashSaleRow } from "./flash";
import { ensurePremiumOrderFulfillment } from "./orders";
import { applyBalance } from "./wallet";
import { getSettings } from "./settings";
import { missingRequiredFields, parseCustomFieldDefs, sanitizeCustomData } from "./custom-fields";
import { variantSoldOut, OUT_OF_STOCK_ERROR } from "./variant-stock";
import { assertSubsavrDecorSellable } from "./subsavr-gate";

/** Cổng nhóm SubSavr ở tầng TẠO ĐƠN (lớp chặn cuối, Phase B2): gói
 *  subsavr chỉ tạo được đơn khi công tắc subsavr_enabled BẬT — khớp
 *  với cổng ở catalog/quote, client gọi thẳng cũng không lách được.
 *  LỚP 2 (2026-12-05): cổng SỐ DƯ fail-closed của lib/subsavr-gate
 *  — nguồn SubSavr hết tiền / không có bằng chứng số dư tươi thì
 *  chặn tạo đơn ở ĐÂY (chung cho mọi đường qua 2 lõi của file này:
 *  web mua lẻ, giỏ, Mini App, bot, staff) thay vì để khách trả
 *  tiền rồi fulfil mới chết. */
export async function assertSubsavrSellable(variant: { providerGroup?: string | null; cost?: number | null }, qty = 1): Promise<void> {
  if ((variant.providerGroup || "") !== "subsavr") return;
  const s = await getSettings();
  if (s.subsavr_enabled !== "1") throw new Error("Sản phẩm này hiện không còn bán.");
  await assertSubsavrDecorSellable(variant, qty);
}

/** ================================================================
 *  BOT DISCORD BÁN HÀNG (Tín chốt mô hình 2026-11-16) — lõi dùng chung
 *  cho tiến trình bot (bot/index.ts) và web admin.
 *
 *  Nguyên tắc: đơn Discord là ĐƠN THẬT trong Shop (source = "DISCORD"),
 *  tạo TRƯỚC ở trạng thái AWAITING_PAYMENT và gắn khoá liên kết
 *  (purchasePaymentId + purchaseLineNo = 0) với PHIÊN thanh toán trực
 *  tiếp (PurchasePayment qua CỔNG SEPAY RIÊNG của Discord —
 *  gateway "discord", tách khỏi cổng chung web/Telegram từ 2026-11-20;
 *  Discord chỉ dùng VNĐ nên không còn phiên USDT trên Discord).
 *  Webhook của cổng Discord xác nhận tiền thật -> settlePurchasePayment NHẬN LẠI đúng
 *  đơn này theo khoá (không tạo trùng); bot theo dõi phiên EXECUTED
 *  thì KÍCH HOẠT đơn: API -> PENDING + ensurePremiumOrderFulfillment,
 *  kho tự động -> claim kho như createPremiumOrder, thủ công -> PAID
 *  chờ admin giao tay. Khách Discord không có tài khoản web: mỗi
 *  Discord ID có một "user bóng" (username dc_<id>) để mọi máy đơn /
 *  phiên / sổ sách chạy nguyên vẹn; mật khẩu là chuỗi ngẫu nhiên
 *  không ai biết nên không đăng nhập web được.
 *  ================================================================ */

export type DiscordMeta = {
  payChannelId?: string; // kênh/DM chứa embed thanh toán
  payMessageId?: string; // id embed thanh toán hiện tại (xoá khi thay mã giảm giá)
  mgmtMessageId?: string; // id thẻ đơn trong kênh quản lý
  promoConsumed?: boolean; // đã ghi nhận lượt dùng mã giảm giá chưa
  dmDeliveredFor?: string; // trạng thái đã DM nội dung giao cho khách (DELIVERED)
  dmPaid?: boolean; // đã DM báo đã thanh toán chưa
  announcedDeliveryFor?: string; // marker trạng thái+nội dung đã đăng thông báo giao hàng lên kênh công khai
  invoiceSentFor?: string; // mã đơn đã DM hoá đơn thanh toán dạng embed chữ (gửi đúng một lần khi DELIVERED)
  guildId?: string; // guild nơi bán (tách kênh theo server)
  viaBotApi?: boolean; // dữ liệu lịch sử: đơn từng tạo qua API bot ngoài /api/bot/v1 (API đã gỡ 2026-11-28)
  viaActivity?: boolean; // đơn tạo từ Mini App Discord (Activities — GĐ1)
  viaBot?: boolean; // đơn tạo từ bot trong repo đang CHỜ khách chọn cổng (Phase C)
  viaMiniApp?: boolean; // đơn do ADMIN tạo từ Mini App admin (Tín lệnh 2026-11-28)
  /** Đơn Mini App admin tạo còn thiếu tin nhắn chọn cổng: poller của
   *  bot quét thấy cờ này thì gửi tin chọn cổng + thẻ quản lý cho
   *  khách như đơn bot tạo, gửi được thì gỡ cờ. */
  needsPayChoice?: boolean;
  idem?: string; // Idempotency-Key của lượt tạo đơn qua Bot API (chống tạo trùng)
  /** Khoá chọn cổng thanh toán (Phase C — lib/discord-pay-choice):
   *  khách bấm chọn cổng nào trước thì đơn khoá cổng đó cho tới khi
   *  intent hết hạn; tiền về cổng còn lại KHÔNG giao đơn mà cộng ví. */
  payChoice?: { gateway: "SEPAY" | "BOLTCOIN"; intentId: string; expiresAt: string };
  /** % discount RESELLER đã áp cho đơn này (Phase G — đối soát):
   *  đơn có resellerPercent > 0 thì không ăn mã giảm giá (chống cộng
   *  dồn, lib/reseller-pricing). */
  resellerPercent?: number;
  payManualReview?: string; // ghi chú chờ xử lý tay (webhook cổng đã chọn sai số tiền...)
  /** Ảnh hoá đơn theo trạng thái (lib/invoice-status, mô hình
   *  SỬA TIN CŨ): mỗi bề mặt giữ ĐÚNG 1 tin hoá đơn — messageId +
   *  trạng thái ảnh đang hiển thị trên tin đó; đổi trạng thái thì
   *  bot sửa chính tin này. Claim đổi trạng thái bằng CAS. */
  invoiceImgTicketMsg?: string; // messageId tin hoá đơn trong kênh ticket của đơn
  invoiceImgTicketStatus?: string; // trạng thái ảnh đang hiển thị ở tin ticket
  invoiceImgDmMsg?: string; // messageId tin hoá đơn trong DM khách
  invoiceImgDmStatus?: string; // trạng thái ảnh đang hiển thị ở tin DM
};

export const discordMetaOf = (order: { discordMeta: string | null }): DiscordMeta => {
  try { return order.discordMeta ? JSON.parse(order.discordMeta) : {}; } catch { return {}; }
};

export async function saveDiscordMeta(orderId: number, patch: DiscordMeta): Promise<void> {
  const o = await prisma.premiumOrder.findUnique({ where: { id: orderId }, select: { discordMeta: true } });
  if (!o) return;
  await prisma.premiumOrder.update({ where: { id: orderId }, data: { discordMeta: JSON.stringify({ ...discordMetaOf(o), ...patch }) } });
}

/** GIỚI HẠN LƯỢT FLASH SALE (Tín lệnh 2026-12-05) — giữ 1 lượt
 *  cho một đơn sắp tạo theo đợt đã định giá nó: trừ NGUYÊN TỬ qua
 *  lib/flash (consumeFlashQuota trong transaction riêng). Hết
 *  lượt -> trả null để tầng gọi tính lại theo giá thường. `deal`
 *  phải là kết quả flashDealForProduct cho ĐÚNG sản phẩm của đơn. */
async function holdFlashUnitForNewOrder(deal: { sale: FlashSaleRow } | null, productId: number): Promise<number | null> {
  if (!deal) return null;
  const ok = await tryConsumeFlashQuota(deal.sale, productId);
  return ok ? deal.sale.id : null;
}

/** Đồng bộ lượt flash của một đơn Discord SAU KHI giá của nó được
 *  tính lại (phát hành lại phiên / áp mã khi chưa có phiên): đợt
 *  định giá mới = appliedSaleId (đọc từ computeCartPayable /
 *  snapshot của phiên mới).
 *  - Đơn đang giữ đúng đợt đó -> giữ nguyên, không trừ lại.
 *  - Đang giữ đợt khác, hoặc đợt mới không còn áp -> BÙ LẠI lượt cũ
 *    (releaseOrderFlashUnits, chốt 1 lần bằng cờ flashReleased).
 *  - Đợt mới có mà đơn chưa giữ -> trừ ngay; nếu hết lượt đúng
 *    khoảnh khắc này (đơn khác vừa lấy mất) thì đơn ghi
 *    flashSaleId = null: giá phiên đã khoá theo đợt nhưng đơn
 *    không giữ lượt — race cực hiếm, ghi nhận thay vì chặn khách
 *    đã có phiên thanh toán.
 *  Tự ghi các trường flash lên đơn; trả flashSaleId sau đồng bộ. */
async function syncOrderFlashAfterReprice(order: any, appliedSaleId: number | null): Promise<number | null> {
  const currentHold = !order.flashReleased && order.flashSaleId ? Number(order.flashSaleId) : null;
  if (currentHold === appliedSaleId) return currentHold;
  if (currentHold) await releaseOrderFlashUnits(order);
  if (!appliedSaleId) {
    await prisma.premiumOrder.update({ where: { id: order.id }, data: { flashSaleId: null, flashReleased: false } });
    return null;
  }
  const variant = await prisma.premiumVariant.findUnique({ where: { id: order.variantId }, select: { productId: true } });
  const deal = variant ? await flashDealForProduct(variant.productId) : null;
  if (deal && variant && deal.sale.id === appliedSaleId && (await tryConsumeFlashQuota(deal.sale, variant.productId))) {
    await prisma.premiumOrder.update({ where: { id: order.id }, data: { flashSaleId: appliedSaleId, flashReleased: false } });
    return appliedSaleId;
  }
  await prisma.premiumOrder.update({ where: { id: order.id }, data: { flashSaleId: null, flashReleased: false } });
  return null;
}

/** User bóng cho một khách Discord: tạo lần đầu theo đúng mẫu tài
 *  khoản Google (mật khẩu ngẫu nhiên không ai biết). */
export async function getOrCreateDiscordUser(discordId: string, discordName: string) {
  const username = `dc_${discordId}`.slice(0, 50);
  const found = await prisma.user.findUnique({ where: { username } });
  if (found) {
    if (discordName && found.fullName !== discordName) {
      // Trả BẢN GHI ĐÃ CẬP NHẬT — bản cũ trả `found` (tên cũ) dù DB
      // đã sửa, khiến phiên Activity ký theo tên cũ rồi các lần
      // /me sau tự giữ tên sai mãi (sự cố "probe-prefix"
      // 2026-11-30).
      const updated = await prisma.user.update({ where: { id: found.id }, data: { fullName: discordName } }).catch(() => null);
      if (updated) return updated;
    }
    return found;
  }
  return prisma.user.create({
    data: {
      username,
      email: `dc${discordId}@discord.bntshop.local`,
      fullName: discordName || username,
      passwordHash: await hashPassword(randomKey(24)),
      apiKey: randomKey(32),
      depositCode: randomKey(6).toUpperCase(),
      refCode: randomKey(8).toUpperCase(),
      emailVerified: true, // user bóng không dùng email — tránh mọi cổng xác thực làm phiền luồng nội bộ
    },
  });
}

export type DiscordOrderBundle = {
  order: any;
  pp: any;
  payData: any; // providerData của phiên: SePay { bankName, accountNumber, holder, content, qr, vndAmount } | Boltcoin { paymentAddress, cryptoAmount, checkoutUrl, network }
  share: number;
};

const lineOf = (variantId: number, qty: number, custom: Record<string, string> = {}) => [{ variantId, qty, custom, buyerInfo: null }];

/** Tạo đơn Discord + phiên thanh toán. Ném Error(message cho người
 *  dùng) khi gói không bán / cổng chưa bật / Telegram (đặt riêng). */
export async function createDiscordOrder(input: {
  discordId: string;
  discordName: string;
  variantId: number;
  qty: number;
  method: DirectMethodId;
  /** Mạng USDT khách chọn (phiên Boltcoin) — trống = mặc định. */
  boltcoinNetwork?: string | null;
  custom?: Record<string, unknown> | null;
}): Promise<DiscordOrderBundle> {
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: input.variantId },
    include: { product: { select: { id: true, name: true, active: true, fulfillment: true, providerId: true } } },
  });
  if (!variant || !variant.active || !variant.product.active) throw new Error("Gói này hiện không còn bán.");
  if ((variant.providerGroup || "").startsWith("telegram_")) throw new Error("Sản phẩm Telegram đặt ở khu Telegram riêng, không bán qua bot.");
  const qty = Math.max(1, Math.floor(input.qty) || 1);
  await assertSubsavrSellable(variant, qty);
  if ((variant as any).minOrderQty != null && qty < (variant as any).minOrderQty) throw new Error(`Số lượng tối thiểu cho gói này là ${(variant as any).minOrderQty}`);
  if ((variant as any).maxOrderQty != null && qty > (variant as any).maxOrderQty) throw new Error(`Số lượng tối đa cho gói này là ${(variant as any).maxOrderQty}`);
  if (variant.product.fulfillment === "AUTO_STOCK") {
    const stock = await prisma.premiumStock.count({ where: { variantId: variant.id, status: "AVAILABLE" } });
    if (stock < qty) throw new Error(stock > 0 ? `Gói này chỉ còn ${stock} trong kho — giảm số lượng rồi thử lại.` : "Gói này đang hết hàng.");
  }
  /* Chặn bán do ADMIN đặt cho gói MANUAL/API (cờ outOfStock
   * hoặc stockQty theo dõi đã cạn/không đủ) — cùng luật
   * variantSoldOut + chốt sớm như createPremiumOrder ở
   * orders.ts. Thiếu lớp này thì bề mặt báo hết hàng mà
   * đường Discord vẫn sinh đơn (rà cùng luật hết hàng với
   * lỗi CapCut giao tay bị gắn hết hàng oan, 2026-12-05). */
  if (variantSoldOut(variant, variant.product.fulfillment)) throw new Error(OUT_OF_STOCK_ERROR);
  if (variant.product.fulfillment !== "AUTO_STOCK" && variant.stockQty != null && variant.stockQty < qty) throw new Error(OUT_OF_STOCK_ERROR);
  const fieldDefs = parseCustomFieldDefs(variant.customFields);
  const customData = sanitizeCustomData(fieldDefs, input.custom ?? null);
  const missingCustom = missingRequiredFields(fieldDefs, customData);
  if (missingCustom.length) throw new Error(`Thiếu thông tin bắt buộc: ${missingCustom.map((f) => f.label).join(", ")}`);
  const user = await getOrCreateDiscordUser(input.discordId, input.discordName);
  const lines = lineOf(variant.id, qty, customData);
  // Rank chi tiêu KHÔNG giảm giá (luật Tín 2026-11-20) — giá tính như
  // mọi kênh: giá gói → mã giảm giá, không có tầng rank, không còn Pass.
  // GIỚI HẠN LƯỢT FLASH (2026-12-05): giữ 1 lượt TRƯỚC khi phát
  // hành phiên — giữ được thì giá sale của phiên khoá cho đơn này;
  // không giữ được (vừa hết lượt) thì computeCartPayable trong
  // phiên tự tính giá thường vì flashDealForProduct đã báo hết.
  const flashDeal = await flashDealForProduct(variant.product.id);
  let heldFlashSaleId = await holdFlashUnitForNewOrder(flashDeal, variant.product.id);
  let pp: Awaited<ReturnType<typeof createPurchasePayment>>;
  try {
    pp = (await createPurchasePayment({ userId: user.id, method: input.method, lines, promoCode: "", gateway: "discord", boltcoinNetwork: input.boltcoinNetwork }))!;
  } catch (e) {
    if (heldFlashSaleId) await releaseFlashQuota(heldFlashSaleId, variant.product.id);
    throw e;
  }
  const snapshot = JSON.parse(pp.snapshot) as { lines: { share: number; flashSaleId?: number | null }[] };
  const share = snapshot.lines[0]?.share ?? pp.amount;
  const appliedFlashSaleId = snapshot.lines[0]?.flashSaleId ?? null;
  if (heldFlashSaleId && appliedFlashSaleId !== heldFlashSaleId) {
    // Đã giữ lượt nhưng phiên KHÔNG định giá theo đợt đó (đợt vừa
    // kết thúc, hoặc chính lượt vừa giữ làm lần đọc trong phiên
    // chạm trần) -> trả lượt ngay, đơn này không giữ nữa.
    await releaseFlashQuota(heldFlashSaleId, variant.product.id);
    heldFlashSaleId = null;
  } else if (!heldFlashSaleId && appliedFlashSaleId) {
    // Phiên định giá theo đợt mà bước giữ lượt chưa thấy (đợt vừa
    // bắt đầu giữa hai lần đọc) -> giữ bù ngay; không giữ được thì
    // huỷ phiên + báo khách thử lại (giá đã về giá thường).
    const deal2 = await flashDealForProduct(variant.product.id);
    const held2 = deal2 && deal2.sale.id === appliedFlashSaleId ? await holdFlashUnitForNewOrder(deal2, variant.product.id) : null;
    if (!held2) {
      await prisma.purchasePayment.updateMany({ where: { id: pp.id, status: "PENDING" }, data: { status: "CANCELED" } });
      throw new Error("Flash Sale cho sản phẩm này vừa hết lượt — giá đã về giá thường, bạn thử đặt lại nhé.");
    }
    heldFlashSaleId = held2;
  }
  // Đối soát reseller (Phase G): % grant hiệu lực của chính khách
  // này cho sản phẩm của đơn — computeCartPayable đã áp ở trên.
  const { resellerPercentForProduct, getResellerGrantForUser } = await import("./reseller-pricing");
  const grant = await getResellerGrantForUser(user.id);
  const rPct = grant ? resellerPercentForProduct(grant, variant.product) : 0;
  let tmp: any;
  try {
    tmp = await prisma.premiumOrder.create({
      data: {
        code: "TMP", userId: user.id, variantId: variant.id, quantity: qty,
        total: share, cost: (variant as any).cost ? Number((variant as any).cost) * qty : 0,
        status: "AWAITING_PAYMENT", source: "DISCORD",
        discordUserId: input.discordId, discordName: input.discordName,
        purchasePaymentId: pp.id, purchaseLineNo: 0,
        providerId: variant.product.providerId ?? null,
        flashSaleId: heldFlashSaleId,
        customData: Object.keys(customData).length ? JSON.stringify(customData) : null,
        ...(rPct > 0 ? { discordMeta: JSON.stringify({ resellerPercent: rPct }) } : {}),
      },
    });
  } catch (e) {
    // Sinh đơn lỗi sau khi đã giữ lượt -> trả lượt ngay, không rò.
    if (heldFlashSaleId) await releaseFlashQuota(heldFlashSaleId, variant.product.id);
    throw e;
  }
  const order = await prisma.premiumOrder.update({ where: { id: tmp.id }, data: { code: genCode(PREMIUM_ORDER_PREFIX, tmp.id) } });
  return { order, pp, payData: parsePurchaseData(pp), share };
}

/** Lỗi có mã phân loại cho đường Activity: tầng API dịch mã này
 *  sang HTTP status + mã lỗi gọn cho app, message vẫn là câu hiển
 *  thị cho khách như mọi lỗi của lib này. */
export function discordShopError(message: string, code: "validation" | "promo" | "out_of_stock" | "bad_request"): Error {
  const e: any = new Error(message);
  e.code = code;
  return e;
}

/** BIẾN THỂ TẠO ĐƠN VÍ TRỰC TIẾP cho Mini App Discord (GĐ1,
 *  docs/DAC-TA-DISCORD-MINIAPP-v1.md) — thay đổi DUY NHẤT chạm lõi
 *  tiền của đợt này. Khác createDiscordOrder ở đúng một điểm: đơn
 *  KHÔNG tạo phiên thanh toán qua cổng (purchasePaymentId = null)
 *  vì khách trả ngay bằng ví Discord ở bước kế tiếp qua
 *  payDiscordOrderWithWallet (hàm đó tự kiểm chủ đơn + tồn kho,
 *  trừ ví nguyên tử, rồi fulfillDiscordOrder giao hàng — đúng
 *  đường đơn ví hiện có của bot). Tổng tiền tính bằng ĐÚNG công
 *  thức của phiên cổng (computeCartPayable kênh DISCORD: giá gói
 *  → mã giảm kênh DISCORD) nên số tiền ví
 *  bị trừ khớp tuyệt đối với đường bot. Mã giảm được kiểm bằng
 *  checkPromo TRƯỚC khi tạo đơn (mã sai/kênh WEB = lỗi rõ ràng,
 *  không sinh đơn); lượt dùng mã ghi nhận ở fulfillDiscordOrder
 *  như mọi đơn Discord. idemKey (chống bấm đúp của app) được
 *  ghi vào discordMeta.idem dạng "activity:<key>" để tầng app tra
 *  lại đơn cũ thay vì tạo trùng. */
export async function createDiscordPendingOrder(input: {
  discordId: string;
  discordName: string;
  variantId: number;
  qty: number;
  promoCode?: string;
  custom?: Record<string, unknown> | null;
  /** Đơn do STAFF/BOT tạo hộ: khách cung cấp trường tuỳ chỉnh
   *  SAU (đường hỏi thông tin của đơn) nên không chặn tạo đơn
   *  khi thiếu trường bắt buộc — chỉ áp khi caller là bot/bridge. */
  allowMissingCustom?: boolean;
  idemKey?: string;
  /** Đơn do BOT tạo để chờ khách chọn cổng (Phase C): cùng lõi tính
   *  tiền, khác dấu meta (viaBot thay vì viaActivity) và không cần
   *  idemKey — khách trả sau bằng cổng đã khoá (Phase C/I). */
  viaBot?: boolean;
}): Promise<any> {
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: input.variantId },
    include: { product: { select: { id: true, name: true, active: true, fulfillment: true, providerId: true } } },
  });
  if (!variant || !variant.active || !variant.product.active) throw discordShopError("Gói này hiện không còn bán.", "bad_request");
  if ((variant.providerGroup || "").startsWith("telegram_")) throw discordShopError("Sản phẩm Telegram đặt ở khu Telegram riêng, không bán qua Discord.", "bad_request");
  const qty = Math.max(1, Math.floor(input.qty) || 1);
  await assertSubsavrSellable(variant, qty).catch((e: any) => {
    // Cổng số dư SubSavr đóng -> giữ mã out_of_stock để tầng API
    // trả đúng loại lỗi hết hàng như ca kho cạn của file này.
    throw discordShopError(String(e?.message || e), e?.code === "out_of_stock" ? "out_of_stock" : "bad_request");
  });
  if ((variant as any).minOrderQty != null && qty < (variant as any).minOrderQty) throw discordShopError(`Số lượng tối thiểu cho gói này là ${(variant as any).minOrderQty}`, "validation");
  if ((variant as any).maxOrderQty != null && qty > (variant as any).maxOrderQty) throw discordShopError(`Số lượng tối đa cho gói này là ${(variant as any).maxOrderQty}`, "validation");
  if (variant.product.fulfillment === "AUTO_STOCK") {
    const stock = await prisma.premiumStock.count({ where: { variantId: variant.id, status: "AVAILABLE" } });
    if (stock < qty) throw discordShopError(stock > 0 ? `Gói này chỉ còn ${stock} trong kho — giảm số lượng rồi thử lại.` : "Gói này đang hết hàng.", "out_of_stock");
  }
  /* Chặn bán do ADMIN đặt cho gói MANUAL/API — như
   * createDiscordOrder ở trên và createPremiumOrder ở
   * orders.ts (một luật cho mọi cổng tạo đơn). */
  if (variantSoldOut(variant, variant.product.fulfillment)) throw discordShopError(OUT_OF_STOCK_ERROR, "out_of_stock");
  if (variant.product.fulfillment !== "AUTO_STOCK" && variant.stockQty != null && variant.stockQty < qty) throw discordShopError(OUT_OF_STOCK_ERROR, "out_of_stock");
  // Trường tuỳ chỉnh của gói hợp nhất: lọc đúng định nghĩa của
  // gói và chặn thiếu trường bắt buộc trước khi sinh đơn.
  const fieldDefs = parseCustomFieldDefs(variant.customFields);
  const customData = sanitizeCustomData(fieldDefs, input.custom ?? null);
  const missingCustom = missingRequiredFields(fieldDefs, customData);
  if (missingCustom.length && !input.allowMissingCustom) throw discordShopError(`Thiếu thông tin bắt buộc: ${missingCustom.map((f) => f.label).join(", ")}`, "validation");
  const user = await getOrCreateDiscordUser(input.discordId, input.discordName);
  const code = String(input.promoCode || "").trim().toUpperCase();
  // RESELLER (Phase G): khách là reseller có grant cho ĐÚNG sản
  // phẩm này thì giá đã là giá ưu đãi riêng — mã giảm giá không áp
  // thêm (chống cộng dồn), báo rõ thay vì nuốt mã im lặng.
  const { resellerPercentForVariant } = await import("./reseller-pricing");
  const resellerPct = await resellerPercentForVariant(user.id, variant.id);
  if (code && resellerPct > 0) {
    throw discordShopError("Tài khoản reseller đã có giá ưu đãi riêng cho sản phẩm này — không áp thêm mã giảm giá.", "promo");
  }
  let promoDiscount = 0;
  if (code) {
    // Kiểm mã TRƯỚC (trên tổng giá gói như computeCartPayable —
    // tầng flash ĐÃ GỠ 2026-11-29): mã sai / mã kênh WEB / hết lượt
    // -> checkPromo ném lỗi hiển thị; dịch sang mã "promo" để app
    // hiện đúng ô nhập mã.
    const base = variant.price * qty;
    try {
      // PHẠM VI theo HỌ (mở rộng 2026-12-04): sản phẩm Trang trí
      // (có providerId) kiểm mã theo scope DECOR, còn lại PREMIUM.
      const promo = await checkPromo(code, promoScopeForProduct(variant.product), base, "DISCORD");
      promoDiscount = promo?.discount || 0;
    } catch (e: any) {
      throw discordShopError(String(e?.message || e), "promo");
    }
  }
  const lines = [{ variantId: variant.id, qty, custom: customData, buyerInfo: null }];
  let payable = await computeCartPayable(lines, code, user.id, "DISCORD");
  // GIỚI HẠN LƯỢT FLASH (2026-12-05): đơn áp flash thì TRỪ 1 lượt
  // ngay khi tạo (lib/flash). Trừ trượt vì vừa hết lượt -> tính lại
  // tổng (lần đọc mới đã báo hết lượt nên tự về giá thường); tối đa
  // 2 vòng cho ca đợt khác vừa lên ngôi giữa hai lần đọc — sau 2
  // vòng mà giá vẫn theo flash nhưng không giữ được lượt thì từ
  // chối tạo đơn thay vì bán vượt hạn mức.
  let heldFlashSaleId: number | null = null;
  for (let attempt = 0; attempt < 2 && !heldFlashSaleId; attempt++) {
    const applied = payable.flashSaleIds[0] ?? null;
    if (!applied) break;
    const deal = await flashDealForProduct(variant.product.id);
    if (deal && deal.sale.id === applied) {
      heldFlashSaleId = await holdFlashUnitForNewOrder(deal, variant.product.id);
      if (heldFlashSaleId) break;
    }
    payable = await computeCartPayable(lines, code, user.id, "DISCORD");
  }
  if (!heldFlashSaleId && (payable.flashSaleIds[0] ?? null)) {
    throw discordShopError("Flash Sale cho sản phẩm này vừa hết lượt — giá đã về giá thường, bạn thử đặt lại nhé.", "validation");
  }
  let tmp: any;
  try {
    tmp = await prisma.premiumOrder.create({
      data: {
        code: "TMP", userId: user.id, variantId: variant.id, quantity: qty,
        total: payable.total, cost: (variant as any).cost ? Number((variant as any).cost) * qty : 0,
        status: "AWAITING_PAYMENT", source: "DISCORD",
        discordUserId: input.discordId, discordName: input.discordName,
        purchasePaymentId: null, purchaseLineNo: null,
        promoCode: code || null, promoDiscount,
        providerId: variant.product.providerId ?? null,
        flashSaleId: heldFlashSaleId,
        customData: Object.keys(customData).length ? JSON.stringify(customData) : null,
      },
    });
  } catch (e) {
    if (heldFlashSaleId) await releaseFlashQuota(heldFlashSaleId, variant.product.id);
    throw e;
  }
  const order = await prisma.premiumOrder.update({ where: { id: tmp.id }, data: { code: genCode(PREMIUM_ORDER_PREFIX, tmp.id) } });
  await saveDiscordMeta(order.id, {
    ...(input.viaBot
      ? { viaBot: true, ...(input.idemKey ? { idem: `activity:${input.idemKey}` } : {}) }
      : { viaActivity: true, ...(input.idemKey ? { idem: `activity:${input.idemKey}` } : {}) }),
    // Đối soát reseller (Phase G): % đã áp do computeCartPayable tính.
    ...(resellerPct > 0 ? { resellerPercent: resellerPct } : {}),
  });
  return order;
}

/**
 * @deprecated Tên cũ của createDiscordPendingOrder (thời còn ví
 * Discord) — giữ alias cho các test/route lịch sử; luồng sống dùng
 * createDiscordPendingOrder.
 */
export const createDiscordWalletOrder = createDiscordPendingOrder;

/** Phát hành lại phiên thanh toán cho đơn (giữ nguyên khách/gói/số
 *  lượng/trường tuỳ chỉnh của phiên cũ): huỷ phiên PENDING cũ, tạo
 *  phiên mới với cổng + mã chỉ định, cập nhật đơn trỏ sang phiên mới
 *  với tổng tính lại từ giá gốc. Dùng cho áp mã giảm giá VÀ đổi cổng. */
export async function reissueDiscordSession(order: any, opts: { method: DirectMethodId; promoCode: string; boltcoinNetwork?: string | null }): Promise<DiscordOrderBundle & { discount: number }> {
  const prevSnap = order.purchasePaymentId
    ? await prisma.purchasePayment.findUnique({ where: { id: order.purchasePaymentId }, select: { snapshot: true } })
    : null;
  let custom: Record<string, string> = {};
  try { custom = (JSON.parse(prevSnap?.snapshot || "{}") as any)?.lines?.[0]?.custom || {}; } catch { custom = {}; }
  const lines = lineOf(order.variantId, order.quantity, custom);
  const base = await computeCartPayable(lines, "", order.userId, "DISCORD");
  const promoOnly = await computeCartPayable(lines, opts.promoCode, order.userId, "DISCORD");
  if (order.purchasePaymentId) {
    await prisma.purchasePayment.updateMany({ where: { id: order.purchasePaymentId, status: "PENDING" }, data: { status: "CANCELED" } });
  }
  const pp = (await createPurchasePayment({ userId: order.userId, method: opts.method, lines, promoCode: opts.promoCode, gateway: "discord", boltcoinNetwork: opts.boltcoinNetwork }))!;
  const freshTotal = pp.amount;
  const promoDiscount = Math.max(0, base.total - promoOnly.total);
  const updated = await prisma.premiumOrder.update({
    where: { id: order.id },
    data: {
      total: freshTotal,
      promoCode: opts.promoCode ? opts.promoCode.toUpperCase() : null,
      promoDiscount: opts.promoCode ? promoDiscount : 0,
      purchasePaymentId: pp.id, purchaseLineNo: 0,
    },
  });
  // Lượt flash bám theo đợt VỪA định giá phiên mới: giữ nguyên nếu
  // cùng đợt, bù lượt cũ + trừ lượt mới nếu đợt đổi/hết (helper tự
  // ghi flashSaleId lên đơn).
  const newSnapshot = JSON.parse(pp.snapshot) as { lines: { flashSaleId?: number | null }[] };
  await syncOrderFlashAfterReprice(order, newSnapshot.lines[0]?.flashSaleId ?? null);
  await saveDiscordMeta(order.id, { promoConsumed: false, payMessageId: undefined });
  return { order: updated, pp, payData: parsePurchaseData(pp), share: freshTotal, discount: promoDiscount };
}

/** Áp mã giảm giá cho đơn đang chờ thanh toán — ĐÚNG luật web: kiểm
 *  bằng checkPromo trên tổng gốc (chưa mã), tính lại bằng
 *  computeCartPayable với mã mới (mã sau thay mã trước, không cộng
 *  dồn), HUỶ phiên cũ và phát hành phiên mới. Embed cũ do bot tự
 *  xoá theo payMessageId trong discordMeta. */
export async function applyDiscordPromo(orderCode: string, rawCode: string, discordId: string): Promise<DiscordOrderBundle & { discount: number }> {
  const order = await prisma.premiumOrder.findUnique({ where: { code: orderCode } });
  if (!order || order.source !== "DISCORD") throw new Error("Không tìm thấy đơn.");
  if (order.discordUserId !== discordId) throw new Error("Đơn này không phải của bạn.");
  if (order.status !== "AWAITING_PAYMENT") throw new Error("Đơn không còn ở trạng thái chờ thanh toán.");
  // RESELLER (Phase G): đơn của reseller có grant cho sản phẩm này
  // đã mang giá ưu đãi riêng — không áp thêm mã (chống cộng dồn).
  const { resellerPercentForVariant } = await import("./reseller-pricing");
  if ((await resellerPercentForVariant(order.userId, order.variantId)) > 0) {
    throw new Error("Đơn reseller đã có giá ưu đãi riêng — không áp thêm mã giảm giá.");
  }
  const code = rawCode.trim().toUpperCase();
  if (!code) throw new Error("Mã giảm giá trống.");
  const lines = lineOf(order.variantId, order.quantity);
  const base = await computeCartPayable(lines, "", order.userId, "DISCORD");
  // PHẠM VI theo HỌ của sản phẩm thuộc đơn (mở rộng 2026-12-04).
  const ordVariant = await prisma.premiumVariant.findUnique({ where: { id: order.variantId }, select: { product: { select: { providerId: true } } } });
  const promo = await checkPromo(code, promoScopeForProduct(ordVariant?.product ?? {}), base.total, "DISCORD"); // ném lỗi hiển thị khi mã sai/hết hạn/hết lượt
  if (!promo) throw new Error("Mã giảm giá không hợp lệ.");
  if (!order.purchasePaymentId) {
    // Đơn CHƯA chọn cổng (Phase C): chưa có phiên để phát hành lại —
    // chỉ tính lại tổng + ghi mã lên đơn; phiên tạo sau (lúc khách
    // bấm chọn cổng) sẽ tính theo mã này.
    const withPromo = await computeCartPayable(lines, code, order.userId, "DISCORD");
    const discount = Math.max(0, base.total - withPromo.total);
    const updated = await prisma.premiumOrder.update({
      where: { id: order.id },
      data: { total: withPromo.total, promoCode: code, promoDiscount: discount },
    });
    // Giá vừa tính lại: đồng bộ lượt flash theo đợt đã định giá mới.
    await syncOrderFlashAfterReprice(order, withPromo.flashSaleIds[0] ?? null);
    return { order: updated, pp: null as any, payData: {}, share: withPromo.total, discount };
  }
  const old = order.purchasePaymentId ? await prisma.purchasePayment.findUnique({ where: { id: order.purchasePaymentId }, select: { method: true } }) : null;
  return reissueDiscordSession(order, { method: (old?.method as DirectMethodId) || "SEPAY", promoCode: code });
}

/** Đổi cổng thanh toán cho đơn đang chờ (giữ mã giảm giá đang áp).
 *  Phase C: đơn ĐÃ KHOÁ cổng (payChoice còn hạn) thì KHÔNG được đổi
 *  nữa — muốn đổi phải chờ intent hết hạn (claim ở lib/discord-pay-choice
 *  là đường đổi cổng duy nhất sau khi khoá). */
export async function switchDiscordMethod(orderCode: string, method: DirectMethodId, discordId: string): Promise<DiscordOrderBundle> {
  const order = await prisma.premiumOrder.findUnique({ where: { code: orderCode } });
  if (!order || order.source !== "DISCORD") throw new Error("Không tìm thấy đơn.");
  if (order.discordUserId !== discordId) throw new Error("Đơn này không phải của bạn.");
  if (order.status !== "AWAITING_PAYMENT") throw new Error("Đơn không còn ở trạng thái chờ thanh toán.");
  const choice = discordMetaOf(order).payChoice;
  if (choice && new Date(choice.expiresAt).getTime() > Date.now() && choice.gateway !== method) {
    throw new Error(`Đơn đã chọn thanh toán qua ${choice.gateway === "SEPAY" ? "QR ngân hàng" : "Crypto"} — không đổi cổng được nữa.`);
  }
  return reissueDiscordSession(order, { method, promoCode: order.promoCode || "" });
}

/** Huỷ đơn đang chờ thanh toán + phiên của nó. */
export async function cancelDiscordOrder(orderCode: string, opts: { expired?: boolean } = {}): Promise<boolean> {
  const order = await prisma.premiumOrder.findUnique({ where: { code: orderCode } });
  if (!order || order.status !== "AWAITING_PAYMENT") return false;
  await prisma.premiumOrder.update({ where: { id: order.id }, data: { status: "CANCELED" } });
  // Đơn huỷ/hết hạn (mọi đường huỷ Discord đều qua đây — khách tự
  // huỷ lẫn poller hết hạn) thì BÙ LẠI lượt Flash Sale đơn đang
  // giữ, đúng 1 lần nhờ cờ flashReleased (lib/flash).
  await releaseOrderFlashUnits(order);
  if (order.purchasePaymentId) {
    await prisma.purchasePayment.updateMany({
      where: { id: order.purchasePaymentId, status: "PENDING" },
      data: { status: opts.expired ? "EXPIRED" : "CANCELED" },
    });
  }
  return true;
}

/** Kích hoạt các đơn Discord mà phiên đã EXECUTED (webhook đã xác
 *  nhận tiền thật và settle đã nhận lại đơn). Trả danh sách đơn vừa
 *  kích hoạt để bot cập nhật thẻ quản lý + DM khách. */
export async function activateSettledDiscordOrders(): Promise<any[]> {
  const waiting = await prisma.premiumOrder.findMany({
    where: { source: "DISCORD", status: "AWAITING_PAYMENT", purchasePaymentId: { not: null } },
    orderBy: { id: "asc" }, take: 20,
  });
  const activated: any[] = [];
  for (const order of waiting) {
    const pp = await prisma.purchasePayment.findUnique({ where: { id: order.purchasePaymentId! } });
    if (!pp || pp.status !== "EXECUTED") continue;
    activated.push(await fulfillDiscordOrder(order));
  }
  return activated;
}

/** Ghi nhận lượt mã giảm giá (đúng một lần) + chạy khâu giao hàng
 *  cho một đơn Discord ĐÃ THU TIỀN. Dùng chung cho đơn settle qua
 *  cổng ngoài và đơn trả bằng ví — một máy giao hàng duy nhất. */
export async function fulfillDiscordOrder(order: any): Promise<any> {
  // Ghi nhận lượt dùng mã giảm giá đúng một lần (đơn nhận lại qua
  // khoá nên createPremiumOrder không chạy -> consumePromo không
  // tự chạy như đơn giỏ; làm tại đây, lỗi hết-lượt chỉ ghi nhận
  // chứ không chặn giao hàng vì tiền đã thu đủ theo mã).
  const meta = discordMetaOf(order);
  if (order.promoCode && !meta.promoConsumed) {
    const row = await prisma.discountCode.findUnique({ where: { code: order.promoCode } });
    if (row) {
      await prisma.$transaction(async (tx) => { await consumePromo(tx, row.id); })
        .catch((e) => console.error("[discord] consumePromo", order.code, String(e?.message || e)));
    }
    await saveDiscordMeta(order.id, { promoConsumed: true });
  }
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: order.variantId },
    include: { product: { select: { fulfillment: true } } },
  });
  const fulfillment = variant?.product?.fulfillment || "MANUAL";
  if (fulfillment === "API") {
    await prisma.premiumOrder.update({ where: { id: order.id }, data: { status: "PENDING" } });
    await ensurePremiumOrderFulfillment(order.id).catch((e) => console.error("[discord] ensure", order.code, String(e?.message || e)));
  } else if (fulfillment === "AUTO_STOCK") {
    await prisma.$transaction(async (tx) => {
      const stocks = await tx.premiumStock.findMany({
        where: { variantId: order.variantId, status: "AVAILABLE" },
        take: order.quantity, orderBy: { id: "asc" },
      });
      if (stocks.length >= order.quantity) {
        const claimed = await tx.premiumStock.updateMany({
          where: { id: { in: stocks.map((s) => s.id) }, status: "AVAILABLE" },
          data: { status: "SOLD", orderId: order.id },
        });
        if (claimed.count === stocks.length) {
          await tx.premiumOrder.update({
            where: { id: order.id },
            data: { status: "DELIVERED", deliveryData: stocks.map((s) => s.payload).join("\n---\n") },
          });
          return;
        }
      }
      await tx.premiumOrder.update({
        where: { id: order.id },
        data: { status: "PENDING", adminNote: "Kho tự động đang hết — cần giao tay" },
      });
    });
  } else {
    await prisma.premiumOrder.update({ where: { id: order.id }, data: { status: "PAID" } });
  }
  // Pass + Cashback ĐÃ GỠ HOÀN TOÀN (Tín lệnh 2026-11-28): đơn Discord
  // không còn sinh hoàn tiền Pass — giảm giá chỉ qua mã giảm giá.
  return prisma.premiumOrder.findUnique({ where: { id: order.id } });
}

/**
 * @deprecated Ví Discord ĐÃ BỎ (Phase I — Tín lệnh 2026-11-28):
 * không còn caller sống (bot + /api/bot/v1 đã gỡ nút trả bằng ví);
 * mua hàng nay trả trực tiếp theo đơn qua cổng đã khoá (Phase C).
 * Giữ lại chỉ để các test lịch sử chạy — TUYỆT ĐỐI không nối lại.
 *
 * Thanh toán đơn đang chờ bằng số dư ví Discord (ví của user bóng
 *  dc_ — nạp qua lệnh /deposit cổng Discord riêng). Kiểm số dư phía
 *  máy chủ bằng applyBalance nguyên tử: trừ đúng một lần, thiếu là
 *  từ chối và đơn/phiên giữ nguyên cho khách chọn cách khác. Đủ
 *  tiền thì huỷ phiên ngoài, ngắt khoá phiên và giao hàng luôn. */
export async function payDiscordOrderWithWallet(orderCode: string, discordId: string): Promise<any> {
  const order = await prisma.premiumOrder.findUnique({ where: { code: orderCode } });
  if (!order || order.source !== "DISCORD") throw new Error("Không tìm thấy đơn.");
  if (order.discordUserId !== discordId) throw new Error("Đơn này không phải của bạn.");
  if (order.status !== "AWAITING_PAYMENT") throw new Error("Đơn không còn ở trạng thái chờ thanh toán.");
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: order.variantId },
    include: { product: { select: { fulfillment: true } } },
  });
  if (variant?.product?.fulfillment === "AUTO_STOCK") {
    const stock = await prisma.premiumStock.count({ where: { variantId: order.variantId, status: "AVAILABLE" } });
    if (stock < order.quantity) throw new Error(stock > 0 ? `Gói này chỉ còn ${stock} trong kho — không đủ cho đơn ${order.quantity} gói.` : "Gói này đang hết hàng.");
  }
  try {
    await prisma.$transaction(async (tx) => {
      await applyBalance(tx, order.userId, -order.total, "PREMIUM_ORDER", order.code, "Thanh toán qua ví Discord");
    });
  } catch (e: any) {
    if (String(e?.message || "").includes("Số dư không đủ")) throw new Error("INSUFFICIENT");
    throw e;
  }
  if (order.purchasePaymentId) {
    await prisma.purchasePayment.updateMany({
      where: { id: order.purchasePaymentId, status: "PENDING" },
      data: { status: "CANCELED" },
    });
    await prisma.premiumOrder.update({ where: { id: order.id }, data: { purchasePaymentId: null } });
  }
  const fresh = await prisma.premiumOrder.findUnique({ where: { id: order.id } });
  return fulfillDiscordOrder(fresh);
}

/** Tự huỷ các đơn Discord quá hạn phiên mà chưa trả. Trả các đơn
 *  vừa huỷ để bot cập nhật thẻ + DM khách. */
export async function expireDiscordOrders(): Promise<any[]> {
  const waiting = await prisma.premiumOrder.findMany({
    where: { source: "DISCORD", status: "AWAITING_PAYMENT", purchasePaymentId: { not: null } },
    orderBy: { id: "asc" }, take: 50,
  });
  const expired: any[] = [];
  for (const order of waiting) {
    const pp = await prisma.purchasePayment.findUnique({ where: { id: order.purchasePaymentId! }, select: { expiresAt: true, status: true } });
    if (pp?.expiresAt && pp.expiresAt.getTime() < Date.now()) {
      if (await cancelDiscordOrder(order.code, { expired: true })) expired.push(order);
    }
  }
  // Đơn bot CHƯA chọn cổng (Phase C, purchasePaymentId = null +
  // viaBot): không có phiên để đối chiếu hạn — huỷ sau 2 giờ treo
  // không ai trả (đơn ví của Mini App không mang viaBot nên không
  // bị đụng: chúng được tạo + trả/huỷ ngay trong một request).
  const staleUnpaid = await prisma.premiumOrder.findMany({
    where: {
      source: "DISCORD", status: "AWAITING_PAYMENT", purchasePaymentId: null,
      createdAt: { lt: new Date(Date.now() - 2 * 3600 * 1000) },
    },
    orderBy: { id: "asc" }, take: 50,
  });
  for (const order of staleUnpaid) {
    if (!discordMetaOf(order).viaBot) continue;
    if (await cancelDiscordOrder(order.code, { expired: true })) expired.push(order);
  }
  return expired;
}

/* ================= GĐ2 — Vouch lên web ================= */

import { resolveDiscordWebUser } from "./discord-login";

/**
 * Khách Discord đánh giá sau khi đơn đã giao: ghi thẳng vào PremiumReview của
 * web (hiện ở trang sản phẩm + tính vào số sao hiển thị). Luật: chỉ đơn
 * DELIVERED/COMPLETED của CHÍNH khách, mỗi (khách, sản phẩm) một đánh giá như
 * luật web (unique productId+userId). Người đánh giá = tài khoản web đã liên
 * kết nếu có, không thì tài khoản bóng dc_<id> — chủ của đơn.
 */
export async function createDiscordVouch(input: {
  discordId: string;
  orderCode?: string;
  rating: number;
  comment?: string;
}): Promise<{ ok: true; productName: string; orderId: number; orderCode: string } | { ok: false; error: string }> {
  const rating = Math.max(1, Math.min(5, Math.floor(Number(input.rating) || 0)));
  if (!rating) return { ok: false, error: "Số sao không hợp lệ (1–5)." };
  const order = input.orderCode
    ? await prisma.premiumOrder.findUnique({ where: { code: input.orderCode.trim().toUpperCase() } })
    : await prisma.premiumOrder.findFirst({
        where: { source: "DISCORD", discordUserId: input.discordId, status: { in: ["DELIVERED", "COMPLETED"] } },
        orderBy: { id: "desc" },
      });
  if (!order || order.source !== "DISCORD") return { ok: false, error: "Không tìm thấy đơn." };
  if (order.discordUserId !== input.discordId) return { ok: false, error: "Đơn này không phải của bạn." };
  if (order.status !== "DELIVERED" && order.status !== "COMPLETED") {
    return { ok: false, error: "Chỉ đánh giá được sau khi đơn đã giao." };
  }
  const reviewer = await resolveDiscordWebUser(input.discordId);
  if (!reviewer) return { ok: false, error: "Không tìm thấy tài khoản của bạn." };
  const variant = await prisma.premiumVariant.findUnique({ where: { id: order.variantId }, select: { productId: true } });
  if (!variant) return { ok: false, error: "Không tìm thấy sản phẩm của đơn." };
  const existing = await prisma.premiumReview.findUnique({
    where: { productId_userId: { productId: variant.productId, userId: reviewer.id } },
  });
  if (existing) return { ok: false, error: "Bạn đã đánh giá sản phẩm này rồi." };
  const product = await prisma.premiumProduct.findUnique({ where: { id: variant.productId }, select: { name: true } });
  await prisma.premiumReview.create({
    data: {
      productId: variant.productId,
      userId: reviewer.id,
      rating,
      content: String(input.comment || "").trim().slice(0, 1000) || "Đánh giá qua Discord",
    },
  });
  return { ok: true, productName: product?.name || "", orderId: order.id, orderCode: order.code };
}

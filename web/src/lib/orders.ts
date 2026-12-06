import { prisma } from "./db";
import { applyBalance, creditReferralCommission, clawbackReferralCommission } from "./wallet";
import { genCode, vnd, PREMIUM_ORDER_PREFIX } from "./format";
import { checkPromo, consumePromo, promoScopeForProduct } from "./promo";
import { getSettings, DEFAULT_SETTINGS } from "./settings";
import { notifyUser } from "./notify";
import { alertMother } from "./alerts";
import { assertNotRiskRestricted, evaluateUserRisk } from "./risk";
import {
  providerBuyProduct, findPremiumOrderInHistory, extractDelivery,
} from "./provider";
import { executeSubsavrPremiumOrder, pollSubsavrPremiumOrder } from "./subsavr-orders";
import { creditOrderRefund, refundableOf } from "./refund-ledger";
import { claimVariantStock, restoreVariantStock, variantSoldOut, OUT_OF_STOCK_ERROR, notifyStockCrossing } from "./variant-stock";
import { passDiscountFor, creditPassCashback, clawbackPassCashback } from "./pass";
import { flashDealForProduct, applyFlashAmount, consumeFlashQuota } from "./flash";
import { sendCustomerMail } from "./customer-mail";
import { moduleOn, moduleKeyForGroup, MODULE_LABEL } from "./modules";
import { parseCustomFieldDefs, sanitizeCustomData, missingRequiredFields } from "./custom-fields";
import { assertSubsavrDecorSellable } from "./subsavr-gate";
import type { PremiumOrder, PremiumProduct, PremiumVariant, User } from "@prisma/client";

/**
 * Engine đơn Premium (mua sản phẩm số): tạo đơn + trừ ví/kho + giao tự động
 * (kho AUTO_STOCK / API sản phẩm kiểu ThaTim) và đồng bộ trạng thái
 * đơn API từ nhà cung cấp. Phần đơn SMM đã gỡ khỏi web này (lệnh Tín
 * 2026-11-12 — web tách thành Digital Shop thuần, SMM làm web riêng); engine
 * SMM cũ còn trong git history.
 */
/** Mua premium: trừ tiền, nếu AUTO_STOCK đủ kho thì giao ngay */
export async function createPremiumOrder(input: {
  user: User;
  variantId: number;
  quantity: number;
  buyerInfo?: string;
  /** Dữ liệu TRƯỜNG TUỲ CHỈNH của gói khách đã điền (kênh bán thu
   *  ở form mua: trang chi tiết Premium web + giỏ web). Kênh bán
   *  CÓ thu trường (đường web) PHẢI truyền — kể cả {} khi khách
   *  bỏ trống — để lớp validate trường bắt buộc bên dưới chốt;
   *  kênh không thu (Discord/API/staff) để undefined: không chặn
   *  đơn, dữ liệu để trống như luật catalog (thu sau qua kênh
   *  hỗ trợ). */
  customData?: Record<string, string>;
  promoCode?: string;
  /** Kênh của mã giảm — mã kênh nào chỉ áp cho kênh đó (luật tách
   *  kênh 2026-11-20); mặc định WEB, bot truyền kênh của nó. */
  promoChannel?: "WEB" | "DISCORD" | "TELEGRAM";
  // Đã trả tiền NGOÀI ví (thanh toán trực tiếp ở giỏ — lib/purchase.ts):
  // transaction KHÔNG trừ số dư; mọi cơ chế còn lại (kho, promo,
  // referral, giao API) giữ nguyên như mua bằng ví.
  externalPaid?: { method: string; ref: string };
  // Khoá liên kết phiên thanh toán trực tiếp (tái-audit P2-01): chỉ
  // lib/purchase.ts đặt — ghi thẳng vào dòng đơn trong cùng transaction
  // tạo đơn để recovery nhận lại đúng đơn của đúng phiên/dòng.
  purchaseRef?: { paymentId: number; lineNo: number };
  // Trần tổng tiền ĐÃ THU của dòng (tái-audit P2-02): chỉ lib/purchase.ts
  // đặt (= phần tiền dòng đã thu). createPremiumOrder tự chốt: tổng thực
  // thi cuối cùng mà VƯỢT trần thì ném lỗi TRƯỚC mọi tác dụng phụ — hết
  // cửa sổ race giữa bước kiểm giá riêng và bước tạo đơn.
  maxTotal?: number;
  // QUÀ THÁNG của Pass (lib/pass.ts): đơn 0đ — không trừ ví, không tính
  // giảm Pass / cashback / hoa hồng (tổng chốt 0đ), nhưng vẫn đi ĐÚNG đường
  // kho + giao hàng như đơn thường. Chỉ actions/pass.ts được đặt cờ này.
  gift?: boolean;
}) {
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: input.variantId },
    include: { product: true },
  });
  if (!variant || !variant.active || !variant.product.active) throw new Error("Gói không tồn tại hoặc đã ngưng bán");
  // Cổng MODULE (luật module 2026-11-13, đợt 126): gói thuộc khu riêng
  // thì khu đó gác bằng công tắc riêng của khu; gói Premium thường do
  // module_premium gác như trước. Đây là lớp chặn MÁY CHỦ ở engine dùng
  // chung — mọi đường tạo đơn (web từng khu, giỏ, API v2, quà Pass) đều
  // qua đây nên không đường nào lọt khi module tương ứng đang tắt.
  const areaKey = moduleKeyForGroup(variant.providerGroup);
  if (areaKey) {
    if (!(await moduleOn(areaKey))) throw new Error(`Khu ${MODULE_LABEL[areaKey] || "sản phẩm"} đang tạm tắt`);
  } else if ((await getSettings()).module_premium === "0") {
    throw new Error("Mảng Premium đang tạm tắt");
  }
  // GĐ3: tài khoản rủi ro cao (chưa được duyệt lại) bị chặn mua Premium mới
  await assertNotRiskRestricted(input.user.id);
  // Cổng SỐ DƯ SUBSAVR fail-closed cho gói TRANG TRÍ (Tín bắt lỗi
  // 2026-12-05: nguồn hết tiền mà vẫn cho đặt đơn): engine dùng
  // chung này là đường tạo đơn còn lại ngoài 2 lõi Discord (API
  // v2, MCP, giỏ dashboard, settle thanh toán trực tiếp) — chặn
  // TẠI ĐÂY, trước mọi tác dụng phụ tiền/kho, bằng đúng cổng
  // lib/subsavr-gate mà lõi Discord dùng. Settle mà bị chặn thì
  // purchase.ts bồi hoàn phần tiền của dòng vào ví như mọi lỗi
  // tạo đơn khác (không kẹt tiền).
  if ((variant.providerGroup || "") === "subsavr") {
    await assertSubsavrDecorSellable(variant, input.quantity);
  }
  // Sản phẩm từng thuộc website con (tính năng đã gỡ): không bán trên web mẹ
  let maxQty = parseInt((await getSettings()).premium_max_qty) || Number(DEFAULT_SETTINGS.premium_max_qty);
  if (input.quantity < 1 || input.quantity > maxQty) throw new Error("Số lượng không hợp lệ");
  // Giới hạn số lượng mỗi đơn CỦA GÓI phía NCC (min_order_quantity /
  // max_order_quantity đã lưu ở gói) — chặn tại đây để khách nhận lỗi
  // rõ ràng thay vì lỗi NCC sau khi trừ tiền.
  if (variant.minOrderQty != null && input.quantity < variant.minOrderQty) throw new Error(`Số lượng tối thiểu cho gói này là ${variant.minOrderQty}`);
  if (variant.maxOrderQty != null && input.quantity > variant.maxOrderQty) throw new Error(`Số lượng tối đa cho gói này là ${variant.maxOrderQty}`);
  // Thông tin bàn giao tự do do kênh bán truyền thẳng (vd email/
  // ghi chú) — giữ nguyên như cũ.
  const buyerInfo = input.buyerInfo;
  // TRƯỜNG TUỲ CHỈNH CỦA GÓI — KHÔI PHỤC cho Premium web (Tín
  // lệnh 2026-12-04 20:32; đợt gỡ 2026-11-28 là của mô hình bán
  // cũ): định nghĩa nằm trên gói (PremiumVariant.customFields,
  // cùng lib/custom-fields với catalog bot). Đường web có thu
  // trường (input.customData !== undefined) thì sanitize về
  // ĐÚNG các trường đã định nghĩa + chặn tạo đơn khi thiếu
  // trường BẮT BUỘC — chốt ở engine dùng chung này để không
  // đường web nào lọt; kênh không thu thì bỏ qua như trên.
  const fieldDefs = parseCustomFieldDefs(variant.customFields);
  let customDataJson: string | null = null;
  if (fieldDefs.length > 0 && input.customData !== undefined) {
    const clean = sanitizeCustomData(fieldDefs, input.customData);
    const missing = missingRequiredFields(fieldDefs, clean);
    if (missing.length > 0) {
      throw new Error(`Thiếu thông tin bắt buộc: ${missing.map((m) => m.label).join(", ")} — điền vào mục Thông tin Order ở form mua rồi đặt lại nhé.`);
    }
    customDataJson = Object.keys(clean).length > 0 ? JSON.stringify(clean) : null;
  }
  // Kho theo gói (MANUAL/API): cờ chặn bán tay hoặc kho số lượng đã cạn ->
  // chốt chặn SỚM bằng lỗi hết hàng chuẩn, TRƯỚC mọi lần gọi provider. Phần
  // trừ kho nguyên tử nằm trong transaction tiền bên dưới (claimVariantStock).
  if (variantSoldOut(variant, variant.product.fulfillment)) throw new Error(OUT_OF_STOCK_ERROR);
  if (variant.product.fulfillment !== "AUTO_STOCK" && variant.stockQty != null && variant.stockQty < input.quantity) throw new Error(OUT_OF_STOCK_ERROR);

  let total = variant.price * input.quantity;
  // Flash Sale KHÔI PHỤC (Tín lệnh 2026-12-04, cùng lượt xoá Stock
  // Sale): chuỗi giá trở lại giá gói → FLASH → mã giảm giá → Pass
  // (web, inert). % áp trên giá gói theo TỪNG ĐƠN VỊ — khớp
  // computeCartPayable và mọi bề mặt hiển thị; lib/flash là điểm đọc
  // duy nhất (module gate + trần % + cửa sổ giờ chốt ở đó, ngoài
  // khung giờ = 0% — fail-closed, không mua ké được ngoài giờ).
  // GIỚI HẠN LƯỢT (2026-12-05): flashDealForProduct đã trừ sản phẩm
  // hết lượt khỏi đợt (giá về giá thường); lượt thật được TRỪ
  // nguyên tử trong transaction tạo đơn bên dưới (consumeFlashQuota)
  // — đua nhau ở lượt cuối thì transaction của đơn thua bị huỷ toàn
  // bộ, không tạo đơn giá sale vượt hạn mức.
  const flashDeal = await flashDealForProduct(variant.productId);
  const flashPct = flashDeal?.percent ?? 0;
  if (flashPct > 0) total = applyFlashAmount(variant.price, flashPct) * input.quantity;
  const commission = 0;
  const cost = variant.cost * input.quantity;

  // Mã giảm giá: tính trên tổng tiền của gói; PHẠM VI theo HỌ của
  // sản phẩm (mở rộng 2026-12-04): Trang trí (có providerId) kiểm
  // mã theo scope DECOR, còn lại PREMIUM — mã scope ALL áp cả hai.
  let promo: Awaited<ReturnType<typeof checkPromo>> = null;
  if (input.promoCode?.trim()) {
    promo = await checkPromo(input.promoCode, promoScopeForProduct(variant.product), total, input.promoChannel || "WEB");
    if (promo) total -= promo.discount;
  }

  // Pass (lib/pass.ts): giảm THÊM % trên tổng SAU mã giảm giá; đơn quà
  // tháng thì chốt thẳng 0đ và bỏ qua cả mã giảm giá lẫn giảm Pass/cashback.
  let passDiscount = 0;
  if (input.gift) {
    promo = null;
    total = 0;
  } else {
    passDiscount = await passDiscountFor(input.user.id, "PREMIUM", total);
    if (passDiscount > 0) total -= passDiscount;
  }

  // TÁI-AUDIT P2-02: chốt trần NGAY TẠI ĐÂY — sau khi `total` đã chốt
  // (giá gốc → mã giảm → Pass) và TRƯỚC mọi tác dụng phụ. Đơn
  // thanh toán trực tiếp không bao giờ được thực thi vượt phần đã thu.
  if (input.maxTotal != null && total > input.maxTotal) {
    throw new Error(`Giá gói đã tăng sau khi thanh toán (${vnd(input.maxTotal)} → ${vnd(total)})`);
  }

  // Đợt 111: ghi lại lần trừ kho của đơn này (before/after) để bắn cảnh báo
  // kho SAU khi transaction chốt — chỉ khi lần trừ vừa vượt mốc hết/sắp hết.
  let stockMove: { before: number; after: number } | null = null;
  const created = await prisma.$transaction(async (tx) => {
    // TÁI-AUDIT P2-02 (lớp trong transaction): đọc lại giá gốc của gói
    // BẰNG CHÍNH transaction sắp tạo đơn — giá đổi sau lần đọc đầu (kể cả
    // đổi đúng giữa chừng) thì huỷ toàn bộ transaction, không tạo đơn.
    if (input.maxTotal != null) {
      const fresh = await tx.premiumVariant.findUnique({ where: { id: variant.id }, select: { price: true, active: true } });
      if (!fresh || !fresh.active || fresh.price !== variant.price) {
        throw new Error("Giá gói đã thay đổi trong lúc đặt đơn");
      }
    }
    // Trừ kho số lượng NGUYÊN TỬ cùng transaction với tiền: thiếu kho -> ném
    // lỗi, cả tiền lẫn đơn rollback (không bán vượt, không trừ tiền oan).
    const move = await claimVariantStock(tx, variant, variant.product.fulfillment, input.quantity);
    if (move) stockMove = move;
    if (!input.externalPaid && !input.gift) {
      await applyBalance(tx, input.user.id, -total, "PREMIUM_ORDER", undefined, `Mua ${variant.product.name} — ${variant.name}`);
    }
    if (promo) await consumePromo(tx, promo.row.id);
    // Trừ lượt Flash Sale NGUYÊN TỬ cùng transaction tiền/kho: hết
    // lượt ngay tại đây (đơn khác vừa lấy lượt cuối) -> ném lỗi huỷ
    // TOÀN BỘ transaction — tiền không trừ, kho không claim, đơn
    // không sinh. Đơn quà Pass (0đ, không qua tầng giảm nào) không
    // giữ lượt sale.
    if (flashDeal && !input.gift) {
      const got = await consumeFlashQuota(tx, flashDeal.sale, variant.productId);
      if (!got) throw new Error("Flash Sale cho sản phẩm này vừa hết lượt — giá đã về giá thường, bạn đặt lại giúp shop nhé.");
    }
    const o = await tx.premiumOrder.create({
      data: {
        code: "TMP",
        userId: input.user.id,
        variantId: variant.id,
        quantity: input.quantity,
        total,
        promoCode: promo?.row.code,
        promoDiscount: promo?.discount || 0,
        passDiscount,
        flashSaleId: flashDeal && !input.gift ? flashDeal.sale.id : null,
        cost,
        // Đơn THỦ CÔNG (không kho, không API): tiền đã thu ngay trong
        // transaction này (trừ ví / externalPaid / quà 0đ) nên vào thẳng
        // PAID "Đã thanh toán" — admin giao tay khi chuyển trạng thái kèm
        // nội dung giao (lệnh Tín 2026-11-15). Đơn API ở PENDING chờ NCC.
        status: variant.product.fulfillment === "MANUAL" ? "PAID" : "PENDING",
        providerId: variant.product.providerId,
        commission,
        buyerInfo,
        customData: customDataJson,
        purchasePaymentId: input.purchaseRef?.paymentId,
        purchaseLineNo: input.purchaseRef?.lineNo,
        warrantyUntil: variant.warrantyDays
          ? new Date(Date.now() + variant.warrantyDays * 86400000)
          : null,
      },
    });
    const code = genCode(PREMIUM_ORDER_PREFIX, o.id);
    await tx.premiumOrder.update({ where: { id: o.id }, data: { code } });
    // Hoa hồng giới thiệu: tính trên giao dịch mua (kiểu thatim)
    await creditReferralCommission(tx, input.user.id, total, code);
    // Cashback Pass trên số tiền thực trả cuối cùng (đơn quà 0đ tự cho 0).
    await creditPassCashback(tx, input.user.id, "PREMIUM", total, code);

    // Giao tự động từ kho
    if (variant.product.fulfillment === "AUTO_STOCK") {
      const stocks = await tx.premiumStock.findMany({
        where: { variantId: variant.id, status: "AVAILABLE" },
        take: input.quantity,
        orderBy: { id: "asc" },
      });
      if (stocks.length >= input.quantity) {
        // Claim kèm điều kiện status AVAILABLE + đếm số dòng thật sự lấy được:
        // hai khách mua đồng thời cùng 1 tài khoản cuối cùng thì chỉ MỘT đơn
        // claim đủ — đơn còn lại trả kho về AVAILABLE và chờ giao tay.
        const claimed = await tx.premiumStock.updateMany({
          where: { id: { in: stocks.map((s) => s.id) }, status: "AVAILABLE" },
          data: { status: "SOLD", orderId: o.id },
        });
        if (claimed.count === stocks.length) {
          // Đợt 111: tồn AUTO_STOCK sau lần claim này = số dòng AVAILABLE còn
          // lại trong transaction; before = after + số vừa lấy.
          const remaining = await tx.premiumStock.count({ where: { variantId: variant.id, status: "AVAILABLE" } });
          stockMove = { before: remaining + stocks.length, after: remaining };
          const delivered = await tx.premiumOrder.update({
            where: { id: o.id },
            data: { status: "DELIVERED", deliveryData: stocks.map((s) => s.payload).join("\n---\n") },
          });
          return { ...delivered, code };
        }
        await tx.premiumStock.updateMany({
          where: { orderId: o.id, status: "SOLD" },
          data: { status: "AVAILABLE", orderId: null },
        });
      }
      // Thiếu kho -> để PENDING, admin giao tay (tiền vẫn giữ trong đơn, huỷ sẽ hoàn)
      await tx.premiumOrder.update({
        where: { id: o.id },
        data: { adminNote: "Kho tự động đang hết — cần giao tay" },
      });
    }
    return { ...o, code };
  });
  void alertMother("premium_order", `Đơn Premium mới ${created.code}`, `${input.user.username} mua ${variant.product.name} — ${variant.name} — ${vnd(created.total)}`);
  // Đợt 119: email cho khách — đơn vừa tạo (và đã giao ngay nếu kho tự động
  // giao trong cùng transaction). Lõi mail tự nuốt lỗi, không chặn đơn.
  void sendCustomerMail(input.user.id, "order_created", {
    order_code: created.code, product_name: variant.product.name, variant_name: variant.name,
    quantity: input.quantity, total: vnd(created.total),
  });
  if (created.status === "DELIVERED") {
    void sendCustomerMail(input.user.id, "order_delivered", {
      order_code: created.code, product_name: variant.product.name, variant_name: variant.name,
      delivery_content: created.deliveryData || "",
    });
  }
  // Đợt 111: cảnh báo kho nếu lần trừ của đơn này vừa vượt mốc (hết/sắp hết).
  const finalStockMove = stockMove as { before: number; after: number } | null;
  if (finalStockMove) void notifyStockCrossing({ productName: variant.product.name, variantName: variant.name, before: finalStockMove.before, after: finalStockMove.after });
  await notifyUser(input.user.id, "Đặt hàng Premium thành công", `Đơn ${created.code}: ${variant.product.name} — ${variant.name} × ${input.quantity} — ${input.gift ? "quà tháng của Pass (0đ)" : input.externalPaid ? `đã thanh toán trực tiếp qua ${input.externalPaid.method}` : `đã trừ ${vnd(created.total)}`}${created.status === "DELIVERED" ? " — đã giao tự động, xem nội dung trong đơn" : ""}`, "/dashboard/don-premium");
  // GĐ3: tính lại điểm rủi ro nền sau khi mua Premium — lỗi tính điểm không ảnh hưởng đơn
  void evaluateUserRisk(input.user.id);

  // Đấu API mua sản phẩm (kiểu ThaTim): bước hậu-commit tách riêng
  // thành runPremiumApiFulfillment để recovery gọi lại khi cần (P2-A).
  if (variant.product.fulfillment === "API") {
    return runPremiumApiFulfillment({ order: created, variant, user: input.user, quantity: input.quantity, buyerInfo, total });
  }
  return created;
}

/**
 * Bước giao hàng API SAU khi transaction tạo đơn đã chốt — tách khỏi
 * createPremiumOrder để recovery của thanh toán trực tiếp gọi lại đúng
 * bước này khi tiến trình chết giữa commit đơn và lời gọi nhà cung cấp
 * (tái-audit 0e15517 P2-A). Mọi hoàn tiền trong này tính trên `total`
 * của đơn; đơn thanh toán trực tiếp (externalPaid) cũng hoàn vào ví như
 * đường tạo đơn thường.
 */
export async function runPremiumApiFulfillment(args: {
  order: PremiumOrder;
  variant: PremiumVariant & { product: PremiumProduct };
  user: User;
  quantity: number;
  buyerInfo?: string;
  total: number;
}): Promise<PremiumOrder> {
  const { order, variant, user, quantity, buyerInfo, total } = args;
  const provider = variant.product.providerId
    ? await prisma.provider.findUnique({ where: { id: variant.product.providerId } })
    : null;
  // SubSavr (driver SUBSAVR): vật phẩm Discord — xem lib/subsavr-orders.
  if (provider?.driver === "SUBSAVR" && variant.providerItemId) {
    const ssOrder = await prisma.premiumOrder.findUnique({ where: { id: order.id } });
    if (ssOrder) {
      return executeSubsavrPremiumOrder({ order: ssOrder, variant, provider });
    }
  }
  if (!provider || !variant.product.providerProductId || !variant.providerCycle) {
    // Chưa cấu hình đủ mapping -> giữ đơn PENDING cho admin xử lý tay thay vì mất đơn
    await prisma.premiumOrder.update({
      where: { id: order.id },
      data: { adminNote: "Sản phẩm API chưa cấu hình đủ provider/chu kỳ — cần xử lý tay" },
    });
    return order;
  }
  // Claim nguyên tử TRƯỚC vòng mua (cùng khuôn claim của các driver): hai tiến
  // trình không bao giờ cùng mua cho một đơn. Dấu stdClaimAt + mã lưu tăng
  // dần theo từng đơn vị cho phép recovery (ensurePremiumOrderFulfillment)
  // phân biệt "chưa hề gửi" (không dấu, không mã — chạy lại an toàn) với
  // "đang bay dở" (có dấu, thiếu mã — KHÔNG mua lại vì ThaTim không có
  // khoá idempotency; gắn cờ đối soát tay).
  const claim = await prisma.premiumOrder.updateMany({
    where: { id: order.id, status: "PENDING", providerOrderId: null, providerRaw: null },
    data: { providerRaw: JSON.stringify({ stdClaimAt: new Date().toISOString() }) },
  });
  if (claim.count === 0) return (await prisma.premiumOrder.findUnique({ where: { id: order.id } })) || order;
  const codes: string[] = [];
  const deliveries: string[] = [];
  let failed = 0;
  for (let i = 0; i < quantity; i++) {
    try {
      const r = await providerBuyProduct(provider, variant.product.providerProductId, variant.providerCycle, buyerInfo || "");
      codes.push(r.orderCode);
      const d = extractDelivery(r.raw?.data || r.raw).delivery;
      if (d) deliveries.push(d);
      // FULL-AUDIT 3d1309c P2-07: ghi log là phụ — KHÔNG được nằm trong
      // phần try quyết định thành/bại của lượt mua. Trước bản này
      // apiLog.create lỗi sau khi provider ĐÃ nhận đơn vẫn rơi vào
      // catch -> failed++ -> hoàn tiền cho một đơn vị sẽ được giao
      // (giao hàng miễn phí). Log nay best-effort nuốt lỗi.
      await prisma.apiLog.create({ data: { kind: "provider_out", ref: order.code, detail: `buy product=${variant.product.providerProductId} cycle=${variant.providerCycle} -> ${r.orderCode}` } }).catch(() => {});
      // Lưu mã NGAY theo từng đơn vị: tiến trình chết giữa vòng thì
      // recovery đếm được phần đã mua qua providerOrderId, không mua lại.
      // Nuốt lỗi ghi ở đây — lần ghi chốt cuối vòng vẫn ghi đủ toàn bộ mã;
      // một lần ghi phụ lỗi không được biến đơn vị ĐÃ mua thành "thất bại".
      await prisma.premiumOrder.update({
        where: { id: order.id },
        data: { providerOrderId: codes.join(","), ...(deliveries.length ? { deliveryData: deliveries.join("\n---\n") } : {}) },
      }).catch(() => {});
    } catch (e: any) {
      failed++;
      // Log lỗi cũng best-effort: nó lỗi không được phá vỡ vòng mua.
      await prisma.apiLog.create({ data: { kind: "provider_out", ref: order.code, ok: false, detail: `buy failed: ${String(e?.message || e)}` } }).catch(() => {});
    }
  }
  if (codes.length === 0) {
    // Provider từ chối toàn bộ -> hoàn tiền đủ + trả kho số lượng đã trừ
    let credited = 0;
    await prisma.$transaction(async (tx) => {
      await restoreVariantStock(tx, variant.id, quantity);
      credited = await creditOrderRefund(tx, order, total, {
        reason: "Nhà cung cấp từ chối đơn premium — hoàn tiền",
        units: quantity,
      });
      await tx.premiumOrder.update({ where: { id: order.id }, data: { status: "REFUNDED" } });
    });
    await clawbackReferralCommission(user.id, credited, order.code);
    await clawbackPassCashback(user.id, credited, order.code);
    void sendCustomerMail(user.id, "order_refunded", {
      order_code: order.code, product_name: variant.product.name,
      refund_amount: vnd(total), balance: await balanceText(user.id),
    });
    return { ...order, status: "REFUNDED" as const };
  }
  if (failed > 0) {
    const refundAmt = Math.floor((total * failed) / quantity);
    let credited = 0;
    await prisma.$transaction(async (tx) => {
      await restoreVariantStock(tx, variant.id, failed);
      credited = await creditOrderRefund(tx, order, refundAmt, {
        reason: `Hoàn ${failed} đơn vị provider không nhận`,
        units: failed,
      });
    });
    await clawbackReferralCommission(user.id, credited, order.code);
    await clawbackPassCashback(user.id, credited, order.code);
    void sendCustomerMail(user.id, "order_refunded", {
      order_code: order.code, product_name: variant.product.name,
      refund_amount: vnd(refundAmt), balance: await balanceText(user.id),
    });
  }
  const updated = await prisma.premiumOrder.update({
    where: { id: order.id },
    data: {
      providerOrderId: codes.join(","),
      ...(deliveries.length === quantity
        ? { status: "DELIVERED", deliveryData: deliveries.join("\n---\n") }
        : {}),
      ...(failed > 0 ? { adminNote: `${failed}/${quantity} đơn vị bị provider từ chối — đã hoàn tiền phần đó` } : {}),
    },
  });
  if (updated.status === "DELIVERED") {
    void sendCustomerMail(user.id, "order_delivered", {
      order_code: order.code, product_name: variant.product.name, variant_name: variant.name,
      delivery_content: updated.deliveryData || "",
    });
  }
  return updated;
}


/* ===== TÁI-AUDIT 0e15517 P2-A: đối soát/tiếp tục giao hàng cho đơn API =====
 * createPremiumOrder chốt transaction tạo đơn TRƯỚC rồi mới gọi nhà cung
 * cấp. Tiến trình chết đúng cửa sổ đó để lại đơn PENDING chưa hề được gửi
 * đi. Recovery của thanh toán trực tiếp (lib/purchase.ts) nhận lại đơn
 * theo khoá và gọi hàm này để đưa bước giao hàng về trạng thái rõ ràng:
 *   - đã có mã NCC (providerOrderId)  -> chỉ ĐỐI SOÁT trạng thái (poll/sync);
 *   - có dấu claim nhưng chưa có mã    -> lượt thực thi trước chết giữa
 *     chừng: driver có khoá chống trùng (SubSavr client_ref) nên claim
 *     hết hạn lease thì gỡ claim (CAS) và thực thi lại an toàn; NCC chuẩn
 *     không có khoá idempotency nên KHÔNG mua lại — gắn cờ đối soát;
 *   - chưa dấu claim, chưa mã          -> chưa hề gửi: chạy đúng bước
 *     hậu-commit còn thiếu (runPremiumApiFulfillment).
 * Đơn không phải API hoặc không còn PENDING thì giữ nguyên. */
const FULFILL_CLAIM_STALE_MS = 10 * 60000; // cùng lease với PURCHASE_STALE_MS

function parseProviderRaw(raw: string | null): Record<string, any> | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    return j && typeof j === "object" ? j : null;
  } catch { return null; }
}

async function flagFulfillmentAmbiguous(order: PremiumOrder, why: string): Promise<PremiumOrder> {
  const note = `Giao hàng API chưa rõ trạng thái — ${why}; kiểm tra phía nhà cung cấp trước khi giao/hoàn tay`;
  if ((order.adminNote || "").includes("Giao hàng API chưa rõ trạng thái")) return order;
  const updated = await prisma.premiumOrder.update({
    where: { id: order.id },
    data: { adminNote: [order.adminNote, note].filter(Boolean).join(" · ").slice(0, 900) },
  });
  void alertMother("purchase_fulfill_ambiguous", `Đơn ${order.code} cần đối soát giao hàng`, note);
  return updated;
}

export async function ensurePremiumOrderFulfillment(orderId: number): Promise<PremiumOrder | null> {
  const order = await prisma.premiumOrder.findUnique({ where: { id: orderId } });
  if (!order || order.status !== "PENDING") return order;
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: order.variantId },
    include: { product: true },
  });
  if (!variant || variant.product.fulfillment !== "API") return order;
  const provider = variant.product.providerId
    ? await prisma.provider.findUnique({ where: { id: variant.product.providerId } })
    : null;

  // Đã có mã phía NCC = đã gửi thành công ít nhất một phần: chỉ đối soát.
  if (order.providerOrderId) {
    try {
      if (provider?.driver === "SUBSAVR") return await pollSubsavrPremiumOrder(order);
      if (provider) {
        const synced = await syncPremiumOrderStatus(order);
        if (synced) return synced;
      }
    } catch { /* lỗi đối soát không chặn nhận đơn — cron đồng bộ thử lại sau */ }
    return prisma.premiumOrder.findUnique({ where: { id: order.id } });
  }

  const raw = parseProviderRaw(order.providerRaw);
  const claimIso = raw?.ssClaimAt || raw?.stdClaimAt;
  if (claimIso) {
    const claimAt = new Date(claimIso).getTime();
    if (Number.isFinite(claimAt) && Date.now() - claimAt < FULFILL_CLAIM_STALE_MS) {
      return order; // claim còn tươi: một lượt thực thi khác có thể đang chạy
    }
    if (provider?.driver === "SUBSAVR" && variant.providerItemId) {
      // SubSavr: client_ref là khoá chống trùng phía NCC (tài liệu:
      // client_ref trùng trả lại đơn đầu) nên thực thi lại sau khi claim
      // hết hạn là an toàn.
      const reset = await prisma.premiumOrder.updateMany({
        where: { id: order.id, status: "PENDING", providerOrderId: null, providerRaw: order.providerRaw },
        data: { providerRaw: null },
      });
      if (reset.count === 0) return prisma.premiumOrder.findUnique({ where: { id: order.id } });
      await prisma.apiLog.create({ data: { kind: "provider_out", ref: order.code, detail: "SubSavr: thực thi lại sau claim hết hạn (recovery)" } }).catch(() => {});
      const user = await prisma.user.findUnique({ where: { id: order.userId } });
      if (!user) return order;
      const fresh = (await prisma.premiumOrder.findUnique({ where: { id: order.id } })) || order;
      return runPremiumApiFulfillment({ order: fresh, variant, user, quantity: order.quantity, buyerInfo: order.buyerInfo || undefined, total: order.total });
    }
    // NCC chuẩn (ThaTim) KHÔNG có khoá idempotency: đơn vị đang bay lúc
    // tiến trình chết có thể đã được NCC nhận mà chưa kịp lưu mã — mua lại
    // là mua trùng. Giữ PENDING, gắn cờ đối soát tay thay vì im lặng.
    return flagFulfillmentAmbiguous(order, "tiến trình trước chết giữa vòng mua phía NCC");
  }

  // Chưa dấu claim, chưa mã = chưa hề gửi NCC: chạy bước còn thiếu.
  const user = await prisma.user.findUnique({ where: { id: order.userId } });
  if (!user) return order;
  return runPremiumApiFulfillment({ order, variant, user, quantity: order.quantity, buyerInfo: order.buyerInfo || undefined, total: order.total });
}

/** Số dư ví hiện tại của khách dạng chữ cho biến thư ({{balance}}). */
async function balanceText(userId: number): Promise<string> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { balance: true } }).catch(() => null);
  return vnd(u?.balance ?? 0);
}

/** Đồng bộ đơn premium API từ provider (action=history) — cron + nút bấm admin.
 *  Bàn giao nằm ở trường "data" của mục history khi status = completed. */
export async function syncPremiumOrderStatus(order: PremiumOrder) {
  // FULL-AUDIT a75d260 P2-02: đơn đã REFUNDED/CANCELED là KẾT THÚC về
  // tài chính — đồng bộ không bao giờ được hồi sinh thành DELIVERED
  // (khách đã nhận tiền hoàn). Guard ở service layer, không dựa vào
  // việc UI có ẩn nút hay không.
  if (order.status === "REFUNDED" || order.status === "CANCELED") return order;
  if (!order.providerId || !order.providerOrderId) return order;
  const provider = await prisma.provider.findUnique({ where: { id: order.providerId } });
  if (!provider) return order;
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: order.variantId },
    include: { product: { select: { providerProductId: true, name: true } } },
  });
  const codes = order.providerOrderId.split(",").map((x) => x.trim()).filter(Boolean);
  const deliveries: string[] = [];
  let canceled = 0;
  let completedNoData = 0;
  let seen = 0;
  for (const code of codes) {
    const entry = await findPremiumOrderInHistory(provider, variant?.product.providerProductId || undefined, code);
    if (!entry) continue;
    seen++;
    const { delivery, status } = extractDelivery(entry);
    const st = (status || "").toLowerCase();
    if (delivery) deliveries.push(delivery);
    else if (st === "completed") completedNoData++;
    if (/cancel|refund|fail/.test(st)) canceled++;
  }
  // FULL-AUDIT a75d260 P2-01: chốt trạng thái tổng theo TỪNG đơn con.
  // Trước đây chỉ cần deliveries.length > 0 là DELIVERED cả đơn dù các
  // đơn con còn lại đang xử lý/không thấy/đã huỷ — cron chỉ poll
  // đơn chưa chốt nên phần chưa giao bị bỏ rơi vĩnh viễn.
  const totalCodes = codes.length;
  const allSeen = totalCodes > 0 && seen === totalCodes;
  const finishedOk = deliveries.length + completedNoData;
  const deliveredMail = async () => {
    if (order.status !== "DELIVERED" && order.status !== "COMPLETED") {
      void sendCustomerMail(order.userId, "order_delivered", {
        order_code: order.code, product_name: variant?.product.name || "", variant_name: variant?.name || "",
        delivery_content: deliveries.join("\n---\n"),
      });
    }
  };
  if (allSeen && canceled === 0 && finishedOk === totalCodes && deliveries.length === totalCodes) {
    // Mọi đơn con đều đã giao có nội dung -> DELIVERED.
    await prisma.premiumOrder.update({
      where: { id: order.id },
      data: { status: "DELIVERED", deliveryData: deliveries.join("\n---\n") },
    });
    await deliveredMail();
  } else if (allSeen && canceled === 0 && finishedOk === totalCodes && deliveries.length > 0) {
    // Mọi đơn con đều xong; một số completed nhưng không trả dữ liệu
    // bàn giao -> DELIVERED phần có nội dung + ghi chú đối soát phần
    // thiếu (không bỏ rơi như trước, cũng không kẹt chờ vô hạn).
    await prisma.premiumOrder.update({
      where: { id: order.id },
      data: {
        status: "DELIVERED", deliveryData: deliveries.join("\n---\n"),
        adminNote: [order.adminNote, `Đồng bộ NCC: ${completedNoData}/${totalCodes} đơn con completed nhưng không có dữ liệu bàn giao — đối soát tay`].filter(Boolean).join(" · "),
      },
    });
    await deliveredMail();
  } else if (allSeen && canceled === 0 && finishedOk === totalCodes) {
    // Provider báo hoàn thành nhưng chưa trả dữ liệu bàn giao -> đánh dấu hoàn thành, admin đối soát
    await prisma.premiumOrder.update({
      where: { id: order.id },
      data: { status: "COMPLETED", adminNote: [order.adminNote, "Provider báo completed nhưng chưa có dữ liệu bàn giao"].filter(Boolean).join(" · ") },
    });
    await deliveredMail();
  } else if (deliveries.length > 0 || (allSeen && canceled > 0 && finishedOk > 0)) {
    // HỖN HỢP: một phần đã giao/xong, phần còn lại đang chạy hoặc đã
    // huỷ. Trạng thái PARTIAL đã BỎ khỏi hệ (lệnh Tín 2026-11-29):
    //  - Chưa chốt hết: đơn GIỮ trạng thái chờ (PENDING; đơn cũ còn
    //    PARTIAL cũng chỉ cập nhật nội dung) + lưu phần đã giao vào
    //    deliveryData, cron poll tiếp đến khi mọi đơn con chốt.
    //  - Đã chốt hết (mọi con hoặc giao xong hoặc huỷ): DELIVERED
    //    với phần nội dung đã giao (không nội dung nào -> COMPLETED
    //    + ghi chú đối soát). Thấy đủ mà có đơn con huỷ thì hoàn
    //    phần huỷ theo quyền lợi luỹ kế qua sổ hoàn (khối dưới).
    const joined = deliveries.join("\n---\n");
    const allFinished = allSeen && finishedOk + canceled === totalCodes;
    if (allFinished) {
      const done = await prisma.premiumOrder.updateMany({
        where: { id: order.id, status: { in: ["PENDING", "PARTIAL"] } },
        data: joined
          ? {
              status: "DELIVERED", deliveryData: joined,
              ...(canceled > 0 ? { adminNote: [order.adminNote, `Đồng bộ NCC: ${canceled}/${totalCodes} đơn con bị huỷ — phần còn lại đã giao, phần huỷ hoàn theo sổ hoàn`].filter(Boolean).join(" · ") } : {}),
            }
          : {
              status: "COMPLETED",
              adminNote: [order.adminNote, `Đồng bộ NCC: ${finishedOk} đơn con completed không có dữ liệu bàn giao, ${canceled} đơn con huỷ — đối soát tay`].filter(Boolean).join(" · "),
            },
      });
      if (done.count === 1) await deliveredMail();
    } else if (joined) {
      // Báo admin đúng một lần: lần đầu nội dung giao dở dang được
      // lưu (deliveryData đang trống -> có nội dung). Các lượt sau
      // chỉ làm mới nội dung, trạng thái giữ nguyên chờ chốt hết.
      const claim = await prisma.premiumOrder.updateMany({
        where: { id: order.id, status: { in: ["PENDING", "PARTIAL"] }, deliveryData: null },
        data: { deliveryData: joined },
      });
      if (claim.count === 0) {
        await prisma.premiumOrder.updateMany({
          where: { id: order.id, status: { in: ["PENDING", "PARTIAL"] } },
          data: { deliveryData: joined },
        });
      }
      if (claim.count === 1) {
        await alertMother("purchase_fulfill_ambiguous", `Đơn NCC chuẩn giao chưa đủ: ${order.code}`, `Đơn ${order.code}: ${finishedOk}/${totalCodes} đơn con đã xong, ${canceled} huỷ, còn lại đang xử lý/không thấy. Đơn giữ trạng thái chờ giao, đã lưu phần nội dung giao được — cron đối soát tiếp.`).catch(() => {});
      }
    }
    if (allSeen && canceled > 0) {
      let partCredited = 0;
      await prisma.$transaction(async (tx) => {
        const fresh = await tx.premiumOrder.findUnique({ where: { id: order.id } });
        if (!fresh) return;
        const entitledAmt = Math.floor((fresh.total * canceled) / totalCodes);
        const deltaAmt = entitledAmt - (fresh.refundedAmount || 0);
        const deltaUnits = Math.max(0, canceled - (fresh.refundedUnits || 0));
        if (deltaAmt <= 0) return;
        // CAS trên chính refundedAmount: hai lượt đồng bộ chạy trùng
        // không cộng hai lần (mẫu mixed-status).
        const cas = await tx.premiumOrder.updateMany({
          where: { id: order.id, refundedAmount: fresh.refundedAmount },
          data: { refundedAmount: entitledAmt, refundedUnits: Math.max(canceled, fresh.refundedUnits || 0) },
        });
        if (cas.count === 0) return;
        if (deltaUnits > 0) await restoreVariantStock(tx, order.variantId, deltaUnits);
        const { applyBalance } = await import("./wallet");
        await applyBalance(tx, order.userId, deltaAmt, "REFUND", order.code, `Hoàn ${canceled} đơn con bị huỷ của đơn ${order.code}`);
        partCredited = deltaAmt;
      });
      if (partCredited > 0) {
        await clawbackReferralCommission(order.userId, partCredited, order.code);
        await clawbackPassCashback(order.userId, partCredited, order.code);
        void sendCustomerMail(order.userId, "order_refunded", {
          order_code: order.code, product_name: variant?.product.name || "",
          refund_amount: vnd(partCredited), balance: await balanceText(order.userId),
        });
      }
    }
  } else if (canceled === codes.length && codes.length > 0) {
    // Claim REFUNDED trong transaction trước khi cộng tiền — đồng bộ chạy trùng
    // với admin bấm huỷ tay thì chỉ một đường hoàn được tiền.
    let claimed = false;
    let syncCredited = 0;
    await prisma.$transaction(async (tx) => {
      const claim = await tx.premiumOrder.updateMany({
        where: { id: order.id, status: { in: ["PENDING", "PAID", "PARTIAL", "DELIVERED", "COMPLETED", "WARRANTY"] } },
        data: { status: "REFUNDED" },
      });
      if (claim.count === 0) return;
      claimed = true;
      // Đơn chưa giao (PENDING) bị huỷ -> trả kho phần đơn vị chưa hoàn/trả;
      // tiền qua sổ hoàn (P2-01): chỉ hoàn phần net chưa hoàn trước đó.
      const remainingUnits = order.status === "PENDING" || order.status === "PAID" ? Math.max(0, order.quantity - (order.refundedUnits || 0)) : 0;
      if (remainingUnits > 0) await restoreVariantStock(tx, order.variantId, remainingUnits);
      syncCredited = await creditOrderRefund(tx, order, refundableOf(order), {
        reason: "Nhà cung cấp huỷ đơn premium — hoàn tiền",
        units: remainingUnits,
      });
    });
    if (claimed && syncCredited > 0) {
      await clawbackReferralCommission(order.userId, syncCredited, order.code);
      await clawbackPassCashback(order.userId, syncCredited, order.code);
      void sendCustomerMail(order.userId, "order_refunded", {
        order_code: order.code, product_name: variant?.product.name || "",
        refund_amount: vnd(syncCredited), balance: await balanceText(order.userId),
      });
    }
  }
  return prisma.premiumOrder.findUnique({ where: { id: order.id } });
}

import { prisma } from "./db";
import { getSettings } from "./settings";
import { writeAudit } from "./audit";
import { discordMetaOf, saveDiscordMeta, getOrCreateDiscordUser, reissueDiscordSession } from "./discord-shop";
import { parsePurchaseData, settleBoltcoinPurchase, type DirectMethodId } from "./purchase";
import { createSepayIntentFromVnd, resolveSepayGateway, sepayDataOf } from "./sepay";
import { getDiscordBoltcoinConfig, BoltcoinCreateOrder, BoltcoinGetStatus } from "./boltcoin";
import { fxDepositRate } from "./rates";
import { genCode } from "./format";
import { discordMoneyText } from "./discord-money";

/**
 * ================================================================
 *  KHOÁ CỔNG THANH TOÁN KÊNH DISCORD (Phase C — Tín lệnh 2026-11-28)
 *
 *  Mỗi ĐƠN Discord chờ thanh toán và mỗi PHIẾU NẠP ví của kênh chỉ
 *  được chọn MỘT cổng: khách bấm chọn trước thì khoá cổng đó (lưu
 *  payChoice { gateway, intentId, expiresAt } trên discordMeta của
 *  đơn / providerData của phiếu nạp). Chọn lại cổng khác khi intent
 *  còn hạn -> bị chặn. Intent hết hạn + đơn/phiếu chưa được trả ->
 *  được chọn lại (claim mới ghi đè).
 *
 *  Claim là CAS trong transaction: đọc bản ghi -> kiểm tra choice
 *  hiện tại -> updateMany với điều kiện giá trị JSON CŨ còn nguyên;
 *  hai lượt bấm đồng thời chỉ một lượt thắng, lượt thua đọc lại và
 *  thấy cổng đã khoá.
 *
 *  Tiền về CỔNG KHÔNG ĐƯỢC CHỌN (khách quét QR cũ sau khi đã đổi
 *  cổng...): TUYỆT ĐỐI không giao đơn — ghi nhận CHỜ ĐỐI SOÁT
 *  (recordDiscordManualReview: cờ trên phiên/đơn + AuditLog) để
 *  admin xử lý tay. (Trước Phase I khoản này cộng vào ví Discord;
 *  ví ĐÃ BỎ theo lệnh Tín 2026-11-28 nên không cộng nữa.)
 *  Tiền về cổng ĐÃ CHỌN nhưng SAI SỐ TIỀN: không tự giao/không tự
 *  cộng — ghi cờ chờ xử lý tay + audit.
 *
 *  NHÃN KHÁCH (luật cứng của phase): cổng SEPAY hiển thị với khách
 *  là "QR ngân hàng", cổng BOLTCOIN là "Crypto". Tên kỹ thuật chỉ
 *  sống trong code/settings/admin/log.
 *  ================================================================
 */

export type PayGateway = "SEPAY" | "BOLTCOIN";

export const PAY_GATEWAY_LABEL: Record<PayGateway, string> = {
  SEPAY: "QR ngân hàng",
  BOLTCOIN: "Crypto",
};

export type PayChoice = { gateway: PayGateway; intentId: string; expiresAt: string };

const choiceAlive = (c?: PayChoice | null): boolean =>
  !!c && !!c.expiresAt && new Date(c.expiresAt).getTime() > Date.now();

/** Cổng nào của kênh Discord đang dùng được lúc này (đủ cấu hình). */
export async function discordGatewaysAvailable(): Promise<{ sepay: boolean; boltcoin: boolean }> {
  const s = await getSettings();
  const gw = await resolveSepayGateway("discord", s);
  const cfg = await getDiscordBoltcoinConfig();
  return {
    sepay: gw.enabled && !!gw.secret && !!gw.bank,
    boltcoin: cfg.enabled,
  };
}

/* ---------------- Claim nguyên tử ---------------- */

export type ClaimResult =
  | { ok: true; already?: boolean; choice: PayChoice }
  | { ok: false; locked?: PayChoice; reason: string };

/** Claim cổng cho một ĐƠN Discord (lưu trong discordMeta.payChoice). */
export async function claimOrderGateway(orderId: number, gateway: PayGateway, intentId: string, expiresAt: Date): Promise<ClaimResult> {
  const choice: PayChoice = { gateway, intentId, expiresAt: expiresAt.toISOString() };
  return prisma.$transaction(async (tx) => {
    const order = await tx.premiumOrder.findUnique({ where: { id: orderId }, select: { discordMeta: true, status: true } });
    if (!order) return { ok: false, reason: "not_found" } as ClaimResult;
    if (order.status !== "AWAITING_PAYMENT") return { ok: false, reason: "not_waiting" } as ClaimResult;
    const meta = discordMetaOf(order);
    const cur = meta.payChoice as PayChoice | undefined;
    if (choiceAlive(cur)) {
      if (cur!.gateway === gateway) return { ok: true, already: true, choice: cur! } as ClaimResult;
      return { ok: false, locked: cur!, reason: "locked" } as ClaimResult;
    }
    const nextMeta = JSON.stringify({ ...meta, payChoice: choice });
    const cas = await tx.premiumOrder.updateMany({
      where: { id: orderId, discordMeta: order.discordMeta },
      data: { discordMeta: nextMeta },
    });
    if (cas.count !== 1) {
      const again = await tx.premiumOrder.findUnique({ where: { id: orderId }, select: { discordMeta: true } });
      const cur2 = discordMetaOf(again || { discordMeta: null }).payChoice as PayChoice | undefined;
      return { ok: false, locked: cur2, reason: "locked" } as ClaimResult;
    }
    return { ok: true, choice } as ClaimResult;
  });
}

/**
 * @deprecated Phase I (bỏ ví Discord): không còn luồng nạp ví nào
 * gọi hàm này — giữ lại cho tương thích test lịch sử, KHÔNG nối lại
 * vào luồng sống.
 * Claim cổng cho một PHIẾU NẠP (lưu trong providerData.payChoice). */
export async function claimDepositGateway(depositId: number, gateway: PayGateway, intentId: string, expiresAt: Date): Promise<ClaimResult> {
  const choice: PayChoice = { gateway, intentId, expiresAt: expiresAt.toISOString() };
  return prisma.$transaction(async (tx) => {
    const dep = await tx.deposit.findUnique({ where: { id: depositId }, select: { providerData: true, status: true } });
    if (!dep) return { ok: false, reason: "not_found" } as ClaimResult;
    if (dep.status !== "PENDING") return { ok: false, reason: "not_pending" } as ClaimResult;
    const data = sepayDataOf(dep);
    const cur = data.payChoice as PayChoice | undefined;
    if (choiceAlive(cur)) {
      if (cur!.gateway === gateway) return { ok: true, already: true, choice: cur! } as ClaimResult;
      return { ok: false, locked: cur!, reason: "locked" } as ClaimResult;
    }
    const cas = await tx.deposit.updateMany({
      where: { id: depositId, providerData: dep.providerData },
      data: { providerData: JSON.stringify({ ...data, payChoice: choice }) },
    });
    if (cas.count !== 1) {
      const again = await tx.deposit.findUnique({ where: { id: depositId }, select: { providerData: true } });
      const cur2 = sepayDataOf(again || {}).payChoice as PayChoice | undefined;
      return { ok: false, locked: cur2, reason: "locked" } as ClaimResult;
    }
    return { ok: true, choice } as ClaimResult;
  });
}

/* ---------------- Chờ đối soát khi tiền về cổng không được chọn ---------------- */

/**
 * Ghi nhận một khoản tiền THẬT đã về nhưng KHÔNG được tự xử lý
 * (tiền về cổng không được chọn / phiên đã đóng / phiếu nạp ví cũ)
 * thành khoản CHỜ ĐỐI SOÁT cho admin xử lý tay — Phase I (bỏ ví
 * Discord): TUYỆT ĐỐI không cộng ví, không giao đơn, không tự hoàn.
 *
 * Dấu vết để admin thấy trong lịch sử thanh toán Mini App:
 *  - đơn liên quan: discordMeta.payManualReview;
 *  - phiên mua: providerData.manualReview;
 *  - phiếu nạp: providerData.manualReview + adminNote.
 * Cộng AuditLog action "discord.pay.manual_review" — ref duy nhất
 * theo (nguồn, mã giao dịch) chống ghi trùng khi webhook bắn lại
 * (tra audit theo ref trước khi ghi; lớp dedupe sau WebhookReceipt
 * ở tầng route).
 */
export async function recordDiscordManualReview(input: {
  userId: number;
  /** Số tiền thật đã về, VNĐ nguyên (tiền lõi GĐ3). */
  amountVnd: number;
  ref: string;
  note: string;
  orderId?: number;
  purchasePaymentId?: number;
  depositId?: number;
}): Promise<{ recorded: boolean }> {
  const dup = await prisma.auditLog
    .findFirst({ where: { action: "discord.pay.manual_review", detail: { contains: `ref=${input.ref}` } }, select: { id: true } })
    .catch(() => null);
  if (dup) return { recorded: false };
  if (input.orderId) {
    await saveDiscordMeta(input.orderId, { payManualReview: input.note }).catch(() => {});
  }
  if (input.purchasePaymentId) {
    const pp = await prisma.purchasePayment.findUnique({ where: { id: input.purchasePaymentId }, select: { providerData: true } });
    if (pp) {
      await prisma.purchasePayment.update({
        where: { id: input.purchasePaymentId },
        data: { providerData: JSON.stringify({ ...parsePurchaseData(pp as any), manualReview: input.note }) },
      }).catch(() => {});
    }
  }
  if (input.depositId) {
    const dep = await prisma.deposit.findUnique({ where: { id: input.depositId }, select: { providerData: true } });
    if (dep) {
      await prisma.deposit.update({
        where: { id: input.depositId },
        data: {
          adminNote: input.note.slice(0, 255),
          providerData: JSON.stringify({ ...sepayDataOf(dep), manualReview: input.note }),
        },
      }).catch(() => {});
    }
  }
  await writeAudit({
    actorId: null, actorName: "system:discord-pay", role: "SYSTEM",
    action: "discord.pay.manual_review",
    targetType: input.orderId ? "premiumOrder" : input.depositId ? "deposit" : "purchasePayment",
    targetId: input.orderId ?? input.depositId ?? input.purchasePaymentId ?? input.userId,
    detail: `${input.note} — ref=${input.ref}, số tiền ${input.amountVnd}đ, KHÔNG cộng ví (đã bỏ ví Discord), chờ admin đối soát tay`,
  }).catch(() => {});
  return { recorded: true };
}

/* ---------------- Chọn cổng cho đơn (bot) ---------------- */

export type ChooseGatewayResult =
  | { ok: true; already?: boolean; order: any; pp: any; payData: any }
  | { ok: false; locked?: PayChoice; reason: string; message: string };

/**
 * Bấm nút chọn cổng trên đơn Discord: claim khoá cổng -> tạo phiên
 * thanh toán đúng cổng (phát hành lại phiên như đổi cổng hiện tại).
 * Đã khoá cổng khác -> trả locked + nhãn khách của cổng đã khoá.
 * Đã khoá ĐÚNG cổng này -> trả lại phiên hiện tại (bấm lại vô hại).
 */
export async function chooseDiscordGateway(orderCode: string, gateway: PayGateway, discordId: string): Promise<ChooseGatewayResult> {
  const order = await prisma.premiumOrder.findUnique({ where: { code: orderCode } });
  if (!order || order.source !== "DISCORD") return { ok: false, reason: "not_found", message: "Không tìm thấy đơn." };
  if (order.discordUserId !== discordId) return { ok: false, reason: "not_owner", message: "Đơn này không phải của bạn." };
  if (order.status !== "AWAITING_PAYMENT") return { ok: false, reason: "not_waiting", message: "Đơn không còn ở trạng thái chờ thanh toán." };
  const avail = await discordGatewaysAvailable();
  if (gateway === "SEPAY" && !avail.sepay) return { ok: false, reason: "gateway_unavailable", message: "Cổng QR ngân hàng chưa khả dụng — báo admin web." };
  if (gateway === "BOLTCOIN" && !avail.boltcoin) return { ok: false, reason: "gateway_unavailable", message: "Cổng Crypto chưa khả dụng — báo admin web." };

  const meta = discordMetaOf(order);
  const cur = meta.payChoice as PayChoice | undefined;
  if (choiceAlive(cur)) {
    if (cur!.gateway !== gateway) {
      return { ok: false, locked: cur!, reason: "locked", message: `Đơn đã chọn thanh toán qua ${PAY_GATEWAY_LABEL[cur!.gateway]}.` };
    }
    // Bấm lại đúng cổng đã khoá: trả phiên hiện tại của đơn.
    const pp = order.purchasePaymentId ? await prisma.purchasePayment.findUnique({ where: { id: order.purchasePaymentId } }) : null;
    if (pp && pp.status === "PENDING") {
      return { ok: true, already: true, order, pp, payData: parsePurchaseData(pp) };
    }
    // Phiên đã chết (huỷ/hết hạn sớm) dù choice còn hạn -> phát hành lại bên dưới.
  }

  const bundle = await reissueDiscordSession(order, { method: gateway as DirectMethodId, promoCode: order.promoCode || "" });
  const claim = await claimOrderGateway(order.id, gateway, bundle.pp.code, new Date(bundle.pp.expiresAt));
  if (!claim.ok) {
    // Thua claim (lượt bấm song song đã khoá cổng khác): huỷ phiên
    // vừa tạo thừa + gỡ khoá phiên khỏi đơn nếu đơn còn trỏ vào nó.
    await prisma.purchasePayment.updateMany({ where: { id: bundle.pp.id, status: "PENDING" }, data: { status: "CANCELED" } }).catch(() => {});
    await prisma.premiumOrder.updateMany({ where: { id: order.id, purchasePaymentId: bundle.pp.id }, data: { purchasePaymentId: null } }).catch(() => {});
    const locked = claim.locked;
    return { ok: false, locked, reason: "locked", message: locked ? `Đơn đã chọn thanh toán qua ${PAY_GATEWAY_LABEL[locked.gateway]}.` : "Đơn đã được khoá cổng thanh toán." };
  }
  const fresh = await prisma.premiumOrder.findUnique({ where: { id: order.id } });
  return { ok: true, order: fresh, pp: bundle.pp, payData: bundle.payData };
}

/* ---------------- Settle Boltcoin (Crypto) kênh Discord ---------------- */

/** USDT -> VNĐ theo tỉ giá USDT trung tâm (chỉ dùng để GHI SỔ đối soát
 *  số USDT thật đã về ở cổng Crypto — quy đổi tại biên cổng, GĐ3). */
async function usdtToVnd(usdt: number): Promise<number> {
  const s = await getSettings();
  const rate = fxDepositRate(s, "USDT").rate;
  return rate > 0 ? Math.round(usdt * rate) : 0;
}

const boltcoinActualUsd = (payload: any): number | undefined =>
  [payload?.paidAmount, payload?.merchantNetAmount, payload?.actualReceivedAmount]
    .map((x) => (x === undefined || x === null || x === "" ? NaN : Number(x)))
    .find((x) => Number.isFinite(x) && x > 0);

/**
 * Xử lý MỘT sự kiện Boltcoin của KÊNH DISCORD (webhook
 * /api/webhooks/boltcoin/discord đã xác thực chữ ký bằng khoá riêng
 * của kênh + poll từ trạng thái phiếu nạp dùng chung hàm này).
 * Ba nhánh theo payChoice của đơn/phiếu mang externalOrderId:
 *  - ĐÚNG cổng đã chọn + đúng số tiền -> chốt như web (phiên mua:
 *    settleBoltcoinPurchase; phiếu nạp: cộng ví đúng 1 lần qua CAS).
 *  - ĐÚNG cổng + SAI số tiền -> KHÔNG giao/không cộng, ghi cờ chờ
 *    xử lý tay + audit.
 *  - Cổng KHÔNG được chọn (phiên/intent cũ của cổng này, đơn đã
 *    khoá cổng kia) -> cộng ví Discord, KHÔNG giao đơn.
 */
export async function settleDiscordBoltcoinEvent(payload: any): Promise<{ ok: boolean; reason: string }> {
  const externalOrderId = String(payload?.externalOrderId || "");
  if (!externalOrderId) return { ok: false, reason: "no_external_id" };
  const status = String(payload?.status || "").toUpperCase();

  /* ---- Phiên mua (đơn Discord) ---- */
  const pp = await prisma.purchasePayment.findUnique({ where: { providerRef: `BoltcoinDiscord:${externalOrderId}` } });
  if (pp) {
    if (pp.status === "EXECUTED") return { ok: true, reason: "already" };
    const data = parsePurchaseData(pp);
    if (status === "EXPIRED" || status === "FAILED") {
      await prisma.purchasePayment.updateMany({ where: { id: pp.id, status: "PENDING" }, data: { status: "EXPIRED" } });
      return { ok: true, reason: status.toLowerCase() };
    }
    if (status !== "CONFIRMED" && status !== "COMPLETED") return { ok: false, reason: "not_final" };
    // Phiên ĐÃ CHẾT (bị huỷ khi khách đổi cổng / phát hành lại): tiền
    // về intent cũ của cổng này trong khi đơn đã khoá cổng kia (hoặc
    // đã huỷ) -> ghi CHỜ ĐỐI SOÁT, KHÔNG thực thi phiên chết (settle
    // nó sẽ sinh đơn trùng), KHÔNG cộng ví (Phase I: ví đã bỏ).
    // Dedupe theo ref trong AuditLog discord.pay.manual_review.
    if (pp.status === "CANCELED" || pp.status === "FAILED") {
      const actualDead = boltcoinActualUsd(payload);
      const amountVnd = actualDead !== undefined ? await usdtToVnd(actualDead) : pp.amount;
      const r = await recordDiscordManualReview({
        userId: pp.userId, amountVnd, ref: `MISROUTE-${externalOrderId}`,
        note: `Tiền về phiên Crypto cũ ${externalOrderId} đã đóng — không giao đơn, chờ đối soát tay`,
        purchasePaymentId: pp.id,
      });
      return { ok: true, reason: r.recorded ? "nonchosen_manual_review" : "nonchosen_already_recorded" };
    }
    const order = await prisma.premiumOrder.findFirst({ where: { purchasePaymentId: pp.id, purchaseLineNo: 0 } });
    const choice = order ? (discordMetaOf(order).payChoice as PayChoice | undefined) : undefined;
    const actualUsd = boltcoinActualUsd(payload);
    // Cổng không được chọn: đơn đã khoá QR ngân hàng mà tiền crypto
    // vẫn về (intent cũ) -> ghi CHỜ ĐỐI SOÁT, tuyệt đối không giao
    // đơn, không cộng ví (Phase I: ví đã bỏ).
    if (order && choice && choice.gateway !== "BOLTCOIN") {
      const amountVnd = actualUsd !== undefined ? await usdtToVnd(actualUsd) : pp.amount;
      const r = await recordDiscordManualReview({
        userId: pp.userId, amountVnd, ref: `MISROUTE-${externalOrderId}`,
        note: `Tiền về cổng không được chọn cho đơn ${order.code} (đã khoá ${PAY_GATEWAY_LABEL[choice.gateway]}) — không giao đơn, chờ đối soát tay`,
        orderId: order.id, purchasePaymentId: pp.id,
      });
      await prisma.purchasePayment.updateMany({ where: { id: pp.id, status: "PENDING" }, data: { status: "FAILED" } });
      return { ok: true, reason: r.recorded ? "nonchosen_manual_review" : "nonchosen_already_recorded" };
    }
    // Cổng đã chọn: sai số tiền -> chờ xử lý tay.
    const expectedUsd = Number(data.cryptoAmount) > 0 ? Number(data.cryptoAmount) : (Number(data.rateVndPerUsd) > 0 ? pp.amount / Number(data.rateVndPerUsd) : NaN);
    if (actualUsd !== undefined && Math.abs(actualUsd - expectedUsd) > 0.01) {
      await prisma.purchasePayment.update({
        where: { id: pp.id },
        data: { providerData: JSON.stringify({ ...data, manualReview: `Crypto báo ${actualUsd} USDT, phiên cần ${expectedUsd} USDT — chờ xử lý tay`, boltcoinStatus: status }) },
      });
      if (order) await saveDiscordMeta(order.id, { payManualReview: `Crypto sai số tiền: nhận ${actualUsd} USDT, cần ${expectedUsd} USDT` });
      await writeAudit({
        actorId: null, actorName: "system:discord-pay", role: "SYSTEM",
        action: "discord.pay.amount_mismatch", targetType: "purchasePayment", targetId: pp.code,
        detail: `Đơn ${order?.code || "?"}: Crypto (cổng đã chọn) báo ${actualUsd} USDT khác số cần ${expectedUsd} USDT — không giao, chờ xử lý tay`,
      }).catch(() => {});
      return { ok: false, reason: "amount_mismatch" };
    }
    return settleBoltcoinPurchase(pp.id, payload);
  }

  /* ---- Phiếu nạp ví (Mini App) ---- */
  const dep = await prisma.deposit.findUnique({ where: { externalId: `BoltcoinDiscord:${externalOrderId}` } });
  if (dep) {
    const data = sepayDataOf(dep);
    if (status === "EXPIRED" || status === "FAILED") {
      await prisma.deposit.updateMany({
        where: { id: dep.id, status: "PENDING" },
        data: { status: "REJECTED", adminNote: `Crypto: ${status === "EXPIRED" ? "hết hạn thanh toán" : "giao dịch thất bại"}` },
      });
      return { ok: true, reason: status.toLowerCase() };
    }
    if (status !== "CONFIRMED" && status !== "COMPLETED") return { ok: false, reason: "not_final" };
    if (dep.status === "APPROVED") return { ok: true, reason: "already" };
    if (dep.status !== "PENDING") return { ok: false, reason: "not_pending" };
    const actualUsd = boltcoinActualUsd(payload);
    const expectedUsd = Number(data.cryptoAmount) > 0 ? Number(data.cryptoAmount) : (dep.usdCents != null ? dep.usdCents / 100 : NaN);
    if (actualUsd !== undefined && Number.isFinite(expectedUsd) && Math.abs(actualUsd - expectedUsd) > 0.01) {
      await prisma.deposit.update({
        where: { id: dep.id },
        data: { adminNote: `Crypto sai số tiền: nhận ${actualUsd} USDT, phiếu cần ${expectedUsd} USDT — chờ xử lý tay` },
      });
      await writeAudit({
        actorId: null, actorName: "system:discord-pay", role: "SYSTEM",
        action: "discord.pay.amount_mismatch", targetType: "deposit", targetId: dep.code,
        detail: `Phiếu nạp ${dep.code}: Crypto báo ${actualUsd} USDT khác số cần ${expectedUsd} USDT — không cộng ví, chờ xử lý tay`,
      }).catch(() => {});
      return { ok: false, reason: "amount_mismatch" };
    }
    // (Phiếu MUA PASS đã gỡ cùng hệ thống Pass — Tín lệnh 2026-11-28;
    // phiếu Deposit phía Discord nay chỉ còn loại nạp ví cũ bên dưới.)
    // Phiếu NẠP VÍ cũ (từ trước khi bỏ ví): tiền đã về thật nhưng
    // ví không còn — KHÔNG cộng, giữ phiếu PENDING + ghi chờ đối
    // soát để admin xử lý tay (hoàn ngoài hệ thống hoặc áp tay).
    const r = await recordDiscordManualReview({
      userId: dep.userId, amountVnd: dep.amount, ref: `DEPOSIT-${externalOrderId}`,
      note: `Tiền về phiếu nạp ${dep.code} sau khi shop bỏ ví Discord — không cộng ví, chờ đối soát tay`,
      depositId: dep.id,
    });
    return { ok: true, reason: r.recorded ? "deposit_manual_review" : "deposit_already_recorded" };
  }

  return { ok: false, reason: "not_found" };
}

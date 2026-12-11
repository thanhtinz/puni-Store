import { prisma } from "@/lib/db";
import { applyBalance } from "@/lib/wallet";
import { calcBonus, bonusTiersFor } from "@/lib/settings";
import { genCode, vnd } from "@/lib/format";
import { sepayDataOf, sepaySurfaceOf, type SepaySurface } from "@/lib/sepay";

/**
 * Xử lý MỘT giao dịch tiền ĐẾN của SePay — đường dùng chung DUY NHẤT cho
 * cả webhook (route /api/webhooks/sepay, sau khi đã xác thực) và đối
 * soát tự động qua API giao dịch (lib/sepay-recon.ts kéo các giao dịch
 * webhook_success=0 về chạy qua đây). Tách khỏi route 2026-11-19 khi
 * thêm đối soát: hai đường vào, một bộ quy tắc khớp lệnh + cộng tiền,
 * cùng lớp chống trùng (claim WebhookReceipt theo txId + CAS chốt lệnh).
 *
 * Mô hình: lệnh nạp CHỐT KHOÁ (lib/sepay.ts) — chỉ cộng khi giao dịch
 * KHỚP một lệnh đang chờ (đúng khách qua nội dung chứa mã nạp + đúng số
 * VNĐ của lệnh), cộng đúng số VNĐ ĐÃ KHOÁ, đúng một lần. Không khớp ->
 * ghi phiên PENDING chưa khớp để admin đối soát/duyệt tay. Nội dung
 * chứa mã phiên MUAxxxxxx -> rẽ nhánh PurchasePayment trước cả nhánh nạp.
 *
 * Trả { status, body } để route bọc thành NextResponse; status 500 chỉ
 * ở nhánh lỗi tạm thời khi settle phiên mua (để SePay gửi lại; đường
 * đối soát gặp 500 thì dừng vòng và không đẩy con trỏ qua giao dịch đó).
 */
export type SepayTxInput = {
  content: string;
  amountVnd: number;
  txId: string;
  gateway: string; // tên kênh ngân hàng phía SePay (vd Vietcombank/MoMo) — chỉ để ghi sổ
  transferType: string;
  /** Cổng bề mặt mà giao dịch này thuộc về (tách kênh 2026-11-20):
   *  webhook/đối soát của cổng nào chỉ chốt phiên của cổng đó —
   *  "main" (web), "discord" (bot Discord), "telegram" (bot
   *  Telegram). Mặc định "main" cho các đường gọi cũ. */
  surface?: SepaySurface;
};

// Lease của claim receipt PUR:<txId> (full-audit 3d1309c P2-03): claim
// quá 10 phút mà phiên mua chưa chốt được coi là MỒ CÔI (process bị kill
// sau khi tạo receipt, trước settle — catch nhả receipt không chạy được
// khi bị kill) và được một lượt retry tiếp quản bằng CAS. Cùng họ lease
// 10 phút với PURCHASE_STALE_MS của lib/purchase.
const PURCHASE_RECEIPT_LEASE_MS = 10 * 60 * 1000;

export async function processSepayTransaction(
  input: SepayTxInput,
  settings: Record<string, string>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const content: string = input.content || "";
  const amountVnd: number = Math.floor(Number(input.amountVnd || 0));
  const txId: string = String(input.txId || "");
  const gateway: string = String(input.gateway || "");
  const surface: SepaySurface = input.surface === "discord" ? "discord" : input.surface === "telegram" ? "telegram" : "main";
  const isMomo = /momo/i.test(gateway); // cả ngân hàng và MoMo đều đối soát qua SePay, chỉ khác kênh ghi sổ
  const type: string = String(input.transferType || "in");
  if (type !== "in" || !amountVnd || amountVnd <= 0) return { status: 200, body: { success: true, skipped: "not a credit" } };
  // Bắt buộc có id giao dịch: chống cộng trùng dựa vào nó (claim nguyên tử bên dưới)
  if (!txId) return { status: 200, body: { success: true, skipped: "missing tx id" } };

  // Công tắc theo CỔNG: cổng chung tắt khi sepay_enabled=0 (mặc định
  // bật); cổng Discord chỉ mở khi admin bật tường minh
  // discord_pay_enabled=1 trong Cấu hình bot Discord.
  const surfaceEnabled = surface === "discord" ? settings.discord_pay_enabled === "1" : surface === "telegram" ? settings.telegram_pay_enabled === "1" : settings.sepay_enabled !== "0";
  if (!surfaceEnabled) {
    await prisma.apiLog.create({ data: { kind: "webhook", ref: txId, ok: false, detail: `Cổng ${surface} đang tắt — bỏ qua. content=${content} amount=${amountVnd}` } }).catch(() => {});
    return { status: 200, body: { success: true, skipped: "sepay disabled" } };
  }
  // GĐ3: tiền lõi là VNĐ nguyên — webhook không còn quy đổi ở bất kỳ
  // nhánh nào (lệnh/phiên khoá đúng số VNĐ; tiền về bao nhiêu ghi bấy
  // nhiêu). Quy đổi ngoại tệ chỉ còn ở cổng Boltcoin (USDT).

  // Thanh toán TRỰC TIẾP mua giỏ hàng (khôi phục 2026-11-15): nội dung
  // chứa mã phiên MUAxxxxxx -> xử lý như một PurchasePayment (thực thi
  // đơn), KHÔNG cộng ví như nạp thường. Tra phiên ở MỌI trạng thái:
  // webhook bắn TRÙNG sau khi phiên đã EXECUTED vẫn phải bị chặn tại
  // đây (claim PUR:<txId>), tuyệt đối không rơi xuống nhánh khớp mã
  // nạp ví bên dưới.
  {
    const normP = content.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const windows9 = new Set<string>();
    for (let i = 0; i + 9 <= normP.length; i++) windows9.add(normP.slice(i, i + 9));
    const purchases = windows9.size ? await prisma.purchasePayment.findMany({
      where: { code: { in: Array.from(windows9) } },
      select: { id: true, code: true, status: true, method: true, amount: true, providerData: true, userId: true },
    }) : [];
    const hit = purchases.find((p) => normP.includes(p.code.toUpperCase()));
    if (hit) {
      const receiptRef = `PUR:${txId}`;
      let claimed = false;
      try {
        await prisma.webhookReceipt.create({ data: { ref: receiptRef } });
        claimed = true;
      } catch {
        // Trùng claim: hoặc lượt gốc còn đang chạy (claim tươi -> chặn
        // như cũ), hoặc claim MỒ CÔI quá lease + phiên chưa chốt -> CAS
        // làm mới createdAt để tiếp quản; chỉ một lượt retry thắng CAS.
        const oldReceipt = await prisma.webhookReceipt.findUnique({ where: { ref: receiptRef } });
        const settleable = hit.status === "PENDING" || hit.status === "EXPIRED" || hit.status === "PROCESSING";
        if (oldReceipt && settleable && Date.now() - oldReceipt.createdAt.getTime() > PURCHASE_RECEIPT_LEASE_MS) {
          const cas = await prisma.webhookReceipt.updateMany({
            where: { ref: receiptRef, createdAt: oldReceipt.createdAt },
            data: { createdAt: new Date() },
          });
          if (cas.count === 1) {
            claimed = true;
            await prisma.apiLog.create({ data: { kind: "webhook", ref: txId, ok: true, detail: `purchase=${hit.code} tiếp quản receipt mồ côi (claim cũ ${Math.round((Date.now() - oldReceipt.createdAt.getTime()) / 60000)} phút)` } }).catch(() => {});
          }
        }
      }
      if (!claimed) {
        return { status: 200, body: { success: true, skipped: "duplicate purchase tx" } };
      }
      // PROCESSING cũng phải tới được settle: settle tự phân biệt "đang
      // chạy khoẻ" (trả processing, không đụng vào) với "kẹt quá lease"
      // (tiếp quản chạy tiếp) — chặn ở đây thì phiên chết giữa chừng
      // không bao giờ được SePay retry cứu. Chỉ trạng thái đã CHỐT
      // (EXECUTED/FAILED/CANCELED) mới dừng tại đây.
      if (hit.status !== "PENDING" && hit.status !== "EXPIRED" && hit.status !== "PROCESSING") {
        return { status: 200, body: { success: true, skipped: "purchase already settled" } };
      }
      // Chỉ phiên SePay chốt khoá mới chốt qua webhook ngân hàng; phiên
      // cổng khác bị ghi nhầm mã MUA vào nội dung CK thì ghi log bỏ qua
      // (đã claim ở trên để không rơi xuống nhánh nạp ví).
      const pd = sepayDataOf(hit);
      const expected = Number(pd.vndAmount) || 0;
      if (hit.method !== "SEPAY" || !(expected > 0)) {
        // Phase C/I — kênh Discord: nội dung mang mã phiên CRYPTO
        // (BOLTCOIN) nhưng tiền lại về QR ngân hàng = tiền về cổng
        // KHÔNG được chọn (intent cũ sau khi đơn đã khoá cổng này,
        // hoặc ngược lại) -> ghi CHỜ ĐỐI SOÁT theo số VNĐ thực nhận
        // quy đổi tỉ giá hiện tại, TUYỆT ĐỐI không giao đơn, KHÔNG
        // cộng ví (Phase I: ví đã bỏ). Claim PUR:<txId> ở trên bảo
        // đảm ghi đúng 1 lần.
        if (surface === "discord" && hit.method === "BOLTCOIN" && (hit.status as string) !== "EXECUTED") {
          const linked = await prisma.premiumOrder.findFirst({ where: { purchasePaymentId: hit.id, purchaseLineNo: 0 }, select: { id: true, code: true } });
          const { recordDiscordManualReview } = await import("@/lib/discord-pay-choice");
          const r = await recordDiscordManualReview({
            userId: hit.userId, amountVnd, ref: `MISROUTE-SEPAY-${txId}`,
            note: `Tiền về cổng không được chọn cho đơn ${linked?.code || hit.code} (về QR ngân hàng, phiên thuộc Crypto) — không giao đơn, chờ đối soát tay`,
            orderId: linked?.id, purchasePaymentId: hit.id,
          });
          await prisma.apiLog.create({ data: { kind: "webhook", ref: txId, ok: r.recorded, detail: `purchase=${hit.code} tiền về cổng không được chọn -> chờ đối soát ${amountVnd}đ (${r.recorded ? "đã ghi" : "đã ghi trước đó"})` } }).catch(() => {});
          return { status: 200, body: { success: true, skipped: "nonchosen gateway — manual review" } };
        }
        await prisma.apiLog.create({ data: { kind: "webhook", ref: txId, ok: false, detail: `purchase=${hit.code} không phải phiên SePay chốt khoá — bỏ qua` } }).catch(() => {});
        return { status: 200, body: { success: true, skipped: "purchase not sepay" } };
      }
      // TÁCH CỔNG: phiên thuộc cổng nào chỉ được chốt bởi webhook/đối
      // soát của cổng đó. Tiền về nhầm cổng (khách chuyển vào tài
      // khoản của cổng kia nhưng ghi mã phiên của cổng này) -> đã
      // claim ở trên để không rơi xuống nhánh nạp ví; ghi log chờ
      // admin đối soát tay, KHÔNG tự chốt chéo cổng.
      if (sepaySurfaceOf(hit) !== surface) {
        await prisma.apiLog.create({ data: { kind: "webhook", ref: txId, ok: false, detail: `purchase=${hit.code} thuộc cổng ${sepaySurfaceOf(hit)} nhưng tiền về cổng ${surface} — bỏ qua, chờ đối soát tay` } }).catch(() => {});
        return { status: 200, body: { success: true, skipped: "purchase other gateway" } };
      }
      // Phase C — đơn Discord ĐÃ KHOÁ cổng QR ngân hàng (payChoice
      // = SEPAY): số tiền về KHÁC số VNĐ đã khoá = sai số tiền ở
      // cổng đã chọn -> KHÔNG tự giao, KHÔNG nhận một phần như
      // luồng cũ; ghi cờ chờ xử lý tay trên phiên + đơn + audit rồi
      // dừng. Đơn cũ không có payChoice giữ nguyên hành vi nhận
      // một phần bên dưới.
      if (surface === "discord") {
        const linked = await prisma.premiumOrder.findFirst({ where: { purchasePaymentId: hit.id, purchaseLineNo: 0 } });
        const { discordMetaOf, saveDiscordMeta } = await import("@/lib/discord-shop");
        const choice = linked ? discordMetaOf(linked).payChoice : undefined;
        if (linked && choice?.gateway === "SEPAY" && amountVnd !== expected) {
          await prisma.purchasePayment.update({
            where: { id: hit.id },
            data: { providerData: JSON.stringify({ ...pd, manualReview: `QR ngân hàng báo ${amountVnd}đ, phiên cần ${expected}đ — chờ xử lý tay` }) },
          }).catch(() => {});
          await saveDiscordMeta(linked.id, { payManualReview: `QR ngân hàng sai số tiền: nhận ${amountVnd}đ, cần ${expected}đ` }).catch(() => {});
          const { writeAudit } = await import("@/lib/audit");
          await writeAudit({
            actorId: null, actorName: "system:discord-pay", role: "SYSTEM",
            action: "discord.pay.amount_mismatch", targetType: "purchasePayment", targetId: hit.code,
            detail: `Đơn ${linked.code}: QR ngân hàng (cổng đã chọn) báo ${amountVnd}đ khác số cần ${expected}đ — không giao, chờ xử lý tay`,
          }).catch(() => {});
          await prisma.apiLog.create({ data: { kind: "webhook", ref: txId, ok: false, detail: `purchase=${hit.code} sai số tiền ở cổng đã chọn (về ${amountVnd}, cần ${expected}) — chờ xử lý tay` } }).catch(() => {});
          return { status: 200, body: { success: true, skipped: "amount mismatch — manual review" } };
        }
      }
      // GĐ3: phiên khoá đúng số VNĐ phải thu (pd.vndAmount = pp.amount)
      // và tiền lõi là VNĐ — số đã nhận cho settle = ĐÚNG số VNĐ vừa về:
      // chuyển dư -> settle thấy received > amount và hoàn phần dư vào
      // ví; chuyển thiếu -> ghi nhận phần đã nhận, giữ phiên chờ chuyển
      // tiếp (finalIfUnderpaid "wait").
      const paidVnd = amountVnd;
      let r;
      try {
        const { settlePurchasePayment } = await import("@/lib/purchase");
        r = await settlePurchasePayment(hit.id, { paidVnd, paidTxRef: txId, finalIfUnderpaid: "wait" });
      } catch (e) {
        // Lỗi TẠM THỜI lúc thực thi (DB timeout, lỗi hạ tầng) không được
        // giữ claim — NHẢ receipt + trả 500 để SePay gửi lại cùng txId
        // và settlement chạy lại từ đầu (full-audit đợt 2 P2-01).
        await prisma.webhookReceipt.delete({ where: { ref: receiptRef } }).catch(() => {});
        await prisma.apiLog.create({ data: { kind: "webhook", ref: txId, ok: false, detail: `purchase=${hit.code} settle lỗi tạm thời: ${String((e as any)?.message || e).slice(0, 160)}` } }).catch(() => {});
        return { status: 500, body: { success: false, error: "temporary failure, retry" } };
      }
      await prisma.apiLog.create({ data: { kind: "webhook", ref: txId, ok: r.ok, detail: `purchase=${hit.code} vnd=${amountVnd} -> ${r.reason}` } });
      // Cổng Discord: báo thanh toán lên kênh Discord (chỉ khi settle
      // THẬT SỰ xong — r.ok; thông báo là phụ, lỗi không ảnh hưởng kết quả).
      if (surface === "discord" && r.ok) {
        const { notifyDiscordPayment } = await import("@/lib/discord-notify");
        void notifyDiscordPayment({ kind: "purchase", userId: hit.userId, amountVnd, code: hit.code, settings });
      }
      return { status: 200, body: { success: true, purchase: hit.code, result: r.reason } };
    }
  }

  // Tìm mã nạp trong nội dung bằng truy vấn theo index: sinh mọi cửa sổ 6 ký tự
  // của nội dung đã chuẩn hoá rồi tra depositCode trong số đó (không nạp toàn bộ user vào RAM)
  const norm = content.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const windows = new Set<string>();
  for (let i = 0; i + 6 <= norm.length; i++) windows.add(norm.slice(i, i + 6));
  const candidates = await prisma.user.findMany({
    where: { depositCode: { in: Array.from(windows) } },
    select: { id: true, depositCode: true },
  });
  const matched = candidates.find((u) => norm.includes(u.depositCode.toUpperCase()));
  if (!matched) {
    await prisma.apiLog.create({ data: { kind: "webhook", ref: txId, ok: false, detail: `Không khớp mã nạp. content=${content} amount=${amountVnd}` } });
    return { status: 200, body: { success: true, skipped: "user not matched" } };
  }

  // LỆNH ĐANG CHỜ của khách này: khớp khi lệnh là lệnh SePay (sepayIntent)
  // và số VNĐ đã khoá bằng đúng số tiền vừa về. Lấy lệnh MỚI NHẤT trước.
  const pendings = await prisma.deposit.findMany({
    where: { userId: matched.id, method: "BANK", status: "PENDING" },
    orderBy: { id: "desc" },
    take: 20,
  });
  const intent = pendings.find((d) => {
    const pd = sepayDataOf(d);
    // TÁCH CỔNG: chỉ khớp lệnh nạp CỦA CỔNG NÀY (dấu "gw" trong
    // providerData; lệnh cũ không có dấu = cổng main).
    return pd.sepayIntent === true && Number(pd.vndAmount) === amountVnd && sepaySurfaceOf(d) === surface;
  });

  let dep;
  try {
    dep = await prisma.$transaction(async (tx) => {
      // Claim giao dịch TRƯỚC trong cùng transaction: ref unique -> webhook trùng
      // (dù đến đồng thời) sẽ văng lỗi và bị bỏ qua, không cộng tiền lần hai.
      await tx.webhookReceipt.create({ data: { ref: txId } });
      // Phase I — bề mặt DISCORD: ví đã bỏ nên nhánh nạp ví dưới đây
      // KHÔNG áp cho cổng Discord nữa. Phiếu khớp lệnh của cổng này
      // (chỉ còn phiếu nạp ví CŨ còn treo — phiếu mua Pass đã gỡ cùng
      // hệ thống Pass 2026-11-28): tiền đã về thật nhưng KHÔNG cộng
      // ví — giữ PENDING, đóng dấu chờ đối soát cho admin.
      if (surface === "discord" && intent) {
        const pdI = sepayDataOf(intent);
        await tx.deposit.update({
          where: { id: intent.id },
          data: {
            adminNote: "Tiền đã về sau khi shop bỏ ví Discord — chờ đối soát tay (không cộng ví)",
            providerData: JSON.stringify({ ...pdI, walletRetired: true, paidVnd: amountVnd, paidTxId: txId, manualReview: "Tiền đã về phiếu nạp ví cũ — chờ đối soát tay" }),
          },
        });
        return { code: intent.code, creditedVnd: 0, bonus: 0, matchedIntent: true as const, discordReview: true as const };
      }
      if (intent) {
        // Chốt lệnh bằng CAS theo trạng thái: chỉ lượt nào chuyển được
        // PENDING -> APPROVED mới cộng tiền (hai giao dịch khác nhau cùng
        // khớp một lệnh thì lượt sau rơi xuống nhánh chưa khớp).
        const locked = intent.amount;
        const bonus = calcBonus(locked, bonusTiersFor(null, false, settings.deposit_bonus_tiers));
        const pd = sepayDataOf(intent);
        const cas = await tx.deposit.updateMany({
          where: { id: intent.id, status: "PENDING" },
          data: { status: "APPROVED", bonus, providerData: JSON.stringify({ ...pd, gateway: gateway || "sepay", txId, paidVnd: amountVnd }) },
        });
        if (cas.count === 1) {
          await applyBalance(tx, matched.id, locked, "DEPOSIT", intent.code, isMomo ? "Nạp tiền tự động qua SePay (MoMo)" : "Nạp tiền tự động qua SePay");
          if (bonus > 0) await applyBalance(tx, matched.id, bonus, "BONUS", intent.code, "Thưởng nạp tiền");
          return { code: intent.code, creditedVnd: locked, bonus, matchedIntent: true as const };
        }
      }
      // Không khớp lệnh nào (hoặc lệnh đã bị chốt bởi giao dịch khác):
      // KHÔNG tự cộng — ghi một phiên PENDING chưa khớp với amount =
      // ĐÚNG số VNĐ thật đã về để admin đối soát và duyệt tay (duyệt =
      // cộng đúng số đó).
      const d = await tx.deposit.create({
        data: {
          code: "TMP", userId: matched.id, method: isMomo ? "MOMO" : "BANK", amount: amountVnd, bonus: 0, status: "PENDING", content, auto: true,
          usdCents: null,
          adminNote: "SePay: giao dịch chưa khớp lệnh nạp — kiểm tra số VNĐ đã nhận trong dữ liệu cổng trước khi duyệt",
          providerData: JSON.stringify({ unmatched: true, vndAmount: amountVnd, currency: "VND", gateway: gateway || "sepay", txId, gw: surface }),
        },
      });
      const code = genCode("NAP", d.id);
      await tx.deposit.update({ where: { id: d.id }, data: { code } });
      return { code, creditedVnd: 0, bonus: 0, matchedIntent: false as const };
    });
  } catch {
    return { status: 200, body: { success: true, skipped: "duplicate" } };
  }

  // Phase I — kết quả riêng của bề mặt Discord (phiếu nạp ví cũ chờ
  // đối soát): KHÔNG chạy luồng báo nạp ví bên dưới.
  const depX = dep as any;
  if (depX.discordReview) {
    await prisma.apiLog.create({ data: { kind: "webhook", ref: txId, ok: false, detail: `user=${matched.id} vnd=${amountVnd} -> phiếu nạp ví cũ ${dep.code}: KHÔNG cộng ví (đã bỏ ví) — chờ đối soát tay` } });
    const { writeAudit } = await import("@/lib/audit");
    await writeAudit({
      actorId: null, actorName: "system:discord-pay", role: "SYSTEM",
      action: "discord.pay.manual_review", targetType: "deposit", targetId: dep.code,
      detail: `Tiền về phiếu nạp ${dep.code} sau khi shop bỏ ví Discord — ref=DEPOSIT-SEPAY-${txId}, số tiền ${amountVnd}đ, KHÔNG cộng ví, chờ admin đối soát tay`,
    }).catch(() => {});
    const { alertMother } = await import("@/lib/alerts");
    await alertMother("deposit_success", "Tiền về phiếu nạp Discord cũ — chờ đối soát", `${amountVnd.toLocaleString("vi-VN")}đ từ khách #${matched.id} khớp phiếu nạp ${dep.code} nhưng ví Discord đã bỏ — phiếu giữ chờ đối soát, cần xử lý tay.`);
    return { status: 200, body: { success: true, deposit: dep.code, matched: true, review: true } };
  }

  if (!dep.matchedIntent) {
    await prisma.apiLog.create({ data: { kind: "webhook", ref: txId, ok: false, detail: `SePay chưa khớp lệnh: user=${matched.id} vnd=${amountVnd} -> phiên chờ duyệt ${dep.code}` } });
    const { alertMother } = await import("@/lib/alerts");
    await alertMother("deposit_success", "Nạp SePay chưa khớp lệnh", `${amountVnd.toLocaleString("vi-VN")}đ từ khách #${matched.id} không khớp lệnh nạp nào — đã ghi phiên chờ duyệt ${dep.code}, cần đối soát tay.`);
    return { status: 200, body: { success: true, deposit: dep.code, matched: false } };
  }
  await prisma.apiLog.create({ data: { kind: "webhook", ref: txId, detail: `user=${matched.id} vnd=${amountVnd} -> khớp lệnh ${dep.code}: cộng ${dep.creditedVnd}đ (số khoá của lệnh) bonus=${dep.bonus}` } });
  const { alertMother } = await import("@/lib/alerts");
  await alertMother("deposit_success", "Nạp tiền thành công", `+${vnd(dep.creditedVnd)} qua SePay${dep.bonus > 0 ? ` (+${vnd(dep.bonus)} thưởng)` : ""} — khách #${matched.id}, mã ${dep.code}`);
  // Cổng Discord: báo nạp thành công lên kênh Discord.
  if (surface === "discord") {
    const { notifyDiscordPayment } = await import("@/lib/discord-notify");
    void notifyDiscordPayment({ kind: "deposit", userId: matched.id, amountVnd, code: dep.code, settings });
  }
  const { sendCustomerMail } = await import("@/lib/customer-mail");
  const freshUser = await prisma.user.findUnique({ where: { id: matched.id }, select: { balance: true } }).catch(() => null);
  void sendCustomerMail(matched.id, "deposit_success", {
    deposit_code: dep.code, amount: vnd(dep.creditedVnd), bonus: vnd(dep.bonus), balance: vnd(freshUser?.balance ?? 0),
  });
  return { status: 200, body: { success: true, deposit: dep.code, matched: true } };
}

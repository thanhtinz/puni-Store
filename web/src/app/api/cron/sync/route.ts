import { getSettings, setSetting } from "@/lib/settings";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { vnd } from "@/lib/format";
import { syncPremiumOrderStatus } from "@/lib/orders";
import { syncProviderPremium, providerBalance } from "@/lib/provider";
import { pollSubsavrPremiumOrder } from "@/lib/subsavr-orders";
import { syncSubsavrCatalog } from "@/lib/subsavr-sync";
import { subsavrConfigured } from "@/lib/subsavr";

/**
 * Cron đồng bộ (gọi mỗi 5-10 phút bởi crontab / Vercel Cron):
 *  GET /api/cron/sync?secret=<CRON_SECRET>           -> đồng bộ trạng thái đơn API đang chạy
 *  GET /api/cron/sync?secret=...&services=1          -> kèm đồng bộ dịch vụ + số dư provider
 * Lượt cron ĐẦU TIÊN của mỗi ngày còn tự đồng bộ catalog của MỌI nhà cung
 * cấp đang bật (STANDARD/SubSavr) — lệnh Tín 2026-11-17 "mấy nguồn đã
 * cấu hình phải tự động đồng bộ mỗi ngày".
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  // GĐ3: chấp nhận khoá cron ở MỘT TRONG HAI nơi — env CRON_SECRET hoặc setting
  // cron_secret trong DB (admin xoay vòng ở Trung tâm bảo mật mà không cần sửa env).
  const candidates = Array.from(new Set([process.env.CRON_SECRET || "", (await getSettings()).cron_secret || ""].filter(Boolean)));
  const given =
    req.headers.get("x-cron-secret") ||
    (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  // Fail-closed: chưa cấu hình secret ở cả DB lẫn env thì TỪ CHỐI mọi cuộc gọi
  // (trước đây trống secret = ai cũng gọi được vòng đồng bộ nặng). Chỉ nhận qua
  // header, không nhận ?secret= (tránh lọt vào access log).
  if (!candidates.length) return NextResponse.json({ error: "Cron secret not configured" }, { status: 503 });
  const { timingSafeEqual } = await import("crypto");
  const a = Buffer.from(given || "");
  const matched = candidates.some((c) => {
    const b = Buffer.from(c);
    return a.length === b.length && timingSafeEqual(a, b);
  });
  if (!matched) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const result: any = { premiumSynced: 0, premiumFailed: 0, providers: [] };

  // Đơn SMM + drip-feed + auto-refill ĐÃ GỠ (lệnh Tín 2026-11-12 — web tách
  // thành Digital Shop thuần, SMM làm web riêng): cron không còn xử lý đơn
  // SMM; dữ liệu cũ giữ nguyên trong DB, không xử lý nữa.

  // Service Health Monitor: kiểm tra số dư/kết nối mọi provider đang bật; lỗi thì ghi log cảnh báo
  try {
    const providers = await prisma.provider.findMany({ where: { active: true } });
    result.providerHealth = [];
    for (const p of providers) {
      try {
        const bal = await providerBalance(p);
        result.providerHealth.push({ name: p.name, ok: true, balanceCents: bal.vnd });
      } catch (e: any) {
        result.providerHealth.push({ name: p.name, ok: false });
        await prisma.apiLog.create({ data: { kind: "provider_health", ref: p.name, ok: false, detail: String(e?.message || e) } });
      }
    }
  } catch {}

  // Cảnh báo số dư nhà cung cấp thấp (mỗi nhà cung cấp tối đa 1 lần/ngày)
  try {
    const { alertMother } = await import("@/lib/alerts");
    const { getSettings, setSetting } = await import("@/lib/settings");
    const st = await getSettings();
    const todayKey = new Date().toISOString().slice(0, 10);
    const lowProviders = await prisma.provider.findMany({ where: { active: true } });
    for (const p of lowProviders) {
      const threshold = p.minBalanceAlert > 0 ? p.minBalanceAlert : (parseInt(st.provider_low_balance_default || "") || 200000);
      if (p.balanceCache > 0 && p.balanceCache < threshold && st[`lb_alert_${p.id}`] !== todayKey) {
        await alertMother("low_balance", "Số dư nhà cung cấp sắp hết", `${p.name} còn ${vnd(p.balanceCache)} (ngưỡng cảnh báo ${vnd(threshold)})`);
        await setSetting(`lb_alert_${p.id}`, todayKey);
      }
    }
  } catch {}

  // Báo cáo ngày tự động (đến giờ cấu hình thì gửi qua Email/Telegram/Discord)
  try {
    const { maybeSendDailyReports } = await import("@/lib/report");
    result.dailyReports = await maybeSendDailyReports();
  } catch (e: any) {
    result.dailyReportsError = String(e?.message || e);
  }

  // Tỉ giá tự động (Quản lý tiền tệ): chỉ chạy khi admin bật công tắc
  // rates_auto_enabled; applyMarketRates tự tiết lưu 55 phút/lần và
  // không bao giờ ghi đè tỉ giá đang dùng của tiền tệ đã khoá tay.
  try {
    const fxSettings = await getSettings();
    if (fxSettings.rates_auto_enabled === "1") {
      const { applyMarketRates } = await import("@/lib/rates");
      const rr: any = await applyMarketRates();
      result.rates = rr.updated;
      if (rr.skipped) result.ratesSkipped = rr.skipped;
    }
  } catch (e: any) {
    result.ratesError = String(e?.message || e);
  }

  // Đơn premium đấu API đang chờ giao -> hỏi trạng thái phía provider.
  // Driver SubSavr poll bằng GET /orders/{ref} (tối đa 50 đơn/vòng, bỏ
  // qua đơn < 1 phút); chuẩn ThaTim giữ nguyên đường history cũ.
  const preOrders = await prisma.premiumOrder.findMany({
    where: { providerId: { not: null }, providerOrderId: { not: null }, status: { in: ["PENDING", "PARTIAL"] } },
    take: 100,
    orderBy: { updatedAt: "asc" },
    include: { provider: { select: { driver: true } } },
  });
  let ssPolled = 0;
  for (const o of preOrders) {
    try {
      if (o.provider?.driver === "SUBSAVR") {
        if (ssPolled >= 50) continue;
        ssPolled++;
        await pollSubsavrPremiumOrder(o, { skipYoung: true });
      } else {
        await syncPremiumOrderStatus(o);
      }
      result.premiumSynced++;
    } catch {
      result.premiumFailed++;
    }
  }
  result.ssPolled = ssPolled;

  // FULL-AUDIT 3d1309c P2-04: đơn API kẹt ở bước CHƯA GỬI provider —
  // PENDING, chưa có mã NCC, không thuộc phiên thanh toán nào còn
  // PROCESSING để recovery nhặt (phiên đã chốt, hoặc đơn mua bằng ví bị
  // chết giữa commit và lời gọi NCC). Lượt đồng bộ ở trên chỉ quét đơn
  // ĐÃ có providerOrderId nên không bao giờ thấy chúng. Quét riêng các
  // đơn nằm yên quá lease 10 phút và giao cho ensurePremiumOrder-
  // Fulfillment: nó tự tôn trọng claim còn tươi, tự gỡ claim hết hạn
  // (driver có khoá chống trùng chạy lại an toàn; STANDARD gắn cờ chờ admin).
  try {
    const stuck = await prisma.premiumOrder.findMany({
      where: {
        status: "PENDING",
        providerId: { not: null },
        providerOrderId: null,
        updatedAt: { lt: new Date(Date.now() - 10 * 60 * 1000) },
      },
      take: 20,
      orderBy: { updatedAt: "asc" },
      select: { id: true },
    });
    const { ensurePremiumOrderFulfillment } = await import("@/lib/orders");
    let resumed = 0;
    for (const o of stuck) {
      try {
        await ensurePremiumOrderFulfillment(o.id);
        resumed++;
      } catch { /* đơn lẻ lỗi không chặn cả vòng quét */ }
    }
    result.premiumFulfillResumed = resumed;
  } catch (e: any) {
    result.premiumFulfillError = String(e?.message || e);
  }

  // Boltcoin: poll là đường dự phòng khi webhook trễ/mất (webhook có gửi lại nhưng không đảm bảo tức thời).
  // Đối soát tối đa 30 yêu cầu nạp USDT-Boltcoin đang PENDING trong 24 giờ qua;
  // gặp 429 thì dừng phần còn lại tới lượt sau.
  try {
    const BoltcoinDeps = await prisma.deposit.findMany({
      where: { method: "USDT", status: "PENDING", OR: [{ externalId: { startsWith: "Boltcoin:" } }, { externalId: { startsWith: "BntPay:" } }], createdAt: { gt: new Date(Date.now() - 24 * 3600 * 1000) } },
      orderBy: { id: "asc" }, take: 30, select: { id: true },
    });
    const { pollBoltcoinDeposit, BoltcoinError } = await import("@/lib/boltcoin");
    let BoltcoinPolled = 0;
    for (const d of BoltcoinDeps) {
      try { await pollBoltcoinDeposit(d.id); BoltcoinPolled++; }
      catch (e: any) { if (e instanceof BoltcoinError && e.httpStatus === 429) break; }
    }
    (result as any).BoltcoinPolled = BoltcoinPolled;
  } catch { /* lỗi poll Boltcoin không chặn các job khác */ }

  // Thanh toán trực tiếp mua giỏ: quét phiên quá hạn + hỏi lại Boltcoin cho
  // phiên đang chờ (poll là đường dự phòng khi webhook trễ/mất).
  try {
    const { expireStalePurchases, settleBoltcoinPurchase, recoverStuckPurchases } = await import("@/lib/purchase");
    const stale = await prisma.purchasePayment.findMany({ where: { status: "PENDING", method: { in: ["BOLTCOIN", "BNTPAY"] } }, take: 10, orderBy: { id: "asc" }, select: { id: true, code: true } });
    let polled = 0;
    if (stale.length) {
      const { getBoltcoinConfig, BoltcoinGetStatus } = await import("@/lib/boltcoin");
      const cfg = await getBoltcoinConfig().catch(() => null);
      if (cfg?.enabled) {
        for (const p of stale) {
          const st = await BoltcoinGetStatus(cfg, p.code).catch(() => null);
          if (st) { await settleBoltcoinPurchase(p.id, st).catch(() => {}); polled++; }
        }
      }
    }
    const expired = await expireStalePurchases();
    // P1-01: phiên PROCESSING kẹt (tiến trình thực thi chết giữa chừng) —
    // chạy tiếp từ tiến độ đã lưu, không tạo trùng đơn.
    const recovered = await recoverStuckPurchases().catch(() => 0);
    (result as any).purchases = { polled, expired, recovered };
  } catch { /* lỗi phiên mua không chặn các job khác */ }

  // Đối soát SePay tự động (nâng cấp 2026-11-19): kéo các giao dịch mà
  // webhook KHÔNG giao được (webhook_success=0) qua API giao dịch v2 về
  // chạy qua cùng đường cộng tiền của webhook (lib/sepay-recon.ts).
  // Chưa cấu hình API Token thì hàm tự bỏ qua; lỗi được cô lập trong
  // try/catch riêng, không chặn các job khác của cron.
  try {
    const { reconcileSepayTransactions } = await import("@/lib/sepay-recon");
    result.sepayRecon = await reconcileSepayTransactions();
  } catch (e: any) {
    result.sepayReconError = String(e?.message || e);
  }

  // Đối soát cổng SePay RIÊNG của Discord (tách cổng 2026-11-20): API
  // Token + con trỏ riêng, chỉ chốt phiên Discord. Chưa cấu hình thì
  // hàm tự bỏ qua; lỗi cô lập như nhánh trên.
  try {
    const { reconcileDiscordSepayTransactions } = await import("@/lib/sepay-recon");
    result.sepayReconDiscord = await reconcileDiscordSepayTransactions();
  } catch (e: any) {
    result.sepayReconDiscordError = String(e?.message || e);
  }

  // Đồng bộ catalog TỰ ĐỘNG mỗi ngày (lệnh Tín 2026-11-17): lượt cron đầu
  // tiên của ngày mới nhận việc bằng cách đóng dấu Setting
  // catalog_autosync_day TRƯỚC khi chạy — hai lượt cron chồng nhau không
  // bao giờ đồng bộ trùng; lỗi từng nhà cung cấp được ghi riêng trong kết
  // quả như nhánh services=1, mai cron tự chạy lại.
  let wantServices = req.nextUrl.searchParams.get("services") === "1";
  // Lượt chạy này có phải lượt TỰ ĐỘNG mỗi ngày không (để tôn trọng công
  // tắc autoSync riêng từng nguồn — lệnh Tín 2026-11-18). Chạy ép bằng
  // ?services=1 là lệnh tay nên đồng bộ mọi nguồn đang bật.
  let dailyAutoRun = false;
  if (!wantServices) {
    try {
      const today = new Date().toISOString().slice(0, 10);
      if ((await getSettings()).catalog_autosync_day !== today) {
        await setSetting("catalog_autosync_day", today);
        wantServices = true;
        dailyAutoRun = true;
        result.catalogAutoSync = today;
      }
    } catch { /* lỗi đọc/ghi dấu ngày không chặn các job khác */ }
  }

  if (wantServices) {
    const providers = await prisma.provider.findMany({ where: { active: true, ...(dailyAutoRun ? { autoSync: true } : {}) } });
    for (const p of providers) {
      try {
        const bal = await providerBalance(p);
        const entry: any = { name: p.name, balanceCents: bal.vnd };
        if (p.driver === "SUBSAVR") {
          // SubSavr chỉ tự đồng bộ khi công tắc subsavr_enabled BẬT và
          // đã có API key — tắt/chưa key thì bỏ qua êm (trạng thái đích
          // sau Phase B2 là tắt + chưa key).
          try {
            const st = await getSettings();
            if (st.subsavr_enabled === "1" && subsavrConfigured(p)) {
              entry.subsavr = await syncSubsavrCatalog(p);
            } else {
              entry.subsavrSkipped = st.subsavr_enabled === "1" ? "not_configured" : "disabled";
            }
          } catch (e: any) {
            entry.subsavrError = String(e?.message || e);
          }
        } else {
          if (p.kind === "PREMIUM" || p.kind === "BOTH") {
            try {
              entry.premium = await syncProviderPremium(p);
            } catch (e: any) {
              entry.premiumError = String(e?.message || e);
            }
          }
        }
        result.providers.push(entry);
      } catch (e: any) {
        result.providers.push({ name: p.name, error: String(e?.message || e) });
      }
    }
  }
  // GĐ3: tính lại điểm rủi ro hàng loạt cho tài khoản hoạt động 30 ngày gần nhất
  try {
    const { recalcActiveUsersRisk } = await import("@/lib/risk");
    result.riskRecalculated = await recalcActiveUsersRisk(200);
  } catch (e: any) {
    result.riskError = String(e?.message || e);
  }

  // Pass: TỰ GIA HẠN cho thành viên đã bật (trừ ví theo giá kỳ đang dùng
  // khi sắp hết hạn / vừa hết hạn trong ân hạn 24 giờ — lib/pass.ts tự giữ
  // chỗ chống trừ trùng theo từng chu kỳ hạn; module Pass tắt thì bỏ qua).
  try {
    const { processPassAutoRenewals } = await import("@/lib/pass");
    result.passAutoRenew = await processPassAutoRenewals();
  } catch (e: any) {
    result.passAutoRenewError = String(e?.message || e);
  }

  // Đợt 119: phát THÔNG BÁO HỆ THỐNG qua email theo LÔ (tối đa 50 khách/lượt
  // cho đợt đang chạy cũ nhất — lib/customer-mail.ts tự giữ con trỏ + đếm).
  try {
    const { processMailCampaignBatch } = await import("@/lib/customer-mail");
    result.mailCampaigns = await processMailCampaignBatch();
  } catch (e: any) {
    result.mailCampaignsError = String(e?.message || e);
  }

  // Ghi nhận lần chạy cron cho trang Sức khoẻ hệ thống (Admin → Hệ thống)
  await prisma.apiLog.create({ data: { kind: "cron_sync", ok: true, detail: JSON.stringify({ premiumSynced: result.premiumSynced, premiumFailed: result.premiumFailed }).slice(0, 900) } }).catch(() => {});
  return NextResponse.json(result);
}

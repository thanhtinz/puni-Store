import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getDiscordBoltcoinConfig, boltcoinVerifySignature } from "@/lib/boltcoin";
import { settleDiscordBoltcoinEvent } from "@/lib/discord-pay-choice";

export const dynamic = "force-dynamic";

/**
 * Webhook Boltcoin của KÊNH DISCORD (Phase C) — cặp riêng của
 * /api/webhooks/boltcoin: xác thực bằng khoá RIÊNG của kênh
 * (discord_boltcoin_webhook_secret), chỉ chốt phiên mua / phiếu nạp
 * mang dấu kênh Discord (providerRef/externalId tiền tố
 * BoltcoinDiscord:) qua settleDiscordBoltcoinEvent — cổng đã chọn thì
 * giao/cộng ví, cổng không được chọn thì cộng ví không giao đơn,
 * sai số tiền thì chờ xử lý tay.
 *
 * Chưa cấu hình kênh (thiếu API key/secret hoặc công tắc tắt) ->
 * 503 not_configured (fail-closed, trạng thái Tín kiểm được ngay).
 * Dedupe theo eventId bằng WebhookReceipt (ref "boltcoindc:<eventId>")
 * như webhook web; lỗi tạm thời -> nhả receipt + 500 để cổng gửi lại.
 * URL đăng ký phía Boltcoin cho kênh Discord:
 * <site>/api/webhooks/boltcoin/discord
 */
const CAP = 64 * 1024;

export async function POST(req: NextRequest) {
  const { readBodyCapped } = await import("@/lib/http-body");
  const rawOrNull = await readBodyCapped(req);
  if (rawOrNull === null) {
    return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  }
  const raw = rawOrNull;
  const cfg = await getDiscordBoltcoinConfig().catch(() => null);
  if (!cfg || !cfg.enabled) {
    return NextResponse.json({ ok: false, error: "not_configured" }, { status: 503 });
  }
  const ts = req.headers.get("x-boltcoin-webhook-timestamp") || req.headers.get("x-boltcoin-timestamp") || req.headers.get("x-bntpay-webhook-timestamp") || req.headers.get("x-bntpay-timestamp") || "";
  const sig = req.headers.get("x-boltcoin-webhook-signature") || req.headers.get("x-boltcoin-signature") || req.headers.get("x-bntpay-webhook-signature") || req.headers.get("x-bntpay-signature") || "";
  const valid = boltcoinVerifySignature(cfg.webhookSecret, ts, raw, sig);

  let payload: any = null;
  try { payload = JSON.parse(raw); } catch { /* body hỏng — vẫn ghi mẫu */ }
  const externalOrderId = String(payload?.externalOrderId || "");

  const log = (ok: boolean, processed: boolean, note: string) =>
    prisma.apiLog.create({
      data: {
        kind: "BoltcoinDiscord_webhook", ref: externalOrderId.slice(0, 90) || "capture", ok,
        detail: JSON.stringify({ valid, processed, note, status: payload?.status || null, body: raw.slice(0, CAP) }).slice(0, CAP),
      },
    }).catch(() => {});

  if (!valid) {
    await log(false, false, "chữ ký sai/hết hạn");
    return NextResponse.json({ ok: false, error: "invalid signature" }, { status: 401 });
  }

  const eventId = String(payload?.eventId || "");
  if (eventId) {
    try {
      await prisma.webhookReceipt.create({ data: { ref: `boltcoindc:${eventId}`.slice(0, 120) } });
    } catch {
      await log(true, false, `eventId trùng ${eventId} — bỏ qua`);
      return NextResponse.json({ ok: true, duplicate: true });
    }
  }

  let processed = false;
  let note = "không khớp phiên/nạp nào của kênh Discord";
  let retryable = false;
  try {
    if (externalOrderId) {
      const r = await settleDiscordBoltcoinEvent(payload);
      processed = r.ok;
      note = r.reason;
      if (!r.ok && r.reason === "processing") retryable = true;
    }
  } catch (e: any) {
    note = `lỗi xử lý: ${String(e?.message || e).slice(0, 200)}`;
    retryable = true;
  }
  if (retryable) {
    if (eventId) await prisma.webhookReceipt.delete({ where: { ref: `boltcoindc:${eventId}`.slice(0, 120) } }).catch(() => {});
    await log(false, false, `${note} — nhả receipt, trả 500 để cổng gửi lại`);
    return NextResponse.json({ ok: false, error: "processing failed, retry" }, { status: 500 });
  }
  await log(true, processed, note);
  return NextResponse.json({ ok: true, processed });
}

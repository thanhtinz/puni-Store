import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSubsavrWebhookSecret, verifySubsavrSignature, getSubsavrProvider, subsavrConfigured } from "@/lib/subsavr";
import { pollPendingSubsavrOrders } from "@/lib/subsavr-orders";
import { syncSubsavrCatalog } from "@/lib/subsavr-sync";

export const dynamic = "force-dynamic";

// catalogue.changed mang tối đa 100 thay đổi — trần 256KB đủ rộng, vẫn chặn body lạ.
const MAX_BODY = 262_144;

let lastCatalogSyncAt = 0;

/**
 * Webhook SubSavr (tài liệu subsavr.store/reseller-api-docs):
 * - Chữ ký: header x-subsavr-timestamp + x-subsavr-signature =
 *   "sha256=" + HMAC-SHA256("{timestamp}.{raw_body}", khoá ký), lệch
 *   > 5 phút từ chối. Chưa cấu hình khoá ký -> 503 (fail-closed);
 *   sai ký -> 401; body > 256KB -> 413; JSON hỏng/thiếu event id -> 400.
 * - Dedupe bền vững bằng WebhookReceipt ref "subsavr:<eventId>" —
 *   sự kiện trùng trả { ok: true, duplicate: true }, xử lý đúng 1 lần.
 * - webhook.test -> ack. order.updated -> đánh thức đối soát đơn
 *   SubSavr (poll qua đường đã kiểm chứng, KHÔNG tự chốt đơn ở đây) +
 *   một lượt nữa sau 75s. catalogue.changed -> đồng bộ catalog
 *   SubSavr, chặn dồn 10 phút.
 */
export async function POST(req: NextRequest) {
  const { readBodyCapped } = await import("@/lib/http-body");
  const raw = await readBodyCapped(req, MAX_BODY);
  if (raw === null) {
    return NextResponse.json({ ok: false, error: "payload_too_large" }, { status: 413 });
  }
  const secret = await getSubsavrWebhookSecret().catch(() => "");
  if (!secret) {
    return NextResponse.json({ ok: false, error: "not_configured" }, { status: 503 });
  }
  const ts = req.headers.get("x-subsavr-timestamp") || "";
  const sig = req.headers.get("x-subsavr-signature") || "";
  if (!verifySubsavrSignature(raw, ts, sig, secret)) {
    return NextResponse.json({ ok: false, error: "invalid signature" }, { status: 401 });
  }

  let event: { id?: string; type?: string; data?: { request_id?: string; status?: string } | null } | null = null;
  try { event = JSON.parse(raw); } catch { event = null; }
  if (!event) return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 });

  const eventId = String(event.id || req.headers.get("x-subsavr-event") || "");
  const type = String(event.type ?? "");
  if (!eventId) return NextResponse.json({ ok: false, error: "missing_event_id" }, { status: 400 });

  try {
    await prisma.webhookReceipt.create({ data: { ref: `subsavr:${eventId}`.slice(0, 120) } });
  } catch {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  if (type === "webhook.test") return NextResponse.json({ ok: true, test: true });

  if (type === "order.updated") {
    void pollPendingSubsavrOrders().catch((e) => console.error("[subsavr-webhook] poll:", e));
    const t = setTimeout(() => {
      void pollPendingSubsavrOrders().catch((e) => console.error("[subsavr-webhook] poll+75s:", e));
    }, 75_000);
    (t as unknown as { unref?: () => void }).unref?.();
    return NextResponse.json({ ok: true });
  }

  if (type === "catalogue.changed") {
    const now = Date.now();
    if (now - lastCatalogSyncAt > 10 * 60 * 1000) {
      lastCatalogSyncAt = now;
      void (async () => {
        const provider = await getSubsavrProvider();
        if (subsavrConfigured(provider)) await syncSubsavrCatalog(provider);
      })().catch((e) => console.error("[subsavr-webhook] catalog sync:", e));
    }
    return NextResponse.json({ ok: true });
  }

  /* Đơn BOOST phía SubSavr đổi trạng thái: nối lại fulfil của
   * đơn web chứa chunk có request_id này — CHỈ đơn live thật
   * (mode "live" + test_mode false; sandbox không bao giờ tính
   * là đã giao). */
  if (type === "boost.order.updated") {
    const d = (event.data ?? {}) as Record<string, unknown>;
    const rid = typeof d.id === "string" ? d.id : typeof d.request_id === "string" ? d.request_id : "";
    if (rid && d.mode === "live" && d.test_mode === false) {
      try {
        const hit = await prisma.puniBoostOrder.findFirst({
          where: { chunksJson: { contains: rid }, status: { in: ["PAID", "FULFILLING"] } },
          select: { code: true },
        });
        if (hit) {
          const { fulfilPuniBoostOrder } = await import("@/lib/puni-boost");
          void fulfilPuniBoostOrder(hit.code).catch(() => {});
        }
      } catch { /* best-effort — webhook thanh toán/poll vẫn là đường chính */ }
    }
    return NextResponse.json({ ok: true, boost: true });
  }

  return NextResponse.json({ ok: true, ignored: type });
}

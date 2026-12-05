import { prisma } from "@/lib/db";
import { getSettings, setSetting } from "@/lib/settings";
import { processSepayTransaction } from "@/lib/sepay-process";

/**
 * ĐỐI SOÁT SEPAY TỰ ĐỘNG (nâng cấp 2026-11-19, theo tài liệu API v2 tại
 * developer.sepay.vn/sepay-api/v2/giao-dich/danh-sach): webhook là
 * đường chính nhưng KHÔNG đảm bảo tới nơi (server sập đúng lúc, SePay
 * retry hết lượt...). Mỗi lượt cron, hàm này kéo các giao dịch mà SePay
 * ghi nhận webhook KHÔNG thành công (webhook_success=0) qua API giao
 * dịch v2 về và chạy qua processSepayTransaction — CÙNG bộ quy tắc khớp
 * lệnh + chống trùng như webhook (claim WebhookReceipt theo id giao
 * dịch + CAS chốt lệnh), nên giao dịch nào webhook đã xử lý rồi thì
 * không bao giờ cộng lần hai.
 *
 * Kỷ luật theo đúng tài liệu:
 *  - Bearer API Token lấy ở SePay → API Access, admin dán vào Cấu hình
 *    nạp tiền (setting sepay_api_token, tự mã hoá khi lưu); chưa có
 *    token hoặc sepay_enabled=0 -> bỏ qua lặng lẽ (no-op).
 *  - Lọc transfer_type=in + webhook_success=0, per_page=100 (tối đa
 *    theo tài liệu), transaction_date_sort=asc và ĐỌC HẾT mọi trang
 *    trước khi lấy id giao dịch cuối cùng làm since_id cho lượt sau
 *    (con trỏ lưu ở setting sepay_recon_since_id).
 *  - Lượt chạy ĐẦU TIÊN (chưa có con trỏ) chỉ nhìn lại 7 ngày gần nhất
 *    (transaction_date_from) — không đào lịch sử cũ vô hạn.
 *  - Giao dịch nào xử lý ra lỗi TẠM THỜI (status 500 của đường xử lý —
 *    vd settle phiên mua lỗi hạ tầng) thì DỪNG vòng tại đó và KHÔNG đẩy
 *    con trỏ qua nó: lượt cron sau kéo lại đúng giao dịch đó.
 *  - Lỗi gọi API (401 token sai, 429, mạng...) -> ghi log và thôi,
 *    không đẩy con trỏ, không chặn các job cron khác.
 * Base URL mặc định https://userapi.sepay.vn/v2; env SEPAY_API_BASE_URL
 * ghi đè được (phục vụ sandbox/test) — không phải cấu hình trong admin.
 */
const MAX_PAGES = 10; // 10 trang x 100 = tối đa 1.000 giao dịch/lượt cron
const FIRST_RUN_WINDOW_DAYS = 7;

type SepayApiTx = {
  id?: string;
  transfer_type?: string;
  amount_in?: number;
  transaction_content?: string;
  bank_brand_name?: string;
};

export type SepayReconResult = {
  fetched: number;
  processed: number;
  credited: number;
  stoppedEarly: boolean;
  error?: string;
};

const apiBase = () => (process.env.SEPAY_API_BASE_URL || "https://userapi.sepay.vn/v2").replace(/\/+$/, "");
const fmtDateTime = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");

/**
 * Một lượt đối soát cho MỘT cổng (tách kênh 2026-11-20): token API,
 * con trỏ since_id và surface chốt phiên đều theo cổng — mỗi cổng
 * (web / Discord / Telegram) đối soát bằng API Token RIÊNG của nó và
 * chỉ chốt phiên của cổng đó.
 */
async function reconcileSurface(surface: "main" | "discord" | "telegram"): Promise<SepayReconResult> {
  const zero: SepayReconResult = { fetched: 0, processed: 0, credited: 0, stoppedEarly: false };
  const settings = await getSettings();
  const prefix = surface === "discord" ? "discord_pay" : surface === "telegram" ? "telegram_pay" : null;
  const token = ((prefix ? settings[`${prefix}_api_token`] : settings.sepay_api_token) || "").trim();
  const enabled = prefix ? settings[`${prefix}_enabled`] === "1" : settings.sepay_enabled !== "0";
  if (!token || !enabled) return zero;

  const sinceKey = prefix ? `${prefix}_recon_since_id` : "sepay_recon_since_id";
  const sinceId = (settings[sinceKey] || "").trim();
  const txs: SepayApiTx[] = [];
  try {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const params = new URLSearchParams({
        transfer_type: "in",
        webhook_success: "0",
        per_page: "100",
        page: String(page),
        transaction_date_sort: "asc",
      });
      if (sinceId) params.set("since_id", sinceId);
      else params.set("transaction_date_from", fmtDateTime(new Date(Date.now() - FIRST_RUN_WINDOW_DAYS * 86400_000)));
      const res = await fetch(`${apiBase()}/transactions?${params.toString()}`, {
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error(`SePay API trả HTTP ${res.status}`);
      const json: any = await res.json();
      const data: SepayApiTx[] = Array.isArray(json?.data) ? json.data : [];
      txs.push(...data);
      if (!json?.meta?.pagination?.has_more) break;
    }
  } catch (e: any) {
    const msg = String(e?.message || e).slice(0, 200);
    await prisma.apiLog.create({ data: { kind: "sepay_recon", ok: false, detail: `Lỗi kéo giao dịch từ SePay API (cổng ${surface}): ${msg}` } }).catch(() => {});
    return { ...zero, error: msg };
  }

  let processed = 0;
  let credited = 0;
  let stoppedEarly = false;
  let watermark = sinceId;
  for (const t of txs) {
    const id = String(t.id || "");
    const amount = Math.floor(Number(t.amount_in || 0));
    if (!id) continue;
    if (amount <= 0) { watermark = id; continue; }
    const r = await processSepayTransaction({
      content: t.transaction_content || "",
      amountVnd: amount,
      txId: id,
      gateway: t.bank_brand_name || "",
      transferType: t.transfer_type || "in",
      surface,
    }, settings);
    if (r.status === 500) { stoppedEarly = true; break; }
    processed++;
    if ((r.body as any)?.matched === true || (r.body as any)?.purchase) credited++;
    watermark = id;
  }
  if (watermark && watermark !== sinceId) {
    await setSetting(sinceKey, watermark).catch(() => {});
  }
  if (txs.length) {
    await prisma.apiLog.create({
      data: {
        kind: "sepay_recon", ok: !stoppedEarly,
        detail: `cổng ${surface}: kéo ${txs.length} giao dịch webhook_success=0, đã xử lý ${processed}, cộng tiền/xử lý đơn ${credited}${stoppedEarly ? ", DỪNG SỚM vì lỗi tạm thời (lượt sau kéo lại)" : ""}, con trỏ -> ${watermark || "(chưa có)"}`,
      },
    }).catch(() => {});
  }
  return { fetched: txs.length, processed, credited, stoppedEarly };
}

/** Đối soát cổng CHUNG (web + Telegram) — tên giữ nguyên cho cron/test. */
export async function reconcileSepayTransactions(): Promise<SepayReconResult> {
  return reconcileSurface("main");
}

/** Đối soát cổng DISCORD riêng (chạy sau cổng chung trong cron). */
export async function reconcileDiscordSepayTransactions(): Promise<SepayReconResult> {
  return reconcileSurface("discord");
}

/** Đối soát cổng TELEGRAM riêng (chạy sau cổng Discord trong cron). */
/* Đối soát cổng Telegram ĐÃ GỠ cùng bot Telegram (lệnh Tín
 * 2026-11-20 bỏ hoàn toàn bot Telegram). */

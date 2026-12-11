"use server";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { savePuniPayConfig } from "@/lib/puni-store-db";
import { beginDashJob, type JobStartResult } from "@/lib/dash-jobs";
import { runPaymegateTestJob } from "@/lib/dash-job-tasks";
import { getSettings, setSetting } from "@/lib/settings";
import { dashBack, dashStr, rethrowNextSignal } from "../ui";

const PAGE = "/tinklh/congthanhtoan";

/**
 * Lưu CẤU HÌNH CỔNG THANH TOÁN của bot Puni Store — trang này thuộc
 * bề mặt VẬN HÀNH BOT (dashboard store.puni.bot) từ 2026-11-30.
 * Cổng là MỘT cổng duy nhất gồm hai nhà cung cấp (Tín chốt
 * 2026-11-30): SePay (chuyển khoản) + Boltcoin (Crypto USDT) — form
 * này lưu cả hai phần trong một lần ghi vào bảng Setting của DB
 * puni_store (lib puni-store-db). Secret/API key mã hoá phía lib
 * trước khi lưu; để trống = giữ nguyên giá trị đã lưu.
 * Quyền: phiên dash — cổng dashboard CHỈ super-admin mới có phiên
 * hợp lệ (getDashSession kiểm lại quyền từ DB mỗi request); mỗi lần
 * lưu ghi AuditLog actor Discord như các action dash khác.
 */
export async function savePuniPayConfigAction(formData: FormData) {
  const session = await requireDashSession();
  const secret = dashStr(formData, "pay_webhook_secret");
  const bntApiKey = dashStr(formData, "pay_boltcoin_api_key");
  const bntSecret = dashStr(formData, "pay_boltcoin_webhook_secret");
  const sessionMinutes = parseInt(dashStr(formData, "pay_session_minutes") || "15", 10);
  const rateDigits = dashStr(formData, "pay_boltcoin_rate_vnd").replace(/[^\d]/g, "");
  try {
    await savePuniPayConfig({
      enabled: formData.get("pay_enabled") === "on",
      provider: dashStr(formData, "pay_provider"),
      bankCode: dashStr(formData, "pay_bank_code"),
      bankAccount: dashStr(formData, "pay_bank_account"),
      bankHolder: dashStr(formData, "pay_bank_holder"),
      sessionMinutes: Number.isFinite(sessionMinutes) ? sessionMinutes : 15,
      ...(secret ? { webhookSecret: secret } : {}),
      boltcoin: {
        enabled: formData.get("pay_boltcoin_enabled") === "on",
        apiUrl: dashStr(formData, "pay_boltcoin_api_url"),
        networks: formData.getAll("pay_boltcoin_networks").map((v) => String(v)),
        rateVndPerUsdt: rateDigits ? parseInt(rateDigits, 10) : 0,
        ...(bntApiKey ? { apiKey: bntApiKey } : {}),
        ...(bntSecret ? { webhookSecret: bntSecret } : {}),
      },
    });
  } catch (e) {
    rethrowNextSignal(e);
    dashBack(PAGE, "err", e instanceof Error ? e.message : "Lưu cấu hình cổng thất bại.");
  }
  const touchedSecrets = [
    secret && "secret webhook SePay",
    bntApiKey && "API key Boltcoin",
    bntSecret && "webhook secret Boltcoin",
  ].filter(Boolean) as string[];
  await dashAudit(
    session,
    "dash.puni_gateway.save",
    "settings",
    null,
    touchedSecrets.length
      ? `Đã lưu cấu hình cổng thanh toán Bot Puni Store (SePay + Boltcoin) từ web vận hành bot — có thay: ${touchedSecrets.join(", ")} (giá trị không hiển thị lại)`
      : "Đã lưu cấu hình cổng thanh toán Bot Puni Store (SePay + Boltcoin) từ web vận hành bot",
  );
  dashBack(PAGE, "msg", "Đã lưu cấu hình cổng thanh toán Bot Puni Store");
}

/**
 * Lưu cấu hình PAYMEGATE — cổng thẻ/crypto RIÊNG của WEB (không
 * phải cổng của bot): API key + signing secret lưu MÃ HOÁ vào
 * Setting của WEB (lib/settings tự mã hoá khoá chứa api_key/
 * secret); để trống = giữ nguyên. Chưa bật hoặc chưa key thì
 * checkout web ẨN hẳn phương thức này. Signing secret chỉ hiện
 * 1 lần khi cấu hình webhook lần đầu ở PayMeGate — dán vào đây.
 */
export async function savePaymegateConfigAction(formData: FormData) {
  const session = await requireDashSession();
  try {
    const current = await getSettings();
    const apiKey = dashStr(formData, "paymegate_api_key");
    const signingSecret = dashStr(formData, "paymegate_signing_secret");
    const methods = dashStr(formData, "paymegate_methods") || "*";
    await setSetting("paymegate_enabled", formData.get("paymegate_enabled") === "on" ? "1" : "0");
    if (apiKey) await setSetting("paymegate_api_key", apiKey);
    if (signingSecret) await setSetting("paymegate_signing_secret", signingSecret);
    await setSetting("paymegate_methods", methods);
    const touched = [apiKey && "API key", signingSecret && "signing secret"].filter(Boolean) as string[];
    await dashAudit(
      session,
      "dash.paymegate.save",
      "settings",
      null,
      touched.length
        ? `Đã lưu cấu hình PayMeGate (web) — có thay: ${touched.join(", ")} (giá trị không hiển thị lại); key hiện tại: ${!!(apiKey || current.paymegate_api_key)}`
        : "Đã lưu cấu hình PayMeGate (web) — không đổi secret",
    );
    dashBack(PAGE, "msg", "Đã lưu cấu hình PayMeGate");
  } catch (e) {
    rethrowNextSignal(e);
    dashBack(PAGE, "err", e instanceof Error ? e.message : "Lưu cấu hình PayMeGate thất bại.");
  }
}

/**
 * KIỂM TRA KẾT NỐI PayMeGate — nay chạy qua JOB NỀN (Tín lệnh
 * 2026-12-02 20:41: bấm là phải thấy hệ thống đang chạy + kết
 * quả tại chỗ). Chính nút này từng gây sự cố im lặng: phép kiểm
 * tra THÀNH CÔNG 2 lần phía server nhưng thông báo kết quả (761
 * ký tự) bị cầu nối flash /d/saved nuốt vì trần 500 ký tự. Job
 * hiện kết quả ngay dưới nút, không qua flash nữa. Thân phép
 * kiểm tra (chỉ đọc GET /v1/payment-methods bằng key ĐÃ LƯU) ở
 * lib/dash-job-tasks (runPaymegateTestJob).
 */
export async function startPaymegateTestJobAction(): Promise<JobStartResult> {
  const session = await requireDashSession();
  const { job, attached } = await beginDashJob("paymegate_test", session.discordId);
  await dashAudit(session, attached ? "dash.job.attach" : "dash.job.start", "settings", String(job.id),
    `Kiểm tra kết nối PayMeGate qua job nền${attached ? " — bám vào phiên đang chạy" : ""} (job #${job.id})`);
  if (!attached) void runPaymegateTestJob(job.id);
  return { ok: true, jobId: job.id, attached };
}

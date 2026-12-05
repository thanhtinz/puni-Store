"use server";
import { requireDashSession, dashAudit } from "@/lib/discord-dash";
import { beginActivitySubsavrSync, runActivitySubsavrSync, saveActivitySubsavrConfig } from "@/lib/activity-admin";
import { setSetting } from "@/lib/settings";
import { VEYRA_SETTING_KEY } from "@/lib/veyra-boost";
import { retryPuniBoostOrder } from "@/lib/puni-boost";
import { dashBack, dashStr, rethrowNextSignal } from "../ui";

const PAGE = "/tinklh/nguoncungcap";

/**
 * Actions trang NGUỒN CUNG CẤP (Tín lệnh 2026-12-01 20:10: gộp
 * MỌI cấu hình nguồn hàng về MỘT nhà — trang này):
 *  - VEYRA: API key (lưu mã hoá qua setSetting như cũ) + chạy
 *    lại fulfil đơn lỗi. GIÁ/GÓI BOOST KHÔNG còn ở đây (Tín
 *    lệnh 2026-12-04 14:56): giá Boost = 2 giá mốc cấu hình ở
 *    trang SẢN PHẨM & GIÁ như một sản phẩm thường; trang này
 *    chỉ còn nhà cung cấp thật (khoá, số dư, fulfil).
 *  - SUBSAVR: cấu hình + markup (chung + riêng theo loại) + đồng
 *    bộ — ĐÚNG lõi dùng chung saveActivitySubsavrConfig.
 * Tool Boost riêng (/boost) đã GỠ hẳn; lõi fulfil puni-boost.ts
 * giữ nguyên; kho token đã bỏ — dữ liệu VaultToken/đơn boost
 * giữ nguyên inert. Mọi action: chỉ chủ shop (isSuper), có audit.
 */

async function superSession() {
  const session = await requireDashSession();
  if (!session.isSuper) dashBack(PAGE, "err", "Trang này chỉ dành cho chủ shop.");
  return session;
}

function fail(e: unknown): never {
  rethrowNextSignal(e);
  dashBack(PAGE, "err", e instanceof Error ? e.message : "Đã có lỗi xảy ra.");
}

// ---------- VEYRA: API key ----------

/** Lưu API key Veyra mới. Ô key để trống = báo lỗi không đổi gì
 *  (tránh xoá nhầm); xoá hẳn dùng action riêng bên dưới. Key lưu
 *  qua setSetting → tự mã hoá AES-GCM (khoá chứa "api_key").
 *  KHÔNG bao giờ ghi giá trị key vào audit/thông báo. */
export async function saveVeyraKeyAction(formData: FormData) {
  const session = await superSession();
  const key = dashStr(formData, "veyra_api_key");
  if (!key) {
    dashBack(PAGE, "err", "Chưa nhập API key mới — ô key đang trống nên không có gì thay đổi.");
  }
  try {
    await setSetting(VEYRA_SETTING_KEY, key);
  } catch (e) { fail(e); }
  await dashAudit(session, "dash.provider.veyra_key_save", "settings", null, "Đã lưu/đổi API key Veyra ở trang Nguồn cung cấp (giá trị không hiển thị lại)");
  dashBack(PAGE, "msg", "Đã lưu API key Veyra — số dư bên dưới là kết quả kiểm chứng trực tiếp với Veyra.");
}

/** Xoá API key Veyra: nguồn Veyra về trạng thái chưa cấu hình,
 *  fulfil đơn boost mới sẽ báo lỗi rõ ràng cho tới khi nhập lại. */
export async function clearVeyraKeyAction() {
  const session = await superSession();
  try {
    await setSetting(VEYRA_SETTING_KEY, "");
  } catch (e) { fail(e); }
  await dashAudit(session, "dash.provider.veyra_key_clear", "settings", null, "Đã xoá API key Veyra ở trang Nguồn cung cấp");
  dashBack(PAGE, "msg", "Đã xoá API key Veyra — nguồn Veyra đang ở trạng thái chưa cấu hình.");
}

// ---------- VEYRA: fulfil đơn Boost (giá/gói đã về Sản phẩm & Giá) ----------

export async function retryBoostOrderAction(formData: FormData) {
  const session = await superSession();
  try {
    const code = dashStr(formData, "code");
    const r = await retryPuniBoostOrder(code);
    await dashAudit(session, "dash.provider.boost_order_retry", "order", code, `Chạy lại fulfil đơn boost ${code} từ trang Nguồn cung cấp`);
    dashBack(PAGE, "msg", r.done ? `Đơn ${code} đã boost xong.` : `Đơn ${code} chưa xong (${r.reason}) — xem trạng thái trong danh sách đơn bên dưới.`);
  } catch (e) { fail(e); }
}

// ---------- SUBSAVR ----------

/** Lưu cấu hình SubSavr (kèm markup chung + riêng theo loại —
 *  markup decor chuyển hẳn về đây cùng cấu hình nguồn, không còn
 *  form markup ở trang Sản phẩm & Giá). Dùng ĐÚNG lõi dùng chung
 *  saveActivitySubsavrConfig — cùng khoá settings, không cấu hình
 *  song song. API key/webhook secret: chỉ ghi khi nhập mới. */
export async function saveSubsavrAction(formData: FormData) {
  const session = await superSession();
  const markupByType: Record<string, string> = {};
  for (const [k, v] of formData.entries()) {
    if (k.startsWith("markup_type_")) markupByType[k.slice("markup_type_".length)] = String(v);
  }
  const input: Record<string, unknown> = {
    enabled: formData.get("subsavr_enabled") ? true : false,
    apiUrl: dashStr(formData, "subsavr_api_url"),
    apiKey: dashStr(formData, "subsavr_api_key"),
    markupPercent: dashStr(formData, "subsavr_markup_percent"),
    markupByType,
    webhookSecret: dashStr(formData, "subsavr_webhook_secret"),
  };
  const r = await saveActivitySubsavrConfig(session, input);
  if (!r.ok) dashBack(PAGE, "err", r.error || "Không lưu được cấu hình SubSavr.");
  await dashAudit(session, "dash.provider.subsavr_save", "provider", null,
    `Lưu cấu hình SubSavr từ trang Nguồn cung cấp (chủ shop)${r.data.secretsUpdated.length ? `; secret đã cập nhật: ${r.data.secretsUpdated.join(", ")}` : ""}`);
  dashBack(PAGE, "msg", "Đã lưu cấu hình SubSavr.");
}

/** Đồng bộ catalog SubSavr ngay — CÓ THANH TIẾN TRÌNH: begin
 *  kiểm tra cấu hình + chống chạy chồng rồi ghi trạng thái
 *  running; thân đồng bộ chạy NỀN trong tiến trình web
 *  (runActivitySubsavrSync) và ghi mốc tiến trình để trang tự
 *  thăm dò. Chưa có API key thì begin báo "Chưa cấu hình
 *  SubSavr", không gọi ra ngoài, không tạo dữ liệu. */
export async function startSyncSubsavrAction() {
  const session = await superSession();
  const r = await beginActivitySubsavrSync(session);
  if (!r.ok) dashBack(PAGE, "err", r.error || "Không bắt đầu được đồng bộ SubSavr.");
  await dashAudit(session, "dash.provider.subsavr_sync_begin", "provider", null,
    "Bắt đầu đồng bộ SubSavr (có tiến trình) từ trang Nguồn cung cấp (chủ shop).");
  void runActivitySubsavrSync(session, r.data.providerId);
  dashBack(PAGE, "msg", "Đã bắt đầu đồng bộ SubSavr — tiến trình hiển thị ngay bên dưới; xong sẽ có thông báo tóm tắt.");
}

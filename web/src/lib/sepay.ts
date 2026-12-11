import { prisma } from "@/lib/db";
import { getSettings, depositContent } from "@/lib/settings";
import { genCode } from "@/lib/format";
import { vietqrUrl } from "@/lib/vietqr";
import { fxDepositRate } from "@/lib/rates";

/**
 * Nạp VNĐ qua SePay — mô hình LỆNH NẠP CHỐT KHOÁ (lệnh Tín 2026-11-15):
 * khách chốt một số VNĐ -> hệ thống tạo LỆNH NẠP (Deposit PENDING) với
 * số VNĐ khoá cứng vào lệnh (vndAmount trong providerData; Deposit.amount
 * CŨNG là VNĐ từ GĐ3 — tiền lõi của hệ là VNĐ nguyên, lệnh Tín
 * 2026-11-28). Webhook SePay chỉ cộng khi giao dịch đến KHỚP lệnh đang
 * chờ (đúng khách qua nội dung chứa mã nạp + đúng số VNĐ của lệnh) và
 * cộng đúng số VNĐ ĐÃ KHOÁ của lệnh đó, đúng một lần (claim
 * WebhookReceipt nguyên tử). Giao dịch không khớp lệnh nào -> KHÔNG tự
 * cộng; webhook tạo một phiên PENDING "chưa khớp lệnh" để admin đối
 * soát/duyệt tay ở Quản lý Nạp tiền.
 *
 * createSepayIntent là đường tạo lệnh DUY NHẤT — trang nạp tiền (API
 * route), MCP và bot Discord đều đi qua đây, không có đường riêng.
 * Tham số surface chọn CỔNG (xem khối HAI CỔNG bên dưới): mặc định
 * "main" (web + Telegram); bot Discord truyền "discord".
 */
export type SepayIntentError = "disabled" | "rate" | "min" | "bank" | "user";

/** Ngân hàng nhận tiền SePay — MỘT đường tra duy nhất cho cả nạp ví và
 *  thanh toán trực tiếp ở giỏ: tài khoản đang bật đầu tiên ở Admin →
 *  Ngân hàng; không có thì lùi về bộ bank_* trong cấu hình. customQr =
 *  ảnh QR admin tự tải lên cho tài khoản đó (có thì dùng, không sinh mới). */
export type SepayBank = { name: string; account: string; holder: string; customQr: string | null };
export async function resolveSepayBank(): Promise<SepayBank | null> {
  const bankRow = await prisma.bankAccount.findFirst({ where: { active: true }, orderBy: [{ sort: "asc" }, { id: "asc" }] });
  if (bankRow) return { name: bankRow.bankName, account: bankRow.accountNumber, holder: bankRow.holder, customQr: (bankRow.qrImage || "").trim() || null };
  const settings = await getSettings();
  if (settings.bank_account) return { name: settings.bank_name, account: settings.bank_account, holder: settings.bank_holder, customQr: null };
  return null;
}

/** QR hiển thị cho một nội dung chuyển khoản: ảnh QR riêng của tài khoản
 *  nếu có, ngược lại sinh VietQR từ ngân hàng/số tài khoản/nội dung. */
export const sepayQrFor = (bank: SepayBank, content?: string): string | null =>
  bank.customQr || vietqrUrl(bank.name, bank.account, bank.holder, content);

/** ================================================================
 *  BA CỔNG SEPAY TÁCH RIÊNG THEO KÊNH (luật tách kênh Tín 2026-11-20):
 *  - "main": cổng của WEB (bộ setting sepay_*, ngân hàng ở Admin →
 *    Ngân hàng, webhook /api/webhooks/sepay).
 *  - "discord": cổng RIÊNG của bot Discord (bộ setting discord_pay_*,
 *    ngân hàng nhận riêng, webhook /api/webhooks/sepay/discord) —
 *    Discord chỉ dùng VNĐ.
 *  - "telegram": cổng RIÊNG của bot Telegram (bộ setting
 *    telegram_pay_*, ngân hàng nhận riêng, webhook
 *    /api/webhooks/sepay/telegram).
 *  Mọi lệnh nạp / phiên mua đều đóng dấu cổng vào providerData (khoá
 *  "gw"); webhook/đối soát của cổng nào chỉ chốt phiên của cổng đó.
 *  Bản ghi cũ không có "gw" được hiểu là "main".
 *  ================================================================ */
export type SepaySurface = "main" | "discord" | "telegram";

export const sepaySurfaceOf = (data: { providerData?: string | null }): SepaySurface => {
  const gw = sepayDataOf(data).gw;
  return gw === "discord" ? "discord" : gw === "telegram" ? "telegram" : "main";
};

/** Ngân hàng nhận tiền của một cổng bot — lấy từ bộ <prefix>_bank_*
 *  trong cấu hình của bot đó (không dùng bảng BankAccount của cổng
 *  chung). Thiếu bất kỳ trường nào trong ba trường chính = chưa cấu
 *  hình (trả null để các luồng fail-closed). */
export function resolveBotBank(settings: Record<string, string>, prefix: "discord_pay" | "telegram_pay"): SepayBank | null {
  const name = (settings[`${prefix}_bank_name`] || "").trim();
  const account = (settings[`${prefix}_bank_account`] || "").trim();
  const holder = (settings[`${prefix}_bank_holder`] || "").trim();
  if (!name || !account || !holder) return null;
  return { name, account, holder, customQr: (settings[`${prefix}_bank_qr`] || "").trim() || null };
}

export function resolveDiscordBank(settings: Record<string, string>): SepayBank | null {
  return resolveBotBank(settings, "discord_pay");
}

export function resolveTelegramBank(settings: Record<string, string>): SepayBank | null {
  return resolveBotBank(settings, "telegram_pay");
}

/** Tiền tố MÃ NẠP (nội dung chuyển khoản "<TIỀN TỐ> <mã>") theo cổng:
 *  cổng Discord có khoá RIÊNG discord_pay_prefix (thẻ SePay trên web
 *  quản trị); chưa đặt (trống) thì LÙI VỀ tiền tố chung deposit_prefix
 *  — đúng hành vi trước 2026-11-28, không đổi nội dung của các lệnh
 *  đã tạo. Webhook khớp tiền bằng MÃ bên trong nội dung (mã phiên
 *  MUA… / mã nạp 6 ký tự của khách) chứ không khớp tiền tố, nên đổi
 *  tiền tố không đụng cơ chế khớp đang chạy. */
export function sepayPrefixFor(settings: Record<string, string>, surface: SepaySurface): string | undefined {
  if (surface === "discord") {
    const own = (settings.discord_pay_prefix || "").trim();
    if (own) return own;
  }
  return settings.deposit_prefix;
}

export type SepayGatewayConfig = {
  surface: SepaySurface;
  enabled: boolean; // cổng có đang mở không (main: sepay_enabled != "0"; discord: phải bật tường minh)
  secret: string;
  authType: string;
  apiToken: string;
  rate: number; // tỉ giá VNĐ/USD của cổng (0 = chưa cấu hình)
  bank: SepayBank | null;
};

/** Gom cấu hình của MỘT cổng từ settings đã đọc sẵn (settings truyền
 *  vào để route/webhook không đọc DB hai lần). Ngân hàng của cổng
 *  "main" nằm ở bảng BankAccount nên hàm này là async. */
export async function resolveSepayGateway(
  surface: SepaySurface,
  settings: Record<string, string>,
): Promise<SepayGatewayConfig> {
  if (surface === "discord" || surface === "telegram") {
    const p = surface === "discord" ? "discord_pay" : "telegram_pay";
    return {
      surface,
      enabled: settings[`${p}_enabled`] === "1",
      secret: settings[`${p}_secret`] || "",
      authType: settings[`${p}_auth_type`] || "apikey",
      apiToken: settings[`${p}_api_token`] || "",
      // Tỉ giá TRUNG TÂM từ Quản lý tiền tệ (gom 2026-11-22): cả 3 bề mặt
      // dùng chung tỉ giá cộng tiền nạp — khoá *_usd_vnd_rate riêng của
      // từng cổng đã bỏ, không còn nơi nào đọc.
      rate: fxDepositRate(settings, "USD").rate,
      bank: resolveBotBank(settings, p),
    };
  }
  return {
    surface,
    enabled: settings.sepay_enabled !== "0",
    secret: settings.sepay_secret || "",
    authType: settings.sepay_auth_type || "apikey",
    apiToken: settings.sepay_api_token || "",
    rate: fxDepositRate(settings, "USD").rate, // tỉ giá trung tâm (xem nhánh cổng bot ở trên)
    bank: await resolveSepayBank(),
  };
}

export async function createSepayIntent(
  userId: number,
  vndAmountIn: number,
  via: string,
  surface: SepaySurface = "main",
): Promise<
  | { ok: true; code: string; amountVnd: number; vndAmount: number; bank: { name: string; account: string; holder: string; qr: string | null }; content: string }
  | { ok: false; error: SepayIntentError }
> {
  const settings = await getSettings();
  const gw = await resolveSepayGateway(surface, settings);
  if (!gw.enabled) return { ok: false, error: "disabled" };
  const minVnd = parseInt(settings.deposit_min || "") || 0;
  const vndAmount = Math.floor(Number(vndAmountIn || 0));
  if (!Number.isFinite(vndAmount) || vndAmount < 1 || vndAmount < minVnd) return { ok: false, error: "min" };
  const bank = gw.bank;
  if (!bank) return { ok: false, error: "bank" };
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { depositCode: true } });
  if (!user) return { ok: false, error: "user" };
  // GĐ3: số VNĐ khách chuyển = ĐÚNG số VNĐ của lệnh (Deposit.amount) —
  // khớp lệnh theo đúng số này, cộng đúng số này, không quy đổi ở đâu cả.
  const content = depositContent(user.depositCode, sepayPrefixFor(settings, surface));
  // QR của lệnh: ảnh admin tự tải lên cho tài khoản nhận, không có thì sinh
  // VietQR từ ngân hàng/số tài khoản/nội dung (cùng cách trang nạp hiển thị).
  // Bản chụp ngân hàng + QR lưu vào providerData để get_deposit (MCP) dựng
  // lại đúng thông tin thanh toán của lệnh này kể cả khi admin đổi ngân
  // hàng mặc định sau đó. Webhook chỉ đọc sepayIntent + vndAmount + gw.
  // usdCents để trống: cột đó chỉ còn là dấu vết cổng quốc tế (Boltcoin).
  const qr = sepayQrFor(bank, content);
  const dep = await prisma.deposit.create({
    data: {
      code: "TMP", userId, method: "BANK", amount: vndAmount, bonus: 0, status: "PENDING", auto: true,
      content, usdCents: null,
      providerData: JSON.stringify({
        sepayIntent: true, vndAmount, currency: "VND", via, gw: surface,
        bankName: bank.name, bankAccount: bank.account, bankHolder: bank.holder, bankQr: qr,
      }),
    },
  });
  const code = genCode("NAP", dep.id);
  await prisma.deposit.update({ where: { id: dep.id }, data: { code } });
  return { ok: true, code, amountVnd: vndAmount, vndAmount, bank: { name: bank.name, account: bank.account, holder: bank.holder, qr }, content };
}

/** Tạo lệnh nạp từ số VNĐ khách nhập — GĐ3: chính là createSepayIntent
 *  (mọi lệnh nạp SePay đều nhập bằng VNĐ). Giữ tên hàm cho các tầng gọi
 *  cũ (bot Discord); thêm sàn cứng 1.000đ của luồng này. */
export async function createSepayIntentFromVnd(
  userId: number,
  vndAmount: number,
  via: string,
  surface: SepaySurface,
): Promise<
  | { ok: true; code: string; amountVnd: number; vndAmount: number; bank: { name: string; account: string; holder: string; qr: string | null }; content: string }
  | { ok: false; error: SepayIntentError }
> {
  const vnd = Math.floor(Number(vndAmount || 0));
  if (!Number.isFinite(vnd) || vnd < 1000) return { ok: false, error: "min" };
  return createSepayIntent(userId, vnd, via, surface);
}

/** Parse providerData của một Deposit (an toàn khi rỗng/hỏng). */
export function sepayDataOf(dep: { providerData?: string | null }): Record<string, any> {
  try {
    return dep.providerData ? JSON.parse(dep.providerData) : {};
  } catch {
    return {};
  }
}

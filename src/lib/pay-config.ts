// Cấu hình CỔNG THANH TOÁN TRỰC TIẾP của bot — lưu ở bảng Setting trong DB
// puni_store, quản trị qua Mini App (khu "Cổng thanh toán"). Bot chỉ ĐỌC.
// Cơ chế (đúng bot cũ): khách chuyển khoản theo mã đơn -> tiền về được xác
// nhận qua webhook cổng hoặc admin bấm xác nhận -> bot mới giao hàng.
// KHÔNG có số dư/ví khách trong bot này.
import type { PrismaClient } from "@prisma/client";

export const PAY_KEYS = {
  enabled: "pay_enabled",
  provider: "pay_provider",
  bankCode: "pay_bank_code",
  bankAccount: "pay_bank_account",
  bankHolder: "pay_bank_holder",
  webhookSecret: "pay_webhook_secret", // lưu MÃ HOÁ (secret-box), isSecret=true
  sessionMinutes: "pay_session_minutes",
} as const;

export interface PayConfig {
  enabled: boolean;
  provider: string;
  bankCode: string;
  bankAccount: string;
  bankHolder: string;
  sessionMinutes: number;
}

export async function getPayConfig(db: PrismaClient): Promise<PayConfig> {
  const rows = await db.setting.findMany({
    where: { key: { in: Object.values(PAY_KEYS) } },
    select: { key: true, value: true },
  });
  const m = new Map(rows.map((r) => [r.key, r.value]));
  const session = parseInt(m.get(PAY_KEYS.sessionMinutes) ?? "", 10);
  return {
    enabled: m.get(PAY_KEYS.enabled) === "1",
    provider: m.get(PAY_KEYS.provider) ?? "",
    bankCode: (m.get(PAY_KEYS.bankCode) ?? "").trim(),
    bankAccount: (m.get(PAY_KEYS.bankAccount) ?? "").trim(),
    bankHolder: (m.get(PAY_KEYS.bankHolder) ?? "").trim(),
    sessionMinutes: Number.isFinite(session) && session >= 1 && session <= 1440 ? session : 15,
  };
}

/** Cổng dùng được = bật + đủ thông tin ngân hàng nhận. Thiếu = fail-closed. */
export function payReady(cfg: PayConfig): boolean {
  return cfg.enabled && cfg.bankCode.length > 0 && cfg.bankAccount.length > 0;
}

/** Ảnh QR VietQR (img.vietqr.io) dựng từ cấu hình cổng; thiếu dữ liệu -> null. */
export function vietqrUrl(cfg: PayConfig, amountVnd: bigint, orderCode: string): string | null {
  if (!cfg.bankCode || !cfg.bankAccount) return null;
  const base = `https://img.vietqr.io/image/${encodeURIComponent(cfg.bankCode)}-${encodeURIComponent(cfg.bankAccount)}-compact2.png`;
  const qs = new URLSearchParams({
    amount: amountVnd.toString(),
    addInfo: orderCode,
  });
  if (cfg.bankHolder) qs.set("accountName", cfg.bankHolder);
  return `${base}?${qs.toString()}`;
}

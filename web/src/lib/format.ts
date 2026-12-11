/** Tiền của hệ thống = VNĐ NGUYÊN (lệnh Tín 2026-11-28 — GĐ3 chuyển toàn
 *  bộ tiền lõi từ USD cent sang VNĐ): mọi giá/ví/đơn lưu dạng số nguyên
 *  đồng. vnd(15080) = "15.080đ". Quy đổi ngoại tệ (USDT ở cổng Boltcoin,
 *  EUR của nhà cung cấp) chỉ diễn ra TẠI CỔNG/driver, không rò ra đây. */
/** Parse số tiền admin/khách nhập theo VNĐ -> số nguyên đồng.
 *  Chấp nhận "15080", "15.080", "15,080", "15.080đ", khoảng trắng;
 *  hậu tố lẻ 1–2 số sau dấu phân cách cuối ("15.5") được làm tròn. */
export const parseVnd = (v: unknown): number => {
  let t = String(v ?? "").trim().replace(/[đ₫\s]/gi, "").replace(/vnd$/i, "");
  if (!t) return 0;
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) t = t.replace(/[.,]/g, "");
  else if (/^\d+$/.test(t)) { /* nguyên */ }
  else if (/^\d+[.,]\d{1,2}$/.test(t)) t = t.replace(",", ".");
  else return 0;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};
/** Như parseVnd nhưng giữ dấu (điều chỉnh số dư có thể trừ tiền). */
export const parseVndSigned = (v: unknown): number => {
  const t = String(v ?? "").trim();
  const neg = t.startsWith("-");
  const n = parseVnd(t.replace("-", ""));
  return neg ? -n : n;
};
/** Giá trị cho ô input tiền: VNĐ nguyên -> chuỗi số nguyên ("15080"). */
export const vndInput = (vnd: number): string => String(Math.round(vnd || 0));
/** Định dạng VNĐ: phân cách nghìn dấu chấm kiểu VN + hậu tố đ. */
export const vnd = (n: number) => `${new Intl.NumberFormat("vi-VN").format(Math.round(n || 0))}đ`;
/** Làm tròn một GIÁ BÁN (VNĐ) về bội 1.000đ gần nhất, sàn 1.000đ để
 *  không ra giá 0đ. Dùng cho nút "Làm tròn giá" bấm tay theo từng gói
 *  (lệnh Tín 2026-11-15: muốn làm tròn gói nào thì bấm gói đó — KHÔNG
 *  tự động áp cho mọi giá; bản VNĐ của luật làm tròn về số nguyên đô cũ). */
export const roundSellVnd = (n: number): number => {
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(1000, Math.round(n / 1000) * 1000);
};
export const num = (n: number) => new Intl.NumberFormat("vi-VN").format(n);
export const dt = (d: Date | string) =>
  new Date(d).toLocaleString("vi-VN", { hour12: false, timeZone: "Asia/Ho_Chi_Minh" });
export const dshort = (d: Date | string) =>
  new Date(d).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

// Giam gia theo cap bac DA BO HAN khoi duong tinh gia (chi con flash
// sale + ma giam + Pass); cac khoa level_discount_* cung da xoa khoi
// DEFAULT_SETTINGS 2026-11-23 vi khong con noi nao doc.
export const LEVEL_NAME: Record<string, string> = {
  MEMBER: "Thành viên",
  RESELLER: "Đại lý",
  AGENCY: "Tổng đại lý",
  VIP: "VIP",
};

/** Danh sách ảnh của sản phẩm premium: mảng images (JSON) — rỗng thì dùng imageUrl cũ. */
export function productImages(images: string | null | undefined, imageUrl?: string | null): string[] {
  if (images) {
    try {
      const arr = JSON.parse(images);
      if (Array.isArray(arr)) {
        const list = arr.map((x) => String(x || "").trim()).filter(Boolean);
        if (list.length) return list;
      }
    } catch { /* JSON hỏng -> rơi xuống imageUrl */ }
  }
  return imageUrl ? [imageUrl] : [];
}

export const PRE_STATUS: Record<string, { label: string; cls: string }> = {
  AWAITING_PAYMENT: { label: "Chờ thanh toán", cls: "bg-amber-100 text-amber-800" },
  PENDING: { label: "Chờ giao", cls: "bg-amber-100 text-amber-800" },
  PAID: { label: "Đã thanh toán", cls: "bg-blue-100 text-blue-800" },
  DELIVERED: { label: "Đã giao", cls: "bg-emerald-100 text-emerald-800" },
  COMPLETED: { label: "Hoàn thành", cls: "bg-emerald-100 text-emerald-800" },
  WARRANTY: { label: "Đang bảo hành", cls: "bg-indigo-100 text-indigo-800" },
  CANCELED: { label: "Đã huỷ", cls: "bg-rose-100 text-rose-800" },
  REFUNDED: { label: "Đã hoàn tiền", cls: "bg-slate-200 text-slate-700" },
};
export const DEP_STATUS: Record<string, { label: string; cls: string }> = {
  PENDING: { label: "Chờ duyệt", cls: "bg-amber-100 text-amber-800" },
  APPROVED: { label: "Đã cộng tiền", cls: "bg-emerald-100 text-emerald-800" },
  REJECTED: { label: "Bị từ chối", cls: "bg-rose-100 text-rose-800" },
};
export const DEP_METHOD: Record<string, string> = {
  BANK: "Ngân hàng", MOMO: "MoMo", CARD: "Thẻ cào", USDT: "USDT", PAYPAL: "PayPal", STRIPE: "Stripe",
};

/** Thời gian tương đối kiểu "3 giờ trước" — hiện dưới mốc thời gian tuyệt đối trong bảng. */
export function relTime(d: Date | string): string {
  const ms = Date.now() - new Date(d).getTime();
  const m = Math.floor(ms / 60000);
  if (m < 1) return "vừa xong";
  if (m < 60) return `${m} phút trước`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} giờ trước`;
  const day = Math.floor(h / 24);
  if (day < 30) return `${day} ngày trước`;
  const mon = Math.floor(day / 30);
  if (mon < 12) return `${mon} tháng trước`;
  return `${Math.floor(mon / 12)} năm trước`;
}


export function genCode(prefix: string, id: number) {
  return `${prefix}${100000 + id}`;
}

/** Tiền tố mã đơn (lệnh Tín 2026-11-29 13:41 EST): đơn MỚI mint bằng
 *  tiền tố mới — PremiumOrder "PUNI" (thay "PRE"). Đơn CŨ giữ nguyên
 *  mã đã lưu, TUYỆT ĐỐI không viết lại. Mọi tra cứu theo mã trong hệ
 *  là exact-match trên mã đã lưu (không validate tiền tố) nên cả hai
 *  thế hệ đều tra/huỷ được; helper dưới đây chốt cứng hợp đồng nhận
 *  diện đó cho test và các điểm validate về sau. (Mã PUNISALE của
 *  Stock Sale đã gỡ hẳn 2026-12-04 cùng cơ chế Stock Sale.) */
export const PREMIUM_ORDER_PREFIX = "PUNI";
export const PREMIUM_ORDER_CODE_RE = /^(?:PUNI|PRE)\d{6,}$/;
export const isPremiumOrderCode = (code: unknown): boolean =>
  PREMIUM_ORDER_CODE_RE.test(String(code ?? "").trim().toUpperCase());

export function randomKey(bytes = 24) {
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let s = "";
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  arr.forEach((b) => (s += chars[b % chars.length]));
  return s;
}

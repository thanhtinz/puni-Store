/** Format tiền VNĐ: dấu chấm phân cách nghìn, hậu tố "đ". */
export function formatVnd(amount: bigint | number): string {
  const n = typeof amount === "bigint" ? amount : BigInt(Math.trunc(amount));
  const neg = n < 0n;
  const digits = (neg ? -n : n).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "-" : ""}${grouped}đ`;
}

/** Múi giờ hiển thị DUY NHẤT của bot: giờ Việt Nam. Mọi format ngày giờ
 * cho người dùng/log đều đi qua hằng số này (tường minh trong từng lần
 * format, không phụ thuộc TZ của máy chạy). */
export const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

/** Định dạng thời gian dd/MM/yyyy HH:mm theo giờ Việt Nam (Asia/Ho_Chi_Minh). */
export function formatVnDateTime(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: VN_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}`;
}

/** Stamp log yyyy-MM-dd HH:mm:ss theo giờ Việt Nam — thay toISOString()
 * (luôn UTC, lệch 7 tiếng so với giờ VN) trong logger. */
export function formatVnLogStamp(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: VN_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

/** Sinh mã đơn PUNI<100000+seq> — seq lấy từ tầng gọi (số thứ tự đơn trong DB mới). */
export function makeOrderCode(seq: number): string {
  if (!Number.isInteger(seq) || seq < 0) throw new Error("seq mã đơn không hợp lệ");
  return `PUNI${100000 + seq}`;
}

/** Format tiền VNĐ: dấu chấm phân cách nghìn, hậu tố "đ". */
export function formatVnd(amount: bigint | number): string {
  const n = typeof amount === "bigint" ? amount : BigInt(Math.trunc(amount));
  const neg = n < 0n;
  const digits = (neg ? -n : n).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "-" : ""}${grouped}đ`;
}

/** Sinh mã đơn PUNI<100000+seq> — seq lấy từ tầng gọi (số thứ tự đơn trong DB mới). */
export function makeOrderCode(seq: number): string {
  if (!Number.isInteger(seq) || seq < 0) throw new Error("seq mã đơn không hợp lệ");
  return `PUNI${100000 + seq}`;
}

/** Lọc chuỗi KỸ THUẬT của Next khỏi thông báo flash (?msg=/?err=).
 *
 *  Lớp phòng thủ thứ hai cho sự cố rò "NEXT_REDIRECT" (2026-11-28):
 *  dù một đường nào đó còn sót và nhét chuỗi tín hiệu của Next vào
 *  tham số thông báo, bề mặt hiển thị (toast DashFlash, trang cầu
 *  nối /d/saved, hộp lỗi ở trang đăng nhập) cũng KHÔNG in chuỗi kỹ
 *  thuật đó cho người dùng — coi như không có thông báo. Module
 *  thuần, không import gì, dùng được cả phía server lẫn client. */
export function isNextSignalText(v: string | null | undefined): boolean {
  if (!v) return false;
  const t = v.trim();
  return t.startsWith("NEXT_REDIRECT") || t.startsWith("NEXT_NOT_FOUND");
}

/** Trả lại văn bản an toàn để hiển thị; chuỗi tín hiệu Next -> null. */
export function sanitizeFlashText(v: string | null | undefined): string | null {
  if (!v) return null;
  return isNextSignalText(v) ? null : v;
}

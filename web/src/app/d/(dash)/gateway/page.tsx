import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Route CŨ: trang cấu hình cổng thanh toán của BOT CŨ (bộ khoá
 *  discord_pay_* / discord_boltcoin_* ở DB web shop). Bot cũ đã bị xoá
 *  hoàn toàn khi tách sang repo puni-Store (2026-11-29/30) — trang
 *  này là đồ thừa vô chủ. Tín chốt 2026-11-30: "Chỉ có 1 cổng thanh
 *  toán của bot thôi gồm sepay và boltcoin" — cổng duy nhất của bot
 *  Puni Store nằm ở /tinklh/congthanhtoan (route nội bộ
 *  /d/puni-gateway; cấu hình lưu ở DB puni_store).
 *  Giữ redirect để link cũ không gãy; không còn form cấu hình ở đây.
 *  Các endpoint webhook cũ (/api/webhooks/sepay/discord,
 *  /api/webhooks/boltcoin/discord) vẫn đọc khoá đã lưu và fail-closed
 *  như cũ — không bề mặt sống nào tạo đơn qua chúng nữa. */
export default function OldGatewayMoved() {
  redirect("/tinklh/congthanhtoan");
}

/**
 * Chạy MỘT lần khi tiến trình web khởi động (Next.js instrumentation).
 *
 * Tắt cơ chế tự chọn họ địa chỉ (Happy Eyeballs / autoSelectFamily)
 * mặc định của Node 24: trên VPS production route IPv6 bị hỏng nên cơ
 * chế này làm MỌI kết nối ra ngoài theo hostname treo/timeout dù IPv4
 * chạy tốt — đã kiểm chứng 2026-11-16 (fetch tới api.telegram.org treo
 * cứng khi bật, trả lời trong ~1 giây khi tắt; bot Telegram từng treo
 * ở bước đăng nhập vì đúng lỗi này). Các lời gọi ra ngoài của web
 * (API nhà cung cấp, Telegram báo tin, kiểm tra kết nối bot...) đều đi qua đây.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { setDefaultAutoSelectFamily } = await import("node:net");
    setDefaultAutoSelectFamily(false);
  }
}

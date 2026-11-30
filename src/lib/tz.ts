// Ghim múi giờ tiến trình = giờ Việt Nam ngay khi module này được import.
// Entry point PHẢI import module này ĐẦU TIÊN (trước mọi module khác) để
// mọi Date "giờ địa phương" trong tiến trình (và thư viện bên thứ ba) đều
// theo Asia/Ho_Chi_Minh. Đây là lớp nền nhất quán nội bộ — hiển thị cho
// người dùng vẫn format tường minh qua VN_TIME_ZONE trong lib/format,
// không phụ thuộc vào biến này.
process.env.TZ = "Asia/Ho_Chi_Minh";

export {};

"use client";

import "./globals.css";
import StatusPage, { IconAlert, statusBtnGhost, statusBtnGhostStyle } from "@/components/status-page";

/**
 * LỚP LỖI CUỐI CÙNG (Tín lệnh 2026-12-04 22:29): khi chính root
 * layout sập, error.tsx thường không cứu được — global-error tự
 * dựng <html>/<body> và hiện cùng khung StatusPage 500. Vì layout
 * gốc đã hỏng nên trang này tự import globals.css và dùng thẻ <a>
 * thường thay cho Link.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="vi">
      <body style={{ margin: 0, background: "#F5F7FA" }}>
        <StatusPage
          code="500"
          title="Đã xảy ra lỗi"
          message="Hệ thống vừa gặp sự cố ngoài ý muốn. Bạn thử tải lại trang — nếu vẫn lỗi, hãy liên hệ hỗ trợ và gửi kèm mã sự cố bên dưới."
          icon={<IconAlert />}
          actions={
            <>
              <button type="button" onClick={() => reset()} className="btn btn-primary">Thử lại</button>
              <a href="/" className={statusBtnGhost} style={statusBtnGhostStyle}>Về trang chủ</a>
              <a href="/support" className={statusBtnGhost} style={statusBtnGhostStyle}>Trung tâm hỗ trợ</a>
            </>
          }
          footnote={error?.digest ? <>Mã sự cố: <span className="font-mono">{error.digest}</span></> : undefined}
        />
      </body>
    </html>
  );
}

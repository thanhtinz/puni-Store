"use client";

import Link from "next/link";
import StatusPage, { IconAlert, statusBtnGhost, statusBtnGhostStyle } from "@/components/status-page";

/**
 * TRANG LỖI 500 có giao diện (Tín lệnh 2026-12-04 22:29): boundary
 * lỗi của App Router — mọi lỗi render/handler phía khách rơi vào
 * đây thay cho màn hình lỗi trơ trụi của Next. Nút "Thử lại" gọi
 * reset() để render lại đoạn bị lỗi; mã sự cố (digest) hiện nhỏ ở
 * chân thẻ để khách đọc cho hỗ trợ khi cần.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <StatusPage
      code="500"
      title="Đã xảy ra lỗi"
      message="Hệ thống vừa gặp sự cố ngoài ý muốn. Bạn thử tải lại trang — nếu vẫn lỗi, hãy liên hệ hỗ trợ và gửi kèm mã sự cố bên dưới."
      icon={<IconAlert />}
      actions={
        <>
          <button type="button" onClick={() => reset()} className="btn btn-primary">Thử lại</button>
          <Link href="/" className={statusBtnGhost} style={statusBtnGhostStyle}>Về trang chủ</Link>
          <Link href="/support" className={statusBtnGhost} style={statusBtnGhostStyle}>Trung tâm hỗ trợ</Link>
        </>
      }
      footnote={error?.digest ? <>Mã sự cố: <span className="font-mono">{error.digest}</span></> : undefined}
    />
  );
}

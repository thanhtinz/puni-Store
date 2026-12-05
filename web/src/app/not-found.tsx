import Link from "next/link";
import { getServerI18n } from "@/lib/lang-server";
import StatusPage, { IconSearchX, statusBtnGhost, statusBtnGhostStyle } from "@/components/status-page";

/**
 * TRANG 404 có giao diện (Tín lệnh 2026-12-04 22:29): dùng khung
 * StatusPage chung của web (thẻ trắng, mã lỗi gradient xanh, icon
 * SVG) — Next tự trả đúng mã HTTP 404 cho file này.
 */
export default async function NotFound() {
  const { L } = await getServerI18n();
  return (
    <StatusPage
      code="404"
      title={L("Không tìm thấy trang")}
      message={L("Trang bạn tìm không tồn tại hoặc đã được di chuyển. Kiểm tra lại đường link, hoặc quay về trang chủ để tiếp tục mua sắm.")}
      icon={<IconSearchX />}
      actions={
        <>
          <Link href="/" className="btn btn-primary">{L("Về trang chủ")}</Link>
          <Link href="/support" className={statusBtnGhost} style={statusBtnGhostStyle}>{L("Trung tâm hỗ trợ")}</Link>
        </>
      }
    />
  );
}

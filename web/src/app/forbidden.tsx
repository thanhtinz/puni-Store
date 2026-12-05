import Link from "next/link";
import { getServerI18n } from "@/lib/lang-server";
import StatusPage, { IconLock, statusBtnGhost, statusBtnGhostStyle } from "@/components/status-page";

/**
 * TRANG 403 có giao diện (Tín lệnh 2026-12-04 22:29): file quy ước
 * forbidden.tsx của Next 15 — render mỗi khi code gọi forbidden()
 * (cần experimental.authInterrupts trong next.config.mjs), HTTP
 * trả đúng 403. Khung StatusPage chung với 404/500.
 */
export default async function Forbidden() {
  const { L } = await getServerI18n();
  return (
    <StatusPage
      code="403"
      title={L("Không có quyền truy cập")}
      message={L("Tài khoản của bạn không có quyền xem trang này. Nếu bạn cho rằng đây là nhầm lẫn, hãy liên hệ hỗ trợ để được kiểm tra lại.")}
      icon={<IconLock />}
      actions={
        <>
          <Link href="/" className="btn btn-primary">{L("Về trang chủ")}</Link>
          <Link href="/support" className={statusBtnGhost} style={statusBtnGhostStyle}>{L("Trung tâm hỗ trợ")}</Link>
        </>
      }
    />
  );
}

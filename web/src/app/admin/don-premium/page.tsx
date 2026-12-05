import { PageHead, Flash } from "@/components/ui";
import { AdminOrdersView, type AdminOrdersSp } from "@/components/admin-orders";
import { getServerI18n } from "@/lib/lang-server";
import { regularPremiumWhere } from "@/lib/order-scope";

export const dynamic = "force-dynamic";

/** Đơn Premium thường: hàng đợi này chỉ chứa đơn Premium THƯỜNG (tách
 *  khu) — đơn Discord xử lý ở khu admin riêng của chúng
 *  (regularPremiumWhere). Chỉ lọc DANH SÁCH — trang chi tiết
 *  /admin/don-premium/[id] vẫn mở được mọi đơn thuộc họ Premium.
 *  Khung danh sách dùng chung AdminOrdersView theo mẫu trang Đơn
 *  khu Discord (lệnh Tín 2026-11-17), thêm select Nguồn của khu này. */
export default async function AdminPremiumOrders({ searchParams: searchParamsPromise }: { searchParams: Promise<AdminOrdersSp & { msg?: string; err?: string }> }) {
  const searchParams = await searchParamsPromise;
  const { L, Ld } = await getServerI18n(null);
  const source = ["WEB", "DISCORD", "TELEGRAM"].includes(searchParams.source || "") ? searchParams.source! : "";
  return (
    <div>
      <PageHead title={L("Đơn Premium")} />
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
      <AdminOrdersView
        basePath="/admin/don-premium"
        baseWhere={regularPremiumWhere()}
        sp={searchParams}
        searchPlaceholder={L("Mã đơn, khách...")}
        emptyText={L("Không có đơn nào")}
        extraSelect={{
          name: "source", label: L("Nguồn"), value: source,
          options: [
            { value: "", label: L("Tất cả nguồn") },
            { value: "WEB", label: "Web" },
            { value: "DISCORD", label: "Discord" },
            { value: "TELEGRAM", label: "Telegram" },
          ],
        }}
        extraWhere={source ? { source } : {}}
        sourceBadges
      />
    </div>
  );
}

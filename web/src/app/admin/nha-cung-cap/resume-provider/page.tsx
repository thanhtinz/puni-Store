import { completePendingProviderSave } from "@/app/actions/admin";

export const dynamic = "force-dynamic";

/** Điểm quay lại sau step-up khi lưu nhà cung cấp có API key mới:
 *  adminSaveProvider đã gói form vào phiên chờ trước khi chuyển sang
 *  /step-up; trang này (luôn redirect, không render gì) lấy phiên chờ
 *  ra và hoàn tất việc lưu — dữ liệu đã nhập không bị mất. */
export default async function ResumeProviderSavePage() {
  await completePendingProviderSave();
  return null;
}

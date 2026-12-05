"use server";

import { redirect } from "next/navigation";
import { requireAdmin, assertStepUp } from "@/lib/auth";
import { setSetting } from "@/lib/settings";
import { fetchAndCompare, queueSystemUpdate, readUpdateStatus } from "@/lib/self-update";

/** Hành động của tab Cập nhật (trang Hệ thống): kiểm tra bản mới ngay trong
 *  trang (không nhảy sang GitHub) + kích hoạt tiến trình tự cập nhật phía
 *  máy chủ. Cập nhật là thao tác nhạy cảm → bắt xác thực lại (step-up). */

const PAGE = "/admin/he-thong?tab=cap-nhat";

function back(params: Record<string, string>): never {
  const q = new URLSearchParams(params);
  redirect(`${PAGE}&${q.toString()}`);
}

export async function checkForUpdatesAction() {
  await requireAdmin();
  try {
    const check = await fetchAndCompare();
    await setSetting("update_check_json", JSON.stringify(check));
    if (check.behind > 0) back({ msg: `Có bản mới trên GitHub: đang thiếu ${check.behind} commit (bản mới nhất ${check.remote}).` });
    back({ msg: "Đã kiểm tra — hệ thống đang chạy bản mới nhất." });
  } catch (e: any) {
    const code = String(e?.message || "");
    if (code === "NO_GITHUB_ACCESS") back({ err: "Máy chủ chưa kết nối được kho GitHub (thiếu khoá truy cập của máy chủ). Hãy báo quản trị viên hệ thống thêm Deploy key cho máy chủ." });
    if (code === "NETWORK") back({ err: "Máy chủ không kết nối được tới GitHub (lỗi mạng). Thử lại sau ít phút." });
    back({ err: "Không kiểm tra được bản mới. Thử lại sau." });
  }
}

export async function startSystemUpdateAction() {
  const admin = await requireAdmin();
  await assertStepUp(admin.id, PAGE);
  const st = readUpdateStatus();
  if (st && (st.state === "running" || st.state === "queued")) {
    back({ err: "Đang có một lượt cập nhật chạy — chờ lượt đó xong đã." });
  }
  try {
    queueSystemUpdate(admin.username);
  } catch {
    back({ err: "Không ghi được lệnh cập nhật lên máy chủ. Thử lại sau." });
  }
  back({ msg: "Đã bắt đầu cập nhật — trang tự làm mới, hệ thống sẽ khởi động lại khi xong." });
}

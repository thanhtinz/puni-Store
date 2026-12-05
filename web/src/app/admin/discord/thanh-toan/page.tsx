import { requireAdminPage } from "@/lib/auth";
import { PageHead } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * ĐÃ CHUYỂN NHÀ (2026-11-30): cấu hình cổng thanh toán của Bot
 * Puni Store nay nằm ở WEB VẬN HÀNH BOT (dashboard store.puni.bot,
 * trang /puni-gateway) — Tín chốt dẹp bề mặt shop khỏi
 * store.puni.bot, và trên chính host store.puni.bot thì /admin đã
 * đóng hẳn (middleware chuyển về bề mặt vận hành bot). Trang này
 * chỉ còn là biển chỉ đường cho ai mở từ host khác; cấu hình thật
 * + action lưu nằm ở src/app/d/(dash)/puni-gateway/.
 */
export default async function AdminPuniPayMovedPage() {
  await requireAdminPage();
  return (
    <div>
      <PageHead title="Cổng thanh toán — Bot Puni Store" desc="Trang này đã chuyển về web vận hành bot." />
      <div className="card p-5 text-sm leading-6 text-slate-600">
        Cấu hình cổng thanh toán của Bot Puni Store đã chuyển sang web vận hành bot:{" "}
        <a className="font-semibold text-brand-700 underline" href="https://store.puni.bot/puni-gateway">
          store.puni.bot/puni-gateway
        </a>{" "}
        (đăng nhập bằng Discord — chỉ chủ shop). Mini App vẫn chỉ xem lịch sử thanh toán như cũ.
      </div>
    </div>
  );
}

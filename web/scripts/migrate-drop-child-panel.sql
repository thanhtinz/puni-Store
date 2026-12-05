-- ============================================================================
-- DI TRÚ PRODUCTION: XOÁ PANEL CON HOÀN TOÀN (bảng + cột) — BNT Shop
-- Lệnh Tín 2026-11-21: xoá hẳn panel con, cả code lẫn bảng/cột DB (Q11 đặc tả
-- đa tiền tệ v1, chốt mạnh hơn đề xuất). Web chưa công khai, chưa có khách
-- thật → cắt thẳng, không giai đoạn chuyển tiếp.
--
-- THỨ TỰ CHẠY (bắt buộc):
--   1. Deploy code của 2 commit "Gỡ panel con (code)" + "Gỡ panel con
--      (schema)" lên production TRƯỚC (code mới không còn đọc/ghi panelId;
--      code cũ vẫn filter panelId nên KHÔNG chạy SQL này trước khi deploy).
--   2. Chạy file này MỘT lần vào DB production (psql hoặc prisma db execute).
--   3. Sau khi chạy: `npx prisma generate` trên server (client đã khớp schema
--      mới từ bước 1 nên bước này chỉ là kiểm tra chéo) + mở web kiểm tra
--      nhanh trang chủ / Premium / đăng nhập admin.
--
-- KIỂM TRA TRƯỚC KHI CHẠY (chạy tay, ghi lại số liệu vào báo cáo đợt cắt):
--   SELECT count(*) FROM "ChildPanel";
--   SELECT count(*) FROM "User"          WHERE "panelId" IS NOT NULL;
--   SELECT count(*) FROM "PremiumOrder"  WHERE "panelId" IS NOT NULL;
--   SELECT count(*) FROM "SmmOrder"      WHERE "panelId" IS NOT NULL;
--   SELECT count(*) FROM "DiscountCode"  WHERE "panelId" IS NOT NULL;
--   (mọi dòng có panelId khác null sẽ mất dấu liên kết panel khi cột bị xoá —
--   bản thân dòng dữ liệu KHÔNG bị xoá, chỉ mất cột.)
--
-- CỐ Ý KHÔNG XOÁ (điểm chặn đã báo cáo, chờ quyết định riêng):
--   - "AuditLog"."panelId" + index của nó: cột nằm trong công thức hash chain
--     bất biến (lib/audit.ts bodyOf/verifyAuditChain đọc lại từ DB). Xoá cột
--     sẽ làm verify chuỗi audit cũ không tính lại được. Phương án đề xuất:
--     sửa bodyOf dùng hằng "" thay cho panelId rồi mới drop cột — làm ở đợt
--     riêng sau khi kiểm chứng chuỗi trên production.
--   - Giá trị enum PANEL_COMMISSION / PANEL_FEE của TransactionType:
--     PostgreSQL không xoá được giá trị enum tại chỗ (phải dựng lại type +
--     cast toàn bảng) — giữ nguyên vô hại, không code nào ghi nữa.
--   - Cột "commission" trên "PremiumOrder"/"SmmOrder": không phải cột panelId,
--     admin stats vẫn đọc tổng — ngoài phạm vi đợt này.
-- ============================================================================

BEGIN;

-- 1) Gỡ cột panelId (+ FK/index phụ thuộc tự rơi theo cột) ở các bảng liên quan
ALTER TABLE "User"           DROP COLUMN IF EXISTS "panelId";
ALTER TABLE "SmmService"     DROP COLUMN IF EXISTS "panelId";
ALTER TABLE "SmmOrder"       DROP COLUMN IF EXISTS "panelId";
ALTER TABLE "PremiumProduct" DROP COLUMN IF EXISTS "panelId";
ALTER TABLE "PremiumOrder"   DROP COLUMN IF EXISTS "panelId";
ALTER TABLE "ContactWidget"  DROP COLUMN IF EXISTS "panelId";
ALTER TABLE "DiscountCode"   DROP COLUMN IF EXISTS "panelId";
ALTER TABLE "Post"           DROP COLUMN IF EXISTS "panelId";
ALTER TABLE "IpBan"          DROP COLUMN IF EXISTS "panelId";
ALTER TABLE "FlashSale"      DROP COLUMN IF EXISTS "panelId";
ALTER TABLE "LoginEvent"     DROP COLUMN IF EXISTS "panelId";
ALTER TABLE "AiCheckLog"     DROP COLUMN IF EXISTS "panelId";

-- 2) Index/unique mới khớp schema sau gỡ (các index cũ chứa panelId đã rơi
--    cùng cột ở bước 1)
CREATE UNIQUE INDEX IF NOT EXISTS "IpBan_ip_key" ON "IpBan"("ip");
CREATE INDEX IF NOT EXISTS "FlashSale_active_startsAt_endsAt_idx"
  ON "FlashSale"("active", "startsAt", "endsAt");
CREATE INDEX IF NOT EXISTS "AiCheckLog_createdAt_idx" ON "AiCheckLog"("createdAt");

-- 3) Xoá 5 bảng panel (FK từ các bảng này trỏ ra User/SmmService/
--    PremiumVariant tự rơi cùng bảng; FK trỏ VÀO ChildPanel đã mất cùng cột
--    panelId ở bước 1)
DROP TABLE IF EXISTS "PanelServicePrice";
DROP TABLE IF EXISTS "PanelPremiumPrice";
DROP TABLE IF EXISTS "PanelStaff";
DROP TABLE IF EXISTS "PanelBankAccount";
DROP TABLE IF EXISTS "ChildPanel";

COMMIT;

/**
 * Ánh xạ THUẦN trạng thái đơn Puni Store -> thanh tiến trình cho
 * mặt khách /user (Đợt A, Tín lệnh 2026-11-30 19:04 EST).
 *
 * Enum trạng thái Order HIỆN HÀNH (khớp PUNI_ORDER_STATUSES trong
 * lib/puni-store-db.ts và Prisma schema phía bot puni-Store):
 *   PENDING, AWAITING_PAYMENT, PAID, DELIVERED, COMPLETED,
 *   CANCELED, REFUNDED.
 * KHÔNG có PARTIAL (đã bỏ theo chốt hoá đơn 2026-11-29) và KHÔNG
 * có EXPIRED/FAILED ở tầng Order: EXPIRED/FAILED chỉ là trạng
 * thái phiên thanh toán Boltcoin/SePay — poller của bot huỷ đơn
 * hết hạn thành CANCELED, nên nhánh "hết hạn" của khách chính là
 * CANCELED. Hàm này không bịa thêm trạng thái nào ngoài enum.
 *
 * Thanh tuyến tính 5 bước:
 *   Đã tạo -> Chờ thanh toán -> Đã thanh toán -> Đang giao -> Hoàn tất
 *   - PENDING: đơn lõi đang xử lý trước khi chốt chờ thanh toán —
 *     bước "Chờ thanh toán" là bước hiện tại.
 *   - AWAITING_PAYMENT: bước "Chờ thanh toán" hiện tại.
 *   - PAID: 2 bước đầu đã xong, "Đã thanh toán" hiện tại.
 *   - DELIVERED: "Đang giao" hiện tại (nội dung đã giao nằm ở chi
 *     tiết đơn), "Hoàn tất" là bước chốt cuối chưa qua.
 *   - COMPLETED: cả 5 bước đã xong.
 * Nhánh KẾT THÚC RIÊNG (không ép vào thanh tuyến tính):
 *   CANCELED -> "Đã huỷ" (gồm cả đơn hết hạn do poller huỷ),
 *   REFUNDED -> "Đã hoàn tiền",
 *   trạng thái lạ -> "Không rõ trạng thái" (fail-closed hiển thị,
 *   không đoán bước).
 */

export type PuniOrderProgressStepState = "done" | "current" | "upcoming";

export type PuniOrderProgressStep = {
  key: "created" | "awaiting" | "paid" | "delivering" | "completed";
  label: string;
  state: PuniOrderProgressStepState;
};

export type PuniOrderProgress =
  | { kind: "linear"; steps: PuniOrderProgressStep[]; currentIndex: number }
  | { kind: "terminal"; tone: "canceled" | "refunded" | "unknown"; label: string };

const STEP_DEFS: { key: PuniOrderProgressStep["key"]; label: string }[] = [
  { key: "created", label: "Đã tạo" },
  { key: "awaiting", label: "Chờ thanh toán" },
  { key: "paid", label: "Đã thanh toán" },
  { key: "delivering", label: "Đang giao" },
  { key: "completed", label: "Hoàn tất" },
];

/** Chỉ số bước HIỆN TẠI trong thanh tuyến tính theo trạng thái. */
const LINEAR_CURRENT: Record<string, number> = {
  PENDING: 1,
  AWAITING_PAYMENT: 1,
  PAID: 2,
  DELIVERED: 3,
  COMPLETED: 4,
};

export function puniOrderProgress(status: string): PuniOrderProgress {
  const s = String(status || "").trim().toUpperCase();
  if (s === "CANCELED") return { kind: "terminal", tone: "canceled", label: "Đã huỷ" };
  if (s === "REFUNDED") return { kind: "terminal", tone: "refunded", label: "Đã hoàn tiền" };
  const current = LINEAR_CURRENT[s];
  if (current === undefined) return { kind: "terminal", tone: "unknown", label: "Không rõ trạng thái" };
  const steps = STEP_DEFS.map((d, i) => ({
    ...d,
    state: (s === "COMPLETED" || i < current ? "done" : i === current ? "current" : "upcoming") as PuniOrderProgressStepState,
  }));
  return { kind: "linear", steps, currentIndex: current };
}

/** Trạng thái còn "sống" cần polling trực tiếp ở mặt khách: đơn
 *  chưa tới nhánh kết thúc. COMPLETED/CANCELED/REFUNDED là cuối
 *  đường — dừng polling. DELIVERED vẫn poll (đơn có thể chốt
 *  COMPLETED sau đó). Trạng thái lạ -> không poll (fail-closed). */
const LIVE_STATUSES = new Set(["PENDING", "AWAITING_PAYMENT", "PAID", "DELIVERED"]);
export function puniOrderStatusIsLive(status: string): boolean {
  return LIVE_STATUSES.has(String(status || "").trim().toUpperCase());
}

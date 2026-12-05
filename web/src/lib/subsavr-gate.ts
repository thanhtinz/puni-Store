import { getSubsavrProvider, subsavrConfigured, SS_GROUP } from "./subsavr";
import { readBoostStockState, refreshBoostStock } from "./boost-stock";

/**
 * CỔNG FAIL-CLOSED SỐ DƯ SUBSAVR CHO ĐƠN TRANG TRÍ (Tín bắt lỗi
 * 2026-12-05 12:28: "trang trí qua api mà bên đó hết tiền mà hệ
 * thống vẫn để cho đặt đơn kìa"). Trước đây decor chỉ có công tắc
 * subsavr_enabled — số dư SubSavr cạn (€0) khách vẫn đặt + trả
 * tiền được, đơn sinh ra rồi fulfil mới chết. Nay theo ĐÚNG
 * nguyên tắc cổng Boost (lib/boost-stock):
 *
 * - CHỈ cho tạo đơn khi có BẰNG CHỨNG DƯƠNG còn tươi (≤ 30
 *   phút) rằng số dư SubSavr đủ cho ĐÚNG món đó (giá vốn của
 *   gói × số lượng). Không có bằng chứng / bằng chứng hết hạn /
 *   số dư thiếu -> CHẶN ở tầng tạo đơn phía server (mọi đường:
 *   mua lẻ, giỏ, Mini App, bot, staff, API), không chỉ ẩn nút.
 * - Bề mặt khách hiện "Tạm hết hàng" thật khi cổng đóng, tự mở
 *   lại khi số dư hồi (probe kế tiếp ghi bằng chứng mới).
 *
 * NGUỒN BẰNG CHỨNG = đúng lượt probe của boost-stock (Setting
 * boost_stock_state, trường subsavrBalanceEurCents/At do
 * refreshBoostStock ghi mỗi lượt đọc /balance thành công) —
 * KHÔNG dựng chu kỳ probe song song. Đường tạo đơn luôn chờ
 * refresh thật khi bằng chứng quá 60 giây (như
 * createPuniBoostOrder); bề mặt hiển thị chỉ đọc trạng thái đã
 * lưu, quá 10 phút thì kích refresh nền.
 *
 * Ngoại lệ fail-open DUY NHẤT (như cổng Boost): nguồn SubSavr
 * CHƯA ĐƯỢC CẤU HÌNH ở tầng Provider (không có dòng Provider /
 * chưa có API key) thì tầng này không có căn cứ chặn — môi
 * trường chưa nối nguồn fulfil. Provider ĐÃ cấu hình mà không
 * có bằng chứng tươi = chặn (đó mới là ca "bên đó hết tiền /
 * probe chết" cần fail-closed).
 */

/** Bằng chứng dương chỉ còn hạn 30 phút — cùng TTL với cổng Boost. */
export const SUBSAVR_EVIDENCE_TTL_MS = 30 * 60_000;
/** Đường tạo đơn: bằng chứng quá 60 giây thì chờ refresh thật. */
const ORDER_REFRESH_MAX_AGE_MS = 60_000;
/** Bề mặt hiển thị: trạng thái quá 10 phút thì kích refresh nền. */
const DISPLAY_STALE_MS = 10 * 60_000;

/** EUR cents cần cho một tổng GIÁ VỐN VNĐ. Giá vốn VNĐ của gói
 *  SubSavr được sync chốt bằng ssEurCostVnd(eurCents) =
 *  ceil(eurCents × 1.08) × 260 nên eurCents thật ≤
 *  costVnd / (1.08 × 260) — lấy ceil làm CẬN TRÊN AN TOÀN:
 *  số dư ≥ cận này thì CHẮC CHẮN đủ cho món; thiếu một chút ở
 *  biên làm tròn thì cổng đóng (đúng hướng fail-closed). */
export function subsavrNeededEurCents(costVndTotal: number): number {
  if (!(costVndTotal > 0)) return 0;
  return Math.ceil(costVndTotal / 280.8);
}

export interface SubsavrEvidence {
  balanceEurCents: number | null;
  /** Mốc đọc thành công gần nhất (0 = chưa từng có bằng chứng). */
  at: number;
  /** Còn hạn ≤ 30 phút và có số dư đọc được. */
  fresh: boolean;
}

export async function readSubsavrEvidence(): Promise<SubsavrEvidence> {
  const st = await readBoostStockState().catch(() => null);
  const at = st?.subsavrBalanceAt ?? 0;
  const balance = st?.subsavrBalanceEurCents ?? null;
  return {
    balanceEurCents: balance,
    at,
    fresh: at > 0 && balance != null && Date.now() - at <= SUBSAVR_EVIDENCE_TTL_MS,
  };
}

/** Nguồn SubSavr có ĐƯỢC CẤU HÌNH THẬT không — xét thẳng trên
 *  dòng Provider (có key giải mã được), KHÔNG dựa vào cờ
 *  subsavrConfigured trong state probe (cờ đó lật theo sức khoẻ
 *  lượt probe gần nhất — một lần mạng lỗi không được phép mở
 *  cổng oan, cũng không khoá cổng khi nguồn vốn chưa nối). */
async function subsavrSourceConfigured(): Promise<boolean> {
  const provider = await getSubsavrProvider().catch(() => null);
  return subsavrConfigured(provider);
}

export type SubsavrAffordResult =
  | { ok: true; reason: "ok" | "not_configured" }
  | { ok: false; reason: "no_fresh_evidence" | "balance" };

/**
 * Số dư SubSavr có gánh nổi tổng giá vốn này không — FAIL-CLOSED.
 * forOrder = true (đường tạo đơn): bằng chứng quá 60 giây thì
 * CHỜ refresh thật rồi mới quyết (quyết định tiền không dựa trên
 * trạng thái cũ). forOrder = false (bề mặt hiển thị): chỉ đọc
 * trạng thái đã lưu, quá hạn thì kích refresh nền cho lần sau.
 */
export async function checkSubsavrAffordable(
  costVndTotal: number,
  opts?: { forOrder?: boolean },
): Promise<SubsavrAffordResult> {
  if (!(await subsavrSourceConfigured())) return { ok: true, reason: "not_configured" };
  let ev = await readSubsavrEvidence();
  if (opts?.forOrder) {
    if (!ev.at || Date.now() - ev.at > ORDER_REFRESH_MAX_AGE_MS) {
      await refreshBoostStock().catch(() => {});
      ev = await readSubsavrEvidence();
    }
  } else if (!ev.at || Date.now() - ev.at > DISPLAY_STALE_MS) {
    void refreshBoostStock().catch(() => {});
  }
  if (!ev.fresh || ev.balanceEurCents == null) return { ok: false, reason: "no_fresh_evidence" };
  if (ev.balanceEurCents < subsavrNeededEurCents(costVndTotal)) return { ok: false, reason: "balance" };
  return { ok: true, reason: "ok" };
}

/** Lỗi hiển thị cho khách khi cổng đóng — không lộ số dư/lý do
 *  kỹ thuật, chỉ trạng thái bán thật như mọi lỗi hết hàng khác. */
export const SUBSAVR_GATE_MESSAGE = "Món trang trí này đang tạm hết hàng — quay lại sau ít phút nhé.";

/**
 * CHẶN TẠO ĐƠN cho một gói TRANG TRÍ SubSavr (providerGroup =
 * "subsavr") theo số lượng — ném Error có code "out_of_stock"
 * khi cổng đóng. Gói không thuộc nhóm SubSavr -> bỏ qua (không
 * phải hàng qua API này). Đây là lớp chặn SERVER ở tầng tạo đơn
 * dùng chung — client gọi thẳng cũng không lách được.
 */
export async function assertSubsavrDecorSellable(
  variant: { providerGroup?: string | null; cost?: number | null },
  qty = 1,
): Promise<void> {
  if ((variant.providerGroup || "") !== SS_GROUP) return;
  const q = Math.max(1, Math.floor(Number(qty)) || 1);
  const costVndTotal = Math.max(0, Number(variant.cost) || 0) * q;
  const r = await checkSubsavrAffordable(costVndTotal, { forOrder: true });
  if (!r.ok) {
    const e: any = new Error(SUBSAVR_GATE_MESSAGE);
    e.code = "out_of_stock";
    throw e;
  }
}

/**
 * Cờ còn hàng cho NHIỀU mức giá vốn cùng lúc (bề mặt hiển thị:
 * lưới bộ sưu tập, chi tiết, tìm kiếm, thử đồ) — đọc trạng thái
 * đã lưu MỘT lần, ngữ nghĩa khớp tầng tạo đơn: nguồn chưa cấu
 * hình -> coi như còn; chưa từng có state -> kích refresh nền +
 * coi như còn (như getBoostAvailability khi chưa có state);
 * có state mà bằng chứng hết hạn/thiếu -> hết hàng.
 */
export async function getSubsavrAffordability(costVndList: number[]): Promise<boolean[]> {
  if (!costVndList.length) return [];
  if (!(await subsavrSourceConfigured())) return costVndList.map(() => true);
  const st = await readBoostStockState().catch(() => null);
  if (!st) {
    void refreshBoostStock().catch(() => {});
    return costVndList.map(() => true);
  }
  const at = st.subsavrBalanceAt ?? 0;
  if (!at || Date.now() - at > DISPLAY_STALE_MS) void refreshBoostStock().catch(() => {});
  const balance = st.subsavrBalanceEurCents ?? null;
  const fresh = at > 0 && balance != null && Date.now() - at <= SUBSAVR_EVIDENCE_TTL_MS;
  if (!fresh || balance == null) return costVndList.map(() => false);
  return costVndList.map((c) => balance >= subsavrNeededEurCents(c));
}

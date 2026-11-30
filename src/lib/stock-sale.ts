// ================================================================
//  STOCK SALE & PICK (đợt 5) — dựng lại theo cơ chế bot cũ đã duyệt,
//  trên DB riêng puni_store + luồng đơn hiện có của bot mới.
//  Thay hẳn Flash Sale (cờ đỏ R3 — không dựng lại phần nào).
//
//  Trái tim là allocateStockPick(): phân bổ FCFS trong MỘT
//  transaction Serializable + khoá dòng campaign (FOR UPDATE) +
//  chốt chặn thứ hai bằng updateMany có điều kiện (availableStock
//  >= qty; StockItem còn AVAILABLE) — tổng phân bổ KHÔNG BAO GIỜ
//  vượt phát hành, kho không bao giờ âm. Chuỗi kiểm tra đúng thứ tự
//  chốt của bản cũ:
//    trạng thái/cửa sổ campaign -> BAN PICK -> role thắng trong bộ
//    RULE CHUNG theo role (cấu hình một lần cho MỌI campaign,
//    priority cao nhất thắng, MỌI giới hạn lấy từ role thắng) ->
//    CỔNG ROLE (công tắc stock_pick_role_restrict) -> weekly quota
//    THEO SỐ LƯỢNG -> trần mỗi người -> stock còn.
//  Chỉ khi THÀNH CÔNG mới trừ stock + quota + ghi pick log + tạo
//  Order (giá campaign KHOÁ CỨNG — không recompute, không mã giảm)
//  + StockOrder (PUNISALE) + job tạo ticket. Thất bại: không trừ
//  gì, ghi log FAILED kèm mã lý do. Idempotent theo interaction
//  key: replay trả đúng outcome cũ kể cả nhánh FAILED.
//
//  TRẦN ROLE = 1 (chốt C-3, đợt cuối 2026-11-29): rule role ghi
//  maxPerUser luôn là 1; loadGlobalRoleQuotas chuẩn hoá về 1 nên
//  cả 3 điểm phân giải (quote / view / allocate) đều áp cap=1 khi
//  user có role thắng. User không khớp rule nào -> trần chung của
//  campaign (maxPerUser, không reset theo tuần). Hạn mức tuần CHỈ
//  đến từ rule role — campaign không có weekly limit mặc định.
//
//  ĐIỂM LỆCH C-2 (chính sách hoàn lượt): bản cũ lệch nhau — huỷ qua
//  bot (khách/mod/phiên hết hạn) thì releaseStockForOrder hoàn
//  slot + lượt; staff huỷ qua Mini App (cancelActivityOrder) thì
//  KHÔNG hoàn. Bot mới CHƯA có đường huỷ qua Mini App cho đơn
//  stock (Mini App đợt web riêng) nên đợt này áp dụng thống nhất
//  hành vi BOT CŨ cho mọi đường huỷ bot có: huỷ đơn CHƯA thanh
//  toán (khách huỷ / hết hạn phiên) -> HOÀN slot + lượt. Khi Mini
//  App có đường huỷ đơn stock, phải quyết lại điểm này với Tín.
// ================================================================
import type { Prisma, PrismaClient, StockCampaign } from "@prisma/client";
import { VN_TIME_ZONE, formatVnDateTime } from "./format";
import { getPayConfig, payReady } from "./pay-config";
import { getSetting } from "./settings";
import { cancelPendingOrder, ensureUser, withSerializableRetry } from "./shop";

type Db = PrismaClient;

export type PickFailReason =
  | "CAMPAIGN_NOT_FOUND" | "DRAFT" | "PAUSED" | "CANCELLED"
  | "NOT_STARTED" | "ENDED" | "BANNED" | "ROLE_DENIED"
  | "WEEKLY_LIMIT" | "MAX_PER_USER" | "SOLD_OUT" | "INVALID_QTY"
  | "ALREADY_PICKED" | "PAY_NOT_CONFIGURED";

export interface StockBanInfo {
  kind: "TIMED" | "PERMANENT";
  expiresAt: Date | null;
  reason: string | null; // chỉ có khi admin bật showReason
  scope: "GLOBAL" | "CAMPAIGN";
}

export type PickResult =
  | {
      ok: true;
      orderId: string;
      orderCode: string;
      stockOrderId: string;
      stockOrderNumber: string;
      pickLogId: string;
      ticketJobId: string;
      qty: number;
      unitPriceVnd: bigint;
      totalVnd: bigint;
      remaining: number;
      campaignName: string;
      productName: string;
      variantName: string;
      expiresAt: Date;
      replayed?: boolean;
    }
  | { ok: false; reason: PickFailReason; message: string; maxQty: number; ban?: StockBanInfo };

/* ---------------- Helpers thuần (test trực tiếp) ---------------- */

/** Độ lệch (ms) của một timezone tại một thời điểm: local - UTC. */
function tzOffsetMs(timeZone: string, date: Date): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  });
  const parts: Record<string, string> = {};
  for (const p of dtf.formatToParts(date)) parts[p.type] = p.value;
  const asUTC = Date.UTC(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour) % 24, Number(parts.minute), Number(parts.second),
  );
  return asUTC - Math.floor(date.getTime() / 1000) * 1000;
}

/** Mốc đầu tuần (thứ Hai 00:00 giờ địa phương của timeZone) chứa
 *  `now`, trả về dạng Date UTC. Reset quota tuần = sang cửa sổ mới,
 *  không cần job xoá. */
export function weekStartFor(now: Date, timeZone: string): Date {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short",
  });
  const parts: Record<string, string> = {};
  for (const p of dtf.formatToParts(now)) parts[p.type] = p.value;
  const dowMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const dow = dowMap[parts.weekday] ?? 1;
  const sinceMonday = (dow + 6) % 7;
  const mondayLocal = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) - sinceMonday));
  const y = mondayLocal.getUTCFullYear(), m = mondayLocal.getUTCMonth(), d = mondayLocal.getUTCDate();
  let utc = Date.UTC(y, m, d) - tzOffsetMs(timeZone, new Date(Date.UTC(y, m, d)));
  utc = Date.UTC(y, m, d) - tzOffsetMs(timeZone, new Date(utc));
  return new Date(utc);
}

/** Trạng thái HIỆU LỰC của campaign: trạng thái admin lưu
 *  (DRAFT/ACTIVE/PAUSED/CANCELLED) + suy ra SCHEDULED/SOLD_OUT/
 *  EXPIRED theo cửa sổ giờ và kho khi đang ACTIVE. */
export function effectiveStockStatus(
  c: { status: string; startsAt: Date; endsAt: Date; availableStock: number },
  now = new Date(),
): "DRAFT" | "SCHEDULED" | "ACTIVE" | "PAUSED" | "SOLD_OUT" | "EXPIRED" | "CANCELLED" {
  if (c.status === "DRAFT") return "DRAFT";
  if (c.status === "PAUSED") return "PAUSED";
  if (c.status === "CANCELLED") return "CANCELLED";
  if (now < c.startsAt) return "SCHEDULED";
  if (now > c.endsAt) return "EXPIRED";
  if (c.availableStock <= 0) return "SOLD_OUT";
  return "ACTIVE";
}

export interface RoleQuotaLike {
  id: string;
  campaignId: string | null;
  roleId: string;
  roleName?: string | null;
  weeklyLimit: number | null;
  maxPerUser: number | null;
  priority: number;
}

/** Role THẮNG của user: trong các rule CHUNG (campaignId NULL) mà
 *  user đang giữ, lấy priority cao nhất (hoà -> id nhỏ hơn thắng,
 *  xác định). Mọi giới hạn của lượt pick đều lấy từ role này.
 *  Không có rule nào khớp -> null (áp trần chung của campaign). */
export function resolveWinningRole<T extends RoleQuotaLike>(quotas: T[], memberRoleIds: string[]): T | null {
  const held = new Set(memberRoleIds.map(String));
  const mine = quotas.filter((q) => held.has(String(q.roleId)));
  if (!mine.length) return null;
  mine.sort((a, b) => (b.priority - a.priority) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return mine[0];
}

/** Khoá setting của công tắc "chỉ role có cấu hình mới được pick"
 *  — lưu ở bảng Setting như mọi cấu hình nạp thẳng khác. */
export const STOCK_ROLE_RESTRICT_KEY = "stock_pick_role_restrict";

/** Trạng thái công tắc: CHỈ "1" mới là BẬT (mọi giá trị khác là TẮT). */
export async function stockRoleRestrictEnabled(): Promise<boolean> {
  const v = await getSetting(STOCK_ROLE_RESTRICT_KEY).catch(() => null);
  return v === "1";
}

/** Bộ rule lượt pick CHUNG (campaignId NULL) — cấu hình một chỗ,
 *  áp cho mọi campaign. maxPerUser của rule role được chuẩn hoá
 *  về 1 tại đây (chốt C-3) để mọi điểm phân giải đều áp cap=1. */
export async function loadGlobalRoleQuotas(db: Db): Promise<RoleQuotaLike[]> {
  const rows = await db.stockRoleQuota.findMany({
    where: { campaignId: null },
    orderBy: [{ priority: "desc" }, { id: "asc" }],
  });
  return rows.map((r) => ({ ...r, maxPerUser: 1 }));
}

/** % giảm hiển thị: (gốc - ưu đãi) / gốc, làm tròn 1 chữ số thập phân. */
export function stockDiscountPercent(originalPrice: number, discountPrice: number): number {
  if (!(originalPrice > 0)) return 0;
  const pct = ((originalPrice - discountPrice) / originalPrice) * 100;
  return Math.max(0, Math.round(pct * 10) / 10);
}

/** Thông điệp khách cho từng mã lý do (bot hiện ephemeral) — nguyên văn bản cũ. */
export function pickFailMessage(reason: PickFailReason, ctx: { maxQty?: number; ban?: StockBanInfo } = {}): string {
  switch (reason) {
    case "CAMPAIGN_NOT_FOUND": return "Chiến dịch này không còn tồn tại.";
    case "DRAFT": return "Chiến dịch chưa được mở bán.";
    case "PAUSED": return "Chiến dịch đang tạm dừng — quay lại sau nhé.";
    case "CANCELLED": return "Chiến dịch đã bị huỷ.";
    case "NOT_STARTED": return "Chiến dịch chưa bắt đầu — chưa tới giờ pick.";
    case "ENDED": return "Chiến dịch đã kết thúc.";
    case "BANNED": {
      if (ctx.ban?.kind === "PERMANENT") {
        return `Bạn đang bị cấm pick vĩnh viễn.${ctx.ban.reason ? ` Lý do: ${ctx.ban.reason}` : ""}`;
      }
      const until = ctx.ban?.expiresAt ? formatVnDateTime(ctx.ban.expiresAt) : "";
      return `Bạn đang bị cấm pick${until ? ` tới ${until}` : ""}.${ctx.ban?.reason ? ` Lý do: ${ctx.ban.reason}` : ""}`;
    }
    case "ROLE_DENIED": return "Role của bạn không nằm trong danh sách được pick của chiến dịch này.";
    case "WEEKLY_LIMIT": return ctx.maxQty && ctx.maxQty > 0
      ? `Bạn sắp chạm giới hạn pick tuần này — chỉ còn pick được tối đa ${ctx.maxQty} nữa.`
      : "Bạn đã đạt giới hạn pick của tuần này.";
    case "MAX_PER_USER": return ctx.maxQty && ctx.maxQty > 0
      ? `Bạn sắp chạm trần pick của chiến dịch — chỉ còn pick được tối đa ${ctx.maxQty} nữa.`
      : "Bạn đã đạt trần pick của chiến dịch này.";
    case "SOLD_OUT": return ctx.maxQty && ctx.maxQty > 0
      ? `Stock sắp hết — chỉ còn ${ctx.maxQty} suất.`
      : "Đã hết stock — chiến dịch bán hết rồi.";
    case "INVALID_QTY": return "Số lượng pick không hợp lệ.";
    case "ALREADY_PICKED": return "Lượt pick này đã được xử lý rồi.";
    case "PAY_NOT_CONFIGURED": return "Cổng thanh toán đang tạm đóng — quay lại sau ít phút nhé.";
    default: return "Không pick được lúc này.";
  }
}

/* ---------------- Ban pick ---------------- */

/** Ban ĐANG HIỆU LỰC áp lên (user, campaign): chưa gỡ, TIMED chưa
 *  hết hạn tại thời điểm kiểm tra (hết hạn tự hết hiệu lực, không
 *  cần job). Ưu tiên ban theo campaign hơn ban toàn cục. */
export async function findActiveStockBan(db: Db, discordId: string, campaignId: string, now = new Date()) {
  const rows = await db.stockPickBan.findMany({
    where: {
      discordId: String(discordId),
      liftedAt: null,
      OR: [{ campaignId }, { campaignId: null }],
      AND: [{ OR: [{ kind: "PERMANENT" }, { expiresAt: { gt: now } }] }],
    },
    orderBy: [{ createdAt: "desc" }],
    take: 5,
  });
  return rows.find((r) => r.campaignId === campaignId) || rows[0] || null;
}

export function banInfoOf(ban: {
  kind: string;
  expiresAt: Date | null;
  reason: string | null;
  showReason: boolean;
  campaignId: string | null;
}): StockBanInfo {
  return {
    kind: ban.kind === "PERMANENT" ? "PERMANENT" : "TIMED",
    expiresAt: ban.expiresAt ? new Date(ban.expiresAt) : null,
    reason: ban.showReason ? (ban.reason || null) : null,
    scope: ban.campaignId == null ? "GLOBAL" : "CAMPAIGN",
  };
}

/* ---------------- Đọc giới hạn (quote — không ghi gì) ---------------- */

export interface StockQuote {
  campaign: StockCampaign;
  status: string;
  ok: boolean;
  reason?: PickFailReason;
  message?: string;
  ban?: StockBanInfo;
  appliedRole: RoleQuotaLike | null;
  weekStart: Date;
  weekly: { limit: number | null; used: number; remaining: number | null };
  cap: { limit: number | null; used: number; remaining: number | null };
  availableStock: number;
  maxQty: number;
}

/** Đã pick (ALLOCATED) bao nhiêu SỐ LƯỢNG trong cả campaign. */
export async function campaignCapUsed(db: Db, campaignId: string, discordId: string): Promise<number> {
  const agg = await db.stockPickLog.aggregate({
    where: { campaignId, discordId: String(discordId), status: "ALLOCATED" },
    _sum: { qty: true },
  });
  return agg._sum.qty || 0;
}

/** Trần hiệu lực: có role thắng -> 1 (chốt C-3, đã chuẩn hoá ở
 *  loadGlobalRoleQuotas); không -> trần chung của campaign. */
function capLimitOf(appliedRole: RoleQuotaLike | null, campaign: StockCampaign): number | null {
  return appliedRole ? appliedRole.maxPerUser : (campaign.maxPerUser ?? null);
}

/** Tính toàn bộ giới hạn hiện tại của một user với một campaign
 *  (dùng cho nút Pick mở chọn số lượng + nút "Lượt của tôi"). Chỉ
 *  ĐỌC — đường chốt là allocateStockPick. */
export async function quoteStockPick(db: Db, input: {
  campaignId: string; discordId: string; memberRoleIds: string[]; now?: Date;
}): Promise<StockQuote | null> {
  const now = input.now || new Date();
  const campaign = await db.stockCampaign.findUnique({ where: { id: input.campaignId } });
  if (!campaign) return null;
  const weekStart = weekStartFor(now, campaign.timezone || "Asia/Ho_Chi_Minh");
  const base: StockQuote = {
    campaign,
    status: effectiveStockStatus(campaign, now),
    ok: false,
    appliedRole: null,
    weekStart,
    weekly: { limit: null, used: 0, remaining: null },
    cap: { limit: campaign.maxPerUser ?? null, used: 0, remaining: null },
    availableStock: campaign.availableStock,
    maxQty: 0,
  };
  const fail = (reason: PickFailReason, extra: Partial<StockQuote> = {}): StockQuote => ({
    ...base, ...extra, ok: false, reason, message: pickFailMessage(reason, { ban: extra.ban, maxQty: extra.maxQty }),
  });

  if (base.status !== "ACTIVE") {
    const map: Record<string, PickFailReason> = {
      DRAFT: "DRAFT", PAUSED: "PAUSED", CANCELLED: "CANCELLED",
      SCHEDULED: "NOT_STARTED", EXPIRED: "ENDED", SOLD_OUT: "SOLD_OUT",
    };
    return fail(map[base.status] || "NOT_STARTED");
  }
  const ban = await findActiveStockBan(db, input.discordId, campaign.id, now);
  if (ban) return fail("BANNED", { ban: banInfoOf(ban) });

  const quotas = await loadGlobalRoleQuotas(db);
  const appliedRole = resolveWinningRole(quotas, input.memberRoleIds);
  base.appliedRole = appliedRole;

  // CỔNG ROLE: công tắc BẬT mà user không khớp BẤT KỲ rule chung
  // nào -> từ chối ngay (trước quota/trần/stock). BẬT + danh sách
  // rule rỗng = không ai qua cổng (fail-closed đúng nghĩa đen).
  if (!appliedRole && (await stockRoleRestrictEnabled())) {
    return fail("ROLE_DENIED", { ...base });
  }

  const quotaRow = await db.stockUserQuota.findUnique({
    where: { campaignId_discordId_weekStart: { campaignId: campaign.id, discordId: String(input.discordId), weekStart } },
  });
  const weeklyUsed = quotaRow?.usedQty || 0;
  const weeklyLimit = appliedRole ? (appliedRole.weeklyLimit ?? null) : null;
  base.weekly = {
    limit: weeklyLimit,
    used: weeklyUsed,
    remaining: weeklyLimit == null ? null : Math.max(0, weeklyLimit - weeklyUsed),
  };

  const capLimit = capLimitOf(appliedRole, campaign);
  const capUsed = await campaignCapUsed(db, campaign.id, input.discordId);
  base.cap = {
    limit: capLimit,
    used: capUsed,
    remaining: capLimit == null ? null : Math.max(0, capLimit - capUsed),
  };

  // Kho thật giao được = min(số phát hành còn, StockItem AVAILABLE của gói).
  const itemAvail = await db.stockItem.count({ where: { variantId: campaign.variantId, status: "AVAILABLE" } });
  base.availableStock = Math.min(campaign.availableStock, itemAvail);

  let maxQty = base.availableStock;
  if (base.weekly.remaining != null) maxQty = Math.min(maxQty, base.weekly.remaining);
  if (base.cap.remaining != null) maxQty = Math.min(maxQty, base.cap.remaining);
  base.maxQty = Math.max(0, maxQty);
  if (base.maxQty <= 0) {
    if (base.availableStock <= 0) return fail("SOLD_OUT", { ...base });
    if (base.weekly.remaining === 0) return fail("WEEKLY_LIMIT", { ...base });
    return fail("MAX_PER_USER", { ...base });
  }
  return { ...base, ok: true };
}

/* ---------------- "Lượt của tôi" (nút trên board) ---------------- */

export interface StockQuotaView {
  campaign: StockCampaign;
  status: string;
  ban: StockBanInfo | null;
  /** Công tắc role-gate BẬT mà user không khớp rule chung nào. */
  roleDenied: boolean;
  appliedRole: RoleQuotaLike | null;
  weekStart: Date;
  /** Đầu tuần kế tiếp (thứ Hai 00:00 theo timezone campaign) — mốc có lượt mới. */
  nextWeekStart: Date;
  weekly: { limit: number | null; used: number; remaining: number | null };
  cap: { limit: number | null; used: number; remaining: number | null };
}

/** Ảnh chụp SỐ LIỆU THẬT cho tin ẩn "Lượt của tôi": cùng nguồn đọc
 *  với quoteStockPick NHƯNG không cắt sớm theo trạng thái campaign
 *  — board vẫn hiện nút khi campaign tạm dừng/sắp mở nên số liệu
 *  phải đọc được ở mọi trạng thái. Ban + cổng role trả về dạng CỜ
 *  để tầng hiển thị chọn đúng mẫu chữ. */
export async function getStockQuotaView(db: Db, input: {
  campaignId: string; discordId: string; memberRoleIds: string[]; now?: Date;
}): Promise<StockQuotaView | null> {
  const now = input.now || new Date();
  const campaign = await db.stockCampaign.findUnique({ where: { id: input.campaignId } });
  if (!campaign) return null;
  const weekStart = weekStartFor(now, campaign.timezone || "Asia/Ho_Chi_Minh");
  const nextWeekStart = new Date(weekStart.getTime() + 7 * 24 * 3600 * 1000);

  const banRow = await findActiveStockBan(db, input.discordId, campaign.id, now);
  const quotas = await loadGlobalRoleQuotas(db);
  const appliedRole = resolveWinningRole(quotas, input.memberRoleIds);
  const roleDenied = !appliedRole && (await stockRoleRestrictEnabled());

  const quotaRow = await db.stockUserQuota.findUnique({
    where: { campaignId_discordId_weekStart: { campaignId: campaign.id, discordId: String(input.discordId), weekStart } },
  });
  const weeklyUsed = quotaRow?.usedQty || 0;
  const weeklyLimit = appliedRole ? (appliedRole.weeklyLimit ?? null) : null;
  const capLimit = capLimitOf(appliedRole, campaign);
  const capUsed = await campaignCapUsed(db, campaign.id, input.discordId);

  return {
    campaign,
    status: effectiveStockStatus(campaign, now),
    ban: banRow ? banInfoOf(banRow) : null,
    roleDenied,
    appliedRole,
    weekStart,
    nextWeekStart,
    weekly: {
      limit: weeklyLimit,
      used: weeklyUsed,
      remaining: weeklyLimit == null ? null : Math.max(0, weeklyLimit - weeklyUsed),
    },
    cap: {
      limit: capLimit,
      used: capUsed,
      remaining: capLimit == null ? null : Math.max(0, capLimit - capUsed),
    },
  };
}

const STOCK_STATUS_VI_LIB: Record<string, string> = {
  DRAFT: "Chưa mở bán", SCHEDULED: "Sắp bắt đầu", ACTIVE: "Đang bán",
  PAUSED: "Tạm dừng", SOLD_OUT: "Hết stock", EXPIRED: "Đã kết thúc", CANCELLED: "Đã huỷ",
};

/** Câu chính sách hoàn lượt — KHỚP HÀNH VI THẬT của engine này
 *  (điểm lệch C-2: mẫu Tín gửi ghi "quá hạn thì không" nhưng engine
 *  bản cũ hoàn cả khi hết hạn phiên; bot mới giữ hành vi engine:
 *  huỷ khi CHƯA thanh toán — kể cả hết hạn phiên — thì hoàn slot +
 *  lượt; đơn đã thanh toán/thu hồi thì không). */
export const STOCK_QUOTA_POLICY_TEXT =
  "Huỷ đơn khi chưa thanh toán — kể cả khi hết hạn phiên — thì slot và lượt được hoàn lại; đơn đã thanh toán hoặc bị thu hồi thì không.";

export interface StockMyQuotaText {
  title: string;
  lines: string[];
  /** Dòng chữ xám (-#) — null khi không có gì để chú thích thêm. */
  subtext: string | null;
}

/** Dựng phần chữ của tin ẩn "Lượt của tôi" từ view (thuần — test
 *  trực tiếp). roleLabel = cách gọi role thắng ở tầng bot (mention
 *  <@&id> nếu còn trong guild, lùi về tên role đã lưu). */
export function stockMyQuotaText(view: StockQuotaView, opts: { roleLabel?: string | null } = {}): StockMyQuotaText {
  const title = "Lượt pick stock tuần này";
  const policy = STOCK_QUOTA_POLICY_TEXT;

  if (view.ban) {
    const scope = view.ban.scope === "GLOBAL" ? "Stock Sale" : "chiến dịch này";
    const head = view.ban.kind === "PERMANENT" || !view.ban.expiresAt
      ? `Bạn đang bị **cấm pick** ${scope} (vĩnh viễn).`
      : `Bạn đang bị **cấm pick** ${scope} đến <t:${Math.floor(new Date(view.ban.expiresAt).getTime() / 1000)}:F>.`;
    const lines = [head];
    if (view.ban.reason) lines.push(`Lý do: ${view.ban.reason}`);
    return { title, lines, subtext: policy };
  }

  if (view.roleDenied) {
    return {
      title,
      lines: ["Bạn **không có lượt pick** cho chiến dịch này — chỉ các role được cấu hình mới được pick."],
      subtext: policy,
    };
  }

  const roleSrc = view.appliedRole ? (opts.roleLabel || view.appliedRole.roleName || `<@&${view.appliedRole.roleId}>`) : "mặc định";
  const lines: string[] = [];
  let subtext: string | null = policy;

  if (view.weekly.limit != null) {
    const effRemaining = Math.min(
      view.weekly.remaining ?? Number.POSITIVE_INFINITY,
      view.cap.remaining ?? Number.POSITIVE_INFINITY,
    );
    lines.push(`Còn **${effRemaining}** lượt · đã dùng ${view.weekly.used}/${view.weekly.limit}`);
    lines.push(`• Theo role: **${view.weekly.limit}** (${roleSrc})`);
    if (view.cap.limit != null && (view.cap.remaining ?? Number.POSITIVE_INFINITY) < (view.weekly.remaining ?? Number.POSITIVE_INFINITY)) {
      lines.push(`• Trần cả chiến dịch: còn **${view.cap.remaining}** lượt`);
    }
    const nx = Math.floor(view.nextWeekStart.getTime() / 1000);
    subtext = `Lượt mới có lại <t:${nx}:F> (<t:${nx}:R>). ${policy}`;
  } else if (view.cap.limit != null) {
    lines.push(`Còn **${view.cap.remaining}** lượt · đã dùng ${view.cap.used}/${view.cap.limit}`);
    lines.push(`• Theo role: **${view.cap.limit}** (${roleSrc})`);
  } else {
    lines.push(`Còn **không giới hạn** lượt · đã dùng ${view.weekly.used} tuần này`);
    lines.push(`• Theo role: **không giới hạn** (${roleSrc})`);
  }

  if (view.status !== "ACTIVE" && view.status !== "SOLD_OUT") {
    lines.push(`Chiến dịch hiện **${STOCK_STATUS_VI_LIB[view.status] || view.status}** — chưa pick được.`);
  } else if (view.status === "SOLD_OUT") {
    lines.push("Chiến dịch hiện **Hết stock** — chưa pick thêm được.");
  }
  return { title, lines, subtext };
}

/* ---------------- Phân bổ nguyên tử (trái tim) ---------------- */

/** Số đơn Stock: PUNISALE-<năm giờ VN>-<6 số> (số từ bộ đếm toàn cục). */
export function makeStockOrderNumber(seq: number, at: Date): string {
  const year = new Intl.DateTimeFormat("en-GB", { timeZone: VN_TIME_ZONE, year: "numeric" }).format(at);
  return `PUNISALE-${year}-${String(Math.max(0, Math.floor(seq))).padStart(6, "0")}`;
}

type PickLogRow = {
  id: string;
  campaignId: string;
  discordId: string;
  qty: number;
  status: string;
  reason: string | null;
  orderId: string | null;
};

async function replayPickOutcome(db: Db, log: PickLogRow): Promise<PickResult> {
  if (log.status === "ALLOCATED" && log.orderId) {
    const [order, stockOrder, job, campaign] = await Promise.all([
      db.order.findUnique({ where: { id: log.orderId }, include: { items: true } }),
      db.stockOrder.findUnique({ where: { pickLogId: log.id } }),
      db.stockTicketJob.findUnique({ where: { pickLogId: log.id } }),
      db.stockCampaign.findUnique({ where: { id: log.campaignId }, select: { availableStock: true, name: true } }),
    ]);
    if (order && stockOrder && job) {
      return {
        ok: true,
        orderId: order.id,
        orderCode: order.code,
        stockOrderId: stockOrder.id,
        stockOrderNumber: stockOrder.orderNumber,
        pickLogId: log.id,
        ticketJobId: job.id,
        qty: stockOrder.qty,
        unitPriceVnd: stockOrder.unitPriceVnd,
        totalVnd: stockOrder.totalVnd,
        remaining: campaign?.availableStock ?? 0,
        campaignName: campaign?.name ?? "",
        productName: order.items[0]?.productName ?? "",
        variantName: order.items[0]?.variantName ?? "",
        expiresAt: order.expiresAt ?? order.createdAt,
        replayed: true,
      };
    }
  }
  if (log.status === "RELEASED") {
    return { ok: false, reason: "ALREADY_PICKED", message: pickFailMessage("ALREADY_PICKED"), maxQty: 0 };
  }
  const known: PickFailReason[] = [
    "CAMPAIGN_NOT_FOUND", "DRAFT", "PAUSED", "CANCELLED", "NOT_STARTED", "ENDED",
    "BANNED", "ROLE_DENIED", "WEEKLY_LIMIT", "MAX_PER_USER", "SOLD_OUT", "INVALID_QTY",
  ];
  const reason = known.includes(log.reason as PickFailReason) ? (log.reason as PickFailReason) : "ALREADY_PICKED";
  return { ok: false, reason, message: pickFailMessage(reason), maxQty: 0 };
}

/**
 * Phân bổ một lượt pick. memberRoleIds PHẢI lấy từ dữ liệu Discord
 * đáng tin cậy ở tầng bot (interaction.member.roles) — engine không
 * tự tin role do client khai. idempotencyKey = id của interaction:
 * gọi lại cùng key trả lại đúng kết quả cũ.
 */
export async function allocateStockPick(db: Db, input: {
  campaignId: string;
  discordId: string;
  discordName?: string;
  discordGlobalName?: string | null;
  memberRoleIds: string[];
  qty: number;
  idempotencyKey: string;
  now?: Date;
}): Promise<PickResult> {
  const now = input.now || new Date();
  const qty = Math.floor(Number(input.qty));
  const discordId = String(input.discordId);

  if (input.idempotencyKey) {
    const existing = await db.stockPickLog.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) return replayPickOutcome(db, existing);
  }
  if (!Number.isFinite(qty) || qty < 1) {
    return { ok: false, reason: "INVALID_QTY", message: pickFailMessage("INVALID_QTY"), maxQty: 0 };
  }

  const campaignPre = await db.stockCampaign.findUnique({ where: { id: input.campaignId } });
  if (!campaignPre) {
    return { ok: false, reason: "CAMPAIGN_NOT_FOUND", message: pickFailMessage("CAMPAIGN_NOT_FOUND"), maxQty: 0 };
  }

  // Cổng thanh toán + công tắc role đọc TRƯỚC transaction (không
  // giữ kết nối/khoá dòng campaign cho việc đọc cấu hình — bài học
  // nghẽn pool của bản cũ). Chưa có đường tiền nào sẵn sàng thì
  // không tạo đơn (fail-closed như luồng mua của bot mới).
  const payCfg = await getPayConfig(db);
  if (!payReady(payCfg)) {
    return { ok: false, reason: "PAY_NOT_CONFIGURED", message: pickFailMessage("PAY_NOT_CONFIGURED"), maxQty: 0 };
  }
  const expiresAt = new Date(now.getTime() + payCfg.sessionMinutes * 60_000);
  const roleRestrict = await stockRoleRestrictEnabled();

  await ensureUser(db, discordId, input.discordName || `discord-${discordId}`, input.discordGlobalName ?? null);

  type Tx = Prisma.TransactionClient;
  const failInTx = async (
    tx: Tx,
    reason: PickFailReason,
    extra: { ban?: StockBanInfo; maxQty?: number; roleId?: string | null; weekStart?: Date } = {},
  ): Promise<PickResult> => {
    await tx.stockPickLog.create({
      data: {
        campaignId: campaignPre.id, discordId, discordName: input.discordName || null,
        qty, status: "FAILED", reason,
        roleId: extra.roleId ?? null, weekStart: extra.weekStart ?? null,
        idempotencyKey: input.idempotencyKey || null,
      },
    }).catch(() => { /* trùng key do lượt song song — outcome đọc lại ở catch ngoài */ });
    return { ok: false, reason, message: pickFailMessage(reason, { ban: extra.ban, maxQty: extra.maxQty }), maxQty: extra.maxQty || 0, ban: extra.ban };
  };

  try {
    return await withSerializableRetry(() =>
      db.$transaction(
        async (tx) => {
          // KHOÁ DÒNG campaign: mọi lượt pick của campaign này xếp
          // hàng tại đây — kiểm tra và trừ kho không chen nhau.
          const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "StockCampaign" WHERE "id" = ${campaignPre.id} FOR UPDATE`;
          if (!locked.length) return { ok: false, reason: "CAMPAIGN_NOT_FOUND", message: pickFailMessage("CAMPAIGN_NOT_FOUND"), maxQty: 0 } as PickResult;
          const campaign = await tx.stockCampaign.findUnique({ where: { id: campaignPre.id } });
          if (!campaign) return { ok: false, reason: "CAMPAIGN_NOT_FOUND", message: pickFailMessage("CAMPAIGN_NOT_FOUND"), maxQty: 0 } as PickResult;

          // 1) Trạng thái + cửa sổ thời gian (SOLD_OUT đi tiếp để
          // các kiểm tra sau cho thông điệp đúng thứ tự ưu tiên).
          const eff = effectiveStockStatus(campaign, now);
          if (eff !== "ACTIVE" && eff !== "SOLD_OUT") {
            const map: Record<string, PickFailReason> = {
              DRAFT: "DRAFT", PAUSED: "PAUSED", CANCELLED: "CANCELLED", SCHEDULED: "NOT_STARTED", EXPIRED: "ENDED",
            };
            return failInTx(tx, map[eff] || "NOT_STARTED");
          }

          // 2) BAN PICK — ngay sau trạng thái, trước role/quota/stock,
          // đọc trong cùng transaction đang giữ khoá.
          const ban = await findActiveStockBan(tx as unknown as Db, discordId, campaign.id, now);
          if (ban) return failInTx(tx, "BANNED", { ban: banInfoOf(ban) });

          // 3) Role thắng trong bộ rule CHUNG (priority cao nhất).
          const quotas = await loadGlobalRoleQuotas(tx as unknown as Db);
          const appliedRole = resolveWinningRole(quotas, input.memberRoleIds);
          const weekStart = weekStartFor(now, campaign.timezone || "Asia/Ho_Chi_Minh");

          // 3b) CỔNG ROLE — sau BAN, trước quota/trần/stock: công
          // tắc BẬT (đọc trước tx) mà user không khớp rule nào ->
          // ROLE_DENIED, chỉ ghi log FAILED, không trừ gì.
          if (!appliedRole && roleRestrict) {
            return failInTx(tx, "ROLE_DENIED", { weekStart });
          }

          // 4) Weekly quota THEO SỐ LƯỢNG — limit từ role thắng.
          const quotaRow = await tx.stockUserQuota.findUnique({
            where: { campaignId_discordId_weekStart: { campaignId: campaign.id, discordId, weekStart } },
          });
          const weeklyUsed = quotaRow?.usedQty || 0;
          const weeklyLimit = appliedRole ? (appliedRole.weeklyLimit ?? null) : null;
          if (weeklyLimit != null && weeklyUsed + qty > weeklyLimit) {
            return failInTx(tx, "WEEKLY_LIMIT", { maxQty: Math.max(0, weeklyLimit - weeklyUsed), roleId: appliedRole?.roleId ?? null, weekStart });
          }

          // 5) Trần mỗi người — trần CỦA ROLE THẮNG (= 1 theo chốt
          // C-3) trước; không có role mới lùi về trần của campaign.
          const capLimit = capLimitOf(appliedRole, campaign);
          if (capLimit != null) {
            const capUsed = await campaignCapUsed(tx as unknown as Db, campaign.id, discordId);
            if (capUsed + qty > capLimit) {
              return failInTx(tx, "MAX_PER_USER", { maxQty: Math.max(0, capLimit - capUsed), roleId: appliedRole?.roleId ?? null, weekStart });
            }
          }

          // 6) Stock còn: SỐ PHÁT HÀNH còn + StockItem thật của gói
          // phải đủ cả hai (đơn stock giao từ kho StockItem như mọi
          // đơn của bot mới qua deliverPaidOrder).
          if (campaign.availableStock < qty) {
            return failInTx(tx, "SOLD_OUT", { maxQty: Math.max(0, campaign.availableStock), roleId: appliedRole?.roleId ?? null, weekStart });
          }
          const candidates = await tx.stockItem.findMany({
            where: { variantId: campaign.variantId, status: "AVAILABLE" },
            orderBy: { createdAt: "asc" },
            take: qty,
            select: { id: true },
          });
          if (candidates.length < qty) {
            return failInTx(tx, "SOLD_OUT", { maxQty: candidates.length, roleId: appliedRole?.roleId ?? null, weekStart });
          }
          const dec = await tx.stockCampaign.updateMany({
            where: { id: campaign.id, availableStock: { gte: qty } },
            data: { availableStock: { decrement: qty } },
          });
          if (dec.count !== 1) {
            return failInTx(tx, "SOLD_OUT", { maxQty: 0, roleId: appliedRole?.roleId ?? null, weekStart });
          }
          const remaining = campaign.availableStock - qty;

          // Đơn tiền thật — giá CAMPAIGN khoá cứng (không qua tính
          // tiền của luồng mua thường, không mã giảm/reseller).
          const total = campaign.discountPriceVnd * BigInt(qty);
          const order = await tx.order.create({
            data: {
              code: `PENDING-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              userId: discordId,
              status: "AWAITING_PAYMENT",
              totalVnd: total,
              expiresAt,
              payMethod: "SEPAY",
            },
          });
          const orderCode = `PUNI${100000 + order.seq}`;

          // Giữ kho thật cho đơn (AVAILABLE -> RESERVED, chốt bằng
          // điều kiện trạng thái; hụt = có đường đua -> rollback).
          const claimed = await tx.stockItem.updateMany({
            where: { id: { in: candidates.map((c) => c.id) }, status: "AVAILABLE" },
            data: { status: "RESERVED", orderId: order.id },
          });
          if (claimed.count !== qty) {
            throw new Error("STOCK_CLAIM_RACE");
          }
          await tx.order.update({ where: { id: order.id }, data: { code: orderCode } });

          // Quota tuần: cộng trong cùng transaction.
          if (quotaRow) {
            await tx.stockUserQuota.update({ where: { id: quotaRow.id }, data: { usedQty: weeklyUsed + qty, roleId: appliedRole?.roleId ?? quotaRow.roleId } });
          } else {
            await tx.stockUserQuota.create({
              data: { campaignId: campaign.id, discordId, roleId: appliedRole?.roleId ?? null, weekStart, usedQty: qty },
            });
          }
          await tx.orderItem.create({
            data: {
              orderId: order.id,
              variantId: campaign.variantId,
              productName: campaign.productName,
              variantName: campaign.variantName,
              priceVnd: campaign.discountPriceVnd,
              quantity: qty,
            },
          });

          const pickLog = await tx.stockPickLog.create({
            data: {
              campaignId: campaign.id, discordId, discordName: input.discordName || null,
              qty, status: "ALLOCATED", roleId: appliedRole?.roleId ?? null,
              weekStart, orderId: order.id, idempotencyKey: input.idempotencyKey || null,
            },
          });

          const counter = await tx.stockOrderCounter.upsert({
            where: { id: "global" },
            create: { id: "global", value: 1 },
            update: { value: { increment: 1 } },
          });
          const stockOrder = await tx.stockOrder.create({
            data: {
              orderNumber: makeStockOrderNumber(counter.value, now),
              orderId: order.id,
              campaignId: campaign.id,
              pickLogId: pickLog.id,
              discordId,
              qty,
              unitPriceVnd: campaign.discountPriceVnd,
              totalVnd: total,
            },
          });

          const ticketJob = await tx.stockTicketJob.create({
            data: { pickLogId: pickLog.id, orderId: order.id, campaignId: campaign.id, guildId: campaign.guildId, discordId, status: "PENDING" },
          });

          await tx.stockInventoryLog.create({
            data: {
              campaignId: campaign.id, action: "ALLOCATE", qtyDelta: -qty, totalDelta: 0,
              beforeQty: campaign.availableStock, afterQty: remaining, actorId: discordId,
              note: `Pick ${qty} — đơn ${orderCode} (${stockOrder.orderNumber})`,
            },
          });

          return {
            ok: true,
            orderId: order.id,
            orderCode,
            stockOrderId: stockOrder.id,
            stockOrderNumber: stockOrder.orderNumber,
            pickLogId: pickLog.id,
            ticketJobId: ticketJob.id,
            qty,
            unitPriceVnd: campaign.discountPriceVnd,
            totalVnd: total,
            remaining,
            campaignName: campaign.name,
            productName: campaign.productName,
            variantName: campaign.variantName,
            expiresAt,
          } as PickResult;
        },
        { isolationLevel: "Serializable", maxWait: 10_000, timeout: 20_000 },
      ),
    );
  } catch (e) {
    // Đua idempotency: lượt song song cùng key đã ghi log trước
    // (unique violation / abort khi commit) — trả lại đúng outcome
    // của lượt thắng.
    if (input.idempotencyKey) {
      const existing = await db.stockPickLog.findUnique({ where: { idempotencyKey: input.idempotencyKey } }).catch(() => null);
      if (existing) return replayPickOutcome(db, existing);
    }
    throw e;
  }
}

/* ---------------- Trả stock khi đơn bị huỷ ---------------- */

/** Đơn stock bị huỷ khi CHƯA thanh toán -> trả số phát hành +
 *  lượt tuần về campaign. Idempotent: pick log đã RELEASED thì
 *  không trả lần hai. KHÔNG tự kiểm trạng thái đơn — đường gọi
 *  (huỷ/hết hạn) chỉ gọi khi đơn vừa huỷ từ AWAITING_PAYMENT;
 *  phần StockItem RESERVED của đơn do đường huỷ của shop.ts nhả.
 *  Đơn đã thanh toán -> đường huỷ không tồn tại -> không hoàn. */
export async function releaseStockForOrder(db: Db, orderId: string): Promise<{ released: boolean; campaignId?: string }> {
  const log = await db.stockPickLog.findFirst({ where: { orderId, status: "ALLOCATED" } });
  if (!log) return { released: false };
  return withSerializableRetry(() =>
    db.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "StockCampaign" WHERE "id" = ${log.campaignId} FOR UPDATE`;
        if (!locked.length) return { released: false };
        const fresh = await tx.stockPickLog.findUnique({ where: { id: log.id } });
        if (!fresh || fresh.status !== "ALLOCATED") return { released: false };
        const campaign = await tx.stockCampaign.findUnique({ where: { id: log.campaignId } });
        if (!campaign) return { released: false };
        const newAvail = Math.min(campaign.totalStock, campaign.availableStock + fresh.qty);
        const appliedDelta = newAvail - campaign.availableStock;
        await tx.stockCampaign.update({ where: { id: campaign.id }, data: { availableStock: newAvail } });
        if (fresh.weekStart) {
          const row = await tx.stockUserQuota.findUnique({
            where: { campaignId_discordId_weekStart: { campaignId: campaign.id, discordId: fresh.discordId, weekStart: fresh.weekStart } },
          });
          if (row) {
            await tx.stockUserQuota.update({ where: { id: row.id }, data: { usedQty: Math.max(0, row.usedQty - fresh.qty) } });
          }
        }
        await tx.stockPickLog.update({ where: { id: fresh.id }, data: { status: "RELEASED", reason: "ORDER_CANCELLED" } });
        await tx.stockInventoryLog.create({
          data: {
            campaignId: campaign.id, action: "RELEASE", qtyDelta: appliedDelta, totalDelta: 0,
            beforeQty: campaign.availableStock, afterQty: newAvail, actorId: "system",
            note: `Trả stock do đơn ${orderId} bị huỷ (pick log ${fresh.id})`,
          },
        });
        return { released: true, campaignId: campaign.id };
      },
      { isolationLevel: "Serializable", maxWait: 10_000, timeout: 20_000 },
    ),
  );
}

/** Huỷ 1 đơn đang AWAITING_PAYMENT + nhả StockItem (shop.ts) +
 *  hoàn slot/lượt stock (nếu là đơn Stock Sale). Đường huỷ DUY
 *  NHẤT cho đơn stock ở bot: khách huỷ (/huydon, nút Huỷ trong
 *  ticket) và poller hết hạn đều đi qua đây hoặc cặp tương đương
 *  (expireOrder + releaseStockForOrder) — xem điểm lệch C-2 ở đầu
 *  file. Trả true khi đơn đã huỷ thật ở lần gọi này. */
export async function cancelOrderAndReleaseStock(db: Db, orderId: string): Promise<boolean> {
  const canceled = await cancelPendingOrder(db, orderId);
  if (!canceled) return false;
  await releaseStockForOrder(db, orderId).catch(() => ({ released: false }));
  return true;
}

/** Đơn Stock Sale gần nhất của khách (cho bề mặt xem đơn). */
export async function listMyStockOrders(db: Db, discordId: string, take = 5) {
  const rows = await db.stockOrder.findMany({
    where: { discordId: String(discordId) },
    orderBy: { createdAt: "desc" },
    take,
    include: {
      order: { select: { code: true, status: true } },
      campaign: { select: { name: true, productName: true } },
    },
  });
  return rows.map((r) => ({
    orderNumber: r.orderNumber,
    orderCode: r.order.code,
    orderStatus: r.order.status,
    campaignName: r.campaign.name,
    productName: r.campaign.productName,
    qty: r.qty,
    totalVnd: r.totalVnd,
    createdAt: r.createdAt,
  }));
}

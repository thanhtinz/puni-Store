// Poller StaffOrderJob — TẠO ĐƠN TỪ APP NHÂN VIÊN (Tín lệnh
// 2026-11-30 18:52 EST): nhân viên tạo đơn cho khách ngay trong
// App Nhân viên (Discord Activity) -> phía web ghi 1 job
// StaffOrderJob PENDING vào DB puni_store -> poller của bot bán
// hàng quét mỗi 30s -> tạo đơn THẬT bằng ĐÚNG lõi /taodon dùng
// (createPendingOrder + applyCouponToOrder + presentSepayPayment
// gửi DM hướng dẫn thanh toán cho khách).
//
// Kỷ luật như các poller job khác (recruitment/warranty/feedback):
//  - Claim NGUYÊN TỬ bằng updateMany có điều kiện (status PENDING
//    + tới hạn) đặt "lease" nextRetryAt = now + 10 phút: 2 vòng
//    quét chồng nhau / 2 process không xử lý trùng 1 job; job DONE
//    không bao giờ được xử lý lại.
//  - Lỗi NGHIỆP VỤ (khách là bot/không tìm thấy, sản phẩm ngưng
//    bán/hết hàng/không tồn tại, mã giảm không áp được) -> FAILED
//    ngay kèm lý do rõ; riêng coupon lỗi thì HUỶ đơn vừa tạo trước
//    (fail-closed như /taodon: không để khách trả đủ tiền cho đơn
//    định giảm giá).
//  - Lỗi TẠM THỜI (Discord/DB chập chờn) -> giữ PENDING,
//    attempts++ + nextRetryAt backoff luỹ thừa (trần 30 phút).
import type { Client, User } from "discord.js";
import type { PrismaClient } from "@prisma/client";
import { requirePrisma } from "./db";
import { error as logError, log } from "./logger";
import { CouponError, applyCouponToOrder } from "./coupon";
import { ShopError, cancelPendingOrder, createPendingOrder, type PendingOrderResult } from "./shop";
import { presentSepayPayment } from "./shop-commands";
import { MAIN_GUILD_ID } from "./staff-command";

const SCOPE = "staff-order";

type Db = PrismaClient;

export interface StaffOrderJobRow {
  id: string;
  staffDiscordId: string;
  staffName?: string | null;
  customerDiscordId: string;
  variantId: string;
  quantity: number;
  couponCode?: string | null;
  status: string;
  attempts: number;
  orderId?: string | null;
}

export interface StaffOrderCustomer {
  id: string;
  username: string;
  globalName: string | null;
  bot: boolean;
  /** User Discord thật để gửi DM (bản giả trong test là object giả). */
  user: User;
}

export interface StaffOrderDeps {
  /** Lấy khách trên Discord; null = không tìm thấy. */
  getCustomer: (customerDiscordId: string) => Promise<StaffOrderCustomer | null>;
  /** Role hiện tại của khách trong guild chính (cho mã ROLE);
   *  null = không lấy được (mã ROLE bị từ chối fail-closed). */
  getMemberRoleIds: (customerDiscordId: string) => Promise<string[] | null>;
  createOrder: typeof createPendingOrder;
  applyCoupon: typeof applyCouponToOrder;
  cancelOrder: typeof cancelPendingOrder;
  sendPayment: (args: {
    user: User;
    result: PendingOrderResult;
    discount: { code: string; discountVnd: bigint } | null;
  }) => Promise<{ dmSent: boolean }>;
}

/** Lỗi nghiệp vụ = FAILED ngay, không thử lại: ShopError (sản
 *  phẩm/kho/cổng/input) + CouponError. Còn lại coi là tạm thời. */
export function isStaffOrderBusinessError(err: unknown): boolean {
  return err instanceof ShopError || err instanceof CouponError;
}

function errText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 500);
}

async function markFailed(db: Db, job: StaffOrderJobRow, reason: string): Promise<void> {
  await db.staffOrderJob.update({
    where: { id: job.id },
    data: { status: "FAILED", attempts: job.attempts + 1, lastError: reason.slice(0, 500) },
  });
}

async function markRetry(db: Db, job: StaffOrderJobRow, err: unknown): Promise<void> {
  const attempts = job.attempts + 1;
  const backoff = Math.min(30 * 60_000, 30_000 * 2 ** Math.min(6, attempts));
  await db.staffOrderJob.update({
    where: { id: job.id },
    data: {
      status: "PENDING",
      attempts,
      lastError: errText(err),
      nextRetryAt: new Date(Date.now() + backoff),
    },
  });
}

/** Xử lý 1 job tạo đơn của App Nhân viên. deps cho phép test bằng
 *  DB giả + Discord giả (không chạm Discord/DB thật). Job đã DONE
 *  hoặc FAILED -> bỏ qua ngay (không tạo đơn trùng). */
export async function processOneStaffOrderJob(
  db: Db,
  job: StaffOrderJobRow,
  deps: StaffOrderDeps,
): Promise<void> {
  if (job.status === "DONE" || job.status === "FAILED") return;

  // Đã có đơn từ lần chạy trước (chỉ thiếu chốt job) -> chốt DONE.
  if (job.orderId) {
    const existing = await db.order.findUnique({ where: { id: job.orderId }, select: { code: true } }).catch(() => null);
    if (existing) {
      await db.staffOrderJob.update({
        where: { id: job.id },
        data: { status: "DONE", orderCode: existing.code, lastError: null },
      });
      return;
    }
  }

  let customer: StaffOrderCustomer | null;
  try {
    customer = await deps.getCustomer(job.customerDiscordId);
  } catch (e) {
    await markRetry(db, job, e);
    return;
  }
  if (!customer) {
    await markFailed(db, job, "Không tìm thấy khách trên Discord (ID không hợp lệ hoặc khách chưa từng ở server)");
    return;
  }
  if (customer.bot) {
    await markFailed(db, job, "Không tạo đơn cho tài khoản bot được");
    return;
  }

  let result: PendingOrderResult;
  try {
    result = await deps.createOrder(db, {
      userId: customer.id,
      username: customer.username,
      globalName: customer.globalName,
      variantId: job.variantId,
      quantity: job.quantity,
      payMethod: "SEPAY",
    });
  } catch (e) {
    if (isStaffOrderBusinessError(e)) {
      await markFailed(db, job, errText(e));
    } else {
      await markRetry(db, job, e);
    }
    return;
  }

  // Mã giảm giá (nhân viên nhập trong app): áp NGAY bằng cùng lõi
  // coupon của /taodon. Áp lỗi -> HUỶ đơn vừa tạo + job FAILED
  // kèm lý do (fail-closed như /taodon).
  let discount: { code: string; discountVnd: bigint } | null = null;
  const couponCode = job.couponCode?.trim() ? job.couponCode.trim() : null;
  if (couponCode) {
    try {
      const memberRoleIds = await deps.getMemberRoleIds(job.customerDiscordId).catch(() => null);
      const applied = await deps.applyCoupon(db, { orderId: result.orderId, code: couponCode, memberRoleIds });
      discount = { code: applied.couponCode, discountVnd: applied.discountVnd };
    } catch (e) {
      await deps.cancelOrder(db, result.orderId).catch(() => false);
      await markFailed(db, job, `Không áp được mã giảm giá ${couponCode}: ${errText(e)} — đơn vừa tạo đã huỷ`);
      return;
    }
  }

  // DM hướng dẫn thanh toán cho khách (presentSepayPayment tự nuốt
  // lỗi DM và trả dmSent=false; lỗi lạ ở đây cũng không huỷ đơn —
  // đơn đã tạo thật, khách xem được trong Mini App /user).
  let dmSent = false;
  try {
    const sent = await deps.sendPayment({ user: customer.user, result, discount });
    dmSent = sent.dmSent;
  } catch (e) {
    logError(SCOPE, `Gửi DM thanh toán cho đơn ${result.orderCode} (job ${job.id}) lỗi — đơn vẫn giữ, khách xem ở /user`, e);
  }

  await db.staffOrderJob.update({
    where: { id: job.id },
    data: {
      status: "DONE",
      orderId: result.orderId,
      orderCode: result.orderCode,
      dmSent,
      lastError: dmSent ? null : "Không gửi được DM hướng dẫn thanh toán cho khách (khách tắt DM?) — đơn đã tạo, khách xem ở Mini App /user",
    },
  });
  log(
    SCOPE,
    `Đã tạo đơn ${result.orderCode} cho khách ${job.customerDiscordId} từ App Nhân viên (staff ${job.staffDiscordId}, job ${job.id}, DM: ${dmSent ? "đã gửi" : "không gửi được"})`,
  );
}

/** Deps thật: Discord client + lõi shop/coupon dùng chung /taodon. */
function makeStaffOrderDeps(client: Client): StaffOrderDeps {
  return {
    getCustomer: async (customerDiscordId) => {
      const user = await client.users.fetch(customerDiscordId).catch(() => null);
      if (!user) return null;
      return { id: user.id, username: user.username, globalName: user.globalName, bot: user.bot, user };
    },
    getMemberRoleIds: async (customerDiscordId) => {
      const guild = await client.guilds.fetch(MAIN_GUILD_ID).catch(() => null);
      if (!guild) return null;
      const member = await guild.members.fetch(customerDiscordId).catch(() => null);
      return member ? [...member.roles.cache.keys()] : null;
    },
    createOrder: createPendingOrder,
    applyCoupon: applyCouponToOrder,
    cancelOrder: cancelPendingOrder,
    sendPayment: async ({ user, result, discount }) => {
      const { dmSent } = await presentSepayPayment({ user, result, discount });
      return { dmSent };
    },
  };
}

let staffOrderJobBusy = false;

/** Quét hàng đợi tạo đơn từ App Nhân viên (poller gọi mỗi vòng):
 *  claim nguyên tử từng job bằng lease nextRetryAt trước khi xử lý. */
export async function processStaffOrderJobs(client: Client): Promise<void> {
  if (staffOrderJobBusy) return;
  staffOrderJobBusy = true;
  try {
    const db = requirePrisma();
    const now = new Date();
    const jobs = await db.staffOrderJob.findMany({
      where: {
        status: "PENDING",
        OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
      },
      orderBy: { createdAt: "asc" },
      take: 3,
    });
    const deps = makeStaffOrderDeps(client);
    for (const job of jobs) {
      // Claim nguyên tử: chỉ 1 vòng quét/process thắng được khi
      // job còn PENDING và đã tới hạn; lease 10 phút giữ job khỏi
      // vòng quét sau trong lúc đang xử lý.
      const claim = await db.staffOrderJob.updateMany({
        where: {
          id: job.id,
          status: "PENDING",
          OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
        },
        data: { nextRetryAt: new Date(Date.now() + 10 * 60_000) },
      });
      if (claim.count !== 1) continue;
      try {
        await processOneStaffOrderJob(db, job, deps);
      } catch (e) {
        await markRetry(db, job, e).catch(() => {});
        logError(SCOPE, `Job tạo đơn ${job.id} lỗi ngoài dự kiến (thử lại sau backoff)`, e);
      }
    }
  } catch (e) {
    logError(SCOPE, "Quét job tạo đơn nhân viên lỗi", e);
  } finally {
    staffOrderJobBusy = false;
  }
}

let staffOrderPollerStarted = false;

/** Poller tạo đơn App Nhân viên: quét StaffOrderJob mỗi 30s. */
export function startStaffOrderPoller(client: Client): void {
  if (staffOrderPollerStarted) return;
  staffOrderPollerStarted = true;
  const tick = async () => {
    await processStaffOrderJobs(client).catch((e) => logError(SCOPE, "Vòng job tạo đơn nhân viên lỗi", e));
  };
  setTimeout(() => void tick(), 13000);
  setInterval(() => void tick(), 30000);
  log(SCOPE, "Poller tạo đơn App Nhân viên đã chạy (job StaffOrderJob mỗi 30s)");
}

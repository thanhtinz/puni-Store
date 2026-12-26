import type { PrismaClient } from "@prisma/client";
import {
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type GuildMember,
  type APIInteractionGuildMember,
} from "discord.js";
import { formatVnd, formatVnDateTime } from "./format";
import {
  formatOrderStatusView,
  safeLabel,
  statusText,
} from "./shop-order-view";
import {
  normalizeOrderCode,
  parseShopStaffRoleIds,
  shopStaffAllowed,
  shopStaffRolesKey,
} from "./shop-security";

export function supportCommands() {
  return [
    new SlashCommandBuilder()
      .setName("tracuu")
      .setDescription(
        "Xem 5 đơn gần nhất của bạn hoặc tra một mã đơn trong bot Puni.",
      )
      .addStringOption((o) =>
        o
          .setName("order")
          .setDescription("Mã đơn, ví dụ PUNI100001")
          .setMaxLength(40),
      ),
    new SlashCommandBuilder()
      .setName("tonkho")
      .setDescription("Tìm sản phẩm và biến thể trong kho bot Puni.")
      .addStringOption((o) =>
        o
          .setName("ten")
          .setDescription("Tên sản phẩm hoặc biến thể")
          .setMinLength(2)
          .setMaxLength(60)
          .setRequired(true),
      ),
    new SlashCommandBuilder()
      .setName("doisoat")
      .setDescription("Kiểm tra chênh lệch giữa đơn và kho bot Puni (staff).")
      .setDefaultMemberPermissions(0n),
  ];
}

type Actor = Pick<
  ChatInputCommandInteraction,
  "guildId" | "memberPermissions" | "member"
>;
export function inShop(
  guildId: string | null,
  trusted: string | null,
): guildId is string {
  return !!trusted && /^\d{5,25}$/.test(trusted) && guildId === trusted;
}
export async function hasShopAccess(
  db: PrismaClient,
  i: Actor,
  trusted: string | null,
) {
  if (!inShop(i.guildId, trusted) || !i.member) return false;
  const roles = (i.member as APIInteractionGuildMember | GuildMember).roles;
  const roleIds = Array.isArray(roles) ? roles : [...roles.cache.keys()];
  const setting = await db.setting.findUnique({
    where: { key: shopStaffRolesKey(i.guildId) },
    select: { value: true },
  });
  return shopStaffAllowed({
    guildId: i.guildId,
    isAdminPerm: !!i.memberPermissions?.has(PermissionFlagsBits.Administrator),
    isManageGuildPerm: !!i.memberPermissions?.has(
      PermissionFlagsBits.ManageGuild,
    ),
    memberRoleIds: roleIds.filter((id) => id !== i.guildId),
    staffRoleIds: parseShopStaffRoleIds(setting?.value ?? null),
  });
}

const select = {
  code: true,
  status: true,
  totalVnd: true,
  createdAt: true,
  expiresAt: true,
  items: {
    select: { productName: true, variantName: true, quantity: true },
    take: 8,
  },
} as const;
const missing = "Không tìm thấy đơn phù hợp với tài khoản của bạn.";
type Audit = (event: string) => void;

// Counts only. No inventory secrets, addresses, customer identifiers or payment references.
export async function reconcile(db: PrismaClient) {
  const [result] = await db.$queryRaw<
    {
      pending: number;
      paid: number;
      mismatch: number;
      orphan: number;
      linked: number;
    }[]
  >`
    WITH active AS (
      SELECT o.id, o.status, COUNT(i.id) AS lines, MIN(i."variantId") AS variant,
             SUM(i.quantity) AS qty, BOOL_OR(i."deliveryData" IS NOT NULL) AS written
      FROM "Order" o LEFT JOIN "OrderItem" i ON i."orderId"=o.id
      WHERE o.status IN ('PAID','AWAITING_PAYMENT')
      GROUP BY o.id, o.status
    ), held AS (
      SELECT "orderId", COUNT(*) AS n, MIN("variantId") AS lo, MAX("variantId") AS hi,
             BOOL_AND(status='RESERVED') AS valid
      FROM "StockItem" WHERE "orderId" IS NOT NULL GROUP BY "orderId"
    )
    SELECT COUNT(*) FILTER (WHERE a.status='AWAITING_PAYMENT')::int AS pending,
           COUNT(*) FILTER (WHERE a.status='PAID')::int AS paid,
           COUNT(*) FILTER (WHERE a.written OR a.lines<>1 OR a.qty<1 OR a.variant IS NULL OR h.n IS NULL
             OR NOT h.valid OR h.n<>a.qty OR h.lo<>a.variant OR h.hi<>a.variant)::int AS mismatch,
           (SELECT COUNT(*)::int FROM "StockItem" s WHERE s.status='RESERVED'
             AND NOT EXISTS (SELECT 1 FROM active b WHERE b.id=s."orderId")) AS orphan,
           (SELECT COUNT(*)::int FROM "StockItem" WHERE status='AVAILABLE' AND "orderId" IS NOT NULL) AS linked
    FROM active a LEFT JOIN held h ON h."orderId"=a.id`;
  return result;
}

async function answer(
  db: PrismaClient,
  i: ChatInputCommandInteraction,
  trusted: string | null,
  audit: Audit,
) {
  if (i.commandName === "doisoat") {
    if (!(await hasShopAccess(db, i, trusted))) {
      audit("reconciliation.denied");
      return "Chỉ nhân viên của shop được đối soát.";
    }
    const r = await reconcile(db);
    audit("reconciliation.read");
    return [
      "**Đối soát kho bot Puni**",
      "Chờ thanh toán: " + r.pending + " · Đã thanh toán, chưa giao: " + r.paid,
      "Đơn lệch kho: " + r.mismatch,
      "Hàng giữ không có đơn đang xử lý: " + r.orphan,
      "Hàng khả dụng còn gắn đơn: " + r.linked,
      "Chỉ đọc · Không tự điều chỉnh kho.",
    ].join("\n");
  }
  if (i.commandName === "tonkho") {
    if (!inShop(i.guildId, trusted))
      return "Hãy mở lệnh trong máy chủ Discord của shop.";
    const q = i.options.getString("ten", true).trim();
    if (q.length < 2 || q.length > 60 || /[%_\\]/.test(q))
      return "Nhập từ 2 đến 60 ký tự tên sản phẩm.";
    const match = { contains: q, mode: "insensitive" as const };
    const rows = await db.variant.findMany({
      where: {
        active: true,
        product: {
          active: true,
          OR: [{ categoryId: null }, { category: { active: true } }],
        },
        OR: [{ name: match }, { product: { name: match } }],
      },
      orderBy: [{ product: { name: "asc" } }, { name: "asc" }, { id: "asc" }],
      take: 7,
      select: {
        name: true,
        product: { select: { name: true } },
        priceVnd: true,
        _count: {
          select: { stock: { where: { status: "AVAILABLE", orderId: null } } },
        },
      },
    });
    if (!rows.length) return "Không tìm thấy sản phẩm đang bán trong kho bot.";
    return [
      "**Kho bot Puni · VND**",
      ...rows
        .slice(0, 6)
        .map(
          (r) =>
            "• " +
            safeLabel(r.product.name) +
            " · " +
            safeLabel(r.name) +
            " — " +
            formatVnd(r.priceVnd) +
            " · " +
            (r._count.stock ? "Còn hàng" : "Hết hàng"),
        ),
      rows.length > 6 ? "Còn kết quả khác, hãy nhập tên cụ thể hơn." : "",
    ]
      .join("\n")
      .trim();
  }
  const userId = i.user.id;
  const input = i.options.getString("order");
  if (input === null) {
    const rows = await db.order.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { seq: "desc" }],
      take: 5,
      select: { code: true, status: true, totalVnd: true, createdAt: true },
    });
    if (!rows.length) return "Bạn chưa có đơn nào trong bot Puni.";
    return [
      "**Đơn gần đây của bạn · Bot Puni**",
      ...rows.map(
        (r) =>
          "• " +
          safeLabel(r.code) +
          " · " +
          formatVnDateTime(r.createdAt) +
          " · " +
          formatVnd(r.totalVnd) +
          " · " +
          statusText(r.status),
      ),
    ].join("\n");
  }
  const code = normalizeOrderCode(input);
  if (!code) return "Mã đơn không hợp lệ.";
  const own = await db.order.findFirst({ where: { code, userId }, select });
  if (own) return formatOrderStatusView(own);
  if (!(await hasShopAccess(db, i, trusted))) return missing;
  const other = await db.order.findUnique({ where: { code }, select });
  audit(other ? "staff.lookup" : "staff.miss");
  return other ? formatOrderStatusView(other) : missing;
}

// Per-process burst limit, bounded even if many Discord accounts use the command.
export function makeSupportHandler(now = Date.now) {
  const bucket = new Map<string, { until: number; uses: number }>();
  return async (
    i: ChatInputCommandInteraction,
    db: PrismaClient,
    trusted: string | null,
    audit: Audit,
  ) => {
    if (!["tracuu", "tonkho", "doisoat"].includes(i.commandName)) return false;
    await i.deferReply({ ephemeral: true });
    const time = now();
    for (const [key, b] of bucket) {
      if (b.until > time) break;
      bucket.delete(key);
    }
    const key = i.user.id;
    const record = bucket.get(key) ?? { until: time + 30000, uses: 0 };
    let content = "Bạn đang tra cứu quá nhanh. Vui lòng thử lại sau 30 giây.";
    if (++record.uses <= 8 && (bucket.has(key) || bucket.size < 5000)) {
      bucket.set(key, record);
      try {
        content = await answer(db, i, trusted, audit);
      } catch {
        audit("support.error");
        content = "Tạm thời không thể tra cứu. Vui lòng thử lại sau.";
      }
    }
    await i.editReply({ content, allowedMentions: { parse: [] } });
    return true;
  };
}
export const handleSupport = makeSupportHandler();

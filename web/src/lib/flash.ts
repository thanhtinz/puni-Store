import { prisma } from "./db";
import { getSettings, DEFAULT_SETTINGS } from "./settings";

/** Flash sale: giảm THÊM % trên giá sản phẩm Premium trong khung giờ, theo
 *  PHẠM VI (scope): "PREMIUM" = chỉ sản phẩm Premium, "ALL" = mọi sản phẩm.
 *  (Phạm vi "SMM" đã gỡ cùng đợt gỡ SMM 2026-11-12 — đợt cũ ghi scope SMM
 *  trong DB không còn khớp điều kiện đọc nào nên không áp giá nữa.)
 *  Quy tắc chọn đợt: trong các đợt đang chạy của site mà phạm vi bao phủ,
 *  chỉ lấy MỘT đợt % CAO NHẤT (không cộng dồn nhiều đợt); productIds
 *  null/rỗng = áp toàn bộ. Giá được áp tại createPremiumOrder (server) +
 *  hiển thị ở thẻ sản phẩm/API/form để nhất quán.
 *
 *  GIỚI HẠN LƯỢT SALE (Tín lệnh 2026-12-05): mỗi sản phẩm trong một đợt
 *  có thể có GIỚI HẠN số lượt được áp giá flash (admin đặt ở
 *  /tinklh/flash-sale qua limitsJson; không đặt = không giới hạn như
 *  trước). Đơn áp flash GIỮ 1 lượt: trừ NGUYÊN TỬ trong transaction
 *  tạo đơn (consumeFlashQuota — cùng kỷ luật consumePromo), đơn bị
 *  HUỶ/HẾT HẠN thì BÙ LẠI đúng 1 lần (cờ flashReleased trên đơn —
 *  releaseOrderFlashUnits). Hết lượt -> sản phẩm quay về giá thường ở
 *  MỌI đường đọc của file này (flashPercentForProduct /
 *  flashDealForProduct / flashPercentWithUsage), không kênh nào lách. */

export type FlashSaleRow = { id: number; name: string; percent: number; startsAt: Date; endsAt: Date; scope: string; serviceIds: string | null; productIds: string | null; limitsJson?: string | null };
export type FlashKind = "PREMIUM";

export async function getActiveFlashSale(kind?: FlashKind): Promise<FlashSaleRow | null> {
  try {
    // Công tắc module Flash Sale (đợt 126): tắt ở Admin → Mô-đun thì coi
    // như không có đợt nào — chặn TẠI ĐÂY, điểm đọc duy nhất, nên cả khung
    // trang chủ lẫn áp giá trong đơn đều tắt theo, không sót bề mặt nào.
    const sGate = await getSettings();
    if (sGate.module_flashsale === "0") return null;
    const now = new Date();
    const sale = await prisma.flashSale.findFirst({
      where: {
        active: true, startsAt: { lte: now }, endsAt: { gte: now },
        ...(kind ? { scope: { in: [kind, "ALL"] } } : {}),
      },
      orderBy: { percent: "desc" },
    });
    if (!sale) return null;
    // Trần % giảm do admin đặt (setting flash_max_percent) — áp TẠI ĐÂY, điểm
    // đọc duy nhất, để mọi nơi tính tiền/hiển thị đều nhận % đã kẹp.
    const s = await getSettings();
    const raw = parseInt(s.flash_max_percent || "");
    const cap = Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : parseInt(DEFAULT_SETTINGS.flash_max_percent);
    const row = sale as FlashSaleRow;
    row.percent = Math.min(row.percent, cap);
    return row;
  } catch {
    return null;
  }
}

function idsInclude(json: string | null, id: number): boolean {
  if (!json || !json.trim()) return true;
  try {
    const ids = JSON.parse(json) as number[];
    return !Array.isArray(ids) || ids.length === 0 || ids.includes(id);
  } catch {
    return true;
  }
}

export function flashAppliesToProduct(sale: FlashSaleRow | null, productId: number): boolean {
  if (!sale) return false;
  return idsInclude(sale.productIds, productId);
}

/* ================= GIỚI HẠN LƯỢT SALE ================= */

/** Parse limitsJson của một đợt -> map productId -> giới hạn.
 *  JSON hỏng / không phải object / giá trị không phải số nguyên
 *  dương -> bỏ qua mục đó (fail-soft về "không giới hạn" cho mục
 *  hỏng, KHÔNG tự bịa giới hạn). */
export function parseFlashLimits(json: string | null | undefined): Map<number, number> {
  const out = new Map<number, number>();
  if (!json || !json.trim()) return out;
  try {
    const obj = JSON.parse(json) as Record<string, unknown>;
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
    for (const [k, v] of Object.entries(obj)) {
      const pid = Number(k);
      const lim = Math.floor(Number(v));
      if (Number.isFinite(pid) && pid > 0 && Number.isFinite(lim) && lim > 0) out.set(pid, lim);
    }
  } catch {
    return out;
  }
  return out;
}

/** Giới hạn lượt của 1 sản phẩm trong 1 đợt; null = không giới hạn. */
export function flashLimitForProduct(sale: FlashSaleRow | null, productId: number): number | null {
  if (!sale) return null;
  return parseFlashLimits(sale.limitsJson).get(productId) ?? null;
}

/** Toàn bộ số lượt ĐÃ DÙNG của một đợt (1 query) -> map productId -> used. */
export async function getFlashUsageMap(saleId: number): Promise<Map<number, number>> {
  const rows = await prisma.flashSaleUsage.findMany({ where: { saleId }, select: { productId: true, used: true } });
  return new Map(rows.map((r) => [r.productId, r.used]));
}

/** Số lượt CÒN LẠI của 1 sản phẩm trong 1 đợt; null = không giới hạn.
 *  Thuần — dùng cho các bề mặt hiển thị đã nạp sẵn usage map. */
export function flashRemainingWithUsage(sale: FlashSaleRow | null, productId: number, usage: Map<number, number>): number | null {
  const limit = flashLimitForProduct(sale, productId);
  if (limit == null) return null;
  return Math.max(0, limit - (usage.get(productId) || 0));
}

/** % flash HIỆU LỰC của 1 sản phẩm khi đã có usage map: 0 khi sản
 *  phẩm ngoài phạm vi đợt HOẶC đã hết lượt. Đây là cổng hiển thị
 *  dùng chung — bề mặt nào tính % flash đều phải qua đây (hoặc
 *  flashPercentForProduct) để hết lượt là về giá thường khắp nơi. */
export function flashPercentWithUsage(sale: FlashSaleRow | null, productId: number, usage: Map<number, number>): number {
  if (!sale || !flashAppliesToProduct(sale, productId)) return 0;
  const remaining = flashRemainingWithUsage(sale, productId, usage);
  return remaining === 0 ? 0 : sale.percent;
}

/** Đợt flash HIỆU LỰC cho 1 sản phẩm kèm % đã kẹp trần — null khi
 *  không có đợt / sản phẩm ngoài phạm vi / ĐÃ HẾT LƯỢT. Điểm đọc
 *  của các đường TIỀN (orders/purchase/discord-shop): consume lúc
 *  tạo đơn vẫn là chốt nguyên tử cuối cùng, hàm này chỉ quyết định
 *  giá + đợt sẽ trừ lượt. */
export async function flashDealForProduct(productId: number): Promise<{ sale: FlashSaleRow; percent: number } | null> {
  const sale = await getActiveFlashSale("PREMIUM");
  if (!sale || !flashAppliesToProduct(sale, productId)) return null;
  const limit = flashLimitForProduct(sale, productId);
  if (limit != null) {
    const usage = await getFlashUsageMap(sale.id);
    if ((usage.get(productId) || 0) >= limit) return null;
  }
  return { sale, percent: sale.percent };
}

export async function flashPercentForProduct(productId: number): Promise<number> {
  const deal = await flashDealForProduct(productId);
  return deal ? deal.percent : 0;
}

export function applyFlashAmount(amount: number, percent: number): number {
  if (!percent || percent <= 0) return amount;
  // percent luôn đã qua trần flash_max_percent ở getActiveFlashSale — không kẹp lại tại đây.
  return Math.max(1, Math.round(amount * (1 - percent / 100)));
}

type TxLike = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** TRỪ 1 lượt sale cho (đợt, sản phẩm) BÊN TRONG transaction tạo
 *  đơn — nguyên tử bằng CAS trên chính giá trị `used` đã đọc: hai
 *  đơn đua nhau ở lượt cuối thì chỉ MỘT đơn tăng được; đơn còn lại
 *  đọc lại, thấy đã chạm giới hạn và bị từ chối (false) để tầng gọi
 *  huỷ toàn bộ transaction tiền. Sản phẩm không đặt giới hạn vẫn
 *  ghi used (để admin thấy số đã dùng) và không bao giờ bị từ chối
 *  vì giới hạn. Trả false CHỈ khi đã hết lượt. */
export async function consumeFlashQuota(tx: TxLike, sale: FlashSaleRow, productId: number): Promise<boolean> {
  const limit = flashLimitForProduct(sale, productId);
  await tx.flashSaleUsage.upsert({
    where: { saleId_productId: { saleId: sale.id, productId } },
    create: { saleId: sale.id, productId, used: 0 },
    update: {},
  });
  if (limit == null) {
    // Không giới hạn: tăng thẳng (bản thân lệnh increment đã nguyên
    // tử) — used chỉ để admin đối chiếu số đã dùng.
    await tx.flashSaleUsage.update({
      where: { saleId_productId: { saleId: sale.id, productId } },
      data: { used: { increment: 1 } },
    });
    return true;
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await tx.flashSaleUsage.findUnique({
      where: { saleId_productId: { saleId: sale.id, productId } },
      select: { used: true },
    });
    const used = row?.used ?? 0;
    if (used >= limit) return false;
    const cas = await tx.flashSaleUsage.updateMany({
      where: { saleId: sale.id, productId, used },
      data: { used: used + 1 },
    });
    if (cas.count === 1) return true;
    // CAS trượt = có transaction khác vừa trừ — đọc lại và thử tiếp.
  }
  // Đua nhau quá dày ở đúng lượt cuối: coi như hết lượt (fail-closed).
  return false;
}

/** Trừ 1 lượt trong transaction RIÊNG — cho các đường tạo đơn
 *  không có sẵn transaction tiền dùng chung (đơn Discord chờ thanh
 *  toán). False = đã hết lượt. */
export async function tryConsumeFlashQuota(sale: FlashSaleRow, productId: number): Promise<boolean> {
  return prisma.$transaction((tx) => consumeFlashQuota(tx, sale, productId));
}

/** BÙ LẠI 1 lượt cho (đợt, sản phẩm): trừ có điều kiện used > 0 nên
 *  gọi trùng/đua nhau cũng không bao giờ xuống âm. Đợt đã bị xoá
 *  (usage cascade mất theo) thì updateMany trúng 0 dòng — im lặng
 *  bỏ qua, lượt của đợt đã xoá không còn ý nghĩa. */
export async function releaseFlashQuota(saleId: number, productId: number): Promise<void> {
  await prisma.flashSaleUsage.updateMany({
    where: { saleId, productId, used: { gt: 0 } },
    data: { used: { decrement: 1 } },
  }).catch(() => {});
}

/** BÙ LẠI lượt flash mà MỘT ĐƠN đang giữ — gọi ở MỌI đường huỷ/hết
 *  hạn đơn. Chốt "đúng 1 lần" bằng CAS trên cờ flashReleased của
 *  chính đơn (khuôn promoReleased của đơn Boost): chỉ lượt gọi nào
 *  lật được cờ mới thật sự trừ usage; gọi lại/gọi đua đều no-op.
 *  Đơn không áp flash (flashSaleId null) -> no-op. */
export async function releaseOrderFlashUnits(order: { id: number; flashSaleId: number | null; flashReleased: boolean; variantId: number }): Promise<void> {
  if (!order.flashSaleId || order.flashReleased) return;
  const cas = await prisma.premiumOrder.updateMany({
    where: { id: order.id, flashSaleId: { not: null }, flashReleased: false },
    data: { flashReleased: true },
  }).catch(() => ({ count: 0 }));
  if (cas.count === 0) return;
  const variant = await prisma.premiumVariant.findUnique({
    where: { id: order.variantId },
    select: { productId: true },
  }).catch(() => null);
  if (variant) await releaseFlashQuota(order.flashSaleId, variant.productId);
}

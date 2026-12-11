import * as crypto from "crypto";
import { prisma } from "./db";
import {
  getPuniPayConfig, puniSepayReady, puniBoltcoinReady, puniVietqrUrl,
  createPuniBoltcoinOrder, getStoredWebhookSecret, getStoredBoltcoinWebhookSecret,
  verifyBoltcoinWebhookSignature, timingSafeEq,
  normPuniPayMethod, parsePuniGateways, puniGatewayArtifact, puniMethodsSnapshot,
  parsePuniBoltcoinExternalId, puniBoltcoinNetworkArtifact,
  PUNI_PAY_METHOD_NONE, type PuniPayMethods,
} from "./puni-store-db";
import {
  createVeyraBoost, createVeyraOrder, getVeyraBoost, saveTokenOrderRecord,
  validateCreateBoostInput, VeyraBoostError, type VeyraConfig, type VeyraProduct,
} from "./veyra-boost";
import type { Provider } from "@prisma/client";
import { getSubsavrProvider, subsavrConfigured, SubsavrError } from "./subsavr";
import {
  ssBoostQuote, ssBoostCreateOrder, ssBoostGetOrder, subsavrBoostRequestId,
  monthsToSsDuration, classifySsBoostOrder, isLiveSsBoostOrder, isSsBoostStockError,
  isSsBoostDefinitiveError,
} from "./subsavr-boost";
import { getBoostAvailability, readBoostStockState, refreshBoostStock, boostSourceOrder, getVeyraAffordableBoosts, markVeyraBoostStock, markSubsavrBoostStock } from "./boost-stock";
import { getSettings, invalidateSettingsCache } from "./settings";
import type { Prisma } from "@prisma/client";
import { getPaymegateConfig, pmgCreateOrder, pmgAmountMatches } from "./paymegate";
import { checkPromo, consumePromo, releasePromoByCode } from "./promo";

/**
 * BOOST bán cho khách trên WEB (Tín lệnh 2026-12-01 18:26–18:34):
 * giá TUYẾN TÍNH từ MỐC 2 BOOST — admin chỉ cấu hình ĐÚNG 2 giá
 * mốc ở /tinklh/sanpham (Tín lệnh 2026-12-04 14:56; bảng
 * PuniBoostPackage là read-model được đồng bộ từ giá mốc, xem
 * khối GIÁ MỐC bên dưới), fulfil qua API Veyra (lib veyra-boost —
 * driver đã kiểm chứng khớp tài liệu chính thức, xem
 * ~/workspace/veyra-subsavr-research/VEYRA-API-REPORT.md).
 *
 * Tiền: thanh toán TRỰC TIẾP từng đơn qua ĐÚNG cổng duy nhất của bot
 * (cấu hình đọc từ DB puni_store qua getPuniPayConfig — cùng đường
 * tiền với đơn web thường): SePay = chuyển khoản nội dung mã đơn,
 * Boltcoin = USDT. Mã đơn BST<100000+id> là namespace RIÊNG: webhook
 * cổng rẽ nhánh theo mã này (xem route webhook) nên không bao giờ
 * khớp nhầm đơn PUNI của bot, và đơn boost KHÔNG nằm trong DB bot
 * (không có kho StockItem — bot không giao nhầm được).
 *
 * Fulfil (fulfilPuniBoostOrder): MUA ĐÚNG SỐ THIẾU bằng một
 * POST /orders ở Veyra rồi boost qua đơn đó (luật mua token của
 * Tín: chỉ mua đúng số thiếu, một đợt, ngay lúc cần); Veyra hết
 * stock/số dư thì phần còn thiếu tự chuyển qua SubSavr. KHO TOKEN
 * ĐÃ BỎ (Tín lệnh 2026-12-02 21:31): fulfil KHÔNG đọc/ghi bảng
 * VaultToken nữa — dữ liệu kho cũ giữ nguyên inert trong DB.
 * Veyra KHÔNG có idempotency: mỗi chunk được ghi sổ TRƯỚC khi
 * gọi; lỗi HTTP rõ ràng = boost chưa tạo (đánh dấu failed); lỗi
 * MẠNG (không rõ kết quả) = chunk "unknown" + đơn FAILED_PENDING
 * chờ chủ shop đối chiếu tay — TUYỆT ĐỐI không tự tạo lại (tránh
 * boost trùng), không báo giao khi chưa boost thật.
 */

export class PuniBoostError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "PuniBoostError";
    this.code = code;
  }
}

function boostError(code: string, message: string): PuniBoostError {
  return new PuniBoostError(code, message);
}

/* ================= Gói boost (cấu giá ở /tinklh) ================= */

/* ---------- GIÁ MỐC BOOST (Tín lệnh 2026-12-04 14:56) ----------
 * Giá Boost tính TUYẾN TÍNH từ mốc 2 boost: cấu hình giá CHỈ
 * còn ĐÚNG 2 giá mốc (2 boost · 1 tháng, 2 boost · 3 tháng) đặt
 * ở trang Sản phẩm & Giá (/tinklh/sanpham) như một sản phẩm
 * thường; trang Nguồn cung cấp KHÔNG còn quản lý giá/gói Boost.
 * Mọi gói n boost (chẵn 2..200) TỰ SUY: giá(n) = mốc × n/2 —
 * n chẵn nên kết quả luôn là số nguyên, không cần làm tròn.
 *
 * Bảng PuniBoostPackage GIỮ làm read-model (đơn BST có FK vào
 * gói; web bán, form staff/admin, đăng giá Discord đều đọc bảng
 * này qua listPuniBoostPackages): savePuniBoostBasePrices ghi
 * Setting + ĐỒNG BỘ LẠI TOÀN BỘ BẢNG trong CÙNG 1 transaction,
 * nên không tồn tại trạng thái giá gói nào lệch giá mốc. */
export const BOOST_BASE_PRICE_KEY_1M = "boost_base_price_1m_vnd";
export const BOOST_BASE_PRICE_KEY_3M = "boost_base_price_3m_vnd";
export const BOOST_BASE_DEFAULTS: Record<number, number> = { 1: 15000, 3: 35000 };

/** Giá 1 gói suy từ giá mốc 2 boost — hàm THUẦN để test độc lập:
 *  giá(n) = mốc × n/2 (n chẵn 2..200 -> luôn nguyên). */
export function boostPriceFromBase(basePer2: number, boosts: number): number {
  return Math.floor(basePer2) * (Math.floor(boosts) / 2);
}

/** Tên gói chuẩn (khớp bản seed 2026-12-03: "14 Boost · 1 tháng"). */
export function boostPackageName(boosts: number, months: number): string {
  return `${boosts} Boost · ${months} tháng`;
}

/** Thứ tự gói chuẩn: 1 tháng = 1..100, 3 tháng = 101..200. */
export function boostPackageSort(boosts: number, months: number): number {
  return (months === 3 ? 100 : 0) + boosts / 2;
}

/** Đọc 2 giá mốc hiện hành. Setting thiếu/hỏng -> lùi về giá
 *  của gói 2 boost đang lưu trong bảng (trạng thái trước khi có
 *  Setting), cuối cùng mới tới mặc định gốc 15.000/35.000 — đọc
 *  ở đâu cũng ra đúng giá đang bán, không gãy vì thiếu Setting. */
export async function getPuniBoostBasePrices(): Promise<{ base1m: number; base3m: number }> {
  const s = await getSettings().catch(() => ({} as Record<string, string>));
  const parse = (v: string | undefined) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  let base1m = parse(s[BOOST_BASE_PRICE_KEY_1M]);
  let base3m = parse(s[BOOST_BASE_PRICE_KEY_3M]);
  if (!base1m || !base3m) {
    const anchors = await prisma.puniBoostPackage.findMany({
      where: { boosts: 2, months: { in: [1, 3] } },
      select: { months: true, priceVnd: true },
    }).catch(() => [] as { months: number; priceVnd: number }[]);
    if (!base1m) base1m = anchors.find((a) => a.months === 1)?.priceVnd || BOOST_BASE_DEFAULTS[1];
    if (!base3m) base3m = anchors.find((a) => a.months === 3)?.priceVnd || BOOST_BASE_DEFAULTS[3];
  }
  return { base1m, base3m };
}

/** Đồng bộ TOÀN BỘ bảng gói theo 2 giá mốc (chạy trong
 *  transaction của savePuniBoostBasePrices): gói có sẵn -> giá
 *  cập nhật theo công thức; gói thiếu (bị xoá tay) -> tạo lại
 *  đúng tên/thứ tự chuẩn, đang bán. Sau hàm này MỌI gói khớp
 *  công thức mốc — không còn đường nào giữ giá cũ lệch mốc. */
async function syncBoostPackagesFromBase(
  tx: Prisma.TransactionClient,
  base: { base1m: number; base3m: number },
): Promise<number> {
  let touched = 0;
  for (const months of [1, 3] as const) {
    const basePer2 = months === 1 ? base.base1m : base.base3m;
    for (let boosts = 2; boosts <= 200; boosts += 2) {
      const priceVnd = boostPriceFromBase(basePer2, boosts);
      const existing = await tx.puniBoostPackage.findFirst({
        where: { months, boosts },
        select: { id: true },
      });
      if (existing) {
        await tx.puniBoostPackage.update({ where: { id: existing.id }, data: { priceVnd } });
      } else {
        await tx.puniBoostPackage.create({
          data: {
            name: boostPackageName(boosts, months), boosts, months, priceVnd,
            active: true, sort: boostPackageSort(boosts, months),
          },
        });
      }
      touched++;
    }
  }
  return touched;
}

/** Lưu 2 GIÁ MỐC Boost — đường ghi giá Boost DUY NHẤT của admin
 *  kể từ 2026-12-04. Validate fail-closed (số nguyên dương);
 *  ghi Setting + đồng bộ toàn bộ 200 gói trong 1 transaction
 *  (nửa chừng lỗi = không đổi gì cả). Đổi mốc -> chuông báo giá
 *  bắn 1 lần cho mỗi thời hạn đổi (thực thể boost/hub như cũ). */
export async function savePuniBoostBasePrices(input: {
  base1m: number; base3m: number;
}): Promise<{ base1m: number; base3m: number; packages: number }> {
  const base1m = Math.floor(Number(input.base1m));
  const base3m = Math.floor(Number(input.base3m));
  for (const [label, v] of [["1 tháng", base1m], ["3 tháng", base3m]] as const) {
    if (!Number.isInteger(v) || v <= 0 || v > 1_000_000_000) {
      throw boostError("INVALID_INPUT", `Giá mốc 2 boost · ${label} phải là số nguyên dương (VNĐ).`);
    }
  }
  const before = await getPuniBoostBasePrices();
  const packages = await prisma.$transaction(async (tx) => {
    await tx.setting.upsert({
      where: { key: BOOST_BASE_PRICE_KEY_1M },
      create: { key: BOOST_BASE_PRICE_KEY_1M, value: String(base1m) },
      update: { value: String(base1m) },
    });
    await tx.setting.upsert({
      where: { key: BOOST_BASE_PRICE_KEY_3M },
      create: { key: BOOST_BASE_PRICE_KEY_3M, value: String(base3m) },
      update: { value: String(base3m) },
    });
    return syncBoostPackagesFromBase(tx, { base1m, base3m });
  });
  invalidateSettingsCache();
  for (const [months, oldPrice, newPrice] of [[1, before.base1m, base1m], [3, before.base3m, base3m]] as const) {
    if (oldPrice !== newPrice) {
      void import("./price-alerts").then((m) => m.firePriceChanged({
        entityType: "boost",
        entityId: "hub",
        label: boostPackageName(2, months),
        oldPrice,
        newPrice,
        productUrl: "/discord/boost",
        batchId: `boost-base-${months}m-${Date.now()}`,
      })).catch(() => {});
    }
  }
  return { base1m, base3m, packages };
}

export type PuniBoostPackageRow = {
  id: number; name: string; boosts: number; months: number;
  priceVnd: number; active: boolean; sort: number;
};

export async function listPuniBoostPackages(activeOnly = false): Promise<PuniBoostPackageRow[]> {
  const rows = await prisma.puniBoostPackage.findMany({
    where: activeOnly ? { active: true } : undefined,
    orderBy: [{ sort: "asc" }, { id: "asc" }],
  });
  return rows.map((r) => ({
    id: r.id, name: r.name, boosts: r.boosts, months: r.months,
    priceVnd: r.priceVnd, active: r.active, sort: r.sort,
  }));
}

/** Lưu gói boost (tạo mới khi id trống) — validate fail-closed:
 *  số boost chẵn 2..200 (mỗi token = 2 boost), hạn 1|3 tháng,
 *  giá nguyên dương. LƯU Ý 2026-12-04: admin KHÔNG còn gọi hàm
 *  này — giá Boost đi qua ĐÚNG 1 đường savePuniBoostBasePrices
 *  (2 giá mốc) để giá gói không bao giờ lệch mốc. Hàm giữ cho
 *  các script seed production cũ (idempotent theo gói). */
export async function savePuniBoostPackage(input: {
  id?: number | null; name: string; boosts: number; months: number;
  priceVnd: number; active?: boolean; sort?: number;
}): Promise<{ id: number }> {
  const name = String(input.name || "").trim().slice(0, 100);
  if (!name) throw boostError("INVALID_INPUT", "Chưa nhập tên gói boost.");
  const boosts = Math.floor(Number(input.boosts));
  if (!Number.isInteger(boosts) || boosts < 2 || boosts > 200 || boosts % 2 !== 0) {
    throw boostError("INVALID_INPUT", "Số boost phải là số chẵn từ 2 đến 200 (mỗi token = 2 boost).");
  }
  const months = Math.floor(Number(input.months));
  if (months !== 1 && months !== 3) throw boostError("INVALID_INPUT", "Hạn gói chỉ có 1 tháng hoặc 3 tháng.");
  const priceVnd = Math.floor(Number(input.priceVnd));
  if (!Number.isInteger(priceVnd) || priceVnd <= 0) throw boostError("INVALID_INPUT", "Giá bán phải là số nguyên dương (VNĐ).");
  const sort = Number.isFinite(input.sort) ? Math.floor(Number(input.sort)) : 0;
  if (input.id) {
    /* CHUÔNG BÁO GIÁ (Tín lệnh 2026-12-03 18:08): chụp giá cũ
     *  trước khi ghi; giá gói đổi thật -> quạt thông báo + email
     *  cho khách đã bật chuông ở trang Boost (thực thể "boost"/
     *  "hub" — chuông theo dõi mọi gói). Fail-soft. */
    const before = await prisma.puniBoostPackage.findUnique({ where: { id: input.id }, select: { priceVnd: true } }).catch(() => null);
    const row = await prisma.puniBoostPackage.update({
      where: { id: input.id },
      data: { name, boosts, months, priceVnd, sort, ...(input.active !== undefined ? { active: !!input.active } : {}) },
    });
    if (before && before.priceVnd !== priceVnd) {
      void import("./price-alerts").then((m) => m.firePriceChanged({
        entityType: "boost",
        entityId: "hub",
        label: name,
        oldPrice: before.priceVnd,
        newPrice: priceVnd,
        productUrl: "/discord/boost",
        batchId: `boost-edit-${input.id}-${Date.now()}`,
      })).catch(() => {});
    }
    return { id: row.id };
  }
  const row = await prisma.puniBoostPackage.create({
    data: { name, boosts, months, priceVnd, sort, active: input.active !== false },
  });
  return { id: row.id };
}

export async function togglePuniBoostPackage(id: number, active: boolean): Promise<void> {
  await prisma.puniBoostPackage.update({ where: { id }, data: { active } });
}

/* ================= Đơn boost ================= */

export type PuniBoostPayInfo = {
  orderCode: string;
  status: string;
  payMethod: string | null;
  /** Cổng khách có thể chọn/đổi ở màn thanh toán; chỉ tính khi
   *  đơn còn AWAITING_PAYMENT (mirror đơn catalog). */
  methods: PuniPayMethods | null;
  totalVnd: string;
  discountVnd: string;
  payableVnd: string;
  expiresAt: string | null;
  sepay: { bankCode: string; bankAccount: string; bankHolder: string; content: string; qrUrl: string | null } | null;
  boltcoin: { checkoutUrl: string | null; paymentAddress: string | null; cryptoAmount: string | null; network: string | null; qrPayload: string | null } | null;
  paymegate: { checkoutUrl: string | null; currency: string; amount: string } | null;
  /** Tóm tắt gói của đơn — TRANG CHECKOUT hiện từ đây (trước
   *  đây chỉ response TẠO đơn mới có, pay-info không có nên
   *  trang thanh toán mở lại từ Đơn hàng không biết gói gì). */
  packageName: string;
  boosts: number;
  months: number;
};

export type PuniBoostOrderResult = PuniBoostPayInfo & {
  packageName: string; boosts: number; months: number;
  /** Số GÓI khách mua (boosts/priceVnd trong đơn là TỔNG đã nhân). */
  quantity: number;
};

const BST_CODE_RE = /^BST\d{6,}$/;

export function isPuniBoostCode(code: string): boolean {
  return BST_CODE_RE.test(String(code || "").trim().toUpperCase());
}

function monthsToProduct(months: number): VeyraProduct {
  return months === 3 ? "3month" : "1month";
}

/** Validate invite theo ĐÚNG luật của driver Veyra (dùng lại
 *  validateCreateBoostInput để không lệch chuẩn hai nơi). */
export function validateBoostInvite(invite: string, boosts: number, months: number): string | null {
  return validateCreateBoostInput({ invite, boosts, product: monthsToProduct(months) });
}

/** Số PHẢI TRẢ của 1 đơn boost = tổng giá gói − giảm giá (mã
 *  giảm chốt ở tầng tạo đơn). MỌI bề mặt tiền (QR SePay, artefacts
 *  Boltcoin/PayMeGate, webhook đối soát, màn thanh toán) đều phải
 *  dùng số này — priceVnd là tổng GỐC, không bao giờ thu theo nó
 *  khi đơn có mã. */
export function boostPayableOf(o: { priceVnd: number; discountVnd?: number | null }): number {
  return Math.max(0, o.priceVnd - (o.discountVnd || 0));
}

/** HOÀN lượt dùng mã giảm của 1 đơn boost khi đơn HUỶ/HẾT HẠN
 *  trước khi thanh toán (mirror luật RELEASED của coupon catalog):
 *  chốt bằng cờ promoReleased trên chính đơn (updateMany có điều
 *  kiện) nên chỉ hoàn ĐÚNG 1 lần dù nhiều đường cùng kích hoạt;
 *  lỗi hoàn lượt chỉ ghi log, không chặn việc huỷ đơn. */
export async function releaseBoostPromoUsage(order: { id: number; promoCode: string | null; promoReleased: boolean }): Promise<void> {
  if (!order.promoCode || order.promoReleased) return;
  try {
    const upd = await prisma.puniBoostOrder.updateMany({
      where: { id: order.id, promoCode: { not: null }, promoReleased: false },
      data: { promoReleased: true },
    });
    if (upd.count === 1) await releasePromoByCode(order.promoCode);
  } catch (e) {
    console.error("[boost] releasePromo", order.id, String((e as Error)?.message || e));
  }
}

/**
 * Tạo ĐƠN BOOST trên web cho chính khách mang phiên. Fail-closed
 * như createPuniWebOrder: cổng chưa sẵn sàng -> không tạo; tạo yêu
 * cầu Boltcoin lỗi -> HUỶ đơn vừa tạo (không treo đơn chờ một đường
 * tiền không tồn tại).
 */
export async function createPuniBoostOrder(input: {
  discordId: string;
  username: string;
  packageId: number;
  invite: string;
  /** Số GÓI mua một lần (Tín lệnh 2026-12-02: nút +/- số lượng
   *  áp cho mọi loại sản phẩm) — server TỰ nhân tổng boost + tổng
   *  tiền từ gói gốc, không tin số client gửi. Trần 10 gói/lượt;
   *  tổng boost vẫn qua validateBoostInvite (chẵn, 2..200). */
  quantity?: number;
  payMethod?: string | null;
  boltcoinNetwork?: string | null;
  /** Tiền tệ hiển thị khách đã chọn (cookie) — chỉ dùng khi trả
   *  qua PayMeGate: cổng tạo order bằng đúng tiền tệ này (như đơn
   *  catalog ở createPuniWebOrder). */
  displayCurrency?: string | null;
  /** Mã giảm giá khách nhập ở form mua (Tín lệnh 2026-12-04):
   *  kiểm bằng checkPromo scope BOOST/kênh WEB trên TỔNG GỐC,
   *  chốt discountVnd + ghi nhận lượt dùng trong CÙNG transaction
   *  tạo đơn; mã sai/hết lượt = ném lỗi, KHÔNG sinh đơn. */
  promoCode?: string | null;
}): Promise<PuniBoostOrderResult> {
  const pkg = await prisma.puniBoostPackage.findUnique({ where: { id: Math.floor(Number(input.packageId)) || 0 } });
  if (!pkg) throw boostError("PACKAGE_NOT_FOUND", "Gói boost không tồn tại.");
  if (!pkg.active) throw boostError("PACKAGE_INACTIVE", "Gói boost đang tạm ngừng bán.");
  const qty = Math.floor(Number(input.quantity ?? 1));
  if (!Number.isInteger(qty) || qty < 1 || qty > 10) {
    throw boostError("INVALID_INPUT", "Số lượng gói phải từ 1 đến 10.");
  }
  const totalBoosts = pkg.boosts * qty;
  const totalPriceVnd = pkg.priceVnd * qty;
  const invite = String(input.invite || "").trim();
  const invalid = validateBoostInvite(invite, totalBoosts, pkg.months);
  if (invalid) throw boostError("INVALID_INPUT", invalid);

  // TẠM HẾT HÀNG 2 NGUỒN API — CỔNG FAIL-CLOSED THEO BẰNG CHỨNG
  // (làm chặt 2026-12-04 21:35 sau khi Tín bắt lỗi "2 nguồn hết
  // tiền mà web vẫn cho đặt đơn"): trạng thái nguồn quá 60 giây
  // (hoặc chưa từng có) thì CHỜ refresh thật ngay tại đường tạo
  // đơn rồi mới quyết — quyết định tiền không dựa trên bằng
  // chứng cũ; refresh xong mà availability không xác định được
  // (null) cũng CHẶN, không mặc định cho qua như trước. Bề mặt
  // bán hiện nhãn hết hàng từ cùng hàm availability.
  const stockBefore = await readBoostStockState().catch(() => null);
  if (!stockBefore || Date.now() - stockBefore.refreshedAt > 60_000) {
    await refreshBoostStock().catch(() => {});
  }
  const avail = await getBoostAvailability(pkg.months, totalBoosts).catch(() => null);
  if (!avail || !avail.available) {
    throw boostError("OUT_OF_STOCK", `Gói boost ${pkg.months} tháng đang tạm hết hàng — quay lại sau ít phút nhé.`);
  }

  /* MÃ GIẢM GIÁ (Tín lệnh 2026-12-04): kiểm bằng ĐÚNG engine mã
   * của web (checkPromo scope BOOST — mã scope ALL áp được, mã
   * của họ khác/kênh khác bị từ chối như mã sai; điều kiện đơn
   * tối thiểu/lượt dùng/hạn dùng chốt ở đó). Mã sai -> ném lỗi
   * TRƯỚC khi sinh đơn (fail-closed, không trừ đồng nào). Số giảm
   * tính trên TỔNG GỐC của đơn; đơn boost không có tầng giảm nào
   * khác nên không có chuyện cộng dồn. */
  const promoCodeNorm = (input.promoCode || "").trim().toUpperCase();
  const promo = promoCodeNorm ? await checkPromo(promoCodeNorm, "BOOST", totalPriceVnd, "WEB") : null;
  const discountVnd = promo?.discount || 0;
  const payableVnd = totalPriceVnd - discountVnd;

  const cfg = await getPuniPayConfig();
  /* Luồng MỚI (2026-12-02): payMethod vắng = đơn CHƯA chọn cổng
   * (lưu sentinel NONE — cột VarChar NOT NULL), khách chọn ở màn
   * thanh toán qua selectPuniBoostPayMethod. Luồng cũ (giỏ/Mini
   * App truyền method) khởi tạo artefacts ngay như trước. */
  const method: "SEPAY" | "BOLTCOIN" | "PAYMEGATE" | null = input.payMethod === "BOLTCOIN"
    ? "BOLTCOIN"
    : input.payMethod === "PAYMEGATE" ? "PAYMEGATE"
    : input.payMethod === "SEPAY" ? "SEPAY" : null;
  // PayMeGate là cổng của WEB (Setting web) như đơn catalog: chưa
  // bật/chưa key -> đường thẻ/crypto coi như chưa mở; các đường
  // còn lại giữ luật cũ — shop chỉ "tạm đóng" khi MỌI cổng đều
  // chưa sẵn sàng, không vì một cổng thiếu mà đóng cả shop.
  const pmgCfg = await getPaymegateConfig();
  if (method === "PAYMEGATE" && !pmgCfg?.configured) {
    throw boostError("PAY_NOT_CONFIGURED", "Đường thanh toán thẻ/crypto đang tạm đóng — chọn chuyển khoản ngân hàng hoặc USDT nhé.");
  }
  if (method === null && !puniSepayReady(cfg) && !puniBoltcoinReady(cfg) && !pmgCfg?.configured) {
    throw boostError("PAY_NOT_CONFIGURED", "Cổng thanh toán đang tạm đóng — quay lại sau ít phút nhé.");
  }
  if (method !== null && method !== "PAYMEGATE" && !puniSepayReady(cfg) && !puniBoltcoinReady(cfg)) {
    throw boostError("PAY_NOT_CONFIGURED", "Cổng thanh toán đang tạm đóng — quay lại sau ít phút nhé.");
  }
  if (method === "SEPAY" && !puniSepayReady(cfg)) {
    throw boostError("PAY_NOT_CONFIGURED", "Đường chuyển khoản ngân hàng đang tạm đóng — chọn USDT hoặc quay lại sau ít phút nhé.");
  }
  if (method === "BOLTCOIN" && !puniBoltcoinReady(cfg)) {
    throw boostError("PAY_NOT_CONFIGURED", "Đường thanh toán USDT đang tạm đóng — chọn chuyển khoản ngân hàng hoặc quay lại sau ít phút nhé.");
  }
  const expiresAt = new Date(Date.now() + cfg.sessionMinutes * 60_000);

  /* Tạo đơn + GHI NHẬN lượt dùng mã trong CÙNG 1 transaction:
   * consumePromo tăng lượt có điều kiện (hai đơn tranh lượt cuối
   * thì một đơn bị từ chối tại đây và transaction lăn ngược —
   * không sinh đơn, không trừ tiền). */
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.puniBoostOrder.create({
      data: {
        // Mã tạm TRƯỚC khi có id — phải vừa cột code VarChar(24):
        // "TMP-" + 8 ký tự base36 (ms) + "-" + 8 hex = 21 ký tự.
        code: `TMP-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}`,
        discordId: input.discordId,
        username: (input.username || input.discordId).slice(0, 100),
        packageId: pkg.id,
        packageName: pkg.name,
        boosts: totalBoosts,
        months: pkg.months,
        priceVnd: totalPriceVnd,
        discountVnd,
        promoCode: promo ? promo.row.code : null,
        invite,
        payMethod: method ?? PUNI_PAY_METHOD_NONE,
        status: "AWAITING_PAYMENT",
        expiresAt,
      },
    });
    if (promo) await consumePromo(tx, promo.row.id);
    return created;
  });
  const orderCode = `BST${100000 + row.id}`;
  await prisma.puniBoostOrder.update({ where: { id: row.id }, data: { code: orderCode } });

  let boltcoin: PuniBoostPayInfo["boltcoin"] = null;
  if (method === "BOLTCOIN") {
    const network = input.boltcoinNetwork && cfg.boltcoin.networks.includes(input.boltcoinNetwork.toUpperCase())
      ? input.boltcoinNetwork.toUpperCase()
      : cfg.boltcoin.networks[0];
    try {
      const made = await createPuniBoltcoinOrder(cfg, {
        orderCode,
        payableVnd: BigInt(payableVnd),
        network,
        orderDesc: `${pkg.name} x${qty}`,
      });
      if (!made.checkoutUrl && !made.paymentAddress) {
        throw boostError("GATEWAY_ERROR", "Cổng USDT không trả về địa chỉ thanh toán — thử lại sau ít phút hoặc chọn chuyển khoản ngân hàng.");
      }
      const artifact = {
        orderToken: made.orderToken || null,
        cryptoAmount: made.cryptoAmount ?? null,
        paymentAddress: made.paymentAddress,
        network,
        checkoutUrl: made.checkoutUrl,
        externalOrderId: made.externalOrderId,
      };
      const meta = { ...artifact, gateways: { BOLTCOIN: artifact, BOLTCOIN_NETWORKS: { [network]: artifact } } };
      await prisma.puniBoostOrder.update({ where: { id: row.id }, data: { payMeta: JSON.stringify(meta) } });
      boltcoin = {
        checkoutUrl: made.checkoutUrl,
        paymentAddress: made.paymentAddress,
        cryptoAmount: made.cryptoAmount,
        network,
        qrPayload: made.checkoutUrl || made.paymentAddress,
      };
    } catch (e) {
      await prisma.puniBoostOrder.update({ where: { id: row.id }, data: { status: "CANCELED", error: `Tạo yêu cầu USDT lỗi: ${String((e as Error)?.message || e).slice(0, 200)}` } }).catch(() => {});
      await releaseBoostPromoUsage(row);
      throw e;
    }
  }

  /* PayMeGate: tạo order ở cổng bằng ĐÚNG tiền tệ khách đã chọn
   * (hoặc VNĐ) như đơn catalog + gắn payMeta (orderUUID + snapshot
   * tiền để webhook đối soát). Cổng lỗi -> HUỶ đơn như đường USDT.
   * API tạo order của cổng KHÔNG có idempotency: chỉ gọi đúng 1
   * lần ở đây. */
  let paymegate: PuniBoostPayInfo["paymegate"] = null;
  if (method === "PAYMEGATE" && pmgCfg) {
    try {
      const { isCurrencyCode, vndPerUnit, amountString } = await import("./money");
      const { getFxSnapshot } = await import("./fx");
      const want = (input.displayCurrency || "VND").toUpperCase();
      let chargeCurrency = "VND";
      let chargeAmount = String(payableVnd);
      if (isCurrencyCode(want) && want !== "VND") {
        const fx = await getFxSnapshot().catch(() => null);
        const per = fx ? vndPerUnit(want, fx.rates) : null;
        if (!per) {
          throw boostError("GATEWAY_ERROR", "Chưa lấy được tỉ giá để tạo đơn ngoại tệ — thử lại sau ít phút hoặc thanh toán bằng VNĐ nhé.");
        }
        chargeCurrency = want;
        chargeAmount = amountString(payableVnd / per, want);
      }
      const made = await pmgCreateOrder(pmgCfg, {
        amount: chargeAmount,
        currency: chargeCurrency,
        externalId: orderCode,
        customerEmail: `order.${orderCode.toLowerCase()}@punistore.com`,
        customerName: input.username || undefined,
        description: `${pkg.name} x${qty}`,
        backUrl: "https://punistore.com/orders",
        expiresAt: expiresAt.toISOString(),
        metadata: { orderCode },
      });
      if (!made.checkoutUrl) {
        throw boostError("GATEWAY_ERROR", "Cổng thẻ/crypto không trả về trang thanh toán — thử lại sau ít phút hoặc chọn đường khác nhé.");
      }
      const artifact = {
        provider: "paymegate",
        orderUUID: made.orderUUID,
        checkoutUrl: made.checkoutUrl,
        currency: chargeCurrency,
        amount: chargeAmount,
      };
      const meta = { ...artifact, gateways: { PAYMEGATE: artifact } };
      await prisma.puniBoostOrder.update({ where: { id: row.id }, data: { payMeta: JSON.stringify(meta) } });
      paymegate = { checkoutUrl: made.checkoutUrl, currency: chargeCurrency, amount: chargeAmount };
    } catch (e) {
      await prisma.puniBoostOrder.update({ where: { id: row.id }, data: { status: "CANCELED", error: `Tạo yêu cầu thẻ/crypto lỗi: ${String((e as Error)?.message || e).slice(0, 200)}` } }).catch(() => {});
      await releaseBoostPromoUsage(row);
      throw e;
    }
  }

  return {
    orderCode,
    packageName: pkg.name,
    boosts: totalBoosts,
    months: pkg.months,
    quantity: qty,
    status: "AWAITING_PAYMENT",
    payMethod: method,
    methods: {
      sepay: puniSepayReady(cfg),
      boltcoin: puniBoltcoinReady(cfg),
      paymegate: !!pmgCfg?.configured,
      networks: [...cfg.boltcoin.networks],
    },
    totalVnd: String(totalPriceVnd),
    discountVnd: String(discountVnd),
    payableVnd: String(payableVnd),
    expiresAt: expiresAt.toISOString(),
    paymegate,
    sepay: method === "SEPAY"
      ? {
          bankCode: cfg.bankCode,
          bankAccount: cfg.bankAccount,
          bankHolder: cfg.bankHolder,
          content: orderCode,
          qrUrl: puniVietqrUrl(cfg, BigInt(payableVnd), orderCode),
        }
      : null,
    boltcoin,
  };
}

/** Thông tin thanh toán + trạng thái của 1 đơn boost CỦA CHÍNH
 *  KHÁCH. Đơn AWAITING_PAYMENT quá hạn phiên -> tự EXPIRED khi đọc.
 *  Đơn đã PAID mà chưa fulfil xong -> khẽ kích hoạt fulfil (khách
 *  đang chờ ở trang thanh toán chính là nhịp gọi tự nhiên nhất;
 *  fulfil tự khoá chống chạy trùng). */
export async function getPuniBoostPayInfo(discordId: string, code: string): Promise<PuniBoostPayInfo | null> {
  const clean = (code || "").trim().toUpperCase();
  if (!isPuniBoostCode(clean)) return null;
  const o = await prisma.puniBoostOrder.findFirst({ where: { code: clean, discordId } });
  if (!o) return null;
  let status = o.status;
  if (status === "AWAITING_PAYMENT" && o.expiresAt && o.expiresAt.getTime() < Date.now()) {
    await prisma.puniBoostOrder.update({ where: { id: o.id }, data: { status: "EXPIRED" } }).catch(() => {});
    await releaseBoostPromoUsage(o);
    status = "EXPIRED";
  }
  if (status === "PAID") {
    void fulfilPuniBoostOrder(clean).catch(() => {});
  }
  const method = normPuniPayMethod(o.payMethod);
  const base: PuniBoostPayInfo = {
    orderCode: clean,
    status,
    payMethod: method,
    methods: null,
    totalVnd: String(o.priceVnd),
    discountVnd: String(o.discountVnd || 0),
    payableVnd: String(boostPayableOf(o)),
    expiresAt: o.expiresAt ? o.expiresAt.toISOString() : null,
    sepay: null,
    boltcoin: null,
    paymegate: null,
    packageName: o.packageName,
    boosts: o.boosts,
    months: o.months,
  };
  if (status !== "AWAITING_PAYMENT") return base;
  const cfg = await getPuniPayConfig();
  base.methods = await puniMethodsSnapshot(cfg);
  if (method === "PAYMEGATE") {
    const meta = puniGatewayArtifact(o.payMeta, "PAYMEGATE") ?? {};
    base.paymegate = {
      checkoutUrl: typeof meta.checkoutUrl === "string" ? meta.checkoutUrl : null,
      currency: typeof meta.currency === "string" ? meta.currency : "VND",
      amount: typeof meta.amount === "string" ? meta.amount : String(boostPayableOf(o)),
    };
    return base;
  }
  if (method === "BOLTCOIN") {
    const meta = puniGatewayArtifact(o.payMeta, "BOLTCOIN") ?? {};
    base.boltcoin = {
      checkoutUrl: typeof meta.checkoutUrl === "string" ? meta.checkoutUrl : null,
      paymentAddress: typeof meta.paymentAddress === "string" ? meta.paymentAddress : null,
      cryptoAmount: meta.cryptoAmount != null ? String(meta.cryptoAmount) : null,
      network: typeof meta.network === "string" ? meta.network : null,
      qrPayload: (typeof meta.checkoutUrl === "string" ? meta.checkoutUrl : null) || (typeof meta.paymentAddress === "string" ? meta.paymentAddress : null),
    };
    return base;
  }
  if (method === "SEPAY") {
    base.sepay = {
      bankCode: cfg.bankCode,
      bankAccount: cfg.bankAccount,
      bankHolder: cfg.bankHolder,
      content: clean,
      qrUrl: puniVietqrUrl(cfg, BigInt(boostPayableOf(o)), clean),
    };
  }
  return base;
}

/** CHỌN CỔNG Ở MÀN THANH TOÁN cho đơn BOOST (mirror
 *  selectPuniWebPayMethod phía catalog): đơn của chính khách,
 *  còn AWAITING_PAYMENT + chưa hết hạn; khởi tạo artefacts của
 *  cổng được chọn NGAY, đã có trong kho `gateways` thì dùng lại
 *  (không tạo trùng ở cổng ngoài); cổng lỗi -> payMethod giữ
 *  nguyên. displayCurrency = tiền tệ khách đang xem (route lấy
 *  từ locale) — chỉ dùng khi tạo order PayMeGate ngoại tệ. */
export async function selectPuniBoostPayMethod(input: {
  discordId: string;
  code: string;
  method: string;
  network?: string | null;
  displayCurrency?: string | null;
}): Promise<PuniBoostPayInfo | null> {
  const clean = (input.code || "").trim().toUpperCase();
  if (!isPuniBoostCode(clean)) return null;
  const method = normPuniPayMethod(input.method);
  if (!method) throw boostError("INVALID_INPUT", "Cổng thanh toán không hợp lệ.");
  const o = await prisma.puniBoostOrder.findFirst({ where: { code: clean, discordId: input.discordId } });
  if (!o) return null;
  if (o.status !== "AWAITING_PAYMENT") {
    throw boostError("ORDER_NOT_PAYABLE", "Đơn không còn chờ thanh toán — không chọn cổng được nữa.");
  }
  if (o.expiresAt && o.expiresAt.getTime() <= Date.now()) {
    await prisma.puniBoostOrder.update({ where: { id: o.id }, data: { status: "EXPIRED" } }).catch(() => {});
    await releaseBoostPromoUsage(o);
    throw boostError("ORDER_EXPIRED", "Đơn đã hết hạn thanh toán — tạo đơn mới giúp mình nhé.");
  }
  const cfg = await getPuniPayConfig();
  const { gateways } = parsePuniGateways(o.payMeta);
  let newFlat: Record<string, unknown> = {};

  if (method === "SEPAY") {
    if (!puniSepayReady(cfg)) {
      throw boostError("PAY_NOT_CONFIGURED", "Đường chuyển khoản ngân hàng đang tạm đóng — chọn cổng khác nhé.");
    }
  } else if (method === "BOLTCOIN") {
    if (!puniBoltcoinReady(cfg)) {
      throw boostError("PAY_NOT_CONFIGURED", "Đường thanh toán USDT đang tạm đóng — chọn cổng khác nhé.");
    }
    const wantNet = input.network && cfg.boltcoin.networks.includes(input.network.toUpperCase())
      ? input.network.toUpperCase()
      : null;
    const current = puniGatewayArtifact(o.payMeta, "BOLTCOIN");
    // Mạng đích + artefacts THEO MẠNG — mirror selectPuniWeb
    // PayMethod phía catalog (mỗi mạng một order riêng ở cổng
    // nhờ externalOrderId mang hậu tố mạng; mạng đã có order
    // thì dùng lại đúng order của mạng đó, không tạo trùng).
    const network = wantNet
      || (typeof current?.network === "string" && cfg.boltcoin.networks.includes(current.network) ? current.network : cfg.boltcoin.networks[0]);
    const byNet: Record<string, Record<string, unknown>> = { ...(gateways.BOLTCOIN_NETWORKS ?? {}) };
    if (!Object.keys(byNet).length && current && typeof current.network === "string" && current.network) {
      byNet[current.network.toUpperCase()] = current;
    }
    const forNet = byNet[network];
    if (forNet && (forNet.paymentAddress || forNet.checkoutUrl)) {
      newFlat = forNet;
    } else {
      const made = await createPuniBoltcoinOrder(cfg, {
        orderCode: clean,
        payableVnd: BigInt(boostPayableOf(o)),
        network,
        orderDesc: o.packageName,
      });
      if (!made.checkoutUrl && !made.paymentAddress) {
        throw boostError("GATEWAY_ERROR", "Cổng USDT không trả về địa chỉ thanh toán — thử lại sau ít phút hoặc chọn cổng khác nhé.");
      }
      newFlat = {
        orderToken: made.orderToken || null,
        cryptoAmount: made.cryptoAmount ?? null,
        paymentAddress: made.paymentAddress,
        network,
        checkoutUrl: made.checkoutUrl,
        externalOrderId: made.externalOrderId,
      };
      byNet[network] = newFlat;
    }
    gateways.BOLTCOIN = newFlat;
    gateways.BOLTCOIN_NETWORKS = byNet;
  } else {
    const pmgCfg = await getPaymegateConfig();
    if (!pmgCfg.configured) {
      throw boostError("PAY_NOT_CONFIGURED", "Đường thanh toán thẻ/crypto đang tạm đóng — chọn cổng khác nhé.");
    }
    const existing = puniGatewayArtifact(o.payMeta, "PAYMEGATE");
    if (existing && typeof existing.checkoutUrl === "string" && existing.checkoutUrl) {
      newFlat = existing;
      gateways.PAYMEGATE = existing;
    } else {
      const { isCurrencyCode, vndPerUnit, amountString } = await import("./money");
      const { getFxSnapshot } = await import("./fx");
      const want = (input.displayCurrency || "VND").toUpperCase();
      let chargeCurrency = "VND";
      let chargeAmount = String(boostPayableOf(o));
      if (isCurrencyCode(want) && want !== "VND") {
        const fx = await getFxSnapshot().catch(() => null);
        const per = fx ? vndPerUnit(want, fx.rates) : null;
        if (!per) {
          throw boostError("GATEWAY_ERROR", "Chưa lấy được tỉ giá để tạo đơn ngoại tệ — thử lại sau ít phút hoặc thanh toán bằng VNĐ nhé.");
        }
        chargeCurrency = want;
        chargeAmount = amountString(boostPayableOf(o) / per, want);
      }
      const made = await pmgCreateOrder(pmgCfg, {
        amount: chargeAmount,
        currency: chargeCurrency,
        externalId: clean,
        customerEmail: `order.${clean.toLowerCase()}@punistore.com`,
        customerName: o.username || undefined,
        description: o.packageName,
        backUrl: "https://punistore.com/orders",
        expiresAt: o.expiresAt ? o.expiresAt.toISOString() : undefined,
        metadata: { orderCode: clean },
      });
      if (!made.checkoutUrl) {
        throw boostError("GATEWAY_ERROR", "Cổng thẻ/crypto không trả về trang thanh toán — thử lại sau ít phút hoặc chọn cổng khác nhé.");
      }
      newFlat = {
        provider: "paymegate",
        orderUUID: made.orderUUID,
        checkoutUrl: made.checkoutUrl,
        currency: chargeCurrency,
        amount: chargeAmount,
      };
      gateways.PAYMEGATE = newFlat;
    }
  }

  const meta = { ...newFlat, gateways };
  await prisma.puniBoostOrder.update({
    where: { id: o.id },
    data: { payMethod: method, payMeta: JSON.stringify(meta) },
  });
  return getPuniBoostPayInfo(input.discordId, clean);
}

/** Danh sách đơn boost của 1 khách (cho mục Đơn hàng ở /user). */
export async function listPuniBoostOrders(discordId: string, take = 50): Promise<{
  code: string; packageName: string; boosts: number; months: number;
  priceVnd: string; status: string; payMethod: string | null; createdAt: string;
  expiresAt: string | null;
}[]> {
  const rows = await prisma.puniBoostOrder.findMany({
    where: { discordId },
    orderBy: { createdAt: "desc" },
    take: Math.min(100, Math.max(1, take)),
  });
  return rows.map((o) => ({
    code: o.code, packageName: o.packageName, boosts: o.boosts, months: o.months,
    priceVnd: String(o.priceVnd), status: o.status, payMethod: normPuniPayMethod(o.payMethod),
    createdAt: o.createdAt.toISOString(),
    expiresAt: o.expiresAt ? o.expiresAt.toISOString() : null,
  }));
}

/* ================= Webhook cổng (rẽ nhánh mã BST) ================= */

export type BoostWebhookResult = { httpStatus: number; payload: Record<string, unknown> };

/**
 * Webhook SePay cho ĐƠN BOOST — route webhook của bot gọi hàm này
 * KHI nội dung chuyển khoản chứa mã BST (namespace riêng, không thể
 * là đơn PUNI). Luật khớp Y HỆT webhook đơn bot: secret sai = 401;
 * không thấy đơn = ignored; đã PAID trở đi = alreadyPaid (idempotent);
 * số tiền phải khớp ĐÚNG giá gói (boost không có mã giảm) mới chốt
 * PAID. Chốt xong khẽ kích hoạt fulfil (không chặn response cổng).
 */
export async function handleBoostSepayWebhook(authHeader: string | null, body: Record<string, unknown>): Promise<BoostWebhookResult> {
  const secret = await getStoredWebhookSecret();
  if (!secret) return { httpStatus: 503, payload: { ok: false, error: "webhook_secret_not_configured" } };
  const token = (authHeader || "").replace(/^(Apikey|Bearer)\s+/i, "").trim();
  if (!token || !timingSafeEq(token, secret)) return { httpStatus: 401, payload: { ok: false, error: "invalid_secret" } };

  const content = typeof body.content === "string" ? body.content : "";
  const codeField = typeof body.code === "string" ? body.code : "";
  const hay = `${content} ${codeField}`.toUpperCase();
  const match = hay.match(/BST\d{6,}/);
  if (!match) return { httpStatus: 200, payload: { ok: true, ignored: true, reason: "no_boost_code" } };
  const orderCode = match[0];

  const amountRaw = body.transferAmount;
  const amount = typeof amountRaw === "number" ? Math.trunc(amountRaw) : (/^\d+$/.test(String(amountRaw ?? "")) ? Number(String(amountRaw)) : null);
  if (amount === null) return { httpStatus: 200, payload: { ok: false, error: "invalid_amount" } };
  const ref = typeof body.referenceCode === "string" && body.referenceCode ? body.referenceCode : (typeof body.id === "number" || typeof body.id === "string" ? String(body.id) : "sepay");

  const o = await prisma.puniBoostOrder.findUnique({ where: { code: orderCode } });
  if (!o) return { httpStatus: 200, payload: { ok: true, ignored: true, reason: "order_not_found" } };
  if (o.status === "PAID" || o.status === "FULFILLING" || o.status === "FULFILLED" || o.status === "FAILED_PENDING") {
    return { httpStatus: 200, payload: { ok: true, alreadyPaid: true } };
  }
  if (o.status !== "AWAITING_PAYMENT") {
    return { httpStatus: 200, payload: { ok: false, error: "order_not_payable", status: o.status } };
  }
  // KHÔNG còn check payMethod: luồng chọn cổng ở màn thanh toán
  // cho phép khách đổi cổng sau khi tạo đơn — chuyển khoản mang
  // nội dung = mã đơn BST thì tiền thuộc về đơn này bất kể cổng
  // đang chọn là gì (khớp đúng số tiền + secret vẫn là 2 lớp chốt
  // như webhook đơn catalog, vốn cũng không check method).
  // Số khớp = số PHẢI TRẢ (đã trừ mã giảm giá nếu có).
  if (amount !== boostPayableOf(o)) return { httpStatus: 200, payload: { ok: false, error: "amount_mismatch" } };

  const upd = await prisma.puniBoostOrder.updateMany({
    where: { id: o.id, status: "AWAITING_PAYMENT" },
    data: { status: "PAID", paidAt: new Date(), paymentRef: `SEPAY:${ref}` },
  });
  if (upd.count !== 1) return { httpStatus: 200, payload: { ok: true, alreadyPaid: true } };
  void fulfilPuniBoostOrder(orderCode).catch(() => {});
  return { httpStatus: 200, payload: { ok: true, paid: true, orderCode } };
}

/**
 * Webhook Boltcoin cho ĐƠN BOOST — route gọi khi externalOrderId là
 * mã BST. Xác thực chữ ký HMAC bằng ĐÚNG secret + thuật toán của
 * webhook bot (hàm dùng chung từ puni-store-db); chỉ trạng thái
 * cuối CONFIRMED/COMPLETED + khớp số USDT đã chốt trong payMeta
 * (dung sai 1e-6 như webhook bot) mới chốt PAID. Idempotent.
 */
export async function handleBoostBoltcoinWebhook(input: {
  timestamp: string | null; signature: string | null; rawBody: string; body: Record<string, unknown> | null;
}): Promise<BoostWebhookResult> {
  const secret = await getStoredBoltcoinWebhookSecret();
  if (!secret) return { httpStatus: 503, payload: { ok: false, error: "webhook_secret_not_configured" } };
  if (!verifyBoltcoinWebhookSignature(secret, input.timestamp ?? "", input.rawBody, input.signature ?? "")) {
    return { httpStatus: 401, payload: { ok: false, error: "invalid_signature" } };
  }
  const body = input.body;
  if (!body) return { httpStatus: 400, payload: { ok: false, error: "invalid_json" } };

  const status = String(body.status ?? "").toUpperCase();
  if (status === "EXPIRED" || status === "FAILED") {
    return { httpStatus: 200, payload: { ok: true, ignored: true, reason: `status_${status.toLowerCase()}` } };
  }
  if (status !== "CONFIRMED" && status !== "COMPLETED") {
    return { httpStatus: 200, payload: { ok: true, ignored: true, reason: "not_final", status: status || null } };
  }
  // externalOrderId: dạng MỚI "<mã BST>-<MẠNG>" (mỗi mạng một
  // order riêng ở cổng); dạng CŨ trần vẫn nhận (network = null).
  const parsedExt = parsePuniBoltcoinExternalId(String(body.externalOrderId ?? ""));
  const orderCode = parsedExt.code;
  const extNetwork = parsedExt.network;
  if (!isPuniBoostCode(orderCode)) {
    return { httpStatus: 200, payload: { ok: true, ignored: true, reason: "no_boost_code" } };
  }
  const eventId = String(body.eventId ?? "").trim();
  const txHash = String(body.txHash ?? "").trim();
  const ref = eventId || txHash || "boltcoin";
  const paidRaw = body.paidAmount ?? body.merchantNetAmount;
  const paidAmount = paidRaw === undefined || paidRaw === null || paidRaw === "" ? NaN : Number(paidRaw);

  const o = await prisma.puniBoostOrder.findUnique({ where: { code: orderCode } });
  if (!o) return { httpStatus: 200, payload: { ok: true, ignored: true, reason: "order_not_found" } };
  if (o.status === "PAID" || o.status === "FULFILLING" || o.status === "FULFILLED" || o.status === "FAILED_PENDING") {
    return { httpStatus: 200, payload: { ok: true, alreadyPaid: true } };
  }
  if (o.status !== "AWAITING_PAYMENT") {
    return { httpStatus: 200, payload: { ok: false, error: "order_not_payable", status: o.status } };
  }
  // Tiền về cổng nào khớp thì chốt cổng đó: đơn phải CÓ artefacts
  // Boltcoin thật (đã từng khởi tạo yêu cầu USDT) — chưa từng khởi
  // tạo mà đang khoá ở cổng khác thì vẫn mismatch như cũ. Có hậu
  // tố mạng thì đối chiếu artefacts CỦA MẠNG ĐÓ; đơn chưa từng
  // khởi tạo order cho mạng đó -> network_mismatch, không chốt.
  let bntArtifact = puniGatewayArtifact(o.payMeta, "BOLTCOIN");
  if (extNetwork) {
    const netArtifact = puniBoltcoinNetworkArtifact(o.payMeta, extNetwork);
    if (!netArtifact) return { httpStatus: 200, payload: { ok: false, error: "network_mismatch" } };
    bntArtifact = netArtifact;
  }
  if (!bntArtifact && o.payMethod !== "BOLTCOIN") return { httpStatus: 200, payload: { ok: false, error: "method_mismatch" } };
  let expected = NaN;
  if (bntArtifact) expected = Number(bntArtifact.cryptoAmount);
  else {
    try {
      const meta = JSON.parse(o.payMeta ?? "{}") as Record<string, unknown>;
      expected = Number(meta.cryptoAmount);
    } catch { /* payMeta hỏng -> dựa vào chữ ký + trạng thái cuối của cổng như webhook bot */ }
  }
  if (Number.isFinite(expected) && expected > 0 && Number.isFinite(paidAmount) && Math.abs(paidAmount - expected) > 0.000001) {
    return { httpStatus: 200, payload: { ok: false, error: "amount_mismatch" } };
  }
  const upd = await prisma.puniBoostOrder.updateMany({
    where: { id: o.id, status: "AWAITING_PAYMENT" },
    data: { status: "PAID", paidAt: new Date(), paymentRef: `BOLTCOIN:${ref}` },
  });
  if (upd.count !== 1) return { httpStatus: 200, payload: { ok: true, alreadyPaid: true } };
  void fulfilPuniBoostOrder(orderCode).catch(() => {});
  return { httpStatus: 200, payload: { ok: true, paid: true, orderCode } };
}

export type BoostPmgSettleResult =
  | { kind: "paid"; orderCode: string }
  | { kind: "alreadyPaid"; orderCode: string }
  | { kind: "not_found" }
  | { kind: "mismatch"; detail: string }
  | { kind: "not_payable"; status: string };

/**
 * Chốt PAID cho ĐƠN BOOST trả qua PayMeGate — route webhook
 * PayMeGate gọi hàm này SAU khi đã verify chữ ký + đọc lại order
 * từ API của cổng thấy status = PAID. Luật như 2 handler webhook
 * boost còn lại: idempotent (đã PAID trở đi = alreadyPaid), đơn
 * phải CÓ artefacts PayMeGate (đã từng tạo order ở cổng — kể cả
 * khi khách đã đổi sang cổng khác ở màn thanh toán) và số
 * tiền/tiền tệ cổng báo phải KHỚP snapshot đã lưu trong payMeta
 * lúc tạo order ở cổng (lệch = mismatch, KHÔNG chốt — route ghi
 * log chờ người kiểm tra).
 * Chốt xong khẽ kích hoạt fulfil như các đường tiền khác.
 */
export async function settlePuniBoostOrderPaidByPaymegate(input: {
  code: string; currency: string; amount: string; ref: string;
}): Promise<BoostPmgSettleResult> {
  const orderCode = String(input.code || "").trim().toUpperCase();
  if (!isPuniBoostCode(orderCode)) return { kind: "not_found" };
  const o = await prisma.puniBoostOrder.findUnique({ where: { code: orderCode } });
  if (!o) return { kind: "not_found" };
  if (o.status === "PAID" || o.status === "FULFILLING" || o.status === "FULFILLED" || o.status === "FAILED_PENDING") {
    return { kind: "alreadyPaid", orderCode };
  }
  if (o.status !== "AWAITING_PAYMENT") return { kind: "not_payable", status: o.status };
  // Đối soát theo ARTEFACTS PayMeGate của đơn (kho gateways trước,
  // phẳng sau): khách đổi cổng sau khi order ở cổng đã tạo thì
  // tiền về vẫn khớp đúng snapshot của order đó. Đơn chưa từng
  // khởi tạo PayMeGate -> không có snapshot -> mismatch.
  const meta = puniGatewayArtifact(o.payMeta, "PAYMEGATE");
  if (!meta) return { kind: "mismatch", detail: "method_mismatch" };
  const expCurrency = typeof meta.currency === "string" ? meta.currency : "";
  const expAmount = typeof meta.amount === "string" ? meta.amount : "";
  if (!expCurrency || !expAmount || input.currency !== expCurrency || !pmgAmountMatches(input.amount, expAmount, expCurrency)) {
    return { kind: "mismatch", detail: `expected ${expAmount} ${expCurrency}, got ${input.amount} ${input.currency}` };
  }
  const upd = await prisma.puniBoostOrder.updateMany({
    where: { id: o.id, status: "AWAITING_PAYMENT" },
    data: { status: "PAID", paidAt: new Date(), paymentRef: `PAYMEGATE:${input.ref}`.slice(0, 120) },
  });
  if (upd.count !== 1) return { kind: "alreadyPaid", orderCode };
  void fulfilPuniBoostOrder(orderCode).catch(() => {});
  return { kind: "paid", orderCode };
}

/* ================= Fulfil 2 nguồn API: Veyra + SubSavr =================
 * Thứ tự nguồn (Tín lệnh 2026-12-02 20:56 + 21:31): mua token
 * Veyra -> đơn boost SubSavr (KHO TOKEN ĐÃ BỎ — shop chỉ còn
 * nguồn qua API). Nguồn báo hết stock thì phần còn thiếu tự
 * chuyển qua nguồn còn lại trong cùng lượt chạy; trạng thái
 * hết/còn của từng nguồn được ghi vào tầng boost-stock để các
 * bề mặt bán hiện "Tạm hết hàng" theo duration. Giá bán KHÔNG
 * đổi theo nguồn (giá gói đã chốt ở /tinklh). */

type BoostChunk = {
  key: string;
  /** buy = token mua mới ở Veyra cho chính đơn này; order = chunk
   *  kho CŨ (chỉ còn trong chunksJson của đơn dở dang trước lệnh
   *  bỏ kho — đường thực thi giữ nguyên để đơn cũ chạy nốt, không
   *  lập kế hoạch mới); subsavr = đơn boost SubSavr (request_id
   *  xác định trong ssRequestId — giao thẳng bằng tài khoản của họ). */
  source: "order" | "buy" | "subsavr";
  orderRef: string;
  boosts: number;
  state: "intent" | "created" | "completed" | "failed" | "unknown";
  veyraId?: string;
  ssRequestId?: string;
  error?: string;
};

function parseChunks(raw: string | null): BoostChunk[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw) as BoostChunk[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

async function saveChunks(orderId: number, chunks: BoostChunk[]): Promise<void> {
  await prisma.puniBoostOrder.update({ where: { id: orderId }, data: { chunksJson: JSON.stringify(chunks) } });
}

async function markFailedPending(orderId: number, error: string): Promise<void> {
  await prisma.puniBoostOrder.update({
    where: { id: orderId },
    data: { status: "FAILED_PENDING", error: error.slice(0, 500) },
  }).catch(() => {});
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type FulfilResult = { done: boolean; reason: string };

/**
 * Chạy/tiếp nối fulfil cho 1 đơn boost ĐÃ PAID. An toàn khi gọi
 * nhiều lần: khoá bằng chuyển trạng thái nguyên tử (PAID ->
 * FULFILLING; FULFILLING chỉ được tiếp nối khi bản ghi đã "nguội"
 * > 10 phút — chống 2 tiến trình cùng tạo chunk). Chunk đã
 * completed không bao giờ chạy lại; chunk "unknown" chặn mọi lần
 * chạy sau (chờ đối chiếu tay). cfg chỉ dùng cho test (mock Veyra).
 */
export async function fulfilPuniBoostOrder(code: string, cfg?: Partial<VeyraConfig>): Promise<FulfilResult> {
  const clean = (code || "").trim().toUpperCase();
  const order = await prisma.puniBoostOrder.findUnique({ where: { code: clean } });
  if (!order) return { done: false, reason: "not_found" };
  if (order.status === "FULFILLED") return { done: true, reason: "already_fulfilled" };
  if (order.status === "FAILED_PENDING") return { done: false, reason: "failed_pending" };
  if (order.status !== "PAID" && order.status !== "FULFILLING") return { done: false, reason: `status_${order.status.toLowerCase()}` };

  if (order.status === "PAID") {
    const claim = await prisma.puniBoostOrder.updateMany({
      where: { id: order.id, status: "PAID" },
      data: { status: "FULFILLING" },
    });
    if (claim.count !== 1) return { done: false, reason: "busy" };
  } else {
    const stale = new Date(Date.now() - 10 * 60_000);
    const claim = await prisma.puniBoostOrder.updateMany({
      where: { id: order.id, status: "FULFILLING", updatedAt: { lt: stale } },
      data: { updatedAt: new Date() },
    });
    if (claim.count !== 1) return { done: false, reason: "busy" };
  }

  const chunks = parseChunks(order.chunksJson);
  const product = monthsToProduct(order.months);
  const ssDuration = monthsToSsDuration(order.months);
  // Nguồn THỨ HAI (SubSavr): resolve 1 lần cho cả lượt chạy; chưa
  // cấu hình -> null, toàn bộ đường SubSavr tự bỏ qua (hành vi cũ
  // nguyên vẹn).
  const ssProviderRaw = await getSubsavrProvider().catch(() => null);
  const ssReady: Provider | null = subsavrConfigured(ssProviderRaw) ? ssProviderRaw : null;
  const stockState = await readBoostStockState().catch(() => null);
  let veyraKnownOut = stockState?.veyra[product]?.state === "out";
  let ssKnownOut = stockState?.subsavr[ssDuration]?.state === "out";
  /** Nguồn đã hỏng KHÔNG-phải-stock trong lượt chạy này (không thử lại cùng nguồn). */
  const failedSources = new Set<"veyra" | "subsavr">();
  let lastError = "";

  const failWith = async (msg: string): Promise<FulfilResult> => {
    await saveChunks(order.id, chunks).catch(() => {});
    await markFailedPending(order.id, msg);
    return { done: false, reason: "failed_pending" };
  };

  const sumCompleted = () => chunks.filter((c) => c.state === "completed").reduce((s, c) => s + c.boosts, 0);
  const sumIntent = () => chunks.filter((c) => c.state === "intent").reduce((s, c) => s + c.boosts, 0);
  const finalizeIfDone = async (): Promise<FulfilResult | null> => {
    if (sumCompleted() < order.boosts) return null;
    await saveChunks(order.id, chunks);
    await prisma.puniBoostOrder.update({
      where: { id: order.id },
      data: { status: "FULFILLED", fulfilledAt: new Date(), error: null },
    });
    return { done: true, reason: "fulfilled" };
  };
  const dropChunk = (ch: BoostChunk) => {
    const ix = chunks.indexOf(ch);
    if (ix >= 0) chunks.splice(ix, 1);
  };

  /** Poll 1 chunk Veyra đã tạo tới khi xong hoặc hết lượt chờ của
   *  lần chạy này (~90s). Boost "failed" nhưng đã áp được một phần
   *  (boostsApplied > 0) -> tính đúng phần đã vào (chunk thu nhỏ
   *  thành completed), phần thiếu lập kế hoạch lại — không bao giờ
   *  boost trùng phần đã vào. */
  const pollVeyraChunk = async (ch: BoostChunk): Promise<"completed" | "failed" | "pending"> => {
    if (!ch.veyraId) return "pending";
    for (let i = 0; i < 18; i++) {
      let b;
      try {
        b = await getVeyraBoost(ch.veyraId, cfg);
      } catch {
        break; // mạng chập chờn khi poll — giữ nguyên trạng thái, lần sau hỏi tiếp
      }
      if (b.status === "completed") {
        ch.state = "completed";
        return "completed";
      }
      if (b.status === "failed") {
        if (b.boostsApplied > 0) {
          ch.boosts = b.boostsApplied;
          ch.state = "completed";
          ch.error = undefined;
          return "completed";
        }
        ch.state = "failed";
        ch.error = b.error || "Boost thất bại phía Veyra.";
        return "failed";
      }
      if (i < 17) await sleep(5_000);
    }
    return "pending";
  };

  /** Poll 1 chunk SubSavr đã tạo. "blocked" = đơn trả về không
   *  phải đơn live thật (dấu sandbox) — dừng đối soát tay, tuyệt
   *  đối không tính là đã giao. partial CHỈ chốt khi
   *  applied + failed >= số yêu cầu (đã ngã ngũ phía họ). */
  const pollSubsavrChunk = async (ch: BoostChunk): Promise<"completed" | "failed" | "pending" | "blocked"> => {
    if (!ssReady || !ch.ssRequestId) return "pending";
    for (let i = 0; i < 18; i++) {
      let o;
      try {
        o = await ssBoostGetOrder(ssReady, ch.ssRequestId);
      } catch {
        break; // mạng chập chờn — giữ trạng thái, lần sau hỏi tiếp
      }
      if (!isLiveSsBoostOrder(o)) {
        ch.state = "failed";
        ch.error = "SubSavr trả trạng thái đơn không phải đơn live (mode/test_mode lạ) — cần đối chiếu tay.";
        return "blocked";
      }
      const c = classifySsBoostOrder(o);
      if (c.kind === "delivered") {
        ch.boosts = Math.max(0, c.applied);
        ch.state = "completed";
        ch.error = undefined;
        return "completed";
      }
      if (c.kind === "partial") {
        const failed = o.failedBoosts;
        if (failed != null && c.applied + failed >= ch.boosts) {
          if (c.applied > 0) {
            ch.boosts = c.applied;
            ch.state = "completed";
            ch.error = undefined;
            return "completed";
          }
          ch.state = "failed";
          ch.error = "SubSavr báo giao một phần nhưng 0 boost vào được server.";
          return "failed";
        }
        // Chưa ngã ngũ (applied + failed < yêu cầu) -> chờ tiếp.
      }
      if (c.kind === "failed") {
        if ((o.appliedBoosts ?? 0) > 0) {
          ch.boosts = o.appliedBoosts as number;
          ch.state = "completed";
          ch.error = undefined;
          return "completed";
        }
        ch.state = "failed";
        ch.error = `Đơn boost SubSavr kết thúc ở trạng thái ${o.status}.`;
        return "failed";
      }
      if (i < 17) await sleep(5_000);
    }
    return "pending";
  };

  /** Thực thi 1 chunk SubSavr đang intent: nhận lại đơn cũ nếu đã
   *  tồn tại (idempotent theo request_id) -> quote -> tạo đơn
   *  (re-quote 1 lần khi giá đổi) -> poll. Kết quả:
   *  completed = đã giao đủ chunk này; pending = đang chạy/chờ
   *  tạm thời (giữ chunk, lượt sau tiếp); replan = chunk đã gỡ
   *  hoặc failed — phần thiếu lập kế hoạch lại qua nguồn còn lại;
   *  fatal = lỗi dứt điểm phải chốt FAILED_PENDING ngay. */
  const executeSubsavrChunk = async (ch: BoostChunk): Promise<"completed" | "pending" | "replan" | "fatal"> => {
    if (!ssReady || !ch.ssRequestId) {
      ch.state = "failed";
      ch.error = "SubSavr chưa được cấu hình.";
      return "fatal";
    }
    let exists = false;
    try {
      await ssBoostGetOrder(ssReady, ch.ssRequestId);
      exists = true;
    } catch (e) {
      if (!(e instanceof SubsavrError && e.code === "SUBSAVR_NOT_FOUND")) {
        return "pending"; // lỗi tạm khi đọc — giữ intent, lượt sau thử lại
      }
    }
    if (!exists) {
      let quote;
      try {
        quote = await ssBoostQuote(ssReady, { amount: ch.boosts, duration: ssDuration, invite: order.invite });
      } catch (e) {
        const em = e instanceof Error ? e.message : String(e);
        if (isSsBoostStockError(e)) {
          dropChunk(ch);
          ssKnownOut = true;
          void markSubsavrBoostStock(ssDuration, "out", "stock");
          lastError = `SubSavr hết boost ${ssDuration}: ${em}`;
          return "replan";
        }
        if (e instanceof SubsavrError && e.code === "SUBSAVR_INSUFFICIENT_BALANCE") {
          dropChunk(ch);
          ssKnownOut = true;
          void markSubsavrBoostStock(ssDuration, "out", "balance");
          lastError = "Số dư SubSavr (Store Balance) không đủ để đặt boost — chủ shop cần nạp thêm.";
          return "replan";
        }
        if (isSsBoostDefinitiveError(e)) {
          ch.state = "failed";
          ch.error = `SubSavr từ chối báo giá boost: ${em}`;
          return "fatal";
        }
        return "pending"; // 429/503/mạng — tạm thời
      }
      let created = false;
      for (let attempt = 0; attempt < 2 && !created; attempt++) {
        try {
          await ssBoostCreateOrder(ssReady, {
            amount: ch.boosts, duration: ssDuration, invite: order.invite,
            requestId: ch.ssRequestId, expectedTotalEurCents: quote.totalEurCents,
            expectedGuildId: quote.guildId,
          });
          created = true;
        } catch (e) {
          if (e instanceof SubsavrError && e.status === 0) {
            // Mạng đứt khi POST: kết quả CHƯA RÕ. Đánh dấu unknown —
            // lượt chạy sau đọc trạng thái theo request_id TRƯỚC
            // (đúng docs) rồi mới quyết định gửi lại.
            ch.state = "unknown";
            ch.error = "Mất kết nối khi tạo đơn boost SubSavr — kết quả chưa rõ, cần đọc lại trạng thái theo request_id trước khi chạy tiếp.";
            await saveChunks(order.id, chunks).catch(() => {});
            return "fatal";
          }
          if (isSsBoostStockError(e)) {
            dropChunk(ch);
            ssKnownOut = true;
            void markSubsavrBoostStock(ssDuration, "out", "stock");
            lastError = `SubSavr hết boost ${ssDuration}: ${e instanceof Error ? e.message : String(e)}`;
            return "replan";
          }
          if (e instanceof SubsavrError && e.code === "SUBSAVR_INSUFFICIENT_BALANCE") {
            dropChunk(ch);
            ssKnownOut = true;
            void markSubsavrBoostStock(ssDuration, "out", "balance");
            lastError = "Số dư SubSavr (Store Balance) không đủ để đặt boost — chủ shop cần nạp thêm.";
            return "replan";
          }
          if (e instanceof SubsavrError && e.code === "SUBSAVR_SELLING_PRICE_CHANGED" && attempt === 0) {
            try {
              quote = await ssBoostQuote(ssReady, { amount: ch.boosts, duration: ssDuration, invite: order.invite });
              continue;
            } catch {
              return "pending";
            }
          }
          if (isSsBoostDefinitiveError(e)) {
            ch.state = "failed";
            ch.error = `SubSavr từ chối tạo đơn boost: ${e instanceof Error ? e.message : String(e)}`;
            return "fatal";
          }
          return "pending"; // 429/503 (orders_paused...) — tạm thời
        }
      }
      if (!created) return "pending";
      ch.state = "created";
      await saveChunks(order.id, chunks);
    }
    const r = await pollSubsavrChunk(ch);
    await saveChunks(order.id, chunks).catch(() => {});
    if (r === "completed") return "completed";
    if (r === "blocked") return "fatal";
    if (r === "failed") {
      failedSources.add("subsavr");
      lastError = ch.error || lastError;
      return "replan";
    }
    return "pending";
  };

  // 1) Tiếp nối các chunk đã tạo ở provider (poll tới khi xong
  //    hoặc hết lượt chờ của lần chạy này). Chunk failed KHÔNG
  //    chốt hỏng cả đơn ngay: phần boost thiếu sẽ được lập kế
  //    hoạch lại qua nguồn còn lại ở bước 2 — hết đường mới
  //    FAILED_PENDING ở cuối lượt.
  for (const ch of chunks) {
    if (ch.state === "unknown") {
      if (ch.source === "subsavr" && ch.ssRequestId && ssReady) {
        // Recovery theo ĐÚNG docs SubSavr: đọc trạng thái theo
        // request_id TRƯỚC — thấy đơn thì nhận lại để poll; 404
        // thì POST trước chưa từng tới nơi, an toàn quay về
        // intent để gửi lại CÙNG request_id + payload ở bước 3.
        let recovered = false;
        try {
          await ssBoostGetOrder(ssReady, ch.ssRequestId);
          ch.state = "created";
          recovered = true;
        } catch (e) {
          if (e instanceof SubsavrError && e.code === "SUBSAVR_NOT_FOUND") {
            ch.state = "intent";
            recovered = true;
          }
        }
        if (!recovered) {
          return failWith(ch.error || "Một phần boost SubSavr chưa rõ kết quả — cần đối chiếu tay trước khi chạy tiếp.");
        }
      } else {
        return failWith(ch.error || "Một phần boost chưa rõ kết quả phía Veyra — cần đối chiếu tay trước khi chạy tiếp.");
      }
    }
    if (ch.state !== "created") continue;
    const r = ch.source === "subsavr" ? await pollSubsavrChunk(ch) : await pollVeyraChunk(ch);
    if (r === "blocked") {
      await saveChunks(order.id, chunks).catch(() => {});
      return failWith(ch.error || "Đơn SubSavr không phải đơn live — cần đối chiếu tay.");
    }
    if (r === "failed") {
      failedSources.add(ch.source === "subsavr" ? "subsavr" : "veyra");
      lastError = ch.error || lastError;
      await saveChunks(order.id, chunks).catch(() => {});
      continue;
    }
    if (r === "pending") {
      await saveChunks(order.id, chunks);
      return { done: false, reason: "in_progress" };
    }
  }

  const earlyDone = await finalizeIfDone();
  if (earlyDone) return earlyDone;

  // 2)+3) Vòng LẬP KẾ HOẠCH -> THỰC THI (tối đa 3 vòng) với HỆ
  //    CHỌN NGUỒN TỰ ĐỘNG (Tín lệnh 2026-12-04 21:42; kho token
  //    đã bỏ 2026-12-02 21:31): nguồn được xếp theo GIÁ GỐC hiện
  //    hành từ dữ liệu probe (boostSourceOrder — rẻ nhất trước,
  //    hoà/chưa rõ giá thì SubSavr trước); nguồn rẻ gánh trước
  //    tới trần khả năng đã biết (SubSavr: stock catalogue đã
  //    trừ phần chunk đã gánh; Veyra: số token số dư mua được),
  //    phần thiếu qua nguồn kế tiếp. Nguồn báo hết stock/thiếu
  //    số dư DỨT ĐIỂM thì ghi "out" (tầng boost-stock học cho
  //    các bề mặt bán) và vòng sau tự chuyển nốt phần còn lại;
  //    kết quả CHƯA RÕ (rớt mạng sau POST) thì dừng ở xử lý tay
  //    như cũ — tuyệt đối không giao tiếp nguồn sau gây trùng.
  //    Cả hai nguồn đều không giao được -> FAILED_PENDING với
  //    lý do rõ ràng (tiền khách đã thu, đơn chờ chủ shop xử
  //    lý — không mất, không báo giao).
  for (let pass = 0; pass < 3; pass++) {
    if (sumCompleted() >= order.boosts) break;
    const remaining = order.boosts - sumCompleted();

    if (sumIntent() < remaining) {
      let need = remaining - sumIntent();
      // Duyệt nguồn theo thứ tự giá gốc tăng dần: mỗi nguồn
      // gánh phần còn thiếu tới trần khả năng đã biết của nó,
      // phần dư tự chảy qua nguồn kế tiếp trong CÙNG vòng.
      for (const source of boostSourceOrder(order.months, stockState)) {
        if (need <= 0) break;
        if (source === "veyra") {
          if (failedSources.has("veyra") || veyraKnownOut) continue;
          // MUA TOKEN VEYRA cho phần nguồn này gánh — một POST
          // /orders, all-or-nothing theo số token xin. Trần theo
          // bằng chứng số dư đã lưu (nếu có): không xin quá số
          // token số dư mua được — phần vượt trần chảy qua nguồn
          // kế tiếp thay vì chết 402 giữa chừng.
          let tokensNeeded = Math.ceil(need / 2);
          const vCapBoosts = getVeyraAffordableBoosts(stockState, product);
          if (vCapBoosts != null) tokensNeeded = Math.min(tokensNeeded, Math.floor(vCapBoosts / 2));
          if (tokensNeeded <= 0) { veyraKnownOut = true; continue; }
          try {
            const { order: vo, tokens } = await createVeyraOrder({ product, quantity: tokensNeeded }, cfg);
            await saveTokenOrderRecord(vo, tokens, `web:${clean}`);
            void markVeyraBoostStock(product, "in", "buy_ok");
            chunks.push({
              key: `c${chunks.length + 1}-${Date.now()}`,
              source: "buy", orderRef: String(vo.number), boosts: tokensNeeded * 2, state: "intent",
            });
            need -= tokensNeeded * 2;
          } catch (e) {
            if (e instanceof VeyraBoostError && (e.code === "out_of_stock" || e.code === "product_unavailable" || e.code === "insufficient_balance")) {
              // Hết stock / hết số dư đều là tín hiệu DỨT ĐIỂM
              // của nguồn: ghi "out" + chuyển phần thiếu qua
              // nguồn kế tiếp (trước đây 402 chết thẳng
              // FAILED_PENDING dù nguồn còn lại giao được).
              veyraKnownOut = true;
              void markVeyraBoostStock(product, "out", e.code);
              lastError = `Veyra không giao được token ${product}: ${e.message}`;
            } else {
              const msg = e instanceof VeyraBoostError ? e.message : String((e as Error)?.message || e);
              return failWith(`Không mua được token Veyra cho phần còn thiếu: ${msg}`);
            }
          }
        } else {
          if (!ssReady || failedSources.has("subsavr") || ssKnownOut) continue;
          // SubSavr gánh phần còn thiếu — MỘT đơn boost cho phần
          // nguồn này gánh (request_id xác định từ mã đơn + key
          // chunk). Trần theo stock đã biết: trừ phần các chunk
          // SubSavr trước đã gánh (intent/created/completed/
          // unknown đều đã cam kết phía họ).
          const ssCap = stockState?.subsavr[ssDuration]?.availableBoosts ?? null;
          let take = need;
          if (ssCap != null) {
            const ssUsed = chunks
              .filter((c) => c.source === "subsavr" && c.state !== "failed")
              .reduce((s, c) => s + c.boosts, 0);
            take = Math.min(need, Math.max(0, ssCap - ssUsed));
            take -= take % 2;
          }
          if (take <= 0) { ssKnownOut = true; continue; }
          const key = `c${chunks.length + 1}-${Date.now()}`;
          chunks.push({
            key, source: "subsavr", orderRef: "", boosts: take, state: "intent",
            ssRequestId: subsavrBoostRequestId(clean, key),
          });
          need -= take;
        }
      }
      if (need > 0 && sumIntent() === 0) {
        return failWith(lastError || `Cả hai nguồn boost đều tạm hết hàng cho gói ${order.months} tháng — đơn chờ chủ shop xử lý.`);
      }
      // Ghi sổ kế hoạch TRƯỚC khi tạo bất kỳ boost nào.
      await saveChunks(order.id, chunks);
    }

    // Thực thi lần lượt các chunk đang intent.
    for (const ch of chunks) {
      if (ch.state !== "intent") continue;
      if (ch.source === "subsavr") {
        const r = await executeSubsavrChunk(ch);
        if (r === "fatal") return failWith(ch.error || "Boost SubSavr thất bại — cần đối chiếu tay.");
        if (r === "pending") {
          await saveChunks(order.id, chunks);
          return { done: false, reason: "in_progress" };
        }
        continue; // completed hoặc replan — vòng ngoài xử lý tiếp
      }
      let boost;
      try {
        const made = await createVeyraBoost(
          { invite: order.invite, boosts: ch.boosts, order: ch.orderRef, watermark: true },
          cfg,
        );
        boost = made.boost;
      } catch (e) {
        if (e instanceof VeyraBoostError && e.code === "network") {
          ch.state = "unknown";
          ch.error = "Mất kết nối khi tạo boost phía Veyra — kết quả chưa rõ, cần đối chiếu tay (GET /boosts) trước khi chạy tiếp.";
          await saveChunks(order.id, chunks).catch(() => {});
          return failWith(ch.error);
        }
        // Lỗi HTTP rõ ràng từ Veyra = boost CHƯA được tạo.
        ch.state = "failed";
        ch.error = e instanceof VeyraBoostError ? e.message : String((e as Error)?.message || e);
        await saveChunks(order.id, chunks).catch(() => {});
        return failWith(`Veyra từ chối tạo boost: ${ch.error}`);
      }
      ch.state = "created";
      ch.veyraId = boost.id;
      await saveChunks(order.id, chunks);
      const { saveBoostRecord } = await import("./veyra-boost");
      await saveBoostRecord(boost, { createdBy: `web:${order.discordId}`, source: "order", orderRef: ch.orderRef }).catch(() => {});
      const r = await pollVeyraChunk(ch);
      await saveChunks(order.id, chunks);
      if (r === "pending") return { done: false, reason: "in_progress" };
      if (r === "failed") {
        failedSources.add("veyra");
        lastError = ch.error || lastError;
      }
    }
  }

  const finalDone = await finalizeIfDone();
  if (finalDone) return finalDone;
  if (chunks.some((c) => c.state === "created" || c.state === "intent")) {
    await saveChunks(order.id, chunks).catch(() => {});
    return { done: false, reason: "in_progress" };
  }
  return failWith(lastError || `Không nguồn nào giao đủ boost cho đơn ${clean} — chờ chủ shop xử lý.`);
}

/**
 * Chủ shop bấm "chạy lại fulfil" cho đơn FAILED_PENDING (ở
 * /tinklh): chỉ cho chạy khi KHÔNG có chunk Veyra "unknown" và
 * không có chunk đã tạo phía Veyra rồi thất bại (hai trường hợp đó
 * phải đối chiếu/xử lý tay — tự chạy lại có thể boost trùng hoặc
 * tốn token vô ích). Chunk SubSavr "unknown" được giữ lại (recovery
 * xác định theo request_id), chunk SubSavr "created" chặn retry.
 * Chunk failed CHƯA từng tạo (lỗi HTTP lúc tạo) và chunk intent
 * được bỏ để lập kế hoạch lại từ đầu cho phần còn thiếu.
 */
export async function retryPuniBoostOrder(code: string, cfg?: Partial<VeyraConfig>): Promise<FulfilResult> {
  const clean = (code || "").trim().toUpperCase();
  const order = await prisma.puniBoostOrder.findUnique({ where: { code: clean } });
  if (!order) throw boostError("NOT_FOUND", "Không thấy đơn boost.");
  if (order.status !== "FAILED_PENDING") {
    return fulfilPuniBoostOrder(clean, cfg);
  }
  const chunks = parseChunks(order.chunksJson);
  // Chunk SubSavr "unknown" KHÔNG chặn retry: recovery của nó xác
  // định được (đọc trạng thái theo request_id trước, đúng docs)
  // nên được GIỮ LẠI để fulfil tiếp nối; chunk SubSavr "created"
  // (đơn đang chạy phía họ) thì chặn — bỏ đi lập kế hoạch lại có
  // thể đặt trùng. Chunk Veyra giữ luật cũ.
  const blocked = chunks.find((c) =>
    (c.state === "unknown" && c.source !== "subsavr")
    || (c.state === "failed" && c.veyraId)
    || (c.source === "subsavr" && c.state === "created"),
  );
  if (blocked) {
    throw boostError("RECONCILE_REQUIRED", "Đơn có phần boost chưa rõ kết quả hoặc đã tạo rồi thất bại phía nhà cung cấp — đối chiếu tay trong tool Boost trước khi chạy lại.");
  }
  const kept = chunks.filter((c) => c.state === "completed" || (c.source === "subsavr" && c.state === "unknown"));
  await prisma.puniBoostOrder.update({
    where: { id: order.id },
    data: { status: "PAID", error: null, chunksJson: JSON.stringify(kept) },
  });
  return fulfilPuniBoostOrder(clean, cfg);
}

/** Danh sách đơn boost gần nhất cho khu quản trị ở /tinklh. */
export async function listRecentPuniBoostOrders(take = 30): Promise<{
  code: string; username: string; packageName: string; boosts: number; months: number;
  priceVnd: number; status: string; payMethod: string; error: string | null; createdAt: string;
}[]> {
  const rows = await prisma.puniBoostOrder.findMany({ orderBy: { createdAt: "desc" }, take: Math.min(100, Math.max(1, take)) });
  return rows.map((o) => ({
    code: o.code, username: o.username, packageName: o.packageName, boosts: o.boosts,
    months: o.months, priceVnd: o.priceVnd, status: o.status, payMethod: o.payMethod,
    error: o.error, createdAt: o.createdAt.toISOString(),
  }));
}

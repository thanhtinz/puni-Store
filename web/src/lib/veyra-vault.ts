/**
 * KHO TOKEN của tool Boost (dash store.puni.bot → Boost Discord,
 * tab "Kho token") — sổ quản lý MỌI token shop đang có, gộp 2
 * nguồn vào bảng VaultToken:
 *  - ORDER: token mua qua tab "Mua token" (POST /orders Veyra) —
 *    thuộc một đơn Veyra (orderRef = số đơn) nên boost qua API
 *    Veyra bằng field `order` ĐƯỢC.
 *  - UPLOAD: token chủ shop tải lên tay — KHÔNG thuộc đơn Veyra
 *    nào; API boost của Veyra chỉ nhận product (stock) hoặc order
 *    (đơn Veyra) nên token tải lên KHÔNG boost qua API được, chỉ
 *    để bán/giao khách. Tab Kho ghi chú rõ điều này cạnh chúng.
 *
 * Bảo mật như tiền lệ của tool: token lưu MÃ HOÁ AES-256-GCM qua
 * secret-box (tiền tố "enc:"), chỉ giải mã khi chủ shop bấm
 * hiện/chép (action có kiểm phiên + audit). tokenHash = SHA-256
 * của token thô, unique ở tầng DB — chống trùng (trong lô tải lên
 * lẫn với kho hiện có) mà không cần giải mã khi kiểm tra.
 *
 * status (AVAILABLE | USED) là SỔ THEO DÕI PHÍA SHOP: khi một
 * boost dùng đơn trong kho hoàn tất (status completed phía
 * Veyra), số token tương ứng của đơn đó được đánh dấu USED tại
 * đây. Nguồn chốt về token còn dùng được hay không vẫn là Veyra
 * (lỗi not_enough_tokens của Veyra giữ nguyên nghĩa).
 */
import { createHash } from "node:crypto";
import { prisma } from "./db";
import { encryptSecret, decryptSecret } from "./secret-box";
import type { VeyraBoost, VeyraProduct } from "./veyra-boost";

export type VaultSource = "ORDER" | "UPLOAD";
export type VaultStatus = "AVAILABLE" | "USED";

/* ───────────────── Hàm thuần (test được không cần DB) ───────────────── */

/** SHA-256 hex của token (sau khi trim) — dấu vân tay chống trùng. */
export function hashToken(token: string): string {
  return createHash("sha256").update(String(token).trim(), "utf8").digest("hex");
}

/** Che token kiểu Veyra: giữ đầu + cuối, giữa là ••••. Token quá
 *  ngắn thì che gần hết (không lộ quá nửa độ dài). */
export function maskToken(token: string): string {
  const t = String(token).trim();
  if (t.length <= 10) return t.length <= 4 ? "••••" : `${t.slice(0, 2)}••••${t.slice(-2)}`;
  return `${t.slice(0, 6)}••••${t.slice(-4)}`;
}

/** Tách textarea tải lên: mỗi dòng 1 token, bỏ dòng rỗng/khoảng
 *  trắng. KHÔNG khử trùng ở bước này — để planVaultInsert đếm rõ
 *  từng loại trùng khi báo kết quả. */
export function parseUploadText(text: string): { tokens: string[]; emptyLines: number } {
  const lines = String(text ?? "").split(/\r?\n/);
  const tokens: string[] = [];
  let emptyLines = 0;
  for (const line of lines) {
    const t = line.trim();
    if (!t) emptyLines++;
    else tokens.push(t);
  }
  return { tokens, emptyLines };
}

export interface VaultInsertPlan {
  insert: { token: string; hash: string }[];
  dupInBatch: number; // trùng với token khác ngay trong cùng lô
  dupExisting: number; // trùng với token đã có trong kho
}

/** Lập kế hoạch thêm token vào kho: khử trùng trong lô (theo hash,
 *  giữ bản đầu) rồi loại tiếp các token đã có trong kho. */
export function planVaultInsert(batch: string[], existingHashes: ReadonlySet<string>): VaultInsertPlan {
  const seen = new Set<string>();
  const insert: { token: string; hash: string }[] = [];
  let dupInBatch = 0;
  let dupExisting = 0;
  for (const raw of batch) {
    const token = String(raw).trim();
    if (!token) continue;
    const hash = hashToken(token);
    // Token đã có trong kho tính là trùng-kho ở MỌI lần xuất hiện
    // (kể cả khi dán lặp lại) — báo cáo cho chủ shop rõ ràng hơn.
    if (existingHashes.has(hash)) {
      dupExisting++;
      continue;
    }
    if (seen.has(hash)) {
      dupInBatch++;
      continue;
    }
    seen.add(hash);
    insert.push({ token, hash });
  }
  return { insert, dupInBatch, dupExisting };
}

/** Số token một boost ĐÃ DÙNG theo dữ liệu Veyra trả về: ưu tiên
 *  field `tokens` (số token Veyra thực dùng); thiếu thì suy từ
 *  boosts_applied (mỗi token = 2 boost, làm tròn lên). */
export function vaultTokensUsedForBoost(boost: Pick<VeyraBoost, "tokens" | "boostsApplied">): number {
  if (Number.isInteger(boost.tokens) && boost.tokens > 0) return boost.tokens;
  return Math.ceil(Math.max(0, boost.boostsApplied) / 2);
}

/* ───────────────── Tầng DB ───────────────── */

async function existingHashes(hashes: string[]): Promise<Set<string>> {
  if (!hashes.length) return new Set();
  const rows = await prisma.vaultToken.findMany({
    where: { tokenHash: { in: hashes } },
    select: { tokenHash: true },
  });
  return new Set(rows.map((r) => r.tokenHash));
}

async function insertPlanned(
  plan: VaultInsertPlan,
  meta: { source: VaultSource; orderRef: string | null; product: string | null; createdBy: string },
): Promise<number> {
  if (!plan.insert.length) return 0;
  // skipDuplicates = lớp chốt cuối ở tầng DB (unique tokenHash)
  // phòng hai lần tải lên chạy đồng thời cùng một token.
  const res = await prisma.vaultToken.createMany({
    data: plan.insert.map((it) => ({
      source: meta.source,
      orderRef: meta.orderRef,
      product: meta.product,
      tokenEnc: encryptSecret(it.token),
      tokenHash: it.hash,
      createdBy: meta.createdBy,
    })),
    skipDuplicates: true,
  });
  return res.count;
}

export interface UploadResult {
  added: number;
  dupInBatch: number;
  dupExisting: number;
  totalLines: number; // số dòng có nội dung trong textarea
}

/** TẢI LÊN token vào kho (tab Kho token): khử trùng trong lô +
 *  trùng với kho, token hợp lệ lưu mã hoá nguồn UPLOAD. */
export async function addUploadedTokensToVault(text: string, product: VeyraProduct, createdBy: string): Promise<UploadResult> {
  const { tokens } = parseUploadText(text);
  const hashes = [...new Set(tokens.map(hashToken))];
  const existing = await existingHashes(hashes);
  const plan = planVaultInsert(tokens, existing);
  const added = await insertPlanned(plan, { source: "UPLOAD", orderRef: null, product, createdBy });
  return { added, dupInBatch: plan.dupInBatch, dupExisting: plan.dupExisting, totalLines: tokens.length };
}

/** Ghi token của một đơn mua (tab "Mua token") vào kho — nguồn
 *  ORDER, orderRef = số đơn Veyra. Trùng (token đã có trong kho)
 *  thì bỏ qua lặng lẽ: kho là sổ gộp, đơn vẫn còn nguyên bản ghi
 *  VeyraTokenOrder của nó. */
export async function addOrderTokensToVault(order: { number: number; product: string }, tokens: string[], createdBy: string): Promise<number> {
  const hashes = [...new Set(tokens.map(hashToken))];
  const existing = await existingHashes(hashes);
  const plan = planVaultInsert(tokens, existing);
  return insertPlanned(plan, { source: "ORDER", orderRef: String(order.number), product: order.product || null, createdBy });
}

/** Đổ dữ liệu cũ vào kho: các đơn VeyraTokenOrder có trước khi có
 *  bảng kho (hiện thực tế chưa có đơn mua thật nào — hàm này là
 *  lớp tương thích, chạy idempotent nhờ tokenHash unique: gọi bao
 *  nhiêu lần cũng chỉ thêm token còn thiếu). */
export async function backfillVaultFromOrders(): Promise<number> {
  const orders = await prisma.veyraTokenOrder.findMany({
    select: { number: true, product: true, tokensEnc: true, createdBy: true },
  });
  let added = 0;
  for (const o of orders) {
    let tokens: string[] = [];
    try {
      const arr = JSON.parse(decryptSecret(o.tokensEnc) || "[]");
      tokens = Array.isArray(arr) ? arr.map((t) => String(t)).filter(Boolean) : [];
    } catch {
      tokens = [];
    }
    if (tokens.length) added += await addOrderTokensToVault(o, tokens, o.createdBy);
  }
  return added;
}

export interface VaultTokenRow {
  id: number;
  source: VaultSource;
  orderRef: string | null;
  product: string | null;
  status: VaultStatus;
  masked: string;
  note: string | null;
  createdAt: Date;
  usedAt: Date | null;
}

/** Danh sách token trong kho (mới nhất trước). masked tính phía
 *  server từ bản giải mã — token thô KHÔNG ra khỏi hàm này. */
export async function listVaultTokens(filter: { source?: string; product?: string; status?: string }, take = 200): Promise<VaultTokenRow[]> {
  const where: { source?: string; product?: string; status?: string } = {};
  if (filter.source === "ORDER" || filter.source === "UPLOAD") where.source = filter.source;
  if (filter.product === "1month" || filter.product === "3month") where.product = filter.product;
  if (filter.status === "AVAILABLE" || filter.status === "USED") where.status = filter.status;
  const rows = await prisma.vaultToken.findMany({ where, orderBy: { createdAt: "desc" }, take });
  return rows.map((r) => {
    let masked = "••••";
    try {
      masked = maskToken(decryptSecret(r.tokenEnc) || "");
    } catch {
      masked = "••••";
    }
    return {
      id: r.id,
      source: r.source as VaultSource,
      orderRef: r.orderRef,
      product: r.product,
      status: r.status as VaultStatus,
      masked,
      note: r.note,
      createdAt: r.createdAt,
      usedAt: r.usedAt,
    };
  });
}

export interface VaultCounts {
  total: number;
  available: number;
  used: number;
  bySource: Record<VaultSource, { total: number; available: number }>;
}

/** Đếm tổng theo nguồn + trạng thái cho đầu tab Kho. */
export async function vaultCounts(): Promise<VaultCounts> {
  const grouped = await prisma.vaultToken.groupBy({ by: ["source", "status"], _count: { _all: true } });
  const counts: VaultCounts = {
    total: 0,
    available: 0,
    used: 0,
    bySource: { ORDER: { total: 0, available: 0 }, UPLOAD: { total: 0, available: 0 } },
  };
  for (const g of grouped) {
    const src = g.source as VaultSource;
    const n = g._count._all;
    counts.total += n;
    if (g.status === "AVAILABLE") counts.available += n;
    if (g.status === "USED") counts.used += n;
    if (counts.bySource[src]) {
      counts.bySource[src].total += n;
      if (g.status === "AVAILABLE") counts.bySource[src].available += n;
    }
  }
  return counts;
}

export interface VaultOrderAvailability {
  ref: string; // số đơn Veyra
  product: string | null;
  total: number; // tổng token của đơn trong kho
  available: number; // token còn AVAILABLE theo sổ của shop
}

/** Các đơn Veyra trong kho kèm số token còn khả dụng — nguồn cho
 *  dropdown "Kho token của mình" ở tab Boost. Chỉ gồm token nguồn
 *  ORDER (đơn mình đã mua, đang giữ trong kho) — token TẢI LÊN
 *  (UPLOAD) cố ý KHÔNG xuất hiện ở đây vì Veyra không boost hộ
 *  token ngoài hệ của họ. Chỉ đơn có ít nhất 1
 *  token (đơn đã dùng hết vẫn hiện với available = 0 để form tự
 *  lọc theo số boost cần). */
export async function vaultOrderAvailability(): Promise<VaultOrderAvailability[]> {
  const rows = await prisma.vaultToken.findMany({
    where: { source: "ORDER", orderRef: { not: null } },
    select: { orderRef: true, product: true, status: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  const byRef = new Map<string, VaultOrderAvailability>();
  for (const r of rows) {
    const ref = r.orderRef as string;
    let entry = byRef.get(ref);
    if (!entry) {
      entry = { ref, product: r.product, total: 0, available: 0 };
      byRef.set(ref, entry);
    }
    entry.total += 1;
    if (r.status === "AVAILABLE") entry.available += 1;
  }
  return [...byRef.values()];
}

/** Số token còn khả dụng của 1 đơn trong kho (null = kho không
 *  biết đơn này — vd đơn mua ngoài tool; Veyra là nguồn chốt). */
export async function vaultAvailableForOrder(orderRef: string): Promise<number | null> {
  const ref = String(orderRef).trim();
  if (!ref) return null;
  const total = await prisma.vaultToken.count({ where: { source: "ORDER", orderRef: ref } });
  if (total === 0) return null;
  return prisma.vaultToken.count({ where: { source: "ORDER", orderRef: ref, status: "AVAILABLE" } });
}

/** Giải mã 1 token trong kho — CHỈ gọi từ action đã qua
 *  requireDashSession khi chủ shop chủ động bấm hiện/chép. */
export async function revealVaultToken(id: number): Promise<string | null> {
  const row = await prisma.vaultToken.findUnique({ where: { id }, select: { tokenEnc: true } });
  if (!row) return null;
  try {
    return decryptSecret(row.tokenEnc) || null;
  } catch {
    return null;
  }
}

/**
 * Đánh dấu USED cho token của đơn kho sau khi boost dùng đơn đó
 * HOÀN TẤT (status completed phía Veyra, qua đường poll của
 * trang). Số token đánh dấu = số token Veyra thực dùng (field
 * tokens, thiếu thì suy từ boosts_applied/2) trừ đi số đã đánh
 * dấu cho chính boost này ở lần poll trước → idempotent, poll
 * bao nhiêu lần cũng không đánh dấu thừa. Ghi note rõ đây là sổ
 * theo dõi phía shop; Veyra là nguồn chốt.
 */
export async function settleVaultTokensForBoost(boost: VeyraBoost, orderRef: string): Promise<number> {
  const ref = String(orderRef).trim();
  if (!ref || boost.status !== "completed") return 0;
  const usedTotal = vaultTokensUsedForBoost(boost);
  if (usedTotal <= 0) return 0;
  const note = `Đã dùng cho boost ${boost.id} (sổ theo dõi phía shop — Veyra là nguồn chốt)`;
  const already = await prisma.vaultToken.count({
    where: { source: "ORDER", orderRef: ref, status: "USED", note },
  });
  const need = usedTotal - already;
  if (need <= 0) return 0;
  const rows = await prisma.vaultToken.findMany({
    where: { source: "ORDER", orderRef: ref, status: "AVAILABLE" },
    orderBy: { createdAt: "asc" },
    take: need,
    select: { id: true },
  });
  if (!rows.length) return 0;
  const res = await prisma.vaultToken.updateMany({
    where: { id: { in: rows.map((r) => r.id) }, status: "AVAILABLE" },
    data: { status: "USED", usedAt: new Date(), note },
  });
  return res.count;
}

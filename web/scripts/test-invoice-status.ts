import "./test-bootstrap";
import * as fs from "fs";
import {
  invoiceStatusForOrder, invoiceMoneyFor, invoiceMethodLabel,
  invoiceSurfaceState, planInvoiceSync, INVOICE_SURFACE_KEYS,
  type InvoiceSurface,
} from "../src/lib/invoice-status";
import type { InvoiceStatus } from "../src/lib/invoice-success";

/**
 * Test tầng ÁNH XẠ + MÔ HÌNH SỬA TIN của ảnh hoá đơn theo trạng
 * thái (lib/invoice-status — Tín chốt 2026-11-29, đính chính
 * 13:31 EST "update tin nhắn cũ, không gửi cái mới"): ánh xạ
 * trạng thái đơn -> trạng thái ảnh hiển thị, số tiền khớp
 * order.total từng đồng, và máy trạng thái planInvoiceSync +
 * claim CAS mô phỏng đủ tiêu chí nghiệm thu:
 *  - tạo đơn -> đúng 1 tin mỗi bề mặt;
 *  - chuyển 2 trạng thái liên tiếp (kèm webhook bắn 2 lần) ->
 *    vẫn đúng 1 tin mỗi bề mặt, ảnh là trạng thái cuối;
 *  - tin đã lưu bị xoá -> đăng thay thế đúng 1 lần.
 * Phần DB (claimInvoiceSurface) là vỏ CAS mỏng quanh lõi thuần
 * này, cùng mẫu claimOrderGateway đã có test riêng.
 */

let pass = 0, fail = 0;
function ok(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
}
const meta = (o: Record<string, unknown>) => JSON.stringify(o);

/* ---------- 1) Ánh xạ trạng thái đơn -> trạng thái ảnh hiển thị ---------- */

ok("AWAITING_PAYMENT -> awaiting", invoiceStatusForOrder({ status: "AWAITING_PAYMENT", discordMeta: null }) === "awaiting");
ok("AWAITING_PAYMENT + phiên PENDING -> awaiting", invoiceStatusForOrder({ status: "AWAITING_PAYMENT", discordMeta: null }, "PENDING") === "awaiting");
ok("AWAITING_PAYMENT + payManualReview -> processing", invoiceStatusForOrder({ status: "AWAITING_PAYMENT", discordMeta: meta({ payManualReview: "sai số tiền" }) }) === "processing");
ok("AWAITING_PAYMENT + phiên EXPIRED -> failed", invoiceStatusForOrder({ status: "AWAITING_PAYMENT", discordMeta: null }, "EXPIRED") === "failed");
ok("AWAITING_PAYMENT + payManualReview + phiên EXPIRED -> processing (tiền đã về, không báo failed)",
  invoiceStatusForOrder({ status: "AWAITING_PAYMENT", discordMeta: meta({ payManualReview: "cổng không được chọn" }) }, "EXPIRED") === "processing");
for (const st of ["PAID", "PENDING", "DELIVERED", "COMPLETED", "WARRANTY"]) {
  ok(`${st} -> success`, invoiceStatusForOrder({ status: st, discordMeta: null }) === "success");
}
ok("PARTIAL (trạng thái đã bỏ, dữ kiện cũ) -> success như PAID", invoiceStatusForOrder({ status: "PARTIAL", discordMeta: null }) === "success");
ok("CANCELED -> canceled", invoiceStatusForOrder({ status: "CANCELED", discordMeta: null }) === "canceled");
ok("REFUNDED -> refunded", invoiceStatusForOrder({ status: "REFUNDED", discordMeta: null }) === "refunded");
ok("trạng thái lạ -> null", invoiceStatusForOrder({ status: "???", discordMeta: null }) === null);

/* ---------- 2) Số tiền: đơn giá × SL − giảm = order.total tuyệt đối ---------- */

function renderedTotal(m: { unitVnd: number; discountVnd: number }, qty: number) {
  return m.unitVnd * qty - m.discountVnd;
}
{
  const m = invoiceMoneyFor({ total: 15080, quantity: 1, promoDiscount: 0, passDiscount: 0 }, 15080);
  ok("tiền: CapCut ×1 không giảm", m.unitVnd === 15080 && m.discountVnd === 0 && renderedTotal(m, 1) === 15080);
}
{
  const m = invoiceMoneyFor({ total: 10080, quantity: 1, promoDiscount: 5000, passDiscount: 0 }, 15080);
  ok("tiền: mã giảm 5.000đ hiện ở dòng giảm", m.unitVnd === 15080 && m.discountVnd === 5000 && renderedTotal(m, 1) === 10080);
}
{
  const m = invoiceMoneyFor({ total: 45240, quantity: 3, promoDiscount: 0, passDiscount: 0 }, 15080);
  ok("tiền: ×3 không giảm, khớp tuyệt đối", m.discountVnd === 0 && renderedTotal(m, 3) === 45240);
}
{
  const m = invoiceMoneyFor({ total: 13572, quantity: 1, promoDiscount: 0, passDiscount: 0 }, 15080);
  ok("tiền: giảm reseller nằm trong dòng giảm", m.discountVnd === 1508 && renderedTotal(m, 1) === 13572);
}
{
  const m = invoiceMoneyFor({ total: 10080, quantity: 1, promoDiscount: 5000, passDiscount: 0 }, null);
  ok("tiền: không giá gói -> suy đơn giá 15.080", m.unitVnd === 15080 && m.discountVnd === 5000 && renderedTotal(m, 1) === 10080);
}
{
  const m = invoiceMoneyFor({ total: 100, quantity: 3, promoDiscount: 0, passDiscount: 0 }, null);
  ok("tiền: tổng lẻ vẫn khớp order.total", renderedTotal(m, 3) === 100, JSON.stringify(m));
}

/* ---------- 3) Nhãn phương thức ---------- */

ok("nhãn: SEPAY -> Chuyển khoản", invoiceMethodLabel("SEPAY") === "Chuyển khoản");
ok("nhãn: BOLTCOIN -> Crypto (USDT)", invoiceMethodLabel("BOLTCOIN") === "Crypto (USDT)");
ok("nhãn: chưa chọn cổng -> —", invoiceMethodLabel(null) === "—" && invoiceMethodLabel(undefined) === "—");

/* ---------- 4) Mô hình sửa tin: plan + claim CAS ---------- */

type Store = { raw: string | null };
const parse = (raw: string | null): Record<string, any> => {
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return {}; }
};
/** Mô phỏng ĐÚNG claimInvoiceSurface: đọc meta -> trạng thái lưu
 *  phải còn đúng fromStatus -> CAS. Nhánh thường ghi status mới;
 *  nhánh sửa chữa (from == to, tin đã bị xoá) ghi placeholder. */
function casClaim(store: Store, surface: InvoiceSurface, fromStatus: string | null, toStatus: InvoiceStatus): boolean {
  const before = store.raw;
  const m = parse(before);
  const st = invoiceSurfaceState(m, surface);
  if (st.status !== fromStatus) return false;
  if (store.raw !== before) return false;
  if (fromStatus === toStatus) {
    if (st.msgId) return false;
    store.raw = JSON.stringify({ ...m, [INVOICE_SURFACE_KEYS[surface].msg]: `PENDING:${Date.now()}:test` });
    return true;
  }
  store.raw = JSON.stringify({ ...m, [INVOICE_SURFACE_KEYS[surface].status]: toStatus });
  return true;
}
function recordMsg(store: Store, surface: InvoiceSurface, msgId: string) {
  const m = parse(store.raw);
  store.raw = JSON.stringify({ ...m, [INVOICE_SURFACE_KEYS[surface].msg]: msgId });
}
/** Một lượt đồng bộ của bot cho một bề mặt, mô phỏng đủ vòng:
 *  plan -> claim -> áp (đăng/sửa) -> ghi messageId. Trả hành động
 *  đã thực hiện: "post" | "edit" | null (im lặng). */
function syncOnce(store: Store, surface: InvoiceSurface, desired: InvoiceStatus, nextMsgId: () => string): "post" | "edit" | null {
  const m = parse(store.raw);
  const plan = planInvoiceSync(m, surface, desired);
  if (plan === "skip") return null;
  const st = invoiceSurfaceState(m, surface);
  if (!casClaim(store, surface, st.status, desired)) return null;
  if (plan === "post") recordMsg(store, surface, nextMsgId());
  return plan;
}

// 4a) Vòng đời đầy đủ của MỘT đơn trên bề mặt ticket.
{
  const store: Store = { raw: null };
  let msgSeq = 0;
  const nextId = () => `m${++msgSeq}`;
  let posts = 0, edits = 0;
  const run = (desired: InvoiceStatus) => {
    const a = syncOnce(store, "ticket", desired, nextId);
    if (a === "post") posts++;
    if (a === "edit") edits++;
    return a;
  };
  // Tạo đơn -> đăng tin đầu tiên (awaiting).
  ok("vòng đời: tạo đơn -> post", run("awaiting") === "post");
  // Poller chạy lại / lưu lại trạng thái -> im lặng.
  ok("vòng đời: chạy lại cùng trạng thái -> im lặng", run("awaiting") === null);
  // Chuyển trạng thái 1: webhook bắn 2 lần -> đúng 1 lần sửa.
  ok("vòng đời: sang success -> edit", run("success") === "edit");
  ok("vòng đời: webhook bắn lại -> im lặng", run("success") === null);
  // Chuyển trạng thái 2 liên tiếp: vẫn sửa chính tin đó.
  ok("vòng đời: sang refunded -> edit tiếp", run("refunded") === "edit");
  const st = invoiceSurfaceState(parse(store.raw), "ticket");
  ok("vòng đời: vẫn ĐÚNG 1 tin (msgId không đổi)", st.msgId === "m1" && posts === 1, `posts=${posts} msgId=${st.msgId}`);
  ok("vòng đời: đúng 2 lần sửa cho 2 lần chuyển", edits === 2, `edits=${edits}`);
  ok("vòng đời: ảnh cuối = trạng thái cuối (refunded)", st.status === "refunded");
  // Tin bị xoá khỏi Discord: bề mặt mất msgId (giữ nguyên status)
  // -> đăng thay thế đúng 1 lần với messageId mới.
  const m2 = parse(store.raw);
  delete m2[INVOICE_SURFACE_KEYS.ticket.msg];
  store.raw = JSON.stringify(m2);
  ok("tin bị xoá: plan = post thay thế", planInvoiceSync(parse(store.raw), "ticket", "refunded") === "post");
  ok("tin bị xoá: đăng thay thế 1 lần", run("refunded") === "post");
  ok("tin bị xoá: sau thay thế -> im lặng", run("refunded") === null);
  ok("tin bị xoá: messageId mới được lưu", invoiceSurfaceState(parse(store.raw), "ticket").msgId === "m2");
}

// 4b) Hai bề mặt độc lập: ticket đã success, DM vẫn awaiting.
{
  const store: Store = { raw: null };
  ok("độc lập: plan ticket lúc trống = post", planInvoiceSync(parse(store.raw), "ticket", "awaiting") === "post");
  recordMsg(store, "ticket", "t1");
  const m = parse(store.raw);
  store.raw = JSON.stringify({ ...m, [INVOICE_SURFACE_KEYS.ticket.status]: "success" });
  ok("độc lập: ticket success -> skip", planInvoiceSync(parse(store.raw), "ticket", "success") === "skip");
  ok("độc lập: DM chưa có tin -> post (không bị ticket chặn)", planInvoiceSync(parse(store.raw), "dm", "success") === "post");
}

// 4c) Hai lượt đồng thời cùng claim một lần chuyển: CAS 1 thắng.
{
  const store: Store = { raw: null };
  recordMsg(store, "dm", "d1");
  const a = casClaim(store, "dm", null, "awaiting");
  const b = casClaim(store, "dm", null, "awaiting");
  ok("đồng thời: đúng 1 claim thắng", a === true && b === false, `${a}/${b}`);
}

// 4d) planInvoiceSync các nhánh cơ bản.
{
  ok("plan: chưa có tin -> post", planInvoiceSync({}, "dm", "awaiting") === "post");
  ok("plan: có tin + đúng trạng thái -> skip",
    planInvoiceSync({ invoiceImgDmMsg: "x", invoiceImgDmStatus: "success" }, "dm", "success") === "skip");
  ok("plan: có tin + khác trạng thái -> edit",
    planInvoiceSync({ invoiceImgDmMsg: "x", invoiceImgDmStatus: "awaiting" }, "dm", "success") === "edit");
  ok("plan: meta rác -> post (không sập)", planInvoiceSync({ invoiceImgDmMsg: 42 }, "dm", "awaiting") === "post");
  // Placeholder claim sửa chữa KHÔNG phải messageId: bề mặt đọc
  // như chưa có tin -> plan post (lượt claim thật chặn placeholder
  // còn tươi ở tầng DB, hết hạn thì giành lại).
  ok("plan: placeholder claim -> coi như chưa có tin",
    invoiceSurfaceState({ invoiceImgDmMsg: `PENDING:${Date.now()}:abc`, invoiceImgDmStatus: "success" }, "dm").msgId === null &&
    planInvoiceSync({ invoiceImgDmMsg: `PENDING:${Date.now()}:abc`, invoiceImgDmStatus: "success" }, "dm", "success") === "post");
}

/* ---------- 5) Mã in lên ảnh + bề mặt khách: CHỈ mã PremiumOrder đã lưu,
 * mã ST-… nội bộ không được lộ (Tín 2026-11-29 13:40 + 13:41 EST) ---------- */
{
  const libSrc = fs.readFileSync("src/lib/invoice-status.ts", "utf8");
  const fnStart = libSrc.indexOf("export async function buildStatusInvoiceInput");
  const fnEnd = libSrc.indexOf("\n}", fnStart);
  const fnBody = fnStart >= 0 ? libSrc.slice(fnStart, fnEnd) : "";
  ok("mã ảnh: buildStatusInvoiceInput dựng được để soi", fnBody.length > 0);
  ok("mã ảnh: hàm dựng input KHÔNG chạm orderNumber (ST không thể lên ảnh)", !fnBody.includes("orderNumber"));
  ok("mã ảnh: mã lấy từ order.code đã lưu", fnBody.includes("order.code"));
}

console.log(`\n== test-invoice-status: ${pass} PASS / ${fail} FAIL ==`);
process.exit(fail ? 1 : 0);

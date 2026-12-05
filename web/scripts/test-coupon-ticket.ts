import "./test-bootstrap";
import sharp from "sharp";
import { renderCouponTicket, couponTicketHash, planCouponBoard } from "../src/lib/coupon-ticket";

let pass = 0, fail = 0;
function ok(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
}

async function main() {
  // Renderer: đúng khổ khuôn 1290x430, giữ nền trong suốt (alpha).
  const buf = await renderCouponTicket({ code: "BNT10", benefitText: "Giảm 10% · HSD 31/12/2026" });
  const meta = await sharp(buf).metadata();
  ok("renderer: PNG 1290x430", meta.width === 1290 && meta.height === 430 && meta.format === "png");
  ok("renderer: có kênh alpha", meta.hasAlpha === true);
  const corner = await sharp(buf).extract({ left: 0, top: 0, width: 8, height: 8 }).raw().toBuffer({ resolveWithObject: true });
  ok("renderer: góc ảnh trong suốt (đã bỏ phông đen)", corner.data[3] === 0, `alpha=${corner.data[3]}`);

  // Mã dài + dòng quyền lợi dài vẫn vẽ được (thu chữ, không vỡ khuôn).
  const long = await renderCouponTicket({
    code: "TET2027-SIEU-GIAM-GIA-DAC-BIET",
    benefitText: "Giảm 250.000đ (tối đa 500.000đ) cho đơn từ 500.000đ · HSD 15/02/2027",
  });
  const lm = await sharp(long).metadata();
  ok("renderer: mã dài vẫn 1290x430", lm.width === 1290 && lm.height === 430 && long.length > 100_000);

  // Hash: đổi bất kỳ trường hiển thị nào cũng đổi hash; giữ nguyên thì giữ.
  const base = { code: "BNT10", type: "PERCENT", value: 10, minOrder: 0, maxDiscount: 0, endsAt: null };
  ok("hash: ổn định", couponTicketHash(base) === couponTicketHash({ ...base }));
  ok("hash: đổi value -> đổi", couponTicketHash(base) !== couponTicketHash({ ...base, value: 20 }));
  ok("hash: đổi hạn -> đổi", couponTicketHash(base) !== couponTicketHash({ ...base, endsAt: new Date("2027-01-01") }));

  // Planner hội tụ board.
  const cur = { "1": { msgId: "m1", hash: "a" }, "2": { msgId: "m2", hash: "b" }, "3": { msgId: "m3", hash: "c" } };
  const plan = planCouponBoard(cur, [
    { id: 1, hash: "a" },       // giữ nguyên
    { id: 2, hash: "b2" },      // đổi -> edit
    { id: 4, hash: "d" },       // mới -> post
    // 3 biến mất -> del
  ]);
  ok("planner: post mã mới", plan.post.length === 1 && plan.post[0] === 4);
  ok("planner: edit mã đổi", plan.edit.length === 1 && plan.edit[0] === 2);
  ok("planner: del mã biến mất", plan.del.length === 1 && plan.del[0] === 3);
  const noop = planCouponBoard(cur, [
    { id: 1, hash: "a" }, { id: 2, hash: "b" }, { id: 3, hash: "c" },
  ]);
  ok("planner: không đổi -> không làm gì", noop.post.length + noop.edit.length + noop.del.length === 0);

  console.log(fail === 0 ? `ALL ${pass} PASS, 0 FAIL` : `${pass} PASS, ${fail} FAIL`);
  if (fail) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });

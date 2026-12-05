import "./test-bootstrap";
/**
 * Test TỔNG QUAN SAO cho mục Đánh giá (Tín lệnh 2026-12-03
 * 06:13): lib listPuniProductFeedback/listPuniRecentFeedback
 * trả kèm stats tính từ Feedback.rating THẬT (chỉ đếm đánh giá
 * CÓ sao; đánh giá rating=NULL không vào thống kê, không bịa),
 * route reviews truyền stats ra JSON, và đường GỬI feedback
 * (submitPuniOrderFeedback) lưu đúng số sao khách chọn để
 * thống kê cập nhật theo.
 *
 * Mở rộng 2026-12-03 (Tín lệnh 14:42): KÊNH ĐÁNH GIÁ BOOST —
 * S13/S23 viết lại theo spec mới (scope boost có kênh thật +
 * form mode product) và S24–S33 kiểm toàn vòng: điểm neo sản
 * phẩm Boost, form neo đơn BST FULFILLED, gửi/chặn trùng/chặn
 * đơn chưa giao, route reviews boost.
 *
 * Fixture dựng trong DB TEST (bảng bot tối thiểu CÓ cột mở rộng
 * rating/productId/imageUrl như DB bot hiện hành), xoá sạch
 * sau khi chạy. Chạy: npx tsx scripts/test-feedback-stats.ts
 */
import { NextRequest } from "next/server";
import { Pool } from "pg";

let pass = 0, fail = 0;
const check = (n: string, c: boolean, x = "") => {
  if (c) { pass++; console.log(`PASS  ${n}${x ? " — " + x : ""}`); }
  else { fail++; console.log(`FAIL  ${n}${x ? " — " + x : ""}`); }
};

const PA = "prod_stats_a", PB = "prod_stats_b";
const U1 = "991122334455667799";

async function main() {
  process.env.PUNI_STORE_DATABASE_URL = process.env.DATABASE_URL;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query(`DROP TABLE IF EXISTS "FeedbackPostJob","Feedback","OrderItem","Order","Variant","Product","DiscordUser" CASCADE`);
  await pool.query(`
    CREATE TABLE "DiscordUser" (id text PRIMARY KEY, username text NOT NULL, "globalName" text, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now());
    CREATE TABLE "Product" (id text PRIMARY KEY, "categoryId" text, name text NOT NULL, slug text UNIQUE, description text, active boolean NOT NULL DEFAULT true, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now());
    CREATE TABLE "Variant" (id text PRIMARY KEY, "productId" text, name text NOT NULL);
    CREATE TABLE "Order" (id text PRIMARY KEY, "userId" text NOT NULL, code text, status text, "totalVnd" bigint DEFAULT 0, "createdAt" timestamptz NOT NULL DEFAULT now());
    CREATE TABLE "OrderItem" (id text PRIMARY KEY, "orderId" text NOT NULL, "variantId" text);
    CREATE TABLE "Feedback" (id text PRIMARY KEY, "orderId" text, "userId" text NOT NULL, content text NOT NULL, "channelId" text, "messageId" text, rating int, "productId" text, "imageUrl" text, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now());
    CREATE TABLE "FeedbackPostJob" (id text PRIMARY KEY, "feedbackId" text NOT NULL, status text NOT NULL, attempts int NOT NULL DEFAULT 0, "nextRetryAt" timestamptz, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now());
  `);
  await pool.query(`INSERT INTO "DiscordUser" (id, username, "globalName") VALUES ($1,'khach_a','Khách A')`, [U1]);
  await pool.query(`INSERT INTO "Product" (id, name) VALUES ($1,'Sản phẩm A'),($2,'Sản phẩm B')`, [PA, PB]);
  await pool.query(`INSERT INTO "Variant" (id, "productId", name) VALUES ('var_a',$1,'Gói A 1 tháng'),('var_b',$2,'Gói B 1 tháng')`, [PA, PB]);
  await pool.query(
    `INSERT INTO "Order" (id, "userId", code, status) VALUES
       ('ord_a1',$1,'PUNI990101','COMPLETED'),('ord_a2',$1,'PUNI990102','COMPLETED'),
       ('ord_a3',$1,'PUNI990103','COMPLETED'),('ord_a4',$1,'PUNI990104','COMPLETED'),
       ('ord_a5',$1,'PUNI990105','COMPLETED'),('ord_a6',$1,'PUNI990106','COMPLETED'),
       ('ord_a7',$1,'PUNI990701','DELIVERED'),('ord_a8',$1,'PUNI990801','DELIVERED'),
       ('ord_b1',$1,'PUNI990201','COMPLETED')`,
    [U1],
  );
  await pool.query(
    `INSERT INTO "OrderItem" (id, "orderId", "variantId") VALUES
       ('oi_a1','ord_a1','var_a'),('oi_a2','ord_a2','var_a'),('oi_a3','ord_a3','var_a'),
       ('oi_a4','ord_a4','var_a'),('oi_a5','ord_a5','var_a'),('oi_a6','ord_a6','var_a'),
       ('oi_a7','ord_a7','var_a'),('oi_a8','ord_a8','var_a'),('oi_b1','ord_b1','var_b')`,
  );
  // A: 5,5,4,3,1 qua đơn + 1 đánh giá NULL (cũ, không sao) +
  // 1 đánh giá gắn thẳng productId (kiểu /feedback) chấm 2 sao.
  await pool.query(
    `INSERT INTO "Feedback" (id, "orderId", "userId", content, rating) VALUES
       ('fb_a1','ord_a1',$1,'A rất tốt',5),('fb_a2','ord_a2',$1,'A ổn định',5),
       ('fb_a3','ord_a3',$1,'A khá',4),('fb_a4','ord_a4',$1,'A tạm được',3),
       ('fb_a5','ord_a5',$1,'A chưa tốt',1),('fb_a6','ord_a6',$1,'Đánh giá cũ không sao',NULL),
       ('fb_b1','ord_b1',$1,'B xuất sắc',5)`,
    [U1],
  );
  await pool.query(
    `INSERT INTO "Feedback" (id, "orderId", "userId", content, rating, "productId") VALUES ('fb_x',NULL,$1,'Đánh giá thẳng sản phẩm A',2,$2)`,
    [U1, PA],
  );

  try {
    const db = await import("../src/lib/puni-store-db");

    const fa = await db.listPuniProductFeedback(PA, 20);
    check("S1 stats A: ratedTotal=6 (NULL không đếm)", fa.stats?.ratedTotal === 6, `ratedTotal=${fa.stats?.ratedTotal}`);
    check("S2 stats A: counts [1,1,1,1,2]", JSON.stringify(fa.stats?.counts) === "[1,1,1,1,2]", JSON.stringify(fa.stats?.counts));
    check("S3 stats A: average=3.3 (20/6 làm tròn 1 số)", fa.stats?.average === 3.3, `avg=${fa.stats?.average}`);
    check("S4 A: total vẫn đếm cả đánh giá không sao (=7)", fa.total === 7, `total=${fa.total}`);

    const fb = await db.listPuniProductFeedback(PB, 20);
    check("S5 stats B: ratedTotal=1, avg=5, counts [0,0,0,0,1]",
      fb.stats?.ratedTotal === 1 && fb.stats?.average === 5 && JSON.stringify(fb.stats?.counts) === "[0,0,0,0,1]",
      JSON.stringify(fb.stats));

    const gen = await db.listPuniRecentFeedback(20);
    check("S6 stats pool chung: ratedTotal=7, counts [1,1,1,1,3], avg=3.6",
      gen.stats?.ratedTotal === 7 && JSON.stringify(gen.stats?.counts) === "[1,1,1,1,3]" && gen.stats?.average === 3.6,
      JSON.stringify(gen.stats));

    // Gửi feedback mới 4 sao cho đơn ord_a7 -> đọc lại đúng sao
    // đã lưu + thống kê A cập nhật (4★: 1->2, ratedTotal 6->7,
    // avg 24/7 -> 3.4).
    const sub = await db.submitPuniOrderFeedback(U1, "PUNI990701", {
      content: "Hài lòng, giao nhanh", rating: 4, productId: PA, imageUrl: "https://example.com/anh.png",
    });
    check("S7 gửi feedback 4 sao: extrasSaved + feedback.rating=4 + ảnh lưu đúng",
      sub.already === false && sub.extrasSaved === true && sub.feedback.rating === 4 && sub.feedback.imageUrl === "https://example.com/anh.png",
      JSON.stringify(sub.feedback));
    const fa2 = await db.listPuniProductFeedback(PA, 20);
    check("S8 stats A sau gửi: ratedTotal=7, counts [1,1,1,2,2], avg=3.4",
      fa2.stats?.ratedTotal === 7 && JSON.stringify(fa2.stats?.counts) === "[1,1,1,2,2]" && fa2.stats?.average === 3.4,
      JSON.stringify(fa2.stats));

    // Không chọn sao / sao ngoài 1–5 -> server chặn, không ghi.
    let threwNoStar = false;
    try { await db.submitPuniOrderFeedback(U1, "PUNI990801", { content: "Chưa chọn sao", productId: PA }); } catch { threwNoStar = true; }
    check("S9 gửi thiếu sao: bị chặn", threwNoStar);
    let threwBadStar = false;
    try { await db.submitPuniOrderFeedback(U1, "PUNI990801", { content: "Sao lố", rating: 7, productId: PA }); } catch { threwBadStar = true; }
    check("S10 gửi 7 sao: bị chặn", threwBadStar);
    const fa3 = await db.listPuniProductFeedback(PA, 20);
    check("S11 stats A không đổi sau 2 lần gửi lỗi", fa3.stats?.ratedTotal === 7, `ratedTotal=${fa3.stats?.ratedTotal}`);

    // Route reviews: stats truyền ra JSON nguyên vẹn.
    const { getSettings } = await import("../src/lib/settings");
    const { signActivityToken } = await import("../src/lib/discord-activity");
    const s = await getSettings();
    const keyMat = `${process.env.APP_ENC_KEY || ""}|${s.discord_dash_oauth_secret || ""}`;
    const webTok = signActivityToken({ id: U1, name: "khach_a", tgt: "user", via: "web" }, keyMat);
    const reviews = await import("../src/app/api/activity/user/shop/reviews/route");
    const rA = await reviews.GET(new NextRequest(`https://punistore.com/api/activity/user/shop/reviews?scope=product&productId=${PA}`, { headers: { authorization: `Bearer ${webTok}` } }));
    const jA = await rA.json();
    check("S12 route reviews: 200 + stats khớp lib",
      rA.status === 200 && jA.stats?.ratedTotal === 7 && jA.stats?.average === 3.4 && JSON.stringify(jA.stats?.counts) === "[1,1,1,2,2]",
      `status=${rA.status} stats=${JSON.stringify(jA.stats)}`);
    const rBoost = await reviews.GET(new NextRequest("https://punistore.com/api/activity/user/shop/reviews?scope=boost", { headers: { authorization: `Bearer ${webTok}` } }));
    const jBoost = await rBoost.json();
    check("S13 route reviews scope=boost: kênh boost thật, chưa có đánh giá -> total=0 + stats rỗng (không bịa)",
      rBoost.status === 200 && jBoost.total === 0 && (jBoost.stats === null || jBoost.stats?.ratedTotal === 0),
      JSON.stringify({ total: jBoost.total, stats: jBoost.stats }));

    // FORM ĐÁNH GIÁ Ở TRANG CHI TIẾT (Tín lệnh 2026-12-03
    // 06:31 — form luôn hiện, getPuniProductReviewForm quyết
    // định trạng thái gửi theo luật neo đơn). Fixture thêm:
    // khách B có đơn B chưa dùng (ord_b2) + đơn gộp A+B đã
    // dùng feedback cho B (ord_m1, productId=PB).
    const U2 = "991122334455667800";
    await pool.query(`INSERT INTO "DiscordUser" (id, username, "globalName") VALUES ($1,'khach_b','Khách B')`, [U2]);
    await pool.query(
      `INSERT INTO "Order" (id, "userId", code, status) VALUES
         ('ord_b2',$1,'PUNI990202','DELIVERED'),
         ('ord_m1',$1,'PUNI990301','COMPLETED')`,
      [U2],
    );
    await pool.query(
      `INSERT INTO "OrderItem" (id, "orderId", "variantId") VALUES
         ('oi_b2','ord_b2','var_b'),('oi_m1a','ord_m1','var_a'),('oi_m1b','ord_m1','var_b')`,
    );
    await pool.query(
      `INSERT INTO "Feedback" (id, "orderId", "userId", content, rating, "productId") VALUES ('fb_m1','ord_m1',$1,'B qua đơn gộp',4,$2)`,
      [U2, PB],
    );

    const fCanB = await db.getPuniProductReviewForm(U2, PB);
    check("S14 form B/khách B: can_review neo ord_b2 (còn đơn chưa dùng, dù đã review B ở đơn gộp)",
      fCanB.state === "can_review" && fCanB.orderCode === "PUNI990202", JSON.stringify(fCanB));
    const fUsedA = await db.getPuniProductReviewForm(U2, PA);
    check("S15 form A/khách B: order_used (đơn gộp đã dùng feedback cho B)",
      fUsedA.state === "order_used" && fUsedA.orderCode === null, JSON.stringify(fUsedA));
    const fCanA = await db.getPuniProductReviewForm(U1, PA);
    check("S16 form A/khách A: can_review neo ord_a8 (DELIVERED chưa dùng)",
      fCanA.state === "can_review" && fCanA.orderCode === "PUNI990801", JSON.stringify(fCanA));
    const fDoneB = await db.getPuniProductReviewForm(U1, PB);
    check("S17 form B/khách A: already_reviewed (feedback cũ không productId trên đơn chỉ chứa B, 5 sao)",
      fDoneB.state === "already_reviewed" && fDoneB.ownReview?.rating === 5, JSON.stringify(fDoneB));
    const fNone = await db.getPuniProductReviewForm("880011223344556677", PA);
    check("S18 form A/khách lạ: no_order", fNone.state === "no_order" && fNone.orderCode === null, JSON.stringify(fNone));

    // Gửi thật qua đơn neo của form -> hết neo -> already_reviewed.
    const sub2 = await db.submitPuniOrderFeedback(U2, "PUNI990202", { content: "B ngon, giao nhanh", rating: 5, productId: PB });
    check("S19 gửi qua đơn neo ord_b2: thành công 5 sao", sub2.already === false && sub2.feedback.rating === 5, JSON.stringify(sub2.feedback));
    const fAfter = await db.getPuniProductReviewForm(U2, PB);
    check("S20 form B/khách B sau gửi: already_reviewed", fAfter.state === "already_reviewed" && fAfter.ownReview?.rating === 5, JSON.stringify(fAfter));

    // Route reviews: form truyền ra JSON cho cả 3 scope.
    const rA2 = await reviews.GET(new NextRequest(`https://punistore.com/api/activity/user/shop/reviews?scope=product&productId=${PA}`, { headers: { authorization: `Bearer ${webTok}` } }));
    const jA2 = await rA2.json();
    check("S21 route reviews product: form mode=product + can_review + neo PUNI990801",
      rA2.status === 200 && jA2.form?.mode === "product" && jA2.form?.state === "can_review" && jA2.form?.orderCode === "PUNI990801",
      JSON.stringify(jA2.form));
    const rGen = await reviews.GET(new NextRequest("https://punistore.com/api/activity/user/shop/reviews?scope=general", { headers: { authorization: `Bearer ${webTok}` } }));
    const jGen = await rGen.json();
    check("S22 route reviews general: form mode=general + choices mảng",
      rGen.status === 200 && jGen.form?.mode === "general" && Array.isArray(jGen.form?.choices), JSON.stringify(jGen.form));
    check("S23 route reviews boost: form mode=product + productId sản phẩm Boost + no_order (khách chưa có đơn boost đã giao)",
      jBoost.form?.mode === "product" && typeof jBoost.form?.productId === "string" && jBoost.form?.state === "no_order",
      JSON.stringify(jBoost.form));

    // KÊNH ĐÁNH GIÁ BOOST (Tín lệnh 2026-12-03 14:42): sản phẩm
    // Boost duy nhất có kênh riêng — form neo đơn BST FULFILLED
    // của chính khách (bảng PuniBoostOrder/PuniBoostReview phía
    // web trong CÙNG DB test), nội dung ghi vào Feedback chung
    // gắn productId của sản phẩm Boost (hàng neo active=false).
    const { prisma } = await import("../src/lib/db");
    const markerId = await db.getPuniBoostFeedbackProductId();
    check("S24 điểm neo sản phẩm Boost: tạo được id", !!markerId, `id=${markerId}`);
    const markerRow = markerId
      ? (await pool.query(`SELECT active, name FROM "Product" WHERE id=$1`, [markerId])).rows[0]
      : null;
    check("S25 điểm neo: tên 'Boost Discord' + active=false (không lộ ra lưới shop)",
      !!markerRow && markerRow.active === false && markerRow.name === "Boost Discord", JSON.stringify(markerRow));
    const pkgT = await prisma.puniBoostPackage.create({
      data: { name: "10 Boost · 1 tháng", boosts: 10, months: 1, priceVnd: 73000, active: true, sort: 99 },
    });
    const ordT = await prisma.puniBoostOrder.create({
      data: {
        code: "TMP-TEST", discordId: U1, username: "khach_a", packageId: pkgT.id, packageName: pkgT.name,
        boosts: 10, months: 1, priceVnd: 73000, invite: "https://discord.gg/test",
        payMethod: "SEPAY", status: "FULFILLED", fulfilledAt: new Date(),
      },
    });
    const bstCode = `BST${100000 + ordT.id}`;
    await prisma.puniBoostOrder.update({ where: { id: ordT.id }, data: { code: bstCode } });
    try {
      const bf0 = await db.getPuniBoostReviewForm(U1);
      check("S26 form boost: can_review neo đúng đơn BST đã giao",
        bf0.state === "can_review" && bf0.orderCode === bstCode, JSON.stringify(bf0));
      const bsub = await db.submitPuniBoostFeedback(U1, bstCode, { content: "Boost nhanh, server lên cấp vù vù", rating: 5 });
      check("S27 gửi đánh giá boost: lưu 5 sao + extrasSaved",
        bsub.already === false && bsub.feedback.rating === 5 && bsub.extrasSaved === true, JSON.stringify(bsub.feedback));
      const blist = await db.listPuniBoostFeedback(20);
      check("S28 kênh boost: total=1, stats 5 sao, hiện tên 'Boost Discord'",
        blist.total === 1 && blist.stats?.ratedTotal === 1 && blist.stats?.average === 5 && blist.items[0]?.productName === "Boost Discord",
        JSON.stringify({ total: blist.total, stats: blist.stats, name: blist.items[0]?.productName }));
      const bsub2 = await db.submitPuniBoostFeedback(U1, bstCode, { content: "Gửi trùng nè", rating: 1 });
      check("S29 gửi trùng cùng đơn boost: already=true, giữ đánh giá cũ 5 sao",
        bsub2.already === true && bsub2.feedback.rating === 5, JSON.stringify(bsub2.feedback));
      const blist2 = await db.listPuniBoostFeedback(20);
      check("S30 kênh boost sau gửi trùng: vẫn total=1", blist2.total === 1, `total=${blist2.total}`);
      const bf1 = await db.getPuniBoostReviewForm(U1);
      check("S31 form boost sau gửi: already_reviewed 5 sao",
        bf1.state === "already_reviewed" && bf1.ownReview?.rating === 5, JSON.stringify(bf1));
      const rB2 = await reviews.GET(new NextRequest("https://punistore.com/api/activity/user/shop/reviews?scope=boost", { headers: { authorization: `Bearer ${webTok}` } }));
      const jB2 = await rB2.json();
      check("S32 route reviews boost sau gửi: total=1 + form productId khớp điểm neo + already_reviewed",
        rB2.status === 200 && jB2.total === 1 && jB2.form?.mode === "product" && jB2.form?.productId === markerId && jB2.form?.state === "already_reviewed",
        JSON.stringify({ total: jB2.total, form: jB2.form }));
      const ordP = await prisma.puniBoostOrder.create({
        data: {
          code: "TMP-TEST2", discordId: U1, username: "khach_a", packageId: pkgT.id, packageName: pkgT.name,
          boosts: 10, months: 1, priceVnd: 73000, invite: "https://discord.gg/test",
          payMethod: "SEPAY", status: "AWAITING_PAYMENT",
        },
      });
      const bstCode2 = `BST${100000 + ordP.id}`;
      await prisma.puniBoostOrder.update({ where: { id: ordP.id }, data: { code: bstCode2 } });
      let threwUnpaid = false;
      try { await db.submitPuniBoostFeedback(U1, bstCode2, { content: "Chưa giao mà đòi đánh giá", rating: 5 }); } catch { threwUnpaid = true; }
      check("S33 đơn boost CHƯA giao: bị chặn gửi đánh giá", threwUnpaid);
      await prisma.puniBoostOrder.delete({ where: { id: ordP.id } });
    } finally {
      await prisma.puniBoostReview.deleteMany({ where: { discordId: U1 } });
      await prisma.puniBoostOrder.deleteMany({ where: { id: ordT.id } });
      await prisma.puniBoostPackage.delete({ where: { id: pkgT.id } });
    }
  } finally {
    await pool.query(`DROP TABLE IF EXISTS "FeedbackPostJob","Feedback","OrderItem","Order","Variant","Product","DiscordUser" CASCADE`);
    await pool.end();
  }

  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });

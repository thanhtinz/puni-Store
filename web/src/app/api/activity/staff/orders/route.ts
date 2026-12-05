import { NextRequest, NextResponse } from "next/server";
import { createPuniStaffOrderJob, listPuniOrdersForStaff } from "@/lib/puni-store-db";
import { createActivityBoostOrder, createActivityDecorOrder } from "@/lib/activity-admin";
import { getPuniDiscordIdentity } from "@/lib/puni-discord-user";
import { readStaffJsonBody, requireActivityStaff } from "../_guard";
import { puniStaffError, puniStaffNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/** GET ?status=&q=&page=: danh sách đơn cho staff (lọc trạng thái +
 *  tìm mã đơn/username/userId + phân trang — listPuniOrdersForStaff). */
export async function GET(req: NextRequest) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  try {
    const sp = req.nextUrl.searchParams;
    const r = await listPuniOrdersForStaff({
      status: sp.get("status"),
      q: sp.get("q") || "",
      page: parseInt(sp.get("page") || "1", 10) || 1,
      pageSize: 20,
    });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return puniStaffError(e);
  }
}

/** POST {customerDiscordId, productId?, variantId, quantity,
 *  couponCode?}: validate ở lib rồi INSERT 1 StaffOrderJob PENDING
 *  — poller bot nhặt job tạo đơn thật (lõi /taodon) và ghi kết quả
 *  về job. Staff tạo job được lấy TỪ PHIÊN (staffDiscordId + tên
 *  từ identity), client không gửi được danh tính staff. productId
 *  có gửi kèm thì lib kiểm gói thuộc đúng sản phẩm (không tin
 *  client chỉ khoá ô gói theo sản phẩm ở giao diện). */
export async function POST(req: NextRequest) {
  const gate = await requireActivityStaff(req);
  if (!gate.ok) return gate.res;
  const body = await readStaffJsonBody(req);
  if (!body) return NextResponse.json({ ok: false, error: "Body không hợp lệ." }, { status: 400 });
  const identity = await getPuniDiscordIdentity(gate.staff.discordId).catch(() => null);
  const staffName = identity?.globalName || identity?.username || gate.staff.username;
  // Loại đơn TRANG TRÍ DISCORD (Tín lệnh 2026-11-30 22:33 — tạo
  // đơn chia 2 loại): hàng Trang trí nằm ở kho web, bot không có
  // dữ liệu này nên KHÔNG đi đường job của bot — tạo thẳng qua
  // lõi dùng chung với form admin (createActivityDecorOrder,
  // server kiểm bộ sưu tập ↔ sản phẩm ↔ gói fail-closed), actor
  // audit là nhân viên mang phiên. Trả mã đơn ngay, không poll.
  if (String(body.kind ?? "") === "decor") {
    const r = await createActivityDecorOrder(
      { discordId: gate.staff.discordId, username: staffName, isSuper: false },
      {
        discordId: body.customerDiscordId,
        discordName: body.customerName,
        collectionId: body.collectionId,
        productId: body.productId,
        variantId: body.variantId,
        qty: body.quantity,
      },
    );
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true, decor: true, orderCode: r.data.code, total: r.data.total, status: r.data.status });
  }
  // Loại đơn BOOST (Tín lệnh 2026-12-03 19:31): đơn BST do máy
  // tạo đơn boost của WEB giữ (bảng PuniBoostOrder ở DB web,
  // bot không có đường tạo BST) — tạo thẳng qua lõi dùng chung
  // với form admin (createActivityBoostOrder: gói từ bảng gói
  // thật, invite validate ở lõi, đơn chờ thanh toán để khách
  // trả ở trang checkout như đơn boost tự mua). Trả mã đơn
  // ngay, không poll job.
  if (String(body.kind ?? "") === "boost") {
    const r = await createActivityBoostOrder(
      { discordId: gate.staff.discordId, username: staffName, isSuper: false },
      {
        discordId: body.customerDiscordId,
        discordName: body.customerName,
        packageId: body.packageId,
        invite: body.invite,
      },
    );
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true, boost: true, orderCode: r.data.code, total: r.data.total, status: r.data.status });
  }
  const nc = puniStaffNotConfigured();
  if (nc) return nc;
  try {
    const r = await createPuniStaffOrderJob({
      staffDiscordId: gate.staff.discordId,
      staffName,
      customerDiscordId: body.customerDiscordId,
      productId: body.productId,
      variantId: body.variantId,
      quantity: body.quantity,
      couponCode: body.couponCode,
    });
    return NextResponse.json({ ok: true, jobId: r.jobId });
  } catch (e) {
    return puniStaffError(e);
  }
}

import { NextResponse } from "next/server";
import { getFxSnapshot } from "@/lib/fx";

export const dynamic = "force-dynamic";

/** GET /api/fx — snapshot tỉ giá hiện hành (dữ liệu CÔNG KHAI từ
 *  open.er-api.com, không có gì bí mật): { base, rates, fetchedAt,
 *  stale }. Chưa từng lấy được -> 503 { ok:false } để client biết
 *  mà lùi về giá VNĐ gốc. */
export async function GET() {
  const snap = await getFxSnapshot().catch(() => null);
  if (!snap) {
    return NextResponse.json({ ok: false, error: "fx_unavailable" }, { status: 503 });
  }
  return NextResponse.json({
    ok: true,
    base: snap.base,
    rates: snap.rates,
    fetchedAt: snap.fetchedAt,
    stale: snap.stale,
  });
}

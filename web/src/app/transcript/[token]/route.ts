import { NextResponse } from "next/server";
import { readTranscriptByToken } from "../../../lib/ticket-transcript";

/**
 * Xem TRANSCRIPT TICKET online bằng token (Tín lệnh 2026-11-29, mẫu
 * Tickets v2 "View Online Transcript"): link chỉ sống trong DM đóng
 * ticket gửi người mở + kênh log đóng. Token 32 byte ngẫu nhiên, DB
 * chỉ lưu sha256 — token sai/hết retention/file bị sửa đều trả 404
 * (không lộ lý do, không liệt kê). KHÔNG có đường xem transcript nào
 * khác không token: file vẫn nằm ở storage private trên VPS.
 */
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await readTranscriptByToken(String(token || "")).catch(() => null);
  if (!found) return new NextResponse("Not Found", { status: 404 });
  return new NextResponse(found.html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

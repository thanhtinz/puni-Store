import type { NextRequest } from "next/server";
import { handleMcpPost, handleMcpGet } from "@/lib/mcp-server";

export const dynamic = "force-dynamic";

// Link "Kết nối với AI" của khách có dạng /api/mcp/<token>:
// token nằm ngay trong đường dẫn — khách dán link vào AI là dùng được,
// không cần đặt header. Mọi xử lý dùng chung ở src/lib/mcp-server.ts.
export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  return handleMcpPost(req, (await ctx.params).token);
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  return handleMcpGet(req, (await ctx.params).token);
}

import type { NextRequest } from "next/server";
import { handleMcpPost, handleMcpGet } from "@/lib/mcp-server";

export const dynamic = "force-dynamic";

// MCP cho khách: POST JSON-RPC tại /api/mcp (key qua header hoặc ?key=).
// Toàn bộ logic nằm ở src/lib/mcp-server.ts (route không export hàm lạ).
export async function POST(req: NextRequest) {
  return handleMcpPost(req);
}

export async function GET(req: NextRequest) {
  return handleMcpGet(req);
}

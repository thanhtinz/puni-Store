import { NextRequest, NextResponse } from "next/server";
import { getPuniSupportConfig, savePuniSupportConfig } from "@/lib/puni-store-db";
import { requireActivityAdmin, readJsonBody } from "../../_guard";
import { puniError, puniNotConfigured } from "../_shared";

export const dynamic = "force-dynamic";

/**
 * Cấu hình GÓP Ý & CHAT AI của bot (Tín lệnh 2026-11-30):
 *  GET  — cấu hình hiện tại (API key chỉ trả hasApiKey, KHÔNG trả key).
 *  POST — lưu {feedbackChannelId, aiChat:{enabled, model,
 *         systemPrompt, apiKey?}}; apiKey trống = giữ key đã lưu,
 *         key mới được mã hoá trong lib trước khi ghi Setting.
 */
export async function GET(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  try {
    const config = await getPuniSupportConfig();
    return NextResponse.json({ ok: true, config });
  } catch (e) {
    return puniError(e);
  }
}

export async function POST(req: NextRequest) {
  const gate = await requireActivityAdmin(req);
  if (!gate.ok) return gate.res;
  const nc = puniNotConfigured();
  if (nc) return nc;
  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 });
  try {
    const config = await savePuniSupportConfig(body);
    return NextResponse.json({ ok: true, config });
  } catch (e) {
    return puniError(e);
  }
}

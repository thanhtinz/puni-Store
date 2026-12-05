import { NextResponse } from "next/server";
import { getStudioSession } from "@/lib/studio-dash";
import { listDesigns, listTemplates } from "@/lib/studio-store";
import { makeBackup } from "@/lib/studio";

export const dynamic = "force-dynamic";

/** Export backup JSON (schema_version) — CHỈ designs + templates,
 *  tuyệt đối không kèm webhook URL/secret. */
export async function GET() {
  const session = await getStudioSession();
  if (!session) return NextResponse.json({ ok: false, error: "Chưa đăng nhập." }, { status: 401 });
  const [designs, templates] = await Promise.all([listDesigns(session.discordId), listTemplates(session.discordId)]);
  const backup = makeBackup(
    designs.map((d) => ({ title: d.title, payload: d.payload })),
    templates.map((t) => ({ name: t.name, description: t.description, tags: t.tags, payload: t.payload })),
  );
  return new NextResponse(JSON.stringify(backup, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="message-studio-backup-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}

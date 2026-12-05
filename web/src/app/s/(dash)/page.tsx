import { requireStudioSession } from "@/lib/studio-dash";
import { getDesign, listWebhooks } from "@/lib/studio-store";
import StudioEditor from "./editor";

export const dynamic = "force-dynamic";

/** Màn Studio (trọng tâm của Message Studio): editor trực quan + JSON
 *  hai chiều + xem trước phong cách Discord + gửi qua webhook đã lưu.
 *  Mở thiết kế có sẵn qua ?design=<id>; không có = bản nháp mới. */
export default async function StudioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireStudioSession();
  const sp = await searchParams;
  const designIdRaw = Array.isArray(sp.design) ? sp.design[0] : sp.design;
  const designId = designIdRaw ? Number(designIdRaw) : NaN;
  const [design, webhooks] = await Promise.all([
    Number.isInteger(designId) ? getDesign(session.discordId, designId) : Promise.resolve(null),
    listWebhooks(session.discordId),
  ]);
  return (
    <StudioEditor
      initialDesignId={design?.id ?? null}
      initialTitle={design?.title ?? ""}
      initialPayload={design?.payload ?? { messages: [{ content: "", embeds: [], components: [], allowed_mentions: { parse: [] } }] }}
      webhooks={webhooks.map((w) => ({ id: w.id, name: w.name, channelName: w.channelName, channelId: w.channelId, avatar: w.avatar, status: w.status }))}
    />
  );
}

/* PROBE TẠM: kiểm tra key Gemini trong settings production có sinh được ảnh
 * bìa không. KHÔNG in key — chỉ in metadata + kết quả từng model. */
import net from "node:net";
(net as any).setDefaultAutoSelectFamily?.(false);
import fs from "node:fs";
import { getSettings } from "../src/lib/settings";

async function tryGeminiImage(key: string, model: string, prompt: string): Promise<{ ok: boolean; info: string; buf?: Buffer; mime?: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "16:9" } },
      }),
    });
    const j: any = await r.json().catch(() => null);
    if (!r.ok) return { ok: false, info: `HTTP ${r.status}: ${j?.error?.message || "?"}` };
    const parts = j?.candidates?.[0]?.content?.parts || [];
    for (const p of parts) {
      if (p?.inlineData?.data) {
        return { ok: true, info: `parts=${parts.length}`, buf: Buffer.from(p.inlineData.data, "base64"), mime: p.inlineData.mimeType || "image/png" };
      }
    }
    return { ok: false, info: `200 nhưng không có inlineData (parts: ${parts.map((p: any) => Object.keys(p).join("+")).join(",")})` };
  } catch (e: any) {
    return { ok: false, info: `EXC ${e?.name || ""} ${e?.message || e}` };
  }
}

async function tryImagen(key: string, model: string, prompt: string): Promise<{ ok: boolean; info: string; buf?: Buffer; mime?: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:predict`;
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({ instances: [{ prompt }], parameters: { sampleCount: 1, aspectRatio: "16:9" } }),
    });
    const j: any = await r.json().catch(() => null);
    if (!r.ok) return { ok: false, info: `HTTP ${r.status}: ${j?.error?.message || "?"}` };
    const b64 = j?.predictions?.[0]?.bytesBase64Encoded;
    if (b64) return { ok: true, info: "predictions=1", buf: Buffer.from(b64, "base64"), mime: j?.predictions?.[0]?.mimeType || "image/png" };
    return { ok: false, info: "200 nhưng không có bytesBase64Encoded" };
  } catch (e: any) {
    return { ok: false, info: `EXC ${e?.name || ""} ${e?.message || e}` };
  }
}

async function main() {
  const s = await getSettings();
  const meta = {
    ai_enabled: s.ai_enabled, ai_provider: s.ai_provider, ai_model: s.ai_model, ai_base_url: s.ai_base_url,
    ai_api_key_len: (s.ai_api_key || "").length,
    discord_chat_ai_enabled: s.discord_chat_ai_enabled, discord_chat_ai_model: s.discord_chat_ai_model,
    discord_chat_ai_base_url: s.discord_chat_ai_base_url, discord_chat_ai_api_key_len: (s.discord_chat_ai_api_key || "").length,
  };
  console.log("SETTINGS:", JSON.stringify(meta));

  const prompt = "Modern digital product cover banner for 'CapCut Pro' video editing premium account shop, wide 16:9 banner, vibrant royal blue gradient background (#2563EB), sleek smartphone mockup with video editing timeline interface, play button, clean professional e-commerce cover art, bold text 'CapCut Pro' spelled exactly C-a-p-C-u-t P-r-o, no watermark";
  const candidates: { label: string; key: string }[] = [];
  if ((s.discord_chat_ai_api_key || "").trim()) candidates.push({ label: "discord_chat_ai_api_key", key: s.discord_chat_ai_api_key.trim() });
  if ((s.ai_api_key || "").trim() && s.ai_api_key.trim() !== (s.discord_chat_ai_api_key || "").trim()) candidates.push({ label: "ai_api_key", key: s.ai_api_key.trim() });

  fs.mkdirSync("/root/imgtest", { recursive: true });
  for (const c of candidates) {
    console.log(`\n== KEY ${c.label} (len ${c.key.length}) ==`);
    for (const m of ["gemini-2.5-flash-image", "gemini-2.0-flash-preview-image-generation", "gemini-2.5-flash-image-preview"]) {
      const t = Date.now();
      const res = await tryGeminiImage(c.key, m, prompt);
      console.log(`  ${m}: ${res.ok ? "OK" : "FAIL"} ${res.info} (${Date.now() - t}ms)`);
      if (res.ok && res.buf) {
        const p = `/root/imgtest/cover-${c.label}-${m}.png`;
        fs.writeFileSync(p, res.buf);
        console.log(`  SAVED ${p} bytes=${res.buf.length} mime=${res.mime}`);
        process.exit(0);
      }
    }
    for (const m of ["imagen-4.0-generate-001", "imagen-3.0-generate-002"]) {
      const t = Date.now();
      const res = await tryImagen(c.key, m, prompt);
      console.log(`  ${m}: ${res.ok ? "OK" : "FAIL"} ${res.info} (${Date.now() - t}ms)`);
      if (res.ok && res.buf) {
        const p = `/root/imgtest/cover-${c.label}-${m}.png`;
        fs.writeFileSync(p, res.buf);
        console.log(`  SAVED ${p} bytes=${res.buf.length} mime=${res.mime}`);
        process.exit(0);
      }
    }
  }
  console.log("\nNO_IMAGE_MODEL_WORKED");
  process.exit(2);
}
main().catch((e) => { console.error("FATAL", e); process.exit(1); });

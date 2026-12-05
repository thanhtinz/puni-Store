import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

/* Dịch VI → EN cho các ô nội dung tiếng Anh trong admin (lệnh Tín
   2026-11-14): nút "Dịch tự động sang tiếng Anh" ở form sản phẩm/gói gọi
   vào đây. Chỉ ADMIN (khớp requireAdmin của các action lưu sản phẩm).
   Máy chủ gọi endpoint dịch công khai của Google (không cần khoá) để
   tránh CORS phía trình duyệt; thẻ HTML trong nội dung giàu được giữ
   nguyên (đã kiểm chứng với <p>/<b>). */
export const dynamic = "force-dynamic";

async function translateChunk(chunk: string): Promise<string> {
  const body = new URLSearchParams({ client: "gtx", sl: "vi", tl: "en", dt: "t", q: chunk });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch("https://translate.googleapis.com/translate_a/single", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error(`translate http ${r.status}`);
    const data: unknown = await r.json();
    const segs = Array.isArray((data as unknown[])?.[0]) ? ((data as unknown[])[0] as unknown[]) : [];
    return segs.map((s) => (Array.isArray(s) ? String(s[0] ?? "") : "")).join("");
  } finally {
    clearTimeout(timer);
  }
}

async function translateOne(text: string): Promise<string> {
  // Chia văn bản dài tại biên đoạn </p> (hoặc xuống dòng) để mỗi lần gọi
  // không quá ~4000 ký tự — endpoint dịch có giới hạn độ dài mỗi yêu cầu.
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > 4000) {
    let cut = rest.lastIndexOf("</p>", 4000);
    if (cut >= 1000) cut += 4;
    else {
      cut = rest.lastIndexOf("\n", 4000);
      if (cut >= 1000) cut += 1;
      else cut = 4000;
    }
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) chunks.push(rest);
  let out = "";
  for (const c of chunks) out += await translateChunk(c);
  return out;
}

export async function POST(req: NextRequest) {
  const me = await getCurrentUser();
  if (!me || me.role !== "ADMIN") {
    return NextResponse.json({ ok: false, error: "Chỉ quản trị viên mới dùng được tính năng dịch." }, { status: 403 });
  }
  const body = await req.json().catch(() => null);
  const texts = Array.isArray(body?.texts) ? body.texts.map((x: unknown) => String(x ?? "")) : null;
  if (!texts || texts.length === 0 || texts.length > 12) {
    return NextResponse.json({ ok: false, error: "Dữ liệu không hợp lệ." }, { status: 400 });
  }
  const total = texts.reduce((a: number, t: string) => a + t.length, 0);
  if (texts.some((t: string) => t.length > 20000) || total > 60000) {
    return NextResponse.json({ ok: false, error: "Nội dung quá dài để dịch một lần." }, { status: 400 });
  }
  try {
    const translations: string[] = [];
    for (const t of texts) translations.push(t.trim() ? await translateOne(t) : "");
    return NextResponse.json({ ok: true, translations });
  } catch {
    return NextResponse.json({ ok: false, error: "Không gọi được dịch vụ dịch, thử lại sau." }, { status: 502 });
  }
}

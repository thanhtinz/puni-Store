"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { btnGhost, btnPrimary, inputCls, labelCls } from "../ui";
import { FormChannelSelect } from "@/components/discord-selects";
import type { GuildDirectory } from "@/lib/discord-directory";
import { saveStickyAction } from "./actions";

export interface StickyFormInitial {
  channelId: string;
  kind: "message" | "embed";
  content: string;
  embedTitle: string;
  embedColor: string;
  embedDescription: string;
  embedImage: string;
  embedFooter: string;
}

/** Form tạo/sửa sticky: trường CHUNG (kênh + thể loại) luôn hiện;
 *  trường RIÊNG chỉ hiện theo thể loại đang chọn — chọn "Tin nhắn
 *  thường" chỉ thấy khung nội dung, chọn "Embed" chỉ thấy bộ trường
 *  embed. Mọi ô đều là state có kiểm soát nên chuyển loại qua lại
 *  KHÔNG mất dữ liệu đã gõ của loại kia; khi lưu, action chỉ ghi
 *  phần của loại đang chọn và giữ nguyên phần còn lại trong setting. */
export function StickyForm({ initial, editing, dir }: { initial: StickyFormInitial; editing: boolean; dir: GuildDirectory }) {
  const [kind, setKind] = useState<"message" | "embed">(initial.kind);
  const [content, setContent] = useState(initial.content);
  const [embed, setEmbed] = useState({
    title: initial.embedTitle,
    color: initial.embedColor,
    description: initial.embedDescription,
    image: initial.embedImage,
    footer: initial.embedFooter,
  });
  const setE = (patch: Partial<typeof embed>) => setEmbed((e) => ({ ...e, ...patch }));
  /* Ảnh embed: TẢI LÊN qua /api/dash/upload (Tín lệnh 2026-12-01
   * 23:03 — không bắt dán link); URL trả về điền vào state như cũ. */
  const imgRef = useRef<HTMLInputElement>(null);
  const [imgBusy, setImgBusy] = useState(false);
  const uploadImg = async (file: File) => {
    setImgBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch("/api/dash/upload", { method: "POST", body: fd });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) setE({ image: String(data.url) });
    } catch { /* giữ nguyên ảnh cũ khi tải lỗi */ }
    setImgBusy(false);
  };

  return (
    <form action={saveStickyAction} className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor="channel_id">Kênh</label>
          <FormChannelSelect id="channel_id" name="channel_id" dir={dir} defaultValue={initial.channelId} disabled={editing} className={inputCls} required emptyLabel="— Chọn kênh —" />
        </div>
        <div>
          <label className={labelCls} htmlFor="kind">Thể loại</label>
          <select
            id="kind"
            name="kind"
            value={kind}
            onChange={(e) => setKind(e.target.value === "embed" ? "embed" : "message")}
            className={inputCls}
          >
            <option value="message">Tin nhắn thường</option>
            <option value="embed">Embed cấu hình được</option>
          </select>
        </div>
      </div>

      {kind === "message" ? (
        <div>
          <label className={labelCls} htmlFor="content">Nội dung tin nhắn (tối đa 1000 ký tự)</label>
          <textarea id="content" name="content" rows={3} value={content} onChange={(e) => setContent(e.target.value)} className={inputCls} />
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="embed_title">Tiêu đề embed</label>
              <input id="embed_title" name="embed_title" value={embed.title} onChange={(e) => setE({ title: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="embed_color">Màu embed (hex, vd #3866cc)</label>
              <input id="embed_color" name="embed_color" value={embed.color} onChange={(e) => setE({ color: e.target.value })} className={inputCls} placeholder="#3866cc" />
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="embed_description">Nội dung embed</label>
            <textarea id="embed_description" name="embed_description" rows={4} value={embed.description} onChange={(e) => setE({ description: e.target.value })} className={inputCls} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="embed_image">Ảnh embed — tải ảnh lên</label>
              <div className="flex items-center gap-2">
                <input id="embed_image" name="embed_image" value={embed.image} onChange={(e) => setE({ image: e.target.value })} className={inputCls} placeholder="/media/<id> sau khi tải lên" />
                <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadImg(f); e.target.value = ""; }} />
                <button type="button" className={`${btnGhost} shrink-0`} disabled={imgBusy} onClick={() => imgRef.current?.click()}>{imgBusy ? "Đang tải…" : "Tải ảnh lên"}</button>
              </div>
            </div>
            <div>
              <label className={labelCls} htmlFor="embed_footer">Dòng cuối embed (footer)</label>
              <input id="embed_footer" name="embed_footer" value={embed.footer} onChange={(e) => setE({ footer: e.target.value })} className={inputCls} />
            </div>
          </div>
        </>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="submit" className={btnPrimary}>{editing ? "Lưu thay đổi" : "Tạo sticky"}</button>
        {editing && <Link href="/sticky" className={btnGhost}>Huỷ sửa</Link>}
      </div>
    </form>
  );
}

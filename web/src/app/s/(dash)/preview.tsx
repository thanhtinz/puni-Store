"use client";
import type { ReactNode } from "react";

/** Live Preview phong cách Discord (PRD §4/§5): avatar + tên webhook,
 *  nền tối Discord, embed với thanh màu, fields, components dạng tĩnh.
 *  Markdown render bằng tokenizer tự viết (không dangerouslySetInnerHTML). */

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  // Tokenizer đơn giản cho markdown Discord phổ biến: **bold**, *italic*,
  // __underline__, ~~strike~~, `code`, [nhãn](url), URL trần, <@id>/<@&id>/<#id>.
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s<]+|<(?:@[!&]?|#)\d+>)/g;
  const parts = text.split(pattern);
  return parts.map((p, i) => {
    const k = `${keyPrefix}-${i}`;
    if (!p) return null;
    if (p.startsWith("**") && p.endsWith("**")) return <strong key={k} className="font-bold text-white">{renderInline(p.slice(2, -2), k)}</strong>;
    if (p.startsWith("__") && p.endsWith("__")) return <u key={k}>{renderInline(p.slice(2, -2), k)}</u>;
    if (p.startsWith("~~") && p.endsWith("~~")) return <s key={k}>{renderInline(p.slice(2, -2), k)}</s>;
    if ((p.startsWith("*") && p.endsWith("*")) || (p.startsWith("_") && p.endsWith("_"))) return <em key={k}>{renderInline(p.slice(1, -1), k)}</em>;
    if (p.startsWith("`") && p.endsWith("`")) return <code key={k} className="rounded bg-[#1e1f22] px-1 py-0.5 font-mono text-[0.85em] text-slate-100">{p.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(p);
    if (link) return <a key={k} href={link[2]} target="_blank" rel="noreferrer" className="text-[#00a8fc] hover:underline">{link[1]}</a>;
    if (/^https?:\/\//.test(p)) return <a key={k} href={p} target="_blank" rel="noreferrer" className="text-[#00a8fc] hover:underline">{p}</a>;
    if (/^<(@[!&]?|#)(\d+)>$/.test(p)) return <span key={k} className="rounded bg-[#5865f2]/30 px-0.5 font-medium text-[#c9cdfb]">{p.startsWith("<#") ? "#kênh" : "@đề-cập"}</span>;
    return <span key={k}>{p}</span>;
  });
}

export function DiscordMarkdown({ text }: { text: string }) {
  const blocks = String(text || "").split(/```/);
  return (
    <div className="whitespace-pre-wrap break-words text-[15px] leading-[1.375] text-[#dbdee1]">
      {blocks.map((block, bi) => {
        if (bi % 2 === 1) {
          return <pre key={bi} className="my-1 overflow-x-auto rounded bg-[#1e1f22] p-2 font-mono text-[13px] text-slate-100">{block.replace(/^[a-zA-Z0-9_-]*\n/, "")}</pre>;
        }
        const lines = block.split("\n");
        return (
          <span key={bi}>
            {lines.map((line, li) => {
              const isQuote = /^\s*>\s?/.test(line);
              const content = isQuote ? line.replace(/^\s*>\s?/, "") : line;
              return (
                <span key={li} className={isQuote ? "block border-l-4 border-[#4e5058] pl-3 text-[#b5bac1]" : undefined}>
                  {renderInline(content, `${bi}-${li}`)}
                  {li < lines.length - 1 ? "\n" : ""}
                </span>
              );
            })}
          </span>
        );
      })}
    </div>
  );
}

function hexColor(color: any): string {
  return typeof color === "number" ? `#${color.toString(16).padStart(6, "0")}` : "#202225";
}

function EmbedPreview({ embed }: { embed: any }) {
  const fields = Array.isArray(embed.fields) ? embed.fields : [];
  return (
    <div className="mt-1.5 flex max-w-[520px] overflow-hidden rounded bg-[#2b2d31]" style={{ boxShadow: `inset 4px 0 0 ${hexColor(embed.color)}` }}>
      <div className="min-w-0 flex-1 py-3 pl-4 pr-3">
        {embed.author?.name && (
          <div className="mb-2 flex items-center gap-2">
            {embed.author.icon_url && <img src={embed.author.icon_url} alt="" className="h-6 w-6 rounded-full object-cover" />}
            {embed.author.url
              ? <a href={embed.author.url} target="_blank" rel="noreferrer" className="text-[13px] font-semibold text-white hover:underline">{embed.author.name}</a>
              : <span className="text-[13px] font-semibold text-white">{embed.author.name}</span>}
          </div>
        )}
        <div className="flex gap-3">
          <div className="min-w-0 flex-1">
            {embed.title && (
              embed.url
                ? <a href={embed.url} target="_blank" rel="noreferrer" className="text-[15px] font-semibold text-[#00a8fc] hover:underline">{embed.title}</a>
                : <div className="text-[15px] font-semibold text-white">{embed.title}</div>
            )}
            {embed.description && <div className="mt-1"><DiscordMarkdown text={embed.description} /></div>}
            {fields.length > 0 && (
              <div className="mt-2 grid grid-cols-3 gap-x-3 gap-y-2">
                {fields.map((f: any, i: number) => (
                  <div key={i} className={f.inline ? "" : "col-span-3"}>
                    <div className="text-[13px] font-semibold text-white">{f.name}</div>
                    <div className="text-[14px] text-[#dbdee1]"><DiscordMarkdown text={String(f.value || "")} /></div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {embed.thumbnail?.url && <img src={embed.thumbnail.url} alt="" className="h-20 w-20 shrink-0 rounded object-cover" />}
        </div>
        {embed.image?.url && <img src={embed.image.url} alt="" className="mt-3 max-h-72 w-full rounded object-cover" />}
        {(embed.footer?.text || embed.timestamp) && (
          <div className="mt-2 flex items-center gap-1.5 text-[12px] text-[#b5bac1]">
            {embed.footer?.icon_url && <img src={embed.footer.icon_url} alt="" className="h-4 w-4 rounded-full object-cover" />}
            <span>{embed.footer?.text || ""}</span>
            {embed.footer?.text && embed.timestamp && <span>•</span>}
            {embed.timestamp && <span>{new Date(embed.timestamp).toLocaleString("vi-VN")}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

const BUTTON_STYLES: Record<number, string> = {
  1: "bg-[#5865f2] text-white",
  2: "bg-[#4e5058] text-white",
  3: "bg-[#248046] text-white",
  4: "bg-[#da373c] text-white",
  5: "bg-[#4e5058] text-white",
};

export function MessagePreview({ message, hookName, hookAvatar }: { message: any; hookName: string; hookAvatar?: string | null }) {
  const name = (typeof message?.username === "string" && message.username) || hookName || "Webhook";
  const avatar = (typeof message?.avatar_url === "string" && message.avatar_url) || hookAvatar || null;
  const embeds = Array.isArray(message?.embeds) ? message.embeds : [];
  const rows = Array.isArray(message?.components) ? message.components : [];
  return (
    <div className="flex gap-3 px-4 py-3 hover:bg-[#2e3035]">
      {avatar
        ? <img src={avatar} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
        : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#5865f2] text-sm font-bold text-white">{name.slice(0, 1).toUpperCase()}</span>}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="font-semibold text-white">{name}</span>
          <span className="rounded bg-[#5865f2] px-1 py-px text-[10px] font-bold uppercase text-white">App</span>
          <span className="text-[11px] text-[#949ba4]">hôm nay lúc {new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</span>
        </div>
        {typeof message?.content === "string" && message.content && <DiscordMarkdown text={message.content} />}
        {embeds.map((e: any, i: number) => <EmbedPreview key={i} embed={e} />)}
        {rows.length > 0 && (
          <div className="mt-2 space-y-1.5">
            {rows.map((row: any, ri: number) => (
              <div key={ri} className="flex flex-wrap gap-1.5">
                {(Array.isArray(row?.components) ? row.components : []).map((c: any, ci: number) => {
                  if (c?.type === 3) {
                    return (
                      <div key={ci} className="flex w-full max-w-[420px] items-center justify-between rounded bg-[#1e1f22] px-3 py-2 text-[14px] text-[#b5bac1]">
                        <span>{c.placeholder || "Chọn một mục"}</span>
                        <span className="text-xs">▾</span>
                      </div>
                    );
                  }
                  return (
                    <span key={ci} className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-[14px] font-medium ${BUTTON_STYLES[Number(c?.style) || 2]} ${c?.disabled ? "opacity-50" : ""}`}>
                      {c?.emoji?.name ? <span>{c.emoji.name}</span> : null}
                      {c?.label || ""}
                      {c?.style === 5 ? <span className="text-xs">↗</span> : null}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function StudioPreview({ messages, hookName, hookAvatar, mobile }: { messages: any[]; hookName: string; hookAvatar?: string | null; mobile: boolean }) {
  return (
    <div className={`overflow-hidden rounded-2xl bg-[#313338] shadow ${mobile ? "mx-auto max-w-[380px]" : ""}`}>
      <div className="border-b border-[#232428] px-4 py-2.5 text-[13px] font-bold text-white">
        <span className="mr-1 text-[#949ba4]">#</span> xem-trước-kênh
      </div>
      <div className="divide-y divide-transparent py-2">
        {messages.map((m, i) => <MessagePreview key={i} message={m} hookName={hookName} hookAvatar={hookAvatar} />)}
        {messages.length === 0 && <p className="px-4 py-6 text-sm text-[#949ba4]">Chưa có message nào.</p>}
      </div>
    </div>
  );
}

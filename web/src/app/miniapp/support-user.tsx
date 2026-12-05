"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MINIAPP_CARD } from "./activity-app";
import { toast } from "@/components/toast";

/**
 * Nội dung hỗ trợ phía khách /user (Đợt B — SỬA theo Tín lệnh
 * 2026-11-30 19:57 EST):
 *  - FAQ rời khỏi đây -> card riêng "Câu hỏi thường gặp" TRÊN
 *    TRANG HỒ SƠ (FaqView bên dưới, mở từ Hồ sơ).
 *  - Trang này thành BLOG "Bài viết và hướng dẫn": danh sách bài
 *    theo DANH MỤC (thẻ: tiêu đề + tóm tắt + ảnh bìa nếu có), bấm
 *    thẻ mở trang đọc bài đầy đủ; Product Guide và Wizard khắc
 *    phục sự cố giữ nguyên trong trang này.
 *  - Service Status ĐÃ BỎ HẲN (không còn mục/route/dữ liệu).
 *  - Thông báo chuyển lên CHUÔNG ở header (NotificationBell):
 *    bấm chuông xổ bảng các thông báo mới nhất đang hiệu lực;
 *    "Xem tất cả" mở trang Thông báo đầy đủ (NotificationsView).
 *    HÀNH VI ĐÃ ĐỌC đã chọn: mở bảng chuông hoặc mở trang Thông
 *    báo = đánh dấu đã đọc TẤT CẢ tin đang hiển thị lúc đó (gửi
 *    announcementIds lên server, idempotent); chấm/số đếm trên
 *    chuông vì thế về 0 ngay sau khi mở xem.
 * Dữ liệu qua /api/activity/user/support — server chỉ trả nội
 * dung đang hiệu lực; HTML đã sanitize phía server (lưu + trả).
 * Tìm kiếm FAQ lọc PHÍA CLIENT trên bundle đã tải.
 */

type Api = (path: string, opts?: RequestInit) => Promise<any>;

const BRAND = "rgb(56,102,204)";
const INK = "#16233B";
const MUTED = "#8A97AC";

function Ic({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d={d} /></svg>
  );
}
const IC = {
  chevL: "M15 18l-6-6 6-6",
  chevR: "m9 18 6-6-6-6",
  check: "M20 6 9 17l-5-5",
  alert: "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h16.4a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.3-4.3",
  ticket: "M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2ZM13 5v2M13 11v2M13 17v2",
  bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
};

function Html({ html }: { html: string }) {
  return (
    <div className="prose-support text-[13.5px] leading-6 text-slate-700">
      <div dangerouslySetInnerHTML={{ __html: html }} />
      <style>{`.prose-support h3{font-size:1.02rem;font-weight:700;margin:.6em 0 .3em;color:#16233B}.prose-support ul{list-style:disc;padding-left:1.4em;margin:.4em 0}.prose-support ol{list-style:decimal;padding-left:1.4em;margin:.4em 0}.prose-support a{color:rgb(56,102,204);text-decoration:underline}.prose-support p{margin:.35em 0}`}</style>
    </div>
  );
}

function SectionTitle({ children }: { children: string }) {
  return <h3 className="text-[15px] font-extrabold" style={{ color: INK }}>{children}</h3>;
}

function LoadingCard() {
  return (
    <section className={`${MINIAPP_CARD} flex items-center gap-3 p-5`}>
      <span className="inline-block h-5 w-5 animate-spin rounded-full border-[3px] border-slate-200" style={{ borderTopColor: BRAND }} />
      <p className="text-sm font-semibold text-slate-700">Đang tải…</p>
    </section>
  );
}

function ErrorCard({ err, retry }: { err: string; retry: () => void }) {
  return (
    <section className={`${MINIAPP_CARD} p-5 !ring-rose-200`}>
      <p className="flex items-center gap-2 text-sm font-bold text-rose-600"><Ic d={IC.alert} size={16} />Không tải được dữ liệu</p>
      <p className="mt-2 text-[13px] leading-5 text-slate-600">{err}</p>
      <button onClick={retry} className="mt-3 text-[13px] font-bold" style={{ color: BRAND }}>Thử lại</button>
    </section>
  );
}

/** Dòng liên hệ EMAIL HỖ TRỢ chính thức ở cuối các bề mặt hỗ
 *  trợ phía khách (Tín lệnh 2026-12-01 20:49): email lấy từ
 *  Setting support_email qua bundle hỗ trợ — trống thì ẩn.
 *  Lựa chọn song song "hoặc tham gia server Discord" (Tín lệnh
 *  2026-12-03 17:59): CHỈ cửa web (nơi gọi truyền inviteUrl —
 *  link invite chính thức từ Setting discord_invite_url, mở
 *  tab mới, rel an toàn); Mini App không truyền nên không
 *  hiện. Không có email mà có invite thì hiện câu bắt đầu
 *  thẳng bằng lựa chọn Discord. */
export function SupportEmailLine({ email, inviteUrl }: { email?: string | null; inviteUrl?: string | null }) {
  if (!email && !inviteUrl) return null;
  return (
    <section className={`${MINIAPP_CARD} p-5`}>
      <p className="text-[13px] leading-5" style={{ color: MUTED }}>
        {email ? (
          <>
            Cần hỗ trợ thêm? Gửi email cho shop:{" "}
            <a href={`mailto:${email}`} className="font-bold" style={{ color: BRAND }}>{email}</a>
            {inviteUrl ? " hoặc " : ""}
          </>
        ) : null}
        {inviteUrl ? (
          <a href={inviteUrl} target="_blank" rel="noreferrer noopener" className="font-bold" style={{ color: BRAND }}>
            {email ? "tham gia server Discord" : "Tham gia server Discord của shop"}
          </a>
        ) : null}
        {email && inviteUrl ? " để được hỗ trợ nhanh hơn." : ""}
      </p>
    </section>
  );
}

function useSupportBundle(api: Api) {
  const [data, setData] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => {
    setErr(null);
    api("/api/activity/user/support").then((d) => { if (!d.ok) throw new Error(d.error || "Không tải được."); setData(d); }).catch((e: any) => setErr(String(e?.message || e)));
  };
  useEffect(load, [api]);
  return { data, setData, err, load };
}

const markIdsRead = (api: Api, ids: string[]) =>
  api("/api/activity/user/support", { method: "POST", body: JSON.stringify({ announcementIds: ids }) }).catch(() => {});

const markPriceAlertsRead = (api: Api, ids: string[]) =>
  api("/api/activity/user/support", { method: "POST", body: JSON.stringify({ priceAlertIds: ids }) }).catch(() => {});

const fmtVndShort = (n: number) => `${new Intl.NumberFormat("vi-VN").format(Math.round(Number(n) || 0))} ₫`;

/** Một THÔNG BÁO THAY ĐỔI GIÁ trong chuông/trang thông báo
 *  (từ hệ thống chuông giá — khách bật chuông ở trang chi tiết
 *  sản phẩm): tên sản phẩm, giá cũ -> giá mới, bấm mở trang
 *  sản phẩm. */
function PriceAlertItem({ pa }: { pa: any }) {
  return (
    <a href={pa.productUrl} className="block rounded-xl bg-[#F8FAFD] p-3.5 ring-1 ring-[#EEF1F6]" style={{ textDecoration: "none" }}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13.5px] font-bold text-slate-800">{pa.productName}</p>
        {pa.read
          ? <span className="shrink-0 rounded-full bg-[#EEF1F6] px-2 py-[3px] text-[10.5px] font-bold" style={{ color: MUTED }}>Đã đọc</span>
          : <span className="shrink-0 rounded-full bg-[#E4ECFC] px-2 py-[3px] text-[10.5px] font-bold" style={{ color: BRAND }}>Mới</span>}
      </div>
      <p className="mt-1 text-[12.5px] leading-5" style={{ color: MUTED }}>
        Giá thay đổi: <b style={{ color: "#5B6B82" }}>{fmtVndShort(pa.oldPrice)}</b> → <b style={{ color: BRAND }}>{fmtVndShort(pa.newPrice)}</b>
      </p>
    </a>
  );
}

/* ---------------- FAQ — card riêng trên trang Hồ sơ ---------------- */

export function FaqView({ api, onBack, hideBack, webDoor }: { api: Api; onBack: () => void; hideBack?: boolean; webDoor?: boolean }) {
  const { data, err, load } = useSupportBundle(api);
  const [faqQ, setFaqQ] = useState("");
  const [openFaq, setOpenFaq] = useState<string | null>(null);
  // Lọc FAQ PHÍA CLIENT theo từ khoá (câu hỏi + nội dung trả lời).
  const q = faqQ.trim().toLowerCase();
  const faqGroups = (data?.faqGroups || []).map((g: any) => ({
    ...g,
    faqs: q ? g.faqs.filter((f: any) => f.question.toLowerCase().includes(q) || String(f.answerHtml).replace(/<[^>]+>/g, " ").toLowerCase().includes(q)) : g.faqs,
  })).filter((g: any) => g.faqs.length > 0);
  return (
    <div className="space-y-4">
      {/* Cửa WEB ẩn nút "Quay lại hồ sơ" (Tín lệnh 2026-12-01 20:05) — Mini App giữ nguyên. */}
      {!hideBack && <button onClick={onBack} className="flex items-center gap-1 text-[13px] font-bold" style={{ color: BRAND }}><Ic d={IC.chevL} size={15} />Quay lại hồ sơ</button>}
      <section className={`${MINIAPP_CARD} p-5`}>
        <SectionTitle>Câu hỏi thường gặp</SectionTitle>
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#F8FAFD] px-3.5 py-2.5 ring-1 ring-[#EEF1F6]">
          <span style={{ color: MUTED }}><Ic d={IC.search} size={16} /></span>
          <input value={faqQ} onChange={(e) => setFaqQ(e.target.value)} placeholder="Tìm câu hỏi…" className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none" />
        </div>
        {err && <div className="mt-3"><ErrorCard err={err} retry={load} /></div>}
        {!data && !err && <div className="mt-3"><LoadingCard /></div>}
        {data && (faqGroups.length === 0 ? (
          <p className="mt-3 text-[13px]" style={{ color: MUTED }}>{q ? "Không có câu hỏi nào khớp từ khoá." : "Chưa có câu hỏi thường gặp nào."}</p>
        ) : (
          <div className="mt-3 space-y-4">
            {faqGroups.map((g: any) => (
              <div key={g.id}>
                <p className="text-[12px] font-bold uppercase tracking-wide" style={{ color: MUTED }}>{g.name}</p>
                <div className="mt-2 space-y-2">
                  {g.faqs.map((f: any) => (
                    <div key={f.id} className="rounded-xl bg-[#F8FAFD] ring-1 ring-[#EEF1F6]">
                      <button onClick={() => setOpenFaq(openFaq === f.id ? null : f.id)} className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left text-[13.5px] font-bold text-slate-800">
                        {f.question}<span className="shrink-0" style={{ color: MUTED }}><Ic d={IC.chevR} size={15} /></span>
                      </button>
                      {openFaq === f.id && <div className="px-3.5 pb-3"><Html html={f.answerHtml} /></div>}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ))}
      </section>
      <SupportEmailLine email={data?.supportEmail} inviteUrl={webDoor ? data?.inviteUrl : undefined} />
    </div>
  );
}

/* ---------------- Wizard (giữ nguyên Đợt B) ---------------- */

/** Wizard: khách đi từng bước; bước kết quả có openTicket thì hiện
 *  TÓM TẮT các bước đã đi + hướng dẫn mở ticket HỖ TRỢ qua panel
 *  Discord hiện hành của shop (không có đường ticket mới). */
function WizardRunner({ api, wizard, onBack }: { api: Api; wizard: any; onBack: () => void }) {
  const nodes = useMemo(() => {
    const m = new Map<string, any>();
    for (const n of wizard.tree.nodes) m.set(n.id, n);
    return m;
  }, [wizard]);
  const [currentId, setCurrentId] = useState<string>(wizard.tree.startNodeId);
  const [trail, setTrail] = useState<{ nodeText: string; choice: string }[]>([]);
  const node = nodes.get(currentId);
  const [copied, setCopied] = useState(false);
  if (!node) {
    return (
      <section className={`${MINIAPP_CARD} p-5`}>
        <p className="text-sm font-bold text-rose-600">Wizard này đang gặp lỗi dữ liệu. Vui lòng quay lại sau.</p>
        <button onClick={onBack} className="mt-3 text-[13px] font-bold" style={{ color: BRAND }}>Quay lại</button>
      </section>
    );
  }
  const summary = trail.map((t, i) => `${i + 1}. ${t.nodeText} → ${t.choice}`).join("\n");
  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1 text-[13px] font-bold" style={{ color: BRAND }}><Ic d={IC.chevL} size={15} />Tất cả wizard</button>
      <section className={`${MINIAPP_CARD} p-5`}>
        <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: MUTED }}>{wizard.title}</p>
        {node.type === "question" ? (
          <>
            <p className="mt-2 text-[15px] font-bold leading-6" style={{ color: INK }}>{node.text}</p>
            <div className="mt-4 space-y-2">
              {node.options.map((o: any) => (
                <button key={o.nextId + o.label} onClick={() => { setTrail((t) => [...t, { nodeText: node.text, choice: o.label }]); setCurrentId(o.nextId); }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl bg-[#F8FAFD] px-3.5 py-3 text-left text-[13.5px] font-bold text-slate-800 ring-1 ring-[#EEF1F6]">
                  {o.label}<span style={{ color: MUTED }}><Ic d={IC.chevR} size={15} /></span>
                </button>
              ))}
            </div>
            {trail.length > 0 && (
              <button onClick={() => { setTrail([]); setCurrentId(wizard.tree.startNodeId); }} className="mt-4 text-[12.5px] font-bold" style={{ color: MUTED }}>Làm lại từ đầu</button>
            )}
          </>
        ) : (
          <>
            <p className="mt-2 flex items-center gap-2 text-[15px] font-bold" style={{ color: "#12703C" }}><Ic d={IC.check} size={17} />Cách xử lý</p>
            <div className="mt-2"><Html html={node.resultHtml} /></div>
            {node.openTicket && (
              <div className="mt-4 rounded-xl bg-[#F8FAFD] p-3.5 ring-1 ring-[#EEF1F6]">
                <p className="flex items-center gap-2 text-[13.5px] font-bold text-slate-800"><Ic d={IC.ticket} size={16} />Vẫn chưa xử lý được?</p>
                <p className="mt-1.5 text-[12.5px] leading-5" style={{ color: MUTED }}>
                  Hãy mở ticket <b>Hỗ trợ</b> bằng panel Ticket trong kênh ticket của server Discord Puni Store và gửi kèm tóm tắt dưới đây để nhân viên nắm nhanh vấn đề. (Ticket chỉ mở từ panel Discord của shop — app không tự tạo kênh.)
                </p>
                <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-white px-3 py-2 text-[12px] leading-5 text-slate-700 ring-1 ring-[#E7ECF3]">{summary || "(chưa có bước nào)"}</pre>
                <button onClick={async () => { try { await navigator.clipboard.writeText(summary); setCopied(true); toast.success("Đã sao chép tóm tắt"); setTimeout(() => setCopied(false), 1600); } catch { /* chép tay */ } }}
                  className="mt-2 rounded-full bg-white px-3 py-1.5 text-[12px] font-bold ring-1 ring-[#E7ECF3]" style={{ color: copied ? "#12703C" : BRAND }}>
                  {copied ? "Đã chép tóm tắt" : "Sao chép tóm tắt"}
                </button>
              </div>
            )}
            <button onClick={() => { setTrail([]); setCurrentId(wizard.tree.startNodeId); }} className="mt-4 text-[12.5px] font-bold" style={{ color: BRAND }}>Chạy lại wizard</button>
          </>
        )}
      </section>
    </div>
  );
}

/* ---------------- Blog: Bài viết và hướng dẫn ---------------- */

export default function SupportView({ api, onBack, hideBack, webDoor }: { api: Api; onBack: () => void; hideBack?: boolean; webDoor?: boolean }) {
  const { data, err, load } = useSupportBundle(api);
  const [openGuide, setOpenGuide] = useState<string | null>(null);
  const [activeWizard, setActiveWizard] = useState<any | null>(null);
  const [reading, setReading] = useState<any | null>(null);

  if (activeWizard) return <WizardRunner api={api} wizard={activeWizard} onBack={() => setActiveWizard(null)} />;

  if (reading) {
    return (
      <div className="space-y-4">
        <button onClick={() => setReading(null)} className="flex items-center gap-1 text-[13px] font-bold" style={{ color: BRAND }}><Ic d={IC.chevL} size={15} />Tất cả bài viết</button>
        <article className={`${MINIAPP_CARD} overflow-hidden`}>
          {reading.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={reading.coverUrl} alt="" className="h-44 w-full object-cover" />
          )}
          <div className="p-5">
            {reading.categoryName && <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: MUTED }}>{reading.categoryName}</p>}
            <h3 className="mt-1 text-[17px] font-extrabold leading-6" style={{ color: INK }}>{reading.title}</h3>
            {reading.summary && <p className="mt-1.5 text-[13px] font-semibold leading-5 text-slate-500">{reading.summary}</p>}
            <div className="mt-3"><Html html={reading.contentHtml} /></div>
          </div>
        </article>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Cửa WEB ẩn nút "Quay lại hồ sơ" (Tín lệnh 2026-12-01 20:05) — Mini App giữ nguyên. */}
      {!hideBack && <button onClick={onBack} className="flex items-center gap-1 text-[13px] font-bold" style={{ color: BRAND }}><Ic d={IC.chevL} size={15} />Quay lại hồ sơ</button>}
      <div>
        <h3 className="text-[17px] font-extrabold tracking-[-0.2px]" style={{ color: INK }}>Bài viết và hướng dẫn</h3>
        <p className="mt-0.5 text-[12.5px] leading-5" style={{ color: MUTED }}>Bài viết, hướng dẫn sử dụng và cách khắc phục sự cố từ shop.</p>
      </div>
      {err && <ErrorCard err={err} retry={load} />}
      {!data && !err && <LoadingCard />}
      {data && (
        <>
          {/* Danh sách bài viết theo DANH MỤC */}
          <section className={`${MINIAPP_CARD} p-5`}>
            <SectionTitle>Bài viết</SectionTitle>
            {data.kbArticles.length === 0 ? (
              <p className="mt-2 text-[13px]" style={{ color: MUTED }}>Chưa có bài viết nào.</p>
            ) : (
              <div className="mt-3 space-y-4">
                {[...data.kbCategories, { id: "", name: "Khác" }].map((c: any) => {
                  const arts = data.kbArticles.filter((a: any) => (a.categoryId || "") === c.id);
                  if (!arts.length) return null;
                  return (
                    <div key={c.id || "other"}>
                      <p className="text-[12px] font-bold uppercase tracking-wide" style={{ color: MUTED }}>{c.name}</p>
                      <div className="mt-2 space-y-2">
                        {arts.map((a: any) => (
                          <button key={a.id} onClick={() => setReading(a)} className="block w-full overflow-hidden rounded-xl bg-[#F8FAFD] text-left ring-1 ring-[#EEF1F6]">
                            {a.coverUrl && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={a.coverUrl} alt="" className="h-32 w-full object-cover" />
                            )}
                            <span className="block px-3.5 py-3">
                              <span className="flex items-center justify-between gap-2">
                                <span className="text-[13.5px] font-bold text-slate-800">{a.title}</span>
                                <span className="shrink-0" style={{ color: MUTED }}><Ic d={IC.chevR} size={15} /></span>
                              </span>
                              {a.summary && <span className="mt-1 block text-[12.5px] leading-5" style={{ color: MUTED }}>{a.summary}</span>}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Wizard — giữ nguyên vị trí trong trang này */}
          {data.wizards.length > 0 && (
            <section className={`${MINIAPP_CARD} p-5`}>
              <SectionTitle>Khắc phục sự cố</SectionTitle>
              <p className="mt-1 text-[12.5px] leading-5" style={{ color: MUTED }}>Trả lời vài câu hỏi, hệ thống gợi ý cách xử lý phù hợp.</p>
              <div className="mt-3 space-y-2">
                {data.wizards.map((w: any) => (
                  <button key={w.id} onClick={() => setActiveWizard(w)} className="flex w-full items-center justify-between gap-2 rounded-xl bg-[#F8FAFD] px-3.5 py-3 text-left ring-1 ring-[#EEF1F6]">
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-bold text-slate-800">{w.title}</span>
                      {w.description && <span className="mt-0.5 block text-[11.5px] leading-4" style={{ color: MUTED }}>{w.description}</span>}
                    </span>
                    <span className="shrink-0" style={{ color: MUTED }}><Ic d={IC.chevR} size={15} /></span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Product Guide — giữ nguyên */}
          <section className={`${MINIAPP_CARD} p-5`}>
            <SectionTitle>Hướng dẫn sản phẩm</SectionTitle>
            {data.myGuides?.length > 0 && (
              <p className="mt-2 rounded-lg bg-[#E4ECFC] px-3 py-2 text-[12.5px] font-semibold leading-5" style={{ color: BRAND }}>
                Sản phẩm bạn đã mua: {data.myGuides.map((g: any) => g.productName).join(", ")} — xem hướng dẫn tương ứng bên dưới.
              </p>
            )}
            {data.guides.length === 0 ? (
              <p className="mt-2 text-[13px]" style={{ color: MUTED }}>Chưa có hướng dẫn sản phẩm nào.</p>
            ) : (
              <div className="mt-3 space-y-2">
                {data.guides.map((g: any) => (
                  <div key={g.id} className="rounded-xl bg-[#F8FAFD] ring-1 ring-[#EEF1F6]">
                    <button onClick={() => setOpenGuide(openGuide === g.id ? null : g.id)} className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left">
                      <span className="min-w-0">
                        <span className="block text-[13.5px] font-bold text-slate-800">{g.title}</span>
                        <span className="mt-0.5 block text-[11.5px]" style={{ color: MUTED }}>{g.productName}</span>
                      </span>
                      <span className="shrink-0" style={{ color: MUTED }}><Ic d={IC.chevR} size={15} /></span>
                    </button>
                    {openGuide === g.id && <div className="px-3.5 pb-3"><Html html={g.contentHtml} /></div>}
                  </div>
                ))}
              </div>
            )}
          </section>
          <SupportEmailLine email={data?.supportEmail} inviteUrl={webDoor ? data?.inviteUrl : undefined} />
        </>
      )}
    </div>
  );
}

/* ---------------- Ticket của tôi (CHỈ cửa web) ----------------
 * Màn ĐÚNG của mục "Ticket của tôi" ở burger web (Tín bắt lỗi
 * 2026-12-01 21:10 — trước đó mục này mở nhầm "Bài viết và hướng
 * dẫn"): danh sách DiscordTicket THẬT của chính khách từ
 * /api/activity/user/tickets (route chỉ nhận phiên cửa web).
 * Ticket sống trong Discord (kênh riêng) — ở đây khách xem số/
 * loại/trạng thái/thời gian và bấm sang kênh; mở ticket MỚI vẫn
 * qua panel Ticket trong server. */

const TICKET_CAT_LABEL: Record<string, string> = { muahang: "Mua hàng", baohanh: "Bảo hành", hotro: "Hỗ trợ" };

function ticketDate(s: string | null): string {
  if (!s) return "";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("vi-VN", { hour12: false });
}

export function MyTicketsView({ api, onBack, hideBack }: { api: Api; onBack: () => void; hideBack?: boolean }) {
  const [data, setData] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => {
    setErr(null);
    api("/api/activity/user/tickets").then((d) => { if (!d.ok) throw new Error(d.error || "Không tải được."); setData(d); }).catch((e: any) => setErr(String(e?.message || e)));
  };
  useEffect(load, [api]);
  const tickets: any[] = data?.tickets || [];
  return (
    <div className="space-y-4">
      {!hideBack && <button onClick={onBack} className="flex items-center gap-1 text-[13px] font-bold" style={{ color: BRAND }}><Ic d={IC.chevL} size={15} />Quay lại hồ sơ</button>}
      <div>
        <h3 className="text-[17px] font-extrabold tracking-[-0.2px]" style={{ color: INK }}>Ticket của tôi</h3>
        <p className="mt-0.5 text-[12.5px] leading-5" style={{ color: MUTED }}>Các ticket bạn đã mở trong server Discord của shop — bấm vào ticket đang mở để sang kênh trao đổi với nhân viên.</p>
      </div>
      {err && <ErrorCard err={err} retry={load} />}
      {!data && !err && <LoadingCard />}
      {data && tickets.length === 0 && (
        <section className={`${MINIAPP_CARD} p-5`}>
          <p className="text-sm font-bold text-slate-800">Bạn chưa có ticket nào</p>
          <p className="mt-2 text-[13px] leading-5 text-slate-500">
            Ticket được mở bằng panel Ticket ở kênh 🎫┊ticket trong server Discord của shop (Mua hàng · Bảo hành · Hỗ trợ) — mở xong, ticket sẽ hiện tại đây.
          </p>
          {data.inviteUrl ? (
            <a href={data.inviteUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block rounded-xl px-4 py-2.5 text-sm font-bold text-white" style={{ background: BRAND, color: "#fff" }}>Vào server Discord</a>
          ) : null}
        </section>
      )}
      {data && tickets.length > 0 && (
        <div className="space-y-3">
          {tickets.map((tk) => {
            const open = tk.status === "OPEN";
            return (
              <section key={tk.id} className={`${MINIAPP_CARD} p-4`}>
                <div className="flex items-start justify-between gap-3">
                  <p className="flex min-w-0 items-center gap-2 text-sm font-extrabold text-slate-800">
                    <span style={{ color: BRAND }}><Ic d={IC.ticket} size={16} /></span>
                    <span className="truncate">Ticket #{tk.number} · {TICKET_CAT_LABEL[tk.category] || "Hỗ trợ"}</span>
                  </p>
                  <span className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold" style={open ? { background: "#DCF5E7", color: "#12703C" } : { background: "#EEF1F6", color: "#5B6B82" }}>
                    {open ? "Đang mở" : "Đã đóng"}
                  </span>
                </div>
                {tk.topic ? <p className="mt-1.5 line-clamp-2 text-[13px] leading-5 text-slate-600">{tk.topic}</p> : null}
                <p className="mt-1.5 text-[12px]" style={{ color: MUTED }}>
                  Mở lúc {ticketDate(tk.createdAt)}{tk.closedAt ? <> · Đóng lúc {ticketDate(tk.closedAt)}</> : null}
                </p>
                {open && tk.channelUrl ? (
                  <a href={tk.channelUrl} target="_blank" rel="noreferrer" className="mt-2.5 inline-block text-[13px] font-bold" style={{ color: BRAND }}>Mở ticket trong Discord →</a>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
      {data && <SupportEmailLine email={data.supportEmail} inviteUrl={data.inviteUrl} />}
    </div>
  );
}

/* ---------------- Thông báo: chuông header + trang đầy đủ ---------------- */

function AnnouncementItem({ a, full }: { a: any; full?: boolean }) {
  return (
    <div className="rounded-xl bg-[#F8FAFD] p-3.5 ring-1 ring-[#EEF1F6]">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13.5px] font-bold text-slate-800">{a.title}</p>
        {a.read
          ? <span className="shrink-0 rounded-full bg-[#EEF1F6] px-2 py-[3px] text-[10.5px] font-bold" style={{ color: MUTED }}>Đã đọc</span>
          : <span className="shrink-0 rounded-full bg-[#E4ECFC] px-2 py-[3px] text-[10.5px] font-bold" style={{ color: BRAND }}>Mới</span>}
      </div>
      {full
        ? <div className="mt-1.5"><Html html={a.contentHtml} /></div>
        : <p className="mt-1 line-clamp-2 text-[12.5px] leading-5" style={{ color: MUTED }}>{String(a.contentHtml || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()}</p>}
    </div>
  );
}

/** Trang Thông báo ĐẦY ĐỦ: toàn bộ thông báo còn hiệu lực, phân
 *  biệt rõ đã đọc / chưa đọc. Mở trang = đánh dấu đã đọc các tin
 *  đang hiển thị (hành vi đã chọn, xem đầu file). */
export function NotificationsView({ api, onBack, hideBack }: { api: Api; onBack: () => void; hideBack?: boolean }) {
  const { data, setData, err, load } = useSupportBundle(api);
  const markedRef = useRef(false);
  useEffect(() => {
    if (!data || markedRef.current) return;
    const unread = (data.announcements || []).filter((a: any) => !a.read);
    const unreadPa = (data.priceAlerts || []).filter((a: any) => !a.read);
    if (!unread.length && !unreadPa.length) { markedRef.current = true; return; }
    markedRef.current = true;
    void Promise.all([
      unread.length ? markIdsRead(api, unread.map((a: any) => a.id)) : Promise.resolve(),
      unreadPa.length ? markPriceAlertsRead(api, unreadPa.map((a: any) => a.id)) : Promise.resolve(),
    ]).then(() => {
      setData((prev: any) => prev ? {
        ...prev,
        announcements: prev.announcements.map((a: any) => ({ ...a, read: true })),
        priceAlerts: (prev.priceAlerts || []).map((a: any) => ({ ...a, read: true })),
        unreadCount: 0,
      } : prev);
    });
  }, [data, api, setData]);
  return (
    <div className="space-y-4">
      {/* Cửa WEB ẩn nút "Quay lại hồ sơ" (Tín lệnh 2026-12-01 20:05) — Mini App giữ nguyên. */}
      {!hideBack && <button onClick={onBack} className="flex items-center gap-1 text-[13px] font-bold" style={{ color: BRAND }}><Ic d={IC.chevL} size={15} />Quay lại hồ sơ</button>}
      <section className={`${MINIAPP_CARD} p-5`}>
        <SectionTitle>Thông báo</SectionTitle>
        <p className="mt-1 text-[12.5px] leading-5" style={{ color: MUTED }}>Toàn bộ thông báo đang còn hiệu lực của shop. Mở trang này là các thông báo bên dưới được tính là đã đọc.</p>
        {err && <div className="mt-3"><ErrorCard err={err} retry={load} /></div>}
        {!data && !err && <div className="mt-3"><LoadingCard /></div>}
        {data && (data.announcements.length === 0 ? (
          <p className="mt-3 text-[13px]" style={{ color: MUTED }}>Hiện không có thông báo nào đang hiệu lực.</p>
        ) : (
          <div className="mt-3 space-y-3">
            {data.announcements.map((a: any) => <AnnouncementItem key={a.id} a={a} full />)}
          </div>
        ))}
      </section>
      {/* BÁO THAY ĐỔI GIÁ — các sản phẩm khách đã bật chuông ở
          trang chi tiết (hệ thống chuông giá 2026-12-03). */}
      {data && (data.priceAlerts || []).length > 0 && (
        <section className={`${MINIAPP_CARD} p-5`}>
          <SectionTitle>Báo thay đổi giá</SectionTitle>
          <p className="mt-1 text-[12.5px] leading-5" style={{ color: MUTED }}>Các sản phẩm bạn đã bật chuông báo giá ở trang chi tiết sản phẩm.</p>
          <div className="mt-3 space-y-3">
            {(data.priceAlerts || []).map((pa: any) => <PriceAlertItem key={pa.id} pa={pa} />)}
          </div>
        </section>
      )}
    </div>
  );
}

/** Chuông thông báo ở HEADER app khách: chấm/số đếm tin chưa đọc;
 *  bấm vào xổ bảng các thông báo MỚI NHẤT đang hiệu lực + nút
 *  "Xem tất cả" mở trang Thông báo đầy đủ. Mở bảng = đánh dấu đã
 *  đọc các tin trong bảng (hành vi đã chọn, xem đầu file). */
export function NotificationBell({ api, onOpenAll }: { api: Api; onOpenAll: () => void }) {
  const [data, setData] = useState<any | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let dead = false;
    api("/api/activity/user/support").then((d) => { if (!dead && d.ok) setData(d); }).catch(() => {});
    return () => { dead = true; };
  }, [api]);
  const unread = typeof data?.unreadCount === "number" ? data.unreadCount : (data?.announcements || []).filter((a: any) => !a.read).length;
  const latest = (data?.announcements || []).slice(0, 5);
  const latestPa = (data?.priceAlerts || []).slice(0, 3);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && data) {
      const unreadShown = latest.filter((a: any) => !a.read);
      const unreadPaShown = latestPa.filter((a: any) => !a.read);
      if (unreadShown.length || unreadPaShown.length) {
        void Promise.all([
          unreadShown.length ? markIdsRead(api, unreadShown.map((a: any) => a.id)) : Promise.resolve(),
          unreadPaShown.length ? markPriceAlertsRead(api, unreadPaShown.map((a: any) => a.id)) : Promise.resolve(),
        ]).then(() => {
          setData((prev: any) => prev ? {
            ...prev,
            announcements: prev.announcements.map((a: any) => unreadShown.some((u: any) => u.id === a.id) ? { ...a, read: true } : a),
            priceAlerts: (prev.priceAlerts || []).map((a: any) => unreadPaShown.some((u: any) => u.id === a.id) ? { ...a, read: true } : a),
            unreadCount: Math.max(0, (prev.unreadCount ?? unread) - unreadShown.length - unreadPaShown.length),
          } : prev);
        });
      }
    }
  };
  return (
    <div className="relative shrink-0">
      <button type="button" onClick={toggle} aria-label={unread > 0 ? `Thông báo — ${unread} tin chưa đọc` : "Thông báo"}
        className="relative flex h-[46px] w-[46px] items-center justify-center rounded-[14px] bg-white ring-1 ring-[#E7ECF3]" style={{ color: BRAND }}>
        <Ic d={IC.bell} size={22} />
        {unread > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#B3261E] px-1 text-[10.5px] font-extrabold text-white ring-2 ring-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <>
          <button type="button" aria-label="Đóng bảng thông báo" className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-50 mt-2 w-[320px] max-w-[86vw] rounded-2xl bg-white p-3 shadow-[0_16px_40px_rgba(16,24,40,0.18)] ring-1 ring-[#E7ECF3]">
            <p className="px-1 pb-2 text-[13px] font-extrabold" style={{ color: INK }}>Thông báo mới nhất</p>
            {!data ? (
              <p className="px-1 pb-2 text-[12.5px]" style={{ color: MUTED }}>Đang tải…</p>
            ) : latest.length === 0 && latestPa.length === 0 ? (
              <p className="px-1 pb-2 text-[12.5px] leading-5" style={{ color: MUTED }}>Hiện không có thông báo nào đang hiệu lực.</p>
            ) : (
              <div className="max-h-[46vh] space-y-2 overflow-y-auto">
                {latest.map((a: any) => <AnnouncementItem key={a.id} a={a} />)}
                {latestPa.length > 0 && (
                  <>
                    <p className="px-1 pt-1.5 text-[11px] font-extrabold uppercase tracking-wide" style={{ color: MUTED }}>Báo thay đổi giá</p>
                    {latestPa.map((pa: any) => <PriceAlertItem key={pa.id} pa={pa} />)}
                  </>
                )}
              </div>
            )}
            <button type="button" onClick={() => { setOpen(false); onOpenAll(); }}
              className="mt-2.5 w-full rounded-xl bg-[#E4ECFC] py-2.5 text-[13px] font-bold" style={{ color: BRAND }}>
              Xem tất cả
            </button>
          </div>
        </>
      )}
    </div>
  );
}

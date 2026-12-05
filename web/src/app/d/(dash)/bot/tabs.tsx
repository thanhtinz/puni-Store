"use client";
import { useState, type ReactNode } from "react";

/** Tab của trang Vận hành bot: "Bot bán hàng" (mặc định) + "Bot
 *  ticket". Cả hai panel đều được render sẵn phía server và chỉ ẩn/
 *  hiện phía client — chuyển tab KHÔNG tải lại trang nên dữ liệu form
 *  chưa lưu ở tab kia không bị mất. Tab đang mở được đồng bộ vào
 *  ?tab= bằng replaceState (không thêm lịch sử) để thông báo sau khi
 *  lưu (dashBack về /bot?tab=ticket) mở đúng tab. Trình bày theo
 *  .seg của hệ thiết kế mới /tinklh (tk.css). */
export function BotTabs({ initialTab, shopPanel, ticketPanel }: {
  initialTab: "shop" | "ticket";
  shopPanel: ReactNode;
  ticketPanel: ReactNode;
}) {
  const [tab, setTab] = useState<"shop" | "ticket">(initialTab);
  const pick = (t: "shop" | "ticket") => {
    setTab(t);
    try {
      const url = new URL(window.location.href);
      if (t === "ticket") url.searchParams.set("tab", "ticket");
      else url.searchParams.delete("tab");
      url.searchParams.delete("msg");
      url.searchParams.delete("err");
      window.history.replaceState(null, "", url.toString());
    } catch { /* đồng bộ URL chỉ là phụ trợ */ }
  };
  const pill = (t: "shop" | "ticket", label: string) => (
    <button
      type="button"
      onClick={() => pick(t)}
      aria-pressed={tab === t}
      className={tab === t ? "on" : undefined}
    >
      {label}
    </button>
  );
  return (
    <div>
      <nav className="seg" style={{ marginBottom: 16 }}>
        {pill("shop", "Bot bán hàng")}
        {pill("ticket", "Bot ticket")}
      </nav>
      <div className={tab === "shop" ? undefined : "hidden"}>{shopPanel}</div>
      <div className={tab === "ticket" ? undefined : "hidden"}>{ticketPanel}</div>
    </div>
  );
}

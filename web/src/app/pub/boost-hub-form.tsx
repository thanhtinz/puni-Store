"use client";

/** FORM CẤU HÌNH BOOST ở TRANG CHI TIẾT BOOST DUY NHẤT
 * /san-pham/boost (Tín lệnh 2026-12-03 13:36: Boost là 1 sản
 * phẩm ghim — trang chi tiết đầy đủ cho chọn tháng, chọn boost
 * dạng THANH KÉO THEO MỐC, số lượng, link server, thêm giỏ /
 * mua ngay, đánh giá).
 *
 * Cấu trúc: khối chọn (segment THÁNG + thanh kéo SỐ BOOST snap
 * đúng các mốc cỡ gói) nằm ngay trên BuyNowPanel pageMode
 * hubMode của ĐÚNG gói đã chọn — panel lo tiếp link invite +
 * thẻ review server -> tổng tiền trên nút Mua ngay -> Thêm giỏ,
 * nguyên cơ chế cũ (KHÔNG có số lượng cho boost — Tín bỏ
 * 2026-12-03 14:42, panel tự khoá qty=1). Mỗi tổ hợp
 * (tháng × số boost) ánh xạ 1-1 tới 1 BoostPackage thật:
 * tạo đơn/giỏ/fulfil vẫn theo package id như hiện tại,
 * KHÔNG đổi engine. Trạng thái hết hàng theo
 * từng tổ hợp do server tính sẵn (getBoostAvailability)
 * truyền xuống.
 *
 * DẢI CỠ (Tín chốt 2026-12-03 15:05): 2 → 200 boost, bước
 * chẵn +2 (100 mốc cho mỗi thời hạn), giá NHÂN THẲNG từ gốc
 * 2 boost (1 tháng 7.500đ/boost, 3 tháng 17.500đ/boost).
 * 100 mốc thì hàng nhãn dưới thanh kéo chỉ hiện THƯA (đầu,
 * cuối + mốc 50/100/150), số đang chọn vẫn hiện to phía trên. */
import { useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BuyNowPanel, type BuyActions, type PayCfg } from "../miniapp/web-shop-v10";
import { DetailLocaleCtx, useDetailApi } from "./detail-client";
import { useCart } from "../w/cart-store";
import { pubLocale } from "./i18n";
import { formatMoney } from "@/lib/money";

export type BoostHubPkg = {
  id: number;
  name: string;
  boosts: number;
  months: number;
  priceVnd: number;
  outOfStock: boolean;
  /** Phân loại 3 trạng thái (lib boost-stock): "paused" =
   *  nguồn SubSavr tạm ngưng duration — chữ tình trạng hiện
   *  "Tạm ngưng" cam thay vì "Hết hàng" đỏ. */
  stockState?: "in" | "out" | "paused";
};

const INK = "#131A22";
const MUTED = "#5B6B7A";
const LINE = "#E7EDF2";
const GRAD = "linear-gradient(90deg,#0CA691,#0B8BD4)";

export function BoostHubForm({ pkgs, pay, initialPkgId, onPkgChange, actions }: { pkgs: BoostHubPkg[]; pay: PayCfg; initialPkgId?: number | null; onPkgChange?: (pkg: BoostHubPkg) => void; actions?: BuyActions }) {
  const api = useDetailApi();
  const router = useRouter();
  const { t } = useCart();
  const { lang, currency, rates } = useContext(DetailLocaleCtx);
  const fmt = (n: number) => formatMoney(n, currency, rates, pubLocale(lang));

  const monthsList = useMemo(() => [...new Set(pkgs.map((p) => p.months))].sort((a, b) => a - b), [pkgs]);
  const initial = useMemo(
    () => pkgs.find((p) => p.id === initialPkgId) ?? pkgs.find((p) => p.months === monthsList[0]) ?? pkgs[0],
    [pkgs, initialPkgId, monthsList],
  );
  const [months, setMonths] = useState<number>(initial?.months ?? 1);
  const [boosts, setBoosts] = useState<number>(initial?.boosts ?? 2);

  const sizes = useMemo(
    () => [...new Set(pkgs.filter((p) => p.months === months).map((p) => p.boosts))].sort((a, b) => a - b),
    [pkgs, months],
  );
  /* Mốc đang chọn phải thuộc đúng danh sách cỡ của thời hạn
   * đang chọn; lệch (vừa đổi tháng) thì rơi về mốc đầu — hiển
   * thị luôn theo gói hiệu lực bên dưới, không để slider treo. */
  const effBoosts = sizes.includes(boosts) ? boosts : sizes[0];
  const pkg = pkgs.find((p) => p.months === months && p.boosts === effBoosts) ?? initial;
  /* Báo gói hiệu lực ra ngoài để BÌA đổi theo lựa chọn
   * (BoostHubInteractive giữ bìa — Tín lệnh 2026-12-03
   * 15:13). Chỉ bắn khi gói thật sự đổi (theo id). */
  const pkgId = pkg?.id;
  useEffect(() => {
    if (pkg && onPkgChange) onPkgChange(pkg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkgId]);
  if (!pkg) return null;
  const idx = Math.max(0, sizes.indexOf(pkg.boosts));

  const pickMonths = (m: number) => {
    setMonths(m);
    const sz = [...new Set(pkgs.filter((p) => p.months === m).map((p) => p.boosts))].sort((a, b) => a - b);
    if (sz.length && !sz.includes(boosts)) {
      // Giữ mốc GẦN NHẤT với cỡ đang chọn ở thời hạn cũ.
      setBoosts(sz.reduce((a, b) => (Math.abs(b - boosts) < Math.abs(a - boosts) ? b : a), sz[0]));
    }
  };

  return (
    <>
      <section data-santa-platform="self" className="rounded-[22px] bg-white p-5" style={{ border: `1px solid ${LINE}`, boxShadow: "0 2px 4px rgba(16,16,20,.04),0 20px 44px -16px rgba(16,16,20,.16)", marginBottom: 14 }}>
        {/* CHỌN THÁNG — segment như pap-seg của shop: nút đang
            chọn nền trắng + bóng nhẹ trên nền xám mềm. */}
        <label style={{ fontSize: 12, fontWeight: 700, color: MUTED, display: "block", marginBottom: 6 }}>{t("Thời hạn", "Duration")}</label>
        <div className="flex" role="group" aria-label={t("Chọn thời hạn gói", "Choose duration")} style={{ background: "#F0F4F8", borderRadius: 999, padding: 3, gap: 2 }}>
          {monthsList.map((m) => {
            const on = m === months;
            return (
              <button
                key={m}
                type="button"
                onClick={() => pickMonths(m)}
                className="flex-1"
                style={{ border: "none", background: on ? "#fff" : "transparent", color: on ? INK : MUTED, padding: "8px 0", borderRadius: 999, fontSize: 13.5, fontWeight: 700, cursor: "pointer", boxShadow: on ? "0 1px 3px rgba(19,26,34,.16)" : "none", fontFamily: "inherit" }}
              >
                {m} {t("tháng", "month(s)")}
              </button>
            );
          })}
        </div>

        {/* CHỌN SỐ BOOST — THANH KÉO THEO MỐC: input range
            step=1 trên mảng cỡ gói của thời hạn đang chọn nên
            kéo tới đâu DỪNG ĐÚNG MỐC đó; hàng mốc dưới thanh
            bấm trực tiếp cũng được. Số boost + giá của tổ hợp
            đang chọn hiện to ngay phía trên thanh. */}
        <label style={{ fontSize: 12, fontWeight: 700, color: MUTED, display: "block", marginTop: 18, marginBottom: 2 }}>{t("Số boost", "Number of boosts")}</label>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span style={{ fontSize: 30, fontWeight: 900, letterSpacing: "-.02em", color: INK, lineHeight: 1.1 }}>{pkg.boosts} Boost</span>
          <span style={{ fontSize: 20, fontWeight: 800, color: INK }}>{fmt(pkg.priceVnd)}</span>
          {pkg.outOfStock && (
            <span style={{ fontSize: 11.5, fontWeight: 800, color: pkg.stockState === "paused" ? "#B54708" : "#B3261E", background: pkg.stockState === "paused" ? "#FEF3E2" : "#FDECEA", borderRadius: 999, padding: "3px 10px" }}>{pkg.stockState === "paused" ? t("Tạm ngưng", "Paused") : t("Tạm hết hàng", "Temporarily out of stock")}</span>
          )}
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(0, sizes.length - 1)}
          step={1}
          value={idx}
          onChange={(e) => setBoosts(sizes[Number(e.target.value)] ?? pkg.boosts)}
          aria-label={t("Kéo để chọn số boost", "Drag to choose the number of boosts")}
          className="w-full"
          style={{ accentColor: "#0B8BD4", height: 30, cursor: "pointer", marginTop: 6 }}
        />
        {sizes.length <= 12 ? (
          <div className="flex">
            {sizes.map((s) => {
              const on = s === pkg.boosts;
              return (
                <button
                  key={s}
                  type="button"
                  tabIndex={-1}
                  onClick={() => setBoosts(s)}
                  className="flex flex-1 flex-col items-center"
                  style={{ gap: 4, background: "transparent", border: "none", cursor: "pointer", padding: "2px 0 0", fontFamily: "inherit" }}
                >
                  <span style={{ width: 10, height: 10, borderRadius: 999, background: on ? GRAD : "#D9E1E9", display: "block" }} />
                  <span style={{ fontSize: 12.5, fontWeight: on ? 800 : 600, color: on ? INK : MUTED }}>{s}</span>
                </button>
              );
            })}
          </div>
        ) : (
          /* 100 mốc (2→200): nhãn THƯA — đầu/cuối + mốc
           * 50/100/150, định vị tuyệt đối theo đúng tỉ lệ
           * trên thanh; bấm vào mốc cũng nhảy tới được. */
          <div style={{ position: "relative", height: 30, marginTop: 2 }}>
            {sizes.map((s, i) => {
              const isEnd = i === 0 || i === sizes.length - 1;
              if (!isEnd && s % 50 !== 0) return null;
              const on = s === pkg.boosts;
              return (
                <button
                  key={s}
                  type="button"
                  tabIndex={-1}
                  onClick={() => setBoosts(s)}
                  style={{ position: "absolute", left: `${(i / (sizes.length - 1)) * 100}%`, transform: "translateX(-50%)", background: "transparent", border: "none", cursor: "pointer", padding: 0, fontFamily: "inherit", display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: 999, background: on ? GRAD : "#D9E1E9", display: "block" }} />
                  <span style={{ fontSize: 12, fontWeight: on ? 800 : 600, color: on ? INK : MUTED }}>{s}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* FORM MUA của đúng gói đang chọn (hubMode: link server
          + nút chính "Mua ngay · tổng"; boost không có số
          lượng). Đổi tổ hợp KHÔNG remount panel — invite khách
          đã nhập giữ nguyên, chỉ gói đích thay đổi. */}
      <BuyNowPanel
        api={api}
        target={{ type: "boost", pkg }}
        pay={pay}
        pageMode
        noReviews
        hubMode
        pubMode
        actions={actions}
        onPay={(p) => router.push(`/checkout/${p.code}`)}
        onClose={() => router.push("/")}
      />
    </>
  );
}

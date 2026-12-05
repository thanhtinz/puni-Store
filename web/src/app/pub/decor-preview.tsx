"use client";

/** CÁCH TRÌNH BÀY XEM TRƯỚC DECOR THEO LOẠI (Tín lệnh 2026-12-03
 *  18:26 + 18:27) — dùng chung cho card lưới, trang chi tiết
 *  món và trang Thử trang trí:
 *  - NAMEPLATE: thanh ngang đúng dạng Discord — nền tối, avatar
 *    tròn bên trái, tên người dùng trắng đậm, artwork phủ nền
 *    thanh và THẤY TRỌN theo chiều ngang (trước đây dán ảnh
 *    asset thô object-cover nên bị cắt còn 1 góc).
 *  - KHUNG HỒ SƠ (frame): asset của SubSavr là ảnh preview
 *    template đứng (720x1387) đã ghép khung quanh hồ sơ mẫu tối
 *    — object-cover trong bìa ngang chỉ thấy dải tối ở giữa,
 *    không thấy khung. Nay hiện TRỌN ảnh (contain) trên nền
 *    trung tính. Asset khung thô của Discord (lớp trong suốt)
 *    thì ghép lên hồ sơ mẫu sáng (avatar + tên + nền) để vành
 *    khung hiện rõ quanh hồ sơ.
 *  - HIỆU ỨNG HỒ SƠ (effect): khung hồ sơ mẫu + lớp hiệu ứng
 *    phủ lên; có fxLayers (asset động thật từ nguồn) thì chạy
 *    các lớp động, có animUrl http thì dùng ảnh động, tĩnh làm
 *    fallback. (Nhóm cc- chỉ có animUrl nội bộ /fx-anim/... —
 *    file động CHƯA từng được mirror về máy chủ nên đành hiện
 *    tĩnh; không bịa asset động.)
 *  - Loại khác (avatar decoration, bundle...): giữ cách hiện cũ.
 *  TUYỆT ĐỐI chỉ dùng asset thật từ nguồn (imageUrl/animUrl/
 *  fxLayers đã backfill), không thay ảnh khác. */
import { useState } from "react";

export function isNameplateKind(kind: string | null | undefined): boolean {
  return !!kind && kind.toLowerCase().includes("nameplate");
}
export function isFrameKind(kind: string | null | undefined): boolean {
  const k = (kind || "").toLowerCase();
  return k.includes("frame") || k.includes("khung");
}
export function isEffectKind(kind: string | null | undefined): boolean {
  const k = (kind || "").toLowerCase();
  return k.includes("effect") || k.includes("hiệu ứng");
}

const SAMPLE_NAME = "Puni Store";

/** Avatar tròn mẫu: ảnh thật nếu có (khách đăng nhập ở trang
 *  Thử đồ), không thì vòng gradient + chữ cái đầu tên. */
function RoundAvatar({ avatarUrl, name, sizePct }: { avatarUrl?: string | null; name: string; sizePct: number }) {
  return (
    <span
      aria-hidden="true"
      style={{
        flex: "none", height: `${sizePct}%`, aspectRatio: "1", borderRadius: "50%", overflow: "hidden",
        background: "linear-gradient(135deg,#0CA691,#0B8BD4)", display: "grid", placeItems: "center",
        color: "#fff", fontWeight: 900,
      }}
    >
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      ) : (
        <span style={{ fontSize: "1em" }}>{(name || "P").trim().charAt(0).toUpperCase()}</span>
      )}
    </span>
  );
}

/** THANH NAMEPLATE đúng dạng Discord: thanh bo góc nền tối,
 *  avatar trái, tên trắng đậm, artwork làm nền phủ TRỌN chiều
 *  ngang của thanh (tỉ lệ thanh = tỉ lệ artwork gốc 1240x220
 *  của Discord nên không crop góc). */
export function NameplateBar({ src, name, avatarUrl, namePx = 15 }: {
  src: string;
  name: string;
  avatarUrl?: string | null;
  namePx?: number;
}) {
  return (
    <span
      style={{
        position: "relative", display: "block", width: "100%", aspectRatio: "1240 / 220",
        borderRadius: 14, overflow: "hidden", background: "#202126",
        boxShadow: "0 6px 18px -8px rgba(10,12,20,.5)",
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" aria-hidden="true" loading="lazy" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
      <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", gap: "5%", padding: "0 4.5%", fontSize: namePx }}>
        <RoundAvatar avatarUrl={avatarUrl} name={name} sizePct={62} />
        <span style={{ color: "#fff", fontWeight: 800, fontSize: namePx, textShadow: "0 1px 3px rgba(0,0,0,.5)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
      </span>
    </span>
  );
}

/** HỒ SƠ MẪU kiểu Discord (nền sáng): dải banner, avatar, tên,
 *  vài dòng chữ — nền để ghép khung/hiệu ứng lên trên. */
export function SampleProfile({ name, avatarUrl, children }: {
  name: string;
  avatarUrl?: string | null;
  children?: React.ReactNode;
}) {
  return (
    <span style={{ position: "relative", display: "block", width: "100%", height: "100%", overflow: "hidden", background: "#fff" }}>
      <span aria-hidden="true" style={{ display: "block", height: "30%", background: "linear-gradient(120deg,#0CA691,#0B8BD4)" }} />
      <span style={{ position: "absolute", left: "7%", top: "30%", transform: "translateY(-50%)", height: "34%", aspectRatio: "1", fontSize: 13 }}>
        <span style={{ display: "block", width: "100%", height: "100%", borderRadius: "50%", border: "3px solid #fff", overflow: "hidden", background: "linear-gradient(135deg,#0CA691,#0B8BD4)" }}>
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          ) : (
            <span style={{ display: "grid", placeItems: "center", width: "100%", height: "100%", color: "#fff", fontWeight: 900 }}>{(name || "P").trim().charAt(0).toUpperCase()}</span>
          )}
        </span>
      </span>
      <span style={{ display: "block", marginTop: "11%", marginLeft: "7%", fontSize: 12.5, fontWeight: 800, color: "#131A22" }}>{name}</span>
      <span aria-hidden="true" style={{ display: "block", marginTop: 5, marginLeft: "7%", width: "42%", height: 6, borderRadius: 999, background: "#E1E6EE" }} />
      <span aria-hidden="true" style={{ display: "block", marginTop: 5, marginLeft: "7%", width: "68%", height: 6, borderRadius: 999, background: "#EDF0F5" }} />
      {children}
    </span>
  );
}

/** Ảnh ĐỘNG phủ trên ảnh tĩnh: tĩnh nằm dưới làm poster, lớp
 *  động nạp được thì hiện (động lỗi -> tự ẩn, còn tĩnh). */
function AnimOver({ animSrc, staticSrc, fit = "cover" }: { animSrc: string; staticSrc?: string | null; fit?: "cover" | "fill" | "contain" }) {
  const [animOk, setAnimOk] = useState(true);
  return (
    <>
      {staticSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={staticSrc} alt="" aria-hidden="true" loading="lazy" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: fit }} />
      ) : null}
      {animOk ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={animSrc} alt="" aria-hidden="true" loading="lazy" onError={() => setAnimOk(false)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: fit }} />
      ) : null}
    </>
  );
}

export type DecorFx = { layers: { src: string; zIndex: number }[] } | null;

/** KHUNG XEM TRƯỚC của 1 món decor trong ô bìa (card/hero/thumb)
 *  — cha phải cho ô này position:relative + kích thước rõ ràng;
 *  component phủ kín ô. */
export function DecorCoverPreview({ kind, imageUrl, animUrl, fx, name, avatarUrl, userName, namePx }: {
  kind: string | null;
  imageUrl: string | null;
  animUrl: string | null;
  fx?: DecorFx;
  /** Tên món (fallback chữ cái khi không có ảnh). */
  name: string;
  avatarUrl?: string | null;
  /** Tên hiển thị trên hồ sơ mẫu/thanh nameplate: tên khách khi
   *  đã đăng nhập (trang Thử đồ), mặc định tên mẫu của shop. */
  userName?: string | null;
  namePx?: number;
}) {
  const displayName = userName || SAMPLE_NAME;
  const src = animUrl || imageUrl;

  if (isNameplateKind(kind)) {
    if (!src) return null;
    return (
      <span style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "linear-gradient(160deg,#17181C,#23242B)", padding: "0 4%" }}>
        <NameplateBar src={src} name={displayName} avatarUrl={avatarUrl} namePx={namePx ?? 14} />
      </span>
    );
  }

  if (isFrameKind(kind)) {
    if (!imageUrl && !animUrl) return null;
    const asset = imageUrl || animUrl || "";
    /* Preview SubSavr: ảnh template ĐỨNG đã có sẵn hồ sơ mẫu +
       khung — hiện TRỌN (contain) trên nền trung tính sáng. */
    if (asset.includes("subsavr.store")) {
      return (
        <span style={{ position: "absolute", inset: 0, display: "block", background: "linear-gradient(160deg,#F4F5F8,#E8EAF0)" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={asset} alt="" loading="lazy" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />
        </span>
      );
    }
    /* Asset khung thô (lớp trong suốt của Discord): ghép lên
       hồ sơ mẫu — hộp mẫu theo đúng tỉ lệ asset 1312x716. */
    return (
      <span style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "linear-gradient(160deg,#F4F5F8,#E8EAF0)", padding: "3%" }}>
        <span style={{ position: "relative", display: "block", height: "100%", aspectRatio: "1312 / 716", maxWidth: "100%", borderRadius: 12, overflow: "hidden", boxShadow: "0 8px 22px -10px rgba(10,12,20,.35)" }}>
          <SampleProfile name={displayName} avatarUrl={avatarUrl} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={asset} alt="" aria-hidden="true" loading="lazy" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "fill" }} />
        </span>
      </span>
    );
  }

  if (isEffectKind(kind)) {
    const layers = fx?.layers?.length ? [...fx.layers].sort((a, b) => a.zIndex - b.zIndex) : null;
    const httpAnim = animUrl && /^https?:\/\//.test(animUrl) ? animUrl : null;
    if (!layers && !httpAnim && !imageUrl) return null;
    return (
      <span style={{ position: "absolute", inset: 0, display: "block" }}>
        <SampleProfile name={displayName} avatarUrl={avatarUrl} />
        {layers ? (
          <span className="pointer-events-none" aria-hidden="true" style={{ position: "absolute", inset: 0, display: "block", overflow: "hidden" }}>
            {layers.map((l, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={l.src} alt="" loading="lazy" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", zIndex: i }} />
            ))}
          </span>
        ) : httpAnim ? (
          <AnimOver animSrc={httpAnim} staticSrc={imageUrl} />
        ) : imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="" aria-hidden="true" loading="lazy" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        ) : null}
      </span>
    );
  }

  /* Loại khác: cách hiện cũ (ảnh phủ đầy ô bìa). */
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
  );
}

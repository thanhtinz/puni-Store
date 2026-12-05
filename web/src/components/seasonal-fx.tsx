"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Hiệu ứng GIAO DIỆN THEO MÙA LỄ (Tín lệnh 2026-12-01 22:03) —
 * chỉ render khi Setting web_seasonal_theme = "christmas" ở các bề
 * mặt WEB CÔNG KHAI (trang chủ + khu /user cửa web). Dash và
 * Mini App không dùng component này.
 */

/** Vẽ 1 mẫu BÔNG TUYẾT tinh thể 6 nhánh vào ctx (tâm ở gốc
 *  tọa độ, bán kính R, nét đã đặt sẵn ở ctx). 3 biến thể khác
 *  nhau ở hệ nhánh phụ — vẽ bằng path thật, không ký tự/emoji.
 *  Mỗi nhánh: thân chính + nhánh chéo đối xứng, lặp 6 lần xoay
 *  60° đúng cấu trúc tinh thể tuyết. */
function drawSnowflakeShape(ctx: CanvasRenderingContext2D, variant: number, R: number) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const branch = (at: number, len: number, spread: number) => {
    const y = -R * at;
    const l = R * len;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(-l * spread, y - l);
    ctx.moveTo(0, y);
    ctx.lineTo(l * spread, y - l);
    ctx.stroke();
  };
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((Math.PI / 3) * i);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -R);
    ctx.stroke();
    if (variant === 0) {
      // Cổ điển: 2 cặp chevron hướng ra ngoài + đầu nhọn
      branch(0.42, 0.3, 0.66);
      branch(0.7, 0.21, 0.66);
    } else if (variant === 1) {
      // Lông chim: 3 cặp nhánh chéo ngắn dần về đầu
      branch(0.3, 0.26, 0.6);
      branch(0.52, 0.2, 0.6);
      branch(0.74, 0.14, 0.6);
    } else {
      // Sao chạc: 1 chevron lớn + chạc đôi ở đầu nhánh
      branch(0.5, 0.3, 0.66);
      ctx.beginPath();
      ctx.moveTo(0, -R);
      ctx.lineTo(-R * 0.13, -R * 1.06);
      ctx.moveTo(0, -R);
      ctx.lineTo(R * 0.13, -R * 1.06);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (variant === 1) {
    // Tâm bông lông chim: vòng tròn nhỏ rỗng giữa tinh thể
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.14, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** Tiền render 1 mẫu bông thành sprite offscreen (vẽ 1 lần,
 *  rAF chỉ drawImage + xoay — nhẹ). Sprite 168px, nét trắng
 *  có quầng sáng xanh nhạt rất nhẹ quanh tinh thể. */
function makeFlakeSprite(variant: number): HTMLCanvasElement {
  const S = 168;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const g = c.getContext("2d");
  if (g) {
    g.translate(S / 2, S / 2);
    g.strokeStyle = "rgba(255,255,255,.96)";
    g.shadowColor = "rgba(174,214,255,.75)";
    g.shadowBlur = 5;
    g.lineWidth = 6.5;
    drawSnowflakeShape(g, variant, S / 2 - 16);
  }
  return c;
}

/** Tuyết rơi bằng canvas: phủ toàn màn, KHÔNG bắt sự kiện
 *  (pointer-events: none), tự tắt hẳn khi người xem bật
 *  prefers-reduced-motion. Tín chốt 2026-12-02 12:11: "rơi
 *  tuyết thì phải rơi cả bông tuyết" — lớp chính là BÔNG
 *  TUYẾT TINH THỂ 6 nhánh vẽ thật (3 mẫu), kích thước/tốc
 *  độ theo chiều sâu (xa nhỏ mờ rơi chậm, gần to rõ rơi
 *  nhanh hơn), mỗi bông XOAY CHẬM trong lúc rơi + lắc ngang
 *  nhẹ; kèm một lớp hạt mờ rất nhỏ ở xa làm chiều sâu. Chỉ
 *  animation transform qua drawImage, vòng lặp rAF dọn sạch
 *  khi unmount. */
export function SeasonalSnow() {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setEnabled(true);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const sprites = [makeFlakeSprite(0), makeFlakeSprite(1), makeFlakeSprite(2)];
    let raf = 0;
    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    type Flake = {
      x: number; y: number; depth: number; sprite: number; size: number;
      s: number; ph: number; sw: number; rot: number; rs: number; a: number;
    };
    let flakes: Flake[] = [];
    const seed = () => {
      const count = Math.max(40, Math.min(110, Math.floor(w / 14)));
      flakes = Array.from({ length: count }, () => {
        const depth = Math.random();
        const dust = Math.random() < 0.32; // lớp hạt mờ rất nhỏ ở xa
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          depth,
          sprite: dust ? -1 : Math.floor(Math.random() * 3),
          size: dust ? 0 : 8 + depth * 17,
          s: dust ? 0.3 + Math.random() * 0.3 : 0.35 + depth * 1.15,
          ph: Math.random() * Math.PI * 2,
          sw: 0.3 + Math.random() * 0.8,
          rot: Math.random() * Math.PI * 2,
          rs: (Math.random() - 0.5) * 0.012,
          a: dust ? 0.32 : 0.5 + depth * 0.48,
        };
      });
    };
    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    };
    resize();
    window.addEventListener("resize", resize);
    let t = 0;
    const tick = () => {
      t += 0.008;
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.s;
        f.x += Math.sin(t * 2 + f.ph) * f.sw * 0.4;
        f.rot += f.rs;
        if (f.y > h + 26) {
          f.y = -26;
          f.x = Math.random() * w;
        }
        if (f.sprite < 0) {
          ctx.globalAlpha = f.a;
          ctx.fillStyle = "#FFFFFF";
          ctx.beginPath();
          ctx.arc(f.x, f.y, 1.1, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.save();
          ctx.globalAlpha = f.a;
          ctx.translate(f.x, f.y);
          ctx.rotate(f.rot);
          ctx.drawImage(sprites[f.sprite], -f.size / 2, -f.size / 2, f.size, f.size);
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-seasonal-snow="christmas"
      style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 200 }}
    />
  );
}

/** Dây đèn Giáng sinh: dải bóng đèn 4 màu treo thành 1 hàng gọn
 *  dưới mép header. Thuần CSS (radial-gradient lặp), không ảnh,
 *  không bắt sự kiện. */
export function ChristmasLights() {
  const bulb = (x: number, y: number, color: string) =>
    `radial-gradient(circle 5px at ${x}px ${y}px, ${color} 55%, rgba(255,255,255,.85) 78%, transparent 100%)`;
  return (
    <div
      aria-hidden="true"
      data-seasonal-lights="christmas"
      style={{
        height: 24,
        pointerEvents: "none",
        backgroundImage: [
          "linear-gradient(rgba(30,41,59,.35), rgba(30,41,59,.35))",
          bulb(12, 13, "#FF5A5A"),
          bulb(35, 17, "#FFC53D"),
          bulb(58, 13, "#3ECF6E"),
          bulb(81, 17, "#4DABFF"),
        ].join(", "),
        backgroundSize: "92px 2px, 92px 24px, 92px 24px, 92px 24px, 92px 24px",
        backgroundPosition: "0 4px, 0 0, 0 0, 0 0, 0 0",
        backgroundRepeat: "repeat-x",
        filter: "drop-shadow(0 3px 5px rgba(255,170,40,.35))",
      }}
    />
  );
}

/** Dây đèn Giáng sinh gắn trên MÉP TRÊN của từng card sản
 *  phẩm (Tín lệnh thử 2026-12-02 11:57 — mới áp ở lưới Dịch
 *  vụ landing cho Tín duyệt mắt): 11 bóng 5 màu Noel treo
 *  dưới một sợi dây mảnh, mỗi bóng có quầng sáng và CHỚP TẮT
 *  so le (màu + nhịp/pha chớp do CSS nth-child trong PUB_CSS
 *  quyết định — component này thuần trình bày, không state,
 *  không JS). Vị trí/kích thước do class .cardlights trong
 *  pub/styles.ts lo: định vị tuyệt đối theo khung card,
 *  pointer-events none, không đổi kích thước card. Chỉ được
 *  render khi web_seasonal_theme = "christmas";
 *  prefers-reduced-motion thì CSS tắt chớp, đèn đứng yên. */
export function CardLights() {
  return (
    <div aria-hidden="true" data-seasonal-cardlights="christmas" className="cardlights">
      {Array.from({ length: 11 }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Next 15: serverComponentsExternalPackages -> serverExternalPackages (top-level)
  serverExternalPackages: ["@node-rs/argon2", "node-tls-client"],
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
    // Trang 403 theo quy ước forbidden.tsx (Tín lệnh 2026-12-04):
    // bật authInterrupts để forbidden() render src/app/forbidden.tsx
    // với đúng mã HTTP 403.
    authInterrupts: true,
  },
  poweredByHeader: false,
  async headers() {
    const common = [
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      { key: "X-DNS-Prefetch-Control", value: "off" },
      // Content-Security-Policy do middleware cấp kèm nonce theo từng
      // request (src/middleware.ts) — không đặt tĩnh ở đây nữa.
    ];
    const withXfo = [
      ...common.slice(0, 2),
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      ...common.slice(2),
    ];
    return [
      {
        // Mini App Discord (Activities) — GĐ0: trang vỏ /miniapp chạy
        // trong iframe của client Discord nên KHÔNG gắn
        // X-Frame-Options (header này sẽ chặn iframe khác origin);
        // việc kiểm soát ai được nhúng do CSP frame-ancestors ở
        // middleware đảm nhiệm (chỉ nới cho discord.com/discordsays.com).
        source: "/miniapp/:path*",
        headers: common,
      },
      {
        // Request MỞ Activity tới "/" kèm instance_id/frame_id
        // (middleware rewrite sang /miniapp): cũng không gắn XFO.
        // Header tĩnh ở đây khớp theo path GỐC trước rewrite nên
        // phải khoét riêng ở path "/" bằng điều kiện query.
        source: "/",
        has: [{ type: "query", key: "instance_id" }],
        headers: common,
      },
      {
        source: "/",
        has: [{ type: "query", key: "frame_id" }],
        headers: common,
      },
      {
        // Trang chủ thường (không phải request mở Activity).
        source: "/",
        missing: [
          { type: "query", key: "instance_id" },
          { type: "query", key: "frame_id" },
        ],
        headers: withXfo,
      },
      {
        // Mọi path còn lại (trừ "/" và /miniapp đã xử lý ở trên).
        source: "/((?!(?:$|miniapp(?:/|$))).*)",
        headers: withXfo,
      },
    ];
  },
};
export default nextConfig;

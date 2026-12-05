import Link from "next/link";

/**
 * PHÂN TRANG dùng chung cho các trang danh sách dash
 * (Sản phẩm, Danh mục — cùng khuôn với Đơn hàng/User):
 * điều hướng Trước/Sau + số trang dạng LINK thuần (trạng
 * thái nằm ở query param của URL — tải lại trang không
 * mất vị trí, chia sẻ link giữ nguyên trang + bộ lọc).
 * `params` = các param lọc hiện tại cần giữ khi chuyển
 * trang (trang đích tự ghi đè khoá "page").
 */
export function DashPager({
  basePath,
  params,
  page,
  total,
  pageSize,
}: {
  basePath: string;
  params: Record<string, string>;
  page: number;
  total: number;
  pageSize: number;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;

  const href = (p: number) => {
    const q = new URLSearchParams({ ...params, page: String(p) });
    return `${basePath}?${q.toString()}`;
  };

  /* Cửa sổ số trang: luôn có trang đầu + trang cuối, trang
   * hiện tại ±1; khoảng xa hơn thu thành dấu "…". */
  const nums: (number | "…")[] = [];
  const win = new Set([1, totalPages, page - 1, page, page + 1]);
  let prev = 0;
  for (let p = 1; p <= totalPages; p++) {
    if (!win.has(p)) continue;
    if (prev && p - prev > 1) nums.push("…");
    nums.push(p);
    prev = p;
  }

  return (
    <div className="pager">
      {page > 1 ? (
        <Link href={href(page - 1)}>← Trước</Link>
      ) : (
        <a aria-disabled="true" style={{ opacity: 0.45, pointerEvents: "none" }}>← Trước</a>
      )}
      {nums.map((n, i) =>
        n === "…" ? (
          <span key={`gap-${i}`} style={{ color: "var(--muted)", padding: "0 2px" }}>…</span>
        ) : n === page ? (
          <a key={n} className="on" aria-current="page">{n}</a>
        ) : (
          <Link key={n} href={href(n)}>{n}</Link>
        ),
      )}
      {page < totalPages ? (
        <Link href={href(page + 1)}>Sau →</Link>
      ) : (
        <a aria-disabled="true" style={{ opacity: 0.45, pointerEvents: "none" }}>Sau →</a>
      )}
      <span style={{ fontSize: 12.5, color: "var(--muted)", marginLeft: 6 }}>
        Trang {page} / {totalPages} · tổng {total.toLocaleString("vi-VN")} mục
      </span>
    </div>
  );
}

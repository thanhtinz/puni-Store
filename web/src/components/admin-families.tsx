import Link from "next/link";
import { vnd } from "@/lib/format";

/** Mảnh giao diện dùng chung cho các trang quản trị sản phẩm (Premium +
 *  Trang trí Discord): phân trang, chip lọc, công tắc bật/tắt.
 *  (Các bảng/khu đồng bộ riêng của các khu nguồn ngoài đã gỡ cùng các khu đó —
 *  lệnh Tín 2026-11-24: web chỉ còn bán Premium + Trang trí Discord.)
 *  Server components thuần form — không JS phía khách. */

// Định dạng VNĐ cho các trang quản trị (GĐ3: tiền lõi là VNĐ nguyên —
// vnd() của lib/format: chấm phân cách nghìn + hậu tố đ, vd 15.080đ).
export const fmtVnd = (n: number) => vnd(n);

/** Phân trang phía máy chủ cho các danh sách quản trị sản phẩm/gói — đúng
 *  khuôn trang khách ("Trang x/y · N mục" + nút Trang trước/Trang sau),
 *  đi qua query param; `params` giữ lại các tham số lọc khác (tìm kiếm…)
 *  khi lật trang. Chỉ hiện khi có từ 2 trang trở lên. */
export function AdminPager({ basePath, page, pages, total, unit, param = "page", params = {} }: {
  basePath: string;
  page: number;
  pages: number;
  total: number;
  unit: string;
  param?: string;
  params?: Record<string, string>;
}) {
  if (pages <= 1) return null;
  const href = (p: number) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
    qs.set(param, String(p));
    return `${basePath}?${qs.toString()}`;
  };
  return (
    <div className="flex items-center justify-between px-1 py-3 text-sm">
      <span className="text-slate-500">Trang {page}/{pages} · {total} {unit}</span>
      <span className="flex gap-2">
        {page > 1 && <Link className="btn-ghost btn-sm" href={href(page - 1)}>Trang trước</Link>}
        {page < pages && <Link className="btn-ghost btn-sm" href={href(page + 1)}>Trang sau</Link>}
      </span>
    </div>
  );
}

/** Hàng chip lọc nhanh theo một facet (nền tảng / loại dịch vụ) — đúng
 *  khuôn chip thể loại của trang Sản phẩm Discord: pill tròn, chip đang
 *  chọn nền brand, kèm số lượng. `params` = các tham số lọc khác phải giữ
 *  nguyên khi bấm chip. */
export function FilterChips({ basePath, param, options, current, allLabel, allCount, params = {} }: {
  basePath: string;
  param: string;
  options: { value: string; label: string; count: number }[];
  current: string;
  allLabel: string;
  allCount: number;
  params?: Record<string, string>;
}) {
  const href = (value: string) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
    if (value) p.set(param, value); else p.delete(param);
    const str = p.toString();
    return str ? `${basePath}?${str}` : basePath;
  };
  const chip = "rounded-full border px-3.5 py-1.5 text-[13px] font-semibold";
  const on = "border-brand-600 bg-brand-600 text-white";
  const off = "border-slate-300 bg-white text-slate-600 hover:border-brand-300";
  return (
    <div className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-3">
      <Link href={href("")} className={`${chip} ${!current ? on : off}`}>
        {allLabel} <span className="font-normal opacity-70">· {allCount}</span>
      </Link>
      {options.map((o) => (
        <Link key={o.value} href={href(o.value)} className={`${chip} ${current === o.value ? on : off}`}>
          {o.label} <span className="font-normal opacity-70">· {o.count}</span>
        </Link>
      ))}
    </div>
  );
}

/** Công tắc bật/tắt dùng chung cho mọi bảng sản phẩm admin (đúng khuôn
 *  trang Sản phẩm Discord): form + nút switch tròn. */
export function ToggleSwitch({ action, id, on, returnTo, title }: {
  action: (fd: FormData) => void | Promise<void>;
  id: number;
  on: boolean;
  returnTo: string;
  title: string;
}) {
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="on" value={on ? "0" : "1"} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <button title={title} className={`relative block h-5 w-9 rounded-full transition ${on ? "bg-brand-600" : "bg-slate-300"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white ${on ? "right-0.5" : "left-0.5"}`} />
      </button>
    </form>
  );
}

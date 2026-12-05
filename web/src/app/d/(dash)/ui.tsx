import { redirect } from "next/navigation";

/** Tiện ích UI + điều hướng dùng chung cho các trang dashboard.
 *  Mọi redirect/link trong dashboard dùng PATH CÔNG KHAI (không có tiền
 *  tố /d) — middleware tự rewrite theo host. */

/* DashFlash sống ở flash.tsx (component client đọc useSearchParams —
 * xem giải thích ở đó); re-export tại đây để mọi trang giữ nguyên
 * đường import "../ui". */
export { DashFlash } from "./flash";

export function DashHead({ title, desc }: { title: string; desc?: string }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {desc && <p>{desc}</p>}
      </div>
      <div className="sp" />
    </div>
  );
}

/** Quay về một trang dashboard kèm thông báo ?msg=/?err= sau khi lưu.
 *
 *  KHÔNG redirect thẳng về path công khai: phần render trang đích của
 *  redirect trong server action KHÔNG chạy lại middleware rewrite theo
 *  host, nên path công khai (/stat-channels) không khớp cây route nội
 *  bộ (/d/stat-channels) và Next render cây /_not-found vào payload —
 *  trình duyệt áp payload đó, cả trang biến thành 404 và thông báo
 *  không bao giờ hiện (tải lại đầy đủ thì middleware chạy nên đúng).
 *  Redirect thẳng về path nội bộ /d/... cũng không được: URL trình
 *  duyệt lộ tiền tố /d và request fetch lại bị rewrite chồng /d/d/...
 *
 *  Đường đúng: redirect về TRANG CẦU NỐI nội bộ /d/saved (route có
 *  thật nên render được), trang cầu nối dùng router.replace() chuyển
 *  MỀM về path công khai kèm ?msg=/?err= như cũ — request đó qua
 *  middleware rewrite nên render đúng trang đích + thông báo. */
export function dashBack(path: string, key: "msg" | "err", text: string): never {
  redirect(`/d/saved?to=${encodeURIComponent(path)}&${key}=${encodeURIComponent(text)}`);
}

/** redirect()/notFound() của Next KHÔNG trả về — chúng NÉM một lỗi
 *  tín hiệu có digest bắt đầu "NEXT_REDIRECT"/"NEXT_NOT_FOUND" (và
 *  message của lỗi redirect đúng bằng chuỗi "NEXT_REDIRECT"). Mọi
 *  try/catch quanh server action mà bắt được tín hiệu này rồi biến
 *  e.message thành ?err= sẽ RÒ chuỗi "NEXT_REDIRECT" ra toast cho
 *  người dùng (sự cố Tín gặp thật 2026-11-28 17:16 khi lưu cấu hình
 *  nâng cao Boost: dashBack thành công nằm trong try, catch nuốt
 *  tín hiệu rồi dashBack err bằng chính message đó).
 *
 *  LUẬT: dòng ĐẦU TIÊN của mọi catch trong action của dashboard là
 *  `rethrowNextSignal(e);` — tín hiệu Next phải được ném lại nguyên
 *  vẹn cho framework xử lý, không bao giờ thành thông báo. */
export function isNextSignalError(e: unknown): boolean {
  const d = (e as { digest?: unknown } | null | undefined)?.digest;
  return typeof d === "string" && (d.startsWith("NEXT_REDIRECT") || d.startsWith("NEXT_NOT_FOUND"));
}

export function rethrowNextSignal(e: unknown): void {
  if (isNextSignalError(e)) throw e;
}

export const dashStr = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

/* Token trình bày = class của HỆ THIẾT KẾ MỚI /tinklh (tk.css,
 * chuẩn mockup duyệt 2026-12-04). Mọi trang dash render trong
 * .tk nên dùng thẳng các class này — đổi 1 chỗ ở tk.css là toàn
 * khu ăn theo. */
export const inputCls = "input";
export const labelCls = "flabel";
export const btnPrimary = "btn pri";
export const btnGhost = "btn ghost sm";
export const btnDanger = "btn danger-ghost sm";
export const cardCls = "card card-pad";
export const tblCls = "tbl";

/** Thẻ KPI theo hệ thiết kế mới (.stat): icon trong ô màu nhạt
 *  theo nhóm, nhãn 12.5px, số lớn 24px/800, dòng phụ bên dưới.
 *  tone="alert" = nền/viền hổ phách cho số cần xử lý.
 *  Prop tile (class Tailwind cũ) được dịch sang tông chip của hệ
 *  mới theo từ khoá màu để các trang gọi cũ không phải sửa. */
export function StatCard({
  icon,
  label,
  value,
  sub,
  tile = "",
  tone = "default",
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  tile?: string;
  tone?: "default" | "alert";
}) {
  const chip = tile.includes("violet")
    ? "violet"
    : tile.includes("amber")
      ? "amber"
      : tile.includes("emerald") || tile.includes("green")
        ? "green"
        : "blue";
  return (
    <div className={`stat${tone === "alert" ? " alert" : ""}`}>
      <div className="top">
        <span className={`chip-ic ${chip}`}>{icon}</span>
        <span className="lb">{label}</span>
      </div>
      <div className="num">{value}</div>
      {sub && <div className="delta">{sub}</div>}
    </div>
  );
}

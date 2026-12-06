"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { btnGhost, btnPrimary, inputCls, labelCls } from "../ui";
import { saveFlashSaleAction } from "./actions";

export interface FlashFormInitial {
  id: number;
  name: string;
  percent: number;
  /** Mốc ISO đầy đủ (UTC) của đợt đang sửa; rỗng khi tạo mới. */
  startsAtIso: string;
  endsAtIso: string;
  scope: string;
  productIds: number[] | null;
  /** Giới hạn lượt sale theo sản phẩm: map productId -> số lượt
   *  tối đa; sản phẩm không có trong map = không giới hạn. */
  limits: Record<string, number> | null;
}

export interface FlashProductOption { id: number; name: string }

/** Đổi mốc ISO (UTC) -> giá trị cho input datetime-local theo giờ
 *  của trình duyệt người quản trị. */
function isoToLocalInput(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Form tạo/sửa đợt Flash Sale. Giờ bắt đầu/kết thúc nhập theo GIỜ
 *  TRÌNH DUYỆT của người quản trị; lúc gửi, form đổi sang mốc ISO
 *  UTC (trường ẩn startsAtIso/endsAtIso) để server lưu đúng khoảnh
 *  khắc — không lệch múi giờ như form admin cũ. Chọn sản phẩm: "Tất
 *  cả" (productIds = null) hoặc tick từng sản phẩm cụ thể. */
export function FlashSaleDashForm({ initial, products }: { initial: FlashFormInitial; products: FlashProductOption[] }) {
  const editing = initial.id > 0;
  const [prodScope, setProdScope] = useState<"all" | "some">(initial.productIds ? "some" : "all");
  const startRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLInputElement>(null);
  const startIsoRef = useRef<HTMLInputElement>(null);
  const endIsoRef = useRef<HTMLInputElement>(null);

  const syncIso = () => {
    const s = startRef.current?.value ? new Date(startRef.current.value) : null;
    const e = endRef.current?.value ? new Date(endRef.current.value) : null;
    if (startIsoRef.current) startIsoRef.current.value = s && !isNaN(s.getTime()) ? s.toISOString() : "";
    if (endIsoRef.current) endIsoRef.current.value = e && !isNaN(e.getTime()) ? e.toISOString() : "";
  };

  return (
    <form action={saveFlashSaleAction} onSubmit={syncIso} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="id" value={initial.id || ""} />
      <input type="hidden" name="startsAtIso" ref={startIsoRef} />
      <input type="hidden" name="endsAtIso" ref={endIsoRef} />
      <div className="sm:col-span-2">
        <label className={labelCls}>Tên đợt</label>
        <input className={inputCls} name="name" required maxLength={120} defaultValue={initial.name} placeholder="Ví dụ: Sale cuối tuần" />
      </div>
      <div>
        <label className={labelCls}>Giảm (%)</label>
        <input className={inputCls} name="percent" type="number" min={1} max={100} step={1} required defaultValue={initial.percent || ""} placeholder="10" />
      </div>
      <div>
        <label className={labelCls}>Phạm vi áp dụng</label>
        <select className={inputCls} name="applyScope" defaultValue={initial.scope === "PREMIUM" ? "PREMIUM" : "ALL"}>
          <option value="ALL">Tất cả sản phẩm</option>
          <option value="PREMIUM">Chỉ sản phẩm Premium (catalog)</option>
        </select>
      </div>
      <div>
        <label className={labelCls}>Bắt đầu (giờ của bạn)</label>
        <input className={inputCls} name="startsAt" type="datetime-local" required ref={startRef} defaultValue={isoToLocalInput(initial.startsAtIso)} />
      </div>
      <div>
        <label className={labelCls}>Kết thúc (giờ của bạn)</label>
        <input className={inputCls} name="endsAt" type="datetime-local" required ref={endRef} defaultValue={isoToLocalInput(initial.endsAtIso)} />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>Sản phẩm được giảm</label>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" name="prodScope" value="all" checked={prodScope === "all"} onChange={() => setProdScope("all")} />
            Tất cả sản phẩm trong phạm vi
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="prodScope" value="some" checked={prodScope === "some"} onChange={() => setProdScope("some")} />
            Chỉ các sản phẩm chọn dưới đây
          </label>
        </div>
        <p className="mt-2 text-[13px] text-slate-500">
          Ô số bên phải mỗi sản phẩm là <b>giới hạn lượt sale</b> của sản phẩm đó trong đợt này — đơn áp giá sale sẽ trừ 1 lượt, đơn huỷ/hết hạn được bù lại. Để trống = không giới hạn.
        </p>
        <div className="mt-2 grid max-h-56 gap-1 overflow-y-auto rounded-[10px] border border-[#e4e9f2] p-3 sm:grid-cols-2">
          {products.map((p) => (
            <div key={p.id} className="flex items-center gap-2 text-sm">
              {prodScope === "some" ? (
                <input type="checkbox" name="productIds" value={p.id} defaultChecked={!!initial.productIds?.includes(p.id)} aria-label={`Áp dụng cho ${p.name}`} />
              ) : (
                <span className="w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <input
                type="number"
                name={`flimit-${p.id}`}
                min={1}
                step={1}
                placeholder="∞ lượt"
                defaultValue={initial.limits?.[String(p.id)] ?? ""}
                className="w-24 shrink-0 rounded-md border border-[#e4e9f2] px-2 py-1 text-right text-[13px]"
                aria-label={`Giới hạn lượt sale của ${p.name}`}
              />
            </div>
          ))}
          {products.length === 0 && <p className="text-sm text-slate-500">Chưa có sản phẩm nào đang bật bán.</p>}
        </div>
      </div>
      <div className="form-foot sm:col-span-2">
        {editing && <Link href="/tinklh/flash-sale" className={btnGhost}>Huỷ sửa</Link>}
        <button type="submit" className={btnPrimary}>{editing ? "Lưu thay đổi" : "Tạo đợt Flash Sale"}</button>
      </div>
    </form>
  );
}

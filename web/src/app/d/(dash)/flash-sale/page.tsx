import Link from "next/link";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { requireDashSession } from "@/lib/discord-dash";
import { dt } from "@/lib/format";
import { DashFlash, DashHead, btnDanger, btnGhost, cardCls } from "../ui";
import { deleteFlashSaleAction, toggleFlashSaleAction } from "./actions";
import { FlashSaleDashForm, type FlashFormInitial } from "./flash-form";

export const dynamic = "force-dynamic";

/** Quản trị FLASH SALE (khôi phục 2026-12-04 theo lệnh Tín xoá Stock
 *  Sale, đưa Flash Sale trở lại): một nhà duy nhất ở /tinklh — tạo /
 *  sửa / bật-tắt / xoá đợt giảm giá theo % trên giá gói, áp trong cửa
 *  sổ giờ của đợt qua đúng đường mua hiện hành (computeCartPayable +
 *  createPremiumOrder đọc lib/flash). Giá sale CHỈ áp khi đợt đang
 *  trong khung giờ và module Flash Sale đang bật — ngoài giờ khách
 *  trả giá gốc (fail-closed phía server). Không có giá cố định theo
 *  gói. GIỚI HẠN LƯỢT SALE theo sản phẩm có từ 2026-12-05 (lệnh
 *  Tín): admin đặt ở form (ô số cạnh mỗi sản phẩm), engine lib/flash
 *  trừ/bù nguyên tử theo đơn; cột "Lượt sale" dưới đây đọc thẳng
 *  FlashSaleUsage để đối chiếu. */
export default async function DashFlashSale({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; edit?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const [sales, products, settings] = await Promise.all([
    prisma.flashSale.findMany({ orderBy: [{ startsAt: "desc" }], take: 50 }),
    prisma.premiumProduct.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: [{ sort: "asc" }, { id: "asc" }] }),
    getSettings().catch(() => null),
  ]);
  // Lượt sale đã dùng theo đợt (chỉ đợt có đặt giới hạn mới cần hiện).
  const usageRows = sales.length
    ? await prisma.flashSaleUsage.findMany({ where: { saleId: { in: sales.map((x) => x.id) } }, select: { saleId: true, productId: true, used: true } }).catch(() => [])
    : [];
  const usageBySale = new Map<number, Map<number, number>>();
  for (const u of usageRows) {
    if (!usageBySale.has(u.saleId)) usageBySale.set(u.saleId, new Map());
    usageBySale.get(u.saleId)!.set(u.productId, u.used);
  }
  const parseLimits = (json: string | null): Map<number, number> => {
    const out = new Map<number, number>();
    if (!json) return out;
    try {
      const obj = JSON.parse(json) as Record<string, unknown>;
      for (const [k, v] of Object.entries(obj || {})) {
        const lim = Math.floor(Number(v));
        if (Number(k) > 0 && lim > 0) out.set(Number(k), lim);
      }
    } catch { /* limitsJson hỏng -> coi như không giới hạn */ }
    return out;
  };
  const now = new Date();
  const stateOf = (x: (typeof sales)[number]) =>
    !x.active ? { label: "Đã tắt", tone: "gray" }
    : now < x.startsAt ? { label: "Sắp chạy", tone: "amber" }
    : now > x.endsAt ? { label: "Đã kết thúc", tone: "gray" }
    : { label: "Đang chạy", tone: "green" };
  const countIds = (json: string | null) => {
    if (!json) return null;
    try { const a = JSON.parse(json); return Array.isArray(a) ? a.length : null; } catch { return null; }
  };
  const editing = sp.edit ? sales.find((x) => x.id === Number(sp.edit)) : undefined;
  const initial: FlashFormInitial = editing
    ? {
        id: editing.id,
        name: editing.name,
        percent: editing.percent,
        startsAtIso: editing.startsAt.toISOString(),
        endsAtIso: editing.endsAt.toISOString(),
        scope: editing.scope,
        productIds: editing.productIds ? (() => { try { const a = JSON.parse(editing.productIds!); return Array.isArray(a) ? a.map(Number) : null; } catch { return null; } })() : null,
        limits: editing.limitsJson ? (() => { const m = parseLimits(editing.limitsJson); return m.size ? Object.fromEntries(m) : null; })() : null,
      }
    : { id: 0, name: "", percent: 0, startsAtIso: "", endsAtIso: "", scope: "ALL", productIds: null, limits: null };
  const moduleOff = settings?.module_flashsale === "0";
  const cap = Number(settings?.flash_max_percent) || 0;

  return (
    <div>
      <DashHead title="Flash Sale" desc="Đợt giảm giá theo % trên giá gói trong khung giờ — giá sale áp qua đúng đường mua/checkout hiện hành, ngoài khung giờ tự về giá gốc." />
      <DashFlash msg={sp.msg} err={sp.err} />

      {moduleOff && (
        <div className="alert amber">
          <p>Module Flash Sale đang <b>TẮT</b> — các đợt dưới đây sẽ không áp giá cho tới khi bật lại module (Admin → Mô-đun).</p>
        </div>
      )}
      {cap > 0 && (
        <p className="mb-4 text-[13px] text-slate-500">Trần giảm hiệu lực hiện tại: <b>{cap}%</b> (cài ở mục Cài đặt — đợt đặt % cao hơn trần vẫn chỉ giảm tối đa {cap}% khi tính tiền).</p>
      )}

      <div className={`${cardCls} mb-4`}>
        <h2 className="mb-3 text-[15px] font-bold text-slate-800">{editing ? `Sửa đợt "${editing.name}"` : "Tạo đợt mới"}</h2>
        <FlashSaleDashForm key={editing?.id ?? "new"} initial={initial} products={products} />
      </div>

      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Đợt</th>
              <th>Giảm</th>
              <th>Khung giờ</th>
              <th>Phạm vi</th>
              <th>Lượt sale</th>
              <th>Trạng thái</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {sales.map((x) => {
              const st = stateOf(x);
              const n = countIds(x.productIds);
              const limits = parseLimits(x.limitsJson);
              const usedMap = usageBySale.get(x.id);
              let quotaText = "Không giới hạn";
              if (limits.size > 0) {
                let usedSum = 0, limitSum = 0;
                for (const [pid, lim] of limits) { usedSum += usedMap?.get(pid) || 0; limitSum += lim; }
                quotaText = `Đã dùng ${usedSum}/${limitSum} lượt (${limits.size} sản phẩm có hạn)`;
              }
              return (
                <tr key={x.id}>
                  <td className="font-semibold text-slate-800">{x.name}</td>
                  <td>{x.percent}%</td>
                  <td className="whitespace-nowrap text-slate-500">{dt(x.startsAt)} → {dt(x.endsAt)}</td>
                  <td className="text-slate-500">{x.scope === "PREMIUM" ? "Premium" : "Tất cả"}{n != null ? ` · ${n} sản phẩm` : " · mọi sản phẩm"}</td>
                  <td className="text-slate-500">{quotaText}</td>
                  <td><span className={`badge ${st.tone}`}><i />{st.label}</span></td>
                  <td>
                    <div className="row-acts">
                      <Link href={`/tinklh/flash-sale?edit=${x.id}`} className={btnGhost}>Sửa</Link>
                      <form action={toggleFlashSaleAction}>
                        <input type="hidden" name="id" value={x.id} />
                        <button type="submit" className={btnGhost}>{x.active ? "Tắt" : "Bật"}</button>
                      </form>
                      <form action={deleteFlashSaleAction}>
                        <input type="hidden" name="id" value={x.id} />
                        <button type="submit" className={btnDanger}>Xoá</button>
                      </form>
                    </div>
                  </td>
                </tr>
              );
            })}
            {sales.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">Chưa có đợt Flash Sale nào — tạo đợt đầu tiên ở form trên.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[13px] text-slate-500">Trang khách: <Link href="/flash-sale" className="font-semibold text-brand-600 hover:underline">/flash-sale</Link> — liệt kê hàng đang sale kèm đếm ngược; trang chủ cũng tự hiện khung Flash Sale khi có đợt đang chạy.</p>
    </div>
  );
}

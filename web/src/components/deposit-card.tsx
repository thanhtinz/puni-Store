"use client";
import { useEffect, useState } from "react";
import { CopyBtn } from "@/components/client";
import { I } from "@/components/ui";
import { createBntPayDepositAction } from "@/app/actions/user";
import { useLang } from "@/components/lang";

/** Thẻ Nạp tiền hợp nhất: chọn 1 phương thức — QR ngân hàng VNĐ qua SePay
 *  (GĐ3 — lệnh Tín 2026-11-28: tiền lõi là VNĐ nguyên, khách nhập thẳng
 *  số VNĐ muốn nạp; webhook cộng đúng số VNĐ của lệnh) / USDT qua BNT Pay
 *  (khách nhập VNĐ, quy đổi sang USDT CHỈ tại cổng theo tỉ giá USDT).
 *  Bố cục 2 THẺ TÁCH HẲN (lệnh Tín 2026-11-10): thẻ trái = lưới phương thức
 *  + form của phương thức đang chọn, thẻ phải = panel của phương thức đó.
 *  Riêng QR ngân hàng là luồng 2 BƯỚC: nhập số tiền + bấm "Nạp tiền" ở thẻ
 *  trái thì panel QR (kèm đúng số VNĐ phải chuyển) mới hiện ở thẻ phải. */
type BankInfo = { name: string; account: string; holder: string; qr: string; content: string; min: number };
type BntPayPending = { code: string; checkoutUrl: string | null; paymentAddress: string | null; cryptoAmount: string | null; network: string; expiresAt: string | null; status: string };
type UsdtInfo = { minUsd: number; rate: number; defaultNetwork: string; networks: string[]; pending: BntPayPending | null };
type MethodKey = "sepay" | "usdt";
type BonusTier = { from: number; percent: number };

/** Số VNĐ hiển thị kiểu Việt Nam (257.390đ) — đây là số tiền chuyển khoản
 *  ngân hàng VN nên luôn theo định dạng VN, không theo tiền tệ hệ thống. */
const vndFmt = (n: number) => `${Math.round(n).toLocaleString("vi-VN")}đ`;

/** URL VietQR kèm số tiền: giữ NGUYÊN mẫu URL server đã sinh (chỉ thay/điền
 *  tham số amount) — URL không có amount thì thêm vào cuối, URL đã có
 *  amount=0 thì thay đúng con số đó. QR do admin tự tải lên (không phải
 *  vietqr.io) giữ nguyên, không gắn tham số lạ. Số tiền ở đây là VNĐ. */
function qrWithAmount(qr: string, amount: number): string {
  if (!qr || amount <= 0 || !qr.includes("vietqr.io")) return qr;
  if (/[?&]amount=/.test(qr)) return qr.replace(/([?&]amount=)[^&]*/, `$1${amount}`);
  return `${qr}${qr.includes("?") ? "&" : "?"}amount=${amount}`;
}

/** Thời hạn hiệu lực của mã QR nạp ngân hàng: 15 PHÚT cố định theo tài liệu
 *  chính thức của SePay — trang "Tạo trang QR thanh toán"
 *  (https://developer.sepay.vn/vi/sepay-webhooks/tao-qr-va-form-thanh-toan),
 *  mẫu tham chiếu của SePay đặt `const deadline = Date.now() + 15 * 60_000`.
 *  Đây là giá trị theo tài liệu nhà cung cấp — KHÔNG phải cấu hình nghiệp
 *  vụ nên không đưa vào setting admin. Hết giờ chỉ đổi HIỂN THỊ (QR mờ +
 *  trạng thái hết hạn): webhook SePay vẫn cộng tiền theo nội dung CK bất cứ
 *  khi nào tiền về, đồng hồ này không chặn cộng tiền. */
const QR_DEADLINE_MS = 15 * 60_000;

export function DepositCard({ bank, banks, usdt, tiers }: { bank?: BankInfo | null; banks?: BankInfo[]; usdt?: UsdtInfo | null; tiers?: BonusTier[] }) {
  const { t, m } = useLang();
  const bankList: BankInfo[] = banks && banks.length ? banks : bank ? [bank] : [];
  const [bankIdx, setBankIdx] = useState(0);
  const curBank: BankInfo | null = bankList[Math.min(bankIdx, Math.max(0, bankList.length - 1))] || null;
  const methods: { key: MethodKey; brand: React.ReactNode; desc: string }[] = [
    ...(curBank ? [{ key: "sepay" as const, brand: <span className="text-slate-800">{t("QR ngân hàng")}</span>, desc: t("Ngân hàng · cộng tự động") }] : []),
    ...(usdt ? [{ key: "usdt" as const, brand: <span className="text-slate-800">USDT (BNT Pay)</span>, desc: t("Stablecoin · cộng tự động") }] : []),
  ];
  const [method, setMethod] = useState<MethodKey>(methods[0]?.key || "sepay");
  const [vndAmt, setVndAmt] = useState("260000");
  // Luồng 2 bước của QR ngân hàng: bankConfirmed = LỆNH NẠP đã tạo ở máy
  // chủ (mã lệnh + số VNĐ khoá trong lệnh); chuyển phương thức là reset
  // bước ngân hàng.
  const [bankVnd, setBankVnd] = useState("260000");
  const [bankConfirmed, setBankConfirmed] = useState<{ vnd: number; code: string } | null>(null);
  const [bankErr, setBankErr] = useState("");
  const [bankBusy, setBankBusy] = useState(false);
  const selectMethod = (k: MethodKey) => {
    setMethod(k);
    if (k !== "sepay") { setBankConfirmed(null); setBankErr(""); }
  };
  const confirmBank = async () => {
    if (!curBank || bankBusy) return;
    const vndVal = Math.floor(parseFloat(bankVnd) || 0);
    if (!vndVal || vndVal < curBank.min) { setBankErr(`${t("Số tiền nạp tối thiểu là")} ${vndFmt(curBank.min)}`); setBankConfirmed(null); return; }
    setBankErr("");
    setBankBusy(true);
    try {
      // Tạo LỆNH NẠP ở máy chủ: số VNĐ khoá vào lệnh lúc này; khách
      // chuyển đúng số VNĐ của lệnh thì webhook cộng đúng số đó.
      const r = await fetch("/api/deposits/sepay-intent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount_vnd: vndVal }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.ok) { setBankErr(j?.error || t("Không tạo được lệnh nạp, vui lòng thử lại")); setBankConfirmed(null); return; }
      setBankConfirmed({ vnd: j.amount_vnd, code: j.deposit_code });
      setQrCycle((c) => c + 1);
    } catch {
      setBankErr(t("Không tạo được lệnh nạp, vui lòng thử lại"));
      setBankConfirmed(null);
    } finally {
      setBankBusy(false);
    }
  };
  // Thưởng theo mốc — cùng công thức calcBonus phía server (tính trên VNĐ).
  const bonusVnd = bankConfirmed ? Math.floor((bankConfirmed.vnd * (tiers || []).reduce((p, tr) => (bankConfirmed.vnd >= tr.from && tr.percent > p ? tr.percent : p), 0)) / 100) : 0;
  // Đếm ngược + polling trạng thái LỆNH (mẫu tài liệu SePay: hỏi mỗi 3 giây).
  const [qrCycle, setQrCycle] = useState(0);
  const [qrLeft, setQrLeft] = useState<number | null>(null);
  const [qrPaid, setQrPaid] = useState(false);
  useEffect(() => {
    if (method !== "sepay" || bankConfirmed === null || !curBank) {
      setQrLeft(null); setQrPaid(false);
      return;
    }
    let stopped = false;
    setQrPaid(false);
    const deadline = Date.now() + QR_DEADLINE_MS;
    const tick = () => setQrLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    tick();
    const iv = setInterval(tick, 500);
    const pollIv = setInterval(async () => {
      if (Date.now() >= deadline) { clearInterval(pollIv); return; }
      try {
        const r = await fetch(`/api/deposits/bank-status?code=${encodeURIComponent(bankConfirmed.code)}`);
        const j = await r.json();
        if (!stopped && j && j.ok && j.paid) { setQrPaid(true); clearInterval(pollIv); }
      } catch { /* lỗi mạng thoáng qua — chu kỳ 3 giây sau thử lại */ }
    }, 3000);
    return () => { stopped = true; clearInterval(iv); clearInterval(pollIv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method, bankConfirmed, qrCycle, bankIdx]);
  const qrExpired = qrLeft !== null && qrLeft <= 0 && !qrPaid;
  const qrMmSs = qrLeft !== null ? `${String(Math.floor(qrLeft / 60)).padStart(2, "0")}:${String(qrLeft % 60).padStart(2, "0")}` : "15:00";
  const isUsdt = method === "usdt";

  if (methods.length === 0) {
    return <div className="card p-6"><h2 className="font-bold text-slate-900 mb-2">{t("Nạp tiền")}</h2><p className="text-sm text-slate-500">{t("Admin chưa cấu hình phương thức nạp nào. Vui lòng liên hệ hỗ trợ.")}</p></div>;
  }

  return (
    <div>
      <h2 className="font-bold text-slate-900 mb-4">{t("Nạp tiền")}</h2>
      <div className="grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start">
        <div className="card p-6" data-col="methods">
          <label className="lbl">{t("Phương thức thanh toán")}</label>
          <div className={`grid gap-3 ${methods.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
            {methods.map((mm) => {
              const active = method === mm.key;
              return (
                <button key={mm.key} type="button" onClick={() => selectMethod(mm.key)}
                  className={`text-left border rounded-2xl p-3.5 transition ${active ? "border-brand-600 bg-brand-50 ring-1 ring-brand-600" : "border-slate-200 hover:border-slate-300"}`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-extrabold">{mm.brand}</span>
                    <span className={`w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center ${active ? "border-brand-600" : "border-slate-300"}`}>
                      {active && <span className="w-2.5 h-2.5 rounded-full bg-brand-600" />}
                    </span>
                  </span>
                  <span className="block text-xs text-slate-400 mt-1">{mm.desc}</span>
                </button>
              );
            })}
          </div>
          {method === "sepay" && curBank && (
            <div className="mt-5 border-t border-dashed pt-5">
              <label className="lbl">{t("Số tiền nạp (VNĐ)")}</label>
              <input
                className="inp" type="number" min={0} step="1000" name="bankVnd" placeholder="260000"
                value={bankVnd}
                onChange={(e) => { setBankVnd(e.target.value); if (bankErr) setBankErr(""); }}
              />
              <div className="text-sm mt-2 text-slate-500">
                {t("Số VNĐ cần chuyển:")} <b className="text-emerald-700">{vndFmt(Math.floor(parseFloat(bankVnd) || 0))}</b>
                <span className="block text-xs text-slate-400 mt-1">{t("Nạp tối thiểu")}: {vndFmt(curBank.min)}</span>
              </div>
              {bankErr && <p className="text-sm text-rose-600 mt-2">{bankErr}</p>}
              <button type="button" className="btn-primary w-full mt-4" onClick={confirmBank} disabled={bankBusy}>{bankBusy ? t("Đang tạo lệnh…") : t("Nạp tiền")}</button>
            </div>
          )}
          {isUsdt && usdt && !usdt.pending && (
            <form action={createBntPayDepositAction} className="mt-5 border-t border-dashed pt-5">
              <div>
                <label className="lbl">{t("Số tiền nạp (VNĐ)")}</label>
                <input className="inp" name="vnd" type="number" min={0} step="1000" required value={vndAmt} onChange={(e) => setVndAmt(e.target.value)} />
                <div className="text-sm mt-2 text-slate-500">{t("Tương đương ≈")} <b className="text-emerald-700">{usdt.rate > 0 ? ((parseFloat(vndAmt) || 0) / usdt.rate).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—"} USDT</b></div>
              </div>
              <div className="mt-4">
                <label className="lbl">{t("Mạng")}</label>
                <select className="inp" name="network" defaultValue={usdt.defaultNetwork}>
                  {usdt.networks.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <button className="btn-primary w-full mt-5">{t("Tạo phiên nạp USDT")}</button>
            </form>
          )}
        </div>
        {(method !== "sepay" || !curBank || bankConfirmed !== null) && (
        <div className="card p-6 min-w-0" data-col="panel">
          {method === "sepay" && curBank && bankConfirmed !== null && (
            <div>
              {bankList.length > 1 && (
                <div className="mb-5 flex flex-wrap gap-2">
                  {bankList.map((b, i) => (
                    <button key={i} type="button" onClick={() => setBankIdx(i)} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${i === bankIdx ? "bg-brand-600 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"}`}>{b.name}</button>
                  ))}
                </div>
              )}
              <div className="mx-auto w-full max-w-3xl">
                <div>
                  {curBank.qr ? (
                    <div className="relative mx-auto h-[200px] w-[200px]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={qrWithAmount(curBank.qr, bankConfirmed.vnd)} alt={t("VietQR nạp tiền")} className="h-[200px] w-[200px] rounded-2xl border border-slate-200 object-contain bg-white" />
                      {qrExpired && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 rounded-2xl bg-white/90 px-3 text-center">
                          <span className="text-sm font-bold text-rose-600">{t("Mã QR đã hết hạn")}</span>
                          <button type="button" className="btn-primary !px-4 !py-2 text-sm" onClick={() => setQrCycle((c) => c + 1)}>{t("Tạo mã mới")}</button>
                        </div>
                      )}
                    </div>
                  ) : null}
                  <div className="mt-4 text-center">
                    {qrPaid ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3.5 py-1.5 text-[13px] font-bold text-emerald-800">
                        <span className="[&>svg]:h-4 [&>svg]:w-4">{I.check}</span>{t("Thanh toán thành công")}
                      </span>
                    ) : qrExpired ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-3.5 py-1.5 text-[13px] font-bold text-rose-700">
                        <span className="[&>svg]:h-4 [&>svg]:w-4">{I.clock}</span>{t("Đơn hàng đã hết hạn")}
                      </span>
                    ) : (
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-bold ${qrLeft !== null && qrLeft <= 60 ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>
                        <span className="[&>svg]:h-4 [&>svg]:w-4">{I.clock}</span>{t("Đang chờ thanh toán")} · {qrMmSs}
                      </span>
                    )}
                  </div>
                  <div className="mt-7" data-payinfo="1">
                    <div className="flex items-center gap-2 text-[13px] font-bold uppercase tracking-wider text-slate-400">
                      <span className="[&>svg]:h-[18px] [&>svg]:w-[18px]">{I.wallet}</span>{t("Thành phần thanh toán")}
                    </div>
                    <div className="mt-4 space-y-3.5 text-sm">
                      <PayRow k={t("Ngân hàng")} v={curBank.name} cls="font-bold text-slate-900" />
                      <PayRow k={t("Số tài khoản")} v={curBank.account} copy cls="font-bold text-brand-600" />
                      <PayRow k={t("Chủ sở hữu")} v={curBank.holder} cls="font-bold text-slate-900" />
                      <PayRow k={t("Nội dung")} v={curBank.content} copy cls="font-extrabold text-rose-600" />
                    </div>
                    <div className="my-5 border-t border-slate-200" />
                    <div className="space-y-3.5 text-sm">
                      <PayRow k={t("Số tiền nạp")} v={vndFmt(bankConfirmed.vnd)} cls="font-semibold text-slate-800" />
                      <PayRow k={t("Thưởng nạp")} v={`+${vndFmt(bonusVnd)}`} cls={bonusVnd > 0 ? "font-semibold text-emerald-600" : "font-semibold text-slate-500"} />
                      <div className="flex items-center justify-between gap-3 pt-1" data-payrow="1">
                        <span className="text-[15px] font-bold text-slate-900">{t("Thực nhận")}</span>
                        <span className="text-[22px] font-extrabold leading-none text-brand-600">+{vndFmt(bankConfirmed.vnd + bonusVnd)}</span>
                      </div>
                    </div>
                    <div className="mt-6 flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5">
                      <span className="mt-0.5 shrink-0 text-slate-400 [&>svg]:h-5 [&>svg]:w-5">{I.info}</span>
                      <p className="text-sm leading-relaxed text-slate-600">{t("Tự động cộng tiền sau 1-3 phút. Nếu quá thời gian quy định hãy liên hệ CSKH.")}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
          {isUsdt && usdt && (
            usdt.pending ? (
              <BntPayPendingPanel p={usdt.pending} />
            ) : (
              <p className="text-sm leading-relaxed text-slate-500">{t("Nhập số VNĐ muốn nạp — hệ thống quy đổi sang USDT tại cổng BNT Pay theo tỉ giá USDT hiện tại, tiền cộng tự động khi giao dịch được xác nhận.")}{t(" · Tối thiểu ")}{usdt.minUsd} USDT.</p>
            )
          )}
        </div>
        )}
      </div>
    </div>
  );
}

/** Một hàng của khối "Thành phần thanh toán" dưới QR ngân hàng: nhãn trái,
 *  giá trị phải (kiểu chữ/màu truyền qua cls), nút chép tuỳ chọn. */
function PayRow({ k, v, copy, cls }: { k: string; v: string; copy?: boolean; cls?: string }) {
  const { t } = useLang();
  return (
    <div className="flex items-center justify-between gap-3" data-payrow="1">
      <span className="shrink-0 text-slate-500">{k}</span>
      <span className={`flex items-center gap-1.5 text-right ${cls || "font-semibold text-slate-800"}`}>{v}{copy && <CopyBtn embedded text={v} label={t("Chép")} />}</span>
    </div>
  );
}

function Row({ k, v, copy, strong, mono }: { k: string; v: string; copy?: boolean; strong?: boolean; mono?: boolean }) {
  const { t } = useLang();
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-slate-500">{k}</dt>
      <dd className={`flex items-center gap-1.5 ${mono ? "font-mono text-[13px] break-all" : ""} ${strong ? "font-extrabold text-brand-700" : "font-semibold text-slate-800"}`}>{v}{copy && <CopyBtn embedded text={v} label={t("Chép")} />}</dd>
    </div>
  );
}

/** Phiên nạp USDT đang chờ: nút mở trang thanh toán BNT Pay, địa chỉ + số lượng
 *  chính xác cho chuyển tay, đếm ngược hết hạn và tự hỏi trạng thái mỗi 10 giây. */
function BntPayPendingPanel({ p }: { p: BntPayPending }) {
  const { t } = useLang();
  const [remain, setRemain] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!p.expiresAt) return;
    const tick = () => {
      const ms = new Date(p.expiresAt as string).getTime() - Date.now();
      if (ms <= 0) { setRemain("00:00"); return; }
      const sec = Math.floor(ms / 1000);
      setRemain(`${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`);
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [p.expiresAt]);
  useEffect(() => {
    if (done) return;
    const iv = setInterval(async () => {
      try {
        const r = await fetch(`/api/deposits/bntpay-status?code=${encodeURIComponent(p.code)}`);
        const j = await r.json();
        if (j.status === "APPROVED") { setDone(true); setTimeout(() => window.location.reload(), 1500); }
      } catch { /* thử lại ở chu kỳ sau */ }
    }, 10000);
    return () => clearInterval(iv);
  }, [p.code, done]);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[13px] font-bold ${done ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
          {done ? t("Đã cộng tiền vào ví") : `${t("Đang chờ thanh toán")} · ${p.code}`}
        </span>
        {remain && !done && <span className="text-sm font-semibold text-slate-500">{t("Hết hạn sau")} {remain}</span>}
      </div>
      {p.checkoutUrl && !done && (
        <a href={p.checkoutUrl} target="_blank" rel="noreferrer" className="btn-primary mb-4 inline-block">{t("Mở trang thanh toán BNT Pay")}</a>
      )}
      <dl className="space-y-3 text-sm max-w-xl">
        <Row k={t("Mạng")} v={p.network} />
        {p.cryptoAmount && <Row k={t("Số USDT cần chuyển")} v={p.cryptoAmount} strong />}
        {p.paymentAddress && <Row k={t("Địa chỉ nhận")} v={p.paymentAddress} copy mono />}
      </dl>
      <p className="text-xs text-slate-400 mt-4">{t("Chuyển đúng mạng và đúng số lượng — tiền tự cộng vào ví khi giao dịch được xác nhận.")}</p>
    </div>
  );
}

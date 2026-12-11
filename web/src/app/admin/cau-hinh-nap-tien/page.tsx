import { prisma } from "@/lib/db";
import { vndInput } from "@/lib/format";
import { requireAdminPage } from "@/lib/auth";
import { getSettings, siteUrlFromSettings } from "@/lib/settings";
import { PageHead, Flash, Badge } from "@/components/ui";
import { CopyBtn } from "@/components/client";
import { adminSaveMethodsAction, adminBoltcoinPingAction } from "@/app/actions/admin";
import { getServerI18n } from "@/lib/lang-server";
import { AdminFamilyTabs } from "@/components/admin-tabs";
import { BonusTiersEditor } from "@/components/settings-editors";

export const dynamic = "force-dynamic";

type TestLog = { at: string; ok: boolean; detail: string };
const parseTestLog = (raw?: string): TestLog | null => {
  try {
    const j = JSON.parse(raw || "");
    return j && j.at ? (j as TestLog) : null;
  } catch {
    return null;
  }
};

/** Dòng "lần kiểm tra gần nhất" dưới nút test của mỗi thẻ cổng (log lưu ở Settings). */
function TestLogLine({ raw, L, Ld }: { raw?: string; L: (t: string) => string; Ld: (t: string) => string }) {
  const log = parseTestLog(raw);
  if (!log) return null;
  return (
    <p className="text-xs leading-relaxed text-slate-400">
      {L("Lần kiểm tra gần nhất")}: {new Date(log.at).toLocaleString("vi-VN")} ·{" "}
      <b className={log.ok ? "text-emerald-600" : "text-rose-600"}>{log.ok ? L("Đạt") : L("Chưa đạt")}</b>
      {log.detail ? ` — ${Ld(log.detail)}` : ""}
    </p>
  );
}

/** Cặp tick mục đích của 1 method: "Nạp vào ví" (= setting *_enabled cũ) và
 *  "Thanh toán trực tiếp" (= direct_*_enabled). Hai tick ĐỘC LẬP: method có
 *  thể phục vụ một hoặc cả hai mục đích; cả hai tắt = method không dùng nữa. */
function PurposeTicks({ walletKey, walletOn, directKey, directOn, walletDesc, directDesc, L }: {
  walletKey: string; walletOn: boolean; directKey: string; directOn: boolean;
  walletDesc: string; directDesc: string; L: (t: string) => string;
}) {
  const box = "flex cursor-pointer items-start gap-2.5 rounded-xl bg-slate-50 px-3.5 py-3";
  const cb = "mt-0.5 h-5 w-5 shrink-0 accent-brand-600";
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      <label className={box}>
        <input type="hidden" name={`${walletKey}_present`} value="1" />
        <input type="checkbox" name={walletKey} value="1" defaultChecked={walletOn} className={cb} />
        <span>
          <span className="block text-sm font-bold text-slate-800">{L("Nạp vào ví")}</span>
          <span className="mt-0.5 block text-[13px] leading-relaxed text-slate-500">{walletDesc}</span>
        </span>
      </label>
      <label className={box}>
        <input type="hidden" name={`${directKey}_present`} value="1" />
        <input type="checkbox" name={directKey} value="1" defaultChecked={directOn} className={cb} />
        <span>
          <span className="block text-sm font-bold text-slate-800">{L("Thanh toán trực tiếp")}</span>
          <span className="mt-0.5 block text-[13px] leading-relaxed text-slate-500">{directDesc}</span>
        </span>
      </label>
    </div>
  );
}

/** Cấu hình nạp tiền: SePay (QR ngân hàng VNĐ — tiền lõi là VNĐ nguyên
 *  từ GĐ3, khách chuyển đúng số VNĐ của lệnh) + USDT
 *  qua Boltcoin (API tương thích Boltcoin; URL gốc đặt ở tab Boltcoin — đã
 *  trỏ https://api.boltcoin.co theo lệnh Tín 2026-11-14). Trang CHIA TAB theo
 *  từng phần (lệnh Tín 2026-11-14: trang dài chia tab cho gọn). */
export default async function AdminMethodConfig( { searchParams: searchParamsPromise }: { searchParams: Promise<{ msg?: string; err?: string; tab?: string }> }) {
  const searchParams = await searchParamsPromise;
  await requireAdminPage();
  const { L, Ld, M } = await getServerI18n(null);
  const s = await getSettings();
  // Thưởng nạp theo mốc — chuyển từ trang Khuyến mãi về đây theo lệnh Tín
  // 2026-11-15 (mốc thưởng thuộc cấu hình nạp tiền, chung nhà với nạp tối thiểu).
  const bonusTiers: { from: number; percent: number }[] = (() => {
    try {
      const a = JSON.parse(s.deposit_bonus_tiers || "[]");
      return Array.isArray(a) ? a.map((t: any) => ({ from: parseInt(String(t.from)) || 0, percent: parseFloat(String(t.percent)) || 0 })).filter((t) => t.from > 0) : [];
    } catch { return []; }
  })();
  const topTier = bonusTiers.length ? bonusTiers.reduce((a, b) => (b.percent > a.percent ? b : a)) : null;
  const base = siteUrlFromSettings(s) || "https://your-domain.vn";
  // URL webhook trên miền gốc (toàn bộ subdomain đã bỏ 2026-11-21).
  const whBase = base;
  const back = "/admin/cau-hinh-nap-tien";
  const TAB_IDS = ["sepay", "boltcoin", "policy"] as const;
  const activeTab = (TAB_IDS as readonly string[]).includes(searchParams.tab || "") ? (searchParams.tab as string) : "sepay";
  const backT = (t: string) => `${back}?tab=${t}`;
  return (
    <div>
      <PageHead title={L("Cấu hình nạp tiền")} />
      <Flash msg={searchParams.msg ? Ld(searchParams.msg) : undefined} err={searchParams.err ? Ld(searchParams.err) : undefined} />
              <AdminFamilyTabs
        key={activeTab}
        initial={activeTab}
        tabs={[
          { id: "sepay", label: "SePay (QR ngân hàng)", content: (
<form action={adminSaveMethodsAction} className="card space-y-4 p-6">
          <input type="hidden" name="back" value={backT("sepay")} />
          <div className="flex items-center justify-between">
            <div className="font-bold text-slate-900">QR ngân hàng qua SePay</div>
            {s.sepay_secret ? <Badge cls="bg-emerald-100 text-emerald-800">{L("Đã có secret")}</Badge> : <Badge cls="bg-rose-100 text-rose-700">{L("Chưa có secret")}</Badge>}
          </div>
          <div>
            <label className="lbl">{L("URL webhook (dán vào SePay)")}</label>
            <div className="relative">
              <input className="inp font-mono !text-xs pr-11" readOnly value={`${whBase}/api/webhooks/sepay`} />
              <span className="absolute right-1.5 top-1/2 -translate-y-1/2"><CopyBtn embedded text={`${whBase}/api/webhooks/sepay`} /></span>
            </div>
          </div>
          <div>
            <label className="lbl">{L("Secret webhook (API Key của SePay)")} {s.sepay_secret && <span className="font-semibold text-emerald-600">{L("— đã lưu")}</span>}</label>
            <input className="inp" name="sepay_secret" type="password" autoComplete="off" placeholder={s.sepay_secret ? L("Để trống = giữ nguyên") : L("Dán API Key từ SePay vào đây")} />
          </div>
          <div>
            <label className="lbl">{L("Cách xác thực webhook")}</label>
            <select className="inp" name="sepay_auth_type" defaultValue={s.sepay_auth_type === "hmac" ? "hmac" : "apikey"}>
              <option value="apikey">API Key</option>
              <option value="hmac">HMAC-SHA256 (SePay khuyến nghị)</option>
            </select>
            <p className="mt-1 text-xs text-slate-400">{L("Phải chọn trùng cách xác thực đã chọn khi tạo webhook bên SePay — ví dụ webhook bên SePay đặt HMAC-SHA256 thì ở đây cũng chọn HMAC-SHA256 và ô Secret ở trên dán Secret Key ký HMAC của webhook đó.")}</p>
          </div>
          <div>
            <label className="lbl">{L("API Token đối soát tự động")} {s.sepay_api_token && <span className="font-semibold text-emerald-600">{L("— đã lưu")}</span>}</label>
            <input className="inp" name="sepay_api_token" type="password" autoComplete="off" placeholder={s.sepay_api_token ? L("Để trống = giữ nguyên") : L("Dán API Token từ SePay → API Access")} />
            <p className="mt-1 text-xs text-slate-400">{L("Mỗi 10 phút hệ thống tự kéo các giao dịch SePay báo gửi webhook thất bại về cộng tiền theo đúng quy tắc khớp lệnh như webhook — ví dụ webhook mất lúc 9h05 thì tới 9h15 tiền vẫn vào ví khách; chưa lưu token thì đối soát đang tắt.")}</p>
          </div>
          <div>
            <label className="lbl">{L("Tiền tố mã nạp tiền")}</label>
            <input className="inp" name="deposit_prefix" defaultValue={s.deposit_prefix} placeholder="SMM" maxLength={10} />
            <p className="mt-1 text-xs text-slate-400">{L("Chữ đứng trước mã nạp trong nội dung chuyển khoản — ví dụ tiền tố BNT thì khách nạp ghi nội dung “BNT ABC123”.")}</p>
          </div>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-slate-50 px-3.5 py-3">
            <input type="hidden" name="sepay_enabled_present" value="1" />
            <input type="checkbox" name="sepay_enabled" value="1" defaultChecked={s.sepay_enabled !== "0"} className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" />
            <span>
              <span className="block text-sm font-bold text-slate-800">{L("Nạp vào ví")}</span>
              <span className="mt-0.5 block text-[13px] leading-relaxed text-slate-500">{L("Hiện QR ngân hàng ở trang nạp tiền và cộng tiền khi webhook SePay báo giao dịch đến.")}</span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-slate-50 px-3.5 py-3">
            <input type="hidden" name="direct_sepay_enabled_present" value="1" />
            <input type="checkbox" name="direct_sepay_enabled" value="1" defaultChecked={s.direct_sepay_enabled === "1"} className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" />
            <span>
              <span className="block text-sm font-bold text-slate-800">{L("Thanh toán trực tiếp khi mua hàng")}</span>
              <span className="mt-0.5 block text-[13px] leading-relaxed text-slate-500">{L("Hiện QR ngân hàng ở bước thanh toán của giỏ hàng — khách chuyển khoản theo mã phiên, đơn chỉ tạo khi tiền về khớp.")}</span>
            </span>
          </label>
          <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-500">{L("Tài khoản ngân hàng nhận tiền quản lý ở mục Ngân hàng trong menu Tài chính.")}</p>
          <div><button className="btn-primary !py-2.5">{L("Lưu SePay")}</button></div>
        </form>
          ) },
          { id: "boltcoin", label: "Boltcoin (USDT)", content: (
<form action={adminSaveMethodsAction} className="card space-y-4 p-6">
          <input type="hidden" name="back" value={backT("boltcoin")} />
          <div className="flex items-center justify-between">
            <div className="font-bold text-slate-900">USDT qua Boltcoin</div>
            {s.boltcoin_enabled === "1" ? <Badge cls="bg-emerald-100 text-emerald-800">{L("Đang bật")}</Badge> : <Badge cls="bg-slate-100 text-slate-500">{L("Đang tắt")}</Badge>}
          </div>
          <div><label className="lbl">{L("API key (Boltcoin)")}</label><input className="inp" type="password" name="boltcoin_api_key" placeholder={s.boltcoin_api_key ? "•••••••• (đã đặt — nhập để thay)" : "Dán API key từ Boltcoin"} autoComplete="off" /></div>
          <div>
            <label className="lbl">{L("URL API cổng (Boltcoin)")}</label>
            <input className="inp font-mono !text-xs" name="boltcoin_api_url" defaultValue={s.boltcoin_api_url} placeholder="https://api.boltcoin.co" />
            <p className="mt-1 text-xs text-slate-400">{L("Gốc API của cổng thanh toán Boltcoin.")}</p>
          </div>
          <div><label className="lbl">{L("Webhook secret (khoá ký HMAC)")}</label><input className="inp" type="password" name="boltcoin_webhook_secret" placeholder={s.boltcoin_webhook_secret ? "•••••••• (đã đặt — nhập để thay)" : "whsec_..."} autoComplete="off" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="lbl">{L("Mạng mặc định")}</label>
              <select className="inp" name="boltcoin_default_network" defaultValue={s.boltcoin_default_network || "TRON"}>
                {["TRON", "BSC", "ETHEREUM", "POLYGON", "SOLANA", "BASE"].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div><label className="lbl">{L("Phiên hết hạn sau (phút)")}</label><input className="inp" name="boltcoin_expires_minutes" type="number" min={15} max={60} defaultValue={s.boltcoin_expires_minutes || "30"} /><p className="mt-1 text-xs text-slate-400">{L("Theo chuẩn cổng: expiredMinutes chỉ nhận 15–60 phút.")}</p></div>
            <div><label className="lbl">{L("Số USDT tối thiểu mỗi lần nạp")}</label><input className="inp" name="usdt_min" type="number" min={0} step="0.1" defaultValue={s.usdt_min} /></div>
          </div>
          <div>
            <label className="lbl">{L("Các mạng cho phép nạp")}</label>
            <input type="hidden" name="boltcoin_networks_present" value="1" />
            <div className="flex flex-wrap gap-2">
              {([
                { code: "TRON", name: "Tron" },
                { code: "ETHEREUM", name: "Ethereum" },
                { code: "BSC", name: "BNB Chain" },
                { code: "POLYGON", name: "Polygon" },
                { code: "BASE", name: "Base" },
                { code: "SOLANA", name: "Solana" },
              ] as const).map((n) => {
                const selected = String(s.boltcoin_networks || "TRON").split(",").map((x) => x.trim().toUpperCase()).includes(n.code);
                return (
                  <label key={n.code} className="cursor-pointer">
                    <input type="checkbox" name="boltcoin_networks" value={n.code} defaultChecked={selected} className="peer sr-only" />
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-500 transition peer-checked:border-brand-600 peer-checked:bg-brand-600 peer-checked:text-white">
                      <span className="font-extrabold tracking-wide">{n.code}</span>
                      <span className="font-medium opacity-70">· {n.name}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs text-slate-400">{L("Bấm để chọn — không cần gõ tay mã mạng. Chỉ hiện các mạng đã cấu hình ví nhận trong dashboard Boltcoin.")}</p>
          </div>
          <div>
            <label className="lbl">{L("Cách khách trả USDT")}</label>
            <select className="inp" name="boltcoin_payment_method" defaultValue={s.boltcoin_payment_method || "MANUAL_TRANSFER"}>
              <option value="MANUAL_TRANSFER">{L("Chuyển khoản thủ công tới địa chỉ ví hiển thị")}</option><option value="WALLET">{L("Trang thanh toán Boltcoin")}</option>
            </select>
            <p className="mt-1 text-xs text-slate-400">{L("Thủ công: khách tự chuyển USDT tới địa chỉ ví hiện ở bước thanh toán. Trang Boltcoin: khách được đưa sang trang thanh toán của Boltcoin để trả.")}</p>
          </div>
          <div>
            <label className="lbl">{L("URL webhook (dán vào Boltcoin → Integrations → API)")}</label>
            <input className="inp" readOnly value={`${whBase}/api/webhooks/boltcoin`} />
          </div>
          <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-500">{L("Cổng không giữ tiền — USDT về thẳng ví nhận đã cấu hình trong dashboard cổng; tiền cộng cho khách theo số thực nhận khi giao dịch đủ xác nhận.")}</p>
          <PurposeTicks
            walletKey="boltcoin_enabled" walletOn={s.boltcoin_enabled === "1"}
            directKey="direct_boltcoin_enabled" directOn={s.direct_boltcoin_enabled === "1"}
            walletDesc={L("Hiện nạp USDT ở trang nạp tiền.")}
            directDesc={L("Khách mua giỏ hàng trả thẳng bằng USDT qua Boltcoin (mạng mặc định ở trên), không qua ví.")}
            L={L}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-primary !py-2.5">{L("Lưu Boltcoin")}</button>
            <button formAction={adminBoltcoinPingAction} className="btn-ghost !py-2.5" title={L("Gọi thử endpoint ping bằng API key và khoá ký ở trên (hoặc đã lưu)")}>{L("Kiểm tra kết nối")}</button>
          </div>
          <TestLogLine raw={s.gateway_test_boltcoin} L={L} Ld={Ld} />
        </form>
          ) },
          { id: "policy", label: "Chính sách nạp", content: (
<>
<form action={adminSaveMethodsAction} className="card space-y-4 p-6">
          <input type="hidden" name="back" value={backT("policy")} />
          <div className="font-bold text-slate-900">{L("Chính sách nạp tiền")}</div>
          <div><label className="lbl">{L("Nạp tối thiểu (VNĐ)")}</label><input className="inp" name="deposit_min" type="number" step="1" min="0" defaultValue={vndInput(parseInt(s.deposit_min) || 0)} /></div>
          <div><label className="lbl">{L("Thời hạn chờ thanh toán trực tiếp ở giỏ (phút)")}</label><input className="inp" name="purchase_payment_expires_minutes" type="number" min={5} max={120} defaultValue={s.purchase_payment_expires_minutes} /><p className="mt-1 text-xs text-slate-400">{L("Khách chọn hình thức trả trực tiếp ở giỏ (không qua số dư ví) có tối đa ngần này phút để hoàn tất thanh toán ở cổng; hết hạn thì không tạo đơn, giỏ giữ nguyên.")}</p></div>
          <div><button className="btn-primary">{L("Lưu chính sách")}</button></div>
        </form>
<form action={adminSaveMethodsAction} className="card mt-6 space-y-4 p-6">
          <input type="hidden" name="back" value={backT("policy")} />
          <div className="font-bold text-slate-900">{L("Thưởng nạp theo mốc")}</div>
          <p className="text-sm text-slate-500">{L("Khách nạp đạt mốc được cộng thêm % thưởng vào số tiền nạp.")}</p>
          <BonusTiersEditor initial={s.deposit_bonus_tiers} />
          <div>
            <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-500">
              {bonusTiers.length === 0
                ? L("Chưa có mốc thưởng nào — thêm mốc để khách nạp nhiều được thưởng thêm.")
                : <>{L("Đang áp dụng")} <b className="text-slate-700">{bonusTiers.length}{L(" mốc thưởng")}</b>{topTier ? <> {L("— mốc cao nhất")} <b className="text-slate-700">+{topTier.percent}%</b> {L("cho lần nạp từ")} <b className="text-slate-700">{M(topTier.from)}</b></> : null}. {L("Mốc áp theo từng lần nạp, không cộng dồn nhiều lần nạp nhỏ.")}</>}
            </p>
          </div>
          <button className="btn-primary !py-2.5">{L("Lưu thưởng nạp")}</button>
        </form>
</>
          ) },
        ]}
      />
    </div>
  );
}

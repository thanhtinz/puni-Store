import { requireDashSession } from "@/lib/discord-dash";
import {
  getPuniPayConfig, puniStoreConfigured, PUNI_BOLTCOIN_NETWORKS, type PuniPayConfig,
} from "@/lib/puni-store-db";
import { getPaymegateConfig } from "@/lib/paymegate";
import { getLatestDashJob } from "@/lib/dash-jobs";
import { DashFlash, DashHead, btnGhost, btnPrimary, cardCls, inputCls, labelCls } from "../ui";
import { JobButton } from "../job-button";
import { savePaymegateConfigAction, savePuniPayConfigAction, startPaymegateTestJobAction } from "./actions";

export const dynamic = "force-dynamic";

/** Công tắc gạt (cùng mẫu PanelSwitch của trang admin cũ).
 *  BẮT BUỘC bọc trong <label>: checkbox là sr-only (gần như vô
 *  hình) nên nếu các span trang trí không nằm trong label thì
 *  người dùng bấm vào núm gạt KHÔNG toggle được checkbox — form
 *  gửi thiếu field và action luôn lưu trạng thái TẮT (sự cố
 *  PayMeGate 2026-12-02: key/secret lưu được nhưng enabled kẹt
 *  "0" vì Tín bấm công tắc mãi không ăn). */
function PanelSwitch({ name, defaultChecked }: { name: string; defaultChecked?: boolean }) {
  return (
    <label className="tk-sw">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} />
      <i />
    </label>
  );
}

const SEPAY_WEBHOOK_URL = "https://store.puni.bot/api/puni-store/webhooks/sepay";
const BOLTCOIN_WEBHOOK_URL = "https://store.puni.bot/api/puni-store/webhooks/boltcoin";
const PAYMEGATE_WEBHOOK_URL = "https://punistore.com/api/puni-store/webhooks/paymegate";

const hintCls = "mt-1 text-xs leading-5 text-slate-400";

/**
 * Cổng thanh toán — MỘT cổng duy nhất của bot Puni Store (Tín chốt
 * 2026-11-30: "Chỉ có 1 cổng thanh toán của bot thôi gồm sepay và
 * boltcoin"), gồm HAI nhà cung cấp bật/tắt độc lập:
 *  - SePay: khách chuyển khoản ngân hàng theo mã đơn, tiền về xác
 *    nhận qua webhook SePay (hoặc admin bấm xác nhận trong Mini App).
 *  - Boltcoin: cổng stablecoin tự host của shop — khách trả USDT qua
 *    trang thanh toán Boltcoin, webhook ký HMAC xác nhận về đây.
 * Cấu hình lưu vào bảng Setting của DB puni_store qua lib
 * puni-store-db; secret/API key chỉ ghi khi nhập mới, lưu MÃ HOÁ,
 * trang này không bao giờ hiện lại giá trị. Trang nằm ở WEB VẬN HÀNH
 * BOT (chuyển từ /admin của web shop ngày 2026-11-30); Mini App chỉ
 * xem lịch sử thanh toán, không cấu hình cổng. Mục "Cổng thanh toán"
 * cũ của bot cũ (discord_pay_* ở DB web shop) đã gỡ cùng ngày.
 */
export default async function DashPuniGatewayPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  await requireDashSession();
  const sp = await searchParams;
  const configured = puniStoreConfigured();
  const pmg = await getPaymegateConfig().catch(() => null);
  const pmgTestJob = await getLatestDashJob("paymegate_test").catch(() => null);
  let cfg: PuniPayConfig | null = null;
  let loadErr: string | null = null;
  if (configured) {
    try {
      cfg = await getPuniPayConfig();
    } catch (e) {
      loadErr = e instanceof Error ? e.message : "Không đọc được cấu hình cổng.";
    }
  }

  return (
    <div>
      <DashHead
        title="Cổng thanh toán"
        desc="Một cổng thanh toán duy nhất của bot bán hàng Puni Store, gồm hai nhà cung cấp: SePay (chuyển khoản ngân hàng) và Boltcoin (Crypto USDT). Bật/tắt và cấu hình từng nhà cung cấp độc lập. Mini App chỉ xem lịch sử thanh toán — cấu hình cổng làm tại trang này."
      />
      <DashFlash msg={sp.msg} err={sp.err} />

      {!configured && (
        <div className="alert amber">
          <p>DB Puni Store chưa cấu hình trên server (thiếu PUNI_STORE_DATABASE_URL) — chưa lưu được cấu hình cổng.</p>
        </div>
      )}
      {loadErr && (
        <div className="alert red">
          <p>Không đọc được cấu hình cổng hiện tại: {loadErr}</p>
        </div>
      )}

      {cfg && (
        <form action={savePuniPayConfigAction} className="grid gap-5">
          {/* ─────────────── SePay ─────────────── */}
          <div className={cardCls}>
            <div className="mb-1 text-sm font-bold text-slate-800">SePay — chuyển khoản ngân hàng</div>
            <p className="mb-4 text-[13px] leading-6 text-slate-500">
              Khách chuyển khoản theo thông tin này (nội dung chuyển khoản = mã đơn). Tiền về được xác nhận tự động qua
              webhook hoặc admin bấm xác nhận ở Mini App (tab Đơn hàng) — bot chỉ giao hàng sau khi đơn đã thanh toán.
            </p>
            <label className="mb-4 flex items-center gap-2 text-sm font-medium text-slate-700">
              <PanelSwitch name="pay_enabled" defaultChecked={cfg.enabled} />
              Bật SePay (tắt = khách không thanh toán chuyển khoản được)
            </label>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className={labelCls}>Nhà cung cấp</label>
                <input className={inputCls} name="pay_provider" defaultValue={cfg.provider} placeholder="SePay" />
              </div>
              <div>
                <label className={labelCls}>Mã ngân hàng</label>
                <input className={inputCls} name="pay_bank_code" defaultValue={cfg.bankCode} placeholder="MB, VCB…" />
              </div>
              <div>
                <label className={labelCls}>Số tài khoản nhận</label>
                <input className={inputCls} name="pay_bank_account" defaultValue={cfg.bankAccount} inputMode="numeric" />
              </div>
              <div>
                <label className={labelCls}>Chủ tài khoản</label>
                <input className={inputCls} name="pay_bank_holder" defaultValue={cfg.bankHolder} />
              </div>
              <div>
                <label className={labelCls}>Thời hạn phiên thanh toán (phút)</label>
                <input className={inputCls} name="pay_session_minutes" type="number" min={1} max={1440} defaultValue={cfg.sessionMinutes} />
                <p className={hintCls}>Dùng cho cả hai nhà cung cấp — quá hạn đơn tự huỷ và kho được nhả lại. Với Boltcoin, hạn gửi cho cổng được kẹp trong khung 15–60 phút theo tài liệu của cổng.</p>
              </div>
              <div>
                <label className={labelCls}>Secret webhook SePay (chỉ ghi — để trống nếu giữ nguyên)</label>
                <input
                  className={inputCls}
                  name="pay_webhook_secret"
                  type="password"
                  autoComplete="new-password"
                  placeholder={cfg.hasSecret ? "•••••••• (đã cấu hình)" : "Chưa cấu hình"}
                />
              </div>
            </div>
          </div>

          {/* ─────────────── Boltcoin ─────────────── */}
          <div className={cardCls}>
            <div className="mb-1 text-sm font-bold text-slate-800">Boltcoin — Crypto USDT</div>
            <p className="mb-4 text-[13px] leading-6 text-slate-500">
              Khách trả USDT qua trang thanh toán của Boltcoin (cổng stablecoin tự host của shop). Bot tạo đơn Boltcoin
              theo mã đơn, khách chuyển ĐÚNG số USDT cổng báo; tiền được xác nhận qua webhook ký HMAC về địa chỉ bên
              dưới — bot chỉ giao hàng sau khi đơn đã thanh toán. Mỗi đơn chỉ chạy trên MỘT mạng: mạng đầu tiên trong
              danh sách đã bật là mạng mặc định.
            </p>
            <label className="mb-4 flex items-center gap-2 text-sm font-medium text-slate-700">
              <PanelSwitch name="pay_boltcoin_enabled" defaultChecked={cfg.boltcoin.enabled} />
              Bật Boltcoin (tắt = khách không thanh toán Crypto được)
            </label>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className={labelCls}>URL API Boltcoin</label>
                <input className={inputCls} name="pay_boltcoin_api_url" defaultValue={cfg.boltcoin.apiUrl} placeholder="https://api.boltcoin.co" />
                <p className={hintCls}>Địa chỉ instance Boltcoin của shop. Để trống = dùng mặc định https://api.boltcoin.co.</p>
              </div>
              <div>
                <label className={labelCls}>Tỉ giá VNĐ / 1 USDT</label>
                <input
                  className={inputCls}
                  name="pay_boltcoin_rate_vnd"
                  inputMode="numeric"
                  defaultValue={cfg.boltcoin.rateVndPerUsdt > 0 ? String(cfg.boltcoin.rateVndPerUsdt) : ""}
                  placeholder="Ví dụ: 26000"
                />
                <p className={hintCls}>Bot quy đổi tổng đơn VNĐ → USDT theo tỉ giá này khi tạo đơn Boltcoin. Đơn dưới 1 USDT không thanh toán Crypto được (mức tối thiểu của cổng).</p>
              </div>
              <div className="md:col-span-2">
                <span className={labelCls}>Mạng đang bật (chọn nhiều — thứ tự trên là thứ tự ưu tiên)</span>
                <div className="flex flex-wrap gap-2">
                  {PUNI_BOLTCOIN_NETWORKS.map((n) => (
                    <label key={n} className="flex items-center gap-1.5 rounded-[8px] border border-[#d5dce8] bg-white px-2.5 py-1.5 text-[13px] font-semibold text-slate-700">
                      <input type="checkbox" name="pay_boltcoin_networks" value={n} defaultChecked={cfg.boltcoin.networks.includes(n)} className="h-4 w-4 rounded border-slate-300" />
                      {n}
                    </label>
                  ))}
                </div>
                <p className={hintCls}>Đang bật: <strong>{cfg.boltcoin.networks.join(", ")}</strong> — mạng mặc định cho đơn mới: <strong>{cfg.boltcoin.networks[0]}</strong>.</p>
              </div>
              <div>
                <label className={labelCls}>API Key Boltcoin (chỉ ghi — để trống nếu giữ nguyên)</label>
                <input
                  className={inputCls}
                  name="pay_boltcoin_api_key"
                  type="password"
                  autoComplete="new-password"
                  placeholder={cfg.boltcoin.hasApiKey ? "•••••••• (đã cấu hình)" : "Chưa cấu hình"}
                />
              </div>
              <div>
                <label className={labelCls}>Webhook Secret Boltcoin (chỉ ghi — để trống nếu giữ nguyên)</label>
                <input
                  className={inputCls}
                  name="pay_boltcoin_webhook_secret"
                  type="password"
                  autoComplete="new-password"
                  placeholder={cfg.boltcoin.hasWebhookSecret ? "•••••••• (đã cấu hình)" : "Chưa cấu hình"}
                />
                <p className={hintCls}>Khoá này vừa ký các lệnh gọi API từ bot, vừa xác thực webhook Boltcoin gửi về.</p>
              </div>
            </div>
          </div>

          <div>
            <button className={btnPrimary} type="submit">Lưu cấu hình cổng</button>
          </div>
        </form>
      )}

      {/* PAYMEGATE — cổng thẻ/crypto riêng của WEB (không phải của
        * bot): khách trả thẻ/crypto theo đúng tiền tệ đã chọn,
        * tiền settle về ví crypto của shop. Chưa bật/chưa key thì
        * checkout web ẩn hẳn phương thức này. */}
      <form action={savePaymegateConfigAction} className={`${cardCls} mt-5 grid gap-4`}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-slate-800">PayMeGate — thẻ & crypto (chỉ web)</div>
            <p className={hintCls}>
              Trạng thái: {pmg?.configured ? "ĐÃ CẤU HÌNH — đang hiện ở checkout web" : pmg?.enabled ? "Đã bật nhưng CHƯA có API key — checkout vẫn ẩn" : "Chưa bật — checkout web đang ẩn phương thức này"}.
              Cần thêm ví payout (EVM) cấu hình ở phía PayMeGate thì tạo đơn mới không bị từ chối.
            </p>
          </div>
          <PanelSwitch name="paymegate_enabled" defaultChecked={!!pmg?.enabled} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls}>API Key (chỉ ghi — để trống nếu giữ nguyên)</label>
            <input
              className={inputCls}
              name="paymegate_api_key"
              type="password"
              autoComplete="new-password"
              placeholder={pmg?.apiKey ? "•••••••• (đã cấu hình)" : "Chưa cấu hình"}
            />
            <p className={hintCls}>Khoá merchant của PayMeGate (header X-API-Key), cần scope tạo đơn (orders:create).</p>
          </div>
          <div>
            <label className={labelCls}>Signing Secret webhook (chỉ ghi — để trống nếu giữ nguyên)</label>
            <input
              className={inputCls}
              name="paymegate_signing_secret"
              type="password"
              autoComplete="new-password"
              placeholder={pmg?.signingSecret ? "•••••••• (đã cấu hình)" : "Chưa cấu hình"}
            />
            <p className={hintCls}>Secret hiện ĐÚNG 1 LẦN khi cấu hình webhook lần đầu ở PayMeGate — dán ngay vào đây, mất là phải cấu hình lại webhook.</p>
          </div>
        </div>
        <div>
          <label className={labelCls}>Phương thức cho phép (paymentMethodsKeys)</label>
          <input
            className={inputCls}
            name="paymegate_methods"
            defaultValue={pmg ? (pmg.methods.join(",") === "*" ? "*" : pmg.methods.join(",")) : "*"}
            placeholder="*"
          />
          <p className={hintCls}>`*` = mọi phương thức khả dụng; hoặc liệt kê key cách nhau dấu phẩy (vd `crypto` = chỉ crypto). Danh sách key thật lấy từ tài khoản merchant.</p>
        </div>
        <div>
          <button className={btnPrimary} type="submit">Lưu cấu hình PayMeGate</button>
        </div>
      </form>
      {/* Kiểm tra kết nối PayMeGate (chỉ đọc GET /v1/payment-methods
        * bằng key ĐÃ LƯU) — chạy qua JOB NỀN có tiến trình + kết
        * quả tại chỗ (không qua flash nữa; chính nút này từng im
        * lặng trong sự cố 2026-12-02). Dùng API key đã lưu — lưu
        * key mới trước nếu vừa dán. */}
      <div className="mt-3">
        <JobButton label="Kiểm tra kết nối PayMeGate" start={startPaymegateTestJobAction} initialJob={pmgTestJob} />
      </div>

      <div className={`${cardCls} mt-5`}>
        <div className="mb-1 text-sm font-bold text-slate-800">Địa chỉ webhook cho cổng</div>
        <p className="text-[13px] leading-6 text-slate-500">SePay:</p>
        <p className="break-all rounded-lg bg-slate-50 px-3 py-2 font-mono text-[12.5px] text-slate-700">{SEPAY_WEBHOOK_URL}</p>
        <p className="mt-2 text-[13px] leading-6 text-slate-500">
          Dán địa chỉ này vào trang cấu hình webhook của SePay, kèm secret ở trên (header Authorization:
          Apikey &lt;secret&gt;).
        </p>
        <p className="mt-4 text-[13px] leading-6 text-slate-500">Boltcoin:</p>
        <p className="break-all rounded-lg bg-slate-50 px-3 py-2 font-mono text-[12.5px] text-slate-700">{BOLTCOIN_WEBHOOK_URL}</p>
        <p className="mt-2 text-[13px] leading-6 text-slate-500">
          Địa chỉ này bot tự gửi cho Boltcoin mỗi khi tạo đơn (notifyUrl) — không cần dán tay; chỉ cần API Key +
          Webhook Secret ở trên khớp với merchant Boltcoin của shop.
        </p>
        <p className="mt-4 text-[13px] leading-6 text-slate-500">PayMeGate (web):</p>
        <p className="break-all rounded-lg bg-slate-50 px-3 py-2 font-mono text-[12.5px] text-slate-700">{PAYMEGATE_WEBHOOK_URL}</p>
        <p className="mt-2 text-[13px] leading-6 text-slate-500">
          Cấu hình địa chỉ này trong PayMeGate (webhook của merchant) và dán Signing Secret hiện 1 lần vào mục
          PayMeGate ở trên. Webhook chỉ nhận sự kiện order.paid đã ký đúng (HMAC base64url trên timestamp + body,
          sự kiện cũ hơn 5 phút bị từ chối) + đọc lại trạng thái đơn từ API rồi mới chốt. Sau khi khách trả xong,
          PayMeGate đưa khách về <span className="font-mono text-[12.5px]">https://punistore.com/orders</span> (backUrl
          mặc định shop tự gửi khi tạo đơn — không cần cấu hình thêm).
        </p>
      </div>
    </div>
  );
}

import Link from "next/link";
import { headers } from "next/headers";
import { ApiTabs, CopyBtn, type ApiActionDoc } from "@/components/client";
import { getServerI18n } from "@/lib/lang-server";
import { getSettings, siteUrlFromSettings } from "@/lib/settings";

const KEY: [string, string, string] = ["key", "string", "API key cá nhân của bạn"];

const PRODUCT_ACTIONS: ApiActionDoc[] = [
  { id: "category", label: "Danh mục sản phẩm", params: [KEY, ["action", "string", "category"]], response: `[\n  {\n    "id": 1,\n    "name": "Xem phim & Video",\n    "products": [\n      {\n        "id": 5,\n        "name": "Netflix Premium 4K",\n        "cycles": [\n          { "variant": 21, "cycle": 1, "name": "1 Tháng", "price": 272 }\n        ]\n      }\n    ]\n  }\n]` },
  { id: "history", label: "Lịch sử mua hàng", params: [KEY, ["action", "string", "history"], ["ids", "string", "Lọc theo mã đơn, cách nhau dấu phẩy (tuỳ chọn — bỏ trống lấy các đơn gần nhất)"]], response: `[\n  {\n    "order_code": "PUNI100042",\n    "product": "Netflix Premium 4K",\n    "variant": "1 Tháng",\n    "price": 70720,\n    "price_vnd": "70.720đ",\n    "currency": "VND",\n    "status": "DELIVERED",\n    "delivery": "Email: ... | Mật khẩu: ...",\n    "created_at": "2026-01-01T10:00:00.000Z"\n  }\n]` },
];

async function InfoCards({ endpoint, method, methodDesc, apiKey }: { endpoint: string; method: string; methodDesc: string; apiKey?: string | null }) {
  const { L } = await getServerI18n();
  return (
    <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
      <div className="card p-5">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{L("Địa chỉ API (Endpoint)")}</div>
        <div className="relative mt-2 rounded-lg border border-slate-200 bg-slate-50 py-2 pl-3 pr-11">
          <div className="break-all font-mono text-[13px] font-semibold text-slate-800">{endpoint}</div>
          <span className="absolute right-1.5 top-1/2 -translate-y-1/2"><CopyBtn embedded text={endpoint} label={L("Sao chép URL")} /></span>
        </div>
      </div>
      <div className="card p-5">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{L("Khoá API (Token)")}</div>
        {apiKey ? (
          <>
            <div className="font-mono text-[13px] font-semibold text-slate-800 mt-2">{apiKey.slice(0, 6)}••••••••••••••••</div>
            <Link href="/dashboard/api" className="inline-block mt-3 text-sm font-semibold text-brand-600 hover:underline">{L("Hiện / Tạo mới tại API đại lý")}</Link>
          </>
        ) : (
          <>
            <div className="font-mono text-[13px] text-slate-400 mt-2">••••••••••••••••</div>
            <Link href="/?auth=login" className="inline-block mt-3 text-sm font-semibold text-brand-600 hover:underline">{L("Đăng nhập để xem key của bạn")}</Link>
          </>
        )}
      </div>
      <div className="card p-5">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{L("Phương thức HTTP")}</div>
        <div className="font-bold text-slate-800 mt-2">{method}</div>
        <div className="text-xs text-slate-400 mt-1">{L(methodDesc)}</div>
      </div>
      <div className="card p-5">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{L("Định dạng phản hồi")}</div>
        <div className="font-bold text-slate-800 mt-2">JSON</div>
        <div className="text-xs text-slate-400 mt-1">{L("Mã hoá ký tự UTF-8")}</div>
      </div>
    </div>
  );
}

/* ===== Tài liệu API — bố cục kiểu thatim (DEVELOPER CENTER) ===== */
export async function ApiDocsView({ apiKey }: { apiKey?: string | null }) {
  const { L } = await getServerI18n();
  const h = await headers();
  const host = h.get("host") || "localhost:3000";
  const proto = h.get("x-forwarded-proto") || (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  // Địa chỉ API trên miền gốc suy từ Liên kết web đã cấu hình — tài liệu
  // đọc ở host nào cũng hiện đúng địa chỉ này; chưa cấu hình thì rơi về
  // host hiện tại.
  const s = await getSettings().catch(() => null);
  const endpoint = `${siteUrlFromSettings(s) || `${proto}://${host}`}/api/v2`;
  // Nhãn + mô tả tham số ở module scope được dịch tại đây (điểm hiển thị phía server)
  // trước khi truyền cho ApiTabs; chuỗi ví dụ response là mẫu dữ liệu nên giữ nguyên.
  const localize = (actions: ApiActionDoc[]): ApiActionDoc[] => actions.map((a) => ({ ...a, label: L(a.label), params: a.params.map(([n, ty, d]) => [n, ty, L(d)] as [string, string, string]), ...(a.note ? { note: L(a.note) } : {}) }));
  // Section sản phẩm số theo NHÓM (fix6 task 6): dựng tại đây để ví dụ curl
  // mang đúng endpoint của site + key mẫu.
  const GROUP_ACTIONS: ApiActionDoc[] = [
    { id: "products", label: "Danh sách sản phẩm theo nhóm", params: [KEY, ["action", "string", "products"], ["group", "string", "Nhóm sản phẩm: gamekeys, giftcards, manual, telegram_stars, telegram_premium, steam_topup, steam_gift, discord — Trang trí Discord (tuỳ chọn — bỏ trống lấy mọi nhóm)"]], note: "Giá là VNĐ nguyên (đồng) theo giá bán trên web (đã gồm flash sale nếu đang chạy). stock = out_of_stock nghĩa là gói đang hết hàng — đặt đơn sẽ bị từ chối; stock_qty chỉ có ở gói theo dõi số lượng kho.", curl: `curl -X POST ${endpoint} \\\n  -d "key=YOUR_API_KEY" \\\n  -d "action=products" \\\n  -d "group=gamekeys"`, response: `[\n  {\n    "group": "gamekeys",\n    "name": "Game Keys",\n    "products": [\n      {\n        "id": 31,\n        "name": "Steam Wallet Code 10 USD",\n        "category": "Game",\n        "fulfillment": "API",\n        "variants": [\n          { "variant": 87, "name": "Global", "price": 999, "delivery": "FAST", "stock": "in_stock", "stock_qty": 12 }\n        ]\n      }\n    ]\n  }\n]` },
    { id: "buy", label: "Mua sản phẩm", params: [KEY, ["action", "string", "buy"], ["product", "int", "ID gói (variant) lấy từ danh mục / danh sách sản phẩm — hoặc ID sản phẩm kèm tham số cycle"], ["cycle", "int", "Số tháng của chu kỳ khi mua theo sản phẩm (tuỳ chọn)"], ["quantity", "int", "Số lượng (mặc định 1; riêng Telegram Stars là số sao)"], ["username", "string", "Username Telegram của người nhận (nhóm telegram_stars / telegram_premium)"], ["telegram_id", "string", "ID số Telegram của người nhận — có ID thì giao tự động ngay (tuỳ chọn)"], ["player_id", "string", "ID người chơi / tài khoản nhận"], ["steam_login", "string", "Tên đăng nhập Steam (nhóm steam_topup)"], ["receiver", "string", "Tài khoản Steam nhận gift (nhóm steam_gift)"], ["fields", "string", "JSON thông tin bàn giao bổ sung cho đơn — không còn trường bắt buộc nào (tuỳ chọn)"], ["note", "string", "Thông tin bàn giao: email/tài khoản cần nâng cấp hoặc ghi chú cho đơn (tuỳ chọn)"], ["promo_code", "string", "Mã khuyến mãi (tuỳ chọn)"]], note: "Lỗi nghiệp vụ trả về dạng {\"error\": \"...\"}: hết hàng (\"Gói đã hết hàng\"), số lượng không hợp lệ hoặc số dư không đủ. Đơn Telegram chỉ có username (không telegram_id) có thể ở trạng thái PENDING để xử lý tay.", curl: `curl -X POST ${endpoint} \\\n  -d "key=YOUR_API_KEY" \\\n  -d "action=buy" \\\n  -d "product=87" \\\n  -d "quantity=1"`, response: `{\n  "order_code": "PUNI100043",\n  "status": "DELIVERED",\n  "delivery": "XXXXX-XXXXX-XXXXX"\n}` },
    { id: "premium_status", label: "Trạng thái đơn sản phẩm", params: [KEY, ["action", "string", "premium_status"], ["order_code", "string", "Mã đơn sản phẩm (PUNI...) trả về khi đặt đơn — mã đơn cũ dạng PRE... vẫn tra được"]], note: "Trường delivery chỉ xuất hiện khi đơn đã giao (DELIVERED / COMPLETED / WARRANTY) — đó là key/tài khoản bàn giao cho khách của bạn.", curl: `curl -X POST ${endpoint} \\\n  -d "key=YOUR_API_KEY" \\\n  -d "action=premium_status" \\\n  -d "order_code=PUNI100043"`, response: `{\n  "order_code": "PUNI100043",\n  "status": "DELIVERED",\n  "product": "Steam Wallet Code 10 USD",\n  "variant": "Global",\n  "quantity": 1,\n  "price": 999,\n  "delivery": "XXXXX-XXXXX-XXXXX",\n  "created_at": "2026-01-01T10:00:00.000Z"\n}` },
  ];
  // MỘT BỘ CHUNG (lệnh Tín 2026-11-19): không chia tab Premium / Sản phẩm số
  // nữa — mọi action nằm trong cùng một danh sách, mỗi action là một danh
  // mục riêng ở menu trái. Action buy của hai nhóm cũ vốn là CÙNG một action
  // trên cùng endpoint nên gộp thành một mục "Mua sản phẩm" với đủ tham số.
  const byId = (arr: ApiActionDoc[], id: string) => arr.find((a) => a.id === id)!;
  const ALL_ACTIONS: ApiActionDoc[] = [
    byId(PRODUCT_ACTIONS, "category"),
    byId(GROUP_ACTIONS, "products"),
    byId(GROUP_ACTIONS, "buy"),
    byId(PRODUCT_ACTIONS, "history"),
    byId(GROUP_ACTIONS, "premium_status"),
  ];
  return (
    <div>
      <div className="mb-8">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[26px] font-black tracking-tight text-slate-900">{L("Tài liệu API")}</h1>
          <span className="rounded-md bg-brand-600 text-white text-[11px] font-black px-2 py-1">V2</span>
        </div>
        <p className="text-slate-500 mt-1.5">{L("Tài liệu hướng dẫn tích hợp API V2 dành cho đại lý — một bộ API chung cho mọi sản phẩm trên shop")}</p>
      </div>

      <InfoCards endpoint={endpoint} method="POST" methodDesc="application/x-www-form-urlencoded" apiKey={apiKey} />
      <div className="card p-5 mb-6">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-3">{L("Lưu ý chung")}</div>
        <ul className="space-y-2.5 text-sm leading-relaxed text-slate-600">
          <li><b className="text-slate-800">{L("Xác thực")}:</b> {L("Mọi yêu cầu phải kèm tham số key (API key cá nhân của bạn). Nếu key bị lộ, hãy tạo key mới tại trang API đại lý.")}</li>
          <li><b className="text-slate-800">{L("Lỗi")}:</b> {L("Lỗi trả về dạng JSON {\"error\": \"...\"} kèm mã trạng thái HTTP tương ứng.")}</li>
          <li><b className="text-slate-800">{L("Giới hạn")}:</b> {L("Tối đa 600 yêu cầu/phút theo IP và 300 yêu cầu/phút theo API key.")}</li>
        </ul>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <span className="rounded-md bg-brand-600 text-white text-[11px] font-black px-2 py-1">API V2</span>
        <span className="text-sm text-slate-500"><b className="text-slate-800">GET / POST</b> — {L("Hỗ trợ cả hai giao thức nhận tin")}</span>
      </div>
      <ApiTabs actions={localize(ALL_ACTIONS)} />
    </div>
  );
}

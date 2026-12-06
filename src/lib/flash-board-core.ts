// Lõi THUẦN của BOARD FLASH SALE trên Discord (Tín lệnh
// 2026-12-05 19:36 EST + bắt lỗi 20:50 + chỉnh 21:00 cùng ngày:
// board phải là COMPONENTS V2 đúng khuôn mẫu đăng giá Tín đã
// gửi — KHÔNG dùng embed cổ điển): 1 Container dải nhấn tím
// thương hiệu chứa lần lượt: tiêu đề, từng sản phẩm (tên +
// dòng giá ĐÚNG khuôn dòng giá của mẫu đăng giá: "<Arrow2> Giá :
// `giá sale` · Flash −N% (gốc ~~giá gốc~~)"), khối trạng thái/
// thời gian và các HÀNG NÚT NẰM TRONG container ở cuối — mỗi
// sản phẩm 1 nút bấm là MỞ TICKET MUA HÀNG với sản phẩm chọn
// sẵn (luồng mua Discord hiện hành). Board KHÔNG dùng ảnh/
// thumbnail sản phẩm (Tín lệnh 21:00: bỏ cái ảnh đi).
// ICON (truy lại theo lệnh Tín 21:11 EST 2026-12-05 "mấy icon
// cũ đâu rồi"): mẫu TSM Tín gửi 11:11 EST 2026-12-04 mang trên
// nút "Mua Hàng" một CUSTOM emoji giỏ hàng (line-art) — KHÔNG
// phải emoji unicode 🛒; đợt đăng giá đã thay nó bằng 🛒
// (PRICE_POST_BUTTON_EMOJI) nên icon gốc bị rơi từ đợt đó.
// Board từng dùng lại custom emoji "muahang" của guild trên
// nút mua (icon nút "Mua hàng" của panel ticket) — tới lệnh
// Tín 23:20 EST 2026-12-05 thì nút mua của board đổi sang
// custom emoji animeahhhhh (xem FLASH_BOARD_BUTTON_EMOJI).
// Ký tự ⚡ (vốn lấy từ dòng note flash của tin đăng giá) đã
// bị Tín lệnh BỎ HẲN khỏi toàn bộ board ở cùng lượt 23:20 —
// board không còn ⚡ ở bất kỳ dòng nào; giá nằm trong
// backtick cho dòng giá như mẫu đăng giá.
// (Icon logo đứng trước tên sản phẩm trong mẫu TSM là custom
// emoji logo RIÊNG từng sản phẩm của server đó; guild Puni
// mới có emoji logo "Ytb" cho YouTube Premium, chưa có cho
// các sản phẩm khác nên board không gắn icon trước tên.)
// 4 ICON TÍN GỬI TRỰC TIẾP (22:01 EST 2026-12-05 — chính là
// "mấy icon cũ"): alert thay ⚡ ở dòng tiêu đề FLASH SALE,
// butterfly + animeahhhhh trang trí cuối tiêu đề — xem các
// hằng số FLASH_BOARD_*_EMOJI bên dưới. (Arrow2 ở dòng chỉ
// hướng cuối board đã bị Tín gỡ ở lệnh 23:28 cùng ngày.)
// CHỈNH TIẾP (Tín 23:20 EST 2026-12-05): Arrow2 THAY bullet
// "•" ở đầu MỌI dòng giá của board; animeahhhhh RỜI cuối
// tiêu đề xuống làm icon trên NÚT MUA của từng sản phẩm
// (tiêu đề chỉ còn alert + butterfly); ⚡ bị gỡ hẳn (xem
// đoạn ICON ở trên).
// LUẬT BOARD (Tín chốt 22:02 EST 2026-12-05): TỐI ĐA 3 SẢN
// PHẨM/BOARD — đợt nhiều hơn thì bot đăng THÊM board nối
// tiếp trong cùng kênh, poller quản cả TẬP board của đợt.
// Mọi câu chữ phía khách KHÔNG còn từ "stock"/"pick" của
// board cũ.
// File này không chạm DB/Discord: dựng dữ liệu hiển thị + vân
// tay + parse custom_id nút; phần đồng bộ/poller/handler nằm ở
// lib/flash-board, phần đọc DB web nằm ở lib/web-catalog.
import { createHash } from "crypto";
import { formatVnd, formatVnDateTime } from "./format";
import { PRICE_POST_ACCENT_COLOR } from "./price-post-core";
import type { FlashBoardData, FlashBoardProductData } from "./web-catalog";

/** Khoá Setting (DB bot) chứa ID kênh đăng board Flash Sale —
 *  admin đặt, KHÔNG hardcode kênh nào trong code. */
export const FLASH_BOARD_CHANNEL_SETTING_KEY = "flash_board_channel_id";
/** Khoá Setting lưu ID đợt flash đang được board theo dõi (để khi
 *  đợt kết thúc/đổi đợt thì board cũ được khép lại đúng 1 lần). */
export const FLASH_BOARD_LAST_SALE_SETTING_KEY = "flash_board_last_sale_id";

/** Khoá Setting lưu user id của BOT ĐANG LÀM CHỦ board (bot nào
 *  đăng board thì state message/hash thuộc về bot đó). Từ lệnh
 *  Tín 23:33 EST 2026-12-05 board do BOT BÁN HÀNG đăng (trước
 *  đó bot ticket đăng — sai vai): khi poller chạy dưới bot khác
 *  với chủ đã lưu, state cũ trỏ tới tin của bot khác mà bot mới
 *  KHÔNG sửa/xoá được -> phải bỏ state cũ, đăng board mới từ
 *  đầu (tin cũ giữ nguyên trên kênh, xem lib/flash-board). */
export const FLASH_BOARD_OWNER_SETTING_KEY = "flash_board_owner";

/** Khoá Setting lưu ID tin của board thứ `index` của 1 đợt
 *  (1 đợt có thể có NHIỀU board — tối đa 3 sản phẩm/board). */
export function flashBoardMessageKey(saleId: number, index: number): string {
  return `flash_board_message_id:${saleId}:${index}`;
}

/** Khoá Setting lưu vân tay nội dung của board thứ `index`. */
export function flashBoardHashKey(saleId: number, index: number): string {
  return `flash_board_hash:${saleId}:${index}`;
}

/** Khoá bản board-đơn cũ (trước luật tối đa 3 sản phẩm/board):
 *  chỉ để đọc lại tin/vân tay đã lưu của board đầu tiên. */
export function flashBoardLegacyMessageKey(saleId: number): string {
  return `flash_board_message_id:${saleId}`;
}

export function flashBoardLegacyHashKey(saleId: number): string {
  return `flash_board_hash:${saleId}`;
}

/** Khoá Setting lưu SỐ board hiện tại của 1 đợt (để khi số
 *  sản phẩm giảm, các board thừa được xoá cho gọn). */
export function flashBoardCountKey(saleId: number): string {
  return `flash_board_count:${saleId}`;
}

/** TỐI ĐA 3 SẢN PHẨM TRÊN 1 BOARD (Tín chốt 22:02 EST
 *  2026-12-05): đợt có nhiều sản phẩm hơn thì bot đăng THÊM
 *  board khác nối tiếp trong cùng kênh — KHÔNG còn cơ chế
 *  cắt bớt + dòng ghi chú "còn N sản phẩm nữa". */
export const FLASH_BOARD_MAX_PRODUCTS_PER_BOARD = 3;

/** Màu dải nhấn (accent) của container V2 — CÙNG tím thương hiệu
 *  với tin đăng giá Components V2 (mẫu Tín gửi 2026-12-04). */
export const FLASH_BOARD_ACCENT_COLOR = PRICE_POST_ACCENT_COLOR;
/** Icon trên nút mua của board: CUSTOM emoji ĐỘNG
 *  "animeahhhhh" của guild Puni Store (id 1543112081862172762)
 *  — Tín chốt 23:20 EST 2026-12-05: icon anime ở các nút mua.
 *  (Trước đó nút mang custom emoji "muahang" như nút Mua hàng
 *  của panel ticket; panel ticket KHÔNG đổi — chỉ board.) */
export const FLASH_BOARD_BUTTON_EMOJI_ID = "1543112081862172762";
export const FLASH_BOARD_BUTTON_EMOJI_NAME = "animeahhhhh";
export const FLASH_BOARD_BUTTON_EMOJI: { id: string; name: string; animated: boolean } = {
  id: FLASH_BOARD_BUTTON_EMOJI_ID,
  name: FLASH_BOARD_BUTTON_EMOJI_NAME,
  animated: true,
};

/** 4 custom emoji Tín gửi TRỰC TIẾP 22:01 EST 2026-12-05 —
 *  chính là "mấy icon cũ" Tín nhắc: dùng dạng mention
 *  <name:id> / <a:name:id> trong TextDisplay như các bề mặt
 *  khác của hệ (panel ticket, giveaway). Vị trí trên board
 *  (sau chỉnh Tín 23:20 EST 2026-12-05): alert ở dòng tiêu
 *  đề FLASH SALE (dòng thông báo của board); butterfly là
 *  điểm nhấn trang trí cuối tiêu đề; animeahhhhh là icon
 *  trên NÚT MUA của từng sản phẩm (xem FLASH_BOARD_BUTTON_
 *  EMOJI — cùng 1 emoji, dạng object cho nút); Arrow2 đứng
 *  đầu MỌI dòng giá thay bullet "•". (Arrow2 từng đứng
 *  trước chỉ dẫn "Bấm nút của sản phẩm để mở ticket" ở
 *  dòng cuối board — Tín lệnh 23:28 EST 2026-12-05 gỡ
 *  icon khỏi dòng đó, dòng cuối nay chỉ còn chữ.) */
export const FLASH_BOARD_ALERT_EMOJI = "<a:alert:1576736993482641551>";
export const FLASH_BOARD_BUTTERFLY_EMOJI = "<a:butterfly:1576732181034836038>";
export const FLASH_BOARD_ANIME_EMOJI = "<a:animeahhhhh:1543112081862172762>";
export const FLASH_BOARD_ARROW_EMOJI = "<:Arrow2:1576737508845166638>";

/** Dòng tiêu đề đầu board: alert + tên đợt + emoji trang
 *  trí butterfly ở cuối dòng. (animeahhhhh từng ở cuối tiêu
 *  đề — Tín 23:20 EST 2026-12-05 chuyển nó xuống nút mua.) */
export function flashBoardHeaderText(saleName: string): string {
  return `## ${FLASH_BOARD_ALERT_EMOJI} FLASH SALE — ${saleName} ${FLASH_BOARD_BUTTERFLY_EMOJI}`;
}

/** Số nút tối đa trên 1 hàng (giới hạn Discord). */
export const FLASH_BOARD_BUTTONS_PER_ROW = 5;
/** Số hàng nút tối đa trên 1 tin (giới hạn Discord). */
export const FLASH_BOARD_MAX_ROWS = 5;
/** Trần TỔNG số component (kể cả component lồng nhau) của 1 tin
 *  Components V2 — giới hạn cứng của Discord. View board bị kẹp
 *  trong ngân sách này: sản phẩm thừa bị cắt + ghi chú rõ. */
export const FLASH_BOARD_V2_MAX_COMPONENTS = 40;
/** Ngân sách tổng ký tự text của 1 tin Components V2 (Discord). */
export const FLASH_BOARD_V2_TEXT_BUDGET = 3900;

export interface FlashBoardButton {
  customId: string;
  label: string;
  /** Custom emoji của guild (id + name + animated) — xem
   *  FLASH_BOARD_BUTTON_EMOJI. */
  emoji: { id: string; name: string; animated?: boolean };
}

export interface FlashBoardProductView {
  productId: number;
  /** TextDisplay tên sản phẩm (tên riêng một khối, giá riêng một
   *  khối — như khối đầu của mẫu đăng giá). */
  nameText: string;
  /** TextDisplay giá: dòng giá ĐÚNG khuôn mẫu đăng giá
   *  ("<Arrow2> Giá : `giá sale` · Flash −N% (gốc ~~giá gốc~~)"
   *  — Arrow2 thay bullet "•" theo lệnh Tín 23:20), kèm dòng
   *  "Còn X lượt" khi sản phẩm có giới hạn. */
  priceText: string;
}

export interface FlashBoardView {
  /** Màu accent của container V2. */
  accentColor: number;
  /** TextDisplay tiêu đề đầu container: alert + "FLASH
   *  SALE — <tên đợt>" + butterfly (xem flashBoardHeaderText). */
  headerText: string;
  /** TextDisplay thân chính (chỉ có khi không có sản phẩm nào,
   *  hoặc ở board đã kết thúc); rỗng = bỏ khối. */
  bodyText: string;
  /** Các section sản phẩm đã kẹp trong ngân sách component/text. */
  products: FlashBoardProductView[];
  /** TextDisplay ghi chú phụ — từ luật tối đa 3 sản
   *  phẩm/board (22:02 EST 2026-12-05) board KHÔNG còn
   *  dòng cắt "còn N sản phẩm nữa" nên trường này luôn
   *  rỗng; giữ trong view/vân tay để cấu trúc ổn định. */
  noteText: string;
  /** TextDisplay trạng thái + giảm + thời gian của đợt. */
  statusText: string;
  /** Dòng subtext cuối container (render dạng "-# …"). */
  footerText: string;
  /** Các hàng nút NẰM TRONG container (ở cuối container, như
   *  Tín chốt 21:00 "đưa nút vào embed"); rỗng = board không
   *  bấm được (đợt đã kết thúc). */
  buttonRows: FlashBoardButton[][];
  ended: boolean;
}

/** custom_id nút mua của 1 sản phẩm trên board. */
export function buildFlashBuyCustomId(productId: number): string {
  return `flash:buy:${productId}`;
}

/** Parse custom_id nút board: flash:buy:<productId> -> productId,
 *  khác -> null. */
export function parseFlashBuyCustomId(customId: string): number | null {
  const m = /^flash:buy:(\d+)$/.exec(customId);
  if (!m) return null;
  const id = Number(m[1]);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function productView(p: FlashBoardProductData): FlashBoardProductView {
  // Dòng giá ĐÚNG khuôn mẫu đăng giá: nhãn + giá trong
  // backtick như dòng giá của mẫu, và phần flash theo đúng
  // template dòng giá flash của mẫu ở applyFlashToPricePost-
  // Payload ("<giá sale> · Flash −N% (gốc <giá gốc>)") — ở
  // board giá gốc thêm gạch ngang theo chốt "giá gốc gạch ->
  // giá sale". Đầu dòng: custom emoji Arrow2 THAY bullet "•"
  // (Tín chốt 23:20 EST 2026-12-05 — mũi tên tím thay cho
  // mấy cái • giá).
  const price =
    `${FLASH_BOARD_ARROW_EMOJI} Giá : \`${formatVnd(p.salePrice)}\` · Flash −${p.percent}% (gốc ~~${formatVnd(p.basePrice)}~~)`;
  return {
    productId: p.productId,
    nameText: `**${p.name}**`.slice(0, 250),
    priceText: (p.remaining != null ? `${price}\nCòn **${p.remaining}** lượt sale` : price).slice(0, 1500),
  };
}

/** Số component V2 mà 1 sản phẩm chiếm trong container: 2
 *  TextDisplay (tên + giá) = 2. Board không còn Section/
 *  Thumbnail (Tín bỏ ảnh). Nút bấm tính riêng ở tầng dựng view. */
function productComponentCost(p: FlashBoardProductView): number {
  void p;
  return 2;
}

/** Tổng số component V2 của 1 view board (đếm đúng cấu trúc
 *  buildFlashBoardComponents dựng: container + mọi khối lồng
 *  trong container, KỂ CẢ các hàng nút trong container). */
export function flashBoardComponentCount(view: FlashBoardView): number {
  let n = 1; // container
  n += 1; // headerText
  if (view.bodyText) n += 1;
  for (const p of view.products) n += productComponentCost(p);
  if (view.noteText) n += 1;
  n += 1; // statusText
  n += 1; // footerText
  for (const row of view.buttonRows) n += 1 + row.length;
  return n;
}

function statusTextFor(sale: {
  percent: number;
  startsAt: Date;
  endsAt: Date;
}, statusLabel: string): string {
  return [
    `**Trạng thái:** ${statusLabel}`,
    // Dòng Giảm KHÔNG còn ⚡ đầu dòng — Tín lệnh 23:20 EST
    // 2026-12-05 bỏ hẳn sấm sét khỏi toàn bộ board.
    `**Giảm:** ${sale.percent}%`,
    `**Thời gian:**\nTừ ${formatVnDateTime(sale.startsAt)}\nTới ${formatVnDateTime(sale.endsAt)}`,
  ].join("\n");
}

/** Dựng view cho MỘT board: container accent tím thương
 *  hiệu, TextDisplay tiêu đề (alert + tên đợt + butterfly),
 *  mỗi sản phẩm 2 TextDisplay (tên + dòng giá khuôn mẫu,
 *  KHÔNG ảnh/thumbnail), khối trạng thái/thời gian, subtext
 *  cuối container, hàng nút NẰM TRONG container ở cuối
 *  (1 nút/sản phẩm của board này, icon animeahhhhh). */
function buildSingleBoardView(
  data: FlashBoardData,
  chunk: FlashBoardProductData[],
  showBodyWhenEmpty: boolean,
): FlashBoardView {
  const buttonRows: FlashBoardButton[][] = [];
  if (chunk.length) {
    buttonRows.push(
      chunk.map((p) => ({
        customId: buildFlashBuyCustomId(p.productId),
        label: p.name.slice(0, 80) || `Sản phẩm ${p.productId}`,
        emoji: FLASH_BOARD_BUTTON_EMOJI,
      })),
    );
  }
  return {
    accentColor: FLASH_BOARD_ACCENT_COLOR,
    headerText: flashBoardHeaderText(data.name).slice(0, 250),
    bodyText:
      showBodyWhenEmpty && !chunk.length
        ? "Đợt sale đang chạy — bấm nút của sản phẩm bên dưới để mở ticket mua hàng."
        : "",
    products: chunk.map(productView),
    noteText: "",
    statusText: statusTextFor(data, "Đang diễn ra"),
    footerText: `Flash Sale #${data.saleId} · Bấm nút của sản phẩm để mở ticket mua hàng ngay`,
    buttonRows,
    ended: false,
  };
}

/** Dựng TOÀN BỘ board của đợt ĐANG chạy theo ĐÚNG khuôn
 *  mẫu đăng giá — luật Tín chốt 22:02 EST 2026-12-05: TỐI
 *  ĐA 3 SẢN PHẨM/BOARD, đợt nhiều sản phẩm hơn thì có
 *  THÊM board nối tiếp trong cùng kênh (mỗi board là 1
 *  tin Components V2 độc lập, nút mua nằm trong container
 *  của chính board đó). KHÔNG còn cắt bớt + dòng ghi chú
 *  "còn N sản phẩm nữa". Đợt chưa có sản phẩm nào -> đúng
 *  1 board khung trống như trước. */
export function buildFlashBoardViews(data: FlashBoardData): FlashBoardView[] {
  if (!data.products.length) return [buildSingleBoardView(data, [], true)];
  const views: FlashBoardView[] = [];
  for (let i = 0; i < data.products.length; i += FLASH_BOARD_MAX_PRODUCTS_PER_BOARD) {
    views.push(
      buildSingleBoardView(data, data.products.slice(i, i + FLASH_BOARD_MAX_PRODUCTS_PER_BOARD), false),
    );
  }
  return views;
}

/** View board khi đợt ĐÃ kết thúc: cùng container V2, giữ khung
 *  cũ, bỏ toàn bộ nút, trạng thái ghi rõ đã kết thúc — đăng/sửa
 *  đúng 1 lần theo vân tay. */
export function buildFlashBoardEndedView(sale: {
  id: number;
  name: string;
  percent: number;
  startsAt: Date;
  endsAt: Date;
}): FlashBoardView {
  return {
    accentColor: FLASH_BOARD_ACCENT_COLOR,
    headerText: flashBoardHeaderText(sale.name).slice(0, 250),
    bodyText: "Đợt Flash Sale này đã kết thúc. Cảm ơn bạn đã quan tâm — đợt sale tiếp theo sẽ được thông báo tại đây.",
    products: [],
    noteText: "",
    statusText: statusTextFor(sale, "Đã kết thúc"),
    footerText: `Flash Sale #${sale.id} · Đợt sale đã kết thúc`,
    buttonRows: [],
    ended: true,
  };
}

/** Vân tay nội dung board: đổi khi bất kỳ phần hiển thị nào đổi
 *  (kể cả số lượt còn lại) — tầng đồng bộ chỉ sửa tin khi vân tay
 *  khác bản đã đăng. */
export function flashBoardFingerprint(view: FlashBoardView): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        a: view.accentColor,
        h: view.headerText,
        b: view.bodyText,
        p: view.products,
        n: view.noteText,
        s: view.statusText,
        f: view.footerText,
        btn: view.buttonRows,
        e: view.ended,
      }),
    )
    .digest("hex")
    .slice(0, 32);
}

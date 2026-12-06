// Lõi THUẦN của BOARD FLASH SALE trên Discord (Tín lệnh
// 2026-12-05 19:36 EST + bắt lỗi 20:50 + chỉnh 21:00 cùng ngày:
// board phải là COMPONENTS V2 đúng khuôn mẫu đăng giá Tín đã
// gửi — KHÔNG dùng embed cổ điển): 1 Container dải nhấn tím
// thương hiệu chứa lần lượt: tiêu đề, từng sản phẩm (tên +
// dòng giá ĐÚNG khuôn dòng giá của mẫu đăng giá: "• Giá :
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
// Board dùng lại đúng bộ icon của chính shop: custom emoji
// "muahang" của guild — icon trên nút "Mua hàng" của panel
// ticket (mẫu Discohook Tín gửi, đang live) — xem hằng số
// FLASH_BOARD_BUTTON_EMOJI bên dưới. ⚡ cho dòng flash/giảm
// lấy từ dòng note "⚡ FLASH SALE … — giảm N%" của tin đăng
// giá đang chạy; bullet "•" + giá trong backtick cho dòng giá.
// (Icon logo đứng trước tên sản phẩm trong mẫu TSM là custom
// emoji logo RIÊNG từng sản phẩm của server đó; guild Puni
// mới có emoji logo "Ytb" cho YouTube Premium, chưa có cho
// các sản phẩm khác nên board không gắn icon trước tên.)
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

/** Khoá Setting lưu ID tin board của 1 đợt. */
export function flashBoardMessageKey(saleId: number): string {
  return `flash_board_message_id:${saleId}`;
}

/** Khoá Setting lưu vân tay nội dung board đã đăng của 1 đợt. */
export function flashBoardHashKey(saleId: number): string {
  return `flash_board_hash:${saleId}`;
}

/** Màu dải nhấn (accent) của container V2 — CÙNG tím thương hiệu
 *  với tin đăng giá Components V2 (mẫu Tín gửi 2026-12-04). */
export const FLASH_BOARD_ACCENT_COLOR = PRICE_POST_ACCENT_COLOR;
/** Icon trên nút mua của board: CUSTOM emoji "muahang" của
 *  guild Puni Store (id 1573586806744555582) — chính icon trên
 *  nút "Mua hàng" của panel ticket đang live (bộ icon cũ của
 *  shop, mẫu Discohook Tín gửi). KHÔNG dùng emoji unicode 🛒:
 *  mẫu đăng giá Tín gửi dùng custom emoji giỏ hàng trên nút,
 *  và 🛒 chỉ là bản thay thế ở tin đăng giá. */
export const FLASH_BOARD_BUTTON_EMOJI_ID = "1573586806744555582";
export const FLASH_BOARD_BUTTON_EMOJI_NAME = "muahang";
export const FLASH_BOARD_BUTTON_EMOJI: { id: string; name: string } = {
  id: FLASH_BOARD_BUTTON_EMOJI_ID,
  name: FLASH_BOARD_BUTTON_EMOJI_NAME,
};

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
  /** Custom emoji của guild (id + name) — xem
   *  FLASH_BOARD_BUTTON_EMOJI. */
  emoji: { id: string; name: string };
}

export interface FlashBoardProductView {
  productId: number;
  /** TextDisplay tên sản phẩm (tên riêng một khối, giá riêng một
   *  khối — như khối đầu của mẫu đăng giá). */
  nameText: string;
  /** TextDisplay giá: dòng giá ĐÚNG khuôn mẫu đăng giá
   *  ("• Giá : `giá sale` · Flash −N% (gốc ~~giá gốc~~)"), kèm
   *  dòng "Còn X lượt" khi sản phẩm có giới hạn. */
  priceText: string;
}

export interface FlashBoardView {
  /** Màu accent của container V2. */
  accentColor: number;
  /** TextDisplay tiêu đề đầu container: "## ⚡ FLASH SALE — …". */
  headerText: string;
  /** TextDisplay thân chính (chỉ có khi không có sản phẩm nào,
   *  hoặc ở board đã kết thúc); rỗng = bỏ khối. */
  bodyText: string;
  /** Các section sản phẩm đã kẹp trong ngân sách component/text. */
  products: FlashBoardProductView[];
  /** TextDisplay ghi chú khi board bị cắt bớt sản phẩm vì trần
   *  component; rỗng = không cắt. */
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
  // Dòng giá ĐÚNG khuôn mẫu đăng giá: bullet "•" + nhãn + giá
  // trong backtick như dòng "• <gói> : `giá`" của mẫu, và phần
  // flash theo đúng template dòng giá flash của mẫu ở
  // applyFlashToPricePostPayload ("<giá sale> · Flash −N%
  // (gốc <giá gốc>)") — ở board giá gốc thêm gạch ngang theo
  // chốt "giá gốc gạch -> giá sale".
  const price =
    `• Giá : \`${formatVnd(p.salePrice)}\` · Flash −${p.percent}% (gốc ~~${formatVnd(p.basePrice)}~~)`;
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
    // ⚡ là icon của dòng flash/giảm trong mẫu đăng giá (dòng
    // note "⚡ FLASH SALE … — giảm N%, đến …" của mẫu).
    `⚡ **Giảm:** ${sale.percent}%`,
    `**Thời gian:**\nTừ ${formatVnDateTime(sale.startsAt)}\nTới ${formatVnDateTime(sale.endsAt)}`,
  ].join("\n");
}

/** Dựng view board V2 cho đợt ĐANG chạy theo ĐÚNG khuôn mẫu
 *  đăng giá: container accent tím thương hiệu, mở đầu bằng
 *  TextDisplay tiêu đề, mỗi sản phẩm 2 TextDisplay (tên + dòng
 *  giá khuôn mẫu, KHÔNG ảnh/thumbnail), khối trạng thái/thời
 *  gian, subtext cuối container, các hàng nút NẰM TRONG
 *  container ở cuối (1 nút/sản phẩm, icon giỏ hàng như mẫu).
 *  Danh sách sản phẩm bị kẹp trong ngân sách component + text
 *  của Discord: sản phẩm vượt ngân sách bị cắt và board ghi chú
 *  số sản phẩm còn lại + link trang flash-sale (nút cũng chỉ
 *  dựng cho sản phẩm còn hiển thị). */
export function buildFlashBoardView(data: FlashBoardData): FlashBoardView {
  const headerText = `## ⚡ FLASH SALE — ${data.name}`.slice(0, 250);
  const statusText = statusTextFor(data, "Đang diễn ra");
  const footerText = `Flash Sale #${data.saleId} · Bấm nút của sản phẩm để mở ticket mua hàng ngay`;
  const bodyText = data.products.length
    ? ""
    : "Đợt sale đang chạy — bấm nút của sản phẩm bên dưới để mở ticket mua hàng.";

  // Ngân sách cố định: container + header + status + footer
  // (+ body khi không có sản phẩm).
  let usedComponents = 4 + (bodyText ? 1 : 0);
  let usedText = headerText.length + statusText.length + footerText.length + bodyText.length;
  const products: FlashBoardProductView[] = [];
  const buttons: FlashBoardButton[] = [];
  let truncated = 0;
  for (const p of data.products) {
    const pv = productView(p);
    const startsNewRow = buttons.length % FLASH_BOARD_BUTTONS_PER_ROW === 0;
    const cost = productComponentCost(pv) + 1 + (startsNewRow ? 1 : 0);
    const textCost = pv.nameText.length + pv.priceText.length;
    if (
      buttonRowsFull(buttons) ||
      usedComponents + cost > FLASH_BOARD_V2_MAX_COMPONENTS ||
      usedText + textCost > FLASH_BOARD_V2_TEXT_BUDGET
    ) {
      truncated++;
      continue;
    }
    products.push(pv);
    buttons.push({
      customId: buildFlashBuyCustomId(p.productId),
      label: p.name.slice(0, 80) || `Sản phẩm ${p.productId}`,
      emoji: FLASH_BOARD_BUTTON_EMOJI,
    });
    usedComponents += cost;
    usedText += textCost;
  }
  let noteText = "";
  if (truncated > 0) {
    noteText =
      `… và **${truncated}** sản phẩm nữa đang sale — xem đầy đủ tại https://punistore.com/flash-sale`;
    // Ghi chú tốn 1 component: nếu tràn trần thì bỏ bớt sản phẩm
    // cuối để nhường chỗ (giữ board luôn hợp lệ để đăng được).
    while (products.length && usedComponents + 1 > FLASH_BOARD_V2_MAX_COMPONENTS) {
      const removed = products.pop()!;
      buttons.pop();
      truncated++;
      usedComponents -= productComponentCost(removed) + 1;
      noteText =
        `… và **${truncated}** sản phẩm nữa đang sale — xem đầy đủ tại https://punistore.com/flash-sale`;
    }
  }
  const buttonRows: FlashBoardButton[][] = [];
  for (let i = 0; i < buttons.length && buttonRows.length < FLASH_BOARD_MAX_ROWS; i += FLASH_BOARD_BUTTONS_PER_ROW) {
    buttonRows.push(buttons.slice(i, i + FLASH_BOARD_BUTTONS_PER_ROW));
  }
  return {
    accentColor: FLASH_BOARD_ACCENT_COLOR,
    headerText,
    bodyText,
    products,
    noteText,
    statusText,
    footerText,
    buttonRows,
    ended: false,
  };
}

function buttonRowsFull(buttons: FlashBoardButton[]): boolean {
  return buttons.length >= FLASH_BOARD_BUTTONS_PER_ROW * FLASH_BOARD_MAX_ROWS;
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
    headerText: `## ⚡ FLASH SALE — ${sale.name}`.slice(0, 250),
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

// Lõi THUẦN của BOARD FLASH SALE trên Discord (Tín lệnh
// 2026-12-05 19:36 EST): giao diện giữ BỐ CỤC board cũ (1 embed
// đăng vào kênh, sửa TẠI CHỖ theo vân tay; dòng giá ~~gốc~~ ->
// giá sale kèm % giảm; các field Trạng thái / Thời gian; footer;
// hàng nút bấm) NHƯNG là Flash Sale — mọi câu chữ phía khách
// KHÔNG còn từ "stock"/"pick": bấm vào nút của một sản phẩm là
// MỞ TICKET MUA HÀNG với sản phẩm đó chọn sẵn (luồng mua Discord
// hiện hành), không qua bước chọn con hàng như board cũ.
// File này không chạm DB/Discord: dựng dữ liệu hiển thị + vân
// tay + parse custom_id nút; phần đồng bộ/poller/handler nằm ở
// lib/flash-board, phần đọc DB web nằm ở lib/web-catalog.
import { createHash } from "crypto";
import { formatVnd, formatVnDateTime } from "./format";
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

/** Màu embed board — cùng tông tím thương hiệu của BXH. */
export const FLASH_BOARD_COLOR = 0x7c5cff;

/** Số nút tối đa trên 1 hàng (giới hạn Discord). */
export const FLASH_BOARD_BUTTONS_PER_ROW = 5;
/** Số hàng nút tối đa trên 1 tin (giới hạn Discord). */
export const FLASH_BOARD_MAX_ROWS = 5;

export interface FlashBoardButton {
  customId: string;
  label: string;
}

export interface FlashBoardField {
  name: string;
  value: string;
  inline: boolean;
}

export interface FlashBoardView {
  title: string;
  description: string;
  fields: FlashBoardField[];
  footerText: string;
  color: number;
  /** Các hàng nút; rỗng = board không bấm được (đợt đã kết thúc). */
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

function productLine(p: FlashBoardProductData): string {
  const price =
    `**${p.name}**\nGiá gốc: ~~${formatVnd(p.basePrice)}~~ → **Giá sale: ${formatVnd(p.salePrice)}** (giảm ${p.percent}%)`;
  return p.remaining != null ? `${price}\nCòn **${p.remaining}** lượt sale` : price;
}

/** Dựng view board cho đợt ĐANG chạy theo bố cục board cũ:
 *  title "FLASH SALE — <tên đợt>", thân liệt kê từng sản phẩm
 *  (giá gốc gạch -> giá sale + % giảm, kèm "Còn X lượt" khi sản
 *  phẩm có đặt giới hạn lượt), field Trạng thái + Thời gian,
 *  footer hướng dẫn bấm nút mở ticket, 1 nút / sản phẩm. */
export function buildFlashBoardView(data: FlashBoardData): FlashBoardView {
  const lines = data.products.map(productLine);
  const description = (
    lines.length
      ? lines.join("\n\n")
      : "Đợt sale đang chạy — bấm nút của sản phẩm bên dưới để mở ticket mua hàng."
  ).slice(0, 4000);
  const buttons: FlashBoardButton[] = data.products.map((p) => ({
    customId: buildFlashBuyCustomId(p.productId),
    label: p.name.slice(0, 80) || `Sản phẩm ${p.productId}`,
  }));
  const buttonRows: FlashBoardButton[][] = [];
  for (let i = 0; i < buttons.length && buttonRows.length < FLASH_BOARD_MAX_ROWS; i += FLASH_BOARD_BUTTONS_PER_ROW) {
    buttonRows.push(buttons.slice(i, i + FLASH_BOARD_BUTTONS_PER_ROW));
  }
  return {
    title: `FLASH SALE — ${data.name}`.slice(0, 250),
    description,
    fields: [
      { name: "Trạng thái", value: "Đang diễn ra", inline: true },
      { name: "Giảm", value: `${data.percent}%`, inline: true },
      {
        name: "Thời gian",
        value: `Từ ${formatVnDateTime(data.startsAt)}\nTới ${formatVnDateTime(data.endsAt)}`,
        inline: false,
      },
    ],
    footerText: `Flash Sale #${data.saleId} · Bấm vào sản phẩm để mở ticket mua hàng ngay`,
    color: FLASH_BOARD_COLOR,
    buttonRows,
    ended: false,
  };
}

/** View board khi đợt ĐÃ kết thúc: giữ khung cũ, bỏ toàn bộ nút,
 *  trạng thái ghi rõ đã kết thúc — đăng/sửa đúng 1 lần theo vân tay. */
export function buildFlashBoardEndedView(sale: {
  id: number;
  name: string;
  percent: number;
  startsAt: Date;
  endsAt: Date;
}): FlashBoardView {
  return {
    title: `FLASH SALE — ${sale.name}`.slice(0, 250),
    description: "Đợt Flash Sale này đã kết thúc. Cảm ơn bạn đã quan tâm — đợt sale tiếp theo sẽ được thông báo tại đây.",
    fields: [
      { name: "Trạng thái", value: "Đã kết thúc", inline: true },
      { name: "Giảm", value: `${sale.percent}%`, inline: true },
      {
        name: "Thời gian",
        value: `Từ ${formatVnDateTime(sale.startsAt)}\nTới ${formatVnDateTime(sale.endsAt)}`,
        inline: false,
      },
    ],
    footerText: `Flash Sale #${sale.id} · Đợt sale đã kết thúc`,
    color: FLASH_BOARD_COLOR,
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
        t: view.title,
        d: view.description,
        f: view.fields,
        ft: view.footerText,
        b: view.buttonRows,
        e: view.ended,
      }),
    )
    .digest("hex")
    .slice(0, 32);
}

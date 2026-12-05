import { randomBytes } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";

/**
 * Ảnh sản phẩm tải lên từ Mini App admin (Tín lệnh 2026-11-28 17:53:
 * form sản phẩm chuyển từ DÁN LINK sang TẢI LÊN, chỉ đúng 1 ảnh).
 *
 * - Kiểm tra bằng CHỮ KÝ FILE thật (magic bytes), không tin MIME do
 *   trình duyệt khai: chỉ PNG / JPG / WebP, tối đa 1MB.
 * - File lưu NGOÀI thư mục build: <cwd>/data/product-images (trên
 *   VPS là /opt/smmv2/data/product-images) — restart/redeploy/build
 *   lại .next KHÔNG mất ảnh. Ghi đè bằng env PRODUCT_IMAGE_DIR.
 * - Phục vụ qua GET /api/activity/pimg/<tên file>: path này nằm
 *   trong allowlist Caddy Phase D (/api/activity/*) nên KHÔNG cần
 *   mở thêm đường Caddy; bot Discord lấy URL tuyệt đối qua
 *   absolutizeImageUrl (site_url + path) như ảnh ngoài trước đây.
 *   (Tên "pimg" — tránh trùng route khách /api/activity/img CŨ đã
 *   bị gỡ ở đợt Mini App admin-only, test-discord-activity 10a
 *   canh không cho route đó sống lại.)
 * - Tên file là hex ngẫu nhiên 32 ký tự — không chứa thông tin sản
 *   phẩm, không đoán được, không trùng khi tải lại.
 */

export const PRODUCT_IMAGE_MAX_BYTES = 1024 * 1024; // 1MB
export const PRODUCT_IMAGE_URL_PREFIX = "/api/activity/pimg/";
const NAME_RE = /^[a-f0-9]{32}\.(png|jpg|webp)$/;

export type ProductImageExt = "png" | "jpg" | "webp";

/** Nhận diện loại ảnh bằng chữ ký file (magic bytes). null = không
 *  phải PNG/JPG/WebP thật (kể cả khi MIME khai đúng). */
export function sniffProductImageType(bytes: Uint8Array): ProductImageExt | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && // "RIFF"
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50 // "WEBP"
  ) return "webp";
  return null;
}

export const PRODUCT_IMAGE_CONTENT_TYPES: Record<ProductImageExt, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};

/** URL nội bộ của ảnh tải lên có đúng định dạng không (dùng khi
 *  lưu sản phẩm + khi phục vụ file — chặn tuyệt đối path lạ). */
export function isProductImageUrl(url: unknown): url is string {
  return (
    typeof url === "string" &&
    url.startsWith(PRODUCT_IMAGE_URL_PREFIX) &&
    NAME_RE.test(url.slice(PRODUCT_IMAGE_URL_PREFIX.length))
  );
}

/** Ảnh sản phẩm hợp lệ để LƯU vào PremiumProduct.imageUrl: ảnh tải
 *  lên nội bộ, hoặc URL http(s) ngoài (tương thích ngược — sản phẩm
 *  cũ đang có ảnh dạng link ngoài vẫn giữ/hiển thị bình thường). */
export function isStorableProductImageUrl(url: string): boolean {
  if (isProductImageUrl(url)) return true;
  return /^https?:\/\/\S+$/i.test(url);
}

export function productImageDir(): string {
  return process.env.PRODUCT_IMAGE_DIR || path.join(process.cwd(), "data", "product-images");
}

export type SaveProductImageResult =
  | { ok: true; url: string; ext: ProductImageExt; bytes: number }
  | { ok: false; error: string };

/** Validate + ghi file ảnh sản phẩm. Lỗi trả câu tiếng Việt rõ lý do
 *  để hiện thẳng lên toast của Mini App. */
export async function saveProductImage(bytes: Uint8Array): Promise<SaveProductImageResult> {
  if (!bytes.length) return { ok: false, error: "File ảnh trống." };
  if (bytes.length > PRODUCT_IMAGE_MAX_BYTES) {
    return { ok: false, error: "Ảnh vượt quá 1MB — hãy chọn ảnh nhỏ hơn." };
  }
  const ext = sniffProductImageType(bytes);
  if (!ext) return { ok: false, error: "File không phải ảnh PNG, JPG hoặc WebP." };
  const name = `${randomBytes(16).toString("hex")}.${ext}`;
  const dir = productImageDir();
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), bytes);
  return { ok: true, url: `${PRODUCT_IMAGE_URL_PREFIX}${name}`, ext, bytes: bytes.length };
}

/** Đọc file ảnh để phục vụ ra ngoài. Tên file kiểm bằng regex chặt
 *  trước khi chạm đĩa — không có đường nào đọc file ngoài thư mục. */
export async function readProductImage(
  name: string,
): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (!NAME_RE.test(name)) return null;
  const ext = name.split(".").pop() as ProductImageExt;
  try {
    const bytes = await readFile(path.join(productImageDir(), name));
    return { bytes, contentType: PRODUCT_IMAGE_CONTENT_TYPES[ext] };
  } catch {
    return null;
  }
}

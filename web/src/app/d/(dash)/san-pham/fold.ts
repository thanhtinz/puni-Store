/** Bỏ dấu tiếng Việt + thường hoá để tìm kiếm/lọc ở bảng sản
 *  phẩm khớp không dấu (dùng chung server page + client
 *  toolbar). */
export function foldVi(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0111/g, "d");
}

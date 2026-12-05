import "./test-bootstrap";
/**
 * Test tìm kiếm sản phẩm trong catalog bot (lệnh Tín 2026-11-20):
 * khớp không dấu tiếng Việt, mọi từ đều phải có mặt, giới hạn kết
 * quả, kèm nhóm của từng kết quả. Hàm thuần — không cần DB.
 * Chạy: npx tsx scripts/test-catalog-search.ts
 */
import { searchCatalogProducts, normalizeSearchText, absolutizeImageUrl, type CatalogGroup } from "../src/lib/discord-catalog";

let pass = 0, fail = 0;
function ok(cond: boolean, label: string) { if (cond) { pass++; console.log("PASS", label); } else { fail++; console.log("FAIL", label); } }

const groups: CatalogGroup[] = [
  { key: "premium", label: "Premium", products: [
    { id: 1, name: "CapCut Pro 1 tháng", min: 1000 },
    { id: 2, name: "Netflix Premium 4K", min: 2000 },
    { id: 3, name: "Tài khoản Canva Pro", min: 500 },
  ] },
  { key: "topups", label: "Top-Up", products: [
    { id: 4, name: "Free Fire — Nạp Kim Cương", min: 300 },
    { id: 5, name: "capcut template pack", min: 100 },
  ] },
];

ok(normalizeSearchText("Tài Khoản Đắt") === "tai khoan dat", "bỏ dấu + thường hoá + đ->d");
ok(searchCatalogProducts(groups, "capcut").length === 2, "tìm 'capcut' ra 2 kết quả ở 2 nhóm");
ok(searchCatalogProducts(groups, "tai khoan canva")[0]?.id === 3, "gõ không dấu khớp tên có dấu");
ok(searchCatalogProducts(groups, "Tài khoản")[0]?.id === 3, "gõ có dấu cũng khớp");
ok(searchCatalogProducts(groups, "netflix 4k")[0]?.id === 2, "nhiều từ: mọi từ đều phải có mặt");
ok(searchCatalogProducts(groups, "netflix 8k").length === 0, "thiếu một từ -> không khớp");
ok(searchCatalogProducts(groups, "xyz khong co").length === 0, "không có -> mảng rỗng (bot báo không tìm thấy)");
ok(searchCatalogProducts(groups, "   ").length === 0, "từ khoá rỗng -> rỗng");
const limited = searchCatalogProducts(groups, "a", 2);
ok(limited.length === 2 && !!limited[0].groupKey && !!limited[0].groupLabel, "giới hạn số kết quả + kèm nhóm");

// Ảnh sản phẩm: đường dẫn tương đối phải thành URL tuyệt đối cho bot.
ok(absolutizeImageUrl("/media/4", "https://bntshop.com") === "https://bntshop.com/media/4", "ảnh /media -> tuyệt đối");
ok(absolutizeImageUrl("/media/4", "https://bntshop.com/") === "https://bntshop.com/media/4", "site có / cuối không bị nhân đôi");
ok(absolutizeImageUrl("https://cdn.example.com/a.jpg", "https://bntshop.com") === "https://cdn.example.com/a.jpg", "URL tuyệt đối giữ nguyên");
ok(absolutizeImageUrl(null, "https://bntshop.com") === null && absolutizeImageUrl("", "https://bntshop.com") === null, "không ảnh -> null");

console.log(`\nKẾT QUẢ: ${pass} PASS, ${fail} FAIL`);
if (fail > 0) process.exit(1);

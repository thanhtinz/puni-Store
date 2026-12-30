// node preview/lucian-review.cjs outputs/work/lucian.tsv outputs
// Read only the public Lucian API v1 catalog index. No external JS or installer.
// Store our own notes and ID references, without republishing the downloaded examples.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const [meta,head,...lines]=fs.readFileSync(process.argv[2],"utf8").trim().split(/\r?\n/);
assert.match(meta,/count=480 · version=b3be7826ba/);
assert.equal(lines.length,480);
const out=path.resolve(process.argv[3]||"outputs");
const sections=["Mới áp dụng","Đợt trước","Có cách tương đương","Cần dữ liệu hoặc nghiệp vụ","Hướng giao diện khác","Ngoài phạm vi"];
const review=new Map();
const group=(ids,reason,type=0,screen="",route="")=>{
  for(const n of ids) {
    assert(!review.has(n),"Duplicate "+n);
    review.set(n,[type,reason,screen,route]);
  }
};
group([8],"Sao chép riêng mã đơn hoặc ID của mình. Chọn thủ công nếu trình duyệt từ chối.",0,"","account");
group([24],"Lọc theo phân bố giá và chỉnh trần bằng thanh kéo. Biểu đồ giá trong quản trị có thể chọn theo khoảng.",0,"features/budget-390","products");
group([32],"Thả ảnh vào vùng thử khung. Kiểm tra định dạng và giới hạn kích thước trên máy.",0,"features/avatar-390","detail");
group([43],"Chỉ báo trang Decor di chuyển khi đổi trang.",0,"after/catalog-390","catalog");
group([46],"Mở bảng tìm nhanh, tìm mặt hàng, dùng ↑ ↓ và Enter. Escape đóng bảng.",0,"features/finder-390");
group([50],"Nghiêng nhẹ thẻ theo con trỏ chính xác. Giữ nút thao tác ổn định.",0,"after/home-1440");
group([51],"Ảnh sản phẩm bay về biểu tượng giỏ khi số dòng tăng.",0,"features/mini-cart-390","catalog");
group([69],"Căn và thu phóng ảnh cá nhân trong khung tròn. Có thể hủy, đặt lại hoặc áp dụng.",0,"features/avatar-390","detail");
group([76],"Di chuyển chú thích giữa các nút chỉ có biểu tượng. Hỗ trợ focus bàn phím.",0,"","catalog");
group([90],"Kết nối lỗi có nút tải lại. Chỉ lặp thao tác đọc dữ liệu.",0,"after/admin-390");
group([95],"Các thanh tình trạng kho cập nhật theo kết quả truy vấn.",0,"after/stock-390");
group([97],"Vòng tỷ lệ đơn theo trạng thái, chọn một phần để lọc.",0,"after/orders-1440");
group([164],"Chia lại phân bố giá thành 4 hoặc 8 nhóm.",0,"after/price-range-390","pricing");
group([166],"Nhật ký có thể giới hạn vào những mục lỗi.",0,"after/admin-390");
group([219],"Chuyển sáng tối theo vòng tròn từ nút chủ đề khi trình duyệt hỗ trợ.",0,"after/night-390");
group([228],"Viền thẻ sáng tại vị trí chuột, không áp dụng khi cảm ứng.",0,"after/products-1440","products");
group([237],"Hai dòng tiêu đề ở banner xuất hiện lần lượt.",0,"after/home-390");
group([240],"Giữ icon giỏ 0,5 giây hoặc nhấn ↓ khi đang chọn giỏ để xem nhanh. Bấm thường vào giỏ đầy đủ.",0,"features/mini-cart-390","detail");
group([249],"Gợi ý khi gõ cập nhật tên, ảnh và giá từ catalog.",0,"after/search-390");
group([251],"Các thẻ ở trang chủ lần lượt xuất hiện khi cuộn đến.",0,"after/home-1440");
group([258],"Hiệu ứng chuyển nét khi ảnh Decor tải xong.",0,"after/catalog-390","catalog");
group([267],"Nhãn ngôn ngữ mới hiện sau khi đổi lựa chọn.",0,"after/currency-390");
group([282],"Mở dần ảnh bìa khi chuyển bộ sưu tập.",0,"after/collection-390");
group([308],"Ảnh đổi vị trí và kích cỡ khi chuyển qua lại lưới và danh sách.",0,"after/products-390","products");
group([317],"Sắp xếp vẫn theo dõi được vị trí thẻ và dòng kho.",0,"after/stock-390","products");
group([321],"Rèm ngắn trên tiêu đề khi đổi mục. Nội dung vẫn nhận thao tác.",0,"after/products-390","products");
group([324],"Trượt từ danh sách vào chi tiết.",0,"after/detail-390","catalog");
group([328],"Khung xem nhanh mở từ vị trí thẻ vừa bấm.",0,"","products");
group([336],"Giỏ nhanh trên điện thoại có ba mức. Kéo vạch lên hoặc xuống, hoặc chọn vạch rồi dùng phím mũi tên.",0,"features/mini-cart-390","detail");
group([339],"Chuyển bìa bộ sưu tập bằng vuốt, nút hoặc phím mũi tên.",0,"after/collection-390");
group([467],"Vòng giới hạn lời nhắn trên thiệp quà tặng.",0,"after/gift-390","detail");
group([470],"Hoàn tác lượt xóa gần nhất, khôi phục focus. Khi đặt hàng, hủy quyền hoàn tác cũ.",0,"after/cart-390","detail");
group([471],"Phím Ctrl+K hay ⌘K. Trên điện thoại chọn nút bên phải ô tìm.",0,"features/finder-390");
assert.equal(review.size,33);
group([2,216,270,373],"Mũi tên, banner mèo và đường gạch chân điều hướng.",1,"after/home-1440");
group([39,408,412,416,417,447,448,449,450],"Điều hướng, tài khoản, menu, chủ đề, ngôn ngữ và phân trang.",1,"after/menu-390");
group([79,92,292,305,429,439],"Chờ ảnh, trạng thái trống, lọc và gợi ý tìm kiếm.",1,"after/search-390");
group([22,61,288,293,441],"Lưu, xem ảnh, mở nội dung, so sánh và chọn gói.",1,"after/detail-390","detail");
group([14,18,20,342,442,443,444,445],"Chọn món, số lượng, quà, giỏ, các bước đặt hàng và ưu đãi.",1,"after/checkout-390","detail");
group([35,178,227,434,435,438],"Cập nhật số liệu, thao tác kho, phản hồi và xác thực.",1,"after/admin-390");
assert.equal(review.size,71);
// Classify alternate approaches separately from missing business data.
group([12,13,15,19,21,23,27,31,37,40,41,42,45,47,48,53,56,60,62,66,70,71,72,77,80,87,98,103,133,175,200,208,212,213,221,230,236,241,242,273,278,286,289,312,343,354,369,402,413,415,418,419,420,423,425,426,432,433,437,440,475],"Đã có luồng cho thao tác này. Tránh hai bộ điều khiển cạnh tranh cùng một tác vụ.",2);
group([3,4,5,6,10,16,25,28,29,30,33,38,44,52,54,57,58,68,73,74,75,81,83,85,89,91,93,96,100,124,130,144,151,152,153,155,156,157,158,160,161,162,163,165,167,168,169,170,171,176,177,179,180,181,182,184,188,189,190,191,197,199,201,203,207,210,215,217,220,225,234,238,239,243,244,246,248,250,252,253,254,255,261,264,265,269,271,274,275,283,285,290,295,298,299,302,311,322,350,353,355,358,359,364,365,366,370,372,374,380,384,386,387,399,400,409,410,411,414,421,422,424,427,428,430,431,436,446,462,466,473,477,478],"Cần đối chiếu dữ liệu, chính sách, endpoint hoặc quyền nghiệp vụ tại V2. Không tự tạo thông báo, doanh số hay lời hứa.",3);
group([26,36,63,64,65,67,137,185,186,209,232,401,403,404,405,406,407,480],"Không thêm phương thức đăng nhập, thu thông tin thanh toán hoặc xác thực mới khi chưa xác nhận hệ thống thật.",3);
group([320,331],"Luồng Decor ngẫu nhiên đã có bước kiểm giá. Không mô phỏng tỷ lệ thắng hoặc kết quả trước khi hệ thống xác nhận.",3);
group([1,7,9,11,17,34,49,55,59,78,82,84,88,99,202,204,205,206,211,214,218,223,226,231,235,245,247,256,257,260,263,266,276,281,294,306,307,309,310,314,315,318,319,323,325,326,327,329,330,332,334,335,338,340,341,345,346,347,348,349,351,352,356,357,360,361,363,368,371,375,376,377,378,379,382,383,385,388,389,390,392,394,396,397,459,460,465,469,479],"Kiểu trình bày khác. Tránh che ảnh sản phẩm, làm chữ khó đọc, chặn cuộn hoặc thêm chuyển động không gắn với hành động mua.",4);
const rows=lines.map((line,i)=>{
  const [id,,cat]=line.split("\t");assert.equal(+id,i+1);
  const [status,note,picture,route]=review.get(+id)||[5,"Công cụ dành cho lĩnh vực khác, chưa có tác vụ tương ứng trên Puni.","",""];
  if(picture)assert(fs.existsSync(path.join(out,picture+".jpg")),picture);
  return {id,cat,status,note,picture,route};
});
const counts=sections.map((_,i)=>rows.filter(r=>r.status===i).length);
console.log("Lucian review",counts,rows.length);
const html=fs.readFileSync(path.join(__dirname,"lucian-review.html"),"utf8")
  .replace("/*DATA*/",()=>JSON.stringify({rows,counts,sections}).replaceAll("<","\\u003c"));
fs.writeFileSync(path.join(out,"Thu-vien-Lucian.html"),html);

// node preview/design-report.cjs outputs
const path=require("node:path");
const fs=require("node:fs");
const dir=path.resolve(process.argv[2]||"outputs");
const pages={
  home:"Trang chủ",night:"Giao diện tối",menu:"Menu",currency:"Ngôn ngữ và tiền tệ",
  search:"Tìm kiếm",products:"Sản phẩm",filters:"Bộ lọc",catalog:"Decor",
  collection:"Bộ sưu tập",detail:"Chi tiết sản phẩm",boost:"Server Boost",random:"Decor ngẫu nhiên",
  cart:"Giỏ hàng",checkout:"Kiểm tra đơn",gift:"Tặng qua Discord",account:"Tài khoản và đơn hàng",
  admin:"Quản trị Lab",review:"Đối chiếu Decor",pricing:"Bảng giá nháp"
};
for(const page of Object.keys(pages)) for(const side of ["before","after"]) for(const width of [390,1440]){
  if(!fs.statSync(path.join(dir,side,page+"-"+width+".jpg")).size) throw Error("Missing screenshot");
}
fs.writeFileSync(path.join(dir,"So-sanh-Puni.html"),`<!doctype html>
<html lang="vi">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Puni Store · So sánh giao diện</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1820px;background:#f9f8f5;color:#221d35;font:16px/1.45 "Segoe UI",system-ui,sans-serif;padding:24px clamp(14px,4vw,60px) 45px}
header,form,.controls{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px}
header{border-bottom:1px solid #dcd9e3;padding-bottom:18px}h1{font-size:clamp(22px,2vw,32px);line-height:1.15;letter-spacing:-.04em;margin:0}
h1 span{color:#6338d5}p{margin:18px 0;color:#554e68}a{color:#5731b9}form{justify-content:flex-start}
select,button,header a{font:inherit;background:white;color:inherit;padding:9px 14px;border:1px solid #d8d4df;border-radius:10px;cursor:pointer;min-height:44px;max-width:100%}
header a,button[aria-pressed=true]{font-weight:600;text-decoration:none;background:#5b34cb;color:white;border-color:#5b34cb}
:focus-visible{outline:3px solid #ba5c20;outline-offset:3px}
section{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;margin:auto}
body.small section{max-width:800px}section figure{margin:0}img{max-width:100%;display:block;border-radius:13px;outline:1px solid #dedbe7}
figcaption{margin:15px 0 9px;font-weight:650}figcaption span{font-weight:400;color:#686178}
section a{display:block;cursor:zoom-in}small{display:block;margin-top:16px}
@media(max-width:690px){body{padding-top:14px}section{grid-template-columns:1fr;gap:0}figure:last-child{order:-1}form{gap:6px}select{width:100%}}
</style>
<body class="small">
<header><h1>Puni<span>Store</span> · Đối chiếu giao diện</h1><a id="try" href="release/Puni.html" target="_blank" rel="noopener">Thử giao diện mới ↗</a></header>
<p>Chọn một trong 19 màn hình. Bấm vào ảnh để xem đúng kích thước. Mở bản thử để trải nghiệm hiệu ứng, chuyển màu và mua thử.</p>
<form onsubmit="return false">
<select aria-label="Màn hình" id="page">${Object.entries(pages).map(([name,title])=>'<option value="'+name+'">'+title+'</option>').join("")}</select>
<div class="controls"><button type="button" aria-pressed="true" id="phone">390 px</button><button type="button" aria-pressed="false" id="wide">1440 px</button></div>
<a href="live-390.jpg" id="live" target="_blank" rel="noopener">Ảnh trang chủ đang phát hành ↗</a>
</form>
<section aria-live="polite">
<figure><figcaption>Trước <span>· Bản thử 7b0be12</span></figcaption><a target="_blank" rel="noopener"><img alt="Trước"></a></figure>
<figure><figcaption>Sau <span>· Bản thử trên máy</span></figcaption><a target="_blank" rel="noopener"><img alt="Sau"></a></figure>
</section>
<small id="tip"></small>
<small>Ảnh chụp trong Edge. Tỷ giá và đơn hàng trong ảnh là dữ liệu kiểm thử. Website thật vẫn chạy bản riêng. Không nhập thông tin thanh toán.</small>
<script>
const get=id=>document.getElementById(id);
const routes={products:"-products",filters:"-products",detail:"-detail",catalog:"-catalog",boost:"-Boost",random:"-Random",pricing:"-pricing",cart:"#cart",account:"#account",gift:"-detail",checkout:"-detail"};
let width=390;
function draw(w){
  width=w;
  const key=get("page").value;
  document.body.classList.toggle("small",w===390);
  get("phone").setAttribute("aria-pressed",w===390);
  get("wide").setAttribute("aria-pressed",w===1440);
  document.querySelectorAll("figure img").forEach((img,i)=>{
    img.src=img.parentElement.href=(i?"after/":"before/")+key+"-"+w+".jpg";
    img.alt=(i?"Sau · ":"Trước · ")+get("page").selectedOptions[0].text+" · "+w;
  });
  get("live").href="live-"+w+".jpg";
  const route=routes[key]||"";
  get("try").href="release/Puni"+(route.startsWith("#")?".html"+route:route+".html");
  get("tip").textContent=["review","admin"].includes(key)?"Ảnh quản trị dùng dữ liệu thử riêng. Chạy Mo-Puni-Thu.cmd để mở cửa hàng Lab và đường dẫn /admin.":(["gift","checkout","cart"].includes(key)?"Thêm hàng từ trang chi tiết, mở giỏ rồi chọn kiểm tra đơn để thử tặng bạn bè.":"Thử di chuột lên banner, mở menu, bấm tim, đổi giao diện hoặc cuộn xuống danh mục. Hiệu ứng tuân theo cài đặt giảm chuyển động trên máy.");
}
get("page").onchange=()=>draw(width);
get("phone").onclick=()=>draw(390);get("wide").onclick=()=>draw(1440);draw(width);
</script></body></html>`);

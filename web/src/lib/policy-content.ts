/**
 * NỘI DUNG TRANG CHÍNH SÁCH CÔNG KHAI (nguồn chuỗi duy nhất cho
 * trang /chinh-sach-bao-mat + /dieu-khoan và cho hệ dịch): nội
 * dung mô tả ĐÚNG cách hệ thống thật thu thập/xử lý dữ liệu —
 * không cam kết pháp lý nào ngoài những gì hệ thống làm.
 * Dịch 1 lần qua bảng Translation (entityType "policy"); trang
 * render theo cookie ngôn ngữ, VI là gốc.
 */
import type { TranslateItem } from "./translate";

export type PolicySection = { h: string; paras?: string[]; bullets?: string[] };

export const PRIVACY_TITLE = "Chính sách quyền riêng tư";
export const PRIVACY_UPDATED_LABEL = "Cập nhật lần cuối:";

export function privacySubtitle(shopName: string): string {
  return `Cách ${shopName} thu thập, sử dụng và bảo vệ thông tin của bạn khi bạn dùng website này.`;
}

export function privacySections(supportEmail: string): PolicySection[] {
  return [
    {
      h: "1. Thông tin chúng tôi thu thập",
      paras: [
        "Khi bạn đăng nhập và sử dụng website, shop thu thập các nhóm thông tin sau ở mức tối thiểu cần thiết để vận hành dịch vụ:",
      ],
      bullets: [
        "Thông tin tài khoản khi đăng nhập bằng Discord: mã định danh tài khoản Discord, tên hiển thị và ảnh đại diện của bạn. Shop không nhận và không lưu mật khẩu Discord của bạn.",
        "Thông tin tài khoản khi đăng nhập bằng Google: mã định danh, tên và địa chỉ email của bạn. Phiên đăng nhập Google chỉ dùng ở mức khách mua hàng trên web; các khu vực gắn với vai trò trong server Discord vẫn yêu cầu đăng nhập bằng Discord.",
        "Thông tin đơn hàng: sản phẩm và gói bạn mua, số tiền, phương thức thanh toán, trạng thái đơn và nội dung giao hàng — để xử lý đơn và để bạn tra cứu lại bất cứ lúc nào.",
        "Nội dung bạn chủ động gửi cho shop: ticket hỗ trợ, yêu cầu bảo hành, góp ý và đánh giá sản phẩm.",
        "Thông tin kỹ thuật ở mức cơ bản phục vụ vận hành và bảo mật: cookie phiên đăng nhập, thời điểm truy cập và địa chỉ IP trong nhật ký hệ thống.",
      ],
    },
    {
      h: "2. Mục đích sử dụng thông tin",
      bullets: [
        "Tạo và duy trì tài khoản, phiên đăng nhập của bạn trên website và trong ứng dụng của shop trên Discord.",
        "Xử lý đơn hàng: xác nhận thanh toán, giao hàng, bảo hành và tra cứu lịch sử mua hàng.",
        "Hỗ trợ khách hàng: tiếp nhận và giải quyết ticket, góp ý và khiếu nại liên quan đến đơn hàng.",
        "Bảo vệ hệ thống: phát hiện và ngăn chặn gian lận, lạm dụng và truy cập trái phép.",
        "Liên hệ với bạn về chính đơn hàng của bạn khi cần (ví dụ: thông báo trạng thái giao hàng hoặc vấn đề phát sinh).",
      ],
    },
    {
      h: "3. Thông tin thanh toán",
      paras: [
        "Thanh toán tại shop được thực hiện trực tiếp cho từng đơn qua các đối tác cổng thanh toán (chuyển khoản ngân hàng qua SePay, USDT qua BNT Pay). Shop không lưu trữ số thẻ, thông tin tài khoản ngân hàng đầy đủ hay khoá ví của bạn — các thông tin này do đối tác thanh toán xử lý theo chính sách riêng của họ. Shop chỉ nhận kết quả xác nhận thanh toán (mã đơn, số tiền, trạng thái) để chốt và giao đơn cho bạn.",
      ],
    },
    {
      h: "4. Cookie và phiên đăng nhập",
      paras: [
        "Website dùng cookie phiên đăng nhập để ghi nhớ rằng bạn đã đăng nhập, giúp bạn không phải đăng nhập lại ở mỗi lần mở trang. Đây là cookie cần thiết cho hoạt động của website; shop không dùng cookie theo dõi quảng cáo của bên thứ ba. Bạn có thể xoá cookie trong trình duyệt bất cứ lúc nào — khi đó phiên đăng nhập hiện tại sẽ kết thúc.",
      ],
    },
    {
      h: "5. Chia sẻ thông tin với bên thứ ba",
      paras: [
        "Shop không bán và không cho thuê dữ liệu cá nhân của bạn. Thông tin chỉ được chia sẻ trong các trường hợp sau, luôn ở mức tối thiểu cần thiết:",
      ],
      bullets: [
        "Discord và Google: phục vụ việc đăng nhập và đối chiếu tài khoản của bạn.",
        "Đối tác cổng thanh toán: để xác nhận giao dịch cho đơn hàng của bạn.",
        "Nhà cung cấp nguồn hàng (ví dụ đối tác cung cấp dịch vụ Boost và Trang trí Discord): chỉ những dữ liệu cần thiết để thực hiện việc giao đúng dịch vụ bạn đã mua.",
        "Cơ quan có thẩm quyền khi có yêu cầu hợp pháp theo quy định của pháp luật.",
      ],
    },
    {
      h: "6. Thời gian lưu trữ",
      paras: [
        "Dữ liệu tài khoản và đơn hàng được lưu trong thời gian bạn còn sử dụng dịch vụ và trong khoảng thời gian cần thiết sau đó để hỗ trợ tra cứu đơn, bảo hành và giải quyết tranh chấp. Cookie phiên chỉ tồn tại trong thời hạn của phiên đăng nhập. Khi bạn yêu cầu xoá dữ liệu theo Mục 8, shop sẽ xoá hoặc ẩn danh hoá dữ liệu cá nhân của bạn, trừ phần thông tin giao dịch mà shop buộc phải giữ lại để đối chiếu sổ sách và xử lý tranh chấp còn hiệu lực.",
      ],
    },
    {
      h: "7. Bảo mật thông tin",
      paras: [
        "Toàn bộ kết nối tới website đều được mã hoá qua HTTPS. Bạn đăng nhập thông qua Discord hoặc Google nên shop không lưu mật khẩu của bạn. Quyền truy cập dữ liệu khách hàng trong nội bộ shop được giới hạn cho nhân sự vận hành có phận sự xử lý đơn hàng và hỗ trợ. Dù vậy, không có hệ thống nào trên Internet an toàn tuyệt đối — nếu phát hiện điều bất thường liên quan đến tài khoản của mình, hãy liên hệ ngay với shop theo Mục 10.",
      ],
    },
    {
      h: "8. Quyền của bạn",
      bullets: [
        "Xem thông tin tài khoản và toàn bộ lịch sử đơn hàng của mình sau khi đăng nhập.",
        "Yêu cầu chỉnh sửa thông tin chưa chính xác.",
        "Yêu cầu xoá dữ liệu cá nhân của bạn khỏi hệ thống của shop (việc xoá có thể khiến shop không còn tra cứu được các đơn cũ để hỗ trợ bạn).",
        "Rút lại sự đồng ý đối với việc xử lý dữ liệu không thiết yếu cho vận hành đơn hàng.",
      ],
    },
    {
      h: "9. Thay đổi chính sách này",
      paras: [
        "Shop có thể cập nhật Chính sách quyền riêng tư khi cách vận hành thay đổi. Bản mới nhất luôn được đăng tại trang này kèm ngày cập nhật ở đầu trang; thay đổi có hiệu lực kể từ ngày cập nhật được ghi. Việc bạn tiếp tục sử dụng website sau ngày cập nhật đồng nghĩa với việc bạn chấp nhận bản chính sách mới.",
      ],
    },
    {
      h: "10. Liên hệ",
      paras: [
        `Mọi câu hỏi hoặc yêu cầu liên quan đến dữ liệu cá nhân, vui lòng gửi email tới ${supportEmail} hoặc mở ticket hỗ trợ trong server Discord của shop. Shop sẽ phản hồi và xử lý yêu cầu của bạn trong thời gian hợp lý.`,
      ],
    },
  ];
}

/** Toàn bộ chuỗi của trang quyền riêng tư dưới dạng mục dịch. */
export function privacyItems(shopName: string, supportEmail: string): TranslateItem[] {
  const items: TranslateItem[] = [
    { entityType: "policy", entityId: "privacy", field: "title", source: PRIVACY_TITLE },
    { entityType: "policy", entityId: "privacy", field: "subtitle", source: privacySubtitle(shopName) },
    { entityType: "policy", entityId: "privacy", field: "updatedLabel", source: PRIVACY_UPDATED_LABEL },
  ];
  privacySections(supportEmail).forEach((sec, i) => {
    items.push({ entityType: "policy", entityId: "privacy", field: `s${i}h`, source: sec.h });
    (sec.paras ?? []).forEach((p, j) => items.push({ entityType: "policy", entityId: "privacy", field: `s${i}p${j}`, source: p }));
    (sec.bullets ?? []).forEach((b, j) => items.push({ entityType: "policy", entityId: "privacy", field: `s${i}b${j}`, source: b }));
  });
  return items;
}

export const TERMS_EMPTY_NOTE = "Nội dung điều khoản đang được cập nhật.";

export function termsItems(title: string): TranslateItem[] {
  return [
    { entityType: "policy", entityId: "terms", field: "title", source: title },
    { entityType: "policy", entityId: "terms", field: "emptyNote", source: TERMS_EMPTY_NOTE },
  ];
}

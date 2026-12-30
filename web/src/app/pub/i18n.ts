/** Đa ngôn ngữ cho trang công khai v10 — VI gốc/mặc định, EN viết
 *  tay; 13 ngôn ngữ còn lại là BẢN DỊCH MÁY 1 LẦN bằng AI lưu tĩnh
 *  ở i18n-extra.ts (scripts/translate-pub-dict.ts sinh, sửa tay
 *  được). Mọi chuỗi hiển thị của client component đều qua bảng này. */
import { PUB_DICT_EXTRA, type ExtraLang } from "./i18n-extra";

export type Lang = "vi" | "en" | ExtraLang;

/** 15 ngôn ngữ hiển thị: mã + tên bản ngữ (cho bộ chọn) + locale
 *  Intl (định dạng số/tiền). AR dùng chữ số Latinh cho giá tiền. */
export const PUB_LANGS: { code: Lang; name: string; locale: string }[] = [
  { code: "vi", name: "Tiếng Việt", locale: "vi-VN" },
  { code: "en", name: "English", locale: "en-US" },
  { code: "zh", name: "中文（简体）", locale: "zh-CN" },
  { code: "ko", name: "한국어", locale: "ko-KR" },
  { code: "ja", name: "日本語", locale: "ja-JP" },
  { code: "th", name: "ไทย", locale: "th-TH" },
  { code: "id", name: "Bahasa Indonesia", locale: "id-ID" },
  { code: "ru", name: "Русский", locale: "ru-RU" },
  { code: "fil", name: "Filipino", locale: "fil-PH" },
  { code: "es", name: "Español", locale: "es-ES" },
  { code: "fr", name: "Français", locale: "fr-FR" },
  { code: "de", name: "Deutsch", locale: "de-DE" },
  { code: "pt", name: "Português", locale: "pt-PT" },
  { code: "hi", name: "हिन्दी", locale: "hi-IN" },
  { code: "ar", name: "العربية", locale: "ar-EG-u-nu-latn" },
];

export const PUB_LANG_CODES: string[] = PUB_LANGS.map((l) => l.code);

export function isPubLang(x: unknown): x is Lang {
  return typeof x === "string" && PUB_LANG_CODES.includes(x);
}

export function pubLocale(lang: Lang): string {
  return PUB_LANGS.find((l) => l.code === lang)?.locale ?? "vi-VN";
}

/** Tên cookie lưu lựa chọn của khách (lib/locale.ts đọc phía
 *  server; client đặt khi khách đổi ở bộ chọn). */
export const LANG_COOKIE = "puni_lang";
export const CURRENCY_COOKIE = "puni_currency";

export interface PubDict {
  logoSub: string;
  navServices: string; navHow: string; navReviews: string;
  menuLabel: string; joinServer: string; login: string; loginFull: string; langLabel: string; curLabel: string; locLangTab: string; locCurTab: string; locSearch: string; drawerNote: string;
  heroPill: string; heroH1a: string; heroH1b: string; heroSubPre: string; heroSubBold: string;
  ctaServices: string;
  trust1: string; trust2: string; trust3: string;
  orderLabel: string; stDone: string; orderMeta: string;
  stepOrder: string; stepOrderSub: string; stepPay: string; stepPaySub: string; stepDone: string; stepDoneSub: string;
  stepDelivered: string; sceneDeliveredLabel: string; sceneDeliveredNote: string;
  stOrdering: string; stPaying: string; sceneOrderBtn: string; scenePayChecking: string; scenePayOk: string; sceneCode: string;
  msPaid: string; msShipping: string; msDone: string;
  myOrder: string;
  tb1t: string; tb1s: string; tb2t: string; tb2s: string; tb3t: string; tb3s: string; tb4t: string; tb4s: string;
  svcTitle: string; svcSub: string;
  chipAll: string; chipPremium: string; chipDecor: string; chipBoost: string;
  fFast: string; fSupport: string; wFull: string; wPer: string; wBoost: string; fGenuine: string; fInstant: string;
  choosePlan: string; details: string; exploreCol: string;
  /** Nhãn "tạm hết hàng" cho card boost hết hàng ở CẢ 2 nguồn
   *  (khác outOfStock "hết hàng" của biến thể) — optional để các
   *  bản dịch máy chưa có khoá này vẫn hợp lệ, client có fallback. */
  tempOutOfStock?: string;
  decorMeta: string; colWord: string; itemWord: string; tapExplore: string;
  fromPrice: string; variantsWord: string; boostMeta: string; monthsWord: string;
  howTitle: string; howSub: string;
  wayFast: string; wayWebT: string; wayWebS: string;
  ww1: string; ww1s: string; ww2: string; ww2s: string; ww3: string; ww3s: string; wayWebBtn: string;
  wayTkT: string; wayTkS: string;
  wt1: string; wt1s: string; wt2: string; wt2s: string; wt3: string; wt3s: string; wayTkBtn: string;
  wayNote: string;
  lbTitle: string; lbSub: string; lbOrders: string; lbRankNote: string;
  faqTitle: string; faqSub: string; helpT: string; helpS: string;
  trustKick: string; trustTitle: string; trustSub: string;
  tv1t: string; tv1s: string; tv2t: string; tv2s: string; tv3t: string; tv3s: string;
  tv4t: string; tv4s: string; tv5t: string; tv5s: string;
  ctaT: string; ctaS: string;
  fDesc: string; fColSvc: string; fSvcPremium: string; fSvcBoost: string; fSvcDecor: string; fColSup: string; fColInfo: string; fTicket: string; fTerms: string; fPrivacy: string; fRights: string; bankTf: string; qrPay: string;
  /* Lượt dịch toàn bộ web (2026-12-02): nhãn kickers, chrome,
   * hộp mua trang chi tiết, khối đánh giá, thân trang chi tiết/bộ
   * sưu tập, popup đăng nhập và mẫu metadata — trước đây cứng
   * tiếng Việt/Anh trong component. Mẫu có {placeholder}. */
  svcKick: string; howKick: string; lbKick: string; faqKick: string;
  closeLabel: string; devContact: string; myAccount: string; acctNav: string[]; relatedTitle: string; tryOn: string; logout: string; supportEmailPrefix: string; helpMailPrefix: string;
  outOfStock: string; qtyLabel: string; qtyLeftTpl: string; qtyDecrease: string; qtyIncrease: string; totalLabel: string; buyNow: string;
  boostBoxDesc: string; buyNoteIn: string; buyNoteOut: string; boostOutOfStockNote: string;
  reviewsTitle: string; reviewsEmpty: string; reviewsForProduct: string; reviewsSharedDecor: string; reviewsForBoost: string; starWord: string; reviewsWord: string;
  /** Form VIẾT ĐÁNH GIÁ ở trang chi tiết công khai (Tín lệnh
   *  2026-12-03 06:31 — form luôn hiện kể cả 0 đánh giá):
   *  optional như tempOutOfStock — bản dịch máy các ngôn ngữ
   *  khác chưa có khoá này thì component rơi về VI/EN gốc. */
  reviewFormTitle?: string; reviewStarChoose?: string; reviewStarLabels?: string[];
  reviewContentPh?: string; reviewAttach?: string; reviewUploading?: string; reviewRemoveImg?: string;
  reviewSubmit?: string; reviewSending?: string; reviewThanks?: string; reviewRecorded?: string;
  reviewNeedBuy?: string; reviewNeedBuyGeneral?: string; reviewOrderUsed?: string;
  reviewAlready?: string; reviewAlreadyOrderTpl?: string; reviewPickStar?: string; reviewTooShort?: string;
  reviewProductLabel?: string; reviewReviewedSuffix?: string; reviewsFirstInvite?: string;
  reviewSendFail?: string; reviewImgFail?: string;
  /** Trạng thái KHOÁ của form đánh giá (Tín lệnh 2026-12-03
   *  15:42 — "ai mua rồi mới được đánh giá"): khách chưa có
   *  đơn ĐÃ GIAO của sản phẩm thì khu vực form hiện panel khoá
   *  kèm dòng này thay vì form trống. */
  reviewLockedNote?: string;
  backHome: string; hubMetaLine: string; itemsSelling: string; collectionLabel: string; exploreShort: string; boostDesc: string;
  variantsSelling: string; boostTermLine: string; inCollection: string; perkFast: string; perkDirect: string; perkSupport: string;
  backAllCollections: string; colMetaLine: string; viewDetails: string; coverProSub: string;
  loginChoose: string; loginAgreeFull: string; termsUse: string; privacyPolicy: string; backHomePage: string;
  metaNotFoundProduct: string; metaNotFoundCollection: string; metaProductDesc: string; metaBoostDesc: string; metaDecorItemDesc: string; metaDecorHubDesc: string; metaCollectionTitle: string; metaCollectionDesc: string;
  /** Redesign A (Tín duyệt mockup 2026-12-03): dải promo mỏng
   *  trên header, ô tìm kiếm header, nhãn + mô tả drawer. Optional
   *  như reviewForm* — ngôn ngữ ngoài VI/EN chưa có khoá thì
   *  component rơi về EN. */
  promoBar?: string; searchPh?: string; searchGo?: string;
  dGroupShop?: string; dHomeDesc?: string; dPremiumDesc?: string; dBoostName?: string; dBoostDesc?: string; dDecorDesc?: string; dCatDesc?: string;
  acctNavDesc?: string[];
  /** Card mô tả thu/mở + card hero chuẩn hoá (Tín lệnh
   *  2026-12-03 18:05 + 18:08): nhãn card mô tả, tình trạng
   *  còn hàng, nhãn mã/danh mục ở hero, 2 nút mua ở hero, nhãn
   *  a11y của nút tim/chuông. Optional như các khoá trên —
   *  ngôn ngữ ngoài VI/EN rơi về EN/VI trong component. */
  descKicker?: string; descTitle?: string;
  /** Card dropdown THÔNG TIN GÓI theo từng gói ở cột trái
   *  trang chi tiết Premium (Tín lệnh 2026-12-05 13:56):
   *  kicker nhỏ + tiêu đề card; nội dung là trường detail
   *  riêng của gói đang chọn, gói không điền thì ẩn card. */
  planKicker?: string; planTitle?: string;
  inStockLabel?: string; codeLabel?: string; catRowLabel?: string;
  /** Nhãn dòng "Tình trạng:" + giá trị "Tạm ngưng" (trạng thái
   *  thứ ba cạnh còn/hết hàng — Tín lệnh 2026-12-03 20:30). */
  statusRowLabel?: string; pausedStockLabel?: string;
  heroAddCart?: string; heroCheckout?: string;
  favAddLabel?: string; favRemoveLabel?: string; watchAddLabel?: string; watchRemoveLabel?: string;
  /** Redesign khotaikhoan (Tín duyệt 2026-12-04): chuỗi cho
   *  hero/band/khối trang chủ mới, tab bar, footer navy, trang
   *  chi tiết kiểu mẫu + thẻ lưới. Optional — ngôn ngữ ngoài
   *  VI/EN rơi về EN rồi VI trong component. */
  kkHeroKick?: string; kkHeroSub?: string; kkHeroCta?: string; kkFrom?: string;
  kkMiniDecorS?: string; kkMiniCapcutS?: string; kkMiniYtS?: string; kkComingSoon?: string;
  kkIntroH1a?: string; kkIntroH1g?: string; kkIntroP?: string;
  kkBandLineTpl?: string; kkBandPerTpl?: string; kkBandC1?: string; kkBandC2?: string; kkBandC3?: string; kkBandBtn?: string; kkBandOut?: string;
  kkSecFeatured?: string; kkSecFeaturedSub?: string;
  kkDarkT?: string; kkDarkS?: string; kkViewCol?: string;
  kkStatItems?: string; kkStatCols?: string; kkStatAuto?: string; kkStat247?: string;
  kkExploreT?: string; kkExploreS?: string; kkExploreC1?: string; kkExploreC2?: string; kkExploreC3?: string; kkExploreC4?: string; kkExploreBtn?: string;
  kkStepsT?: string; kkStepsS?: string; kkStep1T?: string; kkStep1S?: string; kkStep2T?: string; kkStep2S?: string; kkStep3T?: string; kkStep3S?: string;
  kkSupport?: string; kkTrack?: string; kkLogin?: string; kkFlash?: string;
  kkRankWord?: string; kkRankNone?: string;
  kkMailBtn?: string; kkDiscordBtn?: string;
  kkFsOff?: string; kkFsFrom?: string; kkFsEndsIn?: string; kkFsStartsIn?: string; kkFsViewAll?: string;
  kkFsC1?: string; kkFsC2?: string; kkFsC3?: string;
  kkViewAll?: string; kkSecFav?: string; kkSecViewed?: string; kkPriceFrom?: string; kkSold?: string; kkContact?: string;
  kkFootSupport?: string; kkFootMail?: string; kkFootOr?: string; kkFootDiscord?: string;
  kkTabHome?: string; kkTabCats?: string; kkTabOrders?: string; kkTabCart?: string;
  kkPayCol?: string; kkCrypto?: string; kkCardPay?: string;
  kkNotesT?: string; kkNoteDlvAuto?: string; kkNoteDlvManual?: string; kkNoteWarranty?: string; kkNoteTrack?: string;
  kkToc?: string; kkTocSub?: string; kkPriceTableT?: string; kkPriceTableSub?: string; kkPick?: string;
  kkScopeT?: string; kkScopeBody?: string; kkSoldWord?: string; kkNoRating?: string;
  kkDlvAuto?: string; kkDlvManual?: string; kkLevel3?: string; kkProfileMockTag?: string;
  strip: string[];
}

const PUB_DICT_BASE: Record<"vi" | "en", PubDict> = {
  vi: {
    logoSub: "SẢN PHẨM SỐ & DISCORD",
    navServices: "Dịch vụ", navHow: "Cách mua", navReviews: "Đánh giá",
    menuLabel: "Menu", joinServer: "Vào server Discord", login: "Đăng nhập", loginFull: "Đăng nhập bằng Discord", langLabel: "Ngôn ngữ · Language", curLabel: "Tiền tệ · Currency", locLangTab: "Ngôn ngữ", locCurTab: "Tiền tệ", locSearch: "Tìm ngôn ngữ...",
    drawerNote: "Một tài khoản Discord cho mọi thứ — mua trên web, mở ticket trong server, cùng một dữ liệu đơn hàng.",
    heroPill: "Được cộng đồng Discord Việt tin tưởng",
    heroH1a: "Sản phẩm số cho Discord,", heroH1b: "giao tận tay trong vài phút.",
    heroSubPre: "Giao hàng nhanh, giá rẻ và hỗ trợ 24/7.",
    heroSubBold: "",
    ctaServices: "Xem dịch vụ",
    trust1: "Thanh toán an toàn", trust2: "Không cần mật khẩu", trust3: "Hỗ trợ 24/7",
    orderLabel: "XEM TRƯỚC ĐƠN HÀNG", stDone: "Đã giao", orderMeta: "Tài khoản Premium",
    stepOrder: "Đặt hàng ngay trên web", stepOrderSub: "Chọn gói và đặt trực tiếp, không cần mở ticket",
    stepPay: "Đã thanh toán", stepPaySub: "đối chiếu tự động theo mã đơn",
    stepDone: "Đã giao tận tay", stepDoneSub: "Nhận hàng trong vài phút — theo dõi ngay trong trang của bạn",
    stepDelivered: "Đã giao thành công", sceneDeliveredLabel: "Nội dung đã giao", sceneDeliveredNote: "Xem đầy đủ trong trang của bạn",
    stOrdering: "Đang đặt hàng", stPaying: "Đang thanh toán", sceneOrderBtn: "Đặt hàng",
    scenePayChecking: "Đang đối chiếu…", scenePayOk: "Thanh toán thành công", sceneCode: "Mã đơn",
    msPaid: "Đã thanh toán", msShipping: "Đang giao", msDone: "ĐÃ GIAO",
    myOrder: "Xem đơn của tôi",
    tb1t: "Thanh toán an toàn", tb1s: "QR thanh toán · USDT, có mã đơn đối chiếu",
    tb2t: "Bảo hành rõ ràng", tb2s: "Ghi rõ thời hạn trên từng gói",
    tb3t: "Giao hàng nhanh", tb3s: "Hàng về tay trong vài phút",
    tb4t: "Hỗ trợ 24/7", tb4s: "Người thật trong Discord",
    svcTitle: "Chọn dịch vụ của bạn",
    svcSub: "Sản phẩm số và dịch vụ Discord với giá VNĐ rõ ràng, bảo hành minh bạch và hỗ trợ 24/7.",
    chipAll: "Tất cả", chipPremium: "Tài khoản Premium", chipDecor: "Trang trí Discord", chipBoost: "Boost Server",
    fFast: "Giao hàng trong vài phút", fSupport: "Hỗ trợ 24/7 trong Discord",
    wFull: "Bảo hành toàn trình", wPer: "Bảo hành theo từng gói", wBoost: "Bảo hành trọn thời gian boost",
    fGenuine: "Hàng chính hãng trong bộ sưu tập", fInstant: "Áp dụng ngay sau thanh toán",
    choosePlan: "Chọn gói", details: "Chi tiết", exploreCol: "Khám phá bộ sưu tập", tempOutOfStock: "Tạm hết hàng",
    decorMeta: "Avatar Decor · Nameplate · Hiệu ứng hồ sơ",
    colWord: "bộ sưu tập", itemWord: "món", tapExplore: "bấm để khám phá",
    fromPrice: "Giá từ", variantsWord: "gói", boostMeta: "boost", monthsWord: "tháng",
    howTitle: "Mua hàng trực tiếp trên web",
    howSub: "Chọn sản phẩm, thanh toán trực tiếp và nhận hàng — mọi bước đều ngay trên web này. Cần tư vấn trước khi mua? Đội ngũ shop luôn có mặt trong server Discord.",
    wayFast: "Nhanh nhất", wayWebT: "Mua trực tiếp trên web",
    wayWebS: "Tự chọn sản phẩm và thanh toán ngay — hợp với khách đã biết mình cần gì.",
    ww1: "Đăng nhập bằng Discord, chọn gói", ww1s: "Không cần mật khẩu, không tạo tài khoản mới",
    ww2: "Thanh toán trực tiếp qua QR thanh toán / USDT", ww2s: "Từng đơn một — không ví, không số dư",
    ww3: "Theo dõi tiến độ đơn ngay trên web", ww3s: "Từ lúc thanh toán tới khi nhận hàng",
    wayWebBtn: "Mua ngay trên web",
    wayTkT: "Cần tư vấn? Qua Discord",
    wayTkS: "Ticket trong Discord là đường tư vấn & hỗ trợ của shop — nhân viên giải đáp thắc mắc và gợi ý gói phù hợp trước khi bạn mua trên web.",
    wt1: "Vào server Discord của shop", wt1s: "Cộng đồng Puni Store trên Discord",
    wt2: "Mở ticket để được tư vấn riêng", wt2s: "Kênh riêng chỉ bạn và nhân viên thấy",
    wt3: "Quay lại web khi đã chọn được gói", wt3s: "Thanh toán và nhận hàng ngay trên web",
    wayTkBtn: "Vào server Discord",
    wayNote: "Đơn hàng của bạn nằm chung một hệ thống — xem lại bất cứ lúc nào trong trang “Trang của tôi” sau khi đăng nhập bằng Discord.",
    lbTitle: "Khách hàng nổi bật",
    lbSub: "Bảng xếp hạng chi tiêu thật của cộng đồng — tính từ các đơn đã thanh toán và giao thành công tại shop.",
    lbOrders: "đơn đã chốt", lbRankNote: "Hạng theo tổng chi tiêu",
    trustKick: "Puni Store — Cửa hàng dịch vụ số",
    trustTitle: "An tâm trong từng đơn hàng",
    trustSub: "Puni Store để lớp tin cậy hiện rõ trước mắt bạn: dịch vụ đã kiểm chứng, giao hàng nhanh, thanh toán an toàn, theo dõi đơn hàng và hỗ trợ 24/7.",
    tv1t: "Dịch vụ đã kiểm chứng", tv1s: "Mọi gói đều do shop kiểm tra trước khi bán và có chính sách bảo hành ghi rõ trên từng sản phẩm.",
    tv2t: "Giao hàng nhanh", tv2s: "Đơn được xác nhận và giao ngay sau khi thanh toán, thường chỉ trong ít phút.",
    tv3t: "Thanh toán an toàn", tv3s: "Trả trực tiếp cho từng đơn qua chuyển khoản hoặc USDT — không ví, không ai giữ số dư của bạn.",
    tv4t: "Theo dõi đơn hàng", tv4s: "Xem trạng thái đơn theo thời gian thực trong trang của bạn, từ lúc thanh toán tới khi nhận hàng.",
    tv5t: "Hỗ trợ 24/7", tv5s: "Đội ngũ shop trực trong server Discord 24/7 — mở ticket là có người thật tiếp nhận.",
    faqTitle: "Câu hỏi thường gặp",
    faqSub: "Giải đáp nhanh về cách mua, thanh toán và bảo hành tại shop.",
    helpT: "Vẫn cần hỗ trợ?", helpS: "Đội ngũ shop trực trong server Discord 24/7 — mở ticket là có người thật tiếp nhận.",
    ctaT: "Sẵn sàng nâng cấp Discord của bạn?",
    ctaS: "Mua ngay trên web trong vài phút — hoặc vào server của shop để xem đủ bộ sưu tập, săn gói ưu đãi và được nhân viên tư vấn trực tiếp.",
    fDesc: "Cửa hàng sản phẩm số cho cộng đồng Discord Việt — giá rõ ràng, thanh toán trực tiếp, giao nhanh và bảo hành minh bạch.",
    fColSvc: "Dịch vụ", fSvcPremium: "Premium", fSvcBoost: "Boost", fSvcDecor: "Trang trí Discord", fColSup: "Hỗ trợ", fColInfo: "Thông tin", fTicket: "Mở ticket hỗ trợ",
    fTerms: "Điều khoản mua hàng", fPrivacy: "Quyền riêng tư", fRights: "Mọi quyền được bảo lưu.", bankTf: "Chuyển khoản",
    qrPay: "QR thanh toán",
    svcKick: "Services", howKick: "How to Buy", lbKick: "Leaderboard", faqKick: "FAQ & Support",
    closeLabel: "Đóng", devContact: "Liên hệ nhà phát triển", myAccount: "Vào tài khoản của tôi", acctNav: ["Hồ sơ", "Đơn hàng", "Ticket của tôi", "Tuyển dụng", "Bảng xếp hạng", "Mã giảm giá", "Bài viết và hướng dẫn", "Câu hỏi thường gặp"], relatedTitle: "Sản phẩm liên quan", tryOn: "Thử trang trí", logout: "Đăng xuất", supportEmailPrefix: "Email hỗ trợ: ", helpMailPrefix: "Hoặc gửi email: ",
    promoBar: "Thanh toán QR thanh toán · USDT · Thẻ quốc tế — mua trực tiếp trên web, theo dõi đơn ngay trong tài khoản",
    searchPh: "Tìm Premium, Boost, trang trí…", searchGo: "Tìm",
    dGroupShop: "Mua sắm", dHomeDesc: "Khám phá cửa hàng", dPremiumDesc: "Tài khoản và gói nâng cấp", dBoostName: "Boost Discord", dBoostDesc: "Nâng cấp máy chủ của bạn", dDecorDesc: "Avatar, hiệu ứng và bộ sưu tập", dCatDesc: "Xem sản phẩm theo danh mục",
    acctNavDesc: ["Thông tin và hạng thành viên", "Theo dõi và thanh toán đơn", "Yêu cầu hỗ trợ của bạn", "Cơ hội việc làm tại shop", "Bảng xếp hạng khách hàng", "Ưu đãi đang có của bạn", "Tin tức và hướng dẫn mua hàng", "Giải đáp thắc mắc phổ biến"],
    descKicker: "GIỚI THIỆU", descTitle: "Mô tả sản phẩm",
    planKicker: "THÔNG TIN GÓI", planTitle: "Thông tin gói",
    inStockLabel: "Còn hàng", codeLabel: "Mã sản phẩm", catRowLabel: "Danh mục",
    statusRowLabel: "Tình trạng", pausedStockLabel: "Tạm ngưng",
    heroAddCart: "Thêm giỏ hàng", heroCheckout: "Thanh toán",
    favAddLabel: "Thêm vào yêu thích", favRemoveLabel: "Bỏ yêu thích", watchAddLabel: "Báo tôi khi giá thay đổi", watchRemoveLabel: "Tắt báo thay đổi giá",
    kkHeroKick: "DỊCH VỤ DISCORD CHÍNH HÃNG", kkHeroSub: "Nâng cấp server của bạn với boost giao tự động — chọn từ 2 đến 200 boost, thời hạn 1 hoặc 3 tháng.", kkHeroCta: "Xem gói Boost", kkFrom: "Chỉ từ",
    kkMiniDecorS: "{cols} bộ sưu tập · {items} món chính hãng", kkMiniCapcutS: "Tài khoản dùng riêng, đăng nhập 2 máy", kkMiniYtS: "Gói mới đang được cập nhật", kkComingSoon: "Sắp mở bán",
    kkIntroH1a: "Puni Store: cửa hàng dịch vụ số", kkIntroH1g: "giá tốt", kkIntroP: "Tài khoản Premium, Boost và Trang trí Discord cho học tập, giải trí và cộng đồng. Thanh toán QR tự xác nhận, giao tự động 24/7.",
    kkBandLineTpl: "Giá nhân thẳng theo số boost · chỉ từ {min}", kkBandPerTpl: "gói 3 tháng chỉ {per}/boost", kkBandC1: "Giao tự động 2–5 phút", kkBandC2: "Đủ 14 boost lên Level 3", kkBandC3: "Bảo hành qua ticket", kkBandBtn: "Xem gói Boost", kkBandOut: "Tạm hết hàng — tự mở bán lại khi có nguồn",
    kkSecFeatured: "Sản phẩm nổi bật", kkSecFeaturedSub: "Premium, Boost và Trang trí Discord — mua trực tiếp trên web, theo dõi đơn trong tài khoản.",
    kkDarkT: "Bộ sưu tập trang trí mới", kkDarkS: "Avatar decoration, nameplate và hiệu ứng hồ sơ chính hãng từ Discord — thử trước trên trang Thử trang trí.", kkViewCol: "Xem bộ",
    kkStatItems: "món trang trí Discord", kkStatCols: "bộ sưu tập chính hãng", kkStatAuto: "giao hàng tự động", kkStat247: "mua trực tiếp trên web",
    kkExploreT: "Khám phá Discord", kkExploreS: "Boost cho server và trang trí cho hồ sơ — mọi thứ đều là hàng chính hãng từ Discord, giao tự động sau khi thanh toán.",
    kkExploreC1: "Đủ 14 boost là server lên Level 3, mở đủ đặc quyền", kkExploreC2: "Trang trí áp thẳng vào tài khoản Discord của bạn", kkExploreC3: "Thử trang trí trên hồ sơ mẫu trước khi mua", kkExploreC4: "Bảo hành qua ticket, hỗ trợ trong server Discord", kkExploreBtn: "Xem Trang trí Discord",
    kkStepsT: "Quy trình mua hàng", kkStepsS: "Mua nhanh — thanh toán tự xác nhận — nhận hàng trong vài phút.",
    kkStep1T: "Chọn sản phẩm phù hợp", kkStep1S: "Premium, Boost cho server hoặc Trang trí cho hồ sơ — giá hiển thị rõ theo từng gói.",
    kkStep2T: "Thanh toán nhanh chóng", kkStep2S: "Trả bằng QR thanh toán, Crypto hoặc thẻ quốc tế. Hệ thống tự xác nhận, không cần gửi biên lai.",
    kkStep3T: "Nhận hàng & kích hoạt", kkStep3S: "Hàng tự động giao trong 2–5 phút; đơn giao thủ công tối đa 24 giờ. Theo dõi ngay trong mục Đơn hàng.",
    kkSupport: "Hỗ trợ qua Discord", kkTrack: "Đơn hàng", kkLogin: "Đăng nhập", kkFlash: "Flash Sale",
    kkRankWord: "Rank", kkRankNone: "Chưa có rank",
    kkMailBtn: "Hỗ trợ qua mail", kkDiscordBtn: "Máy chủ Discord",
    kkFsOff: "Giảm đến", kkFsFrom: "chỉ từ", kkFsEndsIn: "Kết thúc sau", kkFsStartsIn: "Bắt đầu sau", kkFsViewAll: "Xem tất cả",
    kkFsC1: "Giá sale tự áp dụng", kkFsC2: "Thanh toán QR tự xác nhận", kkFsC3: "Bảo hành qua ticket",
    kkViewAll: "Xem tất cả", kkSecFav: "Sản phẩm yêu thích", kkSecViewed: "Sản phẩm đã xem", kkPriceFrom: "Giá từ", kkSold: "Đã bán", kkContact: "Liên hệ",
    kkFootSupport: "Cần hỗ trợ về đơn hàng?", kkFootMail: "Gửi email cho shop:", kkFootOr: "hoặc tham gia", kkFootDiscord: "Máy chủ Discord",
    kkTabHome: "Trang chủ", kkTabCats: "Danh mục", kkTabOrders: "Đơn hàng", kkTabCart: "Giỏ hàng",
    kkPayCol: "Thanh toán", kkCrypto: "Crypto", kkCardPay: "Visa / Mastercard",
    kkNotesT: "LƯU Ý KHI MUA SẢN PHẨM", kkNoteDlvAuto: "Giao tự động: hàng được giao ngay sau khi thanh toán được xác nhận, thường trong 2–5 phút.", kkNoteDlvManual: "Giao thủ công: shop xử lý và bàn giao trong tối đa 24 giờ sau khi thanh toán được xác nhận.",
    kkNoteWarranty: "Bảo hành qua ticket: mọi phát sinh trong thời gian dùng gói đều được hỗ trợ qua ticket Bảo hành trong server Discord của shop.", kkNoteTrack: "Theo dõi đơn hàng: trạng thái đơn cập nhật theo thời gian thực tại mục Đơn hàng trong tài khoản của bạn.",
    kkToc: "Mục lục", kkTocSub: "Nội dung trang này", kkPriceTableT: "Bảng giá {name}", kkPriceTableSub: "Giá gói được đặt cạnh thời hạn để bạn chọn nhanh — bấm nút Chọn để chọn gói đó ở khung mua phía trên.", kkPick: "Chọn",
    kkScopeT: "Phạm vi dịch vụ:", kkScopeBody: "Puni Store cung cấp gói dịch vụ số và hỗ trợ bảo hành trong suốt thời gian sử dụng gói. Khoản bạn thanh toán là phí gói dịch vụ trọn gói gồm cấp quyền sử dụng, hướng dẫn và bảo hành. {name} là thương hiệu của chủ sở hữu tương ứng; Puni Store không phải nhà phát hành của {name}.",
    kkSoldWord: "Đã bán", kkNoRating: "Chưa có đánh giá", kkDlvAuto: "Giao 2–5 phút", kkDlvManual: "Giao trong 24 giờ", kkLevel3: "Lên Level 3", kkProfileMockTag: "Hồ sơ sau khi áp trang trí từ Puni Store",
    outOfStock: "Hết hàng", qtyLabel: "Số lượng", qtyLeftTpl: "còn {n}", qtyDecrease: "Giảm số lượng", qtyIncrease: "Tăng số lượng", totalLabel: "Tổng tiền", buyNow: "Mua ngay",
    boostBoxDesc: "Gói gồm {boosts} boost · hạn {months} tháng. Khi đặt hàng bạn sẽ nhập link invite của server cần boost.",
    buyNoteIn: "Bấm Mua ngay để vào cửa hàng và tạo đơn — thanh toán trực tiếp từng đơn qua QR thanh toán hoặc USDT.",
    buyNoteOut: "Xem chi tiết không cần đăng nhập. Bấm Mua ngay sẽ mở đăng nhập, xong vào cửa hàng tạo đơn ngay.",
    boostOutOfStockNote: "Gói boost này đang TẠM HẾT HÀNG — shop sẽ mở bán lại ngay khi một trong hai nguồn cung cấp có hàng. Bạn có thể chọn gói ở thời hạn khác hoặc quay lại sau ít phút.",
    reviewsTitle: "Đánh giá của khách hàng", reviewsEmpty: "Chưa có đánh giá nào — đánh giá của khách hàng sẽ hiện ở đây.",
    reviewsForProduct: "Đánh giá của khách đã mua đúng sản phẩm này.", reviewsSharedDecor: "Đánh giá chung của khách hàng — đơn trang trí dùng chung pool đánh giá này.", reviewsForBoost: "Đánh giá của khách đã mua Boost tại shop.", starWord: "sao", reviewsWord: "Đánh giá",
    reviewFormTitle: "Viết đánh giá của bạn", reviewStarChoose: "Chạm để chọn số sao",
    reviewStarLabels: ["", "Rất tệ", "Chưa tốt", "Bình thường", "Tốt", "Rất tốt"],
    reviewContentPh: "Nhận xét của bạn về sản phẩm / trải nghiệm mua hàng…",
    reviewAttach: "Đính kèm ảnh (tuỳ chọn)", reviewUploading: "Đang tải ảnh…", reviewRemoveImg: "Xoá ảnh",
    reviewSubmit: "Gửi đánh giá", reviewSending: "Đang gửi…", reviewThanks: "Đã gửi đánh giá — cảm ơn bạn!", reviewRecorded: "Đánh giá của bạn đã được ghi nhận.",
    reviewNeedBuy: "Bạn cần mua và nhận hàng trước khi đánh giá sản phẩm này.", reviewNeedBuyGeneral: "Bạn cần mua và nhận hàng trước khi đánh giá.",
    reviewOrderUsed: "Đơn chứa sản phẩm này đã được dùng để gửi 1 đánh giá khác — mỗi đơn chỉ gửi được 1 đánh giá.",
    reviewAlready: "Bạn đã đánh giá sản phẩm này.", reviewAlreadyOrderTpl: "Sản phẩm này đã được bạn đánh giá ở đơn {code} — mỗi đơn chỉ gửi 1 lần.",
    reviewPickStar: "Hãy chọn số sao cho sản phẩm nhé.", reviewTooShort: "Hãy viết vài chữ nhận xét nhé.",
    reviewProductLabel: "Sản phẩm", reviewReviewedSuffix: " (đã đánh giá)",
    reviewsFirstInvite: "Chưa có đánh giá nào — hãy là người đầu tiên đánh giá!",
    reviewSendFail: "Chưa gửi được đánh giá — thử lại sau nhé.", reviewImgFail: "Tải ảnh thất bại — thử lại nhé.",
    reviewLockedNote: "Chỉ khách đã mua sản phẩm mới được đánh giá.",
    backHome: "Trang chủ", hubMetaLine: "{cols} bộ sưu tập · {items} món — chọn một bộ để xem các món đang bán.", itemsSelling: "{n} món đang bán", collectionLabel: "Bộ sưu tập", exploreShort: "Khám phá",
    boostDesc: "Boost được bán theo cặp. Sau khi xác nhận thanh toán, Puni sẽ tăng boost cho máy chủ Discord qua liên kết mời bạn cung cấp khi đặt hàng.",
    variantsSelling: "{n} gói đang bán", boostTermLine: "{boosts} boost · hạn {months} tháng", inCollection: "Thuộc bộ sưu tập", perkFast: "Giao hàng nhanh sau khi thanh toán được xác nhận", perkDirect: "Thanh toán trực tiếp từng đơn — QR thanh toán hoặc USDT, không ví, không số dư", perkSupport: "Hỗ trợ 24/7 trong server Discord của shop",
    backAllCollections: "Tất cả bộ sưu tập", colMetaLine: "{n} món đang bán — bấm vào món để xem chi tiết và giá từng gói.", viewDetails: "Xem chi tiết", coverProSub: "Pro · Full tính năng",
    loginChoose: "Chọn cách đăng nhập để vào tài khoản của bạn.",
    loginAgreeFull: "Bằng việc tiếp tục, bạn đồng ý với {terms} và {privacy} của shop.", termsUse: "Điều khoản sử dụng", privacyPolicy: "Chính sách quyền riêng tư", backHomePage: "Về trang chủ",
    metaNotFoundProduct: "Không tìm thấy sản phẩm", metaNotFoundCollection: "Không tìm thấy bộ sưu tập",
    metaProductDesc: "Mua {name} tại {shop}: giao hàng nhanh, giá rẻ và hỗ trợ 24/7. Thanh toán trực tiếp qua QR thanh toán hoặc USDT.",
    metaBoostDesc: "Gói {name}: {boosts} boost · {months} {monthsWord} — {price} tại {shop}.",
    metaDecorItemDesc: "{name} — món trang trí Discord trong bộ {col}, bán tại {shop}.",
    metaDecorHubDesc: "Khám phá các bộ sưu tập trang trí Discord tại {shop}.",
    metaCollectionTitle: "{name} — Trang trí Discord tại {shop}",
    metaCollectionDesc: "Bộ sưu tập {name}: {n} món trang trí Discord đang bán tại {shop}.",
    strip: [
      "Thanh toán trực tiếp qua QR thanh toán & USDT · Crypto",
      "Giao hàng chỉ trong vài phút",
      "Bảo hành rõ ràng trên từng gói",
      "Đăng nhập bằng Discord — không cần mật khẩu",
    ],
  },
  en: {
    logoSub: "DIGITAL GOODS & DISCORD",
    navServices: "Services", navHow: "How to buy", navReviews: "Reviews",
    menuLabel: "Menu", joinServer: "Join the server", login: "Log in", loginFull: "Log in with Discord", langLabel: "Language · Ngôn ngữ", curLabel: "Currency · Tiền tệ", locLangTab: "Language", locCurTab: "Currency", locSearch: "Search language...",
    drawerNote: "One Discord account for everything — buy on the web, open tickets in the server, one shared order history.",
    heroPill: "Trusted by the Vietnamese Discord community",
    heroH1a: "Digital goods for Discord,", heroH1b: "delivered to you in minutes.",
    heroSubPre: "Fast delivery, low prices and 24/7 support.",
    heroSubBold: "",
    ctaServices: "Browse services",
    trust1: "Secure payment", trust2: "No password needed", trust3: "24/7 support",
    orderLabel: "ORDER PREVIEW", stDone: "Delivered", orderMeta: "Premium account",
    stepOrder: "Order right on the web", stepOrderSub: "Pick a plan and order directly — no ticket needed",
    stepPay: "Paid", stepPaySub: "Auto-matched by order code",
    stepDone: "Delivered to you", stepDoneSub: "Delivered within minutes — track it right in your page",
    stepDelivered: "Delivered successfully", sceneDeliveredLabel: "Delivered content", sceneDeliveredNote: "See the full content in your page",
    stOrdering: "Ordering", stPaying: "Paying", sceneOrderBtn: "Place order",
    scenePayChecking: "Matching payment…", scenePayOk: "Payment successful", sceneCode: "Order code",
    msPaid: "Paid", msShipping: "Delivering", msDone: "DELIVERED",
    myOrder: "View my order",
    tb1t: "Secure payment", tb1s: "QR payment · USDT, matched by order code",
    tb2t: "Clear warranty", tb2s: "Term stated on every plan",
    tb3t: "Fast delivery", tb3s: "Delivered within minutes",
    tb4t: "24/7 support", tb4s: "Real people in Discord",
    svcTitle: "Pick your service",
    svcSub: "Digital goods and Discord services with clear VND pricing, transparent warranty and 24/7 support.",
    chipAll: "All", chipPremium: "Premium Accounts", chipDecor: "Discord Decor", chipBoost: "Server Boost",
    fFast: "Delivered within minutes", fSupport: "24/7 support in Discord",
    wFull: "Full-term warranty", wPer: "Warranty per plan", wBoost: "Warranty for the whole boost term",
    fGenuine: "Genuine items from the collection", fInstant: "Applied right after payment",
    choosePlan: "Choose plan", details: "Details", exploreCol: "Explore collections", tempOutOfStock: "Temporarily out of stock",
    decorMeta: "Avatar Decor · Nameplate · Profile effects",
    colWord: "collections", itemWord: "items", tapExplore: "tap to explore",
    fromPrice: "From", variantsWord: "plans", boostMeta: "boosts", monthsWord: "months",
    howTitle: "Buy directly on the web",
    howSub: "Pick a product, pay directly and receive your goods — every step right here on the web. Want advice before buying? The shop team is always around in the Discord server.",
    wayFast: "Fastest", wayWebT: "Buy directly on the web",
    wayWebS: "Pick a product and pay right away — best if you already know what you need.",
    ww1: "Log in with Discord, pick a plan", ww1s: "No password, no new account",
    ww2: "Pay directly via QR payment / USDT", ww2s: "Per order — no wallet, no balance",
    ww3: "Track your order live on the web", ww3s: "From payment to delivery",
    wayWebBtn: "Buy on the web now",
    wayTkT: "Need advice? Via Discord",
    wayTkS: "Tickets in Discord are the shop's advice & support channel — staff answer questions and suggest the right plan before you buy on the web.",
    wt1: "Join the shop's Discord server", wt1s: "The Puni Store community on Discord",
    wt2: "Open a ticket for personal advice", wt2s: "A private channel only you and staff can see",
    wt3: "Come back to the web once you've picked", wt3s: "Pay and receive your goods right on the web",
    wayTkBtn: "Join the Discord server",
    wayNote: "Your orders live in one shared system — review them any time in “My Page” after logging in with Discord.",
    lbTitle: "Top customers",
    lbSub: "The community’s real spending leaderboard — counted from orders paid and delivered successfully at the shop.",
    lbOrders: "completed orders", lbRankNote: "Ranked by total spend",
    trustKick: "Puni Store — Digital Goods Store",
    trustTitle: "Confidence in every order",
    trustSub: "Puni Store makes the trust layer visible: verified services, fast delivery, secure checkout, order tracking and 24/7 support.",
    tv1t: "Verified services", tv1s: "Every plan is checked by the shop before it goes on sale, with a clear warranty policy on each product.",
    tv2t: "Fast delivery", tv2s: "Orders are confirmed and delivered right after payment — usually within minutes.",
    tv3t: "Secure checkout", tv3s: "Pay per order by bank transfer or USDT — no wallet, nobody holds your balance.",
    tv4t: "Order tracking", tv4s: "Follow your order status in real time on your page, from payment to delivery.",
    tv5t: "24/7 support", tv5s: "The shop team is in the Discord server 24/7 — open a ticket and a real person will pick it up.",
    faqTitle: "Frequently asked questions",
    faqSub: "Quick answers about buying, payment and warranty at the shop.",
    helpT: "Still need help?", helpS: "The shop team is in the Discord server 24/7 — open a ticket and a real person will pick it up.",
    ctaT: "Ready to level up your Discord?",
    ctaS: "Buy on the web in minutes — or join the shop’s server to see the full collection, catch bundle deals and get direct advice from staff.",
    fDesc: "A digital goods store for the Vietnamese Discord community — clear prices, direct payment, fast delivery and transparent warranty.",
    fColSvc: "Services", fSvcPremium: "Premium", fSvcBoost: "Boost", fSvcDecor: "Discord Decor", fColSup: "Support", fColInfo: "Information", fTicket: "Open a support ticket",
    fTerms: "Purchase terms", fPrivacy: "Privacy", fRights: "All rights reserved.", bankTf: "Bank transfer",
    qrPay: "QR payment",
    svcKick: "Services", howKick: "How to Buy", lbKick: "Leaderboard", faqKick: "FAQ & Support",
    closeLabel: "Close", devContact: "Contact the developer", myAccount: "Open my account", acctNav: ["Profile", "Orders", "My tickets", "Careers", "Leaderboard", "Coupons", "Guides & articles", "FAQ"], relatedTitle: "Related products", tryOn: "Try it on", logout: "Log out", supportEmailPrefix: "Support email: ", helpMailPrefix: "Or email us: ",
    promoBar: "Pay with QR payment · USDT · International cards — buy right on the web, track orders in your account",
    searchPh: "Search Premium, Boost, decor…", searchGo: "Search",
    dGroupShop: "Shopping", dHomeDesc: "Explore the shop", dPremiumDesc: "Accounts & upgrade plans", dBoostName: "Discord Boost", dBoostDesc: "Level up your server", dDecorDesc: "Avatars, effects & collections", dCatDesc: "Browse products by category",
    acctNavDesc: ["Profile & member rank", "Track & pay your orders", "Your support requests", "Jobs at the shop", "Customer leaderboard", "Deals available to you", "News & buying guides", "Common questions answered"],
    descKicker: "INTRODUCTION", descTitle: "Product description",
    planKicker: "PACKAGE INFO", planTitle: "Package info",
    inStockLabel: "In stock", codeLabel: "Product code", catRowLabel: "Category",
    statusRowLabel: "Status", pausedStockLabel: "Paused",
    heroAddCart: "Add to cart", heroCheckout: "Check out",
    favAddLabel: "Add to favorites", favRemoveLabel: "Remove from favorites", watchAddLabel: "Notify me when the price changes", watchRemoveLabel: "Turn off price-change alerts",
    kkHeroKick: "GENUINE DISCORD SERVICES", kkHeroSub: "Upgrade your server with automatically delivered boosts — choose from 2 to 200 boosts, 1 or 3 month terms.", kkHeroCta: "View Boost plans", kkFrom: "From only",
    kkMiniDecorS: "{cols} collections · {items} genuine items", kkMiniCapcutS: "Private account, sign in on 2 devices", kkMiniYtS: "New plans are being updated", kkComingSoon: "Coming soon",
    kkIntroH1a: "Puni Store: the digital service shop with", kkIntroH1g: "great prices", kkIntroP: "Premium accounts, Discord Boosts and Decor for study, fun and communities. QR payments auto-confirmed, delivery automated 24/7.",
    kkBandLineTpl: "Straight per-boost pricing · from only {min}", kkBandPerTpl: "3-month plan just {per}/boost", kkBandC1: "Auto delivery in 2–5 minutes", kkBandC2: "14 boosts reach Level 3", kkBandC3: "Warranty via ticket", kkBandBtn: "View Boost plans", kkBandOut: "Temporarily out of stock — sales reopen when supply returns",
    kkSecFeatured: "Featured products", kkSecFeaturedSub: "Premium, Boost and Discord Decor — buy right on the web, track orders in your account.",
    kkDarkT: "New decor collections", kkDarkS: "Genuine Discord avatar decorations, nameplates and profile effects — try them first on the Try-on page.", kkViewCol: "View collection",
    kkStatItems: "Discord decor items", kkStatCols: "genuine collections", kkStatAuto: "automatic delivery", kkStat247: "buy right on the web",
    kkExploreT: "Explore Discord", kkExploreS: "Boosts for your server and decor for your profile — everything genuine from Discord, delivered automatically after payment.",
    kkExploreC1: "14 boosts take a server to Level 3 with full perks", kkExploreC2: "Decor applies straight to your Discord account", kkExploreC3: "Try decor on a sample profile before buying", kkExploreC4: "Warranty via ticket, support in the shop's Discord server", kkExploreBtn: "View Discord Decor",
    kkStepsT: "How buying works", kkStepsS: "Quick buying — auto-confirmed payment — delivery in minutes.",
    kkStep1T: "Pick the right product", kkStep1S: "Premium, server Boosts or profile Decor — prices shown clearly per plan.",
    kkStep2T: "Fast payment", kkStep2S: "Pay by QR payment, Crypto or international card. The system confirms automatically — no receipts to send.",
    kkStep3T: "Receive & activate", kkStep3S: "Auto delivery in 2–5 minutes; manual orders within 24 hours. Track everything under Orders.",
    kkSupport: "Support on Discord", kkTrack: "Orders", kkLogin: "Log in", kkFlash: "Flash Sale",
    kkRankWord: "Rank", kkRankNone: "No rank yet",
    kkMailBtn: "Support by email", kkDiscordBtn: "Discord server",
    kkFsOff: "Up to", kkFsFrom: "from only", kkFsEndsIn: "Ends in", kkFsStartsIn: "Starts in", kkFsViewAll: "View all",
    kkFsC1: "Sale price auto-applied", kkFsC2: "QR payment auto-confirmed", kkFsC3: "Warranty via ticket",
    kkViewAll: "View all", kkSecFav: "Favorite products", kkSecViewed: "Recently viewed", kkPriceFrom: "From", kkSold: "Sold", kkContact: "Contact us",
    kkFootSupport: "Need help with your order?", kkFootMail: "Email the shop:", kkFootOr: "or join", kkFootDiscord: "the Discord server",
    kkTabHome: "Home", kkTabCats: "Categories", kkTabOrders: "Orders", kkTabCart: "Cart",
    kkPayCol: "Payment", kkCrypto: "Crypto", kkCardPay: "Visa / Mastercard",
    kkNotesT: "PLEASE NOTE BEFORE BUYING", kkNoteDlvAuto: "Automatic delivery: items are delivered right after payment is confirmed, usually within 2–5 minutes.", kkNoteDlvManual: "Manual delivery: the shop processes and hands over within 24 hours after payment is confirmed.",
    kkNoteWarranty: "Warranty via ticket: anything that comes up while your plan is active is handled through a Warranty ticket in the shop's Discord server.", kkNoteTrack: "Order tracking: your order status updates in real time under Orders in your account.",
    kkToc: "Contents", kkTocSub: "On this page", kkPriceTableT: "{name} price list", kkPriceTableSub: "Plan prices sit next to their terms so you can choose quickly — tap Pick to select that plan in the buy box above.", kkPick: "Pick",
    kkScopeT: "Service scope:", kkScopeBody: "Puni Store provides digital service plans with warranty support for the whole plan term. What you pay is an all-in service fee covering access, guidance and warranty. {name} is a trademark of its respective owner; Puni Store is not the publisher of {name}.",
    kkSoldWord: "Sold", kkNoRating: "No reviews yet", kkDlvAuto: "2–5 min", kkDlvManual: "Within 24h", kkLevel3: "Reach Level 3", kkProfileMockTag: "Profile after applying decor from Puni Store",
    outOfStock: "Out of stock", qtyLabel: "Quantity", qtyLeftTpl: "{n} left", qtyDecrease: "Decrease quantity", qtyIncrease: "Increase quantity", totalLabel: "Total", buyNow: "Buy now",
    boostBoxDesc: "Includes {boosts} boosts · {months}-month term. When ordering, you'll enter the invite link of the server to boost.",
    buyNoteIn: "Tap Buy now to enter the shop and create your order — pay per order directly via QR payment or USDT.",
    buyNoteOut: "Viewing details needs no login. Tapping Buy now opens login, then takes you straight into the shop to order.",
    boostOutOfStockNote: "This boost package is TEMPORARILY OUT OF STOCK — the shop will reopen sales as soon as either supply source has stock again. You can pick a package with a different term or check back in a few minutes.",
    reviewsTitle: "Customer reviews", reviewsEmpty: "No reviews yet — customer reviews will appear here.",
    reviewsForProduct: "Reviews from customers who bought this exact product.", reviewsSharedDecor: "General customer reviews — decor orders share this review pool.", reviewsForBoost: "Reviews from customers who bought Boost.", starWord: "stars", reviewsWord: "Reviews",
    reviewFormTitle: "Write your review", reviewStarChoose: "Tap to rate",
    reviewStarLabels: ["", "Very bad", "Not great", "Okay", "Good", "Excellent"],
    reviewContentPh: "Your thoughts on the product / buying experience…",
    reviewAttach: "Attach a photo (optional)", reviewUploading: "Uploading…", reviewRemoveImg: "Remove",
    reviewSubmit: "Submit review", reviewSending: "Sending…", reviewThanks: "Review submitted — thank you!", reviewRecorded: "Your review has been recorded.",
    reviewNeedBuy: "You need to buy and receive this product before reviewing it.", reviewNeedBuyGeneral: "You need to buy and receive a product before reviewing.",
    reviewOrderUsed: "The order containing this product was already used for another review — each order can only be reviewed once.",
    reviewAlready: "You have already reviewed this product.", reviewAlreadyOrderTpl: "You already reviewed this product on order {code} — one review per order.",
    reviewPickStar: "Please choose a star rating.", reviewTooShort: "Please write a few words.",
    reviewProductLabel: "Product", reviewReviewedSuffix: " (reviewed)",
    reviewsFirstInvite: "No reviews yet — be the first to review!",
    reviewSendFail: "Couldn't submit your review — please try again later.", reviewImgFail: "Image upload failed — please retry.",
    reviewLockedNote: "Only customers who have bought this product can leave a review.",
    backHome: "Home", hubMetaLine: "{cols} collections · {items} items — pick a collection to see what's on sale.", itemsSelling: "{n} items on sale", collectionLabel: "Collection", exploreShort: "Explore",
    boostDesc: "Boosts are sold in pairs. Once payment is confirmed, we apply them to your Discord server using the invite link you provided at checkout.",
    variantsSelling: "{n} plans on sale", boostTermLine: "{boosts} boosts · {months}-month term", inCollection: "From the collection", perkFast: "Fast delivery after payment is confirmed", perkDirect: "Direct per-order payment — QR payment or USDT, no wallet, no balance", perkSupport: "24/7 support in the shop's Discord server",
    backAllCollections: "All collections", colMetaLine: "{n} items on sale — tap an item to see details and per-plan prices.", viewDetails: "View details", coverProSub: "Pro · Full features",
    loginChoose: "Choose a sign-in method to access your account.",
    loginAgreeFull: "By continuing, you agree to the shop's {terms} and {privacy}.", termsUse: "Terms of Use", privacyPolicy: "Privacy Policy", backHomePage: "Back to homepage",
    metaNotFoundProduct: "Product not found", metaNotFoundCollection: "Collection not found",
    metaProductDesc: "Buy {name} at {shop}: fast delivery, low prices and 24/7 support. Pay directly via QR payment or USDT.",
    metaBoostDesc: "{name} plan: {boosts} boosts · {months} {monthsWord} — {price} at {shop}.",
    metaDecorItemDesc: "{name} — a Discord decor item from the {col} collection, sold at {shop}.",
    metaDecorHubDesc: "Explore Discord decor collections at {shop}.",
    metaCollectionTitle: "{name} — Discord Decor at {shop}",
    metaCollectionDesc: "The {name} collection: {n} Discord decor items on sale at {shop}.",
    strip: [
      "Direct payment via QR payment & USDT · Crypto",
      "Delivery within minutes",
      "Clear warranty on every plan",
      "Log in with Discord — no password needed",
    ],
  },
};

export const PUB_DICT: Record<Lang, PubDict> = {
  ...PUB_DICT_BASE, ...PUB_DICT_EXTRA,
  ru: {
    ...PUB_DICT_EXTRA.ru,
    kkDlvAuto: "2–5 мин", kkDlvManual: "До 24 ч",
    kkTabHome: "Главная", kkTabCats: "Каталог", kkTabOrders: "Заказы",
    kkTabCart: "Корзина", kkLogin: "Войти", kkFlash: "Акции",
    kkSecFeatured: "Рекомендуем", kkSecViewed: "Недавно просмотренные",
    kkNoRating: "Нет отзывов", kkSold: "Продано", kkContact: "Связаться",
    searchGo: "Найти", searchPh: "Поиск товаров",
  },
};

// Same public fallback as settings.support_email. Never include account or order data in a mail link.
export function shopHelpAddress(configured?: string | null) {
  const address=typeof configured==="string" ? configured.trim() : "";
  return /^[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(address)
    ? address : "support@punistore.com";
}

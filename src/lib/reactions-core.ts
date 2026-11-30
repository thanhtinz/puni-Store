/**
 * HỆ LỆNH TƯƠNG TÁC GIF — bot bán hàng Puni (lệnh Tín 2026-11-28,
 * đặc tả gốc 2026-11-21): 69 reaction GIF qua API OtakuGIFs, chạy
 * bằng lệnh PREFIX (mặc định "p": pkiss @user / pkiss) + đúng MỘT
 * lệnh gộp /reaction. File này là BẢNG DỮ LIỆU + LÕI THUẦN (parser,
 * cooldown, gọi API) để src/lib/reactions.ts gắn vào MessageCreate/
 * slash của bot mới — sửa câu chữ chỉ sửa ở đây.
 *
 * PORT NGUYÊN VĂN từ src/lib/discord-reactions.ts của bot cũ (đợt
 * đưa qua 2026-11-30, theo lệnh Tín "Mấy lệnh như kiss đồ đâu"):
 * bảng câu chữ 69 reaction giữ NGUYÊN, không chế thêm, không đổi.
 *
 * API OtakuGIFs (đã đọc tài liệu + kiểm chứng sống 2026-11-28):
 *   GET https://api.otakugifs.xyz/gif?reaction=<tên>&format=json
 *   → 200 {"url": "https://cdn.otakugifs.xyz/gifs/<tên>/<id>.gif"}
 * Đối chiếu đủ 69/69 reaction trong danh sách của Tín với API thật:
 * cả 69 đều trả 200 + URL GIF (kiểm chứng trực tiếp từng reaction).
 *
 * Quy ước câu chữ (mỗi reaction một cụm riêng):
 *  - tag:  câu khi tag NGƯỜI KHÁC — mẫu "{sender} ... {target}"
 *          (kiss: "{sender} đã gửi nụ hôn đến {target}").
 *  - solo: câu trêu khi KHÔNG tag ai — mẫu "{sender} ...".
 *  - self: câu khi tag CHÍNH MÌNH.
 *  - verb: cụm hành động ngắn, dùng cho câu khi tag BOT:
 *          "{sender} định <verb> <bot> hả? ...".
 * {sender}/{target} được thay bằng mention <@id> khi gửi thật.
 */

/** Tên bot khi bot TỰ XƯNG trong câu trả lời trên Discord (lệnh
 *  Tín 2026-11-28 18:48): chỉ "Puni" — KHÔNG dùng tên hiển thị đầy
 *  đủ của tài khoản bot ("Puni bán hàng") trong nội dung câu chữ.
 *  Tên tài khoản Discord + tên shop ở admin/Mini App không đổi. */
export const BOT_SHORT_NAME = "Puni";

export interface ReactionDef {
  tag: string;
  solo: string;
  self: string;
  verb: string;
}

export const REACTIONS: Record<string, ReactionDef> = {
  airkiss: {
    tag: "{sender} đã gửi nụ hôn gió đến {target} 😘",
    solo: "{sender} vừa hôn gió vào không khí… chẳng ai đón lấy cả 😘💨",
    self: "{sender} tự gửi nụ hôn gió cho chính mình, tự yêu bản thân ghê 😘",
    verb: "gửi nụ hôn gió cho",
  },
  angrystare: {
    tag: "{sender} đang liếc {target} với ánh mắt giận dữ 👀🔥",
    solo: "{sender} đang liếc ngang liếc dọc một mình, ai chọc giận vậy? 👀",
    self: "{sender} tự liếc mình trong gương à? Đáng sợ thật 👀",
    verb: "liếc giận dữ",
  },
  bite: {
    tag: "{sender} đã cắn {target} một cái 🧛",
    solo: "{sender} vừa cắn vào không khí, đói quá hoá ma cà rồng à? 🧛",
    self: "{sender} tự cắn chính mình, đau không vậy? 😬",
    verb: "cắn",
  },
  bleh: {
    tag: "{sender} lè lưỡi trêu {target} 😝",
    solo: "{sender} lè lưỡi một mình… trêu ai vậy trời 😝",
    self: "{sender} tự lè lưỡi với mình, nhây hết phần thiên hạ 😝",
    verb: "lè lưỡi trêu",
  },
  blush: {
    tag: "{sender} đỏ mặt khi nhìn {target} ☺️",
    solo: "{sender} tự nhiên đỏ mặt một mình, đang nghĩ tới ai đó hả? ☺️",
    self: "{sender} tự làm mình đỏ mặt luôn, đỉnh thật ☺️",
    verb: "đỏ mặt với",
  },
  brofist: {
    tag: "{sender} đã đấm tay với {target} 🤜🤛",
    solo: "{sender} giơ nắm đấm lên một mình… cụng tay với không khí 🤜💨",
    self: "{sender} tự cụng tay với chính mình, anh em cây khế 🤜",
    verb: "cụng tay với",
  },
  celebrate: {
    tag: "{sender} đang ăn mừng cùng {target} 🎉",
    solo: "{sender} tự ăn mừng một mình, có tin vui gì giấu mọi người hả? 🎉",
    self: "{sender} tự chúc mừng chính mình, xứng đáng mà 🎉",
    verb: "ăn mừng cùng",
  },
  cheers: {
    tag: "{sender} nâng ly chúc mừng {target} 🥂",
    solo: "{sender} nâng ly một mình… cạn ly với không khí 🥂",
    self: "{sender} tự nâng ly chúc mình, 100% không say 🥂",
    verb: "nâng ly với",
  },
  clap: {
    tag: "{sender} vỗ tay tán thưởng {target} 👏",
    solo: "{sender} vỗ tay một mình, tiết mục vô hình hay quá 👏",
    self: "{sender} tự vỗ tay cho mình, tự tin là tốt 👏",
    verb: "vỗ tay cho",
  },
  confused: {
    tag: "{sender} nhìn {target} với vẻ mặt hoang mang 🤔",
    solo: "{sender} đang hoang mang một mình, ai giải thích giúp với 🤔",
    self: "{sender} tự làm mình rối luôn, não đang tải… 🤔",
    verb: "hoang mang vì",
  },
  cool: {
    tag: "{sender} tỏ vẻ ngầu trước mặt {target} 😎",
    solo: "{sender} đang diễn ngầu một mình, có ai xem đâu 😎",
    self: "{sender} tự thấy mình ngầu, đúng là ngầu thật 😎",
    verb: "diễn ngầu trước",
  },
  cry: {
    tag: "{sender} khóc nức nở trước mặt {target} 😭",
    solo: "{sender} đang khóc một mình, ai an ủi bạn ấy với 😭",
    self: "{sender} tự khóc tự lau nước mắt, mạnh mẽ lên 😭",
    verb: "khóc trước",
  },
  cuddle: {
    tag: "{sender} đã ôm ấp {target} thật chặt 🥰",
    solo: "{sender} dang tay ôm… không khí, cần một cái ôm thật kìa 🥺",
    self: "{sender} tự ôm lấy mình cho ấm 🥰",
    verb: "ôm ấp",
  },
  dance: {
    tag: "{sender} đang nhảy múa cùng {target} 💃",
    solo: "{sender} đang quẩy một mình, sàn diễn là của bạn 💃",
    self: "{sender} tự nhảy tự xem, khán giả cũng là mình 💃",
    verb: "nhảy cùng",
  },
  drool: {
    tag: "{sender} nhìn {target} mà chảy nước miếng 🤤",
    solo: "{sender} đang chảy nước miếng một mình, thấy gì ngon vậy? 🤤",
    self: "{sender} nhìn mình mà chảy nước miếng, tự luyến cấp độ cao 🤤",
    verb: "chảy nước miếng vì",
  },
  evillaugh: {
    tag: "{sender} cười gian ác nhìn về phía {target} 😈",
    solo: "{sender} cười gian một mình… chắc chắn đang âm mưu gì đó 😈",
    self: "{sender} tự cười gian với kế hoạch của chính mình 😈",
    verb: "cười gian với",
  },
  facepalm: {
    tag: "{sender} ôm mặt bất lực vì {target} 🤦",
    solo: "{sender} tự ôm mặt, chắc vừa làm gì ngớ ngẩn 🤦",
    self: "{sender} tự facepalm chính mình, tự biết luôn 🤦",
    verb: "facepalm vì",
  },
  handhold: {
    tag: "{sender} đã nắm tay {target} thật chặt 🤝",
    solo: "{sender} chìa tay ra… mà chẳng ai nắm lấy 🥺",
    self: "{sender} tự nắm tay mình, tay trái an ủi tay phải 🤝",
    verb: "nắm tay",
  },
  happy: {
    tag: "{sender} đang cười thật tươi với {target} 😄",
    solo: "{sender} đang vui vẻ một mình, niềm vui lây sang cả kênh 😄",
    self: "{sender} tự làm mình vui, năng lượng tích cực 😄",
    verb: "cười với",
  },
  headbang: {
    tag: "{sender} đang quẩy headbang cùng {target} 🎸",
    solo: "{sender} đang headbang một mình, nhạc đâu mà sung vậy 🎸",
    self: "{sender} tự headbang đến chóng mặt luôn 🎸",
    verb: "headbang cùng",
  },
  hug: {
    tag: "{sender} đã ôm {target} một cái thật ấm áp 🤗",
    solo: "{sender} dang tay ôm không khí… ai ôm bạn ấy một cái đi 🤗",
    self: "{sender} tự ôm chính mình, ấm áp tự cung tự cấp 🤗",
    verb: "ôm",
  },
  huh: {
    tag: "{sender} nhìn {target} kiểu 'hả?' đầy khó hiểu 😕",
    solo: "{sender} đang 'hả?' một mình, chuyện gì vừa xảy ra vậy 😕",
    self: "{sender} tự làm mình khó hiểu luôn 😕",
    verb: "khó hiểu vì",
  },
  kiss: {
    tag: "{sender} đã gửi nụ hôn đến {target} 💋",
    solo: "{sender} vừa hôn vào không khí kìa, mau chóng kiếm một người để hôn đi 💋",
    self: "{sender} tự hôn chính mình, yêu bản thân là tốt nhưng hơi cô đơn 💋",
    verb: "hôn",
  },
  laugh: {
    tag: "{sender} đang cười sảng khoái vì {target} 😂",
    solo: "{sender} đang cười một mình như được mùa 😂",
    self: "{sender} tự chọc cười chính mình, hài tự biên tự diễn 😂",
    verb: "cười vì",
  },
  lick: {
    tag: "{sender} đã liếm {target} một cái 👅",
    solo: "{sender} lè lưỡi liếm không khí, vị gì vậy trời 👅",
    self: "{sender} tự liếm mình, vệ sinh kiểu mèo à 👅",
    verb: "liếm",
  },
  love: {
    tag: "{sender} đang thả tim ngập tràn cho {target} ❤️",
    solo: "{sender} đang yêu đời một mình, tim bay khắp kênh ❤️",
    self: "{sender} tự yêu chính mình nhất trần đời ❤️",
    verb: "thả tim cho",
  },
  mad: {
    tag: "{sender} đang nổi giận đùng đùng với {target} 💢",
    solo: "{sender} đang giận một mình, ai chọc giận bạn ấy vậy 💢",
    self: "{sender} tự giận chính mình luôn 💢",
    verb: "nổi giận với",
  },
  nervous: {
    tag: "{sender} đang lo lắng bồn chồn trước mặt {target} 😬",
    solo: "{sender} đang hồi hộp một mình, sắp có chuyện gì à 😬",
    self: "{sender} tự làm mình lo lắng 😬",
    verb: "lo lắng trước",
  },
  no: {
    tag: "{sender} lắc đầu từ chối {target} thẳng thừng 🙅",
    solo: "{sender} lắc đầu một mình, không là không 🙅",
    self: "{sender} tự từ chối chính mình, phũ quá 🙅",
    verb: "từ chối",
  },
  nom: {
    tag: "{sender} đang nhồm nhoàm ăn trước mặt {target} 😋",
    solo: "{sender} đang ăn một mình ngon lành, chia sẻ miếng coi 😋",
    self: "{sender} tự ăn tự khen ngon 😋",
    verb: "ăn ngon lành trước",
  },
  nosebleed: {
    tag: "{sender} nhìn {target} đến chảy máu mũi 🩸",
    solo: "{sender} tự nhiên chảy máu mũi một mình, thấy gì hot vậy 🩸",
    self: "{sender} nhìn mình đến chảy máu mũi, tự tin quá đà 🩸",
    verb: "chảy máu mũi vì",
  },
  nuzzle: {
    tag: "{sender} đã dụi đầu vào {target} đầy âu yếm 🥰",
    solo: "{sender} dụi đầu vào không khí, cần một bờ vai kìa 🥰",
    self: "{sender} tự dụi đầu vào vai mình 🥰",
    verb: "dụi đầu vào",
  },
  nyah: {
    tag: "{sender} làm mặt mèo trêu {target} 😺",
    solo: "{sender} đang nyah một mình, dễ thương quá trời 😺",
    self: "{sender} tự làm mặt mèo cho mình xem 😺",
    verb: "làm mặt mèo với",
  },
  pat: {
    tag: "{sender} đã xoa đầu {target} nhẹ nhàng 🥹",
    solo: "{sender} giơ tay xoa đầu… không khí, ai cần được an ủi kìa 🥹",
    self: "{sender} tự xoa đầu mình, ngoan lắm 🥹",
    verb: "xoa đầu",
  },
  peek: {
    tag: "{sender} đang lén nhìn {target} 👀",
    solo: "{sender} đang lén lút nhìn trộm gì đó 👀",
    self: "{sender} tự lén nhìn mình, bí ẩn quá 👀",
    verb: "lén nhìn",
  },
  pinch: {
    tag: "{sender} đã véo má {target} một cái 🤏",
    solo: "{sender} véo vào không khí, má ai mà mềm vậy 🤏",
    self: "{sender} tự véo má mình, đau không đó 🤏",
    verb: "véo má",
  },
  poke: {
    tag: "{sender} đã chọc {target} một cái 👉",
    solo: "{sender} chọc vào không khí… chọc ai vậy bạn 👉",
    self: "{sender} tự chọc chính mình, rảnh ghê 👉",
    verb: "chọc",
  },
  pout: {
    tag: "{sender} đang chu môi dỗi {target} 😤",
    solo: "{sender} đang dỗi một mình, ai dỗ bạn ấy đi 😤",
    self: "{sender} tự dỗi chính mình luôn 😤",
    verb: "dỗi",
  },
  punch: {
    tag: "{sender} đã đấm {target} một phát 👊",
    solo: "{sender} đấm vào không khí, tập boxing hả 👊",
    self: "{sender} tự đấm mình, tự hành xác luôn 👊",
    verb: "đấm",
  },
  roll: {
    tag: "{sender} đang lăn lộn cười trước mặt {target} 🤣",
    solo: "{sender} đang lăn ra cười một mình 🤣",
    self: "{sender} tự lăn lộn vì chính mình 🤣",
    verb: "lăn lộn cười vì",
  },
  run: {
    tag: "{sender} đang chạy trốn khỏi {target} 🏃",
    solo: "{sender} bỗng nhiên chạy một mình, có ai đuổi đâu 🏃",
    self: "{sender} tự chạy trốn chính mình, trốn không thoát đâu 🏃",
    verb: "chạy trốn khỏi",
  },
  sad: {
    tag: "{sender} đang buồn thiu nhìn {target} 😢",
    solo: "{sender} đang buồn một mình, ai tâm sự với bạn ấy với 😢",
    self: "{sender} tự làm mình buồn 😢",
    verb: "buồn vì",
  },
  scared: {
    tag: "{sender} đang sợ hãi trước mặt {target} 😱",
    solo: "{sender} đang sợ một mình, có ma hả 😱",
    self: "{sender} tự doạ chính mình 😱",
    verb: "sợ",
  },
  shout: {
    tag: "{sender} đang hét to vào mặt {target} 📢",
    solo: "{sender} hét lên một mình, xả stress hả 📢",
    self: "{sender} tự hét vào mặt mình 📢",
    verb: "hét vào mặt",
  },
  shrug: {
    tag: "{sender} nhún vai bất lực trước {target} 🤷",
    solo: "{sender} nhún vai một mình, chịu thua rồi 🤷",
    self: "{sender} tự nhún vai với mình 🤷",
    verb: "nhún vai với",
  },
  shy: {
    tag: "{sender} đang ngại ngùng đỏ mặt trước {target} 🙈",
    solo: "{sender} đang thẹn thùng một mình, có gì mà ngại 🙈",
    self: "{sender} tự ngại với chính mình 🙈",
    verb: "ngại ngùng trước",
  },
  sigh: {
    tag: "{sender} thở dài ngao ngán vì {target} 😮‍💨",
    solo: "{sender} thở dài một mình, mệt mỏi gì vậy bạn 😮‍💨",
    self: "{sender} tự thở dài với mình 😮‍💨",
    verb: "thở dài vì",
  },
  sip: {
    tag: "{sender} đang nhâm nhi đồ uống nhìn {target} ☕",
    solo: "{sender} đang chill một mình với ly nước ☕",
    self: "{sender} tự mời mình một ly ☕",
    verb: "nhâm nhi trước",
  },
  slap: {
    tag: "{sender} đã tát {target} một cái 👋",
    solo: "{sender} tát vào không khí, muỗi đâu mà dữ vậy 👋",
    self: "{sender} tự tát mình cho tỉnh táo 👋",
    verb: "tát",
  },
  sleep: {
    tag: "{sender} đã ngủ gật ngay trước mặt {target} 😴",
    solo: "{sender} đang ngủ gật một mình, buồn ngủ quá rồi 😴",
    self: "{sender} tự ru mình ngủ 😴",
    verb: "ngủ gật trước",
  },
  slowclap: {
    tag: "{sender} vỗ tay chậm rãi đầy mỉa mai với {target} 👏",
    solo: "{sender} vỗ tay chậm một mình… mỉa mai ai vậy 👏",
    self: "{sender} tự vỗ tay mỉa mai chính mình 👏",
    verb: "vỗ tay mỉa mai với",
  },
  smack: {
    tag: "{sender} đã quất {target} một cái đau điếng 👋",
    solo: "{sender} quất vào không khí, trượt rồi 👋",
    self: "{sender} tự quất mình luôn 👋",
    verb: "quất",
  },
  smile: {
    tag: "{sender} mỉm cười thân thiện với {target} 😊",
    solo: "{sender} đang cười một mình, ngày mới tốt lành 😊",
    self: "{sender} tự cười với mình trong gương 😊",
    verb: "mỉm cười với",
  },
  smug: {
    tag: "{sender} cười đắc ý trước mặt {target} 😏",
    solo: "{sender} đang tự đắc một mình, có gì hay ho à 😏",
    self: "{sender} tự đắc ý với chính mình 😏",
    verb: "đắc ý trước",
  },
  sneeze: {
    tag: "{sender} hắt xì hơi ngay cạnh {target} 🤧",
    solo: "{sender} vừa hắt xì một mình, ai nhắc bạn ấy đó 🤧",
    self: "{sender} tự hắt xì vì mình 🤧",
    verb: "hắt xì cạnh",
  },
  sorry: {
    tag: "{sender} đang cúi đầu xin lỗi {target} 🙇",
    solo: "{sender} đang xin lỗi một mình, lỗi gì cũng được tha thứ mà 🙇",
    self: "{sender} tự xin lỗi chính mình 🙇",
    verb: "xin lỗi",
  },
  stare: {
    tag: "{sender} đang nhìn chằm chằm vào {target} 👁️",
    solo: "{sender} đang nhìn chằm chằm vào hư không 👁️",
    self: "{sender} tự nhìn chằm chằm mình trong gương 👁️",
    verb: "nhìn chằm chằm",
  },
  stop: {
    tag: "{sender} ra hiệu dừng lại với {target} ✋",
    solo: "{sender} giơ tay dừng một mình, dừng cái gì vậy ✋",
    self: "{sender} tự bảo mình dừng lại ✋",
    verb: "bảo dừng lại với",
  },
  surprised: {
    tag: "{sender} đang ngạc nhiên há hốc mồm vì {target} 😲",
    solo: "{sender} đang bất ngờ một mình, chuyện gì vậy 😲",
    self: "{sender} tự làm mình bất ngờ 😲",
    verb: "ngạc nhiên vì",
  },
  sweat: {
    tag: "{sender} đang toát mồ hôi hột vì {target} 😅",
    solo: "{sender} đang toát mồ hôi một mình, căng thẳng gì vậy 😅",
    self: "{sender} tự làm mình toát mồ hôi 😅",
    verb: "toát mồ hôi vì",
  },
  thumbsup: {
    tag: "{sender} giơ ngón cái khen {target} 👍",
    solo: "{sender} tự giơ ngón cái, chuẩn không cần chỉnh 👍",
    self: "{sender} tự khen mình bằng ngón cái 👍",
    verb: "khen",
  },
  tickle: {
    tag: "{sender} đang cù lét {target} 🤭",
    solo: "{sender} cù lét không khí, ai nhột đây 🤭",
    self: "{sender} tự cù lét mình mà cũng cười 🤭",
    verb: "cù lét",
  },
  tired: {
    tag: "{sender} đang mệt lả trước mặt {target} 😩",
    solo: "{sender} đang kiệt sức một mình, nghỉ ngơi đi bạn 😩",
    self: "{sender} tự làm mình kiệt sức 😩",
    verb: "mệt lả trước",
  },
  wave: {
    tag: "{sender} vẫy tay chào {target} 👋",
    solo: "{sender} vẫy tay chào… không ai cả, chào bạn nhé 👋",
    self: "{sender} tự vẫy tay với mình 👋",
    verb: "vẫy tay chào",
  },
  wink: {
    tag: "{sender} đã nháy mắt với {target} 😉",
    solo: "{sender} nháy mắt một mình, điện giật ai đây 😉",
    self: "{sender} tự nháy mắt với mình trong gương 😉",
    verb: "nháy mắt với",
  },
  woah: {
    tag: "{sender} đang trầm trồ kinh ngạc trước {target} 🤯",
    solo: "{sender} đang 'woah' một mình, thấy gì đỉnh vậy 🤯",
    self: "{sender} tự trầm trồ vì chính mình 🤯",
    verb: "trầm trồ vì",
  },
  yawn: {
    tag: "{sender} ngáp dài ngay trước mặt {target} 🥱",
    solo: "{sender} đang ngáp một mình, buồn ngủ lây sang cả kênh 🥱",
    self: "{sender} tự ngáp vì mình 🥱",
    verb: "ngáp trước",
  },
  yay: {
    tag: "{sender} đang reo hò vui sướng cùng {target} 🎉",
    solo: "{sender} đang yay một mình, vui gì kể nghe coi 🎉",
    self: "{sender} tự reo hò cho mình 🎉",
    verb: "reo hò cùng",
  },
  yes: {
    tag: "{sender} gật đầu đồng ý với {target} nhiệt tình ✅",
    solo: "{sender} gật gù một mình, đồng ý với ai vậy ✅",
    self: "{sender} tự đồng ý với chính mình ✅",
    verb: "gật đầu với",
  },
};

export const REACTION_NAMES: string[] = Object.keys(REACTIONS);

/** Prefix mặc định khi setting discord_reaction_prefix trống/hỏng. */
export const DEFAULT_REACTION_PREFIX = "p";

/** Cooldown chống spam: mỗi người dùng 1 lệnh reaction / 4 giây
 *  (dùng chung cho cả prefix lẫn /reaction). */
export const REACTION_COOLDOWN_MS = 4000;

/** Endpoint API OtakuGIFs (xem đầu file). */
export const REACTION_API_URL = "https://api.otakugifs.xyz/gif";

/** Chuẩn hoá prefix từ setting: 1–3 ký tự không khoảng trắng; sai
 *  thì rơi về mặc định "p" (fail-safe, không để prefix rỗng nuốt
 *  mọi tin nhắn). */
export function normalizeReactionPrefix(raw: unknown): string {
  const p = String(raw ?? "").trim();
  if (!p || p.length > 3 || /\s/.test(p)) return DEFAULT_REACTION_PREFIX;
  return p;
}

export interface ParsedReactionCommand {
  reaction: string;
  /** Discord user id được tag đầu tiên, null = không tag. */
  targetId: string | null;
}

/** Parse một tin nhắn thành lệnh reaction. Chỉ nhận khi: tin bắt
 *  đầu bằng prefix, token ngay sau prefix là tên reaction có thật
 *  (không phân biệt hoa thường), và ký tự sau tên reaction là hết
 *  tin / khoảng trắng / mở mention. Không khớp → null (im lặng). */
export function parseReactionCommand(content: string, prefix: string): ParsedReactionCommand | null {
  const text = String(content ?? "").trim();
  if (!text || !prefix) return null;
  if (!text.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  const rest = text.slice(prefix.length);
  const m = rest.match(/^([a-zA-Z]+)(?=$|\s|<)/);
  if (!m) return null;
  const reaction = m[1].toLowerCase();
  if (!REACTIONS[reaction]) return null;
  const mention = rest.match(/<@!?(\d+)>/);
  return { reaction, targetId: mention ? mention[1] : null };
}

export type ReactionKind = "tag" | "solo" | "self" | "bot";

/** Chọn loại câu theo quan hệ người gửi / người nhận. */
export function reactionKind(senderId: string, targetId: string | null, botId: string | null): ReactionKind {
  if (!targetId) return "solo";
  if (targetId === senderId) return "self";
  if (botId && targetId === botId) return "bot";
  return "tag";
}

/** Dựng câu hiển thị. sender/target là mention <@id> (hoặc tên);
 *  botName là tên bot TỰ XƯNG trong câu tag bot — nơi gọi phải
 *  truyền BOT_SHORT_NAME ("Puni"), không truyền tên tài khoản đầy đủ. */
export function reactionText(
  reaction: string,
  kind: ReactionKind,
  vars: { sender: string; target?: string; botName?: string },
): string {
  const def = REACTIONS[reaction];
  if (!def) return "";
  const fill = (tpl: string) =>
    tpl.replaceAll("{sender}", vars.sender).replaceAll("{target}", vars.target ?? "");
  if (kind === "tag") return fill(def.tag);
  if (kind === "self") return fill(def.self);
  if (kind === "bot") {
    const bot = vars.botName || BOT_SHORT_NAME;
    return `${vars.sender} định ${def.verb} ${bot} hả? ${bot} chỉ là bot bán hàng thôi, không có cảm xúc thật đâu 😅`;
  }
  return fill(def.solo);
}

/* ---------------- Cooldown (theo từng người dùng) ---------------- */

const lastReactionAt = new Map<string, number>();

/** Số ms còn phải chờ (0 = dùng được ngay). now truyền vào để
 *  test được; mặc định Date.now(). */
export function reactionCooldownRemaining(userId: string, now: number = Date.now()): number {
  const last = lastReactionAt.get(userId);
  if (last === undefined) return 0;
  const remain = REACTION_COOLDOWN_MS - (now - last);
  return remain > 0 ? remain : 0;
}

/** Ghi dấu vừa dùng lệnh (gọi khi lệnh THẬT SỰ chạy). */
export function markReactionUsed(userId: string, now: number = Date.now()): void {
  lastReactionAt.set(userId, now);
  // Dọn rác cơ hội: map không phình vô hạn theo số người dùng.
  if (lastReactionAt.size > 5000) {
    for (const [k, t] of lastReactionAt) {
      if (now - t > REACTION_COOLDOWN_MS) lastReactionAt.delete(k);
    }
  }
}

/** Xoá toàn bộ dấu cooldown — chỉ dùng cho test. */
export function resetReactionCooldowns(): void {
  lastReactionAt.clear();
}

/* ---------------- Gọi API OtakuGIFs ---------------- */

type FetchLike = (url: string, init?: any) => Promise<any>;

/** Số lần gọi API tối đa cho 1 lần dùng lệnh: 1 lần đầu + tối đa
 *  3 lần gọi lại khi API trả trùng GIF vừa dùng (xem dưới). */
export const REACTION_GIF_MAX_FETCHES = 4;

/** URL GIF gần nhất đã dùng cho từng reaction (in-memory). API
 *  OtakuGIFs bốc ngẫu nhiên từ kho GIF khá nhỏ cho mỗi reaction
 *  nên 2 lần gọi liên tiếp hoàn toàn có thể trả CÙNG một GIF (đã
 *  đo sống từ VPS 2026-11-30: gọi kiss 8 lần liên tiếp có URL
 *  lặp ở lần 3 và 5; không phải lỗi cache HTTP — response không
 *  có header cache và bot đã gọi kèm cache "no-store"). Bot nhớ
 *  URL vừa dùng của từng reaction: lần fetch mới trùng URL đó
 *  thì fetch lại cho tới khi khác, để 2 lần dùng liên tiếp
 *  không ra cùng một ảnh. */
const lastGifUrlByReaction = new Map<string, string>();

/** Xoá bộ nhớ GIF gần nhất — chỉ dùng cho test. */
export function resetLastReactionGifs(): void {
  lastGifUrlByReaction.clear();
}

/** Một lần gọi API lấy URL GIF của một reaction. Lỗi
 *  mạng/timeout/API trả lạ → null. */
async function fetchReactionGifOnce(
  reaction: string,
  fetchImpl: FetchLike,
): Promise<string | null> {
  try {
    const res = await fetchImpl(
      `${REACTION_API_URL}?reaction=${encodeURIComponent(reaction)}&format=json`,
      { signal: AbortSignal.timeout(8000), cache: "no-store" },
    );
    if (!res || !res.ok) return null;
    const data: any = await res.json().catch(() => null);
    const url = data?.url;
    return typeof url === "string" && /^https:\/\//i.test(url) ? url : null;
  } catch {
    return null;
  }
}

/** Lấy URL GIF ngẫu nhiên của một reaction, tránh trùng URL vừa
 *  dùng ngay trước đó cho cùng reaction đó (fetch lại tối đa
 *  REACTION_GIF_MAX_FETCHES lần; vẫn trùng sau số lần đó thì
 *  chấp nhận URL trùng; API lỗi giữa chừng thì dùng URL trùng
 *  đã có thay vì mất ảnh). Lỗi ngay từ lần đầu → null (bot trả
 *  lời ngắn gọn, không crash). fetchImpl tiêm được để test. */
export async function fetchReactionGif(
  reaction: string,
  fetchImpl: FetchLike = globalThis.fetch as any,
): Promise<string | null> {
  if (!REACTIONS[reaction]) return null;
  const last = lastGifUrlByReaction.get(reaction);
  let duplicate: string | null = null;
  for (let attempt = 0; attempt < REACTION_GIF_MAX_FETCHES; attempt++) {
    const url = await fetchReactionGifOnce(reaction, fetchImpl);
    if (!url) break;
    if (url !== last) {
      lastGifUrlByReaction.set(reaction, url);
      return url;
    }
    duplicate = url;
  }
  return duplicate;
}

#!/usr/bin/env python3
"""
BUILD DATASET TÊN VI/JA/KO TỪ taphoaimogie.com CHO sync-discord-names.ts
(Tín lệnh 2026-12-03: "Lấy từ đây đi https://taphoaimogie.com/#/deco";
VI bổ sung cùng ngày — Tín báo sản phẩm decor chưa có tên tiếng Việt)

TÊN VIỆT (bổ sung 2026-12-03): trường `n` của mỗi item CHÍNH LÀ tên
tiếng Việt của món (site hiển thị cho khách Việt; JA/KO của họ đã
chứng minh là bản địa hoá Discord thật nên `n` nhiều khả năng cũng
lấy từ locale vi của catalog Discord). Bộ sưu tập: collections[].name
là tên Việt hiển thị, collections[].en là tên Anh (rỗng ở 2 bộ
franchise — khi đó tên Việt == tên Anh). Dataset categories khoá
theo SKU bộ (collections[].id) + categorySkuByEnName để tool khớp
nối những bộ cầu harvest nguồn decor đời đầu bỏ sót. 3 SKU bị site gộp biến
thể (EXCLUDE_SKUS) bị loại khỏi CẢ vi: `n` của chúng cũng mất màu
("Ngai Vàng của Hades" cho cả Đỏ lẫn Xanh) — phần đó để Gemini
điền theo tên nguồn đầy đủ.

NGUỒN: GET https://taphoaimogie.com/site-api/shop (API công khai của
trang deco) trả {collections, items}. Mỗi item có id = SKU Discord,
n = tên Việt, en = tên Anh, và s = chuỗi tìm kiếm ghép:
  fold(bộ) + nhãn loại + fold(vi) + fold(en) + fold(ja) + fold(ko)
trong đó fold = hạ chữ thường + NFD (bỏ dấu tiếng Việt, tách dakuten
kana, tách jamo Hàn). Tên JA/KO trong s là tên catalog Discord chính
thức (đã đối chiếu mẫu: JA giữ phong cách katakana + "・" của Discord,
KO là bản địa hoá ngữ nghĩa — khác hẳn bản dịch máy Gemini hiện tại).

TRÍCH XUẤT (xác định, không đoán):
1. Cắt tiền tố fold(n) + fold(en) khỏi phần sau nhãn loại (khớp 100%).
2. Phần đuôi = fold(ja) + fold(ko): token đầu tiên chứa Hangul mở đầu
   phần KO; token cuối chứa kana trước đó chốt phần JA; các token
   Latin kẹt giữa thuộc về KO (tiền tố thương hiệu KO giữ nguyên Anh:
   "Fall Foragers 번들", "TV 우먼"...). Ngoại lệ tay đã kiểm chứng:
   SKU 1309668861645426729 (Playful Lofi Cat) — "cat" thuộc JA
   ("おちゃめなLofi Cat", KO đã đủ nghĩa không có "cat").
3. Chuẩn hoá NFC + khôi phục hoa/thường cho các mẩu Latin từ chính
   tên EN (TV, COD, BB-8, RGB, xD...).
4. LOẠI: JA thuần Latin (romaji — dữ liệu site tự ghi romaji cho 2 món
   "hehe so random xP"), JA chứa mẩu Latin lạ dài >=4 không có trong
   tên EN (ô nhiễm romaji), JA/KO trùng hệt tên EN (chưa bản địa hoá),
   và 3 SKU bị site gộp biến thể mất màu (Hades' Throne Red/Blue,
   Lord of the Dead (Red) — JA/KO của site là tên gốc không màu).

Bộ sưu tập: site KHÔNG có tên JA/KO cho bộ (chỉ VI/EN) -> categories
rỗng. Ngôn ngữ khác ngoài ja/ko: site không có -> không nạp.

Chạy: python3 scripts/build-taphoa-names.py [out.json]
Mặc định ghi taphoa-names-dataset.json ở thư mục gốc repo.
"""
import json, re, sys, unicodedata, urllib.request

API = "https://taphoaimogie.com/site-api/shop"
LABELS = {
    "nameplate": "bang ten nameplate",
    "avatar_decoration": "trang tri avatar avatar decoration",
    "bundle": "goi bundle",
    "profile_frame": "khung ho so frame",
    "profile_effect": "hieu ung ho so profile effect",
}
ZONE_TO_JA = {"1309668861645426729"}  # Playful Lofi Cat
EXCLUDE_SKUS = {
    "1533921674792013864",  # Hades' Throne (Red) — site gộp biến thể
    "1533921239918182611",  # Hades' Throne (Blue)
    "1533921032404992123",  # Lord of the Dead (Red)
}


def fold(s: str) -> str:
    s = (s or "").lower().replace("đ", "d")
    s = unicodedata.normalize("NFD", s)
    return "".join(ch for ch in s if unicodedata.category(ch) != "Mn")


def is_hangul(ch: str) -> bool:
    return "\u1100" <= ch <= "\u11ff" or "\uac00" <= ch <= "\ud7a3"


def has_kana(s: str) -> bool:
    return bool(re.search(r"[\u3040-\u30ff]", s or ""))


def has_cjk(s: str) -> bool:
    return bool(re.search(r"[\u3040-\u30ff\u4e00-\u9fff]", s or ""))


def case_map(en: str) -> dict:
    m = {}
    for run in re.findall(r"[A-Za-z]+", en or ""):
        m[run.lower()] = run
    return m


def restore(name: str, cm: dict) -> str:
    return re.sub(r"[A-Za-z]+", lambda mm: cm.get(mm.group(0).lower(), mm.group(0)), name)


def extract(item: dict):
    lab = LABELS[item["t"]]
    s = item["s"]
    idx = s.find(lab)
    if idx < 0:
        return None, "no_label"
    rest = s[idx + len(lab):].strip()
    fn, fe = fold(item["n"]), fold(item["en"])
    if not rest.startswith(fn):
        return None, "strip_vi_fail"
    rest = rest[len(fn):].strip()
    if fe:
        if not rest.startswith(fe):
            return None, "strip_en_fail"
        rest = rest[len(fe):].strip()
    tail = rest
    if not tail:
        return ("", ""), "none"
    toks = tail.split(" ")
    H = next((i for i, t in enumerate(toks) if any(is_hangul(c) for c in t)), None)
    cm = case_map(item["en"])
    ja = ko = ""
    if H is None:
        if has_cjk(tail):
            ja = tail
        else:
            return ("", ""), "latin_only_tail_dropped"
    else:
        kana_before = [i for i, t in enumerate(toks[:H]) if has_kana(t)]
        if kana_before:
            k = kana_before[-1]
            if item["id"] in ZONE_TO_JA:
                ja, ko = " ".join(toks[:H]), " ".join(toks[H:])
            else:
                ja, ko = " ".join(toks[:k + 1]), " ".join(toks[k + 1:])
        else:
            pre = toks[:H]
            fe_toks = set(fe.split(" ")) if fe else set()
            if all(t in fe_toks for t in pre):
                ko = tail  # tiền tố Latin của KO, JA trống
            else:
                ko = " ".join(toks[H:])  # bỏ đoạn romaji lạ, JA trống
    ja = restore(unicodedata.normalize("NFC", ja), cm).strip()
    ko = restore(unicodedata.normalize("NFC", ko), cm).strip()
    # Lọc tin cậy
    if ja and ja == item["en"]:
        ja = ""
    if ko and ko == item["en"]:
        ko = ""
    if ja and not has_cjk(ja):
        ja = ""  # JA thuần Latin = romaji, không đáng tin
    if ja:
        en_runs = {r.lower() for r in re.findall(r"[A-Za-z]+", item["en"] or "")}
        if any(len(r) >= 4 and r.lower() not in en_runs for r in re.findall(r"[A-Za-z]+", ja)):
            ja = ""  # ô nhiễm romaji (vd "hachamecha")
    return (ja, ko), "ok"


def main():
    out_path = sys.argv[1] if len(sys.argv) > 1 else "taphoa-names-dataset.json"
    req = urllib.request.Request(API, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = json.load(r)
    items = data["items"]
    products = {}
    stats = {}
    for it in items:
        if it["id"] in EXCLUDE_SKUS:
            stats["excluded_variant_merge"] = stats.get("excluded_variant_merge", 0) + 1
            continue
        pair, why = extract(it)
        stats[why] = stats.get(why, 0) + 1
        if pair is None:
            continue
        ja, ko = pair
        entry = {}
        vi = (it.get("n") or "").strip()
        # Site tự chèn tiền tố số món "2sp/3sp/4sp " (song sinh của
        # tiền tố "2pc/3pc" họ chèn vào tên EN — đã xác minh lượt
        # JA/KO) — KHÔNG phải tên Discord, phải lột.
        vi = re.sub(r"^\d+sp\s+", "", vi)
        if vi:
            entry["vi"] = vi
            stats["vi_names"] = stats.get("vi_names", 0) + 1
        if ja:
            entry["ja"] = ja
            stats["ja_names"] = stats.get("ja_names", 0) + 1
        if ko:
            entry["ko"] = ko
            stats["ko_names"] = stats.get("ko_names", 0) + 1
        if entry:
            products[it["id"]] = entry
    categories = {}
    bridge = {}
    for c in data.get("collections", []):
        vi = (c.get("name") or "").strip()
        en = (c.get("en") or "").strip() or vi
        if vi:
            categories[c["id"]] = {"vi": vi}
            stats["vi_categories"] = stats.get("vi_categories", 0) + 1
        if en:
            bridge[en] = c["id"]
    dataset = {"categories": categories, "products": products, "categorySkuByEnName": bridge}
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(dataset, f, ensure_ascii=False, indent=1)
    print(f"items={len(items)} stats={stats}")
    print(f"dataset products={len(products)} categories={len(categories)} bridge={len(bridge)} -> {out_path}")


if __name__ == "__main__":
    main()

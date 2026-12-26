// A pasted Discord Shop URL is text only. Never request or follow it.
function discordSku(value) {
  if (typeof value !== "string" || value.length > 512) return null;
  const text = value.trim();
  if (/^\d{16,20}$/.test(text)) return text;
  const match =
    /^https:\/\/(?:www\.)?discord\.com\/shop\/?[#?]itemSkuId=(\d{16,20})$/i.exec(
      text,
    );
  return match?.[1] || null;
}
function decorWords(value) {
  const id = discordSku(value);
  return id
    ? ["sku:" + id]
    : value
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .replaceAll("đ", "d")
        .split(/\s+/)
        .filter(Boolean);
}
function matchesDecor(terms, item, label) {
  if (terms.length === 1 && /^sku:\d{16,20}$/.test(terms[0]))
    return item.decorSku === terms[0].slice(4);
  return terms.every((word) => label.includes(word));
}
/*NODE_ONLY*/
module.exports = { discordSku, decorWords, matchesDecor };

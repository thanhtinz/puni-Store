const png = require("node:fs").readFileSync(
  require("node:path").join(__dirname, "puni-random-decor.png"),
);
const fingerprint = require("node:crypto")
  .createHash("sha256")
  .update(png)
  .digest("hex")
  .slice(0, 12);
const url = "/art/random-decor-" + fingerprint + ".png";
const inline = "data:image/png;base64," + png.toString("base64");
function serve(req, res) {
  if (req.method !== "GET" || req.url !== url) return false;
  res.writeHead(200, {
    "Content-Type": "image/png",
    "Cache-Control": "public, max-age=31536000, immutable",
  });
  res.end(png);
  return true;
}
module.exports = {
  inline,
  url,
  serve,
  local: (html) => html.replace(inline, url),
};

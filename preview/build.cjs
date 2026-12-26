const fs = require("node:fs"),
  data = require("./catalog.json");
for (const x of data)
  if (
    !/^decor-\d+$/.test(x.slug) ||
    !x.imageUrl.startsWith(
      "https://cdn.discordapp.com/avatar-decoration-presets/",
    ) ||
    x.variants.length !== 1 ||
    x.variants[0].sellable !== false ||
    !Number.isSafeInteger(x.variants[0].sellPriceUsdCents)
  )
    throw Error("unexpected fixture");
const html = fs
  .readFileSync("index.html", "utf8")
  .replace("/*CATALOG*/[]", () =>
    JSON.stringify(data).replaceAll("<", "\\u003c"),
  );
new Function(html.split("<script>")[1].split("</script>")[0]);
fs.writeFileSync(process.argv[2] || "Puni.html", html);

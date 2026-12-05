#!/usr/bin/env python3
"""GET the OFFICIAL animated asset for CheapCord profile effects from
CheapCord's own product pages.

Discord's collectibles data carries a single pre-rendered animated
file per profile effect (`image.animated` in the page's data payload,
hosted on cdn.discordapp.com under its own hash — NOT derivable from
the static poster's URL). CheapCord's product page at
https://cheapcord.com/p/<slug> embeds that payload; this tool anchors
on the product's known poster URL and reads the animated URL right
after it.

Usage: cc-fx-get.py <input.tsv> <output.tsv>
  input.tsv rows:  slug \t name \t collection \t posterUrl
  output.tsv rows: slug \t animatedUrl   (only for hits)
Prints a coverage summary at the end. Re-runnable.
"""
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}


def fetch(url: str) -> str:
    last: Exception | None = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode("utf-8", "ignore")
        except Exception as e:  # noqa: BLE001 - retried below
            last = e
            time.sleep(2 * (attempt + 1))
    assert last is not None
    raise last


def extract_animated(html: str, poster: str) -> str | None:
    # The payload escapes quotes as \" — normalize before matching.
    text = html.replace('\\"', '"')
    i = text.find(f'preview:"{poster}"')
    if i < 0:
        return None
    m = re.search(r'animated:"(https://[^"]+)"', text[i : i + 600])
    if m:
        return m.group(1)
    if 'animated:null' in text[i : i + 600]:
        return None
    return None


def one(row: tuple[str, str]) -> tuple[str, str | None, str]:
    slug, poster = row
    page_slug = slug[3:] if slug.startswith("cc-") else slug
    try:
        html = fetch(f"https://cheapcord.com/p/{page_slug}")
    except Exception as e:  # noqa: BLE001
        return slug, None, f"fetch failed: {e}"
    url = extract_animated(html, poster)
    return slug, url, "ok" if url else "no animated in page data"


def main() -> None:
    src, dst = sys.argv[1], sys.argv[2]
    rows: list[tuple[str, str]] = []
    with open(src, encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) >= 4:
                rows.append((parts[0], parts[3]))
    print(f"jobs={len(rows)}", flush=True)
    hits: list[tuple[str, str]] = []
    misses: list[str] = []
    with ThreadPoolExecutor(max_workers=4) as ex:
        for slug, url, note in ex.map(one, rows):
            if url:
                hits.append((slug, url))
            else:
                misses.append(slug)
                print(f"MISS {slug}: {note}", flush=True)
    with open(dst, "w", encoding="utf-8") as f:
        for slug, url in hits:
            f.write(f"{slug}\t{url}\n")
    print(f"DONE hits={len(hits)} miss={len(misses)} total={len(rows)}")


if __name__ == "__main__":
    main()

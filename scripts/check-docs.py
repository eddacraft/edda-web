#!/usr/bin/env python3
"""Check local inline links, simple heading anchors and embedded guide sources."""
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit


def documents():
    yield from Path(".").glob("*.md")
    for root in ("docs", "skills", "plans"):
        for file in Path(root).rglob("*.md"):
            # These are pages for a generated site. The install test runs
            # edda-web verify against their actual routes and fragments.
            if not file.name.startswith(".") and not file.is_relative_to("docs/examples"):
                yield file


def anchors(file):
    headings = re.findall(r"^#{1,6}\s+(.+)$", file.read_text(), re.MULTILINE)
    return {re.sub(r"[^\w -]", "", h.lower()).replace(" ", "-") for h in headings}


count = 0
failed = []
for page in sorted(documents()):
    fence = False
    for number, line in enumerate(page.read_text().splitlines(), 1):
        if line.lstrip().startswith("```"):
            fence = not fence
            continue
        if fence:
            continue
        for href in re.findall(r"\]\(([^)\s]+)\)", line):
            url = urlsplit(href)
            if url.scheme or url.netloc:
                continue
            count += 1
            path = unquote(url.path)
            file = (page.parent / path if path else page).resolve()
            if (not file.is_relative_to(Path.cwd()) or not file.exists() or
                    (url.fragment and (not file.is_file() or unquote(url.fragment) not in anchors(file)))):
                failed.append(f"{page}:{number} cannot resolve {href}")
    if fence:
        failed.append(f"{page} has an unclosed code block")

site = Path("sites/eddacraft_public")
embedded = (site / "docs_content.blood").read_text()
articles = sorted((site / "content").glob("*.md"))
for article in articles:
    if 'r##"' + article.read_text() + '"##' not in embedded:
        failed.append(f"{article} differs from docs_content.blood")
if failed:
    sys.exit("\n".join(failed))
print(f"Checked {count} local Markdown links, code fences and {len(articles)} embedded articles")

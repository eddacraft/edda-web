#!/usr/bin/env python3
"""Build the public documentation from a reviewed subset of this checkout."""
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from urllib.parse import unquote, urljoin, urlsplit

ROOT = Path(__file__).resolve().parents[1]
REPO = "https://github.com/eddacraft/edda-web"

# Order and group are part of navigation. Never copy the whole docs tree.
PAGES = [
    ("handbook.md", "Get started", "Overview"),
    ("installation.md", "Get started", "Installation"),
    ("portable/first-page.md", "Get started", "First page"),
    ("api.md", "Build", "API reference"),
    ("interchange.md", "Build", "Portable Markdown"),
    ("storage.md", "Build", "KV, D1 and R2"),
    ("access.md", "Build", "Cloudflare Access"),
    ("deployment.md", "Operate", "Deployment"),
    ("previews.md", "Operate", "Worker previews"),
    ("migration.md", "Operate", "Migration"),
    ("troubleshooting.md", "Operate", "Troubleshooting"),
]


def filename(source):
    return "index.md" if source == "handbook.md" else Path(source).name


def stage(root, project):
    docs = project / "docs"
    docs.mkdir()
    groups = list(dict.fromkeys(group for _, group, _ in PAGES))
    (project / "blodbok.toml").write_text(
        f'name = "edda-web"\ntheme = "system"\nrepo = "{REPO}"\n'
        f'groups = {json.dumps(groups)}\n'
        'footer_text = "Built with blodbok"\n'
    )
    for order, (source, group, label) in enumerate(PAGES):
        path = root / "docs" / source
        if path.resolve() != path or not path.is_file():
            raise ValueError(f"Expected a regular file without symlinks at {path}")
        body = path.read_text()
        if not body.startswith("# "):
            raise ValueError(f"{source} must start with an H1 without frontmatter")

        def link(match):
            href = match[1]
            url = urlsplit(href)
            if url.scheme or url.netloc or not url.path:
                return match[0]
            target = (path.parent / url.path).resolve()
            if not target.is_relative_to(root) or not target.exists():
                raise ValueError(f"Missing source in {source}: {href}")
            for page, _, _ in PAGES:
                if target == root / "docs" / page:
                    return "](" + url._replace(path=filename(page)).geturl() + ")"
            kind = "tree" if target.is_dir() else "blob"
            source_url = f"{REPO}/{kind}/main/{target.relative_to(root)}"
            return f"]({source_url}{url._replace(path='').geturl()})"

        # Only rewrite inline links outside the fenced samples used in these guides.
        lines = []
        fenced = False
        for line in body.splitlines(keepends=True):
            if line.lstrip().startswith("```"):
                fenced = not fenced
            lines.append(line if fenced else re.sub(r"\]\(([^)\s]+)\)", link, line))
        if fenced:
            raise ValueError(f"Unclosed example in {source}")
        with (docs / filename(source)).open("x") as out:
            out.write(f"---\ngroup: {group}\nsidebar_label: {label}\nsidebar_position: {order}\n---\n")
            out.writelines(lines)


class Document(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.ids = set()
        self.links = []
        self.headings = 0
        self.feed(path.read_text())
        self.close()
        if self.headings != 1:
            raise ValueError(f"Expected one H1 on {path}")

    def handle_starttag(self, tag, attrs):
        self.headings += tag == "h1"
        for key, value in attrs:
            if key == "id":
                self.ids.add(value)
            if key in ("href", "src"):
                self.links.append(value)


def verify(dist):
    pages = {"/" + str(p.relative_to(dist)): Document(p) for p in dist.rglob("*.html")}
    names = [filename(source) for source, _, _ in PAGES]
    expected = {"/" if name == "index.md" else f"/{Path(name).stem}/" for name in names}
    if pages.keys() != ({p + "index.html" for p in expected} | {"/404.html"}):
        raise ValueError("Unexpected handbook page inventory")

    def check(origin, href):
        target = urlsplit(urljoin(origin, href))
        if target.netloc or target.scheme:
            return
        path = unquote(target.path)
        if path.endswith("/"):
            path += "index.html"
        if path in pages:
            if not target.fragment or unquote(target.fragment) in pages[path].ids:
                return
        elif path.startswith("/assets/") and (dist / path[1:]).is_file():
            return
        raise ValueError(f"Broken handbook link on {origin}: {href}")

    for path, page in pages.items():
        for link in page.links:
            check(path, link)
    rows = json.loads((dist / "assets/search.json").read_text())
    indexed = set()
    for url, title, section, content, group in rows:
        check("/", url)
        indexed.add("/" + url.split("#")[0])
    if indexed != expected:
        raise ValueError("Search does not cover the handbook")
    print(f"Verified {len(expected)} pages and {len(rows)} search results")


def notices(root, dist):
    if not (dist / "assets/Inter-OFL.txt").is_file():
        raise ValueError("Missing blodbok font licence")
    shutil.copyfile(root / "LICENSE", dist / "LICENSE.txt")
    (dist / "ACKNOWLEDGEMENTS.txt").write_text(
        "edda-web handbook — https://github.com/eddacraft/edda-web\n"
        "Reader and assets from blodbok by eddacraft\n"
        "Both projects use Apache-2.0. See LICENSE.txt.\n"
        "Inter — https://rsms.me/inter/ — see assets/Inter-OFL.txt.\n"
    )


def verify_distribution(dist):
    """Limit the download to known reader files, pages and attributions."""
    expected = {"index.html", "404.html", "ACKNOWLEDGEMENTS.txt", "LICENSE.txt"}
    expected.update(Path(filename(src)).stem + "/index.html" for src, _, _ in PAGES
                    if filename(src) != "index.md")
    expected.update("assets/" + name for name in (
        "blodbok.css", "static.css", "blodbok.js", "mode.js", "Inter-OFL.txt",
        "inter.woff2", "mark.svg", "search.json"))
    actual = set()
    for file in dist.rglob("*"):
        if file.is_symlink():
            raise ValueError("Unexpected symlink in handbook")
        if file.is_file() and file != dist / ".blodbok-output":
            actual.add(file.relative_to(dist).as_posix())
    if actual != expected:
        raise ValueError(f"Unexpected handbook files: {sorted(actual ^ expected)}")
    verify(dist)


def main():
    binary = os.environ.get("BLODBOK_BIN", "blodbok")
    output = ROOT / "target/handbook"
    if output.resolve() != output:
        raise ValueError(f"Expected a local build directory at {output}")
    output.mkdir(parents=True, exist_ok=True)
    dist = output / "dist"
    with tempfile.TemporaryDirectory(dir=output) as tmp:
        project = Path(tmp)
        stage(ROOT, project)
        for action in ("check", "build"):
            subprocess.run([binary, action, project], check=True)
        notices(ROOT, project / "dist")
        verify_distribution(project / "dist")
        if dist.is_symlink():
            raise ValueError(f"Refusing symlink at {dist}")
        previous = project / "previous"
        if dist.exists():
            marker = dist / ".blodbok-output"
            if marker.is_symlink() or not marker.is_file() or marker.read_text() != "blodbok generated output v1\n":
                raise ValueError(f"Refusing to replace non-blodbok directory at {dist}")
            dist.rename(previous)
        try:
            (project / "dist").rename(dist)
        except OSError:
            if previous.exists():
                previous.rename(dist)
            raise
    print(f"Handbook ready in {dist}")


if __name__ == "__main__":
    main()

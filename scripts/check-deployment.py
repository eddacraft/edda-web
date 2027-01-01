#!/usr/bin/env python3
"""Verify a deployed edda-web site's sitemap, canonical URLs, JSON-LD and discovery files."""

import argparse
import http.client
import json
import re
import sys
import time
import xml.etree.ElementTree as ET
from contextlib import closing
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit


LIMIT = 16 * 1024 * 1024
LLMS_LINK_RE = re.compile(r"^- \[[^\]]+\]\((https?://[^)\s]+)\)", re.MULTILINE)
LLMS_FULL_URL_RE = re.compile(r"^- URL:\s*(\S+)\s*$", re.MULTILINE)


class _HeadLinkParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_head = False
        self.canonicals = []
        self.json_ld_hrefs = []

    def handle_starttag(self, tag, attrs):
        lower = tag.lower()
        if lower == "head":
            self.in_head = True
            return
        if lower == "body":
            self.in_head = False
            return
        if lower != "link":
            return
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        rels = attr_map.get("rel", "").lower().split()
        href = attr_map.get("href", "")
        media_type = attr_map.get("type", "").lower().split(";")[0].strip()
        if "canonical" in rels:
            self.canonicals.append(href)
        if "alternate" in rels and media_type == "application/ld+json" and href:
            self.json_ld_hrefs.append(href)

    def handle_endtag(self, tag):
        if tag.lower() == "head":
            self.in_head = False


def normalize_site_url(raw_url):
    if not raw_url or raw_url != raw_url.strip():
        raise ValueError(f"invalid deployment origin {raw_url!r}")
    parsed = urlsplit(raw_url)
    if (parsed.scheme not in {"http", "https"} or not parsed.netloc or not parsed.hostname
            or parsed.username or parsed.password
            or parsed.path not in {"", "/"} or parsed.query or parsed.fragment):
        raise ValueError(f"expected http(s)://host[:port] deployment origin, got {raw_url!r}")
    return f"{parsed.scheme}://{parsed.netloc}"


def extract_head_links(html_text):
    parser = _HeadLinkParser()
    parser.feed(html_text)
    return parser.canonicals, parser.json_ld_hrefs


def route_to_static_rel(route_path):
    if not route_path or route_path == "/":
        return "index.html"
    trimmed = route_path.lstrip("/")
    if trimmed.endswith(".html"):
        return trimmed
    return f"{trimmed}/index.html"


def parse_sitemap_locs(xml_bytes, expected_origin):
    lowered = xml_bytes.lower()
    if b"<!doctype" in lowered or b"<!entity" in lowered:
        raise ValueError("sitemap.xml must not contain DOCTYPE or ENTITY declarations")
    try:
        root = ET.fromstring(xml_bytes.decode("utf-8"))
    except (UnicodeDecodeError, ET.ParseError) as err:
        raise ValueError(f"invalid sitemap.xml: {err}") from err
    locs = []
    seen = set()
    for elem in root.iter():
        if elem.tag == "loc" or elem.tag.endswith("}loc"):
            loc = (elem.text or "").strip()
            if not loc:
                raise ValueError("empty <loc> in sitemap.xml")
            if loc in seen:
                raise ValueError(f"duplicate <loc> {loc} in sitemap.xml")
            if not loc.startswith(expected_origin + "/"):
                raise ValueError(f"sitemap <loc> {loc!r} does not match origin {expected_origin!r}")
            split_loc = urlsplit(loc)
            if split_loc.query or split_loc.fragment:
                raise ValueError(f"sitemap <loc> {loc!r} must not contain query or fragment")
            seen.add(loc)
            locs.append(loc)
    if not locs:
        raise ValueError("sitemap.xml contains zero <loc> entries")
    return locs


def default_fetch(url):
    target = urlsplit(url)
    if target.scheme not in {"http", "https"} or not target.hostname:
        raise ValueError(f"unsupported URL {url!r}")
    conn_cls = http.client.HTTPSConnection if target.scheme == "https" else http.client.HTTPConnection
    port = target.port
    path = (target.path or "/") + ("?" + target.query if target.query else "")
    headers = {"User-Agent": "edda-web-check-deployment"}
    with closing(conn_cls(target.hostname, port=port, timeout=15)) as connection:
        connection.request("GET", path, headers=headers)
        response = connection.getresponse()
        if not 200 <= response.status < 300:
            raise OSError(f"{url} returned HTTP {response.status}")
        content = response.read(LIMIT + 1)
        if len(content) > LIMIT:
            raise ValueError(f"oversized response from {url}")
        return content


def check_once(site_url, fetch=default_fetch, static_dir=None):
    origin = normalize_site_url(site_url)
    static_root = Path(static_dir) if static_dir is not None else None
    if static_root is not None and not static_root.is_dir():
        raise ValueError(f"missing static directory {static_root}")

    robots = fetch(origin + "/robots.txt").decode("utf-8")
    expected_robots_line = f"Sitemap: {origin}/sitemap.xml"
    if expected_robots_line not in [line.strip() for line in robots.splitlines()]:
        raise ValueError(f"/robots.txt missing {expected_robots_line!r}")

    routes_manifest = json.loads(fetch(origin + "/_edda/routes.json").decode("utf-8"))
    if not isinstance(routes_manifest, dict) or routes_manifest.get("origin") != origin:
        raise ValueError(f"/_edda/routes.json origin {routes_manifest.get('origin')!r} != {origin!r}")
    routes = routes_manifest.get("routes")
    if not isinstance(routes, list) or not routes:
        raise ValueError("/_edda/routes.json contains no routes")

    openapi = json.loads(fetch(origin + "/_edda/openapi.json").decode("utf-8"))
    servers = openapi.get("servers") if isinstance(openapi, dict) else None
    if not isinstance(servers, list) or not servers or servers[0].get("url") != origin:
        raise ValueError(f"/_edda/openapi.json server URL does not match {origin!r}")

    llms_txt = fetch(origin + "/llms.txt").decode("utf-8")
    llms_links = LLMS_LINK_RE.findall(llms_txt)
    if not llms_links:
        raise ValueError("/llms.txt contains no indexed links")
    for link in llms_links:
        if not link.startswith(origin + "/"):
            raise ValueError(f"/llms.txt link {link!r} does not match origin {origin!r}")

    llms_full = fetch(origin + "/llms-full.txt").decode("utf-8")
    for link in LLMS_LINK_RE.findall(llms_full) + LLMS_FULL_URL_RE.findall(llms_full):
        if not link.startswith(origin + "/"):
            raise ValueError(f"/llms-full.txt URL {link!r} does not match origin {origin!r}")

    sitemap_bytes = fetch(origin + "/sitemap.xml")
    if static_root is not None:
        disk_sitemap = static_root / "sitemap.xml"
        if not disk_sitemap.is_file() or disk_sitemap.read_bytes() != sitemap_bytes:
            raise ValueError("/sitemap.xml differs from local static build")
    locs = parse_sitemap_locs(sitemap_bytes, origin)

    json_ld_checked = 0
    for loc in locs:
        page_bytes = fetch(loc)
        page_html = page_bytes.decode("utf-8")
        if "<html" not in page_html.lower():
            raise ValueError(f"{loc} did not return an HTML document")
        canonicals, ld_hrefs = extract_head_links(page_html)
        if canonicals != [loc]:
            raise ValueError(f"{loc} declared canonical {canonicals!r}, expected {[loc]!r}")
        for ld_href in ld_hrefs:
            ld_url = urljoin(loc, ld_href)
            if not ld_url.startswith(origin + "/"):
                raise ValueError(f"{loc} linked off-origin JSON-LD {ld_url!r}")
            ld_doc = json.loads(fetch(ld_url).decode("utf-8"))
            if not isinstance(ld_doc, dict) or ld_doc.get("url") != loc:
                raise ValueError(f"{ld_url} JSON-LD url {ld_doc.get('url')!r} != {loc!r}")
            json_ld_checked += 1
        if static_root is not None:
            route_path = urlsplit(loc).path or "/"
            disk_html = static_root / route_to_static_rel(route_path)
            if not disk_html.is_file() or disk_html.read_bytes() != page_bytes:
                raise ValueError(f"{loc} differs from local build file {disk_html}")

    if static_root is not None:
        dom_js = static_root / "_edda/dom.min.js"
        if dom_js.is_file() and fetch(origin + "/_edda/dom.min.js") != dom_js.read_bytes():
            raise ValueError("/_edda/dom.min.js differs from local static build")

    edge_ssr_checked = []
    has_health_api = False
    for entry in routes:
        if not isinstance(entry, dict):
            continue
        path = entry.get("path", "")
        mode = entry.get("mode", "")
        if mode == "EdgeSsr" and path.startswith("/") and "{" not in path:
            ssr_url = origin + path
            ssr_html = fetch(ssr_url).decode("utf-8")
            if "<html" not in ssr_html.lower():
                raise ValueError(f"{ssr_url} did not return an HTML document")
            canonicals, _ = extract_head_links(ssr_html)
            if canonicals != [ssr_url]:
                raise ValueError(f"{ssr_url} declared canonical {canonicals!r}, expected {[ssr_url]!r}")
            edge_ssr_checked.append(path)
        elif mode == "EdgeApi" and path == "/api/health":
            has_health_api = True

    if has_health_api:
        health = json.loads(fetch(origin + "/api/health").decode("utf-8"))
        if not isinstance(health, dict) or health.get("status") != "ok":
            raise ValueError(f"unexpected /api/health payload: {health!r}")

    return {
        "origin": origin,
        "sitemap_urls": locs,
        "json_ld_checked": json_ld_checked,
        "edge_ssr_checked": edge_ssr_checked,
        "health_checked": has_health_api,
    }


def verify_deployment(site_url, *, fetch=default_fetch, static_dir=None, attempts=25,
                      interval=5, timeout_budget=120):
    origin = normalize_site_url(site_url)
    if static_dir is not None and not Path(static_dir).is_dir():
        raise ValueError(f"missing static directory {static_dir}")
    if attempts < 1:
        raise ValueError("attempts must be >= 1")
    deadline = time.monotonic() + timeout_budget
    for attempt in range(attempts):
        if attempt and time.monotonic() >= deadline:
            raise RuntimeError(f"deployment check timed out for {origin}")
        try:
            return check_once(origin, fetch=fetch, static_dir=static_dir)
        except (OSError, ValueError) as err:
            if attempt + 1 == attempts or time.monotonic() + interval >= deadline:
                raise RuntimeError(f"deployment check failed for {origin}: {err}") from err
            time.sleep(interval)
    raise RuntimeError(f"deployment check exhausted retries for {origin}")


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Verify deployed edda-web sitemap URLs, canonicals, JSON-LD and discovery files.",
    )
    parser.add_argument("site_url", help="Deployment origin URL (e.g. https://worker.sub.workers.dev)")
    parser.add_argument("--static-dir", help="Optional local built static directory to compare bytes against")
    parser.add_argument("--attempts", type=int, default=25, help="Maximum probe attempts (default: 25)")
    args = parser.parse_args(argv)
    receipt = verify_deployment(args.site_url, static_dir=args.static_dir, attempts=args.attempts)
    print(
        f"OK: {receipt['origin']} — {len(receipt['sitemap_urls'])} sitemap URLs, "
        f"{receipt['json_ld_checked']} JSON-LD documents, "
        f"{len(receipt['edge_ssr_checked'])} Edge SSR routes, "
        f"health={'ok' if receipt['health_checked'] else 'n/a'}",
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

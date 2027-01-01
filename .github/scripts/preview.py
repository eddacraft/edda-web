"""Trusted default-branch Worker preview publisher."""

import base64
import http.client
import json
import os
import re
import stat
import sys
import time
import xml.etree.ElementTree as ET
from contextlib import closing
from hashlib import sha256
from html.parser import HTMLParser
from io import BytesIO
from pathlib import Path
from secrets import token_hex
from urllib.parse import urlsplit
from zipfile import ZipFile


REPO = "eddacraft/edda-web"
CI = ".github/workflows/ci.yml"
LIMIT = 16 * 1024 * 1024
STATIC_TYPES = {
    ".css": "text/css", ".html": "text/html; charset=utf-8", ".js": "text/javascript",
    ".json": "application/json", ".jsonld": "application/ld+json", ".txt": "text/plain",
    ".wasm": "application/wasm", ".xml": "application/xml",
}
RETARGET_SUFFIXES = {".html", ".json", ".jsonld", ".txt", ".xml"}
MODULES = {"worker.mjs": "application/javascript+module", "edda_app.wasm": "application/wasm"}
STATIC_JS = "/_edda/dom.min.js"


class Skip(Exception):
    """An ineligible event. It must never reach the preview environment."""


class _CanonicalParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.canonicals = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() != "link":
            return
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        if "canonical" in attr_map.get("rel", "").lower().split():
            self.canonicals.append(attr_map.get("href", ""))


def _extract_canonicals(html_bytes):
    parser = _CanonicalParser()
    parser.feed(html_bytes.decode("utf-8"))
    return parser.canonicals


def _route_to_static_key(route_path):
    if not route_path or route_path == "/":
        return "static/index.html"
    trimmed = route_path.lstrip("/")
    if trimmed.endswith(".html"):
        return f"static/{trimmed}"
    return f"static/{trimmed}/index.html"


def _parse_sitemap_locs(xml_bytes, expected_origin):
    lowered = xml_bytes.lower()
    if b"<!doctype" in lowered or b"<!entity" in lowered:
        raise ValueError("unexpected DTD in sitemap.xml")
    root = ET.fromstring(xml_bytes.decode("utf-8"))
    locs = []
    for elem in root.iter():
        if elem.tag == "loc" or elem.tag.endswith("}loc"):
            loc = (elem.text or "").strip()
            if not loc or not loc.startswith(expected_origin + "/"):
                raise ValueError(f"sitemap <loc> {loc!r} does not match {expected_origin!r}")
            locs.append(loc)
    if not locs:
        raise ValueError("empty sitemap.xml")
    return locs


def retarget_bundle(files, target_url):
    """Rewrite static discovery and canonical URLs to the actual preview origin."""
    target = target_url.rstrip("/")
    parsed_target = urlsplit(target)
    if parsed_target.scheme != "https" or not parsed_target.netloc or parsed_target.path:
        raise ValueError("invalid target preview origin")
    routes_raw = files.get("static/_edda/routes.json")
    if not routes_raw:
        return dict(files)
    manifest = json.loads(routes_raw.decode("utf-8"))
    declared = (manifest.get("origin") or "").rstrip("/")
    parsed_declared = urlsplit(declared)
    if (not declared or declared == target
            or parsed_declared.scheme not in {"http", "https"}
            or not parsed_declared.netloc or parsed_declared.path
            or parsed_declared.query or parsed_declared.fragment):
        return dict(files)

    old_bytes = declared.encode("utf-8")
    new_bytes = target.encode("utf-8")
    updated = dict(files)
    for path, content in files.items():
        if (path.startswith("static/") and path != "static/_edda/routes.json"
                and Path(path).suffix in RETARGET_SUFFIXES):
            updated[path] = content.replace(old_bytes, new_bytes)

    manifest["origin"] = target
    for entry in manifest.get("routes", []):
        if isinstance(entry, dict) and entry.get("html_file"):
            static_key = "static/" + entry["html_file"]
            if static_key in updated:
                entry["html_bytes"] = len(updated[static_key])
    updated["static/_edda/routes.json"] = (json.dumps(manifest, indent=2) + "\n").encode("utf-8")
    return updated


def eligible(event, github):
    if event["repository"]["full_name"] != REPO or event["repository"]["default_branch"] != "main":
        raise Skip("unrelated repository")
    run = event.get("workflow_run")
    if run:
        if (run["event"] != "pull_request" or run["path"] != CI
                or (run["head_repository"] or {}).get("full_name") != REPO):
            raise Skip("unrelated run or fork")
        if run["conclusion"] != "success" or len(run["pull_requests"]) != 1:
            raise Skip("CI did not pass for exactly one pull request")
        link = run["pull_requests"][0]
        number = link["number"]
    elif event.get("action") == "closed":
        number = event["pull_request"]["number"]
    else:
        raise Skip("unrelated event")

    if type(number) is not int or not 1 <= number <= 9_999_999_999:
        raise Skip("invalid pull request number")
    pr = github(f"/pulls/{number}")
    if (pr["base"]["ref"] != "main" or pr["base"]["repo"]["full_name"] != REPO
            or (pr["head"]["repo"] or {}).get("full_name") != REPO):
        raise Skip("expected a local PR to main")
    if not run:
        # Cleanup does not run PR code. Keep going even if the author has
        # lost write access or is no longer a trusted association.
        if pr["state"] != "closed":
            raise Skip("PR is no longer closed")
        return number, None

    if pr["author_association"] not in {"OWNER", "MEMBER", "COLLABORATOR"} or pr["user"]["type"] != "User":
        raise Skip("untrusted author")
    permission = github(f"/collaborators/{pr['user']['login']}/permission")
    if permission["permission"] not in {"admin", "write"}:
        raise Skip("author lacks trusted write access")

    if pr["state"] != "open" or pr["draft"]:
        raise Skip("PR is closed or in draft")
    sha = run["head_sha"]
    if (not re.fullmatch("[0-9a-f]{40}(?:[0-9a-f]{24})?", sha) or link["head"]["sha"] != sha
            or pr["head"]["sha"] != sha or pr["head"]["ref"] != run["head_branch"]):
        raise Skip("CI no longer matches the PR head")
    latest = github(f"/actions/runs/{run['id']}")
    if any(latest[key] != run[key] for key in ("head_sha", "run_attempt", "conclusion")):
        raise Skip("superseded CI attempt")
    definition = github(f"/contents/{CI}?ref={sha}")
    trusted = (Path(__file__).resolve().parents[2] / CI).read_bytes()
    if base64.b64decode(definition["content"]) != trusted:
        raise Skip("CI workflow differs from the trusted default branch")
    return number, sha


def artifact(run, github, download):
    name = f"preview-{run['head_sha']}-{run['run_attempt']}"
    items = github(f"/actions/runs/{run['id']}/artifacts?name={name}")["artifacts"]
    if len(items) != 1 or items[0]["expired"] or items[0]["name"] != name:
        raise ValueError("expected exactly one current preview artifact")
    item = items[0]
    data = download(f"/actions/artifacts/{item['id']}/zip")
    if item["digest"] != "sha256:" + sha256(data).hexdigest():
        raise ValueError("artifact digest mismatch")
    return read_bundle(data)


def read_bundle(data):
    """Never extract, import or run PR files. Only accept the showcase output."""
    files = {}
    with ZipFile(BytesIO(data)) as bundle:
        if len(bundle.infolist()) > 256 or sum(i.file_size for i in bundle.infolist()) > LIMIT:
            raise ValueError("oversized artifact")
        for info in bundle.infolist():
            name = info.filename
            if (name in files or name != info.orig_filename
                    or stat.S_IFMT(info.external_attr >> 16) not in (0, stat.S_IFREG)):
                raise ValueError("duplicate or irregular artifact entry")
            static = (re.fullmatch(r"static/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*", name)
                      and Path(name).suffix in STATIC_TYPES
                      and Path(name).name not in {"wrangler.json", "package.json"})
            if name not in MODULES and not static:
                raise ValueError("unexpected artifact entry")
            files[name] = bundle.read(info)
    for name in (*MODULES, "static/index.html", "static" + STATIC_JS):
        if not files.get(name):
            raise ValueError(f"missing {name}")
    return files


def prepare_upload(api, name, files):
    """Direct upload avoids a checkout, package manager or configuration from the PR."""
    script = f"/scripts/{name}"
    manifest = {}
    assets = {}
    for path, content in files.items():
        if path.startswith("static/"):
            mime = STATIC_TYPES[Path(path).suffix]
            # Cloudflare's manifest accepts at most 32 hex characters. Keep MIME types distinct.
            digest = sha256(mime.encode() + b"\0" + content).hexdigest()[:32]
            assets[digest] = (mime, base64.b64encode(content))
            manifest[path.removeprefix("static")] = {"hash": digest, "size": len(content)}
    session = api("POST", script + "/assets-upload-session", data={"manifest": manifest})
    completion = session["jwt"]
    for bucket in session["buckets"]:
        result = api("POST", "/assets/upload?base64=true", token=session["jwt"],
                     parts={key: assets[key] for key in bucket})
        completion = result.get("jwt")
    if not completion:
        raise ValueError("missing asset completion token")
    metadata = {
        "main_module": "worker.mjs", "compatibility_date": "2026-12-28",
        "bindings": [{"name": "ASSETS", "type": "assets"}],
        "assets": {
            "jwt": completion,
            "config": {"html_handling": "drop-trailing-slash", "run_worker_first": ["/api/*", "/status"]},
        },
    }
    parts = {path: (mime, files[path]) for path, mime in MODULES.items()}
    parts["metadata"] = ("application/json", json.dumps(metadata).encode())
    return parts


def cleanup(api, number, keep=None):
    removed = []
    prefix = f"edda-web-pr-{number}-"
    for worker in api("GET", "/scripts"):
        name = worker["id"]
        if name != keep and re.fullmatch(prefix + "[0-9a-f]{40}", name):
            api("DELETE", f"/scripts/{name}")
            removed.append(name)
    return removed


def probe(url, files, get, attempts=25):
    deadline = time.monotonic() + 120
    for attempt in range(attempts):
        if attempt and time.monotonic() >= deadline:
            raise RuntimeError("preview probe failed after propagation deadline")
        try:
            home = get(url + "/")
            if b"<html" not in home.lower() or home != files["static/index.html"]:
                raise ValueError("homepage differs from artifact")
            if get(url + STATIC_JS) != files["static" + STATIC_JS]:
                raise ValueError("static JS differs from artifact")
            if "static/sitemap.xml" in files:
                sitemap = get(url + "/sitemap.xml")
                if sitemap != files["static/sitemap.xml"]:
                    raise ValueError("sitemap.xml differs from artifact")
                for loc in _parse_sitemap_locs(sitemap, url):
                    page = home if loc == url + "/" else get(loc)
                    static_key = _route_to_static_key(urlsplit(loc).path)
                    if static_key in files and page != files[static_key]:
                        raise ValueError(f"{loc} differs from artifact")
                    if _extract_canonicals(page) != [loc]:
                        raise ValueError(f"canonical mismatch on {loc}")
            if "static/_edda/routes.json" in files:
                manifest = json.loads(get(url + "/_edda/routes.json"))
                if not isinstance(manifest, dict) or manifest.get("origin") != url:
                    raise ValueError("routes.json origin mismatch")
                for entry in manifest.get("routes", []):
                    if (isinstance(entry, dict) and entry.get("mode") == "EdgeSsr"
                            and entry.get("path", "").startswith("/")
                            and "{" not in entry["path"]):
                        ssr_url = url + entry["path"]
                        if _extract_canonicals(get(ssr_url)) != [ssr_url]:
                            raise ValueError(f"canonical mismatch on {ssr_url}")
            health = json.loads(get(url + "/api/health"))
            if not isinstance(health, dict) or health.get("status") != "ok":
                raise ValueError("unexpected /api/health")
            return
        except (OSError, ValueError, ET.ParseError) as error:
            if attempt + 1 == attempts or time.monotonic() + 5 >= deadline:
                raise RuntimeError("preview probe failed") from error
            time.sleep(5)


def multipart(parts):
    # Names and MIME types are trusted constants or hex hashes. Contents are opaque.
    boundary = token_hex(24)
    chunks = []
    for name, (mime, data) in parts.items():
        disposition = f'Content-Disposition: form-data; name="{name}"'
        if name != "metadata":
            disposition += f'; filename="{name}"'
        chunks.extend([f"--{boundary}\r\n{disposition}\r\nContent-Type: {mime}\r\n\r\n".encode(),
                       data, b"\r\n"])
    chunks.append(f"--{boundary}--\r\n".encode())
    return f"multipart/form-data; boundary={boundary}", b"".join(chunks)


def request(url, *, token=None, method="GET", artifact=False, data=None, parts=None):
    target = urlsplit(url)
    if target.scheme != "https" or not target.hostname:
        raise ValueError("expected HTTPS")
    headers = {"User-Agent": "edda-web-preview"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    body = None
    if parts is not None:
        headers["Content-Type"], body = multipart(parts)
    elif data is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(data).encode()
    path = target.path + ("?" + target.query if target.query else "")
    with closing(http.client.HTTPSConnection(target.hostname, timeout=15)) as connection:
        connection.request(method, path, body=body, headers=headers)
        response = connection.getresponse()
        if artifact and response.status == 302 and target.hostname == "api.github.com":
            return request(response.getheader("Location"))
        if not 200 <= response.status < 300:
            raise OSError(f"{target.hostname} returned HTTP {response.status}")
        content = response.read(LIMIT + 1)
        if len(content) > LIMIT:
            raise ValueError("oversized response")
        return content


def cloudflare(settings):
    account = settings.get("PREVIEW_ACCOUNT_ID", "")
    secret = settings.get("PREVIEW_API_TOKEN", "")
    subdomain = settings.get("PREVIEW_SUBDOMAIN", "")
    if (not secret or not re.fullmatch("[0-9a-f]{32}", account)
            or not re.fullmatch("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", subdomain)):
        raise ValueError("incomplete worker-previews configuration")

    def api(method, path, *, token=secret, **params):
        url = f"https://api.cloudflare.com/client/v4/accounts/{account}/workers{path}"
        response = request(url, token=token, method=method, **params)
        if method == "DELETE" and not response:
            return None
        result = json.loads(response)
        if result["success"] is not True:
            raise OSError(f"Cloudflare rejected {method} {path}")
        return result["result"]

    if api("GET", "/subdomain")["subdomain"] != subdomain:
        raise ValueError("unexpected workers.dev subdomain")
    return api, subdomain


def main(mode, settings):
    if settings.get("EDDA_PREVIEWS_ENABLED") != "true":
        raise Skip("previews disabled")
    event = json.loads(Path(settings["GITHUB_EVENT_PATH"]).read_bytes())

    def github(path, *, artifact=False):
        data = request(f"https://api.github.com/repos/{REPO}{path}",
                       token=settings["GITHUB_TOKEN"], artifact=artifact)
        return data if artifact else json.loads(data)

    number, sha = eligible(event, github)
    if mode == "inspect":
        with open(settings["GITHUB_OUTPUT"], "a") as out:
            print(f"number={number}", file=out)
        return
    if mode not in ("confirm", "apply"):
        raise ValueError("unsupported mode")
    if sha:
        files = artifact(event["workflow_run"], github, lambda path: github(path, artifact=True))
    if mode == "confirm":
        return

    api, subdomain = cloudflare(settings)
    eligible(event, github)
    if sha is None:
        removed = cleanup(api, number)
        with open(settings["GITHUB_STEP_SUMMARY"], "a") as summary:
            print(f"Cleaned up PR #{number}. Removed {len(removed)} Workers.", file=summary)
        return

    # Only the DNS label is shortened. Eligibility and artifacts use the full ID.
    name = f"edda-web-pr-{number}-{sha[:40]}"
    url = f"https://{name}.{subdomain}.workers.dev"
    files = retarget_bundle(files, url)
    parts = prepare_upload(api, name, files)
    eligible(event, github)
    api("PUT", f"/scripts/{name}", parts=parts)
    try:
        api("POST", f"/scripts/{name}/subdomain", data={"enabled": True, "previews_enabled": False})
        probe(url, files, request)
        eligible(event, github)
    except Exception:
        api("DELETE", f"/scripts/{name}")
        raise
    cleanup(api, number, keep=name)
    with open(settings["GITHUB_OUTPUT"], "a") as out:
        print(f"url={url}", file=out)
    with open(settings["GITHUB_STEP_SUMMARY"], "a") as summary:
        print(f"PR #{number} at `{sha}` passed homepage, sitemap, canonical, static JS and health probes. {url}",
              file=summary)


if __name__ == "__main__":
    try:
        main(sys.argv[1], os.environ)
    except Skip as reason:
        print(f"Preview skipped. {reason}")
        # A stale approval must not be recorded as a successful deployment.
        sys.exit(0 if sys.argv[1] == "inspect" else 1)

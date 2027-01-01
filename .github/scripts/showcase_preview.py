"""Publish the default-branch showcase build to the standing isolated preview Worker."""

import json
import os
import re
import sys
from pathlib import Path

import preview


DEFAULT_WORKER = "edda-web-preview"


def load_dist(dist_dir):
    """Read a local Cloudflare build directory into the allowlisted upload map."""
    root = Path(dist_dir)
    if not root.is_dir() or root.is_symlink():
        raise ValueError("expected a real build directory")
    files = {}
    for name in preview.MODULES:
        entry = root / name
        if entry.is_symlink() or not entry.is_file():
            raise ValueError(f"missing {name}")
        files[name] = entry.read_bytes()
    static_root = root / "static"
    if not static_root.is_dir() or static_root.is_symlink():
        raise ValueError("missing static directory")
    for entry in sorted(static_root.rglob("*")):
        if entry.is_symlink():
            raise ValueError("unexpected symlink in static output")
        if not entry.is_file():
            continue
        rel = entry.relative_to(root).as_posix()
        if rel == "static/_headers":
            continue
        if (not re.fullmatch(r"static/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*", rel)
                or entry.suffix not in preview.STATIC_TYPES
                or entry.name in {"wrangler.json", "package.json"}):
            raise ValueError(f"unexpected static entry {rel}")
        files[rel] = entry.read_bytes()
    if len(files) > 256 or sum(len(data) for data in files.values()) > preview.LIMIT:
        raise ValueError("oversized showcase bundle")
    for required in ("static/index.html", "static" + preview.STATIC_JS):
        if not files.get(required):
            raise ValueError(f"missing {required}")
    return files


def worker_name(settings):
    name = settings.get("SHOWCASE_WORKER_NAME", "") or DEFAULT_WORKER
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", name) or name.startswith("edda-web-pr-"):
        raise ValueError("invalid showcase Worker name")
    return name


def check_current_main(settings):
    if settings.get("GITHUB_REPOSITORY") != preview.REPO or settings.get("GITHUB_REF") != "refs/heads/main":
        raise preview.Skip("expected eddacraft/edda-web refs/heads/main")
    sha = settings.get("GITHUB_SHA", "")
    if not re.fullmatch(r"[0-9a-f]{40}(?:[0-9a-f]{24})?", sha):
        raise ValueError("invalid GITHUB_SHA")
    token = settings.get("GITHUB_TOKEN", "")
    if not token:
        raise ValueError("missing GITHUB_TOKEN")
    ref = json.loads(preview.request(
        f"https://api.github.com/repos/{preview.REPO}/git/ref/heads/main",
        token=token,
    ))
    if ref.get("object", {}).get("sha") != sha:
        raise preview.Skip("main advanced past this workflow run")
    return sha


def main(dist_dir, settings):
    if settings.get("EDDA_SHOWCASE_PREVIEW_ENABLED") != "true":
        raise preview.Skip("standing showcase preview disabled")
    sha = check_current_main(settings)
    name = worker_name(settings)
    files = load_dist(dist_dir)
    api, subdomain = preview.cloudflare(settings)
    check_current_main(settings)
    url = f"https://{name}.{subdomain}.workers.dev"
    files = preview.retarget_bundle(files, url)
    parts = preview.prepare_upload(api, name, files)
    check_current_main(settings)
    api("PUT", f"/scripts/{name}", parts=parts)
    api("POST", f"/scripts/{name}/subdomain", data={"enabled": True, "previews_enabled": False})
    # Do not delete the standing Worker if a post-deploy probe times out.
    preview.probe(url, files, preview.request)
    if "GITHUB_OUTPUT" in settings:
        with open(settings["GITHUB_OUTPUT"], "a") as out:
            print(f"url={url}", file=out)
    if "GITHUB_STEP_SUMMARY" in settings:
        with open(settings["GITHUB_STEP_SUMMARY"], "a") as summary:
            print(
                f"Showcase preview `{name}` at `{sha}` passed homepage, sitemap, canonical, "
                f"static JS and health probes. {url}",
                file=summary,
            )
    return url


if __name__ == "__main__":
    try:
        main(sys.argv[1], os.environ)
    except preview.Skip as reason:
        print(f"Showcase preview skipped. {reason}")
        sys.exit(0)

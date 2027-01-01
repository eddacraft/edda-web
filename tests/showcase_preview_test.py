"""Offline checks for the standing showcase preview publisher."""

import json
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / ".github/scripts"))
import preview
import showcase_preview


SHA = "c" * 64
ACCOUNT = {
    "PREVIEW_ACCOUNT_ID": "d" * 32,
    "PREVIEW_API_TOKEN": "token",
    "PREVIEW_SUBDOMAIN": "anvil-spikes",
}
BUNDLE = {
    "worker.mjs": b"export default {};",
    "edda_app.wasm": b"\x00asm\x01\x00\x00\x00",
    "static/index.html": (
        b'<html><head><link rel="canonical" href="https://eddacraft.ai/"></head><body>edda-web</body></html>'
    ),
    "static/playground/index.html": (
        b'<html><head><link rel="canonical" href="https://eddacraft.ai/playground"></head><body>islands</body></html>'
    ),
    "static/_edda/dom.min.js": b"// tier 1",
    "static/sitemap.xml": (
        b'<?xml version="1.0" encoding="UTF-8"?>'
        b'<urlset><url><loc>https://eddacraft.ai/</loc></url>'
        b'<url><loc>https://eddacraft.ai/playground</loc></url></urlset>'
    ),
    "static/_edda/routes.json": json.dumps({
        "origin": "https://eddacraft.ai",
        "routes": [
            {"path": "/", "mode": "Static", "html_file": "index.html", "html_bytes": 10},
            {"path": "/playground", "mode": "Static", "html_file": "playground/index.html", "html_bytes": 10},
            {"path": "/status", "mode": "EdgeSsr", "html_file": "", "html_bytes": 0},
        ],
    }).encode(),
    "static/_headers": b"/*\n  X-Frame-Options: DENY\n",
}


def write_dist(root, files=BUNDLE):
    dist = Path(root) / "dist"
    for rel, content in files.items():
        target = dist / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    return dist


class ShowcasePreview(unittest.TestCase):
    def settings(self, directory, **overrides):
        root = Path(directory)
        return {
            "EDDA_SHOWCASE_PREVIEW_ENABLED": "true",
            "GITHUB_REPOSITORY": "eddacraft/edda-web",
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_SHA": SHA,
            "GITHUB_TOKEN": "github",
            "GITHUB_OUTPUT": str(root / "out"),
            "GITHUB_STEP_SUMMARY": str(root / "summary"),
            **ACCOUNT,
            **overrides,
        }

    def test_disabled_flag_skips_before_network_or_filesystem(self):
        with TemporaryDirectory() as tmp, patch.object(preview, "request") as send:
            with self.assertRaisesRegex(preview.Skip, "disabled"):
                showcase_preview.main(
                    Path(tmp) / "missing",
                    self.settings(tmp, EDDA_SHOWCASE_PREVIEW_ENABLED="false"),
                )
            send.assert_not_called()

    def test_supported_commit_id_lengths(self):
        for length in (39, 40, 41, 63, 64, 65):
            sha = "e" * length
            with self.subTest(length=length), TemporaryDirectory() as tmp, patch.object(preview, "request") as send:
                send.return_value = json.dumps({"object": {"sha": sha}}).encode()
                cfg = self.settings(tmp, GITHUB_SHA=sha)
                if length in (40, 64):
                    self.assertEqual(showcase_preview.check_current_main(cfg), sha)
                else:
                    with self.assertRaisesRegex(ValueError, "GITHUB_SHA"):
                        showcase_preview.check_current_main(cfg)

    def test_load_dist_excludes_headers_and_rejects_symlinks_or_untrusted_files(self):
        with TemporaryDirectory() as tmp:
            dist = write_dist(tmp)
            loaded = showcase_preview.load_dist(dist)
            self.assertNotIn("static/_headers", loaded)
            self.assertIn("static/sitemap.xml", loaded)

            (dist / "static/wrangler.json").write_text("{}")
            with self.assertRaisesRegex(ValueError, "unexpected static entry"):
                showcase_preview.load_dist(dist)
            (dist / "static/wrangler.json").unlink()

            link = dist / "static/alias.html"
            link.symlink_to(dist / "static/index.html")
            with self.assertRaisesRegex(ValueError, "symlink"):
                showcase_preview.load_dist(dist)

    def test_worker_name_rejects_pr_prefix_and_invalid_labels(self):
        self.assertEqual(showcase_preview.worker_name({}), "edda-web-preview")
        for bad in ("edda-web-pr-1-" + "a" * 40, "edda-web-pr-test", "UPPER", "-leading", "a/b"):
            with self.subTest(name=bad), self.assertRaisesRegex(ValueError, "Worker name"):
                showcase_preview.worker_name({"SHOWCASE_WORKER_NAME": bad})

    def test_stale_main_commit_never_overwrites_newer_deployment(self):
        with TemporaryDirectory() as tmp, patch.object(preview, "request") as send:
            dist = write_dist(tmp)
            send.return_value = json.dumps({"object": {"sha": "f" * 64}}).encode()
            with self.assertRaisesRegex(preview.Skip, "advanced"):
                showcase_preview.main(dist, self.settings(tmp))
            self.assertEqual(send.call_count, 1)

    def test_publishes_retargeted_urls_and_probes_standing_worker_without_deleting_on_timeout(self):
        url = "https://edda-web-preview.anvil-spikes.workers.dev"
        retargeted = preview.retarget_bundle(
            {k: v for k, v in BUNDLE.items() if k != "static/_headers"},
            url,
        )
        responses = {
            url + "/": retargeted["static/index.html"],
            url + "/playground": retargeted["static/playground/index.html"],
            url + "/_edda/dom.min.js": retargeted["static/_edda/dom.min.js"],
            url + "/sitemap.xml": retargeted["static/sitemap.xml"],
            url + "/_edda/routes.json": retargeted["static/_edda/routes.json"],
            url + "/status": f'<html><head><link rel="canonical" href="{url}/status"></head></html>'.encode(),
            url + "/api/health": b'{"status":"ok"}',
        }
        mutations = []

        def send(endpoint, **params):
            if endpoint.startswith(url):
                self.assertEqual(params, {})
                return responses[endpoint]
            if endpoint.startswith("https://api.github.com/"):
                self.assertEqual(params["token"], "github")
                return json.dumps({"object": {"sha": SHA}}).encode()
            self.assertEqual(params["token"], "token")
            path = endpoint.split("/workers")[1]
            if params.get("method", "GET") != "GET":
                mutations.append((params["method"], path))
            result = {
                "/subdomain": {"subdomain": "anvil-spikes"},
                "/scripts/edda-web-preview/assets-upload-session": {"jwt": "done", "buckets": []},
            }
            return json.dumps({"success": True, "result": result.get(path)}).encode()

        with TemporaryDirectory() as tmp, patch.object(preview, "request", send):
            dist = write_dist(tmp)
            published = showcase_preview.main(dist, self.settings(tmp))
            self.assertEqual(published, url)
            self.assertEqual((Path(tmp) / "out").read_text(), f"url={url}\n")
            self.assertIn(url, (Path(tmp) / "summary").read_text())
            self.assertEqual(mutations, [
                ("POST", "/scripts/edda-web-preview/assets-upload-session"),
                ("PUT", "/scripts/edda-web-preview"),
                ("POST", "/scripts/edda-web-preview/subdomain"),
            ])

        with (TemporaryDirectory() as tmp,
              patch.object(showcase_preview, "check_current_main", return_value=SHA),
              patch.object(preview, "cloudflare", return_value=(MagicMock(return_value={"jwt": "done", "buckets": []}), "anvil-spikes")) as cf,
              patch.object(preview, "probe", side_effect=RuntimeError("probe failed"))):
            dist = write_dist(tmp)
            api = cf.return_value[0]
            with self.assertRaisesRegex(RuntimeError, "probe failed"):
                showcase_preview.main(dist, self.settings(tmp))
            for call in api.call_args_list:
                self.assertNotEqual(call.args[0], "DELETE")


if __name__ == "__main__":
    unittest.main()

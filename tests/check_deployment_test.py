"""Offline tests for scripts/check-deployment.py."""

import importlib.util
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch


SPEC = importlib.util.spec_from_file_location(
    "check_deployment",
    Path(__file__).resolve().parents[1] / "scripts/check-deployment.py",
)
check_deployment = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(check_deployment)


ORIGIN = "https://edda-web-preview.anvil-spikes.workers.dev"


def make_fixture(origin=ORIGIN):
    home_html = (
        "<!DOCTYPE html><html lang=\"en\"><head>"
        f"<link rel=\"canonical\" href=\"{origin}/\">"
        "<link rel=\"alternate\" type=\"application/ld+json\" href=\"/_edda/ld/index.jsonld\">"
        "</head><body><h1>edda-web</h1></body></html>"
    ).encode("utf-8")
    playground_html = (
        "<!DOCTYPE html><html lang=\"en\"><head>"
        f"<link rel=\"canonical\" href=\"{origin}/playground\">"
        "<link rel=\"alternate\" type=\"application/ld+json\" href=\"/_edda/ld/playground.jsonld\">"
        "</head><body><h1>Playground</h1></body></html>"
    ).encode("utf-8")
    status_html = (
        "<!DOCTYPE html><html lang=\"en\"><head>"
        f"<link rel=\"canonical\" href=\"{origin}/status\">"
        "</head><body><h1>Status</h1></body></html>"
    ).encode("utf-8")
    sitemap_xml = (
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
        "<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n"
        f"  <url><loc>{origin}/</loc><lastmod>2026-12-28</lastmod></url>\n"
        f"  <url><loc>{origin}/playground</loc><lastmod>2026-12-28</lastmod></url>\n"
        "</urlset>\n"
    ).encode("utf-8")
    robots_txt = f"User-agent: *\nAllow: /\n\nSitemap: {origin}/sitemap.xml\n".encode("utf-8")
    llms_txt = (
        "# eddacraft\n\n> Blood web framework\n\n## Pages & Interactive Surfaces\n\n"
        f"- [Home]({origin}/): Overview\n"
        f"- [Playground]({origin}/playground): Islands\n"
    ).encode("utf-8")
    llms_full_txt = (
        "# eddacraft — Full Documentation\n\n## Table of Contents\n\n"
        f"- [Playground]({origin}/playground) (Pages, 2026-12-28)\n\n---\n\n"
        f"## Playground\n\n- URL: {origin}/playground\n"
    ).encode("utf-8")
    routes_json = json.dumps({
        "framework": "edda-web",
        "version": "0.2.0-rc.1",
        "site_name": "eddacraft",
        "origin": origin,
        "routes": [
            {"path": "/", "mode": "Static", "html_file": "index.html"},
            {"path": "/playground", "mode": "Static", "html_file": "playground/index.html"},
            {"path": "/status", "mode": "EdgeSsr", "html_file": ""},
            {"path": "/api/health", "mode": "EdgeApi", "html_file": ""},
        ],
    }).encode("utf-8")
    openapi_json = json.dumps({
        "openapi": "3.1.0",
        "servers": [{"url": origin}],
        "paths": {"/api/health": {"get": {}}},
    }).encode("utf-8")
    home_ld = json.dumps({"@context": "https://schema.org", "url": f"{origin}/"}).encode("utf-8")
    playground_ld = json.dumps({"@context": "https://schema.org", "url": f"{origin}/playground"}).encode("utf-8")
    return {
        f"{origin}/": home_html,
        f"{origin}/playground": playground_html,
        f"{origin}/status": status_html,
        f"{origin}/sitemap.xml": sitemap_xml,
        f"{origin}/robots.txt": robots_txt,
        f"{origin}/llms.txt": llms_txt,
        f"{origin}/llms-full.txt": llms_full_txt,
        f"{origin}/_edda/routes.json": routes_json,
        f"{origin}/_edda/openapi.json": openapi_json,
        f"{origin}/_edda/ld/index.jsonld": home_ld,
        f"{origin}/_edda/ld/playground.jsonld": playground_ld,
        f"{origin}/_edda/dom.min.js": b"// tier1 runtime",
        f"{origin}/api/health": b'{"status":"ok"}',
    }


class CheckDeploymentTests(unittest.TestCase):
    def test_normalize_site_url_rejects_paths_queries_and_bad_schemes(self):
        self.assertEqual(check_deployment.normalize_site_url(ORIGIN + "/"), ORIGIN)
        self.assertEqual(check_deployment.normalize_site_url("http://127.0.0.1:4173"), "http://127.0.0.1:4173")
        for invalid in ("", "eddacraft.ai", "ftp://example.com", f"{ORIGIN}/docs",
                        f"{ORIGIN}?a=1", f"{ORIGIN}#top", f" {ORIGIN}"):
            with self.subTest(url=invalid), self.assertRaises(ValueError):
                check_deployment.normalize_site_url(invalid)

    def test_valid_deployment_passes_with_and_without_local_static_dir(self):
        responses = make_fixture()
        receipt = check_deployment.verify_deployment(ORIGIN, fetch=responses.__getitem__, attempts=1)
        self.assertEqual(receipt["origin"], ORIGIN)
        self.assertEqual(receipt["sitemap_urls"], [f"{ORIGIN}/", f"{ORIGIN}/playground"])
        self.assertEqual(receipt["json_ld_checked"], 2)
        self.assertEqual(receipt["edge_ssr_checked"], ["/status"])
        self.assertTrue(receipt["health_checked"])

        with TemporaryDirectory() as tmp:
            static_dir = Path(tmp)
            (static_dir / "playground").mkdir(parents=True)
            (static_dir / "_edda/ld").mkdir(parents=True)
            (static_dir / "index.html").write_bytes(responses[f"{ORIGIN}/"])
            (static_dir / "playground/index.html").write_bytes(responses[f"{ORIGIN}/playground"])
            (static_dir / "sitemap.xml").write_bytes(responses[f"{ORIGIN}/sitemap.xml"])
            (static_dir / "_edda/dom.min.js").write_bytes(responses[f"{ORIGIN}/_edda/dom.min.js"])
            checked = check_deployment.verify_deployment(
                ORIGIN,
                fetch=responses.__getitem__,
                static_dir=static_dir,
                attempts=1,
            )
            self.assertEqual(checked["origin"], ORIGIN)

    def test_rejects_stale_production_urls_in_sitemap_canonicals_jsonld_or_edge_status(self):
        base = make_fixture()

        stale_sitemap = dict(base)
        stale_sitemap[f"{ORIGIN}/sitemap.xml"] = (
            base[f"{ORIGIN}/sitemap.xml"].replace(ORIGIN.encode(), b"https://eddacraft.ai")
        )
        with self.assertRaisesRegex(RuntimeError, "sitemap <loc>"):
            check_deployment.verify_deployment(ORIGIN, fetch=stale_sitemap.__getitem__, attempts=1)

        stale_playground = dict(base)
        stale_playground[f"{ORIGIN}/playground"] = (
            base[f"{ORIGIN}/playground"].replace(ORIGIN.encode(), b"https://eddacraft.ai")
        )
        with self.assertRaisesRegex(RuntimeError, "declared canonical"):
            check_deployment.verify_deployment(ORIGIN, fetch=stale_playground.__getitem__, attempts=1)

        stale_status = dict(base)
        stale_status[f"{ORIGIN}/status"] = (
            base[f"{ORIGIN}/status"].replace(ORIGIN.encode(), b"https://eddacraft.ai")
        )
        with self.assertRaisesRegex(RuntimeError, "declared canonical"):
            check_deployment.verify_deployment(ORIGIN, fetch=stale_status.__getitem__, attempts=1)

        stale_jsonld = dict(base)
        stale_jsonld[f"{ORIGIN}/_edda/ld/playground.jsonld"] = (
            b'{"@context":"https://schema.org","url":"https://eddacraft.ai/playground"}'
        )
        with self.assertRaisesRegex(RuntimeError, "JSON-LD url"):
            check_deployment.verify_deployment(ORIGIN, fetch=stale_jsonld.__getitem__, attempts=1)

    def test_retries_transient_propagation_404_before_succeeding(self):
        responses = make_fixture()
        calls = [0]

        def flaky_fetch(url):
            calls[0] += 1
            if calls[0] <= 2:
                raise OSError(f"{url} returned HTTP 404")
            return responses[url]

        with patch.object(check_deployment.time, "sleep") as wait:
            receipt = check_deployment.verify_deployment(ORIGIN, fetch=flaky_fetch, attempts=5)
        self.assertEqual(wait.call_count, 2)
        self.assertEqual(len(receipt["sitemap_urls"]), 2)


if __name__ == "__main__":
    unittest.main()

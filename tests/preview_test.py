"""Offline checks for the trusted preview publisher. Run with python3 -I tests/preview_test.py."""

import base64
import json
import sys
import unittest
import warnings
from email.parser import BytesParser
from email.policy import default
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import MagicMock, patch
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / ".github/scripts"))
import preview

REPO = {"full_name": "eddacraft/edda-web", "default_branch": "main"}
SHA = "a" * 40 + "c" * 24
NAME = f"edda-web-pr-42-{SHA[:40]}"
GH_API = "https://api.github.com/repos/eddacraft/edda-web"
ACCOUNT = {
    "PREVIEW_ACCOUNT_ID": "a" * 32, "PREVIEW_API_TOKEN": "token", "PREVIEW_SUBDOMAIN": "test-dev",
}
FILES = {
    "worker.mjs": b"throw Error('only upload these bytes')",
    "edda_app.wasm": b"\x00asm\x01\x00\x00\x00",
    "static/index.html": b"<html>site</html>",
    "static/_edda/dom.min.js": b"// static content",
}


def archive(files):
    data = BytesIO()
    with ZipFile(data, "w") as bundle:
        for path, content in files.items():
            bundle.writestr(path, content)
    return data.getvalue()


class Eligibility(unittest.TestCase):
    def setUp(self):
        self.pr = {
            "number": 42, "state": "open", "draft": False,
            "head": {"repo": REPO, "ref": "proposal", "sha": SHA},
            "base": {"repo": REPO, "ref": "main"},
            "author_association": "MEMBER",
            "user": {"login": "author", "type": "User"},
        }
        self.run = {
            "id": 55, "run_attempt": 2, "event": "pull_request",
            "path": ".github/workflows/ci.yml", "conclusion": "success",
            "head_repository": REPO, "head_sha": SHA, "head_branch": "proposal",
            "pull_requests": [{"number": 42, "head": {"sha": SHA}}],
        }
        self.event = {"repository": REPO, "workflow_run": self.run}
        definition = (Path(__file__).resolve().parents[1] / ".github/workflows/ci.yml").read_bytes()
        self.api = {
            "/pulls/42": self.pr,
            "/collaborators/author/permission": {"permission": "write"},
            "/actions/runs/55": self.run.copy(),
            f"/contents/.github/workflows/ci.yml?ref={SHA}": {"content": base64.b64encode(definition).decode()},
        }

    def github(self, endpoint, **params):
        self.assertEqual(params["token"], "github")
        return json.dumps(self.api[endpoint.removeprefix(GH_API)])

    def test_only_successful_ci_for_current_head(self):
        self.assertEqual(preview.eligible(self.event, self.api.__getitem__), (42, SHA))
        self.pr["head"]["sha"] = SHA[:40] + "b" * 24
        with self.assertRaisesRegex(preview.Skip, "head"):
            preview.eligible(self.event, self.api.__getitem__)

    def test_supported_commit_id_lengths(self):
        for length in (39, 40, 41, 63, 64, 65):
            with self.subTest(length=length):
                sha = "a" * length
                self.run["head_sha"] = self.pr["head"]["sha"] = sha
                self.run["pull_requests"][0]["head"]["sha"] = sha
                self.api["/actions/runs/55"]["head_sha"] = sha
                path = "/contents/.github/workflows/ci.yml?ref="
                self.api[path + sha] = self.api[path + SHA]
                if length in (40, 64):
                    self.assertEqual(preview.eligible(self.event, self.api.__getitem__), (42, sha))
                else:
                    with self.assertRaises(preview.Skip):
                        preview.eligible(self.event, self.api.__getitem__)

    def test_unrelated_failed_or_ambiguous_runs_are_not_candidates(self):
        for key, value in (("event", "push"), ("conclusion", "failure"),
                           ("path", ".github/workflows/other.yml"),
                           ("head_repository", {"full_name": "other/fork"}),
                           ("pull_requests", []), ("pull_requests", self.run["pull_requests"] * 2)):
            with self.subTest(key=key), self.assertRaises(preview.Skip):
                event = dict(self.event, workflow_run={**self.run, key: value})
                preview.eligible(event, self.api.__getitem__)

    def test_open_non_draft_local_pr_from_a_trusted_writer_only(self):
        fork = {"repo": {"full_name": "other/fork"}}
        for key, value in (("state", "closed"), ("draft", True),
                           ("head", {**self.pr["head"], **fork}),
                           ("base", {**self.pr["base"], "ref": "other"}),
                           ("author_association", "CONTRIBUTOR"),
                           ("user", {"login": "author", "type": "Bot"})):
            with self.subTest(key=key), self.assertRaises(preview.Skip):
                api = {**self.api, "/pulls/42": {**self.pr, key: value}}
                preview.eligible(self.event, api.__getitem__)
        self.api["/collaborators/author/permission"]["permission"] = "read"
        with self.assertRaisesRegex(preview.Skip, "write"):
            preview.eligible(self.event, self.api.__getitem__)

    def test_superseded_attempt_or_modified_ci_cannot_publish(self):
        for key, value in (("run_attempt", 3), ("conclusion", None), ("head_sha", "b" * 40)):
            with self.subTest(key=key), self.assertRaisesRegex(preview.Skip, "attempt"):
                self.api["/actions/runs/55"] = {**self.run, key: value}
                preview.eligible(self.event, self.api.__getitem__)
        self.api["/actions/runs/55"] = self.run.copy()
        self.api[f"/contents/.github/workflows/ci.yml?ref={SHA}"]["content"] = b""
        with self.assertRaisesRegex(preview.Skip, "workflow"):
            preview.eligible(self.event, self.api.__getitem__)

    def test_closed_event_can_only_clean_up_a_still_closed_local_pr(self):
        event = {"repository": REPO, "pull_request": self.pr, "action": "closed"}
        self.pr["state"] = "closed"
        self.assertEqual(preview.eligible(event, self.api.__getitem__), (42, None))
        self.pr["state"] = "open"
        with self.assertRaisesRegex(preview.Skip, "closed"):
            preview.eligible(event, self.api.__getitem__)
        self.pr["state"] = "closed"
        self.pr["head"]["repo"] = {"full_name": "other/fork"}
        with self.assertRaisesRegex(preview.Skip, "local"):
            preview.eligible(event, self.api.__getitem__)

    def test_closed_event_cleans_up_after_author_loses_write_access(self):
        event = {"repository": REPO, "pull_request": self.pr, "action": "closed"}
        self.pr["state"] = "closed"
        self.pr["author_association"] = "NONE"
        self.api["/collaborators/author/permission"] = {"permission": "read"}
        self.assertEqual(preview.eligible(event, self.api.__getitem__), (42, None))

    def dispatch(self, directory, mode, settings):
        root = Path(directory)
        (root / "event").write_text(json.dumps(self.event))
        preview.main(mode, {"EDDA_PREVIEWS_ENABLED": "true", **settings,
                            "GITHUB_TOKEN": "github", "GITHUB_EVENT_PATH": root / "event",
                            "GITHUB_OUTPUT": root / "out", "GITHUB_STEP_SUMMARY": root / "summary"})

    def test_inspect_requests_no_credentials_and_apply_rechecks_eligibility(self):
        with TemporaryDirectory() as directory, patch.object(preview, "request", self.github):
            self.dispatch(directory, "inspect", {})
            self.assertEqual((Path(directory) / "out").read_text(), "number=42\n")
            self.pr["state"] = "closed"
            with self.assertRaisesRegex(preview.Skip, "closed"):
                self.dispatch(directory, "apply", ACCOUNT)

    def test_publish_exact_revision_and_report_only_after_anonymous_probes(self):
        responses = {"/": FILES["static/index.html"], "/_edda/dom.min.js": FILES["static/_edda/dom.min.js"],
                     "/api/health": b'{"status":"ok"}'}
        data = archive(FILES)
        self.api[f"/actions/runs/55/artifacts?name=preview-{SHA}-2"] = {"artifacts": [{
            "name": f"preview-{SHA}-2", "id": 99, "expired": False,
            "digest": "sha256:" + sha256(data).hexdigest(),
        }]}
        url = f"https://{NAME}.test-dev.workers.dev"
        mutations = []

        def send(endpoint, **params):
            if endpoint.startswith(url):
                self.assertEqual(params, {})
                return responses.pop(endpoint.removeprefix(url))
            if endpoint.startswith("https://api.github.com/"):
                self.assertEqual(params["token"], "github")
                if endpoint.endswith("/actions/artifacts/99/zip"):
                    return data
                return self.github(endpoint, **params)
            self.assertEqual(params["token"], "token")
            path = endpoint.split("/workers")[1]
            if path == f"/scripts/{NAME}/subdomain":
                self.assertEqual(params["data"], {"enabled": True, "previews_enabled": False})
            if params["method"] != "GET":
                mutations.append(path)
            result = {"/subdomain": {"subdomain": "test-dev"}, "/scripts": [],
                      f"/scripts/{NAME}/assets-upload-session": {"jwt": "done", "buckets": []}}
            return json.dumps({"success": True, "result": result.get(path)})

        with TemporaryDirectory() as directory, patch.object(preview, "request", send):
            self.dispatch(directory, "apply", ACCOUNT)
            summary = (Path(directory) / "summary").read_text()
            self.assertIn(url, summary)
            self.assertIn(SHA, summary)
            self.assertFalse(responses)
            self.assertEqual(mutations, [f"/scripts/{NAME}/assets-upload-session",
                                         f"/scripts/{NAME}", f"/scripts/{NAME}/subdomain"])

    def test_close_removes_only_this_pr_without_touching_an_artifact(self):
        self.event = {"repository": REPO, "action": "closed", "pull_request": self.pr}
        self.pr["state"] = "closed"
        removed = []

        def send(endpoint, **params):
            if endpoint.startswith("https://api.github.com/"):
                return self.github(endpoint, **params)
            path = endpoint.split("/workers")[1]
            if params["method"] == "DELETE":
                removed.append(path)
                return b""  # The Workers delete endpoint can return an empty body.
            self.assertEqual(params["method"], "GET")
            results = {"/subdomain": {"subdomain": "test-dev"}, "/scripts": [{"id": NAME}]}
            return json.dumps({"success": True, "result": results[path]})

        with TemporaryDirectory() as directory, patch.object(preview, "request", send):
            self.dispatch(directory, "apply", ACCOUNT)
            self.assertEqual(removed, [f"/scripts/{NAME}"])
            self.assertIn("#42", (Path(directory) / "summary").read_text())

    def test_failed_probes_remove_candidate_and_withhold_url(self):
        with (TemporaryDirectory() as directory, patch.object(preview, "request", self.github),
              patch.object(preview, "artifact", return_value=FILES),
              patch.object(preview, "cloudflare", return_value=(MagicMock(), "test-dev")) as client,
              patch.object(preview, "probe", side_effect=RuntimeError("probe failed"))):
            api = client.return_value[0]
            api.return_value = {"jwt": "done", "buckets": []}
            with self.assertRaisesRegex(RuntimeError, "probe failed"):
                self.dispatch(directory, "apply", ACCOUNT)
            api.assert_called_with("DELETE", f"/scripts/{NAME}")
            self.assertFalse((Path(directory) / "summary").exists())

    def test_explicit_opt_in_is_required_before_contacting_any_service(self):
        with TemporaryDirectory() as directory, patch.object(preview, "request") as send:
            with self.assertRaisesRegex(preview.Skip, "disabled"):
                self.dispatch(directory, "apply", {**ACCOUNT, "EDDA_PREVIEWS_ENABLED": "false"})
            send.assert_not_called()

    def test_confirmation_after_approval_uses_github_only_and_checks_the_bundle(self):
        with TemporaryDirectory() as directory, patch.object(preview, "request", self.github):
            self.api[f"/actions/runs/55/artifacts?name=preview-{SHA}-2"] = {"artifacts": []}
            with self.assertRaisesRegex(ValueError, "artifact"):
                self.dispatch(directory, "confirm", {})

    def test_head_change_during_asset_upload_stops_before_worker_publication(self):
        def cloudflare(method, path, **params):
            self.assertEqual((method, path), ("POST", f"/scripts/{NAME}/assets-upload-session"))
            self.pr["head"]["sha"] = SHA[:40] + "b" * 24
            return {"jwt": "done", "buckets": []}

        with (TemporaryDirectory() as directory, patch.object(preview, "request", self.github),
              patch.object(preview, "artifact", return_value=FILES),
              patch.object(preview, "cloudflare", return_value=(cloudflare, "test-dev"))):
            with self.assertRaisesRegex(preview.Skip, "head"):
                self.dispatch(directory, "apply", ACCOUNT)


class Artifact(unittest.TestCase):
    def setUp(self):
        self.data = archive(FILES)
        self.run = {"id": 55, "run_attempt": 2, "head_sha": SHA}
        self.item = {
            "name": f"preview-{SHA}-2", "id": 99, "expired": False,
            "digest": "sha256:" + sha256(self.data).hexdigest(),
        }

    def test_one_immutable_artifact_from_this_attempt_by_digest(self):
        def list_artifacts(path):
            self.assertEqual(path, f"/actions/runs/55/artifacts?name=preview-{SHA}-2")
            return {"artifacts": [self.item]}

        def download(path):
            self.assertEqual(path, "/actions/artifacts/99/zip")
            return self.data

        self.assertEqual(preview.artifact(self.run, list_artifacts, download), FILES)
        self.data += b"changed"
        with self.assertRaisesRegex(ValueError, "digest"):
            preview.artifact(self.run, list_artifacts, download)

    def test_missing_ambiguous_expired_and_other_attempts_never_download(self):
        for items in ([], [self.item, self.item], [dict(self.item, expired=True)],
                      [dict(self.item, name=f"preview-{SHA}-1")]):
            with self.subTest(count=len(items)), self.assertRaisesRegex(ValueError, "artifact"):
                preview.artifact(self.run, lambda _: {"artifacts": items}, self.fail)

    def test_rejects_non_bundle_files_and_missing_required_outputs(self):
        for wrong in ("../out", "wrangler.toml", "static/../../x.js", "/static/site.html",
                      "static/_headers", "static/.env", "static/wrangler.json"):
            with self.subTest(path=wrong), self.assertRaisesRegex(ValueError, "entry"):
                preview.read_bundle(archive({**FILES, wrong: b"untrusted"}))
        for missing in FILES:
            with self.subTest(missing=missing), self.assertRaisesRegex(ValueError, "missing"):
                preview.read_bundle(archive({k: v for k, v in FILES.items() if k != missing}))

    def test_rejects_duplicate_link_and_oversized_entries(self):
        link = ZipInfo("static/link.js")
        link.external_attr = 0o120777 << 16
        for file, data in (("worker.mjs", b"duplicate"), (link, b"elsewhere"),
                           ("static/large.js", b"x" * (16 * 1024 * 1024))):
            source = BytesIO(archive(FILES))
            with warnings.catch_warnings(), ZipFile(source, "a", ZIP_DEFLATED) as bundle:
                warnings.simplefilter("ignore", UserWarning)
                bundle.writestr(file, data)
            with self.subTest(path=file), self.assertRaisesRegex(ValueError, "artifact"):
                preview.read_bundle(source.getvalue())


class Upload(unittest.TestCase):
    def test_existing_assets_need_only_a_completion_token_and_two_modules(self):
        requests = []

        def api(method, path, **params):
            requests.append((method, path, params))
            if path.endswith("/assets-upload-session"):
                return {"jwt": "completion", "buckets": []}

        parts = preview.prepare_upload(api, NAME, FILES)
        self.assertEqual([(m, p) for m, p, _ in requests], [
            ("POST", f"/scripts/{NAME}/assets-upload-session"),
        ])
        manifest = requests[0][2]["data"]["manifest"]
        self.assertEqual(set(manifest), {"/index.html", "/_edda/dom.min.js"})
        self.assertEqual(manifest["/index.html"]["size"], len(FILES["static/index.html"]))
        self.assertEqual(set(parts), {"metadata", "worker.mjs", "edda_app.wasm"})
        self.assertEqual(parts["worker.mjs"], ("application/javascript+module", FILES["worker.mjs"]))
        self.assertEqual(parts["edda_app.wasm"], ("application/wasm", FILES["edda_app.wasm"]))
        self.assertEqual(json.loads(parts["metadata"][1]), {
            "main_module": "worker.mjs", "compatibility_date": "2026-12-28",
            "bindings": [{"name": "ASSETS", "type": "assets"}],
            "assets": {
                "jwt": "completion",
                "config": {"html_handling": "drop-trailing-slash", "run_worker_first": ["/api/*", "/status"]},
            },
        })

    def test_bucket_protocol_and_upload_credentials(self):
        assets = []

        def api(method, path, **params):
            if path.endswith("/assets-upload-session"):
                buckets = [[entry["hash"]] for entry in params["data"]["manifest"].values()]
                return {"jwt": "upload", "buckets": buckets}
            if path == "/assets/upload?base64=true":
                self.assertEqual(params["token"], "upload")
                (digest, (mime, content)), = params["parts"].items()
                self.assertRegex(digest, "^[0-9a-f]{32}$")
                assets.append((mime, base64.b64decode(content, validate=True)))
                return {} if len(assets) == 1 else {"jwt": "done"}

        parts = preview.prepare_upload(api, NAME, FILES)
        self.assertEqual(assets, [("text/html; charset=utf-8", FILES["static/index.html"]),
                                  ("text/javascript", FILES["static/_edda/dom.min.js"])])
        self.assertEqual(json.loads(parts["metadata"][1])["assets"]["jwt"], "done")

    def test_retarget_bundle_rewrites_declared_origin_across_discovery_and_canonical_tags(self):
        target = f"https://{NAME}.test-dev.workers.dev"
        bundle = {
            **FILES,
            "static/index.html": (
                b'<html><head><link rel="canonical" href="https://eddacraft.ai/"></head><body>home</body></html>'
            ),
            "static/playground/index.html": (
                b'<html><head><link rel="canonical" href="https://eddacraft.ai/playground"></head></html>'
            ),
            "static/sitemap.xml": (
                b'<?xml version="1.0" encoding="UTF-8"?>'
                b'<urlset><url><loc>https://eddacraft.ai/</loc></url>'
                b'<url><loc>https://eddacraft.ai/playground</loc></url></urlset>'
            ),
            "static/robots.txt": b"Sitemap: https://eddacraft.ai/sitemap.xml\n",
            "static/_edda/routes.json": json.dumps({
                "origin": "https://eddacraft.ai",
                "routes": [
                    {"path": "/", "mode": "Static", "html_file": "index.html", "html_bytes": 10},
                    {"path": "/playground", "mode": "Static", "html_file": "playground/index.html", "html_bytes": 10},
                    {"path": "/status", "mode": "EdgeSsr", "html_file": "", "html_bytes": 0},
                ],
            }).encode(),
        }
        retargeted = preview.retarget_bundle(bundle, target)
        self.assertIn(f'href="{target}/playground"'.encode(), retargeted["static/playground/index.html"])
        self.assertNotIn(b"https://eddacraft.ai", retargeted["static/sitemap.xml"])
        self.assertEqual(retargeted["static/robots.txt"], f"Sitemap: {target}/sitemap.xml\n".encode())
        manifest = json.loads(retargeted["static/_edda/routes.json"])
        self.assertEqual(manifest["origin"], target)
        self.assertEqual(manifest["routes"][1]["html_bytes"], len(retargeted["static/playground/index.html"]))

        responses = {
            target + "/": retargeted["static/index.html"],
            target + "/playground": retargeted["static/playground/index.html"],
            target + "/_edda/dom.min.js": retargeted["static/_edda/dom.min.js"],
            target + "/sitemap.xml": retargeted["static/sitemap.xml"],
            target + "/_edda/routes.json": retargeted["static/_edda/routes.json"],
            target + "/status": f'<html><head><link rel="canonical" href="{target}/status"></head></html>'.encode(),
            target + "/api/health": b'{"status":"ok"}',
        }
        preview.probe(target, retargeted, responses.__getitem__, attempts=1)

        bad_status = {
            **responses,
            target + "/status": b'<html><head><link rel="canonical" href="https://eddacraft.ai/status"></head></html>',
        }
        with self.assertRaisesRegex(RuntimeError, "probe"):
            preview.probe(target, retargeted, bad_status.__getitem__, attempts=1)


class Lifecycle(unittest.TestCase):
    def test_cleanup_removes_only_obsolete_names_for_this_pr(self):
        old = "edda-web-pr-42-" + "b" * 40
        workers = [old, NAME, NAME + "-other", NAME.replace("42-", "421-"), "eddacraft-web"]
        deleted = []

        def api(method, path):
            if method == "GET" and path == "/scripts":
                return [{"id": worker} for worker in workers]
            self.assertEqual(method, "DELETE")
            deleted.append(path)

        preview.cleanup(api, 42, keep=NAME)
        self.assertEqual(deleted, [f"/scripts/{old}"])
        workers.remove(old)
        deleted.clear()
        preview.cleanup(api, 42)
        self.assertEqual(deleted, [f"/scripts/{NAME}"])

    def test_no_retry_starts_after_the_propagation_deadline(self):
        clock = [0]
        starts = []

        def wait(seconds):
            clock[0] += seconds

        def slow_failure(_url):
            starts.append(clock[0])
            wait(6)
            raise OSError("404")

        with patch.object(preview.time, "monotonic", lambda: clock[0]), patch.object(preview.time, "sleep", wait):
            with self.assertRaisesRegex(RuntimeError, "probe"):
                preview.probe("https://preview.example.invalid", FILES, slow_failure)
        self.assertEqual(starts, list(range(0, 120, 11)))

    def test_probe_allows_a_minute_of_route_propagation(self):
        # Live qualification returned intermittent HTTP 404s for the first minute.
        responses = [OSError("404")] * 13 + [
            FILES["static/index.html"], FILES["static/_edda/dom.min.js"], b'{"status":"ok"}',
        ]
        with patch.object(preview.time, "sleep") as wait:
            preview.probe("https://preview.example.invalid", FILES, MagicMock(side_effect=responses))
        self.assertEqual(wait.call_count, 13)

    def test_anonymous_probes_require_current_html_static_bytes_and_healthy_json(self):
        url = "https://preview.example.invalid"
        responses = {
            url + "/": FILES["static/index.html"],
            url + "/_edda/dom.min.js": FILES["static/_edda/dom.min.js"],
            url + "/api/health": b'{"status":"ok"}',
        }
        preview.probe(url, FILES, responses.__getitem__, attempts=1)
        for path, response in (("/", b"<html>old</html>"), ("/_edda/dom.min.js", b"old"),
                               ("/api/health", b'{"status":"failed"}'),
                               ("/api/health", b"<html>"), ("/api/health", b"[]")):
            with self.subTest(path=path), self.assertRaisesRegex(RuntimeError, "probe"):
                bad = {**responses, url + path: response}
                preview.probe(url, FILES, bad.__getitem__, attempts=1)


class Transport(unittest.TestCase):
    def test_artifact_redirect_drops_token_and_probe_redirects_fail(self):
        response = MagicMock(status=302)
        response.getheader.return_value = "https://storage.example.invalid/bundle?signed=1"
        success = MagicMock(status=200)
        success.read.return_value = b"archive"
        with patch("http.client.HTTPSConnection") as connection:
            client = connection.return_value
            client.getresponse.side_effect = [response, success, response]
            self.assertEqual(preview.request("https://api.github.com/archive", token="gh",
                                             artifact=True), b"archive")
            first, second = client.request.call_args_list
            self.assertEqual(first.kwargs["headers"]["Authorization"], "Bearer gh")
            self.assertNotIn("Authorization", second.kwargs["headers"])
            with self.assertRaisesRegex(OSError, "302"):
                preview.request("https://preview.example.invalid/")
            self.assertEqual(client.request.call_count, 3)

    def test_worker_multipart_preserves_exact_binary_and_metadata(self):
        with patch("http.client.HTTPSConnection") as connection:
            client = connection.return_value
            client.getresponse.return_value.status = 200
            client.getresponse.return_value.read.return_value = b"{}"
            preview.request("https://api.cloudflare.com/scripts/test", token="cf", method="PUT",
                            parts={"metadata": ("application/json", b"{}"),
                                   "edda_app.wasm": ("application/wasm", b"\x00\xff\r\n")})
            args = client.request.call_args.kwargs
            mime = args["headers"]["Content-Type"]
            envelope = f"Content-Type: {mime}\r\n\r\n".encode() + args["body"]
            parts = list(BytesParser(policy=default).parsebytes(envelope).iter_parts())
            self.assertEqual([p.get_content_type() for p in parts], ["application/json", "application/wasm"])
            self.assertEqual(parts[1].get_filename(), "edda_app.wasm")
            self.assertEqual(parts[1].get_payload(decode=True), b"\x00\xff\r\n")


class Account(unittest.TestCase):
    def test_incomplete_settings_or_unexpected_account_never_write(self):
        with patch.object(preview, "request") as send:
            for key in ACCOUNT:
                with self.subTest(key=key), self.assertRaisesRegex(ValueError, "configuration"):
                    preview.cloudflare({**ACCOUNT, key: ""})
            send.assert_not_called()
            send.return_value = b'{"success":true,"result":{"subdomain":"other"}}'
            with self.assertRaisesRegex(ValueError, "subdomain"):
                preview.cloudflare(ACCOUNT)
            self.assertEqual(send.call_count, 1)
            self.assertEqual(send.call_args.kwargs["method"], "GET")
            self.assertEqual(send.call_args.args[0],
                             f"https://api.cloudflare.com/client/v4/accounts/{'a' * 32}/workers/subdomain")


if __name__ == "__main__":
    unittest.main()

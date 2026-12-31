#!/usr/bin/env python3
"""Offline checks for the staging and output boundaries of the blodbok handbook."""
import json
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
import unittest

builder = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/build-handbook.py"))
stage = builder["stage"]
verify = builder["verify"]
pages = builder["PAGES"]


class Handbook(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.docs = self.root / "docs"
        self.project = self.root / "project"
        self.project.mkdir()
        for source, _, _ in pages:
            page = self.docs / source
            page.parent.mkdir(parents=True, exist_ok=True)
            page.write_text("# Heading\n")

    def test_stage_only_the_reviewed_sources(self):
        (self.docs / "unpublished.md").write_text("# Unpublished")
        (self.docs / "attachment.txt").write_text("Attachment")
        (self.root / "README.md").write_text("# Source")
        (self.docs / "handbook.md").write_text(
            "# Handbook\n[Start](portable/first-page.md#start)\n[Repo](../README.md)\n"
            "```md\n[Example](no-such-file.md)\n```\n"
        )
        stage(self.root, self.project)
        docs = self.project / "docs"
        self.assertEqual(len(list(docs.iterdir())), len(pages))
        self.assertFalse((docs / "unpublished.md").exists())
        self.assertFalse((docs / "attachment.txt").exists())
        index = (docs / "index.md").read_text()
        self.assertIn("[Start](first-page.md#start)", index)
        self.assertIn("https://github.com/eddacraft/edda-web/blob/main/README.md", index)
        self.assertIn("[Example](no-such-file.md)", index)

    def test_no_accidental_metadata_publication(self):
        for opening in ["+++\ndraft = true\n+++", "---\ndraft: true\n---"]:
            with self.subTest(opening):
                (self.docs / "handbook.md").write_text(opening + "\n# Heading")
                with TemporaryDirectory() as tmp, self.assertRaisesRegex(ValueError, "frontmatter"):
                    stage(self.root, Path(tmp))

    def test_actual_checkout_stages_every_page(self):
        builder["stage"](builder["ROOT"], self.project)
        self.assertEqual(len(list((self.project / "docs").glob("*.md"))), len(pages))

    def test_unexpected_file_rejected_from_distribution(self):
        (self.project / "draft.txt").write_text("private fixture")
        with self.assertRaisesRegex(ValueError, "draft.txt"):
            builder["verify_distribution"](self.project)

    def test_reject_symlink(self):
        guide = self.docs / "handbook.md"
        guide.unlink()
        guide.symlink_to(self.docs / "api.md")
        with self.assertRaisesRegex(ValueError, "symlink"):
            stage(self.root, self.project)

    def test_bad_search_fragment_and_missing_page(self):
        rows = []
        for source, _, group in pages:
            file = Path(builder["filename"](source))
            route = "" if file.stem == "index" else file.stem + "/"
            page = self.project / route / "index.html"
            page.parent.mkdir(exist_ok=True)
            page.write_text('<h1 id="title">Title</h1>')
            rows.append([route, "Title", "", "", group])
        (self.project / "404.html").write_text("<h1>Missing</h1>")
        index = self.project / "assets/search.json"
        index.parent.mkdir()
        rows[0][0] = "#missing"
        index.write_text(json.dumps(rows))
        with self.assertRaisesRegex(ValueError, "Broken handbook link"):
            verify(self.project)
        index.write_text(json.dumps(rows[1:]))
        with self.assertRaisesRegex(ValueError, "Search does not cover"):
            verify(self.project)


if __name__ == "__main__":
    unittest.main()

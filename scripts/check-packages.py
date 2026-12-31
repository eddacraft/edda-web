#!/usr/bin/env python3
"""Check Blood's view of the shipped workspace, including its zero-capability packages."""
import json
from pathlib import Path
import re
import subprocess
import sys

version = subprocess.check_output(["./target/edda-web", "--version"], text=True).strip()
if not re.fullmatch(r"edda-web v\d+\.\d+\.\d+(-rc\.\d+)?", version):
    sys.exit(f"Unexpected version banner {version!r}")
version = version.removeprefix("edda-web v")
if f'    version: "{version}"' not in Path("package.blood").read_text().splitlines():
    sys.exit("The root package version differs from the CLI")

packages = [
    "edda_content", "edda_dom", "edda_edge", "edda_island", "edda_router", "edda_verify",
    "eddacraft_islands", "eddacraft_public",
]
fixtures = ["command_cohort", "storage_consumer"]
for name in packages + fixtures + ["edda_build", "edda_web"]:
    info = json.loads(subprocess.check_output(["blood", "pkg", "info", name, "--json"]))
    if not info["ok"] or info["source"]["kind"] != "workspace" or info["name"] != name:
        sys.exit(f"Missing workspace member {name}")
    if name not in fixtures and info["version"] != version:
        sys.exit(f"{name} version {info['version']} differs from CLI version {version}")
    if name in packages or name in fixtures:
        manifest = Path(info["source"]["path"], "package.blood").read_text()
        if info["caps"] or not re.search(r"^\s*test_caps:\s*\[\s*\]\s*$", manifest, re.MULTILINE):
            sys.exit(f"{name} must declare caps: [] and test_caps: []")
print(f"Checked {version} across the CLI and packages, including {len(packages + fixtures)} zero-cap members")

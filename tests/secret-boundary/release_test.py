"""ZJ-07. Isolated offline release tests with synthetic host metadata."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[2]
CLI = Path(sys.argv[1]).resolve()
SOURCE = ROOT / "tests/secret-boundary/site"
REV = sys.argv[2]
RECEIVER = hashlib.sha256(b"synthetic-native-receiver").hexdigest()
MARKER = "private-synthetic-marker"
COUNT = 0
# Computed independently of the CLI. A fixture change needs a new review.
HTML = "c5fb8f978cd147b1c04b3a9b40fe7fc510f6b297a6077e601a204d73138819f8"
CSP = "5abce34b861deef9d1f0247ecabbabccff4128bfb9ecca755a7fb611ee47b58a"


def run(*args, reason=None):
    global COUNT
    result = subprocess.run([CLI, *args], capture_output=True, timeout=10)
    if reason:
        expected = f"sign-in {reason}\n".encode()
        if result.returncode != 1 or result.stdout or result.stderr != expected:
            raise AssertionError(f"unexpected diagnostic for {reason}")
        COUNT += 1
    elif result.returncode or result.stderr:
        raise AssertionError("expected successful release check")
    return result.stdout


def repack(folder, changed=None):
    # Rebuild the archive for each mutation. Only locally constructed files
    # enter this test. Extract into a fresh directory on every invocation.
    files = {name: (SOURCE / name).read_bytes() for name in ("index.html", "csp.txt")}
    files.update(changed or {})
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode="w:gz") as archive:
        for name, data in files.items():
            if data is None:
                continue
            entry = tarfile.TarInfo(name)
            entry.size = len(data)
            archive.addfile(entry, io.BytesIO(data))
    stream.seek(0)
    with tarfile.open(fileobj=stream, mode="r:gz") as archive:
        archive.extractall(folder, filter="data")


def exercise(tmp):
    approval, host = tmp / "approval", tmp / "host"
    package = tmp / "unpacked"
    repack(package)
    report = run("secret-release-report", SOURCE, REV, RECEIVER)
    if run("secret-release-report", package, REV, RECEIVER) != report:
        raise AssertionError("nondeterministic report")
    data = json.loads(report)
    expected = {
        "schema": "edda-secret-release-v1", "route": "sign-in", "request": "GET /sign-in",
        "receiver": "POST /submit", "adapter": "native", "js": "none", "cache": "no-store",
        "revision": REV, "receiver_sha256": RECEIVER, "html_blake3": HTML, "csp_blake3": CSP,
    }
    pinned = (json.dumps(expected, separators=(",", ":")) + "\n").encode()
    if report != pinned:
        raise AssertionError("release report differs from independently approved fixture")
    approval.write_bytes(pinned)
    observed = (f"edda-host-v1\nrevision={REV}\nGET /sign-in\nPOST /submit\n"
                f"adapter=native\nreceiver_sha256={RECEIVER}\n"
                f"csp_blake3={CSP}\ncache=no-store\n")
    host.write_text(observed)

    def verify(folder=package, revision=REV, receiver=RECEIVER, reason=None):
        result = run("verify-secret-release", folder, revision, receiver, approval, host, reason=reason)
        if reason is None and result != b"sign-in package_verified\n":
            raise AssertionError("wrong success scope")

    verify()
    for extracted in sys.argv[3:]:
        verify(Path(extracted))
    for i, (change, code) in enumerate([
        ({"index.html": MARKER.encode()}, "secret_document"),
        ({"index.html": b"\xff"}, "secret_document"),
        ({"index.html": b"x" * 4097}, "secret_document"),
        ({"csp.txt": (SOURCE / "csp.txt").read_bytes().rstrip()}, "secret_policy"),
        ({"csp.txt": MARKER.encode()}, "secret_policy"),
        ({"csp.txt": None}, "secret_inventory"),
        ({"index.html": None}, "secret_inventory"),
        ({MARKER + ".js": b""}, "secret_inventory"),
    ]):
        folder = tmp / str(i)
        repack(folder, change)
        verify(folder, reason=code)
    (package / "index.html").unlink()
    (package / "index.html").symlink_to(SOURCE / "index.html")
    verify(reason="secret_inventory")
    (package / "index.html").unlink()
    (package / "index.html").write_bytes((SOURCE / "index.html").read_bytes())
    verify(revision="a" * 64 if REV != "a" * 64 else "b" * 64, reason="secret_approval")
    verify(receiver="0" * 64, reason="secret_approval")
    verify(revision=MARKER, reason="secret_identity")
    verify(receiver=MARKER, reason="secret_identity")
    for key in tuple(expected):
        approval.write_text(json.dumps({**data, key: MARKER}, separators=(",", ":")) + "\n")
        verify(reason="secret_approval")
    approval.write_bytes(report + b"\n")
    verify(reason="secret_approval")
    approval.unlink()
    verify(reason="secret_approval")
    approval.write_bytes(report)
    for old in (REV, "GET /sign-in", "POST", "/submit", "native", RECEIVER,
                data["csp_blake3"], "no-store"):
        host.write_text(observed.replace(old, MARKER))
        verify(reason="secret_host")
    host.unlink()
    verify(reason="secret_host")
    run("verify-secret-release", MARKER, reason="secret_usage")


with tempfile.TemporaryDirectory() as directory:
    exercise(Path(directory))
print(f"ZJ-07 passed with {COUNT} negative controls")

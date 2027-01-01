"""Loopback-only receiver for synthetic browser submissions."""
import secrets
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs

ROOT = Path(__file__).resolve().parent
SITE = ROOT / "site"
POLICY = (SITE / "csp.txt").read_text().strip()


class Receiver(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, body=b"", mime="text/plain"):
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Security-Policy", POLICY)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/sign-in":
            return self.reply(200, (SITE / "index.html").read_bytes(), "text/html")
        if self.path == "/favicon.ico":
            return self.reply(204)
        self.reply(404)

    def do_POST(self):
        size = int(self.headers.get("Content-Length", "0"))
        if (self.path != "/submit" or self.headers.get("Origin") != self.server.origin
                or self.headers.get_content_type() != "application/x-www-form-urlencoded"
                or not 0 < size <= 512):
            return self.reply(400)
        fields = parse_qs(self.rfile.read(size), keep_blank_values=True)
        accepted = fields == {b"credential": [self.server.expected]}
        self.server.outcomes.append(accepted)
        self.reply(200 if accepted else 403, b"Accepted" if accepted else b"Denied")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Receiver) as server:
        server.origin = f"http://127.0.0.1:{server.server_port}"
        server.expected = secrets.token_hex(20).encode() + b"+&=%"
        server.outcomes = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            subprocess.run(["node", ROOT / "browser.mjs", server.origin],
                           input=server.expected, check=True, timeout=45)
            if server.outcomes != [False, True]:
                raise RuntimeError("unexpected submission results")
        finally:
            server.shutdown()

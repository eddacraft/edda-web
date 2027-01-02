// Loopback test receiver. No credentials, sessions, persistence or external calls.
package main

import (
	"bufio"
	"crypto/sha256"
	"crypto/tls"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

func must[T any](v T, err error) T {
	if err != nil {
		panic("trial setup failed")
	}
	return v
}

func main() {
	// The driver supplies one synthetic value over stdin. EOF ends the process.
	in := bufio.NewScanner(os.Stdin)
	if !in.Scan() || len(in.Text()) < 32 {
		panic("missing marker")
	}
	marker := in.Text()
	html := string(must(os.ReadFile("site/index.html")))
	policy := must(os.ReadFile("site/csp.txt"))
	if fmt.Sprintf("%x", sha256.Sum256(policy)) != "7c2cb8c9da62915617d4b9983119039cdaa26b3f73cde2ae48923d755731b129" {
		panic("unexpected policy")
	}
	csp := strings.TrimSuffix(string(policy), "\n")
	primary := must(net.Listen("tcp4", "127.0.0.1:0"))
	sibling := must(net.Listen("tcp4", "127.0.0.1:0"))
	origin := "https://" + primary.Addr().String()
	if front := os.Getenv("ZJS_FRONT"); front != "" {
		origin = front
	}
	other := "https://" + sibling.Addr().String()
	if control := os.Getenv("ZJS_CONTROL"); control != "" {
		other = control
	}
	cert := must(tls.LoadX509KeyPair("cert.pem", "key.pem"))
	serve := func(l net.Listener, control bool) {
		handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			h := w.Header()
			h.Set("Content-Security-Policy", csp)
			h.Set("Cache-Control", "no-store")
			h.Set("Cross-Origin-Opener-Policy", "same-origin")
			h.Set("Referrer-Policy", "same-origin")
			h.Set("X-Content-Type-Options", "nosniff")
			h.Set("Content-Type", "text/plain; charset=utf-8")
			reply := func(status int, body string) {
				fmt.Fprintln(os.Stderr, status)
				w.WriteHeader(status)
				io.WriteString(w, body)
			}
			expected := origin
			if control {
				expected = other
			}
			if "https://"+r.Host != expected || r.TLS == nil {
				reply(400, "Invalid")
				return
			}
			if r.Method == "GET" && r.RequestURI == "/favicon.ico" {
				reply(204, "")
				return
			}
			if control {
				if r.Method != "GET" || r.RequestURI != "/control" {
					reply(404, "Missing")
					return
				}
				h.Set("Content-Security-Policy", "default-src 'none'; form-action "+origin+"; base-uri 'none'")
				h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
				h.Set("Content-Type", "text/html; charset=utf-8")
				reply(200, strings.Replace(html, "action=\"/submit\"", "action=\""+origin+"/submit\"", 1))
				return
			}
			if r.Method == "GET" && r.RequestURI == "/sign-in" {
				h.Set("Content-Type", "text/html; charset=utf-8")
				reply(200, html)
				return
			}
			if r.Method != "POST" || r.RequestURI != "/submit" {
				reply(404, "Missing")
				return
			}
			if len(r.Header.Values("Origin")) != 1 || r.Header.Get("Origin") != origin {
				reply(403, "Origin denied")
				return
			}
			if r.Header.Get("Content-Type") != "application/x-www-form-urlencoded" {
				reply(415, "Unsupported")
				return
			}
			if r.ContentLength < 1 || r.ContentLength > 512 {
				reply(413, "Size")
				return
			}
			body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 512))
			fields, parseErr := url.ParseQuery(string(body))
			if err != nil || parseErr != nil || len(fields) != 1 || len(fields["credential"]) != 1 {
				reply(400, "Invalid")
				return
			}
			if fields.Get("credential") != marker {
				reply(403, "Denied")
				return
			}
			reply(200, "Accepted")
		})
		server := http.Server{Handler: handler, ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second,
			TLSConfig: &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}}
		if server.ServeTLS(l, "", "") != nil {
			panic("listener stopped")
		}
	}
	exe := must(os.Executable())
	sum := sha256.Sum256(must(os.ReadFile(exe)))
	inventory := fmt.Sprintf("edda-host-v1\nrevision=%s\nGET /sign-in\nPOST /submit\nadapter=native\nreceiver_sha256=%x\ncsp_blake3=5abce34b861deef9d1f0247ecabbabccff4128bfb9ecca755a7fb611ee47b58a\ncache=no-store\n", os.Args[1], sum)
	if os.WriteFile("host", []byte(inventory), 0600) != nil {
		panic("inventory unavailable")
	}
	go serve(primary, false)
	go serve(sibling, true)
	fmt.Println("https://"+primary.Addr().String(), "https://"+sibling.Addr().String())
	in.Scan()
}

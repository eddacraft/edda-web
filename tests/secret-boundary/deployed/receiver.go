// Temporary staging only. No sessions, stored plaintext or external accounts.
package main

import (
	"bufio"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"
)

func must[T any](v T, e error) T {
	if e != nil {
		panic("setup failed")
	}
	return v
}

type account struct{ salt, hash []byte }

func derive(password string, salt []byte) []byte {
	return must(pbkdf2.Key(sha256.New, password, salt, 600000, 32))
}
func enrol(password string) account {
	salt := make([]byte, 16)
	must(rand.Read(salt))
	return account{salt, derive(password, salt)}
}

type obj = map[string]any

var exporter = http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func emit(kind string, record obj) bool {
	signal, scope := "Logs", "logRecords"
	if kind == "traces" {
		signal, scope = "Spans", "spans"
	}
	batch := obj{"resource" + signal: []obj{{"scope" + signal: []obj{{scope: []obj{record}}}}}}
	data := must(json.Marshal(batch))
	res, err := exporter.Post("http://127.0.0.1:14318/v1/"+kind, "application/json", strings.NewReader(string(data)))
	if err != nil {
		return false
	}
	defer res.Body.Close()
	return res.StatusCode == 200
}

func main() {
	in := bufio.NewScanner(os.Stdin)
	read := func() string {
		if !in.Scan() || len(in.Text()) < 20 {
			panic("missing configuration")
		}
		return in.Text()
	}
	host, gate, user := read(), read(), enrol(read())
	html := must(os.ReadFile("site/index.html"))
	csp := strings.TrimSpace(string(must(os.ReadFile("site/csp.txt"))))
	idPattern := regexp.MustCompile("^[0-9a-f]{32}$")
	serve := func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", csp)
		w.Header().Set("Cross-Origin-Opener-Policy", "same-origin")
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Type", "text/plain")
		cookie, err := r.Cookie("__Host-stage")
		if err != nil || r.Host != host || r.Header.Get("X-Forwarded-Proto") != "https" || subtle.ConstantTimeCompare([]byte(gate), []byte(cookie.Value)) != 1 {
			w.WriteHeader(404)
			return
		}
		if r.Method == "GET" && r.RequestURI == "/sign-in" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(html)
			return
		}
		id := r.Header.Get("X-Run-Id")
		if r.Method != "POST" || r.RequestURI != "/submit" || !idPattern.MatchString(id) {
			w.WriteHeader(404)
			return
		}
		start := time.Now().UnixNano()
		status, body := 403, "Origin denied"
		if len(r.Header.Values("Origin")) == 1 && r.Header.Get("Origin") == "https://"+host {
			status, body = 400, "Invalid"
			data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 512))
			fields, parse := url.ParseQuery(string(data))
			if r.Header.Get("Content-Type") == "application/x-www-form-urlencoded" && err == nil && parse == nil && len(fields) == 1 && len(fields["credential"]) == 1 {
				status, body = 403, "Denied"
				if subtle.ConstantTimeCompare(derive(fields.Get("credential"), user.salt), user.hash) == 1 {
					status, body = 200, "Accepted"
				}
			}
		}
		end := time.Now().UnixNano()
		line := fmt.Sprintf("%s %d", id, status)
		span := make([]byte, 8)
		must(rand.Read(span))
		spanID := hex.EncodeToString(span)
		if !emit("logs", obj{"timeUnixNano": fmt.Sprint(end), "traceId": id, "spanId": spanID, "body": obj{"stringValue": line}}) ||
			!emit("traces", obj{"traceId": id, "spanId": spanID, "name": "POST /submit", "kind": 2, "startTimeUnixNano": fmt.Sprint(start), "endTimeUnixNano": fmt.Sprint(end), "attributes": []obj{{"key": "http.response.status_code", "value": obj{"intValue": fmt.Sprint(status)}}}}) {
			w.WriteHeader(503)
			return
		}
		fmt.Println(line)
		w.WriteHeader(status)
		io.WriteString(w, body)
	}
	server := http.Server{Addr: "127.0.0.1:18419", Handler: http.HandlerFunc(serve), ReadTimeout: 6 * time.Second, WriteTimeout: 12 * time.Second}
	if server.ListenAndServe() != nil {
		panic("listener failed")
	}
}

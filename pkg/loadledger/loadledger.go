// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package loadledger counts what wavesrv sends in its first minutes, by what it was (an RPC answer, an event, a service
// call, an HTTP file) and to whom (the webview's tab and block routes, or a wsh process), and logs one summary when
// the window closes. The cockpit's webview held ~600 MB of JS within three minutes of launch on 2026-11-29 and no
// profiler reaches a release WKWebView, so this is how to see what it was handed.
package loadledger

import (
	"fmt"
	"log"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

// Window is how long after start the ledger counts.
const Window = 3 * time.Minute

// summaryRows is how many of the biggest entries the summary lists.
const summaryRows = 30

type key struct{ kind, to, name string }

type tally struct {
	count int
	bytes int64
}

var (
	start   = time.Now()
	mu      sync.Mutex
	entries = map[key]*tally{}
	details = map[key]*tally{} // rows that break one of entries' rows down; logged after it, not in the total
	seen    = map[string]bool{}
	closed  bool
	once    sync.Once
)

func init() {
	time.AfterFunc(Window, flush)
}

// RouteKind is the kind of an RPC route: "tab", "feblock", "proc", … (the part before the colon), "" for none.
func RouteKind(route string) string {
	kind, _, found := strings.Cut(route, ":")
	if !found {
		return route
	}
	return kind
}

// Add counts n bytes of kind (rpc, event, service, http) sent to `to` (a route kind) under name.
func Add(kind, to, name string, n int) {
	if time.Since(start) > Window {
		return
	}
	mu.Lock()
	defer mu.Unlock()
	if closed {
		return
	}
	count(entries, key{kind, to, name}, n)
}

// Open reports whether the ledger still counts, so a caller can skip measuring what it would only throw away.
func Open() bool {
	if time.Since(start) > Window {
		return false
	}
	mu.Lock()
	defer mu.Unlock()
	return !closed
}

// Detail counts n bytes of one kind of answer within `of`, an RPC command Add already counts (getagenttranscript by
// the read it asked for). The summary lists these after its rows and leaves them out of its total.
func Detail(of, name string, n int) {
	if time.Since(start) > Window {
		return
	}
	mu.Lock()
	defer mu.Unlock()
	if closed {
		return
	}
	count(details, key{kind: of, name: name}, n)
}

// Again records id under scope and reports whether the window already recorded it (a transcript read afresh a second
// time). False once the window has closed.
func Again(scope, id string) bool {
	if time.Since(start) > Window {
		return false
	}
	mu.Lock()
	defer mu.Unlock()
	if closed {
		return false
	}
	k := scope + "\x00" + id
	if seen[k] {
		return true
	}
	seen[k] = true
	return false
}

func count(m map[key]*tally, k key, n int) {
	t := m[k]
	if t == nil {
		t = &tally{}
		m[k] = t
	}
	t.count++
	t.bytes += int64(n)
}

func flush() {
	once.Do(func() {
		mu.Lock()
		closed = true
		lines := append(summary(entries, summaryRows), detailLines(details)...)
		seen = nil
		mu.Unlock()
		for _, ln := range lines {
			log.Print(ln)
		}
	})
}

// summary is the log lines for es: a total, then the biggest rows by bytes.
func summary(es map[key]*tally, rows int) []string {
	type row struct {
		k key
		t tally
	}
	all := make([]row, 0, len(es))
	var total int64
	var count int
	for k, t := range es {
		all = append(all, row{k, *t})
		total += t.bytes
		count += t.count
	}
	sort.Slice(all, func(i, j int) bool {
		if all[i].t.bytes != all[j].t.bytes {
			return all[i].t.bytes > all[j].t.bytes
		}
		return fmt.Sprint(all[i].k) < fmt.Sprint(all[j].k)
	})
	out := []string{fmt.Sprintf("launch load (first %s): %d sends, %.1f MB", Window, count, mb(total))}
	for i, r := range all {
		if i == rows {
			out = append(out, fmt.Sprintf("launch load: … %d more", len(all)-rows))
			break
		}
		to := r.k.to
		if to == "" {
			to = "-"
		}
		out = append(out, fmt.Sprintf("launch load: %-7s %-8s %-40s %5dx %8.2f MB", r.k.kind, to, r.k.name, r.t.count, mb(r.t.bytes)))
	}
	return out
}

// detailLines is the log lines for ds, by the command they break down, then biggest first; every row is listed.
func detailLines(ds map[key]*tally) []string {
	type row struct {
		k key
		t tally
	}
	all := make([]row, 0, len(ds))
	for k, t := range ds {
		all = append(all, row{k, *t})
	}
	sort.Slice(all, func(i, j int) bool {
		if all[i].k.kind != all[j].k.kind {
			return all[i].k.kind < all[j].k.kind
		}
		if all[i].t.bytes != all[j].t.bytes {
			return all[i].t.bytes > all[j].t.bytes
		}
		return all[i].k.name < all[j].k.name
	})
	out := make([]string, 0, len(all))
	for _, r := range all {
		out = append(out, fmt.Sprintf("launch load detail: %-20s %-34s %5dx %8.2f MB", r.k.kind, r.k.name, r.t.count, mb(r.t.bytes)))
	}
	return out
}

func mb(n int64) float64 { return float64(n) / (1 << 20) }

// HTTP counts the bytes each /wave/ request writes back, by its path (and a file's name), except /wave/service, which
// counts itself by service and method.
func HTTP(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if time.Since(start) > Window || !strings.HasPrefix(r.URL.Path, "/wave/") || r.URL.Path == "/wave/service" {
			next.ServeHTTP(w, r)
			return
		}
		cw := &countingWriter{ResponseWriter: w}
		next.ServeHTTP(cw, r)
		name := r.URL.Path
		if f := r.URL.Query().Get("name"); f != "" {
			name += "?name=" + f
		}
		Add("http", "", name, cw.n)
	})
}

type countingWriter struct {
	http.ResponseWriter
	n int
}

func (c *countingWriter) Write(b []byte) (int, error) {
	n, err := c.ResponseWriter.Write(b)
	c.n += n
	return n, err
}

// Flush passes a streaming handler's flush on, which the wrapper would otherwise hide.
func (c *countingWriter) Flush() {
	if f, ok := c.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

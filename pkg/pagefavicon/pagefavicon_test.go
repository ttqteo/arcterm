// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package pagefavicon

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const svgIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#7a5cff"/></svg>`

var icoIcon = []byte{0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0, 32, 0}

func TestCandidatesReadsIconLinksOnly(t *testing.T) {
	page := []byte(`<html><head>
		<link rel="stylesheet" href="/app.css">
		<LINK REL="Shortcut Icon" href='/fav.ico'>
		<link rel="mask-icon" href="/mask.svg" color="#000">
		<link href="/touch.png" rel="apple-touch-icon" sizes="180x180">
		<link rel="icon" type="image/png" sizes="32x32" href="/32.png">
	</head></html>`)
	got := Candidates(page)
	want := []Candidate{
		{Href: "/fav.ico"},
		{Href: "/touch.png", Sizes: "180x180", Touch: true},
		{Href: "/32.png", Type: "image/png", Sizes: "32x32"},
	}
	if len(got) != len(want) {
		t.Fatalf("Candidates = %+v, want %+v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("Candidates[%d] = %+v, want %+v", i, got[i], want[i])
		}
	}
}

func TestPickPrefersSVGThenSizeThenPlainOverTouch(t *testing.T) {
	cases := []struct {
		name  string
		cands []Candidate
		want  string
	}{
		{"svg wins", []Candidate{{Href: "/64.png", Sizes: "64x64"}, {Href: "/logo.svg"}}, "/logo.svg"},
		{"largest size", []Candidate{{Href: "/16.png", Sizes: "16x16"}, {Href: "/48.png", Sizes: "32x32 48x48"}}, "/48.png"},
		{"plain over a bigger touch icon", []Candidate{{Href: "/t.png", Sizes: "180x180", Touch: true}, {Href: "/f.ico"}}, "/f.ico"},
		{"a touch icon when it is all there is", []Candidate{{Href: "/t.png", Touch: true}}, "/t.png"},
	}
	for _, c := range cases {
		got, ok := Pick(c.cands)
		if !ok || got.Href != c.want {
			t.Errorf("%s: Pick = %q (ok %v), want %q", c.name, got.Href, ok, c.want)
		}
	}
	if _, ok := Pick(nil); ok {
		t.Error("Pick(nil) found an icon")
	}
}

// serve answers each path from the map; any other path gets the index page, as an SPA dev server does.
func serve(t *testing.T, routes map[string]func(w http.ResponseWriter)) string {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if h, ok := routes[r.URL.Path]; ok {
			h(w)
			return
		}
		w.Header().Set("Content-Type", "text/html")
		w.Write([]byte("<html><head><title>app</title></head><body>index</body></html>"))
	}))
	t.Cleanup(srv.Close)
	return srv.URL + "/"
}

func TestReadFindsTheLinkedSVG(t *testing.T) {
	u := serve(t, map[string]func(http.ResponseWriter){
		"/": func(w http.ResponseWriter) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write([]byte(`<html><head><link rel="icon" href="/brand.svg"></head></html>`))
		},
		// sent as plain text, as some dev servers do: the markup still says svg
		"/brand.svg": func(w http.ResponseWriter) {
			w.Header().Set("Content-Type", "text/plain")
			w.Write([]byte(svgIcon))
		},
	})
	got, err := Read(context.Background(), nil, u)
	if err != nil {
		t.Fatal(err)
	}
	want := "data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString([]byte(svgIcon))
	if got != want {
		t.Errorf("Read = %q, want %q", got, want)
	}
}

func TestReadFallsBackToFaviconIco(t *testing.T) {
	u := serve(t, map[string]func(http.ResponseWriter){
		"/favicon.ico": func(w http.ResponseWriter) {
			w.Header().Set("Content-Type", "image/vnd.microsoft.icon")
			w.Write(icoIcon)
		},
	})
	got, err := Read(context.Background(), nil, u)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(got, "data:image/vnd.microsoft.icon;base64,") {
		t.Errorf("Read = %q, want the favicon.ico as a data url", got)
	}
}

func TestReadIsEmptyWhenEveryPathIsTheIndexPage(t *testing.T) {
	u := serve(t, nil)
	got, err := Read(context.Background(), nil, u)
	if err != nil || got != "" {
		t.Errorf("Read = %q, %v; want no icon and no error", got, err)
	}
}

func TestReadSkipsAnIconOnAnotherOriginAndOneTooBig(t *testing.T) {
	big := make([]byte, MaxIconBytes+1)
	copy(big, []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'})
	u := serve(t, map[string]func(http.ResponseWriter){
		"/": func(w http.ResponseWriter) {
			w.Header().Set("Content-Type", "text/html")
			w.Write([]byte(`<link rel="icon" href="http://example.invalid/x.svg"><link rel="apple-touch-icon" href="/big.png">`))
		},
		"/big.png": func(w http.ResponseWriter) {
			w.Header().Set("Content-Type", "image/png")
			w.Write(big)
		},
	})
	got, err := Read(context.Background(), nil, u)
	if err != nil || got != "" {
		t.Errorf("Read = %q, %v; want no icon: the svg is on another origin and favicon.ico is the index page", got, err)
	}
}

func TestReadKeepsAnInlineDataIcon(t *testing.T) {
	inline := "data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString([]byte(svgIcon))
	u := serve(t, map[string]func(http.ResponseWriter){
		"/": func(w http.ResponseWriter) {
			w.Header().Set("Content-Type", "text/html")
			w.Write([]byte(`<link rel="icon" href="` + inline + `">`))
		},
	})
	got, err := Read(context.Background(), nil, u)
	if err != nil || got != inline {
		t.Errorf("Read = %q, %v; want the inline icon", got, err)
	}
}

func TestReadFailsOnAPageThatDoesNotAnswer(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	srv.Close()
	if _, err := Read(context.Background(), nil, srv.URL+"/"); err == nil {
		t.Error("Read of a closed port returned no error")
	}
}

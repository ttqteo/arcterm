// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package pagefavicon reads the favicon of a page a held service serves, for a pinned app's icon on the nav rail. The
// cockpit cannot read it itself: its page policy loads no image from 127.0.0.1, and the service sends no CORS header
// that would let it read the page's HTML. So wavesrv reads the page, finds its <link rel="icon">, and hands the icon
// back as a data: URL, which the policy allows. It reads only from the page's own origin.
package pagefavicon

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	// MaxPageBytes is how much of the page is read to find its <link> tags: they sit in the <head>.
	MaxPageBytes = 512 << 10
	// MaxIconBytes is the largest icon kept: it rides to the cockpit and into its localStorage as base64.
	MaxIconBytes = 128 << 10
	// Timeout bounds each request: a page that hangs leaves the rail's window icon in place.
	Timeout = 3 * time.Second
)

var (
	linkTagRe = regexp.MustCompile(`(?is)<link\b[^>]*>`)
	attrRe    = regexp.MustCompile(`(?is)([a-z][a-z0-9_:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`)
	sizeRe    = regexp.MustCompile(`(?i)^(\d+)x(\d+)$`)
)

// Candidate is one icon a page names.
type Candidate struct {
	Href  string
	Type  string
	Sizes string
	Touch bool // rel="apple-touch-icon": used only when the page names no plain icon
}

// Candidates lists the icons an HTML page names in <link rel="icon">, <link rel="shortcut icon"> and
// <link rel="apple-touch-icon">, in page order. A mask-icon is left out: it is a one-colour shape meant to be tinted.
func Candidates(page []byte) []Candidate {
	var out []Candidate
	for _, tag := range linkTagRe.FindAll(page, -1) {
		attrs := map[string]string{}
		for _, m := range attrRe.FindAllSubmatch(tag, -1) {
			name := strings.ToLower(string(m[1]))
			val := string(m[2]) + string(m[3]) + string(m[4])
			attrs[name] = strings.TrimSpace(val)
		}
		href := attrs["href"]
		if href == "" {
			continue
		}
		icon, touch := false, false
		for _, r := range strings.Fields(strings.ToLower(attrs["rel"])) {
			switch r {
			case "icon":
				icon = true
			case "apple-touch-icon", "apple-touch-icon-precomposed":
				touch = true
			}
		}
		if !icon && !touch {
			continue
		}
		out = append(out, Candidate{Href: href, Type: strings.ToLower(attrs["type"]), Sizes: strings.ToLower(attrs["sizes"]), Touch: !icon})
	}
	return out
}

// Pick chooses the icon to draw at 16 px: an SVG first (it scales), then the plain icon whose declared size is the
// largest (an undeclared size counts as 16), then a touch icon. Ok is false when there is none.
func Pick(cands []Candidate) (Candidate, bool) {
	best, bestScore, found := Candidate{}, -1, false
	for _, c := range cands {
		score := 0
		switch {
		case c.Type == "image/svg+xml" || strings.HasSuffix(strings.ToLower(hrefPath(c.Href)), ".svg"):
			score = 1_000_000
		case c.Sizes == "any":
			score = 900_000
		default:
			score = largestSize(c.Sizes)
		}
		if c.Touch {
			score -= 2_000_000
		}
		if !found || score > bestScore {
			best, bestScore, found = c, score, true
		}
	}
	return best, found
}

func hrefPath(href string) string {
	if u, err := url.Parse(href); err == nil {
		return u.Path
	}
	return href
}

func largestSize(sizes string) int {
	largest := 16
	for _, s := range strings.Fields(sizes) {
		if m := sizeRe.FindStringSubmatch(s); m != nil {
			if n, err := strconv.Atoi(m[1]); err == nil && n > largest {
				largest = n
			}
		}
	}
	return largest
}

// Read returns the page's favicon as a data: URL, or "" when the page names none and has no /favicon.ico. An error
// is a page that did not answer; the cockpit treats it like no icon and tries again the next time the app runs.
func Read(ctx context.Context, client *http.Client, pageURL string) (string, error) {
	base, err := url.Parse(pageURL)
	if err != nil || (base.Scheme != "http" && base.Scheme != "https") || base.Host == "" {
		return "", fmt.Errorf("not a page url: %q", pageURL)
	}
	if client == nil {
		client = &http.Client{Timeout: Timeout}
	}
	page, ctype, err := get(ctx, client, base.String(), MaxPageBytes)
	if err != nil {
		return "", err
	}
	var tries []string
	if isHTML(ctype, page) {
		if c, ok := Pick(Candidates(page)); ok {
			if strings.HasPrefix(strings.ToLower(c.Href), "data:image/") {
				if len(c.Href) <= MaxIconBytes*4/3+64 {
					return c.Href, nil
				}
			} else if u, err := base.Parse(c.Href); err == nil && sameOrigin(base, u) {
				tries = append(tries, u.String())
			}
		}
	}
	tries = append(tries, base.ResolveReference(&url.URL{Path: "/favicon.ico"}).String())
	for _, t := range tries {
		body, ctype, err := get(ctx, client, t, MaxIconBytes)
		if err != nil || len(body) == 0 || len(body) > MaxIconBytes {
			continue
		}
		if m := imageType(ctype, t, body); m != "" {
			return "data:" + m + ";base64," + base64.StdEncoding.EncodeToString(body), nil
		}
	}
	return "", nil
}

func sameOrigin(a, b *url.URL) bool {
	return strings.EqualFold(a.Scheme, b.Scheme) && strings.EqualFold(a.Host, b.Host)
}

// get reads at most limit+1 bytes, so a body past the limit reads as too big rather than cut.
func get(ctx context.Context, client *http.Client, u string, limit int) ([]byte, string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, "", err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return nil, "", fmt.Errorf("%s: status %d", u, resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, int64(limit)+1))
	if err != nil {
		return nil, "", err
	}
	return body, resp.Header.Get("Content-Type"), nil
}

func isHTML(ctype string, body []byte) bool {
	if m, _, err := mime.ParseMediaType(ctype); err == nil {
		return m == "text/html" || m == "application/xhtml+xml"
	}
	return strings.HasPrefix(http.DetectContentType(body), "text/html")
}

// imageType names the icon's media type, or "" when the body is not an image (a dev server that answers every path
// with its index page, say). An SVG is recognised by its markup, since servers send it as text or not at all.
func imageType(ctype, u string, body []byte) string {
	if m, _, err := mime.ParseMediaType(ctype); err == nil && strings.HasPrefix(m, "image/") {
		if m == "image/svg+xml" && !looksSVG(body) {
			return ""
		}
		return m
	}
	if looksSVG(body) {
		return "image/svg+xml"
	}
	sniffed := http.DetectContentType(body)
	if strings.HasPrefix(sniffed, "image/") {
		return sniffed
	}
	if strings.EqualFold(path.Ext(hrefPath(u)), ".ico") && bytes.HasPrefix(body, []byte{0, 0, 1, 0}) {
		return "image/x-icon"
	}
	return ""
}

func looksSVG(body []byte) bool {
	head := body
	if len(head) > 1024 {
		head = head[:1024]
	}
	return bytes.Contains(bytes.ToLower(head), []byte("<svg"))
}

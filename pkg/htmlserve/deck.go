// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package htmlserve

import (
	"crypto/rand"
	"encoding/hex"
	"io"
	"log"
	"net/http"
	"path/filepath"
	"strings"
)

// deckPage is the page a Marp deck (a markdown file with marp: true) previews in, one for each registered folder. It is
// no file on disk: a dot name is never served from one, so it hides none.
const deckPage = ".arc-deck.html"

const deckNonceBytes = 16

func isMarkdownName(name string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	return ext == ".md" || ext == ".markdown"
}

// deckCSP goes with the deck page in place of CSP. A deck is markdown with HTML in it, from any repo, and it previews as
// soon as it is opened, so nothing in a slide may run: only the page's own scripts do, by the nonce of this response.
// Styles, fonts and images load as an HTML preview's do.
func deckCSP(nonce string) string {
	return "default-src 'none'; " +
		"script-src 'nonce-" + nonce + "'; " +
		"style-src 'self' 'unsafe-inline' " + cdns + " https://fonts.googleapis.com; " +
		"font-src 'self' data: " + cdns + " https://fonts.gstatic.com; " +
		"img-src 'self' data: blob: https:; " +
		"media-src 'self' data: blob: https:; " +
		"connect-src 'none'; " +
		"object-src 'none'; " +
		"base-uri 'none'; " +
		"form-action 'none'"
}

func serveDeckPage(w http.ResponseWriter) {
	b := make([]byte, deckNonceBytes)
	if _, err := rand.Read(b); err != nil {
		log.Printf("htmlserve: making a deck page's nonce: %v", err)
		http.Error(w, "could not make the page", http.StatusInternalServerError)
		return
	}
	nonce := hex.EncodeToString(b)
	scripts := strings.ReplaceAll(deckScript+scrollScript+bridgeScript, "<script>", `<script nonce="`+nonce+`">`)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Security-Policy", deckCSP(nonce))
	if _, err := io.WriteString(w, deckHead+scripts); err != nil {
		log.Printf("htmlserve: sending a deck page: %v", err)
	}
}

// div.marpit is the element Marp scopes a deck's CSS under, so no rule of a deck reaches past it to the page.
const deckHead = `<!doctype html>
<meta charset="utf-8">
<title>Slides</title>
<style>
body { margin: 0; padding: 16px; }
body > div.marpit { max-width: 1100px; margin: 0 auto; }
body > div.marpit > * { display: block; width: 100%; height: auto; margin: 0 0 16px; border-radius: 4px; box-shadow: 0 0 0 1px rgba(128, 128, 128, .3); }
</style>
<div class="marpit"></div>
`

// deckScript takes the slides the app drew (frontend deckframe.tsx) in an arc-deck message: their markup, one string a
// slide, the deck's CSS, and Marp's own helper script (headings fitted to the slide), run once. The page stays loaded
// while the deck is edited and only the slides that changed are swapped, so the reader keeps their place and the other
// slides' images do not blink. The message carries the app's zoom too: on a Mac, Marp's script scales each slide itself
// (WebKit does not) by its svg's currentScale, which WebKit leaves at 1 in a zoomed webview, so the slides came out
// smaller than their boxes; the page answers with the app's zoom instead. A link in a slide would load over the page, so
// it goes to the app as arc-deck-link.
const deckScript = `<script>(function () {
  var p = window.parent;
  if (p === window) return;
  var nonce = document.currentScript.nonce;
  var box = document.querySelector("div.marpit");
  var css = document.head.appendChild(document.createElement("style"));
  var shown = [], helped = false, zoom = 1;
  Object.defineProperty(SVGSVGElement.prototype, "currentScale", { configurable: true, get: function () { return zoom; } });
  addEventListener("message", function (e) {
    var d = e.data;
    if (e.source !== p || !d || d.type !== "arc-deck" || !Array.isArray(d.slides)) return;
    if (d.zoom > 0) zoom = d.zoom;
    if (!helped && d.script) {
      helped = true;
      var s = document.createElement("script");
      s.nonce = nonce;
      s.textContent = d.script;
      document.head.appendChild(s);
    }
    if (css.textContent !== d.css) css.textContent = d.css;
    d.slides.forEach(function (html, i) {
      if (html === shown[i]) return;
      var t = document.createElement("div");
      t.innerHTML = html;
      var next = t.firstElementChild || t, old = box.children[i];
      if (old) box.replaceChild(next, old); else box.appendChild(next);
    });
    while (box.children.length > d.slides.length) box.lastElementChild.remove();
    shown = d.slides;
  });
  addEventListener("click", function (e) {
    var a = e.target instanceof Element ? e.target.closest("a") : null;
    var href = a && (a.getAttribute("href") || a.getAttribute("xlink:href"));
    if (!href || href.charAt(0) === "#") return;
    e.preventDefault();
    p.postMessage({ type: "arc-deck-link", href: href }, "*");
  });
})();</script>
`

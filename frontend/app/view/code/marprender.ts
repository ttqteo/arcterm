// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Draws a Marp deck with Marp's own package: the text of a markdown file to its slides' markup and their CSS. The package
// carries MathJax, KaTeX and highlight.js, so only a dynamic import() may reach this file (deckframe.tsx): a deck that
// is never opened costs nothing.

import { Marp } from "@marp-team/marp-core";
import helperScript from "@marp-team/marp-core/lib/browser.js?raw";

// `slides`: one string of markup a slide, so a page can swap the ones that changed. `script`: what Marp runs beside
// them (a heading fitted to its slide), the same for every deck
export type DrawnDeck = { slides: string[]; css: string; script: string };

// HTML in a deck is kept whole (figures as inline SVG, columns as divs). No script in it runs: the page it is shown in
// refuses every script but its own (pkg/htmlserve deckCSP)
const marp = new Marp({ html: true, script: false });

export function renderDeck(text: string): DrawnDeck {
    const { html, css } = marp.render(text, { htmlAsArray: true });
    return { slides: html, css, script: helperScript };
}

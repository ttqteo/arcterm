// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { renderDeck } from "./marprender";

const deck = (body: string, head = "") => `---\nmarp: true\n${head}---\n\n${body}`;

describe("renderDeck", () => {
    it("draws one string of markup for each slide", () => {
        const { slides } = renderDeck(deck("# One\n\n---\n\n# Two\n\n---\n\n# Three"));
        expect(slides).toHaveLength(3);
        expect(slides[1]).toMatch(/^<svg[^>]*viewBox="0 0 1280 720"/);
        expect(slides[1]).toContain("Two");
        expect(slides[1]).not.toContain("One");
    });
    it("carries the deck's own style, scoped to its slides", () => {
        const { css } = renderDeck(deck("# One", "style: |\n  h2 { background: #1F3A68; }\n"));
        expect(css).toContain("#1F3A68");
        expect(css).toContain("div.marpit");
    });
    it("keeps the HTML and the relative images a slide holds", () => {
        const { slides } = renderDeck(
            deck('<svg class="fig"></svg>\n\n<img src="assets/a.png" style="width:50%">\n\n![](b.png)')
        );
        expect(slides[0]).toContain('<svg class="fig">');
        expect(slides[0]).toContain('src="assets/a.png" style="width:50%"');
        expect(slides[0]).toContain('src="b.png"');
    });
    it("draws math with the engine the deck names", () => {
        expect(renderDeck(deck("$x^2$", "math: katex\n")).slides[0]).toContain('class="katex"');
    });
    it("leaves the helper script out of the slides, for the page to run once", () => {
        const { slides, css } = renderDeck(deck("# <!-- fit --> Big"));
        expect(slides.join("") + css).not.toContain("<script");
    });
    it("draws a deck afresh each time, with nothing left of the one before", () => {
        renderDeck(deck("# One", "style: |\n  h1 { color: rebeccapurple; }\n"));
        expect(renderDeck(deck("# Two")).css).not.toContain("rebeccapurple");
    });
});

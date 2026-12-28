// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { deckLink, isMarpDeck, isMarpDoc } from "./marpdeck";

describe("isMarpDeck", () => {
    it("is a document whose frontmatter says marp: true", () => {
        expect(isMarpDeck("---\nmarp: true\n---\n# One")).toBe(true);
        expect(isMarpDeck("---\r\ntheme: gaia\r\nmarp: true\r\n---\r\n# One")).toBe(true);
    });
    it("reads past comments, lists and a block of CSS", () => {
        expect(isMarpDeck("---\n# a note\ntags:\n- a\nstyle: |\n  section { top: 0 }\nmarp: true # on\n---\n")).toBe(
            true
        );
    });
    it("is not a document that turns it off or never names it", () => {
        expect(isMarpDeck("---\nmarp: false\n---\n# One")).toBe(false);
        expect(isMarpDeck("---\ntitle: marp\n---\n# One")).toBe(false);
        expect(isMarpDeck("# marp: true\n")).toBe(false);
        expect(isMarpDeck("")).toBe(false);
    });
    it("is not one that names it outside the top level of its frontmatter", () => {
        expect(isMarpDeck("---\nstyle: |\n  marp: true\n---\n")).toBe(false);
        expect(isMarpDeck("---\ntitle: x\n---\nmarp: true\n")).toBe(false);
        expect(isMarpDeck("---\nmarp: true\n\nno closing fence")).toBe(false);
    });
});

describe("deckLink", () => {
    const link = (href: unknown) => deckLink({ type: "arc-deck-link", href });
    it("is the web or mail address a slide's link names", () => {
        expect(link("https://marp.app")).toBe("https://marp.app");
        expect(link("mailto:a@b.c")).toBe("mailto:a@b.c");
    });
    it("is nothing for another address or another message", () => {
        expect(link("javascript:alert(1)")).toBeNull();
        expect(link("file:///c:/x")).toBeNull();
        expect(link("notes.md")).toBeNull();
        expect(link(3)).toBeNull();
        expect(deckLink({ type: "arc-html-scroll", href: "https://marp.app" })).toBeNull();
        expect(deckLink(null)).toBeNull();
    });
});

describe("isMarpDoc", () => {
    it("is a deck only in a markdown file", () => {
        const text = "---\nmarp: true\n---\n";
        expect(isMarpDoc("s2/slide.md", text)).toBe(true);
        expect(isMarpDoc("s2/slide.txt", text)).toBe(false);
    });
});

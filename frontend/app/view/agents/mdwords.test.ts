// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { defaultSchema } from "rehype-sanitize";
import { describe, expect, it } from "vitest";
import { mdParts } from "./mdparts";
import { markWords } from "./mdwords";

const mark = (before: string, after: string) => markWords(mdParts(before)[0], mdParts(after)[0]);

describe("a modified part's changed words", () => {
    it("strikes the old word and tints the new one", () => {
        expect(mark("The cat sat.", "The dog sat.")).toBe(
            'The <del cite="md-diff">cat</del><ins cite="md-diff">dog</ins> sat.'
        );
    });

    it("keeps the spaces around an inserted run outside it", () => {
        expect(mark("a b", "a new b")).toBe('a <ins cite="md-diff">new</ins> b');
    });

    it("marks a code span whole", () => {
        expect(mark("run `npm test` now", "run `npm ci` now")).toBe(
            'run <del cite="md-diff">`npm test`</del><ins cite="md-diff">`npm ci`</ins> now'
        );
    });

    it("leaves a changed link target unmarked", () => {
        expect(mark("see [x](a) here", "see [x](b) here")).toBe("see [x](b) here");
    });

    it("marks inside a heading, a list item and a table cell, never their markup", () => {
        expect(mark("## Old title", "## New title")).toBe(
            '## <del cite="md-diff">Old</del><ins cite="md-diff">New</ins> title'
        );
        expect(mark("- a\n  - b", "- a\n  - c")).toBe(
            '- a\n  - <del cite="md-diff">b</del><ins cite="md-diff">c</ins>'
        );
        expect(mark("| a | b |\n|---|---|\n| 1 | 2 |", "| a | b |\n|---|---|\n| 1 | 3 |")).toBe(
            '| a | b |\n|---|---|\n| 1 | <del cite="md-diff">2</del><ins cite="md-diff">3</ins> |'
        );
    });

    it("marks only the punctuation that came or went around an unchanged word", () => {
        expect(mark("Một ngày, ngày tốt.", "Một ngày ngày tốt.")).toBe('Một ngày<del cite="md-diff">,</del> ngày tốt.');
        expect(mark("commit 70967c11 here", "commit (70967c11; here")).toBe(
            'commit <ins cite="md-diff">(</ins>70967c11<ins cite="md-diff">;</ins> here'
        );
    });

    it("keeps punctuation inside a word part of it", () => {
        expect(mark("ship 1.19.21 now", "ship 1.19.22 now")).toBe(
            'ship <del cite="md-diff">1.19.21</del><ins cite="md-diff">1.19.22</ins> now'
        );
    });

    it("escapes an ampersand in a struck word", () => {
        expect(mark("Our R&D team.", "Our research team.")).toBe(
            'Our <del cite="md-diff">R&amp;D</del><ins cite="md-diff">research</ins> team.'
        );
    });

    it("leaves the author's own ~~strike~~ unmarked, so only its cite'd marks are tinted", () => {
        expect(mark("The cat sat, ~~late~~ as planned.", "The dog sat, ~~late~~ as planned.")).toBe(
            'The <del cite="md-diff">cat</del><ins cite="md-diff">dog</ins> sat, ~~late~~ as planned.'
        );
    });

    it("gives up where marks would break the part", () => {
        expect(mark("~~~\nold\n~~~", "~~~\nnew\n~~~")).toBeNull(); // a code block
        expect(mark("| a |\n|---|\n| 1 |", "| a |\n|---|\n| 1 |\n| 2 |")).toBeNull(); // a table's rows changed
        expect(mark("| a |\n|---|", "| a | b |\n|---|---|")).toBeNull(); // the delimiter row changed
        expect(mark("A paragraph.", "# A paragraph.")).toBeNull(); // the kinds differ
    });

    it("relies on rehype-sanitize keeping ins and del", () => {
        expect(defaultSchema.tagNames).toEqual(expect.arrayContaining(["ins", "del"]));
        expect(defaultSchema.attributes?.del).toContain("cite");
        expect(defaultSchema.attributes?.ins).toContain("cite");
    });
});

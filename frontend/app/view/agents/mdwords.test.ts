// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { defaultSchema } from "rehype-sanitize";
import { describe, expect, it } from "vitest";
import { mdParts } from "./mdparts";
import { markWords } from "./mdwords";

const mark = (before: string, after: string) => markWords(mdParts(before)[0], mdParts(after)[0]);

describe("a modified part's changed words", () => {
    it("strikes the old word and tints the new one", () => {
        expect(mark("The cat sat.", "The dog sat.")).toBe("The <del>cat</del><ins>dog</ins> sat.");
    });

    it("keeps the spaces around an inserted run outside it", () => {
        expect(mark("a b", "a new b")).toBe("a <ins>new</ins> b");
    });

    it("marks a code span whole", () => {
        expect(mark("run `npm test` now", "run `npm ci` now")).toBe("run <del>`npm test`</del><ins>`npm ci`</ins> now");
    });

    it("leaves a changed link target unmarked", () => {
        expect(mark("see [x](a) here", "see [x](b) here")).toBe("see [x](b) here");
    });

    it("marks inside a heading, a list item and a table cell, never their markup", () => {
        expect(mark("## Old title", "## New title")).toBe("## <del>Old</del><ins>New</ins> title");
        expect(mark("- a\n  - b", "- a\n  - c")).toBe("- a\n  - <del>b</del><ins>c</ins>");
        expect(mark("| a | b |\n|---|---|\n| 1 | 2 |", "| a | b |\n|---|---|\n| 1 | 3 |")).toBe(
            "| a | b |\n|---|---|\n| 1 | <del>2</del><ins>3</ins> |"
        );
    });

    it("escapes an ampersand in a struck word", () => {
        expect(mark("Our R&D team.", "Our research team.")).toBe("Our <del>R&amp;D</del><ins>research</ins> team.");
    });

    it("gives up where marks would break the part", () => {
        expect(mark("~~~\nold\n~~~", "~~~\nnew\n~~~")).toBeNull(); // a code block
        expect(mark("| a |\n|---|\n| 1 |", "| a |\n|---|\n| 1 |\n| 2 |")).toBeNull(); // a table's rows changed
        expect(mark("| a |\n|---|", "| a | b |\n|---|---|")).toBeNull(); // the delimiter row changed
        expect(mark("A paragraph.", "# A paragraph.")).toBeNull(); // the kinds differ
    });

    it("relies on rehype-sanitize keeping ins and del", () => {
        expect(defaultSchema.tagNames).toEqual(expect.arrayContaining(["ins", "del"]));
    });
});

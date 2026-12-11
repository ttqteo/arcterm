import { describe, expect, it } from "vitest";
import { quoteFace, quoteSpans } from "./quotespans";

describe("quoteSpans", () => {
    it("finds a quote block, from its first `>` to the end of its last line", () => {
        const text = "> a\n> b\n\nwhy?";
        expect(quoteSpans(text)).toEqual([{ start: 0, end: 7 }]);
        expect(text.slice(0, 7)).toBe("> a\n> b");
    });

    it("keeps a bare `>` line (a blank line inside the passage) in its block", () => {
        expect(quoteSpans("> a\n>\n> b")).toEqual([{ start: 0, end: 9 }]);
    });

    it("finds each block apart, in order, with the text between them left out", () => {
        const text = "> one\n\nfirst?\n\n> two\n> more\n\nsecond?";
        const spans = quoteSpans(text);
        expect(spans.map((s) => text.slice(s.start, s.end))).toEqual(["> one", "> two\n> more"]);
    });

    it("leaves the location line a file quote starts with out of the block", () => {
        const text = "src/a.ts:3-4\n> x\n> y\n\n";
        expect(quoteSpans(text).map((s) => text.slice(s.start, s.end))).toEqual(["> x\n> y"]);
    });

    it("ignores a `>` that does not start its line, and a block of bare `>` only", () => {
        expect(quoteSpans("a > b")).toEqual([]);
        expect(quoteSpans(">\n>")).toEqual([]);
    });

    it("ignores `>` lines inside a fenced block, and in an unclosed one", () => {
        expect(quoteSpans("```\n> not a quote\n```\n> quote")).toEqual([{ start: 22, end: 29 }]);
        expect(quoteSpans("```sh\n> out.txt")).toEqual([]);
    });

    it("keeps a block the caret is in or at the end of as text: it is still being typed", () => {
        const text = "> a\n> b\n\nq";
        expect(quoteSpans(text, 5)).toEqual([]);
        expect(quoteSpans(text, 7)).toEqual([]);
        expect(quoteSpans(text, 0)).toEqual([{ start: 0, end: 7 }]);
        expect(quoteSpans(text, 9)).toEqual([{ start: 0, end: 7 }]);
    });

    it("reads Windows line ends as a line's end, the last `\\r` left out of the block", () => {
        expect(quoteSpans("> a\r\n> b\r\nq")).toEqual([{ start: 0, end: 8 }]);
    });
});

describe("quoteFace", () => {
    it("shows the first two lines with words in it, how many lines the quote has, and how many it leaves out", () => {
        expect(quoteFace("> \n> first words\n>\n> more\n> and more")).toEqual({
            shown: ["first words", "more"],
            lines: 5,
            more: 1,
        });
    });

    it("leaves out the worded lines past two, not the blank ones", () => {
        // the passage of a Reply: four worded lines with blank `>` lines between them
        expect(quoteFace("> a\n> b\n>\n> c\n>\n> d")).toEqual({ shown: ["a", "b"], lines: 6, more: 2 });
    });

    it("shows the one line of a one-line quote, and both lines of a two-line one", () => {
        expect(quoteFace("> only")).toEqual({ shown: ["only"], lines: 1, more: 0 });
        expect(quoteFace("> a\n> b")).toEqual({ shown: ["a", "b"], lines: 2, more: 0 });
    });

    it("counts a blank `>` line in the quote's lines though it shows none, and leaves nothing out", () => {
        expect(quoteFace("> a\n>\n> b")).toEqual({ shown: ["a", "b"], lines: 3, more: 0 });
    });

    it("squashes runs of whitespace and drops a nested `>`", () => {
        expect(quoteFace(">  > deep    quote")).toEqual({ shown: ["deep quote"], lines: 1, more: 0 });
    });

    it("shows nothing for a quote with no words in it", () => {
        expect(quoteFace(">\n>")).toEqual({ shown: [], lines: 2, more: 0 });
    });
});

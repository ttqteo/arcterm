// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { MAX_SENTENCE, sentenceAround } from "./chatwordadd";

// the sentence around `needle`'s first occurrence in `text`
function around(text: string, needle: string): string {
    const at = text.indexOf(needle);
    if (at < 0) {
        throw new Error(`no "${needle}" in the text`);
    }
    return sentenceAround(text, at, at + needle.length);
}

describe("sentenceAround", () => {
    const para = "The build failed. The zig folder was not on PATH. I added it, and the build passes now.";

    it("is the sentence that holds the selection, not the whole text", () => {
        expect(around(para, "zig")).toBe("The zig folder was not on PATH.");
        expect(around(para, "failed")).toBe("The build failed.");
        expect(around(para, "passes")).toBe("I added it, and the build passes now.");
    });
    it("takes a text with no full stop as one sentence", () => {
        expect(around("a flaky test with no ending", "flaky")).toBe("a flaky test with no ending");
    });
    it("ends a sentence at ?, ! and …, and a selection that ends in the stop keeps it", () => {
        const t = "Is the test flaky? Yes! It fails once in ten runs… Then it passes.";
        expect(around(t, "flaky")).toBe("Is the test flaky?");
        expect(around(t, "Yes")).toBe("Yes!");
        expect(around(t, "once")).toBe("It fails once in ten runs…");
        const whole = "Yes!";
        expect(sentenceAround(t, t.indexOf(whole), t.indexOf(whole) + whole.length)).toBe("Yes!");
    });
    it("ends a sentence at a line break", () => {
        expect(around("first line\nsecond flaky line\nthird line", "flaky")).toBe("second flaky line");
        expect(around("npm run test\nnpm run build", "build")).toBe("npm run build");
    });
    it("does not end a sentence at a decimal, a file name or an abbreviation", () => {
        expect(around("It took 3.5 seconds to settle. Done.", "settle")).toBe("It took 3.5 seconds to settle.");
        expect(around("Open server.go and read it. Then stop.", "read")).toBe("Open server.go and read it.");
        expect(around("Use a cache, e.g. Redis, for hot keys. Next.", "Redis")).toBe(
            "Use a cache, e.g. Redis, for hot keys."
        );
        expect(around("Ask Dr. Lee about it. Then wait.", "Lee")).toBe("Ask Dr. Lee about it.");
    });
    it("keeps a closing quote or bracket with the sentence it closes", () => {
        const t = 'He said "it is flaky." Then he left (quietly). Done.';
        expect(around(t, "flaky")).toBe('He said "it is flaky."');
        expect(around(t, "quietly")).toBe("Then he left (quietly).");
    });
    it("joins the sentences a selection runs across", () => {
        expect(around(para, "failed. The zig")).toBe("The build failed. The zig folder was not on PATH.");
    });
    it("makes a run of spaces and tabs one space", () => {
        expect(around("It   is \t flaky   today.  Fine.", "flaky")).toBe("It is flaky today.");
    });
    it("is empty for an empty text or a selection outside it", () => {
        expect(sentenceAround("", 0, 0)).toBe("");
        expect(sentenceAround("   ", 1, 2)).toBe("");
        expect(sentenceAround("flaky", 9, 12)).toBe("");
    });
    it("tolerates a reversed selection", () => {
        expect(sentenceAround(para, para.indexOf("zig") + 3, para.indexOf("zig"))).toBe(
            "The zig folder was not on PATH."
        );
    });
    it("cuts a sentence longer than MAX_SENTENCE to a window around the selection, at word edges, with … on each cut side", () => {
        const left = "alpha ".repeat(120).trim();
        const right = "omega ".repeat(120).trim();
        const t = `${left} flaky ${right}.`;
        const got = sentenceAround(t, t.indexOf("flaky"), t.indexOf("flaky") + 5);
        expect(got.length).toBeLessThanOrEqual(MAX_SENTENCE + 2);
        expect(got).toContain("flaky");
        expect(got.startsWith("…")).toBe(true);
        expect(got.endsWith("…")).toBe(true);
        // no word is cut in half
        expect(
            got
                .replace(/…/g, "")
                .trim()
                .split(" ")
                .every((w) => w === "alpha" || w === "flaky" || w === "omega")
        ).toBe(true);
    });
    it("leaves a sentence of MAX_SENTENCE characters or fewer whole", () => {
        const short = `${"word ".repeat(58)}flaky.`;
        expect(short.length).toBe(296);
        expect(around(short, "flaky")).toBe(short);
        // exactly MAX_SENTENCE characters
        const edge = `${"word ".repeat(58)}flakyyyyy.`;
        expect(edge.length).toBe(MAX_SENTENCE);
        expect(around(edge, "flakyyyyy")).toBe(edge);
        // one character more is cut
        const over = `${"word ".repeat(58)}flakyyyyyy.`;
        expect(over.length).toBe(MAX_SENTENCE + 1);
        expect(around(over, "flakyyyyyy").startsWith("…")).toBe(true);
    });
});

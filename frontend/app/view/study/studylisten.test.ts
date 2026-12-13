// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { MAX_PART, speechParts, speechText, STUDY_RATE } from "./studylisten";

describe("speechText", () => {
    it("reads a URL as 'link'", () => {
        expect(speechText("See https://x.dev/a?b=1 now")).toBe("See link now");
    });

    it("keeps the punctuation after a URL", () => {
        expect(speechText("Open (https://x.dev/a), then stop. Or http://y.io!")).toBe(
            "Open (link), then stop. Or link!"
        );
    });

    it("reads a path as its last segment", () => {
        expect(speechText("Edit frontend/app/view/study/chatstudy.ts first")).toBe("Edit chatstudy.ts first");
        expect(speechText("Run `./build.sh` now")).toBe("Run `build.sh` now");
        expect(speechText("Look in src/app/ today")).toBe("Look in app today");
        expect(speechText("Look in a/b/c today")).toBe("Look in c today");
    });

    it("leaves a single slash with no file extension alone", () => {
        expect(speechText("and/or")).toBe("and/or");
        expect(speechText("a 1/2 share")).toBe("a 1/2 share");
    });

    it("collapses spaces and newlines", () => {
        expect(speechText("  many   spaces \n here ")).toBe("many spaces here");
    });
});

describe("speechParts", () => {
    it("keeps text blocks only, with the index of their block", () => {
        expect(
            speechParts([
                { kind: "text", text: "One." },
                { kind: "code", text: "x = 1" },
                { kind: "table", text: "a b" },
                { kind: "card", text: "c" },
                { kind: "text", text: "Two." },
            ])
        ).toEqual([
            { block: 0, text: "One." },
            { block: 4, text: "Two." },
        ]);
    });

    it("splits a long text block at sentence ends, in parts of 220 characters at most", () => {
        const sentences = Array.from({ length: 20 }, (_, i) => `Sentence number ${i + 1} is short.`);
        const text = sentences.join(" ");
        expect(text.length).toBeGreaterThan(500);
        const parts = speechParts([{ kind: "text", text }]);
        expect(parts.length).toBeGreaterThan(2);
        for (const p of parts) {
            expect(p.block).toBe(0);
            expect(p.text.length).toBeLessThanOrEqual(MAX_PART);
            expect(p.text).toMatch(/[.!?]$/);
        }
        expect(parts.map((p) => p.text).join(" ")).toBe(text);
    });

    it("cuts a sentence that is itself too long at the last space before 220", () => {
        const text = Array.from({ length: 30 }, () => "abcdefghi").join(" ");
        expect(text.length).toBe(299);
        const parts = speechParts([{ kind: "text", text }]);
        expect(parts.length).toBe(2);
        expect(parts[0].text.length).toBeLessThanOrEqual(MAX_PART);
        expect(text.startsWith(parts[0].text + " ")).toBe(true);
        // the cut is at the last space that still fits: the next word would not
        expect(parts[0].text.length + 1 + "abcdefghi".length).toBeGreaterThan(MAX_PART);
        expect(parts.map((p) => p.text).join(" ")).toBe(text);
    });

    it("cuts a word longer than 220 characters hard", () => {
        const parts = speechParts([{ kind: "text", text: "x".repeat(500) }]);
        expect(parts.length).toBe(3);
        expect(parts.every((p) => p.text.length <= MAX_PART)).toBe(true);
        expect(parts.map((p) => p.text).join("")).toBe("x".repeat(500));
    });

    it("does not end a part inside '3.5' or at a lone dot", () => {
        const text = `${"Pi is about 3.5 by a rough guess here and there. ".repeat(6)}End.`;
        const parts = speechParts([{ kind: "text", text }]);
        for (const p of parts) {
            expect(p.text.length).toBeLessThanOrEqual(MAX_PART);
            expect(p.text).toMatch(/[.!?]$/);
        }
        expect(parts.map((p) => p.text).join(" ")).toBe(text);
    });

    it("gives no part for a block of spaces", () => {
        expect(speechParts([{ kind: "text", text: "  \n \t " }])).toEqual([]);
    });

    it("reads the text it speaks through speechText", () => {
        expect(speechParts([{ kind: "text", text: "See https://x.dev/a now" }])).toEqual([
            { block: 0, text: "See link now" },
        ]);
    });
});

describe("the speech numbers", () => {
    it("are the spec's", () => {
        expect(STUDY_RATE).toBe(0.9);
        expect(MAX_PART).toBe(220);
    });
});

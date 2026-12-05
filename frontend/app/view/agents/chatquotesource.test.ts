// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { ChatItem } from "./chatmodel";
import { findQuoteSource, isQuoteLocation, itemQuoteText, loose, looseSpan, quoteProbes } from "./chatquotesource";

const agent = (key: string, ...texts: string[]): ChatItem => ({
    kind: "agent",
    key,
    parts: texts.map((text) => ({ kind: "prose", text })),
});
const you = (key: string, text: string): ChatItem => ({ kind: "you", key, text });

describe("loose", () => {
    it("keeps letters, marks and digits, lowercased, and maps each back to its character", () => {
        const l = loose("**Null** là: 24 ca");
        expect(l.key).toBe("nulllà24ca");
        expect(l.starts[0]).toBe(2);
        expect(l.ends[l.key.length - 1]).toBe("**Null** là: 24 ca".length);
    });

    it("keeps a decomposed vowel's combining marks", () => {
        expect(loose("kém").key).toBe("kém");
    });
});

describe("itemQuoteText", () => {
    it("reads an agent turn's prose, without its links' targets", () => {
        expect(itemQuoteText(agent("agent:1", "see [the spec](docs/x.md)", "then go"))).toBe("see [the spec]\nthen go");
    });

    it("leaves out the quotes your own message carries", () => {
        expect(itemQuoteText(you("you:1", "> nếu số ra null\ntại sao"))).toBe("tại sao");
    });

    it("reads nothing from a command", () => {
        expect(itemQuoteText({ kind: "you", key: "you:2", command: "/clear" })).toBe("");
    });
});

describe("quoteProbes", () => {
    it("tries the whole quote, then its lines longest first, and drops ones too short", () => {
        expect(quoteProbes("ab\nhello world\nhi there")).toEqual(["abhelloworldhithere", "helloworld", "hithere"]);
    });

    it("is empty for a quote too short to tell turns apart", () => {
        expect(quoteProbes("> ok")).toEqual([]);
    });
});

describe("findQuoteSource", () => {
    const items = [
        agent("agent:0", "Hai chữ này trả lời hai câu hỏi khác nhau. Nếu số ra null thì sao?"),
        you("you:1", "tiếp"),
        agent("agent:2", 'Kết quả: **nếu số ra null**, ta ghi "null".'),
        you("you:3", "> nếu số ra null\n\ntại sao không nói là kém hơn"),
    ];

    it("finds the nearest turn above that holds the quote, through markdown", () => {
        expect(findQuoteSource(items, 3, "nếu số ra null")).toEqual({ index: 2, probe: "nếusốranull" });
    });

    it("never looks below the bubble, nor in the bubble's own quote", () => {
        expect(findQuoteSource(items, 1, "ta ghi null")).toBeNull();
        expect(findQuoteSource([you("you:0", "> nếu số ra null\nok")], 1, "nếu số ra null")).toBeNull();
    });

    it("falls back to a line of the quote when the whole of it does not match", () => {
        expect(findQuoteSource(items, 3, "Hai chữ này trả lời\np ≈ 10⁻⁶")).toEqual({
            index: 0,
            probe: "haichữnàytrảlời",
        });
    });

    it("is null when no turn holds the quote", () => {
        expect(findQuoteSource(items, 3, "something nobody said")).toBeNull();
    });
});

describe("isQuoteLocation", () => {
    it("reads a File tab quote's place line", () => {
        expect(isQuoteLocation("docs/paper.md:12-30")).toBe(true);
        expect(isQuoteLocation("main.go:7")).toBe(true);
        expect(isQuoteLocation("tại sao: 64k")).toBe(false);
    });
});

describe("looseSpan", () => {
    it("maps a match back to the text it came from", () => {
        const text = "Ở §16, chỉ **direct** giải được";
        const span = looseSpan(loose(text), "directgiải");
        expect(span && text.slice(span.start, span.end)).toBe("direct** giải");
    });

    it("is null when the text does not hold the probe", () => {
        expect(looseSpan(loose("abc"), "xyz")).toBeNull();
    });
});

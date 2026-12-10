// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    AUTO_ADD_AT,
    countLookup,
    lookedUpLine,
    LOOKUP_GAP_MS,
    lookupKey,
    LOOKUPS_MAX,
    lookupsOf,
    markAdded,
    parseLookups,
    type LookupCounts,
} from "./translatelookups";

const T0 = 1_800_000_000_000;
const later = (i: number) => T0 + i * (LOOKUP_GAP_MS + 1);

describe("lookupKey", () => {
    it("folds case and spacing, so one word is one count", () => {
        expect(lookupKey("  Lines   Up with ")).toBe("lines up with");
        expect(lookupKey("Anecdote")).toBe(lookupKey("anecdote"));
    });
});

describe("countLookup", () => {
    it("counts a first lookup as 1 and does not add it", () => {
        const r = countLookup({}, "anecdote", T0);
        expect(r.n).toBe(1);
        expect(r.autoAdd).toBe(false);
        expect(r.counts.anecdote).toEqual({ n: 1, at: T0 });
    });

    it("counts the same word again within the gap as the same lookup", () => {
        const first = countLookup({}, "anecdote", T0);
        const again = countLookup(first.counts, "Anecdote", T0 + LOOKUP_GAP_MS - 1);
        expect(again.n).toBe(1);
        expect(again.counts).toBe(first.counts);
    });

    it(`makes the word due for the notebook at its ${AUTO_ADD_AT}rd lookup, and only then`, () => {
        let counts: LookupCounts = {};
        const due: boolean[] = [];
        for (let i = 0; i < AUTO_ADD_AT + 1; i++) {
            const r = countLookup(counts, "anecdote", later(i));
            counts = r.counts;
            due.push(r.autoAdd);
        }
        expect(due).toEqual([false, false, true, true]);
        expect(lookupsOf(counts, "anecdote")).toBe(AUTO_ADD_AT + 1);
    });

    it("never makes a word due once it is in the notebook", () => {
        let counts = markAdded({}, "anecdote", T0);
        const due: boolean[] = [];
        for (let i = 1; i <= AUTO_ADD_AT + 1; i++) {
            const r = countLookup(counts, "anecdote", later(i));
            counts = r.counts;
            due.push(r.autoAdd);
        }
        expect(due.every((d) => !d)).toBe(true);
        expect(counts.anecdote.added).toBe(true);
    });

    it("counts nothing for blank text", () => {
        const r = countLookup({}, "   ", T0);
        expect(r).toEqual({ counts: {}, n: 0, autoAdd: false });
    });

    it(`keeps the ${LOOKUPS_MAX} words looked up most recently`, () => {
        let counts: LookupCounts = {};
        for (let i = 0; i <= LOOKUPS_MAX; i++) {
            counts = countLookup(counts, `w${i}`, T0 + i).counts;
        }
        expect(Object.keys(counts)).toHaveLength(LOOKUPS_MAX);
        expect(counts.w0).toBeUndefined();
        expect(counts[`w${LOOKUPS_MAX}`]).toBeDefined();
    });
});

describe("markAdded", () => {
    it("keeps the count and marks the word", () => {
        const counts = countLookup({}, "anecdote", T0).counts;
        expect(markAdded(counts, "anecdote", T0 + 5).anecdote).toEqual({ n: 1, at: T0, added: true });
    });

    it("gives a word with no count yet a count of 1, so its settle right after is the same lookup", () => {
        const counts = markAdded({}, "anecdote", T0);
        expect(counts.anecdote).toEqual({ n: 1, at: T0, added: true });
        expect(countLookup(counts, "anecdote", T0 + 1500).n).toBe(1);
    });
});

describe("parseLookups", () => {
    it("reads what it wrote and drops what is malformed", () => {
        const raw = JSON.stringify({
            anecdote: { n: 2, at: T0 },
            kept: { n: 3, at: T0, added: true },
            zero: { n: 0, at: T0 },
            half: { n: 1.5, at: T0 },
            noat: { n: 2 },
            junk: "x",
        });
        expect(parseLookups(raw)).toEqual({ anecdote: { n: 2, at: T0 }, kept: { n: 3, at: T0, added: true } });
    });

    it("reads nothing from nothing, broken JSON or a list", () => {
        expect(parseLookups(null)).toEqual({});
        expect(parseLookups("{")).toEqual({});
        expect(parseLookups("[1]")).toEqual({});
    });
});

describe("lookedUpLine", () => {
    it("says nothing for a first lookup and counts from the second", () => {
        expect(lookedUpLine(0)).toBeNull();
        expect(lookedUpLine(1)).toBeNull();
        expect(lookedUpLine(2)).toBe("looked up 2 times");
    });
});

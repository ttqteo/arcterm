// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How often each English word was looked up in Quick translate (the rail's panel or the Study rail's card), so a word
// looked up AUTO_ADD_AT times goes into the English notebook by itself. Pure: translatestore.ts keeps the counts in
// localStorage and makes the add. A lookup is counted when its answer settles into the history (HISTORY_SETTLE_MS), so a
// pause mid-word counts nothing, and a word looked up again within LOOKUP_GAP_MS counts once, so opening the panel on
// the same word or translating it back and forth is one lookup. The counts are per machine, like the history.

import { lookupWord } from "./translatemodel";

// the localStorage key of the counts
export const LOOKUPS_KEY = "translate.lookups";

// the lookups after which a word goes into the notebook by itself
export const AUTO_ADD_AT = 3;

// a second lookup of a word within this time of the last one counted is the same lookup
export const LOOKUP_GAP_MS = 10 * 60_000;

// how many words the counts keep; the ones looked up longest ago go first
export const LOOKUPS_MAX = 500;

/** One word's count: how many lookups, when the last one counted was, and whether the word went into the notebook (by
 *  hand or by itself), after which it is never added again. */
export type LookupCount = { n: number; at: number; added?: boolean };

/** The counts by lookupKey. */
export type LookupCounts = Record<string, LookupCount>;

/** What a word is counted under: its spacing folded and its case dropped, so "Anecdote" and "anecdote" are one word. */
export function lookupKey(word: string): string {
    return lookupWord(word).toLowerCase();
}

/** The counts out of localStorage; anything malformed is dropped, and a missing or broken value reads as none. */
export function parseLookups(raw: string | null): LookupCounts {
    if (!raw) {
        return {};
    }
    let v: unknown;
    try {
        v = JSON.parse(raw);
    } catch {
        return {};
    }
    if (v == null || typeof v !== "object" || Array.isArray(v)) {
        return {};
    }
    const out: LookupCounts = {};
    for (const [k, c] of Object.entries(v as Record<string, unknown>)) {
        if (c == null || typeof c !== "object") {
            continue;
        }
        const { n, at, added } = c as Record<string, unknown>;
        if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || typeof at !== "number" || !Number.isFinite(at)) {
            continue;
        }
        out[k] = added === true ? { n, at, added: true } : { n, at };
    }
    return out;
}

/** How many lookups the word has, 0 for none. */
export function lookupsOf(counts: LookupCounts, word: string): number {
    return counts[lookupKey(word)]?.n ?? 0;
}

// the counts cut to LOOKUPS_MAX words, the ones looked up most recently kept
function capped(counts: LookupCounts): LookupCounts {
    const keys = Object.keys(counts);
    if (keys.length <= LOOKUPS_MAX) {
        return counts;
    }
    const kept = keys.sort((a, b) => counts[b].at - counts[a].at).slice(0, LOOKUPS_MAX);
    return Object.fromEntries(kept.map((k) => [k, counts[k]]));
}

/** What counting one lookup did: the counts after it (the same object when it did not count), the word's count and
 *  whether the word is now due to go into the notebook by itself. */
export type Counted = { counts: LookupCounts; n: number; autoAdd: boolean };

/** Counts one lookup of `word` at `now`: nothing within LOOKUP_GAP_MS of the last one counted; otherwise one more, and the
 *  word is due for the notebook once it has AUTO_ADD_AT and was never added. A word due but not added (the add failed)
 *  is due again at its next lookup. */
export function countLookup(counts: LookupCounts, word: string, now: number): Counted {
    const key = lookupKey(word);
    if (key === "") {
        return { counts, n: 0, autoAdd: false };
    }
    const held = counts[key];
    if (held != null && now - held.at < LOOKUP_GAP_MS) {
        return { counts, n: held.n, autoAdd: false };
    }
    const n = (held?.n ?? 0) + 1;
    const next: LookupCount = held?.added ? { n, at: now, added: true } : { n, at: now };
    return { counts: capped({ ...counts, [key]: next }), n, autoAdd: n >= AUTO_ADD_AT && !held?.added };
}

/** The counts with the word marked as in the notebook, so it is never added by itself again. A word with no count yet
 *  (added by hand before its first lookup settled) gets a count of 1, the lookup on screen, which the settle then does
 *  not count again. */
export function markAdded(counts: LookupCounts, word: string, now: number): LookupCounts {
    const key = lookupKey(word);
    if (key === "") {
        return counts;
    }
    const held = counts[key];
    if (held?.added) {
        return counts;
    }
    return capped({ ...counts, [key]: { n: held?.n ?? 1, at: held?.at ?? now, added: true } });
}

/** The line the Study rail's card shows under a word looked up before: "looked up 2 times"; null for a first lookup. */
export function lookedUpLine(n: number): string | null {
    return n >= 2 ? `looked up ${n} times` : null;
}

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the Brief publishes for the sheets that mount outside it (jarvisstore.ts briefEffortIndexAtom,
// briefRunListAtom), and whether a new value differs from the one already published. The Brief reads both atoms back
// itself, and it projects its rows again at every roster change, so publishing a rebuilt value that says the same thing
// rendered the whole surface three times for each change (2026-11-30: 53 renders in the 2.5 s after opening Jarvis on a
// loading roster). A value is published only when it says something new.

export interface IndexedEffort {
    oref: string;
    title: string;
    chunkStages: Record<string, string>;
}

/** One string for everything the effort index holds: the same string, the same index. */
export function effortIndexKey(cards: readonly IndexedEffort[]): string {
    return JSON.stringify(cards.map((e) => [e.oref, e.title, e.chunkStages]));
}

/** Whether two lists hold the same strings in the same order. */
export function sameStrings(a: readonly string[], b: readonly string[]): boolean {
    return a === b || (a.length === b.length && a.every((s, i) => s === b[i]));
}

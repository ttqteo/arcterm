// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { TurnFile } from "./chatsteps";
import { CARD_ROWS, turnFileCard } from "./turnfilecard";

const files = (n: number): TurnFile[] =>
    Array.from({ length: n }, (_, i) => ({ path: `/r/${i}.ts`, adds: i + 1, dels: i }));

describe("turnFileCard", () => {
    it("shows every file while they are few, and none of none", () => {
        expect(turnFileCard([])).toEqual({ shown: [], folded: [], adds: 0, dels: 0 });
        expect(turnFileCard(files(1)).shown).toHaveLength(1);
        expect(turnFileCard(files(CARD_ROWS)).folded).toEqual([]);
    });

    it("never folds one file alone", () => {
        const card = turnFileCard(files(CARD_ROWS + 1));
        expect(card.shown).toHaveLength(CARD_ROWS + 1);
        expect(card.folded).toEqual([]);
    });

    it("folds the files past the first rows, in order, with the totals over every file", () => {
        const all = files(CARD_ROWS + 2);
        const card = turnFileCard(all);
        expect(card.shown).toEqual(all.slice(0, CARD_ROWS));
        expect(card.folded).toEqual(all.slice(CARD_ROWS));
        expect(card.adds).toBe(21);
        expect(card.dels).toBe(15);
    });
});

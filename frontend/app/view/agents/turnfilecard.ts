// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Which files the card under a finished turn's answer shows at once (chatturnfiles.tsx): all of them while they are few,
// else the first ones, with the rest behind its "N more files"; the totals are the whole turn's. Pure.

import type { TurnFile } from "./chatsteps";

/** The rows a card of many files shows before "N more files". */
export const CARD_ROWS = 4;

/** Pure: the files the card shows, those it folds, and the lines the whole turn added and removed. A single file is never
 *  folded: its row takes no more room than the one saying "1 more file". */
export function turnFileCard(files: readonly TurnFile[]): {
    shown: TurnFile[];
    folded: TurnFile[];
    adds: number;
    dels: number;
} {
    const cut = files.length > CARD_ROWS + 1 ? CARD_ROWS : files.length;
    return {
        shown: files.slice(0, cut),
        folded: files.slice(cut),
        adds: files.reduce((n, f) => n + f.adds, 0),
        dels: files.reduce((n, f) => n + f.dels, 0),
    };
}

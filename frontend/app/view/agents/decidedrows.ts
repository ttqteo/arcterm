// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Decided so far as short rows (docs/superpowers/specs/2026-12-17-decided-in-rail-design.md): which row is "just now",
// which rows are open, and the answer line a closed row shows. Pure; DecidedRail (brainstormdecided.tsx) draws it.

import type { HistoryRow } from "./brainstormmodel";

/** Pure: the key of the row marked "just now": the latest answered question, the newest question row not dropped after
 *  pushback. It keeps the mark until the next answer lands, whether or not the agent is working. `rows` are newest
 *  first, as DecidedRail lists them; null when nothing was answered. */
export function justNowKey(rows: readonly HistoryRow[]): string | null {
    return rows.find((r) => r.kind === "question" && !r.dropped)?.key ?? null;
}

/** Which rows are open, by key, for one brainstorm: a row the person opened or closed, and the "just now" row once it
 *  opened by itself. A row with no entry is closed, unless it is the "just now" row not yet recorded. */
export type DecidedOpen = Readonly<Record<string, boolean>>;

/** Pure: whether the row `key` is open. */
export function decidedRowOpen(open: DecidedOpen, key: string, justNow: string | null): boolean {
    return open[key] ?? key === justNow;
}

/** Pure: `open` with the "just now" row recorded as open the first time it is: from then on it stays open until the
 *  person closes it, even after the mark moves to a newer answer. The same object when there is nothing to record, so a
 *  caller can skip the write. */
export function recordJustNowOpen(open: DecidedOpen, justNow: string | null): DecidedOpen {
    if (justNow == null || justNow in open) {
        return open;
    }
    return { ...open, [justNow]: true };
}

/** Pure: `open` with the row `key` toggled from how it shows now. */
export function toggleDecidedRow(open: DecidedOpen, key: string, justNow: string | null): DecidedOpen {
    return { ...open, [key]: !decidedRowOpen(open, key, justNow) };
}

/** Pure: what a closed row's second line says, one line each: the picked options in the order they were offered, then
 *  the answer in the person's own words when it was none of them. Empty for a question dropped after pushback. */
export function pickedLines(h: HistoryRow): string[] {
    if (h.dropped) {
        return [];
    }
    const picked = h.options.filter((o) => o.picked).map((o) => o.label);
    return h.answer != null ? [...picked, h.answer] : picked;
}

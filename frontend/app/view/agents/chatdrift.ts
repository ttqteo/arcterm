// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A diagnostic (2026-12-18): Chat's view now and then moves far up while nobody touches it, and nothing that logs a scroll
// (chat-place, chat-unread, chat-show) was behind it. chatdriftwatch.ts follows the row at the top of the view and logs a
// `[chat-drift]` line when it moves by most of a screen with no input; this holds the rules it decides by.

// input closer than this before a move counts as what moved the view (a wheel, a click on the pinned prompt, a key)
export const DRIFT_INPUT_MS = 1500;
// a move smaller than this share of the view is a fold or a line wrapping, not a jump
export const DRIFT_SHARE = 0.75;
// at most one line per Chat in this long, so a jump that settles over several frames logs once
export const DRIFT_LOG_GAP_MS = 2000;

/** The row that headed the view moved by `shift` layout px (down is positive: the view now shows what was above it),
 *  `sinceInput` ms after the last input; `nearEnd` the view is at the end after the move (the tail following a reply). */
export interface DriftCheck {
    shift: number;
    viewHeight: number;
    sinceInput: number;
    nearEnd: boolean;
}

/** Pure: whether the move is a jump nobody asked for: most of a screen, with no input just before it, and not the tail
 *  pinning the end. */
export function isUnaskedJump(c: DriftCheck): boolean {
    return (
        c.viewHeight > 0 &&
        c.sinceInput > DRIFT_INPUT_MS &&
        !c.nearEnd &&
        Math.abs(c.shift) >= c.viewHeight * DRIFT_SHARE
    );
}

/** Pure: whether a key press may have moved the view. Typing in the box does not; a key outside a text field, or with
 *  Ctrl, Alt or Meta held (a binding), may. */
export function keyMayScroll(inField: boolean, withMod: boolean): boolean {
    return !inField || withMod;
}

// a row whose height moved less than this is a line wrapping, left out of the line
export const DRIFT_ROW_MIN_PX = 8;
// at most this many changed rows named in one line, the biggest first
export const DRIFT_ROWS_NAMED = 5;

/** One row as the watch saw it: its key (data-chat-item), its height in layout px (0 when it draws nothing), and for a
 *  row a fold hides whole (data-chat-folded) whether that fold is "shut" or "open"; undefined for a row in no fold. */
export interface RowSize {
    key: string;
    height: number;
    folded: string | undefined;
}

function foldName(f: string | undefined): string {
    return f ?? "no fold";
}

/** Pure: names the rows that changed between two notes, biggest change first, for the `[chat-drift]` line: a row that
 *  grew or shrank by `DRIFT_ROW_MIN_PX` or more, a row whose fold mark flipped, a row that came or went. `above` is the
 *  key of the row that headed the view before: a row in front of it carries a `^`, since only those move the view.
 *  "none" when nothing changed. */
export function rowChanges(before: RowSize[], after: RowSize[], above?: string): string {
    const was = new Map(before.map((r) => [r.key, r]));
    const now = new Map(after.map((r) => [r.key, r]));
    const front = new Set<string>();
    for (const r of above == null ? [] : before) {
        if (r.key === above) {
            break;
        }
        front.add(r.key);
    }
    const out: { size: number; text: string }[] = [];
    for (const r of after) {
        const b = was.get(r.key);
        const mark = front.has(r.key) ? "^" : "";
        if (b == null) {
            out.push({ size: r.height, text: `${mark}${r.key} new ${Math.round(r.height)}px` });
            continue;
        }
        const delta = r.height - b.height;
        const flipped = foldName(b.folded) !== foldName(r.folded);
        if (Math.abs(delta) < DRIFT_ROW_MIN_PX && !flipped) {
            continue;
        }
        const sign = delta >= 0 ? "+" : "-";
        const fold = flipped ? ` (${foldName(b.folded)} -> ${foldName(r.folded)})` : "";
        out.push({ size: Math.abs(delta), text: `${mark}${r.key} ${sign}${Math.round(Math.abs(delta))}px${fold}` });
    }
    for (const b of before) {
        if (!now.has(b.key)) {
            out.push({ size: b.height, text: `${front.has(b.key) ? "^" : ""}${b.key} gone` });
        }
    }
    if (out.length === 0) {
        return "none";
    }
    out.sort((a, b) => b.size - a.size);
    const named = out.slice(0, DRIFT_ROWS_NAMED).map((c) => c.text);
    if (out.length > DRIFT_ROWS_NAMED) {
        named.push(`+${out.length - DRIFT_ROWS_NAMED} more`);
    }
    return named.join(", ");
}

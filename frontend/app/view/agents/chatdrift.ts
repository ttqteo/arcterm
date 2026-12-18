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

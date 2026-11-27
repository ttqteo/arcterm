// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Focus read in Chat, the pure half (docs/superpowers/specs/2026-11-17-chat-focus-read-design.md): a reading line (a third
// of the way down the conversation's scroller to start; the reader drags its tick higher or lower) lights the block it crosses and dims the rest. This file holds the
// geometry, which block is on the line, where J/K step to and where a stopped scroll settles, and the markdown Q quotes
// a code block or a table as. The DOM side, which finds the blocks and marks them, is chatfocusreadview.ts; the toggle and
// the per-agent registry are chatfocusreadstore.ts.

/** A block's place in the scroller's content, in px from the content's top (scrollTop's coordinates). */
export interface Span {
    top: number;
    bottom: number;
}

/** Where the reading line sits to start, as a share of the scroller's visible height. The reader drags the tick to move
 *  it (one place for every agent and document, remembered: chatfocusreadstore.ts), between LINE_MIN and LINE_MAX. */
export const LINE_AT = 1 / 3;
/** The highest the line goes: under the pinned prompt bar that floats over the scroller's top. */
export const LINE_MIN = 0.08;
/** The lowest: above the chat box and the chips that sit over the scroller's bottom. */
export const LINE_MAX = 0.7;

/** A line share kept inside LINE_MIN..LINE_MAX; LINE_AT for anything that is not a number. */
export function clampLineAt(at: number): number {
    if (!Number.isFinite(at)) {
        return LINE_AT;
    }
    return Math.min(Math.max(at, LINE_MIN), LINE_MAX);
}

/** The remembered line share, as localStorage holds it: LINE_AT when missing or unreadable. */
export function parseLineAt(raw: string | null): number {
    if (raw == null || raw.trim() === "") {
        return LINE_AT;
    }
    return clampLineAt(Number(raw));
}

/** The line share a drag puts the tick at: the pointer's offset from the scroller's top over its visible height. */
export function lineAtFromPointer(pointerY: number, scrollerTop: number, clientHeight: number): number {
    if (clientHeight <= 0) {
        return LINE_AT;
    }
    return clampLineAt((pointerY - scrollerTop) / clientHeight);
}
/** How far above the line a block's top lands when it is put on the line: the line then crosses its first line. A block
 *  shorter than twice this is centred on the line instead. */
export const TOP_ABOVE = 12;
/** The scroller counts as at its end within this many px of it. */
export const END_SLACK = 2;
/** A stopped scroll settles only when the block nearest the line is at most this far from its place on the line: further
 *  off, the reader is inside a tall block (a long code block) and a settle would yank them back to its top. */
export const SETTLE_MAX = 120;

/** How fast a step's scroll closes on its place: the distance left shrinks by e every GLIDE_TAU_MS. An ease-out that
 *  moves on the first frame and that the next J retargets mid-way without stopping; the browser's own smooth scroll
 *  started each step over from rest, so held or quick keys juddered (its speed fell back to ~0 at every press). */
export const GLIDE_TAU_MS = 60;
/** A glide lands on its target once it is this close, in px. */
export const GLIDE_LAND = 0.5;

/** Where a glide at `pos` heading for `target` is `dt` ms later. Exactly `target` once within GLIDE_LAND. */
export function glideStep(pos: number, target: number, dt: number): number {
    const next = target + (pos - target) * Math.exp(-Math.max(0, dt) / GLIDE_TAU_MS);
    return Math.abs(target - next) <= GLIDE_LAND ? target : next;
}

/** The line's offset from the scroller's visible top, in px. */
export function lineOffset(clientHeight: number, at: number = LINE_AT): number {
    return Math.round(clientHeight * at);
}

/** The scroller's furthest scrollTop. */
export function maxScroll(scrollHeight: number, clientHeight: number): number {
    return Math.max(0, scrollHeight - clientHeight);
}

/** Whether the scroller shows its end. */
export function atEnd(scrollTop: number, scrollHeight: number, clientHeight: number): boolean {
    return scrollTop >= maxScroll(scrollHeight, clientHeight) - END_SLACK;
}

/** The block lit by a line at content y: the one it crosses; in a gap between two, the next one below; below the last,
 *  the last. -1 with no blocks. `spans` are in document order. */
export function litAt(spans: readonly Span[], y: number): number {
    for (let i = 0; i < spans.length; i++) {
        if (spans[i].bottom >= y) {
            return i;
        }
    }
    return spans.length - 1;
}

/** The block nearest a line at content y: the one it crosses, else the closer of the blocks either side of the gap
 *  (the one below on a tie). -1 with no blocks. */
export function nearestAt(spans: readonly Span[], y: number): number {
    const i = litAt(spans, y);
    // none, the line crosses block i, or it is below the last block
    if (i <= 0 || spans[i].top <= y || spans[i].bottom < y) {
        return i;
    }
    // the line is in the gap above block i
    const above = spans[i - 1];
    return y - above.bottom < spans[i].top - y ? i - 1 : i;
}

/** The scrollTop that puts a block on the line: its top TOP_ABOVE px above the line (a short block centred on it),
 *  within the scroller's range. At the end of the conversation the range stops it short, so the block stays below. */
export function scrollTopFor(span: Span, line: number, max: number): number {
    const target = span.top - line + Math.min((span.bottom - span.top) / 2, TOP_ABOVE);
    return Math.min(Math.max(Math.round(target), 0), max);
}

/** Where the tick marks the lit block, in px from the scroller's top: beside the block itself, where the step puts it
 *  on the line, so it rides the block wherever it sits (above the line at the start, below it at the end, wherever a
 *  reply that grew left it), kept inside the view. On the line with nothing lit. `span` is the lit block in content px. */
export function tickTop(line: number, span: Span | null, scrollTop: number, height: number): number {
    if (span == null) {
        return line;
    }
    const at = Math.round(span.top - scrollTop + Math.min((span.bottom - span.top) / 2, TOP_ABOVE));
    return Math.min(Math.max(at, 0), height);
}

/** The block a reply that just ended starts at: the first after your last message, or none when nothing follows it
 *  (a turn that ended with no text). With no message of yours, the first block. */
export function latestReplyStart(kinds: readonly string[]): number {
    const you = kinds.lastIndexOf("you");
    return kinds.findIndex((k, i) => i > you && k !== "you");
}

/** How many blocks the line lights at a time: the one on it and the ones after it. The reader picks one of these. */
export const FOCUS_READ_SIZES = [1, 2, 3, 4, 5] as const;
export type FocusReadSize = (typeof FOCUS_READ_SIZES)[number];

/** The size a reader starts at: a short paragraph is too little to read alone. */
export const FOCUS_READ_DEFAULT_SIZE: FocusReadSize = 3;

/** The stored size, FOCUS_READ_DEFAULT_SIZE when it is missing or not one of FOCUS_READ_SIZES. */
export function parseFocusReadSize(raw: string | null): FocusReadSize {
    const n = Number(raw);
    return raw != null && (FOCUS_READ_SIZES as readonly number[]).includes(n)
        ? (n as FocusReadSize)
        : FOCUS_READ_DEFAULT_SIZE;
}

/** The size after this one, wrapping from the largest back to 1: what the size button cycles to. */
export function nextFocusReadSize(size: FocusReadSize): FocusReadSize {
    return FOCUS_READ_SIZES[(FOCUS_READ_SIZES.indexOf(size) + 1) % FOCUS_READ_SIZES.length];
}

/** The blocks lit together: `size` blocks from the first, those that exist. None with nothing lit. */
export function litGroup(first: number, count: number, size: number = 1): number[] {
    if (first < 0 || first >= count) {
        return [];
    }
    return Array.from({ length: Math.min(size, count - first) }, (_, i) => first + i);
}

/** The first block J (dir 1) or K (dir -1) lights from the lit group's first: one block on, so the group slides a block
 *  at a time, or null past either end. Past the point where the group ends on the last block, J keeps going and the
 *  group shrinks to the blocks left, down to the last one alone, so every block can lead the group. With none lit, J
 *  takes the first and K none. */
export function stepFrom(lit: number, dir: 1 | -1, count: number, size: number = 1): number | null {
    if (count === 0) {
        return null;
    }
    if (lit < 0) {
        return dir > 0 ? 0 : null;
    }
    const next = Math.min(lit, count - 1) + dir;
    if (next < 0 || next >= count) {
        return null;
    }
    return next;
}

/** The blocks drawn at half strength beside the lit group: the one before it and the one after it, those that exist.
 *  None with nothing lit. */
export function nearOf(first: number, count: number, size: number = 1): number[] {
    if (first < 0 || first >= count) {
        return [];
    }
    return [first - 1, first + size].filter((i) => i >= 0 && i < count);
}

/** Where a scroll that stopped settles: the block nearest the line and the scrollTop that puts it there. Null at the
 *  scroller's end (a settle there would pull the reader off the bottom Chat follows), when that block already sits on
 *  the line, and when it is more than SETTLE_MAX off (the reader is inside a tall block). */
export function settleTo(
    spans: readonly Span[],
    scrollTop: number,
    clientHeight: number,
    scrollHeight: number,
    at: number = LINE_AT
): { index: number; top: number } | null {
    if (spans.length === 0 || atEnd(scrollTop, scrollHeight, clientHeight)) {
        return null;
    }
    const line = lineOffset(clientHeight, at);
    const index = nearestAt(spans, scrollTop + line);
    const top = scrollTopFor(spans[index], line, maxScroll(scrollHeight, clientHeight));
    const off = Math.abs(top - scrollTop);
    return off <= 1 || off > SETTLE_MAX ? null : { index, top };
}

/** A code block as Q quotes it: a fenced block, its language after the fence. */
export function fencedText(lang: string, lines: readonly string[]): string {
    return "```" + lang.trim() + "\n" + lines.join("\n") + "\n```";
}

function cellText(cell: string): string {
    return cell.replace(/\s+/g, " ").trim().replace(/\|/g, "\\|");
}

/** A table as Q quotes it: a markdown table rebuilt from its rows of cells, the first row as the header. "" with no
 *  rows. A short row is padded to the widest. */
export function tableText(rows: readonly (readonly string[])[]): string {
    if (rows.length === 0) {
        return "";
    }
    const width = Math.max(1, ...rows.map((r) => r.length));
    const line = (r: readonly string[]) =>
        "| " + Array.from({ length: width }, (_, i) => cellText(r[i] ?? "")).join(" | ") + " |";
    const sep = "| " + Array.from({ length: width }, () => "---").join(" | ") + " |";
    return [line(rows[0]), sep, ...rows.slice(1).map(line)].join("\n");
}

// how many agents the stored list keeps: the agents that turned it on last, so ended agents' ids never pile up
export const FOCUS_READ_KEEP = 100;

/** The stored list of agents whose Chat reads one block at a time: off for every agent unless listed (a reading mode is
 *  something you turn on). The old global value ("true" / "false") turns on none: it said nothing about an agent. */
export function parseFocusReadIds(raw: string | null): string[] {
    if (raw == null) {
        return [];
    }
    try {
        const v: unknown = JSON.parse(raw);
        return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : [];
    } catch {
        return [];
    }
}

/** The list with one agent turned on (moved to the end, the newest) or off, kept to the last FOCUS_READ_KEEP. */
export function withFocusRead(ids: readonly string[], agentId: string, on: boolean): string[] {
    const rest = ids.filter((id) => id !== agentId);
    return on ? [...rest, agentId].slice(-FOCUS_READ_KEEP) : rest;
}

/** Whose focus read Escape turns off: the reader that holds the keyboard focus (a Chat conversation, a markdown Preview),
 *  else the agent in focus when it has focus read on and its Chat conversation shows, wherever the focus is (after a
 *  click on the tree, the header or the Wake box, which leave it on the page body), else null. `shown` is asked last and
 *  only for an agent with focus read on, since it reads the DOM. */
export function focusReadEscapeTarget(
    held: string | null,
    focusId: string | null | undefined,
    onIds: readonly string[],
    shown: (agentId: string) => boolean
): string | null {
    if (held != null) {
        return held;
    }
    return focusId != null && focusId !== "" && onIds.includes(focusId) && shown(focusId) ? focusId : null;
}

// The wheel while focus read is on: one scroll (a notch of a mouse wheel, a swipe on a trackpad) steps the lit group one
// block, as J / K do, instead of scrolling freely. A trackpad swipe sends dozens of wheel events and then its inertia
// sends more: they are one gesture until the wheel goes quiet for WHEEL_GAP_MS, and a gesture steps once. Inside a
// gesture a fresh push re-arms it (a wheel event much stronger than the one before, which inertia never sends, or one the
// other way), so a mouse wheel spun on keeps stepping and a swipe back steps back at once.

/** The wheel's travel, in px, that makes a gesture step. */
export const WHEEL_STEP_PX = 24;
/** The quiet, in ms, that ends a wheel gesture. */
export const WHEEL_GAP_MS = 180;
/** A wheel event this many times stronger than the one before is a fresh push that re-arms the gesture … */
export const WHEEL_REARM_RATIO = 2.5;
/** … when it moves at least this many px; inertia's tail and a trackpad's jitter stay under it. */
export const WHEEL_REARM_MIN = 12;

/** One wheel gesture's state. `fired`: it has stepped; `pass`: it could not step (the lit group at that end), so the
 *  scroller scrolls freely for the rest of it, down to the chat box's tail at the bottom of Chat. */
export interface WheelGesture {
    last: number;
    acc: number;
    prev: number;
    fired: boolean;
    pass: boolean;
}

export const WHEEL_IDLE: WheelGesture = { last: -Infinity, acc: 0, prev: 0, fired: false, pass: false };

/** A wheel event's vertical travel in px: line and page deltas (a mouse on some systems) turned into px. */
export function wheelDeltaPx(deltaY: number, deltaMode: number, pageHeight: number): number {
    if (deltaMode === 1) {
        return deltaY * 16;
    }
    if (deltaMode === 2) {
        return deltaY * pageHeight;
    }
    return deltaY;
}

/** What one wheel event does: `step` the lit group 1 (on) or -1 (back), `hold` (the scroller stays put, the gesture
 *  has stepped or has not travelled far enough yet), or `pass` (the browser scrolls). `dy` in px, `now` in ms. */
export function wheelInput(
    g: WheelGesture,
    dy: number,
    now: number
): { g: WheelGesture; act: "step" | "hold" | "pass"; dir: 1 | -1 } {
    const dir: 1 | -1 = dy < 0 ? -1 : 1;
    const abs = Math.abs(dy);
    let next: WheelGesture = { ...g, last: now, prev: abs };
    const fresh = now - g.last > WHEEL_GAP_MS;
    const turned =
        !fresh && g.acc !== 0 && Math.sign(dy) !== 0 && Math.sign(dy) !== Math.sign(g.acc) && abs >= WHEEL_REARM_MIN;
    const pushed = !fresh && g.fired && abs >= WHEEL_REARM_MIN && abs > g.prev * WHEEL_REARM_RATIO;
    if (fresh || turned || pushed) {
        next = { last: now, acc: 0, prev: abs, fired: false, pass: false };
    }
    if (next.pass) {
        return { g: next, act: "pass", dir };
    }
    if (next.fired) {
        return { g: next, act: "hold", dir };
    }
    next.acc += dy;
    if (Math.abs(next.acc) < WHEEL_STEP_PX) {
        return { g: next, act: "hold", dir };
    }
    return { g: { ...next, fired: true }, act: "step", dir: next.acc < 0 ? -1 : 1 };
}

/** The gesture after its step could not move (the lit group at that end): the rest of it scrolls freely. */
export function wheelPass(g: WheelGesture): WheelGesture {
    return { ...g, pass: true };
}

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Focus read in Chat, the pure half (docs/superpowers/specs/2026-11-17-chat-focus-read-design.md): a reading band (its top
// edge, the line, a third of the way down the conversation's scroller to start; the reader drags its ends and its middle)
// lights the block on the line and the blocks after it that reach into the band, and dims the rest. The wheel scrolls
// freely and the lit group follows the band; J/K step a block at a time. This file holds the geometry: which blocks the
// band lights, where J/K step to and what a drag does to the band. The DOM side, which finds the blocks
// and marks them, is chatfocusreadview.ts; the toggle and the per-agent registry are chatfocusreadstore.ts.

/** A block's place in the scroller's content, in px from the content's top (scrollTop's coordinates). */
export interface Span {
    top: number;
    bottom: number;
}

/** Where the reading line, the band's top, sits to start, as a share of the scroller's visible height. The reader drags
 *  the band to move it (one place for every agent and document, remembered: chatfocusreadstore.ts), between LINE_MIN
 *  and LINE_MAX. */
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

/** How far above the line a block's top lands when it is put on the line: the line then crosses its first line. A block
 *  shorter than twice this is centred on the line instead. */
export const TOP_ABOVE = 12;
/** The scroller counts as at its end within this many px of it. */
export const END_SLACK = 2;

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

/** The scrollTop that puts a block on the line: its top TOP_ABOVE px above the line (a short block centred on it),
 *  within the scroller's range. At the end of the conversation the range stops it short, so the block stays below. */
export function scrollTopFor(span: Span, line: number, max: number): number {
    const target = span.top - line + Math.min((span.bottom - span.top) / 2, TOP_ABOVE);
    return Math.min(Math.max(Math.round(target), 0), max);
}

/** Where the band's bar starts, in px from the scroller's top: at the band's anchor (content px), which is the line
 *  while the reader scrolls and rides the lit block where a step could not scroll it onto the line (at either end of
 *  the conversation), kept inside the view. */
export function bandTop(anchor: number, scrollTop: number, height: number): number {
    return Math.min(Math.max(Math.round(anchor - scrollTop), 0), height);
}

/** The block a reply that just ended starts at: the first after your last message, or none when nothing follows it
 *  (a turn that ended with no text). With no message of yours, the first block. */
export function latestReplyStart(kinds: readonly string[]): number {
    const you = kinds.lastIndexOf("you");
    return kinds.findIndex((k, i) => i > you && k !== "you");
}

// The reading band (2026-12-16, the reader's call, in place of the ×1…×5 size button): the line is the band's top edge,
// and the band reaches down from it. Every block whose first line reaches into the band is lit with the one on the line.
// The reader drags the band's ends to resize it and its middle to move it, one band for every agent and document.

/** The band's height to start, as a share of the scroller's visible height: about three short paragraphs. */
export const BAND_AT = 0.25;
/** The band's bottom never goes lower than this share: further down the chat box covers the conversation. */
export const BAND_BOTTOM = 0.85;
/** The band is never drawn thinner than this, in px: dragged to nothing, it is a line that lights one block. */
export const BAND_MIN_PX = 20;
/** A block joins the lit group once this much of it, in px, lies inside the band: about half its first line. */
export const BAND_JOIN = 12;

export interface Band {
    /** the top edge, the reading line, as a share of the visible height (LINE_MIN..LINE_MAX) */
    top: number;
    /** the height, as a share of the visible height (0 is a line; the bottom stays above BAND_BOTTOM) */
    height: number;
}

/** A band kept in its bounds: the top inside LINE_MIN..LINE_MAX, the height not below 0 and the bottom not past
 *  BAND_BOTTOM. */
export function clampBand(band: Band): Band {
    const top = clampLineAt(band.top);
    const height = Number.isFinite(band.height) ? band.height : BAND_AT;
    return { top, height: Math.min(Math.max(height, 0), BAND_BOTTOM - top) };
}

/** The remembered band height, as localStorage holds it: BAND_AT when missing or unreadable. */
export function parseBandHeight(raw: string | null): number {
    if (raw == null || raw.trim() === "") {
        return BAND_AT;
    }
    const n = Number(raw);
    return Number.isFinite(n) ? Math.min(Math.max(n, 0), BAND_BOTTOM - LINE_MIN) : BAND_AT;
}

/** The band's height in px, never under BAND_MIN_PX. */
export function bandPx(clientHeight: number, height: number): number {
    return Math.max(BAND_MIN_PX, Math.round(clientHeight * height));
}

/** The lit group for a band from content y `from` to `to`: the block on the line (litAt) and every block after it whose
 *  top lies BAND_JOIN or more above the band's bottom. -1 / 0 with no blocks. */
export function litIn(spans: readonly Span[], from: number, to: number): { first: number; count: number } {
    const first = litAt(spans, from);
    if (first < 0) {
        return { first: -1, count: 0 };
    }
    let count = 1;
    while (first + count < spans.length && spans[first + count].top + BAND_JOIN <= to) {
        count++;
    }
    return { first, count };
}

/** Where the line sits on a block put on it, in content px: TOP_ABOVE under its top, a short block's middle. */
export function anchorOf(span: Span): number {
    return span.top + Math.min((span.bottom - span.top) / 2, TOP_ABOVE);
}

/** Which part of the band a drag holds: an end resizes it, the middle moves it. */
export type BandPart = "top" | "bottom" | "move";

/** The band a drag leaves, from the band it started on and the pointer's travel `dy` as a share of the visible height:
 *  the top end moves the top and keeps the bottom, the bottom end moves the bottom, the middle moves both. */
export function dragBand(part: BandPart, start: Band, dy: number): Band {
    if (part === "bottom") {
        return clampBand({ top: start.top, height: start.height + dy });
    }
    if (part === "top") {
        const top = clampLineAt(start.top + dy);
        return clampBand({ top, height: start.top + start.height - top });
    }
    const top = Math.min(Math.max(start.top + dy, LINE_MIN), Math.min(LINE_MAX, BAND_BOTTOM - start.height));
    return clampBand({ top, height: start.height });
}

/** The blocks lit together: `size` blocks from the first, those that exist. None with nothing lit. */
export function litGroup(first: number, count: number, size: number = 1): number[] {
    if (first < 0 || first >= count) {
        return [];
    }
    return Array.from({ length: Math.min(size, count - first) }, (_, i) => first + i);
}

/** The first block J (dir 1) or K (dir -1) lights from the lit group's first: one block on, so the group slides a block
 *  at a time, or null past either end. Near the end the band holds fewer blocks, down to the last one alone, so every
 *  block can lead the group. With none lit, J takes the first and K none. */
export function stepFrom(lit: number, dir: 1 | -1, count: number): number | null {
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

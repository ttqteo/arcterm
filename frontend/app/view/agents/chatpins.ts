// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The messages you pinned in Chat, as pure rules: what a pin holds, how a press adds or takes one, and which item of the
// conversation it names. A pin names its message by the transcript record's uuid, not by an item key: a key is an index
// into the lines read so far, and the pin outlives them (chatpinsstore.ts keeps it across restarts, by session). It
// carries one line of the message's text, so the list (chatpinlist.tsx) reads before the message itself is loaded.

import type { ChatItem } from "./chatmodel";
import { foldedPreview } from "./judgefold";
import { quoteLine } from "./pairpanemodel";
import { pinnedLabel } from "./pinnedlabel";

/** What a message offers to be pinned by: its record, who wrote it, its text and when it was sent. */
export type PinSource = { uuid: string; who: PinWho; text: string; at?: number };
export type PinWho = "you" | "agent";

/** A pinned message. `text` is one line of it; `at` when it was sent, `pinnedAt` when you pinned it (UnixMilli). */
export type ChatPin = { uuid: string; who: PinWho; text: string; at?: number; pinnedAt: number };

/** The pins of every conversation, by session id. */
export type ChatPins = Readonly<Record<string, readonly ChatPin[]>>;

/** The most text a pin keeps, and the most conversations kept: past it, the one pinned in longest ago goes. */
export const PIN_TEXT_MAX = 160;
export const PIN_SESSIONS_MAX = 200;

/** Pure: the line a pin shows of its message: yours as the pinned bar names it, a reply by its first line that says
 *  something, without its Markdown marks. */
export function pinText(who: PinWho, text: string): string {
    const line = who === "you" ? pinnedLabel(text) : foldedPreview(text);
    return quoteLine(line ?? "", PIN_TEXT_MAX) || quoteLine(text.replace(/[`~]{3,}\S*/g, ""), PIN_TEXT_MAX);
}

function isPin(p: unknown): p is ChatPin {
    const o = p as ChatPin | null;
    return (
        o != null &&
        typeof o === "object" &&
        typeof o.uuid === "string" &&
        o.uuid !== "" &&
        (o.who === "you" || o.who === "agent") &&
        typeof o.text === "string" &&
        typeof o.pinnedAt === "number" &&
        (o.at === undefined || typeof o.at === "number")
    );
}

/** Pure: the pins as stored, without what is not one. */
export function parsePins(raw: unknown): ChatPins {
    if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
        return {};
    }
    const out: Record<string, readonly ChatPin[]> = {};
    for (const [session, list] of Object.entries(raw)) {
        const pins = Array.isArray(list) ? list.filter(isPin) : [];
        if (pins.length > 0) {
            out[session] = pins;
        }
    }
    return out;
}

// the order of the conversation: a pin is listed where its message was sent, not where it was pinned
function byMessage(a: ChatPin, b: ChatPin): number {
    return (a.at ?? a.pinnedAt) - (b.at ?? b.pinnedAt);
}

function withSession(pins: ChatPins, session: string, list: readonly ChatPin[]): ChatPins {
    const { [session]: _had, ...rest } = pins;
    if (list.length === 0) {
        return rest;
    }
    const newest = (l: readonly ChatPin[]) => Math.max(...l.map((p) => p.pinnedAt));
    const others = Object.entries(rest);
    const kept =
        others.length < PIN_SESSIONS_MAX
            ? others
            : others.sort((a, b) => newest(b[1]) - newest(a[1])).slice(0, PIN_SESSIONS_MAX - 1);
    return { ...Object.fromEntries(kept), [session]: list };
}

/** Pure: `pins` with the message's pin taken out of its conversation, `pins` itself when it has none. */
export function withoutPin(pins: ChatPins, session: string, uuid: string): ChatPins {
    const list = pins[session] ?? [];
    return list.some((p) => p.uuid === uuid)
        ? withSession(
              pins,
              session,
              list.filter((p) => p.uuid !== uuid)
          )
        : pins;
}

/** Pure: `pins` after a press of Pin on a message: pinned, or taken out when it already was. */
export function togglePin(pins: ChatPins, session: string, from: PinSource, now: number): ChatPins {
    const list = pins[session] ?? [];
    if (list.some((p) => p.uuid === from.uuid)) {
        return withoutPin(pins, session, from.uuid);
    }
    const pin: ChatPin = {
        uuid: from.uuid,
        who: from.who,
        text: pinText(from.who, from.text),
        ...(from.at != null ? { at: from.at } : {}),
        pinnedAt: now,
    };
    return withSession(pins, session, [...list, pin].sort(byMessage));
}

/** Pure: the index of the item that holds the message of this record, -1 when it is not among them. */
export function itemOfRecord(items: readonly ChatItem[], uuid: string): number {
    return items.findIndex((item) =>
        item.kind === "agent"
            ? item.parts.some((part) => part.kind === "prose" && part.uuid === uuid)
            : item.kind === "you" && !("command" in item) && item.uuid === uuid
    );
}

/** Pure: the item to draw from to show the one at `at`: the prompt of the turn before its own. The pinned prompt's band,
 *  which holds the count of pins, shows only under a prompt above the view, and the message's own may be in it. With fewer
 *  turns read above it, the first of them, or `at` itself. */
export function drawStartOf(items: readonly ChatItem[], at: number, isTurn: (item: ChatItem) => boolean): number {
    let from = at;
    for (let i = at, turns = 0; i >= 0 && turns < 2; i--) {
        if (isTurn(items[i])) {
            from = i;
            turns++;
        }
    }
    return from;
}

/** Pure: how far to scroll (px) for a message `top` px below the view's top to stand `margin` under the band, whose bottom
 *  is at `reach`. `promptTop` is where a reply's own prompt is, null for a message of yours: a short prompt would stay just
 *  inside the view, where it shoves the band out (pinnedPromptPush), so the margin gives way until the prompt is past the
 *  top and the band is its own. */
export function pinScrollBy(top: number, promptTop: number | null, reach: number, margin: number): number {
    const by = top - reach - margin;
    const inView = promptTop == null ? -1 : promptTop - by;
    return inView >= 0 && inView < margin ? by + inView + 1 : by;
}

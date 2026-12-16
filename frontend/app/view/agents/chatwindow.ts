// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How many of the conversation's last items Chat draws (chatconversation.tsx holds the state and the effects, this holds
// the rules). Chat names an item by its entry's index in the window's current entries ("you:12"). A load of earlier lines
// puts entries in front, so every index moves; the reader's window (railtranscript.tsx) counts those in `keyOffset`, and an
// entry's index less `keyOffset` names the same entry while the window lasts (the convention transcriptviewcache.ts, the
// kept place and the fold store share). Whatever the window compares across a load compares `entryKey`s, not raw keys:
// the drawn-from place, the first unread turn's rule (itemAtEntry finds its item again), and the render's own `keyOffset`,
// which chatarrival.ts reads to tell a load in front from an append. Pure.

import type { AgentEntry } from "./agentsviewmodel";
import { isBtwLink } from "./chatbtwlink";
import { CHAT_EARLIER_TURNS, CHAT_RENDER_STEP, earlierTurnStart, type ChatItem } from "./chatmodel";
import { anchorIndex, type PlaceAnchor } from "./transcriptplace";

// the entry index an item's key starts with ("agent:12" → 12): the key transcriptplace.ts keeps a place under, the same
// number CompactTranscript keeps for the item starting at that entry, so a place survives the switch between the two
export function keyIndex(key: string): number {
    return Number(key.slice(key.indexOf(":") + 1));
}

/** Pure: the name of the entry an item's key starts at that stays while the window lasts: its index less `keyOffset`, the
 *  entries the window counts in front of these. It moves when another entry comes first, which the raw key does not across
 *  a load in front (a window loaded from a prompt starts at "you:0" every time). */
export function entryKey(key: string, keyOffset: number): number {
    return keyIndex(key) - keyOffset;
}

/** Pure: the index of the item starting at the entry named `entry` (entryKey), -1 when none does. What holds an item across
 *  a load in front names it by this, not by its raw key: the raw key of the same item moves with every entry put in front,
 *  and `you:K` after the read is another entry's. The link to a side chat (chatbtwlink.ts) starts at no entry, its key has
 *  no index: it is never the item found. */
export function itemAtEntry(items: readonly ChatItem[], entry: number, keyOffset: number): number {
    return items.findIndex((item) => !isBtwLink(item) && entryKey(item.key, keyOffset) === entry);
}

// The index of the last item starting at or before the entry at `entry`, -1 when none does. The link to a side chat
// (chatbtwlink.ts) starts at no entry of the transcript: it is passed over, and never the item that holds one.
export function itemHolding(items: readonly ChatItem[], entry: number): number {
    let at = -1;
    for (let i = 0; i < items.length; i++) {
        if (isBtwLink(items[i])) {
            continue;
        }
        if (!(keyIndex(items[i].key) <= entry)) {
            break;
        }
        at = i;
    }
    return at;
}

/** How many of the last items are drawn. Entries arriving at the end are drawn on top of it, so the first drawn item stays
 *  put while the agent works; of the entries the caller put in front (a move of `keyOffset`), CHAT_EARLIER_TURNS turns are
 *  drawn once asked for. `exact` once the reader chose how far up it is drawn (Show earlier, or a mount drawing back to
 *  where they drew it, `reach` while that item is above the lines read): from then on the window is no longer at least
 *  CHAT_RENDER_STEP items, so a step draws its turns and no more. */
export interface ChatWindow {
    shown: number; // the last `shown` items are drawn
    len: number; // the items there were when the window was last fitted
    offset: number; // the keyOffset it was last fitted to
    asked: boolean; // Show earlier was pressed with fewer turns loaded above than it draws: the lines are being read
    exact: boolean;
    reach?: PlaceAnchor; // the item to draw from, above the lines read so far
}

/** Pure: the window a Chat opens with. `kept` is how far up the reader drew it before (transcriptplace.ts drawnFrom): its
 *  item is drawn from, or reached for when it is above the lines read. */
export function openWindow(
    items: readonly ChatItem[],
    entries: readonly AgentEntry[],
    keyOffset: number,
    kept: PlaceAnchor | undefined
): ChatWindow {
    const base: ChatWindow = {
        shown: CHAT_RENDER_STEP,
        len: items.length,
        offset: keyOffset,
        asked: false,
        exact: false,
    };
    if (kept == null) {
        return base;
    }
    const entry = anchorIndex(entries, kept);
    return entry < 0
        ? { ...base, reach: kept }
        : { ...base, shown: items.length - Math.max(0, itemHolding(items, entry)), exact: true };
}

/** Pure: `win` fitted to the items now there, `win` itself when neither their count nor `keyOffset` changed. Entries put
 *  in front are told from entries arriving at the end by `keyOffset`, which moves exactly when entries are put in front and
 *  never on an append (an entry object is new on every read: the whole window is projected again). */
export function windowOnItems(
    win: ChatWindow,
    items: readonly ChatItem[],
    entries: readonly AgentEntry[],
    keyOffset: number,
    isTurn: (item: ChatItem) => boolean
): ChatWindow {
    if (win.len === items.length && win.offset === keyOffset) {
        return win;
    }
    const drawn = Math.min(win.shown, win.len);
    const atEnd = win.offset === keyOffset;
    // the first load (nothing drawn before) starts at a step, like a mount with the entries already there
    let shown =
        win.len === 0
            ? CHAT_RENDER_STEP
            : atEnd
              ? drawn + Math.max(0, items.length - win.len)
              : win.asked
                ? items.length - (earlierTurnStart(items, items.length - drawn, CHAT_EARLIER_TURNS, isTurn) ?? 0)
                : drawn;
    let { exact, reach } = win;
    const entry = reach != null ? anchorIndex(entries, reach) : -1;
    if (entry >= 0) {
        shown = Math.max(shown, items.length - Math.max(0, itemHolding(items, entry)));
        exact = true;
        reach = undefined;
    }
    // an ask outlasts entries arriving at the end while its lines are read (a working agent writes every few seconds)
    const asked = win.asked && atEnd;
    return { shown, len: items.length, offset: keyOffset, asked, exact, reach };
}

/** Pure: how many of the last items the window draws: `shown`, and until the reader chose how far up it is, at least a
 *  step of them. */
export function drawnCount(win: ChatWindow, itemCount: number): number {
    return win.exact ? win.shown : Math.max(win.shown, Math.min(CHAT_RENDER_STEP, itemCount));
}

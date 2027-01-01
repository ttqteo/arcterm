// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How many of the conversation's last items Chat draws (chatconversation.tsx holds the state and the effects, this holds
// the rules). Chat names an item by its entry's index in the window's current entries ("you:12"). A load of earlier lines
// puts entries in front, so every index moves; the reader's window (railtranscript.tsx) counts those in `keyOffset`, and an
// entry's index less `keyOffset` names the same entry while the window lasts (the convention transcriptviewcache.ts, the
// kept place and the fold store share). Whatever the window compares across a load compares `entryKey`s, not raw keys:
// the drawn-from place, the first unread turn's rule (itemAtEntry finds its item again), and the render's own `keyOffset`,
// which chatarrival.ts reads to tell a load in front from an append. What it holds by a key (the stretches of tools the
// reader opened, the item a quote jumps to) holds the `stableKey`: the key with that index less `keyOffset`. So does what
// React names: the row of an item, its parts, the line and the step list of a fold, and the rows drawn beside it are keyed
// by their stableKey, so a load in front keeps every element (a raw key goes to another entry then, and would mount the
// open stretch again in another turn). The raw key stays in `data-chat-item`, which every lookup of a row reads, and in the
// comparisons between two renders (arrivals, the elements kept), guarded by `keyOffset`. A key with no index (the link to a
// side chat, a lost `!`) starts at no entry, and is passed over by every lookup of an item by entry. Pure.

import type { AgentEntry } from "./agentsviewmodel";
import { CHAT_EARLIER_TURNS, CHAT_FOLLOW_TURNS, CHAT_RENDER_STEP, earlierTurnStart, type ChatItem } from "./chatmodel";
import { anchorIndex, type PlaceAnchor } from "./transcriptplace";

// the index right after the kind of a key ("agent:12" → 12, "you:12.ran3" → 12, "agent:340#2" → 340): what the key starts
// with, and no more. A key that starts at no entry ("you:btw:<id>", the link to a side chat; "you:lost:<sentAt>", a lost `!`)
// has none: its second segment is not a number, whatever follows it
const KEY_INDEX = /^([^:]*:)(\d+)/;

// the entry index an item's key starts with ("agent:12" → 12; a `!` run while the agent slept, "you:12.ran3", starts at its
// message's entry, 12), NaN for a key that starts at no entry: the key transcriptplace.ts keeps a place under, the same
// number CompactTranscript keeps for the item starting at that entry, so a place survives the switch between the two
export function keyIndex(key: string): number {
    const m = KEY_INDEX.exec(key);
    return m != null ? Number(m[2]) : NaN;
}

/** Pure: whether a key starts at an entry of the transcript (keyIndex is a number). The link to a side chat and a lost `!`
 *  start at none: whatever names an entry, or looks for the item at one, passes over them. */
export function startsAtEntry(key: string): boolean {
    return KEY_INDEX.test(key);
}

/** Pure: the name of the entry an item's key starts at that stays while the window lasts: its index less `keyOffset`, the
 *  entries the window counts in front of these. It moves when another entry comes first, which the raw key does not across
 *  a load in front (a window loaded from a prompt starts at "you:0" every time). */
export function entryKey(key: string, keyOffset: number): number {
    return keyIndex(key) - keyOffset;
}

/** Pure: `key` with the entry index after its kind named as the window names an entry (entryKey): "agent:340#2" at a
 *  `keyOffset` of 300 is "agent:40#2", "you:312.ran1" is "you:12.ran1". What a Chat keeps about an item across a load in
 *  front holds this, not the raw key: every raw key moves by the entries put in front, and a window loaded from a prompt
 *  gives the key of the same kind to another entry (the stretch of tools the reader opened would close, and the one ten
 *  turns up open). A key that starts at no entry is its own name. */
export function stableKey(key: string, keyOffset: number): string {
    const m = KEY_INDEX.exec(key);
    return m != null ? `${m[1]}${Number(m[2]) - keyOffset}${key.slice(m[0].length)}` : key;
}

/** Pure: the index of the item starting at the entry named `entry` (entryKey), -1 when none does; of the items starting at
 *  one entry (a `!` run while the agent slept, then its message's), the first. What holds an item across a load in front
 *  names it by this, not by its raw key: the raw key of the same item moves with every entry put in front, and `you:K`
 *  after the read is another entry's. An item that starts at no entry (the link to a side chat, chatbtwlink.ts; a lost
 *  `!`, chatlostbash.ts) has no index in its key: it is never the item found. */
export function itemAtEntry(items: readonly ChatItem[], entry: number, keyOffset: number): number {
    return items.findIndex((item) => startsAtEntry(item.key) && entryKey(item.key, keyOffset) === entry);
}

// The index of the last item starting at or before the entry at `entry`, -1 when none does. An item that starts at no entry
// of the transcript (the link to a side chat, a lost `!`) is passed over, and never the item that holds one.
export function itemHolding(items: readonly ChatItem[], entry: number): number {
    let at = -1;
    for (let i = 0; i < items.length; i++) {
        if (!startsAtEntry(items[i].key)) {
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
 *  put while the agent works, until a reader following the end has far more turns drawn above than they look at (letGo); of
 *  the entries the caller put in front (a move of `keyOffset`), CHAT_EARLIER_TURNS turns are drawn once asked for. `exact`
 *  once the reader chose how far up it is drawn (Show earlier, or a mount drawing back to where they drew it, `reach` while
 *  that item is above the lines read): from then on the window is no longer at least CHAT_RENDER_STEP items, so a step draws
 *  its turns and no more. */
export interface ChatWindow {
    shown: number; // the last `shown` items are drawn
    len: number; // the items there were when the window was last fitted
    offset: number; // the keyOffset it was last fitted to
    asked: boolean; // Show earlier was pressed with fewer turns loaded above than it draws: the lines are being read
    exact: boolean;
    arrived: number; // the turns that came at the end since the window was opened, chosen or let go of
    letGo?: boolean; // turns above were let go of: `shown` is exact then too, though the reader chose nothing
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
        arrived: 0,
    };
    if (kept == null) {
        return base;
    }
    const entry = anchorIndex(entries, kept);
    return entry < 0
        ? { ...base, reach: kept }
        : { ...base, shown: items.length - Math.max(0, itemHolding(items, entry)), exact: true };
}

function turnsFrom(items: readonly ChatItem[], from: number, isTurn: (item: ChatItem) => boolean): number {
    let n = 0;
    for (let i = from; i < items.length; i++) {
        if (isTurn(items[i])) {
            n++;
        }
    }
    return n;
}

/** Pure: `win` drawing only the last CHAT_EARLIER_TURNS turns once it draws more than CHAT_FOLLOW_TURNS, `win` itself
 *  until then. Turns the reader drew (`exact`) stay until that many more ended since: read at the end for that long, the
 *  choice is an old one. What is let go of is drawn again as they scroll up to it, as any earlier item is. */
function letGo(win: ChatWindow, items: readonly ChatItem[], isTurn: (item: ChatItem) => boolean): ChatWindow {
    const turns = win.exact
        ? win.arrived
        : turnsFrom(items, Math.max(0, items.length - drawnCount(win, items.length)), isTurn);
    if (turns <= CHAT_FOLLOW_TURNS) {
        return win;
    }
    const start = earlierTurnStart(items, items.length, CHAT_EARLIER_TURNS, isTurn);
    return start == null
        ? win
        : { ...win, shown: items.length - start, exact: false, arrived: 0, letGo: true, reach: undefined };
}

/** Pure: `win` fitted to the items now there, `win` itself when neither their count nor `keyOffset` changed. Entries put
 *  in front are told from entries arriving at the end by `keyOffset`, which moves exactly when entries are put in front and
 *  never on an append (an entry object is new on every read: the whole window is projected again). `follows`: the reader is
 *  at the end, so turns far above it may be let go of when more arrive. */
export function windowOnItems(
    win: ChatWindow,
    items: readonly ChatItem[],
    entries: readonly AgentEntry[],
    keyOffset: number,
    isTurn: (item: ChatItem) => boolean,
    follows = false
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
    const appended = atEnd && win.len > 0;
    const arrived = win.arrived + (appended ? turnsFrom(items, win.len, isTurn) : 0);
    const next = { ...win, shown, len: items.length, offset: keyOffset, asked, exact, arrived, reach };
    return follows && appended && !asked && reach == null ? letGo(next, items, isTurn) : next;
}

/** Pure: how many of the last items the window draws: `shown`, and until the reader chose how far up it is or turns were let
 *  go of, at least a step of them. */
export function drawnCount(win: ChatWindow, itemCount: number): number {
    return win.exact || win.letGo ? win.shown : Math.max(win.shown, Math.min(CHAT_RENDER_STEP, itemCount));
}

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: Chat's side of the unread count (unreadagents.ts). An agent showing Chat is not read at sight: its N unread
// turns are the last N turns its Chat finds, Chat opens at the first of them under an "N new turns" rule, and each one
// counts as read once the last line of its reply has entered the view. The count then drops by the turns read. Wakes
// that leave no item (a scheduled wakeup, a hook continue) can make N larger than the turns found: N is clamped to
// them, and the leftover goes with the last one found. Turns a background task woke the agent for, one after another,
// are one turn here, as they are one in the count (unreadagents.ts nextUnread). No React, no DOM.

import { wakesAgent, type ChatItem } from "./chatmodel";
import type { PlaceAnchor } from "./transcriptplace";

/** One turn of a conversation, by item key: the item that set the agent working, and the last item of its reply. */
export interface ChatTurn {
    start: string;
    end: string;
}

// Arc's notice of a brainstorm's run (`brainstorm: run <id>`, `brainstorm: queued <id>`; brainstormmodel.ts
// brainstormLine) or of its Save for later (`brainstorm: saved <initiative>`, the initiative's title in words): the agent
// only writes the id down or stops, and its turn never counts as unread (unreadagents.ts nextUnread)
const ARC_NOTICE_RE = /^brainstorm: (?:(?:run|queued) \S+|saved \S.*)$/;

// what sets the agent working: a message you typed, one arcterm typed, or a finished background task that woke it. A
// command that starts no turn (`!` bash, /btw's side answer or the link to its side chat, a panel only Claude Code's
// screen drew) is no boundary;
// one that prints and starts nothing (/model) bounds a stretch with no reply, which is no turn. Arc's notice of a
// brainstorm's run is no boundary either: its reply goes with the turn before it, as the count leaves it out
function startsTurn(item: ChatItem): boolean {
    switch (item.kind) {
        case "you":
            if (!("command" in item)) {
                return !ARC_NOTICE_RE.test(item.text.trim());
            }
            return !(item.command.startsWith("!") || item.terminal || item.btw != null || item.sideChat != null);
        case "sent":
            return true;
        case "marker":
            return wakesAgent(item);
        default:
            return false;
    }
}

// a finished background task's notification woke the agent (a Monitor event, a background shell or subagent ending)
function wakes(item: ChatItem): boolean {
    return wakesAgent(item);
}

/** Pure: the turns of a conversation, oldest first. Each runs from an item that set the agent working up to the next
 *  one, and ends at the last of the agent's items in it; a stretch with no reply of the agent's is no turn. Woken turns
 *  that follow each other are one, from the first one's notification to the last one's reply. */
export function chatTurns(items: readonly ChatItem[]): ChatTurn[] {
    const out: ChatTurn[] = [];
    let start: string | null = null;
    let end: string | null = null;
    let woke = false;
    let lastWoke = false;
    const close = () => {
        if (start == null || end == null) {
            return;
        }
        if (woke && lastWoke) {
            out[out.length - 1] = { start: out[out.length - 1].start, end };
        } else {
            out.push({ start, end });
        }
        lastWoke = woke;
    };
    for (const item of items) {
        if (startsTurn(item)) {
            close();
            start = item.key;
            end = null;
            woke = wakes(item);
        } else if (item.kind === "agent" && start != null) {
            end = item.key;
        }
    }
    close();
    return out;
}

/** Pure: how many turns "Mark unread from here" on `key` makes unread: the turn the item is in and every later one, or null
 *  for an item in no turn (before the first, or in a stretch with no reply). `items` are the conversation's, in order. */
export function turnsFromItem(items: readonly ChatItem[], turns: readonly ChatTurn[], key: string): number | null {
    const at = new Map(items.map((item, n) => [item.key, n]));
    const here = at.get(key);
    if (here == null) {
        return null;
    }
    const t = turns.findIndex((turn) => (at.get(turn.start) ?? -1) <= here && here <= (at.get(turn.end) ?? -1));
    return t < 0 ? null : turns.length - t;
}

/** Pure: the turns that can be unread: from the turn your last typed message started, since you saw everything before it
 *  as you sent it. A count too large (a turn read while it never counted down) then can never take Chat above your own
 *  message; none while that message has no reply yet, every turn when the window holds no message of yours. */
export function sinceYourLast(items: readonly ChatItem[], turns: readonly ChatTurn[]): readonly ChatTurn[] {
    let last = -1;
    items.forEach((item, n) => {
        if (item.kind === "you" && startsTurn(item)) {
            last = n;
        }
    });
    if (last < 0) {
        return turns;
    }
    const at = new Map(items.map((item, n) => [item.key, n]));
    const from = turns.findIndex((turn) => (at.get(turn.start) ?? -1) >= last);
    return from < 0 ? [] : turns.slice(from);
}

/** Pure: the unread turns, the last `count` of `turns` (all of them when `count` is larger). */
export function unreadTurns(turns: readonly ChatTurn[], count: number): ChatTurn[] {
    return count > 0 ? turns.slice(Math.max(0, turns.length - count)) : [];
}

// how far up from an item's bottom edge its last line starts (px): the line has entered the view once this much of the
// item's bottom is above the view's
export const LAST_LINE_PX = 20;

/** Pure: how many of the `unread` turns are read: each whose reply's last line is in the view or above it (`endBottom`
 *  is the bottom edge of its last item, null when that is not drawn), or every one once the view is at the end. */
export function turnsRead(
    unread: readonly ChatTurn[],
    endBottom: (key: string) => number | null,
    viewBottom: number,
    atEnd: boolean
): number {
    if (atEnd) {
        return unread.length;
    }
    let n = 0;
    for (const turn of unread) {
        const bottom = endBottom(turn.end);
        if (bottom != null && bottom - LAST_LINE_PX <= viewBottom) {
            n++;
        }
    }
    return n;
}

/** Pure: the count once `read` of the `found` unread turns Chat found are read: 0 once all of them are (any leftover
 *  never found goes with them), else `count` less `read`. */
export function countAfterRead(count: number, found: number, read: number): number {
    return read >= found ? 0 : Math.max(0, count - read);
}

/** A turn's first entry, named as the kept place names an entry (transcriptplace.ts TranscriptPlace): `key` is the entry's
 *  index less the window's keyOffset, `anchor` the record uuid of the nearest entry at or before it that has one, where
 *  any does (a transcript of Pi, Codex, OpenCode or Agy, or an older Claude session, has none). */
export interface TurnAt {
    key: number;
    anchor?: PlaceAnchor;
}

/** Pure: whether Chat, on screen again with unread turns, goes back to the reader's kept place rather than up to the
 *  first unread turn: it already opened at that same turn once (`opened`, the turn it went to; `first`, the first unread
 *  turn's now) and the reader left a place since, not the end. The two turns are the same one by their anchors when both
 *  have one (the same record, whatever line the window was read from), else by their keys. A turn read only part way
 *  stays unread, so each return used to throw the reader back up to its start (2026-12-10; for a transcript with no
 *  record ids, every one until 2026-12-16). */
export function returnsToKeptPlace(opened: TurnAt | undefined, first: TurnAt | undefined, hasPlace: boolean): boolean {
    if (!hasPlace || opened == null || first == null) {
        return false;
    }
    if (opened.anchor != null && first.anchor != null) {
        return opened.anchor.uuid === first.anchor.uuid && opened.anchor.back === first.anchor.back;
    }
    return opened.key === first.key;
}

/** Pure: the rule's label over the first unread turn, in the conversation's language (chatsuggest.ts writesVietnamese). */
export function unreadRuleLabel(n: number, vi: boolean): string {
    if (vi) {
        return `${n} lượt mới`;
    }
    return n === 1 ? "1 new turn" : `${n} new turns`;
}

// the keys that scroll a focused scroller down by themselves (Space without Shift; Shift+Space goes up)
const SCROLL_DOWN_KEYS = new Set(["ArrowDown", "PageDown", "End"]);

/** Pure: whether a key pressed in Chat's scroller scrolls it down, toward the turns marked unread, which ends a "Mark
 *  unread from here" hold as a wheel turned down does. A key that scrolls up moves away from them and reads nothing. */
export function scrollsDown(key: string, shift: boolean): boolean {
    return SCROLL_DOWN_KEYS.has(key) || (key === " " && !shift);
}

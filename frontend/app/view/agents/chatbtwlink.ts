// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The one-line link Chat keeps where a /btw was typed. A /btw starts a side chat in the rail's Ask tab (sidechatstore.ts
// askSideChat) and writes nothing into the session, so the transcript holds no trace of it; the link is drawn from the
// side chats the store keeps. Each /btw chat carries the anchor it was sent at, the uuid of the last record of the
// conversation then, and its link is a `you` command item (`sideChat`) placed after the top-level item holding that
// record: after a whole agent group when the record is one of its replies (splitting a group around a link would reflow
// the turn under the reader), at the head when the anchor is empty (the /btw was the first thing typed), and nowhere when
// the record is gone (a /clear, a compaction that cut it, an earlier stretch not loaded). Being a `you` command, every
// place that already passes over a /btw's card (turn boundaries, unread turns) passes over it too; the places that ask
// whether an item is the last of the conversation skip it (lastItemKey, itemAfter). Pure; chatconversation.tsx draws it.

import type { ChatItem } from "./chatmodel";
import { chipTitle } from "./sidechatmodel";

/** The link to a side chat, as an item of the conversation. */
export type BtwLinkItem = Extract<ChatItem, { kind: "you"; command: string }> & {
    sideChat: { chatId: string; question: string };
};

/** Pure: whether `item` is the link to a /btw's side chat. */
export function isBtwLink(item: ChatItem): item is BtwLinkItem {
    return item.kind === "you" && "sideChat" in item && item.sideChat != null;
}

// what a link is made from: the chat, its name (the first question on one line), the record it follows and when it started
interface Link {
    chatId: string;
    question: string;
    anchor: string;
    at: number;
}

// the links of the /btw chats, in the order the chats started: `chats` come newest first, and a chat's own `ts` is its
// last activity, which moves as it is answered, so the first question's time is the start. A chat with no question, or
// one a /btw did not start (a question on a passage), has no link
function linksOf(chats: readonly SideChatThread[]): Link[] {
    const out: Link[] = [];
    for (const chat of chats) {
        const question = chipTitle(chat);
        if (chat.btw === true && chat.id !== "" && question !== "") {
            out.push({ chatId: chat.id, question, anchor: chat.anchor ?? "", at: chat.messages[0]?.ts ?? chat.ts });
        }
    }
    return out.reverse().sort((a, b) => a.at - b.at);
}

/** Pure: whether two lists of chats make the same links, however their answers moved meanwhile. A chat is answered in
 *  many steps and the conversation redraws on a change of its links only, so it keeps the list it had while this holds. */
export function sameBtwChats(a: readonly SideChatThread[], b: readonly SideChatThread[]): boolean {
    const x = linksOf(a);
    const y = linksOf(b);
    return (
        x.length === y.length &&
        x.every((l, i) => l.chatId === y[i].chatId && l.question === y[i].question && l.anchor === y[i].anchor)
    );
}

// whether the item holds the record `uuid`: a message of yours, a prompt arcterm typed, or a reply of the agent's group
function holds(item: ChatItem, uuid: string): boolean {
    switch (item.kind) {
        case "you":
            return "text" in item && item.uuid === uuid;
        case "sent":
            return item.uuid === uuid;
        case "agent":
            return item.parts.some((p) => p.kind === "prose" && p.uuid === uuid);
        default:
            return false;
    }
}

function linkItem(link: Link): BtwLinkItem {
    return {
        kind: "you",
        key: `you:btw:${link.chatId}`,
        command: `/btw ${link.question}`,
        sideChat: { chatId: link.chatId, question: link.question },
    };
}

/** Pure: `items` with the link of each /btw chat in `chats` drawn after the item holding the record the /btw was typed
 *  after (the whole group, for a reply of the agent's), before the first item when it was the first thing typed, and left
 *  out when that record is not among the items. Links at one place come in the order their chats started. Answers `items`
 *  itself when nothing is drawn. */
export function withBtwLinks(items: ChatItem[], chats: readonly SideChatThread[]): ChatItem[] {
    const links = linksOf(chats);
    if (links.length === 0) {
        return items;
    }
    const head: ChatItem[] = [];
    const after = new Map<number, ChatItem[]>();
    for (const link of links) {
        if (link.anchor === "") {
            head.push(linkItem(link));
            continue;
        }
        const at = items.findIndex((item) => holds(item, link.anchor));
        if (at >= 0) {
            after.set(at, [...(after.get(at) ?? []), linkItem(link)]);
        }
    }
    if (head.length === 0 && after.size === 0) {
        return items;
    }
    const out: ChatItem[] = [...head];
    items.forEach((item, i) => {
        out.push(item, ...(after.get(i) ?? []));
    });
    return out;
}

/** Pure: the key of the last item that is no link, or null for none. A link after the live turn leaves that turn the
 *  last thing of the conversation, as it was drawn before the /btw (still open, with no list of its files yet). */
export function lastItemKey(items: readonly ChatItem[]): string | null {
    for (let i = items.length - 1; i >= 0; i--) {
        if (!isBtwLink(items[i])) {
            return items[i].key;
        }
    }
    return null;
}

/** Pure: the first item after index `at` that is no link, or undefined: what follows an item as far as its cards care. */
export function itemAfter(items: readonly ChatItem[], at: number): ChatItem | undefined {
    for (let i = at + 1; i < items.length; i++) {
        if (!isBtwLink(items[i])) {
            return items[i];
        }
    }
    return undefined;
}

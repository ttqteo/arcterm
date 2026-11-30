// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Folding the judge's part of the working agent's Chat, two ways:
//   - a relayed reply card (chatpairrelay.tsx ReplyCard: the judge's in the working agent's Chat, the working agent's in a
//     judge's) folds to its head and one line of its text. The newest card of the conversation is open, every older one
//     folded, until the person opens or folds one;
//   - a whole judge round folds under its ⚖ line (chatpairmark.tsx): the rows its bar covers go, and a card that sums the
//     round up (who judges, how many turns, what it settled) stands in for the line.
// These are the pure rules; the person's choices are judgefoldstore.ts's.

import type { ChatItem } from "./chatmodel";
import type { PairMarks } from "./pairmark";

/** Pure: where the newest reply card of the conversation is: the key of the last relayed prompt that holds an agent's
 *  reply with text (a judge's or the working agent's), and that reply's place among the prompt's messages. null when
 *  there is none. */
export function newestReplyCard(items: readonly ChatItem[]): { key: string; index: number } | null {
    for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        if (item.kind !== "sent" || item.relay?.kind !== "relay") {
            continue;
        }
        const messages = item.relay.messages;
        for (let n = messages.length - 1; n >= 0; n--) {
            const from = messages[n].from;
            if ((from === "judge" || from === "worker") && messages[n].text !== "") {
                return { key: item.key, index: n };
            }
        }
    }
    return null;
}

/** Pure: whether a card is open: the person's choice when there is one, else its default. */
export function cardOpen(choice: boolean | undefined, byDefault: boolean): boolean {
    return choice ?? byDefault;
}

/** Pure: the one line a folded card shows of its text: the first line that says something, without the Markdown marks a
 *  line starts with (a heading's #, a list's -, a quote's >) or its emphasis, and nothing of a code fence. "" for none. */
export function foldedPreview(text: string): string {
    let fenced = false;
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (line.startsWith("```") || line.startsWith("~~~")) {
            fenced = !fenced;
            continue;
        }
        if (fenced) {
            continue;
        }
        const plain = line
            .replace(/^(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)+/, "")
            .replace(/\*\*|__|`/g, "")
            .trim();
        if (plain !== "") {
            return plain;
        }
    }
    return "";
}

/** What folding the rounds does to the conversation: the items a folded round hides, and per round how many of its items
 *  a fold would hide (0 or missing: the round has nothing to fold, and its line offers no fold). */
export type RoundFolds = { hidden: ReadonlySet<string>; foldable: ReadonlyMap<string, number> };

/** Pure: the items the rounds in `folded` hide. A round's fold takes the items its bar covers (marks.bars), except an
 *  item a ⚖ line sits under (the reply the round began from, or another round's) and the conversation's last item (the
 *  live turn, or the newest reply, which stays in sight). `keys` are the conversation's item keys in order. */
export function roundFolds(keys: readonly string[], marks: PairMarks, folded: ReadonlySet<string>): RoundFolds {
    const hidden = new Set<string>();
    const foldable = new Map<string, number>();
    const lastKey = keys[keys.length - 1];
    for (const key of keys) {
        const owner = marks.bars.get(key);
        if (owner == null || key === lastKey || marks.lines.has(key)) {
            continue;
        }
        foldable.set(owner.pairId, (foldable.get(owner.pairId) ?? 0) + 1);
        if (folded.has(owner.pairId)) {
            hidden.add(key);
        }
    }
    return { hidden, foldable };
}

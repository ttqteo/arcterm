// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What each message on a peer agent's page is made of (peermessage.tsx draws it), the pure half: a reply as its prose and
// its reviewers' verdicts, and where each turn's step checklist draws. Both are Chat's own rules, given the page's
// messages as chat items.

import type { ChatItem } from "./chatmodel";
import { agentNow, placeStepLists, type PlacedSteps } from "./chatsteplist";
import { splitReviewBlocks } from "./chatverdict";

export type PeerPiece = ReturnType<typeof splitReviewBlocks>[number];

/** `pieces` is a reply's, empty for a prompt; `key` is what stepsPartKey takes. */
export type PeerMessage = { key: string; msg: SessionPeekMessage; pieces: PeerPiece[] };

/** Pure: the page's messages with each reply split into its pieces. */
export function peerMessages(convo: readonly SessionPeekMessage[]): PeerMessage[] {
    return convo.map((msg, i) => ({
        key: `${msg.ts}:${i}`,
        msg,
        pieces: msg.role === "user" ? [] : splitReviewBlocks(msg.text),
    }));
}

/** Pure: each turn's step checklist, by the prose piece it draws in (placeStepLists). */
export function peerStepLists(messages: readonly PeerMessage[], state: string): Map<string, PlacedSteps | null> {
    const items = messages.map(
        ({ key, msg, pieces }): ChatItem =>
            msg.role === "user"
                ? { kind: "you", key, text: msg.text }
                : {
                      kind: "agent",
                      key,
                      parts: pieces.map((p, i) => (p.kind === "prose" ? p : { ...p, key: `${key}#${i}` })),
                  }
    );
    const working = state === "working";
    return placeStepLists(
        items,
        agentNow({ working, active: working || state === "asking", exited: false, background: null })
    );
}

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What each message on a peer agent's page is made of (peermessage.tsx draws it), the pure half: a reply as its prose and
// its reviewers' verdicts, and where each turn's step checklist draws. Both are Chat's own rules, given the page's
// messages as chat items. And what a message is pinned by: its machine sends no record id, so its time and who wrote it.

import type { ChatItem } from "./chatmodel";
import type { PinSource } from "./chatpins";
import { agentNow, placeStepLists, type PlacedSteps } from "./chatsteplist";
import { splitReviewBlocks } from "./chatverdict";
import { peerBoxId } from "./peerblock";

export type PeerPiece = ReturnType<typeof splitReviewBlocks>[number];

/** `pieces` is a reply's, empty for a prompt and for a background task's end ("task"); `key` is what stepsPartKey takes. */
export type PeerMessage = { key: string; msg: SessionPeekMessage; pieces: PeerPiece[] };

/** Pure: the page's messages with each reply split into its pieces. */
export function peerMessages(convo: readonly SessionPeekMessage[]): PeerMessage[] {
    return convo.map((msg, i) => ({
        key: `${msg.ts}:${i}`,
        msg,
        pieces: msg.role === "assistant" ? splitReviewBlocks(msg.text) : [],
    }));
}

/** Pure: each turn's step checklist, by the prose piece it draws in (placeStepLists). */
export function peerStepLists(messages: readonly PeerMessage[], state: string): Map<string, PlacedSteps | null> {
    // a task's end is no part of a turn's list, as Chat's marker is not
    const said = messages.filter(({ msg }) => msg.role !== "task");
    const items = said.map(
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

/** A message's name on the page, the same in every read of it. */
export function peerMsgKey(m: SessionPeekMessage): string {
    return `${m.ts}:${m.role}`;
}

/** What the pins of an agent's page are kept under (chatpinsstore.ts), beside the sessions of this machine. */
export function peerPinSession(machine: string, tab: string): string {
    return peerBoxId(machine, tab);
}

/** Pure: what a message is pinned by, null for one that has no row of buttons: a background task's end, and what the agent
 *  said in the turn under way (`turnFrom`, its first message's time), which the finished turn's answer takes the place of. */
export function peerPinSource(m: SessionPeekMessage, turnFrom: number | undefined): PinSource | null {
    if (m.ts <= 0 || m.role === "task" || (m.role === "assistant" && turnFrom != null && m.ts >= turnFrom)) {
        return null;
    }
    return { uuid: peerMsgKey(m), who: m.role === "user" ? "you" : "agent", text: m.text, at: m.ts };
}

/** What was read of a page, as peerPinStep looks at it (peerblockstore.ts PeerAnswerState). */
type PeerRead = {
    messages: readonly SessionPeekMessage[] | null;
    before: number;
    reading: boolean;
    older: boolean;
    olderErr: string;
};

/** Pure: what to do for a pinned message sent at `at` that the page does not draw: wait for the read on its way, read the
 *  messages before these, or stop, since the last read failed (`tried`: one was made for it) or it is not there. */
export function peerPinStep(read: PeerRead | null, at: number, tried: boolean): "wait" | "older" | "failed" | "gone" {
    if (read == null || read.reading || read.older) {
        return "wait";
    }
    if (tried && read.olderErr !== "") {
        return "failed";
    }
    const oldest = read.messages?.[0]?.ts;
    return oldest == null || read.before <= 0 || oldest < at ? "gone" : "older";
}

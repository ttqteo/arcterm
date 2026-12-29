// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The turns of a conversation: which agent items belong to one, and which of them ends it. The files, boards and canvas peek
// of a turn are drawn once, under its last agent item (chatconversation.tsx), read from every part of the turn. A turn is
// what placeStepLists already means by one (chatsteplist.ts startsTurn): it starts at a message of yours or a card arcterm
// sent, and a compaction, an interruption or a /btw does not end it, so a turn can span several agent items. A background
// task's notice that woke the agent starts one too, so the reply it wakes does not join the turn that ended before it.
//
// A finished turn draws as it did while it ran, its tool lines and short replies in their order. From 2026-12-16 to
// 2026-12-29 it folded into one "Worked for …" line over its last reply; the person took that out, as it hid what the agent
// had said (docs/superpowers/specs/2026-12-16-chat-calm-work-design.md).

import { wakesAgent, type AgentPart, type ChatItem } from "./chatmodel";
import { startsTurn } from "./chatsteplist";

export interface EndedTurn {
    // every agent part of the turn, in order
    parts: readonly AgentPart[];
    // the turn is under way: its files and canvas peek wait for it to end
    live: boolean;
}

export interface TurnEnds {
    // each turn's last agent item key -> the turn
    ends: ReadonlyMap<string, EndedTurn>;
    // every agent item key -> its turn's last agent item key
    endOf: ReadonlyMap<string, string>;
}

/** Pure: the turns of a conversation that hold an agent item. `live` is Chat's `active`: the last turn is under way. */
export function turnEnds(items: readonly ChatItem[], live: boolean): TurnEnds {
    const ends = new Map<string, EndedTurn>();
    const endOf = new Map<string, string>();
    let agents: Extract<ChatItem, { kind: "agent" }>[] = [];
    const close = (underWay: boolean) => {
        const end = agents.at(-1);
        if (end == null) {
            return;
        }
        for (const item of agents) {
            endOf.set(item.key, end.key);
        }
        ends.set(end.key, { parts: agents.flatMap((item) => item.parts), live: underWay });
        agents = [];
    };
    for (const item of items) {
        if (item.kind === "agent") {
            agents.push(item);
        } else if (startsTurn(item) || wakesAgent(item)) {
            close(false);
        }
    }
    close(live);
    return { ends, endOf };
}

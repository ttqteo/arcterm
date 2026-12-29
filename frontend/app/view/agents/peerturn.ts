// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The turn an agent on another machine is in, on its page (peerpane.tsx), the pure half; peerturnstore.ts holds the
// stream. While it works the page draws everything it said in the turn and the reply it is writing; once it is done,
// the page's own read draws the turn as its prompt and its answer.

import { tidyLiveText } from "./chatlive";
import { permissionRowLabel } from "./permissionmodel";

/** Pure: `convo` with the turn under way in place of what was read of it. */
export function withPeerTurn(convo: readonly SessionPeekMessage[], turn: PeerTurn | null): SessionPeekMessage[] {
    const said = turn?.messages ?? [];
    const from = said[0]?.ts;
    const out = from == null ? [...convo] : [...convo.filter((m) => m.ts < from), ...said];
    const live = tidyLiveText(turn?.live ?? "");
    // no time of its own yet: the transcript's copy brings it
    return live.trim() === "" ? out : [...out, { role: "assistant", text: live, ts: 0 }];
}

const PATH_TOOLS: Record<string, string> = { Read: "read" };

/** Pure: what the agent is doing right now, "Working" when no tool runs. `mono` for a command. */
export function peerDoing(turn: PeerTurn): { text: string; mono: boolean } {
    const tool = turn.tool ?? "";
    const arg = (turn.toolarg ?? "").replace(/\s+/g, " ").trim();
    if (tool === "") {
        return { text: "Working…", mono: false };
    }
    if (PATH_TOOLS[tool] != null && arg !== "") {
        return { text: `${PATH_TOOLS[tool]} ${arg.split(/[\\/]/).at(-1)}`, mono: false };
    }
    if (tool === "PowerShell" && arg !== "") {
        return { text: `$ ${arg}`, mono: true };
    }
    return permissionRowLabel({ toolname: tool, summary: arg === "" ? tool : arg, answerable: true });
}

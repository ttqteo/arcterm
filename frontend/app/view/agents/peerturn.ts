// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The turn an agent on another machine is in, on its page (peerpane.tsx), the pure half; peerturnstore.ts holds the
// stream. While it works the page draws everything it said in the turn and the reply it is writing; once it is done,
// the page's own read draws the turn as its prompt and its answer.

import { tidyLiveText } from "./chatlive";
import { unwrapWholePaste } from "./chattagblocks";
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

/** Pure: the conversation with each prompt as the person wrote it: Claude Code records a long one inside a paste tag. */
export function withPromptsAsWritten(convo: readonly SessionPeekMessage[]): SessionPeekMessage[] {
    return convo.map((m) => (m.role === "user" ? { ...m, text: unwrapWholePaste(m.text) } : m));
}

const squash = (text: string) => unwrapWholePaste(text).replace(/\s+/g, " ").trim();
// a prompt this long that matches as far as the machine sent it is the same one, clipped (PageFullText)
const CLIPPED_MIN = 1_000;

/** Pure: whether `read`, a prompt read from the machine, is `sent`, the one this page sent. */
export function isSentPrompt(read: string | undefined, sent: string): boolean {
    const a = squash(read ?? "");
    const b = squash(sent);
    return a !== "" && (a === b || (a.length > CLIPPED_MIN && b.startsWith(a.replace(/\s*(…|\.\.\.)$/, ""))));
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

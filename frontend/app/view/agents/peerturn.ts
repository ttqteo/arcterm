// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The turn an agent on another machine is in, on its page (peerpane.tsx), the pure half; peerturnstore.ts holds the
// stream. While it works the page draws everything it said in the turn and the reply it is writing; once it is done,
// the page's own read draws the turn as its prompt and its answer.

import { tidyLiveText } from "./chatlive";
import { WAKING_LINE } from "./chatpending";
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

/** Pure: the time of the newest message drawn, as its own machine recorded it; 0 with none. */
export function newestTs(convo: readonly SessionPeekMessage[]): number {
    return convo.reduce((max, m) => Math.max(max, m.ts), 0);
}

/** Pure: whether the conversation holds the prompt this page sent. Only one newer than `after`, the newest message drawn at
 *  the send (newestTs), counts: an "ok" sent after an earlier "ok" is not read yet. */
export function sentPromptRead(convo: readonly SessionPeekMessage[], sent: { text: string; after: number }): boolean {
    return convo.some((m) => m.role === "user" && m.ts > sent.after && isSentPrompt(m.text, sent.text));
}

/** Pure: the one line under the conversation while the agent works, as Chat's working line (chatmodel.ts workingLine): the
 *  same words from the send to the end of the turn, whatever it runs. `awaited`: a prompt sent from the page is not in
 *  the conversation yet. Null while it asks, or its machine is out of reach: the page says that in its own place. */
export function peerWorkingLine(o: { state: string; awaited: boolean; offline: boolean }): string | null {
    if (o.offline || o.state === "asking") {
        return null;
    }
    if (o.awaited && o.state === "sleeping") {
        return WAKING_LINE;
    }
    return o.awaited || o.state === "working" ? "Working" : null;
}

const PATH_TOOLS: Record<string, string> = { Read: "read" };

/** Pure: the tool the agent runs right now and on what, the working line's tooltip; null when none runs. */
export function peerDoing(turn: PeerTurn): string | null {
    const tool = turn.tool ?? "";
    const arg = (turn.toolarg ?? "").replace(/\s+/g, " ").trim();
    if (tool === "") {
        return null;
    }
    if (PATH_TOOLS[tool] != null && arg !== "") {
        return `${PATH_TOOLS[tool]} ${arg.split(/[\\/]/).at(-1)}`;
    }
    if (tool === "PowerShell" && arg !== "") {
        return `$ ${arg}`;
    }
    return permissionRowLabel({ toolname: tool, summary: arg === "" ? tool : arg, answerable: true }).text;
}

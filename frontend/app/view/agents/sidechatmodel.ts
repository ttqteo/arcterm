// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The side chat on the right rail (Ask privately; pkg/sidechat holds the calls): the pure half. What the pane sends along
// with a question (turnLines), how it words the passage and the state of a turn, and when the tab's dot and the answer's
// one button are on. sidechatstore.ts holds the threads and makes the calls; railaskpane.tsx draws it.

import type { AgentEntry } from "./agentsviewmodel";

// the turns sent with a question: wavesrv cuts them again to its own cap (pkg/sidechat CapTurns)
const MAX_TURNS = 20;

// the states of a SideChatMessage (wshrpc.SideChatState_*)
const QUEUED = "queued";
const ANSWERING = "answering";

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

/** Pure: the agent's recent turns as Chat draws them, oldest first and one line each: what the person said, what the
 *  agent said and its tool calls ("ran: read auth.ts"). The side chat reads these in place of the transcript, so an
 *  agent of any runtime can be asked about. What a picture or a paste brought along, a slash command, a notice and an
 *  API error's line are no turn and are left out. Only the last `max` lines are kept; the length of one line is
 *  wavesrv's to cut, with the rest of the cap. */
export function turnLines(entries: readonly AgentEntry[], max = MAX_TURNS): string[] {
    const out: string[] = [];
    for (let i = entries.length - 1; i >= 0 && out.length < max; i--) {
        const e = entries[i];
        let line = "";
        if (e.kind === "user") {
            line = oneLine(e.text.split(/\n\s*Attached images:/)[0]);
            line = line === "" ? "" : `person: ${line}`;
        } else if (e.kind === "message" && e.apiError !== true) {
            line = oneLine(e.text);
            line = line === "" ? "" : `agent: ${line}`;
        } else if (e.kind === "action") {
            line = `ran: ${oneLine(`${e.verb} ${e.target}`)}`;
        }
        if (line !== "") {
            out.unshift(line);
        }
    }
    return out;
}

/** Pure: a passage as the pane draws it. Its own line breaks are kept — the pane folds it to three lines with CSS and
 *  opens it in place, so flattening it here would lose the shape of what was selected — and the blank space around it,
 *  and at the end of each line, is dropped. */
export function quoteText(text: string): string {
    return text
        .split("\n")
        .map((line) => line.replace(/[ \t]+$/, ""))
        .join("\n")
        .trim();
}

/** Pure: the line under a turn that has not answered yet. A queued question says it waits for a slot and shows no clock,
 *  since seconds that stand still read as a hang; an answering one counts from the call's own start (`startts`), not
 *  from when it was asked. `dot` is the green dot of a call that is running. Null for a turn that is done or failed. */
export function stateLine(msg: SideChatMessage, now: number): { dot: boolean; text: string } | null {
    if (msg.state === QUEUED) {
        return { dot: false, text: "Waiting for a slot" };
    }
    if (msg.state === ANSWERING) {
        if (msg.startts == null || msg.startts <= 0) {
            return { dot: true, text: "Answering" };
        }
        return { dot: true, text: `Answering · ${Math.max(0, Math.floor((now - msg.startts) / 1000))} s` };
    }
    return null;
}

// how far a turn has got: a turn only goes forward, and the two ends are the same step
const STEP: Record<string, number> = { [QUEUED]: 0, [ANSWERING]: 1, done: 2, failed: 2 };
const stepOf = (state: string): number => STEP[state] ?? 0;

/** Pure: the message is further along than `state`, so what carries `state` is older news (an event that reached the
 *  window after a later one, or a read that was answered before the events it missed). */
export function isBeyond(msg: SideChatMessage, state: string): boolean {
    return stepOf(msg.state) > stepOf(state);
}

/** Pure: the message after one sidechat:update. The update carries the message's whole state (the answer so far, never
 *  a delta), so the answer and the error are replaced, and the start and end times it leaves out are kept; the question,
 *  the quote and the token count are not in an update and stay. An update that is behind the message changes nothing:
 *  the message itself comes back. */
export function applyUpdate(msg: SideChatMessage, upd: SideChatUpdateData): SideChatMessage {
    if (isBeyond(msg, upd.state)) {
        return msg;
    }
    return {
        ...msg,
        state: upd.state,
        answer: upd.answer,
        error: upd.error,
        startts: upd.startts ?? msg.startts,
        endts: upd.endts ?? msg.endts,
    };
}

/** Pure: a turn of this thread is queued or answering, which is the tab's green dot. */
export function threadBusy(thread: SideChatThread | null | undefined): boolean {
    return (thread?.messages ?? []).some((m) => m.state === QUEUED || m.state === ANSWERING);
}

/** Pure: Esc in the Ask box takes the staged passage back. Only when a passage is staged, the box holds no words (spaces
 *  alone are none) and no turn is running; otherwise the box keeps its own Esc and the key travels on as it always did, so
 *  a person who has typed a question never loses it to the key. */
export function escTakesQuoteBack(quote: string | undefined, draft: string, locked: boolean): boolean {
    return quote != null && quote !== "" && draft.trim() === "" && !locked;
}

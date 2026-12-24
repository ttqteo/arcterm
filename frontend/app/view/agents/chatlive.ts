// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The reply a Claude agent is writing, in Chat, the pure half (chatlivestore.ts holds the stream). The arc mod's
// turn.step hook (claude/arc-mod/hooks/live-core.ts) keeps the text of each block of the response under way in
// ~/.arc/live/<session id>.json, and wavesrv streams that file here. A block draws as a prose part at the end of the
// conversation until the transcript holds it: then the transcript's copy, drawn the same way in the same place, takes over.
//
// Text cut mid-stream is made safe to draw: a code fence still open is closed (one that draws as a card, such as
// arc-visual or arc-review, is left out until it closes), and a highlight mark still open is dropped until it closes.

import { parseMarks } from "../../../../claude/skim-mod/hooks/highlight-core";
import type { AgentState } from "./agentsviewmodel";
import type { AgentPart, ChatItem } from "./chatmodel";
import type { PendingMessage } from "./chatpending";
import { REVIEW_LANG, splitReviewBlocks } from "./chatverdict";
import { VISUAL_LANG } from "./chatvisual";
import { JUDGE_LANG, PAIR_LANG } from "./pairblocks";

/** A done reply stays this long for the transcript's copy of it to land (the append read waits up to 3 s). */
export const LIVE_LINGER_MS = 8000;

/** A reply still streaming that has not changed for this long is a session that stopped mid-write. */
export const LIVE_STALE_MS = 60_000;

export type LiveKind = "text" | "thinking";

export interface LiveBlock {
    index: number;
    kind: LiveKind;
    text: string;
}

/** The live reply file's content: live-core.ts LiveReply. */
export interface LiveReply {
    turn: string;
    step: number;
    blocks: LiveBlock[];
    done: boolean;
    at: number;
}

/** Pure: whether the agent has a live reply to stream: a Claude agent (only its arc mod writes one) with a transcript. */
export function streamsLiveReply(agent: { agent?: string; transcriptPath?: string }): boolean {
    return (agent.agent || "claude").toLowerCase() === "claude" && !!agent.transcriptPath?.endsWith(".jsonl");
}

/** Pure: the file's text as a reply, or null when it is none (empty, not JSON, another shape). */
export function parseLiveReply(text: string): LiveReply | null {
    if (text.trim() === "") {
        return null;
    }
    let raw: any;
    try {
        raw = JSON.parse(text);
    } catch {
        return null;
    }
    if (raw == null || typeof raw !== "object" || !Array.isArray(raw.blocks) || typeof raw.at !== "number") {
        return null;
    }
    const blocks: LiveBlock[] = raw.blocks.filter(
        (b: any) =>
            b != null &&
            typeof b.index === "number" &&
            (b.kind === "text" || b.kind === "thinking") &&
            typeof b.text === "string"
    );
    return {
        turn: typeof raw.turn === "string" ? raw.turn : "",
        step: typeof raw.step === "number" ? raw.step : 0,
        blocks,
        done: raw.done === true,
        at: raw.at,
    };
}

/** Pure: whether a reply read at `now` is still worth drawing: one streaming that has moved in LIVE_STALE_MS, or one
 *  done less than LIVE_LINGER_MS ago. */
export function liveFresh(reply: LiveReply, now: number): boolean {
    return now - reply.at < (reply.done ? LIVE_LINGER_MS : LIVE_STALE_MS);
}

// How often a reply being written is drawn again. The arc mod rewrites the live file about every 100 ms while Claude
// streams, and every change drew the conversation's whole last group again, the turn's tool lines and all: on a long
// session that was 48 to 52% of the main thread while a reply streamed, against 16% with nothing streaming, and 31% with
// this limit (headless Chrome, dev build, the file written 9 times a second, 2026-11-30; 250 ms read no better). Words
// that arrive 6 or 7 times a second read as streaming just the same.
export const LIVE_DRAW_MS = 150;

/** Pure: how long a reply that arrived at `now` waits before it is drawn (0: draw it now), given the reply on screen
 *  and when it was drawn. One that ended, and the first of a turn or of a step, is drawn at once. */
export function liveDrawWait(reply: LiveReply, shown: LiveReply | null, drawnAt: number, now: number): number {
    if (reply.done || shown == null || shown.turn !== reply.turn || shown.step !== reply.step) {
        return 0;
    }
    return Math.max(0, drawnAt + LIVE_DRAW_MS - now);
}

/** Pure: when a reply stops being fresh (liveFresh), for the store's timer. */
export function liveExpiresAt(reply: LiveReply): number {
    return reply.at + (reply.done ? LIVE_LINGER_MS : LIVE_STALE_MS);
}

/** Pure: whether the session records what Claude says between tool calls as a summary in a thinking block
 *  (thinkingDisplay "updates"; transcriptprojection.ts isNarration): read from the last assistant record of `lines`
 *  that says. Only then does a thinking block of the live reply draw, since real thinking streams no text there. */
export function narratesThinking(lines: readonly string[]): boolean {
    for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i];
        if (!line.includes('"thinkingDisplay"')) {
            continue;
        }
        try {
            const rec = JSON.parse(line);
            if (rec?.type === "assistant" && typeof rec.thinkingDisplay === "string") {
                return rec.thinkingDisplay === "updates";
            }
        } catch {
            // a line that does not parse says nothing
        }
    }
    return false;
}

/** Pure: whether a message you sent starts the turn under way and has not landed: a plain message (no command) sent
 *  while the agent was idle. The reply then belongs after its bubble, which is drawn under the conversation until it
 *  lands, so the reply waits for it rather than draw above it. */
export function awaitsOwnMessage(pending: readonly PendingMessage[]): boolean {
    return pending.some((p) => p.kind == null && !p.queued);
}

/** Pure: whether the conversation's last turn is the one under way (`active`: its last stretch open, its files card
 *  held back) and whether its tools run (`working`). While a message you sent an idle agent has not landed
 *  (awaitsOwnMessage), the agent already works on it but the last turn drawn is the one before, which is over: drawn
 *  as live, its files card folded away at the send and opened again as the message landed (up to 3 s later). A message
 *  queued while the agent worked leaves the last turn live. */
export function liveTurn(state: AgentState, pending: readonly PendingMessage[]): { active: boolean; working: boolean } {
    const before = awaitsOwnMessage(pending);
    return { active: state !== "idle" && !before, working: state === "working" && !before };
}

/** How long the working line outlasts the agent's working while it hands over to a queued message (nextWorkingHold). */
export const WORKING_HOLD_MS = 4000;

/** How long after a Queued bubble was last up its message still counts as just taken, for nextWorkingHold. */
export const QUEUED_TAKEN_MS = 2000;

/** The working line kept on screen after the agent stopped reading working, and until when. */
export interface WorkingHold {
    line: string;
    until: number;
}

/** Pure: the hold on the working line for this draw. A message queued while the agent worked is taken only after the
 *  turn ends: its Stop reports idle, then the queued message's prompt reports working a second or two later. Drawn as
 *  it came, the working line went out, the message's bubble dropped into the space it left, and the line came back.
 *  So when the working line goes (`prev` was up, `line` is null) while a Queued bubble is up or was just taken
 *  (`queued`), the old line stays up to WORKING_HOLD_MS; working again ends the hold, and so does its time. */
export function nextWorkingHold(
    prev: string | null,
    line: string | null,
    queued: boolean,
    hold: WorkingHold | null,
    now: number
): WorkingHold | null {
    if (line != null) {
        return null;
    }
    if (hold != null) {
        return now < hold.until ? hold : null;
    }
    return prev != null && queued ? { line: prev, until: now + WORKING_HOLD_MS } : null;
}

const FENCE = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/;
// the fences that draw as a card (an arc-visual page, a pair's list, a judge's marks, a reviewer's verdict): left out
// until they close, so a half-written one never shows as code first
const HELD_LANGS: ReadonlySet<string> = new Set([VISUAL_LANG, PAIR_LANG, JUDGE_LANG, REVIEW_LANG]);

/** Pure: text cut mid-stream made safe to draw. An open fence is closed, or, for one that draws as a card
 *  (HELD_LANGS), left out; an open `==` mark on the last line is dropped. */
export function tidyLiveText(text: string): string {
    const lines = text.split("\n");
    let open: { at: number; fence: string; held: boolean } | null = null;
    lines.forEach((line, i) => {
        const m = FENCE.exec(line);
        if (m == null) {
            return;
        }
        if (open == null) {
            open = { at: i, fence: m[1], held: HELD_LANGS.has(m[2]) };
        } else if (m[1][0] === open.fence[0] && m[1].length >= open.fence.length && m[2] === "") {
            open = null;
        }
    });
    const fence = open as { at: number; fence: string; held: boolean } | null;
    if (fence != null) {
        if (fence.held) {
            return lines.slice(0, fence.at).join("\n").trimEnd();
        }
        return `${text}${text.endsWith("\n") ? "" : "\n"}${fence.fence}`;
    }
    return dropOpenMark(text);
}

// the last line's marks pair up; an odd one out is a mark still being written: it goes, and its text stays
function dropOpenMark(text: string): string {
    const nl = text.lastIndexOf("\n");
    const head = text.slice(0, nl + 1);
    const last = text.slice(nl + 1);
    const count = last.split("==").length - 1;
    if (count % 2 === 0) {
        return text;
    }
    const at = last.lastIndexOf("==");
    return head + last.slice(0, at) + last.slice(at + 2);
}

// what two copies of one reply share: the text without its marks (the transcript's copy is stored without them) and
// with its whitespace runs as one space
function sameText(s: string): string {
    return parseMarks(s).clean.replace(/\s+/g, " ").trim();
}

/** Pure: the reply's blocks to draw, as text, in order: each with text, a thinking one only where the session narrates
 *  in thinking blocks. */
export function liveTexts(reply: LiveReply | null, narrates: boolean): string[] {
    if (reply == null) {
        return [];
    }
    return reply.blocks.filter((b) => b.text.trim() !== "" && (b.kind === "text" || narrates)).map((b) => b.text);
}

// a live text as the transcript's copy will be cut (chatmodel.ts chatItems): prose, and a verdict card for each closed
// ```arc-review block. `index` is the entry the text will likely be, so the card keeps its key when the copy lands
function liveParts(raw: string, index: number): AgentPart[] {
    const text = tidyLiveText(raw);
    const pieces = text.includes(REVIEW_LANG) ? splitReviewBlocks(text) : [];
    const blocks = pieces.filter((p) => p.kind === "verdict").length;
    if (blocks === 0) {
        return [{ kind: "prose", text, live: true }];
    }
    let n = 0;
    return pieces.map((p) =>
        p.kind === "prose"
            ? { kind: "prose", text: p.text, live: true }
            : {
                  kind: "verdict",
                  key: blocks > 1 ? `verdict:${index}.${n++}` : `verdict:${index}`,
                  verdict: p.verdict,
                  live: true,
              }
    );
}

/** Pure: `items` with the live texts the transcript does not hold yet drawn at the end, as parts (liveParts) of the last
 *  agent group, or of a group of their own after your message. A text counts as held when a prose part of the
 *  conversation's last agent group reads the same, or, for a reply the transcript cut around an ```arc-review block,
 *  when every piece of prose around its verdicts does and the group holds a verdict. The last agent group is looked for
 *  past the messages after it: a message you send as a reply ends lands in the transcript while the live file
 *  still holds that reply (it lingers LIVE_LINGER_MS, or until the next turn writes), and its copy would otherwise draw
 *  again under your message. A new reply that reads the same as the one before it then waits for the transcript's copy.
 *  `nextIndex` (the number of entries) keys a new group as the transcript's will be keyed once its first entry lands,
 *  so the row stays the same element. */
export function withLiveReply(items: ChatItem[], texts: readonly string[], nextIndex: number): ChatItem[] {
    if (texts.length === 0) {
        return items;
    }
    const last = items[items.length - 1];
    const group = last?.kind === "agent" ? last : null;
    let before: AgentPart[] = [];
    for (let i = items.length - 1; i >= 0; i--) {
        const item = items[i];
        if (item.kind === "agent") {
            before = item.parts;
            break;
        }
    }
    const stored = before.filter((p) => !(p.kind === "prose" && p.live === true));
    const held = new Set(stored.flatMap((p) => (p.kind === "prose" ? [sameText(p.text)] : [])));
    const hasVerdict = stored.some((p) => p.kind === "verdict");
    // the transcript cuts a reply around an ```arc-review block (chatmodel.ts chatItems): its prose before and after are
    // parts of their own beside the verdict card, so the reply is held when those pieces are, not as one text
    const isHeld = (t: string): boolean => {
        if (held.has(sameText(t))) {
            return true;
        }
        if (!hasVerdict || !t.includes(REVIEW_LANG)) {
            return false;
        }
        const pieces = splitReviewBlocks(t);
        return (
            pieces.some((p) => p.kind === "verdict") &&
            pieces.every((p) => p.kind !== "prose" || held.has(sameText(p.text)))
        );
    };
    const parts: AgentPart[] = texts.filter((t) => !isHeld(t)).flatMap((text, i) => liveParts(text, nextIndex + i));
    if (parts.length === 0) {
        return items;
    }
    if (group != null) {
        return [...items.slice(0, -1), { ...group, parts: [...group.parts, ...parts] }];
    }
    return [...items, { kind: "agent", key: `agent:${nextIndex}`, parts }];
}

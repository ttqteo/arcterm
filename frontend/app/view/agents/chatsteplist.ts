// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The pure model of Chat's step checklist: a ```arc-steps block in a Claude agent's reply, one step per line
// (`[x]` done, `[>]` being worked on, `[ ]` not started, `[!]` blocked, `[-]` skipped), drawn as one list per turn
// (docs/superpowers/specs/2026-11-13-chat-task-checklist-design.md). This module parses a block, finds the blocks in a
// reply, and decides, for a whole conversation, where each turn's list is drawn and what it shows. No React: the view is
// chatsteplistview.tsx, and transcriptprojection.ts reads the latest block for the card's done/total chip.

import type { ChatItem } from "./chatmodel";

export const STEPS_LANG = "arc-steps";

export type StepState = "done" | "working" | "pending" | "blocked" | "skipped";

export interface Step {
    text: string;
    state: StepState;
    // why a blocked or skipped step is one, when the agent said: what follows the line's last ` | `
    note?: string;
}

// `[/]` and `[~]` are how some task lists write "in progress". Any other marker reads as not started (parseSteps): a
// marker we do not know must not drop its step from the list
const MARKER_STATE: Record<string, StepState> = {
    x: "done",
    X: "done",
    ">": "working",
    "/": "working",
    "~": "working",
    " ": "pending",
    "!": "blocked",
    "-": "skipped",
};
const STATE_MARKER: Record<StepState, string> = { done: "x", working: ">", pending: " ", blocked: "!", skipped: "-" };

const NOTE_SEP = " | ";

// `[x] text`, `[>] text`, `[ ] text`, any one character or none between the brackets; leading and trailing blanks are not part of the step. A list bullet before the
// marker (`- [ ]`, `* [x]`, `1. [>]`), as a Markdown task list writes it, is read past: an agent writing that form got
// a code block where its checklist should have been
const STEP_LINE = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?\[([^\]]?)\]\s+(\S.*?)\s*$/;

function stepOf(marker: string, line: string): Step {
    const state = MARKER_STATE[marker] ?? "pending";
    // only these two carry a reason: a ` | ` in any other step is part of its text
    if (state === "blocked" || state === "skipped") {
        const at = line.lastIndexOf(NOTE_SEP);
        const text = at < 0 ? "" : line.slice(0, at).trim();
        const note = at < 0 ? "" : line.slice(at + NOTE_SEP.length).trim();
        if (text !== "" && note !== "") {
            return { text, state, note };
        }
    }
    return { text: line, state };
}

/** Pure: a block's steps, in order. A line that does not parse is skipped; [] when none does. */
export function parseSteps(raw: string): Step[] {
    const steps: Step[] = [];
    for (const line of raw.split(/\r?\n/)) {
        const m = STEP_LINE.exec(line);
        if (m != null) {
            steps.push(stepOf(m[1], m[2]));
        }
    }
    return steps;
}

/** Pure: a list as one string, the same for two blocks that list the same steps in the same states. */
export function stepsKey(steps: readonly Step[]): string {
    return steps
        .map((s) => `[${STATE_MARKER[s.state]}] ${s.text}${s.note != null ? NOTE_SEP + s.note : ""}`)
        .join("\n");
}

// a fence opening (``` or ~~~, three or more, at most three spaces in) and its info string's first word
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/;

/** A top-level fence of a reply: its info string's first word, its body, and whether a closing line ended it. */
export interface TopFence {
    lang: string;
    body: string;
    closed: boolean;
}

/**
 * Pure: the top-level fences of a reply, in order. A fence closes on a line of the same character at least as long, so a
 * block quoted inside a longer fence (a skill showing the format) is not one; a fence left open runs to the end, as
 * Markdown draws it. pkg/agentpair/blocks.go fencesOf reads arc-pair and arc-judge with the same rules.
 */
export function topFencesOf(text: string): TopFence[] {
    const out: TopFence[] = [];
    let open: { fence: string; lang: string; body: string[] } | null = null;
    for (const line of text.split(/\r?\n/)) {
        if (open == null) {
            const m = FENCE_OPEN.exec(line);
            if (m != null) {
                open = { fence: m[1], lang: m[2], body: [] };
            }
            continue;
        }
        const close = FENCE_CLOSE.exec(line);
        if (close != null && close[1][0] === open.fence[0] && close[1].length >= open.fence.length) {
            out.push({ lang: open.lang, body: open.body.join("\n"), closed: true });
            open = null;
            continue;
        }
        open.body.push(line);
    }
    if (open != null) {
        out.push({ lang: open.lang, body: open.body.join("\n"), closed: false });
    }
    return out;
}

/**
 * Pure: a reply with its top-level fences of the given languages cut out (fence lines and body), by topFencesOf's rules,
 * and the blank lines a cut leaves collapsed to one. Other fences, a quoted one included, are kept as written.
 */
export function withoutFences(text: string, langs: readonly string[]): string {
    if (!langs.some((l) => text.includes(l))) {
        return text;
    }
    const out: string[] = [];
    let open: { fence: string; drop: boolean } | null = null;
    for (const line of text.split(/\r?\n/)) {
        if (open == null) {
            const m = FENCE_OPEN.exec(line);
            if (m != null) {
                open = { fence: m[1], drop: langs.includes(m[2]) };
            }
            if (open == null || !open.drop) {
                out.push(line);
            }
            continue;
        }
        const close = FENCE_CLOSE.exec(line);
        const closes = close != null && close[1][0] === open.fence[0] && close[1].length >= open.fence.length;
        if (!open.drop) {
            out.push(line);
        }
        if (closes) {
            open = null;
        }
    }
    return out
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/**
 * Pure: the bodies of the top-level ```arc-steps fences in a reply, in order (topFencesOf); a block still being written
 * counts.
 */
export function stepBlocksOf(text: string): string[] {
    if (!text.includes(STEPS_LANG)) {
        return [];
    }
    return topFencesOf(text)
        .filter((f) => f.lang === STEPS_LANG)
        .map((f) => f.body);
}

/** Pure: the steps of the last block in a reply that lists any, or null when none does. */
export function lastStepsOf(text: string): Step[] | null {
    const blocks = stepBlocksOf(text);
    for (let i = blocks.length - 1; i >= 0; i--) {
        const steps = parseSteps(blocks[i]);
        if (steps.length > 0) {
            return steps;
        }
    }
    return null;
}

/**
 * How a list's `[>]` step draws. `live`: the agent works on the turn, so the step pulses. `waiting`: the agent waits on
 * you (a permission prompt, a question) in that turn, so the step keeps its green ring, still. `background`: the turn
 * ended while work it started still runs (a build, a subagent), which wakes the agent when it is done, so the step keeps
 * the still ring and says it waits. `over`: the agent is idle with nothing running, or ended, or a later turn began, so
 * the step draws as not finished.
 */
export type StepsPhase = "live" | "waiting" | "background" | "over";

/** What the agent is doing now, as ChatConversation knows it. */
export type AgentNow = "working" | "waiting" | "background" | "idle";

/** Pure: what the agent is doing now, for its step list. `background` is what its row in the tree reads
 *  (bgactivity.ts): a command at work or one that only watches, either of which goes on after the turn. */
export function agentNow(a: {
    working: boolean;
    active: boolean;
    exited: boolean;
    background: "working" | "waiting" | null;
}): AgentNow {
    if (a.working) {
        return "working";
    }
    if (a.active) {
        return "waiting";
    }
    return a.background != null && !a.exited ? "background" : "idle";
}

/** A turn's list where it is drawn: at the block whose steps read `anchor`, showing the turn's latest `steps`. */
export interface PlacedSteps {
    anchor: string;
    steps: Step[];
    phase: StepsPhase;
}

/** The prose part a block sits in, as ChatConversation keys it (drawPart): `<item key>#<part index>`. */
export function stepsPartKey(itemKey: string, part: number): string {
    return `${itemKey}#${part}`;
}

// a message of yours starts a turn (a command, a prompt arcterm typed for you), except a /btw: its side answer does not
// reach the agent's work, and neither does the link to its side chat
export function startsTurn(item: ChatItem): boolean {
    if (item.kind === "sent") {
        return true;
    }
    return (
        item.kind === "you" && !("btw" in item && item.btw != null) && !("sideChat" in item && item.sideChat != null)
    );
}

/**
 * Pure: where each turn's list is drawn. A turn runs from one of your messages to the next; a marker inside it (a
 * compaction, a background task's notification, an interruption) does not end it. The list is drawn at the first block
 * of the turn that lists a step and shows the turn's last such block. The map holds, for each prose part with such a
 * block, its turn's list when the list is drawn there, or null when its blocks draw nothing. Only the last turn can be
 * live, waiting or on its background work, and only while the agent has not exited.
 */
export function placeStepLists(items: readonly ChatItem[], now: AgentNow): Map<string, PlacedSteps | null> {
    const out = new Map<string, PlacedSteps | null>();
    let turn: PlacedSteps | null = null;
    for (const item of items) {
        if (startsTurn(item)) {
            turn = null;
            continue;
        }
        if (item.kind !== "agent") {
            continue;
        }
        for (const [p, part] of item.parts.entries()) {
            if (part.kind !== "prose") {
                continue;
            }
            const key = stepsPartKey(item.key, p);
            for (const raw of stepBlocksOf(part.text)) {
                const steps = parseSteps(raw);
                if (steps.length === 0) {
                    continue;
                }
                if (turn == null) {
                    turn = { anchor: stepsKey(steps), steps, phase: "over" };
                    out.set(key, turn);
                    continue;
                }
                turn.steps = steps;
                if (!out.has(key)) {
                    out.set(key, null);
                }
            }
        }
    }
    // the list of the turn under way: the last turn, when nothing of yours came after it
    if (turn != null) {
        turn.phase = now === "working" ? "live" : now === "idle" ? "over" : now;
    }
    return out;
}

/** A step's state as drawn: `unfinished` is a `[>]` step whose turn is over, `background` one whose turn ended on work
 *  that still runs. */
export type ShownStepState = StepState | "unfinished" | "background";

/**
 * How a step draws, once the list's phase is applied. A `[>]` step of a turn that is over draws as not finished, apart
 * from the steps nobody began: an agent that stopped on a step often leaves it `[>]` without saying why.
 */
export function shownState(state: StepState, phase: StepsPhase): ShownStepState {
    if (state !== "working") {
        return state;
    }
    return phase === "over" ? "unfinished" : phase === "background" ? "background" : state;
}

/** Pure: the line under a step: why it is blocked or skipped. A blocked step with no reason still says it is blocked. */
export function stepNote(step: Step): string | null {
    if (step.state === "blocked") {
        return step.note != null ? `Blocked: ${step.note}` : "Blocked";
    }
    if (step.state === "skipped") {
        return step.note != null ? `Skipped: ${step.note}` : null;
    }
    return null;
}

/** Pure: a key for each step of a list, stable while the step stays in it: its text, with a count for a repeat. */
export function stepKeys(steps: readonly Step[]): string[] {
    const seen = new Map<string, number>();
    return steps.map((s) => {
        const n = seen.get(s.text) ?? 0;
        seen.set(s.text, n + 1);
        return n === 0 ? s.text : `${s.text}\u0000${n}`;
    });
}

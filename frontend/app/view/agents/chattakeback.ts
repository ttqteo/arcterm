// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Taking a sent message back into the chat box, the way Claude Code's own box does it. Chat types a message into the
// agent's terminal, so a message Claude has not taken yet sits in Claude Code, not here: ↑ in Claude Code's box takes
// its queued messages back without stopping the turn (v2.1.69 on), and Esc before any reply stops the turn and puts the
// prompt back in its box (v2.1.83 on). Chat sends that key, waits until the text shows in Claude Code's box, clears the
// box there and puts the text in its own. A text that never shows (Claude took it, or answered first) is left alone.
// The keys and the screen are chattakebackstore.ts's; these are the rules.

import type { AgentEntry, AgentState } from "./agentsviewmodel";
import { stripResultLines } from "./chatinitiative";
import { joinPastes, PASTE_FROM, splitPastes } from "./chatpastes";
import type { PendingMessage } from "./chatpending";
import { splitTagged, unwrapWholePaste } from "./chattagblocks";
import { splitRules } from "./tuiscreen";

/** Pure: a message of yours as it was sent, from its transcript record: without the result lines Arc put in front of it,
 *  and out of the paste Claude Code wraps a whole multi-line message in, the paste tags it escaped inside put back. Read
 *  raw, a take-back put Claude Code's wrapper in the chat box, and the message sent again went in wrapped twice, which
 *  its pending bubble never matched (2026-11-23). */
export function sentText(text: string): string {
    return unwrapWholePaste(stripResultLines(text));
}

/** What a key takes back: `queued`, the messages sent while Claude worked (↑ in Claude Code's box); `interrupt`, the
 *  message that started a turn Claude has not answered yet (Esc in Claude Code's box stops it). `ids` are the pending
 *  bubbles that go with it. */
export interface TakeBack {
    kind: "queued" | "interrupt";
    ids: string[];
    texts: string[];
}

/** What Esc or ↑ in an empty chat box takes back, or null when nothing comes back (the composer then stops the turn for
 *  Esc, and ↑ recalls the history). Only while Claude works: idle, nothing waits; asking, the keys belong to its dialog.
 *  Esc stops the turn, as it does in Claude Code's box, which puts the queued messages (plain ones: Claude Code leaves
 *  commands queued) back in its box, or with none, the message that started a turn with no answer yet. ↑ takes the
 *  queued messages back and the turn runs on; it never stops a turn. */
export function takeBackPlan(
    key: "Escape" | "ArrowUp",
    pending: PendingMessage[],
    entries: AgentEntry[] | null,
    state: AgentState
): TakeBack | null {
    if (state !== "working") {
        return null;
    }
    const queued = pending.filter((p) => p.kind == null && p.queued === true);
    if (queued.length > 0) {
        const kind = key === "Escape" ? "interrupt" : "queued";
        return { kind, ids: queued.map((p) => p.id), texts: queued.map((p) => p.text) };
    }
    if (key !== "Escape") {
        return null;
    }
    const sending = pending.filter((p) => p.kind == null && p.queued !== true);
    if (sending.length > 0) {
        return { kind: "interrupt", ids: sending.map((p) => p.id), texts: sending.map((p) => p.text) };
    }
    const last = entries?.[entries.length - 1];
    if (last?.kind === "user") {
        // what comes back into the box is what the person wrote: not the result lines Arc put in front of it, nor the
        // paste Claude Code wrapped it in
        return { kind: "interrupt", ids: [], texts: [sentText(last.text)] };
    }
    return null;
}

/** How a take-back ended: `done` put the text back; `busy` found another take-back of this agent's still running; `none`
 *  never saw the text in Claude Code's box (Claude took it, or answered first), so nothing came back; `stuck` saw it but
 *  the box would not clear, and left it where it was. */
export type TakeBackResult = "done" | "busy" | "none" | "stuck";

/** Pure: whether a queued message's × drops its bubble once its take-back ends. `none`: Claude Code's box never showed
 *  the text, so Claude Code does not hold it (it took it, or never got it: a message typed into a dialog), and a bubble
 *  left up would read Queued with nothing behind it, which no press of × could clear. `stuck` and `busy` leave the text
 *  in Claude Code's queue, where the bubble says it is. */
export function cancelDropsBubble(result: TakeBackResult): boolean {
    return result === "done" || result === "none";
}

// a rule of Claude Code's input box: a row of ─ alone
const isRule = (row: string): boolean => {
    const t = row.trim();
    return t.length >= 8 && /^─+$/.test(t);
};

// The rules come back joined to the row after them (tuiscreen.ts splitRules): with no rule standing alone, no box was
// ever found, and every send pressed Enter at once with nothing to check it (2026-11-13: 36 of 36 sends logged
// echo=unknown).

/** The rows of Claude Code's input box at the foot of the screen: between the last two rules. null when the screen shows
 *  no box (a dialog covers it). The conversation above holds your messages too, so only these rows say what the box
 *  holds. */
export function inputBoxRows(screen: string[]): string[] | null {
    const lines = splitRules(screen);
    let bottom = -1;
    for (let i = lines.length - 1; i >= 0; i--) {
        if (!isRule(lines[i])) {
            continue;
        }
        if (bottom < 0) {
            bottom = i;
            continue;
        }
        return lines.slice(i + 1, bottom);
    }
    return null;
}

const squash = (s: string): string => s.replace(/\s+/g, "");

/** Whether Claude Code's box holds the taken-back text: the start of its first line (wrapping aside), or the placeholder
 *  Claude Code shows for a pasted one. */
export function boxHolds(lines: string[], texts: string[]): boolean {
    const rows = inputBoxRows(lines);
    if (rows == null) {
        return false;
    }
    const box = squash(rows.map((r) => r.replace(/^\s*❯/, "")).join(""));
    if (box.includes("[Pastedtext")) {
        return true;
    }
    const first = squash((texts[0] ?? "").split("\n")[0]).slice(0, 30);
    return first !== "" && box.includes(first);
}

// the end of a typed text that has to show in the box: enough to tell it from what the box held before
const TYPED_TAIL = 24;

/** Whether Claude Code's box shows the end of `text` just typed or pasted into it (wrapping aside), or the placeholder
 *  it draws for a paste: its input reader has taken all of it, so an Enter written now is a chunk of its own. null when
 *  the screen shows no box (a dialog covers it), when there is nothing to wait for. */
export function boxShowsTyped(lines: string[], text: string): boolean | null {
    const rows = inputBoxRows(lines);
    if (rows == null) {
        return null;
    }
    const box = squash(rows.map((r) => r.replace(/^\s*❯/, "")).join("")).normalize("NFC");
    if (box.includes("[Pastedtext")) {
        return true;
    }
    const tail = squash(text).normalize("NFC").slice(-TYPED_TAIL);
    return tail === "" || box.includes(tail);
}

/** What Claude Code's box shows of a text a send just typed: `shown`, all of it (boxShowsTyped); `absent`, the box is on
 *  screen and empty, so none of it has reached Claude Code yet; `other`, the box holds something that is not the text
 *  (part of it, a draft, a bash-mode prompt drawn its own way); `unknown`, no screen or no box to read. Only `absent`
 *  says the text is missing: anything else in the box may be how it draws the text. */
export type TypedEcho = "shown" | "absent" | "other" | "unknown";

export function typedEcho(lines: string[] | null, text: string): TypedEcho {
    if (lines == null) {
        return "unknown";
    }
    const shows = boxShowsTyped(lines, text);
    if (shows == null) {
        return "unknown";
    }
    if (shows) {
        return "shown";
    }
    const rows = inputBoxRows(lines) ?? [];
    return squash(rows.map((r) => r.replace(/^\s*❯/, "")).join("")) === "" ? "absent" : "other";
}

// a message as a draft: its typed text and the pastes it carried, folded back into chips. A sent message has its pastes
// written out at its end as <pasted_content from="chat"> blocks (chatpastes.ts expandPastes); a draft (a failed send's
// text) keeps them as chips already. Anything else after or between them stays text, as it was.
function asDraft(text: string): { body: string; pastes: string[] } {
    const draft = splitPastes(text);
    if (draft.pastes.length > 0) {
        return draft;
    }
    const parts = splitTagged(text);
    let end = parts.length;
    while (end > 0) {
        const p = parts[end - 1];
        if (p.kind !== "tag" || p.tag !== "pasted_content" || p.attrs.from !== PASTE_FROM) {
            break;
        }
        end--;
    }
    const head = parts.slice(0, end);
    if (end === parts.length || head.length > 1 || head[0]?.kind === "tag") {
        return { body: text, pastes: [] };
    }
    const body = head.length === 0 ? "" : (head[0] as { text: string }).text.replace(/\s+$/, "");
    return { body, pastes: parts.slice(end).map((p) => (p as { body: string }).body) };
}

/** The chat box after a take-back: the messages first, one per line, then what the box held, as Claude Code's box puts
 *  them back ahead of your draft. The pastes the messages carried come back as chips, ahead of the box's own. */
export function mergeTaken(texts: string[], box: string): string {
    const taken = texts.map(asDraft);
    const held = splitPastes(box);
    const body = [...taken.map((t) => t.body), held.body].filter((b) => b !== "").join("\n");
    return joinPastes(body, [...taken.flatMap((t) => t.pastes), ...held.pastes]);
}

/** Where the caret goes after a take-back: after the messages' typed text, which mergeTaken puts first. */
export function takenCaret(texts: string[]): number {
    return texts
        .map((t) => asDraft(t).body)
        .filter((b) => b !== "")
        .join("\n").length;
}

/** how long after a take-back the record it took may still reach Chat: Claude Code wrote it before the Esc, and Chat
 *  draws it at its next read of the transcript */
export const TAKEN_BACK_LANDS_MS = 5_000;

/** A message Esc took back after Claude Code had written it to the transcript. Claude Code's rewind keeps the record, and
 *  only the next prompt, branching off before it, makes it the dead branch the projection drops; until then it stood in
 *  the conversation as sent, beside its own text back in the box (2026-11-14, on Windows). `uuids` are its records found
 *  so far, `texts` the ones not found yet, which may still land until `at` + TAKEN_BACK_LANDS_MS, and `known` the user
 *  records Chat held at the take-back, which a message sent again later is never one of. */
export interface TakenBack {
    at: number;
    uuids: string[];
    texts: string[];
    known: string[];
}

// the person's messages after the agent's last reply (a message, a tool call or a command), oldest first
function trailingUsers(entries: readonly AgentEntry[]): Extract<AgentEntry, { kind: "user" }>[] {
    const out: Extract<AgentEntry, { kind: "user" }>[] = [];
    for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i];
        if (e.kind === "message" || e.kind === "action" || e.kind === "command") {
            break;
        }
        if (e.kind === "user") {
            out.unshift(e);
        }
    }
    return out;
}

// the trailing messages of `texts`, one record each, leaving out `skip`; and the texts no record matched
function matchTrailing(
    entries: readonly AgentEntry[],
    texts: readonly string[],
    skip: ReadonlySet<string>
): { uuids: string[]; texts: string[] } {
    const left = [...texts];
    const uuids: string[] = [];
    for (const e of trailingUsers(entries)) {
        if (e.uuid == null || skip.has(e.uuid)) {
            continue;
        }
        const i = left.indexOf(sentText(e.text));
        if (i >= 0) {
            uuids.push(e.uuid);
            left.splice(i, 1);
        }
    }
    return { uuids, texts: left };
}

/** Pure: what an Esc take-back (`plan.kind` interrupt) took, against what Chat held when the key went: a message that
 *  had landed is found at once, among the person's messages since the agent's last reply. */
export function takenBackOf(plan: TakeBack, entries: readonly AgentEntry[], now: number): TakenBack {
    const known = entries.flatMap((e) => (e.kind === "user" && e.uuid != null ? [e.uuid] : []));
    const { uuids, texts } = matchTrailing(entries, plan.texts, new Set());
    return { at: now, uuids, texts, known };
}

/** Pure: `entries` without the records a take-back took, and the take-back with the records found now (null when none
 *  was), to keep, so they stay hidden past the wait. A text not found yet is looked for among the records Chat did not
 *  hold at the take-back, until TAKEN_BACK_LANDS_MS has passed. */
export function withoutTakenBack(
    entries: AgentEntry[],
    taken: TakenBack | undefined,
    now: number
): { entries: AgentEntry[]; next: TakenBack | null } {
    if (taken == null) {
        return { entries, next: null };
    }
    let next: TakenBack | null = null;
    if (taken.texts.length > 0 && now - taken.at <= TAKEN_BACK_LANDS_MS) {
        const found = matchTrailing(entries, taken.texts, new Set([...taken.known, ...taken.uuids]));
        if (found.uuids.length > 0) {
            next = { ...taken, uuids: [...taken.uuids, ...found.uuids], texts: found.texts };
        }
    }
    const hide = new Set((next ?? taken).uuids);
    if (hide.size === 0) {
        return { entries, next };
    }
    const kept = entries.filter((e) => !(e.kind === "user" && e.uuid != null && hide.has(e.uuid)));
    return { entries: kept.length === entries.length ? entries : kept, next };
}

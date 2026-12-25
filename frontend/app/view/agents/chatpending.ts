// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The pure rules of a message sent from the chat box while Claude works: the pending bubble that stands in for it until
// the transcript holds it, the history ↑ recalls, and when a send waits for a dialog. State lives in
// chatpendingstore.ts; the views in chatpane.tsx and chatcomposer.tsx.

import type { AgentEntry } from "./agentsviewmodel";
import { turnInFork } from "./chatfork";
import { stripResultLines } from "./chatinitiative";
import { unwrapWholePaste } from "./chattagblocks";
import type { TypedEcho } from "./chattakeback";
import { opensPanel } from "./slashcommands";
import { lastRecordAt, openTurnStart } from "./transcriptprojection";

/** What a pending command stands for until its row lands: a panel open on Claude Code's own screen (`panel`), which
 *  writes its row only once it closes, or a bash-mode `! cmd` running (`bash`), whose row Claude Code writes only once it
 *  finishes or goes to the background at 120 s. A /btw has no kind: it is asked of the side chat (agentcomposer.tsx) and
 *  nothing stands in Chat for it until its link is drawn. */
export type PendingKind = "panel" | "bash";

/** A message sent and not yet in the transcript. `seen` is how many of the agent's user entries already held its text
 *  when it was sent, so an earlier identical message is not taken for this one. */
export interface PendingMessage {
    id: string;
    text: string;
    sentAt: number;
    seen: number;
    /** How many of the agent's user entries held its text inside a longer prompt when it was sent (userTextWithinCount),
     *  so one landing inside the next prompt is told from an earlier prompt that held it. */
    seenWithin?: number;
    kind?: PendingKind;
    /** Sent while the agent worked: Claude Code holds it for the turn's next gap, so it reads Queued and Send now can
     *  push it. Decided at the send, not from the agent's state as it draws: a message sent to an idle agent starts the
     *  turn that sets the agent working, and read live it flashed Queued before the transcript took it. */
    queued?: boolean;
    /** Sent to a sleeping agent: the wake relaunches it and types the message once it is back, which takes seconds, so the
     *  bubble stands in from the press (rising from the box as any send's does) and the line under it says Waking…. The
     *  idle rule does not drop it meanwhile (the agent reads idle, asleep); once the wake delivers it the mark goes
     *  (deliveredPending) and its idle wait starts from then. */
    waking?: boolean;
    /** On its way to an awake agent: the send types it into Claude Code's box and waits until the box shows it before
     *  the Enter, which takes seconds while Claude Code is busy (up to ECHO_ABSENT_MAX_MS). Like a waking one, the idle
     *  rule does not drop it meanwhile: dropped and drawn again as its record landed, the message blinked out and back.
     *  Once the Enter goes the mark goes (delivered) and its idle wait starts from then. */
    sending?: boolean;
    /** How many dropped prompts (droppedCount) the transcript held when it was sent: one more after it means a hook
     *  dropped this message (droppedIds). Absent when no transcript was read at the send. */
    drops?: number;
}

/** The pending message for `text` sent at `now`: how many of `entries` (the transcript as drawn then) already hold its
 *  text, and whether the agent was `busy`, which makes it Queued. `sent` is the box's history then (sentHistory). */
export function pendingMessage(
    id: string,
    text: string,
    entries: AgentEntry[],
    now: number,
    busy: boolean,
    waking = false,
    sent: readonly string[] = [],
    sending = false
): PendingMessage {
    const kind = pendingKind(text);
    return {
        id,
        text,
        sentAt: now,
        seen: userTextCount(entries, text),
        seenWithin: userTextWithinCount(entries, text, sent),
        // none read yet (a launch's first message, which a resumed transcript may follow): no count to measure from
        ...(entries.length > 0 ? { drops: droppedCount(entries) } : {}),
        queued: busy,
        ...(kind != null ? { kind } : {}),
        ...(waking ? { waking: true } : sending ? { sending: true } : {}),
    };
}

/** The pending message once the wake or the send that carried it has delivered it at `now`: no longer waking or
 *  sending, and its idle wait (idledOut) counted from the delivery, not from the press seconds before. */
export function delivered(p: PendingMessage, now: number): PendingMessage {
    const { waking: _w, sending: _s, ...rest } = p;
    return { ...rest, sentAt: now };
}

/** The line under a message sent to a sleeping agent while the wake brings it back. */
export const WAKING_LINE = "Waking…";

/** Whether a message bubble waits on a wake (its line reads Waking…, with the starting dot). */
export function wakingBubbleUp(pending: PendingMessage[]): boolean {
    return pending.some((p) => p.kind == null && p.waking === true);
}

/** The one line under the pending messages' bubbles, or null: the harness's starting line while a session starts, then
 *  Waking… while a wake brings a sleeping agent back for one of them, else, while messages sent as the agent worked
 *  wait, "2 queued" for more than one and "" (a line of Send now alone) for one. Messages sent to an idle agent have none:
 *  the transcript takes them in a moment, and a Sending… line there only blinked as the transcript's copy replaced the
 *  bubble. A command's card (a panel, a `! cmd`) says what it waits on itself. */
export function pendingLine(pending: PendingMessage[], starting?: string): string | null {
    const messages = pending.filter((p) => p.kind == null);
    if (messages.length === 0) {
        return null;
    }
    if (starting != null) {
        return starting;
    }
    if (wakingBubbleUp(messages)) {
        return WAKING_LINE;
    }
    const queued = messages.filter((p) => p.queued === true).length;
    // one queued message's dimmed bubble says it waits: its line is Send now alone, with no words
    return queued === 0 ? null : queued === 1 ? "" : `${queued} queued`;
}

/** Whether a message bubble captioned Queued is up, which Ctrl+Enter in the empty box sends now. */
export function queuedBubbleUp(pending: PendingMessage[]): boolean {
    return pending.some((p) => p.kind == null && p.queued === true);
}

/** A panel's or a running command's pending card goes after this long even when the transcript never showed its row. */
export const PENDING_MAX_MS = 120_000;

/** A message's Queued bubble goes after this long even when the transcript never showed it (Claude Code dropped it, or
 *  the session was reset). Claude Code takes a queued message only at the turn's next gap, so a long tool call holds it
 *  for minutes: at two minutes the bubble went while the message still waited. An idle agent drops it sooner
 *  (PENDING_IDLE_MS, PENDING_UNSEEN_MS). */
export const PENDING_QUEUED_MAX_MS = 30 * 60_000;

const HISTORY_MAX = 20;

// a command as it was typed, every run of whitespace one space: the transcript keeps a /btw's question on one line
const flat = (s: string): string => s.replace(/\s+/g, " ").trim();

// a message out of every paste Claude Code wrapped it in whole: a text that already held its wrapper (one an Esc
// take-back put back raw before 2026-11-23) went in wrapped twice. A few rounds at most, so a pathological text ends.
function unwrapped(s: string): string {
    let cur = s;
    for (let i = 0; i < 4; i++) {
        const next = unwrapWholePaste(cur);
        if (next === cur) {
            break;
        }
        cur = next;
    }
    return cur;
}

// characters that draw nothing: format characters (zero-width space and joiners, soft hyphen, BOM, word joiner,
// direction marks), variation selectors and the Hangul fillers. An interactive Claude Code drops them from a prompt
// before it records it (seen on 2.1.353: `\u200b`, `\u200d`, `\u00ad`, `\ufeff`, `\u2060` gone, an emoji's VS16 kept), so
// a paste copied from a web page never matched its record and its bubble stood under the transcript's copy (2026-12-21).
// Dropped from both sides, so it matches whichever of them Claude Code keeps.
const HIDDEN = /\p{Cf}|\p{Variation_Selector}|\u034f|\u17b4|\u17b5|[\u115f\u1160\u3164\uffa0]/gu;

// what a message of yours is compared by: a sent text and a transcript record (its result lines dropped) alike
const ownFlat = (s: string): string => flat(unwrapped(s).replace(HIDDEN, ""));

// a message with no whitespace at all: a gap can be missing from the record altogether ("CORE  A*" recorded as "COREA*",
// 2026-12-23), so one space for a run is not enough to match it
const ownSquash = (s: string): string => ownFlat(s).replace(/ /g, "");

// the command of a bash-mode `! cmd`, every run of whitespace one space, or null for anything else (a bare ! included)
function bashCommand(text: string): string | null {
    const t = text.trimStart();
    if (!t.startsWith("!")) {
        return null;
    }
    const cmd = flat(t.slice(1));
    return cmd !== "" ? cmd : null;
}

/** How many of the entries are your messages with this text (whitespace left out), or commands typed as it (every run of
 *  whitespace one space). Whitespace is not compared: Claude Code writes a tab as four spaces (a row pasted from a sheet,
 *  2026-11-15) or records no gap at all (ownSquash), so an exact match never found the message and its bubble stood under
 *  the transcript's copy as a second one. A
 *  message Claude Code wrapped whole as a paste (a send with a picture or a line break goes in as one) counts as its
 *  body, or its Queued bubble never goes. A `! cmd` counts as its bash row (name `!`, the command as args). */
export function userTextCount(entries: AgentEntry[], text: string): number {
    const wantFlat = ownFlat(text);
    const want = ownSquash(text);
    const bash = bashCommand(text);
    let n = 0;
    for (const e of entries) {
        // the result lines Arc put in front of the message are no part of what the person wrote (stripResultLines also
        // unwraps a whole paste, so a message that carried them is compared by its own text)
        if (e.kind === "user" && ownSquash(stripResultLines(e.text)) === want) {
            n++;
        } else if (e.kind === "command" && e.name === "!") {
            if (bash != null && flat(e.args ?? "") === bash) {
                n++;
            }
        } else if (e.kind === "command" && !e.isSkill && flat(e.args ? `${e.name} ${e.args}` : e.name) === wantFlat) {
            n++;
        }
    }
    return n;
}

/** A text this short is too easily part of another message to say it landed inside one by itself ("ok" in "okay, go
 *  on", in "look"): it counts only at the end of a prompt whose front is a message sent before (heldWith). */
const WITHIN_MIN_CHARS = 6;

/** Whether the prompt `got` is the message `want` sent with other text in front, both flat: text left in Claude Code's
 *  own box goes in front of the next message as one prompt, so the message lands inside it and never as itself. A text of
 *  WITHIN_MIN_CHARS or more is found anywhere in it; a shorter one only at its end, behind a whole message from `sent`
 *  (the box's history, flat): what was left in the box was a message sent from it ("làm đi" + "ok" = "làm điok"). */
function heldWith(got: string, want: string, sent: readonly string[]): boolean {
    if (got === want || want === "") {
        return false;
    }
    if (Array.from(want).length >= WITHIN_MIN_CHARS) {
        return got.includes(want);
    }
    if (!got.endsWith(want)) {
        return false;
    }
    const front = got.slice(0, got.length - want.length).trim();
    return front !== "" && sent.includes(front);
}

/** How many of the entries are your messages that hold this text with other text in front (heldWith; every run of
 *  whitespace one space). `sent` is the box's history (chatpendingstore.ts sentHistory). */
export function userTextWithinCount(entries: AgentEntry[], text: string, sent: readonly string[] = []): number {
    const want = ownFlat(text);
    const sentFlat = sent.map(flat);
    let n = 0;
    for (const e of entries) {
        if (e.kind === "user" && heldWith(ownFlat(stripResultLines(e.text)), want, sentFlat)) {
            n++;
        }
    }
    return n;
}

/** Whether the transcript holds the message: its own record, or a longer prompt it went in with (seenWithin). */
function landed(p: PendingMessage, entries: AgentEntry[], sent: readonly string[]): boolean {
    return (
        userTextCount(entries, p.text) > p.seen ||
        (p.kind == null && p.seenWithin != null && userTextWithinCount(entries, p.text, sent) > p.seenWithin)
    );
}

const BTW = /^\/btw\s+(\S[\s\S]*)$/;

/** Pure: the question of a `/btw <question>` sent from the box, or null for anything else (a bare /btw included). */
export function btwQuestion(text: string): string | null {
    return BTW.exec(text.trim())?.[1].trim() ?? null;
}

/** Pure: what a send stands for until its row lands, when it is a command with a pending bubble of its own: a bare
 *  built-in whose panel shows on Claude Code's own screen, or a bash-mode `! cmd` running. A /btw has none: it never
 *  reaches the terminal (useAgentSend asks the side chat). */
export function pendingKind(text: string): PendingKind | undefined {
    if (bashCommand(text) != null) {
        return "bash";
    }
    const bare = /^\/([^\s/]+)$/u.exec(text.trim());
    return bare != null && opensPanel(bare[1]) ? "panel" : undefined;
}

/** A pending bubble goes once the agent has sat idle this long since it was sent (or since the agent went idle,
 *  whichever is later) with its text in Claude Code's own box: it never went in (Esc in the terminal put it back there,
 *  or it was never submitted). */
export const PENDING_IDLE_MS = 5_000;

/** The same wait for a message seen nowhere: not in the transcript, and not in Claude Code's box, or with no box to read.
 *  Claude Code took it from its box, and it writes a prompt only once its UserPromptSubmit hooks are done: with arcterm's
 *  own hook hung on a slow machine (10 s timeout, and the kill late) that was 25 s, and no "working" reaches arcterm
 *  meanwhile, since that hook is what reports it. At five seconds the bubble went, and the message read as swallowed
 *  (2026-12-25). Past this it is taken for lost (a session reset). */
export const PENDING_UNSEEN_MS = 60_000;

// whether the agent has sat idle on the message long enough to end it: PENDING_IDLE_MS with its text back in Claude Code's
// box (`boxed`), PENDING_UNSEEN_MS otherwise (a panel, a running command and one still on its way wait through an idle)
function idledOut(p: PendingMessage, now: number, idleSince: number | null, boxed: boolean): boolean {
    return (
        p.kind == null &&
        p.waking !== true &&
        p.sending !== true &&
        idleSince != null &&
        now - Math.max(idleSince, p.sentAt) >= (boxed ? PENDING_IDLE_MS : PENDING_UNSEEN_MS)
    );
}

/** Pure: the pending messages the idle rule ended, which the store forgets (chatpane.tsx): only hidden, their bubbles came
 *  back at the agent's next turn, until PENDING_QUEUED_MAX_MS (2026-12-23). `inBox`: whether Claude Code's box holds the
 *  message's text now, asked only of one that has waited PENDING_IDLE_MS. */
export function idledOutIds(
    pending: PendingMessage[],
    now: number,
    idleSince: number | null,
    inBox: (p: PendingMessage) => boolean = () => false
): string[] {
    return pending
        .filter((p) => idledOut(p, now, idleSince, false) || (idledOut(p, now, idleSince, true) && inBox(p)))
        .map((p) => p.id);
}

/** Pure: since when the agent sits idle on its pending messages, or null while it works on something. `idleSince` is what
 *  its reports say (null: it reads working); a lost report reads idle through a whole turn, so the transcript has a say
 *  too: a turn under way there is work, and otherwise the wait counts from its newest record, which is Claude Code at
 *  work a moment ago. `forkedAt`: a prompt the fork copied from its source is no turn of its own. */
export function pendingIdleSince(
    idleSince: number | null,
    lines: readonly string[] | undefined,
    forkedAt: number | undefined
): number | null {
    if (idleSince == null || lines == null) {
        return idleSince;
    }
    const startedAt = openTurnStart(lines);
    if (startedAt != null && turnInFork({ startedAt }, forkedAt) != null) {
        return null;
    }
    return Math.max(idleSince, lastRecordAt(lines) ?? idleSince);
}

/** The pending messages still to draw: the transcript holds the text no more often than when it was sent, it is not
 *  older than PENDING_QUEUED_MAX_MS (a panel or a running command: PENDING_MAX_MS), and the agent has not sat idle on it
 *  for PENDING_UNSEEN_MS, counted once it is delivered (a waking or sending one waits on its way); one back in Claude
 *  Code's box goes sooner, by idledOutIds. `idleSince` is when the agent last went idle, null while it works
 *  (pendingIdleSince). A panel or a running command
 *  waits on the agent while it sits idle (the panel's row once it closes, the command's once it finishes), so only
 *  PENDING_MAX_MS ends those. `sent` is the box's history (sentHistory), for a short message that landed behind one. */
export function pendingStill(
    pending: PendingMessage[],
    entries: AgentEntry[],
    now: number,
    idleSince: number | null = null,
    sent: readonly string[] = []
): PendingMessage[] {
    return pending.filter(
        (p) =>
            now - p.sentAt < (p.kind != null ? PENDING_MAX_MS : PENDING_QUEUED_MAX_MS) &&
            !idledOut(p, now, idleSince, false) &&
            !landed(p, entries, sent)
    );
}

/** Pure: the pending messages the transcript holds now (more often than when they were sent), which the store forgets
 *  (chatpane.tsx). A landed message is done with: kept, its bubble came back when its record later left the conversation
 *  (an Esc rewind made it a dead branch, and "làm đi" stood under the conversation again until the 30-minute limit). */
export function landedIds(pending: PendingMessage[], entries: AgentEntry[], sent: readonly string[] = []): string[] {
    return pending.filter((p) => landed(p, entries, sent)).map((p) => p.id);
}

/** Pure: how many prompts a hook dropped in `entries` (the "Not sent" markers). */
export function droppedCount(entries: AgentEntry[]): number {
    return entries.reduce((n, e) => (e.kind === "interrupted" && e.dropped != null ? n + 1 : n), 0);
}

/** Pure: the pending messages (a message, not a panel or `! cmd`) a hook dropped: the transcript holds more
 *  "Not sent" markers than when each was sent, handed out oldest message first, one marker each. Claude Code writes no
 *  user record for a dropped prompt, so the bubble would otherwise stand as sent; the pane takes them back into the box. */
export function droppedIds(pending: PendingMessage[], entries: AgentEntry[]): string[] {
    const now = droppedCount(entries);
    const out: string[] = [];
    // markers handed out so far, by the count each message saw at its send: a marker one message took is not another's
    const taken = new Map<number, number>();
    for (const p of [...pending].sort((a, b) => a.sentAt - b.sentAt)) {
        if (p.kind != null || p.drops == null) {
            continue;
        }
        const before = [...taken].reduce((n, [at, k]) => (at >= p.drops! ? n + k : n), 0);
        if (now - p.drops - before > 0) {
            out.push(p.id);
            taken.set(p.drops, (taken.get(p.drops) ?? 0) + 1);
        }
    }
    return out;
}

/** Whether a send gets a pending bubble. A message does, and so does a command with a pending kind (a bare panel
 *  command, a `! cmd`), which the chat would otherwise show nothing of for a while. Any other `/command` does not, nor a
 *  bare `!`: each lands as its command row at once, and some (a /clear) never land in this transcript. A /btw goes to the
 *  side chat and is one of them: no bubble, no card, only the link Chat draws once the chat is kept. */
export function pendsAsBubble(text: string): boolean {
    if (pendingKind(text) != null) {
        return true;
    }
    return !text.trimStart().startsWith("/") && !text.startsWith("!");
}

/** Pure: whether a key in the chat box is Send now's: Ctrl+Enter, Cmd+Enter on a Mac, nothing else held. */
export function isSendNowKey(
    e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean },
    mac: boolean
): boolean {
    return e.key === "Enter" && !e.shiftKey && !e.altKey && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
}

/** The sent history with `text` last: newest last, at most 20, no repeat of the newest. */
export function pushSent(history: string[], text: string): string[] {
    if (history[history.length - 1] === text) {
        return history;
    }
    return [...history, text].slice(-HISTORY_MAX);
}

/** ↑ / ↓ through the history from position `at` (null: the empty box). Up from the empty box gives the newest; down
 *  from the newest gives the empty box; up at the oldest stays. */
export function recall(history: string[], at: number | null, dir: "up" | "down"): { at: number | null; text: string } {
    if (history.length === 0) {
        return { at: null, text: "" };
    }
    if (dir === "up") {
        const next = at == null ? history.length - 1 : Math.max(0, Math.min(at, history.length - 1) - 1);
        return { at: next, text: history[next] };
    }
    if (at == null || at >= history.length - 1) {
        return { at: null, text: "" };
    }
    return { at: at + 1, text: history[at + 1] };
}

/** Why a send waits, or null. Typed into Claude Code's permission or question dialog, a message's first digit would pick
 *  an option ("2 more things" picks option 2), so the send is held until the dialog is answered. `dialog`: a dialog no
 *  hook reports is on Claude Code's screen (screendialogstore.ts), such as the "Held peer message" select, which sits
 *  where the box was while the turn runs on: the text went into it, the Enter picked its first option (Deny), and the
 *  message never reached Claude Code's queue while its bubble read Queued (2026-12-11). */
export function sendHold(permissionPending: boolean, asking: boolean, dialog = false): string | null {
    if (permissionPending) {
        return "Answer the permission prompt first";
    }
    if (asking) {
        return "Answer Claude's question first";
    }
    if (dialog) {
        return "Answer the dialog first";
    }
    return null;
}

/** Pure: whether a permission request holds the box. Claude Code's question dialog is also a permission prompt, so the
 *  queue (pkg/agentperm) holds an AskUserQuestion request for as long as the question is up; while the agent's ask is
 *  live, its own rule (sendHold's `asking`, boxAnswersAsk) decides for it, so that request is left out here. Without
 *  this a question of one, which the box answers, still held every message as "Queued · sends once you answer". */
export function permissionHolds(requests: readonly { toolname?: string }[], askLive: boolean): boolean {
    return requests.some((r) => !(askLive && r.toolname === "AskUserQuestion"));
}

/** The line over the box while a send waits (sendHold): what to answer first, and that Send keeps the message until then;
 *  once Send was pressed, that the message goes by itself when the prompt is answered. Null when nothing holds. */
export function holdLine(hold: string | null, held: boolean): string | null {
    if (hold == null) {
        return null;
    }
    return held ? "Queued · sends once you answer" : `${hold} · Send queues your message`;
}

/** How long after a wake a queued message still waits. wavesrv answers the wake before it has typed the message that
 *  woke the agent (orchestrate typeWake: a paste, a pause, then Enter), so a second one typed at once could join it. */
export const WAKE_SETTLE_MS = 1_000;

/** The line over the box while an agent wakes: only once Send was pressed, that the message goes when it is back. Before
 *  that the box needs no line, since typing is all it takes. */
export function wakeHoldLine(agentName: string, held: boolean): string | null {
    return held ? `Queued · sends once ${agentName} is awake` : null;
}

/** Whether a message queued behind a prompt goes now: the prompt is answered and the box can send. */
export function releasesHeld(held: boolean, hold: string | null, sendable: boolean): boolean {
    return held && hold == null && sendable;
}

/** How long after a message goes to an agent the same text going again counts as the same send repeated, not a message
 *  of its own. 2026-11-14 a Chat message went to Claude Code twice, 2.4 s apart, two prompts of the same text (two
 *  `enqueue` records in the transcript); 2026-11-05 another, 1.9 s apart. Nobody sends the very same words again within
 *  seconds on purpose, before the first has even reached Claude. */
export const REPEAT_SEND_MS = 5_000;

/** The last message the box sent to an agent: its text as sent and when. */
export interface LastSend {
    text: string;
    at: number;
}

/** Pure: whether sending `text` at `now` repeats `last`, the message just sent to the same agent: the same text, trimmed,
 *  within REPEAT_SEND_MS. useAgentSend drops such a send, whatever pressed it (a second Enter on a box that had not
 *  cleared yet, a held send let go, a chip), so one message never reaches Claude Code twice. */
export function repeatsSend(last: LastSend | undefined, text: string, now: number): boolean {
    if (last == null) {
        return false;
    }
    const since = now - last.at;
    return text.trim() === last.text.trim() && since >= 0 && since < REPEAT_SEND_MS;
}

/** A message longer than this goes in as a paste even on one line: Claude Code reads a big chunk of typed input as a
 *  paste, and then takes an Enter that rides in the same chunk as one more line, so the message sat in its box. */
export const PASTE_OVER = 200;

/** Whether a send puts the message in as a paste (then Enter apart), rather than typing it with its Enter. */
export function pastesBody(message: string): boolean {
    return message.includes("\n") || message.length > PASTE_OVER;
}

/** One step of typing a line into an agent's TUI and submitting it (agentsubmit.ts runs them). */
export type SubmitStep =
    | { kind: "type"; text: string }
    | { kind: "paste"; text: string }
    // `echo`: after `ms`, keep waiting (at most ECHO_WAIT_MAX_MS) until the box shows this text (boxShowsTyped)
    | { kind: "wait"; ms: number; echo?: string }
    | { kind: "enter" };

/** How long a send waits at most for Claude Code's box to show the message before it presses Enter anyway. */
export const ECHO_WAIT_MAX_MS = 2_000;

/** How long a send waits on a box that stays empty before it gives up without pressing Enter. Longer than
 *  ECHO_WAIT_MAX_MS: Claude Code draws what it read only when its event loop is free, so a busy turn can show the text
 *  late, and a text that shows after the send gave up sits in its box unsent. */
export const ECHO_ABSENT_MAX_MS = 8_000;

/** Pure: what a send does after waiting `waitedMs` on the box's echo (chattakeback.ts typedEcho): press Enter, wait
 *  more, or fail. Only a box that stays empty fails: the text never reached Claude Code, and an Enter would submit
 *  nothing (a chat message read Queued for good, 2026-11-13). A box holding something else gets Enter after
 *  ECHO_WAIT_MAX_MS as before, since the text may be drawn in a way the read does not match. */
export function echoStep(echo: TypedEcho, waitedMs: number): "enter" | "wait" | "fail" {
    switch (echo) {
        case "shown":
        case "unknown":
            return "enter";
        case "other":
            return waitedMs >= ECHO_WAIT_MAX_MS ? "enter" : "wait";
        case "absent":
            return waitedMs >= ECHO_ABSENT_MAX_MS ? "fail" : "wait";
    }
}

/** Where a send failed: `type`, writing the text into the terminal; `echo`, the text never showed in Claude Code's box;
 *  `enter`, the Enter after a text that did show. */
export type SubmitStage = "type" | "echo" | "enter";

export class SubmitError extends Error {
    constructor(
        readonly stage: SubmitStage,
        message: string
    ) {
        super(message);
        this.name = "SubmitError";
    }
}

/** What the person is told of a failed send, and whether the text goes back into the chat box: it does when none of it
 *  is in Claude Code's box (typing failed, or it never showed there), not when only the Enter failed, where it waits in
 *  Claude Code's box and sending it again would put it there twice. Any other error counts as a failed typing. */
export interface SendFailure {
    stage: SubmitStage;
    reason: string;
    restore: boolean;
    message: string;
    /** The agent's process ended and the send could not start it again: the toast offers Restart, which runs the block's
     *  launch again (agentcontrollerstore.ts restartAgentProcess), so the way on is there in every composer. */
    restart?: boolean;
}

export function sendFailure(e: unknown): SendFailure {
    const stage: SubmitStage = e instanceof SubmitError ? e.stage : "type";
    const reason = e instanceof Error ? e.message : String(e);
    switch (stage) {
        case "enter":
            return {
                stage,
                reason,
                restore: false,
                message: `It is in Claude Code's box but the Enter did not go through (${reason}): press Enter in the terminal.`,
            };
        case "echo":
            return {
                stage,
                reason,
                restore: true,
                message: "Claude Code never showed it in its box, so it was not sent. It is back in the chat box.",
            };
        default:
            return {
                stage,
                reason,
                restore: true,
                message: `It could not be typed into the terminal (${reason}). It is back in the chat box.`,
            };
    }
}

/** Pure: whether a failed send found no process in the terminal (its agent exited on its own: /exit, a crash), so
 *  nothing was typed and the agent can be started again on its session with the message (wakeAgent). wavesrv words it
 *  "no controller found for block …" once the controller is gone, "no shell input chan" while it is still there (a block
 *  kept exited before its session keeps its controller, with no input chan).
 *  The two stages of a send that writes read alike. A one-line message of PASTE_OVER characters or fewer is typed, and
 *  the typing fails at stage `type`. A longer or multi-line one goes in as a paste through the mounted terminal, which
 *  reports no error when wavesrv refuses it, so the Enter is the first write that fails, at stage `enter`. Either reason
 *  there means no process holds the text: with no controller none runs, and a controller with no input chan has none
 *  attached (ShellController.SendInput), whether it never started or its process ended, which took anything it had been
 *  given with it. So starting the agent again types the message once. */
export function processGone(f: SendFailure): boolean {
    return (
        (f.stage === "type" || f.stage === "enter") &&
        /no controller found for block|no shell input chan/.test(f.reason)
    );
}

// wavesrv's two wake refusals (AgentsWakeCommand) that mean something other than a failed restart: the agent is not
// asleep and its process did not exit (a controller with no input chan yet is still starting), and the roster does not
// list the tab (resolveAgentTab: a tab whose process ended and that is not asleep)
const WAKE_NOT_ASLEEP = /\bis not asleep\b/;
const WAKE_NOT_LISTED = /\bis not a live agent session\b/;

/** The failure of a send whose process was gone (processGone) when starting the agent again failed too (wakeAgent threw
 *  `reason`): the stage and reason stay the first write's (the log line names them), but the text goes back into the
 *  chat box whichever stage it was. Not even an Enter-stage failure leaves it in a terminal here: no process took it.
 *  The toast says it in the person's terms: a wake refused as "not asleep" found a controller that is only starting, so
 *  the message waits for it to be up; one refused because the roster does not list the tab shows nothing of wavesrv's
 *  words (its tab id, its CLI hint) and offers Restart; any other failure of the restart names its reason. */
export function wakeFailure(f: SendFailure, reason: string): SendFailure {
    if (WAKE_NOT_ASLEEP.test(reason)) {
        return {
            ...f,
            restore: true,
            message:
                "It is still starting, so nothing was sent. It is back in the chat box: send it again once it is up.",
        };
    }
    if (WAKE_NOT_LISTED.test(reason)) {
        return {
            ...f,
            restore: true,
            restart: true,
            message:
                "Its process had exited and it could not be started again from here, so nothing was sent. It is back in the chat box: restart it, then send it again.",
        };
    }
    return {
        ...f,
        restore: true,
        message: `Its process had exited and it could not be started again (${reason}). It is back in the chat box.`,
    };
}

/** The failure of a send whose process was gone (processGone) for an agent that ended before it started a session
 *  (chatempty.ts exitedBeforeSession): the send does not start it again (it most often died at launch, so a restart with a
 *  queued message would fail again out of sight), so the stage and reason stay the first write's (the log line names them)
 *  and the text goes back into the chat box, whichever stage it was. The toast offers Restart itself, so the way on is
 *  where the person is: a compact composer (an agent card, the Idle list) has no Restart of its own, only Chat's empty
 *  area does. `harness` is the harness's own label (chatempty.ts harnessLabel): "Claude Code", or "the agent". */
export function exitedFailure(f: SendFailure, harness: string): SendFailure {
    const name = harness.charAt(0).toUpperCase() + harness.slice(1);
    return {
        ...f,
        restore: true,
        restart: true,
        message: `${name} exited before it started a session, so nothing was sent. It is back in the chat box: restart it, then send it again.`,
    };
}

/** The waveapp.log line of a failed send: the block's short id, the stage, the text's length (never the text) and the
 *  reason on one line. */
export function sendFailLogLine(blockId: string, text: string, f: SendFailure): string {
    const err = f.reason.replace(/\s+/g, " ").replace(/"/g, '\\"');
    return `[chat-send] fail block=${blockId.slice(0, 8)} stage=${f.stage} len=${Array.from(text).length} err="${err}"`;
}

/** Pure: how a line goes into an agent's TUI and is submitted. Enter is always a write of its own, after the box shows
 *  the text: Claude Code's input reader reads "\r" as Enter only when it arrives as its own chunk, and a "text\r" read in
 *  one chunk is one text token whose "\r" is a line break in the box, so the message sat there unsent. A fixed wait
 *  between the two writes was not enough: Claude Code reads its input only when its event loop is free, and both writes
 *  waiting there land in one read (a 65-character message to an idle Claude took the next message's text on the line
 *  after it, and both went as one prompt). Once the box shows the text it has been read, so the Enter comes alone. A line
 *  with a break or past PASTE_OVER goes as a paste, any other is typed. A line that ends on an `@` word (a file
 *  mention) gets a space after it: with the caret still on that word Claude Code's @ suggestions stay open, and the Enter
 *  took the suggestion (writing `@path ` back) instead of submitting, so the message sat in its box until the next send
 *  joined it (2026-11-16). A line that ends on `\` gets one too: Claude Code reads `\` then Enter as a line break (its
 *  multiline key), so the message sat in its box as `text` and a new line (2026-12-09; `\` sits just above Enter, and a
 *  slip types it). A tab in a typed line goes as four spaces, as Claude Code itself writes one: typed, it is the Tab key
 *  to a TUI. The echo check and the pending bubble's match both ignore whitespace. */
export function submitSteps(line: string): SubmitStep[] {
    if (line === "") {
        return [{ kind: "enter" }];
    }
    const body = pastesBody(line) ? line : line.replace(/\t/g, "    ");
    const text = /(^|\s)@\S*$/.test(body) || body.endsWith("\\") ? `${body} ` : body;
    return [
        pastesBody(text) ? { kind: "paste", text } : { kind: "type", text },
        { kind: "wait", ms: submitDelayMs(text.length), echo: text },
        { kind: "enter" },
    ];
}

/** How long a send waits between putting the message in and pressing Enter: Claude Code must have taken the whole
 *  paste first, or the Enter lands inside it as a line break. 80 ms (the backend's keystroke gap is 60) and 20 ms
 *  more per 1,000 characters, at most 600. */
export function submitDelayMs(length: number): number {
    return Math.min(600, 80 + Math.floor(length / 1000) * 20);
}

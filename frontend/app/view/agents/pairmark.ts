// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The judge round's mark in the working agent's own Chat (docs/superpowers/specs/2026-11-26-judge-on-reply-design.md,
// decision 3), pure: which reply a round started from, which turns its bar covers, and the words of the line under that
// reply. chatpairmark.tsx draws it; chatconversation.tsx puts the lines in their own rows and the bar on the rows.
//
// A pair's first worker message is the reply the judge owes an answer to, and its last is where an ended round's bar stops.
// Both are found in Chat by their text: `PairMessage.text` is Go's `agentpair.Body(raw)` (the last arc-pair and arc-judge
// fences and a leading `> ` line taken out) while a Chat prose part holds the raw reply, so `replyBody` ports the text half
// of `Body` and a reply matches when its body equals the message's text. No stored field, and one rule for both ends. A
// first message that is not in the loaded Chat (a reply of an earlier session) marks nothing. When two replies match, the
// later one wins.
// A round's session is tinted (`tinted`): every turn from the reply it started from down to the bottom while the pair
// relays (each new turn goes to the judge, the agent's answer it is writing included), else down to its last one, the
// later of the judge's last message and the working agent's last reply the pair took. A turn the pair never took, such
// as one after the judge was paused, is not in it. The judge's own cards are tinted wherever they are
// (chatpairrelay.tsx).
// Rounds of the same judge agent are one block: a judge woken for a later round (the ⚖ menu's Wake, a new pair with the
// same judge tab) continues the earlier one's bar and tint, the turns between the two rounds included, and the whole block
// takes its newest round's colour. A round with another judge agent is a block of its own. Each round keeps its own line.
// Times in a mark are Unix ms.

import type { ChatItem } from "./chatmodel";
import { JUDGE_LANG, PAIR_LANG } from "./pairblocks";

// a fence opening (``` or ~~~, three or more, at most three spaces in) and its info string's first word, and a fence
// closing: pkg/agentpair/blocks.go fencesOf and chatsteplist.ts topFencesOf read the same way
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/;
// the line a reply answers, opening it: `> the line` (the line's text is not needed here)
const QUOTE_LINE = /^ {0,3}>/;

interface Fence {
    lang: string;
    /** line indexes: the opening line, and the closing one (the last line when the fence is left open) */
    start: number;
    end: number;
}

/** The top-level fences of a reply, in order: a fence closes on a line of the same character at least as long, so a block
 *  shown inside a longer fence is not one; a fence left open runs to the end, as Markdown draws it. */
function fencesOf(lines: readonly string[]): Fence[] {
    const out: Fence[] = [];
    let open: { marker: string; lang: string; start: number } | null = null;
    for (let i = 0; i < lines.length; i++) {
        if (open == null) {
            const m = FENCE_OPEN.exec(lines[i]);
            if (m != null) {
                open = { marker: m[1], lang: m[2], start: i };
            }
            continue;
        }
        const close = FENCE_CLOSE.exec(lines[i]);
        if (close != null && close[1][0] === open.marker[0] && close[1].length >= open.marker.length) {
            out.push({ lang: open.lang, start: open.start, end: i });
            open = null;
        }
    }
    if (open != null) {
        out.push({ lang: open.lang, start: open.start, end: lines.length - 1 });
    }
    return out;
}

function trimBlankLines(lines: string[]): string[] {
    let from = 0;
    let to = lines.length;
    while (from < to && lines[from].trim() === "") {
        from++;
    }
    while (to > from && lines[to - 1].trim() === "") {
        to--;
    }
    return lines.slice(from, to);
}

/** Pure: the text of an agent's reply as the pair keeps it, the text half of Go's `agentpair.Body`: the last top-level
 *  arc-pair fence and the last arc-judge fence taken out, the blank lines around what is left trimmed, and a leading `> `
 *  line dropped. */
export function replyBody(raw: string): string {
    const lines = raw.replace(/\r\n/g, "\n").split("\n");
    const drop = new Set<number>();
    // a reply with neither name has no fence of either to take out (Go's lastFence says the same)
    if (raw.includes(PAIR_LANG) || raw.includes(JUDGE_LANG)) {
        const fences = fencesOf(lines);
        for (const lang of [PAIR_LANG, JUDGE_LANG]) {
            for (let i = fences.length - 1; i >= 0; i--) {
                if (fences[i].lang === lang) {
                    for (let l = fences[i].start; l <= fences[i].end; l++) {
                        drop.add(l);
                    }
                    break;
                }
            }
        }
    }
    let kept = trimBlankLines(drop.size === 0 ? lines : lines.filter((_, i) => !drop.has(i)));
    if (kept.length > 0 && QUOTE_LINE.test(kept[0])) {
        kept = trimBlankLines(kept.slice(1));
    }
    return kept.join("\n");
}

// ---- which reply a round started from, and the turns it covers ----

/** One judge round's line under the reply it started from. `startTs` is when the round began (the view's `createdts`: on an
 *  older reply that is later than the reply's own time), `endTs` the time of its last message (`lastts`), `agreed` and `open`
 *  the counts of its Decided list. */
export type PairMarkLine = {
    pairId: string;
    state: "reading" | "live" | "ended";
    startTs: number;
    endTs: number;
    agreed: number;
    open: number;
};

/** The round whose bar an item carries, and whether that round has ended (a grey bar). */
export type PairBar = { pairId: string; ended: boolean };

/** A judge reply the pair kept from the working agent (a no-new-points or settled stop withheld it), as Chat draws it under
 *  the agent's reply it answers: its pair, the message, its place among the pair's messages, and how many of them reading
 *  it accounts for (it, everything before it, and the pause lines right after it, which it caused). */
export type WithheldReply = { pairId: string; message: PairMessage; index: number; seenThrough: number };

/** What Chat draws for an agent's pairs, all keyed by Chat item key: the lines under an item (an item that started two
 *  rounds has two, the older round first), the owner of an item's bar (the newer round where two cover the item), and the
 *  withheld judge replies under the item each answers, oldest first. `tinted` holds the items of the rounds' sessions:
 *  from the reply a block started from down to the bottom while it relays, else to its last turn (its judge's last
 *  message or the last reply the pair took). */
export type PairMarks = {
    lines: Map<string, PairMarkLine[]>;
    bars: Map<string, PairBar>;
    withheld: Map<string, WithheldReply[]>;
    tinted: Set<string>;
    /** by pair id: the item its block started from (its first round's reply) */
    blockStarts: Map<string, string>;
};

/** Pure: whether `item` is a prompt the pair relayed that holds a message of one of `view`'s judges (named as relayHead
 *  names it: by name, by tab when it has none). */
function holdsJudgeOf(item: ChatItem, view: PairView): boolean {
    if (item.kind !== "sent" || item.relay?.kind !== "relay") {
        return false;
    }
    const judges = new Set((view.judges ?? []).map((j) => j.name || j.tab));
    return item.relay.messages.some((m) => m.from === "judge" && judges.has(m.name));
}

/** The pairs this agent is the working agent of, by id, among the active ones and the project's history (which holds the
 *  active ones too): each once. */
export function agentPairIds(
    agentId: string,
    live: readonly PairInfo[],
    history: readonly PairInfo[] | null | undefined
): string[] {
    const ids = new Set<string>();
    for (const pair of [...live, ...(history ?? [])]) {
        if (pair.worker?.tab === agentId) {
            ids.add(pair.id);
        }
    }
    return [...ids];
}

/** Pure: the marks of the pairs of one working agent over its Chat items. A pair marks the agent item whose prose (as
 *  `replyBody` reads it) equals its first worker message's text; its bar runs from that item to the last item while the pair
 *  is not ended, and to the item of its last worker message once it is (the first item alone when that message is not
 *  found). Where bars overlap the newer pair (the later `createdts`) owns the item. A pair with no worker message, or whose
 *  first one is not found, marks nothing. */
export function pairMarks(items: readonly ChatItem[], pairs: readonly PairView[]): PairMarks {
    const marks: PairMarks = {
        lines: new Map(),
        bars: new Map(),
        withheld: new Map(),
        tinted: new Set(),
        blockStarts: new Map(),
    };
    if (pairs.length === 0 || items.length === 0) {
        return marks;
    }
    // what each agent item's prose parts say as the pair keeps it, read once for all the pairs and only if one needs it
    let bodies: (string[] | null)[] | null = null;
    const indexOfReply = (text: string): number => {
        bodies ??= items.map((item) =>
            item.kind === "agent"
                ? item.parts.flatMap((part) => (part.kind === "prose" ? [replyBody(part.text).trim()] : []))
                : null
        );
        for (let i = bodies.length - 1; i >= 0; i--) {
            if (bodies[i]?.includes(text)) {
                return i;
            }
        }
        return -1;
    };

    // each round found in Chat, oldest first, and the block of rounds of one judge agent it belongs to
    type Round = { view: PairView; start: number; end: number; ended: boolean; lastTurn: number; block: Round[] };
    const rounds: Round[] = [];
    const blocks: Round[][] = [];
    // oldest first: a later round's bar is written over an earlier one's, and its line comes after
    for (const view of [...pairs].sort((a, b) => a.createdts - b.createdts)) {
        const messages = view.messages ?? [];
        const firstAt = messages.findIndex((m) => m.from === "worker");
        const firstText = firstAt < 0 ? "" : messages[firstAt].text.trim();
        if (firstText === "") {
            continue;
        }
        const start = indexOfReply(firstText);
        if (start < 0) {
            continue;
        }
        const ended = view.state === "ended";
        let end = items.length - 1;
        if (ended) {
            const lastText =
                messages
                    .filter((m) => m.from === "worker")
                    .at(-1)
                    ?.text.trim() ?? "";
            end = Math.max(start, lastText === "" ? start : indexOfReply(lastText));
        }
        const judged = messages.slice(firstAt + 1).some((m) => m.from === "judge");
        const line: PairMarkLine = {
            pairId: view.id,
            state: ended ? "ended" : judged ? "live" : "reading",
            startTs: view.createdts,
            endTs: view.lastts,
            agreed: view.decided?.agreed?.length ?? 0,
            open: view.decided?.open?.length ?? 0,
        };
        const key = items[start].key;
        const lines = marks.lines.get(key);
        if (lines != null) {
            lines.push(line);
        } else {
            marks.lines.set(key, [line]);
        }
        // the session's last turn: the last prompt from the round's reply on that relayed one of its judges' replies, the
        // item a withheld one sits under, or the item of the last worker reply the pair took, whichever is latest
        let lastTurn = -1;
        for (let i = items.length - 1; i >= start; i--) {
            if (holdsJudgeOf(items[i], view)) {
                lastTurn = i;
                break;
            }
        }
        for (let n = messages.length - 1; n > firstAt; n--) {
            const text = messages[n].from === "worker" ? messages[n].text.trim() : "";
            const at = text === "" ? -1 : indexOfReply(text);
            if (at >= 0) {
                lastTurn = Math.max(lastTurn, at);
                break;
            }
        }
        // a withheld reply goes under the item of the worker message before it: it answers that one, and the agent never
        // saw it, so nothing of the agent's comes after it in answer
        let anchor = -1;
        messages.forEach((m, n) => {
            if (m.from === "worker") {
                const text = m.text.trim();
                anchor = text === "" ? -1 : indexOfReply(text);
                return;
            }
            if (m.from !== "judge" || !m.withheld || anchor < 0) {
                return;
            }
            lastTurn = Math.max(lastTurn, anchor);
            let seenThrough = n + 1;
            while (messages[seenThrough]?.from === "system") {
                seenThrough++;
            }
            const key = items[anchor].key;
            const under = marks.withheld.get(key);
            const reply: WithheldReply = { pairId: view.id, message: m, index: n, seenThrough };
            if (under != null) {
                under.push(reply);
            } else {
                marks.withheld.set(key, [reply]);
            }
        });
        // the newest block whose latest round has one of this round's judges: a judge woken again continues it
        const tabs = new Set((view.judges ?? []).map((j) => j.tab).filter((t) => t !== ""));
        let block: Round[] | undefined;
        for (let b = blocks.length - 1; b >= 0 && block == null; b--) {
            if ((blocks[b][blocks[b].length - 1].view.judges ?? []).some((j) => tabs.has(j.tab))) {
                block = blocks[b];
            }
        }
        if (block == null) {
            block = [];
            blocks.push(block);
        }
        // a relaying pair takes every turn after its reply: its session runs to the bottom, as its bar does
        if (view.state === "relaying") {
            lastTurn = items.length - 1;
        }
        const round: Round = { view, start, end, ended, lastTurn, block };
        block.push(round);
        rounds.push(round);
    }
    const owners: (PairBar | undefined)[] = new Array(items.length);
    for (const round of rounds) {
        const { block } = round;
        const at = block.indexOf(round);
        const next = block[at + 1];
        // a round with a later one in its block runs on to the turn before that one starts, so the block reads as one
        const end = next != null ? Math.max(round.end, next.start - 1) : round.end;
        const newest = block[block.length - 1];
        for (let i = round.start; i <= end; i++) {
            owners[i] = { pairId: round.view.id, ended: newest.ended };
        }
        const first = block[0];
        marks.blockStarts.set(round.view.id, items[first.start].key);
        // the tint runs from the block's first reply down to the last turn of any of its rounds
        if (round === newest) {
            const lastTurn = Math.max(...block.map((r) => r.lastTurn));
            for (let i = first.start; i <= lastTurn; i++) {
                marks.tinted.add(items[i].key);
            }
        }
    }
    // in the order of the conversation, as its rows are drawn
    owners.forEach((owner, i) => {
        if (owner != null) {
            marks.bars.set(items[i].key, owner);
        }
    });
    return marks;
}

/** Pure: the key of the item the judge block whose bar covers `key` started from (its first round's reply, where that
 *  round's ⚖ line sits), or null when no round's bar covers it. The pinned prompt's band offers a jump there
 *  (chatconversation.tsx). */
export function roundStartOf(marks: PairMarks, key: string): string | null {
    const pairId = marks.bars.get(key)?.pairId;
    return pairId == null ? null : (marks.blockStarts.get(pairId) ?? null);
}

/** Pure: the first line a reply says, as the pair keeps it (`replyBody`, Markdown marks kept), for the judge session's
 *  root row over the pinned entry; "" for an item with no prose. */
export function replyFirstLine(item: ChatItem | undefined): string {
    if (item?.kind !== "agent") {
        return "";
    }
    for (const part of item.parts) {
        if (part.kind !== "prose") {
            continue;
        }
        const line = replyBody(part.text)
            .split("\n")
            .map((l) => l.trim())
            .find((l) => l !== "");
        if (line != null) {
            return line;
        }
    }
    return "";
}

/** Pure: the name a withheld reply's judge has in its pair, "Judge" when the pair names none for its tab. */
export function judgeNameOf(pairs: readonly PairView[], reply: WithheldReply): string {
    const view = pairs.find((p) => p.id === reply.pairId);
    return view?.judges?.find((j) => j.tab === reply.message.tab)?.name || "Judge";
}

// ---- the line's words ----

const pad2 = (n: number) => String(n).padStart(2, "0");

/** local `HH:MM` */
function clock(ts: number): string {
    const at = new Date(ts);
    return `${pad2(at.getHours())}:${pad2(at.getMinutes())}`;
}

const OPEN_PAIR = "Open pair";

/** Pure: the line's text and the action at its end, in Vietnamese when `vi` (the person writes it), else English. A round
 *  still waiting for the judge's first answer counts the seconds since it began, never below 0; a live one says where it
 *  starts; an ended one gives its times and counts and has no action of its own (the whole line opens the pair in Library).
 *  An ended round whose last message is older than its start (it ended with only the reply it began from) reads from its
 *  start to its start. A folded round draws its card instead (foldCardWords). */
export function markWords(line: PairMarkLine, vi: boolean, nowMs: number): { text: string; action: string } {
    return roundWords(line, vi, nowMs);
}

/** A folded round's card (chatpairmark.tsx FoldedRoundCard): its head, the action at the head's end ("" for an ended
 *  round, whose head opens its page in Library), the Decided items it lists (still open first, then the newest agreed,
 *  at most `max`), how many more there are in words ("" for none), and the words of the button that shows the turns. */
export type FoldCardWords = {
    head: string;
    action: string;
    items: { kind: "open" | "agreed"; text: string }[];
    more: string;
    show: string;
};

/** Pure: the words of a folded round's card, in Vietnamese when `vi`. `hidden` is how many turns the fold hides, `judges`
 *  the judges' names (none: the head leaves them out), `decided` the round's Decided list. The head says what the line
 *  says, plus who judges and how many turns are folded: a reading round its seconds, a live one when it began, an ended
 *  one its span; the counts of agreed and open once the judge has answered. */
export function foldCardWords(
    line: PairMarkLine,
    vi: boolean,
    nowMs: number,
    hidden: number,
    judges: readonly string[],
    decided: { agreed?: readonly PairItem[] | null; open?: readonly PairItem[] | null } | null | undefined,
    max = 3
): FoldCardWords {
    const turns = vi ? `${hidden} lượt` : `${hidden} ${hidden === 1 ? "turn" : "turns"}`;
    const names = judges.filter((n) => n !== "").join(", ");
    const counts = vi ? `${line.agreed} chốt, ${line.open} còn mở` : `${line.agreed} agreed, ${line.open} open`;
    let parts: string[];
    switch (line.state) {
        case "reading": {
            const secs = Math.max(0, Math.floor((nowMs - line.startTs) / 1000));
            parts = [vi ? `⚖ Judge đang chấm · ${secs} s` : `⚖ The judge is reading · ${secs} s`, names, turns];
            break;
        }
        case "live":
            parts = [
                vi ? "⚖ Vòng judge" : "⚖ Judge round",
                names,
                `${vi ? "từ" : "from"} ${clock(line.startTs)}`,
                turns,
                counts,
            ];
            break;
        case "ended":
            parts = [
                vi ? "⚖ Vòng judge" : "⚖ Judge round",
                names,
                `${clock(line.startTs)}–${clock(Math.max(line.endTs, line.startTs))}`,
                turns,
                counts,
            ];
            break;
    }
    const all = [
        ...(decided?.open ?? []).map((item) => ({ kind: "open" as const, text: item.text.trim() })),
        ...[...(decided?.agreed ?? [])].reverse().map((item) => ({ kind: "agreed" as const, text: item.text.trim() })),
    ].filter((item) => item.text !== "");
    const rest = all.length - Math.min(all.length, max);
    return {
        head: parts.filter((p) => p !== "").join(" · "),
        action: line.state === "ended" ? "" : OPEN_PAIR,
        items: all.slice(0, max),
        more: rest <= 0 ? "" : vi ? `+${rest} mục nữa` : `+${rest} more`,
        show: vi ? `Hiện ${turns}` : `Show ${turns}`,
    };
}

function roundWords(line: PairMarkLine, vi: boolean, nowMs: number): { text: string; action: string } {
    switch (line.state) {
        case "reading": {
            const secs = Math.max(0, Math.floor((nowMs - line.startTs) / 1000));
            const text = vi ? `Judge đang chấm reply này · ${secs} s` : `The judge is reading this reply · ${secs} s`;
            return { text, action: OPEN_PAIR };
        }
        case "live":
            return {
                text: vi ? "⚖ Vòng judge bắt đầu ở đây" : "⚖ The judge round starts here",
                action: OPEN_PAIR,
            };
        case "ended": {
            const span = `${clock(line.startTs)}–${clock(Math.max(line.endTs, line.startTs))}`;
            const text = vi
                ? `⚖ Vòng judge ${span} · ${line.agreed} chốt, ${line.open} còn mở`
                : `⚖ Judge round ${span} · ${line.agreed} agreed, ${line.open} open`;
            return { text, action: "" };
        }
    }
}

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// What a board's talk says, for the board cell, Library → Boards and Chat's board card: a turn's shown state, the one
// turn the status line under the canvas shows, the header's facts, the one turn Undo can take back, and the shapes a
// press on a History row marks (turnMarks). Pure: no React, no RPC.

import { turnMarks, type MarkRequest } from "./boardmarks";

// Past this long answering, a turn reads "Still answering" and offers Stop.
export const SLOW_MS = 45_000;

const MS_PER_SECOND = 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// `BoardTurn.state` as wavesrv writes it (pkg/boarddrawer)
const STATE_WAITING = "waiting";
const STATE_ANSWERING = "answering";
const STATE_ANSWERED = "answered";
const STATE_FORWARDED = "forwarded";
const STATE_FAILED = "failed";
const STATE_STOPPED = "stopped";

// `BoardTurn.forward.state` as wavesrv writes it (pkg/boarddrawer): waiting and sent both read as sent to the agent
const FORWARD_REPLIED = "replied";
const FORWARD_AGENTGONE = "agentgone";

// `BoardTurn.kind`: the agent's `wsh board draw` (drawn or failed); older talks also hold the person's asks ("ask")
export const KIND_REQUEST = "request";
// an answer the person typed into an answer box: sent to the board's agent as a board turn, never drawn
export const KIND_ANSWER = "answer";

export type TurnShown = "waiting" | "answering" | "slow" | "drawn" | "forwarded" | "failed" | "stopped";

export interface TurnView {
    state: TurnShown;
    seconds: number; // answering and slow: since the turn started answering; else 0
}

function pad2(n: number): string {
    return String(n).padStart(2, "0");
}

export function plural(n: number, word: string): string {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
}

// "15:20" for today, "12 Nov" for another day
export function talkTime(ts: number, now: number): string {
    const d = new Date(ts);
    const today = new Date(now);
    const sameDay =
        d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
    return sameDay ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

function shownState(turn: BoardTurn, now: number): TurnShown {
    switch (turn.state) {
        case STATE_ANSWERING:
            return now - (turn.startedts || turn.ts) >= SLOW_MS ? "slow" : "answering";
        case STATE_ANSWERED:
            return "drawn";
        case STATE_FORWARDED:
            return "forwarded";
        case STATE_FAILED:
            return "failed";
        case STATE_STOPPED:
            return "stopped";
        case STATE_WAITING:
        default:
            return "waiting";
    }
}

export function turnView(turn: BoardTurn, now: number): TurnView {
    const state = shownState(turn, now);
    const running = state === "answering" || state === "slow";
    return {
        state,
        seconds: running ? Math.max(0, Math.floor((now - (turn.startedts || turn.ts)) / MS_PER_SECOND)) : 0,
    };
}

// The one turn the status line under a board's canvas shows, or null for none (the line is gone): the turn the drawer
// is on (answering or slow; one runs at a time per board), else the next one queued, else the latest turn when it
// failed, so its reason and Retry stay until a later turn lands. A drawn, stopped or forwarded latest turn shows nothing.
export function statusTurn(
    talk: BoardTalk | null | undefined,
    now: number
): { turn: BoardTurn; view: TurnView } | null {
    const all = talk?.turns ?? [];
    const pick =
        all.find((t) => t.state === STATE_ANSWERING) ??
        all.find((t) => t.state === STATE_WAITING) ??
        (all.length > 0 && all[all.length - 1].state === STATE_FAILED ? all[all.length - 1] : undefined);
    return pick == null ? null : { turn: pick, view: turnView(pick, now) };
}

/** The turn Undo takes back: the one the talk's undo snapshot is of (the board's latest drawn turn), once it is answered
 *  and not undone, or null. Null too while another turn is waiting or answering: its landing replaces the snapshot, so
 *  the button is hidden then. Only a hint: undoBoardTurn is what closes the race, since wavesrv holds the board for the
 *  undo and refuses it (changing nothing) while a turn runs, however stale the talk this was read from. */
export function undoableTurn(talk: BoardTalk | null | undefined): string | null {
    const turns = talk?.turns ?? [];
    const turnid = talk?.undo?.turnid;
    if (turnid == null || turns.some((t) => t.state === STATE_WAITING || t.state === STATE_ANSWERING)) {
        return null;
    }
    const turn = turns.find((t) => t.id === turnid);
    return turn != null && turn.state === STATE_ANSWERED && !turn.undonets ? turnid : null;
}

// One turn as a row of the History menu in a board's header.
export interface HistoryRow {
    id: string;
    time: string; // when it landed, else when it was asked: "15:20", "12 Nov"
    title: string; // what was drawn, else what was asked or briefed; an answer: `Answer: <the question it answers>`
    brief: string; // the whole request or question (an answer: your words), for the row's tooltip
    by: "agent" | "you";
    state: TurnShown;
    stateText: string;
    // a drawn turn's counts ("+14 shapes · 2 changed"), a failed one's reason; an answer's: the agent's reply on one
    // line once it replied, or why it was not delivered
    detail: string;
    drawingId: string | null; // the drawing a press on the row eases to, null when none on the board is its
    undoable: boolean; // the row Undo takes back: the board's latest drawn turn (undoableTurn)
    undone: boolean; // the turn was taken back
    marks: MarkRequest | null; // the shapes a press marks on its drawing (turnMarks); null for a row that marks none
}

const HISTORY_STATE: Record<TurnShown, string> = {
    waiting: "Queued",
    answering: "Answering",
    slow: "Still answering",
    drawn: "Drawn",
    forwarded: "Sent to the agent",
    failed: "Couldn't draw",
    stopped: "Stopped",
};

function counts(turn: BoardTurn): string {
    const parts: string[] = [];
    if (turn.added) {
        parts.push(`+${plural(turn.added, "shape")}`);
    }
    if (turn.changed) {
        parts.push(`${turn.changed} changed`);
    }
    if (turn.removed) {
        parts.push(`${turn.removed} removed`);
    }
    return parts.join(" · ");
}

// The drawing a drawn turn made or changed: the one an edit named, else the newest drawing titled as the turn is (the
// drawer's title names a new drawing's frame). Null when that drawing is gone from the board.
function turnDrawing(turn: BoardTurn, drawings: readonly { id: string; title: string }[]): string | null {
    if (turn.drawingid && drawings.some((d) => d.id === turn.drawingid)) {
        return turn.drawingid;
    }
    if (!turn.title) {
        return null;
    }
    for (let i = drawings.length - 1; i >= 0; i--) {
        if (drawings[i].title === turn.title) {
            return drawings[i].id;
        }
    }
    return null;
}

const oneLine = (s: string | undefined): string => (s ?? "").split(/\s+/).filter(Boolean).join(" ");

// An answer turn's row (kind "answer": your words in an answer box, sent to the board's agent). It is named by the
// question it answers, `Answer: <question>`, and its forward says how it went: sent (waiting for the agent, or typed
// into it), replied (the agent's reply, on one line, is its detail) or not delivered (the reason is its detail). Every
// other forwarded turn keeps the plain forwarded row.
function answerRow(turn: BoardTurn): { title: string; stateText: string; detail: string } {
    const asked = oneLine(turn.answerto);
    const title = asked !== "" ? `Answer: ${asked}` : "Answer";
    const forward = turn.forward;
    if (forward?.state === FORWARD_REPLIED) {
        return { title, stateText: "Replied", detail: oneLine(forward.reply) };
    }
    if (forward?.state === FORWARD_AGENTGONE) {
        return { title, stateText: "Not delivered", detail: forward.reason ?? "" };
    }
    return { title, stateText: HISTORY_STATE.forwarded, detail: "" };
}

// The board's talk as the History menu lists it, newest first. `drawings` is the drawings row the open canvas publishes
// (boardDrawingsAtom), so a row can ease to its drawing; with none published no row has one.
export function historyRows(
    talk: BoardTalk | null | undefined,
    drawings: readonly { id: string; title: string }[],
    now: number
): HistoryRow[] {
    const undoable = undoableTurn(talk);
    return [...(talk?.turns ?? [])].reverse().map((turn) => {
        const view = turnView(turn, now);
        const drawn = view.state === "drawn";
        const drawingId = drawn ? turnDrawing(turn, drawings) : null;
        // an answer turn is forwarded, never drawn: in a state it should not hold it reads as any other turn
        const answer = turn.kind === KIND_ANSWER && view.state === "forwarded" ? answerRow(turn) : null;
        return {
            id: turn.id,
            time: talkTime(turn.answeredts || turn.ts, now),
            title: answer?.title ?? turnText(turn),
            brief: (turn.question || turn.context || "").trim(),
            by: turn.kind === KIND_REQUEST ? "agent" : "you",
            state: view.state,
            stateText: answer?.stateText ?? HISTORY_STATE[view.state],
            detail: answer?.detail ?? (drawn ? counts(turn) : view.state === "failed" ? (turn.reason ?? "") : ""),
            drawingId,
            undoable: undoable === turn.id,
            undone: !!turn.undonets,
            marks: drawingId != null ? turnMarks(turn) : null,
        };
    });
}

// "12s", "1m 5s": how long a turn has been answering
export function elapsedLabel(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    if (s < 60) {
        return `${s}s`;
    }
    return s % 60 === 0 ? `${s / 60}m` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

// the words a turn is named by: what the drawer says it drew, else what was asked, else the agent's briefing
export function turnText(turn: BoardTurn): string {
    return turn.title || turn.question || turn.context || "Drawing";
}

// "9 shapes · drawn 15:20"; a board nothing was drawn on reads "empty · created 15:20"
export function boardFacts(info: BoardInfo, now: number): string {
    const shapes = info.shapes ?? 0;
    if (shapes === 0 && !info.drawnts) {
        return `empty · created ${talkTime(info.createdts, now)}`;
    }
    const facts = [plural(shapes, "shape")];
    if (info.drawnts) {
        facts.push(`drawn ${talkTime(info.drawnts, now)}`);
    }
    return facts.join(" · ");
}

// a board's agent is alive while its tab is in the roster (sleeping included)
export function agentAlive(agentTabId: string | undefined, roster: readonly { id: string }[]): boolean {
    return agentTabId != null && agentTabId !== "" && roster.some((a) => a.id === agentTabId);
}

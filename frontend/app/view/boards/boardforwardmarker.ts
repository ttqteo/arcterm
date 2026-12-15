// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Reads the message wavesrv types into an agent for a turn forwarded from a board: the mirror of boardforward.Marker
// (a question) and boardforward.AnswerMarker (an answer typed into an answer box) in pkg/boardforward. Chat draws the
// chip from it and hides the marker line. Pure.

const HEAD = '[From board "';
const ANSWER_HEAD = '[Answer on board "';
const ON = " · on ";
const TURN = " · turn ";
const END = "]";
const ANSWER_TO = '" · '; // an answer's board name ends here, and its question follows

export interface BoardForward {
    board: string;
    on: string; // the selected shapes' labels; "" when none were selected, and for an answer
    answerTo?: string; // an answer typed into an answer box: the question the box asked. Absent for a question.
    turnId: string;
    question: string; // your words, without the marker line (an answer's words too)
}

// The first line of a question is `[From board "<board>"[ · on <labels>] · turn <id>]`, then your words; of an answer
// `[Answer on board "<board>" · <question> · turn <id>]`, then your words. Go does not escape the board name, the labels
// or the question, so the id is read from the line's end. A question's board name ends at the first `" · on ` (a board
// name rarely holds a quote) or, with no selection, at the closing quote; an answer's at the first `" · `, so the
// question may hold ` · ` and ` · turn ` but a board name holding `" · ` is read short.
export function parseBoardForward(text: string): BoardForward | null {
    const answer = text.startsWith(ANSWER_HEAD);
    if (!answer && !text.startsWith(HEAD)) {
        return null;
    }
    const head = answer ? ANSWER_HEAD : HEAD;
    const nl = text.indexOf("\n");
    const first = nl < 0 ? text : text.slice(0, nl);
    const question = nl < 0 ? "" : text.slice(nl + 1);
    if (!first.endsWith(END)) {
        return null;
    }
    const turnAt = first.lastIndexOf(TURN);
    if (turnAt < head.length) {
        return null;
    }
    const turnId = first.slice(turnAt + TURN.length, first.length - END.length);
    if (turnId === "" || /\s/.test(turnId)) {
        return null;
    }
    const middle = first.slice(head.length, turnAt);
    if (answer) {
        const toAt = middle.indexOf(ANSWER_TO);
        if (toAt < 0) {
            return null;
        }
        return {
            board: middle.slice(0, toAt),
            on: "",
            answerTo: middle.slice(toAt + ANSWER_TO.length),
            turnId,
            question,
        };
    }
    const onAt = middle.indexOf(`"${ON}`);
    if (onAt >= 0) {
        return { board: middle.slice(0, onAt), on: middle.slice(onAt + 1 + ON.length), turnId, question };
    }
    if (!middle.endsWith('"')) {
        return null;
    }
    return { board: middle.slice(0, -1), on: "", turnId, question };
}

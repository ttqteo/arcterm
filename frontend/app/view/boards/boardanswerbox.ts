// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The answer box (boardgrid.ts lays it out, role "answer"): which box a point is on, what it holds, and what leaving its field
// does to the board. Pure, on the elements as Excalidraw holds them: the canvas opens the field (boardanswerinput.tsx), measures
// the text this changes (boardconvert.ts measureTexts, so the box grows to its words), saves, and makes the call a commit says
// to make.
//
// An answer box is a rectangle with `customData.role === "answer"` that keeps the question, the hint and the words last
// sent (`sent`, "" until sent) in its customData, and a bound text: the hint in grey until the person answers, their words in
// dark ink after. `wsh board shapes` reads the same box (cmd/wsh/cmd/wshcmd-boardshapes.go): the words from the bound text's
// originalText, else its text, the question from the box, and the box unanswered while its words are empty or its hint, so a
// commit sets `text` and `originalText` together and leaves `question` and `hint` alone.

import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { GREY, INK } from "./boardgrid";
import { partAt, type BoardPart } from "./boardparts";

/** What a box holds: the box, its bound text, and the words and notes kept on the box. */
export interface AnswerParts {
    box: ExcalidrawElement;
    /** the box's bound text: the hint while unanswered, else the person's words */
    text: ExcalidrawElement;
    question: string;
    hint: string;
    /** the words last sent, "" before the first send */
    sent: string;
    /** the person's words as typed, trimmed; "" while the box is unanswered (its text is empty or the hint) */
    words: string;
    unanswered: boolean;
}

/** One answer for the agent: the question the box asks and the person's trimmed words. */
export interface AnswerSend {
    question: string;
    words: string;
}

export interface AnswerCommit {
    /** the scene with the commit's changes; its own list, whether or not anything changed */
    elements: ExcalidrawElement[];
    /** the text whose words changed: to measure again before it is shown, so its box grows to hold it */
    textIds: string[];
    changed: boolean;
    /** the answer to send, null when there is none to send */
    send: AnswerSend | null;
}

function dataOf(el: ExcalidrawElement): Record<string, unknown> {
    return (el.customData ?? {}) as Record<string, unknown>;
}

function str(v: unknown): string {
    return typeof v === "string" ? v : "";
}

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

function isAnswerBox(el: ExcalidrawElement): boolean {
    return !el.isDeleted && el.type === "rectangle" && dataOf(el).role === "answer";
}

// the live text bound to a box
function boundText(elements: readonly ExcalidrawElement[], box: ExcalidrawElement): ExcalidrawElement | undefined {
    return elements.find((el) => !el.isDeleted && el.type === "text" && el.containerId === box.id);
}

function textWords(el: ExcalidrawElement): string {
    const t = el as unknown as { text?: string; originalText?: string };
    return t.originalText || t.text || "";
}

/** The answer box under scene point (x, y), edges included, the topmost of boxes that overlap; null on its question, on
 *  the gap between them or on any other shape. A box with no live bound text is no answer box (it has nowhere to hold
 *  the words), so the point is left to Excalidraw. Rotation is ignored, as the drawer draws nothing rotated. */
export function answerBoxAt(elements: readonly ExcalidrawElement[], x: number, y: number): ExcalidrawElement | null {
    for (let i = elements.length - 1; i >= 0; i--) {
        const el = elements[i];
        if (!isAnswerBox(el) || x < el.x || x > el.x + el.width || y < el.y || y > el.y + el.height) {
            continue;
        }
        if (boundText(elements, el) != null) {
            return el;
        }
    }
    return null;
}

/** The part whose "Read <part>" label shows under scene point (x, y): partAt, except null on a live answer box (answerBoxAt).
 *  Below the read zoom that label sits at the part's top-left and takes pointer events, so on a small answer box it would
 *  cover the box and take the double-click that opens its field (and ease the view away on the first press). The part stays
 *  readable from any other point of it, and by the arrow keys. */
export function partUnder(
    parts: readonly BoardPart[],
    elements: readonly ExcalidrawElement[],
    x: number,
    y: number
): number | null {
    if (answerBoxAt(elements, x, y) != null) {
        return null;
    }
    return partAt(parts, x, y);
}

/** The parts of the live answer box `boxId`; null when it is none (a text, a deleted box, a box with no bound text). */
export function answerParts(elements: readonly ExcalidrawElement[], boxId: string): AnswerParts | null {
    const box = elements.find((el) => el.id === boxId);
    if (box == null || !isAnswerBox(box)) {
        return null;
    }
    const text = boundText(elements, box);
    if (text == null) {
        return null;
    }
    const data = dataOf(box);
    const hint = str(data.hint);
    const shown = textWords(text);
    const unanswered = oneLine(shown) === "" || oneLine(shown) === oneLine(hint);
    return {
        box,
        text,
        question: str(data.question),
        hint,
        sent: str(data.sent),
        words: unanswered ? "" : shown.trim(),
        unanswered,
    };
}

function nonce(): number {
    return Math.floor(Math.random() * 2 ** 31);
}

// the box's text with these words in this colour, its version bumped so a canvas that reconciles by version takes it
function withWords(
    elements: readonly ExcalidrawElement[],
    textId: string,
    words: string,
    color: string,
    now: number
): ExcalidrawElement[] {
    return elements.map((el) =>
        el.id === textId
            ? ({
                  ...el,
                  text: words,
                  originalText: words,
                  strokeColor: color,
                  version: el.version + 1,
                  versionNonce: nonce(),
                  updated: now,
              } as ExcalidrawElement)
            : el
    );
}

/** Leaving the field with `typed` in it. The words are trimmed.
 *  - Empty: the hint comes back in grey (nothing to change on a box that still holds it), and nothing is sent.
 *  - The words the box already shows: the box stays as it is.
 *  - Other words: the bound text takes them in dark ink (`text` and `originalText` both, as Excalidraw's own edit does) with
 *    its version bumped, and `textIds` names it, for the caller to measure again.
 *  Words go out when they differ from `sent`, whether or not the box changed: words the box shows that never went out (a
 *  send that failed leaves `sent` as it was) go out on the next leave. `sent` itself is set by markSent once the call returns. */
export function commitAnswer(
    elements: readonly ExcalidrawElement[],
    boxId: string,
    typed: string,
    now: number
): AnswerCommit {
    const parts = answerParts(elements, boxId);
    if (parts == null) {
        return { elements: [...elements], textIds: [], changed: false, send: null };
    }
    const words = typed.trim();
    if (words === "") {
        if (parts.unanswered) {
            return { elements: [...elements], textIds: [], changed: false, send: null };
        }
        return {
            elements: withWords(elements, parts.text.id, parts.hint, GREY, now),
            textIds: [parts.text.id],
            changed: true,
            send: null,
        };
    }
    const send = words !== parts.sent ? { question: parts.question, words } : null;
    if (!parts.unanswered && words === parts.words) {
        return { elements: [...elements], textIds: [], changed: false, send };
    }
    return {
        elements: withWords(elements, parts.text.id, words, INK, now),
        textIds: [parts.text.id],
        changed: true,
        send,
    };
}

/** The box with `sent` set to the words that went out, its version bumped so the board saves it. A scene with no such box
 *  comes back as it was. */
export function markSent(
    elements: readonly ExcalidrawElement[],
    boxId: string,
    words: string,
    now: number
): ExcalidrawElement[] {
    return elements.map((el) =>
        el.id === boxId && isAnswerBox(el)
            ? ({
                  ...el,
                  customData: { ...dataOf(el), sent: words },
                  version: el.version + 1,
                  versionNonce: nonce(),
                  updated: now,
              } as ExcalidrawElement)
            : el
    );
}

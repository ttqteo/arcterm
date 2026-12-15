// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The answer box's field, over the canvas (boardanswerbox.ts): a double-click on an answer box opens a text field exactly over
// it, with the person's words in it, and Excalidraw's own text editor stays shut there (a board opens in view mode, which
// edits no text). Drawn over Excalidraw like the pointer glow (boardpointerglow.tsx), never into the scene, and following every
// pan and pinch through the canvas's view store without re-rendering the canvas. Enter (Shift+Enter is a new line) or leaving
// the field commits the words; Escape closes it unchanged. A send that failed leaves a line under the box with the reason,
// until the next commit.

import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { answerParts, type AnswerParts } from "./boardanswerbox";
import type { Viewport } from "./boardparts";
import { CLEAN_FACE, faceLineHeight } from "./boardstyle";

interface ViewSource {
    subscribe: (fn: () => void) => () => void;
    get: () => Viewport | null;
}

/** A send that failed: the box it was for, and why. */
export interface AnswerError {
    id: string;
    message: string;
}

// the field's border, in screen pixels (it is a box-sizing: border-box field, so its height counts it)
const BORDER = 2;
// where Excalidraw puts a bound text, left-aligned, from its box's edge (BOUND_TEXT_PADDING): the words sit there when the
// field closes, so they sit there while it is open
const PAD_X = 5;
const PAD_Y = 12;
// the line under the box, in screen pixels
const ERROR_GAP = 4;

function onView(box: ExcalidrawElement, vp: Viewport) {
    return {
        left: (box.x + vp.scrollX) * vp.zoom,
        top: (box.y + vp.scrollY) * vp.zoom,
        width: box.width * vp.zoom,
        height: box.height * vp.zoom,
    };
}

function AnswerField({
    parts,
    vp,
    onCommit,
    onCancel,
}: {
    parts: AnswerParts;
    vp: Viewport;
    onCommit: (boxId: string, words: string) => void;
    onCancel: () => void;
}) {
    const [value, setValue] = useState(parts.words);
    const ref = useRef<HTMLTextAreaElement>(null);
    // the field commits or cancels once: Escape closes it, and the blur of its unmounting must not commit
    const doneRef = useRef(false);
    const at = onView(parts.box, vp);
    const text = parts.text as unknown as { fontSize?: number; lineHeight?: number };
    const fontSize = (text.fontSize ?? 16) * vp.zoom;
    const lineHeight = text.lineHeight ?? faceLineHeight(CLEAN_FACE);

    useLayoutEffect(() => {
        const field = ref.current;
        field?.focus();
        field?.select();
    }, []);
    // as tall as its words (never under the box, see minHeight below), so it grows as they wrap to more lines
    useLayoutEffect(() => {
        const field = ref.current;
        if (field == null) {
            return;
        }
        field.style.height = "auto";
        field.style.height = `${field.scrollHeight + 2 * BORDER}px`;
    }, [value, at.height, at.width, fontSize]);

    function finish(words: string): void {
        if (doneRef.current) {
            return;
        }
        doneRef.current = true;
        onCommit(parts.box.id, words);
    }
    function cancel(): void {
        if (doneRef.current) {
            return;
        }
        doneRef.current = true;
        onCancel();
    }
    function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>): void {
        // an Enter that ends a composition (Vietnamese on a Mac's input method) is not the person's
        if (e.nativeEvent.isComposing) {
            return;
        }
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            finish(value);
        } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            cancel();
        }
    }
    return (
        <textarea
            ref={ref}
            data-board-answer-input={parts.box.id}
            aria-label={parts.question !== "" ? `Your answer to: ${parts.question}` : "Your answer"}
            rows={1}
            value={value}
            placeholder={parts.hint}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={() => finish(value)}
            className="pointer-events-auto absolute box-border resize-none overflow-hidden rounded-[8px] border-2 border-accent bg-surface-raised text-primary outline-none placeholder:text-muted"
            style={{
                left: at.left,
                top: at.top,
                width: at.width,
                minHeight: at.height,
                padding: `${PAD_Y * vp.zoom}px ${PAD_X * vp.zoom}px`,
                fontSize,
                lineHeight,
                fontFamily: '"Liberation Sans", Arimo, sans-serif',
            }}
        />
    );
}

export function AnswerInput({
    views,
    elements,
    openId,
    error,
    onCommit,
    onCancel,
}: {
    views: ViewSource;
    elements: () => readonly ExcalidrawElement[];
    // the answer box whose field is open, none when it is shut
    openId: string | null;
    error: AnswerError | null;
    onCommit: (boxId: string, words: string) => void;
    onCancel: () => void;
}) {
    const vp = useSyncExternalStore(views.subscribe, views.get);
    // this renders on every frame of a pan: with nothing open it reads nothing
    if (vp == null || (openId == null && error == null)) {
        return null;
    }
    const els = elements();
    const open = openId != null ? answerParts(els, openId) : null;
    const failed = error != null ? answerParts(els, error.id) : null;
    if (open == null && failed == null) {
        return null;
    }
    const under = failed != null ? onView(failed.box, vp) : null;
    return (
        <div data-board-answer-layer className="pointer-events-none absolute inset-0 z-[6]">
            {open != null ? (
                <AnswerField key={open.box.id} parts={open} vp={vp} onCommit={onCommit} onCancel={onCancel} />
            ) : null}
            {under != null && error != null ? (
                <div
                    data-board-answer-error={error.id}
                    role="alert"
                    className="absolute text-[11.5px] leading-[1.4] text-error [overflow-wrap:anywhere]"
                    style={{ left: under.left, top: under.top + under.height + ERROR_GAP, width: under.width }}
                >
                    Not sent: {error.message}
                </div>
            ) : null}
        </div>
    );
}

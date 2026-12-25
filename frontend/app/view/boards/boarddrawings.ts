// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A board's drawings: each is an Excalidraw frame, numbered in its customData. Reads which drawings there are,
// which one the view shows, which one a selection names, what is inside one and the view that fits one whole.
// Pure: no React, no Excalidraw runtime.

import type { ExcalidrawElement, ExcalidrawFrameElement } from "@excalidraw/excalidraw/element/types";
import type { Viewport } from "./boardparts";

const DRAWING_KEY = "arcDrawing";
// the mark of a board's model frame, beside the drawing number; at most one frame per board carries it
const MODEL_KEY = "main";
// a drawing fits whole with a tenth of the view left around it
const FIT = 0.9;
// a view this close to where a fit put it, in screen pixels and in zoom, has not been moved since
const AT_FIT_PX = 0.5;
const AT_FIT_ZOOM = 1e-4;

export interface Drawing {
    id: string;
    n: number;
    title: string;
    // the board's model frame; optional so a literal built by hand still types, drawingsOf always sets it
    main?: boolean;
    bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

// excalidraw's appState terms: the visible scene runs from -scrollX to -scrollX + width / zoom
export interface ViewRect {
    scrollX: number;
    scrollY: number;
    zoom: number;
    width: number;
    height: number;
}

// the last fit to a drawing: which one, and the view it gave
export interface FittedView extends Viewport {
    id: string;
}

// what the open canvas of a board publishes for the drawings row: the drawings in order and the one in view. Which of
// them are unread is the board's unread store (boardunreadstore.ts), kept whether or not a canvas is open.
export interface BoardDrawings {
    drawings: { id: string; n: number; title: string; main?: boolean }[];
    inView: string | null;
}

export function isFrame(el: ExcalidrawElement): el is ExcalidrawFrameElement {
    return el.type === "frame";
}

// null for a frame made by hand in Edit
export function drawingNumber(el: ExcalidrawElement): number | null {
    const n = el.customData?.[DRAWING_KEY];
    return typeof n === "number" ? n : null;
}

export function drawingData(n: number): Record<string, unknown> {
    return { [DRAWING_KEY]: n };
}

/** Whether a frame is the board's model: its customData says `main: true`. */
export function isModelFrame(el: ExcalidrawElement): boolean {
    return isFrame(el) && el.customData?.[MODEL_KEY] === true;
}

function liveFrames(elements: readonly ExcalidrawElement[]): ExcalidrawFrameElement[] {
    return elements.filter((el): el is ExcalidrawFrameElement => isFrame(el) && !el.isDeleted);
}

/** Pure: the elements with the model mark on the drawing's frame and on no other (a board has one model frame),
 *  keeping the rest of each frame's customData, such as its drawing number. Every frame whose mark changes gets a new
 *  version, so a canvas that reconciles by version takes it; a frame that already is right is left as it is. `null`
 *  clears every mark. A drawing that is no live frame changes nothing. */
export function markModelFrame(
    elements: readonly ExcalidrawElement[],
    drawingId: string | null,
    now: number
): ExcalidrawElement[] {
    if (drawingId != null && !liveFrames(elements).some((f) => f.id === drawingId)) {
        return [...elements];
    }
    return elements.map((el) => {
        if (!isFrame(el) || el.isDeleted) {
            return el;
        }
        const want = el.id === drawingId;
        if (isModelFrame(el) === want) {
            return el;
        }
        const { [MODEL_KEY]: _, ...rest } = el.customData ?? {};
        const customData = want ? { ...rest, [MODEL_KEY]: true } : rest;
        return { ...el, customData, version: el.version + 1, updated: now } as ExcalidrawElement;
    });
}

function toDrawing(f: ExcalidrawFrameElement, n: number): Drawing {
    return {
        id: f.id,
        n,
        title: f.name ?? "",
        main: isModelFrame(f),
        bounds: { minX: f.x, minY: f.y, maxX: f.x + f.width, maxY: f.y + f.height },
    };
}

// numbered drawings in order, then hand frames in element order, numbered on from the highest
export function drawingsOf(elements: readonly ExcalidrawElement[]): Drawing[] {
    const frames = liveFrames(elements);
    const numbered = frames
        .filter((f) => drawingNumber(f) != null)
        .map((f) => toDrawing(f, drawingNumber(f)))
        .sort((a, b) => a.n - b.n);
    const max = numbered.length > 0 ? numbered[numbered.length - 1].n : 0;
    const hand = frames.filter((f) => drawingNumber(f) == null).map((f, i) => toDrawing(f, max + i + 1));
    return [...numbered, ...hand];
}

function visibleArea(d: Drawing, view: ViewRect): number {
    const left = -view.scrollX;
    const top = -view.scrollY;
    const w = Math.min(d.bounds.maxX, left + view.width / view.zoom) - Math.max(d.bounds.minX, left);
    const h = Math.min(d.bounds.maxY, top + view.height / view.zoom) - Math.max(d.bounds.minY, top);
    return w > 0 && h > 0 ? w * h : 0;
}

function isAtFit(view: ViewRect, fitted: FittedView): boolean {
    return (
        Math.abs(view.zoom - fitted.zoom) < AT_FIT_ZOOM &&
        Math.abs(view.scrollX - fitted.scrollX) * view.zoom < AT_FIT_PX &&
        Math.abs(view.scrollY - fitted.scrollY) * view.zoom < AT_FIT_PX
    );
}

// Whether the view was moved by hand since the last fit to a drawing (`fitted`, null for none), whatever size the canvas has
export function movedOffFit(view: ViewRect, fitted: FittedView | null): boolean {
    return fitted == null || !isAtFit(view, fitted);
}

// The drawing covering the most of the view; drawings run oldest to newest, so a tie goes to the newer. A view still where
// a fit put it (`fitted`) shows the drawing it was fitted to instead: a small or a narrow one leaves room beside it, where
// a larger neighbour can cover more, and a drawing you went to would then never be the one in view, nor be read.
export function drawingInView(
    drawings: readonly Drawing[],
    view: ViewRect,
    fitted: FittedView | null = null
): string | null {
    if (fitted != null && isAtFit(view, fitted) && drawings.some((d) => d.id === fitted.id)) {
        return fitted.id;
    }
    let best: string | null = null;
    let bestArea = 0;
    for (const d of drawings) {
        const area = visibleArea(d, view);
        if (area > 0 && area >= bestArea) {
            best = d.id;
            bestArea = area;
        }
    }
    return best;
}

// the drawing's live children, its frame left out: what parts and a reading view work from
export function drawingShapes(elements: readonly ExcalidrawElement[], drawingId: string): ExcalidrawElement[] {
    return elements.filter((el) => !el.isDeleted && !isFrame(el) && el.frameId === drawingId);
}

// → and ← between drawings: the drawing after (step 1) or before (-1) the one in view, or null at either end, with no
// drawings, or with none in view and nothing to step to. With none in view, → goes to the first and ← to the last.
export function stepDrawing(drawings: readonly { id: string }[], inView: string | null, step: 1 | -1): string | null {
    if (drawings.length === 0) {
        return null;
    }
    const at = inView == null ? -1 : drawings.findIndex((d) => d.id === inView);
    if (at < 0) {
        return step === 1 ? drawings[0].id : drawings[drawings.length - 1].id;
    }
    return drawings[at + step]?.id ?? null;
}

// The view follows the newest drawing: true with no drawings, or while the newest is the one in view
export function isFollowing(drawings: readonly Drawing[], inView: string | null): boolean {
    return drawings.length === 0 || inView === drawings[drawings.length - 1].id;
}

// The drawing a board opens fitted to, given the view it was left in (`left`, null for a board never opened here). The
// newest, unless it was left on an earlier drawing that is still there (left not following, its `inView` on the board).
// Null with no drawing, and for a view moved by hand (`moved`): the board comes back to that very place, unless a newer
// drawing landed on a board left following, or the drawing it was on is gone. Closing the board drops `moved`
// (boardsplitstore.ts closeBoard), so a board opened again starts fitted to a whole drawing.
export function drawingToFit(
    drawings: readonly Drawing[],
    left: { following?: boolean; inView?: string | null; newest?: string | null; moved?: boolean } | null
): string | null {
    const newest = drawings.at(-1);
    if (newest == null) {
        return null;
    }
    if (left == null) {
        return newest.id;
    }
    const there = left.inView != null && drawings.some((d) => d.id === left.inView);
    const newer = left.following === true && left.newest !== newest.id;
    if (left.moved === true && !newer && (there || left.inView == null)) {
        return null;
    }
    return left.following !== true && there ? left.inView! : newest.id;
}

// The row the canvas publishes next. Returns prev itself when nothing the row shows changed, so the canvas sets the atom
// only on a change.
export function rowState(
    prev: BoardDrawings | null,
    drawings: readonly Drawing[],
    inView: string | null
): BoardDrawings {
    if (
        prev != null &&
        prev.inView === inView &&
        prev.drawings.length === drawings.length &&
        prev.drawings.every(
            (d, i) =>
                d.id === drawings[i].id &&
                d.n === drawings[i].n &&
                d.title === drawings[i].title &&
                d.main === drawings[i].main
        )
    ) {
        return prev;
    }
    return { drawings: drawings.map(({ id, n, title, main }) => ({ id, n, title, main })), inView };
}

// What a landed answer does to the view, and which drawing it leaves unread. A drawing not there before is new: fit it
// while following (the newest of several, though one answer adds one). Otherwise an edit of the drawing in view is fitted
// again, as it may have grown; an edit of one out of view leaves the view alone. The drawing is unread unless it ends up
// in view of a canvas a person sees (`seen`: shown, in a focused window): a new one landing while not following, an
// edit out of view, and either of them on a canvas not seen. A closed board's file lands with following and seen false
// and no drawing in view, so whatever the answer drew is unread.
export function afterLanding(
    beforeIds: readonly string[],
    following: boolean,
    inView: string | null,
    after: readonly Drawing[],
    editedId: string | undefined,
    seen: boolean
): { fit: string | null; unread: string | null } {
    const had = new Set(beforeIds);
    const added = after.filter((d) => !had.has(d.id));
    if (added.length > 0) {
        const id = added[added.length - 1].id;
        return { fit: following ? id : null, unread: following && seen ? null : id };
    }
    if (editedId == null || !after.some((d) => d.id === editedId)) {
        return { fit: null, unread: null };
    }
    if (editedId === inView) {
        return { fit: editedId, unread: seen ? null : editedId };
    }
    return { fit: null, unread: editedId };
}

// The view that shows one drawing whole: centred, as large as fits the frame in 90% of the view, at most 1:1. Unlike a
// part's view there is no floor on the zoom: the goal is the whole drawing, narrow cell included. Excalidraw maps a
// scene point to the view as (point + scroll) * zoom.
export function drawingViewport(d: Drawing, viewW: number, viewH: number): Viewport {
    const w = d.bounds.maxX - d.bounds.minX;
    const h = d.bounds.maxY - d.bounds.minY;
    const zoom = Math.min(1, FIT * Math.min(viewW / w, viewH / h));
    return {
        zoom,
        scrollX: viewW / (2 * zoom) - (d.bounds.minX + w / 2),
        scrollY: viewH / (2 * zoom) - (d.bounds.minY + h / 2),
    };
}

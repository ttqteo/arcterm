// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Links between a board's shapes and drawings. A shape's link is Excalidraw's element link, "?element=<id>"; the drawer
// writes the bare id, or "@new" for the drawing its answer adds, and resolveLinks turns those into links once the answer
// has landed. A press on a linked shape (in view mode) or on its link icon goes to the drawing the target is in and
// flashes the target, and the view left goes on the board's Back stack; a hover lights the target. Pure: no React, no
// Excalidraw runtime.

import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

// the drawer's link to the drawing its answer adds (pkg/boarddrawer NewDrawingLink)
export const NEW_DRAWING_LINK = "@new";

// how many drawings Back remembers per board
export const MAX_BACK = 20;

export function linkTo(id: string): string {
    return `?element=${encodeURIComponent(id)}`;
}

// the id a link goes to on the board, null for no link or a link elsewhere (a web page)
export function linkTarget(link: string | null | undefined): string | null {
    if (!link) {
        return null;
    }
    const q = link.indexOf("?");
    if (q < 0) {
        return null;
    }
    const id = new URLSearchParams(link.slice(q + 1)).get("element");
    return id ? id : null;
}

// The named elements with the drawer's raw links made links: "@new" to the drawing the answer added (none when it added
// no drawing: the link is dropped), a bare id to that id. A link already a link, or a web address, stays.
export function resolveLinks(
    elements: readonly ExcalidrawElement[],
    ids: ReadonlySet<string>,
    newDrawingId: string | null
): ExcalidrawElement[] {
    return elements.map((el) => {
        const raw = el.link?.trim();
        if (!ids.has(el.id) || !raw || raw.includes("?") || raw.includes("://")) {
            return el;
        }
        const target = raw === NEW_DRAWING_LINK ? newDrawingId : raw;
        return { ...el, link: target ? linkTo(target) : null } as ExcalidrawElement;
    });
}

// the drawing a link's target is: a frame is its own drawing, a shape the drawing it is in; null when the target is
// gone or loose (in no drawing)
export function linkDrawing(elements: readonly ExcalidrawElement[], target: string): string | null {
    const el = elements.find((e) => e.id === target && !e.isDeleted);
    if (el == null) {
        return null;
    }
    if (el.type === "frame") {
        return el.id;
    }
    const frame = el.frameId ? elements.find((e) => e.id === el.frameId && !e.isDeleted) : undefined;
    return frame != null ? frame.id : null;
}

// the link target of the topmost linked shape at scene point (x, y): a label counts as its box. Rotation is ignored, as
// the drawer draws nothing rotated.
export function linkAt(elements: readonly ExcalidrawElement[], x: number, y: number): string | null {
    const byId = new Map(elements.map((el) => [el.id, el]));
    for (let i = elements.length - 1; i >= 0; i--) {
        let el = elements[i];
        if (el.isDeleted || el.type === "frame") {
            continue;
        }
        if (x < el.x || x > el.x + el.width || y < el.y || y > el.y + el.height) {
            continue;
        }
        if (el.type === "text" && el.containerId) {
            el = byId.get(el.containerId) ?? el;
        }
        const target = linkTarget(el.link);
        if (target != null) {
            return target;
        }
    }
    return null;
}

// a viewport point (relative to the page) as a scene point, as Excalidraw maps it
export function sceneAt(
    clientX: number,
    clientY: number,
    st: { offsetLeft: number; offsetTop: number; scrollX: number; scrollY: number; zoom: { value: number } }
): { x: number; y: number } {
    return {
        x: (clientX - st.offsetLeft) / st.zoom.value - st.scrollX,
        y: (clientY - st.offsetTop) / st.zoom.value - st.scrollY,
    };
}

// The Excalidraw link icon's box at a linked shape's top-right corner, padded by the press threshold, in scene units
// (its getLinkHandleFromCoords and isPointHittingLinkIcon: 14 screen px, its size kept at every zoom).
function linkIconHit(el: ExcalidrawElement, x: number, y: number, zoom: number): boolean {
    const size = 14 / zoom;
    const pad = 4 / zoom;
    const left = el.x + el.width + 1 / zoom;
    const top = el.y - 15 / zoom;
    return x >= left - pad && x <= left + size + pad && y >= top - pad && y <= top + size + pad;
}

// The target of the link under scene point (x, y): a linked shape's body (linkAt) or its corner link icon at `zoom`
export function linkHoverAt(elements: readonly ExcalidrawElement[], x: number, y: number, zoom: number): string | null {
    const onBody = linkAt(elements, x, y);
    if (onBody != null) {
        return onBody;
    }
    for (let i = elements.length - 1; i >= 0; i--) {
        const el = elements[i];
        if (el.isDeleted) {
            continue;
        }
        const target = linkTarget(el.link);
        if (target != null && linkIconHit(el, x, y, zoom)) {
            return target;
        }
    }
    return null;
}

// A place Back returns to: the view as it was when a link was followed from it, and the drawing that was in view (or
// none, as on an empty stretch of the board)
export interface BackSpot {
    drawing: string | null;
    view: { zoom: number; scrollX: number; scrollY: number };
}

// two views that show the same place, to the pixel
export function sameView(a: BackSpot["view"], b: BackSpot["view"]): boolean {
    return (
        Math.abs(a.zoom - b.zoom) < 1e-3 &&
        Math.abs((a.scrollX - b.scrollX) * a.zoom) < 1 &&
        Math.abs((a.scrollY - b.scrollY) * a.zoom) < 1
    );
}

// The Back stack after following a link from `from` to the view `to`: `from` goes on top, the oldest dropped past
// MAX_BACK. A follow that does not move the view, or from the view already on top, leaves it as it was.
export function pushBack(stack: readonly BackSpot[], from: BackSpot, to: BackSpot["view"]): BackSpot[] {
    const top = stack[stack.length - 1];
    if (sameView(from.view, to) || (top != null && sameView(top.view, from.view))) {
        return [...stack];
    }
    return [...stack, from].slice(-MAX_BACK);
}

// Back: the place to return to, the newest whose drawing is still on the board (a spot in no drawing always is), and
// the stack without it and without gone ones
export function popBack(
    stack: readonly BackSpot[],
    live: ReadonlySet<string>
): { to: BackSpot | null; stack: BackSpot[] } {
    const rest = [...stack];
    while (rest.length > 0) {
        const to = rest.pop()!;
        if (to.drawing == null || live.has(to.drawing)) {
            return { to, stack: rest };
        }
    }
    return { to: null, stack: [] };
}

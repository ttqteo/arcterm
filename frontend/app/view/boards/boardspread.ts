// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The last check before a drawing lands: no shape the turn drew or changed may sit on another. The drawer places shapes
// without measuring their text, and a box grows down to its label once measured (fitContainers), so a box could grow
// over the one under it, or land over one beside it (board mit-thesis/50e11bad, 2026-12-11: a 5-line label grew
// "Tiếp theo" from 337 to 631 px, over "S0 xong" above it). This plans moving them apart; boardmodel moves them. Pure:
// geometry on the measured elements, before a drawing's frame is fitted to them.

import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

// the space left between two shapes moved apart
export const SHAPE_GAP = 24;

// shapes that take room: outlined shapes, pictures, and free text (a caption). A box's label goes with its box, and
// arrows and lines run between shapes by design.
const SOLID = new Set(["rectangle", "ellipse", "diamond", "image"]);

function solid(el: ExcalidrawElement): boolean {
    if (el.isDeleted) {
        return false;
    }
    return SOLID.has(el.type) || (el.type === "text" && el.containerId == null);
}

interface Rect {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
}

// boxes that only touch do not overlap
function meets(a: Rect, b: Rect): boolean {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

// a shape the same size as the other is on it, not around it: two boxes moved past the same shape land on one spot
function holds(outer: Rect, inner: Rect): boolean {
    return (
        (outer.width > inner.width || outer.height > inner.height) &&
        outer.x <= inner.x &&
        inner.x + inner.width <= outer.x + outer.width &&
        outer.y <= inner.y &&
        inner.y + inner.height <= outer.y + outer.height
    );
}

function rectsOf(elements: readonly ExcalidrawElement[], scope: ReadonlySet<string>): Rect[] {
    return elements
        .filter((el) => scope.has(el.id) && solid(el))
        .map((el) => ({ id: el.id, x: el.x, y: el.y, width: el.width, height: el.height }));
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

// The pairs of which one is drawn inside the other (a lane, a group, a caption in a box), judged on the shapes as the
// drawer placed them (`drawn`) where it has them: a box that grew down over the one under it holds it now, and that is
// the overlap this undoes, not nesting.
function nestedPairs(rects: readonly Rect[], drawn: readonly ExcalidrawElement[]): Set<string> {
    const placed = new Map(drawn.map((el) => [el.id, el]));
    const asDrawn = rects.map((r) => {
        const el = placed.get(r.id);
        return el == null ? r : { id: r.id, x: el.x, y: el.y, width: el.width, height: el.height };
    });
    const nested = new Set<string>();
    asDrawn.forEach((a, i) => {
        for (const b of asDrawn.slice(i + 1)) {
            if (holds(a, b) || holds(b, a)) {
                nested.add(pairKey(a.id, b.id));
            }
        }
    });
    return nested;
}

// every pair that sits one on the other, with at least one of them in `active`, in element order
function clashes(rects: readonly Rect[], active: ReadonlySet<string>, nested: ReadonlySet<string>): [Rect, Rect][] {
    const found: [Rect, Rect][] = [];
    rects.forEach((a, i) => {
        for (const b of rects.slice(i + 1)) {
            if ((active.has(a.id) || active.has(b.id)) && meets(a, b) && !nested.has(pairKey(a.id, b.id))) {
                found.push([a, b]);
            }
        }
    });
    return found;
}

export interface SpreadPlan {
    moves: Map<string, { dx: number; dy: number }>; // by shape id: how far it moves, its label with it
    left: [string, string][]; // pairs still overlapping once the budget ran out
}

/** Pure: how to move the shapes in `scope` so none of them sits on another, starting from the ones the turn drew,
 *  changed or grew (`touched`). Of two shapes that clash, one moves past the other, SHAPE_GAP clear: down when they
 *  overlap less tall than wide (one is above the other), else right; the one whose top (left) edge is further on moves.
 *  A shape moved is checked in turn, so a column moves down as one. Shapes only ever move down or right, and `budget`
 *  moves at most (default four per shape) bound it; what still clashes then is `left`. Nesting is no clash (`drawn`:
 *  nestedPairs), and overlaps the turn touched nothing of stay: the person may have drawn them so. */
export function planSpread(
    elements: readonly ExcalidrawElement[],
    scope: ReadonlySet<string>,
    touched: ReadonlySet<string>,
    drawn: readonly ExcalidrawElement[] = elements,
    budget?: number
): SpreadPlan {
    const rects = rectsOf(elements, scope);
    const nested = nestedPairs(rects, drawn);
    const active = new Set([...touched].filter((id) => rects.some((r) => r.id === id)));
    const moves = new Map<string, { dx: number; dy: number }>();
    let left = budget ?? rects.length * 4;
    for (let pair = clashes(rects, active, nested)[0]; pair != null && left-- > 0; ) {
        const [a, b] = pair;
        const wide = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const tall = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        let fixed: Rect,
            moving: Rect,
            dx = 0,
            dy = 0;
        // by top edge, not by middle: a box grown down past the one under it still comes first
        if (tall <= wide) {
            [fixed, moving] = a.y <= b.y ? [a, b] : [b, a];
            dy = fixed.y + fixed.height + SHAPE_GAP - moving.y;
        } else {
            [fixed, moving] = a.x <= b.x ? [a, b] : [b, a];
            dx = fixed.x + fixed.width + SHAPE_GAP - moving.x;
        }
        moving.x += dx;
        moving.y += dy;
        const was = moves.get(moving.id) ?? { dx: 0, dy: 0 };
        moves.set(moving.id, { dx: was.dx + dx, dy: was.dy + dy });
        active.add(moving.id);
        pair = clashes(rects, active, nested)[0];
    }
    return { moves, left: clashes(rects, active, nested).map(([a, b]) => [a.id, b.id]) };
}

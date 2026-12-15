// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Which shapes of a board a mark covers, and what its tag says. The drawer's landing (or a History turn) names shapes as
// added, as changed, or, for a turn from before the landing told them apart, only as touched ("untagged"). The canvas
// outlines them as marks (boardpointerglow.tsx): shapes of one Excalidraw group are one mark, so an icon or a chart is
// outlined whole, and an arrow gets no outline of its own, since its box can span half the drawing. Pure: elements in,
// marks out; no React, no Excalidraw runtime.

import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

/** The shapes to mark: the ids a landing added, the ids it changed, and, for a turn that predates that split, the ids it
 *  touched with no word on which. An id in several lists counts as added, then changed, then untagged. */
export interface MarkRequest {
    added: readonly string[];
    changed: readonly string[];
    untagged: readonly string[];
}

export type MarkTag = "New" | "Changed";

/** One outline on the canvas. `key` is the group's id, or the shape's own id; `ids` are the elements it surrounds, in
 *  scene order; `tag` is what the label says, null for a mark with none. */
export interface ShapeMark {
    key: string;
    ids: string[];
    tag: MarkTag | null;
}

// how strongly a list names a shape: the lower, the stronger
const ADDED = 0;
const CHANGED = 1;
const UNTAGGED = 2;

const isFrameLike = (el: ExcalidrawElement) => el.type === "frame" || el.type === "magicframe";
// the selection box Excalidraw keeps in a scene while a drag is on
const isSelection = (el: ExcalidrawElement) => (el.type as string) === "selection";
const isConnector = (el: ExcalidrawElement) => el.type === "arrow" || el.type === "line";
// a label sitting in a shape (or on an arrow): the shape stands for it
const isBoundText = (el: ExcalidrawElement) => el.type === "text" && el.containerId != null;
// the outermost Excalidraw group a shape is in; groupIds run from the innermost out
const groupOf = (el: ExcalidrawElement): string | null => el.groupIds?.at(-1) ?? null;

// the shape a listed id marks: itself, or a bound text's container; null when it is not on the board (deleted, unknown,
// a frame, a selection)
function shapeFor(byId: ReadonlyMap<string, ExcalidrawElement>, id: string): ExcalidrawElement | null {
    const el = byId.get(id);
    if (el == null || el.isDeleted || isFrameLike(el) || isSelection(el)) {
        return null;
    }
    if (el.type === "text" && el.containerId != null) {
        const container = byId.get(el.containerId);
        return container == null || container.isDeleted || isFrameLike(container) ? null : container;
    }
    return el;
}

function tagOf(rank: number): MarkTag | null {
    return rank === ADDED ? "New" : rank === CHANGED ? "Changed" : null;
}

// the drawing a mark is in: the frame of its first element that has one, null for shapes in none
function frameOfMark(byId: ReadonlyMap<string, ExcalidrawElement>, mark: ShapeMark): string | null {
    for (const id of mark.ids) {
        const f = byId.get(id)?.frameId;
        if (f != null) {
            return f;
        }
    }
    return null;
}

// the keys a drawing's marks could have, one per mark-unit that is not a connector: each Excalidraw group, and each
// shape in none (a bound text is part of its container, an arrow or line in no group is not a unit)
function unitsOfDrawing(live: readonly ExcalidrawElement[], frameId: string): Set<string> {
    const units = new Set<string>();
    for (const el of live) {
        if (el.frameId !== frameId || isBoundText(el)) {
            continue;
        }
        const group = groupOf(el);
        if (group != null) {
            units.add(group);
        } else if (!isConnector(el)) {
            units.add(el.id);
        }
    }
    return units;
}

/** Pure: the outlines to draw for `req` on `elements` (the board's scene, deleted elements and frames included), in
 *  scene order of each mark's first element.
 *  - Only shapes on the board count: a deleted or unknown id is dropped, a bound text's id stands for its container,
 *    frames and the selection are dropped.
 *  - The shapes of one outermost Excalidraw group are one mark, `ids` every live shape of the group, `key` the group id.
 *    Its tag is null when none of the shapes marked in it is tagged, New when every shape of the group (a bound text
 *    aside) was added, else Changed.
 *  - Any other shape is a mark of its own, `key` its id, with its own tag.
 *  - An arrow or line in no group is outlined only when nothing else is marked, each then a mark of its own with no tag.
 *  - A request with no tags (a turn from before): when its marks cover every mark-unit but the connectors of the drawing
 *    they are in, the turn made that drawing and nothing is shown for it. */
export function marksToShow(elements: readonly ExcalidrawElement[], req: MarkRequest): ShapeMark[] {
    const byId = new Map<string, ExcalidrawElement>();
    const sceneIndex = new Map<string, number>();
    elements.forEach((el, i) => {
        byId.set(el.id, el);
        sceneIndex.set(el.id, i);
    });

    // each shape marked, with the strongest list that named it
    const rank = new Map<string, number>();
    const take = (ids: readonly string[], r: number) => {
        for (const id of ids) {
            const el = shapeFor(byId, id);
            if (el != null && r < (rank.get(el.id) ?? UNTAGGED + 1)) {
                rank.set(el.id, r);
            }
        }
    };
    take(req.added, ADDED);
    take(req.changed, CHANGED);
    take(req.untagged, UNTAGGED);
    if (rank.size === 0) {
        return [];
    }

    const live = elements.filter((el) => !el.isDeleted && !isFrameLike(el) && !isSelection(el));
    const groups = new Map<string, ExcalidrawElement[]>();
    for (const el of live) {
        const group = groupOf(el);
        if (group != null) {
            groups.set(group, [...(groups.get(group) ?? []), el]);
        }
    }

    const marks: ShapeMark[] = [];
    const connectors: ShapeMark[] = [];
    const seen = new Set<string>();
    for (const id of rank.keys()) {
        const el = byId.get(id)!;
        const group = groupOf(el);
        if (group == null) {
            if (isConnector(el)) {
                connectors.push({ key: el.id, ids: [el.id], tag: null });
            } else {
                marks.push({ key: el.id, ids: [el.id], tag: tagOf(rank.get(el.id)!) });
            }
            continue;
        }
        if (seen.has(group)) {
            continue;
        }
        seen.add(group);
        const members = groups.get(group) ?? [el];
        const tagged = members.some((m) => (rank.get(m.id) ?? UNTAGGED + 1) < UNTAGGED);
        const allAdded = members.every((m) => isBoundText(m) || rank.get(m.id) === ADDED);
        marks.push({ key: group, ids: members.map((m) => m.id), tag: !tagged ? null : allAdded ? "New" : "Changed" });
    }

    let out = marks.length > 0 ? marks : connectors;

    // a request with no tags that covers a whole drawing is the turn that made it: that drawing shows nothing
    if (req.added.length === 0 && req.changed.length === 0) {
        const keys = new Set(out.map((m) => m.key));
        const made = new Set<string | null>();
        for (const f of new Set(out.map((m) => frameOfMark(byId, m)))) {
            if (f != null && [...unitsOfDrawing(live, f)].every((k) => keys.has(k))) {
                made.add(f);
            }
        }
        out = out.filter((m) => !made.has(frameOfMark(byId, m)));
    }

    const first = (m: ShapeMark) => Math.min(...m.ids.map((id) => sceneIndex.get(id) ?? Infinity));
    return out.sort((a, b) => first(a) - first(b));
}

/** Pure: the shapes a History turn marks when it is pressed, or null when it marks none. An undone turn marks nothing
 *  (its drawing is gone). A turn from after the landing told the two apart carries `marks`, possibly empty (it made its
 *  drawing, or moved drawings, or changed nothing: nothing to mark); one from before carries only `shapeids`, which mark
 *  with no tag. */
export function turnMarks(turn: {
    marks?: { added?: readonly string[]; changed?: readonly string[] };
    shapeids?: readonly string[];
    undonets?: number;
}): MarkRequest | null {
    if (turn.undonets) {
        return null;
    }
    if (turn.marks != null) {
        const added = turn.marks.added ?? [];
        const changed = turn.marks.changed ?? [];
        return added.length === 0 && changed.length === 0 ? null : { added, changed, untagged: [] };
    }
    const ids = turn.shapeids ?? [];
    return ids.length === 0 ? null : { added: [], changed: [], untagged: ids };
}

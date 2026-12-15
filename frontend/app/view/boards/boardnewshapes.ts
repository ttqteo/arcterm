// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: the shapes the drawer added or changed in each drawing while nobody looked, by board key (`<project>/<boardId>`),
// then drawing id. They wait here until the drawing is opened and its marks show (boardmarks.ts says how), beside the
// unread drawings (boardunread.ts) but in a state of their own: the dot clears at the read, the shapes when the marks have
// shown, so a read drawing may still hold shapes. A drawing that was new on the board is kept `fresh` with no shapes: its
// dot already says the whole drawing is new, and the read drops it. Written as an answer lands out of sight (the open
// canvas's `apply`, boardapplier.ts for a closed board), taken when the marks show, and dropped with the drawing, an undo
// or the board. boardunreadstore.ts keeps it in localStorage. No React, no store.

/** The shapes one drawing is holding for the marks. A shape added and then changed stays in `added`; `fresh` is a drawing
 *  that was new, with nothing to mark. */
export type DrawingNewShapes = { fresh?: true; added: readonly string[]; changed: readonly string[] };

/** Each board's drawings by id; a drawing with nothing waiting has no entry and a board with none has no key. */
export type BoardNewShapes = Readonly<Record<string, Readonly<Record<string, DrawingNewShapes>>>>;

// the state with `key`'s drawings replaced; none drops the board
function withDrawings(
    state: BoardNewShapes,
    key: string,
    drawings: Readonly<Record<string, DrawingNewShapes>>
): BoardNewShapes {
    const { [key]: _, ...rest } = state;
    return Object.keys(drawings).length > 0 ? { ...rest, [key]: drawings } : rest;
}

// the board's drawings but `id`
function without(drawings: Readonly<Record<string, DrawingNewShapes>>, id: string): Record<string, DrawingNewShapes> {
    const { [id]: _, ...rest } = drawings;
    return rest;
}

// the ids in order, once each, `rename` applied (an id with no new name keeps its own)
function unique(ids: Iterable<string>, rename?: Readonly<Record<string, string>>): string[] {
    const out = new Set<string>();
    for (const id of ids) {
        const to = rename?.[id];
        out.add(typeof to === "string" ? to : id);
    }
    return [...out];
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** An answer landed on a drawing out of sight. `marks` are the shapes it added and changed (`isNewDrawing`: it made the
 *  drawing, which marks nothing and stays fresh until read). They join the drawing's waiting shapes, a shape added then
 *  changed staying New. `renamed` (a redraw: each replaced id → the redrawn id that took its place) renames the waiting
 *  ids first, each keeping its tag. The same state when nothing changes. */
export function landNewShapes(
    state: BoardNewShapes,
    key: string,
    drawingId: string,
    isNewDrawing: boolean,
    marks: { added?: readonly string[]; changed?: readonly string[] },
    renamed?: Readonly<Record<string, string>>
): BoardNewShapes {
    const drawings = state[key] ?? {};
    const had = drawings[drawingId];
    if (isNewDrawing) {
        if (had?.fresh === true && had.added.length === 0 && had.changed.length === 0) {
            return state;
        }
        return withDrawings(state, key, { ...drawings, [drawingId]: { fresh: true, added: [], changed: [] } });
    }
    if (had?.fresh === true) {
        return state;
    }
    // the waiting ids take their new names first; the landing's own marks are already the redrawn ids
    const added = unique([...unique(had?.added ?? [], renamed), ...(marks.added ?? [])]);
    const inAdded = new Set(added);
    const changed = unique([...unique(had?.changed ?? [], renamed), ...(marks.changed ?? [])]).filter(
        (id) => !inAdded.has(id)
    );
    if (added.length === 0 && changed.length === 0) {
        return state;
    }
    if (had != null && sameIds(had.added, added) && sameIds(had.changed, changed)) {
        return state;
    }
    return withDrawings(state, key, { ...drawings, [drawingId]: { added, changed } });
}

/** The drawing in view is read: a fresh drawing's entry goes, it has nothing to mark; one with shapes waiting stays for
 *  the marks. The same state otherwise. */
export function readNewShapes(state: BoardNewShapes, key: string, drawingId: string | null): BoardNewShapes {
    const drawings = state[key];
    if (drawingId == null || drawings == null || drawings[drawingId]?.fresh !== true) {
        return state;
    }
    return withDrawings(state, key, without(drawings, drawingId));
}

/** The drawing's entry (a fresh one too) and the state without it; none and the same state when it had none. */
export function takeNewShapes(
    state: BoardNewShapes,
    key: string,
    drawingId: string
): { state: BoardNewShapes; shapes: DrawingNewShapes | null } {
    const drawings = state[key];
    const shapes = drawings?.[drawingId];
    if (drawings == null || shapes == null) {
        return { state, shapes: null };
    }
    return { state: withDrawings(state, key, without(drawings, drawingId)), shapes };
}

/** The drawing has shapes waiting for the marks (a fresh drawing has none). */
export function hasNewShapes(state: BoardNewShapes, key: string, drawingId: string): boolean {
    const shapes = state[key]?.[drawingId];
    return shapes != null && shapes.fresh !== true;
}

/** Only the board's drawings still on it (`live`) keep their shapes: an undone turn or a frame deleted by hand drops out.
 *  The same state when all are there. */
export function keepLiveNewShapes(state: BoardNewShapes, key: string, live: Iterable<string>): BoardNewShapes {
    const drawings = state[key];
    if (drawings == null) {
        return state;
    }
    const on = new Set(live);
    const ids = Object.keys(drawings);
    const kept = ids.filter((id) => on.has(id));
    if (kept.length === ids.length) {
        return state;
    }
    return withDrawings(state, key, Object.fromEntries(kept.map((id) => [id, drawings[id]])));
}

/** The board's drawings in `drop` (the ones an undo took back) lose their shapes. The same state when none had any. */
export function clearNewShapes(
    state: BoardNewShapes,
    key: string,
    drop: Iterable<string | null | undefined>
): BoardNewShapes {
    const drawings = state[key];
    if (drawings == null) {
        return state;
    }
    const gone = new Set(drop);
    const ids = Object.keys(drawings);
    const kept = ids.filter((id) => !gone.has(id));
    if (kept.length === ids.length) {
        return state;
    }
    return withDrawings(state, key, Object.fromEntries(kept.map((id) => [id, drawings[id]])));
}

/** A deleted board's entry is gone. The same state when it had none. */
export function dropBoardNewShapes(state: BoardNewShapes, key: string): BoardNewShapes {
    return state[key] == null ? state : withDrawings(state, key, {});
}

// the non-empty string ids of what storage held for a list, once each; anything but an array holds none
function parseIds(value: unknown): string[] {
    return Array.isArray(value) ? unique(value.filter((id): id is string => typeof id === "string" && id !== "")) : [];
}

/** What localStorage held (parsed JSON): each bad value dropped (an id that is not a non-empty string, a list that is not
 *  an array, a `fresh` that is not `true`), a drawing left with nothing to mark and not fresh dropped, an empty board
 *  dropped. A shape listed as both stays New. */
export function parseBoardNewShapes(value: unknown): BoardNewShapes {
    if (value == null || typeof value !== "object" || Array.isArray(value)) {
        return {};
    }
    const out: Record<string, Record<string, DrawingNewShapes>> = {};
    for (const [key, drawings] of Object.entries(value)) {
        if (drawings == null || typeof drawings !== "object" || Array.isArray(drawings)) {
            continue;
        }
        const kept: Record<string, DrawingNewShapes> = {};
        for (const [id, entry] of Object.entries(drawings)) {
            if (entry == null || typeof entry !== "object" || Array.isArray(entry)) {
                continue;
            }
            const raw = entry as { fresh?: unknown; added?: unknown; changed?: unknown };
            const added = parseIds(raw.added);
            const inAdded = new Set(added);
            const changed = parseIds(raw.changed).filter((s) => !inAdded.has(s));
            if (raw.fresh === true) {
                // a drawing that was new has nothing to mark, whatever was listed beside it
                kept[id] = { fresh: true, added: [], changed: [] };
            } else if (added.length > 0 || changed.length > 0) {
                kept[id] = { added, changed };
            }
        }
        if (Object.keys(kept).length > 0) {
            out[key] = kept;
        }
    }
    return out;
}

/** The state from a storage, or none when it holds nothing, is not JSON or throws on the read. */
export function loadBoardNewShapes(storage: Pick<Storage, "getItem"> | undefined, storageKey: string): BoardNewShapes {
    try {
        const raw = storage?.getItem(storageKey);
        return raw == null ? {} : parseBoardNewShapes(JSON.parse(raw));
    } catch (err) {
        console.warn("reading the boards' new shapes failed", err);
        return {};
    }
}

/** Writes the state to a storage; a storage that throws (full, hardened) is logged and left. */
export function saveBoardNewShapes(
    storage: Pick<Storage, "setItem"> | undefined,
    storageKey: string,
    state: BoardNewShapes
): void {
    try {
        storage?.setItem(storageKey, JSON.stringify(state));
    } catch (err) {
        console.warn("remembering the boards' new shapes failed", err);
    }
}

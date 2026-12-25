// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: which drawings of each board the drawer added or changed while nobody looked, by board key
// (`<project>/<boardId>`). A drawing is marked as an answer lands on it out of sight (boarddrawings.ts afterLanding: an
// open canvas not showing it, or a closed board's file) and is read once a shown canvas has it in view. Ids no longer on
// the board drop out, and a deleted board drops its entry. boardunreadstore.ts keeps it in localStorage. No React, no
// store.

import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { TurnUndo } from "./boardundo";

/** Each board's unread drawing ids, oldest mark first; a board with none has no entry. */
export type BoardUnread = Readonly<Record<string, readonly string[]>>;

// the state with `key`'s ids replaced; none drops the entry
function withIds(state: BoardUnread, key: string, ids: readonly string[]): BoardUnread {
    const { [key]: _, ...rest } = state;
    return ids.length > 0 ? { ...rest, [key]: ids } : rest;
}

/** The drawing is unread on the board. The same state when it already was. */
export function addUnread(state: BoardUnread, key: string, drawingId: string): BoardUnread {
    const ids = state[key] ?? [];
    return ids.includes(drawingId) ? state : withIds(state, key, [...ids, drawingId]);
}

/** The board's drawings in `drop` are read (the one in view, the ones an undo took back). The same state when none was
 *  unread. */
export function clearUnread(state: BoardUnread, key: string, drop: Iterable<string | null | undefined>): BoardUnread {
    const ids = state[key];
    if (ids == null) {
        return state;
    }
    const gone = new Set(drop);
    const kept = ids.filter((id) => !gone.has(id));
    return kept.length === ids.length ? state : withIds(state, key, kept);
}

/** Only the board's drawings still on it (`live`) stay unread: an undone turn or a frame deleted by hand drops out. The
 *  same state when all are there. */
export function keepLive(state: BoardUnread, key: string, live: Iterable<string>): BoardUnread {
    const ids = state[key];
    if (ids == null) {
        return state;
    }
    const on = new Set(live);
    const kept = ids.filter((id) => on.has(id));
    return kept.length === ids.length ? state : withIds(state, key, kept);
}

/** A deleted board's entry is gone. The same state when it had none. */
export function dropBoard(state: BoardUnread, key: string): BoardUnread {
    return state[key] == null ? state : withIds(state, key, []);
}

/** How many of the board's drawings are unread. */
export function unreadCount(state: BoardUnread, key: string): number {
    return state[key]?.length ?? 0;
}

/** The badge's words for a count: "2 drawings not seen yet". */
export function unreadDrawingsLabel(n: number): string {
    return `${n} ${n === 1 ? "drawing" : "drawings"} not seen yet`;
}

/** Where the strip's "N new" button goes, which way that is along the row, and how many are unread. */
export interface NextUnread<D> {
    drawing: D;
    step: 1 | -1;
    count: number;
}

/** The nearest unread drawing after the one in view, else the nearest before it. The drawing in view is not counted (it is
 *  read as the window gets the focus), nor an id no longer on the board. Null with none left. */
export function nextUnread<D extends { id: string }>(
    drawings: readonly D[],
    unread: readonly string[],
    inView: string | null
): NextUnread<D> | null {
    const at = drawings.findIndex((d) => d.id === inView);
    const isNew = (d: D) => d.id !== inView && unread.includes(d.id);
    const after = drawings.slice(at + 1).filter(isNew);
    const before = drawings.slice(0, Math.max(at, 0)).filter(isNew);
    const drawing = after[0] ?? before.at(-1);
    return drawing == null ? null : { drawing, step: after.length > 0 ? 1 : -1, count: after.length + before.length };
}

/** The drawings a turn's undo takes back to what you last saw: the frames of the shapes it added and of the ones it
 *  changed, and any frame it added or changed itself. `elements` is the scene before the undo, where the shapes the
 *  turn added still are. */
export function turnDrawings(elements: readonly ExcalidrawElement[], undo: TurnUndo): string[] {
    const byId = new Map(elements.map((el) => [el.id, el]));
    const out = new Set<string>();
    const note = (el: ExcalidrawElement | undefined) => {
        if (el == null) {
            return;
        }
        if (el.type === "frame") {
            out.add(el.id);
        } else if (el.frameId != null) {
            out.add(el.frameId);
        }
    };
    undo.added.forEach((a) => note(byId.get(a.id)));
    undo.changed.forEach((c) => note(c.before));
    return [...out];
}

/** What localStorage held (parsed JSON): each board's ids that are strings, others and empty boards dropped. */
export function parseBoardUnread(value: unknown): BoardUnread {
    if (value == null || typeof value !== "object" || Array.isArray(value)) {
        return {};
    }
    const out: Record<string, string[]> = {};
    for (const [key, ids] of Object.entries(value)) {
        if (!Array.isArray(ids)) {
            continue;
        }
        const kept = [...new Set(ids.filter((id): id is string => typeof id === "string" && id !== ""))];
        if (kept.length > 0) {
            out[key] = kept;
        }
    }
    return out;
}

/** The state from a storage, or none when it holds nothing, is not JSON or throws on the read. */
export function loadBoardUnread(storage: Pick<Storage, "getItem"> | undefined, storageKey: string): BoardUnread {
    try {
        const raw = storage?.getItem(storageKey);
        return raw == null ? {} : parseBoardUnread(JSON.parse(raw));
    } catch (err) {
        console.warn("reading the boards' unread drawings failed", err);
        return {};
    }
}

/** Writes the state to a storage; a storage that throws (full, hardened) is logged and left. */
export function saveBoardUnread(
    storage: Pick<Storage, "setItem"> | undefined,
    storageKey: string,
    state: BoardUnread
): void {
    try {
        storage?.setItem(storageKey, JSON.stringify(state));
    } catch (err) {
        console.warn("remembering the boards' unread drawings failed", err);
    }
}

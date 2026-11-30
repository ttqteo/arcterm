// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Undo of a whole drawn turn. When an answer lands, turnUndo diffs the scene before and after into a TurnUndo: what the
// turn added, and a copy as it was of everything it changed or deleted. undoTurn takes the turn back from that, later,
// on a scene read from the board's file (deleted elements are absent there) or on the open canvas (they are present as
// deleted), leaving alone what the person edited by hand since. The diff, not a list of what the answer named, so it
// covers every kind of change with no per-kind code: updates, removes, moves, bound text, a refitted frame, drawings
// pushed aside and the model mark. Pure: no React, no RPC, no Excalidraw runtime.

import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

/** What a shape that holds a bound text was when the turn left it, to tell a hand edit from the canvas fitting the shape
 *  to its label again (refitNunitoText raises its height and bumps its version): its `height`, and `same`, every other
 *  thing a person can change on it. Only a shape that holds a text has one, so a snapshot stays small. Plain JSON. */
interface Fit {
    height: number;
    same: Record<string, unknown>;
}

/** What an element was when the turn left it: enough to tell later whether it was edited by hand. Text is judged by its
 *  words (`originalText`), not its version or its `text`: the open canvas measures Nunito text again after a landing,
 *  which bumps the version and wraps `text` anew with no hand edit. A shape that holds a text is judged by its version
 *  unless `fit` says it only grew taller. */
interface Landed {
    version: number;
    text?: string;
    originalText?: string;
    fit?: Fit;
}

/** An element the turn added. `container` is the shape or arrow a bound text belongs to. */
export interface UndoAdded extends Landed {
    id: string;
    container?: string;
}

/** An element the turn changed or deleted: `before` is a copy as it was, `deleted` whether the turn left it deleted, and
 *  `prev` the id of the element before it in the scene, to put it back in its place when a file no longer has it. */
export interface UndoChanged extends Landed {
    before: ExcalidrawElement;
    deleted: boolean;
    prev: string | null;
}

/** What a turn did, as the undo needs it. Plain JSON: it travels with the answer's ack and is kept by wavesrv. */
export interface TurnUndo {
    added: UndoAdded[];
    changed: UndoChanged[];
}

// what a person can change on a shape other than its height: where it is, its width and angle, its colours, stroke and
// fill, its link and lock, what is bound to it (a bound text, an arrow) and the group and frame it is in
const FIT_SAME = [
    "x",
    "y",
    "width",
    "angle",
    "strokeColor",
    "backgroundColor",
    "fillStyle",
    "strokeWidth",
    "strokeStyle",
    "roughness",
    "opacity",
    "roundness",
    "link",
    "locked",
    "boundElements",
    "groupIds",
    "frameId",
] as const;

// the FIT_SAME fields of a shape, a missing one as null so a copy through JSON compares equal
function sameOf(el: ExcalidrawElement): Record<string, unknown> {
    const same: Record<string, unknown> = {};
    for (const key of FIT_SAME) {
        same[key] = (el as unknown as Record<string, unknown>)[key] ?? null;
    }
    return same;
}

// A shape that holds a bound text, and so may be grown to it. An arrow or a line is not: fitContainers never grows one,
// so a version that moved on is a hand edit.
function fitOf(el: ExcalidrawElement): Fit | undefined {
    if ("points" in el || !(el.boundElements ?? []).some((b) => b.type === "text")) {
        return undefined;
    }
    return { height: el.height, same: JSON.parse(JSON.stringify(sameOf(el))) };
}

// whether a shape differs from how the turn left it only by being taller: no other thing a person can change moved
function onlyGrew(el: ExcalidrawElement, fit: Fit): boolean {
    return el.height >= fit.height && deepEqual(sameOf(el), fit.same);
}

function landed(el: ExcalidrawElement): Landed {
    if (el.type === "text") {
        return { version: el.version, text: el.text, originalText: el.originalText };
    }
    const fit = fitOf(el);
    return fit == null ? { version: el.version } : { version: el.version, fit };
}

// a text's words: as written, not as wrapped to its box (the wrap moves with the canvas's measuring)
function wordsOf(el: { text?: string; originalText?: string }): string | undefined {
    return el.originalText ?? el.text;
}

function containerOf(el: ExcalidrawElement): string | undefined {
    return el.type === "text" && typeof el.containerId === "string" ? el.containerId : undefined;
}

function deepEqual(a: unknown, b: unknown): boolean {
    if (a === b) {
        return true;
    }
    if (typeof a !== "object" || typeof b !== "object" || a == null || b == null) {
        return false;
    }
    if (Array.isArray(a) !== Array.isArray(b)) {
        return false;
    }
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) {
        return false;
    }
    return ka.every((k) => k in b && deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Pure: the diff of the scene before a turn and the scene after it. An element only in `after` is added; one in both
 *  whose content differs is changed, kept as it was in `before`. */
export function turnUndo(before: readonly ExcalidrawElement[], after: readonly ExcalidrawElement[]): TurnUndo {
    const had = new Set(before.map((el) => el.id));
    const now = new Map(after.map((el) => [el.id, el]));
    const added: UndoAdded[] = after
        .filter((el) => !had.has(el.id) && !el.isDeleted)
        .map((el) => {
            const container = containerOf(el);
            return container == null ? { id: el.id, ...landed(el) } : { id: el.id, container, ...landed(el) };
        });
    const changed: UndoChanged[] = [];
    before.forEach((el, i) => {
        const next = now.get(el.id);
        if (next == null || next === el || deepEqual(el, next)) {
            return;
        }
        changed.push({
            before: el,
            deleted: next.isDeleted === true,
            prev: before[i - 1]?.id ?? null,
            ...landed(next),
        });
    });
    return { added, changed };
}

// one thing to take back, whichever list it came from
interface Entry extends Landed {
    id: string;
    added: boolean;
    deleted: boolean; // the turn left it deleted
    container: string | undefined;
}

function nonce(): number {
    return Math.floor(Math.random() * 2 ** 31);
}

/** Pure: the elements with the turn taken back, and how many shapes were kept. Adds are deleted, changed elements are put
 *  back as they were, deleted ones are brought back where they stood. Every element it changes gets a version above the
 *  current one and a new nonce, so a canvas and the rev-guarded save take it.
 *
 *  A shape the person edited by hand since the turn landed is left as it is, and counted in `kept`: its version moved on
 *  (a text: its words changed; a shape that holds a text: unless it only grew taller, which is the canvas fitting it to
 *  its label), or it was deleted by hand. A bound text and its container are one shape: either's edit keeps both, and it
 *  is counted once. A shape the turn added and the person deleted is gone already, and not counted. */
export function undoTurn(
    elements: readonly ExcalidrawElement[],
    undo: TurnUndo,
    now: number
): { elements: ExcalidrawElement[]; kept: number } {
    const current = new Map(elements.map((el) => [el.id, el]));
    const entries = new Map<string, Entry>();
    for (const a of undo.added) {
        entries.set(a.id, { ...a, added: true, deleted: false, container: a.container });
    }
    for (const c of undo.changed) {
        entries.set(c.before.id, {
            id: c.before.id,
            version: c.version,
            text: c.text,
            originalText: c.originalText,
            fit: c.fit,
            added: false,
            deleted: c.deleted,
            container: containerOf(c.before),
        });
    }

    // whether the entry's own element was edited by hand since it landed
    const editedOwn = (e: Entry): boolean => {
        const cur = current.get(e.id);
        const gone = cur == null || cur.isDeleted;
        if (gone) {
            // an add you deleted is as the undo wants it; a change you deleted is yours, unless the turn deleted it
            return !e.added && !e.deleted;
        }
        if (e.deleted) {
            return true; // the turn deleted it and it is back: you brought it back
        }
        if (cur.type === "text" && wordsOf(e) !== undefined) {
            return wordsOf(cur) !== wordsOf(e);
        }
        if (cur.version === e.version) {
            return false;
        }
        // a shape the canvas grew to its label again is as the turn left it; a snapshot with no `fit` (an older one, or a
        // shape that holds no text) has only its version to go by
        return e.fit == null || !onlyGrew(cur, e.fit);
    };
    const own = new Map([...entries.values()].map((e) => [e.id, editedOwn(e)]));
    const labels = new Map<string, Entry[]>();
    for (const e of entries.values()) {
        if (e.container != null && entries.has(e.container)) {
            labels.set(e.container, [...(labels.get(e.container) ?? []), e]);
        }
    }
    // a shape is kept when it or its label was edited; a bound text goes the way its container goes
    const keeps = (e: Entry): boolean => {
        const box = e.container == null ? undefined : entries.get(e.container);
        if (box != null) {
            return keeps(box);
        }
        return own.get(e.id) === true || (labels.get(e.id) ?? []).some((l) => own.get(l.id) === true);
    };
    const units = [...entries.values()].filter((e) => e.container == null || !entries.has(e.container));

    const out = [...elements];
    for (const a of undo.added) {
        const at = out.findIndex((el) => el.id === a.id);
        if (at < 0 || out[at].isDeleted || keeps(entries.get(a.id)!)) {
            continue;
        }
        out[at] = { ...out[at], isDeleted: true, version: out[at].version + 1, versionNonce: nonce(), updated: now };
    }
    for (const c of undo.changed) {
        if (keeps(entries.get(c.before.id)!)) {
            continue;
        }
        const at = out.findIndex((el) => el.id === c.before.id);
        const restored = {
            ...c.before,
            version: Math.max(at < 0 ? 0 : out[at].version, c.version) + 1,
            versionNonce: nonce(),
            updated: now,
        } as ExcalidrawElement;
        if (at >= 0) {
            out[at] = restored;
            continue;
        }
        out.splice(placeOf(out, c), 0, restored);
    }
    return { elements: out, kept: units.filter(keeps).length };
}

// where an element a file no longer has goes back: after the element it followed, else before its frame, else last
function placeOf(out: readonly ExcalidrawElement[], c: UndoChanged): number {
    if (c.prev == null) {
        return 0;
    }
    const prev = out.findIndex((el) => el.id === c.prev);
    if (prev >= 0) {
        return prev + 1;
    }
    const frame = c.before.frameId == null ? -1 : out.findIndex((el) => el.id === c.before.frameId);
    return frame >= 0 ? frame : out.length;
}

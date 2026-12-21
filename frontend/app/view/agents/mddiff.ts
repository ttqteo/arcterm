// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Two markdown texts' parts (mdparts.ts) aligned for the File tab's rendered diff: equal parts pair first, then, between
// two equal ones, a removed and an added part of the same kind pair as modified when their words overlap as much as
// Doc review's modified sentences do (MODIFY_SIMILARITY, prosediff.ts). Then the rows drawn: every change, one
// unchanged part on each side of it, and each longer unchanged run as one fold.

import type { MdPart } from "./mdparts";
import { align, dice, interleave, MODIFY_SIMILARITY, type Pair } from "./prosediff";

export type PartOp = "same" | "added" | "removed" | "modified";

export interface PartChange {
    op: PartOp;
    before?: MdPart; // absent for added
    after?: MdPart; // absent for removed
}

export type DiffRow =
    | { kind: "part"; change: PartChange }
    | { kind: "fold"; id: number; lines: number; headings: string[]; changes: PartChange[] };

// past this many cells the alignment would allocate hundreds of MB: everything is drawn removed, then added
const MAX_CELLS = 4_000_000;

export function diffParts(b: MdPart[], a: MdPart[]): PartChange[] {
    // the equal head and tail first: most of a long document, and they need no alignment
    let lo = 0;
    while (lo < b.length && lo < a.length && b[lo].key === a[lo].key) {
        lo++;
    }
    let hi = 0;
    while (hi < b.length - lo && hi < a.length - lo && b[b.length - 1 - hi].key === a[a.length - 1 - hi].key) {
        hi++;
    }
    const same = (i: number, j: number): PartChange => ({ op: "same", before: b[i], after: a[j] });
    const head = Array.from({ length: lo }, (_, k) => same(k, k));
    const tail = Array.from({ length: hi }, (_, k) => same(b.length - hi + k, a.length - hi + k));
    return [...head, ...diffMiddle(b.slice(lo, b.length - hi), a.slice(lo, a.length - hi)), ...tail];
}

function diffMiddle(b: MdPart[], a: MdPart[]): PartChange[] {
    if (b.length * a.length > MAX_CELLS) {
        return [
            ...b.map((before): PartChange => ({ op: "removed", before })),
            ...a.map((after): PartChange => ({ op: "added", after })),
        ];
    }
    const same = align(b.length, a.length, (i, j) => (b[i].key === a[j].key ? 1 : null));
    const bBags = b.map(bagOf);
    const aBags = a.map(bagOf);
    const edits: Pair[] = [];
    let prev: Pair = [-1, -1];
    for (const next of [...same, [b.length, a.length] as Pair]) {
        const bs = range(prev[0] + 1, next[0]);
        const as = range(prev[1] + 1, next[1]);
        if (bs.length > 0 && as.length > 0) {
            const pairs = align(bs.length, as.length, (x, y) => {
                if (b[bs[x]].kind !== a[as[y]].kind) {
                    return null;
                }
                const s = dice(bBags[bs[x]], aBags[as[y]]);
                return s >= MODIFY_SIMILARITY ? s : null;
            });
            edits.push(...pairs.map(([x, y]): Pair => [bs[x], as[y]]));
        }
        prev = next;
    }
    const modified = new Set(edits.map(([i]) => i));
    return interleave(b.length, a.length, [...same, ...edits]).map((slot): PartChange => {
        if (slot.b === undefined) {
            return { op: "added", after: a[slot.a!] };
        }
        if (slot.a === undefined) {
            return { op: "removed", before: b[slot.b] };
        }
        return { op: modified.has(slot.b) ? "modified" : "same", before: b[slot.b], after: a[slot.a] };
    });
}

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k);

// a part's words as a multiset, case folded
function bagOf(p: MdPart): Map<string, number> {
    const bag = new Map<string, number>();
    for (const w of p.key.toLowerCase().split(/\s+/)) {
        if (w !== "") {
            bag.set(w, (bag.get(w) ?? 0) + 1);
        }
    }
    return bag;
}

// every change, `context` unchanged parts on each side of it, and each longer unchanged run as one fold (a run of one
// is drawn: a button saying "1 unchanged part" takes the room of the part)
export function diffRows(changes: PartChange[], context = 1): DiffRow[] {
    const near = changes.map(() => false);
    changes.forEach((c, k) => {
        if (c.op !== "same") {
            for (let d = Math.max(0, k - context); d <= Math.min(changes.length - 1, k + context); d++) {
                near[d] = true;
            }
        }
    });
    const rows: DiffRow[] = [];
    let run: PartChange[] = [];
    let id = 0;
    const flush = () => {
        if (run.length >= 2) {
            const first = run[0].after!;
            const last = run[run.length - 1].after!;
            rows.push({
                kind: "fold",
                id: id++,
                lines: last.end - first.start + 1,
                headings: run.flatMap((c) => (c.after!.heading != null ? [c.after!.heading] : [])),
                changes: run,
            });
        } else {
            rows.push(...run.map((change): DiffRow => ({ kind: "part", change })));
        }
        run = [];
    };
    changes.forEach((c, k) => {
        if (c.op === "same" && !near[k]) {
            run.push(c);
        } else {
            flush();
            rows.push({ kind: "part", change: c });
        }
    });
    flush();
    return rows;
}

// the fold whose unchanged run spans a line of the new text, so a place restored inside it opens it first
export function foldHolding(rows: DiffRow[], line: number): number | undefined {
    for (const r of rows) {
        if (
            r.kind === "fold" &&
            line >= r.changes[0].after!.start &&
            line <= r.changes[r.changes.length - 1].after!.end
        ) {
            return r.id;
        }
    }
    return undefined;
}

export function foldLabel(row: Extract<DiffRow, { kind: "fold" }>): string {
    const lines = `${row.lines} unchanged line${row.lines === 1 ? "" : "s"}`;
    const h = row.headings;
    if (h.length === 0) {
        return lines;
    }
    return h.length === 1 ? `${lines}: ${h[0]}` : `${lines}: ${h[0]} to ${h[h.length - 1]}`;
}

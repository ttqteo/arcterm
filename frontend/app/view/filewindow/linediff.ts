// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The file window's line diff: two texts to the rows a reader walks down, with no diff package. A Myers diff over
// lines, after the lines the two texts share at the start and the end are cut. The middle is split where the forward
// and the backward search meet (the linear-space form of the algorithm), so memory stays proportional to the file and
// not to the number of edits. Pure: the view (diffview.tsx) draws what this returns.

export type DiffRow =
    | { kind: "ctx" | "add" | "del"; text: string; oldNo?: number; newNo?: number }
    // a run of unchanged lines left out
    | { kind: "gap"; hidden: number };

// Past this many edits (lines removed plus lines added) the search stops: two files this different are told as the
// old one removed and the new one added, which is also what a reader would conclude.
const MAX_EDITS = 5000;

// What happens to one line in an edit script: it stays, it goes (an old line), it arrives (a new line).
const KEEP = 0;
const DEL = 1;
const ADD = 2;

// A text's lines, `\r\n` read as `\n`. No text is no lines, and a last newline ends its line instead of starting an
// empty one.
function splitLines(text: string): string[] {
    if (text === "") {
        return [];
    }
    const lines = text.split(/\r?\n/);
    if (lines[lines.length - 1] === "") {
        lines.pop();
    }
    return lines;
}

// The point where a shortest edit script of `a` into `b` can be cut in two, found by growing a search from each end
// until they meet (the middle snake). Null when they do not meet within the limit, which says the two are too
// different to diff. Both ends of `a` and `b` are expected to differ: the caller has cut what they share.
function bisect(a: Int32Array, b: Int32Array): { x: number; y: number } | null {
    const aLen = a.length;
    const bLen = b.length;
    // the search from each end has made d edits after d rounds: together at most 2d, so `MAX_EDITS / 2 + 1` rounds
    // find every script of up to MAX_EDITS edits
    const maxD = Math.min(Math.ceil((aLen + bLen) / 2), MAX_EDITS / 2 + 1);
    const vOffset = maxD;
    const vLength = 2 * maxD + 2;
    // v1[k]: how far along `a` the forward search has got on diagonal k (x - y = k); v2 the same for the backward one,
    // counted from the end. -1 is a diagonal not reached.
    const v1 = new Int32Array(vLength).fill(-1);
    const v2 = new Int32Array(vLength).fill(-1);
    v1[vOffset + 1] = 0;
    v2[vOffset + 1] = 0;
    const delta = aLen - bLen;
    // with an odd delta the forward search is the one that meets a backward path already laid; with an even one, the
    // backward search is
    const front = delta % 2 !== 0;
    // diagonals that ran off the grid: the ends of the range each search still walks
    let k1start = 0;
    let k1end = 0;
    let k2start = 0;
    let k2end = 0;
    for (let d = 0; d < maxD; d++) {
        for (let k1 = -d + k1start; k1 <= d - k1end; k1 += 2) {
            const k1Offset = vOffset + k1;
            let x1: number;
            if (k1 === -d || (k1 !== d && v1[k1Offset - 1] < v1[k1Offset + 1])) {
                x1 = v1[k1Offset + 1];
            } else {
                x1 = v1[k1Offset - 1] + 1;
            }
            let y1 = x1 - k1;
            while (x1 < aLen && y1 < bLen && a[x1] === b[y1]) {
                x1++;
                y1++;
            }
            v1[k1Offset] = x1;
            if (x1 > aLen) {
                k1end += 2;
            } else if (y1 > bLen) {
                k1start += 2;
            } else if (front) {
                const k2Offset = vOffset + delta - k1;
                if (k2Offset >= 0 && k2Offset < vLength && v2[k2Offset] !== -1) {
                    // the backward search's x on this diagonal, from the end
                    if (x1 >= aLen - v2[k2Offset]) {
                        return { x: x1, y: y1 };
                    }
                }
            }
        }
        for (let k2 = -d + k2start; k2 <= d - k2end; k2 += 2) {
            const k2Offset = vOffset + k2;
            let x2: number;
            if (k2 === -d || (k2 !== d && v2[k2Offset - 1] < v2[k2Offset + 1])) {
                x2 = v2[k2Offset + 1];
            } else {
                x2 = v2[k2Offset - 1] + 1;
            }
            let y2 = x2 - k2;
            while (x2 < aLen && y2 < bLen && a[aLen - x2 - 1] === b[bLen - y2 - 1]) {
                x2++;
                y2++;
            }
            v2[k2Offset] = x2;
            if (x2 > aLen) {
                k2end += 2;
            } else if (y2 > bLen) {
                k2start += 2;
            } else if (!front) {
                const k1Offset = vOffset + delta - k2;
                if (k1Offset >= 0 && k1Offset < vLength && v1[k1Offset] !== -1) {
                    const x1 = v1[k1Offset];
                    const y1 = vOffset + x1 - k1Offset;
                    if (x1 >= aLen - x2) {
                        return { x: x1, y: y1 };
                    }
                }
            }
        }
    }
    return null;
}

// every `a` line removed, then every `b` line added
function replaceAll(aLen: number, bLen: number, ops: number[]): void {
    for (let i = 0; i < aLen; i++) {
        ops.push(DEL);
    }
    for (let j = 0; j < bLen; j++) {
        ops.push(ADD);
    }
}

// The edit script of `a` into `b`, appended to `ops` in order: the lines they share at the start, the script for what
// is between, the lines they share at the end.
function diffInts(a: Int32Array, b: Int32Array, ops: number[]): void {
    const shortest = Math.min(a.length, b.length);
    let head = 0;
    while (head < shortest && a[head] === b[head]) {
        head++;
    }
    let tail = 0;
    while (tail < shortest - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) {
        tail++;
    }
    for (let i = 0; i < head; i++) {
        ops.push(KEEP);
    }
    const ma = a.subarray(head, a.length - tail);
    const mb = b.subarray(head, b.length - tail);
    if (ma.length === 0 || mb.length === 0) {
        // one side has nothing left: what the other has is all added, or all removed
        replaceAll(ma.length, mb.length, ops);
    } else {
        const cut = bisect(ma, mb);
        // no cut (too different), or one that cuts nothing off (it would be this call again)
        if (cut == null || (cut.x === 0 && cut.y === 0) || (cut.x === ma.length && cut.y === mb.length)) {
            replaceAll(ma.length, mb.length, ops);
        } else {
            diffInts(ma.subarray(0, cut.x), mb.subarray(0, cut.y), ops);
            diffInts(ma.subarray(cut.x), mb.subarray(cut.y), ops);
        }
    }
    for (let i = 0; i < tail; i++) {
        ops.push(KEEP);
    }
}

/**
 * The rows that turn `before` into `after`: each line unchanged (`ctx`), removed (`del`) or added (`add`), numbered by
 * the side it is on (`oldNo` and `newNo`, from 1). A change's removed lines come before its added lines. Runs of
 * unchanged lines longer than twice `context` fold to a `gap` that says how many lines it hides, keeping `context`
 * lines next to each change. `\r\n` and `\n` read the same.
 */
export function lineDiff(before: string, after: string, context = 3): DiffRow[] {
    const a = splitLines(before);
    const b = splitLines(after);
    // the lines both texts have at the start and the end are cut on the strings: the usual change is a few lines in a
    // long file, and only what lies between them is worth turning into numbers
    const shortest = Math.min(a.length, b.length);
    let head = 0;
    while (head < shortest && a[head] === b[head]) {
        head++;
    }
    let tail = 0;
    while (tail < shortest - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) {
        tail++;
    }
    const ids = new Map<string, number>();
    const idsOf = (lines: string[], from: number, to: number) => {
        const out = new Int32Array(to - from);
        for (let i = from; i < to; i++) {
            let id = ids.get(lines[i]);
            if (id === undefined) {
                id = ids.size;
                ids.set(lines[i], id);
            }
            out[i - from] = id;
        }
        return out;
    };
    const ops: number[] = [];
    for (let i = 0; i < head; i++) {
        ops.push(KEEP);
    }
    diffInts(idsOf(a, head, a.length - tail), idsOf(b, head, b.length - tail), ops);
    for (let i = 0; i < tail; i++) {
        ops.push(KEEP);
    }

    const rows: DiffRow[] = [];
    // `i` and `j` are the next old and new line; a run of ops is read a stretch at a time
    let i = 0;
    let j = 0;
    let p = 0;
    while (p < ops.length) {
        let q = p;
        if (ops[p] === KEEP) {
            while (q < ops.length && ops[q] === KEEP) {
                q++;
            }
            const len = q - p;
            const ctx = (from: number, count: number) => {
                for (let k = from; k < from + count; k++) {
                    rows.push({ kind: "ctx", text: a[i + k], oldNo: i + k + 1, newNo: j + k + 1 });
                }
            };
            const leading = p === 0;
            const trailing = q === ops.length;
            if (len <= 2 * context) {
                ctx(0, len);
            } else if (leading && trailing) {
                // nothing changed
                rows.push({ kind: "gap", hidden: len });
            } else if (leading) {
                rows.push({ kind: "gap", hidden: len - context });
                ctx(len - context, context);
            } else if (trailing) {
                ctx(0, context);
                rows.push({ kind: "gap", hidden: len - context });
            } else {
                ctx(0, context);
                rows.push({ kind: "gap", hidden: len - 2 * context });
                ctx(len - context, context);
            }
            i += len;
            j += len;
        } else {
            let removed = 0;
            let added = 0;
            while (q < ops.length && ops[q] !== KEEP) {
                if (ops[q] === DEL) {
                    removed++;
                } else {
                    added++;
                }
                q++;
            }
            for (let k = 0; k < removed; k++) {
                rows.push({ kind: "del", text: a[i + k], oldNo: i + k + 1 });
            }
            for (let k = 0; k < added; k++) {
                rows.push({ kind: "add", text: b[j + k], newNo: j + k + 1 });
            }
            i += removed;
            j += added;
        }
        p = q;
    }
    return rows;
}

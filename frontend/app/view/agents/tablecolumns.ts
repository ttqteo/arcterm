// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Column widths for a markdown table in Chat. The browser's auto layout shares a too-wide table's width by each
// column's longest line, so one long prose column takes nearly all of it and its neighbour shrinks to a word or two a
// line, running the rows ten times taller than they need be. This plans the widths instead: a short column keeps its
// one line, and the prose columns share what is left so the table comes out as short as it can.
// Widths are content px; the view adds each cell's padding (markdownmessage.tsx MdTable).

export type ColumnMeasure = {
    head: number; // the header cell's text laid out on one line, px
    cells: number[]; // each body row's cell on one line, px (0 where a row has no cell here)
    word: number; // the column's widest unbreakable word, px
};

// a column whose longest line is no wider than this stays on one line
export const FIT_MAX = 180;
// a prose column never goes narrower than this, unless its own text is shorter
export const PROSE_MIN = 140;
// measured widths round down a little against the drawn text: a one-line column gets this much spare
export const FIT_SLACK = 6;

const STEPS = 96;
// a wrapped line ends short of the column by part of the word that did not fit
export const LINE_LOSS = 10;

function lines(len: number, w: number, whole: boolean): number {
    const n = len / Math.max(1, w - LINE_LOSS);
    return Math.max(1, whole ? Math.ceil(n - 1e-9) : n);
}

// a row is as tall as its tallest cell; the small share of the others breaks ties, so the planner still widens a
// column that shares the row's height with another. `whole` counts lines as the view draws them; without it the cost
// is smooth, which the first, greedy pass needs to see any gain in a small step
function cost(rows: number[][], w: number[], whole: boolean): number {
    let total = 0;
    for (const lens of rows) {
        let max = 0;
        let sum = 0;
        for (let i = 0; i < w.length; i++) {
            const l = lines(lens[i], w[i], whole);
            max = Math.max(max, l);
            sum += whole ? lines(lens[i], w[i], false) : l;
        }
        total += max + 0.01 * sum;
    }
    return total;
}

// second pass, on whole lines: widen a column just enough that one of its cells drops a line, taking the width from
// another column, and keep the move when the table gets shorter
function settle(rows: number[][], w: number[], lo: number[], hi: number[]): void {
    for (let round = 0; round < 64; round++) {
        const base = cost(rows, w, true);
        let best: { a: number; b: number; d: number } | null = null;
        let bestCost = base - 1e-6;
        for (let a = 0; a < w.length; a++) {
            for (const lens of rows) {
                const k = lines(lens[a], w[a], true) - 1;
                if (k < 1) {
                    continue;
                }
                // lands on a whole px, so the view's rounding down keeps the line it won
                const d = Math.ceil(lens[a] / k + LINE_LOSS) - w[a];
                if (w[a] + d > hi[a]) {
                    continue;
                }
                for (let b = 0; b < w.length; b++) {
                    if (b === a || w[b] - d < lo[b]) {
                        continue;
                    }
                    w[a] += d;
                    w[b] -= d;
                    const c = cost(rows, w, true);
                    w[a] -= d;
                    w[b] += d;
                    if (c < bestCost) {
                        bestCost = c;
                        best = { a, b, d };
                    }
                }
            }
        }
        if (best == null) {
            return;
        }
        w[best.a] += best.d;
        w[best.b] -= best.d;
    }
}

// null: the table fits its box with every cell on one line, so the browser's own layout is right
export function planColumns(cols: ColumnMeasure[], avail: number): number[] | null {
    if (cols.length === 0) {
        return null;
    }
    const natural = cols.map((c) => Math.ceil(Math.max(c.head, ...c.cells, c.word)));
    if (natural.reduce((a, b) => a + b, 0) <= avail) {
        return null;
    }
    const out = natural.map((n) => n + FIT_SLACK);
    const prose = cols.map((_, i) => i).filter((i) => natural[i] > FIT_MAX);
    if (prose.length === 0) {
        return out;
    }
    const fitWidth = out.reduce((a, w, i) => (prose.includes(i) ? a : a + w), 0);
    const room = avail - fitWidth;
    const lo = prose.map((i) => Math.min(natural[i], Math.max(Math.ceil(cols[i].word), PROSE_MIN)));
    const hi = prose.map((i) => natural[i]);
    const w = [...lo];
    let left = room - lo.reduce((a, b) => a + b, 0);
    if (left > 0) {
        const nrows = Math.max(...prose.map((i) => cols[i].cells.length));
        const rows: number[][] = [prose.map((i) => cols[i].head)];
        for (let r = 0; r < nrows; r++) {
            rows.push(prose.map((i) => cols[i].cells[r] ?? 0));
        }
        // greedy: each step goes to the column that shortens the table most
        const step = Math.max(4, left / STEPS);
        while (left > 0.5) {
            const give = Math.min(step, left);
            const base = cost(rows, w, false);
            let best = -1;
            let gain = 1e-9;
            for (let k = 0; k < w.length; k++) {
                if (w[k] >= hi[k]) {
                    continue;
                }
                const was = w[k];
                w[k] = Math.min(hi[k], was + give);
                const g = base - cost(rows, w, false);
                w[k] = was;
                if (g > gain) {
                    gain = g;
                    best = k;
                }
            }
            if (best < 0) {
                break;
            }
            const next = Math.min(hi[best], w[best] + give);
            left -= next - w[best];
            w[best] = next;
        }
        // nothing left to shorten: the rest goes to the columns still short of one line each
        for (let k = 0; k < w.length && left > 0.5; k++) {
            const add = Math.min(hi[k] - w[k], left);
            w[k] += add;
            left -= add;
        }
        settle(rows, w, lo, hi);
    }
    prose.forEach((i, k) => {
        out[i] = Math.floor(w[k]);
    });
    return out;
}

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { FIT_SLACK, LINE_LOSS, planColumns, PROSE_MIN, type ColumnMeasure } from "./tablecolumns";

const col = (head: number, cells: number[], word = 60): ColumnMeasure => ({ head, cells, word });

// rows' heights in lines, as the planner models them
function height(cols: ColumnMeasure[], w: number[]): number {
    const n = Math.max(...cols.map((c) => c.cells.length));
    let total = 0;
    for (let r = 0; r < n; r++) {
        total += Math.max(...cols.map((c, i) => Math.ceil((c.cells[r] ?? 0) / (w[i] - LINE_LOSS)) || 1));
    }
    return total;
}

describe("planColumns", () => {
    it("leaves a table that fits on one line to the browser", () => {
        expect(planColumns([col(40, [30, 50]), col(60, [100, 80])], 400)).toBeNull();
    });

    it("keeps a short column on one line and gives the prose columns the rest", () => {
        const cols = [col(40, [10, 10, 10], 20), col(80, [2400, 2000, 600]), col(80, [500, 700, 2600])];
        const w = planColumns(cols, 900)!;
        expect(w[0]).toBe(40 + FIT_SLACK);
        expect(w[0] + w[1] + w[2]).toBeLessThanOrEqual(900);
        expect(w[0] + w[1] + w[2]).toBeGreaterThan(890);
    });

    // the Chat table that started this: the browser gave the long "strengths" column ~4x the "weaknesses" one, and the
    // last row ran 14 lines in the narrow column
    it("does not starve a long column beside a longer one", () => {
        const cols = [
            col(40, [10, 10, 10], 20),
            col(60, [300, 280, 240], 120),
            col(80, [2800, 2900, 700]),
            col(80, [400, 500, 1900]),
        ];
        const avail = 1000;
        const w = planColumns(cols, avail)!;
        expect(w[3]).toBeGreaterThan(PROSE_MIN);
        // the browser's share: by longest line
        const fit = w[0] + w[1];
        const room = avail - fit;
        const browser = [w[0], w[1], (room * 2900) / 4800, (room * 1900) / 4800];
        expect(height(cols, w)).toBeLessThan(height(cols, browser));
    });

    it("lets a table too wide for its box scroll at the prose minimum", () => {
        const cols = [col(80, [2000]), col(80, [2000]), col(80, [2000])];
        const w = planColumns(cols, 300)!;
        expect(w).toEqual([PROSE_MIN, PROSE_MIN, PROSE_MIN]);
    });

    it("never narrows a column below its widest word", () => {
        const cols = [col(80, [2000], 260), col(80, [2000])];
        expect(planColumns(cols, 500)![0]).toBeGreaterThanOrEqual(260);
    });

    it("handles a row with fewer cells", () => {
        const cols = [col(80, [2000, 1500]), col(80, [1800])];
        const w = planColumns(cols, 600)!;
        expect(w[0] + w[1]).toBeLessThanOrEqual(600);
    });
});

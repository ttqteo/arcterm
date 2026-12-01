// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { treeMoveLogLines, treeMoves, treeSnapshot, type TreeInputs, type TreeRowLike } from "./treemoves";

const row = (id: string, over: Partial<TreeRowLike> = {}): TreeRowLike => ({
    kind: "parent",
    project: "arcterm",
    agent: { id, name: id.toUpperCase() },
    ...over,
});

function snap(rows: TreeRowLike[], inputs: Record<string, Partial<TreeInputs>> = {}, anchorSize = 0) {
    const ids = rows.flatMap((r) => (r.agent ? [r.agent.id] : (r.ids ?? [])));
    const map = new Map<string, TreeInputs>();
    ids.forEach((id, i) =>
        map.set(id, { anchored: false, rosterAt: i, pinned: false, focused: false, sleeping: false, ...inputs[id] })
    );
    return treeSnapshot(rows, map, new Map(ids.map((id) => [id, id.toUpperCase()])), anchorSize);
}

describe("treeMoves", () => {
    it("is empty when nothing changed place, and when rows only came or went", () => {
        const a = snap([row("a"), row("b"), row("c")]);
        expect(treeMoves(a, a)).toEqual([]);
        expect(treeMoves(a, snap([row("a"), row("x"), row("c")]))).toEqual([]);
    });

    it("names only the row that moved, not the ones it pushed down", () => {
        const a = snap([row("a"), row("b"), row("c"), row("d")]);
        const b = snap([row("d"), row("a"), row("b"), row("c")], { d: { rosterAt: -1 } });
        const moves = treeMoves(a, b);
        expect(moves.map((m) => m.id)).toEqual(["d"]);
        expect(moves[0].reasons[0]).toMatch(/^roster order changed/);
    });

    it("says a row nested under the agent it waits on, and left again when the wait ended", () => {
        const a = snap([row("a"), row("b"), row("c")]);
        const b = snap([row("a"), row("c"), row("b", { nested: true })], { b: { waitsOn: "c" } });
        expect(treeMoves(a, b).find((m) => m.id === "b")?.reasons).toEqual(["nested: waits on C"]);
        expect(treeMoves(b, a).find((m) => m.id === "b")?.reasons).toEqual(["unnested: wait ended"]);
    });

    it("counts a folded asleep group's sleepers at its row", () => {
        const a = snap([row("a"), row("b")]);
        const b = snap([row("b"), { kind: "asleep", project: "arcterm", ids: ["a"], open: false }]);
        expect(treeMoves(a, b)).toMatchObject([{ id: "a", reasons: ["gathered into the asleep group"] }]);
    });

    it("names an anchor that came from the Cockpit", () => {
        const a = snap([row("a"), row("b")], {}, 0);
        const b = snap([row("b"), row("a")], { b: { anchored: true }, a: { anchored: true } }, 2);
        const m = treeMoves(a, b)[0];
        expect(m.reasons).toContain("got an anchor slot (Cockpit synced orderAtom)");
        expect(m.reasons).toContain("orderAtom 0 -> 2 ids");
    });
});

describe("treeMoveLogLines", () => {
    it("writes one line a move, capped", () => {
        const ids = Array.from({ length: 12 }, (_, i) => `id${String(i).padStart(2, "0")}`);
        const a = snap(ids.map((id) => row(id)));
        const b = snap([...ids].reverse().map((id) => row(id)));
        const lines = treeMoveLogLines(treeMoves(a, b), b);
        expect(lines).toHaveLength(9);
        expect(lines[0]).toMatch(
            /^\[tree-move\] "ID\d\d" \(id\d\d\) arcterm #\d+ -> #\d+; .*anchored=false orderAtom=0\/12$/
        );
        expect(lines[8]).toBe("[tree-move] ... and 3 more rows moved in the same change");
    });
});

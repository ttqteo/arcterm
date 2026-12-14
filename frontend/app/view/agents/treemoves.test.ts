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

function snap(
    rows: TreeRowLike[],
    inputs: Record<string, Partial<TreeInputs>> = {},
    anchorSize = 0,
    handOrder: string[] = []
) {
    const ids = rows.flatMap((r) => (r.agent ? [r.agent.id] : []));
    const map = new Map<string, TreeInputs>();
    ids.forEach((id, i) => map.set(id, { anchored: false, rosterAt: i, pinned: false, ...inputs[id] }));
    return treeSnapshot(rows, map, new Map(ids.map((id) => [id, id.toUpperCase()])), anchorSize, handOrder);
}

// By work's rows: a block's divider, then its agents, each agent its own item (`agent:<id>`), the roster's order kept
const div = (key: string): TreeRowLike => ({ kind: "divider", project: "", block: { key } });
const keys = (ids: string[]) => ids.map((id) => `agent:${id}`);
function work(rows: TreeRowLike[], handOrder: string[]) {
    const ids = rows.flatMap((r) => (r.agent ? [r.agent.id] : []));
    const inputs = Object.fromEntries(ids.map((id) => [id, { item: `agent:${id}`, rosterAt: 0 }]));
    return snap(rows, inputs, 0, keys(handOrder));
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

    // Run 935e30b1 read 215 lines logged 12-11 to 12-15: 173 said "unexplained", since the log knew only the Cockpit's
    // anchors and the roster, not what places a row in By work and No grouping. These name those causes.
    describe("the causes of By work and No grouping", () => {
        it("names a row that changed block", () => {
            const a = work([div("label:A"), row("a1"), row("a2"), div("label:B"), row("b1")], ["a1", "a2", "b1"]);
            const b = work([div("label:A"), row("a1"), div("label:B"), row("a2"), row("b1")], ["a1", "a2", "b1"]);
            const m = treeMoves(a, b);
            expect(m.map((x) => x.id)).toEqual(["a2"]);
            expect(m[0].reasons[0]).toMatch(/^block label:A -> label:B/);
        });

        it("names a block that rose among the blocks, an agent asking in it", () => {
            const a = work([div("label:A"), row("a1"), div("label:B"), row("b1"), row("b2")], ["a1", "b1", "b2"]);
            const b = work([div("label:B"), row("b1"), row("b2"), div("label:A"), row("a1")], ["a1", "b1", "b2"]);
            const m = treeMoves(a, b);
            expect(m.map((x) => x.id)).toEqual(["a1"]);
            expect(m[0].reasons).toEqual([
                "its block moved among the blocks (an agent in it, or another block, began or stopped asking; a drag)",
            ]);
        });

        it("names an item a send put first in its block, and not the block", () => {
            const a = work(
                [div("label:A"), row("x"), row("y"), row("z"), div("label:B"), row("w")],
                ["x", "y", "w", "z"]
            );
            const b = work(
                [div("label:A"), row("z"), row("x"), row("y"), div("label:B"), row("w")],
                ["z", "x", "y", "w"]
            );
            const m = treeMoves(a, b);
            expect(m.map((x) => x.id)).toEqual(["z"]);
            expect(m[0].reasons).toEqual([
                "its item moved in the hand-set order (you sent it a message, a drag, or a new item's anchor)",
            ]);
        });

        it("reads the item order inside one list, with no block (No grouping)", () => {
            const a = work([row("x"), row("y"), row("z")], ["x", "y", "z"]);
            const b = work([row("z"), row("x"), row("y")], ["z", "x", "y"]);
            expect(treeMoves(a, b).map((m) => [m.id, m.reasons[0]])).toEqual([
                ["z", "its item moved in the hand-set order (you sent it a message, a drag, or a new item's anchor)"],
            ]);
        });

        it("keeps a nested block's rows in it, and its parent's own agents in the parent", () => {
            const s = snap([
                div("label:P"),
                { kind: "divider", project: "", block: { key: "label:C" }, blockDepth: 1 },
                row("c1", { blockDepth: 1 }),
                row("p1"),
                { kind: "divider", project: "" },
                row("t1", { kind: "terminal" }),
            ]);
            expect(["c1", "p1"].map((id) => s.spots.get(id)?.block)).toEqual(["label:C", "label:P"]);
            expect(s.blocks).toEqual(["label:P", "label:C"]);
        });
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

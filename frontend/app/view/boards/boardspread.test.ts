import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import { SHAPE_GAP, planSpread } from "./boardspread";

function el(over: Record<string, unknown>): ExcalidrawElement {
    return {
        version: 1,
        versionNonce: 1,
        isDeleted: false,
        x: 0,
        y: 0,
        width: 100,
        height: 50,
        ...over,
    } as unknown as ExcalidrawElement;
}

const box = (id: string, x: number, y: number, width: number, height: number, over: Record<string, unknown> = {}) =>
    el({ id, type: "rectangle", x, y, width, height, ...over });
const ids = (...xs: string[]) => new Set(xs);

describe("planSpread", () => {
    it("moves a box down past the one above that grew over it (board mit-thesis/50e11bad, 2026-12-11)", () => {
        // "S0 xong" sits on top; "Tiếp theo" below it grew to 631 and overlapped it already from y 95
        const els = [box("s0", 8178, 20, 256, 235), box("next", 8178, 95, 256, 631)];
        const plan = planSpread(els, ids("s0", "next"), ids("next"));
        expect(plan.moves.get("next")).toEqual({ dx: 0, dy: 255 + SHAPE_GAP - 95 });
        expect(plan.moves.has("s0")).toBe(false);
        expect(plan.left).toEqual([]);
    });

    it("moves the box below a grown one, and the one below that, down the column", () => {
        const els = [box("a", 0, 0, 200, 300), box("b", 0, 120, 220, 80), box("c", 0, 230, 220, 80)];
        const plan = planSpread(els, ids("a", "b", "c"), ids("a"));
        expect(plan.moves.get("b")).toEqual({ dx: 0, dy: 300 + SHAPE_GAP - 120 });
        // b now ends at 324 + 80 = 404: c goes past it
        expect(plan.moves.get("c")).toEqual({ dx: 0, dy: 404 + SHAPE_GAP - 230 });
        expect(plan.left).toEqual([]);
    });

    it("moves a box in the same row right when the overlap is narrower than it is tall", () => {
        const els = [box("a", 0, 0, 300, 100), box("b", 250, 0, 200, 100)];
        const plan = planSpread(els, ids("a", "b"), ids("a"));
        expect(plan.moves.get("b")).toEqual({ dx: 300 + SHAPE_GAP - 250, dy: 0 });
    });

    it("leaves a box drawn inside another as it is: a lane, a group, a caption in a box", () => {
        const els = [
            box("lane", 0, 0, 600, 400),
            box("inner", 40, 60, 200, 80),
            el({ id: "cap", type: "text", x: 300, y: 60, width: 100, height: 25, containerId: null }),
        ];
        const plan = planSpread(els, ids("lane", "inner", "cap"), ids("inner", "cap"));
        expect(plan.moves.size).toBe(0);
        expect(plan.left).toEqual([]);
    });

    it("leaves an overlap that the turn did not touch, and shapes out of scope", () => {
        const els = [box("a", 0, 0, 200, 100), box("b", 0, 50, 200, 100), box("other", 0, 60, 200, 100)];
        const plan = planSpread(els, ids("a", "b"), ids());
        expect(plan.moves.size).toBe(0);
        const touched = planSpread(els, ids("a", "b"), ids("a"));
        expect([...touched.moves.keys()]).toEqual(["b"]);
    });

    it("counts a free caption, never a box's label, an arrow or a deleted shape", () => {
        const els = [
            box("a", 0, 0, 200, 100),
            el({ id: "label", type: "text", x: 10, y: 80, width: 180, height: 50, containerId: "a" }),
            el({ id: "arrow", type: "arrow", x: 0, y: 50, width: 300, height: 0 }),
            box("gone", 0, 50, 200, 100, { isDeleted: true }),
            el({ id: "cap", type: "text", x: 20, y: 90, width: 160, height: 25, containerId: null }),
        ];
        const plan = planSpread(els, ids("a", "label", "arrow", "gone", "cap"), ids("a"));
        expect([...plan.moves.keys()]).toEqual(["cap"]);
    });

    it("moves a box out from under one that grew over all of it, unless the drawer drew it inside", () => {
        const drawn = [box("a", 0, 0, 200, 80), box("b", 0, 100, 200, 80)];
        const grown = [box("a", 0, 0, 200, 300), drawn[1]];
        expect(planSpread(grown, ids("a", "b"), ids("a"), drawn).moves.get("b")).toEqual({
            dx: 0,
            dy: 300 + SHAPE_GAP - 100,
        });
        // drawn as a lane holding b: it stays inside
        expect(planSpread(grown, ids("a", "b"), ids("a"), grown).moves.size).toBe(0);
    });

    it("takes two same-size boxes on the same spot as an overlap, not as nesting", () => {
        // also what two boxes moved past the same shape come to
        const els = [box("a", 0, 0, 100, 100), box("b", 0, 0, 100, 100)];
        const plan = planSpread(els, ids("a", "b"), ids("a"));
        expect(plan.moves.get("b")).toEqual({ dx: 0, dy: 100 + SHAPE_GAP });
        expect(plan.left).toEqual([]);
    });

    it("stops after its move budget and reports the pairs still overlapping", () => {
        const els = [box("a", 0, 0, 200, 300), box("b", 0, 120, 220, 80), box("c", 0, 230, 220, 80)];
        const plan = planSpread(els, ids("a", "b", "c"), ids("a"), els, 1);
        expect([...plan.moves.keys()]).toEqual(["b"]);
        expect(plan.left).toEqual([["a", "c"]]);
    });
});

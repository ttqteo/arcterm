// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    AGENT_DRAG_MIME,
    EDGE_FRACTION,
    allowedZones,
    isAgentDrag,
    mentionDropText,
    mentionTarget,
    resolveDrop,
    zoneBox,
    zoneFromPoint,
    zoneLabel,
} from "./griddrop";

const rect = { left: 100, top: 50, width: 400, height: 200 };
// the zone at a point given as a fraction of the rect
const at = (u: number, v: number) => zoneFromPoint(rect, rect.left + rect.width * u, rect.top + rect.height * v);
// the zone at an offset in px from the rect's top-left
const off = (dx: number, dy: number) => zoneFromPoint(rect, rect.left + dx, rect.top + dy);

describe("zoneFromPoint", () => {
    it("the middle of a cell is the centre", () => {
        expect(at(0.5, 0.5)).toBe("center");
        expect(at(0.3, 0.3)).toBe("center");
        expect(at(0.7, 0.7)).toBe("center");
    });
    it("the outer quarter on a side is that edge", () => {
        expect(at(0.1, 0.5)).toBe("left");
        expect(at(0.9, 0.5)).toBe("right");
        expect(at(0.5, 0.1)).toBe("top");
        expect(at(0.5, 0.9)).toBe("bottom");
    });
    it("the edge starts exactly one quarter in", () => {
        expect(EDGE_FRACTION).toBe(0.25);
        expect(off(100, 100)).toBe("center"); // 25% across: still the centre
        expect(off(99, 100)).toBe("left");
        expect(off(300, 100)).toBe("center"); // 75% across
        expect(off(301, 100)).toBe("right");
        expect(off(200, 50)).toBe("center"); // 25% down
        expect(off(200, 49)).toBe("top");
        expect(off(200, 150)).toBe("center"); // 75% down
        expect(off(200, 151)).toBe("bottom");
    });
    it("a corner goes to the nearer edge, the horizontal one on a tie", () => {
        expect(off(0, 0)).toBe("left");
        expect(off(0, 200)).toBe("left");
        expect(off(400, 0)).toBe("right");
        expect(off(400, 200)).toBe("right");
        expect(at(0.2, 0.02)).toBe("top");
        expect(at(0.02, 0.2)).toBe("left");
        expect(at(0.8, 0.98)).toBe("bottom");
    });
    it("a point outside the rect clamps to the nearest edge", () => {
        expect(at(-1, 0.5)).toBe("left");
        expect(at(2, 0.5)).toBe("right");
        expect(at(0.5, -3)).toBe("top");
        expect(at(0.5, 5)).toBe("bottom");
    });
    it("a rect with no area, or a NaN coordinate, is the centre", () => {
        expect(zoneFromPoint({ left: 0, top: 0, width: 0, height: 100 }, 5, 5)).toBe("center");
        expect(zoneFromPoint({ left: 0, top: 0, width: 100, height: 0 }, 5, 5)).toBe("center");
        expect(zoneFromPoint({ left: 0, top: 0, width: -10, height: 100 }, 5, 5)).toBe("center");
        // the other coordinate is 1px from an edge, so a NaN read as "clamped" or "the middle" would not give the centre
        expect(zoneFromPoint(rect, Number.NaN, rect.top + 1)).toBe("center");
        expect(zoneFromPoint(rect, rect.left + 1, Number.NaN)).toBe("center");
        expect(zoneFromPoint(rect, Number.NaN, Number.NaN)).toBe("center");
    });
    it("an infinite coordinate clamps to that edge", () => {
        expect(zoneFromPoint(rect, Infinity, rect.top + 100)).toBe("right");
        expect(zoneFromPoint(rect, -Infinity, rect.top + 100)).toBe("left");
        expect(zoneFromPoint(rect, rect.left + 200, Infinity)).toBe("bottom");
        expect(zoneFromPoint(rect, rect.left + 200, -Infinity)).toBe("top");
    });
});

// a grid whose cells sit where placementFor puts them, focused on the first
const g = (ids: string[]) => ({ ids, focused: ids[0] ?? null });
const STACKED = {
    ids: ["a", "b"],
    focused: "a",
    places: [
        { row: 1, col: 1, rowSpan: 1, colSpan: 2 },
        { row: 2, col: 1, rowSpan: 1, colSpan: 2 },
    ],
};

describe("allowedZones", () => {
    it("offers every edge on a cell that fills the area", () => {
        expect(allowedZones(g(["a"]), "a", "x")).toEqual(["center", "left", "right", "top", "bottom"]);
    });
    it("offers top and bottom on a cell beside another, left and right on one stacked over another", () => {
        expect(allowedZones(g(["a", "b"]), "b", "x")).toEqual(["center", "top", "bottom"]);
        expect(allowedZones(STACKED, "b", "x")).toEqual(["center", "left", "right"]);
    });
    it("judges a move in the grid as it is once the dragged cell has left it", () => {
        // b gone, a fills the area and splits along any edge
        expect(allowedZones(g(["a", "b"]), "a", "b")).toEqual(["center", "left", "right", "top", "bottom"]);
    });
    it("offers only the swap on a one-square cell and on a full grid", () => {
        expect(allowedZones(g(["a", "b", "c"]), "a", "x")).toEqual(["center"]);
        expect(allowedZones(g(["a", "b", "c", "d"]), "a", "x")).toEqual(["center"]);
    });
    it("offers an agent that can be a bubble the one zone of a board cell, whatever the grid around it", () => {
        expect(allowedZones(g(["board:p/x"]), "board:p/x", "a", { bubble: true })).toEqual(["center"]);
        // the cells around the board (a stage grid holds the board alone; a grid saved with a split holds more) change nothing
        expect(allowedZones(g(["board:p/x", "a"]), "board:p/x", "a", { bubble: true })).toEqual(["center"]);
        expect(allowedZones(g(["board:p/x", "b", "c", "d"]), "board:p/x", "x", { bubble: true })).toEqual(["center"]);
    });
    it("offers an agent that cannot be a bubble (a terminal, another project's agent) no zone on a board cell", () => {
        expect(allowedZones(g(["board:p/x"]), "board:p/x", "t1", { bubble: false })).toEqual([]);
        expect(allowedZones(g(["board:p/x"]), "board:p/x", "t1", {})).toEqual([]);
        expect(allowedZones(g(["board:p/x"]), "board:p/x", "t1")).toEqual([]);
    });
    it("offers a dragged board no zone: not over an agent cell, not over a board cell", () => {
        expect(allowedZones(g(["a"]), "a", "board:p/x")).toEqual([]);
        expect(allowedZones(g(["a", "b"]), "b", "board:p/x", { bubble: true })).toEqual([]);
        expect(allowedZones(g(["board:p/y"]), "board:p/y", "board:p/x")).toEqual([]);
        expect(allowedZones(g(["board:p/y"]), "board:p/y", "board:p/x", { bubble: true })).toEqual([]);
    });
    it("leaves the zones of an agent dropped on an agent as they were, bubble or not", () => {
        const every = ["center", "left", "right", "top", "bottom"];
        expect(allowedZones(g(["a"]), "a", "x", { bubble: true })).toEqual(every);
        expect(allowedZones(g(["a", "b"]), "b", "x", { bubble: false })).toEqual(["center", "top", "bottom"]);
    });
});

describe("resolveDrop", () => {
    it("finds the target's index in the grid as it is now, so a drop never lands on a stale position", () => {
        expect(resolveDrop(g(["a", "b", "c"]), "c", "x", "left")).toEqual({ index: 2, zone: "left" });
        // the grid changed between the hover and the drop: the target moved from 2 to 0
        expect(resolveDrop(g(["c", "a"]), "c", "x", "top")).toEqual({ index: 0, zone: "top" });
    });
    it("is null when the target has left the grid", () => {
        expect(resolveDrop(g(["a", "b"]), "c", "x", "center")).toBeNull();
        expect(resolveDrop(g([]), "a", "x", "center")).toBeNull();
    });
    it("turns an edge the target no longer offers into the swap", () => {
        expect(resolveDrop(g(["a", "b", "c", "d"]), "b", "x", "right")).toEqual({ index: 1, zone: "center" });
        expect(resolveDrop(g(["a", "b", "c", "d"]), "b", "x", "center")).toEqual({ index: 1, zone: "center" });
        expect(resolveDrop(g(["a", "b"]), "b", "x", "right")).toEqual({ index: 1, zone: "center" });
        expect(resolveDrop(g(["a", "b"]), "b", "x", "bottom")).toEqual({ index: 1, zone: "bottom" });
    });
});

describe("isAgentDrag", () => {
    it("is true only for a drag that carries the agent MIME", () => {
        expect(isAgentDrag(["Files", AGENT_DRAG_MIME])).toBe(true);
        expect(isAgentDrag({ length: 1, 0: AGENT_DRAG_MIME } as ArrayLike<string>)).toBe(true);
        expect(isAgentDrag(["Files"])).toBe(false);
        expect(isAgentDrag(["text/plain"])).toBe(false);
        expect(isAgentDrag([])).toBe(false);
        expect(isAgentDrag(null)).toBe(false);
        expect(isAgentDrag(undefined)).toBe(false);
    });
    it("uses the documented MIME", () => {
        expect(AGENT_DRAG_MIME).toBe("application/x-arc-agent");
    });
});

describe("zoneBox", () => {
    it("previews where the dropped agent will sit, as percentages of the cell", () => {
        expect(zoneBox("center")).toEqual({ left: 25, top: 25, width: 50, height: 50 });
        expect(zoneBox("left")).toEqual({ left: 0, top: 0, width: 50, height: 100 });
        expect(zoneBox("right")).toEqual({ left: 50, top: 0, width: 50, height: 100 });
        expect(zoneBox("top")).toEqual({ left: 0, top: 0, width: 100, height: 50 });
        expect(zoneBox("bottom")).toEqual({ left: 0, top: 50, width: 100, height: 50 });
    });
});

describe("zoneLabel", () => {
    it("says what a drop will do", () => {
        expect(zoneLabel("center", false)).toBe("Replace");
        expect(zoneLabel("center", true)).toBe("Swap");
        expect(zoneLabel("left", false)).toBe("Place left");
        expect(zoneLabel("top", true)).toBe("Place above");
        expect(zoneLabel("right", false)).toBe("Place right");
        expect(zoneLabel("bottom", true)).toBe("Place below");
    });
    it("says an agent dropped on a board becomes its bubble, whether or not it has a cell", () => {
        expect(zoneLabel("center", false, true)).toBe("Add as bubble");
        expect(zoneLabel("center", true, true)).toBe("Add as bubble");
    });
});

describe("mention drop", () => {
    it("takes a live claude agent's terminal", () => {
        expect(mentionTarget({ agent: "claude", blockId: "b1" })).toBe("b1");
    });

    it("refuses an agent whose prompt does not route an @mention, or that has no prompt", () => {
        expect(mentionTarget({ agent: "pi", blockId: "b1" })).toBeNull();
        expect(mentionTarget({ agent: undefined, blockId: "b1" })).toBeNull();
        expect(mentionTarget({ agent: "claude" })).toBeNull();
        expect(mentionTarget({ agent: "claude", blockId: "b1", sleeping: { since: 1, freedBytes: 0 } })).toBeNull();
    });

    it("types the dragged agent's token and a space, so the message follows it", () => {
        expect(mentionDropText("1a2b3c4d-5e6f-7a8b-9c0d-112233445566")).toBe("@1a2b3c4d ");
    });
});

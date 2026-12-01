import { describe, expect, it } from "vitest";
import { bubbleBadge, bubbleIds, cellLook, toggleOpen } from "./chatbubble";
import { unreadLabel } from "./unreadagents";

const BOARD = "board:proj\u0000b1";

describe("bubbleIds", () => {
    it("is empty with no expanded board", () => {
        expect(bubbleIds([{ id: "a" }, { id: BOARD }], null)).toEqual([]);
    });

    it("turns each agent cell under the expanded board into a bubble, in grid order", () => {
        expect(bubbleIds([{ id: "a" }, { id: BOARD }, { id: "b", kind: "agent" }], BOARD)).toEqual(["a", "b"]);
    });

    it("never makes a bubble of a board cell", () => {
        expect(bubbleIds([{ id: BOARD }, { id: "board:proj\u0000b2" }], BOARD)).toEqual([]);
    });

    it("never makes a bubble of a terminal or a background agent", () => {
        const cells = [
            { id: "t", kind: "terminal" as const },
            { id: "g", kind: "background" as const },
            { id: "a" },
            { id: BOARD },
        ];
        expect(bubbleIds(cells, BOARD)).toEqual(["a"]);
    });

    it("is empty for a grid with no agent cell", () => {
        expect(bubbleIds([], BOARD)).toEqual([]);
    });
});

describe("cellLook", () => {
    it("is the plain cell for an id no board covers", () => {
        expect(cellLook("a", [], new Set())).toBe("cell");
        expect(cellLook("a", ["b"], new Set(["a"]))).toBe("cell");
    });

    it("is a bubble until its window opens", () => {
        expect(cellLook("a", ["a"], new Set())).toBe("bubble");
        expect(cellLook("a", ["a", "b"], new Set(["b"]))).toBe("bubble");
        expect(cellLook("a", ["a"], new Set(["a"]))).toBe("window");
    });
});

describe("toggleOpen", () => {
    it("opens the window of a bubble clicked", () => {
        expect(toggleOpen(new Set(), "a")).toEqual(new Set(["a"]));
    });

    it("folds an open window when its bubble is clicked again", () => {
        expect(toggleOpen(new Set(["a"]), "a")).toEqual(new Set());
    });

    it("keeps one window at a time: opening another folds the first", () => {
        expect(toggleOpen(new Set(["a"]), "b")).toEqual(new Set(["b"]));
    });

    it("leaves the set it was given alone", () => {
        const open: ReadonlySet<string> = new Set(["a"]);
        toggleOpen(open, "b");
        expect(open).toEqual(new Set(["a"]));
    });
});

describe("bubbleBadge", () => {
    it("shows an amber ? for an asking agent whatever its unread count", () => {
        expect(bubbleBadge("asking", 3)).toEqual({ kind: "asking", label: "?" });
        expect(bubbleBadge("asking", 0)).toEqual({ kind: "asking", label: "?" });
    });

    it("shows the unread count as the sidebar draws it", () => {
        expect(bubbleBadge("working", 2)).toEqual({ kind: "unread", label: unreadLabel(2) });
        expect(bubbleBadge("idle", 12)).toEqual({ kind: "unread", label: "9+" });
    });

    it("shows nothing for an agent with nothing unread", () => {
        expect(bubbleBadge("idle", 0)).toBeNull();
        expect(bubbleBadge("working", 0)).toBeNull();
    });
});

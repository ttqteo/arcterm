import { describe, expect, it } from "vitest";
import { liveBubbles, type BubbleTab, type Bubbles } from "../boards/boardbubbles";
import { bubbleBadge, bubbleIds, cellLook, toggleOpen, windowBack, windowLeft, windowToOpen } from "./chatbubble";
import { unreadLabel } from "./unreadagents";

const BOARD = "proj/b1";
const OTHER = "proj/b2";

describe("bubbleIds", () => {
    it("is empty with no board on the stage", () => {
        expect(bubbleIds(null, ["a", "b"])).toEqual([]);
    });

    it("is the board's live attached agents, in attach order", () => {
        expect(bubbleIds(BOARD, ["b", "a", "c"])).toEqual(["b", "a", "c"]);
    });

    it("is empty for a board with no live bubble", () => {
        expect(bubbleIds(BOARD, [])).toEqual([]);
    });

    it("hands back a copy, so the store's list is never shared with the surface", () => {
        const live = ["a"];
        const out = bubbleIds(BOARD, live);
        expect(out).not.toBe(live);
        expect(out).toEqual(live);
    });

    // what the surface passes: boardbubbles.ts liveBubbles over the attachments and the roster
    describe("from the attachments", () => {
        const roster: BubbleTab[] = [
            { id: "a", kind: "agent", blockId: "ba", agent: "claude" },
            { id: "b", blockId: "bb", agent: "codex" },
            { id: "pending" }, // no terminal yet
            { id: "t", kind: "terminal", blockId: "bt" },
            { id: "g", kind: "background", blockId: "bg" },
            { id: "x", kind: "agent", blockId: "bx" },
        ];
        const attached: Bubbles = { [BOARD]: ["b", "gone", "a", "pending", "t", "g"], [OTHER]: ["x"] };

        it("keeps attach order, not the roster's", () => {
            expect(bubbleIds(BOARD, liveBubbles(attached, BOARD, roster))).toEqual(["b", "a"]);
        });

        it("leaves out ended agents, tabs with no terminal, terminals and background agents", () => {
            const ids = bubbleIds(BOARD, liveBubbles(attached, BOARD, roster));
            expect(ids).not.toContain("gone");
            expect(ids).not.toContain("pending");
            expect(ids).not.toContain("t");
            expect(ids).not.toContain("g");
        });

        it("never takes an agent attached to another board", () => {
            expect(bubbleIds(BOARD, liveBubbles(attached, BOARD, roster))).not.toContain("x");
            expect(bubbleIds(OTHER, liveBubbles(attached, OTHER, roster))).toEqual(["x"]);
        });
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

    it("is a column in split mode", () => {
        expect(cellLook("a", ["a"], new Set(["a"]), { split: true })).toBe("column");
    });

    it("stays a bubble with its window shut, in split mode too", () => {
        expect(cellLook("a", ["a"], new Set(), { split: true })).toBe("bubble");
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

describe("windowToOpen", () => {
    it("is the focused agent when it is a bubble whose window is shut", () => {
        expect(windowToOpen("a", ["a", "b"], new Set(), new Set())).toBe("a");
        expect(windowToOpen("b", ["a", "b"], new Set(["a"]), new Set())).toBe("b");
    });

    it("is nothing when its window is open already", () => {
        expect(windowToOpen("a", ["a"], new Set(["a"]), new Set())).toBeUndefined();
    });

    it("is nothing for a window the person folded", () => {
        expect(windowToOpen("a", ["a", "b"], new Set(), new Set(["a"]))).toBeUndefined();
        expect(windowToOpen("b", ["a", "b"], new Set(), new Set(["a"]))).toBe("b");
    });

    it("is nothing for an agent that is no bubble, or with no focus", () => {
        expect(windowToOpen("z", ["a"], new Set(), new Set())).toBeUndefined();
        expect(windowToOpen(undefined, ["a"], new Set(), new Set())).toBeUndefined();
        expect(windowToOpen("a", [], new Set(), new Set())).toBeUndefined();
    });
});

describe("windowLeft", () => {
    it("is the open window the next stage has no place for", () => {
        expect(windowLeft(new Set(["a"]), [], new Set())).toBe("a");
        expect(windowLeft(new Set(["a"]), ["b"], new Set(["b"]))).toBe("a");
    });

    it("is nothing with no window open, or one that stays up", () => {
        expect(windowLeft(new Set(), ["b"], new Set())).toBeUndefined();
        expect(windowLeft(new Set(["a"]), ["a"], new Set())).toBeUndefined();
    });

    it("is nothing for a window the person was folding as the board left", () => {
        expect(windowLeft(new Set(["a"]), [], new Set(["a"]))).toBeUndefined();
    });
});

describe("windowBack", () => {
    it("is the window the board was left with, once its bubble is drawn", () => {
        expect(windowBack("a", ["a", "b"], new Set())).toBe("a");
        expect(windowBack("a", [], new Set())).toBeUndefined();
    });

    it("is nothing for a board left folded, an agent no longer its bubble, or with a window open already", () => {
        expect(windowBack(undefined, ["a"], new Set())).toBeUndefined();
        expect(windowBack("gone", ["a"], new Set())).toBeUndefined();
        expect(windowBack("a", ["a", "b"], new Set(["b"]))).toBeUndefined();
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

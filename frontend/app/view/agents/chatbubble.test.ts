import { describe, expect, it } from "vitest";
import { liveBubbles, type BubbleTab, type Bubbles } from "../boards/boardbubbles";
import {
    bubbleBadge,
    bubbleIds,
    cellLook,
    clickBubble,
    draggedPast,
    isCanvasKey,
    stripStatus,
    toggleOpen,
    tuckOnCanvas,
    windowToOpen,
} from "./chatbubble";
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

    it("is tucked while its open window is tucked into the strip", () => {
        expect(cellLook("a", ["a"], new Set(["a"]), { tucked: "a" })).toBe("tucked");
        expect(cellLook("a", ["a", "b"], new Set(["a"]), { tucked: "b" })).toBe("window");
    });

    it("is a column in split mode, which never tucks", () => {
        expect(cellLook("a", ["a"], new Set(["a"]), { split: true })).toBe("column");
        expect(cellLook("a", ["a"], new Set(["a"]), { split: true, tucked: "a" })).toBe("column");
    });

    it("stays a bubble with its window shut, in split mode or tucked", () => {
        expect(cellLook("a", ["a"], new Set(), { split: true, tucked: "a" })).toBe("bubble");
    });
});

describe("clickBubble", () => {
    it("brings a tucked window back, still open", () => {
        expect(clickBubble({ open: new Set(["a"]), tucked: "a" }, "a")).toEqual({ open: new Set(["a"]), tucked: null });
    });

    it("toggles a window that is not tucked, and leaves nothing tucked", () => {
        expect(clickBubble({ open: new Set(["a"]), tucked: null }, "a")).toEqual({ open: new Set(), tucked: null });
        expect(clickBubble({ open: new Set(["a"]), tucked: "a" }, "b")).toEqual({ open: new Set(["b"]), tucked: null });
        expect(clickBubble({ open: new Set(), tucked: null }, "a")).toEqual({ open: new Set(["a"]), tucked: null });
    });
});

describe("tuckOnCanvas", () => {
    it("tucks the open floating window", () => {
        expect(tuckOnCanvas({ open: new Set(["a"]), tucked: null }, false)).toEqual({
            open: new Set(["a"]),
            tucked: "a",
        });
    });

    it("changes nothing in split mode, with no window open, or tucked already", () => {
        const split = { open: new Set(["a"]), tucked: null };
        expect(tuckOnCanvas(split, true)).toBe(split);
        const none = { open: new Set<string>(), tucked: null };
        expect(tuckOnCanvas(none, false)).toBe(none);
        const tucked = { open: new Set(["a"]), tucked: "a" };
        expect(tuckOnCanvas(tucked, false)).toBe(tucked);
    });
});

describe("draggedPast", () => {
    it("is a click under 6 px of travel and a drag from there", () => {
        expect(draggedPast({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(false);
        expect(draggedPast({ x: 0, y: 0 }, { x: 6, y: 0 })).toBe(true);
        expect(draggedPast({ x: 10, y: 10 }, { x: 10, y: 2 })).toBe(true);
    });
});

describe("isCanvasKey", () => {
    it("counts tool keys, typing and undo", () => {
        expect(isCanvasKey("r")).toBe(true);
        expect(isCanvasKey("Backspace")).toBe(true);
        expect(isCanvasKey("z")).toBe(true);
    });

    it("leaves out a modifier alone, Escape and Tab", () => {
        for (const k of ["Shift", "Control", "Alt", "Meta", "Escape", "Tab"]) {
            expect(isCanvasKey(k)).toBe(false);
        }
    });
});

describe("stripStatus", () => {
    const clock = (ms: number) => `t${ms}`;

    it("says the agent asks, whatever else it holds", () => {
        expect(stripStatus("asking", "Which file?", 5, clock)).toBe("asking you");
    });

    it("names what a working agent runs, its first line only", () => {
        expect(stripStatus("working", "Bash npm test\nmore", undefined, clock)).toBe("working · Bash npm test");
        expect(stripStatus("working", "  ", undefined, clock)).toBe("working");
        expect(stripStatus("working", undefined, undefined, clock)).toBe("working");
    });

    it("says since when an idle agent is idle, and never its reason", () => {
        expect(stripStatus("idle", "Sau khi chạy: chọn top-3", 1000, clock)).toBe("idle · since t1000");
        expect(stripStatus("idle", undefined, undefined, clock)).toBe("idle");
    });

    it("says an agent waits on background work", () => {
        expect(stripStatus("waiting", undefined, undefined, clock)).toBe("waiting on background work");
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
        expect(windowToOpen("a", ["a", "b"], new Set())).toBe("a");
        expect(windowToOpen("b", ["a", "b"], new Set(["a"]))).toBe("b");
    });

    it("is nothing when its window is open already", () => {
        expect(windowToOpen("a", ["a"], new Set(["a"]))).toBeUndefined();
    });

    it("is nothing for an agent that is no bubble, or with no focus", () => {
        expect(windowToOpen("z", ["a"], new Set())).toBeUndefined();
        expect(windowToOpen(undefined, ["a"], new Set())).toBeUndefined();
        expect(windowToOpen("a", [], new Set())).toBeUndefined();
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

import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it, vi } from "vitest";
import type { TurnUndo } from "./boardundo";
import {
    addUnread,
    clearUnread,
    dropBoard,
    keepLive,
    loadBoardUnread,
    nextUnread,
    parseBoardUnread,
    saveBoardUnread,
    turnDrawings,
    unreadCount,
    unreadDrawingsLabel,
    type BoardUnread,
} from "./boardunread";

const A = "proj/board-a";
const B = "proj/board-b";

function el(id: string, type: string, frameId: string | null = null): ExcalidrawElement {
    return { id, type, frameId, isDeleted: false, version: 1 } as unknown as ExcalidrawElement;
}

describe("addUnread", () => {
    it("adds a drawing to a board, oldest mark first", () => {
        const one = addUnread({}, A, "d1");
        expect(one).toEqual({ [A]: ["d1"] });
        expect(addUnread(one, A, "d2")).toEqual({ [A]: ["d1", "d2"] });
        expect(addUnread(one, B, "d9")).toEqual({ [A]: ["d1"], [B]: ["d9"] });
    });

    it("returns the same state for a drawing already unread", () => {
        const state = { [A]: ["d1"] };
        expect(addUnread(state, A, "d1")).toBe(state);
    });
});

describe("clearUnread", () => {
    it("clears the drawing in view and keeps the rest in order", () => {
        expect(clearUnread({ [A]: ["d1", "d2", "d3"] }, A, ["d2"])).toEqual({ [A]: ["d1", "d3"] });
    });

    it("drops the board's entry once nothing is unread on it", () => {
        expect(clearUnread({ [A]: ["d1"], [B]: ["d2"] }, A, ["d1"])).toEqual({ [B]: ["d2"] });
    });

    it("returns the same state when nothing it names was unread, or nothing is in view", () => {
        const state = { [A]: ["d1"] };
        expect(clearUnread(state, A, ["d2"])).toBe(state);
        expect(clearUnread(state, A, [null])).toBe(state);
        expect(clearUnread(state, B, ["d1"])).toBe(state);
    });
});

describe("keepLive", () => {
    it("drops the ids no longer on the board", () => {
        expect(keepLive({ [A]: ["d1", "gone", "d3"] }, A, ["d1", "d2", "d3"])).toEqual({ [A]: ["d1", "d3"] });
        expect(keepLive({ [A]: ["gone"], [B]: ["d1"] }, A, ["d1"])).toEqual({ [B]: ["d1"] });
    });

    it("returns the same state when every unread drawing is still there", () => {
        const state = { [A]: ["d1"] };
        expect(keepLive(state, A, ["d1", "d2"])).toBe(state);
        expect(keepLive(state, B, [])).toBe(state);
    });
});

describe("dropBoard", () => {
    it("drops a deleted board's whole entry", () => {
        expect(dropBoard({ [A]: ["d1", "d2"], [B]: ["d3"] }, A)).toEqual({ [B]: ["d3"] });
    });

    it("returns the same state for a board with no entry", () => {
        const state = { [B]: ["d3"] };
        expect(dropBoard(state, A)).toBe(state);
    });
});

describe("unreadCount and its label", () => {
    it("counts a board's unread drawings, 0 for none", () => {
        const state: BoardUnread = { [A]: ["d1", "d2"] };
        expect(unreadCount(state, A)).toBe(2);
        expect(unreadCount(state, B)).toBe(0);
    });

    it("says how many drawings are not seen yet", () => {
        expect(unreadDrawingsLabel(1)).toBe("1 drawing not seen yet");
        expect(unreadDrawingsLabel(2)).toBe("2 drawings not seen yet");
    });
});

describe("nextUnread", () => {
    const row = ["d1", "d2", "d3", "d4", "d5"].map((id, i) => ({ id, n: i + 1, title: `Drawing ${i + 1}` }));

    it("goes to the nearest unread drawing after the one in view, whatever order they were marked in", () => {
        expect(nextUnread(row, ["d5", "d4"], "d2")).toEqual({ drawing: row[3], step: 1, count: 2 });
    });

    it("goes back to the nearest one before when none is after", () => {
        expect(nextUnread(row, ["d1", "d2"], "d4")).toEqual({ drawing: row[1], step: -1, count: 2 });
    });

    it("counts both sides and goes after first", () => {
        expect(nextUnread(row, ["d1", "d5"], "d3")).toEqual({ drawing: row[4], step: 1, count: 2 });
    });

    it("leaves out the drawing in view and ids that are not on the board", () => {
        expect(nextUnread(row, ["d3", "gone"], "d3")).toBeNull();
        expect(nextUnread(row, ["d3", "gone", "d4"], "d3")).toEqual({ drawing: row[3], step: 1, count: 1 });
    });

    it("goes to the first unread one with no drawing in view, and nowhere with none unread", () => {
        expect(nextUnread(row, ["d4", "d2"], null)).toEqual({ drawing: row[1], step: 1, count: 2 });
        expect(nextUnread(row, [], "d1")).toBeNull();
        expect(nextUnread([], ["d1"], null)).toBeNull();
    });
});

describe("turnDrawings", () => {
    it("names the frames of the shapes a turn added and changed, and frames it touched itself", () => {
        const elements = [el("f1", "frame"), el("f2", "frame"), el("s1", "rectangle", "f1"), el("f3", "frame")];
        const undo = {
            added: [
                { id: "s1", version: 1 },
                { id: "f3", version: 1 },
                { id: "missing", version: 1 },
            ],
            changed: [
                { before: el("s9", "text", "f2"), deleted: false, prev: null, version: 2 },
                { before: el("loose", "text", null), deleted: false, prev: null, version: 2 },
            ],
        } as unknown as TurnUndo;
        expect(turnDrawings(elements, undo).sort()).toEqual(["f1", "f2", "f3"]);
    });

    it("names nothing for a turn that touched no frame", () => {
        expect(turnDrawings([], { added: [], changed: [] })).toEqual([]);
    });
});

describe("parseBoardUnread", () => {
    it("keeps each board's string ids, once each", () => {
        expect(parseBoardUnread({ [A]: ["d1", "d1", 3, "", "d2"], [B]: [] })).toEqual({ [A]: ["d1", "d2"] });
    });

    it("reads anything but an object of arrays as nothing", () => {
        expect(parseBoardUnread(null)).toEqual({});
        expect(parseBoardUnread([["d1"]])).toEqual({});
        expect(parseBoardUnread("x")).toEqual({});
        expect(parseBoardUnread({ [A]: "d1" })).toEqual({});
    });
});

describe("loadBoardUnread and saveBoardUnread", () => {
    it("loads nothing from an empty or missing storage", () => {
        expect(loadBoardUnread({ getItem: () => null }, "k")).toEqual({});
        expect(loadBoardUnread(undefined, "k")).toEqual({});
    });

    it("loads nothing from broken JSON or a storage that throws, and says so", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(loadBoardUnread({ getItem: () => "{not json" }, "k")).toEqual({});
        expect(
            loadBoardUnread(
                {
                    getItem: () => {
                        throw new Error("denied");
                    },
                },
                "k"
            )
        ).toEqual({});
        expect(warn).toHaveBeenCalledTimes(2);
        warn.mockRestore();
    });

    it("saves what it loads back", () => {
        const kept = new Map<string, string>();
        const storage = {
            getItem: (k: string) => kept.get(k) ?? null,
            setItem: (k: string, v: string) => void kept.set(k, v),
        };
        saveBoardUnread(storage, "k", { [A]: ["d1"] });
        expect(loadBoardUnread(storage, "k")).toEqual({ [A]: ["d1"] });
    });

    it("survives a storage that throws on the write", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const storage = {
            setItem: () => {
                throw new Error("full");
            },
        };
        expect(() => saveBoardUnread(storage, "k", { [A]: ["d1"] })).not.toThrow();
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });
});

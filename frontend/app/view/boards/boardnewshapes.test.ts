import { describe, expect, it, vi } from "vitest";
import {
    clearNewShapes,
    dropBoardNewShapes,
    hasNewShapes,
    keepLiveNewShapes,
    landNewShapes,
    loadBoardNewShapes,
    parseBoardNewShapes,
    readNewShapes,
    saveBoardNewShapes,
    takeNewShapes,
    type BoardNewShapes,
    type DrawingNewShapes,
} from "./boardnewshapes";

const A = "proj/board-a";
const B = "proj/board-b";
const FRESH: DrawingNewShapes = { fresh: true, added: [], changed: [] };

describe("landNewShapes", () => {
    it("adds a landing's shapes to an empty state, New apart from Changed", () => {
        expect(landNewShapes({}, A, "d1", false, { added: ["s1", "s2"], changed: ["s3"] })).toEqual({
            [A]: { d1: { added: ["s1", "s2"], changed: ["s3"] } },
        });
        expect(landNewShapes({}, A, "d1", false, { added: ["s1"] })).toEqual({
            [A]: { d1: { added: ["s1"], changed: [] } },
        });
    });

    it("keeps other drawings and other boards as they were", () => {
        const state: BoardNewShapes = {
            [A]: { d2: { added: ["x"], changed: [] } },
            [B]: { d1: { added: [], changed: ["y"] } },
        };
        expect(landNewShapes(state, A, "d1", false, { added: ["s1"] })).toEqual({
            [A]: { d2: { added: ["x"], changed: [] }, d1: { added: ["s1"], changed: [] } },
            [B]: { d1: { added: [], changed: ["y"] } },
        });
    });

    it("merges a second landing into the drawing's waiting shapes: the union, in order, once each", () => {
        const first = landNewShapes({}, A, "d1", false, { added: ["s1", "s2"], changed: ["s3"] });
        expect(landNewShapes(first, A, "d1", false, { added: ["s2", "s4"], changed: ["s3", "s5"] })).toEqual({
            [A]: { d1: { added: ["s1", "s2", "s4"], changed: ["s3", "s5"] } },
        });
    });

    it("keeps a shape added and then changed New, and one changed and then added New", () => {
        const first = landNewShapes({}, A, "d1", false, { added: ["s1"], changed: ["s3"] });
        expect(landNewShapes(first, A, "d1", false, { changed: ["s1", "s2"] })).toEqual({
            [A]: { d1: { added: ["s1"], changed: ["s3", "s2"] } },
        });
        expect(landNewShapes(first, A, "d1", false, { added: ["s3"] })).toEqual({
            [A]: { d1: { added: ["s1", "s3"], changed: [] } },
        });
        // inside one landing too
        expect(landNewShapes({}, A, "d1", false, { added: ["s1"], changed: ["s1", "s2"] })).toEqual({
            [A]: { d1: { added: ["s1"], changed: ["s2"] } },
        });
    });

    it("stores a new drawing as fresh, with no shapes to mark", () => {
        expect(landNewShapes({}, A, "d1", true, { added: ["s1", "s2"], changed: [] })).toEqual({ [A]: { d1: FRESH } });
    });

    it("leaves a fresh drawing fresh when an edit lands on it before it is read", () => {
        const fresh = landNewShapes({}, A, "d1", true, {});
        expect(landNewShapes(fresh, A, "d1", false, { added: ["s9"], changed: ["s8"] })).toBe(fresh);
        expect(landNewShapes(fresh, A, "d1", false, { added: ["s9"] }, { s1: "s2" })).toBe(fresh);
        expect(landNewShapes(fresh, A, "d1", true, {})).toBe(fresh);
    });

    it("lets a new drawing replace what an earlier drawing of that id left waiting", () => {
        const waiting = landNewShapes({}, A, "d1", false, { added: ["s1"] });
        expect(landNewShapes(waiting, A, "d1", true, {})).toEqual({ [A]: { d1: FRESH } });
    });

    it("stores nothing for a landing that marks nothing, and leaves an existing entry as it was", () => {
        const empty: BoardNewShapes = {};
        expect(landNewShapes(empty, A, "d1", false, {})).toBe(empty);
        expect(landNewShapes(empty, A, "d1", false, { added: [], changed: [] })).toBe(empty);
        const state = landNewShapes({}, A, "d1", false, { added: ["s1"] });
        expect(landNewShapes(state, A, "d1", false, {})).toBe(state);
    });

    it("returns the same state when the landing only marks what already waits", () => {
        const state = landNewShapes({}, A, "d1", false, { added: ["s1"], changed: ["s2"] });
        expect(landNewShapes(state, A, "d1", false, { added: ["s1"], changed: ["s2"] })).toBe(state);
        expect(landNewShapes(state, A, "d1", false, { changed: ["s1"] })).toBe(state);
    });

    it("carries a waiting New and a waiting Changed over to the ids that replaced them, before the landing's own marks merge in", () => {
        const waiting: BoardNewShapes = {
            [A]: { d1: { added: ["n1", "n2", "n3"], changed: ["c1", "c2"] }, d2: { added: ["n1"], changed: [] } },
        };
        // a redraw: n1 and c1 matched a replaced shape and are redrawn as r1 and r2; nothing marks them again
        expect(
            landNewShapes(waiting, A, "d1", false, { added: ["fresh1"], changed: [] }, { n1: "r1", c1: "r2" })
        ).toEqual({
            [A]: {
                d1: { added: ["r1", "n2", "n3", "fresh1"], changed: ["r2", "c2"] },
                d2: { added: ["n1"], changed: [] },
            },
        });
    });

    it("carries the waiting ids over even when the redraw marks nothing itself", () => {
        const waiting = landNewShapes({}, A, "d1", false, { added: ["n1"], changed: ["c1"] });
        expect(landNewShapes(waiting, A, "d1", false, {}, { n1: "r1", c1: "r2" })).toEqual({
            [A]: { d1: { added: ["r1"], changed: ["r2"] } },
        });
    });

    it("keeps one entry for ids that rename to the same one, New winning", () => {
        const waiting = landNewShapes({}, A, "d1", false, { added: ["n1"], changed: ["c1", "c2"] });
        expect(landNewShapes(waiting, A, "d1", false, {}, { n1: "r1", c1: "r1", c2: "r2" })).toEqual({
            [A]: { d1: { added: ["r1"], changed: ["r2"] } },
        });
    });

    it("renames the waiting ids only, never the landing's own marks", () => {
        // the waiting n1 becomes r1; the landing's own n1x and n1 are ids as they are, though both are keys of the rename
        const waiting = landNewShapes({}, A, "d1", false, { added: ["n1"] });
        expect(
            landNewShapes(waiting, A, "d1", false, { added: ["n1x"], changed: ["n1"] }, { n1: "r1", n1x: "r9" })
        ).toEqual({
            [A]: { d1: { added: ["r1", "n1x"], changed: ["n1"] } },
        });
    });

    it("renames only what waits: a rename with nothing waiting or nothing matching changes nothing", () => {
        const empty: BoardNewShapes = {};
        expect(landNewShapes(empty, A, "d1", false, {}, { n1: "r1" })).toBe(empty);
        expect(landNewShapes(empty, A, "d1", false, { added: ["s1"] }, { n1: "r1" })).toEqual({
            [A]: { d1: { added: ["s1"], changed: [] } },
        });
        const state = landNewShapes({}, A, "d1", false, { added: ["n1"] });
        expect(landNewShapes(state, A, "d1", false, {}, { other: "r1" })).toBe(state);
        // an id that is also a property of Object is not renamed through the prototype
        const odd = landNewShapes({}, A, "d1", false, { added: ["constructor"] });
        expect(landNewShapes(odd, A, "d1", false, {}, {})).toBe(odd);
    });
});

describe("readNewShapes", () => {
    it("drops a fresh drawing's entry: it has nothing to mark", () => {
        expect(readNewShapes({ [A]: { d1: FRESH, d2: { added: ["s1"], changed: [] } } }, A, "d1")).toEqual({
            [A]: { d2: { added: ["s1"], changed: [] } },
        });
    });

    it("drops the board's key once a fresh drawing was its only one", () => {
        expect(readNewShapes({ [A]: { d1: FRESH }, [B]: { d1: FRESH } }, A, "d1")).toEqual({ [B]: { d1: FRESH } });
    });

    it("keeps an entry with shapes waiting, and returns the same state", () => {
        const state: BoardNewShapes = { [A]: { d1: { added: ["s1"], changed: [] } } };
        expect(readNewShapes(state, A, "d1")).toBe(state);
    });

    it("returns the same state for no drawing in view, another drawing, or a board with no entry", () => {
        const state: BoardNewShapes = { [A]: { d1: FRESH } };
        expect(readNewShapes(state, A, null)).toBe(state);
        expect(readNewShapes(state, A, "d2")).toBe(state);
        expect(readNewShapes(state, B, "d1")).toBe(state);
    });
});

describe("takeNewShapes", () => {
    it("returns the drawing's shapes and removes the entry", () => {
        const state: BoardNewShapes = {
            [A]: { d1: { added: ["s1"], changed: ["s2"] }, d2: { added: ["s3"], changed: [] } },
        };
        expect(takeNewShapes(state, A, "d1")).toEqual({
            state: { [A]: { d2: { added: ["s3"], changed: [] } } },
            shapes: { added: ["s1"], changed: ["s2"] },
        });
    });

    it("removes the board's key with its last drawing", () => {
        const taken = takeNewShapes({ [A]: { d1: { added: ["s1"], changed: [] } }, [B]: { d1: FRESH } }, A, "d1");
        expect(taken.state).toEqual({ [B]: { d1: FRESH } });
        expect(taken.shapes).toEqual({ added: ["s1"], changed: [] });
    });

    it("hands back a fresh entry as it is, for the caller to show nothing", () => {
        expect(takeNewShapes({ [A]: { d1: FRESH } }, A, "d1")).toEqual({ state: {}, shapes: FRESH });
    });

    it("returns null and the same state for a drawing with no entry", () => {
        const state: BoardNewShapes = { [A]: { d1: FRESH } };
        expect(takeNewShapes(state, A, "d2")).toEqual({ state, shapes: null });
        expect(takeNewShapes(state, A, "d2").state).toBe(state);
        expect(takeNewShapes(state, B, "d1").state).toBe(state);
        expect(takeNewShapes(state, B, "d1").shapes).toBeNull();
    });
});

describe("hasNewShapes", () => {
    it("is true for a drawing with shapes waiting, not for a fresh one or one with no entry", () => {
        const state: BoardNewShapes = {
            [A]: { d1: { added: ["s1"], changed: [] }, d2: FRESH, d3: { added: [], changed: ["s2"] } },
        };
        expect(hasNewShapes(state, A, "d1")).toBe(true);
        expect(hasNewShapes(state, A, "d3")).toBe(true);
        expect(hasNewShapes(state, A, "d2")).toBe(false);
        expect(hasNewShapes(state, A, "d9")).toBe(false);
        expect(hasNewShapes(state, B, "d1")).toBe(false);
    });
});

describe("keepLiveNewShapes", () => {
    it("drops the drawings no longer on the board", () => {
        const state: BoardNewShapes = {
            [A]: { d1: FRESH, gone: { added: ["s1"], changed: [] }, d3: { added: [], changed: ["s2"] } },
            [B]: { gone: FRESH },
        };
        expect(keepLiveNewShapes(state, A, ["d1", "d2", "d3"])).toEqual({
            [A]: { d1: FRESH, d3: { added: [], changed: ["s2"] } },
            [B]: { gone: FRESH },
        });
    });

    it("removes the board's key when no drawing is left", () => {
        expect(keepLiveNewShapes({ [A]: { gone: FRESH }, [B]: { d1: FRESH } }, A, ["d1"])).toEqual({
            [B]: { d1: FRESH },
        });
    });

    it("returns the same state when every drawing is still there, or the board has no entry", () => {
        const state: BoardNewShapes = { [A]: { d1: FRESH } };
        expect(keepLiveNewShapes(state, A, ["d1", "d2"])).toBe(state);
        expect(keepLiveNewShapes(state, B, [])).toBe(state);
    });
});

describe("clearNewShapes", () => {
    it("drops the drawings named (an undo) and keeps the rest", () => {
        const state: BoardNewShapes = {
            [A]: { d1: FRESH, d2: { added: ["s1"], changed: [] }, d3: { added: [], changed: ["s2"] } },
        };
        expect(clearNewShapes(state, A, ["d2", "d3"])).toEqual({ [A]: { d1: FRESH } });
    });

    it("removes the board's key when no drawing is left", () => {
        expect(clearNewShapes({ [A]: { d1: FRESH }, [B]: { d1: FRESH } }, A, ["d1"])).toEqual({ [B]: { d1: FRESH } });
    });

    it("returns the same state when it names nothing that had an entry", () => {
        const state: BoardNewShapes = { [A]: { d1: FRESH } };
        expect(clearNewShapes(state, A, ["d2"])).toBe(state);
        expect(clearNewShapes(state, A, [null, undefined])).toBe(state);
        expect(clearNewShapes(state, A, [])).toBe(state);
        expect(clearNewShapes(state, B, ["d1"])).toBe(state);
    });
});

describe("dropBoardNewShapes", () => {
    it("drops a deleted board's whole entry", () => {
        expect(dropBoardNewShapes({ [A]: { d1: FRESH, d2: FRESH }, [B]: { d3: FRESH } }, A)).toEqual({
            [B]: { d3: FRESH },
        });
    });

    it("returns the same state for a board with no entry", () => {
        const state: BoardNewShapes = { [B]: { d3: FRESH } };
        expect(dropBoardNewShapes(state, A)).toBe(state);
    });
});

describe("parseBoardNewShapes", () => {
    it("keeps well-formed entries: shapes waiting, and fresh drawings", () => {
        expect(
            parseBoardNewShapes({
                [A]: { d1: { added: ["s1"], changed: ["s2"] }, d2: { fresh: true, added: [], changed: [] } },
            })
        ).toEqual({ [A]: { d1: { added: ["s1"], changed: ["s2"] }, d2: FRESH } });
    });

    it("reads anything but an object of boards as nothing", () => {
        expect(parseBoardNewShapes(null)).toEqual({});
        expect(parseBoardNewShapes(undefined)).toEqual({});
        expect(parseBoardNewShapes([{ d1: FRESH }])).toEqual({});
        expect(parseBoardNewShapes("x")).toEqual({});
        expect(parseBoardNewShapes(3)).toEqual({});
    });

    it("drops a board or a drawing that is not an object", () => {
        expect(parseBoardNewShapes({ [A]: [FRESH], [B]: "d1" })).toEqual({});
        expect(parseBoardNewShapes({ [A]: { d1: ["s1"], d2: "s1", d3: null, d4: FRESH } })).toEqual({
            [A]: { d4: FRESH },
        });
    });

    it("drops ids that are not strings or are empty, and repeated ones", () => {
        expect(
            parseBoardNewShapes({ [A]: { d1: { added: ["s1", 3, "", "s1", null, "s2"], changed: [{}, "s3"] } } })
        ).toEqual({
            [A]: { d1: { added: ["s1", "s2"], changed: ["s3"] } },
        });
    });

    it("drops a list that is not an array, and an entry left with nothing to mark", () => {
        expect(parseBoardNewShapes({ [A]: { d1: { added: "s1", changed: ["s2"] } } })).toEqual({
            [A]: { d1: { added: [], changed: ["s2"] } },
        });
        expect(
            parseBoardNewShapes({ [A]: { d1: { added: "s1" }, d2: { added: [3, ""], changed: [] }, d3: {} } })
        ).toEqual({});
    });

    it("keeps fresh only when it is true", () => {
        const parsed = parseBoardNewShapes({
            [A]: {
                d1: { fresh: false, added: ["s1"], changed: [] },
                d2: { fresh: "true", added: ["s2"], changed: [] },
                d3: { fresh: 1, added: [], changed: [] },
                d4: { fresh: true, added: [], changed: [] },
            },
        });
        expect(parsed).toEqual({
            [A]: { d1: { added: ["s1"], changed: [] }, d2: { added: ["s2"], changed: [] }, d4: FRESH },
        });
        expect(Object.keys(parsed[A].d1)).not.toContain("fresh");
        expect(Object.keys(parsed[A].d2)).not.toContain("fresh");
    });

    it("keeps a fresh drawing with no shapes, whatever its entry listed", () => {
        expect(parseBoardNewShapes({ [A]: { d1: { fresh: true, added: ["s1"], changed: ["s2"] } } })).toEqual({
            [A]: { d1: FRESH },
        });
    });

    it("keeps a shape in New only when its entry lists it as both", () => {
        expect(parseBoardNewShapes({ [A]: { d1: { added: ["s1"], changed: ["s1", "s2"] } } })).toEqual({
            [A]: { d1: { added: ["s1"], changed: ["s2"] } },
        });
    });

    it("drops a board left with no drawing", () => {
        expect(parseBoardNewShapes({ [A]: {}, [B]: { d1: FRESH } })).toEqual({ [B]: { d1: FRESH } });
    });
});

describe("loadBoardNewShapes and saveBoardNewShapes", () => {
    it("loads nothing from an empty or missing storage", () => {
        expect(loadBoardNewShapes({ getItem: () => null }, "k")).toEqual({});
        expect(loadBoardNewShapes(undefined, "k")).toEqual({});
    });

    it("loads nothing from broken JSON or a storage that throws, and says so", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(loadBoardNewShapes({ getItem: () => "{not json" }, "k")).toEqual({});
        expect(
            loadBoardNewShapes(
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
        const state: BoardNewShapes = { [A]: { d1: { added: ["s1"], changed: ["s2"] }, d2: FRESH } };
        saveBoardNewShapes(storage, "k", state);
        expect(loadBoardNewShapes(storage, "k")).toEqual(state);
    });

    it("survives a storage that throws on the write, and says so", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const storage = {
            setItem: () => {
                throw new Error("full");
            },
        };
        expect(() => saveBoardNewShapes(storage, "k", { [A]: { d1: FRESH } })).not.toThrow();
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });
});

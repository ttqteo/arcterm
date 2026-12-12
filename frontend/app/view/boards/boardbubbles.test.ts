import { describe, expect, it } from "vitest";
import type { GridState, ProjectGrids } from "../agents/agentgrid";
import {
    aloneOnDoubleClick,
    aloneUnlessInFront,
    attachBubble,
    boardOfBubble,
    boardReader,
    canBeBubble,
    detachBubble,
    liveBubbles,
    migrateBoardSplits,
    panelBoard,
    parseBubbles,
    pruneBubbles,
    stageOnScreen,
    standsInFor,
    type BubbleTab,
    type Bubbles,
} from "./boardbubbles";

const B1 = "arcterm/b1";
const B2 = "arcterm/b2";

// a live Claude agent of arcterm unless told otherwise
const tab = (id: string, over: Partial<BubbleTab> = {}): BubbleTab => ({
    id,
    blockId: `blk-${id}`,
    agent: "claude",
    project: "arcterm",
    ...over,
});

const g = (ids: string[], focused: string | null = ids[0] ?? null): GridState => ({ ids, focused });
const pg = (project: string | null, grids: Record<string, GridState>): ProjectGrids => ({ project, grids });

describe("parseBubbles", () => {
    it("reads what is stored back, and repairs anything else", () => {
        expect(parseBubbles({ [B1]: ["a", "b"] })).toEqual({ [B1]: ["a", "b"] });
        expect(parseBubbles(undefined)).toEqual({});
        expect(parseBubbles("x")).toEqual({});
        expect(parseBubbles([["a"]])).toEqual({});
        expect(parseBubbles({ [B1]: "a", [B2]: ["a", 3, "", "b", "a"] })).toEqual({ [B2]: ["a", "b"] });
    });

    it("keeps an agent on the first board that names it", () => {
        expect(parseBubbles({ [B1]: ["a", "b"], [B2]: ["b", "c"] })).toEqual({ [B1]: ["a", "b"], [B2]: ["c"] });
    });

    it("drops a board with no bubble left", () => {
        expect(parseBubbles({ [B1]: [], "": ["a"] })).toEqual({});
    });
});

describe("attachBubble", () => {
    it("adds an agent to a board, last", () => {
        expect(attachBubble({ [B1]: ["a"] }, B1, "b")).toEqual({ [B1]: ["a", "b"] });
        expect(attachBubble({}, B1, "a")).toEqual({ [B1]: ["a"] });
    });

    it("moves an agent from the board it was on", () => {
        expect(attachBubble({ [B1]: ["a", "b"] }, B2, "a")).toEqual({ [B1]: ["b"], [B2]: ["a"] });
    });

    it("drops the board it left when that was its only bubble", () => {
        expect(attachBubble({ [B1]: ["a"] }, B2, "a")).toEqual({ [B2]: ["a"] });
    });

    it("moves an agent already on the board to last", () => {
        expect(attachBubble({ [B1]: ["a", "b", "c"] }, B1, "a")).toEqual({ [B1]: ["b", "c", "a"] });
    });

    it("does not change its input", () => {
        const before: Bubbles = { [B1]: ["a", "b"] };
        attachBubble(before, B2, "a");
        expect(before).toEqual({ [B1]: ["a", "b"] });
    });
});

describe("detachBubble and boardOfBubble", () => {
    it("takes an agent off whichever board holds it", () => {
        expect(detachBubble({ [B1]: ["a", "b"], [B2]: ["c"] }, "b")).toEqual({ [B1]: ["a"], [B2]: ["c"] });
        expect(detachBubble({ [B1]: ["a"] }, "a")).toEqual({});
    });

    it("hands back the same object when the agent is no bubble", () => {
        const b: Bubbles = { [B1]: ["a"] };
        expect(detachBubble(b, "z")).toBe(b);
    });

    it("names the board an agent is a bubble of", () => {
        const b: Bubbles = { [B1]: ["a"], [B2]: ["b"] };
        expect(boardOfBubble(b, "b")).toBe(B2);
        expect(boardOfBubble(b, "z")).toBeUndefined();
    });
});

describe("aloneOnDoubleClick", () => {
    const b: Bubbles = { [B1]: ["a", "b"], [B2]: ["c"] };

    it("shows a bubble of the board in front alone", () => {
        expect(aloneOnDoubleClick(b, "a", B1)).toBe("a");
    });

    it("leaves a bubble already shown alone as it is, never back over its board", () => {
        expect(aloneOnDoubleClick(b, "a", null)).toBeUndefined();
        expect(aloneOnDoubleClick(b, "c", null)).toBeUndefined();
    });

    it("changes nothing for a bubble of another board, or an agent that is no bubble", () => {
        expect(aloneOnDoubleClick(b, "c", B1)).toBeUndefined();
        expect(aloneOnDoubleClick(b, "z", B1)).toBeUndefined();
    });
});

describe("aloneUnlessInFront", () => {
    const b: Bubbles = { [B1]: ["a", "b"], [B2]: ["c"] };

    it("shows a bubble alone when no board is in front", () => {
        expect(aloneUnlessInFront(b, "a", null)).toBe("a");
    });

    it("shows a bubble alone when another board is in front", () => {
        expect(aloneUnlessInFront(b, "c", B1)).toBe("c");
    });

    it("keeps a bubble of the board in front its bubble", () => {
        expect(aloneUnlessInFront(b, "b", B1)).toBeNull();
    });

    it("marks no agent that is no bubble", () => {
        expect(aloneUnlessInFront(b, "z", null)).toBeNull();
    });
});

describe("liveBubbles", () => {
    const b: Bubbles = { [B1]: ["a", "t", "bg", "gone", "noterm", "c"] };
    const roster = [
        tab("a"),
        tab("t", { kind: "terminal" }),
        tab("bg", { kind: "background" }),
        tab("noterm", { blockId: undefined }),
        tab("c", { kind: "agent", agent: "codex" }),
    ];

    it("lists a board's bubbles in attach order", () => {
        expect(liveBubbles({ [B1]: ["c", "a"] }, B1, roster)).toEqual(["c", "a"]);
    });

    it("skips terminals, background agents, tabs with no terminal and ids not in the roster", () => {
        expect(liveBubbles(b, B1, roster)).toEqual(["a", "c"]);
    });

    it("is empty for a board with no bubbles", () => {
        expect(liveBubbles(b, B2, roster)).toEqual([]);
    });
});

describe("pruneBubbles", () => {
    it("drops ids that left the roster or are no agent, keeping a tab with no terminal yet", () => {
        const roster = [tab("a"), tab("pending", { blockId: undefined }), tab("t", { kind: "terminal" })];
        const b: Bubbles = { [B1]: ["a", "gone", "t"], [B2]: ["pending", "gone"] };
        expect(pruneBubbles(b, roster)).toEqual({ [B1]: ["a"], [B2]: ["pending"] });
    });

    it("drops a board whose bubbles all left", () => {
        expect(pruneBubbles({ [B1]: ["gone"] }, [tab("a")])).toEqual({});
    });

    it("hands back the same object when nothing changes", () => {
        const b: Bubbles = { [B1]: ["a"] };
        expect(pruneBubbles(b, [tab("a")])).toBe(b);
    });

    it("keeps a sleeping agent", () => {
        const b: Bubbles = { [B1]: ["a"] };
        expect(pruneBubbles(b, [tab("a", { sleeping: { since: 1 } })])).toBe(b);
    });
});

describe("canBeBubble", () => {
    it("accepts a live agent of the board's project", () => {
        expect(canBeBubble(tab("a"), "arcterm")).toBe(true);
        expect(canBeBubble(tab("a", { kind: "agent", agent: "codex" }), "arcterm")).toBe(true);
    });

    it("refuses another project's agent", () => {
        expect(canBeBubble(tab("a", { project: "other" }), "arcterm")).toBe(false);
        expect(canBeBubble(tab("a", { project: undefined }), "arcterm")).toBe(false);
    });

    it("reads a project from the transcript path as the sidebar does", () => {
        const path = "/home/u/.claude/projects/-home-u-arcterm/s.jsonl";
        expect(canBeBubble(tab("a", { project: undefined, transcriptPath: path }), "arcterm")).toBe(true);
        expect(canBeBubble(tab("a", { project: undefined, transcriptPath: path }), "other")).toBe(false);
    });

    it("refuses a terminal, a background agent, a tab with no terminal and no tab at all", () => {
        expect(canBeBubble(tab("t", { kind: "terminal" }), "arcterm")).toBe(false);
        expect(canBeBubble(tab("bg", { kind: "background" }), "arcterm")).toBe(false);
        expect(canBeBubble(tab("a", { blockId: undefined }), "arcterm")).toBe(false);
        expect(canBeBubble(undefined, "arcterm")).toBe(false);
    });

    it("lets a sleeping agent be a bubble", () => {
        expect(canBeBubble(tab("a", { sleeping: { since: 1 } }), "arcterm")).toBe(true);
    });
});

describe("boardReader", () => {
    it("is the last attached live, awake Claude bubble", () => {
        const roster = [tab("a"), tab("b"), tab("c")];
        expect(boardReader({ [B1]: ["a", "b", "c"] }, B1, roster)).toBe("c");
    });

    it("skips Codex and Pi bubbles", () => {
        const roster = [tab("a"), tab("b", { agent: "codex" }), tab("c", { agent: "pi" })];
        expect(boardReader({ [B1]: ["a", "b", "c"] }, B1, roster)).toBe("a");
    });

    it("skips a sleeping bubble and one that is not live", () => {
        const roster = [tab("a"), tab("b", { sleeping: { since: 1 } }), tab("c", { blockId: undefined })];
        expect(boardReader({ [B1]: ["a", "b", "c", "gone"] }, B1, roster)).toBe("a");
    });

    it("is undefined with none", () => {
        expect(boardReader({ [B1]: ["b"] }, B1, [tab("b", { agent: "codex" })])).toBeUndefined();
        expect(boardReader({}, B1, [tab("a")])).toBeUndefined();
        expect(boardReader({ [B2]: ["a"] }, B1, [tab("a")])).toBeUndefined();
    });
});

describe("stageOnScreen", () => {
    const roster = [tab("a"), tab("b"), tab("c")];
    const open = new Set([B1, B2]);
    const input = (over: Partial<Parameters<typeof stageOnScreen>[0]> = {}) => ({
        focusId: "a" as string | undefined,
        bubbles: {} as Bubbles,
        stage: null,
        openBoards: open,
        roster,
        ...over,
    });

    it("shows nothing for an agent that is no bubble and no stage", () => {
        expect(stageOnScreen(input())).toBeNull();
    });

    it("shows an explicit stage while the focus is its holder", () => {
        expect(stageOnScreen(input({ stage: { board: B1, holder: "a" } }))).toBe(B1);
    });

    it("shows an explicit stage while the focus is one of its live bubbles", () => {
        const bubbles = { [B1]: ["b"] };
        expect(stageOnScreen(input({ focusId: "b", bubbles, stage: { board: B1, holder: "a" } }))).toBe(B1);
    });

    it("stops showing the stage once the focus moves to another agent", () => {
        const bubbles = { [B1]: ["b"] };
        expect(stageOnScreen(input({ focusId: "c", bubbles, stage: { board: B1, holder: "a" } }))).toBeNull();
    });

    it("shows a stage with no holder while nothing is focused", () => {
        expect(stageOnScreen(input({ focusId: undefined, stage: { board: B1, holder: undefined } }))).toBe(B1);
        expect(stageOnScreen(input({ focusId: "a", stage: { board: B1, holder: undefined } }))).toBeNull();
    });

    it("shows the board of the live bubble in focus, with no stage set", () => {
        expect(stageOnScreen(input({ focusId: "b", bubbles: { [B2]: ["a", "b"] } }))).toBe(B2);
    });

    it("shows no board while the focus is the bubble the tree showed alone", () => {
        const bubbles = { [B1]: ["b"] };
        expect(stageOnScreen(input({ focusId: "b", bubbles, alone: "b" }))).toBeNull();
        expect(
            stageOnScreen(input({ focusId: "b", bubbles, stage: { board: B1, holder: "b" }, alone: "b" }))
        ).toBeNull();
        // another agent alone changes nothing for this one
        expect(stageOnScreen(input({ focusId: "b", bubbles, alone: "c" }))).toBe(B1);
    });

    it("never shows a board that is not open", () => {
        const closed = new Set([B2]);
        expect(stageOnScreen(input({ focusId: "b", bubbles: { [B1]: ["b"] }, openBoards: closed }))).toBeNull();
        expect(stageOnScreen(input({ stage: { board: B1, holder: "a" }, openBoards: closed }))).toBeNull();
    });

    it("does not show a board for a bubble that is no longer live", () => {
        expect(stageOnScreen(input({ focusId: "gone", bubbles: { [B1]: ["gone"] } }))).toBeNull();
        expect(
            stageOnScreen(input({ focusId: "t", bubbles: { [B1]: ["t"] }, roster: [tab("t", { kind: "terminal" })] }))
        ).toBeNull();
    });

    it("lets the stage win over the focused bubble's own board, then falls back to it", () => {
        const bubbles = { [B2]: ["a"] };
        expect(stageOnScreen(input({ bubbles, stage: { board: B1, holder: "a" } }))).toBe(B1);
        expect(stageOnScreen(input({ bubbles, stage: { board: B1, holder: "c" } }))).toBe(B2);
    });
});

describe("standsInFor", () => {
    const roster = [tab("a"), tab("b")];
    const stage = { board: B1, holder: "a" };

    it("is true for the holder of the board in front that is no bubble of it", () => {
        expect(standsInFor(stage, B1, "a", {}, roster)).toBe(true);
    });

    it("is false for a holder that is a live bubble of the board: it shows over it", () => {
        expect(standsInFor(stage, B1, "a", { [B1]: ["a"] }, roster)).toBe(false);
    });

    it("is false for another agent, with no stage, or while the stage's board is not in front", () => {
        expect(standsInFor(stage, B1, "b", {}, roster)).toBe(false);
        expect(standsInFor(stage, B1, undefined, {}, roster)).toBe(false);
        expect(standsInFor(null, B1, "a", {}, roster)).toBe(false);
        expect(standsInFor(stage, null, "a", {}, roster)).toBe(false);
        expect(standsInFor(stage, B2, "a", {}, roster)).toBe(false);
    });
});

describe("migrateBoardSplits", () => {
    it("turns a split with a board into its focused tab alone, the other cells becoming the board's bubbles", () => {
        const grids = pg("arcterm", { arcterm: g(["a", "board:arcterm/b", "c"], "a") });
        const out = migrateBoardSplits(grids, {});
        expect(out.changed).toBe(true);
        expect(out.grids).toEqual(pg("arcterm", { arcterm: g(["a"], "a") }));
        expect(out.bubbles).toEqual({ "arcterm/b": ["a", "c"] });
    });

    it("keeps the focused tab when it is not the first", () => {
        const grids = pg("arcterm", { arcterm: g(["a", "board:arcterm/b", "c"], "c") });
        const out = migrateBoardSplits(grids, {});
        expect(out.grids.grids.arcterm).toEqual(g(["c"], "c"));
        expect(out.bubbles).toEqual({ "arcterm/b": ["a", "c"] });
    });

    it("adds to the bubbles the board already had", () => {
        const grids = pg("arcterm", { arcterm: g(["a", "board:arcterm/b"], "a") });
        expect(migrateBoardSplits(grids, { "arcterm/b": ["x"] }).bubbles).toEqual({ "arcterm/b": ["x", "a"] });
    });

    it("attaches terminals too, as the seeded prune drops them", () => {
        const grids = pg("arcterm", { arcterm: g(["a", "term", "board:arcterm/b"], "a") });
        expect(migrateBoardSplits(grids, {}).bubbles).toEqual({ "arcterm/b": ["a", "term"] });
    });

    it("migrates each project's grid on its own, and leaves the shown project alone", () => {
        const grids = pg("arcterm", {
            arcterm: g(["a", "board:arcterm/b"], "a"),
            other: g(["x", "y"], "y"),
            third: g(["board:third/t", "z", "w"], "w"),
        });
        const out = migrateBoardSplits(grids, {});
        expect(out.grids.project).toBe("arcterm");
        expect(out.grids.grids).toEqual({ arcterm: g(["a"], "a"), other: g(["x", "y"], "y"), third: g(["w"], "w") });
        expect(out.bubbles).toEqual({ "arcterm/b": ["a"], "third/t": ["z", "w"] });
    });

    it("gives the first board of a grid the agents, and the others none", () => {
        const grids = pg("arcterm", { arcterm: g(["a", "board:arcterm/b1", "board:arcterm/b2", "c"], "a") });
        const out = migrateBoardSplits(grids, {});
        expect(out.grids.grids.arcterm).toEqual(g(["a"], "a"));
        expect(out.bubbles).toEqual({ "arcterm/b1": ["a", "c"] });
    });

    it("falls back to the first tab when the saved focus is a board cell", () => {
        const grids = pg("arcterm", { arcterm: g(["board:arcterm/b", "a", "c"], "board:arcterm/b") });
        const out = migrateBoardSplits(grids, {});
        expect(out.grids.grids.arcterm).toEqual(g(["a"], "a"));
    });

    it("drops a grid that holds no tab at all", () => {
        const out = migrateBoardSplits(pg("arcterm", { arcterm: g(["board:arcterm/b"]) }), {});
        expect(out.changed).toBe(true);
        expect(out.grids.grids).toEqual({});
        expect(out.bubbles).toEqual({});
    });

    it("leaves a grid without a board cell untouched", () => {
        const grids = pg("arcterm", { arcterm: g(["a", "c"], "c") });
        const bubbles: Bubbles = { "arcterm/b": ["x"] };
        const out = migrateBoardSplits(grids, bubbles);
        expect(out.changed).toBe(false);
        expect(out.grids).toBe(grids);
        expect(out.bubbles).toBe(bubbles);
    });

    it("leaves a cell saved before boards were cells of their own to the reconcile", () => {
        const grids = pg("arcterm", { arcterm: g(["a", "board:a1b2c3", "c"], "a") });
        const out = migrateBoardSplits(grids, {});
        expect(out.changed).toBe(false);
        expect(out.grids).toBe(grids);
    });

    it("is idempotent", () => {
        const once = migrateBoardSplits(pg("arcterm", { arcterm: g(["a", "board:arcterm/b", "c"], "a") }), {});
        const twice = migrateBoardSplits(once.grids, once.bubbles);
        expect(twice.changed).toBe(false);
        expect(twice.grids).toBe(once.grids);
        expect(twice.bubbles).toBe(once.bubbles);
    });
});

describe("panelBoard", () => {
    it("gives the panel to the board in front while the focus is on none of its live bubbles", () => {
        // a board opened on its own: the focus is still on the agent that held it
        expect(panelBoard("p/b1", "holder", [])).toBe("p/b1");
        expect(panelBoard("p/b1", "holder", ["bubble"])).toBe("p/b1");
        // a plain terminal held the focus, or nothing did
        expect(panelBoard("p/b1", undefined, ["bubble"])).toBe("p/b1");
    });

    it("leaves the panel to a bubble in focus, and to the focused agent with no board in front", () => {
        expect(panelBoard("p/b1", "bubble", ["bubble"])).toBeNull();
        expect(panelBoard(null, "holder", [])).toBeNull();
    });
});

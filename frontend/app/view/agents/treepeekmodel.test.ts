// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { ALL_PROJECTS, HOME_PROJECT, type ProjectTreeRow } from "./agentsidebarmodel";
import type { AgentVM } from "./agentsviewmodel";
import { buildAgentTree } from "./agenttreemodel";
import { sidebarRows } from "./flatlist";
import { peekFolds, peekGroups, peekShown, peekStripItems, TERMINALS_GROUP } from "./treepeekmodel";

function vm(id: string, over: Partial<AgentVM> = {}): AgentVM {
    return { id, name: `name ${id}`, task: "", state: "idle", ...over };
}

function group(project: string): ProjectTreeRow {
    return { kind: "group", project, agents: 0, terminals: 0, services: 0, attn: 0, running: 0, open: true };
}

function parent(agent: AgentVM, project: string): ProjectTreeRow {
    return { kind: "parent", agent, project } as ProjectTreeRow;
}

function terminal(t: AgentVM, project: string): ProjectTreeRow {
    return { kind: "terminal", project, terminal: t };
}

const byIdOf = (vms: AgentVM[]) => new Map(vms.map((v) => [v.id, v]));
const nameOf = (v: AgentVM) => v.name;

describe("peekGroups", () => {
    it("groups rows by project folder in the tree's order, with their state", () => {
        const a = vm("a", { state: "working" });
        const b = vm("b", { state: "asking" });
        const c = vm("c", { sleeping: { since: 1, freedBytes: 0 } });
        const t = vm("t", { kind: "terminal", running: true });
        const rows = [
            group("arcterm"),
            parent(a, "arcterm"),
            group("thesis"),
            parent(b, "thesis"),
            parent(c, "thesis"),
            { kind: "divider", project: "thesis" } as ProjectTreeRow,
            terminal(t, "thesis"),
        ];
        expect(peekGroups(rows, byIdOf([a, b, c, t]), nameOf)).toEqual([
            {
                project: "arcterm",
                label: "arcterm",
                rows: [{ id: "a", name: "name a", dot: "working", terminal: false, digit: 1 }],
            },
            {
                project: "thesis",
                label: "thesis",
                rows: [
                    { id: "b", name: "name b", dot: "asking", terminal: false, digit: 2 },
                    { id: "c", name: "name c", dot: "idle", terminal: false, digit: 3 },
                    { id: "t", name: "name t", dot: "working", terminal: true, digit: 4 },
                ],
            },
        ]);
    });

    it("keeps an unknown id's place in the digit count, so a digit is the Alt+N that reaches its row", () => {
        const a = vm("a");
        const rows = [
            group("p"),
            { kind: "service", project: "p", serviceId: "s", tabId: "svc" } as ProjectTreeRow,
            parent(a, "p"),
        ];
        expect(peekGroups(rows, byIdOf([a]), nameOf)[0].rows[0].digit).toBe(2);
    });

    it("numbers only the first nine and leaves out a folder with no rows", () => {
        const vms = Array.from({ length: 10 }, (_, i) => vm(`a${i}`));
        const rows = [group("folded"), group("p"), ...vms.map((v) => parent(v, "p"))];
        const groups = peekGroups(rows, byIdOf(vms), nameOf);
        expect(groups.map((g) => g.project)).toEqual(["p"]);
        expect(groups[0].rows.map((r) => r.digit)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, undefined]);
    });

    it("keeps a folded folder that holds something as a header with its count, so it does not vanish from the card", () => {
        const a = vm("a");
        const shut = (over: Partial<Extract<ProjectTreeRow, { kind: "group" }>>): ProjectTreeRow => ({
            ...(group("x") as Extract<ProjectTreeRow, { kind: "group" }>),
            open: false,
            ...over,
        });
        const rows = [
            shut({ project: "arcterm", agents: 3, terminals: 1, attn: 1 }),
            shut({ project: "empty" }),
            group("thesis"),
            parent(a, "thesis"),
        ];
        const groups = peekGroups(rows, byIdOf([a]), nameOf);
        expect(groups.map((g) => [g.project, g.folded])).toEqual([
            ["arcterm", { count: 4, attn: 1 }],
            ["thesis", undefined],
        ]);
        expect(groups[0].rows).toEqual([]);
        // the open folder's first row still reads Alt+1: a folded folder takes no digits
        expect(groups[1].rows[0].digit).toBe(1);
        // and the strip opens on that row with no gap above it
        expect(peekStripItems(groups)[0].gapBefore).toBe(false);
    });

    it("leaves out a nested run and a check session, which keep their place in the digit count", () => {
        const a = vm("a");
        const sub = vm("sub");
        const judge = vm("judge");
        const b = vm("b");
        const rows = [
            group("thesis"),
            parent(a, "thesis"),
            { kind: "check", agent: judge, project: "thesis", stageRole: "judge", state: "reading" } as ProjectTreeRow,
            { kind: "parent", agent: sub, project: "thesis", nested: true, depth: 1 } as ProjectTreeRow,
            parent(b, "thesis"),
        ];
        const groups = peekGroups(rows, byIdOf([a, sub, judge, b]), nameOf);
        expect(groups[0].rows.map((r) => [r.id, r.digit])).toEqual([
            ["a", 1],
            ["b", 4],
        ]);
    });

    it("marks an agent with unread turns, which an asking one still outranks", () => {
        const a = vm("a");
        const b = vm("b", { state: "working" });
        const c = vm("c", { state: "asking" });
        const d = vm("d", { sleeping: { since: 1, freedBytes: 0 } });
        const rows = [group("p"), parent(a, "p"), parent(b, "p"), parent(c, "p"), parent(d, "p")];
        const unread = new Map([
            ["a", 2],
            ["b", 1],
            ["c", 1],
            ["d", 3],
        ]);
        expect(peekGroups(rows, byIdOf([a, b, c, d]), nameOf, unread)[0].rows).toMatchObject([
            { id: "a", dot: "unread", unread: 2 },
            { id: "b", dot: "unread", unread: 1 },
            { id: "c", dot: "asking", unread: 1 },
            { id: "d", dot: "unread", unread: 3 },
        ]);
    });

    it("draws a sleeping agent that kept its question as asking, and one asleep without it as before", () => {
        const kept = vm("kept", { state: "asking", sleeping: { since: 1, freedBytes: 0, asking: true } });
        const plain = vm("plain", { state: "asking", sleeping: { since: 1, freedBytes: 0 } });
        const idle = vm("idle", { sleeping: { since: 1, freedBytes: 0 } });
        const rows = [group("p"), parent(kept, "p"), parent(plain, "p"), parent(idle, "p")];
        expect(peekGroups(rows, byIdOf([kept, plain, idle]), nameOf)[0].rows).toMatchObject([
            { id: "kept", dot: "asking" },
            { id: "plain", dot: "idle" },
            { id: "idle", dot: "idle" },
        ]);
    });

    it("names the no-folder group as the tree does", () => {
        const t = vm("t", { kind: "terminal" });
        expect(peekGroups([group(HOME_PROJECT), terminal(t, HOME_PROJECT)], byIdOf([t]), nameOf)[0].label).toBe(
            "No folder"
        );
    });
});

describe("peekGroups in the No grouping list", () => {
    it("flat rows peek as one group", () => {
        const a = vm("a", { project: "arcterm", state: "working" });
        const b = vm("b", { project: "thesis" });
        const c = vm("c", { project: "arcterm" });
        const agents = [a, b, c];
        const rows = sidebarRows(
            {
                tree: buildAgentTree(
                    agents,
                    agents.map((v) => v.id)
                ),
                terminals: [],
                filter: ALL_PROJECTS,
                collapsed: [],
                roots: new Map([
                    ["arcterm", "/w/arcterm"],
                    ["thesis", "/w/thesis"],
                ]),
            },
            // the hand-set order puts thesis's agent between arcterm's two
            { mode: "flat", order: ["agent:a", "agent:b", "agent:c"] }
        );
        const groups = peekGroups(rows, byIdOf(agents), nameOf);
        expect(groups).toHaveLength(1);
        expect(groups[0].project).toBe("");
        expect(groups[0].label).toBe("");
        expect(groups[0].rows.map((r) => [r.id, r.digit])).toEqual([
            ["a", 1],
            ["b", 2],
            ["c", 3],
        ]);
    });
});

describe("peekGroups with a split", () => {
    const place = { row: 1, col: 1, rowSpan: 1, colSpan: 1 };
    function splitRow(cells: AgentVM[], shown: boolean): ProjectTreeRow {
        return {
            kind: "split",
            project: "p",
            shown,
            cells: cells.map((v) => ({ id: v.id, vm: v, place, menu: "agent" as const })),
        } as ProjectTreeRow;
    }

    it("lists a split's cells together in grid order", () => {
        const a = vm("a");
        const b = vm("b", { state: "working" });
        const d = vm("d");
        const c = vm("c");
        const rows = [group("p"), parent(a, "p"), splitRow([b, d], true), parent(c, "p")];
        const split = { key: "p", shown: true };
        expect(peekGroups(rows, byIdOf([a, b, c, d]), nameOf)[0].rows).toEqual([
            { id: "a", name: "name a", dot: "idle", terminal: false, digit: 1 },
            { id: "b", name: "name b", dot: "working", terminal: false, digit: 2, split },
            { id: "d", name: "name d", dot: "idle", terminal: false, digit: 3, split },
            { id: "c", name: "name c", dot: "idle", terminal: false, digit: 4 },
        ]);
    });

    it("frames no split whose other cells the roster does not know", () => {
        const b = vm("b");
        const rows = [group("p"), splitRow([b, vm("gone")], false)];
        expect(peekGroups(rows, byIdOf([b]), nameOf)[0].rows).toEqual([
            { id: "b", name: "name b", dot: "idle", terminal: false, digit: 1 },
        ]);
    });
});

describe("peekGroups with a board", () => {
    function boardRow(project: string, name: string): ProjectTreeRow {
        return {
            kind: "board",
            project,
            boardProject: project,
            boardId: "b1",
            name,
            chatId: "chat",
            chat: "",
            activets: 1,
        } as ProjectTreeRow;
    }
    const bubble = (agent: AgentVM) =>
        ({
            kind: "parent",
            agent,
            project: "p",
            bubbleOf: { project: "p", boardId: "b1", name: "Arch" },
        }) as ProjectTreeRow;
    const nestedRow = (agent: AgentVM, depth: number) =>
        ({ kind: "parent", agent, project: "p", depth }) as ProjectTreeRow;

    it("lists a board as a row of its own, after its bubbles listed like any other agent, with no frame", () => {
        const a = vm("a");
        const b = vm("b", { state: "working" });
        const c = vm("c");
        const rows = [group("p"), parent(a, "p"), bubble(b), bubble(c), boardRow("p", "Arch")];
        expect(peekGroups(rows, byIdOf([a, b, c]), nameOf)[0].rows).toEqual([
            { id: "a", name: "name a", dot: "idle", terminal: false, digit: 1 },
            { id: "b", name: "name b", dot: "working", terminal: false, digit: 2 },
            { id: "c", name: "name c", dot: "idle", terminal: false, digit: 3 },
            {
                id: "board:p/b1",
                name: "Arch",
                dot: "idle",
                terminal: false,
                board: { key: "p/b1", project: "p", boardId: "b1", chatId: "chat" },
            },
        ]);
    });

    it("takes no digit for a board, so the agents after it keep the tree's", () => {
        const a = vm("a");
        const b = vm("b");
        const rows = [group("p"), parent(a, "p"), boardRow("p", "Arch"), parent(b, "p")];
        expect(peekGroups(rows, byIdOf([a, b]), nameOf)[0].rows.map((r) => [r.id, r.digit])).toEqual([
            ["a", 1],
            ["board:p/b1", undefined],
            ["b", 2],
        ]);
    });

    it("keeps a folder holding only a board", () => {
        const rows = [group("p"), boardRow("p", "Arch")];
        expect(peekGroups(rows, new Map(), nameOf).map((g) => g.rows.map((r) => r.id))).toEqual([["board:p/b1"]]);
    });

    it("still leaves out a run nested under an agent", () => {
        const a = vm("a");
        const run = vm("run");
        const rows = [group("p"), parent(a, "p"), nestedRow(run, 1)];
        expect(peekGroups(rows, byIdOf([a, run]), nameOf)[0].rows.map((r) => r.id)).toEqual(["a"]);
    });

    it("gives each bubble a dot of its own on the strip, and the board a mark of its own", () => {
        const rows = [group("p"), bubble(vm("b")), bubble(vm("c")), boardRow("p", "Arch")];
        const items = peekStripItems(peekGroups(rows, byIdOf([vm("b"), vm("c")]), nameOf));
        expect(items.map((i) => i.key)).toEqual(["b", "c", "board:p/b1"]);
        expect(items[2].dots).toEqual([{ id: "board:p/b1", dot: "idle", gapBefore: false, board: "p/b1" }]);
    });
});

describe("peekGroups in By work", () => {
    type Block = NonNullable<Extract<ProjectTreeRow, { kind: "divider" }>["block"]>;
    const div = (block?: Partial<Block>, blockDepth?: number): ProjectTreeRow => ({
        kind: "divider",
        project: "",
        ...(block != null ? { block: { key: "k", label: "L", count: 1, source: "effort", ...block } } : {}),
        ...(blockDepth != null ? { blockDepth } : {}),
    });

    it("opens a group per block, named as the block, with the pinned agents first and the terminals last", () => {
        const [p, a, b, c, t] = [vm("p"), vm("a"), vm("b"), vm("c"), vm("t", { kind: "terminal" })];
        const rows = [
            parent(p, "x"),
            div({ key: "effort:e1", label: "Initiative One", count: 1 }),
            parent(a, "x"),
            div({ key: "label:Docs", label: "Docs", count: 1, source: "model" }, 1),
            parent(b, "x"),
            div({ key: "*other", label: "Other", count: 1, source: "other" }),
            parent(c, "x"),
            div(),
            terminal(t, "x"),
        ];
        const groups = peekGroups(rows, byIdOf([p, a, b, c, t]), nameOf);
        expect(groups.map((g) => [g.label, g.block, g.depth, g.rows.map((r) => [r.id, r.digit])])).toEqual([
            ["", undefined, undefined, [["p", 1]]],
            ["Initiative One", "effort:e1", undefined, [["a", 2]]],
            ["Docs", "label:Docs", 1, [["b", 3]]],
            ["Other", "*other", undefined, [["c", 4]]],
            ["Terminals", TERMINALS_GROUP, undefined, [["t", 5]]],
        ]);
        // and the strip leaves a gap where each block starts
        expect(peekStripItems(groups).map((i) => i.gapBefore)).toEqual([false, true, true, true, true]);
    });

    it("keeps a folded block as a header with its count, over the rows its fold keeps", () => {
        const a = vm("a", { state: "asking" });
        const rows = [
            div({ key: "effort:e1", label: "One", count: 3, folded: true }),
            parent(a, "x"),
            div({ folded: true, key: "e2", count: 2 }),
        ];
        const groups = peekGroups(rows, byIdOf([a]), nameOf);
        expect(groups.map((g) => [g.block, g.folded, g.rows.map((r) => r.id)])).toEqual([
            ["effort:e1", { count: 3, attn: 0 }, ["a"]],
            ["e2", { count: 2, attn: 0 }, []],
        ]);
    });

    it("draws no group for another machine's block, nor for a divider inside a folder (By project)", () => {
        const [a, t] = [vm("a"), vm("t", { kind: "terminal" })];
        const rows = [
            group("p"),
            parent(a, "p"),
            div({ key: "*boards", label: "Boards", source: "boards" }),
            div(),
            terminal(t, "p"),
        ];
        expect(peekGroups(rows, byIdOf([a, t]), nameOf).map((g) => [g.project, g.rows.length])).toEqual([["p", 2]]);
        const machine = [parent(a, "x"), div({ key: "m", source: "machine" })];
        expect(peekGroups(machine, byIdOf([a]), nameOf)).toHaveLength(1);
    });
});

describe("peekFolds", () => {
    it("is a folder's and a block's header, open or folded, never the closing terminals' or an unnamed group's", () => {
        expect(peekFolds({ label: "arcterm" })).toBe(true);
        expect(peekFolds({ label: "Boards", block: "*boards" })).toBe(true);
        expect(peekFolds({ label: "Terminals", block: TERMINALS_GROUP })).toBe(false);
        expect(peekFolds({ label: "" })).toBe(false);
    });
});

describe("peekStripItems", () => {
    it("marks where a new project starts", () => {
        const groups = [
            { project: "a", label: "a", rows: [{ id: "1", name: "", dot: "idle" as const, terminal: false }] },
            {
                project: "b",
                label: "b",
                rows: [
                    { id: "2", name: "", dot: "asking" as const, terminal: false },
                    { id: "3", name: "", dot: "working" as const, terminal: false },
                ],
            },
        ];
        expect(peekStripItems(groups)).toEqual([
            { key: "1", gapBefore: false, dots: [{ id: "1", dot: "idle", gapBefore: false }] },
            { key: "2", gapBefore: true, dots: [{ id: "2", dot: "asking", gapBefore: true }] },
            { key: "3", gapBefore: false, dots: [{ id: "3", dot: "working", gapBefore: false }] },
        ]);
    });

    it("runs a split's dots together", () => {
        const split = { key: "p", shown: true };
        const groups = [
            {
                project: "p",
                label: "p",
                rows: [
                    { id: "a", name: "", dot: "idle" as const, terminal: false },
                    { id: "b", name: "", dot: "working" as const, terminal: false, split },
                    { id: "c", name: "", dot: "idle" as const, terminal: false, split },
                ],
            },
        ];
        expect(peekStripItems(groups)).toEqual([
            { key: "a", gapBefore: false, dots: [{ id: "a", dot: "idle", gapBefore: false }] },
            {
                key: "split:p:p",
                split,
                gapBefore: false,
                dots: [
                    { id: "b", dot: "working", gapBefore: false },
                    { id: "c", dot: "idle", gapBefore: false },
                ],
            },
        ]);
    });
});

describe("peekShown", () => {
    it("shows only on a folded tree, on a pause or with Alt held", () => {
        expect(peekShown({ folded: true, hoverOpen: true, altHeld: false })).toBe(true);
        expect(peekShown({ folded: true, hoverOpen: false, altHeld: true })).toBe(true);
        expect(peekShown({ folded: true, hoverOpen: false, altHeld: false })).toBe(false);
        expect(peekShown({ folded: false, hoverOpen: true, altHeld: true })).toBe(false);
    });
});

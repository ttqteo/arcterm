// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    blockDropTarget,
    BOARDS_BLOCK,
    boardsBlockKey,
    OTHER_BLOCK,
    type BlockItem,
    type BlockPlace,
    type BlockPlaces,
} from "./agentblocks";
import {
    agentsKept,
    blockRenameId,
    boardsKept,
    effortTitleMap,
    foldBlocks,
    foldedUnread,
    foldMarks,
    groupingSessions,
    handBlockAgents,
    isLabelBlock,
    isOrderedBlock,
    itemDropPlan,
    mergeTargets,
    movedByHand,
    moveMenuOf,
    newBlockId,
    renamedBlockKey,
    shownBlockKeys,
    type DraggedItem,
} from "./railblocks";
import type { DropGap } from "./treeorder";

function item(key: string, over: Partial<BlockItem> = {}): BlockItem {
    return { key, sessionId: `s-${key}`, agentIds: [key], pinned: false, ...over };
}

const hand = (block: string): BlockPlace => ({ block, by: "hand", at: 1 });
const model = (block: string): BlockPlace => ({ block, by: "model", at: 1 });

describe("effortTitleMap", () => {
    it("strips the effort: prefix from each oref", () => {
        const map = effortTitleMap([
            { oref: "effort:abc", title: "Thesis" },
            { oref: "effort:def", title: "Rail" },
        ]);
        expect(map.get("abc")).toBe("Thesis");
        expect(map.get("def")).toBe("Rail");
        expect(map.has("effort:abc")).toBe(false);
    });

    it("is empty when the Brief holds nothing yet", () => {
        expect(effortTitleMap(undefined).size).toBe(0);
        expect(effortTitleMap(null).size).toBe(0);
        expect(effortTitleMap([]).size).toBe(0);
    });
});

describe("groupingSessions", () => {
    const agents = [
        { id: "a", name: "loom", task: "Fix the race", activity: "reading agent.go" },
        { id: "b", name: "quill", task: "", activity: undefined },
        { id: "c", name: "ember", task: "Third", activity: "x" },
    ];

    it("hands over an item with no place and no initiative, with the task and the activity line", () => {
        const sessions = groupingSessions([item("a", { agentIds: ["a"] })], agents, {});
        expect(sessions).toHaveLength(1);
        expect(sessions[0].title).toBe("Fix the race");
        expect(sessions[0].activity).toBe("reading agent.go");
        expect(sessions[0].item.sessionId).toBe("s-a");
    });

    it("falls back to the row's name when the session has no task, and to an empty activity", () => {
        const [s] = groupingSessions([item("b", { agentIds: ["b"] })], agents, {});
        expect(s.title).toBe("quill");
        expect(s.activity).toBe("");
    });

    it("leaves out a session that has a place, however it got it, and one that has an initiative", () => {
        const places: BlockPlaces = { "s-a": model("label:X"), "s-b": hand("label:Y") };
        const sessions = groupingSessions(
            [
                item("a", { agentIds: ["a"] }),
                item("b", { agentIds: ["b"] }),
                item("c", { agentIds: ["c"], effortId: "e1" }),
            ],
            agents,
            places
        );
        expect(sessions).toEqual([]);
    });

    it("leaves out an item with no session id yet and one whose head agent is not on the roster", () => {
        const sessions = groupingSessions(
            [item("a", { agentIds: ["a"], sessionId: undefined }), item("z", { agentIds: ["z"] })],
            agents,
            {}
        );
        expect(sessions).toEqual([]);
    });

    it("asks about a session once when two items carry it", () => {
        const sessions = groupingSessions(
            [item("a", { agentIds: ["a"], sessionId: "s" }), item("c", { agentIds: ["c"], sessionId: "s" })],
            agents,
            {}
        );
        expect(sessions).toHaveLength(1);
        expect(sessions[0].title).toBe("Fix the race");
    });
});

describe("movedByHand", () => {
    const places: BlockPlaces = { one: hand("label:A"), two: model("label:B") };

    it("is true for a hand place, read from the transcript's session id", () => {
        expect(movedByHand(places, "/x/one.jsonl")).toBe(true);
    });

    it("is false for a model place, no place and no transcript", () => {
        expect(movedByHand(places, "/x/two.jsonl")).toBe(false);
        expect(movedByHand(places, "/x/three.jsonl")).toBe(false);
        expect(movedByHand(places, undefined)).toBe(false);
    });
});

describe("handBlockAgents", () => {
    it("lists the agents under a hand block only, up to the next divider or folder", () => {
        const rows = [
            { kind: "divider", block: { source: "hand" } },
            { kind: "parent", agent: { id: "a" } },
            { kind: "lead", agent: { id: "b" } },
            { kind: "divider", block: { source: "model" } },
            { kind: "parent", agent: { id: "c" } },
            { kind: "divider", block: { source: "hand" } },
            { kind: "parent", agent: { id: "d" } },
            { kind: "divider" },
            { kind: "parent", agent: { id: "e" } },
            { kind: "divider", block: { source: "hand" } },
            { kind: "group" },
            { kind: "parent", agent: { id: "f" } },
        ];
        expect([...handBlockAgents(rows)]).toEqual(["a", "b", "d"]);
    });
});

describe("the divider rows", () => {
    const rows = [
        { kind: "council" },
        { kind: "divider", block: { key: "effort:e1", label: "Thesis" } },
        { kind: "parent" },
        { kind: "divider", block: { key: "label:Rail", label: "Rail" } },
        { kind: "parent" },
        { kind: "divider", block: { key: BOARDS_BLOCK, label: "Boards" } },
        { kind: "board" },
        { kind: "divider", block: { key: OTHER_BLOCK, label: "Other" } },
        { kind: "parent" },
        { kind: "divider" },
        { kind: "terminal" },
    ];

    it("shownBlockKeys lists the blocks as drawn, Boards and Other with them, the plain divider left out", () => {
        expect(shownBlockKeys(rows)).toEqual(["effort:e1", "label:Rail", BOARDS_BLOCK, OTHER_BLOCK]);
    });

    it("isOrderedBlock takes every block of By work but leaves a folder's Boards divider out", () => {
        for (const key of ["effort:e1", "label:Rail", BOARDS_BLOCK, OTHER_BLOCK]) {
            expect(isOrderedBlock(key)).toBe(true);
        }
        expect(isOrderedBlock(boardsBlockKey("p"))).toBe(false);
    });

    it("mergeTargets lists every other block but Other and Boards, in drawn order", () => {
        expect(mergeTargets(rows, "label:Rail")).toEqual([{ key: "effort:e1", label: "Thesis" }]);
        expect(mergeTargets(rows, "effort:e1")).toEqual([{ key: "label:Rail", label: "Rail" }]);
    });
});

describe("isLabelBlock", () => {
    it("is true for a label block only", () => {
        expect(isLabelBlock("label:Rail")).toBe(true);
        expect(isLabelBlock("effort:e1")).toBe(false);
        expect(isLabelBlock(OTHER_BLOCK)).toBe(false);
    });
});

describe("renamedBlockKey", () => {
    it("files the trimmed text as a label key", () => {
        expect(renamedBlockKey("label:Old", "  New name ")).toBe("label:New name");
    });

    it("is null for empty text and for a name that changes nothing", () => {
        expect(renamedBlockKey("label:Old", "   ")).toBeNull();
        expect(renamedBlockKey("label:Old", "Old")).toBeNull();
    });
});

describe("blockRenameId", () => {
    it("never equals a tab id", () => {
        expect(blockRenameId("label:Rail")).toBe("block:label:Rail");
    });
});

describe("newBlockId", () => {
    it("is the agent's id behind a prefix of its own, apart from a tab id and from a divider's rename id", () => {
        const tabId = "7c1f0e52-0a3b-4f7e-9d0b-3f6a2b8e1c44";
        expect(newBlockId(tabId)).toBe(`newblock:${tabId}`);
        expect(newBlockId(tabId)).not.toBe(tabId);
        expect(newBlockId(tabId)).not.toBe(blockRenameId(tabId));
        // a block whose label spells an agent's id is still told apart: the prefixes differ
        expect(newBlockId("label:Rail")).not.toBe(blockRenameId("label:Rail"));
    });

    it("differs per agent, so a box opened for one agent is closed by opening another's", () => {
        expect(newBlockId("a")).not.toBe(newBlockId("b"));
    });
});

// the rail's items as blockItems reads them: Thesis (th1, th2), Docs (dc1, dc2) and an initiative's block (ea, eb), a lone
// agent that falls into Other, and a pinned agent whose block (Docs) it counts for
describe("moveMenuOf", () => {
    const places: BlockPlaces = {
        "s-th1": model("label:Thesis"),
        "s-th2": model("label:Thesis"),
        "s-dc1": hand("label:Docs"),
        "s-dc2": hand("label:Docs"),
        "s-solo": model("label:Solo"),
    };
    const items: BlockItem[] = [
        item("th1"),
        item("th2"),
        item("dc1"),
        item("dc2"),
        item("ea", { effortId: "e1", sessionId: "s-ea" }),
        item("eb", { effortId: "e1", sessionId: "s-eb" }),
        item("solo"),
        item("loose", { sessionId: undefined }),
    ];
    const opts = {
        places,
        effortTitles: new Map([["e1", "Rail work"]]),
        order: ["effort:e1", "label:Thesis", "label:Docs"],
    };

    it("lists the blocks as the rail draws them, Other last, with the block the agent is in marked", () => {
        const menu = moveMenuOf(items, opts, "th2");
        expect(menu?.choices).toEqual([
            { key: "effort:e1", label: "Rail work", current: false },
            { key: "label:Thesis", label: "Thesis", current: true },
            { key: "label:Docs", label: "Docs", current: false },
            { key: OTHER_BLOCK, label: "Other", current: false },
        ]);
        expect(menu?.from).toBe("label:Thesis");
        expect(menu?.shown).toEqual(["effort:e1", "label:Thesis", "label:Docs", OTHER_BLOCK]);
        expect(menu?.sessionId).toBe("s-th2");
    });

    it("marks Other for an agent that stands in it, and says the agent has no session when it has no transcript", () => {
        const solo = moveMenuOf(items, opts, "solo");
        expect(solo?.from).toBe(OTHER_BLOCK);
        expect(solo?.choices.find((c) => c.current)?.key).toBe(OTHER_BLOCK);
        const loose = moveMenuOf(items, opts, "loose");
        expect(loose?.sessionId).toBeNull();
        expect(loose?.from).toBe(OTHER_BLOCK);
    });

    it("is null for an agent that heads no item (nested under another, or in no list at all)", () => {
        expect(moveMenuOf(items, opts, "nobody")).toBeNull();
        const nested = [{ ...item("host"), agentIds: ["host", "child"] }];
        expect(moveMenuOf(nested, opts, "child")).toBeNull();
        expect(moveMenuOf(nested, opts, "host")).not.toBeNull();
    });

    it("keeps a hand-made block of one item, and one whose items are all pinned, among the choices", () => {
        // moveToNewBlock sets a made block in the order, so it holds the row it was given instead of leading the list
        const madeOpts = {
            ...opts,
            order: [...opts.order, "label:Mine", "label:Hidden"],
            made: new Set(["label:Mine", "label:Hidden"]),
        };
        const withMine = [
            ...items,
            item("mine", { sessionId: "s-mine" }),
            item("hid", { sessionId: "s-hid", pinned: true }),
        ];
        const mine = moveMenuOf(
            withMine,
            { ...madeOpts, places: { ...places, "s-mine": hand("label:Mine"), "s-hid": hand("label:Hidden") } },
            "mine"
        );
        expect(mine?.choices.map((c) => c.key)).toEqual([
            "effort:e1",
            "label:Thesis",
            "label:Docs",
            "label:Mine",
            "label:Hidden",
            OTHER_BLOCK,
        ]);
        expect(mine?.from).toBe("label:Mine");
        // an unmade block of one is not a choice: it falls into Other
        expect(moveMenuOf(items, opts, "th1")?.choices.some((c) => c.key === "label:Solo")).toBe(false);
    });

    it("finds a pinned agent's block, which it counts for but is not drawn in", () => {
        const pinned = [...items, item("pin", { sessionId: "s-pin", pinned: true })];
        const menu = moveMenuOf(pinned, { ...opts, places: { ...places, "s-pin": hand("label:Docs") } }, "pin");
        expect(menu?.from).toBe("label:Docs");
        expect(menu?.choices.find((c) => c.current)?.label).toBe("Docs");
    });
});

// the gap above the row at `index` of a list that reads: 0 pinned agent, 1 board, 2 divider A, 3 a1, 4 a2, 5 divider B,
// 6 b1, 7 b2, 8 Other divider, 9 o1, 10 the plain divider before the terminals
describe("itemDropPlan", () => {
    const rows = [
        { kind: "parent" },
        { kind: "board" },
        { kind: "divider", block: { key: "label:A" } },
        { kind: "parent" },
        { kind: "parent" },
        { kind: "divider", block: { key: "label:B" } },
        { kind: "parent" },
        { kind: "parent" },
        { kind: "divider", block: { key: OTHER_BLOCK } },
        { kind: "parent" },
        { kind: "divider" },
    ];
    const gap = (over: Partial<DropGap> = {}): DropGap => ({
        before: "agent:x",
        after: "agent:y",
        project: "p",
        pinnedAbove: false,
        pinnedBelow: false,
        ...over,
    });
    const member = (over: Partial<DraggedItem> = {}): DraggedItem => ({
        key: "agent:a1",
        pinned: false,
        project: "p",
        session: "s-a1",
        block: "label:A",
        ...over,
    });

    it("files an agent dropped inside another block into it", () => {
        const drop = blockDropTarget(rows, 7);
        expect(drop.inside).toBe("label:B");
        expect(itemDropPlan(member(), gap(), "work", drop)).toEqual({ ok: true, into: "label:B" });
    });

    it("moves nothing when the drop is inside the agent's own block", () => {
        expect(itemDropPlan(member(), gap(), "work", blockDropTarget(rows, 4))).toEqual({ ok: true });
    });

    it("counts the gap right above a divider as the end of the block above it", () => {
        const drop = blockDropTarget(rows, 5);
        expect(itemDropPlan(member(), gap(), "work", drop)).toEqual({ ok: true });
        expect(itemDropPlan(member({ block: "label:B" }), gap(), "work", drop)).toEqual({ ok: true, into: "label:A" });
    });

    it("lets an agent into Other, which files it there by hand", () => {
        const drop = blockDropTarget(rows, 9);
        expect(drop.inside).toBe(OTHER_BLOCK);
        expect(itemDropPlan(member(), gap(), "work", drop)).toEqual({ ok: true, into: OTHER_BLOCK });
    });

    it("refuses a crossing for an item with no session to file", () => {
        expect(itemDropPlan(member({ session: undefined }), gap(), "work", blockDropTarget(rows, 7))).toEqual({
            ok: false,
        });
    });

    it("refuses an agent dropped where no block holds the gap", () => {
        const drop = blockDropTarget(rows, 1);
        expect(drop.inside).toBeNull();
        expect(itemDropPlan(member(), gap(), "work", drop)).toEqual({ ok: false });
        // after the plain divider
        expect(itemDropPlan(member(), gap(), "work", blockDropTarget(rows, 11))).toEqual({ ok: false });
    });

    it("lets an item drawn in no block (a queued plan, a council) reorder among the others, never inside a block", () => {
        for (const key of ["queuedentry:q", "council:c"]) {
            const loose = member({ key, block: undefined, session: undefined });
            expect(itemDropPlan(loose, gap(), "work", blockDropTarget(rows, 1))).toEqual({ ok: true });
            expect(itemDropPlan(loose, gap(), "work", blockDropTarget(rows, 4))).toEqual({ ok: false });
            expect(itemDropPlan(loose, gap(), "work", blockDropTarget(rows, 7))).toEqual({ ok: false });
        }
    });

    it("leaves a pinned agent to the pinned/unpinned rule, whatever the blocks say", () => {
        const pinned = member({ pinned: true, block: undefined });
        const pinnedGap = gap({ pinnedAbove: true, pinnedBelow: true });
        expect(itemDropPlan(pinned, pinnedGap, "work", blockDropTarget(rows, 0))).toEqual({ ok: true });
        // an unpinned gap refuses a pinned agent: canDrop's rule comes first
        expect(itemDropPlan(pinned, gap(), "work", blockDropTarget(rows, 7))).toEqual({ ok: false });
    });

    it("reads no work blocks in Flat and By project, only canDrop", () => {
        expect(itemDropPlan(member(), gap(), "flat")).toEqual({ ok: true });
        expect(itemDropPlan(member(), gap({ project: "q" }), "project")).toEqual({ ok: false });
        expect(itemDropPlan(member(), gap({ project: "p" }), "project")).toEqual({ ok: true });
        const plain = { kind: "parent" };
        const flatDrop = blockDropTarget([plain, plain], 1);
        expect(itemDropPlan(member({ block: undefined }), gap(), "flat", flatDrop)).toEqual({ ok: true });
    });

    describe("a board", () => {
        // 0 [A], 1 agent, 2 [Boards], 3-4 boards, 5 [Other], 6 agent
        const withBoards = [
            { kind: "divider", block: { key: "label:A" } },
            { kind: "parent" },
            { kind: "divider", block: { key: BOARDS_BLOCK } },
            { kind: "board" },
            { kind: "board" },
            { kind: "divider", block: { key: OTHER_BLOCK } },
            { kind: "parent" },
        ];
        const board = member({ key: "board:p/b", block: BOARDS_BLOCK, session: undefined });

        it("drags within its Boards block and lands in no work block, nor above the blocks", () => {
            for (const index of [3, 4, 5]) {
                expect(itemDropPlan(board, gap(), "work", blockDropTarget(withBoards, index))).toEqual({ ok: true });
            }
            for (const index of [1, 2, 6, withBoards.length]) {
                expect(itemDropPlan(board, gap(), "work", blockDropTarget(withBoards, index))).toEqual({ ok: false });
            }
            expect(itemDropPlan(board, gap(), "work", blockDropTarget(rows, 1))).toEqual({ ok: false });
        });

        it("is the only item that lands among the boards: an agent, a council or a pinned agent is refused there", () => {
            const drop = blockDropTarget(withBoards, 4);
            expect(itemDropPlan(member(), gap(), "work", drop)).toEqual({ ok: false });
            expect(itemDropPlan(member({ key: "council:c", block: undefined }), gap(), "work", drop)).toEqual({
                ok: false,
            });
            const pinnedGap = gap({ pinnedAbove: true, pinnedBelow: true });
            expect(itemDropPlan(member({ pinned: true, block: undefined }), pinnedGap, "work", drop)).toEqual({
                ok: false,
            });
        });

        it("keeps to its Boards divider in Flat and By project too", () => {
            const flatRows = [{ kind: "parent" }, { kind: "divider", block: { key: BOARDS_BLOCK } }, { kind: "board" }];
            expect(itemDropPlan(board, gap(), "flat", blockDropTarget(flatRows, 3))).toEqual({ ok: true });
            expect(itemDropPlan(board, gap(), "flat", blockDropTarget(flatRows, 1))).toEqual({ ok: false });
            expect(itemDropPlan(member({ block: undefined }), gap(), "flat", blockDropTarget(flatRows, 3))).toEqual({
                ok: false,
            });
            const key = boardsBlockKey("p");
            const folder = [
                { kind: "group" },
                { kind: "parent" },
                { kind: "divider", block: { key } },
                { kind: "board" },
            ];
            const inFolder = member({ key: "board:p/b", block: key, session: undefined });
            expect(itemDropPlan(inFolder, gap(), "project", blockDropTarget(folder, 4))).toEqual({ ok: true });
            expect(itemDropPlan(inFolder, gap(), "project", blockDropTarget(folder, 2))).toEqual({ ok: false });
            // another folder's boards: canDrop refuses the folder first
            expect(itemDropPlan(inFolder, gap({ project: "q" }), "project", blockDropTarget(folder, 4))).toEqual({
                ok: false,
            });
        });
    });
});

describe("foldBlocks", () => {
    const div = (key: string) => ({ kind: "divider", block: { key } });
    type Row = { kind: string; id?: string; block?: { key: string; folded?: boolean } };
    const rows: Row[] = [
        { kind: "parent", id: "pin" },
        div("label:A"),
        { kind: "parent", id: "a1" },
        { kind: "child", id: "a1c" },
        div(OTHER_BLOCK),
        { kind: "parent", id: "o1" },
        { kind: "divider" },
        { kind: "terminal", id: "t1" },
    ];
    const ids = (rs: readonly Row[]) => rs.map((r) => r.id ?? r.block?.key ?? r.kind);

    it("leaves every row when nothing is folded", () => {
        expect(foldBlocks(rows, [])).toEqual(rows);
    });
    it("keeps a folded block's divider, marked, and drops its rows up to the next divider", () => {
        const out = foldBlocks(rows, ["label:A"]);
        expect(ids(out)).toEqual(["pin", "label:A", OTHER_BLOCK, "o1", "divider", "t1"]);
        expect(out[1].block).toEqual({ key: "label:A", folded: true });
    });
    it("stops a folded last block at the list's tail", () => {
        expect(ids(foldBlocks(rows, ["label:A"]))).toContain("t1");
    });
    it("ignores a folded key no block holds", () => {
        expect(ids(foldBlocks(rows, ["label:Gone"]))).toEqual(ids(rows));
    });
});

describe("foldMarks in Other", () => {
    const sleeping = { sleeping: {} };
    const rows = [
        { kind: "divider", block: { key: OTHER_BLOCK } },
        { kind: "parent", id: "awake", agent: {} },
        { kind: "parent", id: "asleep", agent: sleeping },
        { kind: "parent", id: "nest-asleep", agent: sleeping, depth: 1 },
        { kind: "parent", id: "asks", agent: { sleeping: { asking: true } } },
        { kind: "run", id: "run" },
        { kind: "lead", id: "lead", agent: sleeping },
        { kind: "worker", id: "w", agent: {}, depth: 1 },
        { kind: "parent", id: "head-asleep", agent: sleeping },
        { kind: "parent", id: "nest-awake", agent: {}, depth: 1 },
        { kind: "divider" },
        { kind: "terminal", id: "t" },
    ];

    it("shuts only the items whose agents all sleep, and counts them on the divider", () => {
        const { rows: out, shut } = foldMarks(rows, [OTHER_BLOCK]);
        expect(out[0].block).toEqual({ key: OTHER_BLOCK, folded: true, asleep: 1 });
        const closed = rows.filter((_, i) => shut[i]).map((r) => r.id);
        // a sleeper with its nested sleeper goes; one asleep on a question, a run with an awake worker, a sleeper with an
        // awake agent under it stay
        expect(closed).toEqual(["asleep", "nest-asleep"]);
    });
    it("ends at the list's tail and leaves Other open when it is not folded", () => {
        expect(foldMarks(rows, []).shut.every((s) => !s)).toBe(true);
        expect(foldBlocks(rows, [OTHER_BLOCK]).map((r) => r.id ?? r.kind)).toEqual([
            "divider",
            "awake",
            "asks",
            "run",
            "lead",
            "w",
            "head-asleep",
            "nest-awake",
            "divider",
            "t",
        ]);
    });
});

describe("foldedUnread", () => {
    it("sums the unread turns of a folded block's shut agents, each agent once, and nothing past the block", () => {
        const rows = [
            { kind: "divider", block: { key: "label:A" } },
            { kind: "parent", agent: { id: "a1" } },
            { kind: "split", agent: { id: "a1" } },
            { kind: "parent", agent: { id: "a2" } },
            { kind: "divider", block: { key: OTHER_BLOCK } },
            { kind: "parent", agent: { id: "o1" } },
            { kind: "parent", agent: { id: "o2" } },
            { kind: "divider" },
            { kind: "terminal", agent: { id: "t" } },
        ];
        // a2 and o2 are drawn (an awake agent in Other stays open); the terminal is past every block
        const shut = [false, true, true, false, false, true, false, false, true];
        const unread = new Map([
            ["a1", 2],
            ["a2", 5],
            ["o1", 1],
            ["o2", 3],
            ["t", 4],
        ]);
        expect(foldedUnread(rows, shut, unread)).toEqual(
            new Map([
                ["label:A", 2],
                [OTHER_BLOCK, 1],
            ])
        );
    });
});

describe("foldMarks keeps the agent open, the ones asking, working or unread", () => {
    const rows = [
        { kind: "divider", block: { key: "label:A" } },
        { kind: "parent", id: "plain", agent: { id: "plain", state: "idle" } },
        { kind: "parent", id: "open", agent: { id: "open", state: "idle" } },
        { kind: "child", id: "open-child" },
        { kind: "parent", id: "asks", agent: { id: "asks", state: "asking" } },
        { kind: "parent", id: "slept-ask", agent: { id: "slept-ask", state: "idle", sleeping: { asking: true } } },
        { kind: "run", id: "run" },
        { kind: "worker", id: "w", agent: { id: "w", state: "asking" }, depth: 1 },
        { kind: "lead", id: "lead", agent: { id: "lead", state: "idle" } },
        { kind: "worker", id: "w2", agent: { id: "w2", state: "working" }, depth: 1 },
        { kind: "board", id: "board" },
        { kind: "divider", block: { key: OTHER_BLOCK } },
        { kind: "parent", id: "o-asleep", agent: { id: "o-asleep", sleeping: {} } },
        { kind: "parent", id: "o-open", agent: { id: "o-open", sleeping: {} } },
    ];
    const drawn = (focus?: string, unread: ReadonlyMap<string, number> = new Map()) =>
        foldBlocks(rows, ["label:A", OTHER_BLOCK], agentsKept(focus, unread)).map((r) => r.id ?? r.block?.key);
    const base = ["label:A", "asks", "slept-ask", "run", "w", "lead", "w2", OTHER_BLOCK];

    it("leaves the whole item of an asking agent drawn, a worker asking inside a lead-less run keeping the run", () => {
        expect(drawn()).toEqual(base);
    });
    it("leaves the whole item of a working agent drawn, a working worker keeping its lead", () => {
        expect(drawn()).toContain("lead");
        expect(drawn()).toContain("w2");
    });
    it("leaves the item of the agent open drawn, its child rows with it, in a label block and in Other", () => {
        expect(drawn("open")).toEqual(["label:A", "open", "open-child", ...base.slice(1)]);
        expect(drawn("o-open")).toEqual([...base, "o-open"]);
    });
    it("leaves drawn an agent with a turn you have not read, asleep in Other too", () => {
        expect(drawn(undefined, new Map([["plain", 1]]))).toEqual(["label:A", "plain", ...base.slice(1)]);
        expect(drawn(undefined, new Map([["o-asleep", 2]]))).toEqual([...base, "o-asleep"]);
    });
    it("shuts a working agent put to sleep, and an idle one with nothing unread", () => {
        const slept = [
            { kind: "divider", block: { key: "label:C" } },
            { kind: "parent", id: "slept", agent: { id: "slept", state: "working", sleeping: {} } },
            { kind: "parent", id: "idle", agent: { id: "idle", state: "idle" } },
            { kind: "parent", id: "busy", agent: { id: "busy", state: "working" } },
        ];
        expect(foldBlocks(slept, ["label:C"]).map((r) => r.id ?? r.block?.key)).toEqual(["label:C", "busy"]);
    });
    it("counts in Other only the sleepers it shut, not the one open", () => {
        const { rows: out } = foldMarks(rows, [OTHER_BLOCK], agentsKept("o-open", new Map()));
        expect(out[11].block).toEqual({ key: OTHER_BLOCK, folded: true, asleep: 1 });
    });
    it("leaves drawn an idle agent whose last message ends on a question, not one asleep on it", () => {
        const asked = [
            { kind: "divider", block: { key: "label:B" } },
            { kind: "parent", id: "prose", agent: { id: "prose", state: "idle", question: true } },
            { kind: "parent", id: "slept", agent: { id: "slept", state: "idle", question: true, sleeping: {} } },
        ];
        expect(foldBlocks(asked, ["label:B"]).map((r) => r.id ?? r.block?.key)).toEqual(["label:B", "prose"]);
    });
});

describe("foldMarks", () => {
    it("keeps every row, marks the folded divider and shuts the rows under it up to the next divider", () => {
        const rows = [
            { kind: "parent" },
            { kind: "divider", block: { key: "label:A" } },
            { kind: "parent" },
            { kind: "child" },
            { kind: "divider", block: { key: OTHER_BLOCK } },
            { kind: "parent" },
            { kind: "divider" },
            { kind: "terminal" },
        ];
        const { rows: out, shut } = foldMarks(rows, ["label:A", OTHER_BLOCK]);
        expect(out).toHaveLength(rows.length);
        expect(out[1].block).toEqual({ key: "label:A", folded: true });
        // Other shuts only sleepers, and this one's row has no agent
        expect(out[4].block).toEqual({ key: OTHER_BLOCK, folded: true, asleep: 0 });
        expect(shut).toEqual([false, false, true, true, false, false, false, false]);
    });
});

describe("foldMarks under Boards", () => {
    type Row = {
        kind: string;
        block?: { key: string };
        agent?: { id: string };
        boardProject?: string;
        boardId?: string;
    };
    const board = (id: string, project = "p"): Row => ({ kind: "board", boardProject: project, boardId: id });
    const rows: Row[] = [
        { kind: "divider", block: { key: "label:A" } },
        { kind: "parent", agent: { id: "a1" } },
        { kind: "divider", block: { key: BOARDS_BLOCK } },
        board("b1"),
        board("b2"),
        board("b3"),
        { kind: "divider", block: { key: OTHER_BLOCK } },
        { kind: "parent", agent: { id: "o1" } },
    ];

    it("shuts the boards of a folded Boards block, keeping the one on the stage and the unread ones", () => {
        const { rows: out, shut } = foldMarks(rows, [BOARDS_BLOCK], undefined, boardsKept("p/b2", { "p/b3": 1 }));
        expect(out[2].block).toEqual({ key: BOARDS_BLOCK, folded: true });
        expect(shut).toEqual([false, false, false, true, false, false, false, false]);
        // with nothing kept, every board shuts and Other is untouched
        expect(foldMarks(rows, [BOARDS_BLOCK]).shut).toEqual([false, false, false, true, true, true, false, false]);
    });

    it("keeps no board open in a fold for the focus, and folds no board when Boards is open", () => {
        expect(foldMarks(rows, ["label:A"], agentsKept("a1", new Map()), boardsKept(null, {})).shut).toEqual(
            rows.map(() => false)
        );
        expect(foldBlocks(rows, [], undefined, new Set())).toEqual(rows);
    });

    it("ends a folder's folded Boards divider at the next folder (By project)", () => {
        const key = boardsBlockKey("p");
        const project: Row[] = [
            { kind: "group" },
            { kind: "parent", agent: { id: "a1" } },
            { kind: "divider", block: { key } },
            board("b1"),
            { kind: "group" },
            { kind: "parent", agent: { id: "a2" } },
            { kind: "divider", block: { key: boardsBlockKey("q") } },
            board("b9", "q"),
        ];
        expect(foldMarks(project, [key]).shut).toEqual([false, false, false, true, false, false, false, false]);
    });
});

describe("boardsKept", () => {
    it("is the board on the stage and every unread board, by key", () => {
        expect([...boardsKept("p/a", { "p/b": 2, "q/c": 1 })].sort()).toEqual(["p/a", "p/b", "q/c"]);
        expect([...boardsKept(null, {})]).toEqual([]);
        expect([...boardsKept(undefined, { "p/b": 1 })]).toEqual(["p/b"]);
    });
});

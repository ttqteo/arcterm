import { describe, expect, it } from "vitest";
import type { ProjectTreeRow } from "./agentsidebarmodel";
import type { AgentVM } from "./agentsviewmodel";
import {
    agentItemKeys,
    applyDrop,
    applyOrder,
    bumpKey,
    canDrop,
    capOrder,
    dropTarget,
    moveKey,
    nearestGap,
    orderAnchors,
    reconcileOrder,
    treeItemKey,
    type DropGap,
} from "./treeorder";

function vm(id: string): AgentVM {
    return { id, name: id, task: "", state: "idle" };
}

const run = { runId: "r1", title: "run", project: "arcterm" } as never;

function parent(id: string, project = "arcterm", extra: object = {}): ProjectTreeRow {
    return { kind: "parent", agent: vm(id), project, ...extra } as ProjectTreeRow;
}

function group(project: string): ProjectTreeRow {
    return { kind: "group", project } as ProjectTreeRow;
}

function divider(project = "arcterm"): ProjectTreeRow {
    return { kind: "divider", project };
}

describe("treeItemKey", () => {
    it("keys a depth-0 agent", () => {
        expect(treeItemKey(parent("a"))).toBe("agent:a");
    });
    it("keys a lead and a lead-less run by the run id", () => {
        expect(treeItemKey({ kind: "lead", agent: vm("l"), project: "p", run, open: true, live: 0 })).toBe("run:r1");
        expect(treeItemKey({ kind: "run", project: "p", run, open: true, live: 0 })).toBe("run:r1");
    });
    it("keys a board by its project and id", () => {
        const row = {
            kind: "board",
            project: "arcterm",
            boardProject: "thesis",
            boardId: "b1",
            name: "n",
            chatId: "",
            chat: "",
            activets: 0,
        } as ProjectTreeRow;
        expect(treeItemKey(row)).toBe("board:thesis/b1");
    });
    it("keys a split by its project", () => {
        expect(treeItemKey({ kind: "split", project: "arcterm", shown: true, cells: [] })).toBe("split:arcterm");
    });
    it("keys a council by its id", () => {
        expect(treeItemKey({ kind: "council", project: "p", id: "c1" } as ProjectTreeRow)).toBe("council:c1");
    });
    it("keys a queued plan entry by the entry id", () => {
        const row = { kind: "queuedentry", project: "p", entry: { id: "q1" }, place: 1, afters: [] } as never;
        expect(treeItemKey(row)).toBe("queuedentry:q1");
    });
    it("keys a startingrun row by its id", () => {
        const row = { kind: "startingrun", id: "s1", project: "p", title: "t", ts: 0, state: "starting" } as never;
        expect(treeItemKey(row)).toBe("starting:s1");
    });
    it("keys a parked launch by the parked id", () => {
        const row = { kind: "parked", project: "p", parked: { id: "pk1" } } as never;
        expect(treeItemKey(row)).toBe("parked:pk1");
    });
    it("gives no key to a lead or a lead-less run nested under a conductor, and keys one at depth 0 or with none", () => {
        const lead = (extra: object) =>
            ({ kind: "lead", agent: vm("l"), project: "p", run, open: true, live: 0, ...extra }) as ProjectTreeRow;
        const bare = (extra: object) =>
            ({ kind: "run", project: "p", run, open: true, live: 0, ...extra }) as ProjectTreeRow;
        expect(treeItemKey(lead({ depth: 1 }))).toBeUndefined();
        expect(treeItemKey(lead({ depth: 2 }))).toBeUndefined();
        expect(treeItemKey(bare({ depth: 1 }))).toBeUndefined();
        expect(treeItemKey(lead({ depth: 0 }))).toBe("run:r1");
        expect(treeItemKey(lead({}))).toBe("run:r1");
        expect(treeItemKey(bare({}))).toBe("run:r1");
    });
    it("gives no key to a row that belongs to an item", () => {
        expect(treeItemKey(parent("a", "p", { depth: 1 }))).toBeUndefined();
        expect(treeItemKey(parent("a", "p", { nested: true }))).toBeUndefined();
        expect(
            treeItemKey({
                kind: "check",
                agent: vm("c"),
                project: "p",
                stageRole: "r",
                state: "reading",
            } as ProjectTreeRow)
        ).toBeUndefined();
        expect(treeItemKey({ kind: "worker", agent: vm("w"), project: "p", run, task: {} } as never)).toBeUndefined();
        expect(treeItemKey({ kind: "queued", project: "p", run, count: 1, open: false })).toBeUndefined();
        expect(treeItemKey({ kind: "final", project: "p", run } as ProjectTreeRow)).toBeUndefined();
        expect(treeItemKey(group("p"))).toBeUndefined();
        expect(treeItemKey(divider())).toBeUndefined();
    });
});

describe("reconcileOrder", () => {
    it("puts new keys first, in seen order", () => {
        expect(reconcileOrder(["agent:b"], ["agent:a", "agent:b"])).toEqual(["agent:a", "agent:b"]);
    });
    it("a known key keeps its place", () => {
        const stored = ["agent:a", "agent:z", "agent:b"];
        expect(reconcileOrder(stored, ["agent:b", "agent:a"])).toBe(stored);
    });
    it("caps at 500 by dropping from the end", () => {
        const stored = Array.from({ length: 501 }, (_, i) => `agent:${i}`);
        const out = reconcileOrder(stored, ["agent:new"]);
        expect(out).toHaveLength(500);
        expect(out[0]).toBe("agent:new");
        expect(out[499]).toBe("agent:498");
    });
    it("a full order cuts the keys it no longer sees first, so an old drawn agent keeps its place", () => {
        // the order full of closed agents' keys, the two oldest still open at its end
        const stored = [...Array.from({ length: 498 }, (_, i) => `agent:gone${i}`), "agent:old1", "agent:old2"];
        const out = reconcileOrder(stored, ["parked:new", "agent:old1", "agent:old2"]);
        expect(out).toHaveLength(500);
        expect(out[0]).toBe("parked:new");
        expect(out.slice(-2)).toEqual(["agent:old1", "agent:old2"]);
        expect(out).not.toContain("agent:gone497");
        // and the next layout finds nothing new, so nothing moves
        expect(reconcileOrder(out, ["parked:new", "agent:old1", "agent:old2"])).toBe(out);
    });
    it("a new key with an anchor goes right before the first anchor the order holds", () => {
        const stored = ["agent:a", "agent:b", "agent:c"];
        const anchors = new Map([["board:p/new", ["agent:gone", "agent:c"]]]);
        expect(reconcileOrder(stored, ["agent:a", "board:p/new", "agent:c"], anchors)).toEqual([
            "agent:a",
            "agent:b",
            "board:p/new",
            "agent:c",
        ]);
    });
    it("a new key whose anchors the order does not hold still goes first", () => {
        const anchors = new Map([["board:p/new", ["agent:gone"]]]);
        expect(reconcileOrder(["agent:a"], ["board:p/new", "agent:a"], anchors)).toEqual(["board:p/new", "agent:a"]);
    });
});

describe("agentItemKeys", () => {
    it("maps an agent on its own to its key, a lead to its run, and a nested agent to the item it sits in", () => {
        const rows = [
            parent("a"),
            { kind: "lead", agent: vm("l"), project: "arcterm", run, open: true, live: 0 } as ProjectTreeRow,
            parent("w", "arcterm", { depth: 1 }),
            parent("b"),
            parent("c", "arcterm", { depth: 1 }),
        ];
        expect(agentItemKeys(rows)).toEqual(
            new Map([
                ["a", "agent:a"],
                ["l", "run:r1"],
                ["w", "run:r1"],
                ["b", "agent:b"],
                ["c", "agent:b"],
            ])
        );
    });
    it("a group row ends the item before it", () => {
        const rows = [parent("a"), group("thesis"), parent("x", "thesis", { depth: 1 })];
        expect(agentItemKeys(rows).has("x")).toBe(false);
    });
    it("maps a nested run's lead to its conductor's item, as it maps a nested agent", () => {
        const nestedLead = (id: string, runId: string) =>
            ({
                kind: "lead",
                agent: vm(id),
                project: "arcterm",
                run: { ...(run as object), runId },
                open: true,
                live: 0,
                depth: 1,
            }) as ProjectTreeRow;
        const rows = [
            parent("cond"),
            nestedLead("l1", "r1"),
            parent("w1", "arcterm", { depth: 2 }),
            nestedLead("l2", "r2"),
            parent("next"),
            nestedLead("l3", "r3"),
        ];
        expect(agentItemKeys(rows)).toEqual(
            new Map([
                ["cond", "agent:cond"],
                ["l1", "agent:cond"],
                ["w1", "agent:cond"],
                ["l2", "agent:cond"],
                ["next", "agent:next"],
                ["l3", "agent:next"],
            ])
        );
        // a nested lead after a group row has no item to sit in
        expect(agentItemKeys([parent("cond"), group("thesis"), nestedLead("x", "r9")]).has("x")).toBe(false);
    });
});

describe("bumpKey", () => {
    it("moves the key to the front and keeps the rest in order", () => {
        expect(bumpKey(["agent:a", "agent:b", "agent:c"], "agent:c")).toEqual(["agent:c", "agent:a", "agent:b"]);
    });
    it("hands back the stored array when the key already leads", () => {
        const stored = ["agent:a", "agent:b"];
        expect(bumpKey(stored, "agent:a")).toBe(stored);
    });
    it("puts a key it does not hold in front", () => {
        expect(bumpKey(["agent:a"], "run:r1")).toEqual(["run:r1", "agent:a"]);
    });
    it("leaves a held (pinned) key where it is", () => {
        const stored = ["agent:a", "agent:b", "agent:c"];
        expect(bumpKey(stored, "agent:c", undefined, new Set(["agent:c"]))).toBe(stored);
    });
    it("still moves a key that is not held", () => {
        expect(bumpKey(["agent:a", "agent:b"], "agent:b", undefined, new Set(["agent:a"]))).toEqual([
            "agent:b",
            "agent:a",
        ]);
    });
    it("on a full order spares the live keys and cuts a dead one", () => {
        const stored = [...Array.from({ length: 499 }, (_, i) => `agent:${i}`), "agent:old"];
        const out = bumpKey(stored, "agent:new", new Set(["agent:new", "agent:old"]));
        expect(out).toHaveLength(500);
        expect(out[0]).toBe("agent:new");
        expect(out[499]).toBe("agent:old");
        expect(out).not.toContain("agent:498");
    });
});

describe("capOrder", () => {
    it("hands back the order itself when it fits", () => {
        const order = ["agent:a", "agent:b"];
        expect(capOrder(order, new Set())).toBe(order);
    });
    it("cuts live keys from the end only when the dead ones are not enough", () => {
        const order = Array.from({ length: 502 }, (_, i) => `agent:${i}`);
        const live = new Set(order.filter((k) => k !== "agent:3"));
        const out = capOrder(order, live);
        expect(out).toHaveLength(500);
        expect(out).not.toContain("agent:3");
        expect(out[499]).toBe("agent:500");
    });
});

describe("orderAnchors", () => {
    const board = (boardId: string, chatId: string, extra: object = {}): ProjectTreeRow =>
        ({
            kind: "board",
            project: "thesis",
            boardProject: "thesis",
            boardId,
            name: boardId,
            chatId,
            chat: "",
            activets: 0,
            ...extra,
        }) as ProjectTreeRow;

    it("a just-drawn board takes no anchor from its chat, so it goes in front and heads its Boards block", () => {
        const rows = [parent("x"), board("old", "z"), parent("y"), board("new", "y"), parent("z")];
        const anchors = orderAnchors(rows);
        expect(anchors.get("board:thesis/new")).toBeUndefined();
        const stored = ["agent:x", "board:thesis/old", "agent:y", "agent:z"];
        const seen = ["agent:x", "board:thesis/old", "agent:y", "board:thesis/new", "agent:z"];
        expect(reconcileOrder(stored, seen, anchors)).toEqual(["board:thesis/new", ...stored]);
    });
    it("a board with rows nested under it still takes no anchor; another item keeps its nested agents' keys", () => {
        const rows = [
            parent("x"),
            parent("n", "thesis", { depth: 1 }),
            board("new", "y"),
            parent("y", "thesis", { depth: 1 }),
        ];
        const anchors = orderAnchors(rows);
        expect(anchors.get("board:thesis/new")).toBeUndefined();
        expect(anchors.get("agent:x")).toEqual(["agent:n"]);
    });
    it("a conductor's item holds no run key of its nested runs: they are no item of their own", () => {
        const nestedLead = {
            kind: "lead",
            agent: vm("l"),
            project: "arcterm",
            run,
            open: true,
            live: 0,
            depth: 1,
        } as ProjectTreeRow;
        const anchors = orderAnchors([parent("cond"), nestedLead, parent("w", "arcterm", { depth: 2 })]);
        expect([...anchors.keys()]).toEqual(["agent:cond"]);
        expect(anchors.get("agent:cond")).toEqual(["agent:w"]);
    });
});

describe("applyOrder", () => {
    it("sorts by stored index with unknown keys first", () => {
        expect(applyOrder(["agent:a", "agent:new", "agent:b"], ["agent:b", "agent:a"])).toEqual([
            "agent:new",
            "agent:b",
            "agent:a",
        ]);
    });
});

describe("moveKey", () => {
    it("keeps hidden keys in place", () => {
        expect(moveKey(["a", "h", "b", "c"], "c", "b", "c")).toEqual(["a", "h", "c", "b"]);
        expect(moveKey(["a", "h", "b"], "a", null, "b")).toEqual(["h", "b", "a"]);
    });
    it("goes to the end when there is nowhere to anchor", () => {
        expect(moveKey(["a", "b"], "a", null, null)).toEqual(["b", "a"]);
    });
});

describe("canDrop", () => {
    const gap = (extra: Partial<DropGap>): DropGap => ({ before: "b", after: "a", project: "x", ...extra });
    it("refuses a pinned drag among unpinned items and allows the seam", () => {
        const plain = gap({ pinnedAbove: false, pinnedBelow: false });
        expect(canDrop({ pinned: true, project: "x" }, plain, "flat")).toBe(false);
        const seam = gap({ pinnedAbove: true, pinnedBelow: false });
        expect(canDrop({ pinned: true, project: "x" }, seam, "flat")).toBe(true);
        expect(canDrop({ pinned: false, project: "x" }, seam, "flat")).toBe(true);
    });
    it("refuses another folder in By project only", () => {
        const g = gap({ project: "y", pinnedAbove: false, pinnedBelow: false });
        expect(canDrop({ pinned: false, project: "x" }, g, "project")).toBe(false);
        expect(canDrop({ pinned: false, project: "y" }, g, "project")).toBe(true);
        expect(canDrop({ pinned: false, project: "x" }, g, "flat")).toBe(true);
    });
    it("admits a gap across projects in By work as No grouping does", () => {
        const g = gap({ project: "y", pinnedAbove: false, pinnedBelow: false });
        const drag = { pinned: false, project: "x" };
        expect(canDrop(drag, g, "work")).toBe(true);
        expect(canDrop(drag, g, "work")).toBe(canDrop(drag, g, "flat"));
    });
    it("keeps the pinned/unpinned rule in By work", () => {
        const plain = gap({ pinnedAbove: false, pinnedBelow: false });
        expect(canDrop({ pinned: true, project: "x" }, plain, "work")).toBe(false);
        const seam = gap({ pinnedAbove: true, pinnedBelow: false });
        expect(canDrop({ pinned: true, project: "x" }, seam, "work")).toBe(true);
        expect(canDrop({ pinned: false, project: "x" }, seam, "work")).toBe(true);
    });
});

describe("dropTarget", () => {
    const none = new Set<string>();
    it("reads the gap between two agent items", () => {
        const rows = [parent("a"), parent("b")];
        expect(dropTarget(rows, 1, none)).toEqual({
            before: "agent:b",
            after: "agent:a",
            project: "arcterm",
            pinnedAbove: false,
            pinnedBelow: false,
        });
    });
    it("is null inside an item", () => {
        const board = {
            kind: "board",
            project: "arcterm",
            boardProject: "arcterm",
            boardId: "b1",
            bubbles: 1,
            name: "n",
            chatId: "",
            chat: "",
            activets: 0,
        } as ProjectTreeRow;
        expect(dropTarget([board, parent("x", "arcterm", { depth: 1 })], 1, none)).toBeNull();
        const lead = { kind: "lead", agent: vm("l"), project: "arcterm", run, open: true, live: 1 } as ProjectTreeRow;
        const worker = { kind: "worker", agent: vm("w"), project: "arcterm", run, task: {} } as never;
        expect(dropTarget([lead, worker, worker], 1, none)).toBeNull();
        expect(dropTarget([lead, worker, worker], 2, none)).toBeNull();
    });
    it("finds no gap between a conductor and the rows of the runs nested under it", () => {
        const conductor = parent("cond");
        const nestedLead = {
            kind: "lead",
            agent: vm("l"),
            project: "arcterm",
            run,
            open: true,
            live: 1,
            depth: 1,
        } as ProjectTreeRow;
        const nestedWorker = { kind: "worker", agent: vm("w"), project: "arcterm", run, task: {}, depth: 2 } as never;
        const nestedRun = { kind: "run", project: "arcterm", run, open: true, live: 0, depth: 1 } as ProjectTreeRow;
        const rows = [conductor, nestedLead, nestedWorker, nestedRun, nestedWorker, parent("next")];
        for (let i = 1; i <= 4; i++) {
            expect(dropTarget(rows, i, none)).toBeNull();
        }
        // the gap under the whole item reads the conductor as the item above, not a nested run
        expect(dropTarget(rows, 5, none)).toMatchObject({ before: "agent:next", after: "agent:cond" });
        expect(dropTarget(rows, rows.length, none)).toMatchObject({ before: null, after: "agent:next" });
        expect(dropTarget(rows.slice(0, 5), 5, none)).toMatchObject({ before: null, after: "agent:cond" });
    });
    it("reads the gap after the last item, past its rows", () => {
        const lead = { kind: "lead", agent: vm("l"), project: "arcterm", run, open: true, live: 1 } as ProjectTreeRow;
        const worker = { kind: "worker", agent: vm("w"), project: "arcterm", run, task: {} } as never;
        const rows = [parent("a"), lead, worker];
        expect(dropTarget(rows, rows.length, none)).toMatchObject({ before: null, after: "run:r1" });
    });
    it("a folder's end stays in the folder", () => {
        const rows = [
            group("arcterm"),
            parent("a1"),
            parent("a2"),
            divider("arcterm"),
            group("thesis"),
            parent("t1", "thesis"),
        ];
        expect(dropTarget(rows, 3, none)).toMatchObject({ before: null, after: "agent:a2", project: "arcterm" });
        expect(dropTarget(rows, 5, none)).toMatchObject({ before: "agent:t1", after: null, project: "thesis" });
        expect(dropTarget(rows, 4, none)).toBeNull();
    });
    it("is null when the gap touches no item", () => {
        expect(dropTarget([group("arcterm"), divider()], 1, none)).toBeNull();
    });
    it("marks the pinned side", () => {
        const rows = [parent("p1"), parent("u1")];
        expect(dropTarget(rows, 1, new Set(["p1"]))).toMatchObject({ pinnedAbove: true, pinnedBelow: false });
    });
});

describe("applyDrop", () => {
    const stored = ["agent:p2", "agent:u1", "agent:p1"];
    const seam: DropGap = {
        before: "agent:u1",
        after: "agent:p1",
        project: "arcterm",
        pinnedAbove: true,
        pinnedBelow: false,
    };
    it("a pinned drag at the seam lands after the pinned item above it", () => {
        const out = applyDrop(stored, { key: "agent:p2", pinned: true }, seam);
        const pinned = applyOrder(["agent:p2", "agent:p1", "agent:u1"], out).filter((k) => k !== "agent:u1");
        expect(pinned).toEqual(["agent:p1", "agent:p2"]);
    });
    it("an unpinned drag at the seam stays after both pinned items", () => {
        const out = applyDrop(stored, { key: "agent:u1", pinned: false }, seam);
        const drawn = applyOrder(["agent:p2", "agent:p1", "agent:u1"], out);
        expect(drawn.indexOf("agent:u1")).toBe(2);
    });
    it("a plain drop lands right before the item below", () => {
        const gap: DropGap = {
            before: "agent:b",
            after: "agent:a",
            project: "p",
            pinnedAbove: false,
            pinnedBelow: false,
        };
        expect(applyDrop(["agent:a", "agent:b", "agent:c"], { key: "agent:c", pinned: false }, gap)).toEqual([
            "agent:a",
            "agent:c",
            "agent:b",
        ]);
    });
});

describe("nearestGap", () => {
    const gaps = [
        { id: "a", y: 10 },
        { id: "b", y: 40 },
        { id: "c", y: 100 },
    ];
    it("takes the gap nearest the pointer, so a point in a row's body means a gap", () => {
        expect(nearestGap(gaps, 22)?.id).toBe("a");
        expect(nearestGap(gaps, 28)?.id).toBe("b");
        expect(nearestGap(gaps, 69)?.id).toBe("b");
        expect(nearestGap(gaps, 71)?.id).toBe("c");
    });
    it("takes the first or the last gap past either end of the list", () => {
        expect(nearestGap(gaps, -50)?.id).toBe("a");
        expect(nearestGap(gaps, 900)?.id).toBe("c");
    });
    it("keeps the first of two gaps at the same height", () => {
        expect(
            nearestGap(
                [
                    { id: "x", y: 5 },
                    { id: "y", y: 5 },
                ],
                5
            )?.id
        ).toBe("x");
    });
    it("is null with no gaps", () => {
        expect(nearestGap([], 5)).toBeNull();
    });
});

import { describe, expect, it } from "vitest";
import { cutBlocks, type BlockPlaces } from "./agentblocks";
import {
    ALL_PROJECTS,
    HOME_PROJECT,
    projectTree,
    type ProjectTreeInput,
    type ProjectTreeRow,
} from "./agentsidebarmodel";
import type { AgentVM } from "./agentsviewmodel";
import { buildAgentTree } from "./agenttreemodel";
import { blockItems, flatTree, orderFolders, pinnedRowCount, sidebarRows } from "./flatlist";
import type { RunInfo } from "./runlineage";

const NOW = 1_800_000_000_000;
const MIN = 60_000;

const agent = (id: string, project: string, over: Partial<AgentVM> = {}): AgentVM => ({
    id,
    name: id,
    task: "",
    state: "working",
    project,
    ...over,
});
const asleep = (id: string, project: string): AgentVM =>
    agent(id, project, { state: "idle", sleeping: { since: NOW - 60 * MIN, freedBytes: 0 } });
const term = (id: string, project: string, cwd?: string): AgentVM => ({
    ...agent(id, project),
    kind: "terminal",
    ...(cwd != null ? { cwd } : {}),
});
const tb = (project: string, id: string, chatId = "") => ({
    boardProject: project,
    boardId: id,
    name: `name-${id}`,
    chatId,
    chat: "",
    activets: 1,
});

// the canvas: arcterm, thesis (a board with two bubbles), portfolio-journal, and No folder
const roots = new Map([
    ["arcterm", "/w/arcterm"],
    ["thesis", "/w/thesis"],
    ["portfolio-journal", "/w/pj"],
]);

function input(agents: AgentVM[], over: Partial<ProjectTreeInput> = {}): ProjectTreeInput {
    return {
        tree: buildAgentTree(
            agents,
            agents.map((a) => a.id)
        ),
        terminals: [],
        filter: ALL_PROJECTS,
        collapsed: [],
        roots,
        ...over,
    };
}

const view = (over: Partial<Parameters<typeof flatTree>[1]> = {}) => ({
    order: [] as string[],
    pinnedAgents: new Set<string>(),
    filtered: false,
    ...over,
});

// a row as a short string
const shape = (rows: ProjectTreeRow[]) =>
    rows.map((r) => {
        switch (r.kind) {
            case "parent":
                return `a:${r.agent.id}`;
            case "board":
                return `board:${r.boardId}`;
            case "terminal":
                return `t:${r.terminal.id}`;
            case "service":
                return `svc:${r.serviceId}`;
            case "council":
                return `council:${r.id}`;
            case "queuedentry":
                return `queued:${r.entry.id}`;
            case "divider":
                return r.block != null ? `div:${r.block.label}` : "divider";
            default:
                return r.kind;
        }
    });

const canvasAgents = [
    agent("blue", "arcterm"),
    agent("gold", "portfolio-journal"),
    agent("b1", "thesis"),
    agent("b2", "thesis"),
    agent("lone", "arcterm"),
];
const canvasInput = (extra: Partial<ProjectTreeInput> = {}) =>
    input(canvasAgents, {
        boards: [tb("thesis", "vnr", "b1")],
        bubbles: { "thesis/vnr": ["b1", "b2"], "arcterm/gone": ["lone"] },
        boardNames: new Map([["arcterm/gone", "Gone board"]]),
        ...extra,
    });
const flat = (extra: Partial<ProjectTreeInput> = {}, v: Partial<Parameters<typeof flatTree>[1]> = {}) =>
    flatTree(projectTree({ ...canvasInput(extra), allOpen: true }), view(v));

describe("flatTree", () => {
    it("flat drops folders", () => {
        const rows = flat();
        expect(rows.some((r) => r.kind === "group")).toBe(false);
        expect(shape(rows)).toContain("a:blue");
    });

    it("order is the hand-set one, and a board's bubbles keep their own places, apart from the board row", () => {
        const rows = flat({}, { order: ["agent:gold", "board:thesis/vnr", "agent:b2", "agent:b1"] });
        const s = shape(rows);
        expect(s.indexOf("a:gold")).toBeLessThan(s.indexOf("a:b2"));
        expect(s.indexOf("a:b2")).toBeLessThan(s.indexOf("a:b1"));
        // the board stands under the Boards divider after every agent row, wherever the order puts its key
        expect(s.slice(-2)).toEqual(["div:Boards", "board:vnr"]);
        const rev = shape(flat({}, { order: ["board:thesis/vnr", "agent:gold"] }));
        expect(rev.slice(-2)).toEqual(["div:Boards", "board:vnr"]);
    });

    it("draws the boards in one Boards block after the agent rows, by By work's key, before the terminals", () => {
        const rows = flat(
            {
                boards: [tb("thesis", "vnr", "b1"), tb("arcterm", "two", "blue")],
                terminals: [term("t1", "arcterm", "/w/arcterm")],
            },
            { order: ["board:arcterm/two", "board:thesis/vnr"] }
        );
        const s = shape(rows);
        const at = s.indexOf("div:Boards");
        expect(s.slice(at)).toEqual(["div:Boards", "board:two", "board:vnr", "divider", "t:t1"]);
        expect(rows[at]).toMatchObject({
            kind: "divider",
            project: "",
            block: { key: "*boards", label: "Boards", count: 2, source: "boards" },
        });
        // a board heads no where: its second line is its chat's, drawn by the row
        expect(rows[at + 1]).not.toHaveProperty("where");
    });

    it("draws the Boards divider over one board, and none when no board is listed", () => {
        expect(shape(flat()).filter((x) => x === "div:Boards")).toHaveLength(1);
        expect(shape(flat({ boards: [] })).some((x) => x === "div:Boards")).toBe(false);
    });

    it("a board's bubble names its project and its board, listed or not", () => {
        const rows = flat();
        const parent = (id: string) => rows.find((r) => r.kind === "parent" && r.agent.id === id);
        const vnr = { project: "thesis", boardId: "vnr", name: "vnr" };
        expect(parent("b1")).toMatchObject({ where: { project: "thesis", board: vnr } });
        expect(parent("b2")).toMatchObject({ where: { project: "thesis", board: vnr } });
        expect(parent("gold")).toMatchObject({ where: { project: "portfolio-journal" } });
        expect(parent("blue")).toMatchObject({ where: { project: "arcterm" } });
    });

    it("a row with no project reads no folder, in lower case and marked home, as a terminal's place does", () => {
        const rows = flatTree(
            projectTree(input([agent("x", "Home"), agent("y", "arcterm")], { terminals: [term("t", "Home")] })),
            view()
        );
        const parent = (id: string) => rows.find((r) => r.kind === "parent" && r.agent.id === id);
        expect(parent("x")).toMatchObject({ where: { project: "no folder", home: true } });
        expect((parent("y") as { where?: object }).where).not.toHaveProperty("home");
        expect(rows.find((r) => r.kind === "terminal")).toMatchObject({ place: "no folder" });
    });

    it("a lone bubble names its board", () => {
        const rows = flat();
        const lone = rows.find((r) => r.kind === "parent" && r.agent.id === "lone");
        expect(lone).toMatchObject({
            where: { project: "arcterm", board: { project: "arcterm", boardId: "gone", name: "Gone board" } },
        });
    });

    it("a sleeper keeps its place among the items, in the hand-set order like any agent", () => {
        const agents = [asleep("s1", "arcterm"), agent("a", "arcterm"), asleep("s2", "thesis")];
        const rows = flatTree(projectTree({ ...input(agents), allOpen: true }), view());
        expect(shape(rows)).toEqual(["a:s1", "a:a", "a:s2"]);
        const ordered = flatTree(
            projectTree({ ...input(agents), allOpen: true }),
            view({ order: ["agent:s2", "agent:a", "agent:s1"] })
        );
        expect(shape(ordered)).toEqual(["a:s2", "a:a", "a:s1"]);
    });

    it("a conductor and the runs nested under it are one item: they move and pin together", () => {
        const run = (runId: string) => ({ runId, channelId: "", title: "", project: "arcterm" }) as RunInfo;
        const rows = (...ids: string[]): ProjectTreeRow[] => [
            {
                kind: "group",
                project: "arcterm",
                agents: 0,
                terminals: 0,
                services: 0,
                attn: 0,
                running: 0,
                open: true,
            },
            ...ids.flatMap((id): ProjectTreeRow[] => {
                const head = { kind: "parent", agent: agent(id, "arcterm"), project: "arcterm" } as ProjectTreeRow;
                if (id !== "cond") {
                    return [head];
                }
                // a conductor's runs: a lead with a worker, then a run with no lead in the roster, each at its own depth
                return [
                    head,
                    {
                        kind: "lead",
                        agent: agent("nlead", "arcterm"),
                        project: "arcterm",
                        run: run("r1"),
                        open: true,
                        live: 1,
                        depth: 1,
                    },
                    {
                        kind: "worker",
                        agent: agent("nw", "arcterm"),
                        project: "arcterm",
                        run: run("r1"),
                        task: { id: "t" },
                        depth: 2,
                    },
                    { kind: "run", project: "arcterm", run: run("r2"), open: true, live: 0, depth: 1 },
                ] as unknown as ProjectTreeRow[];
            }),
        ];
        // in the order's own order, whatever the nested runs' keys would say if they were items
        expect(shape(flatTree(rows("cond", "other"), view({ order: ["agent:other", "agent:cond"] })))).toEqual([
            "a:other",
            "a:cond",
            "lead",
            "worker",
            "run",
        ]);
        expect(shape(flatTree(rows("other", "cond"), view({ order: ["agent:cond", "agent:other"] })))).toEqual([
            "a:cond",
            "lead",
            "worker",
            "run",
            "a:other",
        ]);
        // pinned: the conductor goes first with its runs; only its own row carries where it lives
        const pinned = flatTree(
            rows("other", "cond"),
            view({ order: ["agent:other", "agent:cond"], pinnedAgents: new Set(["cond"]) })
        );
        expect(shape(pinned)).toEqual(["a:cond", "lead", "worker", "run", "a:other"]);
        expect(pinned.map((r) => ("where" in r && r.where != null ? r.where.project : null))).toEqual([
            "arcterm",
            null,
            null,
            null,
            "arcterm",
        ]);
    });

    it("terminals trail: a divider, then services and terminals, each place starting with its project", () => {
        const rows = flat({
            terminals: [term("t1", "arcterm", "/w/arcterm"), term("t2", "thesis", "/w/thesis/sub")],
            services: [{ id: "web", name: "web", project: "arcterm" }],
        });
        const s = shape(rows);
        const at = s.indexOf("divider");
        expect(s.slice(at)).toEqual(["divider", "svc:web", "t:t1", "t:t2"]);
        const places = rows.flatMap((r) => (r.kind === "terminal" ? [r.place] : []));
        expect(places).toEqual(["arcterm", "thesis › sub"]);
        expect(s.filter((x) => x === "divider")).toHaveLength(1);
    });

    it("pinned first, in the hand-set order among themselves", () => {
        const pinnedAgents = new Set(["gold", "blue"]);
        const rows = flat({ pinnedAgents }, { pinnedAgents, order: ["agent:blue", "agent:gold"] });
        expect(shape(rows).slice(0, 2)).toEqual(["a:blue", "a:gold"]);
        const second = flat(
            { pinnedAgents },
            { pinnedAgents, order: ["agent:gold", "agent:blue", "board:thesis/vnr"] }
        );
        expect(shape(second).slice(0, 2)).toEqual(["a:gold", "a:blue"]);
    });

    it("a filter drops the project", () => {
        const a = agent("x", "thesis");
        const b = agent("y", "thesis");
        const filtered = input([a, b], { filter: "thesis" });
        const rows = flatTree(
            projectTree({ ...filtered, allOpen: true }),
            view({ filtered: true, order: ["agent:y", "agent:x"] })
        );
        expect(shape(rows)).toEqual(["a:y", "a:x"]);
        expect(rows[0]).not.toHaveProperty("where");
    });

    it("a filter keeps a lone bubble's board, without a project's", () => {
        const f = input([agent("lone", "thesis")], {
            filter: "thesis",
            bubbles: { "thesis/gone": ["lone"] },
            boardNames: new Map([["thesis/gone", "G"]]),
        });
        const rows = flatTree(projectTree({ ...f, allOpen: true }), view({ filtered: true }));
        const where = (rows[0] as { where?: { project?: string; board?: unknown } }).where;
        expect(where?.board).toMatchObject({ boardId: "gone", name: "G" });
        expect(where?.project ?? "").toBe("");
    });
});

describe("orderFolders", () => {
    it("reorders a folder's items, a sleeper among them, while its terminals keep their places", () => {
        const agents = [agent("a", "arcterm"), agent("b", "arcterm"), asleep("s", "arcterm"), agent("c", "thesis")];
        const rows = projectTree(input(agents, { terminals: [term("t", "arcterm")] }));
        const out = orderFolders(rows, ["agent:s", "agent:b", "agent:a"], new Set());
        expect(shape(out)).toEqual(["group", "a:s", "a:b", "a:a", "divider", "t:t", "group", "a:c"]);
    });

    it("puts pinned agents first, in the hand-set order", () => {
        const agents = [agent("a", "arcterm"), agent("b", "arcterm"), agent("c", "arcterm")];
        const pinnedAgents = new Set(["b", "c"]);
        const rows = projectTree(input(agents, { pinnedAgents }));
        const out = orderFolders(rows, ["agent:a", "agent:c", "agent:b"], pinnedAgents);
        expect(shape(out)).toEqual(["group", "a:c", "a:b", "a:a"]);
    });

    it("orders the one folder a project filter leaves, which has no group row", () => {
        const agents = [agent("a", "thesis"), agent("b", "thesis"), asleep("s", "thesis"), agent("c", "arcterm")];
        const rows = projectTree(input(agents, { filter: "thesis", terminals: [term("t", "thesis")] }));
        expect(rows.some((r) => r.kind === "group")).toBe(false);
        const out = orderFolders(rows, ["agent:b", "agent:a", "agent:s"], new Set());
        expect(shape(out)).toEqual(["a:b", "a:a", "a:s", "divider", "t:t"]);
        const viaSidebar = sidebarRows(input(agents, { filter: "thesis" }), {
            mode: "project",
            order: ["agent:b", "agent:a", "agent:s"],
        });
        expect(shape(viaSidebar).slice(0, 3)).toEqual(["a:b", "a:a", "a:s"]);
    });

    it("orders a folder of nothing but sleepers like any other", () => {
        const rows = projectTree(input([asleep("s1", "arcterm"), asleep("s2", "arcterm")]));
        expect(shape(orderFolders(rows, ["agent:s2", "agent:s1"], new Set()))).toEqual(["group", "a:s2", "a:s1"]);
    });

    it("puts a folder's boards last among its items, in the hand-set order, under a Boards divider of its own", () => {
        const agents = [agent("a", "arcterm"), agent("b", "arcterm"), agent("c", "thesis")];
        const rows = projectTree(
            input(agents, {
                boards: [tb("arcterm", "x", "a"), tb("arcterm", "y", "b"), tb("thesis", "z", "c")],
                councils: new Map([["arcterm", [{ id: "c1" } as never]]]),
                terminals: [term("t", "arcterm")],
            })
        );
        const order = ["board:arcterm/y", "agent:b", "board:arcterm/x", "agent:a", "council:c1"];
        const out = orderFolders(rows, order, new Set());
        const s = shape(out);
        const arcterm = s.slice(0, s.indexOf("group", 1));
        expect(arcterm.slice(0, 4)).toEqual(["group", "a:b", "a:a", "council:c1"]);
        // after the councils and before the folder's plain divider and terminals
        expect(arcterm.slice(-5)).toEqual(["div:Boards", "board:y", "board:x", "divider", "t:t"]);
        expect(arcterm.indexOf("council:c1")).toBeLessThan(arcterm.indexOf("div:Boards"));
        expect(s.slice(s.indexOf("group", 1))).toEqual(["group", "a:c", "div:Boards", "board:z"]);
        const divs = out.flatMap((r) => (r.kind === "divider" && r.block != null ? [r] : []));
        expect(divs).toEqual([
            {
                kind: "divider",
                project: "arcterm",
                block: { key: "*boards:arcterm", label: "Boards", count: 2, source: "boards" },
            },
            {
                kind: "divider",
                project: "thesis",
                block: { key: "*boards:thesis", label: "Boards", count: 1, source: "boards" },
            },
        ]);
    });

    it("puts the boards last under a project filter too, the folder's own key on the divider", () => {
        const rows = projectTree(
            input([agent("a", "thesis")], {
                filter: "thesis",
                boards: [tb("thesis", "z", "a")],
                terminals: [term("t", "thesis")],
            })
        );
        const out = orderFolders(rows, [], new Set());
        expect(shape(out)).toEqual(["a:a", "div:Boards", "board:z", "divider", "t:t"]);
        expect(out[1]).toMatchObject({ block: { key: "*boards:thesis", count: 1 } });
    });
});

describe("sidebarRows", () => {
    it("in project mode with an empty order gives projectTree's rows, each folder's boards last under its divider", () => {
        const i = canvasInput({ terminals: [term("t", "arcterm")] });
        const rows = sidebarRows(i, { mode: "project", order: [] });
        const boardless = (list: ProjectTreeRow[]) =>
            list.filter((r) => r.kind !== "board" && !(r.kind === "divider" && r.block?.source === "boards"));
        expect(boardless(rows)).toEqual(boardless(projectTree(i)));
        const s = shape(rows);
        expect(s.slice(s.indexOf("div:Boards"), s.indexOf("div:Boards") + 2)).toEqual(["div:Boards", "board:vnr"]);
    });

    it("in No grouping is flatTree over projectTree(allOpen)", () => {
        const i = canvasInput();
        const rows = sidebarRows(i, { mode: "flat", order: [] });
        expect(rows.some((r) => r.kind === "group")).toBe(false);
        expect(HOME_PROJECT).toBeTruthy();
    });

    it("in No grouping a project filter drops the where project", () => {
        const i = input([agent("x", "thesis")], { filter: "thesis" });
        const rows = sidebarRows(i, { mode: "flat", order: [] });
        expect(rows[0]).not.toHaveProperty("where");
    });

    it("in No grouping names a row's project by its display name", () => {
        const i = { ...input([agent("x", "thesis")]), labels: new Map([["thesis", "MIT thesis"]]) };
        const rows = sidebarRows(i, { mode: "flat", order: [] });
        expect(rows[0]).toMatchObject({ where: { project: "MIT thesis" } });
    });
});

// By work: the rows cut into blocks under labelled dividers
describe("By work blocks", () => {
    const ag = (id: string, over: Partial<AgentVM> = {}) =>
        agent(id, "arcterm", { transcriptPath: `/s/${id}.jsonl`, ...over });
    const inEffort = (id: string, effortId = "e1", over: Partial<AgentVM> = {}) => ag(id, { effortId, ...over });
    const model = (...ids: string[]): BlockPlaces =>
        Object.fromEntries(ids.map((id) => [id, { block: "label:Docs", by: "model" as const, at: NOW }]));
    const blocksView = (over: Partial<NonNullable<Parameters<typeof flatTree>[1]["blocks"]>> = {}) => ({
        places: {} as BlockPlaces,
        effortTitles: new Map([["e1", "Initiative One"]]),
        order: [] as string[],
        now: NOW,
        ...over,
    });
    const work = (agents: AgentVM[], v: Partial<Parameters<typeof flatTree>[1]> = {}, extra = {}) =>
        flatTree(projectTree({ ...input(agents, extra), allOpen: true }), view({ blocks: blocksView(), ...v }));

    // hand-built rows: a folder's group row, then `body` as the folder lists it
    const group = (project = "arcterm") =>
        ({
            kind: "group",
            project,
            agents: 0,
            terminals: 0,
            services: 0,
            attn: 0,
            running: 0,
            open: true,
        }) as ProjectTreeRow;
    const parentRow = (a: AgentVM, over: object = {}) =>
        ({ kind: "parent", agent: a, project: a.project, ...over }) as ProjectTreeRow;
    const run = { runId: "r1", channelId: "", title: "", project: "arcterm" } as RunInfo;
    const leadRow = (a: AgentVM) =>
        ({ kind: "lead", agent: a, project: "arcterm", run, open: true, live: 1 }) as ProjectTreeRow;
    const workerRow = (a: AgentVM, taskId: string) =>
        ({ kind: "worker", agent: a, project: "arcterm", run, task: { id: taskId } }) as unknown as ProjectTreeRow;
    const raw = (r: object) => r as unknown as ProjectTreeRow;
    const dividers = (rows: ProjectTreeRow[]) =>
        rows.flatMap((r) => (r.kind === "divider" && r.block != null ? [r.block] : []));

    it("emits one labelled divider per block, with its label, count and source, and the block's items under it", () => {
        const rows = work([inEffort("a1"), inEffort("a2"), ag("m1"), ag("m2"), ag("x")], {});
        // nobody is placed yet: the initiative's agents hold one block, the rest are Other
        expect(shape(rows)).toEqual(["div:Initiative One", "a:a1", "a:a2", "div:Other", "a:m1", "a:m2", "a:x"]);
        const placed = work([inEffort("a1"), inEffort("a2"), ag("m1"), ag("m2"), ag("x")], {
            blocks: blocksView({ places: model("m1", "m2") }),
        });
        expect(shape(placed)).toEqual([
            "div:Initiative One",
            "a:a1",
            "a:a2",
            "div:Docs",
            "a:m1",
            "a:m2",
            "div:Other",
            "a:x",
        ]);
        expect(dividers(placed)).toEqual([
            { key: "effort:e1", label: "Initiative One", count: 2, source: "effort" },
            { key: "label:Docs", label: "Docs", count: 2, source: "model" },
            { key: "*other", label: "Other", count: 1, source: "other" },
        ]);
    });

    it("a block of one item is not emitted: its item sits under Other, the last divider, a sleeper with it", () => {
        const rows = work([inEffort("a1"), inEffort("a2"), ag("lone"), asleep("s1", "arcterm")], {
            blocks: blocksView({ places: { lone: { block: "label:Solo", by: "model", at: NOW } } }),
        });
        // the model placed `lone` under Solo, but Solo holds a single item
        expect(shape(rows)).toEqual(["div:Initiative One", "a:a1", "a:a2", "div:Other", "a:lone", "a:s1"]);
        expect(dividers(rows).map((b) => b.key)).toEqual(["effort:e1", "*other"]);
    });

    it("draws the one-row block of a made key, where an unmade one falls into Other, and keeps its place in the order", () => {
        const agents = [inEffort("a1"), inEffort("a2"), ag("lone"), ag("x")];
        const places: BlockPlaces = { lone: { block: "label:Mine", by: "hand", at: NOW } };
        const unmade = work(agents, { blocks: blocksView({ places }) });
        expect(shape(unmade)).toEqual(["div:Initiative One", "a:a1", "a:a2", "div:Other", "a:lone", "a:x"]);
        const made = work(agents, { blocks: blocksView({ places, made: new Set(["label:Mine"]) }) });
        expect(shape(made)).toEqual(["div:Initiative One", "a:a1", "a:a2", "div:Mine", "a:lone", "div:Other", "a:x"]);
        expect(dividers(made)).toEqual([
            { key: "effort:e1", label: "Initiative One", count: 2, source: "effort" },
            { key: "label:Mine", label: "Mine", count: 1, source: "hand" },
            { key: "*other", label: "Other", count: 1, source: "other" },
        ]);
        // set in front by the stored order, like any block
        const first = work(agents, {
            blocks: blocksView({ places, made: new Set(["label:Mine"]), order: ["label:Mine", "effort:e1"] }),
        });
        expect(dividers(first).map((b) => b.key)).toEqual(["label:Mine", "effort:e1", "*other"]);
    });

    it("draws no divider for a made block whose agent is pinned", () => {
        const agents = [inEffort("a1"), inEffort("a2"), ag("lone")];
        const places: BlockPlaces = { lone: { block: "label:Mine", by: "hand", at: NOW } };
        const rows = work(agents, {
            blocks: blocksView({ places, made: new Set(["label:Mine"]) }),
            pinnedAgents: new Set(["lone"]),
        });
        expect(dividers(rows).map((b) => b.key)).toEqual(["effort:e1"]);
    });

    it("an initiative block holds a lead and its workers nested as they were, as one item", () => {
        const lead = inEffort("lead");
        const rows = flatTree(
            [
                group(),
                leadRow(lead),
                workerRow(inEffort("w1"), "t1"),
                workerRow(inEffort("w2"), "t2"),
                parentRow(inEffort("a2")),
            ],
            view({ blocks: blocksView() })
        );
        expect(shape(rows)).toEqual(["div:Initiative One", "lead", "worker", "worker", "a:a2"]);
        // a run is one item however many workers it has: the block counts two
        expect(dividers(rows)).toEqual([{ key: "effort:e1", label: "Initiative One", count: 2, source: "effort" }]);
    });

    it("an item whose worker asks lifts its block to the top, and the block drops back when the ask is answered", () => {
        const body = (workerState: AgentVM["state"], blockedMs?: number): ProjectTreeRow[] => [
            group(),
            parentRow(ag("m1")),
            parentRow(ag("m2")),
            leadRow(inEffort("lead")),
            workerRow(inEffort("w1", "e1", { state: workerState, ...(blockedMs != null ? { blockedMs } : {}) }), "t1"),
            parentRow(inEffort("a2")),
        ];
        const v = view({ blocks: blocksView({ places: model("m1", "m2") }) });
        const labels = (rows: ProjectTreeRow[]) => dividers(rows).map((b) => b.label);
        expect(labels(flatTree(body("working"), v))).toEqual(["Docs", "Initiative One"]);
        expect(labels(flatTree(body("asking", 5 * MIN), v))).toEqual(["Initiative One", "Docs"]);
        expect(labels(flatTree(body("working"), v))).toEqual(["Docs", "Initiative One"]);
    });

    it("keeps a council, a queued plan and a split above the first divider, in their order; a board goes to Boards", () => {
        const rows = flatTree(
            [
                group(),
                parentRow(inEffort("a1")),
                parentRow(inEffort("a2")),
                raw({ kind: "council", project: "arcterm", id: "c1" }),
                raw({ kind: "queuedentry", project: "arcterm", entry: { id: "q1" } }),
                raw({ kind: "split", project: "arcterm", shown: true, cells: [] }),
                group("thesis"),
                raw({ kind: "board", project: "thesis", ...tb("thesis", "vnr", "b1") }),
                parentRow(inEffort("b1", "e1", { project: "thesis" }), { nested: true }),
                parentRow(inEffort("b2", "e1", { project: "thesis" }), { nested: true }),
            ],
            view({
                blocks: blocksView(),
                order: ["split:arcterm", "board:thesis/vnr", "queuedentry:q1", "council:c1"],
            })
        );
        expect(shape(rows)).toEqual([
            "split",
            "queued:q1",
            "council:c1",
            "div:Initiative One",
            "a:a1",
            "a:a2",
            "div:Boards",
            "board:vnr",
            "a:b1",
            "a:b2",
        ]);
        // no divider for the councils: the first is the initiative's, and the boards' block comes after the work blocks
        expect(dividers(rows).map((b) => b.key)).toEqual(["effort:e1", "*boards"]);
        // the bubbles nested under the board go with it, and never count for the initiative's block
        expect(dividers(rows)[0]).toMatchObject({ key: "effort:e1", count: 2 });
    });

    it("draws the Boards block after the work blocks and before Other, the boards in the hand-set order", () => {
        const rows = work(
            [inEffort("a1"), inEffort("a2"), ag("x")],
            { order: ["board:arcterm/two", "board:arcterm/one"] },
            { boards: [tb("arcterm", "one", "a1"), tb("arcterm", "two", "x")] }
        );
        expect(shape(rows)).toEqual([
            "div:Initiative One",
            "a:a1",
            "a:a2",
            "div:Boards",
            "board:two",
            "board:one",
            "div:Other",
            "a:x",
        ]);
        expect(dividers(rows)[1]).toEqual({ key: "*boards", label: "Boards", count: 2, source: "boards" });
        // with no Other the Boards block closes the items, before the terminals
        const noOther = work(
            [inEffort("a1"), inEffort("a2")],
            {},
            { boards: [tb("arcterm", "one", "a1")], terminals: [term("t", "arcterm")] }
        );
        expect(shape(noOther)).toEqual([
            "div:Initiative One",
            "a:a1",
            "a:a2",
            "div:Boards",
            "board:one",
            "divider",
            "t:t",
        ]);
    });

    it("leaves a pinned agent out of its block: not drawn under the divider, not counted", () => {
        const pinnedAgents = new Set(["a1"]);
        const rows = work([inEffort("a1"), inEffort("a2"), inEffort("a3")], { pinnedAgents }, { pinnedAgents });
        expect(shape(rows)).toEqual(["a:a1", "div:Initiative One", "a:a2", "a:a3"]);
        expect(dividers(rows)[0]).toMatchObject({ key: "effort:e1", count: 2 });
    });

    it("a pinned agent that asks lifts no block, and a pin that leaves a block of one sends it into Other", () => {
        const pinnedAgents = new Set(["p"]);
        const rows = work(
            [inEffort("p", "e1", { state: "asking", blockedMs: 9 * MIN }), inEffort("a2"), ag("m1"), ag("m2")],
            {
                pinnedAgents,
                order: ["agent:m1", "agent:m2", "agent:p", "agent:a2"],
                blocks: blocksView({ places: model("m1", "m2") }),
            },
            { pinnedAgents }
        );
        // p is pinned, so it is in no block: e1 holds only a2, which falls into Other, and the waiting pin raises nothing
        expect(shape(rows)).toEqual(["a:p", "div:Docs", "a:m1", "a:m2", "div:Other", "a:a2"]);
        expect(dividers(rows).map((b) => b.count)).toEqual([2, 1]);
    });

    it("keeps the hand-set order inside a block", () => {
        const rows = work([inEffort("a1"), inEffort("a2"), inEffort("a3")], {
            order: ["agent:a3", "agent:a1", "agent:a2"],
        });
        expect(shape(rows)).toEqual(["div:Initiative One", "a:a3", "a:a1", "a:a2"]);
    });

    it("orders the blocks by the stored block order", () => {
        const agents = [inEffort("a1"), inEffort("a2"), ag("m1"), ag("m2")];
        const places = model("m1", "m2");
        const byOrder = (order: string[]) =>
            dividers(work(agents, { blocks: blocksView({ places, order }) })).map((b) => b.key);
        expect(byOrder(["label:Docs", "effort:e1"])).toEqual(["label:Docs", "effort:e1"]);
        expect(byOrder(["effort:e1", "label:Docs"])).toEqual(["effort:e1", "label:Docs"]);
    });

    it("emits a divider whose project is empty, carries a distinct block key each and leaves the trailing one plain", () => {
        const rows = work(
            [inEffort("a1"), inEffort("a2"), ag("m1"), ag("m2"), ag("x")],
            { blocks: blocksView({ places: model("m1", "m2") }) },
            { terminals: [term("t1", "arcterm")] }
        );
        const divs = rows.filter((r): r is Extract<ProjectTreeRow, { kind: "divider" }> => r.kind === "divider");
        expect(divs.every((d) => d.project === "")).toBe(true);
        const keys = divs.flatMap((d) => (d.block != null ? [d.block.key] : []));
        expect(keys).toHaveLength(3);
        expect(new Set(keys).size).toBe(keys.length);
        const trailing = divs[divs.length - 1];
        expect(trailing).toEqual({ kind: "divider", project: "" });
        expect(trailing).not.toHaveProperty("block");
        expect(shape(rows).slice(-3)).toEqual(["a:x", "divider", "t:t1"]);
    });

    it("keeps No grouping free of blocks, and By project as it was", () => {
        const agents = [inEffort("a1"), inEffort("a2"), ag("m1")];
        const i = input(agents);
        const flatRows = flatTree(projectTree({ ...i, allOpen: true }), view());
        expect(shape(flatRows)).toEqual(["a:a1", "a:a2", "a:m1"]);
        const viewOf = (mode: "work" | "flat" | "project", withBlocks: boolean) => ({
            mode,
            order: [] as string[],
            ...(withBlocks ? { blocks: blocksView() } : {}),
        });
        // No grouping takes no blocks even when handed a block view; By work without one is No grouping's list; By project is projectTree
        expect(sidebarRows(i, viewOf("flat", true))).toEqual(flatRows);
        expect(sidebarRows(i, viewOf("work", false))).toEqual(flatRows);
        expect(sidebarRows(i, viewOf("project", true))).toEqual(projectTree(i));
        expect(dividers(sidebarRows(i, viewOf("work", true))).map((b) => b.key)).toEqual(["effort:e1", "*other"]);
    });

    describe("a block inside a block", () => {
        const place = (block: string, by: "hand" | "model" = "model") => ({ block, by, at: NOW });
        // thesis (one own agent, made) > evo-pov (two) > evo-read (one, made), then Other
        const agents = [ag("t1"), ag("p1"), ag("p2"), ag("r1"), ag("x1")];
        const places: BlockPlaces = {
            t1: place("label:thesis", "hand"),
            p1: place("label:evo-pov"),
            p2: place("label:evo-pov"),
            r1: place("label:evo-read", "hand"),
        };
        const made = new Set(["label:thesis", "label:evo-read"]);
        const parents = { "label:evo-pov": "label:thesis", "label:evo-read": "label:evo-pov" };
        const depthOf = (r: ProjectTreeRow) => r.blockDepth ?? 0;

        it("draws each block's divider, then its child blocks' rows, then its own items, a step deeper per level", () => {
            const rows = work(agents, { blocks: blocksView({ places, made, parents }) });
            expect(shape(rows)).toEqual([
                "div:thesis",
                "div:evo-pov",
                "div:evo-read",
                "a:r1",
                "a:p1",
                "a:p2",
                "a:t1",
                "div:Other",
                "a:x1",
            ]);
            expect(rows.map(depthOf)).toEqual([0, 1, 2, 2, 1, 1, 0, 0, 0]);
            expect(dividers(rows).map((b) => [b.key, b.count])).toEqual([
                ["label:thesis", 4],
                ["label:evo-pov", 3],
                ["label:evo-read", 1],
                ["*other", 1],
            ]);
        });

        it("sets blockDepth above 0 only: a row at the top level carries no such field", () => {
            const rows = work(agents, { blocks: blocksView({ places, made, parents }) });
            expect(rows.filter((r) => "blockDepth" in r).map((r) => r.blockDepth)).toEqual([1, 2, 2, 1, 1]);
            expect(dividers(rows)[0]).toStrictEqual({ key: "label:thesis", label: "thesis", count: 4, source: "hand" });
        });

        it("gives every row of a nested block's item the depth: a run's lead and workers too", () => {
            const rows = flatTree(
                [group(), leadRow(ag("lead")), workerRow(ag("w1"), "t1"), parentRow(ag("a1")), parentRow(ag("a2"))],
                view({
                    blocks: blocksView({
                        places: {
                            lead: place("label:Kid", "hand"),
                            a1: place("label:Top"),
                            a2: place("label:Top"),
                        },
                        made: new Set(["label:Kid"]),
                        parents: { "label:Kid": "label:Top" },
                    }),
                })
            );
            expect(shape(rows)).toEqual(["div:Top", "div:Kid", "lead", "worker", "a:a1", "a:a2"]);
            expect(rows.map(depthOf)).toEqual([0, 1, 1, 1, 0, 0]);
        });

        it("comes out as before with no links, and with an empty map of them", () => {
            const before = work(agents, { blocks: blocksView({ places, made }) });
            expect(shape(before)).toEqual([
                "div:thesis",
                "a:t1",
                "div:evo-pov",
                "a:p1",
                "a:p2",
                "div:evo-read",
                "a:r1",
                "div:Other",
                "a:x1",
            ]);
            expect(before.some((r) => "blockDepth" in r)).toBe(false);
            expect(work(agents, { blocks: blocksView({ places, made, parents: {} }) })).toEqual(before);
        });

        it("keeps the Boards block and Other at the top level, after the nested blocks", () => {
            const rows = work(
                agents,
                { blocks: blocksView({ places, made, parents }) },
                { boards: [tb("arcterm", "b1")] }
            );
            expect(shape(rows).slice(-4)).toEqual(["div:Boards", "board:b1", "div:Other", "a:x1"]);
            expect(rows.slice(-4).map(depthOf)).toEqual([0, 0, 0, 0]);
        });
    });

    describe("pinnedRowCount", () => {
        it("is the leading rows of the pinned items, nested rows included, and 0 with no pin", () => {
            const pinnedAgents = new Set(["p1", "p2"]);
            const rows = flatTree(
                [
                    group(),
                    parentRow(ag("p1")),
                    parentRow(ag("kid"), { nested: true }),
                    parentRow(ag("x")),
                    parentRow(ag("p2")),
                ],
                view({ blocks: blocksView(), pinnedAgents })
            );
            expect(shape(rows).slice(0, 4)).toEqual(["a:p1", "a:kid", "a:p2", "div:Other"]);
            expect(pinnedRowCount(rows, pinnedAgents)).toBe(3);
            expect(pinnedRowCount(rows, new Set())).toBe(0);
            expect(pinnedRowCount([], pinnedAgents)).toBe(0);
        });

        it("stops at the first unpinned item, and at a divider", () => {
            const pinnedAgents = new Set(["p"]);
            const rows = work([ag("x"), ag("y")], { pinnedAgents }, { pinnedAgents });
            expect(pinnedRowCount(rows, pinnedAgents)).toBe(0);
            const only = work([ag("p")], { pinnedAgents }, { pinnedAgents });
            expect(pinnedRowCount(only, pinnedAgents)).toBe(1);
        });
    });

    describe("blockItems", () => {
        it("reads each item's session, initiative, agents, pin and longest ask, and none for a non-agent item", () => {
            const rows = flatTree(
                [
                    group(),
                    parentRow(ag("solo")),
                    leadRow(inEffort("lead")),
                    workerRow(inEffort("w1", "e1", { state: "asking", blockedMs: 2 * MIN }), "t1"),
                    workerRow(inEffort("w2", "e1", { state: "asking", blockedMs: 7 * MIN }), "t2"),
                    raw({ kind: "council", project: "arcterm", id: "c1" }),
                ],
                view({ pinnedAgents: new Set(["solo"]) })
            );
            expect(blockItems(rows, new Set(["solo"]))).toEqual([
                { key: "agent:solo", sessionId: "solo", agentIds: ["solo"], pinned: true },
                {
                    key: "run:r1",
                    sessionId: "lead",
                    effortId: "e1",
                    agentIds: ["lead", "w1", "w2"],
                    pinned: false,
                    askingMs: 7 * MIN,
                },
            ]);
        });

        it("stops an item at a divider, so the rows flatTree appends belong to none", () => {
            const rows = work([inEffort("a1"), inEffort("a2")], {}, { terminals: [term("t1", "arcterm")] });
            expect(blockItems(rows, new Set()).map((b) => b.key)).toEqual(["agent:a1", "agent:a2"]);
        });

        // a sleeper is an item like any agent: it stays in its initiative's block, and counts toward it
        it("a sleeper is an item, in its initiative's block", () => {
            const sleeper = ag("s1", {
                effortId: "e1",
                state: "idle",
                sleeping: { since: NOW - 60 * MIN, freedBytes: 0 },
            });
            const rows = work([inEffort("a1"), sleeper, ag("x"), ag("y")]);
            expect(shape(rows)).toEqual(["div:Initiative One", "a:a1", "a:s1", "div:Other", "a:x", "a:y"]);
            expect(blockItems(rows, new Set()).map((b) => b.key)).toEqual([
                "agent:a1",
                "agent:s1",
                "agent:x",
                "agent:y",
            ]);
            expect(cutBlocks(blockItems(rows, new Set()), blocksView()).map((b) => [b.key, b.count])).toEqual([
                ["effort:e1", 2],
                ["*other", 2],
            ]);
        });

        // Run 9bc343a6 feared the rule was flatTree's alone: it dropped every agent an asleep row named, which By
        // project's rows would have used to drop a sleeping folder's agents. The asleep rows went on 2026-12-08
        // (3502c68fa), and with them that rule (run 935e30b1, chunk 31): nothing in blockItems is one layout's.
        it("reads By project's rows as it reads By work's: a folder whose agents all sleep hands them over too", () => {
            const sleeper = (id: string) =>
                agent(id, "thesis", {
                    transcriptPath: `/s/${id}.jsonl`,
                    state: "idle",
                    sleeping: { since: NOW - 60 * MIN, freedBytes: 0 },
                });
            const rows = sidebarRows(input([ag("a1"), sleeper("s1"), sleeper("s2")]), { mode: "project", order: [] });
            expect(rows.some((r) => r.kind === "group")).toBe(true);
            expect(
                blockItems(rows, new Set())
                    .map((b) => b.key)
                    .sort()
            ).toEqual(["agent:a1", "agent:s1", "agent:s2"]);
        });
    });
});

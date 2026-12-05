import { describe, expect, it } from "vitest";
import {
    ALL_PROJECTS,
    HOME_PROJECT,
    projectTree,
    type ProjectTreeInput,
    type ProjectTreeRow,
} from "./agentsidebarmodel";
import type { AgentVM } from "./agentsviewmodel";
import { buildAgentTree } from "./agenttreemodel";
import { FLAT_ASLEEP, flatAsleepKey, flatTree, orderFolders, sidebarRows } from "./flatlist";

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
        now: NOW,
        ...over,
    };
}

const view = (over: Partial<Parameters<typeof flatTree>[1]> = {}) => ({
    order: [] as string[],
    asleepOpen: new Set<string>(),
    pinnedAgents: new Set<string>(),
    filtered: false,
    ...over,
});

// a row as a short string
const shape = (rows: ProjectTreeRow[]) =>
    rows.map((r) => {
        switch (r.kind) {
            case "parent":
                return `${r.asleep ? "  z:" : "a:"}${r.agent.id}`;
            case "board":
                return `board:${r.boardId}`;
            case "asleep":
                return `asleep:${r.project}:${r.count}${r.open ? ":open" : ""}`;
            case "terminal":
                return `t:${r.terminal.id}`;
            case "service":
                return `svc:${r.serviceId}`;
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

    it("order is the hand-set one, and the board's bubble rows follow the board row", () => {
        const rows = flat({}, { order: ["agent:gold", "board:thesis/vnr"] });
        const s = shape(rows);
        expect(s.indexOf("a:gold")).toBeLessThan(s.indexOf("board:vnr"));
        const at = s.indexOf("board:vnr");
        expect(s.slice(at, at + 3)).toEqual(["board:vnr", "a:b1", "a:b2"]);
        // reversed, the board comes first
        const rev = shape(flat({}, { order: ["board:thesis/vnr", "agent:gold"] }));
        expect(rev.indexOf("board:vnr")).toBeLessThan(rev.indexOf("a:gold"));
    });

    it("a cluster's rows carry no where", () => {
        const rows = flat();
        const parent = (id: string) => rows.find((r) => r.kind === "parent" && r.agent.id === id);
        expect(parent("b1")).not.toHaveProperty("where");
        expect(parent("b2")).not.toHaveProperty("where");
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

    describe("asleep", () => {
        const sleepers = [
            asleep("s1", "arcterm"),
            asleep("s2", "thesis"),
            asleep("s3", "thesis"),
            agent("a", "arcterm"),
        ];
        const go = (v: Partial<Parameters<typeof flatTree>[1]> = {}) =>
            flatTree(projectTree({ ...input(sleepers), allOpen: true }), view(v));

        it("asleep is one row", () => {
            const rows = go();
            expect(shape(rows)).toEqual([`a:a`, `asleep:${FLAT_ASLEEP}:3`]);
            expect(rows[1]).toMatchObject({ ids: ["s1", "s2", "s3"], open: false });
        });

        it("opened, one line per project follows; a line opens its sleepers", () => {
            const open = go({ asleepOpen: new Set([FLAT_ASLEEP]) });
            expect(shape(open)).toEqual(["a:a", "asleep:*:3:open", "asleep:*:arcterm:1", "asleep:*:thesis:2"]);
            expect(open[2]).toMatchObject({ label: "arcterm", nest: 1, project: flatAsleepKey("arcterm") });
            const both = go({ asleepOpen: new Set([FLAT_ASLEEP, flatAsleepKey("arcterm")]) });
            expect(shape(both)).toEqual([
                "a:a",
                "asleep:*:3:open",
                "asleep:*:arcterm:1:open",
                "  z:s1",
                "asleep:*:thesis:2",
            ]);
        });

        it("the focused sleeper stays in sight", () => {
            const rows = go({ focusId: "s2" });
            expect(shape(rows)).toEqual(["a:a", "a:s2", `asleep:${FLAT_ASLEEP}:3`]);
        });

        it("a folder holding only sleepers gathers too", () => {
            const rows = flatTree(
                projectTree({ ...input([asleep("s1", "arcterm"), agent("a", "thesis")]), allOpen: true }),
                view()
            );
            expect(shape(rows)).toEqual(["a:a", `asleep:${FLAT_ASLEEP}:1`]);
        });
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
    it("reorders a folder's items while its asleep row and terminals keep their places", () => {
        const agents = [agent("a", "arcterm"), agent("b", "arcterm"), asleep("s", "arcterm"), agent("c", "thesis")];
        const rows = projectTree(input(agents, { terminals: [term("t", "arcterm")] }));
        const out = orderFolders(rows, ["agent:b", "agent:a"], new Set());
        expect(shape(out)).toEqual(["group", "a:b", "a:a", `asleep:arcterm:1`, "divider", "t:t", "group", "a:c"]);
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
        const out = orderFolders(rows, ["agent:b", "agent:a"], new Set());
        expect(shape(out)).toEqual(["a:b", "a:a", "asleep:thesis:1", "divider", "t:t"]);
        const viaSidebar = sidebarRows(input(agents, { filter: "thesis" }), {
            mode: "project",
            order: ["agent:b", "agent:a"],
            asleepOpen: [],
        });
        expect(shape(viaSidebar).slice(0, 2)).toEqual(["a:b", "a:a"]);
    });

    it("leaves a folder of nothing but sleepers as it is", () => {
        const rows = projectTree(
            input([asleep("s1", "arcterm"), asleep("s2", "arcterm")], { asleepOpen: ["arcterm"] })
        );
        expect(orderFolders(rows, ["agent:s2", "agent:s1"], new Set())).toEqual(rows);
    });
});

describe("sidebarRows", () => {
    it("in project mode with an empty order gives the same rows as projectTree", () => {
        const i = canvasInput({ terminals: [term("t", "arcterm")] });
        expect(sidebarRows(i, { mode: "project", order: [], asleepOpen: [] })).toEqual(projectTree(i));
    });

    it("in flat mode is flatTree over projectTree(allOpen)", () => {
        const i = canvasInput();
        const rows = sidebarRows(i, { mode: "flat", order: [], asleepOpen: [] });
        expect(rows.some((r) => r.kind === "group")).toBe(false);
        expect(HOME_PROJECT).toBeTruthy();
    });

    it("in flat mode a project filter drops the where project", () => {
        const i = input([agent("x", "thesis")], { filter: "thesis" });
        const rows = sidebarRows(i, { mode: "flat", order: [], asleepOpen: [] });
        expect(rows[0]).not.toHaveProperty("where");
    });
});

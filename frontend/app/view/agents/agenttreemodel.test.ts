import { describe, expect, it } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import {
    agentsInCouncil,
    backgroundTaskRows,
    buildAgentTree,
    closablePicked,
    tasksShown,
    TASK_FOLD_AT,
    discussTogetherSeats,
    exitSelect,
    extendRow,
    NO_ROW_SELECTION,
    pairPickable,
    pickedRowIds,
    rowDepth,
    seatableOf,
    selectableRowIds,
    selectBarLabel,
    selectOnly,
    stageOutcome,
    stageOutcomeText,
    stageRowAge,
    stageSubline,
    toggleRow,
    UNGROUPED_PROJECT,
    workerRowTone,
    type AgentTreeRow,
    type TreeFolds,
    type TreePairs,
} from "./agenttreemodel";
import type { BuilderCheckRecord } from "./brainstormmodel";
import { seatableAgents } from "./councilsetupmodel";
import type { DevServerRow } from "./devserversmodel";
import type { StartingJudge } from "./pairmodel";
import { endedReviewerId, endedWorkerId, lineageOf, type Lineage, type RunInfo } from "./runlineage";
import type { BackgroundTask } from "./transcriptprojection";

function vm(id: string, state: AgentVM["state"], path?: string): AgentVM {
    return { id, name: id, task: "", state, transcriptPath: path };
}

// transcript paths whose project segment (after "projects/") is the repo dir
const WAVE = "/home/u/.claude/projects/home-u-waveterm/abc.jsonl"; // -> "waveterm"
const LOOM = "/home/u/.claude/projects/home-u-loom/def.jsonl"; // -> "loom"

describe("buildAgentTree", () => {
    it("returns [] for no agents", () => {
        expect(buildAgentTree([], [])).toEqual([]);
    });

    it("emits one group header then its parents", () => {
        const agents = [vm("a", "working", WAVE), vm("b", "idle", WAVE)];
        const rows = buildAgentTree(agents, ["a", "b"]);
        expect(rows.map((r) => r.kind)).toEqual(["group", "parent", "parent"]);
        expect(rows[0]).toMatchObject({ kind: "group", project: "waveterm", count: 2, attn: 0 });
    });

    it("counts asking agents in the group's attn", () => {
        const agents = [vm("a", "asking", WAVE), vm("b", "working", WAVE)];
        const rows = buildAgentTree(agents, ["a", "b"]);
        expect(rows[0]).toMatchObject({ kind: "group", attn: 1 });
    });

    it("groups by project in first-seen order of `order`", () => {
        const agents = [vm("w", "working", WAVE), vm("l", "working", LOOM)];
        const rows = buildAgentTree(agents, ["l", "w"]); // loom first by order
        const groups = rows.filter((r) => r.kind === "group");
        expect(groups.map((g: any) => g.project)).toEqual(["loom", "waveterm"]);
    });

    it("orders parents within a group by `order`; ids absent from order sort last", () => {
        const agents = [vm("a", "working", WAVE), vm("b", "working", WAVE), vm("c", "working", WAVE)];
        const rows = buildAgentTree(agents, ["b", "a"]); // c missing
        const parents = rows.filter((r) => r.kind === "parent") as any[];
        expect(parents.map((p) => p.agent.id)).toEqual(["b", "a", "c"]);
    });

    it("falls back to UNGROUPED_PROJECT when no transcript path", () => {
        const rows = buildAgentTree([vm("a", "idle")], ["a"]);
        expect(rows[0]).toMatchObject({ kind: "group", project: UNGROUPED_PROJECT });
    });
});

describe("buildAgentTree with agents that wait on others", () => {
    const parents = (rows: AgentTreeRow[]) =>
        rows.flatMap((r) =>
            r.kind === "parent"
                ? [`${r.nested ? "  " : ""}${r.agent.id}${r.waitsFor ? ` (waits on ${r.waitsFor})` : ""}`]
                : []
        );

    it("nests each agent that waits under the agent it waits on, in order, and counts it once", () => {
        const agents = ["a", "b", "c", "d"].map((id) => vm(id, "idle", WAVE));
        const rows = buildAgentTree(
            agents,
            ["a", "b", "c", "d"],
            undefined,
            undefined,
            undefined,
            new Map([
                ["a", "c"],
                ["d", "c"],
            ])
        );
        expect(parents(rows)).toEqual(["b", "c", "  a", "  d"]);
        expect(rows[0]).toMatchObject({ kind: "group", count: 4 });
    });

    it("an agent waiting on one in another project stays in its own and says whom it waits on", () => {
        const agents = [vm("w", "idle", WAVE), vm("l", "working", LOOM)];
        const rows = buildAgentTree(agents, ["w", "l"], undefined, undefined, undefined, new Map([["w", "l"]]));
        expect(parents(rows)).toEqual(["w (waits on l)", "l"]);
    });

    it("nests a chain one level further per link, and a cycle nests no one", () => {
        const agents = ["a", "b", "c", "d"].map((id) => vm(id, "idle", WAVE));
        const order = ["a", "b", "c", "d"];
        const chain = new Map([
            ["a", "b"],
            ["b", "c"],
            ["c", "d"],
        ]);
        const rows = buildAgentTree(agents, order, undefined, undefined, undefined, chain);
        expect(
            rows.flatMap((r) => (r.kind === "parent" ? [`${r.agent.id}@${rowDepth(r)}${r.waitsFor ?? ""}`] : []))
        ).toEqual(["d@0", "c@1", "b@2", "a@3"]);
        expect(rows[0]).toMatchObject({ kind: "group", count: 4 });
        expect(rows.find((r) => r.kind === "parent" && r.agent.id === "c")).not.toHaveProperty("depth");
        const cycle = new Map([
            ["a", "b"],
            ["b", "a"],
        ]);
        expect(parents(buildAgentTree(agents, order, undefined, undefined, undefined, cycle))).toEqual([
            "a (waits on b)",
            "b (waits on a)",
            "c",
            "d",
        ]);
    });

    it("leaves an agent whose chain runs into a cycle a top-level row that names whom it waits on", () => {
        const agents = ["a", "b", "c"].map((id) => vm(id, "idle", WAVE));
        const waits = new Map([
            ["a", "b"],
            ["b", "c"],
            ["c", "b"],
        ]);
        expect(parents(buildAgentTree(agents, ["a", "b", "c"], undefined, undefined, undefined, waits))).toEqual([
            "a (waits on b)",
            "b (waits on c)",
            "c (waits on b)",
        ]);
    });

    it("puts each waiter's own waiters under it, before the next waiter of the same agent", () => {
        const agents = ["p", "w1", "w2", "x"].map((id) => vm(id, "idle", WAVE));
        const waits = new Map([
            ["w1", "p"],
            ["w2", "p"],
            ["x", "w1"],
        ]);
        const rows = buildAgentTree(agents, ["x", "w2", "w1", "p"], undefined, undefined, undefined, waits);
        expect(rows.flatMap((r) => (r.kind === "parent" ? [`${r.agent.id}@${rowDepth(r)}`] : []))).toEqual([
            "p@0",
            "w2@1",
            "w1@1",
            "x@2",
        ]);
        expect(selectableRowIds(rows)).toEqual(["p", "w2", "w1", "x"]);
    });

    it("a wait on an agent gone from the roster changes nothing", () => {
        const rows = buildAgentTree(
            [vm("a", "idle", WAVE)],
            ["a"],
            undefined,
            undefined,
            undefined,
            new Map([["a", "x"]])
        );
        expect(parents(rows)).toEqual(["a"]);
    });
});

describe("buildAgentTree with runs started from an agent", () => {
    // a quick run's agent: its run id, and the tab whose session ran `wsh runs start`
    const started = (id: string, state: AgentVM["state"], path = WAVE): AgentVM => ({
        ...vm(id, state, path),
        runId: `run-${id}`,
    });
    const withOrigins = (origins: Record<string, string>, more: Partial<Lineage> = {}): Lineage => ({
        roles: {},
        runs: {},
        origins,
        ...more,
    });
    const build = (
        agents: AgentVM[],
        lineage: Lineage,
        waits: ReadonlyMap<string, string> = new Map(),
        pairs?: TreePairs
    ) =>
        buildAgentTree(
            agents,
            agents.map((a) => a.id),
            lineage,
            undefined,
            undefined,
            waits,
            pairs
        );
    const shape = (rows: AgentTreeRow[]) =>
        rows.map((r) =>
            r.kind === "group"
                ? `${r.project}:${r.count}`
                : r.kind === "parent"
                  ? `${r.agent.id}@${rowDepth(r)}${r.waitsFor ? `(waits on ${r.waitsFor})` : ""}`
                  : `${r.kind}`
        );

    it("nests a run under the agent that started it and a run its agent started one level further, in roster order", () => {
        const agents = [
            started("r2", "working"),
            vm("other", "idle", WAVE),
            started("r1", "working"),
            vm("p", "idle", WAVE),
            started("r3", "idle"),
        ];
        const rows = build(agents, withOrigins({ r1: "p", r2: "r1", r3: "p" }));
        expect(shape(rows)).toEqual(["waveterm:5", "other@0", "p@0", "r1@1", "r2@2", "r3@1"]);
        expect(rows.find((r) => r.kind === "parent" && r.agent.id === "r2")).toMatchObject({ nested: true, depth: 2 });
    });

    it("leaves a run started from the cockpit, or from a tab gone from the roster, a top-level row in its own folder", () => {
        const agents = [vm("p", "idle", WAVE), started("cockpit", "working"), started("orphan", "working", LOOM)];
        expect(shape(build(agents, withOrigins({ orphan: "gone" })))).toEqual([
            "waveterm:2",
            "p@0",
            "cockpit@0",
            "loom:1",
            "orphan@0",
        ]);
    });

    it("nests a run working in another project under its origin, counted in the origin's folder", () => {
        const agents = [vm("p", "idle", WAVE), started("r", "working", LOOM)];
        const rows = build(agents, withOrigins({ r: "p" }));
        expect(shape(rows)).toEqual(["waveterm:2", "p@0", "r@1"]);
        expect(rows[0]).toMatchObject({ kind: "group", count: 2, running: 1 });
    });

    it("keeps every agent on a loop of origins a top-level row", () => {
        const agents = [started("a", "idle"), started("b", "idle"), started("c", "idle")];
        expect(shape(build(agents, withOrigins({ a: "b", b: "a", c: "a" })))).toEqual([
            "waveterm:3",
            "a@0",
            "b@0",
            "c@0",
        ]);
    });

    it("nests nothing under a run's row: a run's lead started a quick run, which stays a top-level row", () => {
        const run: RunInfo = {
            runId: "lead-run",
            channelId: "ch",
            title: "t",
            project: "waveterm",
            dag: { oid: "dag-1", runid: "lead-run", tasks: [] } as TaskGroup,
        };
        const agents = [{ ...vm("lead", "working", WAVE), project: "waveterm" }, started("r", "working")];
        const lineage = withOrigins(
            { r: "lead" },
            {
                roles: { lead: { kind: "lead", runId: "lead-run" } },
                runs: { "lead-run": run },
            }
        );
        expect(build(agents, lineage).map((r) => r.kind)).toEqual(["group", "lead", "parent"]);
        expect(build(agents, lineage).find((r) => r.kind === "parent")).not.toHaveProperty("depth");
    });

    it("counts a nested run's asking agent in the group's attn and places it in the focus order right after its origin", () => {
        const agents = [started("r", "asking"), vm("a", "idle", WAVE), vm("p", "idle", WAVE)];
        const rows = build(agents, withOrigins({ r: "p" }));
        expect(rows[0]).toMatchObject({ kind: "group", count: 3, attn: 1 });
        expect(selectableRowIds(rows)).toEqual(["a", "p", "r"]);
    });

    it("puts the runs an agent started before the agents waiting on it, and nests a waiter's run two levels in", () => {
        const agents = [
            vm("p", "idle", WAVE),
            vm("w", "idle", WAVE),
            started("r", "working"),
            started("rw", "working"),
        ];
        const rows = build(agents, withOrigins({ r: "p", rw: "w" }), new Map([["w", "p"]]));
        expect(shape(rows)).toEqual(["waveterm:4", "p@0", "r@1", "w@1", "rw@2"]);
    });

    it("nests the run of a waiter down a chain one level under that waiter", () => {
        const agents = [vm("p", "idle", WAVE), vm("w", "idle", WAVE), vm("x", "idle", WAVE), started("rx", "working")];
        const waits = new Map([
            ["w", "p"],
            ["x", "w"],
        ]);
        const rows = build(agents, withOrigins({ rx: "x" }), waits);
        expect(shape(rows)).toEqual(["waveterm:4", "p@0", "w@1", "x@2", "rx@3"]);
    });

    it("a nested run that waits on another agent stays under its origin and names whom it waits on", () => {
        const agents = [vm("p", "idle", WAVE), vm("q", "idle", WAVE), started("r", "working")];
        expect(shape(build(agents, withOrigins({ r: "p" }), new Map([["r", "q"]])))).toEqual([
            "waveterm:3",
            "p@0",
            "r@1(waits on q)",
            "q@0",
        ]);
    });

    it("nests a run under the working agent of an active pair, and does not take a judge out of its pair", () => {
        const pair: PairInfo = {
            id: "p1",
            project: "waveterm",
            worker: { tab: "w", name: "w", harness: "claude" },
            judges: [{ tab: "j", name: "j", harness: "claude" }],
            state: "relaying",
            stopreason: "",
            owed: false,
            messagecount: 0,
            lastts: 0,
            updatedts: 0,
        };
        const agents = [vm("p", "idle", WAVE), vm("w", "idle", WAVE), started("j", "idle"), started("r", "working")];
        const rows = build(agents, withOrigins({ j: "p", r: "w" }), new Map(), { list: [pair], resting: [] });
        expect(rows.map((r) => (r.kind === "parent" ? `${r.agent.id}@${rowDepth(r)}` : r.kind))).toEqual([
            "group",
            "p@0",
            "w@0",
            "r@1",
        ]);
    });
});

// a worker an agent started with `wsh agents start`: a plain agent with no run, whose tab names its parent
// (AgentVM.parentTabId), which lineageOf turns into an origin like a quick run's
describe("buildAgentTree with workers an agent started", () => {
    const worker = (id: string, parentTabId: string, state: AgentVM["state"] = "working", path = WAVE): AgentVM => ({
        ...vm(id, state, path),
        parentTabId,
    });
    const noReads = { run: () => undefined, dag: () => undefined, block: () => undefined, digests: {} };
    const build = (agents: AgentVM[]) =>
        buildAgentTree(
            agents,
            agents.map((a) => a.id),
            lineageOf(agents, noReads)
        );
    const shape = (rows: AgentTreeRow[]) =>
        rows.map((r) =>
            r.kind === "group"
                ? `${r.project}:${r.count}`
                : r.kind === "parent"
                  ? `${r.agent.id}@${rowDepth(r)}`
                  : r.kind
        );

    it("nests a worker under the agent that started it, and the worker's own worker one level further", () => {
        const agents = [worker("ww", "w"), vm("other", "idle", WAVE), worker("w", "p"), vm("p", "idle", WAVE)];
        const rows = build(agents);
        expect(shape(rows)).toEqual(["waveterm:4", "other@0", "p@0", "w@1", "ww@2"]);
        expect(rows.find((r) => r.kind === "parent" && r.agent.id === "ww")).toMatchObject({ nested: true, depth: 2 });
    });

    it("leaves a worker whose parent's tab is gone from the roster a top-level row", () => {
        const agents = [vm("p", "idle", WAVE), worker("orphan", "closed-tab", "idle"), worker("w", "p")];
        expect(shape(build(agents))).toEqual(["waveterm:3", "p@0", "w@1", "orphan@0"]);
    });

    it("leaves every agent on a loop of parents a top-level row", () => {
        const agents = [worker("a", "b"), worker("b", "a"), worker("c", "a")];
        expect(shape(build(agents))).toEqual(["waveterm:3", "a@0", "b@0", "c@0"]);
    });

    it("counts a nested worker in its parent's folder and its asking in the group, whatever its own project", () => {
        const agents = [vm("p", "idle", WAVE), worker("w", "p", "asking", LOOM)];
        const rows = build(agents);
        expect(rows[0]).toMatchObject({ kind: "group", project: "waveterm", count: 2, attn: 1 });
        expect(selectableRowIds(rows)).toEqual(["p", "w"]);
    });
});

describe("rowDepth", () => {
    it("reads a run's depth, else one level for a nested row, else the top", () => {
        expect(rowDepth({ nested: true, depth: 3 })).toBe(3);
        expect(rowDepth({ nested: true })).toBe(1);
        expect(rowDepth({})).toBe(0);
    });
});

// a conductor: the agent bound to an initiative, whose orchestrator runs (and those of its workers) are stamped with that
// initiative (RunInfo.conductorEffort) and nest under its row
describe("buildAgentTree with a conductor's runs", () => {
    const EFF = "eff-1";
    const task = (id: string, state: string, more: Partial<TaskNode> = {}): TaskNode =>
        ({ id, label: id, state, ...more }) as TaskNode;
    // a run stamped with the conductor's initiative; `dag` adds to its dag
    const run = (
        runId: string,
        tasks: TaskNode[],
        more: Partial<RunInfo> = {},
        dag: Partial<TaskGroup> = {}
    ): RunInfo => ({
        runId,
        channelId: "ch",
        title: runId,
        project: "waveterm",
        dag: { oid: `dag-${runId}`, runid: runId, tasks, ...dag } as TaskGroup,
        conductorEffort: EFF,
        ...more,
    });
    // done with nothing to land: complete (runComplete)
    const finished = (runId: string, tasks: TaskNode[] = [task("t-1", "done")], more: Partial<RunInfo> = {}) =>
        run(runId, tasks, { status: "done", ...more }, { status: "done" });
    const agent = (id: string, state: AgentVM["state"] = "idle", more: Partial<AgentVM> = {}): AgentVM => ({
        ...vm(id, state),
        project: "waveterm",
        ...more,
    });
    const conductor = (id: string, more: Partial<AgentVM> = {}) =>
        agent(id, "idle", { conductor: true, effortId: EFF, ...more });
    const lead = (id: string, state: AgentVM["state"] = "idle", more: Partial<AgentVM> = {}) => agent(id, state, more);
    const lineage = (runs: RunInfo[], roles: Lineage["roles"], origins?: Record<string, string>): Lineage => ({
        roles,
        runs: Object.fromEntries(runs.map((r) => [r.runId, r])),
        ...(origins != null ? { origins } : {}),
    });
    const leads = (...pairs: [string, string][]): Lineage["roles"] =>
        Object.fromEntries(pairs.map(([id, runId]) => [id, { kind: "lead" as const, runId }]));
    const folds = (more: Partial<TreeFolds> = {}): TreeFolds => ({
        collapsed: new Set(),
        doneOpen: new Map(),
        queuedOpen: new Set(),
        extrasOpen: new Set(),
        ...more,
    });
    const build = (agents: AgentVM[], lin: Lineage, f: TreeFolds = folds(), waits: [string, string][] = []) =>
        buildAgentTree(
            agents,
            agents.map((a) => a.id),
            lin,
            f,
            undefined,
            new Map(waits)
        );
    // each row as `kind:name@level`, where level is its `depth` (rowDepth): 0 for a row that leaves it out
    const shape = (rows: AgentTreeRow[]) =>
        rows.map((r) => {
            switch (r.kind) {
                case "group":
                    return `group:${r.project}:${r.count}:${r.attn}:${r.running}`;
                case "parent":
                    return `parent:${r.agent.id}@${rowDepth(r)}`;
                case "lead":
                    return `lead:${r.agent.id}@${rowDepth(r)}`;
                case "run":
                    return `run:${r.run.runId}@${rowDepth(r)}`;
                case "worker":
                    return `${r.nested ? "nested" : "worker"}:${r.task.id}:${r.agent?.id ?? "-"}@${rowDepth(r)}`;
                case "stage":
                    return `stage:${r.agent.id}@${rowDepth(r)}`;
                case "final":
                    return `final@${rowDepth(r)}`;
                case "done":
                case "queued":
                    return `${r.kind}:${r.count}@${rowDepth(r)}`;
                case "check":
                    return `check:${r.agent.id}`;
            }
        });
    const conductorRow = (rows: AgentTreeRow[], id = "c") =>
        rows.find((r): r is Extract<AgentTreeRow, { kind: "parent" }> => r.kind === "parent" && r.agent.id === id);

    // a run still under way with a worker, an extra tab of it, a plan reviewer, a final stage, a done task and one to
    // come (run-a, led by la); a finished one (run-b, led by lb); and one with no lead in the roster (run-r)
    const fixture = () => {
        const runA = run(
            "run-a",
            [task("t-1", "done"), task("t-2", "running", { runid: "wa2-run" }), task("t-3", "pending")],
            {},
            { status: "finalizing", final: { state: "checking", round: 1, step: "tree" } as FinalStage }
        );
        const runB = finished("run-b");
        const runR = run("run-r", [task("t-1", "running", { runid: "wr-run" })]);
        const agents = [
            conductor("c"),
            lead("lb"),
            lead("la", "working"),
            agent("wa2", "working", { runId: "wa2-run" }),
            agent("wa2x", "idle", { runId: "old-run" }),
            agent("rva", "idle"),
            agent("wr", "working", { runId: "wr-run" }),
        ];
        const roles: Lineage["roles"] = {
            ...leads(["la", "run-a"], ["lb", "run-b"]),
            wa2: { kind: "worker", leadRunId: "run-a", taskId: "t-2" },
            wa2x: { kind: "worker", leadRunId: "run-a", taskId: "t-2" },
            rva: { kind: "stage", leadRunId: "run-a", stageRole: "plan-reviewer" },
            wr: { kind: "worker", leadRunId: "run-r", taskId: "t-1" },
        };
        return { agents, lin: lineage([runA, runB, runR], roles) };
    };

    it("nests its runs, leads and leadless, under its row with their rows a level further, unfinished runs first", () => {
        const { agents, lin } = fixture();
        const rows = build(agents, lin, folds({ extrasOpen: new Set(["run-a:t-2"]) }));
        expect(shape(rows)).toEqual([
            "group:waveterm:6:0:3",
            "parent:c@0",
            "lead:la@1",
            "done:1@2",
            "worker:t-2:wa2@2",
            "nested:t-2:wa2x@3",
            "stage:rva@2",
            "final@2",
            "queued:1@2",
            "run:run-r@1",
            "worker:t-1:wr@2",
            "lead:lb@1",
            "done:1@2",
        ]);
        expect(conductorRow(rows)?.conductor).toEqual({ runs: 3, open: true, attn: 0, live: true });
    });

    it("sits every row of a nested run in the conductor's folder, whatever the run's own project", () => {
        const { agents, lin } = fixture();
        const other = agents.map((a) => (a.id === "c" ? a : { ...a, project: "loom" }));
        const loom = lineage(
            Object.values(lin.runs).map((r) => ({ ...r, project: "loom" })),
            lin.roles
        );
        const rows = build(other, loom, folds({ extrasOpen: new Set(["run-a:t-2"]) }));
        const placed = rows.filter((r) => r.kind !== "group");
        expect(placed).toHaveLength(12);
        expect(placed.every((r) => "project" in r && r.project === "waveterm")).toBe(true);
        expect(rows.filter((r) => r.kind === "group").map((r) => r.project)).toEqual(["waveterm"]);
        expect(rows[0]).toMatchObject({ kind: "group", count: 6 });
    });

    it("orders the runs not complete before the complete ones, each in the tree's order", () => {
        const runs = [finished("x1", []), run("y1", []), finished("x2", []), run("y2", [])];
        const agents = [conductor("c"), ...["x1", "y1", "x2", "y2"].map((id) => lead(`l-${id}`))];
        const rows = build(
            agents,
            lineage(runs, leads(["l-x1", "x1"], ["l-y1", "y1"], ["l-x2", "x2"], ["l-y2", "y2"]))
        );
        expect(shape(rows)).toEqual([
            "group:waveterm:5:0:0",
            "parent:c@0",
            "lead:l-y1@1",
            "lead:l-y2@1",
            "lead:l-x1@1",
            "lead:l-x2@1",
        ]);
        expect(conductorRow(rows)?.conductor).toMatchObject({ runs: 4, live: true });
    });

    it("says no run is live when every one is complete", () => {
        const rows = build([conductor("c"), lead("l")], lineage([finished("x")], leads(["l", "x"])));
        expect(conductorRow(rows)?.conductor).toEqual({ runs: 1, open: true, attn: 0, live: false });
    });

    it("puts its check rows before its runs, and the workers it started and the agents waiting on it after them", () => {
        const brainstorm = conductor("c", { builderCheck: { state: "reading", ts: 1, runId: "chk-1" } });
        const agents = [
            brainstorm,
            agent("rv", "working", { runId: "chk-1" }),
            agent("w", "idle"),
            agent("d", "idle"),
            lead("la"),
        ];
        const rows = build(agents, lineage([run("run-a", [])], leads(["la", "run-a"]), { w: "c" }), folds(), [
            ["d", "c"],
        ]);
        expect(shape(rows)).toEqual([
            "group:waveterm:5:0:1",
            "parent:c@0",
            "check:rv",
            "lead:la@1",
            "parent:w@1",
            "parent:d@1",
        ]);
    });

    it("leaves a run on the same initiative with no conductoreffort a top-level row", () => {
        const person = run("run-p", [], { conductorEffort: undefined });
        const agents = [conductor("c"), lead("lp"), lead("la")];
        const rows = build(agents, lineage([person, run("run-a", [])], leads(["lp", "run-p"], ["la", "run-a"])));
        expect(shape(rows)).toEqual(["group:waveterm:3:0:0", "parent:c@0", "lead:la@1", "lead:lp@0"]);
        expect(rows.find((r) => r.kind === "lead" && r.agent.id === "lp")).not.toHaveProperty("depth");
        expect(conductorRow(rows)?.conductor).toMatchObject({ runs: 1 });
    });

    it("leaves a run top-level while no agent holds it: no conductor on the roster, one of another initiative, or none", () => {
        const lin = lineage([run("run-a", [])], leads(["la", "run-a"]));
        const cases: { why: string; others: AgentVM[]; fold: boolean }[] = [
            { why: "no conductor on the roster", others: [], fold: false },
            { why: "bound to another initiative", others: [conductor("c", { effortId: "eff-2" })], fold: true },
            { why: "bound to it, but no conductor", others: [agent("c", "idle", { effortId: EFF })], fold: false },
            { why: "a conductor of no initiative", others: [conductor("c", { effortId: undefined })], fold: false },
        ];
        for (const { why, others, fold } of cases) {
            const rows = build([...others, lead("la")], lin);
            const head = rows.find((r) => r.kind === "lead");
            expect(head, why).toMatchObject({ kind: "lead", run: { runId: "run-a" } });
            expect(head, why).not.toHaveProperty("depth");
            // the one that is a conductor of another initiative holds its own, none
            expect(conductorRow(rows)?.conductor, why).toEqual(
                fold ? { runs: 0, open: true, attn: 0, live: false } : undefined
            );
        }
    });

    it("holds nothing for a conductor tab that has no plain row: it leads a run itself", () => {
        const lin = lineage([run("run-a", []), run("run-c", [])], leads(["la", "run-a"], ["c", "run-c"]));
        const rows = build([conductor("c"), lead("la")], lin);
        expect(shape(rows)).toEqual(["group:waveterm:2:0:0", "lead:c@0", "lead:la@0"]);
    });

    it("lets only the first of two tabs bound to one initiative hold its runs", () => {
        const lin = lineage([run("run-a", [])], leads(["la", "run-a"]));
        const first = build([conductor("c1"), conductor("c2"), lead("la")], lin);
        expect(shape(first)).toEqual(["group:waveterm:3:0:0", "parent:c1@0", "lead:la@1", "parent:c2@0"]);
        expect(conductorRow(first, "c1")?.conductor).toMatchObject({ runs: 1 });
        expect(conductorRow(first, "c2")).not.toHaveProperty("conductor");
        // the tree's order decides, not the run's: the run goes to whichever of them `order` puts first
        const agents = [conductor("c1"), conductor("c2"), lead("la")];
        const swapped = buildAgentTree(agents, ["c2", "c1", "la"], lin);
        expect(shape(swapped)).toEqual(["group:waveterm:3:0:0", "parent:c2@0", "lead:la@1", "parent:c1@0"]);
        expect(conductorRow(swapped, "c1")).not.toHaveProperty("conductor");
    });

    it("holds its runs one level under its row when that row is under the agent that started it", () => {
        const { agents, lin } = fixture();
        const nested = lineage(Object.values(lin.runs), lin.roles, { c: "p" });
        const rows = build([agent("p"), ...agents], nested);
        expect(shape(rows).slice(0, 8)).toEqual([
            "group:waveterm:7:0:3",
            "parent:p@0",
            "parent:c@1",
            "lead:la@2",
            "done:1@3",
            "worker:t-2:wa2@3",
            "stage:rva@3",
            "final@3",
        ]);
        expect(conductorRow(rows)).toMatchObject({ nested: true, depth: 1, conductor: { runs: 3 } });
    });

    it("holds its runs one level under its row when that row is under the agent it waits on", () => {
        const { agents, lin } = fixture();
        const rows = build([agent("p"), ...agents], lin, folds(), [["c", "p"]]);
        expect(shape(rows).slice(0, 7)).toEqual([
            "group:waveterm:7:0:3",
            "parent:p@0",
            "parent:c@1",
            "lead:la@2",
            "done:1@3",
            "worker:t-2:wa2@3",
            "stage:rva@3",
        ]);
        expect(conductorRow(rows)).toMatchObject({ nested: true, conductor: { runs: 3 } });
    });

    it("sets the runs of a conductor nested two levels down, deeper by one per link", () => {
        const lin = lineage([run("run-a", [task("t-1", "running", { runid: "w-run" })])], {
            ...leads(["la", "run-a"]),
            w: { kind: "worker", leadRunId: "run-a", taskId: "t-1" },
        });
        const agents = [agent("p"), agent("q"), conductor("c"), lead("la"), agent("w", "idle", { runId: "w-run" })];
        const rows = build(agents, lin, folds(), [
            ["q", "p"],
            ["c", "q"],
        ]);
        expect(shape(rows)).toEqual([
            "group:waveterm:5:0:0",
            "parent:p@0",
            "parent:q@1",
            "parent:c@2",
            "lead:la@3",
            "worker:t-1:w@4",
        ]);
    });

    it("counts a run in the conductor's folder when the run's project differs, and asks nothing of a folder for it", () => {
        const stray = run("run-x", [task("t-1", "running", { runid: "wx-run" })], { project: "loom" });
        const agents = [
            conductor("c"),
            lead("lx", "asking", { project: "loom" }),
            agent("wx", "working", { project: "", runId: "wx-run", transcriptPath: LOOM }),
        ];
        const rows = build(
            agents,
            lineage([stray], { ...leads(["lx", "run-x"]), wx: { kind: "worker", leadRunId: "run-x", taskId: "t-1" } })
        );
        expect(shape(rows)).toEqual(["group:waveterm:3:1:1", "parent:c@0", "lead:lx@1", "worker:t-1:wx@2"]);
        expect(rows.filter((r) => r.kind === "group")).toHaveLength(1);
        for (const r of rows.slice(1)) {
            expect(r).toMatchObject({ project: "waveterm" });
        }
        expect(conductorRow(rows)?.conductor).toMatchObject({ runs: 1, attn: 1 });
    });

    describe("folded", () => {
        const shut = (extra: string[] = []) => folds({ collapsed: new Set(["c", ...extra]) });
        const asking = () => {
            const { agents, lin } = fixture();
            return { agents: agents.map((a) => (a.id === "wa2" ? { ...a, state: "asking" as const } : a)), lin };
        };

        it("draws none of its runs' rows, and says what waits on you inside them", () => {
            const { agents, lin } = asking();
            const rows = build(agents, lin, shut());
            expect(shape(rows)).toEqual(["group:waveterm:6:1:2", "parent:c@0"]);
            expect(conductorRow(rows)?.conductor).toEqual({ runs: 3, open: false, attn: 1, live: true });
        });

        it("adds the leads that are asking to what waits on you", () => {
            const { agents, lin } = asking();
            const lit = agents.map((a) => (a.id === "la" ? { ...a, state: "asking" as const } : a));
            expect(conductorRow(build(lit, lin, shut()))?.conductor).toMatchObject({ attn: 2 });
        });

        it("leaves the group's counts as they are with the runs shown", () => {
            const { agents, lin } = asking();
            const [shown, folded] = [build(agents, lin), build(agents, lin, shut())];
            expect(folded[0]).toEqual(shown[0]);
            expect(shown[0]).toMatchObject({ kind: "group", count: 6, attn: 1 });
        });

        it("folds a nested run's own rows by its run id, the conductor's open", () => {
            const { agents, lin } = fixture();
            const rows = build(agents, lin, folds({ collapsed: new Set(["run-a"]) }));
            expect(shape(rows).slice(1, 5)).toEqual(["parent:c@0", "lead:la@1", "run:run-r@1", "worker:t-1:wr@2"]);
            expect(rows.find((r) => r.kind === "lead" && r.agent.id === "la")).toMatchObject({ open: false });
            expect(conductorRow(rows)?.conductor).toMatchObject({ open: true });
        });
    });

    it("gives a conductor with no runs a fold of none", () => {
        const rows = build([conductor("c")], lineage([], {}));
        expect(shape(rows)).toEqual(["group:waveterm:1:0:0", "parent:c@0"]);
        expect(conductorRow(rows)?.conductor).toEqual({ runs: 0, open: true, attn: 0, live: false });
    });

    it("leaves every row of a top-level run, and every agent that is no conductor, as it was", () => {
        const lin = lineage(
            [run("run-a", [task("t-1", "running", { runid: "w-run" })], { conductorEffort: undefined })],
            {
                ...leads(["la", "run-a"]),
                w: { kind: "worker", leadRunId: "run-a", taskId: "t-1" },
            }
        );
        const rows = build([agent("p"), lead("la"), agent("w", "idle", { runId: "w-run" })], lin);
        expect(shape(rows)).toEqual(["group:waveterm:3:0:0", "parent:p@0", "lead:la@0", "worker:t-1:w@0"]);
        for (const r of rows) {
            expect(r).not.toHaveProperty("depth");
            expect(r).not.toHaveProperty("conductor");
        }
    });

    it("puts its runs under it whichever side of it the roster lists them", () => {
        const { agents, lin } = fixture();
        const [c, ...rest] = agents;
        // the roster lists the conductor last, so the runs come first in it; their rows still go under the conductor's
        const rows = build([...rest, c], lin);
        expect(shape(rows)).toEqual([
            "group:waveterm:6:0:3",
            "parent:c@0",
            "lead:la@1",
            "done:1@2",
            "worker:t-2:wa2@2",
            "stage:rva@2",
            "final@2",
            "queued:1@2",
            "run:run-r@1",
            "worker:t-1:wr@2",
            "lead:lb@1",
            "done:1@2",
        ]);
    });
});

// the orchestrator run a brainstorm's Approve started (brainstorm.json `run`), which carries no origin tab: it nests under
// the brainstorming agent's row
describe("buildAgentTree with a brainstorm's run", () => {
    const task = (id: string, state: string, more: Partial<TaskNode> = {}): TaskNode =>
        ({ id, label: id, state, ...more }) as TaskNode;
    const run = (runId: string, more: Partial<RunInfo> = {}): RunInfo => ({
        runId,
        channelId: "ch",
        title: runId,
        project: "waveterm",
        dag: {
            oid: `dag-${runId}`,
            runid: runId,
            tasks: [task("t-1", "running", { runid: "w-run" }), task("t-2", "pending")],
        } as TaskGroup,
        ...more,
    });
    const agent = (id: string, state: AgentVM["state"] = "idle", more: Partial<AgentVM> = {}): AgentVM => ({
        ...vm(id, state),
        project: "waveterm",
        ...more,
    });
    const roster = () => [
        agent("la", "working"),
        agent("w", "working", { runId: "w-run" }),
        agent("x"),
        agent("bs", "idle", { project: "loom" }),
    ];
    const lineage = (r: RunInfo = run("run-a")): Lineage => ({
        roles: {
            la: { kind: "lead", runId: r.runId },
            w: { kind: "worker", leadRunId: r.runId, taskId: "t-1" },
        },
        runs: { [r.runId]: r },
    });
    const build = (agents: AgentVM[], lin: Lineage, owners: [string, string][], waits: [string, string][] = []) =>
        buildAgentTree(
            agents,
            agents.map((a) => a.id),
            lin,
            undefined,
            undefined,
            new Map(waits),
            undefined,
            new Map(owners)
        );
    const shape = (rows: AgentTreeRow[]) =>
        rows.map((r) => {
            switch (r.kind) {
                case "group":
                    return `group:${r.project}:${r.count}:${r.attn}:${r.running}`;
                case "parent":
                    return `parent:${r.agent.id}@${rowDepth(r)}${r.brainstormRun ? `>${r.brainstormRun}` : ""}`;
                case "lead":
                    return `lead:${r.agent.id}@${rowDepth(r)}`;
                case "worker":
                    return `worker:${r.task.id}@${rowDepth(r)}`;
                default:
                    return `${r.kind}@${"depth" in r ? (r.depth ?? 0) : 0}`;
            }
        });

    it("nests the run under the agent's row, in the agent's folder, whichever side of it the roster lists it", () => {
        expect(shape(build(roster(), lineage(), [["run-a", "bs"]]))).toEqual([
            "group:waveterm:1:0:0",
            "parent:x@0",
            "group:loom:3:0:2",
            "parent:bs@0>run-a",
            "lead:la@1",
            "worker:t-1@2",
            "queued@2",
        ]);
    });

    it("leaves the run a top-level row while no brainstorm names it, or its agent has no row", () => {
        const top = ["group:waveterm:3:0:2", "lead:la@0", "worker:t-1@0", "queued@0", "parent:x@0"];
        expect(shape(build(roster(), lineage(), [])).slice(0, 5)).toEqual(top);
        const withoutBs = roster().filter((a) => a.id !== "bs");
        expect(shape(build(withoutBs, lineage(), [["run-a", "bs"]]))).toEqual(top);
    });

    it("goes one level under the agent's row wherever that row is drawn", () => {
        const agents = roster().map((a) => (a.id === "bs" ? { ...a, project: "waveterm" } : a));
        expect(shape(build(agents, lineage(), [["run-a", "bs"]], [["bs", "x"]]))).toEqual([
            "group:waveterm:4:0:2",
            "parent:x@0",
            "parent:bs@1>run-a",
            "lead:la@2",
            "worker:t-1@3",
            "queued@3",
        ]);
    });

    it("leaves a conductor's run under its conductor", () => {
        const r = run("run-a", { conductorEffort: "eff-1" });
        const agents = [...roster(), agent("c", "idle", { conductor: true, effortId: "eff-1" })];
        const rows = shape(build(agents, lineage(r), [["run-a", "bs"]]));
        expect(rows).toContain("parent:bs@0");
        expect(rows.slice(rows.indexOf("parent:c@0"), rows.indexOf("parent:c@0") + 2)).toEqual([
            "parent:c@0",
            "lead:la@1",
        ]);
    });
});

describe("buildAgentTree with a builder check", () => {
    // the brainstorming agent's tab names its check's run (brainstorm:checkrun); the reviewer's tab is that run's
    const brainstorm = (state: BuilderCheckRecord["state"], runId = "chk-1"): AgentVM => ({
        ...vm("bs", "idle", WAVE),
        builderCheck: { state, ts: 1, runId },
    });
    const reviewer = (state: AgentVM["state"] = "working", path = WAVE): AgentVM => ({
        ...vm("rv", state, path),
        runId: "chk-1",
    });
    const shape = (rows: AgentTreeRow[]) =>
        rows.map((r) =>
            r.kind === "group"
                ? `group:${r.project}:${r.count}:${r.attn}:${r.running}`
                : r.kind === "check"
                  ? `  check:${r.agent.id}:${r.state}`
                  : `${r.kind}:${"agent" in r ? r.agent?.id : ""}`
        );

    it("nests the reviewer under the brainstorm that started it, wherever the roster orders it", () => {
        const rows = buildAgentTree(
            [reviewer(), vm("other", "idle", WAVE), brainstorm("reading")],
            ["rv", "other", "bs"]
        );
        expect(shape(rows)).toEqual(["group:waveterm:3:0:1", "parent:other", "parent:bs", "  check:rv:reading"]);
    });

    it("folds the reviewer into the brainstorm's row once the check answers or fails, still counted in its folder", () => {
        for (const state of ["answered", "failed"] as const) {
            const rows = buildAgentTree([brainstorm(state), reviewer("idle")], ["bs", "rv"]);
            expect(shape(rows)).toEqual(["group:waveterm:2:0:0", "parent:bs"]);
            expect(rows[1]).toMatchObject({ checks: { states: [state], open: false, key: "chk-1" } });
        }
    });

    it("shows a settled reviewer the person unfolded, until a new check starts", () => {
        const opened = (key: string): TreeFolds => ({
            collapsed: new Set(),
            doneOpen: new Map(),
            queuedOpen: new Set(),
            extrasOpen: new Set(),
            checksOpen: new Map([["bs", { open: true, key }]]),
        });
        const settled = [brainstorm("answered"), reviewer("idle")];
        const rows = buildAgentTree(settled, ["bs", "rv"], undefined, opened("chk-1"));
        expect(shape(rows)).toEqual(["group:waveterm:2:0:0", "parent:bs", "  check:rv:answered"]);
        const stale = buildAgentTree(settled, ["bs", "rv"], undefined, opened("chk-0"));
        expect(shape(stale)).toEqual(["group:waveterm:2:0:0", "parent:bs"]);
    });

    it("shows a reading reviewer the person folded only once it is folded against this check", () => {
        const folds: TreeFolds = {
            collapsed: new Set(),
            doneOpen: new Map(),
            queuedOpen: new Set(),
            extrasOpen: new Set(),
            checksOpen: new Map([["bs", { open: false, key: "chk-1" }]]),
        };
        const rows = buildAgentTree([brainstorm("reading"), reviewer()], ["bs", "rv"], undefined, folds);
        expect(shape(rows)).toEqual(["group:waveterm:2:0:1", "parent:bs"]);
        expect(rows[1]).toMatchObject({ checks: { states: ["reading"], open: false } });
    });

    it("keeps a settled reviewer shown while it asks or holds the focus", () => {
        const asking = buildAgentTree([brainstorm("answered"), reviewer("asking")], ["bs", "rv"]);
        expect(shape(asking)).toEqual(["group:waveterm:2:1:0", "parent:bs", "  check:rv:answered"]);
        const settled = [brainstorm("answered"), reviewer("idle")];
        const focused = buildAgentTree(settled, ["bs", "rv"], undefined, undefined, "rv");
        expect(shape(focused)).toEqual(["group:waveterm:2:0:0", "parent:bs", "  check:rv:answered"]);
    });

    it("gives the reviewer its own row once the brainstorm's tab is gone", () => {
        const rows = buildAgentTree([reviewer(), vm("other", "idle", WAVE)], ["rv", "other"]);
        expect(shape(rows)).toEqual(["group:waveterm:2:0:1", "parent:rv", "parent:other"]);
    });

    it("gives the reviewer its own row when the brainstorm's record names another check", () => {
        const rows = buildAgentTree([brainstorm("reading", "chk-2"), reviewer()], ["bs", "rv"]);
        expect(shape(rows)).toEqual(["group:waveterm:2:0:1", "parent:bs", "parent:rv"]);
    });

    it("counts the reviewer in the brainstorm's group, and in its attn while it asks", () => {
        const rows = buildAgentTree([brainstorm("reading"), reviewer("asking")], ["bs", "rv"]);
        expect(shape(rows)).toEqual(["group:waveterm:2:1:0", "parent:bs", "  check:rv:reading"]);
    });

    it("draws the reviewer in the brainstorm's group, leaving no group for its own project", () => {
        const rows = buildAgentTree([brainstorm("reading"), reviewer("working", LOOM)], ["rv", "bs"]);
        expect(shape(rows)).toEqual(["group:waveterm:2:0:1", "parent:bs", "  check:rv:reading"]);
    });

    it("leaves the reviewer its own row when the brainstorm's row is a run's", () => {
        const r: RunInfo = { runId: "run-1", channelId: "ch", title: "t", project: "waveterm" };
        const rows = buildAgentTree([brainstorm("reading"), reviewer()], ["bs", "rv"], {
            roles: { bs: { kind: "lead", runId: "run-1" } },
            runs: { "run-1": r },
        });
        expect(shape(rows)).toEqual(["group:waveterm:2:0:1", "lead:bs", "parent:rv"]);
    });

    it("drops the checks, chip and rows, once a run the brainstorm started after them is under way", () => {
        const started = (createdTs: number): RunInfo => ({
            runId: "run-1",
            channelId: "ch",
            title: "t",
            project: "loom",
            originId: "bs",
            createdTs,
        });
        const lineage = (createdTs: number) => ({ roles: {}, runs: { "run-1": started(createdTs) } });
        const after = buildAgentTree([brainstorm("answered"), reviewer("idle")], ["bs", "rv"], lineage(2));
        expect(shape(after)).toEqual(["group:waveterm:1:0:0", "parent:bs"]);
        expect(after[1]).not.toHaveProperty("checks");
        // a run from before this check (an earlier brainstorm's) leaves it be
        const before = buildAgentTree([brainstorm("answered"), reviewer("idle")], ["bs", "rv"], lineage(0));
        expect(before[1]).toMatchObject({ checks: { states: ["answered"] } });
    });

    it("still shows a check behind a started run while it asks or holds the focus", () => {
        const lineage = {
            roles: {},
            runs: {
                "run-1": { runId: "run-1", channelId: "ch", title: "t", project: "loom", originId: "bs", createdTs: 2 },
            },
        };
        const asking = buildAgentTree([brainstorm("answered"), reviewer("asking")], ["bs", "rv"], lineage);
        expect(shape(asking)).toEqual(["group:waveterm:2:1:0", "parent:bs", "  check:rv:answered"]);
        const focused = buildAgentTree(
            [brainstorm("answered"), reviewer("idle")],
            ["bs", "rv"],
            lineage,
            undefined,
            "rv"
        );
        expect(shape(focused)).toEqual(["group:waveterm:2:0:0", "parent:bs", "  check:rv:answered"]);
    });

    it("keeps the reviewer right under its brainstorm when that agent itself nests under one it waits on", () => {
        const agents = [vm("a", "idle", WAVE), brainstorm("reading"), reviewer()];
        const rows = buildAgentTree(agents, ["a", "bs", "rv"], undefined, undefined, undefined, new Map([["bs", "a"]]));
        expect(shape(rows)).toEqual(["group:waveterm:3:0:1", "parent:a", "parent:bs", "  check:rv:reading"]);
        expect(rows[2]).toMatchObject({ kind: "parent", nested: true });
    });
});

describe("buildAgentTree with a brainstorm judge", () => {
    // the brainstorming agent's tab names its judge's run (brainstorm:judgerun) as it names its check's
    const brainstorm = (judge?: BuilderCheckRecord, check?: BuilderCheckRecord): AgentVM => ({
        ...vm("bs", "idle", WAVE),
        ...(judge ? { brainstormJudge: judge } : {}),
        ...(check ? { builderCheck: check } : {}),
    });
    const session = (id: string, runId: string, state: AgentVM["state"] = "working"): AgentVM => ({
        ...vm(id, state, WAVE),
        runId,
    });
    const shape = (rows: AgentTreeRow[]) =>
        rows.map((r) =>
            r.kind === "group"
                ? `group:${r.project}:${r.count}:${r.attn}`
                : r.kind === "check"
                  ? `  check:${r.agent.id}:${r.stageRole}:${r.state}`
                  : `${r.kind}:${"agent" in r ? r.agent?.id : ""}`
        );

    it("nests the judge's session under the agent whose record names its run, with the judge's role and state", () => {
        const rows = buildAgentTree(
            [session("jd", "jdg-1"), brainstorm({ state: "reading", ts: 1, runId: "jdg-1" })],
            ["jd", "bs"]
        );
        expect(shape(rows)).toEqual(["group:waveterm:2:0", "parent:bs", "  check:jd:brainstorm-judge:reading"]);
        for (const state of ["answered", "failed", "stopped"] as const) {
            const later = buildAgentTree(
                [brainstorm({ state, ts: 1, runId: "jdg-1" }), session("jd", "jdg-1", "idle")],
                ["bs", "jd"]
            );
            expect(shape(later)).toEqual(["group:waveterm:2:0", "parent:bs"]);
            expect(later[1]).toMatchObject({ checks: { states: [state], open: false, key: "jdg-1" } });
        }
    });

    it("nests both sessions under one agent that holds both records, each with its own role and state", () => {
        const rows = buildAgentTree(
            [
                session("rv", "chk-1"),
                session("jd", "jdg-1"),
                brainstorm({ state: "answered", ts: 1, runId: "jdg-1" }, { state: "reading", ts: 1, runId: "chk-1" }),
            ],
            ["rv", "jd", "bs"]
        );
        expect(shape(rows)).toEqual([
            "group:waveterm:3:0",
            "parent:bs",
            "  check:rv:builder-check:reading",
            "  check:jd:brainstorm-judge:answered",
        ]);
    });

    it("gives the judge's session a plain row once the brainstorming agent is gone", () => {
        const rows = buildAgentTree([session("jd", "jdg-1"), vm("other", "idle", WAVE)], ["jd", "other"]);
        expect(shape(rows)).toEqual(["group:waveterm:2:0", "parent:jd", "parent:other"]);
    });

    it("counts the judge in the agent's group, and in its attn while it asks", () => {
        const rows = buildAgentTree(
            [brainstorm({ state: "reading", ts: 1, runId: "jdg-1" }), session("jd", "jdg-1", "asking")],
            ["bs", "jd"]
        );
        expect(shape(rows)).toEqual(["group:waveterm:2:1", "parent:bs", "  check:jd:brainstorm-judge:reading"]);
    });
});

describe("buildAgentTree with a pair", () => {
    const NOLIN: Lineage = { roles: {}, runs: {} };
    const pairInfo = (judges: string[], extra: Partial<PairInfo> = {}): PairInfo => ({
        id: "p1",
        project: "waveterm",
        worker: { tab: "w", name: "w", harness: "claude" },
        judges: judges.map((tab) => ({ tab, name: tab, harness: "claude" })),
        state: "relaying",
        stopreason: "",
        owed: false,
        messagecount: 0,
        lastts: 0,
        updatedts: 0,
        ...extra,
    });
    const resting = (tab: string, workertab = "w", workersession?: string): PairResting => ({
        tab,
        name: tab,
        workertab,
        pairid: "old",
        ts: 1,
        workersession,
    });
    const asleep = (a: AgentVM): AgentVM => ({ ...a, sleeping: { since: 1, freedBytes: 0 } });
    const build = (
        agents: AgentVM[],
        list: PairInfo[],
        rest: PairResting[] = [],
        opts: { lineage?: Lineage; waits?: ReadonlyMap<string, string>; starting?: StartingJudge[] } = {}
    ) =>
        buildAgentTree(
            agents,
            agents.map((a) => a.id),
            opts.lineage ?? NOLIN,
            undefined,
            undefined,
            opts.waits ?? new Map(),
            { list, resting: rest, starting: opts.starting }
        );
    // the worker's row carries its pair's judges in brackets; a judge has a row of its own only where it shows
    const shape = (rows: AgentTreeRow[]) =>
        rows.map((r) =>
            r.kind === "parent"
                ? `${r.nested ? "  " : ""}${r.agent.id}${r.pair ? `[${r.pair.pairId}:${r.pair.judges.map((j) => j.id).join(",")}]` : ""}`
                : r.kind
        );

    it("keeps the working agent a plain row in its own place with its pair on it, and gives the judge no row", () => {
        const agents = [vm("x", "idle", WAVE), vm("w", "working", WAVE), vm("j", "idle", WAVE), vm("y", "idle", WAVE)];
        const rows = build(agents, [pairInfo(["j"])]);
        expect(shape(rows)).toEqual(["group", "x", "w[p1:j]", "y"]);
    });

    it("gives a judge being launched no row from the click on, and its worker a pair still being made", () => {
        // before the launch has made a tab: the worker's line says the judge is starting
        expect(shape(build([vm("w", "idle", WAVE)], [], [], { starting: [{ key: 1, worker: "w" }] }))).toEqual([
            "group",
            "w[:]",
        ]);
        // its tab booting, then reported in: still no row of its own, and it counts in the worker's folder
        const agents = [vm("w", "idle", WAVE), vm("j", "working", WAVE), vm("y", "idle", WAVE)];
        const rows = build(agents, [], [], { starting: [{ key: 1, worker: "w", judge: "j" }] });
        expect(shape(rows)).toEqual(["group", "w[:j]", "y"]);
        expect(rows[0]).toMatchObject({ count: 3, running: 1 });
    });

    it("lets the real pair take a starting judge's place, and adds a second judge to a worker's pair", () => {
        const agents = [vm("w", "idle", WAVE), vm("j", "idle", WAVE), vm("k", "idle", WAVE)];
        // the pair is listed before the starting entry goes: one line, the pair's
        expect(
            shape(build(agents, [pairInfo(["j"])], [], { starting: [{ key: 1, worker: "w", judge: "j" }] }))
        ).toEqual(["group", "w[p1:j]", "k"]);
        // a + beside the Pair button: the new judge joins the pair's line while it starts
        expect(
            shape(build(agents, [pairInfo(["j"])], [], { starting: [{ key: 2, worker: "w", judge: "k" }] }))
        ).toEqual(["group", "w[p1:j,k]"]);
    });

    it("leaves a judge being launched a plain row where its worker has none of its own", () => {
        // an engine run's worker: its row is the run's
        const lineage: Lineage = { roles: { w: { kind: "worker", leadRunId: "run-l", taskId: "t1" } }, runs: {} };
        const rows = build([vm("w", "working", WAVE), vm("j", "idle", WAVE)], [], [], {
            lineage,
            starting: [{ key: 1, worker: "w", judge: "j" }],
        });
        expect(shape(rows)).toContain("j");
    });

    it("counts the judges in the working agent's folder: how many, who asks and who works", () => {
        const agents = [vm("w", "idle", WAVE), vm("j", "asking", WAVE), vm("k", "working", WAVE)];
        const rows = build(agents, [pairInfo(["j", "k"])]);
        expect(shape(rows)).toEqual(["group", "w[p1:j,k]"]);
        expect(rows[0]).toMatchObject({ kind: "group", count: 3, attn: 1, running: 1 });
    });

    it("keeps the runs the working agent started, and the agents waiting on it, nested under its row", () => {
        const started = (id: string): AgentVM => ({ ...vm(id, "working", WAVE), runId: `run-${id}` });
        const agents = [vm("w", "working", WAVE), vm("j", "idle", WAVE), started("r"), vm("q", "idle", WAVE)];
        const rows = build(agents, [pairInfo(["j"])], [], {
            lineage: { roles: {}, runs: {}, origins: { r: "w" } },
            waits: new Map([["q", "w"]]),
        });
        expect(shape(rows)).toEqual(["group", "w[p1:j]", "  r", "  q"]);
        expect(rows[0]).toMatchObject({ count: 4, running: 2 });
        expect(rows.find((r) => r.kind === "parent" && r.agent.id === "r")).toMatchObject({ nested: true, depth: 1 });
    });

    it("lets the working agent wait on another and say so, its pair on the row all the same", () => {
        const agents = [vm("w", "idle", WAVE), vm("j", "idle", WAVE), vm("o", "idle", LOOM)];
        const rows = build(agents, [pairInfo(["j"])], [], { waits: new Map([["w", "o"]]) });
        expect(rows.find((r) => r.kind === "parent" && r.agent.id === "w")).toMatchObject({
            waitsFor: "o",
            pair: { pairId: "p1" },
        });
    });

    it("carries the pair on the working agent's row where it nests under the agent that waits on, or started, it", () => {
        const started: AgentVM = { ...vm("s", "idle", WAVE), runId: "run-s" };
        const pairOfStarted = pairInfo(["j"], { worker: { tab: "s", name: "s", harness: "claude" } });
        const rows = build([vm("p", "idle", WAVE), started, vm("j", "idle", WAVE)], [pairOfStarted], [], {
            lineage: { roles: {}, runs: {}, origins: { s: "p" } },
        });
        expect(shape(rows)).toEqual(["group", "p", "  s[p1:j]"]);
        const waiter = build(
            [vm("p", "idle", WAVE), vm("w", "idle", WAVE), vm("j", "idle", WAVE)],
            [pairInfo(["j"])],
            [],
            {
                waits: new Map([["w", "p"]]),
            }
        );
        expect(shape(waiter)).toEqual(["group", "p", "  w[p1:j]"]);
    });

    it("leaves an ended pair's agents as plain rows with no pair", () => {
        const agents = [vm("w", "idle", WAVE), vm("j", "idle", WAVE)];
        expect(shape(build(agents, [pairInfo(["j"], { state: "ended" })]))).toEqual(["group", "w", "j"]);
    });

    it("keeps a pair whose judges are all gone from the roster on the working agent's row", () => {
        expect(shape(build([vm("w", "idle", WAVE)], [pairInfo(["j"])]))).toEqual(["group", "w[p1:]"]);
    });

    it("leaves the judge a plain row where the working agent has no plain row of its own", () => {
        const run = {
            runId: "run-1",
            channelId: "ch",
            title: "Resource linking",
            project: "waveterm",
            dag: { oid: "dag-1", runid: "run-1", tasks: [] } as TaskGroup,
        } as RunInfo;
        const lineage: Lineage = { roles: { w: { kind: "lead", runId: "run-1" } }, runs: { "run-1": run } };
        const rows = build([vm("w", "idle", WAVE), vm("j", "idle", WAVE)], [pairInfo(["j"])], [], { lineage });
        expect(rows.map((r) => r.kind)).toEqual(["group", "lead", "parent"]);
        expect(rows[2]).toMatchObject({ kind: "parent", agent: { id: "j" } });
        expect(rows[2]).not.toHaveProperty("pair");
    });

    it("leaves the judge a plain row where the working agent is not in the roster", () => {
        expect(shape(build([vm("j", "idle", WAVE)], [pairInfo(["j"])]))).toEqual(["group", "j"]);
    });

    it("never puts an agent in two pairs: a judge another pair's working agent already claimed stays that pair's", () => {
        const second = pairInfo(["j"], { id: "p2", worker: { tab: "v", name: "v", harness: "claude" } });
        const agents = [vm("w", "idle", WAVE), vm("j", "idle", WAVE), vm("v", "idle", WAVE)];
        expect(shape(build(agents, [pairInfo(["j"]), second]))).toEqual(["group", "w[p1:j]", "v[p2:]"]);
    });

    describe("a resting judge", () => {
        const agents = (judge: AgentVM) => [vm("w", "idle", WAVE), judge, vm("y", "idle", WAVE)];

        it("is left out of the tree while it sleeps and its worker is on the roster, and out of the folder's count", () => {
            const rows = build(agents(asleep(vm("j", "idle", WAVE))), [], [resting("j")]);
            expect(shape(rows)).toEqual(["group", "w", "y"]);
            expect(rows[0]).toMatchObject({ count: 2 });
        });

        it("is a plain row again once it is awake", () => {
            expect(shape(build(agents(vm("j", "idle", WAVE)), [], [resting("j")]))).toEqual(["group", "w", "j", "y"]);
            expect(shape(build(agents(vm("j", "working", WAVE)), [], [resting("j")]))).toEqual([
                "group",
                "w",
                "j",
                "y",
            ]);
        });

        it("stays a plain row when its worker is no longer on the roster, so it cannot be hidden and unreachable", () => {
            const lone = [asleep(vm("j", "idle", WAVE)), vm("y", "idle", WAVE)];
            expect(shape(build(lone, [], [resting("j")]))).toEqual(["group", "j", "y"]);
        });

        it("is left out under its worker resumed in a new tab, found by the session", () => {
            const resumed: AgentVM = { ...vm("w2", "idle", WAVE), transcriptPath: "/p/sess-w.jsonl" };
            const lone = [resumed, asleep(vm("j", "idle", WAVE)), vm("y", "idle", WAVE)];
            // (a transcript path files the resumed worker in a group of its own: only whether j shows is under test)
            expect(shape(build(lone, [], [resting("j", "w-closed", "sess-w")]))).not.toContain("j");
            expect(shape(build(lone, [], [resting("j", "w-closed", "sess-other")]))).toContain("j");
        });

        it("is no one's started run or waiter while it is hidden", () => {
            const hidden: AgentVM = { ...asleep(vm("j", "idle", WAVE)), runId: "run-j" };
            const rows = build([vm("w", "idle", WAVE), hidden, vm("y", "idle", WAVE)], [], [resting("j")], {
                lineage: { roles: {}, runs: {}, origins: { j: "w" } },
                waits: new Map([["j", "y"]]),
            });
            expect(shape(rows)).toEqual(["group", "w", "y"]);
        });

        it("hides only the agents it names", () => {
            expect(shape(build(agents(asleep(vm("j", "idle", WAVE))), [], [resting("k")]))).toEqual([
                "group",
                "w",
                "j",
                "y",
            ]);
        });
    });
});

describe("buildAgentTree with run lineage", () => {
    const task = (id: string, state: string): TaskNode => ({ id, label: id, state }) as TaskNode;
    const run = (runId: string, tasks: TaskNode[], digest?: DagStatusDigest): RunInfo => ({
        runId,
        channelId: "ch",
        title: "Resource linking",
        project: "waveterm",
        dag: { oid: "dag-1", runid: runId, tasks } as TaskGroup,
        digest,
    });
    // a worker's own project is the engine's empty spawn name, so nesting must not depend on it
    const agent = (id: string, state: AgentVM["state"], project = "waveterm"): AgentVM => ({
        id,
        name: id,
        task: "",
        state,
        project,
        transcriptPath: project ? undefined : LOOM,
    });
    const lineage = (runs: RunInfo[], roles: Lineage["roles"]): Lineage => ({
        roles,
        runs: Object.fromEntries(runs.map((r) => [r.runId, r])),
    });
    const shape = (rows: AgentTreeRow[]) =>
        rows.map((r) => {
            switch (r.kind) {
                case "group":
                    return `group:${r.project}:${r.count}:${r.attn}`;
                case "worker":
                    return `${r.nested ? "  nested" : "worker"}:${r.task.id}:${r.agent?.id ?? "-"}${r.extras ? `:+${r.extras}${r.extrasOpen ? "v" : ">"}` : ""}`;
                case "done":
                    return `done:${r.count}${r.stages ? `+${r.stages}` : ""}${r.failed ? `!${r.failed}` : ""}:${r.open}`;
                case "queued":
                    return `${r.kind}:${r.count}:${r.open}`;
                case "parent":
                    return `parent:${r.agent.id}`;
                case "check":
                    return `check:${r.agent.id}:${r.state}`;
                case "stage":
                    return `stage:${r.stageRole}:${r.agent.id}${r.lens ? `@${r.lens}` : ""}${r.outcome ? `:${r.outcome}` : ""}`;
                case "final":
                    return `final:${r.agent?.id ?? "-"}`;
                default:
                    return `${r.kind}:${r.run.runId}:${r.live}`;
            }
        });

    // an app restart or a dead lead relaunches the lead in a new tab; the old tab lives on, asleep, stamped with the run
    describe("a relaunched lead", () => {
        const roles: Lineage["roles"] = {
            old: { kind: "lead", runId: "run-1" },
            fresh: { kind: "lead", runId: "run-1" },
            w2: { kind: "worker", leadRunId: "run-1", taskId: "t-2" },
        };
        const relaunched = { ...run("run-1", [task("t-1", "done"), task("t-2", "running")]), leadTabIds: ["fresh"] };

        it("leads its run from the tab the run names, and the tab it replaced gets no row of its own", () => {
            const rows = buildAgentTree(
                [agent("old", "idle"), agent("fresh", "working"), agent("w2", "working", "")],
                ["old", "fresh", "w2"],
                lineage([relaunched], roles)
            );
            const shown = shape(rows);
            expect(shown).toContain("lead:run-1:1");
            expect(rows.find((r) => r.kind === "lead")).toMatchObject({ agent: { id: "fresh" } });
            expect(shown).not.toContain("parent:fresh");
            expect(shown).not.toContain("parent:old");
        });

        it("keeps the old tab in view while it asks something", () => {
            const rows = buildAgentTree(
                [agent("old", "asking"), agent("fresh", "working"), agent("w2", "working", "")],
                ["old", "fresh", "w2"],
                lineage([relaunched], roles)
            );
            expect(shape(rows)).toContain("parent:old");
        });

        it("keeps the first tab as the lead while the run's phases are not known", () => {
            const rows = buildAgentTree(
                [agent("old", "idle"), agent("fresh", "working"), agent("w2", "working", "")],
                ["old", "fresh", "w2"],
                lineage([run("run-1", [task("t-1", "done"), task("t-2", "running")])], roles)
            );
            expect(rows.find((r) => r.kind === "lead")).toMatchObject({ agent: { id: "old" } });
            expect(shape(rows)).toContain("parent:fresh");
        });
    });

    it("keeps a row for a task whose worker's tab was reaped while its merge verifies", () => {
        const r = run("run-1", [
            task("t-1", "verifying"),
            task("t-2", "running"),
            task("t-3", "skipped"),
            task("t-4", "pending"),
        ]);
        const rows = buildAgentTree(
            [agent("lead", "working"), agent("w2", "working", "")],
            ["lead", "w2"],
            lineage([r], {
                lead: { kind: "lead", runId: "run-1" },
                w2: { kind: "worker", leadRunId: "run-1", taskId: "t-2" },
            })
        );
        // the verifying task is under way but has no session, so it is not counted as an agent
        expect(shape(rows)).toEqual([
            "group:waveterm:2:0",
            "lead:run-1:2",
            "worker:t-1:-",
            "worker:t-2:w2",
            "queued:1:false",
        ]);
    });

    // a pause suspends the sessions but is not a stage: the run's rows stand as they were, and its head row carries the
    // run's own status, which the row reads to say Paused and to offer Resume
    it("draws a paused run's rows as it does a running one's, its head row reading paused", () => {
        const tasks = [task("t-1", "done"), task("t-2", "running")];
        const roles: Lineage["roles"] = {
            lead: { kind: "lead", runId: "run-1" },
            w2: { kind: "worker", leadRunId: "run-1", taskId: "t-2" },
        };
        const agents = [agent("lead", "idle"), agent("w2", "idle", "")];
        const running = buildAgentTree(
            agents,
            ["lead", "w2"],
            lineage([{ ...run("run-1", tasks), status: "executing" }], roles)
        );
        const paused = buildAgentTree(
            agents,
            ["lead", "w2"],
            lineage([{ ...run("run-1", tasks), status: "paused" }], roles)
        );
        expect(shape(paused)).toEqual(shape(running));
        expect(shape(paused)).toContain("lead:run-1:1");
        const head = paused.find((r) => r.kind === "lead");
        expect(head?.kind === "lead" && head.run.status).toBe("paused");
    });

    // F3: a worker tab that joins the roster before its own run object loads
    it("puts a worker whose run has not loaded in its task's row, never a row of its own", () => {
        const dag = {
            oid: "dag-1",
            runid: "run-1",
            tasks: [{ id: "t-1", label: "t-1", state: "running", runid: "child" }],
        };
        const leadRun = { oid: "run-1", dagoref: "dag-1", mode: "orchestrator" } as Run;
        const agents = [agent("lead", "working"), { ...agent("w1", "working", ""), runId: "child" }];
        const loaded = lineageOf([{ ...agents[0], runId: "run-1" }, agents[1]], {
            run: (id) => (id === "run-1" ? leadRun : undefined),
            dag: (id) => (id === "dag-1" ? (dag as TaskGroup) : undefined),
            block: () => undefined,
            digests: {},
        });
        expect(shape(buildAgentTree(agents, ["lead", "w1"], loaded))).toEqual([
            "group:waveterm:2:0",
            "lead:run-1:1",
            "worker:t-1:w1",
        ]);
    });

    it("nests the engine's stage sessions under their run, between its tasks and its queued fold", () => {
        const r = run("run-1", [task("t-1", "pending")]);
        const rows = buildAgentTree(
            [agent("lead", "idle"), agent("rev", "working", "")],
            ["rev", "lead"],
            lineage([r], {
                lead: { kind: "lead", runId: "run-1" },
                rev: { kind: "stage", leadRunId: "run-1", stageRole: "plan-reviewer" },
            })
        );
        expect(shape(rows)).toEqual([
            "group:waveterm:2:0",
            "lead:run-1:1",
            "stage:plan-reviewer:rev",
            "queued:1:false",
        ]);
    });

    it("places a stage session's run in its place when the lead is not in the roster", () => {
        const r = run("run-1", [task("t-1", "done")]);
        const rows = buildAgentTree(
            [agent("ver", "working", "")],
            ["ver"],
            lineage([r], { ver: { kind: "stage", leadRunId: "run-1", stageRole: "verifier" } })
        );
        expect(shape(rows)).toEqual(["group:waveterm:1:0", "run:run-1:1", "done:1:false", "stage:verifier:ver"]);
    });

    describe("a lane tip at the merge gate (D6)", () => {
        const gated = (mergestate: string) =>
            run("run-1", [task("t-1", "done"), task("t-2", "done"), task("t-3", "verifying")], {
                tasks: [
                    { taskid: "t-1", mergestate: "merged" },
                    { taskid: "t-2", mergestate, ...(mergestate === "held" ? { mergeheldby: "t-3" } : {}) },
                ],
            } as DagStatusDigest);
        const roles: Lineage["roles"] = { lead: { kind: "lead", runId: "run-1" } };
        const gateOf = (rows: AgentTreeRow[]) =>
            rows.flatMap((r) => (r.kind === "worker" && r.task.id === "t-2" ? [r.gate] : []));
        const treeOf = (r: RunInfo) => buildAgentTree([agent("lead", "idle")], ["lead"], lineage([r], roles));

        it("keeps a held tip among the live rows with the gate's line, out of the done fold", () => {
            const rows = treeOf(gated("held"));
            expect(shape(rows)).toContain("worker:t-2:-");
            expect(shape(rows).filter((s) => s.startsWith("done:"))).toEqual(["done:1:false"]);
            expect(gateOf(rows)).toEqual(["merge ready · waits on t-3's Verify"]);
        });

        it("keeps a ready tip live too, reading merge ready", () => {
            const rows = treeOf(gated("ready"));
            expect(shape(rows)).toContain("worker:t-2:-");
            expect(gateOf(rows)).toEqual(["merge ready"]);
        });

        it("folds a done task past the gate as before", () => {
            const rows = treeOf(gated("merged"));
            expect(shape(rows).filter((s) => s.startsWith("done:"))).toEqual(["done:2:false"]);
            expect(shape(rows)).not.toContain("worker:t-2:-");
        });
    });

    describe("a stage session with a verdict", () => {
        const stageAgent = (id: string, runId: string) => ({ ...agent(id, "idle", ""), runId });
        // run 6c7652be's shape: round 1's plan review failed, round 2's follow-up passed, the final verifier is judging
        const finishing = () => {
            const r = run("run-1", [task("t-1", "done"), task("t-2", "done")]);
            r.dag.planreview = {
                state: "passed",
                round: 2,
                reviewers: [{ lens: "followup", state: "passed", runid: "rv2" }],
            };
            r.dag.final = { state: "final", round: 1, verifierrunid: "ver" };
            const roles: Lineage["roles"] = {
                lead: { kind: "lead", runId: "run-1" },
                rev2: { kind: "stage", leadRunId: "run-1", stageRole: "plan-reviewer" },
                rev1: { kind: "stage", leadRunId: "run-1", stageRole: "plan-reviewer" },
                ver: { kind: "stage", leadRunId: "run-1", stageRole: "verifier" },
            };
            const agents = [
                agent("lead", "idle"),
                stageAgent("rev2", "rv2"),
                stageAgent("rev1", "rv1"),
                { ...stageAgent("ver", "ver"), state: "working" as const },
            ];
            return { r, roles, agents };
        };

        it("folds into the done fold, and only a stage still judging counts as live", () => {
            const { r, roles, agents } = finishing();
            const rows = buildAgentTree(agents, ["lead", "rev2", "rev1", "ver"], lineage([r], roles));
            expect(shape(rows)).toEqual(["group:waveterm:2:0", "lead:run-1:1", "done:2+2:false", "final:ver"]);
        });

        it("lists the plan reviews oldest round first, before the tasks, and a final verdict after them", () => {
            const { r, roles, agents } = finishing();
            r.dag.final = { state: "passed", round: 1, verifierrunid: "ver" };
            const folds = {
                collapsed: new Set<string>(),
                doneOpen: new Map([["run-1", 2]]),
                queuedOpen: new Set<string>(),
                extrasOpen: new Set<string>(),
            };
            const rows = buildAgentTree(agents, ["lead", "rev2", "rev1", "ver"], lineage([r], roles), folds);
            expect(shape(rows)).toEqual([
                "group:waveterm:1:0",
                "lead:run-1:0",
                "done:2+3:true",
                "stage:plan-reviewer:rev1:failed",
                "stage:plan-reviewer:rev2@followup:passed",
                "worker:t-1:-",
                "worker:t-2:-",
                "final:ver",
            ]);
        });

        it("reads an earlier final round's verifier as failed", () => {
            const r = run("run-1", [task("t-1", "done")]);
            r.dag.final = { state: "final", round: 2, verifierrunid: "ver2" };
            const rows = buildAgentTree(
                [stageAgent("ver1", "ver1"), { ...stageAgent("ver2", "ver2"), state: "working" as const }],
                ["ver1", "ver2"],
                lineage([r], {
                    ver1: { kind: "stage", leadRunId: "run-1", stageRole: "verifier" },
                    ver2: { kind: "stage", leadRunId: "run-1", stageRole: "verifier" },
                })
            );
            expect(shape(rows)).toEqual(["group:waveterm:1:0", "run:run-1:1", "done:1+1:false", "final:ver2"]);
        });

        it("marks the done fold failed while a failed plan review has no later round", () => {
            const r = run("run-1", [task("t-1", "pending")]);
            r.dag.planreview = {
                state: "failed",
                round: 1,
                reviewers: [{ lens: "full", state: "failed", runid: "rv1" }],
            };
            const roles: Lineage["roles"] = {
                lead: { kind: "lead", runId: "run-1" },
                rev1: { kind: "stage", leadRunId: "run-1", stageRole: "plan-reviewer" },
            };
            const agents = [agent("lead", "idle"), stageAgent("rev1", "rv1")];
            expect(shape(buildAgentTree(agents, ["lead", "rev1"], lineage([r], roles)))).toEqual([
                "group:waveterm:1:0",
                "lead:run-1:0",
                "done:0+1!1:false",
                "queued:1:false",
            ]);
            // the next round replaces it, so the fold no longer counts it failed
            r.dag.planreview = {
                state: "reviewing",
                round: 2,
                reviewers: [{ lens: "followup", state: "reviewing", runid: "rv2" }],
            };
            const next = [...agents, stageAgent("rev2", "rv2")];
            roles.rev2 = { kind: "stage", leadRunId: "run-1", stageRole: "plan-reviewer" };
            expect(shape(buildAgentTree(next, ["lead", "rev1", "rev2"], lineage([r], roles)))).toContain(
                "done:0+1:false"
            );
        });

        describe("a plan reviewer", () => {
            const reviewing = (round: number, reviewers: PlanReviewer[]) => {
                const r = run("run-1", [task("t-1", "pending")]);
                r.dag.planreview = { state: "reviewing", round, reviewers };
                return r;
            };
            const roundOne: PlanReviewer[] = [
                { lens: "full", state: "passed", runid: "rv-full" },
                { lens: "spec", state: "failed", runid: "rv-spec" },
                { lens: "order", state: "lost", runid: "rv-order" },
                { lens: "tests", state: "reviewing", runid: "rv-tests" },
                { lens: "final", state: "passed", runid: "rv-final" },
            ];

            it("reads its own verdict, a lost one as failed and one still reviewing as none", () => {
                const r = reviewing(1, roundOne);
                expect(roundOne.map((rv) => stageOutcome(r, "plan-reviewer", rv.runid))).toEqual([
                    "passed",
                    "failed",
                    "failed",
                    undefined,
                    "passed",
                ]);
            });

            it("reads a round-1 reviewer as failed in round 2, whatever its own verdict was", () => {
                const r = reviewing(2, [{ lens: "followup", state: "reviewing", runid: "rv-followup" }]);
                expect(stageOutcome(r, "plan-reviewer", "rv-full")).toBe("failed");
                expect(stageOutcome(r, "plan-reviewer", "rv-followup")).toBeUndefined();
            });

            // a light review the lead answered by amending the plan, which no human decided
            describe("of a light round the lead amended", () => {
                const amendedRound = (state: string, amended: boolean) => {
                    const r = reviewing(1, [
                        { lens: "light", state: "lost", runid: "rv-lost" },
                        { lens: "light", state: "failed", runid: "rv-light" },
                    ]);
                    r.dag.planreview = { ...r.dag.planreview!, state, amended };
                    return r;
                };
                const outcomes = (r: RunInfo) =>
                    ["rv-lost", "rv-light"].map((id) => stageOutcome(r, "plan-reviewer", id));

                it("reads every reviewer of the round as amended, ahead of its own verdict", () => {
                    expect(outcomes(amendedRound("accepted", true))).toEqual(["amended", "amended"]);
                });

                it("words it 'amended by the lead' on the row's second line, and any other outcome as its own name", () => {
                    expect(stageOutcomeText("amended")).toBe("amended by the lead");
                    expect(stageOutcomeText("failed")).toBe("failed");
                    expect(stageOutcomeText(undefined)).toBeUndefined();
                });

                it("keeps a human's accept reading each reviewer's own verdict", () => {
                    expect(outcomes(amendedRound("accepted", false))).toEqual(["failed", "failed"]);
                });

                it("reads a review that is not accepted by its reviewers' own verdicts, amended or not", () => {
                    expect(outcomes(amendedRound("failed", true))).toEqual(["failed", "failed"]);
                });

                it("leaves a session the round does not list reading as an earlier round's", () => {
                    expect(stageOutcome(amendedRound("accepted", true), "plan-reviewer", "rv-other")).toBeUndefined();
                });

                it("gives the rows the dag keeps, a lost reviewer's too, the amended outcome", () => {
                    const rows = buildAgentTree(
                        [agent("lead", "idle")],
                        ["lead"],
                        lineage([amendedRound("accepted", true)], { lead: { kind: "lead", runId: "run-1" } }),
                        {
                            collapsed: new Set<string>(),
                            doneOpen: new Map([["run-1", 0]]),
                            queuedOpen: new Set<string>(),
                            extrasOpen: new Set<string>(),
                        }
                    );
                    expect(shape(rows).filter((s) => s.startsWith("stage:"))).toEqual([
                        `stage:plan-reviewer:${endedReviewerId("run-1", "rv-lost")}@light:amended`,
                        `stage:plan-reviewer:${endedReviewerId("run-1", "rv-light")}@light:amended`,
                    ]);
                });
            });

            it("names its lens on its row", () => {
                const r = reviewing(1, roundOne);
                const ids = ["lead", "full", "spec"];
                const rows = buildAgentTree(
                    [agent("lead", "idle"), stageAgent("full", "rv-full"), stageAgent("spec", "rv-spec")],
                    ids,
                    lineage([r], {
                        lead: { kind: "lead", runId: "run-1" },
                        full: { kind: "stage", leadRunId: "run-1", stageRole: "plan-reviewer" },
                        spec: { kind: "stage", leadRunId: "run-1", stageRole: "plan-reviewer" },
                    }),
                    {
                        collapsed: new Set<string>(),
                        doneOpen: new Map([["run-1", 0]]),
                        queuedOpen: new Set<string>(),
                        extrasOpen: new Set<string>(),
                    }
                );
                expect(shape(rows).filter((s) => s.startsWith("stage:"))).toEqual([
                    "stage:plan-reviewer:spec@spec:failed",
                    "stage:plan-reviewer:full@full:passed",
                ]);
            });

            // the engine stops a reviewer with its tab once its verdict is recorded, so the dag alone still has it
            describe("whose tab the engine closed after its verdict", () => {
                const failedRound = () => {
                    const r = run("run-1", [task("t-1", "pending")]);
                    r.dag.planreview = {
                        state: "failed",
                        round: 1,
                        reviewers: [
                            { lens: "full", state: "passed", runid: "rv-full" },
                            { lens: "second", state: "failed", runid: "rv-second" },
                        ],
                    };
                    return r;
                };
                const LEAD_ONLY: Lineage["roles"] = { lead: { kind: "lead", runId: "run-1" } };
                const doneOpen = {
                    collapsed: new Set<string>(),
                    doneOpen: new Map([["run-1", 0]]),
                    queuedOpen: new Set<string>(),
                    extrasOpen: new Set<string>(),
                };

                it("keeps a row from the dag, with its lens and verdict, in the done fold", () => {
                    const r = failedRound();
                    expect(shape(buildAgentTree([agent("lead", "idle")], ["lead"], lineage([r], LEAD_ONLY)))).toEqual([
                        "group:waveterm:1:0",
                        "lead:run-1:0",
                        "done:0+2!1:false",
                        "queued:1:false",
                    ]);
                    const rows = buildAgentTree([agent("lead", "idle")], ["lead"], lineage([r], LEAD_ONLY), doneOpen);
                    expect(shape(rows)).toEqual([
                        "group:waveterm:1:0",
                        "lead:run-1:0",
                        "done:0+2!1:true",
                        `stage:plan-reviewer:${endedReviewerId("run-1", "rv-second")}@second:failed`,
                        `stage:plan-reviewer:${endedReviewerId("run-1", "rv-full")}@full:passed`,
                        "queued:1:false",
                    ]);
                });

                it("gives a reviewer whose tab is still in the roster only that tab's row", () => {
                    const r = failedRound();
                    const rows = buildAgentTree(
                        [agent("lead", "idle"), stageAgent("full", "rv-full")],
                        ["lead", "full"],
                        lineage([r], {
                            ...LEAD_ONLY,
                            full: { kind: "stage", leadRunId: "run-1", stageRole: "plan-reviewer" },
                        }),
                        doneOpen
                    );
                    expect(shape(rows).filter((s) => s.startsWith("stage:"))).toEqual([
                        `stage:plan-reviewer:${endedReviewerId("run-1", "rv-second")}@second:failed`,
                        "stage:plan-reviewer:full@full:passed",
                    ]);
                });

                it("leaves a round still reviewing to the roster's tabs", () => {
                    const r = failedRound();
                    r.dag.planreview!.state = "reviewing";
                    const rows = buildAgentTree([agent("lead", "idle")], ["lead"], lineage([r], LEAD_ONLY), doneOpen);
                    expect(shape(rows).filter((s) => s.startsWith("stage:"))).toEqual([]);
                });
            });
        });

        it("stays live while the dag has no verdict for it", () => {
            const r = run("run-1", [task("t-1", "pending")]);
            r.dag.planreview = { state: "reviewing", round: 1 };
            const rows = buildAgentTree(
                [agent("lead", "idle"), stageAgent("rev1", "rv1")],
                ["lead", "rev1"],
                lineage([r], {
                    lead: { kind: "lead", runId: "run-1" },
                    rev1: { kind: "stage", leadRunId: "run-1", stageRole: "plan-reviewer" },
                })
            );
            expect(shape(rows)).toEqual([
                "group:waveterm:2:0",
                "lead:run-1:1",
                "stage:plan-reviewer:rev1",
                "queued:1:false",
            ]);
        });

        // a fast-track stage's end reviewer reads the stage's end review, not the verifier's verdict
        describe("an end reviewer", () => {
            const withEndReview = (endreview: FinalEndReview, round = 1) => {
                const r = run("run-1", [task("t-1", "done")]);
                r.dag.final = { state: "verifying", round, verifierrunid: "ver", endreview };
                return r;
            };
            const outcomeOf = (endreview: FinalEndReview, runId = "er-run") =>
                stageOutcome(withEndReview({ runid: "er-run", ...endreview }), "end-reviewer", runId);

            it.each([
                [{ state: "passed" }, "passed"],
                [{ state: "failed" }, "failed"],
                // lost twice reads as failed, and one a human stopped as unverified
                [{ state: "lost" }, "failed"],
                [{ state: "stopped" }, "unverified"],
                // a pass that could not verify everything
                [{ state: "passed", unverified: "no browser" }, "unverified"],
                [{ state: "reviewing" }, undefined],
            ] as [FinalEndReview, string | undefined][])("reads end review %j as %s", (endreview, expected) => {
                expect(outcomeOf(endreview)).toBe(expected);
            });

            it("reads a session the end review does not name as none in round 1 and failed after", () => {
                expect(outcomeOf({ state: "passed" }, "other")).toBeUndefined();
                const later = withEndReview({ state: "passed", runid: "er-run" }, 2);
                expect(stageOutcome(later, "end-reviewer", "er-old")).toBe("failed");
            });

            it("is a stage row in the done fold once it has a verdict, and live before", () => {
                const roles: Lineage["roles"] = {
                    lead: { kind: "lead", runId: "run-1" },
                    er: { kind: "stage", leadRunId: "run-1", stageRole: "end-reviewer" },
                };
                const tree = (endreview: FinalEndReview) =>
                    shape(
                        buildAgentTree(
                            [agent("lead", "idle"), { ...stageAgent("er", "er-run"), state: "working" }],
                            ["lead", "er"],
                            lineage([withEndReview({ runid: "er-run", ...endreview })], roles),
                            {
                                collapsed: new Set<string>(),
                                doneOpen: new Map([["run-1", 1]]),
                                queuedOpen: new Set<string>(),
                                extrasOpen: new Set<string>(),
                            }
                        )
                    ).filter((s) => s.startsWith("stage:"));
                expect(tree({ state: "reviewing" })).toEqual(["stage:end-reviewer:er"]);
                expect(tree({ state: "failed" })).toEqual(["stage:end-reviewer:er:failed"]);
            });
        });
    });

    // a land resolver gives no verdict on the dag: its run's land says how it went
    describe("a land resolver session", () => {
        const roles: Lineage["roles"] = {
            lead: { kind: "lead", runId: "run-1" },
            res: { kind: "stage", leadRunId: "run-1", stageRole: "land-resolver" },
        };
        const resolver = (state: AgentVM["state"]) => ({ ...agent("res", state, ""), runId: "rs1" });
        const landing = (land: RunLand | undefined) => {
            const r = run("run-1", [task("t-1", "done")]);
            r.land = land;
            return r;
        };
        const doneOpen = {
            collapsed: new Set<string>(),
            doneOpen: new Map([["run-1", 1]]),
            queuedOpen: new Set<string>(),
            extrasOpen: new Set<string>(),
        };

        it("is at work while its land is resolving it, and counts toward the run's live", () => {
            const r = landing({ state: "resolving", resolver: "rs1", resolvertried: true });
            const rows = buildAgentTree(
                [agent("lead", "idle"), resolver("working")],
                ["lead", "res"],
                lineage([r], roles)
            );
            expect(shape(rows)).toEqual([
                "group:waveterm:2:0",
                "lead:run-1:1",
                "done:1:false",
                "stage:land-resolver:res",
            ]);
        });

        it("is a failed stage in the done fold once its land is held for a human", () => {
            const r = landing({ state: "held", resolvertried: true, conflicts: ["CHANGELOG.md"] });
            const rows = buildAgentTree(
                [agent("lead", "idle"), resolver("idle")],
                ["lead", "res"],
                lineage([r], roles),
                doneOpen
            );
            expect(shape(rows)).toEqual([
                "group:waveterm:1:0",
                "lead:run-1:0",
                "done:1+1:true",
                "worker:t-1:-",
                "stage:land-resolver:res:failed",
            ]);
        });

        it.each(["queued", "pending", "landed"])("is a passed stage once its land is %s", (state) => {
            const r = landing({ state, resolvertried: true });
            const rows = buildAgentTree(
                [agent("lead", "idle"), resolver("idle")],
                ["lead", "res"],
                lineage([r], roles),
                doneOpen
            );
            expect(shape(rows)).toEqual([
                "group:waveterm:1:0",
                "lead:run-1:0",
                "done:1+1:true",
                "worker:t-1:-",
                "stage:land-resolver:res:passed",
            ]);
        });

        it("reads its outcome from the land, whatever round the final stage is on", () => {
            const outcome = (land: RunLand | undefined, runId: string | undefined = "rs1") => {
                const r = landing(land);
                r.dag.final = { state: "final", round: 2, verifierrunid: "ver2" };
                return stageOutcome(r, "land-resolver", runId);
            };
            expect(outcome({ state: "resolving", resolver: "rs1", resolvertried: true })).toBeUndefined();
            expect(outcome({ state: "held", resolvertried: true })).toBe("failed");
            expect(outcome({ state: "queued", resolvertried: true })).toBe("passed");
            expect(outcome({ state: "pending", resolvertried: true })).toBe("passed");
            expect(outcome({ state: "landed", resolvertried: true })).toBe("passed");
        });

        it("reads a resolver the land no longer names as failed, and one it cannot read as at work", () => {
            const r = landing({ state: "resolving", resolver: "rs2", resolvertried: true });
            expect(stageOutcome(r, "land-resolver", "rs1")).toBe("failed");
            expect(stageOutcome(landing(undefined), "land-resolver", "rs1")).toBeUndefined();
            expect(stageOutcome(landing({ state: "landed" }), "land-resolver", undefined)).toBeUndefined();
        });

        it("leaves a plan reviewer and a verifier reading the dag, whatever the land says", () => {
            const r = landing({ state: "queued", resolvertried: true });
            r.dag.planreview = {
                state: "failed",
                round: 1,
                reviewers: [{ lens: "full", state: "failed", runid: "rv1" }],
            };
            r.dag.final = { state: "passed", round: 1, verifierrunid: "ver" };
            expect(stageOutcome(r, "plan-reviewer", "rv1")).toBe("failed");
            expect(stageOutcome(r, "verifier", "ver")).toBe("passed");
        });
    });

    describe("the final stage's row", () => {
        const LEAD: Lineage["roles"] = { lead: { kind: "lead", runId: "run-1" } };
        const VERIFIER: Lineage["roles"][string] = { kind: "stage", leadRunId: "run-1", stageRole: "verifier" };
        const verifierAgent = (id: string, state: AgentVM["state"] = "working") => ({
            ...agent(id, state, ""),
            runId: id,
        });
        const openDone = (count: number) => ({
            collapsed: new Set<string>(),
            doneOpen: new Map([["run-1", count]]),
            queuedOpen: new Set<string>(),
            extrasOpen: new Set<string>(),
        });
        const staged = (tasks: TaskNode[], status: string, final?: FinalStage) => {
            const r = run("run-1", tasks);
            r.dag.status = status;
            r.dag.final = final;
            return r;
        };
        const tree = (r: RunInfo, verifiers: string[] = [], folds?: ReturnType<typeof openDone>, focusId?: string) =>
            shape(
                buildAgentTree(
                    [agent("lead", "idle"), ...verifiers.map((id) => verifierAgent(id))],
                    ["lead", ...verifiers],
                    lineage([r], { ...LEAD, ...Object.fromEntries(verifiers.map((id) => [id, VERIFIER])) }),
                    folds,
                    focusId
                )
            );

        it("is absent while tasks run and the stage has no state", () => {
            const r = staged([task("t-1", "done"), task("t-2", "running")], "running");
            expect(tree(r)).toEqual(["group:waveterm:1:0", "lead:run-1:1", "done:1:false", "worker:t-2:-"]);
        });

        it("is there once the dag is finalizing, before any verifier session", () => {
            const r = staged([task("t-1", "done")], "finalizing", { state: "checking", round: 1, step: "tree" });
            // the stage is live for its lead, and no agent for the group
            expect(tree(r)).toEqual(["group:waveterm:1:0", "lead:run-1:1", "done:1:false", "final:-"]);
        });

        it("is the current round's verifier session once that is in the roster, with no second row", () => {
            const r = staged([task("t-1", "done")], "finalizing", {
                state: "verifying",
                round: 1,
                verifierrunid: "v1",
            });
            const rows = tree(r, ["v1"]);
            expect(rows).toEqual(["group:waveterm:2:0", "lead:run-1:1", "done:1:false", "final:v1"]);
            expect(rows.filter((s) => s.startsWith("final:") || s.startsWith("stage:"))).toHaveLength(1);
        });

        it("leaves an earlier round's verifier tab a failed stage row beside it", () => {
            const r = staged([task("t-1", "done")], "finalizing", {
                state: "verifying",
                round: 2,
                verifierrunid: "v2",
            });
            expect(tree(r, ["v1", "v2"], openDone(1))).toEqual([
                "group:waveterm:2:0",
                "lead:run-1:1",
                "done:1+1:true",
                "worker:t-1:-",
                "stage:verifier:v1:failed",
                "final:v2",
            ]);
        });

        it("folds into the finished group once passed, and is counted there", () => {
            const r = staged([task("t-1", "done")], "done", { state: "passed", round: 1 });
            expect(tree(r)).toEqual(["group:waveterm:1:0", "lead:run-1:0", "done:1+1:false"]);
            expect(tree(r, [], openDone(1))).toEqual([
                "group:waveterm:1:0",
                "lead:run-1:0",
                "done:1+1:true",
                "worker:t-1:-",
                "final:-",
            ]);
        });

        it("keeps the finished group open while the passed row is the one being read", () => {
            const r = staged([task("t-1", "done")], "done", { state: "passed", round: 1 });
            expect(tree(r, [], undefined, "final:run-1")).toContain("final:-");
        });

        it("stays out of the fold, and is not live, when failed or unverified", () => {
            for (const state of ["failed", "unverified"]) {
                const r = staged([task("t-1", "done")], "finalizing", { state, round: 1 });
                expect(tree(r)).toEqual(["group:waveterm:1:0", "lead:run-1:0", "done:1:false", "final:-"]);
            }
        });

        it("has a row while a fix round is under way, after the fix tasks and not live", () => {
            const r = staged([task("t-1", "done"), task("t-2", "running"), task("t-3", "pending")], "running", {
                state: "",
                round: 2,
            });
            expect(tree(r)).toEqual([
                "group:waveterm:1:0",
                "lead:run-1:1",
                "done:1:false",
                "worker:t-2:-",
                "final:-",
                "queued:1:false",
            ]);
        });

        it("counts toward the lead's live only while the stage runs", () => {
            const live = (final: FinalStage) =>
                tree(staged([task("t-1", "done")], "finalizing", final)).find((s) => s.startsWith("lead:"));
            expect(live({ state: "checking", round: 1 })).toBe("lead:run-1:1");
            expect(live({ state: "final", round: 1 })).toBe("lead:run-1:1");
            expect(live({ state: "verifying", round: 1 })).toBe("lead:run-1:1");
            expect(live({ state: "", round: 1 })).toBe("lead:run-1:0");
            expect(live({ state: "failed", round: 1 })).toBe("lead:run-1:0");
            expect(live({ state: "passed", round: 1 })).toBe("lead:run-1:0");
        });
    });

    it("nests the done fold, then live workers in plan order, then a closed queued fold under their lead", () => {
        const r = run("run-1", [
            task("t-1", "done"),
            task("t-2", "running"),
            task("t-3", "running"),
            task("t-4", "pending"),
        ]);
        const agents = [
            agent("w3", "working", ""),
            agent("lead", "working"),
            agent("solo", "idle"),
            agent("w2", "working", ""),
        ];
        const rows = buildAgentTree(
            agents,
            ["w3", "lead", "solo", "w2"],
            lineage([r], {
                lead: { kind: "lead", runId: "run-1" },
                w2: { kind: "worker", leadRunId: "run-1", taskId: "t-2" },
                w3: { kind: "worker", leadRunId: "run-1", taskId: "t-3" },
            })
        );
        expect(shape(rows)).toEqual([
            "group:waveterm:4:0",
            "lead:run-1:2",
            "done:1:false",
            "worker:t-2:w2",
            "worker:t-3:w3",
            "queued:1:false",
            "parent:solo",
        ]);
    });

    it("lists queued tasks when their fold is open", () => {
        const r = run("run-1", [task("t-1", "running"), task("t-2", "pending"), task("t-3", "ready")]);
        const rows = buildAgentTree(
            [agent("lead", "working"), agent("w1", "working", "")],
            ["lead", "w1"],
            lineage([r], {
                lead: { kind: "lead", runId: "run-1" },
                w1: { kind: "worker", leadRunId: "run-1", taskId: "t-1" },
            }),
            { collapsed: new Set(), doneOpen: new Map(), queuedOpen: new Set(["run-1"]), extrasOpen: new Set() }
        );
        expect(shape(rows)).toEqual([
            "group:waveterm:2:0",
            "lead:run-1:1",
            "worker:t-1:w1",
            "queued:2:true",
            "worker:t-2:-",
            "worker:t-3:-",
        ]);
    });

    it("lists done workers when their fold is open, including ones whose session is gone", () => {
        const r = run("run-1", [{ ...task("t-1", "done"), runid: "w1-run" }, task("t-2", "done")]);
        const rows = buildAgentTree(
            [agent("lead", "idle"), { ...agent("w1", "idle", ""), runId: "w1-run" }],
            ["lead", "w1"],
            lineage([r], {
                lead: { kind: "lead", runId: "run-1" },
                w1: { kind: "worker", leadRunId: "run-1", taskId: "t-1" },
            }),
            { collapsed: new Set(), doneOpen: new Map([["run-1", 2]]), queuedOpen: new Set(), extrasOpen: new Set() }
        );
        expect(shape(rows)).toEqual(["group:waveterm:1:0", "lead:run-1:0", "done:2:true", "worker:t-1:w1", "worker:t-2:-"]);
    });

    describe("a done fold opened before a task landed", () => {
        // opened at one done task; t-2 has landed since, and t-3 is still running
        const landed = (focusId?: string) =>
            buildAgentTree(
                [agent("lead", "working"), agent("w3", "working", "")],
                ["lead", "w3"],
                lineage([run("run-1", [task("t-1", "done"), task("t-2", "done"), task("t-3", "running")])], {
                    lead: { kind: "lead", runId: "run-1" },
                    w3: { kind: "worker", leadRunId: "run-1", taskId: "t-3" },
                }),
                {
                    collapsed: new Set(),
                    doneOpen: new Map([["run-1", 1]]),
                    queuedOpen: new Set(),
                    extrasOpen: new Set(),
                },
                focusId
            );

        it("closes, so the landing does not push the live workers down", () => {
            expect(shape(landed())).toEqual(["group:waveterm:2:0", "lead:run-1:1", "done:2:false", "worker:t-3:w3"]);
        });

        it("stays open while the focus is one of its workers", () => {
            expect(shape(landed(endedWorkerId("run-1", "t-1")))).toEqual([
                "group:waveterm:2:0",
                "lead:run-1:1",
                "done:2:true",
                "worker:t-1:-",
                "worker:t-2:-",
                "worker:t-3:w3",
            ]);
        });
    });

    it("hides a collapsed run's workers but still counts them", () => {
        const r = run("run-1", [task("t-1", "running")]);
        const rows = buildAgentTree(
            [agent("lead", "working"), agent("w1", "working", "")],
            ["lead", "w1"],
            lineage([r], {
                lead: { kind: "lead", runId: "run-1" },
                w1: { kind: "worker", leadRunId: "run-1", taskId: "t-1" },
            }),
            { collapsed: new Set(["run-1"]), doneOpen: new Map(), queuedOpen: new Set(), extrasOpen: new Set() }
        );
        expect(shape(rows)).toEqual(["group:waveterm:2:0", "lead:run-1:1"]);
    });

    it("puts a run with no lead in the roster where its first worker would be, in the run's project", () => {
        const r = { ...run("run-2", [task("t-1", "running"), task("t-2", "running")]), project: "accept-ask" };
        const rows = buildAgentTree(
            [agent("solo", "idle"), agent("g2", "working", ""), agent("g1", "working", "")],
            ["solo", "g2", "g1"],
            lineage([r], {
                g1: { kind: "worker", leadRunId: "run-2", taskId: "t-1" },
                g2: { kind: "worker", leadRunId: "run-2", taskId: "t-2" },
            })
        );
        expect(shape(rows)).toEqual([
            "group:waveterm:1:0",
            "parent:solo",
            "group:accept-ask:2:0",
            "run:run-2:2",
            "worker:t-1:g1",
            "worker:t-2:g2",
        ]);
    });

    it("counts a worker as needing you only when the human holds its question", () => {
        const digest = {
            tasks: [
                { taskid: "t-1", waitreason: "lead-ask" },
                { taskid: "t-2", waitreason: "ask" },
            ],
        } as DagStatusDigest;
        const r = run("run-1", [task("t-1", "running"), task("t-2", "running")], digest);
        const rows = buildAgentTree(
            [agent("lead", "working"), agent("w1", "asking", ""), agent("w2", "asking", "")],
            ["lead", "w1", "w2"],
            lineage([r], {
                lead: { kind: "lead", runId: "run-1" },
                w1: { kind: "worker", leadRunId: "run-1", taskId: "t-1" },
                w2: { kind: "worker", leadRunId: "run-1", taskId: "t-2" },
            })
        );
        expect(rows[0]).toMatchObject({ kind: "group", count: 3, attn: 1 });
    });

    it("folds a tab left on a task by an earlier attempt under the task's current worker, closed", () => {
        const r = run("run-1", [{ id: "t-1", label: "t-1", state: "running", runid: "new-run" } as TaskNode]);
        const rows = buildAgentTree(
            [
                agent("lead", "working"),
                { ...agent("old", "idle", ""), runId: "old-run" },
                { ...agent("new", "working", ""), runId: "new-run" },
            ],
            ["lead", "old", "new"],
            lineage([r], {
                lead: { kind: "lead", runId: "run-1" },
                old: { kind: "worker", leadRunId: "run-1", taskId: "t-1" },
                new: { kind: "worker", leadRunId: "run-1", taskId: "t-1" },
            })
        );
        expect(shape(rows)).toEqual(["group:waveterm:2:0", "lead:run-1:1", "worker:t-1:new:+1>"]);
    });

    const reviewing = () =>
        run("run-1", [
            { id: "t-1", label: "t-1", state: "reviewing", runid: "work-run", reviewrunid: "review-run" } as TaskNode,
        ]);
    const reviewRoles = {
        lead: { kind: "lead", runId: "run-1" },
        worker: { kind: "worker", leadRunId: "run-1", taskId: "t-1" },
        reviewer: { kind: "worker", leadRunId: "run-1", taskId: "t-1" },
    } as const;

    it("keeps a task's row on its worker while a reviewer judges it, the reviewer folded beneath", () => {
        const rows = buildAgentTree(
            [
                agent("lead", "working"),
                { ...agent("reviewer", "working", ""), runId: "review-run" },
                { ...agent("worker", "idle", ""), runId: "work-run" },
            ],
            ["lead", "reviewer", "worker"],
            lineage([reviewing()], reviewRoles)
        );
        expect(shape(rows)).toEqual(["group:waveterm:2:0", "lead:run-1:1", "worker:t-1:worker:+1>"]);
    });

    it("lists the reviewer one level down when the task's fold is open", () => {
        const rows = buildAgentTree(
            [
                agent("lead", "working"),
                { ...agent("reviewer", "working", ""), runId: "review-run" },
                { ...agent("worker", "idle", ""), runId: "work-run" },
            ],
            ["lead", "reviewer", "worker"],
            lineage([reviewing()], reviewRoles),
            { collapsed: new Set(), doneOpen: new Map(), queuedOpen: new Set(), extrasOpen: new Set(["run-1:t-1"]) }
        );
        expect(shape(rows)).toEqual([
            "group:waveterm:2:0",
            "lead:run-1:1",
            "worker:t-1:worker:+1v",
            "  nested:t-1:reviewer",
        ]);
    });

    it("opens the fold on its own when a tab in it is asking", () => {
        const rows = buildAgentTree(
            [
                agent("lead", "working"),
                { ...agent("reviewer", "asking", ""), runId: "review-run" },
                { ...agent("worker", "idle", ""), runId: "work-run" },
            ],
            ["lead", "reviewer", "worker"],
            lineage([reviewing()], reviewRoles)
        );
        expect(shape(rows)).toEqual([
            "group:waveterm:2:1",
            "lead:run-1:1",
            "worker:t-1:worker:+1v",
            "  nested:t-1:reviewer",
        ]);
    });

    it("folds a finished reviewer's tab under its done task's ended worker", () => {
        const r = run("run-1", [{ id: "t-1", label: "t-1", state: "done", runid: "work-run" } as TaskNode]);
        const rows = buildAgentTree(
            [{ ...agent("reviewer", "idle", ""), runId: "review-run" }, agent("lead", "idle")],
            ["reviewer", "lead"],
            lineage([r], {
                lead: { kind: "lead", runId: "run-1" },
                reviewer: { kind: "worker", leadRunId: "run-1", taskId: "t-1" },
            }),
            { collapsed: new Set(), doneOpen: new Map([["run-1", 1]]), queuedOpen: new Set(), extrasOpen: new Set() }
        );
        expect(shape(rows)).toEqual(["group:waveterm:1:0", "lead:run-1:0", "done:1:true", "worker:t-1:-:+1>"]);
    });

    it("keeps an agent whose run is not loaded as a plain row", () => {
        const rows = buildAgentTree(
            [agent("w1", "working")],
            ["w1"],
            lineage([], { w1: { kind: "worker", leadRunId: "gone", taskId: "t-1" } })
        );
        expect(shape(rows)).toEqual(["group:waveterm:1:0", "parent:w1"]);
    });
});

describe("stageSubline", () => {
    it("says the verdict and the age, not the role the title already names", () => {
        expect(stageSubline("passed", "14m")).toBe("passed · 14m");
    });
    it("says a builder check's own word for its state in the verdict's place", () => {
        expect(stageSubline("reading", "2m")).toBe("reading · 2m");
    });
    it("is just the age while the stage is judging", () => {
        expect(stageSubline(undefined, "2m")).toBe("2m");
    });
});

describe("row multi-selection", () => {
    // five agent rows, a to e, in the order drawn
    const rows = ["a", "b", "c", "d", "e"];

    it("selectableRowIds takes a plain agent's and a lead's row, in order, and nothing else", () => {
        const tree = buildAgentTree(
            [vm("a", "idle", WAVE), vm("lead", "working", WAVE), vm("w", "working", WAVE), vm("c", "idle", LOOM)],
            ["a", "lead", "w", "c"],
            {
                runs: { r1: { runId: "r1", channelId: "ch", project: "waveterm", title: "run" } as RunInfo },
                roles: { lead: { kind: "lead", runId: "r1" }, w: { kind: "worker", leadRunId: "r1", taskId: "t1" } },
            } as unknown as Lineage
        );
        expect(selectableRowIds(tree)).toEqual(["a", "lead", "c"]);
        expect(selectableRowIds([{ kind: "terminal" }, { kind: "group" }, { kind: "parent" }])).toEqual([]);
    });

    it("a plain click selects one row, clears the rest and is the anchor", () => {
        expect(selectOnly("c")).toEqual({ ids: [], anchor: "c" });
        expect(NO_ROW_SELECTION).toEqual({ ids: [], anchor: null });
    });

    describe("Ctrl/Cmd+click", () => {
        it("starts from the focused agent's row, so the second row makes two", () => {
            const sel = toggleRow(selectOnly("a"), "c", "a", rows);
            expect(sel).toEqual({ ids: ["a", "c"], anchor: "c", mode: true });
        });

        it("starts from the row alone when nothing is focused, or the focus is no agent row", () => {
            expect(toggleRow(NO_ROW_SELECTION, "b", null, rows)).toEqual({ ids: ["b"], anchor: "b", mode: true });
            expect(toggleRow(NO_ROW_SELECTION, "b", "a-terminal", rows)).toEqual({
                ids: ["b"],
                anchor: "b",
                mode: true,
            });
        });

        it("adds a row in the order picked, and takes a picked row off again", () => {
            let sel = toggleRow(NO_ROW_SELECTION, "d", "d", rows);
            sel = toggleRow(sel, "a", "d", rows);
            sel = toggleRow(sel, "c", "d", rows);
            expect(sel.ids).toEqual(["d", "a", "c"]);
            sel = toggleRow(sel, "a", "d", rows);
            expect(sel).toEqual({ ids: ["d", "c"], anchor: "a", mode: true });
        });

        it("does not seed the focused agent again once it was toggled off", () => {
            let sel = toggleRow(selectOnly("a"), "b", "a", rows); // a, b
            sel = toggleRow(sel, "a", "a", rows); // b
            expect(sel.ids).toEqual(["b"]);
            sel = toggleRow(sel, "b", "a", rows); // none
            expect(sel.ids).toEqual([]);
            // empty again: the focus row seeds the next pick, as the first time
            expect(toggleRow(sel, "c", "a", rows).ids).toEqual(["a", "c"]);
        });

        it("leaves a row that is no agent row alone, and drops picked rows that are gone", () => {
            const sel = { ids: ["a", "x"], anchor: "a" };
            expect(toggleRow(sel, "terminal-1", "a", rows)).toBe(sel);
            expect(toggleRow(sel, "c", "a", rows).ids).toEqual(["a", "c"]);
        });
    });

    describe("a row's checkbox and a click in select mode", () => {
        it("pick that row alone (no focused row seeded) and stay in select mode with every row unticked", () => {
            let sel = toggleRow(selectOnly("a"), "c", null, rows);
            expect(sel).toEqual({ ids: ["c"], anchor: "c", mode: true });
            sel = toggleRow(sel, "c", null, rows);
            expect(sel).toEqual({ ids: [], anchor: "c", mode: true });
        });

        it("Done or Escape leaves select mode, unpicks every row and keeps the anchor", () => {
            expect(exitSelect({ ids: ["a", "c"], anchor: "c", mode: true })).toEqual({ ids: [], anchor: "c" });
        });

        it("the select bar counts the picked rows, and says what to do with none", () => {
            expect(selectBarLabel(0)).toBe("Pick agents");
            expect(selectBarLabel(1)).toBe("1 selected");
            expect(selectBarLabel(3)).toBe("3 selected");
        });
    });

    describe("Shift+click", () => {
        it("takes the rows from the last clicked row through the clicked one, in the order drawn", () => {
            expect(extendRow(selectOnly("b"), "d", "b", rows)).toEqual({
                ids: ["b", "c", "d"],
                anchor: "b",
                mode: true,
            });
            // upwards too
            expect(extendRow(selectOnly("d"), "b", "d", rows)).toEqual({
                ids: ["b", "c", "d"],
                anchor: "d",
                mode: true,
            });
        });

        it("keeps the anchor, so the next one ranges from the same row and replaces the last range", () => {
            let sel = extendRow(selectOnly("b"), "e", "b", rows);
            expect(sel.ids).toEqual(["b", "c", "d", "e"]);
            sel = extendRow(sel, "c", "b", rows);
            expect(sel).toEqual({ ids: ["b", "c"], anchor: "b", mode: true });
        });

        it("ranges from the last Ctrl/Cmd+clicked row", () => {
            const sel = toggleRow(selectOnly("a"), "c", "a", rows); // a, c; anchor c
            expect(extendRow(sel, "e", "a", rows).ids).toEqual(["c", "d", "e"]);
        });

        it("falls back to the focused agent when the anchor is gone, and to the row itself when neither is there", () => {
            expect(extendRow({ ids: [], anchor: "x" }, "c", "a", rows).ids).toEqual(["a", "b", "c"]);
            expect(extendRow(NO_ROW_SELECTION, "c", null, rows)).toEqual({ ids: ["c"], anchor: "c", mode: true });
        });

        it("leaves a row that is no agent row alone", () => {
            const sel = selectOnly("a");
            expect(extendRow(sel, "terminal-1", "a", rows)).toBe(sel);
        });
    });

    describe("closablePicked", () => {
        const vm = (id: string, extra: { runId?: string; state?: string; sleeping?: object } = {}) => ({
            id,
            name: id.toUpperCase(),
            state: extra.state ?? "idle",
            runId: extra.runId,
            sleeping: extra.sleeping,
        });
        const noRoles = { roles: {} };
        const runOf = (runId: string) => ({ title: `T-${runId}`, finished: runId !== "going" });
        const agents = [vm("a"), vm("b", { state: "working" }), vm("d", { sleeping: {} })];
        const all = ["a", "b", "d"];
        it("takes the picked agents that work for no run, in the order they were picked, with what the label reads", () => {
            const got = closablePicked({ ids: ["d", "b", "a"], anchor: "a" }, agents, all, noRoles, runOf);
            expect(got.runs).toEqual([]);
            expect(got.agents.map((r) => [r.vm.id, r.name, r.state, r.sleeping])).toEqual([
                ["d", "D", "idle", true],
                ["b", "B", "working", false],
                ["a", "A", "idle", false],
            ]);
        });
        it("is empty with no row picked, counting only rows still in the tree, and takes a single one (the select bar's Close)", () => {
            const none = { agents: [], runs: [] };
            expect(closablePicked(selectOnly("a"), agents, all, noRoles, runOf)).toEqual(none);
            expect(closablePicked({ ids: ["gone"], anchor: "gone" }, agents, all, noRoles, runOf)).toEqual(none);
            expect(closablePicked(NO_ROW_SELECTION, agents, all, noRoles, runOf)).toEqual(none);
            const one = closablePicked({ ids: ["a", "gone"], anchor: "a" }, agents, all, noRoles, runOf);
            expect(one.agents.map((r) => r.vm.id)).toEqual(["a"]);
        });
        it("takes a picked run agent's whole run, each run once, beside the plain agents picked", () => {
            const lineage = {
                roles: {
                    lead: { kind: "lead", runId: "r1" },
                    w: { kind: "worker", leadRunId: "r1", taskId: "t-1" },
                    s: { kind: "stage", leadRunId: "r1", stageRole: "plan-reviewer" },
                },
            } as const;
            const roster = [
                vm("lead", { runId: "r1" }),
                vm("w", { runId: "child", state: "working" }),
                vm("s", { runId: "stage-run" }),
                vm("q1", { runId: "going" }),
                vm("q2", { runId: "q-2" }),
                // a Quick run the agent q1 started in turn: a run of its own
                vm("nested", { runId: "q-3" }),
                vm("plain"),
            ];
            const rows = ["lead", "s", "q1", "q2", "plain", "nested"];
            const got = closablePicked(
                { ids: ["q1", "lead", "plain", "s", "q2"], anchor: "q2" },
                roster,
                rows,
                lineage,
                runOf
            );
            expect(got.agents.map((r) => r.vm.id)).toEqual(["plain"]);
            expect(got.runs.map((r) => [r.runId, r.title, r.finished, r.sessions.map((x) => x.vm.id)])).toEqual([
                ["going", "T-going", false, ["q1"]],
                ["r1", "T-r1", true, ["lead", "w", "s"]],
                ["q-2", "T-q-2", true, ["q2"]],
            ]);
            expect(got.runs[1].sessions[1]).toMatchObject({ name: "W", state: "working", sleeping: false });
        });
    });

    describe("pickedRowIds", () => {
        it("is the multi-selection's rows that are still in the tree", () => {
            expect(pickedRowIds({ ids: ["c", "x", "a"], anchor: "a" }, "b", rows)).toEqual(["c", "a"]);
        });
        it("is the focused agent alone with no multi-selection, and nothing when that is no agent row", () => {
            expect(pickedRowIds(NO_ROW_SELECTION, "b", rows)).toEqual(["b"]);
            expect(pickedRowIds(selectOnly("c"), "b", rows)).toEqual(["b"]);
            expect(pickedRowIds(NO_ROW_SELECTION, "terminal-1", rows)).toEqual([]);
            expect(pickedRowIds(NO_ROW_SELECTION, undefined, rows)).toEqual([]);
        });
        it("falls back to the focused agent when every picked row has gone", () => {
            expect(pickedRowIds({ ids: ["x", "y"], anchor: "x" }, "b", rows)).toEqual(["b"]);
        });
    });
});

describe("Discuss together", () => {
    const roots = new Map([
        ["waveterm", "D:\\code\\waveterm"],
        ["loom", "/home/u/loom"],
    ]);
    // a live claude or pi agent in a project, holding 62.5% of a 1M window
    const live = (id: string, over: Partial<AgentVM> = {}): AgentVM => ({
        ...vm(id, "working"),
        agent: "claude",
        project: "waveterm",
        usage: { contextpct: 62.5, contextmax: 1_000_000 },
        ...over,
    });

    describe("seatableOf", () => {
        it("makes a seat of a claude or pi agent: its project's path, harness and the tokens in its context now", () => {
            expect(seatableOf(live("a"), roots)).toEqual({
                id: "a",
                name: "a",
                project: "D:\\code\\waveterm",
                harness: "claude",
                context: 625_000,
                task: "",
            });
            expect(seatableOf(live("p", { agent: "pi", project: "loom", usage: { contextpct: 21 } }), roots)).toEqual({
                id: "p",
                name: "p",
                project: "/home/u/loom",
                harness: "pi",
                // no window size known: the context cannot be priced
                context: 0,
                task: "",
            });
        });

        it("refuses a terminal, a background agent and any other harness", () => {
            expect(seatableOf(live("t", { kind: "terminal" }), roots)).toBeNull();
            expect(seatableOf(live("b", { kind: "background" }), roots)).toBeNull();
            expect(seatableOf(live("c", { agent: "codex" }), roots)).toBeNull();
            expect(seatableOf(live("o", { agent: "opencode" }), roots)).toBeNull();
            expect(seatableOf(live("n", { agent: undefined }), roots)).toBeNull();
        });

        it("takes where the agent runs when its project is not registered, and refuses one with no path at all", () => {
            expect(seatableOf(live("a", { project: "elsewhere", cwd: "/work/x" }), roots)?.project).toBe("/work/x");
            expect(seatableOf(live("a", { project: "elsewhere" }), roots)).toBeNull();
            expect(seatableOf(live("a", { project: undefined }), roots)).toBeNull();
        });

        // one seat rule: Setup's seatableAgents, which the tree asks with no council project to fall back on
        it("seats what Setup's rule seats, with the same project path", () => {
            const registry = Object.fromEntries([...roots].map(([name, path]) => [name, { path }]));
            const cases = [
                live("reg"),
                live("cwd", { project: "elsewhere", cwd: "/work/x" }),
                live("both", { cwd: "/work/y" }),
                live("none", { project: "elsewhere" }),
                live("term", { kind: "terminal" }),
                // no project name of its own: the one its transcript sits under
                live("tp", { project: undefined, transcriptPath: "/home/u/.claude/projects/home-u-loom/def.jsonl" }),
            ];
            for (const a of cases) {
                const [setup] = seatableAgents([a], registry, "");
                expect(seatableOf(a, roots)).toEqual(setup?.project ? setup : null);
            }
            expect(seatableOf(cases[2], roots)?.project).toBe("D:\\code\\waveterm");
            expect(seatableOf(cases[5], roots)?.project).toBe("/home/u/loom");
        });
    });

    describe("discussTogetherSeats", () => {
        const agents = [
            live("a"),
            live("b", { agent: "pi", project: "loom" }),
            live("c", { agent: "codex" }),
            live("d"),
        ];

        it("is the picked agents' seats in the order picked, from two up", () => {
            expect(discussTogetherSeats(["b", "a"], agents, roots).map((s) => s.id)).toEqual(["b", "a"]);
            expect(discussTogetherSeats(["a", "b", "d"], agents, roots).map((s) => s.project)).toEqual([
                "D:\\code\\waveterm",
                "/home/u/loom",
                "D:\\code\\waveterm",
            ]);
        });

        it("is empty for one agent, whatever it is", () => {
            expect(discussTogetherSeats(["a"], agents, roots)).toEqual([]);
            expect(discussTogetherSeats([], agents, roots)).toEqual([]);
        });

        it("leaves out a picked agent that cannot sit in a council, and offers nothing when fewer than two can", () => {
            expect(discussTogetherSeats(["a", "c", "d"], agents, roots).map((s) => s.id)).toEqual(["a", "d"]);
            expect(discussTogetherSeats(["a", "c"], agents, roots)).toEqual([]);
        });

        it("skips an id that is not in the roster", () => {
            expect(discussTogetherSeats(["a", "gone", "b"], agents, roots).map((s) => s.id)).toEqual(["a", "b"]);
        });
    });
});

describe("pairPickable (Pair: worker + judge)", () => {
    // a live claude agent with a tab of its own: no project path is needed, a pair reads the same code through its tab
    const live = (id: string, over: Partial<AgentVM> = {}): AgentVM => ({
        ...vm(id, "idle"),
        agent: "claude",
        blockId: `block-${id}`,
        ...over,
    });
    const side = (tab: string): PairSide => ({ tab, name: tab, harness: "claude" });
    const inPair = (worker: string, ...judges: string[]): PairInfo => ({
        id: `pair-${worker}`,
        project: "waveterm",
        worker: side(worker),
        judges: judges.map(side),
        state: "relaying",
        stopreason: "",
        owed: false,
        messagecount: 0,
        lastts: 0,
        updatedts: 0,
    });
    const agents = [
        live("a"),
        live("b", { agent: "pi" }),
        live("c", { agent: "codex" }),
        live("d"),
        live("t", { kind: "terminal" }),
        live("bg", { kind: "background" }),
        live("sleepy", { sleeping: { since: 1, freedBytes: 1 } }),
    ];

    it("is the two picked agents, the first picked working and the second judging", () => {
        const got = pairPickable(["b", "a"], agents, []);
        expect(got?.worker.id).toBe("b");
        expect(got?.judge.id).toBe("a");
        expect(pairPickable(["a", "b"], agents, [])?.worker.id).toBe("a");
    });

    it("takes a claude and a pi agent, and a sleeping one, whose pair wakes it with its first message", () => {
        expect(pairPickable(["a", "sleepy"], agents, [])).not.toBeNull();
        expect(pairPickable(["b", "sleepy"], agents, [])).not.toBeNull();
    });

    it("offers nothing for fewer or more than two picked", () => {
        expect(pairPickable([], agents, [])).toBeNull();
        expect(pairPickable(["a"], agents, [])).toBeNull();
        expect(pairPickable(["a", "b", "d"], agents, [])).toBeNull();
    });

    it("offers nothing when either one is a codex agent, a terminal or a background agent: they cannot be messaged", () => {
        expect(pairPickable(["a", "c"], agents, [])).toBeNull();
        expect(pairPickable(["c", "a"], agents, [])).toBeNull();
        expect(pairPickable(["a", "t"], agents, [])).toBeNull();
        expect(pairPickable(["bg", "a"], agents, [])).toBeNull();
        expect(pairPickable(["a", "n"], [...agents, live("n", { agent: undefined })], [])).toBeNull();
        // ⚖ under a reply asks the same rule: no tab yet, nothing to send a prompt to
        expect(pairPickable(["a", "nb"], [...agents, live("nb", { blockId: undefined })], [])).toBeNull();
    });

    it("offers nothing when either one is already in a pair, as the working agent or as a judge", () => {
        expect(pairPickable(["a", "b"], agents, [inPair("a", "d")])).toBeNull();
        expect(pairPickable(["b", "d"], agents, [inPair("a", "d")])).toBeNull();
        // another pair does not matter
        expect(pairPickable(["b", "sleepy"], agents, [inPair("a", "d")])).not.toBeNull();
    });

    it("counts a pair that has ended as no pair", () => {
        expect(pairPickable(["a", "b"], agents, [{ ...inPair("a", "d"), state: "ended" }])).not.toBeNull();
    });

    it("offers nothing for an id that is not in the roster", () => {
        expect(pairPickable(["a", "gone"], agents, [])).toBeNull();
        expect(pairPickable(["gone", "a"], agents, [])).toBeNull();
    });
});

describe("agentsInCouncil", () => {
    const council = (state: Council["state"], ...agents: string[]): Council =>
        ({
            id: `c-${state}`,
            project: "/work/a",
            feature: "F",
            state,
            round: 1,
            experts: [
                { id: "security", name: "Security", brief: "b", model: "" },
                ...agents.map((a) => ({
                    id: `agent-${a}`,
                    name: a,
                    brief: "",
                    model: "",
                    agent: a,
                    harness: "claude",
                })),
            ],
        }) as unknown as Council;

    it("is the agents seated in a council that runs or waits on the person", () => {
        const ids = agentsInCouncil([council("running", "w", "u"), council("awaiting-you", "x")]);
        expect([...ids].sort()).toEqual(["u", "w", "x"]);
    });

    it("leaves out a queued council, an ended one and the role experts", () => {
        const ids = agentsInCouncil([
            council("queued", "q"),
            council("done", "d"),
            council("failed", "f"),
            council("stopped", "s"),
            council("not-run", "n"),
        ]);
        expect(ids.size).toBe(0);
    });

    it("is empty for a list not loaded yet", () => {
        expect(agentsInCouncil(null).size).toBe(0);
        expect(agentsInCouncil(undefined).size).toBe(0);
    });
});

describe("backgroundTaskRows", () => {
    const NOW = 1_800_000_000_000;
    const MIN = 60_000;
    const task = (over: Partial<BackgroundTask> & Pick<BackgroundTask, "toolUseId">): BackgroundTask => ({
        label: over.toolUseId,
        status: "running",
        ...over,
    });
    const monitor = (toolUseId: string, over: Partial<BackgroundTask> = {}): BackgroundTask =>
        task({ toolUseId, monitor: true, taskId: `id-${toolUseId}`, events: [], ...over });
    const shell = (toolUseId: string, over: Partial<BackgroundTask> = {}): BackgroundTask =>
        task({ toolUseId, taskId: `id-${toolUseId}`, outputFile: `/tmp/${toolUseId}.output`, ...over });

    it("is empty for an agent with no tasks, or whose list is not loaded", () => {
        expect(backgroundTaskRows(undefined, true, NOW)).toEqual([]);
        expect(backgroundTaskRows([], true, NOW)).toEqual([]);
    });

    it("gives no row to a shell that only waits on a council or another agent", () => {
        const rows = backgroundTaskRows(
            [
                shell("council", { command: "wsh council wait c1 --timeout 0" }),
                shell("agent", { command: "wsh agents wait 4f2e" }),
                shell("build", { command: "task check:ts" }),
            ],
            true,
            NOW
        );
        expect(rows.map((r) => r.key)).toEqual(["build"]);
    });

    it("lists only the running tasks: an ended or stopped one leaves the tree", () => {
        const rows = backgroundTaskRows(
            [
                shell("done", { status: "completed" }),
                monitor("watch"),
                shell("broke", { status: "failed" }),
                monitor("expired", { status: "stopped" }),
                shell("build"),
            ],
            true,
            NOW
        );
        expect(rows.map((r) => r.key)).toEqual(["watch", "build"]);
    });

    it("keeps the order the agent started them in, monitors and shells mixed", () => {
        const rows = backgroundTaskRows([shell("a"), monitor("b"), shell("c"), monitor("d")], true, NOW);
        expect(rows.map((r) => r.key)).toEqual(["a", "b", "c", "d"]);
        expect(rows.map((r) => r.kind)).toEqual(["shell", "monitor", "shell", "monitor"]);
    });

    it("lists none for an agent that is not live: its transcript still says running, its process is gone", () => {
        expect(backgroundTaskRows([monitor("m"), shell("s")], false, NOW)).toEqual([]);
    });

    it("labels a row with the task's label and its second line from the task's own words", () => {
        const [m, s] = backgroundTaskRows(
            [
                monitor("m", { label: "watch the build log", startMs: NOW - 2 * MIN }),
                shell("s", { label: "npm run dev", startMs: NOW - 5 * MIN }),
            ],
            true,
            NOW
        );
        expect(m.label).toBe("watch the build log");
        expect(m.sub).toBe("no events yet · 2m");
        expect(s.label).toBe("npm run dev");
        expect(s.sub).toBe("running · 5m");
    });

    describe("a task that left a server listening", () => {
        const server = (over: Partial<DevServerRow> = {}): DevServerRow => ({
            pid: 12208,
            createms: NOW - 19 * MIN,
            ports: [4310],
            name: "node.exe",
            cmdline: "node --env-file-if-exists=.env ./dist/server/entry.mjs",
            cwd: "D:\\Workspace\\SIEM\\apps\\portal\\web",
            byagent: true,
            launchercmdline: "bash -c cd /d/Workspace/SIEM/apps/portal && pnpm -C web start",
            ...over,
        });
        const portal = (over: Partial<BackgroundTask> = {}) =>
            shell("p", {
                label: "Start the built portal on 4310",
                command: "cd /d/Workspace/SIEM/apps/portal && pnpm -C web start",
                ...over,
            });

        it("names the row by the server and its port, and keeps the agent's words as its hint", () => {
            const [r] = backgroundTaskRows([portal()], true, NOW, [server()]);
            expect(r.label).toBe("portal/web · 4310");
            expect(r.hint).toBe("Start the built portal on 4310");
        });

        it("names the lowest port of a server that listens on several", () => {
            const [r] = backgroundTaskRows([portal()], true, NOW, [server({ ports: [4310, 24678] })]);
            expect(r.label).toBe("portal/web · 4310");
        });

        it("keeps the agent's words while no server it launched is listening", () => {
            const other = server({ launchercmdline: "bash -c npm run dev" });
            for (const servers of [null, [], [other]]) {
                const [r] = backgroundTaskRows([portal()], true, NOW, servers);
                expect(r.label).toBe("Start the built portal on 4310");
                expect(r.hint).toBeNull();
            }
        });

        it("leaves a Monitor's label alone", () => {
            const [m] = backgroundTaskRows(
                [monitor("m", { label: "watch the portal", command: "pnpm -C web start" })],
                true,
                NOW,
                [server({ launchercmdline: "pnpm -C web start" })]
            );
            expect(m.label).toBe("watch the portal");
        });
    });

    it("says what a Monitor reported in its second line", () => {
        const [m] = backgroundTaskRows(
            [monitor("m", { startMs: NOW - 10 * MIN, events: [{ ts: NOW - 3 * MIN, lines: ["ready"] }] })],
            true,
            NOW
        );
        expect(m.sub).toBe("1 event · 3m ago");
    });

    it("gives a Monitor with a timeout the time it has left and when it expires, a shell and a persistent one neither", () => {
        const rows = backgroundTaskRows(
            [
                monitor("timed", { startMs: NOW - 12 * MIN, timeoutMs: 30 * MIN }),
                monitor("forever", { startMs: NOW - 12 * MIN, persistent: true }),
                shell("build", { startMs: NOW - 12 * MIN }),
            ],
            true,
            NOW
        );
        expect(rows[0].left).toBe("18m left");
        expect(rows[0].expiresAt).toBe(NOW + 18 * MIN);
        expect(rows[1].left).toBeNull();
        expect(rows[1].expiresAt).toBeNull();
        expect(rows[2].left).toBeNull();
        expect(rows[2].expiresAt).toBeNull();
    });

    it("makes a row a click target only when the peek can name it and has something to show", () => {
        const rows = backgroundTaskRows(
            [
                monitor("m"),
                // a Monitor has an Events tab and needs no output file
                monitor("m-bare", { outputFile: undefined }),
                shell("s"),
                // no output file: nothing to show
                shell("s-quiet", { outputFile: undefined }),
                // no task id (its start result is not in the transcript tail): monitorPeekAtom cannot name it
                monitor("m-anon", { taskId: undefined }),
                shell("s-anon", { taskId: undefined }),
            ],
            true,
            NOW
        );
        expect(rows.map((r) => r.peekId)).toEqual(["id-m", "id-m-bare", "id-s", null, null, null]);
    });

    it("hands the row its task unchanged, so the peek can open on it", () => {
        const t = monitor("m");
        expect(backgroundTaskRows([t], true, NOW)[0].task).toBe(t);
    });
});

describe("tasksShown", () => {
    it("shows a few running tasks whatever the fold", () => {
        expect(tasksShown(1, undefined)).toBe(true);
        expect(tasksShown(TASK_FOLD_AT - 1, false)).toBe(true);
    });

    it("folds from TASK_FOLD_AT on until the person opens them", () => {
        expect(tasksShown(TASK_FOLD_AT, undefined)).toBe(false);
        expect(tasksShown(TASK_FOLD_AT + 2, false)).toBe(false);
        expect(tasksShown(TASK_FOLD_AT, true)).toBe(true);
    });
});

describe("workerRowTone (D18)", () => {
    const t = (state: string) => ({ id: "t-1", state }) as TaskNode;

    it("reads a failed task as an error, a stalled one as a warning", () => {
        for (const state of ["failed", "verify-failed", "blocked-merge", "review-failed"]) {
            expect(workerRowTone(t(state))).toBe("error");
        }
        expect(workerRowTone(t("stalled"))).toBe("warning");
    });

    it("gives every other state no tone", () => {
        for (const state of ["pending", "ready", "running", "reviewing", "verifying", "done", "skipped", "cancelled"]) {
            expect(workerRowTone(t(state))).toBeUndefined();
        }
    });
});

describe("stageRowAge", () => {
    const NOW = 10 * 60_000;
    const vm = (id: string, extra: Partial<AgentVM> = {}): AgentVM => ({ id, name: id, task: "", state: "idle", ...extra });
    it("is a live stage session's age", () => {
        expect(stageRowAge(vm("rev", { idleSince: NOW - 5 * 60_000 }), NOW)).toBe("5m");
    });
    it("is none for an ended reviewer, whose end the tree does not know", () => {
        const ended = vm(endedReviewerId("run-1", "rv-full"), { idleSince: NOW - 5 * 60_000 });
        expect(stageRowAge(ended, NOW)).toBeUndefined();
        expect(stageSubline("passed", stageRowAge(ended, NOW))).toBe("passed");
    });
});

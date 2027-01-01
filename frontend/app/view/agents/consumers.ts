// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: the Consumers panel's rows. Joins a GetConsumersCommand reading with the roster and, where the Resource Manager
// runs (Windows, macOS), each agent's CPU and heaviest command from its snapshot; groups a run's lead, workers and
// reviewers under their run, ranks agents, runs and arcterm's own processes in one list by CPU, RAM or the window's spend
// (listItems), and marks what to warn about and which actions a row offers. consumerspanel.tsx draws it. No React, no store.

import { agentWork, arcCpu, type AgentWork } from "@/app/cockpit/resmon";
import type { AgentState, AgentVM } from "./agentsviewmodel";
import type { TickState } from "./commitselection";
import { runHeadline } from "./projectoverviewmodel";
import { fmtClock } from "./runcompletion";
import { aggregateSessionUsage, type SessionUsage } from "./sessionusage";
import { formatGB } from "./workercapacity";

// the column the list ranks by, each one the figure of the app bar that was clicked
export type ConsumersSort = "cpu" | "ram" | "spend";

// past this many tokens in the window (cache reads left out), the busiest agent gets the burn warning
export const BURN_WARN_TOKENS = 500_000;

// The panel's token count: every class but cache reads, which re-read the same context at a tenth of input's price
// and would put nearly every working agent past BURN_WARN_TOKENS (spec decision 3). The cost still prices them.
function countedTokens(u: SessionUsage): number {
    return u.classes.reduce((n, c) => (c.cls === "cacheRead" ? n : n + c.tokens), 0);
}

// the roster's state dots (runstrip.ts SEG_FILL's colors)
export const STATE_DOT: Record<AgentState, string> = {
    working: "bg-working",
    asking: "bg-warning",
    idle: "bg-muted",
};

// the harnesses the server may put to sleep (agentsleep.Harnesses); codex never sleeps. Here, not in agentsleep.ts (which
// re-exports it): agentsleep.ts imports ramLabel from this file, and pulls in RpcApi and the store, which this pure file
// stays clear of.
export const SLEEPABLE_AGENTS: ReadonlySet<string> = new Set(["claude", "pi", "agy"]);

/** Whether Sleep is offered for an agent: awake and idle or asking you, on a harness that resumes, and not working for a
 *  run (a run's lead and workers never sleep). An asking agent sleeps with its question kept (wavesrv holds the answer
 *  you give it for its wake); one that is working is never offered it. The server decides again when asked. The one
 *  rule behind the sidebar row's Sleep, the Consumers panel and the palette. A kind of "agent" is an agent; a terminal
 *  or a background task is not. */
export function canSleep(vm: AgentVM): boolean {
    return (
        vm.sleeping == null &&
        (vm.state === "idle" || vm.state === "asking") &&
        (vm.kind == null || vm.kind === "agent") &&
        vm.runId == null &&
        SLEEPABLE_AGENTS.has(vm.agent ?? "")
    );
}

/** Whether what types into an agent's terminal (Interrupt, /compact, /clear, the Resume nudge, the plan review's
 *  continue) can reach it: it has a terminal block, and is awake. A sleeping agent's process has ended, so its PTY is
 *  dead: Wake, or a message that wakes it, is the way in. */
export function canDrive(vm: Pick<AgentVM, "blockId" | "sleeping">): boolean {
    return vm.blockId != null && vm.sleeping == null;
}

// the group of sleeping agents: always the last, whatever else ranks above it
export const SLEEPING_GROUP = "sleeping";

export interface ConsumerRow {
    id: string; // tab id
    name: string;
    project?: string;
    state: AgentState;
    model?: string; // the roster's family and version label ("opus 5.5")
    ramBytes?: number;
    tokens?: number; // tokens of the window, cache reads left out (countedTokens)
    spendUsd?: number; // their client-side cost estimate, as the rail prices it
    opus: boolean; // a Claude agent on Opus
    burn: boolean; // the busiest agent, past BURN_WARN_TOKENS
    canSonnet: boolean;
    sleeping: boolean; // asleep: no process, so no RAM; Wake instead of Sleep
    canSleep: boolean; // awake and idle or asking, on a harness that resumes, and not working for a run
    work?: AgentWork; // its CPU and heaviest command, where the Resource Manager reads them; absent asleep
    dag?: ConsumerDag; // a run worker's task, for Stop
    runId?: string; // the orchestrator run it works for, which groups it: a lead's own, a dag child's owner
    lead: boolean; // the lead of that run
    vm: AgentVM;
}

// the group of the agents you opened: headless, so it is always the first, never under a run's rows
export const AGENTS_GROUP = "agents";

/** A run's sums, which its folded row shows in the columns its lead and workers fill when it is open. A sum is absent
 * while none of its rows was read. */
export interface RunTotals {
    ramBytes?: number;
    tokens?: number;
    spendUsd?: number;
    cpu?: number;
    working: number; // how many of its agents are working
}

export interface ConsumerGroup {
    key: string; // the owner run id, AGENTS_GROUP for the agents you opened, or SLEEPING_GROUP
    label?: string; // a run's title ("Build Gọn lại sidebar Agent"), "Sleeping"
    run?: RunTotals; // a run's group: one row that opens onto its lead and workers
    rows: ConsumerRow[];
}

export interface OwnUsage {
    label: "Interface" | "Server" | "Host" | "Terminals";
    bytes?: number;
    cpu?: number; // where the Resource Manager reads it; never for Terminals, whose processes it counts under no one name
}

export interface ConsumersView {
    freeBytes: number;
    totalBytes: number;
    groups: ConsumerGroup[];
    own: OwnUsage[];
    agentsBytes?: number; // every agent's RAM: 0 with none running, absent while none is read
    appBytes?: number; // the whole app: its own processes and every agent; absent while nothing is read
    inRamBytes?: number; // what the whole app holds in RAM now: on macOS appBytes also counts what was compressed or swapped out
    swapBytes: number; // every app's, swapped out to disk
}

// what the reading counted, or undefined when it counted nothing
function sumRead(values: (number | undefined)[]): number | undefined {
    const read = values.filter((v): v is number => v !== undefined);
    return read.length === 0 ? undefined : read.reduce((a, b) => a + b, 0);
}

// the figure the sorted column shows; undefined while it reads –
function measure(
    f: { ramBytes?: number; tokens?: number; spendUsd?: number; cpu?: number },
    sort: ConsumersSort
): number | undefined {
    switch (sort) {
        case "cpu":
            return f.cpu !== undefined && f.cpu < 0 ? undefined : f.cpu;
        case "ram":
            return f.ramBytes;
        case "spend":
            return f.tokens === undefined ? undefined : (f.spendUsd ?? 0);
    }
}

function weight(r: ConsumerRow, sort: ConsumersSort): number | undefined {
    return measure({ ...r, cpu: r.work?.cpu }, sort);
}

// heaviest first; an unread value after every read one; ties by name
function byWeight(sort: ConsumersSort) {
    return (a: ConsumerRow, b: ConsumerRow): number => {
        const wa = weight(a, sort);
        const wb = weight(b, sort);
        if (wa === undefined || wb === undefined) {
            if (wa !== wb) {
                return wa === undefined ? 1 : -1;
            }
        } else if (wa !== wb) {
            return wb - wa;
        }
        return a.name.localeCompare(b.name);
    };
}

// moves the agents you opened to the front and the Sleeping group to the end; the runs keep their order between
function pinEnds(groups: ConsumerGroup[]): void {
    const first = groups.findIndex((g) => g.key === AGENTS_GROUP);
    if (first > 0) {
        groups.unshift(...groups.splice(first, 1));
    }
    const at = groups.findIndex((g) => g.key === SLEEPING_GROUP);
    if (at >= 0) {
        groups.push(...groups.splice(at, 1));
    }
}

function runTotals(rows: ConsumerRow[]): RunTotals {
    return {
        ramBytes: sumRead(rows.map((r) => r.ramBytes)),
        tokens: sumRead(rows.map((r) => r.tokens)),
        spendUsd: sumRead(rows.map((r) => (r.tokens === undefined ? undefined : (r.spendUsd ?? 0)))),
        cpu: sumRead(rows.map((r) => r.work?.cpu)),
        working: rows.filter((r) => r.state === "working").length,
    };
}

// a group ranks by its heaviest row, a run by its sum: it shows as one row
function groupWeight(g: ConsumerGroup, sort: ConsumersSort): number | undefined {
    if (g.run != null) {
        return measure(g.run, sort);
    }
    return weight(g.rows[0], sort);
}

function byGroupWeight(sort: ConsumersSort) {
    return (a: ConsumerGroup, b: ConsumerGroup): number => {
        const wa = groupWeight(a, sort);
        const wb = groupWeight(b, sort);
        if (wa !== wb) {
            if (wa === undefined || wb === undefined) {
                return wa === undefined ? 1 : -1;
            }
            return wb - wa;
        }
        return a.key.localeCompare(b.key);
    };
}

// the lead first, then its workers and reviewers by weight
function byLeadThenWeight(sort: ConsumersSort) {
    const w = byWeight(sort);
    return (a: ConsumerRow, b: ConsumerRow): number => (a.lead !== b.lead ? (a.lead ? -1 : 1) : w(a, b));
}

/** A run's title, the head of its group: the first line of its goal, "Build X" of a spec's run; its short id when the
 * goal was not read. */
export function runGroupLabel(runId: string, goal: string | undefined): string {
    return goal?.trim() ? runHeadline(goal).title : `Run ${runId.slice(0, 8)}`;
}

/** What a row under its run's head is called: the head already names the run, so its lead is "Lead", and a worker
 * leads with its task ("t-2 · Add the owner run"), or is "Task t-2" when its tab is named for its project as the
 * Resource Manager names it; a reviewer's name says its task already ("review t-4"). */
export function runRowName(r: Pick<ConsumerRow, "name" | "lead" | "dag" | "project">): string {
    if (r.lead) {
        return "Lead";
    }
    if (r.dag != null && !r.name.includes(r.dag.taskid)) {
        return !r.name || r.name === r.project ? `Task ${r.dag.taskid}` : `${r.dag.taskid} · ${r.name}`;
    }
    return r.name;
}

export function buildConsumers(
    data: CommandGetConsumersRtnData,
    agents: AgentVM[],
    sort: ConsumersSort,
    snap: ResMonSnapshotData | null = null
): ConsumersView {
    const byId = new Map(agents.map((a) => [a.id, a]));
    const rows: ConsumerRow[] = [];
    const goals = new Map<string, string>();
    for (const c of data.agents ?? []) {
        const vm = byId.get(c.tabid);
        if (vm == null) {
            continue; // the roster has not seen it yet: nothing to name it by or open
        }
        const usage = c.tokensread ? aggregateSessionUsage(c.tokens ?? []) : undefined;
        const opus = vm.agent === "claude" && (vm.model ?? "").startsWith("opus");
        const sleeping = vm.sleeping != null;
        // the server names the run; a reading from before it did still has the worker's task
        const runId = c.runid || c.dag?.runid || undefined;
        if (runId != null && c.rungoal) {
            goals.set(runId, c.rungoal);
        }
        rows.push({
            id: vm.id,
            name: vm.name,
            project: vm.project,
            state: vm.state,
            model: vm.model,
            // an asleep agent's process is gone: whatever the reading attributed to it is not its own
            ramBytes: sleeping ? undefined : c.rambytes,
            tokens: usage === undefined ? undefined : countedTokens(usage),
            spendUsd: usage?.totalSpendUsd,
            opus,
            burn: false,
            canSonnet: opus && !sleeping,
            sleeping,
            canSleep: c.dag == null && canSleep(vm),
            work: sleeping ? undefined : (agentWork(snap, c.blockid) ?? undefined),
            dag: c.dag,
            runId,
            lead: runId != null && vm.runId === runId,
            vm,
        });
    }
    // an asleep agent spends nothing now, so it is never the one burning
    const busiest = rows
        .filter((r) => !r.sleeping && (r.tokens ?? 0) > BURN_WARN_TOKENS)
        .sort((a, b) => b.tokens! - a.tokens!)[0];
    if (busiest != null) {
        busiest.burn = true;
    }
    const groups = new Map<string, ConsumerGroup>();
    for (const r of rows) {
        const run = r.runId;
        const key = r.sleeping ? SLEEPING_GROUP : (run ?? AGENTS_GROUP);
        const label = r.sleeping ? "Sleeping" : run ? runGroupLabel(run, goals.get(run)) : undefined;
        const g = groups.get(key) ?? { key, label, rows: [] };
        g.rows.push(r);
        groups.set(key, g);
    }
    const ordered = [...groups.values()];
    for (const g of ordered) {
        if (g.key !== AGENTS_GROUP && g.key !== SLEEPING_GROUP) {
            g.rows.sort(byLeadThenWeight(sort));
            g.run = runTotals(g.rows);
        } else {
            g.rows.sort(byWeight(sort));
        }
    }
    ordered.sort(byGroupWeight(sort));
    pinEnds(ordered);
    const cpu = arcCpu(snap);
    const own: OwnUsage[] = [
        { label: "Interface", bytes: data.interfacebytes, cpu: cpu.interface },
        { label: "Server", bytes: data.serverbytes, cpu: cpu.server },
        { label: "Host", bytes: data.hostbytes, cpu: cpu.host },
        { label: "Terminals", bytes: data.terminalsbytes },
    ];
    // Own leaves the agents out (Terminals is wavesrv's tree minus them), so they are added back, one the roster has
    // not seen yet included: it is still RAM the app holds
    const agentBytes = (data.agents ?? []).map((c) => c.rambytes);
    return {
        freeBytes: data.availablebytes,
        totalBytes: data.totalbytes,
        groups: ordered,
        own,
        agentsBytes: agentBytes.length === 0 ? 0 : sumRead(agentBytes),
        appBytes: sumRead([...own.map((o) => o.bytes), ...agentBytes]),
        inRamBytes: data.inrambytes,
        swapBytes: data.swapusedbytes,
    };
}

/** Keeps the rows where they were while the panel stays open: a new reading does not move a row. `held` is the row
 * ids in the order the panel first drew them (null on open: the view's own ranking is kept). A row not in `held` (an
 * agent that started since) goes after the held ones of its group, a new group after the held groups, both in the
 * view's ranking. The agents you opened stay first and the Sleeping group last whatever their rows' held places (an
 * agent that fell asleep while the panel was open). Returns the view in that order and the order to hold next. */
export function holdOrder(view: ConsumersView, held: string[] | null): { view: ConsumersView; order: string[] } {
    const flat = (groups: ConsumerGroup[]) => groups.flatMap((g) => g.rows.map((r) => r.id));
    if (held == null) {
        return { view, order: flat(view.groups) };
    }
    const at = new Map(held.map((id, i) => [id, i]));
    // a stable sort keeps the view's ranking among the rows `held` does not know
    const pos = (id: string) => at.get(id) ?? Infinity;
    const byHeld = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);
    const groups = view.groups.map((g) => ({ ...g, rows: [...g.rows].sort((a, b) => byHeld(pos(a.id), pos(b.id))) }));
    const first = (g: ConsumerGroup) => Math.min(...g.rows.map((r) => pos(r.id)));
    groups.sort((a, b) => byHeld(first(a), first(b)));
    pinEnds(groups);
    return { view: { ...view, groups }, order: flat(groups) };
}

/** One row of the panel's list: an agent you opened, a run with its agents under it, or one of arcterm's own processes. */
export type ConsumersItem =
    | { key: string; kind: "agent"; row: ConsumerRow }
    | { key: string; kind: "run"; group: ConsumerGroup }
    | { key: string; kind: "own"; own: OwnUsage };

function itemRam(i: ConsumersItem): number | undefined {
    return i.kind === "agent" ? i.row.ramBytes : i.kind === "run" ? i.group.run?.ramBytes : i.own.bytes;
}

function itemWeight(i: ConsumersItem, sort: ConsumersSort): number | undefined {
    if (i.kind === "own") {
        return sort === "cpu" ? i.own.cpu : i.own.bytes;
    }
    return i.kind === "agent" ? weight(i.row, sort) : groupWeight(i.group, sort);
}

// heaviest first, an unread figure after every read one; 0 when neither leads
function heavier(a: number | undefined, b: number | undefined): number {
    if (a === undefined || b === undefined) {
        return a === b ? 0 : a === undefined ? 1 : -1;
    }
    return b - a;
}

/** The panel's one list, heaviest first: what holds the RAM (or takes the CPU) leads it, whether an agent, a run (by its
 * sum) or arcterm's own process. Ranked by spend, arcterm's own, which spend nothing, stay under every agent, by their RAM.
 * Equal figures, and the unread ones at the end, go by RAM. The sleeping are left out: they hold nothing, and have their
 * own fold. `held` is the order the panel first drew (null on open, or when another column is picked): a held row keeps
 * its place whatever a new reading says, and one that started since goes after them. */
export function listItems(
    view: ConsumersView,
    sort: ConsumersSort,
    held: string[] | null
): { items: ConsumersItem[]; order: string[] } {
    const items: ConsumersItem[] = [];
    for (const g of view.groups) {
        if (g.run != null) {
            items.push({ key: g.key, kind: "run", group: g });
        } else if (g.key !== SLEEPING_GROUP) {
            items.push(...g.rows.map((row) => ({ key: row.id, kind: "agent" as const, row })));
        }
    }
    items.push(...view.own.map((own) => ({ key: `own:${own.label}`, kind: "own" as const, own })));
    const at = new Map(held?.map((key, i) => [key, i]));
    items.sort((a, b) => {
        const pa = at.get(a.key) ?? Infinity;
        const pb = at.get(b.key) ?? Infinity;
        if (pa !== pb) {
            return pa < pb ? -1 : 1;
        }
        if (sort === "spend" && (a.kind === "own") !== (b.kind === "own")) {
            return a.kind === "own" ? 1 : -1;
        }
        return heavier(itemWeight(a, sort), itemWeight(b, sort)) || heavier(itemRam(a), itemRam(b));
    });
    return { items, order: items.map((i) => i.key) };
}

/** A command as a narrow row names it: an absolute path by its file alone, since its folders pushed the program's own
 * name out of the row ("node /opt/homebrew/…"). The row's tooltip and the kill keep it in full. */
export function shortCommand(label: string): string {
    return label.replace(/(^|\s)(?:~|[A-Za-z]:)?[\\/](?:[^\s\\/]+[\\/])+([^\s\\/]+)/g, "$1$2");
}

// the bunch of sleeping agents opened with no project, named as the sidebar names its folder (agentsidebarmodel's Home)
const NO_PROJECT = "Home";

/** The sleeping agents of one project, which the panel's fold counts and heads. */
export interface SleepingProject {
    project: string;
    rows: ConsumerRow[];
}

/** Pure: the Sleeping group's rows bunched by project, each bunch where its first row sat and its rows in their order,
 * so a held order keeps them put. An agent with no project is in Home. */
export function sleepingByProject(rows: ConsumerRow[]): SleepingProject[] {
    const bunches = new Map<string, SleepingProject>();
    for (const r of rows) {
        const project = r.project || NO_PROJECT;
        const b = bunches.get(project) ?? { project, rows: [] };
        b.rows.push(r);
        bunches.set(project, b);
    }
    return [...bunches.values()];
}

/** Whether a row can be ticked to close with others: an agent no run owns. A run's lead and workers close with their run
 * (its row's Close run), which closing them one by one would leave half done. */
export function canPick(row: Pick<ConsumerRow, "dag" | "vm">): boolean {
    return row.dag == null && row.vm.runId == null;
}

/** A group's tick, read over the rows in it that can be ticked. */
export function pickState(picked: ReadonlySet<string>, rows: ConsumerRow[]): TickState {
    const ids = rows.filter(canPick).map((r) => r.id);
    const n = ids.filter((id) => picked.has(id)).length;
    return n === 0 ? "none" : n === ids.length ? "all" : "some";
}

/** A group's tick pressed: with every row of it ticked, none of them is; else all of them are. Other picks stay. */
export function togglePickAll(picked: ReadonlySet<string>, rows: ConsumerRow[]): Set<string> {
    const ids = rows.filter(canPick).map((r) => r.id);
    const next = new Set(picked);
    const all = ids.every((id) => picked.has(id));
    for (const id of ids) {
        if (all) {
            next.delete(id);
        } else {
            next.add(id);
        }
    }
    return next;
}

/** The ticked rows still in the view, in its order: one closed or gone since drops out. */
export function pickedRows(view: ConsumersView, picked: ReadonlySet<string>): ConsumerRow[] {
    return view.groups.flatMap((g) => g.rows).filter((r) => picked.has(r.id) && canPick(r));
}

/** What closing several agents at once reads of each: the Resource Manager's ticked rows, the Agent tree's picked rows. */
export type ClosePick = Pick<ConsumerRow, "name" | "state" | "sleeping">;

/** A run Close takes whole (the Agent tree's picked run agents, the run chip's finished runs): every session it still
 *  holds, and whether it is finished (runorigin finishedRun), since closing one still going asks first. */
export type CloseRunPick = { title: string; finished: boolean; sessions: ClosePick[] };

const working = (rows: ClosePick[]) => rows.filter((r) => !r.sleeping && r.state === "working");

const everySession = (rows: ClosePick[], runs: readonly CloseRunPick[]) => [
    ...rows,
    ...runs.flatMap((r) => r.sessions),
];

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// runs and agents counted apart: "3 runs and 2 agents", "3 runs", "2 agents"
function closeCount(agents: number, runs: number): string {
    if (runs === 0) {
        return plural(agents, "agent");
    }
    return agents === 0 ? plural(runs, "run") : `${plural(runs, "run")} and ${plural(agents, "agent")}`;
}

function namesList(names: string[]): string {
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The Close button under the ticked rows, or on the Agent tree's picked rows: how many agents and whole runs it
 *  closes, and how many of the sessions in them are working. */
export function closePickedLabel(rows: ClosePick[], runs: readonly CloseRunPick[] = []): string {
    const busy = working(everySession(rows, runs)).length;
    return `Close ${closeCount(rows.length, runs.length)}${busy > 0 ? ` · ${busy} working` : ""}`;
}

/** The toast once they were closed: the one agent by name, else how many agents and runs. */
export function closedPickedToast(rows: ClosePick[], runs: readonly CloseRunPick[] = []): string {
    return runs.length === 0 && rows.length === 1
        ? `Closed ${rows[0].name}`
        : `Closed ${closeCount(rows.length, runs.length)}`;
}

/** What Close asks first when a session in it is working, or a run in it is not finished (an orchestrator lead
 * between wakes, a run waiting on a land or on you reads idle), naming each; null when neither, which closes at once:
 * the conversations stay in History to resume. */
export function closePickedConfirm(rows: ClosePick[], runs: readonly CloseRunPick[] = []): string | null {
    const names = working(everySession(rows, runs)).map((r) => r.name);
    const going = runs.filter((r) => !r.finished).map((r) => `"${r.title}"`);
    if (going.length > 0) {
        const runsPart = `${namesList(going)} ${going.length === 1 ? "is" : "are"} still going`;
        if (names.length === 0) {
            return going.length === 1
                ? `${runsPart}. Closing stops it; its conversations stay in History.`
                : `${runsPart}. Closing stops them; their conversations stay in History.`;
        }
        const who = `${namesList(names)} ${names.length === 1 ? "is" : "are"} working`;
        return `${who}, and ${runsPart}. Closing stops them; their conversations stay in History.`;
    }
    if (names.length === 0) {
        return null;
    }
    const one = names.length === 1;
    const who = namesList(names);
    return one
        ? `${who} is working. Closing stops it mid-turn; its conversation stays in History.`
        : `${who} are working. Closing stops them mid-turn; their conversations stay in History.`;
}

/** One of the header's two machine bars, in percent of the whole: arcterm with its agents, then everything else in use. */
export interface MachineBar {
    appPct: number;
    otherPct: number;
}

/** The header's CPU bar. The two figures are read at different moments, so arcterm's stays capped at the machine's. */
export function cpuBar(machinePct: number | undefined, arcPct: number | undefined): MachineBar {
    const used = Math.min(100, Math.max(0, machinePct ?? 0));
    const app = Math.min(Math.max(0, arcPct ?? 0), used);
    return { appPct: app, otherPct: used - app };
}

export interface RamBar extends MachineBar {
    otherBytes: number;
}

/** The header's memory bar. arcterm's share is what it holds in RAM, not its footprint: a footprint also counts what
 * macOS compressed or swapped out, and under memory pressure arcterm's alone passed the RAM in use, which left other
 * apps at 0. A resident set can still pass what the OS counts as used (a shared page is counted in every process that
 * maps it), so the share stays capped at the used part. */
export function ramBar(view: Pick<ConsumersView, "freeBytes" | "totalBytes" | "inRamBytes">): RamBar {
    if (view.totalBytes <= 0) {
        return { appPct: 0, otherPct: 0, otherBytes: 0 };
    }
    const used = Math.max(0, view.totalBytes - view.freeBytes);
    const app = Math.min(view.inRamBytes ?? 0, used);
    const pct = (b: number) => (b / view.totalBytes) * 100;
    return { appPct: pct(app), otherPct: pct(used - app), otherBytes: used - app };
}

export interface Box {
    top: number;
    bottom: number;
    right: number;
}

export interface Placement {
    right: number;
    top?: number;
    bottom?: number;
    origin: "top right" | "bottom right";
}

// the widest a panel hung this way is (the Heavy jobs popover), which panelPlacement keeps inside the window
export const PANEL_WIDTH = 620;
export const CONSUMERS_WIDTH = 600;
const PANEL_GAP = 6; // between the opener and the panel
const PANEL_MARGIN = 8; // the nearest it comes to the window's edge
/** The most a panel takes: the window less its margins, so a narrow float (about 530px) still shows the whole panel,
 *  its name column narrower. */
export const PANEL_MAX_WIDTH = `calc(100vw - ${2 * PANEL_MARGIN}px)`;

/** Where the panel hangs: its right edge on its opener's right edge, above an opener in the window's lower half and below
 * one in the upper half (the app bar's), kept inside the window. No opener is the bottom-right corner, by Float's ledge:
 * usePanelPlacement hands the app bar's right end for a panel opened from code, so only a window with no app bar (Float)
 * reaches it. */
export function panelPlacement(opener: Box | null, view: { width: number; height: number }): Placement {
    if (opener == null) {
        return { right: 16, bottom: 42, origin: "bottom right" };
    }
    const widest = Math.max(PANEL_MARGIN, view.width - PANEL_WIDTH - PANEL_MARGIN);
    const right = Math.min(Math.max(view.width - opener.right, PANEL_MARGIN), widest);
    return opener.top > view.height / 2
        ? { right, bottom: view.height - opener.top + PANEL_GAP, origin: "bottom right" }
        : { right, top: opener.bottom + PANEL_GAP, origin: "top right" };
}

// how far arcterm's footprint must pass what it holds in RAM before the header names it
const SWAP_NOTE_MIN = 256 * 2 ** 20;

/** arcterm's footprint, when what macOS compressed or swapped out of it is enough to name beside what it holds in
 * RAM; undefined otherwise. */
export function withSwapBytes(view: Pick<ConsumersView, "appBytes" | "inRamBytes">): number | undefined {
    if (view.appBytes === undefined || view.inRamBytes === undefined) {
        return undefined;
    }
    return view.appBytes - view.inRamBytes >= SWAP_NOTE_MIN ? view.appBytes : undefined;
}

/** "300 MB" under a gigabyte, "2.5 GB" above. */
export function ramLabel(bytes: number): string {
    return bytes < 2 ** 30 ? `${Math.round(bytes / 2 ** 20)} MB` : formatGB(bytes);
}

/** The confirm a worker's Stop asks (spec decision 8). Only called for a row with a dag: a worker's tab is named for
 * its project, so the task id is what tells two workers apart. */
export function stopWorkerMessage(row: ConsumerRow): string {
    const dag = row.dag as ConsumerDag;
    return `Stop worker ${dag.taskid} of run ${dag.runid.slice(0, 8)}? Its task stops and is not retried; tasks after it wait until you Retry or Skip it in the run.`;
}

/** How → Sonnet moves a row to Sonnet. `/model` waits for the running turn to end (the mod runs it as a slash command,
 *  which Claude Code queues until the session is idle), and a run worker does its whole task in one turn: so a working
 *  worker is re-run on Sonnet instead (spec decision 9's fallback: Stop, then the dag's escalate), its task starting
 *  over. Any other row gets `/model`, its progress kept. */
export function sonnetVia(row: Pick<ConsumerRow, "dag" | "state">): "model" | "rerun" {
    return row.dag != null && row.state === "working" ? "rerun" : "model";
}

/** The confirm a worker's re-run on Sonnet asks. Only called for a row with a dag. */
export function sonnetRerunMessage(row: ConsumerRow): string {
    const dag = row.dag as ConsumerDag;
    return `Re-run worker ${dag.taskid} of run ${dag.runid.slice(0, 8)} on Sonnet? Its worker stops and the task starts over on Sonnet: a /model switch would only land when its turn ends, which for a worker is the end of its task.`;
}

/** The toast after → Sonnet: the switch lands now unless the session was mid-turn and /model waits for the turn. */
export function switchToastText(name: string, midTurn: boolean, appliesMidTurn: boolean): string {
    return midTurn && !appliesMidTurn ? `${name} switches to Sonnet from its next turn` : `${name} switched to Sonnet`;
}

/** The line over a dimmed panel whose last poll failed. */
export function staleLine(lastOkMs: number | null): string {
    return lastOkMs == null ? "Couldn't read usage" : `Couldn't read usage · last at ${fmtClock(lastOkMs)}`;
}

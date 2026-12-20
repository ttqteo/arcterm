// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The cockpit's one router. A caller holding a string goes through openAddress (parseAddress, then
// openTarget); a caller holding an id builds the target. A landing is a load, then a select. The load awaits
// what proves its target exists and writes no selection; the select writes the destination's selection, then
// switches surface, so the destination renders the item on its first frame and a click never flashes the wrong
// one. A peek is the load alone, shown in the avatar popup (peekstore.ts) without moving the user. A landing
// that cannot open says why and leaves the user where they were — a silent no-op is the failure this module
// exists to remove.

import { openCleanSlateReport } from "@/app/cockpit/cleanslateactions";
import { reopenSessionById } from "@/app/cockpit/cockpit-actions";
import { isPeekGesture } from "@/app/cockpit/ctrlheld";
import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/global";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { resolveCwd } from "../agents/agentcwdresolve";
import type { AgentsViewModel } from "../agents/agents";
import { setAgentView } from "../agents/agentview";
import { brainstormFilePath } from "../agents/brainstormmodel";
import { pollBrainstormNow } from "../agents/brainstormpoller";
import { showBrainstorm } from "../agents/brainstormroute";
import { attachBrainstorm, brainstormOwner, SESSION_BRAINSTORM } from "../agents/brainstormstore";
import { canvasDir, canvasProjectDir } from "../agents/canvasmodel";
import { attachCanvas, canvasOwner, getCanvas, selectCanvasBoard } from "../agents/canvasstore";
import { RUN_GOAL_MAX } from "../agents/channelruns";
import { jumpToAgent } from "../agents/channelsprimitives";
import { selectChannel } from "../agents/channelsstore";
import { currentSize, restoreFromSprout } from "../agents/floatstore";
import { selectMemoryProject } from "../agents/memorystore";
import { setupTabAtom } from "../agents/setupstore";
import { afterOpen } from "../agents/windowsize";
import { openBoard } from "../boards/boardsplitstore";
import { loadBoardList } from "../boards/boardstore";
import { agentAlive } from "../boards/boardtalkmodel";
import { openCouncil, openPair, showLibraryBoard } from "../library/librarystore";
import { openDagLive, openDagTask } from "../orchestrate/dagmodalstate";
import { openStudyTab } from "../study/studysurfacestore";
import { isCanvasSegment, parseAddress, type AddressHint, type OpenTarget } from "./address";
import { briefQueueSheetAtom } from "./briefqueuestore";
import { effortDetailAtom, loadEffortDetail } from "./effortstore";
import { openInitiativeSheet } from "./initiativesheetstore";
import { briefPeekRecordAtom, briefSheetOpenAtom, sessionIdeasFocusAtom } from "./jarvisstore";
import { clearSubject, loadRecordDetail, selectSubject, setActiveRunId } from "./jarvissubjectstore";
import { clearLoadingPeek, settlePeek, startPeek, type PeekTarget } from "./peekstore";
import { pendingDecisionAnchorAtom } from "./petstore";
import { landOn, returnWhenClosed } from "./returnsurface";
import { refreshTaskList, taskListAtom, tasksErrorAtom } from "./tasksstore";

type OpenFailure = { ok: false; reason: "unsupported" | "unavailable" | "failed" | "superseded"; message: string };

export type OpenResult = { ok: true; notice?: string } | OpenFailure;

export type ReportOpen = (result: OpenResult) => void;

// what a load proved, for its select to write; a notice still lands, and says something on the way
type Loaded<T = undefined> = { ok: true; facts: T; notice?: string } | OpenFailure;

// the click (or key) that asked; Ctrl turns an open into a peek
export type OpenGesture = { ctrlKey: boolean; metaKey?: boolean; preventDefault(): void; stopPropagation(): void };

type ChannelTarget = Extract<OpenTarget, { kind: "channel" }>;
type DagTarget = Extract<OpenTarget, { kind: "dag" }>;
type RecordTarget = Extract<OpenTarget, { kind: "record" }>;
type CanvasTarget = Extract<OpenTarget, { kind: "canvas" }>;
type BrainstormTarget = Extract<OpenTarget, { kind: "brainstorm" }>;
type NoteTarget = Extract<OpenTarget, { kind: "note" }>;
type MemHygieneTarget = Extract<OpenTarget, { kind: "memhygiene" }>;
type WorkflowScanTarget = Extract<OpenTarget, { kind: "workflowscan" }>;
type CouncilTarget = Extract<OpenTarget, { kind: "council" }>;
type PairTarget = Extract<OpenTarget, { kind: "pair" }>;
type SessionTarget = Extract<OpenTarget, { kind: "session" }>;
type BoardTarget = Extract<OpenTarget, { kind: "board" }>;
type SessionIdeasTarget = Extract<OpenTarget, { kind: "sessionideas" }>;
type CleanSlateTarget = Extract<OpenTarget, { kind: "cleanslate" }>;
type StudyTarget = Extract<OpenTarget, { kind: "study" }>;
type Caller = AddressHint["caller"];

const OK: OpenResult = { ok: true };
const SUPERSEDED: OpenFailure = { ok: false, reason: "superseded", message: "" };

function loaded<T>(facts?: T, notice?: string): Loaded<T> {
    return notice != null ? { ok: true, facts, notice } : { ok: true, facts };
}

function unavailable(message: string): OpenFailure {
    return { ok: false, reason: "unavailable", message };
}

function failed(target: OpenTarget, why: string): OpenFailure {
    return { ok: false, reason: "failed", message: `Couldn't open ${targetName(target)}: ${why}` };
}

function targetName(target: OpenTarget): string {
    switch (target.kind) {
        case "channel":
            return `channel ${target.channelId}`;
        case "run":
            return `run ${target.runId}`;
        case "dag":
            return `DAG ${target.dagId}`;
        case "agent":
            return `agent ${target.tabId}`;
        case "record":
            return `record ${target.dossierId}`;
        case "effort":
            return `initiative ${target.effortId}`;
        case "canvas":
            return `canvas ${target.topic}`;
        case "brainstorm":
            return `brainstorm ${target.topic}`;
        case "note":
            return `note ${target.noteId}`;
        case "memhygiene":
            return `memory of ${target.project}`;
        case "workflowscan":
            return `workflow scan ${target.runId}`;
        case "council":
            return `council ${target.councilId}`;
        case "pair":
            return `pair ${target.pairId}`;
        case "session":
            return `conversation ${target.sessionId}`;
        case "board":
            return `board ${target.boardId}`;
        case "sessionideas":
            return "ideas from your sessions";
        case "cleanslate":
            return "the Clean Slate";
        case "study":
            return `the Study surface (${target.tab})`;
    }
}

// A landing waits on its load, so a second click can start before the first lands. Each open or peek takes the
// next number, and one that finds the counter moved on during an await is superseded and writes nothing more.
let openSeq = 0;

function nextOpen(): () => boolean {
    const token = ++openSeq;
    return () => token === openSeq;
}

function errorText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

export async function openTarget(
    model: AgentsViewModel,
    target: OpenTarget,
    report: ReportOpen = toast,
    caller?: Caller
): Promise<OpenResult> {
    // a note has no surface to land on: opening one is peeking it
    if (target.kind === "note") {
        return peekTarget(model, target, report);
    }
    const current = nextOpen();
    // the peek still loading is superseded, so its spinner goes back to whatever it replaced
    clearLoadingPeek();
    let result: OpenResult;
    try {
        result = await land(model, target, current, caller);
    } catch (e) {
        result = current() ? failed(target, errorText(e)) : SUPERSEDED;
    }
    deliver(result, report);
    // folded into Sprout, a landing shows nothing until the window comes back, even on the surface already shown
    if (result.ok && afterOpen(currentSize()) === "restore") {
        void restoreFromSprout(model);
    }
    return result;
}

export async function openAddress(
    model: AgentsViewModel,
    address: string,
    hint?: AddressHint,
    report: ReportOpen = toast
): Promise<OpenResult> {
    const parsed = parseAddress(address, hint);
    if (parsed.kind === "unsupported") {
        return refuse(parsed.message, report);
    }
    return openTarget(model, parsed, report, hint?.caller);
}

export function isPeekable(target: OpenTarget): boolean {
    return (
        target.kind !== "canvas" &&
        target.kind !== "brainstorm" &&
        target.kind !== "memhygiene" &&
        target.kind !== "workflowscan" &&
        target.kind !== "council" &&
        target.kind !== "pair" &&
        target.kind !== "session" &&
        target.kind !== "board" &&
        target.kind !== "sessionideas" &&
        target.kind !== "cleanslate" &&
        target.kind !== "study"
    );
}

// an address that does not parse still peeks, so the refusal is the peek's own toast
export function isPeekableAddress(address: string, hint?: AddressHint): boolean {
    const parsed = parseAddress(address, hint);
    return parsed.kind === "unsupported" || isPeekable(parsed);
}

// Load the target and show it in the avatar popup, writing no destination selection. The popup opens at once on
// a loading item; a failed load puts it back as it was and says why.
export async function peekTarget(
    model: AgentsViewModel,
    target: OpenTarget,
    report: ReportOpen = toast
): Promise<OpenResult> {
    if (
        target.kind === "canvas" ||
        target.kind === "brainstorm" ||
        target.kind === "memhygiene" ||
        target.kind === "workflowscan" ||
        target.kind === "council" ||
        target.kind === "pair" ||
        target.kind === "session" ||
        target.kind === "board" ||
        target.kind === "sessionideas" ||
        target.kind === "cleanslate" ||
        target.kind === "study"
    ) {
        return openTarget(model, target, report);
    }
    const current = nextOpen();
    let result: OpenResult;
    try {
        result = await peek(model, target, current);
    } catch (e) {
        result = current() ? failed(target, errorText(e)) : SUPERSEDED;
    }
    if ("reason" in result && result.reason !== "superseded") {
        clearLoadingPeek();
    }
    deliver(result, report);
    return result;
}

export async function peekAddress(
    model: AgentsViewModel,
    address: string,
    hint?: AddressHint,
    report: ReportOpen = toast
): Promise<OpenResult> {
    const parsed = parseAddress(address, hint);
    if (parsed.kind === "unsupported") {
        return refuse(parsed.message, report);
    }
    return peekTarget(model, parsed, report);
}

// A peek consumes its click: a link nested in a row with its own handler must not peek and then open the row.
export function openOrPeek(model: AgentsViewModel, target: OpenTarget, event?: OpenGesture): Promise<OpenResult> {
    if (isPeekGesture(event) && isPeekable(target)) {
        event.preventDefault();
        event.stopPropagation();
        return peekTarget(model, target);
    }
    return openTarget(model, target);
}

export function openOrPeekAddress(
    model: AgentsViewModel,
    address: string,
    event?: OpenGesture,
    hint?: AddressHint
): Promise<OpenResult> {
    if (isPeekGesture(event) && isPeekableAddress(address, hint)) {
        event.preventDefault();
        event.stopPropagation();
        return peekAddress(model, address, hint);
    }
    return openAddress(model, address, hint);
}

// a click on a dead address is still the user's latest; a slower landing must not arrive over its toast
async function refuse(message: string, report: ReportOpen): Promise<OpenResult> {
    nextOpen();
    clearLoadingPeek();
    const result: OpenResult = { ok: false, reason: "unsupported", message };
    deliver(result, report);
    return result;
}

// superseded is never reported: the open that replaced it is the one the user is waiting on
function deliver(result: OpenResult, report: ReportOpen): void {
    if ("reason" in result ? result.reason !== "superseded" : result.notice != null) {
        report(result);
    }
}

// narrowed with `in`: the tsconfig is not strict, so the `ok` literal does not discriminate the union
function toast(result: OpenResult): void {
    if ("reason" in result) {
        pushToast({ title: result.message, message: "", level: result.reason === "failed" ? "error" : "warn" });
        return;
    }
    pushToast({ title: result.notice ?? "", message: "", level: "info" });
}

async function land(
    model: AgentsViewModel,
    target: Exclude<OpenTarget, NoteTarget>,
    current: () => boolean,
    caller: Caller
): Promise<OpenResult> {
    switch (target.kind) {
        case "channel":
            return select(await loadChannel(target.channelId, target.runId, current), (s) =>
                selectSheet(model, s, current)
            );
        case "run":
            return select(await loadRun(target.runId, current), (s) => selectSheet(model, s, current));
        case "dag":
            return select(await loadDag(target.dagId, current), (s) => selectDag(model, target, s, current));
        case "agent":
            return select(loadAgent(model, target.tabId), () => selectAgent(model, target.tabId));
        case "record":
            return select(await loadRecord(target, current), () => selectRecord(model, target));
        case "effort":
            return select(await loadEffort(target.effortId, current), (effort) =>
                selectEffort(model, effort, target.view)
            );
        case "canvas":
            return select(await loadCanvas(model, target, current, caller), (c) => selectCanvas(model, target, c));
        case "brainstorm":
            return select(await loadBrainstorm(model, target, current, caller), (b) =>
                selectBrainstorm(model, target, b)
            );
        case "memhygiene":
            return select(await loadMemHygiene(target, current), () => selectMemHygiene(model, target.project));
        case "workflowscan": {
            // the scan's agent is where it asks which fixes to apply; once it has closed, the run's sheet is what is left
            const agent = scanAgent(model, target);
            if (agent != null) {
                return select(loaded(), () => selectAgent(model, agent.id));
            }
            return select(await loadRun(target.runId, current), (s) => selectSheet(model, s, current));
        }
        case "council":
            return selectCouncil(model, target);
        case "pair":
            return selectPair(model, target);
        case "session":
            return openSession(model, target, current);
        case "board":
            return select(await loadBoard(model, target, current), (facts) => selectBoard(model, target, facts));
        case "sessionideas":
            return selectSessionIdeas(model);
        case "cleanslate":
            // a dialog over whatever surface is open: nothing to select and nothing to load (the dialog reads the record)
            openCleanSlateReport();
            return OK;
        case "study":
            return selectStudy(model, target);
    }
}

// The Study surface has nothing to load: it reads its own feeds when it mounts. The tab is written before the surface
// switches, so a surface that mounts on the switch draws the tab asked for on its first frame, as the Brief's ideas
// region does. Opening Words this way starts the plain due queue, not a set the Overview named. Tips takes the tip to
// scroll to and ring with it, written the same way. `dailyFirst` (Learn them) opens Words on the day's words first; it is
// written before the switch too, so the first frame already has the right card on top.
function selectStudy(model: AgentsViewModel, target: StudyTarget): OpenResult {
    openStudyTab(target.tab, target.tip, target.dailyFirst);
    landOn(model.surfaceAtom, "study");
    return OK;
}

// The Brief's From your sessions region has nothing to load: the feed (sessionideasstore.ts) already reads the ideas, and
// the region draws what it holds, or its first-scan offer. The request is written before the surface switches, so a Brief
// that mounts on the switch finds it on its first frame and scrolls; the region clears it. No closer: Escape or Back
// returns, as the Memory tab's landing does.
function selectSessionIdeas(model: AgentsViewModel): OpenResult {
    globalStore.set(sessionIdeasFocusAtom, true);
    landOn(model.surfaceAtom, "jarvis");
    return OK;
}

// A board opens where its agent is: on the Agent surface's stage while the agent's tab is in the roster (asleep counts),
// as a click on its tree row opens it (openBoard, attaching no agent: the person drags one on); else, with the agent gone,
// in Library's Boards tab, which keeps it readable and its canvas editable. The project's list proves the board exists and
// names its agent; it is read fresh, since a board drawn a moment ago may not be in a list read earlier. true: the stage.
type BoardLanding = boolean;

async function loadBoard(
    model: AgentsViewModel,
    target: BoardTarget,
    current: () => boolean
): Promise<Loaded<BoardLanding>> {
    const boards = await loadBoardList(target.project);
    if (!current()) {
        return SUPERSEDED;
    }
    const board = boards.find((b) => b.id === target.boardId);
    if (board == null) {
        return unavailable("That board no longer exists");
    }
    const roster = globalStore.get(model.agentsAtom);
    return loaded(agentAlive(board.agenttabid, roster));
}

function selectBoard(model: AgentsViewModel, target: BoardTarget, landing: BoardLanding): OpenResult {
    if (landing) {
        openBoard(model, undefined, target.project, target.boardId);
        // with no bubble live and nothing in focus openBoard moves nothing, and the stage is on the Agent surface
        landOn(model.surfaceAtom, "agent");
    } else {
        showLibraryBoard(model, target.project, target.boardId);
    }
    return OK;
}

// A past conversation opens again in a tab of its own, as its Resume does (cockpit-actions reopenSessionById). The
// notice names the tab as an address, so `wsh ui reveal session:<id>` can hand it a message next.
async function openSession(model: AgentsViewModel, target: SessionTarget, current: () => boolean): Promise<OpenResult> {
    const opened = await reopenSessionById(model, target.sessionId);
    if (!current()) {
        return SUPERSEDED;
    }
    if ("error" in opened) {
        return unavailable(opened.error);
    }
    return { ok: true, notice: `Opened "${opened.title}" as agent:${opened.tabId}` };
}

async function select<T>(load: Loaded<T>, write: (facts: T) => OpenResult | Promise<OpenResult>): Promise<OpenResult> {
    if ("reason" in load) {
        return load;
    }
    const result = await write(load.facts);
    return "reason" in result || load.notice == null ? result : { ok: true, notice: load.notice };
}

async function peek(
    model: AgentsViewModel,
    target: Exclude<
        OpenTarget,
        | CanvasTarget
        | BrainstormTarget
        | MemHygieneTarget
        | WorkflowScanTarget
        | CouncilTarget
        | PairTarget
        | SessionTarget
        | BoardTarget
        | SessionIdeasTarget
        | CleanSlateTarget
        | StudyTarget
    >,
    current: () => boolean
): Promise<OpenResult> {
    const resolved =
        target.kind === "channel"
            ? await channelRun(target, current)
            : target.kind === "dag"
              ? await dagRun(target.dagId, current)
              : loaded<PeekTarget>(target);
    if ("reason" in resolved) {
        return resolved;
    }
    const item = startPeek(resolved.facts);
    const load = await loadPeek(model, resolved.facts, current);
    if ("reason" in load) {
        return load;
    }
    settlePeek(item);
    return load.notice != null ? { ok: true, notice: load.notice } : OK;
}

function loadPeek(
    model: AgentsViewModel,
    target: PeekTarget,
    current: () => boolean
): Loaded<unknown> | Promise<Loaded<unknown>> {
    switch (target.kind) {
        case "run":
            return loadRun(target.runId, current);
        case "agent":
            return loadAgent(model, target.tabId);
        case "record":
            return loadRecord(target, current);
        case "effort":
            return loadEffort(target.effortId, current);
        case "note":
            return loadNote(target.noteId, current);
    }
}

// A channel has no peek of its own: it shows the run it names, else its newest.
async function channelRun(target: ChannelTarget, current: () => boolean): Promise<Loaded<PeekTarget>> {
    if (target.runId) {
        return loaded<PeekTarget>({ kind: "run", runId: target.runId });
    }
    const channel = await loadChannel(target.channelId, undefined, current);
    if ("reason" in channel) {
        return channel;
    }
    // only the newest run's id is read, so each goal comes cut
    const rtn = await RpcApi.GetChannelRunsCommand(TabRpcClient, {
        channelid: target.channelId,
        goalmax: RUN_GOAL_MAX,
    });
    if (!current()) {
        return SUPERSEDED;
    }
    const newest = [...(rtn?.runs ?? [])].sort((a, b) => b.createdts - a.createdts)[0];
    if (newest == null) {
        return unavailable("That channel has no run to peek");
    }
    return loaded<PeekTarget>({ kind: "run", runId: newest.id });
}

// A dag has no peek of its own either: it shows its owner run.
async function dagRun(dagId: string, current: () => boolean): Promise<Loaded<PeekTarget>> {
    const group = await loadGroup(dagId, current);
    if ("reason" in group) {
        return group;
    }
    return loaded<PeekTarget>({ kind: "run", runId: group.facts.runid });
}

type Sheet = { channelId: string; runId?: string };

async function loadChannel(
    channelId: string,
    runId: string | undefined,
    current: () => boolean
): Promise<Loaded<Sheet>> {
    const channel = await WOS.loadAndPinWaveObject<Channel>(WOS.makeORef("channel", channelId));
    if (!current()) {
        return SUPERSEDED;
    }
    if (channel == null) {
        return unavailable("That channel no longer exists");
    }
    return loaded({ channelId, runId });
}

// A run is not a subject kind of its own: it resolves from its channel plus the selected run id, which is what
// stageRunAtom reads. The channel comes off the run's own object, because a run row projected from WorkState
// carries no channel.
async function loadRun(runId: string, current: () => boolean): Promise<Loaded<Sheet>> {
    const run = await WOS.loadAndPinWaveObject<Run>(WOS.makeORef("run", runId));
    if (!current()) {
        return SUPERSEDED;
    }
    if (run == null) {
        return unavailable("That run no longer exists");
    }
    if (!run.channeloid) {
        return unavailable("That run has no channel to open it in");
    }
    return loadChannel(run.channeloid, runId, current);
}

const DAG_GONE = "That DAG no longer exists";

async function loadGroup(dagId: string, current: () => boolean): Promise<Loaded<TaskGroup>> {
    const group = await WOS.loadAndPinWaveObject<TaskGroup>(WOS.makeORef("dag", dagId));
    if (!current()) {
        return SUPERSEDED;
    }
    return group != null ? loaded(group) : unavailable(DAG_GONE);
}

// The DAG modal lives on its owner run's sheet, so a dag lands there: the run and channel come off the dag,
// never off whoever asked, which is what let a worker run's sheet pose as the owner.
async function loadDag(dagId: string, current: () => boolean): Promise<Loaded<Sheet>> {
    const group = await loadGroup(dagId, current);
    if ("reason" in group) {
        return group;
    }
    return loadChannel(group.facts.channelid, group.facts.runid, current);
}

async function selectDag(
    model: AgentsViewModel,
    target: DagTarget,
    sheet: Sheet,
    current: () => boolean
): Promise<OpenResult> {
    const result = await selectSheet(model, sheet, current);
    if ("reason" in result) {
        return result;
    }
    const dagOref = WOS.makeORef("dag", target.dagId);
    // the modal takes its owner from the dag; the sheet's channel and run are only what the state carries
    if (target.taskId) {
        openDagTask(sheet.channelId, sheet.runId ?? "", dagOref, target.taskId);
    } else {
        openDagLive(sheet.channelId, sheet.runId ?? "", dagOref);
    }
    // the sheet was only the way in: left open, it would greet the user's next visit to Jarvis
    returnWhenClosed("dag", () => {
        globalStore.set(briefSheetOpenAtom, false);
        globalStore.set(briefQueueSheetAtom, null);
        clearSubject();
    });
    return OK;
}

async function selectSheet(model: AgentsViewModel, sheet: Sheet, current: () => boolean): Promise<OpenResult> {
    await openChannelSheet(sheet.channelId, sheet.runId ?? null);
    if (!current()) {
        return SUPERSEDED;
    }
    landOn(model.surfaceAtom, "jarvis", "sheet");
    return OK;
}

function loadAgent(model: AgentsViewModel, tabId: string): Loaded {
    // the Agent surface shows a background terminal as readily as an agent, so both count as the roster
    const roster = [...globalStore.get(model.agentsAtom), ...globalStore.get(model.terminalsAtom)];
    return roster.some((a) => a.id === tabId) ? loaded() : unavailable("That agent session has ended");
}

function selectAgent(model: AgentsViewModel, tabId: string): OpenResult {
    jumpToAgent(model, tabId);
    return OK;
}

// The run's own agent: the roster entry a run spawned carries its id (AgentVM.runId). Nothing here loads the run,
// so a scan whose agent is up opens without waiting on the store.
function scanAgent(model: AgentsViewModel, target: WorkflowScanTarget) {
    const roster = [...globalStore.get(model.agentsAtom), ...globalStore.get(model.terminalsAtom)];
    return roster.find((a) => a.runId === target.runId);
}

// A reveal names its caller: the canvas is that agent's, in its cwd. The agent reveals on every revision, so its
// reveal only attaches: the user may be anywhere, and moving them there each time pulls them off their work. The
// trail toast and the header's Canvas toggle say it is there. A palette or citation open has no caller, so it is
// the user asking to see it: it lands on whichever agent already has the topic open, in canvas mode. A canvas
// nobody has open (every one, after a restart: which agent has which canvas is not kept) opens on the selected
// agent, from its working folder.
type CanvasLanding = { owner: string } | { agentId: string; dir: string; cwd: string; show: boolean };

async function loadCanvas(
    model: AgentsViewModel,
    target: CanvasTarget,
    current: () => boolean,
    caller: Caller
): Promise<Loaded<CanvasLanding>> {
    const { topic, board } = target;
    // parseAddress refuses path characters, but a target built in code never went through it
    if (!isCanvasSegment(topic) || (board != null && !isCanvasSegment(board))) {
        return { ok: false, reason: "unsupported", message: `Not a canvas name: ${topic}` };
    }
    const roster = [...globalStore.get(model.agentsAtom), ...globalStore.get(model.terminalsAtom)];
    if (caller == null) {
        const owner = canvasOwner(topic);
        if (owner != null) {
            return loaded({ owner });
        }
        const focusId = globalStore.get(model.focusIdAtom);
        const focused = focusId ? roster.find((a) => a.id === focusId) : undefined;
        if (focused == null) {
            return unavailable(`Select an agent to open the canvas ${topic} on`);
        }
        const cwd = focused.cwd || (await resolveCwd(focused.transcriptPath, focused.blockId));
        if (!current()) {
            return SUPERSEDED;
        }
        if (!cwd) {
            return unavailable(`Can't tell which folder ${focused.name} works in`);
        }
        return loadCanvasAt(focused.id, cwd, topic, current, true);
    }
    const agent = roster.find((a) => a.blockId != null && a.blockId === caller.blockId);
    if (agent == null || !caller.cwd) {
        return unavailable(`Run wsh ui reveal canvas:${topic} from the agent's terminal`);
    }
    return loadCanvasAt(agent.id, caller.cwd, topic, current, false);
}

async function loadCanvasAt(
    agentId: string,
    cwd: string,
    topic: string,
    current: () => boolean,
    show: boolean
): Promise<Loaded<CanvasLanding>> {
    const dir = canvasDir(cwd, topic);
    const project = canvasProjectDir(dir);
    const info = await RpcApi.FileInfoCommand(TabRpcClient, { info: { path: project } });
    if (!current()) {
        return SUPERSEDED;
    }
    if (info == null || info.notfound) {
        return unavailable(`No canvas at ${project}`);
    }
    return loaded({ agentId, dir, cwd, show });
}

function selectCanvas(model: AgentsViewModel, target: CanvasTarget, landing: CanvasLanding): OpenResult {
    const { topic, board } = target;
    if ("owner" in landing) {
        if (board != null && board !== getCanvas(landing.owner)?.board) {
            selectCanvasBoard(landing.owner, board);
        }
        setAgentView(landing.owner, "canvas", Date.now());
        jumpToAgent(model, landing.owner);
        return OK;
    }
    attachCanvas(landing.agentId, { topic, dir: landing.dir, projectDir: landing.cwd, board });
    if (landing.show) {
        setAgentView(landing.agentId, "canvas", Date.now());
        jumpToAgent(model, landing.agentId);
    }
    return OK;
}

// A brainstorm lands as a canvas does: an agent's reveal only attaches, and an open with no caller lands on the
// agent that has the topic, in brainstorm mode. The attach is also written to the tab's meta, which is what
// re-attaches it after a restart.
type BrainstormLanding = { owner: string } | { agentId: string; cwd: string; path: string };

async function loadBrainstorm(
    model: AgentsViewModel,
    target: BrainstormTarget,
    current: () => boolean,
    caller: Caller
): Promise<Loaded<BrainstormLanding>> {
    const { topic } = target;
    // parseAddress refuses path characters, but a target built in code never went through it
    if (!isCanvasSegment(topic)) {
        return { ok: false, reason: "unsupported", message: `Not a brainstorm name: ${topic}` };
    }
    if (caller == null) {
        const owner = brainstormOwner(topic);
        return owner != null ? loaded({ owner }) : unavailable(`No agent has the brainstorm ${topic} open`);
    }
    const roster = [...globalStore.get(model.agentsAtom), ...globalStore.get(model.terminalsAtom)];
    const agent = roster.find((a) => a.blockId != null && a.blockId === caller.blockId);
    if (agent == null || !caller.cwd) {
        return unavailable(`Run wsh ui reveal brainstorm:${topic} from the agent's terminal`);
    }
    const path = brainstormFilePath(caller.cwd, topic);
    const info = await RpcApi.FileInfoCommand(TabRpcClient, { info: { path } });
    if (!current()) {
        return SUPERSEDED;
    }
    if (info == null || info.notfound) {
        return unavailable(`No brainstorm at ${path}`);
    }
    return loaded({ agentId: agent.id, cwd: caller.cwd, path });
}

async function selectBrainstorm(
    model: AgentsViewModel,
    target: BrainstormTarget,
    landing: BrainstormLanding
): Promise<OpenResult> {
    if ("owner" in landing) {
        // through the one door: during the talk phase that opens the rail's Brainstorm tab, not the center
        const owner = globalStore.get(model.agentsAtom).find((a) => a.id === landing.owner);
        if (owner != null) {
            showBrainstorm(owner);
        } else {
            setAgentView(landing.owner, "brainstorm", Date.now());
        }
        jumpToAgent(model, landing.owner);
        return OK;
    }
    attachBrainstorm(landing.agentId, { topic: target.topic, cwd: landing.cwd }, Date.now());
    pollBrainstormNow(model, landing.agentId);
    // the attach stands without the meta: it only costs the re-attach after a restart
    try {
        await RpcApi.SetMetaCommand(TabRpcClient, {
            oref: WOS.makeORef("tab", landing.agentId),
            meta: { [SESSION_BRAINSTORM]: landing.path },
        });
    } catch (e) {
        console.warn("brainstorm reveal: writing session:brainstorm failed", landing.agentId, landing.path, e);
    }
    return OK;
}

// The peek renders nothing until the record's detail loads, so it cannot say a record is gone; the list can.
// The list loads once per Brief mount, so a record created since is refreshed in before it is called missing.
async function loadRecord(target: RecordTarget, current: () => boolean): Promise<Loaded> {
    const listed = () => globalStore.get(taskListAtom)?.some((d) => d.id === target.dossierId) === true;
    if (!listed()) {
        await refreshTaskList();
        if (!current()) {
            return SUPERSEDED;
        }
        if (!listed()) {
            const loadError = globalStore.get(tasksErrorAtom);
            return loadError != null ? failed(target, loadError) : unavailable("That record no longer exists");
        }
    }
    return loaded();
}

function selectRecord(model: AgentsViewModel, target: RecordTarget): OpenResult {
    globalStore.set(pendingDecisionAnchorAtom, target.anchor ?? null);
    openRecordPeek(target.dossierId);
    landOn(model.surfaceAtom, "jarvis", "record");
    return OK;
}

// A record's home is the Brief peek: it is the only surface that writes a record's status, so it was always
// the authoritative view. The Vault's second, read-only index is gone. Detail is loaded before the surface
// flips so the peek mounts on the record rather than on its own empty frame.
function openRecordPeek(dossierId: string): void {
    loadRecordDetail(dossierId);
    globalStore.set(briefPeekRecordAtom, dossierId);
}

// A rejected fetch and one that leaves no entry both mean the initiative is gone: the store throws on a missing
// effort, and the cache entry is what the sheet reads.
const EFFORT_GONE = "That initiative no longer exists";

async function loadEffort(effortId: string, current: () => boolean): Promise<Loaded<Effort>> {
    const oref = "effort:" + effortId;
    try {
        await loadEffortDetail(oref);
    } catch {
        return current() ? unavailable(EFFORT_GONE) : SUPERSEDED;
    }
    if (!current()) {
        return SUPERSEDED;
    }
    const effort = globalStore.get(effortDetailAtom).get(oref);
    return effort != null ? loaded(effort) : unavailable(EFFORT_GONE);
}

// Every initiative opens in the Brief's sheet (spec decision 7), on its plan, or its Activity feed for the activity link.
// One with a plan to review is decided there too: the sheet's plan keeps the Proposed group's Accept and Drop, so a
// plan-review item whose agent has closed lands on them.
function selectEffort(model: AgentsViewModel, effort: Effort, view?: "activity"): OpenResult {
    openInitiativeSheet(effort.oid, { view: view ?? "plan" });
    landOn(model.surfaceAtom, "jarvis", "sheet");
    return OK;
}

// Any rejected read, a timeout included, reads as gone, as an initiative's does: the server names no cause.
const NOTE_GONE = "That note no longer exists";

async function loadNote(noteId: string, current: () => boolean): Promise<Loaded> {
    try {
        await RpcApi.ReadVaultNoteCommand(TabRpcClient, { id: noteId });
    } catch {
        return current() ? unavailable(NOTE_GONE) : SUPERSEDED;
    }
    return current() ? loaded() : SUPERSEDED;
}

// The Memory tab shows only registered projects, so an unregistered one has nothing to land on. A failed list is
// reported as such rather than as a missing project.
async function loadMemHygiene(target: MemHygieneTarget, current: () => boolean): Promise<Loaded> {
    let projects: MemHygieneProject[];
    try {
        projects = (await RpcApi.ListMemoryHygieneCommand(TabRpcClient))?.projects ?? [];
    } catch (e) {
        return current() ? failed(target, errorText(e)) : SUPERSEDED;
    }
    if (!current()) {
        return SUPERSEDED;
    }
    return projects.some((p) => p.project === target.project)
        ? loaded()
        : unavailable(`${target.project} is not a registered project`);
}

function selectMemHygiene(model: AgentsViewModel, project: string): OpenResult {
    globalStore.set(setupTabAtom, "memory");
    selectMemoryProject(project);
    landOn(model.surfaceAtom, "setup");
    return OK;
}

// A council has no load to prove: the council view reads it by id itself (useCouncil). openCouncil picks the host: Agent's
// centre for a council the tree still lists (or one not loaded yet), Conversations' full-width council view for one that has
// left it.
function selectCouncil(model: AgentsViewModel, target: CouncilTarget): OpenResult {
    openCouncil(model, target.councilId, target.view);
    return OK;
}

// A pair has no load to prove either: its view reads it by id (usePairView) and says so when it did not read. openPair picks
// the host: Agent's centre for a pair the live list holds, where it is driven; Library's full-width pair view for any other
// (ended, synced, or one nothing lists), read-only.
function selectPair(model: AgentsViewModel, target: PairTarget): OpenResult {
    openPair(model, target.pairId);
    return OK;
}

// The Brief's detail sheet, opened on a channel. Selecting the channel is what LOADS it: the sheet's body
// resolves its run from the active channel's list (stageRunAtom), so a sheet opened on a channel that was never
// selected had a null run and read "Reading this channel…" forever. Exported for Jarvis's own flow (the
// investigation draft), not for cross-surface callers — those open a target. + Run is one of those: it
// sits on the app bar, so a launch started from any surface has to land through the router.
export async function openChannelSheet(channelId: string, runId: string | null): Promise<void> {
    await selectChannel(channelId);
    selectSubject({ kind: "channel", id: channelId });
    if (runId != null) {
        setActiveRunId(channelId, runId);
    }
    globalStore.set(briefSheetOpenAtom, true);
}

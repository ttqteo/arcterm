// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New launcher: one dialog that starts an agent, a terminal, a run or a tool
// (docs/superpowers/specs/2026-10-08-new-launcher-design.md). It replaced the New agent dialog and the New run window.
// The projects are a list at the right (launcherprojects.tsx), the task a card at the left with Launch, the model and the
// effort inside it (launchercard.tsx, launcheragentfields.tsx; docs/superpowers/specs/2026-12-17-new-agent-task-card-design.md).
// Under the card are the agent chips and, under them, Resume… (Alt+R, the resume step on the latest session) and the other
// ways to start: Quick run, Orchestrate, Tool and Council, each on its Alt digit (launcherroutes.tsx). The card's text (an
// agent's Task, or a run's Goal) has focus when the dialog opens, so an agent in the project you are in is type and Enter
// (docs/superpowers/specs/2026-10-30-new-agent-next-design.md); Shift+Enter is its newline. Digits pick a project while the
// list has focus (0 is No folder), ↑ ↓ walk it, ← steps into the Tool list and → back, and Tab walks the dialog without
// leaving it. A letter typed in the list goes to the Task or Goal box; a pick with neither (a terminal, a tool, a council, a
// run from a plan file) types it into the projects' filter instead. Every close keeps the draft (launcherstore), which is
// what lets a click outside close it.
//
// This file keeps the state, the launches and the one key handler (launcher.ts launcherKey); what is drawn is in the files
// above. An agent's card is drawn by AgentFields, which owns the Task box's state, so the box stays mounted while the
// resume step opens and closes.
//
// The open state is model.launcherAtom, so deriveKeyContext counts the dialog as a modal. The app bar's one New button
// reopens it on the last pick; Mod+N and Mod+Shift+R, and the Brief's `r`, open it at the agent or the run door.

import { launchAgent } from "@/app/cockpit/cockpit-actions";
import { pushToast } from "@/app/cockpit/notificationstore";
import { viewFade } from "@/app/element/motiontokens";
import { DialogButton } from "@/app/modals/dialogbutton";
import { focusTrapTarget } from "@/app/modals/modalfocus";
import { ModalShell } from "@/app/modals/modalshell";
import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { resolveChannelTarget, type NewRunPrefill, type RunConfig } from "@/app/view/jarvis/newrun";
import { openTarget } from "@/app/view/jarvis/openref";
import { homeFromInfo } from "@/app/view/jarvis/projectpicker";
import { formatChordString } from "@/util/keysym";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { centerModeAtom, overviewProjectAtom, showCouncilSetup } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import { ALL_PROJECTS } from "./agentsidebarmodel";
import { channelsAtom, primeChannels } from "./channelsstore";
import type { EditorLike } from "./chateditor";
import { MODEL_CHOICES } from "./chatfootermodel";
import { expandPastes } from "./chatpastes";
import {
    accountLaunchMeta,
    CLAUDE_ACCOUNT_META,
    launchAccountChoices,
    launchAccountName,
    pickedLaunchAccount,
    projectLaunchAccount,
} from "./claudeaccount";
import {
    attachmentBlocker,
    attachmentDraftsAtom,
    composeLaunchTask,
    readyPaths,
    type Attachment,
} from "./composerattachments";
import { councilAtom, councilListAtom, councilSelAtom, councilSetupProjectAtom, councilViewAtom } from "./councilstore";
import { harnessesAtom, harnessPreferenceAtom, resolveDefaultRuntime } from "./harnessstore";
import {
    composeStartupCommand,
    deriveBranch,
    RUNTIME_FLAGS,
    runtimeShowsTask,
    runtimeStartupCommand,
    runtimeSupportsWorktree,
    type Runtime,
} from "./launch";
import {
    agentRuntime,
    CHIP_PROJECTS,
    councilCentreProject,
    filterProjects,
    focusLaunchProject,
    footerLine,
    HOME_NAME,
    HOME_PICK,
    homeOffered,
    launcherKey,
    launcherTitle,
    liveCounts,
    pickedTool,
    primaryLabel,
    projectAfterFilter,
    projectChips,
    projectColumnPicks,
    selectedProject,
    selectedRowId,
    startRows,
    statusLine,
    stepIndex,
    toolBlocker,
    toolFolder,
    type FocusZone,
    type LauncherKind,
    type StartRow,
} from "./launcher";
import { AgentFields, useProjectBranches } from "./launcheragentfields";
import { LauncherCard, useDialogHeight } from "./launchercard";
import { launchCommand, nextLaunchModel, type LaunchBasis } from "./launchermodel";
import { LaunchModelPicker, pickLaunchModel } from "./launchermodelpicker";
import {
    createPeekLoader,
    PEEK_COUNT,
    PEEK_OLDER_COUNT,
    resumePeeks,
    resumeStepShows,
    type PeekCursor,
    type PeekLoader,
    type PeekResult,
    type PeekState,
} from "./launcherpeek";
import { LauncherPeekPane } from "./launcherpeekpanel";
import { LauncherProjects } from "./launcherprojects";
import {
    pickedResume,
    resumeChoices,
    resumeLaunchSpec,
    resumeScopeKey,
    sessionSearchable,
    sessionTitle,
} from "./launcherresume";
import { ResumeList } from "./launcherresumelist";
import { AgentRow, RouteRow, StartMark } from "./launcherroutes";
import { handBack, queueLauncherRun, startLauncherRun } from "./launcherrun";
import { RunCardBody, RunRows, RunStartSwitch } from "./launcherrunfields";
import {
    applyLauncherPrefill,
    beginLauncherLaunch,
    claudeSettingsAtom,
    clearLauncherDraft,
    closeLauncher,
    endLauncherDraft,
    endLauncherLaunch,
    LAUNCHER_DRAFT,
    launcherAccountAtom,
    launcherBrainstormAtom,
    launcherBranchAtom,
    launcherBranchListAtom,
    launcherBusyAtom,
    launcherChunksAtom,
    launcherCommandAtom,
    launcherEffortAtom,
    launcherFlagMenuAtom,
    launcherGoalAtom,
    launcherKindAtom,
    launcherModelAtom,
    launcherModelMenuAtom,
    launcherOwnProjectAtom,
    launcherPrefillAtom,
    launcherProjectAtom,
    launcherPrototypeAtom,
    launcherRestoredAtom,
    launcherResumeAtom,
    launcherRuntimeAtom,
    launcherSearchedAtom,
    launcherSessionsAtom,
    launcherSessionSearchAtom,
    launcherSpecPathAtom,
    launcherTaskAtom,
    launcherToolAtom,
    launcherWhenAtom,
    launcherWorktreeAtom,
    loadClaudeSettings,
    loadLauncherSessions,
    openLauncher,
    peekLauncherHandback,
    pickLauncherProject,
    pickLauncherRuntime,
    pickLauncherTool,
    takeLauncherHandback,
} from "./launcherstore";
import { ToolCardBody } from "./launchertoolfields";
import { startBlocker, startLabel, waitingOn } from "./launcherwhen";
import { opensNewAgent, startedInBackgroundToast } from "./launchfocus";
import { naFlagsAtom, naRememberFlagsAtom } from "./naflagsstore";
import { busyLine } from "./parkedmodel";
import { parkLaunch, settleParkedLaunch, showHeld, useMachine } from "./parkedstore";
import {
    noteRecentProject,
    projectListAtom,
    projectsAtom,
    recentFirst,
    recentProjectsAtom,
    recentProjectTimesAtom,
    type ProjectRow,
} from "./projectsstore";
import { activeClaudeAccountAtom, claudeIdentityAtom } from "./ratelimitstore";
import { leadRouteSeed } from "./route";
import { channelOverrideAtom, loadResolvedProfile, resolvedProfileAtom } from "./runactions";
import { launchBlocker, type RunShape } from "./runconfig";
import {
    autonomousAtom,
    hydrateRunConfigFromProfile,
    lightReviewerRouteAtom,
    parallelismAtom,
    pickRunShape,
    planPathAtom,
    planPreviewAtom,
    resetRunConfigForChannel,
    reviewerPicksAtom,
    reviewerRouteAtom,
    routeTouchedAtom,
    runRouteAtom,
    runShapeAtom,
    startAtom,
    workerRouteAtom,
} from "./runconfigstore";
import { agentProject } from "./runlineage";
import { useSessionSearch } from "./sessionsearchstore";
import { setupTabAtom } from "./setupstore";
import { startingTitle } from "./startingrunsmodel";
import { startRunInBackground } from "./startingrunsstore";
import { pickerOrder } from "./toolsmodel";
import { loadTools, openTool, pinnedToolsAtom, toolsErrorAtom, toolsStatusAtom } from "./toolsstore";
import { newAgentRamWarning } from "./workercapacity";
import { useWorkerCapacity } from "./workercapacitystore";

// Tab's stops, in DOM order; the close button is tabIndex -1 because Esc does the same, and the Task row's buttons and
// the draft's Clear are tabIndex -1 because they are for the pointer
const NO_ATTACHMENTS: Attachment[] = [];

// the Task box is the editor's contenteditable (promptbox.ts), not a textarea
const FOCUSABLE =
    'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), textarea:not([disabled]), [tabindex="0"], [contenteditable="true"]';

// the Task box's editable element (or a node in it): the editor's handle is no DOM element to compare a target with
const inTaskBox = (target: EventTarget): boolean =>
    target instanceof Element && target.closest("[data-launcher-task]") != null;

// the resume step's agent and project in the title row, each a way back to a new session
const CRUMB =
    "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] px-1.5 text-[12.5px] text-secondary hover:bg-surface-hover hover:text-primary";

// a Tab stop of the card is a field, not a button: its icons, chips and buttons are for the pointer (or Tab from the text
// would land on a chip), except the Tool list's "All tools in Setup"
const isCardStop = (el: HTMLElement): boolean =>
    el.closest("[data-launcher-task-row]") == null ||
    inTaskBox(el) ||
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el.getAttribute("tabindex") === "0" ||
    el.hasAttribute("data-launcher-tool-all");

// the project path of the council the centre shows, read as showCouncil reads it: its own atom, else the list of all
function shownCouncilProject(): string | undefined {
    const id = globalStore.get(councilSelAtom);
    if (id == null) {
        return undefined;
    }
    return (globalStore.get(councilAtom(id)) ?? globalStore.get(councilListAtom(""))?.find((c) => c.id === id))
        ?.project;
}

export function LauncherModal({ model }: { model: AgentsViewModel }) {
    const door = useAtomValue(model.launcherAtom);
    const open = door != null;
    const rows = useAtomValue(projectListAtom);
    const recent = useAtomValue(recentProjectsAtom);
    const recentTimes = useAtomValue(recentProjectTimesAtom);
    const harnesses = useAtomValue(harnessesAtom);
    const channels = useAtomValue(channelsAtom);
    const profiles = useAtomValue(resolvedProfileAtom);
    const overrides = useAtomValue(channelOverrideAtom);
    const pref = useAtomValue(harnessPreferenceAtom);
    const kind = useAtomValue(launcherKindAtom);
    const remembered = useAtomValue(launcherRuntimeAtom);
    const pickedName = useAtomValue(launcherProjectAtom);
    const rememberedTool = useAtomValue(launcherToolAtom);
    const toolStatuses = useAtomValue(toolsStatusAtom);
    const toolsError = useAtomValue(toolsErrorAtom);
    const pinnedTools = useAtomValue(pinnedToolsAtom);
    const task = useAtomValue(launcherTaskAtom);
    const goal = useAtomValue(launcherGoalAtom);
    const prototype = useAtomValue(launcherPrototypeAtom);
    const specPath = useAtomValue(launcherSpecPathAtom);
    const brainstorm = useAtomValue(launcherBrainstormAtom);
    const chunks = useAtomValue(launcherChunksAtom);
    const when = useAtomValue(launcherWhenAtom);
    const worktreeOn = useAtomValue(launcherWorktreeAtom);
    const branchPick = useAtomValue(launcherBranchAtom);
    const sessions = useAtomValue(launcherSessionsAtom);
    const resumeId = useAtomValue(launcherResumeAtom);
    // the Task box's chips (promptbox.ts), kept under LAUNCHER_DRAFT so a close keeps them and the launch reads them here
    const attachments = useAtomValue(attachmentDraftsAtom).get(LAUNCHER_DRAFT) ?? NO_ATTACHMENTS;
    const searchedSession = useAtomValue(launcherSearchedAtom);
    const sessionSearchBox = useAtomValue(launcherSessionSearchAtom);
    const commands = useAtomValue(launcherCommandAtom);
    const naFlags = useAtomValue(naFlagsAtom);
    const restored = useAtomValue(launcherRestoredAtom);
    const busy = useAtomValue(launcherBusyAtom);
    const prefill = useAtomValue(launcherPrefillAtom);
    const flagMenuOpen = useAtomValue(launcherFlagMenuAtom);
    const branchListOpen = useAtomValue(launcherBranchListAtom);
    const accountPick = useAtomValue(launcherAccountAtom);
    const modelPick = useAtomValue(launcherModelAtom);
    const effortPick = useAtomValue(launcherEffortAtom);
    const modelMenuOpen = useAtomValue(launcherModelMenuAtom);
    const shape = useAtomValue(runShapeAtom);
    const start = useAtomValue(startAtom);
    const planPath = useAtomValue(planPathAtom);
    const preview = useAtomValue(planPreviewAtom);
    const parallelism = useAtomValue(parallelismAtom);
    const workerRoute = useAtomValue(workerRouteAtom);
    const reviewerPicks = useAtomValue(reviewerPicksAtom);
    const autonomous = useAtomValue(autonomousAtom);
    const lightReviewerRoute = useAtomValue(lightReviewerRouteAtom);
    const reviewerRoute = useAtomValue(reviewerRouteAtom);
    const runRoute = useAtomValue(runRouteAtom);
    const routeTouched = useAtomValue(routeTouchedAtom);
    const cap = useWorkerCapacity();
    const [zone, setZone] = useState<"project" | "tools" | "task" | null>(null);
    const [filter, setFilter] = useState("");
    // the Project column's search box: it holds `filter`, and goes with it when focus leaves the column
    const [projectSearch, setProjectSearch] = useState(false);
    const [home, setHome] = useState("");
    // the No folder path, created and trusted for Claude Code by wavesrv; "" until it answers, which keeps the row hidden
    const [noFolder, setNoFolder] = useState("");
    const [error, setError] = useState<string | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const projectRef = useRef<HTMLDivElement>(null);
    const toolListRef = useRef<HTMLDivElement>(null);
    const goalRef = useRef<HTMLTextAreaElement>(null);
    const taskRef = useRef<EditorLike>(null);
    const planRef = useRef<HTMLInputElement>(null);

    const startList = useMemo(() => startRows(harnesses), [harnesses]);
    const runtime = agentRuntime(startList, remembered);
    const selectedRow = selectedRowId(kind, runtime, shape);
    const isRun = kind === "run";
    const isTool = kind === "tool";
    const isAgent = kind === "agent";
    const isCouncil = kind === "council";
    // the Tool list: pinned first, then the rest installed, yours, a couple not installed (toolsmodel pickerOrder); null
    // until the first status read lands
    const toolList = useMemo(
        () => (toolStatuses == null ? null : pickerOrder(toolStatuses, pinnedTools)),
        [toolStatuses, pinnedTools]
    );
    const tool = toolList == null ? null : pickedTool(toolList, rememberedTool);
    const toolLoad = toolStatuses != null ? "ready" : toolsError != null ? "error" : "loading";
    const candidates = useMemo(() => recentFirst(rows, recent), [rows, recent]);
    const visible = filterProjects(candidates, filter);
    const homeShown = homeOffered(kind, runtime, noFolder);
    // each chip counts the awake agents in its project, read once per opening: the dialog does not follow the roster
    const live = useMemo(() => {
        if (!open) {
            return new Map<string, number>();
        }
        const agents = globalStore.get(model.agentsAtom);
        const lineage = globalStore.get(model.lineageAtom);
        return liveCounts(agents.filter((a) => a.sleeping == null).map((a) => agentProject(lineage, agents, a)));
    }, [open, model]);
    // the clock the 7-day window reads, once per opening, so the chips hold still while the dialog is up
    const openedAt = useMemo(() => Date.now(), [open]);
    // an open search box lists every project, even before a letter is typed: "+N more" and / open it to pick from all
    const { shown: shownProjects, more: moreProjects } = projectSearch
        ? { shown: visible, more: 0 }
        : projectChips(visible, pickedName, filter, { times: recentTimes, live, now: openedAt });
    const picks = projectColumnPicks(shownProjects, homeShown, filter);
    // Home is picked only by hand: when it is not on offer, the pick falls back to a registered project
    const atHome = homeShown && pickedName === HOME_PICK;
    const project: ProjectRow | null = atHome
        ? { name: HOME_NAME, path: noFolder }
        : selectedProject(candidates, pickedName);
    const pickKey = atHome ? HOME_PICK : (project?.name ?? "");
    const projectPath = project?.path ?? "";
    // A tool opens in the picked project, or Home when Home is picked or the tool lives there; the others open in the
    // project. `where` is the folder the launch lands in.
    const toolAtHome = atHome || tool?.opensin === "home";
    // a pinned app runs in its own folder: the Project column picks nothing for it, so it reads as not in use
    const ownFolder = isTool && !!tool?.dir?.trim();
    const folder = isTool ? toolFolder(tool, project, home) : project;
    const where = isTool ? folder : project;
    const { currentBranch, branches } = useProjectBranches(
        open && !isRun && !isCouncil && !(isTool ? toolAtHome : atHome),
        isTool ? (folder?.path ?? "") : projectPath,
        isAgent && runtimeSupportsWorktree(runtime)
    );
    const branchNames = branches.map((b) => b.name);
    // the sessions this agent and project offer, and the one picked (a pick no longer on offer launches nothing)
    const choices = resumeChoices(sessions, runtime, projectPath);
    const scopeKey = resumeScopeKey(runtime, projectPath);
    // a session the Session column's search found can be the pick though no loaded page holds it
    const resume = isAgent ? pickedResume(choices, resumeId, searchedSession, scopeKey) : null;
    // The Session column's content search, asked here and not in the list: picking a Claude session draws the list again
    // inside the resume step, and its answer must survive that. Nothing is asked while the box is closed or empty.
    const sessionSearchOn = isAgent && sessionSearchable(runtime);
    const sessionAnswer = useSessionSearch(sessionSearchOn && sessionSearchBox.open ? sessionSearchBox.query : "", {
        runtime,
        projectPath,
    });
    // a resumed session keeps its own folder, so the worktree option is neither shown nor applied
    const wantsWorktree = isAgent && !atHome && resume == null && worktreeOn && runtimeSupportsWorktree(runtime);
    const chosenBranch = (branchPick ?? currentBranch).trim();
    // git can't reuse the checked-out branch for a worktree; branch a fresh one off it instead
    const landingBranch = chosenBranch === currentBranch ? deriveBranch(currentBranch, branchNames) : chosenBranch;
    // only a tool's footer names the branch; an agent's names the account alone
    const branchNote = isTool && !toolAtHome && currentBranch ? `on ${currentBranch}` : "";
    // a run's own blocker comes first; After with no run ticked has nothing to wait for (launcherwhen.ts). An agent waits
    // on a file still being attached, and on one that failed, as Chat's Send does: sending past it would drop the file
    // without a word. A terminal sends no task, so what a pick of an agent left in the box never holds it.
    const blocker = isRun
        ? (launchBlocker({ shape, start, goal, planPath, preview }) ?? startBlocker(when))
        : isTool
          ? toolBlocker(tool, toolLoad)
          : isAgent && runtimeShowsTask(runtime)
            ? attachmentBlocker(attachments)
            : null;
    const activeAccount = useAtomValue(activeClaudeAccountAtom);
    const claudeIdentity = useAtomValue(claudeIdentityAtom);
    const registry = useAtomValue(projectsAtom);
    // a claude launch runs on its project's account, else the active one, unless the model menu's Account row picks another
    const claudeLaunch = isAgent && runtime === "claude";
    const accountChoices = claudeLaunch ? launchAccountChoices(claudeIdentity) : [];
    const usualAccount = projectLaunchAccount(
        activeAccount,
        atHome ? undefined : registry[project?.name ?? ""]?.claudeaccount,
        claudeIdentity.accounts
    );
    const launchAccount = pickedLaunchAccount(accountPick, accountChoices, usualAccount);
    // the model menu is a claude launch's alone; a pick made there survives a switch to another agent and back
    const modelMenuShown = modelMenuOpen && claudeLaunch;
    // a switch away (another agent, a run) shuts an open menu, so coming back does not find it open
    useEffect(() => {
        if (!claudeLaunch) {
            globalStore.set(launcherModelMenuAtom, false);
        }
    }, [claudeLaunch]);
    // What a launch with no pick runs on: what ~/.claude/settings.json names and, while a session is being resumed, the
    // model that session was saved on ("" when its transcript names none), since a resume keeps its own model. The label,
    // its menu, Alt+M and the flags the picks add all read this one basis (launchermodel.ts).
    const claudeSettings = useAtomValue(claudeSettingsAtom);
    const basis: LaunchBasis = { settings: claudeSettings, ...(resume != null ? { session: resume.model } : {}) };
    // the picks on a startup command (launchCommand): a new launch keeps a --model or --effort typed in the Command field
    // and adds a pick only when it differs from what Claude Code would do on its own, a resume swaps its own for every pick
    const withModel = (command: string) =>
        claudeLaunch ? launchCommand(command, modelPick, effortPick, basis) : command;
    const footer = footerLine({
        kind,
        shape,
        parallelism,
        project: where,
        branchNote,
        blocker,
    });
    const config: RunConfig = {
        shape,
        parallelism,
        workerRoute,
        start,
        planPath,
        reviewerPicks,
        reviewerRoute,
        lightReviewerRoute,
        prototype,
        autonomous,
    };
    // the project's own channel is where its profile lives; null while the channel list is still loading
    const target = isRun && project != null ? resolveChannelTarget(channels, project.name, project.path) : null;
    const pickedOid = target?.kind === "existing" ? target.oid : null;
    const rawRoute = (pickedOid != null ? overrides[pickedOid]?.route : null) ?? pref.route ?? null;
    // a lead picker never seeds a runtime that cannot lead; memoized, since the seed effect keys on it and a
    // fallback route is a fresh object each call
    const profileRoute = useMemo(() => leadRouteSeed(rawRoute, harnesses), [rawRoute, harnesses]);
    // While the machine reads busy (memory pressure high, or the CPU pegged), Launch agent holds a new agent instead
    // of starting it (parkedmodel.ts), a resume of a past session too; the dialog itself is the same, only amber words in
    // the card's status line, over the button, say so. A plain terminal is light, so it is never held; the machine is read
    // only while the dialog is open on an agent that would be.
    const holdable = isAgent && runtimeShowsTask(runtime);
    const machineBusy = useMachine(open && holdable).busy;
    const holds = holdable && machineBusy != null;
    // a tool is a terminal running one program, and a council's Setup starts nothing: neither asks for room
    const heldWarning = holds ? busyLine(machineBusy) : null;
    const ramWarning = holds
        ? null
        : isTool || isCouncil
          ? null
          : isRun
            ? shape === "quick"
                ? newAgentRamWarning(cap, "run", "worker")
                : null
            : newAgentRamWarning(cap, runtime);
    // The card's status line (spec section 5): an error, "RAM high · will be held", or the low-memory line. A blocker is
    // not here: what stops a start stands in the button row beside the button.
    const status = statusLine({ error, held: heldWarning, ram: ramWarning });
    const primaryDisabled = where == null || blocker != null || busy;
    // the list the resume step shows at the right, or the Tool list at the card's left, which ← from the projects steps into
    const thirdList: "resume" | "tools" | null =
        isAgent && runtime !== "terminal" && choices.length > 0 ? "resume" : isTool ? "tools" : null;
    // what an Escape closes first: a popover only while it is drawn (a branch list with no branches draws nothing)
    const flagMenuShown = isAgent && flagMenuOpen && RUNTIME_FLAGS[runtime].length > 0;
    const branchListShown = wantsWorktree && branchListOpen && branches.length > 0;

    // The resume step (launcherpeek.ts): the agent's past sessions on the left and, for Claude Code, the picked one's
    // last messages on the right, in place of the project chips. Alt+R or the footer's Resume… opens it on the latest
    // session; New session, ←, Back or the title's agent or project drop the pick and close it. One loader (and its
    // cache) per opening, dropped at close.
    const resumeOffered = isAgent && thirdList === "resume";
    const stepShown = resumeStepShows(thirdList, resume != null);
    const peeks = resumePeeks(runtime);
    // where focus goes once a step switch has rendered: the switch unmounts what had focus
    const stepFocusRef = useRef<"task" | "project" | "resume" | null>(null);
    const [peek, setPeek] = useState<{ id: string; state: PeekState } | null>(null);
    const peekLoaderRef = useRef<PeekLoader | null>(null);
    // one page of the picked session's messages: the last PEEK_COUNT, or with a cursor the page before it
    const readPeekPage = async (s: SessionInfo, count: number, cursor?: PeekCursor): Promise<PeekResult> => {
        const rtn = await RpcApi.GetSessionPeekCommand(TabRpcClient, {
            transcriptpath: s.transcriptpath,
            count,
            ...(cursor != null ? { before: cursor.before, answered: cursor.answered } : {}),
        });
        return {
            messages: rtn?.messages ?? [],
            capped: !!rtn?.capped,
            before: rtn?.before ?? 0,
            answered: !!rtn?.answered,
        };
    };
    const peekLoader = () => {
        if (peekLoaderRef.current == null) {
            peekLoaderRef.current = createPeekLoader({ fetch: (s) => readPeekPage(s, PEEK_COUNT) });
        }
        return peekLoaderRef.current;
    };
    // back to the chips: the pick goes, so a launch starts a new session again, and focus goes where it was asked once
    // the chips are drawn
    const leaveStep = (to: "task" | "project") => {
        stepFocusRef.current = to;
        globalStore.set(launcherResumeAtom, null);
        globalStore.set(launcherSearchedAtom, null);
    };
    // Alt+R or Resume…: the step on the latest session, or on the one already picked
    const openResumeStep = () => {
        if (!resumeOffered || choices.length === 0) {
            return;
        }
        if (resume != null) {
            rootRef.current?.querySelector<HTMLElement>('[data-launcher-resume] [role="radio"][tabindex="0"]')?.focus();
            return;
        }
        globalStore.set(launcherResumeAtom, choices[0].id);
        stepFocusRef.current = "resume";
    };

    // the first open picks the agent row from the harness preference; later opens keep the last pick
    useEffect(() => {
        if (!open || globalStore.get(launcherRuntimeAtom) != null) {
            return;
        }
        const chosen = resolveDefaultRuntime(pref.route?.runtime ?? "", harnesses);
        if (chosen) {
            globalStore.set(launcherRuntimeAtom, chosen as Runtime);
        }
    }, [open, pref, harnesses]);

    // every opening starts in the box at the top: an agent's Task, or a run's Goal (its plan path, for a run from a plan),
    // so the most common New, an agent in the project you are in, is type and Enter. A pick with no box (a terminal, a
    // tool, a council) starts on the project chips. ModalShell's own focus effect runs first (a child's effects do), so
    // this one wins.
    useEffect(() => {
        if (!open) {
            return;
        }
        const box = isTool || isCouncil ? null : isRun ? (goalRef.current ?? planRef.current) : taskRef.current;
        (box ?? projectRef.current)?.focus();
        // a restored draft is typed on from its end: WebKit leaves the caret at the start of a box focused from script
        if (box != null) {
            box.setSelectionRange(box.value.length, box.value.length);
        }
        // once per opening: a pick made later keeps its own focus
    }, [open]);

    // home names Home's folder in its tooltip, and offers Home only once it is known (homeOffered)
    useEffect(() => {
        if (!open || home !== "") {
            return;
        }
        let live = true;
        fireAndForget(async () => {
            try {
                const next = homeFromInfo(await RpcApi.FileInfoCommand(TabRpcClient, { info: { path: "~" } }));
                if (live) {
                    setHome(next);
                }
            } catch (e) {
                console.error("launcher: could not read the home folder, showing full paths", e);
            }
        });
        return () => {
            live = false;
        };
    }, [open, home]);

    // No folder is offered once wavesrv has created it and marked it trusted for Claude Code (homeOffered); every opening
    // asks again, which costs a stat while it is in place, so a folder deleted meanwhile comes back before a launch
    useEffect(() => {
        if (!open) {
            return;
        }
        let live = true;
        fireAndForget(async () => {
            try {
                const rtn = await RpcApi.EnsureNoFolderCommand(TabRpcClient);
                if (live) {
                    setNoFolder(rtn.path);
                }
            } catch (e) {
                console.error("launcher: could not make the No folder, not offering it", e);
            }
        });
        return () => {
            live = false;
        };
    }, [open]);

    // only the Brief loads the channel list, and a run needs it to find the project's channel
    useEffect(() => {
        if (open) {
            fireAndForget(primeChannels);
        }
    }, [open]);

    // what ~/.claude/settings.json says about the model and the effort is read at each opening, so the launch's flags
    // (launchCommand) are decided against what the file says now; the model label's own mount reads it too
    useEffect(() => {
        if (open) {
            fireAndForget(loadClaudeSettings);
        }
    }, [open]);

    // the Resume list's first page is read once per open and per runtime or project switch, and the last list is dropped
    // first so a stale one never flashes
    useEffect(() => {
        if (open) {
            globalStore.set(launcherSessionsAtom, null);
            if (scopeKey !== "") {
                fireAndForget(() => loadLauncherSessions(runtime, projectPath));
            }
        }
    }, [open, runtime, projectPath]);

    // a prefill can also arrive while the dialog is already open, so it is a dependency too
    useEffect(() => {
        if (open && prefill != null) {
            applyLauncherPrefill(rows.map((r) => r.name));
        }
    }, [open, rows, prefill]);

    // Opened without a project of its own, the dialog starts on the project the cockpit shows: on the Agent surface the
    // one whose Overview or council (its Setup too) is in the centre, else the one the app bar's project switcher picked
    // (on every surface), else that of the agent or terminal in focus. A prefill names its own, an open given a project
    // (a project's Overview) names it too, and a kept draft keeps the project it was written for. Once per open, when the
    // project list is there (it may arrive after the open, with the prefill's effect above).
    const focusPickRef = useRef(false);
    useEffect(() => {
        focusPickRef.current = open;
    }, [open]);
    useEffect(() => {
        if (!open || !focusPickRef.current || rows.length === 0) {
            return;
        }
        focusPickRef.current = false;
        if (prefill != null || restored || globalStore.get(launcherOwnProjectAtom) != null) {
            return;
        }
        const projectFilter = globalStore.get(model.projectFilterAtom);
        const filterProject = projectFilter === ALL_PROJECTS ? "" : projectFilter;
        let name = "";
        let overview = "";
        if (globalStore.get(model.surfaceAtom) === "agent") {
            const id = globalStore.get(model.focusIdAtom);
            const agents = globalStore.get(model.agentsAtom);
            const focused = [...agents, ...globalStore.get(model.terminalsAtom)].find((a) => a.id === id);
            name = focused ? agentProject(globalStore.get(model.lineageAtom), agents, focused) : "";
            const center = globalStore.get(centerModeAtom);
            overview =
                center === "project"
                    ? globalStore.get(overviewProjectAtom)
                    : center === "council"
                      ? councilCentreProject(
                            globalStore.get(councilViewAtom),
                            globalStore.get(councilSetupProjectAtom),
                            shownCouncilProject(),
                            rows
                        )
                      : "";
        }
        const names = rows.map((r) => r.name);
        const pick = focusLaunchProject(name, names, overview, filterProject);
        if (pick != null) {
            pickLauncherProject(pick, globalStore.get(launcherProjectAtom));
        }
    }, [open, rows, prefill, restored, model]);

    // DEV-only seam for the launcher CDP scenario: a canvas's Build this… prefill (the Prototype chip) comes only from
    // an agent's design canvas, which a scenario cannot stand up. A production build drops the branch.
    useEffect(() => {
        if (import.meta.env.DEV) {
            const w = window as unknown as { __openLauncher?: (door: LauncherKind, prefill?: NewRunPrefill) => void };
            w.__openLauncher = (door, p) => openLauncher(model, door, p);
        }
    }, [model]);

    useEffect(() => {
        if (!open || !isRun) {
            return;
        }
        // keepTouched: the project is a field of this launch, so picking it must not rewrite a shape or a width already
        // chosen by hand; an untouched draft still follows the project's saved defaults
        resetRunConfigForChannel(pickedOid, true);
        if (pickedOid != null) {
            loadResolvedProfile(pickedOid);
        }
    }, [open, isRun, pickedOid]);
    useEffect(() => {
        if (open && isRun) {
            hydrateRunConfigFromProfile(pickedOid != null ? profiles[pickedOid] : null);
        }
    }, [open, isRun, pickedOid, profiles]);
    // the lead route opens on the project's saved route, else the harness preference, never over a hand pick
    useEffect(() => {
        if (open && isRun && !routeTouched && profileRoute != null) {
            globalStore.set(runRouteAtom, profileRoute);
        }
    }, [open, isRun, profileRoute, routeTouched]);

    // a Tool pick lists the tools as the dialog opens: one installed since the last read should be there
    useEffect(() => {
        if (open && isTool) {
            fireAndForget(loadTools);
        }
    }, [open, isTool]);

    useEffect(() => {
        setError(null);
    }, [kind, runtime, project?.name, tool?.id]);

    // The step's read follows the picked session as ↑↓ or a click move it (D6). The old session's messages go at once; a
    // cached read answers inside request, so the loading state is set first. New session, or leaving the step, drops a
    // read still on its way.
    const peekSessionId = stepShown ? (resume?.id ?? null) : null;
    const peekStamp = stepShown ? (resume?.lastactivets ?? 0) : 0;
    useEffect(() => {
        if (!stepShown || resume == null) {
            peekLoaderRef.current?.cancel();
            return;
        }
        const id = resume.id;
        setPeek({ id, state: { status: "loading", since: Date.now() } });
        peekLoader().request(resume, (o) => {
            // the repo's tsconfig does not narrow the union on `ok`, so the error branch is read with "in"
            const state: PeekState =
                "error" in o ? { status: "error", error: o.error } : { status: "done", result: o.result };
            setPeek({ id, state });
        });
    }, [peekSessionId, peekStamp]);

    // a step switch unmounts what had focus; focus moves to what was asked for once it is drawn. New session picked in
    // the list closes the step from inside it, so focus lands on the project chips.
    useEffect(() => {
        const to = stepFocusRef.current;
        stepFocusRef.current = null;
        const lost = !rootRef.current?.contains(document.activeElement);
        if (stepShown && (to === "resume" || lost)) {
            rootRef.current?.querySelector<HTMLElement>('[data-launcher-resume] [role="radio"][tabindex="0"]')?.focus();
        } else if (to === "task") {
            taskRef.current?.focus();
        } else if (to === "project" || lost) {
            projectRef.current?.focus();
        }
    }, [stepShown]);

    // the dialog closed: every read and cached answer of this opening go with it
    useEffect(() => {
        if (open) {
            return;
        }
        peekLoaderRef.current?.dispose();
        peekLoaderRef.current = null;
        setPeek(null);
    }, [open]);
    useEffect(() => () => peekLoaderRef.current?.dispose(), []);

    useEffect(() => {
        projectRef.current?.querySelector('[role="radio"][aria-checked="true"]')?.scrollIntoView({ block: "nearest" });
    }, [pickKey, filter]);

    const close = () => {
        setError(null);
        setFilter("");
        setProjectSearch(false);
        closeLauncher(model);
    };

    const pickRow = (row: StartRow | undefined) => {
        if (row == null) {
            return;
        }
        // a pick can unmount what had focus (the Task box of an agent, onto a terminal, a tool or a council; the agent
        // chips, which a terminal draws in a row of their own): focus goes to the project chips instead of out of the
        // dialog
        requestAnimationFrame(() => {
            if (!rootRef.current?.contains(document.activeElement)) {
                projectRef.current?.focus();
            }
        });
        if (row.kind === "run") {
            globalStore.set(launcherKindAtom, "run");
            pickRunShape(row.id as RunShape);
            return;
        }
        if (row.kind === "tool" || row.kind === "council") {
            globalStore.set(launcherKindAtom, row.kind);
            return;
        }
        globalStore.set(launcherKindAtom, "agent");
        pickLauncherRuntime(row.id as Runtime);
    };

    const pickProject = (key: string) => pickLauncherProject(key, pickKey);

    const applyFilter = (next: string) => {
        setFilter(next);
        const matches = projectColumnPicks(filterProjects(candidates, next), homeShown, next).map((name) => ({ name }));
        pickProject(projectAfterFilter(matches, pickKey));
    };

    // The Project column's search box (the magnifier, or /). Its input takes focus once the box is drawn, a frame later.
    const focusProjectBox = () =>
        projectRef.current?.querySelector<HTMLInputElement>("[data-launcher-search] input")?.focus();
    const openProjectSearch = () => {
        if (projectSearch) {
            focusProjectBox();
            return;
        }
        setProjectSearch(true);
        requestAnimationFrame(focusProjectBox);
    };
    // Escape and the ×: the filter goes with the box, and focus returns to the column (first, so the input's blur finds
    // the focus still inside the column and the column's onBlur keeps its state until it is cleared here)
    const closeProjectSearch = () => {
        projectRef.current?.focus();
        setProjectSearch(false);
        applyFilter("");
    };

    const register = () => {
        close();
        globalStore.set(model.newProjectOpenAtom, true);
    };

    const launchAgentRow = async (p: ProjectRow) => {
        let branch: string | undefined;
        if (wantsWorktree) {
            if (!chosenBranch) {
                setError("Enter a branch name or turn off the worktree option.");
                return;
            }
            branch = landingBranch;
        }
        if (!beginLauncherLaunch()) {
            return;
        }
        // the task with its attachments: files as the "read these files" block; images as codex starting fresh takes
        // them (--image after the prompt), else as the "Attached images:" block. A terminal sends none of it. A long paste
        // folded into a chip goes written out in a <pasted_content> block, which the first bubble folds, as Chat's does.
        const riding = runtimeShowsTask(runtime) ? readyPaths(attachments) : { images: [], files: [] };
        const { task: fullTask, extraArgs } = composeLaunchTask(
            runtime,
            runtimeShowsTask(runtime) ? expandPastes(task, true) : "",
            riding.images,
            riding.files,
            resume != null
        );
        // a resume replaces the command (and, for pi, the argv and the transcript to preflight)
        const base = resume
            ? resumeLaunchSpec(resume, runtime, naFlags[runtime] ?? {})
            : {
                  startupCommand: composeStartupCommand(
                      commands[runtime] ?? runtimeStartupCommand(runtime),
                      runtime,
                      naFlags[runtime] ?? {}
                  ),
              };
        const spec = { ...base, startupCommand: withModel(base.startupCommand) };
        // with a task the agent works in the background and you stay on the agent in view; with none it opens
        // (launchfocus.ts)
        const opens = opensNewAgent(fullTask, globalStore.get(model.focusIdAtom));
        try {
            const tabId = await launchAgent(model, {
                runtime,
                task: fullTask,
                extraArgs,
                projectPath: p.path,
                projectName: p.name,
                branch,
                ...spec,
                ...(resume ? { resumeOf: resume.transcriptpath } : {}),
                ...(claudeLaunch ? { accountMeta: accountLaunchMeta(launchAccount, usualAccount) } : {}),
                focus: opens,
            });
            // Remember off: flags are single-use, cleared for the next agent
            if (!globalStore.get(naRememberFlagsAtom)) {
                globalStore.set(naFlagsAtom, {});
            }
            // Home is no project, so it never takes a project's place in last used first
            if (!atHome) {
                noteRecentProject(p.name);
            }
            // a held agent opened in New and started is no longer held; one switched to a terminal was not what was
            // held, so it stays
            if (holdable) {
                settleParkedLaunch();
            }
            endLauncherDraft();
            close();
            // a resume of a conversation an agent already holds goes to that agent, focus or not (launchAgent's
            // goToHolder), and its own toast says so: only a new agent left in the background gets this one
            if (!opens && globalStore.get(model.focusIdAtom) !== tabId) {
                const name = globalStore.get(model.agentsAtom).find((a) => a.id === tabId)?.name ?? "";
                pushToast({
                    ...startedInBackgroundToast(name),
                    level: "info",
                    check: true,
                    action: {
                        label: "Open",
                        run: () => fireAndForget(() => openTarget(model, { kind: "agent", tabId })),
                    },
                });
            }
        } catch (e) {
            setError(String(e));
        } finally {
            endLauncherLaunch();
        }
    };

    // Hold the agent: what the dialog holds (its project, command, branch, task and images) becomes a held agent, which
    // the centre then shows as a launched agent would be shown. The attachments ride as their paths: a pasted or dropped
    // file's kept copy under ~/.arc/attachments, which outlives the dialog, or a picked file where it is.
    const holdAgentRow = async (p: ProjectRow) => {
        let branch: string | undefined;
        if (wantsWorktree) {
            if (!chosenBranch) {
                setError("Enter a branch name or turn off the worktree option.");
                return;
            }
            branch = landingBranch;
        }
        if (!beginLauncherLaunch()) {
            return;
        }
        // a resume keeps the spec New would resume it with, so Start now picks up the same session
        const spec = resume != null ? resumeLaunchSpec(resume, runtime, naFlags[runtime] ?? {}) : null;
        try {
            const held = await parkLaunch({
                project: p.name,
                projectPath: p.path,
                runtime,
                // the model pick rides the held command, so the agent starts later on it
                command: withModel(
                    spec?.startupCommand ??
                        composeStartupCommand(
                            commands[runtime] ?? runtimeStartupCommand(runtime),
                            runtime,
                            naFlags[runtime] ?? {}
                        )
                ),
                branch,
                ...(resume != null
                    ? {
                          args: spec?.startupArgs,
                          resumePath: spec?.resumePath,
                          resumeOf: resume.transcriptpath,
                          resumeTitle: sessionTitle(resume),
                      }
                    : {}),
                // the pastes written out plain, so the held pane and Edit in New read them as text
                // the account pick rides too, so Start now runs it on the account the dialog showed
                ...(claudeLaunch
                    ? { account: accountLaunchMeta(launchAccount, usualAccount)[CLAUDE_ACCOUNT_META] }
                    : {}),
                task: expandPastes(task),
                ...readyPaths(attachments),
                reason: machineBusy,
            });
            if (!globalStore.get(naRememberFlagsAtom)) {
                globalStore.set(naFlagsAtom, {});
            }
            endLauncherDraft();
            close();
            // the held view it lands on says it was held and why; a toast over it would only cover its bar
            showHeld(model, held.id);
        } catch (e) {
            setError(`Could not hold it: ${String(e)}`);
        } finally {
            endLauncherLaunch();
        }
    };

    // After run… and Queue start nothing here: the same data a start would send goes to the queue, which makes the run
    // when its turn comes. The dialog closes on the entry, and the Agent tree shows it as a queued row. An error stays in
    // the dialog (nothing was queued), and the handback is read, not taken, until the queue has the entry.
    const queueRun = async (p: ProjectRow) => {
        if (target == null) {
            setError("Still reading your projects — try again in a moment.");
            return;
        }
        if (!beginLauncherLaunch()) {
            return;
        }
        setError(null);
        const handback = peekLauncherHandback();
        try {
            const { entry } = await queueLauncherRun({
                target: resolveChannelTarget(globalStore.get(channelsAtom), p.name, p.path) ?? target,
                projectName: p.name,
                config,
                goal,
                pickedRoute: routeTouched ? runRoute : null,
                ...(specPath !== "" ? { specPath } : {}),
                ...(chunks.length > 0 ? { chunks } : {}),
                after: waitingOn(when),
                ...(brainstorm != null ? { brainstorm } : {}),
            });
            takeLauncherHandback();
            handBack(handback, { kind: "queued", entryId: entry.id });
            endLauncherDraft();
            close();
            // a caller that filled the dialog keeps the person where it is, as a start does
            if (handback == null) {
                globalStore.set(model.surfaceAtom, "agent");
            }
        } catch (e) {
            setError(String(e));
        } finally {
            endLauncherLaunch();
        }
    };

    const startRun = (p: ProjectRow) => {
        if (when.choice !== "now") {
            void queueRun(p);
            return;
        }
        if (target == null) {
            setError("Still reading your projects — try again in a moment.");
            return;
        }
        // A run can take minutes to start (CreateRun builds the landing tree and the lead before it returns), so the
        // dialog hands it to a Starting row in its project's folder and closes at once; that row is where it is cancelled
        // or reads why it failed. Read before close(), which drops it: the prefill's caller still hears the run's id.
        const handback = takeLauncherHandback();
        const pickedRoute = routeTouched ? runRoute : null;
        startRunInBackground({
            project: p.name,
            title: startingTitle(
                goal,
                config.shape === "orchestrator" && config.start === "plan" ? config.planPath : ""
            ),
            // a Try again reads the channel list again: a first try that minted the project's channel must not mint another
            start: () =>
                startLauncherRun({
                    target: resolveChannelTarget(globalStore.get(channelsAtom), p.name, p.path) ?? target,
                    projectName: p.name,
                    config,
                    goal,
                    pickedRoute,
                    ...(specPath !== "" ? { specPath } : {}),
                    ...(chunks.length > 0 ? { chunks } : {}),
                    ...(brainstorm != null ? { brainstorm } : {}),
                }),
            handback,
        });
        endLauncherDraft();
        close();
        // the row is in the Agent tree, as a new agent's is; a caller that filled the dialog keeps the person where it is
        if (handback == null) {
            globalStore.set(model.surfaceAtom, "agent");
        }
    };

    // A tool takes the centre, as an agent launch does. The folder is the project's (the tool's own "opens in" aside, see
    // toolFolder); Home is no registered project, so openTool is told so (`home`) and resolves the home folder itself.
    const openPickedTool = async (t: ToolStatus, p: { name: string }) => {
        if (!beginLauncherLaunch()) {
            return;
        }
        setError(null);
        try {
            const res = await openTool(model, t, {
                ...(toolAtHome ? { home: true } : { project: p.name }),
                ...(atHome ? { folder: noFolder } : {}),
                place: "centre",
            });
            if ("reason" in res) {
                setError(res.reason);
                return;
            }
            // Home takes no project's place in last used first
            if (!toolAtHome) {
                noteRecentProject(p.name);
            }
            close();
        } catch (e) {
            setError(String(e));
        } finally {
            endLauncherLaunch();
        }
    };

    // All tools in Setup: the library tab, over the dialog it was opened from (the draft is kept, as in any close)
    const openToolLibrary = () => {
        close();
        globalStore.set(setupTabAtom, "tools");
        globalStore.set(model.surfaceAtom, "setup");
    };

    const launch = () => {
        if (where == null) {
            return;
        }
        // Enter and Mod+Enter reach here as well as the button, which is disabled while a file is still being attached
        if (isAgent && blocker != null) {
            return;
        }
        if (isCouncil) {
            // Setup is where the council is written and started, in the Agent surface's centre
            close();
            showCouncilSetup(where.path, undefined, model);
            return;
        }
        if (isTool) {
            // a tool that is not on PATH says why in the footer; the button is disabled and Enter does nothing
            if (blocker == null && tool != null) {
                void openPickedTool(tool, where);
            }
            return;
        }
        if (isRun) {
            if (blocker != null) {
                // Enter or Mod+Enter on a run that cannot start yet goes to the field that blocks it
                (goalRef.current ?? planRef.current)?.focus();
                return;
            }
            startRun(project);
            return;
        }
        if (holds) {
            void holdAgentRow(project);
            return;
        }
        void launchAgentRow(project);
    };

    const zoneOf = (target: EventTarget): FocusZone => {
        if (target === projectRef.current) {
            return "project";
        }
        if (target === toolListRef.current) {
            return "tools";
        }
        if (target instanceof Element && target.closest("[data-launcher-resume]")) {
            return "resume";
        }
        if (target != null && (inTaskBox(target) || target === goalRef.current)) {
            return "task";
        }
        if (target instanceof HTMLTextAreaElement) {
            return "textarea";
        }
        if (target instanceof HTMLInputElement && target.type !== "checkbox") {
            return "input";
        }
        return "other";
    };

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const root = rootRef.current;
        // a portaled menu (the route picker) bubbles here through React; its keys are its own
        if (root == null || !root.contains(e.target as Node)) {
            return;
        }
        const mod = e.metaKey || e.ctrlKey || e.altKey;
        // Tab walks the dialog's stops and wraps, as the DAG modal's trap does; focus never leaves the dialog. In the card
        // only its fields are stops (isCardStop): the agent chips (Alt+1–9), the attachment chips' open and remove buttons,
        // the card's icons and Launch are for the pointer, or Tab from the text lands on a chip instead of the projects
        if (e.key === "Tab" && !mod) {
            e.preventDefault();
            const stops = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isCardStop);
            focusTrapTarget(stops, document.activeElement, e.shiftKey)?.focus();
            return;
        }
        // the box a letter typed in a column starts: an agent's Task, or a run's Goal (none for a terminal, a tool, a
        // council, or a run from a plan file)
        const textField = isTool || isCouncil ? null : isRun ? goalRef.current : taskRef.current;
        const action = launcherKey(
            {
                zone: zoneOf(e.target),
                startCount: startList.length,
                projectCount: Math.min(shownProjects.length, CHIP_PROJECTS),
                homeShown: picks.includes(HOME_PICK),
                third: thirdList,
                toolCount: isTool && toolList != null ? toolList.length : 0,
                filter,
                flagMenuOpen: flagMenuShown,
                branchListOpen: branchListShown,
                modelMenuOpen: modelMenuShown,
                modelCount: MODEL_CHOICES.length,
                modelOffered: claudeLaunch,
                resumePicked: resume != null,
                stepShown,
                projectSearchOpen: projectSearch,
                resumeOffered,
                textField: textField != null,
            },
            {
                key: e.key,
                shift: e.shiftKey,
                mod,
                altDigit:
                    e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[0-9]$/.test(e.code)
                        ? Number(e.code.slice(5))
                        : undefined,
                composing: e.nativeEvent.isComposing || e.keyCode === 229,
                paste:
                    ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "v") ||
                    (e.shiftKey && !mod && e.key === "Insert"),
                altLeft: e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key === "ArrowLeft",
                altR: e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyR",
                altM: e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === "KeyM",
            }
        );
        if (action.kind === "none") {
            return;
        }
        if (action.kind === "write") {
            // no preventDefault: the key (or the paste) lands in the box focus moved to, after what is already there, so
            // a Telex or IME edit that follows applies to it
            const end = textField.value.length;
            textField.focus();
            textField.setSelectionRange(end, end);
            return;
        }
        e.preventDefault();
        switch (action.kind) {
            case "pick-start":
                pickRow(startList[action.index]);
                return;
            case "pick-project":
                pickProject(shownProjects[action.index].name);
                return;
            case "pick-home":
                pickProject(HOME_PICK);
                return;
            case "pick-tool": {
                const picked = toolList?.[action.index];
                if (picked != null) {
                    pickLauncherTool(picked.id);
                }
                return;
            }
            case "move": {
                if (action.column === "tools") {
                    const list = toolList ?? [];
                    const next = stepIndex(
                        list.length,
                        list.findIndex((t) => t.id === tool?.id),
                        action.delta
                    );
                    if (next >= 0) {
                        pickLauncherTool(list[next].id);
                    }
                    return;
                }
                const next = stepIndex(picks.length, picks.indexOf(pickKey), action.delta);
                if (next >= 0) {
                    pickProject(picks[next]);
                }
                return;
            }
            case "column":
                if (action.to === "project") {
                    projectRef.current?.focus();
                } else if (action.to === "third" && thirdList === "tools") {
                    toolListRef.current?.focus();
                }
                return;
            case "filter":
                applyFilter(action.next);
                return;
            case "search-project":
                // a pinned app runs in its own folder: the column is not used, and has nothing to search
                if (!ownFolder) {
                    openProjectSearch();
                }
                return;
            case "launch":
                launch();
                return;
            case "resume-step":
                openResumeStep();
                return;
            case "back":
                leaveStep("project");
                return;
            case "cycle-model":
                globalStore.set(launcherModelAtom, nextLaunchModel(modelPick, basis));
                return;
            case "pick-model":
                pickLaunchModel(MODEL_CHOICES[action.index].id);
                return;
            case "dismiss-inner":
                // the inner thing takes this Escape; ModalShell's would close the dialog
                e.stopPropagation();
                if (action.what === "flags") {
                    globalStore.set(launcherFlagMenuAtom, false);
                } else if (action.what === "branches") {
                    globalStore.set(launcherBranchListAtom, false);
                } else if (action.what === "model") {
                    globalStore.set(launcherModelMenuAtom, false);
                } else if (action.what === "filter") {
                    closeProjectSearch();
                }
                return;
            case "close":
                // the dialog's own close; ModalShell's listener would only do it again
                e.stopPropagation();
                close();
                return;
        }
    };

    const projectFocused = zone === "project";
    const toolsFocused = zone === "tools";
    const agentRows = startList.filter((r) => r.kind === "agent");
    const agentRow = agentRows.find((r) => r.id === runtime) ?? agentRows[0];
    const altKey = (key: string) => (key ? formatChordString(`Alt:${key}`) : "");
    // The words beside the button: what blocks a start, else what the launch will do (a tool's folder, a run's shape). An
    // agent has none while nothing blocks it: its account is in the model label's menu, its errors in the status line.
    const blockerText = footer.blocked || !isAgent ? `${footer.lead}${footer.strong}${footer.tail}` : "";
    // the session the resume step shows, with the messages above the card (Claude Code's) or without (the others')
    const stepOn = stepShown && resume != null;
    const messagesShown = stepOn && peeks;
    // the agent chips under the card: an agent is the pick and the step is not open (it hides them, for every agent)
    const agentsShown = isAgent && !stepOn;
    // The dialog's height springs when its shape changes: another kind or run shape, the resume step opening or closing
    const shapeKey = `${kind}:${isRun ? shape : ""}:${stepOn ? "step" : "new"}`;
    useDialogHeight(rootRef, shapeKey, open);

    const primaryButton = (
        // Enter launches from every zone, the Task box included, where Shift+Enter is the newline. While the machine is busy
        // the same button holds the agent (the status line's amber words say so). Esc, the ×, or a click outside closes,
        // keeping the draft
        <DialogButton
            variant="primary"
            hint={formatChordString("Enter")}
            data-launcher-primary={holds ? "hold" : "start"}
            title={
                isTool || isCouncil
                    ? formatChordString("Enter")
                    : `${formatChordString("Enter")} (${formatChordString("Shift:Enter")} is a new line in the Task box)`
            }
            disabled={primaryDisabled}
            onClick={launch}
            className="shrink-0 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-300"
        >
            {isRun
                ? startLabel(when, primaryLabel(kind, runtime, resume != null, tool?.name))
                : primaryLabel(kind, runtime, resume != null, tool?.name)}
        </DialogButton>
    );
    // the resume step's way back for the pointer; the keyboard has Alt+← from anywhere in the dialog (← from the sessions),
    // so it is no Tab stop
    const backButton = stepOn ? (
        <button
            type="button"
            tabIndex={-1}
            data-launcher-back
            title={`Back to a new session (${formatChordString("Alt:ArrowLeft")}, or ← from the sessions)`}
            onClick={() => leaveStep("project")}
            className="flex h-8 shrink-0 cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-[7px] px-2 text-[12.5px] text-secondary hover:bg-surface-hover hover:text-primary"
        >
            <ChevronLeft size={14} strokeWidth={2.2} className="-ml-0.5" />
            Back
        </button>
    ) : undefined;
    const accountName = claudeLaunch ? launchAccountName(launchAccount, claudeIdentity) : "";
    // the model label beside Launch, with the Account row in its menu. The pick is for this launch only.
    const modelPicker = claudeLaunch ? (
        <LaunchModelPicker
            current={modelPick}
            effort={effortPick}
            session={resume != null ? resume.model : undefined}
            chord={altKey("m")}
            open={modelMenuShown}
            accounts={{
                choices: accountChoices,
                current: launchAccount,
                active: activeAccount,
                projectOwn: usualAccount !== activeAccount ? usualAccount : null,
                label: accountName,
                onPick: (pick) => globalStore.set(launcherAccountAtom, pick),
            }}
        />
    ) : undefined;
    // each kind's card is the same LauncherCard in the same place; an agent's draws it itself (it holds the Task box's state)
    const cardKey = isAgent && runtimeShowsTask(runtime) ? "agent" : isAgent ? "terminal" : kind;
    const card = isAgent ? (
        <AgentFields
            runtime={runtime}
            currentBranch={currentBranch}
            branches={branches}
            resume={resume}
            compact={messagesShown}
            home={atHome}
            filesRoot={atHome ? "" : projectPath}
            projectName={atHome ? "" : (project?.name ?? "")}
            taskRef={taskRef}
            status={status}
            blocker={blockerText || undefined}
            picker={modelPicker}
            back={backButton}
            primary={primaryButton}
        />
    ) : isRun ? (
        <LauncherCard
            status={status}
            tools={shape === "orchestrator" ? <RunStartSwitch /> : undefined}
            blocker={blockerText || undefined}
            primary={primaryButton}
        >
            <RunCardBody projectPath={projectPath} goalRef={goalRef} planRef={planRef} />
        </LauncherCard>
    ) : isTool ? (
        <LauncherCard status={status} blocker={blockerText || undefined} primary={primaryButton}>
            <ToolCardBody
                tools={toolList}
                error={toolsError}
                tool={tool}
                atHome={toolAtHome}
                focused={toolsFocused}
                listRef={toolListRef}
                onFocus={() => setZone("tools")}
                onBlur={() => setZone(null)}
                onPick={pickLauncherTool}
                onAll={openToolLibrary}
            />
        </LauncherCard>
    ) : (
        <LauncherCard status={status} blocker={blockerText || undefined} primary={primaryButton}>
            <div
                data-launcher-council-note
                className="min-h-[120px] shrink-0 grow px-4 py-3.5 text-[13px] leading-normal text-muted"
            >
                Setup opens in the Agent surface: write what to review or brainstorm, then Start council. Setup shows
                what it will cost, from your last councils.
            </div>
        </LauncherCard>
    );

    return (
        <ModalShell
            open={open}
            onClose={close}
            onSubmit={launch}
            className="flex max-h-[86vh] w-[min(780px,93vw)] flex-col"
            christmasLights
        >
            {open ? (
                // tabIndex -1: a click on blank space (or on a button, in WebKit) focuses the nearest focusable
                // ancestor; that must be this root, under onKeyDown, not ModalShell's panel above it
                <div
                    ref={rootRef}
                    data-launcher
                    tabIndex={-1}
                    onKeyDown={onKeyDown}
                    className="flex min-h-0 flex-1 flex-col outline-none"
                >
                    {/* the title row runs over both columns, so × keeps the dialog's corner */}
                    <div className="flex shrink-0 items-center gap-0.5 pb-2.5 pl-3 pr-2.5 pt-3">
                        {stepOn ? (
                            // the step hides the agent chips and the projects: what they hold stays in view, and a click
                            // goes back to a new session to change it
                            <>
                                <h2 className="sr-only">{launcherTitle(kind)}</h2>
                                <div data-launcher-crumbs className="flex min-w-0 items-center gap-0.5">
                                    <button
                                        type="button"
                                        tabIndex={-1}
                                        data-launcher-crumb="start"
                                        title="Change the agent: back to a new session"
                                        onClick={() => leaveStep("task")}
                                        className={CRUMB}
                                    >
                                        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                                            <StartMark id={selectedRow} />
                                        </span>
                                        {agentRow?.name ?? runtime}
                                    </button>
                                    <ChevronRight size={12} strokeWidth={2} className="shrink-0 text-ink-faint" />
                                    <button
                                        type="button"
                                        tabIndex={-1}
                                        data-launcher-crumb="project"
                                        title={`${project?.name ?? ""}\n${where?.path ?? ""}\nChange the project (←)`.trim()}
                                        onClick={() => leaveStep("project")}
                                        className={cn(CRUMB, "min-w-0 shrink")}
                                    >
                                        <span className="truncate">{project?.label || project?.name || ""}</span>
                                    </button>
                                </div>
                            </>
                        ) : (
                            <h2 className="m-0 ml-1 shrink-0 whitespace-nowrap text-[15px] font-semibold text-primary">
                                {launcherTitle(kind)}
                            </h2>
                        )}
                        {/* the step needs the room for its crumbs; Back brings the line again */}
                        {restored && !stepOn ? (
                            <span
                                data-launcher-restored
                                className="flex shrink-0 items-center whitespace-nowrap pl-1.5 text-[12px] text-muted"
                            >
                                draft restored
                                <button
                                    type="button"
                                    tabIndex={-1}
                                    onClick={clearLauncherDraft}
                                    className="ml-0.5 h-6 cursor-pointer rounded-[7px] px-1.5 text-[12px] font-semibold text-secondary hover:bg-surface-hover hover:text-primary"
                                >
                                    Clear
                                </button>
                            </span>
                        ) : null}
                        <div className="flex-1" />
                        {/* the account's name, when this launch is not on the one it would use anyway */}
                        {claudeLaunch && launchAccount !== usualAccount && accountName !== "" ? (
                            <span
                                data-launcher-footer="account"
                                title={`Claude account: ${accountName}`}
                                className="min-w-0 max-w-[200px] shrink-[3] truncate pr-1 text-[12px] text-muted"
                            >
                                {accountName}
                            </span>
                        ) : null}
                        <button
                            type="button"
                            tabIndex={-1}
                            aria-label="Close"
                            title="Close (Esc)"
                            onClick={close}
                            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-ink-mid hover:bg-surface-hover hover:text-primary"
                        >
                            <X size={15} strokeWidth={2} />
                        </button>
                    </div>
                    <div className="flex min-h-0 flex-1">
                        {/* the left column: the card, and under it the agents and the routes. Focus in the card's
                        text or a goal marks the zone "task", where Enter launches */}
                        <div
                            onFocus={(e) => {
                                const target: EventTarget = e.target;
                                if (inTaskBox(target) || target === goalRef.current) {
                                    setZone("task");
                                }
                            }}
                            onBlur={(e) => {
                                const target: EventTarget = e.target;
                                if (inTaskBox(target) || target === goalRef.current) {
                                    setZone(null);
                                }
                            }}
                            className="flex min-h-0 min-w-0 flex-1 flex-col"
                        >
                            {/* Claude Code's picked session read above the card, like a chat; it takes the room the card leaves */}
                            {messagesShown && resume != null ? (
                                <motion.div
                                    key="peek"
                                    variants={viewFade}
                                    initial="initial"
                                    animate="animate"
                                    className="flex min-h-0 min-w-0 flex-1 flex-col"
                                >
                                    <LauncherPeekPane
                                        session={resume}
                                        peek={
                                            peek?.id === resume.id
                                                ? peek.state
                                                : { status: "loading", since: Date.now() }
                                        }
                                        fetchOlder={(s, cursor) => readPeekPage(s, PEEK_OLDER_COUNT, cursor)}
                                    />
                                </motion.div>
                            ) : null}
                            {/* the card: another kind fades in; the agent's stays put while the resume step opens and closes,
                            so its text keeps its caret and draft */}
                            <motion.div
                                key={cardKey}
                                variants={viewFade}
                                initial="initial"
                                animate="animate"
                                className={cn("flex min-w-0 flex-col", messagesShown ? "flex-none" : "min-h-0 flex-1")}
                            >
                                {card}
                            </motion.div>
                            {/* a run's rows under the card scroll in the room the card leaves */}
                            {isRun ? (
                                <div className="min-h-0 shrink overflow-y-auto">
                                    <RunRows projectPath={projectPath} channelId={pickedOid} />
                                </div>
                            ) : null}
                            {/* the resume step draws no agent chips, as the boards draw it: its title row names the agent, and
                            Alt+1–9 still pick one. They come back with Back. */}
                            {agentsShown ? (
                                <AgentRow rows={agentRows} runtime={runtime} isAgent={isAgent} onPick={pickRow} />
                            ) : null}
                            <RouteRow
                                rows={startList}
                                isAgent={isAgent}
                                agentsAbove={agentsShown}
                                selected={selectedRow}
                                agent={agentRow}
                                resume={{
                                    offered: resumeOffered,
                                    shown: stepShown,
                                    project: project?.label || project?.name || "",
                                    onOpen: openResumeStep,
                                }}
                                onPick={pickRow}
                            />
                        </div>
                        {/* the right column: the projects, or in the resume step the agent's sessions in their place */}
                        <div className="flex min-h-0 w-[226px] flex-none flex-col">
                            {stepOn ? (
                                <motion.div
                                    key="step"
                                    variants={viewFade}
                                    initial="initial"
                                    animate="animate"
                                    data-launcher-step="resume"
                                    data-launcher-column="third"
                                    className="flex min-h-0 flex-1 flex-col px-2 pb-3"
                                >
                                    <ResumeList
                                        choices={choices}
                                        scopeKey={scopeKey}
                                        pickedId={resume?.id ?? null}
                                        onBack={() => leaveStep("project")}
                                        searchable={sessionSearchOn}
                                        answer={sessionAnswer}
                                    />
                                </motion.div>
                            ) : (
                                <motion.div
                                    key="projects"
                                    variants={viewFade}
                                    initial="initial"
                                    animate="animate"
                                    className="flex min-h-0 flex-1 flex-col"
                                >
                                    <LauncherProjects
                                        shown={shownProjects}
                                        more={moreProjects}
                                        pickKey={pickKey}
                                        atHome={atHome}
                                        homeShown={picks.includes(HOME_PICK)}
                                        noFolder={noFolder}
                                        live={live}
                                        focused={projectFocused}
                                        total={candidates.length}
                                        matching={visible.length}
                                        filter={filter}
                                        searching={projectSearch}
                                        ownFolderTool={ownFolder ? (tool?.name ?? "") : null}
                                        listRef={projectRef}
                                        onPick={pickProject}
                                        onFocus={() => setZone("project")}
                                        onLeave={() => {
                                            // a list narrowed by a query you can no longer see reads as projects gone missing
                                            setZone(null);
                                            setFilter("");
                                            setProjectSearch(false);
                                        }}
                                        onFilter={applyFilter}
                                        onOpenSearch={openProjectSearch}
                                        onCloseSearch={closeProjectSearch}
                                        onRegister={register}
                                    />
                                </motion.div>
                            )}
                        </div>
                    </div>
                </div>
            ) : null}
        </ModalShell>
    );
}

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The agent's header, one row (docs/superpowers/specs/2026-12-17-agent-header-compact-design.md): state dot, lead icon,
// name and the ⋯ menu at the left; at the right what asks for the person (review, Verify, servers, Ship, On phone, Pair,
// ✓ Close), then `state · model · context` as one grey text, the view switch and the Split, Float and Fullscreen buttons
// the person turned on. With one agent on screen it is drawn into the window's top bar (agentsurface.tsx portals it into
// the bar's slot); in a split the active agent's cell has it as the cell's own 36px row, with the Layout button and an ×
// that takes the cell out of the split. Its ⋯ menu is headerMenu's rows (agentheadermenu.ts): this file gives them icons
// and clicks. The real Claude Code TUI has no chrome of its own, so this keeps name/status/model/context + the menu visible.

import { queuedJobFor } from "@/app/cockpit/jobqueue";
import { QueuedJobTag } from "@/app/cockpit/jobqueuechip";
import { jobQueueAtom } from "@/app/cockpit/jobqueuestore";
import { pushToast } from "@/app/cockpit/notificationstore";
import { noteOpenRead, openProbeActive } from "@/app/cockpit/openprobe";
import { useSettle } from "@/app/element/motionhooks";
import { MOTION } from "@/app/element/motiontokens";
import { TextSwap } from "@/app/element/textswap";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { attachAgent, createIdea, effortDetailAtom, loadEffortDetail } from "@/app/view/jarvis/effortstore";
import { InitiativePicker } from "@/app/view/jarvis/initiativepicker";
import { openTarget } from "@/app/view/jarvis/openref";
import { chunkRef } from "@/app/view/jarvis/trackeredit";
import { redrawTerminal } from "@/app/view/term/termwrap";
import { formatChordString } from "@/util/keysym";
import { isMacOS } from "@/util/platformutil";
import { cn, fireAndForget } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import {
    ArrowUpFromLine,
    Check,
    ChevronLeft,
    CircleStop,
    Columns2,
    CornerLeftUp,
    Diamond,
    Ellipsis,
    EyeOff,
    FileCheck,
    GitCommitHorizontal,
    GitFork,
    GripVertical,
    LayoutPanelLeft,
    LightbulbOff,
    Maximize2,
    Minimize2,
    PanelRight,
    PictureInPicture2,
    Plus,
    RotateCw,
    ShieldAlert,
    Smartphone,
    Trash2,
    Workflow,
    Wrench,
    X,
} from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { boardCellRef } from "../boards/boardcell";
import {
    closeAgentChord,
    confirmCloseAgents,
    confirmCloseSession,
    confirmDeleteAgent,
    interruptAgent,
} from "./agentactions";
import { centerModeAtom, pairSelAtom, showTerminal } from "./agentcenter";
import { getProcExitAtom } from "./agentcontrollerstore";
import { beginAgentDrag, endAgentDrag } from "./agentdragstore";
import { pruneMissing } from "./agentgrid";
import { headerMenu, type HeaderMenuAction, type HeaderMenuEntry, type HeaderMenuFacts } from "./agentheadermenu";
import { contextLevel, contextTokens } from "./agentrailmodel";
import { openRailInitiative, railShownAtom } from "./agentrailstore";
import { railShows } from "./agentrailtabs";
import type { AgentsViewModel } from "./agents";
import { askingLabel, askSentKey, formatTokens, projectOf, type AgentVM } from "./agentsviewmodel";
import { setAgentView, type AgentView } from "./agentview";
import { backgroundActivity, launchedServers, shownState, type ShownState } from "./bgactivity";
import { brainstormTabDot } from "./brainstormband";
import { procExited, switchListsBrainstorm, waitsOnUser } from "./brainstormmodel";
import { brainstormTalks, showBrainstorm } from "./brainstormroute";
import { closeBrainstorm } from "./brainstormsend";
import { brainstormAtom, brainstormBandAtom, shownBrainstormFile } from "./brainstormstore";
import { isUnseen } from "./canvasmodel";
import { canvasStateAtom } from "./canvasstore";
import { canForkInChat } from "./chatfork";
import { forkFromChat } from "./chatforkaction";
import { cellView, cellViewOptions, chatCapable, type CellView } from "./chatmode";
import { selectCellView, useChatMode } from "./chatmodestore";
import { ASLEEP_VIEW_TITLE } from "./chatswitch";
import { canDrive } from "./consumers";
import { DOC_REVIEW_HEADERS, docReviewAtom, parseDocReview } from "./docreview";
import { docReviewStateAtom, openReview } from "./docreviewstore";
import { DONE_TITLE, doneSuggestion, ORIGIN_DONE_TITLE, startedRunLanded } from "./donesuggest";
import { fallAsleepLabel, useFallingAsleep } from "./fallasleepstore";
import { isFinalStageId } from "./finalstage";
import { floatModeAtom, toggleFloat } from "./floatstore";
import { GridLayoutButton } from "./gridlayoutmenu";
import { gridSizesAtom, sizesOf } from "./gridsash";
import {
    agentGridAtom,
    currentGrid,
    eligibleIds,
    gridProjects,
    openInSplit,
    projectGridsAtom,
    removeFromGrid,
} from "./gridstore";
import { canHandToPhone, isHandedOver } from "./handtophone";
import { inHeader } from "./headerbuttons";
import { headerButtonsAtom } from "./headerbuttonsstore";
import {
    foldsIntoMore,
    freshHeaderFit,
    headerMetaText,
    headerState,
    headerSteps,
    nameLack,
    nextHeaderFit,
    runLink,
    runMenuSections,
    type HeaderFit,
} from "./headermodel";
import { initiativeLinkPickerAtom } from "./initiativepopover";
import { chipCount, linkChunk } from "./initiativepopovermodel";
import { KeyTip } from "./keytip";
import { openLauncher } from "./launcherstore";
import { rosterSeededAtom } from "./liveagents";
import { liveTokensAtom } from "./livetokensstore";
import { machineServersReadingAtom } from "./machineserversstore";
import { PairHeaderControls } from "./pairjudgemenu";
import { canPair, pausedStateText, waitingOnJudge } from "./pairmodel";
import { pairOnScreen } from "./pairopen";
import { usePairOf } from "./pairstore";
import { planEditChunks } from "./planreviewmodel";
import { useInitiativeReread, usePlanReview } from "./planreviewstore";
import { useProjectLabel } from "./projectsstore";
import { railVisibleAtom, terminalFullscreenAtom } from "./railstore";
import { VerifyChip } from "./railverify";
import { remoteStatusAtom, toggleHandToPhone } from "./remotestore";
import { agentProject, isEndedWorkerId, leadAgentOf } from "./runlineage";
import { closeFinishedRunsLabel, finishedRun, finishedRunsToClose, startedRunsShown } from "./runorigin";
import { hiddenRunIdsAtom, hideStartedRuns, openRunOrigin, useRunOrigin, useRunsStartedBy } from "./runoriginstore";
import { runQueueAtom } from "./runqueuestore";
import { runtimeMeta } from "./runtimemeta";
import { safeguardNote } from "./safeguardmark";
import { canDeleteAgent, CLOSE_AGENT_LABEL } from "./sessiondelete";
import { canShip, shipOffer } from "./shipmodel";
import { loadShipGit, shipAgent, shipGitAtom } from "./shipstore";
import { splitMenuState } from "./splitmenu";
import { ServerMark, StatusDot } from "./statusdot";
import { backgroundTasksAtomFor } from "./subagentsstore";
import { openToolPicker } from "./toolsstore";
import { runningBackgroundTasks } from "./transcriptprojection";
import { unreadAgentsAtom } from "./unreadagentsstore";
import { ViewSwitch, type ViewOption } from "./viewswitch";
import { useWaking } from "./wakingstore";

export const STATE_COLOR: Record<ShownState, string> = {
    asking: "var(--color-warning)",
    working: "var(--color-working)",
    waiting: "var(--color-working)",
    idle: "var(--color-muted)",
};
export const STATE_LABEL: Record<ShownState, string> = {
    asking: "asking",
    working: "working",
    waiting: "waiting",
    idle: "idle",
};

// header context chip color by context level (mirrors the rail gauge, as text not fill)
export const CTX_TEXT: Record<"ok" | "warn" | "hot", string> = {
    ok: "text-accent",
    warn: "text-warning",
    hot: "text-error",
};

// shared compact icon-button: a bare icon that takes a fill on hover. The border stays transparent so a button that
// turns on (ICON_BTN_ON) keeps its size.
export const ICON_BTN =
    "flex cursor-pointer items-center justify-center rounded-[6px] border border-transparent p-[5px] text-muted hover:bg-surface-hover hover:text-primary";
// an icon-button that is on (split shown, fullscreen, pinned)
export const ICON_BTN_ON = "border-accent/50 bg-accentbg text-accent hover:bg-accentbg hover:text-accent";

// The row's own buttons (boards Head and Cell): 26px icon buttons on a 6px radius, and 26px text buttons with a thin
// coloured border on a 7px one. Sizes in px, colours from the @theme tokens.
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const HEAD_ICON_BTN = cn(
    "flex h-[26px] w-[26px] flex-none cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent p-0 text-muted hover:bg-surface-hover hover:text-primary",
    FOCUS
);
const HEAD_ICON_BTN_ON = "bg-accentbg text-accent hover:bg-accentbg hover:text-accent";
const HEAD_TEXT_BTN = cn(
    "relative flex h-[26px] flex-none cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-[7px] border bg-transparent px-[9px] text-[12px] font-semibold disabled:cursor-default disabled:opacity-40",
    FOCUS
);
// the context's colour: grey until it warns (contextLevel)
const CTX_HEAD: Record<"ok" | "warn" | "hot", string> = { ok: "", warn: "text-warning", hot: "text-error" };
// the state word's colour: only asking and a failed start keep theirs
const STATE_TONE = { muted: "", asking: "text-warning", error: "text-error" } as const;

// the view control's options as words: "chat, terminal or canvas"
function listViews(views: CellView[], join: "and" | "or"): string {
    const words = views.map((v) => v.toLowerCase());
    return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${join} ${words.at(-1)}`;
}

// useRunLineage reads what the header says about an agent a run spawned: a lead's run, a worker's task and
// lead, or a stage session's run and lead.
function useRunLineage(model: AgentsViewModel, agent: AgentVM) {
    const lineage = useAtomValue(model.lineageAtom);
    const agents = useAtomValue(model.agentsAtom);
    const role = lineage.roles[agent.id];
    if (role == null) {
        return null;
    }
    if (role.kind === "lead") {
        return { kind: "lead" as const, runId: role.runId };
    }
    const run = lineage.runs[role.leadRunId];
    const lead = leadAgentOf(lineage, agents, role.leadRunId);
    if (role.kind === "stage") {
        return { kind: "stage" as const, run, lead };
    }
    const task = run?.dag?.tasks?.find((t) => t.id === role.taskId);
    return {
        kind: "worker" as const,
        run,
        task,
        lead,
    };
}

// what a menu row's click reads besides its action: the finished runs the run submenu closes and hides
type MenuExtra = { closing: ReturnType<typeof finishedRunsToClose<AgentVM>>; closeLabel: string; hideable: string[] };

// no run to read: a session that is no run's own
const NO_RUN = atom<Run | undefined>(undefined);

// What the run row of the ⋯ menu is built from (headermodel.runLink): a worker's or stage session's way back to its lead,
// a lead's (or a Quick run's agent's) own run, or the runs a session started with `wsh runs start`. A cancelled run is
// neither counted nor listed (startedRunsShown), nor one the person hid. Read on every draw, like every hook here; the
// menu's rows are built from it when it opens.
function useRunFacts(model: AgentsViewModel, agent: AgentVM, lineage: ReturnType<typeof useRunLineage>) {
    const hiddenRuns = useAtomValue(hiddenRunIdsAtom);
    const allStarted = useRunsStartedBy(agent);
    const started = startedRunsShown(allStarted.filter((r) => !hiddenRuns.has(r.oid)));
    // a worker's or stage session's way back is its lead
    const back = lineage?.kind === "worker" || lineage?.kind === "stage" ? lineage : null;
    // a lead's run, or a Quick run's agent's: a worker's or stage session's run is its task's, not its own
    const ownRunId = back != null ? null : lineage?.kind === "lead" ? lineage.runId : agent.runId || null;
    const ownRun = useAtomValue(ownRunId ? WOS.getWaveObjectAtom<Run>(WOS.makeORef("run", ownRunId)) : NO_RUN);
    const origin = useRunOrigin(model, ownRun);
    const link = runLink({
        lineage: back != null ? { kind: back.kind, leadName: back.lead?.name, runTitle: back.run?.title } : null,
        ownRunId,
        started,
    });
    return { allStarted, started, back, ownRunId, ownRun, origin, link };
}

// The link picker, hung from the ⋯ button (the menu's row and the `i` key open it): a pick writes the tab's
// session:effort, and attaches the agent to the initiative's active chunk (else its highest-ranked pending one, never one
// saved for later) so the chunk reads as its work; a new initiative made from the session is an idea with no chunk, so
// nothing is attached.
function InitiativeLinkPicker({
    agent,
    project,
    anchor,
}: {
    agent: AgentVM;
    project: string;
    anchor: HTMLButtonElement | null;
}) {
    const open = useAtomValue(initiativeLinkPickerAtom) === agent.id;
    const setOpen = (v: boolean) => globalStore.set(initiativeLinkPickerAtom, v ? agent.id : null);
    // a picker left open when its header goes (Chat ↔ Terminal, another agent picked) does not reopen later
    useEffect(
        () => () => {
            if (globalStore.get(initiativeLinkPickerAtom) === agent.id) {
                globalStore.set(initiativeLinkPickerAtom, null);
            }
        },
        [agent.id]
    );
    const link = (pick: string) => {
        setOpen(false);
        fireAndForget(async () => {
            try {
                const oref = pick === "new" ? await createIdea(agent.name) : pick;
                await RpcApi.SetMetaCommand(TabRpcClient, {
                    oref: WOS.makeORef("tab", agent.id),
                    meta: { "session:effort": oref },
                });
                if (pick === "new") {
                    return;
                }
                await loadEffortDetail(oref, Number.MAX_SAFE_INTEGER);
                const chunks = globalStore.get(effortDetailAtom).get(oref)?.chunks ?? [];
                // the chunk the initiative goes on with: the active one, else the highest-ranked pending one of the
                // plan (a chunk saved for later is never the one picked, whatever its level)
                const chunk = linkChunk(chunks);
                if (chunk != null) {
                    await attachAgent(oref, chunkRef(planEditChunks(chunks), chunk.label), agent.id);
                }
            } catch (e) {
                pushToast({
                    title: `Couldn't link ${agent.name} to an initiative`,
                    message: e instanceof Error ? e.message : String(e),
                    level: "error",
                });
            }
        });
    };
    return (
        <InitiativePicker
            open={open}
            anchor={anchor}
            project={project}
            onPick={link}
            onClose={() => {
                setOpen(false);
                // the focus goes back to the ⋯ button the picker hung from
                anchor?.focus({ preventScroll: true });
            }}
        />
    );
}

// "N TO REVIEW": the initiative holds chunks that wait for a decision, and this opens the rail's Initiative tab on them
// (Plan to review, unfolded and in view). Short of room it is its number, the words in its label.
function PlanReviewChip({ agent, words }: { agent: AgentVM; words: boolean }) {
    // the header is what is on screen when the agent stops with a plan, so it reads the initiative again too (the
    // rail's own read is the same one in flight, see planreviewstore.ts)
    useInitiativeReread(agent.effortId, agent.state, false);
    const { proposed } = usePlanReview(agent.effortId);
    if (proposed === 0) {
        return null;
    }
    return (
        <button
            type="button"
            data-plan-review-chip
            data-header-item="plan"
            aria-label={`${proposed} to review`}
            onClick={() => openRailInitiative(agent.id, "plan")}
            title="Review the proposed plan on the Initiative tab"
            className={cn(HEAD_TEXT_BTN, "border-warning/40 tabular-nums text-warning hover:border-warning")}
        >
            {words ? `${proposed} to review` : proposed}
        </button>
    );
}

// `cell`: the header sits in its agent's cell of a split, as that cell's bar (agentsurface.tsx), not in the window's top
// bar: one 36px row, the drag handle that rearranges the cell, Split, Float and Fullscreen folded into the ⋯ menu, the
// Layout button, and an x that takes the cell out of the grid (the agent keeps running; Close is in ⋯)
export function AgentHeader({
    model,
    agent,
    cell,
}: {
    model: AgentsViewModel;
    agent: AgentVM;
    cell?: { onRemove: () => void };
}) {
    const inCell = cell != null;
    const railVisible = useAtomValue(railVisibleAtom);
    // the rail's Overview opens on this agent's context and model, so the header leaves them to it
    const railHasModel = useAtomValue(
        useMemo(
            () => atom((get) => railShows(get(railShownAtom), get(railVisibleAtom), agent.id, "overview")),
            [agent.id]
        )
    );
    const fullscreen = useAtomValue(terminalFullscreenAtom);
    const floating = useAtomValue(floatModeAtom);
    const brainstorm = useAtomValue(brainstormAtom(agent.id));
    const brainstormBand = useAtomValue(brainstormBandAtom(agent.id));
    // an agent with a brainstorm never shows its canvas: the brainstorm pane opens its boards, and takes the canvas's slot
    const canvas = useAtomValue(canvasStateAtom(agent.id));
    const hasCanvas = canvas != null && brainstorm == null;
    // the roster overlay already turned a question the file asks into state "asking"
    const brainstormFile = shownBrainstormFile(brainstorm);
    const brainstormAsking = brainstormFile != null && waitsOnUser(brainstormFile) && agent.state === "asking";
    const lineage = useRunLineage(model, agent);
    const project = agentProject(useAtomValue(model.lineageAtom), useAtomValue(model.agentsAtom), agent);
    const projectShown = useProjectLabel(project);
    const name =
        lineage?.kind === "worker" && lineage.task
            ? `${lineage.task.id} · ${lineage.task.label || lineage.task.id}`
            : agent.name;
    const rt = runtimeMeta(agent.agent);
    const blockId = agent.blockId;
    // a done task's worker reads as what its task came to, not as an idle session
    const ended = isEndedWorkerId(agent.id);
    // the final stage's own id is no session: it has no runtime, and its pane says its state
    const stage = isFinalStageId(agent.id);
    const landed = lineage?.kind === "worker" && lineage.task?.merged === true;
    // a plain session can be linked to an initiative from here; a run's worker has its task
    const canLink = agent.blockId != null && !ended && !stage && lineage?.kind !== "worker";
    const linkable = canLink && agent.effortId == null;
    // the initiative's title and progress, the menu's row
    const effortOref = "effort:" + agent.effortId;
    // only this initiative's detail: the map holds every initiative's, and a change to another draws no header
    const effort = useAtomValue(useMemo(() => atom((get) => get(effortDetailAtom).get(effortOref)), [effortOref]));
    useEffect(() => {
        if (agent.effortId == null) {
            return;
        }
        // the title is decoration: a failed load leaves the row's plain word, which still opens the initiative
        loadEffortDetail(effortOref).catch(() => {});
    }, [agent.effortId, effortOref]);
    const runFacts = useRunFacts(model, agent, lineage);
    // the pair this agent is in, as the working agent or as a judge (read on every draw, like every hook here); the pair
    // controls are for a live claude or pi agent
    const paired = usePairOf(agent.id);
    const pairable = canPair(agent) && !ended && !stage;
    // its pair's conversation stands in the place of its view: the view control chooses none, and choosing one goes back
    const center = useAtomValue(centerModeAtom);
    const pairSel = useAtomValue(pairSelAtom);
    const pairHere = paired != null && pairOnScreen(center, pairSel, paired.pair.id);
    // a judge owes an answer to the working agent's newest message: with nothing of its own running, it waits on the judge
    const waitingJudge = paired?.role === "worker" && waitingOnJudge(paired.pair);
    // its pair is stopped: nothing is waited on, and the row says the pair is paused and why (the pause card's head words)
    const pausedPair = paired?.role === "worker" ? pausedStateText(paired.pair) : null;
    // its turn ended but background work it started still runs: working, or waiting when that work only watches
    const bgTasks = useAtomValue(backgroundTasksAtomFor(agent.id));
    const machineServers = useAtomValue(machineServersReadingAtom).servers;
    // a controller that refused to start reads as failed, never as still booting; it started nothing, so no background
    // work can make it read otherwise
    const failed = !ended && agent.startError != null;
    const shown = failed ? "idle" : shownState(agent.state, backgroundActivity(bgTasks, machineServers));
    // the dev servers it left listening, which do not count as work: a green server glyph and their ports
    const servers = ended ? [] : launchedServers(bgTasks, machineServers);
    const asking = agent.state === "asking";
    const state = headerState({
        ended,
        landed,
        failed,
        startError: agent.startError,
        resuming: agent.resuming === true,
        asleep: agent.sleeping != null,
        waitingJudge,
        pausedPair,
        shown,
        liveText: asking ? askingLabel(agent) : STATE_LABEL[shown],
        asking,
    });
    // a working agent whose heavy command waits its turn in the job queue reads as its place there, not as working
    const queuedJob = queuedJobFor(useAtomValue(jobQueueAtom), blockId);
    const queued = !ended && agent.state === "working" ? queuedJob : null;
    // m4: one-shot settle on the state word when the focused agent reaches idle
    const settling = useSettle(!ended && !failed && shown === "idle");
    const review = parseDocReview(agent.ask);
    const dialogOpen = useAtomValue(docReviewAtom) != null;
    const docReview = useAtomValue(docReviewStateAtom(agent.id));
    const sent = useAtomValue(model.sentIdsAtom).has(askSentKey(agent) ?? "");
    // a Doc review switches in the view switch; the amber button opens a Spec or Plan review's dialog
    const showDialogButton = review != null && review.kind !== "doc" && !dialogOpen;
    const view: AgentView =
        docReview?.mode === "review"
            ? "review"
            : brainstorm?.mode === "brainstorm"
              ? "brainstorm"
              : hasCanvas && canvas.mode === "canvas"
                ? "canvas"
                : "terminal";
    // the Brainstorm option's dot: amber while the agent asks, else the accent while a board is new since it was last opened
    const brainstormDot = brainstormTabDot(brainstormBand?.newCount ?? 0, brainstormAsking, view === "brainstorm");
    // Brainstorm is in the switch only while the center shows it, or in fullscreen, which draws no rail: the rail's Brainstorm
    // tab, with its own dot, names it the rest of the time (switchListsBrainstorm)
    const procExit = useAtomValue(getProcExitAtom(blockId ?? ""));
    const brainstormOption =
        brainstorm != null &&
        switchListsBrainstorm(
            brainstormFile,
            brainstorm,
            procExited(procExit, agent.sleeping),
            view === "brainstorm",
            fullscreen
        );
    // the bare key that goes back to the terminal from the first view the agent has to swap to
    const swapKey = docReview != null ? "r" : brainstorm != null ? "b" : "c";
    // A Claude agent's control always shows, Chat first, awake or asleep: Chat and Terminal are the one "terminal" slot,
    // and the agent's chat mode picks which of the two shows (chatmode.ts). Asleep, its cell draws the conversation
    // whatever the stored mode (its terminal holds only the kill), so Chat is the selected option of the slot and
    // Terminal is disabled until it wakes; Chat stays usable, the way back to the conversation from a canvas, review or
    // brainstorm, and picking it leaves the stored mode alone. Every other agent's control is as before.
    const chatMode = useChatMode(agent);
    const chatShown = chatCapable(agent);
    const chatAsleep = chatShown && agent.sleeping != null;
    const shownView: CellView = chatShown ? cellView(view, chatAsleep ? "chat" : chatMode) : view;
    // a failed start has no terminal to switch to: Chat holds the Restart button
    const viewControl = !failed && (chatShown || hasCanvas || docReview != null || brainstormOption);
    const viewOptions = cellViewOptions(chatShown, hasCanvas, docReview != null, brainstormOption);

    // The grid's cells, to tell the Split button whether a split is showing. Only agents and terminals with a terminal
    // can be cells (gridstore.eligibleIds).
    const gridState = useAtomValue(agentGridAtom);
    const rosterSeeded = useAtomValue(rosterSeededAtom);
    const rosterAgents = useAtomValue(model.agentsAtom);
    const rosterTerminals = useAtomValue(model.terminalsAtom);
    const cellIds = eligibleIds([...rosterAgents, ...rosterTerminals]);
    // a split this agent is no cell of is kept aside while it shows alone (agentgrid.reconcileGrid)
    const cellCount = gridState.ids.includes(agent.id) ? gridState.ids.filter((id) => cellIds.has(id)).length : 1;
    const splitShown = cellCount > 1;
    const canSplit = blockId != null && !ended;
    // the layout menu (gridlayoutmenu.tsx), on any split: its thumbnails name the cells
    const gridsProject = useAtomValue(projectGridsAtom).project ?? "";
    const splitGrid = splitShown && !fullscreen ? pruneMissing(gridState, cellIds) : null;
    const gridSizes = sizesOf(useAtomValue(gridSizesAtom), gridsProject);
    const cellName = (id: string): string =>
        rosterAgents.find((a) => a.id === id)?.name ??
        rosterTerminals.find((t) => t.id === id)?.name ??
        boardCellRef(id)?.boardId ??
        "";

    // The row's fit (headermodel.nextHeaderFit): its width level, read from its own width, and the steps it takes as
    // the row runs out of room (words to icons, the name cut, model and context out, Verify and servers bare). It is
    // read on every draw as well as on a resize, since a longer state or token count changes the fit without changing
    // the header's width. State is set only when the fit changed, never on every draw: while a transition waits on this
    // header (an agent closing) and the roster moves meanwhile, jotai's useAtomValue hands React a new value on each
    // draw, so a set that changes nothing is not dropped: it drew the header again, which read and set again, until
    // React gave up (error 185) and the whole cockpit went blank.
    const rootRef = useRef<HTMLDivElement>(null);
    const sideRef = useRef<HTMLDivElement>(null);
    const nameRef = useRef<HTMLSpanElement>(null);
    // what the fit belongs to besides the items on the row: another agent, or a longer word or name, starts it again from
    // the full row (in the bar the width does not change, so a step taken for one row would stay for the next)
    const sigRef = useRef("");
    const [fit, setFit] = useState<HeaderFit>(() => freshHeaderFit(""));
    const fitRef = useRef(fit);
    const readFit = useCallback((sync: boolean) => {
        const el = rootRef.current;
        if (el == null) {
            return;
        }
        // a surface switch re-renders this header off screen too: its reads are timed into the switch's line
        const t0 = openProbeActive() ? performance.now() : null;
        const px = el.getBoundingClientRect().width;
        const name = nameRef.current;
        const cut = (e: HTMLElement | null) => (e == null ? 0 : Math.max(0, e.scrollWidth - e.clientWidth));
        // the items on the row, by name: one that comes or goes starts the steps again
        const items = Array.from(
            sideRef.current?.querySelectorAll<HTMLElement>("[data-header-item]") ?? [],
            (e) => e.dataset.headerItem
        ).join(",");
        const next = nextHeaderFit(fitRef.current, {
            px,
            rowCut: cut(el),
            nameCut: cut(name),
            // the name is cut down to its floor (120px), or stays whole when it is shorter than that
            nameLack: name == null ? 0 : nameLack(name.scrollWidth, name.clientWidth),
            key: `${sigRef.current}|${items}`,
        });
        if (next !== fitRef.current) {
            fitRef.current = next;
            // a resize of the box is not a React event: flush it, so no frame shows the old fit
            if (sync) {
                flushSync(() => setFit(next));
            } else {
                setFit(next);
            }
        }
        if (t0 != null) {
            noteOpenRead("header fit", performance.now() - t0);
        }
    }, []);
    const modelText = agent.model ?? "";
    useLayoutEffect(() => {
        sigRef.current = [agent.id, name, state.text, modelText].join("\n");
    });
    useLayoutEffect(() => {
        const el = rootRef.current;
        if (el == null) {
            return;
        }
        readFit(false);
        const ro = new ResizeObserver(() => readFit(true));
        ro.observe(el);
        // the side's own size changes as an item comes or goes without a draw of this header (Verify, the plan chip)
        if (sideRef.current != null) {
            ro.observe(sideRef.current);
        }
        return () => ro.disconnect();
    }, [readFit]);
    useLayoutEffect(() => readFit(false));
    const steps = headerSteps(fit);
    const words = !steps.icons;
    const width = fit.width;
    const folded = inCell || foldsIntoMore(width);
    // Split, Float and Fullscreen each sit in the header or only in the ⋯ menu (Settings → Appearance → Agent header); a
    // narrow header folds them all into the menu
    const headerButtons = useAtomValue(headerButtonsAtom);
    const splitInHeader = inHeader(headerButtons, "split", folded);
    const floatInHeader = inHeader(headerButtons, "float", folded);
    const fullscreenInHeader = inHeader(headerButtons, "fullscreen", folded);
    // Hand to phone (remote mode, pkg/remotemode): an action in ⋯; while the agent is on the phone the header says so
    // and its button takes it back
    const handable = canHandToPhone(agent, useAtomValue(model.lineageAtom).roles[agent.id]);
    // read on every draw, never behind `handable &&`: the header stays mounted while its agent changes (a pick from the
    // tree or Sidecar, a terminal, a worker, a lost block), and a hook skipped on one draw shifted every hook after it, so
    // the next draw read useFallingAsleep's timestamp as useAtomValue's state and crashed ("number … is not iterable")
    const remoteStatus = useAtomValue(remoteStatusAtom);
    const handed = handable && isHandedOver(remoteStatus, agent.id);

    // The visible way to a second cell: every other live agent and terminal of this agent's project (a split holds one
    // project's), and what to do with none (dragging a sidebar row onto the terminal works too, but nothing on screen
    // says so). Built when opened, from the grid as it is then: the Split button's menu, or the ⋯ menu's Split submenu.
    const splitMenuItems = (): ContextMenuItem[] => {
        const grid = currentGrid(model);
        const roster = [...globalStore.get(model.agentsAtom), ...globalStore.get(model.terminalsAtom)];
        const projects = gridProjects(roster);
        const mine = roster.filter((a) => projects.get(a.id) === projects.get(agent.id));
        const s = splitMenuState(
            mine.map((a) => ({ id: a.id, name: a.name, blockId: a.blockId, project: projectOf(a) })),
            grid.ids
        );
        const items: ContextMenuItem[] = [{ label: "Show beside this agent", type: "header" }];
        if (s.full) {
            items.push({ label: `The grid is full (${s.cells} of 4)`, enabled: false });
        } else if (s.targets.length === 0) {
            items.push({ label: "No other agent or terminal is running in this project", enabled: false });
        } else {
            for (const t of s.targets) {
                items.push({
                    label: t.name,
                    icon: <Columns2 size={15} />,
                    enabled: rosterSeeded,
                    click: () => {
                        if (!openInSplit(model, t.id)) {
                            model.openTerminal(t.id);
                        }
                    },
                });
            }
        }
        items.push({ type: "separator" });
        items.push({
            label: "New agent…",
            icon: <Plus size={15} />,
            click: () => openLauncher(model, "agent"),
        });
        if (s.cells > 1) {
            items.push({
                label: "Close split",
                icon: <Minimize2 size={15} />,
                click: () => {
                    // every other cell leaves the split, a board's too: it stays open, a row of its own in the tree
                    for (const id of grid.ids) {
                        if (id !== agent.id) {
                            removeFromGrid(model, id);
                        }
                    }
                },
            });
        }
        items.push({ type: "separator" });
        items.push({ label: "Or drag an agent from the sidebar onto the terminal", enabled: false });
        return items;
    };
    const openSplitMenu = (e: React.MouseEvent) => ContextMenuModel.getInstance().showContextMenu(splitMenuItems(), e);

    // Close the whole session (a tab, per launchAgent) — shared with the double-Ctrl+C handler
    const closeSession = () => confirmCloseSession(agent, model, "header");
    // a wake relaunching it: Close would kill the process it waits on, and the menu's Interrupt and Redraw type into the
    // resuming TUI, so every action is off until it is back (or the wake fails). Asleep, they are left out of the menu
    // (canDrive): there is no process to type into.
    const waking = useWaking(agent.id);
    // a Sleep under way (the call, or the compaction before it): the same buttons stay off until it sleeps
    const falling = useFallingAsleep(agent.id, agent.sleeping != null);
    const held = waking || falling != null;
    const heldTitle = waking ? "Waking…" : falling != null ? fallAsleepLabel(falling) : undefined;
    // its last turn committed, you have read it and no run it started is still going: the header offers Close with the
    // session's token total, the figure its sidebar row shows (donesuggest.ts)
    const lineageRuns = useAtomValue(model.lineageAtom).runs;
    const done = doneSuggestion(
        agent,
        useAtomValue(unreadAgentsAtom).get(agent.id) ?? 0,
        lineageRuns,
        runningBackgroundTasks(useAtomValue(backgroundTasksAtomFor(agent.id))).length,
        useAtomValue(runQueueAtom)
    );
    const sessionTokens = useAtomValue(liveTokensAtom).get(agent.id);
    // its last turn did git work and the repo still holds some of it: the header offers Ship, which hands the agent the
    // commit → pull and resolve → push prompt (shipmodel.ts). The repo is read once per turn that ends on git work.
    const ship = shipOffer(agent, useAtomValue(shipGitAtom)[agent.id]);
    const gitTurn = agent.state === "idle" && (agent.edited === true || agent.committed === true);
    useEffect(() => {
        if (gitTurn) {
            fireAndForget(() => loadShipGit(agent));
        }
        // idleSince moves at every turn's end, so each one reads again; the agent object itself changes on every roster
        // tick and is left out
    }, [agent.id, gitTurn, agent.idleSince]);

    // ---- the ⋯ menu: headerMenu's rows, with an icon and a click each ----------------------------------------------

    // a run, or the session it was started from
    const openRun = (runId: string) => fireAndForget(() => openTarget(model, { kind: "run", runId }));
    // the finished runs this session started, for the run submenu: the ones that still hold sessions, those hidden
    // included (Close), and the ones that can be hidden (Hide)
    const finishedRuns = () => {
        const closing = finishedRunsToClose(
            runFacts.allStarted,
            globalStore.get(model.lineageAtom),
            globalStore.get(model.agentsAtom),
            agent.id
        );
        // only a session's started runs can be hidden: a lead's own run and a worker's way back are not the person's to drop
        const hideable =
            runFacts.back == null && runFacts.ownRunId == null
                ? runFacts.started
                      .filter((r) => finishedRun({ status: r.status, land: r.land, landPath: r.landpath }))
                      .map((r) => r.oid)
                : [];
        return { closing, hideable };
    };

    const doAction = (a: HeaderMenuAction, extra: MenuExtra) => {
        switch (a.kind) {
            case "run":
                return openRun(a.runId);
            case "origin":
                return openRunOrigin(model, a.origin);
            case "initiative":
                // focus the agent's cell (a split's unfocused one takes the rail along), then its Initiative tab
                if (globalStore.get(model.focusIdAtom) !== agent.id) {
                    globalStore.set(model.focusIdAtom, agent.id);
                }
                return openRailInitiative(agent.id);
            case "link":
                return globalStore.set(initiativeLinkPickerAtom, agent.id);
            case "lead":
                if (runFacts.back?.lead != null) {
                    globalStore.set(model.focusIdAtom, runFacts.back.lead.id);
                }
                return;
            case "close-runs":
                return confirmCloseAgents([], "agent header (finished runs)", undefined, {
                    runs: extra.closing,
                    label: extra.closeLabel,
                });
            case "hide-runs":
                return hideStartedRuns(extra.hideable);
            case "interrupt":
                return interruptAgent(blockId);
            case "ship":
                return fireAndForget(() => shipAgent(agent, "ship"));
            case "commit":
                return fireAndForget(() => shipAgent(agent, "commit"));
            case "fork":
                return forkFromChat(model, agent);
            case "tool":
                // the header is the focused agent's, which is whose folder the picker opens a tool in
                return openToolPicker(model);
            case "fullscreen":
                return globalStore.set(terminalFullscreenAtom, !fullscreen);
            case "float":
                return fireAndForget(() => toggleFloat(model));
            case "details":
                return globalStore.set(railVisibleAtom, !railVisible);
            case "phone":
                return toggleHandToPhone(agent.id);
            case "redraw":
                // garbled text in the pane: repaint it and have the TUI draw itself again, without restarting the session
                return blockId != null ? redrawTerminal(blockId) : undefined;
            case "close-brainstorm":
                return fireAndForget(() => closeBrainstorm(agent));
            case "delete":
                return confirmDeleteAgent(agent, "header menu");
            case "close":
                return closeSession();
        }
    };

    const menuIcon = (a: HeaderMenuAction): ReactNode => {
        switch (a.kind) {
            case "run":
                return <Workflow size={15} />;
            case "origin":
            case "lead":
                return <CornerLeftUp size={15} />;
            case "initiative":
                return <Diamond size={15} />;
            case "link":
                return <Plus size={15} />;
            case "close-runs":
            case "close":
                return <X size={15} />;
            case "hide-runs":
                return <EyeOff size={15} />;
            case "interrupt":
                return <CircleStop size={15} />;
            case "ship":
                return <ArrowUpFromLine size={15} />;
            case "commit":
                return <GitCommitHorizontal size={15} />;
            case "fork":
                return <GitFork size={15} />;
            case "tool":
                return <Wrench size={15} />;
            case "fullscreen":
                return fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />;
            case "float":
                return <PictureInPicture2 size={15} />;
            case "details":
                return <PanelRight size={15} />;
            case "phone":
                return <Smartphone size={15} />;
            case "redraw":
                return <RotateCw size={15} />;
            case "close-brainstorm":
                return <LightbulbOff size={15} />;
            case "delete":
                return <Trash2 size={15} />;
        }
    };
    const SUBMENU_ICON: Record<"run" | "split" | "view" | "more", ReactNode> = {
        run: <Workflow size={15} />,
        split: <Columns2 size={15} />,
        view: <Maximize2 size={15} />,
        more: <Ellipsis size={15} />,
    };
    // the names the CDP scenarios found these rows by before the menu was a model (kept: other scenarios read them)
    const LEGACY_ATTR: Partial<Record<HeaderMenuAction["kind"], `data-${string}`>> = {
        phone: "data-more-hand-to-phone",
        float: "data-more-float",
        "close-brainstorm": "data-more-close-brainstorm",
        delete: "data-more-delete-agent",
    };

    // the model's entries as the context menu's items; `section` is the run submenu's heading a row sits under
    const menuItems = (entries: HeaderMenuEntry[], extra: MenuExtra): ContextMenuItem[] => {
        const out: ContextMenuItem[] = [];
        let section = "";
        for (const e of entries) {
            if (e.type === "head") {
                section = e.label;
                out.push({ label: e.label, type: "header" });
            } else if (e.type === "separator") {
                out.push({ type: "separator" });
            } else if (e.type === "row") {
                const a = e.action;
                const attrs: Record<`data-${string}`, string> = {};
                if (a != null) {
                    attrs["data-header-menu"] = a.kind;
                    const legacy = LEGACY_ATTR[a.kind];
                    if (legacy != null) {
                        attrs[legacy] = "";
                    }
                    if ((a.kind === "run" || a.kind === "origin") && section !== "") {
                        attrs["data-run-menu-row"] = section;
                    }
                    if (a.kind === "close-runs") {
                        attrs["data-run-menu-close"] = "finished";
                    }
                }
                out.push({
                    label: e.label,
                    sublabel: e.meta,
                    accel: e.accel,
                    title: e.title,
                    enabled: e.enabled,
                    danger: e.danger,
                    icon: a != null ? menuIcon(a) : undefined,
                    attrs,
                    click: a != null ? () => doAction(a, extra) : undefined,
                });
            } else {
                section = "";
                out.push({
                    label: e.label,
                    title: e.title,
                    enabled: e.enabled,
                    icon: SUBMENU_ICON[e.id],
                    attrs: { "data-header-menu": e.id, ...(e.id === "split" ? { "data-more-split": "" } : {}) },
                    // the Split submenu's rows are the header's own, built now from the grid as it is
                    submenu: e.id === "split" ? splitMenuItems() : menuItems(e.rows, extra),
                });
            }
        }
        return out;
    };

    // The ⋯ button and a right-click on the header open the one menu (agentheadermenu.ts), also while the agent wakes or
    // falls asleep: the model turns its action rows off then.
    const openHeaderMenu = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const { closing, hideable } = finishedRuns();
        const own = runFacts.ownRunId
            ? { oid: runFacts.ownRunId, goal: runFacts.ownRun?.goal, status: runFacts.ownRun?.status ?? "…" }
            : null;
        const link = stage ? null : runFacts.link;
        const openRunId = link?.click.kind === "open" ? link.click.runId : null;
        const facts: HeaderMenuFacts = {
            // the menu's heading names the project as the person named it (its display name), not by its registry key
            project: projectShown,
            held,
            initiative: agent.effortId != null ? { title: effort?.title ?? "", count: chipCount(effort) } : null,
            canLink: linkable,
            link,
            runStatus: runFacts.started.find((r) => r.oid === openRunId)?.status ?? null,
            runs: link?.click.kind === "menu" ? runMenuSections(own, runFacts.origin, runFacts.started) : [],
            closeRuns: closing.length > 0 ? closeFinishedRunsLabel(closing.length) : null,
            hideRuns: hideable.length,
            live: canSplit,
            drives: canDrive(agent),
            turn: agent.state === "working" || agent.state === "asking",
            ship: canShip(agent),
            fork: canForkInChat(agent),
            splitInHeader,
            fullscreen,
            // a brainstorm on screen has no details rail (agentsurface.tsx), so nothing to show or hide; but the design
            // opened over Chat during the talk phase keeps the rail, which holds the question
            details: view !== "brainstorm" || brainstormTalks(agent) ? railVisible : null,
            phone: handable ? (handed ? "take" : "hand") : null,
            brainstorm: brainstorm != null && blockId != null,
            canDelete: blockId != null && canDeleteAgent(agent),
            closeAccel: closeAgentChord(),
            mac: isMacOS(),
        };
        ContextMenuModel.getInstance().showContextMenu(
            menuItems(headerMenu(facts), {
                closing,
                closeLabel: closing.length > 0 ? closeFinishedRunsLabel(closing.length) : "",
                hideable,
            }),
            e
        );
    };

    // ---- the row ------------------------------------------------------------------------------------------------------

    const [moreEl, setMoreEl] = useState<HTMLButtonElement | null>(null);
    const pickerOpen = useAtomValue(initiativeLinkPickerAtom) === agent.id;
    // the ⋯ button: the link picker hangs from it, and `data-initiative-link` is how the `i` key finds it
    const moreButton = (
        <button
            ref={setMoreEl}
            type="button"
            data-agent-header-more
            data-initiative-link={linkable ? agent.id : undefined}
            aria-haspopup="menu"
            aria-expanded={pickerOpen ? true : undefined}
            aria-label="More"
            onClick={openHeaderMenu}
            title={heldTitle ?? "More"}
            className={cn(HEAD_ICON_BTN, pickerOpen && "bg-surface-hover text-primary")}
        >
            <Ellipsis size={15} strokeWidth={2.2} aria-hidden />
        </button>
    );

    // the model and the context after the state, one grey text: left to the rail's Overview while it shows them, except
    // for a session the safeguards moved, which keeps its shield; and the first to leave a row short of room
    const meta = headerMetaText({ model: agent.model, runtime: rt.label, moved: !!agent.safeguard }, width);
    const metaShown =
        !stage && !failed && !steps.noMeta && !(railHasModel && !agent.safeguard) && !(ended && !agent.model);
    const ctx =
        agent.usage?.contextpct != null
            ? {
                  level: contextLevel(agent.usage.contextpct, agent.usage.contextmax),
                  text:
                      contextTokens(agent.usage.contextpct, agent.usage.contextmax) ??
                      `${Math.round(agent.usage.contextpct)}%`,
                  pct: Math.round(agent.usage.contextpct),
              }
            : null;

    const viewSwitchOptions: ViewOption[] = [
        ...(chatShown
            ? [
                  {
                      key: "chat" as const,
                      title: chatAsleep
                          ? "Chat: the conversation so far"
                          : `Chat (${formatChordString("Mod:Shift:k")})`,
                  },
              ]
            : []),
        {
            key: "terminal" as const,
            title: chatAsleep
                ? ASLEEP_VIEW_TITLE
                : chatShown
                  ? `Terminal (${formatChordString("Mod:Shift:k")})`
                  : `Terminal (${formatChordString(swapKey)}, ${formatChordString("Alt:c")} from the terminal)`,
            disabled: chatAsleep,
            dataAttrs: chatAsleep ? { "data-chat-view-asleep": "" } : undefined,
        },
        ...(brainstormOption
            ? [
                  {
                      key: "brainstorm" as const,
                      title: `Brainstorm (${formatChordString("b")}, ${formatChordString("Ctrl:Shift:b")} from the terminal)`,
                      dot:
                          brainstormDot === "asking"
                              ? { tone: "asking" as const, label: "asking you" }
                              : brainstormDot === "new"
                                ? {
                                      tone: "accent" as const,
                                      label: "new boards",
                                      attr: "data-brainstorm-tab-new" as const,
                                  }
                                : null,
                  },
              ]
            : []),
        ...(hasCanvas
            ? [
                  {
                      key: "canvas" as const,
                      title: `Canvas (${formatChordString("c")}, ${formatChordString("Alt:c")} from the terminal)`,
                      dot: isUnseen(canvas)
                          ? { tone: "accent" as const, label: "updated since you last looked" }
                          : null,
                  },
              ]
            : []),
        ...(docReview != null
            ? [
                  {
                      key: "review" as const,
                      title: `Review (${formatChordString("r")}, ${formatChordString("Alt:c")} from the terminal)`,
                      dot: view !== "review" && !sent ? { tone: "asking" as const, label: "waiting on you" } : null,
                  },
              ]
            : []),
    ];

    const bareMarks = steps.bare;
    return (
        <div
            ref={rootRef}
            data-agent-header
            data-header-width={width}
            data-header-labels={words ? "words" : "icons"}
            data-header-step={fit.needs.length}
            data-agent-header-in-cell={inCell ? agent.id : undefined}
            onContextMenu={openHeaderMenu}
            draggable={inCell}
            onDragStart={inCell ? (e) => beginAgentDrag(e, agent.id) : undefined}
            onDragEnd={inCell ? endAgentDrag : undefined}
            className={cn(
                "flex select-none items-center gap-[10px] overflow-hidden whitespace-nowrap",
                // in the bar the slot gives the ground, the height and the room at its start; in a cell the row is its own
                inCell
                    ? "h-[36px] shrink-0 cursor-grab border-b border-border bg-background pl-[8px] pr-[8px] active:cursor-grabbing"
                    : "h-full min-w-0 flex-1"
            )}
        >
            {/* dot, lead icon, name, ⋯: the title gives way before the side does, its name cut as far as its floor */}
            <div data-header-title className="flex min-w-0 shrink items-center gap-[9px]">
                {inCell ? (
                    <span title="Drag to rearrange" className="flex flex-none">
                        <GripVertical size={12} aria-hidden className="text-ink-faint" />
                    </span>
                ) : null}
                {stage ? null : state.dot === "ended" || state.dot === "failed" ? (
                    <span
                        className={cn(
                            "h-[7px] w-[7px] shrink-0 rounded-full",
                            state.dot === "ended" ? "bg-success" : "bg-error"
                        )}
                    />
                ) : (
                    <span className="flex shrink-0">
                        <StatusDot state={state.dot} pulse={state.dot !== "idle"} className="!h-[7px] !w-[7px]" />
                    </span>
                )}
                {lineage?.kind === "lead" ? (
                    <span data-header-lead role="img" aria-label="Lead" className="flex flex-none text-muted">
                        <Workflow size={13} strokeWidth={2} aria-hidden />
                    </span>
                ) : null}
                <span
                    ref={nameRef}
                    data-header-name
                    // the whole name and the runtime: the row cuts the one and has no mark for the other
                    title={stage ? name : `${name} · ${rt.label}`}
                    className="min-w-0 shrink truncate text-[13.5px] font-semibold leading-[20px] text-foreground"
                >
                    <TextSwap text={name} swapKey={agent.id} />
                </span>
                {inCell ? null : moreButton}
            </div>
            <div
                data-header-side
                ref={sideRef}
                className={cn(
                    "ml-auto flex items-center gap-[6px]",
                    // A failed start's error is the one thing here that can be cut, so the side gives way, and a hundred
                    // thousand times faster than the title does (the name keeps its width while the error has any left).
                    // Its minimum stays its content's minimum (never `min-w-0`): that is the state word, the buttons and
                    // none of the error (see `data-header-state`), so the title takes what is left only once the error
                    // is gone, and ⋯ and a cell's × never run past the row. Any other agent's side stays whole.
                    failed ? "shrink-[100000]" : "flex-none"
                )}
            >
                {showDialogButton ? (
                    <button
                        type="button"
                        data-header-item="review"
                        onClick={() => openReview(model, agent.id)}
                        aria-label={DOC_REVIEW_HEADERS[review.kind]}
                        title={`${DOC_REVIEW_HEADERS[review.kind]}: show the review (${formatChordString("r")})`}
                        className={cn(HEAD_TEXT_BTN, "border-warning/40 text-warning hover:border-warning")}
                    >
                        <KeyTip id="agent:review-alt" />
                        {words ? (
                            <>
                                {DOC_REVIEW_HEADERS[review.kind]}
                                <ChevronLeft size={12} strokeWidth={2} aria-hidden />
                            </>
                        ) : (
                            <FileCheck size={14} strokeWidth={2} aria-hidden />
                        )}
                    </button>
                ) : null}
                {agent.effortId != null ? <PlanReviewChip agent={agent} words={words} /> : null}
                {/* Verify: 1 failed: only while the agent's scenario results are red or amber */}
                {ended || agent.blockId == null || stage ? null : <VerifyChip agent={agent} bare={bareMarks} />}
                {servers.length > 0 ? (
                    <span data-header-item="servers" className="flex flex-none">
                        <ServerMark
                            servers={servers}
                            ports={width === "wide" && !bareMarks}
                            count={width !== "wide" && !bareMarks}
                        />
                    </span>
                ) : null}
                {blockId != null && ship != null ? (
                    <button
                        type="button"
                        data-header-item="ship"
                        data-agent-header-ship={ship.kind}
                        onClick={() => fireAndForget(() => shipAgent(agent, ship.kind))}
                        disabled={held}
                        title={`${ship.title} (${formatChordString("Alt:s")})`}
                        aria-label={ship.kind === "ship" ? "Ship" : "Commit"}
                        className={cn(
                            HEAD_TEXT_BTN,
                            "border-accent/45 text-accent hover:border-accent disabled:hover:border-accent/45"
                        )}
                    >
                        <KeyTip id="agent:ship" />
                        {ship.kind === "ship" ? (
                            <ArrowUpFromLine size={14} strokeWidth={2.2} aria-hidden />
                        ) : (
                            <GitCommitHorizontal size={14} strokeWidth={2.2} aria-hidden />
                        )}
                        {words ? (ship.kind === "ship" ? "Ship" : "Commit") : null}
                    </button>
                ) : null}
                {blockId != null && handed ? (
                    <button
                        type="button"
                        data-header-item="phone"
                        data-hand-to-phone
                        onClick={() => toggleHandToPhone(agent.id)}
                        title={`On the phone: take it back (${formatChordString("p")})`}
                        aria-label="Take back from the phone"
                        aria-pressed
                        className={cn(HEAD_TEXT_BTN, "border-accent bg-accentbg text-accent")}
                    >
                        <KeyTip id="agent:hand-to-phone-alt" />
                        <Smartphone size={14} strokeWidth={1.9} aria-hidden />
                        {words ? "On phone · Take back" : null}
                    </button>
                ) : null}
                {/* the Pair button stands beside the view switch it switches with (board C) */}
                {blockId != null && pairable && paired != null ? (
                    <span data-header-item="pair" className="contents">
                        <PairHeaderControls
                            model={model}
                            agent={agent}
                            project={project}
                            words={words}
                            paired={paired}
                            iconClass={HEAD_ICON_BTN}
                        />
                    </span>
                ) : null}
                {/* one Close: its work done (donesuggest.ts), the same close as the menu's, under a sign that says it is
                    time, with the session's tokens */}
                {blockId != null && done ? (
                    <button
                        type="button"
                        data-header-item="done"
                        data-agent-header-done
                        onClick={closeSession}
                        disabled={held}
                        // with the words gone the session's tokens move into the title
                        title={`${!agent.committed && startedRunLanded(agent.id, lineageRuns) ? ORIGIN_DONE_TITLE : DONE_TITLE} (${formatChordString("Alt:w")})${!words && sessionTokens ? ` · ${formatTokens(sessionTokens)} tokens` : ""}`}
                        aria-label="Close"
                        className={cn(
                            HEAD_TEXT_BTN,
                            "border-success/45 text-success hover:border-success disabled:hover:border-success/45"
                        )}
                    >
                        <KeyTip id="agent:done-close" />
                        <Check size={14} strokeWidth={2.2} aria-hidden />
                        {words ? CLOSE_AGENT_LABEL : null}
                        {words && sessionTokens ? (
                            <span className="font-normal tabular-nums text-muted">
                                · {formatTokens(sessionTokens)} tok
                            </span>
                        ) : null}
                    </button>
                ) : null}
                {/* state · model · context as one grey text: only the dot has colour, save asking and a failed start */}
                {stage ? null : (
                    <span
                        data-header-state
                        className={cn(
                            "items-baseline text-[12px] text-muted",
                            // A failed start is two parts, the word with its colon and the error, and only the error may be
                            // cut. A grid whose last column is `minmax(0, auto)` asks for the error's whole width yet
                            // counts none of it in its minimum, which a flex row cannot do: every flex ancestor's minimum
                            // adds a `truncate`d text's full width, so the error would never shrink (measured in Edge).
                            failed
                                ? "grid min-w-0 shrink grid-cols-[auto_minmax(0,auto)] justify-start gap-x-[5px]"
                                : "flex flex-none gap-[5px]"
                        )}
                    >
                        {queued ? (
                            <QueuedJobTag job={queued} />
                        ) : (
                            // the colon sits in the word's own column, so the row's gap falls after it and not before
                            <span className="inline-flex flex-none items-baseline">
                                <span
                                    data-agent-state-pill
                                    className={cn(
                                        "flex-none transition-colors duration-[140ms]",
                                        STATE_TONE[state.tone],
                                        settling && "animate-[settle_0.5s_ease-out] motion-reduce:animate-none"
                                    )}
                                >
                                    {state.text}
                                </span>
                                {failed ? (
                                    <span data-agent-state-colon aria-hidden className="flex-none text-error">
                                        :
                                    </span>
                                ) : null}
                            </span>
                        )}
                        {failed ? (
                            // why, in the row: cut with an ellipsis when the row is too short for it, the full text as its
                            // title. It is the grid's last column, so it takes the room the word and the colon leave
                            <span
                                data-agent-start-error
                                title={agent.startError}
                                className="min-w-0 max-w-[360px] truncate font-medium text-error"
                            >
                                {agent.startError}
                            </span>
                        ) : null}
                        {metaShown ? (
                            <>
                                <span aria-hidden>·</span>
                                <span data-header-model className="inline-flex items-baseline gap-[5px]">
                                    {meta.moved && agent.safeguard ? (
                                        // the safeguards moved the session: a shield and the version, kept whole
                                        <span
                                            data-header-safeguard
                                            title={safeguardNote(agent.safeguard)}
                                            className="inline-flex items-center gap-[4px] self-center text-secondary"
                                        >
                                            <ShieldAlert size={12} strokeWidth={2} aria-hidden className="flex-none" />
                                            <span>{meta.model}</span>
                                        </span>
                                    ) : (
                                        <span title={agent.model || rt.label}>{meta.model}</span>
                                    )}
                                    {ctx != null ? (
                                        <>
                                            <span aria-hidden>·</span>
                                            <span
                                                title={`context: ${ctx.pct}% of the window`}
                                                className={cn("tabular-nums", CTX_HEAD[ctx.level])}
                                            >
                                                {ctx.text}
                                            </span>
                                        </>
                                    ) : null}
                                </span>
                            </>
                        ) : null}
                    </span>
                )}
                {viewControl ? (
                    // one control for whatever can stand in the terminal's place: a canvas or a brainstorm (never both), a
                    // Doc review, or both; and for a Claude agent, Chat or its terminal in the terminal's own slot
                    <span className="relative flex flex-none">
                        <ViewSwitch
                            options={viewSwitchOptions}
                            ariaLabel={`Show ${listViews(viewOptions, "or")}`}
                            value={pairHere ? null : shownView}
                            // an agent with no Chat option (not a Claude agent) keeps its stored chat mode. Over its
                            // pair's conversation, any choice leaves the conversation for that view
                            onChange={(v) => {
                                if (pairHere) {
                                    showTerminal();
                                }
                                if (v === "brainstorm" && view !== "brainstorm") {
                                    // through the one door; the option is listed only outside the talk phase here, so it
                                    // puts the review in the center
                                    showBrainstorm(agent);
                                } else if (chatAsleep && v === "chat") {
                                    // asleep, the slot shows Chat whatever the stored mode: keep the mode, so it wakes as it was
                                    setAgentView(agent.id, "terminal", Date.now());
                                } else if (chatShown || v === "chat") {
                                    selectCellView(agent.id, v, Date.now());
                                } else {
                                    setAgentView(agent.id, v, Date.now());
                                }
                            }}
                        />
                        <KeyTip id="agent:chat-toggle-alt" show={chatShown} />
                    </span>
                ) : null}
                {canSplit && splitInHeader ? (
                    <button
                        type="button"
                        data-agent-split
                        aria-haspopup="menu"
                        aria-pressed={splitShown}
                        onClick={openSplitMenu}
                        title="Split: show another agent beside this one (or drag a row from the sidebar onto the terminal)"
                        className={cn(
                            HEAD_ICON_BTN,
                            splitShown && cn("w-auto gap-[5px] px-[6px] text-[12px]", HEAD_ICON_BTN_ON)
                        )}
                    >
                        <Columns2 size={15} strokeWidth={1.8} aria-hidden />
                        {splitShown ? <span className="tabular-nums">{cellCount}</span> : null}
                    </button>
                ) : null}
                {/* each in the header or only in the ⋯ menu, by the setting; a narrow header folds all three into it */}
                {blockId != null && floatInHeader ? (
                    <button
                        type="button"
                        data-agent-header-float
                        onClick={() => fireAndForget(() => toggleFloat(model))}
                        aria-pressed={floating}
                        title={`${floating ? "Leave float" : "Float window"} (${formatChordString("Shift:f")})`}
                        className={cn(HEAD_ICON_BTN, "relative", floating && HEAD_ICON_BTN_ON)}
                    >
                        <PictureInPicture2 size={15} strokeWidth={1.8} aria-hidden />
                        <KeyTip id="agent:float-alt" />
                    </button>
                ) : null}
                {blockId != null && fullscreenInHeader ? (
                    <motion.button
                        type="button"
                        onClick={() => globalStore.set(terminalFullscreenAtom, !fullscreen)}
                        title={
                            fullscreen
                                ? `Exit fullscreen (${formatChordString("f")} or ${formatChordString("Escape")})`
                                : `Fullscreen terminal (${formatChordString("f")})`
                        }
                        aria-pressed={fullscreen}
                        whileHover={{ scale: 1.06 }}
                        whileTap={{ scale: 0.85 }}
                        className={cn(HEAD_ICON_BTN, "relative", fullscreen && HEAD_ICON_BTN_ON, "active:scale-none")}
                    >
                        <KeyTip id="agent:fullscreen-alt" />
                        {/* re-keyed so each toggle replays the rotate-in, reinforcing the state flip */}
                        <motion.span
                            key={fullscreen ? "min" : "max"}
                            initial={{ rotate: -90, opacity: 0 }}
                            animate={{ rotate: 0, opacity: 1 }}
                            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
                            className="block"
                        >
                            {fullscreen ? (
                                <Minimize2 size={15} strokeWidth={1.8} />
                            ) : (
                                <Maximize2 size={15} strokeWidth={1.8} />
                            )}
                        </motion.span>
                    </motion.button>
                ) : null}
                {splitGrid != null ? (
                    <GridLayoutButton
                        model={model}
                        grid={splitGrid}
                        sizes={gridSizes}
                        nameOf={cellName}
                        ariaLabel="Layout"
                        title="Layout: pick where the cells go"
                        className={HEAD_ICON_BTN}
                    >
                        <LayoutPanelLeft size={15} strokeWidth={1.8} aria-hidden />
                    </GridLayoutButton>
                ) : null}
                {inCell ? moreButton : null}
                {cell != null ? (
                    <button
                        type="button"
                        data-agent-cell-remove={agent.id}
                        aria-label={`Remove ${agent.name} from the grid`}
                        title="Remove from the grid (the agent keeps running; Close is in ⋯)"
                        onClick={cell.onRemove}
                        className={HEAD_ICON_BTN}
                    >
                        <X size={14} strokeWidth={1.8} />
                    </button>
                ) : null}
            </div>
            {linkable ? <InitiativeLinkPicker agent={agent} project={project} anchor={moreEl} /> : null}
        </div>
    );
}

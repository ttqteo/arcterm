// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Identity + controls bar shown above the focused agent's live terminal in the Agent surface.
// Extracted from the former AgentTranscript header (now removed): the real Claude Code TUI has no
// chrome of its own, so this keeps name/status/model/context% + the details-rail toggle visible.

import { isPeekGesture, peekClickLabel } from "@/app/cockpit/ctrlheld";
import { queuedJobFor } from "@/app/cockpit/jobqueue";
import { QueuedJobTag } from "@/app/cockpit/jobqueuechip";
import { jobQueueAtom } from "@/app/cockpit/jobqueuestore";
import { pushToast } from "@/app/cockpit/notificationstore";
import { noteOpenRead, openProbeActive } from "@/app/cockpit/openprobe";
import { useSettle } from "@/app/element/motionhooks";
import { MOTION } from "@/app/element/motiontokens";
import { Segmented } from "@/app/element/segmented";
import { TextSwap } from "@/app/element/textswap";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { attachAgent, createIdea, effortDetailAtom, loadEffortDetail } from "@/app/view/jarvis/effortstore";
import { InitiativePicker } from "@/app/view/jarvis/initiativepicker";
import { openOrPeek, openTarget } from "@/app/view/jarvis/openref";
import { chunkRef } from "@/app/view/jarvis/trackeredit";
import { redrawTerminal } from "@/app/view/term/termwrap";
import { formatChordString } from "@/util/keysym";
import { isMacOS } from "@/util/platformutil";
import { cn, fireAndForget } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import {
    ArrowUpFromLine,
    Check,
    ChevronDown,
    ChevronLeft,
    CircleStop,
    Columns2,
    CornerLeftUp,
    Diamond,
    Ellipsis,
    FileCheck,
    Folder,
    GitCommitHorizontal,
    GitFork,
    GripVertical,
    LayoutGrid,
    LayoutPanelLeft,
    Lightbulb,
    LightbulbOff,
    Maximize2,
    MessageSquare,
    Minimize2,
    PanelRight,
    PictureInPicture2,
    Plus,
    RotateCw,
    ShieldAlert,
    Smartphone,
    SquareTerminal,
    Workflow,
    Wrench,
    X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { boardCellRef } from "../boards/boardcell";
import { closeAgentChord, confirmCloseAgents, confirmCloseSession, interruptAgent } from "./agentactions";
import { centerModeAtom, pairSelAtom, showTerminal } from "./agentcenter";
import { getProcExitAtom } from "./agentcontrollerstore";
import { beginAgentDrag, endAgentDrag } from "./agentdragstore";
import { pruneMissing } from "./agentgrid";
import { moreMenuItems } from "./agentmoremenu";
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
import { Fold } from "./chatfooter";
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
    headerLayout,
    initiativeTitle,
    initiativeTitleShown,
    modelShown,
    nextHeaderFit,
    runLink,
    runMenuSections,
    unlinkedText,
    UNREAD_FIT,
    type HeaderFit,
    type HeaderWidth,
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
import { RuntimeMark } from "./runtimemark";
import { runtimeMeta } from "./runtimemeta";
import { safeguardNote } from "./safeguardmark";
import { CLOSE_AGENT_LABEL } from "./sessiondelete";
import { canShip, shipOffer } from "./shipmodel";
import { loadShipGit, shipAgent, shipGitAtom } from "./shipstore";
import { splitMenuState } from "./splitmenu";
import { ServerMark, StatusDot } from "./statusdot";
import { backgroundTasksAtomFor } from "./subagentsstore";
import { openToolPicker } from "./toolsstore";
import { runningBackgroundTasks } from "./transcriptprojection";
import { unreadAgentsAtom } from "./unreadagentsstore";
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
// an icon-button that is off for now (Close and More while the agent wakes)
const ICON_BTN_OFF =
    "disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted";
// the glyph before each word of the view switch (Chat, Terminal, Brainstorm, Canvas, Review)
const VIEW_ICON = 13;

// the view control's options as words: "chat, terminal or canvas" (or "Chat, Terminal and Canvas")
function listViews(views: CellView[], join: "and" | "or", capital: boolean): string {
    const words = views.map((v) => (capital ? v[0].toUpperCase() + v.slice(1) : v));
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

// the `/` between the project and its initiative
const PATH_SLASH = (
    <span aria-hidden className="flex-none text-ink-faint">
        /
    </span>
);

// The initiative this session works on, after its project: ◇, its title and how far it is (`done/total`, as the Brief's
// row counts it). In Chat and Terminal alike a click focuses the agent's cell (a split's unfocused one takes the rail
// along) and opens the rail's Initiative tab, as `i` does; the peek click keeps the way to it on the Brief. Very narrow,
// the ◇ stands alone and the title and count are its tooltip.
function InitiativeLink({ model, agent, width }: { model: AgentsViewModel; agent: AgentVM; width: HeaderWidth }) {
    const oref = "effort:" + agent.effortId;
    const effort = useAtomValue(effortDetailAtom).get(oref);
    useEffect(() => {
        // the title is decoration: a failed load leaves the plain link, which still opens the initiative
        loadEffortDetail(oref).catch(() => {});
    }, [oref]);
    // the words only: the Diamond icon below is the ◇, so initiativeLinkText's own would draw it twice
    const text = initiativeTitle(agent.name, effort);
    const count = chipCount(effort);
    return (
        <>
            {PATH_SLASH}
            <button
                type="button"
                data-peek
                data-initiative-link-open
                aria-label={count != null ? `${text}, ${count} chunks done` : text}
                onClick={(e) => {
                    if (isPeekGesture(e)) {
                        fireAndForget(() => openOrPeek(model, { kind: "effort", effortId: agent.effortId! }, e));
                        return;
                    }
                    if (globalStore.get(model.focusIdAtom) !== agent.id) {
                        globalStore.set(model.focusIdAtom, agent.id);
                    }
                    openRailInitiative(agent.id);
                }}
                title={`${effort?.title ?? "This initiative"}${count != null ? ` · ${count}` : ""}: its tab on the rail (i), ${peekClickLabel()} to peek at it in Sprout`}
                className="relative inline-flex min-w-0 cursor-pointer items-center gap-[4px] rounded-[5px] text-accent-soft hover:underline"
            >
                <Diamond size={11} strokeWidth={2} aria-hidden className="flex-none" />
                {initiativeTitleShown(width) ? (
                    // a floor, so a crowded header cuts it to a word or two, never to "C…"
                    <>
                        <span data-initiative-link-title className="min-w-[56px] max-w-[240px] truncate">
                            {text}
                        </span>
                        {count != null ? (
                            <span data-initiative-link-progress className="flex-none tabular-nums text-ink-mid">
                                · {count}
                            </span>
                        ) : null}
                    </>
                ) : null}
                <KeyTip id="agent:initiative-alt" />
            </button>
        </>
    );
}

// An agent with no initiative: `/ + initiative` after its project opens the picker (as `i` does; no keycap, its title
// says so). A pick writes the tab's session:effort, and attaches the agent to the initiative's active chunk (else its
// highest-ranked pending one, never one saved for later) so the chunk reads as its work; a new initiative made from the session is an idea with no chunk, so
// nothing is attached.
function LinkToInitiative({ agent, project, width }: { agent: AgentVM; project: string; width: HeaderWidth }) {
    const open = useAtomValue(initiativeLinkPickerAtom) === agent.id;
    const setOpen = (v: boolean) => globalStore.set(initiativeLinkPickerAtom, v ? agent.id : null);
    const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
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
    const word = unlinkedText(width);
    return (
        <>
            {PATH_SLASH}
            <button
                ref={setAnchor}
                type="button"
                data-initiative-link={agent.id}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-label="Link to an initiative"
                onClick={() => setOpen(!open)}
                title="Link this agent to an initiative (i)"
                className={cn(
                    "relative inline-flex flex-none cursor-pointer items-center gap-[3px] rounded-[5px] text-ink-faint hover:text-primary",
                    open && "bg-surface-selected text-primary"
                )}
            >
                <Plus size={11} strokeWidth={2} aria-hidden />
                {word || null}
                <KeyTip id="agent:initiative-alt" />
            </button>
            <InitiativePicker
                open={open}
                anchor={anchor}
                project={project}
                onPick={link}
                onClose={() => {
                    setOpen(false);
                    anchor?.focus({ preventScroll: true });
                }}
            />
        </>
    );
}

// "N TO REVIEW": the initiative holds chunks that wait for a decision, and this opens the rail's Initiative tab on them
// (Plan to review, unfolded and in view). It is its own flex item, after the truncating text, so a long project or
// initiative name never clips it away.
function PlanReviewChip({ agent }: { agent: AgentVM }) {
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
            onClick={() => openRailInitiative(agent.id, "plan")}
            title="Review the proposed plan on the Initiative tab"
            className="inline-flex h-[18px] flex-none cursor-pointer items-center self-center rounded-[5px] border border-asking/30 bg-askingbg px-[7px] text-[10px] font-bold uppercase tracking-[.04em] text-asking hover:border-asking/60"
        >
            {proposed} to review
        </button>
    );
}

// no run to read: a session that is no run's own
const NO_RUN = atom<Run | undefined>(undefined);

// The one run link (headermodel.runLink): a worker's or stage session's way back to its lead, a lead's (or a Quick run's
// agent's) own run, or the runs a session started with `wsh runs start`. A click focuses the lead, opens the one run, or
// opens the run menu in sections: this run, the session it was started from, the runs this session started. A cancelled
// run is neither counted nor listed (startedRunsShown), nor one the person hid with the × beside the link.
function RunLinkItem({
    model,
    agent,
    lineage,
    width,
}: {
    model: AgentsViewModel;
    agent: AgentVM;
    lineage: ReturnType<typeof useRunLineage>;
    width: HeaderWidth;
}) {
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
    if (link == null) {
        return null;
    }
    const openRun = (runId: string) => fireAndForget(() => openTarget(model, { kind: "run", runId }));
    const onClick = (e: React.MouseEvent) => {
        const click = link.click;
        if (click.kind === "lead" && back?.lead != null) {
            globalStore.set(model.focusIdAtom, back.lead.id);
        } else if (click.kind === "open") {
            openRun(click.runId);
        } else if (click.kind === "menu") {
            const own = ownRunId ? { oid: ownRunId, goal: ownRun?.goal, status: ownRun?.status ?? "…" } : null;
            const items: ContextMenuItem[] = [];
            for (const section of runMenuSections(own, origin, started)) {
                items.push({ label: section.head, type: "header" });
                for (const row of section.rows) {
                    const target = row.target;
                    items.push({
                        label: row.label,
                        sublabel: row.meta,
                        // the menu cuts a long goal to one line; the whole of it on hover
                        title: row.label,
                        enabled: target != null,
                        attrs: { "data-run-menu-row": section.head },
                        click:
                            target == null
                                ? undefined
                                : target.kind === "run"
                                  ? () => openRun(target.runId)
                                  : () => openRunOrigin(model, target.origin),
                    });
                }
            }
            // the finished runs it started that still hold sessions, those hidden from the chip included
            const closing = finishedRunsToClose(
                allStarted,
                globalStore.get(model.lineageAtom),
                globalStore.get(model.agentsAtom),
                agent.id
            );
            if (closing.length > 0) {
                const label = closeFinishedRunsLabel(closing.length);
                items.push({ type: "separator" });
                items.push({
                    label,
                    icon: <X size={15} />,
                    attrs: { "data-run-menu-close": "finished" },
                    click: () =>
                        confirmCloseAgents([], "agent header (finished runs)", undefined, { runs: closing, label }),
                });
            }
            ContextMenuModel.getInstance().showContextMenu(items, e);
        }
    };
    const Icon = link.icon === "up" ? CornerLeftUp : Workflow;
    const text = width === "wide" ? link.text : link.short;
    const clickable = link.click.kind !== "none";
    // only a session's started runs can be hidden: a lead's own run and a worker's way back are not the person's to drop
    const hideable =
        back == null && ownRunId == null
            ? started
                  .filter((r) => finishedRun({ status: r.status, land: r.land, landPath: r.landpath }))
                  .map((r) => r.oid)
            : [];
    const hideLabel = hideable.length === 1 ? "Hide the finished run" : `Hide the ${hideable.length} finished runs`;
    return (
        // on the location line after the project, set off by a dot (a run is not a step of the project's path). A worker's
        // way back reads as its lead's name, which is often a whole run goal: capped and cut to one line, the whole of it
        // on hover; it gives way before the project does
        <span className="group/runlink inline-flex min-w-[48px] max-w-[220px] shrink-[2] items-center gap-[3px]">
            <span aria-hidden className="mr-[2px] flex-none text-ink-faint">
                ·
            </span>
            <button
                type="button"
                data-run-link={link.click.kind}
                aria-haspopup={link.click.kind === "menu" ? "menu" : undefined}
                onClick={clickable ? onClick : undefined}
                disabled={!clickable}
                title={link.title}
                className="inline-flex min-w-0 shrink cursor-pointer items-center gap-[5px] text-accent-soft hover:underline disabled:cursor-default disabled:text-muted disabled:no-underline"
            >
                <Icon size={12} strokeWidth={2} aria-hidden className="flex-none" />
                <span className={cn("min-w-0 truncate", link.mono && "font-mono text-[10.5px]")}>{text}</span>
                {link.click.kind === "menu" ? (
                    <ChevronDown size={11} strokeWidth={2} aria-hidden className="flex-none" />
                ) : null}
            </button>
            {hideable.length > 0 ? (
                <button
                    type="button"
                    data-run-link-hide
                    title={hideLabel}
                    aria-label={hideLabel}
                    onClick={() => hideStartedRuns(hideable)}
                    className="inline-flex flex-none cursor-pointer items-center rounded-[3px] text-muted opacity-0 hover:text-primary focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent group-hover/runlink:opacity-100"
                >
                    <X size={11} strokeWidth={2} aria-hidden />
                </button>
            ) : null}
        </span>
    );
}

// `cell`: the header sits in its agent's cell of a split, as that cell's bar (agentsurface.tsx), not over the whole grid:
// one line, the drag handle that rearranges the cell, Split, Float and Fullscreen folded into More, and its x takes the
// cell out of the grid (the agent keeps running; Close is in More)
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
    const landed = lineage?.kind === "worker" && lineage.task?.merged;
    // a plain session can be linked to an initiative from here; a run's worker has its task, a terminal no session
    const canLink =
        agent.blockId != null && agent.kind !== "terminal" && !ended && !stage && lineage?.kind !== "worker";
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
    // its pair is stopped: nothing is waited on, and the line says the pair is paused and why (the pause card's head words)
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
    const liveText = agent.state === "asking" ? askingLabel(agent) : STATE_LABEL[shown];
    // a resume still loading reads idle, which says nothing of the load: it is worded resuming, in idle's muted ink
    const stateText = ended
        ? landed
            ? "landed"
            : "done"
        : failed
          ? "failed to start"
          : agent.resuming && shown === "idle"
            ? "resuming"
            : waitingJudge && shown === "idle"
              ? "waiting on judge"
              : pausedPair != null && shown === "idle"
                ? pausedPair
                : liveText;
    const stateColor = ended ? "var(--color-success)" : failed ? "var(--color-error)" : STATE_COLOR[shown];
    // a working agent whose heavy command waits its turn in the job queue reads as its place there, not as working
    const queuedJob = queuedJobFor(useAtomValue(jobQueueAtom), blockId);
    const queued = !ended && agent.state === "working" ? queuedJob : null;
    // m4: one-shot settle on the state pill when the focused agent reaches idle
    const settling = useSettle(!ended && !failed && shown === "idle");
    const review = parseDocReview(agent.ask);
    const dialogOpen = useAtomValue(docReviewAtom) != null;
    const docReview = useAtomValue(docReviewStateAtom(agent.id));
    const sent = useAtomValue(model.sentIdsAtom).has(askSentKey(agent) ?? "");
    // a Doc review switches in the segmented control below; the amber button opens a Spec or Plan review's dialog
    const showDialogButton = review != null && review.kind !== "doc" && !dialogOpen;
    const view: AgentView =
        docReview?.mode === "review"
            ? "review"
            : brainstorm?.mode === "brainstorm"
              ? "brainstorm"
              : hasCanvas && canvas.mode === "canvas"
                ? "canvas"
                : "terminal";
    // the Brainstorm tab's dot: amber while the agent asks, else the accent while a board is new since the tab was last opened
    const brainstormDot = brainstormTabDot(brainstormBand?.newCount ?? 0, brainstormAsking, view === "brainstorm");
    // no Brainstorm in the switch while the agent asks its design questions: the rail's Brainstorm tab holds them, with its
    // own dot (switchListsBrainstorm)
    const procExit = useAtomValue(getProcExitAtom(blockId ?? ""));
    const brainstormOption =
        brainstorm != null &&
        switchListsBrainstorm(brainstormFile, brainstorm, procExited(procExit, agent.sleeping), view === "brainstorm");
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
    // No header shows an Alt+C keycap: the chord still switches the view (docs/keyboard-shortcuts.md)
    const viewControl = chatShown || hasCanvas || docReview != null || brainstormOption;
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

    // The header's width level (headermodel.headerWidth), read from its own width: a 2x2 split's cell is narrow. Every
    // cluster stays; their words shorten, and Split, Float and Fullscreen fold into More.
    const rootRef = useRef<HTMLDivElement>(null);
    // The right side's words (Chat, Terminal, Ship, Close · tokens) give way to their icons when the left side does not
    // fit beside them (headermodel.nextHeaderLabels): what the header measures past its edge, plus what the name, the
    // project and the clusters have had cut. Read on every draw as well as on a resize, since a longer state or token
    // count changes the fit without changing the header's width.
    // State is set only when the fit changed (headermodel.nextHeaderFit), never on every draw: while a transition waits on
    // this header (an agent closing) and the roster moves meanwhile, jotai's useAtomValue hands React a new value on each
    // draw, so a set that changes nothing is not dropped: it drew the header again, which read and set again, until React
    // gave up (error 185) and the whole cockpit went blank.
    const [{ width, labels }, setFit] = useState<HeaderFit>(UNREAD_FIT);
    const fitRef = useRef<HeaderFit>(UNREAD_FIT);
    const nameRef = useRef<HTMLSpanElement>(null);
    const projectRef = useRef<HTMLSpanElement>(null);
    const clustersRef = useRef<HTMLDivElement>(null);
    const readFit = useCallback(() => {
        const el = rootRef.current;
        if (el == null) {
            return;
        }
        // a surface switch re-renders this header off screen too: its reads are timed into the switch's line
        const t0 = openProbeActive() ? performance.now() : null;
        const px = el.getBoundingClientRect().width;
        const cut = (e: HTMLElement | null) => (e == null ? 0 : Math.max(0, e.scrollWidth - e.clientWidth));
        const overflow = cut(el) + cut(clustersRef.current) + cut(nameRef.current) + cut(projectRef.current);
        const next = nextHeaderFit(fitRef.current, px, overflow);
        if (next !== fitRef.current) {
            fitRef.current = next;
            setFit(next);
        }
        if (t0 != null) {
            noteOpenRead("header fit", performance.now() - t0);
        }
    }, []);
    useLayoutEffect(() => {
        const el = rootRef.current;
        if (el == null) {
            return;
        }
        readFit();
        const ro = new ResizeObserver(readFit);
        ro.observe(el);
        // the model's Fold finishes opening (or closes) inside the clusters without a draw of this header, and the fit
        // is read again once the clusters have their final size
        if (clustersRef.current != null) {
            ro.observe(clustersRef.current);
        }
        return () => ro.disconnect();
    }, [readFit]);
    useLayoutEffect(readFit);
    const words = labels.shown;
    const { nameMax, clusterGap } = headerLayout(width);
    const folded = inCell || foldsIntoMore(width);
    // Split, Float and Fullscreen each sit in the header or only in More (Settings → Appearance → Agent header); a narrow
    // header folds them all into More
    const headerButtons = useAtomValue(headerButtonsAtom);
    const splitInHeader = inHeader(headerButtons, "split", folded);
    const floatInHeader = inHeader(headerButtons, "float", folded);
    const fullscreenInHeader = inHeader(headerButtons, "fullscreen", folded);
    // Hand to phone (remote mode, pkg/remotemode): an action in More; while the agent is on the phone the header says so
    // and its pill takes it back
    const handable = canHandToPhone(agent, useAtomValue(model.lineageAtom).roles[agent.id]);
    // read on every draw, never behind `handable &&`: the header stays mounted while its agent changes (a pick from the
    // tree or Sidecar, a terminal, a worker, a lost block), and a hook skipped on one draw shifted every hook after it, so
    // the next draw read useFallingAsleep's timestamp as useAtomValue's state and crashed ("number … is not iterable")
    const remoteStatus = useAtomValue(remoteStatusAtom);
    const handed = handable && isHandedOver(remoteStatus, agent.id);

    // The visible way to a second cell: every other live agent and terminal of this agent's project (a split holds one
    // project's), and what to do with none (dragging a sidebar row onto the terminal works too, but nothing on screen
    // says so). Built when opened, from the grid as it is then: the Split button's menu, or More's Split submenu when
    // the header is narrow.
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

    // Esc cancels the current Claude turn — same PTY-write path as the composer (ControllerInputCommand).
    const interrupt = () => interruptAgent(blockId);

    // Close the whole session (a tab, per launchAgent) — shared with the double-Ctrl+C handler. The
    // header also fronts background terminals, so the noun follows what is actually focused.
    const closeTerminal = () => confirmCloseSession(agent, model, "header");
    // a wake relaunching it: Close would kill the process it waits on, and the More menu's Interrupt and Redraw type
    // into the resuming TUI, so both are off until it is back (or the wake fails). Asleep, they are left out of the menu
    // (canDrive): there is no process to type into.
    const waking = useWaking(agent.id);
    // a Sleep under way (the call, or the compaction before it): the same buttons stay off until it sleeps, Close aside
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
    const isTerminal = agent.kind === "terminal";
    const closeLabel = isTerminal ? "Close terminal" : CLOSE_AGENT_LABEL;
    // garbled text in the pane: repaint it and have the TUI draw itself again, without restarting the session
    const redraw = () => {
        if (blockId != null) {
            redrawTerminal(blockId);
        }
    };

    // The "…" button and a right-click on the header open the one menu: what the button row leaves out (a tool, Redraw,
    // Interrupt, the details toggle), then Fullscreen and Close again.
    const openHeaderMenu = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (held) {
            return;
        }
        const items: ContextMenuItem[] = [];
        if (canShip(agent)) {
            items.push({
                label: "Ship",
                sublabel: "commit, pull and resolve, then push",
                icon: <ArrowUpFromLine size={15} />,
                click: () => fireAndForget(() => shipAgent(agent, "ship")),
            });
            items.push({
                label: "Commit only",
                sublabel: "its own changes, no pull or push",
                icon: <GitCommitHorizontal size={15} />,
                click: () => fireAndForget(() => shipAgent(agent, "commit")),
            });
            items.push({ type: "separator" });
        }
        if (canForkInChat(agent)) {
            items.push({
                label: "Fork",
                sublabel: "a new session from this conversation",
                icon: <GitFork size={15} />,
                click: () => forkFromChat(model, agent),
            });
        }
        if (canSplit && !splitInHeader) {
            // no Split button in the header (the setting, or a narrow header): its menu is here instead
            items.push({
                label: "Split",
                sublabel: splitShown ? `${cellCount} shown` : "show another agent beside this one",
                icon: <Columns2 size={15} />,
                attrs: { "data-more-split": "" },
                submenu: splitMenuItems(),
            });
        }
        if (canSplit) {
            // the header is the focused agent's, which is whose folder the picker opens a tool in
            items.push({
                label: "Open a tool…",
                sublabel: "lazygit, yazi, btop… in this agent's folder",
                icon: <Wrench size={15} />,
                accel: "Mod:Shift:o",
                click: () => openToolPicker(model),
            });
        }
        if (blockId != null) {
            // not while it sleeps: its process is gone, so a redraw or an Esc lands on a dead PTY (Wake first)
            if (canDrive(agent)) {
                items.push({
                    label: "Redraw terminal",
                    icon: <RotateCw size={15} />,
                    // ⌘R is a Mac key only: on Windows Ctrl+R stays the shell's reverse search (bindings.ts agent:redraw)
                    accel: isMacOS() ? "Mod:r" : undefined,
                    click: redraw,
                });
                items.push({ label: "Interrupt turn", icon: <CircleStop size={15} />, click: interrupt });
            }
            items.push({
                label: fullscreen ? "Exit fullscreen" : "Fullscreen terminal",
                icon: fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />,
                accel: "f",
                click: () => globalStore.set(terminalFullscreenAtom, !fullscreen),
            });
            if (handable) {
                items.push({
                    label: handed ? "Take back from the phone" : "Hand to phone",
                    sublabel: handed ? undefined : "drive it from your phone; turns remote mode on",
                    icon: <Smartphone size={15} />,
                    accel: "p",
                    attrs: { "data-more-hand-to-phone": "" },
                    click: () => toggleHandToPhone(agent.id),
                });
            }
            if (!floatInHeader) {
                // nor a Float button
                items.push({
                    label: floating ? "Leave float" : "Float window",
                    icon: <PictureInPicture2 size={15} />,
                    accel: "Shift:f",
                    attrs: { "data-more-float": "" },
                    click: () => fireAndForget(() => toggleFloat(model)),
                });
            }
        }
        // a brainstorm on screen has no details rail (agentsurface.tsx), so nothing to show or hide; but the design opened
        // over Chat during the talk phase keeps the rail, which holds the question
        if (view !== "brainstorm" || brainstormTalks(agent)) {
            items.push({
                label: railVisible ? "Hide details" : "Show details",
                icon: <PanelRight size={15} />,
                click: () => globalStore.set(railVisibleAtom, !railVisible),
            });
        }
        if (brainstorm != null && blockId != null) {
            items.push({
                label: "Close brainstorm",
                sublabel: "talk on in the terminal; the file stays",
                icon: <LightbulbOff size={15} />,
                attrs: { "data-more-close-brainstorm": "" },
                click: () => fireAndForget(() => closeBrainstorm(agent)),
            });
        }
        if (blockId != null) {
            items.push({ type: "separator" });
            // Delete, which cannot be undone, is a level down, under More; Close can, so it is a plain row
            items.push(...moreMenuItems(agent, "header menu"));
            items.push({
                label: closeLabel,
                icon: <X size={15} />,
                danger: isTerminal,
                accel: closeAgentChord(),
                click: closeTerminal,
            });
        }
        ContextMenuModel.getInstance().showContextMenu(items, e);
    };

    return (
        <div
            ref={rootRef}
            data-agent-header
            data-header-width={width}
            data-header-labels={words ? "words" : "icons"}
            data-agent-header-in-cell={inCell ? agent.id : undefined}
            onContextMenu={openHeaderMenu}
            draggable={inCell}
            onDragStart={inCell ? (e) => beginAgentDrag(e, agent.id) : undefined}
            onDragEnd={inCell ? endAgentDrag : undefined}
            className={cn(
                "flex shrink-0 select-none items-center whitespace-nowrap border-b border-border",
                inCell
                    ? "h-[36px] cursor-grab gap-[8px] bg-surface pl-[8px] pr-[6px] active:cursor-grabbing"
                    : "gap-[10px] bg-background px-[18px] py-[6px]"
            )}
        >
            {inCell ? (
                <span title="Drag to rearrange" className="flex flex-none">
                    <GripVertical size={12} aria-hidden className="text-ink-faint" />
                </span>
            ) : null}
            {/* on the name's line (20px tall), not centred on the two lines; the title is the header's tallest item, so
                its top is the header's */}
            {stage ? null : ended || failed ? (
                <span
                    className={cn("h-[8px] w-[8px] shrink-0 rounded-full", !inCell && "mt-[6px] self-start")}
                    style={{ background: stateColor }}
                />
            ) : (
                <span className={cn("flex shrink-0", !inCell && "mt-[6px] self-start")}>
                    <StatusDot state={shown} pulse={shown !== "idle"} className="!h-[8px] !w-[8px]" />
                </span>
            )}
            {/* two lines in the height the view switch already gives the header: the name, its runtime, its state and
                what it left running, then where it works (project / initiative) under them. Together they keep their
                share of a narrow header before they truncate */}
            <div
                data-header-title
                // the title gives way before the clusters (shrink 3 to their 1), down to a floor it keeps
                // in a cell, one line: the name's line, then where it works beside it
                className={cn(
                    "flex min-w-[120px] shrink-[3]",
                    inCell ? "flex-row items-center gap-[10px]" : "flex-col gap-[1px]"
                )}
                style={nameMax ? { maxWidth: nameMax } : undefined}
            >
                <div data-header-name className="flex min-w-0 items-baseline gap-[8px]">
                    <span
                        ref={nameRef}
                        className={cn(
                            "min-w-0 shrink truncate font-semibold leading-[20px] text-foreground",
                            inCell ? "text-[13px]" : "text-[14px]"
                        )}
                    >
                        {lineage?.kind === "lead" ? (
                            <Workflow
                                size={13}
                                aria-hidden
                                className="mr-[5px] inline-block align-[-1px] text-accent-soft"
                            />
                        ) : null}
                        <TextSwap text={name} swapKey={agent.id} />
                    </span>
                    {stage ? null : (
                        <>
                            <span title={rt.label} className={cn("flex-none self-center", rt.text)}>
                                <RuntimeMark runtime={agent.agent} className="text-[12px] leading-none" />
                            </span>
                            {queued ? (
                                <QueuedJobTag job={queued} />
                            ) : (
                                <span
                                    data-agent-state-pill
                                    className={cn(
                                        "flex-none text-[11px] font-medium transition-colors duration-[140ms]",
                                        failed && "text-error",
                                        settling && "animate-[settle_0.5s_ease-out] motion-reduce:animate-none"
                                    )}
                                    style={failed ? undefined : { color: stateColor }}
                                >
                                    {stateText}
                                </span>
                            )}
                            {/* Verify: 1 failed — only while the agent's scenario results are red or amber */}
                            {ended || agent.blockId == null || agent.kind === "terminal" ? null : (
                                <VerifyChip agent={agent} />
                            )}
                            {failed ? (
                                // why, in the row: the full text is the title when the pane is too narrow for it
                                <span
                                    data-agent-start-error
                                    title={agent.startError}
                                    className="min-w-0 shrink truncate text-[11px] font-medium text-error"
                                >
                                    {agent.startError}
                                </span>
                            ) : null}
                            <span className="flex-none self-center">
                                <ServerMark servers={servers} ports={width === "wide"} count={width !== "wide"} />
                            </span>
                        </>
                    )}
                </div>
                <span
                    data-header-location
                    className="flex min-w-0 items-center gap-[5px] text-[11px] leading-[15px] text-muted"
                >
                    <Folder size={12} strokeWidth={2} aria-hidden className="flex-none text-ink-faint" />
                    <span ref={projectRef} title={project || undefined} className="min-w-[40px] truncate">
                        {projectShown || "—"}
                    </span>
                    {agent.effortId != null ? (
                        <InitiativeLink model={model} agent={agent} width={width} />
                    ) : canLink ? (
                        <LinkToInitiative agent={agent} project={project} width={width} />
                    ) : null}
                    {/* its run is where it works too: after the project, the name's line keeping its room */}
                    {stage ? null : <RunLinkItem model={model} agent={agent} lineage={lineage} width={width} />}
                </span>
            </div>
            {/* its model and context: a narrow header shortens their words, and they fold away only while the rail's
                Overview beside it shows both */}
            <div
                ref={clustersRef}
                data-header-clusters
                // clipped, so a cluster that cannot shrink further is cut here and never drawn under the buttons
                className="ml-[2px] flex min-w-0 shrink items-center overflow-hidden text-[11px] text-muted"
                style={{ gap: clusterGap }}
            >
                {/* per agent: a switch swaps the words at once, where one shared fold kept the last agent's a moment longer */}
                <AnimatePresence key={agent.id} initial={false}>
                    {stage ||
                    (!agent.model && agent.usage?.contextpct == null) ||
                    // a session the safeguards moved keeps its shield, which the rail has not
                    (railHasModel && !agent.safeguard) ? null : (
                        // always clipped: a Fold clips only once its motion has started, one commit after it mounts, so
                        // the fit read in that commit (readFit) would count the model's whole width as overflow at the
                        // Fold's 0 px start and drop the buttons' words, which then wait for the window to widen
                        <Fold key="model" className="overflow-hidden">
                            <span data-header-model className="inline-flex flex-none items-baseline gap-[6px]">
                                {agent.model && agent.safeguard ? (
                                    // the safeguards moved the session: a shield, the version, and on a wide header the word
                                    <span
                                        data-header-safeguard
                                        title={safeguardNote(agent.safeguard)}
                                        className="inline-flex items-center gap-[4px] self-center text-secondary"
                                    >
                                        <ShieldAlert size={12} strokeWidth={2} aria-hidden className="flex-none" />
                                        <span>{modelShown(agent.model, width, true)}</span>
                                        {width === "wide" ? <span className="text-muted">· safeguards</span> : null}
                                    </span>
                                ) : agent.model ? (
                                    <span title={agent.model}>{modelShown(agent.model, width)}</span>
                                ) : null}
                                {agent.usage?.contextpct != null ? (
                                    <span
                                        title={`context: ${Math.round(agent.usage.contextpct)}% of the window`}
                                        className={cn(
                                            "font-semibold tabular-nums",
                                            CTX_TEXT[contextLevel(agent.usage.contextpct, agent.usage.contextmax)]
                                        )}
                                    >
                                        {contextTokens(agent.usage.contextpct, agent.usage.contextmax) ??
                                            `${Math.round(agent.usage.contextpct)}%`}
                                    </span>
                                ) : null}
                            </span>
                        </Fold>
                    )}
                </AnimatePresence>
            </div>
            {agent.effortId != null ? <PlanReviewChip agent={agent} /> : null}
            <div className="flex-1" />
            <div className="flex flex-none items-center gap-[7px]">
                {showDialogButton ? (
                    <button
                        type="button"
                        onClick={() => openReview(model, agent.id)}
                        title={`Show the review (${formatChordString("r")})`}
                        className="relative flex cursor-pointer items-center gap-[7px] rounded-[7px] border border-warning/45 bg-askingbg px-[11px] py-[6px] text-[11px] font-semibold text-warning hover:border-warning"
                    >
                        <span className="h-[6px] w-[6px] rounded-full bg-warning" aria-hidden />
                        {DOC_REVIEW_HEADERS[review.kind]}
                        <ChevronLeft size={12} strokeWidth={2} aria-hidden />
                        <KeyTip id="agent:review-alt" />
                    </button>
                ) : null}
                {viewControl ? (
                    // one control for whatever can stand in the terminal's place: a canvas or a brainstorm (never both), a
                    // Doc review, or both; and for a Claude agent, Chat or its terminal in the terminal's own slot
                    <span className="relative flex flex-none">
                        <Segmented<CellView>
                            role="group"
                            ariaLabel={`Show ${listViews(viewOptions, "or", false)}`}
                            value={pairHere ? null : shownView}
                            // the selected option's fill slides to the one picked, as the grid bar's switch does
                            slide
                            options={[
                                ...(chatShown
                                    ? [
                                          {
                                              key: "chat" as const,
                                              label: (
                                                  <>
                                                      <MessageSquare size={VIEW_ICON} strokeWidth={1.9} aria-hidden />
                                                      {words ? "Chat" : null}
                                                  </>
                                              ),
                                              title: chatAsleep
                                                  ? "Chat: the conversation so far"
                                                  : `Chat (${formatChordString("Mod:Shift:k")})`,
                                          },
                                      ]
                                    : []),
                                {
                                    key: "terminal",
                                    label: (
                                        <>
                                            <SquareTerminal size={VIEW_ICON} strokeWidth={1.9} aria-hidden />
                                            {words ? "Terminal" : null}
                                        </>
                                    ),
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
                                              label: (
                                                  <>
                                                      <Lightbulb size={VIEW_ICON} strokeWidth={1.9} aria-hidden />
                                                      {words ? "Brainstorm" : null}
                                                      {brainstormDot === "asking" ? (
                                                          <span
                                                              aria-label="asking you"
                                                              className="h-[6px] w-[6px] rounded-full bg-warning"
                                                          />
                                                      ) : brainstormDot === "new" ? (
                                                          <span
                                                              data-brainstorm-tab-new
                                                              aria-label="new boards"
                                                              className="h-[6px] w-[6px] rounded-full bg-accent"
                                                          />
                                                      ) : null}
                                                  </>
                                              ),
                                              title: `Brainstorm (${formatChordString("b")}, ${formatChordString("Ctrl:Shift:b")} from the terminal)`,
                                          },
                                      ]
                                    : []),
                                ...(hasCanvas
                                    ? [
                                          {
                                              key: "canvas" as const,
                                              label: (
                                                  <>
                                                      <LayoutGrid size={VIEW_ICON} strokeWidth={1.9} aria-hidden />
                                                      {words ? "Canvas" : null}
                                                      {isUnseen(canvas) ? (
                                                          <span
                                                              aria-label="updated since you last looked"
                                                              className="h-[6px] w-[6px] rounded-full bg-accent"
                                                          />
                                                      ) : null}
                                                  </>
                                              ),
                                              title: `Canvas (${formatChordString("c")}, ${formatChordString("Alt:c")} from the terminal)`,
                                          },
                                      ]
                                    : []),
                                ...(docReview != null
                                    ? [
                                          {
                                              key: "review" as const,
                                              label: (
                                                  <>
                                                      <FileCheck size={VIEW_ICON} strokeWidth={1.9} aria-hidden />
                                                      {words ? "Review" : null}
                                                      {view !== "review" && !sent ? (
                                                          <span
                                                              aria-label="waiting on you"
                                                              className="h-[6px] w-[6px] rounded-full bg-warning"
                                                          />
                                                      ) : null}
                                                  </>
                                              ),
                                              title: `Review (${formatChordString("r")}, ${formatChordString("Alt:c")} from the terminal)`,
                                          },
                                      ]
                                    : []),
                            ]}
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
                {/* the Pair button stands beside the view control it switches with (board C) */}
                {blockId != null && pairable ? (
                    <PairHeaderControls
                        model={model}
                        agent={agent}
                        project={project}
                        words={words}
                        paired={paired}
                        iconClass={ICON_BTN}
                    />
                ) : null}
                {canSplit && splitInHeader ? (
                    <button
                        type="button"
                        data-agent-split
                        aria-haspopup="menu"
                        aria-pressed={splitShown}
                        onClick={openSplitMenu}
                        title="Split: show another agent beside this one (or drag a row from the sidebar onto the terminal)"
                        className={cn(ICON_BTN, "gap-[6px] text-[12px]", splitShown && ICON_BTN_ON)}
                    >
                        <Columns2 size={15} strokeWidth={1.8} aria-hidden />
                        {splitShown ? <span className="tabular-nums">{cellCount}</span> : null}
                    </button>
                ) : null}
                {splitGrid != null ? (
                    <GridLayoutButton
                        model={model}
                        grid={splitGrid}
                        sizes={gridSizes}
                        nameOf={cellName}
                        ariaLabel="Layout"
                        title="Layout: pick where the cells go"
                        className={ICON_BTN}
                    >
                        <LayoutPanelLeft size={15} strokeWidth={1.8} aria-hidden />
                    </GridLayoutButton>
                ) : null}
                {blockId != null ? (
                    <>
                        {ship != null ? (
                            <button
                                type="button"
                                data-agent-header-ship={ship.kind}
                                onClick={() => fireAndForget(() => shipAgent(agent, ship.kind))}
                                disabled={held}
                                title={`${ship.title} (${formatChordString("Alt:s")})`}
                                aria-label={ship.kind === "ship" ? "Ship" : "Commit"}
                                className="relative flex cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-[7px] border border-accent/45 px-[9px] py-[5px] text-[12px] font-semibold text-accent hover:border-accent disabled:cursor-default disabled:opacity-40 disabled:hover:border-accent/45"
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
                        {handed ? (
                            <button
                                type="button"
                                data-hand-to-phone
                                onClick={() => toggleHandToPhone(agent.id)}
                                title={`On the phone: take it back (${formatChordString("p")})`}
                                aria-label="Take back from the phone"
                                aria-pressed
                                className="relative flex cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-[7px] border border-accent bg-accentbg px-[9px] py-[5px] text-[12px] font-semibold text-accent"
                            >
                                <KeyTip id="agent:hand-to-phone-alt" />
                                <Smartphone size={14} strokeWidth={1.9} aria-hidden />
                                {words ? "On phone · Take back" : null}
                            </button>
                        ) : null}
                        {/* each in the header or only in More, by the setting; a narrow header folds both into More */}
                        {floatInHeader ? (
                            <button
                                type="button"
                                data-agent-header-float
                                onClick={() => fireAndForget(() => toggleFloat(model))}
                                aria-pressed={floating}
                                title={`${floating ? "Leave float" : "Float window"} (${formatChordString("Shift:f")})`}
                                className={cn(ICON_BTN, "relative", floating && ICON_BTN_ON)}
                            >
                                <PictureInPicture2 size={15} strokeWidth={1.8} aria-hidden />
                                <KeyTip id="agent:float-alt" />
                            </button>
                        ) : null}
                        {fullscreenInHeader ? (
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
                                className={cn(ICON_BTN, "relative", fullscreen && ICON_BTN_ON, "active:scale-none")}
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
                        {/* More sits by Close, the way a window's menu sits by its close button */}
                        <button
                            type="button"
                            data-agent-header-more
                            aria-haspopup="menu"
                            aria-label="More"
                            onClick={openHeaderMenu}
                            disabled={held}
                            title={heldTitle ?? "More: open a tool, redraw, interrupt, details"}
                            className={cn(ICON_BTN, ICON_BTN_OFF)}
                        >
                            <Ellipsis size={15} strokeWidth={1.8} aria-hidden />
                        </button>
                        {/* one Close: its work done (donesuggest.ts), the × becomes ✓ Close with the session's tokens,
                            the same close under a sign that says it is time */}
                        {done ? (
                            <button
                                type="button"
                                data-agent-header-done
                                onClick={closeTerminal}
                                disabled={held}
                                // with the words gone the session's tokens move into the title
                                title={`${!agent.committed && startedRunLanded(agent.id, lineageRuns) ? ORIGIN_DONE_TITLE : DONE_TITLE} (${formatChordString("Alt:w")})${!words && sessionTokens ? ` · ${formatTokens(sessionTokens)} tokens` : ""}`}
                                aria-label="Close"
                                className="relative flex cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-[7px] border border-success/45 px-[9px] py-[5px] text-[12px] font-semibold text-success hover:border-success disabled:cursor-default disabled:opacity-40 disabled:hover:border-success/45"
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
                        ) : inCell ? null : (
                            <button
                                type="button"
                                onClick={closeTerminal}
                                disabled={waking}
                                title={
                                    waking
                                        ? "Waking…"
                                        : isTerminal
                                          ? `Close terminal — ends its shell (${formatChordString(closeAgentChord())})`
                                          : `Close — stops the agent; reopen it from History (${formatChordString(closeAgentChord())})`
                                }
                                aria-label={closeLabel}
                                className={cn(
                                    ICON_BTN,
                                    // a shell's close loses it, an agent's Close keeps the conversation: grey, not red
                                    isTerminal && "hover:bg-error/15 hover:text-error",
                                    ICON_BTN_OFF
                                )}
                            >
                                <X size={15} strokeWidth={1.9} />
                            </button>
                        )}
                    </>
                ) : null}
                {cell != null ? (
                    <button
                        type="button"
                        data-agent-cell-remove={agent.id}
                        aria-label={`Remove ${agent.name} from the grid`}
                        title="Remove from the grid (the agent keeps running; Close is in More)"
                        onClick={cell.onRemove}
                        className={ICON_BTN}
                    >
                        <X size={15} strokeWidth={1.9} />
                    </button>
                ) : null}
            </div>
        </div>
    );
}

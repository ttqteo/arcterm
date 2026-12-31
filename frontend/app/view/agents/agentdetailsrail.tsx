// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { CollapsibleRail, type RailSection } from "@/app/element/collapsiblerail";
import { easeFluidCss, MOTION, popoverReveal } from "@/app/element/motiontokens";
import { railSectionOpenAtom } from "@/app/element/railsections";
import { SkeletonLine } from "@/app/element/skeleton";
import { globalStore } from "@/app/store/jotaiStore";
import { openTarget } from "@/app/view/jarvis/openref";
import { StudyRail, useStudyTabDot } from "@/app/view/study/studyrail";
import { formatChordString } from "@/util/keysym";
import { joinRepoPath } from "@/util/paths";
import { isWindows } from "@/util/platformutil";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import {
    ArrowLeft,
    ArrowUpRight,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    CircleAlert,
    Diamond,
    FileDiff,
    Folder,
    FolderTree,
    FoldVertical,
    GitBranch,
    Globe,
    GraduationCap,
    LayoutList,
    LayoutTemplate,
    Lightbulb,
    ListChecks,
    MessageCircleQuestion,
    MessagesSquare,
    Monitor,
    ScrollText,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { driveAgent, NUDGE_INPUT } from "./agentactions";
import {
    agentDiffScope,
    finishedRowKey,
    openBranchDiff,
    openDiff,
    openFinishedRange,
    type FinishedRange,
} from "./agentdiffnav";
import { shellEditsNote, sinceStartLabel, type ShellEdits } from "./agentedits";
import {
    cacheRewriteTitle,
    contextLevel,
    contextNote,
    contextTokens,
    filesSummary,
    offersContextReset,
    railAction,
    railStatusLine,
    shortIds,
    worktreeName,
} from "./agentrailmodel";
import {
    ASK_DOT_RUNNING,
    councilDotClass,
    RAIL_DOT,
    RailHoldEdge,
    RailResizeGrip,
    RailStats,
    RailTabStrip,
    useHeldRailWidth,
    useWideWidth,
} from "./agentrailpanel";
import {
    bgSessionLive,
    bgTaskElapsed,
    bgTaskGroups,
    bgTaskStatusLabel,
    bgTaskStoppable,
    planAgentRail,
    planRailStats,
    railStatClick,
    type AgentRailSectionId,
    type BgTaskLabel,
} from "./agentrailsections";
import {
    applyContextPanel,
    openFileInPanel,
    railPanelsAtom,
    railShownAtom,
    railTabDefaultAtom,
    railWidthAtoms,
    selectRailTab,
} from "./agentrailstore";
import {
    activeFile,
    contextPanel,
    hasStudyTab,
    narrowedWidth,
    panelFor,
    RAIL_OVERVIEW_PX,
    shownTab,
    wideTabOf,
    type RailHas,
    type ResizableTab,
} from "./agentrailtabs";
import { bgTaskRamAtom } from "./agentramstore";
import type { AgentsViewModel } from "./agents";
import { displayAgeMs, formatAgeShort, type AgentVM } from "./agentsviewmodel";
import { setAgentView } from "./agentview";
import { AppView } from "./appsurface";
import { BackgroundTaskTail } from "./backgroundtaskpeek";
import { headerInBarAtom } from "./barheaderstore";
import { backgroundActivity, shownState } from "./bgactivity";
import { brainstormTabDot } from "./brainstormband";
import { waitsOnUser } from "./brainstormmodel";
import { brainstormAtom, brainstormBandAtom, shownBrainstormFile } from "./brainstormstore";
import { agentCacheStatusAtom, formatCacheCountdown, loadCacheStatusForAgent } from "./cachestatusstore";
import { canvasStateAtom, selectCanvasTab } from "./canvasstore";
import { useChatMode, useChatShown } from "./chatmodestore";
import { ASK_OWNER_USER } from "./childaskmodel";
import { RailTree } from "./christmasrailtreeview";
import { CommentSendBar } from "./commentsendbar";
import { commitListAtom, loadCommitList, showInLog } from "./commitstore";
import { canDrive } from "./consumers";
import { cacheWarn, contextGroups, fmtTok, rewriteNow } from "./ctxbreakdown";
import { ctxBreakdownAtom } from "./ctxbreakdownstore";
import { useDevServers } from "./devserversstore";
import { batchSourceFor } from "./diffcomments";
import { setRangeChoice } from "./diffrangechoice";
import { finalRowFocusId, isFinalStageId } from "./finalstage";
import { FinalStageRail } from "./finalstagerail";
import { capFiles, countChanges, statusColor } from "./gitstatus";
import { KeyTip } from "./keytip";
import { machineServersReadingAtom } from "./machineserversstore";
import { prettyModel } from "./modellabel";
import { pageHost } from "./pagemodel";
import { PagePane } from "./pagepane";
import { pagesAtom } from "./pagestore";
import { usePairOf, usePairView, useRelayPairs } from "./pairstore";
import { useInitiativeReread, usePlanReview } from "./planreviewstore";
import { useProjectLabel } from "./projectsstore";
import { appSurfaceService } from "./railapps";
import { railAppAtom, railPinsAtom } from "./railappsstore";
import { artifactsView } from "./railartifacts";
import { RailAskPane, useAskSending } from "./railaskpane";
import { RailBrainstormPane } from "./railbrainstormpane";
import { branchCountsAtom, branchCountsKey, loadBranchCounts, uncountedOf } from "./railbranchcounts";
import { endedChangesBody, finishedNote, otherLanded, splitFinished } from "./railchangesmodel";
import { RailChangesHunks } from "./railchangespane";
import { sessionRangeFor, viewSource, type RailChangesView } from "./railchangesview";
import { RailCommitBox, RailCommitFiles } from "./railcommitbox";
import { RailCommitMessage } from "./railcommitmessage";
import {
    commitRange,
    commitsOpenByDefault,
    commitsSummary,
    railCommitRows,
    railWhere,
    type RailCommitRows,
    type RailWhere,
} from "./railcommits";
import {
    clearRailCommit,
    commitFilesKey,
    commitShas,
    keepRailCommit,
    loadRailCommitFiles,
    railCommitFilesAtom,
    railCommitSelectionAtom,
    toggleRailCommit,
    warmRailCommitFiles,
} from "./railcommitselect";
import { RailCommitsSection } from "./railcommitssection";
import {
    loadRailCommits,
    railCommitModeAtom,
    railCommitsAtom,
    railCommitsOpenAtom,
    setRailCommitMode,
    setRailCommitsOpen,
} from "./railcommitsstore";
import { RailCompactionLine, RailCompactionPane } from "./railcompactionline";
import { RailCouncilPane } from "./railcouncilpane";
import { useAgentCouncil } from "./railcouncilstore";
import { decidedPair, waitsOnYou } from "./raildecided";
import { RailDecidedPane } from "./raildecidedpane";
import { RailFilesView } from "./railfilesview";
import { RailAppIcon } from "./railiconpicker";
import { RAIL_ICON } from "./railicons";
import { RailInitiativePane } from "./railinitiativepane";
import { RailJarvisSlot } from "./railjarvisslot";
import { RailMeters } from "./railmeters";
import { RAIL_ROW, RAIL_ROW_ACTION } from "./railrow";
import { clearRailSectionRequest, railSectionRequestAtom } from "./railsection";
import { ServersSection, ServerStopButton } from "./railservers";
import {
    loadRailForAgent,
    railChangesRangeAtom,
    railCwdsAtom,
    railStateAtom,
    railVisibleAtom,
    rereadsOnState,
    type RailChangesRange,
} from "./railstore";
import { RailTranscript } from "./railtranscript";
import { UploadsSection } from "./railuploads";
import { openVerifyTile, useAgentVerify, VerifyTile } from "./railverify";
import { agentProject, endedRowRunId, isFinishedRowId, roleRunId } from "./runlineage";
import { useRunInfo } from "./runlineagestore";
import { NeedsYouSection, RunSection, TaskSection, useRunAsks } from "./runrailsections";
import { SubLabel } from "./sectionlabel";
import { servicesAtom } from "./servicesstore";
import { SUBAGENT_STATE_COLOR } from "./session-models/sessionviewmodel";
import { SessionSection } from "./sessionsection";
import { spendHeadline } from "./sessionusage";
import { anyBusy } from "./sidechatmodel";
import { loadSideChats, usePendingQuote, useSideChats } from "./sidechatstore";
import { StatusDot } from "./statusdot";
import {
    backgroundTasksAtomFor,
    focusSubagentAtom,
    openSubagent,
    stopBackgroundTask,
    subagentsAtomFor,
} from "./subagentsstore";
import type { BackgroundTask } from "./transcriptprojection";
import { loadSessionUsage, sessionUsageAtom, UsageUnavailable } from "./transcriptusagestore";
import { pickAndAttach } from "./uploadsingest";
import { uploadsAtom } from "./uploadsstore";
import { fmt } from "./usagestats";
import { verifyTile } from "./verifymodel";

const GAUGE_TEXT: Record<"ok" | "warn" | "hot", string> = {
    ok: "text-accent",
    warn: "text-warning",
    hot: "text-error",
};

const RailFilesCap = 8; // a 296px rail can't show a large worktree; the summary line under it counts them all
const USAGE_REFRESH_MS = 15_000;
// the Commits section's first read: it draws its skeleton (or its failure) with no rows yet
const EMPTY_COMMITS: RailCommitRows = { rows: [], count: 0, more: false };

// A fact line of the session block, under its token usage: the project, the branch and the worktree the agent
// works in, its model, or a subagent's state.
function DetailLine({
    label,
    title,
    clipStart,
    children,
}: {
    label: string;
    title?: string;
    // clipStart elides the start of a long value instead of its end, for a path whose tail names it
    clipStart?: boolean;
    children: React.ReactNode;
}) {
    return (
        <div className="flex min-w-0 items-baseline gap-[10px]">
            <span className="w-[52px] shrink-0 text-[12px] text-muted">{label}</span>
            <span
                title={title}
                dir={clipStart ? "rtl" : undefined}
                className="min-w-0 flex-1 truncate text-left text-[11.5px] font-medium tabular-nums text-secondary"
            >
                {clipStart ? <bdi dir="ltr">{children}</bdi> : children}
            </span>
        </div>
    );
}

const RESET_BTN =
    "flex-none cursor-pointer rounded-[6px] px-[6px] py-[2px] text-[10.5px] font-semibold text-accent-soft hover:bg-surface-hover";

// the folder a file sits in: the path up to its last separator, null for a bare name
function dirOf(path: string): string | null {
    const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
    return i > 0 ? path.slice(0, i) : null;
}

const RING_R = 6;
const RING_C = 2 * Math.PI * RING_R;

// ContextRing is the context window as a 16px ring, filled clockwise from the top in its level's color
function ContextRing({ pct, level }: { pct: number; level: "ok" | "warn" | "hot" }) {
    const reduce = useReducedMotion();
    const filled = Math.min(100, Math.max(0, pct)) / 100;
    return (
        <svg
            width={16}
            height={16}
            viewBox="0 0 16 16"
            aria-hidden
            className={cn("shrink-0 -rotate-90", GAUGE_TEXT[level])}
        >
            <circle cx={8} cy={8} r={RING_R} fill="none" strokeWidth={2.5} className="stroke-border" />
            <circle
                cx={8}
                cy={8}
                r={RING_R}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeDasharray={RING_C}
                strokeDashoffset={RING_C * (1 - filled)}
                style={{ transition: reduce ? undefined : `stroke-dashoffset ${MOTION.durMacro}s ${easeFluidCss}` }}
            />
        </svg>
    );
}

// FactsLine is the session's facts, project · branch · model, with no labels: the branch carries its icon and each
// value's tooltip names it in full. The project and branch truncate first; the model keeps its width up to 45%, which
// a session that used several models can reach. In a linked worktree the branch moves to a second line beside the
// worktree's short name, so the project keeps its width; run ids in both read as 8 digits (shortIds).
function FactsLine({
    project,
    branch,
    model,
    worktree,
}: {
    project: string;
    branch?: string;
    model: string;
    worktree?: { name: string; path: string };
}) {
    const dot = <span className="flex-none text-ink-faint">·</span>;
    const line = "flex min-w-0 items-center gap-[6px] text-[11.5px] font-medium text-secondary";
    const branchEl = branch ? (
        <span title={`Branch ${branch}`} className="flex min-w-0 items-center gap-[3px]">
            <GitBranch size={11} aria-hidden className="flex-none text-muted" />
            <span className="truncate">{shortIds(branch)}</span>
        </span>
    ) : null;
    return (
        <>
            <div data-rail-facts className={line}>
                <span title={project ? `Project ${project}` : undefined} className="min-w-0 truncate">
                    {project || "—"}
                </span>
                {branchEl && !worktree ? (
                    <>
                        {dot}
                        {branchEl}
                    </>
                ) : null}
                {model ? (
                    <>
                        {dot}
                        <span title={`Model ${model}`} className="max-w-[45%] flex-none truncate">
                            {model}
                        </span>
                    </>
                ) : null}
            </div>
            {worktree ? (
                <div data-rail-worktree className={line}>
                    {branchEl ? (
                        <>
                            {branchEl}
                            {dot}
                        </>
                    ) : null}
                    <span title={`Worktree ${worktree.path}`} className="flex min-w-0 items-center gap-[3px]">
                        <FolderTree size={11} aria-hidden className="flex-none text-muted" />
                        <span className="truncate">{worktree.name}</span>
                    </span>
                </div>
            ) : null}
        </>
    );
}

// RailWhereLine is the Changes tab's first line: where its diff is measured, branch · worktree (a linked worktree's short
// name) or branch · project · main checkout. The tooltip carries the full path.
function RailWhereLine({ where }: { where: RailWhere }) {
    const dot = <span className="flex-none text-ink-faint">·</span>;
    return (
        <div
            data-rail-changes-where
            title={where.path}
            className="mb-[8px] flex min-w-0 items-center gap-[6px] text-[11.5px] font-medium text-secondary"
        >
            {where.branch ? (
                <>
                    <span className="flex min-w-0 items-center gap-[3px]">
                        <GitBranch size={11} aria-hidden className="flex-none text-muted" />
                        <span className="truncate">{shortIds(where.branch)}</span>
                    </span>
                    {dot}
                </>
            ) : null}
            {where.kind === "worktree" ? (
                <span className="flex min-w-0 items-center gap-[3px]">
                    <FolderTree size={11} aria-hidden className="flex-none text-muted" />
                    <span className="truncate">{where.place}</span>
                </span>
            ) : (
                <>
                    <span className="flex min-w-0 items-center gap-[3px]">
                        <Folder size={11} aria-hidden className="flex-none text-muted" />
                        <span className="truncate">{where.place}</span>
                    </span>
                    {dot}
                    <span className="flex-none text-muted">main checkout</span>
                </>
            )}
        </div>
    );
}

// ContextLine is the session block's head row: the context window (ring, percent and the tokens in it), with its note
// in the tooltip. Only a live turn reports it, so the row is left out while it is unknown (asleep, or after a restart)
// rather than drawn empty; the spend sits on the tokens bar's row, which the transcript always has.
function ContextLine({ pct, max }: { pct: number; max?: number }) {
    const level = contextLevel(pct, max);
    const tokens = contextTokens(pct, max);
    const note = contextNote(pct, max);
    return (
        <span
            data-rail-status
            title={`Context window ${Math.round(pct)}%${tokens ? ` (${tokens} tokens)` : ""}${note ? ` · ${note}` : ""}`}
            className="flex min-w-0 items-center gap-[7px]"
        >
            <ContextRing pct={pct} level={level} />
            <span className={cn("text-[12px] font-semibold tabular-nums", GAUGE_TEXT[level])}>{Math.round(pct)}%</span>
            <span className="truncate text-[11px] tabular-nums text-muted">
                {tokens ? `· ${tokens} in context` : "of context"}
            </span>
        </span>
    );
}

// Compact and Clear, on the session block's Breakdown row: they shrink what every turn re-reads
function ResetActions({ onReset }: { onReset: (cmd: string) => void }) {
    return (
        <div className="flex gap-[4px]">
            <button
                type="button"
                onClick={() => onReset("/compact\r")}
                title="summarize the conversation so far and keep going from the summary"
                className={RESET_BTN}
            >
                Compact
            </button>
            <button
                type="button"
                onClick={() => onReset("/clear\r")}
                title="start a fresh conversation; /resume brings this one back"
                className={RESET_BTN}
            >
                Clear
            </button>
        </div>
    );
}

// RailStrip is the collapsed rail's expand control: the chevron and a badge for questions waiting on you. The context
// window is not drawn here: the Chat's status bar shows it, and the strip's meters under it (railmeters.tsx) are the
// machine's and the account's.
function RailStrip({ needs }: { needs: number }) {
    return (
        <span className="relative block h-[18px] w-[18px]">
            <span className="flex h-[18px] w-[18px] items-center justify-center">
                <ChevronLeft size={18} aria-hidden />
            </span>
            <AnimatePresence initial={false}>
                {needs > 0 ? (
                    <motion.span
                        key="needs"
                        variants={popoverReveal}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        className="absolute -right-[8px] -top-[6px] flex h-[16px] min-w-[16px] items-center justify-center rounded-[8px] border-2 border-surface bg-warning px-[3px] text-[10.5px] font-bold tabular-nums leading-none text-on-warning"
                    >
                        {needs}
                    </motion.span>
                ) : null}
            </AnimatePresence>
        </span>
    );
}

function FileRow({
    status,
    path,
    adds,
    dels,
    counted = true,
    onClick,
}: {
    status: string;
    path: string;
    adds: number;
    dels: number;
    counted?: boolean; // false: the line counts are not read, so none is drawn
    onClick?: () => void;
}) {
    const body = (
        <>
            <span className={cn("flex-none font-bold", statusColor(status))}>{status}</span>
            <span className="min-w-0 flex-1 truncate">{path}</span>
            {counted ? <span className="flex-none text-[10.5px] tabular-nums text-diff-added">+{adds}</span> : null}
            {counted && dels > 0 ? (
                <span className="flex-none text-[10.5px] tabular-nums text-diff-removed">−{dels}</span>
            ) : null}
        </>
    );
    const cls =
        "flex items-center gap-[8px] rounded-sm px-[5px] py-[3px] text-left text-[11.5px] font-medium text-secondary";
    if (!onClick) {
        return <div className={cls}>{body}</div>;
    }
    return (
        <button
            type="button"
            data-rail-file-row={path}
            onClick={onClick}
            className={cn(cls, "cursor-pointer hover:bg-surface-hover hover:text-primary")}
        >
            {body}
        </button>
    );
}

// running is the sidebar row's background dot: the same green and slow pulse, so the two read as one state
const BG_DOT: Record<BgTaskLabel, string> = {
    running: "bg-working pulse-dot-slow",
    completed: "bg-success",
    failed: "bg-error",
    stopped: "bg-muted",
    unknown: "bg-muted",
};

// A background command, as Claude Desktop's panel has it: a card with its status dot, what it is for and how long it
// ran (a running one counts up), and a chevron. A click opens it in place: the command whole, then the end of its output
// in its program's colours (BackgroundTaskTail, re-read while it runs), and Open full view, which opens the output file in
// the panel's File tab with its Live toggle. A running one has a Stop on its card (two clicks), which ends its process
// and what it started.
function BackgroundTaskRow({
    task,
    live,
    now,
    blockId,
    onOpen,
    onStop,
}: {
    task: BackgroundTask;
    live: boolean;
    now: number;
    blockId: string | undefined; // the agent's terminal while it is live: whose Resource Manager group holds the task
    onOpen?: () => void;
    onStop?: () => void;
}) {
    const [open, setOpen] = useState(false);
    const label = bgTaskStatusLabel(task.status, live);
    const elapsed = bgTaskElapsed(task, now);
    const running = label === "running";
    // what the command and everything it started hold, Git Bash's out-of-job processes included (bgTaskRamBytes)
    const ram = useAtomValue(bgTaskRamAtom(running && task.monitor !== true ? blockId : undefined, task));
    const Chevron = open ? ChevronDown : ChevronRight;
    return (
        <div
            data-bg-task={task.toolUseId}
            data-bg-task-open={open || undefined}
            className="rounded-[8px] bg-surface-raised"
        >
            <div className="flex items-center pr-[9px]">
                <button
                    type="button"
                    aria-expanded={open}
                    title={`${task.command ?? task.label}\n\n${label}`}
                    onClick={() => setOpen(!open)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-[9px] rounded-[8px] px-[11px] py-[8px] text-left hover:bg-surface-hover"
                >
                    <Chevron size={12} strokeWidth={2} aria-hidden className="shrink-0 text-muted" />
                    <span className={cn("h-[6px] w-[6px] shrink-0 rounded-full", BG_DOT[label])} />
                    <span className="min-w-0 flex-1 truncate text-[11.5px] text-secondary">{task.label}</span>
                    {ram != null ? (
                        <span
                            data-bg-task-ram=""
                            className={cn(
                                "whitespace-nowrap text-[10.5px] tabular-nums",
                                ram.warn ? "text-warning" : "text-muted"
                            )}
                        >
                            {ram.label}
                        </span>
                    ) : null}
                    <span className="whitespace-nowrap text-[10.5px] tabular-nums text-muted">
                        {elapsed !== "" ? elapsed : label}
                    </span>
                </button>
                {onStop != null ? <ServerStopButton confirmLabel="Stop" onStop={onStop} /> : null}
            </div>
            {open ? (
                <div className="flex flex-col gap-[7px] px-[11px] pb-[10px]">
                    {task.command != null && task.command !== task.label ? (
                        <div className="whitespace-pre-wrap break-words font-mono text-[10.5px] text-muted">
                            <span className="select-none text-ink-faint">$ </span>
                            {task.command}
                        </div>
                    ) : null}
                    {task.outputFile != null ? <BackgroundTaskTail path={task.outputFile} running={running} /> : null}
                    {onOpen != null ? (
                        <button
                            type="button"
                            onClick={onOpen}
                            className="flex cursor-pointer items-center gap-[5px] self-start text-[10.5px] text-muted hover:text-primary"
                        >
                            <ArrowUpRight size={11} strokeWidth={2} aria-hidden />
                            Open full view
                        </button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

// The Background tasks section: Running, then Finished, each with its count, newest first (bgTaskGroups). Finished folds
// away on a click on its heading, as Claude Desktop's does; it starts open.
function BackgroundTaskGroups({
    tasks,
    live,
    row,
}: {
    tasks: BackgroundTask[];
    live: boolean;
    row: (t: BackgroundTask) => ReactNode;
}) {
    const [finishedOpen, setFinishedOpen] = useState(true);
    const { running, finished } = bgTaskGroups(tasks, live);
    const heading = "flex items-center gap-[5px] px-[2px] text-[10.5px] font-medium text-muted";
    return (
        <div className="flex flex-col gap-[7px]">
            {running.length > 0 ? (
                <>
                    <div data-bg-group="running" className={heading}>
                        Running <span className="tabular-nums">{running.length}</span>
                    </div>
                    {running.map(row)}
                </>
            ) : null}
            {finished.length > 0 ? (
                <>
                    <button
                        type="button"
                        data-bg-group="finished"
                        aria-expanded={finishedOpen}
                        onClick={() => setFinishedOpen(!finishedOpen)}
                        className={cn(
                            heading,
                            "cursor-pointer self-start hover:text-secondary",
                            running.length > 0 && "mt-[5px]"
                        )}
                    >
                        {finishedOpen ? (
                            <ChevronDown size={11} strokeWidth={2} aria-hidden />
                        ) : (
                            <ChevronRight size={11} strokeWidth={2} aria-hidden />
                        )}
                        Finished <span className="tabular-nums">{finished.length}</span>
                    </button>
                    {finishedOpen ? finished.map(row) : null}
                </>
            ) : null}
        </div>
    );
}

// FinishedNote is the line over a finished row's list: the commit it was read from, or why it is only the sealed files
function FinishedNote({ note }: { note: NonNullable<ReturnType<typeof finishedNote>> }) {
    return (
        <p data-rail-finished-note className="m-0 mb-[8px] text-[11.5px] leading-[1.5] text-muted">
            {note.before}
            {note.commit ? <span className="font-mono text-[11px] text-ink-mid">{note.commit}</span> : null}
            {note.after}
        </p>
    );
}

// SealedFiles lists what a done task's run recorded it changed. The worktree is gone, so there is no diff to open;
// `note` says why the commit's own list is not drawn instead.
function SealedFiles({ files, note }: { files: EvidenceFile[]; note?: ReturnType<typeof finishedNote> }) {
    const noteLine = note != null ? <FinishedNote note={note} /> : null;
    if (files.length === 0) {
        return (
            <>
                {noteLine}
                <div className="text-[11.5px] text-muted">No changes</div>
            </>
        );
    }
    const changes = files.map((f) => ({ path: f.path, status: f.stat, adds: f.add, dels: f.del }));
    const { shown } = capFiles(changes, RailFilesCap);
    return (
        <>
            {noteLine}
            <div className="flex flex-col gap-[7px]">
                {shown.map((f) => (
                    <FileRow key={f.path} status={f.status} path={f.path} adds={f.adds} dels={f.dels} />
                ))}
            </div>
            <div className="mt-[8px] text-[10.5px] tabular-nums text-muted">{filesSummary(changes)}</div>
        </>
    );
}

// Session | Branch above Files changed, offered on a branch off the default one: this session's changes, or everything
// the branch carries against the default branch (committed or not)
function ChangesRangeSwitch({
    value,
    base,
    onChange,
    disabled,
}: {
    value: RailChangesRange;
    base: string;
    onChange: (r: RailChangesRange) => void;
    // commit mode lists what is not committed yet, whichever range was chosen: the choice waits
    disabled?: boolean;
}) {
    const opt = (r: RailChangesRange, label: string, title: string) => (
        <button
            type="button"
            role="radio"
            aria-checked={value === r}
            data-changes-range={r}
            title={title}
            disabled={disabled}
            onClick={() => onChange(r)}
            className={cn(
                "min-w-0 flex-1 truncate rounded-[5px] border-0 px-[8px] py-[2px] text-[10.5px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                disabled
                    ? "cursor-default bg-transparent text-ink-faint"
                    : value === r
                      ? "cursor-pointer bg-surface-raised text-primary"
                      : "cursor-pointer bg-transparent text-muted hover:text-secondary"
            )}
        >
            {label}
        </button>
    );
    return (
        <div
            role="radiogroup"
            aria-label="Changes to list"
            aria-disabled={disabled || undefined}
            title={disabled ? "Commit or cancel first: committing lists what is not committed yet" : undefined}
            className="mb-[8px] flex gap-[2px] rounded-[7px] border border-border p-[2px]"
        >
            {opt("session", "Session", "What changed since this session started")}
            {opt("branch", `Branch vs ${base}`, `Everything this branch carries against ${base}, committed or not`)}
        </div>
    );
}

// opens commit mode: beside View diff under the listed files, or alone under "No changes" when the range lists none but the
// working tree still has uncommitted files
function RailCommitOpenButton({ onClick }: { onClick: () => void }) {
    return (
        <button
            type="button"
            data-rail-commit-open
            onClick={onClick}
            title="Tick files and commit them here"
            className="cursor-pointer rounded-[6px] border border-edge-mid bg-surface-raised px-[8px] py-[2px] text-[10.5px] font-semibold text-ink-hi hover:border-edge-strong"
        >
            Commit…
        </button>
    );
}

// the commit's files that are not the done task's own, under the other tasks it landed; they open like any rail change
function AlsoInCommit({
    range,
    files,
    onOpen,
}: {
    range: FinishedRange;
    files: { path: string; status: string; adds: number; dels: number }[];
    onOpen: (path: string) => void;
}) {
    const tasks = otherLanded(range);
    return (
        <div data-rail-also className="mt-[4px] flex flex-col gap-[7px]">
            <div className="text-[11.5px] text-muted">
                {tasks.length > 0
                    ? tasks.map((t) => <div key={t.id}>{`Also in this commit · ${t.id} ${t.label}`.trim()}</div>)
                    : "Also in this commit"}
            </div>
            {files.map((f) => (
                <FileRow
                    key={f.path}
                    status={f.status}
                    path={f.path}
                    adds={f.adds}
                    dels={f.dels}
                    onClick={() => onOpen(f.path)}
                />
            ))}
        </div>
    );
}

// What the agent's shell calls may have changed beside the listed files (agentedits.ts): one line under a list of its own
// edits, or, with none, in the list's place with the way to every file changed since the session started
function ShellEditsLine({ shell, onOpenSession }: { shell: ShellEdits; onOpenSession: () => void }) {
    return (
        <div data-rail-shell-edits className="text-[11.5px] text-muted">
            {shellEditsNote(shell)}
            {shell.sinceStart != null ? (
                <div className="mt-[6px] flex justify-end">
                    <button
                        type="button"
                        data-rail-shell-session
                        onClick={onOpenSession}
                        title="Open them on Diff, whoever changed them"
                        className="inline-flex cursor-pointer items-center gap-[3px] rounded-[7px] px-[6px] py-[3px] text-[10.5px] font-semibold tabular-nums text-accent-soft hover:bg-surface-hover"
                    >
                        {sinceStartLabel(shell.sinceStart)}
                        <ArrowUpRight size={11} aria-hidden />
                    </button>
                </div>
            ) : null}
        </div>
    );
}

function FilesChangedList({
    files,
    summary,
    onOpen,
    onViewDiff,
    onCommit,
    viewDiffLabel = "View diff",
    counted = true,
}: {
    files: { path: string; status: string; adds: number; dels: number }[];
    summary: string;
    onOpen: (path: string) => void;
    onViewDiff: () => void;
    // opens commit mode; offered while there is something to commit
    onCommit?: () => void;
    // the button's name: a finished row's list opens the Diff surface on its range
    viewDiffLabel?: string;
    counted?: boolean;
}) {
    return (
        <>
            <div className="flex flex-col gap-[7px]">
                {files.map((f) => (
                    <FileRow
                        counted={counted}
                        key={f.path}
                        status={f.status}
                        path={f.path}
                        adds={f.adds}
                        dels={f.dels}
                        onClick={() => onOpen(f.path)}
                    />
                ))}
            </div>
            <div className="mt-[8px] flex items-center gap-[10px] text-[10.5px] tabular-nums">
                <span className="text-muted">{summary}</span>
                <span className="flex-1" />
                {onCommit ? <RailCommitOpenButton onClick={onCommit} /> : null}
                <button
                    type="button"
                    onClick={onViewDiff}
                    className="inline-flex cursor-pointer items-center gap-[3px] rounded-[7px] px-[6px] py-[3px] font-semibold text-accent-soft hover:bg-surface-hover"
                >
                    {viewDiffLabel}
                    <ArrowUpRight size={11} aria-hidden />
                </button>
            </div>
        </>
    );
}

// The chip over a selected commit's list: which commit the tab shows alone, how many files it holds (once read) and the way
// back to the whole range
function CommitChip({
    sha,
    files,
    total,
    onShowAll,
}: {
    sha: string;
    files: number | null; // null while its files are read, or when the read failed
    total: number; // the range's own file count
    onShowAll: () => void;
}) {
    return (
        <div
            data-rail-commit-chip
            className="mb-[8px] flex min-w-0 items-center gap-[8px] rounded-[8px] border border-border bg-surface py-[3px] pl-[10px] pr-[4px] text-[11.5px]"
        >
            <span className="min-w-0 flex-1 truncate tabular-nums text-secondary">
                Only <span className="font-mono text-ink-hi">{sha.slice(0, 7)}</span>
                {files != null ? ` · ${files} ${files === 1 ? "file" : "files"}` : ""}
            </span>
            <button
                type="button"
                data-rail-commit-show-all
                onClick={onShowAll}
                className="flex-none cursor-pointer rounded-[6px] px-[7px] py-[3px] text-[11px] font-semibold tabular-nums text-accent-soft hover:bg-surface-hover"
            >
                Show all {total}
            </button>
        </div>
    );
}

// a selected commit's file read that failed: git's own message, and the way to read it again
function CommitFilesFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
    return (
        <div
            role="alert"
            data-rail-commit-files-failed
            className="flex items-start gap-[8px] rounded-[8px] border border-edge-mid bg-surface px-[10px] py-[8px]"
        >
            <CircleAlert size={13} aria-hidden className="mt-[1px] flex-none text-error" />
            <div className="min-w-0 flex-1">
                <div className="text-[11.5px] font-semibold text-ink-hi">Couldn't read this commit's files</div>
                <div className="mt-[2px] break-words text-[10.5px] text-muted">{message}</div>
            </div>
            <button
                type="button"
                data-rail-commit-files-retry
                onClick={onRetry}
                className="flex-none cursor-pointer rounded-[6px] border border-edge-mid bg-surface-raised px-[8px] py-[3px] text-[11px] font-semibold text-ink-hi hover:border-edge-strong"
            >
                Retry
            </button>
        </div>
    );
}

export function AgentDetailsRail({ model, agent }: { model: AgentsViewModel; agent: AgentVM }) {
    // the panel starts right under the app bar; with the agent's header in the bar the bar draws no line of its own, so the
    // panel gets one on its top (its folded strip too)
    const barHeader = useAtomValue(headerInBarAtom);
    const subs = useAtomValue(subagentsAtomFor(agent.id)) ?? [];
    const bgTasks = useAtomValue(backgroundTasksAtomFor(agent.id)) ?? [];
    const machineServers = useAtomValue(machineServersReadingAtom).servers;
    const focusSub = useAtomValue(focusSubagentAtom);
    const sub = focusSub?.parentId === agent.id ? focusSub : null;
    const subVM = sub ? subs.find((s) => s.id === sub.agentId) : undefined;
    const lineage = useAtomValue(model.lineageAtom);
    const agents = useAtomValue(model.agentsAtom);
    const usage = agent.usage;
    const ctxPct = usage?.contextpct;
    const railState = useAtomValue(railStateAtom);
    const changesRange = useAtomValue(railChangesRangeAtom);
    // an agent's uploads are keyed by its terminal block (uploadsstore.ts); one with no terminal has none
    const uploads = useAtomValue(uploadsAtom(agent.blockId ?? ""));
    const cacheStatus = useAtomValue(agentCacheStatusAtom);
    const sessionUsage = useAtomValue(sessionUsageAtom);
    const now = useAtomValue(model.nowAtom);
    const role = lineage.roles[agent.id];
    const roleRun = role ? lineage.runs[roleRunId(role)] : undefined;
    const asks = useRunAsks(roleRun);
    const yours = asks.filter(
        (a) =>
            a.owner === ASK_OWNER_USER &&
            (role?.kind === "lead" || (role?.kind === "worker" && a.taskid === role.taskId))
    );
    const endedWorker = useAtomValue(model.endedWorkerAtom);
    const ended = endedWorker?.agent.id === agent.id ? endedWorker : undefined;
    // a finished row (a done task's worker, the ended verifier) lists the commit its work landed as (finishedRowRange).
    // The run records that commit after the row exists, so the key changes when it does and the list is read again
    const finishedRunId = isFinishedRowId(agent.id) ? endedRowRunId(agent.id) : undefined;
    const finishedKey = finishedRowKey(agent.id, useRunInfo(finishedRunId ?? null).run);
    const finishedRange = railState?.finished?.rowId === agent.id ? railState.finished.range : undefined;
    // the task's own files, which its run sealed, first; the commit's others after them
    const finishedFiles = useMemo(
        () => splitFinished(railState?.changes?.files ?? [], ended?.files.map((f) => f.path) ?? []),
        [railState?.changes, ended?.files]
    );
    // the agent's initiative, read again as the agent works: a plan it proposes lands there. The Initiative tab's dot
    // and its Plan to review section (railinitiativepane.tsx) read that; the read also ends the decided rows the section
    // holds for Undo
    useInitiativeReread(agent.effortId, agent.state, true);
    const planReview = usePlanReview(agent.effortId);
    const railRequest = useAtomValue(railSectionRequestAtom)[agent.id];
    const artifacts = artifactsView(useAtomValue(canvasStateAtom(agent.id)));
    const panels = useAtomValue(railPanelsAtom);
    const defaultTab = useAtomValue(railTabDefaultAtom);
    // the Files tab lists the agent's worktree: it needs a resolved cwd, and a subagent's interior has no worktree of its
    // own. The cwd is this agent's last resolved one, not railState's, which is empty or another agent's for the moment
    // after a switch: reading that, a switch to an agent left on Files slid to Overview's width and back
    const agentCwd = useAtomValue(railCwdsAtom)[agent.id] ?? null;
    // the context breakdown is read and kept per folder: this agent's, never railState's (another agent's for a moment
    // after a switch)
    const ctxCwd = agentCwd ?? agent.cwd ?? null;
    const ctxState = useAtomValue(ctxBreakdownAtom(ctxCwd ?? ""));
    const treeCwd = sub == null ? agentCwd : null;
    const hasTree = treeCwd != null;
    // the Transcript tab reads the agent's own transcript, so it stays while a subagent's interior is open. A sleeping
    // agent has none: its conversation already shows in the terminal's place (chatpane.tsx for a Claude agent,
    // sleepingtranscript.tsx for another harness), and the tab comes back on wake. Nor does an agent showing Chat: the conversation is the cell's, and the tab comes back with Terminal
    const chatShown = useChatMode(agent) === "chat";
    // asleep too: the cell shows Chat then, and its box takes files
    const chatBox = useChatShown(agent);
    const hasTranscript = !!agent.transcriptPath && !agent.sleeping && !chatShown;
    // the council this agent started, whose chat the Council tab shows; a subagent's interior shows its parent's
    const council = useAgentCouncil(agent);
    // The agent's side chats (the Ask tab): there once its block has a chat, or while a passage waits to be asked about
    // (Chat's `a`, which stages it without writing a chat, so changing your mind leaves no tab after a restart), or while
    // a question is on its way (the passage stays staged until the answer, which brings the chat). The
    // chats are read from wavesrv once per block, so ones kept over a restart bring the tab back. An agent with no block
    // (an ended session) has none. The tab wears the working dot while a turn of any of its chats runs, for the person
    // on another tab
    const askChats = useSideChats(agent.blockId);
    const askQuote = usePendingQuote(agent.blockId);
    const askSending = useAskSending(agent.blockId);
    const hasAsk = agent.blockId != null && (askChats.length > 0 || askQuote != null || askSending);
    const askDotClass = anyBusy(askChats) ? ASK_DOT_RUNNING : null;
    useEffect(() => {
        if (agent.blockId) {
            // never rejects: a read that failed is logged and asked again next time
            void loadSideChats(agent.blockId);
        }
    }, [agent.id, agent.blockId]);
    // what the agent has, which sets the tabs the strip draws: Brainstorm while a brainstorm is attached, Initiative
    // while the agent is linked to one. Both are the agent's own, so they stay while a subagent's interior is open
    const brainstormState = useAtomValue(brainstormAtom(agent.id));
    const hasBrainstorm = brainstormState != null;
    // the Brainstorm tab's dot, the header's own (brainstormTabDot): amber while the agent asks through the brainstorm,
    // else the accent while a board is new. Opening the tab takes no board as seen, so `shown` is never passed
    const brainstormFile = shownBrainstormFile(brainstormState);
    const brainstormDot = brainstormTabDot(
        useAtomValue(brainstormBandAtom(agent.id))?.newCount ?? 0,
        brainstormFile != null && waitsOnUser(brainstormFile) && agent.state === "asking",
        false
    );
    const brainstormDotClass = brainstormDot == null ? null : RAIL_DOT[brainstormDot];
    const initiativeDotClass = planReview.proposed > 0 ? RAIL_DOT.asking : null;
    // the pair this agent is in, as the working agent or as a judge (an agent is in at most one), else the newest it was
    // in: the Decided tab shows while there is one, read-only once that pair has ended, so a D item the agent names later
    // can still be looked up. Its dot is amber while an item of a live pair waits on the person's answer
    const inPair = usePairOf(agent.id);
    const shownPair = decidedPair(inPair?.pair, useRelayPairs(agent.id));
    const pairView = usePairView(shownPair?.id ?? null);
    const decidedDotClass =
        shownPair != null && !shownPair.ended && waitsOnYou(pairView?.decided) ? RAIL_DOT.asking : null;
    // English study mode's tab: every Claude agent has it. Its dot reads the study state, which the strip and the folded
    // rail's icon both need whichever tab is on show, so the read is made here
    const hasStudy = hasStudyTab(agent);
    const studyDotClass = useStudyTabDot(hasStudy) ? RAIL_DOT.new : null;
    // the pinned app open in the rail (railappopen.ts): one for every agent's panel, there while it stays pinned. Not on
    // the app's own terminal, whose centre already shows its page: one page cannot sit in two places
    const railAppId = useAtomValue(railAppAtom);
    const railPins = useAtomValue(railPinsAtom);
    const services = useAtomValue(servicesAtom);
    const railApp = services == null ? null : appSurfaceService(railAppId, railPins, services);
    const appService = railApp != null && railApp.tabid !== agent.id ? railApp : null;
    // the agent's own localhost page (pagestore.ts openPage), there while it has one open
    const page = useAtomValue(pagesAtom)[agent.id];
    const has: RailHas = {
        agent: true,
        tree: hasTree,
        transcript: hasTranscript,
        ask: hasAsk,
        council: council != null,
        brainstorm: hasBrainstorm,
        initiative: agent.effortId != null,
        decided: shownPair != null,
        study: hasStudy,
        app: appService != null,
        page: page != null,
    };
    // only a live pair opens the panel on Decided: an agent whose pair ended long ago keeps its own tab
    const contextHas: RailHas = { ...has, decided: inPair != null };
    // an agent whose tab the person has not set opens on its brainstorm, else its initiative (contextPanel): drawn from
    // this render, then stored so the keys and the next write start from it
    const autoPanel = contextPanel(panels[agent.id], defaultTab, contextHas);
    const panel = autoPanel ?? panelFor(panels, agent.id, defaultTab);
    const autoTab = autoPanel?.tab ?? null;
    useEffect(() => {
        if (autoTab != null) {
            applyContextPanel(agent.id, contextHas);
        }
        // keyed on autoTab, not `has` (a new object each render): it changes exactly when `has` asks for another tab
    }, [agent.id, autoTab]);
    const shown = shownTab(panel, has);
    // Files keeps a dragged width of its own (780px by default, with the file beside the tree, or alone, or the empty
    // state: opening the first file never changes it); Council, Ask, Summary and Changes share one, Transcript keeps its
    // own, and so does Brainstorm (the question being answered, wider by default); each shows the resize grip
    // (wideTabOf). Overview, Decided, Initiative and Study share one fixed width as their own. While the panel stays open
    // on this agent a tab switch never makes it narrower: it shows the wider of the width it had and the new tab's own
    // (holdRailWidth), and a drag of the grip moves both
    const wideTab: ResizableTab = wideTabOf(shown) ?? "wide";
    const fixedWidth = wideTabOf(shown) == null;
    const wide = useWideWidth(wideTab);
    // tell Chat what this rail draws and whose it is (railShows reads it, with the rail's visibility): it clears the atom
    // on the way out, but only while the atom still holds its own value, so a rail that took over meanwhile (another
    // agent's, one mounted before this one unmounted) keeps what it published
    useEffect(() => {
        globalStore.set(railShownAtom, { owner: agent.id, tab: shown });
    }, [agent.id, shown]);
    useEffect(
        () => () => {
            const cur = globalStore.get(railShownAtom);
            if (cur != null && cur.owner === agent.id) {
                globalStore.set(railShownAtom, null);
            }
        },
        [agent.id]
    );
    const openTab = activeFile(panel);
    const fileRef = openTab?.current ?? null;
    const railVisible = useAtomValue(railVisibleAtom);
    // the width the panel shows: what the Files view, its tree and the grip read
    const ownWidth = fixedWidth ? RAIL_OVERVIEW_PX : wide.width;
    const { width: railWidth, release: releaseRailWidth } = useHeldRailWidth(
        agent.id,
        shown,
        ownWidth,
        wide.max,
        railVisible
    );
    // a double-click on a tab's icon: a width dragged past the tab's default goes back to it, and a held one is let go
    const narrowRail = () => {
        if (!fixedWidth) {
            const width = railWidthAtoms[wideTab];
            globalStore.set(width, narrowedWidth(globalStore.get(width), wideTab));
        }
        releaseRailWidth();
    };
    const showRail = () => globalStore.set(railVisibleAtom, true);
    // a subagent's interior and an ended session have no project of their own to read: nothing polls for them
    const polls = sub == null && ended == null;
    // Verify is the agent's own: an ended session, the final stage and a plain terminal have none. Read while a subagent's
    // interior is open too (the plan leaves its tile out), so coming back to the parent shows the tile where it was
    const verifyOn = ended == null && agent.blockId != null && agent.kind !== "terminal" && !isFinalStageId(agent.id);
    const { st: verifyState, cwd: verifyCwd } = useAgentVerify(agent, verifyOn);
    const verify = verifyTile(verifyOn ? verifyState : null, now);
    // whether the Agent surface is on screen: it stays mounted under the others, where a tab reads no patch and the
    // servers are not polled
    const surface = useAtomValue(model.surfaceAtom);
    const { servers, failed: serversFailed } = useDevServers(
        agent.id,
        polls ? (railState?.cwd ?? null) : null,
        polls ? agent.blockId : undefined,
        railVisible,
        surface === "agent"
    );

    useEffect(() => {
        fireAndForget(() => loadRailForAgent(agent));
    }, [agent.id, agent.transcriptPath, agent.blockId]);

    // and again, keeping the list on screen meanwhile: when a turn ends (what the agent just did to the worktree), when
    // Changes is opened, and when the window comes back (a commit made outside arcterm)
    const reread = () => fireAndForget(() => loadRailForAgent(agent, { silent: true }));
    const lastState = useRef({ id: agent.id, state: agent.state });
    useEffect(() => {
        const prev = lastState.current;
        lastState.current = { id: agent.id, state: agent.state };
        // a switch to another agent is the focus read's, above
        if (prev.id === agent.id && rereadsOnState(prev.state, agent.state)) {
            reread();
        }
    }, [agent.id, agent.state]);
    const finishedSeen = useRef({ id: agent.id, key: finishedKey });
    useEffect(() => {
        const seen = finishedSeen.current;
        finishedSeen.current = { id: agent.id, key: finishedKey };
        // the same row's commit arrived (its lane's tip merged, a new Final round): the list stays while it is read again
        if (seen.id === agent.id && seen.key !== finishedKey) {
            reread();
        }
    }, [agent.id, finishedKey]);
    const onChanges = shown === "changes";
    // the Changes tab's scroll box, which its hunks scroll a step's target into
    const changesScrollRef = useRef<HTMLDivElement>(null);
    const wasOnChanges = useRef(onChanges);
    useEffect(() => {
        // only on opening it: a rail mounted on Changes has the focus read
        if (onChanges && !wasOnChanges.current) {
            reread();
        }
        wasOnChanges.current = onChanges;
    }, [onChanges]);
    useEffect(() => {
        window.addEventListener("focus", reread);
        return () => window.removeEventListener("focus", reread);
    }, [agent.id, agent.transcriptPath, agent.blockId]);

    // re-read while focused: every turn writes the cache again, so a status read once at focus
    // counts down to "expired" under an agent that is still working
    useEffect(() => {
        fireAndForget(() => loadCacheStatusForAgent(agent.id, agent.transcriptPath));
        const refresh = setInterval(() => {
            fireAndForget(() => loadCacheStatusForAgent(agent.id, agent.transcriptPath, { silent: true }));
        }, USAGE_REFRESH_MS);
        return () => clearInterval(refresh);
    }, [agent.id, agent.transcriptPath]);

    // token usage follows the transcript in view: a subagent's own while its interior is open
    const usageId = sub ? `sub:${sub.agentId}` : agent.id;
    const usagePath = sub ? sub.transcriptPath : agent.transcriptPath;
    useEffect(() => {
        fireAndForget(() => loadSessionUsage(usageId, usagePath));
        const refresh = setInterval(() => {
            fireAndForget(() => loadSessionUsage(usageId, usagePath, { silent: true }));
        }, USAGE_REFRESH_MS);
        return () => clearInterval(refresh);
    }, [usageId, usagePath]);

    // Files changed lists this session's changes, or, on a branch off the default one, everything the branch carries
    const branchDiff = ended ? undefined : railState?.branchDiff;
    const onBranch = changesRange === "branch" && branchDiff != null;
    // Branch chosen and its list not read yet: the rail read only the base while Session showed (railstore.ts)
    const branchUnread = onBranch && branchDiff.changes == null;
    // the branch's list comes without line counts; they are read beside it and put on its rows when they land
    const branchListed = onBranch ? branchDiff.changes : null;
    const countsKey = onBranch && railState?.cwd ? branchCountsKey(railState.cwd, branchDiff.ref) : null;
    const storedCounts = useAtomValue(branchCountsAtom);
    const branchCounts = countsKey != null && storedCounts?.key === countsKey ? storedCounts : null;
    const branchNumstat = branchCounts?.status === "ready" ? branchCounts.numstat : null;
    const branchFiles = useMemo(
        () =>
            branchListed != null && branchNumstat != null
                ? countChanges(branchListed.files, branchNumstat).files
                : branchListed?.files,
        [branchListed, branchNumstat]
    );
    const uncounted = onBranch ? uncountedOf(branchCounts) : undefined;
    const changes = (onBranch ? branchFiles : railState?.changes?.files) ?? [];
    const readCounts = () => {
        if (railState?.cwd && onBranch) {
            fireAndForget(() => loadBranchCounts(railState.cwd, branchDiff.ref));
        }
    };
    // with each read of the list, while it is on screen: an unchanged branch costs the server only a status
    const countsShown = railVisible && surface === "agent" && (shown === "changes" || shown === "overview");
    useEffect(() => {
        if (countsShown && branchListed != null && branchListed.files.length > 0) {
            readCounts();
        }
    }, [countsShown, branchListed, countsKey]);
    useEffect(() => {
        if (branchUnread) {
            fireAndForget(() => loadRailForAgent(agent, { silent: true }));
        }
    }, [branchUnread, agent.id]);
    const { shown: shownFiles } = capFiles(changes, RailFilesCap);

    // the name the facts and the where line show: the project's label, else its key
    const project = useProjectLabel(agentProject(lineage, agents, agent));
    // the Changes tab's where line and Commits section: the commits are the files list's own range
    const where = railState && !ended ? railWhere(railState, project) : null;
    const range = railState && !ended ? commitRange(changesRange, railState) : null;
    const commitsState = useAtomValue(railCommitsAtom)[agent.id];
    const openChoice = useAtomValue(railCommitsOpenAtom)[agent.id];
    const uncommitted = useAtomValue(commitListAtom)[railState?.cwd ?? ""]?.changes.files.length ?? 0;
    // commit mode (railcommitbox.tsx): the tab lists what is uncommitted and pins the commit box to its foot
    const committing = useAtomValue(railCommitModeAtom)[agent.id] === true && !ended && railState?.cwd != null;
    const commitsKey = railState?.cwd && range ? `${railState.cwd}|${range.from}` : null;
    const commitsView =
        range && commitsState?.key === commitsKey
            ? railCommitRows(commitsState.commits, range, { head: commitsState.head, uncommitted, now: Date.now() })
            : null;
    // the commit row the person clicked (railcommitselect.ts): the tab shows that commit alone. The stored choice is kept
    // only while Session / Branch is the one it was made under and its sha is among the listed commits (null while they
    // load); commit mode takes the list, so it clears the choice too
    const storedCommit = useAtomValue(railCommitSelectionAtom)[agent.id];
    const commitFiles = useAtomValue(railCommitFilesAtom)[agent.id];
    const listedShas = commitsView != null && commitsState?.status === "ready" ? commitShas(commitsView) : null;
    const selectedCommit = ended || committing ? undefined : keepRailCommit(storedCommit, changesRange, listedShas);
    useEffect(() => {
        if (storedCommit != null && selectedCommit == null) {
            clearRailCommit(agent.id);
        }
    }, [storedCommit, selectedCommit, agent.id]);
    // the commit's own file list, drawn only for the commit and folder it was read for
    const commitFilesNow =
        selectedCommit != null &&
        railState?.cwd &&
        commitFiles?.key === commitFilesKey(railState.cwd, selectedCommit.sha)
            ? commitFiles
            : null;
    // what the live Changes tab reads (railchangesview.ts): the selected commit, the Branch view, or the session's list;
    // null without a folder
    const changesView: RailChangesView | null =
        ended || !railState?.cwd
            ? null
            : selectedCommit != null
              ? { kind: "commit", cwd: railState.cwd, sha: selectedCommit.sha, parent: selectedCommit.parent }
              : onBranch
                ? {
                      kind: "branch",
                      cwd: railState.cwd,
                      mergeBase: branchDiff.ref,
                      base: branchDiff.base,
                      branch: railState.branch || "HEAD",
                  }
                : {
                      kind: "session",
                      cwd: railState.cwd,
                      ref: railState.ref ?? "",
                      end: railState.end ?? "",
                      range: sessionRangeFor(agent.id, agent.agent),
                  };
    // the batch the Changes tab's line comments join: the Diff surface's own key for this agent, so a note made here and
    // one made there are one batch, sent by either bar. None for a finished row, which draws no comment layer
    const commentSource =
        changesView != null
            ? batchSourceFor(agentDiffScope(agent.id, agent.name, agent.agent), railState?.cwd, agent)
            : null;
    // read on Changes, and again whenever the rail's state is read again (a turn's end, Changes opened, the window back).
    // With no range (Session, no start recorded) there are no commits, but the uncommitted list still feeds Commit…
    useEffect(() => {
        const cwd = railState?.cwd;
        if (shown !== "changes" || !cwd || ended) {
            return;
        }
        if (range) {
            fireAndForget(() => loadRailCommits(agent.id, cwd, range.from));
        } else {
            fireAndForget(() => loadCommitList(cwd));
        }
    }, [shown, railState, range?.from, agent.id, ended]);
    // the selected commit's files: read once (a commit never changes), when the tab shows it
    useEffect(() => {
        const cwd = railState?.cwd;
        if (shown === "changes" && cwd && selectedCommit != null) {
            fireAndForget(() => loadRailCommitFiles(agent.id, cwd, selectedCommit));
        }
    }, [shown, railState?.cwd, selectedCommit?.sha, selectedCommit?.parent, agent.id]);

    // A path is only worth linking when the rail resolved a working directory to resolve it against.
    const openFileDiff = (path?: string) => {
        globalStore.set(model.focusIdAtom, agent.id);
        const scope = agentDiffScope(agent.id, agent.name, agent.agent);
        if (onBranch && railState?.cwd) {
            openBranchDiff(model, scope, railState.cwd, branchDiff.base, railState.branch || "HEAD");
            return;
        }
        openDiff(model, scope, railState?.cwd && path ? path : undefined);
    };
    // the Diff's other range, picked as its own switch picks it: the shell's changes are in there, among everyone's
    const openSessionDiff = () => {
        setRangeChoice(agent.id, "session");
        globalStore.set(model.focusIdAtom, agent.id);
        openDiff(model, agentDiffScope(agent.id, agent.name, agent.agent));
    };
    // a changed file opens on the File tab's Diff, beside the terminal; View diff is the way to the whole Diff surface
    const openChangedFile = (path: string) => {
        const cwd = railState?.cwd;
        if (!cwd) {
            openFileDiff(path);
            return;
        }
        openFileInPanel(model, agent.id, {
            abs: joinRepoPath(cwd, path),
            root: cwd,
            reread: Date.now(), // the agent may have changed it since it was last open
            // an agent's edits end at their synthetic commit, as the list's +N -N and the Diff surface do
            diff: onBranch
                ? { rel: path, base: branchDiff.ref }
                : { rel: path, base: railState?.ref ?? "", end: railState?.end || undefined },
        });
    };
    // a commit row opens the Diff surface on that commit: the branch compare where there is one, else the Log
    const openRailCommit = (hash?: string) => {
        const cwd = railState?.cwd;
        if (!cwd) {
            return;
        }
        globalStore.set(model.focusIdAtom, agent.id);
        const scope = agentDiffScope(agent.id, agent.name, agent.agent);
        if (branchDiff) {
            openBranchDiff(model, scope, cwd, branchDiff.base, railState.branch || "HEAD", hash);
            return;
        }
        openDiff(model, scope);
        if (hash) {
            showInLog(cwd, hash);
        }
    };
    const retryCommits = () => {
        const cwd = railState?.cwd;
        if (cwd && range) {
            fireAndForget(() => loadRailCommits(agent.id, cwd, range.from));
        }
    };
    // a click on a commit row selects it, or deselects the selected one; its parents are the listed commit's
    const selectCommit = (hash: string) => {
        const commit = commitsState?.commits.find((c) => c.hash === hash);
        if (commit) {
            toggleRailCommit(agent.id, commit, changesRange);
        }
    };
    const restOnCommit = (hash: string) => {
        const commit = commitsState?.commits.find((c) => c.hash === hash);
        if (railState?.cwd && commit && !committing) {
            warmRailCommitFiles(railState.cwd, commit);
        }
    };
    const selectedMessage =
        selectedCommit != null ? commitsState?.commits.find((c) => c.hash === selectedCommit.sha) : undefined;
    const retryCommitFiles = () => {
        const cwd = railState?.cwd;
        if (cwd && selectedCommit) {
            fireAndForget(() => loadRailCommitFiles(agent.id, cwd, selectedCommit));
        }
    };
    const commitsOpen = openChoice ?? commitsOpenByDefault(commitsView?.count ?? 0);
    const drive = (data: string) => driveAgent(agent.blockId, data);
    // a board's row opens the agent's canvas on that board alone (its own tab, not the All view)
    const openArtifact = (board: string) => {
        selectCanvasTab(agent.id, board);
        setAgentView(agent.id, "canvas", Date.now());
    };

    const age = formatAgeShort(displayAgeMs(agent, now));
    const isClaude = (agent.agent || "claude") === "claude";
    // "—" is a cache nobody has read yet; the line leaves it out rather than say so
    const cacheCountdown = isClaude ? formatCacheCountdown(cacheStatus, now) : "—";
    const branch = ended ? ended.branch : railState?.branch;
    const worktree = ended ? undefined : railState?.worktree;
    const live = bgSessionLive(agent.blockId, ended != null);
    // what types into its terminal (the Resume and Stop button, Compact and Clear) also needs it awake: a sleeping
    // agent's process is gone, so its PTY is dead. `live` alone keeps feeding the background-task rows below.
    const drivable = live && canDrive(agent);
    const bgActivity = backgroundActivity(bgTasks, machineServers);
    const shownAgentState = shownState(agent.state, bgActivity);
    const action = sub ? null : railAction(agent.state, bgActivity, drivable);
    const offerReset =
        ctxPct != null &&
        offersContextReset({
            isClaude,
            state: agent.state,
            level: contextLevel(ctxPct, usage?.contextmax),
            live: drivable,
        });
    // under 5 minutes of cache left on a live session: the line says so in amber, and a ready breakdown prices the
    // rewrite (what the next turn writes if the conversation is compacted now, against what it writes if it is not)
    const cacheExpiring = ended == null && cacheWarn(cacheCountdown);
    const ctxWindow = usage?.contextmax;
    // a Claude agent's context in use, with a folder to read /context in: the Context part and the rewrite note
    const liveTokens = isClaude && ctxPct != null && ctxWindow ? Math.round((ctxPct / 100) * ctxWindow) : null;
    const ctxBreakdown =
        ctxState.state === "ready" ? ctxState.data : ctxState.state === "reading" ? ctxState.prev : undefined;
    const rewriteNote =
        cacheExpiring && liveTokens != null && ctxBreakdown
            ? `now rewrites ~${fmtTok(rewriteNow(liveTokens, contextGroups(ctxBreakdown, liveTokens)[0].tokens))}, later ${fmtTok(liveTokens)}`
            : null;

    // the verifier row's own files are none: its list is the commit Final verified. A task's are not known while its run
    // loads, so the count does not say 0
    const fileCount = ended
        ? finishedRange?.kind === "verified"
            ? changes.length
            : ended.filesLoading
              ? null
              : ended.files.length
        : railState?.isRepo
          ? changes.length
          : null;
    // Branch lists the whole checkout, a shell's changes included, so only the session's list can miss some
    const shell = ended || onBranch ? undefined : railState?.shell;
    const railInput = {
        inSubagent: sub != null,
        needsYou: !sub && roleRun && role?.kind === "lead" ? yours.length : 0,
        subagents: subs.length,
        files: fileCount,
        filesSwitchable: !ended && railState?.branchDiff != null,
        filesUnsure: shell?.sinceStart != null,
        artifacts: artifacts.rows.length,
        uploads: uploads.length,
        chatShown: chatBox,
        servers: servers.length,
        bgTasks: bgTasks.length,
        hasRun: role != null && roleRun != null,
        verify: verify.strip,
    };
    const plan = planAgentRail(railInput);
    const usageLoaded = sessionUsage != null && sessionUsage !== UsageUnavailable ? sessionUsage : null;
    const spend =
        usageLoaded && usageLoaded.totalTokens > 0
            ? (() => {
                  const h = spendHeadline(usageLoaded);
                  return { text: h.text, title: `${h.caption} · ${fmt(usageLoaded.totalTokens)} tokens` };
              })()
            : undefined;
    // the transcript's own models when its usage is read, else the roster's family label
    const modelLabel =
        usageLoaded && usageLoaded.models.length > 0
            ? usageLoaded.models.map((m) => prettyModel(m.model)).join(", ")
            : agent.model
              ? prettyModel(agent.model)
              : "";

    // opens the rail on Overview with a section open, then brings it into view once it has rendered
    const revealSection = (id: AgentRailSectionId) => {
        selectRailTab(agent.id, "overview", has);
        showRail();
        // the Verify tile keeps its own open state (a folded tile opens; one open stays as it is)
        if (id === "verify" && agent.blockId != null && verify.folded) {
            openVerifyTile(agent.blockId);
        }
        globalStore.set(railSectionOpenAtom, (prev) => ({ ...prev, [id]: true }));
        requestAnimationFrame(() => {
            const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            document
                .querySelector(`aside[aria-label="Agent details"] [data-rail-section="${id}"]`)
                ?.scrollIntoView({ block: "nearest", behavior: smooth ? "smooth" : "auto" });
        });
    };
    // a strip count toggles its section on Overview: a click closes one open on screen, else reveals it. `onlyOpen`
    // (a request, not a click) never closes it.
    const openSection = (id: AgentRailSectionId, onlyOpen = false) => {
        const el = document.querySelector<HTMLElement>(`aside[aria-label="Agent details"] [data-rail-section="${id}"]`);
        const head = el?.querySelector("h3")?.getBoundingClientRect();
        const view = el?.closest("[data-rail-scroll]")?.getBoundingClientRect();
        if (
            !onlyOpen &&
            shown === "overview" &&
            view != null &&
            railStatClick(el?.dataset.open === "true", head, view) === "close"
        ) {
            globalStore.set(railSectionOpenAtom, (prev) => ({ ...prev, [id]: false }));
            return;
        }
        revealSection(id);
    };
    // a section asked for from outside the rail (railsection.ts): the Verify chip
    useEffect(() => {
        if (railRequest != null) {
            revealSection(railRequest);
            clearRailSectionRequest(agent.id);
        }
        // revealSection closes over this render's tab state; the request is what fires it
    }, [railRequest, agent.id]);
    const LABEL: Record<AgentRailSectionId, string> = {
        subagent: "Subagent",
        status: "Status",
        needs: "Needs you",
        subagents: "Subagents",
        files: "Files changed",
        artifacts: "Artifacts",
        uploads: "Uploads",
        servers: "Servers",
        bgtasks: "Background tasks",
        verify: "Verify",
        run: role?.kind === "worker" ? "Task" : "Run",
    };
    const ICON: Record<AgentRailSectionId, ReactNode> = {
        subagent: RAIL_ICON.subagents,
        status: RAIL_ICON.context,
        needs: RAIL_ICON.bell,
        subagents: RAIL_ICON.subagents,
        files: RAIL_ICON.files,
        artifacts: RAIL_ICON.artifacts,
        uploads: RAIL_ICON.attach,
        servers: RAIL_ICON.server,
        bgtasks: RAIL_ICON.bgtasks,
        verify: <Monitor size={20} strokeWidth={1.8} />,
        run: RAIL_ICON.autonomy,
    };
    // Files changed: Overview's section lists the first few (RailFilesCap), the Changes tab every one
    // `full` is the Changes tab: it names where the diff is measured, draws the commits of the same range and heads the files
    const filesSkeleton = (
        <div aria-hidden="true" className="flex flex-col gap-2">
            {["w-[80%]", "w-[60%]", "w-[70%]"].map((w, i) => (
                <SkeletonLine key={i} className={cn("h-[10px]", w)} />
            ))}
        </div>
    );
    // an ended row's list. A finished row's is its commit's (finishedRowRange): the task's own files with their diffs,
    // then the commit's others, and Open on Diff for the same range. With no commit to read it is the files its run
    // sealed, counts and no diffs, with the reason. Overview keeps the short list. While the task's run is still loading
    // its sealed files are not known: the skeleton (under the reason, when there is one), never "No changes".
    const endedContent = (listed: typeof changes, full: boolean): ReactNode => {
        if (ended == null) {
            return null;
        }
        const drawn = endedChangesBody({
            filesLoading: ended.filesLoading,
            finished: isFinishedRowId(agent.id),
            unread: railState == null,
            range: finishedRange?.kind,
        });
        // the commit's own list is drawn for a commit or verified range only; any other is the skeleton or the sealed files
        const commitRange =
            finishedRange?.kind === "commit" || finishedRange?.kind === "verified" ? finishedRange : undefined;
        if (drawn !== "commit" || commitRange == null) {
            const sealedNote = finishedRange?.kind === "sealed" ? finishedNote(finishedRange) : undefined;
            if (drawn === "skeleton") {
                return (
                    <>
                        {sealedNote != null ? <FinishedNote note={sealedNote} /> : null}
                        {filesSkeleton}
                    </>
                );
            }
            return <SealedFiles files={ended.files} note={sealedNote} />;
        }
        // the range this list was read at (finishedRailState): the button opens it at once
        const openOnRange = () => {
            if (railState?.cwd) {
                globalStore.set(model.focusIdAtom, agent.id);
                openFinishedRange(model, commitRange.runId, {
                    cwd: railState.cwd,
                    base: railState.ref ?? "",
                    end: railState.end ?? "",
                });
            }
        };
        if (!full) {
            // the commit's own files are sealed too, so Overview's short list waits for them as the Changes tab does
            if (commitRange.kind === "commit" && ended.filesLoading) {
                return filesSkeleton;
            }
            return commitRange.kind === "commit" || listed.length === 0 ? (
                <SealedFiles files={ended.files} />
            ) : (
                <FilesChangedList
                    files={listed}
                    summary={filesSummary(changes)}
                    onOpen={openChangedFile}
                    onViewDiff={openOnRange}
                    viewDiffLabel="Open on Diff"
                />
            );
        }
        const note = finishedNote(commitRange);
        const cwd = railState?.cwd;
        return (
            <>
                {note != null ? <FinishedNote note={note} /> : null}
                {railState == null || listed.length === 0 || !cwd ? (
                    <div className="text-[11.5px] text-muted">No changes</div>
                ) : (
                    <>
                        <RailChangesHunks
                            model={model}
                            agentId={agent.id}
                            files={finishedFiles.own}
                            source={{ cwd, ref: railState.ref ?? "", end: railState.end ?? "" }}
                            reading={surface === "agent"}
                            scroller={changesScrollRef}
                            reloadKey={railState}
                            onViewDiff={openOnRange}
                            viewDiffLabel="Open on Diff"
                        />
                        {finishedFiles.also.length > 0 ? (
                            <AlsoInCommit range={commitRange} files={finishedFiles.also} onOpen={openChangedFile} />
                        ) : null}
                    </>
                )}
            </>
        );
    };
    const filesContent = (listed: typeof changes, full = false): ReactNode =>
        ended ? (
            endedContent(listed, full)
        ) : railState == null ? (
            filesSkeleton
        ) : railState.failure != null ? (
            // a read that threw says so, with its message, rather than calling the folder not a repository
            <div className="text-[11.5px] text-muted" title={railState.failure}>
                {"Couldn't read this agent's edits"}
            </div>
        ) : !railState.isRepo ? (
            <div className="text-[11.5px] text-muted">Not a git repository</div>
        ) : (
            <>
                {full && where ? <RailWhereLine where={where} /> : null}
                {branchDiff ? (
                    <ChangesRangeSwitch
                        value={onBranch ? "branch" : "session"}
                        base={branchDiff.base}
                        onChange={(r) => globalStore.set(railChangesRangeAtom, r)}
                        disabled={committing}
                    />
                ) : null}
                {full && commitsView && commitsView.rows.length > 0 ? (
                    <RailCommitsSection
                        view={commitsView}
                        status={commitsState!.status}
                        failure={commitsState!.failure}
                        open={commitsOpen}
                        summary={commitsSummary(commitsView, range!)}
                        committing={committing}
                        selectedHash={selectedCommit?.sha}
                        onToggle={() => setRailCommitsOpen(agent.id, !commitsOpen)}
                        onSelectCommit={selectCommit}
                        onRestCommit={restOnCommit}
                        onOpenCommit={(h) => openRailCommit(h)}
                        onUncommitted={() => setRailCommitMode(agent.id, true)}
                        onMore={() => openRailCommit()}
                        onRetry={retryCommits}
                    />
                ) : full && commitsState?.key === commitsKey && commitsState.status !== "ready" ? (
                    // the first read draws the skeleton, so the files do not jump when it lands; a failed one its panel
                    <RailCommitsSection
                        view={EMPTY_COMMITS}
                        status={commitsState.status}
                        failure={commitsState.failure}
                        open
                        summary=""
                        committing={false}
                        onToggle={() => {}}
                        onSelectCommit={() => {}}
                        onOpenCommit={() => {}}
                        onUncommitted={() => {}}
                        onMore={() => {}}
                        onRetry={retryCommits}
                    />
                ) : null}
                {full && committing ? (
                    <RailCommitFiles cwd={railState.cwd} />
                ) : full && selectedCommit != null && changesView?.kind === "commit" ? (
                    <>
                        <CommitChip
                            sha={selectedCommit.sha}
                            files={commitFilesNow?.status === "ready" ? commitFilesNow.files.length : null}
                            total={listed.length}
                            onShowAll={() => clearRailCommit(agent.id)}
                        />
                        {selectedMessage != null ? (
                            <RailCommitMessage
                                key={selectedCommit.sha}
                                subject={selectedMessage.subject}
                                body={selectedMessage.body}
                            />
                        ) : null}
                        {commitFilesNow?.status === "failed" ? (
                            <CommitFilesFailed message={commitFilesNow.message} onRetry={retryCommitFiles} />
                        ) : commitFilesNow?.status !== "ready" ? (
                            // not read yet (the read starts when this renders), or reading
                            <div data-rail-commit-files-loading>{filesSkeleton}</div>
                        ) : commitFilesNow.files.length === 0 ? (
                            <div data-rail-commit-files-empty className="text-[11.5px] text-muted">
                                No changes in this commit
                            </div>
                        ) : (
                            <RailChangesHunks
                                model={model}
                                agentId={agent.id}
                                files={commitFilesNow.files}
                                view={changesView}
                                source={viewSource(changesView)}
                                commentSource={commentSource}
                                reading={surface === "agent"}
                                scroller={changesScrollRef}
                                // a commit never changes: its patch is read again only for another commit
                                reloadKey={selectedCommit.sha}
                                onViewDiff={() => openRailCommit(selectedCommit.sha)}
                                commit={
                                    uncommitted > 0 ? (
                                        <RailCommitOpenButton onClick={() => setRailCommitMode(agent.id, true)} />
                                    ) : undefined
                                }
                            />
                        )}
                    </>
                ) : branchUnread ? (
                    // Branch was just chosen and its list is being read: never "No changes" meanwhile
                    <div data-rail-branch-loading>{filesSkeleton}</div>
                ) : (
                    <>
                        {/* the hunks' own bar counts the files: the header is the empty list's */}
                        {full && (listed.length === 0 || !railState.cwd) ? (
                            <div
                                data-rail-files-header
                                className="flex items-center gap-[8px] py-[5px] text-[12px] font-medium text-secondary"
                            >
                                <FileDiff size={13} aria-hidden className="flex-none" />
                                Files
                                {shell?.sinceStart == null ? (
                                    <span className="text-[11px] tabular-nums text-muted">{listed.length}</span>
                                ) : null}
                            </div>
                        ) : null}
                        {full && listed.length > 0 && changesView != null ? (
                            // the Changes tab draws every file's hunks; Overview keeps its short list
                            <RailChangesHunks
                                model={model}
                                agentId={agent.id}
                                files={listed}
                                view={changesView}
                                source={viewSource(changesView)}
                                commentSource={commentSource}
                                reading={surface === "agent"}
                                scroller={changesScrollRef}
                                reloadKey={railState}
                                onViewDiff={() => openFileDiff()}
                                uncounted={uncounted}
                                onRetryCounts={readCounts}
                                commit={
                                    uncommitted > 0 ? (
                                        <RailCommitOpenButton onClick={() => setRailCommitMode(agent.id, true)} />
                                    ) : undefined
                                }
                            />
                        ) : listed.length === 0 ? (
                            <>
                                {shell?.sinceStart == null ? (
                                    <div className="text-[11.5px] text-muted">
                                        {onBranch ? `No changes against ${branchDiff.base}` : "No changes"}
                                    </div>
                                ) : null}
                                {shell ? <ShellEditsLine shell={shell} onOpenSession={openSessionDiff} /> : null}
                                {/* the range can list nothing while the working tree is not clean: a file edited back to
                                    where the range started is uncommitted against HEAD, and commit mode must stay reachable */}
                                {full && uncommitted > 0 ? (
                                    <div className="mt-[8px] flex justify-end">
                                        <RailCommitOpenButton onClick={() => setRailCommitMode(agent.id, true)} />
                                    </div>
                                ) : null}
                            </>
                        ) : (
                            <FilesChangedList
                                files={listed}
                                summary={filesSummary(changes, uncounted == null)}
                                counted={uncounted == null}
                                onOpen={openChangedFile}
                                onViewDiff={() => openFileDiff()}
                                onCommit={full && uncommitted > 0 ? () => setRailCommitMode(agent.id, true) : undefined}
                            />
                        )}
                        {shell && listed.length > 0 ? (
                            <div className="mt-[8px]">
                                <ShellEditsLine shell={shell} onOpenSession={openSessionDiff} />
                            </div>
                        ) : null}
                    </>
                )}
            </>
        );
    // thunks: a section the plan leaves out is never built (run would touch a roleRun that may not exist)
    const CONTENT: Record<AgentRailSectionId, () => ReactNode> = {
        subagent: () => (
            <div className="flex flex-col gap-[6px]">
                <SubLabel>Subagent of {agent.name}</SubLabel>
                <div className="flex items-center gap-[8px]">
                    <span
                        className="h-[7px] w-[7px] shrink-0 rounded-full"
                        style={{ background: SUBAGENT_STATE_COLOR[subVM?.state ?? "done"] }}
                    />
                    <span className="min-w-0 truncate text-[14px] font-semibold text-primary">{sub?.label}</span>
                    {subVM ? (
                        <span
                            className="ml-auto text-[10.5px] font-semibold"
                            style={{ color: SUBAGENT_STATE_COLOR[subVM.state] }}
                        >
                            {subVM.state === "failure" ? "failed" : subVM.state}
                        </span>
                    ) : null}
                </div>
                <button
                    type="button"
                    onClick={() => globalStore.set(focusSubagentAtom, null)}
                    className="-ml-[6px] inline-flex w-fit cursor-pointer items-center gap-[4px] rounded-[7px] px-[6px] py-[3px] text-[10.5px] font-semibold text-accent-soft hover:bg-surface-hover"
                >
                    <ArrowLeft size={11} aria-hidden />
                    back to {agent.name}
                </button>
            </div>
        ),
        status: () => (
            <SessionSection
                head={!sub && ctxPct != null ? <ContextLine pct={ctxPct} max={usage?.contextmax} /> : undefined}
                compaction={sub ? undefined : <RailCompactionLine agentId={agent.id} now={now} />}
                spend={spend}
                state={
                    sub ? undefined : (
                        <div data-rail-state className="flex items-center gap-[8px]">
                            <StatusDot state={ended ? "idle" : shownAgentState} />
                            <span
                                title={
                                    cacheCountdown !== "—" ? cacheRewriteTitle(ctxPct, usage?.contextmax) : undefined
                                }
                                className="min-w-0 flex-1 truncate text-[11px] tabular-nums text-muted"
                            >
                                {cacheExpiring ? (
                                    <>
                                        {railStatusLine({ state: shownAgentState, age, ended: false, cache: "—" })}
                                        {" · "}
                                        <span data-rail-cache-warn className="font-semibold text-warning">
                                            cache {cacheCountdown}
                                        </span>
                                    </>
                                ) : (
                                    railStatusLine({
                                        state: shownAgentState,
                                        age,
                                        ended: ended != null,
                                        cache: cacheCountdown,
                                    })
                                )}
                            </span>
                            {action?.kind === "resume" ? (
                                <button
                                    type="button"
                                    onClick={() => drive(NUDGE_INPUT)}
                                    title="nudge the agent to continue from idle"
                                    className="flex-none cursor-pointer rounded-[6px] border border-accent/45 bg-accent/10 px-[10px] py-[3px] text-[11.5px] font-medium text-accent-soft hover:bg-accent/[0.18]"
                                >
                                    Resume
                                </button>
                            ) : action?.kind === "stop" ? (
                                <button
                                    type="button"
                                    onClick={() => drive("\x1b")}
                                    title="interrupt the current turn (Esc in the terminal also stops)"
                                    className="flex-none cursor-pointer rounded-[6px] border border-error/30 bg-transparent px-[10px] py-[3px] text-[11.5px] font-medium text-error hover:bg-error/10"
                                >
                                    Stop
                                </button>
                            ) : null}
                        </div>
                    )
                }
                actions={
                    offerReset ? (
                        <>
                            <ResetActions onReset={drive} />
                            {rewriteNote ? (
                                <span
                                    data-rail-rewrite-note
                                    className="ml-auto min-w-0 truncate text-[10.5px] text-muted"
                                >
                                    {rewriteNote}
                                </span>
                            ) : null}
                        </>
                    ) : undefined
                }
                togglesBlockId={!sub && isClaude && drivable ? agent.blockId : undefined}
                context={
                    !sub && liveTokens != null && ctxWindow && ctxCwd
                        ? {
                              cwd: ctxCwd,
                              liveTokens,
                              windowTokens: ctxWindow,
                              cache: cacheCountdown,
                              onOpenFile: (p) => openFileInPanel(model, agent.id, { abs: p, root: dirOf(p) }),
                          }
                        : undefined
                }
            >
                <div className="flex flex-col gap-[6px]">
                    {sub ? (
                        <>
                            <DetailLine label="Model">{subVM?.model ? prettyModel(subVM.model) : "—"}</DetailLine>
                            <DetailLine label="State">
                                {subVM == null ? "—" : subVM.state === "failure" ? "failed" : subVM.state}
                            </DetailLine>
                        </>
                    ) : (
                        <FactsLine
                            project={project}
                            branch={branch}
                            model={modelLabel}
                            worktree={
                                worktree
                                    ? { name: worktreeName(worktree), path: railState?.cwd ?? worktree }
                                    : undefined
                            }
                        />
                    )}
                </div>
            </SessionSection>
        ),
        // only the lead's rail: a worker's own question is already on screen, in its terminal's picker
        needs: () => <NeedsYouSection key={agent.id} model={model} run={roleRun!} asks={yours} />,
        subagents: () => (
            <div className="flex flex-col gap-[7px]">
                {subs.map((s) => {
                    const path = s.transcriptPath;
                    return (
                        <div
                            key={s.id}
                            data-rail-subagent={s.id}
                            data-subagent-state={s.state}
                            onClick={path ? () => openSubagent(agent.id, s) : undefined}
                            className={cn(
                                "flex items-center gap-[10px] rounded-[10px] border border-border bg-surface px-[11px] py-[9px]",
                                path && "cursor-pointer hover:border-edge-strong"
                            )}
                        >
                            <span
                                className="h-[6px] w-[6px] shrink-0 rounded-full"
                                style={{ background: SUBAGENT_STATE_COLOR[s.state] }}
                            />
                            <div className="min-w-0 flex-1">
                                <div className="truncate text-[11.5px] font-semibold text-secondary">
                                    {s.type || "subagent"}
                                </div>
                                <div className="truncate text-[10.5px] text-muted">{s.model ?? ""}</div>
                            </div>
                            <span
                                className="whitespace-nowrap text-[10.5px] font-semibold"
                                style={{ color: SUBAGENT_STATE_COLOR[s.state] }}
                            >
                                {s.state === "failure" ? "failed" : s.state}
                            </span>
                        </div>
                    );
                })}
            </div>
        ),
        files: () => filesContent(shownFiles),
        artifacts: () => (
            <div className="flex flex-col gap-[7px]">
                <div className="flex min-w-0 items-center gap-[6px]">
                    <span title={artifacts.topic} className="min-w-0 flex-1 truncate text-[10.5px] text-muted">
                        {artifacts.topic}
                    </span>
                    {artifacts.unseen ? (
                        <span
                            role="img"
                            aria-label="updated since you last looked"
                            className="h-[5px] w-[5px] shrink-0 rounded-full bg-accent"
                        />
                    ) : null}
                </div>
                {artifacts.rows.map((r, i) => (
                    <button
                        key={`${r.name}:${i}`}
                        type="button"
                        title={r.title}
                        onClick={() => openArtifact(r.name)}
                        className={cn(RAIL_ROW, RAIL_ROW_ACTION)}
                    >
                        <LayoutTemplate size={13} aria-hidden className="shrink-0 text-muted" />
                        <span className="min-w-0 flex-1 truncate">{r.label}</span>
                    </button>
                ))}
            </div>
        ),
        uploads: () => <UploadsSection agent={agent} now={now} />,
        servers: () => (
            <ServersSection
                model={model}
                agentId={agent.id}
                servers={servers}
                failed={serversFailed}
                bgTasks={bgTasks}
                now={now}
            />
        ),
        bgtasks: () => (
            <BackgroundTaskGroups
                tasks={bgTasks}
                live={live}
                row={(t) => (
                    <BackgroundTaskRow
                        key={t.toolUseId}
                        task={t}
                        live={live}
                        blockId={live ? agent.blockId : undefined}
                        now={now}
                        onStop={
                            // the kill finds the task among the agent block's job object: Windows only
                            isWindows() && bgTaskStoppable(t, live)
                                ? () => fireAndForget(() => stopBackgroundTask(agent.id, agent.blockId!, t))
                                : undefined
                        }
                        onOpen={
                            t.outputFile != null
                                ? () =>
                                      openFileInPanel(model, agent.id, {
                                          abs: t.outputFile!,
                                          root: null,
                                          reread: Date.now(),
                                          live: true,
                                          title: t.label,
                                      })
                                : undefined
                        }
                    />
                )}
            />
        ),
        // planned only while the agent has a tile (railInput.verify), which needs a state read against its checkout
        verify: () =>
            verifyState != null ? (
                <VerifyTile key={agent.id} model={model} agent={agent} tile={verify} st={verifyState} cwd={verifyCwd} />
            ) : null,
        run: () =>
            role?.kind === "worker" ? (
                <TaskSection key={agent.id} model={model} run={roleRun!} taskId={role.taskId} asks={asks} />
            ) : (
                <RunSection key={agent.id} model={model} run={roleRun!} asks={asks} />
            ),
    };
    // the agent is its run's Final verification row: the stage's own id, or the current round's verifier session.
    // a tab an earlier round's verifier left is not the row, and keeps the rail it has
    const finalRun =
        !sub && role?.kind === "stage" && roleRun && finalRowFocusId(roleRun, [agent]) === agent.id
            ? roleRun
            : undefined;
    const finalSection: RailSection[] = finalRun
        ? [
              {
                  id: "final",
                  label: "Final verification",
                  icon: RAIL_ICON.autonomy,
                  content: <FinalStageRail key={finalRun.runId} model={model} run={finalRun} />,
              },
          ]
        : [];

    const planned: RailSection[] = plan.map((p) => ({
        id: p.id,
        label: LABEL[p.id],
        icon: ICON[p.id],
        header: p.header,
        content: CONTENT[p.id](),
    }));
    // the Final verification block follows the status section, as it follows details in the stage's own rail
    const statusAt = planned.findIndex((s) => s.id === "status");
    const sections: RailSection[] = [
        ...planned.slice(0, statusAt + 1),
        ...finalSection,
        ...planned.slice(statusAt + 1),
    ];

    const stripTitle = ["Agent details", yours.length > 0 ? `${yours.length} waiting on you` : ""]
        .filter(Boolean)
        .join(" · ");

    return (
        <CollapsibleRail
            openAtom={railVisibleAtom}
            ariaLabel="Agent details"
            topLine={barHeader}
            // the stage's own id is no session, so its rail is the stage alone
            sections={isFinalStageId(agent.id) ? finalSection : sections}
            width={railWidth}
            // the counts drop to a row under the tabs when both cannot sit whole on one (up to seven tabs and the Verify
            // count at 300px)
            tabsWrap
            tabs={
                <>
                    <RailTabStrip
                        owner={agent.id}
                        panel={panel}
                        has={has}
                        changes={fileCount}
                        council={council}
                        askDot={askDotClass}
                        brainstormDot={brainstormDotClass}
                        initiativeDot={initiativeDotClass}
                        decidedDot={decidedDotClass}
                        studyDot={studyDotClass}
                        app={appService}
                        pageHost={page == null ? null : pageHost(page.url)}
                        onNarrow={narrowRail}
                    />
                    <RailStats
                        stats={planRailStats(railInput)}
                        verifyTitle={
                            verify.shown ? `Verify: ${verify.head.parts.map((p) => p.text).join(" · ")}` : undefined
                        }
                        canAttach={agent.blockId != null}
                        onOpen={openSection}
                        onAttach={() => {
                            if (agent.blockId) {
                                fireAndForget(() => pickAndAttach(agent.blockId!));
                            }
                        }}
                    />
                </>
            }
            body={
                shown === "tree" ? (
                    // the open files, the file and the worktree tree side by side at the Files width, or the empty state
                    // beside the tree; a subagent's interior has no tree (treeCwd null): its files alone
                    <RailFilesView
                        model={model}
                        owner={agent.id}
                        agent={agent}
                        panel={panel}
                        treeCwd={treeCwd}
                        cwd={railState?.cwd ?? null}
                        agentState={agent.state}
                        width={railWidth}
                    />
                ) : shown === "changes" ? (
                    <div className="flex min-h-0 flex-1 flex-col">
                        <div
                            ref={changesScrollRef}
                            data-rail-changes
                            // no top padding on the scroll box itself: the hunks' bar sticks to its very top
                            className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[40px] pl-[18px] pr-[8px] [scrollbar-gutter:stable]"
                        >
                            <div className="flex flex-col pt-[12px]">{filesContent(changes, true)}</div>
                        </div>
                        {/* the batch's bar, at the foot under the scroll box; commit mode takes the foot for its box, and the
                            batch waits (it draws nothing while the agent has no comments and no sent note shows) */}
                        {!committing && commentSource != null ? (
                            <CommentSendBar model={model} source={commentSource} />
                        ) : null}
                        {committing && railState?.cwd ? (
                            <RailCommitBox
                                cwd={railState.cwd}
                                agents={agents}
                                onCancel={() => setRailCommitMode(agent.id, false)}
                                onMore={() => openRailCommit()}
                                onDone={() => {
                                    setRailCommitMode(agent.id, false);
                                    fireAndForget(() => loadRailForAgent(agent, { silent: true }));
                                }}
                            />
                        ) : null}
                    </div>
                ) : shown === "decided" ? (
                    // keyed by pair: the pane's pending answer belongs to one pair's item
                    <RailDecidedPane
                        key={shownPair?.id}
                        view={pairView}
                        readOnly={shownPair?.ended === true}
                        // an ended pair's conversation is Library's read view, opened through the router
                        openPair={
                            shownPair?.ended
                                ? () => fireAndForget(() => openTarget(model, { kind: "pair", pairId: shownPair.id }))
                                : undefined
                        }
                    />
                ) : shown === "transcript" ? (
                    <RailTranscript agent={agent} surfaceAtom={model.surfaceAtom} />
                ) : shown === "ask" && agent.blockId != null ? (
                    // keyed by agent: the pane's box, clock and scroll belong to one agent's thread
                    <RailAskPane key={agent.id} agent={agent} />
                ) : shown === "council" && council != null ? (
                    <RailCouncilPane key={council.id} model={model} council={council} />
                ) : shown === "brainstorm" ? (
                    <RailBrainstormPane model={model} agent={agent} />
                ) : shown === "initiative" ? (
                    <RailInitiativePane model={model} agent={agent} />
                ) : shown === "summary" ? (
                    <RailCompactionPane agentId={agent.id} now={now} />
                ) : shown === "app" && appService != null ? (
                    // the page sits over the pane's slot only while the Agent surface and the rail are on screen, so
                    // the app surface's slot holds it while that shows
                    <AppView
                        model={model}
                        service={appService}
                        place="rail"
                        active={surface === "agent" && railVisible}
                    />
                ) : shown === "page" ? (
                    <PagePane key={agent.id} agentId={agent.id} active={surface === "agent" && railVisible} />
                ) : shown === "study" ? (
                    // the practice and the notebook are the person's, not this agent's: nothing here is keyed by agent
                    <StudyRail model={model} />
                ) : undefined
            }
            edge={
                !fixedWidth ? (
                    <RailResizeGrip tab={wideTab} width={railWidth} max={wide.max} onReset={releaseRailWidth} />
                ) : railWidth > ownWidth ? (
                    <RailHoldEdge onRelease={releaseRailWidth} />
                ) : undefined
            }
            // the Overview tab's bottom corner: the Christmas pine, nothing off the theme
            footer={<RailTree />}
            stripTabs={[
                {
                    key: "overview",
                    icon: <LayoutList size={17} strokeWidth={1.8} aria-hidden />,
                    ariaLabel: "Overview",
                    onClick: () => {
                        selectRailTab(agent.id, "overview", has);
                        showRail();
                    },
                },
                // Files: the worktree, and the open files beside it (there is no icon of their own)
                ...(hasTree || fileRef != null
                    ? [
                          {
                              key: "tree",
                              icon: <FolderTree size={17} strokeWidth={1.8} aria-hidden />,
                              ariaLabel: "Files",
                              onClick: () => {
                                  selectRailTab(agent.id, "tree", has);
                                  showRail();
                              },
                          },
                      ]
                    : []),
                {
                    key: "changes",
                    icon: <FileDiff size={17} strokeWidth={1.8} aria-hidden />,
                    ariaLabel: "Changes",
                    onClick: () => {
                        selectRailTab(agent.id, "changes", has);
                        showRail();
                    },
                },
                ...(has.decided
                    ? [
                          {
                              key: "decided",
                              icon: <ListChecks size={17} strokeWidth={1.8} aria-hidden />,
                              ariaLabel: "Decided",
                              dot: decidedDotClass ?? undefined,
                              onClick: () => {
                                  selectRailTab(agent.id, "decided", has);
                                  showRail();
                              },
                          },
                      ]
                    : []),
                ...(hasTranscript
                    ? [
                          {
                              key: "transcript",
                              icon: <ScrollText size={17} strokeWidth={1.8} aria-hidden />,
                              ariaLabel: "Transcript",
                              onClick: () => {
                                  selectRailTab(agent.id, "transcript", has);
                                  showRail();
                              },
                          },
                      ]
                    : []),
                ...(has.ask
                    ? [
                          {
                              key: "ask",
                              icon: <MessageCircleQuestion size={17} strokeWidth={1.8} aria-hidden />,
                              ariaLabel: "Ask privately",
                              dot: askDotClass ?? undefined,
                              onClick: () => {
                                  selectRailTab(agent.id, "ask", has);
                                  showRail();
                              },
                          },
                      ]
                    : []),
                ...(council != null
                    ? [
                          {
                              key: "council",
                              icon: <MessagesSquare size={17} strokeWidth={1.8} aria-hidden />,
                              ariaLabel: "Council",
                              dot: councilDotClass(council) ?? undefined,
                              onClick: () => {
                                  selectRailTab(agent.id, "council", has);
                                  showRail();
                              },
                          },
                      ]
                    : []),
                ...(has.brainstorm
                    ? [
                          {
                              key: "brainstorm",
                              icon: <Lightbulb size={17} strokeWidth={1.8} aria-hidden />,
                              ariaLabel: "Brainstorm",
                              dot: brainstormDotClass ?? undefined,
                              onClick: () => {
                                  selectRailTab(agent.id, "brainstorm", has);
                                  showRail();
                              },
                          },
                      ]
                    : []),
                ...(has.initiative
                    ? [
                          {
                              key: "initiative",
                              icon: <Diamond size={17} strokeWidth={1.8} aria-hidden />,
                              ariaLabel: "Initiative (i)",
                              dot: initiativeDotClass ?? undefined,
                              onClick: () => {
                                  selectRailTab(agent.id, "initiative", has);
                                  showRail();
                              },
                          },
                      ]
                    : []),
                ...(panel.summary
                    ? [
                          {
                              key: "summary",
                              icon: <FoldVertical size={17} strokeWidth={1.8} aria-hidden />,
                              ariaLabel: "Compaction summary",
                              onClick: () => {
                                  selectRailTab(agent.id, "summary", has);
                                  showRail();
                              },
                          },
                      ]
                    : []),
                ...(has.study
                    ? [
                          {
                              key: "study",
                              icon: <GraduationCap size={17} strokeWidth={1.8} aria-hidden />,
                              ariaLabel: "Study English",
                              dot: studyDotClass ?? undefined,
                              onClick: () => {
                                  selectRailTab(agent.id, "study", has);
                                  showRail();
                              },
                          },
                      ]
                    : []),
                ...(appService != null
                    ? [
                          {
                              key: "app",
                              icon: <RailAppIcon s={appService} size={17} />,
                              ariaLabel: appService.name,
                              onClick: () => {
                                  selectRailTab(agent.id, "app", has);
                                  showRail();
                              },
                          },
                      ]
                    : []),
                ...(page != null
                    ? [
                          {
                              key: "page",
                              icon: <Globe size={17} strokeWidth={1.8} aria-hidden />,
                              ariaLabel: `Page, ${pageHost(page.url)}`,
                              onClick: () => {
                                  selectRailTab(agent.id, "page", has);
                                  showRail();
                              },
                          },
                      ]
                    : []),
            ]}
            foot={<RailJarvisSlot onScreen={surface === "agent"} />}
            stripFoot={<RailMeters model={model} />}
            strip={{
                content: (
                    <>
                        <RailStrip needs={yours.length} />
                        <KeyTip id="agent:toggle-rail-alt" className="-right-[2px] -top-[2px]" />
                    </>
                ),
                title: `${stripTitle} (${formatChordString("d")})`,
            }}
        />
    );
}

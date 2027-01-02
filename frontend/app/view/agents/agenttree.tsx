// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { buildRunThing, RUN_KIND } from "@/app/cockpit/actions/run";
import { launchAgent } from "@/app/cockpit/cockpit-actions";
import { ctrlHeldAtom } from "@/app/cockpit/ctrlheld";
import { digitHintAtom } from "@/app/cockpit/digithints";
import { queuedJobFor, queuedStepFor, runQueuedJobs, stepQueuedState } from "@/app/cockpit/jobqueue";
import { QueuedJobTag, RunQueuedTag } from "@/app/cockpit/jobqueuechip";
import { jobQueueAtom } from "@/app/cockpit/jobqueuestore";
import { pushToast } from "@/app/cockpit/notificationstore";
import { resmonSnapshotAtom } from "@/app/cockpit/resmonstore";
import { useSettle } from "@/app/element/motionhooks";
import {
    cardVariants,
    composerReveal,
    computeEntrances,
    initialEntranceState,
    MOTION,
    springFoldHeight,
    springPop,
} from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { Tooltip } from "@/app/element/tooltip";
import { contextMenuAtom, ContextMenuModel } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { pathMenuItems } from "@/app/view/code/pathmenu";
import { briefingStateAtom, fetchedBriefingStateAtom, loadBriefingIfNone } from "@/app/view/jarvis/briefingstore";
import { openOrPeek, openTarget, peekTarget } from "@/app/view/jarvis/openref";
import { formatChordString } from "@/util/keysym";
import { cn, fireAndForget } from "@/util/util";
import { atom, useAtomValue, type Atom, type PrimitiveAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import {
    AppWindow,
    ArrowDown,
    ArrowRight,
    ArrowUp,
    ArrowUpRight,
    Ban,
    Bookmark,
    BookmarkCheck,
    Bot,
    Check,
    CheckCheck,
    ChevronDown,
    ChevronRight,
    ChevronUp,
    CircleDot,
    CirclePause,
    Clock,
    Columns2,
    Compass,
    Copy,
    CopyPlus,
    CornerUpLeft,
    Diamond,
    ExternalLink,
    FileDiff,
    Folder,
    FolderInput,
    FolderOpen,
    Gift,
    GitBranch,
    Hand,
    Hash,
    Hourglass,
    LayoutDashboard,
    Library,
    Link2,
    Loader2,
    MessageCircleQuestion,
    MessagesSquare,
    Monitor,
    Moon,
    Pencil,
    PenTool,
    Pin,
    PinOff,
    Play,
    Plus,
    Radio,
    RotateCcw,
    Scale,
    Square,
    SquareArrowOutUpRight,
    SquareTerminal,
    Sun,
    Terminal,
    Trash2,
    Unlink,
    Users,
    Workflow,
    X,
} from "lucide-react";
import { AnimatePresence, motion, MotionConfig, useReducedMotion, type Variants } from "motion/react";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { aloneOnDoubleClick, boardOfBubble } from "../boards/boardbubbles";
import {
    boardBubblesAtom,
    bubbleAloneAtom,
    bubbleHoverProps,
    hoveredBubbleBoardAtom,
    pickFromTree,
    stageShownAtom,
    standInForAtom,
} from "../boards/boardbubblesstore";
import { openBoardsAtom } from "../boards/boardentries";
import { boardLink } from "../boards/boardlinks";
import { dismissBoard, dockBubble, hiddenBoardsAtom, openBoard, removeFromBoard } from "../boards/boardsplitstore";
import { useBoardList } from "../boards/boardstore";
import { BoardUnreadBadge } from "../boards/boardunreadbadge";
import { boardUnreadAtom, boardUnreadCountAtom } from "../boards/boardunreadstore";
import { confirmDeleteBoard, DELETE_BOARD_LABEL } from "../library/boarddelete";
import { boardRenameTo, RENAME_BOARD_LABEL, renameBoard } from "../library/boardrename";
import { showLibraryBoard } from "../library/librarystore";
import { activeNavRows } from "./activenav";
import { confirmCloseAgents, confirmCloseProject, confirmCloseRun, confirmCloseSession } from "./agentactions";
import {
    blockDropTarget,
    canPlaceBlock,
    EFFORT_PREFIX,
    isInsideBlock,
    knownLabels,
    OTHER_BLOCK,
    rowBlock,
    type BlockDrop,
    type LiveAgent,
} from "./agentblocks";
import {
    centerModeAtom,
    heldSelAtom,
    overviewProjectAtom,
    showCouncil,
    showCouncilSetupWithAgents,
    showProjectOverview,
    showTerminal,
} from "./agentcenter";
import { activeGapAtom, beginAgentDrag, beginTreeDrag, endAgentDrag, treeDragAtom } from "./agentdragstore";
import { placementStyle } from "./agentgrid";
import {
    autoSortAtom,
    blockParentsAtom,
    blockPlacesAtom,
    groupingUnavailableAtom,
    madeBlocksAtom,
    mergeBlockLabels,
    moveBlockInto,
    moveToBlock,
    moveToNewBlock,
    placeBlockAt,
    renameBlockLabels,
    runGroupingTurn,
    syncBlockLinks,
} from "./agentgroupstore";
import { moreMenuItems } from "./agentmoremenu";
import { openRailInitiative } from "./agentrailstore";
import { agentOwnRamAtom, agentRamAtom, bgTaskRamAtom, runRamAtom, useAgentRamPoll } from "./agentramstore";
import { shortTabId } from "./agentrowmodel";
import type { AgentsViewModel } from "./agents";
import {
    agentDigits,
    agentsElsewhere,
    ALL_PROJECTS,
    boardChatLine,
    councilRowsByProject,
    folderCounts,
    HOME_PROJECT,
    jarvisCountsByProject,
    liveBranches,
    notableBranch,
    projectClose,
    projectLabel,
    rowProjectLabel,
    terminalRowState,
    terminalShows,
    treeBoards,
    treeNavIds,
    type CouncilRowSeat,
    type CouncilRowVM,
    type ProjectTreeInput,
    type ProjectTreeRow,
    type TabSplitCell,
    type TerminalRowState,
    type TerminalShows,
    type TreeBoard,
} from "./agentsidebarmodel";
import { sleepingAge, sleepWithConfirm, wakeAgent, wakeErrorToast } from "./agentsleep";
import { askingCount, askingLabel, displayAgeMs, formatAgeShort, type AgentVM } from "./agentsviewmodel";
import {
    agentsInCouncil,
    backgroundTaskRows,
    buildAgentTree,
    closablePicked,
    discussTogetherSeats,
    exitSelect,
    extendRow,
    NO_ROW_SELECTION,
    pairPickable,
    pickedRowIds,
    rowDepth,
    selectableRowIds,
    selectBarLabel,
    selectOnly,
    stageOutcomeText,
    stageRowAge,
    stageSubline,
    TASK_FOLD_AT,
    tasksShown,
    toggleRow,
    workerRowTone,
    type BackgroundTaskRow,
    type ChecksFold,
    type ConductorFold,
    type RowSelection,
    type RowWhere,
    type StageOutcome,
    type TreePair,
} from "./agenttreemodel";
import { setAgentView } from "./agentview";
import { sameWaits, waitMap } from "./agentwaits";
import { jumpLabel, offscreenWaits, waitsOnYou, type WaitRect } from "./askingjump";
import { attentionAtom, splitAttention } from "./attentionstore";
import { BackgroundTaskPeek } from "./backgroundtaskpeek";
import {
    backgroundActivity,
    busyInBackground,
    launchedServers,
    shownState,
    withSubagents,
    type ShownState,
} from "./bgactivity";
import {
    treeLine,
    treeLineAsks,
    waitsOnUser,
    type BrainstormFile,
    type BuilderCheckRecord,
    type BuilderCheckView,
} from "./brainstormmodel";
import { showBrainstorm } from "./brainstormroute";
import { BrainstormRowLine } from "./brainstormrowline";
import { runStepView, runTreeText } from "./brainstormrunmodel";
import { brainstormAtom, builderCheckOf, shownBrainstormFile } from "./brainstormstore";
import { isUnseen } from "./canvasmodel";
import { canvasStateAtom } from "./canvasstore";
import { bubbleOpenAtom, toggleBubble } from "./chatbubblestore";
import { focusConversationSoon, focusReadOn } from "./chatfocusreadstore";
import { requestChatJump } from "./chatjump";
import { compactingNow } from "./chatmodel";
import { selectCellView } from "./chatmodestore";
import { rowStaysLit, type SpotRegion } from "./chatspotlight";
import { useChristmasDecor } from "./christmasstore";
import { leavingTabsAtom, withoutTabs } from "./closingstore";
import { conductorLines, conductorRowView, type ConductorRowView } from "./conductorrowmodel";
import { conductorSummariesAtom, useConductorSummaries } from "./conductorsummarystore";
import { canSleep, closePickedLabel } from "./consumers";
import { CouncilAvatar } from "./councilchat";
import type { CouncilTone } from "./councilmodel";
import { closeCouncil, councilOpenedAtom } from "./councilopened";
import { confirmRemoveCouncil } from "./councilremove";
import {
    councilListAtom,
    councilSelAtom,
    councilUnreadAtom,
    councilViewAtom,
    setCouncilPinned,
    stopCouncil,
    useCouncils,
} from "./councilstore";
import { detachedReadingAtom, dismissDetached, useDetachedPoll } from "./detachedstore";
import { devRosterAtom, devRosterReadyAtom } from "./devmock";
import { DigitHint } from "./digithint";
import { parseDocReview } from "./docreview";
import { openReview } from "./docreviewstore";
import { DONE_TITLE, doneSuggestion, ORIGIN_DONE_TITLE, startedRunLanded } from "./donesuggest";
import { DRAFT_TITLE, draftAgentIdsAtom } from "./draftmarks";
import { fallAsleepLabel, fallingAsleepOf } from "./fallasleepstore";
import { finalRowFocusId, type FinalTone } from "./finalstage";
import { useFinalStageView } from "./finalstageviews";
import { blockItems, pinnedRowCount, sidebarRows } from "./flatlist";
import { focusIntentAtom, intentSettled, selectedRowId, switchFocus } from "./focusswitch";
import { foldVariants, newlyOpened, rowProjects, shutVariants, type FoldCustom } from "./foldmotion";
import { isDividerDrag, isTreeItemDrag, type TreeItemDrag } from "./griddrop";
import { canOpenInSplit, isInSplit, openInSplit, projectGridsAtom, removeFromSplit, treeSplits } from "./gridstore";
import { LandedClose, useRunTabIds } from "./landedclose";
import { LandLine } from "./landprogressview";
import { laterKey, laterSince, laterTitle, markedAgentIds } from "./latermodel";
import { laterMarksAtom, setLater } from "./laterstore";
import { openLauncher } from "./launcherstore";
import { LEAD_MARK_CLASS, leadMark } from "./leadcardmodel";
import { rosterSeededAtom } from "./liveagents";
import { liveTokensAtom, useLiveTokens } from "./livetokensstore";
import { machineServersReadingAtom } from "./machineserversstore";
import { clockTime } from "./monitortasks";
import { PairJudgeLineSlot } from "./pairjudgelineview";
import { openPairOf } from "./pairopen";
import { PairSheet } from "./pairsheet";
import type { PairSheetPick } from "./pairsheetmodel";
import { startingJudgesAtom, usePairs, useRestingJudges } from "./pairstore";
import { parkedAge, parkedMeta, parkedTitle } from "./parkedmodel";
import { openParked, parkedLaunchesAtom, removeParkedWithUndo, showHeld, startHeld } from "./parkedstore";
import { PeerBlocks } from "./peerblockview";
import { PermissionRowLine, PermissionRowNote, useRowPermission } from "./permissionrow";
import { canPin, PIN_CAP, pinCount, pinnedAgentIds, pinRefusedMessage, type PinMarks } from "./pinmodel";
import { pinMarksAtom, setPinned } from "./pinstore";
import { planReviewCountAtom } from "./planreviewstore";
import { collapsedBlocksAtom, collapsedProjectsAtom, pinnedProjectsAtom, toggleFold } from "./projectfoldstore";
import { projectLabelsAtom, projectsAtom } from "./projectsstore";
import {
    agentsKept,
    blockRenameId,
    boardsKept,
    canMoveInto,
    effortTitleMap,
    foldMarks,
    groupingSessions,
    handBlockAgents,
    isLabelBlock,
    isOrderedBlock,
    itemDropPlan,
    mergeTargets,
    movedByHand,
    moveIntoTargets,
    moveMenuOf,
    newBlockId,
    renamedBlockKey,
    shownBlockKeys,
} from "./railblocks";
import { dockedTerminalAtom } from "./railstore";
import { sameRosterShape, useLiveAgent } from "./rostershare";
import { rowCols, type RamReading, type RowCell, type RowColKey } from "./rowcols";
import { AGENT_TREE_PX } from "./rowfields";
import { rowFieldsAtom } from "./rowfieldsstore";
import { projectOnFirstLine } from "./rowprojectinline";
import { RenameBox, startRowRename } from "./rowrename";
import { renamingRowAtom } from "./rowrenameatom";
import { cancellingRunIdsAtom, resumePausedRun, resumingRunIdsAtom } from "./runactions";
import { runEventsAtom } from "./runeventstore";
import {
    endedWorkerId,
    isEndedWorkerId,
    laneLabel,
    runAgentsOf,
    runFocusAgent,
    runPausedFor,
    runProgress,
    runTitle,
    stageLabel,
    taskElapsed,
    taskStateLabel,
    unmetDeps,
    workerAge,
    workerAsk,
    workerEnded,
    workerSubtext,
    type RunInfo,
} from "./runlineage";
import {
    openRunFold,
    toggleChecksOpen,
    toggleConductorRunsCollapsed,
    toggleRunCollapsed,
    toggleRunDoneOpen,
    toggleRunQueuedOpen,
    toggleTaskExtrasOpen,
    toggleTasksOpen,
    treeFoldsAtom,
    useRunDigests,
    useRunInfo,
} from "./runlineagestore";
import { dagProgressLabel, finishedRunLabel, runComplete, runStatusView, splitProgressText } from "./runmodel";
import { openRunFromAgent } from "./runopen";
import { brainstormRunSuperseded, finishedRun, hideableOriginRuns, originLinks, type OriginLink } from "./runorigin";
import { originLitTargets } from "./runoriginlit";
import {
    agentHoverProps,
    brainstormRunsAtom,
    hoveredAgentAtom,
    hoveredOriginAtom,
    originHoverProps,
    setOriginTargets,
    useOriginLit,
    useRunLit,
} from "./runoriginlitstore";
import {
    hiddenRunIdsAtom,
    hideStartedRuns,
    openOriginLink,
    openOriginSession,
    useOriginName,
    useOriginRuns,
} from "./runoriginstore";
import { isBlockedEntry, queuedMeta, queuedTooltip, type QueuedRow, type QueuedTooltip } from "./runqueuemodel";
import {
    confirmRemoveQueued,
    queuedRowsAtom,
    runQueueAtom,
    runQueuedNext,
    startQueuedNow,
    useRunQueueFeed,
} from "./runqueuestore";
import { openRunDag } from "./runrailsections";
import { runMenuEntries } from "./runrowmenu";
import { runStage, type StageTone } from "./runstage";
import { FINAL_FILL, PIP_FILL, SEG_FILL, taskStrip, taskStripLabel } from "./runstrip";
import { planReviewLensTitle } from "./runtimeline";
import { runtimeMeta } from "./runtimemeta";
import { showServiceMenu } from "./servicemenu";
import { canRestart, serviceHeaderLine, serviceRowWords, serviceTreeWords, treeServiceInput } from "./servicesmodel";
import {
    ensureServicesFeed,
    hiddenServicesAtom,
    openService,
    restartService,
    servicesAtom,
    setServiceHidden,
} from "./servicesstore";
import { getSubagentExpandAtom, toggleSubagentExpand } from "./session-models/agentstatusstore";
import { duplicateSession } from "./session-models/sessionsidebarmodel";
import {
    SUBAGENT_FOLD_AT,
    SUBAGENT_STATE_COLOR,
    subagentExpanded,
    visibleSubagents,
} from "./session-models/sessionviewmodel";
import { CLOSE_AGENT_LABEL } from "./sessiondelete";
import { sessionsArchiveAtom } from "./sessionsarchivestore";
import { openSettingsSection } from "./settingsstore";
import { startingMeta, type StartingRun } from "./startingrunsmodel";
import { cancelStartingRun, dismissStartingRun, retryStartingRun, startingRunsAtom } from "./startingrunsstore";
import { ServerMark, StatusDot } from "./statusdot";
import {
    backgroundTasksAtomFor,
    backgroundTasksByIdAtom,
    dismissedSubagentsAtom,
    dismissSubagent,
    focusSubagentAtom,
    monitorPeekAtom,
    openSubagent,
    subagentsAtomFor,
    subagentsByIdAtom,
} from "./subagentsstore";
import { showTerminalMenu, splitCellMenuItems, ToolGlyph } from "./terminalsrail";
import { terminalStatusLine, type TerminalStatusLine } from "./terminalstatus";
import { PanelWeb, TreeSpider } from "./themedecorview";
import { toolIcon, toolTerminalName, type ToolIconName } from "./toolsmodel";
import { failedAtom, installingAtom, loadTools, toolsStatusAtom } from "./toolsstore";
import { runningBackgroundTasks } from "./transcriptprojection";
import { chatReady, chatReadyFor } from "./transcriptviewcache";
import { detachedPeekTask, rowDetached, type DetachedTreeRow } from "./treedetached";
import { useTreeMoveLog } from "./treemoveslog";
import {
    agentItemKeys,
    applyDrop,
    dropTarget,
    nearestGap,
    orderAnchors,
    reconcileOrder,
    treeItemKey,
    type DropGap,
    type TreeMode,
} from "./treeorder";
import { folderServers, rowServers } from "./treeservers";
import { blockOrderAtom, setAgentItems, treeModeAtom, treeOrderAtom } from "./treeviewstore";
import { nestedIds, unreadLabel, unreadMenuChoice } from "./unreadagents";
import { markAllRead, markLastTurnUnread, unreadAgentsAtom } from "./unreadagentsstore";
import { isWaking } from "./wakingstore";
import { folderName } from "./worktreegone";
import { goneTerminalIdsAtom } from "./worktreegonestore";

// The agent rows picked with Ctrl/Cmd+click or Shift+click (agenttreemodel.ts), beside focusIdAtom, which stays the one
// selected agent: with none picked the focused agent is the selection. A plain click on any row empties it
// (selectAgentRow). Not persisted.
export const rowSelectionAtom = atom<RowSelection>(NO_ROW_SELECTION) as PrimitiveAtom<RowSelection>;

// choosing an agent's row brings its terminal back from a council, an Overview or one of its subagents; one whose Chat reads
// with focus read takes the keyboard in its conversation, so J/K step its blocks without a click there first (the
// arrows in the tree do not come through here, so they still move from agent to agent), unless the pick is to type into it.
// The pick draws in a transition, its row marked at once (focusswitch.ts), so the conversation is looked for over more
// frames than a pick drawn at once needs: the old agent stays on screen until the new one has drawn.
// `waitForChat`: a click on the row, which waits for the agent's Chat to have its first read before it draws, the old
// agent staying on screen (transcriptviewcache.ts chatReady). Other callers move the focus with no wait: what they do
// next may read it.
// `alone`: the agent to show alone once the focus is on it (a double-click on a bubble of the board in front,
// boardbubbles.ts aloneOnDoubleClick). It is written with the focus, in the same transition, after pickFromTree's own mark:
// written by the caller after this returns, it would land before the focus does (the switch waits for the Chat's read, or
// draws in a transition), and the Agent surface lets a mark lapse while the focus it names has not drawn.
const PICK_CONVERSATION_FRAMES = 150;
export function selectAgentRow(model: AgentsViewModel, id: string, waitForChat = false, alone?: string): void {
    switchFocus(
        model,
        id,
        () => {
            // a board's bubble shows alone unless its board is the one in front (pickFromTree)
            pickFromTree(model, id);
            globalStore.set(rowSelectionAtom, selectOnly(id));
            globalStore.set(model.focusIdAtom, id);
            globalStore.set(model.focusReplyAtom, false);
            globalStore.set(focusSubagentAtom, null);
            showTerminal();
            if (alone !== undefined) {
                globalStore.set(bubbleAloneAtom, alone);
            }
        },
        waitForChat ? chatReadyFor(model, id) : undefined
    );
    if (focusReadOn(id) && globalStore.get(model.typingFollowsAtom) !== id) {
        focusConversationSoon(id, PICK_CONVERSATION_FRAMES);
    }
}

// a pause this long on an agent's row reads its Chat's first window ahead, so the click that follows finds it kept; the
// pointer passing over rows on its way elsewhere reads nothing (ms)
const PREFETCH_PAUSE_MS = 80;
function usePrefetchOnPause(agent: AgentVM): { onMouseEnter: () => void; onMouseLeave: () => void } {
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const stop = () => {
        clearTimeout(timer.current);
        timer.current = undefined;
    };
    useEffect(() => stop, []);
    return {
        onMouseEnter: () => {
            stop();
            timer.current = setTimeout(() => {
                timer.current = undefined;
                void chatReady(agent);
            }, PREFETCH_PAUSE_MS);
        },
        onMouseLeave: stop,
    };
}

// the row that reads as selected: the agent a switch is drawing toward, else the focused one, unless the centre is showing
// a council, an Overview or a held agent instead, or a board with no bubble stands in its place (the board's row is the
// selected one then; boardbubblesstore.ts standInForAtom)
function useSelectedRowId(model: AgentsViewModel): string | undefined {
    const focusId = useAtomValue(model.focusIdAtom);
    const intent = useAtomValue(focusIntentAtom);
    const mode = useAtomValue(centerModeAtom);
    const standIn = useAtomValue(standInForAtom(model));
    const id = selectedRowId(intent, focusId, mode);
    return id != null && id === standIn ? undefined : id;
}

// A live agent's row is the drag source for the grid: dropped on a cell of the Agent surface it splits the view.
// A row with no terminal to show (a done worker, a launch with no block yet) is not draggable.
function dragSource(agent: AgentVM | undefined, enabled: boolean): React.HTMLAttributes<HTMLDivElement> {
    if (agent == null || !enabled || agent.blockId == null) {
        return {};
    }
    return {
        draggable: true,
        onDragStart: (e) => beginAgentDrag(e, agent.id),
        onDragEnd: endAgentDrag,
    };
}

// "Open in split" adds the agent as a new cell beside the focused one. Disabled when it already has a cell, the grid
// is full or the roster is not seeded yet (a grid operation prunes against the roster as it is); empty for an agent
// with no terminal. The palette has the same action (cockpit/actions/agent.ts). A cell of a split (any project's) offers
// Remove from split and End split instead, as its cell in the split row is where the split is reached from.
function splitMenuItem(model: AgentsViewModel, agent: AgentVM): ContextMenuItem[] {
    if (agent.blockId == null) {
        return [];
    }
    if (isInSplit(model, agent.id)) {
        return splitCellMenuItems(model, agent.id);
    }
    return [
        {
            label: "Open in split",
            icon: <Columns2 size={15} />,
            enabled: globalStore.get(rosterSeededAtom) && canOpenInSplit(model, agent.id),
            // plain focus when it can no longer be split (the grid changed after the menu opened)
            click: () => {
                if (!openInSplit(model, agent.id)) {
                    model.openTerminal(agent.id);
                }
            },
        },
    ];
}

const RUN_ACTION_ICONS: Record<string, React.ReactNode> = {
    "run:dag": <Workflow size={15} />,
    "run:diff": <FileDiff size={15} />,
    "run:lead-terminal": <SquareTerminal size={15} />,
    "run:workers": <Users size={15} />,
    "run:relaunch": <RotateCcw size={15} />,
    "run:resume": <Play size={15} />,
    "run:stop-worker": <Square size={15} />,
    "run:cancel": <Ban size={15} />,
};

// The run part of a run row's menu (runrowmenu.ts): Open in Jarvis (Ctrl peeks), then the palette's run actions that
// fit a menu and Copy run id; its destructive ones come apart for the menu's danger end. Until the lineage and the run
// object have loaded only the open and the copy are offered. `skip` is what the row's own items already do.
function runMenuItems(
    model: AgentsViewModel,
    runId: string,
    skip: string[] = []
): { items: ContextMenuItem[]; danger: ContextMenuItem[] } {
    const open: ContextMenuItem = {
        label: "Open in Jarvis",
        icon: <ExternalLink size={15} />,
        // a menu item's click carries no event, so Ctrl is read from the held flag
        click: () => {
            const target = { kind: "run", runId } as const;
            fireAndForget(() =>
                globalStore.get(ctrlHeldAtom) ? peekTarget(model, target) : openTarget(model, target)
            );
        },
    };
    const copyId: ContextMenuItem = {
        label: "Copy run id",
        icon: <Hash size={15} />,
        click: () => void navigator.clipboard.writeText(runId),
    };
    const lineage = globalStore.get(model.lineageAtom);
    const info = lineage.runs[runId];
    const run = WOS.getObjectValue<Run>(WOS.makeORef("run", runId));
    if (info == null || run == null) {
        return { items: [open, copyId], danger: [] };
    }
    const thing = buildRunThing({ channelId: info.channelId, run }, globalStore.get(model.agentsAtom), lineage, {
        events: globalStore.get(runEventsAtom(runId)),
        cancelling: globalStore.get(cancellingRunIdsAtom).has(runId),
    });
    const items: ContextMenuItem[] = [open];
    const danger: ContextMenuItem[] = [];
    for (const entry of runMenuEntries(RUN_KIND.actions, thing, new Set(["run:open", ...skip]))) {
        const { action } = entry;
        const label = action.label.replace(/…$/, "");
        // the palette shows a rejected action; a menu has closed by then, so it is a toast
        const act = (value?: string) =>
            fireAndForget(async () => {
                try {
                    await action.run(thing, { model }, value);
                } catch (e) {
                    pushToast({
                        title: `${label} failed`,
                        message: e instanceof Error ? e.message : String(e),
                        level: "error",
                    });
                }
            });
        const icon = RUN_ACTION_ICONS[action.id];
        if (entry.kind === "pick") {
            items.push({
                label,
                icon,
                submenu: entry.options.map((o) => ({ label: o.label, click: () => act(o.value) })),
            });
        } else {
            (action.destructive ? danger : items).push({
                label,
                icon,
                danger: action.destructive,
                click: () => act(),
            });
        }
    }
    items.push(copyId);
    return { items, danger };
}

// Mark as read for an agent with unread turns, Mark as unread for one without (its last finished turn counts again).
// Left out where a count would be dropped at once (unreadMenuChoice): an agent asking, a run's worker, a dead launch.
function unreadMenuItems(model: AgentsViewModel, agent: AgentVM): ContextMenuItem[] {
    const count = globalStore.get(unreadAgentsAtom).get(agent.id) ?? 0;
    const agents = globalStore.get(model.agentsAtom);
    const choice = unreadMenuChoice(count, agent, nestedIds(globalStore.get(model.lineageAtom), agents));
    if (choice === "read") {
        return [{ label: "Mark as read", icon: <CheckCheck size={15} />, click: () => markAllRead(agent.id) }];
    }
    if (choice === "unread") {
        return [
            {
                label: "Mark as unread",
                icon: <CircleDot size={15} />,
                click: () => markLastTurnUnread(model, agent.id),
            },
        ];
    }
    return [];
}

// Wake for a sleeping agent, Sleep for an awake idle one that the server may sleep: a terminal, a background agent,
// a codex agent and anything a run owns (its engine wakes and ends those) are refused there, so the menu leaves
// them out. A failed Wake toasts here; Sleep owns its confirm and toasts in sleepWithConfirm.
function sleepMenuItems(agent: AgentVM): ContextMenuItem[] {
    if (agent.sleeping) {
        return [
            {
                label: isWaking(agent.id) ? "Waking…" : "Wake",
                icon: <Sun size={15} />,
                enabled: !isWaking(agent.id),
                click: () =>
                    fireAndForget(async () => {
                        try {
                            await wakeAgent(agent.id);
                        } catch (e) {
                            wakeErrorToast(agent.name, e);
                        }
                    }),
            },
        ];
    }
    // a Sleep already under way (the call, or the compaction before it, while the agent works) says so and takes no
    // second press
    const falling = fallingAsleepOf(agent.id, false);
    if (falling != null) {
        return [{ label: fallAsleepLabel(falling), icon: <Moon size={15} />, enabled: false }];
    }
    if (!canSleep(agent)) {
        return [];
    }
    return [{ label: "Sleep", icon: <Moon size={15} />, click: () => fireAndForget(() => sleepWithConfirm(agent)) }];
}

// A board's bubble: Remove from board, which leaves it in the tree as a plain agent of its folder (removeFromBoard).
function boardMenuItems(model: AgentsViewModel, agent: AgentVM): ContextMenuItem[] {
    if (boardOfBubble(globalStore.get(boardBubblesAtom), agent.id) == null) {
        return [];
    }
    return [{ label: "Remove from board", icon: <Unlink size={15} />, click: () => removeFromBoard(model, agent.id) }];
}

// What the name box of a new block files its agent against: the agent, its session, the block it is drawn in, and the block
// keys as the rail draws them. "New block…" sets it from the `moveMenuOf` result the menu was built from, together with
// `renamingRowAtom` (`newBlockId`), and the box reads it when it commits.
interface NewBlockAt {
    agentId: string;
    sessionId: string;
    from: string;
    shown: string[];
}
const newBlockAtAtom = atom<NewBlockAt | null>(null) as PrimitiveAtom<NewBlockAt | null>;

// "Move to block" on an agent's row, and under it "New block…". By work only, read as the menu opens: the other modes cut no
// blocks, so a place filed there would show nothing until the mode changed, and the menu never changes the mode for the
// person. The submenu lists the blocks the rail draws now (activeNavRows), with none hidden as pinned; the agent's own is
// ticked and cannot be picked; Other is last when it holds anything. An agent that heads no item (one nested under another,
// its row belongs to that agent's item) has no block to move out of, so the item is left out; one with no transcript has
// no session to file, so the item is off and says why.
function moveToBlockMenuItems(model: AgentsViewModel, agent: AgentVM): ContextMenuItem[] {
    if (globalStore.get(treeModeAtom) !== "work") {
        return [];
    }
    const agents = globalStore.get(model.agentsAtom);
    const menu = moveMenuOf(
        blockItems(activeNavRows(model, { unfolded: true }), pinnedAgentIds(globalStore.get(pinMarksAtom), agents)),
        {
            places: globalStore.get(blockPlacesAtom),
            effortTitles: effortTitleMap(globalStore.get(effortSummariesAtom)),
            order: globalStore.get(blockOrderAtom),
            made: globalStore.get(madeBlocksAtom),
            // the list is the one the rail draws, child blocks included
            parents: globalStore.get(blockParentsAtom),
        },
        agent.id
    );
    if (menu == null) {
        return [];
    }
    const { sessionId, from, shown } = menu;
    const label = "Move to block";
    const icon = <FolderInput size={15} />;
    if (sessionId == null) {
        return [
            {
                label,
                icon,
                enabled: false,
                title: "This agent has no transcript yet, so it cannot be filed in a block",
            },
        ];
    }
    return [
        {
            label,
            icon,
            submenu: [
                ...menu.choices.map(
                    (c): ContextMenuItem => ({
                        label: c.label,
                        type: "radio",
                        checked: c.current,
                        enabled: !c.current,
                        attrs: { "data-move-block": c.key },
                        click: () => void moveToBlock(sessionId, c.key),
                    })
                ),
                { type: "separator" },
                {
                    label: "New block…",
                    icon: <Plus size={15} />,
                    click: () => {
                        globalStore.set(newBlockAtAtom, { agentId: agent.id, sessionId, from, shown });
                        globalStore.set(renamingRowAtom, newBlockId(agent.id));
                    },
                },
            ],
        },
    ];
}

// An open agent's way out, last in its menus: Close (a plain row: the conversation stays in History and the reopen chord
// brings it back; it closes with no dialog unless the agent is working or leads a run). Delete is under More
// (agentmoremenu.tsx). `from` names the menu in the [close] lines.
function closeMenuItem(model: AgentsViewModel | undefined, agent: AgentVM, from: string): ContextMenuItem {
    return {
        label: CLOSE_AGENT_LABEL,
        icon: <X size={15} />,
        // not while a wake relaunches it (confirmCloseSession refuses then too)
        enabled: !isWaking(agent.id),
        click: () => confirmCloseSession(agent, model, from),
    };
}

function copyNameItem(agent: AgentVM): ContextMenuItem {
    return {
        label: "Copy name",
        icon: <Copy size={15} />,
        click: () => void navigator.clipboard.writeText(agent.name),
    };
}

// An agent's row menu, which ParentRow and the agent's cell in a split row (SplitCell) share: its marks and its place in
// the list, then what is done to it, with the rare items and Delete under More, and Close alone at the end. A lead's row
// is also its run's: with `lead` the run's items follow the agent's, and Cancel run sits beside Close. The lead's terminal
// is the row itself. `later` is whether its transcript is marked to read later. `selection` is what the row's menu offers
// for the agents picked with it (Discuss together, from two).
function agentRowMenuItems(
    model: AgentsViewModel,
    agent: AgentVM,
    lead: RunInfo | undefined,
    later: boolean,
    pinned: boolean,
    selection: ContextMenuItem[] = []
): ContextMenuItem[] {
    const runMenu = lead != null ? runMenuItems(model, lead.runId, ["run:lead-terminal"]) : null;
    return [
        ...selection,
        { label: "Rename", icon: <Pencil size={15} />, click: () => startRowRename(agent.id) },
        ...(lead == null ? [pinMenuItem(model, agent.transcriptPath, pinned)] : []),
        laterMenuItem(agent.transcriptPath, later),
        ...unreadMenuItems(model, agent),
        ...moveToBlockMenuItems(model, agent),
        { type: "separator" },
        ...splitMenuItem(model, agent),
        ...sleepMenuItems(agent),
        ...boardMenuItems(model, agent),
        idMenuItem(agent),
        ...moreMenuItems(agent, "tree menu", [
            { label: "Duplicate", icon: <CopyPlus size={15} />, click: () => duplicateSession(model, agent.id) },
            copyNameItem(agent),
        ]),
        ...(runMenu != null ? [{ type: "separator" } as const, ...runMenu.items] : []),
        { type: "separator" },
        ...(runMenu?.danger ?? []),
        closeMenuItem(model, agent, "tree menu"),
    ];
}

// A board bubble's right-click menu (chatbubbleview.tsx BubbleStack): its chat window first (open or fold it, show the agent
// alone off the board), then the agent's own items that make sense away from its tree row (no Rename: its box is the
// row's), Remove from board, Copy id, More with Copy name and Delete, and Close last.
export function bubbleMenuItems(model: AgentsViewModel, agent: AgentVM): ContextMenuItem[] {
    const open = globalStore.get(bubbleOpenAtom).has(agent.id);
    return [
        {
            label: open ? "Fold chat" : "Open chat",
            icon: <MessagesSquare size={15} />,
            click: () => toggleBubble(agent.id),
        },
        {
            label: "Show alone",
            icon: <SquareArrowOutUpRight size={15} />,
            click: () => dockBubble(model, agent.id),
        },
        { type: "separator" },
        ...sleepMenuItems(agent),
        ...boardMenuItems(model, agent),
        idMenuItem(agent),
        ...moreMenuItems(agent, "bubble menu", [copyNameItem(agent)]),
        { type: "separator" },
        closeMenuItem(model, agent, "bubble menu"),
    ];
}

// The short menu of a run's worker or stage row (WorkerRow, StageRow) and of its cell in a split row: the split items
// (none once the task is `ended`, whose transcript has no terminal to split), a separator, Close. No Delete: a worker
// shares its run (canDeleteAgent says no for any agent with a runId).
function taskRowMenuItems(model: AgentsViewModel, agent: AgentVM, ended = false): ContextMenuItem[] {
    const split = ended ? [] : splitMenuItem(model, agent);
    return [
        ...split,
        ...(split.length > 0 ? [{ type: "separator" as const }] : []),
        closeMenuItem(undefined, agent, "tree menu"),
    ];
}

const PULSE = "pulse-dot";

// An agent row's Alt+1..9 digit (agentDigits), shown over its leading mark only while Alt is held (digithints.ts).
function useHeldDigit(digit: number | undefined): number | undefined {
    return useAtomValue(digitHintAtom) === "alt" ? digit : undefined;
}

// Every row's leading mark sits in one column, so dots, icons and fold marks line up down the tree.
export function Slot({ children }: { children: React.ReactNode }) {
    return <span className="flex w-[14px] shrink-0 items-center justify-center">{children}</span>;
}

// A nested row's tree guides: one line per level above it, through that level's leading column. A run nests under the
// agent that started it with no depth limit, so the columns are computed rather than listed: 18px and 35px at the first
// two levels, as the run's workers and their extra tabs always had.
const GUIDE_PX = 18;
const LEVEL_PX = 17;

export function Guides({ depth }: { depth: number }) {
    return (
        <>
            {Array.from({ length: depth }, (_, i) => (
                <span
                    key={i}
                    className="absolute inset-y-0 w-px bg-edge-strong"
                    style={{ left: GUIDE_PX + LEVEL_PX * i }}
                />
            ))}
        </>
    );
}

// the left padding that puts a nested row's leading column `depth` levels in: 28px at the first level, 45px at the
// second (the pl-[28px] and pl-[45px] of the rows nested a fixed level in)
export function levelPad(depth: number): number {
    return GUIDE_PX - 7 + LEVEL_PX * depth;
}

// `word` follows the label only where its @container line has room for it, so a narrow sidebar keeps just the count;
// `wide` asks for more room, for a line that also holds a run's progress and badges; `crowded` more still, for an
// agent's line that holds two fold chips beside its RAM, tokens and age (with both words it ran past the row's end)
function FoldChip({
    label,
    word,
    wide,
    crowded,
    open,
    onToggle,
    ariaShow,
    ariaHide,
}: {
    label: string;
    word?: string;
    wide?: boolean;
    crowded?: boolean;
    open: boolean;
    onToggle: () => void;
    ariaShow: string;
    ariaHide: string;
}) {
    return (
        <button
            type="button"
            onClick={(e) => {
                e.stopPropagation();
                onToggle();
            }}
            aria-label={open ? ariaHide : ariaShow}
            aria-expanded={open}
            title={word ? `${label} ${word}` : undefined}
            className="inline-flex h-[18px] flex-none items-center gap-[3px] rounded-[5px] border border-edge-mid bg-surface-hover pl-[3px] pr-[6px] text-[10.5px] font-semibold tabular-nums text-ink-mid hover:border-accent hover:text-accent-soft"
        >
            {open ? <ChevronDown size={10} aria-hidden /> : <ChevronRight size={10} aria-hidden />}
            {label}
            {word ? (
                <span
                    className={cn("hidden", crowded ? "@[320px]:inline" : wide ? "@[250px]:inline" : "@[200px]:inline")}
                >
                    {word}
                </span>
            ) : null}
        </button>
    );
}

// A brainstorming agent's fold of the builder check and judge rows under it: a chevron, then one mark per session in
// row order (a check once it answered, a dot while it reads or after it failed or stopped), so the folded row still says
// how its checks went
const CHECK_DOT: Record<Exclude<BuilderCheckRecord["state"], "answered">, string> = {
    reading: cn("bg-accent", PULSE),
    failed: "bg-error",
    stopped: "bg-warning",
};

function ChecksChip({ agentId, checks }: { agentId: string; checks: ChecksFold }) {
    const { states, open, key } = checks;
    return (
        <button
            type="button"
            data-agent-checks={agentId}
            onClick={(e) => {
                e.stopPropagation();
                toggleChecksOpen(agentId, open, key);
            }}
            aria-label={open ? "Hide checks" : "Show checks"}
            aria-expanded={open}
            title={`${states.length} ${states.length === 1 ? "check" : "checks"}: ${states.join(", ")}`}
            className="inline-flex h-[18px] flex-none cursor-pointer items-center gap-[4px] rounded-[5px] border border-edge-mid bg-surface-hover pl-[3px] pr-[6px] text-ink-mid hover:border-accent hover:text-accent-soft"
        >
            <ChevronRight
                size={10}
                aria-hidden
                className={cn("transition-transform duration-[140ms]", open && "rotate-90")}
            />
            {states.map((s, i) =>
                s === "answered" ? (
                    <Check key={i} size={10} strokeWidth={2.6} aria-hidden className="-mx-[1px] text-success" />
                ) : (
                    <span key={i} className={cn("h-[6px] w-[6px] rounded-full", CHECK_DOT[s])} />
                )
            )}
        </button>
    );
}

// One click from anywhere on the surface to an agent's brainstorm or canvas, and back to its terminal when that pane
// is the one showing: an icon beside the name, with the accent dot while a canvas holds boards you have not looked at.
// An agent with a brainstorm never shows its canvas (the brainstorm pane opens its boards), so its chip is the
// brainstorm's. The click must not reach the row, which would only focus the agent in whatever mode it was left
function PaneTag({ model, id }: { model: AgentsViewModel; id: string }) {
    const canvas = useAtomValue(canvasStateAtom(id));
    const brainstorm = useAtomValue(brainstormAtom(id));
    const selected = useSelectedRowId(model) === id;
    if (brainstorm == null && canvas == null) {
        return null;
    }
    const pane = brainstorm != null ? "brainstorm" : "canvas";
    const showing = selected && (brainstorm != null ? brainstorm.mode === "brainstorm" : canvas?.mode === "canvas");
    const unseen = brainstorm == null && canvas != null && isUnseen(canvas);
    return (
        <button
            type="button"
            aria-pressed={showing}
            onClick={(e) => {
                e.stopPropagation();
                globalStore.set(model.focusIdAtom, id);
                showTerminal();
                // the brainstorm goes through its one door: during the talk phase that is the rail's Brainstorm tab, with
                // Chat or the terminal staying in the center. The agent is read now, not subscribed to per row
                const agent = globalStore.get(model.agentsAtom).find((a) => a.id === id);
                if (!showing && pane === "brainstorm" && agent != null) {
                    showBrainstorm(agent);
                    return;
                }
                setAgentView(id, showing ? "terminal" : pane, Date.now());
            }}
            title={
                showing
                    ? "Back to the terminal"
                    : unseen
                      ? "Show the canvas (updated since you last looked)"
                      : `Show the ${pane}`
            }
            aria-label={showing ? "Back to the terminal" : `Show the ${pane}`}
            data-agent-canvas={brainstorm == null ? id : undefined}
            data-agent-brainstorm={brainstorm != null ? id : undefined}
            className={cn(
                "relative flex h-[16px] w-[16px] flex-none cursor-pointer items-center justify-center rounded-[4px]",
                showing ? "bg-accentbg text-accent" : "text-accent-soft hover:bg-surface-hover"
            )}
        >
            {brainstorm != null ? (
                <MessageCircleQuestion size={12} strokeWidth={2} aria-hidden />
            ) : (
                <PenTool size={11} strokeWidth={2} aria-hidden />
            )}
            {unseen ? (
                <span
                    aria-label="updated since you last looked"
                    className="absolute right-[0px] top-[0px] h-[5px] w-[5px] rounded-full bg-accent"
                />
            ) : null}
        </button>
    );
}

// replaces a row's model and branch while the agent brainstorms (its chip names it): the question it asks, or the
// work it is at; once the person approved, the run it started, the run's own state leading, which links to it
// A cancelled run gives way to the run chip once that names something newer (brainstormRunSuperseded): the line goes,
// rather than read `cancelled` beside the plan queued to run again.
function BrainstormTreeLine({
    model,
    f,
    check,
    asking,
    originLink,
}: {
    model: AgentsViewModel;
    f: BrainstormFile;
    check: BuilderCheckView;
    asking: boolean;
    originLink: OriginLink | null;
}) {
    const info = useRunInfo(f.run);
    const view = f.run != null ? runStepView(f.run, info.run, info.loaded) : null;
    if (brainstormRunSuperseded(f.run ?? undefined, info.run?.status, originLink)) {
        return null;
    }
    const line = treeLine(f, asking, view ? runTreeText(f.run!, view) : undefined, check);
    return (
        <span data-brainstorm-tree-line className="flex min-w-0 items-baseline">
            {line.runId != null ? (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        fireAndForget(() => openRunFromAgent(model, line.runId!));
                    }}
                    title="Show the run in the tree"
                    className="min-w-0 cursor-pointer truncate text-left text-ink-mid hover:underline"
                >
                    {line.text}
                </button>
            ) : (
                <span className={cn("min-w-0 truncate", asking && "text-warning")}>{line.text}</span>
            )}
        </span>
    );
}

// The mark a row takes while the pointer is on what is linked to it: a run its agent started, the agent that started its
// run, one whose agent its fold hides, or its agent's bubble on a board. A thin accent edge and no fill, so it never reads
// as the selected row's fill or the hovered row's; behind the row's content (its row turns `isolate` while lit, so the
// edge stays inside it). It comes and goes with the pointer, with no motion, so moving across runs leaves no trail.
function OriginLitWash() {
    return (
        <span
            aria-hidden
            data-origin-lit
            className="pointer-events-none absolute inset-0 -z-[1] rounded-[6px] ring-1 ring-inset ring-accent/60"
        />
    );
}

// A folder's agents working now, folded or open: the working dot an agent's row draws, and how many; the words are its
// label, so the folded row has room for its name
function RunningBadge({ n }: { n: number }) {
    return (
        <span
            data-folder-running={n}
            title={`${n} running`}
            aria-label={`${n} running`}
            className="flex flex-none items-center gap-[4px] whitespace-nowrap text-[11px] tabular-nums text-muted"
        >
            <StatusDot state="working" pulse className="!h-[6px] !w-[6px]" />
            {n}
        </span>
    );
}

// The sessions marked for later that a folded folder hides: the amber ribbon a marked
// row hangs (LaterMark), standing on the line here, and how many, as RunningBadge draws its dot and number
function FoldedLater({ n }: { n: number }) {
    const label = `${n} marked for later`;
    return (
        <span
            data-folded-later={n}
            title={label}
            aria-label={label}
            className="flex h-[14px] flex-none items-center gap-[3px] whitespace-nowrap text-[11px] tabular-nums text-muted"
        >
            <span
                aria-hidden
                className="h-[10px] w-[7px] flex-none rounded-t-[1px] bg-warning [clip-path:polygon(0_0,100%_0,100%_100%,50%_70%,0_100%)]"
            />
            {n}
        </span>
    );
}

// What a folded folder holds, the nav rail's agent mark and a terminal's, each with its number, so it fits beside the
// name and the badges; folderCounts' words are its label. It is the part of the far end that gives way: a mark that
// finds no room wraps onto a hidden second line, whole.
function FolderCounts({ agents, terminals, services }: { agents: number; terminals: number; services: number }) {
    const label = folderCounts(agents, terminals, services);
    if (label === "") {
        return null;
    }
    return (
        <span
            data-folder-counts={label}
            title={label}
            aria-label={label}
            className="flex h-[14px] min-w-0 flex-wrap content-start items-center gap-x-[6px] overflow-hidden whitespace-nowrap text-[11px] tabular-nums text-ink-faint"
        >
            {agents > 0 ? (
                <span className="flex h-[14px] flex-none items-center gap-[3px]">
                    <Bot size={11} aria-hidden />
                    {agents}
                </span>
            ) : null}
            {terminals > 0 ? (
                <span className="flex h-[14px] flex-none items-center gap-[3px]">
                    <SquareTerminal size={11} aria-hidden />
                    {terminals}
                </span>
            ) : null}
            {services > 0 ? (
                <span className="flex h-[14px] flex-none items-center gap-[3px]">
                    <AppWindow size={11} aria-hidden />
                    {services}
                </span>
            ) : null}
        </span>
    );
}

// `conductor`: it is a conductor's row's, which folds its runs over the asks inside them (data-conductor-asking)
function AskingBadge({ n, conductor }: { n: number; conductor?: boolean }) {
    return (
        <span
            data-conductor-asking={conductor ? "" : undefined}
            className="whitespace-nowrap text-[11px] font-semibold tabular-nums text-warning"
        >
            {n} asking
        </span>
    );
}

// what every row that is no conductor's reads in place of a summary, so none of them subscribes to the summaries
const NO_CONDUCTOR_SUMMARY: Atom<EffortSummary | undefined> = atom<EffortSummary | undefined>(undefined);

const CONDUCTOR_LINE_INK: Record<NonNullable<ConductorRowView["line"]>["tone"], string> = {
    muted: "text-muted",
    warning: "text-warning",
    success: "text-success",
};

// A conductor's count (`48/59 chunks`, `plan grew from 4 to 9 chunks`), on a line of its own under the row's second line
// (the runs chip and the columns): a button that opens the initiative through the one router and never selects the row.
// The tooltip is a heading and its detail (DESIGN.md, Tooltips): the next chunk over the action.
function ConductorCount({
    model,
    effortId,
    line,
}: {
    model: AgentsViewModel;
    effortId: string;
    line: NonNullable<ConductorRowView["line"]>;
}) {
    return (
        <button
            type="button"
            data-conductor-line
            onClick={(e) => {
                e.stopPropagation();
                fireAndForget(() => openOrPeek(model, { kind: "effort", effortId }, e));
            }}
            title={line.detail != null ? `Next: ${line.detail}\n\nOpen the initiative` : "Open the initiative"}
            className={cn(
                "flex min-w-0 cursor-pointer items-center gap-[4px] text-left text-[10.5px] hover:underline",
                CONDUCTOR_LINE_INK[line.tone]
            )}
        >
            {line.done ? (
                <Check size={10} strokeWidth={2.4} aria-hidden data-conductor-done className="flex-none" />
            ) : null}
            <span className="truncate">{line.text}</span>
        </button>
    );
}

// TaskStripBar is a run's per-task strip under its second line: a segment per task, or one bar for a long plan,
// then a divider and the tail every run ends in: Final check, Wrap-up, Land (runstage.ts), so a run whose tasks are
// all green still shows it is not over.
function TaskStripBar({ run }: { run: RunInfo }) {
    const stage = runStage(run);
    const strip = taskStrip(run.dag, run.digest, stage.paused);
    if (strip == null) {
        return null;
    }
    const tail = stage.tail;
    return (
        <div
            role="img"
            aria-label={`${taskStripLabel(run.dag, run.digest)}; ${tail.map((p) => `${p.name} ${p.state}`).join(", ")}`}
            className="mt-[6px] flex h-[3px] gap-[5px]"
        >
            <span className="flex min-w-0 flex-1 gap-[2px]">
                {strip.kind === "segments" ? (
                    strip.states.map((st, i) => (
                        <span key={i} className={cn("min-w-[2px] flex-1 rounded-[1.5px]", SEG_FILL[st])} />
                    ))
                ) : (
                    <>
                        <span className="min-w-0 rounded-[1.5px] bg-success" style={{ flexGrow: strip.done }} />
                        <span
                            className="min-w-0 rounded-[1.5px] bg-edge-strong"
                            style={{ flexGrow: strip.total - strip.done }}
                        />
                    </>
                )}
            </span>
            <span data-run-strip-tail className="flex flex-none gap-[2px] border-l border-edge-strong pl-[5px]">
                {tail.map((p) => (
                    <span
                        key={p.name}
                        data-pip={p.state}
                        title={`${p.name}: ${p.state}`}
                        className={cn("w-3 rounded-[1.5px]", PIP_FILL[p.state])}
                    />
                ))}
            </span>
        </div>
    );
}

// a finished run's check and word; a run that landed with its final check unverified says so, in the amber a held
// land uses, so "Complete" does not claim more than the engine could check. While the Christmas decor shows a verified
// run's check is a gift, as its done tasks are gifts under the Office's tree; an unverified one keeps its check
function RunCompleteLabel({ run }: { run: RunInfo }) {
    const unverified = runStage(run).outcome === "unverified";
    const label = `${finishedRunLabel(run)}${unverified ? " · unverified" : ""}`;
    const gift = useChristmasDecor() && !unverified;
    const Mark = gift ? Gift : Check;
    return (
        <span
            data-run-complete={unverified ? "unverified" : "done"}
            className={cn("flex min-w-0 items-center gap-[5px]", unverified ? "text-warning" : "text-success")}
        >
            <Mark size={11} aria-hidden data-run-gift={gift ? "" : undefined} className="flex-none" />
            <span className="truncate" title={label}>
                {label}
            </span>
        </span>
    );
}

// the progress line's colour by the run's stage: amber when it needs you, red when its final check failed, green
// while the engine moves it on, and the quiet grey otherwise
const PROGRESS_TEXT: Record<StageTone, string> = {
    asking: "text-warning",
    error: "text-error",
    running: "text-working",
    working: "text-muted",
    muted: "text-muted",
    done: "text-muted",
};

// the ↰ on a run's second line: the session that started it with `wsh runs start`, named in its tooltip only, since
// that session's own row says it. A click focuses that session (the row's own click is for the row). Rendered only
// while the session's tab is in the roster.
function OriginFrom({ model, run }: { model: AgentsViewModel; run: Pick<RunInfo, "originId"> }) {
    const name = useOriginName(model, run.originId);
    if (name == null || !run.originId) {
        return null;
    }
    const tabId = run.originId;
    return (
        <button
            type="button"
            data-origin-from={tabId}
            title={`Started from ${name}`}
            aria-label={`Started from ${name}`}
            onClick={(e) => {
                e.stopPropagation();
                openOriginSession(model, tabId);
            }}
            className="flex flex-none cursor-pointer items-center text-ink-faint hover:text-primary"
        >
            <CornerUpLeft size={11} strokeWidth={2} aria-hidden />
        </button>
    );
}

// the runs and queued plans a session started, as one chip on its meta line: the run glyph and where they stand
// (`3/5`, `queued #2`, `merged`, `2 runs`), the run named in full in its tooltip, since the run's own row says it. A
// click goes to the run (or its queued row). Its own ink: a sleeping row's dimming leaves it be, as the person may
// still be talking to that session.
// The run chip, and on hover an × that hides its finished runs from it (onHide; absent when none is finished)
function OriginChip({
    model,
    link,
    onHide,
    hideCount,
}: {
    model: AgentsViewModel;
    link: OriginLink;
    onHide?: () => void;
    hideCount: number;
}) {
    const hideLabel = hideCount === 1 ? "Hide the finished run" : `Hide the ${hideCount} finished runs`;
    return (
        <span className="group/origin flex min-w-0 items-center gap-[3px]">
            <button
                type="button"
                data-origin-link
                title={link.title}
                aria-label={link.title}
                onClick={(e) => {
                    e.stopPropagation();
                    openOriginLink(model, link.target);
                }}
                className="flex min-w-0 cursor-pointer items-center gap-[3px] text-muted hover:text-primary"
            >
                <Workflow size={11} strokeWidth={1.8} aria-hidden className="flex-none" />
                {link.label ? <span className="truncate">{link.label}</span> : null}
            </button>
            {onHide != null ? (
                <button
                    type="button"
                    data-origin-hide
                    title={hideLabel}
                    aria-label={hideLabel}
                    onClick={(e) => {
                        e.stopPropagation();
                        onHide();
                    }}
                    className="flex flex-none cursor-pointer items-center rounded-[3px] text-muted opacity-0 hover:text-primary focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent group-hover/origin:opacity-100"
                >
                    <X size={11} strokeWidth={2} aria-hidden />
                </button>
            ) : null}
        </span>
    );
}

// A paused run's Resume, small, in its row beside the words that say it is paused. It never selects the row.
function RunResumeButton({ run }: { run: RunInfo }) {
    const resuming = useAtomValue(resumingRunIdsAtom).has(run.runId);
    return (
        <button
            type="button"
            data-run-resume
            aria-label="Resume run"
            title="Resume this run"
            disabled={resuming}
            onClick={(e) => {
                e.stopPropagation();
                fireAndForget(() => resumePausedRun(run.channelId, run.runId));
            }}
            className="inline-flex h-[18px] flex-none cursor-pointer items-center rounded-[5px] border border-edge-mid bg-surface-hover px-[6px] text-[10.5px] font-semibold text-ink-mid hover:border-accent hover:text-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-60"
        >
            {resuming ? "Resuming…" : "Resume"}
        </button>
    );
}

// RunSubline is a run row's second line: a chip folding its workers away, and how far the plan is. Like every second
// line in the tree it starts at the row's left edge, under the glyph: it is information, not a column of titles.
// a lead's second line: its workers chip and progress, then `note` (what the lead asks you), then `from <session>` when
// a session started the run, then `trailing` (the lead's own badges and its columns) at its right end
function RunSubline({
    model,
    run,
    open,
    live,
    leadless,
    note,
    trailing,
}: {
    model: AgentsViewModel;
    run: RunInfo;
    open: boolean;
    live: number;
    leadless?: boolean;
    note?: React.ReactNode;
    trailing?: React.ReactNode;
}) {
    // the runs the tree knows, which a land in line is placed among (landPlace keeps to the run's own project)
    const lineageRuns = useAtomValue(model.lineageAtom).runs;
    // a paused run says so in its words, and offers Resume beside them
    const paused = runStage(run).paused;
    // what it waits on in the heavy-job queue, tagged before its columns, so a folded run still says so
    const queuedJobs = useRunQueuedJobs(model, run.runId);
    const queued = queuedJobs.length > 0 ? <RunQueuedTag runId={run.runId} jobs={queuedJobs} /> : null;
    if (run.dag == null) {
        // no dag means the lead judged the goal bounded and never submitted a plan, not that a plan is
        // still on its way — so the run's own status is the only truth here. Hardcoding "planning" left
        // a finished bounded run's lead row reading planning for good, the same misreading of an absent
        // dag the engine had in ShouldCloseOrchestratorLead.
        return (
            <div className="mt-[3px] flex min-w-0 items-center gap-[6px] text-[10.5px] tabular-nums">
                {runComplete(run) ? (
                    <RunCompleteLabel run={run} />
                ) : run.land?.state === "pending" ? (
                    <LandLine model={model} run={run} className="text-muted" />
                ) : (
                    <span
                        data-run-paused={paused ? "" : undefined}
                        className="truncate text-muted"
                        title={runStatusView(run.status ?? "planning", run.land, run.pausedBy, run.pausedUntil).label}
                    >
                        {runStatusView(run.status ?? "planning", run.land, run.pausedBy, run.pausedUntil).label}
                    </span>
                )}
                {note}
                <OriginFrom model={model} run={run} />
                {paused ? <RunResumeButton run={run} /> : null}
                {trailing != null || queued != null ? <span className="flex-1" /> : null}
                {queued}
                {trailing}
            </div>
        );
    }
    const { done, total } = runProgress(run.dag);
    // not "N done": the done fold under the run says that, and this chip folds the whole run
    const workers = live > 0 || done === 0;
    const progress = dagProgressLabel(
        run,
        leadless ?? false,
        run.land?.state === "queued" ? Object.values(lineageRuns) : undefined
    );
    const progressParts = splitProgressText(progress.text);
    return (
        <>
            {/* @container: a narrow line keeps the chip's count and drops its word, so the progress is not cut */}
            <div className="@container mt-[3px] flex min-w-0 items-center gap-[6px] text-[10.5px] tabular-nums">
                <FoldChip
                    label={String(workers ? live : total)}
                    word={workers ? (live === 1 ? "worker" : "workers") : "tasks"}
                    wide
                    open={open}
                    onToggle={() => toggleRunCollapsed(run.runId)}
                    ariaShow="Show workers"
                    ariaHide="Hide workers"
                />
                {/* the stage word gives way first: a queue tag or a long note may hide "Working", never "2/6". The
                    two are siblings in the line itself, not one box holding both: a box that may shrink lets its
                    count spill out under the next thing (the ↰), and one that may not keeps "Working" from going.
                    The word shows whenever it fits whole and is left out only when it does not, never cut to "W…":
                    its box is one line tall and wraps, and a zero-width first item makes a word too wide for the
                    box wrap onto the clipped second line. A fixed 240px cutoff hid it on lines with room to spare
                    (one with no ↰ or age column). Left out, the count's tone and tooltip still say the stage
                    (agent-tree-rail step 7 measures it). A line with no count ("Final check · verifying…") cuts
                    with "…" instead. */}
                {runComplete(run) ? (
                    <RunCompleteLabel run={run} />
                ) : runStage(run).key === "landing" && run.land?.state === "pending" ? (
                    <LandLine model={model} run={run} className={PROGRESS_TEXT[runStage(run).tone]} />
                ) : progressParts.tail ? (
                    <>
                        <span
                            data-run-stage
                            data-run-paused={paused ? "" : undefined}
                            className={cn(
                                "flex h-[1lh] min-w-0 flex-wrap content-start overflow-hidden",
                                PROGRESS_TEXT[runStage(run).tone]
                            )}
                            title={progress.title}
                        >
                            <span aria-hidden className="h-[1lh] w-0" />
                            <span data-run-stage-word className="whitespace-nowrap">
                                {progressParts.head + " ·"}
                            </span>
                        </span>
                        <span
                            data-run-progress-count
                            className={cn("-ml-[3px] flex-none whitespace-nowrap", PROGRESS_TEXT[runStage(run).tone])}
                            title={progress.title}
                        >
                            {progressParts.tail.slice(3)}
                        </span>
                    </>
                ) : (
                    <span
                        data-run-stage
                        data-run-paused={paused ? "" : undefined}
                        className={cn("min-w-0 truncate", PROGRESS_TEXT[runStage(run).tone])}
                        title={progress.title}
                    >
                        {progressParts.head}
                    </span>
                )}
                {note}
                <OriginFrom model={model} run={run} />
                {paused ? <RunResumeButton run={run} /> : null}
                {trailing != null || queued != null ? <span className="flex-1" /> : null}
                {queued}
                {trailing}
            </div>
            <TaskStripBar run={run} />
        </>
    );
}

// The Monitors and shell commands an agent left running in the background (backgroundTaskRows), one row each under it,
// nested like its subagents. A row with something to show opens BackgroundTaskPeek beside the tree, and a second press
// on it closes the peek. The rows sit beside the agent's own row, not inside it, so a press here never selects the
// agent: it sets monitorPeekAtom and nothing else (no focusIdAtom, no pane). Always mounted, though it draws nothing
// without rows, so a peek whose row went away (the task ended, the agent fell asleep, the project folded) is cleared
// rather than coming back with the row.
// A running shell task's RAM after its second line ("running · 8m · 1.2 GB"), while the sidebar's RAM field is on: what
// the command and everything it started hold, the processes Git Bash started out of the agent's job included. Nothing
// before a snapshot names it, off Windows, or for a Monitor.
function BgTaskRam({ blockId, task }: { blockId: string | undefined; task: BackgroundTaskRow["task"] }) {
    const on = useAtomValue(rowFieldsAtom).ram;
    const ram = useAtomValue(bgTaskRamAtom(on ? blockId : undefined, task));
    if (!on || ram == null) {
        return null;
    }
    return (
        <span data-testid="background-task-row-ram" className={ram.warn ? "text-warning" : undefined}>
            {` · ${ram.label}`}
        </span>
    );
}

function BackgroundTaskRows({
    model,
    agentId,
    blockId,
    rows,
    detached,
    depth,
}: {
    model: AgentsViewModel;
    agentId: string;
    blockId: string | undefined; // the agent's terminal while it is live: whose Resource Manager group holds its tasks
    rows: BackgroundTaskRow[];
    // what `wsh detach` started under this row (rowDetached): after the task rows, never folded, and shown while the
    // agent sleeps. Not the agent's work, so the agent's own row reads as it did without them
    detached: DetachedTreeRow<DetachedLaunch>[];
    depth: number; // the agent row's level plus one: they sit one level under it
}) {
    // a peek the chat box opened is the box's to draw and to clear
    const peekAtom = useAtomValue(monitorPeekAtom);
    const peek = peekAtom?.origin === "tree" ? peekAtom : null;
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    // the peek's id names a task row or a detached row (`detached:<pid>:<startms>`), which no task id can equal
    const peeked = peek?.agentId === agentId ? rows.find((r) => r.peekId === peek.taskId) : undefined;
    const peekedDetached = peek?.agentId === agentId ? detached.find((d) => d.key === peek.taskId) : undefined;
    const orphaned = peek?.agentId === agentId && peeked == null && peekedDetached == null;
    useEffect(() => {
        if (orphaned) {
            globalStore.set(monitorPeekAtom, null);
        }
    }, [orphaned]);
    useEffect(
        () => () => {
            const cur = globalStore.get(monitorPeekAtom);
            if (cur?.origin === "tree" && cur.agentId === agentId) {
                globalStore.set(monitorPeekAtom, null);
            }
        },
        [agentId]
    );
    // read the atom, not the render's copy: the press that opens another row has just closed this one's peek
    const toggleId = (peekId: string) => {
        const cur = globalStore.get(monitorPeekAtom);
        const same = cur?.origin === "tree" && cur.agentId === agentId && cur.taskId === peekId;
        globalStore.set(monitorPeekAtom, same ? null : { agentId, taskId: peekId, origin: "tree" });
    };
    const toggle = (r: BackgroundTaskRow) => {
        if (r.peekId != null) {
            toggleId(r.peekId);
        }
    };
    // the row goes at once, so its peek goes with it
    const dismiss = (d: DetachedTreeRow<DetachedLaunch>) => {
        const cur = globalStore.get(monitorPeekAtom);
        if (cur?.origin === "tree" && cur.agentId === agentId && cur.taskId === d.key) {
            globalStore.set(monitorPeekAtom, null);
        }
        fireAndForget(() => dismissDetached(d.launch));
    };
    return (
        <>
            {rows.length > 0 ? (
                <div data-testid="background-task-rows" data-task-agent={agentId}>
                    {rows.map((r) => {
                        const open = peeked?.key === r.key;
                        const monitor = r.kind === "monitor";
                        const peekable = r.peekId != null;
                        return (
                            <div
                                key={r.key}
                                ref={open ? setAnchor : undefined}
                                data-testid="background-task-row"
                                data-task-kind={r.kind}
                                data-task-id={r.peekId ?? undefined}
                                data-tool-use-id={r.key}
                                data-task-agent={agentId}
                                title={r.task.command}
                                {...(peekable
                                    ? {
                                          role: "button",
                                          tabIndex: 0,
                                          "aria-haspopup": "dialog" as const,
                                          "aria-expanded": open,
                                          onClick: () => toggle(r),
                                          onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
                                              if (
                                                  e.target === e.currentTarget &&
                                                  (e.key === "Enter" || e.key === " ")
                                              ) {
                                                  e.preventDefault();
                                                  toggle(r);
                                              }
                                          },
                                      }
                                    : {})}
                                className={cn(
                                    "relative flex items-center gap-[9px] rounded-[6px] py-[6px] pr-[11px] outline-none focus-visible:ring-1 focus-visible:ring-accent",
                                    peekable && "cursor-pointer",
                                    open ? "bg-accentbg" : peekable && "hover:bg-surface-hover"
                                )}
                                style={{ paddingLeft: levelPad(depth) }}
                            >
                                <Guides depth={depth} />
                                <Slot>
                                    {monitor ? (
                                        <Radio size={12} aria-label="Monitor" className="shrink-0 text-accent" />
                                    ) : (
                                        <Terminal size={12} aria-label="Shell task" className="shrink-0 text-accent" />
                                    )}
                                </Slot>
                                <div className="min-w-0 flex-1">
                                    <div
                                        data-testid="background-task-row-label"
                                        title={r.hint ?? undefined}
                                        className="truncate text-[11.5px] font-medium text-secondary"
                                    >
                                        {r.label}
                                    </div>
                                    <div
                                        data-testid="background-task-row-sub"
                                        className="mt-[3px] truncate text-[10.5px] text-muted"
                                    >
                                        {r.sub}
                                        {!monitor && r.task.status === "running" ? (
                                            <BgTaskRam blockId={blockId} task={r.task} />
                                        ) : null}
                                    </div>
                                </div>
                                {r.left != null && r.expiresAt != null ? (
                                    <span
                                        data-testid="background-task-row-left"
                                        title={`expires ${clockTime(r.expiresAt)}`}
                                        className="shrink-0 text-[10.5px] tabular-nums text-muted"
                                    >
                                        {r.left}
                                    </span>
                                ) : null}
                            </div>
                        );
                    })}
                </div>
            ) : null}
            {detached.length > 0 ? (
                <div data-testid="detached-rows" data-task-agent={agentId}>
                    {detached.map((d) => {
                        const open = peekedDetached?.key === d.key;
                        return (
                            <div
                                key={d.key}
                                ref={open ? setAnchor : undefined}
                                data-testid="detached-row"
                                data-detached-state={d.stopped ? "stopped" : "running"}
                                data-detached-key={d.key}
                                data-task-agent={agentId}
                                title={d.launch.cmd}
                                role="button"
                                tabIndex={0}
                                aria-haspopup="dialog"
                                aria-expanded={open}
                                onClick={() => toggleId(d.key)}
                                onKeyDown={(e) => {
                                    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                                        e.preventDefault();
                                        toggleId(d.key);
                                    }
                                }}
                                className={cn(
                                    "group/detached relative flex cursor-pointer items-center gap-[9px] rounded-[6px] py-[6px] pr-[11px] outline-none focus-visible:ring-1 focus-visible:ring-accent",
                                    open ? "bg-accentbg" : "hover:bg-surface-hover"
                                )}
                                style={{ paddingLeft: levelPad(depth) }}
                            >
                                <Guides depth={depth} />
                                <Slot>
                                    <Terminal
                                        size={12}
                                        aria-label="Detached command"
                                        className={cn("shrink-0", d.stopped ? "text-muted" : "text-accent")}
                                    />
                                </Slot>
                                <div className="min-w-0 flex-1">
                                    <div
                                        data-testid="detached-row-label"
                                        className="truncate text-[11.5px] font-medium text-secondary"
                                    >
                                        {d.label}
                                    </div>
                                    <div
                                        data-testid="detached-row-sub"
                                        className="mt-[3px] truncate text-[10.5px] text-muted"
                                    >
                                        {d.sub}
                                    </div>
                                    {d.lastLine != null ? (
                                        <div
                                            data-testid="detached-row-last"
                                            title={d.lastLine}
                                            className="mt-[3px] truncate text-[10.5px] text-muted"
                                        >
                                            {d.lastLine}
                                        </div>
                                    ) : null}
                                </div>
                                {d.stopped ? (
                                    <button
                                        type="button"
                                        data-testid="detached-row-dismiss"
                                        title="Dismiss"
                                        aria-label="Dismiss"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            dismiss(d);
                                        }}
                                        className="-mr-[4px] flex h-[18px] w-[18px] flex-none cursor-pointer items-center justify-center rounded-[4px] text-muted opacity-0 transition-opacity duration-100 hover:text-primary focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent group-hover/detached:opacity-100"
                                    >
                                        <X size={12} aria-hidden />
                                    </button>
                                ) : null}
                            </div>
                        );
                    })}
                </div>
            ) : null}
            {peeked != null && anchor != null ? (
                <BackgroundTaskPeek
                    key={peeked.key}
                    model={model}
                    agentId={agentId}
                    task={peeked.task}
                    anchor={anchor}
                />
            ) : null}
            {peekedDetached != null && anchor != null ? (
                <BackgroundTaskPeek
                    key={peekedDetached.key}
                    model={model}
                    agentId={agentId}
                    task={detachedPeekTask(peekedDetached.launch)}
                    anchor={anchor}
                    detached={{ tail: peekedDetached.launch.tail }}
                />
            ) : null}
        </>
    );
}

// What the tree hands an agent row so it can take part in the multi-selection: whether it is picked, whether select mode
// is on (then only the picked rows read as selected, the focused one included, and a plain click picks), the click that
// picks (Ctrl/Cmd toggles, Shift ranges), its checkbox's press (that row alone) and the menu items the pick adds for it.
interface RowPicks {
    picked: boolean;
    mode: boolean;
    pick: (e: React.MouseEvent) => void;
    tick: (e: React.MouseEvent) => void;
    menu: () => ContextMenuItem[];
}

// A pickable row's leading mark with its checkbox over it. Hidden at rest, and while the pointer is on the rest of the row,
// so the mark keeps saying the agent's state; it shows, on a tinted square, only while the pointer is on the row's left
// end, which is the checkbox's own hit area (a press there picks, one on the rest of the row opens). In select mode it
// shows on every row, so the next pick needs no hunting, and hides the mark (the row's second line still says its state).
// Tab reaches it at rest too (it is hidden by opacity, not display), and it shows while it holds the keyboard focus, Space
// or Enter picking. Placed over the mark, so the name never moves as it comes and goes.
function PickSlot({ picks, name, children }: { picks: RowPicks | undefined; name: string; children: React.ReactNode }) {
    if (picks == null) {
        return <>{children}</>;
    }
    return (
        <span className="relative flex flex-none items-center justify-center">
            <button
                type="button"
                role="checkbox"
                aria-checked={picks.picked}
                aria-label={`Select ${name}`}
                title={picks.mode ? undefined : "Select (Shift+click for a range)"}
                data-agent-pick-box
                // a click takes no focus (select mode hands it to the tree): a box kept focused would still show after
                // Escape leaves the mode, a keypress making that focus read as the keyboard's
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                    e.stopPropagation();
                    picks.tick(e);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                className={cn(
                    // the hit area: the row's left end around the mark, wider and taller than the box it holds
                    "group/pick peer/pick absolute left-1/2 top-1/2 flex h-[26px] w-[24px] -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[5px] p-0 outline-none transition-[opacity,background-color] duration-100 hover:bg-accent/10 focus-visible:ring-1 focus-visible:ring-accent motion-reduce:transition-none",
                    picks.mode ? "opacity-100" : "opacity-0 hover:opacity-100 focus-visible:opacity-100"
                )}
            >
                <span
                    aria-hidden
                    className={cn(
                        "flex size-[14px] items-center justify-center rounded-[4px] border-[1.5px]",
                        picks.picked ? "border-primary bg-primary text-background" : "border-muted bg-transparent"
                    )}
                >
                    {picks.picked ? <Check size={10} strokeWidth={3.2} /> : null}
                </span>
            </button>
            {/* after the box, so a hovered or focused box can hide it (peer) */}
            <span
                className={cn(
                    "flex",
                    picks.mode ? "invisible" : "peer-hover/pick:invisible peer-focus-visible/pick:invisible"
                )}
            >
                {children}
            </span>
        </span>
    );
}

// Where an agent's row lives, at the head of its second line (flatlist.ts's `where` in the No grouping list, bubbleWhere in the
// By project tree): the project in the line's own muted ink (No folder a step fainter: it names no project), and for a
// board's bubble ` › ` and that board's name, a link that opens the board. The project is the display string already
// (projectLabel), "" where the folder says it; it truncates from the end, the board link too.
function WhereLabel({ model, agentId, where }: { model: AgentsViewModel; agentId: string; where: RowWhere }) {
    const board = where.board;
    return (
        <span
            data-tree-where={agentId}
            className="flex min-w-0 items-center gap-[3px]"
            title={board != null ? `${where.project} › ${board.name}`.trim() : where.project}
        >
            {where.project !== "" ? (
                <span className={cn("truncate", where.home && "text-ink-faint")}>{where.project}</span>
            ) : null}
            {board != null ? (
                <>
                    <span aria-hidden className="flex-none text-ink-faint">
                        ›
                    </span>
                    <button
                        type="button"
                        data-tree-where-board
                        onClick={(e) => {
                            e.stopPropagation();
                            openBoard(model, undefined, board.project, board.boardId);
                        }}
                        className="min-w-0 cursor-pointer truncate hover:underline"
                    >
                        {board.name}
                    </button>
                </>
            ) : null}
        </span>
    );
}

// A board's bubble in the By project tree: ` › <board>` on its second line, with no project (the folder says it)
function bubbleWhere(board: RowWhere["board"]): RowWhere | undefined {
    return board != null ? { project: "", board } : undefined;
}

// The project a row that heads a cluster (a board, a run with no lead, a split) or a service sits in, at its right in
// the No grouping list: muted, since the row's own words come first, and No folder a step fainter.
function RowProject({ project }: { project: string }) {
    const labels = useAtomValue(projectLabelsAtom);
    return (
        <span
            data-tree-row-project={project}
            className={cn(
                "max-w-[40%] flex-none truncate text-[10.5px]",
                project === HOME_PROJECT ? "text-ink-faint" : "text-muted"
            )}
        >
            {rowProjectLabel(project, labels)}
        </span>
    );
}

function ParentRow({
    model,
    agent: laidOut,
    branch,
    tokens,
    lead,
    navDigit,
    depth = 0,
    waitsFor,
    picks,
    inCouncil,
    checks,
    conductor,
    brainstormRun,
    pair,
    where,
    moved,
    inHandBlock,
}: {
    where?: RowWhere; // where it lives: the No grouping list's project and board (flatlist.ts), the tree's board (bubbleWhere)
    moved?: boolean; // By work: the person put it in its block by hand (movedByHand), so no grouping turn moves it
    // By work: it sits in a block made by hand, whose divider already shows the hand, so a moved row shows no mark of its own
    inHandBlock?: boolean;
    model: AgentsViewModel;
    agent: AgentVM;
    checks?: ChecksFold; // the builder check and judge sessions it started, which its chip folds
    // a conductor's fold of the orchestrator runs nested under its row: it draws the compass, the runs chip and the
    // initiative's chunk count in place of the origin chip, model and branch
    conductor?: ConductorFold;
    brainstormRun?: string; // the run its brainstorm's Approve started, whose rows sit under this one
    pair?: TreePair; // the pair it works in: its judges have no rows, so the ⚖ line under its name speaks for them
    branch?: string; // the git branch its session is on (liveBranches); absent until the scan has seen it
    tokens?: number; // its session's token total (livetokensstore); absent until read
    lead?: { run: RunInfo; open: boolean; live: number };
    navDigit?: number; // its Alt+1..9 digit
    // how many levels in it sits on tree guides (rowDepth): under the agent it waits on, or the agent whose session
    // started its run
    depth?: number;
    waitsFor?: string; // the name of the agent it waits on where it cannot nest under it
    picks?: RowPicks; // the tree's multi-selection, where this row takes part in it
    inCouncil?: boolean; // it is seated in a council that is running or waiting on you: its state is followed by `in council`
}) {
    const agent = useLiveAgent(model, laidOut);
    // the meta the person chose to see on a row (Settings → Appearance → Agent sidebar)
    const fields = useAtomValue(rowFieldsAtom);
    const shownBranch = fields.branch ? notableBranch(branch) : undefined;
    const shownModel = fields.model ? agent.model : undefined;
    const focusId = useSelectedRowId(model);
    const now = useAtomValue(model.nowAtom);
    const oref = `block:${agent.blockId}`;
    // drop children that finished (success/done) so a completed fan-out doesn't linger in the tree, and failures the
    // agent moved past or the person dismissed
    const dismissedIds = useAtomValue(dismissedSubagentsAtom);
    const dismissed = useMemo(() => new Set(dismissedIds), [dismissedIds]);
    const subs = visibleSubagents(useAtomValue(subagentsAtomFor(agent.id)) ?? [], dismissed);
    const expandOverride = useAtomValue(getSubagentExpandAtom(oref));
    const expanded = subagentExpanded(subs, expandOverride);
    // in select mode (a checkbox, Ctrl/Cmd+click, Shift+click) the picked rows are the selection; else the focused agent's is
    const selected = picks?.mode ? picks.picked : focusId === agent.id;
    // how many turns it finished that you have not looked at (unreadagents.ts): a count at the end of its name line, and
    // the name reads bold
    const unreadCount = useAtomValue(unreadAgentsAtom).get(agent.id) ?? 0;
    // the row shows no "n/m" part an agent stopped on: read off its last message, it caught any n/m in the prose
    // ("steps 14/14a" drew a 14/14 chip); an agent asking you is seen by its breathing row (.asking-tint) instead
    const unread = unreadCount > 0;
    // a message you began in its box and left unsent (draftmarks.ts), on the row you are on too
    const drafted = useAtomValue(draftAgentIdsAtom).has(agent.id);
    const asking = agent.state === "asking";
    const review = asking ? parseDocReview(agent.ask) : null;
    // the chunks it proposed for its initiative that wait for your Accept (the Needs you list's plan-review item, on the
    // row of the agent that item opens): an amber "N to review" beside the columns, which opens the rail's Plan to review
    const planCount = useAtomValue(useMemo(() => planReviewCountAtom(model.agentsAtom, agent.id), [model, agent.id]));
    // the roster overlay already turned a question the file asks, or a design waiting on confirms, into state "asking";
    // waitsOnUser says the wait is the brainstorm's, not a permission prompt
    const brainstorm = useAtomValue(brainstormAtom(agent.id));
    const brainstormFile = shownBrainstormFile(brainstorm);
    const mark = lead != null ? leadMark(lead.run, agent) : null;
    // a conductor's summary of its initiative, read by the one oid so a reload of another initiative leaves the row be
    // (no summary yet gives the row its mark and its chip and no count)
    const effortKey = conductor != null ? (agent.effortId ?? "") : "";
    const summaryAtom = useMemo(
        () => (effortKey !== "" ? selectAtom(conductorSummariesAtom, (all) => all[effortKey]) : NO_CONDUCTOR_SUMMARY),
        [effortKey]
    );
    const summary = useAtomValue(summaryAtom);
    const conductorView =
        conductor != null
            ? conductorRowView(
                  summary,
                  { asking: agent.state === "asking", acting: agent.state === "working" },
                  conductor.live
              )
            : null;
    // which of its two lines a conductor's row draws, off the brainstorm still attached to its tab: a kickoff handed off
    // leaves its file there for the whole initiative and says nothing more, so the row reads its count again
    const conductorShows = conductor != null ? conductorLines(brainstormFile) : null;
    // nor while the run its Approve started sits under the row: that run's own rows say where it stands, so the row
    // reads its model and branch again
    const showBrainstormLine =
        brainstormFile != null &&
        (conductorShows == null || conductorShows.brainstorm) &&
        (brainstormRun == null || brainstormFile.run !== brainstormRun);
    // its heavy command waiting its turn in the job queue, whose tag takes the working dot's place. Not on a lead's
    // row: its run's tag (RunSubline, runQueuedJobs) already counts the lead's jobs, and both drew the same "#1"
    const jobQueue = useAtomValue(jobQueueAtom);
    const queued = lead != null ? null : queuedJobFor(jobQueue, agent.blockId);
    // its last turn committed, you have read it and no run it started is still going: the row offers to close it
    // (donesuggest.ts). A sleeping agent offers no Close even when its last turn committed: it is parked, not finished
    const lineage = useAtomValue(model.lineageAtom);
    const lineageRuns = lineage.runs;
    // the plans it queued with `wsh runs start --queue` hold Close back while they wait to start; wavesrv's queue is
    // also where the `→ Queued #2` line reads them
    const queue = useAtomValue(runQueueAtom);
    // the shell commands and Monitors it left running in the background (a build, a dev server): Close waits for them,
    // since closing the agent would end them, and once its turn ends its glyph reads working, or waiting when they only
    // watch (bgactivity.ts); Servers and the rail's Background tasks list them
    const bgTasks = useAtomValue(backgroundTasksAtomFor(agent.id));
    // a pause ended its run's processes, its background commands with them, while its transcript still names them as
    // running: none of them is work, a reason to hold Close, or a row under it until the run resumes
    const pausedRun = runPausedFor(lineage, agent);
    const liveTasks = pausedRun ? undefined : bgTasks;
    const background = runningBackgroundTasks(liveTasks);
    const machineServers = useAtomValue(machineServersReadingAtom).servers;
    // a controller that refused to start started nothing: no background work can make its row read as working
    const startError = agent.startError;
    // a subagent still working reads as working too, as a command at work does; a paused run's or a sleeping agent's
    // transcript may still name one as working after its process is gone
    const liveSubs = pausedRun || agent.sleeping ? undefined : subs;
    const shown =
        startError != null
            ? "idle"
            : shownState(agent.state, withSubagents(backgroundActivity(liveTasks, machineServers), liveSubs));
    // the dev servers it left listening: not work, so a green server glyph beside the state instead of a working dot
    // and what it started with `wsh detach`, which Servers names it the owner of (treeservers.ts)
    const servers = rowServers(machineServers, agent.id, launchedServers(bgTasks, machineServers));
    // its running ones as rows under it: only while its process lives, since a sleeping, terminal-less or paused agent's
    // transcript still reads them as running
    const taskRows = backgroundTaskRows(
        bgTasks,
        agent.blockId != null && !agent.sleeping && !pausedRun,
        now,
        machineServers
    );
    // what it started with `wsh detach`, running or stopped, as rows after those: they outlive its turn and an arcterm
    // restart, so they show while it sleeps, and they are not its work, so `shown` above does not read them
    const detachedRows = rowDetached(useAtomValue(detachedReadingAtom).launches, agent.id, now);
    // from TASK_FOLD_AT of them on, they fold behind a chip on its meta line until the person opens them
    const tasksOpen = useAtomValue(treeFoldsAtom).tasksOpen?.get(agent.id);
    const tasksOpenNow = tasksShown(taskRows.length, tasksOpen);
    // what its processes hold now (agentram.ts); an asleep agent has none, whatever a reading still names. A row under
    // it that shows its own figure is left out of its own, so nothing is counted twice: a running shell task listed
    // under it, and on a lead's row the run's workers while the run is open. Folded, those rows are gone, so it shows
    // the total: the whole job with its tasks, or what the whole run holds
    const blockId = agent.sleeping != null ? undefined : agent.blockId;
    const wholeRam = useAtomValue(agentRamAtom(blockId));
    const listedTasks = tasksOpenNow
        ? taskRows.filter((r) => r.task.monitor !== true && r.task.status === "running").map((r) => r.task)
        : [];
    const ownRam = useAtomValue(agentOwnRamAtom(blockId, listedTasks));
    const runTotal = lead != null && !lead.open;
    const runRam = useRunRam(model, runTotal ? lead.run.runId : undefined);
    const ram = runTotal ? runRam : ownRam;
    const done = !agent.sleeping && doneSuggestion(agent, unreadCount, lineageRuns, background.length, queue);
    // where the runs and queued plans it started stand: one chip at the head of its meta line
    const originRuns = useOriginRuns(agent, lineageRuns);
    const hiddenRuns = useAtomValue(hiddenRunIdsAtom);
    const originLink = originLinks(agent.id, originRuns, queue, hiddenRuns);
    const hideable = hideableOriginRuns(agent.id, originRuns, hiddenRuns);
    const originChip =
        originLink != null ? (
            <OriginChip
                model={model}
                link={originLink}
                onHide={hideable.length > 0 ? () => hideStartedRuns(hideable) : undefined}
                hideCount={hideable.length}
            />
        ) : null;
    // a sleeping row steps back to the faintest ink, so it reads apart from an idle one at a glance; being chosen or
    // holding unread turns brings its name back
    const dim = agent.sleeping != null && !selected;
    // a sleeping row with no mark takes no room for one: its name starts where a glyph would. Select mode keeps the slot,
    // since the checkbox stands in it
    const sleepCollapsed = agent.sleeping != null && conductorView == null && mark == null && !picks?.mode;
    // m4: one-shot settle when this agent reaches idle (working/asking -> idle)
    const settling = useSettle(shown === "idle" && startError == null);

    const renaming = useAtomValue(renamingRowAtom) === agent.id;
    const digit = useHeldDigit(navDigit);
    // lit while the pointer is on a run it started; a lead's row, or a quick run's, lights the agent that started its run,
    // and is lit in turn while the pointer is on that agent
    const ownRunId = lead != null ? lead.run.runId : agent.runId;
    const ownRunOrigin = lead != null ? lead.run.originId : lineage.origins?.[agent.id];
    const originLit = useOriginLit(`agent:${agent.id}`);
    const runLit = useRunLit(model, ownRunId, ownRunId != null ? ownRunOrigin : undefined);
    const lit = originLit || runLit;
    const runHover = ownRunId != null ? originHoverProps(model, ownRunId, ownRunOrigin) : undefined;
    // the runs this agent started light while the pointer is on it
    const agentHover = agentHoverProps(agent.id);
    // and a board's bubble lights its board's row (BoardRow)
    const bubbleHover = bubbleHoverProps(agent.id);
    const originHover = {
        onPointerEnter: () => {
            runHover?.onPointerEnter();
            agentHover.onPointerEnter();
            bubbleHover.onPointerEnter();
        },
        onPointerLeave: () => {
            runHover?.onPointerLeave();
            agentHover.onPointerLeave();
            bubbleHover.onPointerLeave();
        },
    };
    const laterAt = laterSince(useAtomValue(laterMarksAtom), agent.transcriptPath);
    const pinned = laterSince(useAtomValue(pinMarksAtom), agent.transcriptPath) != null;

    const select = () => selectAgentRow(model, agent.id, true);
    const prefetch = usePrefetchOnPause(agent);
    // Ctrl/Cmd+click toggles the row in the multi-selection and Shift+click ranges to it, and in select mode a plain click
    // toggles it too; none of them moves focus. Any other click is a plain selection, which empties it.
    const onClick = (e: React.MouseEvent) => {
        if (justClearedLater()) {
            return;
        }
        if (picks != null && (picks.mode || e.ctrlKey || e.metaKey || e.shiftKey)) {
            picks.pick(e);
        } else {
            select();
        }
    };
    const onContextMenu = (e: React.MouseEvent) => {
        ContextMenuModel.getInstance().showContextMenu(
            agentRowMenuItems(model, agent, lead?.run, laterAt != null, pinned, picks?.menu()),
            e
        );
    };

    // a lone subagent always shows under the row, so only from SUBAGENT_FOLD_AT on is there a chip to fold them
    const hasSubsChip = subs.length >= SUBAGENT_FOLD_AT;
    const hasTasksChip = taskRows.length >= TASK_FOLD_AT;
    // both chips on one line leave their words less room before the RAM, tokens and age columns
    const crowded = hasSubsChip && hasTasksChip;
    const subsChip = hasSubsChip ? (
        <FoldChip
            label={String(subs.length)}
            word="subagents"
            crowded={crowded}
            open={expanded}
            onToggle={() => toggleSubagentExpand(oref, expanded)}
            ariaShow="Show subagents"
            ariaHide="Hide subagents"
        />
    ) : null;
    const tasksChip = hasTasksChip ? (
        <FoldChip
            label={String(taskRows.length)}
            word="running"
            crowded={crowded}
            open={tasksOpenNow}
            onToggle={() => toggleTasksOpen(agent.id, tasksOpenNow)}
            ariaShow="Show background tasks"
            ariaHide="Hide background tasks"
        />
    ) : null;
    // a conductor's orchestrator runs nested under its row: one chip folds them, and folded it still says how many of
    // the asks inside them wait on you. No chip while it has none
    const runsChip =
        conductor != null && conductor.runs > 0 ? (
            <>
                <FoldChip
                    label={String(conductor.runs)}
                    word={conductor.runs === 1 ? "run" : "runs"}
                    open={conductor.open}
                    onToggle={() => toggleConductorRunsCollapsed(agent.id)}
                    ariaShow="Show runs"
                    ariaHide="Hide runs"
                />
                {!conductor.open && conductor.attn > 0 ? <AskingBadge n={conductor.attn} conductor /> : null}
            </>
        ) : null;

    // a double-click opens the row: the agent chosen and typing in its terminal, as Ctrl+Tab from a terminal brings it. On
    // a bubble of the board in front it also shows the agent alone, its chat the whole stage with the board still open
    // behind (boardbubbles.ts aloneOnDoubleClick). An agent already shown alone stays so: the double-click only takes its
    // Chat to the end, never back to the board's bubble.
    // Folding a lead's workers or an agent's subagents is its chip's. A click on a button inside the row is that button's.
    const openRow = !renaming
        ? (e: React.MouseEvent) => {
              if (!(e.target as HTMLElement).closest("button") && !justClearedLater()) {
                  const alone = aloneOnDoubleClick(
                      globalStore.get(boardBubblesAtom),
                      agent.id,
                      globalStore.get(stageShownAtom(model))
                  );
                  globalStore.set(model.typingFollowsAtom, agent.id);
                  // and its Chat to the end of the conversation (a click alone keeps the place it was read at)
                  requestChatJump(agent.id);
                  // the mark goes with the switch's own writes (selectAgentRow): the focus may still be drawing
                  selectAgentRow(model, agent.id, true, alone);
              }
          }
        : undefined;
    // the second press of a double-click would select a word of the name; a single press and a drag are untouched
    const keepSelection =
        openRow != null
            ? (e: React.MouseEvent) => {
                  if (e.detail > 1) {
                      e.preventDefault();
                  }
              }
            : undefined;

    // the words of a controller that refused to start, at the end of its name line, where the name gives way to them.
    // On its second line they took 67px of the 197 that also hold a lead's workers chip and progress, or a plain
    // agent's run chip, beside the three number columns, and pushed the line past its row (sidebar-columns step 8)
    const failedBadge =
        startError != null && !review && !asking ? (
            <span
                data-agent-start-failed={agent.id}
                title={startError}
                className="flex-none whitespace-nowrap text-[10.5px] font-semibold text-error"
            >
                failed to start
            </span>
        ) : agent.resuming && shown === "idle" ? (
            // a resume still loading reads idle with no dot: these words say why it is not at its prompt yet
            <span data-agent-resuming={agent.id} className="flex-none whitespace-nowrap text-[10.5px] text-muted">
                resuming…
            </span>
        ) : null;

    // the RAM, tokens and age that end its second line (rowcols.ts): always in place, so they line up with every other
    // row's, empty where there is no figure yet
    const colCells = rowCols(fields, {
        ram,
        tokens,
        age: agent.sleeping ? sleepingAge(agent, now) : formatAgeShort(displayAgeMs(agent, now)),
    });
    const cols = (
        <RowCols
            cells={colCells}
            ram={{
                attrs: { "data-agent-ram": agent.id },
                title: runTotal
                    ? `RAM the run's agents and the commands they run hold now (the lead alone: ${ownRam?.label ?? "not read"})`
                    : listedTasks.length > 0 && wholeRam != null && wholeRam.label !== ownRam?.label
                      ? `RAM the agent and the commands it runs hold now, less the background tasks listed under it (all together: ${wholeRam.label})`
                      : "RAM the agent and the commands it runs hold now",
            }}
        />
    );
    // what it asks you, in words at the left of its second line, where the model or the progress sits, so the columns
    // stay where they are. A review is its button beside the columns instead, and a brainstorm whose line already says
    // the ask ("asking question 3") needs no second "asking"; a held card keeps its note, which names the card
    const brainstormAsks =
        lead == null &&
        brainstormFile != null &&
        !agent.ask?.hold &&
        treeLineAsks(brainstormFile, asking && waitsOnUser(brainstormFile));
    // a permission prompt at the head of its queue: its words take the note's place, and Allow and Deny a third line
    // (permissionrow.tsx). Another ask on the row (a held card, a review, a brainstorm's ask) keeps the row as it is
    const perm = useRowPermission(agent, agent.ask?.hold === true || review != null || brainstormAsks);
    const permNote = <PermissionRowNote perm={perm} />;
    const askNote =
        perm.row != null && perm.row.kind !== "refusal" ? (
            permNote
        ) : asking && !review && !brainstormAsks ? (
            <span
                data-agent-ask-note
                title={askingLabel(agent)}
                className="min-w-0 max-w-[55%] truncate font-semibold text-warning"
            >
                {askingLabel(agent)}
            </span>
        ) : null;
    // compacting its conversation (a /compact, or Claude Code's own): said in words at the head of its second line, as
    // Chat's working line says Compacting…, since the working glyph alone reads as a turn under way
    const compactNote =
        !asking && compactingNow(agent.state, agent.activity) ? (
            <span data-agent-compacting={agent.id} className="flex-none whitespace-nowrap font-medium text-accent-soft">
                compacting…
            </span>
        ) : null;
    // its state, when it wants something, and the marks and buttons a turn leaves: they end the row's second line just
    // left of the columns, at full width; only the words to their left are cut (a lead's after its workers chip and
    // progress), so the name keeps the first line's full width. An agent whose controller refused to start says so
    // on its name line instead (failedBadge), and its queued command or Close waits for it to start
    const badges = (
        <>
            {inCouncil ? (
                <span
                    data-agent-in-council
                    title="Seated in a council that is running or waiting on you"
                    className="min-w-0 truncate whitespace-nowrap text-[10.5px] font-semibold text-ink-mid"
                >
                    in council
                </span>
            ) : null}
            {review ? (
                // a Spec or Plan review opens its dialog over whatever agent is focused, and a Doc review
                // focuses its agent in review mode itself, so the click must not reach the row either way
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        openReview(model, agent.id);
                    }}
                    title={`Open the ${review.kind} review`}
                    className="flex flex-none cursor-pointer items-center gap-1 rounded-[5px] border border-warning/45 bg-askingbg px-[6px] py-[1px] text-[10.5px] font-semibold text-warning hover:border-warning"
                >
                    review
                    <ArrowUpRight size={10} strokeWidth={2.2} aria-hidden />
                </button>
            ) : null}
            {planCount > 0 ? (
                // its click is its own, as the review button's: it selects the agent and opens Plan to review on the
                // rail, never the row's plain selection alone
                <button
                    type="button"
                    data-agent-plan-review={planCount}
                    onClick={(e) => {
                        e.stopPropagation();
                        selectAgentRow(model, agent.id);
                        if (agent.effortId != null) {
                            openRailInitiative(agent.id, "plan");
                        }
                    }}
                    title={`${planCount} proposed ${planCount === 1 ? "chunk waits" : "chunks wait"} for your Accept. Open Plan to review`}
                    className="flex flex-none cursor-pointer items-center whitespace-nowrap rounded-[5px] border border-warning/45 px-[6px] py-[1px] text-[10.5px] font-semibold tabular-nums text-warning hover:border-warning"
                >
                    {planCount} to review
                </button>
            ) : null}
            {review ? null : asking || startError != null ? null : queued ? (
                <QueuedJobTag job={queued} short />
            ) : done && planCount === 0 ? (
                // the chip's click is its own: it must not select the row it closes. Not while a plan it proposed waits
                // on you: closing it would leave that plan with no agent to open
                <button
                    type="button"
                    data-agent-done={agent.id}
                    onClick={(e) => {
                        e.stopPropagation();
                        confirmCloseSession(agent, model, "tree Done chip");
                    }}
                    title={!agent.committed && startedRunLanded(agent.id, lineageRuns) ? ORIGIN_DONE_TITLE : DONE_TITLE}
                    aria-label="Close"
                    className="flex h-[16px] w-[16px] flex-none cursor-pointer items-center justify-center rounded-[4px] text-success hover:bg-surface-hover"
                >
                    <Check size={12} strokeWidth={2.4} aria-hidden />
                </button>
            ) : null}
            {/* a lead's run that landed and still holds sessions: the same ✓, closing the whole run (on the session
                that started it instead, while that one is open) */}
            {lead != null ? <LandedClose model={model} run={lead.run} variant="chip" /> : null}
            {cols}
        </>
    );
    // how many finished turns you have not read: a count at the end of its name line, as a chat list shows unread
    // messages, so it never moves the columns on the line under it
    const unreadBadge = unread ? (
        <span
            data-agent-unread={unreadCount}
            aria-label={`${unreadCount} finished ${unreadCount === 1 ? "turn" : "turns"} not read yet`}
            className="flex h-[15px] min-w-[15px] flex-none items-center justify-center rounded-full bg-unread px-1 text-[9.5px] font-bold tabular-nums text-background"
        >
            {unreadLabel(unreadCount)}
        </span>
    ) : null;

    // put in its block by hand: a mark at the head of the line under the name, where no badge of the name line can push it.
    // None in a block made by hand, whose divider already shows the hand
    const movedMark = moved && !inHandBlock ? <MovedMark /> : null;

    // a project that is all its second line would say goes to the right of its name, and the row takes one line
    // (rowprojectinline.ts). A lead's and a conductor's second lines are their run's and initiative's, so they keep it
    const badgeShown = !asking && startError == null;
    const projectInline =
        lead == null &&
        conductor == null &&
        projectOnFirstLine(where, {
            moved: movedMark != null,
            drafted,
            ask: askNote != null,
            compacting: compactNote != null,
            waitsFor: !!waitsFor,
            origin: originChip != null,
            brainstorm: showBrainstormLine,
            model: !!shownModel,
            branch: !!shownBranch,
            checks: checks != null,
            subagents: subsChip != null,
            tasks: tasksChip != null,
            inCouncil: !!inCouncil,
            review: review != null,
            plan: planCount > 0,
            queued: badgeShown && queued != null,
            done: badgeShown && !queued && !!done && planCount === 0,
            cols: colCells.length > 0,
        });

    // The animating motion.div wrapper lives in AgentTree (direct AnimatePresence child, required for
    // popLayout to pop an exiting row out of flow). This is just the row body + subagent reveal.
    return (
        <>
            {/* the runtime and name, then its model, a branch other than the default, its subagents, state, tokens
                and age (a lead's second line: its workers chip and progress, then its state, tokens and age) */}
            <div
                onClick={onClick}
                onDoubleClick={openRow}
                onMouseDown={keepSelection}
                onContextMenu={onContextMenu}
                {...prefetch}
                {...originHover}
                data-agent-row={agent.id}
                data-conductor-row={conductor != null ? "" : undefined}
                data-agent-picked={picks?.picked ? "" : undefined}
                data-agent-moved={moved ? "" : undefined}
                // one that waits on you, for the rail's "asking" jump to find when it is out of view (AskingJump)
                data-agent-waits={waitsOnYou(agent) ? agent.id : undefined}
                {...dragSource(agent, !renaming)}
                className={cn(
                    "group/agentrow relative flex min-w-0 cursor-pointer flex-col rounded-[6px] px-[10px] py-[8px] transition-colors duration-[140ms]",
                    // selection is the one filled row; an asking agent's whole row breathes an amber wash and edge
                    // over it (.asking-tint, driven by pulsedriver), so one waiting on you is seen from across the tree
                    selected ? "bg-surface-selected" : "hover:bg-surface-hover",
                    // a conductor at its check-in wears the same wash: the plan outgrew its baseline and waits on you
                    (asking || conductorView?.tint) && "asking-tint",
                    settling && "animate-[settle_0.5s_ease-out] motion-reduce:animate-none",
                    lit && "isolate"
                )}
                style={depth > 0 ? { paddingLeft: levelPad(depth) } : undefined}
                data-tree-depth={depth}
            >
                {lit ? <OriginLitWash /> : null}
                <Guides depth={depth} />
                {renaming ? (
                    <RenameBox tabId={agent.id} shown={agent.name} />
                ) : (
                    <div className="flex min-w-0 items-center gap-[6px]">
                        <DigitHint digit={digit}>
                            <PickSlot picks={picks} name={agent.name}>
                                {conductorView != null ? (
                                    // the compass stands in place of the runtime or sleep glyph, asleep too: the dimmed
                                    // name already says asleep, and a conductor that failed to start says so by its
                                    // name line's badge
                                    <Compass
                                        size={12}
                                        strokeWidth={1.8}
                                        aria-hidden
                                        data-conductor-mark={conductorView.mark.tone}
                                        className={cn(
                                            "flex-none",
                                            LEAD_MARK_CLASS[conductorView.mark.tone],
                                            conductorView.mark.pulse && PULSE
                                        )}
                                    />
                                ) : mark ? (
                                    <Workflow
                                        size={12}
                                        strokeWidth={1.8}
                                        aria-hidden
                                        className={cn("flex-none", LEAD_MARK_CLASS[mark.tone], mark.pulse && PULSE)}
                                    />
                                ) : agent.sleeping ? (
                                    <SleepGlyph id={agent.id} runtime={agent.agent} collapsed={sleepCollapsed} />
                                ) : (
                                    <RuntimeGlyph runtime={agent.agent} state={shown} error={startError} />
                                )}
                            </PickSlot>
                        </DigitHint>
                        {/* the name's own box holds a sleeping agent's ×, so the × takes its room from the name and never
                            moves the marks after it (pane tag, pin, unread count) */}
                        <span
                            data-agent-name-box
                            className={cn("flex min-w-0 flex-1", sleepCollapsed && SLEEP_NAME_PULL)}
                        >
                            <span
                                className={cn(
                                    "min-w-0 flex-1 truncate text-[13px]",
                                    selected || unread ? "text-primary" : dim ? "text-ink-faint" : "text-secondary",
                                    unread && "font-semibold"
                                )}
                            >
                                {agent.name}
                            </span>
                            {lead != null ? (
                                // a run's lead: its × closes the whole run, the lead with it
                                <RunCloseButton
                                    model={model}
                                    run={lead.run}
                                    className={laterAt != null ? CLOSE_OFF_RIBBON : undefined}
                                />
                            ) : agent.sleeping ? (
                                <SleepingCloseButton model={model} agent={agent} marked={laterAt != null} />
                            ) : null}
                        </span>
                        <PaneTag model={model} id={agent.id} />
                        {pinned && lead == null ? <PinMark /> : null}
                        {laterAt != null ? (
                            <LaterMark
                                title={laterTitle(laterAt, now, formatAgeShort)}
                                name={agent.name}
                                onClear={() => {
                                    setLater(agent.transcriptPath, false);
                                    toastLaterCleared(agent.name, () => setLater(agent.transcriptPath, true, laterAt));
                                }}
                            />
                        ) : null}
                        {/* a lead's second line already holds its workers chip, progress and badges */}
                        {lead ? subsChip : null}
                        {lead ? tasksChip : null}
                        {failedBadge}
                        {conductorView?.word != null ? (
                            <span
                                data-conductor-word
                                className="flex-none whitespace-nowrap text-[10.5px] font-semibold text-warning"
                            >
                                {conductorView.word}
                            </span>
                        ) : null}
                        {projectInline && where != null ? (
                            <span
                                data-tree-where-inline
                                className={cn(
                                    "flex min-w-0 max-w-[40%] flex-none text-[10.5px]",
                                    dim ? "text-ink-faint" : "text-muted"
                                )}
                            >
                                <WhereLabel model={model} agentId={agent.id} where={where} />
                            </span>
                        ) : null}
                        {unreadBadge}
                    </div>
                )}
                <PairJudgeLineSlot
                    model={model}
                    workerId={agent.id}
                    workerName={agent.name}
                    pair={pair}
                    rowSelected={selected}
                    onOpenJudge={(judgeId) => selectAgentRow(model, judgeId)}
                />
                {lead ? (
                    <>
                        {where != null ? (
                            <div className={cn(CONVERSATION_META, "mt-[3px]", dim && "text-ink-faint")}>
                                <WhereLabel model={model} agentId={agent.id} where={where} />
                            </div>
                        ) : null}
                        <RunSubline
                            model={model}
                            run={lead.run}
                            open={lead.open}
                            live={lead.live}
                            note={
                                <>
                                    {movedMark}
                                    {drafted ? <DraftWord id={agent.id} /> : null}
                                    {askNote ?? compactNote}
                                </>
                            }
                            trailing={
                                <>
                                    {originChip}
                                    {badges}
                                </>
                            }
                        />
                    </>
                ) : projectInline ? null : (
                    // under the name: the runs it started, its model, a branch other than the default, its subagents
                    // chip and its badges; while it brainstorms, the brainstorm's line in place of the model and the
                    // branch. @container: the subagents chip drops its word when this line is narrow. The project comes
                    // before the model: the model shows whole or not at all, and goes first when the line is short
                    <div className={cn(CONVERSATION_META, "@container mt-[3px]", dim && "text-ink-faint")}>
                        {movedMark}
                        {where != null ? <WhereLabel model={model} agentId={agent.id} where={where} /> : null}
                        {where != null && !shownModel && shownBranch && brainstormFile == null && conductor == null ? (
                            <span aria-hidden className="flex-none text-ink-faint">
                                ·
                            </span>
                        ) : null}
                        {drafted ? <DraftWord id={agent.id} /> : null}
                        {askNote}
                        {compactNote}
                        {waitsFor ? (
                            <span className="flex min-w-0 items-center gap-[3px]" title={`Waiting on ${waitsFor}`}>
                                <Hourglass size={10} aria-hidden className="flex-none" />
                                <span className="truncate">waiting on {waitsFor}</span>
                            </span>
                        ) : null}
                        {/* a conductor's runs are under it: its runs chip stands where the origin chip does on any other
                            row, and its model and branch give way to its kickoff's line while one is open. Its count has
                            a line of its own, below */}
                        {conductor != null ? runsChip : originChip}
                        {showBrainstormLine ? (
                            <BrainstormTreeLine
                                model={model}
                                f={brainstormFile}
                                check={builderCheckOf(brainstorm, agent)}
                                asking={asking && waitsOnUser(brainstormFile)}
                                originLink={originLink}
                            />
                        ) : conductor == null ? (
                            <>
                                {shownModel ? (
                                    <WholeOrHidden part="model">
                                        {where != null ? (
                                            <span aria-hidden className="text-ink-faint">
                                                ·
                                            </span>
                                        ) : null}
                                        {shownModel}
                                    </WholeOrHidden>
                                ) : null}
                                {/* the dot before the branch says it again, so the branch still reads apart from the
                                    project when the model has given way */}
                                {shownModel && shownBranch ? (
                                    <span aria-hidden className="flex-none text-ink-faint">
                                        ·
                                    </span>
                                ) : null}
                                {shownBranch ? <BranchLabel branch={shownBranch} /> : null}
                            </>
                        ) : null}
                        <span className="flex-1" />
                        {checks ? <ChecksChip agentId={agent.id} checks={checks} /> : null}
                        {subsChip}
                        {tasksChip}
                        {badges}
                    </div>
                )}
                {/* a conductor's count, on a line of its own: on the second line it shared 280px with the runs chip, the
                    `1 asking` badge and the three number columns, which hold their width even when empty, so the count
                    was cut (`2/6 chu…`) or squeezed to nothing beside the badge, and its click with it. Not while its
                    kickoff is still open: the brainstorm's line stands for it then (conductorLines). It comes with its
                    summary's first load and with the kickoff's hand-off and goes with a kickoff opening, so it opens and
                    folds on the tree's reveal, as a row's third line does (RowButtonLine): the rows below make room as
                    it grows instead of sliding down from under it. Not a layout node, so that height and the row-list
                    reflow don't fight */}
                <AnimatePresence initial={false}>
                    {conductor != null && conductorShows?.count && conductorView?.line != null && effortKey !== "" ? (
                        <motion.div
                            key="conductor-count"
                            variants={composerReveal}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                            className="overflow-hidden"
                        >
                            <div className={cn(CONVERSATION_META, "mt-[3px]")}>
                                <ConductorCount model={model} effortId={effortKey} line={conductorView.line} />
                            </div>
                        </motion.div>
                    ) : null}
                </AnimatePresence>
                {/* the dev servers it left running, on a line of their own: on the second line the ports fought the
                    model, the branch and the columns for room, and most of them went into `+N` */}
                {servers.length > 0 ? (
                    <div data-agent-server-line={agent.id} className={cn(CONVERSATION_META, "mt-[3px]")}>
                        <ServerMark servers={servers} ports />
                    </div>
                ) : null}
                <PermissionRowLine
                    agentId={agent.id}
                    perm={perm}
                    now={now}
                    onOpenChat={() => {
                        selectAgentRow(model, agent.id);
                        selectCellView(agent.id, "chat", Date.now());
                    }}
                />
                {/* a brainstorm ready for its next press: Check with a builder once every decision is yours, then Approve
                    and Keep talking, as a permission prompt's Allow and Deny.
                    Not on a lead's row, whose line is its run's; a held card keeps the row as it is */}
                {brainstorm != null && brainstormFile != null && lead == null && !agent.ask?.hold ? (
                    <BrainstormRowLine
                        model={model}
                        agent={agent}
                        state={brainstorm}
                        f={brainstormFile}
                        waiting={asking && waitsOnUser(brainstormFile)}
                    />
                ) : null}
            </div>
            {/* subagent reveal: the children block expands/collapses via composerReveal (height+opacity).
                It is not a layout node itself, so its height animation and the row-list reflow don't fight. */}
            <AnimatePresence initial={false}>
                {expanded ? (
                    <motion.div
                        key="subs"
                        variants={composerReveal}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        className="overflow-hidden"
                    >
                        {/* a row folds on the same reveal as it leaves: a failure the agent moved past or the person dismissed */}
                        <AnimatePresence initial={false}>
                            {subs.map((s) => (
                                <motion.div
                                    key={s.id}
                                    variants={composerReveal}
                                    initial="initial"
                                    animate="animate"
                                    exit="exit"
                                    className="overflow-hidden"
                                >
                                    <div
                                        data-subagent-row={s.id}
                                        data-subagent-state={s.state}
                                        onClick={() => {
                                            if (!s.transcriptPath) {
                                                return;
                                            }
                                            globalStore.set(model.focusIdAtom, agent.id);
                                            showTerminal();
                                            openSubagent(agent.id, s);
                                        }}
                                        className={cn(
                                            "group/sub relative flex items-center gap-[9px] rounded-[6px] py-[6px] pr-[11px] hover:bg-surface-hover",
                                            s.transcriptPath && "cursor-pointer"
                                        )}
                                        style={{ paddingLeft: levelPad(depth + 1) }}
                                    >
                                        <Guides depth={depth + 1} />
                                        <Slot>
                                            <span
                                                className="h-[7px] w-[7px] shrink-0 rounded-full"
                                                style={{ background: SUBAGENT_STATE_COLOR[s.state] }}
                                            />
                                        </Slot>
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate text-[11.5px] font-medium text-secondary">
                                                {s.type || "subagent"}
                                            </div>
                                            <div className="mt-[3px] truncate text-[10.5px] text-muted">
                                                {s.model ?? ""}
                                            </div>
                                        </div>
                                        {/* the dot carries a live child's state; only a failure is worth the words */}
                                        {s.state === "failure" ? (
                                            <>
                                                <span className="whitespace-nowrap text-[10.5px] font-semibold text-error">
                                                    failed
                                                </span>
                                                {/* the agent moving past a failure clears it; this clears one it did not */}
                                                <button
                                                    type="button"
                                                    data-subagent-dismiss={s.id}
                                                    title="Dismiss this failed subagent"
                                                    aria-label={`Dismiss failed subagent ${s.type || "subagent"}`}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        dismissSubagent(s.id);
                                                    }}
                                                    className="-mr-[4px] flex h-[18px] w-[18px] flex-none cursor-pointer items-center justify-center rounded-[4px] text-muted opacity-0 transition-opacity duration-100 hover:text-primary focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent group-hover/sub:opacity-100"
                                                >
                                                    <X size={12} aria-hidden />
                                                </button>
                                            </>
                                        ) : null}
                                    </div>
                                </motion.div>
                            ))}
                        </AnimatePresence>
                    </motion.div>
                ) : null}
            </AnimatePresence>
            {/* folded, it gets no rows, which also closes a peek one of them held open */}
            <BackgroundTaskRows
                model={model}
                agentId={agent.id}
                blockId={agent.sleeping != null ? undefined : agent.blockId}
                rows={tasksOpenNow ? taskRows : []}
                detached={detachedRows}
                depth={depth + 1}
            />
        </>
    );
}

// A run with workers in the roster and no lead there: a plan-path run before its first judgment event, or
// one whose lead session was closed. Its workers nest under it the way they would under a lead. Having no
// session of its own to focus, a click folds its workers: it sits where its lead did, and a click that left the
// surface read as the close gone wrong. Opening the run and closing the tabs left under its folds are its menu.
function RunRow({
    model,
    run,
    open,
    live,
    project,
    depth,
}: {
    model: AgentsViewModel;
    run: RunInfo;
    open: boolean;
    live: number;
    project?: string; // the No grouping list names the project the run is in, at the right of its first line
    // its own level while the run nests under a conductor's row; left out at the top, where it keeps its padding class
    depth?: number;
}) {
    const level = depth ?? 0;
    const onContextMenu = (e: React.MouseEvent) => {
        const tabIds = runAgentsOf(
            globalStore.get(model.lineageAtom),
            globalStore.get(model.agentsAtom),
            run.runId
        ).map((a) => a.id);
        const runMenu = runMenuItems(model, run.runId);
        const items: ContextMenuItem[] = [
            ...runMenu.items,
            { type: "separator" },
            ...runMenu.danger,
            {
                label: "Close run",
                icon: <X size={15} />,
                click: () => confirmCloseRun(run.title, tabIds),
            },
        ];
        ContextMenuModel.getInstance().showContextMenu(items, e);
    };
    // with no lead to show, a click opens the run's tab that asks or works and unfolds the run so its row shows; a
    // double-click also types into it, as a lead row's does. Folding is the workers chip's. With no such tab (every
    // task still queued), the click only unfolds, so a double-click no longer folds and unfolds back
    const show = (typing: boolean) => {
        openRunFold(run.runId);
        const agent = runFocusAgent(globalStore.get(model.lineageAtom), globalStore.get(model.agentsAtom), run.runId);
        if (agent == null) {
            return;
        }
        if (typing) {
            globalStore.set(model.typingFollowsAtom, agent.id);
            requestChatJump(agent.id);
        }
        selectAgentRow(model, agent.id);
    };
    // drawn as a lead's row (ParentRow) is: a run reads the same whether or not its lead's tab is open, and only the
    // tokens a lead's session carries are missing
    const mark = leadMark(run, undefined);
    const fields = useAtomValue(rowFieldsAtom);
    const ram = useRunRam(model, run.runId);
    // lit while the pointer is on the agent that started it
    const lit = useRunLit(model, run.runId, run.originId);
    return (
        <div
            onClick={() => show(false)}
            onDoubleClick={() => show(true)}
            // the second press of a double-click would select a word of the title
            onMouseDown={(e) => {
                if (e.detail > 1) {
                    e.preventDefault();
                }
            }}
            onContextMenu={onContextMenu}
            {...originHoverProps(model, run.runId, run.originId)}
            data-agent-run-row={run.runId}
            data-tree-depth={level}
            title="No lead tab open: a click opens the worker that asks or works"
            style={depth != null ? { paddingLeft: levelPad(depth) } : undefined}
            className={cn(
                "group/agentrow relative flex min-w-0 cursor-pointer flex-col rounded-[6px] px-[10px] py-[8px] transition-colors duration-[140ms] hover:bg-surface-hover",
                lit && "isolate"
            )}
        >
            {lit ? <OriginLitWash /> : null}
            <Guides depth={level} />
            <div className="flex min-w-0 items-center gap-[6px]">
                <Workflow
                    size={12}
                    strokeWidth={1.8}
                    aria-hidden
                    className={cn("flex-none", LEAD_MARK_CLASS[mark.tone], mark.pulse && PULSE)}
                />
                <span data-agent-name-box className="flex min-w-0 flex-1">
                    <span className="min-w-0 flex-1 truncate text-[13px] text-secondary">{run.title}</span>
                    <RunCloseButton model={model} run={run} />
                </span>
                {project != null ? <RowProject project={project} /> : null}
                {/* landed, with sessions still open under it: the ✓ a committed agent's row offers, closing them all */}
                <LandedClose model={model} run={run} variant="chip" />
            </div>
            <RunSubline
                model={model}
                run={run}
                open={open}
                live={live}
                leadless
                trailing={
                    // its RAM sits in the RAM column, tokens and age blank (no lead session to read them from); a landed run
                    // has no RAM either, so no columns
                    <RowCols
                        cells={rowCols(fields, { ram })}
                        ram={{
                            attrs: { "data-run-ram": run.runId },
                            title: "RAM the run's agents and the commands they run hold now",
                        }}
                    />
                }
            />
        </div>
    );
}

// The RAM reading for everything a run holds: its awake tabs' terminals (the lead, workers, reviewers, stage sessions)
// summed. The block ids are picked into one string, so a row redraws when that set or the figure changes, not on every
// roster update. Null with no run, or while no reading names any of them.
function useRunRam(model: AgentsViewModel, runId: string | undefined): RamReading | null {
    return useAtomValue(runRamAtom(useRunBlockKey(model, runId)));
}

// The jobs a run waits on in the heavy-job queue: its engine steps and its awake agents' commands, served first first.
function useRunQueuedJobs(model: AgentsViewModel, runId: string): JobQueueJob[] {
    const key = useRunBlockKey(model, runId);
    const jobQueue = useAtomValue(jobQueueAtom);
    return useMemo(() => runQueuedJobs(jobQueue, runId, new Set(key ? key.split(",") : [])), [jobQueue, runId, key]);
}

// The block ids of a run's awake tabs, sorted and joined into one string, so a row redraws when that set changes,
// not on every roster update. Empty with no run.
function useRunBlockKey(model: AgentsViewModel, runId: string | undefined): string {
    const keyAtom = useMemo(
        () =>
            atom((get) =>
                runId == null
                    ? ""
                    : runAgentsOf(get(model.lineageAtom), get(model.agentsAtom), runId)
                          .filter((a) => a.blockId != null && a.sleeping == null)
                          .map((a) => a.blockId)
                          .sort()
                          .join(",")
            ),
        [model, runId]
    );
    return useAtomValue(keyAtom);
}

// A task's worker under its run. A done task's worker opens as its read-only transcript, whether or not its tab
// is still in the roster, so the run's history stays readable after its sessions close. The task's other tabs (its
// reviewer, an earlier attempt) are nested rows under it, named by their own session and opening their own tab.
function WorkerRow({
    model,
    run,
    task,
    agent: laidOut,
    gate,
    nested,
    extras,
    navDigit,
    tokens,
    depth,
}: {
    model: AgentsViewModel;
    run: RunInfo;
    task: TaskNode;
    agent?: AgentVM;
    gate?: string; // a done lane tip's merge gate line while it waits to merge
    nested?: boolean;
    extras?: { count: number; open: boolean };
    navDigit?: number; // its agent's Alt+1..9 digit
    tokens?: number; // its session's token total (livetokensstore); absent until read
    // its own level while its run nests under a conductor's row (a nested row already counts its extra level); left out at
    // the top, where it is 1, or 2 for a task's extra tab, on its padding class
    depth?: number;
}) {
    const level = depth ?? (nested ? 2 : 1);
    const agent = useLiveAgent(model, laidOut);
    const focusId = useSelectedRowId(model);
    const fields = useAtomValue(rowFieldsAtom);
    // what its processes hold now, as an agent's row reads it; an asleep or reaped worker has none
    const ram = useAtomValue(agentRamAtom(agent?.sleeping != null ? undefined : agent?.blockId));
    const now = useAtomValue(model.nowAtom);
    // the task's state and question belong to its worker's row, not to the tabs nested under it
    const done = !nested && task.state === "done" && gate == null;
    const tone = nested ? undefined : workerRowTone(task);
    const lane = laneLabel(run.digest, task.id);
    const ask = done || nested ? undefined : workerAsk(run.digest, task.id);
    // with its tab reaped, a task past its worker still opens that worker's transcript
    const ended = !nested && (done || (agent == null && workerEnded(task)));
    const focusKey = ended ? endedWorkerId(run.runId, task.id) : agent?.id;
    const selected = focusKey != null && focusId === focusKey;
    const waits = done || nested ? undefined : unmetDeps(run.dag, task);
    const asksYou = !done && ask?.owner !== "lead" && (ask?.owner === "you" || agent?.state === "asking");
    // what it waits on in the job queue, tagged at the second line's end: its agent's heavy command, else the engine's
    // step for it (its Setup, its merge's Verify), which belongs to no block. The tag stays whole beside the columns and
    // the words are what shrink (sidebar-declutter spec); the words then say "verify queued", not a Verify clock that
    // runs while the command has not started
    const jobQueue = useAtomValue(jobQueueAtom);
    const step = done || nested ? null : queuedStepFor(jobQueue, run.runId, task.id);
    const queued = done ? null : (queuedJobFor(jobQueue, agent?.blockId) ?? step);
    const line = {
        taskId: task.id,
        lane,
        // a question's age is how long it has waited; otherwise the worker's own elapsed time, not its last activity
        age: !nested && !ask ? taskElapsed(task, now) : agent ? formatAgeShort(displayAgeMs(agent, now)) : "",
        ask,
        outcome: done ? (task.merged ? "landed" : "done") : undefined,
        waits,
        state: nested ? undefined : (gate ?? (step != null ? stepQueuedState(step) : taskStateLabel(task, now))),
    };
    const sub = workerSubtext(line);
    const title = nested ? agent?.name || task.id : task.label || task.id;
    const digit = useHeldDigit(navDigit);

    // a row with no session to open, such as a task that failed before one existed, opens the run's DAG at it
    const opens = focusKey != null || !nested;
    const select = () => {
        if (focusKey == null) {
            if (!nested) {
                openRunDag(model, run, task.id);
            }
            return;
        }
        selectAgentRow(model, focusKey);
    };
    const onContextMenu = (e: React.MouseEvent) => {
        if (agent == null) {
            return;
        }
        ContextMenuModel.getInstance().showContextMenu(taskRowMenuItems(model, agent, ended), e);
    };

    return (
        <div
            onClick={select}
            onContextMenu={onContextMenu}
            data-agent-row={agent?.id}
            data-tree-task={nested ? undefined : task.id}
            data-tree-depth={level}
            {...dragSource(agent, !ended)}
            style={depth != null ? { paddingLeft: levelPad(depth) } : undefined}
            className={cn(
                // the same right padding as an agent's row, so its columns end where theirs do
                "relative flex items-center gap-[9px] rounded-[6px] py-[7px] pr-[10px] transition-colors duration-[140ms]",
                depth == null && (nested ? "pl-[45px]" : "pl-[28px]"),
                opens && "cursor-pointer",
                selected ? "bg-surface-selected" : opens && "hover:bg-surface-hover"
            )}
        >
            <Guides depth={level} />
            <Slot>
                <DigitHint digit={digit}>
                    {done ? (
                        // a check, not a dot: dots mean a live session, so a landed worker must not read as one
                        <Check size={11} aria-hidden className="text-success" />
                    ) : tone != null ? (
                        <span
                            className={cn(
                                "h-[7px] w-[7px] shrink-0 rounded-full",
                                tone === "error" ? "bg-error" : "bg-warning"
                            )}
                        />
                    ) : waits || gate != null ? (
                        <span className="h-[7px] w-[7px] shrink-0 rounded-full border border-muted" />
                    ) : (task.state === "verifying" || task.state === "reviewing") && !nested ? (
                        <StatusDot state="working" pulse className="!h-[7px] !w-[7px]" />
                    ) : agent == null ? (
                        <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-muted" />
                    ) : (
                        <StatusDot state={agent.state} pulse={agent.state !== "idle"} className="!h-[7px] !w-[7px]" />
                    )}
                </DigitHint>
            </Slot>
            <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium text-ink-hi">{title}</div>
                <div className="mt-[3px] flex min-w-0 items-center gap-[6px]">
                    {extras != null && extras.count > 0 ? (
                        <FoldChip
                            label={`${extras.count} ${extras.count === 1 ? "session" : "sessions"}`}
                            open={extras.open}
                            onToggle={() => toggleTaskExtrasOpen(run.runId, task.id)}
                            ariaShow="Show reviewer and earlier sessions"
                            ariaHide="Hide reviewer and earlier sessions"
                        />
                    ) : null}
                    {/* the fixed columns leave the words little room at the tree's width: the tooltip has them whole */}
                    <span
                        title={sub}
                        className={cn(
                            "truncate text-[10.5px] tabular-nums",
                            asksYou || tone === "warning"
                                ? "text-warning"
                                : tone === "error"
                                  ? "text-error"
                                  : "text-muted"
                        )}
                    >
                        {sub}
                    </span>
                    {/* its canvas tag and who its ask waits on end the second line, so the title keeps the first */}
                    <span className="flex-1" />
                    {agent != null ? <PaneTag model={model} id={agent.id} /> : null}
                    {ask?.owner === "lead" ? (
                        <span className="flex flex-none items-center gap-[3px] whitespace-nowrap text-[10.5px] font-medium text-muted">
                            <ArrowRight size={10} aria-hidden />
                            lead
                        </span>
                    ) : asksYou ? (
                        <span
                            title={agent?.ask?.hold ? askingLabel(agent) : undefined}
                            className="min-w-0 truncate whitespace-nowrap text-[10.5px] font-semibold text-warning"
                        >
                            {agent?.ask?.hold ? askingLabel(agent) : "asking"}
                        </span>
                    ) : queued ? (
                        <QueuedJobTag job={queued} short />
                    ) : null}
                    <RowCols
                        cells={rowCols(fields, { ram, tokens, age: workerAge(line) })}
                        ram={{
                            attrs: agent != null ? { "data-agent-ram": agent.id } : {},
                            title: "RAM the worker and the commands it runs hold now",
                        }}
                    />
                </div>
            </div>
        </div>
    );
}

// A session the engine started to judge the whole run, under the run like a task's worker and named by its stage.
// a finished stage's dot, by verdict: accepted means the review failed and the lead proceeded anyway, amended that
// the lead amended the plan after a light review (muted: nobody decided it). passed draws a check instead, like a
// landed worker
const STAGE_OUTCOME_DOT: Record<Exclude<StageOutcome, "passed">, string> = {
    accepted: "bg-warning",
    amended: "bg-muted",
    unverified: "bg-warning",
    failed: "bg-error",
};

// a builder check's or judge's record, drawn as a stage's verdict: an answered one is its session's work done
const CHECK_OUTCOME: Record<BuilderCheckRecord["state"], StageOutcome | undefined> = {
    reading: undefined,
    answered: "passed",
    failed: "failed",
    stopped: "unverified",
};

// `verdict` words the second line when the stage's own words differ from its outcome's, as a builder check's do
function StageRow({
    model,
    agent: laidOut,
    stageRole,
    outcome,
    verdict,
    navDigit,
    lens,
    depth = 1,
}: {
    model: AgentsViewModel;
    agent: AgentVM;
    stageRole: string;
    outcome?: StageOutcome;
    verdict?: string;
    navDigit?: number; // its Alt+1..9 digit
    lens?: string;
    depth?: number; // how many levels in: a check row whose agent nests under a board, or a nested run's, sits further
}) {
    const agent = useLiveAgent(model, laidOut);
    const focusId = useSelectedRowId(model);
    const now = useAtomValue(model.nowAtom);
    const selected = focusId === agent.id;
    const digit = useHeldDigit(navDigit);
    const select = () => selectAgentRow(model, agent.id);
    const onContextMenu = (e: React.MouseEvent) => {
        ContextMenuModel.getInstance().showContextMenu(taskRowMenuItems(model, agent), e);
    };
    return (
        <div
            onClick={select}
            // an ended session has no tab left to close
            onContextMenu={isEndedWorkerId(agent.id) ? undefined : onContextMenu}
            data-agent-row={agent.id}
            data-tree-stage={stageRole}
            data-tree-depth={depth}
            {...dragSource(agent, true)}
            style={depth !== 1 ? { paddingLeft: levelPad(depth) } : undefined}
            className={cn(
                "relative flex cursor-pointer items-center gap-[9px] rounded-[6px] py-[7px] pl-[28px] pr-[11px] transition-colors duration-[140ms]",
                selected ? "bg-surface-selected" : "hover:bg-surface-hover"
            )}
        >
            <Guides depth={depth} />
            <Slot>
                <DigitHint digit={digit}>
                    {outcome === "passed" ? (
                        <Check size={11} aria-hidden className="text-success" />
                    ) : outcome ? (
                        <span className={cn("h-[7px] w-[7px] shrink-0 rounded-full", STAGE_OUTCOME_DOT[outcome])} />
                    ) : (
                        <StatusDot state={agent.state} pulse={agent.state !== "idle"} className="!h-[7px] !w-[7px]" />
                    )}
                </DigitHint>
            </Slot>
            <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium text-ink-hi">
                    {lens ? `${stageLabel(stageRole)} · ${planReviewLensTitle(lens)}` : stageLabel(stageRole)}
                </div>
                <div className="mt-[3px] truncate text-[10.5px] tabular-nums text-muted">
                    {stageSubline(verdict ?? stageOutcomeText(outcome), stageRowAge(agent, now))}
                </div>
            </div>
        </div>
    );
}

const FINAL_SUB_INK: Record<FinalTone, string> = {
    wait: "text-muted",
    run: "text-accent-soft",
    pass: "text-muted",
    fail: "text-error",
    warn: "text-warning",
};

// The run's final stage, under the run like a task's worker: there from the moment the plan's tasks are over,
// before any verifier session exists. Once the current round's verifier is in the roster the row is that session.
function FinalRow({
    model,
    run,
    agent,
    depth,
}: {
    model: AgentsViewModel;
    run: RunInfo;
    agent?: AgentVM;
    depth?: number; // its own level while its run nests under a conductor's row; left out at the top, where it is 1
}) {
    const level = depth ?? 1;
    const focusId = useAtomValue(model.focusIdAtom);
    const now = useAtomValue(model.nowAtom);
    const view = useFinalStageView(run.dag, run.runId, run.channelId, now);
    const focusKey = finalRowFocusId(run, agent ? [agent] : []);
    const selected = focusId === focusKey;
    const select = () => {
        globalStore.set(model.focusIdAtom, focusKey);
        globalStore.set(model.focusReplyAtom, false);
    };
    const onContextMenu = (e: React.MouseEvent) => {
        if (agent == null) {
            return;
        }
        ContextMenuModel.getInstance().showContextMenu([closeMenuItem(undefined, agent, "tree menu")], e);
    };
    return (
        <div
            data-final-row
            data-final-tone={view.tone}
            data-tree-depth={level}
            onClick={select}
            onContextMenu={onContextMenu}
            style={depth != null ? { paddingLeft: levelPad(depth) } : undefined}
            className={cn(
                "relative flex cursor-pointer items-center gap-[9px] rounded-[9px] py-[7px] pr-[11px] transition-colors duration-[140ms]",
                depth == null && "pl-[28px]",
                selected ? "bg-accentbg" : "hover:bg-surface-hover"
            )}
        >
            <Guides depth={level} />
            <Slot>
                {view.tone === "pass" ? (
                    <Check size={11} aria-hidden className="text-success" />
                ) : view.tone === "run" ? (
                    <StatusDot state="working" pulse className="!h-[7px] !w-[7px]" />
                ) : view.tone === "wait" ? (
                    <span className="h-[7px] w-[7px] shrink-0 rounded-full border border-muted" />
                ) : (
                    <span className={cn("h-[7px] w-[7px] shrink-0 rounded-full", FINAL_FILL[view.tone])} />
                )}
            </Slot>
            <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium text-ink-hi">{stageLabel("verifier")}</div>
                <div
                    data-final-sub
                    title={view.subline}
                    className={cn("mt-[3px] truncate text-[10.5px] tabular-nums", FINAL_SUB_INK[view.tone])}
                >
                    {view.subline}
                </div>
            </div>
        </div>
    );
}

// The fold holding a run's done workers or its not-yet-started tasks.
function FoldRow({
    fold,
    glyph,
    label,
    open,
    onToggle,
    depth,
}: {
    fold: "done" | "queued"; // which of the run's two folds it is (data-tree-fold)
    glyph: React.ReactNode;
    label: string;
    open: boolean;
    onToggle: () => void;
    depth?: number; // its own level while its run nests under a conductor's row; left out at the top, where it is 1
}) {
    const level = depth ?? 1;
    return (
        <div
            onClick={onToggle}
            data-tree-fold={fold}
            data-tree-depth={level}
            style={depth != null ? { paddingLeft: levelPad(depth) } : undefined}
            className={cn(
                "relative flex cursor-pointer items-center gap-[9px] rounded-[6px] py-[6px] pr-[11px] text-[10.5px] tabular-nums text-ink-mid hover:bg-surface-hover hover:text-secondary",
                depth == null && "pl-[28px]"
            )}
        >
            <Guides depth={level} />
            <Slot>{glyph}</Slot>
            {label}
            <span className="ml-auto flex text-muted">
                {open ? <ChevronDown size={10} aria-hidden /> : <ChevronRight size={10} aria-hidden />}
            </span>
        </div>
    );
}

export const CONVERSATION_META = "flex min-w-0 items-center gap-[5px] text-[10.5px] tabular-nums text-muted";
// a row's RAM, tokens and age end its meta line as right-aligned columns of fixed least widths, so they line up down
// the list. Every figure is faint; the RAM cell alone turns to the warning colour (rowcols.ts)
const COL = "flex-none whitespace-nowrap text-right text-[11px] tabular-nums";
const COL_WIDTH: Record<RowColKey, string> = { ram: "min-w-[40px]", tokens: "min-w-[34px]", age: "min-w-[24px]" };

// The cells that end an agent's, a lead's, a run's or a worker's second line, one per field that is on (rowCols), in a
// group of its own so every row spaces them alike. An empty cell keeps its width, so a row with no RAM read yet still
// lines its tokens and age up with the rows around it; a row with no figure at all has no cells (rowCols). `ram` tags
// and titles the RAM cell while it has a figure. Nothing pushes them past the line's end: whatever on the line holds words (progress, model, the ask note, the origin
// and queued chips, a held ask, "in council") shrinks and cuts them first; only short fixed chips (fold, review, Resume,
// Done, the marks) keep their width.
function RowCols({ cells, ram }: { cells: RowCell[]; ram?: { attrs: Record<string, string>; title: string } }) {
    if (cells.length === 0) {
        return null;
    }
    return (
        <span data-row-cols className="flex flex-none items-center gap-[6px]">
            {cells.map((c) => {
                const ramShown = c.key === "ram" && c.text !== "";
                return (
                    <span
                        key={c.key}
                        data-row-col={c.key}
                        data-row-col-warn={c.warn ? "" : undefined}
                        {...(ramShown ? ram?.attrs : undefined)}
                        title={ramShown ? ram?.title : undefined}
                        className={cn(COL_WIDTH[c.key], COL, c.warn ? "text-warning" : "text-ink-faint")}
                    >
                        {c.text}
                    </span>
                );
            })}
        </span>
    );
}

// the runtime's glyph at the head of a row, in a slot as wide as the run icon so titles line up. On an agent's row it
// also carries the agent's state, where a dot used to: working pulses in the working green, asking in the warning colour, and
// an idle one goes muted, so the rows doing something stand out
export function RuntimeGlyph({ runtime, state, error }: { runtime: string; state?: ShownState; error?: string }) {
    const rt = runtimeMeta(runtime);
    const busy = state === "working" || state === "asking" || state === "waiting";
    return (
        <span
            data-agent-glyph-state={state}
            data-tree-start-error={error != null ? "" : undefined}
            className={cn(
                "min-w-[12px] flex-none text-center text-[12px] transition-colors duration-200",
                error != null ? "text-error" : state == null ? rt.text : GLYPH_COLOR[state],
                busy && (state === "waiting" ? "pulse-dot-slow" : PULSE)
            )}
            title={
                error != null
                    ? `${rt.label} · failed to start: ${error}`
                    : state == null
                      ? rt.label
                      : `${rt.label} · ${state}`
            }
        >
            {rt.glyph}
        </span>
    );
}

// a sleeping agent's glyph slot stays empty: neither its runtime nor a moon (the person cares about neither there), so
// only the rows doing something carry a mark. `collapsed`, the slot takes no width and the row pulls its name back over
// the gap after it (SLEEP_NAME_PULL), so the name starts where the glyph would; else it keeps its width so titles line
// up. data-agent-sleeping stays on it either way: the CDP scenarios find a sleeping row by it
export function SleepGlyph({ id, runtime, collapsed }: { id: string; runtime: string; collapsed?: boolean }) {
    const label = `${runtimeMeta(runtime).label} · sleeping`;
    return (
        <span
            title={label}
            aria-label={label}
            data-agent-sleeping={id}
            data-agent-sleeping-collapsed={collapsed ? "" : undefined}
            className={cn("flex-none", collapsed ? "w-0" : "min-w-[12px]")}
        />
    );
}

// what the name after a collapsed SleepGlyph is pulled back by: the 6px gap of the row's head line
const SLEEP_NAME_PULL = "-ml-[6px]";

const GLYPH_COLOR: Record<ShownState, string> = {
    working: "text-working",
    waiting: "text-working",
    asking: "text-warning",
    idle: "text-muted",
};

// A part of a row's meta line shown whole or not at all. When the line has no room for it, it wraps onto a second line
// that the box clips: the zero-width first child holds the first line, so the part itself is what wraps. It shrinks
// ahead of everything else on the line (shrink-[1000]), so the project keeps its room until this part has gone.
function WholeOrHidden({ part, children }: { part: string; children: React.ReactNode }) {
    return (
        <span
            data-tree-whole={part}
            className="flex h-[1lh] min-w-0 shrink-[1000] flex-wrap content-start items-center overflow-hidden"
        >
            <span aria-hidden className="h-[1lh] w-0" />
            <span data-tree-whole-part className="flex flex-none items-center gap-[5px] whitespace-nowrap">
                {children}
            </span>
        </span>
    );
}

function BranchLabel({ branch }: { branch: string }) {
    return (
        <span className="flex min-w-0 items-center gap-[3px]" title={branch}>
            <GitBranch size={10} aria-hidden className="flex-none" />
            <span className="truncate">{branch}</span>
        </span>
    );
}

// A row menu's id item: the short tab id, shown beside the label so it can be typed without copying. Bare, so
// pasting it to tell an agent about this one keeps the prompt there; a leading @id would send it here instead.
function idMenuItem(agent: AgentVM): ContextMenuItem {
    const id = shortTabId(agent.id);
    return {
        label: "Copy id",
        sublabel: id,
        icon: <Hash size={15} />,
        click: () => void navigator.clipboard.writeText(id),
    };
}

// A plain agent's Pin item (pinmodel.ts): Pin to top, or Unpin once pinned. A pinned agent stands at the top of the list
// (of its folder in By project). Disabled for a session with no transcript yet, which has no id, and at the cap: PIN_CAP live pins, the count read over the agents that have a row, not over the stored
// pins (a pin with no row costs no slot). The disabled item says why (its hint is the count, its tooltip the refusal),
// and a press that lands after the cap was reached meanwhile raises the same line as a toast. Unpin is never gated.
function pinMenuItem(model: AgentsViewModel, transcriptPath: string | undefined, pinned: boolean): ContextMenuItem {
    if (pinned) {
        return { label: "Unpin", icon: <PinOff size={15} />, click: () => setPinned(transcriptPath, false) };
    }
    const key = laterKey(transcriptPath);
    const marks = globalStore.get(pinMarksAtom);
    const agents = globalStore.get(model.agentsAtom);
    const atCap = key != null && !canPin(marks, agents, key);
    const refuse = (m: PinMarks, a: AgentVM[]) =>
        pushToast({ title: "Pin limit reached", message: pinRefusedMessage(m, a), level: "warn" });
    return {
        label: "Pin to top",
        icon: <Pin size={15} />,
        enabled: key != null && !atCap,
        ...(atCap
            ? { sublabel: `${pinCount(marks, agents)} / ${PIN_CAP}`, title: pinRefusedMessage(marks, agents) }
            : {}),
        click: () => {
            const nowMarks = globalStore.get(pinMarksAtom);
            const nowAgents = globalStore.get(model.agentsAtom);
            if (key != null && !canPin(nowMarks, nowAgents, key)) {
                refuse(nowMarks, nowAgents);
                return;
            }
            setPinned(transcriptPath, true);
        },
    };
}

// A sleeping agent's ×, at the end of its name line while the row is hovered or the button has the keyboard: a parked
// agent offers no Done chip (it is not finished), and closing one took the row menu. It takes its room from the name's box,
// so the name shortens and the marks after it (an unread count, the pane tag, the pin) stay where they are; it asks first
// as every Close does (confirmCloseSession). On a row marked for later (`marked`) it keeps 4px off the box's end, which
// the ribbon's press area (LaterMark) reaches when the name ends the line.
function SleepingCloseButton({ model, agent, marked }: { model: AgentsViewModel; agent: AgentVM; marked: boolean }) {
    return (
        <RowCloseButton
            data-agent-sleep-close={agent.id}
            title="Close this sleeping agent"
            name={agent.name}
            className={marked ? CLOSE_OFF_RIBBON : undefined}
            onClose={() => confirmCloseSession(agent, model, "tree sleeping ×")}
        />
    );
}

// A run's ×, on its lead's row or its leadless run row while hovered: the row menu's Close run, which asks first and
// closes every tab the run still holds (its lead, workers, reviewers). None once the run holds no tab.
function RunCloseButton({ model, run, className }: { model: AgentsViewModel; run: RunInfo; className?: string }) {
    const tabIds = useRunTabIds(model, run.runId);
    if (tabIds.length === 0) {
        return null;
    }
    const title = run.title || `Run ${run.runId.slice(0, 8)}`;
    return (
        <RowCloseButton
            data-run-close={run.runId}
            title="Close this run and its open sessions"
            name={title}
            className={className}
            onClose={() => confirmCloseRun(title, tabIds)}
        />
    );
}

// a hovered × kept 4px off the end of its box, clear of the later ribbon's press area
export const CLOSE_OFF_RIBBON = "focus-visible:mr-[4px] group-hover/agentrow:mr-[4px]";

// The × itself, a sleeping agent's (another machine's too, peerblockview.tsx), a run's, a plain terminal's and a board's: the last item of the flex box that holds
// the name, in a row that is `group/agentrow`. It has no width until the row is hovered or it has the keyboard, then the
// name gives it the room and ends in its own "…" before it. It never lies over the name, which would cut a letter in half.
export function RowCloseButton({
    name,
    onClose,
    className,
    ...rest
}: {
    name: string;
    onClose: () => void;
    className?: string;
    title: string;
    "data-agent-sleep-close"?: string;
    "data-run-close"?: string;
    "data-terminal-close"?: string;
    "data-tree-board-close"?: string;
    "data-peer-close"?: string;
}) {
    return (
        <button
            type="button"
            {...rest}
            onClick={(e) => {
                e.stopPropagation();
                onClose();
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label={`Close ${name}`}
            className={cn(
                "pointer-events-none -my-[2px] flex h-[18px] w-0 flex-none cursor-pointer items-center justify-center self-center overflow-hidden rounded-[4px] text-ink-faint opacity-0 outline-none transition-opacity duration-100 hover:text-primary focus-visible:pointer-events-auto focus-visible:w-[18px] focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-accent group-hover/agentrow:pointer-events-auto group-hover/agentrow:w-[18px] group-hover/agentrow:opacity-100 motion-reduce:transition-none",
                className
            )}
        >
            <X size={12} strokeWidth={2} aria-hidden className="flex-none" />
        </button>
    );
}

// The mark after a pinned agent's name: why it sits at the folder's top.
export function PinMark() {
    return (
        <span role="img" aria-label="Pinned" title="Pinned" data-agent-pinned className="flex flex-none text-ink-faint">
            <Pin size={11} aria-hidden />
        </span>
    );
}

// The mark of an agent the person put in its block by hand (agentgroupstore.ts moveToBlock): the hand a hand-made block's
// divider draws, at the head of the row's meta line. It stays where it was put: no grouping turn files it again.
function MovedMark() {
    return (
        <span
            role="img"
            aria-label="Moved by hand"
            title="You put this agent in its block"
            data-agent-moved-mark
            className="flex flex-none text-ink-faint"
        >
            <Hand size={10} aria-hidden />
        </span>
    );
}

// A row menu's later item (latermodel.ts): Mark for later, or Done once marked. Disabled for a session with no
// transcript yet, which has no id to file the mark under.
function laterMenuItem(transcriptPath: string | undefined, marked: boolean): ContextMenuItem {
    return marked
        ? {
              label: "Done (clear later)",
              icon: <BookmarkCheck size={15} />,
              click: () => setLater(transcriptPath, false),
          }
        : {
              label: "Mark for later",
              icon: <Bookmark size={15} />,
              enabled: !!transcriptPath,
              click: () => setLater(transcriptPath, true),
          };
}

// A session marked for later: a small amber ribbon hanging from the row's top edge, in the row's right padding, so it
// takes no room on the name line and never pushes the unread badge; `title` says since when. Absolute against the row
// (`relative`), not the name line. It is also the row's Done for the mark: a press clears it, as the menu's "Done
// (clear later)" does, and its own click never reaches the row. The press area (14x18) is wider than the ribbon so it is
// not a pixel hunt, and the ribbon drops a little longer under the pointer to say it is a button. The mark only shows
// once set, so a press can only clear it: a slip is undone from the toast (toastLaterCleared), which puts back the time it
// was marked. Another machine's row draws it too (peerblockview.tsx), so what a press clears is the caller's.
// when a ribbon was last pressed (performance.now()): the ribbon is gone at once, so the second press of a double-click
// on it lands on the row under it, and would select and open that agent. The row skips presses this soon after.
let laterPressAt = -Infinity;
const LATER_PRESS_GUARD_MS = 500;
export const justClearedLater = (): boolean => performance.now() - laterPressAt < LATER_PRESS_GUARD_MS;

export function toastLaterCleared(name: string, undo: () => void): void {
    pushToast({
        title: "Later mark cleared",
        message: name,
        level: "info",
        check: true,
        action: { label: "Undo", run: undo },
    });
}

export function LaterMark({ title, name, onClear }: { title: string; name: string; onClear: () => void }) {
    const done = (e: React.MouseEvent) => {
        e.stopPropagation();
        laterPressAt = performance.now();
        onClear();
    };
    return (
        <button
            type="button"
            data-agent-later
            onClick={done}
            onDoubleClick={(e) => e.stopPropagation()}
            title={`${title} · click to clear (Done)`}
            aria-label={`Done: clear the later mark on ${name}`}
            className="group/later absolute right-0 top-0 h-[18px] w-[14px] cursor-pointer rounded-[3px] outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
            <span
                aria-hidden
                className="absolute right-[2px] top-0 h-[13px] w-[8px] rounded-t-[1.5px] bg-warning transition-[height] duration-100 [clip-path:polygon(0_0,100%_0,100%_100%,50%_70%,0_100%)] group-hover/later:h-[16px] group-focus-visible/later:h-[16px] motion-reduce:transition-none"
            />
        </button>
    );
}

// The word "draft" for an agent whose chat box holds a message you have not sent (draftmarks.ts): first on the row's
// meta line, or after the name on a split cell, which has none. A word reads as a state; the accent pen it replaced sat
// at the row's right edge and read as a rename button.
export function DraftWord({ id }: { id: string }) {
    return (
        <span title={DRAFT_TITLE} data-agent-draft={id} className="flex-none text-[10.5px] italic text-accent/85">
            draft
        </span>
    );
}

// a row under a folder row sits one step in; a list the project filter left flat has no folder to sit under
const FOLDER_INDENT_PX = 14;
const UNDER_FOLDER = "pl-[14px]";
const rowIndent = (filtered: boolean): string | undefined => (filtered ? undefined : UNDER_FOLDER);

// A project folder's right-click menu: a new agent in it (the launcher with the project picked), its Overview, Pin
// folder (kept in the tree with nothing in it, pinnedProjectsAtom) or Unpin folder, then its path's copy and reveal (the
// Code tree's items), and last Close project…, which closes every agent and terminal in it after a confirm
// (projectClose), while it holds any. Home has none: it is no project and has no path. Shift+F10 on the focused row
// raises the same contextmenu event.
function openFolderMenu(model: AgentsViewModel, project: string, e: React.MouseEvent): void {
    if (project === HOME_PROJECT) {
        return;
    }
    const root = globalStore.get(projectsAtom)?.[project]?.path;
    const items: ContextMenuItem[] = [
        {
            label: "New agent…",
            icon: <Plus size={13} strokeWidth={1.8} />,
            click: () => openLauncher(model, "agent", undefined, project),
        },
        {
            label: "Open overview",
            icon: <LayoutDashboard size={13} strokeWidth={1.8} />,
            click: () => showProjectOverview(project),
        },
    ];
    const pinned = globalStore.get(pinnedProjectsAtom);
    items.push(
        pinned.includes(project)
            ? {
                  label: "Unpin folder",
                  icon: <PinOff size={13} strokeWidth={1.8} />,
                  click: () => globalStore.set(pinnedProjectsAtom, toggleFold(pinned, project)),
              }
            : {
                  label: "Pin folder",
                  sublabel: "keeps it when empty",
                  icon: <Pin size={13} strokeWidth={1.8} />,
                  click: () => globalStore.set(pinnedProjectsAtom, toggleFold(pinned, project)),
              }
    );
    if (root) {
        items.push({ type: "separator" }, ...pathMenuItems(root, null));
    }
    const close = projectClose({
        project,
        agents: globalStore.get(model.agentsAtom),
        terminals: globalStore.get(model.terminalsAtom),
        lineage: globalStore.get(model.lineageAtom),
        serviceTabs: treeServiceInput(globalStore.get(servicesAtom) ?? [], null).serviceTabs,
        roots: new Map(
            Object.entries(globalStore.get(projectsAtom) ?? {}).flatMap(([name, p]) =>
                p?.path ? [[name, p.path]] : []
            )
        ),
    });
    if (close.agents.length + close.terminals.length > 0) {
        items.push(
            { type: "separator" },
            {
                label: "Close project…",
                icon: <X size={13} strokeWidth={1.8} />,
                danger: true,
                click: () => confirmCloseProject(project, close),
            }
        );
    }
    ContextMenuModel.getInstance().showContextMenu(items, e);
}

// A project's folder row, drawn as a block's divider in By work is (BlockDivider): a thin row, a 10px folder, the name
// at 11px in medium `secondary`, then a 1px rule to the right edge. The folder says whether it is open, then the
// project's name (`label` where the folder's key reads otherwise: Home) and, at the far end, `trailing`, which a folded
// folder keeps (what in it wants you, how much it holds); a click anywhere on the row folds or opens it, and its
// Overview button at the far end (shown on hover, and while its Overview fills the centre) opens the Overview; Home
// has none. A right-click opens its menu (openFolderMenu). A pinned folder ends on a small pin, and one kept with
// nothing in it (`empty`) reads faint so it never competes with a folder that has work.
function FolderRow({
    model,
    project,
    label,
    open,
    onToggle,
    trailing,
    selected,
    jarvis = 0,
    pinned = false,
    empty = false,
}: {
    model: AgentsViewModel;
    project: string;
    label?: string;
    open: boolean;
    onToggle: () => void;
    trailing?: React.ReactNode;
    selected?: boolean;
    // the project's share of the nav rail's Jarvis badge (jarvisCountsByProject), drawn on the folder icon as the rail
    // draws its own
    jarvis?: number;
    pinned?: boolean;
    empty?: boolean;
}) {
    const hasOverview = project !== HOME_PROJECT;
    // folded, it lights for a hovered run one of its agents started
    const lit = useOriginLit(`folder:${project}`);
    return (
        <div
            role="button"
            tabIndex={0}
            onClick={onToggle}
            onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onToggle();
                }
            }}
            onContextMenu={(e) => openFolderMenu(model, project, e)}
            aria-expanded={open}
            data-agent-folder={project}
            data-agent-folder-section="active"
            data-project-folder={project}
            className={cn(
                "group/folder flex w-full cursor-pointer items-center gap-[6px] overflow-hidden rounded-[6px] px-[10px] py-[3px] text-left outline-none focus-visible:ring-1 focus-visible:ring-accent",
                selected ? "bg-surface-selected" : "hover:bg-surface-hover",
                lit && "relative isolate"
            )}
        >
            {lit ? <OriginLitWash /> : null}
            {/* the folder says open or folded; a press on it folds, as the whole row does (it bubbles to the row) */}
            <span data-agent-folder-toggle={project} className="flex shrink-0 items-center text-ink-faint">
                <span className="relative flex shrink-0">
                    {open ? (
                        <FolderOpen size={10} strokeWidth={2} aria-hidden className="flex-none" />
                    ) : (
                        <Folder size={10} strokeWidth={2} aria-hidden className="flex-none" />
                    )}
                    {jarvis > 0 ? (
                        <span
                            data-folder-jarvis={jarvis}
                            title={`${jarvis} waiting on you in Jarvis`}
                            aria-label={`${jarvis} waiting on you in Jarvis`}
                            className="absolute -right-[8px] -top-[7px] flex h-[12px] min-w-[12px] items-center justify-center rounded-full bg-asking px-[3px] text-[8px] font-bold tabular-nums text-background ring-2 ring-surface"
                        >
                            {unreadLabel(jarvis)}
                        </span>
                    ) : null}
                </span>
            </span>
            {/* the name keeps a few letters however much the far end holds */}
            <span
                title={label ?? project}
                className={cn(
                    "min-w-[40px] truncate text-[11px] font-medium transition-colors",
                    selected
                        ? "text-primary"
                        : empty
                          ? "text-ink-faint"
                          : "text-secondary group-hover/folder:text-primary"
                )}
            >
                {label ?? project}
            </span>
            {trailing}
            {/* a 1px rule to the right edge, as a block's divider in By work draws (BlockDivider) */}
            <span aria-hidden data-folder-rule className="h-px min-w-[8px] flex-1 bg-border" />
            {/* its Overview: shown on hover, on focus and while the Overview is the one in the centre */}
            {hasOverview ? (
                <button
                    type="button"
                    data-agent-folder-overview={project}
                    title="Open overview"
                    aria-label="Open overview"
                    onClick={(e) => {
                        e.stopPropagation();
                        showProjectOverview(project);
                    }}
                    // hidden, it takes no room: a narrow row keeps the whole name and its counts
                    className={cn(
                        "-my-[2px] h-[16px] w-[16px] shrink-0 cursor-pointer items-center justify-center rounded-[4px] outline-none hover:text-primary focus-visible:ring-1 focus-visible:ring-accent",
                        selected
                            ? "flex text-secondary"
                            : "hidden text-ink-faint group-hover/folder:flex group-focus-within/folder:flex"
                    )}
                >
                    <ChevronRight size={12} strokeWidth={2} aria-hidden />
                </button>
            ) : null}
            {pinned ? (
                <Pin
                    size={10}
                    strokeWidth={1.8}
                    data-folder-pinned={project}
                    aria-label="Pinned"
                    className="shrink-0 text-ink-faint"
                />
            ) : null}
        </div>
    );
}

// Opens a plain terminal in a registered project, the New launcher's Terminal pick without the dialog. Like the
// launcher's, it takes the centre and lands in its project's folder. The Diff panel's sync failure opens one
// in its worktree with it.
export function quickTerminal(model: AgentsViewModel, project: string, path: string) {
    fireAndForget(() =>
        launchAgent(model, {
            runtime: "terminal",
            startupCommand: "",
            task: "",
            projectPath: path,
            projectName: project,
        })
    );
}

// The words after a terminal row's name that say it is an install terminal (Install glow): a spinner and "installing"
// while it runs, "install failed" in the danger token once it exited non-zero and was kept with its output
function InstallState({ state }: { state: Exclude<TerminalRowState, "removed"> }) {
    return state === "installing" ? (
        <span className="flex flex-none items-center gap-[4px] text-[11px] text-ink-faint">
            <Loader2 size={11} aria-hidden className="animate-spin" />
            installing
        </span>
    ) : (
        <span className="flex-none whitespace-nowrap text-[11px] text-error-soft">install failed</span>
    );
}

function sameStatusLine(a: TerminalStatusLine | null, b: TerminalStatusLine | null): boolean {
    return (
        a === b ||
        (a != null && b != null && a.kind === b.kind && a.text === b.text && a.ports.join(",") === b.ports.join(","))
    );
}

// What a terminal's shell is running, read off the Resource Manager's poll (terminalstatus.ts), or null while the sample
// cannot say (no group, no shell row, a host that samples none). The snapshot is replaced every poll; the selector hands
// back its previous line while the words and ports hold, so a row re-renders when its own line moves, not on every poll.
function useTerminalStatusLine(blockId: string | undefined): TerminalStatusLine | null {
    const lineAtom = useMemo(
        () =>
            selectAtom(
                resmonSnapshotAtom,
                (snap) =>
                    blockId == null || snap == null
                        ? null
                        : terminalStatusLine(
                              snap.groups?.find((g) => g.ownerid === blockId),
                              snap.ts
                          ),
                sameStatusLine
            ),
        [blockId]
    );
    return useAtomValue(lineAtom);
}

// A plain terminal or tool in its project's folder, a peer of the agent rows above the divider: the tool's icon and
// name (a plain shell: the terminal icon and its last command), the folder it runs in when that is not the project's
// root, a pulsing dot while its shell runs a command, and where it shows when that is not the centre (`panel`; a cell of a split has no row, SplitRow holds it).
// A click gives it the centre, as an agent's row does. It drags onto the grid and takes an Alt digit like one, and its
// menu (showTerminalMenu) can open it in a split or move it to the panel. An install terminal reads installing, or
// install failed once it exited non-zero; one whose folder was removed (worktreegone.ts) strikes its folder through and
// reads removed. A × at the end of its name closes it (RowCloseButton), while the row is hovered or the × has the
// keyboard. Under the name, a second line says what its shell runs (useTerminalStatusLine): a dot, the command and
// its run time or "idle", and a chip with the TCP port its processes listen on; none while the sample cannot say.
function TerminalRow({
    model,
    terminal,
    name,
    icon,
    place,
    flatProject,
    shows,
    state,
    navDigit,
}: {
    flatProject?: string; // the No grouping list led `place` with this project: the chip is tagged with it
    model: AgentsViewModel;
    terminal: AgentVM;
    name: string; // the tool's name while the terminal still carries the launch label (toolTerminalName)
    icon: ToolIconName;
    place?: string; // the folder it runs in when that is not the project's root (terminalPlace)
    shows?: TerminalShows;
    state?: TerminalRowState;
    navDigit?: number; // its Alt+1..9 digit
}) {
    const selected = useSelectedRowId(model) === terminal.id;
    const renaming = useAtomValue(renamingRowAtom) === terminal.id;
    const digit = useHeldDigit(navDigit);
    const line = useTerminalStatusLine(terminal.blockId);
    // the servers it holds: run in its shell, or started from it with `wsh detach` (treeservers.ts)
    const servers = rowServers(useAtomValue(machineServersReadingAtom).servers, terminal.id, []);
    const removed = state === "removed";
    // a removed terminal always names the folder it was in, even where no project root says which part is the worktree
    const chip = place ?? (removed ? folderName(terminal.cwd) : undefined);
    return (
        <>
            <div
                data-agent-terminal-row={terminal.id}
                data-tree-terminal-row={terminal.id}
                data-terminal-state={state}
                onClick={() => selectAgentRow(model, terminal.id)}
                onContextMenu={(e) => showTerminalMenu(model, terminal, e, name)}
                {...dragSource(terminal, true)}
                className={cn(
                    "group/agentrow relative flex cursor-pointer items-center gap-[9px] rounded-[6px] px-[10px] py-[6px] transition-colors duration-[140ms]",
                    selected ? "bg-surface-selected" : "hover:bg-surface-hover"
                )}
            >
                {/* with a second line the glyph sits on the name's line, not centred on both */}
                <span className={cn("flex flex-none", line != null && "mt-[3px] self-start")}>
                    <DigitHint digit={digit}>
                        <Slot>
                            <ToolGlyph name={icon} className="text-muted" />
                        </Slot>
                    </DigitHint>
                </span>
                <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-[9px]">
                        {/* the name and its branch chip share the box that holds the ×, so the × takes its room from
                            them and never moves the marks after them (the dot, the ports, where it shows) */}
                        <span className="flex min-w-0 flex-1 items-center gap-[9px]">
                            {renaming ? (
                                <RenameBox tabId={terminal.id} shown={name} />
                            ) : (
                                <span
                                    title={name}
                                    className={cn(
                                        "truncate text-[13px]",
                                        // the name takes the row unless a branch chip shares it
                                        chip == null ? "min-w-0 flex-1" : "min-w-0 shrink-0 max-w-[60%]",
                                        selected ? "text-primary" : "text-secondary"
                                    )}
                                >
                                    {name}
                                </span>
                            )}
                            {chip != null ? (
                                <span
                                    data-terminal-branch
                                    data-tree-row-project={place != null ? flatProject : undefined}
                                    title={removed ? `${chip} was removed` : `Runs in ${chip}`}
                                    className="flex min-w-0 flex-1 items-center gap-[3px] overflow-hidden text-[11px] text-muted"
                                >
                                    <GitBranch size={10} aria-hidden className="flex-none" />
                                    <span className={cn("truncate", removed && "line-through")}>{chip}</span>
                                </span>
                            ) : null}
                            {renaming ? null : (
                                <RowCloseButton
                                    data-terminal-close={terminal.id}
                                    title="Close terminal"
                                    name={name}
                                    // the box's gap, which a × of no width would still leave at the name's end
                                    className="-ml-[9px]"
                                    onClose={() => confirmCloseSession(terminal, undefined, "tree terminal ×")}
                                />
                            )}
                        </span>
                        {state === "installing" || state === "failed" ? <InstallState state={state} /> : null}
                        {removed ? (
                            <span className="flex-none whitespace-nowrap text-[11px] text-muted">removed</span>
                        ) : null}
                        {/* a command still running (a dev server, a build) pulses like a working agent; at its prompt, no dot.
                        With a status line the process tree says it, in the line's own dot */}
                        {terminal.running && state == null && line == null ? (
                            <span title="Running a command" aria-label="running a command" className="flex flex-none">
                                <StatusDot state="working" pulse className="!h-[6px] !w-[6px]" />
                            </span>
                        ) : null}
                        <ServerMark servers={servers} ports />
                        {shows != null ? (
                            <span data-terminal-place={shows} className="flex-none text-[11px] text-ink-faint">
                                {shows}
                            </span>
                        ) : null}
                    </div>
                    {line != null ? (
                        <div
                            data-terminal-status={line.kind}
                            className="mt-[2px] flex min-w-0 items-center gap-[6px] text-[11px]"
                        >
                            <span
                                aria-hidden
                                className={cn(
                                    "h-[6px] w-[6px] flex-none rounded-full",
                                    line.kind === "running" ? "bg-working" : "border border-muted"
                                )}
                            />
                            {line.kind === "running" ? (
                                <>
                                    <span
                                        data-terminal-command
                                        title={line.command}
                                        className="min-w-0 truncate font-mono text-ink-mid"
                                    >
                                        {line.command}
                                    </span>
                                    {line.age !== "" ? (
                                        <span data-terminal-age className="flex-none tabular-nums text-muted">
                                            {line.age}
                                        </span>
                                    ) : null}
                                </>
                            ) : (
                                <span data-terminal-command className="text-muted">
                                    {line.text}
                                </span>
                            )}
                            {line.ports.length > 0 ? (
                                <span
                                    data-terminal-ports
                                    title={`Listening on ${line.ports.map((p) => `:${p}`).join(", ")}`}
                                    className="ml-auto flex-none rounded-[5px] bg-accentbg px-[6px] py-[1px] text-[10.5px] font-semibold tabular-nums text-accent-soft"
                                >
                                    :{line.ports[0]}
                                    {line.ports.length > 1 ? ` +${line.ports.length - 1}` : ""}
                                </span>
                            ) : null}
                        </div>
                    ) : null}
                </div>
            </div>
            <TerminalDetached model={model} terminal={terminal} />
        </>
    );
}

// The commands a plain terminal started with `wsh detach`, as an agent's detached rows: the same band under its row,
// with no task rows. Apart from TerminalRow so that the one-second clock (model.nowAtom) re-renders only a terminal
// that has rows: no other terminal row subscribes to it. With none, nothing draws, and a peek one of them held open
// goes with the band (BackgroundTaskRows clears its own peek as it unmounts).
const NO_TASK_ROWS: BackgroundTaskRow[] = [];

function TerminalDetached({ model, terminal }: { model: AgentsViewModel; terminal: AgentVM }) {
    const launches = useAtomValue(detachedReadingAtom).launches;
    const mine = useMemo(() => launches?.filter((l) => l.owner?.tabid === terminal.id) ?? [], [launches, terminal.id]);
    return mine.length > 0 ? <TerminalDetachedRows model={model} terminal={terminal} launches={mine} /> : null;
}

function TerminalDetachedRows({
    model,
    terminal,
    launches,
}: {
    model: AgentsViewModel;
    terminal: AgentVM;
    launches: DetachedLaunch[];
}) {
    const now = useAtomValue(model.nowAtom);
    return (
        <BackgroundTaskRows
            model={model}
            agentId={terminal.id}
            blockId={terminal.blockId}
            rows={NO_TASK_ROWS}
            detached={rowDetached(launches, terminal.id, now)}
            depth={1}
        />
    );
}

// A project's split as one row (projectTree's "split"): the cells laid out as the 2x2 the surface draws, the split on
// screen in an accent frame. A cell is the tab's glyph, name and what wants you; its meta stays in the right panel.
function SplitRow({
    model,
    row,
    digits,
    tools,
    showProject,
}: {
    model: AgentsViewModel;
    row: Extract<ProjectTreeRow, { kind: "split" }>;
    digits: ReadonlyMap<string, number>;
    tools: ToolStatus[];
    showProject?: boolean; // the No grouping list names the project the split is in, at its right
}) {
    const rows = Math.max(...row.cells.map((c) => c.place.row + c.place.rowSpan - 1));
    return (
        <>
            {showProject ? (
                <div className="flex justify-end px-[2px] pb-[2px]">
                    <RowProject project={row.project} />
                </div>
            ) : null}
            <SplitGrid model={model} row={row} digits={digits} tools={tools} rows={rows} />
        </>
    );
}

function SplitGrid({
    model,
    row,
    digits,
    tools,
    rows,
}: {
    model: AgentsViewModel;
    row: Extract<ProjectTreeRow, { kind: "split" }>;
    digits: ReadonlyMap<string, number>;
    tools: ToolStatus[];
    rows: number;
}) {
    // with an agent waiting on you in the split, its row stays lit (chatspotlight.ts rowStaysLit) and the other cells fade
    const waits = row.cells.some((c) => waitsOnYou(c.vm));
    return (
        <div
            data-split-row={row.project}
            data-split-shown={row.shown ? "true" : undefined}
            className={cn(
                "grid gap-px overflow-hidden rounded-[7px] border",
                row.shown ? "border-accent/60 bg-accent/25" : "border-border bg-border"
            )}
            style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gridTemplateRows: `repeat(${rows}, auto)` }}
        >
            {row.cells.map((c) => (
                <div key={c.id} style={placementStyle(c.place)} className="min-w-0 bg-surface">
                    <SplitCell
                        model={model}
                        cell={c}
                        navDigit={digits.get(c.id)}
                        tools={tools}
                        spot={waits && !waitsOnYou(c.vm) ? "tree" : undefined}
                    />
                </div>
            ))}
        </div>
    );
}

function SplitCell({
    model,
    cell,
    navDigit,
    tools,
    spot,
}: {
    model: AgentsViewModel;
    cell: TabSplitCell;
    navDigit?: number;
    tools: ToolStatus[];
    spot?: SpotRegion; // fades on its own (Chat spotlight)
}) {
    const vm = cell.vm;
    const selected = useSelectedRowId(model) === vm.id;
    const renaming = useAtomValue(renamingRowAtom) === vm.id;
    const digit = useHeldDigit(navDigit);
    const unreadCount = useAtomValue(unreadAgentsAtom).get(vm.id) ?? 0;
    const drafted = useAtomValue(draftAgentIdsAtom).has(vm.id);
    const bgTasks = useAtomValue(backgroundTasksAtomFor(vm.id));
    const subagents = useAtomValue(subagentsAtomFor(vm.id));
    const machineServers = useAtomValue(machineServersReadingAtom).servers;
    const laterAt = laterSince(useAtomValue(laterMarksAtom), vm.transcriptPath);
    const pinned = laterSince(useAtomValue(pinMarksAtom), vm.transcriptPath) != null;
    const terminal = vm.kind === "terminal";
    const name = terminal ? toolTerminalName(vm, tools) : vm.name;
    const asking = vm.state === "asking";
    const onContextMenu = (e: React.MouseEvent) => {
        if (cell.menu === "terminal") {
            showTerminalMenu(model, vm, e, name);
            return;
        }
        const items =
            cell.menu === "task"
                ? taskRowMenuItems(model, vm)
                : agentRowMenuItems(model, vm, cell.menu === "lead" ? cell.run : undefined, laterAt != null, pinned);
        ContextMenuModel.getInstance().showContextMenu(items, e);
    };
    return (
        <div
            data-split-cell={vm.id}
            data-spot={spot}
            onClick={() => selectAgentRow(model, vm.id)}
            onContextMenu={onContextMenu}
            {...dragSource(vm, !renaming)}
            className={cn(
                "group/cell flex h-full min-w-0 cursor-pointer items-center gap-[6px] px-[8px] py-[6px]",
                selected ? "bg-surface-selected" : "hover:bg-surface-hover"
            )}
        >
            <DigitHint digit={digit}>
                {terminal ? (
                    <ToolGlyph name={toolIcon(tools.find((t) => t.id === vm.toolId))} className="text-muted" />
                ) : vm.sleeping ? (
                    <SleepGlyph id={vm.id} runtime={vm.agent} collapsed />
                ) : (
                    <RuntimeGlyph
                        runtime={vm.agent}
                        state={shownState(
                            vm.state,
                            withSubagents(backgroundActivity(bgTasks, machineServers), subagents)
                        )}
                    />
                )}
            </DigitHint>
            {renaming ? (
                <RenameBox tabId={vm.id} shown={name} />
            ) : (
                <span
                    title={name}
                    className={cn(
                        "min-w-0 flex-1 truncate text-[12px]",
                        !terminal && vm.sleeping && SLEEP_NAME_PULL,
                        selected || unreadCount > 0 ? "text-primary" : "text-secondary",
                        unreadCount > 0 && "font-semibold"
                    )}
                >
                    {name}
                </span>
            )}
            {drafted ? <DraftWord id={vm.id} /> : null}
            {asking ? (
                <span aria-label="asking" className="h-[6px] w-[6px] flex-none rounded-full bg-warning" />
            ) : unreadCount > 0 ? (
                <span
                    data-agent-unread={unreadCount}
                    className="flex h-[14px] min-w-[14px] flex-none items-center justify-center rounded-full bg-unread px-1 text-[9px] font-bold tabular-nums text-background"
                >
                    {unreadLabel(unreadCount)}
                </span>
            ) : terminal && vm.running ? (
                <StatusDot state="working" pulse className="!h-[6px] !w-[6px]" />
            ) : null}
            <button
                type="button"
                data-split-cell-remove={vm.id}
                title="Remove from split"
                aria-label="Remove from split"
                onClick={(e) => {
                    e.stopPropagation();
                    removeFromSplit(model, vm.id);
                }}
                className="hidden h-[16px] w-[16px] flex-none cursor-pointer items-center justify-center rounded-[4px] text-muted hover:bg-surface-hover hover:text-primary group-hover/cell:flex"
            >
                <X size={11} aria-hidden />
            </button>
        </div>
    );
}

const SERVICE_TONE = {
    working: { text: "text-working", dot: "bg-working", ring: "border-working" },
    error: { text: "text-error", dot: "bg-error", ring: "border-error" },
    warning: { text: "text-warning", dot: "bg-warning", ring: "border-warning" },
    muted: { text: "text-muted", dot: "bg-muted", ring: "border-muted" },
} as const;

// The Jobs popover's row button (jobqueuepanel.tsx)
const SERVICE_BUTTON =
    "flex-none cursor-pointer rounded border border-edge-mid px-1.5 py-[1px] text-[11px] text-secondary hover:border-edge-strong hover:bg-surface-hover";

// A held service in its project's folder (servicesstore.ts), after the divider: the app-window icon, its name, what its
// state says (serviceRowWords: words in the tone token, the port, a 6 px dot that is solid, hollow or pulsing; the
// words carry the state, never the color alone) and, on a crashed one, Restart on hover. A click never starts it: one
// with a tab takes the centre as any terminal does, and one that never ran is given its tab and block (openService) and
// takes the centre on its log. Its menu (showServiceMenu) holds the rest.
function ServiceRow({
    model,
    serviceId,
    navDigit,
    project,
}: {
    model: AgentsViewModel;
    serviceId: string;
    navDigit?: number; // its Alt+1..9 digit
    project?: string; // the No grouping list names the project the service is in, on a second line
}) {
    const service = useAtomValue(servicesAtom)?.find((s) => s.id === serviceId);
    const now = useAtomValue(model.nowAtom);
    const selected = useSelectedRowId(model) === (service?.tabid ?? "");
    const digit = useHeldDigit(navDigit);
    if (service == null) {
        return null;
    }
    const w = serviceRowWords(service, now);
    // the narrow row's words; the whole sentence is the row's title
    const words = serviceTreeWords(service, now);
    const line = serviceHeaderLine(service, now);
    const tone = SERVICE_TONE[w.tone];
    const select = () => {
        if (service.tabid) {
            selectAgentRow(model, service.tabid);
            return;
        }
        fireAndForget(async () => {
            const opened = await openService(service.id);
            if (opened?.tabid) {
                selectAgentRow(model, opened.tabid);
            }
        });
    };
    const restartable = w.action === "restart" && canRestart(service);
    return (
        <div
            data-service-row={service.id}
            data-service-state={service.state}
            title={`${service.name} · ${line}`}
            onClick={select}
            onContextMenu={(e) => showServiceMenu(model, service, e)}
            className={cn(
                "group relative flex cursor-pointer flex-col rounded-[6px] px-[10px] py-[6px] transition-colors duration-[140ms]",
                selected ? "bg-surface-selected" : "hover:bg-surface-hover"
            )}
        >
            <div className="flex min-w-0 items-center gap-[9px]">
                <DigitHint digit={digit}>
                    <Slot>
                        <AppWindow size={13} aria-hidden className="text-muted" />
                    </Slot>
                </DigitHint>
                <span
                    data-service-name
                    className={cn(
                        "truncate text-[13px]",
                        // the name keeps its width and the words give way; a row with no words lets the name fill it
                        words !== "" ? "max-w-[60%] flex-none" : "min-w-0 flex-1",
                        selected ? "text-primary" : "text-secondary"
                    )}
                >
                    {service.name}
                </span>
                {words !== "" ? (
                    <span
                        data-service-words
                        className={cn("min-w-0 flex-1 truncate whitespace-nowrap text-[11px]", tone.text)}
                    >
                        {words}
                    </span>
                ) : null}
                {w.port != null ? (
                    <span data-service-port className="flex-none text-[11px] tabular-nums text-muted">
                        {w.port}
                    </span>
                ) : null}
                {restartable ? (
                    <button
                        type="button"
                        data-service-act="restart"
                        onClick={(e) => {
                            e.stopPropagation();
                            fireAndForget(() => restartService(service.id));
                        }}
                        className={cn(
                            SERVICE_BUTTON,
                            "opacity-0 transition-opacity duration-100 focus-visible:opacity-100 group-hover:opacity-100"
                        )}
                    >
                        Restart
                    </button>
                ) : null}
                <span
                    aria-hidden
                    data-service-dot={w.dot}
                    className={cn(
                        "h-[6px] w-[6px] flex-none rounded-full",
                        w.dot === "hollow" ? cn("border bg-transparent", tone.ring) : tone.dot,
                        w.dot === "pulse" && "pulse-dot"
                    )}
                />
            </div>
            {project != null ? (
                <div className="mt-[2px] flex min-w-0 pl-[23px]">
                    <RowProject project={project} />
                </div>
            ) : null}
        </div>
    );
}

export const COUNCIL_TONE: Record<CouncilTone, { text: string }> = {
    working: { text: "text-working" },
    asking: { text: "text-asking" },
    muted: { text: "text-muted" },
    error: { text: "text-error" },
};

// A project's councils (projectTree's council rows) are peers of its agents, with no label: the pinned ones at the
// folder's top, the others after the agents.
// None of them is a focus target: a click opens the council centre mode (agentcenter.ts) and the arrows, Ctrl+Tab and Alt+digit
// keep moving between agents and terminals. They read as selected while that mode shows them, which the agent rows
// cannot (useSelectedRowId shows none while the centre is not a terminal).

// The picture a council row leads with, as a chat list draws a group chat: two seat avatars overlapped in a 32px square,
// the back one top right, the front one bottom left ringed in the row's fill so the overlap reads; one 26px circle for a
// council of a single seat. Each disc sits on the row's ground, so the seat tone's faint fill reads opaque. The front
// circle carries the corner dot (a seat writes, a seat's call failed), worded in its title. The row's state word says
// the same, so the picture is hidden from a screen reader. `ground` is the row's fill: the tree's, or the selected one,
// or the page's for a row of Councils (`onPage`); a hover fill comes from the row's `group/council`.
export function CouncilSeatPair({
    seats,
    dot,
    selected,
    onPage = false,
}: {
    seats: CouncilRowSeat[];
    dot: CouncilRowVM["dot"];
    selected: boolean;
    onPage?: boolean;
}) {
    const ground = selected
        ? "bg-surface-selected ring-surface-selected"
        : cn(
              onPage ? "bg-background ring-background" : "bg-surface ring-surface",
              "group-hover/council:bg-surface-hover group-hover/council:ring-surface-hover"
          );
    const dotRing = selected
        ? "border-surface-selected"
        : cn(onPage ? "border-background" : "border-surface", "group-hover/council:border-surface-hover");
    const dotWord = dot === "working" ? "a seat is writing" : dot === "failed" ? "a seat's call failed" : null;
    const disc = (seat: CouncilRowSeat, front: boolean, className: string) => (
        <span
            data-council-seat={seat.initials}
            className={cn(
                "absolute flex-none rounded-full transition-[background-color,box-shadow] duration-[140ms]",
                ground,
                front && "ring-2",
                className
            )}
        >
            <CouncilAvatar
                tone={seat.tone}
                name={seat.name}
                initials={seat.initials}
                dot={front ? dot : null}
                dotClassName={dotRing}
                title={front && dotWord != null ? `${seat.name} · ${dotWord}` : seat.name}
                className={seats.length === 1 ? "h-[26px] w-[26px] text-[10px]" : undefined}
            />
        </span>
    );
    const [back, front] = seats;
    return (
        <span
            data-council-seats={seats.length}
            data-council-dot={dot ?? undefined}
            aria-hidden
            className="relative h-[32px] w-[32px] flex-none"
        >
            {seats.length === 1 ? (
                disc(back, true, "left-[3px] top-[3px]")
            ) : seats.length === 2 ? (
                <>
                    {disc(back, false, "right-0 top-0")}
                    {disc(front, true, "bottom-0 left-0")}
                </>
            ) : null}
        </span>
    );
}

// One council, as a chat list draws a group chat: its seats' picture, its feature, and under it its state in a word,
// then the time since its newest message. The word is in the state's tone token and carries the state whatever the
// color, `Waiting on you` in the amber one. A primary-ink dot after the feature says it ended while you were away.
// A queued council offers Remove from queue (hover, and the menu): it stops the council before it ever starts, as
// the queued run's row does. An ended, unpinned one offers Close the same way: it leaves the tree at once
// (councilopened.ts' closed map, kept per browser) and stays in Councils; it comes back if it runs again or the person
// resumes it (Resume, councilresume.tsx, in Councils and the council's own header). A running or
// pinned one offers no hover button. The tree offers no Pin: a council is pinned from Councils (the button at the
// sidebar's top), the project Overview's History and the council's own header, and a pinned one stays at the top of its
// project here. A pinned one's menu offers Unpin, as a pinned row has no Close and would otherwise stay in the tree with
// no way out of it here. An ended one's menu also offers Remove, behind a confirm, which moves the council's file
// to ~/.arc/trash. The button cannot hold the action, so the row sits in a wrapper beside it. Every row's menu starts
// with Copy id, the full id `wsh council show|wait|stop|rm` take.
function CouncilRow({ model, row }: { model: AgentsViewModel; row: CouncilRowVM }) {
    const now = useAtomValue(model.nowAtom);
    const center = useAtomValue(centerModeAtom);
    const view = useAtomValue(councilViewAtom);
    const open = useAtomValue(councilSelAtom);
    const selected = center === "council" && view !== "setup" && open === row.id;
    const tone = COUNCIL_TONE[row.tone];
    const queued = row.queued === true;
    const removeForGood = () => {
        const c = globalStore.get(councilListAtom(""))?.find((x) => x.id === row.id);
        if (c != null) {
            confirmRemoveCouncil(c);
        }
    };
    const leaveQueue = () => fireAndForget(() => stopCouncil(row.id));
    // an ended council that is not pinned can be closed: off the tree now, still in Councils
    const closable = row.removable === true && !row.pinned;
    const close = () => closeCouncil(row.id);
    const unpin = () => fireAndForget(() => setCouncilPinned(row.id, false));
    // the hover button: a queued council leaves the queue, an ended unpinned one closes, any other has none
    const hoverAct = queued
        ? { key: "remove", label: "Remove from queue", title: "Remove from queue", run: leaveQueue }
        : closable
          ? { key: "close", label: "Close", title: "Close · Councils keeps it", run: close }
          : null;
    const onContextMenu = (e: React.MouseEvent) => {
        const items: ContextMenuItem[] = [
            {
                label: "Copy id",
                sublabel: row.id,
                icon: <Hash size={15} />,
                click: () => void navigator.clipboard.writeText(row.id),
            },
            ...(queued
                ? [
                      { type: "separator" } as const,
                      { label: "Remove from queue", icon: <X size={15} />, danger: true, click: leaveQueue },
                  ]
                : []),
            ...(closable || row.pinned || row.removable === true ? [{ type: "separator" } as const] : []),
            ...(row.pinned ? [{ label: "Unpin", icon: <PinOff size={15} />, click: unpin }] : []),
            ...(closable
                ? [{ label: "Close", sublabel: "Councils keeps it", icon: <X size={15} />, click: close }]
                : []),
            ...(row.removable === true
                ? [{ label: "Remove council…", icon: <Trash2 size={15} />, danger: true, click: removeForGood }]
                : []),
        ];
        ContextMenuModel.getInstance().showContextMenu(items, e);
    };
    const button = (
        <button
            type="button"
            data-council-row={row.id}
            data-council-tone={row.tone}
            title={`${row.feature} · ${row.meta}`}
            aria-current={selected ? "true" : undefined}
            onClick={() => showCouncil(row.id)}
            // the wrapper holds the menu and the hover and selected backgrounds, under the hover button too
            className="group/council flex min-w-0 flex-1 cursor-pointer items-center gap-[9px] rounded-[6px] px-[10px] py-[6px] text-left transition-colors duration-[140ms]"
        >
            <CouncilSeatPair seats={row.seats} dot={row.dot} selected={selected} />
            <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-[6px]">
                    <span
                        data-council-feature
                        className={cn(
                            "min-w-0 flex-1 truncate text-[13px] leading-[16px]",
                            selected ? "text-primary" : "text-secondary"
                        )}
                    >
                        {row.feature}
                    </span>
                    {row.unread ? (
                        <span
                            data-council-unread
                            role="img"
                            aria-label="Not opened since it ended"
                            className="h-[6px] w-[6px] flex-none rounded-full bg-primary"
                        />
                    ) : null}
                </div>
                {queued ? (
                    // `Queued · after <feature>` is too long for one line in a narrow sidebar, so it wraps (to three
                    // lines at most) rather than cutting off the agent it names (`· waiting for Witness synthesis`);
                    // a council that has not started has no time to show
                    <div
                        data-council-meta
                        title={row.meta}
                        className={cn("mt-[2px] line-clamp-3 text-[11px] leading-[14px]", tone.text)}
                    >
                        {row.meta}
                    </div>
                ) : (
                    <div className="mt-[2px] flex min-w-0 text-[11px] leading-[14px]">
                        <span data-council-meta className={cn("truncate", tone.text)}>
                            {row.meta}
                        </span>
                        <span data-council-age className="flex-none whitespace-nowrap text-muted">
                            &nbsp;· {formatAgeShort(now - row.lastAt)}
                        </span>
                    </div>
                )}
            </div>
        </button>
    );
    return (
        <div
            onContextMenu={onContextMenu}
            className={cn(
                // group/council: the seat picture's ring follows this row's hover fill, over the hover button too
                "group group/council relative flex items-center rounded-[6px] transition-colors duration-[140ms]",
                selected ? "bg-surface-selected" : "hover:bg-surface-hover"
            )}
        >
            {button}
            {hoverAct != null ? (
                <span
                    className={cn(
                        "flex flex-none items-center pr-[6px] opacity-0 transition-opacity duration-100 focus-within:opacity-100 group-hover:opacity-100",
                        // a row's age sits at the right edge: the button covers it on hover instead of holding its
                        // place, so the feature keeps the room when the row is not hovered
                        !queued && "absolute inset-y-0 right-0 rounded-r-[6px] bg-inherit pl-[6px]"
                    )}
                >
                    <button
                        type="button"
                        data-council-act={hoverAct.key}
                        title={hoverAct.title}
                        aria-label={`${hoverAct.label} ${row.feature}`}
                        onClick={hoverAct.run}
                        className={cn(
                            "flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-[4px] text-muted",
                            queued ? "hover:text-error" : "hover:text-secondary"
                        )}
                    >
                        <X size={12} aria-hidden />
                    </button>
                </span>
            ) : null}
        </div>
    );
}

// The queued row's tooltip card: the plan's file name over its folder, why it is blocked, the route, and its age.
function QueuedTooltipCard({ tip }: { tip: QueuedTooltip }) {
    const label = "w-[52px] flex-none text-muted";
    return (
        <div data-run-queue-tip className="flex max-w-[300px] flex-col gap-[6px] py-[3px]">
            <div className="min-w-0">
                <div className="break-all text-[12px] font-medium text-primary">{tip.name}</div>
                {tip.dir ? <div className="mt-[1px] break-all text-[10.5px] text-muted">{tip.dir}</div> : null}
            </div>
            {tip.blocked ? <div className="text-warning">{tip.blocked}</div> : null}
            <div className="flex flex-col gap-[2px]">
                <div className="flex gap-[8px]">
                    <span className={label}>Lead</span>
                    <span className="min-w-0 text-secondary">{tip.lead}</span>
                </div>
                <div className="flex gap-[8px]">
                    <span className={label}>Workers</span>
                    <span className="min-w-0 text-secondary">{tip.workers}</span>
                </div>
            </div>
            <div className="text-[10.5px] text-muted">{tip.age}</div>
        </div>
    );
}

// A plan queued to start (the run queue, runqueuestore.ts). It has no session or run yet, so a click selects nothing and
// shows nothing in the centre; the tooltip, to the row's right, carries the plan, its route and its age instead. Hover offers Start now and
// Remove, and the menu adds Run next (not on the head of the queue, which has nowhere to go). A blocked entry reads in the
// warning token, as a held land does.
function QueuedEntryRow({ model, row }: { model: AgentsViewModel; row: QueuedRow }) {
    const { entry } = row;
    const now = useAtomValue(model.nowAtom);
    const blocked = isBlockedEntry(entry);
    const meta = queuedMeta(row, now);
    const start = () => fireAndForget(() => startQueuedNow(entry));
    const onContextMenu = (e: React.MouseEvent) => {
        const items: ContextMenuItem[] = [
            { label: "Start now", icon: <Play size={15} />, click: start },
            ...(row.place === 1
                ? []
                : [
                      {
                          label: "Run next",
                          icon: <ChevronUp size={15} />,
                          click: () => fireAndForget(() => runQueuedNext(entry)),
                      },
                  ]),
            { type: "separator" },
            { label: "Remove", icon: <X size={15} />, danger: true, click: () => confirmRemoveQueued(entry) },
        ];
        ContextMenuModel.getInstance().showContextMenu(items, e);
    };
    const act =
        "flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-[4px] text-muted hover:text-primary";
    // the agent that queued it: its tab (`wsh runs start --queue`), or the brainstorm Approve queued it from
    const origin = entry.data?.origintabid || entry.brainstorm?.tab;
    // lit while the pointer is on that agent
    const lit = useRunLit(model, undefined, origin);
    return (
        <Tooltip
            content={<QueuedTooltipCard tip={queuedTooltip(entry, now)} />}
            placement="right"
            openDelay={400}
            hideOnClick
        >
            <div
                data-run-queue-row={entry.id}
                onContextMenu={onContextMenu}
                {...originHoverProps(model, undefined, origin)}
                className={cn(
                    "group relative flex items-center gap-[9px] rounded-[6px] px-[10px] py-[6px] transition-colors duration-[140ms] hover:bg-surface-hover",
                    lit && "isolate"
                )}
            >
                {lit ? <OriginLitWash /> : null}
                <Slot>
                    <Clock size={13} aria-hidden className={blocked ? LEAD_MARK_CLASS.warning : "text-muted"} />
                </Slot>
                <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-secondary">{entry.title}</div>
                    {/* a blocked reason can outrun the row: the tooltip card says all of it */}
                    <div
                        data-run-queue-meta
                        className={cn("truncate text-[11px]", blocked ? "text-warning" : "text-muted")}
                    >
                        {meta}
                    </div>
                </div>
                <span className="flex flex-none items-center gap-[2px] opacity-0 transition-opacity duration-100 focus-within:opacity-100 group-hover:opacity-100">
                    <button
                        type="button"
                        data-queue-act="start"
                        title="Start now"
                        aria-label={`Start ${entry.title} now`}
                        onClick={start}
                        className={act}
                    >
                        <Play size={12} aria-hidden />
                    </button>
                    <button
                        type="button"
                        data-queue-act="remove"
                        title="Remove from queue"
                        aria-label={`Remove ${entry.title} from the queue`}
                        onClick={() => confirmRemoveQueued(entry)}
                        className={cn(act, "hover:text-error")}
                    >
                        <X size={12} aria-hidden />
                    </button>
                </span>
            </div>
        </Tooltip>
    );
}

// What a board's row does. A click opens the board on the stage (openBoard): it shows alone, the chat it reads (its tie,
// from the loaded board list) among its bubbles. Its menu: Open, Close (dismissBoard: the row goes too). A board
// is no cell of a split and no drag source: an agent is dragged onto it, never the other way.
// the id a board row's name box goes by in `renamingRowAtom`, apart from every tab id and block id
function boardRenameId(b: TreeBoard): string {
    return `board:${b.boardProject}/${b.boardId}`;
}

// A board row's menu: Open, the chat it reads, Rename (in place, as Library → Boards renames), Copy name, Copy link (the
// address another board's shape links to), Open in Library; then
// Close, which only lets the row go, and Delete board…, which asks first and moves the board to ~/.arc/trash.
// The row's × on hover does what the menu's Close does.
function useBoardActions(model: AgentsViewModel, b: TreeBoard) {
    const ref = { project: b.boardProject, boardId: b.boardId };
    const key = `${b.boardProject}/${b.boardId}`;
    const onStage = useAtomValue(stageShownAtom(model)) === key;
    const show = () => openBoard(model, undefined, ref.project, ref.boardId);
    // the row goes too, until the board is drawn on again or opened; the board itself stays, in Library → Boards
    const close = () => dismissBoard(model, ref, b.activets);
    const onContextMenu = (e: React.MouseEvent) => {
        const items: ContextMenuItem[] = [{ label: "Open", icon: <PenTool size={15} />, click: show }];
        if (b.chatId !== "") {
            items.push({
                label: b.chat !== "" ? `Open chat · ${b.chat}` : "Open chat",
                icon: <MessagesSquare size={15} />,
                click: () => openTarget(model, { kind: "agent", tabId: b.chatId }),
            });
        }
        items.push({
            label: RENAME_BOARD_LABEL,
            icon: <Pencil size={15} />,
            click: () => globalStore.set(renamingRowAtom, boardRenameId(b)),
        });
        items.push({
            label: "Copy name",
            icon: <Copy size={15} />,
            click: () => void navigator.clipboard.writeText(b.name),
        });
        // the board's address: pasted as a shape's link (Ctrl+K in Edit) on another board, a press there opens this one
        items.push({
            label: "Copy link",
            icon: <Link2 size={15} />,
            click: () => void navigator.clipboard.writeText(boardLink(b.boardProject, b.boardId)),
        });
        items.push({
            label: "Open in Library",
            icon: <Library size={15} />,
            click: () => showLibraryBoard(model, ref.project, ref.boardId),
        });
        items.push({ type: "separator" });
        items.push({ label: "Close", icon: <X size={15} />, click: close });
        items.push({
            label: `${DELETE_BOARD_LABEL}…`,
            icon: <Trash2 size={15} />,
            danger: true,
            click: () => confirmDeleteBoard(model, ref, b.name),
        });
        ContextMenuModel.getInstance().showContextMenu(items, e);
    };
    return { show, close, onContextMenu, selected: onStage };
}

// A board, under its Boards divider (agentsidebarmodel.ts's "board" row): the board's name, and on a second line the
// agent that drew it (the chat it reads), or `<name> · closed` in the faint tone once that chat has closed; a board that
// never had a chat has one line. Its bubbles keep their own rows, each with ` › <board>` (WhereLabel). A click opens it
// on the stage; it reads as open while it is the board in front. No focus target: j/k and Ctrl+Tab step over it.
function BoardRow({ model, row }: { model: AgentsViewModel; row: Extract<ProjectTreeRow, { kind: "board" }> }) {
    const { show, close, onContextMenu, selected: open } = useBoardActions(model, row);
    const renaming = useAtomValue(renamingRowAtom) === boardRenameId(row);
    const drawnBy = boardChatLine(row);
    // lit while the pointer is on one of its bubbles' rows (bubbleHoverProps); only this row redraws when it changes
    const key = `${row.boardProject}/${row.boardId}`;
    const lit = useAtomValue(useMemo(() => atom((get) => get(hoveredBubbleBoardAtom) === key), [key])) && !open;
    // drawings the drawer added or changed that you have not seen: a count and a bold name, as an agent's unread turns
    const unread = useAtomValue(boardUnreadCountAtom(key));
    return (
        <div
            data-tree-board={row.boardId}
            data-tree-board-open={open ? "" : undefined}
            data-tree-board-lit={lit ? "" : undefined}
            role="button"
            tabIndex={-1}
            title={row.chat !== "" ? `${row.name} · reads ${row.chat}` : row.name}
            onClick={show}
            onContextMenu={onContextMenu}
            className={cn(
                "group/agentrow relative flex min-w-0 cursor-pointer flex-col rounded-[6px] px-[10px] py-[6px] transition-colors duration-[140ms]",
                open ? "bg-surface-selected" : "hover:bg-surface-hover",
                lit && "isolate"
            )}
        >
            {lit ? <OriginLitWash /> : null}
            {/* line 1, as an agent's: the glyph and the name */}
            <div className="flex min-w-0 items-center gap-[9px]">
                <Slot>
                    <PenTool size={12} aria-hidden className={open ? "text-secondary" : "text-muted"} />
                </Slot>
                {renaming ? (
                    // wavesrv refuses a blank name or one another board of the project has, in a toast; the row reloads
                    // with the new name on the board:update the rename sends
                    <BlockNameBox
                        id={boardRenameId(row)}
                        initial={row.name}
                        placeholder="Name this board"
                        ariaLabel="Board name"
                        attrs={{ "data-tree-board-rename": row.boardId }}
                        commit={(text) => {
                            const name = boardRenameTo(text, row.name);
                            if (name != null) {
                                void renameBoard(row.boardProject, row.boardId, name);
                            }
                        }}
                    />
                ) : (
                    <span className="flex min-w-0 flex-1">
                        <span
                            data-tree-board-name
                            className={cn(
                                "min-w-0 flex-1 truncate text-[12px]",
                                open ? "text-ink-hi" : unread > 0 ? "text-primary" : "text-secondary",
                                unread > 0 && "font-semibold"
                            )}
                        >
                            {row.name}
                        </span>
                        <RowCloseButton
                            data-tree-board-close={row.boardId}
                            title="Close: the board stays in Library → Boards"
                            name={row.name}
                            onClose={close}
                        />
                    </span>
                )}
                {unread > 0 ? <BoardUnreadBadge count={unread} attr="data-tree-board-unread" /> : null}
            </div>
            {/* line 2, as an agent's meta line: the agent that drew it, faint once its chat has closed */}
            {drawnBy !== "" ? (
                <div className={cn(CONVERSATION_META, "mt-[3px]")}>
                    <span
                        data-tree-board-by={row.chatId}
                        data-tree-board-closed={row.chatClosed ? "" : undefined}
                        className={cn("min-w-0 truncate", row.chatClosed && "text-ink-faint")}
                    >
                        {drawnBy}
                    </span>
                </div>
            ) : null}
        </div>
    );
}

// An agent arcterm held while the machine was busy (parkedstore.ts): a dashed outline and a pause mark set it apart
// from the agents above it (board A-row-outline of the pending-agent canvas). It has no tab yet, so it is no focus
// target; a click shows it in the centre (heldpane.tsx), where it is started or added to an initiative. Hover offers
// Start now and Remove; the menu adds Edit in New….
function ParkedRow({ model, parked }: { model: AgentsViewModel; parked: ParkedLaunch }) {
    const now = useAtomValue(model.nowAtom);
    const center = useAtomValue(centerModeAtom);
    const heldSel = useAtomValue(heldSelAtom);
    const selected = center === "held" && heldSel === parked.id;
    const title = parkedTitle(parked);
    const show = () => showHeld(model, parked.id);
    const start = () => fireAndForget(() => startHeld(model, parked));
    const remove = () => fireAndForget(() => removeParkedWithUndo(parked));
    const onContextMenu = (e: React.MouseEvent) => {
        const items: ContextMenuItem[] = [
            { label: "Start now", icon: <Play size={15} />, click: start },
            { label: "Edit in New…", icon: <Pencil size={15} />, click: () => openParked(model, parked) },
            { type: "separator" },
            { label: "Remove", icon: <X size={15} />, danger: true, click: remove },
        ];
        ContextMenuModel.getInstance().showContextMenu(items, e);
    };
    const act =
        "flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-[4px] text-muted hover:text-primary";
    return (
        <div
            data-parked-row={parked.id}
            data-parked-selected={selected ? "" : undefined}
            role="button"
            tabIndex={-1}
            onClick={show}
            onContextMenu={onContextMenu}
            className={cn(
                // the dashed outline takes the row's 1px off its padding, so its text lines up with the agents above
                "group relative flex cursor-pointer items-center gap-[9px] rounded-[6px] border border-dashed border-edge-strong px-[9px] py-[5px] transition-colors duration-[140ms]",
                selected ? "bg-surface-selected" : "hover:bg-surface-hover"
            )}
        >
            <Slot>
                <CirclePause size={14} aria-hidden className={selected ? "text-secondary" : "text-muted"} />
            </Slot>
            <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-secondary">{title}</div>
                <div className="flex gap-[6px] text-[11px] text-muted">
                    <span data-parked-meta className="min-w-0 flex-1 truncate">
                        {parkedMeta(parked)}
                    </span>
                    <span className="flex-none tabular-nums">{parkedAge(parked, now)}</span>
                </div>
            </div>
            {/* the buttons float over the row's right end on the hover's own (opaque) fill, faded in from the left, so
                the title and the image count read in full until the pointer comes */}
            <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center gap-[2px] rounded-r-[6px] bg-surface-hover pl-[2px] pr-[8px] opacity-0 transition-opacity duration-100 before:absolute before:inset-y-0 before:right-full before:w-[18px] before:bg-linear-to-r before:from-transparent before:to-surface-hover focus-within:pointer-events-auto focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
                <button
                    type="button"
                    data-parked-act="start"
                    title="Start now"
                    aria-label={`Start ${title} now`}
                    onClick={(e) => {
                        e.stopPropagation();
                        start();
                    }}
                    className={act}
                >
                    <Play size={12} aria-hidden />
                </button>
                <button
                    type="button"
                    data-parked-act="remove"
                    title="Remove"
                    aria-label={`Remove ${title}`}
                    onClick={(e) => {
                        e.stopPropagation();
                        remove();
                    }}
                    className={cn(act, "hover:text-error")}
                >
                    <X size={12} aria-hidden />
                </button>
            </span>
        </div>
    );
}

// A run the New dialog handed off while it starts (startingrunsstore.ts). It has no run or session yet, so a click
// selects nothing; it goes when the run exists, and the run's lead takes its place. Hover offers Cancel while it
// starts, and Try again and Dismiss once it failed; the menu holds the same.
function StartingRunRow({ model, row }: { model: AgentsViewModel; row: StartingRun }) {
    const now = useAtomValue(model.nowAtom);
    const failed = row.state === "failed";
    const meta = startingMeta(row, now);
    const onContextMenu = (e: React.MouseEvent) => {
        const items: ContextMenuItem[] = failed
            ? [
                  { label: "Try again", icon: <RotateCcw size={15} />, click: () => retryStartingRun(row.id) },
                  { label: "Dismiss", icon: <X size={15} />, click: () => dismissStartingRun(row.id) },
              ]
            : row.state === "starting"
              ? [{ label: "Cancel", icon: <X size={15} />, danger: true, click: () => cancelStartingRun(row.id) }]
              : [];
        if (items.length > 0) {
            ContextMenuModel.getInstance().showContextMenu(items, e);
        }
    };
    const act =
        "flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-[4px] text-muted hover:text-primary";
    return (
        <div
            data-starting-run-row={row.id}
            data-starting-state={row.state}
            title={failed ? `${row.title}\n${meta}` : row.title}
            onContextMenu={onContextMenu}
            className="group relative flex items-center gap-[9px] rounded-[6px] px-[10px] py-[6px] transition-colors duration-[140ms] hover:bg-surface-hover"
        >
            <Slot>
                {failed ? (
                    <X size={13} aria-hidden className="text-error" />
                ) : (
                    <Loader2 size={13} aria-hidden className="animate-spin text-muted motion-reduce:animate-none" />
                )}
            </Slot>
            <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-secondary">{row.title}</div>
                <div data-starting-meta className={cn("truncate text-[11px]", failed ? "text-error" : "text-muted")}>
                    {meta}
                </div>
            </div>
            <span className="flex flex-none items-center gap-[2px] opacity-0 transition-opacity duration-100 focus-within:opacity-100 group-hover:opacity-100">
                {failed ? (
                    <>
                        <button
                            type="button"
                            data-starting-act="retry"
                            title="Try again"
                            aria-label={`Try starting ${row.title} again`}
                            onClick={() => retryStartingRun(row.id)}
                            className={act}
                        >
                            <RotateCcw size={12} aria-hidden />
                        </button>
                        <button
                            type="button"
                            data-starting-act="dismiss"
                            title="Dismiss"
                            aria-label={`Dismiss ${row.title}`}
                            onClick={() => dismissStartingRun(row.id)}
                            className={act}
                        >
                            <X size={12} aria-hidden />
                        </button>
                    </>
                ) : row.state === "starting" ? (
                    <button
                        type="button"
                        data-starting-act="cancel"
                        title="Cancel"
                        aria-label={`Cancel starting ${row.title}`}
                        onClick={() => cancelStartingRun(row.id)}
                        className={cn(act, "hover:text-error")}
                    >
                        <X size={12} aria-hidden />
                    </button>
                ) : null}
            </span>
        </div>
    );
}

type OffscreenWaits = { above: string[]; below: string[] };
const NO_OFFSCREEN: OffscreenWaits = { above: [], below: [] };

function sameOffscreen(a: OffscreenWaits, b: OffscreenWaits): boolean {
    const same = (x: string[], y: string[]) => x.length === y.length && x.every((id, i) => id === y[i]);
    return same(a.above, b.above) && same(a.below, b.below);
}

// The rail's "asking" jump (askingjump.ts): while an agent that waits on you sits below what the scrolling list shows,
// a pill at its bottom edge says how many ("↓ 1 asking"), and one at its top edge for those above; a click scrolls the
// nearest one's row to the middle and opens it. The agent open is never counted: you are on it. The rows are measured
// on a scroll, on a resize of the list or its rows (a fold moving them) and when the agents that wait change
// (`waitKey`), at most once a frame. The pinned block stands outside the scroller, so its rows are always in view.
function AskingJump({
    model,
    scrollRef,
    rowsRef,
    waitKey,
}: {
    model: AgentsViewModel;
    scrollRef: React.RefObject<HTMLDivElement>;
    rowsRef: React.RefObject<HTMLDivElement>;
    waitKey: string;
}) {
    const focusId = useAtomValue(model.focusIdAtom);
    const reduceMotion = useReducedMotion() === true;
    const [off, setOff] = useState<OffscreenWaits>(NO_OFFSCREEN);
    useLayoutEffect(() => {
        const scroller = scrollRef.current;
        if (scroller == null || waitKey === "") {
            setOff(NO_OFFSCREEN);
            return;
        }
        let frame = 0;
        const measure = () => {
            frame = 0;
            const view = scroller.getBoundingClientRect();
            const rects: WaitRect[] = [];
            for (const el of scroller.querySelectorAll<HTMLElement>("[data-agent-waits]")) {
                const id = el.dataset.agentWaits;
                const r = el.getBoundingClientRect();
                // a row shut under a fold has no height: nothing to scroll to
                if (id && id !== focusId && r.height > 0) {
                    rects.push({ id, top: r.top, bottom: r.bottom });
                }
            }
            const next = offscreenWaits(rects, view.top, view.bottom);
            setOff((cur) => (sameOffscreen(cur, next) ? cur : next));
        };
        const soon = () => {
            if (frame === 0) {
                frame = requestAnimationFrame(measure);
            }
        };
        measure();
        scroller.addEventListener("scroll", soon, { passive: true });
        const resized = new ResizeObserver(soon);
        resized.observe(scroller);
        if (rowsRef.current != null) {
            resized.observe(rowsRef.current);
        }
        return () => {
            scroller.removeEventListener("scroll", soon);
            resized.disconnect();
            if (frame !== 0) {
                cancelAnimationFrame(frame);
            }
        };
    }, [waitKey, focusId]);

    const jump = (id: string) => {
        const scroller = scrollRef.current;
        const row = scroller?.querySelector<HTMLElement>(`[data-agent-waits="${CSS.escape(id)}"]`);
        if (scroller == null || row == null) {
            return;
        }
        const view = scroller.getBoundingClientRect();
        const r = row.getBoundingClientRect();
        const top = scroller.scrollTop + (r.top - view.top) - (view.height - r.height) / 2;
        scroller.scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" });
        selectAgentRow(model, id, true);
    };

    const pill = (side: "above" | "below") => {
        const ids = off[side];
        const Arrow = side === "above" ? ArrowUp : ArrowDown;
        const label = jumpLabel(ids.length);
        return (
            // the wrapper carries the centring, so the pop's scale is the button's alone
            <div
                className={cn(
                    "pointer-events-none absolute left-1/2 z-10 -translate-x-1/2",
                    side === "above" ? "top-[8px]" : "bottom-[10px]"
                )}
            >
                <AnimatePresence initial={false}>
                    {ids.length > 0 ? (
                        <motion.button
                            key={side}
                            type="button"
                            data-asking-jump={side}
                            variants={springPop}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                            style={{ transformOrigin: side === "above" ? "top" : "bottom" }}
                            onClick={() => jump(ids[0])}
                            title={`Show the agent asking you ${side === "above" ? "above" : "below"}`}
                            aria-label={`${label} ${side}: show the nearest`}
                            className="pointer-events-auto flex h-[24px] cursor-pointer items-center gap-[5px] whitespace-nowrap rounded-full border border-warning/45 bg-surface-raised pl-[8px] pr-[10px] text-[11px] font-semibold text-warning shadow-popover-sm hover:border-warning focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                            <Arrow size={12} strokeWidth={2.2} aria-hidden />
                            {label}
                        </motion.button>
                    ) : null}
                </AnimatePresence>
            </div>
        );
    };
    return (
        <>
            {pill("above")}
            {pill("below")}
        </>
    );
}

// Under Active while the app bar narrows the sidebar to a project: how many live agents the filter hides, and how many
// of them are asking, so one waiting in another project is not lost. A click widens the sidebar to every project.
function ElsewhereRow({ model, agents, asking }: { model: AgentsViewModel; agents: number; asking: number }) {
    return (
        <button
            type="button"
            data-agent-elsewhere
            title="Show every project"
            onClick={() => globalStore.set(model.projectFilterAtom, ALL_PROJECTS)}
            className="flex w-full cursor-pointer items-center gap-[6px] rounded-[6px] px-[10px] py-[5px] text-left text-[11.5px] tabular-nums text-ink-mid transition-colors duration-[140ms] hover:bg-surface-hover hover:text-secondary"
        >
            <span data-spot="tree" className="min-w-0 truncate">
                {agents} in other {agents === 1 ? "project" : "projects"}
            </span>
            {asking > 0 ? (
                <span data-elsewhere-asking className="whitespace-nowrap font-semibold text-warning">
                    · {asking} asking
                </span>
            ) : null}
            <ArrowUpRight data-spot="tree" size={11} aria-hidden className="ml-auto flex-none" />
        </button>
    );
}

// memo: a surface switch re-renders AgentSurface in the same commit that flips it to display:none, and a
// render there has motion measure every layout="position" row at (0,0) and start sliding it there, so
// returning within the ~400ms tween shows the whole list shrinking back into place.
// What a drop in each gap of the list does, by the gap's id (data-drop-gap), and whether it is taken. A gap registers
// here while it is drawn; the list's drop zone (gapDropZone) picks the gap nearest the pointer and runs its drop.
const gapDrops = new Map<string, { ok: boolean; drop: () => void }>();

// Registers a gap's drop and says whether its line is lit: the drop zone has picked it and it takes the drop.
function useGapDrop(id: string, ok: boolean, drop: () => void): boolean {
    const entry = { ok, drop };
    useLayoutEffect(() => {
        gapDrops.set(id, entry);
        return () => {
            if (gapDrops.get(id) === entry) {
                gapDrops.delete(id);
            }
        };
    });
    return useAtomValue(activeGapAtom) === id && ok;
}

// A gap is 6px of the row wrapper's edge that takes no pointer: the drop zone hit-tests by height, so it is only where
// the line is drawn. `end` is the gap after the list's last row, which hangs off that row's bottom edge.
const gapClass = (end?: boolean) =>
    cn("pointer-events-none absolute inset-x-0 z-10 h-[6px]", end ? "bottom-[-3px]" : "top-[-3px]");
// `level`: how many blocks deep the gap sits (a gap among a parent's child blocks), which steps the line in as the rows of
// those blocks are
const GapLine = ({ level = 0 }: { level?: number }) => (
    <div
        className="absolute inset-x-[8px] top-[2px] h-[2px] bg-accent"
        style={level > 0 ? { marginLeft: LEVEL_PX * level } : undefined}
    />
);

// The gap a list drag over a part of the list means: the one whose line is nearest the pointer (treeorder.ts
// nearestGap), so the whole height of every row takes the drop, the rows under an item (its workers, its terminal)
// included, and not only the thin lines between the items. A gap shut under a folded block, or scrolled out of this
// part, is not counted. A drag event aimed at a gap itself (the CDP scenarios fire them there) means that gap.
function gapUnder(e: React.DragEvent<HTMLElement>): string | null {
    const zone = e.currentTarget;
    const hit = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-drop-gap]") : null;
    if (hit != null && zone.contains(hit)) {
        return hit.dataset.dropGap ?? null;
    }
    const box = zone.getBoundingClientRect();
    const gaps: { id: string; y: number }[] = [];
    zone.querySelectorAll<HTMLElement>("[data-drop-gap]").forEach((el) => {
        if (el.checkVisibility?.({ checkVisibilityCSS: true }) === false) {
            return;
        }
        const r = el.getBoundingClientRect();
        const y = r.top + r.height / 2;
        if (y >= box.top - r.height && y <= box.bottom + r.height) {
            gaps.push({ id: el.dataset.dropGap ?? "", y });
        }
    });
    return nearestGap(gaps, e.clientY)?.id ?? null;
}

// The drop zone of a part of the list (the pinned block, the scrolling rows). Over it a list drag lights the line of the
// gap it means; when that gap refuses the item (canDrop), nothing lights and the drop is left unprevented, so the cursor
// says no. The line appears and goes at once, with no fade.
const gapDropZone: Pick<React.HTMLAttributes<HTMLDivElement>, "onDragOver" | "onDragLeave" | "onDrop"> = {
    onDragOver: (e) => {
        if (!isTreeItemDrag(e.dataTransfer?.types)) {
            return;
        }
        const id = gapUnder(e);
        if (globalStore.get(activeGapAtom) !== id) {
            globalStore.set(activeGapAtom, id);
        }
        if (id == null || gapDrops.get(id)?.ok !== true) {
            return;
        }
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
    },
    onDragLeave: (e) => {
        // dragleave fires at every row the pointer crosses inside the zone too: only leaving the zone's box puts the line out
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX <= r.left || e.clientX >= r.right || e.clientY <= r.top || e.clientY >= r.bottom) {
            globalStore.set(activeGapAtom, null);
        }
    },
    onDrop: (e) => {
        if (!isTreeItemDrag(e.dataTransfer?.types)) {
            return;
        }
        const id = gapUnder(e);
        globalStore.set(activeGapAtom, null);
        const target = id != null ? gapDrops.get(id) : undefined;
        if (target == null || !target.ok) {
            return;
        }
        e.preventDefault();
        target.drop();
    },
};

// A place between two rows of the list where a dragged item may land (treeorder.ts dropTarget). It exists only while an
// item is dragged: a 2px accent line shows when the drop zone picks it and the drop would be taken.
//
// Under By work `drop` is the gap against the blocks (agentblocks.ts blockDropTarget), and railblocks.ts's itemDropPlan
// says what the drop does with them: an agent lands inside a block's rows only, and one dropped into another block is
// filed there by hand (moveToBlock, stamped "hand", so no grouping turn files it again) as it takes its place in the order.
function TreeGap({
    id,
    gap,
    drag,
    mode,
    drop,
    end,
}: {
    id: string;
    gap: DropGap;
    drag: TreeItemDrag;
    mode: TreeMode;
    drop?: BlockDrop;
    end?: boolean;
}) {
    const plan = itemDropPlan(drag, gap, mode, drop);
    const on = useGapDrop(id, plan.ok, () => {
        // one write per drop: moveToBlock reads the places whole, so a second in the same tick would clobber it
        if (plan.into != null && drag.session != null) {
            void moveToBlock(drag.session, plan.into);
        }
        globalStore.set(treeOrderAtom, applyDrop(globalStore.get(treeOrderAtom), drag, gap));
    });
    return (
        <div
            data-drop-gap={id}
            data-tree-gap={gap.before ?? "end"}
            data-tree-gap-on={on ? "" : undefined}
            className={gapClass(end)}
        >
            {on ? <GapLine /> : null}
        </div>
    );
}

// A place where a dragged block divider may land (agentblocks.ts blockDropTarget): right above a block's divider, or at the
// end of a level's blocks. `before` is the key of the block it would go right before, null for the end of its level, and
// `parent` the level the gap belongs to: the block whose child blocks it lies among, null for the top level. `ok` is
// whether the dragged block may land there (canPlaceBlock): a gap among another block's children, or inside the dragged
// block, is drawn but refuses, so it lights no line and the cursor says no. The same edge and accent line as TreeGap; a
// drop files the block at that level and place (placeBlockAt: it marks the block placed by hand only when its level
// changes) and leaves the agents inside it as they were.
function BlockGap({
    id,
    before,
    parent,
    level,
    ok,
    dragged,
    shown,
    end,
}: {
    id: string;
    before: string | null;
    parent: string | null;
    level: number;
    ok: boolean;
    dragged: string;
    shown: readonly string[]; // the block keys as drawn, which seed the order when the person never stored one
    end?: boolean;
}) {
    const on = useGapDrop(id, ok, () => void placeBlockAt(dragged, parent, before, shown));
    return (
        <div
            data-drop-gap={id}
            data-block-gap={before ?? "end"}
            data-block-gap-parent={parent ?? ""}
            data-block-gap-on={on ? "" : undefined}
            data-block-gap-refused={ok ? undefined : ""}
            className={gapClass(end)}
        >
            {on ? <GapLine level={level} /> : null}
        </div>
    );
}

// The middle of a block's divider while a block divider is dragged: a drop there moves the dragged block into this one, as
// Move into… does (railblocks.ts canMoveInto). It registers as one more gap of the list, its line the divider's middle, so
// the drop zone's nearest-gap pick gives it the middle half of the divider and leaves the edges to the gaps above and
// below, which still reorder. Lit, it rings the whole divider with the accent, as a folder of the file tree does under a
// drop, at once and with no fade, as a gap's line. The dragged block itself, a block inside it, the block it sits in now,
// Other and Boards are drawn but refuse, so the cursor says no over their middle.
function BlockInto({ id, target, ok, drop }: { id: string; target: string; ok: boolean; drop: () => void }) {
    const on = useGapDrop(id, ok, drop);
    return (
        <div
            data-drop-gap={id}
            data-block-into={target}
            data-block-into-on={on ? "" : undefined}
            data-block-into-refused={ok ? undefined : ""}
            className={cn(
                "pointer-events-none absolute inset-0 z-10 rounded-[6px]",
                on && "bg-accent/15 ring-1 ring-inset ring-accent"
            )}
        />
    );
}

// By work's nested blocks (spec D10): a row `level` blocks deep is drawn `level` steps in, LEVEL_PX each beyond the folder's
// own indent `base`, and a 1px guide per step runs down its wrapper through the chevron column of the block at that step
// (the divider's 10px padding and the middle of its 10px chevron), as a nested agent's own guides do (Guides). A row at
// level 0 is drawn as it always was.
const BLOCK_GUIDE_PX = 15;

function blockLevelPad(level: number, base: number): React.CSSProperties | undefined {
    return level > 0 ? { paddingLeft: base + LEVEL_PX * level } : undefined;
}

function BlockGuides({ level, base }: { level: number; base: number }) {
    return (
        <>
            {Array.from({ length: level }, (_, i) => (
                <span
                    key={i}
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 w-px bg-edge-strong"
                    style={{ left: base + BLOCK_GUIDE_PX + LEVEL_PX * i }}
                />
            ))}
        </>
    );
}

export type DividerBlock = NonNullable<Extract<ProjectTreeRow, { kind: "divider" }>["block"]>;

// The initiatives the Brief last loaded (briefingstore.ts), which By work's blocks take their titles from. The selection
// keeps the array across the briefing's loading flag, so the tree is drawn again only when the summaries move.
const effortSummariesAtom = selectAtom(briefingStateAtom, (s) => s.snapshot?.state.efforts);

// What the links' prune (syncBlockLinks) reads, as strings so the tree redraws for it only when a block could change:
// the roster, one line per agent with the two things that decide its block (its session and its initiative:
// agentblocks.ts blockKeyOf); and the oids of the initiatives the Brief last loaded, sorted, one per line, or null while
// the Brief has not loaded them in full (sources.efforts), when no initiative's link may be pruned. As the server gave
// them: a link is not given up for an archive it may still refuse.
const blockRosterKeyAtom = atom((get) =>
    get(devRosterAtom)
        .map((a) => `${laterKey(a.transcriptPath) ?? ""}\t${a.effortId ?? ""}`)
        .join("\n")
);
const blockEffortsKeyAtom = atom((get): string | null => {
    const state = get(fetchedBriefingStateAtom).snapshot?.state;
    return state?.sources?.efforts === true ? [...effortTitleMap(state.efforts).keys()].sort().join("\n") : null;
});

// The mark of a block the model made: eight short rays, as the board draws it.
function SparkMark() {
    return (
        <svg
            width="10"
            height="10"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
            data-block-icon="model"
            className="flex-none text-ink-faint"
        >
            <path d="M12 3v3" />
            <path d="M12 18v3" />
            <path d="m5.6 5.6 2.1 2.1" />
            <path d="m16.3 16.3 2.1 2.1" />
            <path d="M3 12h3" />
            <path d="M18 12h3" />
            <path d="m5.6 18.4 2.1-2.1" />
            <path d="m16.3 7.7 2.1-2.1" />
        </svg>
    );
}

// Where a block came from, as a 10px mark: the initiative's diamond, the model's rays, the hand of a block the person
// made by hand (an agent they moved into it), the board glyph for Boards, none for Other. There is no folder mark: By
// work never cuts by project.
function BlockMark({ source }: { source: DividerBlock["source"] }) {
    switch (source) {
        case "effort":
            return (
                <Diamond
                    size={10}
                    strokeWidth={2}
                    aria-hidden
                    data-block-icon="effort"
                    className="flex-none text-ink-faint"
                />
            );
        case "model":
            return <SparkMark />;
        case "hand":
            return (
                <Hand
                    size={10}
                    strokeWidth={2}
                    aria-hidden
                    data-block-icon="hand"
                    className="flex-none text-ink-faint"
                />
            );
        case "boards":
            return (
                <LayoutDashboard
                    size={10}
                    strokeWidth={2}
                    aria-hidden
                    data-block-icon="boards"
                    className="flex-none text-ink-faint"
                />
            );
        case "machine":
            return (
                <Monitor
                    size={13}
                    strokeWidth={2}
                    aria-hidden
                    data-block-icon="machine"
                    className="flex-none text-secondary"
                />
            );
        default:
            return null;
    }
}

// The inline editor of a block's name, shared by a label block's rename (in place of the label, from the divider's menu) and
// the row of a new block ("New block…" on an agent's menu). Enter and blur commit the text, Escape cancels; what a text
// means is `commit`'s (an emptied or unchanged name changes nothing). It goes by `renamingRowAtom` as a row's rename box
// does, under `id`, so the Escape binding yields to it and starting another rename closes it.
function BlockNameBox({
    id,
    initial,
    placeholder,
    ariaLabel,
    attrs,
    commit,
}: {
    id: string;
    initial: string;
    placeholder: string;
    ariaLabel: string;
    attrs: Record<`data-${string}`, string>;
    commit: (text: string) => void;
}) {
    const [draft, setDraft] = useState(initial);
    const settled = useRef(false);
    const end = () => {
        if (globalStore.get(renamingRowAtom) === id) {
            globalStore.set(renamingRowAtom, null);
        }
    };
    const finish = (save: boolean) => {
        if (settled.current) {
            return;
        }
        settled.current = true;
        end();
        if (save) {
            commit(draft);
        }
    };
    // the block can vanish under an open box (its agents closed): an unmounting input fires no blur
    useEffect(() => end, [id]);
    return (
        <input
            autoFocus
            {...attrs}
            onFocus={(e) => e.currentTarget.select()}
            value={draft}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    finish(true);
                }
                if (e.key === "Escape") {
                    e.preventDefault();
                    finish(false);
                }
            }}
            onBlur={() => finish(true)}
            placeholder={placeholder}
            aria-label={ariaLabel}
            className="min-w-0 flex-1 select-text rounded-[4px] border border-accent bg-surface px-[4px] text-[11px] font-medium text-primary focus:outline-none"
        />
    );
}

// A label block's name box, in place of the label while it is renamed from the divider's menu.
function BlockRenameBox({ blockKey, initial }: { blockKey: string; initial: string }) {
    return (
        <BlockNameBox
            id={blockRenameId(blockKey)}
            initial={initial}
            placeholder="Name this block"
            ariaLabel="Block name"
            attrs={{ "data-block-rename": blockKey }}
            commit={(text) => {
                const to = renamedBlockKey(blockKey, text);
                if (to != null) {
                    void renameBlockLabels(blockKey, to);
                }
            }}
        />
    );
}

// The row "New block…" opens right above the agent's own: shaped like a divider (the hand mark, the name box, a short rule)
// but no block yet, so no count and no divider key. Enter or blur with text files the agent in a block of that name, set
// in the block order right before the one the agent left (moveToNewBlock); Escape or an empty box closes it. It opens and
// folds as a part stacked under a row does (springFoldHeight, as GroupingOffRow), so the rows below make room as it grows
// instead of sliding down from under the agent's row, and it shows at once under reduced motion.
function NewBlockRow({ at }: { at: NewBlockAt }) {
    const motionProps = usePartMotion(springFoldHeight);
    return (
        <motion.div {...motionProps}>
            <div data-new-block-row={at.agentId} className="flex items-center gap-[6px] px-[10px] pb-[3px] pt-[8px]">
                <BlockMark source="hand" />
                <BlockNameBox
                    id={newBlockId(at.agentId)}
                    initial=""
                    placeholder="Name the new block"
                    ariaLabel="New block name"
                    attrs={{ "data-new-block-name": at.agentId }}
                    commit={(text) => void moveToNewBlock(at.sessionId, text, { from: at.from, shown: at.shown })}
                />
                <span aria-hidden className="h-px w-[14px] flex-none bg-border" />
            </div>
        </motion.div>
    );
}

// A block's divider in By work (flatlist.ts's `divider` row that carries a `block`): a thin row, not an agent row. A 10px
// mark for where the block came from, the label at 11px in medium `secondary`, the count in `ink-faint`, then a 1px rule to
// the right edge: no caps, no background, no box, one step of tone and a rule. Every block drags, Other and Boards too,
// which reorders the blocks (and, dropped in a gap among the blocks of another level, moves a nested block out); a work
// block dropped on the middle of another work block's divider (`into`, BlockInto) moves into it, as the right-click menu's
// Move into… does: a label block's menu also renames it or merges it into another block.
// `depth` is how many blocks deep the divider is drawn (0 at the top level); the row's wrapper steps it in.
// A press on the chevron, the mark or the label folds the block (its rows go, the divider stays) or opens it again; every
// block starts open. A folded block keeps the agent open and the ones asking drawn under its divider. A Boards divider
// (By work's and No grouping's Boards block, a folder's in By project) is drawn by the same component, with no menu (it drags
// only in By work),
// and goes by `data-boards-divider` instead of `data-block-divider`, which names a work block; folded, it keeps the board
// on the stage and the unread ones drawn.
// A folded block carries no unread count: a fold keeps every agent with a turn you have not read drawn under it, with its
// own count on its row (railblocks.ts agentsKept).
export function BlockDivider({
    block,
    renaming,
    onToggle,
    onMenu,
    drag,
    depth = 0,
    note,
    trailing,
    labelTitle,
    labelTail,
    into,
    spot,
}: {
    block: DividerBlock;
    renaming: boolean;
    onToggle: () => void;
    onMenu?: (e: React.MouseEvent) => void;
    drag?: { start: (e: React.DragEvent) => void; end: () => void };
    // the drop on this divider's middle while a block divider is dragged (BlockInto), laid over the whole divider
    into?: React.ReactNode;
    depth?: number;
    // what a folded divider says after its count in place of "N asleep" (another machine that did not answer: "offline")
    note?: string;
    // drawn after the rule (another machine's refresh)
    trailing?: React.ReactNode;
    // the label's tooltip when the label is shortened (another machine's full name)
    labelTitle?: string;
    // drawn right after the label, before the count (another machine's project picker, the second step of its path)
    labelTail?: React.ReactNode;
    // fades on its own (Chat spotlight): another machine's divider, which is in no row of the list
    spot?: SpotRegion;
}) {
    const open = block.folded !== true;
    const asleep = block.asleep ?? 0;
    const paused = block.paused ?? 0;
    // another machine stands a level above the folders: a line across the whole rail (out over the scroller's 8px
    // padding), a larger name, and no rule after it, since that rule is what a folder's row looks like
    const machine = block.source === "machine";
    const identity = {
        [block.source === "boards"
            ? "data-boards-divider"
            : block.source === "machine"
              ? "data-peer-divider"
              : "data-block-divider"]: block.key,
    };
    return (
        <div
            {...identity}
            data-spot={spot}
            data-block-source={block.source}
            data-block-depth={depth}
            data-block-count={block.count}
            data-block-folded={open ? undefined : ""}
            draggable={drag != null && !renaming ? true : undefined}
            onDragStart={drag?.start}
            onDragEnd={drag?.end}
            onContextMenu={onMenu}
            // a label block takes the keyboard focus, so Shift+F10 (or the menu key) raises its menu without the pointer
            tabIndex={onMenu != null ? 0 : undefined}
            className={cn(
                "relative flex items-center gap-[6px]",
                machine
                    ? "-mx-[8px] mt-[14px] border-t border-edge-strong px-[18px] pb-[3px] pt-[9px]"
                    : "px-[10px] pb-[3px] pt-[8px]",
                onMenu != null && "rounded-[6px] outline-none focus-visible:bg-surface-hover"
            )}
        >
            <button
                type="button"
                data-block-toggle={block.key}
                aria-label={open ? `Collapse ${block.label}` : `Expand ${block.label}`}
                aria-expanded={open}
                onClick={onToggle}
                className="group/blockfold -m-[2px] flex min-w-0 cursor-pointer items-center gap-[6px] rounded-[4px] p-[2px] text-ink-faint outline-none hover:text-secondary focus-visible:ring-1 focus-visible:ring-accent"
            >
                <ChevronRight
                    size={10}
                    strokeWidth={2}
                    aria-hidden
                    className={cn(
                        "flex-none transition-transform duration-[140ms] motion-reduce:transition-none",
                        open && "rotate-90"
                    )}
                />
                <BlockMark source={block.source} />
                {renaming ? null : (
                    <span
                        data-block-label
                        title={labelTitle ?? block.label}
                        className={cn(
                            "min-w-0 truncate",
                            machine
                                ? "text-[13px] font-semibold text-primary"
                                : "text-[11px] font-medium text-secondary"
                        )}
                    >
                        {block.label}
                    </span>
                )}
            </button>
            {renaming ? <BlockRenameBox blockKey={block.key} initial={block.label} /> : null}
            {labelTail}
            {block.count >= 0 ? (
                <span data-block-count-text className="flex-none text-[11px] tabular-nums text-ink-faint">
                    {block.count}
                </span>
            ) : null}
            <AnimatePresence initial={false}>
                {!open && note ? (
                    <motion.span
                        key="note"
                        data-block-note
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1, transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid } }}
                        exit={{ opacity: 0, transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid } }}
                        className="min-w-0 truncate text-[11px] text-ink-faint"
                    >
                        {note}
                    </motion.span>
                ) : null}
            </AnimatePresence>
            <AnimatePresence initial={false}>
                {!open && asleep > 0 ? (
                    <motion.span
                        key="asleep"
                        data-block-asleep={asleep}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1, transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid } }}
                        exit={{ opacity: 0, transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid } }}
                        className="flex-none text-[11px] text-ink-faint"
                    >
                        {asleep} asleep
                    </motion.span>
                ) : null}
            </AnimatePresence>
            <AnimatePresence initial={false}>
                {!open && paused > 0 ? (
                    <motion.span
                        key="paused"
                        data-block-paused={paused}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1, transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid } }}
                        exit={{ opacity: 0, transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid } }}
                        className="flex-none text-[11px] text-ink-faint"
                    >
                        {paused} paused
                    </motion.span>
                ) : null}
            </AnimatePresence>
            {machine ? (
                <span aria-hidden className="min-w-[8px] flex-1" />
            ) : (
                <span aria-hidden data-block-rule className="h-px min-w-[8px] flex-1 bg-border" />
            )}
            {trailing}
            {into}
        </div>
    );
}

// The line under the Other divider while the grouping turn cannot run for want of a Background AI key (the server said
// "nokey"): the feature says it is off instead of failing silently, and a press opens Settings → Background AI.
// It opens and folds as a part stacked under a row does (springFoldHeight), and shows at once under reduced motion.
function GroupingOffRow({ model }: { model: AgentsViewModel }) {
    const motionProps = usePartMotion(springFoldHeight);
    return (
        <motion.div {...motionProps}>
            <button
                type="button"
                data-grouping-off
                title="Open Settings → Background AI"
                onClick={() => openSettingsSection(model, "headless")}
                className="flex w-full cursor-pointer items-center gap-[6px] rounded-[6px] px-[10px] py-[3px] text-left text-[11px] text-ink-faint transition-colors duration-[140ms] hover:bg-surface-hover hover:text-secondary"
            >
                <span className="min-w-0 truncate">Grouping is off: it needs a Background AI key</span>
                <ArrowUpRight size={10} aria-hidden className="ml-auto flex-none" />
            </button>
        </motion.div>
    );
}

// The head of the pinned block (By work and No grouping): the pin, its name and how many of the cap of PIN_CAP are used. It stays at
// the block's top while the rows below it scroll inside the block's third of the rail; over the cap it reads `8 / 5`.
// Select mode's bar at the tree's top: how many rows are picked, what they can do together (each button says in its
// tooltip what it waits for while it cannot act yet), and Done, which Escape presses too.
function SelectBar({
    count,
    canDiscuss,
    canPair,
    canClose,
    onDiscuss,
    onPair,
    onClose,
    onDone,
}: {
    count: number;
    canDiscuss: boolean;
    canPair: boolean;
    canClose: boolean;
    onDiscuss: () => void;
    onPair: () => void;
    onClose: () => void;
    onDone: () => void;
}) {
    const icon =
        "flex size-[26px] cursor-pointer items-center justify-center rounded-[6px] hover:bg-surface-hover disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent";
    return (
        <div
            role="toolbar"
            aria-label="Selected agents"
            data-agent-select-bar
            data-spot="tree"
            className="flex h-[38px] items-center gap-[2px] border-b border-border bg-surface-raised pl-[18px] pr-[8px]"
        >
            <span
                data-agent-select-count
                className="min-w-0 flex-1 truncate text-[12px] font-medium tabular-nums text-primary"
            >
                {selectBarLabel(count)}
            </span>
            <button
                type="button"
                data-agent-select-action="discuss"
                aria-label="Discuss together"
                title={canDiscuss ? "Discuss together" : "Discuss together: pick two or more Claude or pi agents"}
                disabled={!canDiscuss}
                onClick={onDiscuss}
                className={cn(icon, "text-secondary")}
            >
                <MessagesSquare size={14} strokeWidth={1.8} aria-hidden />
            </button>
            <button
                type="button"
                data-agent-select-action="pair"
                aria-label="Pair: worker + judge"
                title={canPair ? "Pair: worker + judge" : "Pair: pick exactly two Claude or pi agents in no pair"}
                disabled={!canPair}
                onClick={onPair}
                className={cn(icon, "text-secondary")}
            >
                <Scale size={14} strokeWidth={1.8} aria-hidden />
            </button>
            <button
                type="button"
                data-agent-select-action="close"
                aria-label="Close the selected agents"
                title={canClose ? "Close the selected agents (asks first)" : "Close: pick an agent"}
                disabled={!canClose}
                onClick={onClose}
                className={cn(icon, "text-error")}
            >
                <X size={14} strokeWidth={1.8} aria-hidden />
            </button>
            <span aria-hidden className="mx-[4px] h-[14px] w-px bg-edge-strong" />
            <button
                type="button"
                data-agent-select-done
                title={`Done (${formatChordString("Escape")})`}
                onClick={onDone}
                className="h-[24px] cursor-pointer rounded-[6px] px-[8px] text-[12px] text-secondary hover:bg-surface-hover hover:text-primary"
            >
                Done
            </button>
        </div>
    );
}

function PinnedHeader({ count }: { count: number }) {
    return (
        <div
            data-agent-pinned-header
            className="sticky top-0 z-10 flex items-center gap-[6px] bg-surface-raised px-[10px] pb-[2px] pt-[2px]"
        >
            {/* its parts fade, not the bar: the rows scroll under its ground */}
            <Pin data-spot="tree" size={10} aria-hidden className="flex-none text-ink-faint" />
            <span data-spot="tree" className="text-[11px] font-medium text-secondary">
                Pinned
            </span>
            <span
                data-agent-pinned-count
                data-spot="tree"
                className="ml-auto flex-none text-[11px] tabular-nums text-ink-faint"
            >
                {count} / {PIN_CAP}
            </span>
        </div>
    );
}

export const AgentTree = memo(function AgentTree({ model }: { model: AgentsViewModel }) {
    useAgentRamPoll();
    // what `wsh detach` started, read once here for every row's detached band (detachedstore.ts)
    useDetachedPoll();
    // the roster as far as it lays the tree out: an event that changes only what a row draws of its agent (ROW_ONLY in
    // rostershare.ts) leaves this as it was, and that row reads it for itself (useLiveAgent)
    const roster = useAtomValue(useMemo(() => selectAtom(model.agentsAtom, (list) => list, sameRosterShape), [model]));
    // a row goes at the press of its close; the roster follows once the surface has drawn the next agent (closingstore.ts)
    const leaving = useAtomValue(leavingTabsAtom);
    const agents = useMemo(() => withoutTabs(roster, leaving), [roster, leaving]);
    // the summaries of the initiatives the roster's conductors drive, for their rows' counts: reloaded when a conductor
    // joins or leaves or starts or ends a turn (conductorsummarystore.ts)
    useConductorSummaries(agents);
    const order = useAtomValue(model.orderAtom);
    const lineage = useAtomValue(model.lineageAtom);
    const folds = useAtomValue(treeFoldsAtom);
    const focusId = useAtomValue(model.focusIdAtom);
    // a switch's mark goes in the commit that draws the focus it named, before that frame paints (focusswitch.ts)
    useLayoutEffect(() => {
        if (intentSettled(globalStore.get(focusIntentAtom), focusId, globalStore.get(model.focusIdAtom))) {
            globalStore.set(focusIntentAtom, null);
        }
    }, [focusId]);
    const collapsedList = useAtomValue(collapsedProjectsAtom);
    const collapsedBlocks = useAtomValue(collapsedBlocksAtom);
    const reduceMotion = useReducedMotion() === true;
    const pinnedList = useAtomValue(pinnedProjectsAtom);
    const center = useAtomValue(centerModeAtom);
    const overviewProject = useAtomValue(overviewProjectAtom);
    // One tree per project: each project's live agents, a divider, then its terminals and tools (projectTree), a collapsed
    // project folding to its folder row. Ended conversations are the Library surface's.
    const filter = useAtomValue(model.projectFilterAtom);
    const filtered = filter !== ALL_PROJECTS;
    // how the list is laid out: By work, No grouping or By project
    const mode = useAtomValue(treeModeAtom);
    // the list item being dragged, while one is: the drop gaps between the rows exist only then
    const treeDrag = useAtomValue(treeDragAtom);
    // By work and No grouping, with every project listed: the rows that head a cluster (a board, a run, a split, a service) name
    // their project, as no folder does (By project is the only mode that has them)
    const flatHeads = mode !== "project" && !filtered;
    // an agent waiting on another (a `wsh agents wait`, a watch loop naming its tab) nests under it (agentwaits.ts)
    // read through an atom kept while the pairs stay the same: the whole tree is rebuilt only when a wait starts or
    // ends, not at every refresh of any agent's background tasks
    const waits = useAtomValue(
        useMemo(
            () =>
                selectAtom(
                    atom((get) => waitMap(get(model.agentsAtom), get(backgroundTasksByIdAtom))),
                    (m) => m,
                    sameWaits
                ),
            [model]
        )
    );
    // the active pairs put a ⚖ line on their working agent's row and leave their judges no row; a resting judge that
    // sleeps leaves the tree too, till something wakes it, and a judge being launched has no row from the click on
    const pairList = usePairs();
    const restingJudges = useRestingJudges();
    const startingJudges = useAtomValue(startingJudgesAtom);
    // the run a brainstorm's Approve started nests under that agent's row
    const brainstormRuns = useAtomValue(brainstormRunsAtom(model));
    const tree = buildAgentTree(
        agents,
        order,
        lineage,
        folds,
        focusId,
        waits,
        {
            list: pairList,
            resting: restingJudges,
            starting: startingJudges,
        },
        brainstormRuns
    );
    const projectGrids = useAtomValue(projectGridsAtom);
    const seeded = useAtomValue(rosterSeededAtom);
    const allTerminals = useAtomValue(model.terminalsAtom);
    const terminals = useMemo(() => withoutTabs(allTerminals, leaving), [allTerminals, leaving]);
    const dockedId = useAtomValue(dockedTerminalAtom);
    // every project's split as the surface reconciles it: each is one row in its folder (projectTree)
    const splits = treeSplits(projectGrids, { focusId, agents, terminals, dockedId, seeded });
    // the boards the tree lists: the open ones (read here so the tree redraws when one opens or closes), and each live
    // chat's latest (treeBoards)
    const openBoards = useAtomValue(openBoardsAtom);
    const boardList = useBoardList("");
    const hiddenBoards = useAtomValue(hiddenBoardsAtom);
    // a board with a drawing you have not seen stays listed (treeBoards)
    const unreadBoards = useAtomValue(boardUnreadAtom);
    // which agent is a bubble of which board: a bubble's row stays where it is and says which board (markBubbles)
    const bubbles = useAtomValue(boardBubblesAtom);
    const boards = useMemo(
        () =>
            treeBoards(boardList, new Set(openBoards.keys()), agents, hiddenBoards, new Set(Object.keys(unreadBoards))),
        [boardList, openBoards, agents, hiddenBoards, unreadBoards]
    );
    // every board's name, closed ones too, so a bubble's row names its board (markBubbles)
    const boardNames = useMemo(
        () => new Map((boardList ?? []).map((b) => [`${b.project}/${b.id}`, b.name])),
        [boardList]
    );
    // the hand-set order of the list's items
    const treeOrder = useAtomValue(treeOrderAtom);
    // project name -> root path, as activenav.ts builds it: the folders a terminal's branch chip is read against
    const registered = useAtomValue(projectsAtom);
    const roots = useMemo(() => {
        const out = new Map<string, string>();
        for (const [name, project] of Object.entries(registered ?? {})) {
            if (project?.path) {
                out.set(name, project.path);
            }
        }
        return out;
    }, [registered]);
    // the names the switcher shows a project by: a folder reads its label, not its key
    const labels = useAtomValue(projectLabelsAtom);
    // a project's folder shows the servers up in its repo that none of its rows shows (all of them while folded), so
    // which project has a server running reads from the tree (treeservers.ts)
    const machineServers = useAtomValue(machineServersReadingAtom).servers;
    const treeRowIds = useMemo(() => new Set([...agents, ...terminals].map((a) => a.id)), [agents, terminals]);
    // the tool library names and icons the terminals opened from it; read once on first mount
    const toolStatus = useAtomValue(toolsStatusAtom);
    useEffect(() => {
        if (toolStatus == null) {
            void loadTools();
        }
    }, [toolStatus]);
    const tools = toolStatus ?? [];
    const installing = useAtomValue(installingAtom);
    const failed = useAtomValue(failedAtom);
    // the terminals whose folder was removed (worktreegonestore.ts); the surface keeps them read
    const gone = useAtomValue(goneTerminalIdsAtom);
    // the plans queued to start (the run queue), each a row in its project's folder under the agents
    useRunQueueFeed();
    const queue = useAtomValue(queuedRowsAtom);
    // the runs the New dialog handed off while they start, ahead of the queued plans
    const starting = useAtomValue(startingRunsAtom);
    // the New agent launches parked for later, after the queued plans
    const parked = useAtomValue(parkedLaunchesAtom);
    // the held services (wavesrv's): a row each in its project's folder, after the divider, kept when one goes to sleep
    // on its own; only the person's Hide takes one out (hiddenServicesAtom), and its tab is still no terminal row.
    useEffect(() => ensureServicesFeed(), []);
    const serviceList = useAtomValue(servicesAtom);
    const hiddenServices = useAtomValue(hiddenServicesAtom);
    const { services, serviceTabs } = useMemo(
        () => treeServiceInput(serviceList ?? [], focusId, hiddenServices),
        [serviceList, focusId, hiddenServices]
    );
    // a hidden service opened again (its tab selected, from the palette or Setup → Tools) is back in the tree for good
    useEffect(() => {
        const opened = focusId == null ? undefined : serviceList?.find((s) => s.tabid === focusId);
        if (opened != null && hiddenServices.has(opened.id)) {
            setServiceHidden(opened.id, false);
        }
    }, [focusId, serviceList, hiddenServices]);
    // the councils (councilstore.ts) the tree keeps (councilInTree: live, pinned, unread or ended less than a day ago),
    // every project's, filed under the registered project each ran in. The minute clock lets one leave the tree a day
    // after it ended without a reload; the last-opened map (councilopened.ts) says which are unread.
    const councilList = useCouncils("");
    const councilUnread = useAtomValue(councilUnreadAtom);
    const councilOpened = useAtomValue(councilOpenedAtom);
    const minuteAtom = useMemo(() => atom((get) => Math.floor(get(model.structuralNowAtom) / 60_000)), [model]);
    const minute = useAtomValue(minuteAtom);
    const councils = useMemo(
        () => councilRowsByProject(councilList, roots, councilOpened, minute * 60_000, councilUnread),
        [councilList, roots, councilOpened, minute, councilUnread]
    );
    const pinMarks = useAtomValue(pinMarksAtom);
    const pinnedAgents = useMemo(() => pinnedAgentIds(pinMarks, agents), [pinMarks, agents]);
    const laterMarks = useAtomValue(laterMarksAtom);
    const laterAgents = useMemo(() => markedAgentIds(laterMarks, agents), [laterMarks, agents]);
    // By work: where each session was put, the block order the person set, the titles of the initiatives the blocks are
    // named from, and the minute clock again (nothing here is read in No grouping or By project). The Brief is what holds the
    // titles and nothing here loads it until Jarvis opens: with an agent that has an initiative on the roster it is
    // loaded once when none is in, as the Cockpit does for a conductor. A title it is not holding shows as the oid.
    const blockPlaces = useAtomValue(blockPlacesAtom);
    const madeBlocks = useAtomValue(madeBlocksAtom);
    // where each child block sits (session:blockparents): the cut draws it inside its parent, and the rail prunes the links
    // that lost their meaning
    const blockParents = useAtomValue(blockParentsAtom);
    const blockOrder = useAtomValue(blockOrderAtom);
    const effortSummaries = useAtomValue(effortSummariesAtom);
    const effortTitles = useMemo(() => effortTitleMap(effortSummaries), [effortSummaries]);
    const hasEffort = agents.some((a) => a.effortId != null && a.effortId !== "");
    useEffect(() => {
        if (mode === "work" && hasEffort) {
            loadBriefingIfNone();
        }
    }, [mode, hasEffort]);
    const blocks = useMemo(
        () =>
            mode === "work"
                ? {
                      places: blockPlaces,
                      effortTitles,
                      order: blockOrder,
                      now: minute * 60_000,
                      made: madeBlocks,
                      parents: blockParents,
                  }
                : undefined,
        [mode, blockPlaces, effortTitles, blockOrder, minute, madeBlocks, blockParents]
    );
    // The links prune (agentgroupstore.ts syncBlockLinks): on every change of the places, the links, the roster or the
    // initiatives, in any mode, once the roster is ready (devRosterReadyAtom: seeded, and in a dev build the fixture fetch
    // settled). Seeded alone is not enough: until a dev fixture lands, devRosterAtom is still the live roster, which does
    // not hold the fixture's agents, so the prune would read every link as dead and write it away on each boot. The roster is
    // every agent the sidebar's source holds, asleep ones too, never the drawn rows (a project filter cuts those); the
    // initiatives are passed only when the Brief loaded them in full, so one it has not loaded is not read as gone. Both are
    // read as strings, so a redraw comes only when a block could change; the write happens only when the map changes.
    const rosterKey = useAtomValue(blockRosterKeyAtom);
    const effortsKey = useAtomValue(blockEffortsKeyAtom);
    const rosterReady = useAtomValue(devRosterReadyAtom);
    useEffect(() => {
        if (!rosterReady) {
            return;
        }
        const live: LiveAgent[] = globalStore
            .get(devRosterAtom)
            .map((a) => ({ sessionId: laterKey(a.transcriptPath), effortId: a.effortId }));
        const efforts = effortsKey == null ? undefined : new Set(effortsKey === "" ? [] : effortsKey.split("\n"));
        void syncBlockLinks(live, efforts);
    }, [rosterReady, rosterKey, effortsKey, blockPlaces, blockParents]);
    // the line under the Other block while the grouping turn has no key to run on, whether Auto sort is on, and the
    // divider being renamed
    const groupingUnavailable = useAtomValue(groupingUnavailableAtom);
    const autoSort = useAtomValue(autoSortAtom);
    const unreadAgents = useAtomValue(unreadAgentsAtom);
    // the idle agents whose row reads working from a background command, read as one key so the tree redraws only
    // when that set changes (an equal string does not notify), not at every refresh of the background tasks
    const busyKey = useAtomValue(
        useMemo(
            () =>
                atom((get) => {
                    const lineage = get(model.lineageAtom);
                    return busyInBackground(
                        get(model.agentsAtom),
                        get(backgroundTasksByIdAtom),
                        get(machineServersReadingAtom).servers,
                        (a) => runPausedFor(lineage, a),
                        get(subagentsByIdAtom)
                    ).join("\n");
                }),
            [model]
        )
    );
    // the agents a fold keeps drawn besides those asking you and working: the one open, the unread ones, the ones a
    // background command or a subagent keeps at work (a folded By project folder, foldedFolderRows; a folded block,
    // foldMarks)
    const keptAgents = useMemo(
        () => agentsKept(focusId, unreadAgents, busyKey === "" ? [] : busyKey.split("\n")),
        [focusId, unreadAgents, busyKey]
    );
    const renamingRow = useAtomValue(renamingRowAtom);
    // the agent whose menu opened the name box of a new block, drawn above its row while `renamingRow` is that box's id
    const newBlockAt = useAtomValue(newBlockAtAtom);
    const treeInput: ProjectTreeInput = {
        tree,
        terminals,
        filter,
        collapsed: collapsedList,
        roots,
        labels,
        queue,
        starting,
        parked,
        services,
        serviceTabs,
        splits,
        boards,
        bubbles,
        boardNames,
        roster: [...agents, ...terminals],
        councils,
        pinned: pinnedList,
        pinnedAgents,
        laterAgents,
        keptAgents,
        focusId,
    };
    // An item the list shows for the first time takes its place in the hand-set order (reconcileOrder): by its anchor (the
    // places its nested agents had), else at the front, so a board just drawn heads its Boards block. The list is drawn
    // with that order at once, not a frame later, so a new item never shows somewhere else first; the store follows in the
    // effect. reconcileOrder hands back the stored array itself when nothing is new.
    const storedRows = sidebarRows(treeInput, { mode, order: treeOrder, blocks });
    const itemKeys = storedRows.flatMap((r) => treeItemKey(r) ?? []);
    const anchors = orderAnchors(storedRows);
    const placedOrder = reconcileOrder(treeOrder, itemKeys, anchors);
    const orderedRows =
        placedOrder === treeOrder ? storedRows : sidebarRows(treeInput, { mode, order: placedOrder, blocks });
    // the blocks the person folded (By work's, and the Boards dividers of every mode): their dividers are marked, and
    // their rows stay in the list but shut (`shut[i]`), so they close on the spring instead of leaving it, and open from
    // where they are (foldmotion.ts shutVariants). The item of the agent open, of one asking you, one working and one
    // with a turn you have not read stay drawn under the fold, and under Boards the board on the stage and those with a
    // drawing you have not seen
    const stageBoard = useAtomValue(stageShownAtom(model));
    const keptBoards = useMemo(() => boardsKept(stageBoard, unreadBoards), [stageBoard, unreadBoards]);
    // `levels[i]` is how many blocks deep row `i` is drawn: its own `blockDepth`, or the folded divider's for a row kept under
    // a fold (the rows keep their own `blockDepth`, so a kept agent's drag still knows its real block)
    const { rows, shut, levels } = foldMarks(orderedRows, collapsedBlocks, keptAgents, keptBoards, focusId);
    // By work and No grouping keep their pinned agents in a block of their own at the rail's top: the rows of the pinned items
    // lead the list, and are drawn apart from the rest (By project has no such block)
    const pinnedCount = mode !== "project" ? pinnedRowCount(rows, pinnedAgents) : 0;
    // the agents of a block made by hand: its divider's hand says they were put there, so their rows carry no mark of it
    const inHandBlock = useMemo(() => (mode === "work" ? handBlockAgents(rows) : new Set<string>()), [mode, rows]);
    const pinnedBlockMotion = usePartMotion(springFoldHeight);
    const selectBarMotion = usePartMotion(springFoldHeight);
    // With Auto sort on (the By work menu), By work names the block of the agents that have none, with one small-model
    // call for the batch (agentgroupstore.ts): every render hands over the drawn items whose session has no place and no
    // initiative, and the store gathers them for a few seconds, asks once, asks about a session again only after its
    // retry wait, and gives it up after GROUPING_MAX_ASKS asks, so a rail that redraws all day cannot hammer it. Off, they
    // stay in Other. `known` is the labels of the blocks drawn (the divider rows' `block`), never the stored places.
    useEffect(() => {
        if (mode !== "work" || !autoSort) {
            return;
        }
        // the live roster, not the laid-out one above: an agent's activity line is a field the layout leaves out (ROW_ONLY)
        const sessions = groupingSessions(
            blockItems(orderedRows, pinnedAgents),
            globalStore.get(model.agentsAtom),
            blockPlaces
        );
        if (sessions.length > 0) {
            runGroupingTurn(
                sessions,
                knownLabels(orderedRows.flatMap((r) => (r.kind === "divider" && r.block != null ? [r.block] : [])))
            );
        }
    });
    const itemKeysKey = itemKeys.join("\n");
    useEffect(() => {
        const next = reconcileOrder(globalStore.get(treeOrderAtom), itemKeys, anchors);
        if (next !== globalStore.get(treeOrderAtom)) {
            globalStore.set(treeOrderAtom, next);
        }
    }, [itemKeysKey]);
    // where each agent's row is, for a hovered run to light its origin's row, or the fold that hides it
    const originTargets = originLitTargets(rows, tree, roots);
    useLayoutEffect(() => setOriginTargets(originTargets));
    // which item each drawn agent moves with, so a message you send it brings that item to the top (bumpAgentInTree),
    // and the items drawn, whose keys that send's cut of the order spares; a pinned agent's own item never moves on a send
    const agentItems = agentItemKeys(orderedRows);
    useLayoutEffect(() => setAgentItems(agentItems, itemKeys, new Set([...pinnedAgents].map((id) => `agent:${id}`))));
    // why a row moved, to waveapp.log as [tree-move] lines (treemoveslog.ts)
    useTreeMoveLog(orderedRows, agents, order, waits, pinnedAgents, placedOrder, agentItems);
    // each folder's share of the nav rail's Jarvis badge, on its icon (jarvisCountsByProject)
    const attention = useAtomValue(attentionAtom);
    const jarvisCounts = useMemo(
        () => jarvisCountsByProject(splitAttention(attention).jarvis, lineage.runs, agents, queue),
        [attention, lineage.runs, agents, queue]
    );
    // numbered as Alt+1..9 reach them: focusAgentAt walks activeNavOrder, which builds this list from the same inputs
    const digits = agentDigits(treeNavIds(rows.filter((_, j) => !shut[j])));
    // The multi-selection: a row's checkbox, Ctrl/Cmd+click and Shift+click pick agent rows (agenttreemodel.ts) beside the
    // focused agent, in select mode, which the select bar heads. A row that leaves the tree (closed, folded, filtered out)
    // leaves the selection; the bar, and the right-click menu of a picked row, offer Discuss together from two claude or pi
    // agents, and Pair: worker + judge from exactly two that are in no pair. The seats go in the order they were picked;
    // the first picked works.
    const sel = useAtomValue(rowSelectionAtom);
    const pairs = usePairs();
    // the pairing sheet while it is open, and what held the focus before the menu took it: Cancel and Escape give it back.
    // Not the tree root outside select mode: its rows take no focus of their own, so what the menu displaced is the only
    // place to return to
    const [pairing, setPairing] = useState<PairSheetPick | null>(null);
    const treeRef = useRef<HTMLDivElement>(null);
    const focusBeforeMenu = useRef<HTMLElement | null>(null);
    // what held the focus outside the tree when a press in it began (the terminal, mostly), read before the press moves it:
    // select mode takes the focus to the tree, which owns its keys then, so Escape leaves select mode and never reaches the
    // terminal (where it would stop the agent's turn); leaving gives the focus back to this
    const focusOutside = useRef<HTMLElement | null>(null);
    const focusBeforeSelect = useRef<HTMLElement | null>(null);
    const selectable = selectableRowIds(rows);
    const selectableKey = selectable.join(",");
    useEffect(() => {
        const cur = globalStore.get(rowSelectionAtom);
        const live = cur.ids.filter((id) => selectable.includes(id));
        if (live.length !== cur.ids.length) {
            globalStore.set(rowSelectionAtom, { ...cur, ids: live });
        }
    }, [selectableKey]);
    // folding the tree leaves select mode: open again, it would show the bar with the focus elsewhere, out of Escape's reach
    useEffect(
        () => () => {
            const cur = globalStore.get(rowSelectionAtom);
            if (cur.mode) {
                globalStore.set(rowSelectionAtom, exitSelect(cur));
            }
        },
        []
    );
    // the focused agent, as far as its row reads as selected (useSelectedRowId): not while the centre shows a session,
    // a council or History instead of its terminal
    const shownFocus = () =>
        globalStore.get(centerModeAtom) === "terminal" ? globalStore.get(model.focusIdAtom) : undefined;
    // a pick: the first one turns select mode on and takes the focus to the tree (focusOutside, above), unless something
    // in it holds the focus already (a folder row): Escape bubbles up to the tree from there
    const setPicks = (next: RowSelection) => {
        const was = globalStore.get(rowSelectionAtom).mode === true;
        globalStore.set(rowSelectionAtom, next);
        const el = treeRef.current;
        if (!was && next.mode && el != null) {
            focusBeforeSelect.current = focusOutside.current;
            if (!el.contains(document.activeElement)) {
                // the attribute the render gives it in select mode, set now so it takes the focus before that render
                el.tabIndex = -1;
                el.focus({ preventScroll: true });
            }
        }
    };
    // Done, Escape, and an action of the bar that leaves the tree (Discuss together)
    const leaveSelect = () => {
        globalStore.set(rowSelectionAtom, exitSelect(globalStore.get(rowSelectionAtom)));
        const back = focusBeforeSelect.current;
        focusBeforeSelect.current = null;
        if (back?.isConnected && treeRef.current?.contains(document.activeElement)) {
            back.focus({ preventScroll: true });
        }
    };
    const closePairSheet = () => {
        setPairing(null);
        const back = focusBeforeMenu.current;
        focusBeforeMenu.current = null;
        if (back?.isConnected) {
            back.focus({ preventScroll: true });
        }
    };
    // the pair is made: the working agent is chosen (its Chat is where the conversation's name goes back to, and the picks
    // clear), then the conversation turns its centre. The focus is not given back: what had it is behind the conversation now
    const openPaired = (view: PairView) => {
        setPairing(null);
        focusBeforeMenu.current = null;
        focusBeforeSelect.current = null;
        selectAgentRow(model, view.worker.tab);
        openPairOf(model, view.worker.tab, view.id);
    };
    // what the picked rows can do together: the select bar's buttons and a picked row's menu items
    const pickActions = (picked: readonly string[]) => {
        const cur = globalStore.get(rowSelectionAtom);
        return {
            seats: discussTogetherSeats(picked, agents, roots),
            pair: pairPickable(picked, agents, pairs),
            // the picked agents close together, a run agent with every session of its run
            closable: closablePicked(cur, agents, selectable, lineage, (runId) => {
                const run = WOS.getObjectValue<Run>(WOS.makeORef("run", runId));
                return {
                    title: lineage.runs[runId]?.title || runTitle(run, undefined),
                    finished:
                        run != null && finishedRun({ status: run.status, land: run.land, landPath: run.landpath }),
                };
            }),
        };
    };
    const closePicked = (closable: ReturnType<typeof pickActions>["closable"]) =>
        confirmCloseAgents(
            closable.agents,
            "agent tree (picked)",
            () => globalStore.set(rowSelectionAtom, NO_ROW_SELECTION),
            { runs: closable.runs }
        );
    const picksFor = (id: string): RowPicks => ({
        picked: sel.ids.includes(id),
        mode: sel.mode === true,
        pick: (e) => {
            const cur = globalStore.get(rowSelectionAtom);
            // in select mode a click picks that row alone: the focused row is no pick of its own there
            const seed = cur.mode ? undefined : shownFocus();
            setPicks(e.shiftKey ? extendRow(cur, id, seed, selectable) : toggleRow(cur, id, seed, selectable));
        },
        tick: (e) => {
            const cur = globalStore.get(rowSelectionAtom);
            setPicks(
                e.shiftKey ? extendRow(cur, id, undefined, selectable) : toggleRow(cur, id, undefined, selectable)
            );
        },
        menu: () => {
            const cur = globalStore.get(rowSelectionAtom);
            const picked = pickedRowIds(cur, shownFocus(), selectable);
            if (!picked.includes(id)) {
                return [];
            }
            const { seats, pair, closable } = pickActions(picked);
            const items: ContextMenuItem[] = [];
            if (pair != null) {
                // the menu takes the focus as it opens: read what held it now, for the sheet's Cancel to give back
                focusBeforeMenu.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                items.push({
                    label: "Pair: worker + judge",
                    // the menu's hint sits on the label's row and the label gives way to it, so the hint stays short and
                    // the whole sentence is the row's tooltip
                    sublabel: "they talk it through",
                    title: "The two talk it through, you get what they settled",
                    icon: <Scale size={15} />,
                    click: () => setPairing({ worker: pair.worker, judge: pair.judge }),
                });
            }
            if (seats.length > 0) {
                items.push({
                    label: "Discuss together",
                    icon: <MessagesSquare size={15} />,
                    click: () => showCouncilSetupWithAgents(seats, model),
                });
            }
            // from two on: one row's own menu has Close
            if (picked.length >= 2 && closable.agents.length + closable.runs.length > 0) {
                items.push({
                    label: closePickedLabel(closable.agents, closable.runs),
                    icon: <X size={15} />,
                    click: () => closePicked(closable),
                });
            }
            return items.length === 0 ? [] : [...items, { type: "separator" }];
        },
    });
    // the select bar's actions, from the rows picked now
    const livePicked = sel.ids.filter((x) => selectable.includes(x));
    const barActions = sel.mode ? pickActions(livePicked) : null;
    // the agents seated in a council that runs or waits on you: their rows read `in council`
    const seated = useMemo(() => agentsInCouncil(councilList), [councilList]);
    // what the filter hides: the row under the tree says how many agents are in other projects and how many are asking
    const elsewhere = agentsElsewhere(tree, filter);
    // every project's, whatever the filter: it lights the spider, so an agent asking in a project the filter hides is
    // never out of sight
    const asking = askingCount(agents);
    // the agents that wait on you, as one key: the rail's "asking" jump measures their rows again when it changes
    const waitKey = agents
        .filter(waitsOnYou)
        .map((a) => a.id)
        .join(",");
    const scrollRef = useRef<HTMLDivElement>(null);
    const activeRowsRef = useRef<HTMLDivElement>(null);
    // each live agent's branch, for its row's second line
    const archive = useAtomValue(sessionsArchiveAtom);
    const branches = useMemo(() => liveBranches(archive, agents), [archive, agents]);
    useLiveTokens(agents);
    const tokens = useAtomValue(liveTokensAtom);

    useRunDigests(Object.values(lineage.runs));

    // no-cascade guard (single constant key — the surface has one roster): mounting or switching to the
    // surface seeds silently, so only agents that arrive after mount fade in. See motiontokens.ts.
    const rowIds = agents.map((a) => a.id);
    const entranceRef = useRef(initialEntranceState());
    const { animate: entranceIds } = computeEntrances(entranceRef.current, "agents", rowIds);
    const idsKey = rowIds.join(",");
    useLayoutEffect(() => {
        entranceRef.current = computeEntrances(entranceRef.current, "agents", rowIds).state;
    }, [idsKey]);
    // a folder folding or opening moves its rows as one (foldmotion.ts): each row knows its folder, and the folders this
    // render opened are the ones the last commit had folded
    const foldAt = rowProjects(rows);
    const foldedKey = collapsedList.join("\n");
    const foldedBefore = useRef(collapsedList);
    const opened = newlyOpened(foldedBefore.current, collapsedList);
    useLayoutEffect(() => {
        foldedBefore.current = collapsedList;
    }, [foldedKey]);
    const fold: FoldCustom = { collapsed: collapsedList, opened };
    // the rows a folded block can shut carry "shut" in their variants: every row of By work, and a board under a Boards
    // divider in No grouping and By project (their other rows keep the variants they had)
    const blockShut = (v: Variants, r: ProjectTreeRow): Variants =>
        mode === "work" || r.kind === "board" ? shutVariants(v, reduceMotion) : v;
    const foldIn = (i: number) => foldAt[i] != null && opened.includes(foldAt[i] as string);

    // the block each gap lies in, and the block keys as drawn, which a dragged divider's drop seeds the order from
    const shownBlocks = shownBlockKeys(rows);
    // the drop on the middle of block `target`'s divider while a block divider is dragged (only By work drags them): it
    // moves the dragged block into `target` (BlockInto), opening the folds above it as Move into… does
    const dropInto = (target: string): React.ReactNode => {
        if (mode !== "work" || treeDrag == null || !isDividerDrag(treeDrag)) {
            return null;
        }
        const dragged = treeDrag.divider;
        return (
            <BlockInto
                id={`in-${target}`}
                target={target}
                ok={canMoveInto(rows, dragged, target)}
                drop={() => moveBlockIntoOpen(dragged, target)}
            />
        );
    };
    // One row of the list, drawn in the pinned block or in the scrolling part below it: `i` is its index in `rows`, whichever
    // part holds it, so the drop gaps, the fold variants and the digits are the list's own.
    const renderRow = (r: ProjectTreeRow, i: number): React.ReactNode => {
        // the drop gap above this row, and below it when it is the list's last row. A dragged block divider is offered
        // the gaps between the blocks; an item the gaps between the rows (treeorder.ts), and under By work each knows
        // which block it lies in
        const gaps = (at: number): React.ReactNode => {
            if (treeDrag == null) {
                return null;
            }
            const atEnd = at === rows.length - 1;
            if (isDividerDrag(treeDrag)) {
                // a gap offers the dragged block its level (blockDropTarget's `parent`); one among another block's children
                // is drawn but refuses (canPlaceBlock)
                const dragged = treeDrag.divider;
                const blockGap = (id: string, drop: BlockDrop, end?: boolean): React.ReactNode => {
                    if (drop.before === undefined) {
                        return null;
                    }
                    const parent = drop.parent ?? null;
                    const parentRow =
                        parent == null ? undefined : rows.find((x) => x.kind === "divider" && x.block?.key === parent);
                    return (
                        <BlockGap
                            id={id}
                            before={drop.before}
                            parent={parent}
                            level={parent == null ? 0 : (parentRow?.blockDepth ?? 0) + 1}
                            ok={canPlaceBlock(rows, dragged, drop)}
                            dragged={dragged}
                            shown={shownBlocks}
                            end={end}
                        />
                    );
                };
                return (
                    <>
                        {blockGap(`b${at}`, blockDropTarget(rows, at))}
                        {atEnd ? blockGap("bend", blockDropTarget(rows, rows.length), true) : null}
                    </>
                );
            }
            // the gap against the blocks: By work's, and the Boards dividers every mode has (itemDropPlan)
            const top = dropTarget(rows, at, pinnedAgents);
            const last = atEnd ? dropTarget(rows, rows.length, pinnedAgents) : null;
            return (
                <>
                    {top != null ? (
                        <TreeGap id={`${at}`} gap={top} drag={treeDrag} mode={mode} drop={blockDropTarget(rows, at)} />
                    ) : null}
                    {last != null ? (
                        <TreeGap
                            id="end"
                            gap={last}
                            drag={treeDrag}
                            mode={mode}
                            drop={blockDropTarget(rows, rows.length)}
                            end
                        />
                    ) : null}
                </>
            );
        };
        // an agent, lead, run or board row starts a drag of its item (TREE_ITEM_MIME). An agent's
        // own row is the drag source and its event bubbles here; a run and a board are made
        // draggable by this wrapper, which carries no agent id, so no grid cell takes them
        const dragHandle = (row: ProjectTreeRow, body: React.ReactNode): React.ReactNode => {
            const itemKey = treeItemKey(row);
            if (
                itemKey == null ||
                (row.kind !== "parent" && row.kind !== "lead" && row.kind !== "run" && row.kind !== "board")
            ) {
                return body;
            }
            const pinned = row.kind === "parent" && pinnedAgents.has(row.agent.id);
            // the drop also needs the block the item is drawn under (railblocks.ts itemDropPlan: a board's is its
            // Boards divider's, in every mode) and under By work the session that files it; a pinned agent has no block
            // of its own to leave, and a board, a council, a run with no lead or an agent with no transcript no session
            // to file. Its block is read from its own row (rowBlock: the divider at its own depth), which a block's child
            // blocks before it do not change, and which a row kept under a fold keeps true (levels move only where it is drawn)
            const head = row.kind === "parent" || row.kind === "lead" ? row.agent : undefined;
            const item: TreeItemDrag = {
                key: itemKey,
                pinned,
                project: row.project,
                ...(mode === "work" && head != null && !pinned ? { session: laterKey(head.transcriptPath) } : {}),
                ...(!pinned ? { block: rowBlock(rows, i) ?? undefined } : {}),
            };
            return (
                <div
                    draggable={row.kind === "run" || row.kind === "board" ? true : undefined}
                    onDragStart={(e) => beginTreeDrag(e, item)}
                    onDragEnd={endAgentDrag}
                >
                    {body}
                </div>
            );
        };
        // the rows other than an agent's slide into place but never fade: a terminal and a divider
        // come and go with no entrance or exit of their own, save when their folder folds or opens
        // how many blocks deep this row is drawn (nested blocks, By work): its wrapper steps in and draws a guide per step
        const level = levels[i] ?? 0;
        const levelBase = filtered ? 0 : FOLDER_INDENT_PX;
        // the fade sits on the rows, not on the list: a child is never brighter than a faded parent, and a row that says
        // an agent waits on you stays full
        const spot = rowStaysLit(r) ? undefined : "tree";
        const plain = (key: string, body: React.ReactNode) => (
            <motion.div
                key={key}
                layout="position"
                className={cn("relative", rowIndent(filtered))}
                style={blockLevelPad(level, levelBase)}
                data-block-level={level > 0 ? level : undefined}
                data-spot={spot}
                variants={blockShut(foldVariants(foldAt[i]), r)}
                custom={fold}
                initial={foldIn(i) ? "foldIn" : false}
                animate={shut?.[i] ? "shut" : "animate"}
                exit="exit"
            >
                {level > 0 ? <BlockGuides level={level} base={levelBase} /> : null}
                {gaps(i)}
                {dragHandle(r, body)}
            </motion.div>
        );
        switch (r.kind) {
            case "group": {
                return (
                    <motion.div key={`g-${r.project}`} layout="position" data-spot={spot} className="relative mt-[5px]">
                        {gaps(i)}
                        <FolderRow
                            model={model}
                            project={r.project}
                            selected={center === "project" && overviewProject === r.project}
                            jarvis={jarvisCounts.get(r.project) ?? 0}
                            label={projectLabel(r.project, labels)}
                            open={r.open}
                            pinned={r.pinned}
                            empty={r.empty}
                            onToggle={() =>
                                globalStore.set(collapsedProjectsAtom, toggleFold(collapsedList, r.project))
                            }
                            trailing={
                                <>
                                    <ServerMark
                                        servers={folderServers(
                                            machineServers,
                                            roots.get(r.project),
                                            r.open,
                                            treeRowIds
                                        )}
                                        ports
                                    />
                                    {r.running > 0 ? <RunningBadge n={r.running} /> : null}
                                    {r.attn > 0 ? <AskingBadge n={r.attn} /> : null}
                                    {!r.open && r.later != null ? <FoldedLater n={r.later} /> : null}
                                    {r.open ? null : (
                                        <FolderCounts agents={r.agents} terminals={r.terminals} services={r.services} />
                                    )}
                                </>
                            }
                        />
                    </motion.div>
                );
            }
            case "divider": {
                // a block's divider (By work) carries its block, and every one has project "":
                // keyed by that, two blocks would share a key
                const block = r.block;
                if (block == null) {
                    return plain(
                        `div-${r.project}`,
                        <div
                            data-project-divider={r.project}
                            aria-hidden
                            className="mx-[10px] my-[4px] h-px bg-border"
                        />
                    );
                }
                return plain(
                    `block-${block.key}`,
                    <>
                        <BlockDivider
                            block={block}
                            onToggle={() =>
                                globalStore.set(collapsedBlocksAtom, toggleFold(collapsedBlocks, block.key))
                            }
                            depth={level}
                            renaming={renamingRow === blockRenameId(block.key)}
                            onMenu={offersBlockMenu(block.key) ? (e) => openBlockMenu(block, e) : undefined}
                            // every block of By work drags, Other and Boards too; a folder's Boards divider in By
                            // project, and No grouping's lone Boards divider, stay put
                            drag={
                                mode !== "work" || !isOrderedBlock(block.key)
                                    ? undefined
                                    : {
                                          start: (e) => beginTreeDrag(e, { divider: block.key }),
                                          end: endAgentDrag,
                                      }
                            }
                            into={dropInto(block.key)}
                        />
                        <AnimatePresence initial={false}>
                            {block.key === OTHER_BLOCK && groupingUnavailable === "nokey" && !block.folded ? (
                                <GroupingOffRow key="grouping-off" model={model} />
                            ) : null}
                        </AnimatePresence>
                    </>
                );
            }
            case "queuedentry":
                return plain(`queued-entry-${r.entry.id}`, <QueuedEntryRow model={model} row={r} />);
            case "startingrun":
                return plain(`starting-run-${r.id}`, <StartingRunRow model={model} row={r} />);
            case "parked":
                return plain(`parked-${r.parked.id}`, <ParkedRow model={model} parked={r.parked} />);
            case "council":
                return plain(`council-${r.id}`, <CouncilRow model={model} row={r} />);
            case "service":
                return plain(
                    `service-${r.serviceId}`,
                    <ServiceRow
                        model={model}
                        serviceId={r.serviceId}
                        navDigit={r.tabId != null ? digits.get(r.tabId) : undefined}
                        project={flatHeads ? r.project : undefined}
                    />
                );
            case "terminal":
                return plain(
                    r.terminal.id,
                    <TerminalRow
                        model={model}
                        terminal={r.terminal}
                        name={toolTerminalName(r.terminal, tools)}
                        icon={toolIcon(tools.find((t) => t.id === r.terminal.toolId))}
                        place={r.place}
                        flatProject={flatHeads ? r.project : undefined}
                        shows={terminalShows(r.terminal.id, dockedId)}
                        state={terminalRowState(r.terminal.id, installing, failed, gone)}
                        navDigit={digits.get(r.terminal.id)}
                    />
                );
            case "board":
                return plain(`board-${r.boardProject}/${r.boardId}`, <BoardRow model={model} row={r} />);
            case "split":
                return plain(
                    `split-${r.project}`,
                    <SplitRow model={model} row={r} digits={digits} tools={tools} showProject={flatHeads} />
                );
        }
        // an agent's row keeps the agent's key wherever it moves (a worker folding into done, an
        // agent nesting once its run loads), so the move animates instead of remounting
        let key: string;
        let body: React.ReactNode;
        switch (r.kind) {
            case "parent":
                key = r.agent.id;
                body = (
                    <ParentRow
                        model={model}
                        agent={r.agent}
                        branch={branches.get(r.agent.id)}
                        tokens={tokens.get(r.agent.id)}
                        navDigit={digits.get(r.agent.id)}
                        depth={rowDepth(r)}
                        waitsFor={r.waitsFor}
                        checks={r.checks}
                        conductor={r.conductor}
                        brainstormRun={r.brainstormRun}
                        pair={r.pair}
                        picks={picksFor(r.agent.id)}
                        inCouncil={seated.has(r.agent.id)}
                        where={r.where ?? bubbleWhere(r.bubbleOf)}
                        moved={mode === "work" && movedByHand(blockPlaces, r.agent.transcriptPath)}
                        inHandBlock={inHandBlock.has(r.agent.id)}
                    />
                );
                break;
            case "check":
                key = r.agent.id;
                body = (
                    <StageRow
                        model={model}
                        agent={r.agent}
                        stageRole={r.stageRole}
                        outcome={CHECK_OUTCOME[r.state]}
                        verdict={r.state}
                        navDigit={digits.get(r.agent.id)}
                        depth={r.depth}
                    />
                );
                break;
            case "lead":
                key = r.agent.id;
                body = (
                    <ParentRow
                        model={model}
                        agent={r.agent}
                        branch={branches.get(r.agent.id)}
                        tokens={tokens.get(r.agent.id)}
                        lead={{ run: r.run, open: r.open, live: r.live }}
                        navDigit={digits.get(r.agent.id)}
                        depth={rowDepth(r)}
                        picks={picksFor(r.agent.id)}
                        inCouncil={seated.has(r.agent.id)}
                        where={r.where}
                        moved={mode === "work" && movedByHand(blockPlaces, r.agent.transcriptPath)}
                        inHandBlock={inHandBlock.has(r.agent.id)}
                    />
                );
                break;
            case "run":
                key = `run-${r.run.runId}`;
                body = (
                    <RunRow
                        model={model}
                        run={r.run}
                        open={r.open}
                        live={r.live}
                        // a nested run sits in its conductor's folder, which already names the project
                        project={flatHeads && rowDepth(r) === 0 ? r.project : undefined}
                        depth={r.depth}
                    />
                );
                break;
            case "worker":
                key = r.agent?.id ?? `task-${r.run.runId}-${r.task.id}`;
                body = (
                    <WorkerRow
                        model={model}
                        run={r.run}
                        task={r.task}
                        agent={r.agent}
                        gate={r.gate}
                        nested={r.nested}
                        extras={r.nested ? undefined : { count: r.extras ?? 0, open: r.extrasOpen ?? false }}
                        navDigit={r.agent != null ? digits.get(r.agent.id) : undefined}
                        tokens={r.agent != null ? tokens.get(r.agent.id) : undefined}
                        depth={r.depth}
                    />
                );
                break;
            case "stage":
                key = r.agent.id;
                body = (
                    <StageRow
                        model={model}
                        agent={r.agent}
                        stageRole={r.stageRole}
                        outcome={r.outcome}
                        navDigit={digits.get(r.agent.id)}
                        lens={r.lens}
                        depth={r.depth}
                    />
                );
                break;
            case "final":
                // the stage's own key before a verifier stands for it, then the session's
                key = r.agent?.id ?? `final-${r.run.runId}`;
                body = <FinalRow model={model} run={r.run} agent={r.agent} depth={r.depth} />;
                break;
            case "done":
                key = `done-${r.run.runId}`;
                body = (
                    <FoldRow
                        fold="done"
                        depth={r.depth}
                        glyph={
                            r.failed > 0 ? (
                                <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-error" />
                            ) : (
                                <Check size={11} aria-hidden className="text-success" />
                            )
                        }
                        label={[
                            r.count > 0 ? `${r.count} done` : "",
                            r.stages > 0 ? `${r.stages} ${r.stages === 1 ? "review" : "reviews"}` : "",
                            r.failed > 0 ? `${r.failed} failed` : "",
                        ]
                            .filter(Boolean)
                            .join(" · ")}
                        open={r.open}
                        onToggle={() => toggleRunDoneOpen(r.run.runId, r.open, r.count)}
                    />
                );
                break;
            case "queued":
                key = `queued-${r.run.runId}`;
                body = (
                    <FoldRow
                        fold="queued"
                        depth={r.depth}
                        glyph={<span className="h-[7px] w-[7px] shrink-0 rounded-full border border-muted" />}
                        label={`${r.count} queued`}
                        open={r.open}
                        onToggle={() => toggleRunQueuedOpen(r.run.runId)}
                    />
                );
                break;
        }
        // the name box of a new block, right above the row of the agent whose menu opened it (By work only: the menu offers it
        // nowhere else, and a mode change leaves the box behind)
        const newBlockHere =
            mode === "work" &&
            (r.kind === "parent" || r.kind === "lead") &&
            newBlockAt != null &&
            newBlockAt.agentId === r.agent.id &&
            renamingRow === newBlockId(r.agent.id);
        // layout="position" so a subagent expand doesn't scale-distort the row — only its
        // position animates on reflow. Must be the direct AnimatePresence child: popLayout
        // measures it via ref to pop an exiting row out of flow (else its space lingers).
        return (
            <motion.div
                key={key}
                layout="position"
                className={cn("relative", rowIndent(filtered))}
                style={blockLevelPad(level, levelBase)}
                data-block-level={level > 0 ? level : undefined}
                data-spot={spot}
                variants={blockShut(foldVariants(foldAt[i], cardVariants), r)}
                custom={fold}
                initial={foldIn(i) ? "foldIn" : entranceIds.has(key) ? "initial" : false}
                animate={shut?.[i] ? "shut" : "animate"}
                exit="exit"
            >
                {level > 0 ? <BlockGuides level={level} base={levelBase} /> : null}
                <AnimatePresence initial={false}>
                    {newBlockHere ? <NewBlockRow key="new-block" at={newBlockAt} /> : null}
                </AnimatePresence>
                {gaps(i)}
                {dragHandle(r, body)}
            </motion.div>
        );
    };

    // Whether a block's divider has a menu (spec D9): a label block always (Rename), an initiative's block when it has
    // somewhere to move into; Other and Boards never.
    function offersBlockMenu(key: string): boolean {
        return isLabelBlock(key) || (key.startsWith(EFFORT_PREFIX) && moveIntoTargets(rows, key).length > 0);
    }

    // Move into…: the block `key` becomes a child block of `parent`, which stays a block of its own (a merge folds it away). The
    // target and every folded block above it open first (the links say who is above), so the moved block stays in view: a block
    // that vanished under a fold after a pick would read as lost.
    function moveBlockIntoOpen(key: string, parent: string): void {
        const folded = globalStore.get(collapsedBlocksAtom);
        const links = globalStore.get(blockParentsAtom);
        const open = folded.filter((k) => !isInsideBlock(links, parent, k));
        if (open.length !== folded.length) {
            globalStore.set(collapsedBlocksAtom, open);
        }
        void moveBlockInto(key, parent);
    }

    // A work block's divider menu: a label block's Rename (the name edited in place) and Merge into…, which folds the block
    // into another one, an initiative's too (Other is no target); and, for either kind, Move into…, which keeps the block as
    // a child block of another one (its own children and everything under them go with it). An initiative's block has Move
    // into… only: its title is the initiative's, and a merge folds a label away. Other and Boards have no menu.
    function openBlockMenu(block: DividerBlock, e: React.MouseEvent): void {
        const label = isLabelBlock(block.key);
        const into = label ? mergeTargets(rows, block.key) : [];
        const nest = moveIntoTargets(rows, block.key);
        const items: ContextMenuItem[] = [
            ...(label
                ? [
                      {
                          label: "Rename",
                          icon: <Pencil size={15} />,
                          click: () => globalStore.set(renamingRowAtom, blockRenameId(block.key)),
                      },
                  ]
                : []),
            ...(into.length > 0
                ? [
                      {
                          label: "Merge into…",
                          icon: <ArrowRight size={15} />,
                          submenu: into.map((t) => ({
                              label: t.label,
                              click: () => void mergeBlockLabels(block.key, t.key),
                          })),
                      },
                  ]
                : []),
            ...(nest.length > 0
                ? [
                      {
                          label: "Move into…",
                          icon: <FolderInput size={15} />,
                          submenu: nest.map((t) => ({
                              label: t.label,
                              attrs: { "data-move-into": t.key },
                              click: () => moveBlockIntoOpen(block.key, t.key),
                          })),
                      },
                  ]
                : []),
        ];
        if (items.length > 0) {
            ContextMenuModel.getInstance().showContextMenu(items, e);
        }
    }

    return (
        <div
            ref={treeRef}
            data-agent-tree
            data-spot-region="tree"
            data-agent-selecting={sel.mode ? "" : undefined}
            // focusable from code, in select mode only: the mode takes the focus here, where the tree owns its keys (Escape
            // leaves it). Not outside it, where a press on a row would move the focus to the tree instead of letting it go
            tabIndex={sel.mode ? -1 : undefined}
            data-owns-keys={sel.mode ? "" : undefined}
            onMouseDownCapture={() => {
                const el = document.activeElement;
                focusOutside.current = el instanceof HTMLElement && !treeRef.current?.contains(el) ? el : null;
            }}
            onKeyDown={(e) => {
                // an open context menu (a picked row's) takes its Escape to close, and the picks stay
                if (sel.mode && e.key === "Escape" && !e.defaultPrevented && globalStore.get(contextMenuAtom) == null) {
                    e.preventDefault();
                    e.stopPropagation();
                    leaveSelect();
                }
            }}
            // a row that goes from under the pointer fires no leave of its own: leaving the tree clears its light
            onPointerLeave={() => {
                globalStore.set(hoveredOriginAtom, null);
                globalStore.set(hoveredAgentAtom, null);
            }}
            // one fixed width, whichever row fields are on (AGENT_TREE_PX in rowfields.ts)
            style={{ width: AGENT_TREE_PX }}
            className="relative isolate flex shrink-0 select-none flex-col border-r border-border bg-surface outline-none"
        >
            <PanelWeb region="tree" />
            <TreeSpider sensing={asking > 0} />
            {/* select mode's bar heads the tree, above the pinned block, and opens and folds on the spring */}
            <AnimatePresence initial={false}>
                {barActions != null ? (
                    <motion.div key="select-bar" {...selectBarMotion} className="flex-none">
                        <SelectBar
                            count={livePicked.length}
                            canDiscuss={barActions.seats.length > 0}
                            canPair={barActions.pair != null}
                            canClose={barActions.closable.agents.length + barActions.closable.runs.length > 0}
                            onDiscuss={() => {
                                const seats = barActions.seats;
                                leaveSelect();
                                showCouncilSetupWithAgents(seats, model);
                            }}
                            onPair={() => {
                                const pair = barActions.pair;
                                if (pair != null) {
                                    focusBeforeMenu.current = treeRef.current;
                                    setPairing({ worker: pair.worker, judge: pair.judge });
                                }
                            }}
                            onClose={() => closePicked(barActions.closable)}
                            onDone={leaveSelect}
                        />
                    </motion.div>
                ) : null}
            </AnimatePresence>
            {/* no New agent button here: the app bar's is always on screen above it. History, the Canvas gallery and the
                councils' list are the Library surface's tabs, not rows of this tree */}
            {/* By work and No grouping: the pinned agents stand still at the rail's top, in a block with its own background and a
                rule under it, and the list scrolls in a part of its own below. The block is never more than a third of the
                rail (max-h as a share of it, no measuring): with more rows than that it scrolls inside itself. By project
                has no pinned block and one scroll area: its pins stand at the top of their folders */}
            {/* the block opens and folds on the spring as the first pin comes and the last goes (springFoldHeight clips only
                while it moves, so the inner scroller keeps its own overflow); it is a flex column so the scroller shrinks
                to the block's max-h and scrolls inside it */}
            <AnimatePresence initial={false}>
                {pinnedCount > 0 ? (
                    <motion.div
                        key="pinned-block"
                        data-agent-pinned-block
                        {...pinnedBlockMotion}
                        // the rule under it closes the pinned block while rows follow it, so the rows after it (a
                        // council, a queued plan, a split …) never read as pinned
                        className={cn(
                            "flex max-h-[33%] flex-none flex-col bg-surface-raised",
                            rows.length > pinnedCount && "border-b border-border"
                        )}
                    >
                        <div
                            data-agent-pinned-scroll
                            {...gapDropZone}
                            className="min-h-0 overflow-y-auto px-[8px] pb-[4px]"
                        >
                            <PinnedHeader count={pinCount(pinMarks, agents)} />
                            <div key={mode} data-agent-pinned-rows className="relative">
                                <MotionConfig reducedMotion="user">
                                    <AnimatePresence mode="popLayout" initial={false} custom={fold}>
                                        {rows.slice(0, pinnedCount).map((r, i) => renderRow(r, i))}
                                    </AnimatePresence>
                                </MotionConfig>
                            </div>
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
            {/* the scroller sits in a frame of its own, which the "asking" jump's pills stand on (AskingJump): they stay at
                its edges while the rows scroll under them */}
            <div data-agent-scroll-frame className="relative flex min-h-0 flex-1 flex-col">
                <div
                    ref={scrollRef}
                    data-agent-scroll
                    {...gapDropZone}
                    className="min-h-0 flex-1 overflow-y-auto p-[8px]"
                >
                    {/* the rows are this wrapper's direct children (AnimatePresence renders no element); relative so popLayout
                    pops an exiting row out of flow in this wrapper's own coordinates */}
                    {/* key={mode}: a switch between By work, No grouping and By project remounts the list, so no row slides to its new
                    place (initial={false} plays no entrance), and MotionConfig has rows stand still under reduced motion */}
                    <div
                        key={mode}
                        ref={activeRowsRef}
                        data-agent-active-rows
                        data-tree-mode={mode}
                        className="relative"
                    >
                        <MotionConfig reducedMotion="user">
                            <AnimatePresence mode="popLayout" initial={false} custom={fold}>
                                {rows.slice(pinnedCount).map((r, i) => renderRow(r, pinnedCount + i))}
                            </AnimatePresence>
                        </MotionConfig>
                    </div>
                    {rows.length === 0 ? (
                        <div data-spot="tree" className="px-[10px] py-[6px] text-[12px] text-muted">
                            {filtered ? `No agents running in ${filter}` : "No agents running"}
                        </div>
                    ) : null}
                    {elsewhere.agents > 0 ? (
                        <ElsewhereRow model={model} agents={elsewhere.agents} asking={elsewhere.asking} />
                    ) : null}
                    {/* the person's other machines on the tailnet, after everything of this one (peerblockview.tsx) */}
                    <PeerBlocks model={model} />
                </div>
                <AskingJump model={model} scrollRef={scrollRef} rowsRef={activeRowsRef} waitKey={waitKey} />
            </div>
            <AnimatePresence>
                {pairing != null && treeRef.current != null ? (
                    <PairSheet
                        key="pair-sheet"
                        model={model}
                        anchor={treeRef.current}
                        picked={pairing}
                        onClose={closePairSheet}
                        onPaired={openPaired}
                    />
                ) : null}
            </AnimatePresence>
        </div>
    );
});

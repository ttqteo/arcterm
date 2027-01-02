// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { openBugReport } from "@/app/cockpit/bugreportstore";
import { startCleanSlate } from "@/app/cockpit/cleanslateactions";
import { reopenClosedAgent } from "@/app/cockpit/cockpit-actions";
import { peekClickLabel } from "@/app/cockpit/ctrlheld";
import { openNewNote } from "@/app/cockpit/quicknote";
import { cheatsheetOpenAtom } from "@/app/cockpit/shortcuts-cheatsheet";
import { openSidecar } from "@/app/cockpit/sidecaropen";
import { escapeMenusOpenAtom } from "@/app/hook/useEscapeClose";
import { anyModalOpen } from "@/app/modals/modalstack";
import { globalStore } from "@/app/store/jotaiStore";
import { activeNavOrder } from "@/app/view/agents/activenav";
import { closeAgentChord, confirmCloseSession } from "@/app/view/agents/agentactions";
import { centerModeAtom, leaveCenter } from "@/app/view/agents/agentcenter";
import { getProcExitAtom } from "@/app/view/agents/agentcontrollerstore";
import {
    openRailCouncil,
    openRailFiles,
    toggleRailFilesTree,
    toggleRailInitiative,
} from "@/app/view/agents/agentrailstore";
import { AgentsViewModel, RAIL_ORDER, SURFACE_ORDER, type SurfaceKey } from "@/app/view/agents/agents";
import { AGENT_DIGITS } from "@/app/view/agents/agentsidebarmodel";
import { answerDigitTarget, canSubmitAsk, moveCursor, type AgentVM } from "@/app/view/agents/agentsviewmodel";
import { setAgentView, type AgentView } from "@/app/view/agents/agentview";
import {
    checkMain,
    checkReview,
    OPTION_KEYS,
    optionLetter,
    paneBack,
    paneView,
    pickableOptions,
    procExited,
    type BrainstormAction,
    type ReviewRow,
} from "@/app/view/agents/brainstormmodel";
import { brainstormTalks, leaveDesign, showBrainstorm } from "@/app/view/agents/brainstormroute";
import { sendBrainstorm } from "@/app/view/agents/brainstormsend";
import {
    focusedBrainstorm,
    moveReviewCursor,
    openBrainstormBoard,
    openBrainstormDesign,
    shownBrainstormFile,
    stepBrainstormBoard,
    toggleReviewRow,
} from "@/app/view/agents/brainstormstore";
import {
    cancelCleanup,
    cancelScan,
    canvasGalleryAtom,
    closeCanvas,
    closeLinkPicker,
    moveCleanupCards,
    moveGalleryCards,
    openCursorCanvas,
    stepViewerBoard,
    toggleCleanupCursor,
} from "@/app/view/agents/canvasgallerystore";
import { paneState } from "@/app/view/agents/canvasmodel";
import { focusedCanvas, focusedCanvasMode, setMarking, stepCanvasBoard } from "@/app/view/agents/canvasstore";
import { activeChannelRunsAtom } from "@/app/view/agents/channelsstore";
import { focusReadEscapeTarget } from "@/app/view/agents/chatfocusread";
import {
    chatFocusReadIdsAtom,
    conversationShown,
    DOC_READER_PREFIX,
    docFocusReadOnAtom,
    FOCUS_READ_KEYS,
    focusConversation,
    focusedConversationAgent,
    focusedDoc,
    focusedDocReader,
    focusReaderOf,
    focusReadOn,
    setDocFocusReadOn,
    setFocusReadOn,
} from "@/app/view/agents/chatfocusreadstore";
import { focusChatBox, hasChatBox, interruptChat } from "@/app/view/agents/chatinsert";
import { CHAT_JUMP_KEYS, jumpChatToLatest } from "@/app/view/agents/chatjump";
import { cellView, cellViewOptions, chatCapable, nextCellView } from "@/app/view/agents/chatmode";
import { getChatMode, selectCellView } from "@/app/view/agents/chatmodestore";
import {
    chatInCentreAtom,
    chatSpotlightOnAtom,
    setSpotlightOn,
    SPOTLIGHT_KEYS,
} from "@/app/view/agents/chatspotlightstore";
import { liveJudgeAtom, runLiveJudge } from "@/app/view/agents/chatsuggeststore";
import { altChordFocusOk, chatTypingAgent } from "@/app/view/agents/chattypingtarget";
import { leavingTabsAtom } from "@/app/view/agents/closingstore";
import { sendPendingComments } from "@/app/view/agents/commentsend";
import { loadCommitList } from "@/app/view/agents/commitstore";
import { sideJumpTarget, type CompareRow } from "@/app/view/agents/comparerows";
import {
    compareOnAtom,
    compareRefsAtom,
    compareSelectionAtom,
    leaveCompare,
    setCompareRefs,
    swapCompareRefs,
} from "@/app/view/agents/comparestore";
import { canDrive } from "@/app/view/agents/consumers";
import { moveIdea } from "@/app/view/agents/councilchatmodel";
import { councilChatNavAtom } from "@/app/view/agents/councilchatnav";
import { commentOnSelection } from "@/app/view/agents/diffcommentlayer";
import { panelFoldedAtom, panelTabAtom } from "@/app/view/agents/difflayout";
import { gotoChange } from "@/app/view/agents/diffnav";
import { diffWrapPathAtom, ignoreWsAtom, splitAvailableAtom, splitViewAtom } from "@/app/view/agents/diffoptions";
import { parseDocReview } from "@/app/view/agents/docreview";
import { focusedDocReview, openReview, stepDocReviewTab } from "@/app/view/agents/docreviewstore";
import { doneSuggestion } from "@/app/view/agents/donesuggest";
import { filesStateAtom, reloadChanges } from "@/app/view/agents/filesstore";
import { collapsedDirsAtom, expandToShow, listOrder, stepInList, treeModeAtom } from "@/app/view/agents/filetree";
import { minimizeRequested, toggleFloat } from "@/app/view/agents/floatstore";
import { stepFrom, switchFocus } from "@/app/view/agents/focusswitch";
import {
    clearHistoryFilters,
    graphOnAtom,
    historyFiltersAtom,
    historyScrollAtom,
    refreshHistory,
} from "@/app/view/agents/githistorystore";
import { GRID_LAYOUTS } from "@/app/view/agents/gridlayouts";
import { applyGridLayout, canApplyLayout, canSwapCells, swapGridCells } from "@/app/view/agents/gridlayoutstore";
import { canHandToPhone } from "@/app/view/agents/handtophone";
import { anyFilterActive } from "@/app/view/agents/historyquery";
import { openInitiativeLinkPicker } from "@/app/view/agents/initiativepopover";
import { isTextKey } from "@/app/view/agents/keytipmodel";
import { openLauncher, type LauncherModel } from "@/app/view/agents/launcherstore";
import { activeReviewKeyAtom, canSendKey, lineReviewsAtom } from "@/app/view/agents/linecommentstore";
import { canApply, cardKeyAction, isPending, memoryCard, stepChange, stepQueue } from "@/app/view/agents/memorymodel";
import {
    decideMemory,
    memoryBusyAtom,
    memorySelectedChangeAtom,
    memorySelection,
    memoryViewOf,
    selectMemoryChange,
    shownCard,
    type MemVerdict,
} from "@/app/view/agents/memorystore";
import { openNewCouncil } from "@/app/view/agents/newcouncil";
import { stopPeer } from "@/app/view/agents/peeracts";
import { peerBoxId } from "@/app/view/agents/peerblock";
import { peerSelAtom, peerWorkingAtom } from "@/app/view/agents/peerblockstore";
import { canRequest } from "@/app/view/agents/proseanchor";
import { changesShownAtom, stepChangesHunk } from "@/app/view/agents/railchangesstore";
import { commentOnRailSelection } from "@/app/view/agents/railcommentlayer";
import { agentCouncilNow } from "@/app/view/agents/railcouncilstore";
import { boardOwnerKey } from "@/app/view/agents/railowner";
import {
    dockedTerminalAtom,
    railCwdsAtom,
    railVisibleAtom,
    terminalDockFoldedAtom,
    terminalFullscreenAtom,
} from "@/app/view/agents/railstore";
import { toggleHandToPhone } from "@/app/view/agents/remotestore";
import { activeReviewAtom, toggleOpenFile } from "@/app/view/agents/reviewmarks";
import { cancelReview, openReview as openSidebarReview } from "@/app/view/agents/reviewstore";
import { renamingRowAtom } from "@/app/view/agents/rowrenameatom";
import { resolveActiveRunId } from "@/app/view/agents/runmodel";
import { runQueueAtom } from "@/app/view/agents/runqueuestore";
import { shipOffer } from "@/app/view/agents/shipmodel";
import { shipAgent, shipGitAtom } from "@/app/view/agents/shipstore";
import { backgroundTasksByIdAtom, focusSubagentAtom } from "@/app/view/agents/subagentsstore";
import { closeSwitcher, switcherKey, tabSwitcherAtom } from "@/app/view/agents/tabswitcherstore";
import { openToolPicker } from "@/app/view/agents/toolsstore";
import { runningBackgroundTasks } from "@/app/view/agents/transcriptprojection";
import { chatReadyFor } from "@/app/view/agents/transcriptviewcache";
import { toggleTranslate } from "@/app/view/agents/translatestore";
import { unreadAgentsAtom } from "@/app/view/agents/unreadagentsstore";
import { LIST_COLLAPSED_ROWS } from "@/app/view/agents/usageattribution";
import { usageBackStep } from "@/app/view/agents/usagenav";
import { usageLensAtom, usageListShownAtom, usageWorkItemAtom, usageWorkScopeAtom } from "@/app/view/agents/usagestore";
import { panelShownFoldedAtom, refreshSidebar } from "@/app/view/agents/worktreesidebarstore";
import { boardPanelAtom } from "@/app/view/boards/boardbubblesstore";
import { treeFoldedAtom } from "@/app/view/boards/boardsplitstore";
import { toggleBlame } from "@/app/view/code/codeblamestore";
import { projectComments } from "@/app/view/code/codereview";
import { codeReviewsAtom, codeReviewSendOpenAtom, startComment } from "@/app/view/code/codereviewstore";
import { codeSearchModeAtom } from "@/app/view/code/codesearchstore";
import { toggleSide } from "@/app/view/code/codeside";
import {
    caretWord,
    codeCursorAtom,
    codePlainAtom,
    codeProjectAtom,
    codeRowsAtom,
    codeTreeFocusedAtom,
    confirmDelete,
    cycleDiff,
    findReferences,
    goBack,
    goForward,
    goToDefinition,
    openPath,
    refreshIndex,
    saveCurrent,
    startCreate,
    startRename,
    toggleDir,
} from "@/app/view/code/codestore";
import { treeKeyAction, type TreeKey } from "@/app/view/code/codetreekeys";
import { toggleCodeWrap, toggleWrap } from "@/app/view/code/codewrap";
import { autonomyPanelOpenAtom } from "@/app/view/jarvis/autonomyladder";
import { COMPOSER_FIELDS, COMPOSER_SELECTOR } from "@/app/view/jarvis/composerkey";
import { councilSheetAtom } from "@/app/view/jarvis/councilsheetstore";
import { togglePin } from "@/app/view/jarvis/effortstore";
import { finalShotsViewerOpenAtom } from "@/app/view/jarvis/finalshotsstore";
import { chunkViewOpenAtom, initiativeSheetOpenAtom, sheetChunkMoveAtom } from "@/app/view/jarvis/initiativesheetstore";
import {
    briefCursorInitiativeAtom,
    briefPeekRecordAtom,
    chunkMoveAtom,
    trackerMenuAtom,
} from "@/app/view/jarvis/jarvisstore";
import { activeRunIdAtom, activeSubjectAtom, setActiveRunId } from "@/app/view/jarvis/jarvissubjectstore";
import { tourAtom } from "@/app/view/jarvis/jarvistourstore";
import { peekTarget } from "@/app/view/jarvis/openref";
import { openPetPeek, peekChordActive } from "@/app/view/jarvis/peekstore";
import { petPeekOpenAtom } from "@/app/view/jarvis/petstore";
import { backToOrigin } from "@/app/view/jarvis/returnsurface";
import {
    enterReview,
    exitReview,
    markReviewedAndAdvance,
    moveReview,
    reviewModeAtom,
    reviewQueueAtom,
} from "@/app/view/jarvis/reviewstore";
import { closeRunReview, foldCursorRow, runReviewOpenAtom, tickCursorRow } from "@/app/view/jarvis/runreviewstore";
import {
    leaveLibraryDetail,
    LIBRARY_TABS,
    libraryConvViewAtom,
    libraryTabAtom,
    showLibrary,
    showLibraryCouncils,
    type LibraryTab,
} from "@/app/view/library/librarystore";
import { dagModalStateAtom } from "@/app/view/orchestrate/dagmodalstate";
import { studyTourAtom } from "@/app/view/study/studytourstore";
import { focusedTerminalBlockId, redrawTerminal } from "@/app/view/term/termwrap";
import { isMacOS } from "@/util/platformutil";
import { fireAndForget } from "@/util/util";
import type { MutableRefObject } from "react";
import { ownsKeys } from "./dispatcher";
import { listNavAtom } from "./listnav";
import type { Binding, KeyContext } from "./types";

function focusCodeSidebarOpener(): boolean {
    const opener = document.querySelector<HTMLButtonElement>('button[aria-label^="Expand Code sidebar"]');
    if (opener == null || opener.classList.contains("hidden")) {
        return false;
    }
    opener.focus();
    opener.click();
    return true;
}

function focusCodeTree(): void {
    const tree = document.querySelector<HTMLElement>("[data-code-tree]");
    if (tree != null && tree.closest(".hidden") == null) {
        tree.focus();
    }
}

// the file tree on the Files tab, opening a collapsed sidebar first
function focusCodeTreeFromAnywhere(): void {
    globalStore.set(codeSearchModeAtom, "files");
    // a DOM read in `run` is the established convention here (see files:compare)
    if (focusCodeSidebarOpener()) {
        window.requestAnimationFrame(focusCodeTree);
        return;
    }
    focusCodeTree();
}

function focusCodeSearchInput(): void {
    const input = document.querySelector<HTMLInputElement>("[data-code-search-input]");
    if (input != null) {
        input.focus();
        input.select(); // typing replaces the last query, as in every editor's search box
    }
}

// g-leader surface teleports (collision-free letters; see design spec). Conversation History, the Canvas gallery and Boards are
// tabs of the Library surface, not surfaces, so each target carries its own id (What's new's Try it links name them) and the
// opener that shows its tab; `g l` opens Library on the tab it was left on. `g o` keeps its Councils id and opens
// Conversations with the Council chip on (councils are no longer a tab).
const GO_TARGETS: {
    letter: string;
    surface: SurfaceKey;
    label: string;
    id?: string;
    open?: (model: AgentsViewModel) => void;
}[] = [
    { letter: "c", surface: "cockpit", label: "Cockpit (home)" },
    { letter: "a", surface: "agent", label: "Agent" },
    { letter: "j", surface: "jarvis", label: "Jarvis (projects, records, recall)" },
    { letter: "l", surface: "library", label: "Library (conversations, canvases, boards)" },
    {
        letter: "s",
        surface: "library",
        label: "Conversation History",
        id: "go:history",
        open: (m) => showLibrary(m, "conversations"),
    },
    {
        letter: "v",
        surface: "library",
        label: "Canvas gallery",
        id: "go:canvases",
        open: (m) => showLibrary(m, "canvases"),
    },
    {
        letter: "o",
        surface: "library",
        label: "Councils (in Conversations)",
        id: "go:councils",
        open: (m) => showLibraryCouncils(m),
    },
    {
        letter: "d",
        surface: "library",
        label: "Boards",
        id: "go:boards",
        open: (m) => showLibrary(m, "boards"),
    },
    { letter: "f", surface: "files", label: "Diff" },
    { letter: "u", surface: "usage", label: "Usage" },
    // `g s` is Conversation History, so Study takes `e`, for English
    { letter: "e", surface: "study", label: "Study (English progress, words)" },
    { letter: "b", surface: "code", label: "Code (browse source)" },
    { letter: ".", surface: "setup", label: "Setup (instructions, skills, tools)" },
    { letter: ",", surface: "settings", label: "Settings" },
];

// Posture guard for keys that reach the cockpit rather than the focused agent. Leader-aware: once a
// leader is active the dispatcher consumes the keystroke and it never reaches the agent, so "focus is
// in a text field" has already been overridden by a deliberate chord. In the TUI with no leader,
// editable is true and leader is null — behavior is bit-for-bit what it was before.
const navigate = (ctx: KeyContext) => (!ctx.editable || ctx.leader != null) && !ctx.modalOpen;

// For Escape-keyed bindings only. Escape must never activate while a text field or the terminal holds
// focus: jarvis:blur-composer claims Escape in exactly that posture, and two active claims on one key
// is what assertNoConflicts exists to catch. During leader mode the matcher intercepts Escape ahead of
// any binding (matcher.ts), so nothing is lost by keeping these strict.
const navigateStrict = (ctx: KeyContext) => !ctx.editable && !ctx.modalOpen;

// Deep (non-home) surfaces whose Escape returns to the Cockpit. Excludes cockpit (already home), agent
// (owns Escape via buildAgentBindings: exit fullscreen / back), and settings. Library's Escape is its Back while a canvas,
// a session, a run, a council or a pair is open in it (libraryOpen), and navigates only from its lists.
const ESC_HOME_SURFACES = new Set<SurfaceKey>(["jarvis", "files", "usage", "study", "code", "library"]);

// What Library has open past its lists, whichever tab shows: a canvas, clean up or the version scan's review in the gallery
// (its card grid is the gallery at rest), and on Conversations a session, a run or a pair (`detail`) or a council (`council`,
// which keeps the council's own keys, and whose Escape stands down while the council's panel holds it). Each says so in its
// own atom and only on its own tab. A when() reads them straight from globalStore: the dispatcher re-evaluates every
// predicate on each keydown, so none of them needs a subscription.
function libraryOpen(): { gallery: boolean; detail: boolean; council: boolean } {
    const tab = globalStore.get(libraryTabAtom);
    const conv = globalStore.get(libraryConvViewAtom);
    const gallery = globalStore.get(canvasGalleryAtom).view;
    return {
        gallery: tab === "canvases" && gallery !== "grid",
        detail: tab === "conversations" && conv !== "list" && conv !== "council",
        council: tab === "conversations" && conv === "council",
    };
}

// Escape on Library goes to what is open in it: the gallery's own keys (canvases:back, -scan-cancel, -cleanup-cancel),
// library:back (a session, a run, a council) or a council's open thread (council:close-thread). Only when none is open does
// it navigate (surface:back-home), so one press never means two things.
const libraryHoldsEscape = (ctx: KeyContext): boolean => {
    const open = libraryOpen();
    return ctx.surface === "library" && (open.gallery || open.detail || open.council);
};

// Escape on a deep surface navigates (back, else home) only when nothing on screen owns it.
// The autonomy panel owns Escape while it is open: closing an overlay is what the user means by
// Escape there, and navigating home instead would leave the panel open behind the Cockpit. It
// cannot claim the key itself, since this dispatcher runs on window capture, ahead of any
// handler the panel could register.
const escapeNavigates = (ctx: KeyContext): boolean =>
    navigateStrict(ctx) &&
    ESC_HOME_SURFACES.has(ctx.surface) &&
    // any open ModalShell (the Brief's Profile window, its sheet) closes on Escape itself; going
    // home instead unmounts it with its state still set, so it reopens on the way back
    !anyModalOpen() &&
    !globalStore.get(autonomyPanelOpenAtom) &&
    // and the pet's peek, for the same reason again — it is global chrome, so it can be open
    // on ANY of these surfaces, not just Jarvis
    !globalStore.get(petPeekOpenAtom) &&
    // the Diff surface's compare state owns Escape while it is on: leaving compare is what
    // Escape means there, and going home instead would strand a two-ref read behind the Cockpit
    !globalStore.get(compareOnAtom) &&
    // and Library's: an open canvas, clean up, the version scan's review, a session, a run or a council each takes the
    // press for its own Back, so one Escape never leaves the surface and steps back too
    !libraryHoldsEscape(ctx) &&
    // and with filters active, Escape clears them — the history header says so ("Clear filters", esc)
    !(ctx.surface === "files" && anyFilterActive(globalStore.get(historyFiltersAtom))) &&
    // the Brief's record peek is a ModalShell and the Brief is where every record destination
    // now lands: without this, one press closed the peek AND left the surface — and the peek's
    // own state was never cleared, so coming back showed it open again
    globalStore.get(briefPeekRecordAtom) == null &&
    // the DAG modal takes Escape itself too, and the Brief mounts it as well as Channels
    globalStore.get(dagModalStateAtom) == null &&
    // and the plan-editing menu, the innermost rung of all
    globalStore.get(trackerMenuAtom) == null &&
    // and a review pass on the Brief: Escape leaves the pass, and going home too would do both
    !(ctx.surface === "jarvis" && globalStore.get(reviewModeAtom) != null) &&
    // and any hand-rolled dropdown (useEscapeClose, Code's project picker): it closes on Escape and returns focus
    // itself, but only if this capture-phase handler leaves the key alone
    globalStore.get(escapeMenusOpenAtom) === 0;

// Usage's By work Back step while Usage shows, else null. The three atoms are read straight from globalStore: the
// dispatcher re-evaluates every predicate on each keydown, so none needs a subscription.
const usageBack = (ctx: KeyContext) => {
    const step = usageBackStep(
        globalStore.get(usageLensAtom),
        globalStore.get(usageWorkScopeAtom),
        globalStore.get(usageWorkItemAtom)
    );
    return ctx.surface === "usage" ? step : null;
};

// A key that clicks a control the surface already draws, rather than duplicating what the control knows.
// No control on screen lets the key pass.
const clickThrough = (selector: string): boolean | void => {
    const el = document.querySelector<HTMLElement>(selector);
    if (el == null) {
        return false;
    }
    el.click();
};

// The focused agent shows its brainstorm, its canvas or its Doc review in place of the terminal. An agent with a
// brainstorm never shows its canvas (agentview.ts): the brainstorm pane opens its boards.
const terminalSwapped = (model: AgentsViewModel) => {
    const brainstorm = focusedBrainstorm(model);
    return (
        brainstorm?.mode === "brainstorm" ||
        (brainstorm == null && focusedCanvasMode(model) != null) ||
        focusedDocReview(model)?.mode === "review"
    );
};

// A canvas open in Library → Canvases pages through its boards with `[` `]` as the agent's canvas does.
const galleryViewerOpen = () =>
    globalStore.get(libraryTabAtom) === "canvases" && globalStore.get(canvasGalleryAtom).view === "viewer";

// A board widened in the brainstorm's rail (BrainstormState.board, in the design or the check) is drawn from the agent's
// canvas state, so it takes the canvas's board keys: `[` `]` and ← → step its boards there. The question stays on
// screen beside it, so this only moves the board keys, not the pane's other ones.
const brainstormBoardOpen = (model: AgentsViewModel): boolean => {
    const s = focusedBrainstorm(model);
    if (s?.mode !== "brainstorm" || s.board == null) {
        return false;
    }
    const id = globalStore.get(model.focusIdAtom);
    const agent = globalStore.get(model.agentsAtom).find((a) => a.id === id);
    const exit = agent != null ? globalStore.get(getProcExitAtom(agent.blockId ?? "")) : undefined;
    const view = paneView({ ...s, file: shownBrainstormFile(s), exited: procExited(exit, agent?.sleeping) });
    return view === "design" || view === "check";
};

// The open board is being marked: the question's own keys (a letter picks an answer, the check review's j k y u
// Enter) stand down, as they do over any canvas in marking mode, so a stray key does not answer for a mark.
const brainstormBoardMarking = (model: AgentsViewModel): boolean =>
    brainstormBoardOpen(model) && focusedCanvas(model)?.marking === true;

// `[` `]` belong to the boards in canvas mode (and on a board widened in the brainstorm) and to the tabs in review mode, so
// the surface switch stands down while the focused agent shows either. The agent switches stay live: the tree stays on
// screen beside them. The rest of the brainstorm pane has no use for them, so it leaves the surface switch alone. On Library
// they are the boards' while the gallery's viewer is open, which is a clause of its own: Library has no focused agent.
const inAgentSwap = (model: AgentsViewModel, ctx: KeyContext) =>
    (ctx.surface === "agent" &&
        terminalSwapped(model) &&
        (focusedBrainstorm(model)?.mode !== "brainstorm" || brainstormBoardOpen(model))) ||
    (ctx.surface === "library" && galleryViewerOpen());

// The close-agent chord closes the tab the keys were typed in: the pane that took them (paneId), which is not the selected
// agent when they went to the terminal docked under it (terminaldock.ts); the selected agent when the pane names none. A
// plain terminal closes too, as a terminal app's tab does. Returns null when there is nothing to close.
export function closeTarget(items: AgentVM[], focusId: string | undefined, paneId?: string): AgentVM | null {
    const id = paneId || focusId;
    if (!id) {
        return null;
    }
    return items.find((x) => x.id === id) ?? null;
}

// Ctrl+Tab / Ctrl+Shift+Tab (or Option+Tab on a Mac): the tab switcher. Under another modal it stands down, but not
// under its own (the open switcher counts as one, for Escape).
function switcherBindings(model: AgentsViewModel, mod: "ctrl" | "alt"): Binding[] {
    const key = mod === "ctrl" ? "Ctrl" : "Alt";
    const suffix = mod === "ctrl" ? "" : "-alt";
    const when = (ctx: KeyContext) =>
        ctx.surface === "agent" && (!ctx.modalOpen || globalStore.get(tabSwitcherAtom) != null);
    return [
        {
            id: `switcher:next${suffix}`,
            keys: `${key}:Tab`,
            group: "Agent",
            label: "Switch tab",
            when,
            run: () => switcherKey(model, 1, mod),
        },
        {
            id: `switcher:prev${suffix}`,
            keys: `${key}:Shift:Tab`,
            group: "Agent",
            label: "Switch tab, backwards",
            when,
            run: () => switcherKey(model, -1, mod),
        },
    ];
}

// Escape on a surface: back over the jump that brought the user here, and home when there was none
function backOrHome(model: AgentsViewModel): void {
    if (!backToOrigin()) {
        globalStore.set(model.surfaceAtom, "cockpit");
    }
}

export function buildGlobalBindings(model: AgentsViewModel): Binding[] {
    // `[`/`]` cycle the rail order (RAIL_ORDER, the order the person sees, which is not the chords'). A surface outside
    // the cycle (settings) enters at an end.
    const cycleSurface = (delta: number) => {
        const cur = globalStore.get(model.surfaceAtom);
        const idx = RAIL_ORDER.indexOf(cur);
        const next =
            idx === -1
                ? RAIL_ORDER[delta > 0 ? 0 : RAIL_ORDER.length - 1]
                : RAIL_ORDER[(idx + delta + RAIL_ORDER.length) % RAIL_ORDER.length];
        globalStore.set(model.surfaceAtom, next);
    };

    const surfaceChords: Binding[] = SURFACE_ORDER.slice(0, 9).map((surface, i) => ({
        id: `surface:${surface}`,
        keys: `Mod:${i + 1}`,
        group: "Global",
        label: `Jump to ${surface}`,
        paletteHidden: true, // duplicates the go-target for the same surface, with a worse label
        run: () => globalStore.set(model.surfaceAtom, surface),
    }));

    // Alt+1..9 jump to the nth agent of the Active list, numbered as its rows are while Alt is held. Like Ctrl+Tab they
    // work from inside a terminal, and typing follows; Ctrl+1..9 stay the surfaces.
    const agentDigitChords: Binding[] = Array.from({ length: AGENT_DIGITS }, (_, i) => i + 1).map((n) => ({
        id: `agent:jump-${n}`,
        keys: `Alt:${n}`,
        group: "Agent",
        label: `Jump to agent ${n}`,
        paletteHidden: true, // a key by its position in the list, which a palette row cannot show
        when: (ctx) => ctx.surface === "agent" && !ctx.modalOpen,
        run: () => model.focusAgentAt(n),
    }));

    const goBindings: Binding[] = GO_TARGETS.map((t) => ({
        id: t.id ?? `go:${t.surface}`,
        keys: `g ${t.letter}`,
        group: "Go to",
        label: t.label,
        when: navigate,
        run: () => (t.open ? t.open(model) : globalStore.set(model.surfaceAtom, t.surface)),
    }));

    return [
        ...surfaceChords,
        ...agentDigitChords,
        ...goBindings,
        {
            id: "surface:next",
            keys: "]",
            group: "Navigation",
            label: "Next surface",
            when: (ctx) => navigate(ctx) && !inAgentSwap(model, ctx),
            run: () => cycleSurface(1),
        },
        {
            id: "surface:prev",
            keys: "[",
            group: "Navigation",
            label: "Previous surface",
            when: (ctx) => navigate(ctx) && !inAgentSwap(model, ctx),
            run: () => cycleSurface(-1),
        },
        {
            // The one search overlay. On Code it opens on the Files scope (VS Code's Ctrl+P), which is
            // where Code's own file finder folded in. Deliberately unguarded — search has to be
            // reachable from inside a text field, and a binding that always matches is also what keeps
            // WebView2's print dialog off this key. `g p` opens it too.
            id: "palette",
            keys: "Mod:p",
            group: "Global",
            label: "Search (files on Code)",
            paletteHidden: true, // a palette row that opens the palette
            run: () => globalStore.set(model.paletteOpenAtom, (v) => !v),
        },
        {
            // Documentation only: matcher.ts LEADER_ALIASES performs the leader entry, because the
            // dispatcher owns leader state and a binding cannot set it. This exists so the Shift+? cheat
            // sheet can advertise the chord. Same shape as the cockpit-grid documentation bindings.
            // The matcher checks LEADER_ALIASES ahead of the singles pass, so this never wins the key.
            id: "leader:enter",
            keys: "Mod:g",
            group: "Navigation",
            label: "Go to… (works inside the agent terminal too)",
            paletteHidden: true, // a palette row for a key the palette itself would swallow
            // The only way into the go-to leader: a bare `g` opens nothing (matcher.ts), so the cheat sheet
            // lists this chord whenever no modal covers the window. The `when` is presentation only; the
            // matcher opens the leader from this chord regardless.
            when: (ctx) => !ctx.modalOpen,
            run: () => false, // never consume — the matcher already handled it
        },
        {
            // The creature's peek: what is waiting on you, with what settles it. Otherwise only a click or a Tab
            // onto the sprite reaches it. Inactive while it is open, which counts as a modal (dispatcher.ts).
            id: "go:waiting",
            keys: "g w",
            group: "Go to",
            label: "What's waiting (Jarvis peek)",
            when: navigate,
            run: () => openPetPeek(),
        },
        {
            // The same peek in one chord (J for Jarvis), from inside the terminal too; the creature shows a J while
            // Mod is held. The palette keeps showing g w, its label twin (palette-commands.ts chordRank).
            id: "jarvis:peek",
            keys: "Mod:j",
            group: "Global",
            label: "What's waiting (Jarvis peek)",
            when: peekChordActive,
            run: () => openPetPeek(),
        },
        {
            id: "go:palette",
            keys: "g p",
            group: "Go to",
            label: "Search",
            paletteHidden: true, // a palette row that opens the palette
            when: navigate,
            run: () => globalStore.set(model.paletteOpenAtom, true),
        },
        {
            id: "new-agent",
            keys: "Mod:n",
            group: "Global",
            label: "New agent",
            // yields to an open modal: unguarded it stacked New Agent on top of whatever was already
            // open (the search palette) and pulled focus out of it
            when: (ctx) => !ctx.modalOpen,
            run: () => openLauncher(model, "agent"),
        },
        {
            // ⌘M on a Mac, Ctrl+M on Windows: from the cockpit or a float straight into Sprout, or to the Dock when
            // window:minimize says so, and folded, back out (floatstore.ts). Works from a focused terminal, like the
            // yellow button.
            id: "window:fold",
            keys: "Mod:m",
            group: "Global",
            label: "Fold the window into Sprout, or back",
            when: (ctx) => !ctx.modalOpen,
            run: () => minimizeRequested(),
        },
        {
            // Not Mod+R: on Windows that is Ctrl+R, the shell's reverse search in a focused terminal.
            id: "new-run",
            keys: "Mod:Shift:r",
            group: "Global",
            label: "New run",
            when: (ctx) => !ctx.modalOpen,
            run: () => openLauncher(model, "run"),
        },
        {
            // Setup for a new council, in the project of the agent in focus (else the first registered one). No chord: a
            // council costs several million tokens, so it is reached by name, from the palette's New council… row (which this
            // binding stands in for, palette-commands.ts START_DEFS) or `wsh ui do new-council`; the matcher skips it.
            id: "new-council",
            keys: "",
            group: "Global",
            label: "New council",
            when: (ctx) => !ctx.modalOpen,
            run: () => openNewCouncil(model),
        },
        {
            // Review the sidebar (reviewstore.ts): lands on the Agent surface and opens the page that reads every agent and
            // lets one press close the ones you pick. No chord: each open can start small-model reads, as New council costs
            // tokens and has none; it is reached by name, from the palette's "Review the sidebar" row, the app bar's Review
            // button or What's new's Try it, and the matcher skips it. Not `agent:review`: that id is the document review's
            // `r` (below), and Try it finds a binding by its id.
            id: "review-sidebar",
            keys: "",
            group: "Global",
            label: "Review the sidebar",
            when: (ctx) => !ctx.modalOpen,
            run: () => openSidebarReview(model),
        },
        {
            // Sidecar, the second window: every agent at a glance on another screen (sidecar.rs). No chord: it is opened by
            // name, from the palette's Open Sidecar row, or What's new's Try it; the matcher skips it.
            id: "open-sidecar",
            keys: "",
            group: "Global",
            label: "Open Sidecar",
            when: (ctx) => !ctx.modalOpen,
            run: () => openSidecar(),
        },
        {
            // The rail's Translate panel (translatestore.ts): opens it with the caret in the box, closes it again. A chord,
            // so it works from a focused terminal, and never a bare key, which would type into the box.
            id: "translate",
            keys: "Mod:Shift:d",
            group: "Global",
            label: "Translate",
            when: (ctx) => !ctx.modalOpen,
            run: () => toggleTranslate(),
        },
        {
            // The rail's Note button: the Note panel beside the rail, opened or closed again (quicknote.ts). A chord, so it
            // works from a focused terminal and from the panel's own box. Yields to an open modal, the palette included,
            // where the Notes scope's own "New note" row does the same.
            id: "new-note",
            keys: "Mod:Shift:n",
            group: "Global",
            label: "New note",
            paletteHidden: true, // the Notes scope's "New note" row is the same action
            when: (ctx) => !ctx.modalOpen,
            run: () => openNewNote(model),
        },
        {
            // Chat's focus read (chatfocusreadstore.ts), as the toggle beside Skim does: global across agents and
            // remembered. A chord, so it works from the chat box. Not Escape (in Chat it stops a working turn) and not
            // [ or ] (Telex rewrites them).
            id: "chat-focus-read",
            keys: FOCUS_READ_KEYS,
            group: "Global",
            label: "Focus read in Chat or a markdown Preview: one block at a time, the rest dimmed",
            when: (ctx) => !ctx.modalOpen,
            run: () => toggleFocusRead(model),
        },
        {
            // Chat spotlight (chatspotlightstore.ts), as the toggle beside Focus read does; beside Focus read's Alt+R
            id: "chat-spotlight",
            keys: SPOTLIGHT_KEYS,
            group: "Global",
            label: "Spotlight on Chat: its words white, everything around it faded",
            when: (ctx) => !ctx.modalOpen,
            run: () => toggleSpotlight(model),
        },
        {
            // Open a tool (lazygit, yazi, btop…) in the focused agent's folder, from a focused terminal too. Not bare
            // Mod+O: on Windows that is Ctrl+O, which a TUI (nano's write-out, the shell's operate-and-get-next) may take.
            id: "open-tool",
            keys: "Mod:Shift:o",
            group: "Global",
            label: "Open a tool",
            paletteHidden: true, // the palette's own "Open a tool…" row (palette-commands.ts) is the same action
            when: (ctx) => !ctx.modalOpen,
            run: () => openToolPicker(model),
        },
        {
            // Reopen the agent closed last, as a browser reopens a closed tab: asleep, its conversation back on the roster
            // (recentlyclosed.ts). A chord, so it works from inside a terminal.
            id: "reopen-agent",
            keys: "Mod:Shift:t",
            group: "Global",
            label: "Reopen the agent closed last",
            when: (ctx) => !ctx.modalOpen,
            run: () => {
                void reopenClosedAgent(model);
            },
        },
        {
            // ⌘, / Ctrl+, as in VS Code and every Mac app. A comma is no terminal key, so it is the same chord in a terminal.
            id: "settings",
            keys: "Mod:,",
            group: "Global",
            label: "Settings",
            paletteHidden: true, // duplicates the go-target for Settings
            when: (ctx) => !ctx.modalOpen,
            run: () => globalStore.set(model.surfaceAtom, "settings"),
        },
        // Ctrl+Tab opens the switcher over the terminal (tabswitcher.ts): recent first, the plain terminals among its
        // tabs, from inside a terminal too, and the same in a float, in fullscreen and in the plain surface. Like every
        // keyboard way between agents (the arrows and j/k in buildAgentBindings) it only writes focusIdAtom, which
        // AgentSurface turns into the grid rule (agentgrid.ts focusAgent): the agent's cell takes focus if it has one,
        // otherwise the agent replaces the focused cell. Nothing here knows about the grid.
        ...switcherBindings(model, "ctrl"),
        // Option+Tab too on a Mac, where nothing else takes it. Not on Windows: Alt+Tab is the system's app switcher
        // there and never reaches the window, so Ctrl+Tab alone switches.
        ...(isMacOS() ? switcherBindings(model, "alt") : []),
        {
            // the switcher's Escape keeps the tab in view; consumed, so neither the terminal nor agent:back gets it
            id: "switcher:cancel",
            keys: "Escape",
            group: "Agent",
            label: "Close the tab switcher",
            when: () => globalStore.get(tabSwitcherAtom) != null,
            run: () => closeSwitcher(),
        },
        {
            id: "close-agent",
            keys: closeAgentChord(),
            group: "Agent",
            label: "Close the agent or close the terminal in focus",
            // a chord, so it works from inside the terminal; it asks first only for a terminal, a working agent or a run
            when: (ctx) => ctx.surface === "agent" && !ctx.modalOpen,
            run: () => {
                const active = document.activeElement as HTMLElement | null;
                const paneId = active?.closest<HTMLElement>("[data-agent-terminal]")?.dataset.agentTerminal;
                const items = [...globalStore.get(model.agentsAtom), ...globalStore.get(model.terminalsAtom)];
                // pressed again before the next agent has drawn: the one it goes to, not the one already closing
                const at = paneId || globalStore.get(model.focusIdAtom);
                const closing = at != null && globalStore.get(leavingTabsAtom).has(at);
                const target = closeTarget(items, closing ? stepFrom(model) : at);
                if (target != null) {
                    confirmCloseSession(target, model, "Mod+Shift+W");
                }
            },
        },
        {
            id: "help",
            keys: "Shift:?",
            group: "Help",
            label: "Keyboard shortcuts",
            when: navigate,
            run: () => globalStore.set(cheatsheetOpenAtom, true),
        },
        {
            // Not Ctrl+Shift+B: agent:view-chord has it. A chord, so it works from inside a terminal like Ctrl+Tab; the
            // palette row opens the same box (bugreportstore.ts). It yields to an open modal:
            // the capture would hold the dialog, and the box would stack on it.
            id: "global:bug-report",
            keys: "Ctrl:Alt:r",
            group: "Help",
            label: "Báo lỗi arcterm",
            when: (ctx) => !ctx.modalOpen,
            run: () => {
                void openBugReport(model);
            },
        },
        {
            // Clean Slate (cleanslateactions.ts): stops every agent, after a confirm with the stop's own counts. A chord,
            // so it works from inside a terminal like the bug report's; it yields to an open modal, where its confirm would
            // stack on the dialog. The same row in the palette.
            id: "global:clean-slate",
            keys: "Mod:Shift:Backspace",
            group: "Global",
            label: "Clean Slate: stop every agent",
            when: (ctx) => !ctx.modalOpen,
            run: () => {
                void startCleanSlate();
            },
        },
        {
            id: "surface:back-home",
            keys: "Escape",
            group: "Navigation",
            label: "Back, else to Cockpit",
            // stands down while Usage's By work is drilled: usage:back takes the press there
            when: (ctx) => escapeNavigates(ctx) && usageBack(ctx) == null,
            run: () => backOrHome(model),
        },
        {
            id: "usage:back",
            keys: "Escape",
            group: "Navigation",
            label: "Back to the scope, else All usage",
            when: (ctx) => escapeNavigates(ctx) && usageBack(ctx) != null,
            run: (ctx) => {
                const step = usageBack(ctx);
                if (step == null) {
                    return false;
                }
                globalStore.set(usageWorkScopeAtom, step.scope);
                globalStore.set(usageWorkItemAtom, step.item);
                globalStore.set(usageListShownAtom, LIST_COLLAPSED_ROWS);
            },
        },
    ];
}

// One shared set of list-cursor bindings for the plain master-detail surfaces. Active only when the
// mounted surface has published a controller (listnav.ts) for itself and focus is not in a field.
export function buildListNavBindings(model: AgentsViewModel): Binding[] {
    const active = (ctx: KeyContext): boolean => {
        if (ctx.editable || ctx.modalOpen) {
            return false;
        }
        // a review pass on the Brief takes j, k and Enter (buildJarvisBindings) until it ends; on any other
        // surface the pass, left open behind it, owns nothing
        if (ctx.surface === "jarvis" && globalStore.get(reviewModeAtom) != null) {
            return false;
        }
        // the initiative in the Brief's sheet takes j, k and Enter for its chunks (buildInitiativeSheetBindings): the
        // page's cursor stays where it was under the sheet
        if (ctx.surface === "jarvis" && globalStore.get(initiativeSheetOpenAtom)) {
            return false;
        }
        // and a council's report in the sheet has nothing to step: the page's cursor waits under it
        if (ctx.surface === "jarvis" && globalStore.get(councilSheetAtom) != null) {
            return false;
        }
        const c = globalStore.get(listNavAtom);
        return c != null && c.surface === ctx.surface;
    };
    // ↑/↓ with focus in the Diff surface's changed-file list step through its files (changedfilelist.tsx), or in the
    // Commit tab's tick list (committab.tsx), not the history rows; j/k stay the cursor of the list on screen (the
    // history on the Log tab, the tick list on the Commit tab: filessurface.tsx listNav)
    const inFileList = () =>
        typeof document !== "undefined" &&
        document.activeElement?.closest?.("[data-file-list], [data-commit-list]") != null;
    const rowPeek = () => globalStore.get(listNavAtom)?.peekTarget?.() ?? null;
    const move = (delta: number) => {
        const c = globalStore.get(listNavAtom);
        if (c == null) {
            return;
        }
        const next = moveCursor(c.navigableIds, c.cursorId, delta);
        if (next != null) {
            c.setCursor(next);
        }
    };
    const activate = (): void | boolean => {
        const c = globalStore.get(listNavAtom);
        if (c?.activate == null) {
            return false; // no primary action for this surface — let Enter pass through
        }
        c.activate();
    };
    return [
        {
            id: "list:next-j",
            keys: "j",
            group: "Navigation",
            label: "Next item",
            when: active,
            paletteHidden: true,
            run: () => move(1),
        },
        {
            id: "list:prev-k",
            keys: "k",
            group: "Navigation",
            label: "Previous item",
            when: active,
            paletteHidden: true,
            run: () => move(-1),
        },
        {
            id: "list:next",
            keys: "ArrowDown",
            group: "Navigation",
            label: "Next item",
            when: (ctx) => active(ctx) && !inFileList(),
            paletteHidden: true,
            run: () => move(1),
        },
        {
            id: "list:prev",
            keys: "ArrowUp",
            group: "Navigation",
            label: "Previous item",
            when: (ctx) => active(ctx) && !inFileList(),
            paletteHidden: true,
            run: () => move(-1),
        },
        {
            id: "list:activate",
            keys: "Enter",
            group: "Navigation",
            label: "Open / activate item",
            when: active,
            paletteHidden: true,
            run: activate,
        },
        {
            id: "list:peek",
            keys: "Space",
            group: "Navigation",
            label: "Peek the item in the avatar popup",
            when: (ctx) => active(ctx) && rowPeek() != null,
            paletteHidden: true,
            run: () => {
                const target = rowPeek();
                if (target == null) {
                    return false;
                }
                void peekTarget(model, target);
            },
        },
    ];
}

// Run sheet ask keys: the ask card renders numbered (1-9) answer badges (channelsprimitives AskRow), but
// the digit handler used to be cockpit-only. These bindings make the badges functional on the Brief's run
// sheet, targeting the shown run's asking lead (published live via askAgentRef). Reuses answerDigitTarget +
// model.toggleAnswer/submitAnswer — no duplicated logic.
export function buildChannelsAskBindings(
    model: AgentsViewModel,
    askAgentRef: MutableRefObject<AgentVM | undefined>
): Binding[] {
    const ready = (ctx: KeyContext): boolean =>
        ctx.surface === "jarvis" && !ctx.editable && !ctx.modalOpen && askAgentRef.current != null;
    const toggleDigit = (n: number): boolean | void => {
        const agent = askAgentRef.current;
        if (agent == null) {
            return false;
        }
        const tab = globalStore.get(model.answerTabAtom)[agent.id] ?? 0;
        const target = answerDigitTarget(agent, tab, n);
        if (target == null) {
            return false; // no such option — let the key pass
        }
        model.toggleAnswer(agent.id, target.qi, target.oi);
    };
    const submit = (): boolean | void => {
        const agent = askAgentRef.current;
        if (agent == null) {
            return false;
        }
        const sel = globalStore.get(model.answerSelAtom)[agent.id] ?? {};
        const txt = globalStore.get(model.answerTextAtom)[agent.id] ?? {};
        if (!canSubmitAsk(agent.ask?.questions ?? [], sel, txt)) {
            return false; // not yet answerable — let Enter pass
        }
        model.submitAnswer(agent.id);
    };
    const digits: Binding[] = Array.from({ length: 9 }, (_, i) => i + 1).map((n) => ({
        id: `channels:answer-${n}`,
        keys: String(n),
        group: "Jarvis",
        label: `Answer option ${n}`,
        paletteHidden: true,
        when: ready,
        run: () => toggleDigit(n),
    }));
    return [
        ...digits,
        {
            id: "channels:submit",
            keys: "Enter",
            group: "Jarvis",
            label: "Submit answer",
            paletteHidden: true,
            when: ready,
            run: submit,
        },
    ];
}

// Jarvis surface keys — the surface's own controls, reachable without the mouse. Two shapes:
//   * state the registry owns outright (the run switcher)
//   * a click on a control the surface already draws (New initiative, Work on, the record band's expand)
// The second shape is deliberate. Whether a band is *expandable* is the band's own derivation from the
// run's attribution (recordbandview) and re-deriving it here would be a second source of truth that
// drifts; the button only exists when the band can open, so clicking it is exactly the mouse's contract.
// Every DOM-reaching run() returns false when its control is absent, so the key passes through rather
// than pretending to have acted.
// The jarvis surface's guard.
const onJarvis = (ctx: KeyContext) => ctx.surface === "jarvis" && !ctx.editable && !ctx.modalOpen;

export function buildJarvisBindings(model: LauncherModel): Binding[] {
    const reviewing = (ctx: KeyContext) => onJarvis(ctx) && globalStore.get(reviewModeAtom) != null;
    const reviewKey = (id: string, keys: string, label: string, run: () => void, when = reviewing): Binding => ({
        id,
        keys,
        group: "Jarvis",
        label,
        when,
        paletteHidden: true,
        run,
    });
    const reviewKeys: Binding[] = [
        reviewKey("jarvis:review-mark", "Enter", "Mark reviewed, then the next", () =>
            markReviewedAndAdvance(Date.now())
        ),
        reviewKey("jarvis:review-next-j", "j", "Next initiative in the review", () => moveReview(1)),
        reviewKey("jarvis:review-prev-k", "k", "Previous initiative in the review", () => moveReview(-1)),
        reviewKey("jarvis:review-next", "ArrowRight", "Next initiative in the review", () => moveReview(1)),
        reviewKey("jarvis:review-prev", "ArrowLeft", "Previous initiative in the review", () => moveReview(-1)),
        reviewKey(
            "jarvis:review-exit",
            "Escape",
            "Leave the review",
            exitReview,
            (ctx) => reviewing(ctx) && globalStore.get(trackerMenuAtom) == null
        ),
    ];

    // To review's sheet (runreviewsheet.tsx): t, l and Delete act on the row under its cursor (j and k are the Brief's
    // own, walking only the sheet's rows while it is open) and Esc closes it. The sheet is no dialog, so ctx.modalOpen
    // stays false under it; the launcher Start opens over it stands these down. None is a Telex key.
    const onRunReview = (ctx: KeyContext) => onJarvis(ctx) && globalStore.get(runReviewOpenAtom);
    const runReviewKey = (id: string, keys: string, label: string, run: () => boolean | void): Binding => ({
        id: `jarvis:run-review-${id}`,
        keys,
        group: "Jarvis",
        label,
        when: onRunReview,
        paletteHidden: true,
        run,
    });
    const runReviewKeys: Binding[] = [
        runReviewKey("tick", "t", "Mark the To review row under the cursor to do", tickCursorRow),
        runReviewKey("later", "l", "Keep the To review row for later", () => foldCursorRow("later")),
        runReviewKey("drop", "Delete", "Drop the To review row", () => foldCursorRow("drop")),
        runReviewKey("close", "Escape", "Close To review", closeRunReview),
    ];

    // an open status or stage menu sits above everything: Escape closes the menu and nothing else
    const trackerMenuEscape: Binding = {
        id: "jarvis:close-tracker-menu",
        keys: "Escape",
        group: "Jarvis",
        label: "Close the plan menu",
        when: (ctx) => onJarvis(ctx) && globalStore.get(trackerMenuAtom) != null,
        run: () => globalStore.set(trackerMenuAtom, null),
    };

    // Alt+↑/↓ moves the chunk under the cursor: the sheet's plan view publishes its move while the initiative is open in
    // the sheet, the Brief's in-place tracker otherwise. Both are read, so the predicate sweep (store.test.ts) sees both.
    const chunkMove = () => {
        const sheet = globalStore.get(sheetChunkMoveAtom);
        const page = globalStore.get(chunkMoveAtom);
        return globalStore.get(initiativeSheetOpenAtom) ? sheet : page;
    };

    // the run switcher, keyboard-side: the same list the Subjects column expands under the selected
    // channel, in the same order, moved with the same clamped cursor the lists use.
    const stepRun = (delta: number): boolean | void => {
        const subject = globalStore.get(activeSubjectAtom);
        if (subject?.kind !== "channel") {
            return false; // only a channel has runs to switch between
        }
        const runs = globalStore.get(activeChannelRunsAtom);
        if (runs.length < 2) {
            return false;
        }
        const cur = resolveActiveRunId(runs, globalStore.get(activeRunIdAtom)[subject.id]);
        const next = moveCursor(
            runs.map((r) => r.id),
            cur,
            delta
        );
        if (next == null || next === cur) {
            return false;
        }
        setActiveRunId(subject.id, next);
    };

    // the initiative `p` and `w` act on: the one open in the sheet, else the one under the Brief's page cursor
    const sheetInitiative = (): string | null => {
        const subject = globalStore.get(activeSubjectAtom);
        return subject?.kind === "effort" ? "effort:" + subject.id : null;
    };

    return [
        trackerMenuEscape,
        {
            id: "jarvis:new-run",
            keys: "r",
            group: "Jarvis",
            label: "New run",
            when: onJarvis,
            run: () => openLauncher(model, "run"),
        },
        {
            id: "jarvis:new-initiative",
            keys: "Shift:n",
            group: "Jarvis",
            label: "New initiative",
            when: onJarvis,
            run: () => clickThrough("[data-jarvis-new-initiative]"),
        },
        {
            id: "jarvis:work-on",
            keys: "w",
            group: "Jarvis",
            label: "Work on the initiative under the cursor, or go to its open agent",
            when: onJarvis,
            // with an initiative open in the sheet, the sheet's own Work on / Go to agent; on the page, the one under the
            // cursor (a list row draws no button, so the Brief publishes the move)
            run: () => {
                if (globalStore.get(initiativeSheetOpenAtom)) {
                    return clickThrough("[data-jarvis-initiative-sheet-head] [data-jarvis-work-on]");
                }
                const cursor = globalStore.get(briefCursorInitiativeAtom);
                if (cursor == null) {
                    return clickThrough('[data-jarvis-brief-cursor="true"] [data-jarvis-work-on]');
                }
                cursor.workOn();
            },
        },
        {
            id: "jarvis:pin-initiative",
            keys: "p",
            group: "Jarvis",
            label: "Pin or unpin the initiative under the cursor",
            when: (ctx) =>
                onJarvis(ctx) &&
                globalStore.get(reviewModeAtom) == null &&
                (globalStore.get(initiativeSheetOpenAtom) || globalStore.get(briefCursorInitiativeAtom) != null),
            run: () => {
                const oref = globalStore.get(initiativeSheetOpenAtom)
                    ? sheetInitiative()
                    : (globalStore.get(briefCursorInitiativeAtom)?.oref ?? null);
                if (oref == null) {
                    return false;
                }
                void togglePin(oref);
            },
        },
        {
            id: "jarvis:record-band",
            keys: "e",
            group: "Jarvis",
            label: "Expand / collapse the record band",
            when: onJarvis,
            run: () => clickThrough("[data-jarvis-band-toggle]"),
        },
        {
            id: "jarvis:next-run",
            keys: "Shift:j",
            group: "Jarvis",
            label: "Next run in this project",
            when: onJarvis,
            run: () => stepRun(1),
        },
        {
            id: "jarvis:prev-run",
            keys: "Shift:k",
            group: "Jarvis",
            label: "Previous run in this project",
            when: onJarvis,
            run: () => stepRun(-1),
        },
        {
            id: "jarvis:chunk-up",
            keys: "Alt:ArrowUp",
            group: "Jarvis",
            label: "Move the chunk up within its stage",
            when: (ctx) => onJarvis(ctx) && chunkMove() != null,
            run: () => chunkMove()?.("up"),
        },
        {
            id: "jarvis:chunk-down",
            keys: "Alt:ArrowDown",
            group: "Jarvis",
            label: "Move the chunk down within its stage",
            when: (ctx) => onJarvis(ctx) && chunkMove() != null,
            run: () => chunkMove()?.("down"),
        },
        {
            id: "jarvis:review",
            keys: "v",
            group: "Jarvis",
            label: "Review what changed and what sat idle",
            when: (ctx) => onJarvis(ctx) && globalStore.get(reviewModeAtom) == null,
            // the Brief publishes the queue it draws; nothing to review lets the key pass
            run: () => (enterReview(globalStore.get(reviewQueueAtom), Date.now()) ? undefined : false),
        },
        // while a pass is on, it owns j, k, Enter, the horizontal arrows and Escape (list nav and esc-home stand
        // down), and Escape leaves the pass only once the Chunk sidebar and the plan menu above it are closed
        ...reviewKeys,
        ...runReviewKeys,
        {
            id: "jarvis:focus-composer",
            keys: "i",
            group: "Jarvis",
            label: "Focus the composer",
            when: onJarvis,
            run: () => {
                const el = document.querySelector<HTMLElement>(COMPOSER_FIELDS);
                if (el == null) {
                    return false;
                }
                el.focus();
            },
        },
        {
            id: "jarvis:filter",
            keys: "/",
            group: "Jarvis",
            label: "Filter the Brief",
            when: onJarvis,
            run: () => {
                const el = document.querySelector<HTMLInputElement>("[data-jarvis-brief-filter]");
                if (el == null) {
                    return false;
                }
                el.focus();
            },
        },
        {
            id: "jarvis:blur-composer",
            keys: "Escape",
            group: "Jarvis",
            label: "Leave the composer",
            paletteHidden: true,
            // the counterpart to `i`. Guarded on editable only, so `when` stays pure; run() checks *which*
            // field has focus, because the rename box and the subject filter own their own Escape — and
            // blurring the rename box would commit the rename instead of cancelling it.
            when: (ctx) => ctx.surface === "jarvis" && ctx.editable && !ctx.modalOpen,
            run: () => {
                const el = document.activeElement as HTMLElement | null;
                if (el?.closest?.(COMPOSER_SELECTOR) == null) {
                    return false;
                }
                el.blur();
            },
        },
    ];
}

// Cockpit-grid triage keys. The rich cockpit surface handles these itself (usecockpitkeyboard.ts) —
// they need live cursor + DOM state (scroll-to, focus a row's composer) that the registry has no clean
// hold on. Registered here purely so the ONE cheat sheet (Shift+?) documents them: `run` returns false
// so the dispatcher never consumes the key — it passes through to the surface's own onKeyDown. This is
// the single source of truth for these keys' documentation (the old hand-written help overlay is gone).
export function buildCockpitBindings(): Binding[] {
    const on = (ctx: KeyContext) => ctx.surface === "cockpit" && !ctx.editable && !ctx.modalOpen;
    const doc = (id: string, keys: string, label: string): Binding => ({
        id,
        keys,
        group: "Cockpit",
        label,
        when: on,
        // documentation-only, so a palette row would be a dead button: run() deliberately performs
        // nothing, and the surface's own onKeyDown never sees a click. The cheat sheet still lists them.
        paletteHidden: true,
        run: () => false, // never consume — usecockpitkeyboard.ts performs the action
    });
    return [
        doc("cockpit:next", "j", "Next card or task row (↓ / j)"),
        doc("cockpit:prev", "k", "Previous card or task row (↑ / k)"),
        doc("cockpit:next-ask", "n", "Jump to next ask"),
        doc("cockpit:column", "h", "Other column (← → / h l); on a multi-question ask, switch question"),
        doc("cockpit:answer", "1", "Select an answer option (1–9); on a task row with no question, run its action"),
        doc(
            "cockpit:open",
            "Enter",
            "Confirm answer, else open focus; on a task row, open its worker; in Office, first open the dialog box Space offers"
        ),
        doc(
            "cockpit:peek",
            "Space",
            `Peek the agent in the avatar popup (${peekClickLabel()} a link peeks it too); in Office, Space does what Enter does`
        ),
        doc("cockpit:reply", "r", "Reply inline to the agent"),
        doc("cockpit:terminal", "t", "Open the agent's terminal"),
        doc("cockpit:background", "b", "Background the agent (keeps running)"),
        doc("cockpit:office", "o", "Switch the Cockpit between Cards and Office"),
        doc(
            "cockpit:office-walk",
            "ArrowRight",
            "Office: walk the boss (← ↑ ↓ →, Shift runs); in the dialog box ↑ ↓ move the ▶; j / k go desk by desk"
        ),
        doc("cockpit:office-big", "f", "Office: open or shut the desk's full card, in the panel on the right"),
        doc(
            "cockpit:office-floor",
            "PageUp",
            "Office: ride the lift a floor up (PageDown: down); Space at the lift opens its panel"
        ),
        doc(
            "cockpit:office-move",
            "g",
            "Office: pick up the room you are in to move it (← ↑ ↓ → a slot, PgUp PgDn a floor, Space put down, Esc cancel)"
        ),
        doc(
            "cockpit:office-menu",
            "m",
            "Office: the office menu (next Needs you, desks, Events, Cards view, all keys)"
        ),
        doc("cockpit:office-sound", "s", "Office: mute or unmute its sound (jingles, boss sounds, music)"),
    ];
}

// Usage surface: the arrows switch provider tabs and `a` runs Analyze on the Claude tab. `[` `]` stay the global
// surface switch, and the arrows are bound elsewhere only on the agent and code surfaces, so they are free here. j / k /
// Enter on the By session table come from the list nav (UsageSurface publishes its cursor). The strip, the selection
// and the Insights state live in UsageSurface, so these only call back into it; `analyze` decides for itself whether
// it applies (the Claude tab, sessions to read, not already running or held).
export function buildUsageBindings(handlers: {
    prevTab: () => void;
    nextTab: () => void;
    analyze: () => void;
}): Binding[] {
    const on = (ctx: KeyContext) => ctx.surface === "usage" && !ctx.editable && !ctx.modalOpen;
    return [
        {
            id: "usage:prev-tab",
            keys: "ArrowLeft",
            group: "Usage",
            label: "Previous provider tab",
            when: on,
            paletteHidden: true,
            run: handlers.prevTab,
        },
        {
            id: "usage:next-tab",
            keys: "ArrowRight",
            group: "Usage",
            label: "Next provider tab",
            when: on,
            paletteHidden: true,
            run: handlers.nextTab,
        },
        {
            id: "usage:analyze",
            keys: "a",
            group: "Usage",
            label: "Analyze Claude usage (Claude tab)",
            when: on,
            paletteHidden: true,
            run: handlers.analyze,
        },
    ];
}

// The guard of every Study key, the Words tab's and the Read tab's (one rule, so a copy cannot drift): on the Study
// surface, outside a text field, a modal (the Study tour counts as one) and any region that owns its keys, so the search
// box, the use-it box and the summary box keep their own keys. The one region that owns its keys and still opens it is a
// tab of the Study strip: the strip is `data-owns-keys`, so the dispatcher counts the focus on a tab as editable, but a
// click on a tab leaves the focus there and the person who just clicked it goes on with the keys. Only a `role="tab"`
// inside `[data-study-surface]` does that (not the Study rail's tabs on the Agent surface, not the Today card's select),
// and never over a modal. The strip keeps its own arrows, Home and End: no Study binding claims them.
const studyFocused = () => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null));
const studyTabFocused = () => {
    const el = studyFocused();
    return el?.getAttribute?.("role") === "tab" && el.closest?.("[data-study-surface]") != null;
};
const studyKeysOn = (ctx: KeyContext) =>
    ctx.surface === "study" && (navigate(ctx) || (!ctx.modalOpen && studyTabFocused()));

// The Study surface's Words tab (StudyWordsView activates them while it is mounted): Space shows the answer of the card
// on top, or, while the card's use-it step shows (after a Good or an Easy), skips the step and goes on to the next card;
// 1 2 3 4 grade it Again / Hard / Good / Easy; W puts the cursor in the use-it box; V shows the Vietnamese under the
// definition of the card on top. Each handler says whether it applied: Space with the answer already showing and no
// step, a digit before the answer shows (or with no card left), W with no box to write in and V with no Vietnamese to
// show, pass, so a focused button still gets its Space. A handler a view leaves out (`vi`) lets its key pass. The guard
// is studyKeysOn: not in a text field, so the search box takes its digits and spaces and the use-it box its own W and
// Space (it handles Enter and Esc itself), and live on a focused tab of the Study strip. Space on such a tab is claimed
// even when it does not apply: passed on, it would press the Words tab, whose press puts the card face down again, and
// a second Space would hide the answer the first one showed. Off a tab nothing changes: Space that does not apply
// still passes to a focused button.
const STUDY_GRADE_LABEL = ["Again", "Hard", "Good", "Easy"] as const;
export function buildStudyBindings(handlers: {
    reveal: () => boolean;
    grade: (digit: 1 | 2 | 3 | 4) => boolean;
    write: () => boolean;
    vi?: () => boolean;
}): Binding[] {
    const on = studyKeysOn;
    return [
        {
            id: "study:reveal",
            keys: "Space",
            group: "Study",
            label: "Show the answer, or go on past the sentence box",
            when: on,
            paletteHidden: true,
            run: () => handlers.reveal() || studyTabFocused(),
        },
        ...([1, 2, 3, 4] as const).map(
            (digit): Binding => ({
                id: `study:grade-${digit}`,
                keys: String(digit),
                group: "Study",
                label: `Grade the card ${STUDY_GRADE_LABEL[digit - 1]}`,
                when: on,
                paletteHidden: true,
                run: () => handlers.grade(digit),
            })
        ),
        {
            id: "study:write",
            keys: "w",
            group: "Study",
            label: "Write a sentence with the word you just graded",
            when: on,
            paletteHidden: true,
            run: () => handlers.write(),
        },
        {
            id: "study:vi",
            keys: "v",
            group: "Study",
            label: "Show the Vietnamese",
            when: on,
            paletteHidden: true,
            run: () => (handlers.vi != null ? handlers.vi() : false),
        },
    ];
}

// The Study surface's Read tab (StudyReadView activates them while it is mounted): Enter, Space and j go to the next part
// of the text, k back one, l reads the part on show aloud (or stops it) and w adds the selected word to the notebook. Not
// in a text field, so the summary box takes its own Enter, Space and letters (Ctrl+Enter checks, in the box). The guard
// is studyKeysOn, so a click on Read, which leaves the focus on its tab, keeps all six keys live. Enter and Space also
// stand down while a button has the focus, which presses itself; a tab of the strip is no such button (its press only
// selects the tab already open). A handler says whether it applied: Next on the summary step, Back on the first part,
// Listen with no voice and w with nothing selected pass, so the key still reaches the page.
export function buildStudyReadBindings(handlers: {
    next: () => boolean;
    back: () => boolean;
    listen: () => boolean;
    addWord: () => boolean;
}): Binding[] {
    const on = studyKeysOn;
    const buttonFocused = () => {
        const el = studyFocused();
        return el?.tagName === "BUTTON" && el.getAttribute("role") !== "tab";
    };
    const onKey = (ctx: KeyContext) => on(ctx) && !buttonFocused();
    return [
        {
            id: "study-read:next-enter",
            keys: "Enter",
            group: "Study",
            label: "Read: the next part",
            when: onKey,
            paletteHidden: true,
            run: () => handlers.next(),
        },
        {
            id: "study-read:next-space",
            keys: "Space",
            group: "Study",
            label: "Read: the next part",
            when: onKey,
            paletteHidden: true,
            run: () => handlers.next(),
        },
        {
            id: "study-read:next",
            keys: "j",
            group: "Study",
            label: "Read: the next part",
            when: on,
            paletteHidden: true,
            run: () => handlers.next(),
        },
        {
            id: "study-read:back",
            keys: "k",
            group: "Study",
            label: "Read: the part before",
            when: on,
            paletteHidden: true,
            run: () => handlers.back(),
        },
        {
            id: "study-read:listen",
            keys: "l",
            group: "Study",
            label: "Read: listen to the part, or stop",
            when: on,
            paletteHidden: true,
            run: () => handlers.listen(),
        },
        {
            id: "study-read:add-word",
            keys: "w",
            group: "Study",
            label: "Read: add the selected word to your words",
            when: on,
            paletteHidden: true,
            run: () => handlers.addWord(),
        },
    ];
}

// A council, a project's Overview or a held agent cover the terminal, so the keys that act on the focused agent (j/k, the
// arrows, d, f, r, c) stand down there. Conversation History, the Canvas gallery and the sessions are on Library, a surface
// of its own: its keys never meet the agent's.
const centerAtRest = () => globalStore.get(centerModeAtom) === "terminal";
// the page of an agent on another machine has the centre (peerpane.tsx)
const peerPageShown = () => globalStore.get(centerModeAtom) === "peer";
// Escape stops that agent's turn, off every field: its page is up and it works (peerWorkingAtom)
const peerStoppable = (ctx: KeyContext) =>
    navigateStrict(ctx) &&
    ctx.surface === "agent" &&
    globalStore.get(peerWorkingAtom) != null &&
    globalStore.get(focusSubagentAtom) == null;
// A held agent covers the terminal (heldpane.tsx). The terminal's own textarea, hidden under the pane, still counts as a
// free place for its keys: an Enter there would go to an agent nobody sees. Any other field keeps Enter; a focused button
// keeps Enter as its own press but lets Mod+Enter through.
const HELD_START = '[data-held-act="start"]';
const heldShown = (ctx: KeyContext) =>
    ctx.surface === "agent" && !ctx.modalOpen && globalStore.get(centerModeAtom) === "held";
function heldKeyFree(ctx: KeyContext, mod: boolean): boolean {
    const el = typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null);
    if (ctx.editable) {
        return el?.classList?.contains("xterm-helper-textarea") ?? false;
    }
    return mod || el?.tagName !== "BUTTON";
}
const agentNav = (ctx: KeyContext) => navigate(ctx) && ctx.surface === "agent" && centerAtRest();
// The arrows step agents only with focus in the Agent tree: elsewhere on the surface (Chat's conversation, a card in
// it) they are the page's own, to scroll or to move in what holds focus, and stepping agents there switched away
// from the conversation being read. Ctrl+Tab still steps agents anywhere; j and k do not (a letter typed off a field
// goes into the chat box).
const inAgentTree = () =>
    typeof document !== "undefined" && document.activeElement?.closest?.("[data-agent-tree]") != null;
// Focus read's toggle, for the agent in focus: each agent has its own. On the Agent surface it turns focus read on or off
// for that agent's Chat on screen, and as it turns on puts the focus in the conversation so J/K step at once; with no
// Chat on screen it passes (inside a terminal the key is the TUI's). From another surface (What's new's Try it) it turns
// focus read on for the agent in focus and opens the Agent surface.
function toggleFocusRead(model: AgentsViewModel): false | void {
    // in a markdown Preview it is the documents' one switch, and the focus stays in the document
    const doc = focusedDoc();
    if (doc != null) {
        setDocFocusReadOn(!globalStore.get(docFocusReadOnAtom));
        return;
    }
    const id = globalStore.get(model.focusIdAtom);
    if (globalStore.get(model.surfaceAtom) !== "agent") {
        if (id) {
            setFocusReadOn(id, true);
        }
        globalStore.set(model.surfaceAtom, "agent");
        return;
    }
    if (!centerAtRest() || !conversationShown(id)) {
        return false;
    }
    const next = !focusReadOn(id);
    setFocusReadOn(id, next);
    if (next) {
        focusConversation(id);
    }
}

// Chat spotlight's key, as Focus read's above: on the Agent surface it passes while the centre is no Chat; from any other
// surface it turns the mode on and opens Agent, so the palette row and What's new's Try it have something to show.
function toggleSpotlight(model: AgentsViewModel): false | void {
    if (globalStore.get(model.surfaceAtom) !== "agent") {
        setSpotlightOn(true);
        globalStore.set(model.surfaceAtom, "agent");
        return;
    }
    if (!globalStore.get(chatInCentreAtom)) {
        return false;
    }
    setSpotlightOn(!globalStore.get(chatSpotlightOnAtom));
}

// Focus read's keys act in the Chat conversation that holds the focus, while that agent has focus read on
// (chatfocusreadstore.ts), or in the markdown Preview that holds it while the documents' switch is on: the reader's id,
// an agent's or DOC_READER_PREFIX + its file. The switches are read first: with nothing reading, the DOM is never asked.
const focusReadChatAgent = (): string | null => {
    const ids = globalStore.get(chatFocusReadIdsAtom);
    if (ids.length === 0) {
        return null;
    }
    const id = focusedConversationAgent();
    return id != null && ids.includes(id) ? id : null;
};
const focusReadAgent = (): string | null => focusReadChatAgent() ?? focusedDocReader();
const focusReadKeys = (ctx: KeyContext) => {
    if (!navigateStrict(ctx)) {
        return false;
    }
    if (focusedDocReader() != null) {
        return true;
    }
    return ctx.surface === "agent" && centerAtRest() && focusReadChatAgent() != null;
};
const agentNavStrict = (ctx: KeyContext) => navigateStrict(ctx) && ctx.surface === "agent" && centerAtRest();
// Library's Canvases tab shows the Canvas gallery, with keys of its own: the arrows, Enter and `/` on its grid, the arrows,
// `[` `]` and Escape on an open canvas, the arrows, Space and Escape in clean up. Each takes its view from
// canvasGalleryAtom, so they never share a key. The bindings are built with the Agent surface's (buildAgentBindings, which
// stays mounted) and live only on Library, so no agent key meets them.
const onGallery = (ctx: KeyContext) => ctx.surface === "library" && globalStore.get(libraryTabAtom) === "canvases";
// A project's Overview covers the terminal too; its one key is `/`, into the History column's search box. Escape inside
// the box is the box's own: the Escape that leaves the centre is strict, so it stands down while the box holds focus.
const onOverview = (ctx: KeyContext) =>
    navigate(ctx) && ctx.surface === "agent" && globalStore.get(centerModeAtom) === "project";
const galleryNav = (ctx: KeyContext) => navigate(ctx) && onGallery(ctx);
const galleryView = () => globalStore.get(canvasGalleryAtom).view;
const inGalleryGrid = (ctx: KeyContext) => galleryNav(ctx) && galleryView() === "grid";
const inGalleryViewer = (ctx: KeyContext) => galleryNav(ctx) && galleryView() === "viewer";
const inGalleryCleanup = (ctx: KeyContext) => galleryNav(ctx) && galleryView() === "cleanup";
// A council's view is on screen: Agent's centre column on a council, or Conversations' full-width council view. Both reads
// happen whatever the surface, so every council predicate depends on both atoms however the rest short-circuits.
const onCouncil = (ctx: KeyContext): boolean => {
    const centre = globalStore.get(centerModeAtom) === "council";
    const library = libraryOpen().council;
    return (ctx.surface === "agent" && centre) || (ctx.surface === "library" && library);
};
// The prefix of a selector for a council's own controls (its tabs, its message boxes), from the root of the surface the key
// was typed on: the Agent surface stays mounted behind Library, so a bare selector could find the controls of a council on
// the surface that is not showing, and press them.
const councilRoot = (ctx: KeyContext): string => (ctx.surface === "library" ? "[data-library] " : "");
// A council's chat keeps the keys of its channel and thread (buildCouncilBindings) while focus is inside either: the
// council covers the terminal (or Library's list), so none of the agent keys is live, and Escape closes an open thread
// before it leaves the council (agent:leave-center, library:back); the Sources panel closes the same way, back to its
// thread.
const focusInCouncilChat = () =>
    typeof document !== "undefined" &&
    document.activeElement?.closest?.("[data-council-channel], [data-council-thread], [data-council-sources]") != null;
const councilPanelOpen = () => {
    const nav = globalStore.get(councilChatNavAtom);
    return nav != null && (nav.openId != null || nav.sourcesOpen);
};
const councilHoldsEscape = () => councilPanelOpen() && focusInCouncilChat();

// Agent (Focus) surface bindings. Moved out of agentsurface.tsx so the registry has one home
// and the array is stable: run() reads live atoms instead of closing over per-render focus/order.
// focusIdAtom is kept synced to the resolved focused agent (agentsurface.tsx), so reading it live
// is equivalent to the old closure over `agent.id`.
export function buildAgentBindings(model: AgentsViewModel): Binding[] {
    // drawn in a transition, after the agent's Chat has its first read (focusswitch.ts): a held arrow steps on from the
    // agent the last press went to, and only the agent it stops on is drawn
    const step = (delta: number) => {
        const order = activeNavOrder(model);
        const fid = stepFrom(model);
        const to = moveCursor(order, fid, delta) ?? fid;
        const apply = () => {
            globalStore.set(model.focusIdAtom, to);
            globalStore.set(model.focusReplyAtom, false);
        };
        if (to == null) {
            apply();
            return;
        }
        switchFocus(model, to, apply, chatReadyFor(model, to));
    };
    const reviewableId = (): string | null => {
        const id = globalStore.get(model.focusIdAtom);
        const agent = globalStore.get(model.agentsAtom).find((a) => a.id === id);
        return agent != null && parseDocReview(agent.ask) != null ? agent.id : null;
    };
    const brainstorm = () => focusedBrainstorm(model);
    const inBrainstorm = (ctx: KeyContext) => agentNav(ctx) && brainstorm()?.mode === "brainstorm";
    // the exit the pane reads, so an exited agent's card holds the keys as the pane holds the review
    const exited = () => {
        const agent = globalStore.get(model.agentsAtom).find((a) => a.id === focusId());
        return agent != null && globalStore.get(getProcExitAtom(agent.blockId ?? "")) != null;
    };
    // the check's review fills the main area: j and k move its cursor instead of the agents, and y, u and Enter act
    // on the cursor row. They stay live while a board is open in its dialog over the review; marking that board holds
    // them (as it holds a letter's pick), and j and k move the agents then
    const inBrainstormReview = (ctx: KeyContext) => {
        if (!inBrainstorm(ctx) || brainstormBoardMarking(model)) {
            return false;
        }
        const s = brainstorm()!;
        const f = shownBrainstormFile(s);
        return f != null && paneView({ ...s, exited: exited() }) === "check" && checkMain(f, s.designOpen) === "review";
    };
    const reviewRow = () => {
        const s = brainstorm();
        const f = shownBrainstormFile(s);
        if (s == null || f == null || s.review.cursor == null) {
            return null;
        }
        const r = checkReview(f);
        return [...r.changed, ...r.fresh].find((x) => x.id === s.review.cursor) ?? null;
    };
    const reviewIds = () => {
        const f = shownBrainstormFile(brainstorm());
        return f == null ? [] : checkReview(f).cursorIds;
    };
    // the row's line goes to the focused agent; with no row or no line for it, or while the agent writes (the row's
    // buttons are locked then too), the key passes on
    const sendReviewLine = (action: (row: ReviewRow) => BrainstormAction | null) => {
        if (shownBrainstormFile(brainstorm())?.working != null) {
            return false;
        }
        const row = reviewRow();
        const a = row == null ? null : action(row);
        const agent = globalStore.get(model.agentsAtom).find((x) => x.id === focusId());
        if (a == null || agent == null) {
            return false;
        }
        sendBrainstorm(agent, a).catch((e) => console.warn("brainstorm review: sending failed", agent.id, a, e));
    };
    // the asked question's options the pane draws, each picked by its letter
    const pickable = () => {
        const s = brainstorm();
        return s == null ? 0 : pickableOptions(shownBrainstormFile(s), s);
    };
    // the step the brainstorm pane's back control takes, which Esc takes too. While the open board is being marked, a drawn
    // mark's note owns Esc (it drops the mark there), so the board's step waits for it even while the note's field is
    // unfocused. In Try the marks are only kept for a Send, so Esc closes the board, which drops them
    const paneStep = () => {
        const s = brainstorm();
        if (s?.mode !== "brainstorm") {
            return null;
        }
        // s.sent: a line Arc sent that the agent has not taken yet, which the talk phase reads as the agent writing
        const step = paneBack({ ...s, exited: exited() }, shownBrainstormFile(s));
        const marked = focusedCanvas(model);
        return step === "board" && marked?.marking === true && marked.marks.length > 0 ? null : step;
    };
    // canvas, review and brainstorm mode hide the rail and the terminal, so their keys stand down there
    const noCanvas = () => !terminalSwapped(model);
    const nav = (ctx: KeyContext) => agentNav(ctx) && noCanvas();
    // the focused agent's rail shows its Changes tab's hunks (railchangespane.tsx sets the atom while it draws them)
    const railChangesShown = (): string | null => {
        const id = globalStore.get(model.focusIdAtom);
        const shown = globalStore.get(changesShownAtom);
        return id != null && shown?.agentId === id ? id : null;
    };
    const onRailChanges = (ctx: KeyContext) => agentNavStrict(ctx) && noCanvas() && railChangesShown() != null;
    const stepRailChanges = (dir: "next" | "previous") => (): boolean | void => {
        const id = railChangesShown();
        if (id == null || !stepChangesHunk(id, dir)) {
            return false;
        }
    };
    // an agent with a brainstorm never shows its canvas, so the canvas keys stand down for it
    const canvas = () => (brainstorm() == null ? focusedCanvas(model) : null);
    const inCanvas = (ctx: KeyContext) => agentNav(ctx) && canvas()?.mode === "canvas";
    // fullscreen's chords (F11, Mod+Shift+Enter) stay live in the terminal, unlike its bare `f`
    const fullscreenChordActive = (ctx: KeyContext) =>
        ctx.surface === "agent" && !ctx.modalOpen && centerAtRest() && noCanvas();
    const toggleTerminalFullscreen = () =>
        globalStore.set(terminalFullscreenAtom, !globalStore.get(terminalFullscreenAtom));
    const boardReady = (ctx: KeyContext) => inCanvas(ctx) && !canvas()!.marking && paneState(canvas()!) === "board";
    // the canvas drawn in the terminal's place: the agent's canvas mode, or the board widened in the brainstorm's rail,
    // which draws from the same canvas state
    const boardCanvas = () =>
        canvas()?.mode === "canvas" ? canvas() : brainstormBoardOpen(model) ? focusedCanvas(model) : null;
    // While a canvas is on screen, [ ] and ← → are its keys in every state: they step the boards once a board has loaded
    // and nothing is being marked, and otherwise do nothing (loading, server down, removed, marking). They never move to
    // another surface or agent there.
    const onCanvas = (ctx: KeyContext) => agentNav(ctx) && boardCanvas() != null;
    const boardStepReady = (ctx: KeyContext) => {
        const c = onCanvas(ctx) ? boardCanvas()! : null;
        return c != null && paneState(c) === "board" && !c.marking;
    };
    // a board open over a brainstorm steps the boards its rail lists, which are one part's when a question is open
    const stepBoard = (delta: number) =>
        canvas()?.mode !== "canvas" && brainstormBoardOpen(model)
            ? stepBrainstormBoard(focusId(), delta)
            : stepCanvasBoard(focusId(), delta);
    const docReview = () => focusedDocReview(model);
    // the focused agent when the header offers its ✓ Close (donesuggest.ts), else undefined
    const doneAgent = (): AgentVM | undefined => {
        const id = globalStore.get(model.focusIdAtom);
        const agent = globalStore.get(model.agentsAtom).find((a) => a.id === id);
        const unread = agent != null ? (globalStore.get(unreadAgentsAtom).get(agent.id) ?? 0) : 0;
        const bgRunning =
            agent != null ? runningBackgroundTasks(globalStore.get(backgroundTasksByIdAtom)[agent.id]).length : 0;
        return agent != null &&
            doneSuggestion(
                agent,
                unread,
                globalStore.get(model.lineageAtom).runs,
                bgRunning,
                globalStore.get(runQueueAtom)
            )
            ? agent
            : undefined;
    };
    // the focused agent and the Ship chip its header shows, when it shows one (shipmodel.ts)
    const shipTarget = () => {
        const id = globalStore.get(model.focusIdAtom);
        const agent = globalStore.get(model.agentsAtom).find((a) => a.id === id);
        const offer = agent != null ? shipOffer(agent, globalStore.get(shipGitAtom)[agent.id]) : null;
        return agent != null && offer != null ? { agent, offer } : undefined;
    };
    const inReview = (ctx: KeyContext) => agentNav(ctx) && docReview()?.mode === "review";
    // live inside the general note on purpose, as canvas-send is in a mark's note; it stands down in History and a
    // session, which cover the review pane without leaving review mode
    const reviewSend = (ctx: KeyContext) =>
        ctx.surface === "agent" && !ctx.modalOpen && centerAtRest() && docReview()?.mode === "review";
    const reviewCanRequest = () => canRequest(docReview()!.comments, docReview()!.generalNote);
    // a draft comment's own Ctrl+Enter adds that comment, so the key passes to it
    const sendReview = () => {
        if ((document.activeElement as HTMLElement | null)?.closest?.("[data-doc-review-draft]") != null) {
            return false;
        }
        return clickThrough("[data-doc-review-send]");
    };
    const focusId = () => globalStore.get(model.focusIdAtom);
    // A board owns the right panel (boardbubbles.ts panelBoard): it has only its Files tab, so the keys that open one of
    // the focused agent's tabs stand down rather than set a panel that is not on show
    const boardOwnsPanel = () => globalStore.get(boardPanelAtom(model)) != null;
    // the council the focused agent started, or null: whose chat the Agent panel's Council tab shows, which c selects
    const focusedCouncil = () => {
        const id = focusId();
        if (!id) {
            return null;
        }
        const agent = globalStore.get(model.agentsAtom).find((x) => x.id === id);
        return agent == null ? null : agentCouncilNow(agent);
    };
    // the focused agent when it is a Claude agent (chatmode.ts), awake or asleep, else undefined
    const claudeAgent = (): AgentVM | undefined => {
        const agent = globalStore.get(model.agentsAtom).find((a) => a.id === focusId());
        return agent != null && chatCapable(agent) ? agent : undefined;
    };
    // the focused agent when it can show Chat: a Claude agent that is awake, else undefined
    const chatAgent = (): AgentVM | undefined => {
        const agent = claudeAgent();
        return agent != null && agent.sleeping == null ? agent : undefined;
    };
    // the focused agent as the brainstorm's one door reads it (brainstormroute.ts), whatever its kind. A focus the roster
    // does not list yet still has its id: the door then reads it as running
    const doorAgent = (): Pick<AgentVM, "id" | "blockId" | "sleeping"> =>
        globalStore.get(model.agentsAtom).find((a) => a.id === focusId()) ?? { id: focusId() };
    // whether the focused agent's brainstorm is in its talk phase: its question is the right rail's Brainstorm tab's, and the
    // center on the brainstorm is the design opened over Chat or the terminal
    const brainstormTalking = (): boolean => brainstormTalks(doorAgent());
    // back from the brainstorm in the center: during the talk phase that is the design opened over Chat, which leaveDesign
    // closes (and forgets what the tab asked of it); otherwise the center goes back to the terminal
    const leaveBrainstorm = () => {
        if (brainstormTalking()) {
            leaveDesign(focusId());
        } else {
            setAgentView(focusId(), "terminal", Date.now());
        }
    };
    // what stands in the terminal's place (agentview.ts), as the header reads it
    const slotView = (): AgentView =>
        docReview()?.mode === "review"
            ? "review"
            : brainstorm()?.mode === "brainstorm"
              ? "brainstorm"
              : canvas()?.mode === "canvas"
                ? "canvas"
                : "terminal";
    // the focused agent shows Chat and is working: Escape stops its turn, as in Claude Code, instead of leaving
    const chatWorking = (): boolean => {
        // a mounted chat box first: the cheap test, and the one that holds on every Escape away from Chat
        if (!hasChatBox(focusId())) {
            return false;
        }
        const agent = chatAgent();
        return agent != null && agent.state === "working" && slotView() === "terminal" && getChatMode(agent) === "chat";
    };
    // Whose focus read the first Escape turns off (agent:focus-read-off), and what agent:back and agent:chat-interrupt
    // stand down for: the reader that holds the focus, else the agent in focus with focus read on and its Chat on screen
    // wherever the focus is, since a click on the tree, the header or the Wake box leaves it outside the conversation. Not
    // under a subagent (subagent:back's Escape) or a canvas, review or brainstorm in the terminal's place (their own).
    const focusReadEscapeAgent = (): string | null =>
        focusReadEscapeTarget(
            focusReadAgent(),
            focusId(),
            globalStore.get(chatFocusReadIdsAtom),
            (id) => globalStore.get(focusSubagentAtom) == null && noCanvas() && conversationShown(id)
        );
    const redrawFocused = () => {
        const id = focusId();
        const items = [...globalStore.get(model.agentsAtom), ...globalStore.get(model.terminalsAtom)];
        const blockId = focusedTerminalBlockId() ?? items.find((a) => a.id === id)?.blockId;
        // a sleeping agent's process has ended, so its PTY is dead and there is nothing to redraw (the header leaves
        // Redraw out of its menu for the same reason)
        const owner = blockId == null ? undefined : items.find((a) => a.blockId === blockId);
        if (blockId != null && (owner == null || canDrive(owner))) {
            redrawTerminal(blockId);
        }
    };
    // the split's snap layouts (gridlayouts.ts), the header layout menu's rows by name. No chord: reached from the
    // palette or `wsh ui do`, and listed only while the split on screen has as many cells as the layout has zones
    const layoutRows: Binding[] = GRID_LAYOUTS.map((layout) => ({
        id: `agent:layout-${layout.id}`,
        keys: "",
        group: "Agent",
        label: layout.label,
        when: (ctx: KeyContext) => ctx.surface === "agent" && !ctx.modalOpen && canApplyLayout(model, layout.id),
        run: () => {
            applyGridLayout(model, layout.id);
        },
    }));
    const bindings: Binding[] = [
        ...layoutRows,
        {
            id: "agent:swap-cells",
            keys: "",
            group: "Agent",
            label: "Swap cells",
            when: (ctx) => ctx.surface === "agent" && !ctx.modalOpen && canSwapCells(model),
            run: () => {
                swapGridCells(model);
            },
        },
        {
            id: "subagent:back",
            keys: "Escape",
            group: "Agent",
            label: "Back to parent agent",
            // fires regardless of editable to preserve the old always-on Escape; mutually exclusive
            // with agent:back below (both guarded on focusSubagentAtom), so no key conflict. Still
            // yields to an open modal — the dialog owns Escape, and this dispatcher runs on window
            // capture, so without the guard it would consume the key and the dialog would never close.
            // A row's rename box owns it for the same reason, and needs saying separately: every
            // other Escape here is gated on !editable, which would exclude a focused input on its own,
            // but this one cannot use that gate (the terminal textarea holds focus for most of this
            // surface's life). Unguarded, Escape would exit the subagent while the box stayed open —
            // and the box would then commit on blur the name the user was trying to discard.
            when: (ctx) =>
                ctx.surface === "agent" &&
                !ctx.modalOpen &&
                globalStore.get(renamingRowAtom) == null &&
                globalStore.get(focusSubagentAtom) != null &&
                // a File tab opened over the subagent owns Escape: it closes the file, not the subagent
                !ownsKeys(document.activeElement),
            run: () => globalStore.set(focusSubagentAtom, null),
        },
        {
            id: "agent:back",
            keys: "Escape",
            group: "Agent",
            label: "Back, else to Cockpit (or exit fullscreen)",
            // a Chat read with focus read takes the first Escape to turn it off (agent:focus-read-off)
            when: (ctx) =>
                agentNavStrict(ctx) &&
                globalStore.get(focusSubagentAtom) == null &&
                noCanvas() &&
                !chatWorking() &&
                focusReadEscapeAgent() == null,
            run: () => {
                if (globalStore.get(terminalFullscreenAtom)) {
                    globalStore.set(terminalFullscreenAtom, false);
                } else {
                    backOrHome(model);
                }
            },
        },
        {
            // Reading Chat while the agent works, Escape stops the turn as it does in the chat box (and in Claude Code),
            // a queued message coming back into the box; agent:back takes the key again once the agent is idle. In the
            // box itself the box handles Escape, so this is strict like agent:back, with which it is exclusive.
            id: "agent:chat-interrupt",
            keys: "Escape",
            group: "Agent",
            label: "Stop the agent's turn (in Chat, while it works)",
            when: (ctx) =>
                agentNavStrict(ctx) &&
                globalStore.get(focusSubagentAtom) == null &&
                noCanvas() &&
                chatWorking() &&
                focusReadEscapeAgent() == null,
            run: () => {
                const agent = chatAgent();
                return agent != null && interruptChat(agent.id) ? undefined : false;
            },
        },
        {
            // The same on the page of an agent on another machine, whose turn is stopped there; agent:leave-center takes the
            // key again once it is idle. In the page's box the box handles Escape
            id: "agent:peer-interrupt",
            keys: "Escape",
            group: "Agent",
            label: "Stop the turn of an agent on your other machine (on its page, while it works)",
            when: peerStoppable,
            run: () => {
                const on = globalStore.get(peerWorkingAtom);
                if (on == null) {
                    return false;
                }
                fireAndForget(() => stopPeer(on.machine, on.agent));
            },
        },
        {
            // agent:back stands down in brainstorm mode, so this is the pane's Escape: its back control, one level per
            // press. Guarded as agent:back is, so a focused field keeps its own Esc (the answer box, a row's edit or
            // rename, the builder-check answer, the mark note), as do an open modal and the subagent's interior
            id: "agent:brainstorm-back",
            keys: "Escape",
            group: "Agent",
            label: "Back in the brainstorm: close an open board, or leave the design for Chat or the terminal",
            when: (ctx) => agentNavStrict(ctx) && globalStore.get(focusSubagentAtom) == null && paneStep() != null,
            run: () => {
                const step = paneStep();
                if (step == null) {
                    return false;
                }
                if (step === "board") {
                    openBrainstormBoard(focusId(), null);
                } else if (step === "leave") {
                    leaveDesign(focusId());
                } else {
                    openBrainstormDesign(focusId(), false);
                }
            },
        },
        {
            id: "agent:leave-center",
            keys: "Escape",
            group: "Agent",
            label: "Back to the terminal (from a council, a project's Overview, a held agent or the sidebar review)",
            // exclusive with agent:back (which needs the centre at rest) and with subagent:back (which needs a focused
            // subagent), so Escape never means two things. Deliberately not gated on noCanvas(): the focused agent's
            // canvas or review can still be on while a council covers the terminal, and Escape must leave the council
            // then too. The palette lists it only while it applies (buildCommandItems filters on when()).
            // From the review of the sidebar Escape is Cancel: the review ends, with no kept mark written, as leaving the
            // centre alone would have left it waiting behind the terminal (reviewstore.ts cancelReview).
            when: (ctx) =>
                navigateStrict(ctx) &&
                ctx.surface === "agent" &&
                !centerAtRest() &&
                globalStore.get(focusSubagentAtom) == null &&
                !councilHoldsEscape() &&
                !peerStoppable(ctx),
            run: () => (globalStore.get(centerModeAtom) === "review" ? cancelReview() : leaveCenter()),
        },
        // A held agent's Start now, wherever the focus sits on the surface: closing the New dialog hands the focus back
        // to where it was (the terminal under the pane, the tree), so a pane-only key never saw the press. Enter leaves a
        // focused button or field its own; Mod+Enter, the launch key of New, presses Start now from those too.
        {
            id: "agent:held-start",
            keys: "Enter",
            group: "Agent",
            label: "Start the held agent now",
            paletteHidden: true,
            when: (ctx) => heldShown(ctx) && ctx.leader == null && heldKeyFree(ctx, false),
            run: () => clickThrough(HELD_START),
        },
        {
            id: "agent:held-start-mod",
            keys: "Mod:Enter",
            group: "Agent",
            label: "Start the held agent now",
            when: (ctx) => heldShown(ctx) && heldKeyFree(ctx, true),
            run: () => clickThrough(HELD_START),
        },
        // Library → Canvases. Moving over cards and paging through boards are postures, not actions to search for. The
        // group is Library's, though these are built with the Agent surface's keys: they are live on Library only.
        ...(
            [
                ["ArrowLeft", "canvases:left", "Previous canvas"],
                ["ArrowRight", "canvases:right", "Next canvas"],
                ["ArrowUp", "canvases:up", "Canvas above"],
                ["ArrowDown", "canvases:down", "Canvas below"],
            ] as const
        ).map(
            ([key, id, label]): Binding => ({
                id,
                keys: key,
                group: "Library",
                label,
                paletteHidden: true,
                when: inGalleryGrid,
                run: () => moveGalleryCards(key, Date.now()),
            })
        ),
        {
            id: "canvases:open",
            keys: "Enter",
            group: "Library",
            label: "Open the canvas",
            paletteHidden: true,
            when: inGalleryGrid,
            // an empty grid has no card under the cursor, so the key passes
            run: () => openCursorCanvas(Date.now()),
        },
        {
            id: "canvases:search",
            keys: "/",
            group: "Library",
            label: "Search canvases",
            paletteHidden: true,
            when: inGalleryGrid,
            run: () => {
                const el = document.querySelector<HTMLInputElement>("[data-canvas-gallery-search]");
                if (el == null) {
                    return false; // no canvas anywhere draws no search box
                }
                el.focus();
                el.select(); // typing replaces the last query, as in every editor's search box
            },
        },
        // Agent → a project's Overview
        {
            id: "overview:search",
            keys: "/",
            group: "Agent",
            label: "Search the project's history",
            paletteHidden: true,
            when: onOverview,
            run: () => {
                const el = document.querySelector<HTMLInputElement>("[data-history-search]");
                if (el == null) {
                    return false; // an Overview with no project path draws no History
                }
                el.focus();
            },
        },
        {
            id: "canvases:prev-board",
            keys: "ArrowLeft",
            group: "Library",
            label: "Previous board",
            paletteHidden: true,
            when: inGalleryViewer,
            run: () => stepViewerBoard(-1),
        },
        {
            id: "canvases:next-board",
            keys: "ArrowRight",
            group: "Library",
            label: "Next board",
            paletteHidden: true,
            when: inGalleryViewer,
            run: () => stepViewerBoard(1),
        },
        // [ and ] page through the boards as they do on an agent's canvas, but the viewer's hints name only the arrows: a
        // Vietnamese Telex IME turns them into ơ and ư
        {
            id: "canvases:prev-board-bracket",
            keys: "[",
            group: "Library",
            label: "Previous board",
            paletteHidden: true,
            when: inGalleryViewer,
            run: () => stepViewerBoard(-1),
        },
        {
            id: "canvases:next-board-bracket",
            keys: "]",
            group: "Library",
            label: "Next board",
            paletteHidden: true,
            when: inGalleryViewer,
            run: () => stepViewerBoard(1),
        },
        {
            id: "canvases:back",
            keys: "Escape",
            group: "Library",
            label: "Back to the canvases",
            paletteHidden: true,
            // strict like every Escape here; surface:back-home stands down while a canvas is open (libraryHoldsEscape).
            // The link picker, when it is open, takes the first Escape; the viewer closes on the second. (Inside the
            // picker's search box the Escape is the box's own, like the grid's.)
            when: (ctx) => navigateStrict(ctx) && onGallery(ctx) && galleryView() === "viewer",
            run: () => {
                if (!closeLinkPicker()) {
                    closeCanvas();
                }
            },
        },
        {
            id: "canvases:scan-cancel",
            keys: "Escape",
            group: "Library",
            label: "Cancel the version scan",
            paletteHidden: true,
            // strict like every Escape here; surface:back-home stands down in the review (libraryHoldsEscape)
            when: (ctx) => navigateStrict(ctx) && onGallery(ctx) && galleryView() === "scan",
            run: () => cancelScan(),
        },
        // Clean up walks the same cards in its own order (the suggested group, then Newer)
        ...(
            [
                ["ArrowLeft", "canvases:cleanup-left", "Previous canvas"],
                ["ArrowRight", "canvases:cleanup-right", "Next canvas"],
                ["ArrowUp", "canvases:cleanup-up", "Canvas above"],
                ["ArrowDown", "canvases:cleanup-down", "Canvas below"],
            ] as const
        ).map(
            ([key, id, label]): Binding => ({
                id,
                keys: key,
                group: "Library",
                label,
                paletteHidden: true,
                when: inGalleryCleanup,
                run: () => moveCleanupCards(key),
            })
        ),
        {
            id: "canvases:tick",
            keys: "Space",
            group: "Library",
            label: "Tick or untick the canvas",
            paletteHidden: true,
            when: inGalleryCleanup,
            // an empty list has no card under the cursor, so the key passes
            run: () => toggleCleanupCursor(),
        },
        {
            id: "canvases:cleanup-cancel",
            keys: "Escape",
            group: "Library",
            label: "Cancel clean up",
            paletteHidden: true,
            // strict like every Escape here; surface:back-home stands down in clean up (libraryHoldsEscape)
            when: (ctx) => navigateStrict(ctx) && onGallery(ctx) && galleryView() === "cleanup",
            run: () => cancelCleanup(),
        },
        {
            id: "agent:prev",
            keys: "ArrowLeft",
            group: "Agent",
            label: "Previous agent",
            // on a canvas left and right are the board's (onCanvas); up and down still move between agents
            when: (ctx) => agentNav(ctx) && !onCanvas(ctx) && inAgentTree(),
            run: () => step(-1),
        },
        {
            id: "agent:next",
            keys: "ArrowRight",
            group: "Agent",
            label: "Next agent",
            when: (ctx) => agentNav(ctx) && !onCanvas(ctx) && inAgentTree(),
            run: () => step(1),
        },
        // the tree lists agents top to bottom, so up and down move through it; left and right are the older keys
        {
            id: "agent:prev-up",
            keys: "ArrowUp",
            group: "Agent",
            label: "Previous agent",
            when: (ctx) => agentNav(ctx) && inAgentTree(),
            run: () => step(-1),
        },
        {
            id: "agent:next-down",
            keys: "ArrowDown",
            group: "Agent",
            label: "Next agent",
            when: (ctx) => agentNav(ctx) && inAgentTree(),
            run: () => step(1),
        },
        // j and k no longer step agents (the arrows in the tree and Ctrl+Tab do): a letter no shortcut takes goes into the
        // focused agent's chat box (agentsurface.tsx, chattypeinto.ts). In the brainstorm check's review they move between
        // its decisions
        {
            id: "agent:brainstorm-review-next",
            keys: "j",
            group: "Agent",
            label: "Next decision in the check's review",
            when: inBrainstormReview,
            run: () => moveReviewCursor(focusId(), reviewIds(), 1),
        },
        {
            id: "agent:brainstorm-review-prev",
            keys: "k",
            group: "Agent",
            label: "Previous decision in the check's review",
            when: inBrainstormReview,
            run: () => moveReviewCursor(focusId(), reviewIds(), -1),
        },
        {
            id: "agent:brainstorm-review-open",
            keys: "Enter",
            group: "Agent",
            label: "Show what the review's decision was",
            when: inBrainstormReview,
            // a focused button's Enter is its own press
            run: () => {
                const row = reviewRow();
                if (row == null || document.activeElement?.tagName === "BUTTON") {
                    return false;
                }
                toggleReviewRow(focusId(), row.id);
            },
        },
        {
            id: "agent:brainstorm-review-keep",
            keys: "y",
            group: "Agent",
            label: "Keep the review's change (confirm a guess)",
            when: inBrainstormReview,
            run: () =>
                sendReviewLine((row) =>
                    row.action === "keep-restore"
                        ? { kind: "keep", part: row.id }
                        : row.action === "confirm"
                          ? { kind: "confirm", part: row.id }
                          : null
                ),
        },
        {
            id: "agent:brainstorm-review-restore",
            keys: "u",
            group: "Agent",
            label: "Put mine back in the review",
            when: inBrainstormReview,
            run: () =>
                sendReviewLine((row) => (row.action === "keep-restore" ? { kind: "restore", part: row.id } : null)),
        },
        {
            id: "agent:toggle-rail",
            keys: "d",
            group: "Agent",
            label: "Toggle agent rail",
            when: nav,
            run: () => globalStore.set(railVisibleAtom, !globalStore.get(railVisibleAtom)),
        },
        {
            id: "agent:initiative",
            keys: "i",
            group: "Agent",
            label: "The agent's initiative",
            // The focused agent's initiative, in Chat and Terminal alike: a linked agent's Initiative tab on the rail,
            // which `i` selects (showing the rail), or, when it is already the shown tab, steps back from to the tab
            // before it (toggleRailInitiative); an agent with none gets the Link to initiative picker, when its header
            // carries the ⋯ button the picker hangs from. The focused agent is in the model's atoms,
            // which this when() does not read, so run() looks it up and lets the key pass when there is
            // nothing to open. With focus inside the tab the pane owns its keys (it is data-owns-keys, so the
            // dispatcher reads focus there as typing and this binding stands down), and its own handler answers `i`
            // the same way.
            when: nav,
            run: () => {
                const agent = globalStore.get(model.agentsAtom).find((a) => a.id === focusId());
                if (agent == null || boardOwnsPanel()) {
                    return false;
                }
                if (agent.effortId == null) {
                    // this agent's own ⋯ button, not any on the page: in a split another agent's says nothing about
                    // this one (an ended session or a run's worker has none)
                    return openInitiativeLinkPicker(agent.id) ? undefined : false;
                }
                toggleRailInitiative(agent.id);
            },
        },
        {
            id: "agent:fullscreen",
            keys: "f",
            group: "Agent",
            label: "Toggle terminal fullscreen",
            when: nav,
            run: () => globalStore.set(terminalFullscreenAtom, !globalStore.get(terminalFullscreenAtom)),
        },
        {
            // Shift+N/P/W match the Diff surface's keys for the same actions; the rail's Changes tab walks every file's
            // hunks. Strict: a bare Shift+letter typed in a field is text, and the terminal is editable
            id: "agent:changes-next",
            keys: "Shift:n",
            group: "Agent",
            label: "Next change (Changes tab)",
            when: onRailChanges,
            // no hunk to walk — decline the key
            run: stepRailChanges("next"),
        },
        {
            id: "agent:changes-prev",
            keys: "Shift:p",
            group: "Agent",
            label: "Previous change (Changes tab)",
            when: onRailChanges,
            run: stepRailChanges("previous"),
        },
        {
            id: "agent:changes-whitespace",
            keys: "Shift:w",
            group: "Agent",
            label: "Ignore whitespace (Changes tab)",
            when: onRailChanges,
            run: () => globalStore.set(ignoreWsAtom, !globalStore.get(ignoreWsAtom)),
        },
        {
            // `m` over rows of the Changes tab selected as text opens a comment on them, as the Diff surface's `m` does.
            // Strict like the keys above: the card's textarea and the terminal type it as a letter
            id: "agent:changes-comment",
            keys: "m",
            group: "Agent",
            label: "Comment on lines (Changes tab)",
            when: onRailChanges,
            // no rows of the tab selected, or none of the open files is the rail's — decline the key
            run: (): boolean | void => {
                if (!commentOnRailSelection()) {
                    return false;
                }
            },
        },
        {
            id: "agent:float",
            keys: "Shift:f",
            group: "Agent",
            label: "Toggle float window",
            when: nav,
            run: () => void toggleFloat(model),
        },
        {
            id: "agent:review",
            keys: "r",
            group: "Agent",
            label: "Review",
            // the focused agent's ask lives in model atoms, which this when() does not read, so run() checks it
            // and lets the key pass when there is nothing to review. Hidden from the palette for the same reason: its row would be
            // dead on most agents. In review mode r goes back to the terminal (agent:review-close).
            paletteHidden: true,
            when: (ctx) => agentNav(ctx) && docReview()?.mode !== "review",
            run: () => {
                const id = reviewableId();
                if (id == null) {
                    return false;
                }
                openReview(model, id);
            },
        },
        {
            id: "agent:hand-to-phone",
            keys: "p",
            group: "Agent",
            label: "Hand to phone, or take back",
            // like agent:review, the focused agent lives in model atoms, so run() lets the key pass when the agent
            // cannot be handed over (a run's worker, a codex session, a terminal)
            paletteHidden: true,
            when: agentNav,
            run: () => {
                const agent = globalStore.get(model.agentsAtom).find((a) => a.id === focusId());
                const role = agent == null ? null : globalStore.get(model.lineageAtom).roles[agent.id];
                if (agent == null || !canHandToPhone(agent, role)) {
                    return false;
                }
                toggleHandToPhone(agent.id);
            },
        },
        {
            // The leader letter `f` is taken by the Diff surface (GO_TARGETS), so fullscreen needs a
            // chord to stay reachable from inside the TUI. F11 is the universal convention, carries no
            // editor muscle memory, and is not a key a TUI's text input consumes. Deliberately NOT
            // gated on !editable — same shape as close-agent's chord, which stays live in the terminal.
            id: "agent:fullscreen-chord",
            keys: "F11",
            group: "Agent",
            // named apart from agent:fullscreen's "Toggle terminal fullscreen" so the cheat sheet does
            // not show two rows with one label; the parenthetical is what distinguishes this door
            label: "Toggle terminal fullscreen (works inside the terminal)",
            paletteHidden: true, // duplicates agent:fullscreen, which already has a palette row
            when: fullscreenChordActive,
            run: toggleTerminalFullscreen,
        },
        {
            // The same door on both platforms (⌘⇧Enter, iTerm's maximize pane; Ctrl+Shift+Enter on Windows): a Mac
            // keyboard has no F11 of its own, and the system takes Fn+F11 for Show Desktop.
            id: "agent:fullscreen-mod",
            keys: "Mod:Shift:Enter",
            group: "Agent",
            label: "Toggle terminal fullscreen (works inside the terminal)",
            paletteHidden: true, // duplicates agent:fullscreen, which already has a palette row
            when: fullscreenChordActive,
            run: toggleTerminalFullscreen,
        },
        {
            // The terminal panel under the agent folds to a strip and opens again, from inside the terminal too like the
            // other Mod chords. By code, so it is the same key on every layout (the backtick sits elsewhere on some).
            // Active only while a terminal is docked: with none, the key is the terminal's own.
            id: "agent:terminal-panel",
            keys: "Mod:c{Backquote}",
            group: "Agent",
            label: "Fold or open the terminal panel",
            when: (ctx) => ctx.surface === "agent" && !ctx.modalOpen && globalStore.get(dockedTerminalAtom) != null,
            run: () => globalStore.set(terminalDockFoldedAtom, !globalStore.get(terminalDockFoldedAtom)),
        },
        {
            // The agent list folds to its strip and opens again: the app bar's panel icon from the keys, from inside the
            // terminal and Chat's box too. By code, so it is the same key on every layout. The same key on the Code surface
            // is code:side. Stands down in fullscreen, where the list is off screen and a fold would happen unseen.
            id: "agent:fold-list",
            keys: "Mod:c{Backslash}",
            group: "Agent",
            label: "Fold or show the agent list",
            when: (ctx) =>
                ctx.surface === "agent" &&
                !ctx.modalOpen &&
                !(globalStore.get(terminalFullscreenAtom) && centerAtRest()),
            run: () => globalStore.set(treeFoldedAtom, !globalStore.get(treeFoldedAtom)),
        },
        {
            // The panel's Files tab with the caret in its filter box: the Agent surface's Mod+Shift+F stays on the Agent
            // surface (Code's own Mod+Shift+F is code:search). Deliberately NOT gated on !editable, like fullscreen's
            // chords: it is reached from inside the terminal and Chat's box. Whose Files: the board's while a board owns
            // the panel, else the focused agent's, which needs a folder to list (railCwdsAtom, else its cwd). The agent
            // is in the model's atoms, which this when() does not read, so run() looks it up.
            id: "agent:files-filter",
            keys: "Mod:Shift:f",
            group: "Agent",
            label: "Filter the agent's files (the panel's Files tab)",
            when: (ctx) => ctx.surface === "agent" && !ctx.modalOpen,
            run: () => {
                // in the panel's Files tab the key is the tab's own, which puts the caret back in its filter (railtreepane.tsx)
                if (globalThis.document?.activeElement?.closest?.("[data-rail-tree]") != null) {
                    return false;
                }
                const board = globalStore.get(boardPanelAtom(model));
                if (board != null) {
                    openRailFiles(boardOwnerKey(board));
                    return;
                }
                const id = focusId();
                const agent = globalStore.get(model.agentsAtom).find((a) => a.id === id);
                const cwd = (id != null ? globalStore.get(railCwdsAtom)[id] : undefined) ?? agent?.cwd;
                if (id == null || !cwd) {
                    return false;
                }
                openRailFiles(id);
            },
        },
        {
            // Chat or the agent's terminal (chatmode.ts), from inside the terminal like the other Mod chords, and from
            // a canvas, review or brainstorm in the terminal's place, which it puts back to show Chat. The key passes
            // for an agent that cannot chat (not Claude, a plain terminal) or that sleeps.
            id: "agent:chat-toggle",
            keys: "Mod:Shift:k",
            group: "Agent",
            label: "Switch the agent between Chat and Terminal",
            when: (ctx) => ctx.surface === "agent" && !ctx.modalOpen && centerAtRest(),
            run: () => {
                const agent = chatAgent();
                if (agent == null) {
                    return false;
                }
                const showingChat = slotView() === "terminal" && getChatMode(agent) === "chat";
                selectCellView(agent.id, showingChat ? "terminal" : "chat", Date.now());
            },
        },
        {
            // Retry after a failed deep judge on the choice question Chat shows under the focused agent's message
            // (chatjudgeline.tsx), from the box or anywhere else on the surface. The agent's Chat pane writes what its
            // live line offers into liveJudgeAtom (the key cannot see the pane's state), so the key is live only while
            // the line offers Retry (not Stop: the line's own button stops) and passes on otherwise
            id: "agent:chat-judge",
            keys: "Alt:j",
            group: "Agent",
            label: "Retry the judge on the choice question in Chat after it failed",
            when: (ctx) => {
                if (ctx.surface !== "agent" || ctx.modalOpen || !centerAtRest()) {
                    return false;
                }
                const action = globalStore.get(liveJudgeAtom)[focusId() ?? ""]?.action;
                return action === "retry";
            },
            run: () => {
                const id = focusId();
                if (id == null) {
                    return false;
                }
                runLiveJudge(id);
            },
        },
        {
            // Reading Chat, the focus has left the box (a scroll, a click in the conversation or on a pill): Tab puts it
            // back in the focused agent's chat box, so you type on. Not from a field or the terminal, where Tab is theirs;
            // it passes when the agent shows no Chat. The page of an agent on another machine (peerpane.tsx) takes the
            // centre in a mode of its own and has a box of its own, off while that machine is offline
            id: "agent:chat-focus-box",
            keys: "Tab",
            group: "Agent",
            label: "Type in the chat box (while reading Chat)",
            when: (ctx) =>
                ctx.surface === "agent" && !ctx.modalOpen && !ctx.editable && (centerAtRest() || peerPageShown()),
            run: () => {
                if (peerPageShown()) {
                    const box = document.querySelector<HTMLTextAreaElement>("[data-peer-pane] [data-peer-send-box]");
                    if (box == null || box.disabled) {
                        return false;
                    }
                    box.focus();
                    return;
                }
                const agent = claudeAgent();
                if (agent == null || slotView() !== "terminal" || getChatMode(agent) !== "chat") {
                    return false;
                }
                return focusChatBox(agent.id) ? undefined : false;
            },
        },
        {
            // Chat's round ↓ on a key: back to the end of the conversation, awake or asleep, from the box too. It passes
            // when the agent shows no Chat or Chat already shows its end; typing in the box, Ctrl+↓ (⌘↓) still moves the
            // caret down the text, to its end on a Mac, so the key does both there.
            id: "agent:chat-jump-latest",
            keys: CHAT_JUMP_KEYS,
            group: "Agent",
            label: "Jump to the latest message (in Chat)",
            when: (ctx) => ctx.surface === "agent" && !ctx.modalOpen && (centerAtRest() || peerPageShown()),
            run: (ctx) => {
                if (peerPageShown()) {
                    const on = globalStore.get(peerSelAtom);
                    if (on == null || !jumpChatToLatest(peerBoxId(on.machine, on.tab))) {
                        return false;
                    }
                    return ctx.editable ? false : undefined;
                }
                const agent = claudeAgent();
                if (agent == null || slotView() !== "terminal" || getChatMode(agent) !== "chat") {
                    return false;
                }
                if (!jumpChatToLatest(agent.id)) {
                    return false;
                }
                return ctx.editable ? false : undefined;
            },
        },
        ...(
            [
                ["agent:focus-read-next", "j", "Focus read: the next block onto the line", 1],
                ["agent:focus-read-prev", "k", "Focus read: the previous block onto the line", -1],
                // the arrows too: left to the page they scroll 40px and the settle pulls the block back, a judder
                ["agent:focus-read-next-arrow", "ArrowDown", "Focus read: the next block onto the line", 1],
                ["agent:focus-read-prev-arrow", "ArrowUp", "Focus read: the previous block onto the line", -1],
                ["agent:focus-read-next-space", "Space", "Focus read: the next block onto the line", 1],
                ["agent:focus-read-prev-space", "Shift:Space", "Focus read: the previous block onto the line", -1],
            ] as const
        ).map(
            ([id, key, label, dir]): Binding => ({
                // With focus read on and the focus in a Chat conversation (a click in it, or turning focus read on):
                // never in the box, the Agent tree or the terminal
                id,
                keys: key,
                group: "Agent",
                label,
                when: focusReadKeys,
                run: () => {
                    const reader = focusReaderOf(focusReadAgent() ?? "");
                    if (reader == null) {
                        return false;
                    }
                    reader.step(dir);
                },
            })
        ),
        {
            // Escape leaves focus read, as it leaves the other reading modes; the focus stays where it is, so a second
            // Escape goes back or stops a working turn as it would have (agent:back, agent:chat-interrupt). Unlike J/K
            // it acts wherever the focus is while the agent in focus shows its Chat read with focus read (an input, the
            // chat box and the terminal keep their own Escape: strict), so Escape never leaves focus read on behind
            // the Cockpit.
            id: "agent:focus-read-off",
            keys: "Escape",
            group: "Agent",
            label: "Focus read: turn it off",
            when: (ctx) => focusReadKeys(ctx) || (agentNavStrict(ctx) && focusReadEscapeAgent() != null),
            run: () => {
                const id = focusReadEscapeAgent();
                if (id == null) {
                    return false;
                }
                if (id.startsWith(DOC_READER_PREFIX)) {
                    setDocFocusReadOn(false);
                } else {
                    setFocusReadOn(id, false);
                }
            },
        },
        {
            // The header menu's Redraw on a key: the terminal holding the keys (the panel's, or the agent's), else the
            // focused agent's. ⌘R from inside the terminal too; on Windows Ctrl+R in a terminal is the shell's reverse
            // search, so there it redraws only from outside one, and Ctrl+Shift+R (below) from anywhere. In a pinned
            // app's page Ctrl+R reloads the page instead (pagereload.ts).
            id: "agent:redraw",
            keys: "Mod:r",
            group: "Agent",
            label: "Redraw the terminal",
            when: (ctx) => (isMacOS() || !ctx.editable) && ctx.surface === "agent" && !ctx.modalOpen && centerAtRest(),
            run: () => redrawFocused(),
        },
        {
            id: "agent:redraw-shift",
            keys: "Mod:Shift:r",
            group: "Agent",
            label: "Redraw the terminal",
            when: (ctx) => !isMacOS() && ctx.surface === "agent" && !ctx.modalOpen && centerAtRest(),
            run: () => redrawFocused(),
        },
        {
            id: "agent:return-nav",
            keys: "Shift:Escape",
            group: "Agent",
            label: "Return focus to nav",
            when: (ctx) => ctx.surface === "agent" && ctx.editable, // only while the TUI owns focus
            run: () => {
                (document.activeElement as HTMLElement | null)?.blur?.();
                // refocus the surface wrapper (tabIndex=0) so ↑↓/j/k/d/f resume
                document.querySelector<HTMLElement>("[data-cockpit-surface-wrap]")?.focus();
            },
        },
        // c and m change meaning with the canvas's state, so each is two bindings with exclusive when()s
        // and every cheat-sheet row keeps a static label; in review mode c is the review's
        {
            id: "agent:canvas-open",
            keys: "c",
            group: "Agent",
            label: "Show the agent's canvas",
            when: (ctx) => agentNav(ctx) && canvas()?.mode === "terminal" && docReview()?.mode !== "review",
            run: () => setAgentView(focusId(), "canvas", Date.now()),
        },
        {
            id: "agent:canvas-close",
            keys: "c",
            group: "Agent",
            label: "Back to the terminal",
            when: inCanvas,
            run: () => setAgentView(focusId(), "terminal", Date.now()),
        },
        // c's third meaning, for an agent with no canvas: the chat of the council it started, on the panel's Council tab
        // (railcouncilstore.ts reads the one council for both). Exclusive with the two above: they need a canvas
        {
            id: "agent:council-chat",
            keys: "c",
            group: "Agent",
            label: "Show the chat of the council this agent started",
            when: (ctx) => nav(ctx) && canvas() == null && docReview()?.mode !== "review" && focusedCouncil() != null,
            run: () => {
                const id = focusId();
                if (!id || focusedCouncil() == null || boardOwnsPanel()) {
                    return false;
                }
                openRailCouncil(id);
            },
        },
        // b changes meaning with the brainstorm's state, so it is two bindings with exclusive when()s and every
        // cheat-sheet row keeps a static label. It is an Agent-surface key: the Cockpit's own b (cockpit:background) is live on the
        // Cockpit surface only, so the two never fire in the same context
        {
            id: "agent:brainstorm-open",
            keys: "b",
            group: "Agent",
            // through the one door (brainstormroute.ts): during the talk phase it opens the rail on its Brainstorm tab and
            // focuses it, with Chat or the terminal staying in the center; otherwise it is the center's brainstorm
            label: "Show the agent's brainstorm",
            when: (ctx) => agentNav(ctx) && brainstorm()?.mode === "terminal",
            run: () => showBrainstorm(doorAgent()),
        },
        {
            id: "agent:brainstorm-close",
            keys: "b",
            group: "Agent",
            label: "Back to the terminal from the brainstorm",
            // while the question offers a B, b picks it; in the talk phase the center holds only the design, so this leaves it
            when: (ctx) => inBrainstorm(ctx) && pickable() < 2,
            run: leaveBrainstorm,
        },
        {
            // b only fires off the terminal, and Ctrl+G b is Code, so this is the one door that works while typing. A
            // terminal sends it as plain ^B, so no TUI can bind it apart from Ctrl+B. Not gated on editable, like F11.
            // With the center on the brainstorm it goes back to the terminal; otherwise the one door shows it
            id: "agent:view-chord",
            keys: "Ctrl:Shift:b",
            group: "Agent",
            label: "Switch between the terminal and the agent's brainstorm (works inside the terminal)",
            when: (ctx) => ctx.surface === "agent" && !ctx.modalOpen && centerAtRest() && brainstorm() != null,
            run: () => {
                if (brainstorm()?.mode === "brainstorm") {
                    leaveBrainstorm();
                    return;
                }
                showBrainstorm(doorAgent());
            },
        },
        {
            // Documentation for the cheat sheet's "⏎ send" row, as the Cockpit's doc bindings are: the pane's own fields
            // (the answer box, an edit box) send on Enter themselves (onEnter in brainstormui.tsx), so run() never
            // consumes the key. Live only while one of the pane's fields has focus, which is the one time Enter sends:
            // in the center's pane, or in the rail's Brainstorm tab during the talk phase (the center is on Chat then)
            id: "agent:brainstorm-send",
            keys: "Enter",
            group: "Agent",
            label: "Send what you typed in the brainstorm (Shift+Enter is a new line)",
            paletteHidden: true,
            when: (ctx) =>
                ctx.surface === "agent" &&
                ctx.editable &&
                !ctx.modalOpen &&
                centerAtRest() &&
                typeof document !== "undefined" &&
                ((brainstorm()?.mode === "brainstorm" &&
                    document.activeElement?.closest?.("[data-brainstorm-pane]") != null) ||
                    (brainstorm() != null && document.activeElement?.closest?.("[data-brainstorm-talk]") != null)),
            run: () => false, // never consume: the field sends itself
        },
        // a letter focuses its answer row, so Enter, the row's own key, sends it. Over a board open in its dialog it closes
        // the dialog first, so the focused row is on screen when Enter sends it; it stands down while that board is being
        // marked
        ...OPTION_KEYS.map(
            (key, i): Binding => ({
                id: `agent:brainstorm-option-${key}`,
                keys: key,
                group: "Agent",
                label: `Pick answer ${optionLetter(i)} of the brainstorm's question`,
                paletteHidden: true,
                when: (ctx) => inBrainstorm(ctx) && pickable() > i && !brainstormBoardMarking(model),
                run: () => {
                    const row = document.querySelector<HTMLElement>(
                        `[data-brainstorm-pane] [data-brainstorm-option="${i}"]`
                    );
                    if (row == null) {
                        return false;
                    }
                    if (brainstormBoardOpen(model)) {
                        openBrainstormBoard(focusId(), null);
                    }
                    row.focus();
                },
            })
        ),
        {
            // Close an agent whose work is done (donesuggest.ts), from inside the terminal too. Whether it is offered is
            // read in run(), not when(): the offer follows the roster, unread counts and runs, none of which a when()
            // reads, so the key is live on the surface and passes to the TUI when nothing is offered
            id: "agent:done-close",
            keys: "Alt:w",
            group: "Agent",
            label: "Close the agent if its work is done (works inside the terminal)",
            when: (ctx) => ctx.surface === "agent" && !ctx.modalOpen && centerAtRest(),
            run: () => {
                const agent = doneAgent();
                if (agent == null) {
                    return false;
                }
                confirmCloseSession(agent, model, "Alt+W");
            },
        },
        {
            // Ship an agent with git work left (shipmodel.ts), from inside the terminal too; like Alt+W, whether it is
            // offered is read in run(), so the key passes to the TUI when there is nothing to ship
            id: "agent:ship",
            keys: "Alt:s",
            group: "Agent",
            label: "Ship the agent's work if it has git work left: commit, pull and resolve, push (works inside the terminal)",
            when: (ctx) => ctx.surface === "agent" && !ctx.modalOpen && centerAtRest(),
            run: () => {
                const target = shipTarget();
                if (target == null) {
                    return false;
                }
                fireAndForget(() => shipAgent(target.agent, target.offer.kind));
            },
        },
        {
            // The bare b, c and r are typed into the TUI while it holds focus, so the header's Terminal | Canvas |
            // Review control (Brainstorm in the canvas's slot, for an agent with a brainstorm) also has a chord that
            // works from inside the terminal, as Alt+1..9 does for the agents
            // A Claude agent's control starts with Chat (chatmode.ts), so the key walks Chat too. A sleeping Claude
            // agent's header disables Terminal, so the key walks only what the header leaves usable (the asleep
            // argument of cellViewOptions); asleep, the slot shows Chat whatever the stored mode, and picking Chat
            // leaves that mode alone, so the agent wakes as it was. The agent is in the model's atoms, which a when() cannot read, so
            // run() lets the key pass when there is one option only.
            id: "agent:view-cycle",
            keys: "Alt:c",
            group: "Agent",
            label: "Switch chat, terminal, canvas, brainstorm and review (works inside the terminal)",
            when: (ctx) => ctx.surface === "agent" && !ctx.modalOpen && centerAtRest(),
            run: () => {
                const agent = chatAgent();
                const claude = claudeAgent();
                const view = slotView();
                const asleep = claude != null && claude.sleeping != null;
                // the talk phase's brainstorm is the rail's tab, which the key does not walk (nor does the header list it,
                // unless the design is open in the center)
                const options = cellViewOptions(
                    claude != null,
                    canvas() != null,
                    docReview() != null,
                    brainstorm() != null && !brainstormTalking(),
                    asleep
                );
                const mode = asleep ? "chat" : agent != null ? getChatMode(agent) : null;
                const next = nextCellView(mode != null ? cellView(view, mode) : view, options);
                if (next == null) {
                    return false;
                }
                // an agent with no Chat option, or one asleep, keeps its stored chat mode: it wakes as it was
                if (asleep && next === "chat") {
                    setAgentView(focusId(), "terminal", Date.now());
                } else if (agent != null || next === "chat") {
                    selectCellView(focusId(), next, Date.now());
                } else {
                    setAgentView(focusId(), next, Date.now());
                }
            },
        },
        {
            id: "agent:canvas-prev",
            keys: "[",
            group: "Agent",
            label: "Previous board",
            when: boardStepReady,
            run: () => stepBoard(-1),
        },
        {
            id: "agent:canvas-next",
            keys: "]",
            group: "Agent",
            label: "Next board",
            when: boardStepReady,
            run: () => stepBoard(1),
        },
        {
            id: "agent:canvas-prev-arrow",
            keys: "ArrowLeft",
            group: "Agent",
            label: "Previous board",
            when: boardStepReady,
            run: () => stepBoard(-1),
        },
        {
            id: "agent:canvas-next-arrow",
            keys: "ArrowRight",
            group: "Agent",
            label: "Next board",
            when: boardStepReady,
            run: () => stepBoard(1),
        },
        {
            id: "agent:mark-start",
            keys: "m",
            group: "Agent",
            label: "Mark parts of the board",
            when: boardReady,
            run: () => setMarking(focusId(), true),
        },
        {
            id: "agent:mark-stop",
            keys: "m",
            group: "Agent",
            label: "Stop marking",
            when: (ctx) => inCanvas(ctx) && canvas()!.marking,
            run: () => setMarking(focusId(), false),
        },
        {
            id: "agent:canvas-send",
            keys: "Mod:Enter",
            group: "Agent",
            label: "Send the marks to the agent",
            // live inside a note input on purpose: the last note is where the user finishes; it stands down in
            // History and a session, which cover the canvas without leaving canvas mode. Live whenever a mark is
            // unsent, in Try too: Try keeps the marks, and the tray with its Send stays on screen
            when: (ctx) => {
                const s = focusedCanvasMode(model);
                return ctx.surface === "agent" && !ctx.modalOpen && centerAtRest() && s != null && s.marks.length > 0;
            },
            run: () => clickThrough("[data-canvas-send]"),
        },
        // a Doc review shown in the terminal's place; each key is live only in review mode, so it never shares a
        // key with the canvas's or the terminal's own
        {
            id: "agent:review-close",
            keys: "r",
            group: "Agent",
            label: "Back to the terminal",
            when: inReview,
            run: () => setAgentView(focusId(), "terminal", Date.now()),
        },
        {
            id: "agent:review-prev",
            keys: "[",
            group: "Agent",
            label: "Previous tab",
            when: (ctx) => inReview(ctx) && docReview()!.doc === "latex",
            run: () => stepDocReviewTab(focusId(), -1),
        },
        {
            id: "agent:review-next",
            keys: "]",
            group: "Agent",
            label: "Next tab",
            when: (ctx) => inReview(ctx) && docReview()!.doc === "latex",
            run: () => stepDocReviewTab(focusId(), 1),
        },
        {
            id: "agent:review-comment",
            keys: "c",
            group: "Agent",
            label: "Comment on the selection",
            when: inReview,
            run: () => clickThrough("[data-doc-review-comment]"),
        },
        {
            id: "agent:review-edit",
            keys: "e",
            group: "Agent",
            label: "Suggest an edit to the selection's paragraph",
            when: inReview,
            run: () => clickThrough("[data-doc-review-edit-sel]"),
        },
        // Ctrl+Enter sends whichever answer is the tray's accent button: Request changes once there is something
        // to send, else Approve. Two bindings with exclusive when()s so the cheat sheet names the answer
        {
            id: "agent:review-approve",
            keys: "Mod:Enter",
            group: "Agent",
            label: "Approve",
            when: (ctx) => reviewSend(ctx) && !reviewCanRequest(),
            run: sendReview,
        },
        {
            id: "agent:review-request",
            keys: "Mod:Enter",
            group: "Agent",
            label: "Request changes",
            when: (ctx) => reviewSend(ctx) && reviewCanRequest(),
            run: sendReview,
        },
    ];
    return chatTakesLetters(bindings, focusId);
}

// In Chat the letters are text. With the focused agent's Chat on screen and the focus where a typed character goes into
// its box (chattypingtarget.ts: a row of the tree, the conversation), every bare-letter agent key stands down and the
// letter is typed instead (agentsurface.tsx); focus read's keys stay, live only with the focus in a conversation read
// with focus read on. The bare letters still act with the agent in Terminal, or a canvas or review in its place. Each
// button's letter has an ⌥ twin (ALT_TWINS) that acts from Chat, its box included, and that a held Option shows on
// the button (keytip.tsx). On a Mac ⌥+letter types a symbol; keyutil matches the physical key, and a twin always takes
// its key so the symbol never lands in the box.
const CHAT_KEEPS = new Set([
    "agent:focus-read-next",
    "agent:focus-read-prev",
    "agent:focus-read-next-space",
    "agent:focus-read-prev-space",
]);
export const ALT_TWINS: readonly { of: string; id: string; keys: string }[] = [
    { of: "agent:chat-toggle", id: "agent:chat-toggle-alt", keys: "Alt:k" },
    { of: "agent:toggle-rail", id: "agent:toggle-rail-alt", keys: "Alt:d" },
    { of: "agent:initiative", id: "agent:initiative-alt", keys: "Alt:i" },
    { of: "agent:fullscreen", id: "agent:fullscreen-alt", keys: "Alt:f" },
    { of: "agent:float", id: "agent:float-alt", keys: "Alt:Shift:f" },
    { of: "agent:review", id: "agent:review-alt", keys: "Alt:v" },
    { of: "agent:hand-to-phone", id: "agent:hand-to-phone-alt", keys: "Alt:p" },
];
function chatTakesLetters(bindings: Binding[], focusId: () => string | null | undefined): Binding[] {
    const typing = () => chatTypingAgent(focusId()) != null;
    const out = bindings.map((b): Binding => {
        if (!isTextKey(b.keys) || CHAT_KEEPS.has(b.id)) {
            return b;
        }
        const when = b.when;
        return { ...b, when: (ctx) => (when == null || when(ctx)) && !typing() };
    });
    for (const t of ALT_TWINS) {
        const of = bindings.find((b) => b.id === t.of);
        if (of == null) {
            continue;
        }
        out.push({
            ...of,
            id: t.id,
            keys: t.keys,
            // the bare key's own conditions, read as if off a field: the chat box is a field, and the twin works there
            when: (ctx) => altChordFocusOk() && (of.when == null || of.when({ ...ctx, editable: false })),
            run: (ctx) => {
                of.run(ctx);
            },
        });
    }
    return out;
}

// The council chat's keys (councilchat.tsx publishes its cursor in councilChatNavAtom): j and k move over the ideas of
// the channel, Enter opens the focused idea's thread, p Chốts it (pins it as the council's direction), Escape closes
// the thread. Active only while the chat is on screen and focus is inside its channel or thread (an input is never
// inside: it stays editable, and its keys are its own), so elsewhere on the Agent surface nothing here is live and the
// agent keys keep j and k. The council is on screen in Agent's centre column or in Conversations' council view (onCouncil).
// Registered by the chat itself.
export function buildCouncilBindings(): Binding[] {
    // the nav is read first and unconditionally, so every predicate depends on it however the rest short-circuits
    const keys = (ctx: KeyContext) => {
        const nav = globalStore.get(councilChatNavAtom);
        return nav != null && navigateStrict(ctx) && onCouncil(ctx) && focusInCouncilChat();
    };
    const move = (dir: 1 | -1) => {
        const nav = globalStore.get(councilChatNavAtom);
        const next = nav == null ? null : moveIdea(nav.order, nav.focusedId, dir);
        if (nav != null && next != null) {
            nav.focus(next);
        }
    };
    // a button or link that has focus owns Enter, as it does anywhere on the web: Enter on Send to the others sends
    const onControl = () => {
        const tag = typeof document === "undefined" ? "" : (document.activeElement?.tagName ?? "");
        return tag === "BUTTON" || tag === "A" || tag === "SUMMARY";
    };
    return [
        {
            id: "council:next-idea",
            keys: "j",
            group: "Agent",
            label: "Next idea in the council channel",
            when: keys,
            paletteHidden: true,
            run: () => move(1),
        },
        {
            id: "council:prev-idea",
            keys: "k",
            group: "Agent",
            label: "Previous idea in the council channel",
            when: keys,
            paletteHidden: true,
            run: () => move(-1),
        },
        {
            id: "council:open-thread",
            keys: "Enter",
            group: "Agent",
            label: "Open the focused idea's thread",
            when: (ctx) => keys(ctx) && globalStore.get(councilChatNavAtom)?.focusedId != null && !onControl(),
            paletteHidden: true,
            run: () => {
                const nav = globalStore.get(councilChatNavAtom);
                if (nav?.focusedId == null) {
                    return false;
                }
                nav.open(nav.focusedId);
            },
        },
        {
            // p for pin: no council or agent binding takes it, and Telex leaves a bare p alone (its tone and vowel keys
            // are s f r x j w a e o d, and the brackets that turn into ơ ư)
            id: "council:chot",
            keys: "p",
            group: "Agent",
            label: "Set the focused idea as the council's direction",
            when: (ctx) => keys(ctx) && globalStore.get(councilChatNavAtom)?.focusedId != null,
            paletteHidden: true,
            run: () => {
                const nav = globalStore.get(councilChatNavAtom);
                // no idea under the cursor (a thread of the Chat has none): the key passes
                return nav?.focusedId == null ? false : nav.chot(nav.focusedId);
            },
        },
        {
            // Chat's Tab (agent:chat-focus-box) in the council's chat: reading it with the focus out of a box (a scroll,
            // a click on an idea or a pill), Tab puts it back in the box, the open thread's when the focus is in that
            // thread, else the channel's. Not from a field, where Tab is its own; it passes with no box on screen (the
            // Report or the Map shown)
            id: "council:focus-box",
            keys: "Tab",
            group: "Agent",
            label: "Type in the council's message box",
            when: (ctx) => navigateStrict(ctx) && onCouncil(ctx),
            paletteHidden: true,
            run: (ctx) => {
                const inThread = document.activeElement?.closest?.("[data-council-thread]") != null;
                const pick = (scope: "channel" | "thread") =>
                    document.querySelector<HTMLTextAreaElement>(
                        `${councilRoot(ctx)}[data-council-composer="${scope}"] [data-council-composer-input]`
                    );
                const box = (inThread ? pick("thread") : null) ?? pick("channel") ?? pick("thread");
                if (box == null || box.disabled) {
                    return false;
                }
                box.focus();
            },
        },
        {
            id: "council:close-thread",
            keys: "Escape",
            group: "Agent",
            label: "Close the thread or the sources (j and k move over the ideas again)",
            when: (ctx) => keys(ctx) && councilPanelOpen(),
            paletteHidden: true,
            run: () => globalStore.get(councilChatNavAtom)?.close(),
        },
    ];
}

// A council's view keys: r the Report, c the Discussion (its chat), m the Map. Each clicks its tab in the strip the view
// draws (counciltabs.tsx), so a key on the view already shown does what that click does (the Report glides to its
// body). Live wherever a council's view is on screen and focus is not in an input; the agent keys that share r, c and m
// want the terminal at rest, so they never overlap. In Agent's centre column and in Conversations' council view alike (onCouncil).
// Registered by the tab strip itself.
export const COUNCIL_TAB_KEYS = { summary: "r", discussion: "c", map: "m" } as const;
export function buildCouncilTabBindings(): Binding[] {
    const on = (ctx: KeyContext) => navigateStrict(ctx) && onCouncil(ctx);
    const tab = (id: keyof typeof COUNCIL_TAB_KEYS, label: string): Binding => ({
        id: `council:tab-${id}`,
        keys: COUNCIL_TAB_KEYS[id],
        group: "Agent",
        label,
        when: on,
        paletteHidden: true,
        run: (ctx) => clickThrough(`${councilRoot(ctx)}[data-council-tab="${id}"]`),
    });
    return [
        tab("summary", "Show the council's Report"),
        tab("discussion", "Show the council's Discussion"),
        tab("map", "Show the council's Map"),
    ];
}

// Hide file tree (the Agent panel's Files view, railfilesview.tsx): Ctrl+Shift+Y flips the one switch every agent and board
// shares. Control on a Mac too, not Mod: Cmd+Shift+Y there is the system's "Make New Sticky Note" service. Registered by
// the Files view itself, and only while it shows a file beside a tree it has room for, so with no file open, no tree or a
// panel too narrow the key is not this binding's. Not gated on editable: like the view chord it is reached from inside
// the terminal and Chat's box.
export function buildRailFilesBindings(): Binding[] {
    return [
        {
            id: "agent:files-tree",
            keys: "Ctrl:Shift:y",
            group: "Agent",
            label: "Hide or show the file tree beside the open file",
            when: (ctx) => ctx.surface === "agent" && !ctx.modalOpen,
            run: () => toggleRailFilesTree(),
        },
    ];
}

// n / p: open the next or previous file of the list through the surface's own select, in the order the list draws
// (tree or flat). false declines the key: no list showing, or already at that end (the list does not wrap). The
// open file is not marked: v is the key that marks and moves on.
function stepListFile(dir: 1 | -1): false | undefined {
    const active = globalStore.get(activeReviewAtom);
    if (active == null) {
        return false;
    }
    const tree = globalStore.get(treeModeAtom);
    const next = stepInList(listOrder(active.files, tree), active.open, dir);
    if (next == null) {
        return false;
    }
    if (tree) {
        // a collapsed folder's files are still next in line: open the folders above the file, or its row stays hidden
        globalStore.set(collapsedDirsAtom, expandToShow(globalStore.get(collapsedDirsAtom), next));
    }
    active.select(next);
}

// The name each Library tab carries on its strip (librarysurface.tsx), which the tab keys' labels repeat
const LIBRARY_TAB_LABEL: Record<LibraryTab, string> = {
    conversations: "Conversations",
    canvases: "Canvases",
    boards: "Boards",
};

// Library's own keys, which LibrarySurface activates with useKeybindings: `1` `2` `3` show its tabs, in the order the strip
// draws them, and Escape goes back out of what is open in it (the stand-in for the Back the panes draw): a session, a run, a
// pair or a council on Conversations (leaveLibraryDetail), the council unless its own panel holds the key. The rest of
// Library's keys are built elsewhere and gated on Library: the gallery's (canvases:*, built with the
// Agent surface's), the council's (buildCouncilBindings, buildCouncilTabBindings) and the Conversations list's cursor
// (buildListNavBindings, the cursor ConversationHistory publishes on `library`). With nothing open Escape is
// surface:back-home's: back over the jump that brought the person here, else Cockpit.
export function buildLibraryBindings(_model: AgentsViewModel): Binding[] {
    const tabKeys = LIBRARY_TABS.map(
        (tab, i): Binding => ({
            id: `library:tab-${i + 1}`,
            keys: String(i + 1),
            group: "Library",
            label: `Show ${LIBRARY_TAB_LABEL[tab]}`,
            when: (ctx) => navigate(ctx) && ctx.surface === "library",
            run: () => globalStore.set(libraryTabAtom, tab),
        })
    );
    return [
        ...tabKeys,
        {
            id: "library:back",
            keys: "Escape",
            group: "Library",
            label: "Back from the session, run, council or pair",
            // strict like every Escape here. Exclusive with surface:back-home (which stands down while any of these is open,
            // libraryHoldsEscape), with the gallery's Escapes (another tab) and with council:close-thread (the council's open
            // thread or Sources panel takes the press first, and this one stands down while that holds it)
            when: (ctx) => {
                const open = libraryOpen();
                return (
                    navigateStrict(ctx) &&
                    ctx.surface === "library" &&
                    (open.detail || (open.council && !councilHoldsEscape()))
                );
            },
            run: leaveLibraryDetail,
        },
    ];
}

// Diff-surface keys. `c` is the entry gesture the mockup names; Escape is the single exit; Tab jumps
// between the two compare sides. Entering compare needs a cwd and a branch, which only the surface
// knows, so `c` clicks the control the surface already draws (the same clickThrough shape
// buildJarvisBindings uses) rather than duplicating scope resolution here.
export function buildFilesBindings(): Binding[] {
    const on = (ctx: KeyContext) => ctx.surface === "files" && !ctx.editable && !ctx.modalOpen;
    const inCompare = (ctx: KeyContext) => on(ctx) && globalStore.get(compareOnAtom);
    // History keys are off while compare is on: compare has no filter row and draws no graph.
    const inHistory = (ctx: KeyContext) => on(ctx) && !globalStore.get(compareOnAtom);
    const filtering = (ctx: KeyContext) => inHistory(ctx) && anyFilterActive(globalStore.get(historyFiltersAtom));
    return [
        {
            id: "files:filter",
            keys: "/",
            group: "Diff",
            label: "Filter history",
            when: inHistory,
            run: () => {
                const el = document.querySelector<HTMLInputElement>("[data-history-filter]");
                if (el == null) {
                    return false; // no filter row on screen (a failure panel, say) — let the key pass
                }
                el.focus();
            },
        },
        {
            // Shift:g, not bare "g": g is the leader key for the surface chords, and a bare letter
            // that shadows a leader can never fire. The cheat sheet shows it as "⇧G".
            id: "files:toggle-graph",
            keys: "Shift:g",
            group: "Diff",
            label: "Toggle graph",
            when: inHistory,
            run: () => globalStore.set(graphOnAtom, !globalStore.get(graphOnAtom)),
        },
        {
            // Shift:d, not bare "d" — bare letters on this surface sit next to the g leader and "/"
            // and would shadow future chords.
            id: "files:toggle-split",
            keys: "Shift:d",
            group: "Diff",
            label: "Split / unified",
            when: on,
            run: () => {
                if (!globalStore.get(splitAvailableAtom)) {
                    return false; // too narrow to draw split (or no pane yet): the pane stays unified
                }
                globalStore.set(splitViewAtom, !globalStore.get(splitViewAtom));
            },
        },
        {
            id: "files:toggle-whitespace",
            keys: "Shift:w",
            group: "Diff",
            label: "Ignore whitespace",
            when: on,
            run: () => globalStore.set(ignoreWsAtom, !globalStore.get(ignoreWsAtom)),
        },
        {
            // Alt:z as on Code (code:wrap); the choice is per file and shared with Code and the File tab
            id: "files:wrap",
            keys: "Alt:z",
            group: "Diff",
            label: "Toggle word wrap",
            when: on,
            run: () => {
                const abs = globalStore.get(diffWrapPathAtom);
                if (abs === "") {
                    return false; // Review mode or no file open — let the key pass
                }
                toggleWrap(abs);
            },
        },
        {
            id: "files:swap-refs",
            keys: "Shift:s",
            group: "Diff",
            label: "Swap compare refs",
            when: inCompare,
            run: () => {
                const cwd = globalStore.get(filesStateAtom)?.cwd;
                if (!cwd) {
                    return false; // no repository resolved yet — nothing to re-read
                }
                void swapCompareRefs(cwd);
            },
        },
        {
            // Shift+N/Shift+P, not vim's ]c/[c: "[" and "]" already cycle surfaces globally, and
            // claiming either as a leader here would cost that on this surface. Monaco is asked where
            // the next hunk is rather than told — it computed the diff that is on screen.
            id: "files:next-change",
            keys: "Shift:n",
            group: "Diff",
            label: "Next change",
            when: on,
            // no editor mounted (nothing selected, a binary file, still loading) — decline the key
            run: () => gotoChange("next"),
        },
        {
            id: "files:prev-change",
            keys: "Shift:p",
            group: "Diff",
            label: "Previous change",
            when: on,
            run: () => gotoChange("previous"),
        },
        {
            id: "files:toggle-reviewed",
            keys: "v",
            group: "Diff",
            label: "Mark file reviewed",
            when: on,
            // no open file in a listed subject — let the key pass
            run: () => (toggleOpenFile() ? undefined : false),
        },
        {
            // n / p open without marking: v is the key that marks and moves on
            id: "files:next-file",
            keys: "n",
            group: "Diff",
            label: "Next file",
            when: on,
            run: () => stepListFile(1),
        },
        {
            id: "files:prev-file",
            keys: "p",
            group: "Diff",
            label: "Previous file",
            when: on,
            run: () => stepListFile(-1),
        },
        {
            // with focus in the diff editor, `m` is the editor's own action (diffcommentlayer.ts)
            id: "files:comment",
            keys: "m",
            group: "Diff",
            label: "Comment on lines",
            when: on,
            // no editor mounted or no source to comment for — let the key pass
            run: () => commentOnSelection(),
        },
        {
            id: "files:send-comments",
            keys: "Shift:Enter",
            group: "Diff",
            label: "Send comments",
            when: on,
            // no send bar, no comments, or a recipient that has to wait — let the key pass
            run: () => sendPendingComments(),
        },
        {
            id: "files:toggle-history",
            keys: "Shift:h",
            group: "Diff",
            label: "Log tab",
            when: on,
            run: () => {
                globalStore.set(panelTabAtom, "log");
                globalStore.set(panelFoldedAtom, false);
            },
        },
        {
            id: "files:commit-tab",
            keys: "Shift:c",
            group: "Diff",
            label: "Commit tab",
            when: on,
            run: () => {
                globalStore.set(panelTabAtom, "commit");
                globalStore.set(panelFoldedAtom, false);
                // the box is mounted by the render this just asked for, hence the frame
                requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-commit-message]")?.focus());
            },
        },
        {
            id: "files:toggle-sidebar",
            keys: "Shift:b",
            group: "Diff",
            label: "Show / hide the panel",
            when: on,
            // the fold that shows, flipped and kept as the person's own choice
            run: () => globalStore.set(panelFoldedAtom, !globalStore.get(panelShownFoldedAtom)),
        },
        {
            // Escape's order on this surface: clear filters, else leave compare, else go home. The
            // three guards are mutually exclusive by construction (this one requires filters active
            // and compare off), which is what keeps assertNoConflicts passing.
            id: "files:clear-filters",
            keys: "Escape",
            group: "Diff",
            label: "Clear filters",
            when: filtering,
            run: () => clearHistoryFilters(),
        },
        {
            // The mockup's footer says "g h" for top-of-history; g g is the vim idiom for "top".
            id: "files:top",
            keys: "g g",
            group: "Diff",
            label: "Top of history",
            when: inHistory,
            run: () => {
                globalStore.set(historyScrollAtom, 0);
                const el = document.querySelector<HTMLElement>("[data-history-scroll]");
                if (el != null) {
                    el.scrollTop = 0;
                }
            },
        },
        {
            id: "files:compare",
            keys: "c",
            group: "Diff",
            label: "Compare refs",
            when: inHistory,
            run: () => {
                // Compare lives in the Log tab: show it (and the panel) first, then press its button. When the tab is
                // already on screen the button is there to press at once.
                const shown = document.querySelector<HTMLElement>("[data-compare-button]");
                globalStore.set(panelTabAtom, "log");
                globalStore.set(panelFoldedAtom, false);
                if (shown != null) {
                    shown.click();
                    return;
                }
                // the button is mounted by the render this just asked for, hence the frame
                requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-compare-button]")?.click());
            },
        },
        {
            // same key, second meaning: inside compare, c reopens the ref pair rather than re-entering
            id: "files:change-refs",
            keys: "c",
            group: "Diff",
            label: "Change compare refs",
            when: inCompare,
            run: () => {
                const el = document.querySelector<HTMLElement>("[data-ref-pair]");
                if (el == null) {
                    return false;
                }
                el.click();
            },
        },
        {
            id: "files:refresh",
            keys: "r",
            group: "Diff",
            // Both columns, which is why this is no longer "Refresh changes": the change list polls
            // itself, so the reason to press r is usually the half that does not — the commit column.
            label: "Refresh",
            when: on,
            run: () => {
                const cwd = globalStore.get(filesStateAtom)?.cwd ?? null;
                void reloadChanges(cwd);
                // the Commit tab's list is a read of its own, on its own poll; its refresh button names this key
                if (cwd && globalStore.get(panelTabAtom) === "commit") {
                    void loadCommitList(cwd);
                }
                if (!globalStore.get(compareOnAtom)) {
                    refreshHistory();
                } else {
                    // compare draws no history: re-read the pair on screen, as a typed pair is read (the refs may
                    // have moved under it: a commit, a fetch from a terminal)
                    const refs = globalStore.get(compareRefsAtom);
                    if (cwd && refs != null) {
                        void setCompareRefs(cwd, refs.base, refs.head);
                    }
                }
                void refreshSidebar();
            },
        },
        {
            // Presses the line review tray's send button rather than sending from here: the tray owns the target, the
            // ask block and the menu of agents. A box holding text, or a button that is disabled or absent, lets the
            // key pass; in a box (editable) the box's own Ctrl+Enter adds the comment.
            id: "files:review-send",
            keys: "Mod:Enter",
            group: "Diff",
            label: "Send line comments",
            when: (ctx) => {
                const reviews = globalStore.get(lineReviewsAtom);
                return on(ctx) && canSendKey(reviews[globalStore.get(activeReviewKeyAtom)]);
            },
            run: () => {
                const el = document.querySelector<HTMLButtonElement>("[data-review-send]");
                if (el == null || el.disabled) {
                    return false;
                }
                el.click();
            },
        },
        {
            id: "files:exit-compare",
            keys: "Escape",
            group: "Diff",
            label: "Back to history",
            when: inCompare,
            run: () => leaveCompare(),
        },
        {
            id: "files:switch-side",
            keys: "Tab",
            group: "Diff",
            label: "Switch compare side",
            when: inCompare,
            run: () => {
                const c = globalStore.get(listNavAtom);
                if (c == null || c.surface !== "files") {
                    return false;
                }
                // the surface publishes its compare rows on the controller; the cast is the seam that
                // keeps listnav.ts free of this surface's row types
                const target = sideJumpTarget((c.rows ?? []) as CompareRow[], globalStore.get(compareSelectionAtom));
                if (target == null) {
                    return false; // the other side has no commits — let Tab do its normal thing
                }
                c.setCursor(target);
            },
        },
    ];
}

// `model` is what the symbol chord needs to open the search palette (paletteSeedAtom, paletteOpenAtom); the
// surface always passes it, and without one that chord has nothing to open and lets the key pass.
export function buildCodeBindings(model?: AgentsViewModel): Binding[] {
    const on = (ctx: KeyContext) => ctx.surface === "code" && !ctx.editable && !ctx.modalOpen;
    // from the editor (or any field) too: the same Code surface, where `on` stands down
    const inField = (ctx: KeyContext) => ctx.surface === "code" && ctx.editable && !ctx.modalOpen;
    // Live whenever the tree pane holds focus. Focus is read from an atom, not the DOM:
    // store.test.ts evaluates every `when` in vitest's node environment, where document is
    // undefined. !editable matters because the inline name input lives INSIDE the tree — its
    // focusin bubbles, so the atom stays true while you type a filename, and without this gate
    // Enter reaches code:tree-activate first and opens the cursor's file instead of committing
    // the name (n, F2 and Delete are stolen the same way).
    const inTree = (ctx: KeyContext) =>
        ctx.surface === "code" && !ctx.editable && !ctx.modalOpen && globalStore.get(codeTreeFocusedAtom);
    const treeKey = (key: TreeKey) => (): void | boolean => {
        const action = treeKeyAction(globalStore.get(codeRowsAtom), globalStore.get(codeCursorAtom), key);
        switch (action.kind) {
            case "move":
                globalStore.set(codeCursorAtom, action.path);
                return;
            case "toggle":
                toggleDir(action.path);
                return;
            case "open":
                void openPath(action.path);
                return;
            case "none":
                return false; // nothing to do here — let the key pass
        }
    };
    return [
        // Files have no chord of their own: the global "palette" binding owns Ctrl+P and opens the
        // search on its Files scope whenever this surface is active.
        {
            id: "code:back",
            keys: "Alt:ArrowLeft",
            group: "Code",
            label: "Back",
            when: on,
            run: () => {
                void goBack();
            },
        },
        {
            id: "code:forward",
            keys: "Alt:ArrowRight",
            group: "Code",
            label: "Forward",
            when: on,
            run: () => {
                void goForward();
            },
        },
        // Alt+arrows are not editing keys on Windows, and the editor is where a jump starts: the same two actions while a
        // field or the editor holds focus, where `on` above stands down. Complementary `when`s, so no two are live at
        // once. Not on a Mac: there Option+←/→ moves the caret a word in Monaco and every input, which these would take.
        {
            id: "code:back-from-field",
            keys: "Alt:ArrowLeft",
            group: "Code",
            label: "Back (from the editor)",
            paletteHidden: true, // duplicates code:back
            when: (ctx) => !isMacOS() && inField(ctx),
            run: () => {
                void goBack();
            },
        },
        {
            id: "code:forward-from-field",
            keys: "Alt:ArrowRight",
            group: "Code",
            label: "Forward (from the editor)",
            paletteHidden: true, // duplicates code:forward
            when: (ctx) => !isMacOS() && inField(ctx),
            run: () => {
                void goForward();
            },
        },
        {
            id: "code:refresh",
            keys: "r",
            group: "Code",
            label: "Refresh the file index",
            when: on,
            run: () => {
                void refreshIndex();
            },
        },
        {
            id: "code:diff",
            keys: "d",
            group: "Code",
            label: "Cycle the diff: HEAD, branch base, off",
            when: on,
            run: () => {
                // a plain directory has no history to diff against, as its disabled Diff button says: let the key pass
                if (globalStore.get(codePlainAtom)) {
                    return false;
                }
                void cycleDiff();
            },
        },
        {
            id: "code:wrap",
            keys: "Alt:z",
            group: "Code",
            label: "Toggle word wrap",
            // live while typing in Monaco, as VS Code's Alt+Z is; code:save's comment says why editable is not gated
            when: (ctx) => ctx.surface === "code" && !ctx.modalOpen,
            run: () => (toggleCodeWrap() ? undefined : false),
        },
        {
            id: "code:side",
            // by code, not key, so the chord is the same key on every keyboard layout
            keys: "Mod:c{Backslash}",
            group: "Code",
            label: "Open the file to the side, or close the side column",
            when: (ctx) => ctx.surface === "code" && !ctx.modalOpen,
            run: () => (toggleSide() ? undefined : false),
        },
        {
            id: "code:blame",
            keys: "b",
            group: "Code",
            label: "Toggle the blame column",
            when: on,
            run: () => {
                // a plain directory has no history, as its disabled Blame button says
                if (!globalStore.get(codePlainAtom)) {
                    toggleBlame();
                }
            },
        },
        {
            id: "code:comment",
            keys: "Alt:m",
            group: "Code",
            label: "Comment on the selection",
            // from the editor too: a comment is on what the editor has selected
            when: (ctx) => ctx.surface === "code" && !ctx.modalOpen,
            run: () => startComment(),
        },
        {
            id: "code:send-review",
            keys: "Alt:Shift:m",
            group: "Code",
            label: "Send the review",
            when: (ctx) => ctx.surface === "code" && !ctx.modalOpen,
            run: () => {
                const project = globalStore.get(codeProjectAtom);
                if (project == null || projectComments(globalStore.get(codeReviewsAtom), project.path).length === 0) {
                    return false; // no review to send, and so no toolbar to open it in
                }
                globalStore.set(codeReviewSendOpenAtom, true);
            },
        },
        {
            id: "code:save",
            keys: "Mod:s",
            group: "Code",
            label: "Save the open file",
            // overwrites the file on disk with the buffer; nothing asks first
            destructive: true,
            // deliberately NOT gated on !ctx.editable: you are typing in Monaco when you press this, so
            // the editable exclusion the bare-letter bindings use would make it unreachable. Same shape
            // as close-agent's chord, which stays live while the terminal has focus.
            when: (ctx) => ctx.surface === "code",
            run: () => {
                void saveCurrent();
            },
        },
        {
            id: "code:tree-next",
            keys: "j",
            group: "Code",
            label: "Next file or folder",
            when: inTree,
            run: treeKey("next"),
        },
        {
            id: "code:tree-prev",
            keys: "k",
            group: "Code",
            label: "Previous file or folder",
            when: inTree,
            run: treeKey("prev"),
        },
        {
            id: "code:tree-next-arrow",
            keys: "ArrowDown",
            group: "Code",
            label: "Next file or folder",
            when: inTree,
            run: treeKey("next"),
        },
        {
            id: "code:tree-prev-arrow",
            keys: "ArrowUp",
            group: "Code",
            label: "Previous file or folder",
            when: inTree,
            run: treeKey("prev"),
        },
        {
            id: "code:tree-collapse",
            keys: "ArrowLeft",
            group: "Code",
            label: "Collapse folder",
            when: inTree,
            run: treeKey("collapse"),
        },
        {
            id: "code:tree-expand",
            keys: "ArrowRight",
            group: "Code",
            label: "Expand folder",
            when: inTree,
            run: treeKey("expand"),
        },
        {
            id: "code:tree-activate",
            keys: "Enter",
            group: "Code",
            label: "Open file / toggle folder",
            when: inTree,
            run: treeKey("activate"),
        },
        {
            id: "code:new-file",
            keys: "n",
            group: "Code",
            label: "New file in the cursor's directory",
            when: inTree,
            run: () => startCreate(false),
        },
        {
            id: "code:new-folder",
            keys: "Shift:n",
            group: "Code",
            label: "New folder in the cursor's directory",
            when: inTree,
            run: () => startCreate(true),
        },
        {
            id: "code:rename",
            keys: "F2",
            group: "Code",
            label: "Rename the cursor row",
            when: inTree,
            run: () => {
                const cursor = globalStore.get(codeCursorAtom);
                if (cursor == null) {
                    return false; // nothing named, so let the key pass
                }
                startRename(cursor);
            },
        },
        {
            id: "code:delete",
            keys: "Delete",
            group: "Code",
            label: "Delete the cursor row",
            when: inTree,
            run: () => {
                const cursor = globalStore.get(codeCursorAtom);
                const row = globalStore.get(codeRowsAtom).find((r) => r.path === cursor);
                if (row == null) {
                    return false;
                }
                confirmDelete(row.path, row.kind === "dir");
            },
        },
        {
            id: "code:search",
            keys: "Mod:Shift:f",
            group: "Code",
            label: "Search file contents",
            // like Ctrl+P and save's Ctrl+S, deliberately NOT gated on !editable:
            // the caret is in Monaco when you want this, so a bare letter would be unreachable
            when: (ctx) => ctx.surface === "code" && !ctx.modalOpen,
            run: () => {
                globalStore.set(codeSearchModeAtom, "search");
                focusCodeSidebarOpener();
                // the pane focuses its input only on mount: nothing remounts it when Search is already
                // showing, and a collapsed sidebar mounts it hidden, where focus() does nothing
                window.requestAnimationFrame(focusCodeSearchInput);
            },
        },
        // F12 and Shift+F12 are Monaco's own chords for these two; this dispatcher runs on window capture, so these
        // win while the caret is in the editor, which is where they are pressed — hence the surface gate rather than
        // !editable. The symbol chord is Alt+O, not the VS Code Ctrl+Shift+O: Mod+Shift+O is "Open a tool" here.
        {
            id: "code:definition",
            keys: "F12",
            group: "Code",
            label: "Go to the definition of the word at the caret",
            when: (ctx) => ctx.surface === "code" && !ctx.modalOpen,
            run: () => {
                const at = caretWord();
                if (at == null || model == null) {
                    return false; // no editor, or no word under the caret — let the key pass
                }
                void goToDefinition(model, at.word, at.lang).then((listed) => {
                    if (listed) {
                        focusCodeSidebarOpener(); // a collapsed sidebar would hide the candidates
                    }
                });
            },
        },
        {
            id: "code:references",
            keys: "Shift:F12",
            group: "Code",
            label: "Find references to the word at the caret",
            when: (ctx) => ctx.surface === "code" && !ctx.modalOpen,
            run: () => {
                const at = caretWord();
                if (at == null) {
                    return false;
                }
                focusCodeSidebarOpener();
                void findReferences(at.word);
            },
        },
        {
            id: "code:symbols",
            keys: "Alt:o",
            group: "Code",
            label: "Go to a symbol in the open file",
            when: (ctx) => ctx.surface === "code" && !ctx.modalOpen,
            run: () => {
                if (model == null) {
                    return false;
                }
                globalStore.set(model.paletteSeedAtom, "@");
                globalStore.set(model.paletteOpenAtom, true);
            },
        },
        {
            id: "code:focus-tree",
            keys: "Alt:t",
            group: "Code",
            label: "Focus the file tree",
            // reaching the tree from a writable editor needs a modified key; a bare letter is
            // swallowed by Monaco, which is why the finder moved to Ctrl+P
            when: (ctx) => ctx.surface === "code" && !ctx.modalOpen,
            run: focusCodeTreeFromAnywhere,
        },
        {
            // VS Code's Explorer key, for the same move
            id: "code:focus-tree-explorer",
            keys: "Mod:Shift:e",
            group: "Code",
            label: "Focus the file tree (VS Code's Explorer key)",
            paletteHidden: true, // duplicates code:focus-tree
            when: (ctx) => ctx.surface === "code" && !ctx.modalOpen,
            run: focusCodeTreeFromAnywhere,
        },
        {
            id: "code:focus-editor",
            keys: "Alt:e",
            group: "Code",
            label: "Focus the editor",
            when: (ctx) => ctx.surface === "code" && !ctx.modalOpen,
            run: () => {
                // Both edit-context hosts: the EditContext div Monaco uses by default since 0.52, and
                // the legacy textarea. `.monaco-editor textarea` alone matches the readonly aria-hidden
                // IME textarea first, so focus landed somewhere that swallows every keystroke.
                const host = document.querySelector<HTMLElement>(
                    ".monaco-editor .native-edit-context, .monaco-editor textarea.inputarea"
                );
                if (host == null) {
                    return false; // no editor open — let the key pass
                }
                host.focus();
            },
        },
    ];
}

// The Setup surface's Memory tab keys, registered by the tab while it is mounted, so the surface check is
// enough to keep them off every other tab. A verdict key does what its button does, and nothing while the
// button is disabled.
export function buildMemoryBindings(): Binding[] {
    const on = (ctx: KeyContext) => ctx.surface === "setup" && navigateStrict(ctx);
    const bind = (id: string, keys: string, label: string, run: () => void | boolean): Binding => ({
        id: `memory:${id}`,
        keys,
        group: "Setup · Memory",
        label,
        when: on,
        paletteHidden: true,
        run,
    });
    // the project shown, when it is in the card view (one memory at a time); null in the table view
    const cardProject = (): MemHygieneProject | null => {
        const { project } = memorySelection();
        return project != null && memoryViewOf(project) === "cards" ? project : null;
    };
    const move = (delta: number) => () => {
        const cards = cardProject();
        if (cards != null) {
            const shown = shownCard(cards, globalStore.get(memorySelectedChangeAtom));
            const next = stepQueue(cards, shown?.id ?? null, delta);
            if (next == null) {
                return false;
            }
            selectMemoryChange(next);
            return;
        }
        const { project, change } = memorySelection();
        const next = project == null ? null : stepChange(project, change?.id ?? null, delta);
        if (next == null) {
            return false;
        }
        selectMemoryChange(next);
    };
    // the card view: the key presses the shown card's enabled button that carries it (cardKeyAction)
    const cardKey = (key: string): boolean => {
        const cards = cardProject();
        const change = cards == null ? null : shownCard(cards, globalStore.get(memorySelectedChangeAtom));
        if (cards == null || change == null || globalStore.get(memoryBusyAtom)) {
            return false;
        }
        const action = cardKeyAction(memoryCard(cards, change, Date.now()), key);
        if (action == null) {
            return false;
        }
        fireAndForget(() => decideMemory(cards.project, change.id, action));
        return true;
    };
    const decide = (verdict: MemVerdict, allowed: (p: MemHygieneProject, c: MemChange) => boolean) => () => {
        const { project, change } = memorySelection();
        if (project == null || change == null || globalStore.get(memoryBusyAtom) || !allowed(project, change)) {
            return false;
        }
        fireAndForget(() => decideMemory(project.project, change.id, verdict));
    };
    // a key's card-view action, else its table-view one
    const either = (key: string, table: () => void | boolean) => () => {
        if (cardProject() != null) {
            return cardKey(key);
        }
        return table();
    };
    return [
        bind("next", "j", "Next change", move(1)),
        bind("prev", "k", "Previous change", move(-1)),
        bind("next-arrow", "ArrowDown", "Next change", move(1)),
        bind("prev-arrow", "ArrowUp", "Previous change", move(-1)),
        bind("apply", "a", "Apply the change", either("a", decide("apply", canApply))),
        bind(
            "keep",
            "x",
            "Keep as is",
            either(
                "x",
                decide("keep", (_p, c) => isPending(c))
            )
        ),
        bind(
            "undo",
            "u",
            "Undo an applied change, or review a kept one again",
            either("u", () => {
                const c = memorySelection().change;
                return decide(c?.status === "applied" ? "undo" : "reopen", (_p, ch) => !isPending(ch))();
            })
        ),
        // the card view only: the table has no Delete
        bind("delete", "d", "Delete the memory", () => (cardProject() != null ? cardKey("d") : false)),
    ];
}

// The Final check viewer's keys, registered by the viewer itself while it is mounted. Gated on the viewer's own
// atom rather than on !modalOpen: that atom is what makes modalOpen true, which is how these win over the Jarvis
// list's arrows registered before them, and over Escape on the run sheet underneath.
export function buildFinalShotsBindings(handlers: {
    scenario(d: 1 | -1): void;
    shot(d: 1 | -1): void;
    zoom(): void;
    steps(): void;
    close(): void;
}): Binding[] {
    const open = () => globalStore.get(finalShotsViewerOpenAtom);
    const bind = (id: string, keys: string, label: string, run: () => void): Binding => ({
        id: `final-shots:${id}`,
        keys,
        group: "Final check viewer",
        label,
        when: open,
        paletteHidden: true,
        run,
    });
    return [
        bind("prev-scenario", "ArrowUp", "Previous scenario", () => handlers.scenario(-1)),
        bind("next-scenario", "ArrowDown", "Next scenario", () => handlers.scenario(1)),
        bind("prev-shot", "ArrowLeft", "Previous screenshot", () => handlers.shot(-1)),
        bind("next-shot", "ArrowRight", "Next screenshot", () => handlers.shot(1)),
        bind("zoom", "z", "Fit / actual size", handlers.zoom),
        bind("steps", "s", "Show or hide the steps", handlers.steps),
        bind("close", "Escape", "Close the viewer", handlers.close),
    ];
}

// The Jarvis tour's keys, registered by the tour while it shows. Gated on its own atom, which the dispatcher counts
// as modalOpen, so the Brief's list keys and the run sheet's Escape stand down under it.
export function buildJarvisTourBindings(handlers: { next(): void; back(): void; close(): void }): Binding[] {
    const open = () => globalStore.get(tourAtom) != null;
    const bind = (id: string, keys: string, label: string, run: () => void): Binding => ({
        id: `jarvis-tour:${id}`,
        keys,
        group: "Jarvis tour",
        label,
        when: open,
        paletteHidden: true,
        run,
    });
    return [
        bind("next", "ArrowRight", "Next step", handlers.next),
        bind("next-enter", "Enter", "Next step", handlers.next),
        bind("back", "ArrowLeft", "Previous step", handlers.back),
        bind("close", "Escape", "End the tour", handlers.close),
    ];
}

// The Study surface's tour keys, registered by the tour while it shows. The same four keys as the Jarvis tour's, gated on
// the study tour's own atom (which the dispatcher counts as modalOpen), so neither tour's keys act on the other.
export function buildStudyTourBindings(handlers: { next(): void; back(): void; close(): void }): Binding[] {
    const open = () => globalStore.get(studyTourAtom) != null;
    const bind = (id: string, keys: string, label: string, run: () => void): Binding => ({
        id: `study-tour:${id}`,
        keys,
        group: "Study tour",
        label,
        when: open,
        paletteHidden: true,
        run,
    });
    return [
        bind("next", "ArrowRight", "Next step", handlers.next),
        bind("next-enter", "Enter", "Next step", handlers.next),
        bind("back", "ArrowLeft", "Previous step", handlers.back),
        bind("close", "Escape", "End the tour", handlers.close),
    ];
}

// The chunk statuses in the order the chunk view's 1–6 choose them (spec decision 9)
export const CHUNK_STATUS_KEYS = ["pending", "active", "blocked", "deferred", "skipped", "done"] as const;

// The initiative sheet's keys (spec decision 7 and 9): every one defined here, each view activating the handlers it
// has with useKeybindings. The plan view passes `step` (its chunk cursor) and `open` (the chunk under it); the chunk
// view (Task 7) passes `step` (its neighbouring chunk), `statusMenu`, `setStatus` and `back`. A handler a view leaves
// out lets its key pass. Gated on the sheet's own atoms: the sheet is no dialog, so ctx.modalOpen stays false under it
// and the Brief's keys stay live; buildListNavBindings stands down while the sheet holds an initiative, so j, k and
// Enter reach these.
export type InitiativeSheetHandlers = {
    step?: (delta: 1 | -1) => boolean | void;
    open?: () => boolean | void;
    statusMenu?: () => boolean | void;
    setStatus?: (status: string) => boolean | void;
    back?: () => boolean | void;
};

export function buildInitiativeSheetBindings(handlers: InitiativeSheetHandlers): Binding[] {
    const onSheet = (ctx: KeyContext) =>
        ctx.surface === "jarvis" && !ctx.editable && !ctx.modalOpen && globalStore.get(initiativeSheetOpenAtom);
    const onChunk = (ctx: KeyContext) =>
        ctx.surface === "jarvis" && !ctx.editable && !ctx.modalOpen && globalStore.get(chunkViewOpenAtom);
    const bind = (
        id: string,
        keys: string,
        label: string,
        when: (ctx: KeyContext) => boolean,
        run: () => boolean | void
    ): Binding => ({
        id: `jarvis:sheet-${id}`,
        keys,
        group: "Jarvis",
        label,
        when,
        paletteHidden: true,
        run,
    });
    return [
        bind("next-chunk", "j", "Next chunk", onSheet, () => (handlers.step != null ? handlers.step(1) : false)),
        bind("prev-chunk", "k", "Previous chunk", onSheet, () => (handlers.step != null ? handlers.step(-1) : false)),
        bind("open-chunk", "Enter", "Open the chunk under the cursor", onSheet, () =>
            handlers.open != null ? handlers.open() : false
        ),
        bind("status-menu", "s", "Change the chunk's status", onChunk, () =>
            handlers.statusMenu != null ? handlers.statusMenu() : false
        ),
        ...CHUNK_STATUS_KEYS.map((status, i) =>
            bind(`status-${i + 1}`, String(i + 1), `Mark the chunk ${status}`, onChunk, () =>
                handlers.setStatus != null ? handlers.setStatus(status) : false
            )
        ),
        bind("chunk-back", "Escape", "Back to the initiative", onChunk, () =>
            handlers.back != null ? handlers.back() : false
        ),
    ];
}

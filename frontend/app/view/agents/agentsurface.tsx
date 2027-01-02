// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent (Focus) surface: AgentTree | center [| AgentDetailsRail]. The rail is toggleable
// (railVisibleAtom, default on, `d` key): the surface is normally 3 panes, 2 plus the 44px strip with the rail
// closed; a plain terminal has none (the project tree is the way to the others). A terminal chosen takes the centre as
// an agent does, under a slim TerminalPaneHead; one you move to the panel ("Move to the panel") sits in a third grid
// row under the agent, which folds to a strip (terminaldock.ts).
// The center is the focused agent's live Claude Code terminal (CockpitFocusPane) — the real TUI,
// not a narrated transcript; an AgentHeader bar sits above it for identity + the rail toggle. The terminal
// stack is up to four of them in a 2x2 CSS grid (agentgrid.ts, gridstore.ts): focusIdAtom stays the single
// selection, and the surface reconciles the saved grid against it, so every route that selects an agent or a
// terminal obeys one rule. With no explicit focus it defaults (resolveShownAgent, cockpitsurfacemodel.ts; handoff
// dc.html:1790 `focusAgent = …find(fid) || list[0]`) — never the cockpit's card grid; only a zero-agent roster
// shows an empty state. The center is not always the terminal: centerModeAtom (agentcenter.ts) swaps it for one
// council, a project's Overview or a held agent, the terminal stack staying mounted but hidden, and
// with no agent those still get the tree beside them (the empty state is only for the terminal mode).
// Routing is shell-side (this file is imported only by cockpitshell.tsx) so agents.tsx
// never imports CockpitFocusPane, keeping the agents -> focus-pane -> blockregistry -> agents eval
// cycle broken.

import { CockpitFocusPane } from "@/app/cockpit/focus-pane";
import { PanelErrorBoundary } from "@/app/element/errorboundary";
import { restoringModalFocus, setModalFocusFallback } from "@/app/modals/modalfocus";
import { atoms } from "@/app/store/global-atoms";
import { globalStore } from "@/app/store/jotaiStore";
import { buildAgentBindings } from "@/app/store/keybindings/bindings";
import { deriveKeyContext, focusClaimed, isEditableTarget } from "@/app/store/keybindings/dispatcher";
import { useKeybindings } from "@/app/store/keybindings/store";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { liveBubbles, panelBoard } from "@/app/view/boards/boardbubbles";
import {
    boardBubblesAtom,
    boardLeft,
    boardStageAtom,
    bubbleAloneAtom,
    keepBoardLeft,
    pruneBoardBubbles,
    setReportedAgents,
    showAloneUnlessInFront,
    stageShownAtom,
    syncBoardReaders,
} from "@/app/view/boards/boardbubblesstore";
import { boardCellId } from "@/app/view/boards/boardcell";
import { boardKey, parseBoardKey, type BoardSplit } from "@/app/view/boards/boardentries";
import { BoardCell } from "@/app/view/boards/boardsplit";
import { dismissBoard, dockBubble } from "@/app/view/boards/boardsplitstore";
import { useBoardList } from "@/app/view/boards/boardstore";
import { CodePeekContext } from "@/app/view/code/codepeekhost";
import { dismissRouteBand } from "@/app/view/jarvis/jarvisroutestore";
import { getLastCommandAtom, setLastCommand } from "@/app/view/term/lastcommand";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue, useSetAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import { MotionConfig } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { activeNavOrder } from "./activenav";
import { centerModeAtom, showTerminal, type CenterMode } from "./agentcenter";
import { getProcExitAtom } from "./agentcontrollerstore";
import { AgentDetailsRail } from "./agentdetailsrail";
import {
    onScreenGrid,
    placementStyle,
    projectGridsEquals,
    reconcileProjectGrids,
    shownGrid,
    visibleCells,
    type GridState,
} from "./agentgrid";
import { AgentHeader } from "./agentheader";
import { AgentLaunchHero } from "./agentlaunchhero";
import type { AgentsViewModel } from "./agents";
import { asksInTerminal, projectOf, type AgentVM } from "./agentsviewmodel";
import { AgentTreeSlot } from "./agenttreeslot";
import { appShows } from "./appmodel";
import { AppPane } from "./apppane";
import { appStatesAtom } from "./appstore";
import { headerInBar } from "./barheader";
import { barHeaderSlotAtom, barSceneAtom, NO_BAR_SCENE } from "./barheaderstore";
import { BoardRail } from "./boardrail";
import { ChatBoardDialog } from "./brainstormbandview";
import { compactedSummary, procExited, talkInRail } from "./brainstormmodel";
import { BrainstormPane } from "./brainstormpane";
import { brainstormRailSlotAtom } from "./brainstormrail";
import { maybeOpenRailFirst } from "./brainstormroute";
import { brainstormAtom, shownBrainstormFile } from "./brainstormstore";
import { CanvasPane } from "./canvaspane";
import { useCanvasPoller } from "./canvaspoller";
import { canvasStateAtom } from "./canvasstore";
import { cellInputOf } from "./cellinput";
import { nextCellOrder } from "./cellorder";
import { bubbleIds, cellLook, windowBack, windowLeft, windowToOpen } from "./chatbubble";
import { draftWindowId } from "./chatbubbledraft";
import { BubbleDraft } from "./chatbubbledraftview";
import {
    bubbleFoldedAtom,
    bubbleFoldingAtom,
    bubbleHandoffAtom,
    bubbleOpenAtom,
    bubbleSplitAtom,
    draftSentAtom,
    foldBubble,
    foldBubbleMoving,
    reopenBubble,
    toggleBubble,
    toggleBubbleSplit,
} from "./chatbubblestore";
import { BubbleStack, BubbleWindowBar } from "./chatbubbleview";
import { insertIntoChatBox } from "./chatinsert";
import { chatCapable, shownChatMode, showsChat } from "./chatmode";
import { chatModeAtom } from "./chatmodestore";
import { ChatLayer } from "./chatpane";
import { chatInCentre } from "./chatspotlight";
import { chatInCentreAtom } from "./chatspotlightstore";
import { typedIntoChat } from "./chattypeinto";
import { chatTypingAgent } from "./chattypingtarget";
import { hiddenTabsAtom, leavingTabsAtom, withoutTabs } from "./closingstore";
import { closedSuccessor, keepFocused, resolveShownAgent, rosterLoadPhase } from "./cockpitsurfacemodel";
import { CouncilPane } from "./councilpane";
import { DivergenceBanner } from "./divergencebanner";
import { autoOpenedAskIdsAtom, shouldAutoOpen } from "./docreview";
import { DocReviewPane } from "./docreviewpane";
import { docReviewStateAtom, openReview } from "./docreviewstore";
import { EndedTranscript } from "./endedtranscript";
import { finalRowFocusId } from "./finalstage";
import { FinalStagePane } from "./finalstagepane";
import { floatModeAtom } from "./floatstore";
import { subjectDecision } from "./focussubject";
import { focusIntentAtom } from "./focusswitch";
import { GridCellBar } from "./gridcellbar";
import { mentionTarget } from "./griddrop";
import { GridDropOverlay } from "./griddropoverlay";
import { GridSashes, gridSizesAtom, sashTemplate, sizesOf } from "./gridsash";
import {
    agentGridAtom,
    currentGrid,
    eligibleIds,
    gridEligibility,
    openInSplit,
    projectGridsAtom,
    removeFromGrid,
    settlePendingSplit,
} from "./gridstore";
import { HeldAskBar } from "./heldaskbar";
import { HeldPane } from "./heldpane";
import { JarvisRouteBand } from "./jarvisrouteband";
import { typedIntoAgent } from "./jarvisroutebandmodel";
import { rosterSeededAtom } from "./liveagents";
import { agentFocusFallback } from "./modalfocusfallback";
import { PairPane } from "./pairpane";
import { nextPaneMounts, NO_PANES } from "./panemounts";
import { PeerPane } from "./peerpane";
import { ProjectOverview } from "./projectoverview";
import { appSurfaceService } from "./railapps";
import { appSurfaceIdAtom, railPinsAtom } from "./railappsstore";
import {
    dockedTerminalAtom,
    moveToDock,
    railNarrowVisibleAtom,
    railVisibleAtom,
    railWideVisibleAtom,
    terminalDockDragAtom,
    terminalDockFoldedAtom,
    terminalDockHeightAtom,
    terminalDockMaxAtom,
    terminalFullscreenAtom,
    undock,
} from "./railstore";
import { projectFocusTarget } from "./railterminals";
import { ReviewPage } from "./reviewpage";
import { sameRosterShape, useLiveAgent } from "./rostershare";
import { isEndedWorkerId } from "./runlineage";
import { shownServices } from "./serviceseen";
import { reportServicesSeen, serviceByTabAtom, servicesAtom } from "./servicesstore";
import { SleepingCard } from "./sleepingcard";
import { SleepingTranscript } from "./sleepingtranscript";
import { StartupLoader } from "./startuploader";
import { SubagentInterior } from "./subagentinterior";
import { focusSubagentAtom } from "./subagentsstore";
import { recentTabsAtom } from "./tabswitcherstore";
import { clampDockHeight, splitDock } from "./terminaldock";
import { DOCK_STRIP_PX, TerminalDockBar, TerminalDockStrip } from "./terminaldockbar";
import { headSubject } from "./terminalpanehead";
import { TerminalPaneHead } from "./terminalpaneheadview";
import { useSessionsScan } from "./usesessionsscan";
import { WorktreeGoneCard } from "./worktreegonecard";
import { goneTerminalIdsAtom, useWorktreeGoneChecks } from "./worktreegonestore";

// A view of one agent, drawn with the roster's current object for it and again whenever that agent changes: the surface
// itself holds the roster by its shape (see its first lines).
function LiveAgent<T extends AgentVM>({
    model,
    agent,
    children,
}: {
    model: AgentsViewModel;
    agent: T;
    children: (agent: T) => React.ReactNode;
}) {
    return <>{children(useLiveAgent(model, agent))}</>;
}

export function AgentSurface({ model, tabId }: { model: AgentsViewModel; tabId: string }) {
    const focusId = useAtomValue(model.focusIdAtom);
    // the roster as far as it lays the surface out: an event that changes only what a view draws of its agent (its
    // activity line, its age, its usage: ROW_ONLY in rostershare.ts) leaves this as it was, so the surface is not drawn
    // again for it. Every view below that is handed an agent takes it through LiveAgent, which reads the current one
    const agents = useAtomValue(useMemo(() => selectAtom(model.agentsAtom, (list) => list, sameRosterShape), [model]));
    const terminals = useAtomValue(model.terminalsAtom);
    const order = useAtomValue(model.orderAtom);
    const fullscreen = useAtomValue(terminalFullscreenAtom);
    // the details rail open (`d`): a brainstorm puts its own rail in the details rail's place (BrainstormRailSlot)
    const railVisible = useAtomValue(railVisibleAtom);
    const focusSub = useAtomValue(focusSubagentAtom);
    const ended = useAtomValue(model.endedWorkerAtom);
    const stage = useAtomValue(model.finalStageAtom);
    const seeded = useAtomValue(rosterSeededAtom);
    // which agents wavesrv's roster holds (the base roster: a booting agent is in `agents` before it is in this one), as a
    // string so the surface is drawn again only when an agent reports in or leaves, not on every status event
    const reportedKey = useAtomValue(
        useMemo(
            () =>
                selectAtom(model.baseRosterAtom, (list) =>
                    list
                        .map((a) => a.id)
                        .sort()
                        .join("\n")
                ),
            [model]
        )
    );
    const gridState = useAtomValue(agentGridAtom);
    // The board in front, if any (boardbubbles.ts stageOnScreen): it shows alone in the grid below, the agents attached to it
    // as bubbles in its corner. A board is no cell of a grid, so the grid state above never holds it.
    const stageKey = useAtomValue(stageShownAtom(model));
    const stageBoard = useMemo(() => (stageKey != null ? (parseBoardKey(stageKey) ?? null) : null), [stageKey]);
    const boardBubbles = useAtomValue(boardBubblesAtom);
    const stageSet = useAtomValue(boardStageAtom);
    // what the centre column shows: the terminal, a council, a project's Overview or a held agent (agentcenter.ts).
    // The terminal stack below stays mounted, hidden, in the others.
    const centerMode = useAtomValue(centerModeAtom);
    const wrapRef = useRef<HTMLDivElement>(null);
    // Focusable set = agents + background terminals. handoff (dc.html:1790): focusAgent = …find(fid) ||
    // list[0] — the Focus surface always shows something. With nothing in focus resolveShownAgent picks it (the
    // order is documented there; a terminal only when there is no agent), and holds the skeleton while the roster
    // loads and none of a saved grid's agents has arrived. focusId is kept "always real" (initialized to a
    // default, never empty). A done task's worker has no terminal to mount, so it is focusable without being
    // mountable; so is a run's final stage before a verifier session stands for it.
    const mountable = [...agents, ...terminals];
    const found =
        focusId != null ? (mountable.find((a) => a.id === focusId) ?? ended?.agent ?? stage?.agent) : undefined;
    // a tab that drops off the roster for a moment without closing keeps the centre and the focus (keepFocused)
    const tabIds = useAtomValue(atoms.workspace)?.tabids;
    const lastFoundRef = useRef<AgentVM | undefined>(undefined);
    // one being closed is no longer open, though wavesrv still lists it (closingstore.ts)
    const hiddenTabs = useAtomValue(hiddenTabsAtom);
    const chosen = keepFocused(
        focusId,
        found,
        lastFoundRef.current,
        (id) => !hiddenTabs.has(id) && (tabIds?.includes(id) ?? false)
    );
    useEffect(() => {
        if (found != null) {
            lastFoundRef.current = found;
        }
    }, [found]);
    // A terminal chosen takes the centre, as an agent does, and focusIdAtom keeps its id (Ctrl+Tab's recent list follows
    // it, which is how the quick flip returns to the agent). The terminal in the panel (moved there by "Move to the
    // panel") is the one thing splitDock keeps out of the centre; the effect below writes the dock atom to what it says.
    const dockedId = useAtomValue(dockedTerminalAtom);
    const dock = splitDock({ focused: chosen, docked: dockedId, agents, terminals });
    const focused = dock.focused;
    // The grid's cells are live agents and terminals with a terminal, but not the one in the panel (it has its own
    // place; a stored cell it held is pruned). A done worker's transcript replaces the grid (terminalShown), which leaves
    // the saved grid as it was.
    // `eligible` is the tabs only (what focus, the fallback and the neighbour choose among); `gridEligible` is the same set
    // spelled for the grids, which is what they reconcile against.
    const gridTabs = useMemo(
        () => [...agents, ...terminals.filter((t) => t.id !== dock.dockedId)],
        [agents, terminals, dock.dockedId]
    );
    const eligible = useMemo(() => eligibleIds(gridTabs), [gridTabs]);
    const { eligible: gridEligible, projectOf: tabProjects } = useMemo(() => gridEligibility(gridTabs), [gridTabs]);
    // the tree's nav order while the chosen item is live, so when it closes its place goes to the row beside it
    // rather than the top of the roster
    const navOrderRef = useRef<string[]>([]);
    useEffect(() => {
        if (chosen != null) {
            navOrderRef.current = activeNavOrder(model);
        }
    }, [chosen?.id, agents, terminals, model]);
    // when it closes, its place goes to the tab in view before it (Ctrl+Tab's history), else the row beside it
    const recent = useAtomValue(recentTabsAtom);
    const neighbour =
        focusId != null && chosen == null ? closedSuccessor(recent, navOrderRef.current, focusId, eligible) : undefined;
    const { agent, hold: holdForGrid } = resolveShownAgent({
        focused,
        agents,
        terminals,
        firstInOrder: order[0],
        grid: gridState,
        eligible,
        seeded,
        neighbour,
    });
    // The focused tab is being closed: the row its place goes to is marked at the press, before the agent has drawn, as a
    // switch marks the one it goes to (focusswitch.ts). Chosen as the render above will choose it, from what is left; the
    // tree clears the mark once the focus lands. A close that failed before that clears its own.
    const closeMarkRef = useRef<string | null>(null);
    useEffect(() => {
        return globalStore.sub(leavingTabsAtom, () => {
            const leaving = globalStore.get(leavingTabsAtom);
            if (focusId == null || !leaving.has(focusId)) {
                if (closeMarkRef.current != null && globalStore.get(focusIntentAtom) === closeMarkRef.current) {
                    globalStore.set(focusIntentAtom, null);
                }
                closeMarkRef.current = null;
                return;
            }
            const left = new Set([...eligible].filter((id) => !leaving.has(id)));
            const next = resolveShownAgent({
                focused: undefined,
                agents: withoutTabs(agents, leaving),
                terminals: withoutTabs(terminals, leaving),
                firstInOrder: order.find((id) => !leaving.has(id)),
                grid: gridState,
                eligible: left,
                seeded,
                neighbour: closedSuccessor(recent, navOrderRef.current, focusId, left),
            }).agent;
            if (next != null) {
                closeMarkRef.current = next.id;
                globalStore.set(focusIntentAtom, next.id);
            }
        });
    }, [focusId, agents, terminals, order, gridState, eligible, seeded, recent]);
    const showSub = focusSub != null && focusSub.parentId === agent?.id;
    const brainstorm = useAtomValue(brainstormAtom(agent?.id ?? ""));
    const brainstormMode = brainstorm?.mode === "brainstorm";
    // The talk phase (talkInRail, the rule brainstormTalks reads off the store): the brainstorm's question lives in the
    // details rail's Brainstorm tab, so the design the center may show over Chat keeps the details rail in the slot's
    // place. Asked of the subscribed state, so the surface is drawn again when the file changes or the agent exits
    const talkExit = useAtomValue(getProcExitAtom(agent?.blockId ?? ""));
    const brainstormTalk =
        brainstormMode &&
        agent != null &&
        talkInRail(shownBrainstormFile(brainstorm), brainstorm!, procExited(talkExit, agent.sleeping));
    // an agent with a brainstorm never shows its canvas: the brainstorm pane opens its boards
    const canvasMode = useAtomValue(canvasStateAtom(agent?.id ?? ""))?.mode === "canvas" && brainstorm == null;
    const reviewMode = useAtomValue(docReviewStateAtom(agent?.id ?? ""))?.mode === "review";
    // a pinned app's page or waiting card (apppane.tsx), over its terminal
    const app = useAtomValue(appStatesAtom)[agent?.kind === "terminal" ? agent.id : ""];
    const appMode = appShows(app) !== "terminal";
    // what shows in the terminal's place; the canvas, the review and the brainstorm are exclusive (agentview.ts), and
    // an app is a terminal, which has none of them
    const swapped = reviewMode
        ? "review"
        : brainstormMode
          ? "brainstorm"
          : canvasMode
            ? "canvas"
            : appMode
              ? "app"
              : null;
    // a compaction the user has not seen, said above the terminal; with the pane up the pane says it itself
    const compacted = brainstorm?.file?.compacted;
    const showCompacted = swapped == null && compacted != null && compacted > brainstorm!.lastViewedMs;
    useCanvasPoller(model, agent);

    // The board in front while the focused tab was on the roster: what the person saw when it closed. Read when a close
    // hands the focus on (below), after the closed tab has left the stage's reckoning.
    const frontAtCloseRef = useRef<string | null>(null);
    useEffect(() => {
        if (found != null) {
            frontAtCloseRef.current = stageKey;
        }
    }, [found, stageKey]);
    // sync focusId to the defaulted agent so the tree highlights it and ←/→ start from the right place. When the focused
    // tab closed (chosen gone), the tab its place goes to is a bubble shown alone unless its board was the one in front,
    // as a tree pick is (pickFromTree): closing an agent seen alone does not throw the next one onto its board.
    useEffect(() => {
        if (agent != null && focusId !== agent.id) {
            if (focusId != null && chosen == null) {
                showAloneUnlessInFront(agent.id, frontAtCloseRef.current);
            }
            globalStore.set(model.focusIdAtom, agent.id);
        }
    }, [agent?.id, focusId, model]);

    // a terminal opened "in a split" (the tool picker's Mod+Enter) takes its cell under the agent once it is live
    useEffect(() => {
        settlePendingSplit(model);
    }, [terminals, model]);

    // the dock atom follows splitDock: empty once its terminal closed, was chosen (it takes the centre) or has no agent
    // left to sit under
    useEffect(() => {
        if (globalStore.get(dockedTerminalAtom) !== dock.dockedId) {
            globalStore.set(dockedTerminalAtom, dock.dockedId);
        }
        if (dock.dockedId == null && globalStore.get(terminalDockMaxAtom)) {
            globalStore.set(terminalDockMaxAtom, false);
        }
    }, [dock.dockedId]);

    // The grids follow the roster and the focus (reconcileProjectGrids): the focused tab's project's grid is the one
    // shown, agents that left are pruned, and the focused agent takes its cell or the focused cell. Memoized in render,
    // not left to the effect, so the cells drawn below are already right; written back only when it differs, which
    // makes it a fixed point (the reconcile is idempotent). The write is skipped when the stored grids moved on since
    // this render (a drop or an x landing before the effect flushed): the next render reconciles those instead of this
    // stale snapshot.
    const projectGrids = useAtomValue(projectGridsAtom);
    const reconciledGrids = useMemo(
        () =>
            reconcileProjectGrids(projectGrids, {
                focusId: agent?.id,
                eligible: gridEligible,
                projectOf: tabProjects,
                seeded,
            }),
        [projectGrids, agent?.id, gridEligible, tabProjects, seeded]
    );
    const reconciled = shownGrid(reconciledGrids);
    // what the cells on screen are a grid of: the split, or the focused tab alone while it is no cell of the split (the
    // split is kept aside), or the board alone while one stands on the stage (the id gridstore.ts currentGrid names it by); a
    // drop is an index into it
    const stageCellId = stageBoard != null ? boardCellId(stageBoard) : null;
    const onScreen: GridState =
        stageCellId != null
            ? { ids: [stageCellId], focused: stageCellId }
            : onScreenGrid(reconciled, agent?.id, gridEligible);
    useEffect(() => {
        if (!projectGridsEquals(globalStore.get(projectGridsAtom), projectGrids)) {
            return;
        }
        if (!projectGridsEquals(reconciledGrids, projectGrids)) {
            globalStore.set(projectGridsAtom, reconciledGrids);
        }
    }, [reconciledGrids, projectGrids]);

    // What the terminal stack shows: the grid's cells, or one cell alone (fullscreen; a tab that is not a cell yet,
    // such as an agent with no terminal). When the centre shows something else (a subagent's interior, a session or
    // a council, an Overview, a canvas or a review, a done worker's transcript) the grid hides, every mounted pane staying
    // mounted, and comes back as it was. stackHidden is also what hides the whole column (header and all) in the
    // subagent-interior and centre-mode cases.
    const stackHidden = showSub || centerMode !== "terminal";
    // a pair's conversation stands in the place of the agent's view, under its header (whose Pair button toggles it):
    // the column shows, the grid and the panes that swap into it stay hidden
    const pairInStack = centerMode === "pair" && !showSub;
    const terminalShown = agent != null && !stackHidden && swapped == null && !isEndedWorkerId(agent.id);
    // Until the roster is seeded the saved cells are not pruned, so a cell whose agent has not arrived yet still holds
    // its slot (deliberate: showing the arrived ones full-size first would redraw their TUIs twice). It has no pane, so
    // it draws as an empty slot, and the count can then read 1 or more while the grid itself is hidden (gridShown).
    // While a board stands on the stage its cell is the grid's only one, over the whole area: every agent's wrapper below has
    // no cell, so it stays hidden (mounted), except the attached agents' (a bubble, or a window over the board).
    const cells =
        terminalShown && stageCellId != null
            ? visibleCells({ ids: [stageCellId], focused: stageCellId }, { focusId: stageCellId, collapsed: false })
            : terminalShown
              ? visibleCells(reconciled, { focusId: agent?.id, collapsed: fullscreen })
              : [];
    const onStage = stageBoard != null && cells.length > 0;
    const cellOf = new Map(cells.map((cell, index) => [cell.id, { cell, index }] as const));
    const multi = cells.length > 1;
    // whose header, ask bar and rail show: a terminal focused in a split keeps the split's agent's, so moving between
    // the cells never swaps the header or drops the rail (which would also resize every cell)
    const subject =
        agent != null
            ? headSubject(
                  agent,
                  cells.map((cell) => cell.id),
                  recent,
                  mountable
              )
            : undefined;
    // a visible cell with no pane (a launch with no terminal yet) leaves the grid hidden so the fallback below shows. The
    // board on the stage is a cell that needs no pane, so a board whose agent is still starting shows all the same.
    const gridShown = onStage || mountable.some((a) => a.blockId != null && cellOf.has(a.id));
    // The docked terminal is a third grid row under the cells, spanning both columns, so its pane stays under the same
    // parent as every other (no remount). Folded (terminalDockFoldedAtom) the row is the strip and the pane is hidden
    // under it, still mounted. Maximized (dockMax) it spans all three rows and the agents' cells hide under it;
    // fullscreen shows the focused cell alone, so it drops the dock unless the dock is what is maximized, which then
    // fills the whole surface. A folded dock is never maximized.
    const dockable = gridShown ? dock.docked : undefined;
    const dockFolded = useAtomValue(terminalDockFoldedAtom);
    const dockMax = useAtomValue(terminalDockMaxAtom) && dockable != null && !dockFolded;
    // float mode's bar (cockpit/float-bar.tsx) already names the agent and its state: a second header would only
    // repeat it in a window that has room for little else
    const floating = useAtomValue(floatModeAtom);
    const docked = !fullscreen || dockMax ? dockable : undefined;
    // the cells' tiled look (gaps, borders, bars) is off while the dock covers them
    const tiled = multi && !dockMax;
    // Chat bubble (chatbubble.ts): the agents attached to the board on the stage, in attach order, each a bubble in the
    // board's corner, or a chat window over the board while its bubble is open. Only live ones (boardbubbles.ts
    // liveBubbles: in the roster, with a terminal), so each has a wrapper below to restyle. None while the panel's maximize
    // covers the board.
    const stageShown = onStage && !dockMax && stageKey != null;
    const bubbles = bubbleIds(
        stageShown ? stageKey : null,
        stageShown ? liveBubbles(boardBubbles, stageKey, agents) : []
    );
    // In a tiled split the agent's header is its cell's bar, not a row over the whole grid: one line in the subject's
    // cell, so the split names each agent once (agentheader.tsx `cell`). Not in float mode (no header at all), not for a
    // terminal (its head stays on top). A board on the stage is no tiled split, so it never has one.
    const headInCell = tiled && !floating && subject != null && subject.kind !== "terminal" && cellOf.has(subject.id);
    // Over a board on the stage the header is the focused bubble's. With the focus on none (a board with no live bubble: the
    // agent in focus is not on screen) no agent header is drawn: it would name something the board does not show.
    const headerHidden = stageShown && subject != null && !bubbles.includes(subject.id);
    // The right panel follows the same rule (boardbubbles.ts panelBoard): over a board with the focus on none of its live
    // bubbles the panel is the board's (boardrail.tsx), its project's files, whatever held the focus before, a plain
    // terminal included. A maximized dock hides the board, and with it the board's panel.
    const railBoard = stageShown ? panelBoard(stageKey, subject?.id, bubbles) : null;
    // A terminal whose folder was removed (a worktree that went when its branch landed) shows a card over its pane
    // (worktreegonecard.tsx). The folders are read as the terminals change and as a pane is shown (worktreegonestore.ts).
    const goneIds = useAtomValue(goneTerminalIdsAtom);
    useWorktreeGoneChecks([...cells.map((cell) => cell.id), ...(docked != null ? [docked.id] : [])]);
    // Which panes are mounted (panemounts.ts): the app's agents and terminals the first time they show, one opened
    // later at once, and none unmounted while its terminal lives, save an agent asleep off screen (mounted again as it
    // shows or wakes). Stored during render (it returns the same value when nothing changed), so a pane shown in this
    // render mounts in this commit.
    const [storedMounts, setPaneMounts] = useState(NO_PANES);
    const paneMounts = nextPaneMounts(storedMounts, {
        live: mountable.filter((a) => a.blockId != null).map((a) => a.id),
        // a bubble's pane is shown with its board: its agent runs behind it, whether or not its window is open
        shown: [
            ...(dockMax ? [] : [...cells.map((cell) => cell.id), ...bubbles]),
            ...(docked != null ? [docked.id] : []),
        ],
        asleep: agents.filter((a) => a.sleeping != null).map((a) => a.id),
        seeded,
    });
    if (paneMounts !== storedMounts) {
        setPaneMounts(paneMounts);
    }
    // The cell wrappers' DOM order (cellorder.ts): each tab keeps its place while it lives, a new one goes last. In the
    // roster's order a launch that turned from a terminal into an agent moved the cells after it, and a moved wrapper
    // resets the Chat being read in it to the top. Stored during render like the mounts above.
    const cellTabs = mountable.filter((a) => a.blockId != null);
    const [storedCellOrder, setCellOrder] = useState<readonly string[]>([]);
    const cellOrder = nextCellOrder(
        storedCellOrder,
        cellTabs.map((a) => a.id)
    );
    if (cellOrder !== storedCellOrder) {
        setCellOrder(cellOrder);
    }
    const cellTabById = new Map(cellTabs.map((a) => [a.id, a] as const));
    const bubbleOpen = useAtomValue(bubbleOpenAtom);
    // split mode: the window as a column beside the board (chatbubble.ts cellLook)
    const bubbleSplit = useAtomValue(bubbleSplitAtom);
    // the open window shrinking back into its bubble (chatbubblestore.ts foldBubbleMoving)
    const bubbleFolding = useAtomValue(bubbleFoldingAtom);
    // the agent whose window took the place of the draft that started it: drawn with no entrance (chatbubblestore.ts)
    const bubbleHandoff = useAtomValue(bubbleHandoffAtom);
    // the board's draft window (chatbubbledraft.ts), which the + opens: it stands where an agent's window stands
    const draftId = stageShown && stageKey != null ? draftWindowId(stageKey) : null;
    const draftOpen = draftId != null && bubbleOpen.has(draftId);
    const sentBoard = useAtomValue(draftSentAtom)?.board;
    // the window open as a split column: an agent's, or the draft's
    const columnId = bubbleSplit
        ? (bubbles.find((id) => bubbleOpen.has(id)) ?? (draftOpen ? draftId! : undefined))
        : undefined;
    // a window stays open only while its agent is a bubble on the stage: the board leaving it, the agent docked or ended or
    // another board in front folds it. The same for the board's draft window (its text is kept), save while its message is
    // being sent: the launch moves the focus to the new tab, and the window must still stand there when the agent's own
    // takes its place. A board left with a window open (another agent picked, another board) comes back with it, where one
    // just opened starts from the bubbles (boardbubblesstore.ts BoardLeft).
    const shownBoard = stageShown ? stageKey : null;
    const shownBoardRef = useRef<string | null>(null);
    const bubbleKey = [
        ...bubbles,
        ...(draftId != null ? [draftId] : []),
        ...(sentBoard != null ? [draftWindowId(sentBoard)] : []),
    ].join("\n");
    useEffect(() => {
        const now = bubbleKey === "" ? [] : bubbleKey.split("\n");
        const before = shownBoardRef.current;
        shownBoardRef.current = shownBoard;
        if (before != null && before !== shownBoard) {
            keepBoardLeft(before, { window: windowLeft(bubbleOpen, now, globalStore.get(bubbleFoldedAtom)) });
        }
        for (const id of bubbleOpen) {
            if (!now.includes(id)) {
                foldBubble(id);
            }
        }
        // the bubbles can show a render after their board does: an agent's window waits for them, and is tried once
        const left = shownBoard != null ? boardLeft(shownBoard)?.window : undefined;
        if (shownBoard != null && left != null && (bubbles.length > 0 || left === draftId)) {
            const back = windowBack(left, now, globalStore.get(bubbleOpenAtom));
            keepBoardLeft(shownBoard, { window: undefined });
            if (back != null) {
                reopenBubble(back);
            }
        }
    }, [shownBoard, bubbleKey, bubbleOpen]);
    // The focus moves onto a bubble of the board in front (the tree, a notification, a cockpit key, + New agent going live):
    // its chat window opens, one at a time. Keyed on the board and on whether the focus is a bubble, not on the open set, so a
    // window the person folded stays folded while the focus stays; read the open set when it runs. A window the person
    // folded stays folded when the focus comes back to it, too (bubbleFoldedAtom), until they open it.
    // A board coming on the stage opens with its chats folded to bubbles, the board filling the area: the focus already
    // on one of its bubbles as it comes (the drawing agent's own board, a tree click) opens nothing, save the window it was
    // left with (above). Only a focus move while the board stays opens a window. Keyed on the board with its bubbles drawn,
    // as they can show a render after the board does; a new agent from the board's + opens its own window
    // (chatbubblestore.ts sendDraft).
    const focusedBubble = agent != null && bubbles.includes(agent.id);
    const bubbleBoard = bubbles.length > 0 ? stageKey : null;
    const bubbleBoardRef = useRef<string | null | undefined>(undefined);
    useEffect(() => {
        const fresh = bubbleBoardRef.current !== bubbleBoard;
        bubbleBoardRef.current = bubbleBoard;
        if (fresh) {
            return;
        }
        const id = windowToOpen(agent?.id, bubbles, globalStore.get(bubbleOpenAtom), globalStore.get(bubbleFoldedAtom));
        if (id != null) {
            toggleBubble(id);
        }
    }, [bubbleBoard, agent?.id, focusedBubble]);
    // A board coming on the stage closes the right panel, so the board has the width; `d` opens it again. One come back to
    // has the panel as it was left. As the last board leaves the stage the panel goes back to how it was before the first
    // came.
    const railBeforeBoardRef = useRef<{ wide: boolean; narrow: boolean } | null>(null);
    const railOfBoardRef = useRef<string | null>(null);
    useEffect(() => {
        const now = { wide: globalStore.get(railWideVisibleAtom), narrow: globalStore.get(railNarrowVisibleAtom) };
        const before = railOfBoardRef.current;
        railOfBoardRef.current = stageKey;
        if (before != null && before !== stageKey) {
            keepBoardLeft(before, { rail: now });
        }
        if (stageKey != null) {
            railBeforeBoardRef.current ??= now;
            // both widths' choices: the window may be resized while the board is up
            const rail = boardLeft(stageKey)?.rail;
            globalStore.set(railWideVisibleAtom, rail?.wide ?? false);
            globalStore.set(railNarrowVisibleAtom, rail?.narrow ?? false);
        } else if (railBeforeBoardRef.current != null) {
            globalStore.set(railWideVisibleAtom, railBeforeBoardRef.current.wide);
            globalStore.set(railNarrowVisibleAtom, railBeforeBoardRef.current.narrow);
            railBeforeBoardRef.current = null;
        }
    }, [stageKey]);
    // Fold: the window shrinks into its bubble and goes, and the keyboard goes to the bubble at once (the button that held
    // it goes with the window)
    const foldToBubble = (id: string) => {
        foldBubbleMoving(id);
        gridRef.current?.querySelector<HTMLElement>(`[data-chat-bubble="${CSS.escape(id)}"]`)?.focus();
    };
    // the draft window's Fold: the same motion, and the keyboard goes to the + that opened it
    const foldDraft = (id: string) => {
        foldBubbleMoving(id);
        gridRef.current?.querySelector<HTMLElement>("[data-bubble-new]")?.focus();
    };
    const endFoldMotion = (id: string, e: React.AnimationEvent<HTMLDivElement>) => {
        if (e.target === e.currentTarget && FOLD_MOTIONS.has(e.animationName)) {
            foldBubble(id);
        }
    };
    // Dock: the agent is no bubble of the board any more and shows alone (boardsplitstore.ts dockBubble). The window folds
    // first, so no window is left open for the agent's next bubble.
    const dockToAlone = (id: string) => {
        foldBubble(id);
        dockBubble(model, id);
    };
    // The roster moved: the agents that ended leave their boards, then each board reads the Claude bubble it should
    // (boardbubblesstore.ts). Not before the roster is seeded: a roster still loading would wipe the saved bubbles, and a
    // board's reader read from half of it would move the board to the wrong chat and back as the rest arrives. A reader that
    // has not reported in to wavesrv yet (an agent dragged onto the board while it boots) is waited for: the base roster is
    // read first, so the sync that follows its report moves the board.
    useEffect(() => {
        setReportedAgents(globalStore.get(model.baseRosterAtom));
        pruneBoardBubbles(agents, seeded);
        if (seeded) {
            syncBoardReaders(agents);
        }
    }, [agents, seeded, reportedKey, model]);
    // A stage that no longer shows is cleared, so the agent that held it shows alone when the focus returns to it, not the
    // board again. Never one whose holder is the focus: that is the board being opened for it.
    useEffect(() => {
        if (stageSet != null && stageKey !== stageSet.board && focusId !== stageSet.holder) {
            globalStore.set(boardStageAtom, null);
        }
    }, [stageSet, stageKey, focusId]);
    // a bubble the tree showed alone lapses once the focus leaves it: focused again from elsewhere, it shows over its board
    const alone = useAtomValue(bubbleAloneAtom);
    useEffect(() => {
        if (alone != null && focusId !== alone) {
            globalStore.set(bubbleAloneAtom, null);
        }
    }, [alone, focusId]);
    // a terminal whose pane has not mounted is still named by its last command in the tree
    useEffect(() => {
        for (const t of terminals) {
            if (t.blockId != null && !paneMounts.mounted.has(t.id)) {
                seedTerminalName(t.blockId);
            }
        }
    }, [terminals, paneMounts]);
    const gridRef = useRef<HTMLDivElement>(null);
    const [gridHeight, setGridHeight] = useState(0);
    useEffect(() => {
        const el = gridRef.current;
        if (el == null) {
            return;
        }
        const ro = new ResizeObserver(() => setGridHeight(el.clientHeight));
        ro.observe(el);
        return () => ro.disconnect();
    }, [agent == null]);
    const storedDockHeight = useAtomValue(terminalDockHeightAtom);
    const dragDockHeight = useAtomValue(terminalDockDragAtom);
    const dockHeight = clampDockHeight(dragDockHeight ?? storedDockHeight, gridHeight);
    // folded, the row is the strip; untiled it keeps a 6px margin around it, as the cells do when tiled
    const dockRowPx = dockFolded ? DOCK_STRIP_PX + (tiled ? 0 : 12) : dockHeight;
    // the split's shares (gridsash.tsx): each project's grid keeps its own; the sashes show only on a tiled split with
    // nothing maximized over it
    const gridProject = reconciledGrids.project ?? "";
    const gridSizes = sizesOf(useAtomValue(gridSizesAtom), gridProject);
    const rowsAfter = docked != null ? `${dockRowPx}px` : "";
    const sashes = gridShown && tiled;

    // the stage's row becomes its verifier's session once that is in the roster, and the focus goes with the row
    const stageFocusId = stage ? finalRowFocusId(stage.run, agents) : undefined;
    useEffect(() => {
        if (stageFocusId != null && stageFocusId !== focusId) {
            globalStore.set(model.focusIdAtom, stageFocusId);
        }
    }, [stageFocusId, focusId, model]);

    // a stale interior (its parent is no longer focused) closes so the terminal returns
    useEffect(() => {
        if (focusSub != null && focusSub.parentId !== agent?.id) {
            globalStore.set(focusSubagentAtom, null);
        }
    }, [agent?.id, focusSub]);

    // a review opens by itself once per ask, only while you are on that agent and not typing: a lead's Spec/Plan
    // review as its dialog, a Doc review in the terminal's place (openReview makes its state first, so this
    // effect, which runs before the shell's roster sync, still lands in review mode)
    const surface = useAtomValue(model.surfaceAtom);
    // The first question of a brainstorm opens the details rail on its Brainstorm tab, once per brainstorm
    // (maybeOpenRailFirst, brainstormroute.ts). The rail is the surface's, shared by every agent, so this is the focused
    // agent's, and only while the Agent surface shows: another agent's first question opens nothing until it is focused,
    // and the tab the person picks or the rail they close stays as they left it. This surface is always mounted, so it
    // sees a question arrive wherever the person is
    useEffect(() => {
        if (agent != null) {
            maybeOpenRailFirst(agent, surface === "agent");
        }
    }, [agent?.id, brainstorm?.file, surface]);
    // the sidebar's ended sessions: scanned after first paint on arriving here and when an agent exits, never at boot
    useSessionsScan(surface === "agent", agents);
    // The agent's header is drawn in the app bar's slot, through a portal, whenever headerInBar says so (barheader.ts): the
    // header keeps this surface as its React parent, so its handlers and hooks are as they were, and the grid takes one
    // resize as the row leaves the stack, with no pane re-parented. What the bar's look depends on is written in a layout
    // effect, so its grounds and its line change in the frame the header does. The slot is null before the bar is mounted
    // (and in Float, which has no bar): the header then stays in the stack, where it drew before.
    const barSlot = useAtomValue(barHeaderSlotAtom);
    const inBar =
        barSlot != null &&
        headerInBar({
            onAgentSurface: surface === "agent",
            subject: subject == null ? null : subject.kind === "terminal" ? "terminal" : "agent",
            floating,
            inCell: headInCell,
            noLiveBubble: headerHidden,
            dockMax,
            stackHidden,
            pairInStack,
        });
    // the tree is not drawn in the terminal's fullscreen at rest (below), so the bar's left part is no sidebar's
    const fullscreenAtRest = agent != null && fullscreen && centerMode === "terminal";
    useLayoutEffect(() => {
        globalStore.set(barSceneAtom, { header: inBar, fullscreenAtRest });
    }, [inBar, fullscreenAtRest]);
    useLayoutEffect(() => () => globalStore.set(barSceneAtom, NO_BAR_SCENE), []);
    // Chat spotlight shows only while the centre is a Chat (chatspotlight.ts)
    const storedChatMode = useAtomValue(chatModeAtom(agent?.id ?? ""));
    const chatCentred = chatInCentre({
        centerMode,
        subagent: showSub,
        swapped: swapped != null,
        gridShown,
        onStage,
        dockMax,
        showsChat: showsChat(agent, storedChatMode),
    });
    useLayoutEffect(() => {
        globalStore.set(chatInCentreAtom, chatCentred);
    }, [chatCentred]);
    useLayoutEffect(() => () => globalStore.set(chatInCentreAtom, false), []);
    // The held services on screen (serviceseen.ts), reported whole to wavesrv, which puts a service to sleep ten minutes
    // after it leaves the screen and starts it when it comes back. This surface is always mounted, so it reports on
    // mount too (an empty set included, so a reloaded page does not leave the old one's set standing).
    const serviceByTab = useAtomValue(serviceByTabAtom);
    const appSurfaceId = useAtomValue(appSurfaceIdAtom);
    const railPinIds = useAtomValue(railPinsAtom);
    const allServices = useAtomValue(servicesAtom);
    const appSurfaceTab = appSurfaceService(appSurfaceId, railPinIds, allServices ?? [])?.tabid ?? null;
    const seenIds = shownServices(
        {
            surface,
            centerHidden: stackHidden,
            appTab: appMode && agent != null ? agent.id : null,
            appSurfaceTab,
            cells: cells.map((cell) => cell.id),
            docked: docked?.id ?? null,
            dockFolded,
            dockMax,
        },
        serviceByTab
    );
    const seenKey = seenIds.join(",");
    useEffect(() => {
        reportServicesSeen(seenKey === "" ? [] : seenKey.split(","));
    }, [seenKey]);
    const askId = agent?.ask?.askId;
    useEffect(() => {
        const opened = globalStore.get(autoOpenedAskIdsAtom);
        const editable = isEditableTarget(document.activeElement);
        if (!shouldAutoOpen({ surface, focusedId: focusId, agent, opened, editable })) {
            return;
        }
        openReview(model, agent.id);
        globalStore.set(autoOpenedAskIdsAtom, new Set(opened).add(askId));
    }, [surface, focusId, agent?.id, askId]);

    // only pull focus to the wrapper for the no-terminal fallback (so esc/←→/d work without a click).
    // when the live terminal is shown it must own focus for immediate typing — stealing it back to the
    // wrapper would force a click before every keystroke, defeating the real-TUI default. the
    // surface keys still fire whenever focus isn't inside the terminal (e.g. after a tree-row click).
    useEffect(() => {
        if (agent != null && agent.blockId == null) {
            wrapRef.current?.focus();
        }
    }, [agent?.id]);

    // canvas, review and brainstorm mode hide the terminal, and a hidden xterm can still hold focus and eat b/c/[/]/m,
    // so entering one pulls focus away: into the review (its keys and selection live there), or to the wrapper for a
    // canvas or a brainstorm. Returning to the same agent's terminal hands focus back to its xterm, or the wrapper with
    // none. The terminal stack above stays mounted and in its grid in all of them; only the grid's class hides it.
    const lastSwap = useRef<{ id: string; on: typeof swapped } | null>(null);
    useEffect(() => {
        const prev = lastSwap.current;
        lastSwap.current = agent != null ? { id: agent.id, on: swapped } : null;
        const wrap = wrapRef.current;
        if (agent == null || prev == null || wrap == null) {
            return;
        }
        if (swapped != null && (prev.on !== swapped || prev.id !== agent.id)) {
            const pane = swapped === "review" ? wrap.querySelector<HTMLElement>("[data-doc-review-pane]") : null;
            (pane ?? wrap).focus();
        } else if (swapped == null && prev.on != null && prev.id === agent.id) {
            (cellInputOf(wrap, agent.id) ?? wrap).focus();
        }
    }, [agent?.id, swapped]);

    // A council, an Overview and a held agent cover the terminal as canvas mode does, and a hidden xterm can still hold focus
    // and eat the surface's keys (Esc, d, f): leaving the terminal pulls focus to the wrapper, and returning to it hands
    // focus back to the focused agent's xterm, or to the wrapper when that xterm is not showing (canvas, subagent
    // interior, ended worker, no block), so it never drops to <body>
    const lastCenter = useRef<CenterMode>(centerMode);
    useEffect(() => {
        const prev = lastCenter.current;
        lastCenter.current = centerMode;
        if (centerMode !== "terminal" && prev === "terminal") {
            wrapRef.current?.focus();
        } else if (centerMode === "terminal" && prev !== "terminal" && agent != null) {
            const wrap = wrapRef.current;
            (cellInputOf(wrap, agent.id) ?? wrap)?.focus({ preventScroll: true });
        }
    }, [centerMode]);

    // Moves DOM focus into an agent's cell when it is showing: its chat box in Chat, its xterm in Terminal (not into a
    // hidden pane, which cannot take it). The name stays: every route that puts the keyboard in a cell calls it.
    const focusTerminalOf = (id: string) => {
        cellInputOf(wrapRef.current, id)?.focus({ preventScroll: true });
    };

    // The agent in focus flips between Chat and Terminal (the header's control, the grid bar's switch, Mod+Shift+K,
    // Alt+C, a permission card's link): the keyboard follows it, Terminal to its xterm and Chat to its box. A press on a
    // button leaves focus on the button, which the flip would otherwise leave behind. Only on a flip of the same
    // agent's mode (picking another agent is the effects below's), and only while its cell shows the mode (a sleeping
    // agent shows its wake box, and a cell not on screen has nothing to take focus).
    const shownMode = shownChatMode(agent, storedChatMode);
    const lastMode = useRef<{ id: string; mode: typeof shownMode } | null>(null);
    useEffect(() => {
        const prev = lastMode.current;
        lastMode.current = agent != null ? { id: agent.id, mode: shownMode } : null;
        if (
            agent == null ||
            prev == null ||
            prev.id !== agent.id ||
            prev.mode === shownMode ||
            agent.sleeping != null
        ) {
            return;
        }
        if (surface !== "agent" || centerMode !== "terminal" || swapped != null) {
            return;
        }
        // the layer mounts (or leaves) in the commit that changed the mode, so the DOM is already what it will be
        focusTerminalOf(agent.id);
    }, [agent?.id, shownMode]);

    // A dialog closing over this surface that cannot hand focus back (a palette pick hid the cell it was opened from)
    // gives it to the picked agent's terminal or this surface, never <body> (modalfocusfallback.ts).
    useEffect(
        () =>
            setModalFocusFallback((previous) => {
                if (globalStore.get(model.surfaceAtom) !== "agent") {
                    return null;
                }
                const wrap = wrapRef.current;
                const picked = globalStore.get(model.focusIdAtom);
                const input = picked == null ? null : cellInputOf(wrap, picked);
                return agentFocusFallback(previous, input, wrap);
            }),
        []
    );

    // A terminal just docked takes the keyboard, as choosing it did when it took the centre. Only on a change of
    // terminal, so the dock reappearing after a session read or fullscreen does not pull focus from the agent.
    const lastDocked = useRef<string | undefined>(undefined);
    useEffect(() => {
        if (docked == null || docked.id === lastDocked.current) {
            return;
        }
        lastDocked.current = docked.id;
        focusTerminalOf(docked.id);
    }, [docked?.id]);
    const toggleDockMax = () => {
        const next = !globalStore.get(terminalDockMaxAtom);
        globalStore.set(terminalDockMaxAtom, next);
        // the button that held focus stays, but typing belongs in the terminal it just resized
        if (docked != null) {
            requestAnimationFrame(() => focusTerminalOf(docked.id));
        }
    };
    const closeDock = () => {
        globalStore.set(dockedTerminalAtom, null);
        globalStore.set(terminalDockMaxAtom, false);
        lastDocked.current = undefined;
        if (agent != null) {
            focusTerminalOf(agent.id);
        }
    };
    const foldDock = () => globalStore.set(terminalDockFoldedAtom, true);
    const openDock = () => globalStore.set(terminalDockFoldedAtom, false);
    // Folding hands the keyboard back to the agent above and opening it gives it to the terminal, as the chord is pressed
    // from inside either; only on a change, so the dock coming back after a session read does not move focus.
    const lastFolded = useRef(dockFolded);
    useEffect(() => {
        const was = lastFolded.current;
        lastFolded.current = dockFolded;
        if (was === dockFolded || docked == null) {
            return;
        }
        if (dockFolded) {
            globalStore.set(terminalDockMaxAtom, false);
            focusTerminalOf(agent?.id ?? "");
        } else {
            requestAnimationFrame(() => focusTerminalOf(docked.id));
        }
    }, [dockFolded]);
    // "Open in split" on the panel: the terminal leaves it and gets a cell beside the agent; with no room for one it takes
    // the centre instead, so it never vanishes
    const openDockInSplit = (id: string) => {
        undock(model, id);
        if (!openInSplit(model, id)) {
            globalStore.set(model.focusIdAtom, id);
            showTerminal();
        }
    };

    // Ctrl+Tab, a notification or an openref write changes focusIdAtom but leaves DOM focus where it was. When that is
    // inside a different cell's xterm, typing would still go to the old agent while the header names the new one, so
    // hand focus to the new agent's xterm; in a multi-cell grid an outside write does redirect typing to the newly
    // selected agent, which is accepted. Only from inside a terminal: from the tree, the wrapper or a note field there
    // is nothing to hand over, and focusing an xterm there would turn the next arrow into typing.
    // Gated to several cells showing: the old xterm is then still visible and keeps receiving keystrokes. With one cell
    // the old pane is hidden, so nothing is misrouted, and an outside write (wsh ui, a notification) must not move the
    // user's typing into a different agent mid-keystroke.
    // data-agent-terminal is on the cell wrappers only, so `from` is always a cell of this surface.
    // Palette picks are not handled here: a thing-action writes focusIdAtom in one commit and the palette closes in the
    // next, where ModalShell restores focus and this does not re-run. focusCell hands that restore over (below).
    useEffect(() => {
        if (!multi || agent == null) {
            return;
        }
        const from = document.activeElement?.closest<HTMLElement>("[data-agent-terminal]");
        if (from == null || from.dataset.agentTerminal === agent.id) {
            return;
        }
        focusTerminalOf(agent.id);
    }, [agent?.id]);

    // Ctrl+Tab pressed while typing in a terminal keeps typing in the agent it moved to, and a launch types into the
    // agent it started (typingFollowsAtom): its terminal when it shows, else the wrapper, so focus never drops to
    // <body>. A dialog that closes in the same commit (New agent) restores its focus in its effect cleanup, which
    // React runs before this effect, so the hand-off lands last.
    const typingFollows = useAtomValue(model.typingFollowsAtom);
    useEffect(() => {
        if (typingFollows == null || agent?.id !== typingFollows) {
            return;
        }
        globalStore.set(model.typingFollowsAtom, null);
        const wrap = wrapRef.current;
        (cellInputOf(wrap, agent.id) ?? wrap)?.focus({ preventScroll: true });
    }, [typingFollows, agent?.id]);

    // An asking agent's picker takes ↑/↓, Enter and digits, the same keys the tree moves with, and the agent comes first:
    // choosing one by any route (a click, the arrows, Ctrl+Tab), or the chosen agent starting to ask, hands the
    // keyboard to its terminal. Not out of a field, another terminal or a dialog (focusClaimed), and not while something
    // shows in the terminal's place; Shift+Esc goes back to the tree, and this does not pull focus again until another
    // agent is chosen or this one asks again.
    const asking = asksInTerminal(agent);
    useEffect(() => {
        if (
            !asking ||
            agent == null ||
            surface !== "agent" ||
            centerMode !== "terminal" ||
            showSub ||
            swapped != null
        ) {
            return;
        }
        if (focusClaimed()) {
            return;
        }
        focusTerminalOf(agent.id);
    }, [agent?.id, asking]);

    // Picking a chat (its row in the tree) and typing puts the text in its chat box, no Tab first: a character no
    // shortcut took (the dispatcher's capture listener stops the ones it runs, so this bubble listener never sees them),
    // typed with the focus inside this surface and off every field, goes into the focused agent's box when its cell
    // shows Chat (chattypeinto.ts, chattypingtarget.ts). Not under a dialog, and not into a terminal, which is a field.
    // The bare-letter agent keys stand down there for it (buildAgentBindings' chatTakesLetters).
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            const ch = typedIntoChat(e);
            if (ch == null || globalStore.get(model.surfaceAtom) !== "agent" || deriveKeyContext().modalOpen) {
                return;
            }
            const id = chatTypingAgent(globalStore.get(model.focusIdAtom));
            if (id != null && insertIntoChatBox(id, ch)) {
                e.preventDefault();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    // the surface stays mounted, so the effects above never run on a switch back to it, and arriving left
    // focus on <body>: typing reached the agent only after a click. Arriving hands focus to the review when it
    // shows, else the live terminal, or the wrapper when none is showing (canvas, subagent interior, no terminal).
    useEffect(() => {
        const wrap = wrapRef.current;
        if (
            surface !== "agent" ||
            agent == null ||
            wrap == null ||
            wrap.contains(document.activeElement) ||
            focusClaimed()
        ) {
            return;
        }
        const pane = wrap.querySelector<HTMLElement>("[data-doc-review-pane]");
        (pane ?? cellInputOf(wrap, agent.id) ?? wrap).focus({ preventScroll: true });
    }, [surface]);

    // The x on a cell's bar unmounts the button that held focus and hides the removed pane, and showTerminal() is a no-op
    // when the centre is already the terminal, so the lastCenter effect never fires: focus would fall to <body>.
    // Counting removals lets this effect, which runs once the removal has rendered, hand focus to the focused cell's
    // terminal (or the wrapper when that xterm is not showing), as the arrival effect above does.
    const [removals, setRemovals] = useState(0);
    useEffect(() => {
        if (removals === 0) {
            return;
        }
        const wrap = wrapRef.current;
        (cellInputOf(wrap, globalStore.get(model.focusIdAtom) ?? "") ?? wrap)?.focus({ preventScroll: true });
    }, [removals]);
    // the board header's x: the board closes and leaves the stage, its tree row with it (dismissBoard), and the agent in
    // focus shows alone
    const onRemoveBoard = (ref: BoardSplit) => {
        dismissBoard(model, ref);
        setRemovals((n) => n + 1);
    };
    const onRemoveCell = (id: string) => {
        if (!currentGrid(model).ids.includes(id)) {
            return;
        }
        removeFromGrid(model, id);
        setRemovals((n) => n + 1);
    };

    // Agent-surface keys live in the registry (bindings.ts). Stable array — run() reads live atoms.
    const agentBindings = useMemo(() => buildAgentBindings(model), [model]);
    useKeybindings(agentBindings);

    // Agent declares "subject" project posture. It has no scope atom of its own — its target is
    // whichever agent you selected — so it is only ever aligned or diverged, never seeded: focus must
    // not silently switch which terminal you are looking at. Rejoining is a click, which may.
    const filter = useAtomValue(model.projectFilterAtom);
    const decision = subjectDecision(agent ? projectOf(agent) : null, filter === "all" ? null : filter);
    const rejoin = () => {
        const target = projectFocusTarget(agents, terminals, filter);
        if (target != null) {
            globalStore.set(model.focusIdAtom, target.id);
        }
    };
    // A click or a focus inside a cell makes it the focused one; the header, the rail and the tree follow focusIdAtom.
    // The x on the bar is left out: it removes its own cell, so focusing that cell first would, on one that is not
    // focused, hand focus to a neighbour instead of keeping it where it was. So are the bar's ◇ chip and Brainstorm marker
    // (CELL_BAR_OWN_PRESS): they focus the cell in their own click, after the press that a swapped bar would have lost.
    // A focus that a closing modal hands back is not a pick either: ModalShell restores focus to what had it when it
    // opened, which for a palette opened from a terminal is that cell's xterm, and counting it would undo the pick
    // the palette just made (Open in split, an agent already in the grid). relatedTarget cannot spot the restore (null
    // when the old focus was removed); the shell marks it while it runs (restoringModalFocus), which holds however soon
    // the dialog leaves the document. The restore lands in the old cell while the selected agent is another one, so hand
    // focus on to that agent's xterm here rather than leave typing going to the old one (the effect above cannot: a
    // palette thing-action changes the selection a commit before the palette closes). Clicks come in through
    // onMouseDownCapture, which this does not gate.
    const focusCell = (id: string, e: { target: EventTarget }, viaFocus = false) => {
        if (e.target instanceof Element && e.target.closest(CELL_BAR_OWN_PRESS) != null) {
            return;
        }
        if (viaFocus && restoringModalFocus()) {
            const picked = globalStore.get(model.focusIdAtom);
            if (multi && picked != null && picked !== id) {
                focusTerminalOf(picked);
            }
            return;
        }
        if (globalStore.get(model.focusIdAtom) !== id) {
            globalStore.set(model.focusIdAtom, id);
        }
    };

    if (!agent) {
        if (holdForGrid || rosterLoadPhase(seeded, agents.length) === "loading") {
            return <StartupLoader />;
        }
        // with no agent the centre is the launch hero, or a council, an Overview or a held agent; the tree stays beside it,
        // since it is where agents and terminals are opened from
        return (
            <MotionConfig reducedMotion="user">
                <div
                    ref={wrapRef}
                    tabIndex={0}
                    data-cockpit-surface-wrap
                    className="flex h-full w-full bg-background outline-none"
                >
                    <AgentTreeSlot model={model} />
                    <div className="flex min-w-0 flex-1 flex-col">
                        {centerMode === "terminal" ? (
                            <AgentLaunchHero model={model} />
                        ) : (
                            <AgentCenterPane model={model} mode={centerMode} />
                        )}
                    </div>
                </div>
            </MotionConfig>
        );
    }

    // the split's agent's header stays while its terminal has the focus: a press on it chooses that agent first, so what the
    // header opens shows in its own cell. One wrapper either way (in the stack or in the bar's slot), so that choice never
    // remounts the button being pressed.
    const agentHeader = (
        <div
            className="contents"
            onPointerDownCapture={() => {
                if (subject!.id !== agent.id) {
                    globalStore.set(model.focusIdAtom, subject!.id);
                }
            }}
        >
            <LiveAgent model={model} agent={subject!}>
                {(a) => <AgentHeader model={model} agent={a} />}
            </LiveAgent>
        </div>
    );

    return (
        <MotionConfig reducedMotion="user">
            <div
                ref={wrapRef}
                tabIndex={0}
                data-cockpit-surface-wrap
                className="flex h-full w-full bg-background outline-none"
            >
                {/* the tree stays in canvas, review and brainstorm mode: hiding it made reaching another agent a round trip through the terminal */}
                {/* folded to its strip (agenttreeslot.tsx), it stays folded whatever the centre shows: a held launch, a
                    council or an Overview opening must not unfold it */}
                {!fullscreen || centerMode !== "terminal" ? <AgentTreeSlot model={model} /> : null}
                <div className="flex min-w-0 flex-1 flex-col">
                    {/* terminal stack stays mounted (hidden) while a subagent interior or a centre mode is shown, so
                        returning to the parent never remounts/replays the live TUI (frame-stacking) */}
                    <div className={cn("flex min-h-0 flex-1 flex-col", stackHidden && !pairInStack && "hidden")}>
                        {/* a maximized dock is the terminal's own view, its bar the only header: the agent's header
                            would name an agent that is not on screen */}
                        {dockMax ? null : (
                            <>
                                {floating || headInCell || headerHidden ? null : subject!.kind === "terminal" ? (
                                    <TerminalPaneHead model={model} terminal={subject!} />
                                ) : inBar ? (
                                    // in the app bar: portaled into its slot, still this surface's child
                                    createPortal(agentHeader, barSlot!)
                                ) : (
                                    agentHeader
                                )}
                                {/* the agent's own bands belong over its own view, not over its pair's conversation */}
                                {pairInStack ? null : (
                                    <>
                                        <DivergenceBanner decision={decision} onRejoin={rejoin} />
                                        <LiveAgent model={model} agent={subject!}>
                                            {(a) => <HeldAskBar agent={a} />}
                                        </LiveAgent>
                                        {/* keyed: its list's open state and a failed read belong to one agent. The key
                                            carries a prefix because SleepingCard below is keyed by the agent's id, and
                                            two siblings with one key leave an orphaned band behind when the agent
                                            changes */}
                                        <LiveAgent key={`route-band:${subject!.id}`} model={model} agent={subject!}>
                                            {(a) => <JarvisRouteBand model={model} agent={a} />}
                                        </LiveAgent>
                                        {/* keyed: the card's pending wake and its failure belong to one agent. A Claude
                                            agent asleep draws Chat, whose box says it sleeps: the card is left for a
                                            failed wake */}
                                        <LiveAgent key={agent.id} model={model} agent={agent}>
                                            {(a) => <SleepingCard agent={a} failureOnly={chatCapable(a)} />}
                                        </LiveAgent>
                                    </>
                                )}
                                {showCompacted && !pairInStack ? (
                                    <div
                                        data-brainstorm-compacted
                                        className="mx-[16px] mt-[12px] flex flex-none items-center gap-[10px] rounded-[8px] border border-edge-mid bg-surface-raised px-[12px] py-[10px]"
                                    >
                                        <span
                                            className="h-[7px] w-[7px] flex-none rounded-full bg-accent"
                                            aria-hidden
                                        />
                                        <span className="flex-1 text-[13px] leading-[1.45] text-secondary">
                                            {compactedSummary(brainstorm!.file!)}
                                        </span>
                                    </div>
                                ) : null}
                            </>
                        )}
                        {/* The grid parent is always rendered: hidden, never unmounted, so no xterm remounts. Tracks
                            are minmax(0, 1fr) and cells min-w-0 min-h-0 so a cell can shrink below its xterm's pixel
                            width, which is what makes the terminal's ResizeObserver fire and refit. Nothing here
                            animates size: one layout commit is one PTY resize. data-agent-grid-count is the visible
                            cells: before the roster is seeded it includes saved cells with no pane yet, and it can read
                            1 or more while the grid is hidden (gridShown false). */}
                        <div
                            ref={gridRef}
                            data-agent-grid
                            data-agent-grid-count={cells.length}
                            data-terminal-docked={docked?.id}
                            data-terminal-dock-folded={docked != null && dockFolded ? "true" : undefined}
                            style={
                                {
                                    gridTemplateColumns: sashTemplate("col", gridSizes.col, ""),
                                    gridTemplateRows: sashTemplate("row", gridSizes.row, rowsAfter),
                                    "--sash-gap": tiled ? "6px" : "0px",
                                    // the height of a cell's bar (gridcellbar.tsx, an agent header in its cell, a board's
                                    // header): what a layer over the cell leaves free on top when `barred`
                                    "--cell-bar-h": "36px",
                                } as React.CSSProperties
                            }
                            className={cn(
                                // relative: the chat windows and the bubbles are placed in it (chatbubble.ts)
                                "relative min-h-0 min-w-0 flex-1",
                                gridShown ? "grid" : "hidden",
                                gridShown && tiled && "gap-[6px] p-[6px]"
                            )}
                        >
                            {cellOrder
                                .map((id) => cellTabById.get(id)!)
                                .map((a) => {
                                    const slot = cellOf.get(a.id);
                                    const cell = slot?.cell;
                                    // the docked terminal is the grid's third row (one wrapper either way, so its pane is
                                    // never re-parented); clicking it does not select it, the agent above stays selected
                                    const isDock = a.id === docked?.id;
                                    const stripped = isDock && dockFolded && !dockMax;
                                    // an agent attached to the board on the stage is a bubble (hidden, still mounted) or, while
                                    // its window is open, floats over the board at a fixed size: the same wrapper, key and
                                    // children, only its style, class and bar change, so the pane is never re-parented
                                    // (chatbubble.ts cellLook). As a split column it stands in the board's grid area
                                    // at its right edge, the board narrowed beside it (one resize, never animated).
                                    const look = cellLook(a.id, bubbles, bubbleOpen, { split: bubbleSplit });
                                    const floats = look === "window";
                                    const windowed = floats || look === "column";
                                    // it has Chat drawn in it (hidden as a bubble) though it is no cell of the grid
                                    const drawn = cell != null || look !== "cell";
                                    // the bar over Chat: a tiled cell's, or the window's
                                    const barred = multi || windowed;
                                    // the window shrinking back into its bubble: it folds when that motion ends
                                    const folding = windowed && bubbleFolding === a.id;
                                    return (
                                        <div
                                            key={a.id}
                                            role="group"
                                            aria-label={a.name}
                                            aria-current={cell?.focused && multi ? "true" : undefined}
                                            data-agent-terminal={a.id}
                                            data-agent-cell={slot?.index}
                                            data-cell-look={look}
                                            data-agent-focused={cell?.focused && multi ? "true" : undefined}
                                            data-terminal-dock={isDock ? "true" : undefined}
                                            style={
                                                isDock
                                                    ? ({
                                                          gridRow: dockMax ? "1 / span 3" : "3 / span 1",
                                                          gridColumn: "1 / span 2",
                                                          // the panel's bar (terminaldockbar.tsx) is the slimmer one
                                                          "--cell-bar-h": "26px",
                                                      } as React.CSSProperties)
                                                    : floats
                                                      ? // not placementStyle: an absolute grid child with a row and
                                                        // column is placed in that grid area, the agent's old track
                                                        ({
                                                            gridArea: "auto",
                                                            "--cell-bar-h": "36px",
                                                        } as React.CSSProperties)
                                                      : look === "column" && cells[0] != null
                                                        ? // the board's own grid area, at its right edge: the two
                                                          // overlap in one area, the board's margin leaving the room
                                                          ({
                                                              ...placementStyle(cells[0].placement),
                                                              justifySelf: "end",
                                                              width: `${SPLIT_COLUMN_PX}px`,
                                                              "--cell-bar-h": "36px",
                                                          } as React.CSSProperties)
                                                        : cell != null
                                                          ? placementStyle(cell.placement)
                                                          : undefined
                                            }
                                            // the fold's motion ended: the window folds (not the entrance, which a fold
                                            // pressed early cuts short)
                                            onAnimationEnd={folding ? (e) => endFoldMotion(a.id, e) : undefined}
                                            onMouseDownCapture={isDock ? undefined : (e) => focusCell(a.id, e)}
                                            onFocus={isDock ? undefined : (e) => focusCell(a.id, e, true)}
                                            // typing into an agent ends the "Wrong project?" band it carries (a no-op for
                                            // an agent without one, and for a terminal); the event goes on to the pane
                                            onKeyDownCapture={(e) => {
                                                if (typedIntoAgent(e)) {
                                                    dismissRouteBand(a.id);
                                                }
                                            }}
                                            className={cn(
                                                "isolate min-h-0 min-w-0",
                                                // a window is `absolute` (last below); `relative` would fight it
                                                !floats && "relative",
                                                // a cell of the grid, or a bubble's open window; a bubble itself, and
                                                // every agent under the board, is hidden (still mounted)
                                                (cell != null && !dockMax) || windowed || isDock
                                                    ? "flex flex-col"
                                                    : "hidden",
                                                (cell != null || isDock) &&
                                                    tiled &&
                                                    !stripped &&
                                                    "overflow-hidden rounded-[8px] border",
                                                cell != null &&
                                                    multi &&
                                                    (cell.focused ? "border-accent" : "border-edge-mid"),
                                                isDock &&
                                                    !dockMax &&
                                                    !stripped &&
                                                    (multi ? "border-edge-mid" : "border-t border-border"),
                                                stripped && !tiled && "p-[6px]",
                                                // last, so it wins over the tiled cell's radius and border colours above
                                                floats && WINDOW_LOOK,
                                                look === "column" && COLUMN_LOOK,
                                                // the motion in: none for the window that takes a draft window's
                                                // place, which stood there already
                                                windowed &&
                                                    windowMotion(
                                                        floats ? "window" : "column",
                                                        folding,
                                                        bubbleHandoff === a.id
                                                    )
                                            )}
                                        >
                                            {stripped ? (
                                                <TerminalDockStrip terminal={a} onOpen={openDock} />
                                            ) : isDock ? (
                                                <TerminalDockBar
                                                    terminal={a}
                                                    height={dockHeight}
                                                    available={gridHeight}
                                                    maximized={dockMax}
                                                    onToggleMax={toggleDockMax}
                                                    onClose={closeDock}
                                                    onFold={foldDock}
                                                    onOpenSplit={() => openDockInSplit(a.id)}
                                                />
                                            ) : windowed ? (
                                                <LiveAgent model={model} agent={a}>
                                                    {(live) => (
                                                        <BubbleWindowBar
                                                            agent={live}
                                                            split={look === "column"}
                                                            onSplit={toggleBubbleSplit}
                                                            onDock={() => dockToAlone(a.id)}
                                                            onFold={() => foldToBubble(a.id)}
                                                        />
                                                    )}
                                                </LiveAgent>
                                            ) : cell != null && headInCell && a.id === subject!.id ? (
                                                <AgentHeader
                                                    model={model}
                                                    agent={subject!}
                                                    cell={{ onRemove: () => onRemoveCell(a.id) }}
                                                />
                                            ) : cell != null && multi ? (
                                                <LiveAgent model={model} agent={a}>
                                                    {(live) => (
                                                        <GridCellBar
                                                            model={model}
                                                            agent={live}
                                                            focused={cell.focused}
                                                            onRemove={() => onRemoveCell(a.id)}
                                                            onMoveToPanel={
                                                                a.kind === "terminal" &&
                                                                agents.some((x) => x.blockId != null)
                                                                    ? () => moveToDock(model, a.id)
                                                                    : undefined
                                                            }
                                                        />
                                                    )}
                                                </LiveAgent>
                                            ) : null}
                                            {/* one wrapper around every pane, so the folded dock can hide its pane (still
                                                mounted) without a pane ever changing parent; `contents` is no box at all */}
                                            <div className={stripped ? "hidden" : "contents"}>
                                                {paneMounts.mounted.has(a.id) ? (
                                                    // the terminal Code peek (codepeekhost.tsx): an agent's terminal
                                                    // has it, a plain terminal's value is null. The provider wraps
                                                    // the pane the same way for both, so no pane changes parent
                                                    <CodePeekContext.Provider
                                                        value={a.kind === "terminal" ? null : model}
                                                    >
                                                        <CockpitFocusPane blockId={a.blockId!} tabId={tabId} />
                                                    </CodePeekContext.Provider>
                                                ) : null}
                                            </div>
                                            {/* the conversation covers the terminal, the pane staying mounted under it at
                                                its size. A Claude agent's is ChatLayer's one chat, awake in Chat (its
                                                default) and asleep alike (its terminal holds only the kill): the box
                                                is never remounted, so its parts fold as the agent sleeps and wakes; in
                                                Terminal, awake, nothing covers it. Another harness asleep gets its
                                                compact transcript. Never on the docked terminal (no cell). A bubble has it
                                                too (`drawn`), hidden with its wrapper until its window opens. */}
                                            {drawn && a.sleeping != null && !chatCapable(a) ? (
                                                <LiveAgent model={model} agent={a}>
                                                    {(live) => (
                                                        <SleepingTranscript
                                                            agent={live}
                                                            barred={barred}
                                                            model={model}
                                                        />
                                                    )}
                                                </LiveAgent>
                                            ) : drawn ? (
                                                <LiveAgent model={model} agent={a}>
                                                    {(live) => <ChatLayer model={model} agent={live} barred={barred} />}
                                                </LiveAgent>
                                            ) : null}
                                            {/* the board dialog of the agent's brainstorm: over the whole cell, so a board
                                                opened from the rail's Brainstorm tab or the question card shows the same
                                                over Chat and over the terminal. A layer after the panes, never around them */}
                                            {drawn ? (
                                                <LiveAgent model={model} agent={a}>
                                                    {(live) => <ChatBoardDialog agent={live} barred={barred} />}
                                                </LiveAgent>
                                            ) : null}
                                            {/* a terminal whose folder is gone: the card over its dimmed last screen, the
                                                pane staying mounted under it; the bar above it (a grid cell's or the
                                                panel's) stays. Not on the panel's folded strip. */}
                                            {a.kind === "terminal" &&
                                            goneIds.includes(a.id) &&
                                            (cell != null || (isDock && !stripped)) ? (
                                                <WorktreeGoneCard
                                                    model={model}
                                                    terminal={a}
                                                    barred={(cell != null && multi) || isDock}
                                                />
                                            ) : null}
                                            {/* Drop zones, only while an agent is dragged. Not before the roster is seeded
                                                (a drop prunes against the roster as it is), and not on a cell the grid on
                                                screen does not hold (a tab that can be no cell): a drop is an index into it. */}
                                            {cell != null && seeded && onScreen.ids.includes(a.id) ? (
                                                <GridDropOverlay
                                                    model={model}
                                                    id={a.id}
                                                    grid={onScreen}
                                                    mentionTo={mentionTarget(a)}
                                                />
                                            ) : null}
                                        </div>
                                    );
                                })}
                            {/* The board on the stage is the grid's one cell, drawn after the tab cells in this same grid
                                (never inside one, so Chat keeps its whole cell). It mounts only while it is in front, so
                                a board that is not costs no canvas; the panel's maximize hides it. It is never the
                                focused cell: no focus handler, so a press or a key inside leaves the focus where it is. */}
                            {stageShown && stageBoard != null && stageCellId != null ? (
                                <BoardGridCell
                                    key={stageCellId}
                                    model={model}
                                    board={stageBoard}
                                    id={stageCellId}
                                    style={
                                        columnId != null
                                            ? {
                                                  ...placementStyle(cells[0].placement),
                                                  marginRight: SPLIT_COLUMN_PX + SPLIT_GAP_PX,
                                              }
                                            : placementStyle(cells[0].placement)
                                    }
                                    index={cellOf.get(stageCellId)?.index}
                                    onRemove={() => onRemoveBoard(stageBoard)}
                                    dropGrid={seeded ? onScreen : null}
                                />
                            ) : null}
                            {/* the board's draft window, which its + opens (chatbubbledraft.ts): where an agent's window
                                stands, over the board or as its split column, and no agent behind it until it is sent */}
                            {draftOpen && stageBoard != null ? (
                                <div
                                    key={draftId}
                                    role="group"
                                    aria-label="New agent (draft)"
                                    data-bubble-draft={stageKey}
                                    data-cell-look={bubbleSplit ? "column" : "window"}
                                    style={
                                        bubbleSplit && cells[0] != null
                                            ? {
                                                  ...placementStyle(cells[0].placement),
                                                  justifySelf: "end",
                                                  width: `${SPLIT_COLUMN_PX}px`,
                                              }
                                            : { gridArea: "auto" }
                                    }
                                    onAnimationEnd={
                                        bubbleFolding === draftId ? (e) => endFoldMotion(draftId!, e) : undefined
                                    }
                                    className={cn(
                                        "isolate flex min-h-0 min-w-0 flex-col",
                                        bubbleSplit ? COLUMN_LOOK : WINDOW_LOOK,
                                        windowMotion(
                                            bubbleSplit ? "column" : "window",
                                            bubbleFolding === draftId,
                                            bubbleHandoff === draftId
                                        )
                                    )}
                                >
                                    <BubbleDraft
                                        model={model}
                                        board={stageBoard}
                                        split={bubbleSplit}
                                        onSplit={toggleBubbleSplit}
                                        onFold={() => foldDraft(draftId!)}
                                    />
                                </div>
                            ) : null}
                            {/* its bubbles, and the + that opens a new agent's draft on it: on every stage, a board with no bubble too */}
                            {stageShown && stageBoard != null ? (
                                <BubbleStack
                                    model={model}
                                    board={stageBoard}
                                    ids={bubbles}
                                    right={columnId != null ? 16 + SPLIT_COLUMN_PX + SPLIT_GAP_PX : 16}
                                />
                            ) : null}
                            {sashes ? (
                                <GridSashes
                                    gridRef={gridRef}
                                    project={gridProject}
                                    places={cells.map((cell) => cell.placement)}
                                    sizes={gridSizes}
                                    rowsAfter={rowsAfter}
                                />
                            ) : null}
                        </div>
                        {pairInStack ? (
                            <PairPane model={model} />
                        ) : isEndedWorkerId(agent.id) ? (
                            <LiveAgent model={model} agent={agent}>
                                {(a) => (
                                    <PanelErrorBoundary name="Transcript" resetKey={a.id}>
                                        <EndedTranscript model={model} agent={a} />
                                    </PanelErrorBoundary>
                                )}
                            </LiveAgent>
                        ) : stage != null && agent.id === stage.agent.id ? (
                            <FinalStagePane model={model} run={stage.run} />
                        ) : reviewMode ? (
                            <LiveAgent model={model} agent={agent}>
                                {(a) => (
                                    <PanelErrorBoundary name="Doc review" resetKey={a.id}>
                                        <DocReviewPane model={model} agent={a} />
                                    </PanelErrorBoundary>
                                )}
                            </LiveAgent>
                        ) : brainstormMode ? (
                            <LiveAgent model={model} agent={agent}>
                                {(a) => (
                                    <PanelErrorBoundary name="Brainstorm" resetKey={a.id}>
                                        <BrainstormPane model={model} agent={a} />
                                    </PanelErrorBoundary>
                                )}
                            </LiveAgent>
                        ) : canvasMode ? (
                            <LiveAgent model={model} agent={agent}>
                                {(a) => (
                                    <PanelErrorBoundary name="Canvas" resetKey={a.id}>
                                        <CanvasPane model={model} agent={a} />
                                    </PanelErrorBoundary>
                                )}
                            </LiveAgent>
                        ) : appMode ? (
                            <AppPane tabId={agent.id} state={app!} active={surface === "agent"} />
                        ) : agent.blockId == null && !onStage ? (
                            <div className="flex flex-1 items-center justify-center text-[13px] text-muted">
                                No live terminal for this agent.
                            </div>
                        ) : null}
                    </div>
                    {showSub && centerMode === "terminal" ? (
                        <SubagentInterior sub={focusSub!} parentName={agent.name} model={model} />
                    ) : null}
                    {centerMode !== "terminal" && !pairInStack ? (
                        <AgentCenterPane model={model} mode={centerMode} />
                    ) : null}
                </div>
                {/* a plain terminal alone has no details of its own: no rail, the tree reaches the others. In a split
                    with an agent it keeps that agent's (headSubject). Nor does a maximized dock, which is a terminal on
                    screen alone. A canvas or a review in the terminal's place keeps it, so swapping never moves the
                    header's controls; a brainstorm keeps the place and fills it with its own rail (Boards, Decided so
                    far, the check's, the run's), which its pane portals into the slot (brainstormrail.tsx RailRow).
                    With the details rail closed the brainstorm's rail stays in the pane beside the question. During the
                    talk phase the question is the details rail's own Brainstorm tab, so the design opened over Chat
                    keeps the details rail and mounts no slot: the design draws its Boards and Decided column itself.
                    A pair's conversation keeps the focused agent's rail too, Decided beside the talk (board R1); like
                    the tree, it ignores fullscreen, which is the terminal's. */}
                {centerMode === "pair"
                    ? subject!.kind !== "terminal" && (
                          <LiveAgent model={model} agent={subject!}>
                              {(a) => <AgentDetailsRail model={model} agent={a} />}
                          </LiveAgent>
                      )
                    : null}
                {!fullscreen && centerMode === "terminal" && railBoard != null ? (
                    <BoardRail model={model} board={railBoard} />
                ) : !fullscreen && centerMode === "terminal" && subject!.kind !== "terminal" && !dockMax ? (
                    swapped === "brainstorm" && !brainstormTalk ? (
                        railVisible ? (
                            <BrainstormRailSlot agentId={agent.id} />
                        ) : null
                    ) : (
                        <LiveAgent model={model} agent={subject!}>
                            {(a) => <AgentDetailsRail model={model} agent={a} />}
                        </LiveAgent>
                    )
                ) : null}
            </div>
        </MotionConfig>
    );
}

// The board on the stage: its wrapper in the grid (its header is the cell's bar, with the one x), and the one drop zone, "Add
// as bubble". `data-board-stage` names the board in front, `data-board-cell-of` the cell it fills.
function BoardGridCell({
    model,
    board,
    id,
    style,
    index,
    onRemove,
    dropGrid,
}: {
    model: AgentsViewModel;
    board: BoardSplit;
    id: string;
    style: React.CSSProperties;
    index: number | undefined;
    onRemove: () => void;
    dropGrid: GridState | null;
}) {
    const list = useBoardList(board.project);
    const name = list?.find((b) => b.id === board.boardId)?.name ?? "Board";
    // The board's chat follows its bubbles (boardbubblesstore.ts syncBoardReaders), which compares the reader with the tie in
    // the project's list, and only when that list is loaded. The roster effect cannot know when it loads, so this does: a
    // list that arrives (or changes its tie) after the bubbles were read is settled here, once the roster is complete.
    useEffect(() => {
        if (list != null && globalStore.get(rosterSeededAtom)) {
            syncBoardReaders(globalStore.get(model.agentsAtom));
        }
    }, [list, model]);
    return (
        <div
            role="group"
            aria-label={name}
            data-agent-cell={index}
            data-board-cell-of={boardKey(board)}
            data-board-stage={boardKey(board)}
            style={style}
            className="relative isolate flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[8px] border border-edge-mid"
        >
            <BoardCell model={model} board={board} onClose={onRemove} />
            {dropGrid != null ? <GridDropOverlay model={model} id={id} grid={dropGrid} mentionTo={null} /> : null}
        </div>
    );
}

// The buttons on an unfocused cell's bar that take a press of their own (GridCellBar): the x removes its cell, and the ◇
// chip and the Brainstorm marker focus it themselves in their click. Focusing the cell on mousedown would swap the bar for
// the focused agent's header, so the button would be gone before mouseup and its click would never run.
const CELL_BAR_OWN_PRESS = "[data-agent-cell-remove], [data-agent-cell-initiative], [data-agent-cell-brainstorm]";

// A chat window open as a split column beside the board: its width, and the gap between it and the board.
const SPLIT_COLUMN_PX = 400;
const SPLIT_GAP_PX = 6;

// the keyframes a bubble's window folds on (tailwindsetup.css): its fold waits for one of them to end
const FOLD_MOTIONS = new Set(["bubbleWindowOut", "bubbleColumnOut"]);

// A chat window over the board (an agent's, or a board's draft): 400×600, no taller than the stage less 32px, so the
// conversation gets room over the one-row box (it was 360×470, which left it a third of the window). Last in the cell's
// classes, so it wins over the tiled cell's radius and border colours.
const WINDOW_LOOK =
    "absolute bottom-[16px] right-[72px] z-[30] flex h-[600px] w-[400px] max-h-[calc(100%-32px)] max-w-[calc(100%-88px)] flex-col overflow-hidden rounded-[14px] border border-edge-strong bg-surface-raised";
// the same window as a split column beside the board
const COLUMN_LOOK = "z-[30] overflow-hidden rounded-[8px] border border-edge-mid bg-surface-raised";

// a window's motion (tailwindsetup.css): bubble-window-in its entrance, bubble-window-out its fold, the column's own pair
// in split mode; no entrance for one that takes the place of a window standing there already
function windowMotion(look: "window" | "column", folding: boolean, inPlace: boolean): string | undefined {
    if (folding) {
        return look === "column" ? "bubble-column-out" : "bubble-window-out";
    }
    if (inPlace) {
        return undefined;
    }
    return look === "column" ? "bubble-column-in" : "bubble-window-in";
}

// The details rail's place while the agent shows its brainstorm: an empty column the brainstorm's rail is portaled into
// (brainstormRailSlotAtom). A flex row, so the rail fills its height as the details rail does
function BrainstormRailSlot({ agentId }: { agentId: string }) {
    const setSlot = useSetAtom(brainstormRailSlotAtom(agentId));
    return <div ref={setSlot} data-brainstorm-rail-slot className="flex h-full flex-none" />;
}

// The tree names a plain terminal by the command its shell last ran, which its pane reads from the block's runtime info
// as it loads (termwrap.ts). A terminal whose pane has not mounted reads it here instead: once per block, and kept only
// where nothing has named the terminal since. Its busy mark is left to the pane, which alone sees the shell's marks.
const terminalNamesRequested = new Set<string>();
function seedTerminalName(blockId: string) {
    if (terminalNamesRequested.has(blockId)) {
        return;
    }
    terminalNamesRequested.add(blockId);
    fireAndForget(async () => {
        const rtInfo = await RpcApi.GetRTInfoCommand(TabRpcClient, { oref: WOS.makeORef("block", blockId) });
        if (globalStore.get(getLastCommandAtom(blockId)) == null) {
            setLastCommand(blockId, rtInfo?.["shell:lastcmd"]);
        }
    });
}

// A council, a project's Overview, a pair's conversation, a held agent, the review of the sidebar and an agent on another
// machine take the centre column; the terminal stack stays mounted beside them
function AgentCenterPane({ model, mode }: { model: AgentsViewModel; mode: Exclude<CenterMode, "terminal"> }) {
    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {mode === "council" ? (
                <CouncilPane model={model} />
            ) : mode === "project" ? (
                <ProjectOverview model={model} />
            ) : mode === "pair" ? (
                <PairPane model={model} />
            ) : mode === "review" ? (
                <ReviewPage model={model} />
            ) : mode === "peer" ? (
                <PeerPane model={model} />
            ) : (
                <HeldPane model={model} />
            )}
        </div>
    );
}

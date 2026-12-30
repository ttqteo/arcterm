// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { BlockNodeModel } from "@/app/block/blocktypes";
import { globalStore } from "@/app/store/jotaiStore";
import type { TabModel } from "@/app/store/tab-model";
import { landOn } from "@/app/view/jarvis/returnsurface";
import { atom, type Atom, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { activeNavOrder } from "./activenav";
import { sentAskIdsAtom } from "./agentaskstore";
import { showTerminal } from "./agentcenter";
import { getControllerStatusAtom, getStartErrorAtom } from "./agentcontrollerstore";
import { AGENT_DIGITS } from "./agentsidebarmodel";
import {
    groupAgents,
    mergePendingLaunches,
    nextAskId,
    toggleSelection,
    withStartError,
    type AgentVM,
    type PendingLaunch,
} from "./agentsviewmodel";
import { answerAgentAsk } from "./askanswer";
import { withBrainstorm } from "./brainstormmodel";
import { brainstormsAtom, builderCheckOf, shownBrainstormFile } from "./brainstormstore";
import { withExitedBeforeSession } from "./chatempty";
import { hiddenTabsAtom } from "./closingstore";
import { CockpitSurface } from "./cockpitsurface";
import { devRosterAtom, loadDevMockRoster } from "./devmock";
import { diffScopeAtom } from "./diffscopeatom";
import { switchFocus } from "./focusswitch";
import type { LauncherKind } from "./launcher";
import { liveAgentsAtom, liveTerminalsAtom } from "./liveagents";
import { sharedAtom, shareRoster } from "./rostershare";
import type { Lineage } from "./runlineage";
import {
    endedWorkerAtomFor,
    finalStageAtomFor,
    lineageAtomFor,
    type EndedWorker,
    type FocusedFinalStage,
} from "./runlineagestore";
import type { SessionStatusFilter } from "./sessionsarchivestore";
import { chatReadyFor } from "./transcriptviewcache";
import { aggregateBuckets, windowStartDay, type HarnessFilter } from "./usagestats";
import { usageBucketsAtom, usageHeldWindowAtom } from "./usagestore";

export type SurfaceKey =
    | "cockpit"
    | "jarvis"
    | "agent"
    | "files"
    | "usage"
    | "study"
    | "library"
    | "code"
    | "setup"
    | "settings"
    | "app";

// RAIL_ORDER (the rail's visual order) and SURFACE_ORDER (the chords' order) are defined in surfaceorder.ts, which the nav
// rail reads without loading this file; they are exported from here for everything else.
export { RAIL_ORDER, SURFACE_ORDER } from "./surfaceorder";

export type ChipFilter = "all" | "asking" | "working" | "idle";

export class AgentsViewModel implements ViewModel {
    viewType: string;
    blockId: string;
    nodeModel: BlockNodeModel;
    tabModel: TabModel;
    viewIcon = atom<string>("robot");
    viewName = atom<string>("Agents");
    noPadding = atom(true);
    agentsAtom: Atom<AgentVM[]>; // base roster overlaid with pending launches
    lineageAtom: Atom<Lineage>; // which agents lead an orchestrator run and which work its tasks
    endedWorkerAtom: Atom<EndedWorker | undefined>; // the done task's worker in focus, read from its transcript
    finalStageAtom: Atom<FocusedFinalStage | undefined>; // the final stage in focus by its own id, before a verifier session stands for it
    baseRosterAtom: Atom<AgentVM[]>; // un-overlaid roster (dev mock or live) — read by the prune effect
    // Background terminals launched via New Agent: kept separate from the agent roster (listed in the details
    // rail's Terminals section, with their own focus pane). Always live (reads the workspace session sidebar),
    // independent of the dev mock roster.
    terminalsAtom: Atom<AgentVM[]> = liveTerminalsAtom;
    pendingLaunchesAtom = atom<PendingLaunch[]>([]) as PrimitiveAtom<PendingLaunch[]>;

    // orchestration state lifted off the surface's useStates (spec §4); surfaces read/write via globalStore
    surfaceAtom = atom<SurfaceKey>("cockpit");
    nowAtom = atom(Date.now());
    // coarse (~15s) structural clock: CockpitSurface subscribes to this REACTIVELY for idle-grace
    // partition / transcript-stream teardown / usage-window rollover, so those survive a quiescent
    // fleet without re-subscribing the surface to the 1s nowAtom (which would re-render the whole grid).
    structuralNowAtom = atom(Date.now());
    cursorIdAtom = atom<string | undefined>(undefined) as PrimitiveAtom<string | undefined>;
    orderAtom = atom<string[]>([]) as PrimitiveAtom<string[]>;
    backgroundedIdsAtom = atom<Set<string>>(new Set<string>()) as PrimitiveAtom<Set<string>>;
    dismissedAtom = atom<Set<string>>(new Set<string>()) as PrimitiveAtom<Set<string>>;
    answerSelAtom = atom<Record<string, Record<number, Set<number>>>>({}) as PrimitiveAtom<
        Record<string, Record<number, Set<number>>>
    >;
    // free-text answers, keyed like answerSelAtom: agentId -> (questionIndex -> text). Mutually
    // exclusive with a selection for the same question (see setAnswerText).
    answerTextAtom = atom<Record<string, Record<number, string>>>({}) as PrimitiveAtom<
        Record<string, Record<number, string>>
    >;
    answerTabAtom = atom<Record<string, number>>({}) as PrimitiveAtom<Record<string, number>>;
    // The submit lock lives in agentaskstore with the ask events that release it (the agent's clear, or
    // the server putting an unanswered ask back); re-exported here so callers reach it through the model.
    get sentIdsAtom() {
        return sentAskIdsAtom;
    }
    focusIdAtom = atom<string | undefined>(undefined) as PrimitiveAtom<string | undefined>;
    // the agent whose terminal takes the keyboard once it shows: set by a Ctrl+Tab pressed inside a terminal, which
    // hides the old pane and would drop focus to <body>, and by a launch (launchAgent, duplicateSession), so a new
    // agent's prompt takes typing without a click. AgentSurface hands focus over and clears it
    typingFollowsAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
    // The Diff surface's subject: which repository, and which range within it. One stored value
    // rather than three source variables and a ternary chain, so a control can actually set it. It
    // lives in its own module (the git stores read and write it and must not import this view model);
    // re-exported here so callers that reach it through the model keep working.
    get diffScopeAtom() {
        return diffScopeAtom;
    }
    focusReplyAtom = atom(false);
    railOpenAtom = atom(true);
    chipFilterAtom = atom<ChipFilter>("all");
    // Conversation History: status filter chip (All / Live / Needs you / Done). Default "all".
    sessionsStatusFilterAtom = atom<SessionStatusFilter>("all");
    // Conversation History: selected left-list entry. "all" = merged feed; "run:<id>" = an orchestrator run;
    // else "${runtime}:${id}".
    sessionsSelAtom = atom<string>("all");
    // Conversation History: the member of the selected run in view, "lead" or a task id.
    sessionsMemberAtom = atom<string>("lead");
    // Conversation History: a session reads as its transcript or its short list of lifecycle events.
    sessionsViewAtom = atom<"transcript" | "activity">("transcript");
    // Usage surface: harness filter chip (All / Claude Code / Codex / OpenCode). Lives here rather
    // than surface-local state so it survives the surface unmounting on nav-rail switch.
    usageHarnessFilterAtom = atom<HarnessFilter>("all");
    // Usage surface: the harness-filtered derivation over the store's raw buckets. Reads
    // Date.now() at compute time, so it stays fresh when any bucket/filter dependency changes.
    // Its daily series spans the held window from its first day, so a harness used on two days still draws them all.
    usageStatsAtom = atom((get) => {
        const now = Date.now();
        const fromDay = windowStartDay(get(usageHeldWindowAtom), now);
        return aggregateBuckets(get(usageBucketsAtom), now, get(this.usageHarnessFilterAtom), fromDay);
    });

    // New Project / the New launcher / New initiative + command-palette visibility (gated overlays rendered from the
    // cockpit root). launcherAtom holds the door that opened the launcher (agent or run), null while it is closed.
    newProjectOpenAtom = atom(false);
    launcherAtom = atom<LauncherKind | null>(null) as PrimitiveAtom<LauncherKind | null>;
    newInitiativeOpenAtom = atom(false);
    paletteOpenAtom = atom(false);
    // the query the next open starts with, consumed by that open (Code's Ctrl+Shift+O seeds "@")
    paletteSeedAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

    // handoff-parity filters + per-card layout (spec §State). Project scope is a single source bound to
    // both the app-bar switcher and the header button.
    // "all" | <projectName>. Persisted, so a restart reopens on the project you left; getOnInit so the first
    // render already reads it (a late value would paint and load the "all" scope first). Removing the
    // project resets it to "all" (projectsstore.ts removeProject).
    projectFilterAtom = atomWithStorage<string>("agent.projectFilter", "all", undefined, {
        getOnInit: true,
    }) as PrimitiveAtom<string>;
    liveOnlyAtom = atom(false);
    // which card's composer is expanded (one at a time); asking cards are always expanded regardless
    openComposerIdAtom = atom<string | undefined>(undefined) as PrimitiveAtom<string | undefined>;

    constructor({ blockId, nodeModel, tabModel }: ViewModelInitType) {
        this.blockId = blockId;
        this.nodeModel = nodeModel;
        this.tabModel = tabModel;
        this.viewType = "agents";
        // DEV-only: runtime mock roster from public/cockpit-fixtures/active.json (see
        // devmock.ts + scripts/gen-cockpit-fixtures.mjs). import.meta.env.DEV is build-time -> prod uses live.
        if (import.meta.env.DEV) {
            void loadDevMockRoster();
            this.baseRosterAtom = devRosterAtom;
        } else {
            this.baseRosterAtom = liveAgentsAtom;
        }
        const base = this.baseRosterAtom;
        const pendingAtom = this.pendingLaunchesAtom;
        // Booting launches overlay the roster until the reporter registers them (supersede by tabId), and an
        // agent whose brainstorm file holds an open question reads as asking.
        const rosterAtom = atom((get) => {
            const now = Date.now();
            const brainstorms = get(brainstormsAtom);
            // a controller that refused to start reads idle with the reason, before any overlay can fold it to working;
            // so does a process that ended before it reported a session, whether its row still reads working (a pending
            // launch) or the exit event already made it idle with a fresh stamp, which the Cockpit's idle grace would
            // hide with its empty card: it parks in the Idle list at once, with its composer, instead of on no list
            // (chatempty.ts withExitedBeforeSession)
            // a launch closed while it boots goes at once too (closingstore.ts)
            const hidden = get(hiddenTabsAtom);
            const pending = get(pendingAtom).filter((p) => !hidden.has(p.tabId));
            return mergePendingLaunches(get(base), pending, now).map((agent) =>
                withBrainstorm(
                    agent.blockId
                        ? withExitedBeforeSession(
                              withStartError(agent, get(getStartErrorAtom(agent.blockId))),
                              get(getControllerStatusAtom(agent.blockId))
                          )
                        : agent,
                    shownBrainstormFile(brainstorms[agent.id]),
                    now,
                    builderCheckOf(brainstorms[agent.id], agent)
                )
            );
        });
        // every status, usage and ask event of any agent recomputes the roster and builds each agent anew: an agent that
        // did not change keeps its object, so a reader sees only what moved (rostershare.ts)
        this.agentsAtom = sharedAtom(rosterAtom, shareRoster);
        this.lineageAtom = lineageAtomFor(this.agentsAtom);
        this.endedWorkerAtom = endedWorkerAtomFor(this.focusIdAtom, this.lineageAtom);
        this.finalStageAtom = finalStageAtomFor(this.focusIdAtom, this.lineageAtom);
    }

    // openTerminal routes to the Agent surface (spec §6): focus the agent and switch surface. The Agent surface
    // renders the focused agent's live terminal; the controller starts on render.
    openTerminal(agentId: string) {
        globalStore.set(this.focusIdAtom, agentId);
        landOn(this.surfaceAtom, "agent");
        showTerminal();
    }

    // Alt+1..9: the nth agent the Active section shows, as its row's digit says while Alt is held. A digit past the
    // list does nothing.
    focusAgentAt(n: number) {
        const id = n <= AGENT_DIGITS ? activeNavOrder(this)[n - 1] : undefined;
        if (id != null) {
            this.focusFromKeys(id);
        }
    }

    // a key pressed in a terminal brings typing along to the agent it moves to (also the Ctrl+Tab switcher's way in).
    // Drawn in a transition once the agent's Chat has its first read, typing's move with it, so the keyboard never goes
    // to a cell still hidden (focusswitch.ts)
    focusFromKeys(id: string) {
        const typing = document.activeElement?.closest("[data-agent-terminal]") != null;
        switchFocus(
            this,
            id,
            () => {
                if (typing) {
                    globalStore.set(this.typingFollowsAtom, id);
                }
                globalStore.set(this.focusIdAtom, id);
                showTerminal();
            },
            chatReadyFor(this, id)
        );
    }

    // Shared by the cockpit grid and the Agent surface: sends the answer held in the model's answer atoms.
    submitAnswer(agentId: string) {
        const sel = globalStore.get(this.answerSelAtom)[agentId] ?? {};
        const txt = globalStore.get(this.answerTextAtom)[agentId] ?? {};
        if (!answerAgentAsk(this, agentId, sel, txt)) {
            return;
        }
        // advance triage to the next asking agent so answering keeps moving without a separate `n` press
        // (T2). The just-answered agent is still in `asking` (state flips later), so nextAskId cycles past
        // it; a lone remaining ask wraps to itself and the cursor stays put.
        const askingIds = groupAgents(globalStore.get(this.agentsAtom)).asking.map((a) => a.id);
        const next = nextAskId(askingIds, agentId);
        if (next != null) {
            globalStore.set(this.cursorIdAtom, next);
        }
    }

    // Toggle an option for one question, honoring single/multi-select, and clear that question's free
    // text (mutually exclusive). Single source of truth for the cockpit grid, Channels ask rows, and the
    // keyboard number keys so all three write selection state identically.
    toggleAnswer(agentId: string, qi: number, oi: number) {
        const agent = globalStore.get(this.agentsAtom).find((a) => a.id === agentId);
        const multi = agent?.ask?.questions?.[qi]?.multiSelect ?? false;
        const prev = globalStore.get(this.answerSelAtom);
        globalStore.set(this.answerSelAtom, {
            ...prev,
            [agentId]: toggleSelection(prev[agentId] ?? {}, qi, oi, multi),
        });
        this.setAnswerText(agentId, qi, ""); // selecting an option clears this question's free text (exclusive)
    }

    // Set the free text for one question. Typing (non-empty) clears any selected option for that
    // question so the answer is never ambiguous; buildAskAnswers then emits { text }. Called with ""
    // by the option-toggle sites to clear text when a selection is made (the reverse exclusion).
    setAnswerText(agentId: string, qi: number, value: string) {
        const prev = globalStore.get(this.answerTextAtom);
        const forAgent = { ...(prev[agentId] ?? {}), [qi]: value };
        globalStore.set(this.answerTextAtom, { ...prev, [agentId]: forAgent });
        if (value.trim() !== "") {
            const sel = globalStore.get(this.answerSelAtom);
            const forSel = { ...(sel[agentId] ?? {}) };
            if (forSel[qi]?.size) {
                forSel[qi] = new Set<number>();
                globalStore.set(this.answerSelAtom, { ...sel, [agentId]: forSel });
            }
        }
    }

    get viewComponent(): ViewComponent {
        return CockpitSurface;
    }
}

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { FileWindowBridge } from "@/app/cockpit/filewindowbridge";
import { startOpenProbe } from "@/app/cockpit/openprobe";
import { OpenProbeFirst, OpenProbeLast } from "@/app/cockpit/openprobemarks";
import { SidecarBridge } from "@/app/cockpit/sidecarbridge";
import { TrayBridge } from "@/app/cockpit/traybridge";
import { getSettingsKeyAtom } from "@/app/store/global";
import { atoms } from "@/app/store/global-atoms";
import { globalStore } from "@/app/store/jotaiStore";
import { CodeSurface } from "@/app/view/code/codesurface";
import { preloadBriefing } from "@/app/view/jarvis/briefingstore";
import { JarvisSurface } from "@/app/view/jarvis/jarvissurface";
import { LibrarySurface } from "@/app/view/library/librarysurface";
import { StudySurface } from "@/app/view/study/studysurface";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue, type PrimitiveAtom } from "jotai";
import { useEffect, useMemo, useRef } from "react";
import { getControllerStatusAtom, seedControllerStatusOnce } from "./agentcontrollerstore";
import { retainAgentMemories } from "./agentmemory";
import type { AgentsViewModel } from "./agents";
import { useViewingSync } from "./agentsleep";
import { AgentSurface } from "./agentsurface";
import { streamableTranscriptAgents } from "./agentsviewmodel";
import { AppFrames } from "./apppane";
import { AppSurface } from "./appsurface";
import { keptLeadIds } from "./cardgridlayout";
import { primeChannels } from "./channelsstore";
import { needsControllerStatus } from "./chatempty";
import { CockpitSurface } from "./cockpitsurface";
import { CouncilNotifySync } from "./councilnotifysync";
import { useDockBadge } from "./dockbadgesync";
import { useDocCompileSync } from "./docpdfstore";
import { DocReviewDialog } from "./docreviewdialog";
import { docNotesAtom, pruneNotes } from "./docreviewnotes";
import { useDocReviewSync } from "./docreviewstore";
import { useFallAsleepSync } from "./fallasleepstore";
import { FilesSurface } from "./filessurface";
import { floatModeAtom } from "./floatstore";
import { initHarnessPreference, loadHarnesses } from "./harnessstore";
import { HeldAskDialog } from "./heldaskdialog";
import { rosterSeededAtom, setupRosterSeededLatch } from "./liveagents";
import { NavRail } from "./navrail";
import { NoteRailPanel } from "./notepanel";
import { NotifySync } from "./notifysync";
import { agentSurfaceModel } from "./offscreenmodel";
import { prunePages } from "./pagestore";
import { useRunOriginTracking } from "./runoriginlitstore";
import { SettingsSurface } from "./settingssurface";
import { SetupSurface } from "./setupsurface";
import { useSleeperTitles } from "./sleepertitles";
import { StorageNudge } from "./storagenudge";
import { useSubagentTracking } from "./subagenttracking";
import { ToolPicker } from "./toolpicker";
import { TranslateRailPanel } from "./translatepanel";
import { useUnreadTracking } from "./unreadagentsstore";
import { UsageSurface } from "./usagesurface";
import { useCardStreams } from "./usecardstreams";

// One always-mounted synchronization hook: seed the shared preferred-harness state from the persisted
// setting and load the harness catalog once at boot, so every surface reads the same selection.
function useHarnessPreference() {
    useEffect(() => {
        const persisted = (globalStore.get(getSettingsKeyAtom("harness:preferredruntime")) as string) ?? "";
        const persistedModel = (globalStore.get(getSettingsKeyAtom("harness:preferredmodel")) as string) ?? "";
        initHarnessPreference(persisted, persistedModel);
        fireAndForget(loadHarnesses);
    }, []);
}

// Clears a pending launch once it's no longer "booting": its real roster row arrived (tabId in the
// base roster) OR its tab was closed (was present in the workspace, now gone). The seen-present ref
// avoids a creation race — a tab is only pruned-on-close after we've observed it present at least once.
function usePrunePendingLaunches(model: AgentsViewModel) {
    const ws = useAtomValue(atoms.workspace);
    const base = useAtomValue(model.baseRosterAtom);
    const pending = useAtomValue(model.pendingLaunchesAtom);
    const seenRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        const tabIds = new Set(ws?.tabids ?? []);
        const baseIds = new Set(base.map((a) => a.id));
        for (const p of pending) {
            if (tabIds.has(p.tabId)) {
                seenRef.current.add(p.tabId);
            }
        }
        const next = pending.filter(
            (p) => !baseIds.has(p.tabId) && !(seenRef.current.has(p.tabId) && !tabIds.has(p.tabId))
        );
        if (next.length !== pending.length) {
            globalStore.set(model.pendingLaunchesAtom, next);
        }
    }, [ws?.tabids, base, pending, model]);
}

// Reads the controller status of every agent the roster could read as exited before its session, once per block (a read
// that failed is tried again on a later roster change, with seedControllerStatusOnce's backoff). The
// roster overlay (chatempty.ts withExitedBeforeSession) needs a block's `done` status for that reading, and a reload loses
// the events that carried it: wavesrv's retained exit event leaves an idle row with no transcript path, which the
// Cockpit would hide for the idle grace until Chat mounted (ChatEmpty seeds it) or a send did. Here, in the always-mounted
// shell, the roster reads right on every surface. The read lands in the store, which recomputes the roster.
function useSeedControllerStatuses(model: AgentsViewModel) {
    const agents = useAtomValue(model.agentsAtom);
    useEffect(() => {
        for (const agent of agents) {
            const blockId = agent.blockId;
            if (blockId != null && needsControllerStatus(agent, globalStore.get(getControllerStatusAtom(blockId)))) {
                fireAndForget(() => seedControllerStatusOnce(blockId));
            }
        }
    }, [agents]);
}

// Delete one agent's entry from a per-agent record atom (no-op if absent).
function deleteKey<T>(atomRef: PrimitiveAtom<Record<string, T>>, id: string) {
    const prev = globalStore.get(atomRef);
    if (!(id in prev)) {
        return;
    }
    const next = { ...prev };
    delete next[id];
    globalStore.set(atomRef, next);
}

// Resets an agent's answer drafts (selection/text/tab) when its ask identity (askId) changes, so a fresh
// ask never inherits the previous ask's drafts (T1). Lives in the always-mounted shell so it fires on any
// surface that answers asks (cockpit grid AND Channels rows), not just when the cockpit is open. The first
// sighting of an ask clears nothing (drafts are already empty) and just records the id.
function useResetAnswerDraftsOnAskChange(model: AgentsViewModel) {
    const agents = useAtomValue(model.agentsAtom);
    const seenRef = useRef<Map<string, string>>(new Map());
    const asks = agents.flatMap((a) => (a.ask?.askId != null ? [{ id: a.id, askId: a.ask.askId }] : []));
    useEffect(() => {
        for (const { id, askId } of asks) {
            if (seenRef.current.get(id) === askId) {
                continue;
            }
            seenRef.current.set(id, askId);
            deleteKey(model.answerSelAtom, id);
            deleteKey(model.answerTextAtom, id);
            deleteKey(model.answerTabAtom, id);
        }
    }, [asks.map((a) => `${a.id}:${a.askId}`).join(",")]);
}

// Drops the review notes (docreviewnotes.ts) of every ask that went away. Here rather than in the dialog so
// an ask answered or cleared while the dialog is hidden is pruned too.
function usePruneDocNotes(model: AgentsViewModel) {
    const agents = useAtomValue(model.agentsAtom);
    const askIds = agents.flatMap((a) => (a.ask?.askId != null ? [a.ask.askId] : []));
    useEffect(() => {
        globalStore.set(docNotesAtom, pruneNotes(globalStore.get(docNotesAtom), new Set(askIds)));
    }, [askIds.join(",")]);
}

// Drops the rail's remembered per-agent state (agentmemory.ts) of every agent that left the roster. Here, in the
// always-mounted shell, so an agent closed while the Agent surface is not on screen is dropped too.
function usePruneAgentMemories(model: AgentsViewModel) {
    const agents = useAtomValue(model.agentsAtom);
    const ids = agents.map((a) => a.id).join(",");
    useEffect(() => {
        retainAgentMemories(new Set(agents.map((a) => a.id)));
    }, [ids]);
}

// Drops the localhost page (pagestore.ts) of every agent that left the roster, its tab closed or gone: only once the
// roster has loaded, so none goes while it is still being read. The ended worker on screen is no roster agent, and keeps
// its page while it is in focus.
function usePrunePages(model: AgentsViewModel) {
    const agents = useAtomValue(model.agentsAtom);
    const seeded = useAtomValue(rosterSeededAtom);
    const endedId = useAtomValue(model.endedWorkerAtom)?.agent.id;
    const ids = agents.map((a) => a.id).join(",");
    useEffect(() => {
        if (seeded) {
            prunePages(new Set([...agents.map((a) => a.id), ...(endedId != null ? [endedId] : [])]));
        }
    }, [seeded, ids, endedId]);
}

// The one owner of the transcript streams, git tracking and subagent / background-task tracking. The stream registry
// is a per-id singleton (a second driver's unmount would stop the first's streams), and the shell is always mounted,
// so the Agent surface keeps its rail's live entries, Subagents and Background tasks whichever surface was visited.
function AgentStreams({ model }: { model: AgentsViewModel }) {
    const agents = useAtomValue(model.agentsAtom);
    const now = useAtomValue(model.structuralNowAtom);
    const focusId = useAtomValue(model.focusIdAtom);
    // the leads of the runs whose cards the grid keeps stream past the idle grace: their card's transcript is live
    // while the run goes and until its land settles (cardgridlayout.ts keptLeadIds)
    const lineage = useAtomValue(model.lineageAtom);
    const keptIds = keptLeadIds(lineage, agents);
    useCardStreams(
        streamableTranscriptAgents(agents, now, { focusId, keptIds }).map((a) => ({
            id: a.id,
            path: a.transcriptPath!,
            agent: a.agent,
            blockId: a.blockId,
        })),
        { trackGit: true }
    );
    useSubagentTracking(agents, focusId);
    return null;
}

// Everything the shell keeps in step with the roster, whatever surface shows. A component of its own that draws nothing,
// not hooks of CockpitShell: these read the roster, and a shell that reads it renders again at every status or usage
// event of any agent, and with it the whole surface on screen and the Agent surface under it, whether or not they read
// the roster themselves (measured 2026-11-30: Library rendered its list at each such event for this reason alone). It
// is the shell's last child, so its effects still run after every surface's, as the shell's own did.
function ShellSync({ model }: { model: AgentsViewModel }) {
    usePrunePendingLaunches(model);
    // an agent that exited before its session reads so from its controller status, which a reload loses
    useSeedControllerStatuses(model);
    useResetAnswerDraftsOnAskChange(model);
    // a Doc review's state follows its ask from here, so one answered or cleared on any surface clears it
    useDocReviewSync(model);
    // after the sync, so a new .tex review's state exists: its PDF compiles in the background, on any surface
    useDocCompileSync(model);
    usePruneDocNotes(model);
    usePruneAgentMemories(model);
    usePrunePages(model);
    useHarnessPreference();
    // prime the channel snapshot at boot so the nav-rail needs-you badge + Cockpit counters dedup
    // correctly even before the Channels surface is first opened.
    useEffect(() => {
        fireAndForget(primeChannels);
    }, []);
    // the first Jarvis open draws at once, not after a cold briefing load
    useEffect(() => preloadBriefing(), []);
    // the roster's first-load gate; here rather than at boot, because boot subscribes before the workspace loads
    useEffect(() => setupRosterSeededLatch(), []);
    // a turn can end while any surface shows, so the unread set is kept here, not in the Agent surface
    useUnreadTracking(model);
    // a run can end, and the person open the agent that started it, while any surface shows: the asleep group reads both
    useRunOriginTracking();
    // the server never sleeps an agent on screen, whatever surface shows
    useViewingSync(model);
    // a sleeping agent's title, which every surface names it by
    useSleeperTitles(model);
    // a Sleep under way ends when the roster reads the agent asleep, whatever surface shows then
    useFallAsleepSync(useAtomValue(model.agentsAtom));
    useDockBadge(model);
    return null;
}

export function CockpitShell({ model, tabId }: { model: AgentsViewModel; tabId: string }) {
    const surface = useAtomValue(model.surfaceAtom);
    const floating = useAtomValue(floatModeAtom);
    // the Agent surface reads the roster and the clocks through a copy of the model that holds them while it is off screen
    // (offscreenmodel.ts): mounted under display:none, it otherwise rendered at every agent's every event
    const agentModel = useMemo(() => agentSurfaceModel(model), [model]);
    // each switch is timed into waveapp.log (openprobe.ts): started here, as the shell renders the new surface
    const shownSurface = useRef(surface);
    if (shownSurface.current !== surface) {
        startOpenProbe(surface, shownSurface.current);
        shownSurface.current = surface;
    }
    return (
        <div className="flex h-full w-full">
            <OpenProbeFirst surface={surface} />
            <AgentStreams model={model} />
            {floating ? null : <NavRail model={model} />}
            <div className="relative min-w-0 flex-1 bg-background">
                {/* Agent surface stays mounted so its live terminal is never torn down on tab switch
                    (destroy+remount re-fits xterm at a stale size and mangles the TUI). Hidden via
                    display:none when off-surface; the termwrap resize guard skips the 0-size fit. */}
                <div className={cn("absolute inset-0", surface === "agent" ? "" : "hidden")}>
                    <AgentSurface model={agentModel} tabId={tabId} />
                </div>
                {surface !== "agent" ? (
                    <div className="absolute inset-0">
                        {surface === "cockpit" ? (
                            <CockpitSurface model={model} />
                        ) : surface === "jarvis" ? (
                            <JarvisSurface model={model} />
                        ) : surface === "files" ? (
                            <FilesSurface model={model} />
                        ) : surface === "usage" ? (
                            <UsageSurface model={model} />
                        ) : surface === "study" ? (
                            <StudySurface model={model} />
                        ) : surface === "library" ? (
                            <LibrarySurface model={model} />
                        ) : surface === "code" ? (
                            <CodeSurface model={model} />
                        ) : surface === "setup" ? (
                            <SetupSurface model={model} />
                        ) : surface === "settings" ? (
                            <SettingsSurface model={model} />
                        ) : surface === "app" ? (
                            <AppSurface model={model} />
                        ) : null}
                    </div>
                ) : null}
                {/* the pinned apps' pages, over the Agent surface's slot for the one on screen: here, where no surface
                    switch hides them with display:none, so a page out of sight keeps its place and its scroll */}
                <AppFrames />
                {/* the rail's Translate panel: here, not in <nav> (its isolate would put the panel under this area), and
                    not in a surface, so it stays over whichever one shows and keeps its text across a switch. Float hides
                    the rail and shows the same body on its own. */}
                {floating ? null : <TranslateRailPanel />}
                {/* the rail's Note panel, in the same corner for the same reasons (quicknote.ts) */}
                {floating ? null : <NoteRailPanel model={model} />}
            </div>
            {/* outside the surface switch: a lead's review opens over whichever surface is showing */}
            <DocReviewDialog model={model} />
            {/* a held card (Token burn, an Antigravity question) blocks its agent until answered: it pops over any surface */}
            <HeldAskDialog model={model} />
            {/* Open a tool: from the agent header, a folder, the palette or its chord, on any surface */}
            <ToolPicker model={model} />
            {/* a turn can end or an ask can land while any surface shows */}
            <NotifySync model={model} />
            {/* a council can end while any surface shows */}
            <CouncilNotifySync model={model} />
            {/* a scan can finish while any surface shows */}
            <StorageNudge model={model} />
            {/* the menu bar / tray icon's count and its popover's feed: what waits can change while any surface shows */}
            <TrayBridge model={model} />
            {/* the Sidecar window's feed and acts: it emits only while a Sidecar page is live */}
            <SidecarBridge model={model} />
            {/* a file window's Open in Code: its page has no Code surface, so it asks the main window */}
            <FileWindowBridge model={model} />
            {/* last, so its effects run after every surface's (see ShellSync) */}
            <ShellSync model={model} />
            <OpenProbeLast surface={surface} />
        </div>
    );
}

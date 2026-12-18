// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Every tab the cockpit closes goes through closeTabLogged, which writes a `[close]` line (closelog.ts) to waveapp.log
// first, so a close can be traced to its route afterwards. Closing a working agent's tab also closes the judges arcterm
// launched for it, awake or asleep: those of its live pair and those resting from its ended rounds (wavesrv's
// PairCloseWorker names them, and ends the live pair first). Left open, a judge would come out of the tree as a stray row
// with nobody to judge. A judge the person picked from the live list is theirs and stays. Each ended pair keeps both
// sides' session ids, so a resume of the worker in a new tab offers to resume its judge too (pairmodel.ts
// resumableJudgeOf).
//
// The tab leaves the cockpit before wavesrv is asked, and comes back if the close fails (closingstore.ts).

import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { WorkspaceService } from "@/app/store/services";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { LiveAgent } from "./agentblocks";
import { shortTabId } from "./agentrowmodel";
import { closeLogLine, type CloseEvent } from "./closelog";
import { hideClosing, noteTabClosed, showAgain } from "./closingstore";
import { pairListAtom, restingJudgesAtom } from "./pairstore";

export function logClose(e: CloseEvent): void {
    try {
        getApi().sendLog(closeLogLine(e));
    } catch {
        // a log line must never stop a close
    }
}

// The judges to close with the worker: wavesrv's answer (it ends the live pair as it answers), else, when it could not
// answer, the resting judges the cockpit knows of. Only those on the roster: a judge off it has no tab left to close. The
// roster is devmock.ts's (the mock or the live one); its module graph leads back here (liveagents → sessionsidebarmodel →
// closetab), so it loads when a close needs it, not at import.
async function judgesToClose(tabId: string): Promise<string[]> {
    let judges: string[];
    try {
        judges = (await RpcApi.PairCloseWorkerCommand(TabRpcClient, { workertab: tabId }))?.judges ?? [];
    } catch (err) {
        console.error(`asking wavesrv for the judges of closing worker ${tabId} failed`, err);
        judges = globalStore
            .get(restingJudgesAtom)
            .filter((r) => r.workertab === tabId)
            .map((r) => r.tab);
    }
    try {
        const { devRosterAtom } = await import("./devmock");
        const roster = globalStore.get(devRosterAtom);
        return judges.filter((j) => j !== tabId && roster.some((a) => a.id === j));
    } catch (err) {
        console.error(`reading the roster to close the judges of ${tabId} failed`, err);
        return [];
    }
}

// Closes the worker, then its judges, each through closeTabLogged (so each has its own [close] line and `why`). The judges
// are read before the worker closes. The worker's close is the one that matters: its failure is the caller's, and a
// judge's failure is logged and leaves the others to close.
async function closeWithJudges(workspaceId: string, tabId: string): Promise<CloseTabRtnType> {
    const judges = await judgesToClose(tabId);
    const rtn = await WorkspaceService.CloseTab(workspaceId, tabId);
    const why = `judge of closed worker ${shortTabId(tabId)}`;
    for (const judge of judges) {
        try {
            await closeTabLogged(workspaceId, judge, why);
        } catch (err) {
            console.error(`closing the judge ${judge} of closed worker ${tabId} failed`, err);
        }
    }
    return rtn;
}

// whether the tab may be a worker with judges: the worker of a live pair, or of an ended one a judge rests from. Any other
// close asks wavesrv nothing.
function mayHaveJudges(tabId: string): boolean {
    return (
        globalStore.get(pairListAtom).some((p) => p.worker.tab === tabId) ||
        globalStore.get(restingJudgesAtom).some((r) => r.workertab === tabId)
    );
}

// the tabs closed since the app started: the roster can still list one for a moment after its close returns
const closedTabs = new Set<string>();

// After a close: By work's blocks no open agent is in any more go, names and all (agentgroupstore.ts
// dropEmptyBlocksAfterClose). Live is every agent on the roster, asleep ones too, less the tabs closed, each as the
// session and initiative that decide its block. The roster is devmock.ts's, the one the rail draws (the live roster, or a dev
// fixture standing in for it), and only once it is ready (devRosterReadyAtom: seeded, and in a dev build the fixture fetch
// settled), so a close during launch never reads a roster that is still empty (or still the live one, under a fixture) as
// "no agent open". The modules load here, not at import, for the same cycle as judgesToClose's.
async function dropEmptyBlocks(tabIds: readonly string[]): Promise<void> {
    tabIds.forEach((id) => closedTabs.add(id));
    try {
        const [{ devRosterAtom, devRosterReadyAtom }, { dropEmptyBlocksAfterClose }, { laterKey }] = await Promise.all([
            import("./devmock"),
            import("./agentgroupstore"),
            import("./latermodel"),
        ]);
        if (!globalStore.get(devRosterReadyAtom)) {
            return;
        }
        const live: LiveAgent[] = [];
        for (const agent of globalStore.get(devRosterAtom)) {
            if (!closedTabs.has(agent.id)) {
                live.push({ sessionId: laterKey(agent.transcriptPath), effortId: agent.effortId });
            }
        }
        await dropEmptyBlocksAfterClose(live);
    } catch (err) {
        console.error(`dropping the empty blocks after closing ${tabIds.join(", ")} failed`, err);
    }
}

export async function closeTabLogged(workspaceId: string, tabId: string, why: string): Promise<CloseTabRtnType> {
    logClose({ kind: "close", tabId, why });
    hideClosing([tabId]);
    let rtn: CloseTabRtnType;
    try {
        rtn = mayHaveJudges(tabId)
            ? await closeWithJudges(workspaceId, tabId)
            : await WorkspaceService.CloseTab(workspaceId, tabId);
    } catch (err) {
        showAgain([tabId]);
        throw err;
    }
    noteTabClosed(tabId);
    void dropEmptyBlocks([tabId]);
    return rtn;
}

// Closes these tabs together (a run's sessions, picked rows), all of them leaving the cockpit at once. wavesrv closes them
// in one call (WorkspaceService.CloseTabs), where a call each cost a round trip and a roster redraw per tab, so a run's
// sessions went one by one. A worker with judges closes after them on its own, so its judges go with it
// (closeTabLogged). When the call itself fails every tab comes back and nothing else is tried; a tab wavesrv could not
// close comes back alone, the others still close, and the failures are thrown at the end.
export async function closeTabsLogged(workspaceId: string, tabIds: readonly string[], why: string): Promise<void> {
    hideClosing(tabIds);
    const paired = tabIds.filter(mayHaveJudges);
    const plain = tabIds.filter((id) => !paired.includes(id));
    const failures: string[] = [];
    if (plain.length > 0) {
        plain.forEach((tabId) => logClose({ kind: "close", tabId, why }));
        let failed: Record<string, string>;
        try {
            failed = (await WorkspaceService.CloseTabs(workspaceId, plain))?.failed ?? {};
        } catch (err) {
            showAgain(tabIds);
            throw err;
        }
        const closed = plain.filter((id) => failed[id] == null);
        closed.forEach(noteTabClosed);
        showAgain(plain.filter((id) => failed[id] != null));
        failures.push(...Object.entries(failed).map(([id, msg]) => `${shortTabId(id)}: ${msg}`));
        if (closed.length > 0) {
            void dropEmptyBlocks(closed);
        }
    }
    for (const tabId of paired) {
        try {
            await closeTabLogged(workspaceId, tabId, why);
        } catch (err) {
            failures.push(`${shortTabId(tabId)}: ${err instanceof Error ? err.message : String(err)}`);
        }
    }
    if (failures.length > 0) {
        throw new Error(
            `closing ${failures.length === 1 ? "a tab" : `${failures.length} tabs`} failed: ${failures.join("; ")}`
        );
    }
}

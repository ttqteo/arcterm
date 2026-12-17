// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Saving a design for later, the reading and writing side (docs/superpowers/specs/2026-12-17-save-to-initiative-design.md;
// the pure side is saveddesign.ts). One action serves every card that offers Save for later: the plan's Handoff card, and
// (Task 3) the brainstorm's Approve card in Chat and in the pane. It writes one later chunk that keeps the design, then
// arms the agent's sleep, then lets the card tell the agent, in that order, and offers the toast Undo and Move to…. A
// second save of one brainstorm updates the chunk it already made (plan decision 3), found in a read of the initiatives
// made at the press, so a store that has gone stale never adds a second chunk.

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { onWSReconnect } from "@/app/store/ws";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { briefingStateAtom, stateRpcTimeoutMs } from "@/app/view/jarvis/briefingstore";
import { effortDetailAtom, loadEffortDetail, mutateEffortOps } from "@/app/view/jarvis/effortstore";
import { fireAndForget } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { AgentsViewModel } from "./agents";
import { projectOf, type AgentVM } from "./agentsviewmodel";
import { brainstormsAtom } from "./brainstormstore";
import { effortOref } from "./chatinitiative";
import { savedBody } from "./chatsaveselection";
import { loadConductorSummaries, savedDesignsAtom } from "./conductorsummarystore";
import { pickInitiative } from "./laterpickerstore";
import { pushFailed, pushSaved, saveFailure } from "./latertoast";
import { sessionIdFromTranscript } from "./launch";
import {
    designFor,
    designLabel,
    removeSavedOps,
    restoreDesignOps,
    saveTargetTitle,
    savedChanges,
    savedDesignRefs,
    savedLoadKey,
    updateDesignOps,
    type SavedDesignRef,
} from "./saveddesign";
import { saveLaterTo, type LaterFrom, type LaterItem } from "./savelater";

export { savedDesignsAtom };

/** Writes each attached brainstorm's `saved` mark to what the chunks say (savedChanges): the Approve card folds into its
 *  row while an open later chunk keeps the design, and the card, the pane's bar, the sidebar line and the unread count all
 *  read the mark through the shown file (shownBrainstormFile). One write, so the subscription finds nothing left to change. */
export function syncSavedBrainstorms(): void {
    const all = globalStore.get(brainstormsAtom);
    const changes = savedChanges(globalStore.get(savedDesignsAtom), all);
    if (Object.keys(changes).length === 0) {
        return;
    }
    const next = { ...all };
    for (const [tab, saved] of Object.entries(changes)) {
        next[tab] = { ...all[tab]!, saved };
    }
    globalStore.set(brainstormsAtom, next);
}

/** Keeps the brainstorms' `saved` marks true to the initiatives, mounted once in the cockpit root. The chunks are read with
 *  the first attached brainstorm and again whenever a brainstorm is attached or its file is written (savedLoadKey), a run
 *  takes or lets go of an initiative's chunks (`runchunks:changed`: a started run takes its chunk out of Later, whether it
 *  started at once, from the queue or was cancelled) and the socket comes back; an initiative the app writes reloads them
 *  itself (conductorsummarystore.ts). The marks are written whenever either side moves. */
export function useSavedDesignsFeed(): void {
    useEffect(() => {
        let key = "";
        const attached = () => Object.keys(globalStore.get(brainstormsAtom)).length > 0;
        const reload = () => {
            if (attached()) {
                void loadConductorSummaries();
            }
        };
        const onBrainstorms = () => {
            syncSavedBrainstorms();
            const next = savedLoadKey(globalStore.get(brainstormsAtom));
            if (next !== key) {
                key = next;
                reload();
            }
        };
        const unsubBrainstorms = globalStore.sub(brainstormsAtom, onBrainstorms);
        const unsubDesigns = globalStore.sub(savedDesignsAtom, syncSavedBrainstorms);
        // not the run queue's atom: that moves only for a queued start, and misses a run started at once and a cancelled one
        const unsubChunks = waveEventSubscribeSingle({ eventType: "runchunks:changed", handler: reload });
        const unsubSocket = onWSReconnect(reload);
        // a brainstorm attached before this mounted
        onBrainstorms();
        return () => {
            unsubBrainstorms();
            unsubDesigns();
            unsubChunks();
            unsubSocket();
        };
    }, []);
}

// the title of an initiative as the app last read it: the briefing's summary, else the cached detail (the agent's header
// loads it); undefined while neither has it
function initiativeTitleAtom(oref: string) {
    return atom(
        (get) =>
            get(briefingStateAtom).snapshot?.state.efforts?.find((e) => e.oref === oref)?.title ??
            get(effortDetailAtom).get(oref)?.title
    );
}
const NO_TITLE = atom<string | undefined>(undefined);

/** The title of the initiative `oref` names, as the app last read it; undefined while it has not loaded (it is asked for
 *  here) and for no oref. A failed load leaves it undefined: the title is decoration, and a save still goes there. */
export function useInitiativeTitle(oref: string | undefined): string | undefined {
    const title = useAtomValue(useMemo(() => (oref != null ? initiativeTitleAtom(oref) : NO_TITLE), [oref]));
    useEffect(() => {
        if (oref != null && title == null) {
            loadEffortDetail(oref).catch(() => {});
        }
    }, [oref, title]);
    return title;
}

// the chunks that keep a design are read with the conductors' summaries; a card asks for a fresh read as it appears, at
// most every few seconds however many cards there are
const REFRESH_MS = 5000;
let refreshedAt = 0;
function refreshDesigns(): void {
    const now = Date.now();
    if (now - refreshedAt >= REFRESH_MS) {
        refreshedAt = now;
        void loadConductorSummaries();
    }
}

/** The title of the initiative a save of `d` goes to, for the card to name: where the chunk it would update is, else the
 *  one the agent is linked to; null when the picker will open (`d` null: nothing to match, so the link alone decides). */
export function useSaveTarget(
    agent: AgentVM | undefined,
    d: Pick<SavedDesign, "brainstorm" | "plan"> | null
): string | null {
    const refs = useAtomValue(savedDesignsAtom);
    const agentId = agent?.id;
    useEffect(() => {
        if (agentId != null) {
            refreshDesigns();
        }
    }, [agentId]);
    const linked = agent?.effortId != null && agent.effortId !== "" ? effortOref(agent.effortId) : undefined;
    const linkedTitle = useInitiativeTitle(linked);
    const found = d != null ? designFor(refs, d) : null;
    return saveTargetTitle(found, linked != null, linkedTitle);
}

/** Runs a card's save and says where a failure shows. The picker lives in the cockpit root, so the card that pressed Save for
 *  later can be gone by the time a save is refused or fails (the ask was answered in the terminal and its card left, the
 *  Approve card folded, the person went to another agent). While the card is up (`shown()`), the error is rethrown for the
 *  card to draw on its own error line, as before; once it is gone nobody would read that line, so a toast tells it and the
 *  call resolves. One or the other, never both, and nothing is swallowed. */
export async function saveFromCard(save: () => Promise<unknown>, shown: () => boolean): Promise<void> {
    try {
        await save();
    } catch (e) {
        if (shown()) {
            throw e;
        }
        pushFailed("save it for later", e);
    }
}

/** `saveFromCard` for the card that calls this: `shown` answers whether that component is mounted. The ref is set in a
 *  layout effect and cleared in its cleanup, so it holds under StrictMode's double mount (mounted, cleaned, mounted). */
export function useSaveFromCard(): (save: () => Promise<unknown>) => Promise<void> {
    const mounted = useRef(false);
    useLayoutEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    return useCallback((save) => saveFromCard(save, () => mounted.current), []);
}

// the chunks that keep a design as the server holds them now; the store is brought up to date with them
async function readDesigns(): Promise<SavedDesignRef[]> {
    const rtn = await RpcApi.EffortListCommand(TabRpcClient, {}, { timeout: stateRpcTimeoutMs });
    const refs = savedDesignRefs(rtn.efforts ?? []);
    globalStore.set(savedDesignsAtom, refs);
    return refs;
}

// A failed arm leaves an agent that sleeps late or not at all: never worth failing a save that is written. The setting
// (Sleep idle agents) being off is no error either: the server answers and arms nothing.
async function armSleep(tab: string, cancel?: boolean): Promise<void> {
    try {
        await RpcApi.AgentsSleepAfterSaveCommand(TabRpcClient, cancel ? { tab, cancel: true } : { tab });
    } catch (e) {
        console.warn(`[save design] could not ${cancel ? "cancel" : "arm"} the sleep after the save:`, e);
    }
}

/** What a save needs: the agent that asked, the cockpit's model (to open the initiative from the toast), the design (its
 *  `savedts` is the server's clock), where the picker opens when there is no target, and what the agent hears once the chunk
 *  is written and its sleep armed. `refuse` is asked after the picker and before the write: a reason it gives (the card's
 *  question was answered meanwhile) saves nothing and is thrown. */
export interface SaveDesignInput {
    agent: AgentVM;
    model: AgentsViewModel;
    design: Omit<SavedDesign, "savedts">;
    at: { x: number; y: number };
    tell: (initiative: string) => Promise<void>;
    refuse?: () => string | null;
}

type Written = { oref: string; title: string; label: string; undo: EffortOp[] };

/** Saves the design as a later chunk: a new one in the initiative the agent is linked to (the picker, at `at`, when it is
 *  linked to none), or the chunk of the same brainstorm it already made, updated, with no picker even for an agent linked
 *  elsewhere. Then the sleep is armed, then `tell` runs, and the toast offers Undo and Move to…. False: the picker was
 *  closed, and nothing was written. A failed write throws and `tell` is not called; a `tell` that fails leaves the chunk
 *  saved and says so in a toast. */
export async function saveDesign(input: SaveDesignInput): Promise<boolean> {
    const { agent, model, design, at, tell, refuse } = input;
    const project = projectOf(agent);
    const conversation = sessionIdFromTranscript(agent.transcriptPath);
    const label = designLabel(design);
    const kept: SavedDesign = { ...design, savedts: 0 };
    const refused = () => {
        const why = refuse?.() ?? null;
        if (why != null) {
            throw new Error(why);
        }
    };

    const existing = designFor(await readDesigns(), design);
    let written: Written;
    if (existing != null) {
        refused();
        await mutateEffortOps(existing.oref, updateDesignOps(existing.label, kept));
        written = {
            oref: existing.oref,
            title: existing.title,
            label: existing.label,
            undo: restoreDesignOps(existing),
        };
    } else {
        let target: string;
        if (agent.effortId != null && agent.effortId !== "") {
            target = effortOref(agent.effortId);
        } else {
            const pick = await pickInitiative({ mode: "save", at, project });
            if (pick == null) {
                return false;
            }
            target = pick;
        }
        refused();
        const from: LaterFrom = {
            agentId: agent.id,
            name: agent.name,
            project: project || undefined,
            conversation,
            title: label,
        };
        const item: LaterItem = {
            label,
            note: savedBody(label, { agentId: agent.id, name: agent.name }, new Date(), conversation == null),
            design: kept,
        };
        try {
            const saved = await saveLaterTo(target, [item], from);
            written = {
                oref: saved.oref,
                title: saved.title,
                label: saved.labels[0],
                undo: removeSavedOps(saved.labels[0]),
            };
        } catch (e) {
            throw saveFailure(e);
        }
    }

    await armSleep(agent.id);
    pushSaved({
        initiative: { oref: written.oref, title: written.title },
        label: written.label,
        text: label,
        project,
        model,
        undo: () => fireAndForget(() => undoSave(agent.id, written, label)),
    });
    try {
        await tell(written.title);
    } catch (e) {
        pushToast({
            title: "Saved, but the agent did not hear it",
            message: `${e instanceof Error ? e.message : String(e)}. It is kept in “${written.title}”: tell the agent in words.`,
            level: "error",
        });
    }
    return true;
}

// the toast's Undo: the batch that puts the initiative back as the save found it, then the pending sleep cancelled. The
// agent is told nothing; an initiative the picker made for the save stays, empty (plan decision 4)
async function undoSave(tab: string, written: Written, label: string): Promise<void> {
    try {
        await mutateEffortOps(written.oref, written.undo);
    } catch (e) {
        pushFailed("undo the save", e);
        return;
    }
    await armSleep(tab, true);
    pushToast({ title: "Save undone", message: label, level: "info", check: true });
}

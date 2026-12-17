// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The summaries of the initiatives that have a conductor, for the conductors' rows in the Agent tree
// (docs/superpowers/specs/2026-12-16-kael-sync-conductor-tree-row-design.md, D7). They come from EffortListCommand, not the
// briefing the Cockpit card reads: the briefing is JarvisStateCommand, a walk of every ledger, and nothing outside the Brief
// reloads it, so a count read from it would freeze at its first load. The tree reloads these when the roster's conductors
// change (useConductorSummaries) and each place that writes an initiative's record calls loadConductorSummaries beside its
// briefing reload.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { stateRpcTimeoutMs } from "@/app/view/jarvis/briefingstore";
import { atom, type PrimitiveAtom } from "jotai";
import { useEffect } from "react";
import type { AgentVM } from "./agentsviewmodel";
import { conductorReloadKey } from "./conductorrowmodel";
import { savedDesignRefs, type SavedDesignRef } from "./saveddesign";

/** The summaries of the initiatives that have a conductor, by bare effort oid (the oref without `effort:`). An initiative
 *  with none is not here. */
export const conductorSummariesAtom = atom<Record<string, EffortSummary>>({}) as PrimitiveAtom<
    Record<string, EffortSummary>
>;

/** Every chunk that keeps a saved design (Save for later on an Approve or a Handoff card), from the same read of the
 *  initiatives: the cards name where a save goes from it, and New run is offered on it. It lives here, not in
 *  saveddesignstore.ts (which re-exports it), because effortstore reloads these summaries after each write and
 *  saveddesignstore imports effortstore. */
export const savedDesignsAtom = atom<SavedDesignRef[]>([]) as PrimitiveAtom<SavedDesignRef[]>;

// the newest load wins: a load that finishes after a newer one started is dropped, so a slow older read never puts
// back what a newer one already replaced
let loadSeq = 0;

/** Reads the initiatives and keeps the ones with a conductor, and the chunks that keep a saved design. A failure is logged
 *  and leaves the last summaries in place. */
export async function loadConductorSummaries(): Promise<void> {
    const seq = ++loadSeq;
    try {
        const rtn = await RpcApi.EffortListCommand(TabRpcClient, {}, { timeout: stateRpcTimeoutMs });
        if (seq !== loadSeq) {
            return;
        }
        const byOid: Record<string, EffortSummary> = {};
        for (const e of rtn.efforts ?? []) {
            if (e.conductor != null) {
                byOid[e.oref.replace(/^effort:/, "")] = e;
            }
        }
        globalStore.set(conductorSummariesAtom, byOid);
        globalStore.set(savedDesignsAtom, savedDesignRefs(rtn.efforts ?? []));
    } catch (e) {
        console.error("conductor summaries: could not load the initiatives", e);
    }
}

/** Reloads the summaries whenever the roster's conductors change to a set that has one (conductorReloadKey): a conductor
 *  appears or leaves, or starts or ends a turn, which is when it writes the chunk statuses the row counts. */
export function useConductorSummaries(agents: readonly AgentVM[]): void {
    const key = conductorReloadKey(agents);
    useEffect(() => {
        if (key !== "") {
            void loadConductorSummaries();
        }
    }, [key]);
}

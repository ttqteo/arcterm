// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Each agent's Verify state as the cockpit holds it (spec 2026-11-20-rail-verify-design.md): wavesrv derives it from the
// scenario runs the agent's harness reported, against the agent's checkout, so a read names the block and its cwd. It is
// read when a view mounts, when the cwd changes, on each `verify:changed` event for a block a view is showing, and each
// time the agent's state changes (a turn starting or ending): wavesrv publishes nothing for a watched file the agent
// edits, and an agent edits during its turns, so the turn's end is when an edit after a passed run shows as out of date.
// The rail's tile and the header's chip both show an agent, and a state change is read once between them. There is no
// timer: wavesrv never polls and neither does this.

import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, useAtomValue, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { useEffect } from "react";

// null until the first reading, and while wavesrv could not be asked
export const verifyStateAtom = atomFamily(
    (_blockId: string) => atom<VerifyStateData | null>(null) as PrimitiveAtom<VerifyStateData | null>
);

// the blocks a mounted view is showing: the cwd each reads against, how many views show it, and the agent state the
// last read was for (null until a view notes one; the mount read covers the first)
interface Watch {
    cwd: string;
    refs: number;
    state: string | null;
}
const watched = new Map<string, Watch>();
// a read that lands after a newer one for the same block is dropped, so a slow read never puts back an older state
const serials = new Map<string, number>();
// the commands failing now: a failure is logged when its command starts failing, not on each call while it goes on
const failing = new Set<string>();

function logFailure(what: string, e: unknown): void {
    if (!failing.has(what)) {
        failing.add(what);
        console.error(`${what} failed`, e);
    }
}

/** Reads the block's Verify state against `cwd` into its atom. A failed read keeps the last state; it is logged when
 *  reads start failing. */
export async function loadVerify(blockId: string, cwd: string): Promise<void> {
    const serial = (serials.get(blockId) ?? 0) + 1;
    serials.set(blockId, serial);
    let st: VerifyStateData | null;
    try {
        st = await RpcApi.GetVerifyStateCommand(TabRpcClient, { blockid: blockId, cwd });
    } catch (e) {
        logFailure("GetVerifyStateCommand", e);
        return;
    }
    failing.delete("GetVerifyStateCommand");
    if (serials.get(blockId) === serial) {
        globalStore.set(verifyStateAtom(blockId), st ?? null);
    }
}

let feeding = false;

/** One subscription to `verify:changed` for the whole app: an event reloads the block it names, if a view shows it.
 * Idempotent. */
export function ensureVerifyFeed(): void {
    if (feeding) {
        return;
    }
    feeding = true;
    waveEventSubscribeSingle({
        eventType: "verify:changed",
        handler: (e) => {
            const blockId = (e.data as VerifyChangedData | undefined)?.blockid;
            const w = blockId ? watched.get(blockId) : undefined;
            if (blockId && w) {
                void loadVerify(blockId, w.cwd);
            }
        },
    });
}

/** A view shows the block's Verify against `cwd`: a `verify:changed` for it reloads it. Returns the view's release. */
export function watchVerify(blockId: string, cwd: string): () => void {
    const w = watched.get(blockId);
    watched.set(blockId, { cwd, refs: (w?.refs ?? 0) + 1, state: w?.cwd === cwd ? w.state : null });
    return () => {
        const now = watched.get(blockId);
        if (!now) {
            return;
        }
        if (now.refs <= 1) {
            watched.delete(blockId);
        } else {
            watched.set(blockId, { ...now, refs: now.refs - 1 });
        }
    };
}

/** Whether the agent's state moved since the block was last read for it, noting the new state: the first view to see a
 *  change answers true and the others false, so the views showing one agent read once between them. A block no view
 *  shows against `cwd` answers false, and so does the first state noted (the mount read covers it). */
export function agentStateChanged(blockId: string, cwd: string, agentState: string): boolean {
    const w = watched.get(blockId);
    if (w == null || w.cwd !== cwd || w.state === agentState) {
        return false;
    }
    const first = w.state == null;
    w.state = agentState;
    return !first;
}

/** The agent's Verify state, null without a block or a cwd to read against. Loads on mount and when the cwd changes, and
 * again each time `agentState` changes for the same block and cwd (the read the file an agent edited needs). */
export function useVerify(
    blockId: string | undefined,
    cwd: string | undefined,
    agentState?: string
): VerifyStateData | null {
    const st = useAtomValue(verifyStateAtom(blockId ?? ""));
    useEffect(() => {
        if (!blockId || !cwd) {
            return;
        }
        ensureVerifyFeed();
        const release = watchVerify(blockId, cwd);
        void loadVerify(blockId, cwd);
        return release;
    }, [blockId, cwd]);
    // after the effect above, so the block is watched against this cwd when its state is noted
    useEffect(() => {
        if (blockId && cwd && agentStateChanged(blockId, cwd, agentState ?? "")) {
            void loadVerify(blockId, cwd);
        }
    }, [blockId, cwd, agentState]);
    return blockId && cwd ? st : null;
}

/** Sets a scenario (empty for the not-run warning) aside, or takes it back (`undo`), then reads the state again. A
 *  failure keeps the last state and throws the message the tile shows in the row. */
export async function skipVerify(blockId: string, cwd: string, scenario: string, undo: boolean): Promise<void> {
    try {
        await RpcApi.VerifySkipCommand(TabRpcClient, { blockid: blockId, scenario, undo });
    } catch (e) {
        logFailure("VerifySkipCommand", e);
        const why = e instanceof Error ? e.message : String(e);
        throw new Error(`${undo ? "Couldn't undo the skip" : "Couldn't skip"}: ${why}`);
    }
    failing.delete("VerifySkipCommand");
    await loadVerify(blockId, cwd);
}

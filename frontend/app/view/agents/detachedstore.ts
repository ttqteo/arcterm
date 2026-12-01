// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent tree's Detached state: the last ListDetachedCommand reading, the commands `wsh detach` started and wavesrv
// keeps in detached.json (pkg/devservers/detached.go), and the poll that refreshes it. AgentTree mounts the poll once
// (the Agent surface is the one that stays mounted); the rows read the atom through rowDetached (treedetached.ts).
// wavesrv is the only thing that notices a launch stop, and only when it is asked: this poll is what asks, so a stop
// shows up on the first poll after the process exits.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { atom, type PrimitiveAtom } from "jotai";
import { useEffect } from "react";
import { machinePollMs } from "./machineservers";

export interface DetachedReading {
    launches: DetachedLaunch[] | null; // oldest first; null until the first reading
    failed: boolean; // the last poll failed; launches is the reading before it
}

export const detachedReadingAtom = atom<DetachedReading>({
    launches: null,
    failed: false,
}) as PrimitiveAtom<DetachedReading>;

type LaunchId = Pick<DetachedLaunch, "pid" | "startms">;

// a launch's identity: a pid alone can be reused (treedetached.ts keys its rows the same way)
const launchId = (l: LaunchId) => `${l.pid}:${l.startms}`;

// the launches the person dismissed this session. wavesrv never lists a dismissed launch again, but a reading taken
// before it wrote the dismiss can land after the call returns, and must not bring the row back for the moment before
// the next poll. The set only grows by the person's dismisses.
const dismissed = new Set<string>();

let inflight = false;

export async function loadDetached(
    read: () => Promise<CommandListDetachedRtnData> = () => RpcApi.ListDetachedCommand(TabRpcClient)
): Promise<void> {
    if (inflight) {
        return;
    }
    inflight = true;
    try {
        const rtn = await read();
        const launches = (rtn.launches ?? []).filter((l) => !dismissed.has(launchId(l)));
        globalStore.set(detachedReadingAtom, { launches, failed: false });
    } catch {
        globalStore.set(detachedReadingAtom, (prev) => ({ ...prev, failed: true }));
    } finally {
        inflight = false;
    }
}

/** One poll at the Servers chip's slow cadence (machinePollMs), none while the window is hidden. */
export function useDetachedPoll(): void {
    useEffect(() => {
        const poll = () => {
            if (!document.hidden) {
                fireAndForget(() => loadDetached());
            }
        };
        poll();
        const timer = setInterval(poll, machinePollMs(false));
        return () => clearInterval(timer);
    }, []);
}

/** Dismisses a stopped launch: its row goes at once and wavesrv is told, so it does not come back; the id stays in
 *  `dismissed` after the call returns, so a reading that was taken earlier cannot put the row back. A failed call is
 *  logged and the list read again, which puts the row back rather than leave it hidden for a launch still kept. */
export async function dismissDetached(launch: LaunchId): Promise<void> {
    const id = launchId(launch);
    dismissed.add(id);
    globalStore.set(detachedReadingAtom, (prev) => ({
        ...prev,
        launches: prev.launches?.filter((l) => launchId(l) !== id) ?? null,
    }));
    try {
        await RpcApi.DismissDetachedCommand(TabRpcClient, { pid: launch.pid, startms: launch.startms });
    } catch (e) {
        console.warn(`dismissing detached command ${launch.pid} failed`, e);
        dismissed.delete(id);
        await loadDetached();
    }
}

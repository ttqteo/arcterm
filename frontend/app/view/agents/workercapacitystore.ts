// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The worker-capacity reading, shared by the app bar chip and the worker steppers: one poll however many of
// them are mounted, started by the first and stopped by the last.

import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, useAtomValue, type PrimitiveAtom } from "jotai";
import { useEffect } from "react";
import type { WorkerCapacity } from "./workercapacity";

export const POLL_MS = 5_000;

// null until the first reading and after a failed one: a stale "+2" is worse than no chip
export const workerCapacityAtom = atom<WorkerCapacity | null>(null) as PrimitiveAtom<WorkerCapacity | null>;

let failing = false;

export async function loadWorkerCapacity(
    read: () => Promise<WorkerCapacity> = () => RpcApi.GetWorkerCapacityCommand(TabRpcClient)
): Promise<void> {
    try {
        globalStore.set(workerCapacityAtom, await read());
        failing = false;
    } catch (e) {
        globalStore.set(workerCapacityAtom, null);
        // once per failure streak: a wavesrv without the command fails every poll
        if (!failing) {
            console.warn("worker capacity:", e);
        }
        failing = true;
    }
}

/** wavesrv's new CPU figure laid over the last reading. Nothing without one: a CPU alone is no capacity. */
export function takeMachineCpu(pct: number): void {
    const cap = globalStore.get(workerCapacityAtom);
    if (cap != null && cap.cpupct !== pct) {
        globalStore.set(workerCapacityAtom, { ...cap, cpupct: pct });
    }
}

// the CPU changes the moment wavesrv reads it, as a Mac's menu bar does (traybridge.tsx): on the poll alone the two stood
// up to 5 s apart and showed two figures (57% and 32% on 2027-01-02)
function listenMachineCpu(): () => void {
    return waveEventSubscribeSingle({
        eventType: "machinecpu",
        handler: (e) => {
            const pct = (e.data as MachineCpuData)?.pct;
            if (pct != null) {
                takeMachineCpu(pct);
            }
        },
    });
}

// the compact rail's RAM meter (railmeters.tsx): a live gauge, so faster than the chip's poll. The read is cheap: one OS
// memory call, and the CPU wavesrv read last (new every 5 s, pkg/machinestats)
export const FAST_POLL_MS = 2_000;

// each user's interval; the poll runs at the shortest of them
const users: number[] = [];
let timer: ReturnType<typeof setInterval> | null = null;
let timerMs = 0;
let unlisten: (() => void) | null = null;

function retime(load: () => void): void {
    const ms = users.length > 0 ? Math.min(...users) : 0;
    if (ms === timerMs) {
        return;
    }
    if (timer != null) {
        clearInterval(timer);
        timer = null;
    }
    timerMs = ms;
    if (ms > 0) {
        timer = setInterval(load, ms);
    }
}

/** Joins the shared poll at `ms`; the first user starts it (loading at once) and the CPU's events, the returned release
 * leaves it, and the last release stops both. The poll runs at the shortest interval any user asked for. Releasing twice
 * counts once. */
export function acquireCapacityPoll(
    load: () => void = () => void loadWorkerCapacity(),
    ms: number = POLL_MS
): () => void {
    if (users.length === 0) {
        unlisten = listenMachineCpu();
        load();
    }
    users.push(ms);
    retime(load);
    let released = false;
    return () => {
        if (released) {
            return;
        }
        released = true;
        users.splice(users.indexOf(ms), 1);
        retime(load);
        if (users.length === 0) {
            unlisten?.();
            unlisten = null;
        }
    };
}

export function useWorkerCapacity(ms: number = POLL_MS): WorkerCapacity | null {
    useEffect(() => acquireCapacityPoll(undefined, ms), [ms]);
    return useAtomValue(workerCapacityAtom);
}

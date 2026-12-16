// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The heavy-job queue as the cockpit holds it (spec 2026-10-09-heavy-job-queue-design.md): wavesrv's snapshot, whether
// the Jobs popover is open and the control it hangs from. wavesrv publishes a `jobqueue` event on every change, so
// there is no poll; one read at mount covers a queue that was already moving.

import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { addWSReconnectHandler, removeWSReconnectHandler } from "@/app/store/ws";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { consumersOpenAtom } from "@/app/view/agents/consumersstore";
import { machineServersOpenAtom } from "@/app/view/agents/machineserversstore";
import { atom, type PrimitiveAtom } from "jotai";
import { useEffect } from "react";

// null until the first reading
export const jobQueueAtom = atom<JobQueueData | null>(null) as PrimitiveAtom<JobQueueData | null>;
export const jobQueueOpenAtom = atom(false) as PrimitiveAtom<boolean>;
// the control that opened the popover, which it hangs from (panelPlacement); null when code opened it
export const jobQueueOpenerAtom = atom<Element | null>(null) as PrimitiveAtom<Element | null>;
// the jobs the opener stands for, drawn selected in the popover: a tree row's tag names its own (an agent's one, a run's
// several); the app bar's chip names none
export const jobQueueFocusAtom = atom<readonly string[]>([]) as PrimitiveAtom<readonly string[]>;

/** The chip's or a tag's click: opens the popover from it, its jobs (`focus`) selected, or closes it when it is open. It
 * closes the Consumers and Servers popovers, so only one of them is open. */
export function toggleJobQueue(opener: Element | null = null, focus: readonly string[] = []): void {
    if (globalStore.get(jobQueueOpenAtom)) {
        globalStore.set(machineServersOpenAtom, false);
        globalStore.set(consumersOpenAtom, null);
        globalStore.set(jobQueueOpenAtom, false);
        return;
    }
    openJobQueue(opener, focus);
}

/** Opens the popover from `opener`, or keeps it open and moves it there: a palette command opens and never closes. It
 * closes the Consumers and Servers popovers, so only one of them is open. */
export function openJobQueue(opener: Element | null = null, focus: readonly string[] = []): void {
    globalStore.set(machineServersOpenAtom, false);
    globalStore.set(consumersOpenAtom, null);
    globalStore.set(jobQueueOpenerAtom, opener);
    globalStore.set(jobQueueFocusAtom, focus);
    globalStore.set(jobQueueOpenAtom, true);
}

/** Feeds jobQueueAtom: one read, then every `jobqueue` event, and a read again each time the websocket reconnects, since
 * an event published while it was down is never heard. The event is subscribed first, and a read that lands after an
 * event is dropped, so a slow read never puts back a queue the event already moved on from. Returns the stop. */
export function startJobQueueFeed(): () => void {
    let live = true;
    let events = 0; // events heard so far: a read applies only if none came while it was out
    const unsub = waveEventSubscribeSingle({
        eventType: "jobqueue",
        handler: (e) => {
            events++;
            globalStore.set(jobQueueAtom, e.data as JobQueueData);
        },
    });
    const read = () => {
        const at = events;
        RpcApi.GetJobQueueCommand(TabRpcClient)
            .then((data) => {
                if (live && events === at) {
                    globalStore.set(jobQueueAtom, data);
                }
            })
            .catch(() => {});
    };
    read();
    addWSReconnectHandler(read);
    return () => {
        live = false;
        unsub();
        removeWSReconnectHandler(read);
    };
}

export function useJobQueueFeed(): void {
    useEffect(() => startJobQueueFeed(), []);
}

declare global {
    interface Window {
        // DEV: the CDP scenario sets a snapshot the queue cannot make in seconds, such as a job queued over 5 minutes ago
        __jobQueueInject?: (data: JobQueueData) => void;
    }
}

if (import.meta.env.DEV && typeof window !== "undefined") {
    window.__jobQueueInject = (data) => globalStore.set(jobQueueAtom, data);
}

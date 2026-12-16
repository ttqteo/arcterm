// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How the Servers popover opens. Not in machineserversstore.ts: consumersstore.ts and jobqueuestore.ts import that file
// to close this popover, so closing them from there would be an import cycle.

import { jobQueueOpenAtom } from "@/app/cockpit/jobqueuestore";
import { globalStore } from "@/app/store/jotaiStore";
import { consumersOpenAtom } from "./consumersstore";
import { machineServersOpenAtom, machineServersOpenerAtom } from "./machineserversstore";

/** An opener's click: opens the popover from it, or closes it when it is open, whichever opener opened it. It closes
 * the Consumers panel and the Jobs popover, so only one of them is open. */
export function toggleMachineServers(opener: Element | null = null): void {
    if (globalStore.get(machineServersOpenAtom)) {
        globalStore.set(consumersOpenAtom, null);
        globalStore.set(jobQueueOpenAtom, false);
        globalStore.set(machineServersOpenAtom, false);
        return;
    }
    openMachineServers(opener);
}

/** Opens the popover hanging from `opener`, or keeps it open and moves it there: a palette command opens and never
 * closes. It closes the Consumers panel and the Jobs popover, so only one of them is open. */
export function openMachineServers(opener: Element | null = null): void {
    globalStore.set(consumersOpenAtom, null);
    globalStore.set(jobQueueOpenAtom, false);
    globalStore.set(machineServersOpenerAtom, opener);
    globalStore.set(machineServersOpenAtom, true);
}

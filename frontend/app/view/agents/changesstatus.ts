// frontend/app/view/agents/changesstatus.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// What the Diff surface knows about a file list it is showing. A commit's change list used to be null
// for "not read yet" and also for "the read failed", so a failed read showed skeleton rows and
// `0 FILES +0 −0` for good. Both commit readers (githistorystore, comparestore) now keep this next to
// the list, so null changes never has to mean anything.

export type ChangesStatus = "loading" | "failed" | "ready";

// The DEV fault hook (window.__commitChangesFault) is read at the top of a commit's change read, by
// the history store, the compare store and the rail's commits store (railcommitsstore.ts) alike: "error" fails that
// one read, "hang" never answers it, and either clears itself. It lets the CDP scenario show the loading and failed
// states of the list.
export const devCommitFault = (): Promise<void> => devFault("__commitChangesFault");

// the same hook for the Branch view's line counts (railbranchcounts.ts), apart so neither takes the other's fault. It
// stays until cleared: a switch of agents reads the counts twice, from the remembered list and from the fresh one
export const devCountsFault = (): Promise<void> => devFault("__branchCountsFault");

async function devFault(hook: "__commitChangesFault" | "__branchCountsFault"): Promise<void> {
    if (!import.meta.env.DEV || typeof window === "undefined") {
        return;
    }
    const fault = window[hook];
    if (fault == null) {
        return;
    }
    if (hook === "__commitChangesFault") {
        window[hook] = undefined;
    }
    if (fault === "hang") {
        await new Promise<never>(() => {});
    }
    throw new Error(`injected by ${hook}`);
}

declare global {
    interface Window {
        // DEV: "hang" holds the next commit change read forever, "error" fails it; cleared after one read
        __commitChangesFault?: "hang" | "error";
        // DEV: the same for every read of the Branch view's line counts, until cleared
        __branchCountsFault?: "hang" | "error";
    }
}

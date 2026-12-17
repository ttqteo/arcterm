// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The line counts of the rail's Branch view, read beside its file list: on a branch off an old base git lists the files
// in 0.3 s and counts their lines in 4 s, or 9 s and most of a minute from a cold disk. The list shows meanwhile, and says it is
// counting. One branch's counts are kept, the shown one's: a large branch's are over 1 MB, and the server keeps its own.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import { devCountsFault } from "./changesstatus";

// above the server's own two minutes, so a slow count fails with git's message
const COUNTS_RPC_TIMEOUT_MS = 130_000;

export type BranchCounts =
    | { key: string; status: "reading" }
    | { key: string; status: "ready"; numstat: string }
    | { key: string; status: "failed"; message: string };

export type Uncounted = { kind: "reading" } | { kind: "failed"; message: string };

export const branchCountsAtom = atom<BranchCounts | null>(null) as PrimitiveAtom<BranchCounts | null>;

export const branchCountsKey = (cwd: string, ref: string): string => `${cwd}|${ref}`;

// why a branch's list has no counts to draw; undefined once they are in. None asked for yet is about to be read
export function uncountedOf(counts: BranchCounts | null): Uncounted | undefined {
    if (counts?.status === "ready") {
        return undefined;
    }
    return counts?.status === "failed" ? { kind: "failed", message: counts.message } : { kind: "reading" };
}

// a newer read supersedes one still in flight
let seq = 0;

// A read of the branch already counted keeps its counts on screen until the new ones land
export async function loadBranchCounts(cwd: string, ref: string): Promise<void> {
    const key = branchCountsKey(cwd, ref);
    const n = ++seq;
    const cur = globalStore.get(branchCountsAtom);
    if (cur?.key !== key || cur.status === "failed") {
        globalStore.set(branchCountsAtom, { key, status: "reading" });
    }
    try {
        await devCountsFault();
        const r = await RpcApi.GitBranchCountsCommand(TabRpcClient, { cwd, ref }, { timeout: COUNTS_RPC_TIMEOUT_MS });
        if (seq === n) {
            globalStore.set(branchCountsAtom, { key, status: "ready", numstat: r.numstat });
        }
    } catch (e) {
        if (seq === n) {
            const message = (e instanceof Error ? e.message : String(e ?? "")) || "The read failed with no message.";
            globalStore.set(branchCountsAtom, { key, status: "failed", message });
        }
    }
}

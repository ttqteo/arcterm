// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Sending a dag action and showing that it is on its way. The engine can refuse one, so nothing is drawn as done at the
// press: the button that was pressed says "Retrying…" and the task's others wait, on every view that shows the task,
// until the engine answers.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";

// A task action waits on the dag lock, which a tick holds for as long as its git calls take: 36 s seen in a normal day
// (2026-12-15), minutes once (pkg/orchestrate/mergetask.go). With no timeout of its own a call gave up after 30 s and
// read as failed while the engine still carried the action out (ActForCaller), and an action that runs on the caller's
// clock (takeover, cancel) failed after 5 s.
export const DAG_ACTION_TIMEOUT_MS = 5 * 60_000;

export function sendDagAction(data: CommandDagActionData): Promise<void> {
    return RpcApi.DagActionCommand(TabRpcClient, data, { timeout: DAG_ACTION_TIMEOUT_MS });
}

// run and task -> the action on its way; the task is "" for an action on the run itself (relaunch-lead)
export const dagPendingAtom = atom<Record<string, string>>({}) as PrimitiveAtom<Record<string, string>>;

export function dagPendingKey(runId: string, taskId: string): string {
    return `${runId}:${taskId}`;
}

// Runs `send` with the task marked as busy with `action`. A press while one is on its way is dropped, and answers false:
// the button is drawn disabled, but a number key or a second view can still ask.
export async function whileDagPending(
    runId: string,
    taskId: string,
    action: string,
    send: () => Promise<unknown>
): Promise<boolean> {
    const key = dagPendingKey(runId, taskId);
    if (globalStore.get(dagPendingAtom)[key] != null) {
        return false;
    }
    globalStore.set(dagPendingAtom, (prev) => ({ ...prev, [key]: action }));
    try {
        await send();
        return true;
    } finally {
        globalStore.set(dagPendingAtom, ({ [key]: _, ...rest }) => rest);
    }
}

const PENDING_LABEL: Record<string, string> = {
    retry: "Retrying…",
    skip: "Skipping…",
    escalate: "Re-queuing…",
    approve: "Approving…",
    sendback: "Sending back…",
    merge: "Merging…",
    resolve: "Continuing…",
    takeover: "Taking over…",
    "relaunch-lead": "Relaunching…",
};

// what a button reads: its own label, or that its action is on its way
export function dagButtonLabel(action: string, label: string, pending: string | undefined): string {
    return pending === action ? (PENDING_LABEL[action] ?? "Working…") : label;
}

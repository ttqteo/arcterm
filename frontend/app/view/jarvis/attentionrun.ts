// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How a waiting item's in-place button runs (the button attentionact.ts chose): Approve and Retry act on the
// exact task the server named, Accept, Land again and Land anyway on the run, Start now and Remove on a blocked
// queue entry, Next week on the session ideas' line, Acknowledge on an orphaned worker's tab, Keep going, Stop, Resume
// and Acknowledge on an initiative's conductor.
// The Brief's Waiting list and the Cockpit's Needs-you strip both call this, so the two cannot drift apart; each
// brings its own feedback, because the Brief answers in its undo bar and the Cockpit has none. The creature's peek
// has its own runner (petactrun.ts), which keeps its failures on the act that caused them.

import { resumeCleanSlate } from "@/app/cockpit/cleanslateactions";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { loadAttention } from "@/app/view/agents/attentionstore";
import { fireAndForget } from "@/util/util";
import {
    conductorActionOf,
    initiativeOidOf,
    orphanTabOf,
    type AttentionAct,
    type AttentionActInput,
} from "./attentionact";
import { loadBriefingAsync } from "./briefingstore";
import { confirmForceLand, landAgain } from "./landrun";

// Start now runs the whole start (worktree, Setup) before it answers: the budget the run launcher gives a create
export const START_NOW_TIMEOUT_MS = 180_000;

// what a run reads off an item: the ids the call needs, and the two words its confirmation names the item by
export interface AttentionRunRow extends AttentionActInput {
    source: string;
    title: string;
}

export interface AttentionFeedback {
    done(text: string): void;
    fail(text: string): void;
}

/** Pure: the confirmation an act reports once it has gone through. */
export function attentionDoneText(
    kind: AttentionAct["kind"],
    row: Pick<AttentionRunRow, "taskId" | "source" | "title">
): string {
    const what = row.source || row.title;
    switch (kind) {
        case "approve-dag":
            return `Approved ${row.taskId} · ${what}`;
        case "retry-dag":
            return `Retrying ${row.taskId}`;
        case "ack-run":
            return `Accepted · ${what}`;
        case "ack-orphan":
            return `Acknowledged · ${what}`;
        case "land-run":
        case "force-land":
            return `Landed · ${what}`;
        case "start-queued":
            return `Started · ${what}`;
        case "remove-queued":
            return `Removed · ${what}`;
        case "snooze-ideas":
            return "Ideas put off for a week";
        case "conductor-keep-going":
            return `Keeping going · ${what}`;
        case "conductor-resume":
            return `Resumed · ${what}`;
        case "conductor-ack":
            return `Acknowledged · ${what}`;
        case "conductor-stop":
            return `Stopping · ${what}`;
        default:
            return "";
    }
}

// returns the confirmation to say instead of attentionDoneText, for an act that went through but did not finish
async function call(act: AttentionAct, row: AttentionRunRow): Promise<string | void> {
    switch (act.kind) {
        case "approve-dag":
        case "retry-dag":
            await RpcApi.DagActionCommand(TabRpcClient, {
                channelid: row.channelId,
                runid: row.runId!,
                taskid: row.taskId,
                action: act.kind === "approve-dag" ? "approve" : "retry",
            });
            return;
        case "ack-run":
            await RpcApi.AckRunCommand(TabRpcClient, { channelid: row.channelId, runid: row.runId! });
            return;
        case "ack-orphan": {
            // the item's oref names the worker's tab ("tab:<id>"); attentionAct offers this only when it does
            const tab = orphanTabOf(row.oref);
            if (tab === "") {
                throw new Error("This item names no worker tab to acknowledge");
            }
            await RpcApi.AgentsAckOrphanCommand(TabRpcClient, { tab });
            return;
        }
        case "land-run":
        case "force-land": {
            // a held answer is not an rpc error, so it throws here and the feedback reads the reason rather than "Landed"
            const outcome = await landAgain(row.channelId, row.runId!, act.kind === "force-land");
            if (outcome.failed) {
                throw new Error(outcome.text);
            }
            // in line, or with a resolver: it goes through but has not landed, so the feedback must not say it did
            return outcome.pending ? outcome.text : undefined;
        }
        case "start-queued":
            // a refusal (another queued run is starting, or this start failed) is thrown to the feedback as the
            // server worded it; the server blocks the entry itself when its own start fails, never for a refusal
            await RpcApi.RunQueueStartNowCommand(TabRpcClient, { id: row.queueId! }, { timeout: START_NOW_TIMEOUT_MS });
            return;
        case "remove-queued":
            await RpcApi.RunQueueRemoveCommand(TabRpcClient, { id: row.queueId! });
            return;
        case "resume-cleanslate": {
            // what could not come back keeps the Clean Slate in force, and its row: the feedback says why, as a failure
            const said = await resumeCleanSlate();
            if (!said.ok) {
                throw new Error(said.text);
            }
            return said.text;
        }
        case "snooze-ideas":
            // a refusal is thrown to the feedback as the server worded it, like the acts above: the line stays
            await RpcApi.SessionIdeasMarkCommand(TabRpcClient, { op: "snooze" });
            return;
        case "conductor-keep-going":
        case "conductor-resume":
        case "conductor-ack":
        case "conductor-stop": {
            // the item's oref names the initiative ("effort:<oid>"); attentionAct offers these only when it does. The
            // server's refusal (an EC-… string saying why) is thrown to the feedback as it was worded
            const effortoid = initiativeOidOf(row.oref);
            const action = conductorActionOf(act.kind);
            if (effortoid === "" || action == null) {
                throw new Error("This item names no initiative to act on");
            }
            await RpcApi.EffortConductorActCommand(TabRpcClient, { effortoid, action });
            // the initiative row's word (check-in, paused, done) is read from the briefing's snapshot, which nothing else
            // reloads on a change made here
            void loadBriefingAsync();
            return;
        }
        default:
            return;
    }
}

/** Stopping a conductor has it finish for good (it starts nothing new and writes its report), so it asks first, as
 *  Remove from queue does. Shared with the creature's peek (petactrun.ts). */
export function confirmStopConductor(what: string, onConfirm: () => void): void {
    modalsModel.pushModal("ConfirmModal", {
        title: "Stop the conductor",
        message: `Stop ${what}? The conductor starts nothing new, lets live work finish, and writes its report.`,
        confirmLabel: "Stop",
        destructive: true,
        onConfirm,
    });
}

// Removing a queued start drops the plan the session handed over, so it asks first, as closing a run does.
function confirmRemoveQueued(what: string, onConfirm: () => void): void {
    modalsModel.pushModal("ConfirmModal", {
        title: "Remove from queue",
        message: `Remove "${what}" from the run queue? It will not start, and any entry waiting on it is blocked.`,
        confirmLabel: "Remove",
        destructive: true,
        onConfirm,
    });
}

// Runs the item's button. true: it went through, and the attention list is reloaded so the item leaves now rather
// than on the next poll. false: it failed (the feedback says why), or the act only opens, starts an agent or picks a
// folder, which needs the cockpit and is the caller's to do, or it waits on a confirm (Remove, Land anyway) and runs, with the same feedback,
// when the person confirms.
export async function runAttentionAct(
    act: AttentionAct,
    row: AttentionRunRow,
    feedback: AttentionFeedback
): Promise<boolean> {
    // Process and the folder picker (the bug-reports row, bugreportprocess.ts) start an agent or open a dialog: callers run them
    if (act.kind === "open" || act.kind === "work-on" || act.kind === "process-reports" || act.kind === "pick-repo") {
        return false;
    }
    if (act.kind === "remove-queued") {
        confirmRemoveQueued(row.source || row.title, () => fireAndForget(() => settleAct(act, row, feedback)));
        return false;
    }
    if (act.kind === "force-land") {
        confirmForceLand(row.source || row.title, () => fireAndForget(() => settleAct(act, row, feedback)));
        return false;
    }
    if (act.kind === "conductor-stop") {
        confirmStopConductor(row.source || row.title, () => fireAndForget(() => settleAct(act, row, feedback)));
        return false;
    }
    return settleAct(act, row, feedback);
}

async function settleAct(act: AttentionAct, row: AttentionRunRow, feedback: AttentionFeedback): Promise<boolean> {
    let said: string | void;
    try {
        said = await call(act, row);
    } catch (e) {
        feedback.fail(e instanceof Error ? e.message : String(e));
        return false;
    }
    // landAgain reloads it itself, a held answer included
    if (act.kind !== "land-run" && act.kind !== "force-land") {
        await loadAttention();
    }
    feedback.done(said || attentionDoneText(act.kind, row));
    return true;
}

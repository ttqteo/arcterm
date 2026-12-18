// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How a waiting item's in-place button runs (the button attentionact.ts chose): Approve and Retry act on the
// exact task the server named, Accept, Land again and Land anyway on the run, Start now and Remove on a blocked
// queue entry, Next week on the session ideas' line, Acknowledge on an orphaned worker's tab, Keep going, Stop, Resume
// and Acknowledge on an initiative's conductor, and Merge on an initiative that finished on its own branch.
// The Brief's Waiting list and the Cockpit's Needs-you strip both call this, so the two cannot drift apart; each
// brings its own feedback, because the Brief answers in its undo bar and the Cockpit has none. The creature's peek
// has its own runner (petactrun.ts), which keeps its failures on the act that caused them.

import { resumeCleanSlate } from "@/app/cockpit/cleanslateactions";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { loadAttention } from "@/app/view/agents/attentionstore";
import { loadConductorSummaries } from "@/app/view/agents/conductorsummarystore";
import { fireAndForget } from "@/util/util";
import { dagButtonLabel, dagPendingKey, sendDagAction, whileDagPending } from "../orchestrate/dagsend";
import {
    conductorActionOf,
    initiativeOidOf,
    orphanTabOf,
    type AttentionAct,
    type AttentionActInput,
} from "./attentionact";
import { loadBriefingAsync } from "./briefingstore";
import { mergeConfirm, stopConfirm } from "./conductorband";
import { confirmForceLand, landAgain } from "./landrun";

// Start now runs the whole start (worktree, Setup) before it answers: the budget the run launcher gives a create
export const START_NOW_TIMEOUT_MS = 180_000;

// The Merge is Arc's own land: it re-runs Check and Verify on the merged result before it answers, so it takes the land's
// whole budget (orchestrate.LandTimeout, 20 minutes each for Check and Verify and 5 for the merge, plus the 10 s of slack
// landrun.ts LAND_RPC_TIMEOUT_MS adds). The server runs the land to its end whatever the caller waits, so a shorter one
// would only report a merge that is still running as an error. Shared by the Waiting list, the Needs-you strip, the
// creature's peek (petactrun.ts) and the band (conductorbandview.tsx).
export const MERGE_RPC_TIMEOUT_MS = 45 * 60_000 + 10_000;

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
        case "conductor-merge":
            return `Merged · ${what}`;
        default:
            return "";
    }
}

/** Pure: what a Merge answer says when it did not land, else null. A held Merge is not an rpc error (the server answers
 *  with the reason, and keeps it on the record for the item and the band), so it is read here as a failure, or the button
 *  would report success on a branch that is still not merged. */
export function mergeHeldText(rtn: { state?: string; reason?: string } | null | undefined): string | null {
    return rtn?.state === "landed" ? null : `Merge held: ${rtn?.reason || "the server gave no reason"}`;
}

/** The Merge of an initiative that finished on its own branch (EffortMergeCommand), with the land's whole budget. Resolves
 *  with null once it landed, and with the held text (mergeHeldText) when the server held it; a refusal (an EC-… string
 *  saying why) is thrown as it was worded. The Waiting list, the strip, the peek and the band all call this one. */
export async function mergeInitiative(effortoid: string): Promise<string | null> {
    const rtn = await RpcApi.EffortMergeCommand(TabRpcClient, { effortoid }, { timeout: MERGE_RPC_TIMEOUT_MS });
    return mergeHeldText(rtn);
}

const DAG_VERB: Partial<Record<AttentionAct["kind"], string>> = { "approve-dag": "approve", "retry-dag": "retry" };

/** Pure: what a row's button reads while the engine has not answered an action on its task (dagsend.ts): "Retrying…" on the
 *  one pressed, whichever view pressed it, and `waiting` on any that act on that task. */
export function attentionActFace(
    act: { kind: string; label: string },
    row: { runId?: string | null; taskId?: string },
    pending: Record<string, string>
): { label: string; waiting: boolean } {
    const verb = DAG_VERB[act.kind as AttentionAct["kind"]];
    const on = verb != null ? pending[dagPendingKey(row.runId ?? "", row.taskId ?? "")] : undefined;
    return { label: verb != null ? dagButtonLabel(verb, act.label, on) : act.label, waiting: on != null };
}

// returns the confirmation to say instead of attentionDoneText, for an act that went through but did not finish
async function call(act: AttentionAct, row: AttentionRunRow): Promise<string | void> {
    switch (act.kind) {
        case "approve-dag":
        case "retry-dag": {
            const action = DAG_VERB[act.kind]!;
            const data = { channelid: row.channelId, runid: row.runId!, taskid: row.taskId, action };
            const sent = await whileDagPending(row.runId!, row.taskId, action, () => sendDagAction(data));
            return sent ? undefined : `${row.taskId} is already on its way`;
        }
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
            // a held answer is not an rpc error, so it throws here and the feedback reads the reason rather than "Landed".
            // A Land anyway on a hold made by unsaved edits carries the files the row names (the confirm named them too)
            const force = act.kind === "force-land";
            const outcome = await landAgain(row.channelId, row.runId!, force, force ? row.overlap : undefined);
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
            // reloads on a change made here; the Agent tree's conductor row reads the summaries store, which an idle
            // conductor's own turns do not move either
            void loadBriefingAsync();
            void loadConductorSummaries();
            return;
        }
        case "conductor-merge": {
            const effortoid = initiativeOidOf(row.oref);
            if (effortoid === "") {
                throw new Error("This item names no initiative to merge");
            }
            const held = await mergeInitiative(effortoid);
            // the row's word (review, then done) and the band's Merge are read from the briefing's snapshot, and the Agent
            // tree's conductor row (its mark and count) from the summaries store
            void loadBriefingAsync();
            void loadConductorSummaries();
            if (held != null) {
                // the server kept the hold on the record: the item's why says it once the list is read again
                await loadAttention();
                throw new Error(held);
            }
            return;
        }
        default:
            return;
    }
}

/** Stopping a conductor has it finish for good (it starts nothing new and writes its report), so it asks first, as
 *  Remove from queue does. Shared with the creature's peek (petactrun.ts). */
export function confirmStopConductor(what: string, onConfirm: () => void): void {
    modalsModel.pushModal("ConfirmModal", { ...stopConfirm(what), destructive: true, onConfirm });
}

/** Merging lands the initiative's whole branch in the project's checkout, so it asks first. `base` names the branch it lands
 *  in where the caller knows it. Shared with the creature's peek (petactrun.ts). */
export function confirmMerge(what: string, onConfirm: () => void, base?: string): void {
    modalsModel.pushModal("ConfirmModal", { ...mergeConfirm(what, base), onConfirm });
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
// folder, which needs the cockpit and is the caller's to do, or it waits on a confirm (Remove, Land anyway, Stop, Merge)
// and runs, with the same feedback, when the person confirms.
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
        confirmForceLand(row.source || row.title, row.overlap, () =>
            fireAndForget(() => settleAct(act, row, feedback))
        );
        return false;
    }
    if (act.kind === "conductor-stop") {
        confirmStopConductor(row.source || row.title, () => fireAndForget(() => settleAct(act, row, feedback)));
        return false;
    }
    if (act.kind === "conductor-merge") {
        confirmMerge(row.source || row.title, () => fireAndForget(() => settleAct(act, row, feedback)));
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

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How an act runs. The impure half of the pair whose pure half is petacts.ts: that module decides what is
// offered, this one is the only place an act touches the network or a surface.
//
// Every failure lands on the act that caused it (design §9). Never a toast: a silently-failed button is
// worse than no button, because it also spends the attention the panel exists to earn.

import { resumeCleanSlate } from "@/app/cockpit/cleanslateactions";
import { isPeekGesture } from "@/app/cockpit/ctrlheld";
import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { agentAnswer, markAskSent, noteAnswerAccepted } from "@/app/view/agents/askanswer";
import { loadAttention } from "@/app/view/agents/attentionstore";
import { loadConductorSummaries } from "@/app/view/agents/conductorsummarystore";
import { fireAndForget } from "@/util/util";
import { sendDagAction } from "../orchestrate/dagsend";
import { confirmMerge, confirmStopConductor, mergeInitiative, START_NOW_TIMEOUT_MS } from "./attentionrun";
import { loadBriefingAsync } from "./briefingstore";
import { workOnDueChunk } from "./initiativeworkaction";
import { confirmForceLand, landAgain } from "./landrun";
import { isPeekableAddress, openAddress, openOrPeekAddress, type OpenGesture } from "./openref";
import { closePeek } from "./peekstore";
import type { PetAct } from "./petacts";
import { petErrandAtom, setActState } from "./petstore";
import { landOn } from "./returnsurface";

// The same budget the Channels surface gives a consult (CONSULT_RPC_TIMEOUT_MS in channelactions.ts): the
// backend's consultTimeout is 120s and the rpc layer's 5s default would kill the stream long before a reply
// lands. Duplicated rather than imported so the errand does not pull the whole channel-actions module in.
const ERRAND_TIMEOUT_MS = 130_000;

function errText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

// An escort closes the peek only once the landing succeeds: an overlay anchored to the creature, left open over
// a surface it just navigated away from, is stranded — but a landing that cannot open leaves the user where
// they were, and its failure is set on the act, which only an open peek shows. A Ctrl+click peeks instead, into
// this same popup, so the popup stays and a failed load is the peek's own toast. A target that cannot peek (a
// canvas) opens under Ctrl too, so it takes the escort's path and closes the popup.
async function escort(
    model: AgentsViewModel,
    act: Extract<PetAct, { verb: "open" }>,
    gesture?: OpenGesture
): Promise<void> {
    const target = act.target;
    if (gesturePeeks(act, gesture)) {
        await openOrPeekAddress(model, target.ref, gesture, { anchor: target.anchor });
        return;
    }
    const result = await openAddress(model, target.ref, { anchor: target.anchor }, (r) => {
        if ("reason" in r) {
            setActState(act.id, { status: "error", text: r.message });
        }
    });
    if (result.ok) {
        closePeek();
    }
}

// An ack, an approve and a retry settle their row in place, so the peek stays open; the reload drops the row
// now instead of on the next 10s poll. The calls are the Brief queue's own (attentionrun.ts).
async function settle(act: PetAct, call: () => Promise<unknown>): Promise<void> {
    setActState(act.id, { status: "running" });
    try {
        await call();
        setActState(act.id, { status: "done" });
        await loadAttention();
    } catch (e) {
        setActState(act.id, { status: "error", text: errText(e) });
    }
}

function settleInPlace(act: PetAct): Promise<void> | null {
    switch (act.verb) {
        case "ack":
            // land: a held land's Dismiss, which drops the item and leaves the branch
            return settle(act, () =>
                RpcApi.AckRunCommand(TabRpcClient, { channelid: act.channelId, runid: act.runId, land: act.land })
            );
        case "start-queued":
            // the error lands on the button: a refusal while another queued run is starting reads as such, and the
            // entry stays as it was. The call answers once the run has started, which takes a worktree and Setup.
            return settle(act, () =>
                RpcApi.RunQueueStartNowCommand(TabRpcClient, { id: act.queueId }, { timeout: START_NOW_TIMEOUT_MS })
            );
        case "ack-orphan":
            // the item leaves with the reload, and a refusal lands on the button
            return settle(act, () => RpcApi.AgentsAckOrphanCommand(TabRpcClient, { tab: act.tab }));
        case "snooze-ideas":
            // Next week: the line leaves with the reload, and a refusal lands on the button
            return settle(act, () => RpcApi.SessionIdeasMarkCommand(TabRpcClient, { op: "snooze" }));
        case "conductor": {
            const call = () =>
                settle(act, async () => {
                    await RpcApi.EffortConductorActCommand(TabRpcClient, {
                        effortoid: act.effortOid,
                        action: act.action,
                    });
                    // the initiative row's word is read from the briefing's snapshot, which nothing else reloads on this;
                    // the Agent tree's conductor row reads the summaries store, which an idle conductor's turns do not move
                    void loadBriefingAsync();
                    void loadConductorSummaries();
                });
            // Stop has the conductor finish for good, so it asks first and runs on the confirm; the rest settle at once
            if (act.action === "stop") {
                confirmStopConductor(act.what, () => fireAndForget(call));
                return Promise.resolve();
            }
            return call();
        }
        case "merge": {
            // the Merge lands the whole branch, so it asks first and runs on the confirm. A held answer is not an rpc error:
            // it lands on the button as the reason, and the list is read again so the item says it too (the server kept it
            // on the record)
            const call = () =>
                settle(act, async () => {
                    const held = await mergeInitiative(act.effortOid);
                    // the initiative row's word is read from the briefing's snapshot, which nothing else reloads on this;
                    // the Agent tree's conductor row (its mark and count) reads the summaries store
                    void loadBriefingAsync();
                    void loadConductorSummaries();
                    if (held != null) {
                        await loadAttention();
                        throw new Error(held);
                    }
                });
            confirmMerge(act.what, () => fireAndForget(call));
            return Promise.resolve();
        }
        case "resume-cleanslate":
            // what could not come back keeps the Clean Slate, and its line: the reason lands on the button
            return settle(act, async () => {
                const said = await resumeCleanSlate();
                if (!said.ok) {
                    throw new Error(said.text);
                }
            });
        case "approve-task":
        case "retry-task":
            return settle(act, () =>
                sendDagAction({
                    channelid: act.channelId,
                    runid: act.runId,
                    taskid: act.taskId,
                    action: act.verb === "approve-task" ? "approve" : "retry",
                })
            );
        default:
            return null;
    }
}

// A land retry settles its row in place too. A held answer is the act's error, carrying the reason, so the row
// says why it is still there instead of quietly staying. Land anyway asks first and runs on the confirm; on a hold made by
// unsaved edits the confirm names the act's carry files, and the land sends the same list.
async function land(act: Extract<PetAct, { verb: "land" }>): Promise<void> {
    if (act.force) {
        confirmForceLand(act.what ?? "", act.carry, () => fireAndForget(() => settleLand(act)));
        return;
    }
    await settleLand(act);
}

async function settleLand(act: Extract<PetAct, { verb: "land" }>): Promise<void> {
    setActState(act.id, { status: "running" });
    try {
        const outcome = await landAgain(act.channelId, act.runId, act.force === true, act.carry);
        setActState(act.id, { status: outcome.failed ? "error" : "done", text: outcome.text });
    } catch (e) {
        setActState(act.id, { status: "error", text: errText(e) });
    }
}

// An option answers its question in place, through the Cockpit's own answer (askanswer.ts), but awaited: the
// Cockpit fires and forgets, and here a failed send must land on the button. The ask is marked sent only once the
// send succeeds, so a failure leaves every other answer bar free to answer it.
async function answer(model: AgentsViewModel, act: Extract<PetAct, { verb: "answer" }>): Promise<void> {
    const ans = agentAnswer(model, act.agentId, { 0: new Set([act.option]) }, {});
    if (ans == null) {
        setActState(act.id, { status: "error", text: "Already answered, or the question has changed" });
        return;
    }
    await settle(act, async () => {
        await RpcApi.AnswerAgentCommand(TabRpcClient, { oref: ans.oref, answers: ans.answers });
        markAskSent(model, ans.askKey);
        noteAnswerAccepted(ans);
    });
}

export async function runAct(model: AgentsViewModel, act: PetAct, gesture?: OpenGesture): Promise<void> {
    if (act.verb === "answer") {
        await answer(model, act);
        return;
    }
    const inPlace = settleInPlace(act);
    if (inPlace != null) {
        await inPlace;
        return;
    }
    if (act.verb === "land") {
        await land(act);
        return;
    }
    if (act.verb === "work-on") {
        closePeek();
        await workOnDueChunk(model, act.effortORef, act.chunk);
        return;
    }
    // the waiting bug reports' row lives in the Brief's Waiting list: land there, as any other jump does, so back returns
    if (act.verb === "open-brief") {
        closePeek();
        landOn(model.surfaceAtom, "jarvis");
        return;
    }
    if (act.verb === "open") {
        await escort(model, act, gesture);
    }
}

// only an escort leaves the peek, and not when the peek key (ctrlheld.ts) turns it into a peek; the caller drops
// focus-return for it and nothing else
export function actNavigates(act: PetAct, gesture?: { ctrlKey: boolean; metaKey?: boolean }): boolean {
    return (act.verb === "open" && !gesturePeeks(act, gesture)) || act.verb === "work-on" || act.verb === "open-brief";
}

// the peek key peeks only a target the popup can show; a canvas opens on its own surface either way
function gesturePeeks(
    act: Extract<PetAct, { verb: "open" }>,
    gesture?: { ctrlKey: boolean; metaKey?: boolean }
): boolean {
    return isPeekGesture(gesture) && isPeekableAddress(act.target.ref, { anchor: act.target.anchor });
}

// The post-and-stream half of an errand, for any caller that places the outcome itself (sendErrand here, the routed
// Ask in jarvisroutestore.ts). `shownPrompt` is what the channel keeps as the person's message; `consultPrompt` is what
// the runtime is asked, which is the same for a plain errand and a longer routing prompt for the routed one. `onText`
// gets the whole reply so far on every chunk; the reply is returned, and a failure is thrown, not placed.
export async function streamConsult(
    channelId: string,
    runtime: string,
    shownPrompt: string,
    consultPrompt: string,
    onText: (acc: string) => void
): Promise<string> {
    const consultId = crypto.randomUUID();
    await RpcApi.PostChannelMessageCommand(TabRpcClient, {
        channelid: channelId,
        kind: "consult",
        author: "you",
        text: shownPrompt,
        reforef: `consult:${consultId}`,
    });
    const gen = RpcApi.ConsultCommand(
        TabRpcClient,
        { channelid: channelId, runtime, prompt: consultPrompt, consultid: consultId },
        { timeout: ERRAND_TIMEOUT_MS }
    );
    let acc = "";
    for await (const chunk of gen) {
        acc += chunk?.text ?? "";
        onText(acc);
    }
    return acc;
}

// The errand reuses the Channels surface's consult path exactly (channelactions.ts): post the question as a
// channel message, then stream the runtime's reply. Two consequences that make it the right seam — the
// question and its answer persist as channel messages, so closing the panel loses nothing; and it is not
// tier-gated, because the identical gesture is ungated on that surface and a panel stricter than the
// surface it mirrors would be incoherent.
//
// It needs a channel because CommandConsultData does, and a creature in window chrome has none of its own —
// the same per-channel hole the pet design named. The caller supplies the active channel.
export async function sendErrand(channelId: string, runtime: string, prompt: string): Promise<void> {
    globalStore.set(petErrandAtom, { prompt, runtime, text: "", status: "streaming" });
    let acc = "";
    try {
        await streamConsult(channelId, runtime, prompt, prompt, (text) => {
            acc = text;
            globalStore.set(petErrandAtom, { prompt, runtime, text, status: "streaming" });
        });
        globalStore.set(petErrandAtom, { prompt, runtime, text: acc, status: "done" });
    } catch (e) {
        // the backend still posts a consult-reply carrying the error, so the channel keeps the full record
        globalStore.set(petErrandAtom, { prompt, runtime, text: acc || errText(e), status: "error" });
    }
}

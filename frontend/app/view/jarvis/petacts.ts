// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the creature offers to DO about each thing it reports. Pure — no atoms, no rpc, no pixels — for the
// same reason petcondition.ts is (design §3): this module decides WHAT is offered, and passing thunks in
// here would drag the rpc client into the one layer whose whole value is being assertable without one.
//
// The law it implements (design §2): nothing appears on the creature unless it carries the thing that
// resolves it. A row with genuinely nothing to do returns [] and stays a readout — the rate-limit countdown
// is that row, and it is honest rather than an omission.

// attentionact.ts and planreviewtarget.ts are pure too, and petvoice.ts is type-only, so the purity above holds
import type { AgentVM } from "@/app/view/agents/agentsviewmodel";
import { CLEAN_SLATE_REF, SESSION_IDEAS_REF } from "./address";
import {
    attentionAct,
    attentionSecondAct,
    conductorActionOf,
    INITIATIVE_KINDS,
    initiativeOidOf,
    orphanTabOf,
    type AttentionAct,
    type ConductorAction,
} from "./attentionact";
import { openAgentFor } from "./initiativework";
import type { PetEventSource } from "./petvoice";
import { planReviewORef } from "./planreviewtarget";

// Where an escort lands; every landing is an address that goes through openAddress.
export type PetTarget = { kind: "oref"; ref: string; anchor?: string };

// approve-task and retry-task act on one task of a dag
export type PetAct =
    | { id: string; verb: "open"; label: string; target: PetTarget }
    // land: true dismisses the run's held land instead of acknowledging its unverified outcome
    | { id: string; verb: "ack"; label: string; channelId: string; runId: string; land?: boolean }
    // force: Land anyway, past a failed final stage or a hold made by unsaved edits; it asks first (petactrun.ts), naming
    // the run by what. carry: on the second, the overlapping files whose unsaved edits the press keeps on top, named in the
    // confirm and sent with the land; the peek and the Sidecar both run this act
    | {
          id: string;
          verb: "land";
          label: string;
          channelId: string;
          runId: string;
          force?: boolean;
          what?: string;
          carry?: string[];
      }
    | { id: string; verb: "approve-task"; label: string; channelId: string; runId: string; taskId: string }
    | { id: string; verb: "retry-task"; label: string; channelId: string; runId: string; taskId: string }
    // a blocked queue entry (pkg/runqueue), started past the cap and its After; it names no run, so it has no escort
    | { id: string; verb: "start-queued"; label: string; queueId: string }
    // one option of a one-question ask, sent to the agent that asked (askanswer.ts, the Cockpit's own send)
    | { id: string; verb: "answer"; label: string; agentId: string; option: number }
    // a chunk that came due: an agent on its initiative, asked to do what the chunk's notes say
    | { id: string; verb: "work-on"; label: string; effortORef: string; chunk: string }
    // the waiting bug reports, before an agent holds them: the Brief (Jarvis surface), where Xử lý and the folder picker
    // have room to explain themselves. Its row names no address to open, so it is a verb of its own
    | { id: string; verb: "open-brief"; label: string }
    // Next week on the session ideas' line: the Waiting line stays away for 7 days. It settles in place (petactrun.ts)
    | { id: string; verb: "snooze-ideas"; label: string }
    // Resume on the Clean Slate's line: what it stopped comes back. It settles in place (petactrun.ts)
    | { id: string; verb: "resume-cleanslate"; label: string }
    // Acknowledge on an orphaned worker's answer (its parent's tab is gone): the worker's tab, whose item it clears.
    // It settles in place (petactrun.ts)
    | { id: string; verb: "ack-orphan"; label: string; tab: string }
    // the person's call on an initiative's conductor: Keep going or Stop at its check-in, Resume after a pause, Acknowledge
    // on its finished report. `what` names the initiative, which Stop's confirm shows. It settles in place (petactrun.ts)
    | { id: string; verb: "conductor"; label: string; action: ConductorAction; effortOid: string; what: string }
    // Merge on an initiative that finished on its own branch: the final land of the whole branch (EffortMergeCommand), which
    // asks first and settles in place once Check and Verify have re-run on the merged result (petactrun.ts)
    | { id: string; verb: "merge"; label: string; effortOid: string; what: string };

// An act's transient outcome, keyed by act id in petstore.ts. Transient on purpose: the row's real value
// comes from its own poll, and letting an act's return value become the row's value would drift from the
// backend the moment a poll disagreed with a stale result.
export type PetActStatus = "running" | "done" | "error";

export interface PetActState {
    status: PetActStatus;
    text?: string;
}

// The button a click settles, the same one the Brief's queue offers (attentionact.ts), followed by the Open
// escort for reading the run first: Approve a dag gate, Retry a failed task, Acknowledge an unverified run.
// A held land gets Land again (a branch merged by hand lands at once), or Land anyway when the final stage
// failed or unsaved edits to the run's files hold it, and Dismiss beside it, the way out for a branch that will never land. Everything else needs a written answer, a picked option or a judgment, so
// the escort covers it here; a question one key can answer also gets its options in the peek (petpeekmodel.ts).
export function actsForAttention(item: AttentionItem, agents: ReadonlyArray<AgentVM> = []): PetAct[] {
    // a plan to review has no run either: Review opens the agent that proposed it while one is open, else its initiative
    if (item?.kind === "plan-review" && item.oref) {
        return [
            {
                id: `${item.key}:open`,
                verb: "open",
                label: item.action,
                target: { kind: "oref", ref: planReviewORef(item, agents) },
            },
        ];
    }
    // a due chunk has no run: it is addressed by its initiative, Work on first, then Open to read it
    if (item?.kind === "chunk-due" && item.oref) {
        return [
            {
                id: `${item.key}:work`,
                verb: "work-on",
                label: attentionAct({
                    wireKind: item.kind,
                    channelId: "",
                    runId: null,
                    taskId: "",
                    retry: false,
                    agentOpen: openAgentFor(item.oref.replace(/^effort:/, ""), agents) != null,
                }).label,
                effortORef: item.oref,
                chunk: item.chunklabel ?? item.text,
            },
            { id: `${item.key}:open`, verb: "open", label: "Open", target: { kind: "oref", ref: item.oref } },
        ];
    }
    // a queued start that did not start has no run to open, only the entry: the peek offers Start now alone, and
    // Remove stays the Needs you strip's (attentionact.ts)
    const queueId = item?.queueid ?? "";
    if (item?.kind === "run-queue-blocked" && queueId !== "") {
        const start = attentionAct({
            wireKind: item.kind,
            channelId: "",
            runId: null,
            taskId: "",
            retry: false,
            queueId,
        });
        return start.kind === "start-queued"
            ? [{ id: `${item.key}:start`, verb: "start-queued", label: start.label, queueId }]
            : [];
    }
    // the waiting bug reports have no run either, and the peek has no room for Xử lý or the folder picker: it offers
    // Open alone, to the agent that holds them, or else the Brief where the row's own button is (attentionact.ts)
    if (item?.kind === "bug-reports") {
        const oref = item.oref ?? "";
        const act = attentionAct({
            wireKind: item.kind,
            channelId: "",
            runId: null,
            taskId: "",
            retry: false,
            oref,
            projectPath: item.projectpath ?? "",
        });
        return [
            act.kind === "open"
                ? { id: `${item.key}:open`, verb: "open", label: "Open", target: { kind: "oref", ref: oref } }
                : { id: `${item.key}:open-brief`, verb: "open-brief", label: "Open" },
        ];
    }
    // the ideas a scan found in the sessions have no run either: Review opens the Brief's From your sessions region (the
    // `sessionideas` address), and Next week, beside it, puts the line off for 7 days
    if (item?.kind === "session-ideas") {
        const x = { wireKind: item.kind, channelId: "", runId: null, taskId: "", retry: false };
        const next = attentionSecondAct(x);
        return [
            {
                id: `${item.key}:open`,
                verb: "open",
                label: attentionAct(x).label,
                target: { kind: "oref", ref: SESSION_IDEAS_REF },
            },
            ...(next != null ? [{ id: `${item.key}:snooze`, verb: "snooze-ideas" as const, label: next.label }] : []),
        ];
    }
    // the Clean Slate in force has no run either: Resume brings back what it stopped, and Open shows its report (the
    // `cleanslate` address)
    if (item?.kind === "clean-slate") {
        const x = { wireKind: item.kind, channelId: "", runId: null, taskId: "", retry: false };
        return [
            { id: `${item.key}:resume`, verb: "resume-cleanslate", label: attentionAct(x).label },
            { id: `${item.key}:open`, verb: "open", label: "Open", target: { kind: "oref", ref: CLEAN_SLATE_REF } },
        ];
    }
    // an orphaned worker's answer has no run either: its oref names the worker's tab ("tab:<id>"). Acknowledge clears the
    // item, and Open reads the answer in that tab
    if (item?.kind === "worker-orphan") {
        const oref = item.oref ?? "";
        const act = attentionAct({ wireKind: item.kind, channelId: "", runId: null, taskId: "", retry: false, oref });
        return act.kind === "ack-orphan"
            ? [
                  { id: `${item.key}:ack`, verb: "ack-orphan", label: act.label, tab: orphanTabOf(oref) },
                  { id: `${item.key}:open`, verb: "open", label: "Open", target: { kind: "oref", ref: oref } },
              ]
            : [];
    }
    // a conductor's check-in, pause or finished report has no run either: its oref names the initiative. The call on it
    // settles in place (Keep going, then Stop, at the check-in; Resume; Acknowledge), and Open reads the initiative, where
    // the band is. A finished one's Report is that same read, so it stands in for Open; so is the Report of an initiative to
    // review, whose Merge settles in place as well
    if (item != null && INITIATIVE_KINDS.has(item.kind)) {
        const oref = item.oref ?? "";
        const effortOid = initiativeOidOf(oref);
        if (effortOid === "") {
            return [];
        }
        const x = { wireKind: item.kind, channelId: "", runId: null, taskId: "", retry: false, oref };
        const what = item.source || item.text;
        const call = (act: AttentionAct | null): PetAct[] => {
            if (act?.kind === "conductor-merge") {
                return [{ id: `${item.key}:merge`, verb: "merge", label: act.label, effortOid, what }];
            }
            const action = act != null ? conductorActionOf(act.kind) : null;
            return act != null && action != null
                ? [{ id: `${item.key}:${action}`, verb: "conductor", label: act.label, action, effortOid, what }]
                : [];
        };
        const open = (id: string, label: string): PetAct => ({
            id: `${item.key}:${id}`,
            verb: "open",
            label,
            target: { kind: "oref", ref: oref },
        });
        const second = attentionSecondAct(x);
        return [
            ...call(attentionAct(x)),
            ...(second?.kind === "open" ? [open("report", second.label)] : call(second)),
            ...(second?.kind === "open" ? [] : [open("open", "Open")]),
        ];
    }
    if (!item?.runid) {
        return []; // nothing addressable: an item with no run cannot be opened or resolved
    }
    const escort: PetAct = {
        id: `${item.key}:open`,
        verb: "open",
        label: "Open",
        target: { kind: "oref", ref: `run:${item.runid}` },
    };
    const channelId = item.channelid ?? "";
    const runId = item.runid;
    const taskId = item.taskid ?? "";
    const act = attentionAct({
        wireKind: item.kind,
        channelId,
        runId,
        taskId,
        retry: item.retry === true,
        queueId,
        reason: item.reason,
        overlap: item.overlap,
    });
    switch (act.kind) {
        case "approve-dag":
            return [
                { id: `${item.key}:approve`, verb: "approve-task", label: act.label, channelId, runId, taskId },
                escort,
            ];
        case "retry-dag":
            return [
                { id: `${item.key}:retry`, verb: "retry-task", label: act.label, channelId, runId, taskId },
                escort,
            ];
        case "ack-run":
            return [{ id: `${item.key}:ack`, verb: "ack", label: act.label, channelId, runId }, escort];
        case "land-run":
        case "force-land":
            return [
                {
                    id: `${item.key}:land`,
                    verb: "land",
                    label: act.label,
                    channelId,
                    runId,
                    ...(act.kind === "force-land"
                        ? {
                              force: true,
                              what: item.source || item.text,
                              ...((item.overlap?.length ?? 0) > 0 ? { carry: item.overlap } : {}),
                          }
                        : {}),
                },
                { id: `${item.key}:dismiss`, verb: "ack", label: "Dismiss", land: true, channelId, runId },
                escort,
            ];
        default:
            return [escort];
    }
}

// One Open per source the event carries.
export function actsForEvent(event: { id: string; sources?: PetEventSource[] }): PetAct[] {
    const acts: PetAct[] = [];
    for (const s of event.sources ?? []) {
        acts.push({
            id: `${event.id}:${s.ref}:open`,
            verb: "open",
            label: `Open ${s.title}`,
            target: { kind: "oref", ref: s.ref, anchor: s.anchor },
        });
    }
    return acts;
}

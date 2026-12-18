// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The one button a waiting item gets in place, decided once for every place that lists waiting items: the
// Brief's queue (briefingmodel.ts queueAction) and the creature's peek (petacts.ts). Two copies had drifted:
// the peek offered Approve and Retry nowhere, so a gate or a failed task there could only be opened. Pure.

export interface AttentionActInput {
    wireKind: string; // pkg/jarvis/attention.go Kind
    channelId: string;
    runId: string | null;
    taskId: string;
    retry: boolean; // the blocked dag's task failed and a retry can rerun it (attention.go blockedTask)
    queueId?: string; // the queue entry a run-queue-blocked item is about (AttentionItem.queueid)
    agentOpen?: boolean; // an agent is open on a due chunk's initiative (initiativework.ts openAgentFor)
    // the bug-reports row's three forms ride on these two (AttentionItem.oref / projectpath): "agent:<tab>" while an
    // agent holds the reports, no path while no arcterm repo is known
    // a worker-orphan item (an orphaned worker's answer) names the worker's tab in the same oref, "tab:<id>", which its
    // Acknowledge clears; an initiative-* item (a conductor's check-in, finished report or pause, or an initiative to
    // review) names its initiative in it, "effort:<oid>", which its acts call the conductor (or the Merge) on
    oref?: string;
    projectPath?: string;
    reason?: string; // why a run-land-held item is held (AttentionItem.reason, the run's RunLand.Reason)
    // the files whose unsaved edits hold a run-land-held item (AttentionItem.overlap, the run's RunLand.Overlap): empty
    // for every other hold. Land anyway names them in its confirm and carries them (landrun.ts)
    overlap?: string[];
}

// mirrors orchestrate.finalFailedHold, the reason a land is held with when the final stage failed
export const FINAL_FAILED_HOLD = "the final stage failed";

/** Pure: a held land Land again cannot move, so its button is Land anyway (the forced land). Two holds are such:
 *  - the final stage failed, and Land again re-reads that same failure;
 *  - unsaved edits to files the run changes hold it (an overlap): the engine lands it by itself once they are committed,
 *    and Land anyway lands it now and keeps them on top.
 *  Staged changes, a stopped git operation, the wrong branch and a differing untracked file name no overlap, so they keep
 *  Land again. `land` is the item or the run's land, whichever the caller holds. */
export function landNeedsForce(
    land: { reason?: string | null; overlap?: string[] | null } | null | undefined
): boolean {
    return land?.reason === FINAL_FAILED_HOLD || (land?.overlap?.length ?? 0) > 0;
}

const ORPHAN_TAB_PREFIX = "tab:";

/** Pure: the worker tab an orphan item names in its oref ("tab:<id>"), "" for anything else. */
export function orphanTabOf(oref: string | null | undefined): string {
    return oref != null && oref.startsWith(ORPHAN_TAB_PREFIX) ? oref.slice(ORPHAN_TAB_PREFIX.length) : "";
}

const EFFORT_PREFIX = "effort:";

/** Pure: the initiative an initiative-* item names in its oref ("effort:<oid>"), "" for anything else. */
export function initiativeOidOf(oref: string | null | undefined): string {
    return oref != null && oref.startsWith(EFFORT_PREFIX) ? oref.slice(EFFORT_PREFIX.length) : "";
}

/** The attention kinds an autonomous initiative raises (pkg/jarvis/attentioninitiative.go): a conductor's brakes, and the
 *  review of one that finished on its own branch. */
export const INITIATIVE_KINDS: ReadonlySet<string> = new Set([
    "initiative-checkin",
    "initiative-paused",
    "initiative-done",
    "initiative-review",
]);

export type AttentionAct = {
    label:
        | "Approve"
        | "Retry"
        | "Accept"
        | "Land again"
        | "Land anyway"
        | "Work on"
        | "Go to agent"
        | "Start now"
        | "Remove"
        | "Open"
        | "Review"
        | "Next week"
        | "Xử lý"
        | "Mở agent"
        | "Chọn thư mục…"
        | "Resume"
        | "Acknowledge"
        | "Keep going"
        | "Stop"
        | "Report"
        | "Merge";
    kind:
        | "approve-dag"
        | "retry-dag"
        | "ack-run"
        | "ack-orphan"
        | "land-run"
        | "force-land"
        | "work-on"
        | "start-queued"
        | "remove-queued"
        | "open"
        | "snooze-ideas"
        | "process-reports"
        | "pick-repo"
        | "resume-cleanslate"
        // the person's call on an initiative's conductor (EffortConductorActCommand): the check-in's two, a pause's, a
        // finished report's
        | "conductor-keep-going"
        | "conductor-resume"
        | "conductor-ack"
        | "conductor-stop"
        // the final Merge of an initiative that finished on its own branch (EffortMergeCommand): not a conductor act, so
        // it has no ConductorAction
        | "conductor-merge";
};

/** The action EffortConductorActCommand takes (pkg/conductor's Act* constants) for the acts a conductor's items draw. */
export type ConductorAction = "keep-going" | "resume" | "ack" | "stop";

const CONDUCTOR_ACTIONS: Partial<Record<AttentionAct["kind"], ConductorAction>> = {
    "conductor-keep-going": "keep-going",
    "conductor-resume": "resume",
    "conductor-ack": "ack",
    "conductor-stop": "stop",
};

/** Pure: the conductor action an act calls, null for any act that is not the person's call on a conductor. */
export function conductorActionOf(kind: AttentionAct["kind"]): ConductorAction | null {
    return CONDUCTOR_ACTIONS[kind] ?? null;
}

// Next week on the session ideas' line: the Waiting line stays away for 7 days (SessionIdeasMark snooze, attentionrun.ts)
const NEXT_WEEK: AttentionAct = { label: "Next week", kind: "snooze-ideas" };

// Approve and Retry need the exact task the server named; without it, and for anything that needs a
// judgment rather than a button (a failed final stage, a review or merge failure, a question), the item
// opens its run instead of guessing.
export function attentionAct(x: AttentionActInput): AttentionAct {
    if (x.wireKind === "dag-gate" && x.taskId !== "" && x.runId != null) {
        return { label: "Approve", kind: "approve-dag" };
    }
    if (x.wireKind === "dag-blocked" && x.retry && x.taskId !== "" && x.runId != null) {
        return { label: "Retry", kind: "retry-dag" };
    }
    if (x.wireKind === "run-unverified" && x.channelId !== "" && x.runId != null) {
        return { label: "Accept", kind: "ack-run" };
    }
    // a held land: the retry `wsh runs land` makes, once the human has cleared the reason the row names. A failed
    // final stage is a reason no retry clears, and unsaved edits to the run's files clear on their own only when their
    // agent commits, so there it is the forced land (`--force`, with `--carry <files>` on the edits), which asks first
    if (x.wireKind === "run-land-held" && x.channelId !== "" && x.runId != null) {
        return landNeedsForce({ reason: x.reason, overlap: x.overlap })
            ? { label: "Land anyway", kind: "force-land" }
            : { label: "Land again", kind: "land-run" };
    }
    // an orphaned worker's answer: its parent's tab is gone, so there is nobody to read it but you. The row itself opens the
    // worker's tab, and Acknowledge clears the item; it needs the tab the item's oref names
    if (x.wireKind === "worker-orphan" && orphanTabOf(x.oref) !== "") {
        return { label: "Acknowledge", kind: "ack-orphan" };
    }
    // a chunk that came due: the row itself opens the initiative, so the button starts the work the chunk's
    // notes describe (initiativeworkaction.ts workOnDueChunk); it needs the cockpit, so callers run it. Once an
    // agent is open on the initiative the same act goes to it, so the label says so
    if (x.wireKind === "chunk-due") {
        return { label: x.agentOpen ? "Go to agent" : "Work on", kind: "work-on" };
    }
    // a plan to review (plan-review) is decided on the agent's rail or the initiative's card, not by a wire act:
    // it opens, where planreviewtarget.ts says
    // a queued start the engine could not make: it names no run to open, so Start now (the entry's own id) is the
    // act, and only the Needs you strip offers the Remove beside it (attentionSecondAct)
    if (x.wireKind === "run-queue-blocked" && (x.queueId ?? "") !== "") {
        return { label: "Start now", kind: "start-queued" };
    }
    // the waiting bug reports (pkg/jarvis/attention.go, one row) tell their three forms apart by what the item names,
    // with no field of their own: an agent already holds them -> it opens; no arcterm repo known -> pick the folder;
    // else Process starts the agent. Process and the folder picker need the cockpit, so callers run them (like work-on)
    if (x.wireKind === "bug-reports") {
        if ((x.oref ?? "").startsWith("agent:")) {
            return { label: "Mở agent", kind: "open" };
        }
        if ((x.projectPath ?? "") === "") {
            return { label: "Chọn thư mục…", kind: "pick-repo" };
        }
        return { label: "Xử lý", kind: "process-reports" };
    }
    // the ideas a scan found in the sessions wait in the Brief's From your sessions region: Review opens it (the
    // `sessionideas` address, which the callers route), and Next week is its second act (attentionSecondAct)
    if (x.wireKind === "session-ideas") {
        return { label: "Review", kind: "open" };
    }
    // the Clean Slate in force: Resume brings back what it stopped; the row itself opens its report (the `cleanslate`
    // address)
    if (x.wireKind === "clean-slate") {
        return { label: "Resume", kind: "resume-cleanslate" };
    }
    // a conductor's brakes: the person's call on the initiative the item names. Keep going plans on past the check-in,
    // Resume lifts a pause, Acknowledge closes a finished initiative, Merge lands the branch one finished on; the row
    // itself opens the initiative
    if (initiativeOidOf(x.oref) !== "") {
        switch (x.wireKind) {
            case "initiative-checkin":
                return { label: "Keep going", kind: "conductor-keep-going" };
            case "initiative-paused":
                return { label: "Resume", kind: "conductor-resume" };
            case "initiative-done":
                return { label: "Acknowledge", kind: "conductor-ack" };
            case "initiative-review":
                return { label: "Merge", kind: "conductor-merge" };
        }
    }
    return { label: "Open", kind: "open" };
}

// The second button an item gets where there is room for one (the Needs you strip): the way out that is not the
// first act. A blocked queue entry has Remove, the session ideas' line has Next week, a check-in has Stop and a
// finished conductor's item, or one to review, has Report; the Brief and the creature's peek, which draw one button, show
// attentionAct alone, except that they also draw the second act of the session ideas' line, the check-in and the
// finished and review items (briefingmodel.ts queueActions, petacts.ts).
export function attentionSecondAct(x: AttentionActInput): AttentionAct | null {
    if (x.wireKind === "run-queue-blocked" && (x.queueId ?? "") !== "") {
        return { label: "Remove", kind: "remove-queued" };
    }
    if (x.wireKind === "session-ideas") {
        return NEXT_WEEK;
    }
    if (initiativeOidOf(x.oref) !== "") {
        // Stop has the conductor finish: it starts nothing new, lets live work end and writes its report (it asks first)
        if (x.wireKind === "initiative-checkin") {
            return { label: "Stop", kind: "conductor-stop" };
        }
        // Report opens the initiative, where the band shows the report's text; the report has no page of its own. The
        // review's is the same read, where the band holds the branch's line and the Merge's hold
        if (x.wireKind === "initiative-done" || x.wireKind === "initiative-review") {
            return { label: "Report", kind: "open" };
        }
    }
    return null;
}

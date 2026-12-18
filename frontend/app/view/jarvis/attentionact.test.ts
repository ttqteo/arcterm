// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    attentionAct,
    attentionSecondAct,
    conductorActionOf,
    INITIATIVE_KINDS,
    landNeedsForce,
    type AttentionActInput,
} from "./attentionact";

function a(over: Partial<AttentionActInput>): AttentionActInput {
    return { wireKind: "gate", channelId: "ch1", runId: "run1", taskId: "", retry: false, ...over };
}

describe("landNeedsForce", () => {
    it("is true for a failed final stage and for unsaved edits that hold the land", () => {
        expect(landNeedsForce({ reason: "the final stage failed" })).toBe(true);
        expect(landNeedsForce({ reason: "unstaged edits to src/app.ts", overlap: ["src/app.ts"] })).toBe(true);
        expect(landNeedsForce({ overlap: ["a.ts", "b.ts"] })).toBe(true);
    });

    it("is false for any other hold, an empty overlap and no land", () => {
        expect(landNeedsForce({ reason: "the checkout has staged changes" })).toBe(false);
        expect(landNeedsForce({ reason: "x", overlap: [] })).toBe(false);
        expect(landNeedsForce({ reason: null, overlap: null })).toBe(false);
        expect(landNeedsForce({})).toBe(false);
        expect(landNeedsForce(null)).toBe(false);
        expect(landNeedsForce(undefined)).toBe(false);
    });
});

describe("attentionAct", () => {
    it("approves a dag task's gate in place", () => {
        expect(attentionAct(a({ wireKind: "dag-gate", taskId: "t-3" }))).toEqual({
            label: "Approve",
            kind: "approve-dag",
        });
    });

    it("retries a failed task in place", () => {
        expect(attentionAct(a({ wireKind: "dag-blocked", taskId: "t-4", retry: true }))).toEqual({
            label: "Retry",
            kind: "retry-dag",
        });
    });

    it("acknowledges an unverified run and lands a held one again", () => {
        expect(attentionAct(a({ wireKind: "run-unverified" }))).toEqual({ label: "Accept", kind: "ack-run" });
        expect(attentionAct(a({ wireKind: "run-land-held" }))).toEqual({ label: "Land again", kind: "land-run" });
    });

    // Land again re-reads the same failed final stage, so that hold is moved only by the forced land
    it("offers Land anyway for a land held by a failed final stage, and Land again for any other hold", () => {
        expect(attentionAct(a({ wireKind: "run-land-held", reason: "the final stage failed" }))).toEqual({
            label: "Land anyway",
            kind: "force-land",
        });
        expect(attentionAct(a({ wireKind: "run-land-held", reason: "the checkout has uncommitted changes" }))).toEqual({
            label: "Land again",
            kind: "land-run",
        });
        // the reason alone never forces anything on another kind
        expect(attentionAct(a({ wireKind: "run-unverified", reason: "the final stage failed" })).kind).toBe("ack-run");
    });

    // a hold made only by another agent's unsaved edits to files the run changes: the engine lands it by itself once
    // they are committed, so Land again is useless there; Land anyway lands it now and keeps those edits on top
    it("offers Land anyway for a land held by unsaved edits to the run's files", () => {
        const reason = "the checkout has unstaged edits to files the run changes: src/app.ts";
        expect(attentionAct(a({ wireKind: "run-land-held", reason, overlap: ["src/app.ts"] }))).toEqual({
            label: "Land anyway",
            kind: "force-land",
        });
        // a failed final stage keeps it too, with no overlap to carry
        expect(attentionAct(a({ wireKind: "run-land-held", reason: "the final stage failed" })).kind).toBe(
            "force-land"
        );
    });

    it("keeps Land again for staged changes, any other hold and an empty overlap", () => {
        const again = { label: "Land again", kind: "land-run" };
        // staged changes, a stopped git operation, the wrong branch: none can be carried, so the server sets no overlap
        expect(
            attentionAct(a({ wireKind: "run-land-held", reason: "the checkout has staged changes: src/app.ts" }))
        ).toEqual(again);
        expect(attentionAct(a({ wireKind: "run-land-held", reason: "a merge is in progress" }))).toEqual(again);
        expect(attentionAct(a({ wireKind: "run-land-held", reason: "x", overlap: [] }))).toEqual(again);
        // an overlap on any other kind forces nothing
        expect(attentionAct(a({ wireKind: "run-unverified", overlap: ["src/app.ts"] })).kind).toBe("ack-run");
        // no channel or run to act on: it only opens
        expect(attentionAct(a({ wireKind: "run-land-held", overlap: ["src/app.ts"], runId: null })).kind).toBe("open");
    });

    // a blocked dag with no failed task (a failed final stage, a review or merge failure) needs a judgment,
    // not a button; and an approve or retry needs the exact task the server named
    it("opens what needs a judgment or names nothing exact to act on", () => {
        const open = { label: "Open", kind: "open" };
        expect(attentionAct(a({ wireKind: "dag-blocked", taskId: "", retry: false }))).toEqual(open);
        expect(attentionAct(a({ wireKind: "dag-blocked", taskId: "t-2", retry: false }))).toEqual(open);
        expect(attentionAct(a({ wireKind: "dag-gate", taskId: "" }))).toEqual(open);
        expect(attentionAct(a({ wireKind: "escalation" }))).toEqual(open);
        expect(attentionAct(a({ wireKind: "ask" }))).toEqual(open);
        // the run-level review gate is gone; a stale item of that kind only opens its run
        expect(attentionAct(a({ wireKind: "gate" }))).toEqual(open);
    });

    it("opens rather than acting without the run or channel the act needs", () => {
        const open = { label: "Open", kind: "open" };
        expect(attentionAct(a({ wireKind: "run-unverified", runId: null }))).toEqual(open);
        expect(attentionAct(a({ wireKind: "run-land-held", channelId: "" }))).toEqual(open);
        expect(attentionAct(a({ wireKind: "dag-blocked", taskId: "t-4", retry: true, runId: null }))).toEqual(open);
    });
});

describe("attentionAct: a chunk that came due", () => {
    it("offers Work on, which needs no run", () => {
        expect(attentionAct({ wireKind: "chunk-due", channelId: "", runId: null, taskId: "", retry: false })).toEqual({
            label: "Work on",
            kind: "work-on",
        });
    });

    // Work on links the agent it starts to the initiative, so the row says where the button now goes
    it("says Go to agent once an agent is open on its initiative", () => {
        expect(
            attentionAct({
                wireKind: "chunk-due",
                channelId: "",
                runId: null,
                taskId: "",
                retry: false,
                agentOpen: true,
            })
        ).toEqual({ label: "Go to agent", kind: "work-on" });
    });
});

describe("attentionAct: a plan to review", () => {
    it("opens, with no wire act, since it has no run", () => {
        expect(attentionAct({ wireKind: "plan-review", channelId: "", runId: null, taskId: "", retry: false })).toEqual(
            {
                label: "Open",
                kind: "open",
            }
        );
    });
});

// the waiting bug reports are one row in three forms, told apart by what the item names (pkg/jarvis/attention.go)
describe("attentionAct: the bug-reports row", () => {
    const reports = (over: Partial<AttentionActInput> = {}): AttentionActInput =>
        a({ wireKind: "bug-reports", channelId: "", runId: null, ...over });

    it("offers Xử lý once an arcterm repo is known and nothing holds the reports", () => {
        expect(attentionAct(reports({ projectPath: "D:/work/arcterm", oref: "" }))).toEqual({
            label: "Xử lý",
            kind: "process-reports",
        });
        // an oref that is not an agent's does not make it the handling form
        expect(attentionAct(reports({ projectPath: "D:/work/arcterm", oref: "effort:abc" }))).toEqual({
            label: "Xử lý",
            kind: "process-reports",
        });
    });

    it("offers Chọn thư mục… when no repo path rides on the item", () => {
        const pick = { label: "Chọn thư mục…", kind: "pick-repo" };
        expect(attentionAct(reports({ projectPath: "" }))).toEqual(pick);
        expect(attentionAct(reports({ projectPath: undefined, oref: "" }))).toEqual(pick);
    });

    it("offers Mở agent while an agent holds them, whether or not the item carries the repo path", () => {
        const open = { label: "Mở agent", kind: "open" };
        expect(attentionAct(reports({ oref: "agent:tab-1", projectPath: "D:/work/arcterm" }))).toEqual(open);
        expect(attentionAct(reports({ oref: "agent:tab-1" }))).toEqual(open);
    });

    it("has no second act", () => {
        expect(attentionSecondAct(reports({ projectPath: "D:/work/arcterm" }))).toBeNull();
    });

    it("does not touch any other kind that happens to carry an oref or a path", () => {
        expect(attentionAct(a({ wireKind: "council", oref: "council:c1", projectPath: "D:/x" }))).toEqual({
            label: "Open",
            kind: "open",
        });
    });
});

describe("a blocked queue entry", () => {
    const blocked = (over: Partial<AttentionActInput> = {}): AttentionActInput =>
        a({ wireKind: "run-queue-blocked", channelId: "", runId: null, queueId: "q-1a2b", ...over });

    it("starts now in place, with Remove as the second act", () => {
        expect(attentionAct(blocked())).toEqual({ label: "Start now", kind: "start-queued" });
        expect(attentionSecondAct(blocked())).toEqual({ label: "Remove", kind: "remove-queued" });
    });

    it("opens, with no second act, when the item names no queue entry", () => {
        const open = { label: "Open", kind: "open" };
        expect(attentionAct(blocked({ queueId: undefined }))).toEqual(open);
        expect(attentionAct(blocked({ queueId: "" }))).toEqual(open);
        expect(attentionSecondAct(blocked({ queueId: undefined }))).toBeNull();
        expect(attentionSecondAct(blocked({ queueId: "" }))).toBeNull();
    });

    it("is the only kind of these with a second act, even when it carries a queue id", () => {
        for (const wireKind of [
            "dag-gate",
            "dag-blocked",
            "run-unverified",
            "run-land-held",
            "chunk-due",
            "escalation",
            "ask",
            "gate",
        ]) {
            expect(attentionSecondAct(a({ wireKind, taskId: "t-1", retry: true, queueId: "q-1a2b" }))).toBeNull();
        }
    });
});

describe("attentionAct: the session ideas' line", () => {
    const ideas = (over: Partial<AttentionActInput> = {}): AttentionActInput =>
        a({ wireKind: "session-ideas", channelId: "", runId: null, ...over });

    it("opens as Review, with no wire act, and offers Next week beside it", () => {
        expect(attentionAct(ideas())).toEqual({ label: "Review", kind: "open" });
        expect(attentionSecondAct(ideas())).toEqual({ label: "Next week", kind: "snooze-ideas" });
    });

    it("gives the same two acts whatever else the item carries", () => {
        const extra = ideas({ taskId: "t-1", retry: true, queueId: "q-1", oref: "agent:t1", projectPath: "D:/x" });
        expect(attentionAct(extra)).toEqual({ label: "Review", kind: "open" });
        expect(attentionSecondAct(extra)).toEqual({ label: "Next week", kind: "snooze-ideas" });
    });
});

// a worker whose parent's tab is gone raised its answer as an item (pkg/jarvis/attention.go): the item names the worker's
// tab in its oref, and Acknowledge clears it
describe("attentionAct: an orphaned worker's answer", () => {
    const orphan = (over: Partial<AttentionActInput> = {}): AttentionActInput =>
        a({ wireKind: "worker-orphan", channelId: "", runId: null, oref: "tab:aaaa1111-bbbb", ...over });

    it("is Acknowledge, which needs no run, with no second act", () => {
        expect(attentionAct(orphan())).toEqual({ label: "Acknowledge", kind: "ack-orphan" });
        expect(attentionSecondAct(orphan())).toBeNull();
    });

    it("opens rather than acting when the item names no worker tab to acknowledge", () => {
        const open = { label: "Open", kind: "open" };
        expect(attentionAct(orphan({ oref: "" }))).toEqual(open);
        expect(attentionAct(orphan({ oref: undefined }))).toEqual(open);
        expect(attentionAct(orphan({ oref: "agent:aaaa1111-bbbb" }))).toEqual(open);
    });

    it("does not touch another kind that carries a tab oref", () => {
        expect(attentionAct(a({ wireKind: "escalation", oref: "tab:aaaa1111-bbbb" })).kind).toBe("open");
    });
});

describe("attentionAct: the Clean Slate's line", () => {
    it("is Resume, whatever else the item carries, with no second act", () => {
        const slate = a({ wireKind: "clean-slate", channelId: "", runId: null, oref: "cleanslate" });
        expect(attentionAct(slate)).toEqual({ label: "Resume", kind: "resume-cleanslate" });
        expect(attentionSecondAct(slate)).toBeNull();
    });
});

// a conductor's brakes raise three items (pkg/jarvis/attentioninitiative.go): each names its initiative in an `effort:` oref,
// and the act it takes is the person's call on that initiative (EffortConductorActCommand)
describe("attentionAct: an initiative's conductor", () => {
    const init = (wireKind: string, over: Partial<AttentionActInput> = {}): AttentionActInput =>
        a({ wireKind, channelId: "", runId: null, oref: "effort:e1", ...over });

    it("is Keep going at the check-in, with Stop beside it", () => {
        expect(attentionAct(init("initiative-checkin"))).toEqual({ label: "Keep going", kind: "conductor-keep-going" });
        expect(attentionSecondAct(init("initiative-checkin"))).toEqual({ label: "Stop", kind: "conductor-stop" });
    });

    it("is Resume when paused, with no second act", () => {
        expect(attentionAct(init("initiative-paused"))).toEqual({ label: "Resume", kind: "conductor-resume" });
        expect(attentionSecondAct(init("initiative-paused"))).toBeNull();
    });

    it("is Acknowledge when done, with Report, which opens the initiative, beside it", () => {
        expect(attentionAct(init("initiative-done"))).toEqual({ label: "Acknowledge", kind: "conductor-ack" });
        expect(attentionSecondAct(init("initiative-done"))).toEqual({ label: "Report", kind: "open" });
    });

    // an initiative that finished on its own branch waits for its one Merge (EffortMergeCommand), not for a conductor act
    it("is Merge when the initiative waits to be reviewed, with Report, which opens the initiative, beside it", () => {
        expect(attentionAct(init("initiative-review"))).toEqual({ label: "Merge", kind: "conductor-merge" });
        expect(attentionSecondAct(init("initiative-review"))).toEqual({ label: "Report", kind: "open" });
    });

    it("keeps Merge out of the conductor's own acts: it is not a call EffortConductorActCommand takes", () => {
        expect(conductorActionOf("conductor-merge")).toBeNull();
        expect(INITIATIVE_KINDS.has("initiative-review")).toBe(true);
    });

    it("opens rather than acting when the item names no initiative", () => {
        const open = { label: "Open", kind: "open" };
        for (const wireKind of ["initiative-checkin", "initiative-paused", "initiative-done", "initiative-review"]) {
            for (const oref of ["", undefined, "tab:t1", "effort:"]) {
                expect(attentionAct(init(wireKind, { oref }))).toEqual(open);
                expect(attentionSecondAct(init(wireKind, { oref }))).toBeNull();
            }
        }
    });

    it("does not touch another kind that carries an effort oref", () => {
        expect(attentionAct(init("chunk-due")).kind).toBe("work-on");
        expect(attentionAct(init("plan-review")).kind).toBe("open");
        expect(attentionSecondAct(init("chunk-due"))).toBeNull();
    });
});

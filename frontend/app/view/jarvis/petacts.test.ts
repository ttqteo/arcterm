// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { AgentVM } from "@/app/view/agents/agentsviewmodel";
import { describe, expect, it } from "vitest";
import { actsForAttention, actsForEvent } from "./petacts";

function gate(): AttentionItem {
    return {
        kind: "gate",
        key: "gate:run1",
        channelid: "ch1",
        channelname: "wave",
        runid: "run1",
        phaseidx: 1,
        source: "refactor the parser",
        text: "Approve before Jarvis proceeds.",
        action: "Review",
        waitingsince: 1000,
    } as AttentionItem;
}

describe("actsForAttention", () => {
    it("escorts to the waiting thing", () => {
        const escalation = { ...gate(), kind: "escalation", key: "escalation:m1" } as AttentionItem;
        expect(actsForAttention(escalation).map((a) => a.label)).toEqual(["Open"]);
        expect(actsForAttention(escalation)[0]).toMatchObject({
            verb: "open",
            target: { kind: "oref", ref: "run:run1" },
        });
    });

    // a question needs a written answer or a picked option, and a blocked dag with no failed task (a failed
    // final stage, a review or merge failure) needs a judgment: neither is a button
    it("offers an escort and nothing else for a kind a click cannot settle", () => {
        for (const kind of ["escalation", "ask", "dag-blocked"]) {
            const it = { ...gate(), kind, key: `${kind}:m1` } as AttentionItem;
            expect(actsForAttention(it).map((a) => a.label)).toEqual(["Open"]);
        }
    });

    // the server no longer emits a run's review gate (the dag's own gate replaced it), so the escort alone covers it
    it("only escorts a run-level gate", () => {
        expect(actsForAttention(gate()).map((a) => a.verb)).toEqual(["open"]);
    });

    it("approves a dag task's gate in place", () => {
        const dagGate = { ...gate(), kind: "dag-gate", key: "dag-gate:g1:t-3", taskid: "t-3" } as AttentionItem;
        expect(actsForAttention(dagGate)[0]).toEqual({
            id: "dag-gate:g1:t-3:approve",
            verb: "approve-task",
            label: "Approve",
            channelId: "ch1",
            runId: "run1",
            taskId: "t-3",
        });
        const unnamed = { ...dagGate, taskid: "" } as AttentionItem;
        expect(actsForAttention(unnamed).map((a) => a.verb)).toEqual(["open"]);
    });

    it("retries a failed task in place, but only opens a blocked dag that names no failed task", () => {
        const failed = {
            ...gate(),
            kind: "dag-blocked",
            key: "dag-blocked:g2",
            taskid: "t-4",
            retry: true,
        } as AttentionItem;
        expect(actsForAttention(failed)[0]).toEqual({
            id: "dag-blocked:g2:retry",
            verb: "retry-task",
            label: "Retry",
            channelId: "ch1",
            runId: "run1",
            taskId: "t-4",
        });
        const finalFailed = { ...failed, taskid: "", retry: false } as AttentionItem;
        expect(actsForAttention(finalFailed).map((a) => a.verb)).toEqual(["open"]);
    });

    // the button used to be an Open relabelled "Accept", so pressing it never cleared the row
    it("accepts an unverified run in place, and still escorts to it for reading first", () => {
        const unverified = { ...gate(), kind: "run-unverified", key: "run-unverified:run1" } as AttentionItem;
        expect(actsForAttention(unverified)).toEqual([
            { id: "run-unverified:run1:ack", verb: "ack", label: "Accept", channelId: "ch1", runId: "run1" },
            {
                id: "run-unverified:run1:open",
                verb: "open",
                label: "Open",
                target: { kind: "oref", ref: "run:run1" },
            },
        ]);
    });

    it("lands a held run again or dismisses it in place, and still escorts to its run", () => {
        const held = { ...gate(), kind: "run-land-held", key: "run-land-held:run1" } as AttentionItem;
        expect(actsForAttention(held)).toEqual([
            { id: "run-land-held:run1:land", verb: "land", label: "Land again", channelId: "ch1", runId: "run1" },
            { id: "run-land-held:run1:dismiss", verb: "ack", label: "Dismiss", land: true, channelId: "ch1", runId: "run1" }, // prettier-ignore
            { id: "run-land-held:run1:open", verb: "open", label: "Open", target: { kind: "oref", ref: "run:run1" } },
        ]);
        expect(actsForAttention({ ...held, channelid: "" } as AttentionItem).map((a) => a.verb)).toEqual(["open"]);
    });

    it("offers Land anyway, carrying the force and the run's name, when the final stage held the land", () => {
        const held = {
            ...gate(),
            kind: "run-land-held",
            key: "run-land-held:run1",
            reason: "the final stage failed",
        } as AttentionItem;
        expect(actsForAttention(held)[0]).toEqual({
            id: "run-land-held:run1:land",
            verb: "land",
            label: "Land anyway",
            channelId: "ch1",
            runId: "run1",
            force: true,
            what: "refactor the parser",
        });
        expect(actsForAttention(held).map((a) => a.label)).toEqual(["Land anyway", "Dismiss", "Open"]);
    });

    // the peek and the Sidecar draw this act: a hold made by unsaved edits to the run's files gets Land anyway too, and
    // the act carries the files its press keeps on top (the confirm names the same list)
    it("offers Land anyway, carrying the overlapping files, when unsaved edits hold the land", () => {
        const held = {
            ...gate(),
            kind: "run-land-held",
            key: "run-land-held:run1",
            reason: "the checkout has unstaged edits to files the run changes: src/app.ts, src/util.ts",
            overlap: ["src/app.ts", "src/util.ts"],
        } as AttentionItem;
        expect(actsForAttention(held)[0]).toEqual({
            id: "run-land-held:run1:land",
            verb: "land",
            label: "Land anyway",
            channelId: "ch1",
            runId: "run1",
            force: true,
            what: "refactor the parser",
            carry: ["src/app.ts", "src/util.ts"],
        });
        expect(actsForAttention(held).map((a) => a.label)).toEqual(["Land anyway", "Dismiss", "Open"]);
    });

    it("keeps Land again for staged changes and an empty overlap, and carries nothing on a failed final", () => {
        const held = { ...gate(), kind: "run-land-held", key: "run-land-held:run1" };
        const staged = { ...held, reason: "the checkout has staged changes: src/app.ts" } as AttentionItem;
        expect(actsForAttention(staged)[0]).toMatchObject({ verb: "land", label: "Land again" });
        expect(actsForAttention(staged)[0]).not.toHaveProperty("force");
        expect(actsForAttention(staged)[0]).not.toHaveProperty("carry");
        const empty = { ...held, reason: "x", overlap: [] } as AttentionItem;
        expect(actsForAttention(empty)[0]).toMatchObject({ verb: "land", label: "Land again" });
        const finalFailed = { ...held, reason: "the final stage failed" } as AttentionItem;
        expect(actsForAttention(finalFailed)[0]).toMatchObject({ label: "Land anyway", force: true });
        expect(actsForAttention(finalFailed)[0]).not.toHaveProperty("carry");
    });

    it("escorts an unverified run that names no channel, since the ack needs one", () => {
        const unverified = { ...gate(), kind: "run-unverified", channelid: "" } as AttentionItem;
        expect(actsForAttention(unverified).map((a) => a.verb)).toEqual(["open"]);
    });

    it("offers nothing at all for an item with no run to address", () => {
        const orphan = { ...gate(), runid: "" } as AttentionItem;
        expect(actsForAttention(orphan)).toEqual([]);
    });
});

describe("actsForEvent", () => {
    it("offers one Open per source and nothing else", () => {
        const acts = actsForEvent({
            id: "e1",
            sources: [
                { ref: "task:t1", title: "Spawn test", sourceType: "task" },
                { ref: "run:r1", title: "Run r1", sourceType: "run", anchor: "a1" },
            ],
        } as any);
        expect(acts).toEqual([
            {
                id: "e1:task:t1:open",
                verb: "open",
                label: "Open Spawn test",
                target: { kind: "oref", ref: "task:t1", anchor: undefined },
            },
            {
                id: "e1:run:r1:open",
                verb: "open",
                label: "Open Run r1",
                target: { kind: "oref", ref: "run:r1", anchor: "a1" },
            },
        ]);
    });

    it("offers nothing for an event with no sources", () => {
        expect(actsForEvent({ id: "e2" })).toEqual([]);
    });
});

describe("actsForAttention: a queued start that did not start", () => {
    const blocked = {
        kind: "run-queue-blocked",
        key: "run-queue-blocked:q-1a2b",
        source: "Learned additions",
        text: "Did not start: Rail was held: dirty",
        action: "Start",
        phaseidx: 0,
        waitingsince: 1000,
        queueid: "q-1a2b",
    } as AttentionItem;

    it("is Start now on its queue entry alone: it has no run to open, and Remove is the strip's", () => {
        expect(actsForAttention(blocked)).toEqual([
            { id: "run-queue-blocked:q-1a2b:start", verb: "start-queued", label: "Start now", queueId: "q-1a2b" },
        ]);
    });

    it("offers nothing when the item names no queue entry", () => {
        expect(actsForAttention({ ...blocked, queueid: undefined })).toEqual([]);
    });
});

describe("actsForAttention: an orphaned worker's answer", () => {
    const orphan = (over: Partial<AttentionItem> = {}): AttentionItem =>
        ({
            kind: "worker-orphan",
            key: "worker-orphan:tab-w",
            source: "Write the notes",
            text: "Its parent ended: the notes are in docs/notes.md",
            action: "Acknowledge",
            phaseidx: 0,
            waitingsince: 1000,
            oref: "tab:tab-w",
            ...over,
        }) as AttentionItem;

    it("is Acknowledge on the worker's tab, then Open to that tab, with no run to address", () => {
        expect(actsForAttention(orphan())).toEqual([
            { id: "worker-orphan:tab-w:ack", verb: "ack-orphan", label: "Acknowledge", tab: "tab-w" },
            { id: "worker-orphan:tab-w:open", verb: "open", label: "Open", target: { kind: "oref", ref: "tab:tab-w" } },
        ]);
    });

    it("offers nothing when the item names no worker tab", () => {
        expect(actsForAttention(orphan({ oref: "" }))).toEqual([]);
        expect(actsForAttention(orphan({ oref: undefined }))).toEqual([]);
    });
});

// a conductor's brakes raise three items (pkg/jarvis/attentioninitiative.go): each names its initiative in its oref, and the
// peek settles the person's call on it in place (Keep going, Stop, Resume, Acknowledge), or opens the initiative
describe("actsForAttention: an initiative's conductor", () => {
    const item = (kind: string, over: Partial<AttentionItem> = {}): AttentionItem =>
        ({
            kind,
            key: `${kind}:e1`,
            source: "Nav rail",
            text: "4 chunks, twice the 2 planned",
            action: "Decide",
            phaseidx: 0,
            waitingsince: 1000,
            oref: "effort:e1",
            effortoid: "e1",
            ...over,
        }) as AttentionItem;
    const conductor = (key: string, label: string, action: string) => ({
        id: `${key}:${action}`,
        verb: "conductor",
        label,
        action,
        effortOid: "e1",
        what: "Nav rail",
    });
    const open = (key: string, label: string) => ({
        id: `${key}:${label === "Report" ? "report" : "open"}`,
        verb: "open",
        label,
        target: { kind: "oref", ref: "effort:e1" },
    });

    it("is Keep going and Stop at the check-in, then Open to the initiative", () => {
        expect(actsForAttention(item("initiative-checkin"))).toEqual([
            conductor("initiative-checkin:e1", "Keep going", "keep-going"),
            conductor("initiative-checkin:e1", "Stop", "stop"),
            open("initiative-checkin:e1", "Open"),
        ]);
    });

    it("is Resume on a paused conductor, then Open to the initiative", () => {
        expect(actsForAttention(item("initiative-paused"))).toEqual([
            conductor("initiative-paused:e1", "Resume", "resume"),
            open("initiative-paused:e1", "Open"),
        ]);
    });

    it("is Acknowledge on a finished one, then Report, which opens the initiative where the report is", () => {
        expect(actsForAttention(item("initiative-done"))).toEqual([
            conductor("initiative-done:e1", "Acknowledge", "ack"),
            open("initiative-done:e1", "Report"),
        ]);
    });

    // an initiative that finished on its own branch: Merge is not a conductor act (it is EffortMergeCommand), so it is a verb
    // of its own, and Report opens the initiative where the band is, as the finished one's does
    it("is Merge on an initiative to review, then Report, which opens the initiative", () => {
        expect(actsForAttention(item("initiative-review", { text: "wave/init-e1 → main · 3 chunks" }))).toEqual([
            { id: "initiative-review:e1:merge", verb: "merge", label: "Merge", effortOid: "e1", what: "Nav rail" },
            open("initiative-review:e1", "Report"),
        ]);
    });

    it("offers nothing when the item names no initiative", () => {
        for (const kind of ["initiative-checkin", "initiative-paused", "initiative-done", "initiative-review"]) {
            expect(actsForAttention(item(kind, { oref: "" }))).toEqual([]);
            expect(actsForAttention(item(kind, { oref: undefined }))).toEqual([]);
        }
    });
});

describe("actsForAttention: a chunk that came due", () => {
    it("is Work on its initiative, then Open, with no run to address", () => {
        const item = {
            kind: "chunk-due",
            key: "chunk-due:e1:re-measure:2026-10-20",
            source: "Nav rail",
            text: "re-measure",
            action: "Open",
            phaseidx: 0,
            waitingsince: 1000,
            oref: "effort:e1",
            effortoid: "e1",
            chunklabel: "re-measure",
            why: "Due 2026-10-20.",
        } as AttentionItem;
        expect(actsForAttention(item)).toEqual([
            {
                id: `${item.key}:work`,
                verb: "work-on",
                label: "Work on",
                effortORef: "effort:e1",
                chunk: "re-measure",
            },
            { id: `${item.key}:open`, verb: "open", label: "Open", target: { kind: "oref", ref: "effort:e1" } },
        ]);
        const onE1 = { id: "t7", name: "loom", task: "", state: "idle", effortId: "e1" } as AgentVM;
        expect(actsForAttention(item, [onE1])[0].label).toBe("Go to agent");
    });
});

describe("actsForAttention: a plan to review", () => {
    const plan = {
        kind: "plan-review",
        key: "plan-review:e1",
        source: "Nav rail",
        text: "2 proposed",
        action: "Review",
        phaseidx: 0,
        waitingsince: 1000,
        oref: "effort:e1",
        effortoid: "e1",
    } as AttentionItem;
    const onE1 = { id: "t7", name: "loom", task: "", state: "idle", effortId: "e1" } as AgentVM;
    const onE2 = { id: "t8", name: "juno", task: "", state: "idle", effortId: "e2" } as AgentVM;

    it("is one Review that opens the initiative, with no run to address", () => {
        expect(actsForAttention(plan)).toEqual([
            { id: `${plan.key}:open`, verb: "open", label: "Review", target: { kind: "oref", ref: "effort:e1" } },
        ]);
        expect(actsForAttention(plan, [onE2])[0]).toMatchObject({ target: { ref: "effort:e1" } });
    });

    it("opens the agent that works the initiative while one is open", () => {
        expect(actsForAttention(plan, [onE2, onE1])).toEqual([
            { id: `${plan.key}:open`, verb: "open", label: "Review", target: { kind: "oref", ref: "agent:t7" } },
        ]);
    });
});

// the peek has no room for Xử lý or the folder picker: the waiting bug reports get one Open, to the Brief, or to the agent
// that holds them
describe("actsForAttention: the waiting bug reports", () => {
    const reports = (over: Partial<AttentionItem> = {}) =>
        ({
            kind: "bug-reports",
            key: "bug-reports",
            source: "arcterm",
            text: "2 báo lỗi arcterm chờ xử lý",
            action: "Xử lý",
            phaseidx: 0,
            waitingsince: 1000,
            projectpath: "D:/work/arcterm",
            ...over,
        }) as AttentionItem;

    it("is one Open to the Brief when Xử lý is what the row offers", () => {
        expect(actsForAttention(reports())).toEqual([
            { id: "bug-reports:open-brief", verb: "open-brief", label: "Open" },
        ]);
    });

    it("is one Open to the Brief when no repo is known (the folder picker is the Brief's)", () => {
        expect(actsForAttention(reports({ projectpath: undefined, action: "Chọn thư mục…" }))).toEqual([
            { id: "bug-reports:open-brief", verb: "open-brief", label: "Open" },
        ]);
    });

    it("opens the agent that holds the reports while one does", () => {
        expect(actsForAttention(reports({ oref: "agent:tab-9", action: "Mở agent" }))).toEqual([
            { id: "bug-reports:open", verb: "open", label: "Open", target: { kind: "oref", ref: "agent:tab-9" } },
        ]);
    });
});

// the ideas a scan found in the sessions: no run to open, so Review lands on the sessionideas address, and Next week
// settles in place
describe("actsForAttention: the session ideas' line", () => {
    const ideas = {
        kind: "session-ideas",
        key: "session-ideas",
        source: "Session ideas",
        text: "3 ideas from your sessions, waiting 8 days",
        action: "Review",
        phaseidx: 0,
        waitingsince: 1000,
        why: "one · two · three",
    } as AttentionItem;

    it("offers Review on the sessionideas address, then Next week", () => {
        expect(actsForAttention(ideas)).toEqual([
            {
                id: "session-ideas:open",
                verb: "open",
                label: "Review",
                target: { kind: "oref", ref: "sessionideas" },
            },
            { id: "session-ideas:snooze", verb: "snooze-ideas", label: "Next week" },
        ]);
    });
});

describe("actsForAttention: the Clean Slate's line", () => {
    it("offers Resume, settled in place, then Open on its report", () => {
        const slate = {
            kind: "clean-slate",
            key: "clean-slate",
            source: "Clean Slate",
            text: "2 runs paused, 5 agents asleep",
            action: "Resume",
            oref: "cleanslate",
            phaseidx: 0,
            waitingsince: 1000,
        } as AttentionItem;
        expect(actsForAttention(slate)).toEqual([
            { id: "clean-slate:resume", verb: "resume-cleanslate", label: "Resume" },
            { id: "clean-slate:open", verb: "open", label: "Open", target: { kind: "oref", ref: "cleanslate" } },
        ]);
    });
});

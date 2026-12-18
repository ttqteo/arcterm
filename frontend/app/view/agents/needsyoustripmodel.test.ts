// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import {
    buildNeedsYouRows,
    channelProjects,
    escalationAgent,
    foldNeedsYouRows,
    groupAge,
    kindLabel,
    projectsByPath,
    stripAge,
    whyLines,
    type StripRow,
} from "./needsyoustripmodel";

const item = (over: Partial<AttentionItem>): AttentionItem =>
    ({
        kind: "dag-gate",
        key: "k",
        channelid: "c1",
        runid: "r1",
        taskid: "t-1",
        source: "ship it",
        text: "approve t-1",
        action: "Review",
        phaseidx: 0,
        waitingsince: 1000,
        ...over,
    }) as AttentionItem;

const agent = (over: Partial<AgentVM>): AgentVM =>
    ({ id: "t1", name: "worker", task: "", state: "asking", blockId: "b1", ...over }) as AgentVM;

const escalationMsg = (id: string, card: Record<string, unknown>): ChannelMessage =>
    ({
        id,
        kind: "jarvis-escalation",
        author: "jarvis",
        text: "",
        ts: 1,
        data: JSON.stringify({
            question: "which db?",
            options: [],
            askORef: "block:b1",
            workerORef: "tab:t1",
            ...card,
        }),
    }) as ChannelMessage;

const base = {
    filter: "all",
    channelProject: new Map<string, string>(),
    channelMessages: {} as Record<string, ChannelMessage[]>,
    roster: [] as AgentVM[],
};

describe("buildNeedsYouRows — which items", () => {
    it("keeps the five non-ask kinds and leaves asks out", () => {
        const rows = buildNeedsYouRows({
            ...base,
            attention: [
                item({ key: "g", kind: "dag-gate" }),
                item({ key: "b", kind: "dag-blocked" }),
                item({ key: "a", kind: "ask" }),
                item({ key: "e", kind: "escalation" }),
                item({ key: "u", kind: "run-unverified" }),
                item({ key: "l", kind: "run-land-held" }),
            ],
        });
        expect(rows.map((r) => r.key)).toEqual(["g", "b", "e", "u", "l"]);
    });

    it("is empty when nothing but asks is waiting, so the strip is not drawn", () => {
        expect(buildNeedsYouRows({ ...base, attention: [item({ kind: "ask" })] })).toEqual([]);
        expect(buildNeedsYouRows({ ...base, attention: [] })).toEqual([]);
        expect(buildNeedsYouRows({ ...base, attention: undefined as unknown as AttentionItem[] })).toEqual([]);
    });

    it("keeps the server's order rather than sorting by age", () => {
        const rows = buildNeedsYouRows({
            ...base,
            attention: [item({ key: "new", waitingsince: 9000 }), item({ key: "old", waitingsince: 1000 })],
        });
        expect(rows.map((r) => r.key)).toEqual(["new", "old"]);
    });
});

describe("buildNeedsYouRows — project scope", () => {
    const channelProject = new Map([
        ["c1", "alpha"],
        ["c2", "beta"],
    ]);
    const attention = [
        item({ key: "a1", channelid: "c1" }),
        item({ key: "b1", channelid: "c2" }),
        item({ key: "x1", channelid: "c-legacy" }),
        item({ key: "n1", channelid: "" }),
    ];

    it("shows every item under all projects, including one whose channel resolves to no project", () => {
        const rows = buildNeedsYouRows({ ...base, channelProject, attention });
        expect(rows.map((r) => r.key)).toEqual(["a1", "b1", "x1", "n1"]);
    });

    it("scopes to the filtered project and drops what cannot be resolved", () => {
        const rows = buildNeedsYouRows({ ...base, channelProject, attention, filter: "alpha" });
        expect(rows.map((r) => r.key)).toEqual(["a1"]);
    });
});

describe("buildNeedsYouRows — the row", () => {
    it("carries the kind label, source, text and age stamp", () => {
        const [row] = buildNeedsYouRows({ ...base, attention: [item({ kind: "dag-gate", why: "2 of 5 done" })] });
        expect(row.kindLabel).toBe("Review task");
        expect(row.source).toBe("ship it");
        expect(row.text).toBe("approve t-1");
        expect(row.why).toBe("2 of 5 done");
        expect(row.waitingSince).toBe(1000);
        expect(row.tone).toBe("asking");
    });

    it("labels each kind and marks a blocked task as the one in error", () => {
        const labels = (kind: string) => buildNeedsYouRows({ ...base, attention: [item({ kind })] })[0];
        expect(labels("dag-blocked").kindLabel).toBe("Blocked task");
        expect(labels("dag-blocked").tone).toBe("error");
        expect(labels("run-unverified").kindLabel).toBe("Run to confirm");
        expect(labels("run-land-held").kindLabel).toBe("Run to land");
        expect(labels("escalation").kindLabel).toBe("Escalation");
        expect(labels("escalation").tone).toBe("asking");
    });

    it("reads no waiting-since stamp as no age", () => {
        const [row] = buildNeedsYouRows({ ...base, attention: [item({ waitingsince: 0 })] });
        expect(row.waitingSince).toBeNull();
    });

    it("offers the button the Brief's Waiting row offers", () => {
        const act = (over: Partial<AttentionItem>) => buildNeedsYouRows({ ...base, attention: [item(over)] })[0].act;
        expect(act({ kind: "dag-gate" })).toEqual({ label: "Approve", kind: "approve-dag" });
        expect(act({ kind: "dag-blocked", retry: true })).toEqual({ label: "Retry", kind: "retry-dag" });
        expect(act({ kind: "run-unverified", taskid: "" })).toEqual({ label: "Accept", kind: "ack-run" });
        expect(act({ kind: "run-land-held", taskid: "" })).toEqual({ label: "Land again", kind: "land-run" });
    });

    // the strip's Land anyway: a hold made by unsaved edits to the run's files, the files its press keeps on its run
    it("offers Land anyway on a land held by unsaved edits, and hands the runner the files to carry", () => {
        const reason = "the checkout has unstaged edits to files the run changes: src/app.ts";
        const [row] = buildNeedsYouRows({
            ...base,
            attention: [item({ kind: "run-land-held", taskid: "", reason, overlap: ["src/app.ts"] })],
        });
        expect(row.act).toEqual({ label: "Land anyway", kind: "force-land" });
        expect(row.run.reason).toBe(reason);
        expect(row.run.overlap).toEqual(["src/app.ts"]);
    });

    it("keeps Land again on staged changes and Land anyway, with no files, on a failed final stage", () => {
        const act = (over: Partial<AttentionItem>) =>
            buildNeedsYouRows({ ...base, attention: [item({ kind: "run-land-held", taskid: "", ...over })] })[0];
        expect(act({ reason: "the checkout has staged changes: src/app.ts" }).act).toEqual({
            label: "Land again",
            kind: "land-run",
        });
        expect(act({ reason: "the checkout has staged changes: src/app.ts" }).run.overlap).toBeUndefined();
        expect(act({ reason: "the final stage failed" }).act).toEqual({ label: "Land anyway", kind: "force-land" });
        expect(act({ reason: "the final stage failed" }).run.overlap).toBeUndefined();
        // an overlap on any other kind is not read
        const [other] = buildNeedsYouRows({
            ...base,
            attention: [item({ kind: "run-unverified", taskid: "", overlap: ["src/app.ts"] })],
        });
        expect(other.run.overlap).toBeUndefined();
        expect(other.act.kind).toBe("ack-run");
    });

    it("only opens what needs a judgment rather than a button", () => {
        const act = (over: Partial<AttentionItem>) => buildNeedsYouRows({ ...base, attention: [item(over)] })[0].act;
        expect(act({ kind: "dag-gate", taskid: "" }).kind).toBe("open");
        expect(act({ kind: "dag-blocked", retry: false }).kind).toBe("open");
        expect(act({ kind: "escalation" }).kind).toBe("open");
    });

    it("hands the runner the ids the act needs", () => {
        const [row] = buildNeedsYouRows({ ...base, attention: [item({ kind: "dag-blocked", retry: true })] });
        expect(row.run).toEqual({
            wireKind: "dag-blocked",
            channelId: "c1",
            runId: "r1",
            taskId: "t-1",
            retry: true,
            source: "ship it",
            title: "approve t-1",
        });
    });

    it("opens the run in its channel, as Jarvis's Open does", () => {
        const [row] = buildNeedsYouRows({ ...base, attention: [item({})] });
        expect(row.open).toEqual({ kind: "channel", channelId: "c1", runId: "r1" });
    });

    it("opens the channel alone when the item names no run, and nothing when it names no channel", () => {
        const rows = buildNeedsYouRows({
            ...base,
            attention: [item({ key: "a", runid: "" }), item({ key: "b", channelid: "", runid: "" })],
        });
        expect(rows[0].open).toEqual({ kind: "channel", channelId: "c1", runId: null });
        expect(rows[1].open).toBeNull();
    });
});

describe("escalationAgent", () => {
    const esc = item({ kind: "escalation", key: "esc:m1" });

    it("joins through the card's worker tab", () => {
        const found = escalationAgent(
            esc,
            [escalationMsg("m1", {})],
            [agent({ id: "other", blockId: "bx" }), agent({})]
        );
        expect(found?.id).toBe("t1");
    });

    it("falls back to the ask's block when the card names no worker", () => {
        const found = escalationAgent(
            esc,
            [escalationMsg("m1", { workerORef: "" })],
            [agent({ id: "t9", blockId: "b1" })]
        );
        expect(found?.id).toBe("t9");
    });

    it("finds nothing when the agent is no longer in the roster", () => {
        expect(escalationAgent(esc, [escalationMsg("m1", {})], [agent({ id: "t2", blockId: "b2" })])).toBeUndefined();
    });

    it("finds nothing when the card has left the channel's message window or is not an escalation", () => {
        expect(escalationAgent(esc, [escalationMsg("m2", {})], [agent({})])).toBeUndefined();
        expect(escalationAgent(esc, undefined, [agent({})])).toBeUndefined();
        expect(
            escalationAgent(item({ kind: "dag-gate", key: "esc:m1" }), [escalationMsg("m1", {})], [agent({})])
        ).toBeUndefined();
    });

    it("finds nothing for a card with no readable payload", () => {
        const bad = { ...escalationMsg("m1", {}), data: "not json" } as ChannelMessage;
        expect(escalationAgent(esc, [bad], [agent({})])).toBeUndefined();
    });
});

describe("buildNeedsYouRows — escalation", () => {
    const attention = [item({ kind: "escalation", key: "esc:m1", taskid: "" })];
    const channelMessages = { c1: [escalationMsg("m1", {})] };

    it("opens the asking agent's card when it is in the roster", () => {
        const [row] = buildNeedsYouRows({ ...base, attention, channelMessages, roster: [agent({})] });
        expect(row.open).toEqual({ kind: "agent", agentId: "t1" });
    });

    it("opens the run when the agent is not in the roster", () => {
        const [row] = buildNeedsYouRows({ ...base, attention, channelMessages, roster: [] });
        expect(row.open).toEqual({ kind: "channel", channelId: "c1", runId: "r1" });
    });

    it("only an escalation joins an agent: another kind with the same message id still opens its run", () => {
        const rows = buildNeedsYouRows({
            ...base,
            attention: [item({ kind: "run-unverified", key: "esc:m1", taskid: "" })],
            channelMessages,
            roster: [agent({})],
        });
        expect(rows[0].open).toEqual({ kind: "channel", channelId: "c1", runId: "r1" });
    });
});

describe("channelProjects", () => {
    const registry = { alpha: { path: "D:\\work\\alpha" }, beta: { path: "/home/me/beta/" }, nopath: {} };
    const ch = (oid: string, projectpath?: string) => ({ oid, name: oid, projectpath }) as Channel;

    it("names a channel by the registered project at its path, whichever way the path is spelled", () => {
        const out = channelProjects([ch("c1", "D:/work/alpha"), ch("c2", "/home/me/beta")], registry);
        expect(out.get("c1")).toBe("alpha");
        expect(out.get("c2")).toBe("beta");
    });

    it("leaves a channel with no path, or at an unregistered path, out", () => {
        const out = channelProjects([ch("c3"), ch("c4", "/elsewhere"), ch("c5", "")], registry);
        expect(out.size).toBe(0);
    });

    it("reads missing inputs as empty", () => {
        expect(channelProjects(null, registry).size).toBe(0);
        expect(channelProjects([ch("c1", "D:/work/alpha")], null).size).toBe(0);
    });
});

describe("stripAge", () => {
    it("reads a wait as the cockpit's other ages do", () => {
        expect(stripAge(1_000, 1_000 + 30_000)).toBe("just now");
        expect(stripAge(1_000, 1_000 + 5 * 60_000)).toBe("5m");
        expect(stripAge(1_000, 1_000 + 3 * 3_600_000)).toBe("3h");
    });

    it("is blank without a stamp", () => {
        expect(stripAge(null, 5000)).toBe("");
    });

    it("never reads a negative wait", () => {
        expect(stripAge(10_000, 1_000)).toBe("just now");
    });
});

describe("buildNeedsYouRows: a chunk that came due", () => {
    it("reads Due, opens its initiative, and offers Work on", () => {
        const due = item({
            kind: "chunk-due",
            key: "chunk-due:e1:m:2026-10-20",
            channelid: "",
            runid: "",
            taskid: "",
            oref: "effort:e1",
            text: "m",
        });
        const [row] = buildNeedsYouRows({
            attention: [due],
            filter: "all",
            channelProject: new Map(),
            channelMessages: {},
            roster: [],
        });
        expect(row.kindLabel).toBe("Due");
        expect(row.open).toEqual({ kind: "effort", effortId: "e1" });
        expect(row.act).toEqual({ label: "Work on", kind: "work-on" });
        // the agent Work on started is linked to the initiative: the same button now goes to it
        const [open] = buildNeedsYouRows({
            attention: [due],
            filter: "all",
            channelProject: new Map(),
            channelMessages: {},
            roster: [agent({ effortId: "e1", state: "idle" })],
        });
        expect(open.act).toEqual({ label: "Go to agent", kind: "work-on" });
    });
});

describe("buildNeedsYouRows: a plan to review", () => {
    const plan = item({
        kind: "plan-review",
        key: "plan-review:e1",
        channelid: "",
        runid: "",
        taskid: "",
        oref: "effort:e1",
        effortoid: "e1",
        text: "2 proposed",
    });
    const rowFor = (roster: AgentVM[]) =>
        buildNeedsYouRows({
            attention: [plan],
            filter: "all",
            channelProject: new Map(),
            channelMessages: {},
            roster,
        })[0];

    it("reads Plan to review, asks for you, and opens rather than acts", () => {
        const row = rowFor([]);
        expect(row.kindLabel).toBe("Plan to review");
        expect(row.tone).toBe("asking");
        expect(row.text).toBe("2 proposed");
        expect(row.act).toEqual({ label: "Open", kind: "open" });
    });

    it("opens the initiative when no agent is open on it", () => {
        expect(rowFor([agent({ id: "x", effortId: "e2" })]).open).toEqual({ kind: "effort", effortId: "e1" });
    });

    it("opens the agent when one is open on the initiative", () => {
        expect(rowFor([agent({ id: "t7", effortId: "e1", state: "idle" })]).open).toEqual({
            kind: "agent",
            agentId: "t7",
        });
    });
});

// the waiting bug reports are one row in three forms; the strip gives each its button, and Mở agent opens the holding agent
describe("buildNeedsYouRows: the waiting bug reports", () => {
    const reports = (over: Partial<AttentionItem> = {}) =>
        item({
            kind: "bug-reports",
            key: "bug-reports",
            channelid: "",
            runid: "",
            taskid: "",
            source: "arcterm",
            text: "2 báo lỗi arcterm chờ xử lý",
            action: "Xử lý",
            projectpath: "D:/work/arcterm",
            ...over,
        });
    const rowsOf = (attention: AttentionItem[], extra: Partial<Parameters<typeof buildNeedsYouRows>[0]> = {}) =>
        buildNeedsYouRows({ ...base, attention, ...extra });

    it("reads Báo lỗi and offers Xử lý once the repo is known", () => {
        const [row] = rowsOf([reports()]);
        expect(row.kindLabel).toBe("Báo lỗi");
        expect(row.tone).toBe("asking");
        expect(row.act).toEqual({ label: "Xử lý", kind: "process-reports" });
        expect(row.secondAct).toBeNull();
        expect(row.open).toBeNull();
        // the act is chosen from these two, so they ride on the row's run input
        expect(row.run).toMatchObject({ wireKind: "bug-reports", oref: "", projectPath: "D:/work/arcterm" });
    });

    it("offers Chọn thư mục… while no arcterm repo is known", () => {
        const [row] = rowsOf([reports({ text: "Không tìm thấy repo arcterm", projectpath: undefined })]);
        expect(row.act).toEqual({ label: "Chọn thư mục…", kind: "pick-repo" });
        expect(row.open).toBeNull();
    });

    it("offers Mở agent, which opens the agent that holds the reports, while one does", () => {
        const [row] = rowsOf([reports({ text: "Đang xử lý 2 báo lỗi", action: "Mở agent", oref: "agent:tab-9" })]);
        expect(row.act).toEqual({ label: "Mở agent", kind: "open" });
        // the agent need not be in the roster: its tab id rides in the item, so the button is never dead
        expect(row.open).toEqual({ kind: "agent", agentId: "tab-9" });
        expect(row.run).toMatchObject({ oref: "agent:tab-9" });
    });

    it("leaves oref and projectPath off the run of any other kind", () => {
        const [row] = rowsOf([item({ kind: "council", oref: "council:c1", projectpath: "D:/x", channelid: "" })]);
        expect(row.run.oref).toBeUndefined();
        expect(row.run.projectPath).toBeUndefined();
    });

    // the handling form carries the repo path, so a project filter keeps it; the no-repo form has none and shows
    // unfiltered only (it also shows in the Brief)
    it("scopes by the repo's project: the filtered row stays, the one with no repo does not", () => {
        const pathProject = projectsByPath({ arcterm: { path: "D:/work/arcterm" } });
        expect(rowsOf([reports()], { filter: "arcterm", pathProject })).toHaveLength(1);
        expect(rowsOf([reports()], { filter: "other", pathProject })).toHaveLength(0);
        expect(rowsOf([reports({ projectpath: undefined })], { filter: "arcterm", pathProject })).toHaveLength(0);
        expect(rowsOf([reports({ projectpath: undefined })], { filter: "all", pathProject })).toHaveLength(1);
    });
});

// a worker whose parent's tab is gone raised its answer as an item (pkg/jarvis/attention.go): it names no channel, and its
// oref is the worker's tab
describe("buildNeedsYouRows: an orphaned worker's answer", () => {
    const orphan = (over: Partial<AttentionItem> = {}): AttentionItem =>
        item({
            kind: "worker-orphan",
            key: "worker-orphan:tab-w",
            channelid: "",
            runid: "",
            taskid: "",
            oref: "tab:tab-w",
            source: "Write the notes",
            text: "Its parent ended: the notes are in docs/notes.md",
            action: "Acknowledge",
            ...over,
        });
    const rowsOf = (attention: AttentionItem[], extra: Partial<Parameters<typeof buildNeedsYouRows>[0]> = {}) =>
        buildNeedsYouRows({ ...base, attention, ...extra });

    it("reads Worker's parent ended and offers Acknowledge, which acts on the worker's tab", () => {
        const [row] = rowsOf([orphan()]);
        expect(row.kindLabel).toBe("Worker's parent ended");
        expect(row.tone).toBe("asking");
        expect(row.act).toEqual({ label: "Acknowledge", kind: "ack-orphan" });
        expect(row.secondAct).toBeNull();
        expect(row.run).toMatchObject({ wireKind: "worker-orphan", oref: "tab:tab-w" });
    });

    it("opens the worker's tab, which need not be in the roster", () => {
        expect(rowsOf([orphan()])[0].open).toEqual({ kind: "agent", agentId: "tab-w" });
    });

    it("is scoped by the worker's project while its tab is in the roster", () => {
        const roster = [agent({ id: "tab-w", state: "idle", project: "alpha" })];
        expect(rowsOf([orphan()], { filter: "alpha", roster })).toHaveLength(1);
        expect(rowsOf([orphan()], { filter: "beta", roster })).toHaveLength(0);
        // the item names no project of its own, so with its tab gone it shows under all only
        expect(rowsOf([orphan()], { filter: "alpha" })).toHaveLength(0);
        expect(rowsOf([orphan()], { filter: "all" })).toHaveLength(1);
    });
});

// a conductor's brakes raise three items (pkg/jarvis/attentioninitiative.go): each names no channel, its source is the
// initiative's title and its oref is the initiative, which the row opens
describe("buildNeedsYouRows: an initiative's conductor", () => {
    const initiative = (kind: string, over: Partial<AttentionItem> = {}): AttentionItem =>
        item({
            kind,
            key: `${kind}:e1`,
            channelid: "",
            runid: "",
            taskid: "",
            oref: "effort:e1",
            effortoid: "e1",
            source: "Nav rail",
            text: "4 chunks, twice the 2 planned",
            action: "Decide",
            ...over,
        });
    const rowsOf = (attention: AttentionItem[], extra: Partial<Parameters<typeof buildNeedsYouRows>[0]> = {}) =>
        buildNeedsYouRows({ ...base, attention, ...extra });

    it("reads Check-in and offers Keep going with Stop beside it, which both act on the initiative", () => {
        const [row] = rowsOf([initiative("initiative-checkin")]);
        expect(row.kindLabel).toBe("Check-in");
        expect(row.tone).toBe("asking");
        expect(row.source).toBe("Nav rail");
        expect(row.text).toBe("4 chunks, twice the 2 planned");
        expect(row.act).toEqual({ label: "Keep going", kind: "conductor-keep-going" });
        expect(row.secondAct).toEqual({ label: "Stop", kind: "conductor-stop" });
        expect(row.run).toMatchObject({ wireKind: "initiative-checkin", oref: "effort:e1", source: "Nav rail" });
        expect(row.open).toEqual({ kind: "effort", effortId: "e1" });
    });

    it("reads Initiative paused and offers Resume alone", () => {
        const [row] = rowsOf([initiative("initiative-paused", { text: "Paused", action: "Resume" })]);
        expect(row.kindLabel).toBe("Initiative paused");
        expect(row.act).toEqual({ label: "Resume", kind: "conductor-resume" });
        expect(row.secondAct).toBeNull();
        expect(row.open).toEqual({ kind: "effort", effortId: "e1" });
    });

    it("reads Initiative done and offers Acknowledge, with Report, which opens the initiative, beside it", () => {
        const [row] = rowsOf([initiative("initiative-done", { text: "Shipped the nav rail", action: "Acknowledge" })]);
        expect(row.kindLabel).toBe("Initiative done");
        expect(row.act).toEqual({ label: "Acknowledge", kind: "conductor-ack" });
        expect(row.secondAct).toEqual({ label: "Report", kind: "open" });
        expect(row.open).toEqual({ kind: "effort", effortId: "e1" });
    });

    it("reads Initiative to review and offers Merge, with Report, which opens the initiative, beside it", () => {
        const [row] = rowsOf([
            initiative("initiative-review", { text: "wave/init-e1 → main · 3 chunks", action: "Review" }),
        ]);
        expect(row.kindLabel).toBe("Initiative to review");
        expect(row.act).toEqual({ label: "Merge", kind: "conductor-merge" });
        expect(row.secondAct).toEqual({ label: "Report", kind: "open" });
        expect(row.run).toMatchObject({ wireKind: "initiative-review", oref: "effort:e1", source: "Nav rail" });
        expect(row.open).toEqual({ kind: "effort", effortId: "e1" });
    });

    it("opens rather than acts, and opens nowhere, when the item names no initiative", () => {
        for (const kind of ["initiative-checkin", "initiative-paused", "initiative-done", "initiative-review"]) {
            const [row] = rowsOf([initiative(kind, { oref: "" })]);
            expect(row.act).toEqual({ label: "Open", kind: "open" });
            expect(row.secondAct).toBeNull();
            expect(row.open).toBeNull();
        }
    });

    it("shows an item of an initiative with no project under all only", () => {
        expect(rowsOf([initiative("initiative-checkin")], { filter: "all" })).toHaveLength(1);
        expect(rowsOf([initiative("initiative-checkin")], { filter: "alpha" })).toHaveLength(0);
    });
});

// an item read off an initiative names no channel; the server gives it the initiative's registry name in `project`
// (pkg/jarvis: attentioninitiative.go for the conductor kinds, attention.go for chunk-due and plan-review)
describe("buildNeedsYouRows: an initiative item's own project", () => {
    const initiativeItem = (kind: string, project: string | undefined, key = `${kind}:e1`): AttentionItem =>
        item({
            kind,
            key,
            channelid: "",
            runid: "",
            taskid: "",
            oref: "effort:e1",
            effortoid: "e1",
            source: "Nav rail",
            text: "4 chunks, twice the 2 planned",
            action: "Decide",
            ...(project !== undefined ? { project } : {}),
        });
    const rowsOf = (
        attention: AttentionItem[],
        filter: string,
        extra: Partial<Parameters<typeof buildNeedsYouRows>[0]> = {}
    ) => buildNeedsYouRows({ ...base, attention, filter, ...extra }).map((r) => r.key);

    it.each(["initiative-checkin", "chunk-due"])("scopes a %s by its project under a one-project filter", (kind) => {
        const attention = [initiativeItem(kind, "arcterm", "mine"), initiativeItem(kind, "other", "theirs")];
        expect(rowsOf(attention, "arcterm")).toEqual(["mine"]);
        expect(rowsOf(attention, "other")).toEqual(["theirs"]);
    });

    it.each(["initiative-checkin", "chunk-due"])("shows a %s of every project under all", (kind) => {
        const attention = [initiativeItem(kind, "arcterm", "mine"), initiativeItem(kind, "other", "theirs")];
        expect(rowsOf(attention, "all")).toEqual(["mine", "theirs"]);
    });

    it.each([
        "initiative-checkin",
        "initiative-paused",
        "initiative-done",
        "initiative-review",
        "chunk-due",
        "plan-review",
    ])("scopes a %s by its project", (kind) => {
        const attention = [initiativeItem(kind, "arcterm")];
        expect(rowsOf(attention, "arcterm")).toHaveLength(1);
        expect(rowsOf(attention, "other")).toHaveLength(0);
    });

    it("leaves an item with no project out of a one-project filter, and shows it under all", () => {
        const attention = [initiativeItem("initiative-paused", undefined), initiativeItem("chunk-due", "")];
        expect(rowsOf(attention, "arcterm")).toEqual([]);
        expect(rowsOf(attention, "all")).toHaveLength(2);
    });

    it("reads the item's project before its folder and its channel", () => {
        const pathProject = new Map([["/work/beta", "beta"]]);
        const both = { ...initiativeItem("initiative-checkin", "alpha"), projectpath: "/work/beta" };
        expect(rowsOf([both], "alpha", { pathProject })).toHaveLength(1);
        expect(rowsOf([both], "beta", { pathProject })).toHaveLength(0);
        const withChannel = { ...initiativeItem("chunk-due", "alpha"), channelid: "c2" };
        const channelProject = new Map([["c2", "beta"]]);
        expect(rowsOf([withChannel], "alpha", { channelProject })).toHaveLength(1);
        expect(rowsOf([withChannel], "beta", { channelProject })).toHaveLength(0);
    });

    it("reads an orphaned worker's own project before the item's", () => {
        const orphan = item({
            kind: "worker-orphan",
            key: "worker-orphan:tab-w",
            channelid: "",
            runid: "",
            taskid: "",
            oref: "tab:tab-w",
            project: "alpha",
        });
        const roster = [agent({ id: "tab-w", state: "idle", project: "beta" })];
        expect(rowsOf([orphan], "beta", { roster })).toHaveLength(1);
        expect(rowsOf([orphan], "alpha", { roster })).toHaveLength(0);
    });

    // an orphan whose tab is asleep or gone from the roster is scoped by the folder the server names
    // (pkg/jarvis/attention.go workerOrphanItems: the worker's main checkout), not hidden by every project filter
    it("scopes an orphaned worker off the roster by its project folder", () => {
        const orphan = item({
            kind: "worker-orphan",
            key: "worker-orphan:tab-w",
            channelid: "",
            runid: "",
            taskid: "",
            oref: "tab:tab-w",
            projectpath: "/work/beta",
        });
        const pathProject = new Map([["/work/beta", "beta"]]);
        expect(rowsOf([orphan], "beta", { roster: [], pathProject })).toHaveLength(1);
        expect(rowsOf([orphan], "alpha", { roster: [], pathProject })).toHaveLength(0);
    });
});

describe("kindLabel", () => {
    it("returns the strip's own word for a kind it labels", () => {
        expect(kindLabel("dag-gate", "Review")).toBe("Review task");
        expect(kindLabel("escalation", "Answer")).toBe("Escalation");
        expect(kindLabel("run-land-held", "Land")).toBe("Run to land");
    });

    it("returns the fallback for a kind the strip has no label for", () => {
        expect(kindLabel("ask", "Answer")).toBe("Answer");
        expect(kindLabel("no-such-kind", "Look")).toBe("Look");
    });

    it("agrees with the label a row carries", () => {
        const [row] = buildNeedsYouRows({ ...base, attention: [item({ kind: "dag-blocked" })] });
        expect(kindLabel("dag-blocked", "x")).toBe(row.kindLabel);
    });
});

describe("buildNeedsYouRows: a blocked queue entry", () => {
    const blocked = item({
        kind: "run-queue-blocked",
        key: "run-queue-blocked:q-1a2b",
        channelid: "",
        runid: "",
        taskid: "",
        queueid: "q-1a2b",
        source: "Learned additions",
        text: "Did not start: Rail chắt lọc was held: dirty",
        action: "Start",
    });

    it("reads Run to start and offers Start now with Remove beside it", () => {
        const [row] = buildNeedsYouRows({ ...base, attention: [blocked] });
        expect(row.kindLabel).toBe("Run to start");
        expect(row.tone).toBe("asking");
        expect(row.text).toBe("Did not start: Rail chắt lọc was held: dirty");
        expect(row.act).toEqual({ label: "Start now", kind: "start-queued" });
        expect(row.secondAct).toEqual({ label: "Remove", kind: "remove-queued" });
        expect(row.open).toBeNull();
    });

    it("hands the runner the queue id", () => {
        const [row] = buildNeedsYouRows({ ...base, attention: [blocked] });
        expect(row.run).toMatchObject({ wireKind: "run-queue-blocked", queueId: "q-1a2b", runId: null });
    });

    it("gives every other kind no second act", () => {
        const rows = buildNeedsYouRows({
            ...base,
            attention: [
                item({ key: "g", kind: "dag-gate" }),
                item({ key: "b", kind: "dag-blocked", retry: true }),
                item({ key: "e", kind: "escalation" }),
                item({ key: "u", kind: "run-unverified" }),
                item({ key: "l", kind: "run-land-held" }),
            ],
        });
        expect(rows.map((r) => r.secondAct)).toEqual([null, null, null, null, null]);
    });
});

describe("buildNeedsYouRows: a learned rule", () => {
    const learn = item({
        kind: "learn-proposal",
        key: "learn:skill:notes#short",
        learnid: "skill:notes#short",
        channelid: "",
        runid: "",
        taskid: "",
        source: "Skill · notes",
        text: "keep notes short",
        action: "Accept",
        why: "“too long” · “shorter please”",
    });

    it("carries the learn id, the rule text, its source and its quotes, and opens nothing", () => {
        const [row] = buildNeedsYouRows({ ...base, attention: [learn] });
        expect(row.kindLabel).toBe("Learned rule");
        expect(row.learnId).toBe("skill:notes#short");
        expect(row.text).toBe("keep notes short");
        expect(row.source).toBe("Skill · notes");
        expect(row.why).toBe("“too long” · “shorter please”");
        expect(row.open).toBeNull();
    });

    it("leaves learnId null on every other kind", () => {
        const [row] = buildNeedsYouRows({ ...base, attention: [item({ kind: "dag-gate" })] });
        expect(row.learnId).toBeNull();
    });

    it("is not hidden by a project filter, since a learning is tied to no channel", () => {
        const rows = buildNeedsYouRows({
            ...base,
            channelProject: new Map([["c1", "alpha"]]),
            attention: [learn, item({ key: "g", channelid: "c-other" })],
            filter: "alpha",
        });
        expect(rows.map((r) => r.key)).toEqual(["learn:skill:notes#short"]);
    });
});

describe("buildNeedsYouRows: a project's Overview", () => {
    const attention = [
        item({ key: "mine", kind: "run-land-held", channelid: "c-mine" }),
        item({ key: "theirs", kind: "run-land-held", channelid: "c-theirs" }),
        item({ key: "learn:skill:notes#k", kind: "learn-proposal", channelid: "", learnid: "skill:notes#k" }),
    ];
    const channelProject = new Map([
        ["c-mine", "arc"],
        ["c-theirs", "other"],
    ]);

    it("keeps the project's held run and leaves another project's out", () => {
        const rows = buildNeedsYouRows({ ...base, attention, channelProject, filter: "arc", learn: false });
        expect(rows.map((r) => r.key)).toEqual(["mine"]);
    });

    it("leaves learned rules out when told to, and keeps them by default, as the Cockpit does", () => {
        const keys = (learn?: boolean) =>
            buildNeedsYouRows({ ...base, attention, channelProject, filter: "arc", learn }).map((r) => r.key);
        expect(keys(false)).not.toContain("learn:skill:notes#k");
        expect(keys(undefined)).toContain("learn:skill:notes#k");
    });
});

describe("whyLines", () => {
    const row = (wireKind: string, why: string) => ({ why, run: { wireKind } as StripRow["run"] });

    it("lists each thing a run left unverified, without the prefix or the wsh runs ack hint", () => {
        const why =
            "Not verified: the CDP scenario could not start; the packaged build. Once read, accept it with `wsh runs ack r-1`.";
        expect(whyLines(row("run-unverified", why))).toEqual([
            "the CDP scenario could not start",
            "the packaged build",
        ]);
    });

    it("keeps one reason as one line", () => {
        const why = "Not verified: Final exited 3. Once read, accept it with `wsh runs ack r-1`.";
        expect(whyLines(row("run-unverified", why))).toEqual(["Final exited 3"]);
    });

    it("keeps any other kind's why whole, and gives nothing for none", () => {
        expect(whyLines(row("dag-gate", "a; b."))).toEqual(["a; b."]);
        expect(whyLines(row("run-unverified", "  "))).toEqual([]);
    });
});

describe("foldNeedsYouRows", () => {
    const rows = (kinds: string[]) =>
        buildNeedsYouRows({
            ...base,
            attention: kinds.map((kind, i) => item({ key: `k${i}`, kind })),
        });

    it("leaves two of a kind as rows", () => {
        const out = foldNeedsYouRows(rows(["run-unverified", "run-unverified"]));
        expect(out.map((e) => e.kind)).toEqual(["row", "row"]);
    });

    it("folds three of a kind into one group where the first stood", () => {
        const out = foldNeedsYouRows(rows(["dag-gate", "run-unverified", "run-unverified", "run-unverified"]));
        expect(out.map((e) => e.kind)).toEqual(["row", "group"]);
        const g = out[1];
        expect(g.kind === "group" && g.rows.map((r) => r.key)).toEqual(["k1", "k2", "k3"]);
        expect(g.kind === "group" && g.kindLabel).toBe("Run to confirm");
    });

    it("never folds a learned rule", () => {
        const learn = (i: number) =>
            item({ key: `learn:skill:notes#${i}`, kind: "learn-proposal", channelid: "", learnid: `skill:notes#${i}` });
        const out = foldNeedsYouRows(buildNeedsYouRows({ ...base, attention: [learn(1), learn(2), learn(3)] }));
        expect(out.map((e) => e.kind)).toEqual(["row", "row", "row"]);
    });
});

describe("groupAge", () => {
    const day = 86_400_000;
    const now = 10 * day;
    const at = (...since: (number | null)[]) => since.map((waitingSince) => ({ waitingSince }));

    it("reads newest to oldest, the unit once when both share it", () => {
        expect(groupAge(at(now - 4 * day, now - 5 * day), now)).toBe("4–5d");
    });

    it("keeps both units when they differ", () => {
        expect(groupAge(at(now - 3 * 3_600_000, now - 2 * day), now)).toBe("3h–2d");
    });

    it("reads one age when they read the same, and skips rows with no age", () => {
        expect(groupAge(at(now - 5 * day, now - 5 * day - 1000, null), now)).toBe("5d");
        expect(groupAge(at(null), now)).toBe("");
    });
});

describe("buildNeedsYouRows: a council waiting on you", () => {
    const council = item({
        kind: "council",
        key: "council:c1",
        channelid: "",
        runid: "",
        taskid: "",
        oref: "council:c1",
        projectpath: "D:\\work\\alpha",
        source: "",
        text: "Council waiting on you: Rail apps",
        action: "Open",
    });
    const pathProject = projectsByPath({ alpha: { path: "D:/work/alpha/" }, beta: { path: "/home/me/beta" } });
    const rowsFor = (filter: string, at: Map<string, string> = pathProject) =>
        buildNeedsYouRows({ ...base, attention: [council], filter, pathProject: at });

    it("reads Council, opens its discussion, and offers Open", () => {
        const [row] = rowsFor("all");
        expect(row.kindLabel).toBe("Council");
        expect(row.tone).toBe("asking");
        expect(row.open).toEqual({ kind: "council", councilId: "c1" });
        expect(row.act).toEqual({ label: "Open", kind: "open" });
    });

    it("is scoped by its project folder, whichever way the path is spelled", () => {
        expect(rowsFor("alpha").map((r) => r.key)).toEqual(["council:c1"]);
        expect(rowsFor("beta")).toEqual([]);
    });

    it("drops out under a project filter when its folder is no registered project", () => {
        expect(rowsFor("alpha", new Map())).toEqual([]);
        expect(buildNeedsYouRows({ ...base, attention: [council], filter: "alpha" })).toEqual([]);
        expect(rowsFor("all", new Map())).toHaveLength(1);
    });

    it("opens nothing when its oref names no council", () => {
        const bare = { ...council, oref: "council:" } as AttentionItem;
        expect(buildNeedsYouRows({ ...base, attention: [bare], pathProject })[0].open).toBeNull();
    });
});

describe("buildNeedsYouRows: the ideas from your sessions", () => {
    const ideas = item({
        kind: "session-ideas",
        key: "session-ideas",
        channelid: "",
        runid: "",
        taskid: "",
        source: "Session ideas",
        text: "3 ideas from your sessions, waiting 8 days",
        why: "one · two · three",
        action: "Review",
    });
    const rowsFor = (filter = "all") => buildNeedsYouRows({ ...base, attention: [ideas], filter });

    it("reads Ideas, opens the sessionideas address, and offers Review with Next week beside it", () => {
        const [row] = rowsFor();
        expect(row.kindLabel).toBe("Ideas");
        expect(row.tone).toBe("asking");
        expect(row.open).toEqual({ kind: "sessionideas" });
        expect(row.act).toEqual({ label: "Review", kind: "open" });
        expect(row.secondAct).toEqual({ label: "Next week", kind: "snooze-ideas" });
        expect(row.why).toBe("one · two · three");
    });

    it("is not dropped for being an unknown kind", () => {
        expect(rowsFor().map((r) => r.key)).toEqual(["session-ideas"]);
    });
});

describe("buildNeedsYouRows: the Clean Slate in force", () => {
    const slate = item({
        kind: "clean-slate",
        key: "clean-slate",
        channelid: "",
        runid: "",
        taskid: "",
        source: "Clean Slate",
        text: "2 runs paused, 5 agents asleep",
        why: "1 checkout with uncommitted files",
        action: "Resume",
        oref: "cleanslate",
    });

    it("reads Clean Slate, opens its report, and offers Resume", () => {
        const [row] = buildNeedsYouRows({ ...base, attention: [slate] });
        expect(row.kindLabel).toBe("Clean Slate");
        expect(row.open).toEqual({ kind: "cleanslate" });
        expect(row.act).toEqual({ label: "Resume", kind: "resume-cleanslate" });
        expect(row.secondAct).toBeNull();
    });
});

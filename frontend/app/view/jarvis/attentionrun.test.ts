// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from "vitest";

const dagAction = vi.fn();
const ackRun = vi.fn();
const landAgain = vi.fn();
const confirmForceLand = vi.fn();
const loadAttention = vi.fn();
const startNow = vi.fn();
const removeQueued = vi.fn();
const pushModal = vi.fn();
const sessionIdeasMark = vi.fn();
const resumeCleanSlate = vi.fn();
const ackOrphan = vi.fn();
const conductorAct = vi.fn();
const merge = vi.fn();
const loadBriefing = vi.fn();
const loadSummaries = vi.fn();

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        AgentsAckOrphanCommand: (...a: any[]) => ackOrphan(...a),
        EffortConductorActCommand: (...a: any[]) => conductorAct(...a),
        EffortMergeCommand: (...a: any[]) => merge(...a),
        DagActionCommand: (...a: any[]) => dagAction(...a),
        SessionIdeasMarkCommand: (...a: any[]) => sessionIdeasMark(...a),
        AckRunCommand: (...a: any[]) => ackRun(...a),
        RunQueueStartNowCommand: (...a: any[]) => startNow(...a),
        RunQueueRemoveCommand: (...a: any[]) => removeQueued(...a),
    },
}));
vi.mock("@/app/store/modalmodel", () => ({
    modalsModel: { pushModal: (...a: any[]) => pushModal(...a) },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/cockpit/cleanslateactions", () => ({ resumeCleanSlate: (...a: any[]) => resumeCleanSlate(...a) }));
vi.mock("@/app/view/agents/attentionstore", () => ({ loadAttention: (...a: any[]) => loadAttention(...a) }));
vi.mock("./briefingstore", () => ({ loadBriefingAsync: (...a: any[]) => loadBriefing(...a) }));
vi.mock("@/app/view/agents/conductorsummarystore", () => ({
    loadConductorSummaries: (...a: any[]) => loadSummaries(...a),
}));
vi.mock("./landrun", () => ({
    landAgain: (...a: any[]) => landAgain(...a),
    confirmForceLand: (...a: any[]) => confirmForceLand(...a),
}));

import { DAG_ACTION_TIMEOUT_MS } from "../orchestrate/dagsend";
import { attentionAct, attentionSecondAct } from "./attentionact";
import {
    attentionActFace,
    attentionDoneText,
    MERGE_RPC_TIMEOUT_MS,
    runAttentionAct,
    START_NOW_TIMEOUT_MS,
    type AttentionRunRow,
} from "./attentionrun";

const row = (over: Partial<AttentionRunRow> = {}): AttentionRunRow => ({
    wireKind: "dag-gate",
    channelId: "ch1",
    runId: "r1",
    taskId: "t-1",
    retry: false,
    source: "ship the thing",
    title: "approve the plan",
    ...over,
});

const feedback = () => ({ done: vi.fn(), fail: vi.fn() });

afterEach(() => vi.resetAllMocks());

describe("attentionDoneText", () => {
    it("names the task and the run for an approve", () => {
        expect(attentionDoneText("approve-dag", row())).toBe("Approved t-1 · ship the thing");
    });

    it("falls back to the title when the item names no source", () => {
        expect(attentionDoneText("approve-dag", row({ source: "" }))).toBe("Approved t-1 · approve the plan");
        expect(attentionDoneText("ack-run", row({ source: "" }))).toBe("Accepted · approve the plan");
    });

    it("keeps each act's own verb", () => {
        expect(attentionDoneText("retry-dag", row())).toBe("Retrying t-1");
        expect(attentionDoneText("ack-run", row())).toBe("Accepted · ship the thing");
        expect(attentionDoneText("land-run", row())).toBe("Landed · ship the thing");
        expect(attentionDoneText("start-queued", row())).toBe("Started · ship the thing");
        expect(attentionDoneText("remove-queued", row())).toBe("Removed · ship the thing");
        expect(attentionDoneText("ack-orphan", row())).toBe("Acknowledged · ship the thing");
    });
});

describe("attentionActFace", () => {
    const r = { runId: "r1", taskId: "t-1" };
    it("says the pressed action is on its way, from whichever view it was pressed", () => {
        const retry = { kind: "retry-dag", label: "Retry" };
        expect(attentionActFace(retry, r, {})).toEqual({ label: "Retry", waiting: false });
        expect(attentionActFace(retry, r, { "r1:t-1": "retry" })).toEqual({ label: "Retrying…", waiting: true });
        // another action on the same task holds this one too, under its own name
        expect(attentionActFace(retry, r, { "r1:t-1": "skip" })).toEqual({ label: "Retry", waiting: true });
        expect(attentionActFace(retry, r, { "r1:t-2": "retry" }).waiting).toBe(false);
    });
    it("leaves an act that is not on a task alone", () => {
        expect(attentionActFace({ kind: "open", label: "Open" }, r, { "r1:t-1": "retry" })).toEqual({
            label: "Open",
            waiting: false,
        });
    });
});

describe("runAttentionAct", () => {
    it("sends a second press on the same task nowhere, and says the first is on its way", async () => {
        let answer: () => void = () => {};
        dagAction.mockReturnValueOnce(new Promise<void>((res) => (answer = res)));
        const r = row({ taskId: "t-7" });
        const calls = dagAction.mock.calls.length;
        const first = runAttentionAct(attentionAct(r), r, feedback());
        const second = feedback();
        await runAttentionAct(attentionAct(r), r, second);
        expect(dagAction.mock.calls.length).toBe(calls + 1);
        expect(second.done).toHaveBeenCalledWith("t-7 is already on its way");
        answer();
        await first;
    });

    it("approves the exact task the server named, then reloads the list and says so", async () => {
        const fb = feedback();
        const r = row();
        await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(true);
        expect(dagAction).toHaveBeenCalledWith(
            expect.anything(),
            { channelid: "ch1", runid: "r1", taskid: "t-1", action: "approve" },
            { timeout: DAG_ACTION_TIMEOUT_MS }
        );
        expect(loadAttention).toHaveBeenCalledTimes(1);
        expect(fb.done).toHaveBeenCalledWith("Approved t-1 · ship the thing");
        expect(fb.fail).not.toHaveBeenCalled();
    });

    it("retries a failed task", async () => {
        const fb = feedback();
        const r = row({ wireKind: "dag-blocked", retry: true });
        await runAttentionAct(attentionAct(r), r, fb);
        expect(dagAction).toHaveBeenCalledWith(
            expect.anything(),
            { channelid: "ch1", runid: "r1", taskid: "t-1", action: "retry" },
            { timeout: DAG_ACTION_TIMEOUT_MS }
        );
        expect(fb.done).toHaveBeenCalledWith("Retrying t-1");
    });

    it("accepts an unverified run", async () => {
        const fb = feedback();
        const r = row({ wireKind: "run-unverified", taskId: "" });
        await runAttentionAct(attentionAct(r), r, fb);
        expect(ackRun).toHaveBeenCalledWith(expect.anything(), { channelid: "ch1", runid: "r1" });
        expect(fb.done).toHaveBeenCalledWith("Accepted · ship the thing");
    });

    // the worker's tab rides in the item's oref; the call names it, the list reloads, and the row says so
    it("acknowledges an orphaned worker's answer on the tab its item names", async () => {
        const fb = feedback();
        const r = row({ wireKind: "worker-orphan", channelId: "", runId: null, taskId: "", oref: "tab:aaaa1111-bbbb" });
        await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(true);
        expect(ackOrphan).toHaveBeenCalledWith(expect.anything(), { tab: "aaaa1111-bbbb" });
        expect(loadAttention).toHaveBeenCalledTimes(1);
        expect(fb.done).toHaveBeenCalledWith("Acknowledged · ship the thing");
        expect(fb.fail).not.toHaveBeenCalled();
    });

    it("reports a refused acknowledge and leaves the item in the list", async () => {
        ackOrphan.mockRejectedValue(new Error("not an orphan"));
        const fb = feedback();
        const r = row({ wireKind: "worker-orphan", channelId: "", runId: null, taskId: "", oref: "tab:aaaa1111-bbbb" });
        await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(false);
        expect(fb.fail).toHaveBeenCalledWith("not an orphan");
        expect(fb.done).not.toHaveBeenCalled();
        expect(loadAttention).not.toHaveBeenCalled();
    });

    it("lands a held run again", async () => {
        landAgain.mockResolvedValue({ failed: false, text: "Landed." });
        const fb = feedback();
        const r = row({ wireKind: "run-land-held", taskId: "" });
        await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(true);
        expect(landAgain).toHaveBeenCalledWith("ch1", "r1", false, undefined);
        expect(fb.done).toHaveBeenCalledWith("Landed · ship the thing");
        expect(confirmForceLand).not.toHaveBeenCalled();
    });

    // a failed final stage: Land anyway asks first, and only the confirm lands, forced
    it("lands a final-failed hold anyway only once the person confirms", async () => {
        landAgain.mockResolvedValue({ failed: false, text: "Landed." });
        loadAttention.mockResolvedValue(undefined);
        const fb = feedback();
        const r = row({ wireKind: "run-land-held", taskId: "", reason: "the final stage failed" });
        await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(false);
        expect(landAgain).not.toHaveBeenCalled();
        // no overlap: today's confirm, and a press that carries nothing
        expect(confirmForceLand).toHaveBeenCalledWith("ship the thing", undefined, expect.any(Function));
        confirmForceLand.mock.calls[0][2]();
        await vi.waitFor(() => expect(fb.done).toHaveBeenCalledWith("Landed · ship the thing"));
        expect(landAgain).toHaveBeenCalledWith("ch1", "r1", true, undefined);
    });

    // a hold made by unsaved edits: the confirm names the files, and the press that follows carries the same list
    it("lands an overlap hold anyway only once the person confirms, carrying the files the confirm named", async () => {
        landAgain.mockResolvedValue({ failed: false, text: "Landed." });
        loadAttention.mockResolvedValue(undefined);
        const fb = feedback();
        const overlap = ["src/app.ts", "src/util.ts"];
        const r = row({
            wireKind: "run-land-held",
            taskId: "",
            reason: "the checkout has unstaged edits to files the run changes: src/app.ts, src/util.ts",
            overlap,
        });
        expect(attentionAct(r)).toEqual({ label: "Land anyway", kind: "force-land" });
        await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(false);
        expect(landAgain).not.toHaveBeenCalled();
        expect(confirmForceLand).toHaveBeenCalledWith("ship the thing", overlap, expect.any(Function));
        confirmForceLand.mock.calls[0][2]();
        await vi.waitFor(() => expect(fb.done).toHaveBeenCalledWith("Landed · ship the thing"));
        expect(landAgain).toHaveBeenCalledWith("ch1", "r1", true, overlap);
    });

    // a clash holds the land again: the feedback carries the reason, never "Landed"
    it("reports a Land anyway that held on a clash as a failure carrying the reason", async () => {
        landAgain.mockResolvedValue({
            failed: true,
            text: "Still held: the checkout has unstaged edits to files the run changes: src/app.ts (does not merge cleanly)",
        });
        const fb = feedback();
        const r = row({ wireKind: "run-land-held", taskId: "", reason: "x", overlap: ["src/app.ts"] });
        await runAttentionAct(attentionAct(r), r, fb);
        confirmForceLand.mock.calls[0][2]();
        await vi.waitFor(() => expect(fb.fail).toHaveBeenCalledTimes(1));
        expect(fb.fail.mock.calls[0][0]).toMatch(/does not merge cleanly/);
        expect(fb.done).not.toHaveBeenCalled();
    });

    // the server queues a land behind another of its project: the retry went through, but nothing landed yet
    it("says a land put in line is in line, never Landed", async () => {
        const text = "In line to land. It lands by itself when its turn comes.";
        landAgain.mockResolvedValue({ failed: false, pending: true, text });
        const fb = feedback();
        const r = row({ wireKind: "run-land-held", taskId: "" });
        await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(true);
        expect(fb.done).toHaveBeenCalledWith(text);
        expect(fb.fail).not.toHaveBeenCalled();
    });

    // a held answer is not an rpc error, so it is read as one here: the feedback must carry the reason, never "Landed"
    it("reports a land that stays held as a failure carrying the reason", async () => {
        landAgain.mockResolvedValue({ failed: true, text: "Still held: verify failed" });
        const fb = feedback();
        const r = row({ wireKind: "run-land-held", taskId: "" });
        await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(false);
        expect(fb.fail).toHaveBeenCalledWith("Still held: verify failed");
        expect(fb.done).not.toHaveBeenCalled();
    });

    it("reports a refused call and leaves the list as it was", async () => {
        dagAction.mockRejectedValue(new Error("the task is not at a gate"));
        const fb = feedback();
        const r = row();
        await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(false);
        expect(fb.fail).toHaveBeenCalledWith("the task is not at a gate");
        expect(fb.done).not.toHaveBeenCalled();
        expect(loadAttention).not.toHaveBeenCalled();
    });

    describe("a blocked queue entry", () => {
        const queued = (over: Partial<AttentionRunRow> = {}) =>
            row({ wireKind: "run-queue-blocked", channelId: "", runId: null, taskId: "", queueId: "q-1a2b", ...over });

        it("starts the entry now, with the time a start takes, then reloads the list and says so", async () => {
            const fb = feedback();
            const r = queued();
            await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(true);
            expect(startNow).toHaveBeenCalledWith(
                expect.anything(),
                { id: "q-1a2b" },
                { timeout: START_NOW_TIMEOUT_MS }
            );
            expect(START_NOW_TIMEOUT_MS).toBeGreaterThanOrEqual(180_000);
            expect(loadAttention).toHaveBeenCalledTimes(1);
            expect(fb.done).toHaveBeenCalledWith("Started · ship the thing");
        });

        // the server answers "another queued run is starting; try again in a moment" while it starts another entry:
        // the person reads it, and the row stays as it was
        it("shows the server's refusal as the error and leaves the row", async () => {
            startNow.mockRejectedValue(new Error("another queued run is starting; try again in a moment"));
            const fb = feedback();
            const r = queued();
            await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(false);
            expect(fb.fail).toHaveBeenCalledWith("another queued run is starting; try again in a moment");
            expect(fb.done).not.toHaveBeenCalled();
            expect(loadAttention).not.toHaveBeenCalled();
        });

        it("asks before removing, and calls nothing until the person confirms", async () => {
            const fb = feedback();
            const r = queued();
            const second = attentionSecondAct(r)!;
            await expect(runAttentionAct(second, r, fb)).resolves.toBe(false);
            expect(pushModal).toHaveBeenCalledTimes(1);
            const [name, props] = pushModal.mock.calls[0];
            expect(name).toBe("ConfirmModal");
            expect(props).toMatchObject({ confirmLabel: "Remove", destructive: true });
            expect(props.message).toContain("ship the thing");
            expect(removeQueued).not.toHaveBeenCalled();
            expect(fb.done).not.toHaveBeenCalled();
        });

        it("removes the entry once confirmed, then reloads the list and says so", async () => {
            const fb = feedback();
            const r = queued();
            await runAttentionAct(attentionSecondAct(r)!, r, fb);
            pushModal.mock.calls[0][1].onConfirm();
            await vi.waitFor(() => expect(fb.done).toHaveBeenCalledWith("Removed · ship the thing"));
            expect(removeQueued).toHaveBeenCalledWith(expect.anything(), { id: "q-1a2b" });
            expect(loadAttention).toHaveBeenCalledTimes(1);
            expect(fb.fail).not.toHaveBeenCalled();
        });

        it("reports a refused remove", async () => {
            removeQueued.mockRejectedValue(new Error("no such queued entry: q-1a2b"));
            const fb = feedback();
            const r = queued();
            await runAttentionAct(attentionSecondAct(r)!, r, fb);
            pushModal.mock.calls[0][1].onConfirm();
            await vi.waitFor(() => expect(fb.fail).toHaveBeenCalledWith("no such queued entry: q-1a2b"));
            expect(fb.done).not.toHaveBeenCalled();
            expect(loadAttention).not.toHaveBeenCalled();
        });
    });

    describe("the session ideas' line", () => {
        const ideas = (over: Partial<AttentionRunRow> = {}) =>
            row({
                wireKind: "session-ideas",
                channelId: "",
                runId: null,
                taskId: "",
                source: "Session ideas",
                ...over,
            });

        // Review is the caller's: it opens the sessionideas address
        it("leaves Review to the caller", async () => {
            const fb = feedback();
            const r = ideas();
            expect(attentionAct(r)).toEqual({ label: "Review", kind: "open" });
            await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(false);
            expect(sessionIdeasMark).not.toHaveBeenCalled();
            expect(fb.done).not.toHaveBeenCalled();
        });

        it("puts the ideas off for a week, then reloads the list so the line leaves, and says so", async () => {
            const fb = feedback();
            const r = ideas();
            const second = attentionSecondAct(r)!;
            expect(second).toEqual({ label: "Next week", kind: "snooze-ideas" });
            await expect(runAttentionAct(second, r, fb)).resolves.toBe(true);
            expect(sessionIdeasMark).toHaveBeenCalledWith(expect.anything(), { op: "snooze" });
            expect(loadAttention).toHaveBeenCalledTimes(1);
            expect(fb.done).toHaveBeenCalledWith("Ideas put off for a week");
        });

        it("shows a refused snooze as the error and leaves the line", async () => {
            sessionIdeasMark.mockRejectedValue(new Error("there is no data directory to keep session ideas in"));
            const fb = feedback();
            const r = ideas();
            await expect(runAttentionAct(attentionSecondAct(r)!, r, fb)).resolves.toBe(false);
            expect(fb.fail).toHaveBeenCalledWith("there is no data directory to keep session ideas in");
            expect(fb.done).not.toHaveBeenCalled();
            expect(loadAttention).not.toHaveBeenCalled();
        });
    });

    // Process and the folder picker are the caller's (bugreportprocess.ts): the row's call touches nothing and says nothing
    it("leaves Xử lý and Chọn thư mục… to the caller", async () => {
        for (const over of [{ projectPath: "D:/work/arcterm" }, { projectPath: "" }]) {
            const fb = feedback();
            const r = row({ wireKind: "bug-reports", channelId: "", runId: null, taskId: "", ...over });
            await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(false);
            expect(loadAttention).not.toHaveBeenCalled();
            expect(fb.done).not.toHaveBeenCalled();
            expect(fb.fail).not.toHaveBeenCalled();
        }
        expect(attentionDoneText("process-reports", row())).toBe("");
        expect(attentionDoneText("pick-repo", row())).toBe("");
    });

    it("does nothing for an act that only opens", async () => {
        const fb = feedback();
        const r = row({ wireKind: "escalation", taskId: "" });
        await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(false);
        expect(dagAction).not.toHaveBeenCalled();
        expect(ackRun).not.toHaveBeenCalled();
        expect(landAgain).not.toHaveBeenCalled();
        expect(fb.done).not.toHaveBeenCalled();
        expect(fb.fail).not.toHaveBeenCalled();
    });
});

describe("runAttentionAct: the Clean Slate's Resume", () => {
    const slate = () => row({ wireKind: "clean-slate", channelId: "", runId: null, taskId: "", source: "Clean Slate" });

    it("resumes, reloads the list so the line leaves, and says what came back", async () => {
        resumeCleanSlate.mockResolvedValue({ ok: true, text: "Resumed 2 runs, woke 5 agents. Clean Slate is over" });
        const fb = feedback();
        await expect(runAttentionAct(attentionAct(slate()), slate(), fb)).resolves.toBe(true);
        expect(resumeCleanSlate).toHaveBeenCalledTimes(1);
        expect(loadAttention).toHaveBeenCalledTimes(1);
        expect(fb.done).toHaveBeenCalledWith("Resumed 2 runs, woke 5 agents. Clean Slate is over");
    });

    it("says what could not come back as a failure, and the line stays", async () => {
        resumeCleanSlate.mockResolvedValue({
            ok: false,
            text: "Resumed 1 run, woke 4 agents; 1 thing could not resume: x (why)",
        });
        const fb = feedback();
        await expect(runAttentionAct(attentionAct(slate()), slate(), fb)).resolves.toBe(false);
        expect(fb.fail).toHaveBeenCalledWith("Resumed 1 run, woke 4 agents; 1 thing could not resume: x (why)");
        expect(fb.done).not.toHaveBeenCalled();
    });
});

describe("runAttentionAct: an initiative's conductor", () => {
    const init = (wireKind: string, over: Partial<AttentionRunRow> = {}) =>
        row({
            wireKind,
            channelId: "",
            runId: null,
            taskId: "",
            source: "Nav rail",
            title: "4 chunks, twice the 2 planned",
            oref: "effort:e1",
            ...over,
        });

    it("says each act in its own words", () => {
        expect(attentionDoneText("conductor-keep-going", row())).toBe("Keeping going · ship the thing");
        expect(attentionDoneText("conductor-resume", row())).toBe("Resumed · ship the thing");
        expect(attentionDoneText("conductor-ack", row())).toBe("Acknowledged · ship the thing");
        expect(attentionDoneText("conductor-stop", row())).toBe("Stopping · ship the thing");
    });

    it.each([
        ["initiative-checkin", "keep-going", "Keeping going · Nav rail"],
        ["initiative-paused", "resume", "Resumed · Nav rail"],
        ["initiative-done", "ack", "Acknowledged · Nav rail"],
    ])(
        "%s calls %s on the initiative its oref names, then reloads the list and the briefing and says so",
        async (wireKind, action, said) => {
            const fb = feedback();
            const r = init(wireKind);
            await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(true);
            expect(conductorAct).toHaveBeenCalledWith(expect.anything(), { effortoid: "e1", action });
            expect(loadAttention).toHaveBeenCalledTimes(1);
            // the initiative row's word comes from the briefing's snapshot, which nothing else reloads on this change
            expect(loadBriefing).toHaveBeenCalledTimes(1);
            // the Agent tree's conductor row reads its count and mark from the summaries store, which the conductor's own
            // turns do not move when it is idle
            expect(loadSummaries).toHaveBeenCalledTimes(1);
            expect(fb.done).toHaveBeenCalledWith(said);
            expect(fb.fail).not.toHaveBeenCalled();
        }
    );

    it("does not reload the briefing or the summaries for an act that is not a call on a conductor", async () => {
        const fb = feedback();
        const r = row({ wireKind: "run-unverified", taskId: "" });
        await runAttentionAct(attentionAct(r), r, fb);
        expect(loadBriefing).not.toHaveBeenCalled();
        expect(loadSummaries).not.toHaveBeenCalled();
    });

    it("asks before stopping, naming the initiative, and calls nothing until the person confirms", async () => {
        const fb = feedback();
        const r = init("initiative-checkin");
        await expect(runAttentionAct(attentionSecondAct(r)!, r, fb)).resolves.toBe(false);
        expect(pushModal).toHaveBeenCalledTimes(1);
        const [name, props] = pushModal.mock.calls[0];
        expect(name).toBe("ConfirmModal");
        expect(props).toMatchObject({ confirmLabel: "Stop", destructive: true });
        expect(props.message).toBe(
            "Stop Nav rail? The conductor starts nothing new, lets live work finish, and writes its report."
        );
        expect(conductorAct).not.toHaveBeenCalled();
        expect(fb.done).not.toHaveBeenCalled();
    });

    it("stops once confirmed, then reloads the list and says so", async () => {
        const fb = feedback();
        const r = init("initiative-checkin");
        await runAttentionAct(attentionSecondAct(r)!, r, fb);
        pushModal.mock.calls[0][1].onConfirm();
        await vi.waitFor(() => expect(fb.done).toHaveBeenCalledWith("Stopping · Nav rail"));
        expect(conductorAct).toHaveBeenCalledWith(expect.anything(), { effortoid: "e1", action: "stop" });
        expect(loadAttention).toHaveBeenCalledTimes(1);
        expect(loadBriefing).toHaveBeenCalledTimes(1);
        expect(loadSummaries).toHaveBeenCalledTimes(1);
    });

    it("shows the server's refusal as the error and leaves the item", async () => {
        conductorAct.mockRejectedValue(new Error("EC-CONDUCTOR-ACT: no check-in is waiting on this initiative"));
        const fb = feedback();
        const r = init("initiative-checkin");
        await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(false);
        expect(fb.fail).toHaveBeenCalledWith("EC-CONDUCTOR-ACT: no check-in is waiting on this initiative");
        expect(fb.done).not.toHaveBeenCalled();
        expect(loadAttention).not.toHaveBeenCalled();
        expect(loadBriefing).not.toHaveBeenCalled();
        expect(loadSummaries).not.toHaveBeenCalled();
    });

    it("loads nothing for an item that names no initiative", async () => {
        const fb = feedback();
        const r = init("initiative-checkin", { oref: "" });
        // such an item's button is Open (attentionAct), but a conductor act forced onto it must not guess an initiative
        await runAttentionAct({ label: "Keep going", kind: "conductor-keep-going" }, r, fb);
        expect(fb.fail).toHaveBeenCalledWith("This item names no initiative to act on");
        expect(conductorAct).not.toHaveBeenCalled();
        expect(loadBriefing).not.toHaveBeenCalled();
        expect(loadSummaries).not.toHaveBeenCalled();
    });

    // Report is the caller's: it opens the initiative, where the band shows the report
    it("leaves Report to the caller", async () => {
        const fb = feedback();
        const r = init("initiative-done");
        await expect(runAttentionAct(attentionSecondAct(r)!, r, fb)).resolves.toBe(false);
        expect(conductorAct).not.toHaveBeenCalled();
        expect(fb.done).not.toHaveBeenCalled();
    });
});

// an initiative that finished on its own branch waits for its one Merge (EffortMergeCommand): Arc's own land, which re-runs
// Check and Verify on the merged result before it answers
describe("runAttentionAct: an initiative's Merge", () => {
    const review = (over: Partial<AttentionRunRow> = {}) =>
        row({
            wireKind: "initiative-review",
            channelId: "",
            runId: null,
            taskId: "",
            source: "Nav rail",
            title: "wave/init-e1 → main · 3 chunks · 4 files changed",
            oref: "effort:e1",
            ...over,
        });

    it("says Merged · <initiative>", () => {
        expect(attentionDoneText("conductor-merge", row())).toBe("Merged · ship the thing");
    });

    it("gives the call a budget that covers the land's own re-run of Check and Verify", () => {
        // orchestrate.LandTimeout is 45 minutes; the server runs the land to its end whatever the caller's budget is, so a
        // shorter one only turns a merge still running into an error on the button
        expect(MERGE_RPC_TIMEOUT_MS).toBeGreaterThanOrEqual(20 * 60_000);
    });

    it("asks first, naming the initiative, and calls nothing until the person confirms", async () => {
        const fb = feedback();
        const r = review();
        await expect(runAttentionAct(attentionAct(r), r, fb)).resolves.toBe(false);
        expect(pushModal).toHaveBeenCalledTimes(1);
        const [name, props] = pushModal.mock.calls[0];
        expect(name).toBe("ConfirmModal");
        expect(props).toMatchObject({ confirmLabel: "Merge" });
        expect(props.message).toBe(
            "Merge Nav rail into the project's checkout? Check and Verify run on the merged result first."
        );
        expect(merge).not.toHaveBeenCalled();
        expect(fb.done).not.toHaveBeenCalled();
        expect(fb.fail).not.toHaveBeenCalled();
    });

    it("merges once confirmed, then reloads the list and the briefing and says so", async () => {
        merge.mockResolvedValue({ state: "landed", commit: "abc12345" });
        const fb = feedback();
        const r = review();
        await runAttentionAct(attentionAct(r), r, fb);
        pushModal.mock.calls[0][1].onConfirm();
        await vi.waitFor(() => expect(fb.done).toHaveBeenCalledWith("Merged · Nav rail"));
        expect(merge).toHaveBeenCalledTimes(1);
        expect(merge).toHaveBeenCalledWith(expect.anything(), { effortoid: "e1" }, { timeout: MERGE_RPC_TIMEOUT_MS });
        expect(loadAttention).toHaveBeenCalledTimes(1);
        // the row's word (review, then done) is read from the briefing's snapshot
        expect(loadBriefing).toHaveBeenCalledTimes(1);
        // and the Agent tree's conductor row (its mark and count) from the summaries
        expect(loadSummaries).toHaveBeenCalledTimes(1);
        expect(fb.fail).not.toHaveBeenCalled();
    });

    it("throws a held Merge's reason to the feedback, and reloads so the item says it too", async () => {
        merge.mockResolvedValue({ state: "held", reason: "Verify failed on the merged result: go test ./pkg/x" });
        const fb = feedback();
        const r = review();
        await runAttentionAct(attentionAct(r), r, fb);
        pushModal.mock.calls[0][1].onConfirm();
        await vi.waitFor(() => expect(fb.fail).toHaveBeenCalledTimes(1));
        expect(fb.fail).toHaveBeenCalledWith("Merge held: Verify failed on the merged result: go test ./pkg/x");
        expect(fb.done).not.toHaveBeenCalled();
        // the server kept the hold on the record: the item's why and the row's card read it from the reloads
        expect(loadAttention).toHaveBeenCalledTimes(1);
        expect(loadBriefing).toHaveBeenCalledTimes(1);
        // a held Merge moves the record too (the hold is kept on it), so the tree's row reads it again as well
        expect(loadSummaries).toHaveBeenCalledTimes(1);
    });

    it("says so when a held Merge names no reason", async () => {
        merge.mockResolvedValue({ state: "held" });
        const fb = feedback();
        const r = review();
        await runAttentionAct(attentionAct(r), r, fb);
        pushModal.mock.calls[0][1].onConfirm();
        await vi.waitFor(() => expect(fb.fail).toHaveBeenCalledTimes(1));
        expect(fb.fail).toHaveBeenCalledWith("Merge held: the server gave no reason");
    });

    it("shows the server's refusal as the error and leaves the item", async () => {
        merge.mockRejectedValue(new Error("EC-CONDUCTOR-MERGE: initiative e1 is not finished on its branch"));
        const fb = feedback();
        const r = review();
        await runAttentionAct(attentionAct(r), r, fb);
        pushModal.mock.calls[0][1].onConfirm();
        await vi.waitFor(() => expect(fb.fail).toHaveBeenCalledTimes(1));
        expect(fb.fail).toHaveBeenCalledWith("EC-CONDUCTOR-MERGE: initiative e1 is not finished on its branch");
        expect(fb.done).not.toHaveBeenCalled();
        expect(loadAttention).not.toHaveBeenCalled();
        expect(loadBriefing).not.toHaveBeenCalled();
        expect(loadSummaries).not.toHaveBeenCalled();
    });

    it("refuses an item that names no initiative, without calling the server", async () => {
        const fb = feedback();
        const r = review({ oref: "" });
        // such an item's button is Open (attentionAct), but a Merge forced onto it must not guess an initiative
        await runAttentionAct({ label: "Merge", kind: "conductor-merge" }, r, fb);
        pushModal.mock.calls[0][1].onConfirm();
        await vi.waitFor(() => expect(fb.fail).toHaveBeenCalledTimes(1));
        expect(fb.fail).toHaveBeenCalledWith("This item names no initiative to merge");
        expect(merge).not.toHaveBeenCalled();
        expect(loadSummaries).not.toHaveBeenCalled();
    });

    // Report is the caller's: it opens the initiative, where the band is
    it("leaves Report to the caller", async () => {
        const fb = feedback();
        const r = review();
        await expect(runAttentionAct(attentionSecondAct(r)!, r, fb)).resolves.toBe(false);
        expect(merge).not.toHaveBeenCalled();
        expect(pushModal).not.toHaveBeenCalled();
        expect(fb.done).not.toHaveBeenCalled();
    });
});

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { setPlatform } from "@/util/platformutil";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const openAddress = vi.fn();
const openOrPeekAddress = vi.fn();
const postMessage = vi.fn();
const consult = vi.fn();
const ackRun = vi.fn();
const landRun = vi.fn();
const getAttention = vi.fn();
const answerAgent = vi.fn();
const startNow = vi.fn();
const sessionIdeasMark = vi.fn();
const conductorAct = vi.fn();
const merge = vi.fn();
const loadBriefing = vi.fn();
const loadSummaries = vi.fn();
const pushModal = vi.fn();

vi.mock("./openref", async (orig) => ({
    ...(await orig<typeof import("./openref")>()),
    openAddress: (...a: any[]) => openAddress(...a),
    openOrPeekAddress: (...a: any[]) => openOrPeekAddress(...a),
}));
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        PostChannelMessageCommand: (...a: any[]) => postMessage(...a),
        ConsultCommand: (...a: any[]) => consult(...a),
        AckRunCommand: (...a: any[]) => ackRun(...a),
        LandRunCommand: (...a: any[]) => landRun(...a),
        GetAttentionCommand: (...a: any[]) => getAttention(...a),
        AnswerAgentCommand: (...a: any[]) => answerAgent(...a),
        RunQueueStartNowCommand: (...a: any[]) => startNow(...a),
        SessionIdeasMarkCommand: (...a: any[]) => sessionIdeasMark(...a),
        EffortConductorActCommand: (...a: any[]) => conductorAct(...a),
        EffortMergeCommand: (...a: any[]) => merge(...a),
    },
}));
vi.mock("./briefingstore", () => ({ loadBriefingAsync: (...a: any[]) => loadBriefing(...a) }));
vi.mock("@/app/view/agents/conductorsummarystore", () => ({
    loadConductorSummaries: (...a: any[]) => loadSummaries(...a),
}));
vi.mock("@/app/store/modalmodel", () => ({
    modalsModel: { pushModal: (...a: any[]) => pushModal(...a) },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

import { attentionAtom } from "@/app/view/agents/attentionstore";
import { atom } from "jotai";
import { MERGE_RPC_TIMEOUT_MS } from "./attentionrun";
import { actNavigates, runAct, sendErrand, streamConsult } from "./petactrun";
import type { PetAct } from "./petacts";
import { petActStateAtom, petErrandAtom, petPeekOpenAtom } from "./petstore";

// the runner only ever reads surfaceAtom off the model, so a bare atom pair is a sufficient stand-in
const model = { surfaceAtom: atom("cockpit") } as any;

afterEach(() => {
    vi.clearAllMocks();
    globalStore.set(petActStateAtom, {});
    globalStore.set(petPeekOpenAtom, false);
});

describe("runAct — escorts", () => {
    it("closes the peek once the landing succeeds, so an anchored overlay is not stranded", async () => {
        globalStore.set(petPeekOpenAtom, true);
        openAddress.mockResolvedValue({ ok: true });
        const act: PetAct = {
            id: "x",
            verb: "open",
            label: "Open",
            target: { kind: "oref", ref: "memnote:abc" },
        };
        await runAct(model, act);
        expect(globalStore.get(petPeekOpenAtom)).toBe(false);
        expect(openAddress).toHaveBeenCalledWith(model, "memnote:abc", { anchor: undefined }, expect.any(Function));
    });

    // the landing leaves the user where they were, so the act that asked is where its failure is read
    it("keeps the peek open and reports a failed landing on the act", async () => {
        globalStore.set(petPeekOpenAtom, true);
        openAddress.mockImplementation(
            async (_model: unknown, _address: string, _hint: unknown, report: (r: unknown) => void) => {
                const result = { ok: false, reason: "unavailable", message: "That record no longer exists" };
                report(result);
                return result;
            }
        );
        const act: PetAct = { id: "gone", verb: "open", label: "Open", target: { kind: "oref", ref: "task:gone" } };
        await runAct(model, act);
        expect(globalStore.get(petPeekOpenAtom)).toBe(true);
        expect(globalStore.get(petActStateAtom)["gone"]).toEqual({
            status: "error",
            text: "That record no longer exists",
        });
    });
});

describe("runAct — Ctrl+click", () => {
    beforeEach(() => setPlatform("win32"));
    afterEach(() => setPlatform("darwin"));

    it("peeks the escort's address and leaves the popup open for the item", async () => {
        globalStore.set(petPeekOpenAtom, true);
        openOrPeekAddress.mockResolvedValue({ ok: true });
        const act: PetAct = {
            id: "x",
            verb: "open",
            label: "Open",
            target: { kind: "oref", ref: "run:r1", anchor: "a" },
        };
        const gesture = { ctrlKey: true, preventDefault: vi.fn(), stopPropagation: vi.fn() };
        await runAct(model, act, gesture);
        expect(openOrPeekAddress).toHaveBeenCalledWith(model, "run:r1", gesture, { anchor: "a" });
        expect(openAddress).not.toHaveBeenCalled();
        expect(globalStore.get(petPeekOpenAtom)).toBe(true);
    });

    it("a peek does not leave the popup, so focus-return stays", () => {
        const act: PetAct = { id: "x", verb: "open", label: "Open", target: { kind: "oref", ref: "run:r1" } };
        expect(actNavigates(act)).toBe(true);
        expect(actNavigates(act, { ctrlKey: true })).toBe(false);
        setPlatform("darwin");
        expect(actNavigates(act, { ctrlKey: true })).toBe(true);
        expect(actNavigates(act, { ctrlKey: false, metaKey: true })).toBe(false);
    });

    // a canvas cannot peek, so Ctrl opens it like a plain click, and the popup must close behind it
    it("opens a canvas escort and closes the popup, since a canvas cannot peek", async () => {
        globalStore.set(petPeekOpenAtom, true);
        openAddress.mockResolvedValue({ ok: true });
        const act: PetAct = { id: "c", verb: "open", label: "Open", target: { kind: "oref", ref: "canvas:peek" } };
        await runAct(model, act, { ctrlKey: true, preventDefault: vi.fn(), stopPropagation: vi.fn() });
        expect(openOrPeekAddress).not.toHaveBeenCalled();
        expect(openAddress).toHaveBeenCalledWith(model, "canvas:peek", { anchor: undefined }, expect.any(Function));
        expect(globalStore.get(petPeekOpenAtom)).toBe(false);
        expect(actNavigates(act, { ctrlKey: true })).toBe(true);
    });
});

describe("runAct — ack", () => {
    const act: PetAct = {
        id: "run-unverified:r1:ack",
        verb: "ack",
        label: "Accept",
        channelId: "ch1",
        runId: "r1",
    };

    afterEach(() => globalStore.set(attentionAtom, []));

    it("acknowledges the run, drops its row at once, and leaves the peek open", async () => {
        globalStore.set(petPeekOpenAtom, true);
        globalStore.set(attentionAtom, [{ key: "run-unverified:r1" } as AttentionItem]);
        ackRun.mockResolvedValue(undefined);
        getAttention.mockResolvedValue({ items: [] });
        await runAct(model, act);
        expect(ackRun).toHaveBeenCalledWith(expect.anything(), { channelid: "ch1", runid: "r1" });
        expect(globalStore.get(attentionAtom)).toEqual([]);
        expect(globalStore.get(petPeekOpenAtom)).toBe(true);
        expect(openAddress).not.toHaveBeenCalled();
        expect(globalStore.get(petActStateAtom)[act.id]).toEqual({ status: "done" });
    });

    it("reports a failed ack on the act and keeps the row", async () => {
        const row = { key: "run-unverified:r1" } as AttentionItem;
        globalStore.set(attentionAtom, [row]);
        ackRun.mockRejectedValue(new Error("acknowledging run: not found"));
        await runAct(model, act);
        expect(globalStore.get(petActStateAtom)[act.id]).toEqual({
            status: "error",
            text: "acknowledging run: not found",
        });
        expect(globalStore.get(attentionAtom)).toEqual([row]);
    });
});

describe("runAct — Start now on a blocked queue entry", () => {
    const row = { key: "run-queue-blocked:q-1a2b" } as AttentionItem;
    const act: PetAct = {
        id: "run-queue-blocked:q-1a2b:start",
        verb: "start-queued",
        label: "Start now",
        queueId: "q-1a2b",
    };

    afterEach(() => globalStore.set(attentionAtom, []));

    it("starts the entry with the time a start takes, drops its row at once, and leaves the peek open", async () => {
        globalStore.set(petPeekOpenAtom, true);
        globalStore.set(attentionAtom, [row]);
        startNow.mockResolvedValue(undefined);
        getAttention.mockResolvedValue({ items: [] });
        await runAct(model, act);
        expect(startNow).toHaveBeenCalledWith(expect.anything(), { id: "q-1a2b" }, { timeout: 180_000 });
        expect(globalStore.get(attentionAtom)).toEqual([]);
        expect(globalStore.get(petPeekOpenAtom)).toBe(true);
        expect(globalStore.get(petActStateAtom)[act.id]).toEqual({ status: "done" });
    });

    it("reports the server's refusal on the act and keeps the row", async () => {
        globalStore.set(attentionAtom, [row]);
        startNow.mockRejectedValue(new Error("another queued run is starting; try again in a moment"));
        await runAct(model, act);
        expect(globalStore.get(petActStateAtom)[act.id]).toEqual({
            status: "error",
            text: "another queued run is starting; try again in a moment",
        });
        expect(globalStore.get(attentionAtom)).toEqual([row]);
    });

    it("does not navigate, so the peek keeps focus", () => {
        expect(actNavigates(act)).toBe(false);
    });
});

describe("runAct — Next week on the session ideas' line", () => {
    const row = { key: "session-ideas" } as AttentionItem;
    const act: PetAct = { id: "session-ideas:snooze", verb: "snooze-ideas", label: "Next week" };

    afterEach(() => globalStore.set(attentionAtom, []));

    it("snoozes the ideas, drops the row at once, and leaves the peek open", async () => {
        globalStore.set(petPeekOpenAtom, true);
        globalStore.set(attentionAtom, [row]);
        sessionIdeasMark.mockResolvedValue(undefined);
        getAttention.mockResolvedValue({ items: [] });
        await runAct(model, act);
        expect(sessionIdeasMark).toHaveBeenCalledWith(expect.anything(), { op: "snooze" });
        expect(globalStore.get(attentionAtom)).toEqual([]);
        expect(globalStore.get(petPeekOpenAtom)).toBe(true);
        expect(globalStore.get(petActStateAtom)[act.id]).toEqual({ status: "done" });
    });

    it("reports a refusal on the act and keeps the row", async () => {
        globalStore.set(attentionAtom, [row]);
        sessionIdeasMark.mockRejectedValue(new Error("there is no data directory to keep session ideas in"));
        await runAct(model, act);
        expect(globalStore.get(petActStateAtom)[act.id]).toEqual({
            status: "error",
            text: "there is no data directory to keep session ideas in",
        });
        expect(globalStore.get(attentionAtom)).toEqual([row]);
    });

    it("does not navigate, so the peek keeps focus", () => {
        expect(actNavigates(act)).toBe(false);
    });
});

describe("runAct — an initiative's conductor", () => {
    const row = { key: "initiative-checkin:e1" } as AttentionItem;
    const act = (action: "keep-going" | "resume" | "ack" | "stop"): PetAct => ({
        id: `initiative-checkin:e1:${action}`,
        verb: "conductor",
        label: action,
        action,
        effortOid: "e1",
        what: "Nav rail",
    });

    afterEach(() => globalStore.set(attentionAtom, []));

    it.each(["keep-going", "resume", "ack"] as const)(
        "%s calls the conductor on the initiative, drops the row at once, and leaves the peek open",
        async (action) => {
            globalStore.set(petPeekOpenAtom, true);
            globalStore.set(attentionAtom, [row]);
            conductorAct.mockResolvedValue(undefined);
            getAttention.mockResolvedValue({ items: [] });
            await runAct(model, act(action));
            expect(conductorAct).toHaveBeenCalledWith(expect.anything(), { effortoid: "e1", action });
            // the initiative row's word comes from the briefing's snapshot, which nothing else reloads on this change
            expect(loadBriefing).toHaveBeenCalledTimes(1);
            // the Agent tree's conductor row reads the summaries store, which an idle conductor's own turns do not move
            expect(loadSummaries).toHaveBeenCalledTimes(1);
            expect(globalStore.get(attentionAtom)).toEqual([]);
            expect(globalStore.get(petPeekOpenAtom)).toBe(true);
            expect(globalStore.get(petActStateAtom)[`initiative-checkin:e1:${action}`]).toEqual({ status: "done" });
        }
    );

    it("asks before stopping, and calls nothing until the person confirms", async () => {
        globalStore.set(attentionAtom, [row]);
        conductorAct.mockResolvedValue(undefined);
        getAttention.mockResolvedValue({ items: [] });
        await runAct(model, act("stop"));
        expect(conductorAct).not.toHaveBeenCalled();
        expect(pushModal).toHaveBeenCalledTimes(1);
        const [name, props] = pushModal.mock.calls[0];
        expect(name).toBe("ConfirmModal");
        expect(props.message).toBe(
            "Stop Nav rail? The conductor starts nothing new, lets live work finish, and writes its report."
        );
        props.onConfirm();
        await vi.waitFor(() =>
            expect(globalStore.get(petActStateAtom)["initiative-checkin:e1:stop"]).toEqual({ status: "done" })
        );
        expect(conductorAct).toHaveBeenCalledWith(expect.anything(), { effortoid: "e1", action: "stop" });
        expect(globalStore.get(attentionAtom)).toEqual([]);
        expect(loadSummaries).toHaveBeenCalledTimes(1);
    });

    it("reports a refusal on the act and keeps the row", async () => {
        globalStore.set(attentionAtom, [row]);
        conductorAct.mockRejectedValue(new Error("EC-CONDUCTOR-ACT: no check-in is waiting on this initiative"));
        await runAct(model, act("keep-going"));
        expect(globalStore.get(petActStateAtom)["initiative-checkin:e1:keep-going"]).toEqual({
            status: "error",
            text: "EC-CONDUCTOR-ACT: no check-in is waiting on this initiative",
        });
        expect(globalStore.get(attentionAtom)).toEqual([row]);
        expect(loadBriefing).not.toHaveBeenCalled();
        expect(loadSummaries).not.toHaveBeenCalled();
    });

    it("loads no summaries for an act that is no conductor's", async () => {
        startNow.mockResolvedValue(undefined);
        getAttention.mockResolvedValue({ items: [] });
        await runAct(model, { id: "queued:q1:start", verb: "start-queued", label: "Start now", queueId: "q1" });
        expect(startNow).toHaveBeenCalledTimes(1);
        expect(loadSummaries).not.toHaveBeenCalled();
    });

    it("does not navigate, so the peek keeps focus", () => {
        expect(actNavigates(act("stop"))).toBe(false);
    });
});

// an initiative that finished on its own branch: the peek's Merge is EffortMergeCommand, which asks first and answers once
// the land has re-run Check and Verify on the merged result
describe("runAct — an initiative's Merge", () => {
    const row = { key: "initiative-review:e1" } as AttentionItem;
    const act: PetAct = {
        id: "initiative-review:e1:merge",
        verb: "merge",
        label: "Merge",
        effortOid: "e1",
        what: "Nav rail",
    };

    afterEach(() => globalStore.set(attentionAtom, []));

    it("asks first, naming the initiative, and calls nothing until the person confirms", async () => {
        globalStore.set(attentionAtom, [row]);
        await runAct(model, act);
        expect(merge).not.toHaveBeenCalled();
        expect(pushModal).toHaveBeenCalledTimes(1);
        const [name, props] = pushModal.mock.calls[0];
        expect(name).toBe("ConfirmModal");
        expect(props).toMatchObject({ confirmLabel: "Merge" });
        expect(props.message).toBe(
            "Merge Nav rail into the project's checkout? Check and Verify run on the merged result first."
        );
        expect(globalStore.get(petActStateAtom)[act.id]).toBeUndefined();
    });

    it("merges once confirmed with the land's own budget, drops the row at once, and leaves the peek open", async () => {
        globalStore.set(petPeekOpenAtom, true);
        globalStore.set(attentionAtom, [row]);
        merge.mockResolvedValue({ state: "landed", commit: "abc12345" });
        getAttention.mockResolvedValue({ items: [] });
        await runAct(model, act);
        pushModal.mock.calls[0][1].onConfirm();
        await vi.waitFor(() => expect(globalStore.get(petActStateAtom)[act.id]).toEqual({ status: "done" }));
        expect(merge).toHaveBeenCalledTimes(1);
        expect(merge).toHaveBeenCalledWith(expect.anything(), { effortoid: "e1" }, { timeout: MERGE_RPC_TIMEOUT_MS });
        // the initiative row's word is read from the briefing's snapshot, which nothing else reloads on this change
        expect(loadBriefing).toHaveBeenCalledTimes(1);
        // and the Agent tree's conductor row (its mark and count) from the summaries
        expect(loadSummaries).toHaveBeenCalledTimes(1);
        expect(globalStore.get(attentionAtom)).toEqual([]);
        expect(globalStore.get(petPeekOpenAtom)).toBe(true);
    });

    it("reports a held Merge's reason on the act, keeps the row, and reloads so the item says it too", async () => {
        globalStore.set(attentionAtom, [row]);
        merge.mockResolvedValue({ state: "held", reason: "a run is landing in arcterm; Merge again once it has" });
        getAttention.mockResolvedValue({ items: [row] });
        await runAct(model, act);
        pushModal.mock.calls[0][1].onConfirm();
        await vi.waitFor(() => expect(globalStore.get(petActStateAtom)[act.id]?.status).toBe("error"));
        expect(globalStore.get(petActStateAtom)[act.id]).toEqual({
            status: "error",
            text: "Merge held: a run is landing in arcterm; Merge again once it has",
        });
        expect(globalStore.get(attentionAtom)).toEqual([row]);
        expect(getAttention).toHaveBeenCalledTimes(1);
        expect(loadBriefing).toHaveBeenCalledTimes(1);
        // a held Merge keeps its hold on the record, so the tree's row reads it again too
        expect(loadSummaries).toHaveBeenCalledTimes(1);
    });

    it("reports a refusal on the act and keeps the row", async () => {
        globalStore.set(attentionAtom, [row]);
        merge.mockRejectedValue(new Error("EC-CONDUCTOR-MERGE: initiative e1 is not finished on its branch"));
        await runAct(model, act);
        pushModal.mock.calls[0][1].onConfirm();
        await vi.waitFor(() => expect(globalStore.get(petActStateAtom)[act.id]?.status).toBe("error"));
        expect(globalStore.get(petActStateAtom)[act.id]).toEqual({
            status: "error",
            text: "EC-CONDUCTOR-MERGE: initiative e1 is not finished on its branch",
        });
        expect(globalStore.get(attentionAtom)).toEqual([row]);
        expect(loadBriefing).not.toHaveBeenCalled();
        expect(loadSummaries).not.toHaveBeenCalled();
    });

    it("does not navigate, so the peek keeps focus", () => {
        expect(actNavigates(act)).toBe(false);
    });
});

describe("runAct — a held land", () => {
    const row = { key: "run-land-held:r1" } as AttentionItem;
    const act: PetAct = {
        id: "run-land-held:r1:land",
        verb: "land",
        label: "Land again",
        channelId: "ch1",
        runId: "r1",
    };
    const dismiss: PetAct = { id: "run-land-held:r1:dismiss", verb: "ack", label: "Dismiss", land: true, channelId: "ch1", runId: "r1" }; // prettier-ignore

    afterEach(() => globalStore.set(attentionAtom, []));

    it("lands the run with the land's own budget, drops its row, and leaves the peek open", async () => {
        globalStore.set(petPeekOpenAtom, true);
        globalStore.set(attentionAtom, [row]);
        landRun.mockResolvedValue({ state: "landed", commit: "af6760b07d6b" });
        getAttention.mockResolvedValue({ items: [] });
        await runAct(model, act);
        expect(landRun).toHaveBeenCalledWith(
            expect.anything(),
            { channelid: "ch1", runid: "r1" },
            { timeout: expect.any(Number) }
        );
        expect(landRun.mock.calls[0][2].timeout).toBeGreaterThan(40 * 60_000);
        expect(globalStore.get(attentionAtom)).toEqual([]);
        expect(globalStore.get(petPeekOpenAtom)).toBe(true);
        expect(globalStore.get(petActStateAtom)[act.id]).toEqual({ status: "done", text: "Landed as af6760b0." });
    });

    // the server answers a held land with its reason, not an error: the act must not read as done
    it("reports a land that is still held as the act's error, with the reason", async () => {
        landRun.mockResolvedValue({ state: "held", reason: "the checkout has uncommitted changes" });
        getAttention.mockResolvedValue({ items: [] });
        await runAct(model, act);
        expect(globalStore.get(petActStateAtom)[act.id]).toEqual({
            status: "error",
            text: "Still held: the checkout has uncommitted changes",
        });
    });

    it("reports a refused land on the act", async () => {
        landRun.mockRejectedValue(new Error("run r1 is running; only a done run lands"));
        await runAct(model, act);
        expect(globalStore.get(petActStateAtom)[act.id]).toEqual({
            status: "error",
            text: "run r1 is running; only a done run lands",
        });
    });

    it("dismisses the held land, not the run's unverified outcome", async () => {
        globalStore.set(attentionAtom, [row]);
        ackRun.mockResolvedValue(undefined);
        getAttention.mockResolvedValue({ items: [] });
        await runAct(model, dismiss);
        expect(ackRun).toHaveBeenLastCalledWith(expect.anything(), { channelid: "ch1", runid: "r1", land: true });
        expect(globalStore.get(attentionAtom)).toEqual([]);
    });

    // Land anyway on a hold made by unsaved edits: it asks first, naming the files, and only the confirm lands, forced,
    // with the same files as the carry (the peek's button and the Sidecar's run this act)
    describe("Land anyway on an overlap hold", () => {
        const force: PetAct = {
            id: "run-land-held:r1:land",
            verb: "land",
            label: "Land anyway",
            channelId: "ch1",
            runId: "r1",
            force: true,
            what: "ship it",
            carry: ["src/app.ts"],
        };

        it("asks first, naming the files, and calls nothing until the person confirms", async () => {
            await runAct(model, force);
            expect(landRun).not.toHaveBeenCalled();
            expect(pushModal).toHaveBeenCalledTimes(1);
            const [name, props] = pushModal.mock.calls[0];
            expect(name).toBe("ConfirmModal");
            expect(props).toMatchObject({ title: "Land anyway", confirmLabel: "Land anyway", destructive: false });
            expect(props.message).toBe(
                'Lands "ship it" now. The unsaved edits to src/app.ts are kept and put back on top of the merged files. An edit that clashes stops the land.'
            );
            expect(globalStore.get(petActStateAtom)[force.id]).toBeUndefined();
        });

        it("sends the forced land with the carry once confirmed", async () => {
            globalStore.set(petPeekOpenAtom, true);
            landRun.mockResolvedValue({ state: "landed", commit: "af6760b07d6b" });
            getAttention.mockResolvedValue({ items: [] });
            await runAct(model, force);
            pushModal.mock.calls[0][1].onConfirm();
            await vi.waitFor(() =>
                expect(globalStore.get(petActStateAtom)[force.id]).toEqual({
                    status: "done",
                    text: "Landed as af6760b0.",
                })
            );
            expect(landRun).toHaveBeenCalledWith(
                expect.anything(),
                { channelid: "ch1", runid: "r1", force: true, carry: ["src/app.ts"] },
                { timeout: expect.any(Number) }
            );
            expect(globalStore.get(petPeekOpenAtom)).toBe(true);
        });

        it("reports a land that clashed and stayed held on the act, with the reason", async () => {
            landRun.mockResolvedValue({
                state: "held",
                reason: "the checkout has unstaged edits to files the run changes: src/app.ts (does not merge cleanly)",
            });
            getAttention.mockResolvedValue({ items: [] });
            await runAct(model, force);
            pushModal.mock.calls[0][1].onConfirm();
            await vi.waitFor(() =>
                expect(globalStore.get(petActStateAtom)[force.id]).toEqual({
                    status: "error",
                    text: "Still held: the checkout has unstaged edits to files the run changes: src/app.ts (does not merge cleanly)",
                })
            );
        });

        // a failed final stage names no file: the confirm and the call read as they always did
        it("keeps a failed final stage's confirm and sends it no carry", async () => {
            const finalFailed: PetAct = { ...force, carry: undefined };
            landRun.mockResolvedValue({ state: "landed" });
            getAttention.mockResolvedValue({ items: [] });
            await runAct(model, finalFailed);
            const props = pushModal.mock.calls[0][1];
            expect(props.message).toBe(
                'The final stage failed on "ship it". Land its branch into the base as it is, without that check passing?'
            );
            expect(props.destructive).toBe(true);
            props.onConfirm();
            await vi.waitFor(() => expect(landRun).toHaveBeenCalledTimes(1));
            expect(landRun.mock.calls[0][1]).toEqual({ channelid: "ch1", runid: "r1", force: true });
        });
    });
});

describe("sendErrand", () => {
    afterEach(() => globalStore.set(petErrandAtom, null));

    it("posts the question into the channel and streams the reply into the panel", async () => {
        postMessage.mockResolvedValue(undefined);
        consult.mockReturnValue(
            (async function* () {
                yield { text: "the parser " };
                yield { text: "is fine." };
            })()
        );
        await sendErrand("ch1", "claude", "is the parser ok?");
        expect(postMessage).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ channelid: "ch1", kind: "consult", author: "you", text: "is the parser ok?" })
        );
        expect(globalStore.get(petErrandAtom)).toEqual({
            prompt: "is the parser ok?",
            runtime: "claude",
            text: "the parser is fine.",
            status: "done",
        });
    });

    it("marks the errand failed with its reason, keeping whatever streamed first", async () => {
        postMessage.mockResolvedValue(undefined);
        consult.mockReturnValue(
            (async function* () {
                yield { text: "partial" };
                throw new Error("runtime not installed");
            })()
        );
        await sendErrand("ch1", "claude", "q");
        expect(globalStore.get(petErrandAtom)).toMatchObject({ text: "partial", status: "error" });
    });

    it("reports the reason when nothing streamed at all", async () => {
        postMessage.mockRejectedValue(new Error("no such channel"));
        await sendErrand("ch-gone", "claude", "q");
        expect(globalStore.get(petErrandAtom)).toEqual({
            prompt: "q",
            runtime: "claude",
            text: "no such channel",
            status: "error",
        });
    });
});

describe("streamConsult", () => {
    it("posts the shown prompt but consults with another, and hands back every chunk as it grows", async () => {
        postMessage.mockResolvedValue(undefined);
        consult.mockReturnValue(
            (async function* () {
                yield { text: "one " };
                yield { text: "two" };
            })()
        );
        const seen: string[] = [];
        const acc = await streamConsult("ch1", "claude", "what the person typed", "the routing prompt", (t) =>
            seen.push(t)
        );
        expect(postMessage).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ channelid: "ch1", kind: "consult", author: "you", text: "what the person typed" })
        );
        expect(consult).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ channelid: "ch1", runtime: "claude", prompt: "the routing prompt" }),
            { timeout: 130_000 }
        );
        // one consult id ties the posted message to the stream
        const consultid = consult.mock.calls[0][1].consultid;
        expect(postMessage.mock.calls[0][1].reforef).toBe(`consult:${consultid}`);
        expect(seen).toEqual(["one ", "one two"]);
        expect(acc).toBe("one two");
    });

    it("lets a failure through for its caller to place", async () => {
        postMessage.mockRejectedValue(new Error("no such channel"));
        await expect(streamConsult("ch-gone", "claude", "a", "b", () => {})).rejects.toThrow("no such channel");
    });
});

// A question's option answers it from the peek through the Cockpit's own send (askanswer.ts), and like every act
// here its failure lands on the button rather than in a console.
describe("runAct — an answer", () => {
    const ask = {
        askId: "a1",
        oref: "block:b1",
        questions: [{ question: "Keep it?", options: [{ label: "Keep" }, { label: "Drop" }] }],
    };
    const roster = (agents: unknown[]) => ({
        surfaceAtom: atom("cockpit"),
        agentsAtom: atom(agents),
        sentIdsAtom: atom(new Set<string>()),
    });
    const sentIds = (m: ReturnType<typeof roster>) => globalStore.get(m.sentIdsAtom);
    const act: PetAct = { id: "ask:block:b1:answer:2", verb: "answer", label: "Drop", agentId: "tab-1", option: 1 };

    it("sends the option to the agent that asked, marks the ask sent, and leaves the peek open", async () => {
        const m = roster([{ id: "tab-1", ask }]);
        globalStore.set(petPeekOpenAtom, true);
        answerAgent.mockResolvedValue(undefined);
        getAttention.mockResolvedValue({ items: [] });
        await runAct(m as any, act);
        expect(answerAgent).toHaveBeenCalledWith(expect.anything(), {
            oref: "block:b1",
            answers: [{ selectedindexes: [1] }],
        });
        expect(sentIds(m).has("a1")).toBe(true);
        expect(globalStore.get(petPeekOpenAtom)).toBe(true);
        expect(openAddress).not.toHaveBeenCalled();
        expect(globalStore.get(petActStateAtom)[act.id]).toMatchObject({ status: "done" });
    });

    it("reports a failed send on the act and leaves the ask unsent, so the Cockpit can still answer it", async () => {
        const m = roster([{ id: "tab-1", ask }]);
        answerAgent.mockRejectedValue(new Error("agent gone"));
        await runAct(m as any, act);
        expect(globalStore.get(petActStateAtom)[act.id]).toEqual({ status: "error", text: "agent gone" });
        expect(sentIds(m).has("a1")).toBe(false);
    });

    it("reports an ask that is already answered, or no longer there, without sending", async () => {
        const sent = roster([{ id: "tab-1", ask }]);
        globalStore.set(sent.sentIdsAtom, new Set(["a1"]));
        for (const m of [sent, roster([])]) {
            globalStore.set(petActStateAtom, {});
            await runAct(m as any, act);
            expect(globalStore.get(petActStateAtom)[act.id]).toMatchObject({ status: "error" });
        }
        expect(answerAgent).not.toHaveBeenCalled();
    });

    it("does not navigate, so the peek keeps focus", () => {
        expect(actNavigates(act)).toBe(false);
    });
});

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
    rpc: { EffortListCommand: vi.fn(), EffortGetCommand: vi.fn(), AgentsSleepAfterSaveCommand: vi.fn() },
    store: { createIdea: vi.fn(), mutateEffortOps: vi.fn(), loadEffortDetail: vi.fn() },
    pickInitiative: vi.fn(),
    pushSaved: vi.fn(),
    pushFailed: vi.fn(),
    pushToast: vi.fn(),
    log: [] as string[],
}));

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: h.rpc }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: h.pushToast }));
vi.mock("@/app/view/jarvis/briefingstore", async () => {
    const { atom } = await import("jotai");
    return { stateRpcTimeoutMs: 1000, briefingStateAtom: atom({ snapshot: null }) };
});
vi.mock("@/app/view/jarvis/effortstore", async () => {
    const { atom } = await import("jotai");
    return { ...h.store, effortDetailAtom: atom(new Map()) };
});
vi.mock("./laterpickerstore", () => ({ pickInitiative: h.pickInitiative }));
// saveFailure's own wording is latertoast.test.ts's
vi.mock("./latertoast", () => ({
    pushSaved: h.pushSaved,
    pushFailed: h.pushFailed,
    saveFailure: (e: unknown) => e,
}));
vi.mock("./launch", () => ({
    sessionIdFromTranscript: (p?: string) => (p ? (p.split(/[\\/]/).pop() ?? "").replace(/\.jsonl$/, "") : undefined),
}));

import { globalStore } from "@/app/store/jotaiStore";
import type { AgentVM } from "./agentsviewmodel";
import { attachBrainstorm, brainstormsAtom, getBrainstorm, updateBrainstorm } from "./brainstormstore";
import { savedDesignsAtom, saveDesign, saveFromCard, syncSavedBrainstorms } from "./saveddesignstore";

const BS = { tab: "t1", path: "/p/.superpowers/brainstorm/a/brainstorm.json" };
const agent = (over: Partial<AgentVM> = {}): AgentVM =>
    ({
        id: "t1",
        name: "Planner",
        project: "arcterm",
        transcriptPath: "C:\\u\\.claude\\projects\\x\\conv-1.jsonl",
        effortId: "e1",
        ...over,
    }) as unknown as AgentVM;
const design = (over: Partial<Omit<SavedDesign, "savedts">> = {}) => ({
    title: "Save an approved design",
    project: "arcterm",
    plan: "/p/plan.md",
    shape: "orchestrator",
    ...over,
});
const effort = (oid: string, title: string, chunks: Partial<EffortChunk>[] = []): Effort =>
    ({
        otype: "effort",
        oid,
        version: 1,
        title,
        status: "active",
        chunks: chunks.map((c) => ({ status: "pending", updatedts: 1, ...c })),
        createdts: 1,
        updatedts: 1,
    }) as unknown as Effort;

const model = {} as never;
const at = { x: 30, y: 40 };
let tell: ReturnType<typeof vi.fn>;
let efforts: Effort[];
let summaries: EffortSummary[];

function input(over: Record<string, unknown> = {}) {
    return { agent: agent(), model, design: design(), at, tell, ...over } as Parameters<typeof saveDesign>[0];
}

beforeEach(() => {
    h.log.length = 0;
    for (const fn of [
        h.rpc.EffortListCommand,
        h.rpc.EffortGetCommand,
        h.rpc.AgentsSleepAfterSaveCommand,
        h.store.createIdea,
        h.store.mutateEffortOps,
        h.pickInitiative,
        h.pushSaved,
        h.pushFailed,
        h.pushToast,
    ]) {
        fn.mockReset();
    }
    efforts = [effort("e1", "Parser work", [{ label: "plan one" }]), effort("e2", "Logging", [{ label: "plan two" }])];
    summaries = [];
    h.rpc.EffortListCommand.mockImplementation(async () => ({ efforts: summaries }));
    h.rpc.EffortGetCommand.mockImplementation(async (_c: unknown, d: { effortoid: string }) => {
        const found = efforts.find((e) => e.oid === d.effortoid);
        if (found == null) {
            throw new Error("EC-NOT-FOUND: no such effort");
        }
        return { effort: found };
    });
    h.rpc.AgentsSleepAfterSaveCommand.mockImplementation(async () => void h.log.push("arm"));
    h.store.mutateEffortOps.mockImplementation(async () => void h.log.push("write"));
    tell = vi.fn(async () => void h.log.push("tell"));
    globalStore.set(savedDesignsAtom, []);
});

describe("saveDesign: a new chunk", () => {
    it("writes one later chunk in the linked initiative, with no picker, then arms the sleep, then tells the agent", async () => {
        expect(await saveDesign(input())).toBe(true);
        expect(h.pickInitiative).not.toHaveBeenCalled();
        expect(h.store.mutateEffortOps).toHaveBeenCalledTimes(1);
        const [oref, ops] = h.store.mutateEffortOps.mock.calls[0];
        expect(oref).toBe("effort:e1");
        expect(ops).toHaveLength(1);
        expect(ops[0]).toMatchObject({
            op: "addChunk",
            label: "Save an approved design",
            later: true,
            session: "agent:t1",
            conversation: "conv-1",
            design: { title: "Save an approved design", plan: "/p/plan.md", shape: "orchestrator", savedts: 0 },
        });
        // the first note holds the title under the agent, and no tab address once the conversation is known
        expect(ops[0].note).toMatch(/^From agent "Planner", \d{4}-\d{2}-\d{2}\n\n> Save an approved design$/);
        expect(h.rpc.AgentsSleepAfterSaveCommand).toHaveBeenCalledWith({}, { tab: "t1" });
        expect(tell).toHaveBeenCalledWith("Parser work");
        expect(h.log).toEqual(["write", "arm", "tell"]);
    });

    it("makes the label unique against what the initiative holds, and keeps the title in the note", async () => {
        efforts[0] = effort("e1", "Parser work", [{ label: "Save an approved design" }]);
        await saveDesign(input());
        const op = h.store.mutateEffortOps.mock.calls[0][1][0];
        expect(op.label).toBe("Save an approved design (2)");
        expect(op.note).toMatch(/> Save an approved design$/);
    });

    it("names the chunk by the plan's file name when the design has no title", async () => {
        await saveDesign(input({ design: design({ title: undefined, plan: "C:\\p\\docs\\2026-12-17-plan.md" }) }));
        expect(h.store.mutateEffortOps.mock.calls[0][1][0].label).toBe("2026-12-17-plan.md");
    });

    it("toasts with Undo and Move to…, naming the label the chunk took", async () => {
        await saveDesign(input());
        expect(h.pushSaved).toHaveBeenCalledTimes(1);
        const t = h.pushSaved.mock.calls[0][0];
        expect(t).toMatchObject({
            initiative: { oref: "effort:e1", title: "Parser work" },
            label: "Save an approved design",
            text: "Save an approved design",
            project: "arcterm",
            model,
        });
        expect(typeof t.undo).toBe("function");
    });

    it("an agent linked to none gets the picker at the point, and a pick takes the chunk", async () => {
        h.pickInitiative.mockResolvedValue("effort:e2");
        expect(await saveDesign(input({ agent: agent({ effortId: undefined }) }))).toBe(true);
        expect(h.pickInitiative).toHaveBeenCalledWith({ mode: "save", at, project: "arcterm" });
        expect(h.store.mutateEffortOps.mock.calls[0][0]).toBe("effort:e2");
        expect(tell).toHaveBeenCalledWith("Logging");
    });

    it("a picker closed with no pick writes nothing, arms nothing and tells nothing", async () => {
        h.pickInitiative.mockResolvedValue(null);
        expect(await saveDesign(input({ agent: agent({ effortId: "" }) }))).toBe(false);
        expect(h.store.mutateEffortOps).not.toHaveBeenCalled();
        expect(h.rpc.AgentsSleepAfterSaveCommand).not.toHaveBeenCalled();
        expect(tell).not.toHaveBeenCalled();
        expect(h.pushSaved).not.toHaveBeenCalled();
    });

    it('"+ New initiative" makes one named by the design, holding the chunk', async () => {
        h.pickInitiative.mockResolvedValue("new");
        h.store.createIdea.mockImplementation(async () => {
            efforts.push(effort("n1", "Save an approved design"));
            return "effort:n1";
        });
        await saveDesign(input({ agent: agent({ effortId: undefined }) }));
        expect(h.store.createIdea).toHaveBeenCalledWith(
            "Save an approved design",
            expect.objectContaining({ project: "arcterm", agentId: "t1" })
        );
        expect(h.store.mutateEffortOps.mock.calls[0][0]).toBe("effort:n1");
        expect(tell).toHaveBeenCalledWith("Save an approved design");
    });

    it("a failed write throws, and the agent is not told nor its sleep armed", async () => {
        h.store.mutateEffortOps.mockRejectedValue(new Error("EC-DUPLICATE-LABEL: chunk exists"));
        await expect(saveDesign(input())).rejects.toThrow(/DUPLICATE/);
        expect(tell).not.toHaveBeenCalled();
        expect(h.rpc.AgentsSleepAfterSaveCommand).not.toHaveBeenCalled();
        expect(h.pushSaved).not.toHaveBeenCalled();
    });

    it("a read of the initiatives that fails throws before anything is written", async () => {
        h.rpc.EffortListCommand.mockRejectedValue(new Error("timeout"));
        await expect(saveDesign(input())).rejects.toThrow("timeout");
        expect(h.store.mutateEffortOps).not.toHaveBeenCalled();
    });

    it("a failed arm is only logged: the save goes on and the agent is told", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        h.rpc.AgentsSleepAfterSaveCommand.mockRejectedValue(new Error("no wavesrv"));
        expect(await saveDesign(input())).toBe(true);
        expect(tell).toHaveBeenCalledTimes(1);
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    it("a tell that fails leaves the chunk saved, and says so in a toast", async () => {
        tell.mockRejectedValue(new Error("The question was already answered"));
        expect(await saveDesign(input())).toBe(true);
        expect(h.store.mutateEffortOps).toHaveBeenCalledTimes(1);
        expect(h.pushSaved).toHaveBeenCalledTimes(1);
        expect(h.pushToast).toHaveBeenCalledWith(
            expect.objectContaining({
                title: "Saved, but the agent did not hear it",
                level: "error",
                message: expect.stringContaining("Parser work"),
            })
        );
    });

    it("a refusal after the picker saves nothing and is thrown as its reason", async () => {
        h.pickInitiative.mockResolvedValue("effort:e2");
        const refuse = vi.fn(() => "That question was already answered.");
        await expect(saveDesign(input({ agent: agent({ effortId: undefined }), refuse }))).rejects.toThrow(
            "That question was already answered."
        );
        expect(h.pickInitiative).toHaveBeenCalled();
        expect(h.store.mutateEffortOps).not.toHaveBeenCalled();
        expect(tell).not.toHaveBeenCalled();
    });

    it("lets a save go when nothing refuses it", async () => {
        expect(await saveDesign(input({ refuse: () => null }))).toBe(true);
    });
});

describe("saveFromCard: where a save that did not happen is told", () => {
    const REASON = "That question was already answered, so nothing was saved.";
    const unlinked = () => agent({ effortId: undefined });
    const nothingDone = () => {
        expect(h.store.mutateEffortOps).not.toHaveBeenCalled();
        expect(h.rpc.AgentsSleepAfterSaveCommand).not.toHaveBeenCalled();
        expect(tell).not.toHaveBeenCalled();
        expect(h.pushSaved).not.toHaveBeenCalled();
    };

    it("rethrows a refusal while the card is up, for its own error line, and pushes no toast", async () => {
        h.pickInitiative.mockResolvedValue("effort:e2");
        await expect(
            saveFromCard(
                () => saveDesign(input({ agent: unlinked(), refuse: () => REASON })),
                () => true
            )
        ).rejects.toThrow(REASON);
        expect(h.pushFailed).not.toHaveBeenCalled();
        nothingDone();
    });

    it("tells a refusal once the card has gone in a toast, and resolves: the ask cleared while the picker was open", async () => {
        // the card is up when the save is pressed and gone when the pick comes back (an answer typed in the terminal)
        const card = { up: true };
        h.pickInitiative.mockImplementation(async () => {
            card.up = false;
            return "effort:e2";
        });
        const refuse = () => (card.up ? null : REASON);
        await expect(
            saveFromCard(
                () => saveDesign(input({ agent: unlinked(), refuse })),
                () => card.up
            )
        ).resolves.toBeUndefined();
        expect(h.pickInitiative).toHaveBeenCalledTimes(1);
        expect(h.pushFailed).toHaveBeenCalledTimes(1);
        expect(h.pushFailed).toHaveBeenCalledWith("save it for later", new Error(REASON));
        nothingDone();
    });

    it("tells a failed write of a card that has gone in a toast too", async () => {
        h.store.mutateEffortOps.mockRejectedValue(new Error("EC-LOCKED"));
        await expect(
            saveFromCard(
                () => saveDesign(input()),
                () => false
            )
        ).resolves.toBeUndefined();
        expect(h.pushFailed).toHaveBeenCalledWith("save it for later", new Error("EC-LOCKED"));
        expect(tell).not.toHaveBeenCalled();
    });

    it.each([true, false])("pushes no failure for a save that works, the card up or not (up: %s)", async (up) => {
        await expect(
            saveFromCard(
                () => saveDesign(input()),
                () => up
            )
        ).resolves.toBeUndefined();
        expect(h.store.mutateEffortOps).toHaveBeenCalledTimes(1);
        expect(tell).toHaveBeenCalledTimes(1);
        expect(h.pushFailed).not.toHaveBeenCalled();
    });

    it("pushes no failure for a picker closed with no pick", async () => {
        h.pickInitiative.mockResolvedValue(null);
        await expect(
            saveFromCard(
                () => saveDesign(input({ agent: unlinked() })),
                () => false
            )
        ).resolves.toBeUndefined();
        expect(h.pushFailed).not.toHaveBeenCalled();
    });
});

describe("saveDesign: a second save of one brainstorm", () => {
    const found = (over: Record<string, unknown> = {}) =>
        [
            {
                oref: "effort:e2",
                title: "Logging",
                chunks: [],
                later: [
                    {
                        label: "Save an approved design",
                        status: "pending",
                        since: 1,
                        design: { title: "Old title", brainstorm: BS, savedts: 555 },
                        ...over,
                    },
                ],
            },
        ] as unknown as EffortSummary[];

    it("updates the chunk it already made, with no picker even for an agent linked to another initiative", async () => {
        summaries = found();
        expect(
            await saveDesign(input({ design: design({ brainstorm: BS, plan: undefined, spec: "/p/spec.md" }) }))
        ).toBe(true);
        expect(h.pickInitiative).not.toHaveBeenCalled();
        expect(h.store.mutateEffortOps).toHaveBeenCalledTimes(1);
        const [oref, ops] = h.store.mutateEffortOps.mock.calls[0];
        expect(oref).toBe("effort:e2");
        expect(ops).toEqual([
            {
                op: "setChunkDesign",
                chunk: "Save an approved design",
                design: expect.objectContaining({ brainstorm: BS, spec: "/p/spec.md", savedts: 0 }),
            },
            { op: "setChunkLater", chunk: "Save an approved design", later: true },
        ]);
        expect(tell).toHaveBeenCalledWith("Logging");
        expect(h.log).toEqual(["write", "arm", "tell"]);
    });

    it("reads the initiatives at the press: a stale store never decides", async () => {
        globalStore.set(savedDesignsAtom, savedDesignRefsOf(found()));
        summaries = [];
        await saveDesign(input({ design: design({ brainstorm: BS }) }));
        expect(h.store.mutateEffortOps.mock.calls[0][1][0].op).toBe("addChunk");
        // and the store was brought up to date by the read
        expect(globalStore.get(savedDesignsAtom)).toEqual([]);
    });

    it("leaves a chunk a run holds alone, and adds a new one", async () => {
        summaries = found({ workrefs: [{ kind: "run", oref: "run:r1", ts: 1 }] });
        await saveDesign(input({ design: design({ brainstorm: BS }) }));
        expect(h.store.mutateEffortOps.mock.calls[0][1][0].op).toBe("addChunk");
    });
});

describe("saveDesign: Undo", () => {
    async function undoOf(over: Record<string, unknown> = {}) {
        await saveDesign(input(over));
        h.log.length = 0;
        h.store.mutateEffortOps.mockClear();
        h.rpc.AgentsSleepAfterSaveCommand.mockClear();
        h.pushToast.mockClear();
        return h.pushSaved.mock.calls[0][0].undo as () => void;
    }
    const settle = () => new Promise<void>((r) => setTimeout(r, 0));

    it("of a save that made the chunk removes it, cancels the pending sleep and tells the agent nothing", async () => {
        const undo = await undoOf();
        undo();
        await settle();
        expect(h.store.mutateEffortOps).toHaveBeenCalledWith("effort:e1", [
            { op: "removeChunk", chunk: "Save an approved design" },
        ]);
        expect(h.rpc.AgentsSleepAfterSaveCommand).toHaveBeenLastCalledWith({}, { tab: "t1", cancel: true });
        expect(tell).toHaveBeenCalledTimes(1);
        expect(h.pushToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Save undone", check: true }));
    });

    it("removes the label the chunk took, numbered when the initiative held its title", async () => {
        efforts[0] = effort("e1", "Parser work", [{ label: "Save an approved design" }]);
        const undo = await undoOf();
        undo();
        await settle();
        expect(h.store.mutateEffortOps).toHaveBeenCalledWith("effort:e1", [
            { op: "removeChunk", chunk: "Save an approved design (2)" },
        ]);
    });

    it("of an update puts back the old design with its time, and the later mark the chunk had", async () => {
        summaries = [
            {
                oref: "effort:e2",
                title: "Logging",
                chunks: [
                    {
                        label: "Planned",
                        status: "pending",
                        design: { title: "Old", brainstorm: BS, savedts: 555 },
                    },
                ],
            },
        ] as unknown as EffortSummary[];
        const undo = await undoOf({ design: design({ brainstorm: BS }) });
        undo();
        await settle();
        expect(h.store.mutateEffortOps).toHaveBeenCalledWith("effort:e2", [
            { op: "setChunkDesign", chunk: "Planned", design: { title: "Old", brainstorm: BS, savedts: 555 } },
            { op: "setChunkLater", chunk: "Planned", later: false },
        ]);
    });

    it("a failed undo says so, leaves the sleep armed and shows no confirmation", async () => {
        const undo = await undoOf();
        h.store.mutateEffortOps.mockRejectedValue(new Error("EC-LOCKED"));
        undo();
        await settle();
        expect(h.pushFailed).toHaveBeenCalledWith("undo the save", expect.any(Error));
        expect(h.rpc.AgentsSleepAfterSaveCommand).not.toHaveBeenCalled();
        expect(h.pushToast).not.toHaveBeenCalled();
    });
});

function savedDesignRefsOf(efforts: EffortSummary[]): import("./saveddesign").SavedDesignRef[] {
    return efforts.flatMap((e) =>
        (e.later ?? []).map((l) => ({
            oref: e.oref,
            title: e.title,
            label: l.label,
            status: l.status,
            later: true,
            running: false,
            design: l.design!,
        }))
    );
}

describe("syncSavedBrainstorms", () => {
    const MARK = { oref: "effort:e1", title: "Parser work", label: "Design one" };
    const ref = (
        over: Partial<import("./saveddesign").SavedDesignRef> = {}
    ): import("./saveddesign").SavedDesignRef => ({
        ...MARK,
        status: "pending",
        later: true,
        running: false,
        design: { savedts: 100, brainstorm: BS },
        ...over,
    });
    const saved = () => getBrainstorm("t1")?.saved;

    beforeEach(() => {
        attachBrainstorm("t1", { topic: "a", cwd: "/p" }, 0);
        updateBrainstorm("t1", (s) => ({ ...s, modifiedMs: 50 }));
    });
    afterEach(() => {
        globalStore.set(brainstormsAtom, {});
    });

    it("marks the brainstorm whose design an open later chunk keeps", () => {
        globalStore.set(savedDesignsAtom, [ref()]);
        syncSavedBrainstorms();
        expect(saved()).toEqual(MARK);
    });

    it("writes nothing when the mark already reads right", () => {
        globalStore.set(savedDesignsAtom, [ref()]);
        syncSavedBrainstorms();
        const before = globalStore.get(brainstormsAtom);
        syncSavedBrainstorms();
        expect(globalStore.get(brainstormsAtom)).toBe(before);
    });

    it("takes the mark off once the chunk is gone (undone), or no longer later (a run took it)", () => {
        globalStore.set(savedDesignsAtom, [ref()]);
        syncSavedBrainstorms();
        globalStore.set(savedDesignsAtom, []);
        syncSavedBrainstorms();
        expect(saved()).toBeNull();
        globalStore.set(savedDesignsAtom, [ref()]);
        syncSavedBrainstorms();
        globalStore.set(savedDesignsAtom, [ref({ later: false, running: true })]);
        syncSavedBrainstorms();
        expect(saved()).toBeNull();
    });

    it("takes the mark off once the agent writes the file again, so the card is back", () => {
        globalStore.set(savedDesignsAtom, [ref()]);
        syncSavedBrainstorms();
        updateBrainstorm("t1", (s) => ({ ...s, modifiedMs: 500 }));
        syncSavedBrainstorms();
        expect(saved()).toBeNull();
    });

    it("follows the chunk to the initiative Move to… sent it to, which kept its saved time", () => {
        globalStore.set(savedDesignsAtom, [ref()]);
        syncSavedBrainstorms();
        globalStore.set(savedDesignsAtom, [ref({ oref: "effort:e2", title: "Logging" })]);
        syncSavedBrainstorms();
        expect(saved()).toEqual({ oref: "effort:e2", title: "Logging", label: "Design one" });
    });

    it("leaves a brainstorm no chunk keeps without a mark", () => {
        globalStore.set(savedDesignsAtom, [
            ref({
                design: {
                    savedts: 100,
                    brainstorm: { tab: "t9", path: "/q/.superpowers/brainstorm/z/brainstorm.json" },
                },
            }),
        ]);
        syncSavedBrainstorms();
        expect(saved()).toBeUndefined();
    });
});

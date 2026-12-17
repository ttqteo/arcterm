// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";
import {
    designRunPrefill,
    designRunState,
    designSourceTab,
    goneReason,
    pressDesignRun,
    queuedEntryFor,
    type DesignRunDeps,
} from "./designrun";
import type { RunHandback } from "./newrun";

const design = (over: Partial<SavedDesign> = {}): SavedDesign => ({
    title: "Dark mode",
    project: "arcterm",
    spec: "C:/p/spec.md",
    board: "C:/p/Main.dc.html",
    shape: "orchestrator",
    brainstorm: { tab: "tab-1", path: "C:/p/brainstorm.json" },
    savedts: 100,
    ...over,
});
const chunk = (over: Record<string, unknown> = {}) => ({
    label: "Dark mode (2)",
    status: "pending",
    workrefs: [] as ChunkWorkRef[],
    design: design(),
    ...over,
});
const entry = (over: Partial<RunQueueEntry> = {}, chunks?: RunEffortRef[]): RunQueueEntry =>
    ({
        id: "q1",
        data: { chunks: chunks ?? [{ effortoid: "e1", chunklabel: "Dark mode (2)" }] },
        title: "t",
        projectpath: "C:/p",
        queuedts: 1,
        state: "queued",
        ...over,
    }) as RunQueueEntry;

describe("queuedEntryFor", () => {
    it("finds the entry whose chunks name this chunk of this initiative", () => {
        const e = entry();
        expect(
            queuedEntryFor(
                [entry({ id: "other" }, [{ effortoid: "e2", chunklabel: "Dark mode (2)" }]), e],
                "e1",
                "Dark mode (2)"
            )
        ).toBe(e);
    });
    it("finds none for an entry with no chunks, or another label", () => {
        expect(queuedEntryFor([entry({}, [])], "e1", "Dark mode (2)")).toBeUndefined();
        expect(queuedEntryFor([{ ...entry(), data: {} } as RunQueueEntry], "e1", "Dark mode (2)")).toBeUndefined();
        expect(queuedEntryFor([entry()], "e1", "Another")).toBeUndefined();
    });
});

describe("designRunState", () => {
    const state = (c: ReturnType<typeof chunk>, queue: RunQueueEntry[] = [], gone: string[] = []) =>
        designRunState(c, "e1", queue, new Set(gone));

    it("is New run on an open chunk that keeps a design, whether it is later or in the plan", () => {
        for (const status of ["pending", "active", "blocked"]) {
            expect(state(chunk({ status }))).toEqual({ kind: "new" });
        }
    });
    it("draws nothing for a chunk with no design", () => {
        expect(state(chunk({ design: undefined }))).toBeNull();
    });
    it("draws nothing for a chunk that has left the open ones", () => {
        for (const status of ["done", "skipped", "deferred", "proposed"]) {
            expect(state(chunk({ status }))).toBeNull();
        }
    });
    it("draws nothing while a run holds the chunk, and an agent's hold is no run's", () => {
        const run = { kind: "run", oref: "run:r1", ts: 1 };
        const agent = { kind: "agent", oref: "tab:t1", ts: 1 };
        expect(state(chunk({ workrefs: [run] }))).toBeNull();
        expect(state(chunk({ workrefs: [agent] }))).toEqual({ kind: "new" });
        expect(state(chunk({ workrefs: [agent, run] }))).toBeNull();
    });
    it("is Queued while an entry waits with this chunk, and its blocked reason when it can never start", () => {
        expect(state(chunk(), [entry()])).toEqual({ kind: "queued" });
        expect(state(chunk(), [entry({ state: "blocked", reason: "the plan file is gone" })])).toEqual({
            kind: "blocked",
            reason: "the plan file is gone",
        });
        expect(state(chunk(), [entry({ state: "blocked" })])).toEqual({ kind: "blocked", reason: "" });
    });
    it("ignores an entry that names another chunk, so removing the entry brings New run back", () => {
        expect(state(chunk(), [entry({}, [{ effortoid: "e1", chunklabel: "Other" }])])).toEqual({ kind: "new" });
        expect(state(chunk(), [])).toEqual({ kind: "new" });
    });
    it("is off and names the spec or the plan that is not on disk, in the design's order", () => {
        const c = chunk({ design: design({ plan: "C:/p/plan.md" }) });
        expect(state(c, [], ["C:/p/plan.md"])).toEqual({ kind: "off", missing: ["C:/p/plan.md"] });
        expect(state(c, [], ["C:/p/plan.md", "C:/p/spec.md"])).toEqual({
            kind: "off",
            missing: ["C:/p/spec.md", "C:/p/plan.md"],
        });
    });
    it("is not off for a board that is gone, nor for a file the design does not name", () => {
        expect(state(chunk(), [], ["C:/p/Main.dc.html", "C:/p/plan.md"])).toEqual({ kind: "new" });
    });
    it("reads the queue before the files: a run on its way is not blocked by a file read", () => {
        expect(state(chunk(), [entry()], ["C:/p/spec.md"])).toEqual({ kind: "queued" });
    });
});

describe("goneReason", () => {
    it("names one file by its last segment", () => {
        expect(goneReason(["C:/p/docs/spec.md"])).toBe("spec.md is not on disk");
        expect(goneReason(["C:\\p\\docs\\spec.md"])).toBe("spec.md is not on disk");
    });
    it("names both when both are gone", () => {
        expect(goneReason(["C:/p/spec.md", "C:/p/plan.md"])).toBe("spec.md and plan.md are not on disk");
    });
});

describe("designSourceTab", () => {
    const agents = [{ id: "tab-1" }, { id: "tab-2" }];
    it("finds the tab the brainstorm was saved from", () => {
        expect(designSourceTab(design(), agents, () => null)).toEqual({ id: "tab-1" });
    });
    it("finds none when the design has no brainstorm or the tab is gone", () => {
        expect(designSourceTab(design({ brainstorm: undefined }), agents, () => null)).toBeNull();
        expect(
            designSourceTab(design({ brainstorm: { tab: "gone", path: "C:/p/brainstorm.json" } }), agents, () => null)
        ).toBeNull();
    });
    it("keeps the tab whose attached brainstorm is the same file, whatever the separators and case", () => {
        expect(designSourceTab(design(), agents, () => "c:\\P\\brainstorm.json")).toEqual({ id: "tab-1" });
    });
    it("drops the tab that now has another brainstorm attached: the run's id would go into the wrong file", () => {
        expect(designSourceTab(design(), agents, () => "C:/other/brainstorm.json")).toBeNull();
    });
});

describe("designRunPrefill", () => {
    const ref = { effortoid: "e1", chunklabel: "Dark mode (2)" };
    const handback: RunHandback = { started: vi.fn() };
    const prefill = (d: SavedDesign, opts: Parameters<typeof designRunPrefill>[2] = {}) =>
        designRunPrefill(d, ref, opts);

    it("without a plan: the goal Approve would have written, the spec, the board and the shape, and this chunk", () => {
        expect(prefill(design())).toEqual({
            projectName: "arcterm",
            goal: "Build Dark mode as specified in C:/p/spec.md.",
            shape: "orchestrator",
            prototype: "C:/p/Main.dc.html",
            specPath: "C:/p/spec.md",
            chunks: [ref],
        });
    });
    it("takes the design's own title for the goal, not the chunk's label, which may be cut or numbered", () => {
        expect(prefill(design({ spec: undefined, board: undefined })).goal).toBe("Build Dark mode.");
    });
    it("falls back to the chunk's label when the design kept no title", () => {
        expect(prefill(design({ title: undefined, spec: undefined })).goal).toBe("Build Dark mode (2).");
    });
    it("keeps a quick run quick when there is no board to attach, and an orchestrator run otherwise", () => {
        expect(prefill(design({ shape: "quick", board: undefined })).shape).toBe("quick");
        expect(prefill(design({ shape: "quick" })).shape).toBe("orchestrator");
        expect(prefill(design({ shape: undefined, board: undefined })).shape).toBe("orchestrator");
    });
    it("with a plan: an orchestrator start from the plan, with no goal, whatever else the design holds", () => {
        const out = prefill(design({ plan: "C:/p/plan.md", shape: "quick", board: undefined }));
        expect(out).toMatchObject({ planPath: "C:/p/plan.md", goal: "", shape: "orchestrator", chunks: [ref] });
    });
    it("with a plan: the spec still rides for the When row, and the board does not: the plan names its own", () => {
        const out = prefill(design({ plan: "C:/p/plan.md" }));
        expect(out.specPath).toBe("C:/p/spec.md");
        expect(out).not.toHaveProperty("prototype");
    });
    it("uses the chunk's initiative's project when the design kept none", () => {
        expect(prefill(design({ project: undefined }), { fallbackProject: "thesis" }).projectName).toBe("thesis");
        expect(prefill(design({ project: undefined })).projectName).toBe("");
    });
    it("a board that is gone opens without it and says so", () => {
        const out = prefill(design(), { boardGone: true });
        expect(out.prototype).toBeUndefined();
        expect(out.note).toBe("Main.dc.html is not on disk, so this opens without the board.");
    });
    it("carries the source brainstorm and what it hears back, and neither without them", () => {
        const withTab = prefill(design(), { source: { handback } });
        expect(withTab.brainstorm).toEqual({ tab: "tab-1", path: "C:/p/brainstorm.json" });
        expect(withTab.handback).toBe(handback);
        const without = prefill(design());
        expect(without).not.toHaveProperty("brainstorm");
        expect(without).not.toHaveProperty("handback");
    });
});

describe("pressDesignRun", () => {
    const input = (d: SavedDesign = design()) => ({
        design: d,
        oid: "e1",
        label: "Dark mode (2)",
        fallbackProject: "arcterm",
    });
    const deps = (over: Partial<DesignRunDeps<{ id: string }>> = {}): DesignRunDeps<{ id: string }> => ({
        exists: vi.fn(async () => true),
        agents: () => [{ id: "tab-1" }],
        attachedPath: () => null,
        handback: vi.fn(() => ({ started: vi.fn() })),
        open: vi.fn(),
        ...over,
    });

    it("opens the launcher with the prefill, reading the files first", async () => {
        const d = deps();
        expect(await pressDesignRun(d, input())).toEqual({ kind: "opened" });
        expect(d.exists).toHaveBeenCalledWith("C:/p/spec.md");
        expect(d.exists).toHaveBeenCalledWith("C:/p/Main.dc.html");
        expect(d.open).toHaveBeenCalledTimes(1);
        const prefill = vi.mocked(d.open).mock.calls[0][0];
        expect(prefill).toMatchObject({
            projectName: "arcterm",
            chunks: [{ effortoid: "e1", chunklabel: "Dark mode (2)" }],
        });
        expect(prefill.brainstorm).toEqual({ tab: "tab-1", path: "C:/p/brainstorm.json" });
        expect(d.handback).toHaveBeenCalledWith({ id: "tab-1" }, "C:/p/brainstorm.json");
    });
    it("opens nothing, and names the file, when the spec is gone at the press", async () => {
        const d = deps({ exists: vi.fn(async (p: string) => p !== "C:/p/spec.md") });
        expect(await pressDesignRun(d, input())).toEqual({ kind: "gone", missing: ["C:/p/spec.md"] });
        expect(d.open).not.toHaveBeenCalled();
    });
    it("opens nothing when the plan is gone", async () => {
        const d = deps({ exists: vi.fn(async (p: string) => p !== "C:/p/plan.md") });
        expect(await pressDesignRun(d, input(design({ plan: "C:/p/plan.md" })))).toEqual({
            kind: "gone",
            missing: ["C:/p/plan.md"],
        });
        expect(d.open).not.toHaveBeenCalled();
    });
    it("opens without the board, with the line, when only the board is gone", async () => {
        const d = deps({ exists: vi.fn(async (p: string) => p !== "C:/p/Main.dc.html") });
        expect(await pressDesignRun(d, input())).toEqual({ kind: "opened" });
        const prefill = vi.mocked(d.open).mock.calls[0][0];
        expect(prefill.prototype).toBeUndefined();
        expect(prefill.note).toContain("Main.dc.html");
    });
    it("opens with no brainstorm and no handback when the tab is gone, and the run starts all the same", async () => {
        const d = deps({ agents: () => [] });
        expect(await pressDesignRun(d, input())).toEqual({ kind: "opened" });
        const prefill = vi.mocked(d.open).mock.calls[0][0];
        expect(prefill).not.toHaveProperty("brainstorm");
        expect(prefill).not.toHaveProperty("handback");
        expect(d.handback).not.toHaveBeenCalled();
    });
    it("opens with neither when the tab now has another brainstorm attached", async () => {
        const d = deps({ attachedPath: () => "C:/other/brainstorm.json" });
        await pressDesignRun(d, input());
        const prefill = vi.mocked(d.open).mock.calls[0][0];
        expect(prefill).not.toHaveProperty("brainstorm");
        expect(d.handback).not.toHaveBeenCalled();
    });
});

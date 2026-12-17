// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { parseBrainstorm, type BrainstormFile } from "./brainstormmodel";
import {
    approvedDesign,
    designFor,
    designLabel,
    removeSavedOps,
    restoreDesignOps,
    saveTargetTitle,
    savedChanges,
    savedDesignRefs,
    savedForBrainstorm,
    savedLoadKey,
    updateDesignOps,
    type SavedDesignRef,
} from "./saveddesign";

const design = (over: Partial<SavedDesign> = {}): SavedDesign => ({ savedts: 100, ...over });
const ref = (over: Partial<SavedDesignRef> = {}): SavedDesignRef => ({
    oref: "effort:e1",
    title: "Parser work",
    label: "Design one",
    status: "pending",
    later: true,
    running: false,
    design: design({ brainstorm: { tab: "t1", path: "/p/.superpowers/brainstorm/a/brainstorm.json" } }),
    ...over,
});
const BS = { tab: "t1", path: "/p/.superpowers/brainstorm/a/brainstorm.json" };

describe("savedDesignRefs", () => {
    const efforts = [
        {
            oref: "effort:e1",
            title: "Parser work",
            chunks: [
                { label: "plain", status: "pending" },
                {
                    label: "from a run",
                    status: "active",
                    design: design({ title: "T" }),
                    workrefs: [{ kind: "run", oref: "run:r1", ts: 1 }],
                },
            ],
            later: [
                { label: "kept", status: "pending", since: 1, design: design({ title: "K" }) },
                { label: "no design", status: "pending", since: 1 },
            ],
        },
        { oref: "effort:e2", title: "Other", chunks: [], later: [] },
    ] as unknown as EffortSummary[];

    it("lists the chunks that keep a design, with their initiative, plan chunks first", () => {
        expect(savedDesignRefs(efforts)).toEqual([
            {
                oref: "effort:e1",
                title: "Parser work",
                label: "from a run",
                status: "active",
                later: false,
                running: true,
                design: design({ title: "T" }),
            },
            {
                oref: "effort:e1",
                title: "Parser work",
                label: "kept",
                status: "pending",
                later: true,
                running: false,
                design: design({ title: "K" }),
            },
        ]);
    });

    it("reads a run from the ref's kind or its oref, and an agent's ref is no run", () => {
        const one = (workrefs: unknown) =>
            savedDesignRefs([
                {
                    oref: "effort:e",
                    title: "x",
                    later: [{ label: "a", status: "pending", design: design(), workrefs }],
                },
            ] as unknown as EffortSummary[])[0].running;
        expect(one([{ kind: "run", oref: "run:1", ts: 1 }])).toBe(true);
        expect(one([{ kind: "", oref: "run:1", ts: 1 }])).toBe(true);
        expect(one([{ kind: "agent", oref: "agent:t", ts: 1 }])).toBe(false);
        expect(one(undefined)).toBe(false);
    });

    it("is empty for no initiatives or none with a design", () => {
        expect(savedDesignRefs([])).toEqual([]);
        expect(savedDesignRefs([{ oref: "effort:e", title: "x" } as EffortSummary])).toEqual([]);
    });
});

describe("designFor", () => {
    it("finds the open chunk whose design names the same brainstorm.json", () => {
        const r = ref();
        expect(designFor([r], { brainstorm: BS })).toBe(r);
    });

    it("never matches a chunk of another brainstorm, or a design with no brainstorm", () => {
        expect(designFor([ref()], { brainstorm: { tab: "t1", path: "/p/other/brainstorm.json" } })).toBeNull();
        expect(designFor([ref({ design: design({ plan: "/p/plan.md" }) })], { brainstorm: BS })).toBeNull();
    });

    it("leaves out a chunk that is not open, and one a run holds", () => {
        for (const status of ["done", "skipped", "deferred", "proposed"]) {
            expect(designFor([ref({ status })], { brainstorm: BS })).toBeNull();
        }
        for (const status of ["pending", "active", "blocked"]) {
            expect(designFor([ref({ status })], { brainstorm: BS })).not.toBeNull();
        }
        expect(designFor([ref({ running: true })], { brainstorm: BS })).toBeNull();
    });

    it("takes a later chunk before one in the plan, then the newest save", () => {
        const plan = ref({ label: "in the plan", later: false, design: design({ brainstorm: BS, savedts: 900 }) });
        const old = ref({ label: "old", design: design({ brainstorm: BS, savedts: 100 }) });
        const fresh = ref({ label: "fresh", design: design({ brainstorm: BS, savedts: 500 }) });
        expect(designFor([plan, old, fresh], { brainstorm: BS })?.label).toBe("fresh");
        expect(designFor([plan], { brainstorm: BS })?.label).toBe("in the plan");
        const newerPlan = ref({ label: "newer plan", later: false, design: design({ brainstorm: BS, savedts: 999 }) });
        expect(designFor([plan, newerPlan], { brainstorm: BS })?.label).toBe("newer plan");
    });

    it("matches a plan with no brainstorm on the same plan path", () => {
        const kept = ref({ design: design({ plan: "/p/docs/plan.md" }) });
        expect(designFor([kept], { plan: "/p/docs/plan.md" })).toBe(kept);
        expect(designFor([kept], { plan: "/p/docs/other.md" })).toBeNull();
        expect(designFor([kept], {})).toBeNull();
    });

    it("compares paths whatever the slashes, and the case of a Windows path", () => {
        const kept = ref({ design: design({ plan: "C:\\Work\\Docs\\plan.md" }) });
        expect(designFor([kept], { plan: "c:/work/docs/plan.md" })).toBe(kept);
        const posix = ref({ design: design({ plan: "/p/Plan.md" }) });
        expect(designFor([posix], { plan: "/p/plan.md" })).toBeNull();
    });

    it("never matches an empty path", () => {
        expect(designFor([ref({ design: design({ plan: "" }) })], { plan: "" })).toBeNull();
    });
});

describe("saveTargetTitle", () => {
    it("names the initiative of the chunk it updates first", () => {
        expect(saveTargetTitle({ title: "Parser work" }, true, "Linked one")).toBe("Parser work");
        expect(saveTargetTitle({ title: "Parser work" }, false, undefined)).toBe("Parser work");
    });

    it("names the linked initiative, or says so while its title has not loaded", () => {
        expect(saveTargetTitle(null, true, "  Linked one ")).toBe("Linked one");
        expect(saveTargetTitle(null, true, undefined)).toBe("its initiative");
        expect(saveTargetTitle(null, true, "   ")).toBe("its initiative");
    });

    it("is null where the picker opens", () => {
        expect(saveTargetTitle(null, false, "ignored")).toBeNull();
    });
});

describe("designLabel", () => {
    it("is the design's title on one line", () => {
        expect(designLabel({ title: "  Save   an\napproved design " })).toBe("Save an approved design");
    });

    it("falls back to the plan's file name, then the spec's", () => {
        expect(designLabel({ plan: "C:\\p\\docs\\2026-12-17-plan.md" })).toBe("2026-12-17-plan.md");
        expect(designLabel({ title: " ", spec: "/p/docs/spec.md" })).toBe("spec.md");
        expect(designLabel({})).toBe("Saved design");
    });
});

describe("the batches", () => {
    it("an update replaces the design and puts the later mark back", () => {
        const d = design({ title: "T", savedts: 0 });
        expect(updateDesignOps("Design one", d)).toEqual([
            { op: "setChunkDesign", chunk: "Design one", design: d },
            { op: "setChunkLater", chunk: "Design one", later: true },
        ]);
    });

    it("names a chunk with an all-digit label by its label, not its position", () => {
        expect(updateDesignOps("42", design())[0].chunk).toBe("=42");
        expect(removeSavedOps("42")).toEqual([{ op: "removeChunk", chunk: "=42" }]);
    });

    it("the undo of an update puts back the old design with its time, and the mark the chunk had", () => {
        const before = ref({ later: false, design: design({ title: "Old", savedts: 123 }) });
        expect(restoreDesignOps(before)).toEqual([
            { op: "setChunkDesign", chunk: "Design one", design: before.design },
            { op: "setChunkLater", chunk: "Design one", later: false },
        ]);
    });

    it("the undo of a save that made the chunk removes it", () => {
        expect(removeSavedOps("Design one")).toEqual([{ op: "removeChunk", chunk: "Design one" }]);
    });
});

describe("savedForBrainstorm", () => {
    const at = (modifiedMs: number | null) => ({ path: BS.path, modifiedMs });

    it("names the initiative and the chunk that keep this brainstorm's design", () => {
        expect(savedForBrainstorm([ref()], at(50))).toEqual({
            oref: "effort:e1",
            title: "Parser work",
            label: "Design one",
        });
    });

    it("reads a design saved at the file's last write as saved, and one saved before it as not", () => {
        expect(savedForBrainstorm([ref()], at(100))).not.toBeNull();
        expect(savedForBrainstorm([ref()], at(101))).toBeNull();
    });

    it("has nothing while Arc has no time for the file", () => {
        expect(savedForBrainstorm([ref()], at(null))).toBeNull();
    });

    it("leaves out a chunk that is not later any more, is not open, or carries a run", () => {
        expect(savedForBrainstorm([ref({ later: false })], at(50))).toBeNull();
        expect(savedForBrainstorm([ref({ status: "complete" })], at(50))).toBeNull();
        expect(savedForBrainstorm([ref({ running: true })], at(50))).toBeNull();
    });

    it("matches the brainstorm by its path, in either spelling of the slashes", () => {
        const other = ref({
            design: design({ brainstorm: { tab: "t9", path: "/p/.superpowers/brainstorm/b/brainstorm.json" } }),
        });
        expect(savedForBrainstorm([other], at(50))).toBeNull();
        expect(
            savedForBrainstorm([ref()], { path: "\\p\\.superpowers\\brainstorm\\a\\brainstorm.json", modifiedMs: 50 })
        ).not.toBeNull();
        const win = ref({
            design: design({ brainstorm: { tab: "t1", path: "C:\\p\\.superpowers\\brainstorm\\a\\brainstorm.json" } }),
        });
        expect(
            savedForBrainstorm([win], { path: "c:/p/.superpowers/brainstorm/a/brainstorm.json", modifiedMs: 50 })
        ).not.toBeNull();
    });

    it("takes the newest save when two chunks keep it", () => {
        const older = ref({ label: "Old", design: design({ savedts: 100, brainstorm: BS }) });
        const newer = ref({
            label: "New",
            oref: "effort:e2",
            title: "Other",
            design: design({ savedts: 200, brainstorm: BS }),
        });
        expect(savedForBrainstorm([older, newer], at(50))).toEqual({ oref: "effort:e2", title: "Other", label: "New" });
    });

    it("is none without chunks", () => {
        expect(savedForBrainstorm([], at(50))).toBeNull();
    });
});

describe("savedChanges", () => {
    const state = (over: Record<string, unknown> = {}) => ({ path: BS.path, modifiedMs: 50, ...over });
    const mark = { oref: "effort:e1", title: "Parser work", label: "Design one" };

    it("marks a brainstorm whose design a chunk keeps, and nothing that already reads right", () => {
        expect(savedChanges([ref()], { a: state() })).toEqual({ a: mark });
        expect(savedChanges([ref()], { a: state({ saved: mark }) })).toEqual({});
        expect(savedChanges([], { a: state() })).toEqual({});
    });

    it("clears a mark the chunk no longer backs: undone, ticked off, or the file written again", () => {
        expect(savedChanges([], { a: state({ saved: mark }) })).toEqual({ a: null });
        expect(savedChanges([ref({ status: "complete" })], { a: state({ saved: mark }) })).toEqual({ a: null });
        expect(savedChanges([ref()], { a: state({ saved: mark, modifiedMs: 500 }) })).toEqual({ a: null });
    });

    it("follows the chunk to another initiative or label, comparing by value", () => {
        const moved = ref({ oref: "effort:e2", title: "Other" });
        expect(savedChanges([moved], { a: state({ saved: mark }) })).toEqual({
            a: { oref: "effort:e2", title: "Other", label: "Design one" },
        });
        expect(savedChanges([ref()], { a: state({ saved: { ...mark } }) })).toEqual({});
    });
});

describe("savedLoadKey", () => {
    it("is empty with no brainstorm attached", () => {
        expect(savedLoadKey({})).toBe("");
    });

    it("changes with a brainstorm attached and with a file written, and not with the order", () => {
        const a = { path: "/p/a/brainstorm.json", modifiedMs: 1 };
        const b = { path: "/p/b/brainstorm.json", modifiedMs: 2 };
        const one = savedLoadKey({ t1: a });
        expect(savedLoadKey({ t1: a, t2: b })).not.toBe(one);
        expect(savedLoadKey({ t1: { ...a, modifiedMs: 9 } })).not.toBe(one);
        expect(savedLoadKey({ t2: b, t1: a })).toBe(savedLoadKey({ t1: a, t2: b }));
        expect(savedLoadKey({ t1: { ...a, modifiedMs: null } })).not.toBe(one);
    });
});

describe("approvedDesign", () => {
    const file = (over: Record<string, unknown> = {}): BrainstormFile => {
        const parsed = parseBrainstorm(
            JSON.stringify({
                v: 1,
                title: "Save an approved design",
                spec: "docs/superpowers/specs/spec.md",
                canvas: "save",
                parts: [{ id: "main", title: "Main", state: "yours", boards: ["Around.dc.html"] }],
                done: true,
                question: null,
                working: null,
                history: [],
                check: null,
                run: null,
                runShape: "orchestrator",
                ...over,
            })
        );
        if (!("file" in parsed)) {
            throw new Error(parsed.error);
        }
        return parsed.file;
    };
    const a = { projectName: "arcterm", cwd: "/p", tab: "t1", path: BS.path };

    it("keeps what Approve would open New run with, the design's title and the brainstorm", () => {
        expect(approvedDesign(file(), a)).toEqual({
            title: "Save an approved design",
            project: "arcterm",
            spec: "/p/docs/superpowers/specs/spec.md",
            board: "/p/.superpowers/design/save/project/Around.dc.html",
            shape: "orchestrator",
            brainstorm: { tab: "t1", path: BS.path },
        });
    });

    it("leaves out the spec and the board a design has none of, and keeps a quick run's shape", () => {
        const d = approvedDesign(
            file({ spec: "", canvas: undefined, parts: [{ id: "m", title: "M", state: "yours" }], runShape: "quick" }),
            a
        );
        expect(d.spec).toBeUndefined();
        expect(d.board).toBeUndefined();
        expect(d.shape).toBe("quick");
    });
});

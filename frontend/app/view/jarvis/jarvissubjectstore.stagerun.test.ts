// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Stage never paints a cut row (docs/superpowers/specs/2026-12-09-large-launch-answers-design.md, decision 3): the
// active channel's run list comes cut (a goal of 300 characters, no report, no evidence sections), so the run the Stage
// shows resolves its id from that list and is the run's own WOS object. A cut row painted first would show a cut goal.

import type { PrimitiveAtom } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
// an object atom per oref, null until a test puts the object in it: a run whose load has not landed reads null
vi.mock("@/app/store/wos", async () => {
    const { atom } = await import("jotai");
    const { globalStore } = await import("@/app/store/jotaiStore");
    const atoms = new Map<string, PrimitiveAtom<unknown>>();
    const objectAtom = (oref: string) => {
        let a = atoms.get(oref);
        if (a == null) {
            a = atom<unknown>(null) as PrimitiveAtom<unknown>;
            atoms.set(oref, a);
        }
        return a;
    };
    return {
        makeORef: (otype: string, oid: string) => `${otype}:${oid}`,
        getWaveObjectAtom: objectAtom,
        loadAndPinWaveObject: async () => null,
        setTestObject: (oref: string, value: unknown) => globalStore.set(objectAtom(oref), value),
        clearTestObjects: () => atoms.forEach((a) => globalStore.set(a, null)),
    };
});

import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { activeChannelIdAtom, activeChannelRunsAtom } from "@/app/view/agents/channelsstore";
import { activeRunIdAtom, activeSubjectAtom, composingRunAtom, stageRunAtom } from "./jarvissubjectstore";

const wos = WOS as unknown as {
    setTestObject: (oref: string, value: unknown) => void;
    clearTestObjects: () => void;
};

const LONG_GOAL = "Cut the large answers\n" + "x".repeat(500);

// a run as the channel's list carries it: the goal cut, no report, no evidence sections
const cutRow = (id: string, over: Partial<Run> = {}) =>
    ({
        otype: "run",
        oid: id,
        id,
        version: 3,
        status: "done",
        goal: LONG_GOAL.slice(0, 300),
        createdts: 1,
        ...over,
    }) as Run;
// the same run as its own object holds it
const wholeRun = (id: string, over: Partial<Run> = {}) =>
    ({
        ...cutRow(id),
        goal: LONG_GOAL,
        report: "The report, in full.",
        evidence: { summary: "Sealed summary", files: [{ path: "a.go" }] },
        ...over,
    }) as unknown as Run;

beforeEach(() => {
    wos.clearTestObjects();
    wos.setTestObject("channel:c1", { otype: "channel", oid: "c1", version: 1 });
    globalStore.set(activeChannelIdAtom, "c1");
    globalStore.set(activeSubjectAtom, { kind: "channel", id: "c1" });
    globalStore.set(activeRunIdAtom, {});
    globalStore.set(composingRunAtom, {});
    globalStore.set(activeChannelRunsAtom, []);
});

describe("stageRunAtom", () => {
    it("is null while the run's own object is still loading: the cut row in the list is never the Stage's run", () => {
        globalStore.set(activeChannelRunsAtom, [cutRow("r1", { status: "executing" })]);
        expect(globalStore.get(stageRunAtom)).toBeNull();
    });

    it("is the run's whole object once it is loaded, with its whole goal, report and evidence", () => {
        globalStore.set(activeChannelRunsAtom, [cutRow("r1", { status: "executing" })]);
        const whole = wholeRun("r1", { status: "executing" });
        wos.setTestObject("run:r1", whole);
        const stage = globalStore.get(stageRunAtom);
        expect(stage).toBe(whole);
        expect(stage?.goal).toBe(LONG_GOAL);
        expect(stage?.report).toBe("The report, in full.");
        expect(stage?.evidence?.summary).toBe("Sealed summary");
    });

    it("resolves the run from the list as before: the selected run, else the newest live one", () => {
        wos.setTestObject("run:r-old", wholeRun("r-old", { status: "executing", createdts: 1 }));
        wos.setTestObject("run:r-new", wholeRun("r-new", { status: "executing", createdts: 2 }));
        globalStore.set(activeChannelRunsAtom, [
            cutRow("r-old", { status: "executing", createdts: 1 }),
            cutRow("r-new", { status: "executing", createdts: 2 }),
        ]);
        expect(globalStore.get(stageRunAtom)?.id).toBe("r-new");
        globalStore.set(activeRunIdAtom, { c1: "r-old" });
        expect(globalStore.get(stageRunAtom)?.id).toBe("r-old");
    });

    it("is null for a run the list does not hold, though its object is loaded", () => {
        wos.setTestObject("run:elsewhere", wholeRun("elsewhere"));
        globalStore.set(activeRunIdAtom, { c1: "elsewhere" });
        // r1 is terminal, so the list has no live default either
        globalStore.set(activeChannelRunsAtom, [cutRow("r1")]);
        expect(globalStore.get(stageRunAtom)).toBeNull();
    });

    it("is null while a new run is being composed, whatever the list holds", () => {
        wos.setTestObject("run:r1", wholeRun("r1", { status: "executing" }));
        globalStore.set(activeChannelRunsAtom, [cutRow("r1", { status: "executing" })]);
        globalStore.set(composingRunAtom, { c1: true });
        expect(globalStore.get(stageRunAtom)).toBeNull();
    });

    it("is null when the subject has not caught up with the active channel", () => {
        wos.setTestObject("run:r1", wholeRun("r1", { status: "executing" }));
        globalStore.set(activeChannelRunsAtom, [cutRow("r1", { status: "executing" })]);
        globalStore.set(activeSubjectAtom, { kind: "channel", id: "c2" });
        expect(globalStore.get(stageRunAtom)).toBeNull();
    });

    it("is null for a subject that is not a channel", () => {
        wos.setTestObject("run:r1", wholeRun("r1", { status: "executing" }));
        globalStore.set(activeChannelRunsAtom, [cutRow("r1", { status: "executing" })]);
        globalStore.set(activeSubjectAtom, { kind: "briefing", id: "all" });
        expect(globalStore.get(stageRunAtom)).toBeNull();
    });
});

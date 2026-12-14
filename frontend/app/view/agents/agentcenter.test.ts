// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { atom, createStore } from "jotai";
import { beforeEach, describe, expect, it } from "vitest";
import {
    centerModeAtom,
    leaveCenter,
    overviewProjectAtom,
    pairSelAtom,
    showCouncil,
    showCouncilSetup,
    showCouncilSetupWithAgents,
    showPair,
    showProjectOverview,
    showTerminal,
} from "./agentcenter";
import type { AgentsViewModel, SurfaceKey } from "./agents";
import { draftWithAgents, emptyCouncilDraft } from "./councilmodel";
import {
    councilAtom,
    councilListAtom,
    councilOnlyAtom,
    councilSelAtom,
    councilSetupDraftAtom,
    councilSetupProjectAtom,
    councilViewAtom,
} from "./councilstore";
import { devMockPairsAtom, pairSeenAtom } from "./pairstore";

const stub = () =>
    ({
        surfaceAtom: atom<SurfaceKey>("cockpit"),
    }) as unknown as AgentsViewModel;

// a pair holding `count` messages, as far as the opener reads it
const pairViewWith = (id: string, count: number): PairView =>
    ({
        id,
        messagecount: count,
        messages: Array.from({ length: count }, (_, i) => ({ id: `m${i}`, from: "worker" })),
    }) as unknown as PairView;

beforeEach(() => globalStore.set(centerModeAtom, "terminal"));

describe("centerModeAtom", () => {
    it("starts on the terminal", () => {
        // a fresh store, not globalStore: beforeEach has already set that one
        expect(createStore().get(centerModeAtom)).toBe("terminal");
    });
});

describe("openers", () => {
    it("showTerminal returns the centre to the terminal", () => {
        globalStore.set(centerModeAtom, "project");
        showTerminal();
        expect(globalStore.get(centerModeAtom)).toBe("terminal");
    });
});

describe("leaveCenter", () => {
    it("goes from the Overview, a council, a held agent or the review back to the terminal", () => {
        for (const mode of ["project", "council", "held", "review"] as const) {
            globalStore.set(centerModeAtom, mode);
            leaveCenter();
            expect(globalStore.get(centerModeAtom)).toBe("terminal");
        }
    });

    it("keeps the project the Overview showed", () => {
        showProjectOverview("mit-thesis");
        leaveCenter();
        expect(globalStore.get(overviewProjectAtom)).toBe("mit-thesis");
    });
});

describe("showProjectOverview", () => {
    it("opens the project's Overview in the centre", () => {
        showProjectOverview("arcterm");
        expect(globalStore.get(centerModeAtom)).toBe("project");
        expect(globalStore.get(overviewProjectAtom)).toBe("arcterm");
    });

    it("lands on the Agent surface when given the model", () => {
        const model = stub();
        showProjectOverview("arcterm", model);
        expect(globalStore.get(model.surfaceAtom)).toBe("agent");
    });

    it("leaves the review's page when an agent is chosen", () => {
        globalStore.set(centerModeAtom, "review");
        showTerminal();
        expect(globalStore.get(centerModeAtom)).toBe("terminal");
    });

    it("leaves the Overview when an agent is chosen", () => {
        showProjectOverview("arcterm");
        showTerminal();
        expect(globalStore.get(centerModeAtom)).toBe("terminal");
    });
});

describe("showPair", () => {
    beforeEach(() => {
        globalStore.set(pairSelAtom, null);
        globalStore.set(devMockPairsAtom, null);
        globalStore.set(pairSeenAtom("p1"), 0);
    });

    it("opens the pair's conversation in the centre", () => {
        showPair("p1");
        expect(globalStore.get(centerModeAtom)).toBe("pair");
        expect(globalStore.get(pairSelAtom)).toBe("p1");
    });

    it("marks the conversation seen: every message it holds", () => {
        globalStore.set(devMockPairsAtom, [pairViewWith("p1", 5)]);
        showPair("p1");
        expect(globalStore.get(pairSeenAtom("p1"))).toBe(5);
    });

    it("leaves what was seen alone for a pair it holds nothing of", () => {
        globalStore.set(pairSeenAtom("p1"), 2);
        showPair("p1");
        expect(globalStore.get(pairSeenAtom("p1"))).toBe(2);
    });

    it("lands on the Agent surface when given the model, and leaves the surface alone without one", () => {
        const model = stub();
        showPair("p1");
        expect(globalStore.get(model.surfaceAtom)).toBe("cockpit");
        showPair("p1", model);
        expect(globalStore.get(model.surfaceAtom)).toBe("agent");
    });

    it("leaves the conversation when an agent is chosen, and keeps the pair it showed", () => {
        showPair("p1");
        showTerminal();
        expect(globalStore.get(centerModeAtom)).toBe("terminal");
        expect(globalStore.get(pairSelAtom)).toBe("p1");
    });
});

describe("council openers", () => {
    beforeEach(() => {
        globalStore.set(councilSelAtom, null);
        globalStore.set(councilViewAtom, "discussion");
        globalStore.set(councilSetupProjectAtom, null);
        globalStore.set(councilSetupDraftAtom("/work/a"), null);
        globalStore.set(councilSetupDraftAtom("/work/b"), null);
    });

    it("showCouncil opens the council on its Discussion, and on the Summary when asked", () => {
        showCouncil("c1");
        expect(globalStore.get(councilSelAtom)).toBe("c1");
        expect(globalStore.get(councilViewAtom)).toBe("discussion");
        expect(globalStore.get(centerModeAtom)).toBe("council");
        showCouncil("c2", "summary");
        expect(globalStore.get(councilSelAtom)).toBe("c2");
        expect(globalStore.get(councilViewAtom)).toBe("summary");
    });

    it("showCouncil reopens a council on the view it was left on when the way in names none", () => {
        globalStore.set(councilAtom("c4"), {
            id: "c4",
            project: "/work/a",
            feature: "F",
            experts: [],
            state: "done",
            round: 3,
            summary: { text: "t", directions: [], outcomes: {}, at: 7 },
        } as Council);
        showCouncil("c4");
        expect(globalStore.get(councilViewAtom)).toBe("summary");
        showCouncil("c4", "discussion");
        showTerminal();
        showCouncil("c4");
        expect(globalStore.get(councilViewAtom)).toBe("discussion");
        globalStore.set(councilAtom("c4"), null);
    });

    it("showCouncil shows one seat's messages only when asked, and everyone on any other way in", () => {
        showCouncil("c3", "discussion", undefined, "ux");
        expect(globalStore.get(councilOnlyAtom("c3"))).toBe("ux");
        showCouncil("c3", "summary");
        expect(globalStore.get(councilOnlyAtom("c3"))).toBeNull();
    });

    describe("with no view", () => {
        const done = (id: string, extra: Partial<Council> = {}): Council =>
            ({
                id,
                project: "/work/a",
                feature: "F",
                experts: [],
                state: "done",
                round: 3,
                summary: { text: "t", directions: [], outcomes: {}, at: 1 },
                ...extra,
            }) as Council;

        beforeEach(() => {
            globalStore.set(councilAtom("d1"), null);
            globalStore.set(councilAtom("r1"), null);
            globalStore.set(councilListAtom(""), null);
        });

        it("opens the report of a finished council it has by id", () => {
            globalStore.set(councilAtom("d1"), done("d1"));
            showCouncil("d1");
            expect(globalStore.get(councilViewAtom)).toBe("summary");
        });

        it("opens the report of a finished council it only has in the list", () => {
            globalStore.set(councilListAtom(""), [done("d1")]);
            showCouncil("d1");
            expect(globalStore.get(councilViewAtom)).toBe("summary");
        });

        it("opens the discussion of a running council, of a finished one with no summary, and of one it does not know", () => {
            globalStore.set(councilListAtom(""), [
                done("r1", { state: "running" }),
                done("n1", { summary: undefined }),
            ]);
            showCouncil("r1");
            expect(globalStore.get(councilViewAtom)).toBe("discussion");
            showCouncil("n1");
            expect(globalStore.get(councilViewAtom)).toBe("discussion");
            showCouncil("nobody");
            expect(globalStore.get(councilViewAtom)).toBe("discussion");
        });

        it("keeps the view it is told to open", () => {
            globalStore.set(councilAtom("d1"), done("d1"));
            showCouncil("d1", "discussion");
            expect(globalStore.get(councilViewAtom)).toBe("discussion");
        });
    });

    it("showCouncil leaves the surface alone without a model, and lands on Agent with one", () => {
        const model = stub();
        showCouncil("c1");
        expect(globalStore.get(model.surfaceAtom)).toBe("cockpit");
        showCouncil("c1", "discussion", model);
        expect(globalStore.get(model.surfaceAtom)).toBe("agent");
    });

    it("showCouncilSetup opens Setup on a blank draft for the project", () => {
        showCouncilSetup("/work/a");
        expect(globalStore.get(councilViewAtom)).toBe("setup");
        expect(globalStore.get(centerModeAtom)).toBe("council");
        expect(globalStore.get(councilSetupProjectAtom)).toBe("/work/a");
        expect(globalStore.get(councilSetupDraftAtom("/work/a"))).toEqual(emptyCouncilDraft("/work/a"));
    });

    it("showCouncilSetup keeps the draft the person left, and starts again from a prefill over a blank one", () => {
        showCouncilSetup("/work/a", { feature: "Rail apps", files: ["a.ts"] });
        expect(globalStore.get(councilSetupDraftAtom("/work/a"))).toEqual({
            ...emptyCouncilDraft("/work/a"),
            feature: "Rail apps",
            files: ["a.ts"],
        });
        showCouncil("c1");
        showCouncilSetup("/work/a");
        expect(globalStore.get(councilSetupDraftAtom("/work/a"))?.feature).toBe("Rail apps");
        // a prefill replaces the draft rather than merging into it: Run again must not inherit the old files
        showCouncilSetup("/work/a", { question: "Why?" });
        expect(globalStore.get(councilSetupDraftAtom("/work/a"))).toEqual({
            ...emptyCouncilDraft("/work/a"),
            question: "Why?",
        });
    });

    describe("showCouncilSetupWithAgents (Discuss together)", () => {
        const witness = {
            id: "t-1",
            name: "Witness synthesis",
            project: "/work/a",
            harness: "claude",
            context: 625_000,
        };
        const audit = { id: "t-2", name: "UX audit", project: "/work/b", harness: "pi", context: 210_000 };

        it("opens Setup in the first agent's project with every agent seated, in the order given", () => {
            showCouncilSetupWithAgents([audit, witness]);
            expect(globalStore.get(councilViewAtom)).toBe("setup");
            expect(globalStore.get(centerModeAtom)).toBe("council");
            expect(globalStore.get(councilSetupProjectAtom)).toBe("/work/b");
            expect(globalStore.get(councilSetupDraftAtom("/work/b"))).toEqual(draftWithAgents([audit, witness]));
            expect(globalStore.get(councilSetupDraftAtom("/work/b"))?.agents.map((a) => a.seat.agent)).toEqual([
                "t-2",
                "t-1",
            ]);
            // the other project's draft is not touched
            expect(globalStore.get(councilSetupDraftAtom("/work/a"))).toBeNull();
        });

        it("starts again over a draft the person left in that project, and lands on Agent with a model", () => {
            const model = stub();
            showCouncilSetup("/work/a", { feature: "Old", question: "Why?" });
            showCouncilSetupWithAgents([witness, audit], model);
            const draft = globalStore.get(councilSetupDraftAtom("/work/a"));
            expect(draft?.feature).toBe("");
            expect(draft?.question).toBe("");
            expect(draft?.agents).toHaveLength(2);
            expect(globalStore.get(model.surfaceAtom)).toBe("agent");
        });

        it("needs an agent to open", () => {
            expect(() => showCouncilSetupWithAgents([])).toThrow("at least one agent");
        });
    });

    it("showCouncilSetup keeps each project's draft apart and lands on Agent with a model", () => {
        const model = stub();
        showCouncilSetup("/work/a", { feature: "A" });
        showCouncilSetup("/work/b", { feature: "B" }, model);
        expect(globalStore.get(councilSetupProjectAtom)).toBe("/work/b");
        expect(globalStore.get(councilSetupDraftAtom("/work/a"))?.feature).toBe("A");
        expect(globalStore.get(councilSetupDraftAtom("/work/b"))?.feature).toBe("B");
        expect(globalStore.get(model.surfaceAtom)).toBe("agent");
    });
});

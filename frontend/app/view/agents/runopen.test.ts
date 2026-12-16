// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { atom } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";

const openRunFold = vi.fn();
const openTarget = vi.fn();

vi.mock("./runlineagestore", () => ({ openRunFold: (...a: any[]) => openRunFold(...a) }));
vi.mock("@/app/view/jarvis/openref", () => ({ openTarget: (...a: any[]) => openTarget(...a) }));

import type { AgentsViewModel } from "./agents";
import type { Lineage } from "./runlineage";
import { openRunFromAgent } from "./runopen";

type Agent = { id: string; state: string; blockId?: string; conductor?: boolean; effortId?: string };

const tab = (id: string, over: Partial<Agent> = {}): Agent => ({ id, state: "working", blockId: `b-${id}`, ...over });

// the roster and its lineage, as far as openRunFromAgent reads them: runTreeAgent finds the lead by its role, and the
// conductors by the roster's own `conductor` and `effortId`
function model(agents: Agent[], lineage: Partial<Lineage>): AgentsViewModel {
    return {
        agentsAtom: atom(agents),
        lineageAtom: atom({ roles: {}, runs: {}, ...lineage }),
    } as unknown as AgentsViewModel;
}

const run = (runId: string, conductorEffort?: string) => ({ runId, conductorEffort }) as Lineage["runs"][string];

afterEach(() => vi.resetAllMocks());

describe("openRunFromAgent", () => {
    it("opens a nested run's own fold and the fold of its initiative's conductor, then selects the lead", async () => {
        const m = model(
            [
                tab("lead1"),
                tab("cond1", { conductor: true, effortId: "e1" }),
                // a second tab flagged for the same initiative: both hold the fold key a row could read
                tab("cond1b", { conductor: true, effortId: "e1" }),
            ],
            { roles: { lead1: { kind: "lead", runId: "r1" } }, runs: { r1: run("r1", "e1") } }
        );
        await openRunFromAgent(m, "r1");
        expect(openRunFold.mock.calls.map((c) => c[0]).sort()).toEqual(["cond1", "cond1b", "r1"]);
        expect(openTarget).toHaveBeenCalledTimes(1);
        expect(openTarget).toHaveBeenCalledWith(m, { kind: "agent", tabId: "lead1" });
        // the folds open before the selection, or the lead's row is not in the tree to be selected
        const lastFold = Math.max(...openRunFold.mock.invocationCallOrder);
        expect(lastFold).toBeLessThan(openTarget.mock.invocationCallOrder[0]);
    });

    it("leaves another initiative's conductor, and an agent on the same initiative that is no conductor, as they were", async () => {
        const m = model(
            [
                tab("lead1"),
                tab("cond1", { conductor: true, effortId: "e1" }),
                tab("cond2", { conductor: true, effortId: "e2" }),
                // a conductor whose initiative is not known yet
                tab("cond3", { conductor: true }),
                // a person's agent launched from the same initiative
                tab("work1", { effortId: "e1" }),
            ],
            { roles: { lead1: { kind: "lead", runId: "r1" } }, runs: { r1: run("r1", "e1") } }
        );
        await openRunFromAgent(m, "r1");
        expect(openRunFold.mock.calls.map((c) => c[0]).sort()).toEqual(["cond1", "r1"]);
    });

    it("opens only its own fold for a run with no conductorEffort", async () => {
        const m = model([tab("lead1"), tab("cond1", { conductor: true, effortId: "e1" })], {
            roles: { lead1: { kind: "lead", runId: "r1" } },
            runs: { r1: run("r1") },
        });
        await openRunFromAgent(m, "r1");
        expect(openRunFold.mock.calls.map((c) => c[0])).toEqual(["r1"]);
        expect(openTarget).toHaveBeenCalledWith(m, { kind: "agent", tabId: "lead1" });
    });

    it("opens the run in Jarvis, and no fold, for a run with no tab in the tree", async () => {
        // the run has a conductor in the roster, but none of its tabs holds a terminal in the tree: the fold stays as it was
        const m = model([tab("cond1", { conductor: true, effortId: "e1" })], { runs: { r1: run("r1", "e1") } });
        await openRunFromAgent(m, "r1");
        expect(openRunFold).not.toHaveBeenCalled();
        expect(openTarget).toHaveBeenCalledTimes(1);
        expect(openTarget).toHaveBeenCalledWith(m, { kind: "run", runId: "r1" });
    });

    it("selects the tab a lead-less run's row opens, and unfolds its conductor too", async () => {
        const m = model([tab("w1", { state: "asking" }), tab("cond1", { conductor: true, effortId: "e1" })], {
            roles: { w1: { kind: "worker", leadRunId: "r1", taskId: "t1" } },
            runs: { r1: run("r1", "e1") },
        });
        await openRunFromAgent(m, "r1");
        expect(openRunFold.mock.calls.map((c) => c[0]).sort()).toEqual(["cond1", "r1"]);
        expect(openTarget).toHaveBeenCalledWith(m, { kind: "agent", tabId: "w1" });
    });
});

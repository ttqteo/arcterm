// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { ProjectTreeRow } from "./agentsidebarmodel";
import type { AgentVM } from "./agentsviewmodel";
import {
    chatInCentre,
    dimRegions,
    heldRegions,
    parseSpotlightOn,
    rowStaysLit,
    spotlightApplies,
    type CentreFacts,
} from "./chatspotlight";

// an agent alone in the centre, drawing its Chat
const CHAT: CentreFacts = {
    centerMode: "terminal",
    subagent: false,
    swapped: false,
    gridShown: true,
    onStage: false,
    dockMax: false,
    showsChat: true,
};

describe("chatInCentre", () => {
    it("is Chat when the agent in focus draws its Chat in the centre", () => {
        expect(chatInCentre(CHAT)).toBe(true);
    });

    it("is not Chat while the agent in focus is in Terminal", () => {
        expect(chatInCentre({ ...CHAT, showsChat: false })).toBe(false);
    });

    it("is not Chat while something else has the centre", () => {
        for (const centerMode of ["council", "project", "held", "pair", "review"] as const) {
            expect(chatInCentre({ ...CHAT, centerMode })).toBe(false);
        }
        expect(chatInCentre({ ...CHAT, subagent: true })).toBe(false);
        // a canvas, a brainstorm, a review or an app in the cell's place
        expect(chatInCentre({ ...CHAT, swapped: true })).toBe(false);
        // the launch hero: an agent with no pane yet
        expect(chatInCentre({ ...CHAT, gridShown: false })).toBe(false);
        // the docked terminal, maximized over the cells
        expect(chatInCentre({ ...CHAT, dockMax: true })).toBe(false);
    });

    it("is not Chat beside or over a board", () => {
        expect(chatInCentre({ ...CHAT, onStage: true })).toBe(false);
    });

    it("counts the page of an agent on another machine as Chat, whatever this machine's agent in focus draws", () => {
        expect(chatInCentre({ ...CHAT, centerMode: "peer" })).toBe(true);
        expect(chatInCentre({ ...CHAT, centerMode: "peer", showsChat: false, gridShown: false })).toBe(true);
        expect(chatInCentre({ ...CHAT, centerMode: "peer", subagent: true, onStage: true })).toBe(true);
    });
});

describe("spotlightApplies", () => {
    it("needs the switch, the Agent surface and Chat in the centre", () => {
        expect(spotlightApplies({ on: true, surface: "agent", chat: true })).toBe(true);
        expect(spotlightApplies({ on: false, surface: "agent", chat: true })).toBe(false);
        expect(spotlightApplies({ on: true, surface: "agent", chat: false })).toBe(false);
        // the Agent surface stays mounted behind the others, so its Chat is still in its centre there
        expect(spotlightApplies({ on: true, surface: "cockpit", chat: true })).toBe(false);
    });
});

describe("dimRegions", () => {
    it("fades every region but the lit ones", () => {
        expect(dimRegions([])).toBe("nav tree panel bar footer");
        expect(dimRegions(["tree"])).toBe("nav panel bar footer");
        expect(dimRegions(["tree", "bar", "tree"])).toBe("nav panel footer");
    });

    it("ignores a pointer or a focus that is in no region", () => {
        expect(dimRegions([null, undefined])).toBe("nav tree panel bar footer");
    });
});

describe("heldRegions", () => {
    it("holds the region a menu opened from until the menu closes", () => {
        const opened = heldRegions({ open: true, lit: ["tree"], held: [] });
        expect(opened).toEqual(["tree"]);
        expect(heldRegions({ open: false, lit: [], held: opened })).toEqual([]);
    });

    it("moves to the region another menu opens from", () => {
        expect(heldRegions({ open: true, lit: ["panel"], held: ["tree"] })).toEqual(["panel"]);
    });

    it("keeps the region when the open menu changes with the pointer in the menu", () => {
        expect(heldRegions({ open: true, lit: [], held: ["bar"] })).toEqual(["bar"]);
    });
});

describe("rowStaysLit", () => {
    const agent = (over: Partial<AgentVM>) => ({ id: "a", name: "a", state: "working", ...over }) as AgentVM;
    const ASKING = agent({ state: "asking" });
    const parent = (over: object) => ({ kind: "parent", agent: agent({}), project: "p", ...over }) as ProjectTreeRow;
    // a run whose task t1 waits on `waitreason`
    const worker = (waitreason: string, over: object = {}) =>
        ({
            kind: "worker",
            agent: ASKING,
            project: "p",
            run: { runId: "r", digest: { tasks: [{ taskid: "t1", waitreason }] } },
            task: { id: "t1" },
            ...over,
        }) as unknown as ProjectTreeRow;

    it("keeps the row of an agent that waits on you, as the asking pill counts it", () => {
        expect(rowStaysLit(parent({ agent: ASKING }))).toBe(true);
        expect(rowStaysLit(parent({ agent: agent({ state: "idle", question: true }) }))).toBe(true);
        expect(rowStaysLit(parent({ agent: agent({ state: "idle", sleeping: { asking: true } as never }) }))).toBe(
            true
        );
        expect(rowStaysLit(parent({}))).toBe(false);
        expect(rowStaysLit(parent({ agent: agent({ state: "idle" }) }))).toBe(false);
    });

    it("keeps a conductor's row only while it is folded over an agent asking", () => {
        const conductor = { runs: 1, open: false, attn: 1, live: 1 };
        expect(rowStaysLit(parent({ conductor }))).toBe(true);
        expect(rowStaysLit(parent({ conductor: { ...conductor, open: true } }))).toBe(false);
        expect(rowStaysLit(parent({ conductor: { ...conductor, attn: 0 } }))).toBe(false);
    });

    it("keeps a worker that asks you, not one that asks its lead", () => {
        expect(rowStaysLit(worker("ask"))).toBe(true);
        expect(rowStaysLit(worker(""))).toBe(true);
        expect(rowStaysLit(worker("lead-ask"))).toBe(false);
        // a tab nested under the task is not the one whose question the task holds
        expect(rowStaysLit(worker("lead-ask", { nested: true }))).toBe(true);
        expect(rowStaysLit(worker("", { agent: undefined }))).toBe(false);
    });

    it("keeps a folder that counts an agent asking, and leaves a split to its cells", () => {
        const group = { kind: "group", project: "p", attn: 1 } as ProjectTreeRow;
        expect(rowStaysLit(group)).toBe(true);
        expect(rowStaysLit({ ...group, attn: 0 } as ProjectTreeRow)).toBe(false);
        const split = {
            kind: "split",
            project: "p",
            shown: true,
            cells: [
                { id: "a", vm: ASKING },
                { id: "b", vm: agent({}) },
            ],
        };
        expect(rowStaysLit(split as unknown as ProjectTreeRow)).toBe(true);
        expect(rowStaysLit({ ...split, cells: [split.cells[1]] } as unknown as ProjectTreeRow)).toBe(false);
    });

    it("fades what is no agent's", () => {
        expect(rowStaysLit({ kind: "council", project: "p" } as ProjectTreeRow)).toBe(false);
        expect(rowStaysLit({ kind: "final", project: "p", run: {} } as ProjectTreeRow)).toBe(false);
    });
});

describe("parseSpotlightOn", () => {
    it("is off unless storage says true", () => {
        expect(parseSpotlightOn("true")).toBe(true);
        expect(parseSpotlightOn("false")).toBe(false);
        expect(parseSpotlightOn(null)).toBe(false);
        expect(parseSpotlightOn("1")).toBe(false);
    });
});

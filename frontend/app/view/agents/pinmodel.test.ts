// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import type { AgentTreeRow } from "./agenttreemodel";
import { withLater } from "./latermodel";
import { PIN_CAP, canPin, oldestPin, pinAgentRows, pinCount, pinRefusedMessage, pinnedAgentIds } from "./pinmodel";

type Row = Exclude<AgentTreeRow, { kind: "group" }>;

// A live agent writing session `s`, as the roster hands it to the cap rules.
const live = (s: string, name = `agent ${s}`) => ({
    id: `tab-${s}`,
    name,
    transcriptPath: `/x/projects/p/${s}.jsonl`,
});
// n pins on sessions s1..sn, pinned at 1..n; the first `liveCount` of them have a live agent.
const pins = (n: number, liveCount = n) => {
    const marks: Record<string, number> = {};
    const agents = [];
    for (let i = 1; i <= n; i++) {
        marks[`s${i}`] = i;
        if (i <= liveCount) {
            agents.push(live(`s${i}`));
        }
    }
    return { marks, agents };
};

const vm = (id: string): AgentVM => ({ id, name: id, task: "", state: "idle", project: "p" });
const parent = (id: string, depth?: number): Row => ({ kind: "parent", agent: vm(id), project: "p", depth });
const check = (id: string): Row => ({
    kind: "check",
    agent: vm(id),
    project: "p",
    stageRole: "judge",
    state: "reading",
});
const ids = (rows: Row[]) => rows.map((r) => ("agent" in r && r.agent != null ? r.agent.id : r.kind));

describe("pinnedAgentIds", () => {
    it("names the agents whose session is pinned, by the session id in their transcript's name", () => {
        const marks = { s1: 10 };
        const agents = [
            { id: "a", transcriptPath: "/x/projects/p/s1.jsonl" },
            { id: "b", transcriptPath: "/x/projects/p/s2.jsonl" },
            { id: "c" }, // no transcript yet: no session to pin
        ];
        expect([...pinnedAgentIds(marks, agents)]).toEqual(["a"]);
    });
});

describe("pin cap", () => {
    it("is five", () => {
        expect(PIN_CAP).toBe(5);
    });

    it("pinCount counts the live pinned agents, not the stored pins", () => {
        // five stored pins, two of them with no agent open: three slots are in use
        const { marks, agents } = pins(5, 3);
        expect(pinCount(marks, agents)).toBe(3);
        // an open agent nobody pinned costs nothing
        expect(pinCount(marks, [...agents, live("s9")])).toBe(3);
        expect(pinCount({}, [live("s9")])).toBe(0);
    });

    it("canPin allows the fifth pin and refuses the sixth", () => {
        const four = pins(4);
        expect(canPin(four.marks, [...four.agents, live("s5")], "s5")).toBe(true);
        const five = pins(5);
        expect(canPin(five.marks, [...five.agents, live("s6")], "s6")).toBe(false);
    });

    it("canPin allows pinning a session that is already pinned, at the cap", () => {
        const { marks, agents } = pins(5);
        expect(canPin(marks, agents, "s3")).toBe(true);
    });

    it("five pins of which two have no live agent count as three, so a fourth live pin is allowed", () => {
        const { marks, agents } = pins(5, 3);
        expect(canPin(marks, [...agents, live("s9")], "s9")).toBe(true);
        // and the cap is still five live: two more live pins fill it, a further one is refused
        const filled = { ...marks, s9: 9, s10: 10 };
        const roster = [...agents, live("s9"), live("s10"), live("s11")];
        expect(pinCount(filled, roster)).toBe(5);
        expect(canPin(filled, roster, "s11")).toBe(false);
    });

    it("canPin refuses while eight are live-pinned, and coming down stays possible", () => {
        const { marks, agents } = pins(8);
        expect(pinCount(marks, agents)).toBe(8);
        expect(canPin(marks, [...agents, live("s9")], "s9")).toBe(false);
        // unpinning is never gated: a pinned session passes canPin however far over the cap
        expect(canPin(marks, agents, "s1")).toBe(true);
        // nothing truncates, the count just comes down as the person unpins: refused through five, allowed at four
        let next: Record<string, number> = marks;
        const roster = [...agents, live("s9")];
        for (const s of ["s1", "s2", "s3"]) {
            next = withLater(next, s, false, 0);
            expect(canPin(next, roster, "s9")).toBe(false);
        }
        expect(pinCount(next, roster)).toBe(5);
        next = withLater(next, "s4", false, 0);
        expect(pinCount(next, roster)).toBe(4);
        expect(canPin(next, roster, "s9")).toBe(true);
    });

    it("oldestPin picks the earliest live pin, skipping a dormant one and agents nobody pinned", () => {
        const agents = [live("a", "newest"), live("b", "oldest"), live("c", "middle"), live("d", "unpinned")];
        const marks = { a: 300, b: 100, c: 200, gone: 50 }; // "gone" is older still, but no agent has its session
        expect(oldestPin(marks, agents)).toEqual({ id: "tab-b", title: "oldest" });
    });

    it("oldestPin is undefined when no live agent is pinned", () => {
        expect(oldestPin({}, [live("a")])).toBeUndefined();
        expect(oldestPin({ gone: 1 }, [live("a")])).toBeUndefined();
    });

    it("pinRefusedMessage names the cap and the oldest pin to drop", () => {
        const { marks } = pins(5);
        const agents = [live("s1", "loom"), ...pins(5).agents.slice(1)];
        const msg = pinRefusedMessage(marks, agents);
        expect(msg).toContain(`${PIN_CAP}`);
        expect(msg).toContain("loom");
        expect(msg).toBe('Pin limit is 5: unpin "loom", the oldest pin, before pinning another.');
    });

    it("pinRefusedMessage still reads when nothing live is pinned", () => {
        expect(pinRefusedMessage({}, [])).toBe("Pin limit is 5: unpin an agent before pinning another.");
    });
});

describe("pinAgentRows", () => {
    it("moves the pinned agents to the top in the order they had, each with what nests under it", () => {
        const rows = [parent("a"), parent("b"), parent("b-waiter", 1), check("b-judge"), parent("c"), parent("d")];
        expect(ids(pinAgentRows(rows, new Set(["d", "b"])))).toEqual(["b", "b-waiter", "b-judge", "d", "a", "c"]);
    });

    it("leaves a pinned agent nested under another where it is, and a run's rows never move", () => {
        const run = { runId: "r" } as never;
        const lead: Row = { kind: "lead", agent: vm("lead"), project: "p", run, open: true, live: 1 };
        const rows = [lead, parent("a"), parent("n", 1), parent("b")];
        expect(ids(pinAgentRows(rows, new Set(["n", "lead"])))).toEqual(["lead", "a", "n", "b"]);
    });

    it("returns the rows as they were with nothing pinned", () => {
        const rows = [parent("a"), parent("b")];
        expect(pinAgentRows(rows, new Set())).toEqual(rows);
    });
});

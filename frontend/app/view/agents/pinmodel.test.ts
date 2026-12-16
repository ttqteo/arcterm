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

    describe("with runs nested under a conductor", () => {
        const run = { runId: "r" } as never;
        // a nested run's rows carry the `depth` the tree gives them: the head one level under the conductor's row
        const nestedLead = (id: string, depth = 1): Row => ({
            kind: "lead",
            agent: vm(id),
            project: "p",
            run,
            open: true,
            live: 1,
            depth,
        });
        const nestedRun = (depth = 1): Row => ({ kind: "run", project: "p", run, open: true, live: 0, depth });
        const nestedWorker = (id: string, depth = 2): Row => ({
            kind: "worker",
            agent: vm(id),
            project: "p",
            run,
            task: { id } as never,
            depth,
        });
        const nestedFold = (kind: "done" | "queued", depth = 2): Row =>
            kind === "done"
                ? { kind, project: "p", run, count: 1, stages: 0, failed: 0, open: false, depth }
                : { kind, project: "p", run, count: 1, open: false, depth };
        const nestedFinal = (depth = 2): Row => ({ kind: "final", project: "p", run, depth });

        it("moves a pinned conductor to the top with every row of its nested runs: lead, workers and folds", () => {
            const rows = [
                parent("a"),
                parent("cond"),
                check("cond-check"),
                nestedLead("l1"),
                nestedWorker("w1"),
                nestedFold("done"),
                nestedFold("queued"),
                nestedFinal(),
                nestedRun(),
                nestedWorker("w2", 3),
                parent("cond-worker", 1),
                parent("b"),
            ];
            expect(ids(pinAgentRows(rows, new Set(["cond"])))).toEqual([
                "cond",
                "cond-check",
                "l1",
                "w1",
                "done",
                "queued",
                "final",
                "run",
                "w2",
                "cond-worker",
                "a",
                "b",
            ]);
        });

        it("keeps the pinned conductors in the order they had, each with its own runs", () => {
            const rows = [parent("a"), parent("c1"), nestedLead("l1"), parent("c2"), nestedLead("l2"), nestedRun()];
            expect(ids(pinAgentRows(rows, new Set(["c2", "c1"])))).toEqual(["c1", "l1", "c2", "l2", "run", "a"]);
        });

        it("leaves a conductor's nested runs under it when the conductor is not pinned", () => {
            const rows = [parent("a"), parent("cond"), nestedLead("l1"), nestedWorker("w1"), parent("p")];
            expect(ids(pinAgentRows(rows, new Set(["p"])))).toEqual(["p", "a", "cond", "l1", "w1"]);
        });

        it("keeps a top-level run's nested extra tab as it was: `nested` with no `depth` moves nothing", () => {
            const extra: Row = {
                kind: "worker",
                agent: vm("extra"),
                project: "p",
                run,
                task: { id: "t" } as never,
                nested: true,
            };
            const top: Row = { kind: "lead", agent: vm("lead"), project: "p", run, open: true, live: 1 };
            const topWorker: Row = { kind: "worker", agent: vm("tw"), project: "p", run, task: { id: "t" } as never };
            const rows = [parent("a"), top, topWorker, extra, parent("pin"), parent("pin-waiter", 1)];
            // the run's rows never move, nested extra tab included; the pinned agent goes up with its waiter
            expect(ids(pinAgentRows(rows, new Set(["pin"])))).toEqual([
                "pin",
                "pin-waiter",
                "a",
                "lead",
                "tw",
                "extra",
            ]);
            // and a pinned run's lead is no pin that moves, as before
            expect(ids(pinAgentRows(rows, new Set(["lead"])))).toEqual(ids(rows));
        });
    });

    it("returns the rows as they were with nothing pinned", () => {
        const rows = [parent("a"), parent("b")];
        expect(pinAgentRows(rows, new Set())).toEqual(rows);
    });
});

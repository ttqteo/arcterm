// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { AgentVM } from "@/app/view/agents/agentsviewmodel";
import { describe, expect, it } from "vitest";
import { askAgent, inlineSelections, needsGroups, needsRows, needsTarget } from "./palette-needs";

const agent = (over: Partial<AgentVM>) =>
    ({ id: "t1", name: "juno", state: "asking", blockId: "b1", ...over }) as AgentVM;
const item = (kind: string, key = `${kind}:x`) =>
    ({ kind, key, source: "", text: "", action: "", phaseidx: 0, waitingsince: 0 }) as AttentionItem;
const oneQ = { questions: [{ question: "Which?", options: [{ label: "A" }, { label: "B" }] }] };

describe("palette-needs", () => {
    it("resolves an ask to its agent by block, with or without a channel", () => {
        expect(askAgent(item("ask", "ask:block:b1"), [agent({})])?.id).toBe("t1");
        expect(askAgent(item("ask", "ask:block:zz"), [agent({})])).toBeUndefined();
    });

    it("never resolves a non-ask item, even one whose key names a block", () => {
        expect(askAgent(item("dag-gate", "ask:block:b1"), [agent({})])).toBeUndefined();
    });

    it("groups by kind", () => {
        const g = needsGroups(
            needsRows(
                [item("dag-gate"), item("ask", "ask:block:b1"), item("dag-blocked"), item("run-unverified")],
                [agent({ ask: oneQ })]
            )
        );
        expect(g.map((x) => [x.group, x.rows.length])).toEqual([
            ["asks", 1],
            ["reviews", 1],
            ["blocked", 2],
        ]);
    });

    it("escalations are asks, dag gates reviews, and unknown kinds blocked", () => {
        const rows = needsRows([item("escalation"), item("dag-gate"), item("run-land-held"), item("mystery")], []);
        expect(rows.map((r) => r.group)).toEqual(["asks", "reviews", "blocked", "blocked"]);
    });

    it("keeps server order within a group and drops empty groups", () => {
        const g = needsGroups(
            needsRows([item("dag-blocked", "a"), item("dag-gate", "g"), item("run-unverified", "b")], [])
        );
        expect(g.map((x) => [x.group, x.rows.map((r) => r.item.key)])).toEqual([
            ["reviews", ["g"]],
            ["blocked", ["a", "b"]],
        ]);
    });

    it("a doc review ask is a review with no inline options", () => {
        const review = {
            questions: [
                {
                    header: "Spec review",
                    question: "/abs/spec.md\n- one",
                    options: [{ label: "Approve" }, { label: "Request changes" }],
                },
            ],
        };
        const [row] = needsRows([item("ask", "ask:block:b1")], [agent({ ask: review })]);
        expect(row).toMatchObject({ group: "reviews", review: true, options: [] });
    });

    it("inline options only for one single-select question", () => {
        expect(needsRows([item("ask", "ask:block:b1")], [agent({ ask: oneQ })])[0].options).toEqual(["A", "B"]);
        const multi = { questions: [{ question: "q", multiSelect: true, options: [{ label: "A" }] }] };
        expect(needsRows([item("ask", "ask:block:b1")], [agent({ ask: multi })])[0].options).toEqual([]);
        const two = { questions: [oneQ.questions[0], oneQ.questions[0]] };
        expect(needsRows([item("ask", "ask:block:b1")], [agent({ ask: two })])[0].options).toEqual([]);
        expect(needsRows([item("ask", "ask:block:none")], [agent({ ask: oneQ })])[0].options).toEqual([]);
    });

    it("inlineSelections rejects an out-of-range digit", () => {
        const [row] = needsRows([item("ask", "ask:block:b1")], [agent({ ask: oneQ })]);
        expect(inlineSelections(row, 1)).toEqual({ 0: new Set([1]) });
        expect(inlineSelections(row, 5)).toBeNull();
        expect(inlineSelections(row, -1)).toBeNull();
        const [bare] = needsRows([item("ask", "ask:block:none")], [agent({ ask: oneQ })]);
        expect(inlineSelections(bare, 0)).toBeNull();
    });

    describe("needsTarget", () => {
        const at = (over: Partial<AttentionItem>) => ({ ...item("run-land-held"), ...over }) as AttentionItem;
        const target = (it: AttentionItem, agents: AgentVM[] = []) => needsTarget(needsRows([it], agents)[0]);

        it("opens a resolved ask's agent, and a doc review as a review", () => {
            expect(target(item("ask", "ask:block:b1"), [agent({ ask: oneQ })])).toEqual({
                kind: "agent",
                agentId: "t1",
            });
            const review = { questions: [{ header: "Plan review", question: "/abs/plan.md", options: [] }] };
            expect(target(item("ask", "ask:block:b1"), [agent({ ask: review })])).toEqual({
                kind: "review",
                agentId: "t1",
            });
        });

        it("opens a dag item on its task graph, with the task when the key names one", () => {
            const gate = at({ kind: "dag-gate", key: "dag-gate:g1:t4", taskid: "t4", channelid: "c1", runid: "r1" });
            expect(target(gate)).toEqual({ kind: "dag", channelId: "c1", runId: "r1", dagId: "g1", taskId: "t4" });
            const blocked = at({ kind: "dag-blocked", key: "dag-blocked:g2", channelid: "c1", runid: "r1" });
            expect(target(blocked)).toEqual({ kind: "dag", channelId: "c1", runId: "r1", dagId: "g2" });
        });

        it("opens a held land on its run, and falls back to the channel, then to nothing", () => {
            expect(target(at({ channelid: "c1", runid: "r1" }))).toEqual({ kind: "run", channelId: "c1", runId: "r1" });
            expect(target(at({ channelid: "c1" }))).toEqual({ kind: "channel", channelId: "c1" });
            expect(target(at({}))).toBeNull();
        });

        it("an ask whose agent left the roster opens its channel, never an answer", () => {
            expect(target({ ...item("ask", "ask:block:gone"), channelid: "c1" } as AttentionItem)).toEqual({
                kind: "channel",
                channelId: "c1",
            });
        });
    });
});

describe("palette-needs: a chunk that came due", () => {
    const due = { ...item("chunk-due", "chunk-due:e1:m:2026-10-20"), oref: "effort:e1" } as AttentionItem;
    it("groups last, as Due", () => {
        const g = needsGroups(needsRows([due, item("dag-gate")], []));
        expect(g.map((x) => x.group)).toEqual(["reviews", "due"]);
    });
    it("lands on its initiative", () => {
        expect(needsTarget(needsRows([due], [])[0])).toEqual({ kind: "effort", effortId: "e1" });
    });
});

describe("palette-needs: a plan to review", () => {
    const plan = {
        ...item("plan-review", "plan-review:e1"),
        oref: "effort:e1",
        effortoid: "e1",
        text: "2 proposed",
    } as AttentionItem;
    it("groups as Plan to review, after the asks and reviews and before Blocked and Due", () => {
        const g = needsGroups(
            needsRows([item("chunk-due"), item("dag-blocked"), plan, item("dag-gate"), item("ask", "ask:block:b1")], [])
        );
        expect(g.map((x) => x.group)).toEqual(["asks", "reviews", "plan", "blocked", "due"]);
    });
    it("lands on its initiative when no agent is open on it", () => {
        expect(needsTarget(needsRows([plan], [])[0])).toEqual({ kind: "effort", effortId: "e1" });
        expect(needsTarget(needsRows([plan], [agent({ id: "t9", effortId: "e2" })])[0])).toEqual({
            kind: "effort",
            effortId: "e1",
        });
    });
    it("lands on the agent open on its initiative", () => {
        const rows = needsRows([plan], [agent({ id: "t9", effortId: "e1", state: "idle" })]);
        expect(needsTarget(rows[0])).toEqual({ kind: "agent", agentId: "t9" });
        // it is not that agent's ask, so no inline answer is offered
        expect(rows[0].agent).toBeUndefined();
        expect(rows[0].options).toEqual([]);
    });
});

describe("palette-needs: the waiting bug reports", () => {
    const reports = (over: Partial<AttentionItem> = {}) =>
        ({ ...item("bug-reports", "bug-reports"), projectpath: "D:/work/arcterm", ...over }) as AttentionItem;
    it("is a group of its own, last: nothing is blocked while they wait", () => {
        const g = needsGroups(needsRows([reports(), item("chunk-due"), item("dag-blocked")], []));
        expect(g.map((x) => x.group)).toEqual(["blocked", "due", "bugs"]);
    });
    it("lands on the Cockpit, whose Needs-you strip has the row's button, before an agent holds them", () => {
        expect(needsTarget(needsRows([reports()], [])[0])).toEqual({ kind: "cockpit" });
        expect(needsTarget(needsRows([reports({ projectpath: undefined })], [])[0])).toEqual({ kind: "cockpit" });
    });
    it("lands on the agent that holds them, named in the item's oref", () => {
        expect(needsTarget(needsRows([reports({ oref: "agent:t9" })], [])[0])).toEqual({
            kind: "agent",
            agentId: "t9",
        });
    });
});

describe("palette-needs: a council waiting on you", () => {
    const council = { ...item("council", "council:c1"), oref: "council:c1" } as AttentionItem;
    it("is a review, not a blocked item", () => {
        const g = needsGroups(needsRows([council], []));
        expect(g.map((x) => [x.group, x.rows.length])).toEqual([["reviews", 1]]);
    });
    it("lands on its council, from its council:<id> oref", () => {
        expect(needsTarget(needsRows([council], [])[0])).toEqual({ kind: "council", councilId: "c1" });
    });
    it("lands nowhere when the oref is not a council's", () => {
        const other = { ...council, oref: "effort:c1" } as AttentionItem;
        expect(needsTarget(needsRows([other], [])[0])).toBeNull();
        const bare = { ...council, oref: "council:" } as AttentionItem;
        expect(needsTarget(needsRows([bare], [])[0])).toBeNull();
    });
});

describe("palette-needs: a learned rule", () => {
    const learn = {
        ...item("learn-proposal", "learn:skill:notes#short"),
        learnid: "skill:notes#short",
    } as AttentionItem;
    it("is a review, not a blocked item", () => {
        const g = needsGroups(needsRows([learn], []));
        expect(g.map((x) => [x.group, x.rows.length])).toEqual([["reviews", 1]]);
    });
    it("opens the Cockpit, whose Needs you holds its Accept and Dismiss", () => {
        expect(needsTarget(needsRows([learn], [])[0])).toEqual({ kind: "cockpit" });
    });
});

describe("palette-needs: the ideas from your sessions", () => {
    const ideas = item("session-ideas", "session-ideas");
    it("is a review, not a blocked item", () => {
        const g = needsGroups(needsRows([ideas], []));
        expect(g.map((x) => [x.group, x.rows.length])).toEqual([["reviews", 1]]);
    });
    it("lands on the sessionideas address, which the item names by its kind", () => {
        expect(needsTarget(needsRows([ideas], [])[0])).toEqual({ kind: "sessionideas" });
    });
});

describe("palette-needs: the Clean Slate in force", () => {
    const slate = item("clean-slate", "clean-slate");
    it("is its own Stopped group, ahead of every other", () => {
        const g = needsGroups(needsRows([item("ask", "ask:block:b1"), slate], []));
        expect(g.map((x) => x.group)).toEqual(["stopped", "asks"]);
    });
    it("lands on the cleanslate address, its report", () => {
        expect(needsTarget(needsRows([slate], [])[0])).toEqual({ kind: "cleanslate" });
    });
});

// a conductor's brakes raise three items (pkg/jarvis/attentioninitiative.go): each names its initiative in an `effort:` oref
describe("palette-needs: an initiative's conductor", () => {
    const initiative = (kind: string, oref = "effort:e1") => ({ ...item(kind, `${kind}:e1`), oref });

    it("groups the check-in and the finished one as reviews, and a paused one as Stopped, not blocked", () => {
        const g = needsGroups(
            needsRows(
                [
                    initiative("initiative-checkin"),
                    initiative("initiative-paused"),
                    initiative("initiative-done"),
                    item("ask", "ask:block:b1"),
                ],
                []
            )
        );
        expect(g.map((x) => [x.group, x.rows.map((r) => r.item.kind)])).toEqual([
            ["stopped", ["initiative-paused"]],
            ["asks", ["ask"]],
            ["reviews", ["initiative-checkin", "initiative-done"]],
        ]);
    });

    // an initiative that finished on its own branch waits for its Merge: a review, as the finished report is
    it("groups an initiative to review with the reviews", () => {
        const g = needsGroups(needsRows([initiative("initiative-review"), initiative("initiative-checkin")], []));
        expect(g.map((x) => [x.group, x.rows.map((r) => r.item.kind)])).toEqual([
            ["reviews", ["initiative-review", "initiative-checkin"]],
        ]);
    });

    it("opens the initiative, which the item names by its oref", () => {
        for (const kind of ["initiative-checkin", "initiative-paused", "initiative-done", "initiative-review"]) {
            expect(needsTarget(needsRows([initiative(kind)], [])[0])).toEqual({ kind: "effort", effortId: "e1" });
        }
    });

    it("names nowhere to go when the item names no initiative", () => {
        for (const kind of ["initiative-checkin", "initiative-paused", "initiative-done", "initiative-review"]) {
            expect(needsTarget(needsRows([initiative(kind, "")], [])[0])).toBeNull();
        }
    });
});

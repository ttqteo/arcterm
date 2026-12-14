// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentState } from "./agentsviewmodel";
import type { RunInfo } from "./runlineage";
import {
    compactingIds,
    latestUnreadId,
    nestedIds,
    nextUnread,
    nextWokeLast,
    pairJudgeIds,
    parseUnread,
    sameCounts,
    seenAtSight,
    seenUnlessHeld,
    stillShown,
    unreadLabel,
    unreadMenuChoice,
    unreadTotal,
    viewingIds,
} from "./unreadagents";

const states = (o: Record<string, AgentState>) => new Map(Object.entries(o));
const roster = (o: Record<string, AgentState>) => Object.entries(o).map(([id, state]) => ({ id, state }));
const noIds = new Set<string>();

describe("nextUnread", () => {
    const counts = (o: Record<string, number>) => new Map(Object.entries(o));
    const none = counts({});

    it("counts a turn that finished out of view", () => {
        const out = nextUnread(
            none,
            states({ a: "working", b: "working" }),
            roster({ a: "idle", b: "working" }),
            noIds
        );
        expect(out).toEqual(counts({ a: 1 }));
    });

    it("adds each further turn that finishes before you look", () => {
        // it went back to work unseen: the count stays, and the next finish adds one
        const working = nextUnread(counts({ a: 1 }), states({ a: "idle" }), roster({ a: "working" }), noIds);
        expect(working).toEqual(counts({ a: 1 }));
        expect(nextUnread(working, states({ a: "working" }), roster({ a: "idle" }), noIds)).toEqual(counts({ a: 2 }));
    });

    it("counts woken turns that follow each other unread as one", () => {
        const woken = (id: string) => [{ id, state: "idle" as AgentState, woken: true }];
        const working = states({ a: "working" });
        // a reply to you, unread: one
        const first = nextUnread(none, working, roster({ a: "idle" }), noIds);
        let wokeLast = nextWokeLast(new Set(), working, roster({ a: "idle" }));
        expect(first).toEqual(counts({ a: 1 }));
        expect(wokeLast.size).toBe(0);
        // the first wake after it adds one, the next wakes nothing
        const second = nextUnread(first, working, woken("a"), noIds, noIds, new Set(), wokeLast);
        wokeLast = nextWokeLast(wokeLast, working, woken("a"));
        expect(second).toEqual(counts({ a: 2 }));
        const third = nextUnread(second, working, woken("a"), noIds, noIds, new Set(), wokeLast);
        expect(third).toEqual(counts({ a: 2 }));
        // a turn of yours after them counts again
        expect(nextUnread(third, working, roster({ a: "idle" }), noIds, noIds, new Set(), wokeLast)).toEqual(
            counts({ a: 3 })
        );
    });

    it("never counts a turn Arc's notice of a brainstorm's run started", () => {
        const notice = [{ id: "a", state: "idle" as AgentState, notice: true }];
        const working = states({ a: "working" });
        expect(nextUnread(none, working, notice, noIds)).toEqual(none);
        expect(nextUnread(counts({ a: 1 }), working, notice, noIds)).toEqual(counts({ a: 1 }));
        // it leaves a run of woken turns as it was: the next wake still adds nothing
        const woke = new Set(["a"]);
        expect(nextWokeLast(woke, working, notice)).toEqual(woke);
    });

    it("counts a wake when nothing is unread, even after a woken turn you read", () => {
        const out = nextUnread(
            none,
            states({ a: "working" }),
            [{ id: "a", state: "idle", woken: true }],
            noIds,
            noIds,
            new Set(),
            new Set(["a"])
        );
        expect(out).toEqual(counts({ a: 1 }));
    });

    it("nextWokeLast: a finish sets it from the turn, an agent not finishing keeps it", () => {
        const out = nextWokeLast(new Set(["b"]), states({ a: "working", b: "idle", c: "working" }), [
            { id: "a", state: "idle", woken: true },
            { id: "b", state: "idle" },
            { id: "c", state: "idle" },
        ]);
        expect([...out].sort()).toEqual(["a", "b"]);
    });

    it("does not count a compaction ending: it leaves no reply to read", () => {
        const compacting = new Set(["a"]);
        const out = nextUnread(
            counts({ a: 1 }),
            states({ a: "working", b: "working" }),
            roster({ a: "idle", b: "idle" }),
            noIds,
            noIds,
            compacting
        );
        // a keeps the count it had, b (a plain turn) adds one
        expect(out).toEqual(counts({ a: 1, b: 1 }));
    });

    it("still counts the turn a compaction ran in the middle of, when that turn finishes", () => {
        // auto-compact mid-turn: compacting → idle adds nothing, the turn going on → idle adds one
        const after = nextUnread(none, states({ a: "working" }), roster({ a: "idle" }), noIds, noIds, new Set(["a"]));
        expect(after.size).toBe(0);
        const back = nextUnread(after, states({ a: "idle" }), roster({ a: "working" }), noIds);
        expect(nextUnread(back, states({ a: "working" }), roster({ a: "idle" }), noIds)).toEqual(counts({ a: 1 }));
    });

    it("compactingIds: the agents working on a compaction, from their activity", () => {
        expect(
            compactingIds([
                { id: "a", state: "working", activity: "compacting" },
                { id: "b", state: "working", activity: "running ls" },
                { id: "c", state: "idle", activity: "compacting" },
            ])
        ).toEqual(new Set(["a"]));
    });

    it("does not count a run's workers or stage sessions, only top-level agents", () => {
        const out = nextUnread(
            counts({ w: 2 }),
            states({ lead: "working", w: "working", s: "working" }),
            roster({ lead: "idle", w: "idle", s: "idle" }),
            noIds,
            new Set(["w", "s"])
        );
        expect(out).toEqual(counts({ lead: 1 }));
    });

    it("does not count a launch that failed (startError folds booting to idle)", () => {
        const failed = [{ id: "a", state: "idle" as const, startError: "codex not found on PATH" }];
        expect(nextUnread(none, states({ a: "working" }), failed, noIds).size).toBe(0);
    });

    it("does not count a launch that exited before it started a session (the roster overlay marks it)", () => {
        const exited = [{ id: "a", state: "idle" as const, exitedBeforeSession: true as const }];
        expect(nextUnread(none, states({ a: "working" }), exited, noIds).size).toBe(0);
        // and in place of a plain agent beside it, which still counts
        const both = [...exited, { id: "b", state: "idle" as const }];
        expect(nextUnread(none, states({ a: "working", b: "working" }), both, noIds)).toEqual(counts({ b: 1 }));
    });

    it("drops a count an agent got before the exited-before-session reading landed", () => {
        // the exit's idle row reached the roster one snapshot before the overlay marked it, and counted
        const exited = [{ id: "a", state: "idle" as const, exitedBeforeSession: true as const }];
        expect(nextUnread(counts({ a: 1 }), states({ a: "idle" }), exited, noIds).size).toBe(0);
    });

    it("does not count one that finished in view", () => {
        expect(nextUnread(none, states({ a: "working" }), roster({ a: "idle" }), new Set(["a"])).size).toBe(0);
    });

    it("does not count one that was idle already, or that went to asking", () => {
        const out = nextUnread(none, states({ a: "idle", b: "working" }), roster({ a: "idle", b: "asking" }), noIds);
        expect(out.size).toBe(0);
    });

    it("keeps the count while it stays idle out of view", () => {
        expect(nextUnread(counts({ a: 3 }), states({ a: "idle" }), roster({ a: "idle" }), noIds)).toEqual(
            counts({ a: 3 })
        );
    });

    it("clears it once it is in view, or asking (the Cockpit's attention badge counts that)", () => {
        expect(nextUnread(counts({ a: 2 }), states({ a: "idle" }), roster({ a: "idle" }), new Set(["a"])).size).toBe(0);
        expect(nextUnread(counts({ a: 2 }), states({ a: "idle" }), roster({ a: "asking" }), noIds).size).toBe(0);
    });

    it("drops an agent that left the roster", () => {
        expect(nextUnread(counts({ a: 1 }), states({ a: "idle" }), [], noIds).size).toBe(0);
    });

    it("does not count an agent seen for the first time", () => {
        expect(nextUnread(none, new Map(), roster({ a: "idle" }), noIds).size).toBe(0);
    });
});

describe("unreadLabel", () => {
    it("is the count, capped at 9+", () => {
        expect(unreadLabel(1)).toBe("1");
        expect(unreadLabel(9)).toBe("9");
        expect(unreadLabel(10)).toBe("9+");
        expect(unreadLabel(250)).toBe("9+");
    });
});

describe("latestUnreadId", () => {
    const agents = [{ id: "a", idleSince: 100 }, { id: "b", idleSince: 300 }, { id: "c" }, { id: "d", idleSince: 200 }];
    const unread = (...ids: string[]) => new Map(ids.map((id) => [id, 1]));

    it("is the unread agent that went idle last", () => {
        expect(latestUnreadId(unread("a", "d"), agents)).toBe("d");
        expect(latestUnreadId(unread("a", "b", "d"), agents)).toBe("b");
    });

    it("ranks an agent with no idleSince oldest, and keeps roster order on a tie", () => {
        expect(latestUnreadId(unread("c", "a"), agents)).toBe("a");
        expect(latestUnreadId(unread("c"), agents)).toBe("c");
        const tied = [
            { id: "x", idleSince: 5 },
            { id: "y", idleSince: 5 },
        ];
        expect(latestUnreadId(unread("y", "x"), tied)).toBe("x");
    });

    it("is undefined when nothing in the roster is unread", () => {
        expect(latestUnreadId(unread(), agents)).toBeUndefined();
        expect(latestUnreadId(unread("gone"), agents)).toBeUndefined();
    });
});

describe("viewingIds", () => {
    const grid = { ids: ["a", "b"], focused: "a" };

    it("is the focused agent, or the whole grid when it is a cell", () => {
        expect([...viewingIds(true, true, "terminal", "a", grid)].sort()).toEqual(["a", "b"]);
        expect([...viewingIds(true, true, "terminal", "c", grid)]).toEqual(["c"]);
    });

    it("is nothing off the Agent surface, or with a council, an Overview or a held agent over the terminal", () => {
        expect(viewingIds(true, false, "terminal", "a", grid).size).toBe(0);
        for (const center of ["council", "project", "held"] as const) {
            expect(viewingIds(true, true, center, "a", grid).size).toBe(0);
        }
        expect(viewingIds(true, true, "terminal", undefined, grid).size).toBe(0);
    });

    it("sees nothing while the window is not focused", () => {
        expect(viewingIds(false, true, "terminal", "a", grid).size).toBe(0);
    });
});

describe("seenAtSight", () => {
    it("is the agents in view that show their terminal: one showing Chat counts down as its Chat reads", () => {
        const viewing = new Set(["a", "b", "c"]);
        expect([...seenAtSight(viewing, new Set(["b", "x"]))].sort()).toEqual(["a", "c"]);
        expect(seenAtSight(new Set(), new Set(["b"])).size).toBe(0);
    });

    it("keeps the count of a Chat agent in view and adds a turn that ends there", () => {
        // what nextUnread then does with it: in view in Chat is not seen at sight
        const seen = seenAtSight(new Set(["a"]), new Set(["a"]));
        const counts = nextUnread(new Map([["a", 2]]), new Map([["a", "working"]]), [{ id: "a", state: "idle" }], seen);
        expect(counts.get("a")).toBe(3);
    });
});

describe("seenUnlessHeld", () => {
    it("keeps an agent marked unread in view from being read at sight", () => {
        const seen = seenUnlessHeld(new Set(["a", "b"]), new Set(["b"]));
        const counts = nextUnread(new Map([["b", 1]]), new Map(), roster({ a: "idle", b: "idle" }), seen);
        expect(counts.get("b")).toBe(1);
        expect([...seen]).toEqual(["a"]);
    });
});

describe("unreadMenuChoice", () => {
    it("offers read once there is a count, and unread only where a count would stay", () => {
        expect(unreadMenuChoice(2, { id: "a", state: "idle" }, noIds)).toBe("read");
        expect(unreadMenuChoice(0, { id: "a", state: "idle" }, noIds)).toBe("unread");
        expect(unreadMenuChoice(0, { id: "a", state: "working" }, noIds)).toBe("unread");
        expect(unreadMenuChoice(0, { id: "a", state: "asking" }, noIds)).toBeNull();
        expect(unreadMenuChoice(0, { id: "a", state: "idle" }, new Set(["a"]))).toBeNull();
        expect(unreadMenuChoice(0, { id: "a", state: "idle", startError: "x" }, noIds)).toBeNull();
        expect(unreadMenuChoice(0, { id: "a", state: "idle", exitedBeforeSession: true }, noIds)).toBeNull();
    });
});

describe("sameCounts", () => {
    it("compares ids and their counts", () => {
        const m = (o: Record<string, number>) => new Map(Object.entries(o));
        expect(sameCounts(m({ a: 1, b: 2 }), m({ b: 2, a: 1 }))).toBe(true);
        expect(sameCounts(m({ a: 1 }), m({ a: 2 }))).toBe(false);
        expect(sameCounts(m({ a: 1 }), m({ a: 1, b: 1 }))).toBe(false);
        expect(sameCounts(m({ a: 1 }), m({ b: 1 }))).toBe(false);
    });
});

describe("nestedIds", () => {
    const run = (runId: string, dag?: RunInfo["dag"]): RunInfo => ({
        runId,
        channelId: "c",
        title: "",
        project: "p",
        dag,
    });

    it("picks workers and stage sessions, and a lead still talking its plan through does not count among them", () => {
        const out = nestedIds({
            roles: {
                lead: { kind: "lead", runId: "r" },
                w: { kind: "worker", leadRunId: "r", taskId: "t-1" },
                s: { kind: "stage", leadRunId: "r", stageRole: "review" },
            },
            runs: { r: run("r") },
        });
        expect(out).toEqual(new Set(["w", "s"]));
    });

    it("picks a lead whose plan the engine runs, since the engine wakes it for every task and merge", () => {
        const out = nestedIds({
            roles: { lead: { kind: "lead", runId: "r" }, other: { kind: "lead", runId: "q" } },
            runs: { r: run("r", { runid: "r" } as RunInfo["dag"]), q: run("q") },
        });
        expect(out).toEqual(new Set(["lead"]));
    });

    it("picks a brainstorm's builder check and judge sessions, which report to the brainstorming agent", () => {
        const out = nestedIds({ roles: {}, runs: {} }, [
            {
                id: "b",
                builderCheck: { runId: "chk-1" },
                brainstormJudge: { runId: "jdg-1" },
            },
            { id: "check", runId: "chk-1" },
            { id: "judge", runId: "jdg-1" },
            { id: "other", runId: "q-1" },
        ]);
        expect(out).toEqual(new Set(["check", "judge"]));
    });
});

describe("pairJudgeIds", () => {
    it("picks every judge of a pair not ended, and the resting judges the tree hides", () => {
        const out = pairJudgeIds(
            [
                { state: "relaying", judges: [{ tab: "j1" }, { tab: "j2" }] },
                { state: "stopped", judges: [{ tab: "j3" }] },
                { state: "ended", judges: [{ tab: "woken" }] },
                { state: "relaying", judges: null },
            ],
            ["rest"]
        );
        expect(out).toEqual(new Set(["j1", "j2", "j3", "rest"]));
    });

    it("drops a hidden judge's stored count, so the Agent badge counts only agents with a row", () => {
        const next = nextUnread(
            new Map([
                ["judge", 8],
                ["w", 1],
            ]),
            states({ judge: "idle", w: "idle" }),
            roster({ judge: "idle", w: "idle" }),
            new Set(),
            pairJudgeIds([], ["judge"])
        );
        expect(next).toEqual(new Map([["w", 1]]));
    });
});

describe("parseUnread", () => {
    it("keeps each agent's whole count above 0 and drops anything else", () => {
        expect(parseUnread({ a: 2, b: 0, c: -1, d: 1.5, e: "3", f: null })).toEqual(new Map([["a", 2]]));
    });

    it("reads a value that is no object as nothing unread", () => {
        expect(parseUnread(null)).toEqual(new Map());
        expect(parseUnread([1])).toEqual(new Map());
        expect(parseUnread("a")).toEqual(new Map());
    });
});

describe("unreadTotal", () => {
    it("adds up the unread turns of the agents named, an agent with none counting nothing", () => {
        const unread = new Map([
            ["a", 3],
            ["b", 1],
            ["c", 5],
        ]);
        expect(unreadTotal(unread, ["a", "b", "z"])).toBe(4);
        expect(unreadTotal(unread, [])).toBe(0);
    });
});

describe("stillShown", () => {
    it("drops the agents that left the screen", () => {
        expect([...stillShown(new Set(["a", "b"]), new Set(["b", "c"]))]).toEqual(["b"]);
    });
    it("is the same set when every agent is still on screen", () => {
        const ids = new Set(["a"]);
        expect(stillShown(ids, new Set(["a", "b"]))).toBe(ids);
    });
});

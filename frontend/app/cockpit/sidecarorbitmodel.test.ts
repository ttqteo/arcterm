// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    agentRow,
    coreLabel,
    coreTone,
    dashKey,
    frameOf,
    frameReason,
    needAge,
    needButtons,
    needHow,
    needPings,
    needsCount,
    nodeLine,
    nodeTone,
    orbitPoints,
    pings,
    ringDash,
    runsElsewhere,
    runsLine,
    runsShown,
    screenState,
    selectionAfter,
    splitNeeds,
    waitingIds,
    waitingLine,
    type DashSel,
} from "./sidecarorbitmodel";
import type { SidecarNeed, SidecarRunBox, SidecarSnapshot, SidecarTile } from "./sidecartypes";

const MIN = 60_000;
const NOW = 1_800_000_000_000;

function tile(id: string, over: Partial<SidecarTile> = {}): SidecarTile {
    return { id, name: id, runtime: "Claude", state: "working", ...over };
}

function need(key: string, over: Partial<SidecarNeed> = {}): SidecarNeed {
    return { key, kind: "jarvis", who: "arcterm", since: NOW - MIN, text: "A gate waits", ...over };
}

function ask(id: string, over: Partial<SidecarNeed> = {}): SidecarNeed {
    return need(`ask:${id}`, {
        kind: "ask",
        id,
        who: id,
        text: "Merge into main?",
        options: ["Merge", "Keep the branch"],
        answerable: true,
        askKey: `k-${id}`,
        ...over,
    });
}

function question(id: string): SidecarNeed {
    return need(`q:${id}`, { kind: "question", id, who: id, text: "Bạn chọn (a) hay (b)?" });
}

function run(over: Partial<SidecarRunBox> = {}): SidecarRunBox {
    return { id: "r1", leadId: "lead", title: "Sidecar orbit", done: 7, total: 9, failed: false, ...over };
}

const noStrain: Pick<SidecarSnapshot, "needs" | "strain"> = {};
const strain = (level: "amber" | "red", by: "ram" | "cpu"): SidecarSnapshot["strain"] => ({
    level,
    by,
    working: 3,
    heavyJobs: 1,
    heavy: [],
});

describe("screenState", () => {
    it("a failed need wins, even over a critical strain", () => {
        const needs = [ask("a"), need("g", { failed: true })];
        expect(screenState({ needs, strain: strain("red", "ram") })).toBe("failed");
    });

    it("a red strain is critical, with or without needs", () => {
        expect(screenState({ needs: [], strain: strain("red", "ram") })).toBe("critical");
        expect(screenState({ needs: [ask("a")], strain: strain("red", "ram") })).toBe("critical");
    });

    it("an amber strain is high", () => {
        expect(screenState({ needs: [ask("a")], strain: strain("amber", "cpu") })).toBe("high");
    });

    it("nothing waiting and no strain is calm, with the needs left out or empty", () => {
        expect(screenState(noStrain)).toBe("calm");
        expect(screenState({ needs: [] })).toBe("calm");
    });

    it("something waiting and no strain is normal", () => {
        expect(screenState({ needs: [ask("a")] })).toBe("normal");
    });

    it("reads only the urgent needs: items that can wait leave it calm, with or without a strain", () => {
        const slow = [need("due", { slow: true }), need("idea", { slow: true })];
        expect(screenState({ needs: slow })).toBe("calm");
        expect(screenState({ needs: slow, strain: strain("amber", "ram") })).toBe("high");
        expect(screenState({ needs: [...slow, ask("a")] })).toBe("normal");
        // a failed need is never slow, but a slow one that says failed does not frame the window
        expect(screenState({ needs: [need("due", { slow: true, failed: true })] })).toBe("calm");
    });

    it("an ask whose answer went out is not counted: the screen is calm, and the card stays", () => {
        expect(screenState({ needs: [ask("a", { sent: true })] })).toBe("calm");
        expect(screenState({ needs: [ask("a", { sent: true }), ask("b")] })).toBe("normal");
    });
});

describe("frameOf", () => {
    it("failed and critical are framed red, high amber, calm and normal not at all", () => {
        expect(frameOf("failed")).toBe("error");
        expect(frameOf("critical")).toBe("error");
        expect(frameOf("high")).toBe("warning");
        expect(frameOf("normal")).toBe("none");
        expect(frameOf("calm")).toBe("none");
    });
});

describe("frameReason", () => {
    it("is null while the frame is down", () => {
        expect(frameReason(noStrain)).toBeNull();
        expect(frameReason({ needs: [need("j1")] })).toBeNull();
    });

    it("names a failed task first, then the strain", () => {
        const failed = need("j1", { failed: true, text: "Sidecar orbit held at Final" });
        expect(frameReason({ needs: [failed], strain: strain("red", "ram") })).toBe(
            "Task failed: Sidecar orbit held at Final"
        );
        expect(frameReason({ needs: [failed, need("j2", { failed: true })] })).toBe(
            "Task failed (+1 more): Sidecar orbit held at Final"
        );
        expect(frameReason({ strain: strain("red", "ram") })).toBe(
            "RAM critical: the machine is about to run out of memory"
        );
        expect(frameReason({ strain: strain("amber", "cpu") })).toBe("CPU high: the machine is strained");
    });
});

describe("coreTone and coreLabel", () => {
    it("error when a need failed, muted at 0 needs, else warning", () => {
        expect(coreTone({ needs: [ask("a"), need("g", { failed: true })] })).toBe("error");
        expect(coreTone({ needs: [] })).toBe("muted");
        expect(coreTone({})).toBe("muted");
        expect(coreTone({ needs: [ask("a")] })).toBe("warning");
    });

    it("reads only the urgent needs: slow ones alone are muted, a sent ask is not counted, a failed one is error", () => {
        expect(coreTone({ needs: [need("due", { slow: true }), need("idea", { slow: true })] })).toBe("muted");
        expect(coreTone({ needs: [need("due", { slow: true }), ask("a")] })).toBe("warning");
        expect(coreTone({ needs: [ask("a", { sent: true })] })).toBe("muted");
        expect(coreTone({ needs: [ask("a", { sent: true }), need("g", { failed: true })] })).toBe("error");
        expect(coreTone({ needs: [need("due", { slow: true, failed: true })] })).toBe("muted");
    });

    it("names a RAM strain on the core's bottom line, and nothing else", () => {
        expect(coreLabel({ strain: strain("red", "ram") })).toBe("⚠ RAM critical");
        expect(coreLabel({ strain: strain("amber", "ram") })).toBe("⚠ RAM high");
        expect(coreLabel({ strain: strain("amber", "cpu") })).toBeNull();
        expect(coreLabel({})).toBeNull();
    });
});

describe("nodeLine", () => {
    const since = NOW - 3 * MIN;

    it("an asking agent: its question and the age", () => {
        const t = tile("a", {
            state: "asking",
            since,
            ask: { question: "merge into main?", options: ["Yes"], answerable: true, key: "k" },
        });
        expect(nodeLine(t, undefined, NOW, 0)).toBe("asks: merge into main? · 3m");
    });

    it("cuts a long question to 32 characters, the ellipsis included, and joins its lines", () => {
        const long = tile("a", {
            state: "asking",
            since,
            ask: { question: "x".repeat(40), options: [], answerable: false },
        });
        expect(nodeLine(long, undefined, NOW, 0)).toBe(`asks: ${"x".repeat(31)}… · 3m`);
        const exact = tile("a", {
            state: "asking",
            since,
            ask: { question: "y".repeat(32), options: [], answerable: false },
        });
        expect(nodeLine(exact, undefined, NOW, 0)).toBe(`asks: ${"y".repeat(32)} · 3m`);
        const lines = tile("a", {
            state: "asking",
            since,
            ask: { question: "Merge it\n\n  now?", options: [], answerable: false },
        });
        expect(nodeLine(lines, undefined, NOW, 0)).toBe("asks: Merge it now? · 3m");
    });

    it("an asking agent with no ask still says it asks", () => {
        expect(nodeLine(tile("a", { state: "asking", since }), undefined, NOW, 0)).toBe("asks · 3m");
    });

    it("working", () => {
        expect(nodeLine(tile("w", { since: NOW - 11 * MIN }), undefined, NOW, 0)).toBe("working · 11m");
    });

    it("a run's lead: the run's progress and its age", () => {
        const r = [run({ since: NOW - 94 * MIN })];
        expect(nodeLine(tile("lead", { since }), r, NOW, 0)).toBe("run · 7 of 9 · 1h 34m");
        expect(nodeLine(tile("lead", { since }), [run()], NOW, 0)).toBe("run · 7 of 9");
    });

    it("each run's lead reads its own run when several run", () => {
        const runs = [run(), run({ id: "r2", leadId: "lead2", done: 1, total: 5 })];
        expect(nodeLine(tile("lead", { since }), runs, NOW, 0)).toBe("run · 7 of 9");
        expect(nodeLine(tile("lead2", { since }), runs, NOW, 0)).toBe("run · 1 of 5");
    });

    it("another agent while a run shows keeps its own line", () => {
        expect(nodeLine(tile("w", { since }), [run({ since: NOW - 94 * MIN })], NOW, 0)).toBe("working · 3m");
    });

    it("a lead that asks or failed says so before the run", () => {
        const r = [run({ since: NOW - 94 * MIN })];
        const asks = tile("lead", { state: "asking", since, ask: { question: "ok?", options: [], answerable: false } });
        expect(nodeLine(asks, r, NOW, 0)).toBe("asks: ok? · 3m");
        expect(nodeLine(tile("lead", { since: NOW - 4 * MIN, failed: true }), r, NOW, 0)).toBe("failed · 4m");
    });

    it("failed", () => {
        expect(nodeLine(tile("f", { failed: true, since: NOW - 4 * MIN }), undefined, NOW, 0)).toBe("failed · 4m");
    });

    it("finished: the lines it changed when there are some, else the age", () => {
        const done = tile("d", { state: "review", since: NOW - 4 * MIN, diff: { adds: 4005, dels: 755 } });
        expect(nodeLine(done, undefined, NOW, 0)).toBe("finished · +4005 −755");
        expect(nodeLine({ ...done, diff: undefined }, undefined, NOW, 0)).toBe("finished · 4m");
        expect(nodeLine({ ...done, diff: { adds: 0, dels: 0 } }, undefined, NOW, 0)).toBe("finished · 4m");
        expect(nodeLine(tile("i", { state: "idle", since: NOW - 4 * MIN }), undefined, NOW, 0)).toBe("finished · 4m");
    });

    it("leaves the age out when the tile has no since", () => {
        expect(nodeLine(tile("w"), undefined, NOW, 0)).toBe("working");
        expect(nodeLine(tile("i", { state: "idle" }), undefined, NOW, 0)).toBe("finished");
    });

    it("adds the time since the snapshot arrived", () => {
        expect(nodeLine(tile("w", { since }), undefined, NOW, 2 * MIN)).toBe("working · 5m");
    });
});

describe("nodeTone and pings", () => {
    const none = new Set<string>();

    it("warning for an asking agent or one with a question row", () => {
        expect(nodeTone(tile("a", { state: "asking" }), none)).toBe("warning");
        expect(nodeTone(tile("q", { state: "review" }), new Set(["q"]))).toBe("warning");
        expect(nodeTone(tile("q", { state: "review" }), none)).toBe("secondary");
    });

    it("error for a failed agent, success for a working one, secondary for a finished one", () => {
        expect(nodeTone(tile("f", { failed: true }), none)).toBe("error");
        expect(nodeTone(tile("f", { state: "asking", failed: true }), none)).toBe("error");
        expect(nodeTone(tile("w"), none)).toBe("success");
        expect(nodeTone(tile("r", { state: "review" }), none)).toBe("secondary");
        expect(nodeTone(tile("i", { state: "idle" }), none)).toBe("secondary");
    });

    it("pings for warning and error only", () => {
        expect(pings(tile("a", { state: "asking" }), none)).toBe(true);
        expect(pings(tile("q", { state: "review" }), new Set(["q"]))).toBe(true);
        expect(pings(tile("f", { failed: true }), none)).toBe(true);
        expect(pings(tile("w"), none)).toBe(false);
        expect(pings(tile("r", { state: "review" }), none)).toBe(false);
    });

    it("an ask whose answer went out stops pinging: it no longer waits", () => {
        expect(pings(tile("a", { state: "asking", sent: true }), none)).toBe(false);
        expect(pings(tile("q", { state: "review", sent: true }), new Set(["q"]))).toBe(false);
        expect(nodeTone(tile("a", { state: "asking", sent: true }), none)).toBe("warning");
    });

    it("a failed agent pings whether or not its answer went out", () => {
        expect(pings(tile("f", { state: "asking", sent: true, failed: true }), none)).toBe(true);
        expect(pings(tile("f", { state: "asking", failed: true }), none)).toBe(true);
    });

    it("an ask not yet answered pings", () => {
        expect(pings(tile("a", { state: "asking", sent: false }), none)).toBe(true);
        expect(pings(tile("a", { state: "asking" }), none)).toBe(true);
    });

    it("a Needs you row pings until its answer went out; a failed one pings", () => {
        expect(needPings(ask("a"))).toBe(true);
        expect(needPings(ask("a", { sent: true }))).toBe(false);
        expect(needPings(question("q"))).toBe(true);
        expect(needPings(need("g"))).toBe(true);
        expect(needPings(need("f", { failed: true }))).toBe(true);
    });

    it("a row that can wait never pings: it is not what the number says is waiting", () => {
        expect(needPings(need("due", { slow: true }))).toBe(false);
        expect(needPings(need("due", { slow: true, failed: true }))).toBe(false);
    });

    it("waitingIds holds the agents with a question row", () => {
        expect([...waitingIds([ask("a"), question("q1"), need("g"), question("q2")])].sort()).toEqual(["q1", "q2"]);
        expect(waitingIds(undefined).size).toBe(0);
    });
});

describe("splitNeeds and needsCount", () => {
    const slow = (key: string, over: Partial<SidecarNeed> = {}) => need(key, { slow: true, ...over });

    it("splits the list into the urgent and the slow, each in the list's order", () => {
        const needs = [slow("due"), ask("a"), need("g"), slow("idea"), question("q")];
        const { urgent, slow: later } = splitNeeds(needs);
        expect(urgent.map((n) => n.key)).toEqual(["ask:a", "g", "q:q"]);
        expect(later.map((n) => n.key)).toEqual(["due", "idea"]);
    });

    it("has nothing to split in no list", () => {
        expect(splitNeeds(undefined)).toEqual({ urgent: [], slow: [] });
        expect(splitNeeds([])).toEqual({ urgent: [], slow: [] });
    });

    it("counts the urgent needs whose answer has not gone out", () => {
        expect(needsCount([ask("a"), question("q"), need("g"), need("f", { failed: true })])).toBe(4);
        expect(needsCount(undefined)).toBe(0);
        expect(needsCount([])).toBe(0);
    });

    it("never counts a slow need", () => {
        expect(needsCount([slow("due"), slow("idea")])).toBe(0);
        expect(needsCount([slow("due"), ask("a")])).toBe(1);
    });

    it("does not count a sent ask, which stays in the urgent list", () => {
        const needs = [ask("a", { sent: true }), ask("b")];
        expect(needsCount(needs)).toBe(1);
        expect(splitNeeds(needs).urgent.map((n) => n.key)).toEqual(["ask:a", "ask:b"]);
    });
});

describe("waitingLine", () => {
    it("is the count and who has waited longest", () => {
        const needs = [
            ask("old", { since: NOW - 30 * MIN, who: "Writer" }),
            need("g", { since: NOW - 20 * MIN, who: "Release run" }),
            question("new"),
        ];
        expect(waitingLine(needs)).toEqual({ count: 3, who: "Writer" });
    });

    it("finds the oldest whatever the order of the list", () => {
        const needs = [
            need("g", { since: NOW - MIN, who: "Release run" }),
            ask("a", { since: NOW - 9 * MIN, who: "a" }),
        ];
        expect(waitingLine(needs)).toEqual({ count: 2, who: "a" });
    });

    it("takes the first of two that waited the same", () => {
        const at = NOW - 5 * MIN;
        expect(waitingLine([ask("a", { since: at }), need("g", { since: at, who: "Release run" })])).toEqual({
            count: 2,
            who: "a",
        });
    });

    it("leaves out a need that can wait and an ask already answered", () => {
        const needs = [
            need("due", { slow: true, since: NOW - 90 * MIN, who: "Nav rail" }),
            ask("done", { sent: true, since: NOW - 60 * MIN }),
            ask("a", { since: NOW - 2 * MIN, who: "Writer" }),
        ];
        expect(waitingLine(needs)).toEqual({ count: 1, who: "Writer" });
    });

    it("is none when nothing counted waits", () => {
        expect(waitingLine(undefined)).toBeNull();
        expect(waitingLine([])).toBeNull();
        expect(waitingLine([need("due", { slow: true }), ask("a", { sent: true })])).toBeNull();
    });
});

describe("agentRow", () => {
    const none = new Set<string>();
    const since = NOW - 3 * MIN;
    const row = (t: SidecarTile, runs?: SidecarRunBox[], waiting = none) => agentRow(t, runs, waiting, NOW, 0);

    it("a failed agent: failed, in error, pinging", () => {
        expect(row(tile("f", { failed: true, since }))).toEqual({
            state: "failed",
            age: "3m",
            tone: "error",
            ping: true,
        });
    });

    it("failed comes before asking, an answer that went out and a run", () => {
        const asking = tile("f", { state: "asking", sent: true, failed: true, since });
        expect(row(asking).state).toBe("failed");
        expect(row(tile("lead", { failed: true, since }), [run()]).state).toBe("failed");
    });

    it("an asking agent: asks you, warning, pinging", () => {
        expect(row(tile("a", { state: "asking", since }))).toEqual({
            state: "asks you",
            age: "3m",
            tone: "warning",
            ping: true,
        });
    });

    it("a finished agent with a question row asks you too", () => {
        const r = row(tile("q", { state: "review", since }), undefined, new Set(["q"]));
        expect(r).toEqual({ state: "asks you", age: "3m", tone: "warning", ping: true });
        expect(row(tile("q", { state: "idle", since }), undefined, new Set(["q"])).state).toBe("asks you");
    });

    it("an ask whose answer went out reads answered: muted, not pinging, still in its place", () => {
        expect(row(tile("a", { state: "asking", sent: true, since }))).toEqual({
            state: "answered",
            age: "3m",
            tone: "muted",
            ping: false,
        });
    });

    it("a run's lead reads run · done of total with the run's age, in the working tone", () => {
        const lead = tile("lead", { state: "idle", since: NOW - 40 * MIN });
        const r = row(lead, [run({ since: NOW - 94 * MIN })]);
        expect(r).toEqual({
            state: "run · 7 of 9",
            age: "1h 34m",
            tone: "success",
            ping: false,
            run: run({ since: NOW - 94 * MIN }),
        });
        // the run box has no since: no age
        expect(row(lead, [run()]).age).toBe("");
    });

    it("a lead that asks or failed says that first and keeps its run", () => {
        const r = run({ since: NOW - 94 * MIN });
        const asking = row(tile("lead", { state: "asking", since }), [r]);
        expect(asking).toMatchObject({ state: "asks you", age: "3m", tone: "warning", ping: true, run: r });
        const failed = row(tile("lead", { state: "idle", failed: true, since }), [run({ failed: true })]);
        expect(failed).toMatchObject({ state: "failed", tone: "error", ping: true, run: run({ failed: true }) });
        const asked = row(tile("lead", { state: "review", since }), [r], new Set(["lead"]));
        expect(asked).toMatchObject({ state: "asks you", run: r });
        const sent = row(tile("lead", { state: "asking", sent: true, since }), [r]);
        expect(sent).toMatchObject({ state: "answered", tone: "muted", ping: false, run: r });
    });

    it("sets run only on the lead of that run, and not for another run's lead", () => {
        const runs = [run(), run({ id: "r2", leadId: "lead2", done: 1, total: 5 })];
        expect(row(tile("lead"), runs).run?.id).toBe("r1");
        expect(row(tile("lead2"), runs).state).toBe("run · 1 of 5");
        expect(row(tile("w"), runs)).not.toHaveProperty("run");
        expect(row(tile("w"), [run({ leadId: undefined })])).not.toHaveProperty("run");
    });

    it("a working agent: working, success, not pinging", () => {
        expect(row(tile("w", { since }))).toEqual({ state: "working", age: "3m", tone: "success", ping: false });
    });

    it("a finished agent that changed lines keeps them, with its age beside", () => {
        const done = tile("r", { state: "review", since, diff: { adds: 4005, dels: 755 } });
        expect(row(done)).toEqual({ state: "finished · +4005 −755", age: "3m", tone: "muted", ping: false });
        expect(row({ ...done, diff: undefined }).state).toBe("finished");
        expect(row({ ...done, diff: { adds: 0, dels: 0 } }).state).toBe("finished");
    });

    it("a finished agent with no lines: finished and its age", () => {
        expect(row(tile("i", { state: "idle", since }))).toEqual({
            state: "finished",
            age: "3m",
            tone: "muted",
            ping: false,
        });
        expect(row(tile("r", { state: "review", since })).state).toBe("finished");
    });

    it("a lead whose run box is gone is a finished agent: its land is held, nothing more", () => {
        expect(row(tile("lead", { state: "idle", since }), [run({ leadId: "someone-else" })]).state).toBe("finished");
    });

    it("has no age without a since, and adds the time since the snapshot arrived", () => {
        expect(row(tile("w")).age).toBe("");
        expect(agentRow(tile("w", { since }), undefined, none, NOW, 2 * MIN).age).toBe("5m");
        expect(agentRow(tile("lead"), [run({ since })], none, NOW, 2 * MIN).age).toBe("5m");
    });

    it("an asleep agent reads asleep, muted (it is never in the list)", () => {
        expect(row(tile("s", { state: "asleep", since }))).toEqual({
            state: "asleep",
            age: "3m",
            tone: "muted",
            ping: false,
        });
    });
});

describe("runsElsewhere", () => {
    const tiles = [tile("lead"), tile("w")];

    it("counts a run whose lead has no line in the list", () => {
        expect(runsElsewhere([run()], tiles)).toBe(0);
        expect(runsElsewhere([run({ leadId: "gone" })], tiles)).toBe(1);
        expect(
            runsElsewhere([run(), run({ id: "r2", leadId: "gone" }), run({ id: "r3", leadId: "gone2" })], tiles)
        ).toBe(2);
    });

    it("counts a run with no lead in the roster", () => {
        expect(runsElsewhere([run({ leadId: undefined })], tiles)).toBe(1);
        expect(runsElsewhere([run({ leadId: undefined })], [])).toBe(1);
    });

    it("counts a run whatever the reason its lead has no line: asleep, filtered out, sent to Background", () => {
        // the list holds only the tiles the scope let through, so any such lead is simply not among them
        expect(runsElsewhere([run({ leadId: "asleep-lead" })], tiles)).toBe(1);
    });

    it("is 0 with no runs", () => {
        expect(runsElsewhere(undefined, tiles)).toBe(0);
        expect(runsElsewhere([], tiles)).toBe(0);
    });
});

describe("orbitPoints", () => {
    it("no points for none", () => {
        expect(orbitPoints(0, 100, 100, 80, 60)).toEqual([]);
    });

    it("one point is at the top", () => {
        const [p] = orbitPoints(1, 100, 100, 80, 60);
        expect(p.x).toBeCloseTo(100, 0);
        expect(p.y).toBeCloseTo(40, 0);
    });

    it("four points: top, right, bottom, left (clockwise)", () => {
        const ps = orbitPoints(4, 100, 100, 80, 60);
        const want = [
            [100, 40],
            [180, 100],
            [100, 160],
            [20, 100],
        ];
        expect(ps).toHaveLength(4);
        ps.forEach((p, i) => {
            expect(p.x).toBeCloseTo(want[i][0], 0);
            expect(p.y).toBeCloseTo(want[i][1], 0);
        });
    });

    it("eight points on an ellipse, 45 degrees apart from the top", () => {
        const ps = orbitPoints(8, 100, 100, 80, 60);
        const k = Math.SQRT1_2;
        const want = [
            [100, 40],
            [100 + 80 * k, 100 - 60 * k],
            [180, 100],
            [100 + 80 * k, 100 + 60 * k],
            [100, 160],
            [100 - 80 * k, 100 + 60 * k],
            [20, 100],
            [100 - 80 * k, 100 - 60 * k],
        ];
        expect(ps).toHaveLength(8);
        ps.forEach((p, i) => {
            expect(p.x).toBeCloseTo(want[i][0], 0);
            expect(p.y).toBeCloseTo(want[i][1], 0);
        });
    });
});

describe("ringDash", () => {
    const c = 2 * Math.PI * 10;

    it("the share of the circumference, and the rest as the gap", () => {
        const half = ringDash(50, 10);
        expect(half.dash).toBeCloseTo(c / 2, 6);
        expect(half.gap).toBeCloseTo(c / 2, 6);
        expect(ringDash(0, 10)).toEqual({ dash: 0, gap: c });
        expect(ringDash(100, 10).gap).toBeCloseTo(0, 6);
    });

    it("clamps to 0..100, and an unknown share is empty", () => {
        expect(ringDash(150, 10).dash).toBeCloseTo(c, 6);
        expect(ringDash(-5, 10)).toEqual({ dash: 0, gap: c });
        expect(ringDash(undefined, 10)).toEqual({ dash: 0, gap: c });
        expect(ringDash(Number.NaN, 10)).toEqual({ dash: 0, gap: c });
    });
});

describe("needHow", () => {
    it("an answerable ask lists its first four options by key", () => {
        expect(needHow(ask("a"))).toBe("1 Merge · 2 Keep the branch");
        expect(needHow(ask("a", { options: ["a", "b", "c", "d", "e", "f"] }))).toBe("1 a · 2 b · 3 c · 4 d");
    });

    it("an ask whose answer went out says Sent", () => {
        expect(needHow(ask("a", { sent: true }))).toBe("Sent");
    });

    it("an ask that cannot be answered here, and a question, are answered in the main window", () => {
        expect(needHow(ask("a", { answerable: false }))).toBe("Enter: reply in the main window");
        expect(needHow(ask("a", { askKey: undefined }))).toBe("Enter: reply in the main window");
        expect(needHow(ask("a", { options: [] }))).toBe("Enter: reply in the main window");
        expect(needHow(question("q"))).toBe("Enter: reply in the main window");
    });

    it("a Jarvis row opens in the main window", () => {
        expect(needHow(need("g"))).toBe("Enter: open in the main window");
    });
});

describe("needAge and needButtons", () => {
    it("says how late a due chunk is and how long anything else has waited", () => {
        expect(needAge({ late: true }, "9h 49m")).toBe("9h 49m late");
        expect(needAge({}, "1d 20h")).toBe("1d 20h ago");
        expect(needAge({}, "")).toBe("");
    });

    it("a Jarvis row's buttons send its acts by id", () => {
        const g = need("g", {
            acts: [
                { id: "g:ack", label: "Accept", strong: true },
                { id: "g:open", label: "Open" },
            ],
        });
        expect(needButtons(g)).toEqual([
            { key: "g:ack", label: "Accept", act: { kind: "needact", key: "g", act: "g:ack" }, strong: true },
            { key: "g:open", label: "Open", act: { kind: "needact", key: "g", act: "g:open" }, strong: false },
        ]);
        expect(needButtons(need("h"))).toEqual([]);
    });

    it("an answerable ask's buttons are its options, a sent one has none, anything else opens", () => {
        expect(needButtons(ask("a")).map((b) => [b.label, b.act])).toEqual([
            ["1 Merge", { kind: "answer", id: "a", option: 0, key: "k-a" }],
            ["2 Keep the branch", { kind: "answer", id: "a", option: 1, key: "k-a" }],
        ]);
        expect(needButtons(ask("a", { options: ["a", "b", "c", "d", "e"] }))).toHaveLength(4);
        expect(needButtons(ask("a", { sent: true }))).toEqual([]);
        expect(needButtons(ask("a", { answerable: false })).map((b) => b.act)).toEqual([{ kind: "open", id: "a" }]);
        expect(needButtons(question("q")).map((b) => b.act)).toEqual([{ kind: "open", id: "q" }]);
    });
});

describe("dashKey", () => {
    const needs = [ask("a1"), question("q1"), need("g1")];
    const agents = [tile("n1"), tile("n2"), tile("n3")];
    const inNeeds = (index: number): DashSel => ({ area: "needs", index, key: needs[index].key });
    const inAgents = (index: number): DashSel => ({ area: "agents", index, key: agents[index].id });
    const select = (sel: DashSel) => ({ kind: "select", sel });

    it("with no selection, up and down take the first row", () => {
        expect(dashKey("ArrowDown", null, needs, agents)).toEqual(select(inNeeds(0)));
        expect(dashKey("ArrowUp", null, needs, agents)).toEqual(select(inNeeds(0)));
        // no needs shown: the first row is the first agent
        expect(dashKey("ArrowDown", null, [], agents)).toEqual(select(inAgents(0)));
        expect(dashKey("ArrowUp", null, [], agents)).toEqual(select(inAgents(0)));
    });

    it("down walks the needs, then the agents, and stops at the last agent", () => {
        expect(dashKey("ArrowDown", inNeeds(0), needs, agents)).toEqual(select(inNeeds(1)));
        expect(dashKey("ArrowDown", inNeeds(1), needs, agents)).toEqual(select(inNeeds(2)));
        expect(dashKey("ArrowDown", inNeeds(2), needs, agents)).toEqual(select(inAgents(0)));
        expect(dashKey("ArrowDown", inAgents(0), needs, agents)).toEqual(select(inAgents(1)));
        expect(dashKey("ArrowDown", inAgents(2), needs, agents)).toEqual(select(inAgents(2)));
    });

    it("up walks back, from the first agent to the last need, and stops at the first need", () => {
        expect(dashKey("ArrowUp", inAgents(2), needs, agents)).toEqual(select(inAgents(1)));
        expect(dashKey("ArrowUp", inAgents(0), needs, agents)).toEqual(select(inNeeds(2)));
        expect(dashKey("ArrowUp", inNeeds(1), needs, agents)).toEqual(select(inNeeds(0)));
        expect(dashKey("ArrowUp", inNeeds(0), needs, agents)).toEqual(select(inNeeds(0)));
    });

    it("with no needs shown the agents are the whole walk, and it stops at both ends", () => {
        expect(dashKey("ArrowUp", inAgents(0), [], agents)).toEqual(select(inAgents(0)));
        expect(dashKey("ArrowDown", inAgents(2), [], agents)).toEqual(select(inAgents(2)));
        expect(dashKey("ArrowDown", inAgents(0), [], agents)).toEqual(select(inAgents(1)));
    });

    it("with no agents the needs are the whole walk, and it stops at both ends", () => {
        expect(dashKey("ArrowDown", inNeeds(2), needs, [])).toEqual(select(inNeeds(2)));
        expect(dashKey("ArrowUp", inNeeds(0), needs, [])).toEqual(select(inNeeds(0)));
    });

    it("with no rows at all up and down are no one's", () => {
        expect(dashKey("ArrowDown", null, [], [])).toBeNull();
        expect(dashKey("ArrowUp", { area: "needs", index: 0 }, [], [])).toBeNull();
    });

    it("a selection in an area that has no rows now takes the first row", () => {
        expect(dashKey("ArrowDown", { area: "needs", index: 1, key: "gone" }, [], agents)).toEqual(select(inAgents(0)));
        expect(dashKey("ArrowUp", { area: "agents", index: 1, key: "gone" }, needs, [])).toEqual(select(inNeeds(0)));
    });

    it("left and right do nothing, selected or not", () => {
        for (const key of ["ArrowLeft", "ArrowRight"]) {
            expect(dashKey(key, null, needs, agents)).toBeNull();
            expect(dashKey(key, inNeeds(1), needs, agents)).toBeNull();
            expect(dashKey(key, inAgents(1), needs, agents)).toBeNull();
        }
    });

    it("Enter opens an ask's or a question's agent, a Jarvis row's need, a line's agent", () => {
        expect(dashKey("Enter", inNeeds(0), needs, agents)).toEqual({ kind: "open", id: "a1" });
        expect(dashKey("Enter", inNeeds(1), needs, agents)).toEqual({ kind: "open", id: "q1" });
        expect(dashKey("Enter", inNeeds(2), needs, agents)).toEqual({ kind: "need", key: "g1" });
        expect(dashKey("Enter", inAgents(1), needs, agents)).toEqual({ kind: "open", id: "n2" });
    });

    it("Enter with nothing selected, or a selection past the list, does nothing", () => {
        expect(dashKey("Enter", null, needs, agents)).toBeNull();
        expect(dashKey("Enter", { area: "needs", index: 7 }, needs, agents)).toBeNull();
        expect(dashKey("Enter", { area: "agents", index: 7 }, needs, agents)).toBeNull();
        expect(dashKey("Enter", { area: "needs", index: 0 }, [], [])).toBeNull();
    });

    it("1-9 answers the selected ask with a 0-based option, naming its agent and its ask", () => {
        expect(dashKey("1", inNeeds(0), needs, agents)).toEqual({ kind: "answer", id: "a1", option: 0, key: "k-a1" });
        expect(dashKey("2", inNeeds(0), needs, agents)).toEqual({ kind: "answer", id: "a1", option: 1, key: "k-a1" });
    });

    it("answers the ask the selection names by its key, not whichever ask is first", () => {
        const two = [ask("a1"), ask("a2")];
        expect(dashKey("1", { area: "needs", index: 1, key: "ask:a2" }, two, agents)).toEqual({
            kind: "answer",
            id: "a2",
            option: 0,
            key: "k-a2",
        });
    });

    it("1-9 answers only an answerable, unsent ask that has the option", () => {
        expect(dashKey("3", inNeeds(0), needs, agents)).toBeNull(); // two options
        const sent = [ask("a1", { sent: true })];
        expect(dashKey("1", { area: "needs", index: 0 }, sent, agents)).toBeNull();
        const plain = [ask("a1", { answerable: false })];
        expect(dashKey("1", { area: "needs", index: 0 }, plain, agents)).toBeNull();
        expect(dashKey("1", inNeeds(1), needs, agents)).toBeNull(); // a question
        expect(dashKey("1", inNeeds(2), needs, agents)).toBeNull(); // a Jarvis row
        expect(dashKey("1", inAgents(0), needs, agents)).toBeNull(); // an agent's line
        expect(dashKey("1", null, needs, agents)).toBeNull();
    });

    it("other keys are not its own", () => {
        expect(dashKey("x", inNeeds(0), needs, agents)).toBeNull();
        expect(dashKey("Escape", inNeeds(0), needs, agents)).toBeNull();
        expect(dashKey("0", inNeeds(0), needs, agents)).toBeNull();
        expect(dashKey("F11", inNeeds(0), needs, agents)).toBeNull();
    });
});

describe("selectionAfter", () => {
    const n = (...keys: string[]): SidecarNeed[] => keys.map((k) => need(k));
    const t = (...ids: string[]): SidecarTile[] => ids.map((id) => tile(id));

    it("no selection stays none", () => {
        expect(selectionAfter(null, n("a", "b"), t("x"))).toBeNull();
    });

    it("follows the same need when the list changes around it", () => {
        const sel: DashSel = { area: "needs", index: 1, key: "b" };
        expect(selectionAfter(sel, n("z", "a", "b"), [])).toEqual({ area: "needs", index: 2, key: "b" });
        expect(selectionAfter(sel, n("b", "c"), [])).toEqual({ area: "needs", index: 0, key: "b" });
    });

    it("follows the same agent by id", () => {
        const sel: DashSel = { area: "agents", index: 0, key: "x" };
        expect(selectionAfter(sel, [], t("y", "x"))).toEqual({ area: "agents", index: 1, key: "x" });
        expect(selectionAfter(sel, n("a"), t("y", "x"))).toEqual({ area: "agents", index: 1, key: "x" });
    });

    it("a need that went: the row now at its index, clamped to the new list", () => {
        const sel: DashSel = { area: "needs", index: 1, key: "b" };
        expect(selectionAfter(sel, n("a", "c", "d"), [])).toEqual({ area: "needs", index: 1, key: "c" });
        expect(selectionAfter(sel, n("a"), [])).toEqual({ area: "needs", index: 0, key: "a" });
    });

    it("an agent that went: the line now at its index, clamped to the new list", () => {
        const sel: DashSel = { area: "agents", index: 1, key: "b" };
        expect(selectionAfter(sel, [], t("a", "c", "d"))).toEqual({ area: "agents", index: 1, key: "c" });
        expect(selectionAfter(sel, [], t("a"))).toEqual({ area: "agents", index: 0, key: "a" });
    });

    it("a selection with no key clamps by its index", () => {
        expect(selectionAfter({ area: "agents", index: 5 }, [], t("x", "y"))).toEqual({
            area: "agents",
            index: 1,
            key: "y",
        });
        expect(selectionAfter({ area: "needs", index: 1 }, n("a", "b"), [])).toEqual({
            area: "needs",
            index: 1,
            key: "b",
        });
    });

    it("an emptied list leaves no selection", () => {
        expect(selectionAfter({ area: "needs", index: 0, key: "a" }, [], t("x"))).toBeNull();
        expect(selectionAfter({ area: "agents", index: 0, key: "x" }, n("a"), [])).toBeNull();
    });
});

describe("runsShown", () => {
    const runs = (n: number, failed = 0) =>
        Array.from({ length: n }, (_, i) => run({ id: `r${i}`, failed: i < failed }));

    it("shows every run up to the cap with no summary", () => {
        expect(runsShown(undefined)).toEqual({ rows: [], more: null });
        const two = runsShown(runs(2));
        expect(two.rows.map((r) => r.id)).toEqual(["r0", "r1"]);
        expect(two.more).toBeNull();
        expect(runsShown(runs(3)).more).toBeNull();
    });

    it("past the cap shows three rows and counts the rest, the failed among them apart", () => {
        const four = runsShown(runs(4, 1));
        expect(four.rows.map((r) => r.id)).toEqual(["r0", "r1", "r2"]);
        expect(four.more).toEqual({ count: 1, failed: 0, working: 1 });
        // nine runs, four failed (failed first): three failed rows, and the summary holds the fourth
        expect(runsShown(runs(9, 4)).more).toEqual({ count: 6, failed: 1, working: 5 });
        expect(runsShown(runs(5), 1).more).toEqual({ count: 4, failed: 0, working: 4 });
    });
});

describe("runsLine", () => {
    it("one run reads its progress and age, or failed where the age would be", () => {
        expect(runsLine([run()], "1h 34m")).toBe("Run 7 of 9 · 1h 34m");
        expect(runsLine([run()], "")).toBe("Run 7 of 9");
        expect(runsLine([run({ failed: true })], "1h 34m")).toBe("Run 7 of 9 · failed");
    });

    it("several runs read their count, and how many failed", () => {
        expect(runsLine([run(), run({ id: "r2" })], "3m")).toBe("Runs 2");
        expect(runsLine([run({ failed: true }), run({ id: "r2" }), run({ id: "r3" })], "3m")).toBe("Runs 3 · 1 failed");
    });
});

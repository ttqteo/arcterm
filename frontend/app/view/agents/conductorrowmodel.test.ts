// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import type { BrainstormFile, Kickoff } from "./brainstormmodel";
import { conductorLines, conductorReloadKey, conductorRowView, type ConductorSession } from "./conductorrowmodel";

const IDLE: ConductorSession = { asking: false, acting: false };
const ASKING: ConductorSession = { asking: true, acting: false };
const ACTING: ConductorSession = { asking: false, acting: true };

// an initiative's summary: 3 of 10 chunks done, a conductor in `phase` (none: the initiative has no conductor)
function summary(
    phase: string | null,
    over: Partial<EffortSummary> = {},
    conductor: Partial<EffortConductorSummary> = {}
): EffortSummary {
    return {
        oref: "effort:e1",
        title: "Ship it",
        status: "active",
        done: 3,
        total: 10,
        updatedts: 1,
        ...(phase == null ? {} : { conductor: { phase, chunktotal: 10, baseline: 4, ...conductor } }),
        ...over,
    };
}

describe("conductorRowView", () => {
    describe("no summary", () => {
        it("follows the session, with no word, line or wash", () => {
            expect(conductorRowView(undefined, IDLE, false)).toStrictEqual({
                mark: { tone: "muted", pulse: false },
                tint: false,
            });
        });

        it("asking is a pulsing warning, acting a pulsing working mark, live a still working one", () => {
            expect(conductorRowView(undefined, ASKING, false).mark).toEqual({ tone: "warning", pulse: true });
            expect(conductorRowView(undefined, ACTING, false).mark).toEqual({ tone: "working", pulse: true });
            expect(conductorRowView(undefined, IDLE, true).mark).toEqual({ tone: "working", pulse: false });
        });

        it("asking and acting win over live", () => {
            expect(conductorRowView(undefined, ASKING, true).mark).toEqual({ tone: "warning", pulse: true });
            expect(conductorRowView(undefined, ACTING, true).mark).toEqual({ tone: "working", pulse: true });
        });

        it("a summary with no conductor reads as none", () => {
            expect(conductorRowView(summary(null), IDLE, false)).toStrictEqual(
                conductorRowView(undefined, IDLE, false)
            );
        });
    });

    describe("kickoff", () => {
        it("says kickoff, muted, and follows the session", () => {
            expect(conductorRowView(summary("kickoff"), IDLE, false)).toStrictEqual({
                mark: { tone: "muted", pulse: false },
                line: { text: "kickoff", tone: "muted", done: false },
                tint: false,
            });
            expect(conductorRowView(summary("kickoff"), ACTING, false).mark).toEqual({ tone: "working", pulse: true });
        });
    });

    describe("driving", () => {
        it("counts the chunks, with no detail when no chunk is active", () => {
            expect(conductorRowView(summary("driving"), IDLE, false)).toStrictEqual({
                mark: { tone: "muted", pulse: false },
                line: { text: "3/10 chunks", tone: "muted", done: false },
                tint: false,
            });
        });

        it("carries the active chunk as the detail, and leaves an empty one out", () => {
            expect(conductorRowView(summary("driving", { activechunk: "b2" }), IDLE, false).line).toStrictEqual({
                text: "3/10 chunks",
                tone: "muted",
                done: false,
                detail: "b2",
            });
            expect(conductorRowView(summary("driving", { activechunk: "" }), IDLE, false).line).toStrictEqual({
                text: "3/10 chunks",
                tone: "muted",
                done: false,
            });
        });

        it("follows the session: asking, acting, live, idle", () => {
            expect(conductorRowView(summary("driving"), ASKING, false).mark).toEqual({ tone: "warning", pulse: true });
            expect(conductorRowView(summary("driving"), ACTING, false).mark).toEqual({ tone: "working", pulse: true });
            expect(conductorRowView(summary("driving"), IDLE, true).mark).toEqual({ tone: "working", pulse: false });
            expect(conductorRowView(summary("driving"), IDLE, false).mark).toEqual({ tone: "muted", pulse: false });
        });

        it("has no word and no wash, asking or not", () => {
            for (const session of [IDLE, ASKING, ACTING]) {
                const view = conductorRowView(summary("driving"), session, false);
                expect(view.word).toBeUndefined();
                expect(view.tint).toBe(false);
            }
        });
    });

    describe("checkin", () => {
        it("is a still warning with the word, the wash and the plan's growth", () => {
            expect(conductorRowView(summary("checkin", {}, { baseline: 4, chunktotal: 9 }), IDLE, false)).toStrictEqual(
                {
                    mark: { tone: "warning", pulse: false },
                    word: "check-in",
                    line: { text: "plan grew from 4 to 9 chunks", tone: "warning", done: false },
                    tint: true,
                }
            );
        });

        it("leaves the word out while the conductor is asking, and keeps the wash and the still mark", () => {
            const view = conductorRowView(summary("checkin", {}, { baseline: 4, chunktotal: 9 }), ASKING, false);
            expect(view).toStrictEqual({
                mark: { tone: "warning", pulse: false },
                line: { text: "plan grew from 4 to 9 chunks", tone: "warning", done: false },
                tint: true,
            });
        });

        it("ignores acting and live: the mark stays a still warning", () => {
            const s = summary("checkin", {}, { baseline: 4, chunktotal: 9 });
            expect(conductorRowView(s, ACTING, true).mark).toEqual({ tone: "warning", pulse: false });
        });

        it("counts the conductor's baseline and chunktotal, not the summary's done and total", () => {
            const s = summary("checkin", { done: 1, total: 2 }, { baseline: 6, chunktotal: 13 });
            expect(conductorRowView(s, IDLE, false).line?.text).toBe("plan grew from 6 to 13 chunks");
        });
    });

    describe("paused and stopping", () => {
        it.each(["paused", "stopping"])("%s is a still muted mark with the count and no word", (phase) => {
            expect(conductorRowView(summary(phase, { activechunk: "c1" }), IDLE, false)).toStrictEqual({
                mark: { tone: "muted", pulse: false },
                line: { text: "3/10 chunks", tone: "muted", done: false, detail: "c1" },
                tint: false,
            });
        });

        it.each(["paused", "stopping"])("%s stays still whatever the session or the runs do", (phase) => {
            expect(conductorRowView(summary(phase), ACTING, true).mark).toEqual({ tone: "muted", pulse: false });
            expect(conductorRowView(summary(phase), ASKING, true).mark).toEqual({ tone: "muted", pulse: false });
        });

        it.each(["paused", "stopping"])("%s leaves the detail out with no active chunk", (phase) => {
            expect(conductorRowView(summary(phase), IDLE, false).line).toStrictEqual({
                text: "3/10 chunks",
                tone: "muted",
                done: false,
            });
        });
    });

    describe("finished", () => {
        it("on main is a still success with the count done and its check", () => {
            expect(
                conductorRowView(summary("finished", { done: 10, activechunk: "z9" }, { landing: "main" }), IDLE, false)
            ).toStrictEqual({
                mark: { tone: "success", pulse: false },
                line: { text: "10/10 chunks done", tone: "success", done: true },
                tint: false,
            });
        });

        it("on its branch, still to be merged, is muted with the plain count and no check", () => {
            const s = summary("finished", { done: 10 }, { landing: "branch", branch: "wave/x" });
            expect(conductorRowView(s, IDLE, false)).toStrictEqual({
                mark: { tone: "muted", pulse: false },
                line: { text: "10/10 chunks", tone: "muted", done: false },
                tint: false,
            });
        });

        it("on its branch and merged (the initiative done) is a success again", () => {
            const s = summary("finished", { done: 10, status: "done" }, { landing: "branch", branch: "wave/x" });
            const view = conductorRowView(s, IDLE, false);
            expect(view.mark).toEqual({ tone: "success", pulse: false });
            expect(view.line).toStrictEqual({ text: "10/10 chunks done", tone: "success", done: true });
        });

        it("on a branch the hand-off never opened is not waiting for a Merge", () => {
            const s = summary("finished", { done: 10 }, { landing: "branch" });
            expect(conductorRowView(s, IDLE, false).mark).toEqual({ tone: "success", pulse: false });
        });

        it("has no word, whatever the session does", () => {
            const s = summary("finished", {}, { landing: "main" });
            expect(conductorRowView(s, ASKING, true).word).toBeUndefined();
            expect(conductorRowView(s, ACTING, true).mark).toEqual({ tone: "success", pulse: false });
        });
    });

    describe("an unknown phase", () => {
        it("follows the session, with the plain count, no word and no wash", () => {
            expect(conductorRowView(summary("from-a-newer-server", { activechunk: "d4" }), IDLE, true)).toStrictEqual({
                mark: { tone: "working", pulse: false },
                line: { text: "3/10 chunks", tone: "muted", done: false },
                tint: false,
            });
            expect(conductorRowView(summary("from-a-newer-server"), ASKING, false).mark).toEqual({
                tone: "warning",
                pulse: true,
            });
        });
    });
});

const KICKOFF: Kickoff = { effort: "e1", done: "done", notdoing: "not", failedif: "fails", landing: "main" };

// a brainstorm file with nothing on it but what the row's lines read: a kickoff, and Arc's own handedOff flag
function brainstorm(over: Partial<BrainstormFile> = {}): BrainstormFile {
    return {
        v: 1,
        title: "Brainstorm",
        spec: "",
        question: null,
        working: null,
        parts: [],
        history: [],
        done: false,
        check: null,
        run: null,
        ...over,
    };
}

describe("conductorLines", () => {
    it("draws the count and no brainstorm line for a conductor with no brainstorm attached", () => {
        expect(conductorLines(null)).toStrictEqual({ brainstorm: false, count: true });
    });

    it("draws the brainstorm's line alone while a kickoff is still open", () => {
        expect(conductorLines(brainstorm({ kickoff: KICKOFF }))).toStrictEqual({ brainstorm: true, count: false });
        expect(conductorLines(brainstorm({ kickoff: KICKOFF, done: true }))).toStrictEqual({
            brainstorm: true,
            count: false,
        });
    });

    it("gives the row back to the count once the kickoff is handed off, the file still attached", () => {
        expect(conductorLines(brainstorm({ kickoff: KICKOFF, done: true, handedOff: true }))).toStrictEqual({
            brainstorm: false,
            count: true,
        });
    });

    it("draws both lines for any other brainstorm", () => {
        expect(conductorLines(brainstorm())).toStrictEqual({ brainstorm: true, count: true });
        expect(conductorLines(brainstorm({ run: "r1" }))).toStrictEqual({ brainstorm: true, count: true });
        // handedOff is a kickoff's: on a file with none it says nothing
        expect(conductorLines(brainstorm({ handedOff: true }))).toStrictEqual({ brainstorm: true, count: true });
    });
});

type RosterAgent = Pick<AgentVM, "id" | "conductor" | "effortId" | "state">;

const agent = (id: string, over: Partial<RosterAgent> = {}): RosterAgent => ({ id, state: "idle", ...over });
const conductorOf = (id: string, effortId: string, state: AgentVM["state"] = "idle"): RosterAgent =>
    agent(id, { conductor: true, effortId, state });

describe("conductorReloadKey", () => {
    it("is empty for an empty roster and for one with no conductor", () => {
        expect(conductorReloadKey([])).toBe("");
        expect(conductorReloadKey([agent("a"), agent("b", { effortId: "e1", state: "working" })])).toBe("");
    });

    it("is empty for a conductor flagged with no initiative", () => {
        expect(conductorReloadKey([agent("a", { conductor: true })])).toBe("");
        expect(conductorReloadKey([agent("a", { conductor: true, effortId: "" })])).toBe("");
        expect(conductorReloadKey([agent("a", { conductor: false, effortId: "e1" })])).toBe("");
    });

    it("names each conductor, its initiative and whether it works", () => {
        const key = conductorReloadKey([conductorOf("t1", "e1", "working"), conductorOf("t2", "e2")]);
        expect(key).not.toBe("");
        expect(key).toContain("t1");
        expect(key).toContain("e1");
        expect(key).toContain("t2");
        expect(key).toContain("e2");
    });

    it("stays the same when anything but a conductor changes", () => {
        const before = conductorReloadKey([conductorOf("t1", "e1"), agent("w1")]);
        expect(conductorReloadKey([conductorOf("t1", "e1"), agent("w1", { state: "working" })])).toBe(before);
        expect(conductorReloadKey([conductorOf("t1", "e1"), agent("w1", { state: "asking" })])).toBe(before);
        expect(conductorReloadKey([conductorOf("t1", "e1"), agent("w1"), agent("w2", { effortId: "e1" })])).toBe(
            before
        );
        expect(conductorReloadKey([agent("w0"), conductorOf("t1", "e1")])).toBe(before);
    });

    it("stays the same when the roster reorders its conductors", () => {
        const a = conductorOf("t1", "e1", "working");
        const b = conductorOf("t2", "e2");
        expect(conductorReloadKey([a, b])).toBe(conductorReloadKey([b, a]));
    });

    it("stays the same while a conductor moves between idle and asking (neither is a turn running)", () => {
        expect(conductorReloadKey([conductorOf("t1", "e1", "idle")])).toBe(
            conductorReloadKey([conductorOf("t1", "e1", "asking")])
        );
    });

    it("changes when a conductor starts or ends a turn", () => {
        const idle = conductorReloadKey([conductorOf("t1", "e1", "idle")]);
        const working = conductorReloadKey([conductorOf("t1", "e1", "working")]);
        expect(working).not.toBe(idle);
        expect(conductorReloadKey([conductorOf("t1", "e1", "working")])).toBe(working);
        expect(conductorReloadKey([conductorOf("t1", "e1", "asking")])).toBe(idle);
    });

    it("changes when a conductor joins or leaves", () => {
        const one = conductorReloadKey([conductorOf("t1", "e1")]);
        const two = conductorReloadKey([conductorOf("t1", "e1"), conductorOf("t2", "e2")]);
        expect(two).not.toBe(one);
        expect(conductorReloadKey([conductorOf("t2", "e2")])).not.toBe(two);
        expect(conductorReloadKey([agent("t1")])).toBe("");
    });

    it("changes when a conductor moves to another initiative", () => {
        expect(conductorReloadKey([conductorOf("t1", "e1")])).not.toBe(conductorReloadKey([conductorOf("t1", "e2")]));
    });
});

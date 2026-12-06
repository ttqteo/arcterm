// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    conductorBand,
    conductorWord,
    REPORT_FOLD_LINES,
    reportView,
    stopConfirm,
    type CardConductor,
} from "./conductorband";

const summary = (over: Partial<CardConductor> = {}): CardConductor => ({
    phase: "driving",
    landing: "main",
    tab: "tab-c",
    note: "",
    chunkTotal: 5,
    baseline: 4,
    ...over,
});
const working = { state: "working", activity: "Editing wshserver.go" } as const;

describe("conductorWord", () => {
    it("says each phase in the row's words, the ones that wait on the person in the asking tone", () => {
        expect(conductorWord("kickoff")).toEqual({ word: "kickoff", tone: "active" });
        expect(conductorWord("driving")).toEqual({ word: "auto", tone: "ok" });
        expect(conductorWord("paused")).toEqual({ word: "paused", tone: "asking" });
        expect(conductorWord("checkin")).toEqual({ word: "check-in", tone: "asking" });
        expect(conductorWord("stopping")).toEqual({ word: "stopping", tone: "muted" });
        expect(conductorWord("finished")).toEqual({ word: "done", tone: "ok" });
    });

    it("shows a phase it does not know as itself rather than as nothing", () => {
        expect(conductorWord("reviewing")).toEqual({ word: "reviewing", tone: "muted" });
    });
});

describe("conductorBand", () => {
    it("a driving conductor: what it does, where it lands, the check-in's count, and Pause", () => {
        const band = conductorBand({ tab: "tab-c" }, summary(), working);
        expect(band).toEqual({
            word: "auto",
            tone: "ok",
            doing: "Editing wshserver.go",
            lands: "Lands on main",
            threshold: "Check-in at 8 chunks (now 5)",
            control: [{ act: "pause", label: "Pause" }],
            report: "",
        });
    });

    it("a paused conductor offers Resume", () => {
        const band = conductorBand({ tab: "tab-c", pausedts: 5 }, summary({ phase: "paused" }), working);
        expect(band.word).toBe("paused");
        expect(band.control).toEqual([{ act: "resume", label: "Resume" }]);
        expect(band.threshold).toBe("Check-in at 8 chunks (now 5)");
    });

    it("a conductor at its check-in offers Keep going and Stop, and Stop asks first", () => {
        const band = conductorBand(
            { tab: "tab-c", checkin: true },
            summary({ phase: "checkin", chunkTotal: 8 }),
            working
        );
        expect(band.word).toBe("check-in");
        expect(band.threshold).toBe("Check-in at 8 chunks (now 8)");
        expect(band.control).toEqual([
            { act: "keep-going", label: "Keep going" },
            { act: "stop", label: "Stop", confirm: true },
        ]);
    });

    it("a conductor in its kickoff offers no control and has no check-in coming yet", () => {
        const band = conductorBand(
            { tab: "tab-c" },
            summary({ phase: "kickoff", landing: undefined, baseline: 0, chunkTotal: 3 }),
            working
        );
        expect(band.word).toBe("kickoff");
        expect(band.control).toEqual([]);
        expect(band.lands).toBe("");
        expect(band.threshold).toBe("");
    });

    it("a conductor winding up after Stop offers no control and no check-in", () => {
        const band = conductorBand({ tab: "tab-c", stopped: true }, summary({ phase: "stopping" }), working);
        expect(band.word).toBe("stopping");
        expect(band.control).toEqual([]);
        expect(band.threshold).toBe("");
    });

    it("a conductor finished on main offers Acknowledge and carries its report", () => {
        const band = conductorBand(
            { tab: "tab-c", finished: true, report: "  Done.\nAll chunks shipped.\n" },
            summary({ phase: "finished" }),
            null
        );
        expect(band.word).toBe("done");
        expect(band.control).toEqual([{ act: "ack", label: "Acknowledge" }]);
        expect(band.report).toBe("Done.\nAll chunks shipped.");
        expect(band.threshold).toBe("");
    });

    it("offers no second Acknowledge once the initiative is done or archived", () => {
        const finished = summary({ phase: "finished" });
        expect(conductorBand({ tab: "t", finished: true }, finished, null, "done").control).toEqual([]);
        expect(conductorBand({ tab: "t", finished: true }, finished, null, "archived").control).toEqual([]);
        expect(conductorBand({ tab: "t", finished: true }, finished, null, "active").control).toHaveLength(1);
    });

    it("a conductor finished on a branch offers none: its review item, with Merge, is the branch landing's", () => {
        const band = conductorBand(
            { tab: "t", finished: true },
            summary({ phase: "finished", landing: "branch" }),
            null
        );
        expect(band.lands).toBe("Lands on a branch");
        expect(band.control).toEqual([]);
    });

    it("carries no report before the conductor finished, whatever the record holds", () => {
        expect(conductorBand({ tab: "t", report: "stale" }, summary(), working).report).toBe("");
    });

    describe("what it is doing", () => {
        it("reads the agent's activity, else its state", () => {
            expect(conductorBand(undefined, summary(), working).doing).toBe("Editing wshserver.go");
            expect(conductorBand(undefined, summary(), { state: "idle", activity: undefined }).doing).toBe("idle");
            expect(conductorBand(undefined, summary(), { state: "asking", activity: "" }).doing).toBe("asking");
        });

        it("says not running when its tab is gone", () => {
            expect(conductorBand(undefined, summary(), null).doing).toBe("not running");
        });
    });

    it("counts the check-in against twice the baseline", () => {
        expect(conductorBand(undefined, summary({ baseline: 3, chunkTotal: 4 }), null).threshold).toBe(
            "Check-in at 6 chunks (now 4)"
        );
    });
});

describe("reportView", () => {
    const eight = Array.from({ length: 8 }, (_, i) => `line ${i + 1}`).join("\n");

    it("splits a long report into its first lines and the rest, which together are the whole report", () => {
        const { head, rest } = reportView(eight);
        expect(head.split("\n")).toHaveLength(REPORT_FOLD_LINES);
        expect(head).toBe("line 1\nline 2\nline 3");
        expect(rest).toBe("line 4\nline 5\nline 6\nline 7\nline 8");
        expect(head + "\n" + rest).toBe(eight);
    });

    it("has nothing to fold in a short report, and ignores trailing blank lines", () => {
        expect(reportView("one\ntwo\n\n\n")).toEqual({ head: "one\ntwo", rest: "" });
        expect(reportView("")).toEqual({ head: "", rest: "" });
        expect(reportView("a\nb\nc")).toEqual({ head: "a\nb\nc", rest: "" });
    });
});

describe("stopConfirm", () => {
    it("names the initiative and says what Stop does", () => {
        const c = stopConfirm("SIEM");
        expect(c.message).toBe(
            "Stop SIEM? The conductor starts nothing new, lets live work finish, and writes its report."
        );
        expect(c.confirmLabel).toBe("Stop");
    });
});

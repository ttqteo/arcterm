// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    conductorBand,
    conductorReviewing,
    conductorWord,
    mergeConfirm,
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

    // finished on its own branch and not merged yet: the Merge is the person's call
    it("says review, in the asking tone, for an initiative that waits to be merged", () => {
        expect(conductorWord("finished", true)).toEqual({ word: "review", tone: "asking" });
        expect(conductorWord("finished", false)).toEqual({ word: "done", tone: "ok" });
    });
});

describe("conductorReviewing", () => {
    const finished = summary({ phase: "finished", landing: "branch", branch: "wave/init-e1" });

    it("is finished, landing on a branch that is still recorded, with the initiative not done", () => {
        expect(conductorReviewing(finished, "active")).toBe(true);
        expect(conductorReviewing(finished, undefined)).toBe(true);
        // an archived initiative still waits for its Merge: only done clears it, as the server's conductor.Reviewing does
        expect(conductorReviewing(finished, "archived")).toBe(true);
    });

    it("is not once it is merged, nor before it finished, nor on main, nor with no branch recorded", () => {
        expect(conductorReviewing(finished, "done")).toBe(false);
        expect(conductorReviewing({ ...finished, phase: "driving" }, "active")).toBe(false);
        expect(conductorReviewing({ ...finished, landing: "main" }, "active")).toBe(false);
        expect(conductorReviewing({ ...finished, branch: undefined }, "active")).toBe(false);
        expect(conductorReviewing({ ...finished, branch: "" }, "active")).toBe(false);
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

    describe("an initiative that lands on its own branch", () => {
        const NOW = 1_800_000_000_000;
        const HOUR = 3_600_000;
        const onBranch = (over: Partial<CardConductor> = {}) =>
            summary({
                landing: "branch",
                branch: "wave/init-e1",
                baseBranch: "main",
                syncedTs: NOW - 2 * HOUR,
                ...over,
            });

        it("names the branch and when main was last merged into it", () => {
            const band = conductorBand({ tab: "t" }, onBranch(), working, "active", NOW);
            expect(band.lands).toBe("Lands on wave/init-e1, main merged in 2h ago");
        });

        it("says main is not merged in yet before the first sync, and keeps the plain line before the branch exists", () => {
            expect(conductorBand({ tab: "t" }, onBranch({ syncedTs: undefined }), working, "active", NOW).lands).toBe(
                "Lands on wave/init-e1, main not merged in yet"
            );
            expect(conductorBand({ tab: "t" }, onBranch({ syncedTs: 0 }), working, "active", NOW).lands).toBe(
                "Lands on wave/init-e1, main not merged in yet"
            );
            // the kickoff has answered branch, and the hand-off has not opened it
            expect(conductorBand({ tab: "t" }, onBranch({ branch: undefined }), working, "active", NOW).lands).toBe(
                "Lands on a branch"
            );
        });

        it("offers Merge once it finished, which asks first, with no hold line while none is set", () => {
            const band = conductorBand(
                { tab: "t", finished: true },
                onBranch({ phase: "finished" }),
                null,
                "active",
                NOW
            );
            expect(band.word).toBe("review");
            expect(band.tone).toBe("asking");
            expect(band.control).toEqual([{ act: "merge", label: "Merge", confirm: true }]);
            expect(band.hold).toBeUndefined();
        });

        it("shows the last Merge's hold under Merge", () => {
            const band = conductorBand(
                { tab: "t", finished: true },
                onBranch({ phase: "finished", mergeHold: "Verify failed on the merged result: go test ./pkg/x" }),
                null,
                "active",
                NOW
            );
            expect(band.control).toEqual([{ act: "merge", label: "Merge", confirm: true }]);
            expect(band.hold).toBe("Verify failed on the merged result: go test ./pkg/x");
        });

        it("offers nothing to merge while it is still driving, once it is merged, or when no branch is recorded", () => {
            expect(
                conductorBand({ tab: "t" }, onBranch({ mergeHold: "left over" }), working, "active", NOW)
            ).toMatchObject({
                control: [{ act: "pause", label: "Pause" }],
            });
            expect(
                conductorBand({ tab: "t" }, onBranch({ mergeHold: "left over" }), working, "active", NOW).hold
            ).toBeUndefined();
            const merged = conductorBand(
                { tab: "t", finished: true },
                onBranch({ phase: "finished" }),
                null,
                "done",
                NOW
            );
            expect(merged.control).toEqual([]);
            expect(merged.word).toBe("done");
            const noBranch = conductorBand(
                { tab: "t", finished: true },
                onBranch({ phase: "finished", branch: undefined }),
                null,
                "active",
                NOW
            );
            expect(noBranch.control).toEqual([]);
            expect(noBranch.word).toBe("done");
        });

        it("keeps main's Acknowledge for a conductor that lands on main", () => {
            const band = conductorBand(
                { tab: "t", finished: true },
                summary({ phase: "finished" }),
                null,
                "active",
                NOW
            );
            expect(band.control).toEqual([{ act: "ack", label: "Acknowledge" }]);
            expect(band.hold).toBeUndefined();
        });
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

describe("mergeConfirm", () => {
    it("names the initiative and the branch it lands in, and says Check and Verify run first", () => {
        const c = mergeConfirm("Nav rail", "main");
        expect(c.message).toBe("Merge Nav rail into main? Check and Verify run on the merged result first.");
        expect(c.confirmLabel).toBe("Merge");
    });

    it("names the project's checkout where the base branch is not known", () => {
        expect(mergeConfirm("Nav rail").message).toBe(
            "Merge Nav rail into the project's checkout? Check and Verify run on the merged result first."
        );
        expect(mergeConfirm("Nav rail", "").message).toBe(mergeConfirm("Nav rail").message);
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

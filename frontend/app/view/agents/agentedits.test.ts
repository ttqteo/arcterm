// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { editsApply, shellEditsNote, shellEditsOf, sinceStartLabel } from "./agentedits";

describe("editsApply", () => {
    it("is true for a claude agent, named or absent", () => {
        expect(editsApply(undefined)).toBe(true);
        expect(editsApply("")).toBe(true);
        expect(editsApply("claude")).toBe(true);
    });

    it("is false for every other runtime", () => {
        for (const runtime of ["pi", "codex", "agy", "opencode", "terminal"]) {
            expect(editsApply(runtime), runtime).toBe(false);
        }
    });
});

describe("shellEditsOf", () => {
    it("has nothing to say without a shell call, or in a checkout with no change", () => {
        expect(shellEditsOf(0, 5)).toBeUndefined();
        expect(shellEditsOf(0)).toBeUndefined();
        expect(shellEditsOf(97, 0)).toBeUndefined();
    });

    it("carries the calls, and the checkout's changed files when they were read", () => {
        expect(shellEditsOf(97, 37)).toEqual({ calls: 97, sinceStart: 37 });
        expect(shellEditsOf(14)).toEqual({ calls: 14 });
    });
});

describe("shellEditsNote", () => {
    it("says the agent's files cannot be told apart when it lists none of its own", () => {
        expect(shellEditsNote({ calls: 97, sinceStart: 37 })).toBe(
            "97 shell calls may have changed files. arcterm can't tell which are this agent's."
        );
        expect(shellEditsNote({ calls: 1, sinceStart: 2 })).toBe(
            "1 shell call may have changed files. arcterm can't tell which are this agent's."
        );
    });

    it("says the list may be short when it has files of its own", () => {
        expect(shellEditsNote({ calls: 14 })).toBe("14 shell calls may have changed files not shown");
        expect(shellEditsNote({ calls: 1 })).toBe("1 shell call may have changed files not shown");
    });
});

describe("sinceStartLabel", () => {
    it("counts the checkout's files", () => {
        expect(sinceStartLabel(37)).toBe("37 files changed since session start");
        expect(sinceStartLabel(1)).toBe("1 file changed since session start");
    });
});

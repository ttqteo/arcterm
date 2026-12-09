// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { englishOnlyFor, studyAppliesTo, studyToggleView } from "./studytoggle";

const state = (patch: Partial<StudyState> = {}): StudyState => ({
    englishonly: false,
    level: "Easy",
    levelsince: 0,
    offdays: 0,
    nudge: false,
    todaydone: 0,
    due: 0,
    words: 0,
    notesdir: "",
    ...patch,
});

describe("studyToggleView", () => {
    it("draws nothing until the state has been read", () => {
        expect(studyToggleView(null)).toBeNull();
    });

    it("off is the plain words English: off, with no level", () => {
        const v = studyToggleView(state());
        expect(v).toMatchObject({ on: false, text: "English: off", level: null });
    });

    it("on names every agent and carries the level beside it", () => {
        const v = studyToggleView(state({ englishonly: true, level: "Easy" }));
        expect(v).toMatchObject({ on: true, text: "English only · all agents", level: "Easy" });
    });

    it("on follows the level wavesrv holds", () => {
        expect(studyToggleView(state({ englishonly: true, level: "Hard" }))?.level).toBe("Hard");
    });

    it("on with no level named leaves the level out rather than guess one", () => {
        expect(studyToggleView(state({ englishonly: true, level: "" }))?.level).toBeNull();
    });

    it("a level kept while off is not shown", () => {
        expect(studyToggleView(state({ englishonly: false, level: "Medium" }))?.level).toBeNull();
    });

    it("the tip is a heading and its detail, and says what a click does", () => {
        const on = studyToggleView(state({ englishonly: true }))!;
        const off = studyToggleView(state())!;
        expect(on.title).toContain("\n\n");
        expect(off.title).toContain("\n\n");
        expect(on.title).toMatch(/turn it off/i);
        expect(off.title).toMatch(/turn it on/i);
        expect(off.title).toMatch(/next message/i);
    });
});

describe("studyAppliesTo", () => {
    it("a Claude agent the person chats with", () => {
        expect(studyAppliesTo({})).toBe(true);
        expect(studyAppliesTo({ agent: "claude" })).toBe(true);
        expect(studyAppliesTo({ agent: "claude", kind: "agent" })).toBe(true);
    });

    it("not another harness", () => {
        expect(studyAppliesTo({ agent: "codex" })).toBe(false);
        expect(studyAppliesTo({ agent: "pi" })).toBe(false);
    });

    it("not an agent a run started", () => {
        expect(studyAppliesTo({ agent: "claude", runId: "r1" })).toBe(false);
    });

    it("not a plain terminal or a Background agent", () => {
        expect(studyAppliesTo({ kind: "terminal" })).toBe(false);
        expect(studyAppliesTo({ agent: "claude", kind: "background" })).toBe(false);
    });
});

describe("englishOnlyFor", () => {
    it("is on when the toggle is on and the agent is eligible", () => {
        expect(englishOnlyFor({ agent: "claude" }, state({ englishonly: true }))).toBe(true);
    });

    it("is off while the toggle is off, or the state is not read", () => {
        expect(englishOnlyFor({ agent: "claude" }, state())).toBe(false);
        expect(englishOnlyFor({ agent: "claude" }, null)).toBe(false);
    });

    it("is off for an agent the mode does not reach, though the toggle is on", () => {
        expect(englishOnlyFor({ agent: "claude", runId: "r1" }, state({ englishonly: true }))).toBe(false);
        expect(englishOnlyFor({ agent: "codex" }, state({ englishonly: true }))).toBe(false);
    });
});

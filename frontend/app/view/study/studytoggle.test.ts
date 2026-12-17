// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    englishOffInText,
    englishOnlyFor,
    offProjectFor,
    studyAppliesTo,
    studyChipTitle,
    studyToggleView,
} from "./studytoggle";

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
        expect(v).toMatchObject({ on: true, text: "English", level: "Easy" });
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

    describe("English hours (decision 17)", () => {
        it("on inside the hours names when they end", () => {
            const v = studyToggleView(state({ englishonly: true, until: "18:00", hours: "mon-fri 09:00-18:00" }))!;
            expect(v).toMatchObject({ on: true, text: "English · until 18:00", level: "Easy" });
        });

        it("on inside the hours follows the end wavesrv names", () => {
            expect(studyToggleView(state({ englishonly: true, until: "17:30" }))?.text).toBe("English · until 17:30");
        });

        it("on inside the hours: the tip says when it ends and that a turn-off holds until the next working day", () => {
            const v = studyToggleView(state({ englishonly: true, until: "18:00" }))!;
            expect(v.title).toContain("\n\n");
            expect(v.title).toContain("18:00");
            expect(v.title).toMatch(/turn it off/i);
            expect(v.title).toMatch(/next working day/i);
        });

        it("on outside the hours is the label of today, with no end named", () => {
            const v = studyToggleView(state({ englishonly: true, hours: "mon-fri 09:00-18:00" }))!;
            expect(v).toMatchObject({ on: true, text: "English", level: "Easy" });
            expect(v.title).not.toContain("18:00");
            expect(v.title).toMatch(/turn it off/i);
        });

        it("an empty until is no end", () => {
            expect(studyToggleView(state({ englishonly: true, until: "" }))?.text).toBe("English");
        });

        it("off for today reads English: off for today, with no level", () => {
            const v = studyToggleView(state({ offtoday: true, hours: "mon-fri 09:00-18:00" }))!;
            expect(v).toMatchObject({ on: false, text: "English: off for today", level: null });
        });

        it("off for today: the tip says when it turns back on, and what a click does", () => {
            const v = studyToggleView(state({ offtoday: true, hours: "mon-fri 09:00-18:00" }))!;
            expect(v.title).toContain("\n\n");
            expect(v.title).toContain("09:00");
            expect(v.title).toMatch(/next working day/i);
            expect(v.title).toMatch(/turn it on/i);
            expect(v.title).toMatch(/next message/i);
        });

        it("off for today follows the start of the hours wavesrv names", () => {
            const v = studyToggleView(state({ offtoday: true, hours: "mon-sat 08:30-17:30" }))!;
            expect(v.title).toContain("08:30");
            expect(v.title).not.toContain("17:30");
        });

        it("off for today with no readable hours still says it turns back on, without a time", () => {
            for (const hours of [undefined, "", "off", "nonsense"]) {
                const v = studyToggleView(state({ offtoday: true, hours }))!;
                expect(v.text).toBe("English: off for today");
                expect(v.title).toMatch(/turns back on/i);
                expect(v.title).not.toMatch(/\d:\d\d/);
            }
        });

        it("plain off keeps the label of today", () => {
            const v = studyToggleView(state({ hours: "mon-fri 09:00-18:00" }))!;
            expect(v).toMatchObject({ on: false, text: "English: off", level: null });
            expect(v.title).toMatch(/turn it on/i);
            expect(v.title).not.toMatch(/for today/i);
        });

        it("offtoday false is plain off", () => {
            expect(studyToggleView(state({ offtoday: false }))?.text).toBe("English: off");
        });

        it("on wins over a stale offtoday, and off over a stale until", () => {
            expect(studyToggleView(state({ englishonly: true, offtoday: true }))?.text).toBe("English");
            expect(studyToggleView(state({ englishonly: false, until: "18:00" }))?.text).toBe("English: off");
        });
    });
});

describe("studyAppliesTo", () => {
    it("a Claude agent the person chats with", () => {
        expect(studyAppliesTo({})).toBe(true);
        expect(studyAppliesTo({ agent: "claude" })).toBe(true);
        expect(studyAppliesTo({ agent: "claude", kind: "agent" })).toBe(true);
        expect(studyAppliesTo({ agent: "claude", blockId: "b-1", study: true })).toBe(true);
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

    it("is on for the study agent whatever the toggle says, and before the state is read", () => {
        const tutor = { agent: "claude", blockId: "b-1", study: true };
        expect(englishOnlyFor(tutor, state())).toBe(true);
        expect(englishOnlyFor(tutor, state({ englishonly: true }))).toBe(true);
        expect(englishOnlyFor(tutor, null)).toBe(true);
    });

    it("leaves an agent with the study flag false, or none, on the toggle", () => {
        expect(englishOnlyFor({ agent: "claude", study: false }, state())).toBe(false);
        expect(englishOnlyFor({ agent: "claude", blockId: "b-1" }, state())).toBe(false);
    });

    it("is still off for a study mark on an agent the mode does not reach", () => {
        expect(englishOnlyFor({ agent: "codex", study: true }, state())).toBe(false);
        expect(englishOnlyFor({ agent: "claude", runId: "r1", study: true }, state())).toBe(false);
    });
});

describe("studyToggleView of the study agent", () => {
    const tutor = { study: true };

    it("is a fixed pill that reads English · tutor, whatever the toggle says", () => {
        for (const s of [
            state(),
            state({ englishonly: true }),
            state({ offtoday: true, hours: "mon-fri 09:00-18:00" }),
        ]) {
            const v = studyToggleView(s, tutor);
            expect(v).toMatchObject({ on: true, fixed: true, text: "English · tutor" });
        }
    });

    it("is drawn before the state is read, since it does not depend on it", () => {
        expect(studyToggleView(null, tutor)).toMatchObject({
            on: true,
            fixed: true,
            text: "English · tutor",
            level: null,
        });
    });

    it("carries the level wavesrv holds, as the on pill does, and none when it names none", () => {
        expect(studyToggleView(state({ level: "Hard" }), tutor)?.level).toBe("Hard");
        expect(studyToggleView(state({ level: "" }), tutor)?.level).toBeNull();
    });

    it("the tip says it is always on for this agent, and that the switch is not what decides", () => {
        const v = studyToggleView(state(), tutor)!;
        expect(v.title).toContain("\n\n");
        expect(v.title).toMatch(/always on/i);
        expect(v.title).toMatch(/this agent/i);
        expect(v.title).not.toMatch(/click to turn/i);
    });

    it("leaves the toggle's own view alone for any other agent", () => {
        expect(studyToggleView(state())).toMatchObject({ on: false, text: "English: off" });
        expect(studyToggleView(state(), { study: false })).toMatchObject({ on: false, text: "English: off" });
        expect(studyToggleView(state(), {})?.fixed).toBeUndefined();
        expect(studyToggleView(state({ englishonly: true }))?.fixed).toBeUndefined();
    });
});

describe("a project English only leaves out", () => {
    const off = ["mit-thesis"];

    it("finds the project in any folder of the agent's path, or in its roster name, case ignored", () => {
        expect(offProjectFor({ cwd: "D:\\work\\mit\\MIT-thesis\\paper" }, off)).toBe("mit-thesis");
        expect(offProjectFor({ cwd: "/Users/q/mit-thesis" }, off)).toBe("mit-thesis");
        expect(offProjectFor({ project: "mit-thesis" }, off)).toBe("mit-thesis");
    });

    it("leaves every other agent in", () => {
        expect(offProjectFor({ cwd: "D:\\work\\mit\\mit-thesis-old", project: "arcterm" }, off)).toBeNull();
        expect(offProjectFor({ project: "mit-thesis" }, undefined)).toBeNull();
        expect(offProjectFor({ project: "mit-thesis" }, [])).toBeNull();
    });

    it("turns the placeholder's English off only for the agent in it", () => {
        const on = state({ englishonly: true, offprojects: off });
        expect(englishOnlyFor({ agent: "claude", project: "mit-thesis" }, on)).toBe(false);
        expect(englishOnlyFor({ agent: "claude", project: "arcterm" }, on)).toBe(true);
    });

    it("draws the chip off, naming the project, and a click puts the project back", () => {
        const view = studyToggleView(state({ englishonly: true }), undefined, "mit-thesis");
        expect(view).toMatchObject({
            on: false,
            text: englishOffInText("mit-thesis"),
            level: null,
            project: "mit-thesis",
        });
        expect(view?.title).toMatch(/^English only is off in mit-thesis\n\n/);
    });

    it("says nothing of the project while the toggle is off for everyone", () => {
        expect(studyToggleView(state(), undefined, "mit-thesis")).toMatchObject({ on: false, text: "English: off" });
        expect(studyToggleView(state(), undefined, "mit-thesis")?.project).toBeUndefined();
    });

    it("leaves the study agent in English mode, with its fixed pill, even in a project left out", () => {
        const on = state({ englishonly: true, offprojects: off });
        expect(englishOnlyFor({ agent: "claude", project: "mit-thesis", study: true }, on)).toBe(true);
        expect(studyToggleView(on, { study: true }, "mit-thesis")).toMatchObject({
            on: true,
            fixed: true,
            text: "English · tutor",
        });
    });
});

describe("studyChipTitle", () => {
    it("names the level in the tip's heading, since the ENG badge no longer draws it", () => {
        expect(
            studyChipTitle({ title: "English only is on for every agent\n\nReplies in English.", level: "Easy" })
        ).toBe("English only is on for every agent · level Easy\n\nReplies in English.");
    });

    it("leaves a tip with no level as it is, and names the level after a one-line tip", () => {
        expect(studyChipTitle({ title: "English only is off\n\nTurn it on.", level: null })).toBe(
            "English only is off\n\nTurn it on."
        );
        expect(studyChipTitle({ title: "English tutor", level: "Hard" })).toBe("English tutor · level Hard");
    });
});

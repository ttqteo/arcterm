// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    answeredCount,
    cefrIndex,
    draftOf,
    errorLine,
    firstOpenStep,
    MAX_PLAYS,
    monthLabel,
    playsLeft,
    playsLine,
    resultRows,
    reviewRows,
    rubricRows,
    saveDataOf,
    stepAfter,
    submitCheck,
    suggestLine,
    suggestStage,
    testChart,
    testPhase,
    wordCount,
    WRITING_AIM,
    writingLine,
} from "./studytest";
import type { ChartBox } from "./studywords";

const question = (picked = -1): StudyTestQuestion => ({
    question: "Q?",
    choices: ["a", "b", "c", "d"],
    answer: -1,
    picked,
});

function paper(patch: Partial<StudyTest> = {}): StudyTest {
    return {
        month: "2026-12",
        state: "in-progress",
        started: 1,
        writingprompt: "Write an email to your team.",
        writing: "",
        reading: { text: "A text.", questions: [0, 1, 2, 3, 4].map(() => question()) },
        listening: { text: "A passage.", questions: [0, 1, 2].map(() => question()) },
        ...patch,
    };
}

function result(patch: Partial<StudyTestResult> = {}): StudyTestResult {
    return {
        month: "2026-12",
        writing: "B2",
        reading: "B1",
        listening: "B2",
        overall: "B2",
        readingright: 3,
        readingtotal: 5,
        listeningright: 2,
        listeningtotal: 3,
        submitted: 1,
        ...patch,
    };
}

describe("cefrIndex", () => {
    it("maps the four levels to 0-3 and anything else to null", () => {
        expect(["A2", "B1", "B2", "C1"].map(cefrIndex)).toEqual([0, 1, 2, 3]);
        expect(cefrIndex("A1")).toBeNull();
        expect(cefrIndex("")).toBeNull();
        expect(cefrIndex(undefined)).toBeNull();
    });
});

describe("draftOf and saveDataOf", () => {
    it("takes the writing and the picks of the test, -1 for a question not answered", () => {
        const t = paper({ writing: "Hi team." });
        t.reading!.questions[1].picked = 2;
        t.listening!.questions[0].picked = 3;
        expect(draftOf(t)).toEqual({ writing: "Hi team.", reading: [-1, 2, -1, -1, -1], listening: [3, -1, -1] });
    });

    it("reads a missing part or pick as no questions and not answered", () => {
        const t = paper({ writing: undefined, reading: undefined });
        (t.listening!.questions[0] as { picked?: number }).picked = undefined;
        expect(draftOf(t)).toEqual({ writing: "", reading: [], listening: [-1, -1, -1] });
    });

    it("sends a copy, not the draft's own lists", () => {
        const d = draftOf(paper());
        const data = saveDataOf(d);
        expect(data).toEqual(d);
        expect(data.reading).not.toBe(d.reading);
    });
});

describe("wordCount and writingLine", () => {
    it("counts the words, whatever the spaces and lines between them", () => {
        expect(wordCount("")).toBe(0);
        expect(wordCount("   \n ")).toBe(0);
        expect(wordCount("one")).toBe(1);
        expect(wordCount("  Hi team,\n\nthe build   is red. ")).toBe(6);
    });

    it("says the aim softly: a count never blocks and never turns red", () => {
        expect(WRITING_AIM).toBe(120);
        expect(writingLine(0)).toBe("About 120 words");
        expect(writingLine(1)).toBe("1 word · about 120");
        expect(writingLine(34)).toBe("34 words · about 120");
        expect(writingLine(150)).toBe("150 words · about 120");
    });
});

describe("firstOpenStep and stepAfter", () => {
    it("lands on the first part that has nothing yet, review when all is answered", () => {
        expect(firstOpenStep(paper())).toBe("writing");
        expect(firstOpenStep(paper({ writing: "Hi" }))).toBe("reading");
        const t = paper({ writing: "Hi" });
        t.reading!.questions.forEach((q) => (q.picked = 0));
        expect(firstOpenStep(t)).toBe("listening");
        t.listening!.questions.forEach((q) => (q.picked = 1));
        expect(firstOpenStep(t)).toBe("review");
    });

    it("goes step by step and stops at both ends", () => {
        expect(stepAfter("writing", 1)).toBe("reading");
        expect(stepAfter("reading", 1)).toBe("listening");
        expect(stepAfter("listening", 1)).toBe("review");
        expect(stepAfter("review", 1)).toBe("review");
        expect(stepAfter("review", -1)).toBe("listening");
        expect(stepAfter("writing", -1)).toBe("writing");
    });
});

describe("testPhase", () => {
    const idle = { busy: null, step: null } as const;

    it("is none until a test is started, even with a state the page does not know", () => {
        expect(testPhase(null, idle)).toBe("none");
        expect(testPhase({ month: "2026-12" }, idle)).toBe("none");
        expect(testPhase({ month: "2026-12", state: "weird" }, idle)).toBe("none");
    });

    it("follows the step the person is on, or the first open one on a resume", () => {
        expect(testPhase(paper(), idle)).toBe("writing");
        expect(testPhase(paper(), { busy: null, step: "listening" })).toBe("listening");
        expect(testPhase(paper(), { busy: null, step: "review" })).toBe("review");
    });

    it("says starting and grading while a call is out, over anything else", () => {
        expect(testPhase(null, { busy: "starting", step: null })).toBe("starting");
        expect(testPhase(paper(), { busy: "grading", step: "review" })).toBe("grading");
    });

    it("is done only for a done test that has its result", () => {
        const done = paper({ state: "done", result: result() });
        expect(testPhase(done, { busy: null, step: "review" })).toBe("done");
        expect(testPhase(paper({ state: "done" }), idle)).toBe("none");
    });
});

describe("answeredCount, reviewRows and submitCheck", () => {
    it("counts the picks that name a choice", () => {
        expect(answeredCount([-1, 0, 3, -1])).toBe(2);
        expect(answeredCount([])).toBe(0);
    });

    it("lists the three parts with what is done in each", () => {
        const t = paper();
        const d = draftOf(t);
        d.writing = "Hi team, the build is red";
        d.reading = [0, 1, -1, 2, 0];
        expect(reviewRows(t, d)).toEqual([
            { step: "writing", label: "Writing", summary: "6 words", done: true },
            { step: "reading", label: "Reading", summary: "4 of 5 answered", done: false },
            { step: "listening", label: "Listening", summary: "0 of 3 answered", done: false },
        ]);
        expect(reviewRows(t, draftOf(t))[0]).toEqual({
            step: "writing",
            label: "Writing",
            summary: "Not written yet",
            done: false,
        });
    });

    it("allows Submit when the writing has words and every question has a pick", () => {
        const t = paper();
        const d = { writing: "Hi", reading: [0, 0, 0, 0, 0], listening: [1, 1, 1] };
        expect(submitCheck(t, d)).toEqual({ ok: true, reason: null });
    });

    it("says what is left when it does not", () => {
        const t = paper();
        expect(submitCheck(t, draftOf(t))).toEqual({
            ok: false,
            reason: "Still to do: the writing, 5 reading questions, 3 listening questions.",
        });
        const d = { writing: "   ", reading: [0, 0, 0, 0, -1], listening: [1, 1, 1] };
        expect(submitCheck(t, d).reason).toBe("Still to do: the writing, 1 reading question.");
    });

    it("counts a pick the part has no question for as not answered", () => {
        const t = paper();
        const d = { writing: "Hi", reading: [0, 0, 0, 0], listening: [1, 1, 1] };
        expect(submitCheck(t, d).ok).toBe(false);
    });
});

describe("plays", () => {
    it("allows two, then none", () => {
        expect(MAX_PLAYS).toBe(2);
        expect([0, 1, 2, 3].map(playsLeft)).toEqual([2, 1, 0, 0]);
    });

    it("says how many are left", () => {
        expect(playsLine(0)).toBe("You can play it 2 times.");
        expect(playsLine(1)).toBe("1 play left.");
        expect(playsLine(2)).toBe("No plays left. Answer from what you heard.");
    });
});

describe("monthLabel", () => {
    it("writes a month as its name and year", () => {
        expect(monthLabel("2026-12")).toBe("Dec 2026");
        expect(monthLabel("2027-01")).toBe("Jan 2027");
        expect(monthLabel("junk")).toBe("junk");
    });
});

describe("resultRows", () => {
    it("lists the overall and the three skills, the scored parts with how many were right", () => {
        expect(resultRows(result({ overall: "B1" }))).toEqual([
            { key: "overall", label: "Overall", level: "B1", sub: "" },
            { key: "writing", label: "Writing", level: "B2", sub: "" },
            { key: "reading", label: "Reading", level: "B1", sub: "3 of 5 right" },
            { key: "listening", label: "Listening", level: "B2", sub: "2 of 3 right" },
        ]);
    });
});

describe("rubricRows", () => {
    it("puts grammar, words and clarity on the three bare lines, in the order wavesrv sends them", () => {
        const r = result({ rubric: ["Slips in tenses.", "Common words.", "Clear email."] });
        expect(rubricRows(r)).toEqual([
            { label: "Grammar", text: "Slips in tenses." },
            { label: "Words", text: "Common words." },
            { label: "Clarity", text: "Clear email." },
        ]);
    });

    it("has nothing for no lines, and a line past the three keeps its text with no label", () => {
        expect(rubricRows(result())).toEqual([]);
        expect(rubricRows(result({ rubric: ["a", "b", "c", "d"] }))[3]).toEqual({ label: "", text: "d" });
    });
});

describe("errorLine", () => {
    it("drops the package prefix of an error from wavesrv and keeps the rest", () => {
        expect(errorLine("study: this month's test is done; the next one is next month")).toBe(
            "this month's test is done; the next one is next month"
        );
        expect(errorLine("study: writing the test: the model did not answer")).toBe(
            "writing the test: the model did not answer"
        );
        expect(errorLine("the model did not answer")).toBe("the model did not answer");
    });
});

describe("suggestStage and suggestLine", () => {
    it("asks only for a result with a suggestion, until it is answered", () => {
        expect(suggestStage(result(), "Easy", false)).toBe("none");
        const r = result({ level: "Easy", suggest: "Hard" });
        expect(suggestStage(r, "Easy", false)).toBe("ask");
        expect(suggestStage(r, "Hard", false)).toBe("changed");
        expect(suggestStage(r, "Easy", true)).toBe("kept");
    });

    it("says it when the result is above the level, and when it is below", () => {
        expect(suggestLine(result({ overall: "B2", level: "Easy", suggest: "Hard" }))).toBe(
            "Your overall result, B2, is above your level, Easy. Hard may fit you better."
        );
        expect(suggestLine(result({ overall: "A2", level: "Hard", suggest: "Easy" }))).toBe(
            "Your overall result, A2, is below your level, Hard. Easy may fit you better."
        );
    });
});

describe("testChart", () => {
    const box: ChartBox = { width: 520, height: 150, left: 32, right: 8, top: 20, bottom: 40 };

    it("draws one line per skill, a month on each x, A2 at the floor and C1 at the top", () => {
        const c = testChart(
            [
                result({ month: "2026-11", writing: "A2", reading: "B1", listening: "B2" }),
                result({ month: "2026-12", writing: "C1", reading: "B1", listening: "B2" }),
            ],
            box
        );
        expect(c.months).toEqual(["2026-11", "2026-12"]);
        expect(c.series.map((s) => s.key)).toEqual(["writing", "reading", "listening"]);
        expect(c.rows.map((r) => r.level)).toEqual(["C1", "B2", "B1", "A2"]);
        expect(c.rows[0].y).toBe(c.top);
        expect(c.rows[3].y).toBe(c.floor);
        const w = c.series[0];
        expect(w.points.map((p) => p.level)).toEqual(["A2", "C1"]);
        expect(w.points[0].y).toBe(c.floor);
        expect(w.points[1].y).toBe(c.top);
        expect(w.points[0].x).toBe(box.left);
        expect(w.points[1].x).toBe(box.width - box.right);
        expect(w.path).toBe(`${w.points[0].x},${w.points[0].y} ${w.points[1].x},${w.points[1].y}`);
    });

    it("puts a lone month at the right edge, where the line would end", () => {
        const c = testChart([result()], box);
        expect(c.series[0].points).toHaveLength(1);
        expect(c.series[0].points[0].x).toBe(box.width - box.right);
    });

    it("sorts the months and passes over a level it does not know", () => {
        const c = testChart([result({ month: "2026-12" }), result({ month: "2026-10", reading: "??" })], box);
        expect(c.months).toEqual(["2026-10", "2026-12"]);
        expect(c.series[1].points.map((p) => p.month)).toEqual(["2026-12"]);
        expect(c.series[0].points.map((p) => p.month)).toEqual(["2026-10", "2026-12"]);
    });

    it("keeps each month's overall for the tooltip and the table", () => {
        const c = testChart([result({ overall: "B1" })], box);
        expect(c.overall).toEqual(["B1"]);
    });

    it("has nothing to draw without a result", () => {
        const c = testChart([], box);
        expect(c.months).toEqual([]);
        expect(c.series.every((s) => s.points.length === 0)).toBe(true);
    });
});

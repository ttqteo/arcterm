// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The monthly test (docs/superpowers/specs/2026-12-10-study-five-features-design.md, decision 4) as plain functions of what
// wavesrv sent: which page the Test tab is on, what is left before Submit, how many plays of the listening passage remain,
// what the result says about the person's level and the scales of the Overview's chart of results. Pure: no React, no Wave
// runtime. What the test is, how it is scored and which level it suggests is pkg/study/monthtest.go's; this only words it.

import { STUDY_LEVELS } from "./studystore";
import { lineSeries, type ChartBox, type ChartPoint } from "./studywords";

/** The levels the test grades to, lowest first. A2 is Easy, B1 Medium, B2 Hard and C1 Native (the spec's mapping). */
export const CEFR_LEVELS = ["A2", "B1", "B2", "C1"] as const;

/** About how many words the writing part asks for: a soft aim, shown and never enforced. */
export const WRITING_AIM = 120;

/** How many times the listening passage may be played. */
export const MAX_PLAYS = 2;

/** The parts of the test in the order the person goes through them, then the page that hands it in. */
export const TEST_STEPS = ["writing", "reading", "listening", "review"] as const;
export type TestStep = (typeof TEST_STEPS)[number];

/** What the tab shows: no test yet, a call to wavesrv in flight, a step, or the result. */
export type TestPhase = "none" | "starting" | TestStep | "grading" | "done";

/** The call to wavesrv in flight, or null. */
export type TestBusy = "starting" | "grading" | null;

/** 0 for A2 up to 3 for C1; null for anything else. */
export function cefrIndex(level: string | null | undefined): number | null {
    const i = CEFR_LEVELS.indexOf(level as (typeof CEFR_LEVELS)[number]);
    return i < 0 ? null : i;
}

// ---- the answers ----

/** What the person has written and picked, kept while they work: wavesrv has what was last saved. A pick is the index of a
 *  choice, -1 when the question is not answered. */
export interface TestDraft {
    writing: string;
    reading: number[];
    listening: number[];
}

const picks = (part: StudyTestPart | undefined): number[] =>
    (part?.questions ?? []).map((q) => (typeof q.picked === "number" && q.picked >= 0 ? q.picked : -1));

/** The draft a test in progress starts from: what wavesrv saved. */
export function draftOf(test: StudyTest): TestDraft {
    return { writing: test.writing ?? "", reading: picks(test.reading), listening: picks(test.listening) };
}

/** The draft as StudyTestSave and StudyTestSubmit take it. */
export function saveDataOf(draft: TestDraft): CommandStudyTestSaveData {
    return { writing: draft.writing, reading: [...draft.reading], listening: [...draft.listening] };
}

/** How many of the first `total` picks name a choice (all of them when `total` is left out). */
export function answeredCount(list: number[], total: number = list.length): number {
    return list.slice(0, total).filter((p) => p >= 0).length;
}

const questionsOf = (part: StudyTestPart | undefined): number => part?.questions.length ?? 0;

// ---- the writing ----

export function wordCount(text: string): number {
    const t = text.trim();
    return t === "" ? 0 : t.split(/\s+/).length;
}

/** The line under the writing box: the count against the aim. Soft: it never blocks and never turns red. */
export function writingLine(words: number): string {
    return words === 0
        ? `About ${WRITING_AIM} words`
        : `${words} ${words === 1 ? "word" : "words"} · about ${WRITING_AIM}`;
}

// ---- the steps ----

/** The step a test lands on when it opens: the first part with nothing in it, or the review when every part has something. */
export function firstOpenStep(test: StudyTest): TestStep {
    const draft = draftOf(test);
    if (wordCount(draft.writing) === 0) {
        return "writing";
    }
    if (answeredCount(draft.reading, questionsOf(test.reading)) < questionsOf(test.reading)) {
        return "reading";
    }
    if (answeredCount(draft.listening, questionsOf(test.listening)) < questionsOf(test.listening)) {
        return "listening";
    }
    return "review";
}

/** The step before (-1) or after (1), held at the ends. */
export function stepAfter(step: TestStep, dir: 1 | -1): TestStep {
    const i = TEST_STEPS.indexOf(step) + dir;
    return TEST_STEPS[Math.min(Math.max(i, 0), TEST_STEPS.length - 1)];
}

/** What the tab shows. A call in flight wins over everything; a test in progress is on the step the person chose, or on the
 *  first open one when none was chosen yet (a resume); a state the page does not know reads as no test. */
export function testPhase(test: StudyTest | null, ui: { busy: TestBusy; step: TestStep | null }): TestPhase {
    if (ui.busy != null) {
        return ui.busy;
    }
    if (test == null) {
        return "none";
    }
    if (test.state === "done") {
        return test.result != null ? "done" : "none";
    }
    if (test.state === "in-progress") {
        return ui.step ?? firstOpenStep(test);
    }
    return "none";
}

export interface ReviewRow {
    step: Exclude<TestStep, "review">;
    label: string;
    summary: string;
    done: boolean;
}

/** The review page's three lines: each part with what is in it and whether it is finished. */
export function reviewRows(test: StudyTest, draft: TestDraft): ReviewRow[] {
    const words = wordCount(draft.writing);
    const part = (step: "reading" | "listening", label: string): ReviewRow => {
        const total = questionsOf(test[step]);
        const answered = answeredCount(draft[step], total);
        return { step, label, summary: `${answered} of ${total} answered`, done: answered === total };
    };
    return [
        {
            step: "writing",
            label: "Writing",
            summary: words === 0 ? "Not written yet" : `${words} ${words === 1 ? "word" : "words"}`,
            done: words > 0,
        },
        part("reading", "Reading"),
        part("listening", "Listening"),
    ];
}

const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** Whether Submit may go: the writing has words and every question has a pick. When it may not, the line says what is left. */
export function submitCheck(test: StudyTest, draft: TestDraft): { ok: boolean; reason: string | null } {
    const left: string[] = [];
    if (wordCount(draft.writing) === 0) {
        left.push("the writing");
    }
    for (const step of ["reading", "listening"] as const) {
        const total = questionsOf(test[step]);
        const n = total - answeredCount(draft[step], total);
        if (n > 0) {
            left.push(count(n, `${step} question`));
        }
    }
    return left.length === 0 ? { ok: true, reason: null } : { ok: false, reason: `Still to do: ${left.join(", ")}.` };
}

// ---- the listening passage ----

/** Plays left after `played` of them. */
export function playsLeft(played: number): number {
    return Math.max(0, MAX_PLAYS - played);
}

export function playsLine(played: number): string {
    const left = playsLeft(played);
    if (left === 0) {
        return "No plays left. Answer from what you heard.";
    }
    return left === MAX_PLAYS
        ? `You can play it ${MAX_PLAYS} times.`
        : `${left} ${left === 1 ? "play" : "plays"} left.`;
}

// ---- the result ----

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `2026-12` as `Dec 2026`. */
export function monthLabel(month: string): string {
    const m = /^(\d{4})-(\d{2})$/.exec(month);
    const name = m == null ? undefined : MONTHS[Number(m[2]) - 1];
    return m == null || name == null ? month : `${name} ${m[1]}`;
}

export interface ResultRow {
    key: "overall" | "writing" | "reading" | "listening";
    label: string;
    level: string;
    /** the score of a part answered by choices; the writing and the overall have none */
    sub: string;
}

/** The result's four levels, the overall first. */
export function resultRows(r: StudyTestResult): ResultRow[] {
    return [
        { key: "overall", label: "Overall", level: r.overall, sub: "" },
        { key: "writing", label: "Writing", level: r.writing, sub: "" },
        { key: "reading", label: "Reading", level: r.reading, sub: `${r.readingright} of ${r.readingtotal} right` },
        {
            key: "listening",
            label: "Listening",
            level: r.listening,
            sub: `${r.listeningright} of ${r.listeningtotal} right`,
        },
    ];
}

/** What the grader judged in the writing, in the order wavesrv sends the three rubric lines. The lines come bare: the
 *  labels are the page's. */
export const RUBRIC_LABELS = ["Grammar", "Words", "Clarity"] as const;

/** The rubric lines with their labels; a line past the three has none. */
export function rubricRows(r: StudyTestResult): { label: string; text: string }[] {
    return (r.rubric ?? []).map((text, i) => ({ label: RUBRIC_LABELS[i] ?? "", text }));
}

/** An error from wavesrv as a line to show: its `study: ` prefix names the package, which says nothing to the person. */
export function errorLine(message: string): string {
    return message.replace(/^study:\s*/, "");
}

/** Where the level suggestion stands: none to make, to ask about, kept by the person or already taken. The test never moves
 *  the level itself (the Monday rule is the only one that does), so a suggestion is answered by the person. */
export type SuggestStage = "none" | "ask" | "kept" | "changed";

export function suggestStage(r: StudyTestResult, currentLevel: string | null | undefined, kept: boolean): SuggestStage {
    if (!r.suggest) {
        return "none";
    }
    if (currentLevel === r.suggest) {
        return "changed";
    }
    return kept ? "kept" : "ask";
}

/** The line that makes the suggestion, naming which way the result and the level differ. */
export function suggestLine(r: StudyTestResult): string {
    const level = r.level ?? "";
    const at = STUDY_LEVELS.indexOf(level as (typeof STUDY_LEVELS)[number]);
    const result = cefrIndex(r.overall);
    if (result == null || at < 0) {
        return `Your overall result is ${r.overall}. ${r.suggest} may fit you better.`;
    }
    return `Your overall result, ${r.overall}, is ${result > at ? "above" : "below"} your level, ${level}. ${r.suggest} may fit you better.`;
}

// ---- the Overview's chart of results ----

export type TestSkill = "writing" | "reading" | "listening";

/** The skills the chart draws, one line each. The overall is not a line: it rides in the tooltip and the table. */
export const TEST_SKILLS: readonly { key: TestSkill; label: string }[] = [
    { key: "writing", label: "Writing" },
    { key: "reading", label: "Reading" },
    { key: "listening", label: "Listening" },
];

export interface TestChartPoint extends ChartPoint {
    month: string;
    level: string;
}

export interface TestChartSeries {
    key: TestSkill;
    label: string;
    points: TestChartPoint[];
    path: string;
}

export interface TestChart {
    /** every month with a result, oldest first: one x each */
    months: string[];
    /** each month's overall level, for the tooltip and the table */
    overall: string[];
    /** the x of each month */
    xs: number[];
    /** the four levels as rows, C1 on top, each with its y */
    rows: { level: string; y: number }[];
    series: TestChartSeries[];
    floor: number;
    top: number;
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

/** The chart of the results: A2 on the plot's floor and C1 on its top, a month per x as the weekly charts spread their
 *  weeks. A level a result has no place for is passed over; the line goes on from the next month. */
export function testChart(results: StudyTestResult[], box: ChartBox): TestChart {
    const sorted = [...results].sort((a, b) => a.month.localeCompare(b.month));
    const top = CEFR_LEVELS.length - 1;
    // the x of a month is the weekly charts': one scale for every chart of the page
    const frame = lineSeries(
        sorted.map(() => 0),
        box,
        top
    );
    const yOf = (index: number): number => r2(frame.floor - (index / top) * (frame.floor - frame.top));
    const series = TEST_SKILLS.map(({ key, label }) => {
        const points: TestChartPoint[] = [];
        sorted.forEach((r, i) => {
            const level = r[key];
            const index = cefrIndex(level);
            if (index != null) {
                points.push({ x: frame.points[i].x, y: yOf(index), month: r.month, level });
            }
        });
        return { key, label, points, path: points.map((p) => `${p.x},${p.y}`).join(" ") };
    });
    return {
        months: sorted.map((r) => r.month),
        overall: sorted.map((r) => r.overall),
        xs: frame.points.map((p) => p.x),
        rows: [...CEFR_LEVELS].reverse().map((level) => ({ level, y: yOf(CEFR_LEVELS.indexOf(level)) })),
        series,
        floor: frame.floor,
        top: frame.top,
    };
}

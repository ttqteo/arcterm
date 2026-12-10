// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study surface's Test tab: the monthly level check (docs/superpowers/specs/2026-12-10-study-five-features-design.md,
// decision 4). Not started, then three parts (a writing task, a reading text with 5 questions, a listening passage with 3)
// and a page that hands the test in, a wait while the writing is graded, and the result: a rough level for each part and
// overall, what to work on, and, when the result is far from the person's level, a suggestion they accept or turn down.
// Everything is wavesrv's (pkg/study/monthtest.go); this draws it. The state lives in studyteststore.ts, what each line
// says in studytest.ts. The listening passage is never drawn before the test is done: it is only handed to the voice.

import { cannotSpeak, stopSpeaking, useSpeechVoices } from "@/app/view/agents/translatespeech";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { Check } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { setStudyLevel, studyStateAtom } from "./studystore";
import {
    monthLabel,
    playsLeft,
    playsLine,
    resultRows,
    reviewRows,
    rubricRows,
    stepAfter,
    submitCheck,
    suggestLine,
    suggestStage,
    TEST_STEPS,
    testPhase,
    wordCount,
    writingLine,
    type TestDraft,
    type TestStep,
} from "./studytest";
import {
    goToStudyTestStep,
    keepStudyTestLevel,
    loadStudyTest,
    pickStudyTestAnswer,
    playStudyTestPassage,
    setStudyTestWriting,
    startStudyTest,
    startTestFeed,
    studyTestActionErrorAtom,
    studyTestAtom,
    studyTestBusyAtom,
    studyTestDraftAtom,
    studyTestKeptAtom,
    studyTestLoadErrorAtom,
    studyTestPlaysAtom,
    studyTestSaveErrorAtom,
    studyTestStepAtom,
    submitStudyTest,
} from "./studyteststore";

/** The line under the title on the Test tab. */
export const TEST_LINE = "A rough level check, once a month";

const ROUGH = "A rough level, not an official one.";

const CARD = "rounded-[12px] border border-border px-[16px] py-[14px]";
const LABEL = "text-[11.5px] text-muted";
const LINK =
    "cursor-pointer rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent";
const FOCUS =
    "outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-background";
const PRIMARY = `flex h-[28px] cursor-pointer items-center rounded-[8px] border-0 bg-accent px-[12px] text-[12.5px] text-background hover:bg-accenthover disabled:cursor-default disabled:opacity-50 disabled:hover:bg-accent ${FOCUS}`;
const SECONDARY = `flex h-[28px] cursor-pointer items-center rounded-[8px] border border-edge-mid bg-surface-raised px-[12px] text-[12.5px] text-muted hover:border-edge-strong hover:bg-surface-hover disabled:cursor-default disabled:opacity-50 ${FOCUS}`;
const PILL =
    "flex h-[28px] cursor-pointer items-center rounded-full border-0 px-[11px] text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";
const ON = "bg-surface-selected text-primary";
const OFF = "bg-transparent text-muted hover:bg-surface-hover hover:text-secondary";

const STEP_LABEL: Record<TestStep, string> = {
    writing: "Writing",
    reading: "Reading",
    listening: "Listening",
    review: "Submit",
};

function ErrorLine({ children }: { children: ReactNode }) {
    return (
        <div data-study-test-error role="alert" className="break-words text-[12.5px] leading-[1.5] text-error">
            {children}
        </div>
    );
}

function Waiting({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div data-study-test-waiting role="status" className={cn(CARD, "flex max-w-[560px] flex-col gap-[6px]")}>
            <div className="text-[14px]">{title}</div>
            <div className="text-[12.5px] leading-[1.5] text-muted">{children}</div>
        </div>
    );
}

// ---- before the test ----

function NotStarted() {
    const error = useAtomValue(studyTestActionErrorAtom);
    const failed = error?.action === "start" ? error.message : null;
    return (
        <section
            data-study-test-intro
            aria-label="The monthly test"
            className={cn(CARD, "flex max-w-[560px] flex-col gap-[12px]")}
        >
            <div className="text-[14px]">Check your English once a month</div>
            <div className="text-[12.5px] leading-[1.5] text-secondary">
                Three short parts: you write a short text, read a text and answer 5 questions, then listen to a passage
                and answer 3 questions. It takes about 25 minutes. You can stop and come back: your answers are saved as
                you go.
            </div>
            <div data-study-test-rough className="text-[12.5px] text-muted">
                {ROUGH}
            </div>
            {failed != null ? <ErrorLine>Could not start the test: {failed}.</ErrorLine> : null}
            <button
                type="button"
                data-study-test-start
                onClick={() => void startStudyTest()}
                className={cn(PRIMARY, "self-start")}
            >
                {failed != null ? "Try again" : "Start the test"}
            </button>
        </section>
    );
}

// ---- the parts ----

function Questions({ name, part, picks }: { name: "reading" | "listening"; part: StudyTestPart; picks: number[] }) {
    return (
        <div className="flex flex-col gap-[14px]">
            {part.questions.map((q, i) => (
                <fieldset
                    key={i}
                    data-study-test-q={`${name}-${i}`}
                    className="m-0 flex min-w-0 flex-col gap-[2px] border-0 p-0"
                >
                    <legend className="mb-[6px] p-0 text-[13px] leading-[1.5]">
                        <span className="tabular-nums text-muted">{i + 1}. </span>
                        {q.question}
                    </legend>
                    {q.choices.map((choice, j) => (
                        <label
                            key={j}
                            className={cn(
                                "flex cursor-pointer items-start gap-[8px] rounded-[8px] px-[8px] py-[5px] text-[12.5px] leading-[1.5] hover:bg-surface-hover",
                                picks[i] === j && "bg-surface-selected"
                            )}
                        >
                            <input
                                type="radio"
                                name={`${name}-${i}`}
                                data-study-test-choice={j}
                                checked={picks[i] === j}
                                onChange={() => pickStudyTestAnswer(name, i, j)}
                                className="mt-[3px] accent-accent"
                            />
                            <span className="min-w-0 break-words">{choice}</span>
                        </label>
                    ))}
                </fieldset>
            ))}
        </div>
    );
}

function WritingStep({ test, draft }: { test: StudyTest; draft: TestDraft }) {
    return (
        <div className="flex flex-col gap-[10px]">
            <div className={LABEL}>Writing</div>
            <div
                data-study-test-prompt
                className={cn(CARD, "whitespace-pre-wrap break-words text-[13px] leading-[1.6]")}
            >
                {test.writingprompt}
            </div>
            <textarea
                data-study-test-writing
                aria-label="Your writing"
                rows={10}
                placeholder="Write your answer here"
                value={draft.writing}
                onChange={(e) => setStudyTestWriting(e.target.value)}
                className="w-full resize-y rounded-[8px] border border-border bg-surface px-[12px] py-[10px] text-[13px] leading-[1.6] text-primary outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-accent"
            />
            <div data-study-test-count className="text-[12px] tabular-nums text-muted">
                {writingLine(wordCount(draft.writing))}
            </div>
        </div>
    );
}

function ReadingStep({ test, draft }: { test: StudyTest; draft: TestDraft }) {
    const part = test.reading;
    if (part == null) {
        return <ErrorLine>This test has no reading part.</ErrorLine>;
    }
    return (
        <div className="flex flex-col gap-[14px]">
            <div className={LABEL}>Reading</div>
            <div
                data-study-test-reading-text
                className={cn(CARD, "whitespace-pre-wrap break-words text-[13px] leading-[1.7]")}
            >
                {part.text}
            </div>
            <Questions name="reading" part={part} picks={draft.reading} />
        </div>
    );
}

function ListeningStep({ test, draft }: { test: StudyTest; draft: TestDraft }) {
    const part = test.listening;
    const plays = useAtomValue(studyTestPlaysAtom);
    const voices = useSpeechVoices();
    // a passage still being read is cut off when the person leaves the part
    useEffect(() => stopSpeaking, []);
    if (part == null) {
        return <ErrorLine>This test has no listening part.</ErrorLine>;
    }
    const played = plays.month === test.month ? plays.played : 0;
    const left = playsLeft(played);
    const cannot = cannotSpeak(voices, "en");
    return (
        <div className="flex flex-col gap-[14px]">
            <div className={LABEL}>Listening</div>
            <div className={cn(CARD, "flex flex-col gap-[8px]")}>
                <div className="text-[12.5px] leading-[1.5] text-secondary">
                    arcterm reads a short passage aloud. The text is hidden until you submit.
                </div>
                <div className="flex flex-wrap items-center gap-[12px]">
                    <button
                        type="button"
                        data-study-test-play
                        disabled={left === 0 || cannot != null || part.text.trim() === ""}
                        onClick={() => playStudyTestPassage(test.month, part.text)}
                        className={PRIMARY}
                    >
                        {played === 0 ? "Play" : "Play again"}
                    </button>
                    <span data-study-test-plays aria-live="polite" className="text-[12px] text-muted">
                        {cannot ?? playsLine(played)}
                    </span>
                </div>
            </div>
            <Questions name="listening" part={part} picks={draft.listening} />
        </div>
    );
}

function ReviewStep({ test, draft }: { test: StudyTest; draft: TestDraft }) {
    const error = useAtomValue(studyTestActionErrorAtom);
    const failed = error?.action === "submit" ? error.message : null;
    const rows = reviewRows(test, draft);
    const check = submitCheck(test, draft);
    return (
        <div className="flex flex-col gap-[12px]">
            <div className={LABEL}>Submit</div>
            <div className="text-[12.5px] leading-[1.5] text-secondary">
                You have one test a month, and it counts when you submit. Your writing is graded and each part gets a
                level.
            </div>
            <div className={cn(CARD, "flex flex-col gap-[2px] py-[8px]")}>
                {rows.map((r) => (
                    <div
                        key={r.step}
                        data-study-test-review={r.step}
                        data-done={r.done ? "true" : "false"}
                        className="flex items-center justify-between gap-[12px] py-[6px] text-[12.5px]"
                    >
                        <span className="flex items-center gap-[8px]">
                            {r.done ? (
                                <Check size={13} strokeWidth={2.2} className="text-success" aria-label="done" />
                            ) : (
                                <span aria-hidden className="inline-block w-[13px] text-center text-muted">
                                    ·
                                </span>
                            )}
                            {r.label}
                        </span>
                        <span className="flex items-center gap-[12px]">
                            <span className="text-muted tabular-nums">{r.summary}</span>
                            {r.done ? null : (
                                <button type="button" onClick={() => goToStudyTestStep(r.step)} className={LINK}>
                                    Go to {r.label.toLowerCase()}
                                </button>
                            )}
                        </span>
                    </div>
                ))}
            </div>
            {check.reason != null ? (
                <div data-study-test-reason className="text-[12.5px] text-muted">
                    {check.reason}
                </div>
            ) : null}
            {failed != null ? (
                <ErrorLine>Could not grade your test: {failed}. Your answers are saved.</ErrorLine>
            ) : null}
            <button
                type="button"
                data-study-test-submit
                disabled={!check.ok}
                onClick={() => void submitStudyTest()}
                className={cn(PRIMARY, "self-start")}
            >
                {failed != null ? "Try again" : "Submit the test"}
            </button>
        </div>
    );
}

function StepStrip({ test, draft, step }: { test: StudyTest; draft: TestDraft; step: TestStep }) {
    const done = new Set(
        reviewRows(test, draft)
            .filter((r) => r.done)
            .map((r) => r.step as TestStep)
    );
    return (
        <div role="group" aria-label="Parts of the test" className="flex flex-wrap gap-[4px]">
            {TEST_STEPS.map((s, i) => (
                <button
                    key={s}
                    type="button"
                    data-study-test-step={s}
                    aria-current={step === s ? "step" : undefined}
                    onClick={() => goToStudyTestStep(s)}
                    className={cn(PILL, step === s ? ON : OFF)}
                >
                    <span className="mr-[6px] tabular-nums text-muted">{i + 1}</span>
                    {STEP_LABEL[s]}
                    {done.has(s) ? (
                        <Check size={12} strokeWidth={2.2} className="ml-[5px] text-success" aria-label="done" />
                    ) : null}
                </button>
            ))}
        </div>
    );
}

function InProgress({ test, draft, step }: { test: StudyTest; draft: TestDraft; step: TestStep }) {
    const saveError = useAtomValue(studyTestSaveErrorAtom);
    const before = stepAfter(step, -1);
    const next = stepAfter(step, 1);
    return (
        <div className="flex flex-col gap-[16px]">
            <StepStrip test={test} draft={draft} step={step} />
            {step === "writing" ? (
                <WritingStep test={test} draft={draft} />
            ) : step === "reading" ? (
                <ReadingStep test={test} draft={draft} />
            ) : step === "listening" ? (
                <ListeningStep test={test} draft={draft} />
            ) : (
                <ReviewStep test={test} draft={draft} />
            )}
            {saveError != null ? (
                <div data-study-test-save-error className="break-words text-[12px] text-muted">
                    Your answers are not saved yet: {saveError}. They go again with your next change and with Submit.
                </div>
            ) : null}
            <div className="flex gap-[8px]">
                {step === "writing" ? null : (
                    <button
                        type="button"
                        data-study-test-back
                        onClick={() => goToStudyTestStep(before)}
                        className={SECONDARY}
                    >
                        Back: {STEP_LABEL[before]}
                    </button>
                )}
                {step === "review" ? null : (
                    <button
                        type="button"
                        data-study-test-next
                        onClick={() => goToStudyTestStep(next)}
                        className={SECONDARY}
                    >
                        Next: {STEP_LABEL[next]}
                    </button>
                )}
            </div>
        </div>
    );
}

// ---- the result ----

function Suggestion({ result }: { result: StudyTestResult }) {
    const state = useAtomValue(studyStateAtom);
    const kept = useAtomValue(studyTestKeptAtom) === result.month;
    const stage = suggestStage(result, state?.level, kept);
    if (stage === "none" || !result.suggest) {
        return null;
    }
    if (stage !== "ask") {
        return (
            <div data-study-test-suggest-done className="text-[12.5px] text-muted">
                {stage === "changed"
                    ? `Your level is ${result.suggest} now.`
                    : `Your level stays ${state?.level ?? result.level}.`}
            </div>
        );
    }
    return (
        <div data-study-test-suggest className={cn(CARD, "flex flex-col gap-[10px]")}>
            <div className="text-[12.5px] leading-[1.5]">{suggestLine(result)}</div>
            <div className="flex flex-wrap gap-[8px]">
                <button
                    type="button"
                    data-study-test-change
                    onClick={() => void setStudyLevel(result.suggest ?? "")}
                    className={PRIMARY}
                >
                    Change level to {result.suggest}
                </button>
                <button
                    type="button"
                    data-study-test-keep
                    onClick={() => keepStudyTestLevel(result.month)}
                    className={SECONDARY}
                >
                    Keep {state?.level ?? result.level}
                </button>
            </div>
        </div>
    );
}

function Done({ test, result }: { test: StudyTest; result: StudyTestResult }) {
    const rows = resultRows(result);
    return (
        <div data-study-test-result className="flex min-w-0 max-w-[720px] flex-col gap-[16px]">
            <div className="flex flex-col gap-[2px]">
                <div className="text-[14px]">Your test for {monthLabel(result.month)}</div>
                <div data-study-test-rough className="text-[12.5px] text-muted">
                    {ROUGH} The next test is next month.
                </div>
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-[12px]">
                {rows.map((r) => (
                    <div
                        key={r.key}
                        data-study-test-level={r.key}
                        className={cn(CARD, "flex flex-col gap-[4px]", r.key === "overall" && "bg-surface")}
                    >
                        <span className={LABEL}>{r.label}</span>
                        <span data-study-test-level-value className="text-[26px] tabular-nums">
                            {r.level}
                        </span>
                        <span data-study-test-level-sub className="min-h-[18px] text-[12px] text-muted">
                            {r.sub}
                        </span>
                    </div>
                ))}
            </div>
            <Suggestion result={result} />
            {result.rubric != null && result.rubric.length > 0 ? (
                <section
                    data-study-test-rubric
                    aria-label="How your writing was graded"
                    className="flex flex-col gap-[6px]"
                >
                    <div className={LABEL}>How your writing was graded</div>
                    {rubricRows(result).map((row, i) => (
                        <div key={i} className="flex gap-[12px] text-[12.5px] leading-[1.5]">
                            <span className="w-[56px] flex-none text-muted">{row.label}</span>
                            <span className="min-w-0 break-words text-secondary">{row.text}</span>
                        </div>
                    ))}
                </section>
            ) : null}
            {result.workon != null && result.workon.length > 0 ? (
                <section data-study-test-workon aria-label="Work on" className="flex flex-col gap-[6px]">
                    <div className={LABEL}>Work on</div>
                    {result.workon.map((line, i) => (
                        <div key={i} className="text-[12.5px] leading-[1.5] text-secondary">
                            {line}
                        </div>
                    ))}
                </section>
            ) : null}
            {test.listening != null && test.listening.text !== "" ? (
                <details data-study-test-passage className="text-[12.5px]">
                    <summary className="cursor-pointer text-muted outline-none focus-visible:ring-2 focus-visible:ring-accent">
                        The listening passage
                    </summary>
                    <div className="mt-[8px] whitespace-pre-wrap break-words leading-[1.7] text-secondary">
                        {test.listening.text}
                    </div>
                </details>
            ) : null}
        </div>
    );
}

// ---- the tab ----

export function StudyTestView() {
    useEffect(() => startTestFeed(), []);
    const test = useAtomValue(studyTestAtom);
    const busy = useAtomValue(studyTestBusyAtom);
    const step = useAtomValue(studyTestStepAtom);
    const cur = useAtomValue(studyTestDraftAtom);
    const loadError = useAtomValue(studyTestLoadErrorAtom);
    const phase = testPhase(test, { busy, step });
    let body: ReactNode;
    if (test == null && busy == null) {
        // nothing read yet: the Start page waits for the answer, since the month may already have a test in progress
        body =
            loadError != null ? (
                <div data-study-test-load-error className="flex flex-col items-start gap-[8px]">
                    <ErrorLine>Could not read your test: {loadError}.</ErrorLine>
                    <button type="button" data-study-test-retry onClick={() => void loadStudyTest()} className={LINK}>
                        Try again
                    </button>
                </div>
            ) : (
                <div data-study-test-loading className="text-[12.5px] text-muted">
                    Reading your test…
                </div>
            );
    } else if (phase === "starting") {
        body = (
            <Waiting title="Writing your test">
                This takes about a minute. A new test is written each month, for your work.
            </Waiting>
        );
    } else if (phase === "grading") {
        body = <Waiting title="Grading your test">Your writing is being read. This takes about a minute.</Waiting>;
    } else if (phase === "done" && test?.result != null) {
        body = <Done test={test} result={test.result} />;
    } else if (test != null && cur != null && cur.month === test.month && phase !== "none") {
        body = <InProgress test={test} draft={cur.draft} step={phase as TestStep} />;
    } else {
        body = <NotStarted />;
    }
    return (
        <div data-study-test data-study-test-phase={phase} className="flex min-w-0 max-w-[720px] flex-col gap-[16px]">
            {body}
        </div>
    );
}

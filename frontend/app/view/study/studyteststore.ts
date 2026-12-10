// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The monthly test (docs/superpowers/specs/2026-12-10-study-five-features-design.md, decision 4) as the cockpit holds it:
// the test wavesrv has (StudyTestCommand and its start, save and submit; pkg/study/monthtest.go), what the person has
// written and picked since, the step they are on, and the plays of the listening passage they have used. Held in atoms, not
// in the view, because the Study surface unmounts on a switch: a half-written email, the picks and the plays used are still
// there when the person comes back. Answers are sent to wavesrv as they change (a second after the last change, and when
// Submit goes), so a test resumed on any machine shows them. A failed read or write is logged and says why.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { speak } from "@/app/view/agents/translatespeech";
import { fireAndForget } from "@/util/util";
import { atom, type PrimitiveAtom } from "jotai";
import { feed } from "./studyrailstore";
import {
    draftOf,
    errorLine,
    firstOpenStep,
    playsLeft,
    saveDataOf,
    submitCheck,
    type TestBusy,
    type TestDraft,
    type TestStep,
} from "./studytest";

/** The Test tab's test: this month's, as wavesrv sent it; null until a read has succeeded. */
export const studyTestAtom = atom<StudyTest | null>(null) as PrimitiveAtom<StudyTest | null>;

/** Why the test could not be read, or null; the tab says so only while it has no test to draw. */
export const studyTestLoadErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

/** The call to wavesrv the person is waiting on (Sonnet writing the test, or grading it), or null. */
export const studyTestBusyAtom = atom<TestBusy>(null) as PrimitiveAtom<TestBusy>;

/** Why the last start or submit failed, or null. Try again repeats that action. */
export const studyTestActionErrorAtom = atom<{ action: "start" | "submit"; message: string } | null>(
    null
) as PrimitiveAtom<{ action: "start" | "submit"; message: string } | null>;

/** The step the person is on, or null while there is no test in progress. */
export const studyTestStepAtom = atom<TestStep | null>(null) as PrimitiveAtom<TestStep | null>;

/** What the person has written and picked, for the month of the test it belongs to. */
export const studyTestDraftAtom = atom<{ month: string; draft: TestDraft } | null>(null) as PrimitiveAtom<{
    month: string;
    draft: TestDraft;
} | null>;

/** Why the answers could not be saved, or null. They go again with the next change and with Submit. */
export const studyTestSaveErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

/** The plays of the listening passage used, for the month they were used in. */
export const studyTestPlaysAtom = atom<{ month: string; played: number }>({ month: "", played: 0 }) as PrimitiveAtom<{
    month: string;
    played: number;
}>;

/** The month whose level suggestion the person turned down with Keep. */
export const studyTestKeptAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

const SAVE_MS = 1000;

function logStudyError(what: string, e: unknown): void {
    console.warn(`[study] ${what}:`, e instanceof Error ? e.message : String(e));
}

function errText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

// a read answers with wavesrv's view as of when it was handled: one that lands after a newer read, a start or a submit began
// is older than what the atom may hold and is dropped
let testSeq = 0;

// Takes a test from wavesrv as the one to draw. A test in progress keeps the draft the person already has for its month
// (it is newer than what wavesrv last saved) and starts one from the saved answers otherwise; a done test needs none.
function adopt(test: StudyTest): void {
    globalStore.set(studyTestAtom, test);
    if (test.state !== "in-progress") {
        globalStore.set(studyTestDraftAtom, null);
        globalStore.set(studyTestStepAtom, null);
        globalStore.set(studyTestSaveErrorAtom, null);
        return;
    }
    const cur = globalStore.get(studyTestDraftAtom);
    if (cur == null || cur.month !== test.month) {
        globalStore.set(studyTestDraftAtom, { month: test.month, draft: draftOf(test) });
        globalStore.set(studyTestStepAtom, firstOpenStep(test));
    } else if (globalStore.get(studyTestStepAtom) == null) {
        globalStore.set(studyTestStepAtom, firstOpenStep(test));
    }
}

export async function loadStudyTest(): Promise<void> {
    const seq = ++testSeq;
    try {
        const test = await RpcApi.StudyTestCommand(TabRpcClient);
        if (seq === testSeq) {
            adopt(test);
            globalStore.set(studyTestLoadErrorAtom, null);
        }
    } catch (e) {
        logStudyError("test not read", e);
        if (seq === testSeq) {
            globalStore.set(studyTestLoadErrorAtom, errorLine(errText(e)));
        }
    }
}

/** Reads the test and keeps it current from `study:changed` (part `test`, or one with no part). Returns the stop for this
 *  caller. */
export const startTestFeed = feed(["test"], loadStudyTest);

/** Start: one Sonnet call writes the paper (a minute or so), or the test in progress comes back as it is. A failure keeps the
 *  page where it was and says why. */
export async function startStudyTest(): Promise<void> {
    if (globalStore.get(studyTestBusyAtom) != null) {
        return;
    }
    globalStore.set(studyTestBusyAtom, "starting");
    globalStore.set(studyTestActionErrorAtom, null);
    try {
        const test = await RpcApi.StudyTestStartCommand(TabRpcClient);
        ++testSeq;
        adopt(test);
    } catch (e) {
        logStudyError("test not started", e);
        globalStore.set(studyTestActionErrorAtom, { action: "start", message: errorLine(errText(e)) });
    } finally {
        globalStore.set(studyTestBusyAtom, null);
    }
}

// ---- the answers ----

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saving = false;
let saveAgain = false;

function cancelSave(): void {
    if (saveTimer != null) {
        clearTimeout(saveTimer);
        saveTimer = null;
    }
}

// Sends the draft as it is now. A change made while a save is on its way is sent after it, so the saves arrive in order and
// the last one is the newest. No save goes while the test is being graded: wavesrv holds its lock through the grading (a
// minute or more), a save would wait on it, and the submit has the answers. A save that fails after the test was handed in
// says nothing, for the same reason. wavesrv publishes nothing for a save, so the test it answers with (the picks it kept,
// the right answers still hidden) is taken as the test, unless a read, a start or a submit has made it older.
async function flushSave(): Promise<void> {
    cancelSave();
    if (saving) {
        saveAgain = true;
        return;
    }
    saving = true;
    try {
        do {
            saveAgain = false;
            const cur = globalStore.get(studyTestDraftAtom);
            const had = globalStore.get(studyTestAtom);
            if (
                cur == null ||
                had?.state !== "in-progress" ||
                had.month !== cur.month ||
                globalStore.get(studyTestBusyAtom) === "grading"
            ) {
                return;
            }
            const seq = testSeq;
            try {
                const saved = await RpcApi.StudyTestSaveCommand(TabRpcClient, saveDataOf(cur.draft));
                globalStore.set(studyTestSaveErrorAtom, null);
                if (seq === testSeq && globalStore.get(studyTestAtom)?.state === "in-progress") {
                    globalStore.set(studyTestAtom, saved);
                }
            } catch (e) {
                logStudyError("answers not saved", e);
                if (globalStore.get(studyTestAtom)?.state === "in-progress") {
                    globalStore.set(studyTestSaveErrorAtom, errorLine(errText(e)));
                }
            }
        } while (saveAgain);
    } finally {
        saving = false;
    }
}

function scheduleSave(): void {
    cancelSave();
    saveTimer = setTimeout(() => fireAndForget(flushSave), SAVE_MS);
}

function edit(change: Partial<TestDraft>): void {
    const cur = globalStore.get(studyTestDraftAtom);
    if (cur == null) {
        return;
    }
    globalStore.set(studyTestDraftAtom, { month: cur.month, draft: { ...cur.draft, ...change } });
    scheduleSave();
}

/** The writing box changed. */
export function setStudyTestWriting(writing: string): void {
    edit({ writing });
}

/** Question `index` of a part now has choice `choice` picked. */
export function pickStudyTestAnswer(part: "reading" | "listening", index: number, choice: number): void {
    const cur = globalStore.get(studyTestDraftAtom);
    if (cur == null) {
        return;
    }
    const list = [...cur.draft[part]];
    list[index] = choice;
    edit({ [part]: list });
}

export function goToStudyTestStep(step: TestStep): void {
    globalStore.set(studyTestStepAtom, step);
}

/** Submit: the answers go to wavesrv, Sonnet grades the writing (a minute or so) and the result comes back. A failure leaves
 *  the test in progress with the answers saved, and says why. */
export async function submitStudyTest(): Promise<void> {
    const test = globalStore.get(studyTestAtom);
    const cur = globalStore.get(studyTestDraftAtom);
    if (globalStore.get(studyTestBusyAtom) != null || test == null || cur == null || !submitCheck(test, cur.draft).ok) {
        return;
    }
    cancelSave();
    globalStore.set(studyTestBusyAtom, "grading");
    globalStore.set(studyTestActionErrorAtom, null);
    try {
        const done = await RpcApi.StudyTestSubmitCommand(TabRpcClient, saveDataOf(cur.draft));
        ++testSeq;
        adopt(done);
    } catch (e) {
        logStudyError("test not submitted", e);
        globalStore.set(studyTestActionErrorAtom, { action: "submit", message: errorLine(errText(e)) });
    } finally {
        globalStore.set(studyTestBusyAtom, null);
    }
}

// ---- the listening passage ----

/** Plays the passage with Quick translate's voice, if a play is left for this month. Each press is a play, and a press
 *  while it is still being read starts it again (and counts). */
export function playStudyTestPassage(month: string, text: string): void {
    const cur = globalStore.get(studyTestPlaysAtom);
    const played = cur.month === month ? cur.played : 0;
    if (playsLeft(played) === 0 || text.trim() === "") {
        return;
    }
    globalStore.set(studyTestPlaysAtom, { month, played: played + 1 });
    speak(text, "en");
}

/** Keep: the person stays at their level, so the suggestion of that month's result is not asked again. */
export function keepStudyTestLevel(month: string): void {
    globalStore.set(studyTestKeptAtom, month);
}

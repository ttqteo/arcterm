// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the Study surface (docs/superpowers/specs/2026-12-09-english-study-mode-design.md) keeps beyond what wavesrv owns:
// the tab and the range, the Overview it last read, the Words tab's search, filter and review round. Held in atoms, not in
// the views, because the surface unmounts on a switch (only the Agent surface stays mounted): a search typed, the filter
// and a half-done review are still there when the person comes back. The notebook itself is studyrailstore.ts's
// studyWordsAtom, which the rail's Notebook tab reads too. A failed read or write is logged and leaves the last value.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import { feed, studyWordsAtom } from "./studyrailstore";
import { closeUseIt, startUseIt } from "./studyuseit";
import type { Grade, WordFilter } from "./studywords";

export type StudyTab = "overview" | "words" | "read" | "tips" | "test";

/** The tab the surface is on. The router writes it before the surface mounts (openStudyTab). */
export const studyTabAtom = atom<StudyTab>("overview") as PrimitiveAtom<StudyTab>;

/** The tip (an id of studytips.ts) the Tips tab is asked to scroll to and ring, or null. Written with the tab by
 *  openStudyTab, so a Tips tab that mounts on the switch finds it on its first frame; the tab clears it once it has used it. */
export const studyTipFocusAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

/** The Overview's range in weeks: 4, 12, or 0 for all. */
export const studyRangeAtom = atom<number>(12) as PrimitiveAtom<number>;

/** The Overview for the range last asked; null until a read has succeeded. */
export const studyOverviewAtom = atom<StudyOverview | null>(null) as PrimitiveAtom<StudyOverview | null>;

/** Why the Overview could not be read, or null; the surface says so only while it has nothing else to draw. */
export const studyOverviewErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

export const studyWordFilterAtom = atom<WordFilter>("all") as PrimitiveAtom<WordFilter>;
export const studyWordQueryAtom = atom<string>("") as PrimitiveAtom<string>;

/** The words `Review these 10` named: the review goes through exactly those. null is the plain queue of what is due. */
export const studyReviewOnlyAtom = atom<string[] | null>(null) as PrimitiveAtom<string[] | null>;

/** True while the Words review opened on the day's words (Today's Learn them): the plain queue, with the day's New words
 *  put first (reviewQueue's `first`, from StudyState.daily). Only the order changes. A flag, not a copy of the list: the
 *  list stays wavesrv's, read from studyStateAtom. Every other way in turns it off (openStudyTab), and so does a named
 *  round, which has an order of its own (startReviewOf, endReviewRound). */
export const studyDailyFirstAtom = atom<boolean>(false) as PrimitiveAtom<boolean>;

/** The words of that set already graded this round, so the card moves on whatever they are due. */
export const studyReviewDoneAtom = atom<string[]>([]) as PrimitiveAtom<string[]>;

/** The word whose answer is showing, or null. A word, not a flag: a card that changes under the person (a read that
 *  dropped it) never inherits another card's answer. */
export const studyRevealedAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

/** The word whose Vietnamese the person opened (a tap on it, or V), or null. The answer keeps the Vietnamese back so the
 *  meaning is read in English first (spec 2026-12-10-study-five-features-design.md, decision 1); a word, not a flag, so a
 *  card that comes up next starts hidden whatever the one before did (studywords.ts viShown). */
export const studyViShownAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

/** The word being graded (a call to wavesrv), or null. */
export const studyReviewBusyAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

/** Why the last grade did not save, or null. */
export const studyReviewErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

function logStudyError(what: string, e: unknown): void {
    console.warn(`[study] ${what}:`, e instanceof Error ? e.message : String(e));
}

function errText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

// a read answers with wavesrv's view as of when it was handled: one that lands after a newer read began is older than
// what the atom may hold, and one asked for another range is not for the screen any more; both are dropped
let overviewSeq = 0;

export async function loadStudyOverview(): Promise<void> {
    const seq = ++overviewSeq;
    const weeks = globalStore.get(studyRangeAtom);
    try {
        const overview = await RpcApi.StudyOverviewCommand(TabRpcClient, { weeks });
        if (seq === overviewSeq) {
            globalStore.set(studyOverviewAtom, overview);
            globalStore.set(studyOverviewErrorAtom, null);
        }
    } catch (e) {
        logStudyError("overview not read", e);
        if (seq === overviewSeq) {
            globalStore.set(studyOverviewErrorAtom, errText(e));
        }
    }
}

/** Reads the Overview and keeps it current from `study:changed` (any part that moves the numbers it draws, or one with no
 *  part). Returns the stop for this caller. A change of range reads again by itself (setStudyRange). */
export const startOverviewFeed = feed(["overview", "state", "words", "today"], loadStudyOverview);

/** The range buttons: ask for that many weeks (0 is all). */
export function setStudyRange(weeks: number): void {
    if (globalStore.get(studyRangeAtom) === weeks) {
        return;
    }
    globalStore.set(studyRangeAtom, weeks);
    void loadStudyOverview();
}

/** Shows a tab. Words starts the plain queue of what is due: a round the Overview named ends when the person leaves it.
 *  `tip` is the tip Tips scrolls to and rings; only Tips has rows to land on, so a tip named for another tab is dropped,
 *  and so is a focus an earlier open left unused: a visit to Tips that names no tip does not ring an old row.
 *  `dailyFirst` (Learn them) puts the day's words first in Words' queue; every call writes it, so a tab click, an address
 *  or a tip link that opens Words, or any other tab, leaves the plain order. */
export function openStudyTab(tab: StudyTab, tip?: string, dailyFirst?: boolean): void {
    if (tab === "words") {
        globalStore.set(studyReviewOnlyAtom, null);
        globalStore.set(studyReviewDoneAtom, []);
    }
    globalStore.set(studyDailyFirstAtom, tab === "words" && dailyFirst === true);
    globalStore.set(studyRevealedAtom, null);
    globalStore.set(studyViShownAtom, null);
    globalStore.set(studyReviewErrorAtom, null);
    globalStore.set(studyTipFocusAtom, tab === "tips" && tip ? tip : null);
    globalStore.set(studyTabAtom, tab);
}

/** `Review these 10`: Words, with the cards of exactly these words. A use-it step still open belongs to the round before. */
export function startReviewOf(words: string[]): void {
    closeUseIt();
    globalStore.set(studyDailyFirstAtom, false);
    globalStore.set(studyReviewOnlyAtom, words);
    globalStore.set(studyReviewDoneAtom, []);
    globalStore.set(studyRevealedAtom, null);
    globalStore.set(studyViShownAtom, null);
    globalStore.set(studyReviewErrorAtom, null);
    globalStore.set(studyTabAtom, "words");
}

/** Back to the plain queue once a named round is over. */
export function endReviewRound(): void {
    closeUseIt();
    globalStore.set(studyDailyFirstAtom, false);
    globalStore.set(studyReviewOnlyAtom, null);
    globalStore.set(studyReviewDoneAtom, []);
    globalStore.set(studyRevealedAtom, null);
    globalStore.set(studyViShownAtom, null);
}

/** `Space`: the answer of the card on top, which is `word`'s. */
export function revealAnswer(word: string): void {
    globalStore.set(studyRevealedAtom, word);
}

/** A tap on the card's Vietnamese, or V: shows `word`'s Vietnamese under the answer. */
export function showCardVi(word: string): void {
    globalStore.set(studyViShownAtom, word);
}

/** Grades `word` (wavesrv schedules it and answers with the card as it now stands). The card moves on: the next one
 *  comes face down. After a Good or an Easy it does not move yet: the graded card stays on top with its use-it step open
 *  (studyuseit.ts; the Words tab holds the card by that step) and moves on when the step closes. A failure leaves the card
 *  as it was and says why; a grade is not sent twice while one is on its way. */
export async function gradeWord(word: string, grade: Grade): Promise<void> {
    if (globalStore.get(studyReviewBusyAtom) != null) {
        return;
    }
    globalStore.set(studyReviewBusyAtom, word);
    globalStore.set(studyReviewErrorAtom, null);
    try {
        const entry = await RpcApi.StudyReviewCommand(TabRpcClient, { word, grade });
        // the step opens first: the graded word's new due time takes it out of the queue, and the card on top must not
        // change for a frame in between
        if (grade === "good" || grade === "easy") {
            startUseIt(entry.word);
        }
        globalStore.set(studyWordsAtom, (cur) =>
            cur == null
                ? cur
                : {
                      ...cur,
                      words: cur.words.map((w) => (w.word.toLowerCase() === entry.word.toLowerCase() ? entry : w)),
                  }
        );
        globalStore.set(studyReviewDoneAtom, (done) => (done.includes(entry.word) ? done : [...done, entry.word]));
        // the Vietnamese is not reset here: a graded card keeps its answer, Vietnamese included, while its use-it step is
        // open; the Words tab drops it once no answer shows (ReviewPane)
        globalStore.set(studyRevealedAtom, null);
    } catch (e) {
        logStudyError("grade not saved", e);
        globalStore.set(studyReviewErrorAtom, errText(e));
    } finally {
        globalStore.set(studyReviewBusyAtom, null);
    }
}

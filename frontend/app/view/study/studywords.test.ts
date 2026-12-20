// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    boldWord,
    cardFront,
    cardMeaning,
    cardTip,
    chartLevelRows,
    chartTicks,
    comesBack,
    filterWords,
    gradeChoices,
    headerLine,
    intervalLabel,
    isDue,
    isEmptyOverview,
    levelSeries,
    lineSeries,
    matchesQuery,
    meaningLines,
    monthDay,
    nextIntervalDays,
    nextReviewLabel,
    niceMax,
    overviewTiles,
    recapActions,
    recapMove,
    reviewQueue,
    soonestDue,
    stageOf,
    strengthDots,
    tickLabel,
    viShown,
    weekLabel,
    weekRange,
    WORD_FILTERS,
    wordsLine,
} from "./studywords";

const DAY = 86_400_000;
// local noon, so a calendar-day label does not depend on the machine's zone
const NOW = new Date(2026, 11, 9, 12, 0, 0).getTime();

function word(patch: Partial<StudyWordEntry> & { word: string }): StudyWordEntry {
    return { added: NOW - 10 * DAY, due: NOW + 3 * DAY, interval: 4, strength: 1, reps: 2, lapses: 0, ...patch };
}

const NEW = word({ word: "scope", added: NOW - 1000, due: NOW - 1000, interval: 0, strength: 0, reps: 0 });
const DUE = word({ word: "flaky", vi: "không ổn định", due: NOW - DAY, strength: 1, reps: 1 });
const LEARNING = word({ word: "strip", vi: "bỏ bớt", due: NOW + 4 * DAY, strength: 2 });
const KNOWN = word({ word: "rollback", vi: "quay về bản trước", due: NOW + 30 * DAY, strength: 3, reps: 5 });
const AGAIN = word({ word: "blocker", due: NOW + 5 * 60_000, interval: 0, strength: 0, reps: 3, lapses: 1 });
// a New word a list added that today's list did not pick: wavesrv's `waiting`, due time already past
const WAITING = word({
    word: "stakeholder",
    added: NOW - 2000,
    due: NOW - 2000,
    interval: 0,
    strength: 0,
    reps: 0,
    waiting: true,
});

describe("stageOf", () => {
    it("mirrors pkg/study Stage: Known at strength 3, New while never reviewed, Learning in between", () => {
        expect(stageOf(NEW)).toBe("new");
        expect(stageOf(DUE)).toBe("learning");
        expect(stageOf(KNOWN)).toBe("known");
    });

    it("keeps a word an Again sent back to strength 0 Learning, not New", () => {
        expect(stageOf(AGAIN)).toBe("learning");
    });

    it("calls a Known word Known even when it was never reviewed (a hand-set strength)", () => {
        expect(stageOf(word({ word: "x", strength: 3, reps: 0 }))).toBe("known");
    });
});

describe("isDue", () => {
    it("is due from its due time on, new words included (wavesrv's own Due count)", () => {
        expect(isDue(DUE, NOW)).toBe(true);
        expect(isDue(NEW, NOW)).toBe(true);
        expect(isDue(word({ word: "x", due: NOW }), NOW)).toBe(true);
        expect(isDue(LEARNING, NOW)).toBe(false);
        expect(isDue(AGAIN, NOW)).toBe(false);
    });

    it("is never due for a waiting word, whatever its due time (D19: it waits for a day's list)", () => {
        expect(isDue(WAITING, NOW)).toBe(false);
        expect(isDue({ ...WAITING, waiting: false }, NOW)).toBe(true);
    });
});

describe("matchesQuery", () => {
    const w = word({
        word: "heads-up",
        vi: "báo trước một tiếng",
        sentence: "Heads-up: the installer is 3 MB bigger.",
    });

    it("matches an empty query", () => {
        expect(matchesQuery(w, "")).toBe(true);
        expect(matchesQuery(w, "   ")).toBe(true);
    });

    it("looks in the word, the meaning and the sentence, ignoring case", () => {
        expect(matchesQuery(w, "HEADS")).toBe(true);
        expect(matchesQuery(w, "installer")).toBe(true);
        expect(matchesQuery(w, "báo trước")).toBe(true);
        expect(matchesQuery(w, "zebra")).toBe(false);
    });

    it("reads Vietnamese typed without its marks", () => {
        expect(matchesQuery(w, "bao truoc")).toBe(true);
        expect(matchesQuery(word({ word: "x", vi: "đổi lại" }), "doi lai")).toBe(true);
    });

    it("needs every word of the query, in any order", () => {
        expect(matchesQuery(w, "installer heads")).toBe(true);
        expect(matchesQuery(w, "installer zebra")).toBe(false);
    });

    it("looks in the English definition and the close word too", () => {
        const d = word({
            word: "bottleneck",
            def: "the one slow part that slows down the whole system",
            syn: "choke point",
            vi: "nút thắt cổ chai",
        });
        expect(matchesQuery(d, "slow part")).toBe(true);
        expect(matchesQuery(d, "choke")).toBe(true);
        expect(matchesQuery(d, "nut that")).toBe(true);
        expect(matchesQuery(d, "zebra")).toBe(false);
    });
});

describe("filterWords", () => {
    const all = [NEW, DUE, LEARNING, KNOWN, AGAIN];

    it("lists the filters the board shows, in its order", () => {
        expect(WORD_FILTERS.map((f) => f.label)).toEqual(["All", "Due", "New", "Learning", "Known"]);
    });

    it("keeps every word under All", () => {
        expect(filterWords(all, "all", "", NOW)).toHaveLength(5);
    });

    it("narrows Due to the words whose review time has come", () => {
        expect(filterWords(all, "due", "", NOW).map((w) => w.word)).toEqual(["flaky", "scope"]);
    });

    it("narrows New, Learning and Known by stage", () => {
        expect(filterWords(all, "new", "", NOW).map((w) => w.word)).toEqual(["scope"]);
        expect(filterWords(all, "learning", "", NOW).map((w) => w.word)).toEqual(["flaky", "blocker", "strip"]);
        expect(filterWords(all, "known", "", NOW).map((w) => w.word)).toEqual(["rollback"]);
    });

    it("lists due words first, the oldest due first, then the rest by when they come up", () => {
        expect(filterWords(all, "all", "", NOW).map((w) => w.word)).toEqual([
            "flaky",
            "scope",
            "blocker",
            "strip",
            "rollback",
        ]);
    });

    it("applies the search inside the filter", () => {
        expect(filterWords(all, "due", "flak", NOW).map((w) => w.word)).toEqual(["flaky"]);
        expect(filterWords(all, "known", "flak", NOW)).toEqual([]);
    });

    it("does not reorder the list it was given", () => {
        const given = [KNOWN, DUE];
        filterWords(given, "all", "", NOW);
        expect(given.map((w) => w.word)).toEqual(["rollback", "flaky"]);
    });

    it("lists a waiting word under All and New, after every word that has a time, and not under Due", () => {
        const withWaiting = [...all, WAITING];
        expect(filterWords(withWaiting, "all", "", NOW).map((w) => w.word)).toEqual([
            "flaky",
            "scope",
            "blocker",
            "strip",
            "rollback",
            "stakeholder",
        ]);
        expect(filterWords(withWaiting, "new", "", NOW).map((w) => w.word)).toEqual(["scope", "stakeholder"]);
        expect(filterWords(withWaiting, "due", "", NOW).map((w) => w.word)).toEqual(["flaky", "scope"]);
    });
});

describe("strengthDots", () => {
    it("draws none for a new word and all four for a known one", () => {
        expect(strengthDots(NEW)).toBe(0);
        expect(strengthDots(KNOWN)).toBe(4);
    });

    it("climbs with the strength of a word being learned, one dot at least once it was reviewed", () => {
        expect(strengthDots(AGAIN)).toBe(1);
        expect(strengthDots(word({ word: "x", strength: 1 }))).toBe(2);
        expect(strengthDots(word({ word: "x", strength: 2 }))).toBe(3);
    });
});

describe("nextReviewLabel", () => {
    it("says New for a word never reviewed, before anything about its date", () => {
        expect(nextReviewLabel(NEW, NOW)).toEqual({ text: "New", due: false });
    });

    it("says Due now once the time has come", () => {
        expect(nextReviewLabel(DUE, NOW)).toEqual({ text: "Due now", due: true });
    });

    it("says a waiting word waits for a day's list, not New and not Due now (D19)", () => {
        expect(nextReviewLabel(WAITING, NOW)).toEqual({ text: "waits for a day's list", due: false });
    });

    it("says Known for a known word that is not due", () => {
        expect(nextReviewLabel(KNOWN, NOW)).toEqual({ text: "Known", due: false });
    });

    it("counts minutes for a word an Again sent a few minutes out", () => {
        expect(nextReviewLabel(AGAIN, NOW)).toEqual({ text: "in 5 min", due: false });
        expect(nextReviewLabel(word({ word: "x", due: NOW + 20_000 }), NOW)).toEqual({ text: "in 1 min", due: false });
    });

    it("counts calendar days, not 24-hour spans", () => {
        const at = (dayOffset: number, hour: number) => new Date(2026, 11, 9 + dayOffset, hour, 0, 0).getTime();
        expect(nextReviewLabel(word({ word: "x", due: at(0, 20) }), NOW).text).toBe("later today");
        expect(nextReviewLabel(word({ word: "x", due: at(1, 6) }), NOW).text).toBe("tomorrow");
        expect(nextReviewLabel(word({ word: "x", due: at(4, 6) }), NOW).text).toBe("in 4 days");
        expect(nextReviewLabel(word({ word: "x", due: at(45, 6) }), NOW).text).toBe("in 45 days");
    });
});

describe("comesBack", () => {
    it("says when a word is next up by its time alone, whatever its stage", () => {
        const at = (dayOffset: number, hour: number) => new Date(2026, 11, 9 + dayOffset, hour, 0, 0).getTime();
        expect(comesBack(word({ word: "x", due: NOW + 5 * 60_000 }), NOW)).toBe("in 5 min");
        expect(comesBack(word({ word: "x", due: at(0, 20) }), NOW)).toBe("later today");
        expect(comesBack(word({ word: "x", due: at(1, 6) }), NOW)).toBe("tomorrow");
        expect(comesBack(word({ word: "x", due: at(3, 6) }), NOW)).toBe("in 3 days");
        // a never-reviewed word and a known one are labelled New and Known in the list, but they come back on a day
        expect(comesBack(word({ word: "x", due: at(3, 6), reps: 0, strength: 0 }), NOW)).toBe("in 3 days");
        expect(comesBack(word({ word: "x", due: at(3, 6), strength: 3 }), NOW)).toBe("in 3 days");
    });
});

describe("nextIntervalDays and intervalLabel: the rule of pkg/study/srs.go", () => {
    const fresh = NEW;
    const grown = word({ word: "x", interval: 4 });

    it("offers a new card Again today, Hard 1 day, Good 4 days, Easy 10 days", () => {
        expect(gradeChoices(fresh).map((g) => [g.grade, g.interval])).toEqual([
            ["again", "today"],
            ["hard", "1 day"],
            ["good", "4 days"],
            ["easy", "10 days"],
        ]);
    });

    it("grows a reviewed card's interval: Hard x1.2 (1 day at least), Good x2.5, Easy x4", () => {
        expect(nextIntervalDays(grown, "again")).toBe(0);
        expect(nextIntervalDays(grown, "hard")).toBeCloseTo(4.8);
        expect(nextIntervalDays(grown, "good")).toBe(10);
        expect(nextIntervalDays(grown, "easy")).toBe(16);
        expect(nextIntervalDays(word({ word: "x", interval: 0.5 }), "hard")).toBe(1);
    });

    it("rounds a label to whole days, and past two months counts months", () => {
        expect(intervalLabel(0)).toBe("today");
        expect(intervalLabel(0.4)).toBe("1 day");
        expect(intervalLabel(1)).toBe("1 day");
        expect(intervalLabel(4.8)).toBe("5 days");
        expect(intervalLabel(59)).toBe("59 days");
        expect(intervalLabel(75)).toBe("3 months");
        expect(intervalLabel(400)).toBe("13 months");
    });

    it("numbers the four grades 1 to 4 in the order the keys grade", () => {
        expect(gradeChoices(grown).map((g) => [g.digit, g.label])).toEqual([
            [1, "Again"],
            [2, "Hard"],
            [3, "Good"],
            [4, "Easy"],
        ]);
    });
});

describe("reviewQueue", () => {
    const all = [NEW, DUE, LEARNING, KNOWN, AGAIN, word({ word: "old", due: NOW - 5 * DAY, reps: 2 })];

    it("holds the due words: those already reviewed first, the oldest due first, then new words oldest first", () => {
        expect(reviewQueue(all, NOW).map((w) => w.word)).toEqual(["old", "flaky", "scope"]);
    });

    it("puts new words last, the first added first", () => {
        const a = word({ word: "a", added: NOW - 5000, due: NOW - 5000, reps: 0, strength: 0, interval: 0 });
        const b = word({ word: "b", added: NOW - 9000, due: NOW - 9000, reps: 0, strength: 0, interval: 0 });
        expect(reviewQueue([a, b, DUE], NOW).map((w) => w.word)).toEqual(["flaky", "b", "a"]);
    });

    it("is empty when nothing is due", () => {
        expect(reviewQueue([LEARNING, KNOWN], NOW)).toEqual([]);
    });

    it("reviews a named set in the order it was named, due or not, skipping words the notebook lacks", () => {
        const q = reviewQueue(all, NOW, ["strip", "Flaky", "gone", "rollback"]);
        expect(q.map((w) => w.word)).toEqual(["strip", "flaky", "rollback"]);
    });

    it("takes a named word once, and drops the ones already graded this round", () => {
        const q = reviewQueue(all, NOW, ["strip", "strip", "flaky"], new Set(["strip"]));
        expect(q.map((w) => w.word)).toEqual(["flaky"]);
    });

    it("leaves a graded word out of a plain due queue by its new due time alone", () => {
        const graded = { ...DUE, due: NOW + 4 * DAY };
        expect(reviewQueue([graded, NEW], NOW, null, new Set(["flaky"])).map((w) => w.word)).toEqual(["scope"]);
    });

    it("keeps a waiting word out of the plain queue (it is not due)", () => {
        expect(reviewQueue([...all, WAITING], NOW).map((w) => w.word)).toEqual(["old", "flaky", "scope"]);
    });

    it("keeps the word whose use-it step is open on top, graded and no longer due, ahead of the rest", () => {
        const graded = { ...DUE, due: NOW + 4 * DAY };
        const q = reviewQueue([NEW, graded, LEARNING], NOW, null, new Set(["flaky"]), "flaky");
        expect(q.map((w) => w.word)).toEqual(["flaky", "scope"]);
    });

    it("keeps that word on top of a named round too, though it is in the done set, and does not repeat it", () => {
        const q = reviewQueue(all, NOW, ["strip", "flaky", "rollback"], new Set(["strip", "flaky"]), "Strip");
        expect(q.map((w) => w.word)).toEqual(["strip", "rollback"]);
        const again = reviewQueue(all, NOW, null, new Set(), "flaky");
        expect(again.filter((w) => w.word === "flaky")).toHaveLength(1);
        expect(again[0].word).toBe("flaky");
    });

    it("ignores a held word the notebook no longer holds", () => {
        expect(reviewQueue([DUE], NOW, null, new Set(), "gone").map((w) => w.word)).toEqual(["flaky"]);
    });

    describe("with the day's words first (Learn them)", () => {
        const fresh = (name: string, ago: number) =>
            word({ word: name, added: NOW - ago, due: NOW - ago, interval: 0, strength: 0, reps: 0 });
        // an older New word the day's list did not pick, then two of the day's: a (added first) and b
        const alpha = fresh("alpha", 9000);
        const a = fresh("a", 5000);
        const b = fresh("b", 3000);
        const OLD = word({ word: "old", due: NOW - 5 * DAY, reps: 2 });
        const pool = [b, a, DUE, alpha, OLD, LEARNING, KNOWN];
        const names = (q: StudyWordEntry[]) => q.map((w) => w.word);

        it("puts the day's New words first, in the list's order, before due reviews and other New words", () => {
            expect(names(reviewQueue(pool, NOW, null, new Set(), null, ["b", "a"]))).toEqual([
                "b",
                "a",
                "old",
                "flaky",
                "alpha",
            ]);
            expect(names(reviewQueue(pool, NOW, null, new Set(), null, ["a", "b"]))).toEqual([
                "a",
                "b",
                "old",
                "flaky",
                "alpha",
            ]);
        });

        it("matches a listed word without case", () => {
            expect(names(reviewQueue(pool, NOW, null, new Set(), null, ["B", "A"])).slice(0, 2)).toEqual(["b", "a"]);
        });

        it("adds nothing for a listed word that is not in the plain queue: not due, waiting or unknown", () => {
            const q = reviewQueue([...pool, WAITING], NOW, null, new Set(), null, [
                "strip",
                "rollback",
                "stakeholder",
                "gone",
                "a",
            ]);
            expect(names(q)).toEqual(["a", "old", "flaky", "alpha", "b"]);
            expect(names(q)).not.toContain("strip");
            expect(names(q)).not.toContain("stakeholder");
        });

        it("takes a listed word once", () => {
            expect(names(reviewQueue(pool, NOW, null, new Set(), null, ["a", "A", "a"]))).toEqual([
                "a",
                "old",
                "flaky",
                "alpha",
                "b",
            ]);
        });

        it("leaves a listed word that was already graded in its plain place (it is no longer New)", () => {
            // flaky is due and reviewed: stageOf is learning, so the list does not lift it over the old review
            const q = reviewQueue(pool, NOW, null, new Set(), null, ["flaky", "a"]);
            expect(names(q)).toEqual(["a", "old", "flaky", "alpha", "b"]);
        });

        it("is ignored by a named round", () => {
            const only = ["strip", "flaky", "b"];
            expect(names(reviewQueue(pool, NOW, only, new Set(), null, ["a", "b"]))).toEqual(
                names(reviewQueue(pool, NOW, only))
            );
        });

        it("keeps the word whose use-it step is open on top of the day's words", () => {
            const graded = { ...DUE, due: NOW + 4 * DAY };
            const q = reviewQueue([b, a, graded], NOW, null, new Set(["flaky"]), "flaky", ["b", "a"]);
            expect(names(q)).toEqual(["flaky", "b", "a"]);
        });

        it("holds the same cards with and without the list, only in another order", () => {
            const plain = reviewQueue(pool, NOW);
            const lifted = reviewQueue(pool, NOW, null, new Set(), null, ["b", "a", "gone"]);
            expect(lifted).toHaveLength(plain.length);
            expect(names(lifted).sort()).toEqual(names(plain).sort());
        });

        it("gives today's order for a null or an empty list", () => {
            const plain = names(reviewQueue(pool, NOW));
            expect(plain).toEqual(["old", "flaky", "alpha", "a", "b"]);
            expect(names(reviewQueue(pool, NOW, null, new Set(), null, null))).toEqual(plain);
            expect(names(reviewQueue(pool, NOW, null, new Set(), null, []))).toEqual(plain);
        });
    });
});

describe("cardTip", () => {
    it("is one of the Words tips, and the same one for the same word every time", () => {
        const ids = new Set(["words-chunks", "words-sentence", "words-spaced", "words-own-sentence"]);
        for (const w of ["flaky", "scope", "rollback", "stakeholder", "Flaky"]) {
            const tip = cardTip(w);
            expect(ids.has(tip.id)).toBe(true);
            expect(cardTip(w).id).toBe(tip.id);
        }
        expect(cardTip("Flaky").id).toBe(cardTip("flaky").id);
    });

    it("does not give every word the same tip", () => {
        const words = ["flaky", "scope", "rollback", "stakeholder", "blocker", "strip", "heads-up", "deploy", "merge"];
        expect(new Set(words.map((w) => cardTip(w).id)).size).toBeGreaterThan(1);
    });
});

describe("soonestDue", () => {
    it("names the word that comes up next, the one not due yet", () => {
        expect(soonestDue([DUE, LEARNING, KNOWN, AGAIN], NOW)?.word).toBe("blocker");
    });

    it("does not name a waiting word: it has no time to come back at", () => {
        expect(soonestDue([WAITING, LEARNING], NOW)?.word).toBe("strip");
        expect(soonestDue([WAITING], NOW)).toBeNull();
    });

    it("is null when nothing waits", () => {
        expect(soonestDue([DUE, NEW], NOW)).toBeNull();
        expect(soonestDue([], NOW)).toBeNull();
    });
});

describe("boldWord and cardFront", () => {
    it("splits a sentence around the word, whatever its case", () => {
        expect(boldWord("Heads-up: the installer is 3 MB bigger.", "heads-up")).toEqual({
            before: "",
            hit: "Heads-up",
            after: ": the installer is 3 MB bigger.",
        });
        expect(boldWord("Let's roll back the last commit.", "roll back")).toEqual({
            before: "Let's ",
            hit: "roll back",
            after: " the last commit.",
        });
    });

    it("matches the whole word only", () => {
        expect(boldWord("The stripped file is small.", "strip")).toBeNull();
        expect(boldWord("Do not strip it.", "strip")?.hit).toBe("strip");
        expect(boldWord("A restrip is not a strip.", "strip")).toEqual({
            before: "A restrip is not a ",
            hit: "strip",
            after: ".",
        });
    });

    it("is null with no sentence or no word", () => {
        expect(boldWord(undefined, "x")).toBeNull();
        expect(boldWord("", "x")).toBeNull();
        expect(boldWord("a sentence", "")).toBeNull();
    });

    it("blanks the word out of the card's sentence", () => {
        const front = cardFront(
            word({ word: "flaky", vi: "không ổn định", sentence: "The Windows test is flaky: it fails." })
        );
        expect(front).toEqual({ kind: "gap", before: "The Windows test is ", after: ": it fails." });
    });

    it("falls back to the meaning when the sentence does not hold the word", () => {
        expect(cardFront(word({ word: "roll back", sentence: "We rolled it back." }))).toEqual({ kind: "meaning" });
        expect(cardFront(word({ word: "roll back" }))).toEqual({ kind: "meaning" });
    });
});

describe("meaningLines: English first (a row of the list, a daily word)", () => {
    it("puts the definition first, its close word beside it and the Vietnamese small under", () => {
        expect(
            meaningLines({
                def: "the one slow part that slows down the whole system",
                syn: "choke point",
                vi: "nút thắt cổ chai",
            })
        ).toEqual({
            main: "the one slow part that slows down the whole system",
            english: true,
            close: "≈ choke point",
            small: "nút thắt cổ chai",
        });
    });

    it("leaves the close word out when there is none", () => {
        expect(meaningLines({ def: "a plan B", syn: "  ", vi: "cách lách" })).toEqual({
            main: "a plan B",
            english: true,
            close: "",
            small: "cách lách",
        });
    });

    it("keeps the Vietnamese as the main line for a word with no definition yet", () => {
        expect(meaningLines({ vi: "không ổn định" })).toEqual({
            main: "không ổn định",
            english: false,
            close: "",
            small: "",
        });
        expect(meaningLines({ def: "", syn: "unstable", vi: "không ổn định" })).toEqual({
            main: "không ổn định",
            english: false,
            close: "",
            small: "",
        });
    });

    it("shows a definition with no Vietnamese alone, and nothing for a word with neither", () => {
        expect(meaningLines({ def: "a plan B" })).toEqual({ main: "a plan B", english: true, close: "", small: "" });
        expect(meaningLines({})).toEqual({ main: "", english: false, close: "", small: "" });
    });
});

describe("cardMeaning and viShown: the card's hint, and the Vietnamese kept back", () => {
    const filled = word({
        word: "bottleneck",
        def: "the one slow part that slows down the whole system",
        syn: "choke point",
        vi: "nút thắt cổ chai",
    });

    it("hints with the definition and keeps the Vietnamese back", () => {
        expect(cardMeaning(filled)).toEqual({
            hint: "the one slow part that slows down the whole system",
            hintIsVi: false,
            vi: "nút thắt cổ chai",
            syn: "choke point",
        });
    });

    it("hints with the Vietnamese when the word has no definition yet, with nothing to keep back", () => {
        expect(cardMeaning(word({ word: "flaky", vi: "không ổn định" }))).toEqual({
            hint: "không ổn định",
            hintIsVi: true,
            vi: "",
            syn: "",
        });
    });

    it("has no hint for a word with neither", () => {
        expect(cardMeaning(word({ word: "scope" }))).toEqual({ hint: "", hintIsVi: false, vi: "", syn: "" });
    });

    it("has a definition and no Vietnamese to keep back when the word has none", () => {
        expect(cardMeaning(word({ word: "x", def: "a thing" }))).toEqual({
            hint: "a thing",
            hintIsVi: false,
            vi: "",
            syn: "",
        });
    });

    it("hides the Vietnamese until its word is the one opened, so a new card starts hidden", () => {
        expect(viShown(null, "bottleneck")).toBe(false);
        expect(viShown("bottleneck", "bottleneck")).toBe(true);
        expect(viShown("Bottleneck", "bottleneck")).toBe(true);
        // the person opened the last card's Vietnamese; the next card is another word
        expect(viShown("bottleneck", "flaky")).toBe(false);
    });
});

describe("overview text", () => {
    it("names the toggle and the level in the header", () => {
        const since = new Date(2026, 11, 3, 9, 0, 0).getTime();
        const on = { englishonly: true, level: "Medium", levelsince: since } as StudyState;
        expect(headerLine(on)).toBe("English only is on for all agents · level Medium since 3 Dec");
        expect(headerLine({ ...on, englishonly: false })).toBe("English only is off · level Medium since 3 Dec");
        expect(headerLine({ ...on, levelsince: 0 })).toBe("English only is on for all agents · level Medium");
        expect(headerLine(null)).toBe("");
    });

    it("counts the notebook and what is due in the Words header", () => {
        expect(wordsLine({ words: 12, due: 3 } as StudyState)).toBe("12 words · 3 due today · next review in each row");
        expect(wordsLine({ words: 1, due: 1 } as StudyState)).toBe("1 word · 1 due today · next review in each row");
        expect(wordsLine({ words: 4, due: 0 } as StudyState)).toBe(
            "4 words · none due today · next review in each row"
        );
        expect(wordsLine(null)).toBe("");
    });

    it("writes a date as day and month", () => {
        expect(monthDay("2026-12-01")).toBe("1 Dec");
        expect(monthDay("2026-01-31")).toBe("31 Jan");
        expect(monthDay("")).toBe("");
        expect(monthDay("nope")).toBe("");
    });

    it("writes a week as its range", () => {
        expect(weekRange({ from: "2026-12-01", to: "2026-12-07" } as StudyRecap)).toBe("1 Dec – 7 Dec");
        expect(weekRange({ from: "", to: "" } as StudyRecap)).toBe("");
    });

    it("says what a recap did to the level", () => {
        expect(recapMove({ oldlevel: "Easy", newlevel: "Medium" } as StudyRecap)).toBe("Easy → Medium");
        expect(recapMove({ oldlevel: "Medium", newlevel: "Medium" } as StudyRecap)).toBe("Stayed Medium");
    });

    it("offers Keep and Change level while the level is the one the recap set, and only Change level after", () => {
        const up = { oldlevel: "Easy", newlevel: "Medium" } as StudyRecap;
        expect(recapActions(up, "Medium")).toEqual({ keep: "Easy", note: null });
        expect(recapActions(up, "Easy")).toEqual({ keep: null, note: "You set the level to Easy." });
        expect(recapActions({ oldlevel: "Easy", newlevel: "Easy" } as StudyRecap, "Easy")).toEqual({
            keep: null,
            note: null,
        });
        expect(recapActions(up, null)).toEqual({ keep: "Easy", note: null });
    });

    it("words the four tiles of the board", () => {
        const ov = {
            englishpct: 62,
            englishpctlast: 48,
            mistakespermsg: 0.8,
            mistakespermsglast: 1.16,
            replies: 21,
            practicedays: 4,
            readdays: 2,
        } as StudyOverview;
        expect(overviewTiles(ov)).toEqual([
            { key: "english", label: "Your messages in English", value: "62%", sub: "this week · 48% last week" },
            { key: "mistakes", label: "Mistakes per message", value: "0.8", sub: "this week · 1.2 last week" },
            { key: "practice", label: "Daily practice", value: "4 of 7", sub: "days this week" },
            { key: "reads", label: "Slow reads", value: "2 of 7", sub: "days this week" },
        ]);
    });

    it("reads an overview with no readdays as no slow reads this week", () => {
        const ov = {
            englishpct: 62,
            englishpctlast: 48,
            mistakespermsg: 0.8,
            mistakespermsglast: 1.16,
            replies: 21,
            practicedays: 4,
        } as StudyOverview;
        expect(overviewTiles(ov)[3]).toEqual({
            key: "reads",
            label: "Slow reads",
            value: "0 of 7",
            sub: "days this week",
        });
    });

    it("sees an overview with nothing in it as empty", () => {
        const empty = {
            englishpct: 0,
            englishpctlast: 0,
            mistakespermsg: 0,
            mistakespermsglast: 0,
            replies: 0,
            practicedays: 0,
            weeks: [],
            mistakes: [],
            recaps: [],
            learned: 0,
            due: 0,
        } as StudyOverview;
        expect(isEmptyOverview(empty)).toBe(true);
        // readdays is optional: absent and 0 read the same, and one slow read is something studied
        expect(isEmptyOverview({ ...empty, readdays: 0 })).toBe(true);
        expect(isEmptyOverview({ ...empty, readdays: 1 })).toBe(false);
        expect(isEmptyOverview({ ...empty, replies: 1 })).toBe(false);
        expect(isEmptyOverview({ ...empty, mistakes: [{ kind: "k", week: 1, total: 1 }] })).toBe(false);
        expect(isEmptyOverview({ ...empty, recap: { week: "2026-W49" } as StudyRecap })).toBe(false);
        expect(isEmptyOverview({ ...empty, weeks: [{ week: "2026-W49", mistakespermsg: 0, level: "Easy" }] })).toBe(
            false
        );
    });
});

describe("chart scales", () => {
    const BOX = { width: 520, height: 150, left: 32, right: 8, top: 20, bottom: 40 };

    it("rounds a maximum up to 1, 2 or 5 times a power of ten, at least 1", () => {
        expect(niceMax(0)).toBe(1);
        expect(niceMax(0.3)).toBe(1);
        expect(niceMax(1)).toBe(1);
        expect(niceMax(1.2)).toBe(2);
        expect(niceMax(2.01)).toBe(5);
        expect(niceMax(7)).toBe(10);
        expect(niceMax(13)).toBe(20);
    });

    it("labels ticks with one decimal under ten", () => {
        expect(tickLabel(0)).toBe("0");
        expect(tickLabel(1)).toBe("1.0");
        expect(tickLabel(2.5)).toBe("2.5");
        expect(tickLabel(10)).toBe("10");
    });

    it("shortens a week to W49", () => {
        expect(weekLabel("2026-W49")).toBe("W49");
        expect(weekLabel("2026-W05")).toBe("W5");
        expect(weekLabel("odd")).toBe("odd");
    });

    it("puts zero on the plot's floor and the maximum on its top, weeks spread from left to right", () => {
        const s = lineSeries([0, 1, 2], BOX, 2);
        expect(s.points).toEqual([
            { x: 32, y: 110 },
            { x: 272, y: 65 },
            { x: 512, y: 20 },
        ]);
        expect(s.path).toBe("32,110 272,65 512,20");
        expect(s.floor).toBe(110);
        expect(s.top).toBe(20);
    });

    it("keeps a lone week at the right edge, and no weeks as no points", () => {
        expect(lineSeries([1], BOX, 2).points).toEqual([{ x: 512, y: 65 }]);
        expect(lineSeries([], BOX, 2).points).toEqual([]);
    });

    it("never draws a value above the top of the plot", () => {
        expect(lineSeries([9], BOX, 2).points[0].y).toBe(20);
    });

    it("names the first, middle and last week on the x axis, once each", () => {
        const weeks = Array.from({ length: 13 }, (_, i) => `2026-W${38 + i}`);
        expect(chartTicks(weeks, BOX)).toEqual([
            { x: 32, label: "W38" },
            { x: 272, label: "W44" },
            { x: 512, label: "W50" },
        ]);
        expect(chartTicks(["2026-W49"], BOX)).toEqual([{ x: 512, label: "W49" }]);
        expect(chartTicks(["2026-W48", "2026-W49"], BOX)).toEqual([
            { x: 32, label: "W48" },
            { x: 512, label: "W49" },
        ]);
        expect(chartTicks([], BOX)).toEqual([]);
    });

    it("lays the four levels out with Native on top, Easy on the floor", () => {
        const rows = chartLevelRows({ ...BOX, left: 64 });
        expect(rows.map((r) => [r.level, r.y])).toEqual([
            ["Native", 20],
            ["Hard", 50],
            ["Medium", 80],
            ["Easy", 110],
        ]);
    });

    it("draws the level as a step line: flat through a week, a rise at the Monday it changed", () => {
        const s = levelSeries(["Easy", "Easy", "Medium", "Medium", "Easy"], { ...BOX, left: 64 });
        expect(s.path).toBe("64,110 288,110 288,80 512,80 512,110");
        expect(s.points).toHaveLength(5);
        expect(s.points.at(-1)).toEqual({ x: 512, y: 110 });
    });

    it("skips a week whose level is unknown, holding the line through it", () => {
        const s = levelSeries(["Easy", "", "Hard"], { ...BOX, left: 64 });
        expect(s.points.map((p) => p.y)).toEqual([110, 50]);
        expect(s.path).toBe("64,110 512,110 512,50");
    });

    it("draws a lone week as one point", () => {
        const s = levelSeries(["Medium"], { ...BOX, left: 64 });
        expect(s.points).toEqual([{ x: 512, y: 80 }]);
        expect(s.path).toBe("512,80");
    });

    it("draws nothing for no weeks", () => {
        expect(levelSeries([], BOX).path).toBe("");
        expect(levelSeries([], BOX).points).toEqual([]);
    });
});

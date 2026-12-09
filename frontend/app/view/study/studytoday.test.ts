// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    canCheck,
    doneSummary,
    draftKey,
    kindLabel,
    kindShort,
    lookedUp,
    nextButtonLabel,
    notebookEmptyLine,
    notebookRows,
    nudgeLine,
    repeatedMistakes,
    reviewLabel,
    steps,
    studyTabDot,
    todayView,
    wordMeta,
} from "./studytoday";

const state = (patch: Partial<StudyState> = {}): StudyState => ({
    englishonly: true,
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

const item = (kind: string, done = false, fixes: StudyFix[] = []): StudyTodayItem => ({
    kind,
    question: `question ${kind}`,
    done,
    fixes,
});
const three = (...done: boolean[]): StudyTodayItem[] => [
    item("intro", done[0] ?? false),
    item("star", done[1] ?? false),
    item("technical", done[2] ?? false),
];

describe("studyTabDot", () => {
    it("is off until the state is read", () => {
        expect(studyTabDot(null)).toBe(false);
    });
    it("is on while today's practice is not done", () => {
        expect(studyTabDot(state({ todaydone: 0 }))).toBe(true);
        expect(studyTabDot(state({ todaydone: 2 }))).toBe(true);
    });
    it("goes once all three are done", () => {
        expect(studyTabDot(state({ todaydone: 3 }))).toBe(false);
    });
    it("stays on for the nudge even when the practice is done", () => {
        expect(studyTabDot(state({ todaydone: 3, nudge: true }))).toBe(true);
    });
});

describe("todayView: which item is current", () => {
    it("has nothing to show for no items", () => {
        expect(todayView([], null)).toEqual({ kind: "none" });
    });
    it("asks the first item that is not done", () => {
        expect(todayView(three(), null)).toEqual({ kind: "ask", index: 0 });
        expect(todayView(three(true), null)).toEqual({ kind: "ask", index: 1 });
        expect(todayView(three(true, true), null)).toEqual({ kind: "ask", index: 2 });
    });
    it("keeps the checked item on show, with the first one left as next", () => {
        expect(todayView(three(true, true), 1)).toEqual({ kind: "result", index: 1, next: 2 });
        expect(todayView(three(true), 0)).toEqual({ kind: "result", index: 0, next: 1 });
    });
    it("shows the last item's result with no next", () => {
        expect(todayView(three(true, true, true), 2)).toEqual({ kind: "result", index: 2, next: null });
    });
    it("is done with all three checked and nothing picked", () => {
        expect(todayView(three(true, true, true), null)).toEqual({ kind: "done" });
    });
    it("ignores a pick that is not a checked item", () => {
        expect(todayView(three(true), 2)).toEqual({ kind: "ask", index: 1 });
        expect(todayView(three(), 7)).toEqual({ kind: "ask", index: 0 });
        expect(todayView(three(), -1)).toEqual({ kind: "ask", index: 0 });
    });
});

describe("steps", () => {
    it("marks the done ones, the one asked, and the rest", () => {
        const items = three(true);
        expect(steps(items, todayView(items, null))).toEqual([
            { kind: "intro", label: "Introduce yourself", state: "done" },
            { kind: "star", label: "STAR story", state: "current" },
            { kind: "technical", label: "Explain a technical topic in 2 minutes", state: "todo" },
        ]);
    });
    it("keeps the checked item as the current one while its result shows", () => {
        const items = three(true, true);
        expect(steps(items, todayView(items, 1)).map((s) => s.state)).toEqual(["done", "current", "todo"]);
    });
    it("is all done in the done view", () => {
        const items = three(true, true, true);
        expect(steps(items, todayView(items, null)).map((s) => s.state)).toEqual(["done", "done", "done"]);
    });
});

describe("labels", () => {
    it("names each kind in the step list and in Next", () => {
        expect(kindLabel("intro")).toBe("Introduce yourself");
        expect(kindLabel("star")).toBe("STAR story");
        expect(kindLabel("technical")).toBe("Explain a technical topic in 2 minutes");
        expect(kindShort("intro")).toBe("introduction");
        expect(kindShort("star")).toBe("STAR story");
        expect(kindShort("technical")).toBe("technical topic");
    });
    it("passes an unknown kind through", () => {
        expect(kindLabel("mock")).toBe("mock");
        expect(kindShort("mock")).toBe("mock");
    });
    it("words Next after the item that comes up", () => {
        const items = three(true, true);
        expect(nextButtonLabel(items, todayView(items, 1))).toBe("Next: technical topic");
        expect(nextButtonLabel(items, todayView(three(true, true, true), 2))).toBeNull();
        expect(nextButtonLabel(items, todayView(items, null))).toBeNull();
    });
});

describe("doneSummary", () => {
    it("is none while an item is left", () => {
        expect(doneSummary(three(true, true), "Done for today.")).toBeNull();
        expect(doneSummary([], "")).toBeNull();
    });
    it("uses the line wavesrv wrote", () => {
        expect(doneSummary(three(true, true, true), "Done for today. Most common slip: is + verb.")).toBe(
            "Done for today. Most common slip: is + verb."
        );
    });
    it("names the most common slip of the day when wavesrv left the line empty", () => {
        const fix = (kind: string): StudyFix => ({ wrong: "a", right: "b", kind });
        const items = [
            item("intro", true, [fix("missing the")]),
            item("star", true, [fix("past tense in stories"), fix("past tense in stories")]),
            item("technical", true, [fix("missing the")]),
        ];
        // a tie goes to the one met first
        expect(doneSummary(items, "")).toBe("Done for today. Most common slip: missing the.");
        items[1].fixes!.push(fix("past tense in stories"));
        expect(doneSummary(items, undefined)).toBe("Done for today. Most common slip: past tense in stories.");
    });
    it("is a plain line when nothing needed fixing", () => {
        expect(doneSummary(three(true, true, true), "")).toBe("Done for today.");
    });
});

describe("the check box", () => {
    it("enables Check for a typed answer when nothing is being checked", () => {
        expect(canCheck("I led the team.", false)).toBe(true);
        expect(canCheck("   \n", false)).toBe(false);
        expect(canCheck("", false)).toBe(false);
        expect(canCheck("I led the team.", true)).toBe(false);
    });
    it("keeps a draft per day and item", () => {
        expect(draftKey("2026-12-09", 1)).toBe("2026-12-09:1");
        expect(draftKey("2026-12-10", 1)).not.toBe(draftKey("2026-12-09", 1));
    });
});

describe("nudgeLine", () => {
    it("says how many days English only has been off", () => {
        expect(nudgeLine(4)).toBe("English only has been off for 4 days.");
        expect(nudgeLine(1)).toBe("English only has been off for 1 day.");
    });
});

const word = (w: string, patch: Partial<StudyWordEntry> = {}): StudyWordEntry => ({
    word: w,
    added: 0,
    due: 0,
    interval: 0,
    strength: 0,
    reps: 0,
    lapses: 0,
    ...patch,
});

describe("notebook", () => {
    it("lists the newest words first, up to the limit, and counts the rest", () => {
        const words = [word("old", { added: 1 }), word("new", { added: 9 }), word("mid", { added: 5 })];
        expect(notebookRows(words, 2)).toEqual({ rows: [words[1], words[2]], more: 1 });
        expect(notebookRows(words, 5)).toEqual({ rows: [words[1], words[2], words[0]], more: 0 });
        expect(notebookRows([], 5)).toEqual({ rows: [], more: 0 });
    });
    it("does not reorder the caller's list", () => {
        const words = [word("old", { added: 1 }), word("new", { added: 9 })];
        notebookRows(words, 5);
        expect(words.map((w) => w.word)).toEqual(["old", "new"]);
    });
    it("shows the part of speech and the Vietnamese on one line", () => {
        expect(wordMeta(word("flaky", { pos: "adj", vi: "không ổn định" }))).toBe("adj · không ổn định");
        expect(wordMeta(word("flaky", { vi: "không ổn định" }))).toBe("không ổn định");
        expect(wordMeta(word("flaky", { pos: "adj" }))).toBe("adj");
        expect(wordMeta(word("flaky"))).toBe("");
    });
    it("tags a word the person looked up", () => {
        expect(lookedUp(word("a", { source: "lookup" }))).toBe(true);
        expect(lookedUp(word("a", { tags: ["looked up"] }))).toBe(true);
        expect(lookedUp(word("a", { source: "reply" }))).toBe(false);
        expect(lookedUp(word("a", { tags: ["you wrote it"] }))).toBe(false);
    });
    it("words the review button by what is due", () => {
        expect(reviewLabel(12)).toEqual({ text: "Review 12 cards", due: true });
        expect(reviewLabel(1)).toEqual({ text: "Review 1 card", due: true });
        expect(reviewLabel(0)).toEqual({ text: "No cards due", due: false });
    });
    it("lists the mistakes met more than once, most first", () => {
        const m = (kind: string, total: number): StudyMistakeCount => ({ kind, week: 0, total });
        expect(
            repeatedMistakes([m("once", 1), m("b", 3), m("a", 3), m("c", 7), m("twice", 2), m("d", 4)], 4).map(
                (x) => x.kind
            )
        ).toEqual(["c", "d", "a", "b"]);
        expect(repeatedMistakes([m("once", 1)], 4)).toEqual([]);
    });
    it("explains where words come from, and drops the invitation once English only is on", () => {
        expect(notebookEmptyLine(false)).toBe(
            "Words worth learning from the replies you read land here, each with the sentence it came from. Turn on English only in any chat to start."
        );
        expect(notebookEmptyLine(true)).toBe(
            "Words worth learning from the replies you read land here, each with the sentence it came from."
        );
    });
});

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    canCheck,
    dailyHeading,
    dailyMeaning,
    dailyWords,
    dayOptions,
    doneSummary,
    draftKey,
    hoursLabel,
    hoursValid,
    hoursValue,
    kindLabel,
    kindShort,
    lookedUp,
    nextButtonLabel,
    notebookEmptyLine,
    notebookRows,
    nudgeLine,
    parseHours,
    readCard,
    repeatedMistakes,
    reviewLabel,
    steps,
    studyTabDot,
    timeLabel,
    timeOptions,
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
    it("stays on while the practice is done and words of the day are left", () => {
        const daily = [
            { word: "flaky", vi: "không ổn định", done: true },
            { word: "strip", vi: "bỏ bớt", done: false },
        ];
        expect(studyTabDot(state({ todaydone: 3, daily }))).toBe(true);
    });
    it("goes when the practice and all the day's words are done", () => {
        const daily = [
            { word: "flaky", done: true },
            { word: "strip", done: true },
        ];
        expect(studyTabDot(state({ todaydone: 3, daily }))).toBe(false);
    });
    it("stays on for the practice even when every word is done", () => {
        expect(studyTabDot(state({ todaydone: 1, daily: [{ word: "flaky", done: true }] }))).toBe(true);
    });
    it("is on for the month's test alone, and goes once it is taken", () => {
        const done = { todaydone: 3, nudge: false, daily: [{ word: "flaky", done: true }] };
        expect(studyTabDot(state({ ...done, testdue: true }))).toBe(true);
        expect(studyTabDot(state({ ...done, testdue: false }))).toBe(false);
        expect(studyTabDot(state({ ...done, testdue: undefined }))).toBe(false);
    });
    it("reads no list, an empty one and an entry with no word as no words left", () => {
        expect(studyTabDot(state({ todaydone: 3, daily: undefined }))).toBe(false);
        expect(studyTabDot(state({ todaydone: 3, daily: [] }))).toBe(false);
        expect(studyTabDot(state({ todaydone: 3, daily: [{ done: false }] }))).toBe(false);
    });
    it("is on for the slow read alone, and goes once it is checked", () => {
        const done = { todaydone: 3, nudge: false, daily: [{ word: "flaky", done: true }], testdue: false };
        expect(studyTabDot(state({ ...done, readdue: true }))).toBe(true);
        expect(studyTabDot(state({ ...done, readdue: false }))).toBe(false);
        expect(studyTabDot(state({ ...done, readdue: undefined }))).toBe(false);
    });
});

describe("readCard", () => {
    const TODAY = "2026-12-13";
    const waiting: StudyRead = {
        date: TODAY,
        from: "2026-12-12",
        project: "arcterm",
        words: 340,
        blocks: ["First part.", "Second part."],
    };

    it("is hidden until the read has been got", () => {
        expect(readCard(null, TODAY)).toEqual({ kind: "hidden" });
    });

    it("says there is nothing to read for a day with no blocks", () => {
        expect(readCard({ date: TODAY }, TODAY)).toEqual({ kind: "none" });
        expect(readCard({ date: TODAY, blocks: [] }, TODAY)).toEqual({ kind: "none" });
    });

    it("heads a read that waits with its minutes, and titles it with the header's line", () => {
        expect(readCard(waiting, TODAY)).toEqual({
            kind: "ready",
            head: "Slow read · about 4 min",
            title: "A reply in arcterm, from yesterday",
        });
    });

    it("counts the minutes from the words, at least one", () => {
        expect(readCard({ ...waiting, words: 600 }, TODAY)).toMatchObject({ head: "Slow read · about 8 min" });
        expect(readCard({ ...waiting, words: 20 }, TODAY)).toMatchObject({ head: "Slow read · about 1 min" });
    });

    it("leaves the project out of the title for a reply with none", () => {
        const { project: _project, ...noProject } = waiting;
        expect(readCard(noProject, TODAY)).toMatchObject({ title: "A reply from yesterday" });
    });

    it("says a checked read is done, with the first line of its result", () => {
        const done = { ...waiting, done: true, answer: "It moves the check.", main: "The check moved." };
        expect(readCard({ ...done, got: "yes" }, TODAY)).toEqual({
            kind: "done",
            line: "✓ Slow read done · You got the main point.",
        });
        expect(readCard({ ...done, got: "partly" }, TODAY)).toEqual({
            kind: "done",
            line: "✓ Slow read done · You got part of it.",
        });
        expect(readCard({ ...done, got: "no" }, TODAY)).toEqual({
            kind: "done",
            line: "✓ Slow read done · Not quite.",
        });
    });

    it("keeps the done line short when the answer is one the check never gives", () => {
        expect(readCard({ ...waiting, done: true, got: "" }, TODAY)).toEqual({
            kind: "done",
            line: "✓ Slow read done",
        });
    });
});

describe("words of the day", () => {
    const list: StudyDailyWord[] = [
        { word: "flaky", vi: "không ổn định", done: true },
        { word: "strip", vi: "bỏ bớt", done: true },
        { word: "heads-up", vi: "báo trước", done: true },
        { word: "workaround", done: false },
        { vi: "an entry with no word" },
        { word: "rollback" },
    ];
    it("lists the words with their meaning and whether they are done, dropping an entry with no word", () => {
        expect(dailyWords(list)).toEqual([
            { word: "flaky", def: "", vi: "không ổn định", done: true },
            { word: "strip", def: "", vi: "bỏ bớt", done: true },
            { word: "heads-up", def: "", vi: "báo trước", done: true },
            { word: "workaround", def: "", vi: "", done: false },
            { word: "rollback", def: "", vi: "", done: false },
        ]);
    });
    it("carries the definition when the entry has one", () => {
        const rows = dailyWords([
            { word: "bottleneck", def: "the one slow part that slows the whole system", vi: "nút thắt", done: false },
        ]);
        expect(rows).toEqual([
            { word: "bottleneck", def: "the one slow part that slows the whole system", vi: "nút thắt", done: false },
        ]);
    });
    it("is empty with no list", () => {
        expect(dailyWords(undefined)).toEqual([]);
        expect(dailyWords([])).toEqual([]);
    });
    it("counts the done words over the day's words", () => {
        expect(dailyHeading(dailyWords(list))).toBe("Words of the day 3/5");
        const ten = Array.from({ length: 10 }, (_, i) => ({ word: `w${i}`, done: i < 3 }));
        expect(dailyHeading(dailyWords(ten))).toBe("Words of the day 3/10");
        expect(dailyHeading(dailyWords(ten.map((w) => ({ ...w, done: true }))))).toBe("Words of the day 10/10");
    });
});

describe("a daily word's meaning", () => {
    it("puts the definition first and the Vietnamese small under it", () => {
        expect(dailyMeaning({ def: "the one slow part that slows the whole system", vi: "nút thắt cổ chai" })).toEqual({
            main: "the one slow part that slows the whole system",
            small: "nút thắt cổ chai",
        });
    });
    it("keeps the Vietnamese as the line for a word with no definition yet", () => {
        expect(dailyMeaning({ def: "", vi: "quay lại bản trước" })).toEqual({ main: "quay lại bản trước", small: "" });
    });
    it("is empty for a word with neither", () => {
        expect(dailyMeaning({ def: "", vi: "" })).toEqual({ main: "", small: "" });
    });
    it("shows a definition with no Vietnamese alone", () => {
        expect(dailyMeaning({ def: "a plan B", vi: "" })).toEqual({ main: "a plan B", small: "" });
    });
});

describe("English hours", () => {
    it("words the setting for the row", () => {
        expect(hoursLabel("mon-fri 09:00-18:00")).toBe("Mon–Fri 9:00–18:00");
        expect(hoursLabel("mon-sat 08:30-17:30")).toBe("Mon–Sat 8:30–17:30");
        expect(hoursLabel("mon-sun 00:00-24:00")).toBe("Every day 0:00–24:00");
        expect(hoursLabel("tue-thu 10:00-12:30")).toBe("Tue–Thu 10:00–12:30");
        expect(hoursLabel("off")).toBe("Off");
    });
    it("reads an empty, missing or unreadable setting as the default hours, as wavesrv does", () => {
        expect(hoursLabel("")).toBe("Mon–Fri 9:00–18:00");
        expect(hoursLabel(undefined)).toBe("Mon–Fri 9:00–18:00");
        expect(hoursLabel("whenever")).toBe("Mon–Fri 9:00–18:00");
        expect(hoursLabel("mon-fri 18:00-09:00")).toBe("Mon–Fri 9:00–18:00");
        expect(hoursLabel("mon-fri 09:00-25:00")).toBe("Mon–Fri 9:00–18:00");
    });
    it("parses the setting into the editor's parts, in minutes after midnight", () => {
        expect(parseHours("mon-sat 08:30-17:30")).toEqual({ off: false, days: "mon-sat", from: 510, to: 1050 });
        expect(parseHours("")).toEqual({ off: false, days: "mon-fri", from: 540, to: 1080 });
        expect(parseHours(" MON-FRI 9:00-24:00 ")).toEqual({ off: false, days: "mon-fri", from: 540, to: 1440 });
    });
    it("keeps the default hours behind an Off setting, so switching Off away has something to show", () => {
        expect(parseHours("off")).toEqual({ off: true, days: "mon-fri", from: 540, to: 1080 });
    });
    it("writes the setting the way wavesrv reads it", () => {
        expect(hoursValue("mon-sat", 510, 1050, false)).toBe("mon-sat 08:30-17:30");
        expect(hoursValue("mon-fri", 540, 1080, false)).toBe("mon-fri 09:00-18:00");
        expect(hoursValue("mon-sun", 0, 1440, false)).toBe("mon-sun 00:00-24:00");
        expect(hoursValue("mon-sat", 510, 1050, true)).toBe("off");
    });
    it("round-trips: what it writes parses back to the same parts, and a written setting writes itself", () => {
        for (const value of [
            "mon-fri 09:00-18:00",
            "mon-sat 08:30-17:30",
            "sat-mon 10:00-14:30",
            "mon-sun 00:00-24:00",
        ]) {
            const p = parseHours(value);
            expect(hoursValue(p.days, p.from, p.to, p.off)).toBe(value);
        }
        const p = parseHours("off");
        expect(hoursValue(p.days, p.from, p.to, p.off)).toBe("off");
        const q = parseHours("mon-sat 08:30-17:30");
        expect(parseHours(hoursValue(q.days, q.from, q.to, q.off))).toEqual(q);
    });
    it("lets Save through only for hours that end after they start, or for Off", () => {
        expect(hoursValid(540, 1080, false)).toBe(true);
        expect(hoursValid(540, 540, false)).toBe(false);
        expect(hoursValid(1080, 540, false)).toBe(false);
        expect(hoursValid(1080, 540, true)).toBe(true);
    });
    it("offers the days, the half hours and a setting set by hand", () => {
        expect(dayOptions("mon-fri").map((d) => d.label)).toEqual(["Mon–Fri", "Mon–Sat", "Every day"]);
        expect(dayOptions("tue-thu").map((d) => [d.id, d.label])).toEqual([
            ["mon-fri", "Mon–Fri"],
            ["mon-sat", "Mon–Sat"],
            ["mon-sun", "Every day"],
            ["tue-thu", "Tue–Thu"],
        ]);
        const from = timeOptions("from", 540);
        expect(from[0]).toBe(0);
        expect(from.at(-1)).toBe(1410);
        expect(from).toHaveLength(48);
        const to = timeOptions("to", 1080);
        expect(to[0]).toBe(30);
        expect(to.at(-1)).toBe(1440);
        expect(to).toHaveLength(48);
        // a time that is not on a half hour stays in the list, in its place
        expect(timeOptions("from", 555)).toContain(555);
        expect(timeOptions("from", 555).indexOf(555)).toBe(timeOptions("from", 555).indexOf(540) + 1);
        expect(timeLabel(0)).toBe("0:00");
        expect(timeLabel(510)).toBe("8:30");
        expect(timeLabel(1440)).toBe("24:00");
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
    it("names a kind id by its label, in the line it builds itself", () => {
        const fix = (kind: string): StudyFix => ({ wrong: "a", right: "b", kind });
        const items = [
            item("intro", true, [fix("article")]),
            item("star", true, [fix("article")]),
            item("technical", true, [fix("tense")]),
        ];
        expect(doneSummary(items, "")).toBe("Done for today. Most common slip: Articles (a/the).");
        expect(doneSummary(items, undefined)).toBe("Done for today. Most common slip: Articles (a/the).");
        // `other` has a label too, and a kind that is free text reads as written
        expect(doneSummary([item("intro", true, [fix("other")])], "")).toBe("Done for today. Most common slip: Other.");
    });
    it("leaves the line wavesrv wrote as it came", () => {
        expect(doneSummary(three(true, true, true), "Done for today. Most common slip: Articles (a/the).")).toBe(
            "Done for today. Most common slip: Articles (a/the)."
        );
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

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { plural, REPORT_FRESH_MS, reportView, reportWhen, shouldToast, toastTitle } from "./studyreport";

const MADE = new Date(2026, 11, 10, 17, 30).getTime();

const report = (over: Partial<StudyReport> = {}): StudyReport => ({
    day: "2026-12-10",
    madeat: MADE,
    messages: 14,
    mistakes: 6,
    newwords: 4,
    words: ["anecdote", "write-ups"],
    top: [{ kind: "articles", week: 3, total: 20 }],
    duetomorrow: 8,
    note: "You asked clear questions today.",
    notestate: "done",
    ...over,
});

describe("reportWhen", () => {
    it("names the day and the time it was made, in local time", () => {
        expect(reportWhen("2026-12-10", MADE)).toBe("Thu 10 Dec · 17:30");
    });
});

describe("reportView", () => {
    it("is nothing with no report", () => {
        expect(reportView(null)).toBeNull();
        expect(reportView(undefined)).toBeNull();
    });

    it("carries the numbers, the words and the note", () => {
        const v = reportView(report());
        expect(v).toMatchObject({
            when: "Thu 10 Dec · 17:30",
            messages: 14,
            mistakes: 6,
            newWords: 4,
            words: ["anecdote", "write-ups"],
            dueTomorrow: 8,
            noteState: "done",
            note: "You asked clear questions today.",
        });
    });

    it("labels each common mistake and counts it for the day, with its tip", () => {
        const top = reportView(report())?.top ?? [];
        expect(top).toHaveLength(1);
        expect(top[0].count).toBe(3);
        expect(top[0].label).not.toBe("");
    });

    it("shows no note while it is written or when it failed", () => {
        expect(reportView(report({ notestate: "pending", note: "" }))).toMatchObject({
            noteState: "pending",
            note: null,
        });
        expect(reportView(report({ notestate: "failed", note: "" }))).toMatchObject({
            noteState: "failed",
            note: null,
        });
    });

    it("reads a done note with no text as failed, so Try again can write it", () => {
        expect(reportView(report({ note: "  " }))).toMatchObject({ noteState: "failed", note: null });
    });
});

describe("shouldToast", () => {
    it("toasts a report made in the last half hour, once per day", () => {
        expect(shouldToast(report(), null, MADE + 60_000)).toBe(true);
        expect(shouldToast(report(), "2026-12-10", MADE + 60_000)).toBe(false);
        expect(shouldToast(report(), "2026-12-09", MADE + 60_000)).toBe(true);
    });

    it("does not toast an old report read at a later launch", () => {
        expect(shouldToast(report(), null, MADE + REPORT_FRESH_MS)).toBe(false);
    });

    it("does not toast nothing", () => {
        expect(shouldToast(null, null, MADE)).toBe(false);
    });
});

describe("the words", () => {
    it("says one and many", () => {
        expect(plural(1, "message", "messages")).toBe("1 message");
        expect(plural(0, "message", "messages")).toBe("0 messages");
        expect(toastTitle(report({ messages: 1, mistakes: 0 }))).toBe("Your English today: 1 message, 0 mistakes");
    });
});

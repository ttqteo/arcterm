// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The day's English report (pkg/study/report.go, canvas study-daily-report) as pure functions: what the Study rail's
// Today card draws, and whether the cockpit toasts a report. wavesrv makes the report at 17:30 on a day of the English
// hours that had English messages; studyreportcard.tsx draws it and studyreporttoast.ts toasts it once.

import { mistakeLabel, tipForKind } from "./studytips";

/** A report this recent is news: the cockpit toasts it (once). An older one, read at a later launch, is only drawn. */
export const REPORT_FRESH_MS = 30 * 60_000;

/** The localStorage key holding the day of the last report toasted, so one report toasts once on any launch. */
export const REPORT_TOASTED_KEY = "study.report.toasted";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** One of the day's most common mistakes as the card draws it: its label, how often and its Vietnamese tip. */
export interface ReportMistake {
    kind: string;
    label: string;
    count: number;
    tip: string | null;
}

/** What the card draws. `note` is the note for tomorrow, null while it is written ("pending") or when it failed. */
export interface ReportView {
    when: string;
    messages: number;
    mistakes: number;
    newWords: number;
    top: ReportMistake[];
    words: string[];
    dueTomorrow: number;
    noteState: "pending" | "done" | "failed";
    note: string | null;
}

/** Pure: "Wed 10 Dec · 17:30", the day of the report and when it was made, in local time. */
export function reportWhen(day: string, madeAt: number): string {
    const [y, m, d] = day.split("-").map((n) => Number(n));
    const date = new Date(y, (m ?? 1) - 1, d ?? 1);
    const made = new Date(madeAt);
    const hh = String(made.getHours()).padStart(2, "0");
    const mm = String(made.getMinutes()).padStart(2, "0");
    return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]} · ${hh}:${mm}`;
}

/** Pure: the card of a report, null for none. */
export function reportView(report: StudyReport | null | undefined): ReportView | null {
    if (report == null || report.day === "") {
        return null;
    }
    const state = report.notestate === "done" || report.notestate === "failed" ? report.notestate : "pending";
    const text = (report.note ?? "").trim();
    const note = state === "done" && text !== "" ? text : null;
    return {
        when: reportWhen(report.day, report.madeat),
        messages: report.messages,
        mistakes: report.mistakes,
        newWords: report.newwords,
        top: (report.top ?? []).map((m) => ({
            kind: m.kind,
            label: mistakeLabel(m.kind),
            count: m.week,
            tip: tipForKind(m.kind)?.summary ?? null,
        })),
        words: report.words ?? [],
        dueTomorrow: report.duetomorrow,
        // a done note with no text reads as failed: there is nothing to show, and Try again can write it
        noteState: state === "done" && note == null ? "failed" : state,
        note,
    };
}

/** Pure: "1 message" / "14 messages". */
export function plural(n: number, one: string, many: string): string {
    return `${n} ${n === 1 ? one : many}`;
}

/** Pure: whether the cockpit toasts this report: it is recent (made within REPORT_FRESH_MS) and its day was not toasted
 *  before. */
export function shouldToast(report: StudyReport | null | undefined, toastedDay: string | null, now: number): boolean {
    return (
        report != null &&
        report.day !== "" &&
        report.day !== toastedDay &&
        now - report.madeat >= 0 &&
        now - report.madeat < REPORT_FRESH_MS
    );
}

/** Pure: the toast's title. */
export function toastTitle(report: StudyReport): string {
    return `Your English today: ${plural(report.messages, "message", "messages")}, ${plural(report.mistakes, "mistake", "mistakes")}`;
}

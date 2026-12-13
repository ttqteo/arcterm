// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The slow read's rules that need no screen (docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md, decision 2):
// how long a text takes, how the day it came from is named, the header the Read tab and the Today card draw, and what a
// check's answer says. The read itself, its parts and its check are wavesrv's (pkg/study/read.go); the atoms and the reads
// are studyreadstore.ts; the tab is studyreadview.tsx.

/** Words a minute the "about n min" counts at. */
const WORDS_PER_MINUTE = 80;

/** The minutes a text of `words` words takes: the words over 80, rounded, at least 1. */
export function readMinutes(words: number): number {
    return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

// a date is a calendar day in the person's own zone: "2026-12-13" parses as that local day, never as UTC midnight
function localDay(date: string): Date {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(y, m - 1, d);
}

/** The day a text came from, as the header says it: "today", "yesterday", else "Mon 8 Dec". */
export function fromLabel(from: string, today: string): string {
    if (from === today) {
        return "today";
    }
    const day = localDay(from);
    const before = localDay(today);
    before.setDate(before.getDate() - 1);
    if (day.getTime() === before.getTime()) {
        return "yesterday";
    }
    return day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/** The header over a read: `A reply in <project>, from <day>` (no `in …` for a reply with no project) and
 *  `<words> words · about <n> min`. `today` is the day the cockpit is on. */
export function readHeader(r: StudyRead, today: string): { title: string; meta: string } {
    const words = r.words ?? 0;
    const where = r.project ? ` in ${r.project}` : "";
    const when = r.from ? ` from ${fromLabel(r.from, today)}` : "";
    return {
        title: `A reply${where}${where && when ? "," : ""}${when}`,
        meta: `${words} words · about ${readMinutes(words)} min`,
    };
}

/** The first line of a check's result: how much of the main point the summary named. "" for an answer the check never
 *  gives (wavesrv refuses one without a GOT of yes, partly or no). */
export function gotLine(got: string): string {
    switch (got) {
        case "yes":
            return "You got the main point.";
        case "partly":
            return "You got part of it.";
        case "no":
            return "Not quite.";
        default:
            return "";
    }
}

/** Where the person is in the day's read: the text not here yet (`loading`), a day with nothing to read (`none`), one part
 *  of the text with how many parts are still ahead (`reading`), the summary step past the last part, or the result of a
 *  check. */
export type ReadStage =
    | { kind: "loading" }
    | { kind: "none" }
    | { kind: "reading"; at: number; ahead: number }
    | { kind: "summary" }
    | { kind: "result" };

/** The stage for `r` with the person at part `at` (0-based; one past the last part is the summary step). A checked read
 *  shows its result, and `again` (Read it again) shows the whole text instead (`at` is then the part count, every part
 *  read), with the result kept. */
export function readStage(r: StudyRead | null, at: number, again: boolean): ReadStage {
    if (r == null) {
        return { kind: "loading" };
    }
    const n = r.blocks?.length ?? 0;
    if (n === 0) {
        return { kind: "none" };
    }
    if (r.done === true) {
        // Read it again: the whole text at once (a place one past the last part), whatever place was kept
        return again ? { kind: "reading", at: n, ahead: 0 } : { kind: "result" };
    }
    const here = Math.max(0, at);
    if (here >= n) {
        return { kind: "summary" };
    }
    return { kind: "reading", at: here, ahead: n - 1 - here };
}

/** The fewest words a summary needs for Check, and the most it may hold. */
export const SUMMARY_MIN_WORDS = 3;
export const SUMMARY_MAX_WORDS = 60;

/** The line a summary over the limit is refused with. */
export const SUMMARY_TOO_LONG = `One or two sentences are enough (${SUMMARY_MAX_WORDS} words at most)`;

/** Whether Check may be pressed on `answer`, and, for one that is refused for its length, the line that says why: a
 *  summary under 3 words keeps Check off with no line (the person is still typing). */
export function canCheckRead(answer: string): { ok: boolean; why: string | null } {
    const trimmed = answer.trim();
    const words = trimmed === "" ? 0 : trimmed.split(/\s+/).length;
    if (words > SUMMARY_MAX_WORDS) {
        return { ok: false, why: SUMMARY_TOO_LONG };
    }
    return { ok: words >= SUMMARY_MIN_WORDS, why: null };
}

/** What a part of the text is, for Listen: a fenced code block or a table is not read aloud (as under a reply), the rest
 *  is text. The parts are wavesrv's (a fenced block is one part, whatever it holds). */
export function blockKind(block: string): "code" | "table" | "text" {
    const lines = block.trim().split("\n");
    if (/^(```|~~~)/.test(lines[0] ?? "")) {
        return "code";
    }
    if (lines.length >= 2 && lines.every((l) => l.trim().startsWith("|"))) {
        return "table";
    }
    return "text";
}

/** The muted line that stands for the parts after the current one: "1 more part", "3 more parts". */
export function aheadLine(k: number): string {
    return `${k} more ${k === 1 ? "part" : "parts"}`;
}

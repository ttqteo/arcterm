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
